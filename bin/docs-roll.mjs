#!/usr/bin/env node
/** [LAYER: UI] */
// Deterministic Autorolling Changelog & Roadmap Index synchronizer for `HEAV3NS-CLIENT`
// (modeled on `JoySwordCloud/elsword-rust/bin/docs-roll.mjs`).

import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const checkOnly = argv.includes("--check");
const dryRun = argv.includes("--dry-run");
const jsonOutput = argv.includes("--json");

function flagValue(name) {
  const idx = argv.indexOf(name);
  return idx >= 0 && idx + 1 < argv.length && !argv[idx + 1].startsWith("--") ? argv[idx + 1] : "";
}

const releaseVersion = flagValue("--release").replace(/^v/, "").trim();
const today = flagValue("--date").trim() || new Date().toISOString().slice(0, 10);
const root = path.resolve(flagValue("--root") || ".");

const AUTOROLL_START = "<!-- AUTOROLL:START -->";
const AUTOROLL_END = "<!-- AUTOROLL:END -->";

function readRel(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function writeAtomicRel(rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = `${full}.rolltmp-${process.pid}`;
  fs.writeFileSync(tmp, content, "utf8");
  fs.renameSync(tmp, full);
}

function replaceAutoroll(content, replacement, rel) {
  const s = content.indexOf(AUTOROLL_START);
  const e = content.indexOf(AUTOROLL_END);
  if (s < 0 || e < 0 || e < s) {
    throw new Error(`${rel} is missing ${AUTOROLL_START} / ${AUTOROLL_END} markers`);
  }
  return `${content.slice(0, s + AUTOROLL_START.length)}\n${replacement.trim()}\n${content.slice(e)}`;
}

function parseChangelogHighlights(md, rewriteFromSubdir = true) {
  const entries = [];
  for (const line of md.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("- **")) continue;
    let normalized = trimmed.endsWith(":") ? trimmed.slice(0, -1) : trimmed;
    if (rewriteFromSubdir) {
      normalized = normalized.replace(/\]\(\.\.\/\.\.\//g, "](").replace(/\]\(\.\.\//g, "](docs/");
    }
    entries.push(normalized);
  }
  return entries;
}

function parseSliceMeta(rel) {
  const md = readRel(rel);
  const scopeLine = md
    .split(/\r?\n/)
    .find((l) => l.startsWith("- **Scope**:"))
    ?.replace("- **Scope**:", "")
    .trim();
  const titleLine = md.split(/\r?\n/).find((l) => l.startsWith("# "));
  const entries = parseChangelogHighlights(md, false);
  return {
    file: path.basename(rel),
    rel,
    scope: scopeLine || (titleLine ? titleLine.replace(/^#\s+Changelog[^—-]*[—-]\s*/, "").trim() : path.basename(rel, ".md")),
    count: entries.length,
  };
}

function rewriteRelativeLinksToRoot(text) {
  return text.replace(/\]\(\.\.\/\.\.\//g, "](").replace(/\]\(\.\.\//g, "](docs/");
}

function parseHorizonItems(rel, rewriteFromSubdir = true) {
  const md = readRel(rel);
  const items = [];
  let cur = null;
  for (const line of md.split(/\r?\n/)) {
    if (line.startsWith("### ")) {
      if (cur) items.push(cur);
      cur = { title: line.slice(4).trim(), summary: "" };
    } else if (cur && !cur.summary && line.trim().startsWith("- **Goal**:")) {
      const raw = line.trim().replace("- **Goal**:", "").trim();
      cur.summary = rewriteFromSubdir ? rewriteRelativeLinksToRoot(raw) : raw;
    } else if (cur && !cur.summary && line.trim().startsWith("- **Outcome**:")) {
      const raw = line.trim().replace("- **Outcome**:", "").trim();
      cur.summary = rewriteFromSubdir ? rewriteRelativeLinksToRoot(raw) : raw;
    }
  }
  if (cur) items.push(cur);
  return items;
}

function stageReleaseRoll(staged) {
  if (!releaseVersion) return;
  const unreleasedRel = "docs/changelog/unreleased.md";
  const unreleased = readRel(unreleasedRel);
  const highlights = parseChangelogHighlights(unreleased, false);
  if (highlights.length === 0) {
    throw new Error("docs/changelog/unreleased.md has no entries to release");
  }
  const targetRel = `docs/changelog/v${releaseVersion}.md`;
  const rolledBody = [
    "<!-- [LAYER: UI] -->",
    `# Changelog Archive — v${releaseVersion} (${today})`,
    "",
    `- **Scope**: Release v${releaseVersion} (${today})`,
    "",
    "### Rolled Entries",
    "",
    ...unreleased
      .split(/\r?\n/)
      .filter((l) => !l.startsWith("<!--") && !l.startsWith("# ") && !l.startsWith("Active unreleased")),
    "",
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
  staged.set(targetRel, rolledBody);
  staged.set(
    unreleasedRel,
    [
      "<!-- [LAYER: UI] -->",
      "# Changelog — Unreleased",
      "",
      "Active unreleased changes staged for the next release. Run `node bin/docs-roll.mjs --release <version>` to roll this file into a versioned slice.",
      "",
      "<!-- No unreleased entries yet. Add `- **Title** ([links]):` items below. -->",
      "",
    ].join("\n"),
  );
}

function syncChangelogDocs(diffs, staged) {
  const changelogDir = path.join(root, "docs/changelog");
  const sliceFiles = fs
    .readdirSync(changelogDir)
    .filter((n) => n.endsWith(".md") && n !== "README.md")
    .sort((a, b) => {
      if (a === "unreleased.md") return -1;
      if (b === "unreleased.md") return 1;
      return b.localeCompare(a);
    });

  const slices = sliceFiles.map((f) => parseSliceMeta(`docs/changelog/${f}`));
  const unreleasedEntries = parseChangelogHighlights(
    staged.get("docs/changelog/unreleased.md") ?? readRel("docs/changelog/unreleased.md"),
    true,
  );

  const changelogReadmeBlock = [
    "## Changelog Slices",
    "",
    "| Slice | Scope | Entries |",
    "|---|---|---:|",
    ...slices.map((s) => `| [\`${s.file}\`](${s.file}) | ${s.scope} | ${s.count} |`),
  ].join("\n");

  const nextChangelogReadme = replaceAutoroll(
    readRel("docs/changelog/README.md"),
    changelogReadmeBlock,
    "docs/changelog/README.md",
  );
  if (nextChangelogReadme !== readRel("docs/changelog/README.md")) {
    diffs.push("docs/changelog/README.md");
    staged.set("docs/changelog/README.md", nextChangelogReadme);
  }

  const rootChangelogBlock = [
    "## Unreleased Highlights",
    "",
    ...(unreleasedEntries.length > 0 ? unreleasedEntries : ["- No unreleased entries staged; see archive slices below."]),
    "",
    "See [`docs/changelog/unreleased.md`](docs/changelog/unreleased.md) for full file references, invariants, and verification details.",
    "",
    "## Changelog Archive Index (`docs/changelog/`)",
    "",
    "| Slice | Scope | Entries |",
    "|---|---|---:|",
    ...slices.map((s) => `| [\`docs/changelog/${s.file}\`](docs/changelog/${s.file}) | ${s.scope} | ${s.count} |`),
  ].join("\n");

  const nextRootChangelog = replaceAutoroll(readRel("CHANGELOG.md"), rootChangelogBlock, "CHANGELOG.md");
  if (nextRootChangelog !== readRel("CHANGELOG.md")) {
    diffs.push("CHANGELOG.md");
    staged.set("CHANGELOG.md", nextRootChangelog);
  }
}

function syncRoadmapDocs(diffs, staged) {
  const horizonDefs = [
    { file: "now.md", heading: "Now", purpose: "Immediate active engineering & verification priorities" },
    { file: "next.md", heading: "Next", purpose: "Upcoming queued work ready for promotion" },
    { file: "later.md", heading: "Later", purpose: "Longer-term architecture & scale investments" },
    { file: "discovery.md", heading: "Discovery", purpose: "Open technical investigations & observed discrepancies" },
    { file: "archive.md", heading: "Completed Milestones", purpose: "Rolled & verified engineering milestones" },
  ];

  const horizonParsed = horizonDefs.map((h) => ({ ...h, items: parseHorizonItems(`docs/roadmap/${h.file}`) }));

  const roadmapReadmeBlock = [
    "## Horizon Files",
    "",
    "| File | Purpose | Items |",
    "|---|---|---:|",
    ...horizonParsed.map((h) => `| [\`${h.file}\`](${h.file}) | ${h.purpose} | ${h.items.length} |`),
  ].join("\n");

  const nextRoadmapReadme = replaceAutoroll(
    readRel("docs/roadmap/README.md"),
    roadmapReadmeBlock,
    "docs/roadmap/README.md",
  );
  if (nextRoadmapReadme !== readRel("docs/roadmap/README.md")) {
    diffs.push("docs/roadmap/README.md");
    staged.set("docs/roadmap/README.md", nextRoadmapReadme);
  }

  const rootRoadmapSections = [];
  for (const h of horizonParsed) {
    rootRoadmapSections.push(`## ${h.heading} ([\`docs/roadmap/${h.file}\`](docs/roadmap/${h.file}))`);
    rootRoadmapSections.push("");
    if (h.items.length === 0) {
      rootRoadmapSections.push("- No items currently scheduled.");
    } else {
      for (const item of h.items) {
        rootRoadmapSections.push(item.summary ? `- **${item.title}**: ${item.summary}` : `- **${item.title}**`);
      }
    }
    rootRoadmapSections.push("");
  }

  const nextRootRoadmap = replaceAutoroll(readRel("ROADMAP.md"), rootRoadmapSections.join("\n"), "ROADMAP.md");
  if (nextRootRoadmap !== readRel("ROADMAP.md")) {
    diffs.push("ROADMAP.md");
    staged.set("ROADMAP.md", nextRootRoadmap);
  }
}

function main() {
  const diffs = [];
  const staged = new Map();
  stageReleaseRoll(staged);
  syncChangelogDocs(diffs, staged);
  syncRoadmapDocs(diffs, staged);

  if (checkOnly) {
    if (jsonOutput) {
      console.log(JSON.stringify({ passed: diffs.length === 0, staleFiles: diffs }, null, 2));
    } else if (diffs.length === 0) {
      console.log("docs:roll --check PASSED — CHANGELOG.md, ROADMAP.md, and slice indexes are synchronized.");
    } else {
      console.error(`docs:roll --check FAILED — stale autorolled files: ${diffs.join(", ")}`);
      console.error("Run `node bin/docs-roll.mjs` to synchronize.");
    }
    process.exit(diffs.length === 0 ? 0 : 1);
  }

  if (!dryRun) {
    for (const [rel, content] of staged.entries()) {
      writeAtomicRel(rel, content);
    }
  }

  const updated = [...staged.keys()];
  if (jsonOutput) {
    console.log(JSON.stringify({ dryRun, releaseVersion: releaseVersion || null, updated }, null, 2));
  } else {
    console.log(
      updated.length > 0
        ? `docs:roll ${dryRun ? "(dry-run) would update" : "updated"}: ${updated.join(", ")}`
        : "docs:roll: all autorolled files already up to date.",
    );
  }
}

main();

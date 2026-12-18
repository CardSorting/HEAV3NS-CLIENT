#!/usr/bin/env node
/** [LAYER: UI] */
// Strict documentation, governance, taxonomy, layer-tag, link-integrity,
// and Code-to-Doc ownership checker for `HEAV3NS-CLIENT`
// (modeled on `JoySwordCloud/elsword-rust/bin/docs-check.mjs`).

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const jsonOutput = args.includes("--json");
const rootArg = args.find((arg) => !arg.startsWith("-")) ?? ".";
const root = path.resolve(rootArg);

const requiredFiles = [
  "README.md",
  "AGENTS.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "CHANGELOG.md",
  "ROADMAP.md",
  "bin/docs-check.mjs",
  "bin/docs-roll.mjs",
  "docs/README.md",
  "docs/DOCS_GUIDE.md",
  "docs/CONSTITUTION.md",
  "docs/CODEBASE_STANDARDS.md",
  "docs/SECURITY_BEST_PRACTICES.md",
  "docs/CI_INTEGRATION.md",
  "docs/RELEASING.md",
  "docs/OPERATIONS.md",
  "docs/MAINTAINER.md",
  "docs/PRE_DEPLOYMENT_CHECKLIST.md",
  "docs/LONG_HORIZON_ENGINEERING_PHILOSOPHY.md",
  "docs/PERFORMANCE_BENCHMARKS.md",
  "docs/PVP_COMBAT_AND_PHYSICS_SPEC.md",
  "docs/ZENITH_FASHION_STYLIST_SPEC.md",
  "docs/GIT_HISTORY_PARITY_LEDGER.md",
  "docs/REGRESSION_GUARD_MATRIX.md",
  "docs/ARCHITECTURE.md",
  "docs/GETTING_STARTED.md",
  "docs/PROJECT_MAP.md",
  "docs/CODE_TO_DOC_MAP.md",
  "docs/TEST_MATRIX.md",
  "docs/GLOSSARY.md",
  "docs/EVIDENCE_LEDGER.md",
  "docs/KAC_SPECIFICATION.md",
  "docs/PROVENANCE.md",
  "docs/knowledgebase/README.md",
  "docs/adr/README.md",
  "docs/adr/0000-adr-template.md",
  "docs/playbooks/README.md",
  "docs/post-mortems/README.md",
  "docs/post-mortems/0000-postmortem-template.md",
  "docs/reports/README.md",
  "docs/changelog/README.md",
  "docs/changelog/unreleased.md",
  "docs/roadmap/README.md",
  "docs/roadmap/now.md",
  "docs/roadmap/next.md",
  "docs/roadmap/later.md",
  "docs/roadmap/discovery.md",
  "docs/roadmap/archive.md",
];

const IGNORE_DIR_NAMES = Object.freeze([
  ".git",
  "target",
  "node_modules",
  "dist",
  "staging",
  "__pycache__",
  ".venv",
]);

function isIgnoredDir(name) {
  return IGNORE_DIR_NAMES.includes(name);
}

function walkMarkdown(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && isIgnoredDir(entry.name)) continue;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) walkMarkdown(absolute, files);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) files.push(absolute);
  }
  return files;
}

function relative(absolute) {
  return path.relative(root, absolute).split(path.sep).join("/");
}

function stripCodeMarkdown(markdown) {
  return markdown
    .replace(/\r\n/g, "\n")
    .replace(/(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, "\n")
    .replace(/`[^`\n]+`/g, "");
}

function extractSectionBodies(markdown) {
  const clean = stripCodeMarkdown(markdown);
  const lines = clean.split("\n");
  const h2Sections = new Map();
  const h3Sections = new Map();
  let curH2 = null;
  let curH3 = null;
  let bufH2 = [];
  let bufH3 = [];
  for (const line of lines) {
    const m2 = line.match(/^##\s+(.+?)\s*#*\s*$/);
    const m3 = line.match(/^###\s+(.+?)\s*#*\s*$/);
    if (m2) {
      if (curH3 !== null) {
        h3Sections.set(curH3, bufH3.join("\n").trim());
        curH3 = null;
        bufH3 = [];
      }
      if (curH2 !== null) {
        h2Sections.set(curH2, bufH2.join("\n").trim());
      }
      curH2 = m2[1].replace(/^\d+(?:\.\d+)*[.)]?\s+/, "").trim().toLowerCase();
      bufH2 = [];
    } else if (m3) {
      if (curH3 !== null) {
        h3Sections.set(curH3, bufH3.join("\n").trim());
      }
      curH3 = m3[1].replace(/^\d+(?:\.\d+)*[.)]?\s+/, "").trim().toLowerCase();
      bufH3 = [];
      if (curH2 !== null) bufH2.push(line);
    } else {
      if (curH2 !== null) bufH2.push(line);
      if (curH3 !== null) bufH3.push(line);
    }
  }
  if (curH3 !== null) h3Sections.set(curH3, bufH3.join("\n").trim());
  if (curH2 !== null) h2Sections.set(curH2, bufH2.join("\n").trim());
  return { h2Sections, h3Sections };
}

function requireHeadings(rel, markdown, required, errors) {
  const { h2Sections, h3Sections } = extractSectionBodies(markdown);
  for (const heading of required) {
    const key = heading.toLowerCase();
    const val = h2Sections.get(key) ?? h3Sections.get(key);
    if (val === undefined) {
      errors.push(`${rel} is missing required section: ## ${heading}`);
    } else if (val.length === 0) {
      errors.push(`${rel} has empty required section: ## ${heading}`);
    }
  }
}

const SLOP_EXEMPT_LIST = Object.freeze([
  "docs/adr/0000-adr-template.md",
  "docs/post-mortems/0000-postmortem-template.md",
  "docs/DOCS_GUIDE.md",
]);

function checkNoUnclosedPlaceholders(rel, markdown, errors) {
  if (SLOP_EXEMPT_LIST.includes(rel)) return;
  const clean = stripCodeMarkdown(markdown);
  const slopPatterns = [
    /\b(?:TODO|TBD|FIXME)\b/,
    /\[(?:Decision title|Incident title|roles or names|placeholder)\]/i,
    /\bYYYY-MM-DD\b/,
  ];
  for (const pat of slopPatterns) {
    const m = clean.match(pat);
    if (m) {
      errors.push(`${rel} contains unclosed template/placeholder marker: ${m[0]}`);
    }
  }
}

function parseLinkTarget(raw) {
  const trimmed = raw.trim();
  const wrapped = trimmed.match(/^<([^>]+)>/);
  return (wrapped ? wrapped[1] : trimmed.split(/\s+/, 1)[0]).replace(/\\([()])/g, "$1");
}

function checkLinks(file, markdown, errors) {
  const rel = relative(file);
  const pattern = /!?\[[^\]]*\]\(([^)\n]+)\)/g;
  for (const match of stripCodeMarkdown(markdown).matchAll(pattern)) {
    const target = parseLinkTarget(match[1]);
    if (!target || target.startsWith("#") || /^(https?:|mailto:|tel:|data:)/i.test(target)) continue;
    if (/^file:/i.test(target) || path.isAbsolute(target)) {
      errors.push(`${rel} has a machine-specific or absolute link: ${target}`);
      continue;
    }
    const pathname = target.split(/[?#]/, 1)[0];
    if (!pathname) continue;
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      errors.push(`${rel} has an invalid escaped link: ${target}`);
      continue;
    }
    const resolved = path.resolve(path.dirname(file), decoded);
    if (!fs.existsSync(resolved)) {
      errors.push(`${rel} links to missing path: ${target}`);
    }
  }
}

function checkIndexedDirectory(directory, indexName, excludedList, errors) {
  const dirPath = path.join(root, directory);
  const indexPath = path.join(dirPath, indexName);
  if (!fs.existsSync(dirPath) || !fs.existsSync(indexPath)) return;
  const index = fs.readFileSync(indexPath, "utf8");
  for (const name of fs.readdirSync(dirPath).filter((entry) => entry.endsWith(".md"))) {
    if (name === indexName || excludedList.includes(name)) continue;
    if (!index.includes(name)) {
      errors.push(`${directory}/${indexName} does not index ${name}`);
    }
  }
}

function checkDirExistsAndRun(directory, regex, requiredSections, errors, extraValidator = null) {
  const full = path.join(root, directory);
  if (!fs.existsSync(full)) return;
  for (const name of fs.readdirSync(full).filter((n) => regex.test(n))) {
    const rel = `${directory}/${name}`;
    const body = fs.readFileSync(path.join(full, name), "utf8");
    requireHeadings(rel, body, requiredSections, errors);
    if (extraValidator) extraValidator(rel, body);
  }
}

function walkRecursiveFiles(dir, extensions, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && isIgnoredDir(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walkRecursiveFiles(abs, extensions, files);
    else if (entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext))) files.push(abs);
  }
  return files;
}

function checkRequiredFiles(errors) {
  for (const rel of requiredFiles) {
    if (!fs.existsSync(path.join(root, rel))) {
      errors.push(`required document/file is missing: ${rel}`);
    }
  }
}

function checkAllMarkdownFiles(errors) {
  const markdownFiles = walkMarkdown(root).sort();
  for (const file of markdownFiles) {
    const rel = relative(file);
    const markdown = fs.readFileSync(file, "utf8");
    const header = markdown.slice(0, 10_000).match(/^<!--\s*\[LAYER:\s*UI\s*\]\s*-->/);
    if (!header) {
      errors.push(`${rel} must start with <!-- [LAYER: UI] -->`);
    }
    if (!/^#\s+\S/m.test(markdown)) {
      errors.push(`${rel} is missing a top-level # Title`);
    }
    checkLinks(file, markdown, errors);
    checkNoUnclosedPlaceholders(rel, markdown, errors);
  }
  return markdownFiles.length;
}

function checkTemplateDirectories(errors) {
  checkDirExistsAndRun(
    "docs/adr",
    /^ADR-\d+.*\.md$/i,
    ["Status", "Context", "Decision", "Consequences", "Verification"],
    errors,
    (rel, body) => {
      if (!/-\s*\*\*Status\*\*:\s*(Proposed|Accepted|Deprecated|Superseded)/i.test(body)) {
        errors.push(`${rel} must declare - **Status**: Proposed | Accepted | Deprecated | Superseded`);
      }
    },
  );

  checkDirExistsAndRun(
    "docs/playbooks",
    /^PB-\d+.*\.md$/i,
    ["Triage at a glance", "Safety invariant", "Remediation steps", "Verification"],
    errors,
  );

  checkDirExistsAndRun(
    "docs/post-mortems",
    /^PM-\d+.*\.md$/i,
    ["Summary", "Timeline", "Root cause", "Action items", "Lessons learned", "Verification"],
    errors,
  );

  checkDirExistsAndRun(
    "docs/reports",
    /^(?:AUDIT|REPORT)-.*\.md$/i,
    ["Scope & Method", "Findings Register", "Verification", "Limitations & Discrepancies"],
    errors,
    (rel, body) => {
      if (!/\|\s*Severity\s*\|/i.test(body)) {
        errors.push(`${rel} Findings Register must include a Severity column`);
      }
      if (!/\b(Closed|Open|Mitigated|Accepted)\b/.test(body)) {
        errors.push(`${rel} Findings Register must track explicit finding statuses (Closed/Open/Mitigated/Accepted)`);
      }
    },
  );
}

function checkAllTaxonomyIndexes(errors) {
  const taxonomyDirs = [
    ["docs", "README.md", []],
    ["docs/knowledgebase", "README.md", []],
    ["docs/adr", "README.md", ["0000-adr-template.md"]],
    ["docs/changelog", "README.md", []],
    ["docs/roadmap", "README.md", []],
    ["docs/reports", "README.md", []],
    ["docs/playbooks", "README.md", []],
    ["docs/post-mortems", "README.md", ["0000-postmortem-template.md"]],
  ];
  for (const [dir, idx, excl] of taxonomyDirs) {
    checkIndexedDirectory(dir, idx, excl, errors);
  }
  return taxonomyDirs.length;
}

function checkCodeOwnership(errors) {
  const mapPath = path.join(root, "docs/CODE_TO_DOC_MAP.md");
  const matrixPath = path.join(root, "docs/TEST_MATRIX.md");
  const mapText = fs.existsSync(mapPath) ? fs.readFileSync(mapPath, "utf8") : "";
  const ownershipCorpus =
    mapText + "\n" + (fs.existsSync(matrixPath) ? fs.readFileSync(matrixPath, "utf8") : "");

  const sourceRoots = [
    ["core/src", [".rs"]],
    ["tools/asset-pipeline", [".py"]],
    ["web/src", [".ts", ".css"]],
    ["bin", [".mjs"]],
  ];
  for (const [dir, exts] of sourceRoots) {
    for (const abs of walkRecursiveFiles(path.join(root, dir), exts)) {
      const rel = relative(abs);
      if (rel === "tools/asset-pipeline/test_pipeline.py") continue;
      if (!mapText.includes(rel)) {
        errors.push(`docs/CODE_TO_DOC_MAP.md does not map ${rel}`);
      }
    }
  }

  const testRoots = [
    ["core/tests", [".rs"]],
    ["web/tests", [".mjs"]],
    ["tools/asset-pipeline", [".py"]],
  ];
  for (const [dir, exts] of testRoots) {
    for (const abs of walkRecursiveFiles(path.join(root, dir), exts)) {
      const rel = relative(abs);
      if (dir === "tools/asset-pipeline" && !path.basename(rel).startsWith("test_")) continue;
      if (!ownershipCorpus.includes(rel)) {
        errors.push(`docs/TEST_MATRIX.md / CODE_TO_DOC_MAP.md does not map ${rel}`);
      }
    }
  }
}

function checkGitHistoryParity(errors) {
  const ledgerPath = path.join(root, "docs/GIT_HISTORY_PARITY_LEDGER.md");
  if (!fs.existsSync(ledgerPath) || !fs.existsSync(path.join(root, ".git"))) return 0;
  const ledgerText = fs.readFileSync(ledgerPath, "utf8");
  let commits = [];
  try {
    const out = execFileSync("git", ["log", "--format=%h", "579bbb1"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    commits = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch {
    return 0;
  }
  for (const hash of commits) {
    if (!ledgerText.includes(`\`${hash}\``)) {
      errors.push(`docs/GIT_HISTORY_PARITY_LEDGER.md is missing baseline commit ${hash}`);
    }
  }
  return commits.length;
}

function main() {
  const errors = [];
  checkRequiredFiles(errors);
  const markdownFilesScanned = checkAllMarkdownFiles(errors);
  checkTemplateDirectories(errors);
  const taxonomyIndexesChecked = checkAllTaxonomyIndexes(errors);
  checkCodeOwnership(errors);
  const baselineCommitsVerified = checkGitHistoryParity(errors);

  const result = {
    passed: errors.length === 0,
    markdownFilesScanned,
    requiredFilesChecked: requiredFiles.length,
    taxonomyIndexesChecked,
    baselineCommitsVerified,
    errors,
  };

  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.passed) {
    console.log(
      `docs:check PASSED — ${result.requiredFilesChecked} required docs, ${result.markdownFilesScanned} Markdown files, ${result.taxonomyIndexesChecked} indexes, ${result.baselineCommitsVerified} baseline commits, links, section contracts, and Code-to-Doc ownership verified.`,
    );
  } else {
    console.error("HEAV3NS-CLIENT documentation check failed:");
    for (const error of errors) console.error(`- ${error}`);
  }

  process.exit(result.passed ? 0 : 1);
}

main();

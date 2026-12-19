import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { WorldCatalogState } from "../src/worlds/worldCatalogState.ts";
import {
  ELRIOS_WORLD_CHAIN,
  PORTAL_TRIGGER_RADIUS_CM,
  buildWorldPortals,
  evaluatePortalProximity,
  getAdjacentWorldSlugs,
  getOppositeSide,
  resolveWorldEntrySpawn,
} from "../src/worlds/worldGraph.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, "../../staging/assets");
const MANIFEST_PATH = path.join(ASSETS_DIR, "worlds_manifest.json");

const EXPECTED_TOWN_SLUGS = [
  "ruben_village",
  "elder_village",
  "besma_village",
  "altera_village",
  "feita_village",
  "velder_village",
  "hamel_village",
  "sander_village",
];

const EXPECTED_REST_AREA_SLUGS = [
  "elder_rest",
  "besma_rest",
  "altera_rest",
  "feita_rest",
  "velder_rest",
  "hamel_rest",
  "sander_rest",
];

test("worlds_manifest.json exports all 8 Towns, 7 Rest Areas, and Velder Ship to Hamel with zero skipped meshes", () => {
  assert.ok(fs.existsSync(MANIFEST_PATH), "staging/assets/worlds_manifest.json must exist");
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));

  assert.equal(manifest.world_count, 16);
  assert.equal(manifest.town_count, 8);
  assert.equal(manifest.rest_area_count, 7);
  assert.equal(manifest.field_count, 1);

  const townSlugs = manifest.worlds.filter((w) => w.category === "town").map((w) => w.slug);
  const restSlugs = manifest.worlds.filter((w) => w.category === "rest_area").map((w) => w.slug);
  const fieldSlugs = manifest.worlds.filter((w) => w.category === "field").map((w) => w.slug);

  assert.deepEqual(townSlugs, EXPECTED_TOWN_SLUGS);
  assert.deepEqual(restSlugs, EXPECTED_REST_AREA_SLUGS);
  assert.deepEqual(fieldSlugs, ["velder_ship_to_hamel"]);

  for (const world of manifest.worlds) {
    assert.equal(
      world.skipped_meshes.length,
      0,
      `Expected zero skipped meshes for ${world.slug}, got: ${world.skipped_meshes.join(", ")}`
    );
    const glbFile = path.join(ASSETS_DIR, world.glb_path);
    assert.ok(fs.existsSync(glbFile), `Missing world GLB: ${world.glb_path}`);
    const glbHeader = fs.readFileSync(glbFile).subarray(0, 4).toString("ascii");
    assert.equal(glbHeader, "glTF", `Invalid GLB magic header for ${world.slug}`);
    assert.ok(world.glb_bytes > 500_000, `World GLB unexpectedly small for ${world.slug}: ${world.glb_bytes}`);

    const lmFile = path.join(ASSETS_DIR, world.linemap_path);
    assert.ok(fs.existsSync(lmFile), `Missing world LineMap: ${world.linemap_path}`);
    const lm = JSON.parse(fs.readFileSync(lmFile, "utf8"));
    assert.ok(Array.isArray(lm.segments) && lm.segments.length >= 9, `Too few rail segments for ${world.slug}`);
    assert.equal(lm.spawn.length, 3);
    assert.ok(lm.spawn.every((v) => Number.isFinite(v)), `Non-finite spawn in ${world.slug}`);

    const mmFile = path.join(ASSETS_DIR, world.minimap_path);
    assert.ok(fs.existsSync(mmFile), `Missing minimap PNG: ${world.minimap_path}`);
  }
});

test("WorldCatalogState filters categories, resolves slugs/IDs, and tracks active travel state", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const state = new WorldCatalogState();
  state.loadManifest(manifest);

  assert.deepEqual(state.getCounts(), { all: 16, town: 8, rest_area: 7, field: 1 });
  assert.equal(state.getActiveSlug(), "ruben_village");

  state.setCategoryFilter("town");
  assert.equal(state.getFilteredWorlds().length, 8);

  state.setCategoryFilter("rest_area");
  assert.equal(state.getFilteredWorlds().length, 7);

  state.setCategoryFilter("field");
  const fields = state.getFilteredWorlds();
  assert.equal(fields.length, 1);
  assert.equal(fields[0].slug, "velder_ship_to_hamel");
  assert.equal(fields[0].world_id, 420);

  const elder = state.getWorldById(263);
  assert.equal(elder?.slug, "elder_village");

  state.setActiveSlug("velder_ship_to_hamel");
  assert.equal(state.getActiveWorld()?.name, "Velder Ship to Hamel");
  assert.equal(WorldCatalogState.formatCategoryLabel("rest_area"), "Rest Area");
});

test("World Travel modal CSS (.wm-window) does not override .el-window hidden default", () => {
  const cssPath = path.resolve(__dirname, "../src/ui/elswordHud.css");
  const css = fs.readFileSync(cssPath, "utf8");
  const wmBlock = css.match(/\.el-window\.wm-window\s*\{[^}]*\}/);
  assert.ok(wmBlock, "Expected .el-window.wm-window rule in elswordHud.css");
  assert.equal(
    /display\s*:/i.test(wmBlock[0]),
    false,
    ".el-window.wm-window must not set display unconditionally (must stay hidden until .open)"
  );
});

test("Elrios world graph stitches all 16 worlds bidirectionally with safe inset entry spawns and auto-warp triggers", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  assert.equal(ELRIOS_WORLD_CHAIN.length, 16);
  const bySlug = new Map(manifest.worlds.map((w) => [w.slug, w]));

  // Verify every slug in chain exists and West/East links are strictly symmetric
  for (let i = 0; i < ELRIOS_WORLD_CHAIN.length; i++) {
    const slug = ELRIOS_WORLD_CHAIN[i];
    assert.ok(bySlug.has(slug), `Chain slug '${slug}' missing from worlds_manifest.json`);
    const adj = getAdjacentWorldSlugs(slug);
    if (i === 0) {
      assert.equal(adj.west, null);
    } else {
      assert.equal(adj.west, ELRIOS_WORLD_CHAIN[i - 1]);
      assert.equal(getAdjacentWorldSlugs(adj.west).east, slug);
    }
    if (i === ELRIOS_WORLD_CHAIN.length - 1) {
      assert.equal(adj.east, null);
    } else {
      assert.equal(adj.east, ELRIOS_WORLD_CHAIN[i + 1]);
      assert.equal(getAdjacentWorldSlugs(adj.east).west, slug);
    }
  }

  // Velder Rest Area <-> Velder Ship to Hamel <-> Hamel Village
  const shipAdj = getAdjacentWorldSlugs("velder_ship_to_hamel");
  assert.equal(shipAdj.west, "velder_rest");
  assert.equal(shipAdj.east, "hamel_village");
  assert.equal(getOppositeSide("east"), "west");

  // Verify real LineMap portals & directional entry spawns for Ruben Village and Velder Ship
  const rubenLm = JSON.parse(
    fs.readFileSync(path.join(ASSETS_DIR, bySlug.get("ruben_village").linemap_path), "utf8")
  );
  const rubenPortals = buildWorldPortals("ruben_village", rubenLm, (s) => bySlug.get(s)?.name ?? s);
  assert.equal(rubenPortals.length, 1);
  assert.equal(rubenPortals[0].side, "east");
  assert.equal(rubenPortals[0].targetSlug, "elder_village");

  // Standing inside trigger radius while pushing right auto-warps; cooldown blocks bounce-back
  const proxWarp = evaluatePortalProximity(rubenPortals[0].pos, rubenPortals, {
    cooldownSecs: 0,
    movingLeft: false,
    movingRight: true,
  });
  assert.equal(proxWarp.nearby?.targetSlug, "elder_village");
  assert.equal(proxWarp.shouldAutoWarp, true);

  const proxCooldown = evaluatePortalProximity(rubenPortals[0].pos, rubenPortals, {
    cooldownSecs: 1.2,
    movingLeft: false,
    movingRight: true,
  });
  assert.equal(proxCooldown.shouldAutoWarp, false);

  // Entry spawn into Elder Village from West gate must be inset inward from the West edge
  const elderLm = JSON.parse(
    fs.readFileSync(path.join(ASSETS_DIR, bySlug.get("elder_village").linemap_path), "utf8")
  );
  const elderWestEntry = resolveWorldEntrySpawn(elderLm, "west");
  assert.ok(elderWestEntry[0] > elderLm.metrics.min_x + 50, "West entry spawn must be inset from edge");
});

test("STRICT INVARIANTS across ALL 16 worlds: multi-segment safe inset > trigger radius, unit tangents, rail-snapped spawns, and Up-interact warp", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const bySlug = new Map(manifest.worlds.map((w) => [w.slug, w]));

  const ptSegDist = (p, a, b) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const l2 = dx * dx + dy * dy + dz * dz;
    if (l2 < 1e-6) return Math.hypot(p[0] - a[0], p[1] - a[1], p[2] - a[2]);
    const t = Math.max(
      0,
      Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / l2)
    );
    return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t), p[2] - (a[2] + dz * t));
  };

  for (const w of manifest.worlds) {
    const lm = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, w.linemap_path), "utf8"));
    const walk = lm.segments.filter((s) => s.line_type === 0);

    // 1. Center fast-travel spawn must be snapped within 10 cm of a real walkable rail
    const centerSpawn = resolveWorldEntrySpawn(lm);
    const minCenterDist = Math.min(...walk.map((s) => ptSegDist(centerSpawn, s.start, s.end)));
    assert.ok(
      minCenterDist <= 10.0,
      `${w.slug} center spawn is floating ${minCenterDist.toFixed(1)} cm off walkable rail`
    );

    // 2. Every West/East portal must have unit tangent, safe inset > trigger radius, and zero immediate bounce-back
    const portals = buildWorldPortals(w.slug, lm, (s) => bySlug.get(s)?.name ?? s);
    for (const p of portals) {
      const tNorm = Math.hypot(p.inwardTangent[0], p.inwardTangent[1]);
      assert.ok(Math.abs(tNorm - 1.0) < 0.01, `${w.slug} ${p.side} tangent not unit length: ${tNorm}`);

      const directDist = Math.hypot(
        p.arrivalPos[0] - p.pos[0],
        p.arrivalPos[1] - p.pos[1],
        p.arrivalPos[2] - p.pos[2]
      );
      assert.ok(
        directDist > PORTAL_TRIGGER_RADIUS_CM + 40,
        `${w.slug} ${p.side} arrival inset too close to exit gate (${directDist.toFixed(1)} cm <= ${PORTAL_TRIGGER_RADIUS_CM + 40} cm)`
      );

      // Even with 0 cooldown and holding toward the gate, spawning at arrivalPos MUST NOT auto-warp!
      const atArrival = evaluatePortalProximity(p.arrivalPos, portals, {
        cooldownSecs: 0,
        movingLeft: p.side === "west",
        movingRight: p.side === "east",
      });
      assert.equal(
        atArrival.shouldAutoWarp,
        false,
        `${w.slug} ${p.side} arrivalPos triggered immediate bounce-back warp!`
      );

      // Pressing Up/Interact while inside the prompt radius warps immediately
      const interact = evaluatePortalProximity(p.arrivalPos, portals, {
        cooldownSecs: 0,
        movingLeft: false,
        movingRight: false,
        interactPressed: true,
      });
      if (interact.nearby?.side === p.side) {
        assert.equal(interact.shouldAutoWarp, true);
      }
    }
  }
});

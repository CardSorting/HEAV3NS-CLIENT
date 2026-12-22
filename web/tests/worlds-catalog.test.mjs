import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import * as THREE from "three";
import { WorldGroundConformer } from "../src/scene/worldGroundConformer.ts";
import { WorldPortalVisuals } from "../src/scene/worldPortals.ts";
import {
  ATLAS_CANVAS_HEIGHT,
  ATLAS_CANVAS_WIDTH,
  ATLAS_MIN_NODE_SPACING_PX,
  buildAtlasRoutePaths,
  computeAtlasCenterScroll,
  formatWorldDisplayName,
  getAllAtlasPlacements,
  getAtlasPlacement,
  getCategoryIcon,
} from "../src/worlds/worldAtlasLayout.ts";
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
  "velder_rest",
  "hamel_rest",
  "sander_rest",
];

test("worlds_manifest.json exports all 8 Towns, 6 Rest Areas, Velder Ship to Hamel, and 3D Guild Hall with zero skipped meshes", () => {
  assert.ok(fs.existsSync(MANIFEST_PATH), "staging/assets/worlds_manifest.json must exist");
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));

  assert.equal(manifest.world_count, 16);
  assert.equal(manifest.town_count, 8);
  assert.equal(manifest.rest_area_count, 6);
  assert.equal(manifest.field_count, 1);
  assert.equal(manifest.guild_hall_count, 1);
  assert.equal(manifest.worlds.some((w) => w.slug === "feita_rest"), false, "Duplicate feita_rest must stay removed");

  const townSlugs = manifest.worlds.filter((w) => w.category === "town").map((w) => w.slug);
  const restSlugs = manifest.worlds.filter((w) => w.category === "rest_area").map((w) => w.slug);
  const fieldSlugs = manifest.worlds.filter((w) => w.category === "field").map((w) => w.slug);
  const hallSlugs = manifest.worlds.filter((w) => w.category === "guild_hall").map((w) => w.slug);

  assert.deepEqual(townSlugs, EXPECTED_TOWN_SLUGS);
  assert.deepEqual(restSlugs, EXPECTED_REST_AREA_SLUGS);
  assert.deepEqual(fieldSlugs, ["velder_ship_to_hamel"]);
  assert.deepEqual(hallSlugs, ["guild_hall"]);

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

  assert.deepEqual(state.getCounts(), { all: 16, town: 8, rest_area: 6, field: 1, guild_hall: 1 });
  assert.equal(state.getWorldBySlug("feita_rest"), undefined);
  assert.equal(state.getActiveSlug(), "ruben_village");

  state.setCategoryFilter("town");
  assert.equal(state.getFilteredWorlds().length, 8);

  state.setCategoryFilter("rest_area");
  assert.equal(state.getFilteredWorlds().length, 6);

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

  // Hardened focus traversal, favorites pinning, and recent warp tracking
  state.setFocusedSlug("ruben_village");
  assert.equal(state.stepFocusedAlongChain(-1)?.slug, "ruben_village", "west edge must clamp");
  assert.equal(state.stepFocusedAlongChain(1)?.slug, "elder_village");

  assert.equal(state.toggleFavorite("hamel_village"), true);
  assert.equal(state.isFavorite("hamel_village"), true);
  assert.equal(state.getFavoriteCount(), 1);
  state.setFavoritesOnly(true);
  assert.deepEqual(
    state.getFilteredWorlds().map((w) => w.slug),
    ["hamel_village"]
  );
  state.setCategoryFilter("all");
  assert.equal(state.isFavoritesOnly(), false);
  assert.equal(state.getFilteredWorlds().length, 16);
  assert.equal(state.toggleFavorite("hamel_village"), false);
  assert.equal(state.getFavoriteCount(), 0);
  assert.ok(state.getRecentSlugs().includes("velder_ship_to_hamel"));
});

test("Gacha World Atlas enforces zero pin overlap, safe margins, right-inspector clearance, minimal text, and >=44px touch targets", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const placements = getAllAtlasPlacements();
  assert.equal(placements.length, manifest.world_count);

  // 1. Every world has an explicit landmark placement inside safe bounds with >=130px pairwise spacing
  for (const w of manifest.worlds) {
    const p = getAtlasPlacement(w.slug);
    assert.ok(p.x >= 90 && p.x <= ATLAS_CANVAS_WIDTH - 90, `${w.slug} X out of safe bounds: ${p.x}`);
    assert.ok(p.y >= 130 && p.y <= ATLAS_CANVAS_HEIGHT - 130, `${w.slug} Y out of safe bounds: ${p.y}`);
    assert.ok(getCategoryIcon(w.category).length > 0);
  }
  for (let i = 0; i < placements.length; i += 1) {
    for (let j = i + 1; j < placements.length; j += 1) {
      const d = Math.hypot(placements[i].x - placements[j].x, placements[i].y - placements[j].y);
      assert.ok(
        d >= ATLAS_MIN_NODE_SPACING_PX,
        `Atlas pins overlap: ${placements[i].slug} & ${placements[j].slug} only ${d.toFixed(1)}px apart`
      );
    }
  }

  // 2. Bezier leylines cover all 15 chain links + 1 Guild Hall tether and highlight adjacent routes
  const routes = buildAtlasRoutePaths("velder_ship_to_hamel");
  assert.equal(routes.length, ELRIOS_WORLD_CHAIN.length);
  const adjacentRoutes = routes.filter((r) => r.isAdjacentToActive);
  assert.equal(adjacentRoutes.length, 2, "Hamel Ship must highlight both Velder Rest and Hamel Village routes");
  assert.equal(formatWorldDisplayName({ slug: "guild_hall", name: "Elrios Guild Hall", short_name: "Guild Hall" }), "Guild Hall");

  // 3. Far-eastern nodes scroll completely clear of the floating right-hand inspector sheet
  const sander = getAtlasPlacement("sander_village");
  const scrollWithInspector = computeAtlasCenterScroll(sander.x, sander.y, 1600, 900, 1200, 720, 332, 1932);
  const sanderScreenX = sander.x - scrollWithInspector.scrollLeft;
  assert.ok(
    sanderScreenX < 1200 - 332,
    `sander_village screen X (${sanderScreenX}) must sit left of 332px inspector (${1200 - 332})`
  );

  // 4. Bespoke illustrated WebP atlas backdrop exists and is a valid RIFF/WEBP image
  const atlasImg = path.resolve(__dirname, "../public/worlds/world-atlas-bg.webp");
  assert.ok(fs.existsSync(atlasImg), "web/public/worlds/world-atlas-bg.webp must exist");
  const buf = fs.readFileSync(atlasImg);
  assert.ok(buf.byteLength > 50_000, "world-atlas-bg.webp must be a full-resolution illustration");
  assert.equal(buf.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(buf.subarray(8, 12).toString("ascii"), "WEBP");

  // 5. Minimal text discipline (zero developer metrics / raw MB / rails in worldMapUi.ts) & ergonomic CSS targets
  const uiSrc = fs.readFileSync(path.resolve(__dirname, "../src/ui/worldMapUi.ts"), "utf8");
  assert.equal(/width_m|segment_count|glb_bytes|\brails\b|\bMB\b/.test(uiSrc), false, "worldMapUi.ts must not display raw metrics");
  assert.equal(/Elrios|Elsword/i.test(uiSrc), false, "worldMapUi.ts must not leak Elsword/Elrios copy");

  for (const p of getAllAtlasPlacements()) {
    assert.doesNotMatch(
      p.pinLabel,
      /\b(Ruben|Elder|Bethma|Altera|Feita|Velder|Hamel|Sander|Guild Hall)\b/i,
      `Atlas pinLabel for ${p.slug} must use renamed HEAV3NS name (got "${p.pinLabel}")`
    );
  }

  const css = fs.readFileSync(path.resolve(__dirname, "../src/ui/elswordHud.css"), "utf8");
  assert.ok(css.includes("/worlds/world-atlas-bg.webp"), "CSS must reference bespoke world-atlas-bg.webp");
  assert.ok(css.includes(".wm-cat-guild_hall"), "CSS must style .wm-cat-guild_hall");
  assert.ok(css.includes("min-width: 78px") && css.includes("min-height: 78px"), "Atlas pins must provide >=78px touch hitboxes");
  assert.ok(css.includes("height: 52px"), "Primary Teleport CTA must provide a 52px touch target");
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

test("Elrios world graph stitches all 15 continental worlds bidirectionally with safe inset entry spawns and auto-warp triggers", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  assert.equal(ELRIOS_WORLD_CHAIN.length, 15);
  assert.equal(ELRIOS_WORLD_CHAIN.includes("feita_rest"), false);
  assert.deepEqual(getAdjacentWorldSlugs("feita_village"), { west: "altera_rest", east: "velder_village" });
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

test("WorldGroundConformer eliminates +15cm bridge/deck ankle clipping, ignores 2.5m ceilings, and clamps airborne feet above floor", () => {
  const conformer = new WorldGroundConformer();
  // Two horizontal quads at X in [0, 4], Z in [-2, 2]:
  //   1) Raised bridge deck at Y = 1.16m (16 cm above LineMap Y = 1.00m)
  //   2) Overhead roof/ceiling at Y = 3.60m (must be ignored!)
  const verts = new Float32Array([
    // Bridge deck (Y = 1.16)
    0, 1.16, -2,   4, 1.16, -2,   4, 1.16, 2,
    0, 1.16, -2,   4, 1.16,  2,   0, 1.16, 2,
    // Overhead ceiling (Y = 3.60)
    0, 3.60, -2,   4, 3.60, -2,   4, 3.60, 2,
    0, 3.60, -2,   4, 3.60,  2,   0, 3.60, 2,
  ]);
  conformer.buildFromTriangles(verts);
  assert.equal(conformer.getTriangleCount(), 4);

  const surfY = conformer.sampleSurfaceY(2.0, 0.0, 1.0);
  assert.ok(surfY !== null, "Expected bridge deck hit");
  assert.ok(Math.abs(surfY - 1.172) < 0.005, `Expected 1.16m + 0.012m sole clearance, got ${surfY}`);

  // Grounded character at LineMap Y = 1.00m smoothly conforms UP onto 1.172m deck (zero ankle clipping!)
  let offset = 0;
  let lastRenderY = 1.0;
  for (let i = 0; i < 30; i++) {
    const res = conformer.resolveVisualFootY(2.0, 1.0, 0.0, true, offset, 1 / 60);
    offset = res.nextOffsetY;
    lastRenderY = res.renderY;
  }
  assert.ok(lastRenderY >= 1.16, `Feet must sit on top of raised bridge deck (>=1.16m), got ${lastRenderY}`);

  // Airborne descending foot near 1.05m is strictly clamped above 1.172m deck surface
  const airRes = conformer.resolveVisualFootY(2.0, 1.05, 0.0, false, 0, 1 / 60);
  assert.ok(airRes.renderY >= 1.17, `Airborne feet must not penetrate bridge deck, got ${airRes.renderY}`);
});

test("WorldPortalVisuals converts DirectX LH Z coordinates to glTF RH (-Z) so portals sit on the rail", () => {
  const scene = new THREE.Scene();
  const visuals = new WorldPortalVisuals(scene, 0.01);
  visuals.setPortals([
    {
      side: "east",
      targetSlug: "elder_village",
      targetName: "Elder Village",
      pos: [5644, 123, -616],
      inwardTangent: [-1, 0],
      arrivalPos: [5384, 129, -616],
      arrivalInsetCm: 260,
      arrivalFacingRight: false,
    },
  ]);
  const root = scene.getObjectByName("WorldWarpPortals");
  const portal = root?.getObjectByName("WarpPortal_east_elder_village");
  assert.ok(portal, "Expected WarpPortal_east_elder_village node in scene");
  assert.ok(Math.abs(portal.position.x - 56.44) < 0.01);
  assert.ok(Math.abs(portal.position.z - 6.16) < 0.01, `Expected +6.16m (-(-616)*0.01), got ${portal.position.z}`);
});

test("Compiled WASM rail_physics guarantees ZERO floor fall-through across ALL 16 worlds (jumping + every-segment drop-through)", async () => {
  const wasmPath = path.resolve(__dirname, "../public/wasm/elsword_client_core.wasm");
  const bytes = fs.readFileSync(wasmPath);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const ex = instance.exports;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const writeBytes = (u8) => {
    const p = ex.wasm_alloc(u8.length);
    new Uint8Array(ex.memory.buffer, p, u8.length).set(u8);
    return p;
  };
  const readJson = () =>
    JSON.parse(dec.decode(new Uint8Array(ex.memory.buffer, ex.wasm_last_out_ptr(), ex.wasm_last_out_len())));
  const loadLm = (id, segs, sp) => {
    const u8 = enc.encode(JSON.stringify(segs));
    const p = writeBytes(u8);
    ex.session_load_linemap(id, p, u8.length, sp[0], sp[1], sp[2]);
    ex.wasm_free(p, u8.length);
    return readJson();
  };
  const step = (inp) => {
    const u8 = enc.encode(JSON.stringify(inp));
    const p = writeBytes(u8);
    ex.session_step_player(p, u8.length);
    ex.wasm_free(p, u8.length);
    return readJson();
  };

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  for (const w of manifest.worlds) {
    const lm = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, w.linemap_path), "utf8"));
    const walkMinY = Math.min(
      ...lm.segments.filter((s) => s.line_type === 0).flatMap((s) => [s.start[1], s.end[1]])
    );
    // 1. Jumping sprints left & right must never tunnel through cliffs or floors
    for (const dir of [1, -1]) {
      let pose = loadLm(lm.world_id, lm.segments, lm.spawn);
      for (let i = 0; i < 600; i++) {
        pose = step({ move_x: dir, sprint: true, jump: i % 35 === 5, dt: 1 / 60 });
        assert.ok(
          pose.pos[1] >= walkMinY - 120,
          `${w.slug} fell through floor while jumping dir=${dir} at frame ${i}: Y=${pose.pos[1]} < ${walkMinY - 120}`
        );
      }
    }
    // 2. Pressing drop_down on EVERY walkable segment must never drop into void
    for (const seg of lm.segments) {
      if (seg.line_type !== 0) continue;
      const mid = [
        (seg.start[0] + seg.end[0]) * 0.5,
        (seg.start[1] + seg.end[1]) * 0.5 + 5,
        (seg.start[2] + seg.end[2]) * 0.5,
      ];
      let pose = loadLm(lm.world_id, lm.segments, mid);
      for (let i = 0; i < 120; i++) {
        pose = step({ move_x: 0, sprint: false, jump: false, drop_down: i < 3, dt: 1 / 60 });
        assert.ok(
          pose.pos[1] >= walkMinY - 120,
          `${w.slug} L${seg.line_num} dropped through floor into void: Y=${pose.pos[1]} < ${walkMinY - 120}`
        );
      }
    }
  }
});

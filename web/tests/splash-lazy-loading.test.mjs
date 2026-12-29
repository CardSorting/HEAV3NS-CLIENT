import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import * as THREE from "three";

import { LazyAssetManager } from "../src/scene/lazyAssetManager.ts";
import { SkillFxManager } from "../src/scene/skillFxManager.ts";
import {
  DEFAULT_PAGE_TRANSITION_TIMINGS,
  PageTransitionController,
} from "../src/ui/pageTransitions.ts";
import {
  SplashScreenController,
  sanitizeSplashErrorForDisplay,
} from "../src/ui/splashScreen.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");

test("SplashScreenController tracks monotonic weighted stages, error recovery, and clean dismissal", () => {
  let fakeNow = 1000;
  const splash = new SplashScreenController(
    null,
    [
      { id: "wasm", label: "WASM Core", weight: 25 },
      { id: "manifests", label: "Asset Manifests", weight: 25 },
      { id: "lobby", label: "Character Lobby", weight: 25 },
      { id: "stage", label: "3D Hero Stage", weight: 25 },
    ],
    fakeNow
  );

  const s0 = splash.getSnapshot(fakeNow);
  assert.equal(s0.visible, true);
  assert.equal(s0.dismissed, false);
  assert.equal(s0.progress, 4);

  splash.setStageActive("wasm", "Compiling WASM...");
  const s1 = splash.getSnapshot(fakeNow + 40);
  assert.ok(s1.progress > s0.progress && s1.progress < 25, `expected active progress, got ${s1.progress}`);
  assert.equal(s1.stages.find((s) => s.id === "wasm")?.status, "active");

  splash.setStageDone("wasm", "WASM ready");
  const s2 = splash.getSnapshot(fakeNow + 80);
  assert.equal(s2.progress, 25);
  assert.equal(s2.stages.find((s) => s.id === "wasm")?.status, "done");

  splash.setStageActive("manifests");
  splash.setStageDone("manifests");
  splash.setStageDone("lobby");
  const s3 = splash.getSnapshot(fakeNow + 140);
  assert.equal(s3.progress, 75);

  splash.setStageActive("stage");
  splash.dismiss(0);
  const s4 = splash.getSnapshot(fakeNow + 200);
  assert.equal(s4.dismissed, true);
  assert.equal(s4.visible, false);
  assert.equal(s4.progress, 100);
  assert.equal(s4.elapsedMs, 200);
  assert.ok(s4.stages.every((s) => s.status === "done"));

  // Post-dismiss mutations are cleanly ignored
  splash.setStageActive("wasm", "late update");
  assert.equal(splash.getSnapshot(fakeNow + 220).progress, 100);
  splash.dispose();
});

test("SplashScreenController records error state on failed boot stage", () => {
  const splash = new SplashScreenController(null, undefined, 0);
  splash.setStageActive("manifests");
  splash.setError("Missing manifest.json (404)");
  const snap = splash.getSnapshot(50);
  assert.equal(snap.error, "Missing manifest.json (404)");
  assert.equal(snap.statusLabel, "Startup Failed");
  assert.equal(snap.stages.find((s) => s.id === "manifests")?.status, "error");
  splash.dispose();
});

test("SplashScreenController switches dual key-art backdrop scenes until dismissed", () => {
  const splash = new SplashScreenController(null, undefined, 0);
  assert.equal(splash.getSnapshot(10).scene, "sky");
  splash.setScene("portal");
  assert.equal(splash.getSnapshot(20).scene, "portal");
  splash.setScene("sky");
  assert.equal(splash.getSnapshot(30).scene, "sky");
  splash.dismiss(0);
  splash.setScene("portal");
  assert.equal(splash.getSnapshot(40).scene, "sky", "post-dismiss scene switches must be ignored");
  splash.dispose();
});

test("Startup shell prevents leaking technical internals and removes all Elsword references", () => {
  const html = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
  const manifest = fs.readFileSync(path.join(WEB_DIR, "public", "manifest.webmanifest"), "utf8");

  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  assert.ok(titleMatch, "index.html must include <title>");
  assert.equal(titleMatch[1].trim(), "HEAV3NS", "document title must not mention Elsword or runtime internals");

  const titleStart = html.indexOf('<div id="el-title-menu"');
  const canvasStart = html.indexOf('<canvas id="viewport"');
  assert.ok(titleStart > 0 && canvasStart > titleStart, "must locate #el-title-menu markup block");
  const startupBlock = html.slice(titleStart, canvasStart);

  const forbiddenSplashRe =
    /\b(?:elsword|elrios|wasm|webassembly|webgl2?|x2\.exe|ec-client|manifest|manifests|frame-data|2\.5d|3d\s+hero|3d\s+lobby|kom|glb|staging)\b/i;

  assert.ok(
    !forbiddenSplashRe.test(startupBlock),
    `#el-title-menu markup leaked internal or Elsword text: ${startupBlock.match(forbiddenSplashRe)?.[0]}`
  );
  assert.ok(
    !forbiddenSplashRe.test(manifest),
    `manifest.webmanifest leaked internal or Elsword text: ${manifest.match(forbiddenSplashRe)?.[0]}`
  );

  // Verify default SplashScreenController stage labels, status, and detail leak zero internals
  const splash = new SplashScreenController(null, undefined, 0);
  const snap = splash.getSnapshot(10);
  for (const field of [snap.statusLabel, snap.detail, ...snap.stages.map((s) => s.label)]) {
    assert.ok(
      !forbiddenSplashRe.test(field),
      `SplashScreenController exposed forbidden text: "${field}"`
    );
  }
  splash.dispose();

  // Verify error sanitizer scrubs raw technical errors before displaying to players
  for (const leaky of [
    "Missing manifest.json (404)",
    "Failed to fetch /wasm/elsword_client_core.wasm",
    "TypeError: WebGL2 context lost",
    "http://127.0.0.1:5178/staging/assets/world.glb",
  ]) {
    const safe = sanitizeSplashErrorForDisplay(leaky);
    assert.ok(
      !forbiddenSplashRe.test(safe),
      `sanitizeSplashErrorForDisplay failed to scrub "${leaky}" -> "${safe}"`
    );
  }
  assert.equal(
    sanitizeSplashErrorForDisplay("Please check your network and try again."),
    "Please check your network and try again."
  );
});

test("PageTransitionController buffers fade-in, min-hold, GPU frame settle, and preemption safely", async () => {
  const events = [];
  let fakeClock = 0;
  let curtainActive = false;
  const fakeCurtain = {
    classList: {
      add(cls) {
        if (cls === "is-active") {
          curtainActive = true;
          events.push(`curtain:on@${fakeClock}`);
        }
      },
      remove(cls) {
        if (cls === "is-active") {
          curtainActive = false;
          events.push(`curtain:off@${fakeClock}`);
        }
      },
    },
    setAttribute() {},
    querySelector() {
      return null;
    },
  };
  const fakeKicker = { textContent: "" };
  const fakeTitle = { textContent: "" };

  const ctrl = new PageTransitionController(fakeCurtain, {
    kickerEl: fakeKicker,
    titleEl: fakeTitle,
    now: () => fakeClock,
    sleep: async (ms) => {
      events.push(`sleep:${ms}`);
      fakeClock += ms;
    },
    nextFrame: async () => {
      events.push("raf");
      fakeClock += 16;
    },
  });

  // Verify default timings are intentionally unhurried (no jarring 190ms snap)
  assert.ok(DEFAULT_PAGE_TRANSITION_TIMINGS.fadeInMs >= 500, "fadeInMs should be >= 500ms");
  assert.ok(DEFAULT_PAGE_TRANSITION_TIMINGS.minHoldMs >= 200, "minHoldMs should be >= 200ms");
  assert.ok(DEFAULT_PAGE_TRANSITION_TIMINGS.settleFrames >= 2, "settleFrames should wait >= 2 frames");

  const res = await ctrl.runBuffered(
    { kicker: "ENTERING REALM", title: "Ruben Village" },
    async () => {
      events.push(`work@${fakeClock}`);
      fakeClock += 40;
      return "ok";
    }
  );

  assert.equal(res, "ok");
  assert.equal(curtainActive, false);
  assert.equal(ctrl.isInFlight(), false);
  assert.equal(fakeKicker.textContent, "ENTERING REALM");
  assert.equal(fakeTitle.textContent, "Ruben Village");
  assert.deepEqual(events, [
    "curtain:on@0",
    "sleep:540",
    "work@540",
    "sleep:220",
    "raf",
    "raf",
    "sleep:180",
    "curtain:off@1012",
  ]);

  // Verify preemption: a second transition superseding an in-flight one keeps the curtain intact
  let releaseFirst;
  const firstDone = new Promise((r) => {
    releaseFirst = r;
  });
  const p1 = ctrl.runBuffered(
    { kicker: "FIRST", title: "Alpha", fadeInMs: 0, minHoldMs: 0, postSettleMs: 0, settleFrames: 0 },
    async () => {
      await firstDone;
      return "first";
    }
  );
  const p2 = ctrl.runBuffered(
    { kicker: "SECOND", title: "Beta", fadeInMs: 0, minHoldMs: 0, postSettleMs: 0, settleFrames: 0 },
    async () => "second"
  );
  assert.equal(await p2, "second");
  releaseFirst();
  assert.equal(await p1, undefined);
  assert.equal(curtainActive, false);
  assert.equal(ctrl.isInFlight(), false);
});

test("SplashScreenController.dismissBuffered enforces minimum dwell before slow dissolve", async () => {
  let fakeNow = 1000;
  const slept = [];
  const splash = new SplashScreenController(null, undefined, fakeNow);
  splash.setStageDone("wasm");
  splash.setStageDone("manifests");
  splash.setStageDone("lobby");
  splash.setStageDone("stage");

  // Simulate very fast cached load (only 200ms elapsed since boot)
  fakeNow = 1200;
  await splash.dismissBuffered({
    minVisibleMs: 1250,
    readyHoldMs: 360,
    fadeMs: 0,
    settleFrames: 0,
    nowMs: () => fakeNow,
    sleep: async (ms) => {
      slept.push(ms);
      fakeNow += ms;
    },
  });

  assert.deepEqual(slept, [1050], "must wait remaining minVisibleMs (1250 - 200 = 1050ms) so splash never flashes");
  assert.equal(splash.getSnapshot(fakeNow).dismissed, true);
  assert.equal(splash.getSnapshot(fakeNow).progress, 100);
  splash.dispose();
});

test("LazyAssetManager deduplicates concurrent ensure() calls and retries cleanly after failure", async () => {
  const mgr = new LazyAssetManager();
  let calls = 0;
  let shouldFail = true;

  mgr.register(
    "cash_shop",
    async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 10));
      if (shouldFail) {
        throw new Error("Transient 503");
      }
      return { product_count: 142 };
    },
    "Cash Shop"
  );

  // Concurrent calls during failure share the single in-flight promise
  const [r1, r2] = await Promise.allSettled([mgr.ensure("cash_shop"), mgr.ensure("cash_shop")]);
  assert.equal(r1.status, "rejected");
  assert.equal(r2.status, "rejected");
  assert.equal(calls, 1);
  assert.equal(mgr.getStatus("cash_shop"), "error");

  // Retry succeeds and caches result across concurrent callers
  shouldFail = false;
  const [ok1, ok2] = await Promise.all([mgr.ensure("cash_shop"), mgr.ensure("cash_shop")]);
  assert.equal(calls, 2);
  assert.equal(ok1.product_count, 142);
  assert.equal(ok2.product_count, 142);
  assert.equal(mgr.isLoaded("cash_shop"), true);

  // Subsequent ensure() returns cached value with zero extra loader calls
  const ok3 = await mgr.ensure("cash_shop");
  assert.equal(ok3.product_count, 142);
  assert.equal(calls, 2);
  mgr.dispose();
});

test("LazyAssetManager runs idle prefetches sequentially by priority and promotes on-demand ensure()", async () => {
  const idleCallbacks = [];
  let nextHandle = 1;
  let fakeNow = 0;

  const mgr = new LazyAssetManager({
    requestIdle(cb) {
      const id = nextHandle++;
      idleCallbacks.push({ id, cb });
      return id;
    },
    cancelIdle(handle) {
      const idx = idleCallbacks.findIndex((x) => x.id === handle);
      if (idx >= 0) idleCallbacks.splice(idx, 1);
    },
    now: () => (fakeNow += 12),
  });

  const order = [];
  mgr.register("world_ruben", async () => {
    order.push("world_ruben");
    return "ruben";
  });
  mgr.register("fx_catalog", async () => {
    order.push("fx_catalog");
    return "fx";
  });
  mgr.register("skill_tree", async () => {
    order.push("skill_tree");
    return "skills";
  });

  // Schedule out of priority order — lowest priority number runs first
  mgr.scheduleIdlePrefetch("world_ruben", 30);
  mgr.scheduleIdlePrefetch("skill_tree", 20);
  mgr.scheduleIdlePrefetch("fx_catalog", 10);

  // User demands world_ruben immediately before idle fires -> promoted without double run!
  const promoted = await mgr.ensure("world_ruben");
  assert.equal(promoted, "ruben");
  assert.deepEqual(order, ["world_ruben"]);

  // Drain idle slices: fx_catalog (10) then skill_tree (20)
  while (idleCallbacks.length > 0) {
    const next = idleCallbacks.shift();
    next.cb();
    await new Promise((r) => setTimeout(r, 0));
  }

  assert.deepEqual(order, ["world_ruben", "fx_catalog", "skill_tree"]);
  const telemetry = mgr.getTelemetry();
  assert.equal(telemetry.loadedCount, 3);
  assert.deepEqual(telemetry.idlePrefetchedKeys.sort(), ["fx_catalog", "skill_tree"]);
  mgr.dispose();
});

test("index.html embeds zero-FOUC #el-title-menu shell (no broken #el-splash), bespoke WebP art, and lazy-loads offscreen HUD images", () => {
  const html = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(WEB_DIR, "src", "ui", "elswordHud.css"), "utf8");
  assert.equal(html.includes('id="el-splash"'), false, "broken first #el-splash overlay must not exist in index.html");
  assert.ok(html.includes('id="el-title-menu"'), "index.html must boot directly into #el-title-menu");
  assert.ok(html.includes("z-index: 9000"), "title menu z-index must sit above lobby/modals and below portrait lock");
  assert.ok(html.includes("/title/title_daylight_campus.webp"), "index.html must preload primary title campus key art");
  assert.ok(html.includes("/splash/splash-keyart-sky.webp"), "index.html must preload secondary sky-sanctum key art");
  assert.ok(css.includes("/title/title_daylight_campus.webp"), "CSS must reference title campus key art");
  assert.ok(css.includes("/splash/splash-keyart-sky.webp"), "CSS must reference sky-sanctum key art");

  for (const assetName of ["splash-keyart-sky.webp", "splash-keyart-portal.webp", "splash-crest.webp"]) {
    const assetPath = path.join(WEB_DIR, "public", "splash", assetName);
    assert.ok(fs.existsSync(assetPath), `artwork must exist: ${assetPath}`);
    const buf = fs.readFileSync(assetPath);
    assert.ok(buf.byteLength > 10_000, `artwork must be non-trivial WebP: ${assetName}`);
    assert.equal(buf.subarray(0, 4).toString("ascii"), "RIFF", `${assetName} must start with RIFF header`);
    assert.equal(buf.subarray(8, 12).toString("ascii"), "WEBP", `${assetName} must be valid WEBP container`);
  }

  const imgTags = html.match(/<img\b[^>]*>/g) ?? [];
  assert.ok(imgTags.length >= 1, `expected >= 1 HUD/drawer image in index.html, got ${imgTags.length}`);
  assert.ok(
    !html.includes("/staging/assets/ui/menu_"),
    "legacy /staging/assets/ui/menu_*.png icons must stay replaced by celestial HUD icons"
  );
  assert.ok(
    imgTags.every((tag) => tag.includes('loading="lazy"')),
    "every <img> in index.html must use loading=\"lazy\""
  );
});

test("SkillFxManager registers full FX catalog without eagerly downloading GLBs and preloads per-hero on demand", async () => {
  const fetchedUrls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    fetchedUrls.push(s);
    if (s.endsWith("/fx_manifest.json")) {
      return new Response(
        JSON.stringify({
          schema_version: 2,
          fx_count: 2,
          sfx_count: 1,
          fx: {
            shockwave: { path: "fx/shockwave.glb" },
            mega_slash: { path: "fx/mega_slash.glb" },
          },
          templets: {},
          effect_sets: {},
          skill_timelines: {},
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (s.endsWith("/hero_fx_manifest.json")) {
      return new Response(
        JSON.stringify({
          fx: {
            rena_aero_tornado: { hero: "rena", path: "fx/heroes/rena_aero_tornado.glb" },
            aisha_meteor_call: { hero: "aisha", path: "fx/heroes/aisha_meteor_call.glb" },
          },
          templets: {},
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    // Simulate missing/empty GLB for non-browser unit test (ensureTemplate handles non-ok cleanly)
    return new Response(null, { status: 404 });
  };

  try {
    const fxMgr = new SkillFxManager(new THREE.Scene());
    await fxMgr.loadFromManifest("/staging/assets");

    assert.equal(fxMgr.totalCatalogCount, 4);
    assert.equal(fxMgr.loadedCount, 0, "default loadFromManifest must NOT eagerly fetch any GLBs");
    assert.equal(
      fetchedUrls.filter((u) => u.endsWith(".glb")).length,
      0,
      "zero .glb requests should be fired during manifest catalog registration"
    );

    // Preload ONLY Rena's FX + core combat FX (shockwave), NEVER Aisha's or Elsword's mega_slash!
    await fxMgr.preloadHeroFx("rena");
    const glbFetches = fetchedUrls.filter((u) => u.endsWith(".glb"));
    assert.ok(glbFetches.some((u) => u.endsWith("rena_aero_tornado.glb")), "must fetch Rena FX");
    assert.ok(glbFetches.some((u) => u.endsWith("shockwave.glb")), "must fetch core shockwave FX");
    assert.ok(!glbFetches.some((u) => u.endsWith("aisha_meteor_call.glb")), "must NOT fetch Aisha FX");
    assert.ok(!glbFetches.some((u) => u.endsWith("mega_slash.glb")), "must NOT fetch Elsword mega_slash FX");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("Initial town NPC loading is never gated behind `if (!pose)` and decouples from worlds_manifest", () => {
  const mainSrc = fs.readFileSync(path.join(WEB_DIR, "src", "main.ts"), "utf8");
  const enterIdx = mainSrc.indexOf("async onEnterWorld(char)");
  assert.ok(enterIdx > 0, "main.ts must define onEnterWorld");
  const enterSlice = mainSrc.slice(enterIdx, enterIdx + 4200);

  // Extract the `if (!pose && coreRef) { ... }` block and verify initInitialWorldPortals is NOT trapped inside it
  const ifPoseMatch = enterSlice.match(/if\s*\(!pose\s*&&\s*coreRef\)\s*\{([\s\S]*?)\}/);
  assert.ok(ifPoseMatch, "onEnterWorld should keep fallback pose initialization block");
  assert.equal(
    ifPoseMatch[1].includes("initInitialWorldPortals"),
    false,
    "initInitialWorldPortals MUST NOT be gated inside `if (!pose && coreRef)` (pose is already set by world_ruben)"
  );
  assert.ok(
    enterSlice.includes("initInitialWorldPortals(\"ruben_village\", worldData.linemap)"),
    "onEnterWorld must unconditionally hydrate initial Ruben Village NPCs and portals"
  );
  assert.ok(
    enterSlice.includes("renderer.ensureWorldTownNpcs(enterZone)"),
    "onEnterWorld must ensure town NPCs are hydrated for the entered zone"
  );
  assert.ok(
    mainSrc.includes('lazyAssets.register(\n    "town_npcs_manifest"'),
    "main.ts must register town_npcs_manifest on LazyAssetManager"
  );
  assert.ok(
    mainSrc.includes('lazyAssets.scheduleIdlePrefetch("town_npcs_manifest", 25)'),
    "main.ts must idle-prefetch town_npcs_manifest ahead of world_ruben"
  );

  // Verify initInitialWorldPortals launches ensureWorldTownNpcs BEFORE awaiting worlds_manifest
  const initPortalsIdx = mainSrc.indexOf("initInitialWorldPortals = async");
  assert.ok(initPortalsIdx > 0);
  const initPortalsBody = mainSrc.slice(initPortalsIdx, initPortalsIdx + 500);
  const npcCallPos = initPortalsBody.indexOf("renderer.ensureWorldTownNpcs(slug)");
  const worldsManifestPos = initPortalsBody.indexOf('lazyAssets\n      .ensure("worlds_manifest")');
  assert.ok(
    npcCallPos > 0 && worldsManifestPos > npcCallPos,
    "initInitialWorldPortals must launch ensureWorldTownNpcs before waiting on worlds_manifest"
  );

  // Strict boot-readiness ordering: titleMenu.setReady(true) MUST happen AFTER worldClient,
  // titleAuthModal, and initInitialWorldPortals are wired so early title taps never hit null refs!
  const readyTrueIdx = mainSrc.indexOf("titleMenu.setReady(true);");
  const worldClientAssignIdx = mainSrc.indexOf("worldClientRef = worldClient;");
  const authModalAssignIdx = mainSrc.indexOf("titleAuthModalRef = titleAuthModal;");
  assert.ok(
    readyTrueIdx > worldClientAssignIdx &&
      readyTrueIdx > authModalAssignIdx &&
      readyTrueIdx > initPortalsIdx,
    "titleMenu.setReady(true) must execute strictly after worldClient, titleAuthModal, and initInitialWorldPortals are wired"
  );
});

test("TownNpcManager retries transient manifest failures, deduplicates concurrent GLB fetches, and self-heals idempotently", async () => {
  const { TownNpcManager } = await import("../src/scene/townNpcManager.ts");
  const { createShaderGlobals } = await import("../src/scene/characterShaders.ts");
  const { WorldGroundConformer } = await import("../src/scene/worldGroundConformer.ts");

  // Build a minimal valid binary GLB (1 empty scene, zero external buffers)
  const gltfJson = JSON.stringify({ asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: "NpcRoot" }] });
  const jsonBytes = Buffer.from(gltfJson, "utf8");
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const paddedJson = Buffer.concat([jsonBytes, Buffer.alloc(jsonPad, 0x20)]);
  const totalLen = 12 + 8 + paddedJson.length;
  const glbBuf = Buffer.alloc(totalLen);
  glbBuf.write("glTF", 0, "ascii");
  glbBuf.writeUInt32LE(2, 4);
  glbBuf.writeUInt32LE(totalLen, 8);
  glbBuf.writeUInt32LE(paddedJson.length, 12);
  glbBuf.writeUInt32LE(0x4e4f534a, 16); // JSON chunk
  paddedJson.copy(glbBuf, 20);

  let manifestFetches = 0;
  let glbFetches = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes("town_npcs_manifest.json")) {
      manifestFetches += 1;
      if (manifestFetches === 1) {
        return new Response("gateway timeout", { status: 503 });
      }
      return new Response(
        JSON.stringify({
          schema_version: 1,
          model_count: 1,
          placement_count: 2,
          sfx_count: 0,
          models: {
            anne: {
              glb_path: "npcs/anne.glb",
              glb_bytes: glbBuf.byteLength,
              mesh_count: 1,
              image_count: 1,
              clips: ["Wait01"],
            },
          },
          worlds: {
            ruben_village: [
              {
                house_id: "HI_ANNE_HOUSE",
                npc_key: "anne",
                name: "Anne",
                title: "Accessory Shop",
                role: "shop",
                services: ["shop"],
                greeting: "Welcome!",
                pos: [1200, 0, 100],
                rot_deg: [0, 0, 0],
                scale: [1, 1, 1],
                join_area: 450,
                join_sfx: null,
                bye_sfx: null,
              },
              {
                house_id: "HI_ANNE_TWIN",
                npc_key: "anne",
                name: "Anne Twin",
                title: "Accessory Shop",
                role: "shop",
                services: ["shop"],
                greeting: "Welcome!",
                pos: [1800, 0, 100],
                rot_deg: [0, 0, 0],
                scale: [1, 1, 1],
                join_area: 450,
                join_sfx: null,
                bye_sfx: null,
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (s.includes("npcs/anne.glb")) {
      glbFetches += 1;
      return new Response(glbBuf, { status: 200, headers: { "Content-Type": "model/gltf-binary" } });
    }
    return new Response(null, { status: 404 });
  };

  try {
    const mgr = new TownNpcManager(new THREE.Scene(), createShaderGlobals(), 4, 0.01, "/staging/assets");
    const conformer = new WorldGroundConformer();

    // Concurrent calls for the same world deduplicate into 1 load and recover from first 503 manifest response
    const [c1, c2] = await Promise.all([
      mgr.ensureWorldNpcsLoaded("ruben_village", conformer),
      mgr.ensureWorldNpcsLoaded("ruben_village", conformer),
    ]);
    assert.equal(c1, 2);
    assert.equal(c2, 2);
    assert.equal(manifestFetches, 2, "must automatically retry transient 503 manifest failure once");
    assert.equal(glbFetches, 1, "two placements sharing 'anne' model must deduplicate into 1 GLB fetch");
    assert.equal(mgr.getActiveCount(), 2);
    assert.equal(mgr.getPlacementByHouseId("HI_ANNE_HOUSE")?.name, "Anne");

    // Repeated ensureWorldNpcsLoaded on already-loaded world is a zero-fetch idempotent no-op
    const c3 = await mgr.ensureWorldNpcsLoaded("ruben_village", conformer);
    assert.equal(c3, 2);
    assert.equal(glbFetches, 1);

    // Zero-allocation plate pooling: sampleProximityAndPlates reuses the same plate object across frames
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 0.2, 500);
    cam.position.set(12, 2, 10);
    cam.lookAt(12, 1, -1);
    cam.updateMatrixWorld(true);
    const s1 = mgr.sampleProximityAndPlates([1200, 0, 100], cam, 1280, 720);
    assert.ok(s1.plates.length >= 1, "expected visible projected NPC plate");
    const firstPlateRef = s1.plates[0];
    const s2 = mgr.sampleProximityAndPlates([1205, 0, 100], cam, 1280, 720);
    assert.equal(s2.plates[0], firstPlateRef, "plateScratch must reuse pooled ProjectedNpcPlate instances");

    // Intentionally empty world (e.g. velder_ship_to_hamel) confirms once and stays O(1) idempotent
    const empty1 = await mgr.ensureWorldNpcsLoaded("velder_ship_to_hamel", conformer);
    const empty2 = await mgr.ensureWorldNpcsLoaded("velder_ship_to_hamel", conformer);
    assert.equal(empty1, 0);
    assert.equal(empty2, 0);
    assert.equal(manifestFetches, 2);

    const diag = mgr.getDiagnostics();
    assert.equal(diag.activeWorldSlug, "velder_ship_to_hamel");
    assert.equal(diag.expectedCount, 0);
    assert.equal(diag.manifestLoaded, true);
    mgr.dispose();
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("assetLoader retries transient 503 manifest/artifact fetches while failing closed on SHA-256 mismatch", async () => {
  const { loadVerifiedManifest, fetchVerifiedArtifact } = await import("../src/scene/assetLoader.ts");
  const origFetch = globalThis.fetch;
  let manifestHits = 0;
  let artifactHits = 0;
  const payload = new TextEncoder().encode("heav3ns-verified-payload");
  const digestHex = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", payload)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.endsWith("/manifest.json")) {
      manifestHits += 1;
      if (manifestHits === 1) return new Response("edge restart", { status: 503 });
      return Response.json({
        schema_version: 1,
        pipeline: "test",
        world_scale: 0.01,
        artifacts: {
          elsword_swordman: { path: "elsword.glb", bytes: 1, sha256: "" },
          ruben_village: { path: "ruben.glb", bytes: payload.byteLength, sha256: digestHex },
          ruben_village_linemap: { path: "ruben.json", bytes: 1, sha256: "" },
        },
      });
    }
    if (s.endsWith("/ruben.glb")) {
      artifactHits += 1;
      if (artifactHits === 1) return new Response("temp 502", { status: 502 });
      return new Response(payload, { status: 200 });
    }
    return new Response(null, { status: 404 });
  };

  try {
    const m = await loadVerifiedManifest("/staging/assets");
    assert.equal(manifestHits, 2, "loadVerifiedManifest must retry transient 503");
    assert.equal(m.artifacts.ruben_village.path, "ruben.glb");

    const buf = await fetchVerifiedArtifact(m.artifacts.ruben_village, "/staging/assets");
    assert.equal(artifactHits, 2, "fetchVerifiedArtifact must retry transient 502");
    assert.equal(buf.byteLength, payload.byteLength);

    // SHA-256 mismatch must fail closed immediately without retrying
    await assert.rejects(
      fetchVerifiedArtifact({ path: "ruben.glb", bytes: payload.byteLength, sha256: "0".repeat(64) }, "/staging/assets"),
      /SHA-256 mismatch/
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("NpcDialogController.syncFrame eliminates 60 FPS innerHTML and CSS transform thrash when stationary", async () => {
  const { NpcDialogController } = await import("../src/ui/npcDialogUi.ts");

  let promptHtmlWrites = 0;
  let promptHiddenWrites = 0;
  let plateTransformWrites = 0;
  const createdButtons = [];

  const makeMockBtn = () => {
    let _html = "";
    let _hidden = true;
    let _transform = "";
    const classes = new Set();
    return {
      type: "button",
      className: "",
      dataset: {},
      style: {
        get transform() {
          return _transform;
        },
        set transform(v) {
          plateTransformWrites += 1;
          _transform = v;
        },
        display: "",
      },
      classList: {
        toggle(cls, force) {
          if (force) classes.add(cls);
          else classes.delete(cls);
        },
        has: (cls) => classes.has(cls),
      },
      get innerHTML() {
        return _html;
      },
      set innerHTML(v) {
        promptHtmlWrites += 1;
        _html = v;
      },
      get hidden() {
        return _hidden;
      },
      set hidden(v) {
        promptHiddenWrites += 1;
        _hidden = v;
      },
      addEventListener() {},
      remove() {},
    };
  };

  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement() {
      const b = makeMockBtn();
      createdButtons.push(b);
      return b;
    },
  };

  try {
    const platesRoot = { appendChild() {}, replaceChildren() {} };
    const promptBtn = makeMockBtn();
    const dialogRoot = { addEventListener() {}, hidden: true, innerHTML: "" };
    const ctrl = new NpcDialogController(platesRoot, promptBtn, dialogRoot, {
      onOpenService() {},
      onTalk() {},
      onBye() {},
    });

    const anne = {
      house_id: "HI_ANNE_HOUSE",
      npc_key: "anne",
      name: "Anne",
      title: "Accessory Shop",
      role: "shop",
      services: ["shop"],
      greeting: "Welcome!",
      pos: [1200, 0, 100],
      rot_deg: [0, 0, 0],
      scale: [1, 1, 1],
      join_area: 450,
      join_sfx: null,
      bye_sfx: null,
    };
    const plates = [
      {
        houseId: "HI_ANNE_HOUSE",
        name: "Anne",
        title: "Accessory Shop",
        role: "shop",
        screenX: 640.1,
        screenY: 320.2,
        distanceCm: 180,
        visible: true,
        inRange: true,
      },
    ];

    // Frame 1: creates plate & sets prompt once
    ctrl.syncFrame(anne, plates, () => anne, false);
    const writesAfterF1 = {
      html: promptHtmlWrites,
      hidden: promptHiddenWrites,
      transform: plateTransformWrites,
    };
    assert.equal(createdButtons.length, 1);
    assert.equal(writesAfterF1.transform, 1);
    assert.equal(createdButtons[0].style.transform, "translate3d(640px, 320px, 0) translate(-50%, -100%)");

    // Frames 2..61 with sub-0.2px jitter: ZERO prompt innerHTML writes and ZERO CSS transform writes!
    for (let i = 0; i < 60; i++) {
      plates[0].screenX = 640.1 + (i % 2 === 0 ? 0.1 : -0.1);
      plates[0].screenY = 320.2;
      ctrl.syncFrame(anne, plates, () => anne, false);
    }
    assert.equal(promptHtmlWrites, writesAfterF1.html, "stationary frames must perform 0 prompt innerHTML rebuilds");
    assert.equal(promptHiddenWrites, writesAfterF1.hidden, "stationary frames must perform 0 prompt hidden writes");
    assert.equal(plateTransformWrites, writesAfterF1.transform, "sub-0.5px jitter must perform 0 CSS transform writes");

    // Frame 62 with real >= 0.5px screen motion: updates transform exactly once
    plates[0].screenX = 645.0;
    ctrl.syncFrame(anne, plates, () => anne, false);
    assert.equal(plateTransformWrites, writesAfterF1.transform + 1);
    assert.equal(createdButtons[0].style.transform, "translate3d(645px, 320px, 0) translate(-50%, -100%)");
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import * as THREE from "three";

import { LazyAssetManager } from "../src/scene/lazyAssetManager.ts";
import { SkillFxManager } from "../src/scene/skillFxManager.ts";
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

test("Splash screen prevents leaking technical internals and removes all Elsword references", () => {
  const html = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
  const mainTs = fs.readFileSync(path.join(WEB_DIR, "src", "main.ts"), "utf8");
  const manifest = fs.readFileSync(path.join(WEB_DIR, "public", "manifest.webmanifest"), "utf8");

  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  assert.ok(titleMatch, "index.html must include <title>");
  assert.equal(titleMatch[1].trim(), "HEAV3NS", "document title must not mention Elsword or runtime internals");

  const splashStart = html.indexOf('<div id="el-splash"');
  const canvasStart = html.indexOf('<canvas id="viewport"');
  assert.ok(splashStart > 0 && canvasStart > splashStart, "must locate #el-splash markup block");
  const splashBlock = html.slice(splashStart, canvasStart);

  const forbiddenSplashRe =
    /\b(?:elsword|elrios|wasm|webassembly|webgl2?|x2\.exe|ec-client|manifest|manifests|frame-data|2\.5d|3d\s+hero|3d\s+lobby|kom|glb|staging)\b/i;

  assert.ok(
    !forbiddenSplashRe.test(splashBlock),
    `#el-splash markup leaked internal or Elsword text: ${splashBlock.match(forbiddenSplashRe)?.[0]}`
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

  // Verify every splash.setStageActive / setStageDone / setError call in main.ts leaks zero internals
  const splashCalls = [...mainTs.matchAll(/splash\.(?:setStageActive|setStageDone|setError)\(([^)]*)\)/g)];
  assert.ok(splashCalls.length >= 8, `expected >= 8 splash status calls in main.ts, got ${splashCalls.length}`);
  for (const m of splashCalls) {
    // Inspect message argument (2nd arg for setStage*, 1st arg for setError)
    const argsStr = m[1];
    const msgPart = m[0].includes("setError")
      ? argsStr
      : argsStr.slice(argsStr.indexOf(",") + 1);
    assert.ok(
      !forbiddenSplashRe.test(msgPart),
      `main.ts splash call leaked internal or Elsword text: ${m[0]}`
    );
  }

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

test("index.html embeds zero-FOUC #el-splash shell, bespoke WebP splash art, and lazy-loads offscreen HUD images", () => {
  const html = fs.readFileSync(path.join(WEB_DIR, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(WEB_DIR, "src", "ui", "elswordHud.css"), "utf8");
  assert.ok(html.includes('id="el-splash"'), "index.html must include #el-splash overlay");
  assert.ok(html.includes('id="el-splash-bar-fill"'), "index.html must include splash progress bar");
  assert.ok(html.includes('id="el-splash-stages"'), "index.html must include splash stage chips");
  assert.ok(html.includes('id="el-splash-retry"'), "index.html must include splash error retry button");
  assert.ok(html.includes('id="el-splash-scene-name"'), "index.html must include splash backdrop scene label");
  assert.ok(html.includes('id="el-splash-tip"'), "index.html must include splash world tip whisper");
  assert.ok(html.includes("z-index: 9500"), "splash z-index must sit above lobby/modals and below mobile portrait lock (99999)");
  assert.ok(html.includes("/splash/splash-keyart-sky.webp"), "index.html must preload primary sky-sanctum key art");
  assert.ok(html.includes("/splash/splash-crest.webp"), "index.html must preload celestial crest artwork");
  assert.ok(css.includes("/splash/splash-keyart-sky.webp"), "CSS must reference sky-sanctum key art");
  assert.ok(css.includes("/splash/splash-keyart-portal.webp"), "CSS must reference starlight gate key art");
  assert.ok(css.includes("/splash/splash-crest.webp"), "CSS must reference celestial crest artwork");

  for (const assetName of ["splash-keyart-sky.webp", "splash-keyart-portal.webp", "splash-crest.webp"]) {
    const assetPath = path.join(WEB_DIR, "public", "splash", assetName);
    assert.ok(fs.existsSync(assetPath), `splash artwork must exist: ${assetPath}`);
    const buf = fs.readFileSync(assetPath);
    assert.ok(buf.byteLength > 10_000, `splash artwork must be non-trivial WebP: ${assetName}`);
    assert.equal(buf.subarray(0, 4).toString("ascii"), "RIFF", `${assetName} must start with RIFF header`);
    assert.equal(buf.subarray(8, 12).toString("ascii"), "WEBP", `${assetName} must be valid WEBP container`);
  }

  const imgTags = html.match(/<img\b[^>]*>/g) ?? [];
  assert.ok(imgTags.length >= 10, `expected >= 10 HUD/drawer images in index.html, got ${imgTags.length}`);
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

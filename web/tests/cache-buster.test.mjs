/**
 * Automated Node unit tests for the HEAV3NS-CLIENT 4-layer Cache Buster (`net/cacheBuster.ts` + `_headers` + Vite `version.json`).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  appendCacheBuster,
  buildReloadUrlForVersion,
  checkForNewerClientVersion,
  installLiveVersionGuard,
  shouldCacheBustAssetPath,
  stripCacheBusterReloadParam,
} from "../src/net/cacheBuster.ts";

test("appendCacheBuster stamps mutable URLs cleanly and preserves existing query/hash/v params", () => {
  assert.equal(
    appendCacheBuster("/wasm/elsword_client_core.wasm", "20261223105900-abcd1234"),
    "/wasm/elsword_client_core.wasm?v=20261223105900-abcd1234"
  );
  assert.equal(
    appendCacheBuster("https://cdn.example.com/v1/assets/fx_manifest.json?foo=1#top", "20261223-a1b2"),
    "https://cdn.example.com/v1/assets/fx_manifest.json?foo=1&v=20261223-a1b2#top"
  );
  // Preserves explicit version params (e.g. per-GLB sha256 ?v=...)
  assert.equal(
    appendCacheBuster("https://cdn.example.com/v1/assets/fx/mega_slash.glb?v=deadbeef", "20261223-a1b2"),
    "https://cdn.example.com/v1/assets/fx/mega_slash.glb?v=deadbeef"
  );
  // Safe no-op in dev mode and for data:/blob: URIs
  assert.equal(appendCacheBuster("/wasm/elsword_client_core.wasm", "dev"), "/wasm/elsword_client_core.wasm");
  assert.equal(appendCacheBuster("data:image/svg+xml,abc", "20261223-a1b2"), "data:image/svg+xml,abc");
  assert.equal(appendCacheBuster("blob:https://example.com/123", "20261223-a1b2"), "blob:https://example.com/123");
});

test("shouldCacheBustAssetPath targets mutable manifests & WASM while keeping immutable media cached", () => {
  assert.equal(shouldCacheBustAssetPath("/wasm/elsword_client_core.wasm"), true);
  assert.equal(shouldCacheBustAssetPath("/staging/assets/fx_manifest.json"), true);
  assert.equal(
    shouldCacheBustAssetPath("https://heav3ns-edge-fabric.notsosuper688651.workers.dev/v1/assets/hero_fx_manifest.json"),
    true
  );
  assert.equal(shouldCacheBustAssetPath("/asset-cdn-manifest.json"), true);

  // Binary media stays CDN-cacheable unless explicitly versioned
  assert.equal(shouldCacheBustAssetPath("https://cdn.example.com/v1/assets/cashshop/icon.png"), false);
  assert.equal(shouldCacheBustAssetPath("https://cdn.example.com/v1/assets/fx/mega_slash.glb"), false);
  assert.equal(shouldCacheBustAssetPath("/v1/auth/login"), false);
});

test("stripCacheBusterReloadParam and buildReloadUrlForVersion roundtrip cleanly", () => {
  const reloaded = buildReloadUrlForVersion("https://heav3ns.example.com/?tab=bag#top", "20261223-beef");
  assert.equal(reloaded, "https://heav3ns.example.com/?tab=bag&_v=20261223-beef#top");
  assert.equal(stripCacheBusterReloadParam(reloaded), "https://heav3ns.example.com/?tab=bag#top");
});

test("checkForNewerClientVersion detects stale builds and stays silent on match or network error", async () => {
  const staleRes = await checkForNewerClientVersion({
    currentBuildId: "20261223-old",
    fetchImpl: async (url) => {
      assert.ok(String(url).startsWith("/version.json?t="));
      return new Response(JSON.stringify({ buildId: "20261223-new", builtAt: "2026-12-23T18:00:00Z" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  assert.deepEqual(staleRes, {
    stale: true,
    currentBuildId: "20261223-old",
    latestBuildId: "20261223-new",
  });

  const freshRes = await checkForNewerClientVersion({
    currentBuildId: "20261223-same",
    fetchImpl: async () =>
      new Response(JSON.stringify({ buildId: "20261223-same", builtAt: "2026-12-23T18:00:00Z" }), {
        status: 200,
      }),
  });
  assert.equal(freshRes.stale, false);

  const offlineRes = await checkForNewerClientVersion({
    currentBuildId: "20261223-old",
    fetchImpl: async () => {
      throw new Error("offline");
    },
  });
  assert.equal(offlineRes.stale, false);
});

test("installLiveVersionGuard triggers update once per buildId and enforces sessionStorage anti-loop guard", async () => {
  const store = new Map();
  const prevWindow = globalThis.window;
  const prevLocation = globalThis.location;
  const prevHistory = globalThis.history;
  const prevSession = globalThis.sessionStorage;

  let replacedHistoryUrl = null;
  const detected = [];

  try {
    globalThis.window = {};
    globalThis.location = {
      protocol: "https:",
      href: "https://heav3ns-client.notsosuper688651.workers.dev/?_v=20261223-old",
      replace() {},
    };
    globalThis.history = {
      replaceState(_s, _t, url) {
        replacedHistoryUrl = url;
      },
    };
    globalThis.sessionStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
    };

    const stop1 = installLiveVersionGuard({
      currentBuildId: "20261223-old",
      pollIntervalMs: 0,
      fetchImpl: async () =>
        new Response(JSON.stringify({ buildId: "20261223-new" }), { status: 200 }),
      onUpdateDetected: (latest, current) => detected.push({ latest, current }),
    });
    await new Promise((r) => setTimeout(r, 25));
    stop1();

    assert.equal(replacedHistoryUrl, "https://heav3ns-client.notsosuper688651.workers.dev/");
    assert.equal(detected.length, 1);
    assert.deepEqual(detected[0], { latest: "20261223-new", current: "20261223-old" });

    // Second boot for the same target buildId must NOT infinite-reload
    const stop2 = installLiveVersionGuard({
      currentBuildId: "20261223-old",
      pollIntervalMs: 0,
      fetchImpl: async () =>
        new Response(JSON.stringify({ buildId: "20261223-new" }), { status: 200 }),
      onUpdateDetected: (latest, current) => detected.push({ latest, current }),
    });
    await new Promise((r) => setTimeout(r, 25));
    stop2();
    assert.equal(detected.length, 1, "Anti-loop guard must block duplicate reloads for the same buildId");
  } finally {
    globalThis.window = prevWindow;
    globalThis.location = prevLocation;
    globalThis.history = prevHistory;
    globalThis.sessionStorage = prevSession;
  }
});

test("web/public/_headers enforces no-store on entry HTML & version.json and immutable on hashed /assets/*", () => {
  const headersPath = path.resolve(import.meta.dirname, "../public/_headers");
  assert.ok(fs.existsSync(headersPath), "Missing web/public/_headers");
  const raw = fs.readFileSync(headersPath, "utf8");
  assert.ok(raw.includes("/index.html"), "_headers must cover /index.html");
  assert.ok(raw.includes("/version.json"), "_headers must cover /version.json");
  assert.ok(raw.includes("no-cache, no-store, must-revalidate"), "_headers must disable caching on HTML/version.json");
  assert.ok(raw.includes("/assets/*") && raw.includes("immutable"), "_headers must mark hashed /assets/* immutable");
});

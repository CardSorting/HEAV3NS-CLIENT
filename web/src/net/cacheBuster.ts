/**
 * Build-Stamped Client & Manifest Cache Buster (`net/cacheBuster.ts`).
 *
 * Guarantees players on desktop, mobile browsers, PWAs, and embedded WebViews
 * always run the latest deployed client shell, WASM core, and R2 asset manifests:
 *   1. Build-time `BUILD_ID` stamped into JS (`__HEAV3NS_BUILD_ID__`), `index.html`,
 *      and `/version.json` (served `no-store` via `web/public/_headers`).
 *   2. Automatic `?v=<buildId>` query cache-busting on mutable `.json` manifests and
 *      `/wasm/*.wasm` requests (while keeping immutable media assets cache-friendly).
 *   3. Non-blocking live version check against `/version.json?t=<now>` on boot,
 *      tab resume (`visibilitychange`), and periodic intervals, with a strict
 *      `sessionStorage` anti-loop guard and CacheStorage purge before reload.
 */

export interface ClientVersionManifest {
  buildId: string;
  builtAt: string;
  assetCdnBase?: string;
}

export interface VersionCheckResult {
  stale: boolean;
  currentBuildId: string;
  latestBuildId: string | null;
}

export interface LiveVersionGuardOptions {
  currentBuildId?: string;
  versionUrl?: string;
  pollIntervalMs?: number;
  minRecheckGapMs?: number;
  fetchImpl?: typeof fetch;
  onUpdateDetected?: (latestBuildId: string, currentBuildId: string) => void;
}

const RELOAD_GUARD_KEY = "heav3ns_cache_bust_reloaded_build";

/** Reads the build ID stamped by Vite at compile time (or `"dev"` in local dev/tests). */
export function getClientBuildId(): string {
  try {
    if (typeof __HEAV3NS_BUILD_ID__ === "string" && __HEAV3NS_BUILD_ID__.trim()) {
      return __HEAV3NS_BUILD_ID__.trim();
    }
  } catch {
    // Not defined in direct Node test execution
  }
  try {
    if (typeof document !== "undefined") {
      const meta = document.querySelector<HTMLMetaElement>('meta[name="heav3ns-build-id"]');
      const val = meta?.content?.trim();
      if (val) return val;
    }
  } catch {
    // Ignore DOM access errors
  }
  return "dev";
}

/**
 * Returns true for mutable manifests (`.json`) and unhashed `.wasm` binaries that
 * should receive `?v=<buildId>` cache-busting in production builds.
 */
export function shouldCacheBustAssetPath(urlOrPath: string): boolean {
  if (!urlOrPath || urlOrPath.startsWith("data:") || urlOrPath.startsWith("blob:")) {
    return false;
  }
  const cleanPath = urlOrPath.split("#")[0].split("?")[0].toLowerCase();
  if (cleanPath.endsWith(".wasm")) return true;
  if (
    cleanPath.endsWith(".json") &&
    (cleanPath.includes("/assets/") ||
      cleanPath.includes("/staging/") ||
      cleanPath.endsWith("/asset-cdn-manifest.json"))
  ) {
    return true;
  }
  return false;
}

/**
 * Appends `v=<buildId>` to a URL while preserving existing query parameters and hash fragments.
 * No-op in `"dev"` mode, for `data:`/`blob:` URIs, or when a `v=` parameter is already present.
 */
export function appendCacheBuster(url: string, buildId = getClientBuildId()): string {
  if (!url || !buildId || buildId === "dev") return url;
  if (url.startsWith("data:") || url.startsWith("blob:")) return url;

  const hashIdx = url.indexOf("#");
  const hash = hashIdx >= 0 ? url.slice(hashIdx) : "";
  const withoutHash = hashIdx >= 0 ? url.slice(0, hashIdx) : url;

  const qIdx = withoutHash.indexOf("?");
  if (qIdx >= 0) {
    const query = withoutHash.slice(qIdx + 1);
    if (/(?:^|&)v=/.test(query)) return url;
    const sep = query.length > 0 ? "&" : "";
    return `${withoutHash}${sep}v=${encodeURIComponent(buildId)}${hash}`;
  }
  return `${withoutHash}?v=${encodeURIComponent(buildId)}${hash}`;
}

/** Removes the temporary `_v` reload-buster query param from a URL while preserving all other params. */
export function stripCacheBusterReloadParam(href: string): string {
  try {
    const parsed = new URL(href);
    if (!parsed.searchParams.has("_v")) return href;
    parsed.searchParams.delete("_v");
    return parsed.toString();
  } catch {
    return href;
  }
}

/** Builds a cache-busted reload URL for a newly detected production build. */
export function buildReloadUrlForVersion(href: string, latestBuildId: string): string {
  try {
    const parsed = new URL(href);
    parsed.searchParams.set("_v", latestBuildId);
    return parsed.toString();
  } catch {
    return href;
  }
}

/** Purges browser CacheStorage entries and unregisters any stale Service Workers. */
export async function purgeStaleBrowserCaches(): Promise<void> {
  try {
    if (typeof globalThis.caches !== "undefined" && typeof globalThis.caches.keys === "function") {
      const keys = await globalThis.caches.keys();
      await Promise.all(keys.map((k) => globalThis.caches.delete(k).catch(() => false)));
    }
  } catch {
    // Ignore storage access errors in private browsing / headless envs
  }
  try {
    if (
      typeof globalThis.navigator !== "undefined" &&
      globalThis.navigator.serviceWorker &&
      typeof globalThis.navigator.serviceWorker.getRegistrations === "function"
    ) {
      const regs = await globalThis.navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
  } catch {
    // Ignore unsupported SW environments
  }
}

/** Fetches `/version.json` with `cache: "no-store"` and checks whether a newer client build is deployed. */
export async function checkForNewerClientVersion(
  options: Pick<LiveVersionGuardOptions, "currentBuildId" | "versionUrl" | "fetchImpl"> = {}
): Promise<VersionCheckResult> {
  const currentBuildId = options.currentBuildId ?? getClientBuildId();
  if (!currentBuildId || currentBuildId === "dev") {
    return { stale: false, currentBuildId, latestBuildId: null };
  }
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return { stale: false, currentBuildId, latestBuildId: null };
  }
  const base = options.versionUrl ?? "/version.json";
  const sep = base.includes("?") ? "&" : "?";
  try {
    const resp = await fetchFn(`${base}${sep}t=${Date.now()}`, {
      cache: "no-store",
      headers: { "cache-control": "no-cache" },
    });
    if (!resp.ok) {
      return { stale: false, currentBuildId, latestBuildId: null };
    }
    const data = (await resp.json()) as Partial<ClientVersionManifest>;
    const latestBuildId = typeof data?.buildId === "string" ? data.buildId.trim() : "";
    if (!latestBuildId || latestBuildId === "dev") {
      return { stale: false, currentBuildId, latestBuildId: null };
    }
    return {
      stale: latestBuildId !== currentBuildId,
      currentBuildId,
      latestBuildId,
    };
  } catch {
    return { stale: false, currentBuildId, latestBuildId: null };
  }
}

/**
 * Installs a lightweight, loop-safe live version monitor on web origins.
 * Automatically purges stale caches and reloads once whenever a newer Cloudflare build ships.
 */
export function installLiveVersionGuard(options: LiveVersionGuardOptions = {}): () => void {
  if (typeof globalThis.window === "undefined" || typeof globalThis.location === "undefined") {
    return () => {};
  }
  const protocol = globalThis.location.protocol;
  // Never auto-reload native Capacitor shells or file:// pages
  if (protocol !== "http:" && protocol !== "https:") {
    return () => {};
  }

  // Clean up temporary ?_v= parameter from URL bar once the fresh build has booted
  try {
    const cleaned = stripCacheBusterReloadParam(globalThis.location.href);
    if (cleaned !== globalThis.location.href && typeof globalThis.history?.replaceState === "function") {
      globalThis.history.replaceState(null, "", cleaned);
    }
  } catch {
    // Ignore history API restrictions
  }

  const currentBuildId = options.currentBuildId ?? getClientBuildId();
  if (!currentBuildId || currentBuildId === "dev") {
    return () => {};
  }

  const minRecheckGapMs = options.minRecheckGapMs ?? 30_000;
  const pollIntervalMs = options.pollIntervalMs ?? 180_000;
  let lastCheckAt = 0;
  let checking = false;

  const runCheck = async (force = false): Promise<void> => {
    const now = Date.now();
    if (checking || (!force && now - lastCheckAt < minRecheckGapMs)) return;
    checking = true;
    lastCheckAt = now;
    try {
      const res = await checkForNewerClientVersion({
        currentBuildId,
        versionUrl: options.versionUrl,
        fetchImpl: options.fetchImpl,
      });
      if (!res.stale || !res.latestBuildId) return;

      // Strict anti-loop guard: never reload more than once for the same target buildId
      try {
        const alreadyReloaded = globalThis.sessionStorage?.getItem(RELOAD_GUARD_KEY);
        if (alreadyReloaded === res.latestBuildId) return;
        globalThis.sessionStorage?.setItem(RELOAD_GUARD_KEY, res.latestBuildId);
      } catch {
        // Proceed even if sessionStorage is unavailable
      }

      await purgeStaleBrowserCaches();
      if (options.onUpdateDetected) {
        options.onUpdateDetected(res.latestBuildId, currentBuildId);
        return;
      }
      const nextUrl = buildReloadUrlForVersion(globalThis.location.href, res.latestBuildId);
      globalThis.location.replace(nextUrl);
    } finally {
      checking = false;
    }
  };

  // Immediate non-blocking check on boot
  void runCheck(true);

  const onVisibility = () => {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      void runCheck(false);
    }
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibility);
  }
  const timer =
    pollIntervalMs > 0
      ? globalThis.setInterval(() => {
          void runCheck(false);
        }, pollIntervalMs)
      : null;

  return () => {
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibility);
    }
    if (timer !== null) {
      globalThis.clearInterval(timer);
    }
  };
}

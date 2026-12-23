/**
 * Cloudflare R2 Public Asset CDN Resolver (`net/cdnAssetUrl.ts`).
 *
 * Keeps the bundled mobile/web app (`web/dist`) ultra-lean (`< 5 MB`) by routing
 * heavy media assets (`audio/bgm/*.mp3`, `gacha/*.mp4`, `dungeons/maps/*.webp`,
 * `postcards/`, `cashshop/`, `banners/`, `portraits/`, `sky/`, `worlds/`, and
 * `/staging/assets/*`) to Cloudflare R2 (`heav3ns-r2-public` via `/v1/assets/*`)
 * whenever `VITE_HEAV3NS_ASSET_CDN_BASE` or `/v1/bootstrap` `asset_base_url` is set.
 *
 * In local dev & unit tests (no CDN base configured), returns the original relative
 * path unchanged so local workflows and existing disk-asset tests stay 100% intact.
 */

import {
  appendCacheBuster,
  getClientBuildId,
  shouldCacheBustAssetPath,
} from "./cacheBuster.ts";

export const OFFLOADED_PUBLIC_DIRS = Object.freeze([
  "audio",
  "gacha",
  "dungeons",
  "postcards",
  "cashshop",
  "banners",
  "portraits",
  "sky",
  "worlds",
] as const);

export const OFFLOADED_PUBLIC_PREFIXES: readonly string[] = Object.freeze(
  OFFLOADED_PUBLIC_DIRS.map((d) => `/${d}/`)
);

let runtimeAssetCdnBase: string | null = null;

function readBuildEnv(key: string): string {
  try {
    const meta = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const val = meta?.[key];
    return typeof val === "string" ? val.trim() : "";
  } catch {
    return "";
  }
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

/** Hydrates the R2 CDN asset base URL dynamically (e.g., from `GET /v1/bootstrap`). */
export function setRuntimeAssetCdnBase(url: string | null): void {
  const clean = url ? normalizeBaseUrl(url) : "";
  runtimeAssetCdnBase = /^https?:\/\//i.test(clean) ? clean : null;
}

/** Resolves the configured remote R2 CDN base URL (`https://.../v1/assets`), or `""` in local dev. */
export function getAssetCdnBaseUrl(): string {
  if (runtimeAssetCdnBase) return runtimeAssetCdnBase;
  const explicit = readBuildEnv("VITE_HEAV3NS_ASSET_CDN_BASE");
  if (explicit && /^https?:\/\//i.test(explicit)) {
    return normalizeBaseUrl(explicit);
  }
  const apiBase = readBuildEnv("VITE_HEAV3NS_API_BASE");
  const leanFlag = readBuildEnv("VITE_HEAV3NS_LEAN_BUNDLE");
  if (apiBase && /^https?:\/\//i.test(apiBase) && leanFlag !== "0") {
    return `${normalizeBaseUrl(apiBase)}/v1/assets`;
  }
  return "";
}

export function isOffloadedPublicPath(url: string): boolean {
  return OFFLOADED_PUBLIC_PREFIXES.some((prefix) => url.startsWith(prefix));
}

/**
 * Rewrites offloaded `/audio/...`, `/gacha/...`, `/dungeons/...`, `/postcards/...`,
 * `/cashshop/...`, `/banners/...`, `/portraits/...`, `/sky/...`, `/worlds/...`, and
 * `/staging/assets/...` URLs to Cloudflare R2 when a CDN base URL is active.
 */
export function resolveCdnAssetUrl(url: string, explicitCdnBase?: string): string {
  if (!url || /^https?:\/\//i.test(url) || url.startsWith("data:") || url.startsWith("blob:")) {
    return url;
  }
  const cdnBase = explicitCdnBase !== undefined ? normalizeBaseUrl(explicitCdnBase) : getAssetCdnBaseUrl();
  if (!cdnBase) return url;

  if (url.startsWith("/staging/assets/")) {
    return `${cdnBase}/${url.slice("/staging/assets/".length)}`;
  }
  if (isOffloadedPublicPath(url)) {
    return `${cdnBase}/public${url}`;
  }
  return url;
}

/** Resolves the base directory for `/staging/assets` (either remote R2 CDN or local `/staging/assets`). */
export function resolveStagingAssetBaseUrl(fallback = "/staging/assets"): string {
  const cdnBase = getAssetCdnBaseUrl();
  return cdnBase || fallback;
}

let fetchInterceptorInstalled = false;

/**
 * Installs a transparent browser `window.fetch` rewrite so any module, Three.js loader,
 * or legacy `/staging/assets/...` or offloaded public-media path automatically resolves
 * against the active Cloudflare R2 CDN (`https://.../v1/assets/...`) in production builds.
 * Safe no-op in Node tests and in local dev when no CDN base URL is configured.
 */
export function installCdnAssetFetchInterceptor(): void {
  if (fetchInterceptorInstalled) return;
  if (typeof globalThis.fetch !== "function" || typeof globalThis.window === "undefined") return;
  fetchInterceptorInstalled = true;
  const origFetch = globalThis.fetch.bind(globalThis);
  const rewrittenFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const cdnBase = getAssetCdnBaseUrl();
    const buildId = getClientBuildId();
    const applyBust = (url: string): string =>
      shouldCacheBustAssetPath(url) ? appendCacheBuster(url, buildId) : url;

    if (typeof input === "string") {
      const next = applyBust(cdnBase ? resolveCdnAssetUrl(input, cdnBase) : input);
      if (next !== input) return origFetch(next, init);
    } else if (input instanceof URL) {
      if (input.origin === globalThis.window.location.origin) {
        const rel = input.pathname + input.search;
        const resolved = cdnBase ? resolveCdnAssetUrl(rel, cdnBase) : rel;
        const next = applyBust(resolved);
        if (next !== rel) return origFetch(next, init);
      } else if (cdnBase && input.href.startsWith(cdnBase)) {
        const next = applyBust(input.href);
        if (next !== input.href) return origFetch(next, init);
      }
    } else if (typeof Request !== "undefined" && input instanceof Request) {
      try {
        const parsed = new URL(input.url);
        if (parsed.origin === globalThis.window.location.origin) {
          const rel = parsed.pathname + parsed.search;
          const resolved = cdnBase ? resolveCdnAssetUrl(rel, cdnBase) : rel;
          const next = applyBust(resolved);
          if (next !== rel) {
            return origFetch(new Request(next, input), init);
          }
        } else if (cdnBase && input.url.startsWith(cdnBase)) {
          const next = applyBust(input.url);
          if (next !== input.url) {
            return origFetch(new Request(next, input), init);
          }
        }
      } catch {
        // Ignore unparseable request URLs
      }
    }
    return origFetch(input, init);
  };
  globalThis.fetch = rewrittenFetch as typeof globalThis.fetch;
}

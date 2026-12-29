// [LAYER: INFRASTRUCTURE]
// Unified single-origin Cloudflare Worker gateway for https://play.onjoysword.top.
// Static client assets (HTML, JS, CSS, icons, version.json) bypass this Worker via
// `run_worker_first` in `wrangler.toml`; `/wasm/*` serves from Static Assets with an
// automatic R2 failover via `EDGE_FABRIC` so the WASM core can never 404; API, WebSocket,
// SSE, health, and R2 asset paths forward directly to `heav3ns-edge-fabric` over a
// zero-hop Service Binding with transient retry and structured JSON error boundaries.

const BACKEND_PREFIXES = ["/v1/", "/api/", "/internal/"];
const BACKEND_EXACT = new Set(["/health", "/healthz", "/readyz"]);
const NO_STORE_SHELL_PATHS = new Set(["/", "/index.html", "/version.json", "/asset-cdn-manifest.json"]);

function isBackendPath(pathname) {
  return BACKEND_EXACT.has(pathname) || BACKEND_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function isSafeRetryRequest(method, pathname) {
  if (method === "GET" || method === "HEAD") return true;
  if (method === "POST" && (pathname === "/v1/auth/login" || pathname === "/v1/auth/logout")) return true;
  if (method === "PUT" && pathname === "/v1/profile/sync") return true;
  return false;
}

function edgeGatewayError(status, code, message) {
  return new Response(
    JSON.stringify({
      ok: false,
      classification: "capacity",
      retryable: true,
      error: { code, message },
    }),
    {
      status,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store, max-age=0",
        "retry-after": "3",
        "x-content-type-options": "nosniff",
      },
    }
  );
}

async function handleWasmAsset(request, env, pathname) {
  try {
    const assetResp = await env.ASSETS.fetch(request);
    if (assetResp.ok || assetResp.status === 304) {
      const hdrs = new Headers(assetResp.headers);
      if (pathname.endsWith(".wasm") && !hdrs.get("content-type")?.includes("wasm")) {
        hdrs.set("content-type", "application/wasm");
      }
      hdrs.set("x-content-type-options", "nosniff");
      return new Response(assetResp.body, {
        status: assetResp.status,
        statusText: assetResp.statusText,
        headers: hdrs,
      });
    }
  } catch {
    // Fall through to R2 failover mirror below
  }

  // Automatic R2 CDN failover mirror (`/v1/assets/public/wasm/...`) if static asset misses
  if (env.EDGE_FABRIC && (request.method === "GET" || request.method === "HEAD")) {
    const fallbackUrl = new URL(request.url);
    fallbackUrl.pathname = `/v1/assets/public${pathname}`;
    fallbackUrl.search = "";
    try {
      const mirrorResp = await env.EDGE_FABRIC.fetch(
        new Request(fallbackUrl.toString(), {
          method: request.method,
          headers: request.headers,
        })
      );
      if (mirrorResp.ok || mirrorResp.status === 304) {
        const hdrs = new Headers(mirrorResp.headers);
        if (pathname.endsWith(".wasm")) {
          hdrs.set("content-type", "application/wasm");
        }
        hdrs.set("cache-control", "public, max-age=0, must-revalidate");
        hdrs.set("x-heav3ns-wasm-source", "r2-failover");
        return new Response(mirrorResp.body, {
          status: mirrorResp.status,
          statusText: mirrorResp.statusText,
          headers: hdrs,
        });
      }
    } catch {
      // Return clean 503 below
    }
  }

  return edgeGatewayError(503, "wasm_asset_unavailable", `Core asset ${pathname} is temporarily unavailable.`);
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (pathname.startsWith("/wasm/")) {
      return handleWasmAsset(request, env, pathname);
    }

    if (isBackendPath(pathname)) {
      const isWs = (request.headers.get("upgrade") ?? "").toLowerCase() === "websocket";
      const canRetry = !isWs && isSafeRetryRequest(request.method, pathname);
      const retryClone = canRetry ? request.clone() : null;
      try {
        return await env.EDGE_FABRIC.fetch(request);
      } catch (err) {
        if (retryClone) {
          try {
            return await env.EDGE_FABRIC.fetch(retryClone);
          } catch {
            // Fall through to structured JSON error
          }
        }
        const detail = err instanceof Error ? err.message : "Upstream edge fabric unreachable";
        return edgeGatewayError(503, "edge_fabric_unavailable", detail);
      }
    }

    const assetResp = await env.ASSETS.fetch(request);
    if (NO_STORE_SHELL_PATHS.has(pathname) && assetResp.ok) {
      const hdrs = new Headers(assetResp.headers);
      hdrs.set("cache-control", "no-cache, no-store, must-revalidate");
      hdrs.set("pragma", "no-cache");
      hdrs.set("expires", "0");
      hdrs.set("x-content-type-options", "nosniff");
      return new Response(assetResp.body, {
        status: assetResp.status,
        statusText: assetResp.statusText,
        headers: hdrs,
      });
    }
    return assetResp;
  },
};

// [LAYER: INFRASTRUCTURE]
// Unified single-origin Cloudflare Worker gateway for https://play.onjoysword.top.
// Static client assets (HTML, JS, CSS, icons, WASM, version.json) bypass this Worker
// via `run_worker_first` in `wrangler.toml`; API, WebSocket, SSE, health, and R2 asset
// paths forward directly to `heav3ns-edge-fabric` over the zero-hop Service Binding.

const BACKEND_PREFIXES = ["/v1/", "/api/", "/internal/"];
const BACKEND_EXACT = new Set(["/health", "/healthz", "/readyz"]);

function isBackendPath(pathname) {
  return BACKEND_EXACT.has(pathname) || BACKEND_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (isBackendPath(pathname)) {
      return env.EDGE_FABRIC.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};

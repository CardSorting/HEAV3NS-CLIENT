<!-- [LAYER: UI] -->
# Security Policy (`HEAV3NS-CLIENT`)

Security posture, trust boundaries, and vulnerability reporting guidance for the browser-native **HEAV3NS-CLIENT** presentation client.

## 1. Trust Model & Attack Surface Reduction

- **Elimination of Legacy Win32 Surface:** By replacing `x2.exe` and Win32/Wine shims with sandboxed WebGL2 + WebAssembly (`elsword_client_core.wasm`), the client eliminates native OS binary execution, kernel/DLL hooking surfaces, and local filesystem traversal.
- **Zero Client Authority Over Economy or PvP Settlement:** All authoritative wallet balances, Cash Shop purchases, matchmaking, and server state reside on `joyswordcloud` (`elsword-rust`). The browser client is strictly a presentation and input-prediction layer.
- **Cryptographic & Transport Boundaries:**
  - KNC TCP wire frames use mirrored DES-CBC + HMAC-MD5 (`core/src/knc_security.rs`) with browser CSPRNG 8-byte IVs supplied via `crypto.getRandomValues()`.
  - Browser WebSocket tunnels (`/v1/tcp-tunnel/:port`, `/v1/udp-tunnel/:port`) inherit `elsword-rust` / Cloudflare Edge session ticketing (`/v1/session/ticket` + `/v1/stream?t=...`).
- **SHA-256 Staged Asset Verification:** `web/src/scene/assetLoader.ts` verifies staged GLB and JSON asset integrity against offline-generated SHA-256 manifests.

## 2. Prohibited Practices

- Never embed API tokens, session cookies, admin secrets, or credentials in `web/src/`, `core/src/`, `tools/asset-pipeline/`, or `docs/`.
- Never bypass PvP camera locks (`cameraZoom.ts`), showcase-hero PvP queue locks (`pvpState.ts`), or Skill Page combat input blocks (`inputController.ts`).
- Never load unverified third-party remote scripts or bypass SHA-256 manifest checks for staged assets.

## 3. Reporting a Vulnerability

If you discover a wire-protocol flaw, WASM memory-safety issue, XSS/DOM injection vector in HUD/boutique renderers, or PvP lock bypass:

1. Do **not** open a public issue with exploit payloads.
2. Document the affected file(s), minimal reproduction steps, and observed impact.
3. Follow remediation controls in [`docs/SECURITY_BEST_PRACTICES.md`](docs/SECURITY_BEST_PRACTICES.md) and record permanent regression tests in `core/tests/parity_suite.rs` or `web/tests/`.

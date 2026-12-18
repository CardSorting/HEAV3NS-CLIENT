<!-- [LAYER: UI] -->
# Security Best Practices (`HEAV3NS-CLIENT`)

Binding client-side security, cryptographic, asset-integrity, and competitive-parity controls for **HEAV3NS-CLIENT**.

## 1. Cryptographic & Wire Protocol Hygiene

- **Browser CSPRNG IV Injection:** `core/src/knc_security.rs` gates `uuid::Uuid::new_v4()` out on `wasm32`; `web/src/wasm/coreBridge.ts` supplies fresh 8-byte IVs from `crypto.getRandomValues()` into `try_encrypt_frame` for every outbound KNC frame.
- **Zero Hardcoded Secrets:** No session tokens, `COMPETITIVE_ADMIN_TOKEN`, `TUNNEL_TICKET_SECRET`, or Cloudflare credentials may exist anywhere in `core/`, `tools/asset-pipeline/`, `web/`, or `docs/`.
- **Authenticated Edge & Origin Tunnels:** Production connections use `elsword-rust` / Cloudflare Edge `/v1/session/ticket` + `/v1/stream?t=...` before bridging `/v1/tcp-tunnel/:port` and `/v1/udp-tunnel/:port` (`wsTransport.ts`).

## 2. Asset Integrity & Supply-Chain Boundaries

- **SHA-256 Staged Manifest Verification:** `web/src/scene/assetLoader.ts` validates staged GLBs and JSON manifests produced offline by `tools/asset-pipeline/`.
- **Gitignored Binary Separation:** Proprietary KOG archives, extracted GLBs, textures, and OGG audio stay strictly in gitignored `staging/assets/`.
- **Minimal Dependency Surface:** `web/package.json` maintains a lean runtime dependency tree (`three: ^0.172.0` only), with `typescript` and `vite` strictly as devDependencies; `core/Cargo.toml` relies only on audited pure-Rust crates (`serde`, `thiserror`, `des`, `cbc`, `md-5`, `hmac`, `flate2`).

## 3. Competitive PvP & Client Input Integrity

- **Hard PvP Camera Lock:** `cameraZoom.ts` enforces canonical FOV and camera distance inside PvP arenas and rejects all wheel, trackpad, and pinch zoom mutations (`web/tests/camera-zoom.test.mjs`).
- **Showcase-Hero PvP Gate:** `pvpState.ts` and `inputController.ts` strictly block `Aisha`, `Chung`, and `Eve` from entering PvP queues, smuggling into arenas, or executing Z/X/skills/awakening.
- **Modal Input Isolation:** Opening the Skill Page (`inputController.ts`) strictly blocks combat, skill, awakening, and movement inputs to prevent background state desync.

## 4. Bounded Memory & Rendering Safety

- **Zero Unbounded Ribbons:** `SlashTraceRibbon` (`slashTrace.ts`) recycles pre-allocated sample slots across sustained combat ticks.
- **100G Spring Saturation:** `SpringOscillator3D` (`secondarySpringPhysics.ts`) clamps extreme impulse spikes (`100G` ceiling) and handles teleport discontinuities cleanly without `NaN` or exploding transforms.

See [`SECURITY.md`](../SECURITY.md) for reporting procedures.

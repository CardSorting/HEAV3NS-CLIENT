<!-- [LAYER: UI] -->
# PB-001: Local WASM Build, Offline Asset Staging & Live Tunnel Dev

- **Scope:** Building `elsword_client_core.wasm`, staging gitignored KOG assets under `staging/assets/`, running offline mesh/pose audits, and starting the Vite dev server against local `elsword-rust`.
- **Related:** [`GETTING_STARTED.md`](../GETTING_STARTED.md) · [`PROVENANCE.md`](../PROVENANCE.md) · [`KB-01`](../knowledgebase/01-rust-wasm-core-and-wire-protocol.md) · [`KB-02`](../knowledgebase/02-offline-asset-pipeline-and-formats.md)

## Triage at a glance

| Symptom / Stage | Root Cause / Purpose | Operator Action |
|---|---|---|
| `wasm32-unknown-unknown` target missing | Rust toolchain lacks WebAssembly target | Run `rustup target add wasm32-unknown-unknown` |
| Web tests fail with missing GLB / manifest | Local `staging/assets/` not staged or out of date | Re-run offline extractors against local KOG `client/data/` and `ClientScript/` |
| Cash Shop 3D gear shows inverted winding or broken UV/alpha | Stale GLB staged before `8ab8fb8` / `c1c7b85` fixes | Re-run `gear_mesh_extractor.py`, `cashshop_extractor.py`, and `audit_cashshop_meshes.py` |
| WebSocket tunnel fails on `127.0.0.1:8080` | Local `elsword-rust` server not running | Start `elsword-rust` locally or use offline PvP Epic NPC fallback |

## Safety invariant

1. **Never Commit `staging/assets/`:** Compiled GLBs, OGG audio, UI sprites, and manifests MUST remain gitignored. Verify `git status --short` contains zero binary asset files before committing.
2. **Never Diverge Mirrored Rust Modules Silently:** Any edit to the 8 mirrored files in `core/src/` MUST follow the sync procedure in [`PROVENANCE.md`](../PROVENANCE.md).
3. **Sequential Cargo Execution:** Run `cargo test` and `cargo build --target wasm32-unknown-unknown` sequentially to avoid Windows file lock contention inside `core/target/`.

## Remediation steps

1. **Verify and Build Rust Core + WASM:**
   ```powershell
   cargo test --manifest-path core/Cargo.toml
   cargo build --manifest-path core/Cargo.toml --target wasm32-unknown-unknown --release
   ```
2. **Run Offline Asset Staging (when local KOG data is updated):**
   ```powershell
   python tools/asset-pipeline/build_phase1_assets.py --kom-dir <path-to-client-data> --script-dir <path-to-ClientScript>
   python tools/asset-pipeline/audit_cashshop_meshes.py
   python tools/asset-pipeline/audit_poses.py
   ```
3. **Verify Web Client & Start Local Dev Server:**
   ```powershell
   npm --prefix web run typecheck
   npm --prefix web test
   npm --prefix web run build
   npm --prefix web run dev
   ```
4. **Open Local Presentation Client:**
   Navigate to `http://127.0.0.1:5178/` (with optional local `elsword-rust` on `127.0.0.1:8080`).

## Verification

- `cargo test --manifest-path core/Cargo.toml` -> `9/9` passed.
- `npm --prefix web run verify` -> TypeScript typecheck `0` errors, `102/102` web tests passed, Vite production build succeeded.
- `git status --short` -> zero tracked files under `staging/assets/`.

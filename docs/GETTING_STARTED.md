<!-- [LAYER: UI] -->
# Getting Started (`HEAV3NS-CLIENT`)

Local toolchain setup, Rust/WASM compilation, offline asset staging, test verification, and development server startup for **HEAV3NS-CLIENT**.

## 1. Prerequisites

| Tool | Minimum Version | Purpose |
|---|---|---|
| Rust + `cargo` | 1.80+ with `wasm32-unknown-unknown` target | Builds native test suite and `elsword_client_core.wasm` |
| Python | 3.10+ | Runs deterministic offline KOM/KSM/KAC -> GLB asset pipeline |
| Node.js + `npm` | 20+ (native `node --test` runner) | Runs Vite dev/build, TypeScript typecheck, 102 web unit tests, and `docs-check` / `docs-roll` |
| Local `elsword-rust` (optional) | `127.0.0.1:8080` | Live WebSocket TCP/UDP tunnel & PvP arena queue integration |

Install the WebAssembly target if not already present:

```powershell
rustup target add wasm32-unknown-unknown
```

## 2. Build & Verify Rust Core (`core/`)

```powershell
cargo test --manifest-path core/Cargo.toml
cargo build --manifest-path core/Cargo.toml --target wasm32-unknown-unknown --release
```

## 3. Stage Offline Assets (`tools/asset-pipeline/`)

Compiled browser assets are excluded from Git and staged locally under `staging/assets/` with SHA-256 manifests:

```powershell
python tools/asset-pipeline/build_phase1_assets.py --kom-dir <path-to-client-data> --script-dir <path-to-ClientScript>
python -m unittest discover -s tools/asset-pipeline -p "test_*.py" -v
```

> See [`PB-001`](playbooks/PB-001-local-build-wasm-and-asset-staging.md) for full multi-extractor staging details (PvP arenas, Epic NPCs, Cash Shop meshes, idle poses, and Zenith v6 fashion index).

## 4. Install, Verify & Run the Web Client (`web/`)

```powershell
npm --prefix web install
npm --prefix web run typecheck
npm --prefix web test
npm --prefix web run build
npm --prefix web run dev
```

Open `http://127.0.0.1:5178/` in a WebGL2-capable browser. When testing live multiplayer tunnels, ensure `elsword-rust` is running locally on `127.0.0.1:8080`.

## 5. Documentation Zero-Drift Verification

```powershell
node bin/docs-roll.mjs --check
node bin/docs-check.mjs .
```

See [`PB-002`](playbooks/PB-002-verification-gates-and-docs-governance.md) for the complete pre-commit verification sequence.

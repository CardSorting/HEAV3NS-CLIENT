<!-- [LAYER: UI] -->
# HEAV3NS-CLIENT — Browser-Native Elsword Client

An independently implemented, browser-native Elsword presentation client built under **Executive Commission EC-CLIENT-01** (`Phase 0` + `Phase 1` bounded authorization).

- **Zero `x2.exe` runtime dependency.**
- **Zero `BROCWIN` / Wine-Assembly / Win32 emulation machinery.**
- **Reuses production `joyswordcloud` (`elsword-rust`) networking directly** via standard browser WebSockets (`/v1/tcp-tunnel/:port` and `/v1/udp-tunnel/:port`) and mirrored pure-Rust wire codecs compiled to WebAssembly (`elsword_client_core.wasm`).
- **Compiled browser assets stay strictly outside Git** (staged locally in `staging/assets/` with SHA-256 content-addressed manifests).

## Architecture

| Directory | Responsibility |
|---|---|
| `core/` | Pure-Rust crate (`elsword-client-core`) mirroring `knc_security`, `udp_relay`, `companion_nav`, and `companion_physics` from `joyswordcloud @ 7402646` (compiled to native for tests and `wasm32-unknown-unknown` for browser). |
| `tools/asset-pipeline/` | Deterministic Python offline asset compiler converting local KOM V.0.3 + DirectX `.x`/`.y` + `KSM` v0x0200 + **`KAC` v0x0100** + `LineMap` Lua into glTF 2.0 / GLB + JSON + SHA-256 `manifest.json` under gitignored `staging/assets/`. |
| `web/` | TypeScript + Vite 6 + Three.js WebGL2 presentation client loading `elsword_client_core.wasm` and SHA-256 verified staged GLBs. |
| `bin/` | Deterministic documentation validator ([`docs-check.mjs`](bin/docs-check.mjs)) and changelog/roadmap autoroller ([`docs-roll.mjs`](bin/docs-roll.mjs)). |
| `docs/` | Full engineering documentation portal ([`docs/README.md`](docs/README.md)): architecture, knowledgebase (`KB-01`–`KB-04`), binary specs, ADRs, playbooks, post-mortems, and audits. |

## Build & Verification

### 1. Rust Core (Native Parity Tests + WebAssembly Build)
```powershell
cargo test --manifest-path core/Cargo.toml
cargo build --manifest-path core/Cargo.toml --target wasm32-unknown-unknown --release
```

### 2. Offline Asset Pipeline (Local Staging — Excluded from Git)
```powershell
python tools/asset-pipeline/build_phase1_assets.py --kom-dir <path-to-client-data> --script-dir <path-to-ClientScript>
python -m unittest discover -s tools/asset-pipeline -p "test_*.py" -v
```

### 3. Browser Client (Typecheck, WASM Tests, Build & Local Dev against `127.0.0.1:8080`)
```powershell
npm --prefix web install
npm --prefix web run typecheck
npm --prefix web test
npm --prefix web run build
npm --prefix web run dev
```

Open `http://127.0.0.1:5178/` while local production `elsword-rust` is running on `127.0.0.1:8080`.

### 4. Deterministic Documentation Governance
```powershell
node bin/docs-roll.mjs --check
node bin/docs-check.mjs .
```

See [`docs/README.md`](docs/README.md), [`AGENTS.md`](AGENTS.md), [`CONTRIBUTING.md`](CONTRIBUTING.md), [`SECURITY.md`](SECURITY.md), [`CHANGELOG.md`](CHANGELOG.md), and [`ROADMAP.md`](ROADMAP.md).

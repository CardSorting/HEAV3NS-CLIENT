<!-- [LAYER: UI] -->
# Performance Benchmarks & Footprint Ledger (`HEAV3NS-CLIENT`)

Empirical build, bundle, binary-footprint, test-latency, and physics-convergence baselines **Observed** on `2026-12-18` against commit `579bbb1`.

## 1. Repository Footprint (Observed `2026-12-18`)

| Subsystem | Tracked Files | Lines of Code | Runtime / Role |
|---|---:|---:|---|
| `core/src/` | 18 | 8,418 | Pure-Rust protocol, LineMap rail physics & combat engine |
| `core/tests/` | 1 | 816 | Native Rust parity integration suite |
| `tools/asset-pipeline/` | 25 | 14,697 | Deterministic offline KOM/KSM/KAC/DirectX -> GLB compiler |
| `web/src/` | 110 | 46,314 | TypeScript + Three.js WebGL2 client, factories, shaders & UI |
| `web/tests/` | 23 | 7,071 | Unit, shader, physics, PvP, stylist & WASM integration tests |
| `bin/` | 2 | 665 | Deterministic `docs-check.mjs` & `docs-roll.mjs` governance tools |
| **Total Codebase** | **179** | **77,981** | **Zero proprietary binary assets in Git** |

## 2. Production Artifact Sizes (Observed `2026-12-18`)

| Artifact | Build Command | Raw Size | Gzip Size | Notes |
|---|---|---:|---:|---|
| `elsword_client_core.wasm` | `cargo build --manifest-path core/Cargo.toml --target wasm32-unknown-unknown --release` | `554,182 B` (`541.19 KiB`) | N/A | `opt-level = "s"`, `lto = true`, `codegen-units = 1`, `panic = "abort"` |
| `web/dist/index.html` | `npm --prefix web run build` (`vite v6.4.6`, `2.98 s`) | `27.08 kB` | `6.51 kB` | Entry HTML shell |
| `web/dist/assets/index-*.css` | `npm --prefix web run build` | `210.43 kB` | `36.14 kB` | Desktop + mobile-first landscape HUD & Gacha Boutique CSS |
| `web/dist/assets/index-*.js` | `npm --prefix web run build` (`106` modules) | `1,217.03 kB` | `325.63 kB` | Includes `three@0.172.0` + full presentation runtime; chunk-splitting tracked in [`roadmap/next.md`](roadmap/next.md) |

## 3. Verification Feedback Speed (Observed `2026-12-18`)

| Verification Gate | Measured Wall Time | Result |
|---|---:|---|
| `node bin/docs-roll.mjs --check` + `node bin/docs-check.mjs .` | `< 1.0 s` | **PASSED** (`0` errors) |
| `python -m unittest discover -s tools/asset-pipeline -p "test_*.py" -v` | `1.35 s` | `4/5` passed (`1` open drift `F-002`) |
| `npm --prefix web run build` | `2.98 s` | **PASSED** (`106` modules) |
| `npm --prefix web test` (`102` tests across `22` suites) | `4.88 s` | **102/102 passed** |
| `cargo test --manifest-path core/Cargo.toml` (`9` tests, warm build) | `~6.0 s` (`0.96 s` test exec) | **9/9 passed** |

## 4. Runtime Physics, Rendering & Corpus Benchmarks (Observed)

| Domain | Metric | Observed Bound | Proof Suite |
|---|---|---|---|
| **Secondary Spring Physics v3** | Framerate convergence (`30 / 60 / 120 FPS`) | `< 0.25 deg` delta at identical timestamps | `web/tests/secondary-spring-physics.test.mjs` |
| **Secondary Spring Physics v3** | Cross-axis roll & scale determinant (`Rena Bone13`, `Ara Bone09`) | `0.000 cm` roll, `det(S) === 1.0` | `web/tests/secondary-spring-physics.test.mjs` |
| **Secondary Spring Physics v3** | Unkeyframed bone drift over `1,000` frames | `0` (bit-exact zero drift) | `web/tests/secondary-spring-physics.test.mjs` |
| **Zenith v6 Fashion Stylist** | Harmony across `8` heroes x `5` concrete strategies | `>= 78%` harmony, `0` novelty leaks, `0` slot collisions (`772.2 ms`) | `web/tests/fashion-stylist.test.mjs` |
| **Phase 0 Binary Corpus** | Full `KOM` (`145` files) & `KAC` (`998` files) decode | `88,829` KOM entries (`0` errors); `35,912,497` KAC keyframes (`0` errors) | [`EVIDENCE_LEDGER.md`](EVIDENCE_LEDGER.md) · [`KAC_SPECIFICATION.md`](KAC_SPECIFICATION.md) |

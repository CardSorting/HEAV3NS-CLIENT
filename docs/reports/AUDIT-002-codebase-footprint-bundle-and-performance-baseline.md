<!-- [LAYER: UI] -->
# AUDIT-002: Codebase Footprint, Production Bundle & Runtime Performance Baseline Audit

- **Date**: 2026-12-18
- **Commit Audited**: `579bbb1` (80-commit repository baseline)
- **Auditor**: HEAV3NS-CLIENT Engineering Verification Pass

## Scope & Method

Measured live repository file and line-of-code counts across all tracked code directories (`core/`, `tools/asset-pipeline/`, `web/`, `bin/`), executed a clean Vite 6.4.6 production build (`npm --prefix web run build`), inspected the release `wasm32-unknown-unknown` binary (`elsword_client_core.wasm`), and consolidated runtime physics, stylist, and test execution timings into [`PERFORMANCE_BENCHMARKS.md`](../PERFORMANCE_BENCHMARKS.md).

## Findings Register

| ID | Severity | Finding | Evidence | Status |
|---|---|---|---|---|
| **P-001** | Low | Vite production bundle `dist/assets/index-*.js` is `1,217.03 kB` raw (`325.63 kB` gzip), triggering Rollup's `> 500 kB` chunking advisory because `three@0.172.0`, Cash Shop Stylist, and PvP modules are bundled in a single entry chunk. | Live `npm --prefix web run build` output (`2.98 s`, `106` modules transformed). | Open |
| **P-002** | Info | Release `elsword_client_core.wasm` compiles to `554,182 B` (`541.19 KiB`) with `opt-level = "s"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`. | Direct inspection of `core/target/wasm32-unknown-unknown/release/elsword_client_core.wasm`. | Accepted |
| **P-003** | Info | `web/src/ui/elswordHud.css` references 11 runtime `/staging/assets/ui/*.png` sprites that Vite logs as runtime-resolved URLs during `vite build`; this is expected because `staging/assets/` is gitignored and served at runtime. | Live `npm --prefix web run build` output (`11` runtime URL notices, `0` build errors). | Accepted |
| **P-004** | Info | All Tier 0/1/2 verification gates complete rapidly (`docs-check` `< 1.0 s`, `web test` `102/102` in `4.88 s`, `vite build` `2.98 s`, `cargo test` `9/9` in `0.96 s` test execution). | Live measurements recorded in [`PERFORMANCE_BENCHMARKS.md`](../PERFORMANCE_BENCHMARKS.md). | Closed |

## Verification

- `npm --prefix web run build` -> **PASSED** (`2.98 s`, `dist/index.html` `27.08 kB`, `index-*.css` `210.43 kB`, `index-*.js` `1,217.03 kB`).
- `cargo test --manifest-path core/Cargo.toml` -> **9/9 passed**.
- `npm --prefix web test` -> **102/102 passed** (`4.88 s`).
- `node bin/docs-roll.mjs --check` & `node bin/docs-check.mjs .` -> **PASSED**.

## Limitations & Discrepancies

- Browser runtime FPS and WebGL2 GPU frame-time telemetry (`renderTelemetry.ts`) vary by host GPU and are not captured in headless Node CI runs; only deterministic build, bundle, WASM binary size, and physics/stylist algorithmic bounds are recorded as **Observed** here.
- Finding **P-001** (Vite chunk splitting for `three` vendor + lazy Cash Shop / PvP chunks) is queued in [`docs/roadmap/next.md`](../roadmap/next.md).

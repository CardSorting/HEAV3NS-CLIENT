<!-- [LAYER: UI] -->
# Codebase Standards (`HEAV3NS-CLIENT`)

Authoritative engineering conventions for Rust (`core/`), Python (`tools/asset-pipeline/`), TypeScript/Three.js (`web/src/`), Node governance scripts (`bin/`), and Markdown documentation (`docs/`).

## 1. Subsystem Layering & Ownership

| Path | Language / Runtime | Hard Standards |
|---|---|---|
| `core/src/**` | Rust (`rlib` + `cdylib`) | Zero OS socket I/O in `client_session.rs`; `wasm32`-clean dependencies; preserve `joyswordcloud` mirror provenance ([`PROVENANCE.md`](PROVENANCE.md)); `cargo test` must pass `100%`. |
| `tools/asset-pipeline/**` | Python 3 | Deterministic byte-for-byte GLB/JSON output; write exclusively to gitignored `staging/assets/`; normalize DirectX left-handed winding & negative-scale determinants; run `audit_cashshop_meshes.py` / `audit_poses.py` on asset changes. |
| `web/src/**` | TypeScript 5.7 + Three.js 0.172 | Strict `tsc --noEmit` zero errors; open/closed factory registration; dispose Three.js geometries/materials/textures synchronously on teardown; bounded buffers on hot loops. |
| `web/tests/**` | Node.js native `node --test` | Deterministic unit & compiled-WASM integration tests; assert both positive behavior and negative invariants (zero voice leakage, zero PvP zoom bypass, zero naked frames). |
| `bin/**` & `docs/**` | Node.js ESM & Markdown | Every `.md` starts with `<!-- [LAYER: UI] -->`; repository-relative links only; zero unclosed placeholders; 100% coverage in [`CODE_TO_DOC_MAP.md`](CODE_TO_DOC_MAP.md) & [`TEST_MATRIX.md`](TEST_MATRIX.md). |

## 2. Rust & WebAssembly Standards (`core/`)

- Keep `core/Cargo.toml` release profile size-optimized (`opt-level = "s"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`).
- Gate OS-only CSPRNG helpers (`uuid::Uuid::new_v4()`) behind `#[cfg(not(target_arch = "wasm32"))]`; accept browser `crypto.getRandomValues()` bytes explicitly across the WASM boundary.
- Validate all combat, rail, and wire-codec invariants in `core/tests/parity_suite.rs` and `web/tests/wasm-core.test.mjs`.

## 3. TypeScript, Three.js & UI Standards (`web/src/`)

- **Shader Reuse:** Share deterministic `customProgramCacheKey` across character and equipment materials (`characterShaders.ts`) to prevent WebGL program recompilation stalls.
- **Memory & GPU Lifecycle:** Never leak detached `THREE.Mesh`, `THREE.Material`, `THREE.Texture`, or `THREE.AnimationMixer` instances across equipment swaps, lobby switches, or arena transitions.
- **Responsive Mobile Discipline:** Preserve the strict mobile landscape-only lock, 5-viewport 3D frustum safe-rect containment (`showcaseFraming.ts`), and kinetic drag-to-scroll inertia (`touchDragScroll.ts`).
- **DOM Safety:** Escape or use safe DOM construction when rendering catalog labels, character names, or status text; never interpolate untrusted server payloads into raw HTML without sanitization.

## 4. Documentation & Zero-Drift Enforcement

- Run `node bin/docs-roll.mjs && node bin/docs-roll.mjs --check && node bin/docs-check.mjs .` on every change affecting files, architecture, or behavior.
- See [`DOCS_GUIDE.md`](DOCS_GUIDE.md) and [`PB-002`](playbooks/PB-002-verification-gates-and-docs-governance.md).

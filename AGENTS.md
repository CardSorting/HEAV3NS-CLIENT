<!-- [LAYER: UI] -->
# Engineering & Agent Governance Guide (`AGENTS.md`)

Authoritative operating instructions for human engineers and AI coding agents working on **HEAV3NS-CLIENT** (EC-CLIENT-01 browser-native Elsword presentation client).

## 1. Repository Architecture & Sovereign Boundaries

| Directory | Runtime | Binding Rules |
|---|---|---|
| `core/` | Rust (`rlib` + `wasm32-unknown-unknown`) | Pure-Rust protocol & 2.5D physics core (`elsword-client-core`). Never edit the 8 mirrored `joyswordcloud @ 7402646` files independently without following [`docs/PROVENANCE.md`](docs/PROVENANCE.md). |
| `tools/asset-pipeline/` | Python 3 | Deterministic offline KOM/KSM/KAC/DirectX -> GLB compiler. Outputs MUST write exclusively to gitignored `staging/assets/`. |
| `web/` | TypeScript 5.7 + Vite 6 + Three.js 0.172 | WebGL2 client, modular factories, EC-ART-01 shaders, anisotropic physics v3, PvP/Epic NPC runtime, Zenith v6 Fashion Stylist, and mobile-first landscape HUD. |
| `bin/` | Node.js ESM | Deterministic documentation governance (`docs-check.mjs`, `docs-roll.mjs`). |
| `docs/` | Markdown (`<!-- [LAYER: UI] -->`) | Authoritative specifications, knowledgebase (`KB-01`–`KB-04`), ADRs, playbooks, post-mortems, audits, changelog, and roadmap. |

## 2. Hard Invariants (Never Violate)

1. **Zero `x2.exe` / Win32 / BROCWIN Coupling:** All presentation, animation, audio, and networking runs natively in browser WebGL2 + WebAssembly + WebSockets.
2. **Zero Proprietary Assets in Git:** Never `git add` files under `staging/assets/` or raw `.kom`/`.x`/`.y`/`.ogg`/`.glb` binary dumps.
3. **Zero Fabricated Metrics:** Every test count, commit hash, LOC count, bundle size, or binary-format claim in docs MUST come from a live command run or direct file inspection ([`docs/DOCS_GUIDE.md`](docs/DOCS_GUIDE.md)).
4. **Zero-Fallback Asset & Combat Parity:** Never re-introduce placeholder untextured FX, `0.033s`/`0.1s` KOM idle stubs, cross-hero voice leakage, or PvP camera zoom bypasses.
5. **Competitive PvP Isolation:** `Aisha`, `Chung`, and `Eve` remain town-only showcase heroes with strict Z/X, skill, awakening, and PvP queue locks until full framedata/hitstun parity is formally promoted.
6. **Documentation Is a Blocking Change Surface:** Adding or renaming any `.rs`, `.py`, `.ts`, `.css`, or `.mjs` file requires updating [`docs/CODE_TO_DOC_MAP.md`](docs/CODE_TO_DOC_MAP.md) (or [`docs/TEST_MATRIX.md`](docs/TEST_MATRIX.md)), [`docs/changelog/unreleased.md`](docs/changelog/unreleased.md), and passing `docs-roll --check` + `docs-check`.

## 3. Mandatory Verification Sequence

Run these gates before concluding any code or documentation task:

```powershell
cargo test --manifest-path core/Cargo.toml
npm --prefix web run typecheck
npm --prefix web test
npm --prefix web run build
node bin/docs-roll.mjs --check
node bin/docs-check.mjs .
```

See [`docs/CONSTITUTION.md`](docs/CONSTITUTION.md), [`docs/CODEBASE_STANDARDS.md`](docs/CODEBASE_STANDARDS.md), and [`docs/playbooks/PB-002-verification-gates-and-docs-governance.md`](docs/playbooks/PB-002-verification-gates-and-docs-governance.md) for full details.

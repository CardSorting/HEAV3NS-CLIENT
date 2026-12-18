<!-- [LAYER: UI] -->
# CI Integration & Verification Gates (`HEAV3NS-CLIENT`)

Mandatory deterministic verification gate sequence for local pre-commit checks and continuous integration pipelines.

## 1. Gate Sequence Overview

| Gate | Command | Blocking | Observed Baseline (`2026-12-18`) |
|---|---|---|---|
| **Gate 1: Rust Native Parity** | `cargo test --manifest-path core/Cargo.toml` | Yes | **9/9 passed** (`2` unit + `7` parity tests) |
| **Gate 2: Rust WASM Build** | `cargo build --manifest-path core/Cargo.toml --target wasm32-unknown-unknown --release` | Yes | **Passed** (`554,182 B` / `541.19 KiB`) |
| **Gate 3: TypeScript Typecheck** | `npm --prefix web run typecheck` | Yes | **Passed** (`tsc --noEmit` exit `0`) |
| **Gate 4: Web & WASM Unit Tests** | `npm --prefix web test` | Yes | **102/102 passed** (`4.88 s`) |
| **Gate 5: Vite Production Build** | `npm --prefix web run build` | Yes | **Passed** (`2.98 s`, `106` modules) |
| **Gate 6: Autoroll Sync Check** | `node bin/docs-roll.mjs --check` | Yes | **Passed** (zero stale autorolled files) |
| **Gate 7: Deterministic Docs Check** | `node bin/docs-check.mjs .` | Yes | **Passed** (headers, links, contracts, ownership) |
| **Gate 8: Python Pipeline Tests** | `python -m unittest discover -s tools/asset-pipeline -p "test_*.py" -v` | Advisory (`F-002` open) | **4/5 passed** (`1` known drift tracked in [`AUDIT-001`](reports/AUDIT-001-git-history-baseline-and-verification-ledger.md)) |

## 2. One-Shot PowerShell Verification Command

```powershell
cargo test --manifest-path core/Cargo.toml
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm --prefix web run typecheck
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm --prefix web test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm --prefix web run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node bin/docs-roll.mjs --check
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node bin/docs-check.mjs .
```

## 3. Fast Inner-Loop Feedback Tiers

- **Tier 0 (`< 1 s`):** `node bin/docs-roll.mjs --check; node bin/docs-check.mjs .`
- **Tier 1 (`~5 s`):** `npm --prefix web run typecheck; npm --prefix web test`
- **Tier 2 (`~15 s`):** `cargo test --manifest-path core/Cargo.toml`
- **Tier 3 (Full Gate):** Gates 1–7 sequentially prior to merge or release.

See [`PB-002`](playbooks/PB-002-verification-gates-and-docs-governance.md) for triage actions when any gate fails.

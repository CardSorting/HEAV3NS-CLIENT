<!-- [LAYER: UI] -->
# PB-002: Full Verification Gates & Zero-Drift Documentation Governance

- **Scope:** Mandatory pre-commit verification across Rust, TypeScript, Web/WASM tests, Python asset pipeline tests, and deterministic documentation checks (`bin/docs-check.mjs` and `bin/docs-roll.mjs`).
- **Related:** [`DOCS_GUIDE.md`](../DOCS_GUIDE.md) · [`CODE_TO_DOC_MAP.md`](../CODE_TO_DOC_MAP.md) · [`TEST_MATRIX.md`](../TEST_MATRIX.md)

## Triage at a glance

| Symptom / Stage | Root Cause / Purpose | Operator Action |
|---|---|---|
| `docs:check` fails: missing `<!-- [LAYER: UI] -->` | New Markdown file omitted required layer tag | Add `<!-- [LAYER: UI] -->` on line 1 |
| `docs:check` fails: `CODE_TO_DOC_MAP.md does not map <file>` | New `.rs`, `.py`, `.ts`, `.css`, or `.mjs` file not registered | Add module row to [`docs/CODE_TO_DOC_MAP.md`](../CODE_TO_DOC_MAP.md) (or test to [`docs/TEST_MATRIX.md`](../TEST_MATRIX.md)) |
| `docs:check` fails: `missing required section` | ADR, PB, PM, or AUDIT doc omitted mandatory heading | Restore exact headings listed in [`DOCS_GUIDE.md`](../DOCS_GUIDE.md) |
| `docs:roll --check` fails: stale autorolled files | `docs/changelog/` or `docs/roadmap/` edited without rolling | Run `node bin/docs-roll.mjs` and commit synchronized `CHANGELOG.md` / `ROADMAP.md` |

## Safety invariant

1. **Zero Fabricated Metrics:** Every test count, commit hash, or corpus statistic written into `docs/` MUST come from a live command run or direct file inspection.
2. **Repository-Relative Links Only:** Never commit `file:///` or absolute machine paths in Markdown links; `bin/docs-check.mjs` blocks them deterministically.
3. **Code + Docs Atomic Commits:** Any commit adding or moving a source module, test suite, or architectural invariant updates `CODE_TO_DOC_MAP.md`, `TEST_MATRIX.md`, `docs/changelog/unreleased.md`, and runs `docs-roll` + `docs-check` in the same change.

## Remediation steps

1. **Synchronize Autorolled Changelog & Roadmap:**
   ```powershell
   node bin/docs-roll.mjs
   ```
2. **Run Deterministic Documentation Gates:**
   ```powershell
   node bin/docs-roll.mjs --check
   node bin/docs-check.mjs .
   ```
3. **Run Rust Core Parity Suite:**
   ```powershell
   cargo test --manifest-path core/Cargo.toml
   ```
4. **Run Web Typecheck, 102 Unit/WASM Tests & Build:**
   ```powershell
   npm --prefix web run typecheck
   npm --prefix web test
   npm --prefix web run build
   ```
5. **Run Python Asset Pipeline Tests:**
   ```powershell
   python -m unittest discover -s tools/asset-pipeline -p "test_*.py" -v
   ```
   *(Note: track any known assertion drift transparently in [`TEST_MATRIX.md`](../TEST_MATRIX.md) and [`AUDIT-001`](../reports/AUDIT-001-git-history-baseline-and-verification-ledger.md).)*

## Verification

- `node bin/docs-roll.mjs --check` -> `docs:roll --check PASSED`.
- `node bin/docs-check.mjs .` -> `docs:check PASSED`.
- `cargo test --manifest-path core/Cargo.toml` -> `9/9` passed.
- `npm --prefix web run typecheck` -> exit `0`; `npm --prefix web test` -> `102/102` passed.

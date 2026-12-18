<!-- [LAYER: UI] -->
# AUDIT-001: 80-Commit Git History Baseline, Full Test Suite Verification & Deterministic Docs Governance Audit

- **Date**: 2026-12-18
- **Commit Range Audited**: `1d516ed` (`2026-12-16`) .. `579bbb1` (`2026-12-18`) — **80 commits**
- **Auditor**: HEAV3NS-CLIENT Documentation & Verification Pass

## Scope & Method

This audit inspected the complete 80-commit Git history of `HEAV3NS-CLIENT`, inventoried all `144` tracked source/test/script files across `core/`, `tools/asset-pipeline/`, `web/`, and `bin/`, executed all three native verification suites (`cargo test`, `npm --prefix web run typecheck` + `npm --prefix web test`, and `python -m unittest discover`), and established deterministic documentation governance via [`bin/docs-check.mjs`](../../bin/docs-check.mjs) and [`bin/docs-roll.mjs`](../../bin/docs-roll.mjs).

## Findings Register

| ID | Severity | Finding | Evidence | Status |
|---|---|---|---|---|
| **F-001** | Medium | Repository lacked deterministic documentation governance (`docs-check.mjs`, `docs-roll.mjs`, `CODE_TO_DOC_MAP.md`, `TEST_MATRIX.md`, `adr/`, `playbooks/`, `post-mortems/`, `knowledgebase/`, `changelog/`, `roadmap/`). | Pre-audit `docs/` contained only 3 Phase 0/1 files (`EVIDENCE_LEDGER.md`, `KAC_SPECIFICATION.md`, `PROVENANCE.md`). | Closed |
| **F-002** | Low | `tools/asset-pipeline/test_pipeline.py` (`test_staged_glbs_have_valid_glb_header_and_kac_clips` line 175) fails with `AssertionError: 8 != 3` because the test still asserts Phase 1's 3-path Elsword skill tree manifest while `staging/assets/` now stages all 8 hero paths. | Live run of `python -m unittest discover -s tools/asset-pipeline -p "test_*.py" -v` (`4/5` passed, `1` failed). | Open |
| **F-003** | Info | `KME` v0x0200 static mesh decoder (`237` `.y` files, `0.96%` of corpus) remains intentionally deferred because current Ruben Village and Season 2 PvP arenas use `xof 0303bzip0032` `.y` files. | [`EVIDENCE_LEDGER.md`](../EVIDENCE_LEDGER.md) (`EV-006`). | Accepted |
| **F-004** | Info | `core/src/` mirrors 8 pure-Rust modules from `joyswordcloud @ 7402646` with 3 documented `wasm32` divergences awaiting shared workspace crate extraction (`elsword-protocol-core`). | [`PROVENANCE.md`](../PROVENANCE.md). | Accepted |

## Verification

- **Rust Core:** `cargo test --manifest-path core/Cargo.toml` -> **9/9 passed** (`2` unit + `7` parity tests).
- **Web Typecheck:** `npm --prefix web run typecheck` -> **0 errors** (`tsc --noEmit`).
- **Web & WASM Tests:** `npm --prefix web test` -> **102/102 passed** across 22 `web/tests/*.test.mjs` suites (`4.88 s`).
- **Python Asset Pipeline:** `python -m unittest discover -s tools/asset-pipeline -p "test_*.py" -v` -> **4/5 passed, 1 open assertion drift (`F-002`)**.
- **Deterministic Docs Gates:** `node bin/docs-roll.mjs --check` and `node bin/docs-check.mjs .` -> **PASSED**.

## Limitations & Discrepancies

- Live multiplayer WebSocket tunnel proof (`web/tests/live-server-proof.mjs`) requires a locally running `elsword-rust` instance on `127.0.0.1:8080` and was not executed during this offline documentation audit.
- Finding **F-002** (`test_pipeline.py` expecting `3` paths instead of `8`) is tracked in [`docs/roadmap/discovery.md`](../roadmap/discovery.md) and left unmodified during this documentation-only pass to avoid altering pipeline test code outside scope.

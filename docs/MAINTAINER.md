<!-- [LAYER: UI] -->
# Maintainer Guide (`HEAV3NS-CLIENT`)

Review, regression-guard enforcement, changelog rolling, mirrored Rust provenance synchronization, and release sign-off procedures for **HEAV3NS-CLIENT**.

## 1. Pre-Commit & PR Review Checklist

1. **Regression Guard Integrity:** Cross-check modified subsystems against [`REGRESSION_GUARD_MATRIX.md`](REGRESSION_GUARD_MATRIX.md) (`RG-001`–`RG-028`). Any PR that alters a guarded invariant MUST update its ADR and automated test guard explicitly.
2. **Mirrored Rust Provenance:** If any of the 8 mirrored files in `core/src/` changed, verify [`PROVENANCE.md`](PROVENANCE.md) commit hash, SHA-256 checksums, and `wasm32` divergence list are updated, and `cargo test --manifest-path core/Cargo.toml` passes `100%`.
3. **Zero Proprietary Assets in Git:** Confirm `git status --short` contains zero tracked files under `staging/assets/`, `web/dist/`, or `core/target/`.
4. **Documentation Ownership & History Sync:**
   - Every new `.rs`, `.py`, `.ts`, `.css`, or `.mjs` file is mapped in [`CODE_TO_DOC_MAP.md`](CODE_TO_DOC_MAP.md) (or [`TEST_MATRIX.md`](TEST_MATRIX.md)).
   - User-visible, rendering, physics, combat, or governance changes are summarized in [`changelog/unreleased.md`](changelog/unreleased.md).
   - Architectural decisions have an `ADR-XXXX` in [`adr/README.md`](adr/README.md); systemic root-cause fixes have a `PM-XXX` in [`post-mortems/README.md`](post-mortems/README.md).
5. **Synchronize Autorolled Indexes & Verify Zero Drift:**
   ```powershell
   node bin/docs-roll.mjs
   node bin/docs-roll.mjs --check
   node bin/docs-check.mjs .
   ```

## 2. Cutting a Versioned Release

```powershell
node bin/docs-roll.mjs --release 0.2.0 --date 2026-12-18
node bin/docs-roll.mjs --check
node bin/docs-check.mjs .
cargo test --manifest-path core/Cargo.toml
cargo build --manifest-path core/Cargo.toml --target wasm32-unknown-unknown --release
npm --prefix web run verify
```

`--release` atomically archives `docs/changelog/unreleased.md` into `docs/changelog/v<version>.md`, resets `unreleased.md`, and synchronizes `CHANGELOG.md` and `docs/changelog/README.md`.

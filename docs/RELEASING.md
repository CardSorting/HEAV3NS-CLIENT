<!-- [LAYER: UI] -->
# Release & Versioning Procedure (`HEAV3NS-CLIENT`)

Standard Operating Procedure for cutting a versioned release of **HEAV3NS-CLIENT**, rolling the changelog, verifying WASM and Vite production bundles, and validating clean Git hygiene.

## 1. Pre-Release Checklist

1. Confirm all changes are documented in [`docs/changelog/unreleased.md`](changelog/unreleased.md) and [`docs/CODE_TO_DOC_MAP.md`](CODE_TO_DOC_MAP.md).
2. Confirm `git status --short` contains zero untracked files under `staging/assets/`, `web/dist/`, or `core/target/`.
3. Verify mirrored Rust provenance in [`docs/PROVENANCE.md`](PROVENANCE.md) if any protocol or LineMap physics file changed.

## 2. Release Execution Steps

1. **Bump Versions (if cutting a SemVer tag):**
   - Update `version` in `core/Cargo.toml` and `web/package.json`.
2. **Roll Changelog & Roadmap Slices:**
   ```powershell
   node bin/docs-roll.mjs --release <version> --date <YYYY-MM-DD>
   node bin/docs-roll.mjs --check
   node bin/docs-check.mjs .
   ```
3. **Build Release WASM & Production Web Bundle:**
   ```powershell
   cargo test --manifest-path core/Cargo.toml
   cargo build --manifest-path core/Cargo.toml --target wasm32-unknown-unknown --release
   npm --prefix web run verify
   ```
4. **Record Observed Metrics:**
   - Update [`docs/PERFORMANCE_BENCHMARKS.md`](PERFORMANCE_BENCHMARKS.md) and [`docs/TEST_MATRIX.md`](TEST_MATRIX.md) if WASM binary size, bundle size, or test counts changed significantly.
5. **Commit & Tag:**
   - Commit the synchronized release artifacts (`CHANGELOG.md`, `ROADMAP.md`, `docs/changelog/v<version>.md`, bumped manifests) and tag `v<version>`.

## 3. Rollback Procedure

- Browser bundle releases are stateless static builds (`web/dist/` + `elsword_client_core.wasm`): rolling back requires only redeploying the previous Git tag's build output.
- Because staged assets are content-addressed by SHA-256 manifests (`staging/assets/`), asset regressions can be reversed by restoring the prior `manifest.json` snapshot.

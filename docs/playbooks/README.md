<!-- [LAYER: UI] -->
# Operational & Development Playbooks (`docs/playbooks/`)

Standard Operating Procedures (`PB-*`) for building the Rust WASM core, staging offline KOG assets, running pre-commit verification gates, and maintaining zero-drift documentation.

## Playbook Index

| Playbook ID | Title | Trigger Condition | Primary Modules & Scripts |
|---|---|---|---|
| [`PB-001`](PB-001-local-build-wasm-and-asset-staging.md) | Local WASM Build, Offline Asset Staging & Live Tunnel Dev | Fresh clone, Rust core update, KOG asset re-extraction, or Cash Shop/Fashion re-indexing | [`core/Cargo.toml`](../../core/Cargo.toml) · [`build_phase1_assets.py`](../../tools/asset-pipeline/build_phase1_assets.py) · [`audit_cashshop_meshes.py`](../../tools/asset-pipeline/audit_cashshop_meshes.py) |
| [`PB-002`](PB-002-verification-gates-and-docs-governance.md) | Full Verification Gates & Zero-Drift Documentation Governance | Before every commit, refactor, ADR/PM addition, or release roll | [`bin/docs-check.mjs`](../../bin/docs-check.mjs) · [`bin/docs-roll.mjs`](../../bin/docs-roll.mjs) · [`web/package.json`](../../web/package.json) |
| [`PB-003`](PB-003-adding-hero-skill-or-cashshop-asset.md) | Onboarding a New Hero, 2nd-Job Class, Skill Package, or Cash Shop Asset | Extending `CharacterFactory`, `SkillPackageFactory`, `CashShopItemFactory`, or `PoseFactory` | [`characterFactory.ts`](../../web/src/characters/characterFactory.ts) · [`skillPackageFactory.ts`](../../web/src/skills/packages/skillPackageFactory.ts) · [`fashion_style_indexer.py`](../../tools/asset-pipeline/fashion_style_indexer.py) |

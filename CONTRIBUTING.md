<!-- [LAYER: UI] -->
# Contributing to `HEAV3NS-CLIENT`

Guidelines for submitting code, offline asset extractors, tests, and documentation changes to **HEAV3NS-CLIENT**.

## 1. Before You Start

1. Read [`AGENTS.md`](AGENTS.md), [`docs/CONSTITUTION.md`](docs/CONSTITUTION.md), and [`docs/CODEBASE_STANDARDS.md`](docs/CODEBASE_STANDARDS.md).
2. Follow [`docs/GETTING_STARTED.md`](docs/GETTING_STARTED.md) and [`PB-001`](docs/playbooks/PB-001-local-build-wasm-and-asset-staging.md) to build the Rust WASM core and stage local `staging/assets/`.
3. Check [`docs/CODE_TO_DOC_MAP.md`](docs/CODE_TO_DOC_MAP.md) to identify which documentation files own the modules you plan to modify.

## 2. Architecture & Factory Rules

- **Prefer Factory Extension Over Core Branching:** Register new heroes in `CharacterFactory`, skills in `SkillPackageFactory` / `ClassSkillFactory`, HUD widgets in `HudWidgetFactory`, Cash Shop items in `CashShopItemFactory`, stylists in `FashionStylistFactory`, and idle poses in `PoseFactory` ([`PB-003`](docs/playbooks/PB-003-adding-hero-skill-or-cashshop-asset.md)).
- **Respect Mirrored Rust Provenance:** Never modify the 8 mirrored `joyswordcloud @ 7402646` files in `core/src/` out of band; follow [`docs/PROVENANCE.md`](docs/PROVENANCE.md).
- **Keep `staging/assets/` Out of Git:** Never commit extracted GLBs, textures, OGG audio, or manifests.

## 3. Commit & Documentation Conventions

- Use Conventional Commits (`feat(scope): ...`, `fix(scope): ...`, `refactor(scope): ...`, `docs(scope): ...`, `chore(scope): ...`).
- Every new Markdown file MUST start with `<!-- [LAYER: UI] -->`, use repository-relative links only, and conform to [`docs/DOCS_GUIDE.md`](docs/DOCS_GUIDE.md).
- Record architectural decisions in [`docs/adr/`](docs/adr/README.md) (`ADR-XXXX`), root-cause defect fixes in [`docs/post-mortems/`](docs/post-mortems/README.md) (`PM-XXX`), and notable changes in [`docs/changelog/unreleased.md`](docs/changelog/unreleased.md).

## 4. Mandatory Pre-PR Verification Gates

All gates below MUST exit `0` (run `node bin/docs-roll.mjs` first if changelog or roadmap files changed):

```powershell
cargo test --manifest-path core/Cargo.toml
npm --prefix web run typecheck
npm --prefix web test
npm --prefix web run build
node bin/docs-roll.mjs --check
node bin/docs-check.mjs .
```

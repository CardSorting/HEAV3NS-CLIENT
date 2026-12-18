<!-- [LAYER: UI] -->
# PB-003: Onboarding a New Hero, 2nd-Job Class, Skill Package, or Cash Shop Asset

- **Scope:** Step-by-step SOP for extending **HEAV3NS-CLIENT** via its open/closed factories (`CharacterFactory`, `SkillPackageFactory`, `CashShopItemFactory`, `PoseFactory`) and offline Python extractors without breaking zero-fallback or documentation invariants.
- **Related:** [`ADR-0004`](../adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) · [`ADR-0005`](../adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) · [`CODE_TO_DOC_MAP.md`](../CODE_TO_DOC_MAP.md) · [`PB-002`](PB-002-verification-gates-and-docs-governance.md)

## Triage at a glance

| Symptom / Stage | Root Cause / Purpose | Operator Action |
|---|---|---|
| `character-factory.test.mjs` fails on new hero | Missing hero module registration or invalid PvP eligibility flag | Register module in `web/src/characters/heroes/` and `characterModules.ts` |
| `skill-factory.test.mjs` fails with fallback error | Missing binary GLB clip or FX handler for one of the 10 curated skills | Extract FX via `hero_fx_extractor.py` and register handler in `web/src/skills/handlers/` |
| `fashion-stylist.test.mjs` fails with harmony `< 78%` or drift | New Cash Shop item missing OKLab / skin% / vibe index entry | Re-run `fashion_style_indexer.py` and `audit_cashshop_meshes.py` |
| `docs-check.mjs` fails after adding new `.ts`/`.py` file | New file not mapped in `docs/CODE_TO_DOC_MAP.md` | Add ownership row to [`docs/CODE_TO_DOC_MAP.md`](../CODE_TO_DOC_MAP.md) |

## Safety invariant

1. **Open/Closed Registration:** Add new heroes, classes, skills, poses, and stylists through their respective Factory registries—never hardcode ad-hoc `if (hero === ...)` switches inside `main.ts` or `renderer.ts`.
2. **Zero-Fallback & Zero-Leakage Parity:** New hero assets MUST use loop-closed `Wait`/`LobbyWait` clips (`>= 0.5s`), exact Lua `SOUND_PLAY` OGG cues, normalized GLB winding, and non-blank textured FX.
3. **Showcase-First Promotion Gate:** Any newly onboarded hero starts as a Town-Only Showcase Hero until full framedata, bone-tracked hitboxes, 9-clip hitstun, and 13-arena zero-teleport rail tests pass.

## Remediation steps

1. **Extract Offline Assets (`tools/asset-pipeline/`):**
   - Update `lobby_extractor.py` (field/lobby GLBs + voices), `hero_fx_extractor.py` (3D skill FX), `pose_extractor.py` (idle poses), and `gear_mesh_extractor.py` / `cashshop_extractor.py` (costumes & weapons).
   - Re-index fashion metadata and run zero-defect offline audits:
     ```powershell
     python tools/asset-pipeline/fashion_style_indexer.py
     python tools/asset-pipeline/audit_cashshop_meshes.py
     python tools/asset-pipeline/audit_poses.py
     ```
2. **Register Runtime Modules (`web/src/`):**
   - Hero & Class: `web/src/characters/heroes/<hero>Hero.ts`, `characterModules.ts`, `classes/classFactory.ts`, and `scene/animeFaceRig.ts` profile.
   - Skills & FX: `web/src/skills/packages/curatedPvpPackages.ts` (exactly 10 unique curated skills) and `web/src/skills/handlers/<hero>Handlers.ts`.
   - Poses: `web/src/poses/poseFactory.ts`.
3. **Update Documentation Ownership & Changelog:**
   - Map all new files in [`docs/CODE_TO_DOC_MAP.md`](../CODE_TO_DOC_MAP.md) and [`docs/TEST_MATRIX.md`](../TEST_MATRIX.md).
   - Add a changelog entry in [`docs/changelog/unreleased.md`](../changelog/unreleased.md).
4. **Run Full Verification Gates:**
   ```powershell
   node bin/docs-roll.mjs
   cargo test --manifest-path core/Cargo.toml
   npm --prefix web run verify
   node bin/docs-roll.mjs --check
   node bin/docs-check.mjs .
   ```

## Verification

- `npm --prefix web test`: `character-factory.test.mjs`, `skill-factory.test.mjs`, `hero-skills-fx.test.mjs`, `idle-animation-invariants.test.mjs`, `fashion-stylist.test.mjs`, and `idle-poses.test.mjs` all pass.
- `node bin/docs-check.mjs .` -> `docs:check PASSED`.

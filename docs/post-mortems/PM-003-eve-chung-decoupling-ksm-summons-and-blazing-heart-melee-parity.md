<!-- [LAYER: UI] -->
# PM-003: Eve & Chung Class Decoupling, KSM Summon Recovery & Blazing Heart Pure-Melee Parity

- **Date**: 2026-12-16 (UTC)
- **Severity**: SEV-2
- **Status**: Resolved
- **Affected zones**: ASSET-PIPELINE | WEB-RENDER | WEB-UI
- **Related ADR / playbook**: [`ADR-0006`](../adr/ADR-0006-eight-hero-kog-skill-fx-ksm-summons-and-lua-audio-parity.md) · [`PM-002`](PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md)

## Summary

During the 8-hero skill and combo recovery pass (`2026-12-16`), three character-authenticity defects emerged: (1) Eve and Chung skill/combo handlers mixed advanced-job assumptions into base kits while Eve's dual `Moby`/`Remy` drones and 3D animated summons (`Century`, `Blader`, `Guardian`) failed to render because their meshes were embedded inside `KSM` binaries, (2) guessed attack voices caused cross-hero audio leakage and double playback, and (3) Blazing Heart's `X`/`XX`/`XXX`/`XZ`/`XZZZ`/`DashZ` combos erroneously spawned ranged projectiles instead of staying pure melee per `ELESIS_KNIGHT.lua`. All three defects were permanently resolved across `f0860f4`, `64097b4`, `f884fa1`, `cec4049`, `d24418e`, and `71721ad`.

## Timeline

| Date / Commit | Event | Evidence |
|---|---|---|
| 2026-12-16 (`f0860f4`) | Replaced guessed attack voices with exact KOG Lua `SOUND_PLAY` timelines for all 8 heroes | `web/tests/character-factory.test.mjs` |
| 2026-12-16 (`64097b4`) | Decoupled Eve & Chung to pure base classes, rejected blank untextured FX, and fixed ranged projectiles | `web/tests/hero-skills-fx.test.mjs` |
| 2026-12-16 (`f884fa1`) | Restored Eve dual `Moby`/`Remy` drones, decoupled base combos & Electron FX, and disabled Elsword `SlashTrace` on non-blade heroes | `web/src/skills/handlers/eveHandlers.ts` |
| 2026-12-16 (`cec4049`, `d24418e`) | Decoded `KSM` embedded meshes in `ksm.py` to restore 3D animated `Century`, `Blader`, and `Guardian` summons with cel shading and calibrated cyan Electron Balls | `tools/asset-pipeline/ksm.py` · `web/tests/hero-skills-fx.test.mjs` |
| 2026-12-16 (`71721ad`) | Enforced pure-melee Blazing Heart `X`/`XX`/`XXX`/`XZ`/`XZZZ`/`DashZ` per `ELESIS_KNIGHT.lua` | `web/src/skills/handlers/classComboFxFactory.ts` |

## Root cause

1. **Missing `KSM` Embedded Mesh Extractor Path:** `hero_fx_extractor.py` initially assumed all skill summon models existed as standalone DirectX `.x` files, overlooking KOG's embedded `KSM` summon meshes for Eve (`Century`, `Blader`, `Guardian`).
2. **Unsourced Audio & Combo Assumptions:** Attack voicelines and Blazing Heart `X` combo projectiles were approximated instead of extracted directly from KOG's authoritative Lua scripts (`SOUND_PLAY` tables and `ELESIS_KNIGHT.lua`).

## Action items

| Action | Owner | Status | Verification |
|---|---|---|---|
| Implement `KSM` embedded mesh decoding in `tools/asset-pipeline/ksm.py` for Eve's 3D summons | Engineering | Done | `web/tests/hero-skills-fx.test.mjs` |
| Enforce exact Lua `SOUND_PLAY` single-fire cues and zero cross-hero voice leakage | Engineering | Done | `web/tests/character-factory.test.mjs` |
| Lock Blazing Heart `X`/`XX`/`XXX`/`XZ`/`XZZZ`/`DashZ` to pure melee per `ELESIS_KNIGHT.lua` | Engineering | Done | `web/tests/hero-skills-fx.test.mjs` |

## Lessons learned

- Always treat KOG's Lua scripts (`SOUND_PLAY`, `ELESIS_KNIGHT.lua`, `EffectSet`) and binary containers (`KSM`) as the single source of truth rather than approximating class behavior from memory.
- Negative regression assertions (zero skill voicelines on Z/X attacks, zero cross-hero voice leakage, zero non-blade slash traces) catch silent parity regressions immediately.

## Verification

- `npm --prefix web test`: `character-factory.test.mjs` (`STRICT AUDIO INVARIANTS` + `SkillAudioPlayer`) and `hero-skills-fx.test.mjs` pass cleanly (`102/102` total).

<!-- [LAYER: UI] -->
# ADR-0006: 8-Hero KOG 3D Skill FX, KSM Embedded Summons & Exact Lua `SOUND_PLAY` Audio Parity

- **Status**: Accepted
- **Date**: 2026-12-16
- **Deciders**: HEAV3NS-CLIENT Engineering
- **Related work**: [`KB-02`](../knowledgebase/02-offline-asset-pipeline-and-formats.md) · [`KB-04`](../knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) · [`PM-002`](../post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) · [`PM-003`](../post-mortems/PM-003-eve-chung-decoupling-ksm-summons-and-blazing-heart-melee-parity.md)

## Status

Accepted and implemented across commits `6ff6a52`, `b1acd5b`, `5414d34`, `f0860f4`, `029b7c7`, `5311665`, `64097b4`, `f884fa1`, `cec4049`, `d24418e`, `1a519d9`, and `71721ad`.

## Context

Early skill prototypes relied on placeholder Three.js primitives, guessed attack voicelines, hitbox cubes baked into `.X` effect exports, and shared slash-trace ribbons that fired across non-blade heroes. In addition, Eve's iconic 3D summons (`Century`, `Blader`, `Guardian`) are embedded inside `KSM` binaries rather than standalone DirectX `.x` files, and 2nd-job combos require authentic KOG Lua `SPEED_TIME` locomotion and class-specific projectile factories (`ClassComboFxFactory`).

## Decision

1. **Data-Driven KOG `EffectSet` / `XMeshPlayer` Runtime (`5414d34`, `5311665`):**
   - Replace all placeholder VFX with exported DirectX `.X` 3D effect GLBs (stripping hitbox cubes in `b1acd5b` and rejecting blank untextured meshes in `64097b4`).
   - Evaluate authentic KOG color and size keyframe curves (`web/src/skills/kogCurves.ts`) inside `skillFxManager.ts`.
2. **Embedded `KSM` Summon Decoding & Hero-Specific FX Isolation (`cec4049`, `d24418e`, `f884fa1`, `71721ad`):**
   - Decode embedded `KSM` meshes in `tools/asset-pipeline/ksm.py` to restore Eve's 3D animated `Century`, `Blader`, and `Guardian` summons with EC-ART-01 graphic-novel cel shading, dual `Moby`/`Remy` drones, and calibrated cyan Electron Balls.
   - Disable Elsword's `SlashTrace` ribbon on non-blade heroes and enforce pure-melee rules on Blazing Heart (`X`/`XX`/`XXX`/`XZ`/`XZZZ`/`DashZ`) per `ELESIS_KNIGHT.lua`.
3. **Exact KOG Lua `SOUND_PLAY` Audio Timelines (`f0860f4`):**
   - Replace guessed attack voices with exact KOG Lua `SOUND_PLAY` cue timestamps across all 8 heroes in `web/src/audio/skillAudio.ts`, enforcing zero skill voicelines on Z/X attacks, zero cross-hero voice leakage, and single-fire playback per timestamp.
4. **2nd-Job `SPEED_TIME` Locomotion & `ClassComboFxFactory` (`1a519d9`):**
   - Drive combo and skill displacement along the 2.5D LineMap using KOG Lua `SPEED_TIME` and `ANIM_SPEED` curves in Rust WASM (`core/src/combat/`), paired with `ClassComboFxFactory` (`web/src/skills/handlers/classComboFxFactory.ts`).

### Options considered

- **Synthesize procedural Three.js particle spheres for missing FX:** Rejected; breaks authentic Elsword visual silhouettes and masks extractor bugs.
- **Trigger voice OGGs randomly on keypress:** Rejected; causes double-play, wrong-hero voice leakage, and desynchronized animation timing.

## Consequences

### Positive

- 100% KOG icon, clip, 3D FX, and voice parity across all 80 curated skills (`8` heroes x `10` skills) with zero runtime fallbacks.
- Eliminates standing-in-place combo attacks and restores authentic multi-stage skill animations and Eve's 3D summons.

### Negative / trade-offs

- Strict untextured-FX and voice-leakage assertions require offline FX and audio manifests to stay synchronized with hero handlers.

## Verification

- `web/tests/hero-skills-fx.test.mjs`, `web/tests/skill-factory.test.mjs`, `web/tests/character-factory.test.mjs`, and `web/tests/wasm-core.test.mjs`: All pass (`102/102` total web tests).

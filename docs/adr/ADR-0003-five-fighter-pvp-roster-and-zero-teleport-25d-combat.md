<!-- [LAYER: UI] -->
# ADR-0003: 5-Fighter Active PvP / 3-Hero Town-Only Showcase Split, Zero-Teleport 2.5D LineMap Combat & Strict PvP Camera Lock

- **Status**: Accepted
- **Date**: 2026-12-17
- **Deciders**: HEAV3NS-CLIENT Engineering
- **Related work**: [`KB-01`](../knowledgebase/01-rust-wasm-core-and-wire-protocol.md) · [`KB-04`](../knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) · [`PM-002`](../post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md)

## Status

Accepted and implemented across commits `4f8729a`, `647b00e`, `c70578c`, `8b45b7d`, `3522c44`, `2a8861e`, `c6cd644`, `830571c`, and `e1d331a`.

## Context

Attempting to maintain full competitive PvP combat parity across all 22 2nd-job classes simultaneously diluted frame-data fidelity, allowed `300 MP` screen-wipe / clone / aura-stall bloat into PvP decks, and left visual showcase heroes (`Aisha`, `Chung`, `Eve`) either completely absent from the lobby or half-wired into PvP arenas. Meanwhile, early PvP arena testing uncovered vertical/Z rail teleportation on multi-tier stages, missing player hitstun/knockdown states, and camera zoom advantages in competitive play.

## Decision

1. **5 Active PvP Fighters + 3 Town-Only Showcase Heroes (`4f8729a`, `830571c`):**
   - Consolidate active PvP combat to 5 iconic 2nd-job fighters: `Elsword (Lord Knight)`, `Rena (Wind Sneaker)`, `Raven (Blade Master)`, `Ara (Sakra Devanam)`, and `Elesis (Blazing Heart)`.
   - Restore `Aisha (Elemental Master)`, `Chung (Iron Paladin)`, and `Eve (Code: Nemesis)` as full 3D **Town-Only Showcase Heroes** with hidden skill UI and strict input/queue locks (`InputController` blocks Z/X, skills, awakening; `PvpState` blocks PvP queue entry and smuggling).
2. **Curated 10-Skill Declarative Packages (`curatedPvpPackages.ts`, `skillPackageFactory.ts`):**
   - Enforce `10` curated, zero-fallback skills per hero (`80` total across 8 heroes), explicitly excluding `300 MP` screen wipes, A/B clones, and aura/stall bloat.
3. **Zero-Teleport 2.5D LineMap Rail Physics & Authentic KOG Framedata (`rail_physics.rs`, `hit_reaction.rs`, `combatFrameData.ts`):**
   - Enforce hard stage wall containment and zero vertical/Z teleportation across all `13` recovered PvP arenas (`12` official Season 2 arenas + Training Room) in both compiled WASM and `EpicNpcBrain`.
   - Drive bone-tracked 2.5D hitboxes, KOG Lua `SPEED_TIME` locomotion, `RT_UP`/`RT_DOWN`/`RT_FLY` aerial launch, mid-air juggle (`DamageAirSmall`), single-bounce knockdown, and authentic 9-clip hit reactions with hitstop and anti-slide pushboxes.
4. **Solo-Queue Official Epic NPCs & Strict PvP Camera Lock (`epicNpc/`, `cameraZoom.ts`):**
   - Support solo-queue PvP against all `4` official Season 2 Epic NPC challengers (`Low`, `Edan`, `Lime`, `Penensio`).
   - Hard-lock canonical camera FOV and distance during PvP matches, rejecting all zoom mutations (`e1d331a`).

### Options considered

- **Keep all 22 2nd-job classes active in PvP with fallback skills:** Rejected; violates zero-fallback authenticity and degrades competitive balance and testability.
- **Remove Aisha, Chung, and Eve completely from the client:** Rejected; players still want 3D town exploration, idle poses, and Cash Shop fashion styling for all 8 iconic heroes.
- **Allow free camera zoom in PvP:** Rejected; introduces unfair off-screen vision advantages across devices.

## Consequences

### Positive

- Competitive, authentic Season 2 PvP physics and 13-arena spatial stability verified across both Rust WASM and Epic NPC bots.
- All 8 iconic heroes remain available for 3D showcase, poses, and Cash Shop dress-up without leaking unfinished PvP kits into competitive queues.

### Negative / trade-offs

- Promoting `Aisha`, `Chung`, or `Eve` to active PvP status in the future requires completing full framedata/hitbox/hitstun parity and removing their town-only guards.

## Verification

- `cargo test --manifest-path core/Cargo.toml`: `parity_aerial_launch_juggle_and_knockdown_physics` and `parity_zero_teleport_and_stage_wall_containment` pass.
- `npm --prefix web test`: `pvp-arena.test.mjs`, `epic-npc-bot.test.mjs`, `camera-zoom.test.mjs`, `skill-factory.test.mjs`, and `mobile-controls.test.mjs` all pass (`102/102` total).

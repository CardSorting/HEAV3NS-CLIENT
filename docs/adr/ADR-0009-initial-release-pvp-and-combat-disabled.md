<!-- [LAYER: UI] -->
# ADR-0009: Initial-Release PvP & Combat Disabled Policy

- **Status**: Accepted
- **Date**: 2026-12-19
- **Deciders**: Product Owner & HEAV3NS-CLIENT Engineering
- **Related work**: [`ADR-0003`](ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) · [`PVP_COMBAT_AND_PHYSICS_SPEC.md`](../PVP_COMBAT_AND_PHYSICS_SPEC.md) · [`PRE_DEPLOYMENT_CHECKLIST.md`](../PRE_DEPLOYMENT_CHECKLIST.md) · `web/src/releaseConfig.ts`

## Status

Accepted — binding for the initial public release of **HEAV3NS-CLIENT**.

## Context

While **HEAV3NS-CLIENT** includes a verified Rust WASM 2.5D combat core, 13 Season 2 PvP arenas, 4 Epic NPC challengers, and curated 8-hero skill decks ([`ADR-0003`](ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md)), the initial release focuses exclusively on:

- Instant-paint boot splash & lazy asset streaming
- 8-hero Character Select & Create Lobby
- Ruben Village 2.5D social exploration & Idle Poses
- Full-width 3D Equipped Costume preview, HoYoverse-style Item Bag (`Equipped Costume`, `Costume`, `Acc`, `Equip`), and Zenith v6 Cash Shop Dress-Up Boutique

Exposing PvP queues, Z/X combat attacks, or skill/awakening activation in the initial release would widen operational surface area before full live matchmaking, anti-cheat, and all-8-hero competitive balance promotion are ready.

## Decision

For the initial release of **HEAV3NS-CLIENT**, **PvP and all combat actions are strictly disabled across all 8 heroes**, governed by a single authoritative policy module (`web/src/releaseConfig.ts` -> `INITIAL_RELEASE_POLICY`):

1. **Zero Z/X Attacks:** `InputController.setAttacksAndSkillsDisabled(true)` blocks all Z/X keyboard and mobile touch combat inputs at boot and on every character entry.
2. **Zero Skill Activation & Awakening:** Skill hotbars (`#el-hotbar`), mobile combat arcs (`#el-mobile-controls` right combat cluster), `K Skill` menu buttons/shortcuts, and `Ctrl` Awakening are hidden and unbound (`slotBindings = [0, 0, 0, 0, 0, 0, 0, 0]`).
3. **Zero PvP Queue & Arena Entry:** `P Arena` desktop/mobile buttons, `P` keyboard shortcut, `#win-pvp`, and `PvpArenaController` queue eligibility are disabled for every hero (including the 5 previously PvP-eligible fighters).
4. **Defense-in-Depth WASM Sanitizer:** The `frame()` loop in `web/src/main.ts` zeroes `sampled.attack_z`, `sampled.attack_x`, `sampled.skill_slot`, and `sampled.awake` before invoking `core.stepPlayer(sampled)` whenever `!INITIAL_RELEASE_POLICY.combatActionsEnabled`.
5. **Preserved Non-Combat Features & Lazy Savings:** Walk, dash, jump, Ruben Village exploration, Lobby, Item Bag, Cash Shop Dress-Up Boutique, and Idle Poses remain 100% active. Skill FX and Skill Tree manifests are not eagerly prefetched while combat is disabled.
6. **Non-Destructive Engine Preservation:** Underlying Rust WASM combat physics, `PvpState`, `EpicNpcBrain`, and 80-skill factory modules remain intact and continuously unit-tested for future release promotion when `INITIAL_RELEASE_POLICY` is lifted.

### Options considered

- **Option A — Delete all PvP, combat, and skill modules:** Rejected because the Rust WASM combat core, 13-arena LineMaps, Epic NPC AI, and 80-skill handlers are verified assets planned for a subsequent release.
- **Option B — Hide only UI buttons via CSS:** Rejected because keyboard shortcuts (`Z`, `X`, `A/S/D/C`, `Q/W/E/R`, `P`, `K`, `Ctrl`) and programmatic WASM inputs would still fire without multi-layer input and sanitizer enforcement.

## Consequences

### Positive

- Eliminates combat/matchmaking operational risk for the initial social & fashion release.
- Guarantees zero Z/X, skill, awakening, or PvP queue leakage across desktop and mobile via 4-layer defense-in-depth (`releaseConfig.ts` -> `InputController` -> HUD/Touch UI -> `frame()` WASM sanitizer).
- Further reduces initial network traffic by skipping `fx_catalog` and `skill_tree` background prefetches during initial release.

### Negative / trade-offs

- Players cannot enter PvP arenas, cast skills, or perform Z/X attacks until a future release explicitly supersedes this ADR and flips `INITIAL_RELEASE_POLICY`.
- Engineers must maintain unit test coverage on both the disabled initial-release policy and the underlying dormant combat/PvP engine so no bitrot accumulates prior to PvP launch.

## Verification

- `npm --prefix web test` — validates `web/tests/release-policy.test.mjs` (enforcing `INITIAL_RELEASE_POLICY` across all 8 heroes and `InputController` Z/X/skill/awakening lock while preserving walk/dash/jump) alongside all existing Rust & Web suites.
- `node bin/docs-roll.mjs --check` & `node bin/docs-check.mjs .` — verifies `ADR-0009`, index registration, and `CODE_TO_DOC_MAP.md` ownership for `web/src/releaseConfig.ts`.

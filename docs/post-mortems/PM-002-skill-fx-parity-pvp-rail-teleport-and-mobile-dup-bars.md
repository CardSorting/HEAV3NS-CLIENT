<!-- [LAYER: UI] -->
# PM-002: Untextured Skill FX / Cross-Hero Leakage, Multi-Tier PvP Rail Teleportation & Duplicate Mobile Skill Bars

- **Date**: 2026-12-17 (UTC)
- **Severity**: SEV-2
- **Status**: Resolved
- **Affected zones**: CORE | ASSET-PIPELINE | WEB-RENDER | WEB-UI
- **Related ADR / playbook**: [`ADR-0003`](../adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) · [`ADR-0005`](../adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md)

## Summary

Three high-impact gameplay and UX regressions surfaced during the 8-hero skill FX rollout, 13-arena PvP buildout, and mobile HUD unification (`2026-12-16` to `2026-12-17`): (1) blank untextured FX meshes and Elsword `SlashTrace` ribbons leaked onto non-blade heroes (`Eve`, `Chung`), (2) 2.5D LineMap rail transitions on multi-tier PvP arenas caused vertical/Z teleportation and stage-wall escapes, and (3) mobile viewports rendered duplicate bottom skill bars alongside unguarded portrait orientation. Each defect class was eliminated at the root cause with permanent automated regression tests (`5311665`, `64097b4`, `f884fa1`, `2a8861e`, `e0d0b97`).

## Timeline

| Date / Commit | Event | Evidence |
|---|---|---|
| 2026-12-16 (`5311665`) | Enforced 100% KOG icon/clip/voice parity, multi-stage skill clips, and authentic `XMeshPlayer` FX templets | `web/tests/hero-skills-fx.test.mjs` |
| 2026-12-16 (`64097b4`, `f884fa1`) | Rejected blank untextured FX, fixed ranged projectiles, restored Eve dual Moby/Remy drones, and disabled Elsword `SlashTrace` on non-blade heroes | `web/tests/hero-skills-fx.test.mjs` |
| 2026-12-17 (`c70578c`, `2a8861e`) | Added authentic player `Damage*` hitstun + anti-slide pushbox, and implemented zero-teleport 2.5D LineMap rail topology with hard stage wall containment across all 13 PvP arenas | `core/src/domain/rail_physics.rs` · `core/tests/parity_suite.rs` |
| 2026-12-17 (`e0d0b97`) | Eliminated duplicate mobile skill bars and enforced strict mobile landscape-only orientation lock | `web/tests/mobile-controls.test.mjs` · `web/tests/showcase-framing.test.mjs` |

## Root cause

1. **Shared Blade FX Assumptions & Unvalidated FX Materials:** `skillFxManager.ts` and `hero_fx_extractor.py` initially permitted untextured fallback meshes and attached Elsword's weapon `SlashTrace` globally regardless of hero weapon archetype.
2. **Naive Nearest-Segment Rail Projection:** Projecting 3D positions onto the closest LineMap segment without vertical tier continuity or wall-bound clamping caused characters to snap abruptly across overlapping upper/lower platforms or past arena edges.
3. **Overlapping Desktop/Mobile HUD Hotbar Mounts:** Responsive CSS left desktop bottom skill bars visible beneath mobile touch combat controls, and portrait mobile viewports broke 2.5D arena framing.

## Action items

| Action | Owner | Status | Verification |
|---|---|---|---|
| Reject blank untextured FX and gate `SlashTrace` strictly to blade heroes | Engineering | Done | `web/tests/hero-skills-fx.test.mjs` |
| Implement `rail_physics.rs` zero-teleport LineMap topology & hard stage wall containment in WASM and `EpicNpcBrain` | Engineering | Done | `parity_zero_teleport_and_stage_wall_containment` + `epic-npc-bot.test.mjs` |
| Remove duplicate mobile skill bars and enforce zero-bypass landscape-only lock | Engineering | Done | `web/tests/showcase-framing.test.mjs` + `mobile-controls.test.mjs` |

## Lessons learned

- Multi-tier 2.5D LineMap physics must be verified exhaustively across *every* arena stage (`13/13`), not just a single flat village map, and in both compiled Rust WASM and bot AI runtimes.
- Per-hero FX and audio invariants must be asserted negatively (zero cross-hero voice leakage, zero untextured meshes, zero non-blade slash traces) as well as positively.

## Verification

- `cargo test --manifest-path core/Cargo.toml`: `parity_zero_teleport_and_stage_wall_containment` passes (`9/9` total).
- `npm --prefix web test`: `hero-skills-fx.test.mjs`, `epic-npc-bot.test.mjs`, `mobile-controls.test.mjs`, and `showcase-framing.test.mjs` all pass (`102/102` total).

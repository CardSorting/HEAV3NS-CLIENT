<!-- [LAYER: UI] -->
# ADR-0007: Lv.65 2nd-Class Show-Don't-Tell Lobby, Unified SP-Free Skill Deck & 5-Viewport 3D Frustum Framing

- **Status**: Accepted
- **Date**: 2026-12-17
- **Deciders**: HEAV3NS-CLIENT Engineering
- **Related work**: [`KB-03`](../knowledgebase/03-rendering-physics-and-character-pipeline.md) · [`KB-04`](../knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) · [`ADR-0005`](ADR-0005-mobile-first-landscape-hud-and-modular-factories.md)

## Status

Accepted and implemented across commits `03a1aec`, `9c1b9db`, `0134537`, `786bb63`, `27ad29a`, `33c88e8`, and `2b59214`.

## Context

Legacy Elsword's Lv.1 base-class onboarding and SP-budgeted 70-skill trees created steep friction for a browser-native Season 2 PvP and showcase client. Meanwhile, 3D character showcases in Character Select, Character Create, and Cash Shop overlapped drawers or clipped heads/feet across mobile landscape and desktop aspect ratios.

## Decision

1. **Lv.65 2nd-Class Show-Don't-Tell Creation Lobby (`9c1b9db`, `33c88e8`):**
   - Start players directly at Lv.65 with 2nd-class character creation, select/delete lifecycle, and a `6`-slot character cap (`web/src/lobby/lobbyState.ts`, `lobbyRenderer.ts`, `lobbyStage3d.ts`).
2. **Unified SP-Free Slot-First PvP Skill Deck (`0134537`, `786bb63`, `27ad29a`):**
   - Extract deterministic skill trees via `tools/asset-pipeline/skill_tree_extractor.py` and render an SP-free, slot-first Skill Deck (`web/src/skills/unifiedSkillDeckRenderer.ts`) with combat-purpose filtering, `targetSlotIndex` binding, and Show-Don't-Tell SVG 2.5D action diagrams covering all `7` hitbox shapes.
   - Remove cast buttons from the Skill Page and strictly block combat/movement inputs while open (`595cc68`).
3. **5-Viewport 3D Frustum Safe-Rect Framing (`33c88e8`, `2b59214`, `showcaseFraming.ts`):**
   - Compute deterministic camera framing from bounding heights and UI safe rectangles so full 3D characters stay strictly inside `safeRect` (zero head, foot, or drawer overlap) across all `5` tested desktop and mobile viewports in both Lobby and Cash Shop Boutique.

### Options considered

- **Keep Lv.1 leveling and SP point allocation in PvP client:** Rejected; adds tedious menu bookkeeping before players can test 2nd-class combat or skills.
- **Hardcode fixed CSS/camera offsets per screen size:** Rejected; breaks across ultrawide, tablet, and compact mobile landscape viewports.

## Consequences

### Positive

- Instant Lv.65 2nd-class onboarding with visual 2.5D hitbox diagrams instead of walls of text.
- Mathematically guaranteed 3D framing across all 5 desktop and mobile viewports.

### Negative / trade-offs

- Any new UI drawer or bottom sheet added to Lobby or Cash Shop must update its `safeRect` margins in `showcaseFraming.ts`.

## Verification

- `web/tests/lobby-state.test.mjs`, `web/tests/mobile-skill-tree.test.mjs`, and `web/tests/showcase-framing.test.mjs`: All pass cleanly (`102/102` total web tests).

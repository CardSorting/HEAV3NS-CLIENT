<!-- [LAYER: UI] -->
# ADR-0005: Modular Factory Architecture, Mobile-First Landscape-Locked HUD, Kinetic Touch Scroll & Overhead Radial Pose Halo

- **Status**: Accepted
- **Date**: 2026-12-18
- **Deciders**: HEAV3NS-CLIENT Engineering
- **Related work**: [`KB-04`](../knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) · [`PM-002`](../post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md)

## Status

Accepted and implemented across commits `96930fc`, `6e28304`, `8b3c44d`, `8390262`, `9785953`, `fcf16e4`, `f658758`, `2b59214`, `806255c`, `ed48cc0`, `e0d0b97`, and `075d8b9`.

## Context

Early UI prototypes coupled HUD widgets, hero loading, and skill registration directly inside `main.ts` and `elswordHud.ts`. On mobile viewports, desktop-derived menus suffered from tiny touch targets, clipped scrollable drawers, portrait-orientation layout breakage, and duplicated bottom skill bars.

## Decision

1. **Open/Closed Modular Factories:**
   - Decompose runtime registration into `CharacterFactory` (`web/src/characters/`), `ClassSkillFactory` / `SkillPackageFactory` (`web/src/skills/`), `HudWidgetFactory` + `HudEventBus` (`web/src/hud/`, 9 widgets), `CashShopItemFactory` (`web/src/cashshop/`), `FashionStylistFactory` (`web/src/cashshop/styling/`), and `PoseFactory` (`web/src/poses/`).
2. **Mobile-First Landscape-Only Lock & Touch Ergonomics (`e0d0b97`, `6e28304`, `806255c`, `f658758`):**
   - Enforce a strict mobile landscape-only orientation lock with zero bypasses and eliminate duplicate bottom equipped-skills bars.
   - Provide a clear-glass circular joystick (`touchControls.ts`), desktop-keymapped combat arc (`A/S/D/C <-> Q/W/E/R`), full-viewport unclipped mobile sheets, purpose-built mobile Item Bag (`mobileInventoryRenderer.ts`), and a kinetic touch/pointer drag-to-scroll engine (`touchDragScroll.ts`).
   - Remove the low-value Character Status (`U`) menu and hotkey (`075d8b9`) to keep the HUD uncluttered.
3. **8-Hero Swappable Idle Poses & Overhead Radial Pose Halo (`ed48cc0`):**
   - Expose swappable KOG idle poses per hero via a weightless overhead radial pose halo (`posePickerUi.ts`, `idlePoseController.ts`) without adding permanent HUD chrome.

### Options considered

- **Support portrait mobile combat layout:** Rejected; 2.5D side-scrolling combat and 3D frustum framing degrade severely in narrow portrait aspect ratios.
- **Keep monolithic HUD and character switch statements:** Rejected; blocked clean 9th-hero onboarding and caused regression cascades across desktop and mobile modes.

## Consequences

### Positive

- A 9th hero, new skill package, new styling strategy, or new HUD widget can be registered via factories without modifying core runtime loops.
- Clean, unclipped mobile experience across 5 tested viewports with verified 3D frustum safe-rect containment (`showcaseFraming.ts`).

### Negative / trade-offs

- Mobile users in portrait orientation must rotate to landscape before entering gameplay.

## Verification

- `web/tests/character-factory.test.mjs`: Proves 8-hero registration and 9th-hero open/closed extensibility.
- `web/tests/hud-factory.test.mjs`, `web/tests/mobile-controls.test.mjs`, `web/tests/mobile-skill-tree.test.mjs`, `web/tests/showcase-framing.test.mjs`, and `web/tests/idle-poses.test.mjs`: All pass cleanly (`102/102` total web tests).

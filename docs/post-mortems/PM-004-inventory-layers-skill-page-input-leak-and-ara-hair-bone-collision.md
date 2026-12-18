<!-- [LAYER: UI] -->
# PM-004: Inventory Layer Collision, Skill-Page Input Leakage, Ara `Hair_1` Bone Shadowing & HUD Clutter

- **Date**: 2026-12-18 (UTC)
- **Severity**: SEV-3
- **Status**: Resolved
- **Affected zones**: WEB-RENDER | WEB-UI
- **Related ADR / playbook**: [`ADR-0004`](../adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) · [`ADR-0005`](../adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) · [`REGRESSION_GUARD_MATRIX.md`](../REGRESSION_GUARD_MATRIX.md)

## Summary

Four UI/equipment integration defects surfaced across inventory, skill-tree, HUD, and 3D paperdoll subsystems between `2026-12-16` and `2026-12-18`: (1) Combat Equipment and Avatar Costume slots collided on a shared paperdoll layer, (2) opening the Skill Page still leaked combat/movement inputs and exposed cast buttons alongside a duplicated mobile equipped-skills bar, (3) `resolveDefaultBodyPartName` resolved Ara Han's skeleton `Hair` `Bone` instead of her GLTFLoader `Hair_1` `SkinnedMesh` while naive remove-then-load swaps caused missing-asset frames, and (4) the Character Status (`U`) menu added unnecessary HUD clutter. All four defects were resolved and locked with unit tests (`595cc68`, `6b47816`, `63bcce1`, `075d8b9`, `579bbb1`).

## Timeline

| Date / Commit | Event | Evidence |
|---|---|---|
| 2026-12-16 (`595cc68`, `6b47816`) | Removed Skill Page cast buttons, blocked all combat/movement inputs while Skill Page is open, and removed duplicated bottom mobile equipped-skills bar | `web/tests/mobile-controls.test.mjs` · `mobile-skill-tree.test.mjs` |
| 2026-12-16 (`63bcce1`) | Separated Combat Equipment and Avatar Costume paperdoll layers in `inventoryState.ts` | `web/tests/inventory-equip.test.mjs` |
| 2026-12-18 (`075d8b9`) | Removed Character Status (`U`) menu and hotkey from `index.html`, `statusPlateWidget.ts`, `utilityWidgets.ts`, `inputController.ts`, and `elswordHud.css` | `web/tests/hud-factory.test.mjs` |
| 2026-12-18 (`579bbb1`) | Implemented atomic double-buffered zero-gap 3D swaps, fixed Ara `Hair_1` `SkinnedMesh` resolution (ignoring `Hair` `Bone`), and completed 8-slot accessory polish | `web/tests/equipment-effects.test.mjs` |

## Root cause

1. **Shared Paperdoll Slot Map:** Early inventory state merged Combat Equipment and Avatar Costumes into a single slot dictionary, causing cosmetic equips to overwrite combat gear.
2. **Missing Modal Input Gate:** `InputController` did not check Skill Page open state before dispatching combat/movement actions.
3. **Unfiltered Scene-Graph Name Lookup & Non-Atomic Mesh Removal:** Looking up default body parts by name without filtering out `THREE.Bone` nodes matched Ara's `Hair` skeleton bone instead of `Hair_1`, and removing active gear before async GLB load finished exposed naked frames.

## Action items

| Action | Owner | Status | Verification |
|---|---|---|---|
| Separate Combat Equipment & Avatar Costume layers with 8-slot accessory resolver | Engineering | Done | `web/tests/inventory-equip.test.mjs` (`RG-006`) |
| Enforce modal Skill Page input block and remove duplicate mobile bar | Engineering | Done | `web/tests/mobile-controls.test.mjs` (`RG-017`, `RG-018`) |
| Ignore `THREE.Bone` in `resolveDefaultBodyPartName` and implement atomic double-buffered zero-gap swaps | Engineering | Done | `web/tests/equipment-effects.test.mjs` (`RG-004`, `RG-005`) |
| Remove Character Status (`U`) menu and hotkey | Engineering | Done | `web/tests/hud-factory.test.mjs` (`RG-028`) |

## Lessons learned

- Always filter scene-graph lookups by concrete Three.js type (`isSkinnedMesh` / `isMesh`) when resolving character body parts so skeleton bone names can never shadow renderable geometry.
- Modal configuration windows (Skill Page, Cash Shop) must explicitly gate gameplay input dispatch at the `InputController` boundary.

## Verification

- `npm --prefix web test`: `equipment-effects.test.mjs`, `inventory-equip.test.mjs`, `mobile-controls.test.mjs`, `mobile-skill-tree.test.mjs`, and `hud-factory.test.mjs` all pass (`102/102` total).

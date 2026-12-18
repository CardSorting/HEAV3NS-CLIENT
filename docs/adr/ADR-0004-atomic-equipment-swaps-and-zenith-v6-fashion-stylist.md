<!-- [LAYER: UI] -->
# ADR-0004: Atomic Double-Buffered 8-Slot Equipment Swaps, Combat/Avatar Paperdoll Separation & Zenith v6 OKLab Fashion Stylist

- **Status**: Accepted
- **Date**: 2026-12-18
- **Deciders**: HEAV3NS-CLIENT Engineering
- **Related work**: [`KB-03`](../knowledgebase/03-rendering-physics-and-character-pipeline.md) · [`KB-04`](../knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) · [`PM-001`](../post-mortems/PM-001-kom-idle-stubs-and-mesh-winding-alpha-defects.md)

## Status

Accepted and implemented across commits `63bcce1`, `afffa15`, `7d61b21`, `21ebdd3`, `63ebf3d`, `0b76ee2`, `e311dee`, `936b017`, and `579bbb1`.

## Context

Early equipment swaps tore down the active 3D costume mesh before the replacement GLB finished loading, causing visible naked/missing-asset flashes during rapid inventory clicks and Cash Shop try-on. Simultaneously, naive random outfit generators in the Cash Shop produced clashing colors, novelty-item leaks, hair-hat clipping, and repeated silhouettes across the 8-hero catalog.

## Decision

1. **Strict Combat Equipment vs. Avatar Costume Paperdoll Separation (`63bcce1`, `579bbb1`):**
   - Separate Combat Equipment and Avatar Costume layers in `inventoryState.ts` and `slotResolver.ts`, supporting full 8-slot accessory resolution and `coveredParts` occlusion.
2. **Atomic Double-Buffered Zero-Gap 3D Swaps (`equipmentVisuals.ts`, `579bbb1`):**
   - Resolve, load, skin, and apply EC-ART-01 shaders to incoming equipment meshes off-scene before atomically swapping them into the character rig and synchronously disposing superseded meshes in the same frame.
   - Explicitly guard `resolveDefaultBodyPartName` against skeleton `Bone` name collisions (e.g., Ara `Hair` bone vs. `Hair_1` `SkinnedMesh`).
3. **Zenith v6 OKLab Beam-Search Fashion Stylist (`fashionStylistFactory.ts`, `fashion_style_indexer.py`):**
   - Index real-pixel K-Means OKLab palettes, real-GLB skin exposure percentages, hair-hat collision guards, and 16 accessory vibes offline into `fashion_style_index.json` v6.
   - Execute deterministic OKLab beam search (`beamOptimizer.ts`, `colorTheory.ts`, `strategies.ts`) enforcing `60-30-10` color discipline, `7x7` silhouette register quarantine, `8` Scorching Spicy Allure lanes, interactive Paperdoll pinning (`AnchorRemixStylist`), anti-repeat strategy rotation, and Look History backtrack (`◀/▶`).
4. **Streamlined Mobile-First Gacha Boutique (`cashShopRenderer.ts`, `cashShopState.ts`, `936b017`):**
   - Consolidate Cash Shop into 2 pillars (`Showcase` & `Dress-Up`) with a 2-column product grid excluding consumables, spotlight banners, rarity tiers, and multi-slot Fitting Room try-on.

### Options considered

- **Synchronous remove-then-load swap:** Rejected; produces visible missing-mesh frames on rapid clicks or slow network fetches.
- **RGB/HSL heuristic outfit pairing:** Rejected; RGB/HSL fails perceptual color uniformity and cannot prevent silhouette clashes or 3D hair-hat clipping.

## Consequences

### Positive

- Zero missing-asset frames during equip, rapid re-equip, and synchronous unequip.
- Deterministic `>= 78%` outfit harmony across all `8` heroes x `5` concrete styling strategies with zero novelty leaks and zero slot collisions.

### Negative / trade-offs

- Double-buffering briefly holds both incoming and outgoing GPU buffers during the transition frame until synchronous disposal completes.
- Adding new Cash Shop items requires re-running `fashion_style_indexer.py` and `audit_cashshop_meshes.py`.

## Verification

- `web/tests/equipment-effects.test.mjs`: Proves atomic zero-gap swaps, Ara `Hair_1` guard, animated `.X` gear clips, glow meshes, and particle emitters.
- `web/tests/fashion-stylist.test.mjs`: Proves `fashion_style_index.json` v6 zero drift, `>= 78%` harmony across 8 heroes x 5 strategies, pinning, Look History, and Theme/Color-Mood studio controls.
- `web/tests/cashshop-factory.test.mjs` & `web/tests/inventory-equip.test.mjs`: Pass cleanly.

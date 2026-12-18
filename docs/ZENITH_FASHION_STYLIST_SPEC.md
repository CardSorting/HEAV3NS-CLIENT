<!-- [LAYER: UI] -->
# Zenith v6 Fashion Stylist & Mobile Gacha Boutique Specification

Authoritative technical specification consolidating the Cash Shop 3D try-on, atomic double-buffered equipment swaps, mobile-first Gacha Boutique, and Zenith v1–v6 OKLab Fashion Stylist evolution across commits `4468f95`, `63bcce1`, `afffa15`, `5893b05`, `5e7b83f`, `23150d3`, `1b329cb`, `96f552f`, `c1c7b85`, `7d61b21`, `21ebdd3`, `63ebf3d`, `8ab8fb8`, `0b76ee2`, `e311dee`, `936b017`, and `579bbb1`.

## 1. Zenith Stylist Evolution Trajectory

| Version | Commit | Architectural Milestone |
|---|---|---|
| **Zenith v1** | `7d61b21` | Factory-pattern `FashionStylist` engine with real-pixel palettes, KOG series pairing & theme/color harmony |
| **Zenith v2** | `21ebdd3` | OKLab perceptual beam-search `FashionStylistFactory`, `7x7` silhouette register quarantine, `60-30-10` color discipline & Paperdoll pinning |
| **Zenith v3** | `63ebf3d` | K-Means OKLab palette extraction, 3D GLB geometry harmony, coordinate polish, exposure cooldown, Look History (`◀/▶`) & Theme/Color-Mood controls |
| **Zenith v5** | `0b76ee2` | 7-lane Spicy Allure couture engine & expanded studio UI |
| **Zenith v6** | `e311dee` | Scorching 8-lane real-GLB skin exposure % indexing, hair-hat collision guard, `16` accessory vibes & zero-clip couture engine |

## 2. Offline Indexer & Perceptual Color Engine

- **Offline Indexer (`tools/asset-pipeline/fashion_style_indexer.py`):** Generates `fashion_style_index.json` v6 containing:
  - K-Means OKLab perceptual color palettes extracted from real costume textures.
  - Real-GLB skin exposure percentages measured directly from 3D meshes.
  - Hair-hat collision flags, `7` Named Spicy lanes + `8`-lane Scorching couture metadata, and `16` Accessory Vibes.
- **Beam Optimizer & Strategies (`web/src/cashshop/styling/`):**
  - `colorTheory.ts`: OKLab perceptual `ΔE`, `60-30-10` dominant/secondary/accent balance, and `7x7` Silhouette Register anti-clash quarantine.
  - `fashionStylistFactory.ts` & `strategies.ts`: Registers `6` default strategies (including `SpicyAllureStylist` and `AnchorRemixStylist` for interactive Paperdoll pinning) with open/closed custom strategy overrides.
  - **Verified Floor (`web/tests/fashion-stylist.test.mjs`, `RG-025`):** All `8` heroes x `5` concrete strategies achieve `>= 78%` harmony with `0` novelty leaks and `0` slot collisions (`772.2 ms`), anti-repeat strategy rotation, atomic Buy & Equip pin clearing, and Look History backtrack.

## 3. Mobile-First 2-Pillar Gacha Boutique & Atomic 8-Slot Equipment Swaps

- **Boutique UX (`1b329cb`, `96f552f`, `936b017`):**
  - Streamlined to `2` pillars (`Showcase` & `Dress-Up`) with a `2`-column product grid everywhere, excluding setup/pet-care consumables.
  - Supports `6` `CashShopItemFactory` archetypes across `23` KOG categories, K-Ching checkout/gifting/Cash Locker, rarity tiers, spotlight banner, and multi-slot Fitting Room try-on.
  - Enlarged touch targets, full-viewport unclipped scrollable sheets (`2b59214`), kinetic touch/pointer drag-to-scroll (`806255c`), and 5-viewport 3D frustum safe-rect containment (`showcaseFraming.ts`).
- **Atomic Double-Buffered 8-Slot Swaps (`579bbb1`, `equipmentVisuals.ts`):**
  - Strictly separates Combat Equipment and Avatar Costume paperdoll layers (`63bcce1`) across 8 accessory slots (`slotResolver.ts`).
  - Loads, skins, and shades incoming GLB gear off-scene before swapping atomically in a single frame with synchronous disposal—guaranteeing **zero missing-asset frames** (`RG-005`) and guarding Ara's `Hair_1` `SkinnedMesh` against skeleton `Bone` shadowing (`RG-004`).

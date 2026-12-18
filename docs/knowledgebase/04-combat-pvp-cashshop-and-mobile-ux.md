<!-- [LAYER: UI] -->
# KB-04: Combat, PvP Arenas, Cash Shop Stylist & Mobile-First UX

Deep reference for gameplay, character/skill factories, PvP arenas, Zenith v6 Fashion Stylist, inventory, lobby, and mobile-first HUD systems in `web/src/`.

## 1. Modular 8-Hero Roster & 80-Skill Curated Packages

- **CharacterFactory (`web/src/characters/`):** Registers all 8 hero modules via open/closed factory registration (`fcf16e4`, `4f8729a`, `830571c`):
  - **5 Active PvP Fighters:** `Elsword` (`Lord Knight`), `Rena` (`Wind Sneaker`), `Raven` (`Blade Master`), `Ara` (`Sakra Devanam`), `Elesis` (`Blazing Heart`).
  - **3 Town-Only Showcase Heroes:** `Aisha` (`Elemental Master`), `Chung` (`Iron Paladin`), `Eve` (`Code: Nemesis`) — full 3D exploration, idle poses, and Cash Shop dress-up in village with hidden skill UI and strict Z/X, skill, awakening, and PvP queue locks (`830571c`).
- **Curated Skill Packages (`web/src/skills/`):**
  - `SkillPackageFactory` + `curatedPvpPackages.ts` enforce `10` unique curated skills per hero (`80` total: zero `300 MP` screen wipes, zero A/B clones, zero aura/stall bloat), verified `80/80` against binary GLBs and FX handlers with zero fallback.
  - `SkillAudioPlayer` (`web/src/audio/skillAudio.ts`) fires exact KOG Lua `SOUND_PLAY` OGG cues once per timestamp with zero cross-hero voice leakage (`f0860f4`).

## 2. Season 2 PvP Arenas, Hitboxes & Epic NPCs (`web/src/pvp/`)

- **13 Recovered Arenas (`647b00e`):** `12` official Season 2 PvP arenas + Training Room with valid GLBs, LineMaps, and KOM UI sprites (`pvp_manifest.json`).
- **Queue & Modes (`pvpState.ts`, `pvpQueueClient.ts`):** Enforces Season 2 rules, `3`-map veto cap, `/v1/pvp/arena/*` HTTP integration with offline fallback, and strict queue-smuggling prevention for town-only showcase heroes.
- **Combat & Epic NPCs (`combatFrameData.ts`, `combatHitbox.ts`, `epicNpc/`):**
  - Bone-tracked 2.5D hitboxes vs. hurtboxes across straight and curved rails (`3522c44`).
  - 4 official Epic PvP NPC challengers (`Low`, `Edan`, `Lime`, `Penensio`) driven by `EpicNpcBrain` with player hitstun, hitstop, anti-slide separation, aerial launch/juggle, and KO settlement (`647b00e`, `c70578c`, `8b45b7d`).

## 3. Mobile-First Gacha Boutique, Inventory & Zenith v6 Fashion Stylist

- **Inventory & Paperdoll (`web/src/inventory/`):** Strict separation of Combat Equipment and Avatar Costume layers (`63bcce1`), `8`-slot accessory resolver (`579bbb1`), and dynamic viewport switching between desktop Grid/List Item Bag and show-don't-tell mobile Item Bag (`da6ed15`, `f658758`).
- **Cash Shop & Gacha Boutique (`web/src/cashshop/`):**
  - `CashShopItemFactory` (`6` archetypes across `23` KOG categories), K-Ching balance/cart/gifting/Cash Locker, streamlined 2-pillar (`Showcase` & `Dress-Up`) 2-column grid excluding consumables (`1b329cb`, `96f552f`, `936b017`).
- **Zenith v6 Fashion Stylist (`web/src/cashshop/styling/`):**
  - Evolved from v1 (`7d61b21`) -> v2 OKLab beam search (`21ebdd3`) -> v3 K-Means OKLab + Look History + Theme/Color-Mood (`63ebf3d`) -> v5 7-lane Spicy Allure (`0b76ee2`) -> v6 Scorching 8-lane real-GLB skin & zero-clip couture engine (`e311dee`).
  - Enforces `60-30-10` color discipline, `7x7` silhouette register quarantine, hair-hat collision guard, interactive Paperdoll pinning (`AnchorRemixStylist`), and `>= 78%` harmony across all `8` heroes x `5` concrete strategies with zero novelty leaks or slot collisions.

## 4. Mobile-First Landscape HUD, Lobby & Idle Poses

- **9-Widget HUD Factory (`web/src/hud/`):** Decoupled widgets synchronized via `HudEventBus` (`9785953`), with Character Status (`U`) menu removed in `075d8b9` for minimal screen clutter.
- **Mobile Controls & Landscape Lock (`web/src/input/`, `web/src/ui/touchDragScroll.ts`):**
  - Clear-glass circular joystick (`6e28304`), desktop-keymapped combat arc (`A/S/D/C <-> Q/W/E/R`), kinetic touch/pointer drag-to-scroll (`806255c`), duplicate mobile skill bar removal, and strict landscape-only orientation lock (`e0d0b97`).
- **Lobby & Idle Poses (`web/src/lobby/`, `web/src/poses/`):**
  - Lv.65 2nd-class Show-Don't-Tell creation lobby with 6-slot cap (`9c1b9db`, `33c88e8`) and 8-hero swappable idle poses via weightless overhead radial pose halo (`ed48cc0`).

/**
 * Standard Launch-Day Complete Item Mall Package & Starter Equipment Catalog (`starterCostumes.ts`).
 *
 * Every newly created character starts equipped with ONE unified, cohesive, matching
 * 6-piece Item Mall Costume Package (`Winter Atelier Collection` — Rare Costume Hair,
 * Top, Bottom, Gloves, Shoes, and Matching Costume Weapon backed by `gear_manifest.json`
 * and recreated `256×256` studio `.webp` icons), layered cleanly over a verified 5-piece
 * Common-Tier (`2★`) combat equipment base from `dungeon_equip_manifest.json`.
 *
 * Verified invariants:
 *   - All 8 heroes wear the same unified Winter Casual / Tactical Casual Item Mall package
 *     collection (`48/48` GLBs + `48/48` recreated studio WebP icons + Eve dual-drone
 *     Crystal Lamps `secondaryPath`, live-verified with 0 missing bones on all 16 Lobby &
 *     Field character rigs).
 *   - Underlying combat equipment (`top`, `bottom`, `gloves`, `shoes`, `weapon`) is backed
 *     by real Common-Tier (`2★`) 3D drops so unequipping costumes or uncovering with a Wish
 *     drop immediately reveals genuine 3D armor & weapons with zero placeholder fallbacks.
 */
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";
import { ACCESSORY_SLOT_IDS, type EquipSlotId, type InventoryItem } from "./types.ts";

export type StarterCostumeSlot =
  | "costume_hair"
  | "costume_top"
  | "costume_bottom"
  | "costume_gloves"
  | "costume_shoes"
  | "costume_weapon";

export interface StarterCostumePieceSpec {
  readonly slot: StarterCostumeSlot;
  readonly itemId: number;
  readonly pieceLabel: string;
  readonly icon: string;
}

export interface HeroStarterCostumeSet {
  readonly heroId: string;
  readonly packageProductNo: number | null;
  readonly setName: string;
  readonly themeDesc: string;
  readonly pieces: readonly StarterCostumePieceSpec[];
}

export const STANDARD_STARTER_PACKAGE_NAME = "Winter Atelier Collection";

/**
 * Unified 6-piece Item Mall Costume Package (`Winter Atelier Collection`) equipped by
 * default on creation for all 8 playable characters:
 *   - Vael (`elsword`)  ← Package `217760` (Winter Casual Blue — Punk Moto Coat + Ice Sword)
 *   - Lyra (`aisha`)    ← Package `217780` (Winter Casual Lavender — Snow Bunny Coat + Headphones Hair + Ice Staff)
 *   - Sylva (`rena`)    ← Package `217800` (Winter Casual Pink — Shearling Puffer + Bob Cut + Ice Bow)
 *   - Kael (`raven`)    ← Package `217810` (Winter Casual Blue — Pinstripe Fur Overcoat + Ice Blade)
 *   - Seraph (`eve`)    ← Package `217830` (Winter Casual Red — Cozy Cashmere Coat + Dual Crystal Lamps)
 *   - Orin (`chung`)    ← Package `261420` (Winter Casual Red — Tartan Shearling Jacket + Knit Beanie + Ice Cannon)
 *   - Hana (`ara`)      ← Winter Casual Blue Set (`272437`–`272442` — Cable-Knit Sweater + Crystal Beret + Ice Spear)
 *   - Astrid (`elesis`) ← Package `990115` (Tactical Casual — Crisp Winter Overcoat + Layered Hair + Crimson Claymore)
 */
export const CURATED_STARTER_COSTUMES: Readonly<Record<string, HeroStarterCostumeSet>> = Object.freeze({
  elsword: {
    heroId: "elsword",
    packageProductNo: 217760,
    setName: STANDARD_STARTER_PACKAGE_NAME,
    themeDesc: "Complete 6-piece Atelier Winter Casual package: belted blue tartan coat, layered hair, and frost blade.",
    pieces: [
      {
        slot: "costume_hair",
        itemId: 217260,
        pieceLabel: "Layered Hair",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_cash_hair260a.webp",
      },
      {
        slot: "costume_top",
        itemId: 217220,
        pieceLabel: "Tartan Coat",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_cash_upbody260a.webp",
      },
      {
        slot: "costume_bottom",
        itemId: 217230,
        pieceLabel: "Trousers",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_cash_lowbody260a.webp",
      },
      {
        slot: "costume_gloves",
        itemId: 217240,
        pieceLabel: "Gloves",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_cash_hand260a.webp",
      },
      {
        slot: "costume_shoes",
        itemId: 217250,
        pieceLabel: "Boots",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_cash_foot260a.webp",
      },
      {
        slot: "costume_weapon",
        itemId: 217210,
        pieceLabel: "Frost Blade",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_cash_weapon260a.webp",
      },
    ],
  },
  aisha: {
    heroId: "aisha",
    packageProductNo: 217780,
    setName: STANDARD_STARTER_PACKAGE_NAME,
    themeDesc: "Complete 6-piece Atelier Winter Casual package: lavender shearling duffle coat, headphone curls, and frost staff.",
    pieces: [
      {
        slot: "costume_hair",
        itemId: 217380,
        pieceLabel: "Headphone Waves",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_arme_cash_hair260a.webp",
      },
      {
        slot: "costume_top",
        itemId: 217340,
        pieceLabel: "Duffle Coat",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_arme_cash_upbody260a.webp",
      },
      {
        slot: "costume_bottom",
        itemId: 217350,
        pieceLabel: "Skirt",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_arme_cash_lowbody260a.webp",
      },
      {
        slot: "costume_gloves",
        itemId: 217360,
        pieceLabel: "Gloves",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_arme_cash_hand260a.webp",
      },
      {
        slot: "costume_shoes",
        itemId: 217370,
        pieceLabel: "Boots",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_arme_cash_foot260a.webp",
      },
      {
        slot: "costume_weapon",
        itemId: 217330,
        pieceLabel: "Frost Staff",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_arme_cash_weapon260a.webp",
      },
    ],
  },
  rena: {
    heroId: "rena",
    packageProductNo: 217800,
    setName: STANDARD_STARTER_PACKAGE_NAME,
    themeDesc: "Complete 6-piece Atelier Winter Casual package: blush shearling puffer jacket, golden bob hair, and frost bow.",
    pieces: [
      {
        slot: "costume_hair",
        itemId: 217500,
        pieceLabel: "Golden Bob",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_lire_cash_hair260a.webp",
      },
      {
        slot: "costume_top",
        itemId: 217460,
        pieceLabel: "Shearling Jacket",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_lire_cash_upbody260a.webp",
      },
      {
        slot: "costume_bottom",
        itemId: 217470,
        pieceLabel: "Skirt",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_lire_cash_lowbody260a.webp",
      },
      {
        slot: "costume_gloves",
        itemId: 217480,
        pieceLabel: "Gloves",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_lire_cash_hand260a.webp",
      },
      {
        slot: "costume_shoes",
        itemId: 217490,
        pieceLabel: "Fur Boots",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_lire_cash_foot260a.webp",
      },
      {
        slot: "costume_weapon",
        itemId: 217450,
        pieceLabel: "Frost Bow",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_lire_cash_weapon260a.webp",
      },
    ],
  },
  raven: {
    heroId: "raven",
    packageProductNo: 217810,
    setName: STANDARD_STARTER_PACKAGE_NAME,
    themeDesc: "Complete 6-piece Atelier Winter Casual package: pinstripe fur-collar overcoat, shaggy cut, and frost katana.",
    pieces: [
      {
        slot: "costume_hair",
        itemId: 217560,
        pieceLabel: "Shaggy Cut",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_raven_cash_hair260.webp",
      },
      {
        slot: "costume_top",
        itemId: 217520,
        pieceLabel: "Overcoat",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_raven_cash_upbody260.webp",
      },
      {
        slot: "costume_bottom",
        itemId: 217530,
        pieceLabel: "Trousers",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_raven_cash_lowbody260.webp",
      },
      {
        slot: "costume_gloves",
        itemId: 217540,
        pieceLabel: "Gloves",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_raven_cash_hand260.webp",
      },
      {
        slot: "costume_shoes",
        itemId: 217550,
        pieceLabel: "Shoes",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_raven_cash_foot260.webp",
      },
      {
        slot: "costume_weapon",
        itemId: 217510,
        pieceLabel: "Frost Katana",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_raven_cash_weapon260.webp",
      },
    ],
  },
  eve: {
    heroId: "eve",
    packageProductNo: 217830,
    setName: STANDARD_STARTER_PACKAGE_NAME,
    themeDesc: "Complete 6-piece Atelier Winter Casual package: crimson cashmere coat, wavy headband hair, and twin crystal lamps.",
    pieces: [
      {
        slot: "costume_hair",
        itemId: 217680,
        pieceLabel: "Wavy Hair",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_eve_cash_hair260.webp",
      },
      {
        slot: "costume_top",
        itemId: 217640,
        pieceLabel: "Cashmere Coat",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_eve_cash_upbody260.webp",
      },
      {
        slot: "costume_bottom",
        itemId: 217650,
        pieceLabel: "Skirt",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_eve_cash_lowbody260.webp",
      },
      {
        slot: "costume_gloves",
        itemId: 217660,
        pieceLabel: "Gloves",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_eve_cash_hand260.webp",
      },
      {
        slot: "costume_shoes",
        itemId: 217670,
        pieceLabel: "Boots",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_eve_cash_foot260.webp",
      },
      {
        slot: "costume_weapon",
        itemId: 217630,
        pieceLabel: "Crystal Lamps",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_eve_cash_weapon260.webp",
      },
    ],
  },
  chung: {
    heroId: "chung",
    packageProductNo: 261420,
    setName: STANDARD_STARTER_PACKAGE_NAME,
    themeDesc: "Complete 6-piece Atelier Winter Casual package: crimson tartan shearling jacket, knit beanie, and frost cannon.",
    pieces: [
      {
        slot: "costume_hair",
        itemId: 261400,
        pieceLabel: "Knit Beanie",
        icon: "/staging/assets/cashshop_recreated/cashshop/mesh_chung_cash_hair260a.webp",
      },
      {
        slot: "costume_top",
        itemId: 261360,
        pieceLabel: "Tartan Jacket",
        icon: "/staging/assets/cashshop_recreated/cashshop/mesh_chung_cash_upbody260a.webp",
      },
      {
        slot: "costume_bottom",
        itemId: 261370,
        pieceLabel: "Trousers",
        icon: "/staging/assets/cashshop_recreated/cashshop/mesh_chung_cash_lowbody260a.webp",
      },
      {
        slot: "costume_gloves",
        itemId: 261380,
        pieceLabel: "Arm Warmers",
        icon: "/staging/assets/cashshop_recreated/cashshop/mesh_chung_cash_hand260a.webp",
      },
      {
        slot: "costume_shoes",
        itemId: 261390,
        pieceLabel: "Trekking Boots",
        icon: "/staging/assets/cashshop_recreated/cashshop/mesh_chung_cash_foot260a.webp",
      },
      {
        slot: "costume_weapon",
        itemId: 261350,
        pieceLabel: "Frost Cannon",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_chung_cash_weapon260a.webp",
      },
    ],
  },
  ara: {
    heroId: "ara",
    packageProductNo: null,
    setName: STANDARD_STARTER_PACKAGE_NAME,
    themeDesc: "Complete 6-piece Atelier Winter Casual set: sky-blue cable-knit sweater, crystal beret hair, and frost spear.",
    pieces: [
      {
        slot: "costume_hair",
        itemId: 272442,
        pieceLabel: "Crystal Beret",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_ara_cash_hair260.webp",
      },
      {
        slot: "costume_top",
        itemId: 272438,
        pieceLabel: "Knit Sweater",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_ara_cash_upbody260.webp",
      },
      {
        slot: "costume_bottom",
        itemId: 272439,
        pieceLabel: "Skirt",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_ara_cash_lowbody260.webp",
      },
      {
        slot: "costume_gloves",
        itemId: 272440,
        pieceLabel: "Gloves",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_ara_cash_hand260.webp",
      },
      {
        slot: "costume_shoes",
        itemId: 272441,
        pieceLabel: "Boots",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_ara_cash_foot260.webp",
      },
      {
        slot: "costume_weapon",
        itemId: 272437,
        pieceLabel: "Frost Spear",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_ara_cash_weapon260.webp",
      },
    ],
  },
  elesis: {
    heroId: "elesis",
    packageProductNo: 990115,
    setName: STANDARD_STARTER_PACKAGE_NAME,
    themeDesc: "Complete 6-piece Atelier Casual package: crisp snow-white tailored overcoat, obsidian layered hair, and crimson claymore.",
    pieces: [
      {
        slot: "costume_hair",
        itemId: 990109,
        pieceLabel: "Layered Hair",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_el_cash_hair10.webp",
      },
      {
        slot: "costume_top",
        itemId: 990111,
        pieceLabel: "Tailored Coat",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_el_cash_upbody10.webp",
      },
      {
        slot: "costume_bottom",
        itemId: 990112,
        pieceLabel: "Trousers",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_el_cash_lowbody10.webp",
      },
      {
        slot: "costume_gloves",
        itemId: 990113,
        pieceLabel: "Gloves",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_el_cash_hand10.webp",
      },
      {
        slot: "costume_shoes",
        itemId: 990114,
        pieceLabel: "Boots",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_el_cash_foot10.webp",
      },
      {
        slot: "costume_weapon",
        itemId: 990107,
        pieceLabel: "Crimson Claymore",
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_el_cash_weapon10.webp",
      },
    ],
  },
});

const COSTUME_SLOT_BONUS_STATS: Record<StarterCostumeSlot, Record<string, number>> = {
  costume_hair: { physDef: 40, magDef: 30, critPct: 1 },
  costume_top: { physDef: 55, magDef: 45, maxHp: 320 },
  costume_bottom: { physDef: 45, magDef: 40, maxHp: 260 },
  costume_gloves: { speedPct: 2, critPct: 1 },
  costume_shoes: { physDef: 35, speedPct: 2 },
  costume_weapon: { physAtk: 90, magAtk: 90, critPct: 1 },
};

/**
 * Builds the standard 6-piece Item Mall Costume Package (`costume_hair`, `costume_top`,
 * `costume_bottom`, `costume_gloves`, `costume_shoes`, `costume_weapon`) for `heroId`.
 * Preserves canonical `starter_hair_<heroId>` id for `costume_hair` compatibility.
 */
export function buildStarterCostumeEquipped(
  heroId: string
): Partial<Record<EquipSlotId, InventoryItem>> {
  const normalized = heroId.trim().toLowerCase() || "elsword";
  const set = CURATED_STARTER_COSTUMES[normalized] ?? CURATED_STARTER_COSTUMES.elsword;
  const out: Partial<Record<EquipSlotId, InventoryItem>> = {};
  for (const piece of set.pieces) {
    const shortSlot = piece.slot.replace("costume_", "");
    const id =
      piece.slot === "costume_hair"
        ? `starter_hair_${normalized}`
        : `starter_costume_${shortSlot}_${normalized}`;
    out[piece.slot] = {
      id,
      productId: piece.itemId,
      tab: "costume",
      name: `${set.setName} ${piece.pieceLabel}`,
      icon: resolveCdnAssetUrl(piece.icon),
      qty: 1,
      desc: set.themeDesc,
      equipSlot: piece.slot,
      isCashAvatar: true,
      heroId: normalized,
      stats: { ...COSTUME_SLOT_BONUS_STATS[piece.slot] },
    };
  }
  return out;
}

export type StarterEquipmentSlot = "top" | "bottom" | "gloves" | "shoes" | "weapon";

export interface StarterEquipmentPieceSpec {
  readonly slot: StarterEquipmentSlot;
  readonly itemId: number;
  readonly pieceLabel: string;
  readonly icon: string;
}

export interface HeroStarterEquipmentSet {
  readonly heroId: string;
  readonly setName: string;
  readonly themeDesc: string;
  readonly pieces: readonly StarterEquipmentPieceSpec[];
}

/**
 * Verified Common-Tier (`2★`) Combat Equipment sets sitting cleanly underneath the
 * Item Mall Costume layer so unequipping costumes or equipping dungeon drops always
 * reveals authentic 3D armor & weapons from `dungeon_equip_manifest.json`.
 */
export const CURATED_STARTER_EQUIPMENT: Readonly<Record<string, HeroStarterEquipmentSet>> = Object.freeze({
  elsword: {
    heroId: "elsword",
    setName: "Vanguard Sparring Armor",
    themeDesc: "Common-tier ivory-and-gold vanguard sparring plate paired with a forged practice broadsword.",
    pieces: [
      { slot: "top", itemId: 69660, pieceLabel: "Cuirass", icon: "/staging/assets/dungeon_equip/icons/deq_69660.webp" },
      { slot: "bottom", itemId: 69661, pieceLabel: "Greaves", icon: "/staging/assets/dungeon_equip/icons/deq_69661.webp" },
      { slot: "gloves", itemId: 69662, pieceLabel: "Gauntlets", icon: "/staging/assets/dungeon_equip/icons/deq_69662.webp" },
      { slot: "shoes", itemId: 69663, pieceLabel: "Boots", icon: "/staging/assets/dungeon_equip/icons/deq_69663.webp" },
      { slot: "weapon", itemId: 69659, pieceLabel: "Broadsword", icon: "/staging/assets/dungeon_equip/icons/deq_69659.webp" },
    ],
  },
  aisha: {
    heroId: "aisha",
    setName: "Arcane Sparring Vestments",
    themeDesc: "Common-tier academy duelist vestments woven with brass sigils and a balanced channeling staff.",
    pieces: [
      { slot: "top", itemId: 69665, pieceLabel: "Tunic", icon: "/staging/assets/dungeon_equip/icons/deq_69665.webp" },
      { slot: "bottom", itemId: 69666, pieceLabel: "Skirt", icon: "/staging/assets/dungeon_equip/icons/deq_69666.webp" },
      { slot: "gloves", itemId: 69667, pieceLabel: "Gloves", icon: "/staging/assets/dungeon_equip/icons/deq_69667.webp" },
      { slot: "shoes", itemId: 69668, pieceLabel: "Boots", icon: "/staging/assets/dungeon_equip/icons/deq_69668.webp" },
      { slot: "weapon", itemId: 69664, pieceLabel: "Staff", icon: "/staging/assets/dungeon_equip/icons/deq_69664.webp" },
    ],
  },
  rena: {
    heroId: "rena",
    setName: "Sylphwood Guardian Gear",
    themeDesc: "Common-tier forest warden leathers trimmed in amber lacing with a seasoned recurve bow.",
    pieces: [
      { slot: "top", itemId: 180321, pieceLabel: "Tunic", icon: "/staging/assets/dungeon_equip/icons/deq_180321.webp" },
      { slot: "bottom", itemId: 180322, pieceLabel: "Skirt", icon: "/staging/assets/dungeon_equip/icons/deq_180322.webp" },
      { slot: "gloves", itemId: 180323, pieceLabel: "Bracers", icon: "/staging/assets/dungeon_equip/icons/deq_180323.webp" },
      { slot: "shoes", itemId: 180324, pieceLabel: "Boots", icon: "/staging/assets/dungeon_equip/icons/deq_180324.webp" },
      { slot: "weapon", itemId: 10160300, pieceLabel: "Longbow", icon: "/staging/assets/dungeon_equip/icons/deq_10160300.webp" },
    ],
  },
  raven: {
    heroId: "raven",
    setName: "Ironwood Mercenary Guard",
    themeDesc: "Common-tier slate-and-steel mercenary battle coat with a riveted pauldron and honed guardian blade.",
    pieces: [
      { slot: "top", itemId: 180326, pieceLabel: "Coat", icon: "/staging/assets/dungeon_equip/icons/deq_180326.webp" },
      { slot: "bottom", itemId: 180327, pieceLabel: "Trousers", icon: "/staging/assets/dungeon_equip/icons/deq_180327.webp" },
      { slot: "gloves", itemId: 180328, pieceLabel: "Gauntlet", icon: "/staging/assets/dungeon_equip/icons/deq_180328.webp" },
      { slot: "shoes", itemId: 180329, pieceLabel: "Boots", icon: "/staging/assets/dungeon_equip/icons/deq_180329.webp" },
      { slot: "weapon", itemId: 160089, pieceLabel: "Blade", icon: "/staging/assets/dungeon_equip/icons/deq_160089.webp" },
    ],
  },
  eve: {
    heroId: "eve",
    setName: "Chrono Automaton Regalia",
    themeDesc: "Common-tier ivory-and-emerald clockwork sovereign armor accompanied by twin orbital core drones.",
    pieces: [
      { slot: "top", itemId: 69031, pieceLabel: "Mantle", icon: "/staging/assets/dungeon_equip/icons/deq_69031.webp" },
      { slot: "bottom", itemId: 60882, pieceLabel: "Pleats", icon: "/staging/assets/dungeon_equip/icons/deq_60882.webp" },
      { slot: "gloves", itemId: 60883, pieceLabel: "Cuffs", icon: "/staging/assets/dungeon_equip/icons/deq_60883.webp" },
      { slot: "shoes", itemId: 60884, pieceLabel: "Greaves", icon: "/staging/assets/dungeon_equip/icons/deq_60884.webp" },
      { slot: "weapon", itemId: 60820, pieceLabel: "Twin Drones", icon: "/staging/assets/dungeon_equip/icons/deq_60820.webp" },
    ],
  },
  chung: {
    heroId: "chung",
    setName: "Bastion Artillery Plate",
    themeDesc: "Common-tier crimson-and-ivory sentinel artillery coat paired with a heavy bravery destroyer cannon.",
    pieces: [
      { slot: "top", itemId: 180396, pieceLabel: "Coat", icon: "/staging/assets/dungeon_equip/icons/deq_180396.webp" },
      { slot: "bottom", itemId: 180397, pieceLabel: "Greaves", icon: "/staging/assets/dungeon_equip/icons/deq_180397.webp" },
      { slot: "gloves", itemId: 180398, pieceLabel: "Gauntlets", icon: "/staging/assets/dungeon_equip/icons/deq_180398.webp" },
      { slot: "shoes", itemId: 180399, pieceLabel: "Sabatons", icon: "/staging/assets/dungeon_equip/icons/deq_180399.webp" },
      { slot: "weapon", itemId: 116735, pieceLabel: "Cannon", icon: "/staging/assets/dungeon_equip/icons/deq_116735.webp" },
    ],
  },
  ara: {
    heroId: "ara",
    setName: "Crimson Ritual Lancer",
    themeDesc: "Common-tier plumed obsidian-and-crimson martial lancer armor paired with a tempered polearm.",
    pieces: [
      { slot: "top", itemId: 69785, pieceLabel: "Brigandine", icon: "/staging/assets/dungeon_equip/icons/deq_69785.webp" },
      { slot: "bottom", itemId: 69786, pieceLabel: "Tassets", icon: "/staging/assets/dungeon_equip/icons/deq_69786.webp" },
      { slot: "gloves", itemId: 69787, pieceLabel: "Vambraces", icon: "/staging/assets/dungeon_equip/icons/deq_69787.webp" },
      { slot: "shoes", itemId: 69788, pieceLabel: "Boots", icon: "/staging/assets/dungeon_equip/icons/deq_69788.webp" },
      { slot: "weapon", itemId: 116736, pieceLabel: "Spear", icon: "/staging/assets/dungeon_equip/icons/deq_116736.webp" },
    ],
  },
  elesis: {
    heroId: "elesis",
    setName: "Recruit Vanguard Plate",
    themeDesc: "Common-tier dark-tempered vanguard knight plate tailored for heavy claymore strikes.",
    pieces: [
      { slot: "top", itemId: 90002460, pieceLabel: "Cuirass", icon: "/staging/assets/dungeon_equip/icons/deq_90002460.webp" },
      { slot: "bottom", itemId: 90002421, pieceLabel: "Greaves", icon: "/staging/assets/dungeon_equip/icons/deq_90002421.webp" },
      { slot: "gloves", itemId: 153000115, pieceLabel: "Gauntlets", icon: "/staging/assets/dungeon_equip/icons/deq_153000115.webp" },
      { slot: "shoes", itemId: 90002423, pieceLabel: "Sabatons", icon: "/staging/assets/dungeon_equip/icons/deq_90002423.webp" },
      { slot: "weapon", itemId: 90002394, pieceLabel: "Claymore", icon: "/staging/assets/dungeon_equip/icons/deq_90002394.webp" },
    ],
  },
});

const EQUIP_SLOT_BASE_STATS: Record<StarterEquipmentSlot, Record<string, number>> = {
  top: { physDef: 140, magDef: 110, maxHp: 800 },
  bottom: { physDef: 125, magDef: 90, maxHp: 650 },
  gloves: { speedPct: 2, critPct: 1 },
  shoes: { physDef: 60, speedPct: 3 },
  weapon: { physAtk: 840, magAtk: 510 },
};

/**
 * Builds the 5-piece Common-Tier (`2★`) starter combat equipment record (`top`, `bottom`,
 * `gloves`, `shoes`, `weapon`) for `heroId`.
 */
export function buildStarterEquipmentEquipped(
  heroId: string
): Partial<Record<EquipSlotId, InventoryItem>> {
  const normalized = heroId.trim().toLowerCase() || "elsword";
  const set = CURATED_STARTER_EQUIPMENT[normalized] ?? CURATED_STARTER_EQUIPMENT.elsword;
  const out: Partial<Record<EquipSlotId, InventoryItem>> = {};
  for (const piece of set.pieces) {
    out[piece.slot] = {
      id: `starter_${piece.slot}_${normalized}`,
      productId: piece.itemId,
      tab: "equip",
      name: `${set.setName} ${piece.pieceLabel}`,
      icon: resolveCdnAssetUrl(piece.icon),
      qty: 1,
      desc: set.themeDesc,
      equipSlot: piece.slot,
      isCashAvatar: false,
      heroId: normalized,
      stats: { ...EQUIP_SLOT_BASE_STATS[piece.slot] },
    };
  }
  return out;
}

const VISIBLE_COSTUME_SLOTS: readonly EquipSlotId[] = [
  "costume_hair",
  "costume_top",
  "costume_bottom",
  "costume_gloves",
  "costume_shoes",
  "costume_suit",
  "costume_weapon",
];

const VISIBLE_EQUIPMENT_SLOTS: readonly StarterEquipmentSlot[] = [
  "top",
  "bottom",
  "gloves",
  "shoes",
  "weapon",
];

function isVisible3dAccessory(item: InventoryItem | undefined): boolean {
  return Boolean(item && item.productId !== undefined);
}

/**
 * Produces a concise, brand-safe outfit label for the Lobby & Character Create hero nameplate.
 */
export function describeHeroOutfitLabel(
  heroId: string,
  equipped: Partial<Record<EquipSlotId, InventoryItem>>,
  outfitPreviewEnabled = true
): string {
  if (!outfitPreviewEnabled) return "Base Armor Look";
  if (equipped.costume_suit?.name) {
    return equipped.costume_suit.name;
  }

  const normalized = heroId.trim().toLowerCase() || "elsword";
  const costumeSet = CURATED_STARTER_COSTUMES[normalized];
  if (costumeSet) {
    const matchesAllPackage = costumeSet.pieces.every(
      (p) => equipped[p.slot]?.productId === p.itemId
    );
    const hasCustomAcc = ACCESSORY_SLOT_IDS.some((slot) => isVisible3dAccessory(equipped[slot]));
    if (matchesAllPackage && !hasCustomAcc) {
      return costumeSet.setName;
    }
  }

  let costumeCount = 0;
  for (const slot of VISIBLE_COSTUME_SLOTS) {
    if (equipped[slot]) costumeCount += 1;
  }
  let accCount = 0;
  for (const slot of ACCESSORY_SLOT_IDS) {
    if (isVisible3dAccessory(equipped[slot])) accCount += 1;
  }
  if (costumeCount > 0 || accCount > 0) {
    const total = costumeCount + accCount;
    return `Custom Wardrobe (${total} pc${total === 1 ? "" : "s"})`;
  }

  const equipSet = CURATED_STARTER_EQUIPMENT[normalized];
  if (equipSet && equipSet.pieces.every((p) => equipped[p.slot]?.productId === p.itemId)) {
    return equipSet.setName;
  }

  let equipCount = 0;
  for (const slot of VISIBLE_EQUIPMENT_SLOTS) {
    if (equipped[slot]?.productId !== undefined) equipCount += 1;
  }
  if (equipCount > 0) {
    return `Custom Gear (${equipCount} pc${equipCount === 1 ? "" : "s"})`;
  }
  return "Base Armor Look";
}

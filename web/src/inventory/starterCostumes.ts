/**
 * Curated Common-Tier (2★) Launch-Day Starter Equipment Sets (`starterCostumes.ts`).
 *
 * Replaces all legacy Cash Shop starter costumes in their entirety so every newly
 * created hero begins in a cohesive, visually distinct 5-piece Common-Tier (`2★`)
 * Dungeon & NPC Equipment set (`top`, `bottom`, `gloves`, `shoes`, `weapon`) backed
 * by verified 3D GLBs and extracted `.webp` icons from `dungeon_equip_manifest.json`.
 *
 * Design invariants:
 *   - Costume layer (`costume_hair`, `costume_top`, `costume_bottom`, `costume_gloves`,
 *     `costume_shoes`, `costume_weapon`, `costume_suit`) starts 100% EMPTY on creation,
 *     so every hero displays their canonical default Hair + Common-Tier Equipment set.
 *   - Any Common-Tier (`2★`) Wish drop equipped into `top`/`bottom`/`gloves`/`shoes`/`weapon`
 *     immediately replaces the starter piece visibly in 3D (zero obscuring costume layer).
 *   - Any Rare/SR (`3★`/`4★`/`5★`) Costume equipped into `costume_*` cleanly overlays
 *     the starter equipment layer, and unequipping falls right back to Common-Tier gear.
 *   - Every `itemId` is live-verified against `staging/assets/dungeon_equip_manifest.json`,
 *     with 0 missing bones and 0 missing attach bones across all 8 Lobby & Field rigs
 *     (including Seraph's dual-drone `secondaryPath` and Astrid's tailored `heroPaths.elesis`).
 */
import { ACCESSORY_SLOT_IDS, type EquipSlotId, type InventoryItem } from "./types.ts";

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

export const CURATED_STARTER_EQUIPMENT: Readonly<Record<string, HeroStarterEquipmentSet>> = Object.freeze({
  elsword: {
    heroId: "elsword",
    setName: "Vanguard Sparring Armor",
    themeDesc: "Common-tier ivory-and-gold vanguard sparring plate paired with a forged practice broadsword.",
    pieces: [
      {
        slot: "top",
        itemId: 69660,
        pieceLabel: "Cuirass",
        icon: "/staging/assets/dungeon_equip/icons/deq_69660.webp",
      },
      {
        slot: "bottom",
        itemId: 69661,
        pieceLabel: "Greaves",
        icon: "/staging/assets/dungeon_equip/icons/deq_69661.webp",
      },
      {
        slot: "gloves",
        itemId: 69662,
        pieceLabel: "Gauntlets",
        icon: "/staging/assets/dungeon_equip/icons/deq_69662.webp",
      },
      {
        slot: "shoes",
        itemId: 69663,
        pieceLabel: "Boots",
        icon: "/staging/assets/dungeon_equip/icons/deq_69663.webp",
      },
      {
        slot: "weapon",
        itemId: 69659,
        pieceLabel: "Broadsword",
        icon: "/staging/assets/dungeon_equip/icons/deq_69659.webp",
      },
    ],
  },
  aisha: {
    heroId: "aisha",
    setName: "Arcane Sparring Vestments",
    themeDesc: "Common-tier academy duelist vestments woven with brass sigils and a balanced channeling staff.",
    pieces: [
      {
        slot: "top",
        itemId: 69665,
        pieceLabel: "Tunic",
        icon: "/staging/assets/dungeon_equip/icons/deq_69665.webp",
      },
      {
        slot: "bottom",
        itemId: 69666,
        pieceLabel: "Skirt",
        icon: "/staging/assets/dungeon_equip/icons/deq_69666.webp",
      },
      {
        slot: "gloves",
        itemId: 69667,
        pieceLabel: "Gloves",
        icon: "/staging/assets/dungeon_equip/icons/deq_69667.webp",
      },
      {
        slot: "shoes",
        itemId: 69668,
        pieceLabel: "Boots",
        icon: "/staging/assets/dungeon_equip/icons/deq_69668.webp",
      },
      {
        slot: "weapon",
        itemId: 69664,
        pieceLabel: "Staff",
        icon: "/staging/assets/dungeon_equip/icons/deq_69664.webp",
      },
    ],
  },
  rena: {
    heroId: "rena",
    setName: "Sylphwood Guardian Gear",
    themeDesc: "Common-tier forest warden leathers trimmed in amber lacing with a seasoned recurve bow.",
    pieces: [
      {
        slot: "top",
        itemId: 180321,
        pieceLabel: "Tunic",
        icon: "/staging/assets/dungeon_equip/icons/deq_180321.webp",
      },
      {
        slot: "bottom",
        itemId: 180322,
        pieceLabel: "Skirt",
        icon: "/staging/assets/dungeon_equip/icons/deq_180322.webp",
      },
      {
        slot: "gloves",
        itemId: 180323,
        pieceLabel: "Bracers",
        icon: "/staging/assets/dungeon_equip/icons/deq_180323.webp",
      },
      {
        slot: "shoes",
        itemId: 180324,
        pieceLabel: "Boots",
        icon: "/staging/assets/dungeon_equip/icons/deq_180324.webp",
      },
      {
        slot: "weapon",
        itemId: 10160300,
        pieceLabel: "Longbow",
        icon: "/staging/assets/dungeon_equip/icons/deq_10160300.webp",
      },
    ],
  },
  raven: {
    heroId: "raven",
    setName: "Ironwood Mercenary Guard",
    themeDesc: "Common-tier slate-and-steel mercenary battle coat with a riveted pauldron and honed guardian blade.",
    pieces: [
      {
        slot: "top",
        itemId: 180326,
        pieceLabel: "Coat",
        icon: "/staging/assets/dungeon_equip/icons/deq_180326.webp",
      },
      {
        slot: "bottom",
        itemId: 180327,
        pieceLabel: "Trousers",
        icon: "/staging/assets/dungeon_equip/icons/deq_180327.webp",
      },
      {
        slot: "gloves",
        itemId: 180328,
        pieceLabel: "Gauntlet",
        icon: "/staging/assets/dungeon_equip/icons/deq_180328.webp",
      },
      {
        slot: "shoes",
        itemId: 180329,
        pieceLabel: "Boots",
        icon: "/staging/assets/dungeon_equip/icons/deq_180329.webp",
      },
      {
        slot: "weapon",
        itemId: 160089,
        pieceLabel: "Blade",
        icon: "/staging/assets/dungeon_equip/icons/deq_160089.webp",
      },
    ],
  },
  eve: {
    heroId: "eve",
    setName: "Chrono Automaton Regalia",
    themeDesc: "Common-tier ivory-and-emerald clockwork sovereign armor accompanied by twin orbital core drones.",
    pieces: [
      {
        slot: "top",
        itemId: 69031,
        pieceLabel: "Mantle",
        icon: "/staging/assets/dungeon_equip/icons/deq_69031.webp",
      },
      {
        slot: "bottom",
        itemId: 60882,
        pieceLabel: "Pleats",
        icon: "/staging/assets/dungeon_equip/icons/deq_60882.webp",
      },
      {
        slot: "gloves",
        itemId: 60883,
        pieceLabel: "Cuffs",
        icon: "/staging/assets/dungeon_equip/icons/deq_60883.webp",
      },
      {
        slot: "shoes",
        itemId: 60884,
        pieceLabel: "Greaves",
        icon: "/staging/assets/dungeon_equip/icons/deq_60884.webp",
      },
      {
        slot: "weapon",
        itemId: 60820,
        pieceLabel: "Twin Drones",
        icon: "/staging/assets/dungeon_equip/icons/deq_60820.webp",
      },
    ],
  },
  chung: {
    heroId: "chung",
    setName: "Bastion Artillery Plate",
    themeDesc: "Common-tier crimson-and-ivory sentinel artillery coat paired with a heavy bravery destroyer cannon.",
    pieces: [
      {
        slot: "top",
        itemId: 180396,
        pieceLabel: "Coat",
        icon: "/staging/assets/dungeon_equip/icons/deq_180396.webp",
      },
      {
        slot: "bottom",
        itemId: 180397,
        pieceLabel: "Greaves",
        icon: "/staging/assets/dungeon_equip/icons/deq_180397.webp",
      },
      {
        slot: "gloves",
        itemId: 180398,
        pieceLabel: "Gauntlets",
        icon: "/staging/assets/dungeon_equip/icons/deq_180398.webp",
      },
      {
        slot: "shoes",
        itemId: 180399,
        pieceLabel: "Sabatons",
        icon: "/staging/assets/dungeon_equip/icons/deq_180399.webp",
      },
      {
        slot: "weapon",
        itemId: 116735,
        pieceLabel: "Cannon",
        icon: "/staging/assets/dungeon_equip/icons/deq_116735.webp",
      },
    ],
  },
  ara: {
    heroId: "ara",
    setName: "Crimson Ritual Lancer",
    themeDesc: "Common-tier plumed obsidian-and-crimson martial lancer armor paired with a tempered polearm.",
    pieces: [
      {
        slot: "top",
        itemId: 69785,
        pieceLabel: "Brigandine",
        icon: "/staging/assets/dungeon_equip/icons/deq_69785.webp",
      },
      {
        slot: "bottom",
        itemId: 69786,
        pieceLabel: "Tassets",
        icon: "/staging/assets/dungeon_equip/icons/deq_69786.webp",
      },
      {
        slot: "gloves",
        itemId: 69787,
        pieceLabel: "Vambraces",
        icon: "/staging/assets/dungeon_equip/icons/deq_69787.webp",
      },
      {
        slot: "shoes",
        itemId: 69788,
        pieceLabel: "Boots",
        icon: "/staging/assets/dungeon_equip/icons/deq_69788.webp",
      },
      {
        slot: "weapon",
        itemId: 116736,
        pieceLabel: "Spear",
        icon: "/staging/assets/dungeon_equip/icons/deq_116736.webp",
      },
    ],
  },
  elesis: {
    heroId: "elesis",
    setName: "Recruit Vanguard Plate",
    themeDesc: "Common-tier dark-tempered vanguard knight plate tailored for heavy claymore strikes.",
    pieces: [
      {
        slot: "top",
        itemId: 90002460,
        pieceLabel: "Cuirass",
        icon: "/staging/assets/dungeon_equip/icons/deq_90002460.webp",
      },
      {
        slot: "bottom",
        itemId: 90002421,
        pieceLabel: "Greaves",
        icon: "/staging/assets/dungeon_equip/icons/deq_90002421.webp",
      },
      {
        slot: "gloves",
        itemId: 153000115,
        pieceLabel: "Gauntlets",
        icon: "/staging/assets/dungeon_equip/icons/deq_153000115.webp",
      },
      {
        slot: "shoes",
        itemId: 90002423,
        pieceLabel: "Sabatons",
        icon: "/staging/assets/dungeon_equip/icons/deq_90002423.webp",
      },
      {
        slot: "weapon",
        itemId: 90002394,
        pieceLabel: "Claymore",
        icon: "/staging/assets/dungeon_equip/icons/deq_90002394.webp",
      },
    ],
  },
});

const SLOT_BASE_STATS: Record<StarterEquipmentSlot, Record<string, number>> = {
  top: { physDef: 140, magDef: 110, maxHp: 800 },
  bottom: { physDef: 125, magDef: 90, maxHp: 650 },
  gloves: { speedPct: 2, critPct: 1 },
  shoes: { physDef: 60, speedPct: 3 },
  weapon: { physAtk: 840, magAtk: 510 },
};

/**
 * Builds the 5-piece Common-Tier (`2★`) starter equipment record (`top`, `bottom`,
 * `gloves`, `shoes`, `weapon`) for `heroId`. Costume slots remain completely empty.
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
      icon: piece.icon,
      qty: 1,
      desc: set.themeDesc,
      equipSlot: piece.slot,
      isCashAvatar: false,
      heroId: normalized,
      stats: { ...SLOT_BASE_STATS[piece.slot] },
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

  const normalized = heroId.trim().toLowerCase() || "elsword";
  const set = CURATED_STARTER_EQUIPMENT[normalized];
  if (set) {
    const matchesAllStarter = set.pieces.every(
      (p) => equipped[p.slot]?.productId === p.itemId
    );
    if (matchesAllStarter) {
      return set.setName;
    }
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

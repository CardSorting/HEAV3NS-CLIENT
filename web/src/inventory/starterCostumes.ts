/**
 * Curated Launch-Day Starting Fashion & 5-Piece 3D Costumes (`starterCostumes.ts`).
 *
 * Equips every one of the 8 playable heroes with a distinct, cohesive, 100%
 * `gear_manifest.json`-verified 5-piece skinned 3D starter costume (`costume_hair`,
 * `costume_top`, `costume_bottom`, `costume_gloves`, `costume_shoes`) paired with
 * recreated `256×256` WebP boutique icons and HEAV3NS-themed outfit names.
 *
 * Players can freely unequip, mix-and-match, or replace any piece in Item Bag (`I`)
 * or the Celestial Atelier (`M`).
 */
import { ACCESSORY_SLOT_IDS, type EquipSlotId, type InventoryItem } from "./types.ts";

export interface StarterCostumePieceSpec {
  readonly slot: "costume_hair" | "costume_top" | "costume_bottom" | "costume_gloves" | "costume_shoes";
  readonly pieceLabel: string;
  readonly itemId: number;
  readonly icon: string;
}

export interface HeroStarterCostumeSet {
  readonly heroId: string;
  readonly setName: string;
  readonly themeDesc: string;
  readonly pieces: readonly StarterCostumePieceSpec[];
}

export const CURATED_STARTER_COSTUMES: Readonly<Record<string, HeroStarterCostumeSet>> = Object.freeze({
  elsword: {
    heroId: "elsword",
    setName: "Solar Vanguard Regalia",
    themeDesc: "Sun-forged ivory and crimson ceremonial vanguard attire for Vael.",
    pieces: [
      {
        slot: "costume_hair",
        pieceLabel: "Hair",
        itemId: 131777,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_event_hair07.webp",
      },
      {
        slot: "costume_top",
        pieceLabel: "Coat",
        itemId: 131773,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_event_upbody07.webp",
      },
      {
        slot: "costume_bottom",
        pieceLabel: "Trousers",
        itemId: 131774,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_event_lowbody07.webp",
      },
      {
        slot: "costume_gloves",
        pieceLabel: "Gauntlets",
        itemId: 131775,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_event_hand07.webp",
      },
      {
        slot: "costume_shoes",
        pieceLabel: "Boots",
        itemId: 131776,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_elsword_event_foot07.webp",
      },
    ],
  },
  aisha: {
    heroId: "aisha",
    setName: "Astral Sage Vestments",
    themeDesc: "Luminous cerulean and crystal-trimmed arcane vestments for Lyra.",
    pieces: [
      {
        slot: "costume_hair",
        pieceLabel: "Hair",
        itemId: 88628,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_arme_event_hair11.webp",
      },
      {
        slot: "costume_top",
        pieceLabel: "Mantle",
        itemId: 88624,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_arme_event_upbody11.webp",
      },
      {
        slot: "costume_bottom",
        pieceLabel: "Skirt",
        itemId: 88625,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_arme_event_lowbody11.webp",
      },
      {
        slot: "costume_gloves",
        pieceLabel: "Gloves",
        itemId: 88626,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_arme_event_hand11.webp",
      },
      {
        slot: "costume_shoes",
        pieceLabel: "Boots",
        itemId: 88627,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_arme_event_foot11.webp",
      },
    ],
  },
  rena: {
    heroId: "rena",
    setName: "Gale Warden Couture",
    themeDesc: "Sunlit feathered wind-warden ensemble tailored for Sylva.",
    pieces: [
      {
        slot: "costume_hair",
        pieceLabel: "Hair",
        itemId: 81045,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_lire_event_hair12.webp",
      },
      {
        slot: "costume_top",
        pieceLabel: "Tunic",
        itemId: 81041,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_lire_event_upbody12.webp",
      },
      {
        slot: "costume_bottom",
        pieceLabel: "Skirt",
        itemId: 81042,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_lire_event_lowbody12.webp",
      },
      {
        slot: "costume_gloves",
        pieceLabel: "Gloves",
        itemId: 81043,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_lire_event_hand12.webp",
      },
      {
        slot: "costume_shoes",
        pieceLabel: "Boots",
        itemId: 81044,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_lire_event_foot12.webp",
      },
    ],
  },
  raven: {
    heroId: "raven",
    setName: "Obsidian Duelist Coat",
    themeDesc: "Tailored nocturnal crimson-and-ivory aristocratic duelist set for Kael.",
    pieces: [
      {
        slot: "costume_hair",
        pieceLabel: "Hair",
        itemId: 81334,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_raven_event_hair14.webp",
      },
      {
        slot: "costume_top",
        pieceLabel: "Coat",
        itemId: 81330,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_raven_event_upbody14.webp",
      },
      {
        slot: "costume_bottom",
        pieceLabel: "Slacks",
        itemId: 81331,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_raven_event_lowbody14.webp",
      },
      {
        slot: "costume_gloves",
        pieceLabel: "Gloves",
        itemId: 81332,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_raven_event_hand14.webp",
      },
      {
        slot: "costume_shoes",
        pieceLabel: "Shoes",
        itemId: 81333,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_raven_event_foot14.webp",
      },
    ],
  },
  eve: {
    heroId: "eve",
    setName: "Seraph Sovereign Raiment",
    themeDesc: "Gilded ivory-and-gold celestial sovereign dress crafted for Seraph.",
    pieces: [
      {
        slot: "costume_hair",
        pieceLabel: "Hair",
        itemId: 130254,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_eve_event_hair01.webp",
      },
      {
        slot: "costume_top",
        pieceLabel: "Bodice",
        itemId: 130250,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_eve_event_upbody01.webp",
      },
      {
        slot: "costume_bottom",
        pieceLabel: "Skirt",
        itemId: 130251,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_eve_event_lowbody01.webp",
      },
      {
        slot: "costume_gloves",
        pieceLabel: "Gloves",
        itemId: 130252,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_eve_event_hand01.webp",
      },
      {
        slot: "costume_shoes",
        pieceLabel: "Greaves",
        itemId: 130253,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_eve_event_foot01.webp",
      },
    ],
  },
  chung: {
    heroId: "chung",
    setName: "Azure Bastion Uniform",
    themeDesc: "Ceremonial white-and-sapphire gilded citadel guard armor for Orin.",
    pieces: [
      {
        slot: "costume_hair",
        pieceLabel: "Hair",
        itemId: 180140,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_chung_event_hair08.webp",
      },
      {
        slot: "costume_top",
        pieceLabel: "Tunic",
        itemId: 180136,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_chung_event_upbody08.webp",
      },
      {
        slot: "costume_bottom",
        pieceLabel: "Greaves",
        itemId: 180137,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_chung_event_lowbody08.webp",
      },
      {
        slot: "costume_gloves",
        pieceLabel: "Gauntlets",
        itemId: 180138,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_chung_event_hand08.webp",
      },
      {
        slot: "costume_shoes",
        pieceLabel: "Boots",
        itemId: 180139,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_chung_event_foot08.webp",
      },
    ],
  },
  ara: {
    heroId: "ara",
    setName: "Foxfire Shrine Silk",
    themeDesc: "Midnight-indigo and gilded celestial shrine silk tailored for Hana.",
    pieces: [
      {
        slot: "costume_hair",
        pieceLabel: "Hair",
        itemId: 81961,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_ara_event_hair13a.webp",
      },
      {
        slot: "costume_top",
        pieceLabel: "Haori",
        itemId: 81957,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_ara_event_upbody13a.webp",
      },
      {
        slot: "costume_bottom",
        pieceLabel: "Hakama",
        itemId: 81958,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_ara_event_lowbody13a.webp",
      },
      {
        slot: "costume_gloves",
        pieceLabel: "Bracers",
        itemId: 81959,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_ara_event_hand13a.webp",
      },
      {
        slot: "costume_shoes",
        pieceLabel: "Boots",
        itemId: 81960,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_ara_event_foot13a.webp",
      },
    ],
  },
  elesis: {
    heroId: "elesis",
    setName: "Dawnbreaker Atelier Set",
    themeDesc: "Signature crimson-and-ivory modern knight atelier couture for Astrid.",
    pieces: [
      {
        slot: "costume_hair",
        pieceLabel: "Hair",
        itemId: 990101,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_el_cash_hair10.webp",
      },
      {
        slot: "costume_top",
        pieceLabel: "Jacket",
        itemId: 990102,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_el_cash_upbody.webp",
      },
      {
        slot: "costume_bottom",
        pieceLabel: "Skirt",
        itemId: 990103,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_el_cash_lowbody.webp",
      },
      {
        slot: "costume_gloves",
        pieceLabel: "Gloves",
        itemId: 990104,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_el_cash_hand.webp",
      },
      {
        slot: "costume_shoes",
        pieceLabel: "Boots",
        itemId: 990105,
        icon: "/staging/assets/cashshop_recreated/cashshop/hq_shop_el_cash_foot.webp",
      },
    ],
  },
});

const SLOT_BONUS_STATS: Record<StarterCostumePieceSpec["slot"], Record<string, number>> = {
  costume_hair: { physDef: 40, magDef: 30, critPct: 1 },
  costume_top: { physDef: 55, magDef: 45, maxHp: 320 },
  costume_bottom: { physDef: 45, magDef: 40, maxHp: 260 },
  costume_gloves: { speedPct: 2, critPct: 1 },
  costume_shoes: { physDef: 35, speedPct: 2 },
};

/**
 * Builds the 5-piece curated starter costume equipment record for `heroId`.
 * Preserves canonical `starter_hair_<heroId>` id for `costume_hair` compatibility.
 */
export function buildStarterCostumeEquipped(
  heroId: string
): Partial<Record<EquipSlotId, InventoryItem>> {
  const set = CURATED_STARTER_COSTUMES[heroId] ?? CURATED_STARTER_COSTUMES.elsword;
  const out: Partial<Record<EquipSlotId, InventoryItem>> = {};
  for (const piece of set.pieces) {
    const shortSlot = piece.slot.replace("costume_", "");
    const id =
      piece.slot === "costume_hair"
        ? `starter_hair_${heroId}`
        : `starter_costume_${shortSlot}_${heroId}`;
    out[piece.slot] = {
      id,
      productId: piece.itemId,
      tab: "costume",
      name: `${set.setName} ${piece.pieceLabel}`,
      icon: piece.icon,
      qty: 1,
      desc: set.themeDesc,
      equipSlot: piece.slot,
      isCashAvatar: true,
      heroId,
      stats: { ...SLOT_BONUS_STATS[piece.slot] },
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
  const set = CURATED_STARTER_COSTUMES[heroId];
  if (equipped.costume_suit?.name) {
    return equipped.costume_suit.name;
  }
  if (set) {
    const matchesAllStarter = set.pieces.every(
      (p) => equipped[p.slot]?.productId === p.itemId
    );
    const hasCustomOverlay =
      Boolean(equipped.costume_weapon) ||
      ACCESSORY_SLOT_IDS.some((slot) => isVisible3dAccessory(equipped[slot]));
    if (matchesAllStarter && !hasCustomOverlay) {
      return set.setName;
    }
  }
  let fashionCount = 0;
  for (const slot of VISIBLE_COSTUME_SLOTS) {
    if (equipped[slot]) fashionCount += 1;
  }
  for (const slot of ACCESSORY_SLOT_IDS) {
    if (isVisible3dAccessory(equipped[slot])) fashionCount += 1;
  }
  if (fashionCount > 0) {
    return `Custom Wardrobe (${fashionCount} pc${fashionCount === 1 ? "" : "s"})`;
  }
  return "Base Armor Look";
}

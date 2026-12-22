/**
 * Canonical domain types for HEAV3NS-CLIENT's Modular Inventory & Equipment System.
 * Preserves authentic Elsword multi-layer Paperdoll separation:
 *   - Equipment Layer (`layer: "equip"`): Combat Weapon/Armor + 8-Slot Accessories + Pet/Mount
 *   - Costume Layer (`layer: "costume"`): Cash Shop Avatar Weapon/Hair/Top/Bottom/Gloves/Shoes/Suit
 *
 * Authentic 8-Slot Zero-Collision Accessory Architecture (1:1 KOG `EP_AC_*` parity):
 *   - `head_acc`   (`EP_AC_FACE1` — Face Top: Crowns, Ears, Halos, Horns, Headbands)
 *   - `face_mid`   (`EP_AC_FACE2` — Face Mid: Glasses, Masks, Eyepatches, Visors)
 *   - `face_bot`   (`EP_AC_FACE3` — Face Bot: Blush, Mouth, Scarves, Veils)
 *   - `back_acc`   (`EP_AC_BODY`  — Top / Wings: Wings, Cloaks, Backpacks, Support Units)
 *   - `bottom_acc` (`EP_AC_LEG`   — Bottom / Tail: Tails, Waist Ribbons, Leg & Foot Auras)
 *   - `arm_acc`    (`EP_AC_ARM`   — Arm Acc: Bracers, Shields, Gauntlet Ornaments)
 *   - `weapon_acc` (`EP_AC_WEAPON`— Support / Wep: Weapon Ornaments, Orbiting Spheres)
 *   - `ring`       (`EP_AC_RING` / `EP_AC_NECKLESS` — Rings & Necklaces)
 */

export type EquipLayer = "equip" | "costume";

/** Paperdoll UI tab selector separating Combat Gear, Avatar Costumes, and the 8-Slot Accessory Matrix. */
export type PaperdollLayer = "equip" | "costume" | "accessory";

export type EquipSlotId =
  // Equipment Layer — Combat Gear
  | "weapon"
  | "top"
  | "bottom"
  | "gloves"
  | "shoes"
  // Equipment Layer — Authentic 8-Slot Zero-Collision Accessories
  | "head_acc"
  | "face_mid"
  | "face_bot"
  | "back_acc"
  | "bottom_acc"
  | "arm_acc"
  | "weapon_acc"
  | "ring"
  // Companion
  | "companion"
  // Costume / Avatar Layer (Strictly Separate from Combat Equipment!)
  | "costume_weapon"
  | "costume_hair"
  | "costume_top"
  | "costume_bottom"
  | "costume_gloves"
  | "costume_shoes"
  | "costume_suit";

export type AccessorySlotId =
  | "head_acc"
  | "face_mid"
  | "face_bot"
  | "back_acc"
  | "bottom_acc"
  | "arm_acc"
  | "weapon_acc"
  | "ring";

export const ACCESSORY_SLOT_IDS: readonly AccessorySlotId[] = [
  "head_acc",
  "face_mid",
  "face_bot",
  "back_acc",
  "bottom_acc",
  "arm_acc",
  "weapon_acc",
  "ring",
] as const;

const ACCESSORY_SLOT_SET = new Set<string>(ACCESSORY_SLOT_IDS);

export function isAccessorySlot(slot?: string): slot is AccessorySlotId {
  return Boolean(slot && ACCESSORY_SLOT_SET.has(slot));
}

export type InventoryTab =
  | "all"
  | "equip"
  | "costume"
  | "accessory"
  | "consume"
  | "special"
  | "material"
  | "quest";

export interface ItemStats {
  physAtk?: number;
  magAtk?: number;
  physDef?: number;
  magDef?: number;
  maxHp?: number;
  critPct?: number;
  speedPct?: number;
}

export interface InventoryItem {
  id: string;
  productId?: number;
  tab: Exclude<InventoryTab, "all" | "accessory">;
  name: string;
  icon: string;
  qty: number;
  desc: string;
  equipSlot?: EquipSlotId;
  isCashAvatar?: boolean;
  heroId?: string;
  unitType?: string;
  stats?: ItemStats;
  quickSlot?: number; // 1..6
  hpRestore?: number;
  mpRestore?: number;
  fullRecovery?: boolean;
  cdSecs?: number;
}

export interface ComputedCharacterStats {
  maxHp: number;
  physAtk: number;
  magAtk: number;
  physDef: number;
  magDef: number;
  critPct: number;
  speedPct: number;
  equippedCount: number;
  equipLayerCount: number;
  costumeLayerCount: number;
  accessoryLayerCount: number;
}

export type AccessoryZone = "head" | "body" | "combat";

export interface EquipSlotMeta {
  id: EquipSlotId;
  label: string;
  shortLabel: string;
  layer: EquipLayer;
  group: "gear" | "accessory" | "companion" | "costume";
  accessoryZone?: AccessoryZone;
  emptyIcon: string;
}

export const EQUIP_SLOT_DEFS: readonly EquipSlotMeta[] = [
  // Equipment Layer — Combat Gear
  { id: "weapon", label: "Weapon", shortLabel: "Weapon", layer: "equip", group: "gear", emptyIcon: "⚔" },
  { id: "top", label: "Top", shortLabel: "Top", layer: "equip", group: "gear", emptyIcon: "👕" },
  { id: "bottom", label: "Bottom", shortLabel: "Bottom", layer: "equip", group: "gear", emptyIcon: "👖" },
  { id: "gloves", label: "Gloves", shortLabel: "Gloves", layer: "equip", group: "gear", emptyIcon: "🧤" },
  { id: "shoes", label: "Shoes", shortLabel: "Shoes", layer: "equip", group: "gear", emptyIcon: "👢" },
  // Equipment Layer — Authentic 8-Slot Zero-Collision Accessories
  { id: "head_acc", label: "Face Top", shortLabel: "Top", layer: "equip", group: "accessory", accessoryZone: "head", emptyIcon: "👑" },
  { id: "face_mid", label: "Face Mid", shortLabel: "Mid", layer: "equip", group: "accessory", accessoryZone: "head", emptyIcon: "🕶️" },
  { id: "face_bot", label: "Face Bot", shortLabel: "Bot", layer: "equip", group: "accessory", accessoryZone: "head", emptyIcon: "🎀" },
  { id: "back_acc", label: "Top / Wings", shortLabel: "Wings", layer: "equip", group: "accessory", accessoryZone: "body", emptyIcon: "🦋" },
  { id: "bottom_acc", label: "Bottom / Tail", shortLabel: "Tail", layer: "equip", group: "accessory", accessoryZone: "body", emptyIcon: "🦊" },
  { id: "arm_acc", label: "Arm Acc", shortLabel: "Arm", layer: "equip", group: "accessory", accessoryZone: "combat", emptyIcon: "🛡️" },
  { id: "weapon_acc", label: "Support / Wep", shortLabel: "Supp", layer: "equip", group: "accessory", accessoryZone: "combat", emptyIcon: "🔮" },
  { id: "ring", label: "Ring/Neck", shortLabel: "Ring", layer: "equip", group: "accessory", accessoryZone: "combat", emptyIcon: "💍" },
  // Companion
  { id: "companion", label: "Pet/Mount", shortLabel: "Pet", layer: "equip", group: "companion", emptyIcon: "🐾" },
  // Costume / Avatar Layer — Strictly Separate from Combat Gear
  { id: "costume_weapon", label: "Costume Weapon", shortLabel: "Weapon", layer: "costume", group: "costume", emptyIcon: "✨" },
  { id: "costume_hair", label: "Costume Hair", shortLabel: "Hair", layer: "costume", group: "costume", emptyIcon: "💈" },
  { id: "costume_top", label: "Costume Top", shortLabel: "Top", layer: "costume", group: "costume", emptyIcon: "🧥" },
  { id: "costume_bottom", label: "Costume Bottom", shortLabel: "Bottom", layer: "costume", group: "costume", emptyIcon: "👖" },
  { id: "costume_gloves", label: "Costume Gloves", shortLabel: "Gloves", layer: "costume", group: "costume", emptyIcon: "🧤" },
  { id: "costume_shoes", label: "Costume Shoes", shortLabel: "Shoes", layer: "costume", group: "costume", emptyIcon: "👢" },
  { id: "costume_suit", label: "One-Piece Suit", shortLabel: "Suit", layer: "costume", group: "costume", emptyIcon: "🎭" },
];

export const ACCESSORY_SLOT_DEFS: readonly EquipSlotMeta[] = EQUIP_SLOT_DEFS.filter(
  (d) => d.group === "accessory"
);

export function getSlotLayer(slot: EquipSlotId): EquipLayer {
  return slot.startsWith("costume_") ? "costume" : "equip";
}

export function getSlotPaperdollLayer(slot: EquipSlotId): PaperdollLayer {
  if (slot.startsWith("costume_")) return "costume";
  if (isAccessorySlot(slot)) return "accessory";
  return "equip";
}

export interface EquipMutationResult {
  ok: boolean;
  reason?: string;
  slot?: EquipSlotId;
  layer?: EquipLayer;
  equippedItem?: InventoryItem;
  swappedOutItem?: InventoryItem | null;
  unequippedItem?: InventoryItem;
  /** Costume slot items automatically returned to Bag so newly equipped combat armor/weapon renders visibly. */
  uncoveredCostumeNames?: string[];
  stats?: ComputedCharacterStats;
}

export interface ConsumeMutationResult {
  ok: boolean;
  reason?: string;
  item?: InventoryItem;
  hpRestored?: number;
  mpRestored?: number;
  fullRecovery?: boolean;
}

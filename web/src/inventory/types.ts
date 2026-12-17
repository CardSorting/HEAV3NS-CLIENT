/**
 * Canonical domain types for HEAV3NS-CLIENT's Modular Inventory & Equipment System.
 * Preserves authentic Elsword dual-layer Paperdoll separation:
 *   - Equipment Layer (`layer: "equip"`): Combat Weapon/Armor + Accessories + Pet/Mount
 *   - Costume Layer (`layer: "costume"`): Cash Shop Avatar Weapon/Hair/Top/Bottom/Gloves/Shoes/Suit
 */

export type EquipLayer = "equip" | "costume";

export type EquipSlotId =
  // Equipment Layer (Combat Gear + Accessories + Companion)
  | "weapon"
  | "top"
  | "bottom"
  | "gloves"
  | "shoes"
  | "head_acc"
  | "back_acc"
  | "arm_acc"
  | "ring"
  | "companion"
  // Costume / Avatar Layer (Separate from Combat Equipment!)
  | "costume_weapon"
  | "costume_hair"
  | "costume_top"
  | "costume_bottom"
  | "costume_gloves"
  | "costume_shoes"
  | "costume_suit";

export type InventoryTab =
  | "all"
  | "equip"
  | "costume"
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
  tab: Exclude<InventoryTab, "all">;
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
}

export interface EquipSlotMeta {
  id: EquipSlotId;
  label: string;
  layer: EquipLayer;
  group: "gear" | "accessory" | "companion" | "costume";
  emptyIcon: string;
}

export const EQUIP_SLOT_DEFS: readonly EquipSlotMeta[] = [
  // Equipment Layer — Combat Gear
  { id: "weapon", label: "Weapon", layer: "equip", group: "gear", emptyIcon: "⚔" },
  { id: "top", label: "Top", layer: "equip", group: "gear", emptyIcon: "👕" },
  { id: "bottom", label: "Bottom", layer: "equip", group: "gear", emptyIcon: "👖" },
  { id: "gloves", label: "Gloves", layer: "equip", group: "gear", emptyIcon: "🧤" },
  { id: "shoes", label: "Shoes", layer: "equip", group: "gear", emptyIcon: "👢" },
  // Equipment Layer — Accessories & Companion
  { id: "head_acc", label: "Head/Face", layer: "equip", group: "accessory", emptyIcon: "👑" },
  { id: "back_acc", label: "Back/Supp", layer: "equip", group: "accessory", emptyIcon: "★" },
  { id: "arm_acc", label: "Arm Acc", layer: "equip", group: "accessory", emptyIcon: "🛡" },
  { id: "ring", label: "Ring/Neck", layer: "equip", group: "accessory", emptyIcon: "💍" },
  { id: "companion", label: "Pet/Mount", layer: "equip", group: "companion", emptyIcon: "🐾" },
  // Costume / Avatar Layer — Strictly Separate from Combat Gear
  { id: "costume_weapon", label: "Costume Weapon", layer: "costume", group: "costume", emptyIcon: "✨" },
  { id: "costume_hair", label: "Costume Hair", layer: "costume", group: "costume", emptyIcon: "💈" },
  { id: "costume_top", label: "Costume Top", layer: "costume", group: "costume", emptyIcon: "🧥" },
  { id: "costume_bottom", label: "Costume Bottom", layer: "costume", group: "costume", emptyIcon: "👖" },
  { id: "costume_gloves", label: "Costume Gloves", layer: "costume", group: "costume", emptyIcon: "🧤" },
  { id: "costume_shoes", label: "Costume Shoes", layer: "costume", group: "costume", emptyIcon: "👢" },
  { id: "costume_suit", label: "One-Piece Suit", layer: "costume", group: "costume", emptyIcon: "🎭" },
];

export function getSlotLayer(slot: EquipSlotId): EquipLayer {
  return slot.startsWith("costume_") ? "costume" : "equip";
}

export interface EquipMutationResult {
  ok: boolean;
  reason?: string;
  slot?: EquipSlotId;
  layer?: EquipLayer;
  equippedItem?: InventoryItem;
  swappedOutItem?: InventoryItem | null;
  unequippedItem?: InventoryItem;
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

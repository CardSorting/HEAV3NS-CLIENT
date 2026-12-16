/**
 * Canonical domain types for HEAV3NS-CLIENT's Modular Inventory & Equipment System.
 * Supports authentic Elsword Gear, Cash Shop Costumes/Accessories, Companions (Pets/Mounts),
 * QuickSlots (1..6), live stat aggregation, and atomic bidirectional equip/unequip swaps.
 */

export type EquipSlotId =
  | "weapon"
  | "hair"
  | "top"
  | "bottom"
  | "gloves"
  | "shoes"
  | "suit"
  | "head_acc"
  | "back_acc"
  | "arm_acc"
  | "ring"
  | "companion";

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
}

export interface EquipSlotMeta {
  id: EquipSlotId;
  label: string;
  group: "gear" | "accessory" | "companion";
  emptyIcon: string;
}

export const EQUIP_SLOT_DEFS: readonly EquipSlotMeta[] = [
  { id: "weapon", label: "Weapon", group: "gear", emptyIcon: "⚔" },
  { id: "hair", label: "Hair", group: "gear", emptyIcon: "💈" },
  { id: "top", label: "Top", group: "gear", emptyIcon: "👕" },
  { id: "bottom", label: "Bottom", group: "gear", emptyIcon: "👖" },
  { id: "gloves", label: "Gloves", group: "gear", emptyIcon: "🧤" },
  { id: "shoes", label: "Shoes", group: "gear", emptyIcon: "👢" },
  { id: "suit", label: "Suit", group: "gear", emptyIcon: "🧥" },
  { id: "head_acc", label: "Head/Face", group: "accessory", emptyIcon: "👑" },
  { id: "back_acc", label: "Back/Supp", group: "accessory", emptyIcon: "★" },
  { id: "arm_acc", label: "Arm Acc", group: "accessory", emptyIcon: "🛡" },
  { id: "ring", label: "Ring/Neck", group: "accessory", emptyIcon: "💍" },
  { id: "companion", label: "Pet/Mount", group: "companion", emptyIcon: "🐾" },
];

export interface EquipMutationResult {
  ok: boolean;
  reason?: string;
  slot?: EquipSlotId;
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

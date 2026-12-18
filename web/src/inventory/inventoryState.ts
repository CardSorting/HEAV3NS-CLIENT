/**
 * Pure, DOM-free Inventory & Equipment State Engine (`InventoryState`).
 *
 * Single source of truth for:
 *   - All 12 Equipment / Costume / Accessory / Companion Paperdoll slots
 *   - Live Bag items across tabs (`equip`, `costume`, `consume`, `special`, `material`, `quest`)
 *   - Atomic bidirectional `equipItem` (swapping previous gear safely back into Bag) & `unequipSlot`
 *   - Consumable usage & QuickSlot (1..6) synchronization
 *   - Live aggregated `ComputedCharacterStats` (Base Swordman + all equipped gear)
 */
import type { CashShopDeliveredBagItem } from "../cashshop/types";
import { defaultStatsForSlot, resolveEquipSlot } from "./slotResolver.ts";
import {
  ACCESSORY_SLOT_IDS,
  getSlotLayer,
  isAccessorySlot,
  type ComputedCharacterStats,
  type ConsumeMutationResult,
  type EquipMutationResult,
  type EquipSlotId,
  type InventoryItem,
  type InventoryTab,
} from "./types.ts";

const BASE_STATS = {
  maxHp: 9_800,
  physAtk: 580,
  magAtk: 470,
  physDef: 415,
  magDef: 360,
  critPct: 10,
  speedPct: 95,
};

const HERO_DISPLAY_LABELS: Record<string, { name: string; weapon: string }> = {
  elsword: { name: "Elsword", weapon: "Wooden Practice Broadsword (+5)" },
  aisha: { name: "Aisha", weapon: "Apprentice Mage Staff (+5)" },
  rena: { name: "Rena", weapon: "Elven Wooden Longbow (+5)" },
  raven: { name: "Raven", weapon: "Crow Mercenary Blade (+5)" },
  eve: { name: "Eve", weapon: "Nasod Core Drones — Moby & Remy (+5)" },
  chung: { name: "Chung", weapon: "Hamel Guardian Destroyer (+5)" },
  ara: { name: "Ara", weapon: "Martial Training Spear (+5)" },
  elesis: { name: "Elesis", weapon: "Free Knight Claymore (+5)" },
};

function createStarterEquipped(heroId = "elsword"): Partial<Record<EquipSlotId, InventoryItem>> {
  const meta = HERO_DISPLAY_LABELS[heroId] ?? HERO_DISPLAY_LABELS.elsword;
  return {
    // Costume Layer starter
    costume_hair: {
      id: `starter_hair_${heroId}`,
      tab: "costume",
      name: `${meta.name} Starter Hair`,
      icon: "/staging/assets/ui/icon_eq_hair.png",
      qty: 1,
      desc: `Default ${meta.name} avatar hair.`,
      equipSlot: "costume_hair",
      isCashAvatar: true,
      heroId,
      stats: { physDef: 40, magDef: 30, critPct: 1 },
    },
    // Equipment Layer starters (Combat Armor, Weapon, Accessories)
    top: {
      id: `starter_top_${heroId}`,
      tab: "equip",
      name: "Ruben Squire Top Piece",
      icon: "/staging/assets/ui/icon_eq_top.png",
      qty: 1,
      desc: "Standard Ruben village squire tunic.",
      equipSlot: "top",
      heroId,
      stats: { physDef: 140, magDef: 110, maxHp: 800 },
    },
    bottom: {
      id: `starter_bottom_${heroId}`,
      tab: "equip",
      name: "Ruben Squire Bottom Piece",
      icon: "/staging/assets/ui/icon_eq_bottom.png",
      qty: 1,
      desc: "Durable Ruben village training pants.",
      equipSlot: "bottom",
      heroId,
      stats: { physDef: 125, magDef: 90, maxHp: 650 },
    },
    gloves: {
      id: `starter_gloves_${heroId}`,
      tab: "equip",
      name: "Ruben Squire Gloves",
      icon: "/staging/assets/ui/icon_eq_gloves.png",
      qty: 1,
      desc: "Light leather training gauntlets.",
      equipSlot: "gloves",
      heroId,
      stats: { speedPct: 2, critPct: 1 },
    },
    shoes: {
      id: `starter_shoes_${heroId}`,
      tab: "equip",
      name: "Ruben Squire Shoes",
      icon: "/staging/assets/ui/icon_eq_shoes.png",
      qty: 1,
      desc: "Agile village boots built for dashing.",
      equipSlot: "shoes",
      heroId,
      stats: { physDef: 60, speedPct: 3 },
    },
    weapon: {
      id: `starter_weapon_${heroId}`,
      tab: "equip",
      name: meta.weapon,
      icon: "/staging/assets/ui/icon_eq_weapon.png",
      qty: 1,
      desc: `Well-balanced starter weapon for ${meta.name}.`,
      equipSlot: "weapon",
      heroId,
      stats: { physAtk: 840, magAtk: 510 },
    },
    ring: {
      id: `starter_ring_${heroId}`,
      tab: "equip",
      name: "Ring of Bravery",
      icon: "/staging/assets/ui/icon_eq_ring.png",
      qty: 1,
      desc: "Increases Special Active skill power by +10%.",
      equipSlot: "ring",
      heroId: "all",
      stats: { physAtk: 100, magAtk: 100, critPct: 2 },
    },
  };
}

function createStarterBagItems(): InventoryItem[] {
  return [
    {
      id: "hp_pot",
      tab: "consume",
      name: "Intermediate HP Potion",
      icon: "/staging/assets/ui/icon_potion_hp.png",
      qty: 99,
      desc: "Restores +3,500 HP instantly from Bag.",
      hpRestore: 3500,
      cdSecs: 3,
    },
    {
      id: "mp_pot",
      tab: "consume",
      name: "Intermediate MP Potion",
      icon: "/staging/assets/ui/icon_potion_mp.png",
      qty: 99,
      desc: "Restores +100 MP instantly from Bag.",
      mpRestore: 100,
      cdSecs: 3,
    },
    {
      id: "complete_pot",
      tab: "consume",
      name: "Complete Recovery Potion",
      icon: "/staging/assets/ui/icon_potion_complete.png",
      qty: 25,
      desc: "Restores 100% HP & 300 MP and resets all skill cooldowns.",
      fullRecovery: true,
      cdSecs: 1,
    },
    {
      id: "adv_mp_pot",
      tab: "consume",
      name: "Advanced Mana Potion",
      icon: "/staging/assets/ui/icon_potion_mana_adv.png",
      qty: 50,
      desc: "Restores +150 MP instantly from Bag.",
      mpRestore: 150,
      cdSecs: 3,
    },
    {
      id: "el_shard",
      tab: "material",
      name: "El Shard (Mystery)",
      icon: "/staging/assets/ui/icon_el_shard.png",
      qty: 15,
      desc: "Unidentified Ruben El crystal. Channels +50 MP.",
      mpRestore: 50,
      cdSecs: 4,
    },
    {
      id: "res_stone",
      tab: "special",
      name: "Resurrection Stone",
      icon: "/staging/assets/ui/icon_resurrection_stone.png",
      qty: 10,
      desc: "Revives character with full HP & MP.",
      fullRecovery: true,
      cdSecs: 5,
    },
    {
      id: "magic_stone",
      tab: "material",
      name: "Magic Stone",
      icon: "/staging/assets/ui/icon_magic_stone.png",
      qty: 30,
      desc: "Socketing stone used to imbue weapons and armor with bonus stats.",
    },
    {
      id: "backup_sword",
      tab: "equip",
      name: "Ruben Training Broadsword",
      icon: "/staging/assets/ui/icon_eq_weapon.png",
      qty: 1,
      desc: "Spare Elsword Swordman training blade forged by Luichel.",
      equipSlot: "weapon",
      heroId: "elsword",
      stats: { physAtk: 920, magAtk: 560, critPct: 1 },
    },
    {
      id: "backup_ring",
      tab: "equip",
      name: "Ring of Fury",
      icon: "/staging/assets/ui/icon_eq_ring.png",
      qty: 1,
      desc: "Channels awakening energy faster and boosts physical strike.",
      equipSlot: "ring",
      heroId: "all",
      stats: { physAtk: 180, critPct: 3 },
    },
    {
      id: "quest_letter",
      tab: "quest",
      name: "Hagus's Patrol Orders",
      icon: "/staging/assets/ui/menu_quest.png",
      qty: 1,
      desc: "Report to Ruben Village Elder regarding disturbances at the El Tree.",
    },
  ];
}

export class InventoryState {
  public readonly maxBagSlots = 72;
  public activeHeroId = "elsword";
  public activeTab: InventoryTab = "all";
  public selectedSource: "bag" | "equipped" = "bag";
  public selectedBagItemId: string | null = "backup_sword";
  public selectedEquipSlot: EquipSlotId | null = null;
  public ed = 10_000;

  private bagItems: InventoryItem[] = createStarterBagItems();
  private readonly equippedByHero = new Map<string, Partial<Record<EquipSlotId, InventoryItem>>>([
    ["elsword", createStarterEquipped("elsword")],
  ]);
  private equipped: Partial<Record<EquipSlotId, InventoryItem>> = this.equippedByHero.get("elsword")!;

  /** Switches active hero wardrobe (preserving each of the 8 heroes' equipped outfits independently). */
  setActiveHero(heroId: string): Partial<Record<EquipSlotId, InventoryItem>> {
    const normalized = heroId.trim().toLowerCase() || "elsword";
    this.activeHeroId = normalized;
    let wardrobe = this.equippedByHero.get(normalized);
    if (!wardrobe) {
      wardrobe = createStarterEquipped(normalized);
      this.equippedByHero.set(normalized, wardrobe);
    }
    this.equipped = wardrobe;
    if (this.selectedSource === "equipped" && this.selectedEquipSlot && !this.equipped[this.selectedEquipSlot]) {
      this.selectedSource = "bag";
      this.selectedEquipSlot = null;
    }
    return this.getAllEquipped();
  }

  isItemCompatibleWithActiveHero(item: Pick<InventoryItem, "heroId">): boolean {
    if (!item.heroId || item.heroId === "all") return true;
    return item.heroId === this.activeHeroId;
  }

  getBagItems(tab: InventoryTab = this.activeTab): InventoryItem[] {
    if (tab === "all") return [...this.bagItems];
    if (tab === "accessory") return this.bagItems.filter((it) => isAccessorySlot(it.equipSlot));
    return this.bagItems.filter((it) => it.tab === tab);
  }

  getAllBagItems(): InventoryItem[] {
    return [...this.bagItems];
  }

  getBagItem(id: string): InventoryItem | null {
    return this.bagItems.find((it) => it.id === id) ?? null;
  }

  getQuickSlotItem(slot: number): InventoryItem | null {
    return this.bagItems.find((it) => it.quickSlot === slot) ?? null;
  }

  getEquipped(slot: EquipSlotId): InventoryItem | null {
    return this.equipped[slot] ?? null;
  }

  getAllEquipped(): Partial<Record<EquipSlotId, InventoryItem>> {
    return { ...this.equipped };
  }

  getSelectedItem(): { item: InventoryItem | null; source: "bag" | "equipped"; slot?: EquipSlotId } {
    if (this.selectedSource === "equipped" && this.selectedEquipSlot) {
      const eq = this.equipped[this.selectedEquipSlot] ?? null;
      if (eq) return { item: eq, source: "equipped", slot: this.selectedEquipSlot };
    }
    if (this.selectedBagItemId) {
      const found = this.getBagItem(this.selectedBagItemId);
      if (found) return { item: found, source: "bag", slot: found.equipSlot };
    }
    const first = this.getBagItems()[0] ?? this.bagItems[0] ?? null;
    if (first) {
      this.selectedSource = "bag";
      this.selectedBagItemId = first.id;
      return { item: first, source: "bag", slot: first.equipSlot };
    }
    return { item: null, source: "bag" };
  }

  selectBagItem(id: string): void {
    if (this.getBagItem(id)) {
      this.selectedSource = "bag";
      this.selectedBagItemId = id;
      this.selectedEquipSlot = null;
    }
  }

  selectEquippedSlot(slot: EquipSlotId): void {
    if (this.equipped[slot]) {
      this.selectedSource = "equipped";
      this.selectedEquipSlot = slot;
      this.selectedBagItemId = null;
    }
  }

  computeStats(): ComputedCharacterStats {
    let maxHp = BASE_STATS.maxHp;
    let physAtk = BASE_STATS.physAtk;
    let magAtk = BASE_STATS.magAtk;
    let physDef = BASE_STATS.physDef;
    let magDef = BASE_STATS.magDef;
    let critPct = BASE_STATS.critPct;
    let speedPct = BASE_STATS.speedPct;
    let equippedCount = 0;
    let equipLayerCount = 0;
    let costumeLayerCount = 0;
    let accessoryLayerCount = 0;

    for (const [slotId, item] of Object.entries(this.equipped) as [EquipSlotId, InventoryItem | undefined][]) {
      if (!item) continue;
      equippedCount += 1;
      if (getSlotLayer(slotId) === "costume") costumeLayerCount += 1;
      else equipLayerCount += 1;
      if (isAccessorySlot(slotId)) accessoryLayerCount += 1;
      const st = item.stats;
      if (!st) continue;
      if (st.maxHp) maxHp += st.maxHp;
      if (st.physAtk) physAtk += st.physAtk;
      if (st.magAtk) magAtk += st.magAtk;
      if (st.physDef) physDef += st.physDef;
      if (st.magDef) magDef += st.magDef;
      if (st.critPct) critPct += st.critPct;
      if (st.speedPct) speedPct += st.speedPct;
    }

    return {
      maxHp,
      physAtk,
      magAtk,
      physDef,
      magDef,
      critPct,
      speedPct,
      equippedCount,
      equipLayerCount,
      costumeLayerCount,
      accessoryLayerCount,
    };
  }

  /** Atomically equips a bag item into its resolved slot, returning any previously equipped item to Bag. */
  equipItem(itemId: string): EquipMutationResult {
    const idx = this.bagItems.findIndex((it) => it.id === itemId);
    if (idx === -1) return { ok: false, reason: "Item not found in Bag." };
    const bagItem = this.bagItems[idx];
    if (bagItem.qty <= 0) return { ok: false, reason: "Item quantity is 0." };

    if (!this.isItemCompatibleWithActiveHero(bagItem)) {
      const targetName = HERO_DISPLAY_LABELS[bagItem.heroId ?? ""]?.name ?? (bagItem.heroId ?? "another hero");
      return {
        ok: false,
        reason: `${bagItem.name} is for ${targetName} — switch to ${targetName} in Lobby to equip.`,
      };
    }

    const slot = bagItem.equipSlot ?? resolveEquipSlot(undefined, bagItem.name, "", Boolean(bagItem.isCashAvatar));
    if (!slot) {
      return { ok: false, reason: `${bagItem.name} cannot be equipped.` };
    }

    const toEquip: InventoryItem = {
      ...bagItem,
      qty: 1,
      equipSlot: slot,
      stats: bagItem.stats ?? defaultStatsForSlot(slot),
    };

    // Remove 1 unit from bag
    if (bagItem.qty > 1) {
      bagItem.qty -= 1;
    } else {
      this.bagItems.splice(idx, 1);
    }

    // Swap any previously equipped item cleanly back into bag
    const prev = this.equipped[slot] ?? null;
    if (prev) {
      this.insertIntoBag({ ...prev, qty: 1 });
    }

    this.equipped[slot] = toEquip;
    this.selectedSource = "equipped";
    this.selectedEquipSlot = slot;
    this.selectedBagItemId = null;

    return {
      ok: true,
      slot,
      layer: getSlotLayer(slot),
      equippedItem: toEquip,
      swappedOutItem: prev,
      stats: this.computeStats(),
    };
  }

  /** Atomically unequips an equipped Paperdoll item and returns it cleanly to Bag. */
  unequipSlot(slot: EquipSlotId): EquipMutationResult {
    const current = this.equipped[slot];
    if (!current) return { ok: false, reason: `No item is currently equipped in ${slot}.` };

    delete this.equipped[slot];
    const returned = this.insertIntoBag({ ...current, qty: 1 });
    this.selectedSource = "bag";
    this.selectedBagItemId = returned.id;
    this.selectedEquipSlot = null;

    return {
      ok: true,
      slot,
      layer: getSlotLayer(slot),
      unequippedItem: returned,
      stats: this.computeStats(),
    };
  }

  /** Atomically unequips all equipped accessory slots (up to 8) back into the Bag. */
  unequipAllAccessories(): { count: number; stats: ComputedCharacterStats } {
    let count = 0;
    for (const slot of ACCESSORY_SLOT_IDS) {
      const cur = this.equipped[slot];
      if (!cur) continue;
      delete this.equipped[slot];
      this.insertIntoBag({ ...cur, qty: 1 });
      count += 1;
    }
    if (this.selectedSource === "equipped" && isAccessorySlot(this.selectedEquipSlot ?? undefined)) {
      this.selectedSource = "bag";
      this.selectedEquipSlot = null;
    }
    return { count, stats: this.computeStats() };
  }

  /** Uses a consumable item from Bag or QuickSlot. */
  useConsumable(itemId: string): ConsumeMutationResult {
    const item = this.getBagItem(itemId);
    if (!item || item.qty <= 0) return { ok: false, reason: "Item unavailable." };
    if (!item.fullRecovery && !item.hpRestore && !item.mpRestore) {
      return { ok: false, reason: `${item.name} is not a consumable potion.` };
    }
    item.qty -= 1;
    const result: ConsumeMutationResult = {
      ok: true,
      item,
      hpRestored: item.hpRestore,
      mpRestored: item.mpRestore,
      fullRecovery: item.fullRecovery,
    };
    // Keep QuickSlot-bound items at qty 0 so HUD QuickSlot displays empty state cleanly; remove non-quickslot depleted items
    if (item.qty <= 0 && !item.quickSlot) {
      this.bagItems = this.bagItems.filter((it) => it.id !== item.id);
      if (this.selectedBagItemId === item.id) this.selectedBagItemId = null;
    }
    return result;
  }

  /** Delivers Cash Shop items into Bag with deterministic EquipSlotId & stats so every gear/costume/pet is 1-tap equippable. */
  addDeliveredItems(delivered: CashShopDeliveredBagItem[]): InventoryItem[] {
    const added: InventoryItem[] = [];
    for (const d of delivered) {
      const isCashAvatar = Boolean(d.isCashAvatar);
      const slot = resolveEquipSlot(d.equipSlot, d.name, d.categoryLabel ?? "", isCashAvatar);
      const isCostumeSlot = Boolean(slot && getSlotLayer(slot) === "costume");
      const tab: Exclude<InventoryTab, "all" | "accessory"> = isCostumeSlot ? "costume" : d.tab;
      const stats = slot ? defaultStatsForSlot(slot) : undefined;

      const inserted = this.insertIntoBag({
        id: d.id,
        productId: d.productId,
        tab,
        name: d.name,
        icon: d.icon,
        qty: Math.max(1, d.qty),
        desc: d.desc,
        equipSlot: slot,
        isCashAvatar: isCostumeSlot,
        heroId: d.heroId,
        unitType: d.unitType,
        stats,
        hpRestore: d.hpRestore,
        mpRestore: d.mpRestore,
        fullRecovery: d.fullRecovery,
        cdSecs: d.cdSecs,
      });
      added.push(inserted);
    }
    if (added.length > 0) {
      this.activeTab = "all";
      this.selectedSource = "bag";
      this.selectedBagItemId = added[0].id;
      this.selectedEquipSlot = null;
    }
    return added;
  }

  private insertIntoBag(item: InventoryItem): InventoryItem {
    const existing = this.bagItems.find((it) => it.id === item.id);
    if (existing) {
      existing.qty += item.qty;
      return existing;
    }
    this.bagItems.unshift({ ...item });
    return this.bagItems[0];
  }
}

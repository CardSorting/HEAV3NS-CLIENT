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
import { STARTER_GEAR_ICONS } from "../icons/celestialStarterIcons.ts";
import { defaultStatsForSlot, resolveEquipSlot } from "./slotResolver.ts";
import { buildStarterCostumeEquipped } from "./starterCostumes.ts";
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
  elsword: { name: "Vael", weapon: "Wooden Practice Broadsword (+5)" },
  aisha: { name: "Lyra", weapon: "Apprentice Astral Staff (+5)" },
  rena: { name: "Sylva", weapon: "Sylphwood Longbow (+5)" },
  raven: { name: "Kael", weapon: "Obsidian Mercenary Blade (+5)" },
  eve: { name: "Seraph", weapon: "Automata Core Drones — Halo & Pulse (+5)" },
  chung: { name: "Orin", weapon: "Tidewater Guardian Destroyer (+5)" },
  ara: { name: "Hana", weapon: "Lotus Training Spear (+5)" },
  elesis: { name: "Astrid", weapon: "Dawnbreaker Claymore (+5)" },
};

function createStarterEquipped(heroId = "elsword"): Partial<Record<EquipSlotId, InventoryItem>> {
  const meta = HERO_DISPLAY_LABELS[heroId] ?? HERO_DISPLAY_LABELS.elsword;
  return {
    // Curated 5-piece HEAV3NS 3D Starter Fashion Set (Hair + Top + Bottom + Gloves + Shoes)
    ...buildStarterCostumeEquipped(heroId),
    // Equipment Layer starters (Combat Armor, Weapon, Accessories)
    top: {
      id: `starter_top_${heroId}`,
      tab: "equip",
      name: "Sylphwood Squire Top Piece",
      icon: STARTER_GEAR_ICONS.top,
      qty: 1,
      desc: "Standard Sylphwood Haven squire tunic.",
      equipSlot: "top",
      heroId,
      stats: { physDef: 140, magDef: 110, maxHp: 800 },
    },
    bottom: {
      id: `starter_bottom_${heroId}`,
      tab: "equip",
      name: "Sylphwood Squire Bottom Piece",
      icon: STARTER_GEAR_ICONS.bottom,
      qty: 1,
      desc: "Durable Sylphwood Haven training greaves.",
      equipSlot: "bottom",
      heroId,
      stats: { physDef: 125, magDef: 90, maxHp: 650 },
    },
    gloves: {
      id: `starter_gloves_${heroId}`,
      tab: "equip",
      name: "Sylphwood Squire Gloves",
      icon: STARTER_GEAR_ICONS.gloves,
      qty: 1,
      desc: "Light leather training gauntlets.",
      equipSlot: "gloves",
      heroId,
      stats: { speedPct: 2, critPct: 1 },
    },
    shoes: {
      id: `starter_shoes_${heroId}`,
      tab: "equip",
      name: "Sylphwood Squire Shoes",
      icon: STARTER_GEAR_ICONS.shoes,
      qty: 1,
      desc: "Agile haven boots built for dashing.",
      equipSlot: "shoes",
      heroId,
      stats: { physDef: 60, speedPct: 3 },
    },
    weapon: {
      id: `starter_weapon_${heroId}`,
      tab: "equip",
      name: meta.weapon,
      icon: STARTER_GEAR_ICONS.weapon,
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
      icon: STARTER_GEAR_ICONS.ring,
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
      id: "backup_sword",
      tab: "equip",
      name: "Sylphwood Training Broadsword",
      icon: STARTER_GEAR_ICONS.weapon,
      qty: 1,
      desc: "Spare Vanguard training blade forged in Sylphwood Haven.",
      equipSlot: "weapon",
      heroId: "elsword",
      stats: { physAtk: 920, magAtk: 560, critPct: 1 },
    },
    {
      id: "backup_ring",
      tab: "equip",
      name: "Ring of Fury",
      icon: STARTER_GEAR_ICONS.ring,
      qty: 1,
      desc: "Channels awakening energy faster and boosts physical strike.",
      equipSlot: "ring",
      heroId: "all",
      stats: { physAtk: 180, critPct: 3 },
    },
  ];
}

export class InventoryState {
  public readonly maxBagSlots = 72;
  public activeHeroId = "elsword";
  public activeTab: InventoryTab = "costume";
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
    if (tab === "costume") return this.bagItems.filter((it) => it.tab === "costume");
    if (tab === "accessory") return this.bagItems.filter((it) => isAccessorySlot(it.equipSlot));
    if (tab === "equip") {
      return this.bagItems.filter((it) => it.tab === "equip" && !isAccessorySlot(it.equipSlot));
    }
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

  /**
   * Non-mutating read of any hero's live equipped wardrobe (lazily seeding that hero's
   * curated starter fashion + equipment if unseen) without changing `activeHeroId`.
   */
  getEquippedForHero(heroId: string): Partial<Record<EquipSlotId, InventoryItem>> {
    const normalized = heroId.trim().toLowerCase() || "elsword";
    let wardrobe = this.equippedByHero.get(normalized);
    if (!wardrobe) {
      wardrobe = createStarterEquipped(normalized);
      this.equippedByHero.set(normalized, wardrobe);
    }
    return { ...wardrobe };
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
  equipItem(
    itemId: string,
    options?: { uncoverObscuringCostume?: boolean }
  ): EquipMutationResult {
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

    // When explicitly equipping a visible 3D combat armor/weapon piece from Bag or Wish,
    // move any obscuring costume piece covering that exact body slot back into Bag so the
    // newly equipped 3D gear is immediately visible on the hero!
    const uncoveredCostumeNames: string[] = [];
    if (options?.uncoverObscuringCostume) {
      const coveringMap: Partial<Record<EquipSlotId, EquipSlotId[]>> = {
        weapon: ["costume_weapon"],
        top: ["costume_top", "costume_suit"],
        bottom: ["costume_bottom", "costume_suit"],
        gloves: ["costume_gloves", "costume_suit"],
        shoes: ["costume_shoes", "costume_suit"],
      };
      for (const covSlot of coveringMap[slot] ?? []) {
        const covItem = this.equipped[covSlot];
        if (!covItem) continue;
        delete this.equipped[covSlot];
        this.insertIntoBag({ ...covItem, qty: 1 });
        uncoveredCostumeNames.push(covItem.name);
      }
    }

    this.selectedSource = "equipped";
    this.selectedEquipSlot = slot;
    this.selectedBagItemId = null;

    return {
      ok: true,
      slot,
      layer: getSlotLayer(slot),
      equippedItem: toEquip,
      swappedOutItem: prev,
      uncoveredCostumeNames: uncoveredCostumeNames.length > 0 ? uncoveredCostumeNames : undefined,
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

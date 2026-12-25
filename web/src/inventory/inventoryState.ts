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
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";
import { defaultStatsForSlot, resolveEquipSlot } from "./slotResolver.ts";
import { buildStarterCostumeEquipped, buildStarterEquipmentEquipped } from "./starterCostumes.ts";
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
  return {
    // Unified 6-piece Item Mall Costume Package (Rare Hair + Top + Bottom + Gloves + Shoes + Matching Weapon)
    ...buildStarterCostumeEquipped(heroId),
    // Verified Common-Tier (2★) Combat Equipment layer underneath (Top + Bottom + Gloves + Shoes + Weapon)
    ...buildStarterEquipmentEquipped(heroId),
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

const COSTUME_BODY_PART_SLOTS: readonly EquipSlotId[] = [
  "costume_top",
  "costume_bottom",
  "costume_gloves",
  "costume_shoes",
];

const MAX_CLOUD_BAG_ITEMS = 160;
const MAX_CLOUD_DESC_LEN = 120;

export interface InventoryCloudSnapshot {
  version: 2;
  ed: number;
  activeHeroId: string;
  bagItems: InventoryItem[];
  equippedByHero: Record<string, Partial<Record<EquipSlotId, InventoryItem>>>;
}

const VALID_INVENTORY_TABS = new Set<Exclude<InventoryTab, "all" | "accessory">>([
  "equip",
  "costume",
  "consume",
  "special",
  "material",
  "quest",
]);

function compactItemForCloud(item: InventoryItem): InventoryItem {
  const out: InventoryItem = {
    id: String(item.id).slice(0, 96),
    tab: VALID_INVENTORY_TABS.has(item.tab) ? item.tab : "equip",
    name: String(item.name).slice(0, 96),
    icon: String(item.icon || "").slice(0, 200),
    qty: Math.max(1, Math.min(999, Math.floor(item.qty || 1))),
    desc: String(item.desc || "").slice(0, MAX_CLOUD_DESC_LEN),
  };
  if (typeof item.productId === "number" && Number.isFinite(item.productId)) {
    out.productId = item.productId;
  }
  if (item.equipSlot) out.equipSlot = item.equipSlot;
  if (item.isCashAvatar) out.isCashAvatar = true;
  if (item.heroId) out.heroId = item.heroId;
  if (item.unitType) out.unitType = item.unitType;
  if (typeof item.quickSlot === "number") out.quickSlot = item.quickSlot;
  if (typeof item.hpRestore === "number") out.hpRestore = item.hpRestore;
  if (typeof item.mpRestore === "number") out.mpRestore = item.mpRestore;
  if (item.fullRecovery) out.fullRecovery = true;
  if (typeof item.cdSecs === "number") out.cdSecs = item.cdSecs;
  return out;
}

function hydrateItemFromCloud(raw: unknown): InventoryItem | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id.trim() : "";
  const name = typeof r.name === "string" ? r.name.trim() : "";
  if (!id || !name) return null;
  const rawTab = typeof r.tab === "string" ? r.tab : "equip";
  const baseTab: Exclude<InventoryTab, "all" | "accessory"> = VALID_INVENTORY_TABS.has(
    rawTab as Exclude<InventoryTab, "all" | "accessory">
  )
    ? (rawTab as Exclude<InventoryTab, "all" | "accessory">)
    : "equip";
  const isCashAvatar = Boolean(r.isCashAvatar) || baseTab === "costume";
  const rawSlot = typeof r.equipSlot === "string" ? r.equipSlot : undefined;
  const slot = resolveEquipSlot(rawSlot, name, "", isCashAvatar);
  const isCostumeSlot = Boolean(slot && getSlotLayer(slot) === "costume");
  const tab: Exclude<InventoryTab, "all" | "accessory"> = isCostumeSlot ? "costume" : baseTab;
  const stats =
    r.stats && typeof r.stats === "object"
      ? (r.stats as InventoryItem["stats"])
      : slot
        ? defaultStatsForSlot(slot)
        : undefined;
  return {
    id,
    productId: typeof r.productId === "number" && Number.isFinite(r.productId) ? r.productId : undefined,
    tab,
    name,
    icon: resolveCdnAssetUrl(typeof r.icon === "string" ? r.icon : ""),
    qty: Math.max(1, Math.min(999, Math.floor(Number(r.qty) || 1))),
    desc: typeof r.desc === "string" ? r.desc : "",
    equipSlot: slot,
    isCashAvatar: isCostumeSlot || Boolean(r.isCashAvatar),
    heroId: typeof r.heroId === "string" && r.heroId ? r.heroId : undefined,
    unitType: typeof r.unitType === "string" && r.unitType ? r.unitType : undefined,
    stats,
    quickSlot: typeof r.quickSlot === "number" ? r.quickSlot : undefined,
    hpRestore: typeof r.hpRestore === "number" ? r.hpRestore : undefined,
    mpRestore: typeof r.mpRestore === "number" ? r.mpRestore : undefined,
    fullRecovery: r.fullRecovery === true ? true : undefined,
    cdSecs: typeof r.cdSecs === "number" ? r.cdSecs : undefined,
  };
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

    const uncoveredCostumeNames: string[] = [];

    // Mutual exclusion between One-Piece Costume Suit (`costume_suit`) and individual body costume parts
    // (`costume_top`, `costume_bottom`, `costume_gloves`, `costume_shoes`), matching Fitting Room rules
    // so newly purchased & equipped costumes NEVER hide invisibly behind a One-Piece Suit!
    if (slot === "costume_suit") {
      for (const bodySlot of COSTUME_BODY_PART_SLOTS) {
        const prevPart = this.equipped[bodySlot];
        if (!prevPart) continue;
        delete this.equipped[bodySlot];
        this.insertIntoBag({ ...prevPart, qty: 1 });
        uncoveredCostumeNames.push(prevPart.name);
      }
    } else if (COSTUME_BODY_PART_SLOTS.includes(slot)) {
      const prevSuit = this.equipped.costume_suit;
      if (prevSuit) {
        delete this.equipped.costume_suit;
        this.insertIntoBag({ ...prevSuit, qty: 1 });
        uncoveredCostumeNames.push(prevSuit.name);
      }
    }

    // When explicitly equipping a visible 3D combat armor/weapon piece from Bag or Wish,
    // move any obscuring costume piece covering that exact body slot back into Bag so the
    // newly equipped 3D gear is immediately visible on the hero!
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

      const normalizedIcon = resolveCdnAssetUrl(d.icon || "");
      const inserted = this.insertIntoBag({
        id: d.id,
        productId: d.productId,
        tab,
        name: d.name,
        icon: normalizedIcon,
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

  /**
   * Exports a compact, bounded cloud persistence snapshot (well within the 64 KiB Edge mutation cap)
   * capturing `ed`, `activeHeroId`, all Bag items, and every touched hero's live equipped wardrobe.
   */
  public exportCloudSnapshot(): InventoryCloudSnapshot {
    const equippedByHero: Record<string, Partial<Record<EquipSlotId, InventoryItem>>> = {};
    for (const [heroId, wardrobe] of this.equippedByHero.entries()) {
      const compactWardrobe: Partial<Record<EquipSlotId, InventoryItem>> = {};
      for (const [slotKey, item] of Object.entries(wardrobe) as [EquipSlotId, InventoryItem | undefined][]) {
        if (!item) continue;
        compactWardrobe[slotKey] = compactItemForCloud(item);
      }
      equippedByHero[heroId] = compactWardrobe;
    }
    return {
      version: 2,
      ed: Math.max(0, Math.floor(this.ed)),
      activeHeroId: this.activeHeroId,
      bagItems: this.bagItems.slice(0, MAX_CLOUD_BAG_ITEMS).map(compactItemForCloud),
      equippedByHero,
    };
  }

  /**
   * Hydrates persisted Bag items and per-hero equipped wardrobes from server `profile.inventory_json`.
   * Safely preserves starter defaults for legacy partial profiles (e.g. `{ ed, activeHeroId }` only).
   */
  public hydrateFromCloudSnapshot(raw: Record<string, unknown> | null | undefined): boolean {
    if (!raw || typeof raw !== "object") return false;
    let changed = false;

    if (typeof raw.ed === "number" && Number.isFinite(raw.ed) && raw.ed >= 0) {
      this.ed = Math.floor(raw.ed);
      changed = true;
    }

    if (Array.isArray(raw.bagItems)) {
      const restoredBag: InventoryItem[] = [];
      const seenIds = new Set<string>();
      for (const entry of raw.bagItems) {
        const item = hydrateItemFromCloud(entry);
        if (!item || seenIds.has(item.id)) continue;
        seenIds.add(item.id);
        restoredBag.push(item);
      }
      // Only replace starter bag if cloud explicitly persisted a v2 snapshot or non-empty bag
      if (raw.version === 2 || restoredBag.length > 0) {
        this.bagItems = restoredBag;
        changed = true;
      }
    }

    if (raw.equippedByHero && typeof raw.equippedByHero === "object") {
      const mapObj = raw.equippedByHero as Record<string, unknown>;
      for (const [heroIdRaw, rawWardrobe] of Object.entries(mapObj)) {
        const heroId = heroIdRaw.trim().toLowerCase();
        if (!heroId || !rawWardrobe || typeof rawWardrobe !== "object") continue;
        const slotEntries = Object.entries(rawWardrobe as Record<string, unknown>);
        if (slotEntries.length === 0) continue;
        const base = createStarterEquipped(heroId);
        const restored: Partial<Record<EquipSlotId, InventoryItem>> =
          raw.version === 2 ? {} : { ...base };
        for (const [slotKey, rawItem] of slotEntries) {
          const item = hydrateItemFromCloud(rawItem);
          if (!item) continue;
          const slot = (item.equipSlot ?? slotKey) as EquipSlotId;
          restored[slot] = { ...item, equipSlot: slot };
        }
        if (Object.keys(restored).length > 0) {
          this.equippedByHero.set(heroId, restored);
          changed = true;
        }
      }
    }

    // Re-bind live equipped pointer for active hero
    const activeWardrobe = this.equippedByHero.get(this.activeHeroId);
    if (activeWardrobe) {
      this.equipped = activeWardrobe;
    }
    return changed;
  }
}

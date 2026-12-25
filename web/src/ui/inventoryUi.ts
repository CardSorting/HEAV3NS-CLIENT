/**
 * Unified Mobile-First HoYoverse-Inspired Item Bag & Full-Width Equipped Costume Controller (`InventoryController`).
 *
 * Strictly exposes:
 *   - `Equipped Costume` (dedicated full-width live 3D preview tab with 360° spin, Zoom, Awaken & 7-slot dock)
 *   - `Costume`, `Acc`, and `Equip` mobile-first gacha wardrobe tabs
 */
import type { CashShopDeliveredBagItem } from "../cashshop/types";
import {
  renderInventoryDom,
  type BagCategoryTab,
  type InventoryUiState,
} from "../inventory/inventoryRenderer";
import { InventoryState } from "../inventory/inventoryState";
import { isMobileInventoryViewport } from "../inventory/mobileInventoryRenderer";
import {
  getSlotPaperdollLayer,
  type ComputedCharacterStats,
  type ConsumeMutationResult,
  type EquipSlotId,
  type InventoryItem,
} from "../inventory/types";

export interface InventoryCallbacks {
  onStatsChanged: (stats: ComputedCharacterStats) => void;
  onEquipmentChanged?: (equipped: Partial<Record<EquipSlotId, InventoryItem>>) => void;
  onInventoryChanged?: () => void;
  onCostumePreviewModeChange?: (active: boolean) => void;
  onSpinPreview?: (deltaRad: number) => void;
  onPreviewZoom?: (zoom: "full" | "closeup") => void;
  onPreviewAwaken?: (awakened: boolean) => void;
  onResetPreviewCamera?: () => void;
  onItemConsumed: (res: ConsumeMutationResult) => void;
  onLog: (msg: string) => void;
  onOpenShop: () => void;
  onClose: () => void;
}

export class InventoryController {
  private readonly mountEl: HTMLElement;
  private readonly cb: InventoryCallbacks;
  public readonly state = new InventoryState();

  private activeLayout: "desktop" | "mobile";
  private windowOpen = false;
  private previewModeActive = false;

  private ui: InventoryUiState = {
    activeCategory: "equipped_costume",
    slotFilter: "all",
    searchQuery: "",
    previewZoom: "full",
    previewAwakened: false,
    toastMessage: "",
    toastKind: "info",
  };

  constructor(mountEl: HTMLElement, cb: InventoryCallbacks) {
    this.mountEl = mountEl;
    this.cb = cb;
    this.activeLayout = isMobileInventoryViewport() ? "mobile" : "desktop";
    this.state.activeTab = "costume";
    this.render();
    this.cb.onStatsChanged(this.state.computeStats());
    this.cb.onEquipmentChanged?.(this.state.getAllEquipped());

    if (typeof window !== "undefined") {
      window.addEventListener("resize", () => this.syncLayoutMode());
      window.addEventListener("orientationchange", () => this.syncLayoutMode());
    }
  }

  public getLayoutMode(): "desktop" | "mobile" {
    return this.activeLayout;
  }

  public syncLayoutMode(): void {
    const want: "desktop" | "mobile" = isMobileInventoryViewport() ? "mobile" : "desktop";
    if (want !== this.activeLayout) {
      this.activeLayout = want;
      this.render();
    }
  }

  public setWindowOpen(open: boolean): void {
    this.windowOpen = open;
    if (!open) {
      this.ui.previewZoom = "full";
      this.ui.previewAwakened = false;
      this.cb.onPreviewAwaken?.(false);
    }
    this.syncPreviewMode();
    if (open) {
      this.render();
    }
  }

  private syncPreviewMode(): void {
    const want = this.windowOpen && this.ui.activeCategory === "equipped_costume";
    if (want !== this.previewModeActive) {
      this.previewModeActive = want;
      this.cb.onCostumePreviewModeChange?.(want);
    }
  }

  private setToast(message: string, kind: "ok" | "err" | "info"): void {
    this.ui.toastMessage = message;
    this.ui.toastKind = kind;
  }

  private syncCategory(cat: BagCategoryTab): void {
    this.state.activeTab = cat === "equipped_costume" ? "costume" : cat;
    this.ui.activeCategory = cat;
    this.ui.slotFilter = "all";
    this.syncPreviewMode();
  }

  public setActiveHero(heroId: string): Partial<Record<EquipSlotId, InventoryItem>> {
    const equipped = this.state.setActiveHero(heroId);
    this.cb.onStatsChanged(this.state.computeStats());
    this.cb.onEquipmentChanged?.(equipped);
    this.render();
    return equipped;
  }

  public hydrateFromCloud(raw: Record<string, unknown> | null | undefined): boolean {
    const changed = this.state.hydrateFromCloudSnapshot(raw);
    if (changed) {
      this.cb.onStatsChanged(this.state.computeStats());
      this.cb.onEquipmentChanged?.(this.state.getAllEquipped());
      this.render();
    }
    return changed;
  }

  public addDeliveredItems(delivered: CashShopDeliveredBagItem[]): void {
    const added = this.state.addDeliveredItems(delivered);
    if (added.length > 0) {
      const first = added[0];
      const nextCat: BagCategoryTab = first.equipSlot
        ? getSlotPaperdollLayer(first.equipSlot)
        : first.tab === "costume"
          ? "costume"
          : "equip";
      this.syncCategory(nextCat);
      this.setToast(
        added.length === 1
          ? `Added ${first.name} — tap to Equip!`
          : `Added ${added.length} items to Bag!`,
        "ok"
      );
      this.cb.onInventoryChanged?.();
    }
    this.render();
  }

  /**
   * Equips items that were already delivered to Bag (e.g. from Astral Wishes reveal) WITHOUT
   * inserting a duplicate copy; falls back to adding + equipping if the item is not yet in Bag.
   */
  public equipDeliveredItemsOrAdd(
    delivered: CashShopDeliveredBagItem[],
    options?: { uncoverObscuringCostume?: boolean }
  ): {
    addedCount: number;
    equippedCount: number;
    bagOnlyCount: number;
    skippedReasons: string[];
    uncoveredCostumeNames: string[];
  } {
    const equippedNow = this.state.getAllEquipped();
    const equippedIds = new Set(
      Object.values(equippedNow)
        .filter((it): it is InventoryItem => Boolean(it))
        .map((it) => it.id)
    );
    const toAdd: CashShopDeliveredBagItem[] = [];
    const existingBagIds: string[] = [];
    let alreadyEquippedCount = 0;

    for (const d of delivered) {
      if (equippedIds.has(d.id)) {
        alreadyEquippedCount += 1;
      } else if (this.state.getBagItem(d.id)) {
        existingBagIds.push(d.id);
      } else {
        toAdd.push(d);
      }
    }

    const added = toAdd.length > 0 ? this.state.addDeliveredItems(toAdd) : [];
    const idsToEquip = [...existingBagIds, ...added.map((a) => a.id)];
    let equippedCount = alreadyEquippedCount;
    const skippedReasons: string[] = [];
    const uncoveredCostumeNames: string[] = [];
    let lastEquippedName = "";

    for (const id of idsToEquip) {
      const bagItem = this.state.getBagItem(id);
      if (!bagItem?.equipSlot) continue;
      const res = this.state.equipItem(id, options);
      if (res.ok) {
        equippedCount += 1;
        lastEquippedName = bagItem.name;
        if (res.uncoveredCostumeNames?.length) {
          uncoveredCostumeNames.push(...res.uncoveredCostumeNames);
        }
      } else if (res.reason) {
        skippedReasons.push(res.reason);
      }
    }

    const bagOnlyCount = Math.max(0, delivered.length - equippedCount);
    if (equippedCount > alreadyEquippedCount) {
      this.cb.onStatsChanged(this.state.computeStats());
      this.cb.onEquipmentChanged?.(this.state.getAllEquipped());
      this.cb.onInventoryChanged?.();
      const uncovHint =
        uncoveredCostumeNames.length > 0 ? ` (moved ${uncoveredCostumeNames[0]} to Bag)` : "";
      this.setToast(
        equippedCount === 1
          ? `Equipped ${lastEquippedName || delivered[0]?.name || "item"}!${uncovHint}`
          : `Equipped ${equippedCount} piece(s)!${uncovHint}`,
        "ok"
      );
    } else if (added.length > 0) {
      this.cb.onInventoryChanged?.();
      this.setToast(
        added.length === 1
          ? `Added ${added[0].name} to Item Bag!`
          : `Added ${added.length} item(s) to Item Bag!`,
        "ok"
      );
    }
    this.render();
    return {
      addedCount: added.length,
      equippedCount,
      bagOnlyCount,
      skippedReasons,
      uncoveredCostumeNames,
    };
  }

  /** Delivers Cash Shop or Wish items to Bag and immediately equips every compatible wearable item onto the active hero. */
  public addAndEquipDeliveredItems(
    delivered: CashShopDeliveredBagItem[],
    options?: { uncoverObscuringCostume?: boolean }
  ): {
    addedCount: number;
    equippedCount: number;
    bagOnlyCount: number;
    skippedReasons: string[];
    uncoveredCostumeNames: string[];
  } {
    const added = this.state.addDeliveredItems(delivered);
    let equippedCount = 0;
    const skippedReasons: string[] = [];
    const uncoveredCostumeNames: string[] = [];
    for (const item of added) {
      if (!item.equipSlot) continue;
      const res = this.state.equipItem(item.id, options);
      if (res.ok) {
        equippedCount += 1;
        if (res.uncoveredCostumeNames?.length) {
          uncoveredCostumeNames.push(...res.uncoveredCostumeNames);
        }
      } else if (res.reason) {
        skippedReasons.push(res.reason);
      }
    }
    const bagOnlyCount = Math.max(0, added.length - equippedCount);
    if (equippedCount > 0) {
      this.cb.onStatsChanged(this.state.computeStats());
      this.cb.onEquipmentChanged?.(this.state.getAllEquipped());
      this.cb.onInventoryChanged?.();
      const uncovHint =
        uncoveredCostumeNames.length > 0 ? ` (moved ${uncoveredCostumeNames[0]} to Bag)` : "";
      this.setToast(
        equippedCount === 1
          ? `Equipped ${added[0]?.name ?? "item"}!${uncovHint}`
          : `Equipped ${equippedCount} piece(s)!${uncovHint}`,
        "ok"
      );
    } else if (added.length > 0) {
      this.cb.onInventoryChanged?.();
      this.setToast(
        added.length === 1
          ? `Added ${added[0].name} to Item Bag!`
          : `Added ${added.length} item(s) to Item Bag!`,
        "ok"
      );
    }
    this.render();
    return {
      addedCount: added.length,
      equippedCount,
      bagOnlyCount,
      skippedReasons,
      uncoveredCostumeNames,
    };
  }

  public setEd(ed: number): void {
    this.state.ed = ed;
  }

  private handleTogglePreviewZoom(): void {
    this.ui.previewZoom = this.ui.previewZoom === "full" ? "closeup" : "full";
    this.cb.onPreviewZoom?.(this.ui.previewZoom);
    this.render();
  }

  private handleTogglePreviewAwaken(): void {
    this.ui.previewAwakened = !this.ui.previewAwakened;
    this.cb.onPreviewAwaken?.(this.ui.previewAwakened);
    this.render();
  }

  private handleResetPreviewCamera(): void {
    this.ui.previewZoom = "full";
    this.cb.onResetPreviewCamera?.();
    this.render();
  }

  private handleEquip(id: string): void {
    const res = this.state.equipItem(id, { uncoverObscuringCostume: true });
    if (res.ok && res.equippedItem && res.stats) {
      const swapMsg = res.swappedOutItem ? ` (swapped ${res.swappedOutItem.name})` : "";
      const uncovMsg =
        res.uncoveredCostumeNames && res.uncoveredCostumeNames.length > 0
          ? ` · showed over ${res.uncoveredCostumeNames[0]}`
          : "";
      const pdTag = res.slot ? getSlotPaperdollLayer(res.slot) : res.layer;
      const layerTag = pdTag === "costume" ? "Costume" : pdTag === "accessory" ? "Acc" : "Equip";
      const msg = `Equipped ${res.equippedItem.name} (${layerTag})${swapMsg}${uncovMsg}`;
      this.setToast(msg, "ok");
      this.cb.onStatsChanged(res.stats);
      this.cb.onEquipmentChanged?.(this.state.getAllEquipped());
      this.cb.onLog(`[EQUIP] ${msg}`);
    } else if (res.reason) {
      this.setToast(res.reason, "err");
    }
    this.render();
  }

  private handleClearAllAccessories(): void {
    const res = this.state.unequipAllAccessories();
    if (res.count > 0) {
      const msg = `Unequipped ${res.count} accessor${res.count === 1 ? "y" : "ies"} to Bag.`;
      this.setToast(msg, "info");
      this.cb.onStatsChanged(res.stats);
      this.cb.onEquipmentChanged?.(this.state.getAllEquipped());
      this.cb.onLog(`[EQUIP] ${msg}`);
    }
    this.render();
  }

  private handleUnequip(slot: EquipSlotId): void {
    const res = this.state.unequipSlot(slot);
    if (res.ok && res.unequippedItem && res.stats) {
      const msg = `Unequipped ${res.unequippedItem.name}`;
      this.setToast(msg, "info");
      this.cb.onStatsChanged(res.stats);
      this.cb.onEquipmentChanged?.(this.state.getAllEquipped());
      this.cb.onLog(`[EQUIP] ${msg} → Returned to Bag.`);
    } else if (res.reason) {
      this.setToast(res.reason, "err");
    }
    this.render();
  }

  public render(): void {
    renderInventoryDom(this.mountEl, this.state, this.ui, {
      onSelectCategory: (cat: BagCategoryTab) => {
        this.syncCategory(cat);
        this.render();
      },
      onSelectSlotFilter: (slot: EquipSlotId | "all") => {
        this.ui.slotFilter = slot;
        this.render();
      },
      onClearAllAccessories: () => this.handleClearAllAccessories(),
      onSetSearchQuery: (query) => {
        this.ui.searchQuery = query;
        this.render();
      },
      onSelectBagItem: (id) => {
        this.state.selectBagItem(id);
        this.render();
      },
      onSelectEquippedSlot: (slot) => {
        this.state.selectEquippedSlot(slot);
        this.render();
      },
      onEquipItem: (id) => this.handleEquip(id),
      onUnequipSlot: (slot) => this.handleUnequip(slot),
      onSpinPreview: (delta) => this.cb.onSpinPreview?.(delta),
      onTogglePreviewZoom: () => this.handleTogglePreviewZoom(),
      onTogglePreviewAwaken: () => this.handleTogglePreviewAwaken(),
      onResetPreviewCamera: () => this.handleResetPreviewCamera(),
      onOpenShop: () => this.cb.onOpenShop(),
      onCloseModal: () => this.cb.onClose(),
    });
  }
}

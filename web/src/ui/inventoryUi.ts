/**
 * Dynamic Adaptive Item Bag & Equipment UI Controller (`InventoryController`).
 *
 * Dynamically switches between two purpose-built renderers based on live window size:
 *   - Desktop (`> 920px` wide & `> 540px` tall): Full 3-column PC Item Bag (`renderInventoryDom`)
 *   - Mobile (`<= 920px` wide or `<= 540px` tall or `body.mobile-ui`): Touch-first "Show, Don't Tell"
 *     mobile application layout (`renderMobileInventoryDom`) with 4 visual category chips, pure icon
 *     grid, icon-first gear paperdoll, and thumb-zone action sheet / side card.
 */
import type { CashShopDeliveredBagItem } from "../cashshop/types";
import { renderInventoryDom, type InventoryUiState } from "../inventory/inventoryRenderer";
import { InventoryState } from "../inventory/inventoryState";
import {
  isMobileInventoryViewport,
  renderMobileInventoryDom,
  type MobileBagCategory,
  type MobileInventoryUiState,
} from "../inventory/mobileInventoryRenderer";
import {
  getSlotPaperdollLayer,
  type AccessorySlotId,
  type ComputedCharacterStats,
  type ConsumeMutationResult,
  type EquipSlotId,
  type InventoryItem,
  type PaperdollLayer,
} from "../inventory/types";

export interface InventoryCallbacks {
  onStatsChanged: (stats: ComputedCharacterStats) => void;
  onEquipmentChanged?: (equipped: Partial<Record<EquipSlotId, InventoryItem>>) => void;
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
  private desktopUi: InventoryUiState = {
    portraitPane: "bag",
    gearLayer: "equip",
    accSlotFilter: "all",
    viewMode: "grid",
    searchQuery: "",
    sheetOpen: false,
    toastMessage: "",
    toastKind: "info",
  };
  private mobileUi: MobileInventoryUiState = {
    pane: "bag",
    category: "all",
    gearLayer: "equip",
    accSlotFilter: "all",
    sheetOpen: false,
    toastMessage: "",
    toastKind: "info",
  };

  constructor(mountEl: HTMLElement, cb: InventoryCallbacks) {
    this.mountEl = mountEl;
    this.cb = cb;
    this.activeLayout = isMobileInventoryViewport() ? "mobile" : "desktop";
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

  /** Dynamically switches between Desktop and Mobile-First Bag UI when window size crosses breakpoints. */
  public syncLayoutMode(): void {
    const want: "desktop" | "mobile" = isMobileInventoryViewport() ? "mobile" : "desktop";
    if (want !== this.activeLayout) {
      this.activeLayout = want;
      this.mobileUi.sheetOpen = false;
      this.desktopUi.sheetOpen = false;
      this.render();
    }
  }

  private setToast(message: string, kind: "ok" | "err" | "info"): void {
    this.desktopUi.toastMessage = message;
    this.desktopUi.toastKind = kind;
    this.mobileUi.toastMessage = message;
    this.mobileUi.toastKind = kind;
  }

  public setActiveHero(heroId: string): Partial<Record<EquipSlotId, InventoryItem>> {
    const equipped = this.state.setActiveHero(heroId);
    this.cb.onStatsChanged(this.state.computeStats());
    this.cb.onEquipmentChanged?.(equipped);
    this.render();
    return equipped;
  }

  public addDeliveredItems(delivered: CashShopDeliveredBagItem[]): void {
    const added = this.state.addDeliveredItems(delivered);
    if (added.length > 0) {
      this.desktopUi.portraitPane = "bag";
      this.desktopUi.sheetOpen = false;
      this.mobileUi.pane = "bag";
      this.mobileUi.category = added[0].tab === "costume" ? "style" : "all";
      this.mobileUi.sheetOpen = false;
      this.setToast(
        added.length === 1
          ? `Added ${added[0].name} — tap to Equip!`
          : `Added ${added.length} items to Bag!`,
        "ok"
      );
    }
    this.render();
  }

  /** Delivers Cash Shop items to Bag and immediately equips every compatible wearable item onto the active hero. */
  public addAndEquipDeliveredItems(delivered: CashShopDeliveredBagItem[]): {
    addedCount: number;
    equippedCount: number;
    skippedReasons: string[];
  } {
    const added = this.state.addDeliveredItems(delivered);
    let equippedCount = 0;
    const skippedReasons: string[] = [];
    for (const item of added) {
      if (!item.equipSlot) continue;
      const res = this.state.equipItem(item.id);
      if (res.ok) {
        equippedCount += 1;
      } else if (res.reason) {
        skippedReasons.push(res.reason);
      }
    }
    if (equippedCount > 0) {
      this.cb.onStatsChanged(this.state.computeStats());
      this.cb.onEquipmentChanged?.(this.state.getAllEquipped());
      this.setToast(
        equippedCount === 1
          ? `Equipped ${added[0]?.name ?? "item"}!`
          : `Equipped ${equippedCount} costume piece(s)!`,
        "ok"
      );
    }
    this.render();
    return { addedCount: added.length, equippedCount, skippedReasons };
  }

  public useQuickSlotItem(slot: number): ConsumeMutationResult {
    const item = this.state.getQuickSlotItem(slot);
    if (!item) return { ok: false, reason: `QuickSlot [${slot}] is empty.` };
    const res = this.state.useConsumable(item.id);
    if (res.ok) {
      this.cb.onItemConsumed(res);
      this.render();
    }
    return res;
  }

  public setEd(ed: number): void {
    this.state.ed = ed;
    this.render();
  }

  private handleEquip(id: string): void {
    const res = this.state.equipItem(id);
    if (res.ok && res.equippedItem && res.stats) {
      if (res.slot) {
        const pdLayer = getSlotPaperdollLayer(res.slot);
        this.desktopUi.gearLayer = pdLayer;
        this.mobileUi.gearLayer = pdLayer;
      }
      const swapMsg = res.swappedOutItem ? ` (swapped ${res.swappedOutItem.name})` : "";
      const pdTag = res.slot ? getSlotPaperdollLayer(res.slot) : res.layer;
      const layerTag = pdTag === "costume" ? "Costume" : pdTag === "accessory" ? "Accessories" : "Equipment";
      const msg = `Equipped ${res.equippedItem.name} to ${layerTag}${swapMsg}`;
      this.setToast(msg, "ok");
      this.desktopUi.sheetOpen = false;
      this.mobileUi.sheetOpen = false;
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
      this.desktopUi.sheetOpen = false;
      this.mobileUi.sheetOpen = false;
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
      this.desktopUi.sheetOpen = false;
      this.mobileUi.sheetOpen = false;
      this.cb.onStatsChanged(res.stats);
      this.cb.onEquipmentChanged?.(this.state.getAllEquipped());
      this.cb.onLog(`[EQUIP] ${msg} → Returned to Bag.`);
    } else if (res.reason) {
      this.setToast(res.reason, "err");
    }
    this.render();
  }

  private handleUse(id: string): void {
    const res = this.state.useConsumable(id);
    if (res.ok && res.item) {
      this.setToast(`Used ${res.item.name} (×${res.item.qty} left)`, "ok");
      this.cb.onItemConsumed(res);
    } else if (res.reason) {
      this.setToast(res.reason, "err");
    }
    this.render();
  }

  public render(): void {
    if (this.activeLayout === "mobile") {
      renderMobileInventoryDom(this.mountEl, this.state, this.mobileUi, {
        onSelectPane: (pane) => {
          this.mobileUi.pane = pane;
          this.mobileUi.sheetOpen = false;
          this.render();
        },
        onSelectCategory: (category: MobileBagCategory) => {
          this.mobileUi.category = category;
          if (category !== "acc") this.mobileUi.accSlotFilter = "all";
          this.mobileUi.sheetOpen = false;
          this.render();
        },
        onSelectGearLayer: (layer: PaperdollLayer) => {
          this.mobileUi.gearLayer = layer;
          this.mobileUi.sheetOpen = false;
          this.render();
        },
        onSelectAccSlotFilter: (slot: AccessorySlotId | "all") => {
          this.mobileUi.accSlotFilter = slot;
          this.mobileUi.sheetOpen = false;
          this.render();
        },
        onTapEmptyAccSlot: (slot: AccessorySlotId) => {
          this.mobileUi.pane = "bag";
          this.mobileUi.category = "acc";
          this.mobileUi.accSlotFilter = slot;
          this.mobileUi.sheetOpen = false;
          this.render();
        },
        onClearAllAccessories: () => this.handleClearAllAccessories(),
        onSelectBagItem: (id) => {
          this.state.selectBagItem(id);
          this.mobileUi.sheetOpen = true;
          this.render();
        },
        onSelectEquippedSlot: (slot) => {
          this.state.selectEquippedSlot(slot);
          this.mobileUi.sheetOpen = true;
          this.render();
        },
        onTapEmptySlot: (layer: PaperdollLayer) => {
          this.mobileUi.pane = "bag";
          this.mobileUi.category = layer === "costume" ? "style" : layer === "accessory" ? "acc" : "gear";
          this.mobileUi.accSlotFilter = "all";
          this.mobileUi.sheetOpen = false;
          this.render();
        },
        onEquipItem: (id) => this.handleEquip(id),
        onUnequipSlot: (slot) => this.handleUnequip(slot),
        onUseItem: (id) => this.handleUse(id),
        onOpenShop: () => {
          this.mobileUi.sheetOpen = false;
          this.cb.onOpenShop();
        },
        onSetSheetOpen: (open) => {
          this.mobileUi.sheetOpen = open;
          this.render();
        },
        onCloseModal: () => {
          this.mobileUi.sheetOpen = false;
          this.cb.onClose();
        },
      });
      return;
    }

    renderInventoryDom(this.mountEl, this.state, this.desktopUi, {
      onSelectTab: (tab) => {
        this.state.activeTab = tab;
        if (tab !== "accessory") this.desktopUi.accSlotFilter = "all";
        this.desktopUi.sheetOpen = false;
        this.render();
      },
      onSelectPortraitPane: (pane) => {
        this.desktopUi.portraitPane = pane;
        this.desktopUi.sheetOpen = false;
        this.render();
      },
      onSelectGearLayer: (layer: PaperdollLayer) => {
        this.desktopUi.gearLayer = layer;
        this.render();
      },
      onSelectAccSlotFilter: (slot: AccessorySlotId | "all") => {
        this.desktopUi.accSlotFilter = slot;
        this.render();
      },
      onTapEmptyAccSlot: (slot: AccessorySlotId) => {
        this.state.activeTab = "accessory";
        this.desktopUi.accSlotFilter = slot;
        this.desktopUi.portraitPane = "bag";
        this.desktopUi.sheetOpen = false;
        this.render();
      },
      onClearAllAccessories: () => this.handleClearAllAccessories(),
      onSetViewMode: (mode) => {
        this.desktopUi.viewMode = mode;
        this.render();
      },
      onSetSearchQuery: (query) => {
        this.desktopUi.searchQuery = query;
        this.render();
      },
      onSelectBagItem: (id) => {
        this.state.selectBagItem(id);
        this.desktopUi.sheetOpen = true;
        this.render();
      },
      onSelectEquippedSlot: (slot) => {
        this.state.selectEquippedSlot(slot);
        this.desktopUi.sheetOpen = true;
        this.render();
      },
      onEquipItem: (id) => this.handleEquip(id),
      onUnequipSlot: (slot) => this.handleUnequip(slot),
      onUseItem: (id) => this.handleUse(id),
      onOpenShop: () => {
        this.desktopUi.sheetOpen = false;
        this.cb.onOpenShop();
      },
      onSetSheetOpen: (open) => {
        this.desktopUi.sheetOpen = open;
        this.render();
      },
      onCloseModal: () => {
        this.desktopUi.sheetOpen = false;
        this.cb.onClose();
      },
    });
  }
}

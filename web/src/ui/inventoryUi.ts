/**
 * Slim Item Bag & Equipment UI Controller (`InventoryController`).
 *
 * Bridges `InventoryState` + `renderInventoryDom` with `ElswordHud` (live HP/MP/Character stats,
 * QuickSlots 1..6, and Cash Shop item delivery).
 */
import type { CashShopDeliveredBagItem } from "../cashshop/types";
import { renderInventoryDom, type InventoryUiState } from "../inventory/inventoryRenderer";
import { InventoryState } from "../inventory/inventoryState";
import type {
  ComputedCharacterStats,
  ConsumeMutationResult,
  EquipSlotId,
  InventoryItem,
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
  private ui: InventoryUiState = {
    portraitPane: "bag",
    gearLayer: "equip",
    viewMode: "grid",
    searchQuery: "",
    sheetOpen: false,
    toastMessage: "",
    toastKind: "info",
  };

  constructor(mountEl: HTMLElement, cb: InventoryCallbacks) {
    this.mountEl = mountEl;
    this.cb = cb;
    this.render();
    this.cb.onStatsChanged(this.state.computeStats());
    this.cb.onEquipmentChanged?.(this.state.getAllEquipped());
  }

  public addDeliveredItems(delivered: CashShopDeliveredBagItem[]): void {
    const added = this.state.addDeliveredItems(delivered);
    if (added.length > 0) {
      this.ui.portraitPane = "bag";
      this.ui.sheetOpen = false;
      this.ui.toastMessage =
        added.length === 1
          ? `Added ${added[0].name} to Bag — tap to Equip!`
          : `Added ${added.length} items to Bag — tap any item to Equip!`;
      this.ui.toastKind = "ok";
    }
    this.render();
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

  public render(): void {
    renderInventoryDom(this.mountEl, this.state, this.ui, {
      onSelectTab: (tab) => {
        this.state.activeTab = tab;
        this.ui.sheetOpen = false;
        this.render();
      },
      onSelectPortraitPane: (pane) => {
        this.ui.portraitPane = pane;
        this.ui.sheetOpen = false;
        this.render();
      },
      onSelectGearLayer: (layer) => {
        this.ui.gearLayer = layer;
        this.render();
      },
      onSetViewMode: (mode) => {
        this.ui.viewMode = mode;
        this.render();
      },
      onSetSearchQuery: (query) => {
        this.ui.searchQuery = query;
        this.render();
      },
      onSelectBagItem: (id) => {
        this.state.selectBagItem(id);
        this.ui.sheetOpen = true;
        this.render();
      },
      onSelectEquippedSlot: (slot) => {
        this.state.selectEquippedSlot(slot);
        this.ui.sheetOpen = true;
        this.render();
      },
      onEquipItem: (id) => {
        const res = this.state.equipItem(id);
        if (res.ok && res.equippedItem && res.stats) {
          if (res.layer) {
            this.ui.gearLayer = res.layer;
          }
          const swapMsg = res.swappedOutItem
            ? ` (returned ${res.swappedOutItem.name} to Bag)`
            : "";
          const layerTag = res.layer === "costume" ? "Costume" : "Equipment";
          const msg = `Equipped ${res.equippedItem.name} to ${layerTag}${swapMsg}!`;
          this.ui.toastMessage = msg;
          this.ui.toastKind = "ok";
          this.ui.sheetOpen = false;
          this.cb.onStatsChanged(res.stats);
          this.cb.onEquipmentChanged?.(this.state.getAllEquipped());
          this.cb.onLog(`[EQUIP] ${msg}`);
        } else if (res.reason) {
          this.ui.toastMessage = res.reason;
          this.ui.toastKind = "err";
        }
        this.render();
      },
      onUnequipSlot: (slot: EquipSlotId) => {
        const res = this.state.unequipSlot(slot);
        if (res.ok && res.unequippedItem && res.stats) {
          const msg = `Unequipped ${res.unequippedItem.name} → Returned to Bag.`;
          this.ui.toastMessage = msg;
          this.ui.toastKind = "info";
          this.ui.sheetOpen = false;
          this.cb.onStatsChanged(res.stats);
          this.cb.onEquipmentChanged?.(this.state.getAllEquipped());
          this.cb.onLog(`[EQUIP] ${msg}`);
        } else if (res.reason) {
          this.ui.toastMessage = res.reason;
          this.ui.toastKind = "err";
        }
        this.render();
      },
      onUseItem: (id) => {
        const res = this.state.useConsumable(id);
        if (res.ok && res.item) {
          this.ui.toastMessage = `Used ${res.item.name} (${res.item.qty} left).`;
          this.ui.toastKind = "ok";
          this.cb.onItemConsumed(res);
        } else if (res.reason) {
          this.ui.toastMessage = res.reason;
          this.ui.toastKind = "err";
        }
        this.render();
      },
      onOpenShop: () => {
        this.ui.sheetOpen = false;
        this.cb.onOpenShop();
      },
      onSetSheetOpen: (open) => {
        this.ui.sheetOpen = open;
        this.render();
      },
      onCloseModal: () => {
        this.ui.sheetOpen = false;
        this.cb.onClose();
      },
    });
  }
}

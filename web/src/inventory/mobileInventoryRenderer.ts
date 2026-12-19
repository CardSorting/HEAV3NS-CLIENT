/**
 * Mobile-First HoYoverse-Inspired Item Bag Adapter (`mobileInventoryRenderer.ts`).
 *
 * Delegates rendering to the unified mobile-first HoYoverse `renderInventoryDom` layout
 * (so Mobile Landscape, Tablet, and Desktop share one cohesive, zero-drift gacha wardrobe UI)
 * while preserving pure viewport detection and category filtering helpers.
 */
import {
  BAG_CATEGORY_TABS,
  renderInventoryDom,
  type BagCategoryTab,
  type InventoryDomActions,
  type InventoryUiState,
} from "./inventoryRenderer.ts";
import type { InventoryState } from "./inventoryState.ts";
import { isAccessorySlot, type InventoryItem } from "./types.ts";

export type MobileBagCategory = BagCategoryTab;
export type MobileInventoryUiState = InventoryUiState;
export type MobileInventoryActions = InventoryDomActions;

export const MOBILE_BAG_CATEGORIES = BAG_CATEGORY_TABS;

/** Pure viewport detector for dynamic Desktop ↔ Mobile Item Bag switching on window resize. */
export function isMobileInventoryViewport(
  width = typeof window !== "undefined" ? window.innerWidth : 1280,
  height = typeof window !== "undefined" ? window.innerHeight : 720,
  forceMobileClass = typeof document !== "undefined" && document.body.classList.contains("mobile-ui")
): boolean {
  return forceMobileClass || width <= 920 || height <= 540;
}

/** Strictly partitions wearable bag items into Costume, Acc, and Equip with zero overlap. */
export function filterMobileBagItems(
  items: InventoryItem[],
  category: MobileBagCategory
): InventoryItem[] {
  if (category === "equipped_costume" || category === "costume") {
    return items.filter((i) => i.tab === "costume");
  }
  if (category === "accessory") return items.filter((i) => isAccessorySlot(i.equipSlot));
  return items.filter((i) => i.tab === "equip" && !isAccessorySlot(i.equipSlot));
}

export function renderMobileInventoryDom(
  mountEl: HTMLElement,
  state: InventoryState,
  ui: MobileInventoryUiState,
  actions: MobileInventoryActions
): void {
  renderInventoryDom(mountEl, state, ui, actions);
}

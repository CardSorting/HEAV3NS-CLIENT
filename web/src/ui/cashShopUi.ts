/**
 * Slim Cash Shop UI Controller (`CashShopController`).
 *
 * Composes `CashShopItemFactory`, `CashShopState`, and `renderCashShopDom`,
 * supports Hero Filtering, Live 3D Try-On preview, 1-click Buy & Equip,
 * and delivers claimed Cash Locker items straight into `ElswordHud`'s live Item Bag.
 */
import { createDefaultCashShopFactory } from "../cashshop/cashShopFactory";
import { renderCashShopDom, type CashShopUiState } from "../cashshop/cashShopRenderer";
import { CashShopState } from "../cashshop/cashShopState";
import type { CashShopDeliveredBagItem, CashShopManifest } from "../cashshop/types";
import type { EquipSlotId, InventoryItem } from "../inventory/types";

export interface CashShopCallbacks {
  onDeliverToBag: (items: CashShopDeliveredBagItem[]) => void;
  onBuyAndEquip?: (items: CashShopDeliveredBagItem[]) => {
    addedCount: number;
    equippedCount: number;
    skippedReasons: string[];
  };
  onPreview3d?: (preview: Partial<Record<EquipSlotId, InventoryItem>> | null) => void;
  onLog: (msg: string) => void;
  onOpenBag: () => void;
  onClose: () => void;
}

export class CashShopController {
  private readonly mountEl: HTMLElement;
  private readonly cb: CashShopCallbacks;
  private state: CashShopState | null = null;
  private pendingHeroId = "elsword";
  private ui: CashShopUiState = {
    inspectorSheetOpen: false,
    buyQty: 1,
    giftRecipient: "",
    toastMessage: "",
    toastKind: "info",
    previewProductNo: null,
    peek3d: false,
  };

  constructor(mountEl: HTMLElement, cb: CashShopCallbacks) {
    this.mountEl = mountEl;
    this.cb = cb;
  }

  async load(baseUrl = "/staging/assets"): Promise<CashShopManifest> {
    const resp = await fetch(`${baseUrl}/cashshop_manifest.json`);
    if (!resp.ok) {
      throw new Error(`Failed to fetch cashshop_manifest.json (${resp.status})`);
    }
    const manifest = (await resp.json()) as CashShopManifest;
    const factory = createDefaultCashShopFactory();
    this.state = new CashShopState(manifest, factory, baseUrl);
    this.state.setActiveHero(this.pendingHeroId);
    this.render();
    return manifest;
  }

  public setActiveHero(heroId: string): void {
    this.pendingHeroId = heroId;
    this.clearPreview3d(false);
    if (this.state) {
      this.state.setActiveHero(heroId);
      this.render();
    }
  }

  public clearPreview3d(rerender = true): void {
    if (this.ui.previewProductNo !== null || this.ui.peek3d) {
      this.ui.previewProductNo = null;
      this.ui.peek3d = false;
      this.cb.onPreview3d?.(null);
      if (rerender) this.render();
    }
  }

  public getState(): CashShopState | null {
    return this.state;
  }

  private flashToast(msg: string, kind: "ok" | "err" | "info"): void {
    this.ui.toastMessage = msg;
    this.ui.toastKind = kind;
  }

  public render(): void {
    const st = this.state;
    if (!st) return;

    renderCashShopDom(this.mountEl, st, this.ui, {
      onSelectHeroFilter: (filter) => {
        st.setHeroFilter(filter);
        this.ui.buyQty = 1;
        this.ui.inspectorSheetOpen = false;
        this.render();
      },
      onSelectTab: (tab) => {
        st.setTab(tab);
        this.ui.buyQty = 1;
        this.ui.inspectorSheetOpen = false;
        this.render();
      },
      onSelectSubCategory: (catNo) => {
        st.setSubCategory(catNo);
        this.render();
      },
      onPageChange: (page) => {
        st.setPage(page);
        this.render();
      },
      onSearch: (q) => {
        st.setSearchQuery(q);
        this.render();
      },
      onSort: (mode) => {
        st.sortMode = mode;
        st.page = 1;
        this.render();
      },
      onSetView: (view) => {
        st.viewMode = view;
        this.ui.inspectorSheetOpen = false;
        this.render();
      },
      onSelectProduct: (productNo) => {
        st.selectedProductNo = productNo;
        this.ui.buyQty = 1;
        this.ui.inspectorSheetOpen = true;
        this.render();
      },
      onTogglePreview3d: (productNo) => {
        if (this.ui.previewProductNo === productNo) {
          this.ui.previewProductNo = null;
          this.ui.peek3d = false;
          this.cb.onPreview3d?.(null);
          this.flashToast("Restored equipped 3D character look.", "info");
          this.render();
          return;
        }
        const preview = st.buildPreviewOverlay(productNo);
        const item = st.getItem(productNo);
        if (!preview || !item) {
          this.flashToast("This item cannot be previewed on the active hero.", "err");
          this.render();
          return;
        }
        this.ui.previewProductNo = productNo;
        this.ui.peek3d = true;
        this.cb.onPreview3d?.(preview);
        this.flashToast(`Previewing ${item.spec.name} live in 3D!`, "ok");
        this.render();
      },
      onTogglePeek3d: () => {
        this.ui.peek3d = !this.ui.peek3d;
        this.render();
      },
      onClearPreview3d: () => {
        this.ui.previewProductNo = null;
        this.ui.peek3d = false;
        this.cb.onPreview3d?.(null);
        this.flashToast("Restored equipped 3D character look.", "info");
        this.render();
      },
      onToggleWishlist: (productNo) => {
        const added = st.toggleWishlist(productNo);
        const item = st.getItem(productNo);
        if (item) {
          this.flashToast(
            added ? `Added ${item.spec.name} to Wishlist.` : `Removed ${item.spec.name} from Wishlist.`,
            "info"
          );
        }
        this.render();
      },
      onAdjustBuyQty: (delta) => {
        this.ui.buyQty = Math.max(1, Math.min(20, this.ui.buyQty + delta));
        this.render();
      },
      onBuyNow: (productNo) => {
        const res = st.buyNow(productNo, this.ui.buyQty);
        if (res.ok && res.entries?.[0]) {
          const ord = res.entries[0];
          const msg = `Purchased ${ord.name} ×${ord.quantity} (${res.totalCost?.toLocaleString()} KC) → Sent to Cash Locker!`;
          this.flashToast(msg, "ok");
          this.cb.onLog(`[CASHSHOP] ${msg}`);
          this.ui.buyQty = 1;
        } else if (res.reason) {
          this.flashToast(res.reason, "err");
        }
        this.render();
      },
      onBuyAndEquip: (productNo) => {
        const res = st.buyAndClaimNow(productNo, 1);
        if (res.ok && res.deliveredItems && res.entry) {
          // Clear any temporary preview since we are permanently equipping the real purchased item(s)
          this.ui.previewProductNo = null;
          this.ui.peek3d = false;
          this.cb.onPreview3d?.(null);
          if (this.cb.onBuyAndEquip) {
            const eq = this.cb.onBuyAndEquip(res.deliveredItems);
            const msg =
              eq.equippedCount > 0
                ? `Purchased & Equipped ${res.entry.name} (${eq.equippedCount} piece${eq.equippedCount > 1 ? "s" : ""})!`
                : `Purchased ${res.entry.name} → Added to Item Bag!`;
            this.flashToast(msg, "ok");
            this.cb.onLog(`[CASHSHOP] ${msg}`);
          } else {
            this.cb.onDeliverToBag(res.deliveredItems);
            const msg = `Purchased ${res.entry.name} → Added to Item Bag!`;
            this.flashToast(msg, "ok");
            this.cb.onLog(`[CASHSHOP] ${msg}`);
          }
          this.ui.buyQty = 1;
        } else if (res.reason) {
          this.flashToast(res.reason, "err");
        }
        this.render();
      },
      onAddToCart: (productNo) => {
        if (st.addToCart(productNo, this.ui.buyQty)) {
          const item = st.getItem(productNo);
          this.flashToast(`Added ${item?.spec.name ?? "item"} ×${this.ui.buyQty} to Cart.`, "info");
          this.ui.buyQty = 1;
          this.render();
        }
      },
      onUpdateCartQty: (productNo, delta) => {
        st.updateCartQty(productNo, delta);
        this.render();
      },
      onRemoveFromCart: (productNo) => {
        st.removeFromCart(productNo);
        this.render();
      },
      onCheckoutCart: () => {
        const res = st.checkoutCart();
        if (res.ok) {
          const msg = `Checked out ${res.entries?.length ?? 0} order(s) for ${res.totalCost?.toLocaleString()} KC → Cash Locker!`;
          this.flashToast(msg, "ok");
          this.cb.onLog(`[CASHSHOP] ${msg}`);
          st.viewMode = "locker";
        } else if (res.reason) {
          this.flashToast(res.reason, "err");
        }
        this.render();
      },
      onGiftInput: (recipient) => {
        this.ui.giftRecipient = recipient;
      },
      onSendGift: (productNo) => {
        const res = st.giftProduct(productNo, this.ui.giftRecipient);
        if (res.ok) {
          const item = st.getItem(productNo);
          const msg = `Gifted ${item?.spec.name ?? "item"} to ${this.ui.giftRecipient.trim()} (${res.totalCost?.toLocaleString()} KC)!`;
          this.flashToast(msg, "ok");
          this.cb.onLog(`[CASHSHOP] ${msg}`);
          this.ui.giftRecipient = "";
        } else if (res.reason) {
          this.flashToast(res.reason, "err");
        }
        this.render();
      },
      onClaimLocker: (entryId) => {
        const res = st.claimLockerEntry(entryId);
        if (res.ok && res.deliveredItems) {
          this.cb.onDeliverToBag(res.deliveredItems);
          const msg = res.summaryMessage ?? "Claimed item into Item Bag!";
          this.flashToast(msg, "ok");
          this.cb.onLog(`[CASHSHOP] ${msg}`);
        } else if (res.reason) {
          this.flashToast(res.reason, "err");
        }
        this.render();
      },
      onClaimAllLocker: () => {
        const results = st.claimAllLocker();
        const delivered = results.flatMap((r) => (r.ok && r.deliveredItems ? r.deliveredItems : []));
        if (delivered.length > 0) {
          this.cb.onDeliverToBag(delivered);
          const msg = `Claimed ${delivered.length} item(s) from Cash Locker into Item Bag!`;
          this.flashToast(msg, "ok");
          this.cb.onLog(`[CASHSHOP] ${msg}`);
        }
        this.render();
      },
      onTopUp: () => {
        const next = st.topUpKChing(10_000);
        this.flashToast(`Recharged +10,000 K-Ching (Balance: ${next.toLocaleString()} KC).`, "ok");
        this.render();
      },
      onOpenBag: () => {
        this.clearPreview3d(false);
        this.ui.inspectorSheetOpen = false;
        this.cb.onOpenBag();
      },
      onSetInspectorSheetOpen: (open) => {
        this.ui.inspectorSheetOpen = open;
        this.render();
      },
      onCloseModal: () => {
        this.clearPreview3d(false);
        this.ui.inspectorSheetOpen = false;
        this.cb.onClose();
      },
    });
  }
}

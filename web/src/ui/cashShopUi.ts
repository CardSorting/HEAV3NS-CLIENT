/**
 * Slim Cash Shop UI Controller (`CashShopController`).
 *
 * Composes `CashShopItemFactory`, `CashShopState`, and `renderCashShopDom`,
 * and delivers claimed Cash Locker items straight into `ElswordHud`'s live Item Bag.
 */
import { createDefaultCashShopFactory } from "../cashshop/cashShopFactory";
import { renderCashShopDom, type CashShopUiState } from "../cashshop/cashShopRenderer";
import { CashShopState } from "../cashshop/cashShopState";
import type { CashShopDeliveredBagItem, CashShopManifest } from "../cashshop/types";

export interface CashShopCallbacks {
  onDeliverToBag: (items: CashShopDeliveredBagItem[]) => void;
  onLog: (msg: string) => void;
  onOpenBag: () => void;
  onClose: () => void;
}

export class CashShopController {
  private readonly mountEl: HTMLElement;
  private readonly cb: CashShopCallbacks;
  private state: CashShopState | null = null;
  private ui: CashShopUiState = {
    inspectorSheetOpen: false,
    buyQty: 1,
    giftRecipient: "",
    toastMessage: "",
    toastKind: "info",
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
    this.render();
    return manifest;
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
      onSearch: (q) => {
        st.searchQuery = q;
        st.viewMode = "browse";
        this.render();
      },
      onSort: (mode) => {
        st.sortMode = mode;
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
        this.ui.inspectorSheetOpen = false;
        this.cb.onOpenBag();
      },
      onSetInspectorSheetOpen: (open) => {
        this.ui.inspectorSheetOpen = open;
        this.render();
      },
      onCloseModal: () => {
        this.ui.inspectorSheetOpen = false;
        this.cb.onClose();
      },
    });
  }
}

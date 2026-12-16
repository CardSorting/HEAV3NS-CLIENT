/**
 * Adaptive Mobile-First + Desktop Frosted Glass Cash Shop DOM Renderer (`renderCashShopDom`).
 *
 * Enforces every mobile & desktop layout invariant:
 *   - Synchronous scroll-position preservation across every click/filter/buy/claim mutation.
 *   - Zero horizontal overflow on Mobile Landscape (844x390), Portrait (390x844), and Desktop (1440x800).
 *   - Landscape / Desktop (>= 620px): Split product grid + live Inspector pane.
 *   - Portrait (< 620px): Full-width product grid + frosted slide-up Inspector bottom sheet.
 *   - Integrated Browse, Shopping Cart, and authentic Elsword Cash Locker views.
 */
import { CASHSHOP_TABS, type CashShopState } from "./cashShopState";
import type { CashShopMainTab, CashShopSortMode, CashShopViewMode } from "./types";

export interface CashShopUiState {
  inspectorSheetOpen: boolean;
  buyQty: number;
  giftRecipient: string;
  toastMessage: string;
  toastKind: "ok" | "err" | "info";
}

export interface CashShopDomActions {
  onSelectTab: (tab: CashShopMainTab) => void;
  onSelectSubCategory: (catNo: number) => void;
  onSearch: (q: string) => void;
  onSort: (mode: CashShopSortMode) => void;
  onSetView: (view: CashShopViewMode) => void;
  onSelectProduct: (productNo: number) => void;
  onToggleWishlist: (productNo: number) => void;
  onAdjustBuyQty: (delta: number) => void;
  onBuyNow: (productNo: number) => void;
  onAddToCart: (productNo: number) => void;
  onUpdateCartQty: (productNo: number, delta: number) => void;
  onRemoveFromCart: (productNo: number) => void;
  onCheckoutCart: () => void;
  onGiftInput: (recipient: string) => void;
  onSendGift: (productNo: number) => void;
  onClaimLocker: (entryId: string) => void;
  onClaimAllLocker: () => void;
  onTopUp: () => void;
  onOpenBag: () => void;
  onSetInspectorSheetOpen: (open: boolean) => void;
  onCloseModal: () => void;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderCashShopDom(
  mountEl: HTMLElement,
  state: CashShopState,
  ui: CashShopUiState,
  actions: CashShopDomActions
): void {
  const prevGridScroll = mountEl.querySelector<HTMLElement>(".cs-main-scroll")?.scrollTop ?? 0;
  const prevInspScroll = mountEl.querySelector<HTMLElement>(".cs-insp-scroll")?.scrollTop ?? 0;
  const prevSearchEl = mountEl.querySelector<HTMLInputElement>("#cs-search-input");
  const searchWasFocused = Boolean(prevSearchEl && document.activeElement === prevSearchEl);
  const searchSelStart = prevSearchEl?.selectionStart ?? null;

  const cartCount = state.getCartCount();
  const unclaimedCount = state.getUnclaimedLockerCount();
  const visibleItems = state.queryVisibleItems();
  const subCats = state.getSubCategoriesForTab();
  const selItem = state.getSelectedItem();

  const tabsHtml = CASHSHOP_TABS.map((t) => {
    const active = state.viewMode === "browse" && state.activeTab === t.id ? " active" : "";
    return `<button type="button" class="cs-tab-pill${active}" data-cs-tab="${t.id}">${t.label}</button>`;
  }).join("");

  const subCatsHtml =
    state.viewMode === "browse" && !state.searchQuery.trim() && subCats.length > 1
      ? `<div class="cs-subcats">
          <button type="button" class="cs-sub-pill${state.activeSubCategory === 0 ? " active" : ""}" data-cs-sub="0">All</button>
          ${subCats
            .map(
              (sc) =>
                `<button type="button" class="cs-sub-pill${state.activeSubCategory === sc.categoryNo ? " active" : ""}" data-cs-sub="${sc.categoryNo}">${escapeHtml(sc.label)}</button>`
            )
            .join("")}
        </div>`
      : "";

  let mainContentHtml = "";
  if (state.viewMode === "cart") {
    const rows = state.getCart();
    const total = state.getCartTotal();
    const canAfford = state.balance >= total && rows.length > 0;
    mainContentHtml =
      rows.length === 0
        ? `<div class="cs-empty-state">
            <div class="cs-empty-ico">🛒</div>
            <div class="cs-empty-title">Your Cash Shop Cart is Empty</div>
            <div class="cs-empty-sub">Browse Fashion, Accessories, Usables, Packages, or Pets &amp; Mounts to add items.</div>
            <button type="button" class="cs-btn-gold" data-cs-view="browse">Browse Catalog</button>
          </div>`
        : `<div class="cs-list-wrap">
            <div class="cs-list-head">
              <span>Shopping Cart (${cartCount} items)</span>
              <span class="cs-list-total">Total: <b>${total.toLocaleString()} KC</b></span>
            </div>
            ${rows
              .map(
                ({ entry, item }) => `<div class="cs-cart-row">
                  <img class="cs-row-ico" src="${item.iconUrl}" alt="${escapeHtml(item.spec.name)}" />
                  <div class="cs-row-info">
                    <div class="cs-row-name">${escapeHtml(item.spec.name)}</div>
                    <div class="cs-row-meta">${escapeHtml(item.spec.categoryLabel)} · ${item.spec.salePrice.toLocaleString()} KC each</div>
                  </div>
                  <div class="cs-row-qty">
                    <button type="button" class="cs-mini-step" data-cart-dec="${entry.productNo}">−</button>
                    <span>${entry.quantity}</span>
                    <button type="button" class="cs-mini-step" data-cart-inc="${entry.productNo}">+</button>
                  </div>
                  <div class="cs-row-price">${(item.spec.salePrice * entry.quantity).toLocaleString()} KC</div>
                  <button type="button" class="cs-row-del" data-cart-del="${entry.productNo}" aria-label="Remove">✕</button>
                </div>`
              )
              .join("")}
            <div class="cs-cart-footer">
              <button type="button" class="cs-btn-sec" data-cs-view="browse">Continue Shopping</button>
              <button type="button" class="cs-btn-gold" data-action="checkout" ${canAfford ? "" : "disabled"}>
                Checkout (${total.toLocaleString()} KC)
              </button>
            </div>
          </div>`;
  } else if (state.viewMode === "locker") {
    const entries = state.getLockerEntries();
    mainContentHtml =
      entries.length === 0
        ? `<div class="cs-empty-state">
            <div class="cs-empty-ico">📦</div>
            <div class="cs-empty-title">Cash Locker is Empty</div>
            <div class="cs-empty-sub">Purchased items arrive here (just like Elsword's Cash Locker) ready to claim into your Item Bag.</div>
            <button type="button" class="cs-btn-gold" data-cs-view="browse">Browse Cash Shop</button>
          </div>`
        : `<div class="cs-list-wrap">
            <div class="cs-list-head">
              <span>Cash Locker (${unclaimedCount} unclaimed / ${entries.length} orders)</span>
              <div class="cs-locker-head-acts">
                ${
                  unclaimedCount > 0
                    ? `<button type="button" class="cs-btn-gold sm" data-action="claim-all">Claim All to Bag</button>`
                    : ""
                }
                <button type="button" class="cs-btn-sec sm" data-action="open-bag">Open Bag (I)</button>
              </div>
            </div>
            ${entries
              .map(
                (e) => `<div class="cs-locker-row${e.claimed ? " claimed" : ""}">
                  <img class="cs-row-ico" src="${e.iconUrl}" alt="${escapeHtml(e.name)}" />
                  <div class="cs-row-info">
                    <div class="cs-row-name">${escapeHtml(e.name)} <span class="cs-qty-tag">×${e.quantity}</span></div>
                    <div class="cs-row-meta">Order #${e.transNo} · ${escapeHtml(e.categoryLabel)} · Paid ${e.paidPrice.toLocaleString()} KC</div>
                  </div>
                  ${
                    e.claimed
                      ? `<span class="cs-claimed-pill">In Bag ✓</span>`
                      : `<button type="button" class="cs-btn-green sm" data-claim-id="${e.entryId}">Claim to Bag</button>`
                  }
                </div>`
              )
              .join("")}
          </div>`;
  } else {
    mainContentHtml =
      visibleItems.length === 0
        ? `<div class="cs-empty-state">
            <div class="cs-empty-ico">🔍</div>
            <div class="cs-empty-title">No Matching Cash Shop Items</div>
            <div class="cs-empty-sub">Try a different search term or switch category tabs.</div>
          </div>`
        : `<div class="cs-grid">
            ${visibleItems
              .map((item) => {
                const s = item.spec;
                const isSel = s.productNo === state.selectedProductNo;
                const wished = state.isWishlisted(s.productNo);
                return `<div
                  class="cs-card${isSel ? " selected" : ""}"
                  data-cs-product="${s.productNo}"
                  role="button"
                  tabindex="0"
                >
                  <div class="cs-card-top">
                    <div class="cs-card-ico-wrap">
                      <img src="${item.iconUrl}" alt="${escapeHtml(s.name)}" loading="lazy" />
                      ${s.isHot ? `<span class="cs-tag hot">HOT</span>` : s.isNew ? `<span class="cs-tag new">NEW</span>` : ""}
                      ${s.packageItems.length > 0 ? `<span class="cs-tag pkg">PKG</span>` : ""}
                    </div>
                    <button
                      type="button"
                      class="cs-wish-btn${wished ? " wished" : ""}"
                      data-wish="${s.productNo}"
                      aria-label="Toggle wishlist"
                    >${wished ? "♥" : "♡"}</button>
                  </div>
                  <div class="cs-card-name">${escapeHtml(s.name)}</div>
                  <div class="cs-card-foot">
                    <span class="cs-card-cat">${escapeHtml(s.categoryLabel)}</span>
                    <span class="cs-card-price">${s.salePrice.toLocaleString()} <em>KC</em></span>
                  </div>
                </div>`;
              })
              .join("")}
          </div>`;
  }

  let inspectorHtml = "";
  if (selItem) {
    const s = selItem.spec;
    const h = selItem.handler;
    const qty = Math.max(1, ui.buyQty);
    const totalPrice = s.salePrice * qty;
    const canBuy = state.balance >= totalPrice;
    const pkgHtml =
      s.packageItems.length > 0
        ? `<div class="cs-pkg-box">
            <div class="cs-pkg-title">Package Contents (${s.packageItems.length} items)</div>
            <ul>${s.packageItems.map((c) => `<li>${escapeHtml(c.name)}</li>`).join("")}</ul>
          </div>`
        : "";

    inspectorHtml = `
      <div class="cs-sheet-grab" aria-hidden="true"><span></span></div>
      <div class="cs-insp-head">
        <div class="cs-insp-ico">
          <img src="${selItem.iconUrl}" alt="${escapeHtml(s.name)}" />
        </div>
        <div class="cs-insp-title-col">
          <div class="cs-insp-name">${escapeHtml(s.name)}</div>
          <div class="cs-insp-badges">
            <span class="cs-badge arch ${h.archetype}">${h.badgeLabel}</span>
            <span class="cs-badge sub">${escapeHtml(s.categoryLabel)}</span>
            ${s.period === 0 ? `<span class="cs-badge perm">Permanent</span>` : `<span class="cs-badge perm">${s.period}d</span>`}
          </div>
        </div>
        <button type="button" class="cs-sheet-close" data-action="close-sheet" aria-label="Close item details">✕</button>
      </div>

      <div class="cs-insp-scroll">
        <div class="cs-price-banner">
          <div>
            <span class="cs-price-lbl">Price</span>
            <div class="cs-price-val">${totalPrice.toLocaleString()} <em>K-Ching</em></div>
          </div>
          <div class="cs-qty-stepper">
            <button type="button" class="cs-mini-step" data-qty-delta="-1" ${qty <= 1 ? "disabled" : ""}>−</button>
            <b>×${qty}</b>
            <button type="button" class="cs-mini-step" data-qty-delta="1" ${qty >= 20 ? "disabled" : ""}>+</button>
          </div>
        </div>

        <div class="cs-buy-actions">
          <button type="button" class="cs-btn-gold" data-buy-now="${s.productNo}" ${canBuy ? "" : "disabled"}>
            Buy Now (${totalPrice.toLocaleString()} KC)
          </button>
          <button type="button" class="cs-btn-sec" data-add-cart="${s.productNo}">
            + Cart
          </button>
        </div>

        <div class="cs-delivery-hint">${escapeHtml(h.deliveryHint)}</div>
        <div class="cs-desc-card">${escapeHtml(s.description)}</div>
        ${pkgHtml}

        ${
          s.enableGift
            ? `<div class="cs-gift-box">
                <div class="cs-gift-lbl">Send as Gift</div>
                <div class="cs-gift-row">
                  <input id="cs-gift-input" type="text" placeholder="Recipient character name..." value="${escapeHtml(ui.giftRecipient)}" />
                  <button type="button" class="cs-btn-sec sm" data-send-gift="${s.productNo}">Gift</button>
                </div>
              </div>`
            : ""
        }
      </div>
    `;
  }

  const toastHtml = ui.toastMessage
    ? `<div class="cs-toast ${ui.toastKind}">${escapeHtml(ui.toastMessage)}</div>`
    : "";

  mountEl.innerHTML = `<div class="cs-shell${ui.inspectorSheetOpen && state.viewMode === "browse" ? " sheet-open" : ""}">
    <header class="cs-header">
      <div class="cs-brand">
        <img src="/staging/assets/ui/menu_shop.png" alt="Cash Shop" />
        <div>
          <div class="cs-brand-title">ELSWORD CASH SHOP</div>
          <div class="cs-brand-sub">${state.items.length} Curated · ${state.manifest.total_production_products.toLocaleString()} Prod Catalog</div>
        </div>
      </div>
      <div class="cs-head-right">
        <div class="cs-wallet-pill" title="K-Ching Balance">
          <span class="cs-kc-ico">◆</span>
          <b id="cs-balance-val">${state.balance.toLocaleString()}</b>
          <span class="cs-kc-unit">KC</span>
          <button type="button" class="cs-topup-btn" data-action="topup" title="Recharge +10,000 K-Ching (Sandbox)">+</button>
        </div>
        <button type="button" class="cs-head-pill${state.viewMode === "cart" ? " active" : ""}" data-cs-view="cart">
          🛒 <span id="cs-cart-count">${cartCount}</span>
        </button>
        <button type="button" class="cs-head-pill${state.viewMode === "locker" ? " active" : ""}" data-cs-view="locker">
          📦 <span id="cs-locker-count">${unclaimedCount}</span>
        </button>
        <button type="button" class="cs-close-btn" data-action="close" aria-label="Close Cash Shop">✕</button>
      </div>
    </header>

    <div class="cs-toolbar">
      <div class="cs-tabs-scroll">${tabsHtml}</div>
      <div class="cs-search-wrap">
        <input
          id="cs-search-input"
          type="search"
          placeholder="Search items..."
          value="${escapeHtml(state.searchQuery)}"
          aria-label="Search Cash Shop items"
        />
        <select id="cs-sort-select" aria-label="Sort Cash Shop items">
          <option value="featured"${state.sortMode === "featured" ? " selected" : ""}>Featured</option>
          <option value="price_asc"${state.sortMode === "price_asc" ? " selected" : ""}>Price ↑</option>
          <option value="price_desc"${state.sortMode === "price_desc" ? " selected" : ""}>Price ↓</option>
          <option value="name"${state.sortMode === "name" ? " selected" : ""}>A–Z</option>
        </select>
      </div>
    </div>

    ${toastHtml}

    <div class="cs-body${state.viewMode !== "browse" ? " full-width" : ""}">
      <div class="cs-main-col">
        ${subCatsHtml}
        <div class="cs-main-scroll">${mainContentHtml}</div>
      </div>
      ${
        state.viewMode === "browse"
          ? `<div class="cs-sheet-backdrop" data-action="close-sheet"></div>
             <aside class="cs-inspector" aria-label="Cash Shop Item Details">${inspectorHtml}</aside>`
          : ""
      }
    </div>
  </div>`;

  // Preserve exact scroll & search caret synchronously
  const newGridScroll = mountEl.querySelector<HTMLElement>(".cs-main-scroll");
  if (newGridScroll) newGridScroll.scrollTop = prevGridScroll;
  const newInspScroll = mountEl.querySelector<HTMLElement>(".cs-insp-scroll");
  if (newInspScroll) newInspScroll.scrollTop = prevInspScroll;
  const newSearchEl = mountEl.querySelector<HTMLInputElement>("#cs-search-input");
  if (searchWasFocused && newSearchEl) {
    newSearchEl.focus();
    if (searchSelStart !== null) {
      newSearchEl.setSelectionRange(searchSelStart, searchSelStart);
    }
  }

  // Bind declarative event handlers
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cs-tab]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onSelectTab(btn.dataset.csTab as CashShopMainTab);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cs-sub]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onSelectSubCategory(Number(btn.dataset.csSub ?? "0"));
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cs-view]").forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.csView as CashShopViewMode;
      actions.onSetView(state.viewMode === target && target !== "browse" ? "browse" : target);
    };
  });
  newSearchEl?.addEventListener("input", () => actions.onSearch(newSearchEl.value));
  mountEl.querySelector<HTMLSelectElement>("#cs-sort-select")?.addEventListener("change", (e) => {
    actions.onSort((e.target as HTMLSelectElement).value as CashShopSortMode);
  });

  mountEl.querySelectorAll<HTMLElement>("[data-cs-product]").forEach((card) => {
    card.onclick = (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      actions.onSelectProduct(Number(card.dataset.csProduct));
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-wish]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onToggleWishlist(Number(btn.dataset.wish));
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-qty-delta]").forEach((btn) => {
    btn.onclick = () => actions.onAdjustBuyQty(Number(btn.dataset.qtyDelta));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-buy-now]").forEach((btn) => {
    btn.onclick = () => actions.onBuyNow(Number(btn.dataset.buyNow));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-add-cart]").forEach((btn) => {
    btn.onclick = () => actions.onAddToCart(Number(btn.dataset.addCart));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cart-dec]").forEach((btn) => {
    btn.onclick = () => actions.onUpdateCartQty(Number(btn.dataset.cartDec), -1);
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cart-inc]").forEach((btn) => {
    btn.onclick = () => actions.onUpdateCartQty(Number(btn.dataset.cartInc), 1);
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cart-del]").forEach((btn) => {
    btn.onclick = () => actions.onRemoveFromCart(Number(btn.dataset.cartDel));
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="checkout"]')?.addEventListener("click", actions.onCheckoutCart);

  const giftInput = mountEl.querySelector<HTMLInputElement>("#cs-gift-input");
  giftInput?.addEventListener("input", () => actions.onGiftInput(giftInput.value));
  mountEl.querySelectorAll<HTMLButtonElement>("[data-send-gift]").forEach((btn) => {
    btn.onclick = () => actions.onSendGift(Number(btn.dataset.sendGift));
  });

  mountEl.querySelectorAll<HTMLButtonElement>("[data-claim-id]").forEach((btn) => {
    btn.onclick = () => actions.onClaimLocker(btn.dataset.claimId ?? "");
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="claim-all"]')?.addEventListener("click", actions.onClaimAllLocker);
  mountEl.querySelector<HTMLButtonElement>('[data-action="open-bag"]')?.addEventListener("click", actions.onOpenBag);
  mountEl.querySelector<HTMLButtonElement>('[data-action="topup"]')?.addEventListener("click", actions.onTopUp);
  mountEl.querySelectorAll<HTMLElement>('[data-action="close-sheet"]').forEach((el) => {
    el.onclick = () => actions.onSetInspectorSheetOpen(false);
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="close"]')?.addEventListener("click", actions.onCloseModal);
}

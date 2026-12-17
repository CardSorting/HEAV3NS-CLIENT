/**
 * Adaptive Mobile-First + Desktop Frosted Glass Cash Shop DOM Renderer (`renderCashShopDom`).
 *
 * Enforces every mobile & desktop layout invariant:
 *   - Synchronous scroll-position preservation across every click/filter/buy/claim mutation.
 *   - Hero Filter Bar (`My Hero` default + `All` + all 8 heroes) with per-hero counts.
 *   - Fast 36-card Pagination so 5,800+ multi-hero Cash Shop items render at 60 FPS on mobile & desktop.
 *   - Live 3D Try-On preview + 1-click Buy & Equip + Shopping Cart + Cash Locker views.
 */
import {
  CASHSHOP_HERO_LABELS,
  CASHSHOP_HERO_ORDER,
  CASHSHOP_TABS,
  type CashShopState,
} from "./cashShopState";
import type {
  CashShopHeroFilter,
  CashShopMainTab,
  CashShopSortMode,
  CashShopViewMode,
} from "./types";

export interface CashShopUiState {
  inspectorSheetOpen: boolean;
  buyQty: number;
  giftRecipient: string;
  toastMessage: string;
  toastKind: "ok" | "err" | "info";
  previewProductNo: number | null;
  peek3d: boolean;
}

export interface CashShopDomActions {
  onSelectHeroFilter: (filter: CashShopHeroFilter) => void;
  onSelectTab: (tab: CashShopMainTab) => void;
  onSelectSubCategory: (catNo: number) => void;
  onPageChange: (page: number) => void;
  onSearch: (q: string) => void;
  onSort: (mode: CashShopSortMode) => void;
  onSetView: (view: CashShopViewMode) => void;
  onSelectProduct: (productNo: number) => void;
  onTogglePreview3d: (productNo: number) => void;
  onTogglePeek3d: () => void;
  onClearPreview3d: () => void;
  onToggleWishlist: (productNo: number) => void;
  onAdjustBuyQty: (delta: number) => void;
  onBuyNow: (productNo: number) => void;
  onBuyAndEquip: (productNo: number) => void;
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
  const pageData = state.queryPage();
  const visibleItems = pageData.items;
  const subCats = state.getSubCategoriesForTab();
  const selItem = state.getSelectedItem();
  const activeHeroName = CASHSHOP_HERO_LABELS[state.activeHeroId] ?? state.activeHeroId;

  const tabsHtml = CASHSHOP_TABS.map((t) => {
    const active = state.viewMode === "browse" && state.activeTab === t.id ? " active" : "";
    return `<button type="button" class="cs-tab-pill${active}" data-cs-tab="${t.id}">${t.label}</button>`;
  }).join("");

  const heroBarHtml =
    state.viewMode === "browse"
      ? `<div class="cs-hero-bar" role="tablist" aria-label="Filter Cash Shop by Hero">
          <button type="button" class="cs-hero-pill${state.heroFilter === "active" ? " active" : ""}" data-cs-hero="active">
            ★ ${escapeHtml(activeHeroName)}
          </button>
          <button type="button" class="cs-hero-pill${state.heroFilter === "all" ? " active" : ""}" data-cs-hero="all">
            All (${state.items.length.toLocaleString()})
          </button>
          ${CASHSHOP_HERO_ORDER.map((hid) => {
            const cnt = state.getCountForHero(hid);
            const active = state.heroFilter === hid ? " active" : "";
            return `<button type="button" class="cs-hero-pill${active}" data-cs-hero="${hid}">
              ${escapeHtml(CASHSHOP_HERO_LABELS[hid] ?? hid)} <em>${cnt}</em>
            </button>`;
          }).join("")}
        </div>`
      : "";

  const subCatsHtml =
    state.viewMode === "browse" && !state.searchQuery.trim() && subCats.length > 1
      ? `<div class="cs-subcats">
          <button type="button" class="cs-sub-pill${state.activeSubCategory === 0 ? " active" : ""}" data-cs-sub="0">All (${pageData.total.toLocaleString()})</button>
          ${subCats
            .map(
              (sc) =>
                `<button type="button" class="cs-sub-pill${state.activeSubCategory === sc.categoryNo ? " active" : ""}" data-cs-sub="${sc.categoryNo}">${escapeHtml(sc.label)}</button>`
            )
            .join("")}
        </div>`
      : "";

  const previewBannerHtml =
    ui.previewProductNo !== null
      ? (() => {
          const pi = state.getItem(ui.previewProductNo);
          const canAffordPrev = pi ? state.balance >= pi.spec.salePrice : false;
          return `<div class="cs-preview-banner">
            <span class="cs-preview-label">👁 Live 3D Try-On: <b>${escapeHtml(pi?.spec.name ?? "Costume Preview")}</b></span>
            <div class="cs-preview-acts">
              ${
                ui.peek3d && pi
                  ? `<button type="button" class="cs-btn-gold sm" data-buy-equip="${pi.spec.productNo}" ${canAffordPrev ? "" : "disabled"}>⚡ Buy &amp; Equip (${pi.spec.salePrice.toLocaleString()} KC)</button>`
                  : ""
              }
              <button type="button" class="cs-btn-sec sm" data-action="toggle-peek">${ui.peek3d ? "← Back to Shop" : "👀 View Character"}</button>
              <button type="button" class="cs-btn-sec sm" data-action="clear-preview">↺ Reset</button>
            </div>
          </div>`;
        })()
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
            <div class="cs-empty-sub">Browse Fashion, Accessories, Packages, Usables, or Pets &amp; Mounts to add items.</div>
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
    const pagerHtml =
      pageData.totalPages > 1
        ? `<div class="cs-pager">
            <button type="button" class="cs-btn-sec sm" data-cs-page="${pageData.page - 1}" ${pageData.page <= 1 ? "disabled" : ""}>‹ Prev</button>
            <span class="cs-pager-info">Page <b>${pageData.page}</b> / ${pageData.totalPages} · ${pageData.total.toLocaleString()} items</span>
            <button type="button" class="cs-btn-sec sm" data-cs-page="${pageData.page + 1}" ${pageData.page >= pageData.totalPages ? "disabled" : ""}>Next ›</button>
          </div>`
        : "";

    mainContentHtml =
      visibleItems.length === 0
        ? `<div class="cs-empty-state">
            <div class="cs-empty-ico">🔍</div>
            <div class="cs-empty-title">No Matching Cash Shop Items</div>
            <div class="cs-empty-sub">Try a different hero filter, search term, or category tab.</div>
          </div>`
        : `<div class="cs-grid">
            ${visibleItems
              .map((item) => {
                const s = item.spec;
                const isSel = s.productNo === state.selectedProductNo;
                const isPrev = s.productNo === ui.previewProductNo;
                const wished = state.isWishlisted(s.productNo);
                const itemHero = state.getItemHeroId(item);
                const heroChip =
                  state.heroFilter === "all" && itemHero !== "all"
                    ? `<span class="cs-tag hero">${escapeHtml(CASHSHOP_HERO_LABELS[itemHero] ?? itemHero)}</span>`
                    : "";
                return `<div
                  class="cs-card${isSel ? " selected" : ""}${isPrev ? " previewing" : ""}"
                  data-cs-product="${s.productNo}"
                  role="button"
                  tabindex="0"
                >
                  <div class="cs-card-top">
                    <div class="cs-card-ico-wrap">
                      <img src="${item.iconUrl}" alt="${escapeHtml(s.name)}" loading="lazy" />
                      ${s.hasSpecialFx ? `<span class="cs-tag fx">FX</span>` : s.isHot ? `<span class="cs-tag hot">HOT</span>` : s.isNew ? `<span class="cs-tag new">NEW</span>` : ""}
                      ${s.packageItems.length > 0 ? `<span class="cs-tag pkg">PKG</span>` : s.has3dMesh ? `<span class="cs-tag mesh3d">3D</span>` : ""}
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
                    <span class="cs-card-cat">${heroChip}${escapeHtml(s.categoryLabel)}</span>
                    <span class="cs-card-price">${s.salePrice.toLocaleString()} <em>KC</em></span>
                  </div>
                </div>`;
              })
              .join("")}
          </div>
          ${pagerHtml}`;
  }

  let inspectorHtml = "";
  if (selItem) {
    const s = selItem.spec;
    const h = selItem.handler;
    const qty = Math.max(1, ui.buyQty);
    const totalPrice = s.salePrice * qty;
    const canBuy = state.balance >= totalPrice;
    const itemHeroId = state.getItemHeroId(selItem);
    const itemHeroName = CASHSHOP_HERO_LABELS[itemHeroId] ?? itemHeroId;
    const compatibleWithActive = state.isItemCompatibleWithActiveHero(selItem);
    const canTryOn =
      compatibleWithActive &&
      Boolean(s.has3dMesh) &&
      (h.archetype === "costume" || h.archetype === "accessory" || h.archetype === "package");
    const isPreviewing = ui.previewProductNo === s.productNo;

    const pkgHtml =
      s.packageItems.length > 0
        ? `<div class="cs-pkg-box">
            <div class="cs-pkg-title">Package Contents (${s.packageItems.length} items)</div>
            <ul>${s.packageItems.map((c) => `<li>${escapeHtml(c.name)}</li>`).join("")}</ul>
          </div>`
        : "";

    const compatNoteHtml =
      !compatibleWithActive && (h.archetype === "costume" || h.archetype === "accessory" || h.archetype === "package")
        ? `<div class="cs-compat-note">For <b>${escapeHtml(itemHeroName)}</b> — switch to ${escapeHtml(itemHeroName)} in Lobby to try on or equip in 3D.</div>`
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
            <span class="cs-badge sub">${escapeHtml(itemHeroName)}</span>
            <span class="cs-badge sub">${escapeHtml(s.categoryLabel)}</span>
            ${s.has3dMesh ? `<span class="cs-badge mesh3d">3D MESH</span>` : ""}
            ${s.hasSpecialFx ? `<span class="cs-badge fx">FX GLOW</span>` : ""}
            ${s.period === 0 ? `<span class="cs-badge perm">Permanent</span>` : `<span class="cs-badge perm">${s.period}d</span>`}
          </div>
        </div>
        <button type="button" class="cs-sheet-close" data-action="close-sheet" aria-label="Close item details">✕</button>
      </div>

      <div class="cs-insp-scroll">
        ${compatNoteHtml}
        ${
          canTryOn
            ? `<div class="cs-tryon-row">
                <button type="button" class="cs-btn-tryon${isPreviewing ? " active" : ""}" data-try-on="${s.productNo}">
                  ${isPreviewing ? "↺ Reset 3D Look" : "👁 Try On in 3D"}
                </button>
              </div>`
            : ""
        }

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
          ${
            canTryOn
              ? `<button type="button" class="cs-btn-gold" data-buy-equip="${s.productNo}" ${canBuy ? "" : "disabled"}>
                  ⚡ Buy &amp; Equip (${s.salePrice.toLocaleString()} KC)
                </button>`
              : `<button type="button" class="cs-btn-gold" data-buy-now="${s.productNo}" ${canBuy ? "" : "disabled"}>
                  Buy Now (${totalPrice.toLocaleString()} KC)
                </button>`
          }
          <button type="button" class="cs-btn-sec" data-add-cart="${s.productNo}">
            + Cart
          </button>
        </div>

        ${
          canTryOn
            ? `<div class="cs-buy-secondary">
                <button type="button" class="cs-btn-sec sm" data-buy-now="${s.productNo}" ${canBuy ? "" : "disabled"}>
                  Buy to Cash Locker (${totalPrice.toLocaleString()} KC)
                </button>
              </div>`
            : ""
        }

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

  const peekActive = ui.peek3d && ui.previewProductNo !== null;
  mountEl.closest("#win-shop")?.classList.toggle("cs-peek-mode", peekActive);
  mountEl.innerHTML = `<div class="cs-shell${ui.inspectorSheetOpen && state.viewMode === "browse" ? " sheet-open" : ""}${peekActive ? " peek-3d" : ""}">
    <header class="cs-header">
      <div class="cs-brand">
        <img src="/staging/assets/ui/menu_shop.png" alt="Cash Shop" />
        <div>
          <div class="cs-brand-title">ELSWORD CASH SHOP</div>
          <div class="cs-brand-sub">${state.items.length.toLocaleString()} Recovered Items · All 8 Heroes · 3D KOM Meshes</div>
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
          placeholder="Search costumes, weapons, wings..."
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

    ${heroBarHtml}
    ${previewBannerHtml}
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
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cs-hero]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onSelectHeroFilter(btn.dataset.csHero as CashShopHeroFilter);
    };
  });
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
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cs-page]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onPageChange(Number(btn.dataset.csPage ?? "1"));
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
  mountEl.querySelectorAll<HTMLButtonElement>("[data-try-on]").forEach((btn) => {
    btn.onclick = () => actions.onTogglePreview3d(Number(btn.dataset.tryOn));
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="toggle-peek"]')?.addEventListener("click", actions.onTogglePeek3d);
  mountEl.querySelector<HTMLButtonElement>('[data-action="clear-preview"]')?.addEventListener("click", actions.onClearPreview3d);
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
  mountEl.querySelectorAll<HTMLButtonElement>("[data-buy-equip]").forEach((btn) => {
    btn.onclick = () => actions.onBuyAndEquip(Number(btn.dataset.buyEquip));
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

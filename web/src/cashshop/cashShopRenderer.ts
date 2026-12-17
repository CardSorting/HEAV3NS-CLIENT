/**
 * Modern Mobile-First Gacha & Live 3D Dress-Up Boutique Renderer (`renderCashShopDom`).
 *
 * Inspired by Infinity Nikki / Shining Nikki / Wuthering Waves / Honkai Boutique ergonomics:
 *   - Split-Viewport Live 3D Fitting Runway (Left 48% Desktop/Landscape, Top 44% Mobile Portrait)
 *     with direct 360° touch/mouse turntable drag, Full-Body <-> Close-Up zoom, and floating
 *     multi-slot Dress-Up Fitting Tray ("Buy & Equip Look").
 *   - Right/Bottom Frosted Gacha Boutique Drawer with:
 *       * Real KOM Hero Portrait Switcher Strip
 *       * Big Iconic Dress-Up Slot Rail (Sets, Weapon, Hair, Top, Bottom, Gloves, Shoes, Suit, Acc, More)
 *       * Gacha Spotlight Featured Set Banner
 *       * Large 72-80px Rarity-Framed Visual Item Cards (1-tap instant 3D mix-and-match Try-On!)
 *       * Sticky Bottom Action Dock + On-Demand Detail/Gift/Bundle Sheet
 *   - Synchronous scroll & search caret preservation across every state mutation.
 */
import {
  BOUTIQUE_SHELVES,
  CASHSHOP_HERO_LABELS,
  CASHSHOP_HERO_ORDER,
  type CashShopState,
} from "./cashShopState";
import type {
  CashShopBoutiqueShelf,
  CashShopHeroFilter,
  CashShopMainTab,
  CashShopSortMode,
  CashShopViewMode,
} from "./types";

export interface CashShopUiState {
  detailSheetOpen: boolean;
  buyQty: number;
  giftRecipient: string;
  toastMessage: string;
  toastKind: "ok" | "err" | "info";
  cameraZoom: "full" | "closeup";
}

export interface CashShopDomActions {
  onSelectHeroFilter: (filter: CashShopHeroFilter) => void;
  onSelectShelf: (shelf: CashShopBoutiqueShelf) => void;
  onSelectTab: (tab: CashShopMainTab) => void;
  onSelectSubCategory: (catNo: number) => void;
  onPageChange: (page: number) => void;
  onSearch: (q: string) => void;
  onSort: (mode: CashShopSortMode) => void;
  onSetView: (view: CashShopViewMode) => void;
  onTapProductCard: (productNo: number) => void;
  onTryOnBanner: (productNo: number) => void;
  onRemoveFittingSlot: (slot: string) => void;
  onClearFittingRoom: () => void;
  onBuyAndEquipLook: () => void;
  onSpinRunway: (deltaRad: number) => void;
  onToggleCameraZoom: () => void;
  onResetCamera: () => void;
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
  onSetDetailSheetOpen: (open: boolean) => void;
  onCloseModal: () => void;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function rarityLabel(tier: "ssr" | "sr" | "r" | "n"): string {
  if (tier === "ssr") return "★★★★★";
  if (tier === "sr") return "★★★★";
  if (tier === "r") return "★★★";
  return "★★";
}

function heroAvatarUrl(baseUrl: string, heroId: string): string {
  return `${baseUrl}/lobby/btn_${heroId}.png`;
}

export function renderCashShopDom(
  mountEl: HTMLElement,
  state: CashShopState,
  ui: CashShopUiState,
  actions: CashShopDomActions
): void {
  const prevGridScroll = mountEl.querySelector<HTMLElement>(".cs-main-scroll")?.scrollTop ?? 0;
  const prevShelfScroll = mountEl.querySelector<HTMLElement>(".cs-shelf-rail")?.scrollLeft ?? 0;
  const prevHeroScroll = mountEl.querySelector<HTMLElement>(".cs-hero-avatars")?.scrollLeft ?? 0;
  const prevSearchEl = mountEl.querySelector<HTMLInputElement>("#cs-search-input");
  const searchWasFocused = Boolean(prevSearchEl && document.activeElement === prevSearchEl);
  const searchSelStart = prevSearchEl?.selectionStart ?? null;

  const cartCount = state.getCartCount();
  const unclaimedCount = state.getUnclaimedLockerCount();
  const pageData = state.queryPage();
  const visibleItems = pageData.items;
  const subCats = state.getSubCategoriesForTab();
  const selItem = state.getSelectedItem();
  const fitting = state.getFittingRoomSummary();
  const activeHeroName = CASHSHOP_HERO_LABELS[state.activeHeroId] ?? state.activeHeroId;
  const effHero = state.getEffectiveHeroFilter();
  const effHeroName = CASHSHOP_HERO_LABELS[effHero] ?? effHero;

  // --- LEFT / TOP: Live Unobstructed 3D Dress-Up Fitting Runway ---
  const canAffordLook = fitting.slots.length > 0 && state.balance >= fitting.totalCost;
  const fittingTrayHtml =
    fitting.slots.length > 0
      ? `<div class="cs-fitting-tray">
          <div class="cs-fitting-chips">
            ${fitting.slots
              .map(
                (sl) => `<div class="cs-fit-chip" title="${escapeHtml(sl.name)}">
                  <img src="${sl.iconUrl}" alt="${escapeHtml(sl.slotLabel)}" />
                  <span>${escapeHtml(sl.slotLabel.replace("Costume ", ""))}</span>
                  <button type="button" class="cs-fit-x" data-remove-slot="${sl.slot}" aria-label="Remove ${escapeHtml(sl.slotLabel)}">✕</button>
                </div>`
              )
              .join("")}
          </div>
          <div class="cs-fitting-bar">
            <button type="button" class="cs-btn-ghost sm" data-action="clear-fitting">↺ Reset</button>
            <button type="button" class="cs-btn-gacha-gold" data-action="buy-look" ${canAffordLook ? "" : "disabled"}>
              ⚡ Buy &amp; Equip Look (${fitting.slots.length} · ${fitting.totalCost.toLocaleString()} KC)
            </button>
          </div>
        </div>`
      : `<div class="cs-fitting-empty">
          <span>✨ Tap any costume, weapon, or set to mix &amp; match live in 3D</span>
        </div>`;

  const runwayHtml = `<section class="cs-runway" aria-label="Live 3D Dress-Up Fitting Room">
    <div class="cs-runway-top">
      <div class="cs-runway-hero-pill">
        <img src="${heroAvatarUrl(state.baseUrl, state.activeHeroId)}" alt="${escapeHtml(activeHeroName)}" />
        <div>
          <div class="cs-runway-hero-name">${escapeHtml(activeHeroName)}</div>
          <div class="cs-runway-hint">↔ Drag to Spin 360°</div>
        </div>
      </div>
      <div class="cs-runway-cam-btns">
        <button type="button" class="cs-cam-pill${ui.cameraZoom === "closeup" ? " active" : ""}" data-action="toggle-zoom" title="Toggle Close-Up / Full Body">
          ${ui.cameraZoom === "closeup" ? "🧍 Full" : "🔍 Zoom"}
        </button>
        <button type="button" class="cs-cam-pill" data-action="reset-cam" title="Reset 3D Angle">↺</button>
      </div>
    </div>
    <div class="cs-spin-pad" data-spin-pad="1" aria-label="Drag to rotate character 360 degrees"></div>
    ${fittingTrayHtml}
  </section>`;

  // --- RIGHT / BOTTOM: Modern Gacha Boutique Drawer ---
  const heroAvatarsHtml =
    state.viewMode === "browse"
      ? `<div class="cs-hero-avatars" role="tablist" aria-label="Hero Wardrobe Filter">
          <button type="button" class="cs-avatar-btn${state.heroFilter === "active" ? " active" : ""}" data-cs-hero="active" title="Active Hero: ${escapeHtml(activeHeroName)}">
            <img src="${heroAvatarUrl(state.baseUrl, state.activeHeroId)}" alt="${escapeHtml(activeHeroName)}" />
            <span>★ ${escapeHtml(activeHeroName)}</span>
          </button>
          <button type="button" class="cs-avatar-btn all-pill${state.heroFilter === "all" ? " active" : ""}" data-cs-hero="all" title="Browse All 8 Heroes">
            <span class="cs-all-glyph">✦</span>
            <span>All</span>
          </button>
          ${CASHSHOP_HERO_ORDER.map((hid) => {
            const active = state.heroFilter === hid ? " active" : "";
            const lbl = CASHSHOP_HERO_LABELS[hid] ?? hid;
            return `<button type="button" class="cs-avatar-btn${active}" data-cs-hero="${hid}" title="${escapeHtml(lbl)} (${state.getCountForHero(hid)} items)">
              <img src="${heroAvatarUrl(state.baseUrl, hid)}" alt="${escapeHtml(lbl)}" />
              <span>${escapeHtml(lbl)}</span>
            </button>`;
          }).join("")}
        </div>`
      : "";

  const shelfRailHtml =
    state.viewMode === "browse"
      ? `<div class="cs-shelf-rail" role="tablist" aria-label="Dress-Up Category Rail">
          ${BOUTIQUE_SHELVES.map((sh) => {
            const active = state.activeShelf === sh.id && !state.searchQuery.trim() ? " active" : "";
            return `<button type="button" class="cs-shelf-btn${active}" data-cs-shelf="${sh.id}">
              <span class="cs-shelf-ico">${sh.icon}</span>
              <span class="cs-shelf-lbl">${sh.label}</span>
            </button>`;
          }).join("")}
        </div>`
      : "";

  const showSubCats =
    state.viewMode === "browse" &&
    !state.searchQuery.trim() &&
    (state.activeShelf === "acc" || state.activeShelf === "more") &&
    subCats.length > 1;

  const subCatsHtml = showSubCats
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

  // Gacha Spotlight Banner on Featured shelf (page 1, no active search)
  const bannerItem =
    state.viewMode === "browse" &&
    state.activeShelf === "featured" &&
    !state.searchQuery.trim() &&
    pageData.page === 1
      ? state.getFeaturedBannerItem()
      : null;

  const gachaBannerHtml = bannerItem
    ? (() => {
        const bs = bannerItem.spec;
        const bCompat = state.isItemCompatibleWithActiveHero(bannerItem);
        const bWorn = state.isProductInFittingRoom(bs.productNo);
        const bPieces = bs.packageItems.length > 0 ? `${bs.packageItems.length}-Piece Full Set` : bs.categoryLabel;
        return `<div class="cs-gacha-banner">
          <div class="cs-banner-art">
            <img src="${bannerItem.iconUrl}" alt="${escapeHtml(bs.name)}" />
            <span class="cs-banner-stars">★★★★★</span>
          </div>
          <div class="cs-banner-info">
            <div class="cs-banner-kicker">${escapeHtml(effHeroName.toUpperCase())} SPOTLIGHT · ${escapeHtml(bPieces)}</div>
            <div class="cs-banner-title">${escapeHtml(bs.name)}</div>
            <div class="cs-banner-acts">
              ${
                bCompat
                  ? `<button type="button" class="cs-btn-try-sm${bWorn ? " worn" : ""}" data-banner-try="${bs.productNo}">
                      ${bWorn ? "✓ Wearing" : "👁 Try Full Set"}
                    </button>
                    <button type="button" class="cs-btn-gacha-gold sm" data-buy-equip="${bs.productNo}" ${state.balance >= bs.salePrice ? "" : "disabled"}>
                      ⚡ ${bs.salePrice.toLocaleString()} KC
                    </button>`
                  : `<span class="cs-banner-switch-hint">Switch to ${escapeHtml(effHeroName)} in Lobby to try on</span>`
              }
            </div>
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
            <div class="cs-empty-title">Shopping Cart is Empty</div>
            <div class="cs-empty-sub">Tap any item's "+ Cart" button to queue multiple costumes or accessories.</div>
            <button type="button" class="cs-btn-gacha-gold" data-cs-view="browse">Browse Boutique</button>
          </div>`
        : `<div class="cs-list-wrap">
            <div class="cs-list-head">
              <span>Shopping Cart (${cartCount})</span>
              <span class="cs-list-total">Total: <b>${total.toLocaleString()} KC</b></span>
            </div>
            ${rows
              .map(
                ({ entry, item }) => `<div class="cs-cart-row">
                  <img class="cs-row-ico" src="${item.iconUrl}" alt="${escapeHtml(item.spec.name)}" />
                  <div class="cs-row-info">
                    <div class="cs-row-name">${escapeHtml(item.spec.name)}</div>
                    <div class="cs-row-meta">${escapeHtml(item.spec.categoryLabel)} · ${item.spec.salePrice.toLocaleString()} KC</div>
                  </div>
                  <div class="cs-row-qty">
                    <button type="button" class="cs-mini-step" data-cart-dec="${entry.productNo}">−</button>
                    <span>${entry.quantity}</span>
                    <button type="button" class="cs-mini-step" data-cart-inc="${entry.productNo}">+</button>
                  </div>
                  <div class="cs-row-price">${(item.spec.salePrice * entry.quantity).toLocaleString()}</div>
                  <button type="button" class="cs-row-del" data-cart-del="${entry.productNo}" aria-label="Remove">✕</button>
                </div>`
              )
              .join("")}
            <div class="cs-cart-footer">
              <button type="button" class="cs-btn-ghost" data-cs-view="browse">← Boutique</button>
              <button type="button" class="cs-btn-gacha-gold" data-action="checkout" ${canAfford ? "" : "disabled"}>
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
            <div class="cs-empty-sub">Items purchased via Cart or "To Locker" arrive here ready to claim into your Bag.</div>
            <button type="button" class="cs-btn-gacha-gold" data-cs-view="browse">Browse Boutique</button>
          </div>`
        : `<div class="cs-list-wrap">
            <div class="cs-list-head">
              <span>Cash Locker (${unclaimedCount} unclaimed)</span>
              <div class="cs-locker-head-acts">
                ${
                  unclaimedCount > 0
                    ? `<button type="button" class="cs-btn-gacha-gold sm" data-action="claim-all">Claim All</button>`
                    : ""
                }
                <button type="button" class="cs-btn-ghost sm" data-action="open-bag">Open Bag (I)</button>
              </div>
            </div>
            ${entries
              .map(
                (e) => `<div class="cs-locker-row${e.claimed ? " claimed" : ""}">
                  <img class="cs-row-ico" src="${e.iconUrl}" alt="${escapeHtml(e.name)}" />
                  <div class="cs-row-info">
                    <div class="cs-row-name">${escapeHtml(e.name)} <span class="cs-qty-tag">×${e.quantity}</span></div>
                    <div class="cs-row-meta">#${e.transNo} · ${escapeHtml(e.categoryLabel)} · ${e.paidPrice.toLocaleString()} KC</div>
                  </div>
                  ${
                    e.claimed
                      ? `<span class="cs-claimed-pill">In Bag ✓</span>`
                      : `<button type="button" class="cs-btn-green sm" data-claim-id="${e.entryId}">Claim</button>`
                  }
                </div>`
              )
              .join("")}
          </div>`;
  } else {
    const pagerHtml =
      pageData.totalPages > 1
        ? `<div class="cs-pager">
            <button type="button" class="cs-btn-ghost sm" data-cs-page="${pageData.page - 1}" ${pageData.page <= 1 ? "disabled" : ""}>‹ Prev</button>
            <span class="cs-pager-info">Page <b>${pageData.page}</b> / ${pageData.totalPages} · ${pageData.total.toLocaleString()}</span>
            <button type="button" class="cs-btn-ghost sm" data-cs-page="${pageData.page + 1}" ${pageData.page >= pageData.totalPages ? "disabled" : ""}>Next ›</button>
          </div>`
        : "";

    mainContentHtml =
      visibleItems.length === 0
        ? `<div class="cs-empty-state">
            <div class="cs-empty-ico">🔍</div>
            <div class="cs-empty-title">No Matching Boutique Items</div>
            <div class="cs-empty-sub">Try another Dress-Up slot, hero portrait, or search query.</div>
          </div>`
        : `${gachaBannerHtml}
          <div class="cs-gacha-grid">
            ${visibleItems
              .map((item) => {
                const s = item.spec;
                const tier = state.getItemRarityTier(item);
                const isSel = s.productNo === state.selectedProductNo;
                const isWorn = state.isProductInFittingRoom(s.productNo);
                const wished = state.isWishlisted(s.productNo);
                const itemHero = state.getItemHeroId(item);
                const showHeroPill = state.heroFilter === "all" && itemHero !== "all";
                return `<div
                  class="cs-gcard rarity-${tier}${isSel ? " selected" : ""}${isWorn ? " worn" : ""}"
                  data-cs-product="${s.productNo}"
                  role="button"
                  tabindex="0"
                >
                  <div class="cs-gcard-art">
                    <img src="${item.iconUrl}" alt="${escapeHtml(s.name)}" loading="lazy" />
                    <span class="cs-gcard-stars">${rarityLabel(tier)}</span>
                    ${
                      isWorn
                        ? `<span class="cs-gcard-pill worn">✓ ON</span>`
                        : s.hasSpecialFx
                          ? `<span class="cs-gcard-pill fx">FX</span>`
                          : s.packageItems.length > 0
                            ? `<span class="cs-gcard-pill set">SET ${s.packageItems.length}</span>`
                            : s.isHot
                              ? `<span class="cs-gcard-pill hot">HOT</span>`
                              : ""
                    }
                    <button
                      type="button"
                      class="cs-gcard-wish${wished ? " wished" : ""}"
                      data-wish="${s.productNo}"
                      aria-label="Toggle wishlist"
                    >${wished ? "♥" : "♡"}</button>
                  </div>
                  <div class="cs-gcard-body">
                    <div class="cs-gcard-name">${escapeHtml(s.name)}</div>
                    <div class="cs-gcard-foot">
                      <span class="cs-gcard-sub">${showHeroPill ? escapeHtml(CASHSHOP_HERO_LABELS[itemHero] ?? itemHero) : escapeHtml(s.categoryLabel)}</span>
                      <span class="cs-gcard-price">◆ ${s.salePrice.toLocaleString()}</span>
                    </div>
                  </div>
                </div>`;
              })
              .join("")}
          </div>
          ${pagerHtml}`;
  }

  // --- STICKY BOTTOM ACTION DOCK (Always shows selected item CTA without stealing horizontal space!) ---
  let actionDockHtml = "";
  if (state.viewMode === "browse" && selItem) {
    const s = selItem.spec;
    const h = selItem.handler;
    const compat = state.isItemCompatibleWithActiveHero(selItem);
    const canEquipInstant =
      compat && (h.archetype === "costume" || h.archetype === "accessory" || h.archetype === "package");
    const canAfford = state.balance >= s.salePrice;
    const itemHeroName = CASHSHOP_HERO_LABELS[state.getItemHeroId(selItem)] ?? state.getItemHeroId(selItem);

    actionDockHtml = `<div class="cs-action-dock">
      <div class="cs-dock-item" data-action="open-detail" role="button" tabindex="0" title="View full details, package list & gift">
        <img src="${selItem.iconUrl}" alt="${escapeHtml(s.name)}" />
        <div class="cs-dock-meta">
          <div class="cs-dock-name">${escapeHtml(s.name)}</div>
          <div class="cs-dock-sub">
            ${escapeHtml(itemHeroName)} · ${escapeHtml(s.categoryLabel)} · <b>${s.salePrice.toLocaleString()} KC</b>
          </div>
        </div>
      </div>
      <div class="cs-dock-btns">
        <button type="button" class="cs-btn-ghost sm" data-action="open-detail" title="Details, Bundle List & Gift">ℹ</button>
        <button type="button" class="cs-btn-ghost sm" data-add-cart="${s.productNo}" title="Add to Cart">+🛒</button>
        ${
          canEquipInstant
            ? `<button type="button" class="cs-btn-gacha-gold" data-buy-equip="${s.productNo}" ${canAfford ? "" : "disabled"}>
                ⚡ Buy &amp; Equip
              </button>`
            : `<button type="button" class="cs-btn-gacha-gold" data-buy-now="${s.productNo}" ${canAfford ? "" : "disabled"}>
                Buy (${s.salePrice.toLocaleString()} KC)
              </button>`
        }
      </div>
    </div>`;
  }

  // --- ON-DEMAND DETAIL / PACKAGE CONTENTS / GIFT SHEET ---
  let detailSheetHtml = "";
  if (ui.detailSheetOpen && selItem && state.viewMode === "browse") {
    const s = selItem.spec;
    const h = selItem.handler;
    const qty = Math.max(1, ui.buyQty);
    const totalPrice = s.salePrice * qty;
    const canBuy = state.balance >= totalPrice;
    const itemHeroName = CASHSHOP_HERO_LABELS[state.getItemHeroId(selItem)] ?? state.getItemHeroId(selItem);
    const compat = state.isItemCompatibleWithActiveHero(selItem);

    const pkgHtml =
      s.packageItems.length > 0
        ? `<div class="cs-pkg-box">
            <div class="cs-pkg-title">Included Pieces (${s.packageItems.length})</div>
            <div class="cs-pkg-icons">
              ${s.packageItems
                .map(
                  (c) => `<div class="cs-pkg-piece">
                    ${c.icon ? `<img src="${state.baseUrl}/${c.icon}" alt="${escapeHtml(c.name)}" />` : ""}
                    <span>${escapeHtml(c.name)}</span>
                  </div>`
                )
                .join("")}
            </div>
          </div>`
        : "";

    detailSheetHtml = `<div class="cs-detail-backdrop" data-action="close-detail"></div>
      <div class="cs-detail-sheet" role="dialog" aria-label="Item Details">
        <div class="cs-detail-head">
          <img class="cs-detail-ico" src="${selItem.iconUrl}" alt="${escapeHtml(s.name)}" />
          <div class="cs-detail-titles">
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
          <button type="button" class="cs-close-btn" data-action="close-detail" aria-label="Close details">✕</button>
        </div>
        <div class="cs-detail-scroll">
          ${!compat ? `<div class="cs-compat-note">For <b>${escapeHtml(itemHeroName)}</b> — switch to ${escapeHtml(itemHeroName)} in Lobby to try on or equip in 3D.</div>` : ""}
          <div class="cs-desc-card">${escapeHtml(s.description)}</div>
          ${pkgHtml}
          <div class="cs-price-banner">
            <div>
              <span class="cs-price-lbl">Locker Purchase</span>
              <div class="cs-price-val">${totalPrice.toLocaleString()} <em>K-Ching</em></div>
            </div>
            <div class="cs-qty-stepper">
              <button type="button" class="cs-mini-step" data-qty-delta="-1" ${qty <= 1 ? "disabled" : ""}>−</button>
              <b>×${qty}</b>
              <button type="button" class="cs-mini-step" data-qty-delta="1" ${qty >= 20 ? "disabled" : ""}>+</button>
            </div>
          </div>
          <div class="cs-buy-actions">
            <button type="button" class="cs-btn-gacha-gold" data-buy-now="${s.productNo}" ${canBuy ? "" : "disabled"}>
              Buy to Cash Locker (${totalPrice.toLocaleString()} KC)
            </button>
          </div>
          ${
            s.enableGift
              ? `<div class="cs-gift-box">
                  <div class="cs-gift-lbl">Send as Gift</div>
                  <div class="cs-gift-row">
                    <input id="cs-gift-input" type="text" placeholder="Recipient character name..." value="${escapeHtml(ui.giftRecipient)}" />
                    <button type="button" class="cs-btn-ghost sm" data-send-gift="${s.productNo}">Gift</button>
                  </div>
                </div>`
              : ""
          }
        </div>
      </div>`;
  }

  const toastHtml = ui.toastMessage
    ? `<div class="cs-toast ${ui.toastKind}">${escapeHtml(ui.toastMessage)}</div>`
    : "";

  mountEl.closest("#win-shop")?.classList.remove("cs-peek-mode");
  mountEl.innerHTML = `<div class="cs-boutique-stage">
    ${runwayHtml}
    <aside class="cs-drawer" aria-label="Elsword Fashion Boutique">
      <header class="cs-header">
        <div class="cs-brand">
          <img src="/staging/assets/ui/menu_shop.png" alt="Boutique" />
          <div>
            <div class="cs-brand-title">ELRIOS BOUTIQUE</div>
            <div class="cs-brand-sub">${state.items.length.toLocaleString()} 3D Items · 8 Heroes</div>
          </div>
        </div>
        <div class="cs-head-right">
          <div class="cs-wallet-pill" title="K-Ching Balance">
            <span class="cs-kc-ico">◆</span>
            <b id="cs-balance-val">${state.balance.toLocaleString()}</b>
            <button type="button" class="cs-topup-btn" data-action="topup" title="Recharge +10,000 KC">+</button>
          </div>
          <button type="button" class="cs-head-pill${state.viewMode === "cart" ? " active" : ""}" data-cs-view="cart" title="Shopping Cart">
            🛒 <span id="cs-cart-count">${cartCount}</span>
          </button>
          <button type="button" class="cs-head-pill${state.viewMode === "locker" ? " active" : ""}" data-cs-view="locker" title="Cash Locker">
            📦 <span id="cs-locker-count">${unclaimedCount}</span>
          </button>
          <button type="button" class="cs-close-btn" data-action="close" aria-label="Close Boutique">✕</button>
        </div>
      </header>

      ${heroAvatarsHtml}
      ${shelfRailHtml}

      ${
        state.viewMode === "browse"
          ? `<div class="cs-search-bar">
              <input
                id="cs-search-input"
                type="search"
                placeholder="Search ${escapeHtml(effHeroName)} costumes, sets, weapons..."
                value="${escapeHtml(state.searchQuery)}"
                aria-label="Search Boutique items"
              />
              <select id="cs-sort-select" aria-label="Sort Boutique items">
                <option value="featured"${state.sortMode === "featured" ? " selected" : ""}>Featured</option>
                <option value="price_asc"${state.sortMode === "price_asc" ? " selected" : ""}>Price ↑</option>
                <option value="price_desc"${state.sortMode === "price_desc" ? " selected" : ""}>Price ↓</option>
                <option value="name"${state.sortMode === "name" ? " selected" : ""}>A–Z</option>
              </select>
            </div>`
          : ""
      }

      ${subCatsHtml}
      ${toastHtml}

      <div class="cs-main-scroll">${mainContentHtml}</div>
      ${actionDockHtml}
      ${detailSheetHtml}
    </aside>
  </div>`;

  // Preserve exact scroll positions & search caret synchronously
  const newGridScroll = mountEl.querySelector<HTMLElement>(".cs-main-scroll");
  if (newGridScroll) newGridScroll.scrollTop = prevGridScroll;
  const newShelfRail = mountEl.querySelector<HTMLElement>(".cs-shelf-rail");
  if (newShelfRail) newShelfRail.scrollLeft = prevShelfScroll;
  const newHeroRail = mountEl.querySelector<HTMLElement>(".cs-hero-avatars");
  if (newHeroRail) newHeroRail.scrollLeft = prevHeroScroll;
  const newSearchEl = mountEl.querySelector<HTMLInputElement>("#cs-search-input");
  if (searchWasFocused && newSearchEl) {
    newSearchEl.focus();
    if (searchSelStart !== null) {
      newSearchEl.setSelectionRange(searchSelStart, searchSelStart);
    }
  }

  // Bind 360° Interactive Turntable Drag on the Live 3D Fitting Runway
  const spinPad = mountEl.querySelector<HTMLElement>('[data-spin-pad="1"]');
  if (spinPad) {
    let dragging = false;
    let lastX = 0;
    spinPad.addEventListener("pointerdown", (e) => {
      dragging = true;
      lastX = e.clientX;
      try {
        spinPad.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
    });
    spinPad.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      if (Math.abs(dx) > 0.2) {
        actions.onSpinRunway(dx * 0.012);
      }
    });
    const endDrag = () => {
      dragging = false;
    };
    spinPad.addEventListener("pointerup", endDrag);
    spinPad.addEventListener("pointercancel", endDrag);
  }

  // Bind declarative event handlers
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cs-hero]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onSelectHeroFilter(btn.dataset.csHero as CashShopHeroFilter);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cs-shelf]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onSelectShelf(btn.dataset.csShelf as CashShopBoutiqueShelf);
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
      actions.onTapProductCard(Number(card.dataset.csProduct));
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-banner-try]").forEach((btn) => {
    btn.onclick = () => actions.onTryOnBanner(Number(btn.dataset.bannerTry));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-remove-slot]").forEach((btn) => {
    btn.onclick = () => actions.onRemoveFittingSlot(btn.dataset.removeSlot ?? "");
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="clear-fitting"]')?.addEventListener("click", actions.onClearFittingRoom);
  mountEl.querySelector<HTMLButtonElement>('[data-action="buy-look"]')?.addEventListener("click", actions.onBuyAndEquipLook);
  mountEl.querySelector<HTMLButtonElement>('[data-action="toggle-zoom"]')?.addEventListener("click", actions.onToggleCameraZoom);
  mountEl.querySelector<HTMLButtonElement>('[data-action="reset-cam"]')?.addEventListener("click", actions.onResetCamera);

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
  mountEl.querySelectorAll<HTMLElement>('[data-action="open-detail"]').forEach((el) => {
    el.onclick = () => actions.onSetDetailSheetOpen(true);
  });
  mountEl.querySelectorAll<HTMLElement>('[data-action="close-detail"]').forEach((el) => {
    el.onclick = () => actions.onSetDetailSheetOpen(false);
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="close"]')?.addEventListener("click", actions.onCloseModal);
}

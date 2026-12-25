/**
 * Flagship Mobile-First Modern Gacha & Live 3D Dress-Up Boutique Renderer (`renderCashShopDom`).
 *
 * Mirrors Infinity Nikki / Shining Nikki / Wuthering Waves / Honkai Boutique conventions:
 *   - Left / Top Live 3D Fitting Studio Runway:
 *       * Zero gameplay HUD overlap (`body.boutique-open`)
 *       * Vertical interactive Dress-Up Paperdoll Slot Dock (tap empty -> jump to slot; tap × -> remove)
 *       * 360° touch/mouse turntable drag + Zoom + 🔥 Awaken (live Hyper_Mesh_* preview) + 🎭 Pose + 🎲 Style Me!
 *       * Floating 1-tap "Buy & Equip Look" outfit checkout bar
 *   - Right / Bottom Frosted Gacha Boutique Drawer:
 *       * 1-tap Hero Portrait Picker Popover (all 8 heroes + All, zero clipped horizontal pills)
 *       * 4 Crystal-Clear Gacha Pillars: ✦ Showcase | 👗 Dress-Up | ✨ FX & Glow | 🎁 Items
 *       * Gacha Spotlight Banner Carousel with real 512×512 KOM Hero Anime Cut-In backdrop
 *       * Big Full-Bleed Rarity-Framed Visual Cards (100×100 desktop / 92×92 mobile portrait, 2-3 col)
 *       * Compact Sticky Action Dock + On-Demand Detail/Bundle/Gift Sheet
 */
import {
  ACCESSORY_SLOT_DEFS,
  EQUIP_SLOT_DEFS,
  isAccessorySlot,
  type AccessorySlotId,
} from "../inventory/types";
import {
  BOUTIQUE_PILLARS,
  CASHSHOP_HERO_LABELS,
  CASHSHOP_HERO_ORDER,
  COMPANION_SHELVES,
  DRESSUP_SHELVES,
  type CashShopState,
} from "./cashShopState";
import {
  COLOR_MOOD_OPTIONS,
  FASHION_THEME_LABELS,
  SPICY_HEAT_OPTIONS,
  SPICY_LANE_OPTIONS,
  STYLE_MODE_OPTIONS,
  type FashionColorMood,
  type FashionStyleModeId,
  type FashionThemeId,
  type SpicyFocusLane,
  type SpicyHeatLevel,
} from "./styling/types";
import { bindDragScroll, bindTurntableSpin } from "../ui/touchDragScroll";
import type {
  CashShopBoutiquePillar,
  CashShopBoutiqueShelf,
  CashShopCatalogItem,
  CashShopHeroFilter,
  CashShopMainTab,
  CashShopQuickFilter,
  CashShopSortMode,
  CashShopViewMode,
} from "./types";

export interface CashShopUiState {
  detailSheetOpen: boolean;
  heroPickerOpen: boolean;
  mobileToolsOpen: boolean;
  studioMenuOpen: boolean;
  paperdollOpen: boolean;
  accRailOpen: boolean;
  bannerIndex: number;
  buyQty: number;
  giftRecipient: string;
  toastMessage: string;
  toastKind: "ok" | "err" | "info";
  cameraZoom: "full" | "closeup";
  awakenedPreview: boolean;
  posePreview: "idle" | "action";
  compareBaseLook: boolean;
  purchaseInFlight?: boolean;
}

export interface CashShopDomActions {
  onSelectHeroFilter: (filter: CashShopHeroFilter) => void;
  onToggleHeroPicker: (open: boolean) => void;
  onToggleMobileTools: (open: boolean) => void;
  onToggleStudioMenu: (open: boolean) => void;
  onTogglePaperdoll: (open: boolean) => void;
  onToggleAccRail: (open: boolean) => void;
  onSelectPillar: (pillar: CashShopBoutiquePillar) => void;
  onSelectShelf: (shelf: CashShopBoutiqueShelf) => void;
  onSelectCompanionCategory: (cat: "All" | "Mascots" | "Mythic" | "Arcane" | "Event") => void;
  isCompanionOwned?: (kind: "pet" | "mount", id: string) => boolean;
  onOpenCompanions?: (tab: "pets" | "mounts") => void;
  onSelectAccSlotFilter: (slot: AccessorySlotId | "all") => void;
  onJumpToAccessorySlot: (slot: AccessorySlotId) => void;
  onClearFittingAccessories: () => void;
  onSelectQuickFilter: (filter: CashShopQuickFilter) => void;
  onSelectBannerIndex: (idx: number) => void;
  onSelectTab: (tab: CashShopMainTab) => void;
  onSelectSubCategory: (catNo: number) => void;
  onPageChange: (page: number) => void;
  onSearch: (q: string) => void;
  onSort: (mode: CashShopSortMode) => void;
  onSetView: (view: CashShopViewMode) => void;
  onTapProductCard: (productNo: number) => void;
  onTryOnBanner: (productNo: number) => void;
  onStyleMe: () => void;
  onToggleSpicyMode: () => void;
  onSelectSpicyHeat: (heat: SpicyHeatLevel) => void;
  onSelectSpicyLane: (lane: SpicyFocusLane) => void;
  onSelectStyleMode: (mode: FashionStyleModeId) => void;
  onSelectStyleTheme: (theme: FashionThemeId | null) => void;
  onSelectColorMood: (mood: FashionColorMood) => void;
  onStepLookHistory: (delta: -1 | 1) => void;
  onToggleCompareLook: () => void;
  onJumpToPaperdollSlot: (shelf: CashShopBoutiqueShelf) => void;
  onRemoveFittingSlot: (slot: string) => void;
  onTogglePinSlot: (slot: string) => void;
  onClearFittingRoom: () => void;
  onBuyAndEquipLook: () => void;
  onSpinRunway: (deltaRad: number) => void;
  onToggleCameraZoom: () => void;
  onToggleAwakenedPreview: () => void;
  onTogglePosePreview: () => void;
  onResetCamera: () => void;
  onToggleWishlist: (productNo: number) => void;
  onAdjustBuyQty: (delta: number) => void;
  onBuyNow: (productNo: number) => void;
  onBuyAndEquip: (productNo: number) => void;
  onBuyToBag?: (productNo: number) => void;
  onAddToCart: (productNo: number) => void;
  onUpdateCartQty: (productNo: number, delta: number) => void;
  onRemoveFromCart: (productNo: number) => void;
  onCheckoutCart: () => void;
  onGiftInput: (recipient: string) => void;
  onSendGift: (productNo: number) => void;
  onClaimLocker: (entryId: string) => void;
  onClaimAndEquipLocker?: (entryId: string) => void;
  onClaimAllLocker: () => void;
  onTopUp: () => void;
  onOpenBag: () => void;
  onSetDetailSheetOpen: (open: boolean) => void;
  onDismissToast?: () => void;
  onCloseModal: () => void;
}

const PAPERDOLL_SLOTS: readonly {
  slotId: string;
  shelf: CashShopBoutiqueShelf;
  icon: string;
  label: string;
}[] = [
  { slotId: "costume_hair", shelf: "hair", icon: "💇", label: "Hair" },
  { slotId: "costume_top", shelf: "top", icon: "🧥", label: "Top" },
  { slotId: "costume_bottom", shelf: "bottom", icon: "👖", label: "Bottom" },
  { slotId: "costume_gloves", shelf: "gloves", icon: "🧤", label: "Gloves" },
  { slotId: "costume_shoes", shelf: "shoes", icon: "👢", label: "Shoes" },
  { slotId: "costume_weapon", shelf: "weapon", icon: "⚔", label: "Weapon" },
];

const SLOT_LABEL_BY_ID = new Map<string, string>(EQUIP_SLOT_DEFS.map((d) => [d.id, d.label]));

const SVG_BOLT = `<svg class="cs-ico-svg" viewBox="0 0 20 20" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M11.3 1.7a.75.75 0 0 1 .48.86l-1.35 5.19h4.82a.75.75 0 0 1 .59 1.21l-6.6 8.6a.75.75 0 0 1-1.32-.64l1.34-5.17H4.75a.75.75 0 0 1-.59-1.21l6.6-8.6a.75.75 0 0 1 .54-.24Z"/></svg>`;
const SVG_UNDO = `<svg class="cs-ico-svg" viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 7.5H12a4.5 4.5 0 1 1 0 9H9.5"/><path d="M7.5 4.5 4.5 7.5l3 3"/></svg>`;
const SVG_INFO = `<svg class="cs-ico-svg" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7.5"/><path d="M10 9.2v4.3"/><circle cx="10" cy="6.4" r=".75" fill="currentColor" stroke="none"/></svg>`;
const SVG_CART_PLUS = `<svg class="cs-ico-svg" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5h2.2l1.6 8.2a1.4 1.4 0 0 0 1.38 1.13h6.8a1.4 1.4 0 0 0 1.36-1.08L17 6.5H6.2"/><circle cx="8.2" cy="16.2" r="1.2" fill="currentColor" stroke="none"/><circle cx="14.2" cy="16.2" r="1.2" fill="currentColor" stroke="none"/><path d="M11.6 8.3v3m-1.5-1.5h3"/></svg>`;
const SVG_BAG = `<svg class="cs-ico-svg" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.8 6.8V5.6a3.2 3.2 0 1 1 6.4 0v1.2"/><rect x="3.5" y="6.8" width="13" height="10.2" rx="2.5"/></svg>`;
const SVG_CHECK = `<svg class="cs-ico-svg" viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.5 10.5 3.5 3.5 7.5-8"/></svg>`;
const SVG_TOAST_OK = `<svg class="cs-toast-ico" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7.5" stroke-opacity="0.45"/><path d="m6.8 10.3 2.1 2.1 4.4-4.7"/></svg>`;
const SVG_TOAST_ERR = `<svg class="cs-toast-ico" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="7.5" stroke-opacity="0.5"/><path d="M10 6.5v4.3"/><circle cx="10" cy="13.7" r=".8" fill="currentColor" stroke="none"/></svg>`;
const SVG_TOAST_INFO = `<svg class="cs-toast-ico" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.2 11.7 8l4.8 1.7-4.8 1.7L10 16.2l-1.7-4.8L3.5 9.7 8.3 8 10 3.2Z"/></svg>`;
const SVG_CLOSE_SM = `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>`;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function rarityBadgeText(tier: "ssr" | "sr" | "r" | "n"): string {
  if (tier === "ssr") return "SSR ★★★★★";
  if (tier === "sr") return "SR ★★★★";
  if (tier === "r") return "R ★★★";
  return "N";
}

/** Builds a 2×2 real-piece Lookbook Mosaic for Costume Packages (Hair/Top/Bottom/Weapon) using remastered icons! */
function renderCardArtHtml(item: CashShopCatalogItem, state: CashShopState): string {
  const s = item.spec;
  if (s.packageItems.length >= 2) {
    const priorityOrder = [
      "EP_DEFENCE_HAIR",
      "EP_DEFENCE_BODY",
      "EP_DEFENCE_LEG",
      "EP_WEAPON_HAND",
      "EP_ONEPIECE_FASHION",
      "EP_DEFENCE_HAND",
      "EP_DEFENCE_FOOT",
    ];
    const withIcons = s.packageItems.filter((c) => Boolean(c.icon));
    const ordered = [...withIcons].sort((a, b) => {
      const ia = priorityOrder.indexOf(a.equipPos ?? "");
      const ib = priorityOrder.indexOf(b.equipPos ?? "");
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    const tiles = ordered.slice(0, 4);
    if (tiles.length >= 2) {
      return `<div class="cs-gcard-icon-frame mosaic">
        ${tiles
          .map(
            (c) =>
              `<img src="${state.resolveIconUrl(c.icon ?? "")}" alt="${escapeHtml(c.name)}" loading="lazy" decoding="async" />`
          )
          .join("")}
      </div>`;
    }
  }
  return `<div class="cs-gcard-icon-frame">
    <img src="${item.iconUrl}" alt="${escapeHtml(s.name)}" loading="lazy" decoding="async" />
  </div>`;
}

function heroAvatarUrl(baseUrl: string, heroId: string): string {
  return `${baseUrl}/lobby/btn_${heroId}.png`;
}

function heroCutinUrl(baseUrl: string, heroId: string): string {
  return `${baseUrl}/lobby/cutin_${heroId === "all" ? "elsword" : heroId}.png`;
}

export function renderCashShopDom(
  mountEl: HTMLElement,
  state: CashShopState,
  ui: CashShopUiState,
  actions: CashShopDomActions
): void {
  const prevGridScroll = mountEl.querySelector<HTMLElement>(".cs-main-scroll")?.scrollTop ?? 0;
  const prevShelfScroll = mountEl.querySelector<HTMLElement>(".cs-shelf-rail")?.scrollLeft ?? 0;
  const prevSubCatScroll = mountEl.querySelector<HTMLElement>(".cs-subcats")?.scrollLeft ?? 0;
  const prevPaperdollScroll = mountEl.querySelector<HTMLElement>(".cs-paperdoll-rail")?.scrollTop ?? 0;
  const prevAccRailScroll = mountEl.querySelector<HTMLElement>(".cs-acc-rail")?.scrollTop ?? 0;
  const prevHeroPopScroll = mountEl.querySelector<HTMLElement>(".cs-hero-pop-grid")?.scrollTop ?? 0;
  const prevDetailScroll = mountEl.querySelector<HTMLElement>(".cs-detail-scroll")?.scrollTop ?? 0;
  const prevToolsScroll = mountEl.querySelector<HTMLElement>(".cs-tools-body")?.scrollTop ?? 0;
  const prevStudioScroll = mountEl.querySelector<HTMLElement>(".cs-studio-body")?.scrollTop ?? 0;
  const prevSearchEl = mountEl.querySelector<HTMLInputElement>("#cs-search-input");
  const prevMobSearchEl = mountEl.querySelector<HTMLInputElement>("#cs-mob-search-input");
  const activeSearchId =
    document.activeElement === prevSearchEl
      ? "cs-search-input"
      : document.activeElement === prevMobSearchEl
        ? "cs-mob-search-input"
        : null;
  const searchSelStart =
    activeSearchId === "cs-search-input"
      ? (prevSearchEl?.selectionStart ?? null)
      : activeSearchId === "cs-mob-search-input"
        ? (prevMobSearchEl?.selectionStart ?? null)
        : null;

  const cartCount = state.getCartCount();
  const unclaimedCount = state.getUnclaimedLockerCount();
  const pageData = state.queryPage();
  const visibleItems = pageData.items;
  const subCats = state.getSubCategoriesForTab();
  const selItem = state.getSelectedItem();
  const fitting = state.getFittingRoomSummary();
  const fittingBySlot = new Map(fitting.slots.map((s) => [s.slot, s]));
  const activeHeroName = CASHSHOP_HERO_LABELS[state.activeHeroId] ?? state.activeHeroId;
  const effHero = state.getEffectiveHeroFilter();
  const effHeroName = CASHSHOP_HERO_LABELS[effHero] ?? effHero;

  const accEquippedCount = state.getFittingAccessoryCount();
  const accSlotCounts = state.getAccessorySlotCounts();
  const accTotalCount = accSlotCounts[0]?.total ?? 0;

  // --- LEFT / TOP: Live 3D Fashion Studio Runway ---
  // Left Rail: 6 Core Costume Sockets (Hair, Top, Bottom, Gloves, Shoes, Weapon)
  const paperdollHtml = `<div class="cs-paperdoll-rail${ui.paperdollOpen ? " mob-open" : ""}" aria-label="Live Dress-Up Costume Slots">
    ${PAPERDOLL_SLOTS.map((ps) => {
      const hit =
        fittingBySlot.get(ps.slotId) ??
        (ps.slotId === "costume_top" ? fittingBySlot.get("costume_suit") : undefined);
      if (hit) {
        const pinned = state.isSlotPinned(hit.slot as import("../inventory/types").EquipSlotId);
        return `<div class="cs-pd-socket filled${pinned ? " pinned" : ""}" title="${escapeHtml(hit.name)}${pinned ? " (Pinned for Style)" : ""}">
          <button type="button" class="cs-pd-jump" data-pd-shelf="${ps.shelf}">
            <img src="${hit.iconUrl}" alt="${escapeHtml(ps.label)}" />
          </button>
          <button type="button" class="cs-pd-pin${pinned ? " active" : ""}" data-pin-slot="${hit.slot}" aria-label="${pinned ? "Unpin" : "Pin"} ${escapeHtml(ps.label)}" title="${pinned ? "Unpin piece" : "Pin piece when styling"}">📌</button>
          <button type="button" class="cs-pd-strip" data-remove-slot="${hit.slot}" aria-label="Remove ${escapeHtml(ps.label)}">✕</button>
        </div>`;
      }
      return `<button type="button" class="cs-pd-socket empty" data-pd-shelf="${ps.shelf}" title="Browse ${ps.label}">
        <span class="cs-pd-ico">${ps.icon}</span>
        <span class="cs-pd-lbl">${ps.label}</span>
      </button>`;
    }).join("")}
  </div>`;

  // Right Rail: Dedicated Multi-Slot 8-Accessory Studio Dock (ALL 8 KOG Accessory Sub-Slots Simultaneously!)
  const accessoryRailHtml = `<div class="cs-acc-rail${ui.accRailOpen ? " mob-open" : ""}" aria-label="Live 8-Slot Accessory Dock">
    <div class="cs-acc-rail-head">
      <span class="cs-acc-rail-badge" title="Equipped Accessories (${accEquippedCount} of 8 slots)">💎 ${accEquippedCount}/8</span>
      ${
        accEquippedCount > 0
          ? `<button type="button" class="cs-acc-rail-clear" data-action="clear-acc" title="Remove all ${accEquippedCount} equipped accessories" aria-label="Clear all accessories">↺</button>`
          : ""
      }
    </div>
    <div class="cs-acc-rail-list">
      ${ACCESSORY_SLOT_DEFS.map((def) => {
        const slotId = def.id as AccessorySlotId;
        const hit = fittingBySlot.get(slotId);
        const isActiveSlot =
          state.activePillar === "dressup" &&
          state.activeShelf === "acc" &&
          state.activeAccSlotFilter === slotId;
        if (hit) {
          const pinned = state.isSlotPinned(slotId);
          return `<div class="cs-pd-socket cs-acc-socket filled${pinned ? " pinned" : ""}${isActiveSlot ? " active-slot" : ""}" title="${escapeHtml(def.label)}: ${escapeHtml(hit.name)}${pinned ? " (Pinned)" : ""} — Click to swap">
            <button type="button" class="cs-pd-jump" data-acc-jump="${slotId}">
              <img src="${hit.iconUrl}" alt="${escapeHtml(def.label)}" />
              <span class="cs-acc-tag">${escapeHtml(def.shortLabel)}</span>
            </button>
            <button type="button" class="cs-pd-pin${pinned ? " active" : ""}" data-pin-slot="${slotId}" aria-label="${pinned ? "Unpin" : "Pin"} ${escapeHtml(def.label)}" title="${pinned ? "Unpin accessory" : "Pin accessory when styling"}">📌</button>
            <button type="button" class="cs-pd-strip" data-remove-slot="${slotId}" aria-label="Remove ${escapeHtml(def.label)}">✕</button>
          </div>`;
        }
        return `<button type="button" class="cs-pd-socket cs-acc-socket empty${isActiveSlot ? " active-slot" : ""}" data-acc-jump="${slotId}" title="Browse ${escapeHtml(def.label)} Accessories">
          <span class="cs-pd-ico">${def.emptyIcon}</span>
          <span class="cs-pd-lbl">${escapeHtml(def.shortLabel)}</span>
        </button>`;
      }).join("")}
    </div>
  </div>`;

  const isBusy = Boolean(ui.purchaseInFlight);
  const canAffordLook = !isBusy && fitting.slots.length > 0 && state.balance >= fitting.totalCost;
  const pinnedSlotsCount = state.getPinnedSlots().length;
  const styledLook = state.lastStyledLook;
  const styledBreakdownTip = styledLook
    ? `${styledLook.strategyLabel} · ${styledLook.registerLabel} · Color ${styledLook.score.colorScore}/35 · Theme ${styledLook.score.themeScore}/25 · Register ${styledLook.score.registerScore}/20 · Pairs ${styledLook.score.pairScore}/12 · ${styledLook.score.chromaticBudgetOk ? "60-30-10 OK" : `${styledLook.score.chromaticFamilyCount} Hues`}`
    : "";
  const styledBadgeHtml =
    styledLook && fitting.slots.length > 0
      ? `<div class="cs-styled-look-meta" aria-label="Curated Fashion Harmony Summary" title="${escapeHtml(styledBreakdownTip)}">
          <span class="cs-swatch-strip" aria-hidden="true">${styledLook.swatches
            .slice(0, 4)
            .map((hex) => `<span class="cs-swatch-dot" style="background:${escapeHtml(hex)}"></span>`)
            .join("")}</span>
          <span class="cs-styled-look-title">${escapeHtml(styledLook.spicyMode ? "🌶️" : FASHION_THEME_LABELS[styledLook.themeId]?.icon ?? "✨")} ${escapeHtml(styledLook.lookTitle)}</span>
          ${styledLook.spicyMode ? `<span class="cs-styled-spicy-tag">🌶️ Spicy</span>` : `<span class="cs-styled-reg-tag">${escapeHtml(styledLook.registerLabel)}</span>`}
          <span class="cs-styled-harmony-pill">${styledLook.score.totalScore}%</span>
        </div>`
      : "";
  const canPrevLook = state.canStepLookHistory(-1);
  const canNextLook = state.canStepLookHistory(1);
  const historyBtnsHtml =
    canPrevLook || canNextLook
      ? `<div class="cs-fitting-hist" role="group" aria-label="Look History">
          <button type="button" class="cs-btn-ghost sm cs-hist-btn" data-look-step="-1" ${canPrevLook ? "" : "disabled"} title="Restore Previous Styled Look" aria-label="Previous Styled Look">◀</button>${
            canNextLook
              ? `<button type="button" class="cs-btn-ghost sm cs-hist-btn" data-look-step="1" title="Next Styled Look" aria-label="Next Styled Look">▶</button>`
              : ""
          }
        </div>`
      : "";
  const fittingVisibleThumbs = fitting.slots.slice(0, 4);
  const fittingExtraCount = Math.max(0, fitting.slots.length - fittingVisibleThumbs.length);
  const fittingThumbsHtml = `<div class="cs-fitting-thumbs" aria-hidden="true">
    ${fittingVisibleThumbs
      .map(
        (sl) =>
          `<span class="cs-fitting-thumb"><img src="${sl.iconUrl}" alt="" loading="lazy" decoding="async" /></span>`
      )
      .join("")}
    ${fittingExtraCount > 0 ? `<span class="cs-fitting-thumb-more">+${fittingExtraCount}</span>` : ""}
  </div>`;
  const fittingPieceSummary =
    fitting.uniqueProductNos.length < fitting.slots.length && fitting.uniqueProductNos.length === 1
      ? `Set · ${fitting.slots.length} pcs`
      : `${fitting.slots.length} ${fitting.slots.length === 1 ? "pc" : "pcs"}`;
  const fittingShortfall = Math.max(0, fitting.totalCost - state.balance);
  const buyLookTitle = isBusy
    ? "Settling order..."
    : fittingShortfall > 0
      ? `Need ${fittingShortfall.toLocaleString()} more AST — tap + in the header to top up`
      : `Purchase and equip all ${fitting.slots.length} previewed pieces (${fitting.totalCost.toLocaleString()} AST)`;
  const fittingTrayHtml =
    fitting.slots.length > 0
      ? `<div class="cs-fitting-tray" role="region" aria-label="3D Fitting Room Outfit Checkout">
          ${styledBadgeHtml}
          <div class="cs-fitting-bar">
            <div class="cs-fitting-left">
              ${historyBtnsHtml}
              <button type="button" class="cs-btn-ghost sm cs-fitting-clear-btn" data-action="clear-fitting" title="Clear all ${fitting.slots.length} previewed pieces from 3D Studio" aria-label="Clear ${fitting.slots.length} previewed pieces">
                ${SVG_UNDO}
                <span class="cs-fitting-clear-lbl">Clear</span>
              </button>
              <div class="cs-fitting-summary" title="${fitting.slots.map((sl) => escapeHtml(sl.name)).join(" · ")}">
                ${fittingThumbsHtml}
                <span class="cs-fitting-count">${fittingPieceSummary}</span>
              </div>
            </div>
            <span class="cs-fitting-divider" aria-hidden="true"></span>
            <button type="button" class="cs-btn-gacha-gold cs-buy-look-btn" data-action="buy-look" title="${escapeHtml(buyLookTitle)}" ${canAffordLook ? "" : "disabled"}>
              ${isBusy ? "⏳ Settling…" : `${SVG_BOLT}<span>Buy Look</span><span class="cs-cta-sep" aria-hidden="true">·</span><span class="cs-cta-price">${fitting.totalCost.toLocaleString()} AST</span>`}
            </button>
          </div>
        </div>`
      : `<span class="cs-runway-watermark" aria-hidden="true">↔ 360°</span>`;

  const themePickOpts: readonly { id: FashionThemeId | ""; label: string; icon: string }[] = [
    { id: "", label: "All", icon: "✨" },
    { id: "royal", label: "Royal", icon: "👑" },
    { id: "celestial", label: "Celestial", icon: "☀️" },
    { id: "gothic", label: "Gothic", icon: "🦇" },
    { id: "cyber", label: "Cyber", icon: "⚡" },
    { id: "street", label: "Street", icon: "🎧" },
    { id: "oriental", label: "Oriental", icon: "🐉" },
  ];
  const styleVibeChipsHtml = `<div class="cs-style-vibe-section">
    <div class="cs-style-vibe-row-head">
      <div class="cs-style-vibe-lbl">Stylist Vibe</div>
      <button type="button" class="cs-spicy-switch${state.spicyMode ? " active" : ""}" data-action="toggle-spicy" aria-pressed="${state.spicyMode ? "true" : "false"}" title="Toggle 7-lane Spicy Allure couture (Swim, Dark Siren, Maid, Rebel, Silk, Muse & Remix)">
        🌶️ Spicy ${state.spicyMode ? "ON" : "OFF"}
      </button>
    </div>
    ${
      state.spicyMode
        ? `<div class="cs-style-vibe-lbl">Spicy Heat</div>
    <div class="cs-style-mini-row">
      ${SPICY_HEAT_OPTIONS.map(
        (h) =>
          `<button type="button" class="cs-mini-filter-chip${state.spicyHeat === h.id ? " active" : ""}" data-spicy-heat="${h.id}">${h.icon} ${h.label}</button>`
      ).join("")}
    </div>
    <div class="cs-style-vibe-lbl">Spicy Allure Lane</div>
    <div class="cs-style-mini-row">
      ${SPICY_LANE_OPTIONS.map(
        (lane) =>
          `<button type="button" class="cs-mini-filter-chip${state.activeSpicyLane === lane.id ? " active" : ""}" data-spicy-lane="${lane.id}">${lane.icon} ${lane.label}</button>`
      ).join("")}
    </div>`
        : ""
    }
    <div class="cs-style-vibe-grid">
      ${STYLE_MODE_OPTIONS.map(
        (opt) =>
          `<button type="button" class="cs-vibe-chip${state.activeStyleMode === opt.id ? " active" : ""}" data-style-mode="${opt.id}" title="${escapeHtml(opt.hint)}">${opt.icon} ${opt.label}</button>`
      ).join("")}
    </div>
    <div class="cs-style-vibe-lbl">Theme Focus</div>
    <div class="cs-style-mini-row">
      ${themePickOpts
        .map(
          (th) =>
            `<button type="button" class="cs-mini-filter-chip${(state.activeStyleTheme ?? "") === th.id ? " active" : ""}" data-style-theme="${th.id}">${th.icon} ${th.label}</button>`
        )
        .join("")}
    </div>
    <div class="cs-style-vibe-lbl">Color Mood</div>
    <div class="cs-style-mini-row">
      ${COLOR_MOOD_OPTIONS.map(
        (m) =>
          `<button type="button" class="cs-mini-filter-chip${state.activeColorMood === m.id ? " active" : ""}" data-style-mood="${m.id}">${m.icon} ${m.label}</button>`
      ).join("")}
    </div>
  </div>`;

  const studioPopHtml = ui.studioMenuOpen
    ? `<div class="cs-detail-backdrop cs-studio-backdrop" data-action="close-studio-menu"></div>
      <div class="cs-studio-popover" role="dialog" aria-label="3D Studio Camera & Stylist Controls">
        <div class="cs-sheet-grabber" aria-hidden="true"><span></span></div>
        <div class="cs-hero-pop-head cs-studio-pop-head">
          <span>3D Studio & Stylist</span>
          <button type="button" class="cs-close-btn" data-action="close-studio-menu" aria-label="Close studio controls">✕</button>
        </div>
        <div class="cs-studio-body">
          ${styleVibeChipsHtml}
          ${
            fitting.slots.length > 0
              ? `<button type="button" class="cs-cam-pill${ui.compareBaseLook ? " active" : ""}" data-action="toggle-compare">👁 ${ui.compareBaseLook ? "Show Styled" : "Compare Base"}</button>`
              : ""
          }
          <button type="button" class="cs-cam-pill${ui.awakenedPreview ? " active-fire" : ""}" data-action="toggle-awaken">🔥 Awaken ${ui.awakenedPreview ? "ON" : "OFF"}</button>
          <button type="button" class="cs-cam-pill${ui.posePreview === "action" ? " active" : ""}" data-action="toggle-pose">🎭 ${ui.posePreview === "action" ? "Idle Pose" : "Action Pose"}</button>
          <button type="button" class="cs-cam-pill${ui.cameraZoom === "closeup" ? " active" : ""}" data-action="toggle-zoom">${ui.cameraZoom === "closeup" ? "🧍 Full Body" : "🔍 Close-Up"}</button>
          <button type="button" class="cs-cam-pill" data-action="reset-cam">↺ Reset Angle</button>
        </div>
      </div>`
    : "";

  const activeStyleOpt = STYLE_MODE_OPTIONS.find((o) => o.id === state.activeStyleMode) ?? STYLE_MODE_OPTIONS[0];
  const runwayHtml = `<section class="cs-runway" aria-label="Live 3D Dress-Up Studio">
    <div class="cs-runway-top">
      <div class="cs-runway-hero-pill cs-desk-only-pill">
        <img src="${heroAvatarUrl(state.baseUrl, state.activeHeroId)}" alt="${escapeHtml(activeHeroName)}" />
        <div>
          <div class="cs-runway-hero-name">${escapeHtml(activeHeroName)}</div>
          <div class="cs-runway-hint">↔ 360° Studio</div>
        </div>
      </div>
      <button type="button" class="cs-cam-pill cs-mob-slots-trigger${ui.paperdollOpen ? " active" : ""}" data-action="toggle-paperdoll" title="Toggle Costume Slots">
        👗${fitting.slots.length - accEquippedCount > 0 ? ` ${fitting.slots.length - accEquippedCount}` : ""}
      </button>
      <button type="button" class="cs-cam-pill cs-mob-slots-trigger cs-mob-acc-trigger${ui.accRailOpen ? " active" : ""}" data-action="toggle-acc-rail" title="Toggle 8-Slot Accessory Dock">
        💎 ${accEquippedCount}/8
      </button>
      <div class="cs-runway-cam-btns">
        <button type="button" class="cs-cam-pill style-me${state.spicyMode ? " is-spicy-armed" : ""}" data-action="style-me" title="${pinnedSlotsCount > 0 ? `Build coordinated outfit around ${pinnedSlotsCount} pinned piece(s)` : state.spicyMode ? "Instant High-Allure Spicy Makeover!" : `Instant Coordinated Makeover (${escapeHtml(activeStyleOpt.label)})`}">${pinnedSlotsCount > 0 ? `📌 Style (${pinnedSlotsCount})` : state.spicyMode ? "🌶️ Style" : "🎲 Style"}</button>
        <button type="button" class="cs-cam-pill spicy-toggle${state.spicyMode ? " active-spicy" : ""}" data-action="toggle-spicy" aria-pressed="${state.spicyMode ? "true" : "false"}" title="Toggle Spicy Allure Mode (Sleek Swimwear, Dark Siren, Maid & Glam Couture)">🌶️ Spicy</button>
        <button type="button" class="cs-cam-pill cs-mob-studio-trigger${ui.studioMenuOpen ? " active" : ""}" data-action="toggle-studio-menu" title="3D Studio & Stylist Vibe Controls">🎬 Studio</button>
        <div class="cs-desk-cam-group">
          <button type="button" class="cs-cam-pill${ui.studioMenuOpen ? " active" : ""}" data-action="toggle-studio-menu" title="Choose Stylist Vibe (${escapeHtml(activeStyleOpt.label)})">${activeStyleOpt.icon} Vibe</button>
          ${
            fitting.slots.length > 0
              ? `<button type="button" class="cs-cam-pill${ui.compareBaseLook ? " active" : ""}" data-action="toggle-compare" title="Compare Styled Look vs Base Equipped Look">👁 ${ui.compareBaseLook ? "Styled" : "Compare"}</button>`
              : ""
          }
          <button type="button" class="cs-cam-pill${ui.awakenedPreview ? " active-fire" : ""}" data-action="toggle-awaken" title="Preview Awakening Hyper Mesh & Glow">🔥 Awaken</button>
          <button type="button" class="cs-cam-pill${ui.posePreview === "action" ? " active" : ""}" data-action="toggle-pose" title="Toggle Idle / Weapon Action Pose">🎭 Pose</button>
          <button type="button" class="cs-cam-pill${ui.cameraZoom === "closeup" ? " active" : ""}" data-action="toggle-zoom" title="Toggle Close-Up / Full Body">
            ${ui.cameraZoom === "closeup" ? "🧍 Full" : "🔍 Zoom"}
          </button>
          <button type="button" class="cs-cam-pill" data-action="reset-cam" title="Reset 3D Angle">↺</button>
        </div>
      </div>
    </div>
    <div class="cs-runway-mid">
      ${paperdollHtml}
      <div class="cs-spin-pad" data-spin-pad="1" aria-label="Drag to rotate character 360 degrees"></div>
      ${accessoryRailHtml}
    </div>
    ${fittingTrayHtml}
  </section>`;

  // --- RIGHT / BOTTOM: 4-Pillar Flagship Gacha Boutique Drawer ---
  const pillarBarHtml =
    state.viewMode === "browse"
      ? `<nav class="cs-pillar-bar" role="tablist" aria-label="Boutique Navigation">
          ${BOUTIQUE_PILLARS.map((pl) => {
            const active = state.activePillar === pl.id && !state.searchQuery.trim() ? " active" : "";
            return `<button type="button" class="cs-pillar-btn${active}" data-cs-pillar="${pl.id}">
              <span class="cs-pillar-ico">${pl.icon}</span>
              <span>${pl.label}</span>
            </button>`;
          }).join("")}
        </nav>`
      : "";

  const dressupShelfHtml =
    state.viewMode === "browse" && state.activePillar === "dressup" && !state.searchQuery.trim()
      ? `<div class="cs-shelf-rail" role="tablist" aria-label="Dress-Up Body Slots">
          ${DRESSUP_SHELVES.map((sh) => {
            const active = state.activeShelf === sh.id ? " active" : "";
            const worn = state.hasFittingInShelf(sh.id);
            return `<button type="button" class="cs-shelf-btn${active}${worn ? " has-worn" : ""}" data-cs-shelf="${sh.id}">
              <span class="cs-shelf-ico">${sh.icon}</span>
              <span class="cs-shelf-lbl">${sh.label}</span>
              ${worn ? `<span class="cs-worn-dot" aria-hidden="true"></span>` : ""}
            </button>`;
          }).join("")}
        </div>`
      : state.viewMode === "browse" && state.activePillar === "companions" && !state.searchQuery.trim()
        ? `<div class="cs-shelf-rail" role="tablist" aria-label="Pets and Mounts Shelves">
            ${COMPANION_SHELVES.map((sh) => {
              const active = state.activeShelf === sh.id ? " active" : "";
              return `<button type="button" class="cs-shelf-btn${active}" data-cs-shelf="${sh.id}">
                <span class="cs-shelf-ico">${sh.icon}</span>
                <span class="cs-shelf-lbl">${sh.label}</span>
              </button>`;
            }).join("")}
          </div>`
        : "";

  const wishCount = state.getWishlistCount();
  const quickFilterHtml =
    state.viewMode === "browse" && !state.searchQuery.trim()
      ? `<div class="cs-qfilter-bar" role="group" aria-label="Quick Rarity & Wishlist Filters">
          <button type="button" class="cs-qchip${state.quickFilter === "all" ? " active" : ""}" data-cs-qfilter="all">All</button>
          <button type="button" class="cs-qchip ssr${state.quickFilter === "ssr" ? " active" : ""}" data-cs-qfilter="ssr">★ SSR Only</button>
          <button type="button" class="cs-qchip fx${state.quickFilter === "fx" ? " active" : ""}" data-cs-qfilter="fx">✦ FX Glow</button>
          <button type="button" class="cs-qchip wish${state.quickFilter === "wishlist" ? " active" : ""}" data-cs-qfilter="wishlist">♥ Wishlist${wishCount > 0 ? ` (${wishCount})` : ""}</button>
        </div>`
      : "";

  const showAccSlotBar =
    state.viewMode === "browse" &&
    !state.searchQuery.trim() &&
    state.activePillar === "dressup" &&
    state.activeShelf === "acc";

  const showCompanionCatBar =
    state.viewMode === "browse" &&
    !state.searchQuery.trim() &&
    state.activePillar === "companions" &&
    state.activeShelf === "pets";

  const COMPANION_CAT_PILLS: readonly { id: "All" | "Mascots" | "Mythic" | "Arcane" | "Event"; label: string }[] = [
    { id: "All", label: "✦ All Pets" },
    { id: "Mascots", label: "🐾 Mascots" },
    { id: "Mythic", label: "✨ Mythic" },
    { id: "Arcane", label: "🔮 Arcane" },
    { id: "Event", label: "🎃 Event" },
  ];

  const subCatsHtml = showCompanionCatBar
    ? `<div class="cs-subcats" role="tablist" aria-label="Pet Collections">
        ${COMPANION_CAT_PILLS.map((cp) => {
          const active = state.activeCompanionCategory === cp.id;
          return `<button type="button" role="tab" aria-selected="${active}" class="cs-sub-pill${active ? " active" : ""}" data-comp-cat="${cp.id}">${cp.label}</button>`;
        }).join("")}
      </div>`
    : showAccSlotBar
    ? `<div class="cs-subcats cs-acc-subcats" role="tablist" aria-label="Accessory Sub-Slots">
        <button type="button" role="tab" aria-selected="${state.activeAccSlotFilter === "all"}" class="cs-sub-pill${state.activeAccSlotFilter === "all" ? " active" : ""}" data-acc-filter="all">
          ✦ All (${accTotalCount})
        </button>
        ${ACCESSORY_SLOT_DEFS.map((def) => {
          const slotId = def.id as AccessorySlotId;
          const cnt = accSlotCounts.find((c) => c.slot === slotId)?.count ?? 0;
          if (cnt === 0 && !fittingBySlot.has(slotId)) return "";
          const worn = fittingBySlot.has(slotId);
          const active = state.activeAccSlotFilter === slotId;
          return `<button type="button" role="tab" aria-selected="${active}" class="cs-sub-pill${active ? " active" : ""}${worn ? " has-worn" : ""}" data-acc-filter="${slotId}">
            <span>${def.emptyIcon} ${escapeHtml(def.label)}</span>
            <em class="cs-sub-cnt">${cnt}</em>
            ${worn ? `<span class="cs-sub-dot" aria-hidden="true"></span>` : ""}
          </button>`;
        }).join("")}
      </div>`
    : state.viewMode === "browse" &&
        !state.searchQuery.trim() &&
        state.quickFilter === "all" &&
        state.activePillar === "dressup" &&
        subCats.length > 1 &&
        state.activeShelf === "acc"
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

  // Flagship Gacha Spotlight Banner Carousel with Real 512×512 KOM Hero Anime Cut-In!
  const banners =
    state.viewMode === "browse" &&
    state.activePillar === "showcase" &&
    !state.searchQuery.trim() &&
    pageData.page === 1
      ? state.getSpotlightBanners(3)
      : [];

  const safeBannerIdx = banners.length > 0 ? ((ui.bannerIndex % banners.length) + banners.length) % banners.length : 0;
  const bannerItem = banners[safeBannerIdx] ?? null;

  const gachaBannerHtml = bannerItem
    ? (() => {
        const bs = bannerItem.spec;
        const bHero = state.getItemHeroId(bannerItem);
        const bCompat = state.isItemCompatibleWithActiveHero(bannerItem);
        const bWorn = state.isProductInFittingRoom(bs.productNo);
        const bPieces = bs.packageItems.length > 0 ? `${bs.packageItems.length}-Piece SSR Set` : `${bs.categoryLabel} · FX`;
        const dotsHtml =
          banners.length > 1
            ? `<div class="cs-banner-dots">
                ${banners
                  .map(
                    (_, i) =>
                      `<button type="button" class="cs-bdot${i === safeBannerIdx ? " active" : ""}" data-banner-idx="${i}" aria-label="Spotlight ${i + 1}"></button>`
                  )
                  .join("")}
              </div>`
            : "";
        return `<div class="cs-gacha-banner">
          <img class="cs-banner-cutin" src="${heroCutinUrl(state.baseUrl, bHero)}" alt="" aria-hidden="true" />
          <div class="cs-banner-art${bs.packageItems.length >= 2 ? " mosaic" : ""}">
            ${
              bs.packageItems.length >= 2
                ? bs.packageItems
                    .filter((c) => Boolean(c.icon))
                    .slice(0, 4)
                    .map((c) => `<img src="${state.resolveIconUrl(c.icon ?? "")}" alt="${escapeHtml(c.name)}" decoding="async" />`)
                    .join("")
                : `<img src="${bannerItem.iconUrl}" alt="${escapeHtml(bs.name)}" decoding="async" />`
            }
            <span class="cs-banner-ssr">SSR ★★★★★</span>
          </div>
          <div class="cs-banner-info">
            <div class="cs-banner-kicker">${escapeHtml(effHeroName.toUpperCase())} FEATURED · ${escapeHtml(bPieces)}</div>
            <div class="cs-banner-title">${escapeHtml(bs.name)}</div>
            <div class="cs-banner-acts">
              ${
                bCompat
                  ? `<button type="button" class="cs-btn-try-sm${bWorn ? " worn" : ""}" data-banner-try="${bs.productNo}">
                      ${bWorn ? "✓ Wearing Set" : "👁 Try Full Set"}
                    </button>
                    <button type="button" class="cs-btn-gacha-gold sm" data-buy-equip="${bs.productNo}" ${!isBusy && state.balance >= bs.salePrice ? "" : "disabled"}>
                      ${isBusy ? "⏳…" : `⚡ ${bs.salePrice.toLocaleString()} AST`}
                    </button>`
                  : `<button type="button" class="cs-btn-gacha-gold sm" data-buy-bag="${bs.productNo}" ${!isBusy && state.balance >= bs.salePrice ? "" : "disabled"}>
                      ${isBusy ? "⏳…" : `🎒 Buy for ${escapeHtml(effHeroName)} · ${bs.salePrice.toLocaleString()} AST`}
                    </button>`
              }
            </div>
            ${dotsHtml}
          </div>
        </div>`;
      })()
    : "";

  let mainContentHtml = "";
  const cartRows = state.getCart();
  const cartTotal = state.getCartTotal();
  const lockerEntries = state.getLockerEntries();
  if (state.viewMode === "cart") {
    mainContentHtml =
      cartRows.length === 0
        ? `<div class="cs-empty-state">
            <div class="cs-empty-ico">🛒</div>
            <div class="cs-empty-title">Shopping Cart is Empty</div>
            <div class="cs-empty-sub">Tap the Cart button in the footer to queue multiple outfits or accessories.</div>
            <button type="button" class="cs-btn-gacha-gold" data-cs-view="browse">Browse Boutique</button>
          </div>`
        : `<div class="cs-list-wrap">
            <div class="cs-list-head">
              <span>Shopping Cart (${cartCount})</span>
              <span class="cs-list-total">Total: <b>${cartTotal.toLocaleString()} AST</b></span>
            </div>
            ${cartRows
              .map(
                ({ entry, item }) => `<div class="cs-cart-row">
                  <img class="cs-row-ico" src="${item.iconUrl}" alt="${escapeHtml(item.spec.name)}" />
                  <div class="cs-row-info">
                    <div class="cs-row-name">${escapeHtml(item.spec.name)}</div>
                    <div class="cs-row-meta">${escapeHtml(item.spec.categoryLabel)} · ${item.spec.salePrice.toLocaleString()} AST</div>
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
          </div>`;
  } else if (state.viewMode === "locker") {
    mainContentHtml =
      lockerEntries.length === 0
        ? `<div class="cs-empty-state">
            <div class="cs-empty-ico">📦</div>
            <div class="cs-empty-title">Cash Locker is Empty</div>
            <div class="cs-empty-sub">Cart & Locker purchases arrive here ready to claim into your Item Bag.</div>
            <button type="button" class="cs-btn-gacha-gold" data-cs-view="browse">Browse Boutique</button>
          </div>`
        : `<div class="cs-list-wrap">
            <div class="cs-list-head">
              <span>Cash Locker (${unclaimedCount} unclaimed)</span>
              <span class="cs-list-total">${lockerEntries.length} ${lockerEntries.length === 1 ? "order" : "orders"}</span>
            </div>
            ${lockerEntries
              .map(
                (e) => `<div class="cs-locker-row${e.claimed ? " claimed" : ""}">
                  <img class="cs-row-ico" src="${e.iconUrl}" alt="${escapeHtml(e.name)}" />
                  <div class="cs-row-info">
                    <div class="cs-row-name">${escapeHtml(e.name)} <span class="cs-qty-tag">×${e.quantity}</span></div>
                    <div class="cs-row-meta">#${e.transNo} · ${escapeHtml(e.categoryLabel)} · ${e.paidPrice.toLocaleString()} AST</div>
                  </div>
                  ${
                    e.claimed
                      ? `<span class="cs-claimed-pill">In Bag ✓</span>`
                      : `<div class="cs-locker-row-acts">
                          <button type="button" class="cs-btn-green sm" data-claim-id="${escapeHtml(e.entryId)}" ${isBusy ? "disabled" : ""}>Claim</button>
                          <button type="button" class="cs-btn-gacha-gold sm" data-claim-equip-id="${escapeHtml(e.entryId)}" ${isBusy ? "disabled" : ""}>⚡ Equip</button>
                        </div>`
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
            <div class="cs-empty-ico">✨</div>
            <div class="cs-empty-title">No Matching Items</div>
            <div class="cs-empty-sub">Switch pillar, hero filter, or search term to explore more looks.</div>
          </div>`
        : `${gachaBannerHtml}
          <div class="cs-gacha-grid">
            ${visibleItems
              .map((item) => {
                const s = item.spec;
                const tier = state.getItemRarityTier(item);
                const isSel = s.productNo === state.selectedProductNo;
                const isWorn = state.isProductInFittingRoom(s.productNo);
                const isOwnedCompanion = Boolean(
                  s.companionKind &&
                    s.companionId &&
                    actions.isCompanionOwned?.(s.companionKind, s.companionId)
                );
                const isOwnedItem = isOwnedCompanion || state.isProductOwned(s.productNo);
                const wished = state.isWishlisted(s.productNo);
                const itemHero = state.getItemHeroId(item);
                const resolvedSlot = state.resolveCatalogItemSlot(item);
                const displayCat =
                  s.companionKind === "mount"
                    ? "Mount"
                    : s.companionCategory
                      ? s.companionCategory
                      : isAccessorySlot(resolvedSlot)
                        ? (SLOT_LABEL_BY_ID.get(resolvedSlot) ?? s.categoryLabel)
                        : s.categoryLabel;
                const subLabel =
                  state.heroFilter === "all" && itemHero !== "all"
                    ? `${CASHSHOP_HERO_LABELS[itemHero] ?? itemHero} · ${displayCat}`
                    : displayCat;
                return `<div
                  class="cs-gcard rarity-${tier}${isSel ? " selected" : ""}${isWorn || isOwnedCompanion ? " worn" : ""}"
                  data-cs-product="${s.productNo}"
                  role="button"
                  tabindex="0"
                >
                  <div class="cs-gcard-art">
                    ${renderCardArtHtml(item, state)}
                    <span class="cs-gcard-tier tier-${tier}">${rarityBadgeText(tier)}</span>
                    ${
                      isOwnedCompanion
                        ? `<span class="cs-gcard-pill worn">✓ OWNED</span>`
                        : isWorn
                          ? `<span class="cs-gcard-pill worn">✓ WEARING</span>`
                          : isOwnedItem
                            ? `<span class="cs-gcard-pill worn">✓ OWNED</span>`
                            : s.hasSpecialFx
                              ? `<span class="cs-gcard-pill fx">✦ FX</span>`
                              : s.packageItems.length > 0
                                ? `<span class="cs-gcard-pill set">SET · ${s.packageItems.length}</span>`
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
                      <span class="cs-gcard-sub">${escapeHtml(subLabel)}</span>
                      <span class="cs-gcard-price">◆ ${s.salePrice.toLocaleString()}</span>
                    </div>
                  </div>
                </div>`;
              })
              .join("")}
          </div>
          ${pagerHtml}`;
  }

  // --- COMPACT STICKY ACTION DOCK (Unified across Browse, Cart & Cash Locker) ---
  let actionDockHtml = "";
  if (state.viewMode === "browse" && selItem) {
    const s = selItem.spec;
    const h = selItem.handler;
    const tier = state.getItemRarityTier(selItem);
    const compat = state.isItemCompatibleWithActiveHero(selItem);
    const isCompanion = h.archetype === "summon" && Boolean(s.companionKind && s.companionId);
    const isOwnedCompanion = Boolean(
      isCompanion && s.companionKind && s.companionId && actions.isCompanionOwned?.(s.companionKind, s.companionId)
    );
    const isOwnedProduct = isOwnedCompanion || state.isProductOwned(s.productNo);
    const isWornSelected = state.isProductInFittingRoom(s.productNo);
    const inCartQty = cartRows.find((r) => r.entry.productNo === s.productNo)?.entry.quantity ?? 0;
    const canEquipInstant =
      compat && (h.archetype === "costume" || h.archetype === "accessory" || h.archetype === "package");
    const canAfford = !isBusy && state.balance >= s.salePrice;
    const shortfall = Math.max(0, s.salePrice - state.balance);
    const itemHeroName = CASHSHOP_HERO_LABELS[state.getItemHeroId(selItem)] ?? state.getItemHeroId(selItem);
    const buyBtnTitle = isBusy
      ? "Settling order..."
      : shortfall > 0
        ? `Need ${shortfall.toLocaleString()} more AST — tap + in the header to top up`
        : canEquipInstant
          ? `Purchase and immediately equip ${s.name} (${s.salePrice.toLocaleString()} AST)`
          : `Purchase ${s.name} (${s.salePrice.toLocaleString()} AST)`;
    const statusTagHtml = isOwnedProduct
      ? `<span class="cs-dock-status is-owned">Owned</span>`
      : isWornSelected
        ? `<span class="cs-dock-status is-wearing">Wearing</span>`
        : "";

    actionDockHtml = `<div class="cs-action-dock" role="region" aria-label="Selected Item Actions">
      <div class="cs-dock-item" data-action="open-detail" role="button" tabindex="0" title="Inspect details, bundle pieces & gift options">
        <div class="cs-dock-thumb rarity-${tier}">
          <img src="${selItem.iconUrl}" alt="${escapeHtml(s.name)}" />
        </div>
        <div class="cs-dock-meta">
          <div class="cs-dock-title-row">
            <div class="cs-dock-name">${escapeHtml(s.name)}</div>
            ${statusTagHtml}
          </div>
          <div class="cs-dock-sub">
            <span class="cs-dock-sub-cat">${escapeHtml(isCompanion ? (s.companionKind === "mount" ? "Riding Mount" : "Pet Companion") : itemHeroName)} · ${escapeHtml(s.companionCategory ?? s.categoryLabel)}</span>
            <span class="cs-dock-sub-dot" aria-hidden="true">·</span>
            <b class="cs-dock-sub-price">◆ ${s.salePrice.toLocaleString()} AST</b>
          </div>
        </div>
      </div>
      <div class="cs-dock-btns">
        <button type="button" class="cs-btn-ghost sm cs-dock-icon-btn" data-action="open-detail" title="Details, Bundle Pieces & Gift" aria-label="Item Details and Gift">${SVG_INFO}</button>
        ${
          !isOwnedCompanion
            ? `<button type="button" class="cs-btn-ghost sm cs-dock-icon-btn cs-dock-cart-btn${inCartQty > 0 ? " has-qty" : ""}" data-add-cart="${s.productNo}" title="${inCartQty > 0 ? `In Cart (${inCartQty}) — tap to add another` : "Add to Cart"}" aria-label="Add to Cart" ${isBusy ? "disabled" : ""}>
                ${SVG_CART_PLUS}
                ${inCartQty > 0 ? `<span class="cs-dock-cart-badge">${inCartQty}</span>` : ""}
              </button>`
            : ""
        }
        ${
          isOwnedCompanion
            ? `<button type="button" class="cs-btn-green cs-dock-cta" data-open-comp-gallery="${s.companionKind === "mount" ? "mounts" : "pets"}">
                ${SVG_CHECK}<span>Owned · Gallery</span>
              </button>`
            : isCompanion
              ? `<button type="button" class="cs-btn-gacha-gold cs-dock-cta" data-buy-equip="${s.productNo}" title="${escapeHtml(buyBtnTitle)}" ${canAfford ? "" : "disabled"}>
                  ${isBusy ? "⏳ Settling…" : `${SVG_BOLT}<span>Buy &amp; Unlock</span>`}
                </button>`
              : canEquipInstant
                ? `<button type="button" class="cs-btn-gacha-gold cs-dock-cta" data-buy-equip="${s.productNo}" title="${escapeHtml(buyBtnTitle)}" ${canAfford ? "" : "disabled"}>
                    ${isBusy ? "⏳ Settling…" : `${SVG_BOLT}<span>Buy &amp; Equip</span>`}
                  </button>`
                : `<button type="button" class="cs-btn-gacha-gold cs-dock-cta" data-buy-bag="${s.productNo}" title="${escapeHtml(buyBtnTitle)}" ${canAfford ? "" : "disabled"}>
                    ${isBusy ? "⏳ Settling…" : `${SVG_BAG}<span>Buy for ${escapeHtml(itemHeroName)}</span>`}
                  </button>`
        }
      </div>
    </div>`;
  } else if (state.viewMode === "cart" && cartRows.length > 0) {
    const canAffordCart = !isBusy && state.balance >= cartTotal;
    const cartShortfall = Math.max(0, cartTotal - state.balance);
    actionDockHtml = `<div class="cs-action-dock is-cart-dock" role="region" aria-label="Cart Checkout">
      <div class="cs-dock-summary">
        <div class="cs-dock-summary-kicker">CART TOTAL · ${cartCount} ${cartCount === 1 ? "ITEM" : "ITEMS"}</div>
        <div class="cs-dock-summary-val">◆ ${cartTotal.toLocaleString()} AST</div>
      </div>
      <div class="cs-dock-btns">
        <button type="button" class="cs-btn-ghost sm" data-cs-view="browse">← Boutique</button>
        <button type="button" class="cs-btn-gacha-gold cs-dock-cta" data-action="checkout" title="${cartShortfall > 0 ? `Need ${cartShortfall.toLocaleString()} more AST` : `Checkout ${cartCount} item(s) for ${cartTotal.toLocaleString()} AST`}" ${canAffordCart ? "" : "disabled"}>
          ${isBusy ? "⏳ Settling…" : `${SVG_BOLT}<span>Checkout · ${cartTotal.toLocaleString()} AST</span>`}
        </button>
      </div>
    </div>`;
  } else if (state.viewMode === "locker" && lockerEntries.length > 0) {
    actionDockHtml = `<div class="cs-action-dock is-locker-dock" role="region" aria-label="Cash Locker Actions">
      <div class="cs-dock-summary">
        <div class="cs-dock-summary-kicker">CASH LOCKER</div>
        <div class="cs-dock-summary-val">${unclaimedCount > 0 ? `${unclaimedCount} Ready to Claim` : "All Orders Claimed ✓"}</div>
      </div>
      <div class="cs-dock-btns">
        <button type="button" class="cs-btn-ghost sm" data-action="open-bag">${SVG_BAG}<span>Open Bag (I)</span></button>
        ${
          unclaimedCount > 0
            ? `<button type="button" class="cs-btn-gacha-gold cs-dock-cta" data-action="claim-all" ${isBusy ? "disabled" : ""}>
                ${isBusy ? "⏳ Settling…" : `${SVG_CHECK}<span>Claim All (${unclaimedCount})</span>`}
              </button>`
            : `<button type="button" class="cs-btn-ghost sm" data-cs-view="browse">← Boutique</button>`
        }
      </div>
    </div>`;
  }

  // --- HERO PORTRAIT GALLERY POPOVER (Zero Duplicate Chips, Zero Clipped Heroes!) ---
  const heroPickerHtml = ui.heroPickerOpen
    ? `<div class="cs-detail-backdrop" data-action="close-hero-picker"></div>
      <div class="cs-hero-popover" role="dialog" aria-label="Select Hero Wardrobe">
        <div class="cs-sheet-grabber" aria-hidden="true"><span></span></div>
        <div class="cs-hero-pop-head">
          <span>Select Wardrobe Hero</span>
          <button type="button" class="cs-close-btn" data-action="close-hero-picker" aria-label="Close hero selector">✕</button>
        </div>
        <div class="cs-hero-pop-grid">
          <button type="button" class="cs-hero-tile${state.heroFilter === "all" ? " active" : ""}" data-cs-hero="all">
            <div class="cs-hero-tile-all">✦</div>
            <div class="cs-hero-tile-name">All 8 Heroes</div>
            <div class="cs-hero-tile-cnt">${state.items.length.toLocaleString()} items</div>
          </button>
          ${CASHSHOP_HERO_ORDER.map((hid) => {
            const isAct = effHero === hid && state.heroFilter !== "all";
            const isCurrent = hid === state.activeHeroId;
            const lbl = CASHSHOP_HERO_LABELS[hid] ?? hid;
            return `<button type="button" class="cs-hero-tile${isAct ? " active" : ""}" data-cs-hero="${isCurrent ? "active" : hid}">
              <img src="${heroAvatarUrl(state.baseUrl, hid)}" alt="${escapeHtml(lbl)}" />
              ${isCurrent ? `<span class="cs-hero-tile-star">★ LIVE</span>` : ""}
              <div class="cs-hero-tile-name">${escapeHtml(lbl)}</div>
              <div class="cs-hero-tile-cnt">${state.getCountForHero(hid)} items</div>
            </button>`;
          }).join("")}
        </div>
      </div>`
    : "";

  // --- ON-DEMAND DETAIL / PACKAGE CONTENTS / GIFT SHEET ---
  let detailSheetHtml = "";
  if (ui.detailSheetOpen && selItem && state.viewMode === "browse") {
    const s = selItem.spec;
    const h = selItem.handler;
    const qty = Math.max(1, ui.buyQty);
    const totalPrice = s.salePrice * qty;
    const canBuy = !isBusy && state.balance >= totalPrice;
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
                    ${c.icon ? `<img src="${state.resolveIconUrl(c.icon)}" alt="${escapeHtml(c.name)}" loading="lazy" decoding="async" />` : ""}
                    <span>${escapeHtml(c.name)}</span>
                  </div>`
                )
                .join("")}
            </div>
          </div>`
        : "";

    detailSheetHtml = `<div class="cs-detail-backdrop" data-action="close-detail"></div>
      <div class="cs-detail-sheet" role="dialog" aria-label="Item Details">
        <div class="cs-sheet-grabber" aria-hidden="true"><span></span></div>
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
              <span class="cs-price-lbl">Cash Locker Purchase</span>
              <div class="cs-price-val">${totalPrice.toLocaleString()} <em>Astrals</em></div>
            </div>
            <div class="cs-qty-stepper">
              <button type="button" class="cs-mini-step" data-qty-delta="-1" ${qty <= 1 ? "disabled" : ""}>−</button>
              <b>×${qty}</b>
              <button type="button" class="cs-mini-step" data-qty-delta="1" ${qty >= 20 ? "disabled" : ""}>+</button>
            </div>
          </div>
          <div class="cs-buy-actions">
            <button type="button" class="cs-btn-gacha-gold" data-buy-now="${s.productNo}" ${canBuy ? "" : "disabled"}>
              ${isBusy ? "⏳ Settling…" : `Buy to Vault (${totalPrice.toLocaleString()} AST)`}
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

  const toastIco =
    ui.toastKind === "ok"
      ? SVG_TOAST_OK
      : ui.toastKind === "err"
        ? SVG_TOAST_ERR
        : SVG_TOAST_INFO;
  const toastHtml = ui.toastMessage
    ? `<div class="cs-toast-layer" aria-live="${ui.toastKind === "err" ? "assertive" : "polite"}">
        <div class="cs-toast ${ui.toastKind}" role="${ui.toastKind === "err" ? "alert" : "status"}">
          ${toastIco}
          <span class="cs-toast-text">${escapeHtml(ui.toastMessage)}</span>
          <button type="button" class="cs-toast-dismiss" data-action="dismiss-toast" aria-label="Dismiss notification">${SVG_CLOSE_SM}</button>
        </div>
      </div>`
    : "";

  const heroFilterBtnHtml =
    effHero === "all"
      ? `<button type="button" class="cs-hero-select-btn" data-action="open-hero-picker" title="Filter by Hero">
          <span class="cs-all-glyph">✦</span>
          <span>All 8</span>
          <em>▾</em>
        </button>`
      : `<button type="button" class="cs-hero-select-btn" data-action="open-hero-picker" title="Switch Wardrobe Hero Filter">
          <img src="${heroAvatarUrl(state.baseUrl, effHero)}" alt="${escapeHtml(effHeroName)}" />
          <span>${escapeHtml(effHeroName)}</span>
          <em>▾</em>
        </button>`;

  const activeToolsBadge =
    cartCount + unclaimedCount + (state.searchQuery.trim() ? 1 : 0) + (state.quickFilter !== "all" ? 1 : 0);

  // --- CONSOLIDATED MOBILE TOOLS SHEET (Search, Sort, Rarity/Wishlist Filters, Cart & Cash Locker) ---
  const mobileToolsSheetHtml = ui.mobileToolsOpen
    ? `<div class="cs-detail-backdrop" data-action="close-mobile-tools"></div>
      <div class="cs-tools-popover" role="dialog" aria-label="Boutique Filter, Search & Bag Tools">
        <div class="cs-sheet-grabber" aria-hidden="true"><span></span></div>
        <div class="cs-hero-pop-head">
          <span>Search, Filter &amp; Orders</span>
          <button type="button" class="cs-close-btn" data-action="close-mobile-tools" aria-label="Close tools">✕</button>
        </div>
        <div class="cs-tools-body">
          <div class="cs-tools-row">
            <input
              id="cs-mob-search-input"
              type="search"
              placeholder="Search ${escapeHtml(effHeroName)} costumes, sets, wings..."
              value="${escapeHtml(state.searchQuery)}"
              aria-label="Search Boutique items"
            />
            <select id="cs-mob-sort-select" aria-label="Sort Boutique items">
              <option value="featured"${state.sortMode === "featured" ? " selected" : ""}>Featured</option>
              <option value="price_asc"${state.sortMode === "price_asc" ? " selected" : ""}>Price ↑</option>
              <option value="price_desc"${state.sortMode === "price_desc" ? " selected" : ""}>Price ↓</option>
              <option value="name"${state.sortMode === "name" ? " selected" : ""}>A–Z</option>
            </select>
          </div>
          <div class="cs-tools-chips">
            <button type="button" class="cs-qchip${state.quickFilter === "all" ? " active" : ""}" data-cs-qfilter="all">All</button>
            <button type="button" class="cs-qchip ssr${state.quickFilter === "ssr" ? " active" : ""}" data-cs-qfilter="ssr">★ SSR Only</button>
            <button type="button" class="cs-qchip fx${state.quickFilter === "fx" ? " active" : ""}" data-cs-qfilter="fx">✦ FX Glow</button>
            <button type="button" class="cs-qchip wish${state.quickFilter === "wishlist" ? " active" : ""}" data-cs-qfilter="wishlist">♥ Wishlist${wishCount > 0 ? ` (${wishCount})` : ""}</button>
          </div>
          <div class="cs-tools-nav-btns">
            <button type="button" class="cs-btn-ghost sm${state.viewMode === "cart" ? " active" : ""}" data-cs-view="cart">🛒 Cart (${cartCount})</button>
            <button type="button" class="cs-btn-ghost sm${state.viewMode === "locker" ? " active" : ""}" data-cs-view="locker">📦 Cash Locker (${unclaimedCount})</button>
            <button type="button" class="cs-btn-ghost sm" data-action="open-bag">🎒 Item Bag</button>
          </div>
        </div>
      </div>`
    : "";

  mountEl.innerHTML = `<div class="cs-boutique-stage">
    ${runwayHtml}
    <aside class="cs-drawer" aria-label="HEAV3NS Celestial Atelier">
      <header class="cs-header">
        <div class="cs-brand">
          ${heroFilterBtnHtml}
          <div class="cs-brand-text">
            <div class="cs-brand-title">CELESTIAL ATELIER</div>
            <div class="cs-brand-sub">${pageData.total.toLocaleString()} items · ${state.items.length.toLocaleString()} total</div>
          </div>
        </div>
        <div class="cs-head-right">
          <div class="cs-wallet-pill" title="Astrals Balance">
            <span class="cs-kc-ico">◆</span>
            <b id="cs-balance-val">${state.balance.toLocaleString()}</b>
            <button type="button" class="cs-topup-btn" data-action="topup" title="Recharge +10,000 Astrals">+</button>
          </div>
          <button type="button" class="cs-head-pill cs-mob-tools-btn${ui.mobileToolsOpen || state.searchQuery.trim() || state.quickFilter !== "all" ? " active" : ""}" data-action="open-mobile-tools" title="Search, Filter, Cart & Locker">
            🔍${activeToolsBadge > 0 ? ` <span>${activeToolsBadge}</span>` : ""}
          </button>
          <button type="button" class="cs-head-pill cs-desk-only${state.viewMode === "cart" ? " active" : ""}" data-cs-view="cart" title="Shopping Cart">
            🛒 <span id="cs-cart-count">${cartCount}</span>
          </button>
          <button type="button" class="cs-head-pill cs-desk-only${state.viewMode === "locker" ? " active" : ""}" data-cs-view="locker" title="Cash Locker">
            📦 <span id="cs-locker-count">${unclaimedCount}</span>
          </button>
          <button type="button" class="cs-close-btn" data-action="close" aria-label="Close Boutique">✕</button>
        </div>
      </header>

      ${pillarBarHtml}

      ${
        state.viewMode === "browse"
          ? `<div class="cs-search-bar cs-desk-only-bar">
              <input
                id="cs-search-input"
                type="search"
                placeholder="Search ${escapeHtml(effHeroName)} costumes, sets, wings..."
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
      ${quickFilterHtml}

      <div class="cs-main-scroll">${dressupShelfHtml}${mainContentHtml}</div>
      <div class="cs-drawer-footer">
        ${toastHtml}
        ${actionDockHtml}
      </div>
    </aside>
    ${studioPopHtml}
    ${heroPickerHtml}
    ${mobileToolsSheetHtml}
    ${detailSheetHtml}
  </div>`;

  // Preserve scroll positions & search caret synchronously across all scrollable menus/popovers
  const newGridScroll = mountEl.querySelector<HTMLElement>(".cs-main-scroll");
  if (newGridScroll) newGridScroll.scrollTop = prevGridScroll;
  const newShelfRail = mountEl.querySelector<HTMLElement>(".cs-shelf-rail");
  if (newShelfRail) newShelfRail.scrollLeft = prevShelfScroll;
  const newSubCats = mountEl.querySelector<HTMLElement>(".cs-subcats");
  if (newSubCats) newSubCats.scrollLeft = prevSubCatScroll;
  const newPaperdoll = mountEl.querySelector<HTMLElement>(".cs-paperdoll-rail");
  if (newPaperdoll) newPaperdoll.scrollTop = prevPaperdollScroll;
  const newAccRail = mountEl.querySelector<HTMLElement>(".cs-acc-rail");
  if (newAccRail) newAccRail.scrollTop = prevAccRailScroll;
  const newHeroPop = mountEl.querySelector<HTMLElement>(".cs-hero-pop-grid");
  if (newHeroPop) newHeroPop.scrollTop = prevHeroPopScroll;
  const newDetailScroll = mountEl.querySelector<HTMLElement>(".cs-detail-scroll");
  if (newDetailScroll) newDetailScroll.scrollTop = prevDetailScroll;
  const newToolsScroll = mountEl.querySelector<HTMLElement>(".cs-tools-body");
  if (newToolsScroll) newToolsScroll.scrollTop = prevToolsScroll;
  const newStudioScroll = mountEl.querySelector<HTMLElement>(".cs-studio-body");
  if (newStudioScroll) newStudioScroll.scrollTop = prevStudioScroll;

  const newSearchEl = mountEl.querySelector<HTMLInputElement>("#cs-search-input");
  const newMobSearchEl = mountEl.querySelector<HTMLInputElement>("#cs-mob-search-input");
  const focusTarget =
    activeSearchId === "cs-search-input"
      ? newSearchEl
      : activeSearchId === "cs-mob-search-input"
        ? newMobSearchEl
        : null;
  if (focusTarget) {
    focusTarget.focus();
    if (searchSelStart !== null) {
      focusTarget.setSelectionRange(searchSelStart, searchSelStart);
    }
  }

  // Bind smooth touch-to-scroll & kinetic pointer-drag-to-scroll across ALL Cash Shop menus, shelves & sheets
  mountEl
    .querySelectorAll<HTMLElement>(
      ".cs-main-scroll, .cs-hero-pop-grid, .cs-detail-scroll, .cs-tools-body, .cs-studio-body, .cs-paperdoll-rail, .cs-acc-rail"
    )
    .forEach((sc) => bindDragScroll(sc, "y"));

  mountEl
    .querySelectorAll<HTMLElement>(".cs-shelf-rail, .cs-qfilter-bar, .cs-subcats")
    .forEach((rail) => bindDragScroll(rail, "x"));

  // Bind 360° Interactive Turntable Drag with smooth kinetic inertia on the Live 3D Fitting Runway
  const spinPad = mountEl.querySelector<HTMLElement>('[data-spin-pad="1"]');
  if (spinPad) {
    bindTurntableSpin(spinPad, actions.onSpinRunway, 0.012);
  }

  // Declarative event bindings
  mountEl.querySelector<HTMLButtonElement>('[data-action="open-hero-picker"]')?.addEventListener("click", () => actions.onToggleHeroPicker(true));
  mountEl.querySelectorAll<HTMLElement>('[data-action="close-hero-picker"]').forEach((el) => {
    el.onclick = () => actions.onToggleHeroPicker(false);
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="open-mobile-tools"]')?.addEventListener("click", () => actions.onToggleMobileTools(!ui.mobileToolsOpen));
  mountEl.querySelectorAll<HTMLElement>('[data-action="close-mobile-tools"]').forEach((el) => {
    el.onclick = () => actions.onToggleMobileTools(false);
  });
  mountEl.querySelectorAll<HTMLButtonElement>('[data-action="toggle-studio-menu"]').forEach((btn) => {
    btn.onclick = () => actions.onToggleStudioMenu(!ui.studioMenuOpen);
  });
  mountEl.querySelectorAll<HTMLElement>('[data-action="close-studio-menu"]').forEach((el) => {
    el.onclick = () => actions.onToggleStudioMenu(false);
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="toggle-paperdoll"]')?.addEventListener("click", () => actions.onTogglePaperdoll(!ui.paperdollOpen));
  mountEl.querySelector<HTMLButtonElement>('[data-action="toggle-acc-rail"]')?.addEventListener("click", () => actions.onToggleAccRail(!ui.accRailOpen));
  mountEl.querySelector<HTMLButtonElement>('[data-action="clear-acc"]')?.addEventListener("click", () => actions.onClearFittingAccessories());
  mountEl.querySelectorAll<HTMLButtonElement>("[data-acc-jump]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onJumpToAccessorySlot(btn.dataset.accJump as AccessorySlotId);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-acc-filter]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onSelectAccSlotFilter((btn.dataset.accFilter ?? "all") as AccessorySlotId | "all");
    };
  });
  const mobSearchEl = mountEl.querySelector<HTMLInputElement>("#cs-mob-search-input");
  mobSearchEl?.addEventListener("input", () => actions.onSearch(mobSearchEl.value));
  mountEl.querySelector<HTMLSelectElement>("#cs-mob-sort-select")?.addEventListener("change", (e) => {
    actions.onSort((e.target as HTMLSelectElement).value as CashShopSortMode);
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cs-hero]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onSelectHeroFilter(btn.dataset.csHero as CashShopHeroFilter);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cs-pillar]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onSelectPillar(btn.dataset.csPillar as CashShopBoutiquePillar);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cs-qfilter]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onSelectQuickFilter(btn.dataset.csQfilter as CashShopQuickFilter);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>('[data-action="toggle-compare"]').forEach((btn) => {
    btn.onclick = () => actions.onToggleCompareLook();
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cs-shelf]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onSelectShelf(btn.dataset.csShelf as CashShopBoutiqueShelf);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-comp-cat]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onSelectCompanionCategory(
        (btn.dataset.compCat ?? "All") as "All" | "Mascots" | "Mythic" | "Arcane" | "Event"
      );
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-open-comp-gallery]").forEach((btn) => {
    btn.onclick = () => {
      actions.onOpenCompanions?.(btn.dataset.openCompGallery === "mounts" ? "mounts" : "pets");
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-pd-shelf]").forEach((btn) => {
    btn.onclick = () => {
      if (newGridScroll) newGridScroll.scrollTop = 0;
      actions.onJumpToPaperdollSlot(btn.dataset.pdShelf as CashShopBoutiqueShelf);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-banner-idx]").forEach((btn) => {
    btn.onclick = () => actions.onSelectBannerIndex(Number(btn.dataset.bannerIdx ?? "0"));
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
  mountEl.querySelector<HTMLButtonElement>('[data-action="style-me"]')?.addEventListener("click", actions.onStyleMe);
  mountEl.querySelectorAll<HTMLButtonElement>('[data-action="toggle-spicy"]').forEach((btn) => {
    btn.onclick = () => actions.onToggleSpicyMode();
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-spicy-heat]").forEach((btn) => {
    btn.onclick = () => {
      const heat = (btn.dataset.spicyHeat ?? "scorching") as SpicyHeatLevel;
      actions.onSelectSpicyHeat(heat);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-spicy-lane]").forEach((btn) => {
    btn.onclick = () => {
      const lane = (btn.dataset.spicyLane ?? "all") as SpicyFocusLane;
      actions.onSelectSpicyLane(lane);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-style-mode]").forEach((btn) => {
    btn.onclick = () => {
      const mode = (btn.dataset.styleMode ?? "auto") as FashionStyleModeId;
      actions.onSelectStyleMode(mode);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-style-theme]").forEach((btn) => {
    btn.onclick = () => {
      const raw = btn.dataset.styleTheme ?? "";
      actions.onSelectStyleTheme(raw ? (raw as FashionThemeId) : null);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-style-mood]").forEach((btn) => {
    btn.onclick = () => {
      const mood = (btn.dataset.styleMood ?? "any") as FashionColorMood;
      actions.onSelectColorMood(mood);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-look-step]").forEach((btn) => {
    btn.onclick = () => {
      const delta = Number(btn.dataset.lookStep) < 0 ? -1 : 1;
      actions.onStepLookHistory(delta);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-remove-slot]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onRemoveFittingSlot(btn.dataset.removeSlot ?? "");
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-pin-slot]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onTogglePinSlot(btn.dataset.pinSlot ?? "");
    };
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="clear-fitting"]')?.addEventListener("click", actions.onClearFittingRoom);
  mountEl.querySelector<HTMLButtonElement>('[data-action="buy-look"]')?.addEventListener("click", actions.onBuyAndEquipLook);
  mountEl.querySelectorAll<HTMLButtonElement>('[data-action="toggle-zoom"]').forEach((btn) => {
    btn.onclick = () => actions.onToggleCameraZoom();
  });
  mountEl.querySelectorAll<HTMLButtonElement>('[data-action="toggle-awaken"]').forEach((btn) => {
    btn.onclick = () => actions.onToggleAwakenedPreview();
  });
  mountEl.querySelectorAll<HTMLButtonElement>('[data-action="toggle-pose"]').forEach((btn) => {
    btn.onclick = () => actions.onTogglePosePreview();
  });
  mountEl.querySelectorAll<HTMLButtonElement>('[data-action="reset-cam"]').forEach((btn) => {
    btn.onclick = () => actions.onResetCamera();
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
  mountEl.querySelectorAll<HTMLButtonElement>("[data-buy-equip]").forEach((btn) => {
    btn.onclick = () => actions.onBuyAndEquip(Number(btn.dataset.buyEquip));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-buy-bag]").forEach((btn) => {
    btn.onclick = () => {
      const pno = Number(btn.dataset.buyBag);
      if (actions.onBuyToBag) actions.onBuyToBag(pno);
      else actions.onBuyNow(pno);
    };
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
  mountEl.querySelectorAll<HTMLButtonElement>("[data-claim-equip-id]").forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.claimEquipId ?? "";
      if (actions.onClaimAndEquipLocker) actions.onClaimAndEquipLocker(id);
      else actions.onClaimLocker(id);
    };
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="claim-all"]')?.addEventListener("click", actions.onClaimAllLocker);
  mountEl.querySelector<HTMLButtonElement>('[data-action="open-bag"]')?.addEventListener("click", actions.onOpenBag);
  mountEl.querySelector<HTMLButtonElement>('[data-action="topup"]')?.addEventListener("click", actions.onTopUp);
  mountEl.querySelectorAll<HTMLElement>('[data-action="open-detail"]').forEach((el) => {
    el.onclick = () => actions.onSetDetailSheetOpen(true);
    if (el.tagName !== "BUTTON") {
      el.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          actions.onSetDetailSheetOpen(true);
        }
      };
    }
  });
  mountEl.querySelectorAll<HTMLElement>('[data-action="close-detail"]').forEach((el) => {
    el.onclick = () => actions.onSetDetailSheetOpen(false);
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="dismiss-toast"]')?.addEventListener("click", () => {
    actions.onDismissToast?.();
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="close"]')?.addEventListener("click", actions.onCloseModal);
}

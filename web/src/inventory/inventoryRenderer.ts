/**
 * HoYoverse-Inspired Mobile-First Item Bag & Full-Width Equipped Costume Renderer (`inventoryRenderer.ts`).
 *
 * Tabs:
 *   1. `Equipped Costume` (`equipped_costume`) — dedicated full-width live 3D showcase stage
 *      with 360° turntable spin, Zoom/Awaken/Reset controls, and full-width 7-slot Costume dock.
 *   2. `Costume` (`costume`) — HoYoverse gacha tile grid + slot pills + right-hand Detail/Equip card.
 *   3. `Acc` (`accessory`) — Compact 8-slot Worn Acc strip + 8-slot filter pills + tile grid + Detail card.
 *   4. `Equip` (`equip`) — Compact 5-slot Worn Equip strip + slot pills + tile grid + Detail card.
 */
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";
import type { InventoryState } from "./inventoryState.ts";
import {
  ACCESSORY_SLOT_DEFS,
  EQUIP_SLOT_DEFS,
  type EquipSlotId,
  type InventoryItem,
} from "./types.ts";

export type BagCategoryTab = "equipped_costume" | "costume" | "accessory" | "equip";

export const BAG_CATEGORY_TABS: readonly {
  id: BagCategoryTab;
  label: string;
  icon: string;
}[] = [
  { id: "equipped_costume", label: "Equipped Costume", icon: "👗" },
  { id: "costume", label: "Costume", icon: "✨" },
  { id: "accessory", label: "Acc", icon: "💎" },
  { id: "equip", label: "Equip", icon: "⚔" },
];

export interface InventoryUiState {
  activeCategory: BagCategoryTab;
  slotFilter: EquipSlotId | "all";
  searchQuery: string;
  previewZoom: "full" | "closeup";
  previewAwakened: boolean;
  toastMessage: string;
  toastKind: "ok" | "err" | "info";
}

export interface InventoryDomActions {
  onSelectCategory: (cat: BagCategoryTab) => void;
  onSelectSlotFilter: (slot: EquipSlotId | "all") => void;
  onClearAllAccessories: () => void;
  onSetSearchQuery: (query: string) => void;
  onSelectBagItem: (id: string) => void;
  onSelectEquippedSlot: (slot: EquipSlotId) => void;
  onEquipItem: (id: string) => void;
  onUnequipSlot: (slot: EquipSlotId) => void;
  onSpinPreview: (deltaRad: number) => void;
  onTogglePreviewZoom: () => void;
  onTogglePreviewAwaken: () => void;
  onResetPreviewCamera: () => void;
  onOpenShop: () => void;
  onCloseModal: () => void;
}

const HERO_TITLES: Record<string, string> = {
  elsword: "Vael",
  aisha: "Lyra",
  rena: "Sylva",
  raven: "Kael",
  eve: "Seraph",
  chung: "Orin",
  ara: "Hana",
  elesis: "Astrid",
};

const COSTUME_SLOT_DEFS = EQUIP_SLOT_DEFS.filter((d) => d.group === "costume");
const GEAR_SLOT_DEFS = EQUIP_SLOT_DEFS.filter((d) => d.group === "gear");

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Normalizes any item icon URL for live rendering in the Item Bag:
 *   1. Self-heals legacy `cashshop_recreated/cashshop/<name>.webp` paths from older saves
 *      to the canonical R2-hosted `cashshop/<name>.png` icons.
 *   2. Rewrites `/staging/assets/...` and offloaded `/cashshop/...` paths through
 *      `resolveCdnAssetUrl(...)` so `<img>` tags always stream from Cloudflare R2 in production.
 */
export function resolveInventoryIconUrl(rawIcon: string): string {
  if (!rawIcon) return rawIcon;
  const healed = rawIcon.replace(
    /\/cashshop_recreated\/cashshop\/([^/?#]+)\.webp(\b|$)/i,
    "/cashshop/$1.png$2"
  );
  return resolveCdnAssetUrl(healed);
}

function slotLabel(slot?: EquipSlotId): string {
  if (!slot) return "";
  return EQUIP_SLOT_DEFS.find((d) => d.id === slot)?.label ?? slot;
}

function shortSlotLabel(slot?: EquipSlotId): string {
  if (!slot) return "";
  return EQUIP_SLOT_DEFS.find((d) => d.id === slot)?.shortLabel ?? slot;
}

/** Pure, case-insensitive multi-field filter for live Item Bag search (name, slot, description). */
export function filterBagItemsByQuery(items: InventoryItem[], query: string): InventoryItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((item) => {
    const slotText = slotLabel(item.equipSlot).toLowerCase();
    return (
      item.name.toLowerCase().includes(q) ||
      item.desc.toLowerCase().includes(q) ||
      item.tab.toLowerCase().includes(q) ||
      slotText.includes(q)
    );
  });
}

function getSlotDefsForCategory(cat: Exclude<BagCategoryTab, "equipped_costume">) {
  if (cat === "costume") return COSTUME_SLOT_DEFS;
  if (cat === "accessory") return ACCESSORY_SLOT_DEFS;
  return GEAR_SLOT_DEFS;
}

function getRarityClass(cat: Exclude<BagCategoryTab, "equipped_costume">): "rarity-gold" | "rarity-violet" | "rarity-azure" {
  if (cat === "costume") return "rarity-gold";
  if (cat === "accessory") return "rarity-violet";
  return "rarity-azure";
}

function getTierStars(cat: Exclude<BagCategoryTab, "equipped_costume">): string {
  return cat === "costume" ? "★★★★★" : cat === "accessory" ? "★★★★" : "★★★★";
}

function bindSpinPad(pad: HTMLElement | null, onSpin: (deltaRad: number) => void): void {
  if (!pad) return;
  let dragging = false;
  let lastX = 0;
  pad.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("button")) return;
    dragging = true;
    lastX = e.clientX;
    pad.setPointerCapture?.(e.pointerId);
  });
  pad.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    lastX = e.clientX;
    if (dx !== 0) onSpin(dx * 0.012);
  });
  const end = () => {
    dragging = false;
  };
  pad.addEventListener("pointerup", end);
  pad.addEventListener("pointercancel", end);
}

export function renderInventoryDom(
  mountEl: HTMLElement,
  state: InventoryState,
  ui: InventoryUiState,
  actions: InventoryDomActions
): void {
  const prevGridScroll = mountEl.querySelector<HTMLElement>(".hoyo-grid-scroll")?.scrollTop ?? 0;
  const prevDetailScroll = mountEl.querySelector<HTMLElement>(".hoyo-detail-body")?.scrollTop ?? 0;

  const activeSearch = document.activeElement?.id === "hoyo-bag-search";
  const prevCaretStart = activeSearch
    ? (document.activeElement as HTMLInputElement).selectionStart
    : null;
  const prevCaretEnd = activeSearch
    ? (document.activeElement as HTMLInputElement).selectionEnd
    : null;

  const cat = ui.activeCategory;
  const stats = state.computeStats();
  const heroLabel = HERO_TITLES[state.activeHeroId] ?? state.activeHeroId;
  const equippedCostumeCount = COSTUME_SLOT_DEFS.filter((d) => Boolean(state.getEquipped(d.id))).length;

  const tabCounts: Record<BagCategoryTab, number> = {
    equipped_costume: equippedCostumeCount,
    costume: state.getBagItems("costume").length,
    accessory: state.getBagItems("accessory").length,
    equip: state.getBagItems("equip").length,
  };

  const tabsHtml = BAG_CATEGORY_TABS.map((t) => {
    const active = cat === t.id;
    return `<button type="button" role="tab" aria-selected="${active}" class="hoyo-tab${active ? " active" : ""}" data-cat="${t.id}">
      <span class="hoyo-tab-ico" aria-hidden="true">${t.icon}</span>
      <span class="hoyo-tab-lbl">${t.label}</span>
      <span class="hoyo-tab-cnt">${tabCounts[t.id]}</span>
    </button>`;
  }).join("");

  const headerHtml = `
    <header class="hoyo-header">
      <div class="hoyo-brand">
        <span class="hoyo-diamond" aria-hidden="true">◆</span>
        <span class="hoyo-title">WARDROBE</span>
        <span class="hoyo-hero-tag">${escapeHtml(heroLabel)}</span>
      </div>
      <nav class="hoyo-tabs" role="tablist" aria-label="Item Bag Categories">${tabsHtml}</nav>
      <div class="hoyo-head-right">
        <button type="button" class="hoyo-icon-btn shop" data-action="open-shop" title="Open Celestial Atelier">
          <span aria-hidden="true">🛍️</span><span class="hoyo-btn-txt">Atelier</span>
        </button>
        <button type="button" class="hoyo-icon-btn close" data-action="close-modal" aria-label="Close Item Bag">✕</button>
      </div>
    </header>
    ${ui.toastMessage ? `<div class="hoyo-toast ${ui.toastKind}">${escapeHtml(ui.toastMessage)}</div>` : ""}
  `;

  const sel = state.getSelectedItem();

  // =========================================================================
  // TAB 1: FULL-WIDTH LIVE 3D EQUIPPED COSTUME SHOWCASE
  // =========================================================================
  if (cat === "equipped_costume") {
    const costumeDockHtml = COSTUME_SLOT_DEFS.map((def) => {
      const eq = state.getEquipped(def.id);
      const isSel = sel.source === "equipped" && sel.slot === def.id;
      return `<div class="ibag-dock-slot ${eq ? "filled" : "empty"}${isSel ? " selected" : ""}"
        data-eq-slot="${def.id}" role="button" tabindex="0"
        title="${eq ? `${escapeHtml(eq.name)} (Double-click to unequip)` : `${def.label} — Empty (Tap to browse Costumes)`}">
        <div class="ibag-dock-art">
          ${eq ? `<img src="${escapeHtml(resolveInventoryIconUrl(eq.icon))}" alt="${escapeHtml(eq.name)}" loading="lazy" decoding="async" />` : `<span class="ibag-eq-glyph" aria-hidden="true">${def.emptyIcon}</span>`}
        </div>
        <div class="ibag-dock-meta">
          <div class="ibag-dock-lbl">${def.shortLabel}</div>
          <div class="ibag-dock-name">${eq ? escapeHtml(eq.name) : "Empty"}</div>
        </div>
        ${eq ? `<button type="button" class="ibag-dock-rem" data-quick-unequip="${def.id}" title="Unequip ${escapeHtml(eq.name)}" aria-label="Unequip ${escapeHtml(eq.name)}">✕</button>` : ""}
      </div>`;
    }).join("");

    mountEl.innerHTML = `
      <div class="hoyo-shell is-costume-preview" data-category="equipped_costume">
        ${headerHtml}
        <div class="ibag-preview-stage" data-spin-pad="1" aria-label="Full-Width Equipped Costume 3D Preview (Drag to rotate)">
          <div class="ibag-preview-badge">
            <span class="ibag-preview-hero">${escapeHtml(heroLabel)}</span>
            <span class="ibag-preview-sub">Equipped Costume Preview · ${equippedCostumeCount}/${COSTUME_SLOT_DEFS.length} Worn · Drag to Rotate 360°</span>
          </div>
          <div class="ibag-preview-tools">
            <button type="button" class="ibag-tool-btn${ui.previewZoom === "closeup" ? " active" : ""}" data-action="preview-zoom">
              ${ui.previewZoom === "closeup" ? "🔍 Full View" : "🔎 Close-Up"}
            </button>
            <button type="button" class="ibag-tool-btn${ui.previewAwakened ? " active" : ""}" data-action="preview-awaken">
              🔥 Awaken
            </button>
            <button type="button" class="ibag-tool-btn" data-action="preview-reset">↺ Reset</button>
          </div>
        </div>
        <section class="ibag-costume-dock" aria-label="Equipped Costume Slots">
          <div class="ibag-costume-dock-grid">${costumeDockHtml}</div>
        </section>
      </div>
    `;

    bindSpinPad(mountEl.querySelector<HTMLElement>('[data-spin-pad="1"]'), actions.onSpinPreview);
    mountEl.querySelectorAll<HTMLButtonElement>("[data-cat]").forEach((btn) => {
      btn.onclick = () => actions.onSelectCategory(btn.dataset.cat as BagCategoryTab);
    });
    mountEl.querySelectorAll<HTMLElement>("[data-eq-slot]").forEach((card) => {
      const slot = card.dataset.eqSlot as EquipSlotId;
      card.onclick = (e) => {
        if ((e.target as HTMLElement).closest("[data-quick-unequip]")) return;
        if (state.getEquipped(slot)) {
          actions.onSelectEquippedSlot(slot);
        } else {
          actions.onSelectCategory("costume");
        }
      };
      card.ondblclick = () => {
        if (state.getEquipped(slot)) actions.onUnequipSlot(slot);
      };
    });
    mountEl.querySelectorAll<HTMLButtonElement>("[data-quick-unequip]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        actions.onUnequipSlot(btn.dataset.quickUnequip as EquipSlotId);
      };
    });
    mountEl.querySelector<HTMLButtonElement>('[data-action="preview-zoom"]')?.addEventListener("click", () => {
      actions.onTogglePreviewZoom();
    });
    mountEl.querySelector<HTMLButtonElement>('[data-action="preview-awaken"]')?.addEventListener("click", () => {
      actions.onTogglePreviewAwaken();
    });
    mountEl.querySelector<HTMLButtonElement>('[data-action="preview-reset"]')?.addEventListener("click", () => {
      actions.onResetPreviewCamera();
    });
    mountEl.querySelectorAll<HTMLButtonElement>('[data-action="open-shop"]').forEach((btn) => {
      btn.onclick = () => actions.onOpenShop();
    });
    mountEl.querySelector<HTMLButtonElement>('[data-action="close-modal"]')?.addEventListener("click", () => {
      actions.onCloseModal();
    });
    return;
  }

  // =========================================================================
  // TABS 2..4: HOYOVERSE MOBILE-FIRST INVENTORY (Costume | Acc | Equip)
  // =========================================================================
  const slotDefs = getSlotDefsForCategory(cat);
  const rarityCls = getRarityClass(cat);
  const rawBagItems = state.getBagItems(cat);
  const slotFiltered =
    ui.slotFilter !== "all"
      ? rawBagItems.filter((it) => it.equipSlot === ui.slotFilter)
      : rawBagItems;
  const visibleItems = filterBagItemsByQuery(slotFiltered, ui.searchQuery);

  // Compact Worn Strip (shown on Acc and Equip so worn gear is 1-tap away without eating screen space!)
  const wornStripHtml =
    cat === "accessory" || cat === "equip"
      ? `<div class="hoyo-worn-strip" aria-label="Currently Equipped">
          <div class="hoyo-worn-label">
            <span>EQUIPPED</span>
            ${
              cat === "accessory" && stats.accessoryLayerCount > 0
                ? `<button type="button" class="hoyo-clear-btn" data-action="clear-all-acc">Clear All</button>`
                : ""
            }
          </div>
          <div class="hoyo-worn-orbs">
            ${slotDefs
              .map((def) => {
                const eq = state.getEquipped(def.id);
                const isSel = sel.source === "equipped" && sel.slot === def.id;
                const isFilt = ui.slotFilter === def.id;
                return `<button type="button" class="hoyo-orb ${eq ? "filled" : "empty"}${isSel ? " selected" : ""}${isFilt ? " filtered" : ""}"
                  data-eq-slot="${def.id}" title="${eq ? `${escapeHtml(eq.name)} (${def.label})` : `${def.label} — Empty`}">
                  <span class="hoyo-orb-art">
                    ${eq ? `<img src="${escapeHtml(resolveInventoryIconUrl(eq.icon))}" alt="${escapeHtml(eq.name)}" loading="lazy" decoding="async" />` : `<span class="hoyo-orb-glyph" aria-hidden="true">${def.emptyIcon}</span>`}
                  </span>
                  <span class="hoyo-orb-lbl">${def.shortLabel}</span>
                </button>`;
              })
              .join("")}
          </div>
        </div>`
      : "";

  // Sleek horizontal slot-filter bar + search input
  const filterRowHtml = `
    <div class="hoyo-toolbar">
      <div class="hoyo-pills" role="tablist" aria-label="Slot Filter">
        <button type="button" class="hoyo-pill${ui.slotFilter === "all" ? " active" : ""}" data-slot-filter="all">All <span>${rawBagItems.length}</span></button>
        ${slotDefs
          .map((d) => {
            const cnt = rawBagItems.filter((it) => it.equipSlot === d.id).length;
            const active = ui.slotFilter === d.id;
            return `<button type="button" class="hoyo-pill${active ? " active" : ""}" data-slot-filter="${d.id}">${d.emptyIcon} ${d.shortLabel}${cnt > 0 ? ` <span>${cnt}</span>` : ""}</button>`;
          })
          .join("")}
      </div>
      <div class="hoyo-search-box">
        <input id="hoyo-bag-search" class="hoyo-search" type="search" placeholder="Search..." value="${escapeHtml(ui.searchQuery)}" aria-label="Search items" />
      </div>
    </div>
  `;

  // Keep right-hand detail card strictly scoped to the active tab (never show a stale Weapon on the Acc/Costume tab!)
  const catSlotIds = new Set(slotDefs.map((d) => d.id));
  const selBelongsToCat =
    sel.item !== null &&
    ((sel.source === "equipped" && sel.slot !== undefined && catSlotIds.has(sel.slot)) ||
      (sel.source === "bag" &&
        (visibleItems.some((it) => it.id === sel.item?.id) ||
          (sel.item.equipSlot !== undefined && catSlotIds.has(sel.item.equipSlot)))));

  const effectiveSel: {
    source: "bag" | "equipped" | null;
    slot?: EquipSlotId;
    item: InventoryItem | null;
  } = selBelongsToCat
    ? sel
    : visibleItems[0]
      ? { source: "bag", item: visibleItems[0] }
      : (() => {
          const worn = slotDefs.find((d) => Boolean(state.getEquipped(d.id)));
          return worn
            ? { source: "equipped", slot: worn.id, item: state.getEquipped(worn.id) ?? null }
            : { source: null, item: null };
        })();

  // Iconic HoYoverse Visual Item Tile Grid
  const gridHtml =
    visibleItems.length === 0
      ? `<div class="hoyo-empty">
          <div class="hoyo-empty-emblem" aria-hidden="true">${cat === "costume" ? "✨" : cat === "accessory" ? "💎" : "⚔"}</div>
          <div class="hoyo-empty-title">No ${cat === "accessory" ? "Accessories" : cat === "costume" ? "Costumes" : "Equipment"} Found</div>
          <div class="hoyo-empty-sub">${ui.searchQuery || ui.slotFilter !== "all" ? "Reset your filter to view all items." : "Acquire new styles &amp; gear in the Celestial Atelier."}</div>
          <button type="button" class="hoyo-gold-btn" data-action="open-shop">🛍️ Browse Celestial Atelier</button>
        </div>`
      : `<div class="hoyo-tile-grid" role="listbox" aria-label="Bag items">
          ${visibleItems
            .map((item) => {
              const isSel = effectiveSel.source === "bag" && effectiveSel.item?.id === item.id;
              const compat = state.isItemCompatibleWithActiveHero(item);
              return `<button type="button" class="hoyo-tile ${rarityCls}${isSel ? " selected" : ""}${!compat ? " locked" : ""}"
                data-bag-id="${escapeHtml(item.id)}" role="option" aria-selected="${isSel}" title="${escapeHtml(item.name)}">
                <div class="hoyo-tile-stage">
                  <span class="hoyo-tile-stars" aria-hidden="true">${getTierStars(cat)}</span>
                  <img src="${escapeHtml(resolveInventoryIconUrl(item.icon))}" alt="${escapeHtml(item.name)}" loading="lazy" decoding="async" />
                  ${!compat ? `<span class="hoyo-tile-lock" title="Hero restricted">🔒</span>` : ""}
                </div>
                <div class="hoyo-tile-plate">
                  <span class="hoyo-tile-slot">${escapeHtml(shortSlotLabel(item.equipSlot) || cat)}</span>
                  <span class="hoyo-tile-name">${escapeHtml(item.name)}</span>
                </div>
              </button>`;
            })
            .join("")}
        </div>`;

  // Iconic HoYoverse Right-Hand Detail & Action Card (Pure Cosmetic / Wardrobe — Zero Equipment Stats!)
  let detailHtml = `
    <aside class="hoyo-detail empty" aria-label="Item Details">
      <div class="hoyo-detail-empty">
        <span class="hoyo-diamond lg" aria-hidden="true">◆</span>
        <p>Select any item to preview and equip.</p>
      </div>
    </aside>
  `;

  if (effectiveSel.item) {
    const item = effectiveSel.item;
    const isEquipped = effectiveSel.source === "equipped";
    const compat = state.isItemCompatibleWithActiveHero(item);
    const currentInSlot = item.equipSlot ? state.getEquipped(item.equipSlot) : null;
    const itemRarity = item.tab === "costume" ? "rarity-gold" : cat === "accessory" ? "rarity-violet" : "rarity-azure";
    const itemStars = item.tab === "costume" ? "★★★★★" : "★★★★";
    const heroRestrictionLabel = item.heroId ? HERO_TITLES[item.heroId] ?? item.heroId : "All Heroes";

    detailHtml = `
      <aside class="hoyo-detail" aria-label="Item Details">
        <div class="hoyo-detail-banner ${itemRarity}">
          <div class="hoyo-detail-head-txt">
            <div class="hoyo-detail-slot">${isEquipped ? "EQUIPPED · " : ""}${escapeHtml(slotLabel(item.equipSlot))}</div>
            <div class="hoyo-detail-name">${escapeHtml(item.name)}</div>
            <div class="hoyo-detail-stars" aria-hidden="true">${itemStars}</div>
          </div>
          <div class="hoyo-detail-art">
            <img src="${escapeHtml(resolveInventoryIconUrl(item.icon))}" alt="${escapeHtml(item.name)}" />
          </div>
        </div>

        <div class="hoyo-detail-body">
          <div class="hoyo-meta-chips">
            <span class="hoyo-meta-chip">${escapeHtml(slotLabel(item.equipSlot) || cat)}</span>
            <span class="hoyo-meta-chip">${escapeHtml(heroRestrictionLabel)}</span>
            ${isEquipped ? `<span class="hoyo-meta-chip is-worn">Currently Worn</span>` : ""}
          </div>
          ${
            !isEquipped && currentInSlot
              ? `<div class="hoyo-swap-note">Replaces: <b>${escapeHtml(currentInSlot.name)}</b></div>`
              : ""
          }
          ${item.desc ? `<p class="hoyo-detail-desc">${escapeHtml(item.desc)}</p>` : ""}
        </div>

        <div class="hoyo-detail-foot">
          ${
            isEquipped && effectiveSel.slot
              ? `<button type="button" class="hoyo-cta danger" data-action="unequip-sel" data-slot="${effectiveSel.slot}">Unequip</button>`
              : compat
                ? `<button type="button" class="hoyo-cta gold" data-action="equip-sel" data-id="${escapeHtml(item.id)}">${currentInSlot ? "Swap & Equip" : "Equip"}</button>`
                : `<div class="hoyo-cta locked">${escapeHtml(heroRestrictionLabel)} Only</div>`
          }
        </div>
      </aside>
    `;
  }

  mountEl.innerHTML = `
    <div class="hoyo-shell" data-category="${cat}">
      ${headerHtml}
      <div class="hoyo-workspace">
        <main class="hoyo-main">
          ${wornStripHtml}
          ${filterRowHtml}
          <div class="hoyo-grid-scroll">${gridHtml}</div>
        </main>
        ${detailHtml}
      </div>
    </div>
  `;

  // Restore scroll positions & live search focus
  const newGrid = mountEl.querySelector<HTMLElement>(".hoyo-grid-scroll");
  if (newGrid) newGrid.scrollTop = prevGridScroll;
  const newDetail = mountEl.querySelector<HTMLElement>(".hoyo-detail-body");
  if (newDetail) newDetail.scrollTop = prevDetailScroll;
  if (activeSearch) {
    const inp = mountEl.querySelector<HTMLInputElement>("#hoyo-bag-search");
    if (inp) {
      inp.focus();
      if (prevCaretStart !== null && prevCaretEnd !== null) {
        inp.setSelectionRange(prevCaretStart, prevCaretEnd);
      }
    }
  }

  // Event bindings
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cat]").forEach((btn) => {
    btn.onclick = () => actions.onSelectCategory(btn.dataset.cat as BagCategoryTab);
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-slot-filter]").forEach((btn) => {
    btn.onclick = () => actions.onSelectSlotFilter(btn.dataset.slotFilter as EquipSlotId | "all");
  });
  mountEl.querySelector<HTMLInputElement>("#hoyo-bag-search")?.addEventListener("input", (e) => {
    actions.onSetSearchQuery((e.target as HTMLInputElement).value);
  });

  mountEl.querySelectorAll<HTMLElement>("[data-eq-slot]").forEach((orb) => {
    const slot = orb.dataset.eqSlot as EquipSlotId;
    orb.onclick = () => {
      if (state.getEquipped(slot)) {
        actions.onSelectEquippedSlot(slot);
      } else {
        actions.onSelectSlotFilter(slot);
      }
    };
    orb.ondblclick = () => {
      if (state.getEquipped(slot)) actions.onUnequipSlot(slot);
    };
  });

  mountEl.querySelectorAll<HTMLElement>("[data-bag-id]").forEach((tile) => {
    const id = tile.dataset.bagId!;
    tile.onclick = () => actions.onSelectBagItem(id);
    tile.ondblclick = () => actions.onEquipItem(id);
  });

  mountEl.querySelector<HTMLButtonElement>('[data-action="equip-sel"]')?.addEventListener("click", (e) => {
    const id = (e.currentTarget as HTMLButtonElement).dataset.id;
    if (id) actions.onEquipItem(id);
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="unequip-sel"]')?.addEventListener("click", (e) => {
    const slot = (e.currentTarget as HTMLButtonElement).dataset.slot as EquipSlotId | undefined;
    if (slot) actions.onUnequipSlot(slot);
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="clear-all-acc"]')?.addEventListener("click", () => {
    actions.onClearAllAccessories();
  });
  mountEl.querySelectorAll<HTMLButtonElement>('[data-action="open-shop"]').forEach((btn) => {
    btn.onclick = () => actions.onOpenShop();
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="close-modal"]')?.addEventListener("click", () => {
    actions.onCloseModal();
  });
}

/**
 * Dedicated Mobile-First "Show, Don't Tell" Item Bag & Equipment Renderer (`mobileInventoryRenderer.ts`).
 *
 * Purpose-built for touch-first ergonomics rather than shrinking the desktop UI:
 *   - Consolidates 7 desktop tabs into 4 visual icon-first chips (`All`, `Style`, `Gear`, `Items`)
 *     that fit in a single row without horizontal scrolling.
 *   - Pure visual icon grid (`>= 68px` touch targets, `50px` sprites, color-coded rarity/type borders,
 *     zero truncated multi-line titles or crowded text tags).
 *   - Compact icon-only Equipped Paperdoll grid (`>= 68px` touch tiles); tapping an empty slot jumps
 *     directly to the matching Bag filter (`Style` or `Gear`).
 *   - Sleek thumb-zone Action Sheet (Portrait) or Side Action Card (Mobile Landscape) showing big
 *     artwork, visual stat/delta pills only (no prose walls), and a `48px` primary thumb CTA button.
 */
import type { InventoryState } from "./inventoryState.ts";
import { formatStatsChips } from "./slotResolver.ts";
import {
  ACCESSORY_SLOT_DEFS,
  EQUIP_SLOT_DEFS,
  getSlotLayer,
  isAccessorySlot,
  type AccessorySlotId,
  type EquipSlotId,
  type InventoryItem,
  type PaperdollLayer,
} from "./types.ts";

export type MobileBagCategory = "all" | "style" | "acc" | "gear" | "items";

export interface MobileInventoryUiState {
  pane: "bag" | "gear";
  category: MobileBagCategory;
  gearLayer: PaperdollLayer;
  accSlotFilter: AccessorySlotId | "all";
  sheetOpen: boolean;
  toastMessage: string;
  toastKind: "ok" | "err" | "info";
}

export interface MobileInventoryActions {
  onSelectPane: (pane: "bag" | "gear") => void;
  onSelectCategory: (category: MobileBagCategory) => void;
  onSelectGearLayer: (layer: PaperdollLayer) => void;
  onSelectAccSlotFilter: (slot: AccessorySlotId | "all") => void;
  onTapEmptyAccSlot: (slot: AccessorySlotId) => void;
  onClearAllAccessories: () => void;
  onSelectBagItem: (id: string) => void;
  onSelectEquippedSlot: (slot: EquipSlotId) => void;
  onTapEmptySlot: (layer: PaperdollLayer) => void;
  onEquipItem: (id: string) => void;
  onUnequipSlot: (slot: EquipSlotId) => void;
  onUseItem: (id: string) => void;
  onOpenShop: () => void;
  onSetSheetOpen: (open: boolean) => void;
  onCloseModal: () => void;
}

export const MOBILE_BAG_CATEGORIES: readonly {
  id: MobileBagCategory;
  icon: string;
  label: string;
}[] = [
  { id: "all", icon: "🎒", label: "All" },
  { id: "style", icon: "✨", label: "Style" },
  { id: "acc", icon: "🪽", label: "Acc" },
  { id: "gear", icon: "⚔", label: "Gear" },
  { id: "items", icon: "🧪", label: "Items" },
];

/** Pure viewport detector for dynamic Desktop ↔ Mobile Item Bag switching on window resize. */
export function isMobileInventoryViewport(
  width = typeof window !== "undefined" ? window.innerWidth : 1280,
  height = typeof window !== "undefined" ? window.innerHeight : 720,
  forceMobileClass = typeof document !== "undefined" && document.body.classList.contains("mobile-ui")
): boolean {
  return forceMobileClass || width <= 920 || height <= 540;
}

/** Consolidates the 7 desktop tabs into 4 clean touch-first mobile categories. */
export function filterMobileBagItems(
  items: InventoryItem[],
  category: MobileBagCategory
): InventoryItem[] {
  if (category === "all") return items;
  if (category === "style") return items.filter((i) => i.tab === "costume");
  if (category === "acc") return items.filter((i) => isAccessorySlot(i.equipSlot));
  if (category === "gear") return items.filter((i) => i.tab === "equip");
  return items.filter(
    (i) => i.tab === "consume" || i.tab === "special" || i.tab === "material" || i.tab === "quest"
  );
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function shortSlotLabel(slot?: EquipSlotId): string {
  if (!slot) return "";
  return EQUIP_SLOT_DEFS.find((d) => d.id === slot)?.shortLabel ?? slot;
}

function renderCompactDeltas(bagItem: InventoryItem, currentEquipped: InventoryItem | null): string {
  if (!bagItem.equipSlot) return "";
  const pills: string[] = [];
  const push = (val: number, label: string) => {
    if (val === 0) return;
    const up = val > 0;
    pills.push(
      `<span class="minv-delta ${up ? "up" : "down"}">${up ? "▲" : "▼"} ${up ? "+" : ""}${val.toLocaleString()} ${label}</span>`
    );
  };
  push((bagItem.stats?.physAtk ?? 0) - (currentEquipped?.stats?.physAtk ?? 0), "ATK");
  push((bagItem.stats?.maxHp ?? 0) - (currentEquipped?.stats?.maxHp ?? 0), "HP");
  push((bagItem.stats?.physDef ?? 0) - (currentEquipped?.stats?.physDef ?? 0), "DEF");
  push((bagItem.stats?.critPct ?? 0) - (currentEquipped?.stats?.critPct ?? 0), "% CRIT");
  return pills.length > 0 ? `<div class="minv-deltas">${pills.join("")}</div>` : "";
}

export function renderMobileInventoryDom(
  mountEl: HTMLElement,
  state: InventoryState,
  ui: MobileInventoryUiState,
  actions: MobileInventoryActions
): void {
  const prevScroll = mountEl.querySelector<HTMLElement>(".minv-scroll")?.scrollTop ?? 0;

  const stats = state.computeStats();
  const allItems = state.getAllBagItems();
  const catItems = filterMobileBagItems(allItems, ui.category);
  const visibleItems =
    ui.category === "acc" && ui.accSlotFilter !== "all"
      ? catItems.filter((it) => it.equipSlot === ui.accSlotFilter)
      : catItems;
  const sel = state.getSelectedItem();

  const categoryChipsHtml = MOBILE_BAG_CATEGORIES.map((c) => {
    const cnt = filterMobileBagItems(allItems, c.id).length;
    const active = ui.category === c.id;
    return `<button type="button" role="tab" aria-selected="${active}" class="minv-cat-chip${active ? " active" : ""}" data-mcat="${c.id}">
      <span class="minv-cat-ico" aria-hidden="true">${c.icon}</span>
      <span class="minv-cat-lbl">${c.label}</span>
      ${cnt > 0 ? `<span class="minv-cat-cnt">${cnt}</span>` : ""}
    </button>`;
  }).join("");

  const bagGridHtml =
    visibleItems.length === 0
      ? `<div class="minv-empty">
          <div class="minv-empty-ico">🛍️</div>
          <button type="button" class="minv-cta-gold sm" data-action="open-shop">🛒 Cash Shop</button>
        </div>`
      : `<div class="minv-icon-grid" role="listbox" aria-label="Bag items">
          ${visibleItems
            .map((item) => {
              const isSel = sel.source === "bag" && sel.item?.id === item.id;
              const kindClass = item.isCashAvatar
                ? "kind-style"
                : item.equipSlot
                  ? "kind-gear"
                  : "kind-misc";
              const cornerDot = item.isCashAvatar
                ? `<span class="minv-tile-dot style" aria-hidden="true">✨</span>`
                : item.equipSlot
                  ? `<span class="minv-tile-dot gear" aria-hidden="true">⚔</span>`
                  : "";
              return `<button
                type="button"
                role="option"
                aria-selected="${isSel}"
                aria-label="${escapeHtml(item.name)}${item.qty > 1 ? `, quantity ${item.qty}` : ""}"
                class="minv-tile ${kindClass}${isSel ? " selected" : ""}"
                data-bag-id="${item.id}"
              >
                <img src="${item.icon}" alt="${escapeHtml(item.name)}" />
                ${cornerDot}
                ${item.qty > 1 ? `<span class="minv-tile-qty">×${item.qty}</span>` : ""}
              </button>`;
            })
            .join("")}
        </div>`;

  const gearSlots =
    ui.gearLayer === "costume"
      ? EQUIP_SLOT_DEFS.filter((d) => d.group === "costume")
      : ui.gearLayer === "accessory"
        ? ACCESSORY_SLOT_DEFS
        : EQUIP_SLOT_DEFS.filter((d) => d.group === "gear" || d.group === "companion");

  const mobAccSubBarHtml =
    ui.pane === "bag" && ui.category === "acc"
      ? `<div class="minv-acc-subbar" role="tablist" aria-label="Accessory sub-slots">
          <button type="button" class="minv-acc-chip${ui.accSlotFilter === "all" ? " active" : ""}" data-macc-filter="all">All (${catItems.length})</button>
          ${ACCESSORY_SLOT_DEFS.map((def) => {
            const slotId = def.id as AccessorySlotId;
            const active = ui.accSlotFilter === slotId;
            return `<button type="button" class="minv-acc-chip${active ? " active" : ""}" data-macc-filter="${slotId}">${def.emptyIcon} ${def.shortLabel}</button>`;
          }).join("")}
        </div>`
      : "";

  const gearGridHtml = `<div class="minv-gear-wrap">
    <div class="minv-stat-strip" aria-label="Character stats">
      <span>⚔ <b>${stats.physAtk.toLocaleString()}</b></span>
      <span>❤ <b>${stats.maxHp.toLocaleString()}</b></span>
      <span>🛡 <b>${stats.physDef.toLocaleString()}</b></span>
      <span>⚡ <b>${stats.critPct}%</b></span>
    </div>
    <div class="minv-layer-bar minv-layer-bar-3" role="tablist" aria-label="Equipment, Costume, or Accessory layer">
      <button type="button" role="tab" aria-selected="${ui.gearLayer === "equip"}" class="minv-layer-btn${ui.gearLayer === "equip" ? " active" : ""}" data-mlayer="equip">
        ⚔ Gear (${Math.max(0, stats.equipLayerCount - stats.accessoryLayerCount)})
      </button>
      <button type="button" role="tab" aria-selected="${ui.gearLayer === "costume"}" class="minv-layer-btn style${ui.gearLayer === "costume" ? " active" : ""}" data-mlayer="costume">
        ✨ Style (${stats.costumeLayerCount})
      </button>
      <button type="button" role="tab" aria-selected="${ui.gearLayer === "accessory"}" class="minv-layer-btn acc${ui.gearLayer === "accessory" ? " active" : ""}" data-mlayer="accessory">
        🪽 Acc (${stats.accessoryLayerCount}/8)
      </button>
    </div>
    ${
      ui.gearLayer === "accessory" && stats.accessoryLayerCount > 0
        ? `<div class="minv-acc-bar">
            <span>🪽 ${stats.accessoryLayerCount} / 8 Equipped</span>
            <button type="button" class="minv-acc-clear" data-action="clear-all-acc">↺ Clear All</button>
          </div>`
        : ""
    }
    <div class="minv-slot-grid${ui.gearLayer === "accessory" ? " acc-grid" : ""}">
      ${gearSlots
        .map((def) => {
          const eq = state.getEquipped(def.id);
          const isSel = sel.source === "equipped" && sel.slot === def.id;
          if (!eq) {
            if (def.group === "accessory") {
              return `<button type="button" class="minv-slot-tile empty acc" data-empty-macc="${def.id}" aria-label="${def.label} empty — browse accessories">
                <span class="minv-slot-ghost" aria-hidden="true">${def.emptyIcon}</span>
                <span class="minv-slot-name">${shortSlotLabel(def.id)}</span>
              </button>`;
            }
            return `<button type="button" class="minv-slot-tile empty" data-empty-layer="${ui.gearLayer}" aria-label="${def.label} empty — browse bag">
              <span class="minv-slot-ghost" aria-hidden="true">${def.emptyIcon}</span>
              <span class="minv-slot-name">${shortSlotLabel(def.id)}</span>
            </button>`;
          }
          return `<button type="button" class="minv-slot-tile filled${isSel ? " selected" : ""}${eq.isCashAvatar ? " style" : ""}${def.group === "accessory" ? " acc" : ""}" data-eq-slot="${def.id}" aria-pressed="${isSel}" aria-label="${def.label}: ${escapeHtml(eq.name)}">
            <img src="${eq.icon}" alt="${escapeHtml(eq.name)}" />
            <span class="minv-slot-name">${shortSlotLabel(def.id)}</span>
          </button>`;
        })
        .join("")}
    </div>
  </div>`;

  // Concise visual Action Sheet / Side Action Card ("Show, Don't Tell" — big sprite, stat pills, 48px thumb CTA)
  let actionCardHtml = `<div class="minv-sheet-empty">Tap an item to Equip or Use</div>`;
  if (sel.item) {
    const it = sel.item;
    const isEquippedView = sel.source === "equipped" && sel.slot;
    const isConsumable = Boolean(it.fullRecovery || it.hpRestore || it.mpRestore);
    const statChips = formatStatsChips(it.stats).slice(0, 4);
    const curInSlot = !isEquippedView && it.equipSlot ? state.getEquipped(it.equipSlot) : null;

    let ctaHtml = "";
    if (isEquippedView && sel.slot) {
      ctaHtml = `<button type="button" class="minv-cta-warn" data-unequip-slot="${sel.slot}">↩ Unequip</button>`;
    } else if (it.equipSlot) {
      const isStyle = getSlotLayer(it.equipSlot) === "costume";
      ctaHtml = `<button type="button" class="minv-cta-gold${isStyle ? " style" : ""}" data-equip-id="${it.id}">
        ${isStyle ? "✨ Wear" : "⚔ Equip"} · ${shortSlotLabel(it.equipSlot)}
      </button>`;
    } else if (isConsumable) {
      ctaHtml = `<button type="button" class="minv-cta-green" data-use-id="${it.id}" ${it.qty <= 0 ? "disabled" : ""}>
        🧪 Use (×${it.qty})
      </button>`;
    } else {
      ctaHtml = `<div class="minv-pill-muted">Bag Item · ×${it.qty}</div>`;
    }

    const effectSummary =
      statChips.length === 0 && !it.equipSlot
        ? `<div class="minv-brief-line">${escapeHtml(it.desc)}</div>`
        : "";

    actionCardHtml = `
      <div class="minv-sheet-handle" aria-hidden="true"><span></span></div>
      <div class="minv-sheet-top">
        <div class="minv-sheet-ico${it.isCashAvatar ? " style" : ""}">
          <img src="${it.icon}" alt="${escapeHtml(it.name)}" />
        </div>
        <div class="minv-sheet-info">
          <div class="minv-sheet-name">${escapeHtml(it.name)}</div>
          <div class="minv-sheet-tags">
            ${it.equipSlot ? `<span class="minv-tag ${it.isCashAvatar ? "style" : "gear"}">${shortSlotLabel(it.equipSlot)}</span>` : ""}
            ${isEquippedView ? `<span class="minv-tag on">ON</span>` : ""}
            ${it.qty > 1 ? `<span class="minv-tag qty">×${it.qty}</span>` : ""}
          </div>
        </div>
        <button type="button" class="minv-sheet-x" data-action="close-sheet" aria-label="Close">✕</button>
      </div>
      ${!isEquippedView && it.equipSlot ? renderCompactDeltas(it, curInSlot) : ""}
      ${statChips.length > 0 ? `<div class="minv-chips">${statChips.map((c) => `<span>${c}</span>`).join("")}</div>` : ""}
      ${effectSummary}
      <div class="minv-sheet-cta">${ctaHtml}</div>
    `;
  }

  const toastHtml = ui.toastMessage
    ? `<div class="minv-toast ${ui.toastKind}" role="status" aria-live="polite">${escapeHtml(ui.toastMessage)}</div>`
    : "";

  mountEl.innerHTML = `<div class="minv-shell${ui.sheetOpen ? " sheet-open" : ""}" role="dialog" aria-modal="true" aria-label="Mobile Item Bag">
    <header class="minv-topbar">
      <div class="minv-seg" role="tablist" aria-label="Bag or Gear">
        <button type="button" role="tab" aria-selected="${ui.pane === "bag"}" class="minv-seg-btn${ui.pane === "bag" ? " active" : ""}" data-mpane="bag">
          🎒 Bag <em>${allItems.length}</em>
        </button>
        <button type="button" role="tab" aria-selected="${ui.pane === "gear"}" class="minv-seg-btn${ui.pane === "gear" ? " active" : ""}" data-mpane="gear">
          🛡 Gear <em>${stats.equippedCount}</em>
        </button>
      </div>
      <div class="minv-top-right">
        <span class="minv-ed-pill" title="ED Balance"><em>ED</em> <b>${state.ed.toLocaleString()}</b></span>
        <button type="button" class="minv-ico-btn" data-action="open-shop" aria-label="Cash Shop">🛒</button>
        <button type="button" class="minv-ico-btn" data-action="close" aria-label="Close">✕</button>
      </div>
    </header>

    ${toastHtml}

    <div class="minv-main">
      <section class="minv-browse">
        ${ui.pane === "bag" ? `<div class="minv-cat-bar" role="tablist" aria-label="Bag filter">${categoryChipsHtml}</div>${mobAccSubBarHtml}` : ""}
        <div class="minv-scroll">
          ${ui.pane === "bag" ? bagGridHtml : gearGridHtml}
        </div>
      </section>

      <div class="minv-backdrop" data-action="close-sheet"></div>
      <aside class="minv-sheet" aria-label="Item Actions">${actionCardHtml}</aside>
    </div>
  </div>`;

  const sc = mountEl.querySelector<HTMLElement>(".minv-scroll");
  if (sc) sc.scrollTop = prevScroll;

  mountEl.querySelectorAll<HTMLButtonElement>("[data-mpane]").forEach((btn) => {
    btn.onclick = () => actions.onSelectPane((btn.dataset.mpane as "bag" | "gear") ?? "bag");
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-mcat]").forEach((btn) => {
    btn.onclick = () => {
      if (sc) sc.scrollTop = 0;
      actions.onSelectCategory((btn.dataset.mcat as MobileBagCategory) ?? "all");
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-mlayer]").forEach((btn) => {
    btn.onclick = () => actions.onSelectGearLayer((btn.dataset.mlayer as PaperdollLayer) ?? "equip");
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-macc-filter]").forEach((btn) => {
    btn.onclick = () => {
      if (sc) sc.scrollTop = 0;
      actions.onSelectAccSlotFilter((btn.dataset.maccFilter ?? "all") as AccessorySlotId | "all");
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-empty-macc]").forEach((btn) => {
    btn.onclick = () => actions.onTapEmptyAccSlot(btn.dataset.emptyMacc as AccessorySlotId);
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="clear-all-acc"]')?.addEventListener("click", actions.onClearAllAccessories);
  mountEl.querySelectorAll<HTMLButtonElement>("[data-bag-id]").forEach((btn) => {
    btn.onclick = () => actions.onSelectBagItem(btn.dataset.bagId ?? "");
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-eq-slot]").forEach((btn) => {
    btn.onclick = () => actions.onSelectEquippedSlot(btn.dataset.eqSlot as EquipSlotId);
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-empty-layer]").forEach((btn) => {
    btn.onclick = () => actions.onTapEmptySlot((btn.dataset.emptyLayer as PaperdollLayer) ?? "equip");
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-equip-id]").forEach((btn) => {
    btn.onclick = () => actions.onEquipItem(btn.dataset.equipId ?? "");
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-unequip-slot]").forEach((btn) => {
    btn.onclick = () => actions.onUnequipSlot(btn.dataset.unequipSlot as EquipSlotId);
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-use-id]").forEach((btn) => {
    btn.onclick = () => actions.onUseItem(btn.dataset.useId ?? "");
  });
  mountEl.querySelectorAll<HTMLElement>('[data-action="open-shop"]').forEach((btn) => {
    btn.onclick = () => actions.onOpenShop();
  });
  mountEl.querySelectorAll<HTMLElement>('[data-action="close-sheet"]').forEach((el) => {
    el.onclick = () => actions.onSetSheetOpen(false);
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="close"]')?.addEventListener("click", actions.onCloseModal);
}

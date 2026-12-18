/**
 * Adaptive Mobile-First + Desktop High-Legibility Item Bag & Equipment DOM Renderer (`renderInventoryDom`).
 *
 * Engineered for effortless visual identification and WCAG-accessible interaction on both Desktop & Mobile:
 *   - Desktop & Landscape (>= 620px): Generous 3-column layout (Dual-Layer Equipped Paperdoll |
 *     Searchable Grid/List Bag with large 54px sprites & 12.5px labels | Magnified 72px Inspector).
 *   - Portrait (< 620px): Full-width `[Bag | Gear]` segmented switcher + frosted Slide-Up Action Sheet.
 *   - Direct 1-click/1-tap Equip & Unequip, Desktop Double-Click quick Equip/Use/Unequip,
 *     Grid ↔ Detailed List switcher, live Search filter, keyboard Enter/Space support, and scroll preservation.
 */
import type { InventoryState } from "./inventoryState.ts";
import { formatStatsChips } from "./slotResolver.ts";
import {
  ACCESSORY_SLOT_DEFS,
  EQUIP_SLOT_DEFS,
  getSlotLayer,
  isAccessorySlot,
  type AccessorySlotId,
  type AccessoryZone,
  type EquipSlotId,
  type InventoryItem,
  type InventoryTab,
  type PaperdollLayer,
} from "./types.ts";

export type InventoryViewMode = "grid" | "list";

export interface InventoryUiState {
  portraitPane: "bag" | "gear";
  gearLayer: PaperdollLayer;
  accSlotFilter: AccessorySlotId | "all";
  viewMode: InventoryViewMode;
  searchQuery: string;
  sheetOpen: boolean;
  toastMessage: string;
  toastKind: "ok" | "err" | "info";
}

export interface InventoryDomActions {
  onSelectTab: (tab: InventoryTab) => void;
  onSelectPortraitPane: (pane: "bag" | "gear") => void;
  onSelectGearLayer: (layer: PaperdollLayer) => void;
  onSelectAccSlotFilter: (slot: AccessorySlotId | "all") => void;
  onTapEmptyAccSlot: (slot: AccessorySlotId) => void;
  onClearAllAccessories: () => void;
  onSetViewMode: (mode: InventoryViewMode) => void;
  onSetSearchQuery: (query: string) => void;
  onSelectBagItem: (id: string) => void;
  onSelectEquippedSlot: (slot: EquipSlotId) => void;
  onEquipItem: (id: string) => void;
  onUnequipSlot: (slot: EquipSlotId) => void;
  onUseItem: (id: string) => void;
  onOpenShop: () => void;
  onSetSheetOpen: (open: boolean) => void;
  onCloseModal: () => void;
}

const BAG_TABS: readonly { id: InventoryTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "costume", label: "Costume" },
  { id: "accessory", label: "💎 Acc" },
  { id: "equip", label: "Equip" },
  { id: "consume", label: "Consume" },
  { id: "special", label: "Special" },
  { id: "material", label: "Material" },
  { id: "quest", label: "Quest" },
];

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function slotLabel(slot?: EquipSlotId): string {
  if (!slot) return "";
  return EQUIP_SLOT_DEFS.find((d) => d.id === slot)?.label ?? slot;
}

/** Pure, case-insensitive multi-field filter for live Item Bag search (matches name, desc, slot, or tab). */
export function filterBagItemsByQuery(items: InventoryItem[], query: string): InventoryItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((item) => {
    const slotText = slotLabel(item.equipSlot).toLowerCase();
    const statsText = formatStatsChips(item.stats).join(" ").toLowerCase();
    return (
      item.name.toLowerCase().includes(q) ||
      item.desc.toLowerCase().includes(q) ||
      item.tab.toLowerCase().includes(q) ||
      slotText.includes(q) ||
      statsText.includes(q)
    );
  });
}

function renderDeltaComparison(bagItem: InventoryItem, currentEquipped: InventoryItem | null): string {
  if (!bagItem.equipSlot) return "";
  if (!currentEquipped) {
    return `<div class="inv-cmp-row empty">Slot [${slotLabel(bagItem.equipSlot)}] is empty — equipping adds full stats!</div>`;
  }
  const atkDelta = (bagItem.stats?.physAtk ?? 0) - (currentEquipped.stats?.physAtk ?? 0);
  const hpDelta = (bagItem.stats?.maxHp ?? 0) - (currentEquipped.stats?.maxHp ?? 0);
  const defDelta = (bagItem.stats?.physDef ?? 0) - (currentEquipped.stats?.physDef ?? 0);
  const critDelta = (bagItem.stats?.critPct ?? 0) - (currentEquipped.stats?.critPct ?? 0);

  const pills: string[] = [];
  const pushDelta = (val: number, unit: string) => {
    if (val === 0) return;
    const cls = val > 0 ? "up" : "down";
    const sign = val > 0 ? "+" : "";
    pills.push(`<span class="inv-delta ${cls}">${sign}${val.toLocaleString()} ${unit}</span>`);
  };
  pushDelta(atkDelta, "ATK");
  pushDelta(hpDelta, "HP");
  pushDelta(defDelta, "DEF");
  pushDelta(critDelta, "% CRIT");

  return `<div class="inv-cmp-row">
    <div class="inv-cmp-cur">Swaps out: <b>${escapeHtml(currentEquipped.name)}</b></div>
    ${pills.length > 0 ? `<div class="inv-cmp-deltas">${pills.join("")}</div>` : ""}
  </div>`;
}

export function renderInventoryDom(
  mountEl: HTMLElement,
  state: InventoryState,
  ui: InventoryUiState,
  actions: InventoryDomActions
): void {
  const prevGearScroll = mountEl.querySelector<HTMLElement>(".inv-gear-scroll")?.scrollTop ?? 0;
  const prevBagScroll = mountEl.querySelector<HTMLElement>(".inv-grid-scroll")?.scrollTop ?? 0;
  const prevInspScroll = mountEl.querySelector<HTMLElement>(".inv-insp-scroll")?.scrollTop ?? 0;

  // Preserve search input focus & cursor position while typing live
  const activeSearch = document.activeElement?.id === "inv-search-input";
  const prevCaretStart = activeSearch
    ? (document.activeElement as HTMLInputElement).selectionStart
    : null;
  const prevCaretEnd = activeSearch
    ? (document.activeElement as HTMLInputElement).selectionEnd
    : null;

  const stats = state.computeStats();
  const allItems = state.getAllBagItems();
  const tabItems = state.getBagItems();
  const accFilteredTabItems =
    state.activeTab === "accessory" && ui.accSlotFilter !== "all"
      ? tabItems.filter((it) => it.equipSlot === ui.accSlotFilter)
      : tabItems;
  const visibleItems = filterBagItemsByQuery(accFilteredTabItems, ui.searchQuery);
  const sel = state.getSelectedItem();

  const renderSlotCard = (def: (typeof EQUIP_SLOT_DEFS)[number]): string => {
    const eq = state.getEquipped(def.id);
    const isSel = sel.source === "equipped" && sel.slot === def.id;
    const isAcc = def.group === "accessory";
    const isActiveFilter = isAcc && state.activeTab === "accessory" && ui.accSlotFilter === def.id;
    if (!eq) {
      if (isAcc) {
        return `<button type="button" class="inv-eq-card empty acc-slot${isActiveFilter ? " active-filter" : ""}" data-empty-acc-slot="${def.id}" aria-label="${def.label}: Empty — filter bag">
          <div class="inv-eq-ico empty" aria-hidden="true">${def.emptyIcon}</div>
          <div class="inv-eq-meta">
            <div class="inv-eq-slot-lbl">${def.label}</div>
            <div class="inv-eq-item-name dim">Tap to browse</div>
          </div>
        </button>`;
      }
      return `<div class="inv-eq-card empty" data-eq-slot="${def.id}" aria-label="${def.label}: Empty">
        <div class="inv-eq-ico empty" aria-hidden="true">${def.emptyIcon}</div>
        <div class="inv-eq-meta">
          <div class="inv-eq-slot-lbl">${def.label}</div>
          <div class="inv-eq-item-name dim">Empty Slot</div>
        </div>
      </div>`;
    }
    return `<div class="inv-eq-card filled${isSel ? " selected" : ""}${eq.isCashAvatar ? " avatar" : ""}${isAcc ? " acc-slot" : ""}" data-eq-slot="${def.id}" role="button" tabindex="0" aria-pressed="${isSel}" title="${escapeHtml(eq.name)} (${def.label}) — Double-click to Unequip">
      <div class="inv-eq-ico">
        <img src="${eq.icon}" alt="${escapeHtml(eq.name)}" />
      </div>
      <div class="inv-eq-meta">
        <div class="inv-eq-slot-lbl">${def.label}${eq.isCashAvatar ? ` <em>CASH</em>` : ""}</div>
        <div class="inv-eq-item-name">${escapeHtml(eq.name)}</div>
      </div>
      <button type="button" class="inv-quick-unequip" data-unequip-slot="${def.id}" title="Unequip ${escapeHtml(eq.name)} to Bag" aria-label="Unequip ${escapeHtml(eq.name)}">✕</button>
    </div>`;
  };

  const renderSlotGroup = (group: "gear" | "accessory" | "companion" | "costume", title: string): string => {
    const defs = EQUIP_SLOT_DEFS.filter((d) => d.group === group);
    return `<div class="inv-slot-group">
      <div class="inv-group-title">${title}</div>
      <div class="inv-slot-grid">
        ${defs.map((def) => renderSlotCard(def)).join("")}
      </div>
    </div>`;
  };

  const renderAccessoryBoard = (): string => {
    const zones: readonly { id: AccessoryZone; title: string }[] = [
      { id: "head", title: "Head & Face (3 Slots)" },
      { id: "body", title: "Body & Aura (2 Slots)" },
      { id: "combat", title: "Combat Ornaments (3 Slots)" },
    ];
    return `<div class="inv-acc-board">
      <div class="inv-acc-board-head">
        <span class="inv-acc-meter">💎 <b>${stats.accessoryLayerCount} / 8</b> Accessories Active</span>
        ${
          stats.accessoryLayerCount > 0
            ? `<button type="button" class="inv-acc-clear-btn" data-action="clear-all-acc" title="Unequip all ${stats.accessoryLayerCount} accessories to Bag">↺ Clear All</button>`
            : ""
        }
      </div>
      ${zones
        .map((z) => {
          const defs = ACCESSORY_SLOT_DEFS.filter((d) => d.accessoryZone === z.id);
          return `<div class="inv-slot-group">
            <div class="inv-group-title">${z.title}</div>
            <div class="inv-slot-grid inv-acc-grid">
              ${defs.map((def) => renderSlotCard(def)).join("")}
            </div>
          </div>`;
        })
        .join("")}
    </div>`;
  };

  const tabsHtml = BAG_TABS.map((t) => {
    const count =
      t.id === "all"
        ? allItems.length
        : t.id === "accessory"
          ? allItems.filter((it) => isAccessorySlot(it.equipSlot)).length
          : allItems.filter((it) => it.tab === t.id).length;
    const active = state.activeTab === t.id;
    return `<button type="button" role="tab" aria-selected="${active}" class="inv-tab-pill${active ? " active" : ""}" data-inv-tab="${t.id}">
      ${t.label}${count > 0 ? `<span class="inv-tab-cnt">${count}</span>` : ""}
    </button>`;
  }).join("");

  const accBagFilterBarHtml =
    state.activeTab === "accessory"
      ? `<div class="inv-acc-filter-bar" role="tablist" aria-label="Filter accessories by sub-slot">
          <button type="button" role="tab" aria-selected="${ui.accSlotFilter === "all"}" class="inv-acc-fchip${ui.accSlotFilter === "all" ? " active" : ""}" data-inv-acc-filter="all">All (${tabItems.length})</button>
          ${ACCESSORY_SLOT_DEFS.map((def) => {
            const slotId = def.id as AccessorySlotId;
            const cnt = tabItems.filter((it) => it.equipSlot === slotId).length;
            const worn = Boolean(state.getEquipped(slotId));
            const active = ui.accSlotFilter === slotId;
            return `<button type="button" role="tab" aria-selected="${active}" class="inv-acc-fchip${active ? " active" : ""}${worn ? " worn" : ""}" data-inv-acc-filter="${slotId}">
              ${def.emptyIcon} ${def.shortLabel}${cnt > 0 ? ` <em>${cnt}</em>` : ""}
            </button>`;
          }).join("")}
        </div>`
      : "";

  const renderBagItemTag = (item: InventoryItem): string => {
    if (item.equipSlot) {
      return item.isCashAvatar
        ? `<span class="inv-cell-tag avatar">${slotLabel(item.equipSlot)}</span>`
        : `<span class="inv-cell-tag eq">${slotLabel(item.equipSlot)}</span>`;
    }
    const shortTab: Record<InventoryTab, string> = {
      all: "ITEM",
      equip: "EQUIP",
      costume: "COSTUME",
      accessory: "ACC",
      consume: "USE",
      special: "SPEC",
      material: "MAT",
      quest: "MISC",
    };
    return `<span class="inv-cell-tag misc">${shortTab[item.tab] ?? item.tab.toUpperCase()}</span>`;
  };

  let bagContentHtml = "";
  if (visibleItems.length === 0) {
    bagContentHtml = ui.searchQuery.trim()
      ? `<div class="inv-empty-box">
          <div class="inv-empty-ico">🔍</div>
          <div class="inv-empty-title">No Matching Items</div>
          <div class="inv-empty-sub">No items matched "${escapeHtml(ui.searchQuery.trim())}" in this tab.</div>
          <button type="button" class="inv-btn-gold sm" data-action="clear-search">Clear Search</button>
        </div>`
      : `<div class="inv-empty-box">
          <div class="inv-empty-ico">🎒</div>
          <div class="inv-empty-title">No Items in This Tab</div>
          <div class="inv-empty-sub">Visit the Cash Shop (M) to buy Costumes, Weapons, Accessories, and Pets!</div>
          <button type="button" class="inv-btn-gold sm" data-action="open-shop">Open Cash Shop (M)</button>
        </div>`;
  } else if (ui.viewMode === "list") {
    bagContentHtml = `<div class="inv-list" role="listbox" aria-label="Bag items list">
      ${visibleItems
        .map((item) => {
          const isSel = sel.source === "bag" && sel.item?.id === item.id;
          const isConsumable = Boolean(item.fullRecovery || item.hpRestore || item.mpRestore);
          const statSummary = formatStatsChips(item.stats).slice(0, 3).join(" · ");
          const quickAction = item.equipSlot
            ? `<button type="button" class="inv-row-cta equip${item.isCashAvatar ? " avatar" : ""}" data-equip-id="${item.id}">Equip</button>`
            : isConsumable
              ? `<button type="button" class="inv-row-cta use" data-use-id="${item.id}" ${item.qty <= 0 ? "disabled" : ""}>Use</button>`
              : "";
          return `<div class="inv-list-row${isSel ? " selected" : ""}${item.equipSlot ? " equippable" : ""}" data-bag-id="${item.id}" role="option" aria-selected="${isSel}" tabindex="0">
            <div class="inv-list-ico">
              <img src="${item.icon}" alt="${escapeHtml(item.name)}" />
              ${item.qty > 1 ? `<span class="inv-tile-qty">×${item.qty}</span>` : ""}
            </div>
            <div class="inv-list-meta">
              <div class="inv-list-top">
                <span class="inv-list-name">${escapeHtml(item.name)}</span>
                ${renderBagItemTag(item)}
              </div>
              <div class="inv-list-sub">${escapeHtml(statSummary || item.desc)}</div>
            </div>
            ${quickAction}
          </div>`;
        })
        .join("")}
    </div>`;
  } else {
    bagContentHtml = `<div class="inv-grid" role="listbox" aria-label="Bag items grid">
      ${visibleItems
        .map((item) => {
          const isSel = sel.source === "bag" && sel.item?.id === item.id;
          const hint = item.equipSlot
            ? `${item.name} (${slotLabel(item.equipSlot)}) — Click to inspect, Double-click to Equip`
            : `${item.name} — Click to inspect`;
          return `<button
            type="button"
            role="option"
            aria-selected="${isSel}"
            class="inv-item-tile${isSel ? " selected" : ""}${item.equipSlot ? " equippable" : ""}${item.isCashAvatar ? " avatar" : ""}"
            data-bag-id="${item.id}"
            title="${escapeHtml(hint)}"
          >
            <div class="inv-tile-head">
              ${renderBagItemTag(item)}
              ${item.qty > 1 ? `<span class="inv-tile-qty-pill">×${item.qty}</span>` : ""}
            </div>
            <div class="inv-tile-ico">
              <img src="${item.icon}" alt="${escapeHtml(item.name)}" />
            </div>
            <span class="inv-tile-name">${escapeHtml(item.name)}</span>
          </button>`;
        })
        .join("")}
    </div>`;
  }

  let inspectorHtml = "";
  if (sel.item) {
    const it = sel.item;
    const isEquippedView = sel.source === "equipped" && sel.slot;
    const isConsumable = Boolean(it.fullRecovery || it.hpRestore || it.mpRestore);
    const statChips = formatStatsChips(it.stats);
    const curInSlot = !isEquippedView && it.equipSlot ? state.getEquipped(it.equipSlot) : null;

    let ctaHtml = "";
    if (isEquippedView && sel.slot) {
      ctaHtml = `<button type="button" class="inv-btn-warn" data-unequip-slot="${sel.slot}">
        ↩ Unequip to Bag (${slotLabel(sel.slot)})
      </button>`;
    } else if (it.equipSlot) {
      const isCostume = getSlotLayer(it.equipSlot) === "costume";
      ctaHtml = `<button type="button" class="inv-btn-gold${isCostume ? " costume" : ""}" data-equip-id="${it.id}">
        ${isCostume ? "✨" : "⚔"} Equip to ${slotLabel(it.equipSlot)}
      </button>`;
    } else if (isConsumable) {
      ctaHtml = `<button type="button" class="inv-btn-green" data-use-id="${it.id}" ${it.qty <= 0 ? "disabled" : ""}>
        🧪 Use Now (${it.qty} left)
      </button>`;
    } else {
      ctaHtml = `<div class="inv-info-pill">Utility / Material Item — Stored safely in Bag</div>`;
    }

    inspectorHtml = `
      <div class="inv-sheet-grab" aria-hidden="true"><span></span></div>
      <div class="inv-insp-head">
        <div class="inv-insp-ico">
          <img src="${it.icon}" alt="${escapeHtml(it.name)}" />
        </div>
        <div class="inv-insp-title-col">
          <div class="inv-insp-name">${escapeHtml(it.name)}</div>
          <div class="inv-insp-badges">
            <span class="inv-badge ${isEquippedView ? "equipped" : "bag"}">${isEquippedView ? "EQUIPPED" : "IN BAG"}</span>
            ${it.equipSlot ? `<span class="inv-badge slot">${slotLabel(it.equipSlot)}</span>` : ""}
            ${it.isCashAvatar ? `<span class="inv-badge cash">CASH ITEM</span>` : ""}
            ${it.qty > 1 ? `<span class="inv-badge qty">QTY ×${it.qty}</span>` : ""}
          </div>
        </div>
        <button type="button" class="inv-sheet-close" data-action="close-sheet" aria-label="Close item inspector">✕</button>
      </div>
      <div class="inv-insp-scroll">
        <div class="inv-insp-cta">${ctaHtml}</div>
        ${!isEquippedView && it.equipSlot ? renderDeltaComparison(it, curInSlot) : ""}
        ${
          statChips.length > 0
            ? `<div class="inv-stat-chips">${statChips.map((c) => `<span>${c}</span>`).join("")}</div>`
            : ""
        }
        <div class="inv-desc-box">${escapeHtml(it.desc)}</div>
        <div class="inv-kbd-tip">Tip: Double-click any item to Equip / Use / Unequip immediately.</div>
      </div>
    `;
  }

  const toastHtml = ui.toastMessage
    ? `<div class="inv-toast ${ui.toastKind}" role="status" aria-live="polite">${escapeHtml(ui.toastMessage)}</div>`
    : "";

  mountEl.innerHTML = `<div class="inv-shell pane-${ui.portraitPane}${ui.sheetOpen ? " sheet-open" : ""}" role="dialog" aria-modal="true" aria-label="Item Bag and Equipment">
    <header class="inv-header">
      <div class="inv-brand">
        <img src="/staging/assets/ui/icon_eq_weapon.png" alt="Bag" />
        <div>
          <div class="inv-brand-title">ITEM BAG &amp; EQUIPMENT</div>
          <div class="inv-brand-sub">Slots <b id="inv-count">${allItems.length} / ${state.maxBagSlots}</b> · ED <b id="inv-ed-val">${state.ed.toLocaleString()}</b></div>
        </div>
      </div>

      <div class="inv-portrait-switch" role="tablist" aria-label="Bag or Gear view">
        <button type="button" class="inv-sw-pill${ui.portraitPane === "bag" ? " active" : ""}" data-pane="bag">🎒 Bag (${allItems.length})</button>
        <button type="button" class="inv-sw-pill${ui.portraitPane === "gear" ? " active" : ""}" data-pane="gear">🛡 Gear (${stats.equippedCount})</button>
      </div>

      <div class="inv-head-right">
        <div class="inv-live-stats" title="Live Total Character Stats">
          <span>⚔ <b>${stats.physAtk.toLocaleString()}</b></span>
          <span>❤ <b>${stats.maxHp.toLocaleString()}</b></span>
        </div>
        <button type="button" class="inv-shop-shortcut" data-action="open-shop" title="Open Cash Shop (M)" aria-label="Open Cash Shop">🛒</button>
        <button type="button" class="inv-close-btn" data-action="close" aria-label="Close Item Bag">✕</button>
      </div>
    </header>

    ${toastHtml}

    <div class="inv-body">
      <section class="inv-gear-col" aria-label="Equipped Gear Paperdoll">
        <div class="inv-hero-strip">
          <img class="inv-hero-art" src="/staging/assets/ui/standing_elsword.png" alt="Elsword" />
          <div class="inv-hero-stats">
            <div><span>Phys Atk</span><b>${stats.physAtk.toLocaleString()}</b></div>
            <div><span>Max HP</span><b>${stats.maxHp.toLocaleString()}</b></div>
            <div><span>Phys Def</span><b>${stats.physDef.toLocaleString()}</b></div>
            <div><span>Crit / Spd</span><b>${stats.critPct}% / ${stats.speedPct}%</b></div>
          </div>
        </div>
        <div class="inv-layer-switch inv-layer-switch-3" role="tablist" aria-label="Equipment, Costume, or Accessory slots">
          <button type="button" role="tab" aria-selected="${ui.gearLayer === "equip"}" class="inv-layer-pill${ui.gearLayer === "equip" ? " active" : ""}" data-gear-layer="equip">
            ⚔ Gear (${Math.max(0, stats.equipLayerCount - stats.accessoryLayerCount)})
          </button>
          <button type="button" role="tab" aria-selected="${ui.gearLayer === "costume"}" class="inv-layer-pill costume${ui.gearLayer === "costume" ? " active" : ""}" data-gear-layer="costume">
            ✨ Costume (${stats.costumeLayerCount})
          </button>
          <button type="button" role="tab" aria-selected="${ui.gearLayer === "accessory"}" class="inv-layer-pill acc${ui.gearLayer === "accessory" ? " active" : ""}" data-gear-layer="accessory">
            💎 Acc (${stats.accessoryLayerCount}/8)
          </button>
        </div>
        <div class="inv-gear-scroll">
          ${
            ui.gearLayer === "costume"
              ? renderSlotGroup("costume", "Avatar Costume Layer")
              : ui.gearLayer === "accessory"
                ? renderAccessoryBoard()
                : `${renderSlotGroup("gear", "Combat Armor & Weapon")}
                   ${renderSlotGroup("companion", "Pet & Mount")}`
          }
        </div>
      </section>

      <section class="inv-bag-col" aria-label="Item Bag Grid">
        <div class="inv-tabs-bar" role="tablist" aria-label="Bag categories">${tabsHtml}</div>
        ${accBagFilterBarHtml}
        <div class="inv-toolbar">
          <div class="inv-search-wrap">
            <span class="inv-search-ico" aria-hidden="true">🔍</span>
            <input
              id="inv-search-input"
              type="search"
              class="inv-search-input"
              value="${escapeHtml(ui.searchQuery)}"
              placeholder="Search items, slots, or stats..."
              aria-label="Search bag items"
            />
            ${ui.searchQuery ? `<button type="button" class="inv-search-clear" data-action="clear-search" aria-label="Clear search">✕</button>` : ""}
          </div>
          <div class="inv-view-toggle" role="group" aria-label="Bag view mode">
            <button type="button" class="inv-view-btn${ui.viewMode === "grid" ? " active" : ""}" data-view-mode="grid" aria-pressed="${ui.viewMode === "grid"}" title="Large Icon Grid View">⊞ Grid</button>
            <button type="button" class="inv-view-btn${ui.viewMode === "list" ? " active" : ""}" data-view-mode="list" aria-pressed="${ui.viewMode === "list"}" title="Detailed List View">☰ List</button>
          </div>
        </div>
        <div class="inv-grid-scroll">${bagContentHtml}</div>
      </section>

      <div class="inv-sheet-backdrop" data-action="close-sheet"></div>
      <aside class="inv-inspector" aria-label="Selected Item Details">${inspectorHtml}</aside>
    </div>
  </div>`;

  // Restore exact scroll positions & search caret synchronously
  const gEl = mountEl.querySelector<HTMLElement>(".inv-gear-scroll");
  if (gEl) gEl.scrollTop = prevGearScroll;
  const bEl = mountEl.querySelector<HTMLElement>(".inv-grid-scroll");
  if (bEl) bEl.scrollTop = prevBagScroll;
  const iEl = mountEl.querySelector<HTMLElement>(".inv-insp-scroll");
  if (iEl) iEl.scrollTop = prevInspScroll;

  const searchInput = mountEl.querySelector<HTMLInputElement>("#inv-search-input");
  if (searchInput) {
    if (activeSearch) {
      searchInput.focus();
      if (prevCaretStart !== null && prevCaretEnd !== null) {
        searchInput.setSelectionRange(prevCaretStart, prevCaretEnd);
      }
    }
    searchInput.oninput = () => actions.onSetSearchQuery(searchInput.value);
  }

  // Bind declarative event handlers
  mountEl.querySelectorAll<HTMLButtonElement>("[data-inv-tab]").forEach((btn) => {
    btn.onclick = () => {
      if (bEl) bEl.scrollTop = 0;
      actions.onSelectTab(btn.dataset.invTab as InventoryTab);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-pane]").forEach((btn) => {
    btn.onclick = () => actions.onSelectPortraitPane((btn.dataset.pane as "bag" | "gear") ?? "bag");
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-gear-layer]").forEach((btn) => {
    btn.onclick = () => actions.onSelectGearLayer((btn.dataset.gearLayer as PaperdollLayer) ?? "equip");
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-inv-acc-filter]").forEach((btn) => {
    btn.onclick = () => {
      if (bEl) bEl.scrollTop = 0;
      actions.onSelectAccSlotFilter((btn.dataset.invAccFilter ?? "all") as AccessorySlotId | "all");
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-empty-acc-slot]").forEach((btn) => {
    btn.onclick = () => actions.onTapEmptyAccSlot(btn.dataset.emptyAccSlot as AccessorySlotId);
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="clear-all-acc"]')?.addEventListener("click", actions.onClearAllAccessories);
  mountEl.querySelectorAll<HTMLButtonElement>("[data-view-mode]").forEach((btn) => {
    btn.onclick = () => actions.onSetViewMode((btn.dataset.viewMode as InventoryViewMode) ?? "grid");
  });
  mountEl.querySelectorAll<HTMLElement>("[data-bag-id]").forEach((el) => {
    const id = el.dataset.bagId ?? "";
    const item = allItems.find((it) => it.id === id);
    el.onclick = (e) => {
      if ((e.target as HTMLElement).closest(".inv-row-cta")) return;
      actions.onSelectBagItem(id);
    };
    el.ondblclick = (e) => {
      if ((e.target as HTMLElement).closest(".inv-row-cta")) return;
      if (!item) return;
      if (item.equipSlot) {
        actions.onEquipItem(id);
      } else if (item.fullRecovery || item.hpRestore || item.mpRestore) {
        actions.onUseItem(id);
      }
    };
    el.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        actions.onSelectBagItem(id);
      }
    };
  });
  mountEl.querySelectorAll<HTMLElement>("[data-eq-slot]").forEach((card) => {
    const slot = card.dataset.eqSlot as EquipSlotId;
    card.onclick = (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      actions.onSelectEquippedSlot(slot);
    };
    card.ondblclick = (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      if (state.getEquipped(slot)) {
        actions.onUnequipSlot(slot);
      }
    };
    card.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        actions.onSelectEquippedSlot(slot);
      }
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-equip-id]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onEquipItem(btn.dataset.equipId ?? "");
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-unequip-slot]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onUnequipSlot(btn.dataset.unequipSlot as EquipSlotId);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-use-id]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onUseItem(btn.dataset.useId ?? "");
    };
  });
  mountEl.querySelectorAll<HTMLElement>('[data-action="clear-search"]').forEach((btn) => {
    btn.onclick = () => actions.onSetSearchQuery("");
  });
  mountEl.querySelectorAll<HTMLElement>('[data-action="open-shop"]').forEach((btn) => {
    btn.onclick = () => actions.onOpenShop();
  });
  mountEl.querySelectorAll<HTMLElement>('[data-action="close-sheet"]').forEach((el) => {
    el.onclick = () => actions.onSetSheetOpen(false);
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="close"]')?.addEventListener("click", actions.onCloseModal);
}

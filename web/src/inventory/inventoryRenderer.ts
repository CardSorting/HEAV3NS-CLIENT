/**
 * Adaptive Mobile-First + Desktop Item Bag & Equipment DOM Renderer (`renderInventoryDom`).
 *
 * Designed from the ground up for 1-tap mobile Equip / Unequip / Swap ergonomics:
 *   - Landscape (>= 620px) & Desktop: Interactive Equipped Gear Panel + Filterable Bag Grid + Live Action Inspector.
 *   - Portrait (< 620px): Full-width `[Bag | Gear]` segmented switcher + frosted Slide-Up Action Sheet.
 *   - Direct 1-tap Equip (with automatic previous-item swap back into Bag), direct 1-tap Unequip on every slot,
 *     and live stat delta comparison against currently equipped gear.
 *   - Preserves exact scroll positions across every mutation; zero horizontal overflow.
 */
import type { InventoryState } from "./inventoryState";
import { formatStatsChips } from "./slotResolver";
import {
  EQUIP_SLOT_DEFS,
  getSlotLayer,
  type EquipLayer,
  type EquipSlotId,
  type InventoryItem,
  type InventoryTab,
} from "./types";

export interface InventoryUiState {
  portraitPane: "bag" | "gear";
  gearLayer: EquipLayer;
  sheetOpen: boolean;
  toastMessage: string;
  toastKind: "ok" | "err" | "info";
}

export interface InventoryDomActions {
  onSelectTab: (tab: InventoryTab) => void;
  onSelectPortraitPane: (pane: "bag" | "gear") => void;
  onSelectGearLayer: (layer: EquipLayer) => void;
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

  const stats = state.computeStats();
  const allItems = state.getAllBagItems();
  const visibleItems = state.getBagItems();
  const sel = state.getSelectedItem();

  const renderSlotGroup = (group: "gear" | "accessory" | "companion" | "costume", title: string): string => {
    const defs = EQUIP_SLOT_DEFS.filter((d) => d.group === group);
    return `<div class="inv-slot-group">
      <div class="inv-group-title">${title}</div>
      <div class="inv-slot-grid">
        ${defs
          .map((def) => {
            const eq = state.getEquipped(def.id);
            const isSel = sel.source === "equipped" && sel.slot === def.id;
            if (!eq) {
              return `<div class="inv-eq-card empty" data-eq-slot="${def.id}">
                <div class="inv-eq-ico empty">${def.emptyIcon}</div>
                <div class="inv-eq-meta">
                  <div class="inv-eq-slot-lbl">${def.label}</div>
                  <div class="inv-eq-item-name dim">Empty</div>
                </div>
              </div>`;
            }
            return `<div class="inv-eq-card filled${isSel ? " selected" : ""}${eq.isCashAvatar ? " avatar" : ""}" data-eq-slot="${def.id}" role="button" tabindex="0">
              <div class="inv-eq-ico">
                <img src="${eq.icon}" alt="${escapeHtml(eq.name)}" />
              </div>
              <div class="inv-eq-meta">
                <div class="inv-eq-slot-lbl">${def.label}${eq.isCashAvatar ? ` <em>CASH</em>` : ""}</div>
                <div class="inv-eq-item-name">${escapeHtml(eq.name)}</div>
              </div>
              <button type="button" class="inv-quick-unequip" data-unequip-slot="${def.id}" title="Unequip ${escapeHtml(eq.name)} to Bag" aria-label="Unequip ${escapeHtml(eq.name)}">✕</button>
            </div>`;
          })
          .join("")}
      </div>
    </div>`;
  };

  const tabsHtml = BAG_TABS.map((t) => {
    const count = t.id === "all" ? allItems.length : allItems.filter((it) => it.tab === t.id).length;
    const active = state.activeTab === t.id ? " active" : "";
    return `<button type="button" class="inv-tab-pill${active}" data-inv-tab="${t.id}">
      ${t.label}${count > 0 ? `<span class="inv-tab-cnt">${count}</span>` : ""}
    </button>`;
  }).join("");

  const bagGridHtml =
    visibleItems.length === 0
      ? `<div class="inv-empty-box">
          <div class="inv-empty-ico">🎒</div>
          <div class="inv-empty-title">No Items in This Tab</div>
          <div class="inv-empty-sub">Visit the Cash Shop (M) to buy Costumes, Weapons, Accessories, and Pets!</div>
          <button type="button" class="inv-btn-gold sm" data-action="open-shop">Open Cash Shop (M)</button>
        </div>`
      : `<div class="inv-grid">
          ${visibleItems
            .map((item) => {
              const isSel = sel.source === "bag" && sel.item?.id === item.id;
              const badge = item.equipSlot
                ? item.isCashAvatar
                  ? `<span class="inv-cell-tag avatar">${slotLabel(item.equipSlot)}</span>`
                  : `<span class="inv-cell-tag eq">${slotLabel(item.equipSlot)}</span>`
                : item.quickSlot
                  ? `<span class="inv-cell-tag qs">[${item.quickSlot}]</span>`
                  : "";
              return `<button
                type="button"
                class="inv-item-tile${isSel ? " selected" : ""}${item.equipSlot ? " equippable" : ""}"
                data-bag-id="${item.id}"
                title="${escapeHtml(item.name)}"
              >
                <div class="inv-tile-ico">
                  <img src="${item.icon}" alt="${escapeHtml(item.name)}" />
                  ${badge}
                  ${item.qty > 1 ? `<span class="inv-tile-qty">×${item.qty}</span>` : ""}
                </div>
                <span class="inv-tile-name">${escapeHtml(item.name)}</span>
              </button>`;
            })
            .join("")}
        </div>`;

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
      </div>
    `;
  }

  const toastHtml = ui.toastMessage
    ? `<div class="inv-toast ${ui.toastKind}">${escapeHtml(ui.toastMessage)}</div>`
    : "";

  mountEl.innerHTML = `<div class="inv-shell pane-${ui.portraitPane}${ui.sheetOpen ? " sheet-open" : ""}">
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
        <button type="button" class="inv-shop-shortcut" data-action="open-shop" title="Open Cash Shop (M)">🛒</button>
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
        <div class="inv-layer-switch" role="tablist" aria-label="Equipment or Costume slots">
          <button type="button" class="inv-layer-pill${ui.gearLayer === "equip" ? " active" : ""}" data-gear-layer="equip">
            ⚔ Equipment (${stats.equipLayerCount})
          </button>
          <button type="button" class="inv-layer-pill costume${ui.gearLayer === "costume" ? " active" : ""}" data-gear-layer="costume">
            ✨ Costume (${stats.costumeLayerCount})
          </button>
        </div>
        <div class="inv-gear-scroll">
          ${
            ui.gearLayer === "costume"
              ? renderSlotGroup("costume", "Avatar Costume Layer")
              : `${renderSlotGroup("gear", "Combat Armor & Weapon")}
                 ${renderSlotGroup("accessory", "Accessories")}
                 ${renderSlotGroup("companion", "Pet & Mount")}`
          }
        </div>
      </section>

      <section class="inv-bag-col" aria-label="Item Bag Grid">
        <div class="inv-tabs-bar">${tabsHtml}</div>
        <div class="inv-grid-scroll">${bagGridHtml}</div>
      </section>

      <div class="inv-sheet-backdrop" data-action="close-sheet"></div>
      <aside class="inv-inspector" aria-label="Selected Item Details">${inspectorHtml}</aside>
    </div>
  </div>`;

  // Restore exact scroll positions synchronously
  const gEl = mountEl.querySelector<HTMLElement>(".inv-gear-scroll");
  if (gEl) gEl.scrollTop = prevGearScroll;
  const bEl = mountEl.querySelector<HTMLElement>(".inv-grid-scroll");
  if (bEl) bEl.scrollTop = prevBagScroll;
  const iEl = mountEl.querySelector<HTMLElement>(".inv-insp-scroll");
  if (iEl) iEl.scrollTop = prevInspScroll;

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
    btn.onclick = () => actions.onSelectGearLayer((btn.dataset.gearLayer as EquipLayer) ?? "equip");
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-bag-id]").forEach((btn) => {
    btn.onclick = () => actions.onSelectBagItem(btn.dataset.bagId ?? "");
  });
  mountEl.querySelectorAll<HTMLElement>("[data-eq-slot]").forEach((card) => {
    card.onclick = (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      actions.onSelectEquippedSlot(card.dataset.eqSlot as EquipSlotId);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-equip-id]").forEach((btn) => {
    btn.onclick = () => actions.onEquipItem(btn.dataset.equipId ?? "");
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-unequip-slot]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onUnequipSlot(btn.dataset.unequipSlot as EquipSlotId);
    };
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

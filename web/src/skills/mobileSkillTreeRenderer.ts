/**
 * Dedicated Mobile-First Skill Tree DOM Renderer (`renderMobileSkillTreeDom`).
 *
 * Built from the ground up for touch screens (Mobile Landscape & Mobile Portrait):
 *   - Zero desktop fixed-pixel sprite tables, zero 17px micro-buttons, zero HTML5 drag-and-drop.
 *   - Preserves exact tree & inspector scroll positions across every SP/equip/select mutation.
 *   - Landscape (>= 620px): Split interactive tree + live touch inspector pane.
 *   - Portrait (< 620px): Full-width tree + frosted slide-up skill inspector bottom sheet.
 *   - 100% single source of truth via `SkillTreeState` + `mobileSkillTreeModel`.
 */
import { formatKogDescHtml } from "./kogCurves";
import {
  buildMobileTierModels,
  computeMobileSlotGroups,
  computeSkillActionModel,
  type MobileSlotCard,
  type MobileTreeFilter,
} from "./mobileSkillTreeModel";
import type { SkillTreeDomActions } from "./skillTreeRenderer";
import type { SkillTreeState } from "./skillTreeState";
import type { SkillTreeNode, SkillTreePath } from "./types";

export interface MobileSkillTreeUiState {
  filter: MobileTreeFilter;
  inspectorSheetOpen: boolean;
}

export interface MobileSkillTreeActions extends SkillTreeDomActions {
  onSetFilter: (filter: MobileTreeFilter) => void;
  onSetInspectorSheetOpen: (open: boolean) => void;
  onCloseModal: () => void;
}

function chromeUrl(state: SkillTreeState, key: string): string {
  const p = state.manifest.chrome[key]?.path;
  return p ? `${state.baseUrl}/${p}` : "";
}

function renderMobileSkillNode(
  state: SkillTreeState,
  path: SkillTreePath,
  node: SkillTreeNode
): string {
  const act = computeSkillActionModel(state, path, node.skill_id);
  if (!act) return "";
  const { skill, level, masterLevel, isMaster, sealed, lockedByChoice, equippedKey, playableSlot } = act;
  const isSelected = skill.id === state.selectedSkillId;

  return `<button
    type="button"
    class="mst-node${isSelected ? " selected" : ""}${level > 0 ? " learned" : ""}${skill.is_passive ? " passive" : ""}${lockedByChoice ? " choice-locked" : ""}${sealed ? " sealed" : ""}"
    data-skill-id="${skill.id}"
    aria-label="${skill.name} Level ${level} of ${masterLevel}"
  >
    <div class="mst-node-orb${skill.is_passive ? " passive" : ""}">
      <img class="mst-node-icon" src="${state.baseUrl}/${skill.icon}" alt="${skill.name}" />
      ${sealed ? `<span class="mst-node-lock" title="Sealed">🔒</span>` : ""}
      ${lockedByChoice ? `<span class="mst-node-x" title="Choice Locked">✕</span>` : ""}
      ${equippedKey ? `<span class="mst-eq-pill">${equippedKey}</span>` : ""}
      ${playableSlot > 0 ? `<span class="mst-live-pip" title="3D Live Skill"></span>` : ""}
      <span class="mst-lv-chip${isMaster ? " master" : ""}">${isMaster ? "MAX" : `${level}/${masterLevel}`}</span>
    </div>
    <span class="mst-node-name">${skill.name}</span>
  </button>`;
}

function renderSlotGroupRow(
  label: string,
  slots: MobileSlotCard[],
  selectedSkillId: number,
  canEquip: boolean
): string {
  return `<div class="mst-equip-bar-row">
    <span class="mst-equip-bar-lbl">${label}</span>
    <div class="mst-equip-slots">
      ${slots
        .map(
          (slot) => `<button
            type="button"
            class="mst-equip-orb${slot.isSelected ? " current" : ""}"
            data-equip-skill="${selectedSkillId}"
            data-equip-slot="${slot.hudSlotIdx}"
            ${canEquip ? "" : "disabled"}
            title="Equip to Slot ${slot.bar} [${slot.key}] (currently ${slot.name})"
          >
            <img src="${slot.iconUrl}" alt="${slot.name}" />
            <span class="mst-eq-key">${slot.key}</span>
          </button>`
        )
        .join("")}
    </div>
  </div>`;
}

export function renderMobileSkillTreeDom(
  mountEl: HTMLElement,
  state: SkillTreeState,
  uiState: MobileSkillTreeUiState,
  actions: MobileSkillTreeActions
): void {
  const path = state.getActivePath();
  if (!path) return;

  // Snapshot live scroll positions BEFORE touching DOM (zero scroll-jump invariant!)
  const prevTreeScroll = mountEl.querySelector<HTMLElement>(".mst-tree-scroll")?.scrollTop ?? 0;
  const prevInspScroll = mountEl.querySelector<HTMLElement>(".mst-insp-scroll")?.scrollTop ?? 0;

  const remSp = state.getRemainingSp();
  const spentSp = state.getSpentSp();
  const pending = state.hasPendingChanges();
  const selSkill = state.getSkill(state.selectedSkillId) ?? Object.values(state.manifest.skills)[0];
  const selAct = computeSkillActionModel(state, path, selSkill.id);
  const slotGroups = computeMobileSlotGroups(state);

  const pathTabsHtml = state.manifest.paths
    .map((p) => {
      const pKey = p.tiers[2]?.portrait ?? "portrait_swordman";
      const active = p.id === state.activePathId ? " active" : "";
      return `<button type="button" class="mst-path-pill${active}" data-path="${p.id}">
        <img src="${chromeUrl(state, pKey)}" alt="${p.title}" />
        <span>${p.title}</span>
      </button>`;
    })
    .join("");

  const tierModels = buildMobileTierModels(path, state, uiState.filter);

  const tierJumpHtml = path.tiers
    .map(
      (t, idx) =>
        `<button type="button" class="mst-tier-jump" data-jump-tier="${idx}">${t.name}</button>`
    )
    .join("");

  let treeContentHtml = "";
  if (state.viewMode === "commands") {
    treeContentHtml = `<div class="mst-commands-list">
      <div class="mst-cmd-title">Elsword Swordman Combat Commands (Desktop Keymap Parity)</div>
      <div class="mst-cmd-card"><span>Light Sword Slash Chain</span><b>Z · Z · Z · Z</b></div>
      <div class="mst-cmd-card"><span>Launcher Combo Finisher</span><b>Z · Z · Z · X</b></div>
      <div class="mst-cmd-card"><span>Heavy Broadsword Cleave</span><b>X · X · X</b></div>
      <div class="mst-cmd-card"><span>Heavy Cancel Slash</span><b>X · X · Z</b></div>
      <div class="mst-cmd-card"><span>Dash Slash Chain</span><b>Outer Stick / →→ + Z · Z</b></div>
      <div class="mst-cmd-card"><span>Dash Heavy Impact</span><b>Outer Stick / →→ + X</b></div>
      <div class="mst-cmd-card"><span>Air Slash / Slam</span><b>↑ Stick + Z / X</b></div>
      <div class="mst-cmd-card"><span>Swap Skill Bar A ↔ B</span><b>SPACE Orb</b></div>
      <div class="mst-cmd-card"><span>Awakening Aura (Hyper FX)</span><b>CTRL Orb</b></div>
    </div>`;
  } else if (tierModels.length === 0) {
    treeContentHtml = `<div class="mst-empty">No skills match this filter in ${path.title}. Tap <b>All</b> to view the full tree.</div>`;
  } else {
    treeContentHtml = tierModels
      .map((tm, tIdx) => {
        const rowsHtml = tm.rows
          .map((row) => {
            const leftHtml = row.pair
              ? `<div class="mst-pair-group" aria-label="Exclusive Choice Pair">
                  ${renderMobileSkillNode(state, path, row.pair[0])}
                  <span class="mst-pair-or">OR</span>
                  ${renderMobileSkillNode(state, path, row.pair[1])}
                </div>`
              : row.soloLeft
                ? `<div class="mst-solo-wrap">${renderMobileSkillNode(state, path, row.soloLeft)}</div>`
                : "";

            const rightHtml = row.soloRight
              ? `<div class="mst-solo-wrap">${renderMobileSkillNode(state, path, row.soloRight)}</div>`
              : "";

            return `<div class="mst-row" data-row="${row.row}">
              <span class="mst-row-lv">Lv.${row.reqLevel}</span>
              <div class="mst-row-nodes">${leftHtml}${rightHtml}</div>
            </div>`;
          })
          .join("");

        return `<section class="mst-tier-card" data-tier-idx="${tIdx}">
          <header class="mst-tier-head">
            <img class="mst-tier-portrait" src="${chromeUrl(state, tm.tier.portrait)}" alt="${tm.tier.name}" />
            <div class="mst-tier-meta">
              <div class="mst-tier-title">${tm.tier.name}</div>
              <div class="mst-tier-sub">${tm.tier.subtitle}</div>
            </div>
          </header>
          <div class="mst-tier-rows">${rowsHtml}</div>
        </section>`;
      })
      .join("");
  }

  let inspectorHtml = "";
  if (selAct) {
    const sk = selAct.skill;
    const curEff =
      selAct.level > 0 && sk.effective_desc[selAct.level - 1]
        ? sk.effective_desc[selAct.level - 1]
        : sk.effective_desc[0] ?? "";
    const nextEff =
      selAct.level > 0 && selAct.level < selAct.masterLevel && sk.effective_desc[selAct.level]
        ? sk.effective_desc[selAct.level]
        : "";
    const wosClass =
      sk.wos_type === "Destruction" ? "dest" : sk.wos_type === "Vitality" ? "vit" : "none";
    const pct = Math.min(100, Math.round((selAct.level / Math.max(1, selAct.masterLevel)) * 100));

    let stepperHtml = "";
    if (selAct.sealed) {
      stepperHtml = `<button type="button" class="mst-primary-btn unseal" data-unseal="${sk.id}">
        🔓 Unseal (Camilla's Secret Manual)
      </button>`;
    } else if (selAct.lockedByChoice) {
      stepperHtml = `<div class="mst-choice-banner">
        🔒 Exclusive with <b>${selAct.choicePartnerName ?? "paired skill"}</b> — refund it to unlock.
      </div>`;
    } else {
      stepperHtml = `<div class="mst-stepper">
        <button type="button" class="mst-step-btn minus" data-refund="${sk.id}" ${selAct.canRefund ? "" : "disabled"} aria-label="Refund 1 level">−</button>
        <div class="mst-step-meter">
          <div class="mst-step-label">Lv.<b>${selAct.level}</b> / ${selAct.masterLevel}</div>
          <div class="mst-step-bar"><div class="mst-step-fill" style="width:${pct}%"></div></div>
        </div>
        <button type="button" class="mst-step-btn plus" data-learn="${sk.id}" ${selAct.canLearn ? "" : "disabled"} aria-label="Learn or Level Up">
          ${selAct.isMaster ? "MAX" : `+ (${selAct.nextSpCost} SP)`}
        </button>
      </div>`;
    }

    const equipPickerHtml = !sk.is_passive
      ? `<div class="mst-equip-section">
          <div class="mst-equip-title">
            Tap Slot to Equip
            ${selAct.equippedKey ? `<span class="mst-cur-slot">Equipped [${selAct.equippedKey}]</span>` : ""}
          </div>
          ${renderSlotGroupRow("BAR A", slotGroups.barA, sk.id, selAct.canEquip)}
          ${renderSlotGroupRow("BAR B", slotGroups.barB, sk.id, selAct.canEquip)}
        </div>`
      : `<div class="mst-passive-note">Passive skill — automatically active once learned.</div>`;

    inspectorHtml = `
      <div class="mst-sheet-grab" aria-hidden="true"><span></span></div>
      <div class="mst-insp-head">
        <div class="mst-insp-icon-wrap">
          <img src="${state.baseUrl}/${sk.icon}" alt="${sk.name}" />
          ${selAct.sealed ? `<span class="mst-node-lock">🔒</span>` : ""}
        </div>
        <div class="mst-insp-title-col">
          <div class="mst-insp-name">${sk.name}</div>
          <div class="mst-insp-badges">
            <span class="mst-badge type">${sk.type_label}</span>
            ${sk.wos_type !== "None" ? `<span class="mst-badge wos ${wosClass}">${sk.wos_type}</span>` : ""}
            ${sk.playable_slot > 0 ? `<span class="mst-badge live">3D LIVE</span>` : ""}
          </div>
        </div>
        <button type="button" class="mst-sheet-close" data-action="close-sheet" aria-label="Close skill details">✕</button>
      </div>

      <div class="mst-insp-scroll">
        <div class="mst-stat-chips">
          <div class="mst-stat-chip"><span>MP</span><b>${sk.mp_cost > 0 ? Math.round(sk.mp_cost) : "Passive"}</b></div>
          <div class="mst-stat-chip"><span>CD</span><b>${sk.cooldown > 0 ? `${sk.cooldown}s` : "—"}</b></div>
          <div class="mst-stat-chip"><span>Req</span><b>Lv.${sk.req_level}</b></div>
        </div>

        <div class="mst-action-stack">
          ${stepperHtml}
          ${
            sk.playable_slot > 0
              ? `<button type="button" class="mst-cast-btn" data-cast-live="${sk.playable_slot}">⚡ Cast 3D Skill Now</button>`
              : ""
          }
        </div>

        ${equipPickerHtml}

        ${
          sk.preview
            ? `<div class="mst-preview-card">
                <img src="${state.baseUrl}/${sk.preview}" alt="${sk.name} Preview" />
                <span class="mst-preview-tag">In-Game Preview</span>
              </div>`
            : ""
        }

        <div class="mst-desc-text">${formatKogDescHtml(sk.main_desc)}</div>
        ${
          curEff
            ? `<div class="mst-eff-box">
                <div class="mst-eff-head">${selAct.level > 0 ? `Current — Lv.${selAct.level}` : "Level 1 Preview"}</div>
                <div class="mst-eff-body">${formatKogDescHtml(curEff)}</div>
              </div>`
            : ""
        }
        ${
          nextEff
            ? `<div class="mst-eff-box next">
                <div class="mst-eff-head">Next — Lv.${selAct.level + 1}</div>
                <div class="mst-eff-body">${formatKogDescHtml(nextEff)}</div>
              </div>`
            : ""
        }
      </div>
    `;
  }

  const miniDockHtml = [...slotGroups.barA, ...slotGroups.barB]
    .map(
      (slot) => `<button
        type="button"
        class="mst-dock-orb${slot.isSelected ? " active" : ""}${slot.bar === "B" ? " bar-b" : ""}"
        data-dock-skill="${slot.skillId}"
        title="Slot ${slot.bar} [${slot.key}] — ${slot.name}"
      >
        <img src="${slot.iconUrl}" alt="${slot.name}" />
        <span class="mst-dock-key">${slot.key}</span>
      </button>`
    )
    .join("");

  mountEl.innerHTML = `<div class="mst-shell${uiState.inspectorSheetOpen ? " sheet-open" : ""}">
    <header class="mst-header">
      <div class="mst-path-scroll">${pathTabsHtml}</div>
      <div class="mst-head-right">
        <div class="mst-sp-pill${pending ? " unsaved" : ""}" title="Remaining SP (Spent: ${spentSp})">
          <span class="mst-sp-lbl">SP</span>
          <b id="kst-remain-sp">${remSp}</b>
          ${pending ? `<span class="mst-unsaved-dot" title="Unsaved SP changes"></span>` : ""}
        </div>
        <button type="button" class="mst-mode-pill" data-action="toggle-cmd">
          ${state.viewMode === "commands" ? "Tree" : "Cmds"}
        </button>
        <button type="button" class="mst-close-btn" data-action="close" aria-label="Close Skill Tree">✕</button>
      </div>
    </header>

    <div class="mst-body">
      <div class="mst-tree-col">
        ${
          state.viewMode === "tree"
            ? `<div class="mst-subbar">
                <div class="mst-tier-jumps">${tierJumpHtml}</div>
                <div class="mst-filters">
                  <button type="button" class="mst-filter-pill${uiState.filter === "all" ? " active" : ""}" data-filter="all">All</button>
                  <button type="button" class="mst-filter-pill${uiState.filter === "live" ? " active" : ""}" data-filter="live">3D</button>
                  <button type="button" class="mst-filter-pill${uiState.filter === "equipped" ? " active" : ""}" data-filter="equipped">Eq</button>
                </div>
              </div>`
            : ""
        }
        <div class="mst-tree-scroll">${treeContentHtml}</div>
        <footer class="mst-bottom-bar">
          <div class="mst-dock-strip" aria-label="Equipped Skill Slots A and B">${miniDockHtml}</div>
          <div class="mst-sp-actions">
            <button type="button" class="mst-act-btn apply${pending ? " ready" : ""}" data-action="apply" ${pending ? "" : "disabled"}>Apply</button>
            <button type="button" class="mst-act-btn cancel" data-action="cancel" ${pending ? "" : "disabled"}>Undo</button>
            <button type="button" class="mst-act-btn reset" data-action="reset">Reset</button>
          </div>
        </footer>
      </div>

      <div class="mst-sheet-backdrop" data-action="close-sheet"></div>
      <aside class="mst-inspector" aria-label="Selected Skill Details">${inspectorHtml}</aside>
    </div>
  </div>`;

  // Restore exact scroll positions synchronously (zero scroll-jump on tap/upgrade/equip!)
  const newTreeScroll = mountEl.querySelector<HTMLElement>(".mst-tree-scroll");
  if (newTreeScroll) newTreeScroll.scrollTop = prevTreeScroll;
  const newInspScroll = mountEl.querySelector<HTMLElement>(".mst-insp-scroll");
  if (newInspScroll) newInspScroll.scrollTop = prevInspScroll;

  // Bind declarative event handlers
  mountEl.querySelectorAll<HTMLButtonElement>(".mst-path-pill").forEach((btn) => {
    btn.onclick = () => {
      if (newTreeScroll) newTreeScroll.scrollTop = 0;
      actions.onSelectPath(btn.dataset.path ?? "lord_knight");
    };
  });

  mountEl.querySelectorAll<HTMLButtonElement>(".mst-filter-pill").forEach((btn) => {
    btn.onclick = () => {
      const f = (btn.dataset.filter as MobileTreeFilter) ?? "all";
      actions.onSetFilter(f);
    };
  });

  mountEl.querySelectorAll<HTMLButtonElement>(".mst-tier-jump").forEach((btn) => {
    btn.onclick = () => {
      const idx = btn.dataset.jumpTier;
      const target = mountEl.querySelector<HTMLElement>(`.mst-tier-card[data-tier-idx="${idx}"]`);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
  });

  mountEl.querySelectorAll<HTMLButtonElement>(".mst-node").forEach((btn) => {
    btn.onclick = () => {
      const sid = Number(btn.dataset.skillId);
      actions.onSelectSkill(sid);
    };
  });

  mountEl.querySelectorAll<HTMLButtonElement>("[data-dock-skill]").forEach((btn) => {
    btn.onclick = () => {
      const sid = Number(btn.dataset.dockSkill);
      if (sid) actions.onSelectSkill(sid);
    };
  });

  mountEl.querySelectorAll<HTMLButtonElement>("[data-learn]").forEach((btn) => {
    btn.onclick = () => actions.onLearn(Number(btn.dataset.learn));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-refund]").forEach((btn) => {
    btn.onclick = () => actions.onRefund(Number(btn.dataset.refund));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-unseal]").forEach((btn) => {
    btn.onclick = () => actions.onUnseal(Number(btn.dataset.unseal));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cast-live]").forEach((btn) => {
    btn.onclick = () => actions.onCastLive(Number(btn.dataset.castLive));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-equip-slot]").forEach((btn) => {
    btn.onclick = () =>
      actions.onEquipSlot(Number(btn.dataset.equipSkill), Number(btn.dataset.equipSlot));
  });

  mountEl.querySelectorAll<HTMLElement>('[data-action="close-sheet"]').forEach((el) => {
    el.onclick = () => actions.onSetInspectorSheetOpen(false);
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="close"]')?.addEventListener("click", actions.onCloseModal);
  mountEl.querySelector<HTMLButtonElement>('[data-action="apply"]')?.addEventListener("click", actions.onApply);
  mountEl.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.addEventListener("click", actions.onCancel);
  mountEl.querySelector<HTMLButtonElement>('[data-action="reset"]')?.addEventListener("click", actions.onReset);
  mountEl
    .querySelector<HTMLButtonElement>('[data-action="toggle-cmd"]')
    ?.addEventListener("click", actions.onToggleViewMode);
}

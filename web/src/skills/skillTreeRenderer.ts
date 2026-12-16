/**
 * Focused KOG Season-2 Skill Tree DOM Renderer (`DLG_UI_Skill_Tree_New` + `DLG_UI_Skill_Desc`).
 *
 * Pure view layer: renders HTML from `SkillTreeState` and wires declarative user actions
 * back into the controller callbacks.
 */
import { formatKogDescHtml } from "./kogCurves";
import { HUD_SLOT_KEYS, type SkillTreeState } from "./skillTreeState";
import type { SkillTreeNode, SkillTreePath } from "./types";

export interface SkillTreeDomActions {
  onSelectPath: (pathId: string) => void;
  onSelectSkill: (skillId: number) => void;
  onLearn: (skillId: number) => void;
  onRefund: (skillId: number) => void;
  onUnseal: (skillId: number) => void;
  onCastLive: (playableSlot: number) => void;
  onEquipSlot: (skillId: number, hudSlotIdx: number) => void;
  onApply: () => void;
  onCancel: () => void;
  onReset: () => void;
  onToggleViewMode: () => void;
}

function chromeUrl(state: SkillTreeState, key: string): string {
  const p = state.manifest.chrome[key]?.path;
  return p ? `${state.baseUrl}/${p}` : "";
}

function renderSkillCell(state: SkillTreeState, path: SkillTreePath, node: SkillTreeNode): string {
  const sk = state.getSkill(node.skill_id);
  if (!sk) return "";
  const lv = state.getLevel(sk.id);
  const sealed = state.isSealed(sk);
  const lockedByPair = state.isLockedByChoicePair(path, node);
  const canLearn = state.canLearnOrUpgrade(path, node, sk);
  const canRefund = state.canRefund(path, node);
  const isSelected = sk.id === state.selectedSkillId;
  const isMaster = lv >= node.master_level;
  const equippedIdx = state.equippedIds.indexOf(sk.id);

  const plusSprite = canLearn ? chromeUrl(state, "plus_normal") : chromeUrl(state, "plus_gray");
  const retSprite = canRefund ? chromeUrl(state, "bt_return_normal") : chromeUrl(state, "bt_return_inable");

  return `<div class="kst-cell${isSelected ? " selected" : ""}${lv > 0 ? " learned" : ""}${sk.is_passive ? " passive" : ""}${lockedByPair ? " choice-locked" : ""}"
    data-skill-id="${sk.id}"
    draggable="${!sk.is_passive ? "true" : "false"}"
    title="${sk.name} (Lv.${lv}/${node.master_level})">
    <div class="kst-icon-box${sk.is_passive ? " passive" : ""}">
      ${sk.is_passive ? `<img class="kst-passive-bg" src="${chromeUrl(state, "skill_bg_passive")}" alt="" />` : ""}
      <img class="kst-icon-img" src="${state.baseUrl}/${sk.icon}" alt="${sk.name}" />
      ${sealed ? `<img class="kst-cell-lock" src="${chromeUrl(state, "lock")}" alt="Sealed" />` : ""}
      ${lockedByPair ? `<img class="kst-nochoice" src="${chromeUrl(state, "bg_skillback_nochoice")}" alt="Locked" />` : ""}
      ${equippedIdx !== -1 ? `<span class="kst-eq-tag">${HUD_SLOT_KEYS[equippedIdx]}</span>` : ""}
      ${sk.playable_slot > 0 ? `<span class="kst-live-dot" title="Full 3D Combat Skill"></span>` : ""}
      <div class="kst-lv-pill" style="background-image:url('${chromeUrl(state, "bg_skillsp_text_box")}')">${lv}/${node.master_level}</div>
    </div>
    <div class="kst-cell-controls">
      ${
        isMaster
          ? `<img class="kst-master-badge" src="${chromeUrl(state, "bt_skillmaster")}" alt="MASTER" />`
          : `<button class="kst-mini-btn plus" data-learn="${sk.id}" ${canLearn ? "" : "disabled"} title="Learn / Level Up"><img src="${plusSprite}" alt="+" /></button>`
      }
      <button class="kst-mini-btn minus" data-refund="${sk.id}" ${canRefund ? "" : "disabled"} title="Refund 1 Level"><img src="${retSprite}" alt="-" /></button>
    </div>
  </div>`;
}

export function renderSkillTreeDom(
  mountEl: HTMLElement,
  state: SkillTreeState,
  actions: SkillTreeDomActions
): void {
  const path = state.getActivePath();
  if (!path) return;

  const prevTreeScroll = mountEl.querySelector<HTMLElement>(".kst-tree-scroll")?.scrollTop ?? 0;
  const prevDescScroll = mountEl.querySelector<HTMLElement>(".kst-desc-pane")?.scrollTop ?? 0;

  const remSp = state.getRemainingSp();
  const spentSp = state.getSpentSp();
  const pending = state.hasPendingChanges();
  const selSkill = state.getSkill(state.selectedSkillId) ?? Object.values(state.manifest.skills)[0];
  const selNode = path.nodes.find((n) => n.skill_id === selSkill.id) ?? null;

  const tabsHtml = state.manifest.paths
    .map((p) => {
      const pKey = p.tiers[2]?.portrait ?? "portrait_swordman";
      const active = p.id === state.activePathId ? " active" : "";
      return `<button class="kst-path-tab${active}" data-path="${p.id}">
        <img src="${chromeUrl(state, pKey)}" alt="${p.title}" />
        <span>${p.title}</span>
      </button>`;
    })
    .join("");

  let leftBodyHtml = "";
  if (state.viewMode === "commands") {
    leftBodyHtml = `<div class="kst-commands-view">
      <div class="kst-cmd-head">Elsword Swordman Basic &amp; Dash Commands</div>
      <div class="el-combo-row"><span>Light Sword Slash Chain</span><b>Z · Z · Z · Z</b></div>
      <div class="el-combo-row"><span>Launcher Combo Finisher</span><b>Z · Z · Z · X</b></div>
      <div class="el-combo-row"><span>Heavy Broadsword Cleave</span><b>X · X · X</b></div>
      <div class="el-combo-row"><span>Heavy Cancel Slash</span><b>X · X · Z</b></div>
      <div class="el-combo-row"><span>Dash Slash Chain</span><b>→→ + Z · Z</b></div>
      <div class="el-combo-row"><span>Dash Heavy Impact</span><b>→→ + X</b></div>
      <div class="el-combo-row"><span>Air Slash / Slam</span><b>↑ + Z / ↑ + X</b></div>
      <div class="el-combo-row"><span>Swap Skill Bar A ↔ B</span><b>Space</b></div>
      <div class="el-combo-row"><span>Awakening Aura (Hyper FX)</span><b>Left Ctrl</b></div>
    </div>`;
  } else {
    leftBodyHtml = path.tiers
      .map((tier, tIdx) => {
        const [rStart, rEnd] = tier.rows;
        const rowsHtml: string[] = [];
        for (let r = rStart; r <= rEnd; r++) {
          const c0 = path.nodes.find((n) => n.row === r && n.col === 0);
          const c1 = path.nodes.find((n) => n.row === r && n.col === 1);
          const c2 = path.nodes.find((n) => n.row === r && n.col === 2);
          if (!c0 && !c1 && !c2) continue;

          const isPair = Boolean(c0 && c1);
          const leftSlotHtml = isPair
            ? `<div class="kst-pair-box" style="background-image:url('${chromeUrl(state, "bg_skillback_box1")}')">
                ${renderSkillCell(state, path, c0!)}
                <img class="kst-pair-divider" src="${chromeUrl(state, "bg_box1_line")}" alt="" />
                ${renderSkillCell(state, path, c1!)}
              </div>`
            : c0
              ? `<div class="kst-single-box" style="background-image:url('${chromeUrl(state, "bg_skillback_box2")}')">
                  ${renderSkillCell(state, path, c0)}
                </div>`
              : `<div class="kst-single-spacer"></div>`;

          const rightSlotHtml = c2
            ? `<div class="kst-single-box" style="background-image:url('${chromeUrl(state, "bg_skillback_box2")}')">
                ${renderSkillCell(state, path, c2)}
              </div>`
            : `<div class="kst-single-spacer"></div>`;

          const rowReqLv = Math.max(
            c0 ? (state.getSkill(c0.skill_id)?.req_level ?? 0) : 0,
            c2 ? (state.getSkill(c2.skill_id)?.req_level ?? 0) : 0
          );
          rowsHtml.push(`<div class="kst-row" data-row="${r}">
            <div class="kst-row-lv">Lv.${rowReqLv}</div>
            <div class="kst-row-slots">${leftSlotHtml}${rightSlotHtml}</div>
          </div>`);
        }

        const divider =
          tIdx > 0
            ? `<div class="kst-tier-divider" style="background-image:url('${chromeUrl(state, "bg_horizon_line")}')"></div>`
            : "";

        return `${divider}
          <div class="kst-tier-section">
            <div class="kst-portrait-rail">
              <div class="kst-portrait-frame" style="background-image:url('${chromeUrl(state, "bg_portrait_elsword")}')">
                <img class="kst-portrait-img" src="${chromeUrl(state, tier.portrait)}" alt="${tier.name}" />
              </div>
              <div class="kst-tier-name">${tier.name}</div>
              <div class="kst-tier-sub">${tier.subtitle}</div>
              <div class="kst-rail-bar"></div>
            </div>
            <div class="kst-tier-rows">${rowsHtml.join("")}</div>
          </div>`;
      })
      .join("");
  }

  const selLv = state.getLevel(selSkill.id);
  const selMax = selNode?.master_level ?? 20;
  const selSealed = state.isSealed(selSkill);
  const selLockedByPair = selNode ? state.isLockedByChoicePair(path, selNode) : false;
  const selCanLearn = selNode ? state.canLearnOrUpgrade(path, selNode, selSkill) : false;
  const selCanRefund = selNode ? state.canRefund(path, selNode) : false;
  const curEff =
    selLv > 0 && selSkill.effective_desc[selLv - 1]
      ? selSkill.effective_desc[selLv - 1]
      : selSkill.effective_desc[0] ?? "";
  const nextEff =
    selLv > 0 && selLv < selMax && selSkill.effective_desc[selLv] ? selSkill.effective_desc[selLv] : "";
  const wosClass =
    selSkill.wos_type === "Destruction" ? "dest" : selSkill.wos_type === "Vitality" ? "vit" : "none";

  const equipSlotButtons = !selSkill.is_passive
    ? `<div class="kst-equip-row">
        <span class="kst-equip-lbl">Equip to Slot:</span>
        ${HUD_SLOT_KEYS.map((k, idx) => {
          const isHere = state.equippedIds[idx] === selSkill.id;
          return `<button class="kst-eq-btn${isHere ? " current" : ""}" data-equip-skill="${selSkill.id}" data-equip-slot="${idx}">${k}</button>`;
        }).join("")}
      </div>`
    : "";

  const detailHtml = `
    <div class="kst-desc-head">
      <div class="kst-desc-icon-wrap">
        <img src="${state.baseUrl}/${selSkill.icon}" alt="${selSkill.name}" />
        ${selSealed ? `<img class="kst-lock-badge" src="${chromeUrl(state, "lock")}" alt="Sealed" />` : ""}
      </div>
      <div class="kst-desc-title-col">
        <div class="kst-desc-name">${selSkill.name}</div>
        <div class="kst-desc-badges">
          <span class="kst-badge type">${selSkill.type_label}</span>
          ${selSkill.wos_type !== "None" ? `<span class="kst-badge wos ${wosClass}">${selSkill.wos_type}</span>` : ""}
          ${selSkill.playable_slot > 0 ? `<span class="kst-badge live3d">3D LIVE</span>` : ""}
        </div>
        <div class="kst-desc-lv-line">
          Level <b>${selLv} / ${selMax}</b> · Req Lv.<b>${selSkill.req_level}</b> · SP Cost <b>${selLv === 0 ? selSkill.learn_sp : selSkill.upgrade_sp}</b>
        </div>
      </div>
    </div>
    ${
      selSkill.preview
        ? `<div class="kst-preview-box">
            <img src="${state.baseUrl}/${selSkill.preview}" alt="${selSkill.name} Preview" />
            <span class="kst-preview-cap">In-Game Preview</span>
          </div>`
        : ""
    }
    <div class="kst-stats-strip">
      <div><span>MP Cost</span><b>${selSkill.mp_cost > 0 ? `${Math.round(selSkill.mp_cost)} MP` : "Passive"}</b></div>
      <div><span>Cooldown</span><b>${selSkill.cooldown > 0 ? `${selSkill.cooldown}s` : "—"}</b></div>
      <div><span>Status</span><b>${selSealed ? "Sealed" : selLockedByPair ? "Choice Locked" : selLv >= selMax ? "MASTER" : selLv > 0 ? "Learned" : "Unlearned"}</b></div>
    </div>
    <div class="kst-desc-body">${formatKogDescHtml(selSkill.main_desc)}</div>
    ${
      curEff
        ? `<div class="kst-eff-card">
            <div class="kst-eff-title">${selLv > 0 ? `[Current Level — Lv.${selLv}]` : "[Level 1 Preview]"}</div>
            <div class="kst-eff-text">${formatKogDescHtml(curEff)}</div>
          </div>`
        : ""
    }
    ${
      nextEff
        ? `<div class="kst-eff-card next">
            <div class="kst-eff-title">[Next Level — Lv.${selLv + 1}]</div>
            <div class="kst-eff-text">${formatKogDescHtml(nextEff)}</div>
          </div>`
        : ""
    }
    <div class="kst-desc-actions">
      ${
        selSealed
          ? `<button class="el-btn" data-unseal="${selSkill.id}">Unseal (Camilla's Manual)</button>`
          : `<button class="el-btn" data-learn="${selSkill.id}" ${selCanLearn ? "" : "disabled"}>${selLv === 0 ? `Learn (-${selSkill.learn_sp} SP)` : `Level Up (-${selSkill.upgrade_sp} SP)`}</button>
             <button class="el-btn sec" data-refund="${selSkill.id}" ${selCanRefund ? "" : "disabled"}>Refund (-1 Lv)</button>`
      }
      ${
        selSkill.playable_slot > 0
          ? `<button class="el-btn cast-now" data-cast-live="${selSkill.playable_slot}">Cast 3D Skill</button>`
          : ""
      }
    </div>
    ${equipSlotButtons}
  `;

  const dockSlotsHtml = state.equippedIds
    .map((sid, idx) => {
      const sk = state.getSkill(sid);
      const barTag = idx < 4 ? "A" : "B";
      return `<div class="kst-dock-slot" data-drop-slot="${idx}" title="Slot ${barTag} [${HUD_SLOT_KEYS[idx]}] — ${sk?.name ?? "Empty"} (Drop skill here or click to inspect)">
        <span class="kst-dock-key">${HUD_SLOT_KEYS[idx]}</span>
        ${sk?.icon ? `<img src="${state.baseUrl}/${sk.icon}" alt="${sk.name}" />` : ""}
        <span class="kst-dock-mp">${sk && sk.mp_cost > 0 ? Math.round(sk.mp_cost) : ""}</span>
      </div>`;
    })
    .join("");

  mountEl.innerHTML = `
    <div class="kst-topbar">
      <div class="kst-path-tabs">${tabsHtml}</div>
      <div class="kst-sp-cluster">
        <img class="kst-sp-title" src="${chromeUrl(state, "stitle_remainsp")}" alt="Remain SP" />
        <div class="kst-sp-box" style="background-image:url('${chromeUrl(state, "bg_spbox")}')">
          <span id="kst-remain-sp">${remSp}</span>
        </div>
        <span class="kst-sp-spent">Spent: <b>${spentSp}</b>${pending ? " <em>(Unsaved)</em>" : ""}</span>
      </div>
    </div>
    <div class="kst-split">
      <div class="kst-tree-pane">
        <div class="kst-tree-scroll">${leftBodyHtml}</div>
        <div class="kst-tree-footer">
          <div class="kst-footer-btns">
            <button class="kst-img-btn" data-action="apply" ${pending ? "" : "disabled"} title="Apply SP changes">
              <img src="${chromeUrl(state, pending ? "bt_decide_normal" : "bt_decide_inactive")}" alt="Apply" />
            </button>
            <button class="kst-img-btn" data-action="cancel" ${pending ? "" : "disabled"} title="Cancel pending SP changes">
              <img src="${chromeUrl(state, pending ? "bt_cancel_normal" : "bt_cancel_inactive")}" alt="Cancel" />
            </button>
            <button class="kst-img-btn" data-action="reset" title="Reset all SP in current class path">
              <img src="${chromeUrl(state, "bt_reset_normal")}" alt="Reset SP" />
            </button>
            <button class="kst-cmd-toggle" data-action="toggle-cmd">
              ${state.viewMode === "commands" ? "← Skill Tree" : "Commands"}
            </button>
          </div>
          <div class="kst-dock-wrap">
            <span class="kst-dock-lbl">SLOT A / B (Drag or Click Skill to Equip)</span>
            <div class="kst-dock-row">${dockSlotsHtml}</div>
          </div>
        </div>
      </div>
      <div class="kst-desc-pane">${detailHtml}</div>
    </div>
  `;

  const nextTreeScroll = mountEl.querySelector<HTMLElement>(".kst-tree-scroll");
  if (nextTreeScroll) nextTreeScroll.scrollTop = prevTreeScroll;
  const nextDescScroll = mountEl.querySelector<HTMLElement>(".kst-desc-pane");
  if (nextDescScroll) nextDescScroll.scrollTop = prevDescScroll;

  let draggingSkillId: number | null = null;
  mountEl.querySelectorAll<HTMLButtonElement>(".kst-path-tab").forEach((btn) => {
    btn.onclick = () => actions.onSelectPath(btn.dataset.path ?? "lord_knight");
  });
  mountEl.querySelectorAll<HTMLElement>(".kst-cell").forEach((cell) => {
    const sid = Number(cell.dataset.skillId);
    cell.onclick = (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      actions.onSelectSkill(sid);
    };
    cell.ondragstart = () => {
      draggingSkillId = sid;
    };
    cell.ondragend = () => {
      draggingSkillId = null;
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-learn]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onLearn(Number(btn.dataset.learn));
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-refund]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onRefund(Number(btn.dataset.refund));
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-unseal]").forEach((btn) => {
    btn.onclick = () => actions.onUnseal(Number(btn.dataset.unseal));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-cast-live]").forEach((btn) => {
    btn.onclick = () => actions.onCastLive(Number(btn.dataset.castLive));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-equip-slot]").forEach((btn) => {
    btn.onclick = () => actions.onEquipSlot(Number(btn.dataset.equipSkill), Number(btn.dataset.equipSlot));
  });
  mountEl.querySelectorAll<HTMLElement>("[data-drop-slot]").forEach((slotEl) => {
    const slotIdx = Number(slotEl.dataset.dropSlot);
    slotEl.ondragover = (e) => {
      e.preventDefault();
      slotEl.classList.add("drop-hover");
    };
    slotEl.ondragleave = () => slotEl.classList.remove("drop-hover");
    slotEl.ondrop = (e) => {
      e.preventDefault();
      slotEl.classList.remove("drop-hover");
      if (draggingSkillId != null) {
        actions.onEquipSlot(draggingSkillId, slotIdx);
      }
    };
    slotEl.onclick = () => {
      const sid = state.equippedIds[slotIdx];
      if (sid) actions.onSelectSkill(sid);
    };
  });
  mountEl.querySelector<HTMLButtonElement>('[data-action="apply"]')?.addEventListener("click", actions.onApply);
  mountEl.querySelector<HTMLButtonElement>('[data-action="cancel"]')?.addEventListener("click", actions.onCancel);
  mountEl.querySelector<HTMLButtonElement>('[data-action="reset"]')?.addEventListener("click", actions.onReset);
  mountEl.querySelector<HTMLButtonElement>('[data-action="toggle-cmd"]')?.addEventListener("click", actions.onToggleViewMode);
}

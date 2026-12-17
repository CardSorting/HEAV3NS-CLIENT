/**
 * Unified, Device-Consistent "Show, Don't Tell" PvP Skill Deck Renderer (`unifiedSkillDeckRenderer.ts`).
 *
 * Replaces BOTH the legacy KOG desktop sprite table AND the separate mobile skill tree with
 * ONE clean, responsive, SP-free PvP Loadout & Mastery Deck that looks and works identically
 * across desktop and mobile:
 *   - Strictly displays ONLY skills belonging to the player's currently active 2nd-job class.
 *   - Zero Skill Points, zero level counters, zero padlocks, zero walls of prose.
 *   - Visualizes every skill's 2.5D spatial hitbox, MP bar cost, tactical role, and honest trade-off
 *     so players internalize their 8-slot PvP loadout choices at a glance.
 */
import { HUD_SLOT_KEYS, type SkillDeckFilter, type SkillTreeState } from "./skillTreeState.ts";
import type { SkillHitboxShape, SkillPvpRole, SkillTierBucket, SkillTreeSkill } from "./types.ts";

export interface UnifiedSkillDeckActions {
  onSelectSkill: (skillId: number) => void;
  onSetFilter: (filter: SkillDeckFilter) => void;
  onEquipSlot: (skillId: number, hudSlotIdx: number) => void;
  onResetDefault: () => void;
}

const ROLE_COLORS: Record<SkillPvpRole, string> = {
  CATCH: "#38bdf8",
  PRESSURE: "#f97316",
  ZONE: "#a855f7",
  SUMMON: "#c084fc",
  ARMOR: "#4ade80",
  MOBILITY: "#22d3ee",
  BURST: "#ef4444",
};

const TIER_META: Record<SkillTierBucket, { label: string; sub: string }> = {
  quick: { label: "FAST & CATCH", sub: "0 – 100 MP" },
  core: { label: "PRESSURE & CONTROL", sub: "101 – 200 MP" },
  finisher: { label: "HEAVY FINISHERS", sub: "250 – 300 MP" },
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMpDots(mpBars: 0 | 1 | 2 | 3, accent: string): string {
  return `<span class="usd-mp-dots" aria-hidden="true">${[1, 2, 3]
    .map(
      (i) =>
        `<i class="usd-mp-cell${i <= mpBars ? " lit" : ""}"${
          i <= mpBars ? ` style="background:${accent};"` : ""
        }></i>`
    )
    .join("")}</span>`;
}

/**
 * Show, Don't Tell SVG 2.5D Arena Hitbox Visualizer:
 * Draws the player (`YOU`), opponent (`FOE`), and the exact geometric threat zone of the selected skill.
 */
export function renderSkillHitboxSvg(skill: SkillTreeSkill, classAccent: string): string {
  const accent = ROLE_COLORS[skill.role] ?? classAccent;
  const shape: SkillHitboxShape = skill.hitbox_shape;
  const zone = skill.range_zone;

  // Position opponent marker cleanly at the skill's effective engagement distance
  const foeX = zone === "close" ? 128 : zone === "mid" ? 196 : zone === "long" ? 268 : 235;
  const zoneLabel =
    zone === "self"
      ? "SELF BUFF"
      : zone === "close"
        ? "CLOSE RANGE"
        : zone === "mid"
          ? "MID SCREEN"
          : "LONG LANE";

  let effectSvg = "";
  if (shape === "melee") {
    effectSvg = `
      <path d="M58,18 C108,16 126,38 116,66 L70,66 C76,48 72,30 58,18 Z" fill="${accent}" fill-opacity="0.34" stroke="${accent}" stroke-width="2" />
      <path d="M68,22 C102,24 114,42 108,60" fill="none" stroke="#fef08a" stroke-width="2.5" stroke-linecap="round" />
    `;
  } else if (shape === "dash") {
    effectSvg = `
      <rect x="52" y="34" width="${Math.max(85, foeX - 66)}" height="22" rx="11" fill="${accent}" fill-opacity="0.28" stroke="${accent}" stroke-width="1.5" stroke-dasharray="5 3" />
      <path d="M72,38 L86,45 L72,52 M100,38 L114,45 L100,52 M128,38 L142,45 L128,52" fill="none" stroke="#fef08a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
    `;
  } else if (shape === "beam") {
    const beamW = zone === "long" ? 222 : 148;
    effectSvg = `
      <rect x="54" y="31" width="${beamW}" height="28" rx="8" fill="${accent}" fill-opacity="0.32" stroke="${accent}" stroke-width="2" />
      <line x1="60" y1="45" x2="${54 + beamW - 8}" y2="45" stroke="#fef08a" stroke-width="3.5" stroke-linecap="round" />
    `;
  } else if (shape === "projectile") {
    effectSvg = `
      <line x1="58" y1="45" x2="${foeX - 24}" y2="45" stroke="${accent}" stroke-width="2.5" stroke-dasharray="6 4" />
      <circle cx="${foeX - 18}" cy="45" r="13" fill="${accent}" fill-opacity="0.4" stroke="${accent}" stroke-width="2" />
      <circle cx="${foeX - 18}" cy="45" r="5" fill="#fef08a" />
    `;
  } else if (shape === "summon") {
    effectSvg = `
      <g transform="translate(116, 40)">
        <polygon points="0,-16 14,-6 10,14 -10,14 -14,-6" fill="${accent}" fill-opacity="0.42" stroke="#fef08a" stroke-width="2" />
        <circle cx="0" cy="-2" r="4" fill="#fef08a" />
      </g>
      <path d="M134,40 L${foeX - 16},40" stroke="${accent}" stroke-width="2.5" stroke-dasharray="4 3" />
      <circle cx="${foeX - 14}" cy="40" r="8" fill="${accent}" fill-opacity="0.36" />
    `;
  } else if (shape === "self") {
    effectSvg = `
      <circle cx="42" cy="46" r="28" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-width="2.2" stroke-dasharray="5 3" />
      <circle cx="42" cy="46" r="20" fill="none" stroke="#fef08a" stroke-width="1.4" />
    `;
  } else {
    // aoe
    const cx = zone === "close" ? 92 : 148;
    effectSvg = `
      <ellipse cx="${cx}" cy="64" rx="56" ry="12" fill="${accent}" fill-opacity="0.32" stroke="${accent}" stroke-width="2" />
      <circle cx="${cx}" cy="46" r="28" fill="${accent}" fill-opacity="0.2" stroke="${accent}" stroke-width="1.6" stroke-dasharray="4 3" />
      <circle cx="${cx}" cy="46" r="9" fill="#fef08a" fill-opacity="0.85" />
    `;
  }

  return `<svg class="usd-hitbox-svg" viewBox="0 0 320 90" role="img" aria-label="${escapeHtml(skill.name)} 2.5D spatial hitbox">
    <!-- 2.5D Arena Floor -->
    <line x1="14" y1="68" x2="306" y2="68" stroke="rgba(254,240,138,0.34)" stroke-width="1.5" stroke-dasharray="4 3" />
    <!-- Spatial Zone Badge -->
    <rect x="218" y="6" width="90" height="17" rx="8.5" fill="rgba(15,23,42,0.9)" stroke="${accent}" stroke-opacity="0.7" stroke-width="1" />
    <text x="263" y="17.5" text-anchor="middle" class="usd-svg-pill">${zoneLabel}</text>

    <!-- Skill Geometry -->
    ${effectSvg}

    <!-- Player Marker (YOU) -->
    <g transform="translate(42, 46)">
      <circle cx="0" cy="-12" r="6" fill="${classAccent}" />
      <path d="M-8,12 C-8,1 8,1 8,12 L5,21 L-5,21 Z" fill="${classAccent}" />
      <text x="0" y="34" text-anchor="middle" class="usd-svg-you">YOU</text>
    </g>

    <!-- Opponent Marker (FOE) -->
    <g transform="translate(${foeX}, 46)">
      <circle cx="0" cy="-12" r="6" fill="#94a3b8" fill-opacity="0.78" />
      <path d="M-7,12 C-7,2 7,2 7,12 L4,21 L-4,21 Z" fill="#64748b" fill-opacity="0.7" />
      <text x="0" y="34" text-anchor="middle" class="usd-svg-foe">FOE</text>
    </g>
  </svg>`;
}

function renderSkillTile(
  state: SkillTreeState,
  sk: SkillTreeSkill,
  classAccent: string
): string {
  const isSel = sk.id === state.selectedSkillId;
  const eqIdx = state.getEquippedSlotIndex(sk.id);
  const roleColor = ROLE_COLORS[sk.role] ?? classAccent;

  return `<button
    type="button"
    class="usd-skill-card${isSel ? " selected" : ""}${eqIdx !== -1 ? " equipped" : ""}"
    data-skill-id="${sk.id}"
    style="--role-color:${roleColor};--cls-accent:${classAccent};"
    aria-pressed="${isSel}"
  >
    <div class="usd-card-ico">
      <img src="${state.baseUrl}/${sk.icon}" alt="${escapeHtml(sk.name)}" />
      ${eqIdx !== -1 ? `<span class="usd-eq-badge">${HUD_SLOT_KEYS[eqIdx]}</span>` : ""}
    </div>
    <div class="usd-card-body">
      <div class="usd-card-name">${escapeHtml(sk.name)}</div>
      <div class="usd-card-meta">
        <span class="usd-role-pill">${escapeHtml(sk.role)}</span>
        <span class="usd-mp-chip">${sk.mp_cost} MP</span>
        ${renderMpDots(sk.mp_bars, roleColor)}
      </div>
    </div>
  </button>`;
}

/**
 * Renders ONE unified, device-consistent PvP Skill Deck into `mountEl` while preserving
 * exact scroll offsets across selection, filtering, and slot swaps.
 */
export function renderUnifiedSkillDeckDom(
  mountEl: HTMLElement,
  state: SkillTreeState,
  actions: UnifiedSkillDeckActions
): void {
  const path = state.getActivePath();
  if (!path) return;

  const prevCatalogScroll = mountEl.querySelector<HTMLElement>(".usd-catalog-scroll")?.scrollTop ?? 0;
  const prevInspScroll = mountEl.querySelector<HTMLElement>(".usd-insp-scroll")?.scrollTop ?? 0;

  const classSkills = state.getActiveClassSkills();
  const visibleSkills = state.getFilteredClassSkills(state.filter);
  const eqIds = state.getEquippedIds();
  const selSkill =
    (path.skill_ids.includes(state.selectedSkillId) ? state.getSkill(state.selectedSkillId) : null) ??
    classSkills[0] ??
    null;

  const accent = path.accent || "#38bdf8";

  // Top Interactive 8-Slot Active PvP Loadout Strip (Bar A: A S D C | Bar B: Q W E R)
  const renderLoadoutBar = (label: string, startIdx: number): string => {
    const slotsHtml = [0, 1, 2, 3]
      .map((offset) => {
        const idx = startIdx + offset;
        const sid = eqIds[idx];
        const sk = sid ? state.getSkill(sid) : null;
        const isSel = sk?.id === selSkill?.id;
        return `<button
          type="button"
          class="usd-bar-slot${isSel ? " selected" : ""}"
          data-inspect-slot-skill="${sk?.id ?? 0}"
          title="[${HUD_SLOT_KEYS[idx]}] ${escapeHtml(sk?.name ?? "Empty")} — click to inspect"
        >
          <span class="usd-bar-key">${HUD_SLOT_KEYS[idx]}</span>
          ${sk ? `<img src="${state.baseUrl}/${sk.icon}" alt="${escapeHtml(sk.name)}" />` : ""}
          <span class="usd-bar-sname">${escapeHtml(sk?.name ?? "Empty")}</span>
        </button>`;
      })
      .join("");
    return `<div class="usd-bar-group">
      <span class="usd-bar-lbl">${label}</span>
      <div class="usd-bar-row">${slotsHtml}</div>
    </div>`;
  };

  // Catalog Body: cleanly grouped by MP Tactical Tier (or flat when filtered)
  let catalogHtml = "";
  if (state.filter === "all") {
    const tiers: SkillTierBucket[] = ["quick", "core", "finisher"];
    catalogHtml = tiers
      .map((bucket) => {
        const group = visibleSkills.filter((s) => s.tier_bucket === bucket);
        if (group.length === 0) return "";
        const meta = TIER_META[bucket];
        return `<section class="usd-tier-sec">
          <div class="usd-tier-head">
            <span class="usd-tier-title">${meta.label}</span>
            <span class="usd-tier-sub">${meta.sub}</span>
          </div>
          <div class="usd-skill-grid">
            ${group.map((s) => renderSkillTile(state, s, accent)).join("")}
          </div>
        </section>`;
      })
      .join("");
  } else {
    catalogHtml = visibleSkills.length
      ? `<div class="usd-skill-grid">${visibleSkills
          .map((s) => renderSkillTile(state, s, accent))
          .join("")}</div>`
      : `<div class="usd-empty">No skills in this filter.</div>`;
  }

  // Right Pane: Show, Don't Tell Visual Skill Inspector + 1-Tap Slot Picker
  const renderSlotAssignBtn = (idx: number): string => {
    const curId = eqIds[idx];
    const curSk = curId ? state.getSkill(curId) : null;
    const isCurrent = selSkill && curId === selSkill.id;
    return `<button
      type="button"
      class="usd-assign-btn${isCurrent ? " active" : ""}"
      data-equip-skill="${selSkill?.id ?? 0}"
      data-equip-slot="${idx}"
      title="${
        isCurrent
          ? `Already equipped on [${HUD_SLOT_KEYS[idx]}]`
          : `Equip ${escapeHtml(selSkill?.name ?? "")} to [${HUD_SLOT_KEYS[idx]}] (replaces ${escapeHtml(curSk?.name ?? "Empty")})`
      }"
    >
      <span class="usd-assign-key">${HUD_SLOT_KEYS[idx]}</span>
      ${curSk ? `<img src="${state.baseUrl}/${curSk.icon}" alt="${escapeHtml(curSk.name)}" />` : ""}
      <span class="usd-assign-sub">${isCurrent ? "ACTIVE" : escapeHtml(curSk?.name ?? "Empty")}</span>
    </button>`;
  };

  const selRoleColor = selSkill ? ROLE_COLORS[selSkill.role] ?? accent : accent;
  const selEqIdx = selSkill ? state.getEquippedSlotIndex(selSkill.id) : -1;

  const inspectorHtml = selSkill
    ? `
      <div class="usd-insp-head" style="--role-color:${selRoleColor};">
        <img class="usd-insp-icon" src="${state.baseUrl}/${selSkill.icon}" alt="${escapeHtml(selSkill.name)}" />
        <div class="usd-insp-title-col">
          <div class="usd-insp-name">${escapeHtml(selSkill.name)}</div>
          <div class="usd-insp-pills">
            <span class="usd-role-pill lg">${escapeHtml(selSkill.role)}</span>
            <span class="usd-meta-pill">${selSkill.mp_cost} MP ${renderMpDots(selSkill.mp_bars, selRoleColor)}</span>
            <span class="usd-meta-pill">⏱ ${selSkill.cooldown}s</span>
            ${selEqIdx !== -1 ? `<span class="usd-meta-pill eq">ON [${HUD_SLOT_KEYS[selEqIdx]}]</span>` : ""}
          </div>
        </div>
      </div>

      <!-- SHOW, DON'T TELL: Live SVG 2.5D Hitbox & Range Diagram -->
      <div class="usd-hitbox-card">
        ${renderSkillHitboxSvg(selSkill, accent)}
      </div>

      <!-- 3 Crisp Visual Decision Rows (Zero Prose Walls) -->
      <div class="usd-takeaways">
        <div class="usd-take-row">
          <span class="usd-take-lbl">🎯 USE WHEN</span>
          <span class="usd-take-val">${escapeHtml(selSkill.when_to_use)}</span>
        </div>
        <div class="usd-take-row">
          <span class="usd-take-lbl">⚡ EFFECT</span>
          <span class="usd-take-val">${escapeHtml(selSkill.key_effect)}</span>
        </div>
        <div class="usd-take-row trade">
          <span class="usd-take-lbl">⚖ TRADE-OFF</span>
          <span class="usd-take-val">${escapeHtml(selSkill.trade_off)}</span>
        </div>
      </div>

      <!-- 1-Tap Slot Assignment (Bar A & Bar B) -->
      <div class="usd-assign-panel">
        <div class="usd-assign-head">
          <span>EQUIP TO PVP HOTBAR</span>
          <span class="usd-assign-hint">${
            selEqIdx !== -1
              ? `Currently on [${HUD_SLOT_KEYS[selEqIdx]}] · tap another key to swap`
              : `Tap any key (A–R) to equip`
          }</span>
        </div>
        <div class="usd-assign-group-lbl">BAR A (Primary)</div>
        <div class="usd-assign-grid">${[0, 1, 2, 3].map(renderSlotAssignBtn).join("")}</div>
        <div class="usd-assign-group-lbl">BAR B (Secondary · Space)</div>
        <div class="usd-assign-grid">${[4, 5, 6, 7].map(renderSlotAssignBtn).join("")}</div>
      </div>
    `
    : "";

  const filters: Array<{ id: SkillDeckFilter; label: string }> = [
    { id: "all", label: `All (${classSkills.length})` },
    { id: "equipped", label: `Equipped (8)` },
    { id: "quick", label: "Fast · 0–100" },
    { id: "core", label: "Pressure · 200" },
    { id: "finisher", label: "Finishers · 300" },
  ];

  mountEl.innerHTML = `
    <div class="usd-shell" style="--cls-accent:${accent};">
      <!-- Active Class Banner ONLY (Zero unrelated classes, Zero SP!) -->
      <div class="usd-topbar">
        <div class="usd-class-id">
          <img class="usd-class-art" src="${state.baseUrl}/${path.cutin}" alt="${escapeHtml(path.title)}" />
          <div>
            <div class="usd-class-title">${escapeHtml(path.title)}</div>
            <div class="usd-class-sub">
              <span class="usd-pill-lv">Lv.${state.pvpLevel} PvP</span>
              <span class="usd-pill-arch">${escapeHtml(path.archetype)}</span>
              <span class="usd-pill-ready">All ${classSkills.length} Skills Ready · No SP</span>
            </div>
          </div>
        </div>
        <button type="button" class="usd-reset-btn" data-action="reset-loadout" title="Restore default 8-skill PvP loadout">
          ↺ Default Loadout
        </button>
      </div>

      <!-- Current 8-Slot PvP Loadout Bar (Always Visible) -->
      <div class="usd-loadout-strip">
        ${renderLoadoutBar("BAR A", 0)}
        ${renderLoadoutBar("BAR B", 4)}
      </div>

      <!-- Unified 2-Pane Responsive Body (Identical on Desktop & Mobile!) -->
      <div class="usd-main-grid">
        <div class="usd-catalog-pane">
          <div class="usd-filter-row" role="tablist" aria-label="Skill cost filter">
            ${filters
              .map(
                (f) => `<button
                  type="button"
                  role="tab"
                  aria-selected="${state.filter === f.id}"
                  class="usd-filter-pill${state.filter === f.id ? " active" : ""}"
                  data-filter="${f.id}"
                >${f.label}</button>`
              )
              .join("")}
          </div>
          <div class="usd-catalog-scroll">${catalogHtml}</div>
        </div>

        <aside class="usd-inspector-pane" aria-label="Selected Skill Breakdown">
          <div class="usd-insp-scroll">${inspectorHtml}</div>
        </aside>
      </div>
    </div>
  `;

  // Restore scroll positions cleanly
  const newCatScroll = mountEl.querySelector<HTMLElement>(".usd-catalog-scroll");
  if (newCatScroll) newCatScroll.scrollTop = prevCatalogScroll;
  const newInspScroll = mountEl.querySelector<HTMLElement>(".usd-insp-scroll");
  if (newInspScroll) newInspScroll.scrollTop = prevInspScroll;

  // Bind declarative event handlers
  mountEl.querySelectorAll<HTMLButtonElement>("[data-skill-id]").forEach((btn) => {
    btn.onclick = () => actions.onSelectSkill(Number(btn.dataset.skillId));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-inspect-slot-skill]").forEach((btn) => {
    btn.onclick = () => {
      const sid = Number(btn.dataset.inspectSlotSkill);
      if (sid > 0) actions.onSelectSkill(sid);
    };
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-filter]").forEach((btn) => {
    btn.onclick = () => actions.onSetFilter((btn.dataset.filter as SkillDeckFilter) ?? "all");
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-equip-slot]").forEach((btn) => {
    btn.onclick = () => {
      const sid = Number(btn.dataset.equipSkill);
      const slotIdx = Number(btn.dataset.equipSlot);
      if (sid > 0) actions.onEquipSlot(sid, slotIdx);
    };
  });
  const resetBtn = mountEl.querySelector<HTMLButtonElement>('[data-action="reset-loadout"]');
  if (resetBtn) {
    resetBtn.onclick = () => actions.onResetDefault();
  }
}

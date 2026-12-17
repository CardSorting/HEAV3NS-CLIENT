/**
 * Unified, Slot-First "Show, Don't Tell" PvP Skill Deck Renderer (`unifiedSkillDeckRenderer.ts`).
 *
 * IDENTICAL visual language and mental model on BOTH Desktop & Mobile:
 *   1. Single sleek Class Header (zero double headers, zero SP, zero other classes).
 *   2. ONE Large 8-Slot PvP Loadout Dock (`BAR A: A·S·D·C` | `BAR B: Q·W·E·R`) with 52-58px icons.
 *      Tap any key to focus that slot for editing.
 *   3. Purpose-Driven Filter Tabs (`All` · `⚔ Close` · `⚡ Ranged` · `💥 Finishers` · `🛡 Utility`)
 *      and LARGE 60-64px visual skill cards with zero clutter.
 *   4. Crystal-Clear Show-Don't-Tell Preview Card (right pane on desktop, full-clarity bottom sheet
 *      on mobile so browsing never gets squashed!):
 *        - Large 64px icon + 3-bar MP meter + Cooldown
 *        - Big SVG 2.5D Arena Action Diagram with spatial range & effect badge (`SUMMON`, `STUN`, `PULL`, etc.)
 *        - Plain-English 1-sentence description straight from KOG Lua (`what_it_does`)
 *        - Concrete `GOOD FOR` + `WATCH OUT` pills
 *        - ONE big unmistakable primary action button (`⚔ Put in Slot [A]`) + direct `A..R` key pills!
 */
import { HUD_SLOT_KEYS, type SkillDeckFilter, type SkillTreeState } from "./skillTreeState.ts";
import type { SkillCombatGroup, SkillHitboxShape, SkillPvpRole, SkillTreeSkill } from "./types.ts";

export interface UnifiedSkillDeckActions {
  onSelectTargetSlot: (slotIdx: number) => void;
  onSelectSkill: (skillId: number) => void;
  onSetFilter: (filter: SkillDeckFilter) => void;
  onEquipSlot: (skillId: number, hudSlotIdx: number) => void;
  onResetDefault: () => void;
  onCloseSheet: () => void;
  onCloseModal: () => void;
}

const ROLE_META: Record<SkillPvpRole, { color: string; glyph: string }> = {
  CATCH: { color: "#38bdf8", glyph: "⚔" },
  PRESSURE: { color: "#f97316", glyph: "🔥" },
  ZONE: { color: "#a855f7", glyph: "⚡" },
  SUMMON: { color: "#c084fc", glyph: "🤖" },
  ARMOR: { color: "#4ade80", glyph: "🛡" },
  MOBILITY: { color: "#22d3ee", glyph: "💨" },
  BURST: { color: "#ef4444", glyph: "💥" },
};

const GROUP_TABS: Array<{ id: SkillDeckFilter; glyph: string; label: string }> = [
  { id: "all", glyph: "✦", label: "All" },
  { id: "close", glyph: "⚔", label: "Close" },
  { id: "ranged", glyph: "⚡", label: "Ranged" },
  { id: "finisher", glyph: "💥", label: "Finishers" },
  { id: "utility", glyph: "🛡", label: "Utility" },
];

const GROUP_HEADERS: Record<SkillCombatGroup, { glyph: string; title: string; hint: string }> = {
  close: { glyph: "⚔", title: "CLOSE & CATCH", hint: "Start combos & punish nearby foes" },
  ranged: { glyph: "⚡", title: "RANGED, ZONE & SUMMONS", hint: "Control mid-to-long screen space" },
  finisher: { glyph: "💥", title: "BIG FINISHERS", hint: "High-MP round-ending bursts" },
  utility: { glyph: "🛡", title: "BUFFS, ARMOR & ESCAPE", hint: "Survive pressure & power up" },
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMpBars(mpBars: 0 | 1 | 2 | 3, color: string): string {
  return `<span class="usd-mp-bars" aria-hidden="true">${[1, 2, 3]
    .map(
      (i) =>
        `<i class="usd-mp-seg${i <= mpBars ? " lit" : ""}"${
          i <= mpBars ? ` style="background:${color};"` : ""
        }></i>`
    )
    .join("")}</span>`;
}

/**
 * Show, Don't Tell SVG 2.5D Arena Action Diagram:
 * Large, unmistakable visual showing YOU, FOE, attack geometry, range zone, and key combat tag.
 */
export function renderSkillHitboxSvg(skill: SkillTreeSkill, classAccent: string): string {
  const accent = ROLE_META[skill.role]?.color ?? classAccent;
  const shape: SkillHitboxShape = skill.hitbox_shape;
  const zone = skill.range_zone;
  const foeX = zone === "close" ? 138 : zone === "mid" ? 222 : zone === "long" ? 302 : 265;
  const zoneLabel =
    zone === "self"
      ? "SELF"
      : zone === "close"
        ? "CLOSE RANGE"
        : zone === "mid"
          ? "MID RANGE"
          : "LONG RANGE";

  let effectSvg = "";
  if (shape === "melee") {
    effectSvg = `
      <path d="M68,24 C122,22 142,46 130,80 L80,80 C86,58 82,38 68,24 Z" fill="${accent}" fill-opacity="0.35" stroke="${accent}" stroke-width="2.2" />
      <path d="M78,30 C116,32 128,50 122,74" fill="none" stroke="#fef08a" stroke-width="3" stroke-linecap="round" />
    `;
  } else if (shape === "dash") {
    const w = Math.max(96, foeX - 78);
    effectSvg = `
      <rect x="62" y="42" width="${w}" height="28" rx="14" fill="${accent}" fill-opacity="0.28" stroke="${accent}" stroke-width="1.8" stroke-dasharray="6 4" />
      <path d="M84,48 L100,56 L84,64 M116,48 L132,56 L116,64 M148,48 L164,56 L148,64" fill="none" stroke="#fef08a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
    `;
  } else if (shape === "beam") {
    const beamW = zone === "long" ? 248 : 168;
    effectSvg = `
      <rect x="66" y="39" width="${beamW}" height="34" rx="10" fill="${accent}" fill-opacity="0.34" stroke="${accent}" stroke-width="2.2" />
      <line x1="74" y1="56" x2="${66 + beamW - 10}" y2="56" stroke="#fef08a" stroke-width="4" stroke-linecap="round" />
    `;
  } else if (shape === "projectile") {
    effectSvg = `
      <line x1="68" y1="56" x2="${foeX - 28}" y2="56" stroke="${accent}" stroke-width="3" stroke-dasharray="7 4" />
      <circle cx="${foeX - 20}" cy="56" r="16" fill="${accent}" fill-opacity="0.42" stroke="${accent}" stroke-width="2.2" />
      <circle cx="${foeX - 20}" cy="56" r="6" fill="#fef08a" />
    `;
  } else if (shape === "summon") {
    effectSvg = `
      <g transform="translate(132, 50)">
        <polygon points="0,-20 17,-7 12,17 -12,17 -17,-7" fill="${accent}" fill-opacity="0.45" stroke="#fef08a" stroke-width="2.2" />
        <circle cx="0" cy="-2" r="5" fill="#fef08a" />
      </g>
      <path d="M154,50 L${foeX - 20},50" stroke="${accent}" stroke-width="3" stroke-dasharray="5 3" />
      <circle cx="${foeX - 18}" cy="50" r="10" fill="${accent}" fill-opacity="0.38" />
    `;
  } else if (shape === "self") {
    effectSvg = `
      <circle cx="48" cy="58" r="34" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-width="2.4" stroke-dasharray="6 3" />
      <circle cx="48" cy="58" r="24" fill="none" stroke="#fef08a" stroke-width="1.6" />
    `;
  } else {
    const cx = zone === "close" ? 104 : 168;
    effectSvg = `
      <ellipse cx="${cx}" cy="78" rx="64" ry="14" fill="${accent}" fill-opacity="0.34" stroke="${accent}" stroke-width="2.2" />
      <circle cx="${cx}" cy="56" r="34" fill="${accent}" fill-opacity="0.2" stroke="${accent}" stroke-width="1.8" stroke-dasharray="5 3" />
      <circle cx="${cx}" cy="56" r="10" fill="#fef08a" fill-opacity="0.88" />
    `;
  }

  return `<svg class="usd-hitbox-svg" viewBox="0 0 360 108" role="img" aria-label="${escapeHtml(skill.name)} 2.5D hitbox diagram">
    <!-- Arena Floor -->
    <line x1="16" y1="84" x2="344" y2="84" stroke="rgba(254,240,138,0.34)" stroke-width="1.6" stroke-dasharray="5 3" />

    <!-- Top Visual Pills inside diagram: Range + Key Combat Effect -->
    <rect x="14" y="8" width="96" height="20" rx="10" fill="rgba(15,23,42,0.92)" stroke="${accent}" stroke-width="1.2" />
    <text x="62" y="21.5" text-anchor="middle" class="usd-svg-tag">${escapeHtml(skill.effect_tag)}</text>
    <rect x="246" y="8" width="100" height="20" rx="10" fill="rgba(15,23,42,0.92)" stroke="rgba(254,240,138,0.55)" stroke-width="1.1" />
    <text x="296" y="21.5" text-anchor="middle" class="usd-svg-pill">${zoneLabel}</text>

    <!-- Skill Attack Geometry -->
    ${effectSvg}

    <!-- Player (YOU) -->
    <g transform="translate(48, 58)">
      <circle cx="0" cy="-14" r="7" fill="${classAccent}" />
      <path d="M-9,14 C-9,2 9,2 9,14 L6,25 L-6,25 Z" fill="${classAccent}" />
      <text x="0" y="40" text-anchor="middle" class="usd-svg-you">YOU</text>
    </g>

    <!-- Opponent (FOE) -->
    <g transform="translate(${foeX}, 58)">
      <circle cx="0" cy="-14" r="7" fill="#94a3b8" fill-opacity="0.82" />
      <path d="M-8,14 C-8,2 8,2 8,14 L5,25 L-5,25 Z" fill="#64748b" fill-opacity="0.72" />
      <text x="0" y="40" text-anchor="middle" class="usd-svg-foe">FOE</text>
    </g>
  </svg>`;
}

function renderLargeSkillTile(
  state: SkillTreeState,
  sk: SkillTreeSkill,
  classAccent: string
): string {
  const isSel = sk.id === state.selectedSkillId;
  const eqIdx = state.getEquippedSlotIndex(sk.id);
  const isRec = state.isSkillRecovered(sk.id);
  const rm = ROLE_META[sk.role] ?? { color: classAccent, glyph: "✦" };

  return `<button
    type="button"
    class="usd-skill-card${isSel ? " selected" : ""}${eqIdx !== -1 ? " equipped" : ""}${!isRec ? " unrecovered" : ""}"
    data-skill-id="${sk.id}"
    data-recovered="${isRec ? "true" : "false"}"
    style="--role-color:${rm.color};--cls-accent:${classAccent};"
    aria-pressed="${isSel}"
  >
    <div class="usd-card-ico">
      <img src="${state.baseUrl}/${sk.icon}" alt="${escapeHtml(sk.name)}" />
      ${eqIdx !== -1 ? `<span class="usd-eq-badge">${HUD_SLOT_KEYS[eqIdx]}</span>` : ""}
      ${!isRec ? `<span class="usd-unrec-badge" title="Not yet recovered from original KOM assets">🔒</span>` : ""}
    </div>
    <div class="usd-card-body">
      <div class="usd-card-name">${escapeHtml(sk.name)}</div>
      <div class="usd-card-tag">${isRec ? `${rm.glyph} ${escapeHtml(sk.effect_tag)}` : `🔒 NOT RECOVERED`}</div>
      <div class="usd-card-foot">
        <span class="usd-mp-chip">${sk.mp_cost} MP</span>
        ${renderMpBars(sk.mp_bars, rm.color)}
      </div>
    </div>
  </button>`;
}

/**
 * Renders ONE unified, Slot-First PvP Skill Deck with large 56–64px icons and clean
 * Show-Don't-Tell visual pedagogy across Desktop & Mobile.
 */
export function renderUnifiedSkillDeckDom(
  mountEl: HTMLElement,
  state: SkillTreeState,
  mobilePreviewOpen: boolean,
  actions: UnifiedSkillDeckActions
): void {
  const path = state.getActivePath();
  if (!path) return;

  const prevCatalogScroll = mountEl.querySelector<HTMLElement>(".usd-catalog-scroll")?.scrollTop ?? 0;
  const prevInspScroll = mountEl.querySelector<HTMLElement>(".usd-insp-scroll")?.scrollTop ?? 0;

  const classSkills = state.getActiveClassSkills();
  const visibleSkills = state.getFilteredClassSkills(state.filter);
  const eqIds = state.getEquippedIds();
  const targetSlot = state.targetSlotIndex;
  const targetKey = HUD_SLOT_KEYS[targetSlot];
  const targetCurSkill = eqIds[targetSlot] ? state.getSkill(eqIds[targetSlot]) : null;

  const selSkill =
    (path.skill_ids.includes(state.selectedSkillId) ? state.getSkill(state.selectedSkillId) : null) ??
    targetCurSkill ??
    classSkills[0] ??
    null;

  const accent = path.accent || "#38bdf8";

  // SINGLE Large 8-Slot PvP Loadout Dock (BAR A: A S D C | BAR B: Q W E R)
  const renderDockGroup = (label: string, startIdx: number): string => {
    const slotsHtml = [0, 1, 2, 3]
      .map((offset) => {
        const idx = startIdx + offset;
        const sid = eqIds[idx];
        const sk = sid ? state.getSkill(sid) : null;
        const isTarget = idx === targetSlot;
        return `<button
          type="button"
          class="usd-dock-slot${isTarget ? " active-target" : ""}"
          data-target-slot="${idx}"
          title="Select Slot [${HUD_SLOT_KEYS[idx]}] (${escapeHtml(sk?.name ?? "Empty")})"
          aria-pressed="${isTarget}"
        >
          <span class="usd-dock-key">${HUD_SLOT_KEYS[idx]}</span>
          <div class="usd-dock-ico">
            ${sk ? `<img src="${state.baseUrl}/${sk.icon}" alt="${escapeHtml(sk.name)}" />` : ""}
          </div>
          <span class="usd-dock-name">${escapeHtml(sk?.name ?? "Empty")}</span>
        </button>`;
      })
      .join("");
    return `<div class="usd-dock-bar">
      <div class="usd-dock-lbl">${label}</div>
      <div class="usd-dock-row">${slotsHtml}</div>
    </div>`;
  };

  // Large Visual Skill Catalog: Recovered skills first, unrecovered skills clearly separated (zero confusion!)
  const sortRecoveredFirst = (list: SkillTreeSkill[]) =>
    [...list].sort((a, b) => Number(state.isSkillRecovered(b.id)) - Number(state.isSkillRecovered(a.id)));

  let catalogHtml = "";
  if (state.filter === "all") {
    const order: SkillCombatGroup[] = ["close", "ranged", "finisher", "utility"];
    catalogHtml = order
      .map((g) => {
        const group = sortRecoveredFirst(visibleSkills.filter((s) => s.combat_group === g));
        if (group.length === 0) return "";
        const meta = GROUP_HEADERS[g];
        return `<section class="usd-group-sec">
          <div class="usd-group-head">
            <span class="usd-group-title">${meta.glyph} ${meta.title}</span>
            <span class="usd-group-hint">${meta.hint}</span>
          </div>
          <div class="usd-skill-grid">
            ${group.map((s) => renderLargeSkillTile(state, s, accent)).join("")}
          </div>
        </section>`;
      })
      .join("");
  } else {
    const sorted = sortRecoveredFirst(visibleSkills);
    catalogHtml = sorted.length
      ? `<div class="usd-skill-grid">${sorted
          .map((s) => renderLargeSkillTile(state, s, accent))
          .join("")}</div>`
      : `<div class="usd-empty">No skills in this category for ${escapeHtml(path.title)}.</div>`;
  }

  // Unified Show-Don't-Tell Skill Preview Card (Right pane on Desktop; clean Focus Sheet on Mobile)
  const selRole = selSkill ? ROLE_META[selSkill.role] ?? { color: accent, glyph: "✦" } : { color: accent, glyph: "✦" };
  const selEqIdx = selSkill ? state.getEquippedSlotIndex(selSkill.id) : -1;
  const selRecovered = Boolean(selSkill && state.isSkillRecovered(selSkill.id));
  const alreadyInTarget = Boolean(selSkill && selEqIdx === targetSlot);

  const primaryCtaLabel = !selRecovered
    ? `🔒 Not Yet Recovered from Original Client (Zero Fallback)`
    : alreadyInTarget
      ? `✓ Equipped on Slot [${targetKey}]`
      : selEqIdx !== -1
        ? `⇄ Move from [${HUD_SLOT_KEYS[selEqIdx]}] to Slot [${targetKey}]`
        : `⚔ Equip to Slot [${targetKey}]${targetCurSkill ? ` (Replaces ${targetCurSkill.name})` : ""}`;

  const previewHtml = selSkill
    ? `
      <div class="usd-sheet-bar">
        <span class="usd-sheet-kicker">EDITING SLOT [${targetKey}]</span>
        <button type="button" class="usd-sheet-close" data-action="close-sheet" aria-label="Back to skill list">← Skills</button>
      </div>

      <div class="usd-insp-head" style="--role-color:${selRole.color};">
        <img class="usd-insp-icon" src="${state.baseUrl}/${selSkill.icon}" alt="${escapeHtml(selSkill.name)}" />
        <div class="usd-insp-title-col">
          <div class="usd-insp-name">${escapeHtml(selSkill.name)}</div>
          <div class="usd-insp-pills">
            <span class="usd-role-pill">${selRole.glyph} ${escapeHtml(selSkill.effect_tag)}</span>
            <span class="usd-meta-pill">${selSkill.mp_cost} MP ${renderMpBars(selSkill.mp_bars, selRole.color)}</span>
            <span class="usd-meta-pill">⏱ ${selSkill.cooldown}s</span>
          </div>
        </div>
      </div>

      <!-- BIG SVG 2.5D Arena Action Diagram -->
      <div class="usd-hitbox-card">
        ${renderSkillHitboxSvg(selSkill, accent)}
      </div>

      <!-- Plain-English 1-Sentence Action Summary (Straight from KOG Lua!) -->
      <p class="usd-plain-desc">${escapeHtml(selSkill.what_it_does)}</p>

      <!-- 2 Clear Decision Chips (Good For vs Watch Out) -->
      <div class="usd-decision-grid">
        <div class="usd-dec-card good">
          <span class="usd-dec-lbl">👍 GOOD FOR</span>
          <span class="usd-dec-val">${escapeHtml(selSkill.when_to_use)}</span>
        </div>
        <div class="usd-dec-card warn">
          <span class="usd-dec-lbl">⚠ WATCH OUT</span>
          <span class="usd-dec-val">${escapeHtml(selSkill.trade_off)}</span>
        </div>
      </div>

      <!-- ONE Giant Clear Primary Equip Action + Direct A..R Key Pills (Strictly Blocked if Unrecovered!) -->
      <div class="usd-equip-footer">
        <button
          type="button"
          class="usd-equip-cta${alreadyInTarget ? " done" : ""}${!selRecovered ? " blocked" : ""}"
          data-equip-skill="${selSkill.id}"
          data-equip-slot="${targetSlot}"
          ${alreadyInTarget || !selRecovered ? "disabled" : ""}
        >
          ${escapeHtml(primaryCtaLabel)}
        </button>

        <div class="usd-quick-keys" aria-label="Equip directly to another key">
          <span class="usd-qk-lbl">${selRecovered ? "Or pick key:" : "Pending KOM animation/FX recovery"}</span>
          <div class="usd-qk-row">
            ${HUD_SLOT_KEYS.map((k, idx) => {
              const isCur = selEqIdx === idx;
              const isTgt = idx === targetSlot;
              return `<button
                type="button"
                class="usd-qk-pill${isCur ? " active" : ""}${isTgt ? " target" : ""}"
                data-equip-skill="${selSkill.id}"
                data-equip-slot="${idx}"
                ${!selRecovered ? "disabled" : ""}
                title="${selRecovered ? `Put ${escapeHtml(selSkill.name)} on [${k}]` : `Cannot equip unrecovered skill`}"
              >${k}</button>`;
            }).join("")}
          </div>
        </div>
      </div>
    `
    : "";

  mountEl.innerHTML = `
    <div class="usd-shell${mobilePreviewOpen ? " sheet-open" : ""}" style="--cls-accent:${accent};">
      <!-- Single Unified Class Header (Zero SP, Zero Other Classes, Zero Double Title Bar) -->
      <header class="usd-topbar">
        <div class="usd-class-id">
          <img class="usd-class-art" src="${state.baseUrl}/${path.cutin}" alt="${escapeHtml(path.title)}" />
          <div class="usd-class-copy">
            <div class="usd-class-title">${escapeHtml(path.title)}</div>
            <div class="usd-class-sub">
              <span class="usd-pill-lv">Lv.${state.pvpLevel} PvP</span>
              <span class="usd-pill-ready">${classSkills.filter((s) => state.isSkillRecovered(s.id)).length} Recovered · Playable</span>
            </div>
          </div>
        </div>
        <div class="usd-top-actions">
          <button type="button" class="usd-reset-btn" data-action="reset-loadout" title="Restore default 8-skill loadout">
            ↺ Default
          </button>
          <button type="button" class="usd-close-btn" data-action="close-modal" aria-label="Close Skill Deck">
            ✕
          </button>
        </div>
      </header>

      <!-- SINGLE Large 8-Slot Loadout Dock (Tap any key A–R to customize that slot!) -->
      <section class="usd-dock-section" aria-label="Your 8 PvP Skill Slots">
        <div class="usd-dock-hint-row">
          <span>YOUR 8 PVP SLOTS</span>
          <span class="usd-dock-editing">Editing Slot <b>[${targetKey}]</b> — tap any skill below</span>
        </div>
        <div class="usd-dock-grid">
          ${renderDockGroup("BAR A", 0)}
          ${renderDockGroup("BAR B", 4)}
        </div>
      </section>

      <!-- Unified Main Body (Desktop: Catalog + Preview side-by-side | Mobile: Full Catalog + Slide-Up Focus Sheet) -->
      <div class="usd-main-grid">
        <div class="usd-catalog-pane">
          <div class="usd-filter-row" role="tablist" aria-label="Filter skills by combat purpose">
            ${GROUP_TABS.map((t) => {
              const cnt =
                t.id === "all"
                  ? classSkills.length
                  : classSkills.filter((s) => s.combat_group === t.id).length;
              return `<button
                type="button"
                role="tab"
                aria-selected="${state.filter === t.id}"
                class="usd-filter-pill${state.filter === t.id ? " active" : ""}"
                data-filter="${t.id}"
              >${t.glyph} ${t.label} <small>${cnt}</small></button>`;
            }).join("")}
          </div>
          <div class="usd-catalog-scroll">${catalogHtml}</div>
        </div>

        <div class="usd-sheet-backdrop" data-action="close-sheet" aria-hidden="true"></div>
        <aside class="usd-inspector-pane" aria-label="Skill Action Preview">
          <div class="usd-insp-scroll">${previewHtml}</div>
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
  mountEl.querySelectorAll<HTMLButtonElement>("[data-target-slot]").forEach((btn) => {
    btn.onclick = () => actions.onSelectTargetSlot(Number(btn.dataset.targetSlot));
  });
  mountEl.querySelectorAll<HTMLButtonElement>("[data-skill-id]").forEach((btn) => {
    btn.onclick = () => actions.onSelectSkill(Number(btn.dataset.skillId));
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
  mountEl.querySelectorAll<HTMLElement>('[data-action="close-sheet"]').forEach((el) => {
    el.onclick = () => actions.onCloseSheet();
  });
  const resetBtn = mountEl.querySelector<HTMLButtonElement>('[data-action="reset-loadout"]');
  if (resetBtn) resetBtn.onclick = () => actions.onResetDefault();
  const closeBtn = mountEl.querySelector<HTMLButtonElement>('[data-action="close-modal"]');
  if (closeBtn) closeBtn.onclick = () => actions.onCloseModal();
}

/**
 * PvP 2nd-Class Character Creation Lobby & Character Select DOM Renderer (`lobbyRenderer.ts`).
 *
 * Show, Don't Tell Pedagogical Architecture:
 *   - Zero base classes shown on Character Creation — displays all available 2nd-job classes
 *     in an interactive visual array with authentic 512x512 KOM 2nd-job cut-ins.
 *   - Zero prose paragraphs — internalizes each 2nd class's PvP identity visually through:
 *       1) 3-Step Visual Gameplan Flow (`STEP 1 -> STEP 2 -> STEP 3`)
 *       2) Interactive SVG 2.5D Arena Range Band (`CLOSE / MID / LONG`) linked to skill hover
 *       3) SVG 4-Axis PvP Combat Diamond (`NEUTRAL / CATCH / BURST / MOBILITY`)
 *       4) Tactile Keycap Combo Visualizer (`->-> Z`, `Z Z Z ^Z`)
 *       5) Real KOM Signature Skill Icons with 1-word tactical role pills
 */
import { isCharacterPvpEligible } from "../characters/heroes/index.ts";
import { MAX_CHARACTER_SLOTS, PVP_START_LEVEL, type LobbyState } from "./lobbyState.ts";
import type {
  LobbyCharacterTemplate,
  LobbySecondClassSpec,
  SavedLobbyCharacter,
} from "./types.ts";

export interface LobbyDomActions {
  onSelectCreateTemplate: (charId: string) => void;
  onSelectSecondClass: (secondClassId: string) => void;
  onNicknameInput: (value: string) => void;
  onConfirmCreate: () => void;
  onOpenCreateLobby: () => void;
  onOpenSelectScreen: () => void;
  onSelectRosterChar: (uid: string) => void;
  onDeleteRosterChar: (uid: string) => void;
  onPlayReadyPose: () => void;
  onStartGame: (char: SavedLobbyCharacter) => void;
  onOpenServerModal: () => void;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderArenaRangeSvg(sc: LobbySecondClassSpec): string {
  const [cVal, mVal, lVal] = sc.rangeZones;
  const zones: Array<{ key: "close" | "mid" | "long"; label: string; val: number; x: number }> = [
    { key: "close", label: "CLOSE", val: cVal, x: 56 },
    { key: "mid", label: "MID", val: mVal, x: 132 },
    { key: "long", label: "LONG", val: lVal, x: 208 },
  ];

  const zoneBars = zones
    .map((z) => {
      const h = Math.max(8, Math.round((z.val / 100) * 44));
      const y = 58 - h;
      const op = (0.22 + (z.val / 100) * 0.68).toFixed(2);
      return `<g class="lob-zone-col" data-zone-col="${z.key}">
        <rect x="${z.x}" y="12" width="68" height="46" rx="6" fill="rgba(255,255,255,0.035)" stroke="rgba(255,255,255,0.09)" stroke-width="1" />
        <rect class="lob-zone-fill" x="${z.x + 3}" y="${y}" width="62" height="${h}" rx="4" fill="${sc.accent}" fill-opacity="${op}" />
        <text x="${z.x + 34}" y="71" text-anchor="middle" class="lob-svg-lbl">${z.label}</text>
        <text x="${z.x + 34}" y="${Math.max(24, y + 13)}" text-anchor="middle" class="lob-svg-val">${z.val}</text>
      </g>`;
    })
    .join("");

  // Dominant engagement sweet-spot marker along the 2.5D arena floor
  const dominantX =
    cVal >= mVal && cVal >= lVal ? 90 : mVal >= lVal ? 166 : 242;

  return `<svg class="lob-arena-svg" viewBox="0 0 320 82" role="img" aria-label="2.5D Arena Range Band">
    <line x1="16" y1="58" x2="304" y2="58" stroke="rgba(254,240,138,0.38)" stroke-width="1.5" stroke-dasharray="4 3" />
    <!-- Player Fighter Marker (Left) -->
    <g transform="translate(26, 34)">
      <circle cx="0" cy="-10" r="6.5" fill="${sc.accent}" />
      <path d="M-8,12 C-8,1 8,1 8,12 L5,23 L-5,23 Z" fill="${sc.accent}" fill-opacity="0.88" />
      <text x="0" y="37" text-anchor="middle" class="lob-svg-you">YOU</text>
    </g>
    ${zoneBars}
    <!-- Dominant Sweet-Spot Target Reticle -->
    <circle cx="${dominantX}" cy="58" r="4.5" fill="#fef08a" stroke="#0b1222" stroke-width="1.5" />
    <!-- Opponent Marker (Right) -->
    <g transform="translate(294, 34)">
      <circle cx="0" cy="-10" r="6" fill="#94a3b8" fill-opacity="0.65" />
      <path d="M-7,12 C-7,2 7,2 7,12 L4,23 L-4,23 Z" fill="#64748b" fill-opacity="0.6" />
      <text x="0" y="37" text-anchor="middle" class="lob-svg-foe">FOE</text>
    </g>
  </svg>`;
}

function renderPvpDiamondSvg(sc: LobbySecondClassSpec): string {
  const cx = 74;
  const cy = 54;
  const maxR = 36;
  const m = sc.pvpMetrics;
  const pt = (val: number, dx: number, dy: number): [number, number] => {
    const r = (Math.max(15, Math.min(100, val)) / 100) * maxR;
    return [+(cx + dx * r).toFixed(1), +(cy + dy * r).toFixed(1)];
  };
  const top = pt(m.neutral, 0, -1);
  const right = pt(m.catch, 1, 0);
  const bottom = pt(m.burst, 0, 1);
  const left = pt(m.mobility, -1, 0);
  const poly = `${top[0]},${top[1]} ${right[0]},${right[1]} ${bottom[0]},${bottom[1]} ${left[0]},${left[1]}`;

  const ring = (frac: number) => {
    const r = maxR * frac;
    return `${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`;
  };

  return `<svg class="lob-radar-svg" viewBox="0 0 148 108" role="img" aria-label="PvP Combat Profile Diamond">
    <polygon points="${ring(1)}" fill="rgba(255,255,255,0.03)" stroke="rgba(255,255,255,0.16)" stroke-width="1" />
    <polygon points="${ring(0.66)}" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="1" stroke-dasharray="2 2" />
    <polygon points="${ring(0.33)}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1" />
    <line x1="${cx}" y1="${cy - maxR}" x2="${cx}" y2="${cy + maxR}" stroke="rgba(255,255,255,0.12)" />
    <line x1="${cx - maxR}" y1="${cy}" x2="${cx + maxR}" y2="${cy}" stroke="rgba(255,255,255,0.12)" />
    <polygon points="${poly}" fill="${sc.accent}" fill-opacity="0.34" stroke="${sc.accent}" stroke-width="2" stroke-linejoin="round" />
    <circle cx="${top[0]}" cy="${top[1]}" r="3" fill="#fef08a" />
    <circle cx="${right[0]}" cy="${right[1]}" r="3" fill="#fef08a" />
    <circle cx="${bottom[0]}" cy="${bottom[1]}" r="3" fill="#fef08a" />
    <circle cx="${left[0]}" cy="${left[1]}" r="3" fill="#fef08a" />
    <text x="${cx}" y="11" text-anchor="middle" class="lob-radar-lbl">NEUTRAL ${m.neutral}</text>
    <text x="${cx + maxR + 5}" y="${cy + 3}" text-anchor="start" class="lob-radar-lbl">CATCH</text>
    <text x="${cx}" y="102" text-anchor="middle" class="lob-radar-lbl">BURST ${m.burst}</text>
    <text x="${cx - maxR - 5}" y="${cy + 3}" text-anchor="end" class="lob-radar-lbl">SPEED</text>
  </svg>`;
}

function renderComboKeycaps(combos: string[]): string {
  return combos
    .map((combo) => {
      const tokens = combo.split("·").flatMap((chunk) => {
        const parts: string[] = [];
        let rest = chunk;
        while (rest.length > 0) {
          if (rest.startsWith("→→")) {
            parts.push("→→");
            rest = rest.slice(2);
          } else if (rest.startsWith("↑") || rest.startsWith("↓")) {
            parts.push(rest[0]);
            rest = rest.slice(1);
          } else {
            parts.push(rest);
            break;
          }
        }
        return parts.length ? parts : [chunk];
      });
      const caps = tokens
        .map((tok) => {
          const cls =
            tok === "Z"
              ? "z"
              : tok === "X"
                ? "x"
                : tok.includes("→") || tok.includes("↑") || tok.includes("↓")
                  ? "dir"
                  : "";
          return `<kbd class="lob-kbd ${cls}">${escapeHtml(tok)}</kbd>`;
        })
        .join(`<span class="lob-kbd-sep">›</span>`);
      return `<div class="lob-combo-chain">${caps}</div>`;
    })
    .join("");
}

function renderMiniRangeFingerprint(zones: [number, number, number], accent: string): string {
  return `<div class="lob-mini-zones" aria-hidden="true">
    ${zones
      .map(
        (v) =>
          `<span class="lob-mz-track"><i style="height:${Math.max(18, v)}%;background:${accent};"></i></span>`
      )
      .join("")}
  </div>`;
}

/**
 * Updates the lobby UI chrome around the persistent 3D `<canvas id="lobby-stage-canvas">`
 * without destroying/recreating the WebGL context on clicks or typing.
 */
export function renderLobbyChrome(
  chromeEl: HTMLElement,
  bgImgEl: HTMLImageElement,
  state: LobbyState,
  baseUrl: string,
  serverStatus: "disconnected" | "connecting" | "online",
  actions: LobbyDomActions,
  enteringWorld = false
): void {
  const activeTpl: LobbyCharacterTemplate = state.getActivePreviewTemplate();
  const desiredBg = activeTpl.bgImage ? `${baseUrl}/${activeTpl.bgImage}` : "";
  if (desiredBg && bgImgEl.getAttribute("src") !== desiredBg) {
    bgImgEl.setAttribute("src", desiredBg);
  }

  // Preserve nickname input focus & caret across updates
  const focusedNick = document.activeElement?.id === "lobby-nick-input";
  const caretStart = focusedNick ? (document.activeElement as HTMLInputElement).selectionStart : null;
  const caretEnd = focusedNick ? (document.activeElement as HTMLInputElement).selectionEnd : null;

  const statusLabel =
    serverStatus === "online" ? "ONLINE" : serverStatus === "connecting" ? "CONNECTING" : "LOCAL";
  const statusCls =
    serverStatus === "online" ? "ok" : serverStatus === "connecting" ? "warn" : "local";

  const feedbackHtml = state.feedbackMessage
    ? `<div class="lob-feedback ${state.feedbackKind}" role="status" aria-live="polite">${escapeHtml(state.feedbackMessage)}</div>`
    : "";

  if (state.screen === "create") {
    const secondClasses = state.getSecondClasses(activeTpl.id);
    const activeSc = state.getActiveCreateSecondClass() ?? secondClasses[0] ?? null;
    const accent = activeSc?.accent ?? activeTpl.accent;

    const rosterButtons = state.manifest.characters
      .map((c) => {
        const active = c.id === activeTpl.id;
        const jobCount = (c.secondClasses ?? []).length;
        const eligible = c.pvpEligible !== false && isCharacterPvpEligible(c.id);
        return `<button
          type="button"
          class="lob-char-pick${active ? " active" : ""}${eligible ? "" : " is-town-only"}"
          data-pick-char="${c.id}"
          style="--char-accent:${c.accent};"
          aria-pressed="${active}"
        >
          <div class="lob-pick-art">
            <img src="${baseUrl}/${active && c.buttonOverImage ? c.buttonOverImage : c.buttonImage}" alt="${escapeHtml(c.name)}" />
          </div>
          <div class="lob-pick-meta">
            <span class="lob-pick-name">${escapeHtml(c.name)}${eligible ? "" : ` <span class="lob-town-only-pill">VISUALS ONLY</span>`}</span>
            <span class="lob-pick-sub">${eligible ? `${jobCount} PvP Class · ${escapeHtml(c.weaponLabel)}` : `No Combat/PvP · ${escapeHtml(c.weaponLabel)}`}</span>
          </div>
        </button>`;
      })
      .join("");

    // Interactive 2nd-Class Array (replaces base-class view completely)
    const activeCreateEligible =
      activeTpl.pvpEligible !== false && isCharacterPvpEligible(activeTpl.id, activeSc?.id);
    const secondClassArrayHtml = secondClasses
      .map((sc) => {
        const isSel = activeSc?.id === sc.id;
        const scEligible = sc.pvpEligible !== false && isCharacterPvpEligible(activeTpl.id, sc.id);
        return `<button
          type="button"
          class="lob-sc-card${isSel ? " active" : ""}${scEligible ? "" : " is-town-only"}"
          data-pick-second-class="${sc.id}"
          style="--sc-accent:${sc.accent};"
          aria-pressed="${isSel}"
        >
          <div class="lob-sc-art">
            <img src="${baseUrl}/${sc.cutinImage}" alt="${escapeHtml(sc.name)}" />
            <span class="lob-sc-code">${escapeHtml(sc.shortCode)}</span>
          </div>
          <div class="lob-sc-body">
            <span class="lob-sc-name">${escapeHtml(sc.name)}</span>
            <span class="lob-sc-arch">${scEligible ? escapeHtml(sc.archetype) : "🔒 VISUALS ONLY · NO COMBAT / PVP"}</span>
          </div>
          ${renderMiniRangeFingerprint(sc.rangeZones, sc.accent)}
        </button>`;
      })
      .join("");

    const pedagogyCardHtml = activeSc
      ? `
          <div class="lob-sc-hero-banner" style="--sc-accent:${accent};">
            <img class="lob-sc-banner-art" src="${baseUrl}/${activeSc.cutinImage}" alt="${escapeHtml(activeSc.name)}" />
            <div class="lob-sc-banner-scrim"></div>
            <div class="lob-sc-banner-meta">
              <div class="lob-sc-banner-badges">
                ${
                  activeCreateEligible
                    ? `<span class="lob-pill pvp-lv">Lv.${PVP_START_LEVEL} PvP</span>`
                    : `<span class="lob-pill town-only">🔒 VISUALS ONLY · NO COMBAT / PVP</span>`
                }
                <span class="lob-pill unlocked">ALL SKILLS</span>
                <span class="lob-pill arch">${escapeHtml(activeSc.archetype)}</span>
              </div>
              <div class="lob-info-name">${escapeHtml(activeSc.name)}</div>
            </div>
          </div>

          <!-- SHOW, DON'T TELL #1: 3-Step Visual Combat Loop -->
          <div class="lob-loop-strip" style="--sc-accent:${accent};">
            ${activeSc.gameplanLoop
              .map(
                (step, idx) =>
                  `<span class="lob-loop-node"><i>${idx + 1}</i>${escapeHtml(step)}</span>${
                    idx < activeSc.gameplanLoop.length - 1
                      ? `<span class="lob-loop-arrow" aria-hidden="true">➔</span>`
                      : ""
                  }`
              )
              .join("")}
          </div>

          <!-- SHOW, DON'T TELL #2: Interactive 2.5D Arena Range Band -->
          <div class="lob-ped-block">
            <div class="lob-ped-head">
              <span class="lob-section-lbl">2.5D ARENA SWEET-SPOT</span>
              <span class="lob-ped-hint">Hover skill to pulse zone</span>
            </div>
            ${renderArenaRangeSvg(activeSc)}
          </div>

          <!-- SHOW, DON'T TELL #3 & #4: PvP Combat Diamond + Tactile Combo Keycaps -->
          <div class="lob-ped-split">
            <div class="lob-ped-block compact">
              <span class="lob-section-lbl">PVP SHAPE</span>
              ${renderPvpDiamondSvg(activeSc)}
            </div>
            <div class="lob-ped-block compact">
              <span class="lob-section-lbl">CORE INPUTS</span>
              <div class="lob-combos-wrap">
                ${renderComboKeycaps(activeSc.signatureCombos)}
              </div>
              <span class="lob-section-lbl" style="margin-top:6px;">KEY KIT</span>
              <div class="lob-kit-strip">
                ${activeSc.kitPreview
                  .map(
                    (kp) => `<button
                      type="button"
                      class="lob-kit-tile"
                      data-kit-zone="${kp.zone}"
                      title="${escapeHtml(kp.name)} — ${escapeHtml(kp.role)} (${kp.zone.toUpperCase()} range)"
                    >
                      <img src="${baseUrl}/${kp.icon}" alt="${escapeHtml(kp.name)}" />
                      <span class="lob-kit-role">${escapeHtml(kp.role)}</span>
                    </button>`
                  )
                  .join("")}
              </div>
            </div>
          </div>
      `
      : "";

    chromeEl.innerHTML = `
      <header class="lob-topbar">
        <div class="lob-brand">
          <span class="lob-logo-pill">HEAV3NS PvP</span>
          <div>
            <div class="lob-title">CREATE Lv.${PVP_START_LEVEL} 2ND-CLASS FIGHTER</div>
            <div class="lob-sub">Select Hero → Choose 2nd Class → Instant Lv.${PVP_START_LEVEL} · All Skills Unlocked</div>
          </div>
        </div>
        <div class="lob-top-actions">
          <button type="button" class="lob-nav-btn" data-action="go-select" ${state.roster.length === 0 ? "disabled" : ""}>
            ← Character Select (${state.roster.length}/${MAX_CHARACTER_SLOTS})
          </button>
          <button type="button" class="lob-srv-pill ${statusCls}" data-action="open-server">
            ● PvP Arena · ${statusLabel}
          </button>
        </div>
      </header>

      ${feedbackHtml}

      <div class="lob-create-grid">
        <aside class="lob-roster-rail" aria-label="Playable Heroes">
          <div class="lob-panel-head">1 · SELECT HERO (${state.manifest.characters.length})</div>
          <div class="lob-pick-list">${rosterButtons}</div>
        </aside>

        <div class="lob-stage-hud">
          <div class="lob-stage-badge" style="--char-accent:${accent};">
            <span class="lob-badge-lv">Lv.${PVP_START_LEVEL}</span>
            <span class="lob-badge-name">${escapeHtml(activeSc?.name ?? activeTpl.name)}</span>
            <span class="lob-badge-class">${escapeHtml(activeTpl.name)} · ${escapeHtml(activeSc?.archetype ?? activeTpl.weaponLabel)}</span>
          </div>

          <div class="lob-stage-bottom-stack">
            <div class="lob-sc-array-dock" aria-label="Available Second Classes" style="--sc-accent:${accent};">
              <div class="lob-sc-array-head">2 · CHOOSE 2ND CLASS (${secondClasses.length})</div>
              <div class="lob-sc-array-row">${secondClassArrayHtml}</div>
            </div>
            <div class="lob-stage-controls">
              <button type="button" class="lob-pose-btn" data-action="play-pose">🎬 Ready Pose</button>
              <span class="lob-drag-hint">↔ Drag 3D Hero</span>
            </div>
          </div>
        </div>

        <aside class="lob-info-card lob-pedagogy-card" aria-label="2nd Class Visual Pedagogy and Creation" style="--char-accent:${accent};">
          ${pedagogyCardHtml}

          <div class="lob-create-form">
            <label class="lob-section-lbl" for="lobby-nick-input">3 · FIGHTER NICKNAME</label>
            <input
              id="lobby-nick-input"
              type="text"
              maxlength="12"
              autocomplete="off"
              class="lob-nick-input"
              value="${escapeHtml(state.nicknameDraft)}"
              placeholder="Enter PvP tag (2–12 chars)..."
            />
            <button type="button" class="lob-cta-primary" data-action="confirm-create">
              ${activeCreateEligible ? "⚔" : "🏘"} Create Lv.${PVP_START_LEVEL} ${escapeHtml(activeSc?.name ?? activeTpl.name)}
            </button>
            ${
              activeCreateEligible
                ? ""
                : `<div class="lob-town-only-note">🔒 Visual Showcase Only (Town &amp; Fashion) — Z/X, Skills &amp; PvP Disabled</div>`
            }
          </div>
        </aside>
      </div>
    `;
  } else {
    // Character Select Screen (`DLG_Unit_Select_*`)
    const sel = state.getSelectedCharacter();
    const selSc = state.getSelectedSecondClass();
    const selAccent = selSc?.accent ?? activeTpl.accent;
    const selEligible = sel ? isCharacterPvpEligible(sel.characterId, sel.secondClassId) : true;
    const slotCards: string[] = [];

    for (let i = 0; i < MAX_CHARACTER_SLOTS; i++) {
      const ch = state.roster[i];
      if (ch) {
        const tpl = state.getTemplate(ch.characterId) ?? activeTpl;
        const chSc = state.getSecondClass(ch.characterId, ch.secondClassId);
        const chEligible = isCharacterPvpEligible(ch.characterId, ch.secondClassId);
        const isSel = sel?.uid === ch.uid;
        const portraitPath = ch.cutinImage ?? chSc?.cutinImage ?? (isSel && tpl.buttonOverImage ? tpl.buttonOverImage : tpl.buttonImage);
        slotCards.push(`<div
          class="lob-slot-card filled${isSel ? " selected" : ""}${chEligible ? "" : " is-town-only"}"
          data-select-uid="${ch.uid}"
          role="button"
          tabindex="0"
          aria-pressed="${isSel}"
          style="--char-accent:${chSc?.accent ?? tpl.accent};"
        >
          <div class="lob-slot-art">
            <img src="${baseUrl}/${portraitPath}" alt="${escapeHtml(ch.nickname)}" />
          </div>
          <div class="lob-slot-meta">
            <div class="lob-slot-top">
              <span class="lob-slot-nick">${escapeHtml(ch.nickname)}</span>
              <span class="lob-slot-lv">Lv.${ch.level}</span>
            </div>
            <div class="lob-slot-sub">${escapeHtml(ch.classTitle)} · ${escapeHtml(tpl.name)}</div>
            <div class="lob-slot-loc">${chEligible ? `⚔ ${escapeHtml(ch.location)} · All Skills` : `🔒 Visuals Only · No Combat / PvP`}</div>
          </div>
          <button type="button" class="lob-slot-del" data-delete-uid="${ch.uid}" title="Delete ${escapeHtml(ch.nickname)}" aria-label="Delete ${escapeHtml(ch.nickname)}">🗑</button>
        </div>`);
      } else {
        slotCards.push(`<button type="button" class="lob-slot-card empty" data-action="go-create">
          <span class="lob-empty-plus">＋</span>
          <span class="lob-empty-lbl">Create Lv.${PVP_START_LEVEL} 2nd-Class Fighter</span>
        </button>`);
      }
    }

    chromeEl.innerHTML = `
      <header class="lob-topbar">
        <div class="lob-brand">
          <span class="lob-logo-pill">HEAV3NS PvP</span>
          <div>
            <div class="lob-title">CHARACTER SELECT</div>
            <div class="lob-sub">Lv.${PVP_START_LEVEL} Instant · 5 PvP Fighters · 3 Town Showcase Heroes (EM / IP / CN)</div>
          </div>
        </div>
        <div class="lob-top-actions">
          <button type="button" class="lob-nav-btn accent" data-action="go-create" ${state.roster.length >= MAX_CHARACTER_SLOTS ? "disabled" : ""}>
            ＋ Create 2nd-Class Fighter
          </button>
          <button type="button" class="lob-srv-pill ${statusCls}" data-action="open-server">
            ● PvP Arena · ${statusLabel}
          </button>
        </div>
      </header>

      ${feedbackHtml}

      <div class="lob-select-grid">
        <div class="lob-stage-hud select-mode">
          ${
            sel
              ? `<div class="lob-stage-badge" style="--char-accent:${selAccent};">
                  <span class="lob-badge-lv">Lv.${sel.level}</span>
                  <div>
                    <div class="lob-badge-name">${escapeHtml(sel.nickname)}</div>
                    <div class="lob-badge-class">${escapeHtml(sel.classTitle)} · ${escapeHtml(activeTpl.name)} · ${selEligible ? "PvP Arena Ready" : "🔒 Visuals Only (Z/X, Skills & PvP Disabled)"}</div>
                  </div>
                </div>`
              : ""
          }
          <div class="lob-stage-controls">
            <button type="button" class="lob-pose-btn" data-action="play-pose">🎬 Ready Pose</button>
            <span class="lob-drag-hint">↔ Drag to Rotate 360°</span>
          </div>
        </div>

        <aside class="lob-select-panel" aria-label="Character Roster">
          <div class="lob-panel-head">
            <span>MY PVP ROSTER (${state.roster.length} / ${MAX_CHARACTER_SLOTS})</span>
          </div>
          <div class="lob-slot-list">${slotCards.join("")}</div>
          <div class="lob-select-footer">
            <button type="button" class="lob-cta-primary start" data-action="start-game" ${!sel || enteringWorld ? "disabled" : ""}>
              ${
                enteringWorld
                  ? `Entering Ruben Village as ${escapeHtml(sel?.nickname ?? "Hero")}...`
                  : selEligible
                    ? `⚔ Enter World &amp; PvP${sel ? ` — ${escapeHtml(sel.nickname)}` : ""}`
                    : `🏘 Enter Ruben Village (Visuals Only)${sel ? ` — ${escapeHtml(sel.nickname)}` : ""}`
              }
            </button>
            <button type="button" class="lob-cta-sec" data-action="go-create" ${enteringWorld || state.roster.length >= MAX_CHARACTER_SLOTS ? "disabled" : ""}>
              ＋ Create Lv.${PVP_START_LEVEL} 2nd-Class Fighter
            </button>
          </div>
        </aside>
      </div>
    `;
  }

  // Bind declarative event handlers
  const nickInput = chromeEl.querySelector<HTMLInputElement>("#lobby-nick-input");
  if (nickInput) {
    if (focusedNick) {
      nickInput.focus();
      if (caretStart !== null && caretEnd !== null) {
        nickInput.setSelectionRange(caretStart, caretEnd);
      }
    }
    nickInput.oninput = () => actions.onNicknameInput(nickInput.value);
    nickInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        actions.onConfirmCreate();
      }
    };
  }

  chromeEl.querySelectorAll<HTMLButtonElement>("[data-pick-char]").forEach((btn) => {
    btn.onclick = () => actions.onSelectCreateTemplate(btn.dataset.pickChar ?? "elsword");
  });
  chromeEl.querySelectorAll<HTMLButtonElement>("[data-pick-second-class]").forEach((btn) => {
    btn.onclick = () => actions.onSelectSecondClass(btn.dataset.pickSecondClass ?? "");
  });

  // Show-Don't-Tell interactive pedagogy: hovering/tapping a signature skill pulses its Arena Range Band zone!
  const setActiveZone = (zone: string | null) => {
    chromeEl.querySelectorAll<SVGElement>("[data-zone-col]").forEach((col) => {
      col.classList.toggle("pulse-zone", zone !== null && col.dataset.zoneCol === zone);
    });
    chromeEl.querySelectorAll<HTMLButtonElement>("[data-kit-zone]").forEach((tile) => {
      tile.classList.toggle("active-zone", zone !== null && tile.dataset.kitZone === zone);
    });
  };
  chromeEl.querySelectorAll<HTMLButtonElement>("[data-kit-zone]").forEach((tile) => {
    const z = tile.dataset.kitZone ?? null;
    tile.onmouseenter = () => setActiveZone(z);
    tile.onmouseleave = () => setActiveZone(null);
    tile.onclick = () => {
      const already = tile.classList.contains("active-zone");
      setActiveZone(already ? null : z);
    };
  });

  chromeEl.querySelectorAll<HTMLElement>("[data-select-uid]").forEach((card) => {
    const uid = card.dataset.selectUid ?? "";
    card.onclick = (e) => {
      if ((e.target as HTMLElement).closest("[data-delete-uid]")) return;
      actions.onSelectRosterChar(uid);
    };
    card.ondblclick = (e) => {
      if ((e.target as HTMLElement).closest("[data-delete-uid]")) return;
      const ch = state.selectCharacter(uid);
      if (ch) actions.onStartGame(ch);
    };
    card.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        actions.onSelectRosterChar(uid);
      }
    };
  });
  chromeEl.querySelectorAll<HTMLButtonElement>("[data-delete-uid]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onDeleteRosterChar(btn.dataset.deleteUid ?? "");
    };
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="go-create"]').forEach((el) => {
    el.onclick = () => actions.onOpenCreateLobby();
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="go-select"]').forEach((el) => {
    el.onclick = () => actions.onOpenSelectScreen();
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="confirm-create"]').forEach((el) => {
    el.onclick = () => actions.onConfirmCreate();
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="play-pose"]').forEach((el) => {
    el.onclick = () => actions.onPlayReadyPose();
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="start-game"]').forEach((el) => {
    el.onclick = () => {
      const sel = state.getSelectedCharacter();
      if (sel) actions.onStartGame(sel);
    };
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="open-server"]').forEach((el) => {
    el.onclick = () => actions.onOpenServerModal();
  });
}

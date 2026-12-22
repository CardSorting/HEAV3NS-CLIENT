/**
 * Modern Anime / Gacha Character Select & 2nd-Class Creation Renderer (`lobbyRenderer.ts`).
 *
 * Inspired by Zenless Zone Zero, Wuthering Waves, and Honkai: Star Rail:
 *   - Full-bleed unobstructed 3D Hero Stage (`.lob-stage-viewport`) mathematically framed via
 *     exact `camera.setViewOffset` so zero chrome ever clips head, weapons, or pedestal.
 *   - Editorial bottom-left hero typography + 1-tap Ready Pose trigger (zero stacked pill clutter).
 *   - Character Select:
 *       * Mobile Portrait: compact bottom gacha portrait strip + `+ NEW` slot + flagship Enter CTA
 *       * Mobile Landscape: true side-by-side 56/44 split with 3×2 gacha portrait grid (zero scroll trap)
 *       * Desktop: sweeping 3D showcase + sleek frosted right 2×3 gacha portrait deck + Enter CTA
 *   - Character Create:
 *       * Mobile Portrait & Landscape: horizontal 8-hero portrait strip + `✦ Create` / `📊 Combat Kit`
 *         2-tab bottom/side sheet so Nickname & Create CTA are ALWAYS above the fold with zero scrolling.
 *       * Desktop: 3-column showcase with full Show-Don't-Tell PvP pedagogy deck.
 */
import { isCharacterPvpEligible } from "../characters/heroes/index.ts";
import {
  getClassDisplayName,
  getClassShortCode,
  getHeroDisplayName,
  getHeroLobbyBackdropUrl,
  getHeroPortraitUrl,
  sanitizeBrandText,
} from "../branding/brandIdentity.ts";
import { resolveEffectivePvpEligible } from "../releaseConfig.ts";
import { bindDragScroll } from "../ui/touchDragScroll.ts";
import { MAX_CHARACTER_SLOTS, PVP_START_LEVEL, type LobbyState } from "./lobbyState.ts";
import type {
  LobbyCharacterTemplate,
  LobbySecondClassSpec,
  SavedLobbyCharacter,
} from "./types.ts";

export type LobbyCreateMobileTab = "create" | "kit";

export interface LobbyDomActions {
  onSelectCreateTemplate: (charId: string) => void;
  onSelectSecondClass: (secondClassId: string) => void;
  onSelectCreateMobileTab: (tab: LobbyCreateMobileTab) => void;
  onNicknameInput: (value: string) => void;
  onConfirmCreate: () => void;
  onOpenCreateLobby: () => void;
  onOpenSelectScreen: () => void;
  onSelectRosterChar: (uid: string) => void;
  onDeleteRosterChar: (uid: string) => void;
  onPlayReadyPose: () => void;
  onToggleOutfitPreview?: () => void;
  onStartGame: (char: SavedLobbyCharacter) => void;
  onOpenServerModal: () => void;
}

export interface LobbyOutfitBadgeState {
  enabled: boolean;
  label: string;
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
      // Place numeric value cleanly inside tall bars OR safely above short bars so it NEVER collides with baseline y=58
      const valY = h >= 18 ? y + 13 : Math.max(22, y - 4);
      return `<g class="lob-zone-col" data-zone-col="${z.key}">
        <rect x="${z.x}" y="12" width="68" height="46" rx="6" fill="rgba(255,255,255,0.035)" stroke="rgba(255,255,255,0.09)" stroke-width="1" />
        <rect class="lob-zone-fill" x="${z.x + 3}" y="${y}" width="62" height="${h}" rx="4" fill="${sc.accent}" fill-opacity="${op}" />
        <text x="${z.x + 34}" y="71" text-anchor="middle" class="lob-svg-lbl">${z.label}</text>
        <text x="${z.x + 34}" y="${valY}" text-anchor="middle" class="lob-svg-val">${z.val}</text>
      </g>`;
    })
    .join("");

  const dominantX =
    cVal >= mVal && cVal >= lVal ? 90 : mVal >= lVal ? 166 : 242;

  return `<svg class="lob-arena-svg" viewBox="0 0 320 82" role="img" aria-label="2.5D Arena Range Band">
    <line x1="16" y1="58" x2="304" y2="58" stroke="rgba(254,240,138,0.38)" stroke-width="1.5" stroke-dasharray="4 3" />
    <g transform="translate(26, 34)">
      <circle cx="0" cy="-10" r="6.5" fill="${sc.accent}" />
      <path d="M-8,12 C-8,1 8,1 8,12 L5,23 L-5,23 Z" fill="${sc.accent}" fill-opacity="0.88" />
      <text x="0" y="37" text-anchor="middle" class="lob-svg-you">YOU</text>
    </g>
    ${zoneBars}
    <circle cx="${dominantX}" cy="58" r="4.5" fill="#fef08a" stroke="#0b1222" stroke-width="1.5" />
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
 * Updates the lobby UI chrome around the persistent full-bleed 3D `<canvas id="lobby-stage-canvas">`
 * without destroying/recreating the WebGL context on clicks or typing.
 */
export function renderLobbyChrome(
  chromeEl: HTMLElement,
  bgImgEl: HTMLImageElement,
  state: LobbyState,
  baseUrl: string,
  serverStatus: "disconnected" | "connecting" | "online",
  actions: LobbyDomActions,
  enteringWorld = false,
  createMobileTab: LobbyCreateMobileTab = "create",
  outfitState: LobbyOutfitBadgeState = { enabled: true, label: "" }
): void {
  const outfitEnabled = outfitState.enabled;
  const outfitLabel = outfitState.label;
  const activeTpl: LobbyCharacterTemplate = state.getActivePreviewTemplate();
  const desiredBg = getHeroLobbyBackdropUrl(activeTpl.id);
  if (desiredBg && bgImgEl.getAttribute("src") !== desiredBg) {
    bgImgEl.setAttribute("src", desiredBg);
  }

  // Preserve nickname input focus & caret across updates
  const focusedNick = document.activeElement?.id === "lobby-nick-input";
  const caretStart = focusedNick ? (document.activeElement as HTMLInputElement).selectionStart : null;
  const caretEnd = focusedNick ? (document.activeElement as HTMLInputElement).selectionEnd : null;

  const prevStripScroll =
    chromeEl.querySelector<HTMLElement>(".lob-gacha-strip, .lob-pick-list")?.scrollLeft ?? 0;

  const statusLabel =
    serverStatus === "online" ? "ONLINE" : serverStatus === "connecting" ? "SYNC" : "LOCAL";
  const statusCls =
    serverStatus === "online" ? "ok" : serverStatus === "connecting" ? "warn" : "local";

  const feedbackHtml = state.feedbackMessage
    ? `<div class="lob-feedback ${state.feedbackKind}" role="status" aria-live="polite">${escapeHtml(sanitizeBrandText(state.feedbackMessage))}</div>`
    : "";

  if (state.screen === "create") {
    const secondClasses = state.getSecondClasses(activeTpl.id);
    const activeSc = state.getActiveCreateSecondClass() ?? secondClasses[0] ?? null;
    const accent = activeSc?.accent ?? activeTpl.accent;

    const rosterButtons = state.manifest.characters
      .map((c) => {
        const active = c.id === activeTpl.id;
        const cSc = c.secondClasses?.[0];
        const heroDisplayName = getHeroDisplayName(c.id, c.name);
        const classDisplaySub = cSc ? getClassDisplayName(cSc.id, cSc.name) : c.weaponLabel;
        const portrait = cSc?.cutinImage ?? (active && c.buttonOverImage ? c.buttonOverImage : c.buttonImage);
        const bespokePortrait = getHeroPortraitUrl(c.id);
        return `<button
          type="button"
          class="lob-char-pick${active ? " active" : ""}"
          data-pick-char="${c.id}"
          style="--char-accent:${cSc?.accent ?? c.accent};"
          aria-pressed="${active}"
        >
          <div class="lob-pick-art">
            <img src="${bespokePortrait}" data-fallback-src="${baseUrl}/${portrait}" onerror="if(this.dataset.fallbackSrc){this.src=this.dataset.fallbackSrc;this.dataset.fallbackSrc='';}" alt="${escapeHtml(heroDisplayName)}" />
          </div>
          <div class="lob-pick-meta">
            <span class="lob-pick-name">${escapeHtml(heroDisplayName)}</span>
            <span class="lob-pick-sub">${escapeHtml(classDisplaySub)}</span>
          </div>
        </button>`;
      })
      .join("");

    const secondClassArrayHtml =
      secondClasses.length > 1
        ? `<div class="lob-sc-array-row">
            ${secondClasses
              .map((sc) => {
                const isSel = activeSc?.id === sc.id;
                const scDisplayName = getClassDisplayName(sc.id, sc.name);
                const scShort = getClassShortCode(sc.id, sc.shortCode);
                return `<button
                  type="button"
                  class="lob-sc-card${isSel ? " active" : ""}"
                  data-pick-second-class="${sc.id}"
                  style="--sc-accent:${sc.accent};"
                  aria-pressed="${isSel}"
                >
                  <div class="lob-sc-art">
                    <img src="${baseUrl}/${sc.cutinImage}" alt="${escapeHtml(scDisplayName)}" />
                    <span class="lob-sc-code">${escapeHtml(scShort)}</span>
                  </div>
                  <div class="lob-sc-body">
                    <span class="lob-sc-name">${escapeHtml(scDisplayName)}</span>
                    <span class="lob-sc-arch">${escapeHtml(sc.archetype)}</span>
                  </div>
                  ${renderMiniRangeFingerprint(sc.rangeZones, sc.accent)}
                </button>`;
              })
              .join("")}
          </div>`
        : "";

    const loopStripHtml = activeSc
      ? `<div class="lob-loop-strip" style="--sc-accent:${accent};">
          ${activeSc.gameplanLoop
            .map(
              (step, idx) =>
                `<span class="lob-loop-node"><i>${idx + 1}</i>${escapeHtml(step)}</span>${
                  idx < activeSc.gameplanLoop.length - 1
                    ? `<span class="lob-loop-arrow" aria-hidden="true">›</span>`
                    : ""
                }`
            )
            .join("")}
        </div>`
      : "";

    const activeHeroName = getHeroDisplayName(activeTpl.id, activeTpl.name);
    const activeScDisplayName = activeSc ? getClassDisplayName(activeSc.id, activeSc.name) : activeHeroName;
    const activeScShort = activeSc ? getClassShortCode(activeSc.id, activeSc.shortCode) : activeHeroName;

    const pedagogyDetailHtml = activeSc
      ? `
          <div class="lob-sc-hero-banner" style="--sc-accent:${accent};">
            <img class="lob-sc-banner-art" src="${baseUrl}/${activeSc.cutinImage}" alt="${escapeHtml(activeScDisplayName)}" />
            <div class="lob-sc-banner-scrim"></div>
            <div class="lob-sc-banner-meta">
              <div class="lob-sc-banner-badges">
                <span class="lob-pill pvp-lv">Lv.${PVP_START_LEVEL}</span>
                <span class="lob-pill arch">${escapeHtml(activeSc.archetype)}</span>
              </div>
              <div class="lob-info-name">${escapeHtml(activeScDisplayName)}</div>
            </div>
          </div>

          ${loopStripHtml}

          <div class="lob-ped-block">
            <div class="lob-ped-head">
              <span class="lob-section-lbl">2.5D ARENA SWEET-SPOT</span>
              <span class="lob-ped-hint">Tap skill to pulse</span>
            </div>
            ${renderArenaRangeSvg(activeSc)}
          </div>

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
              <span class="lob-section-lbl" style="margin-top:5px;">KEY KIT</span>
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

    const quickCreateKitHtml = activeSc
      ? `<div class="lob-create-quick-summary">
          ${loopStripHtml}
          <div class="lob-quick-kit-row">
            ${activeSc.kitPreview
              .map(
                (kp) => `<div class="lob-quick-kit-chip" title="${escapeHtml(kp.name)}">
                  <img src="${baseUrl}/${kp.icon}" alt="${escapeHtml(kp.name)}" />
                  <span>${escapeHtml(kp.role)}</span>
                </div>`
              )
              .join("")}
          </div>
        </div>`
      : "";

    chromeEl.innerHTML = `
      <header class="lob-topbar">
        <div class="lob-brand">
          <span class="lob-logo-pill">HEAV3NS</span>
          <span class="lob-title">NEW FIGHTER</span>
        </div>
        <div class="lob-top-actions">
          ${
            state.roster.length > 0
              ? `<button type="button" class="lob-nav-btn" data-action="go-select">← Roster (${state.roster.length}/${MAX_CHARACTER_SLOTS})</button>`
              : ""
          }
          <button type="button" class="lob-srv-pill ${statusCls}" data-action="open-server">
            ● ${statusLabel}
          </button>
        </div>
      </header>

      ${feedbackHtml}

      <div class="lob-create-grid lob-tab-${createMobileTab}">
        <aside class="lob-roster-rail" aria-label="Playable Heroes">
          <div class="lob-panel-head">HEROES (${state.manifest.characters.length})</div>
          <div class="lob-pick-list">${rosterButtons}</div>
        </aside>

        <div class="lob-stage-viewport" data-stage-viewport="1">
          <div class="lob-hero-identity" style="--char-accent:${accent};">
            <div class="lob-id-kicker">
              <span class="lob-id-lv">LV.${PVP_START_LEVEL}</span>
              <span class="lob-id-class">${escapeHtml(activeSc?.archetype ?? activeTpl.weaponLabel)}</span>
            </div>
            <div class="lob-id-row">
              <div class="lob-id-name">${escapeHtml(activeScDisplayName)}</div>
              <button type="button" class="lob-pose-fab" data-action="play-pose" title="Play Ready Pose" aria-label="Play Ready Pose">🎬</button>
              <button type="button" class="lob-outfit-fab${outfitEnabled ? " active" : ""}" data-action="toggle-outfit" aria-pressed="${outfitEnabled}" title="${outfitEnabled ? "Switch to Base Armor Look" : "Preview Curated Starter Fashion"}" aria-label="${outfitEnabled ? "Switch to Base Armor Look" : "Preview Curated Starter Fashion"}">👗</button>
            </div>
            <div class="lob-id-sub">${escapeHtml(activeHeroName)}${outfitLabel ? ` · <span class="lob-outfit-tag">✦ ${escapeHtml(outfitLabel)}</span>` : ""} · Instant All-Skills Unlocked</div>
          </div>
          <span class="lob-spin-hint" aria-hidden="true">↔ 360°</span>
        </div>

        <aside class="lob-info-card lob-pedagogy-card" aria-label="2nd Class Visual Pedagogy and Creation" style="--char-accent:${accent};">
          <div class="lob-mob-create-tabs" role="tablist" aria-label="Creation Tabs">
            <button type="button" class="lob-mtab${createMobileTab === "create" ? " active" : ""}" data-create-tab="create" role="tab" aria-selected="${createMobileTab === "create"}">✦ Create</button>
            <button type="button" class="lob-mtab${createMobileTab === "kit" ? " active" : ""}" data-create-tab="kit" role="tab" aria-selected="${createMobileTab === "kit"}">📊 Combat Kit</button>
          </div>

          <div class="lob-ped-scroll">
            ${pedagogyDetailHtml}
          </div>

          <div class="lob-create-form">
            ${secondClassArrayHtml}
            ${quickCreateKitHtml}
            <div class="lob-form-row">
              <input
                id="lobby-nick-input"
                type="text"
                maxlength="12"
                autocomplete="off"
                class="lob-nick-input"
                value="${escapeHtml(state.nicknameDraft)}"
                placeholder="Fighter nickname (2–12 chars)..."
                aria-label="Fighter nickname"
              />
              <button type="button" class="lob-cta-primary" data-action="confirm-create">
                ⚔ Create ${escapeHtml(activeScShort)}
              </button>
            </div>
          </div>
        </aside>
      </div>
    `;
  } else {
    // Flagship Modern Anime/Gacha Character Select Screen
    const sel = state.getSelectedCharacter();
    const selSc = state.getSelectedSecondClass();
    const selAccent = selSc?.accent ?? activeTpl.accent;
    const selEligible = sel
      ? resolveEffectivePvpEligible(isCharacterPvpEligible(sel.characterId, sel.secondClassId))
      : false;

    const gachaCards: string[] = [];
    for (let i = 0; i < state.roster.length; i++) {
      const ch = state.roster[i];
      const tpl = state.getTemplate(ch.characterId) ?? activeTpl;
      const chSc = state.getSecondClass(ch.characterId, ch.secondClassId);
      const isSel = sel?.uid === ch.uid;
      const portraitPath =
        ch.cutinImage ??
        chSc?.cutinImage ??
        (isSel && tpl.buttonOverImage ? tpl.buttonOverImage : tpl.buttonImage);
      const bespokePortrait = getHeroPortraitUrl(ch.characterId);
      const cardAccent = chSc?.accent ?? tpl.accent;

      const chDisplayNick = sanitizeBrandText(ch.nickname);
      const chDisplayShort = chSc ? getClassShortCode(chSc.id, chSc.shortCode) : getClassDisplayName(ch.classTitle);

      gachaCards.push(`<div
        class="lob-gacha-card filled${isSel ? " selected" : ""}"
        data-select-uid="${ch.uid}"
        role="button"
        tabindex="0"
        aria-pressed="${isSel}"
        style="--char-accent:${cardAccent};"
      >
        <img class="lob-gc-art" src="${bespokePortrait}" data-fallback-src="${baseUrl}/${portraitPath}" onerror="if(this.dataset.fallbackSrc){this.src=this.dataset.fallbackSrc;this.dataset.fallbackSrc='';}" alt="${escapeHtml(chDisplayNick)}" />
        <div class="lob-gc-scrim"></div>
        <span class="lob-gc-lv">Lv.${ch.level}</span>
        ${
          isSel
            ? `<button type="button" class="lob-gc-del" data-delete-uid="${ch.uid}" title="Delete ${escapeHtml(chDisplayNick)}" aria-label="Delete ${escapeHtml(chDisplayNick)}">✕</button>`
            : ""
        }
        <div class="lob-gc-foot">
          <div class="lob-gc-nick">${escapeHtml(chDisplayNick)}</div>
          <div class="lob-gc-cls">${escapeHtml(chDisplayShort)}</div>
        </div>
      </div>`);
    }

    if (state.roster.length < MAX_CHARACTER_SLOTS) {
      gachaCards.push(`<button
        type="button"
        class="lob-gacha-card add-slot"
        data-action="go-create"
        aria-label="Create new Lv.${PVP_START_LEVEL} 2nd-class fighter"
      >
        <span class="lob-gc-plus">＋</span>
        <span class="lob-gc-add-lbl">NEW</span>
      </button>`);
    }

    const enterLabel = enteringWorld
      ? `ENTERING WORLD...`
      : selEligible
        ? `⚔ ENTER WORLD`
        : `🏘 ENTER VILLAGE`;

    const selDisplayNick = sel ? sanitizeBrandText(sel.nickname) : "";
    const selDisplayClass = sel ? getClassDisplayName(sel.secondClassId ?? sel.classTitle, sel.classTitle) : "";
    const selHeroName = getHeroDisplayName(activeTpl.id, activeTpl.name);

    chromeEl.innerHTML = `
      <header class="lob-topbar">
        <div class="lob-brand">
          <span class="lob-logo-pill">HEAV3NS</span>
          <span class="lob-title">CHARACTER SELECT</span>
        </div>
        <div class="lob-top-actions">
          <button type="button" class="lob-srv-pill ${statusCls}" data-action="open-server">
            ● ${statusLabel}
          </button>
        </div>
      </header>

      ${feedbackHtml}

      <div class="lob-select-grid">
        <div class="lob-stage-viewport" data-stage-viewport="1">
          ${
            sel
              ? `<div class="lob-hero-identity" style="--char-accent:${selAccent};">
                  <div class="lob-id-kicker">
                    <span class="lob-id-lv">LV.${sel.level}</span>
                    <span class="lob-id-class">${escapeHtml(selDisplayClass)}</span>
                  </div>
                  <div class="lob-id-row">
                    <div class="lob-id-name">${escapeHtml(selDisplayNick)}</div>
                    <button type="button" class="lob-pose-fab" data-action="play-pose" title="Play Ready Pose" aria-label="Play Ready Pose">🎬</button>
                    <button type="button" class="lob-outfit-fab${outfitEnabled ? " active" : ""}" data-action="toggle-outfit" aria-pressed="${outfitEnabled}" title="${outfitEnabled ? "Switch to Base Armor Look" : "Show Equipped Wardrobe"}" aria-label="${outfitEnabled ? "Switch to Base Armor Look" : "Show Equipped Wardrobe"}">👗</button>
                  </div>
                  <div class="lob-id-sub">${escapeHtml(selHeroName)}${outfitLabel ? ` · <span class="lob-outfit-tag">✦ ${escapeHtml(outfitLabel)}</span>` : ""} · ${selEligible ? "⚔ PvP Arena &amp; Astralyn Realms" : "🏘 Astralyn Realms"}</div>
                </div>`
              : ""
          }
          <span class="lob-spin-hint" aria-hidden="true">↔ 360°</span>
        </div>

        <aside class="lob-select-dock" aria-label="Character Roster">
          <div class="lob-dock-head">
            <span class="lob-dock-title">ROSTER</span>
            <div class="lob-dock-head-right">
              ${
                state.roster.length < MAX_CHARACTER_SLOTS
                  ? `<button type="button" class="lob-dock-new-btn" data-action="go-create" aria-label="Create new character">＋ New</button>`
                  : ""
              }
              <span class="lob-dock-count">${state.roster.length} / ${MAX_CHARACTER_SLOTS}</span>
            </div>
          </div>
          <div class="lob-gacha-strip">${gachaCards.join("")}</div>
          <div class="lob-dock-cta">
            <button type="button" class="lob-cta-primary start" data-action="start-game" ${!sel || enteringWorld ? "disabled" : ""}>
              <span>${enterLabel}</span>
              ${sel && !enteringWorld ? `<em class="lob-cta-who">${escapeHtml(selDisplayNick)}</em>` : ""}
            </button>
          </div>
        </aside>
      </div>
    `;
  }

  // Restore scroll position on portrait strips & bind smooth drag-to-scroll on active axis
  const newStrip = chromeEl.querySelector<HTMLElement>(".lob-gacha-strip, .lob-pick-list");
  if (newStrip) {
    const isVertical = newStrip.scrollHeight > newStrip.clientHeight + 4;
    if (prevStripScroll > 0 && !isVertical) newStrip.scrollLeft = prevStripScroll;
    bindDragScroll(newStrip, isVertical ? "y" : "x");
  }
  const pedScroll = chromeEl.querySelector<HTMLElement>(".lob-ped-scroll");
  if (pedScroll) bindDragScroll(pedScroll, "y");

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
  chromeEl.querySelectorAll<HTMLButtonElement>("[data-create-tab]").forEach((btn) => {
    btn.onclick = () =>
      actions.onSelectCreateMobileTab(
        (btn.dataset.createTab === "kit" ? "kit" : "create") as LobbyCreateMobileTab
      );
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
  chromeEl.querySelectorAll<HTMLElement>('[data-action="toggle-outfit"]').forEach((el) => {
    el.onclick = () => actions.onToggleOutfitPreview?.();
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

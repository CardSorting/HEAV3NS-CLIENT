/**
 * AAA Anime / Gacha Panoramic Character Select & 2nd-Class Creation Renderer (`lobbyRenderer.ts`).
 *
 * Inspired by Zenless Zone Zero, Wuthering Waves, and Honkai: Star Rail:
 *   - Strictly Landscape-First across all viewports (mobile landscape, tablet, laptop, desktop, ultrawide/4K).
 *   - Character Select puts the LIVE 3D Hero Stage front-and-center with flanking `‹`/`›` switchers,
 *     a translucent right-side High-Octane Hero Demo Dossier (2nd-job Cut-In, 3-step combat loop,
 *     animated combat power bars, interactive signature skill trio, and primary Enter/Recruit CTA),
 *     and a ZERO-SCROLL Panoramic Bottom Dock of LARGE AAA Gacha Portrait Icons!
 *   - Dual instant-switch dock modes (`My Roster` with 8-per-page zero-scroll pagination + `All 8 Heroes`
 *     live showcase) so players can audition every hero in the game at high octane with zero scrolling.
 *   - Character Creation displays all 8 heroes simultaneously (zero scrolling) with live inline
 *     nickname validation, Astralyn lore name randomizer, and Show-Don't-Tell PvP pedagogy.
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
import {
  MAX_CHARACTER_SLOTS,
  PVP_START_LEVEL,
  validateNickname,
  type LobbyState,
} from "./lobbyState.ts";
import type {
  LobbyCharacterTemplate,
  LobbySecondClassSpec,
  SavedLobbyCharacter,
} from "./types.ts";

export type LobbyCreateMobileTab = "create" | "kit";
export type LobbySelectDockTab = "roster" | "heroes";
export type LobbyCameraZoomMode = "full" | "closeup";

export const ROSTER_PAGE_SIZE = 8;

export interface LobbyActiveSkillDemo {
  name: string;
  role: string;
  zone: "close" | "mid" | "long";
  icon: string;
  seq: number;
}

export interface LobbyDomActions {
  onSelectCreateTemplate: (charId: string) => void;
  onSelectSecondClass: (secondClassId: string) => void;
  onSelectCreateMobileTab: (tab: LobbyCreateMobileTab) => void;
  onNicknameInput: (value: string) => void;
  onRandomizeNickname?: () => void;
  onConfirmCreate: () => void;
  onOpenCreateLobby: (heroId?: string) => void;
  onOpenSelectScreen: () => void;
  onSelectRosterChar: (uid: string) => void;
  onPreviewHeroInSelect?: (heroId: string) => void;
  onSelectDockTab?: (tab: LobbySelectDockTab) => void;
  onStepRosterPage?: (delta: -1 | 1) => void;
  onStepShowcaseItem?: (delta: -1 | 1) => void;
  onRequestDeleteRosterChar?: (uid: string) => void;
  onCancelDeleteRosterChar?: () => void;
  onDeleteRosterChar: (uid: string) => void;
  onPlayReadyPose: () => void;
  onTriggerSkillDemo?: (skillIdx: number) => void;
  onOpenQuickRecruit?: (heroId: string) => void;
  onCancelQuickRecruit?: () => void;
  onConfirmQuickRecruit?: (heroId: string, nickname: string) => void;
  onRetryStageLoad?: () => void;
  onToggleCameraZoom?: () => void;
  onToggleOutfitPreview?: () => void;
  onStartGame: (char: SavedLobbyCharacter) => void;
}

export interface LobbyOutfitBadgeState {
  enabled: boolean;
  label: string;
}

export interface LobbySelectUiState {
  dockTab: LobbySelectDockTab;
  rosterPage: number;
  previewHeroId: string | null;
  cameraZoom: LobbyCameraZoomMode;
  transitionSeq: number;
  activeSkillDemo: LobbyActiveSkillDemo | null;
  quickRecruitHeroId: string | null;
  stageLoading: boolean;
  stageError: string | null;
}

const DEFAULT_SELECT_UI: LobbySelectUiState = {
  dockTab: "roster",
  rosterPage: 0,
  previewHeroId: null,
  cameraZoom: "full",
  transitionSeq: 0,
  activeSkillDemo: null,
  quickRecruitHeroId: null,
  stageLoading: false,
  stageError: null,
};

const SVG_ICONS = {
  back: `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5"/></svg>`,
  chevLeft: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>`,
  chevRight: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>`,
  plus: `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg>`,
  plusLg: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  play: `<svg viewBox="0 0 20 20" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M6.2 4.6a1 1 0 0 1 1.5-.86l8.2 5.4a1 1 0 0 1 0 1.72l-8.2 5.4a1 1 0 0 1-1.5-.86V4.6Z"/></svg>`,
  camera: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9.2" cy="9.2" r="5"/><path d="m16.5 16.5-3.4-3.4"/><path d="M9.2 7v4.4M7 9.2h4.4"/></svg>`,
  cameraOut: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9.2" cy="9.2" r="5"/><path d="m16.5 16.5-3.4-3.4"/><path d="M7 9.2h4.4"/></svg>`,
  wardrobe: `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 4.5a2.5 2.5 0 0 0 5 0"/><path d="M7.5 4.5 4 7l1.8 2.8L7 9v7h6V9l1.2.8L16 7l-3.5-2.5"/></svg>`,
  trash: `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 6h11M8 6V4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V6m-6.2 0 .7 9.6a1 1 0 0 0 1 .9h5a1 1 0 0 0 1-.9L14.2 6"/></svg>`,
  sword: `<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14.8 3.2 2 2-7.8 7.8-2.6.6.6-2.6 7.8-7.8Z"/><path d="m5.5 11.5 3 3M3.5 16.5l2.5-2.5"/></svg>`,
  village: `<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 9.5 10 4l6.5 5.5"/><path d="M5.5 8.5v7.5h9V8.5"/><path d="M8.5 16v-4h3v4"/></svg>`,
  spark: `<svg viewBox="0 0 20 20" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M10 2.2 12 8l5.8 2-5.8 2-2 5.8-2-5.8L2.2 10 8 8l2-5.8Z"/></svg>`,
  chart: `<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15.5h12M6.5 15.5v-5M10 15.5v-9M13.5 15.5v-7"/></svg>`,
  dice: `<svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="13" height="13" rx="2.5"/><circle cx="7.3" cy="7.3" r="1" fill="currentColor" stroke="none"/><circle cx="12.7" cy="7.3" r="1" fill="currentColor" stroke="none"/><circle cx="10" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="7.3" cy="12.7" r="1" fill="currentColor" stroke="none"/><circle cx="12.7" cy="12.7" r="1" fill="currentColor" stroke="none"/></svg>`,
  spin: `<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 10a6 6 0 1 1-1.7-4.2"/><path d="M16 4.2v3.3h-3.3"/></svg>`,
  users: `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="7" r="2.8"/><path d="M2.8 16c.5-2.6 2.3-4 4.7-4s4.2 1.4 4.7 4"/><circle cx="13.8" cy="7.8" r="2.2"/><path d="M13.5 12.2c1.8.2 3.2 1.3 3.7 3.8"/></svg>`,
  grid: `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="5.5" height="5.5" rx="1.2"/><rect x="11.5" y="3" width="5.5" height="5.5" rx="1.2"/><rect x="3" y="11.5" width="5.5" height="5.5" rx="1.2"/><rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1.2"/></svg>`,
} as const;

const LORE_NAME_POOL: Readonly<Record<string, readonly string[]>> = {
  elsword: ["Vaelion", "Solcrest", "Dawnblade", "Aurelius", "Sunveil", "Radiant"],
  aisha: ["Lyris", "Starweaver", "Astria", "Celestia", "Vespera", "Lumira"],
  rena: ["Sylvara", "Galewing", "Zephyra", "Verdant", "Windveil", "Briar"],
  raven: ["Kaelen", "Duskedge", "Noctis", "Umbra", "Ashen", "Cinder"],
  eve: ["Seraphis", "Aetheria", "Halcyon", "Valkyra", "Oriana", "Nova"],
  chung: ["Orindel", "Aegis", "Bastion", "Valiant", "Citadel", "Ward"],
  ara: ["Hanabi", "Lotus", "Kitsune", "Soraia", "Sakura", "Mirai"],
  elesis: ["Astrida", "Crimson", "Valerie", "Pyra", "Ignis", "Flare"],
};

/**
 * Deterministically picks a unique, valid (2-12 char) Astralyn fighter nickname
 * tailored to the chosen hero while avoiding every name already in the roster.
 */
export function generateAstralynNickname(
  heroId: string,
  existingRoster: readonly SavedLobbyCharacter[],
  seed = Date.now()
): string {
  const pool = LORE_NAME_POOL[heroId] ?? LORE_NAME_POOL.elsword;
  const taken = new Set(existingRoster.map((c) => c.nickname.toLowerCase()));
  const start = Math.abs(Math.floor(seed)) % pool.length;
  for (let i = 0; i < pool.length; i++) {
    const candidate = pool[(start + i) % pool.length];
    if (!taken.has(candidate.toLowerCase()) && validateNickname(candidate, existingRoster).ok) {
      return candidate;
    }
  }
  const base = pool[start].slice(0, 9);
  for (let suffix = 2; suffix < 100; suffix++) {
    const candidate = `${base}${suffix}`;
    if (!taken.has(candidate.toLowerCase()) && validateNickname(candidate, existingRoster).ok) {
      return candidate;
    }
  }
  return `Hero${Math.abs(seed % 900) + 100}`;
}

/**
 * Pure zero-scroll roster pagination helper (Node-testable):
 * Slices the player's roster into clean non-scrolling panoramic pages of `ROSTER_PAGE_SIZE` (8).
 */
export function computeRosterPageSlice<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize = ROSTER_PAGE_SIZE
): { page: number; totalPages: number; items: T[]; startIndex: number } {
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(items.length / safeSize));
  const page = Math.max(0, Math.min(totalPages - 1, Math.floor(requestedPage)));
  const startIndex = page * safeSize;
  return {
    page,
    totalPages,
    items: items.slice(startIndex, startIndex + safeSize),
    startIndex,
  };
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

function renderDossierStatBars(sc: LobbySecondClassSpec): string {
  const rows: Array<{ label: string; value: number }> = [
    { label: "NEUTRAL", value: sc.pvpMetrics.neutral },
    { label: "CATCH", value: sc.pvpMetrics.catch },
    { label: "BURST", value: sc.pvpMetrics.burst },
    { label: "SPEED", value: sc.pvpMetrics.mobility },
  ];
  return `<div class="lob-dos-stats">
    ${rows
      .map(
        (r) => `<div class="lob-stat-row">
          <span class="lob-stat-lbl">${r.label}</span>
          <span class="lob-stat-track"><i class="lob-stat-fill" style="width:${Math.max(12, Math.min(100, r.value))}%;"></i></span>
          <span class="lob-stat-val">${r.value}</span>
        </div>`
      )
      .join("")}
  </div>`;
}

function evaluateNicknameUiState(
  draft: string,
  roster: readonly SavedLobbyCharacter[]
): {
  len: number;
  status: "empty" | "ok" | "err";
  message: string;
} {
  const trimmed = draft.trim();
  const len = trimmed.length;
  if (len === 0) {
    return { len: 0, status: "empty", message: "2–12 letters, numbers, _ or -" };
  }
  const check = validateNickname(draft, roster);
  if (check.ok) {
    return { len, status: "ok", message: "Name ready" };
  }
  return { len, status: "err", message: check.error ?? "Invalid nickname" };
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
  outfitState: LobbyOutfitBadgeState = { enabled: true, label: "" },
  pendingDeleteUid: string | null = null,
  selectUi: LobbySelectUiState = DEFAULT_SELECT_UI
): void {
  const outfitEnabled = outfitState.enabled;
  const outfitLabel = outfitState.label;
  const isHeroShowcase = state.screen === "select" && selectUi.dockTab === "heroes";
  const previewTpl: LobbyCharacterTemplate =
    isHeroShowcase && selectUi.previewHeroId
      ? (state.getTemplate(selectUi.previewHeroId) ?? state.getActivePreviewTemplate())
      : state.getActivePreviewTemplate();
  const desiredBg = getHeroLobbyBackdropUrl(previewTpl.id);
  if (desiredBg && bgImgEl.getAttribute("src") !== desiredBg) {
    bgImgEl.setAttribute("src", desiredBg);
  }

  // Sync the behind-canvas studio spotlight & monumental hero watermark (z-index: 1, strictly behind 3D hero!)
  const bgWrap = bgImgEl.closest<HTMLElement>(".lob-bg-wrap");
  const wmHeroName = getHeroDisplayName(previewTpl.id, previewTpl.name).toUpperCase();
  const wmSc =
    state.screen === "create"
      ? state.getActiveCreateSecondClass()
      : isHeroShowcase
        ? state.getDefaultSecondClass(previewTpl.id)
        : state.getSelectedSecondClass();
  const wmAccent = wmSc?.accent ?? previewTpl.accent;
  if (bgWrap) {
    bgWrap.style.setProperty("--char-accent", wmAccent);
    const wmEl = bgWrap.querySelector<HTMLElement>("#lobby-stage-watermark");
    if (wmEl && wmEl.textContent !== wmHeroName) {
      wmEl.textContent = wmHeroName;
      wmEl.classList.remove("is-entering");
      void wmEl.offsetWidth;
      wmEl.classList.add("is-entering");
    }
  }

  // Preserve nickname input focus & caret across updates
  const focusedNick = document.activeElement?.id === "lobby-nick-input";
  const caretStart = focusedNick ? (document.activeElement as HTMLInputElement).selectionStart : null;
  const caretEnd = focusedNick ? (document.activeElement as HTMLInputElement).selectionEnd : null;

  // Preserve BOTH horizontal and vertical scroll positions across strips and scrollable pedagogy panes
  const prevStripEl = chromeEl.querySelector<HTMLElement>(".lob-gacha-strip, .lob-pick-list");
  const prevStripScrollLeft = prevStripEl?.scrollLeft ?? 0;
  const prevStripScrollTop = prevStripEl?.scrollTop ?? 0;
  const prevPedScrollTop = chromeEl.querySelector<HTMLElement>(".lob-ped-scroll")?.scrollTop ?? 0;

  const statusLabel =
    serverStatus === "online" ? "ONLINE" : serverStatus === "connecting" ? "SYNC" : "LOCAL";
  const statusCls =
    serverStatus === "online" ? "ok" : serverStatus === "connecting" ? "warn" : "local";

  const feedbackHtml = state.feedbackMessage
    ? `<div class="lob-feedback ${state.feedbackKind}" role="status" aria-live="polite">${escapeHtml(sanitizeBrandText(state.feedbackMessage))}</div>`
    : "";

  const isCloseup = selectUi.cameraZoom === "closeup";

  if (state.screen === "create") {
    const activeTpl = state.getActivePreviewTemplate();
    const secondClasses = state.getSecondClasses(activeTpl.id);
    const activeSc = state.getActiveCreateSecondClass() ?? secondClasses[0] ?? null;
    const accent = activeSc?.accent ?? activeTpl.accent;
    const createCombatParity = isCharacterPvpEligible(activeTpl.id, activeSc?.id);
    const createEligible = resolveEffectivePvpEligible(createCombatParity);
    const createRoleBadgeCls = createCombatParity ? "pvp" : "town";
    const createRoleBadgeLabel = createEligible
      ? "PvP Arena Ready"
      : createCombatParity
        ? "Combat & Dungeons"
        : "Town Showcase";
    const nickUi = evaluateNicknameUiState(state.nicknameDraft, state.roster);

    const rosterButtons = state.manifest.characters
      .map((c) => {
        const active = c.id === activeTpl.id;
        const cSc = c.secondClasses?.[0];
        const heroDisplayName = getHeroDisplayName(c.id, c.name);
        const classDisplaySub = cSc ? getClassShortCode(cSc.id, cSc.shortCode) : c.weaponLabel;
        const portrait = cSc?.cutinImage ?? (active && c.buttonOverImage ? c.buttonOverImage : c.buttonImage);
        const bespokePortrait = getHeroPortraitUrl(c.id);
        return `<button
          type="button"
          class="lob-char-pick${active ? " active" : ""}"
          data-pick-char="${c.id}"
          style="--char-accent:${cSc?.accent ?? c.accent};"
          aria-pressed="${active}"
          title="${escapeHtml(heroDisplayName)} — ${escapeHtml(cSc ? getClassDisplayName(cSc.id, cSc.name) : c.title)}"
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
              <span class="lob-ped-hint">Tap skill to highlight</span>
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
          <div class="lob-quick-combos">
            <span class="lob-section-lbl">CORE INPUTS</span>
            <div class="lob-quick-combo-row">${renderComboKeycaps(activeSc.signatureCombos.slice(0, 2))}</div>
          </div>
        </div>`
      : "";

    const inputStateClass =
      nickUi.status === "ok" ? " is-valid" : nickUi.status === "err" ? " is-invalid" : "";

    chromeEl.innerHTML = `
      <header class="lob-topbar">
        <div class="lob-brand">
          <span class="lob-logo-pill">HEAV3NS</span>
          <span class="lob-title">RECRUIT FIGHTER</span>
        </div>
        <div class="lob-top-actions">
          ${
            state.roster.length > 0
              ? `<button type="button" class="lob-nav-btn" data-action="go-select">${SVG_ICONS.back}<span>Character Select (${state.roster.length}/${MAX_CHARACTER_SLOTS})</span></button>`
              : ""
          }
          <span class="lob-srv-pill ${statusCls}" aria-label="Online Status">
            <i class="lob-srv-dot" aria-hidden="true"></i>${statusLabel}
          </span>
        </div>
      </header>

      ${feedbackHtml}

      <div class="lob-create-grid lob-tab-${createMobileTab}">
        <aside class="lob-roster-rail" aria-label="Playable Heroes">
          <div class="lob-panel-head">ALL HEROES (${state.manifest.characters.length})</div>
          <div class="lob-pick-list">${rosterButtons}</div>
        </aside>

        <div class="lob-stage-viewport" data-stage-viewport="1" style="--char-accent:${accent};">
          <div class="lob-stage-flash" data-transition-seq="${selectUi.transitionSeq}" aria-hidden="true"></div>
          <button type="button" class="lob-stage-arrow prev" data-action="step-prev" title="Previous Hero (←)" aria-label="Previous Hero">${SVG_ICONS.chevLeft}</button>
          <button type="button" class="lob-stage-arrow next" data-action="step-next" title="Next Hero (→)" aria-label="Next Hero">${SVG_ICONS.chevRight}</button>
          <div class="lob-hero-identity" style="--char-accent:${accent};">
            <div class="lob-id-kicker">
              <span class="lob-id-lv">LV.${PVP_START_LEVEL}</span>
              <span class="lob-id-class">${escapeHtml(activeSc?.archetype ?? activeTpl.weaponLabel)}</span>
              <span class="lob-id-role-badge ${createRoleBadgeCls}">${createRoleBadgeLabel}</span>
            </div>
            <div class="lob-id-name">${escapeHtml(activeScDisplayName)}</div>
            <div class="lob-id-sub">${escapeHtml(activeHeroName)}${outfitLabel ? ` · <span class="lob-outfit-tag">${escapeHtml(outfitLabel)}</span>` : ""}</div>
            <div class="lob-fab-group">
              <button type="button" class="lob-pose-fab" data-action="play-pose" title="Action Demo (R)" aria-label="Play Action Demo">${SVG_ICONS.play}</button>
              <button type="button" class="lob-cam-fab${isCloseup ? " active" : ""}" data-action="toggle-zoom" aria-pressed="${isCloseup}" title="${isCloseup ? "Full-Body View (V)" : "Hero Close-Up (V)"}" aria-label="${isCloseup ? "Switch to Full-Body View" : "Switch to Hero Close-Up"}">${isCloseup ? SVG_ICONS.cameraOut : SVG_ICONS.camera}</button>
              <button type="button" class="lob-outfit-fab${outfitEnabled ? " active" : ""}" data-action="toggle-outfit" aria-pressed="${outfitEnabled}" title="${outfitEnabled ? "Switch to Base Armor Look (O)" : "Preview Winter Atelier Package (O)"}" aria-label="${outfitEnabled ? "Switch to Base Armor Look" : "Preview Winter Atelier Package"}">${SVG_ICONS.wardrobe}</button>
            </div>
          </div>
          <span class="lob-spin-hint" aria-hidden="true">${SVG_ICONS.spin}<span>Drag 360°</span></span>
        </div>

        <aside class="lob-info-card lob-pedagogy-card" aria-label="2nd Class Visual Pedagogy and Creation" style="--char-accent:${accent};">
          <div class="lob-mob-create-tabs" role="tablist" aria-label="Creation Tabs">
            <button type="button" class="lob-mtab${createMobileTab === "create" ? " active" : ""}" data-create-tab="create" role="tab" aria-selected="${createMobileTab === "create"}">${SVG_ICONS.spark}<span>Create</span></button>
            <button type="button" class="lob-mtab${createMobileTab === "kit" ? " active" : ""}" data-create-tab="kit" role="tab" aria-selected="${createMobileTab === "kit"}">${SVG_ICONS.chart}<span>Combat Kit</span></button>
          </div>

          <div class="lob-ped-scroll">
            ${pedagogyDetailHtml}
          </div>

          <div class="lob-create-form">
            ${secondClassArrayHtml}
            ${quickCreateKitHtml}
            <div class="lob-form-row">
              <div class="lob-nick-field">
                <div class="lob-nick-wrap">
                  <input
                    id="lobby-nick-input"
                    type="text"
                    maxlength="12"
                    autocomplete="off"
                    autocorrect="off"
                    autocapitalize="words"
                    spellcheck="false"
                    enterkeyhint="done"
                    class="lob-nick-input${inputStateClass}"
                    value="${escapeHtml(state.nicknameDraft)}"
                    placeholder="Fighter name (2–12 chars)"
                    aria-label="Fighter nickname"
                    aria-describedby="lobby-nick-hint"
                    aria-invalid="${nickUi.status === "err"}"
                  />
                  <button type="button" class="lob-rand-btn" data-action="randomize-nick" title="Generate Astralyn Name" aria-label="Generate random fighter name">${SVG_ICONS.dice}</button>
                </div>
                <div class="lob-nick-meta">
                  <span id="lobby-nick-hint" class="lob-nick-hint ${nickUi.status === "ok" ? "ok" : nickUi.status === "err" ? "err" : ""}">${escapeHtml(nickUi.message)}</span>
                  <span id="lobby-nick-count" class="lob-nick-count">${nickUi.len}/12</span>
                </div>
              </div>
              <button type="button" class="lob-cta-primary" data-action="confirm-create">
                ${SVG_ICONS.sword}<span>Create ${escapeHtml(activeScShort)}</span>
              </button>
            </div>
          </div>
        </aside>
      </div>
    `;
  } else {
    // =========================================================================
    // TRUE AAA ANIME GACHA PANORAMIC CHARACTER SELECT & HIGH-OCTANE SHOWCASE
    // Full-Bleed 3D Demo Stage + Floating Hero Dossier + Zero-Scroll LARGE Icons
    // =========================================================================
    const sel = state.getSelectedCharacter();
    const ownedMatchForPreview = isHeroShowcase
      ? (state.roster.find((c) => c.characterId === previewTpl.id) ?? null)
      : sel;
    const activeChar: SavedLobbyCharacter | null = isHeroShowcase ? ownedMatchForPreview : sel;
    const activeSc: LobbySecondClassSpec | null = isHeroShowcase
      ? state.getDefaultSecondClass(previewTpl.id)
      : state.getSelectedSecondClass();
    const activeAccent = activeSc?.accent ?? previewTpl.accent;
    const activeCombatParity = isCharacterPvpEligible(
      previewTpl.id,
      activeChar?.secondClassId ?? activeSc?.id
    );
    const activeEligible = resolveEffectivePvpEligible(activeCombatParity);
    const activeRoleBadgeCls = activeCombatParity ? "pvp" : "town";
    const activeRoleBadgeLabel = activeEligible
      ? "PvP Arena Ready"
      : activeCombatParity
        ? "Combat & Dungeons"
        : "Town Showcase";
    const activeHeroName = getHeroDisplayName(previewTpl.id, previewTpl.name);
    const activeClassDisplay = activeSc
      ? getClassDisplayName(activeSc.id, activeSc.name)
      : activeChar
        ? getClassDisplayName(activeChar.secondClassId ?? activeChar.classTitle, activeChar.classTitle)
        : previewTpl.title;
    const activeTitleName = activeChar
      ? sanitizeBrandText(activeChar.nickname)
      : activeHeroName;
    const confirmingChar =
      pendingDeleteUid && activeChar && pendingDeleteUid === activeChar.uid ? activeChar : null;

    // Build LARGE zero-scroll panoramic portrait cards for either My Roster or All 8 Heroes
    // Always preserve crisp 8-column (or 9-column when 8 owned + Recruit) portrait proportions — never stretch 1-2 cards wide!
    const dockCards: string[] = [];
    let paginationHtml = "";
    let visibleColCount = 8;

    if (isHeroShowcase) {
      visibleColCount = Math.max(8, state.manifest.characters.length);
      for (const h of state.manifest.characters) {
        const hSc = h.secondClasses?.[0];
        const isSelHero = h.id === previewTpl.id;
        const hOwned = state.roster.find((c) => c.characterId === h.id);
        const hName = getHeroDisplayName(h.id, h.name);
        const hShort = hSc ? getClassShortCode(hSc.id, hSc.shortCode) : h.weaponLabel;
        const hAccent = hSc?.accent ?? h.accent;
        const fallbackPortrait = hSc?.cutinImage ?? h.buttonOverImage ?? h.buttonImage;
        const bespokePortrait = getHeroPortraitUrl(h.id);

        dockCards.push(`<button
          type="button"
          class="lob-gacha-card filled hero-demo${isSelHero ? " selected" : ""}${hOwned ? " is-owned" : ""}"
          data-preview-hero="${h.id}"
          aria-pressed="${isSelHero}"
          style="--char-accent:${hAccent};"
        >
          <span class="lob-gc-clip" aria-hidden="true">
            <img class="lob-gc-art" src="${bespokePortrait}" data-fallback-src="${baseUrl}/${fallbackPortrait}" onerror="if(this.dataset.fallbackSrc){this.src=this.dataset.fallbackSrc;this.dataset.fallbackSrc='';}" alt="${escapeHtml(hName)}" />
            <span class="lob-gc-scrim"></span>
            <span class="lob-gc-bar"></span>
          </span>
          <span class="lob-gc-lv${hOwned ? " owned" : ""}">${hOwned ? "OWNED" : `LV.${PVP_START_LEVEL}`}</span>
          <div class="lob-gc-foot">
            <div class="lob-gc-nick">${escapeHtml(hName)}</div>
            <div class="lob-gc-cls">${escapeHtml(hShort)}</div>
          </div>
          ${isSelHero ? `<span class="lob-gc-pointer" aria-hidden="true"></span>` : ""}
        </button>`);
      }
    } else {
      const pageSlice = computeRosterPageSlice(state.roster, selectUi.rosterPage, ROSTER_PAGE_SIZE);
      const canAddSlot = state.roster.length < MAX_CHARACTER_SLOTS;
      // Preserve crisp 8-column portrait proportions (9 when 8 owned + Recruit) so 1-3 characters never stretch horizontally
      visibleColCount = Math.max(8, pageSlice.items.length + (canAddSlot ? 1 : 0));

      for (const ch of pageSlice.items) {
        const tpl = state.getTemplate(ch.characterId) ?? previewTpl;
        const chSc = state.getSecondClass(ch.characterId, ch.secondClassId);
        const isSel = sel?.uid === ch.uid;
        const portraitPath =
          ch.cutinImage ??
          chSc?.cutinImage ??
          (isSel && tpl.buttonOverImage ? tpl.buttonOverImage : tpl.buttonImage);
        const bespokePortrait = getHeroPortraitUrl(ch.characterId);
        const cardAccent = chSc?.accent ?? tpl.accent;
        const chDisplayNick = sanitizeBrandText(ch.nickname);
        const chDisplayShort = chSc
          ? getClassShortCode(chSc.id, chSc.shortCode)
          : getClassDisplayName(ch.classTitle);

        dockCards.push(`<div
          class="lob-gacha-card filled${isSel ? " selected" : ""}"
          data-select-uid="${ch.uid}"
          role="button"
          tabindex="0"
          aria-pressed="${isSel}"
          style="--char-accent:${cardAccent};"
        >
          <span class="lob-gc-clip" aria-hidden="true">
            <img class="lob-gc-art" src="${bespokePortrait}" data-fallback-src="${baseUrl}/${portraitPath}" onerror="if(this.dataset.fallbackSrc){this.src=this.dataset.fallbackSrc;this.dataset.fallbackSrc='';}" alt="${escapeHtml(chDisplayNick)}" />
            <span class="lob-gc-scrim"></span>
            <span class="lob-gc-bar"></span>
          </span>
          <span class="lob-gc-lv">Lv.${ch.level}</span>
          <div class="lob-gc-foot">
            <div class="lob-gc-nick">${escapeHtml(chDisplayNick)}</div>
            <div class="lob-gc-cls">${escapeHtml(chDisplayShort)}</div>
          </div>
          ${isSel ? `<span class="lob-gc-pointer" aria-hidden="true"></span>` : ""}
        </div>`);
      }

      if (canAddSlot) {
        dockCards.push(`<button
          type="button"
          class="lob-gacha-card add-slot"
          data-action="go-create"
          aria-label="Recruit new Lv.${PVP_START_LEVEL} 2nd-class fighter"
        >
          <span class="lob-gc-plus">${SVG_ICONS.plusLg}</span>
          <span class="lob-gc-add-lbl">RECRUIT</span>
        </button>`);
      }

      if (pageSlice.totalPages > 1) {
        paginationHtml = `<div class="lob-dock-pager" aria-label="Roster Pages">
          <button type="button" class="lob-page-btn" data-page-delta="-1" ${pageSlice.page <= 0 ? "disabled" : ""} aria-label="Previous Roster Page">${SVG_ICONS.back}</button>
          <span class="lob-page-ind">${pageSlice.page + 1} / ${pageSlice.totalPages}</span>
          <button type="button" class="lob-page-btn" data-page-delta="1" ${pageSlice.page >= pageSlice.totalPages - 1 ? "disabled" : ""} aria-label="Next Roster Page">${SVG_ICONS.chevRight}</button>
        </div>`;
      }
    }

    const canEnterDirect = Boolean(activeChar);
    const enterIcon = enteringWorld
      ? ""
      : canEnterDirect
        ? activeEligible
          ? SVG_ICONS.sword
          : SVG_ICONS.village
        : SVG_ICONS.plus;
    const enterLabel = enteringWorld
      ? "ENTERING WORLD..."
      : canEnterDirect
        ? activeEligible
          ? "ENTER WORLD"
          : "ENTER VILLAGE"
        : `RECRUIT ${activeHeroName.toUpperCase()}`;

    const deleteConfirmHtml = confirmingChar
      ? `<div class="lob-del-confirm" role="alert">
          <span class="lob-del-confirm-copy">Remove <strong>${escapeHtml(sanitizeBrandText(confirmingChar.nickname))}</strong>?</span>
          <div class="lob-del-confirm-actions">
            <button type="button" class="lob-del-cancel" data-action="cancel-delete">Cancel</button>
            <button type="button" class="lob-del-yes" data-confirm-delete-uid="${confirmingChar.uid}">Delete</button>
          </div>
        </div>`
      : "";

    const dossierLoopHtml = activeSc
      ? `<div class="lob-loop-strip" style="--sc-accent:${activeAccent};">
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

    const dossierKitHtml = activeSc
      ? `<div class="lob-dos-kit-row">
          ${activeSc.kitPreview
            .map(
              (kp, idx) => `<button
                type="button"
                class="lob-dos-kit-btn${selectUi.activeSkillDemo?.name === kp.name ? " is-active" : ""}"
                data-skill-demo-idx="${idx}"
                title="${escapeHtml(kp.name)} — ${escapeHtml(kp.role)} (${kp.zone.toUpperCase()} range) · Tap for Live Voice & Action Demo"
              >
                <img src="${baseUrl}/${kp.icon}" alt="${escapeHtml(kp.name)}" />
                <div class="lob-dos-kit-copy">
                  <span class="lob-dos-kit-name">${escapeHtml(kp.name)}</span>
                  <span class="lob-dos-kit-role">${escapeHtml(kp.role)}</span>
                </div>
              </button>`
            )
            .join("")}
        </div>`
      : "";

    const quickRecruitOpen =
      !canEnterDirect &&
      selectUi.quickRecruitHeroId === previewTpl.id &&
      state.roster.length < MAX_CHARACTER_SLOTS;
    const qrNickUi = quickRecruitOpen
      ? evaluateNicknameUiState(state.nicknameDraft, state.roster)
      : null;
    const qrInputStateCls =
      qrNickUi?.status === "ok"
        ? " is-valid"
        : qrNickUi?.status === "err"
          ? " is-invalid"
          : "";

    const quickRecruitHtml = quickRecruitOpen && qrNickUi
      ? `<div class="lob-quick-recruit" role="form" aria-label="Quick Recruit ${escapeHtml(activeHeroName)}">
          <div class="lob-qr-head">
            <span>Name your ${escapeHtml(activeHeroName)}</span>
            <button type="button" class="lob-qr-lab-btn" data-action="recruit-preview" data-recruit-hero="${previewTpl.id}">Full Kit Lab ↗</button>
          </div>
          <div class="lob-nick-wrap">
            <input
              id="lobby-nick-input"
              type="text"
              maxlength="12"
              autocomplete="off"
              autocorrect="off"
              autocapitalize="words"
              spellcheck="false"
              enterkeyhint="done"
              class="lob-nick-input${qrInputStateCls}"
              value="${escapeHtml(state.nicknameDraft)}"
              placeholder="Fighter name (2–12 chars)"
              aria-label="Fighter nickname"
              aria-describedby="lobby-nick-hint"
              aria-invalid="${qrNickUi.status === "err"}"
            />
            <button type="button" class="lob-rand-btn" data-action="randomize-nick" title="Generate Astralyn Name" aria-label="Generate random fighter name">${SVG_ICONS.dice}</button>
          </div>
          <div class="lob-nick-meta">
            <span id="lobby-nick-hint" class="lob-nick-hint ${qrNickUi.status === "ok" ? "ok" : qrNickUi.status === "err" ? "err" : ""}">${escapeHtml(qrNickUi.message)}</span>
            <span id="lobby-nick-count" class="lob-nick-count">${qrNickUi.len}/12</span>
          </div>
          <div class="lob-qr-actions">
            <button type="button" class="lob-del-cancel" data-action="cancel-quick-recruit">Cancel</button>
            <button type="button" class="lob-cta-primary" data-action="confirm-quick-recruit" data-recruit-hero="${previewTpl.id}">
              ${SVG_ICONS.sword}<span>Recruit ${escapeHtml(activeHeroName)}</span>
            </button>
          </div>
        </div>`
      : "";

    const skillSpotlightHtml = selectUi.activeSkillDemo
      ? `<div class="lob-skill-spotlight" data-demo-seq="${selectUi.activeSkillDemo.seq}" role="status" aria-live="polite" style="--char-accent:${activeAccent};">
          <img src="${baseUrl}/${selectUi.activeSkillDemo.icon}" alt="${escapeHtml(selectUi.activeSkillDemo.name)}" />
          <div class="lob-spot-copy">
            <div class="lob-spot-kicker">
              <span class="lob-spot-role">${escapeHtml(selectUi.activeSkillDemo.role)}</span>
              <span class="lob-spot-zone">${selectUi.activeSkillDemo.zone.toUpperCase()} RANGE</span>
            </div>
            <div class="lob-spot-name">${escapeHtml(selectUi.activeSkillDemo.name)}</div>
          </div>
        </div>`
      : "";

    const stageLoadingHtml = selectUi.stageLoading
      ? `<div class="lob-stage-loading" role="status" aria-live="polite"><i class="lob-stage-spinner" aria-hidden="true"></i><span>Loading ${escapeHtml(activeHeroName)}...</span></div>`
      : selectUi.stageError
        ? `<div class="lob-stage-error" role="alert"><span>${escapeHtml(selectUi.stageError)}</span><button type="button" class="lob-retry-btn" data-action="retry-stage">Retry</button></div>`
        : "";

    const showFlankArrows = isHeroShowcase
      ? state.manifest.characters.length > 1
      : state.roster.length > 1;

    chromeEl.innerHTML = `
      <header class="lob-topbar">
        <div class="lob-brand">
          <span class="lob-logo-pill">HEAV3NS</span>
          <span class="lob-title">${isHeroShowcase ? "HERO SHOWCASE" : "CHARACTER SELECT"}</span>
        </div>
        <div class="lob-top-actions">
          ${
            state.roster.length < MAX_CHARACTER_SLOTS
              ? `<button type="button" class="lob-nav-btn" data-action="go-create">${SVG_ICONS.plus}<span>Recruit Hero</span></button>`
              : ""
          }
          <span class="lob-srv-pill ${statusCls}" aria-label="Online Status">
            <i class="lob-srv-dot" aria-hidden="true"></i>${statusLabel}
          </span>
        </div>
      </header>

      ${feedbackHtml}

      <div class="lob-select-grid" style="--char-accent:${activeAccent};">
        <div class="lob-select-stage-row">
          <div class="lob-stage-viewport" data-stage-viewport="1">
            <div class="lob-stage-flash" data-transition-seq="${selectUi.transitionSeq}" aria-hidden="true"></div>
            ${stageLoadingHtml}
            ${
              showFlankArrows
                ? `<button type="button" class="lob-stage-arrow prev" data-action="step-prev" title="Previous Character (←)" aria-label="Previous Character">${SVG_ICONS.chevLeft}</button>
                   <button type="button" class="lob-stage-arrow next" data-action="step-next" title="Next Character (→)" aria-label="Next Character">${SVG_ICONS.chevRight}</button>`
                : ""
            }
            <div class="lob-stage-top-left">
              <div class="lob-hero-identity" style="--char-accent:${activeAccent};">
                <div class="lob-id-kicker">
                  <span class="lob-id-lv">LV.${activeChar?.level ?? PVP_START_LEVEL}</span>
                  <span class="lob-id-class">${escapeHtml(activeClassDisplay)}</span>
                  <span class="lob-id-role-badge ${activeRoleBadgeCls}">${activeRoleBadgeLabel}</span>
                </div>
                <div class="lob-id-name">${escapeHtml(activeTitleName)}</div>
                <div class="lob-id-sub">${escapeHtml(activeHeroName)}${outfitLabel ? ` · <span class="lob-outfit-tag">${escapeHtml(outfitLabel)}</span>` : ""}</div>
                <div class="lob-fab-group">
                  <button type="button" class="lob-pose-fab" data-action="play-pose" title="Action Demo (R)" aria-label="Play Action Demo">${SVG_ICONS.play}</button>
                  <button type="button" class="lob-cam-fab${isCloseup ? " active" : ""}" data-action="toggle-zoom" aria-pressed="${isCloseup}" title="${isCloseup ? "Full-Body View (V)" : "Hero Close-Up (V)"}" aria-label="${isCloseup ? "Switch to Full-Body View" : "Switch to Hero Close-Up"}">${isCloseup ? SVG_ICONS.cameraOut : SVG_ICONS.camera}</button>
                  <button type="button" class="lob-outfit-fab${outfitEnabled ? " active" : ""}" data-action="toggle-outfit" aria-pressed="${outfitEnabled}" title="${outfitEnabled ? "Switch to Base Armor Look (O)" : "Show Equipped Wardrobe (O)"}" aria-label="${outfitEnabled ? "Switch to Base Armor Look" : "Show Equipped Wardrobe"}">${SVG_ICONS.wardrobe}</button>
                </div>
              </div>
              ${skillSpotlightHtml}
            </div>
            <span class="lob-spin-hint" aria-hidden="true">${SVG_ICONS.spin}<span>Drag 360°</span></span>
          </div>

          <aside class="lob-demo-dossier" aria-label="Hero Demonstration Dossier" style="--char-accent:${activeAccent};">
            <div class="lob-dos-banner">
              ${
                activeSc?.cutinImage
                  ? `<img class="lob-dos-cutin" src="${baseUrl}/${activeSc.cutinImage}" alt="${escapeHtml(activeClassDisplay)}" />`
                  : ""
              }
              <div class="lob-dos-scrim"></div>
              <div class="lob-dos-head-copy">
                <div class="lob-dos-pills">
                  <span class="lob-pill arch">${escapeHtml(activeSc?.archetype ?? previewTpl.weaponLabel)}</span>
                  <span class="lob-pill">${escapeHtml(previewTpl.weaponLabel)}</span>
                </div>
                <div class="lob-dos-title">${escapeHtml(activeClassDisplay)}</div>
              </div>
              ${
                activeChar
                  ? `<button type="button" class="lob-dos-del${confirmingChar ? " pending" : ""}" data-delete-uid="${activeChar.uid}" title="Remove ${escapeHtml(sanitizeBrandText(activeChar.nickname))}" aria-label="Remove ${escapeHtml(sanitizeBrandText(activeChar.nickname))}">${SVG_ICONS.trash}</button>`
                  : ""
              }
            </div>

            ${deleteConfirmHtml}

            <div class="lob-dos-body">
              ${
                quickRecruitOpen
                  ? quickRecruitHtml
                  : `${dossierLoopHtml}
                     ${activeSc ? renderDossierStatBars(activeSc) : ""}
                     ${dossierKitHtml}`
              }
            </div>

            ${
              quickRecruitOpen
                ? ""
                : `<div class="lob-dock-cta">
                    <button
                      type="button"
                      class="lob-cta-primary ${canEnterDirect ? "start" : "recruit"}"
                      data-action="${canEnterDirect ? "start-game" : "open-quick-recruit"}"
                      data-recruit-hero="${previewTpl.id}"
                      ${enteringWorld ? "disabled" : ""}
                    >
                      ${enterIcon}<span>${enterLabel}</span>
                      ${canEnterDirect && activeChar && !enteringWorld ? `<em class="lob-cta-who">${escapeHtml(sanitizeBrandText(activeChar.nickname))}</em>` : ""}
                    </button>
                  </div>`
            }
          </aside>
        </div>

        <section class="lob-select-dock" aria-label="Character Selector Bar">
          <div class="lob-dock-head">
            <div class="lob-dock-tabs" role="tablist" aria-label="Selector View">
              <button
                type="button"
                class="lob-dock-tab${!isHeroShowcase ? " active" : ""}"
                data-dock-tab="roster"
                role="tab"
                aria-selected="${!isHeroShowcase}"
              >${SVG_ICONS.users}<span>My Roster</span><em class="lob-tab-badge">${state.roster.length}/${MAX_CHARACTER_SLOTS}</em></button>
              <button
                type="button"
                class="lob-dock-tab${isHeroShowcase ? " active" : ""}"
                data-dock-tab="heroes"
                role="tab"
                aria-selected="${isHeroShowcase}"
              >${SVG_ICONS.grid}<span>All ${state.manifest.characters.length} Heroes</span></button>
            </div>
            <div class="lob-dock-head-right">
              ${paginationHtml}
              <span class="lob-dock-kbd-hint" aria-hidden="true">← / → Switch · R Demo · V Zoom</span>
            </div>
          </div>
          <div class="lob-gacha-strip" style="--lob-vis-cols:${visibleColCount};">${dockCards.join("")}</div>
        </section>
      </div>
    `;
  }

  // Restore scroll positions on scrollable panes (Creation pedagogy & fallback strips)
  const newStrip = chromeEl.querySelector<HTMLElement>(".lob-gacha-strip, .lob-pick-list");
  if (newStrip) {
    const isVertical = newStrip.scrollHeight > newStrip.clientHeight + 4;
    if (prevStripScrollLeft > 0 && !isVertical) newStrip.scrollLeft = prevStripScrollLeft;
    if (prevStripScrollTop > 0 && isVertical) newStrip.scrollTop = prevStripScrollTop;
    if (newStrip.scrollWidth > newStrip.clientWidth + 4 || isVertical) {
      bindDragScroll(newStrip, isVertical ? "y" : "x");
    }
  }
  const pedScroll = chromeEl.querySelector<HTMLElement>(".lob-ped-scroll");
  if (pedScroll) {
    if (prevPedScrollTop > 0) pedScroll.scrollTop = prevPedScrollTop;
    bindDragScroll(pedScroll, "y");
  }

  // Bind declarative event handlers with zero-reflow surgical nickname validation feedback
  const nickInput = chromeEl.querySelector<HTMLInputElement>("#lobby-nick-input");
  const nickHintEl = chromeEl.querySelector<HTMLElement>("#lobby-nick-hint");
  const nickCountEl = chromeEl.querySelector<HTMLElement>("#lobby-nick-count");
  if (nickInput) {
    if (focusedNick) {
      nickInput.focus();
      if (caretStart !== null && caretEnd !== null) {
        nickInput.setSelectionRange(caretStart, caretEnd);
      }
    }
    nickInput.oninput = () => {
      const val = nickInput.value;
      actions.onNicknameInput(val);
      const next = evaluateNicknameUiState(val, state.roster);
      nickInput.classList.toggle("is-valid", next.status === "ok");
      nickInput.classList.toggle("is-invalid", next.status === "err");
      nickInput.setAttribute("aria-invalid", String(next.status === "err"));
      if (nickHintEl) {
        nickHintEl.textContent = next.message;
        nickHintEl.className = `lob-nick-hint${next.status === "ok" ? " ok" : next.status === "err" ? " err" : ""}`;
      }
      if (nickCountEl) {
        nickCountEl.textContent = `${next.len}/12`;
      }
    };
    nickInput.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (state.screen === "select" && selectUi.quickRecruitHeroId && actions.onConfirmQuickRecruit) {
          actions.onConfirmQuickRecruit(selectUi.quickRecruitHeroId, nickInput.value);
        } else {
          actions.onConfirmCreate();
        }
      }
    };
  }

  chromeEl.querySelectorAll<HTMLButtonElement>('[data-action="randomize-nick"]').forEach((btn) => {
    btn.onclick = () => {
      if (actions.onRandomizeNickname) {
        actions.onRandomizeNickname();
      } else {
        const nextName = generateAstralynNickname(previewTpl.id, state.roster);
        actions.onNicknameInput(nextName);
        if (nickInput) {
          nickInput.value = nextName;
          nickInput.dispatchEvent(new Event("input"));
          nickInput.focus();
        }
      }
    };
  });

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

  chromeEl.querySelectorAll<HTMLButtonElement>("[data-dock-tab]").forEach((btn) => {
    btn.onclick = () =>
      actions.onSelectDockTab?.(btn.dataset.dockTab === "heroes" ? "heroes" : "roster");
  });
  chromeEl.querySelectorAll<HTMLButtonElement>("[data-preview-hero]").forEach((btn) => {
    btn.onclick = () => actions.onPreviewHeroInSelect?.(btn.dataset.previewHero ?? "elsword");
  });
  chromeEl.querySelectorAll<HTMLButtonElement>("[data-page-delta]").forEach((btn) => {
    btn.onclick = () =>
      actions.onStepRosterPage?.(btn.dataset.pageDelta === "-1" ? -1 : 1);
  });
  chromeEl.querySelectorAll<HTMLButtonElement>('[data-action="step-prev"]').forEach((btn) => {
    btn.onclick = () => actions.onStepShowcaseItem?.(-1);
  });
  chromeEl.querySelectorAll<HTMLButtonElement>('[data-action="step-next"]').forEach((btn) => {
    btn.onclick = () => actions.onStepShowcaseItem?.(1);
  });
  chromeEl.querySelectorAll<HTMLButtonElement>('[data-action="toggle-zoom"]').forEach((btn) => {
    btn.onclick = () => actions.onToggleCameraZoom?.();
  });
  chromeEl.querySelectorAll<HTMLButtonElement>("[data-skill-demo-idx]").forEach((btn) => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.skillDemoIdx ?? "0");
      if (actions.onTriggerSkillDemo) actions.onTriggerSkillDemo(Number.isFinite(idx) ? idx : 0);
      else actions.onPlayReadyPose();
    };
  });
  chromeEl.querySelectorAll<HTMLButtonElement>('[data-action="open-quick-recruit"]').forEach((btn) => {
    btn.onclick = () => {
      const hid = btn.dataset.recruitHero ?? previewTpl.id;
      if (actions.onOpenQuickRecruit) actions.onOpenQuickRecruit(hid);
      else actions.onOpenCreateLobby(hid);
    };
  });
  chromeEl.querySelectorAll<HTMLButtonElement>('[data-action="cancel-quick-recruit"]').forEach((btn) => {
    btn.onclick = () => actions.onCancelQuickRecruit?.();
  });
  chromeEl.querySelectorAll<HTMLButtonElement>('[data-action="confirm-quick-recruit"]').forEach((btn) => {
    btn.onclick = () => {
      const hid = btn.dataset.recruitHero ?? previewTpl.id;
      const val = nickInput?.value ?? state.nicknameDraft;
      if (actions.onConfirmQuickRecruit) actions.onConfirmQuickRecruit(hid, val);
      else actions.onOpenCreateLobby(hid);
    };
  });
  chromeEl.querySelectorAll<HTMLButtonElement>('[data-action="retry-stage"]').forEach((btn) => {
    btn.onclick = () => actions.onRetryStageLoad?.();
  });

  // Mouse-wheel quick character cycling over the zero-scroll panoramic bottom dock
  const selectDockEl = chromeEl.querySelector<HTMLElement>(".lob-select-dock");
  if (selectDockEl && actions.onStepShowcaseItem) {
    let lastWheelAt = 0;
    selectDockEl.onwheel = (e: WheelEvent) => {
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) < 12) return;
      const now = performance.now();
      if (now - lastWheelAt < 180) return;
      lastWheelAt = now;
      e.preventDefault();
      actions.onStepShowcaseItem?.(delta > 0 ? 1 : -1);
    };
  }

  // Show-Don't-Tell interactive pedagogy on Create screen
  const setActiveZone = (zone: string | null) => {
    chromeEl.querySelectorAll<SVGElement>("[data-zone-col]").forEach((col) => {
      col.classList.toggle("pulse-zone", zone !== null && col.dataset.zoneCol === zone);
    });
    chromeEl.querySelectorAll<HTMLButtonElement>("[data-kit-zone]").forEach((tile) => {
      tile.classList.toggle("active-zone", zone !== null && tile.dataset.kitZone === zone);
    });
  };
  chromeEl.querySelectorAll<HTMLButtonElement>("[data-kit-zone]").forEach((tile, idx) => {
    const z = tile.dataset.kitZone ?? null;
    tile.onmouseenter = () => setActiveZone(z);
    tile.onmouseleave = () => setActiveZone(null);
    tile.onclick = () => {
      const already = tile.classList.contains("active-zone");
      setActiveZone(already ? null : z);
      actions.onTriggerSkillDemo?.(idx);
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
      const uid = btn.dataset.deleteUid ?? "";
      if (actions.onRequestDeleteRosterChar) {
        actions.onRequestDeleteRosterChar(uid);
      } else {
        actions.onDeleteRosterChar(uid);
      }
    };
  });
  chromeEl.querySelectorAll<HTMLButtonElement>("[data-confirm-delete-uid]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onDeleteRosterChar(btn.dataset.confirmDeleteUid ?? "");
    };
  });
  chromeEl.querySelectorAll<HTMLButtonElement>('[data-action="cancel-delete"]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      actions.onCancelDeleteRosterChar?.();
    };
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="go-create"]').forEach((el) => {
    el.onclick = () => actions.onOpenCreateLobby();
  });
  chromeEl.querySelectorAll<HTMLElement>('[data-action="recruit-preview"]').forEach((el) => {
    el.onclick = () => actions.onOpenCreateLobby(el.dataset.recruitHero);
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
      const targetChar = isHeroShowcase
        ? (state.roster.find((c) => c.characterId === previewTpl.id) ?? null)
        : state.getSelectedCharacter();
      if (targetChar) {
        state.selectCharacter(targetChar.uid);
        actions.onStartGame(targetChar);
      }
    };
  });
}

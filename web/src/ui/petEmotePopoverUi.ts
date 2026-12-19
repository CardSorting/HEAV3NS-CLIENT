/**
 * Pet-Anchored Weightless Floating Radial Emote Halo & Reaction Bubble (`petEmotePopoverUi.ts`).
 *
 * Exact architectural & visual mirror of the Player's Weightless Floating Pose Halo
 * (`web/src/ui/posePickerUi.ts`):
 *   - Clicking or tapping directly on your live 3D Pet Companion blooms 5 large, ultra-transparent
 *     floating emote & 3D-skill-FX orbs in a clean overhead half-circle (`-158°` to `-22°`)
 *     outside the pet's silhouette — zero opaque card boxes, zero clutter, zero 3D occlusion.
 *   - Reuses `computeRadialArcLayout()` & `RADIAL_PAGE_SIZE = 5` from `posePickerUi.ts` and the
 *     exact `.pp-mount` / `.pp-radial-stage` / `.pp-orb` / `.pp-wing-btn` design system.
 *   - Curates ALL authentic KOG pet emotes + live 3D Skill FX triggers into dynamic 5-orb pages
 *     browsable via weightless `‹` / `›` wings, plus a golden `🐾` wing to open Pets & Mounts (`U`).
 *   - Clicking any emote orb triggers a golden `.is-triggered` bloom and dissolves the halo in
 *     `180ms` (`.is-closing`) so the pet's KAC emote and 3D Skill FX play with 100% clarity.
 *   - Also drives `#el-pet-bubble` — a floating reaction pill above the pet's 3D head.
 */
import {
  CompanionState,
  computeIntimacyPercent,
  computePetMood,
  computeSatietyPercent,
  getPetStepMaxIntimacy,
} from "../companions/companionState.ts";
import type { PetCommandType, PetSpec } from "../companions/types";
import type { PetScreenAnchor } from "../scene/companionManager";
import {
  computeRadialArcLayout,
  RADIAL_PAGE_SIZE,
  type RadialArcLayout,
} from "./posePickerUi.ts";

export interface PetEmotePopoverCallbacks {
  onOpenCompanions: () => void;
  onLog: (msg: string) => void;
  getActiveHold?: () => "sit" | "sleep" | null;
}

export type PetRadialActionId = PetCommandType | "feed";

export interface PetRadialEmoteSpec {
  id: PetRadialActionId;
  icon: string;
  label: string;
  category: "fx" | "emote" | "care" | "stance" | "mood";
  /** Optional clip keys (lowercase) checked against `pet.clips`; if omitted, always shown. */
  requiredAnyClip?: readonly string[];
  holdKind?: "sit" | "sleep";
}

export const PET_REACTION_BUBBLES: Record<PetCommandType, { icon: string; label: string }> = {
  hello: { icon: "👋", label: "Hi there! ♪" },
  cute: { icon: "✨", label: "Cute! ♥" },
  cute2: { icon: "💖", label: "Charm! ♥" },
  cheer: { icon: "📣", label: "Go, go! ★" },
  happy: { icon: "😄", label: "Yay! ♪" },
  eat: { icon: "🍎", label: "Yummy! ♥" },
  sit: { icon: "🪑", label: "Resting..." },
  sleep: { icon: "💤", label: "Zzz..." },
  stand: { icon: "🧍", label: "Ready! ★" },
  attack: { icon: "⚡", label: "Skill FX!" },
  special: { icon: "🌟", label: "Special FX!" },
  afraid: { icon: "😨", label: "Eek!" },
  sad: { icon: "😢", label: "Sniff..." },
  confused: { icon: "❓", label: "Hmm...?" },
  hungry: { icon: "🍽️", label: "Hungry..." },
  stuffed: { icon: "😋", label: "So full! ♥" },
};

const MASTER_PET_RADIAL_EMOTES: readonly PetRadialEmoteSpec[] = [
  // Page 1: Signature 3D Skill FX, Core Emotes & Care
  { id: "attack", icon: "⚡", label: "Skill FX", category: "fx" },
  { id: "cute", icon: "✨", label: "Cute", category: "emote" },
  { id: "cheer", icon: "📣", label: "Cheer Aura", category: "fx" },
  { id: "hello", icon: "👋", label: "Hello", category: "emote" },
  { id: "feed", icon: "🍎", label: "Feed Treat", category: "care" },
  // Page 2: Charm, Joy, Rest Stances & Amplified Special FX
  { id: "cute2", icon: "💖", label: "Charm", category: "emote", requiredAnyClip: ["cute2", "happy2"] },
  { id: "happy", icon: "😄", label: "Joyful", category: "emote", requiredAnyClip: ["happy1", "happy2"] },
  { id: "sit", icon: "🪑", label: "Sit", category: "stance", holdKind: "sit" },
  { id: "sleep", icon: "💤", label: "Sleep", category: "stance", holdKind: "sleep" },
  { id: "special", icon: "🌟", label: "Special FX", category: "fx" },
  // Page 3: Authentic KOG Expressive Moods
  { id: "afraid", icon: "😨", label: "Afraid", category: "mood", requiredAnyClip: ["afraid"] },
  { id: "sad", icon: "😢", label: "Sad", category: "mood", requiredAnyClip: ["sad"] },
  { id: "confused", icon: "❓", label: "Confused", category: "mood", requiredAnyClip: ["donotknow"] },
  { id: "hungry", icon: "🍽️", label: "Hungry", category: "mood", requiredAnyClip: ["hungry"] },
  { id: "stuffed", icon: "😋", label: "Stuffed", category: "mood", requiredAnyClip: ["stuffed"] },
];

/**
 * Pure helper mirroring `buildCuratedRadialPages()` in `posePickerUi.ts`:
 * filters the authentic KOG pet emote catalog to clips actually present on the active pet
 * (always keeping core emotes, Feed, and 3D Skill FX) and chunks into clean 5-orb radial pages.
 */
export function buildPetRadialEmotePages(
  pet: PetSpec | null,
  pageSize = RADIAL_PAGE_SIZE
): PetRadialEmoteSpec[][] {
  const safeSize = Math.max(1, pageSize);
  const clipSet = new Set((pet?.clips ?? []).map((c) => c.toLowerCase()));

  const available = MASTER_PET_RADIAL_EMOTES.filter((spec) => {
    if (!spec.requiredAnyClip || spec.requiredAnyClip.length === 0) return true;
    if (clipSet.size === 0) return true;
    return spec.requiredAnyClip.some((k) => clipSet.has(k));
  });

  const pages: PetRadialEmoteSpec[][] = [];
  for (let i = 0; i < available.length; i += safeSize) {
    pages.push(available.slice(i, i + safeSize));
  }
  return pages.length > 0 ? pages : [[]];
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class PetEmotePopoverUi {
  private readonly mountEl: HTMLElement | null;
  private readonly bubbleEl: HTMLElement | null;
  private readonly state: CompanionState;
  private readonly cb: PetEmotePopoverCallbacks;

  private openState = false;
  private pageIndex = 0;
  private closingTimer: number | null = null;
  private bubbleTimer = 0;
  private lastAnchor: PetScreenAnchor | null = null;
  private lastLayoutSig = "";
  private lastBubblePosKey = "";
  private quickCycleIdx = 0;

  private orbButtons: HTMLButtonElement[] = [];
  private prevBtnEl: HTMLButtonElement | null = null;
  private nextBtnEl: HTMLButtonElement | null = null;
  private manageBtnEl: HTMLButtonElement | null = null;

  constructor(
    mountEl: HTMLElement | null,
    bubbleEl: HTMLElement | null,
    state: CompanionState,
    cb: PetEmotePopoverCallbacks
  ) {
    this.mountEl = mountEl;
    this.bubbleEl = bubbleEl;
    this.state = state;
    this.cb = cb;

    this.state.onChange(() => {
      if (!this.state.getActivePet()) {
        this.close();
        this.hideBubble();
      } else if (this.openState && this.closingTimer === null) {
        this.render();
      }
    });

    if (typeof window !== "undefined") {
      window.addEventListener("resize", () => {
        if (this.openState) this.applyLayoutPositions(true);
      });
    }
  }

  public isOpen(): boolean {
    return this.openState;
  }

  private cancelClosingTimer(): void {
    if (this.closingTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.closingTimer);
      this.closingTimer = null;
    }
  }

  public open(anchor?: PetScreenAnchor): void {
    const pet = this.state.getActivePet();
    if (!pet || !this.mountEl) return;
    this.cancelClosingTimer();
    if (anchor) this.lastAnchor = anchor;
    this.openState = true;
    this.pageIndex = 0;
    this.lastLayoutSig = "";
    this.mountEl.hidden = false;
    this.mountEl.classList.remove("is-closing");
    this.mountEl.classList.add("open");
    this.render();
  }

  public close(): void {
    this.cancelClosingTimer();
    if (!this.openState) return;
    this.openState = false;
    this.lastLayoutSig = "";
    if (this.mountEl) {
      this.mountEl.classList.remove("open", "is-closing");
      this.mountEl.hidden = true;
      this.mountEl.innerHTML = "";
    }
    this.orbButtons = [];
    this.prevBtnEl = null;
    this.nextBtnEl = null;
    this.manageBtnEl = null;
  }

  private fadeCloseForAtmosphere(): void {
    if (!this.openState || !this.mountEl) return;
    this.cancelClosingTimer();
    this.mountEl.classList.add("is-closing");
    if (typeof window !== "undefined") {
      this.closingTimer = window.setTimeout(() => {
        this.closingTimer = null;
        this.close();
      }, 180);
    } else {
      this.close();
    }
  }

  public toggle(anchor?: PetScreenAnchor): void {
    if (this.openState && this.closingTimer === null) {
      this.close();
    } else {
      this.open(anchor);
    }
  }

  /** Instant adorable pet reaction + 3D Skill FX cycle (used for right-click directly on 3D pet). */
  public triggerQuickEmote(): void {
    const cycle: PetCommandType[] = ["cute", "attack", "cheer", "hello", "special"];
    const cmd = cycle[this.quickCycleIdx % cycle.length]!;
    this.quickCycleIdx++;
    if (this.state.issuePetCommand(cmd)) {
      const pet = this.state.getActivePet();
      if (pet) {
        this.cb.onLog(`[PET] ${pet.name}: ${PET_REACTION_BUBBLES[cmd].label}`);
      }
    }
  }

  /** Displays a cute floating reaction pill right above the 3D pet's head for ~2.4s. */
  public showReactionBubble(pet: PetSpec, cmd: PetCommandType, customText?: string): void {
    if (!this.bubbleEl) return;
    const preset = PET_REACTION_BUBBLES[cmd] ?? PET_REACTION_BUBBLES.cute;
    const text = customText ?? preset.label;
    const nick = this.state.getPetProgress(pet.id).nickname || pet.name;
    this.bubbleEl.innerHTML = `<span class="pet-bub-ico">${preset.icon}</span><span class="pet-bub-txt">${escapeHtml(text)}</span>`;
    this.bubbleEl.title = nick;
    this.bubbleEl.hidden = false;
    this.bubbleEl.classList.remove("is-pop");
    void this.bubbleEl.offsetWidth;
    this.bubbleEl.classList.add("is-pop");
    this.bubbleTimer = 2.4;
    if (this.lastAnchor) {
      this.positionBubble(this.lastAnchor);
    }
  }

  private hideBubble(): void {
    this.bubbleTimer = 0;
    this.lastBubblePosKey = "";
    if (this.bubbleEl) {
      this.bubbleEl.classList.remove("is-pop");
      this.bubbleEl.hidden = true;
    }
  }

  /**
   * 60fps in-place position sync tracking the live 3D pet's projected screen coordinates.
   * Zero DOM rebuilds; updates CSS coordinates only when moved by > 0.5px.
   */
  public updateAnchor(anchor: PetScreenAnchor, dt: number): void {
    this.lastAnchor = anchor;

    if (this.bubbleTimer > 0) {
      this.bubbleTimer = Math.max(0, this.bubbleTimer - dt);
      if (this.bubbleTimer <= 0) {
        this.hideBubble();
      } else if (anchor.visible) {
        this.positionBubble(anchor);
      } else if (this.bubbleEl) {
        this.bubbleEl.hidden = true;
      }
    }

    if (this.openState) {
      if (!anchor.visible || !this.state.getActivePet()) {
        if (this.mountEl) this.mountEl.hidden = true;
        return;
      }
      if (this.mountEl) this.mountEl.hidden = false;
      this.applyLayoutPositions(false);
    }
  }

  private computeActiveLayout(orbCount: number): RadialArcLayout {
    const vw = typeof window !== "undefined" ? Math.max(320, window.innerWidth || 1280) : 1280;
    const vh = typeof window !== "undefined" ? Math.max(320, window.innerHeight || 720) : 720;
    const compact = vw <= 760 || vh <= 540;
    const orbSizePx = compact ? 56 : 64;
    const margin = compact ? 8 : 16;

    const a = this.lastAnchor;
    const anchorX = a?.visible ? a.x : vw * 0.5;
    const petPxH = a?.visible ? Math.max(54, Math.abs(a.footY - a.headY)) : 92;
    const rawAnchorY = a?.visible ? a.headY + Math.min(28, petPxH * 0.22) : vh * 0.48;
    const desiredRadius = a?.visible
      ? Math.max(compact ? 124 : 148, a.radiusPx * 1.45)
      : compact
        ? 126
        : 152;

    return computeRadialArcLayout(orbCount, anchorX, rawAnchorY, desiredRadius, vw, vh, orbSizePx, {
      left: margin,
      right: vw - margin,
      top: compact ? 10 : 18,
      bottom: vh - (compact ? 14 : 20),
    });
  }

  private applyLayoutPositions(force: boolean): void {
    const n = this.orbButtons.length;
    if (n === 0) return;
    const vw = typeof window !== "undefined" ? window.innerWidth || 1280 : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight || 720 : 720;
    const layout = this.computeActiveLayout(n);
    const sig = `${Math.round(layout.centerX * 2)}:${Math.round(layout.centerY * 2)}:${Math.round(
      layout.radiusX * 2
    )}:${Math.round(layout.radiusY * 2)}:${vw}x${vh}:${n}`;
    if (!force && sig === this.lastLayoutSig) return;
    this.lastLayoutSig = sig;

    for (let i = 0; i < n; i++) {
      const btn = this.orbButtons[i];
      const pt = layout.orbs[i];
      if (!btn || !pt) continue;
      btn.style.left = `${pt.x.toFixed(1)}px`;
      btn.style.top = `${pt.y.toFixed(1)}px`;
      btn.style.width = `${layout.orbSizePx}px`;
      btn.style.height = `${layout.orbSizePx}px`;
    }

    if (this.prevBtnEl) {
      this.prevBtnEl.style.left = `${layout.prevBtn.x.toFixed(1)}px`;
      this.prevBtnEl.style.top = `${layout.prevBtn.y.toFixed(1)}px`;
    }
    if (this.nextBtnEl) {
      this.nextBtnEl.style.left = `${layout.nextBtn.x.toFixed(1)}px`;
      this.nextBtnEl.style.top = `${layout.nextBtn.y.toFixed(1)}px`;
    }
    if (this.manageBtnEl) {
      this.manageBtnEl.style.left = `${layout.pinBtn.x.toFixed(1)}px`;
      this.manageBtnEl.style.top = `${layout.pinBtn.y.toFixed(1)}px`;
    }
  }

  private positionBubble(anchor: PetScreenAnchor): void {
    if (!this.bubbleEl || typeof window === "undefined") return;
    const vw = window.innerWidth;
    const x = Math.round(Math.max(72, Math.min(vw - 72, anchor.x)));
    const y = Math.round(Math.max(38, anchor.headY - (this.openState ? 26 : 12)));
    const key = `${x},${y}`;
    if (key === this.lastBubblePosKey) return;
    this.lastBubblePosKey = key;
    this.bubbleEl.style.transform = `translate3d(calc(${x}px - 50%), calc(${y}px - 100%), 0)`;
  }

  private handleSelectAction(spec: PetRadialEmoteSpec, clickedBtn?: HTMLButtonElement): void {
    if (clickedBtn) {
      clickedBtn.classList.add("is-triggered");
    }
    const pet = this.state.getActivePet();
    if (!pet) return;

    if (spec.id === "feed") {
      const res = this.state.feedPet(undefined, "special");
      if (res.ok) {
        this.cb.onLog(
          `[PET] Fed ${res.petName} (Satiety ${res.satietyPct}% · Affinity ${res.intimacyPct}% · ${res.mood})`
        );
      } else {
        this.showReactionBubble(pet, "eat", "I'm full! ♥");
        this.cb.onLog(`[PET] ${res.reason ?? "Pet is full!"}`);
      }
      this.fadeCloseForAtmosphere();
      return;
    }

    const activeHold = this.cb.getActiveHold?.() ?? null;
    const cmd: PetCommandType =
      spec.holdKind && activeHold === spec.holdKind ? "stand" : spec.id;

    if (this.state.issuePetCommand(cmd)) {
      const skillSuffix =
        cmd === "attack" || cmd === "special"
          ? ` — ${pet.attackSkillName}`
          : cmd === "cheer"
            ? ` — ${pet.cheerSkillName}`
            : "";
      this.cb.onLog(`[PET] ${pet.name}: ${PET_REACTION_BUBBLES[cmd].label}${skillSuffix}`);
    }
    this.fadeCloseForAtmosphere();
  }

  private render(): void {
    if (!this.openState || !this.mountEl) return;
    const pet = this.state.getActivePet();
    if (!pet) return;

    const prog = this.state.getPetProgress(pet.id);
    const stepMax = getPetStepMaxIntimacy(pet, prog.evolutionStep);
    const satPct = computeSatietyPercent(prog.satiety);
    const intPct = computeIntimacyPercent(prog.intimacy, stepMax);
    const mood = computePetMood(satPct, intPct);
    const activeHold = this.cb.getActiveHold?.() ?? null;

    const pages = buildPetRadialEmotePages(pet, RADIAL_PAGE_SIZE);
    const totalPages = Math.max(1, pages.length);
    if (this.pageIndex >= totalPages) this.pageIndex = 0;
    if (this.pageIndex < 0) this.pageIndex = totalPages - 1;
    const currentPage = pages[this.pageIndex] ?? [];

    const orbsHtml = currentPage
      .map((item, idx) => {
        const isHeld = Boolean(item.holdKind && activeHold === item.holdKind);
        const iconGlyph = isHeld ? "🧍" : item.icon;
        let tooltip = `${prog.nickname} · ${item.label}`;
        if (isHeld) {
          tooltip = item.holdKind === "sleep" ? `Wake ${prog.nickname}` : `Stand Up (${prog.nickname})`;
        } else if (item.id === "feed") {
          tooltip = `Feed ${prog.nickname} (Satiety ${satPct}% · Affinity ${intPct}% · ${mood})`;
        } else if (item.id === "attack" || item.id === "special") {
          tooltip = `${prog.nickname} · ${pet.attackSkillName} (3D Skill FX)`;
        } else if (item.id === "cheer") {
          tooltip = `${prog.nickname} · ${pet.cheerSkillName} (Aura FX)`;
        }
        return `
          <button
            type="button"
            class="pp-orb${isHeld ? " is-active" : ""}${item.category === "fx" ? " is-equipped" : ""}"
            data-pet-orb="${escapeHtml(item.id)}"
            style="--pp-orb-i:${idx}"
            title="${escapeHtml(tooltip)}"
            aria-label="${escapeHtml(tooltip)}"
          >
            <span class="pp-orb-ico" aria-hidden="true">${iconGlyph}</span>
          </button>
        `;
      })
      .join("");

    const wingsHtml =
      totalPages > 1
        ? `
          <button type="button" class="pp-wing-btn" data-pet-page="prev" title="Previous Pet Emotes (${this.pageIndex + 1}/${totalPages})" aria-label="Previous Pet Emotes">‹</button>
          <button type="button" class="pp-wing-btn" data-pet-page="next" title="More Pet Emotes (${this.pageIndex + 1}/${totalPages})" aria-label="More Pet Emotes">›</button>
        `
        : "";

    const manageHtml = `<button type="button" class="pp-wing-btn is-gold" data-pet-manage="1" title="${escapeHtml(`${prog.nickname} · ${mood} · Satiety ${satPct}% · Open Pets & Mounts (U)`)}" aria-label="Open Pets and Mounts">🐾</button>`;

    this.mountEl.innerHTML = `
      <div class="pp-radial-stage" role="dialog" aria-label="${escapeHtml(prog.nickname)} Quick Emotes">
        ${orbsHtml}
        ${wingsHtml}
        ${manageHtml}
      </div>
    `;

    this.orbButtons = Array.from(this.mountEl.querySelectorAll<HTMLButtonElement>(".pp-orb"));
    this.prevBtnEl = this.mountEl.querySelector<HTMLButtonElement>('[data-pet-page="prev"]');
    this.nextBtnEl = this.mountEl.querySelector<HTMLButtonElement>('[data-pet-page="next"]');
    this.manageBtnEl = this.mountEl.querySelector<HTMLButtonElement>('[data-pet-manage="1"]');

    this.orbButtons.forEach((btn, idx) => {
      const spec = currentPage[idx];
      if (!spec) return;
      btn.addEventListener("pointerdown", (e) => e.stopPropagation());
      btn.onclick = (e) => {
        e.stopPropagation();
        this.handleSelectAction(spec, btn);
      };
    });

    this.prevBtnEl?.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.prevBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.pageIndex = (this.pageIndex - 1 + totalPages) % totalPages;
      this.render();
    });

    this.nextBtnEl?.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.nextBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.pageIndex = (this.pageIndex + 1) % totalPages;
      this.render();
    });

    this.manageBtnEl?.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.manageBtnEl?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.close();
      this.cb.onOpenCompanions();
    });

    this.applyLayoutPositions(true);
  }
}

/**
 * Interactive 3D-Anchored Pet Emote Popover & Floating Reaction Bubble (`petEmotePopoverUi.ts`).
 *
 * Clicking/tapping directly on the live 3D Pet Companion pops open a sleek, non-blocking
 * quick-action popover anchored right above the pet's real 3D head (automatically clamped
 * inside desktop & compact mobile viewport safe bounds, tracking the pet smoothly each frame).
 *
 * Also drives `#el-pet-bubble` — a cute floating reaction pill (`♥`, `♪`, `★`, `🍎`, `Zzz`, `⚡`)
 * that pops over the 3D pet's head whenever an emote, feed, or right-click pet interaction triggers.
 */
import {
  CompanionState,
  computeIntimacyPercent,
  computePetMood,
  computeSatietyPercent,
  getPetStepMaxIntimacy,
} from "../companions/companionState.ts";
import { clampPetPopoverPosition } from "../companions/mountSeating.ts";
import type { PetCommandType, PetSpec } from "../companions/types";
import type { PetScreenAnchor } from "../scene/companionManager";

export interface PetEmotePopoverCallbacks {
  onOpenCompanions: () => void;
  onLog: (msg: string) => void;
}

export const PET_REACTION_BUBBLES: Record<PetCommandType, { icon: string; label: string }> = {
  hello: { icon: "👋", label: "Hi there! ♪" },
  cute: { icon: "💖", label: "Cute! ♥" },
  cheer: { icon: "✨", label: "Go, go! ★" },
  eat: { icon: "🍎", label: "Yummy! ♥" },
  sit: { icon: "🪑", label: "Resting..." },
  sleep: { icon: "💤", label: "Zzz..." },
  attack: { icon: "⚡", label: "Special!" },
};

const QUICK_EMOTE_BUTTONS: ReadonlyArray<{
  cmd: PetCommandType | "feed";
  icon: string;
  label: string;
}> = [
  { cmd: "hello", icon: "👋", label: "Hello" },
  { cmd: "cute", icon: "✨", label: "Cute" },
  { cmd: "cheer", icon: "📣", label: "Cheer" },
  { cmd: "feed", icon: "🍎", label: "Feed" },
  { cmd: "sit", icon: "🪑", label: "Sit" },
  { cmd: "sleep", icon: "💤", label: "Sleep" },
  { cmd: "attack", icon: "⚡", label: "Skill" },
];

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class PetEmotePopoverUi {
  private readonly popoverEl: HTMLElement | null;
  private readonly bubbleEl: HTMLElement | null;
  private readonly state: CompanionState;
  private readonly cb: PetEmotePopoverCallbacks;
  private readonly assetBase: string;

  private openState = false;
  private bubbleTimer = 0;
  private lastAnchor: PetScreenAnchor | null = null;
  private lastPosKey = "";
  private lastBubblePosKey = "";
  private quickCycleIdx = 0;

  constructor(
    popoverEl: HTMLElement | null,
    bubbleEl: HTMLElement | null,
    state: CompanionState,
    cb: PetEmotePopoverCallbacks,
    assetBase = "/staging/assets"
  ) {
    this.popoverEl = popoverEl;
    this.bubbleEl = bubbleEl;
    this.state = state;
    this.cb = cb;
    this.assetBase = assetBase;
    this.bindEvents();
    this.state.onChange(() => {
      if (!this.state.getActivePet()) {
        this.close();
        this.hideBubble();
      } else if (this.openState) {
        this.renderContent();
      }
    });
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(anchor?: PetScreenAnchor): void {
    const pet = this.state.getActivePet();
    if (!pet || !this.popoverEl) return;
    if (anchor) this.lastAnchor = anchor;
    this.openState = true;
    this.renderContent();
    this.popoverEl.hidden = false;
    this.popoverEl.classList.add("is-open");
    if (this.lastAnchor) {
      this.positionPopover(this.lastAnchor);
    }
  }

  public close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.lastPosKey = "";
    if (this.popoverEl) {
      this.popoverEl.classList.remove("is-open");
      this.popoverEl.hidden = true;
    }
  }

  public toggle(anchor?: PetScreenAnchor): void {
    if (this.openState) {
      this.close();
    } else {
      this.open(anchor);
    }
  }

  /** Instant adorable pet reaction (used for right-click / quick pet interaction). */
  public triggerQuickEmote(): void {
    const cycle: PetCommandType[] = ["cute", "hello", "cheer", "attack"];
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
    // Force animation restart cleanly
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

  /** Updates screen-space tracking for both the floating popover and reaction bubble (0 idle DOM churn). */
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
        if (this.popoverEl) this.popoverEl.hidden = true;
        return;
      }
      if (this.popoverEl) this.popoverEl.hidden = false;
      this.positionPopover(anchor);
    }
  }

  private positionPopover(anchor: PetScreenAnchor): void {
    if (!this.popoverEl || typeof window === "undefined") return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = this.popoverEl.offsetWidth || 268;
    const h = this.popoverEl.offsetHeight || 138;
    const pos = clampPetPopoverPosition(anchor.x, anchor.headY, w, h, vw, vh, 10);
    const key = `${pos.left},${pos.top},${pos.placement}`;
    if (key === this.lastPosKey) return;
    this.lastPosKey = key;
    this.popoverEl.style.transform = `translate3d(${pos.left}px, ${pos.top}px, 0)`;
    this.popoverEl.dataset.placement = pos.placement;
  }

  private positionBubble(anchor: PetScreenAnchor): void {
    if (!this.bubbleEl || typeof window === "undefined") return;
    const vw = window.innerWidth;
    const x = Math.round(Math.max(72, Math.min(vw - 72, anchor.x)));
    const y = Math.round(Math.max(38, anchor.headY - (this.openState ? 152 : 12)));
    const key = `${x},${y}`;
    if (key === this.lastBubblePosKey) return;
    this.lastBubblePosKey = key;
    this.bubbleEl.style.transform = `translate3d(calc(${x}px - 50%), calc(${y}px - 100%), 0)`;
  }

  private renderContent(): void {
    if (!this.popoverEl) return;
    const pet = this.state.getActivePet();
    if (!pet) return;
    const prog = this.state.getPetProgress(pet.id);
    const stepMax = getPetStepMaxIntimacy(pet, prog.evolutionStep);
    const satPct = computeSatietyPercent(prog.satiety);
    const intPct = computeIntimacyPercent(prog.intimacy, stepMax);
    const mood = computePetMood(satPct, intPct);

    const btns = QUICK_EMOTE_BUTTONS.map(
      (b) => `
        <button type="button" class="pet-pop-btn ${b.cmd === "feed" ? "is-feed" : ""}" data-pet-pop-cmd="${b.cmd}">
          <span class="pet-pop-btn-ico">${b.icon}</span>
          <span class="pet-pop-btn-lbl">${b.label}</span>
        </button>
      `
    ).join("");

    this.popoverEl.innerHTML = `
      <div class="pet-pop-head">
        <img class="pet-pop-ico" src="${this.assetBase}/${pet.iconPath}" alt="${escapeHtml(pet.name)}" />
        <div class="pet-pop-meta">
          <div class="pet-pop-name">${escapeHtml(prog.nickname)} <span class="pet-pop-mood">${mood}</span></div>
          <div class="pet-pop-stats">Satiety <b>${satPct}%</b> · Affinity <b>${intPct}%</b></div>
        </div>
        <button type="button" class="pet-pop-close" data-pet-pop-close="1" aria-label="Close Pet Emotes">✕</button>
      </div>
      <div class="pet-pop-grid">${btns}</div>
      <div class="pet-pop-foot">
        <button type="button" class="pet-pop-link" data-pet-pop-manage="1">🐾 All Pets &amp; Mounts (U)</button>
        <span class="pet-pop-tip">Right-click pet: quick emote</span>
      </div>
    `;
  }

  private bindEvents(): void {
    if (!this.popoverEl) return;
    this.popoverEl.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
    });
    this.popoverEl.addEventListener("click", (e) => {
      e.stopPropagation();
      const target = e.target as HTMLElement | null;
      if (!target) return;

      if (target.closest("[data-pet-pop-close]")) {
        this.close();
        return;
      }

      if (target.closest("[data-pet-pop-manage]")) {
        this.close();
        this.cb.onOpenCompanions();
        return;
      }

      const cmdBtn = target.closest<HTMLButtonElement>("[data-pet-pop-cmd]");
      if (cmdBtn?.dataset.petPopCmd) {
        const raw = cmdBtn.dataset.petPopCmd;
        const pet = this.state.getActivePet();
        if (raw === "feed") {
          const res = this.state.feedPet(undefined, "special");
          if (res.ok) {
            this.cb.onLog(
              `[PET] Fed ${res.petName} (Satiety ${res.satietyPct}% · Affinity ${res.intimacyPct}% · ${res.mood})`
            );
            this.renderContent();
          } else {
            if (pet) this.showReactionBubble(pet, "eat", "I'm full! ♥");
            this.cb.onLog(`[PET] ${res.reason ?? "Pet is full!"}`);
          }
          return;
        }
        const cmd = raw as PetCommandType;
        if (this.state.issuePetCommand(cmd) && pet) {
          this.cb.onLog(`[PET] ${pet.name}: ${PET_REACTION_BUBBLES[cmd].label}`);
        }
      }
    });
  }
}

/**
 * Mobile-First Multi-Touch Gamepad Controller preserving 100% Elsword Desktop Keymapping Conventions:
 *   - Left Thumb Pad: Smooth slideable `←` / `→` D-pad with authentic `←←`/`→→` double-tap Dash,
 *     dedicated `SHIFT` Dash hold, and `↑` Jump button.
 *   - Right Thumb Combat Arc: Large primary `Z` (Slash) & `X` (Heavy) buttons surrounded by an
 *     ergonomic 4-skill fan displaying the active bar (`A S D C` ↔ `Q W E R`), `SPACE` bar swap,
 *     and `CTRL` Awakening orb.
 *   - Syncs live with `SkillTreeController` re-equips, cooldowns, MP availability, and `Space` swaps.
 */
import type { EquippedSlotInfo } from "../skills/types";
import type { PlayerPose } from "../wasm/coreBridge";
import type { InputController } from "./inputController";

const SLOT_A_KEYS = ["A", "S", "D", "C"] as const;
const SLOT_B_KEYS = ["Q", "W", "E", "R"] as const;

function vibrateTap(ms = 10): void {
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore unsupported or restricted haptics
  }
}

export class MobileTouchControls {
  private readonly input: InputController;
  private readonly dpadTrack: HTMLElement | null;
  private readonly btnLeft: HTMLElement | null;
  private readonly btnRight: HTMLElement | null;
  private readonly btnUp: HTMLElement | null;
  private readonly btnDash: HTMLElement | null;
  private readonly btnZ: HTMLElement | null;
  private readonly btnX: HTMLElement | null;
  private readonly btnSwap: HTMLElement | null;
  private readonly btnAwake: HTMLElement | null;
  private readonly swapBadge: HTMLElement | null;
  private readonly skillBtns: HTMLButtonElement[] = [];

  private activeDpadPointer: number | null = null;
  private equippedSlots: EquippedSlotInfo[] = [];
  private activeBar: "A" | "B" = "A";
  private forceTouchMode = false;

  constructor(input: InputController) {
    this.input = input;
    this.dpadTrack = document.getElementById("touch-dpad-track");
    this.btnLeft = document.getElementById("touch-left");
    this.btnRight = document.getElementById("touch-right");
    this.btnUp = document.getElementById("touch-up");
    this.btnDash = document.getElementById("touch-dash");
    this.btnZ = document.getElementById("touch-z");
    this.btnX = document.getElementById("touch-x");
    this.btnSwap = document.getElementById("touch-swap");
    this.btnAwake = document.getElementById("touch-awake");
    this.swapBadge = document.getElementById("touch-swap-lbl");

    for (let i = 1; i <= 4; i++) {
      const el = document.getElementById(`touch-sk-${i}`) as HTMLButtonElement | null;
      if (el) this.skillBtns.push(el);
    }

    this.bindDpad();
    this.bindActionButtons();
    this.bindPortraitDismiss();
    this.syncLayoutMode();
    window.addEventListener("resize", () => this.syncLayoutMode());
  }

  /** Automatically enables mobile-first touch layout on coarse pointers or viewports <= 1024px. */
  syncLayoutMode(): void {
    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const compact = window.innerWidth <= 1024 || window.innerHeight <= 540;
    const enableMobile = this.forceTouchMode || coarse || compact;
    document.body.classList.toggle("mobile-ui", enableMobile);
    document.body.classList.toggle("force-touch", this.forceTouchMode);

    const toggleBtn = document.getElementById("btn-toggle-touch");
    if (toggleBtn) {
      toggleBtn.classList.toggle("active", enableMobile);
    }
  }

  toggleForceTouchMode(): boolean {
    this.forceTouchMode = !this.forceTouchMode;
    this.syncLayoutMode();
    return this.forceTouchMode;
  }

  private bindPortraitDismiss(): void {
    document.getElementById("btn-dismiss-rotate")?.addEventListener("click", () => {
      document.body.classList.add("allow-portrait");
    });
  }

  /** Slideable multi-touch left-thumb D-pad supporting smooth ←/→ drag AND ←←/→→ double-tap Dash! */
  private bindDpad(): void {
    const track = this.dpadTrack;
    if (!track) return;

    const evalDirFromEvent = (e: PointerEvent): { dir: -1 | 0 | 1; sprint: boolean } => {
      const rect = track.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width); // 0..1
      const offset = (relX - 0.5) * 2; // -1..+1
      if (Math.abs(offset) < 0.14) return { dir: 0, sprint: false };
      const dir: -1 | 1 = offset < 0 ? -1 : 1;
      // Pushing all the way to the outer edge (>= 82% throw) engages sprint cleanly too!
      const sprint = Math.abs(offset) >= 0.84;
      return { dir, sprint };
    };

    const setHighlight = (dir: -1 | 0 | 1) => {
      this.btnLeft?.classList.toggle("pressed", dir === -1);
      this.btnRight?.classList.toggle("pressed", dir === 1);
    };

    track.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.activeDpadPointer = e.pointerId;
      try {
        track.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic events
      }
      const { dir, sprint } = evalDirFromEvent(e);
      this.input.setVirtualMove(dir, sprint);
      setHighlight(dir);
    });

    track.addEventListener("pointermove", (e) => {
      if (e.pointerId !== this.activeDpadPointer) return;
      e.preventDefault();
      const { dir, sprint } = evalDirFromEvent(e);
      this.input.setVirtualMove(dir, sprint);
      setHighlight(dir);
    });

    const releaseDpad = (e: PointerEvent) => {
      if (e.pointerId !== this.activeDpadPointer) return;
      this.activeDpadPointer = null;
      this.input.setVirtualMove(0, false);
      setHighlight(0);
    };
    track.addEventListener("pointerup", releaseDpad);
    track.addEventListener("pointercancel", releaseDpad);

    // Jump (↑)
    this.btnUp?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.btnUp?.classList.add("pressed");
      this.input.queueJump();
      vibrateTap(8);
    });
    const relUp = () => this.btnUp?.classList.remove("pressed");
    this.btnUp?.addEventListener("pointerup", relUp);
    this.btnUp?.addEventListener("pointercancel", relUp);

    // Dedicated Dash / Shift hold button
    this.btnDash?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.btnDash?.classList.add("pressed");
      this.input.setVirtualDash(true);
      vibrateTap(8);
    });
    const relDash = () => {
      this.btnDash?.classList.remove("pressed");
      this.input.setVirtualDash(false);
    };
    this.btnDash?.addEventListener("pointerup", relDash);
    this.btnDash?.addEventListener("pointercancel", relDash);
  }

  private bindActionButtons(): void {
    const bindTap = (el: HTMLElement | null, onPress: () => void, hapticMs = 10) => {
      if (!el) return;
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        el.classList.add("pressed");
        onPress();
        vibrateTap(hapticMs);
      });
      const release = () => el.classList.remove("pressed");
      el.addEventListener("pointerup", release);
      el.addEventListener("pointercancel", release);
    };

    bindTap(this.btnZ, () => this.input.queueAttack("z"), 8);
    bindTap(this.btnX, () => this.input.queueAttack("x"), 12);
    bindTap(this.btnSwap, () => this.input.swapSkillBar(), 10);
    bindTap(this.btnAwake, () => this.input.queueAwake(), 18);

    this.skillBtns.forEach((btn, idx) => {
      bindTap(btn, () => this.input.triggerPrimarySlot(idx + 1), 14);
    });
  }

  /** Syncs the 4-button radial skill arc with live equipped skills & active A/B bar. */
  applyEquippedSlots(slots: EquippedSlotInfo[]): void {
    this.equippedSlots = slots;
    this.refreshSkillArc();
  }

  syncActiveBar(bar: "A" | "B"): void {
    this.activeBar = bar;
    if (this.swapBadge) {
      this.swapBadge.textContent = bar;
    }
    this.refreshSkillArc();
  }

  private refreshSkillArc(): void {
    const offset = this.activeBar === "A" ? 0 : 4;
    const keys = this.activeBar === "A" ? SLOT_A_KEYS : SLOT_B_KEYS;
    for (let i = 0; i < this.skillBtns.length; i++) {
      const btn = this.skillBtns[i];
      const info = this.equippedSlots[offset + i];
      const keyEl = btn.querySelector(".tk-key");
      if (keyEl) keyEl.textContent = keys[i];
      if (!info) continue;
      btn.dataset.cost = String(Math.round(info.mpCost));
      btn.dataset.playableSlot = String(info.playableSlot);
      btn.title = `[${keys[i]}] ${info.name}`;
      const img = btn.querySelector("img");
      if (img) {
        img.src = info.iconUrl;
        img.alt = info.name;
      }
      const mpEl = btn.querySelector(".tk-mp");
      if (mpEl) mpEl.textContent = info.mpCost > 0 ? String(Math.round(info.mpCost)) : "0";
    }
  }

  /** Updates live cooldown numbers & MP-shortage tint on the 4-button mobile skill arc. */
  update(pose: PlayerPose): void {
    for (const btn of this.skillBtns) {
      const playableIdx = Number(btn.dataset.playableSlot ?? "0") - 1;
      const cd = playableIdx >= 0 ? (pose.cooldowns[playableIdx] ?? 0) : 0;
      const cost = Number(btn.dataset.cost ?? "0");
      const cdEl = btn.querySelector(".tk-cd") as HTMLElement | null;
      if (cd > 0.05) {
        btn.classList.add("on-cd");
        if (cdEl) cdEl.textContent = `${cd.toFixed(1)}`;
      } else {
        btn.classList.remove("on-cd");
      }
      btn.classList.toggle("oom", cd <= 0.05 && pose.mp + 0.01 < cost);
    }
    this.btnAwake?.classList.toggle("awakened", pose.awakened_secs > 0);
  }
}

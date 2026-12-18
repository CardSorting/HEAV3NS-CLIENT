/**
 * Mobile-First Multi-Touch Gamepad Controller preserving 100% Elsword Desktop Keymapping Conventions:
 *   - Left Thumb: Circular clear glass virtual analog joystick:
 *       * Inner horizontal throw (← / →): Walk
 *       * Outer ring throw (|nx| >= 0.72) or double-flick (←← / →→): Dash / Sprint
 *       * Upward throw (↑ / ↖ / ↗): Jump / Dash-Jump (edge-latched with hysteresis)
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

export interface JoystickSample {
  /** Clamped visual knob offset in CSS pixels. */
  knobX: number;
  knobY: number;
  /** Normalized -1..+1 axes relative to maxRadius. */
  nx: number;
  ny: number;
  /** Discrete 2.5D horizontal move direction mapped to desktop ← / →. */
  dir: -1 | 0 | 1;
  /** True when pushed past the outer dash ring. */
  sprint: boolean;
  /** True when pushed into the upward jump zone (↑ / ↖ / ↗). */
  jumpZone: boolean;
  /** True when pushed downward (↓). */
  downZone: boolean;
}

/**
 * Pure circular joystick evaluator (Node-testable, zero DOM dependencies):
 * Clamps (dx, dy) to a circular boundary of `maxRadius` and maps the analog vector
 * cleanly onto Elsword 2.5D desktop movement conventions (←/→ walk, outer-ring dash, ↑ jump).
 */
export function evaluateJoystickVector(dx: number, dy: number, maxRadius = 42): JoystickSample {
  const safeMax = Math.max(1, maxRadius);
  const dist = Math.hypot(dx, dy);
  const scale = dist > safeMax ? safeMax / dist : 1;
  const knobX = dx * scale;
  const knobY = dy * scale;
  const nx = knobX / safeMax;
  const ny = knobY / safeMax;

  let dir: -1 | 0 | 1 = 0;
  if (Math.abs(nx) >= 0.16) {
    dir = nx < 0 ? -1 : 1;
  }
  const sprint = dir !== 0 && Math.abs(nx) >= 0.72;
  const jumpZone = ny <= -0.56;
  const downZone = ny >= 0.56;

  return { knobX, knobY, nx, ny, dir, sprint, jumpZone, downZone };
}

/**
 * Pure orientation guard (Node-testable, zero DOM dependencies):
 * Locks gameplay on mobile/touch viewports whenever height > width (portrait).
 */
export function isMobilePortraitLocked(
  viewportWidth: number,
  viewportHeight: number,
  isMobileUi: boolean
): boolean {
  if (!isMobileUi) return false;
  return viewportHeight > viewportWidth;
}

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
  private readonly joyBase: HTMLElement | null;
  private readonly joyKnob: HTMLElement | null;
  private readonly dirUp: HTMLElement | null;
  private readonly dirLeft: HTMLElement | null;
  private readonly dirRight: HTMLElement | null;
  private readonly dirDown: HTMLElement | null;
  private readonly btnZ: HTMLElement | null;
  private readonly btnX: HTMLElement | null;
  private readonly btnSwap: HTMLElement | null;
  private readonly btnAwake: HTMLElement | null;
  private readonly swapBadge: HTMLElement | null;
  private readonly skillBtns: HTMLButtonElement[] = [];

  private activeJoyPointer: number | null = null;
  private jumpLatched = false;
  private equippedSlots: EquippedSlotInfo[] = [];
  private activeBar: "A" | "B" = "A";
  private forceTouchMode = false;
  private menuOpen = false;
  private mapPopoverOpen = false;
  private combatActionsEnabled = true;
  private portraitLocked = false;
  private onOpenWindow?: (winId: string) => void;
  private onPortraitLockChanged?: (locked: boolean) => void;

  constructor(input: InputController, opts?: { onOpenWindow?: (winId: string) => void }) {
    this.input = input;
    this.onOpenWindow = opts?.onOpenWindow;
    this.joyBase = document.getElementById("touch-joystick");
    this.joyKnob = document.getElementById("touch-joy-knob");
    this.dirUp = this.joyBase?.querySelector(".dir-up") ?? null;
    this.dirLeft = this.joyBase?.querySelector(".dir-left") ?? null;
    this.dirRight = this.joyBase?.querySelector(".dir-right") ?? null;
    this.dirDown = this.joyBase?.querySelector(".dir-down") ?? null;
    this.btnZ = document.getElementById("touch-z");
    this.btnX = document.getElementById("touch-x");
    this.btnSwap = document.getElementById("touch-swap");
    this.btnAwake = document.getElementById("touch-awake");
    this.swapBadge = document.getElementById("touch-swap-lbl");

    for (let i = 1; i <= 4; i++) {
      const el = document.getElementById(`touch-sk-${i}`) as HTMLButtonElement | null;
      if (el) this.skillBtns.push(el);
    }

    this.bindJoystick();
    this.bindActionButtons();
    this.bindMobileDrawerAndPopovers();
    this.bindLandscapeLockButton();
    this.syncLayoutMode();
    window.addEventListener("resize", () => this.syncLayoutMode());
    window.addEventListener("orientationchange", () => this.syncLayoutMode());
  }

  setWindowOpener(fn: (winId: string) => void): void {
    this.onOpenWindow = fn;
  }

  setPortraitLockHandler(fn: (locked: boolean) => void): void {
    this.onPortraitLockChanged = fn;
    fn(this.portraitLocked);
  }

  isPortraitLocked(): boolean {
    return this.portraitLocked;
  }

  setMenuDrawerOpen(open: boolean): void {
    this.menuOpen = open;
    document.getElementById("mob-menu-drawer")?.classList.toggle("open", open);
    document.getElementById("mob-menu-backdrop")?.classList.toggle("open", open);
    document.getElementById("mob-btn-menu")?.classList.toggle("active", open);
  }

  toggleMapPopover(): boolean {
    this.mapPopoverOpen = !this.mapPopoverOpen;
    document.body.classList.toggle("mob-map-open", this.mapPopoverOpen);
    document.getElementById("mob-btn-map")?.classList.toggle("active", this.mapPopoverOpen);
    document.getElementById("mob-drawer-map")?.classList.toggle("active", this.mapPopoverOpen);
    return this.mapPopoverOpen;
  }

  syncNetworkState(state: "online" | "connecting" | "disconnected" | "offline"): void {
    const dot = document.getElementById("mob-net-dot");
    if (dot) {
      dot.classList.toggle("online", state === "online");
      dot.classList.toggle("connecting", state === "connecting");
    }
  }

  private bindMobileDrawerAndPopovers(): void {
    document.getElementById("mob-btn-menu")?.addEventListener("click", () => {
      this.setMenuDrawerOpen(!this.menuOpen);
    });
    document.getElementById("mob-menu-close")?.addEventListener("click", () => {
      this.setMenuDrawerOpen(false);
    });
    document.getElementById("mob-menu-backdrop")?.addEventListener("click", () => {
      this.setMenuDrawerOpen(false);
    });
    document.getElementById("mob-btn-map")?.addEventListener("click", () => {
      this.toggleMapPopover();
    });
    document.getElementById("mob-drawer-map")?.addEventListener("click", () => {
      this.toggleMapPopover();
      this.setMenuDrawerOpen(false);
    });
    document.getElementById("mob-drawer-touch")?.addEventListener("click", () => {
      this.setMenuDrawerOpen(false);
      if (this.forceTouchMode) {
        this.toggleForceTouchMode();
      } else {
        this.onOpenWindow?.("win-help");
      }
    });

    document.querySelectorAll<HTMLButtonElement>(".mob-drawer-card[data-mob-win]").forEach((card) => {
      card.addEventListener("click", () => {
        const winId = card.dataset.mobWin;
        this.setMenuDrawerOpen(false);
        if (winId) {
          this.onOpenWindow?.(winId);
        }
      });
    });
  }

  /** Automatically enables mobile-first touch layout on coarse pointers or viewports <= 1024px and locks portrait out. */
  syncLayoutMode(): void {
    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const compact = window.innerWidth <= 1024 || window.innerHeight <= 540;
    const enableMobile = this.forceTouchMode || coarse || compact;
    const nextPortraitLocked = isMobilePortraitLocked(window.innerWidth, window.innerHeight, enableMobile);

    document.body.classList.toggle("mobile-ui", enableMobile);
    document.body.classList.toggle("force-touch", this.forceTouchMode);
    document.body.classList.toggle("portrait-locked", nextPortraitLocked);

    if (!enableMobile || nextPortraitLocked) {
      this.setMenuDrawerOpen(false);
    }
    if (nextPortraitLocked) {
      this.activeJoyPointer = null;
      this.jumpLatched = false;
      this.input.setVirtualMove(0, false);
    }
    if (nextPortraitLocked !== this.portraitLocked) {
      this.portraitLocked = nextPortraitLocked;
      this.onPortraitLockChanged?.(nextPortraitLocked);
    }

    const toggleBtn = document.getElementById("btn-toggle-touch");
    if (toggleBtn) {
      toggleBtn.classList.toggle("active", enableMobile);
    }
    const drawerTouchBtn = document.getElementById("mob-drawer-touch");
    if (drawerTouchBtn) {
      drawerTouchBtn.textContent = this.forceTouchMode ? "🖥 Exit Touch HUD" : "⚙ Key Settings";
    }
  }

  toggleForceTouchMode(): boolean {
    this.forceTouchMode = !this.forceTouchMode;
    this.syncLayoutMode();
    window.dispatchEvent(new Event("resize"));
    return this.forceTouchMode;
  }

  private async tryLockLandscapeOrientation(): Promise<void> {
    try {
      const root = document.documentElement;
      if (root.requestFullscreen && !document.fullscreenElement) {
        await root.requestFullscreen();
      }
    } catch {
      // Browsers without Fullscreen API (e.g. iOS Safari) require physical device rotation
    }
    try {
      const orient = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      if (orient?.lock) {
        await orient.lock("landscape");
      }
    } catch {
      // Orientation lock unsupported outside fullscreen/PWA; blocking overlay remains active until rotated
    }
    this.syncLayoutMode();
  }

  private bindLandscapeLockButton(): void {
    document.getElementById("btn-lock-landscape")?.addEventListener("click", () => {
      void this.tryLockLandscapeOrientation();
    });
  }

  /** Circular clear glass virtual joystick with 360° analog throw, outer-ring Dash, and ↑ Jump. */
  private bindJoystick(): void {
    const base = this.joyBase;
    const knob = this.joyKnob;
    if (!base || !knob) return;

    const applySample = (e: PointerEvent) => {
      const rect = base.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const maxRadius = Math.max(24, rect.width * 0.5 - 21);
      const sample = evaluateJoystickVector(e.clientX - cx, e.clientY - cy, maxRadius);

      knob.style.transform = `translate3d(${sample.knobX.toFixed(1)}px, ${sample.knobY.toFixed(1)}px, 0px)`;
      base.classList.toggle("dashing", sample.sprint);
      this.dirLeft?.classList.toggle("lit", sample.dir === -1);
      this.dirRight?.classList.toggle("lit", sample.dir === 1);
      this.dirUp?.classList.toggle("lit", sample.jumpZone);
      this.dirDown?.classList.toggle("lit", sample.downZone);

      this.input.setVirtualMove(sample.dir, sample.sprint);

      if (sample.jumpZone && !this.jumpLatched) {
        this.jumpLatched = true;
        this.input.queueJump();
        vibrateTap(8);
      } else if (sample.ny > -0.32) {
        this.jumpLatched = false;
      }
    };

    const resetJoystick = () => {
      this.activeJoyPointer = null;
      this.jumpLatched = false;
      base.classList.remove("active", "dashing");
      knob.style.transform = "translate3d(0px, 0px, 0px)";
      this.dirLeft?.classList.remove("lit");
      this.dirRight?.classList.remove("lit");
      this.dirUp?.classList.remove("lit");
      this.dirDown?.classList.remove("lit");
      this.input.setVirtualMove(0, false);
    };

    base.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.activeJoyPointer = e.pointerId;
      base.classList.add("active");
      try {
        base.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic events
      }
      applySample(e);
    });

    base.addEventListener("pointermove", (e) => {
      if (e.pointerId !== this.activeJoyPointer) return;
      e.preventDefault();
      applySample(e);
    });

    const onRelease = (e: PointerEvent) => {
      if (e.pointerId !== this.activeJoyPointer) return;
      resetJoystick();
    };
    base.addEventListener("pointerup", onRelease);
    base.addEventListener("pointercancel", onRelease);
  }

  private bindActionButtons(): void {
    const bindTap = (el: HTMLElement | null, onPress: () => void, hapticMs = 10) => {
      if (!el) return;
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        if (!this.combatActionsEnabled) {
          onPress();
          return;
        }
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

  /** Enables or disables the right-thumb Z/X/Skill/Awaken combat arc while preserving the left movement joystick. */
  setCombatActionsEnabled(enabled: boolean): void {
    this.combatActionsEnabled = enabled;
    const combatCluster = document.querySelector("#el-mobile-controls .mob-right-cluster");
    combatCluster?.classList.toggle("is-visual-only", !enabled);
    const allActionEls: Array<HTMLElement | null> = [
      this.btnZ,
      this.btnX,
      this.btnSwap,
      this.btnAwake,
      ...this.skillBtns,
    ];
    for (const el of allActionEls) {
      if (!el) continue;
      el.classList.toggle("visual-only-locked", !enabled);
      if ("disabled" in el) {
        (el as HTMLButtonElement).disabled = !enabled;
      }
    }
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

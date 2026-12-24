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
import {
  formatCompactSkillLabel,
  type DynamicLaneSnapshot,
} from "../skills/dynamicSkillRotator.ts";
import type { EquippedSlotInfo } from "../skills/types";
import { bindDragScroll } from "../ui/touchDragScroll.ts";
import type { PlayerPose } from "../wasm/coreBridge";
import type { InputController } from "./inputController";

const SLOT_A_KEYS = ["A", "S", "D", "C"] as const;
const SLOT_B_KEYS = ["Q", "W", "E", "R"] as const;
const DYN_RING_CIRCUMFERENCE = 2 * Math.PI * 25;

export interface DockPageMetrics {
  readonly scrollable: boolean;
  readonly canScrollLeft: boolean;
  readonly canScrollRight: boolean;
  readonly currentPage: number;
  readonly totalPages: number;
  readonly thumbWidthPct: number;
  readonly thumbTravelPct: number;
}

/**
 * Pure deterministic dock carousel pager math (Node-testable, zero DOM dependencies):
 * Computes page count, active page index, arrow enablement, and progress-thumb geometry
 * for the single-row budgeted mobile action dock.
 */
export function computeDockPageMetrics(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number
): DockPageMetrics {
  const safeClient = Math.max(0, clientWidth);
  const safeScroll = Math.max(safeClient, scrollWidth);
  const maxScroll = Math.max(0, safeScroll - safeClient);
  const scrollable = maxScroll > 4 && safeClient > 0;
  if (!scrollable) {
    return {
      scrollable: false,
      canScrollLeft: false,
      canScrollRight: false,
      currentPage: 1,
      totalPages: 1,
      thumbWidthPct: 100,
      thumbTravelPct: 0,
    };
  }
  const clampedLeft = Math.max(0, Math.min(maxScroll, scrollLeft));
  const totalPages = Math.max(2, Math.ceil(safeScroll / Math.max(1, safeClient - 8)));
  const progress = maxScroll > 0 ? clampedLeft / maxScroll : 0;
  const currentPage = Math.min(
    totalPages,
    Math.max(1, Math.round(progress * (totalPages - 1)) + 1)
  );
  const ratio = Math.max(0.2, Math.min(1, safeClient / safeScroll));
  const thumbWidthPct = ratio * 100;
  const thumbTravelPct = ((100 - thumbWidthPct) / thumbWidthPct) * 100 * progress;
  return {
    scrollable: true,
    canScrollLeft: clampedLeft > 4,
    canScrollRight: clampedLeft < maxScroll - 4,
    currentPage,
    totalPages,
    thumbWidthPct,
    thumbTravelPct,
  };
}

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
  private readonly dynSkillBtns: HTMLButtonElement[] = [];
  private readonly dynDomCache: Array<{
    img: HTMLImageElement | null;
    mpEl: HTMLElement | null;
    nameEl: HTMLElement | null;
    pipsEl: HTMLElement | null;
    cdEl: HTMLElement | null;
    ringFill: SVGCircleElement | null;
  }> = [];
  private readonly lastDynRotSeq: number[] = [-1, -1, -1];
  private readonly lastDynSkillId: number[] = [-1, -1, -1];
  private readonly lastDynQueueSig: string[] = ["", "", ""];
  private readonly lastDynCdText: string[] = ["", "", ""];
  private readonly lastDynRingOffset: string[] = ["", "", ""];
  private readonly lastDynStateMask: number[] = [-1, -1, -1];

  private activeJoyPointer: number | null = null;
  private jumpLatched = false;
  private equippedSlots: EquippedSlotInfo[] = [];
  private activeBar: "A" | "B" = "A";
  private mapPopoverOpen = false;
  private combatActionsEnabled = true;
  private portraitLocked = false;
  private onOpenWindow?: (winId: string) => void;
  private onPortraitLockChanged?: (locked: boolean) => void;
  private onDynamicSkillLane?: (laneIndex: 0 | 1 | 2) => void;
  private dockEl: HTMLElement | null = null;
  private dockRail: HTMLElement | null = null;
  private dockThumb: HTMLElement | null = null;
  private dockPrevBtn: HTMLButtonElement | null = null;
  private dockNextBtn: HTMLButtonElement | null = null;
  private dockPageEl: HTMLElement | null = null;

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
    for (let i = 1; i <= 3; i++) {
      const el = document.getElementById(`touch-dyn-${i}`) as HTMLButtonElement | null;
      if (el) this.dynSkillBtns.push(el);
    }

    this.bindJoystick();
    this.bindActionButtons();
    this.bindMobileActionDockAndPopovers();
    this.bindLandscapeLockButton();
    this.syncLayoutMode();
    const onViewportChange = () => this.syncLayoutMode();
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("orientationchange", onViewportChange);
    window.visualViewport?.addEventListener("resize", onViewportChange);
    screen.orientation?.addEventListener?.("change", onViewportChange);
  }

  setWindowOpener(fn: (winId: string) => void): void {
    this.onOpenWindow = fn;
  }

  setDynamicSkillHandler(fn: (laneIndex: 0 | 1 | 2) => void): void {
    this.onDynamicSkillLane = fn;
  }

  setPortraitLockHandler(fn: (locked: boolean) => void): void {
    this.onPortraitLockChanged = fn;
    fn(this.portraitLocked);
  }

  isPortraitLocked(): boolean {
    return this.portraitLocked;
  }

  toggleMapPopover(): boolean {
    this.mapPopoverOpen = !this.mapPopoverOpen;
    document.body.classList.toggle("mob-map-open", this.mapPopoverOpen);
    document.getElementById("mob-btn-map")?.classList.toggle("active", this.mapPopoverOpen);
    return this.mapPopoverOpen;
  }

  syncNetworkState(state: "online" | "connecting" | "disconnected" | "offline"): void {
    const dot = document.getElementById("mob-net-dot");
    if (dot) {
      dot.classList.toggle("online", state === "online");
      dot.classList.toggle("connecting", state === "connecting");
    }
  }

  private syncDockScrollState(): void {
    const dock = this.dockEl;
    const rail = this.dockRail;
    if (!dock || !rail) return;
    const metrics = computeDockPageMetrics(rail.scrollLeft, rail.clientWidth, rail.scrollWidth);
    dock.dataset.scrollable = String(metrics.scrollable);
    dock.dataset.scrollLeft = String(metrics.canScrollLeft);
    dock.dataset.scrollRight = String(metrics.canScrollRight);
    dock.dataset.page = String(metrics.currentPage);
    dock.dataset.totalPages = String(metrics.totalPages);
    if (this.dockThumb) {
      this.dockThumb.style.width = `${metrics.thumbWidthPct.toFixed(1)}%`;
      this.dockThumb.style.transform = `translateX(${metrics.thumbTravelPct.toFixed(1)}%)`;
    }
    if (this.dockPageEl) {
      this.dockPageEl.textContent = `${metrics.currentPage}/${metrics.totalPages}`;
    }
    if (this.dockPrevBtn) {
      this.dockPrevBtn.disabled = !metrics.canScrollLeft;
    }
    if (this.dockNextBtn) {
      this.dockNextBtn.disabled = !metrics.canScrollRight;
    }
  }

  private stepDockPage(dir: -1 | 1): void {
    const rail = this.dockRail;
    if (!rail) return;
    const step = Math.max(54, rail.clientWidth - 10);
    rail.scrollBy({ left: dir * step, behavior: "smooth" });
    vibrateTap(6);
  }

  private bindMobileActionDockAndPopovers(): void {
    this.dockEl = document.getElementById("mob-action-dock");
    this.dockRail = document.getElementById("mob-dock-rail");
    this.dockThumb = document.getElementById("mob-dock-thumb");
    this.dockPrevBtn = document.getElementById("mob-dock-prev") as HTMLButtonElement | null;
    this.dockNextBtn = document.getElementById("mob-dock-next") as HTMLButtonElement | null;
    this.dockPageEl = document.getElementById("mob-dock-page");

    document.getElementById("mob-btn-map")?.addEventListener("click", () => {
      this.toggleMapPopover();
    });

    this.dockPrevBtn?.addEventListener("click", () => this.stepDockPage(-1));
    this.dockNextBtn?.addEventListener("click", () => this.stepDockPage(1));

    if (this.dockRail) {
      bindDragScroll(this.dockRail, "x");
      this.dockRail.addEventListener("scroll", () => this.syncDockScrollState(), { passive: true });
      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => this.syncDockScrollState());
        ro.observe(this.dockRail);
      }
    }

    document
      .querySelectorAll<HTMLButtonElement>(".mob-dock-btn[data-mob-win], .hub-tile[data-mob-win]")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          const winId = btn.dataset.mobWin;
          vibrateTap(8);
          if (winId) {
            this.onOpenWindow?.(winId);
          }
        });
      });
  }

  /** Keeps the unified HUD active and enforces strict universal landscape-only orientation across all devices & windows. */
  syncLayoutMode(): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const nextPortraitLocked = isMobilePortraitLocked(vw, vh, true);

    document.body.classList.add("mobile-ui");
    document.body.classList.toggle("portrait-locked", nextPortraitLocked);

    // Prevent keyboard focus & pointer bleed into obscured roots while portrait-locked
    for (const id of ["el-lobby-root", "el-title-menu", "el-wish-root"]) {
      const el = document.getElementById(id) as (HTMLElement & { inert?: boolean }) | null;
      if (el && "inert" in el) {
        el.inert = nextPortraitLocked;
      }
    }

    if (nextPortraitLocked) {
      this.activeJoyPointer = null;
      this.jumpLatched = false;
      this.input.setVirtualMove(0, false);
    } else {
      const hint = document.getElementById("rot-lock-hint");
      if (hint && hint.textContent) hint.textContent = "";
    }
    if (nextPortraitLocked !== this.portraitLocked) {
      this.portraitLocked = nextPortraitLocked;
      this.onPortraitLockChanged?.(nextPortraitLocked);
    }

    this.syncDockScrollState();
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => this.syncDockScrollState());
    }
  }

  private async tryLockLandscapeOrientation(): Promise<void> {
    const hint = document.getElementById("rot-lock-hint");
    let locked = false;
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
        locked = true;
      }
    } catch {
      // Orientation lock unsupported outside fullscreen/PWA; blocking overlay remains active until rotated
    }
    this.syncLayoutMode();
    if (hint && this.portraitLocked && !locked) {
      hint.textContent = "Rotate your device sideways or widen this window to enter landscape.";
    }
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
      const knobRect = knob.getBoundingClientRect();
      const knobHalf = knobRect.width > 0 ? knobRect.width * 0.5 : rect.width * 0.21;
      const maxRadius = Math.max(28, rect.width * 0.5 - knobHalf + 4);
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

    this.dynSkillBtns.forEach((btn, idx) => {
      const laneIdx = (Number(btn.dataset.dynLane ?? idx) as 0 | 1 | 2);
      bindTap(
        btn,
        () => {
          if (this.onDynamicSkillLane) {
            this.onDynamicSkillLane(laneIdx);
          } else {
            this.input.triggerPrimarySlot(laneIdx + 1);
          }
        },
        14
      );
    });
  }

  /** Enables or disables the right-thumb Z/X/Skill/Awaken combat arc while preserving the left movement joystick. */
  setCombatActionsEnabled(enabled: boolean): void {
    this.combatActionsEnabled = enabled;
    const combatCluster = document.querySelector("#el-mobile-controls .mob-right-cluster");
    combatCluster?.classList.toggle("is-visual-only", !enabled);
    const lockPill = document.getElementById("mob-combat-lock-pill");
    if (lockPill) {
      lockPill.hidden = enabled;
    }
    const allActionEls: Array<HTMLElement | null> = [
      this.btnZ,
      this.btnX,
      this.btnSwap,
      this.btnAwake,
      ...this.skillBtns,
      ...this.dynSkillBtns,
    ];
    for (const el of allActionEls) {
      if (!el) continue;
      el.classList.toggle("visual-only-locked", !enabled);
      if ("disabled" in el) {
        (el as HTMLButtonElement).disabled = !enabled;
      }
    }
    this.syncDockScrollState();
  }

  /** Updates the 3 Dynamic Auto-Rotating Skill Orbs with circular MP charge rings, queue pips & rotation animations. */
  updateDynamicSkills(snapshots: readonly DynamicLaneSnapshot[]): void {
    for (let i = 0; i < this.dynSkillBtns.length; i++) {
      const btn = this.dynSkillBtns[i]!;
      const dom =
        this.dynDomCache[i] ??
        (this.dynDomCache[i] = {
          img: btn.querySelector<HTMLImageElement>(".dyn-ico"),
          mpEl: btn.querySelector<HTMLElement>(".tk-mp"),
          nameEl: btn.querySelector<HTMLElement>(".dyn-name"),
          pipsEl: btn.querySelector<HTMLElement>(".dyn-pips"),
          cdEl: btn.querySelector<HTMLElement>(".tk-cd"),
          ringFill: btn.querySelector<SVGCircleElement>(".dyn-ring-fill"),
        });
      const snap = snapshots[i];
      if (!snap || !snap.active) {
        if (this.lastDynStateMask[i] !== 0) {
          this.lastDynStateMask[i] = 0;
          btn.classList.add("oom");
          btn.classList.remove("is-ready", "on-cd");
        }
        continue;
      }

      const active = snap.active;
      const skillChanged = this.lastDynSkillId[i] !== active.skillId;
      if (skillChanged) {
        this.lastDynSkillId[i] = active.skillId;
        btn.title = `[${snap.keyLabel}] ${active.name} (${Math.round(active.mpCost)} MP)`;
        if (dom.img && dom.img.src !== active.iconUrl) {
          dom.img.src = active.iconUrl;
          dom.img.alt = active.name;
        }
        if (dom.mpEl) dom.mpEl.textContent = String(Math.round(active.mpCost));
        if (dom.nameEl) dom.nameEl.textContent = formatCompactSkillLabel(active.name);
      }

      const queueSig = `${snap.queueLength}:${snap.queueIndex}`;
      if (this.lastDynQueueSig[i] !== queueSig) {
        this.lastDynQueueSig[i] = queueSig;
        if (dom.pipsEl) {
          dom.pipsEl.innerHTML =
            snap.queueLength > 1
              ? Array.from({ length: snap.queueLength }, (_, p) =>
                  `<i${p === snap.queueIndex ? ' class="is-cur"' : ""}></i>`
                ).join("")
              : "";
        }
      }

      if (this.lastDynRotSeq[i] !== -1 && this.lastDynRotSeq[i] !== snap.rotationSeq) {
        btn.classList.remove("is-rotating");
        // Schedule class re-add on next animation frame instead of forcing synchronous `offsetWidth` reflow!
        if (typeof requestAnimationFrame === "function") {
          requestAnimationFrame(() => btn.classList.add("is-rotating"));
        } else {
          btn.classList.add("is-rotating");
        }
      }
      this.lastDynRotSeq[i] = snap.rotationSeq;

      const onCd = snap.cooldownSecs > 0.08;
      const isReady = snap.canCast && !onCd;
      const isOom = !onCd && !snap.canCast;
      const mask = (onCd ? 1 : 0) | (isReady ? 2 : 0) | (isOom ? 4 : 0);
      if (this.lastDynStateMask[i] !== mask) {
        this.lastDynStateMask[i] = mask;
        btn.classList.toggle("on-cd", onCd);
        btn.classList.toggle("is-ready", isReady);
        btn.classList.toggle("oom", isOom);
      }

      const cdText = onCd ? snap.cooldownSecs.toFixed(1) : "";
      if (dom.cdEl && this.lastDynCdText[i] !== cdText) {
        this.lastDynCdText[i] = cdText;
        dom.cdEl.textContent = cdText;
      }

      if (dom.ringFill) {
        const frac = Math.max(0, Math.min(1, snap.mpChargePct / 100));
        const offsetStr = (DYN_RING_CIRCUMFERENCE * (1 - frac)).toFixed(1);
        if (this.lastDynRingOffset[i] !== offsetStr) {
          this.lastDynRingOffset[i] = offsetStr;
          dom.ringFill.setAttribute("stroke-dashoffset", offsetStr);
        }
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

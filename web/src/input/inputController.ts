/**
 * Authentic Elsword Default Keyboard Controller (`DLG_UI_Option_KeyConfig.lua`):
 *   - Move: ArrowLeft / ArrowRight (Walk), Double-Tap ←←/→→ or Shift+Arrow (Dash), ArrowUp (Jump)
 *   - Attacks: Z (Slash Combo), X (Heavy Combo)
 *   - Skill Slot A: A, S, D, C (swaps with Slot B on Space!)
 *   - Skill Slot B: Q, W, E, R (direct access, or active on A, S, D, C when swapped!)
 *   - Awakening: Left Ctrl (or Right Ctrl)
 *   - Interfaces: I (Item Bag), U (Character), K (Skills), M (Shop), O/N (Server), H/F1 (Controls), Esc (Close)
 */
import type { PlayerInput } from "../wasm/coreBridge";

const PRIMARY_SKILL_KEYS: Record<string, number> = {
  KeyA: 1,
  KeyS: 2,
  KeyD: 3,
  KeyC: 4,
};

const SECONDARY_SKILL_KEYS: Record<string, number> = {
  KeyQ: 5,
  KeyW: 6,
  KeyE: 7,
  KeyR: 8,
};

export class InputController {
  private readonly down = new Set<string>();
  private jumpQueued = false;
  private dropDownQueued = false;
  private lastDownTapTime = 0;
  private attackZQueued = false;
  private attackXQueued = false;
  private skillSlotQueued = 0;
  private awakeQueued = false;
  private refillMpQueued = false;
  private mpDeltaQueued = 0;

  // Authentic Elsword double-tap arrow dash + Space A<->B skill bar toggle
  private lastTapDir: -1 | 0 | 1 = 0;
  private lastTapTime = 0;
  private doubleTapDashDir: -1 | 0 | 1 = 0;

  // Virtual touch controls state (merged cleanly with physical keyboard in sample())
  private virtualMoveDir: -1 | 0 | 1 = 0;
  private virtualSprint = false;
  private virtualDashHeld = false;
  private lastVirtualTapDir: -1 | 0 | 1 = 0;
  private lastVirtualTapTime = 0;
  private virtualDoubleTapDashDir: -1 | 0 | 1 = 0;

  private combatBlocked = false;
  /** Disables Z/X attacks, skills & awakening while keeping 2.5D locomotion (walk/dash/jump) active (visual-only heroes). */
  private attacksAndSkillsDisabled = false;

  public activeSkillBar: "A" | "B" = "A";
  // Maps HUD slot index 0..7 (A,S,D,C,Q,W,E,R) -> Rust combat playable skill slot (1..8, or 0 if tree-only)
  private hudToPlayableSlot: number[] = [1, 2, 3, 4, 5, 6, 7, 8];

  public onSwapSkillBar: ((bar: "A" | "B") => void) | null = null;
  public onDynamicSkillLane: ((laneIndex: 0 | 1 | 2) => boolean) | null = null;
  public onUnboundSkillKey: ((hudSlotIdx: number) => void) | null = null;
  public onCombatActionBlocked: ((kind: "attack" | "skill" | "awake") => void) | null = null;
  public onToggleLineMap: (() => void) | null = null;
  public onFocusChat: (() => void) | null = null;
  public onInteractNpc: (() => void) | null = null;
  public onToggleQuickMount: (() => void) | null = null;
  public onToggleWindow: ((winId: string) => void) | null = null;
  public onCloseWindows: (() => void) | null = null;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onBlurBound: () => void;
  private readonly onVisibilityChangeBound: () => void;

  constructor() {
    this.onKeyDownBound = (e: KeyboardEvent) => {
      const active = document.activeElement;
      if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
        if (e.code === "Escape") {
          (active as HTMLElement).blur();
        }
        return;
      }

      if (e.code === "Escape") {
        this.onCloseWindows?.();
        return;
      }
      if (e.code === "Enter") {
        e.preventDefault();
        this.onFocusChat?.();
        return;
      }
      if (e.code === "F1" && !e.repeat) {
        e.preventDefault();
        this.onToggleWindow?.("win-help");
        return;
      }

      if (!e.repeat) {
        if (e.code === "KeyP") {
          this.onToggleWindow?.("win-pvp");
          return;
        } else if (e.code === "KeyI") {
          this.onToggleWindow?.("win-bag");
          return;
        } else if (e.code === "KeyK") {
          this.onToggleWindow?.("win-skill");
          return;
        } else if (e.code === "KeyM") {
          this.onToggleWindow?.("win-shop");
          return;
        } else if (e.code === "KeyN") {
          this.onToggleWindow?.("win-worlds");
          return;
        } else if (e.code === "KeyG") {
          this.onToggleWindow?.("win-guild");
          return;
        } else if (e.code === "KeyU") {
          this.onToggleWindow?.("win-companions");
          return;
        } else if (e.code === "KeyV") {
          this.onToggleQuickMount?.();
          return;
        } else if (e.code === "KeyT") {
          this.onToggleWindow?.("win-sparring");
          return;
        } else if (e.code === "KeyF") {
          this.onInteractNpc?.();
          return;
        } else if (e.code === "KeyH") {
          this.onToggleWindow?.("win-help");
          return;
        } else if (e.code === "Backquote") {
          this.onToggleLineMap?.();
          return;
        }
      }

      // Strictly block all skills, attacks, swaps, consumables, and movement while Skill Page is open
      if (this.combatBlocked) {
        return;
      }

      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        this.swapSkillBar();
        return;
      }

      if (!e.repeat) {
        // Authentic Elsword double-tap Left/Right to Dash!
        const now = performance.now();
        if (e.code === "ArrowLeft") {
          if (this.lastTapDir === -1 && now - this.lastTapTime <= 240) {
            this.doubleTapDashDir = -1;
          } else {
            this.lastTapDir = -1;
            this.lastTapTime = now;
          }
        } else if (e.code === "ArrowRight") {
          if (this.lastTapDir === 1 && now - this.lastTapTime <= 240) {
            this.doubleTapDashDir = 1;
          } else {
            this.lastTapDir = 1;
            this.lastTapTime = now;
          }
        } else if (e.code === "ArrowUp") {
          e.preventDefault();
          if (this.down.has("ArrowDown")) {
            this.dropDownQueued = true;
          } else {
            this.jumpQueued = true;
          }
        } else if (e.code === "ArrowDown") {
          e.preventDefault();
          if (now - this.lastDownTapTime <= 260) {
            this.dropDownQueued = true;
            this.lastDownTapTime = 0;
          } else {
            this.lastDownTapTime = now;
          }
        } else if (e.code === "KeyZ") {
          if (this.attacksAndSkillsDisabled) {
            this.onCombatActionBlocked?.("attack");
          } else {
            this.attackZQueued = true;
          }
        } else if (e.code === "KeyX") {
          if (this.attacksAndSkillsDisabled) {
            this.onCombatActionBlocked?.("attack");
          } else {
            this.attackXQueued = true;
          }
        } else if (e.code === "ControlLeft" || e.code === "ControlRight") {
          if (this.attacksAndSkillsDisabled) {
            this.onCombatActionBlocked?.("awake");
          } else {
            this.awakeQueued = true;
          }
        } else if (PRIMARY_SKILL_KEYS[e.code]) {
          const base = PRIMARY_SKILL_KEYS[e.code];
          if (
            !this.attacksAndSkillsDisabled &&
            base >= 1 &&
            base <= 3 &&
            this.onDynamicSkillLane?.((base - 1) as 0 | 1 | 2)
          ) {
            // Dispatched via Dynamic Auto-Rotating Skill Lane (A / S / D)
          } else {
            const hudSlot = this.activeSkillBar === "A" ? base : base + 4;
            this.triggerHudSlot(hudSlot);
          }
        } else if (SECONDARY_SKILL_KEYS[e.code]) {
          const base = SECONDARY_SKILL_KEYS[e.code] - 4;
          const hudSlot = this.activeSkillBar === "A" ? base + 4 : base;
          this.triggerHudSlot(hudSlot);
        }
      }

      if (e.code === "ArrowLeft" || e.code === "ArrowRight" || e.code === "ArrowUp" || e.code === "ArrowDown") {
        e.preventDefault();
      }
      this.down.add(e.code);
    };

    this.onKeyUpBound = (e: KeyboardEvent) => {
      this.down.delete(e.code);
      if (e.code === "ArrowLeft" && this.doubleTapDashDir === -1) {
        this.doubleTapDashDir = 0;
      }
      if (e.code === "ArrowRight" && this.doubleTapDashDir === 1) {
        this.doubleTapDashDir = 0;
      }
    };

    this.onBlurBound = () => {
      this.resetTransientInputs();
    };

    this.onVisibilityChangeBound = () => {
      if (typeof document !== "undefined" && document.hidden) {
        this.resetTransientInputs();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this.onKeyDownBound);
      window.addEventListener("keyup", this.onKeyUpBound);
      window.addEventListener("blur", this.onBlurBound);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisibilityChangeBound);
    }
  }

  /** Clears held movement/dash state cleanly on focus loss or tab switch (prevents stuck keys). */
  public resetTransientInputs(): void {
    this.down.clear();
    this.doubleTapDashDir = 0;
    this.clearVirtualInputs();
  }

  public dispose(): void {
    this.resetTransientInputs();
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", this.onKeyDownBound);
      window.removeEventListener("keyup", this.onKeyUpBound);
      window.removeEventListener("blur", this.onBlurBound);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.onVisibilityChangeBound);
    }
  }

  /** Blocks/unblocks all skill casts, attacks, and movement (e.g. while Skill Page is open). */
  setCombatBlocked(blocked: boolean): void {
    this.combatBlocked = blocked;
    if (blocked) {
      this.down.clear();
      this.doubleTapDashDir = 0;
      this.clearVirtualInputs();
      this.jumpQueued = false;
      this.dropDownQueued = false;
      this.attackZQueued = false;
      this.attackXQueued = false;
      this.skillSlotQueued = 0;
      this.awakeQueued = false;
    }
  }

  isCombatBlocked(): boolean {
    return this.combatBlocked;
  }

  /**
   * Disables Z/X attacks, skills (A/S/D/C/Q/W/E/R), and Awakening (Ctrl) while keeping
   * full 2.5D locomotion (walk, dash, jump, drop-down) enabled for visual-only showcase heroes.
   */
  setAttacksAndSkillsDisabled(disabled: boolean): void {
    this.attacksAndSkillsDisabled = disabled;
    if (disabled) {
      this.attackZQueued = false;
      this.attackXQueued = false;
      this.skillSlotQueued = 0;
      this.awakeQueued = false;
    }
  }

  isAttacksAndSkillsDisabled(): boolean {
    return this.attacksAndSkillsDisabled;
  }

  /**
   * Virtual touch movement preserving desktop double-tap ←← / →→ Dash parity.
   * Sliding straight from left to right resets dash cleanly; double-tapping the same
   * direction within 260ms triggers sprint/dash just like desktop Arrow keys.
   */
  setVirtualMove(dir: -1 | 0 | 1, forceSprint = false, nowMs = performance.now()): void {
    if (this.combatBlocked) {
      this.clearVirtualInputs();
      return;
    }
    const prev = this.virtualMoveDir;
    this.virtualMoveDir = dir;
    this.virtualSprint = forceSprint;
    if (dir === 0) {
      this.virtualDoubleTapDashDir = 0;
      return;
    }
    if (prev === 0) {
      if (this.lastVirtualTapDir === dir && nowMs - this.lastVirtualTapTime <= 260) {
        this.virtualDoubleTapDashDir = dir;
      } else {
        this.lastVirtualTapDir = dir;
        this.lastVirtualTapTime = nowMs;
        this.virtualDoubleTapDashDir = 0;
      }
    } else if (prev !== dir) {
      this.virtualDoubleTapDashDir = 0;
      this.lastVirtualTapDir = dir;
      this.lastVirtualTapTime = nowMs;
    }
  }

  setVirtualDash(active: boolean): void {
    if (this.combatBlocked) {
      this.virtualDashHeld = false;
      return;
    }
    this.virtualDashHeld = active;
  }

  clearVirtualInputs(): void {
    this.virtualMoveDir = 0;
    this.virtualSprint = false;
    this.virtualDashHeld = false;
    this.virtualDoubleTapDashDir = 0;
  }

  queueJump(): void {
    if (this.combatBlocked) return;
    this.jumpQueued = true;
  }

  /** Triggers active bar slot 1..4 (exact parity with desktop A/S/D/C + Space A↔B toggle). */
  triggerPrimarySlot(slot1To4: number): void {
    if (this.combatBlocked) return;
    if (slot1To4 < 1 || slot1To4 > 4) return;
    const hudSlot = this.activeSkillBar === "A" ? slot1To4 : slot1To4 + 4;
    this.triggerHudSlot(hudSlot);
  }

  swapSkillBar(): void {
    if (this.combatBlocked || this.attacksAndSkillsDisabled) return;
    this.activeSkillBar = this.activeSkillBar === "A" ? "B" : "A";
    this.onSwapSkillBar?.(this.activeSkillBar);
  }

  queueAttack(kind: "z" | "x"): void {
    if (this.combatBlocked) return;
    if (this.attacksAndSkillsDisabled) {
      this.onCombatActionBlocked?.("attack");
      return;
    }
    if (kind === "z") this.attackZQueued = true;
    else this.attackXQueued = true;
  }

  setSlotBindings(playableSlots: number[]): void {
    if (playableSlots.length === 8) {
      this.hudToPlayableSlot = [...playableSlots];
    }
  }

  triggerHudSlot(hudSlot1Based: number): void {
    if (this.combatBlocked) return;
    if (this.attacksAndSkillsDisabled) {
      this.onCombatActionBlocked?.("skill");
      return;
    }
    const idx = hudSlot1Based - 1;
    if (idx < 0 || idx >= 8) return;
    const playable = this.hudToPlayableSlot[idx] ?? 0;
    if (playable >= 1 && playable <= 8) {
      this.skillSlotQueued = playable;
    } else {
      this.onUnboundSkillKey?.(idx);
    }
  }

  queueSkill(slot: number): void {
    if (this.combatBlocked) return;
    if (this.attacksAndSkillsDisabled) {
      this.onCombatActionBlocked?.("skill");
      return;
    }
    if (slot >= 1 && slot <= 8) {
      this.skillSlotQueued = slot;
    }
  }

  queueAwake(): void {
    if (this.combatBlocked) return;
    if (this.attacksAndSkillsDisabled) {
      this.onCombatActionBlocked?.("awake");
      return;
    }
    this.awakeQueued = true;
  }

  queueRefillMp(): void {
    this.refillMpQueued = true;
  }

  queueMpDelta(delta: number): void {
    this.mpDeltaQueued += delta;
  }

  sample(dt: number, rootMotionDx = 0): PlayerInput {
    if (this.combatBlocked) {
      this.jumpQueued = false;
      this.dropDownQueued = false;
      this.attackZQueued = false;
      this.attackXQueued = false;
      this.skillSlotQueued = 0;
      this.awakeQueued = false;
      const blocked: PlayerInput = {
        move_x: 0,
        sprint: false,
        jump: false,
        dt,
        attack_z: false,
        attack_x: false,
        skill_slot: 0,
        awake: false,
        refill_mp: this.refillMpQueued,
        mp_delta: this.mpDeltaQueued,
        root_motion_dx: rootMotionDx,
      };
      this.refillMpQueued = false;
      this.mpDeltaQueued = 0;
      return blocked;
    }
    const left = this.down.has("ArrowLeft");
    const right = this.down.has("ArrowRight");
    let kbMove: -1 | 0 | 1 = 0;
    if (left && !right) kbMove = -1;
    else if (right && !left) kbMove = 1;

    const move_x: -1 | 0 | 1 = kbMove !== 0 ? kbMove : this.virtualMoveDir;
    const shiftHeld = this.down.has("ShiftLeft") || this.down.has("ShiftRight");
    const kbSprint = shiftHeld || (kbMove !== 0 && this.doubleTapDashDir === kbMove);
    const touchSprint =
      this.virtualMoveDir !== 0 &&
      (this.virtualSprint || this.virtualDashHeld || this.virtualDoubleTapDashDir === this.virtualMoveDir);
    const sprint = kbSprint || touchSprint;

    const input: PlayerInput = {
      move_x,
      sprint,
      jump: this.jumpQueued,
      drop_down: this.dropDownQueued,
      dt,
      attack_z: this.attacksAndSkillsDisabled ? false : this.attackZQueued,
      attack_x: this.attacksAndSkillsDisabled ? false : this.attackXQueued,
      skill_slot: this.attacksAndSkillsDisabled ? 0 : this.skillSlotQueued,
      awake: this.attacksAndSkillsDisabled ? false : this.awakeQueued,
      refill_mp: this.refillMpQueued,
      mp_delta: this.mpDeltaQueued,
      root_motion_dx: rootMotionDx,
    };
    this.jumpQueued = false;
    this.dropDownQueued = false;
    this.attackZQueued = false;
    this.attackXQueued = false;
    this.skillSlotQueued = 0;
    this.awakeQueued = false;
    this.refillMpQueued = false;
    this.mpDeltaQueued = 0;
    return input;
  }
}

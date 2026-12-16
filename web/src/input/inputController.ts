/**
 * Authentic Elsword Default Keyboard Controller (`DLG_UI_Option_KeyConfig.lua`):
 *   - Move: ArrowLeft / ArrowRight (Walk), Double-Tap ←←/→→ or Shift+Arrow (Dash), ArrowUp (Jump)
 *   - Attacks: Z (Slash Combo), X (Heavy Combo)
 *   - Skill Slot A: A, S, D, C (swaps with Slot B on Space!)
 *   - Skill Slot B: Q, W, E, R (direct access, or active on A, S, D, C when swapped!)
 *   - Awakening: Left Ctrl (or Right Ctrl)
 *   - QuickSlots (Consumables): 1, 2, 3, 4, 5, 6
 *   - Interfaces: I (Item Bag), U (Character), K (Skills), L (Quest), O/N (Server), H/F1 (Controls), Esc (Close)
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
  public activeSkillBar: "A" | "B" = "A";
  // Maps HUD slot index 0..7 (A,S,D,C,Q,W,E,R) -> Rust combat playable skill slot (1..8, or 0 if tree-only)
  private hudToPlayableSlot: number[] = [1, 2, 3, 4, 5, 6, 7, 8];

  public onSwapSkillBar: ((bar: "A" | "B") => void) | null = null;
  public onUnboundSkillKey: ((hudSlotIdx: number) => void) | null = null;
  public onQuickSlot: ((slot: number) => void) | null = null;
  public onToggleLineMap: (() => void) | null = null;
  public onFocusChat: (() => void) | null = null;
  public onToggleWindow: ((winId: string) => void) | null = null;
  public onCloseWindows: (() => void) | null = null;

  constructor() {
    window.addEventListener("keydown", (e) => {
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
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        this.swapSkillBar();
        return;
      }
      if (e.code === "F1" && !e.repeat) {
        e.preventDefault();
        this.onToggleWindow?.("win-help");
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
          this.jumpQueued = true;
        } else if (e.code === "KeyZ") {
          this.attackZQueued = true;
        } else if (e.code === "KeyX") {
          this.attackXQueued = true;
        } else if (e.code === "ControlLeft" || e.code === "ControlRight") {
          this.awakeQueued = true;
        } else if (PRIMARY_SKILL_KEYS[e.code]) {
          const base = PRIMARY_SKILL_KEYS[e.code];
          const hudSlot = this.activeSkillBar === "A" ? base : base + 4;
          this.triggerHudSlot(hudSlot);
        } else if (SECONDARY_SKILL_KEYS[e.code]) {
          const base = SECONDARY_SKILL_KEYS[e.code] - 4;
          const hudSlot = this.activeSkillBar === "A" ? base + 4 : base;
          this.triggerHudSlot(hudSlot);
        } else if (e.code >= "Digit1" && e.code <= "Digit6") {
          this.onQuickSlot?.(Number(e.code.slice(5)));
          return;
        } else if (e.code === "KeyI") {
          this.onToggleWindow?.("win-bag");
          return;
        } else if (e.code === "KeyU") {
          this.onToggleWindow?.("win-char");
          return;
        } else if (e.code === "KeyK") {
          this.onToggleWindow?.("win-skill");
          return;
        } else if (e.code === "KeyL") {
          this.onToggleWindow?.("win-quest");
          return;
        } else if (e.code === "KeyO" || e.code === "KeyN") {
          this.onToggleWindow?.("win-server");
          return;
        } else if (e.code === "KeyH") {
          this.onToggleWindow?.("win-help");
          return;
        } else if (e.code === "Backquote") {
          this.onToggleLineMap?.();
          return;
        }
      }

      if (e.code === "ArrowLeft" || e.code === "ArrowRight" || e.code === "ArrowUp" || e.code === "ArrowDown") {
        e.preventDefault();
      }
      this.down.add(e.code);
    });

    window.addEventListener("keyup", (e) => {
      this.down.delete(e.code);
      if (e.code === "ArrowLeft" && this.doubleTapDashDir === -1) {
        this.doubleTapDashDir = 0;
      }
      if (e.code === "ArrowRight" && this.doubleTapDashDir === 1) {
        this.doubleTapDashDir = 0;
      }
    });

    window.addEventListener("blur", () => {
      this.down.clear();
      this.doubleTapDashDir = 0;
    });
  }

  swapSkillBar(): void {
    this.activeSkillBar = this.activeSkillBar === "A" ? "B" : "A";
    this.onSwapSkillBar?.(this.activeSkillBar);
  }

  queueAttack(kind: "z" | "x"): void {
    if (kind === "z") this.attackZQueued = true;
    else this.attackXQueued = true;
  }

  setSlotBindings(playableSlots: number[]): void {
    if (playableSlots.length === 8) {
      this.hudToPlayableSlot = [...playableSlots];
    }
  }

  triggerHudSlot(hudSlot1Based: number): void {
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
    if (slot >= 1 && slot <= 8) {
      this.skillSlotQueued = slot;
    }
  }

  queueAwake(): void {
    this.awakeQueued = true;
  }

  queueRefillMp(): void {
    this.refillMpQueued = true;
  }

  queueMpDelta(delta: number): void {
    this.mpDeltaQueued += delta;
  }

  sample(dt: number, rootMotionDx = 0): PlayerInput {
    const left = this.down.has("ArrowLeft");
    const right = this.down.has("ArrowRight");
    let move_x: -1 | 0 | 1 = 0;
    if (left && !right) move_x = -1;
    else if (right && !left) move_x = 1;
    const shiftHeld = this.down.has("ShiftLeft") || this.down.has("ShiftRight");
    const sprint = shiftHeld || (move_x !== 0 && this.doubleTapDashDir === move_x);

    const input: PlayerInput = {
      move_x,
      sprint,
      jump: this.jumpQueued,
      dt,
      attack_z: this.attackZQueued,
      attack_x: this.attackXQueued,
      skill_slot: this.skillSlotQueued,
      awake: this.awakeQueued,
      refill_mp: this.refillMpQueued,
      mp_delta: this.mpDeltaQueued,
      root_motion_dx: rootMotionDx,
    };
    this.jumpQueued = false;
    this.attackZQueued = false;
    this.attackXQueued = false;
    this.skillSlotQueued = 0;
    this.awakeQueued = false;
    this.refillMpQueued = false;
    this.mpDeltaQueued = 0;
    return input;
  }
}

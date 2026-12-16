/**
 * Physical KeyboardEvent.code input controller with chat/form focus isolation,
 * Z/X combo triggers, and Q/E/R/T/F/C Elsword skill hotbar bindings.
 */
import type { PlayerInput } from "../wasm/coreBridge";

const SKILL_KEY_TO_SLOT: Record<string, number> = {
  KeyQ: 1, // Kick
  KeyE: 2, // Mega Slash
  KeyR: 3, // Assault Slash
  KeyT: 4, // Flame Geyser
  KeyF: 5, // Unlimited Blade
  KeyC: 6, // Awakening
};

export class InputController {
  private readonly down = new Set<string>();
  private jumpQueued = false;
  private attackZQueued = false;
  private attackXQueued = false;
  private skillSlotQueued = 0;
  private refillMpQueued = false;

  public onClipShortcut: ((index: number) => void) | null = null;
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
      if (e.code === "KeyL" && !e.repeat) {
        this.onToggleLineMap?.();
        return;
      }
      if (!e.repeat) {
        if (e.code === "KeyU") {
          this.onToggleWindow?.("win-char");
          return;
        }
        if (e.code === "KeyK") {
          this.onToggleWindow?.("win-skill");
          return;
        }
        if (e.code === "KeyN") {
          this.onToggleWindow?.("win-server");
          return;
        }
        if (e.code === "KeyH") {
          this.onToggleWindow?.("win-help");
          return;
        }
      }
      if (e.code === "Digit0" && !e.repeat) {
        this.refillMpQueued = true;
        return;
      }
      if (e.code.startsWith("Digit") && !e.repeat) {
        const idx = Number(e.code.slice(5)) - 1;
        if (idx >= 0 && idx <= 6) {
          this.onClipShortcut?.(idx);
          return;
        }
      }
      if (!e.repeat) {
        if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
          this.jumpQueued = true;
        } else if (e.code === "KeyZ") {
          this.attackZQueued = true;
        } else if (e.code === "KeyX") {
          this.attackXQueued = true;
        } else if (SKILL_KEY_TO_SLOT[e.code]) {
          this.skillSlotQueued = SKILL_KEY_TO_SLOT[e.code];
        }
      }
      this.down.add(e.code);
    });

    window.addEventListener("keyup", (e) => {
      this.down.delete(e.code);
    });

    window.addEventListener("blur", () => {
      this.down.clear();
    });
  }

  queueAttack(kind: "z" | "x"): void {
    if (kind === "z") this.attackZQueued = true;
    else this.attackXQueued = true;
  }

  queueSkill(slot: number): void {
    if (slot >= 1 && slot <= 6) {
      this.skillSlotQueued = slot;
    }
  }

  queueRefillMp(): void {
    this.refillMpQueued = true;
  }

  sample(dt: number, rootMotionDx = 0): PlayerInput {
    const left = this.down.has("ArrowLeft") || this.down.has("KeyA");
    const right = this.down.has("ArrowRight") || this.down.has("KeyD");
    let move_x: -1 | 0 | 1 = 0;
    if (left && !right) move_x = -1;
    else if (right && !left) move_x = 1;
    const sprint = this.down.has("ShiftLeft") || this.down.has("ShiftRight");
    const input: PlayerInput = {
      move_x,
      sprint,
      jump: this.jumpQueued,
      dt,
      attack_z: this.attackZQueued,
      attack_x: this.attackXQueued,
      skill_slot: this.skillSlotQueued,
      refill_mp: this.refillMpQueued,
      root_motion_dx: rootMotionDx,
    };
    this.jumpQueued = false;
    this.attackZQueued = false;
    this.attackXQueued = false;
    this.skillSlotQueued = 0;
    this.refillMpQueued = false;
    return input;
  }
}

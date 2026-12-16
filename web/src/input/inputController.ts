/**
 * Physical KeyboardEvent.code input controller with chat/form focus isolation.
 */
import type { PlayerInput } from "../wasm/coreBridge";

export class InputController {
  private readonly down = new Set<string>();
  private jumpQueued = false;
  public onClipShortcut: ((index: number) => void) | null = null;
  public onToggleLineMap: (() => void) | null = null;
  public onFocusChat: (() => void) | null = null;

  constructor() {
    window.addEventListener("keydown", (e) => {
      const active = document.activeElement;
      if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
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
      if (e.code.startsWith("Digit") && !e.repeat) {
        const idx = Number(e.code.slice(5)) - 1;
        if (idx >= 0 && idx <= 6) {
          this.onClipShortcut?.(idx);
          return;
        }
      }
      if ((e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") && !e.repeat) {
        this.jumpQueued = true;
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

  sample(dt: number): PlayerInput {
    const left = this.down.has("ArrowLeft") || this.down.has("KeyA");
    const right = this.down.has("ArrowRight") || this.down.has("KeyD");
    let move_x: -1 | 0 | 1 = 0;
    if (left && !right) move_x = -1;
    else if (right && !left) move_x = 1;
    const sprint = this.down.has("ShiftLeft") || this.down.has("ShiftRight");
    const jump = this.jumpQueued;
    this.jumpQueued = false;
    return { move_x, sprint, jump, dt };
  }
}

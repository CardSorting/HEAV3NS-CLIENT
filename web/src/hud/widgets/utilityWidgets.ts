/**
 * Utility & Dialog Management Widgets (PvP Client — Quest Log Removed):
 *   - `ChatWidget`: Bottom-left tabbed chat box (All / Normal / Party / Guild / System)
 *   - `WindowManagerWidget`: Floating dialog coordinator & system menu bar bindings
 */
import {
  BUBBLE_FADE_OUT_SECS,
  ChatBubbleEngine,
  computeOverheadBubbleLayout,
  type ChatBubbleEntry,
  type SmoothedHeadState,
} from "../chatBubbleEngine.ts";
import type { ChatCategory, HudContext, HudWidget } from "../types.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class ChatWidget implements HudWidget {
  public readonly id = "chatBox" as const;

  public readonly engine = new ChatBubbleEngine();
  private chatBox: HTMLElement | null = null;
  private chatLog!: HTMLDivElement;
  private chatInput: HTMLInputElement | null = null;
  private emoteTray: HTMLElement | null = null;
  private emoteBtn: HTMLButtonElement | null = null;
  private headBubbleStackEl: HTMLElement | null = null;
  private readonly headBubbleEls = new Map<number, HTMLElement>();
  private headSmoothState: SmoothedHeadState | null = null;
  private cachedStackW = 180;
  private cachedStackH = 44;
  private lastDimmed = false;
  private visible = true;
  private unsubs: Array<() => void> = [];

  public mount(ctx: HudContext): void {
    this.chatBox = document.getElementById("el-chat");
    this.chatLog = $<HTMLDivElement>("chat-log");
    this.chatInput = document.getElementById("inp-chat") as HTMLInputElement | null;
    this.emoteTray = document.getElementById("el-chat-emotes");
    this.emoteBtn = document.getElementById("btn-chat-emotes") as HTMLButtonElement | null;
    this.headBubbleStackEl = document.getElementById("el-head-bubble");

    this.emoteBtn?.addEventListener("click", () => {
      if (!this.emoteTray) return;
      const nextHidden = !this.emoteTray.hidden;
      this.emoteTray.hidden = nextHidden;
      this.emoteBtn?.classList.toggle("active", !nextHidden);
    });

    this.chatInput?.addEventListener("focus", () => {
      this.engine.setInputFocused(true);
      this.syncFeedDimState(false);
    });
    this.chatInput?.addEventListener("blur", () => {
      this.engine.setInputFocused(false);
    });

    this.unsubs.push(
      ctx.bus.on("chat:append", ({ line, category }) => this.appendChat(line, category))
    );
  }

  public setOpen(open: boolean): boolean {
    this.visible = open;
    this.chatBox?.classList.toggle("imvu-hidden", !open);
    this.chatBox?.classList.toggle("mob-open", open);
    if (!open && this.emoteTray) {
      this.emoteTray.hidden = true;
      this.emoteBtn?.classList.remove("active");
    }
    document.getElementById("btn-mobile-chat")?.classList.toggle("active", open);
    return this.visible;
  }

  public toggleOpen(): boolean {
    return this.setOpen(!this.visible);
  }

  public closeEmoteTray(): void {
    if (this.emoteTray) {
      this.emoteTray.hidden = true;
      this.emoteBtn?.classList.remove("active");
    }
  }

  private syncFeedDimState(dimmed: boolean): void {
    if (dimmed === this.lastDimmed) return;
    this.lastDimmed = dimmed;
    this.chatLog?.classList.toggle("is-idle-dimmed", dimmed);
  }

  private createFeedBubbleDom(entry: ChatBubbleEntry): HTMLElement {
    const row = document.createElement("div");
    row.dataset.cat = "normal";
    row.dataset.bubbleId = String(entry.id);
    row.className = "imvu-bubble";
    row.style.setProperty("--sender-hue", String(entry.senderHue));

    const avatar = document.createElement("span");
    avatar.className = "imvu-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = entry.avatarChar;

    const content = document.createElement("div");
    content.className = "imvu-bubble-content";

    const nameEl = document.createElement("span");
    nameEl.className = "imvu-sender";
    nameEl.textContent = entry.sender;

    const textEl = document.createElement("span");
    textEl.className = "imvu-text";
    textEl.textContent = entry.text;

    content.append(nameEl, textEl);
    row.append(avatar, content);
    return row;
  }

  private syncHeadBubbleStackDom(): void {
    const host = this.headBubbleStackEl;
    if (!host) return;
    const stack = this.engine.getHeadStack();
    const activeIds = new Set(stack.map((b) => b.id));

    // Remove expired or evicted bubble nodes
    for (const [id, el] of this.headBubbleEls.entries()) {
      if (!activeIds.has(id)) {
        el.remove();
        this.headBubbleEls.delete(id);
      }
    }

    // Ensure every active stack item has a DOM node in chronological order (oldest top -> newest bottom)
    for (let i = 0; i < stack.length; i++) {
      const b = stack[i];
      let el = this.headBubbleEls.get(b.id);
      if (!el) {
        el = document.createElement("div");
        el.className = "imvu-head-item is-entering";
        el.dataset.bubbleId = String(b.id);
        el.textContent = b.text;
        host.appendChild(el);
        this.headBubbleEls.set(b.id, el);
      }
      const depthFromNewest = stack.length - 1 - i;
      el.dataset.depth = String(depthFromNewest);
      el.classList.toggle("has-tail", depthFromNewest === 0);
      el.classList.toggle("is-fading", b.remainingSecs <= BUBBLE_FADE_OUT_SECS);
    }

    host.classList.toggle("has-bubbles", stack.length > 0);
    if (stack.length > 0) {
      // Measure once on structural mutation (NEVER per-frame!)
      this.cachedStackW = Math.max(96, host.offsetWidth || 180);
      this.cachedStackH = Math.max(38, host.offsetHeight || 44);
    }
  }

  public appendChat(line: string, category: ChatCategory = "system"): void {
    // Only float friendly player chat bubbles on screen — keep technical/system logs out of view!
    if (category !== "normal") {
      return;
    }

    const entry = this.engine.pushMessage(line);
    if (!entry) return;

    this.syncFeedDimState(false);

    // Sync bounded left-hand feed DOM
    const row = this.createFeedBubbleDom(entry);
    this.chatLog.appendChild(row);
    const keepIds = new Set(this.engine.getFeed().map((b) => String(b.id)));
    for (const child of Array.from(this.chatLog.children) as HTMLElement[]) {
      if (child.dataset.bubbleId && !keepIds.has(child.dataset.bubbleId)) {
        child.remove();
      }
    }
    this.chatLog.scrollTop = this.chatLog.scrollHeight;

    // Sync bounded overhead multi-bubble stack DOM
    this.syncHeadBubbleStackDom();
  }

  public syncHeadBubble(
    anchor: { x: number; headY: number; visible: boolean },
    dt: number
  ): void {
    const tickRes = this.engine.tick(dt);
    this.syncFeedDimState(tickRes.isFeedDimmed);

    const host = this.headBubbleStackEl;
    if (!host) return;

    const stack = this.engine.getHeadStack();
    if (tickRes.expiredHeadIds.length > 0) {
      this.syncHeadBubbleStackDom();
    } else if (stack.length > 0) {
      // Update fade-out class cleanly without touching DOM structure
      for (const b of stack) {
        const el = this.headBubbleEls.get(b.id);
        if (el) {
          el.classList.toggle("is-fading", b.remainingSecs <= BUBBLE_FADE_OUT_SECS);
        }
      }
    }

    if (stack.length === 0) {
      host.classList.remove("visible");
      this.headSmoothState = null;
      return;
    }

    const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
    const vh = typeof window !== "undefined" ? window.innerHeight : 720;
    const layout = computeOverheadBubbleLayout(
      anchor,
      { width: this.cachedStackW, height: this.cachedStackH },
      { width: vw, height: vh, marginX: 16, marginTop: 14, marginBottom: 24 },
      this.headSmoothState,
      dt
    );
    this.headSmoothState = layout.nextState;

    host.classList.toggle("visible", layout.visible);
    if (layout.visible) {
      host.style.transform = `translate3d(calc(${layout.x}px - 50%), calc(${layout.y}px - 100%), 0)`;
      host.style.setProperty("--tail-x", `${layout.tailOffsetPx}px`);
    }
  }

  public dispose(): void {
    for (const off of this.unsubs) off();
    this.unsubs = [];
    this.engine.clear();
    this.headBubbleEls.clear();
  }
}

export class WindowManagerWidget implements HudWidget {
  public readonly id = "windowManager" as const;

  private ctx!: HudContext;
  private openWindowId: string | null = null;
  private readonly disabledWindowIds = new Set<string>();
  private readonly windowIds = [
    "win-pvp",
    "win-bag",
    "win-skill",
    "win-shop",
    "win-server",
    "win-help",
  ] as const;

  public mount(ctx: HudContext): void {
    this.ctx = ctx;

    $<HTMLButtonElement>("btn-toggle-rail").onclick = () => ctx.callbacks.onToggleRail();
    $<HTMLButtonElement>("net-badge").onclick = () => this.toggleWindow("win-server");

    document.querySelectorAll<HTMLButtonElement>(".el-menu-btn[data-win]").forEach((btn) => {
      btn.onclick = () => this.toggleWindow(btn.dataset.win!);
    });
    document.querySelectorAll<HTMLButtonElement>(".el-win-close[data-close]").forEach((btn) => {
      btn.onclick = () => this.closeWindows();
    });
  }

  public getOpenWindowId(): string | null {
    return this.openWindowId;
  }

  public setWindowDisabled(id: string, disabled: boolean): void {
    if (disabled) {
      this.disabledWindowIds.add(id);
      if (this.openWindowId === id) {
        this.closeWindows();
      }
    } else {
      this.disabledWindowIds.delete(id);
    }
    if (typeof document !== "undefined") {
      document
        .querySelectorAll<HTMLElement>(`.el-menu-btn[data-win="${id}"], [data-mob-win="${id}"]`)
        .forEach((el) => {
          el.hidden = disabled;
          el.classList.toggle("is-visual-only-hidden", disabled);
        });
    }
  }

  public toggleWindow(id: string): void {
    if (this.disabledWindowIds.has(id)) {
      return;
    }
    const next = this.openWindowId === id ? null : id;
    this.openWindowId = next;
    for (const wid of this.windowIds) {
      $(wid).classList.toggle("open", wid === next);
    }
    document.body.classList.toggle(
      "skill-tree-open",
      next === "win-pvp" || next === "win-skill" || next === "win-shop" || next === "win-bag"
    );
    document.querySelectorAll<HTMLButtonElement>(".el-menu-btn[data-win]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.win === next);
    });
    if (next === "win-bag") this.ctx.getInventory()?.render();
    this.ctx.bus.emit("window:changed", { openWindowId: next });
    this.ctx.callbacks.onWindowChange?.(next);
  }

  public closeWindows(): void {
    this.openWindowId = null;
    for (const wid of this.windowIds) {
      $(wid).classList.remove("open");
    }
    document.body.classList.remove("skill-tree-open");
    document.querySelectorAll(".el-menu-btn").forEach((btn) => btn.classList.remove("active"));
    this.ctx.bus.emit("window:changed", { openWindowId: null });
    this.ctx.callbacks.onWindowChange?.(null);
  }
}

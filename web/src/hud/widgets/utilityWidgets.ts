/**
 * Utility & Dialog Management Widgets (PvP Client — Quest Log Removed):
 *   - `ChatWidget`: Bottom-left tabbed chat box (All / Normal / Party / Guild / System)
 *   - `WindowManagerWidget`: Floating dialog coordinator & system menu bar bindings
 */
import type { ChatCategory, HudContext, HudWidget } from "../types.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class ChatWidget implements HudWidget {
  public readonly id = "chatBox" as const;

  private chatLog!: HTMLDivElement;
  private activeChatTab = "all";
  private unsubs: Array<() => void> = [];

  public mount(ctx: HudContext): void {
    this.chatLog = $<HTMLDivElement>("chat-log");

    document.querySelectorAll<HTMLButtonElement>(".el-chat-tab[data-tab]").forEach((tab) => {
      tab.onclick = () => {
        this.activeChatTab = tab.dataset.tab ?? "all";
        document.querySelectorAll(".el-chat-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        this.applyChatFilter();
      };
    });

    this.unsubs.push(
      ctx.bus.on("chat:append", ({ line, category }) => this.appendChat(line, category))
    );
  }

  public appendChat(line: string, category: ChatCategory = "system"): void {
    const row = document.createElement("div");
    row.dataset.cat = category;
    row.className = category === "combat" ? "msg-combat" : category === "normal" ? "msg-chat" : "msg-sys";
    row.textContent = line;
    this.chatLog.appendChild(row);
    this.applyChatFilter();
    this.chatLog.scrollTop = this.chatLog.scrollHeight;
  }

  private applyChatFilter(): void {
    for (const child of Array.from(this.chatLog.children) as HTMLElement[]) {
      const cat = child.dataset.cat ?? "system";
      const show =
        this.activeChatTab === "all" ||
        (this.activeChatTab === "normal" && cat === "normal") ||
        (this.activeChatTab === "system" && (cat === "system" || cat === "combat"));
      child.style.display = show ? "" : "none";
    }
  }

  public dispose(): void {
    for (const off of this.unsubs) off();
    this.unsubs = [];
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
    "win-char",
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

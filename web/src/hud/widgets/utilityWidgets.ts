/**
 * Utility & Dialog Management Widgets (PvP Client — Quest Log Removed):
 *   - `ChatWidget`: Bottom-left tabbed chat box (All / Normal / Party / Guild / System)
 *   - `WindowManagerWidget`: Floating dialog coordinator & system menu bar bindings
 */
import type { ChatCategory, HudContext, HudWidget } from "../types.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class ChatWidget implements HudWidget {
  public readonly id = "chatBox" as const;

  private chatBox: HTMLElement | null = null;
  private chatBackdrop: HTMLElement | null = null;
  private chatMini: HTMLButtonElement | null = null;
  private chatMiniText: HTMLElement | null = null;
  private chatUnread: HTMLElement | null = null;
  private chatEmpty: HTMLElement | null = null;
  private chatLog!: HTMLDivElement;
  private activeChatTab = "normal";
  private isOpen = false;
  private unreadCount = 0;
  private unsubs: Array<() => void> = [];

  public mount(ctx: HudContext): void {
    this.chatBox = document.getElementById("el-chat");
    this.chatBackdrop = document.getElementById("el-chat-backdrop");
    this.chatMini = document.getElementById("el-chat-mini") as HTMLButtonElement | null;
    this.chatMiniText = document.getElementById("el-chat-mini-text");
    this.chatUnread = document.getElementById("el-chat-unread");
    this.chatEmpty = document.getElementById("el-chat-empty");
    this.chatLog = $<HTMLDivElement>("chat-log");

    this.chatMini?.addEventListener("click", () => this.setOpen(true));
    document.getElementById("el-chat-close")?.addEventListener("click", () => this.setOpen(false));
    this.chatBackdrop?.addEventListener("click", () => this.setOpen(false));

    document.querySelectorAll<HTMLButtonElement>(".el-chat-tab[data-tab]").forEach((tab) => {
      tab.onclick = () => {
        this.activeChatTab = tab.dataset.tab ?? "normal";
        document.querySelectorAll<HTMLButtonElement>(".el-chat-tab").forEach((t) => {
          const isAct = t === tab;
          t.classList.toggle("active", isAct);
          t.setAttribute("aria-selected", String(isAct));
        });
        this.applyChatFilter();
      };
    });

    this.unsubs.push(
      ctx.bus.on("chat:append", ({ line, category }) => this.appendChat(line, category))
    );
  }

  public setOpen(open: boolean): boolean {
    this.isOpen = open;
    this.chatBox?.classList.toggle("chat-open", open);
    this.chatBox?.classList.toggle("mob-open", open);
    this.chatBackdrop?.classList.toggle("open", open);
    this.chatMini?.classList.toggle("hidden-by-drawer", open);
    document.getElementById("btn-mobile-chat")?.classList.toggle("active", open);
    if (open) {
      this.unreadCount = 0;
      this.syncUnreadBadge();
      if (this.chatLog) {
        this.chatLog.scrollTop = this.chatLog.scrollHeight;
      }
    }
    return this.isOpen;
  }

  public toggleOpen(): boolean {
    return this.setOpen(!this.isOpen);
  }

  private syncUnreadBadge(): void {
    if (!this.chatUnread) return;
    if (this.unreadCount > 0 && !this.isOpen) {
      this.chatUnread.hidden = false;
      this.chatUnread.textContent = this.unreadCount > 99 ? "99+" : String(this.unreadCount);
    } else {
      this.chatUnread.hidden = true;
    }
  }

  private formatNowTime(): string {
    const d = new Date();
    const hours = d.getHours();
    const h12 = hours % 12 || 12;
    const mm = String(d.getMinutes()).padStart(2, "0");
    const ampm = hours >= 12 ? "PM" : "AM";
    return `${h12}:${mm} ${ampm}`;
  }

  public appendChat(line: string, category: ChatCategory = "system"): void {
    const row = document.createElement("div");
    row.dataset.cat = category;

    if (category === "normal") {
      row.className = "msg-chat gacha-bubble";
      const match = /^\[([^\]]+)\]:\s*(.*)$/.exec(line);
      const sender = match ? match[1] : "You";
      const body = match ? match[2] : line;

      const head = document.createElement("div");
      head.className = "gacha-msg-head";
      const nameEl = document.createElement("span");
      nameEl.className = "gacha-msg-sender";
      nameEl.textContent = sender;
      const timeEl = document.createElement("span");
      timeEl.className = "gacha-msg-time";
      timeEl.textContent = this.formatNowTime();
      head.append(nameEl, timeEl);

      const textEl = document.createElement("div");
      textEl.className = "gacha-msg-body";
      textEl.textContent = body;
      row.append(head, textEl);

      // Update friendly mini-pill preview & unread badge ONLY for real player chat!
      if (this.chatMiniText) {
        this.chatMiniText.textContent = `${sender}: ${body}`;
      }
      if (!this.isOpen) {
        this.unreadCount += 1;
        this.syncUnreadBadge();
      }
    } else {
      row.className = category === "combat" ? "msg-combat gacha-sys-pill" : "msg-sys gacha-sys-pill";
      const tagMatch = /^\[([^\]]+)\]\s*(.*)$/.exec(line);
      if (tagMatch) {
        const tag = document.createElement("span");
        tag.className = "gacha-sys-tag";
        tag.textContent = tagMatch[1];
        const body = document.createElement("span");
        body.className = "gacha-sys-text";
        body.textContent = tagMatch[2];
        row.append(tag, body);
      } else {
        row.textContent = line;
      }
    }

    this.chatLog.appendChild(row);
    // Keep log bounded to last 120 entries (preserving #el-chat-empty placeholder)
    const msgRows = Array.from(this.chatLog.children).filter((el) => el.id !== "el-chat-empty");
    while (msgRows.length > 120) {
      msgRows.shift()?.remove();
    }
    this.applyChatFilter();
    this.chatLog.scrollTop = this.chatLog.scrollHeight;
  }

  private applyChatFilter(): void {
    let visibleMsgs = 0;
    for (const child of Array.from(this.chatLog.children) as HTMLElement[]) {
      if (child.id === "el-chat-empty") continue;
      const cat = child.dataset.cat ?? "system";
      const show =
        this.activeChatTab === "all" ||
        (this.activeChatTab === "normal" && cat === "normal") ||
        (this.activeChatTab === "system" && (cat === "system" || cat === "combat"));
      child.style.display = show ? "" : "none";
      if (show) visibleMsgs += 1;
    }
    if (this.chatEmpty) {
      this.chatEmpty.style.display = this.activeChatTab === "normal" && visibleMsgs === 0 ? "flex" : "none";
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

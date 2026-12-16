/**
 * Utility & Dialog Management Widgets:
 *   - `ChatWidget`: Bottom-left tabbed chat box (All / Normal / Party / Guild / System)
 *   - `QuestLogWidget`: Live Ruben Village Quest Log (L) synced via HudEventBus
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

export class QuestLogWidget implements HudWidget {
  public readonly id = "questLog" as const;

  private questList!: HTMLDivElement;
  private unsubs: Array<() => void> = [];
  private progress = {
    walkedRuben: false,
    maxCombo: 0,
    skillsCast: 0,
    awakened: false,
    potionsUsed: 0,
  };

  public mount(ctx: HudContext): void {
    this.questList = $<HTMLDivElement>("quest-list");

    this.unsubs.push(
      ctx.bus.on("combat:walked", () => {
        this.progress.walkedRuben = true;
      }),
      ctx.bus.on("awakening:active", () => {
        this.progress.awakened = true;
      }),
      ctx.bus.on("combo:updated", ({ chain }) => {
        if (chain > this.progress.maxCombo) this.progress.maxCombo = chain;
      }),
      ctx.bus.on("skill:specialActive", ({ clip }) => {
        if (clip !== "BoostPower") this.progress.skillsCast += 1;
      }),
      ctx.bus.on("consumable:used", ({ result }) => {
        if (result.ok && (result.fullRecovery || result.hpRestored || result.mpRestored)) {
          this.progress.potionsUsed += 1;
          this.render();
        }
      }),
      ctx.bus.on("window:changed", ({ openWindowId }) => {
        if (openWindowId === "win-quest") this.render();
      })
    );

    this.render();
  }

  public render(): void {
    const q = this.progress;
    const cards = [
      {
        title: "[Epic] Protecting the El Tree",
        objs: [
          {
            label: "Patrol Ruben Village 2.5D path (← / →)",
            done: q.walkedRuben,
            txt: q.walkedRuben ? "1/1" : "0/1",
          },
          {
            label: "Land a 4-Hit Sword Combo (Z·Z·Z·Z)",
            done: q.maxCombo >= 4,
            txt: `${Math.min(q.maxCombo, 4)}/4`,
          },
        ],
      },
      {
        title: "[Training] Way of the Sword",
        objs: [
          {
            label: "Activate a Special Active Skill (A/S/D/C or Q/W/E/R)",
            done: q.skillsCast >= 1,
            txt: `${Math.min(q.skillsCast, 1)}/1`,
          },
          {
            label: "Enter Awakening Aura (Left Ctrl)",
            done: q.awakened,
            txt: q.awakened ? "1/1" : "0/1",
          },
        ],
      },
      {
        title: "[Village] Ruben Provision Check",
        objs: [
          {
            label: "Use a Consumable Potion (QuickSlot 1–6 or Bag I)",
            done: q.potionsUsed >= 1,
            txt: `${Math.min(q.potionsUsed, 1)}/1`,
          },
        ],
      },
    ];
    this.questList.innerHTML = cards
      .map((c) => {
        const allDone = c.objs.every((o) => o.done);
        return `<div class="el-quest-card${allDone ? " done" : ""}">
          <div class="el-quest-title">${c.title}${allDone ? " — COMPLETE" : ""}</div>
          ${c.objs
            .map(
              (o) =>
                `<div class="el-quest-obj${o.done ? " complete" : ""}"><span>${o.label}</span><b>${o.txt}</b></div>`
            )
            .join("")}
        </div>`;
      })
      .join("");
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
  private readonly windowIds = [
    "win-bag",
    "win-char",
    "win-skill",
    "win-shop",
    "win-quest",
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

  public toggleWindow(id: string): void {
    const next = this.openWindowId === id ? null : id;
    this.openWindowId = next;
    for (const wid of this.windowIds) {
      $(wid).classList.toggle("open", wid === next);
    }
    document.body.classList.toggle(
      "skill-tree-open",
      next === "win-skill" || next === "win-shop" || next === "win-bag"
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

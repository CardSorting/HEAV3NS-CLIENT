/**
 * Bottom-Center Hotbar Widgets:
 *   - `QuickSlotWidget`: 6-slot Consumable QuickSlots (Keys 1..6)
 *   - `SkillHotbarWidget`: 4×2 Skill Slot A/B Bar (A/S/D/C ↔ Q/W/E/R + Space Swap + Ctrl Awaken)
 */
import type { ConsumeMutationResult } from "../../inventory/types.ts";
import type { EquippedSlotInfo } from "../../ui/skillTreeUi.ts";
import type { PlayerPose } from "../../wasm/coreBridge.ts";
import type { HudContext, HudWidget } from "../types.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class QuickSlotWidget implements HudWidget {
  public readonly id = "quickSlotBar" as const;

  private ctx!: HudContext;
  private unsubs: Array<() => void> = [];
  private readonly qsBtns: HTMLButtonElement[] = [];
  private readonly qsCooldowns = [0, 0, 0, 0, 0, 0];

  public mount(ctx: HudContext): void {
    this.ctx = ctx;
    this.qsBtns.length = 0;

    for (let qs = 1; qs <= 6; qs++) {
      const btn = $<HTMLButtonElement>(`btn-qs-${qs}`);
      btn.onclick = () => this.useQuickSlot(qs);
      this.qsBtns.push(btn);
    }

    this.unsubs.push(
      ctx.bus.on("consumable:used", ({ result }) => this.syncConsumedResult(result))
    );
  }

  public useQuickSlot(slot: number): void {
    if (slot < 1 || slot > 6) return;
    const idx = slot - 1;
    if (this.qsCooldowns[idx] > 0.05) {
      this.ctx.bus.emit("chat:append", {
        line: `[ITEM] QuickSlot [${slot}] cooling down (${this.qsCooldowns[idx].toFixed(1)}s)`,
        category: "system",
      });
      return;
    }
    const res = this.ctx.getInventory()?.useQuickSlotItem(slot);
    if (!res?.ok && res?.reason) {
      this.ctx.bus.emit("chat:append", { line: `[ITEM] ${res.reason}`, category: "system" });
    }
  }

  private syncConsumedResult(res: ConsumeMutationResult): void {
    if (!res.ok || !res.item) return;
    const item = res.item;
    if (item.quickSlot && item.cdSecs) {
      this.qsCooldowns[item.quickSlot - 1] = item.cdSecs;
      const qtyEl = document.getElementById(`qs-qty-${item.quickSlot}`);
      if (qtyEl) qtyEl.textContent = String(item.qty);
      this.qsBtns[item.quickSlot - 1]?.classList.toggle("empty", item.qty <= 0);
    }
  }

  public update(_pose: PlayerPose, dt: number): void {
    for (let i = 0; i < 6; i++) {
      if (this.qsCooldowns[i] > 0) {
        this.qsCooldowns[i] = Math.max(0, this.qsCooldowns[i] - dt);
      }
      const btn = this.qsBtns[i];
      if (!btn) continue;
      const cd = this.qsCooldowns[i];
      const cdEl = btn.querySelector(".skill-cd") as HTMLSpanElement | null;
      if (cd > 0.05) {
        btn.classList.add("on-cd");
        if (cdEl) cdEl.textContent = `${cd.toFixed(1)}`;
      } else {
        btn.classList.remove("on-cd");
      }
    }
  }

  public dispose(): void {
    for (const off of this.unsubs) off();
    this.unsubs = [];
  }
}

export class SkillHotbarWidget implements HudWidget {
  public readonly id = "skillHotbar" as const;

  private swapBarLabel!: HTMLSpanElement;
  private skillBarTitle!: HTMLSpanElement;
  private skillRowA!: HTMLDivElement;
  private skillRowB!: HTMLDivElement;
  private combatLine!: HTMLSpanElement;
  private readonly skillBtns: HTMLButtonElement[] = [];
  private slotToPlayable: number[] = [1, 2, 3, 4, 5, 6, 7, 8];
  private clipToSkillName = new Map<string, string>();

  public setClipDisplayNames(clipToName?: Record<string, string>): void {
    this.clipToSkillName = new Map(Object.entries(clipToName ?? {}));
  }

  public mount(ctx: HudContext): void {
    this.swapBarLabel = $<HTMLSpanElement>("swap-bar-label");
    this.skillBarTitle = $<HTMLSpanElement>("skill-bar-title");
    this.skillRowA = $<HTMLDivElement>("skill-row-a");
    this.skillRowB = $<HTMLDivElement>("skill-row-b");
    this.combatLine = $<HTMLSpanElement>("combat-line");

    $<HTMLButtonElement>("btn-swap-slot").onclick = () => ctx.callbacks.onSwapSkillBar();
    $<HTMLButtonElement>("btn-awake").onclick = () => ctx.callbacks.onAwake();

    this.skillBtns.length = 0;
    for (let slot = 1; slot <= 8; slot++) {
      const btn = $<HTMLButtonElement>(`btn-sk-${slot}`);
      btn.onclick = () => ctx.callbacks.onSkill(slot);
      this.skillBtns.push(btn);
    }

    this.syncSkillBarDisplay("A");
  }

  public syncSkillBarDisplay(activeBar: "A" | "B"): void {
    this.swapBarLabel.textContent = activeBar;
    const isA = activeBar === "A";
    this.skillRowA.classList.toggle("active-row", isA);
    this.skillRowA.classList.toggle("inactive-row", !isA);
    this.skillRowB.classList.toggle("active-row", !isA);
    this.skillRowB.classList.toggle("inactive-row", isA);
    const primaryKeys = ["A", "S", "D", "C"];
    const secondaryKeys = ["Q", "W", "E", "R"];
    for (let i = 0; i < 4; i++) {
      $(`sk-key-${i + 1}`).textContent = isA ? primaryKeys[i] : secondaryKeys[i];
      $(`sk-key-${i + 5}`).textContent = isA ? secondaryKeys[i] : primaryKeys[i];
    }
    this.skillBarTitle.textContent = isA ? "Slot A" : "Slot B";
  }

  public applyEquippedSlots(slots: EquippedSlotInfo[]): void {
    const keys = ["A", "S", "D", "C", "Q", "W", "E", "R"];
    for (const s of slots) {
      const btn = this.skillBtns[s.hudSlotIndex];
      if (!btn) continue;
      this.slotToPlayable[s.hudSlotIndex] = s.playableSlot;
      btn.dataset.cost = String(Math.round(s.mpCost));
      btn.title = `[${keys[s.hudSlotIndex]}] ${s.name}${s.mpCost > 0 ? ` (${Math.round(s.mpCost)} MP)` : ""}`;
      const img = btn.querySelector("img");
      if (img) {
        img.src = s.iconUrl;
        img.alt = s.name;
      }
      const mpEl = btn.querySelector(".el-slot-sub, .skill-mp");
      if (mpEl) {
        mpEl.textContent = s.mpCost > 0 ? String(Math.round(s.mpCost)) : "0";
      }
    }
  }

  public update(pose: PlayerPose, _dt: number): void {
    const mappedName = this.clipToSkillName.get(pose.anim_clip) ?? pose.active_action_name;
    const stateLabel = mappedName
      ? `${mappedName}${pose.attack_active ? " [HIT]" : ""}`
      : pose.anim_clip;
    this.combatLine.textContent = `${stateLabel} · ${pose.hit_count} Hits`;

    for (let i = 0; i < this.skillBtns.length; i++) {
      const btn = this.skillBtns[i];
      const playableIdx = (this.slotToPlayable[i] ?? 0) - 1;
      const cd = playableIdx >= 0 ? (pose.cooldowns[playableIdx] ?? 0) : 0;
      const cost = Number(btn.dataset.cost ?? "0");
      const cdEl = btn.querySelector(".skill-cd") as HTMLSpanElement | null;
      if (cd > 0.05) {
        btn.classList.add("on-cd");
        if (cdEl) cdEl.textContent = `${cd.toFixed(1)}s`;
      } else {
        btn.classList.remove("on-cd");
      }
      btn.classList.toggle("oom", cd <= 0.05 && pose.mp + 0.01 < cost);
    }
  }
}

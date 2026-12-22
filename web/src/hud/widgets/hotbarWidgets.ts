/**
 * Bottom-Center PvP Skill Hotbar Widget:
 *   - `SkillHotbarWidget`: 4×2 Skill Slot A/B Bar (A/S/D/C ↔ Q/W/E/R + Space Swap + Ctrl Awaken)
 *   - Consumable QuickSlots (1..6) intentionally removed for PvP-focused gameplay.
 */
import { getClassDisplayName } from "../../branding/brandIdentity.ts";
import type { EquippedSlotInfo } from "../../ui/skillTreeUi.ts";
import type { PlayerPose } from "../../wasm/coreBridge.ts";
import type { HudContext, HudWidget } from "../types.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class SkillHotbarWidget implements HudWidget {
  public readonly id = "skillHotbar" as const;

  private swapBarLabel!: HTMLSpanElement;
  private skillBarTitle!: HTMLSpanElement;
  private skillRowA!: HTMLDivElement;
  private skillRowB!: HTMLDivElement;
  private combatLine!: HTMLSpanElement;
  private swapBtn!: HTMLButtonElement;
  private awakeBtn!: HTMLButtonElement;
  private readonly skillBtns: HTMLButtonElement[] = [];
  private slotToPlayable: number[] = [1, 2, 3, 4, 5, 6, 7, 8];
  private clipToSkillName = new Map<string, string>();
  private combatActionsEnabled = true;
  private visualOnlyClassTitle = "";
  private mountedDom = false;

  public setClipDisplayNames(clipToName?: Record<string, string>): void {
    this.clipToSkillName = new Map(Object.entries(clipToName ?? {}));
  }

  public mount(ctx: HudContext): void {
    if (!document.getElementById("el-hotbar")) {
      this.mountedDom = false;
      return;
    }
    this.mountedDom = true;
    this.swapBarLabel = $<HTMLSpanElement>("swap-bar-label");
    this.skillBarTitle = $<HTMLSpanElement>("skill-bar-title");
    this.skillRowA = $<HTMLDivElement>("skill-row-a");
    this.skillRowB = $<HTMLDivElement>("skill-row-b");
    this.combatLine = $<HTMLSpanElement>("combat-line");

    this.swapBtn = $<HTMLButtonElement>("btn-swap-slot");
    this.awakeBtn = $<HTMLButtonElement>("btn-awake");
    this.swapBtn.onclick = () => ctx.callbacks.onSwapSkillBar();
    this.awakeBtn.onclick = () => ctx.callbacks.onAwake();

    this.skillBtns.length = 0;
    for (let slot = 1; slot <= 8; slot++) {
      const btn = $<HTMLButtonElement>(`btn-sk-${slot}`);
      btn.onclick = () => ctx.callbacks.onSkill(slot);
      this.skillBtns.push(btn);
    }

    this.syncSkillBarDisplay("A");
  }

  public syncSkillBarDisplay(activeBar: "A" | "B"): void {
    if (!this.mountedDom) return;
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

  public setCombatActionsEnabled(enabled: boolean, classTitle = ""): void {
    this.combatActionsEnabled = enabled;
    this.visualOnlyClassTitle = getClassDisplayName(classTitle);
    const hotbar = typeof document !== "undefined" ? document.getElementById("el-hotbar") : null;
    if (hotbar) {
      hotbar.classList.toggle("is-visual-only", !enabled);
      hotbar.hidden = !enabled;
    }
    if (this.swapBtn) this.swapBtn.disabled = !enabled;
    if (this.awakeBtn) this.awakeBtn.disabled = !enabled;
    for (let i = 0; i < this.skillBtns.length; i++) {
      const btn = this.skillBtns[i];
      if (!btn) continue;
      if (!enabled) {
        btn.disabled = true;
        btn.classList.add("visual-only-locked");
        btn.title = `Visual Showcase Only — Skills & Z/X attacks are disabled for ${this.visualOnlyClassTitle || "this character"}`;
      } else {
        btn.classList.remove("visual-only-locked");
        btn.disabled = (this.slotToPlayable[i] ?? 0) <= 0;
      }
    }
    if (!enabled && this.combatLine) {
      this.combatLine.textContent = "🔒 Visuals Only · Z/X & Skills Disabled";
    }
  }

  public applyEquippedSlots(slots: EquippedSlotInfo[]): void {
    if (!this.mountedDom) return;
    const keys = ["A", "S", "D", "C", "Q", "W", "E", "R"];
    for (const s of slots) {
      if (s.recoveredClip) {
        this.clipToSkillName.set(s.recoveredClip, s.name);
      }
      const btn = this.skillBtns[s.hudSlotIndex];
      if (!btn) continue;
      const isRec = s.recovered !== false && s.playableSlot > 0;
      this.slotToPlayable[s.hudSlotIndex] = isRec ? s.playableSlot : 0;
      btn.dataset.cost = String(Math.round(s.mpCost));
      btn.disabled = !this.combatActionsEnabled || !isRec;
      btn.classList.toggle("unrecovered", !isRec);
      btn.classList.toggle("visual-only-locked", !this.combatActionsEnabled);
      btn.title = !this.combatActionsEnabled
        ? `Visual Showcase Only — Skills & Z/X attacks are disabled for ${this.visualOnlyClassTitle || "this character"}`
        : isRec
          ? `[${keys[s.hudSlotIndex]}] ${s.name}${s.mpCost > 0 ? ` (${Math.round(s.mpCost)} MP)` : ""}`
          : `[${keys[s.hudSlotIndex]}] ${s.name} — Not Yet Recovered from Original Client`;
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
    if (!this.mountedDom) return;
    if (!this.combatActionsEnabled) {
      this.combatLine.textContent = "🔒 Visuals Only · Z/X & Skills Disabled";
      return;
    }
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

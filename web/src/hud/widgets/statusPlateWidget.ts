/**
 * Top-Left Character Status Plate, Buff Bar, Way of the Sword & Character Modal Stats Widget.
 */
import type { CharacterRuntimeProfile } from "../../characters/types.ts";
import type { ComputedCharacterStats, ConsumeMutationResult } from "../../inventory/types.ts";
import type { PlayerPose, UnitSummary } from "../../wasm/coreBridge.ts";
import type { HudContext, HudWidget } from "../types.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class StatusPlateWidget implements HudWidget {
  public readonly id = "statusPlate" as const;

  private ctx!: HudContext;
  private unsubs: Array<() => void> = [];

  private awakeBadge!: HTMLSpanElement;
  private charNameEl!: HTMLSpanElement;
  private classTagEl: HTMLElement | null = null;
  private portraitImgEl: HTMLImageElement | null = null;
  private lvTagEl!: HTMLSpanElement;
  private hpFill!: HTMLDivElement;
  private hpText!: HTMLDivElement;
  private mpFill!: HTMLDivElement;
  private mpText!: HTMLDivElement;
  private rageFill!: HTMLImageElement;
  private beads: HTMLImageElement[] = [];
  private wosFill!: HTMLDivElement;
  private wosLabel!: HTMLDivElement;
  private buffArmageddon!: HTMLDivElement;
  private buffArmageddonSec!: HTMLSpanElement;
  private buffAwakening!: HTMLDivElement;
  private buffAwakeningSec!: HTMLSpanElement;
  private charWosStat!: HTMLElement;
  private charHpStat!: HTMLElement;
  private charPhysStat: HTMLElement | null = null;
  private charMagStat: HTMLElement | null = null;
  private charCritStat: HTMLElement | null = null;
  private charLine!: HTMLDivElement;
  private charPosDetail!: HTMLDivElement;
  private edVal!: HTMLElement;

  private maxHp = 11250;
  private curHp = 11250;
  private wosBalance = -35;
  private walkedNotified = false;
  private supportsArmageddonBuff = true;
  private activeClassTitle = "Lord Knight";
  private clipToSkillName = new Map<string, string>();

  public mount(ctx: HudContext): void {
    this.ctx = ctx;

    this.awakeBadge = $<HTMLSpanElement>("awake-badge");
    this.charNameEl = $<HTMLSpanElement>("el-char-name");
    this.classTagEl = document.querySelector<HTMLElement>(".el-class-tag");
    this.portraitImgEl = document.querySelector<HTMLImageElement>(".el-portrait-img");
    this.lvTagEl = $<HTMLSpanElement>("el-lv-tag");
    this.hpFill = $<HTMLDivElement>("el-hp-fill");
    this.hpText = $<HTMLDivElement>("el-hp-text");
    this.mpFill = $<HTMLDivElement>("mp-fill");
    this.mpText = $<HTMLDivElement>("mp-text");
    this.rageFill = $<HTMLImageElement>("el-rage-fill");
    this.beads = [
      $<HTMLImageElement>("el-bead-1"),
      $<HTMLImageElement>("el-bead-2"),
      $<HTMLImageElement>("el-bead-3"),
    ];
    this.wosFill = $<HTMLDivElement>("el-wos-fill");
    this.wosLabel = $<HTMLDivElement>("el-wos-label");
    this.buffArmageddon = $<HTMLDivElement>("buff-armageddon");
    this.buffArmageddonSec = $<HTMLSpanElement>("buff-armageddon-sec");
    this.buffAwakening = $<HTMLDivElement>("buff-awakening");
    this.buffAwakeningSec = $<HTMLSpanElement>("buff-awakening-sec");
    this.charWosStat = $<HTMLElement>("char-wos-stat");
    this.charHpStat = $<HTMLElement>("char-hp-stat");
    this.charPhysStat = document.getElementById("char-phys-stat");
    this.charMagStat = document.getElementById("char-mag-stat");
    this.charCritStat = document.getElementById("char-crit-stat");
    this.charLine = $<HTMLDivElement>("char-line");
    this.charPosDetail = $<HTMLDivElement>("char-pos-detail");
    this.edVal = $<HTMLElement>("el-ed-val");

    $<HTMLDivElement>("el-beads").onclick = () => ctx.callbacks.onAwake();

    this.unsubs.push(
      ctx.bus.on("stats:changed", ({ stats }) => this.applyStats(stats)),
      ctx.bus.on("consumable:used", ({ result }) => this.applyConsumable(result)),
      ctx.bus.on("unit:selected", ({ unit }) => this.applyUnitInfo(unit)),
      ctx.bus.on("pos:updated", ({ x, y, z, lineIndex }) => {
        this.charPosDetail.textContent = `Pos: (${x.toFixed(0)}, ${y.toFixed(0)}, ${z.toFixed(0)}) · Line #${lineIndex}`;
      })
    );
  }

  public applyStats(stats: ComputedCharacterStats): void {
    const ratio = this.maxHp > 0 ? this.curHp / this.maxHp : 1;
    this.maxHp = Math.max(1, stats.maxHp);
    this.curHp = Math.min(this.maxHp, Math.max(1, Math.round(this.maxHp * ratio)));
    this.hpText.textContent = `${this.curHp.toLocaleString()} / ${this.maxHp.toLocaleString()}`;
    this.charHpStat.textContent = this.maxHp.toLocaleString();
    if (this.charPhysStat) {
      this.charPhysStat.textContent = `${stats.physAtk.toLocaleString()} / ${stats.physDef.toLocaleString()}`;
    }
    if (this.charMagStat) {
      this.charMagStat.textContent = `${stats.magAtk.toLocaleString()} / ${stats.magDef.toLocaleString()}`;
    }
    if (this.charCritStat) {
      this.charCritStat.textContent = `${stats.critPct}% / ${stats.speedPct}%`;
    }
  }

  public applyUnitInfo(u: UnitSummary): void {
    const pvpLevel = Math.max(65, u.level || 65);
    this.maxHp = Math.max(1, u.total_hp || 11250);
    this.curHp = this.maxHp;
    this.charNameEl.textContent = u.nickname;
    this.lvTagEl.textContent = `Lv.${pvpLevel}`;
    this.hpText.textContent = `${this.curHp.toLocaleString()} / ${this.maxHp.toLocaleString()}`;
    this.charHpStat.textContent = this.maxHp.toLocaleString();
    this.charLine.textContent = `${u.nickname} (${this.activeClassTitle} · Lv.${pvpLevel})`;
    this.edVal.textContent = u.ed.toLocaleString();
  }

  public applyCharacterProfile(
    profile: CharacterRuntimeProfile,
    nickname: string,
    classTitle: string,
    level: number
  ): void {
    this.activeClassTitle = classTitle;
    this.supportsArmageddonBuff = profile.capabilities.supportsArmageddonBuff;
    this.clipToSkillName = new Map(Object.entries(profile.skills.clipToDisplayName));
    this.charNameEl.textContent = nickname;
    if (this.classTagEl) this.classTagEl.textContent = classTitle;
    this.lvTagEl.textContent = `Lv.${level}`;
    this.charLine.textContent = `${nickname} (${classTitle} · Lv.${level})`;
    if (this.portraitImgEl) {
      this.portraitImgEl.src = profile.meshes.portraitUrl;
      this.portraitImgEl.alt = nickname;
    }
  }

  private applyConsumable(res: ConsumeMutationResult): void {
    if (!res.ok || !res.item) return;
    const item = res.item;
    if (res.fullRecovery) {
      this.curHp = this.maxHp;
      this.ctx.callbacks.onRefillMp();
      this.ctx.bus.emit("chat:append", {
        line: `[ITEM] Used ${item.name} (${item.qty} left) — Full HP & MP restored!`,
        category: "combat",
      });
    } else if (res.hpRestored || res.mpRestored) {
      if (res.hpRestored) this.curHp = Math.min(this.maxHp, this.curHp + res.hpRestored);
      if (res.mpRestored) this.ctx.callbacks.onMpDelta(res.mpRestored);
      const parts: string[] = [];
      if (res.hpRestored) parts.push(`+${res.hpRestored.toLocaleString()} HP`);
      if (res.mpRestored) parts.push(`+${res.mpRestored} MP`);
      this.ctx.bus.emit("chat:append", {
        line: `[ITEM] Used ${item.name} (${item.qty} left) — ${parts.join(", ")}`,
        category: "combat",
      });
    }
  }

  public setArenaHp(curHp: number, maxHp?: number): void {
    if (typeof maxHp === "number" && maxHp > 0) {
      this.maxHp = Math.round(maxHp);
    }
    const prev = this.curHp;
    this.curHp = Math.max(0, Math.min(this.maxHp, Math.round(curHp)));
    const hpPct = Math.max(0, Math.min(100, (this.curHp / Math.max(1, this.maxHp)) * 100));
    this.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.hpText.textContent = `${this.curHp.toLocaleString()} / ${this.maxHp.toLocaleString()}`;
    if (this.curHp < prev) {
      const plate = document.getElementById("el-status");
      if (plate) {
        plate.classList.remove("el-hp-damaged");
        void plate.offsetWidth;
        plate.classList.add("el-hp-damaged");
      }
    }
  }

  public getArenaHp(): { curHp: number; maxHp: number } {
    return { curHp: this.curHp, maxHp: this.maxHp };
  }

  public update(pose: PlayerPose, _dt: number): void {
    const hpPct = Math.max(0, Math.min(100, (this.curHp / this.maxHp) * 100));
    const mpPct = Math.max(0, Math.min(100, (pose.mp / pose.max_mp) * 100));
    this.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.hpText.textContent = `${Math.round(this.curHp).toLocaleString()} / ${this.maxHp.toLocaleString()}`;
    this.mpFill.style.width = `${mpPct.toFixed(1)}%`;
    this.mpFill.classList.toggle("active", pose.is_special_active);
    this.mpText.textContent = `${Math.round(pose.mp)} / ${Math.round(pose.max_mp)}`;

    const awakePct = pose.awakened_secs > 0 ? (pose.awakened_secs / 30.0) * 100 : 100;
    const insetTop = Math.max(0, Math.min(100, 100 - awakePct));
    this.rageFill.style.clipPath = `inset(${insetTop.toFixed(1)}% 0 0 0)`;

    if (pose.awakened_secs > 0) {
      this.ctx.bus.emit("awakening:active", undefined);
      this.awakeBadge.style.display = "inline-block";
      this.awakeBadge.textContent = `AWAKENED ${pose.awakened_secs.toFixed(0)}s`;
      this.buffAwakening.classList.add("active");
      this.buffAwakeningSec.textContent = `${Math.ceil(pose.awakened_secs)}s`;
      const lit = Math.ceil((pose.awakened_secs / 30.0) * 3);
      this.beads.forEach((b, i) => {
        b.src = i < lit ? `/staging/assets/ui/ell_${i + 1}.png` : "/staging/assets/ui/ell_gray.png";
      });
    } else {
      this.awakeBadge.style.display = "none";
      this.buffAwakening.classList.remove("active");
      this.beads.forEach((b, i) => {
        b.src = `/staging/assets/ui/ell_${i + 1}.png`;
      });
    }

    if (pose.armageddon_secs > 0 && this.supportsArmageddonBuff) {
      this.buffArmageddon.classList.add("active");
      this.buffArmageddon.classList.toggle("hyper", pose.awakened_secs > 0);
      this.buffArmageddonSec.textContent = `${Math.ceil(pose.armageddon_secs)}s`;
    } else {
      this.buffArmageddon.classList.remove("active");
    }

    if (!this.walkedNotified && (pose.anim_clip === "Walk" || pose.anim_clip === "Dash")) {
      this.walkedNotified = true;
      this.ctx.bus.emit("combat:walked", undefined);
    }

    // Way of the Sword (Vitality Blue <-> Destruction Red)
    if (pose.hit_triggered) {
      this.wosBalance = pose.is_special_active
        ? Math.max(-100, this.wosBalance - 22)
        : Math.min(100, this.wosBalance + 14);
    }
    const isDestruction = this.wosBalance >= 0;
    const wosPct = Math.max(12, Math.abs(this.wosBalance));
    this.wosFill.style.width = `${wosPct.toFixed(1)}%`;
    this.wosFill.classList.toggle("destruction", isDestruction);
    this.wosLabel.textContent = isDestruction ? "DESTRUCTION" : "VITALITY";
    this.charWosStat.textContent = isDestruction ? "Destruction Aura (Red)" : "Vitality Aura (Blue)";

    if (pose.activation_notice) {
      let notice = pose.activation_notice;
      const heroSkillName = this.clipToSkillName.get(pose.anim_clip);
      if (heroSkillName && pose.active_action_name && heroSkillName !== pose.active_action_name) {
        notice = notice.replace(pose.active_action_name, heroSkillName);
      }
      this.ctx.bus.emit("chat:append", {
        line: `[COMBAT] ${notice}`,
        category: "combat",
      });
    }
  }

  public dispose(): void {
    for (const off of this.unsubs) off();
    this.unsubs = [];
  }
}

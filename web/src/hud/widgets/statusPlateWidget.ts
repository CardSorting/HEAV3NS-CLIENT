/**
 * Top-Left Character Status Plate, Buff Bar & Way of the Sword Widget.
 */
import { getClassDisplayName, sanitizeBrandText } from "../../branding/brandIdentity.ts";
import type { CharacterRuntimeProfile } from "../../characters/types.ts";
import { createAstralCoreGemUri } from "../../icons/celestialStarterIcons.ts";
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

  private statusPlateEl: HTMLElement | null = null;
  private maxHp = 11250;
  private curHp = 11250;
  private wosBalance = -35;
  private walkedNotified = false;
  private supportsArmageddonBuff = true;
  private clipToSkillName = new Map<string, string>();
  private mountedDom = false;

  // Dirty-checking cache so 60 FPS `update()` performs ZERO redundant DOM writes or SVG data-URI decodes!
  private lastHpPctStr = "";
  private lastHpTextStr = "";
  private lastMpPctStr = "";
  private lastMpTextStr = "";
  private lastSpecialActive: boolean | null = null;
  private lastInsetTopStr = "";
  private lastAwakeSec = -1;
  private lastBeadLitCount = -1;
  private lastArmageddonSec = -1;
  private lastArmageddonHyper: boolean | null = null;
  private damageFlashRaf: number | null = null;

  public mount(ctx: HudContext): void {
    this.ctx = ctx;

    this.unsubs.push(
      ctx.bus.on("stats:changed", ({ stats }) => this.applyStats(stats)),
      ctx.bus.on("consumable:used", ({ result }) => this.applyConsumable(result)),
      ctx.bus.on("unit:selected", ({ unit }) => this.applyUnitInfo(unit))
    );

    this.statusPlateEl = document.getElementById("el-status");
    if (!this.statusPlateEl) {
      this.mountedDom = false;
      return;
    }
    this.mountedDom = true;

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

    $<HTMLDivElement>("el-beads").onclick = () => ctx.callbacks.onAwake();
  }

  public applyStats(stats: ComputedCharacterStats): void {
    const ratio = this.maxHp > 0 ? this.curHp / this.maxHp : 1;
    this.maxHp = Math.max(1, stats.maxHp);
    this.curHp = Math.min(this.maxHp, Math.max(1, Math.round(this.maxHp * ratio)));
    if (this.mountedDom && this.hpText) {
      this.hpText.textContent = `${this.curHp.toLocaleString()} / ${this.maxHp.toLocaleString()}`;
    }
  }

  public applyUnitInfo(u: UnitSummary): void {
    const pvpLevel = Math.max(65, u.level || 65);
    this.maxHp = Math.max(1, u.total_hp || 11250);
    this.curHp = this.maxHp;
    if (!this.mountedDom) return;
    this.charNameEl.textContent = sanitizeBrandText(u.nickname);
    this.lvTagEl.textContent = `Lv.${pvpLevel}`;
    this.hpText.textContent = `${this.curHp.toLocaleString()} / ${this.maxHp.toLocaleString()}`;
  }

  public applyCharacterProfile(
    profile: CharacterRuntimeProfile,
    nickname: string,
    classTitle: string,
    level: number
  ): void {
    this.supportsArmageddonBuff = profile.capabilities.supportsArmageddonBuff;
    this.clipToSkillName = new Map(Object.entries(profile.skills.clipToDisplayName));
    if (!this.mountedDom) return;
    const displayNick = sanitizeBrandText(nickname);
    this.charNameEl.textContent = displayNick;
    if (this.classTagEl) this.classTagEl.textContent = getClassDisplayName(classTitle);
    this.lvTagEl.textContent = `Lv.${level}`;
    if (this.portraitImgEl) {
      this.portraitImgEl.src = profile.meshes.portraitUrl;
      this.portraitImgEl.alt = displayNick;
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
    if (!this.mountedDom) return;
    const hpPct = Math.max(0, Math.min(100, (this.curHp / Math.max(1, this.maxHp)) * 100));
    this.hpFill.style.width = `${hpPct.toFixed(1)}%`;
    this.hpText.textContent = `${this.curHp.toLocaleString()} / ${this.maxHp.toLocaleString()}`;
    if (this.curHp < prev && this.statusPlateEl) {
      const plate = this.statusPlateEl;
      plate.classList.remove("el-hp-damaged");
      // Schedule class re-add on next animation frame instead of forcing a synchronous `offsetWidth` reflow!
      if (this.damageFlashRaf !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this.damageFlashRaf);
      }
      if (typeof requestAnimationFrame === "function") {
        this.damageFlashRaf = requestAnimationFrame(() => {
          this.damageFlashRaf = null;
          plate.classList.add("el-hp-damaged");
        });
      } else {
        plate.classList.add("el-hp-damaged");
      }
    }
  }

  public getArenaHp(): { curHp: number; maxHp: number } {
    return { curHp: this.curHp, maxHp: this.maxHp };
  }

  public update(pose: PlayerPose, _dt: number): void {
    if (!this.mountedDom) return;
    const hpPctStr = `${Math.max(0, Math.min(100, (this.curHp / this.maxHp) * 100)).toFixed(1)}%`;
    if (hpPctStr !== this.lastHpPctStr) {
      this.lastHpPctStr = hpPctStr;
      this.hpFill.style.width = hpPctStr;
    }
    const hpTextStr = `${Math.round(this.curHp).toLocaleString()} / ${this.maxHp.toLocaleString()}`;
    if (hpTextStr !== this.lastHpTextStr) {
      this.lastHpTextStr = hpTextStr;
      this.hpText.textContent = hpTextStr;
    }

    const mpPctStr = `${Math.max(0, Math.min(100, (pose.mp / pose.max_mp) * 100)).toFixed(1)}%`;
    if (mpPctStr !== this.lastMpPctStr) {
      this.lastMpPctStr = mpPctStr;
      this.mpFill.style.width = mpPctStr;
    }
    if (pose.is_special_active !== this.lastSpecialActive) {
      this.lastSpecialActive = pose.is_special_active;
      this.mpFill.classList.toggle("active", pose.is_special_active);
    }
    const mpTextStr = `${Math.round(pose.mp)} / ${Math.round(pose.max_mp)}`;
    if (mpTextStr !== this.lastMpTextStr) {
      this.lastMpTextStr = mpTextStr;
      this.mpText.textContent = mpTextStr;
    }

    const awakePct = pose.awakened_secs > 0 ? (pose.awakened_secs / 30.0) * 100 : 100;
    const insetTopStr = `inset(${Math.max(0, Math.min(100, 100 - awakePct)).toFixed(1)}% 0 0 0)`;
    if (insetTopStr !== this.lastInsetTopStr) {
      this.lastInsetTopStr = insetTopStr;
      this.rageFill.style.clipPath = insetTopStr;
    }

    const awakeCeil = pose.awakened_secs > 0 ? Math.ceil(pose.awakened_secs) : 0;
    const desiredBeadLit = awakeCeil > 0 ? Math.ceil((pose.awakened_secs / 30.0) * 3) : 3;
    if (awakeCeil > 0) {
      this.ctx.bus.emit("awakening:active", undefined);
    }
    if (awakeCeil !== this.lastAwakeSec) {
      this.lastAwakeSec = awakeCeil;
      if (awakeCeil > 0) {
        this.awakeBadge.style.display = "inline-block";
        this.awakeBadge.textContent = `AWAKENED ${pose.awakened_secs.toFixed(0)}s`;
        this.buffAwakening.classList.add("active");
        this.buffAwakeningSec.textContent = `${awakeCeil}s`;
      } else {
        this.awakeBadge.style.display = "none";
        this.buffAwakening.classList.remove("active");
      }
    }
    // Only regenerate & reassign Astral Core SVG data URIs when lit count actually changes (0 decodes/frame steady-state!)
    if (desiredBeadLit !== this.lastBeadLitCount) {
      this.lastBeadLitCount = desiredBeadLit;
      for (let i = 0; i < this.beads.length; i++) {
        this.beads[i].src = createAstralCoreGemUri(i < desiredBeadLit, i);
      }
    }

    const armaCeil = pose.armageddon_secs > 0 && this.supportsArmageddonBuff ? Math.ceil(pose.armageddon_secs) : 0;
    const armaHyper = pose.awakened_secs > 0;
    if (armaCeil !== this.lastArmageddonSec || armaHyper !== this.lastArmageddonHyper) {
      this.lastArmageddonSec = armaCeil;
      this.lastArmageddonHyper = armaHyper;
      if (armaCeil > 0) {
        this.buffArmageddon.classList.add("active");
        this.buffArmageddon.classList.toggle("hyper", armaHyper);
        this.buffArmageddonSec.textContent = `${armaCeil}s`;
      } else {
        this.buffArmageddon.classList.remove("active");
      }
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

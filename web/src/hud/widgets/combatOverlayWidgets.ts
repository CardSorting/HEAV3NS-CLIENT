/**
 * Combat & Spatial Overlay Widgets:
 *   - `ComboCounterWidget`: Center-right authentic Elsword RED_NUM digit counter & rank
 *   - `CutinWidget`: Left-side Special Active anime cut-in banner (HQ_CutIn_Elsword_1/2/3)
 *   - `MinimapWidget`: Top-right Ruben Village minimap live player marker
 */
import type { CharacterRuntimeProfile } from "../../characters/types.ts";
import type { EquippedSlotInfo } from "../../ui/skillTreeUi.ts";
import type { PlayerPose } from "../../wasm/coreBridge.ts";
import type { HudContext, HudWidget } from "../types.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const RUBEN_MIN_X = 488.0;
const RUBEN_MAX_X = 5644.0;

const CUTIN_BY_CLIP: Record<string, string> = {
  SP1a_MegaSlash: "/staging/assets/ui/cutin_elsword_1.png",
  SP1a_AssaultSlash: "/staging/assets/ui/cutin_elsword_1.png",
  SP2a_FlameGeyser: "/staging/assets/ui/cutin_elsword_2.png",
  SP2a_FatalFury: "/staging/assets/ui/cutin_elsword_2.png",
  SP2a_RisingSlash: "/staging/assets/ui/cutin_elsword_2.png",
  SP3a_UnlimitedBlade: "/staging/assets/ui/cutin_elsword_3.png",
  SP3a_ArmageddonBlade: "/staging/assets/ui/cutin_elsword_3.png",
  BoostPower: "/staging/assets/ui/cutin_elsword_3.png",
};

export class ComboCounterWidget implements HudWidget {
  public readonly id = "comboCounter" as const;

  private ctx!: HudContext;
  private comboBox!: HTMLDivElement;
  private comboDigits!: HTMLDivElement;
  private comboRank!: HTMLImageElement;
  private comboBarFill!: HTMLDivElement;

  private lastHitCount = 0;
  private comboChain = 0;
  private comboDecay = 0;
  private mountedDom = false;

  public mount(ctx: HudContext): void {
    this.ctx = ctx;
    if (!document.getElementById("el-combo")) {
      this.mountedDom = false;
      return;
    }
    this.mountedDom = true;
    this.comboBox = $<HTMLDivElement>("el-combo");
    this.comboDigits = $<HTMLDivElement>("el-combo-digits");
    this.comboRank = $<HTMLImageElement>("el-combo-rank");
    this.comboBarFill = $<HTMLDivElement>("el-combo-bar-fill");
  }

  private renderComboDigits(count: number): void {
    const str = String(count);
    this.comboDigits.innerHTML = "";
    for (const ch of str) {
      const img = document.createElement("img");
      img.src = `/staging/assets/ui/num_red_${ch}.png`;
      img.alt = ch;
      this.comboDigits.appendChild(img);
    }
    const rank =
      count >= 12 ? "combo_s" : count >= 7 ? "combo_a" : count >= 4 ? "combo_b" : "combo_c";
    this.comboRank.src = `/staging/assets/ui/${rank}.png`;
  }

  public update(pose: PlayerPose, dt: number): void {
    if (!this.mountedDom) return;
    if (pose.hit_count > this.lastHitCount) {
      this.comboChain += pose.hit_count - this.lastHitCount;
      this.lastHitCount = pose.hit_count;
      this.comboDecay = 3.5;
      this.ctx.bus.emit("combo:updated", { chain: this.comboChain });
      this.renderComboDigits(this.comboChain);
      this.comboBox.classList.add("show");
    }
    if (this.comboDecay > 0) {
      this.comboDecay = Math.max(0, this.comboDecay - dt);
      this.comboBarFill.style.width = `${((this.comboDecay / 3.5) * 132).toFixed(1)}px`;
      if (this.comboDecay === 0) {
        this.comboChain = 0;
        this.comboBox.classList.remove("show");
      }
    }
  }
}

export class CutinWidget implements HudWidget {
  public readonly id = "cutinBanner" as const;

  private ctx!: HudContext;
  private cutinBox!: HTMLDivElement;
  private cutinArt!: HTMLImageElement;
  private cutinTitle!: HTMLDivElement;

  private lastCutinSeq = -1;
  private cutinTimer = 0;
  private hasCustomCutinByClip = true;
  private customCutinUrl = "";
  private clipToSkillName = new Map<string, string>();
  private mountedDom = false;

  public mount(ctx: HudContext): void {
    this.ctx = ctx;
    if (!document.getElementById("el-cutin")) {
      this.mountedDom = false;
      return;
    }
    this.mountedDom = true;
    this.cutinBox = $<HTMLDivElement>("el-cutin");
    this.cutinArt = $<HTMLImageElement>("el-cutin-art");
    this.cutinTitle = $<HTMLDivElement>("el-cutin-title");
  }

  public applyCharacterProfile(profile: CharacterRuntimeProfile): void {
    this.hasCustomCutinByClip = profile.capabilities.hasCustomCutinByClip;
    this.customCutinUrl = profile.meshes.cutinUrl;
    this.clipToSkillName = new Map(Object.entries(profile.skills.clipToDisplayName));
  }

  public applyEquippedSlots(slots: EquippedSlotInfo[]): void {
    for (const s of slots) {
      if (s.recoveredClip) {
        this.clipToSkillName.set(s.recoveredClip, s.name);
      }
    }
  }

  public update(pose: PlayerPose, dt: number): void {
    if (!this.mountedDom) return;
    if (pose.is_special_active && pose.action_seq !== this.lastCutinSeq) {
      this.lastCutinSeq = pose.action_seq;
      const displayName = this.clipToSkillName.get(pose.anim_clip) ?? pose.active_action_name;
      this.ctx.bus.emit("skill:specialActive", {
        clip: pose.anim_clip,
        actionName: displayName,
      });
      this.cutinArt.src =
        !this.hasCustomCutinByClip && this.customCutinUrl
          ? this.customCutinUrl
          : CUTIN_BY_CLIP[pose.anim_clip] ?? this.customCutinUrl ?? "/staging/assets/ui/cutin_elsword_1.png";
      this.cutinTitle.textContent = `${displayName}!`;
      this.cutinBox.classList.add("show");
      this.cutinTimer = 1.25;
    }
    if (this.cutinTimer > 0) {
      this.cutinTimer = Math.max(0, this.cutinTimer - dt);
      if (this.cutinTimer === 0) {
        this.cutinBox.classList.remove("show");
      }
    }
  }
}

export class MinimapWidget implements HudWidget {
  public readonly id = "minimap" as const;

  private ctx!: HudContext;
  private mmMarker!: HTMLDivElement;
  private mmImg: HTMLImageElement | null = null;
  private minX = RUBEN_MIN_X;
  private maxX = RUBEN_MAX_X;

  public mount(ctx: HudContext): void {
    this.ctx = ctx;
    this.mmMarker = $<HTMLDivElement>("el-mm-marker");
    this.mmImg = document.querySelector<HTMLImageElement>("#el-minimap .el-mm-img");
  }

  public setWorldBounds(minX: number, maxX: number, minimapUrl?: string, worldName?: string): void {
    if (Number.isFinite(minX) && Number.isFinite(maxX) && maxX > minX) {
      this.minX = minX;
      this.maxX = maxX;
    } else {
      this.minX = RUBEN_MIN_X;
      this.maxX = RUBEN_MAX_X;
    }
    if (this.mmImg && minimapUrl) {
      this.mmImg.src = minimapUrl;
      if (worldName) {
        this.mmImg.alt = `${worldName} Minimap`;
      }
    }
  }

  public update(pose: PlayerPose, _dt: number): void {
    const span = Math.max(1, this.maxX - this.minX);
    const normX = Math.max(0, Math.min(1, (pose.pos[0] - this.minX) / span));
    this.mmMarker.style.left = `${(6 + normX * 88).toFixed(1)}%`;
    this.mmMarker.classList.toggle("left", !pose.is_right);
    this.ctx.bus.emit("pos:updated", {
      x: pose.pos[0],
      y: pose.pos[1],
      z: pose.pos[2],
      lineIndex: pose.line_index,
    });
  }
}

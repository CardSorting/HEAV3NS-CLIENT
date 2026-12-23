/**
 * Combat & Spatial Overlay Widgets:
 *   - `ComboCounterWidget`: Center-right authentic Elsword RED_NUM digit counter & rank
 *   - `CutinWidget`: Left-side Special Active anime cut-in banner (HQ_CutIn_Elsword_1/2/3)
 *   - `MinimapWidget`: Top-right Ruben Village minimap live player marker
 */
import { getHeroPortraitUrl } from "../../branding/brandIdentity.ts";
import { resolveCdnAssetUrl } from "../../net/cdnAssetUrl.ts";
import type { CharacterRuntimeProfile } from "../../characters/types.ts";
import { createComboRankBadgeUri } from "../../icons/celestialStarterIcons.ts";
import type { EquippedSlotInfo } from "../../ui/skillTreeUi.ts";
import type { PlayerPose } from "../../wasm/coreBridge.ts";
import type { HudContext, HudWidget } from "../types.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const RUBEN_MIN_X = 488.0;
const RUBEN_MAX_X = 5644.0;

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
  private lastRank: "C" | "B" | "A" | "S" | "" = "";
  private readonly digitSpans: HTMLSpanElement[] = [];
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
    this.comboBarFill.style.transformOrigin = "left center";
  }

  private renderComboDigits(count: number): void {
    const str = String(count);
    // Reuse pooled digit <span> nodes in-place (ZERO innerHTML wipes & ZERO DOM allocations per hit!)
    while (this.digitSpans.length < str.length) {
      const span = document.createElement("span");
      span.className = "h3-combo-digit";
      this.comboDigits.appendChild(span);
      this.digitSpans.push(span);
    }
    for (let i = 0; i < this.digitSpans.length; i++) {
      const span = this.digitSpans[i];
      if (i < str.length) {
        if (span.style.display === "none") span.style.display = "";
        if (span.textContent !== str[i]) span.textContent = str[i];
      } else if (span.style.display !== "none") {
        span.style.display = "none";
      }
    }
    const rank: "C" | "B" | "A" | "S" =
      count >= 12 ? "S" : count >= 7 ? "A" : count >= 4 ? "B" : "C";
    if (rank !== this.lastRank) {
      this.lastRank = rank;
      this.comboRank.src = createComboRankBadgeUri(rank);
      this.comboRank.alt = `Rank ${rank}`;
    }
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
      const frac = Math.max(0, Math.min(1, this.comboDecay / 3.5));
      // Compositor-only transform avoids per-frame layout width recalculation!
      this.comboBarFill.style.transform = `scaleX(${frac.toFixed(3)})`;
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
  private activeHeroId = "elsword";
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
    this.activeHeroId = profile.id;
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
      const rawCutinSrc =
        this.customCutinUrl || getHeroPortraitUrl(this.activeHeroId);
      this.cutinArt.src = resolveCdnAssetUrl(rawCutinSrc);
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
  private lastLeftPct = "";
  private lastFacingLeft: boolean | null = null;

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
    const leftPct = `${(6 + normX * 88).toFixed(1)}%`;
    if (leftPct !== this.lastLeftPct) {
      this.lastLeftPct = leftPct;
      this.mmMarker.style.left = leftPct;
    }
    const facingLeft = !pose.is_right;
    if (facingLeft !== this.lastFacingLeft) {
      this.lastFacingLeft = facingLeft;
      this.mmMarker.classList.toggle("left", facingLeft);
    }
    this.ctx.bus.emit("pos:updated", {
      x: pose.pos[0],
      y: pose.pos[1],
      z: pose.pos[2],
      lineIndex: pose.line_index,
    });
  }
}

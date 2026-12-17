/**
 * Shared Pure Helpers & Reusable Hero Awakening / Basic Combo Handlers (`heroFxCommon.ts`).
 *
 * All FX calls use compiled KOG `GameMajorXMeshPlayer.txt` templets (`spawnTemplet`) or
 * verified `"shockwave"` bursts so every hero preserves KOG's exact blend mode (`normal` vs
 * `additive`), `ZWriteEnable`, native color/alpha timelines, and native 3D proportions.
 */
import * as THREE from "three";
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";

export function fwdPos(ctx: SkillFrameContext, forward: number, height: number): THREE.Vector3 {
  return new THREE.Vector3(ctx.wx + ctx.tx * forward, ctx.wy + height, ctx.wz + ctx.tz * forward);
}

export const forwardPos = fwdPos;

export function makeHeroHandler(
  id: string,
  clipNames: readonly string[],
  onActionStart: (host: SkillFxRuntimeHost, ctx: SkillFrameContext) => void,
  onHitTriggered?: (host: SkillFxRuntimeHost, ctx: SkillFrameContext) => void
): SkillEffectHandler {
  return {
    id,
    clipNames,
    onActionStart,
    onHitTriggered,
  };
}

export class HeroAwakeningHandler implements SkillEffectHandler {
  readonly id: string;
  readonly clipNames = ["BoostPower"] as const;
  private readonly templetName: string;
  private readonly accentTint: number;

  constructor(heroId: string, templetName: string, accentTint: number) {
    this.id = `${heroId}_awakening`;
    this.templetName = templetName;
    this.accentTint = accentTint;
  }

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.spawnRaw("shockwave", {
      pos: fwdPos(ctx, 0, 0.08),
      rotY: ctx.yaw,
      startScale: [0.55, 0.55, 0.55],
      endScale: [1.55, 1.0, 1.55],
      tint: this.accentTint,
      opacity: 0.85,
      timeScale: 1.7,
      lifetime: 0.8,
    });
    host.spawnTemplet(this.templetName, {
      pos: fwdPos(ctx, 0, 0.2),
      rotY: ctx.yaw,
      scaleMult: [0.85, 0.85, 0.85],
      lifetimeOverride: 0.95,
    });
  }
}

export class HeroComboHandler implements SkillEffectHandler {
  readonly id: string;
  readonly clipNames = [
    "ComboZ1",
    "ComboZ2",
    "ComboZ3",
    "ComboZ4",
    "ComboZ4a",
    "ComboX1",
    "ComboX2",
    "ComboX3",
    "ComboX3a",
    "DashComboZ1",
    "DashComboZ2",
    "DashAttackX",
    "JumpAttackZ",
    "JumpAttackX",
  ] as const;

  private readonly lightTemplet: string;
  private readonly heavyTemplet: string;
  private readonly projectileOnX: boolean;
  private readonly projectileYawOffset: number;
  private readonly projectileScale: number;
  private readonly projectileSpeed: number;

  constructor(
    heroId: string,
    lightTemplet: string,
    heavyTemplet: string,
    projectileOnX = false,
    projectileYawOffset = 0,
    projectileScale = 0.88,
    projectileSpeed = 9.0
  ) {
    this.id = `${heroId}_basic_combo`;
    this.lightTemplet = lightTemplet;
    this.heavyTemplet = heavyTemplet;
    this.projectileOnX = projectileOnX;
    this.projectileYawOffset = projectileYawOffset;
    this.projectileScale = projectileScale;
    this.projectileSpeed = projectileSpeed;
  }

  onHitTriggered(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const rawClip = ctx.pose.anim_clip;
    const m = /^CLS_[a-z_]+_(Combo\w+|Dash\w+|Jump\w+)$/.exec(rawClip);
    const clip = m ? m[1] : rawClip;
    const isRangedX =
      this.projectileOnX && (clip.includes("X") || clip === "ComboZ4a");
    const isHeavy = clip.includes("X") || clip.includes("4") || clip.includes("5");
    const tmpl = isRangedX || isHeavy ? this.heavyTemplet : this.lightTemplet;
    const sc = isRangedX ? this.projectileScale : isHeavy ? 0.72 : 0.58;
    host.spawnTemplet(tmpl, {
      pos: fwdPos(ctx, isRangedX ? 0.95 : 0.8, isRangedX ? 1.05 : 0.95),
      rotY: isRangedX ? ctx.yaw + this.projectileYawOffset : ctx.yaw,
      rotZ: isRangedX ? 0 : ctx.pose.hit_count % 2 === 0 ? 0.2 : -0.2,
      scaleMult: [sc, sc, sc],
      vel: isRangedX
        ? [ctx.tx * this.projectileSpeed, 0, ctx.tz * this.projectileSpeed]
        : undefined,
      timeScale: isRangedX ? 1.15 : isHeavy ? 1.3 : 1.7,
      lifetimeOverride: isRangedX ? 0.78 : 0.38,
    });
  }
}

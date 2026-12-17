/**
 * Shared Pure Helpers & Reusable Hero Awakening / Basic Combo Handlers (`heroFxCommon.ts`).
 *
 * Every FX key referenced here is guaranteed to exist in `fx_manifest.json` or
 * `hero_fx_manifest.json` (zero missing keys, zero primitive placeholders).
 */
import * as THREE from "three";
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";

export function fwdPos(ctx: SkillFrameContext, forward: number, height: number): THREE.Vector3 {
  return new THREE.Vector3(ctx.wx + ctx.tx * forward, ctx.wy + height, ctx.wz + ctx.tz * forward);
}

export class HeroAwakeningHandler implements SkillEffectHandler {
  readonly id: string;
  readonly clipNames = ["BoostPower"] as const;
  private readonly primaryFxKey: string;
  private readonly accentTint: number;

  constructor(heroId: string, primaryFxKey: string, accentTint: number) {
    this.id = `${heroId}_awakening`;
    this.primaryFxKey = primaryFxKey;
    this.accentTint = accentTint;
  }

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.spawnRaw("shockwave", {
      pos: fwdPos(ctx, 0, 0.1),
      rotY: ctx.yaw,
      startScale: [0.6, 0.6, 0.6],
      endScale: [1.8, 1.15, 1.8],
      tint: this.accentTint,
      opacity: 0.92,
      timeScale: 1.6,
      lifetime: 0.9,
    });
    host.spawnRaw(this.primaryFxKey, {
      pos: fwdPos(ctx, 0, 0.35),
      rotY: ctx.yaw,
      startScale: [0.75, 0.75, 0.75],
      endScale: [1.35, 1.35, 1.35],
      spinY: 2.8,
      tint: this.accentTint,
      opacity: 0.88,
      lifetime: 1.05,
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

  private readonly lightKey: string;
  private readonly heavyKey: string;
  private readonly tint: number;
  private readonly projectileOnX: boolean;

  constructor(
    heroId: string,
    lightKey: string,
    heavyKey: string,
    tint: number,
    projectileOnX = false
  ) {
    this.id = `${heroId}_basic_combo`;
    this.lightKey = lightKey;
    this.heavyKey = heavyKey;
    this.tint = tint;
    this.projectileOnX = projectileOnX;
  }

  onHitTriggered(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const isHeavy = ctx.pose.anim_clip.includes("X") || ctx.pose.anim_clip.includes("4");
    const fxKey = isHeavy ? this.heavyKey : this.lightKey;
    host.spawnRaw(fxKey, {
      pos: fwdPos(ctx, isHeavy ? 1.0 : 0.85, 0.95),
      rotY: ctx.yaw,
      rotZ: ctx.pose.hit_count % 2 === 0 ? 0.24 : -0.24,
      startScale: isHeavy ? [0.75, 0.75, 0.75] : [0.55, 0.55, 0.55],
      endScale: isHeavy ? [1.15, 1.15, 1.15] : [0.85, 0.85, 0.85],
      vel:
        this.projectileOnX && isHeavy
          ? [ctx.tx * 7.5, 0, ctx.tz * 7.5]
          : [ctx.tx * 1.4, 0, ctx.tz * 1.4],
      tint: this.tint,
      opacity: 0.9,
      timeScale: isHeavy ? 1.4 : 1.9,
      lifetime: this.projectileOnX && isHeavy ? 0.55 : 0.38,
    });
  }
}

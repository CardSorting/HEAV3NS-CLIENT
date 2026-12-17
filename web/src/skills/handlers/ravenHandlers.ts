/**
 * Raven (Taker / Reckless Fist / Blade Master) 8-Skill Real KOG 3D FX Handlers (`ravenHandlers.ts`).
 * Uses verified extracted KOG `.X` FX GLBs from `hero_fx_manifest.json` & `fx_manifest.json`.
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class RavenMaximumCannonHandler implements SkillEffectHandler {
  readonly id = "raven_maximum_cannon";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.35, (c) => {
      host.spawnRaw("raven_max_cannon", {
        pos: fwdPos(c, 1.2, 0.95),
        rotY: c.yaw,
        startScale: [0.9, 0.9, 0.9],
        endScale: [1.85, 1.85, 1.85],
        tint: 0xff7b29,
        opacity: 0.96,
        lifetime: 1.15,
      });
      host.spawnRaw("raven_fire_impact", {
        pos: fwdPos(c, 1.2, 0.95),
        rotY: c.yaw,
        startScale: [0.75, 0.75, 0.75],
        endScale: [1.7, 1.7, 1.7],
        tint: 0xf97316,
        opacity: 0.9,
        lifetime: 0.95,
      });
    });
  }
}

export class RavenEarthBreakHandler implements SkillEffectHandler {
  readonly id = "raven_earth_break";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.32, (c) => {
      const impact = fwdPos(c, 1.45, 0.05);
      host.spawnRaw("raven_earth_breaker", {
        pos: impact,
        rotY: c.yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [1.75, 1.65, 1.75],
        tint: 0xff8c42,
        opacity: 0.95,
        lifetime: 1.0,
      });
      host.spawnRaw("raven_earth_stone", {
        pos: impact,
        rotY: c.yaw,
        scale: [1.25, 1.35, 1.25],
        tint: 0xfdba74,
        opacity: 0.95,
        lifetime: 1.15,
      });
    });
  }
}

export class RavenCannonBladeHandler implements SkillEffectHandler {
  readonly id = "raven_cannon_blade";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.38, (c) => {
      host.spawnRaw("raven_max_cannon", {
        pos: fwdPos(c, 1.3, 0.9),
        rotY: c.yaw,
        startScale: [1.0, 1.0, 1.0],
        endScale: [1.65, 1.65, 1.65],
        vel: [c.tx * 7.5, 0, c.tz * 7.5],
        tint: 0xff6b24,
        opacity: 0.96,
        lifetime: 1.15,
      });
      host.spawnRaw("flame_geyser", {
        pos: fwdPos(c, 1.5, 0.06),
        rotY: c.yaw,
        startScale: [0.85, 0.95, 0.85],
        endScale: [1.55, 1.75, 1.55],
        vel: [c.tx * 5.2, 0, c.tz * 5.2],
        tint: 0xf97316,
        opacity: 0.92,
        lifetime: 1.1,
      });
    });
  }
}

export class RavenSevenBurstHandler implements SkillEffectHandler {
  readonly id = "raven_seven_burst";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    const bursts: Array<[number, number, string]> = [
      [0.45, 1.2, "raven_fire_impact"],
      [1.05, 1.9, "raven_earth_stone"],
      [1.7, 2.5, "raven_max_cannon"],
      [2.45, 1.6, "raven_charged_bolt"],
      [3.2, 2.2, "flame_geyser"],
    ];
    for (const [t, dist, key] of bursts) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw(key, {
          pos: fwdPos(c, dist, key === "raven_earth_stone" || key === "flame_geyser" ? 0.06 : 0.85),
          rotY: c.yaw,
          startScale: [1.0, 1.0, 1.0],
          endScale: [1.8, 1.85, 1.8],
          tint: 0xff6a24,
          opacity: 0.96,
          lifetime: 1.2,
        });
      });
    }
  }
}

export class RavenBreakingFistHandler implements SkillEffectHandler {
  readonly id = "raven_breaking_fist";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.25, (c) => {
      host.spawnRaw("raven_fire_impact", {
        pos: fwdPos(c, 1.15, 0.9),
        rotY: c.yaw,
        startScale: [0.8, 0.8, 0.8],
        endScale: [1.55, 1.55, 1.55],
        vel: [c.tx * 4.5, 0, c.tz * 4.5],
        tint: 0xff7b29,
        opacity: 0.94,
        lifetime: 0.72,
      });
    });
  }
}

export class RavenPowerAssaultHandler implements SkillEffectHandler {
  readonly id = "raven_power_assault";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const t of [0.28, 0.75, 1.25]) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw("raven_charged_bolt", {
          pos: fwdPos(c, 1.2, 0.85),
          rotY: c.yaw,
          startScale: [0.8, 0.8, 0.8],
          endScale: [1.45, 1.45, 1.45],
          vel: [c.tx * 5.0, 0, c.tz * 5.0],
          tint: 0xf97316,
          opacity: 0.94,
          lifetime: 0.75,
        });
      });
    }
  }
}

export class RavenMagnumBlasterHandler implements SkillEffectHandler {
  readonly id = "raven_magnum_blaster";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.55, (c) => {
      host.spawnRaw("raven_magnum_blaster", {
        pos: fwdPos(c, 1.55, 0.95),
        rotY: c.yaw,
        startScale: [1.0, 1.0, 1.0],
        endScale: [2.25, 2.25, 2.25],
        tint: 0xff621a,
        opacity: 0.98,
        loop: true,
        lifetime: 2.1,
      });
    });
    host.scheduleAt(seq, 1.45, (c) => {
      host.spawnRaw("flame_geyser", {
        pos: fwdPos(c, 2.2, 0.06),
        rotY: c.yaw,
        startScale: [1.2, 1.2, 1.2],
        endScale: [2.2, 2.5, 2.2],
        tint: 0xff5511,
        opacity: 0.96,
        lifetime: 1.8,
      });
      host.spawnRaw("raven_earth_stone", {
        pos: fwdPos(c, 2.0, 0.04),
        rotY: c.yaw,
        scale: [1.45, 1.55, 1.45],
        tint: 0xffa044,
        opacity: 0.94,
        lifetime: 1.6,
      });
    });
  }
}

export class RavenGroundImpactHandler implements SkillEffectHandler {
  readonly id = "raven_ground_impact";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.38, (c) => {
      host.spawnRaw("raven_earth_breaker", {
        pos: fwdPos(c, 1.35, 0.06),
        rotY: c.yaw,
        startScale: [0.9, 0.9, 0.9],
        endScale: [1.8, 1.5, 1.8],
        tint: 0xff7b29,
        opacity: 0.95,
        lifetime: 1.05,
      });
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 1.35, 0.14),
        rotY: c.yaw,
        startScale: [0.7, 0.7, 0.7],
        endScale: [2.2, 1.1, 2.2],
        tint: 0xf97316,
        opacity: 0.9,
        lifetime: 0.85,
      });
    });
  }
}

export function createRavenHandlers(): SkillEffectHandler[] {
  return [
    new RavenMaximumCannonHandler(),
    new RavenEarthBreakHandler(),
    new RavenCannonBladeHandler(),
    new RavenSevenBurstHandler(),
    new RavenBreakingFistHandler(),
    new RavenPowerAssaultHandler(),
    new RavenMagnumBlasterHandler(),
    new RavenGroundImpactHandler(),
    new HeroAwakeningHandler("raven", "raven_charged_bolt", 0xf97316),
    new HeroComboHandler("raven", "double_slash", "raven_fire_impact", 0xf97316, false),
  ];
}

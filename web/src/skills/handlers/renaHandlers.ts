/**
 * Rena (Archer / Grand Archer / Wind Sneaker) 8-Skill Real KOG 3D FX Handlers (`renaHandlers.ts`).
 * Uses verified extracted KOG `.X` FX GLBs from `hero_fx_manifest.json` & `fx_manifest.json`.
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class RenaAssaultKickHandler implements SkillEffectHandler {
  readonly id = "rena_assault_kick";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const [t, fwd, y] of [
      [0.2, 0.95, 0.95],
      [0.75, 1.35, 1.15],
      [1.35, 1.65, 0.85],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw("sword_wave", {
          pos: fwdPos(c, fwd, y),
          rotY: c.yaw,
          rotZ: t > 1.0 ? -0.35 : 0.35,
          startScale: [0.85, 0.85, 0.85],
          endScale: [1.55, 1.35, 1.55],
          tint: 0x4ade80,
          opacity: 0.95,
          lifetime: 0.55,
        });
        host.spawnRaw("shockwave", {
          pos: fwdPos(c, fwd, 0.2),
          rotY: c.yaw,
          startScale: [0.55, 0.55, 0.55],
          endScale: [1.45, 0.85, 1.45],
          tint: 0x86efac,
          opacity: 0.85,
          lifetime: 0.5,
        });
      });
    }
  }
}

export class RenaRailStingerHandler implements SkillEffectHandler {
  readonly id = "rena_rail_stinger";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.36, (c) => {
      host.spawnRaw("rena_pierce_arrow", {
        pos: fwdPos(c, 1.05, 1.15),
        rotY: c.yaw,
        scale: [1.45, 1.45, 1.45],
        vel: [c.tx * 15.0, 0, c.tz * 15.0],
        tint: 0x86efac,
        opacity: 0.98,
        lifetime: 0.78,
      });
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 0.85, 1.15),
        rotY: c.yaw,
        rotZ: Math.PI / 2,
        startScale: [0.45, 0.45, 0.45],
        endScale: [1.25, 1.25, 1.25],
        tint: 0x4ade80,
        opacity: 0.9,
        lifetime: 0.45,
      });
    });
  }
}

export class RenaMultipleStingerHandler implements SkillEffectHandler {
  readonly id = "rena_multiple_stinger";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const [t, yOff, vy] of [
      [0.45, 1.25, 1.2],
      [0.52, 1.15, 0.0],
      [0.6, 1.05, -0.9],
      [1.15, 1.2, 0.0],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw("rena_pierce_arrow", {
          pos: fwdPos(c, 1.1, yOff),
          rotY: c.yaw,
          scale: [1.35, 1.35, 1.35],
          vel: [c.tx * 14.0, vy, c.tz * 14.0],
          tint: 0x4ade80,
          opacity: 0.96,
          lifetime: 0.82,
        });
      });
    }
  }
}

export class RenaAeroTornadoHandler implements SkillEffectHandler {
  readonly id = "rena_aero_tornado";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnRaw("shockwave", {
      pos: fwdPos(ctx, 0.4, 0.1),
      rotY: ctx.yaw,
      startScale: [0.7, 0.7, 0.7],
      endScale: [2.0, 1.0, 2.0],
      tint: 0x4ade80,
      opacity: 0.88,
      lifetime: 1.0,
    });
    host.scheduleAt(seq, 0.65, (c) => {
      host.spawnRaw("rena_aero_tornado", {
        pos: fwdPos(c, 1.8, 0.06),
        rotY: c.yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [1.65, 1.8, 1.65],
        vel: [c.tx * 2.6, 0, c.tz * 2.6],
        spinY: 5.5,
        tint: 0x86efac,
        opacity: 0.95,
        loop: true,
        lifetime: 2.35,
      });
      host.spawnRaw("rena_perfect_storm_2", {
        pos: fwdPos(c, 1.8, 0.25),
        rotY: c.yaw,
        startScale: [0.85, 0.85, 0.85],
        endScale: [1.6, 1.5, 1.6],
        vel: [c.tx * 2.6, 0, c.tz * 2.6],
        spinY: -4.2,
        tint: 0x34d399,
        opacity: 0.85,
        loop: true,
        lifetime: 2.2,
      });
    });
  }
}

export class RenaBackflipShotHandler implements SkillEffectHandler {
  readonly id = "rena_backflip_shot";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const [t, y] of [
      [0.24, 1.2],
      [0.44, 1.0],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw("rena_arrow", {
          pos: fwdPos(c, 0.9, y),
          rotY: c.yaw,
          scale: [1.35, 1.35, 1.35],
          vel: [c.tx * 13.0, -1.2, c.tz * 13.0],
          tint: 0x86efac,
          opacity: 0.95,
          lifetime: 0.65,
        });
      });
    }
  }
}

export class RenaPerfectStormHandler implements SkillEffectHandler {
  readonly id = "rena_perfect_storm";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.35, (c) => {
      host.spawnRaw("rena_perfect_storm_1", {
        pos: fwdPos(c, 1.4, 0.1),
        rotY: c.yaw,
        startScale: [0.85, 0.85, 0.85],
        endScale: [1.75, 1.65, 1.75],
        spinY: 4.5,
        tint: 0x4ade80,
        opacity: 0.95,
        loop: true,
        lifetime: 1.65,
      });
      host.spawnRaw("rena_perfect_storm_2", {
        pos: fwdPos(c, 1.4, 0.18),
        rotY: c.yaw,
        startScale: [0.8, 0.8, 0.8],
        endScale: [1.9, 1.7, 1.9],
        spinY: -3.8,
        tint: 0xa7f3d0,
        opacity: 0.88,
        loop: true,
        lifetime: 1.65,
      });
    });
  }
}

export class RenaPhoenixStrikeHandler implements SkillEffectHandler {
  readonly id = "rena_phoenix_strike";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnRaw("flame_geyser", {
      pos: fwdPos(ctx, 0.4, 0.08),
      rotY: ctx.yaw,
      startScale: [0.7, 0.8, 0.7],
      endScale: [1.4, 1.5, 1.4],
      tint: 0xff8c33,
      opacity: 0.88,
      lifetime: 0.95,
    });
    host.scheduleAt(seq, 0.65, (c) => {
      host.spawnRaw("rena_phoenix", {
        pos: fwdPos(c, 1.35, 1.35),
        rotY: c.yaw,
        startScale: [1.15, 1.15, 1.15],
        endScale: [1.75, 1.75, 1.75],
        vel: [c.tx * 9.5, 0.25, c.tz * 9.5],
        tint: 0xff9238,
        opacity: 0.98,
        loop: true,
        lifetime: 1.75,
      });
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 1.1, 1.15),
        rotY: c.yaw,
        rotZ: Math.PI / 2,
        startScale: [0.65, 0.65, 0.65],
        endScale: [2.1, 2.1, 2.1],
        tint: 0xfbbf24,
        opacity: 0.9,
        lifetime: 0.75,
      });
    });
  }
}

export class RenaRisingFalconHandler implements SkillEffectHandler {
  readonly id = "rena_rising_falcon";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.spawnRaw("rena_perfect_storm_2", {
      pos: fwdPos(ctx, 0.9, 0.25),
      rotY: ctx.yaw,
      startScale: [0.65, 0.65, 0.65],
      endScale: [1.45, 1.3, 1.45],
      spinY: 5.0,
      tint: 0x4ade80,
      opacity: 0.92,
      lifetime: 0.95,
    });
    host.spawnRaw("sword_wave", {
      pos: fwdPos(ctx, 1.25, 0.95),
      rotY: ctx.yaw,
      startScale: [0.85, 0.85, 0.85],
      endScale: [1.5, 1.4, 1.5],
      vel: [ctx.tx * 3.2, 0, ctx.tz * 3.2],
      tint: 0x86efac,
      opacity: 0.92,
      lifetime: 0.75,
    });
  }
}

export function createRenaHandlers(): SkillEffectHandler[] {
  return [
    new RenaAssaultKickHandler(),
    new RenaRailStingerHandler(),
    new RenaMultipleStingerHandler(),
    new RenaAeroTornadoHandler(),
    new RenaBackflipShotHandler(),
    new RenaPerfectStormHandler(),
    new RenaPhoenixStrikeHandler(),
    new RenaRisingFalconHandler(),
    new HeroAwakeningHandler("rena", "rena_perfect_storm_2", 0x4ade80),
    new HeroComboHandler("rena", "sword_wave", "rena_arrow", 0x4ade80, true),
  ];
}

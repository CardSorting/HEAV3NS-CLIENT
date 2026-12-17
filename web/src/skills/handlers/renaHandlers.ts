/**
 * Rena (Base Archer — UC_LIRE_ELVEN_RANGER) 8-Skill Authentic KOG XMeshPlayer Handlers (`renaHandlers.ts`).
 * Uses exact compiled KOG `GameMajorXMeshPlayer.txt` templets (`Arrow`, `GuidedArrow`, `PhoenixArrow`,
 * `PerfectStorm01`, `PerfectStorm03`, `AeroTornado01`) with corrected forward arrow orientation
 * (`Lire_Arrow.X` faces `-X` locally -> `rotY = yaw + Math.PI`) and crisp readable projectile speeds!
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class RenaAssaultKickHandler implements SkillEffectHandler {
  readonly id = "rena_assault_kick";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const [t, fwd, y] of [
      [0.18, 0.85, 0.9],
      [0.9, 1.35, 1.1],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet("PerfectStorm03", {
          pos: fwdPos(c, fwd, 0.12),
          rotY: c.yaw,
          scaleMult: [0.65, 0.65, 0.65],
          lifetimeOverride: 0.65,
        });
        host.spawnRaw("shockwave", {
          pos: fwdPos(c, fwd, y),
          rotY: c.yaw,
          rotZ: Math.PI / 2,
          startScale: [0.45, 0.45, 0.45],
          endScale: [1.15, 1.15, 1.15],
          tint: 0x86efac,
          opacity: 0.82,
          lifetime: 0.42,
        });
      });
    }
  }
}

export class RenaRailStingerHandler implements SkillEffectHandler {
  readonly id = "rena_rail_stinger";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.34, (c) => {
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 0.85, 1.12),
        rotY: c.yaw,
        rotZ: Math.PI / 2,
        startScale: [0.45, 0.45, 0.45],
        endScale: [1.35, 1.35, 1.35],
        tint: 0x4ade80,
        opacity: 0.88,
        lifetime: 0.45,
      });
      host.spawnTemplet("GuidedArrow", {
        pos: fwdPos(c, 1.0, 1.12),
        rotY: c.yaw,
        scaleMult: [1.25, 1.25, 1.25],
        vel: [c.tx * 10.5, 0, c.tz * 10.5],
        lifetimeOverride: 1.0,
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
      [0.45, 1.22, 1.0],
      [0.52, 1.12, 0.0],
      [0.6, 1.02, -0.75],
      [1.15, 1.15, 0.0],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet("GuidedArrow", {
          pos: fwdPos(c, 1.05, yOff),
          rotY: c.yaw,
          scaleMult: [1.1, 1.1, 1.1],
          vel: [c.tx * 10.5, vy, c.tz * 10.5],
          lifetimeOverride: 0.95,
        });
      });
    }
  }
}

export class RenaAeroTornadoHandler implements SkillEffectHandler {
  readonly id = "rena_aero_tornado";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.65, (c) => {
      host.spawnTemplet("AeroTornado01", {
        pos: fwdPos(c, 1.65, 0.06),
        rotY: c.yaw,
        vel: [c.tx * 2.4, 0, c.tz * 2.4],
        spinY: 3.5,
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
      [0.24, 1.22],
      [0.44, 1.04],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet("Arrow", {
          pos: fwdPos(c, 0.95, y),
          rotY: c.yaw,
          scaleMult: [1.25, 1.25, 1.25],
          vel: [c.tx * 10.5, -0.9, c.tz * 10.5],
          lifetimeOverride: 0.85,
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
      host.spawnTemplet("PerfectStorm01", {
        pos: fwdPos(c, 1.35, 0.08),
        rotY: c.yaw,
      });
      host.spawnTemplet("PerfectStorm03", {
        pos: fwdPos(c, 1.35, 0.14),
        rotY: c.yaw,
      });
    });
  }
}

export class RenaPhoenixStrikeHandler implements SkillEffectHandler {
  readonly id = "rena_phoenix_strike";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.65, (c) => {
      host.spawnTemplet("PhoenixArrow", {
        pos: fwdPos(c, 1.25, 1.25),
        rotY: c.yaw,
        vel: [c.tx * 9.5, 0.15, c.tz * 9.5],
        lifetimeOverride: 1.7,
      });
    });
  }
}

export class RenaRisingFalconHandler implements SkillEffectHandler {
  readonly id = "rena_rising_falcon";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.3, (c) => {
      host.spawnTemplet("PerfectStorm03", {
        pos: fwdPos(c, 0.95, 0.16),
        rotY: c.yaw,
        scaleMult: [0.8, 0.8, 0.8],
        lifetimeOverride: 0.85,
      });
    });
    host.scheduleAt(seq, 0.85, (c) => {
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 1.15, 0.14),
        rotY: c.yaw,
        startScale: [0.55, 0.55, 0.55],
        endScale: [1.55, 0.85, 1.55],
        tint: 0x4ade80,
        opacity: 0.85,
        lifetime: 0.55,
      });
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
    new HeroAwakeningHandler("rena", "PerfectStorm03", 0x4ade80),
    new HeroComboHandler("rena", "Elsword_Sword_Wave_Slash_M02", "Arrow", true, 0, 1.2, 10.5),
  ];
}

/**
 * Raven (Taker / Reckless Fist / Blade Master) 8-Skill Authentic KOG XMeshPlayer Handlers (`ravenHandlers.ts`).
 * Uses exact compiled KOG `GameMajorXMeshPlayer.txt` templets (`Raven_MaximumCanon_Mesh01`,
 * `Raven_EarthBreaker01_Mesh`/`Stone`, `Raven_MagnumBlaster01_Mesh`, `Raven_DashJumpAttackX01`,
 * `Raven_Overtaker_Sp1a_ChargedBolt`).
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class RavenMaximumCannonHandler implements SkillEffectHandler {
  readonly id = "raven_maximum_cannon";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.35, (c) => {
      host.spawnTemplet("Raven_MaximumCanon_Mesh01", {
        pos: fwdPos(c, 1.15, 0.9),
        rotY: c.yaw,
      });
    });
  }
}

export class RavenEarthBreakHandler implements SkillEffectHandler {
  readonly id = "raven_earth_break";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.32, (c) => {
      const impact = fwdPos(c, 1.35, 0.04);
      host.spawnTemplet("Raven_EarthBreaker01_Stone", {
        pos: impact,
        rotY: c.yaw,
      });
      host.spawnTemplet("Raven_EarthBreaker01_Mesh", {
        pos: impact,
        rotY: c.yaw,
      });
    });
  }
}

export class RavenCannonBladeHandler implements SkillEffectHandler {
  readonly id = "raven_cannon_blade";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.38, (c) => {
      host.spawnTemplet("Raven_MaximumCanon_Mesh01", {
        pos: fwdPos(c, 1.25, 0.85),
        rotY: c.yaw,
        vel: [c.tx * 7.0, 0, c.tz * 7.0],
        lifetimeOverride: 1.15,
      });
      host.spawnTemplet("FlameGeyser", {
        pos: fwdPos(c, 1.45, 0.05),
        rotY: c.yaw,
        scaleMult: [0.75, 0.85, 0.75],
        vel: [c.tx * 4.5, 0, c.tz * 4.5],
        lifetimeOverride: 1.05,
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
      [0.45, 1.2, "Raven_DashJumpAttackX01"],
      [1.05, 1.85, "Raven_EarthBreaker01_Stone"],
      [1.75, 2.35, "Raven_MaximumCanon_Mesh01"],
      [2.5, 1.6, "Raven_Overtaker_Sp1a_ChargedBolt"],
      [3.35, 2.15, "FlameGeyser"],
    ];
    for (const [t, dist, tmpl] of bursts) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet(tmpl, {
          pos: fwdPos(
            c,
            dist,
            tmpl === "Raven_EarthBreaker01_Stone" || tmpl === "FlameGeyser" ? 0.05 : 0.8
          ),
          rotY: c.yaw,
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
      host.spawnTemplet("Raven_DashJumpAttackX01", {
        pos: fwdPos(c, 1.1, 0.85),
        rotY: c.yaw,
        vel: [c.tx * 4.0, 0, c.tz * 4.0],
      });
    });
  }
}

export class RavenPowerAssaultHandler implements SkillEffectHandler {
  readonly id = "raven_power_assault";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const t of [0.28, 0.8, 1.3]) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet("Raven_Overtaker_Sp1a_ChargedBolt", {
          pos: fwdPos(c, 1.15, 0.8),
          rotY: c.yaw,
          scaleMult: [0.85, 0.85, 0.85],
          vel: [c.tx * 4.2, 0, c.tz * 4.2],
          lifetimeOverride: 0.72,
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
      host.spawnTemplet("Raven_MagnumBlaster01_Mesh", {
        pos: fwdPos(c, 1.5, 0.9),
        rotY: c.yaw,
      });
    });
    host.scheduleAt(seq, 1.45, (c) => {
      host.spawnTemplet("Raven_EarthBreaker01_Stone", {
        pos: fwdPos(c, 1.85, 0.04),
        rotY: c.yaw,
      });
      host.spawnTemplet("FlameGeyser", {
        pos: fwdPos(c, 1.95, 0.05),
        rotY: c.yaw,
      });
    });
  }
}

export class RavenGroundImpactHandler implements SkillEffectHandler {
  readonly id = "raven_ground_impact";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.38, (c) => {
      const impact = fwdPos(c, 1.3, 0.05);
      host.spawnTemplet("Raven_EarthBreaker01_Stone", {
        pos: impact,
        rotY: c.yaw,
      });
      host.spawnTemplet("Raven_EarthBreaker01_Mesh", {
        pos: impact,
        rotY: c.yaw,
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
    new HeroAwakeningHandler("raven", "Raven_Overtaker_Sp1a_ChargedBolt", 0xf97316),
    new HeroComboHandler("raven", "Elsword_SI_SA_Double_Slash_Mesh01", "Raven_DashJumpAttackX01", false),
  ];
}

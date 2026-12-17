/**
 * Ara (Little Xia / Sakra Devanam / Yama Raja) 8-Skill Authentic KOG XMeshPlayer Handlers (`araHandlers.ts`).
 * Uses exact compiled KOG `GameMajorXMeshPlayer.txt` templets (`SI_SA_ALH_DESCENT_DRAGON_Stone_A`/`B`,
 * `ARA_SA_PullingPierce_M02`, `SA_ARA_SHADOW_RISING_M01`/`M03`/`M04`, `SA_ARA_SHADOW_KNOT_M01`,
 * `Ara_TempestDance_Blade`/`GroundImpact`, `Ara_ShadowKnot_Sphere`) with KOG's authentic
 * `NormalBlending` + `ZWriteEnable=TRUE` + native colors (ZERO blinding yellow additive washout!)
 * and timestamps synced to Ara's full concatenated multi-stage clips!
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class AraForceSpearHandler implements SkillEffectHandler {
  readonly id = "ara_force_spear";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.2, (c) => {
      host.spawnTemplet("ARA_SA_PullingPierce_M02", {
        pos: fwdPos(c, 1.25, 0.9),
        rotY: c.yaw,
        vel: [c.tx * 4.5, 0, c.tz * 4.5],
      });
    });
  }
}

export class AraQuickThrustHandler implements SkillEffectHandler {
  readonly id = "ara_quick_thrust";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const [t, fwd] of [
      [0.24, 1.2],
      [0.68, 1.6],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet("Ara_TempestDance_Blade", {
          pos: fwdPos(c, fwd, 0.92),
          rotY: c.yaw,
          vel: [c.tx * 3.5, 0, c.tz * 3.5],
        });
      });
    }
  }
}

export class AraWindWedgeHandler implements SkillEffectHandler {
  readonly id = "ara_wind_wedge";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Full 2.13s clip: Start (0..1.23s) -> End impact (~1.35s)
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.45, (c) => {
      host.spawnTemplet("Ara_TempestDance_Blade", {
        pos: fwdPos(c, 1.25, 0.95),
        rotY: c.yaw,
      });
    });
    host.scheduleAt(seq, 1.35, (c) => {
      host.spawnTemplet("Ara_TempestDance_GroundImpact", {
        pos: fwdPos(c, 1.5, 0.08),
        rotY: c.yaw,
      });
    });
  }
}

export class AraFallingDragonHandler implements SkillEffectHandler {
  readonly id = "ara_falling_dragon";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Exact KOG `SI_SA_ALH_DESCENT_DRAGON_Stone_A`/`B`: NormalBlending, ZWriteEnable=TRUE, native stone colors!
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.72, (c) => {
      const impact = fwdPos(c, 1.7, 0.04);
      host.spawnTemplet("SI_SA_ALH_DESCENT_DRAGON_Stone_A", {
        pos: impact,
        rotY: c.yaw,
        scaleMult: [0.85, 0.85, 0.85],
      });
      host.spawnTemplet("SI_SA_ALH_DESCENT_DRAGON_Stone_B", {
        pos: impact,
        rotY: c.yaw,
        scaleMult: [0.85, 0.85, 0.85],
      });
    });
  }
}

export class AraEnergyAbsorptionHandler implements SkillEffectHandler {
  readonly id = "ara_energy_absorption";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Authentic `SI_A_ARA_GAIN_FORCE` (1.133s) spirit siphon!
    host.scheduleAt(ctx.pose.action_seq, 0.28, (c) => {
      host.spawnTemplet("Ara_ShadowKnot_Sphere", {
        pos: fwdPos(c, 1.35, 0.95),
        rotY: c.yaw,
        scaleMult: [0.85, 0.85, 0.85],
        vel: [-c.tx * 2.0, 0, -c.tz * 2.0],
        lifetimeOverride: 0.72,
      });
    });
  }
}

export class AraTempestDanceHandler implements SkillEffectHandler {
  readonly id = "ara_tempest_dance";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Full 3.10s clip: Start (0..1.77s) -> End finisher (1.77..3.10s)
    const seq = ctx.pose.action_seq;
    for (const [t, fwd, rz] of [
      [0.45, 1.15, 0.22],
      [1.1, 1.45, -0.22],
      [1.95, 1.75, 0.1],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet("Ara_TempestDance_Blade", {
          pos: fwdPos(c, fwd, 0.95),
          rotY: c.yaw,
          rotZ: rz,
        });
      });
    }
    host.scheduleAt(seq, 2.05, (c) => {
      host.spawnTemplet("Ara_TempestDance_GroundImpact", {
        pos: fwdPos(c, 1.7, 0.08),
        rotY: c.yaw,
      });
    });
  }
}

export class AraShadoweaveHandler implements SkillEffectHandler {
  readonly id = "ara_shadoweave";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Full 3.57s clip: Start (0..1.50s) -> End snare detonation (1.50..3.57s)
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.55, (c) => {
      host.spawnTemplet("SA_ARA_SHADOW_KNOT_M01", {
        pos: fwdPos(c, 1.4, 0.9),
        rotY: c.yaw,
      });
    });
    host.scheduleAt(seq, 1.65, (c) => {
      host.spawnTemplet("Ara_ShadowKnot_Sphere", {
        pos: fwdPos(c, 1.5, 0.95),
        rotY: c.yaw,
      });
    });
  }
}

export class AraShadowPressHandler implements SkillEffectHandler {
  readonly id = "ara_shadow_press";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Full 2.30s clip: Jump (0..0.70s) -> Landing (0.70..1.17s) -> End eruption (1.17..2.30s)
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.75, (c) => {
      host.spawnTemplet("SA_ARA_SHADOW_RISING_M01", {
        pos: fwdPos(c, 1.3, 0.04),
        rotY: c.yaw,
      });
    });
    host.scheduleAt(seq, 1.2, (c) => {
      host.spawnTemplet("SA_ARA_SHADOW_RISING_M04", {
        pos: fwdPos(c, 1.35, 0.05),
        rotY: c.yaw,
      });
      host.spawnTemplet("SA_ARA_SHADOW_RISING_M03", {
        pos: fwdPos(c, 1.35, 0.16),
        rotY: c.yaw,
      });
    });
  }
}

export function createAraHandlers(): SkillEffectHandler[] {
  return [
    new AraForceSpearHandler(),
    new AraQuickThrustHandler(),
    new AraWindWedgeHandler(),
    new AraFallingDragonHandler(),
    new AraEnergyAbsorptionHandler(),
    new AraTempestDanceHandler(),
    new AraShadoweaveHandler(),
    new AraShadowPressHandler(),
    new HeroAwakeningHandler("ara", "SA_ARA_SHADOW_RISING_M03", 0xfb923c),
    new HeroComboHandler("ara", "Ara_TempestDance_Blade", "ARA_SA_PullingPierce_M02", false),
  ];
}

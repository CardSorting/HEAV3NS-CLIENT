/**
 * Ara (Little Xia / Sakra Devanam / Yama Raja) 8-Skill Real KOG 3D FX Handlers (`araHandlers.ts`).
 * Uses verified extracted KOG `.X` FX GLBs from `hero_fx_manifest.json` & `fx_manifest.json`.
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class AraForceSpearHandler implements SkillEffectHandler {
  readonly id = "ara_force_spear";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.2, (c) => {
      host.spawnRaw("ara_pulling_pierce", {
        pos: fwdPos(c, 1.3, 0.95),
        rotY: c.yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [1.85, 1.45, 1.85],
        vel: [c.tx * 5.0, 0, c.tz * 5.0],
        tint: 0xfb923c,
        opacity: 0.96,
        lifetime: 0.72,
      });
      host.spawnRaw("ara_tempest_blade", {
        pos: fwdPos(c, 1.4, 0.95),
        rotY: c.yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [1.7, 1.5, 1.7],
        tint: 0xfde047,
        opacity: 0.94,
        lifetime: 0.68,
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
      [0.24, 1.25],
      [0.65, 1.65],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw("ara_tempest_blade", {
          pos: fwdPos(c, fwd, 0.95),
          rotY: c.yaw,
          startScale: [0.9, 0.9, 0.9],
          endScale: [1.65, 1.45, 1.65],
          vel: [c.tx * 4.2, 0, c.tz * 4.2],
          tint: 0xfb923c,
          opacity: 0.95,
          lifetime: 0.65,
        });
      });
    }
  }
}

export class AraWindWedgeHandler implements SkillEffectHandler {
  readonly id = "ara_wind_wedge";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.25, (c) => {
      host.spawnRaw("ara_tempest_impact", {
        pos: fwdPos(c, 1.35, 0.14),
        rotY: c.yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [2.1, 1.4, 2.1],
        spinY: 5.5,
        tint: 0xfb923c,
        opacity: 0.95,
        lifetime: 0.95,
      });
      host.spawnRaw("ara_tempest_blade", {
        pos: fwdPos(c, 1.45, 1.0),
        rotY: c.yaw,
        startScale: [1.0, 1.0, 1.0],
        endScale: [1.85, 1.65, 1.85],
        spinY: 4.5,
        tint: 0xfde047,
        opacity: 0.95,
        lifetime: 0.85,
      });
    });
  }
}

export class AraFallingDragonHandler implements SkillEffectHandler {
  readonly id = "ara_falling_dragon";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnRaw("ara_pulling_pierce", {
      pos: fwdPos(ctx, 0.4, 0.2),
      rotY: ctx.yaw,
      startScale: [0.85, 0.85, 0.85],
      endScale: [1.85, 1.2, 1.85],
      tint: 0xfb923c,
      opacity: 0.9,
      lifetime: 0.9,
    });
    host.scheduleAt(seq, 0.72, (c) => {
      const impact = fwdPos(c, 1.85, 0.05);
      host.spawnRaw("ara_falling_dragon_a", {
        pos: impact,
        rotY: c.yaw,
        startScale: [1.1, 1.1, 1.1],
        endScale: [1.85, 2.05, 1.85],
        tint: 0xfb923c,
        opacity: 0.98,
        lifetime: 1.75,
      });
      host.spawnRaw("ara_falling_dragon_b", {
        pos: impact,
        rotY: c.yaw,
        startScale: [1.0, 1.0, 1.0],
        endScale: [2.0, 1.85, 2.0],
        tint: 0xfde047,
        opacity: 0.96,
        lifetime: 1.75,
      });
      host.spawnRaw("ara_tempest_impact", {
        pos: fwdPos(c, 1.85, 0.14),
        rotY: c.yaw,
        startScale: [0.9, 0.9, 0.9],
        endScale: [2.6, 1.35, 2.6],
        tint: 0xff7722,
        opacity: 0.94,
        lifetime: 1.15,
      });
    });
  }
}

export class AraEnergyAbsorptionHandler implements SkillEffectHandler {
  readonly id = "ara_energy_absorption";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.2, (c) => {
      host.spawnRaw("ara_shadow_knot_sphere", {
        pos: fwdPos(c, 1.25, 0.95),
        rotY: c.yaw,
        startScale: [1.35, 1.35, 1.35],
        endScale: [0.55, 0.55, 0.55],
        vel: [-c.tx * 2.2, 0, -c.tz * 2.2],
        tint: 0xfb923c,
        opacity: 0.95,
        lifetime: 0.72,
      });
      host.spawnRaw("ara_pulling_pierce", {
        pos: fwdPos(c, 0.75, 0.85),
        rotY: c.yaw,
        startScale: [0.7, 0.7, 0.7],
        endScale: [1.55, 1.3, 1.55],
        tint: 0xfde047,
        opacity: 0.88,
        lifetime: 0.7,
      });
    });
  }
}

export class AraTempestDanceHandler implements SkillEffectHandler {
  readonly id = "ara_tempest_dance";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const [t, fwd, rz] of [
      [0.18, 1.15, 0.25],
      [0.52, 1.55, -0.25],
      [0.88, 1.85, 0.1],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw("ara_tempest_blade", {
          pos: fwdPos(c, fwd, 0.95),
          rotY: c.yaw,
          rotZ: rz,
          startScale: [1.0, 1.0, 1.0],
          endScale: [1.85, 1.65, 1.85],
          tint: 0xfb923c,
          opacity: 0.96,
          lifetime: 0.65,
        });
      });
    }
    host.scheduleAt(seq, 0.85, (c) => {
      host.spawnRaw("ara_tempest_impact", {
        pos: fwdPos(c, 1.7, 0.12),
        rotY: c.yaw,
        startScale: [0.9, 0.9, 0.9],
        endScale: [2.25, 1.35, 2.25],
        tint: 0xfde047,
        opacity: 0.92,
        lifetime: 0.85,
      });
    });
  }
}

export class AraShadoweaveHandler implements SkillEffectHandler {
  readonly id = "ara_shadoweave";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.35, (c) => {
      host.spawnRaw("ara_shadow_knot_blade", {
        pos: fwdPos(c, 1.45, 0.95),
        rotY: c.yaw,
        startScale: [1.05, 1.05, 1.05],
        endScale: [2.1, 1.8, 2.1],
        spinY: 4.5,
        tint: 0xc084fc,
        opacity: 0.96,
        lifetime: 1.55,
      });
      host.spawnRaw("ara_shadow_knot_sphere", {
        pos: fwdPos(c, 1.45, 0.95),
        rotY: c.yaw,
        startScale: [0.85, 0.85, 0.85],
        endScale: [2.15, 2.15, 2.15],
        spinY: -3.5,
        tint: 0xfb923c,
        opacity: 0.94,
        lifetime: 1.55,
      });
    });
  }
}

export class AraShadowPressHandler implements SkillEffectHandler {
  readonly id = "ara_shadow_press";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnRaw("ara_shadow_rising_floor", {
      pos: fwdPos(ctx, 1.35, 0.05),
      rotY: ctx.yaw,
      startScale: [0.9, 0.9, 0.9],
      endScale: [1.9, 1.15, 1.9],
      tint: 0xc084fc,
      opacity: 0.92,
      lifetime: 1.2,
    });
    host.scheduleAt(seq, 0.3, (c) => {
      host.spawnRaw("ara_shadow_rising_atk", {
        pos: fwdPos(c, 1.45, 0.06),
        rotY: c.yaw,
        startScale: [1.0, 1.0, 1.0],
        endScale: [1.85, 2.0, 1.85],
        tint: 0xfb923c,
        opacity: 0.96,
        lifetime: 1.05,
      });
      host.spawnRaw("ara_shadow_rising_aura", {
        pos: fwdPos(c, 1.45, 0.2),
        rotY: c.yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [1.95, 1.85, 1.95],
        tint: 0xfde047,
        opacity: 0.92,
        lifetime: 1.05,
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
    new HeroAwakeningHandler("ara", "ara_shadow_rising_aura", 0xfb923c),
    new HeroComboHandler("ara", "ara_tempest_blade", "ara_pulling_pierce", 0xfb923c, false),
  ];
}

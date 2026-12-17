/**
 * Elesis (Free Knight / Grand Master / Blazing Heart) 8-Skill Real KOG 3D FX Handlers (`elesisHandlers.ts`).
 * Uses verified extracted KOG `.X` FX GLBs from `hero_fx_manifest.json` & `fx_manifest.json`.
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class ElesisMegaSlashHandler implements SkillEffectHandler {
  readonly id = "elesis_mega_slash";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.spawnRaw("mega_slash_dust", {
      pos: fwdPos(ctx, 0, 0.06),
      rotY: ctx.yaw,
      scale: [1.05, 1.05, 1.05],
      tint: 0xf43f5e,
      opacity: 0.88,
      lifetime: 0.9,
    });
    host.scheduleAt(ctx.pose.action_seq, 0.55, (c) => {
      host.spawnRaw("mega_slash", {
        pos: fwdPos(c, 0.85, 0.14),
        rotY: c.yaw,
        startScale: [1.05, 1.05, 1.05],
        endScale: [1.55, 1.55, 1.55],
        tracePlayer: true,
        traceOffsetLocal: [0.85, 0.14, 0],
        tint: 0xff3b5c,
        opacity: 0.96,
        lifetime: 1.05,
      });
    });
  }
}

export class ElesisSonicAssaultHandler implements SkillEffectHandler {
  readonly id = "elesis_sonic_assault";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.38, (c) => {
      host.spawnRaw("elesis_sonic_blade_1", {
        pos: fwdPos(c, 1.15, 0.85),
        rotY: c.yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [1.65, 1.45, 1.65],
        vel: [c.tx * 5.2, 0, c.tz * 5.2],
        tint: 0xf43f5e,
        opacity: 0.96,
        lifetime: 0.82,
      });
      host.spawnRaw("elesis_sonic_blade_2", {
        pos: fwdPos(c, 1.25, 0.85),
        rotY: c.yaw,
        startScale: [0.9, 0.9, 0.9],
        endScale: [1.75, 1.55, 1.75],
        vel: [c.tx * 6.0, 0, c.tz * 6.0],
        tint: 0xff7788,
        opacity: 0.92,
        lifetime: 0.78,
      });
    });
  }
}

export class ElesisWildShockHandler implements SkillEffectHandler {
  readonly id = "elesis_wild_shock";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.42, (c) => {
      host.spawnRaw("elesis_spiral_blast_1", {
        pos: fwdPos(c, 1.35, 0.65),
        rotY: c.yaw,
        startScale: [1.0, 1.0, 1.0],
        endScale: [1.95, 1.75, 1.95],
        vel: [c.tx * 6.5, 0, c.tz * 6.5],
        tint: 0xff3b5c,
        opacity: 0.96,
        lifetime: 1.25,
      });
      host.spawnRaw("elesis_spiral_blast_2", {
        pos: fwdPos(c, 1.55, 0.65),
        rotY: c.yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [2.1, 1.85, 2.1],
        vel: [c.tx * 7.2, 0, c.tz * 7.2],
        tint: 0xff8844,
        opacity: 0.94,
        lifetime: 1.25,
      });
      host.spawnRaw("magnum_blade_fire", {
        pos: fwdPos(c, 1.45, 0.08),
        rotY: c.yaw,
        startScale: [0.9, 0.9, 0.9],
        endScale: [1.7, 1.65, 1.7],
        vel: [c.tx * 5.0, 0, c.tz * 5.0],
        tint: 0xf43f5e,
        opacity: 0.92,
        lifetime: 1.15,
      });
    });
  }
}

export class ElesisUnlimitedBladeHandler implements SkillEffectHandler {
  readonly id = "elesis_unlimited_blade";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const [t, fwd, rz] of [
      [0.3, 1.05, 0.28],
      [0.72, 1.3, -0.28],
      [1.15, 1.5, 0.22],
      [1.6, 1.65, -0.22],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw("double_slash", {
          pos: fwdPos(c, fwd, 0.9),
          rotY: c.yaw,
          rotZ: rz,
          startScale: [0.95, 0.95, 0.95],
          endScale: [1.65, 1.55, 1.65],
          tint: 0xff3b5c,
          opacity: 0.95,
          lifetime: 0.62,
        });
      });
    }
    host.scheduleAt(seq, 1.95, (c) => {
      host.spawnRaw("elesis_power_burster", {
        pos: fwdPos(c, 1.7, 0.06),
        rotY: c.yaw,
        startScale: [1.1, 1.1, 1.1],
        endScale: [2.1, 2.25, 2.1],
        tint: 0xff3b5c,
        opacity: 0.98,
        lifetime: 1.25,
      });
    });
  }
}

export class ElesisKickHandler implements SkillEffectHandler {
  readonly id = "elesis_kick";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.22, (c) => {
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 0.95, 0.8),
        rotY: c.yaw,
        rotZ: Math.PI / 2,
        startScale: [0.65, 0.65, 0.65],
        endScale: [1.45, 1.45, 1.45],
        tint: 0xf43f5e,
        opacity: 0.92,
        lifetime: 0.52,
      });
      host.spawnRaw("sword_wave", {
        pos: fwdPos(c, 1.05, 0.8),
        rotY: c.yaw,
        scale: [1.0, 1.0, 1.0],
        tint: 0xff8899,
        opacity: 0.9,
        lifetime: 0.5,
      });
    });
  }
}

export class ElesisPowerBursterHandler implements SkillEffectHandler {
  readonly id = "elesis_power_burster";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.42, (c) => {
      host.spawnRaw("elesis_power_burster", {
        pos: fwdPos(c, 1.45, 0.06),
        rotY: c.yaw,
        startScale: [1.05, 1.05, 1.05],
        endScale: [2.05, 2.15, 2.05],
        tint: 0xff3b5c,
        opacity: 0.98,
        lifetime: 1.25,
      });
      host.spawnRaw("elesis_spiral_blast_1", {
        pos: fwdPos(c, 1.45, 0.45),
        rotY: c.yaw,
        startScale: [0.9, 0.9, 0.9],
        endScale: [1.85, 1.65, 1.85],
        tint: 0xff8844,
        opacity: 0.92,
        lifetime: 1.05,
      });
    });
  }
}

export class ElesisMegaBursterHandler implements SkillEffectHandler {
  readonly id = "elesis_mega_burster";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnRaw("elesis_mega_burster_circle", {
      pos: fwdPos(ctx, 0.3, 0.08),
      rotY: ctx.yaw,
      startScale: [0.85, 0.85, 0.85],
      endScale: [2.25, 1.35, 2.25],
      spinY: 3.5,
      tint: 0xff3b5c,
      opacity: 0.94,
      lifetime: 1.8,
    });
    host.scheduleAt(seq, 0.62, (c) => {
      const impact = fwdPos(c, 1.45, 0.06);
      host.spawnRaw("elesis_mega_burster_earth", {
        pos: impact,
        rotY: c.yaw,
        startScale: [1.1, 1.1, 1.1],
        endScale: [2.2, 2.35, 2.2],
        tint: 0xff4455,
        opacity: 0.98,
        lifetime: 1.55,
      });
      host.spawnRaw("elesis_power_burster", {
        pos: impact,
        rotY: c.yaw,
        startScale: [1.15, 1.15, 1.15],
        endScale: [2.35, 2.5, 2.35],
        tint: 0xff8844,
        opacity: 0.96,
        lifetime: 1.55,
      });
    });
  }
}

export class ElesisRushingSwordHandler implements SkillEffectHandler {
  readonly id = "elesis_rushing_sword";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.16, (c) => {
      host.spawnRaw("elesis_sonic_blade_1", {
        pos: fwdPos(c, 1.2, 0.85),
        rotY: c.yaw,
        startScale: [0.9, 0.9, 0.9],
        endScale: [1.65, 1.45, 1.65],
        vel: [c.tx * 7.5, 0, c.tz * 7.5],
        tint: 0xf43f5e,
        opacity: 0.96,
        lifetime: 0.78,
      });
      host.spawnRaw("assault_slash", {
        pos: fwdPos(c, 1.35, 0.85),
        rotY: c.yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [1.65, 1.4, 1.65],
        vel: [c.tx * 6.5, 0, c.tz * 6.5],
        tint: 0xff7788,
        opacity: 0.92,
        lifetime: 0.72,
      });
    });
  }
}

export function createElesisHandlers(): SkillEffectHandler[] {
  return [
    new ElesisMegaSlashHandler(),
    new ElesisSonicAssaultHandler(),
    new ElesisWildShockHandler(),
    new ElesisUnlimitedBladeHandler(),
    new ElesisKickHandler(),
    new ElesisPowerBursterHandler(),
    new ElesisMegaBursterHandler(),
    new ElesisRushingSwordHandler(),
    new HeroAwakeningHandler("elesis", "elesis_mega_burster_circle", 0xf43f5e),
    new HeroComboHandler("elesis", "sword_wave", "double_slash", 0xf43f5e, false),
  ];
}

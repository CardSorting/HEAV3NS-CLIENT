/**
 * Aisha (Magician / Elemental Master) 8-Skill Real KOG 3D FX Handlers (`aishaHandlers.ts`).
 * Uses verified extracted KOG `.X` FX GLBs from `hero_fx_manifest.json` & `fx_manifest.json`.
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class AishaChainFireballHandler implements SkillEffectHandler {
  readonly id = "aisha_chain_fireball";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnRaw("rising_slash_square", {
      pos: fwdPos(ctx, 0.1, 0.06),
      rotY: ctx.yaw,
      startScale: [0.45, 0.45, 0.45],
      endScale: [1.05, 1.05, 1.05],
      tint: 0xd946ef,
      opacity: 0.75,
      lifetime: 1.2,
    });
    const shots: Array<[number, string, number, number]> = [
      [0.24, "aisha_fireball_small", 0.9, 1.05],
      [0.62, "aisha_fireball_small", 1.15, 1.2],
      [1.05, "aisha_fireball_big", 1.45, 1.15],
    ];
    for (const [t, key, sc, y] of shots) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw(key, {
          pos: fwdPos(c, 0.95, y),
          rotY: c.yaw,
          scale: [sc, sc, sc],
          vel: [c.tx * 9.5, 0, c.tz * 9.5],
          tint: c.awakened ? 0xc084fc : 0xffaa44,
          opacity: 0.95,
          loop: true,
          lifetime: 0.85,
        });
      });
    }
  }
}

export class AishaBindingCircleHandler implements SkillEffectHandler {
  readonly id = "aisha_binding_circle";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.spawnRaw("rising_slash_square", {
      pos: fwdPos(ctx, 0.4, 0.08),
      rotY: ctx.yaw,
      startScale: [0.65, 0.65, 0.65],
      endScale: [2.2, 1.4, 2.2],
      spinY: 2.2,
      tint: 0xc084fc,
      opacity: 0.92,
      lifetime: 1.25,
    });
    host.spawnRaw("shockwave", {
      pos: fwdPos(ctx, 0.4, 0.25),
      rotY: ctx.yaw,
      startScale: [0.5, 0.5, 0.5],
      endScale: [2.35, 1.2, 2.35],
      tint: 0xa855f7,
      opacity: 0.88,
      lifetime: 0.95,
    });
  }
}

export class AishaGustScrewHandler implements SkillEffectHandler {
  readonly id = "aisha_gust_screw";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnRaw("rising_slash_square", {
      pos: fwdPos(ctx, 0.2, 0.05),
      rotY: ctx.yaw,
      startScale: [0.6, 0.6, 0.6],
      endScale: [1.5, 1.0, 1.5],
      tint: 0xff7b36,
      opacity: 0.8,
      lifetime: 1.4,
    });
    host.scheduleAt(seq, 0.42, (c) => {
      host.spawnRaw("aisha_gust_screw", {
        pos: fwdPos(c, 1.45, 0.12),
        rotY: c.yaw,
        startScale: [0.75, 0.75, 0.75],
        endScale: [1.55, 1.65, 1.55],
        spinY: 6.5,
        vel: [c.tx * 2.2, 0, c.tz * 2.2],
        tint: c.awakened ? 0xe879f9 : 0xff8c42,
        opacity: 0.95,
        loop: true,
        lifetime: 1.65,
      });
      host.spawnRaw("aisha_fireball_big", {
        pos: fwdPos(c, 1.45, 1.15),
        rotY: c.yaw,
        startScale: [0.85, 0.85, 0.85],
        endScale: [1.45, 1.45, 1.45],
        spinY: -5.0,
        tint: 0xffb347,
        opacity: 0.88,
        lifetime: 1.3,
      });
    });
  }
}

export class AishaMeteorCallHandler implements SkillEffectHandler {
  readonly id = "aisha_meteor_call";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnRaw("rising_slash_square", {
      pos: fwdPos(ctx, 0.0, 0.08),
      rotY: ctx.yaw,
      startScale: [0.9, 0.9, 0.9],
      endScale: [2.1, 1.1, 2.1],
      spinY: 1.8,
      tint: 0xc084fc,
      opacity: 0.9,
      lifetime: 2.2,
    });
    host.scheduleAt(seq, 0.65, (c) => {
      host.spawnRaw("aisha_meteor_call", {
        pos: fwdPos(c, 1.0, 5.8),
        rotY: c.yaw,
        startScale: [1.15, 1.15, 1.15],
        endScale: [1.85, 1.85, 1.85],
        vel: [c.tx * 2.6, -5.6, c.tz * 2.6],
        spinY: 3.2,
        tint: 0xff7733,
        opacity: 0.98,
        loop: true,
        lifetime: 1.25,
      });
    });
    host.scheduleAt(seq, 1.62, (c) => {
      const impact = fwdPos(c, 3.3, 0.05);
      host.spawnRaw("flame_geyser_land", {
        pos: impact,
        rotY: c.yaw,
        scale: [1.65, 1.2, 1.65],
        tint: 0xff6a2b,
        opacity: 0.95,
        lifetime: 1.35,
      });
      host.spawnRaw("flame_geyser", {
        pos: impact,
        rotY: c.yaw,
        startScale: [1.1, 1.1, 1.1],
        endScale: [2.1, 2.35, 2.1],
        tint: c.awakened ? 0xd946ef : 0xff7722,
        opacity: 0.95,
        lifetime: 1.45,
      });
    });
  }
}

export class AishaFlameWaveHandler implements SkillEffectHandler {
  readonly id = "aisha_flame_wave";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (let i = 0; i < 3; i++) {
      host.scheduleAt(seq, 0.16 + i * 0.16, (c) => {
        host.spawnRaw("flame_geyser", {
          pos: fwdPos(c, 1.05 + i * 1.15, 0.04),
          rotY: c.yaw,
          startScale: [0.6, 0.65, 0.6],
          endScale: [0.95, 1.15, 0.95],
          tint: 0xff7e33,
          opacity: 0.9,
          lifetime: 0.72,
        });
      });
    }
  }
}

export class AishaLightningBoltHandler implements SkillEffectHandler {
  readonly id = "aisha_lightning_bolt";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnRaw("rising_slash_square", {
      pos: fwdPos(ctx, 0.2, 0.08),
      rotY: ctx.yaw,
      startScale: [0.7, 0.7, 0.7],
      endScale: [1.6, 1.0, 1.6],
      tint: 0x7dd3fc,
      opacity: 0.85,
      lifetime: 1.6,
    });
    const strikes = [0.35, 0.85, 1.35];
    strikes.forEach((t, idx) => {
      host.scheduleAt(seq, t, (c) => {
        const dist = 1.6 + idx * 0.95;
        host.spawnRaw(idx % 2 === 0 ? "aisha_lightning_1" : "aisha_lightning_2", {
          pos: fwdPos(c, dist, 0.12),
          rotY: c.yaw,
          startScale: [1.05, 1.25, 1.05],
          endScale: [1.45, 1.6, 1.45],
          tint: 0x93c5fd,
          opacity: 0.96,
          lifetime: 0.85,
        });
        host.spawnRaw("aisha_lightning_bolt", {
          pos: fwdPos(c, dist, 0.9),
          rotY: c.yaw,
          scale: [1.25, 1.45, 1.25],
          tint: 0xe0f2fe,
          opacity: 0.95,
          lifetime: 0.65,
        });
      });
    });
  }
}

export class AishaGustStormHandler implements SkillEffectHandler {
  readonly id = "aisha_gust_storm";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnRaw("rising_slash_square", {
      pos: fwdPos(ctx, 0.3, 0.08),
      rotY: ctx.yaw,
      startScale: [0.85, 0.85, 0.85],
      endScale: [2.2, 1.1, 2.2],
      spinY: 2.5,
      tint: 0xf97316,
      opacity: 0.9,
      lifetime: 2.4,
    });
    host.scheduleAt(seq, 0.55, (c) => {
      host.spawnRaw("aisha_gust_storm_1", {
        pos: fwdPos(c, 1.85, 0.1),
        rotY: c.yaw,
        startScale: [0.9, 0.9, 0.9],
        endScale: [1.85, 2.1, 1.85],
        spinY: 5.5,
        tint: 0xff8033,
        opacity: 0.95,
        loop: true,
        lifetime: 2.25,
      });
      host.spawnRaw("aisha_gust_storm_2", {
        pos: fwdPos(c, 1.85, 0.2),
        rotY: c.yaw,
        startScale: [0.85, 0.85, 0.85],
        endScale: [1.95, 2.0, 1.95],
        spinY: -4.2,
        tint: c.awakened ? 0xc084fc : 0xfbbf24,
        opacity: 0.9,
        loop: true,
        lifetime: 2.25,
      });
    });
  }
}

export class AishaCircleFlameHandler implements SkillEffectHandler {
  readonly id = "aisha_circle_flame";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const offsets: Array<[number, number]> = [
      [1.15, 0.95],
      [-1.15, 0.95],
      [0.0, 1.65],
    ];
    for (const [fwd, y] of offsets) {
      host.spawnRaw("aisha_fireball_small", {
        pos: fwdPos(ctx, fwd, y),
        rotY: ctx.yaw,
        startScale: [0.65, 0.65, 0.65],
        endScale: [1.2, 1.2, 1.2],
        spinY: 4.5,
        tracePlayer: true,
        traceOffsetLocal: [fwd, y, 0],
        tint: 0xff8844,
        opacity: 0.94,
        loop: true,
        lifetime: 1.55,
      });
    }
    host.spawnRaw("shockwave", {
      pos: fwdPos(ctx, 0, 0.12),
      rotY: ctx.yaw,
      startScale: [0.6, 0.6, 0.6],
      endScale: [1.75, 0.9, 1.75],
      tint: 0xc084fc,
      opacity: 0.85,
      lifetime: 0.9,
    });
  }
}

export function createAishaHandlers(): SkillEffectHandler[] {
  return [
    new AishaChainFireballHandler(),
    new AishaBindingCircleHandler(),
    new AishaGustScrewHandler(),
    new AishaMeteorCallHandler(),
    new AishaFlameWaveHandler(),
    new AishaLightningBoltHandler(),
    new AishaGustStormHandler(),
    new AishaCircleFlameHandler(),
    new HeroAwakeningHandler("aisha", "aisha_gust_screw", 0xc084fc),
    new HeroComboHandler("aisha", "aisha_fireball_small", "aisha_fireball_big", 0xd946ef, true),
  ];
}

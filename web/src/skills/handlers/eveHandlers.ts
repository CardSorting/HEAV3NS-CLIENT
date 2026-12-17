/**
 * Eve (Another Code / Code: Nemesis / Empress / Battle Seraph) 8-Skill Real KOG 3D FX Handlers (`eveHandlers.ts`).
 * Uses verified extracted KOG `.X` FX GLBs from `hero_fx_manifest.json` & `fx_manifest.json`.
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class EveIllusionStrikeHandler implements SkillEffectHandler {
  readonly id = "eve_illusion_strike";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const [t, fwd, y, rz] of [
      [0.35, 1.35, 1.05, 0.2],
      [0.78, 1.65, 1.15, -0.2],
      [1.25, 1.95, 0.95, 0.05],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw("eve_illusion_strike", {
          pos: fwdPos(c, fwd, y),
          rotY: c.yaw,
          rotZ: rz,
          startScale: [0.95, 0.95, 0.95],
          endScale: [1.65, 1.5, 1.65],
          tint: 0xf472b6,
          opacity: 0.96,
          lifetime: 0.72,
        });
      });
    }
  }
}

export class EveDimensionLinkCenturyHandler implements SkillEffectHandler {
  readonly id = "eve_dimension_link_century";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.35, (c) => {
      host.spawnRaw("eve_electronic_field", {
        pos: fwdPos(c, 1.45, 0.95),
        rotY: c.yaw,
        startScale: [0.75, 0.75, 0.75],
        endScale: [1.55, 1.55, 1.55],
        spinY: 3.5,
        tint: 0xec4899,
        opacity: 0.94,
        lifetime: 1.25,
      });
      host.spawnRaw("eve_spectro_crystal", {
        pos: fwdPos(c, 1.45, 1.25),
        rotY: c.yaw,
        scale: [1.4, 1.4, 1.4],
        vel: [c.tx * 7.0, 0, c.tz * 7.0],
        spinY: 5.0,
        tint: 0xf9a8d4,
        opacity: 0.96,
        lifetime: 0.95,
      });
    });
  }
}

export class EveIllusionStingerHandler implements SkillEffectHandler {
  readonly id = "eve_illusion_stinger";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.42, (c) => {
      host.spawnRaw("eve_illusion_stinger_1", {
        pos: fwdPos(c, 1.45, 1.05),
        rotY: c.yaw,
        startScale: [1.0, 1.0, 1.0],
        endScale: [1.8, 1.6, 1.8],
        vel: [c.tx * 5.0, 0, c.tz * 5.0],
        tint: 0xec4899,
        opacity: 0.96,
        lifetime: 1.15,
      });
    });
    host.scheduleAt(seq, 0.95, (c) => {
      host.spawnRaw("eve_illusion_stinger_2", {
        pos: fwdPos(c, 2.05, 1.05),
        rotY: c.yaw,
        startScale: [1.1, 1.1, 1.1],
        endScale: [2.05, 1.85, 2.05],
        tint: 0xf472b6,
        opacity: 0.96,
        lifetime: 1.1,
      });
    });
  }
}

export class EveGenerateBlackHoleHandler implements SkillEffectHandler {
  readonly id = "eve_generate_black_hole";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.55, (c) => {
      const center = fwdPos(c, 2.35, 1.45);
      host.spawnRaw("eve_black_hole_1", {
        pos: center,
        rotY: c.yaw,
        startScale: [0.65, 0.65, 0.65],
        endScale: [2.15, 2.15, 2.15],
        spinY: 4.5,
        tint: 0xc084fc,
        opacity: 0.98,
        loop: true,
        lifetime: 3.1,
      });
      host.spawnRaw("eve_black_hole_2", {
        pos: center,
        rotY: c.yaw,
        startScale: [0.55, 0.55, 0.55],
        endScale: [2.35, 2.35, 2.35],
        spinY: -5.5,
        tint: 0xec4899,
        opacity: 0.94,
        loop: true,
        lifetime: 3.1,
      });
    });
    host.scheduleAt(seq, 2.45, (c) => {
      host.spawnRaw("eve_black_hole_3", {
        pos: fwdPos(c, 2.35, 1.45),
        rotY: c.yaw,
        startScale: [1.3, 1.3, 1.3],
        endScale: [2.8, 2.8, 2.8],
        tint: 0xf0abfc,
        opacity: 0.98,
        lifetime: 1.25,
      });
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 2.35, 0.15),
        rotY: c.yaw,
        startScale: [0.8, 0.8, 0.8],
        endScale: [2.8, 1.3, 2.8],
        tint: 0xec4899,
        opacity: 0.92,
        lifetime: 0.95,
      });
    });
  }
}

export class EveMegaElectronballHandler implements SkillEffectHandler {
  readonly id = "eve_mega_electronball";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.22, (c) => {
      host.spawnRaw("eve_spectro_crystal", {
        pos: fwdPos(c, 1.0, 1.1),
        rotY: c.yaw,
        startScale: [1.2, 1.2, 1.2],
        endScale: [1.85, 1.85, 1.85],
        vel: [c.tx * 9.0, 0, c.tz * 9.0],
        spinY: 7.0,
        tint: 0xf472b6,
        opacity: 0.96,
        loop: true,
        lifetime: 0.85,
      });
    });
  }
}

export class EveDimensionLinkBladerHandler implements SkillEffectHandler {
  readonly id = "eve_dimension_link_blader";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnRaw("eve_electronic_field", {
      pos: fwdPos(ctx, 1.4, 0.95),
      rotY: ctx.yaw,
      startScale: [0.8, 0.8, 0.8],
      endScale: [1.7, 1.7, 1.7],
      spinY: 4.0,
      tint: 0xec4899,
      opacity: 0.9,
      lifetime: 1.5,
    });
    for (const [t, fwd] of [
      [0.35, 1.4],
      [0.82, 1.85],
      [1.3, 2.25],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw("eve_illusion_strike", {
          pos: fwdPos(c, fwd, 1.0),
          rotY: c.yaw,
          startScale: [1.0, 1.0, 1.0],
          endScale: [1.75, 1.6, 1.75],
          tint: 0xf472b6,
          opacity: 0.95,
          lifetime: 0.72,
        });
      });
    }
  }
}

export class EveDimensionLinkGuardianHandler implements SkillEffectHandler {
  readonly id = "eve_dimension_link_guardian";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.45, (c) => {
      host.spawnRaw("eve_electronic_field", {
        pos: fwdPos(c, 0.6, 0.9),
        rotY: c.yaw,
        startScale: [1.0, 1.0, 1.0],
        endScale: [2.25, 2.25, 2.25],
        spinY: 3.5,
        tint: 0xf472b6,
        opacity: 0.95,
        lifetime: 1.75,
      });
      host.spawnRaw("eve_illusion_stinger_1", {
        pos: fwdPos(c, 1.8, 1.05),
        rotY: c.yaw,
        startScale: [1.15, 1.15, 1.15],
        endScale: [2.2, 1.9, 2.2],
        vel: [c.tx * 7.5, 0, c.tz * 7.5],
        tint: 0xc084fc,
        opacity: 0.96,
        lifetime: 1.4,
      });
      host.spawnRaw("eve_illusion_stinger_2", {
        pos: fwdPos(c, -1.6, 1.05),
        rotY: c.yaw + Math.PI,
        startScale: [1.15, 1.15, 1.15],
        endScale: [2.2, 1.9, 2.2],
        vel: [-c.tx * 7.5, 0, -c.tz * 7.5],
        tint: 0xec4899,
        opacity: 0.96,
        lifetime: 1.4,
      });
    });
  }
}

export class EveMetalDustAuraHandler implements SkillEffectHandler {
  readonly id = "eve_metal_dust_aura";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.spawnRaw("eve_electronic_field", {
      pos: fwdPos(ctx, 0, 0.95),
      rotY: ctx.yaw,
      startScale: [0.85, 0.85, 0.85],
      endScale: [1.6, 1.6, 1.6],
      spinY: 6.0,
      tracePlayer: true,
      traceOffsetLocal: [0, 0.95, 0],
      tint: 0xf472b6,
      opacity: 0.92,
      loop: true,
      lifetime: 1.6,
    });
    host.spawnRaw("eve_spectro_crystal", {
      pos: fwdPos(ctx, 0.85, 1.2),
      rotY: ctx.yaw,
      scale: [1.15, 1.15, 1.15],
      spinY: -5.5,
      tracePlayer: true,
      traceOffsetLocal: [0.85, 1.2, 0],
      tint: 0xf9a8d4,
      opacity: 0.92,
      loop: true,
      lifetime: 1.6,
    });
  }
}

export function createEveHandlers(): SkillEffectHandler[] {
  return [
    new EveIllusionStrikeHandler(),
    new EveDimensionLinkCenturyHandler(),
    new EveIllusionStingerHandler(),
    new EveGenerateBlackHoleHandler(),
    new EveMegaElectronballHandler(),
    new EveDimensionLinkBladerHandler(),
    new EveDimensionLinkGuardianHandler(),
    new EveMetalDustAuraHandler(),
    new HeroAwakeningHandler("eve", "eve_electronic_field", 0xec4899),
    new HeroComboHandler("eve", "eve_illusion_strike", "eve_spectro_crystal", 0xf472b6, true),
  ];
}

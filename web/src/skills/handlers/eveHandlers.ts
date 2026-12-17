/**
 * Eve (Pure Base Another Code — UC_EVE_NASOD) 8-Skill Authentic KOG XMeshPlayer Handlers (`eveHandlers.ts`).
 * Strictly decoupled from 1st/2nd job classes (ZERO Code:Exotic Metal Dust Aura, ZERO Code:Electra
 * Electronic Field, ZERO Code:Battle Seraph Spectro Crystal). Uses strictly Base Eve `EN` templets:
 * `Mesh_Eve_Sp1aA_IllusionStrike01`, `Mesh_Eve_Sp2a_IllusionStinger01/02`, `Mesh_Eve_Sp3aA_GBH01/02/03`,
 * and pure Nasod energy shockwaves.
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class EveIllusionStrikeHandler implements SkillEffectHandler {
  readonly id = "eve_illusion_strike";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const [t, fwd, y] of [
      [0.35, 1.3, 0.95],
      [0.82, 1.6, 1.05],
      [1.3, 1.9, 0.9],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet("Mesh_Eve_Sp1aA_IllusionStrike01", {
          pos: fwdPos(c, fwd, y),
          rotY: c.yaw,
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
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 1.35, 0.14),
        rotY: c.yaw,
        startScale: [0.55, 0.55, 0.55],
        endScale: [1.65, 0.9, 1.65],
        tint: 0xec4899,
        opacity: 0.88,
        lifetime: 0.75,
      });
      host.spawnTemplet("Mesh_Eve_Sp1aA_IllusionStrike01", {
        pos: fwdPos(c, 1.45, 0.95),
        rotY: c.yaw,
        vel: [c.tx * 5.0, 0, c.tz * 5.0],
        lifetimeOverride: 0.95,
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
      host.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger01", {
        pos: fwdPos(c, 1.4, 0.95),
        rotY: c.yaw,
      });
    });
    host.scheduleAt(seq, 0.95, (c) => {
      host.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger02", {
        pos: fwdPos(c, 1.95, 0.95),
        rotY: c.yaw,
      });
    });
  }
}

export class EveGenerateBlackHoleHandler implements SkillEffectHandler {
  readonly id = "eve_generate_black_hole";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Exact Base Eve `Mesh_Eve_Sp3aA_GBH01/02/03` + dark-violet gravitational vortex rings
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.45, (c) => {
      const center = fwdPos(c, 2.2, 1.35);
      host.spawnTemplet("Mesh_Eve_Sp3aA_GBH01", {
        pos: center,
        rotY: c.yaw,
      });
      host.spawnTemplet("Mesh_Eve_Sp3aA_GBH02", {
        pos: center,
        rotY: c.yaw,
      });
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 2.2, 1.25),
        rotY: c.yaw,
        rotZ: Math.PI / 2,
        startScale: [1.6, 1.6, 1.6],
        endScale: [0.45, 0.45, 0.45],
        spinY: 5.5,
        tint: 0x9333ea,
        opacity: 0.85,
        loop: true,
        lifetime: 2.1,
      });
    });
    host.scheduleAt(seq, 2.5, (c) => {
      host.spawnTemplet("Mesh_Eve_Sp3aA_GBH03", {
        pos: fwdPos(c, 2.2, 1.35),
        rotY: c.yaw,
      });
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 2.2, 0.16),
        rotY: c.yaw,
        startScale: [0.65, 0.65, 0.65],
        endScale: [2.4, 1.1, 2.4],
        tint: 0xc084fc,
        opacity: 0.9,
        lifetime: 0.85,
      });
    });
  }
}

export class EveMegaElectronballHandler implements SkillEffectHandler {
  readonly id = "eve_mega_electronball";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.2, (c) => {
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 1.0, 1.08),
        rotY: c.yaw,
        rotZ: Math.PI / 2,
        startScale: [0.65, 0.65, 0.65],
        endScale: [1.15, 1.15, 1.15],
        vel: [c.tx * 9.5, 0, c.tz * 9.5],
        spinY: 8.0,
        tint: 0xf472b6,
        opacity: 0.94,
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
    for (const [t, fwd] of [
      [0.35, 1.35],
      [0.85, 1.8],
      [1.3, 2.2],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet("Mesh_Eve_Sp1aA_IllusionStrike01", {
          pos: fwdPos(c, fwd, 0.95),
          rotY: c.yaw,
        });
      });
    }
  }
}

export class EveDimensionLinkGuardianHandler implements SkillEffectHandler {
  readonly id = "eve_dimension_link_guardian";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.45, (c) => {
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 0.25, 0.14),
        rotY: c.yaw,
        startScale: [0.6, 0.6, 0.6],
        endScale: [2.2, 1.0, 2.2],
        tint: 0xec4899,
        opacity: 0.88,
        lifetime: 0.9,
      });
      host.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger01", {
        pos: fwdPos(c, 1.75, 1.0),
        rotY: c.yaw,
        vel: [c.tx * 6.5, 0, c.tz * 6.5],
        lifetimeOverride: 1.3,
      });
      host.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger02", {
        pos: fwdPos(c, -1.65, 1.0),
        rotY: c.yaw + Math.PI,
        vel: [-c.tx * 6.5, 0, -c.tz * 6.5],
        lifetimeOverride: 1.3,
      });
    });
  }
}

export class EvePhotonFlashHandler implements SkillEffectHandler {
  readonly id = "eve_photon_flash";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Pure Base Eve `SI_A_EN_PHOTON_BLINK` (`SI_A_EVE_PHOTON_BLINK`, 1.067s)
    host.spawnRaw("shockwave", {
      pos: fwdPos(ctx, 0.35, 0.95),
      rotY: ctx.yaw,
      rotZ: Math.PI / 2,
      startScale: [0.45, 0.45, 0.45],
      endScale: [1.65, 1.65, 1.65],
      tint: 0xf472b6,
      opacity: 0.92,
      lifetime: 0.55,
    });
    host.scheduleAt(ctx.pose.action_seq, 0.35, (c) => {
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 1.25, 0.14),
        rotY: c.yaw,
        startScale: [0.6, 0.6, 0.6],
        endScale: [1.95, 1.0, 1.95],
        tint: 0xc084fc,
        opacity: 0.88,
        lifetime: 0.6,
      });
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
    new EvePhotonFlashHandler(),
    new HeroAwakeningHandler("eve", "Mesh_Eve_Sp1aA_IllusionStrike01", 0xec4899),
    new HeroComboHandler("eve", "Mesh_Eve_Sp1aA_IllusionStrike01", "Mesh_Eve_Sp2a_IllusionStinger01", false),
  ];
}

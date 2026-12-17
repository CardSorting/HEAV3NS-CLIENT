/**
 * Eve (Another Code / Code: Nemesis / Empress / Battle Seraph) 8-Skill Authentic KOG XMeshPlayer Handlers (`eveHandlers.ts`).
 * Uses exact compiled KOG `GameMajorXMeshPlayer.txt` templets (`Mesh_Eve_Sp3aA_GBH01/02/03`,
 * `Mesh_Eve_Sp1aA_IllusionStrike01`, `Mesh_Eve_Sp2a_IllusionStinger01/02`,
 * `Eve_EP_SI_SA_Electronic_Field_Mesh01`, `EveProtoPurityCrystal`) with KOG's authentic
 * `NormalBlending` + `ZWriteEnable=TRUE` + un-tinted native textures!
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
      host.spawnTemplet("Eve_EP_SI_SA_Electronic_Field_Mesh01", {
        pos: fwdPos(c, 1.35, 0.85),
        rotY: c.yaw,
        scaleMult: [0.85, 0.85, 0.85],
      });
      host.spawnTemplet("EveProtoPurityCrystal", {
        pos: fwdPos(c, 1.35, 1.15),
        rotY: c.yaw,
        vel: [c.tx * 7.0, 0, c.tz * 7.0],
        lifetimeOverride: 0.9,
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
    // Exact KOG `Mesh_Eve_Sp3aA_GBH01/02/03`: NormalBlending, ZWriteEnable=TRUE, native dark gravitational core!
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
    });
    host.scheduleAt(seq, 2.5, (c) => {
      host.spawnTemplet("Mesh_Eve_Sp3aA_GBH03", {
        pos: fwdPos(c, 2.2, 1.35),
        rotY: c.yaw,
      });
    });
  }
}

export class EveMegaElectronballHandler implements SkillEffectHandler {
  readonly id = "eve_mega_electronball";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.22, (c) => {
      host.spawnTemplet("EveProtoPurityCrystal", {
        pos: fwdPos(c, 1.0, 1.08),
        rotY: c.yaw,
        scaleMult: [1.15, 1.15, 1.15],
        vel: [c.tx * 9.0, 0, c.tz * 9.0],
        spinY: 5.0,
        lifetimeOverride: 0.85,
      });
    });
  }
}

export class EveDimensionLinkBladerHandler implements SkillEffectHandler {
  readonly id = "eve_dimension_link_blader";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnTemplet("Eve_EP_SI_SA_Electronic_Field_Mesh01", {
      pos: fwdPos(ctx, 1.3, 0.85),
      rotY: ctx.yaw,
      scaleMult: [0.8, 0.8, 0.8],
    });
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
      host.spawnTemplet("Eve_EP_SI_SA_Electronic_Field_Mesh01", {
        pos: fwdPos(c, 0.4, 0.85),
        rotY: c.yaw,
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

export class EveMetalDustAuraHandler implements SkillEffectHandler {
  readonly id = "eve_metal_dust_aura";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.spawnTemplet("Eve_EP_SI_SA_Electronic_Field_Mesh01", {
      pos: fwdPos(ctx, 0, 0.9),
      rotY: ctx.yaw,
      scaleMult: [0.85, 0.85, 0.85],
      spinY: 4.5,
      tracePlayer: true,
      traceOffsetLocal: [0, 0.9, 0],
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
    new HeroAwakeningHandler("eve", "Eve_EP_SI_SA_Electronic_Field_Mesh01", 0xec4899),
    new HeroComboHandler("eve", "Mesh_Eve_Sp1aA_IllusionStrike01", "EveProtoPurityCrystal", true),
  ];
}

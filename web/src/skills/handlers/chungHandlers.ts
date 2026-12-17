/**
 * Chung (Guardian / Iron Paladin / Deadly Chaser) 8-Skill Real KOG 3D FX Handlers (`chungHandlers.ts`).
 * Uses verified extracted KOG `.X` FX GLBs from `hero_fx_manifest.json` & `fx_manifest.json`.
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class ChungBrutalSwingHandler implements SkillEffectHandler {
  readonly id = "chung_brutal_swing";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.22, (c) => {
      host.spawnRaw("chung_brutal_swing_1", {
        pos: fwdPos(c, 1.2, 0.85),
        rotY: c.yaw,
        startScale: [1.0, 1.0, 1.0],
        endScale: [1.75, 1.6, 1.75],
        tint: 0x38bdf8,
        opacity: 0.96,
        lifetime: 0.85,
      });
    });
    host.scheduleAt(seq, 0.72, (c) => {
      host.spawnRaw("chung_brutal_swing_2", {
        pos: fwdPos(c, 1.45, 0.8),
        rotY: c.yaw,
        startScale: [1.1, 1.1, 1.1],
        endScale: [1.95, 1.7, 1.95],
        tint: 0x7dd3fc,
        opacity: 0.96,
        lifetime: 0.95,
      });
    });
  }
}

export class ChungReloadCannonHandler implements SkillEffectHandler {
  readonly id = "chung_reload_cannon";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.25, (c) => {
      host.spawnRaw("chung_cannon_fx_1", {
        pos: fwdPos(c, 0.85, 0.95),
        rotY: c.yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [1.7, 1.7, 1.7],
        tint: 0x38bdf8,
        opacity: 0.95,
        lifetime: 0.85,
      });
      host.spawnRaw("chung_cannon_fx_2", {
        pos: fwdPos(c, 0.2, 0.25),
        rotY: c.yaw,
        startScale: [0.85, 0.85, 0.85],
        endScale: [1.85, 1.3, 1.85],
        tint: 0xbae6fd,
        opacity: 0.9,
        lifetime: 0.85,
      });
    });
  }
}

export class ChungGiganticImpactHandler implements SkillEffectHandler {
  readonly id = "chung_gigantic_impact";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.42, (c) => {
      const impact = fwdPos(c, 1.45, 0.05);
      host.spawnRaw("chung_gigantic_impact", {
        pos: impact,
        rotY: c.yaw,
        startScale: [1.05, 1.05, 1.05],
        endScale: [1.85, 1.85, 1.85],
        tint: 0x7dd3fc,
        opacity: 0.96,
        lifetime: 1.3,
      });
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 1.45, 0.14),
        rotY: c.yaw,
        startScale: [0.8, 0.8, 0.8],
        endScale: [2.4, 1.2, 2.4],
        tint: 0x38bdf8,
        opacity: 0.92,
        lifetime: 0.95,
      });
    });
  }
}

export class ChungAceldamaHandler implements SkillEffectHandler {
  readonly id = "chung_aceldama";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnRaw("chung_cannon_fx_1", {
      pos: fwdPos(ctx, 0.8, 1.1),
      rotY: ctx.yaw,
      startScale: [1.0, 1.0, 1.0],
      endScale: [1.8, 1.8, 1.8],
      tint: 0x38bdf8,
      opacity: 0.95,
      lifetime: 0.95,
    });
    const shells: Array<[number, number]> = [
      [0.85, 1.6],
      [1.35, 2.5],
      [1.85, 3.4],
      [2.45, 2.1],
      [3.05, 3.1],
    ];
    for (const [t, dist] of shells) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw("chung_aceldama_shell", {
          pos: fwdPos(c, dist - 0.6, 5.2),
          rotY: c.yaw,
          rotZ: -0.7,
          scale: [1.45, 1.45, 1.45],
          vel: [c.tx * 1.6, -7.8, c.tz * 1.6],
          tint: 0x7dd3fc,
          opacity: 0.98,
          lifetime: 0.68,
        });
      });
      host.scheduleAt(seq, t + 0.56, (c) => {
        host.spawnRaw("chung_detonation", {
          pos: fwdPos(c, dist, 0.08),
          rotY: c.yaw,
          startScale: [0.95, 0.95, 0.95],
          endScale: [1.9, 1.85, 1.9],
          tint: 0xff8c42,
          opacity: 0.95,
          lifetime: 0.95,
        });
      });
    }
  }
}

export class ChungHeadShotHandler implements SkillEffectHandler {
  readonly id = "chung_head_shot";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.28, (c) => {
      host.spawnRaw("chung_cannon_fx_1", {
        pos: fwdPos(c, 0.95, 1.05),
        rotY: c.yaw,
        scale: [1.15, 1.15, 1.15],
        tint: 0x38bdf8,
        opacity: 0.94,
        lifetime: 0.55,
      });
      host.spawnRaw("chung_scare_shell", {
        pos: fwdPos(c, 1.05, 1.05),
        rotY: c.yaw,
        scale: [1.35, 1.35, 1.35],
        vel: [c.tx * 15.5, 0, c.tz * 15.5],
        tint: 0xbae6fd,
        opacity: 0.98,
        lifetime: 0.72,
      });
    });
  }
}

export class ChungDetonationHandler implements SkillEffectHandler {
  readonly id = "chung_detonation";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.3, (c) => {
      host.spawnRaw("chung_detonation", {
        pos: fwdPos(c, 1.55, 0.2),
        rotY: c.yaw,
        startScale: [1.0, 1.0, 1.0],
        endScale: [2.05, 1.95, 2.05],
        tint: 0x38bdf8,
        opacity: 0.96,
        lifetime: 1.05,
      });
    });
  }
}

export class ChungLunaticBlowHandler implements SkillEffectHandler {
  readonly id = "chung_lunatic_blow";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.35, (c) => {
      host.spawnRaw("chung_cannon_fx_1", {
        pos: fwdPos(c, 1.25, 0.85),
        rotY: c.yaw,
        startScale: [1.1, 1.1, 1.1],
        endScale: [2.0, 2.0, 2.0],
        tint: 0x38bdf8,
        opacity: 0.96,
        lifetime: 0.95,
      });
    });
    host.scheduleAt(seq, 0.85, (c) => {
      const impact = fwdPos(c, 1.75, 0.08);
      host.spawnRaw("chung_lunatic_firewave", {
        pos: impact,
        rotY: c.yaw,
        startScale: [1.05, 1.05, 1.05],
        endScale: [2.25, 2.0, 2.25],
        tint: 0x7dd3fc,
        opacity: 0.98,
        lifetime: 1.35,
      });
      host.spawnRaw("chung_gigantic_impact", {
        pos: impact,
        rotY: c.yaw,
        startScale: [1.0, 1.0, 1.0],
        endScale: [1.95, 1.95, 1.95],
        tint: 0xff8c42,
        opacity: 0.95,
        lifetime: 1.25,
      });
    });
  }
}

export class ChungImpactDetonationHandler implements SkillEffectHandler {
  readonly id = "chung_impact_detonation";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const [t, fwd] of [
      [0.2, 1.2],
      [0.52, 1.75],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnRaw("chung_detonation", {
          pos: fwdPos(c, fwd, 0.6),
          rotY: c.yaw,
          startScale: [0.85, 0.85, 0.85],
          endScale: [1.7, 1.65, 1.7],
          tint: 0x7dd3fc,
          opacity: 0.95,
          lifetime: 0.85,
        });
      });
    }
  }
}

export function createChungHandlers(): SkillEffectHandler[] {
  return [
    new ChungBrutalSwingHandler(),
    new ChungReloadCannonHandler(),
    new ChungGiganticImpactHandler(),
    new ChungAceldamaHandler(),
    new ChungHeadShotHandler(),
    new ChungDetonationHandler(),
    new ChungLunaticBlowHandler(),
    new ChungImpactDetonationHandler(),
    new HeroAwakeningHandler("chung", "chung_cannon_fx_2", 0x38bdf8),
    new HeroComboHandler("chung", "chung_brutal_swing_1", "chung_cannon_fx_1", 0x38bdf8, false),
  ];
}

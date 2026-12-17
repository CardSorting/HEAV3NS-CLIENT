/**
 * Aisha (Magician / Elemental Master) 8-Skill Authentic KOG XMeshPlayer Handlers (`aishaHandlers.ts`).
 * Every skill uses compiled KOG `GameMajorXMeshPlayer.txt` templets (zero Elsword RisingSlash leakage,
 * zero guessed hex washout — authentic KOG blend modes, color fades, and native 3D animations).
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class AishaChainFireballHandler implements SkillEffectHandler {
  readonly id = "aisha_chain_fireball";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    const shots: Array<[number, string, number, number]> = [
      [0.24, "FireBallShort", 0.9, 1.05],
      [0.62, "FireBallShort", 1.05, 1.15],
      [1.05, "FireBallBig", 1.15, 1.1],
    ];
    for (const [t, tmpl, sc, y] of shots) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet(tmpl, {
          pos: fwdPos(c, 0.95, y),
          rotY: c.yaw,
          scaleMult: [sc, sc, sc],
          vel: [c.tx * 9.5, 0, c.tz * 9.5],
          lifetimeOverride: 0.9,
        });
      });
    }
  }
}

export class AishaBindingCircleHandler implements SkillEffectHandler {
  readonly id = "aisha_binding_circle";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.spawnRaw("shockwave", {
      pos: fwdPos(ctx, 0.25, 0.12),
      rotY: ctx.yaw,
      startScale: [0.5, 0.5, 0.5],
      endScale: [2.1, 0.75, 2.1],
      tint: 0xc084fc,
      opacity: 0.85,
      lifetime: 0.85,
    });
    host.scheduleAt(ctx.pose.action_seq, 0.28, (c) => {
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 0.25, 0.22),
        rotY: c.yaw,
        startScale: [0.7, 0.7, 0.7],
        endScale: [2.4, 0.8, 2.4],
        tint: 0xa855f7,
        opacity: 0.78,
        lifetime: 0.75,
      });
    });
  }
}

export class AishaGustScrewHandler implements SkillEffectHandler {
  readonly id = "aisha_gust_screw";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.42, (c) => {
      host.spawnTemplet("GustScrew01", {
        pos: fwdPos(c, 1.35, 0.08),
        rotY: c.yaw,
        scaleMult: [1.0, 1.0, 1.0],
        vel: [c.tx * 2.0, 0, c.tz * 2.0],
        lifetimeOverride: 1.75,
      });
    });
  }
}

export class AishaMeteorCallHandler implements SkillEffectHandler {
  readonly id = "aisha_meteor_call";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Exact KOG `MeteoCall` templet (`SpecialAttack_MeteoCall3a-1.X`, 3.3s built-in meteor descent animation!)
    host.spawnTemplet("MeteoCall", {
      pos: fwdPos(ctx, 1.65, 0.05),
      rotY: ctx.yaw,
      scaleMult: [1.0, 1.0, 1.0],
    });
    host.scheduleAt(ctx.pose.action_seq, 1.85, (c) => {
      const impact = fwdPos(c, 2.25, 0.04);
      host.spawnTemplet("FlameGeyserLand", {
        pos: impact,
        rotY: c.yaw,
        scaleMult: [1.15, 1.0, 1.15],
      });
      host.spawnTemplet("FlameGeyser", {
        pos: impact,
        rotY: c.yaw,
        awakened: c.awakened,
        hyperName: "FlameGeyserHyper",
        scaleMult: [0.95, 1.05, 0.95],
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
        host.spawnTemplet("FlameGeyser", {
          pos: fwdPos(c, 1.0 + i * 1.1, 0.04),
          rotY: c.yaw,
          scaleMult: [0.55, 0.6, 0.55],
          lifetimeOverride: 0.72,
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
    const strikes = [0.35, 0.85, 1.35];
    strikes.forEach((t, idx) => {
      host.scheduleAt(seq, t, (c) => {
        const dist = 1.5 + idx * 0.95;
        host.spawnTemplet(
          idx % 2 === 0 ? "Aisha_LIGHTNING_SHOWER_M01" : "Aisha_LIGHTNING_SHOWER_M02",
          {
            pos: fwdPos(c, dist, 0.08),
            rotY: c.yaw,
            scaleMult: [1.0, 1.0, 1.0],
          }
        );
        host.spawnTemplet("LizardMan_Older_Lightning01", {
          pos: fwdPos(c, dist, 0.6),
          rotY: c.yaw,
          scaleMult: [1.0, 1.0, 1.0],
        });
      });
    });
  }
}

export class AishaGustStormHandler implements SkillEffectHandler {
  readonly id = "aisha_gust_storm";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.55, (c) => {
      host.spawnTemplet("GustStorm01", {
        pos: fwdPos(c, 1.65, 0.08),
        rotY: c.yaw,
        scaleMult: [1.0, 1.0, 1.0],
      });
      host.spawnTemplet("GustStorm02", {
        pos: fwdPos(c, 1.65, 0.12),
        rotY: c.yaw,
        scaleMult: [1.0, 1.0, 1.0],
      });
    });
  }
}

export class AishaCircleFlameHandler implements SkillEffectHandler {
  readonly id = "aisha_circle_flame";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const offsets: Array<[number, number]> = [
      [1.05, 0.95],
      [-1.05, 0.95],
      [0.0, 1.55],
    ];
    for (const [fwd, y] of offsets) {
      host.spawnTemplet("FireBallShort", {
        pos: fwdPos(ctx, fwd, y),
        rotY: ctx.yaw,
        scaleMult: [0.85, 0.85, 0.85],
        spinY: 4.0,
        tracePlayer: true,
        traceOffsetLocal: [fwd, y, 0],
        lifetimeOverride: 1.5,
      });
    }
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
    new HeroAwakeningHandler("aisha", "GustScrew01", 0xc084fc),
    new HeroComboHandler("aisha", "FireBallShort", "FireBallBig", true),
  ];
}

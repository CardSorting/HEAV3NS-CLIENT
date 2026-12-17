/**
 * Elesis (Free Knight / Grand Master / Blazing Heart) 8-Skill Authentic KOG XMeshPlayer Handlers (`elesisHandlers.ts`).
 * Uses exact compiled KOG `GameMajorXMeshPlayer.txt` templets (`MegaSlash`, `MegaSlashBackDust`,
 * `Elsword_SI_SA_Sonic_Blade_Mesh01`/`02`, `SA_SSK_SPIRAL_BLAST_M02`/`M08`,
 * `SA_EL_POWER_BURSTER_M02`, `SA_EL_MEGA_BURSTER_FIRE_CIRCLE`, `SA_EL_MEGA_BURSTER_M02`)
 * with authentic KOG `NormalBlending` / `AdditiveBlending`, native scales, and native fade durations!
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class ElesisMegaSlashHandler implements SkillEffectHandler {
  readonly id = "elesis_mega_slash";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.spawnTemplet("MegaSlashBackDust", {
      pos: fwdPos(ctx, 0, 0.05),
      rotY: ctx.yaw,
    });
    host.scheduleAt(ctx.pose.action_seq, 0.58, (c) => {
      host.spawnTemplet("MegaSlashHyper", {
        pos: fwdPos(c, 0.75, 0.08),
        rotY: c.yaw,
        tracePlayer: true,
        traceOffsetLocal: [0.75, 0.08, 0],
      });
    });
  }
}

export class ElesisSonicAssaultHandler implements SkillEffectHandler {
  readonly id = "elesis_sonic_assault";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.42, (c) => {
      host.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", {
        pos: fwdPos(c, 1.15, 0.8),
        rotY: c.yaw,
        vel: [c.tx * 4.8, 0, c.tz * 4.8],
      });
      host.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", {
        pos: fwdPos(c, 1.25, 0.8),
        rotY: c.yaw,
        vel: [c.tx * 5.2, 0, c.tz * 5.2],
      });
    });
  }
}

export class ElesisWildShockHandler implements SkillEffectHandler {
  readonly id = "elesis_wild_shock";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Immediate ignition ring during claymore ground-slam wind-up so zero empty frames appear
    host.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", {
      pos: fwdPos(ctx, 0.35, 0.12),
      rotY: ctx.yaw,
      scaleMult: [1.15, 1.15, 1.15],
      lifetimeOverride: 0.65,
    });
    host.scheduleAt(ctx.pose.action_seq, 0.38, (c) => {
      host.spawnTemplet("FireBallBig", {
        pos: fwdPos(c, 1.25, 0.85),
        rotY: c.yaw,
        scaleMult: [1.35, 1.35, 1.35],
        vel: [c.tx * 12.5, 0, c.tz * 12.5],
        spinY: 7.0,
        lifetimeOverride: 0.9,
      });
      host.spawnTemplet("SA_SSK_SPIRAL_BLAST_M02", {
        pos: fwdPos(c, 1.35, 0.55),
        rotY: c.yaw,
        scaleMult: [1.3, 1.3, 1.3],
        vel: [c.tx * 9.5, 0, c.tz * 9.5],
      });
      host.spawnTemplet("SA_SSK_SPIRAL_BLAST_M08", {
        pos: fwdPos(c, 1.45, 0.55),
        rotY: c.yaw,
        scaleMult: [1.2, 1.2, 1.2],
        vel: [c.tx * 10.0, 0, c.tz * 10.0],
      });
    });
  }
}

export class ElesisUnlimitedBladeHandler implements SkillEffectHandler {
  readonly id = "elesis_unlimited_blade";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    for (const [t, fwd, rx] of [
      [0.32, 0.95, 0.25],
      [0.75, 1.15, -0.25],
      [1.2, 1.3, 0.22],
      [1.62, 1.45, -0.22],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet("Elsword_SI_SA_Double_Slash_Mesh01", {
          pos: fwdPos(c, fwd, 0.85),
          rotY: c.yaw,
          rotX: rx,
          scaleMult: [0.85, 0.85, 0.85],
        });
      });
    }
    host.scheduleAt(seq, 1.98, (c) => {
      host.spawnTemplet("SA_EL_POWER_BURSTER_M02", {
        pos: fwdPos(c, 1.45, 0.05),
        rotY: c.yaw,
      });
    });
  }
}

export class ElesisKickHandler implements SkillEffectHandler {
  readonly id = "elesis_kick";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.26, (c) => {
      host.spawnRaw("shockwave", {
        pos: fwdPos(c, 0.9, 0.75),
        rotY: c.yaw,
        rotZ: Math.PI / 2,
        scale: [0.82, 0.82, 0.82],
        tint: 0xf43f5e,
        opacity: 0.85,
        timeScale: 2.8,
        lifetime: 0.45,
      });
    });
  }
}

export class ElesisPowerBursterHandler implements SkillEffectHandler {
  readonly id = "elesis_power_burster";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Exact KOG `SA_EL_POWER_BURSTER_M02` (NormalBlending, alpha ~0.5, native size [1,1,1])
    host.scheduleAt(ctx.pose.action_seq, 0.42, (c) => {
      host.spawnTemplet("SA_EL_POWER_BURSTER_M02", {
        pos: fwdPos(c, 1.35, 0.05),
        rotY: c.yaw,
      });
      host.spawnTemplet("SA_SSK_SPIRAL_BLAST_M02", {
        pos: fwdPos(c, 1.35, 0.35),
        rotY: c.yaw,
      });
    });
  }
}

export class ElesisMegaBursterHandler implements SkillEffectHandler {
  readonly id = "elesis_mega_burster";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Exact KOG `SA_EL_MEGA_BURSTER_FIRE_CIRCLE` + `SA_EL_MEGA_BURSTER_M02` + `SA_EL_POWER_BURSTER_M02`!
    const seq = ctx.pose.action_seq;
    host.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", {
      pos: fwdPos(ctx, 0.25, 0.06),
      rotY: ctx.yaw,
    });
    host.scheduleAt(seq, 0.62, (c) => {
      const impact = fwdPos(c, 1.35, 0.05);
      host.spawnTemplet("SA_EL_MEGA_BURSTER_M02", {
        pos: impact,
        rotY: c.yaw,
      });
      host.spawnTemplet("SA_EL_POWER_BURSTER_M02", {
        pos: impact,
        rotY: c.yaw,
      });
    });
  }
}

export class ElesisRushingSwordHandler implements SkillEffectHandler {
  readonly id = "elesis_rushing_sword";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.14, (c) => {
      host.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", {
        pos: fwdPos(c, 1.15, 0.85),
        rotY: c.yaw,
        scaleMult: [1.2, 1.2, 1.2],
        vel: [c.tx * 10.5, 0, c.tz * 10.5],
      });
      host.spawnTemplet("FireBallBig", {
        pos: fwdPos(c, 1.05, 0.9),
        rotY: c.yaw,
        scaleMult: [1.0, 1.0, 1.0],
        vel: [c.tx * 12.0, 0, c.tz * 12.0],
        lifetimeOverride: 0.75,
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
    new HeroAwakeningHandler("elesis", "SA_EL_MEGA_BURSTER_FIRE_CIRCLE", 0xf43f5e),
    new HeroComboHandler("elesis", "Elsword_Sword_Wave_Slash_M02", "Elsword_SI_SA_Double_Slash_Mesh01", false),
  ];
}

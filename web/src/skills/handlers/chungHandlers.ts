/**
 * Chung (Guardian / Iron Paladin / Deadly Chaser) 8-Skill Authentic KOG XMeshPlayer Handlers (`chungHandlers.ts`).
 * Uses exact compiled KOG `GameMajorXMeshPlayer.txt` templets (`CHUNG_BRUTAL_SWING_01/02`,
 * `CHUNG_Cannon_Effect01/02`, `CHUNG_GIGANTIC_IMPACT04`, `CHUNG_ACELDAMA_SHELL_MainEffect`,
 * `CHUNG_Detonation_End04`, `MESH_MAJOR_CSI_SI_SA_CHUNG_SCARE_CHASE_SHELL`,
 * `CHUNG_LUNATIC_FURY_FireWave01`) synced to Chung's full concatenated multi-stage clips!
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos, HeroAwakeningHandler, HeroComboHandler } from "./heroFxCommon.ts";

export class ChungBrutalSwingHandler implements SkillEffectHandler {
  readonly id = "chung_brutal_swing";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.22, (c) => {
      host.spawnTemplet("CHUNG_BRUTAL_SWING_01", {
        pos: fwdPos(c, 1.15, 0.8),
        rotY: c.yaw,
      });
    });
    host.scheduleAt(seq, 0.72, (c) => {
      host.spawnTemplet("CHUNG_BRUTAL_SWING_02", {
        pos: fwdPos(c, 1.35, 0.75),
        rotY: c.yaw,
      });
    });
  }
}

export class ChungReloadCannonHandler implements SkillEffectHandler {
  readonly id = "chung_reload_cannon";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.28, (c) => {
      host.spawnTemplet("CHUNG_Cannon_Effect01", {
        pos: fwdPos(c, 0.85, 0.9),
        rotY: c.yaw,
      });
      host.spawnTemplet("CHUNG_Cannon_Effect02", {
        pos: fwdPos(c, 0.2, 0.25),
        rotY: c.yaw,
      });
    });
  }
}

export class ChungGiganticImpactHandler implements SkillEffectHandler {
  readonly id = "chung_gigantic_impact";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Full 2.43s clip: Start leap (0..0.77s) -> Landing crater impact at ~1.05s!
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.2, (c) => {
      host.spawnTemplet("CHUNG_Cannon_Effect02", {
        pos: fwdPos(c, 0, 0.2),
        rotY: c.yaw,
      });
    });
    host.scheduleAt(seq, 1.05, (c) => {
      // Exact KOG `CHUNG_GIGANTIC_IMPACT04` (NormalBlending, ZWriteEnable=TRUE, size 0.8)
      host.spawnTemplet("CHUNG_GIGANTIC_IMPACT04", {
        pos: fwdPos(c, 1.35, 0.04),
        rotY: c.yaw,
      });
    });
  }
}

export class ChungAceldamaHandler implements SkillEffectHandler {
  readonly id = "chung_aceldama";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const seq = ctx.pose.action_seq;
    host.spawnTemplet("CHUNG_Cannon_Effect01", {
      pos: fwdPos(ctx, 0.85, 1.05),
      rotY: ctx.yaw,
    });
    const shells: Array<[number, number]> = [
      [0.95, 1.5],
      [1.45, 2.4],
      [1.95, 3.2],
      [2.55, 2.0],
      [3.15, 2.9],
    ];
    for (const [t, dist] of shells) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet("CHUNG_ACELDAMA_SHELL_MainEffect", {
          pos: fwdPos(c, dist - 0.6, 4.8),
          rotY: c.yaw,
          rotZ: -0.7,
          vel: [c.tx * 1.5, -7.2, c.tz * 1.5],
          lifetimeOverride: 0.65,
        });
      });
      host.scheduleAt(seq, t + 0.56, (c) => {
        host.spawnTemplet("CHUNG_Detonation_End04", {
          pos: fwdPos(c, dist, 0.06),
          rotY: c.yaw,
        });
      });
    }
  }
}

export class ChungAimingShotHandler implements SkillEffectHandler {
  readonly id = "chung_aiming_shot";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    host.scheduleAt(ctx.pose.action_seq, 0.28, (c) => {
      host.spawnTemplet("CHUNG_Cannon_Effect01", {
        pos: fwdPos(c, 0.9, 1.0),
        rotY: c.yaw,
      });
      host.spawnTemplet("MESH_MAJOR_CSI_SI_SA_CHUNG_SCARE_CHASE_SHELL", {
        pos: fwdPos(c, 1.05, 1.02),
        rotY: c.yaw,
        vel: [c.tx * 15.0, 0, c.tz * 15.0],
        lifetimeOverride: 0.72,
      });
    });
  }
}

export class ChungDetonationHandler implements SkillEffectHandler {
  readonly id = "chung_detonation";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Full 2.30s clip: Start charge (0..1.27s) -> End blast at ~1.40s!
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.35, (c) => {
      host.spawnTemplet("CHUNG_Cannon_Effect02", {
        pos: fwdPos(c, 0.9, 0.8),
        rotY: c.yaw,
      });
    });
    host.scheduleAt(seq, 1.4, (c) => {
      host.spawnTemplet("CHUNG_Detonation_End04", {
        pos: fwdPos(c, 1.5, 0.12),
        rotY: c.yaw,
      });
    });
  }
}

export class ChungLunaticBlowHandler implements SkillEffectHandler {
  readonly id = "chung_lunatic_blow";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Full 2.63s clip: Explosion (0..0.87s) -> Explosion Finish slam at ~1.55s!
    const seq = ctx.pose.action_seq;
    host.scheduleAt(seq, 0.42, (c) => {
      host.spawnTemplet("CHUNG_Cannon_Effect01", {
        pos: fwdPos(c, 1.2, 0.8),
        rotY: c.yaw,
      });
    });
    host.scheduleAt(seq, 1.45, (c) => {
      const impact = fwdPos(c, 1.65, 0.05);
      host.spawnTemplet("CHUNG_GIGANTIC_IMPACT04", {
        pos: impact,
        rotY: c.yaw,
      });
      host.spawnTemplet("CHUNG_LUNATIC_FURY_FireWave01", {
        pos: impact,
        rotY: c.yaw,
        scaleMult: [0.55, 0.45, 0.55],
      });
    });
  }
}

export class ChungImpactDetonationHandler implements SkillEffectHandler {
  readonly id = "chung_impact_detonation";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Full 1.93s clip: Ready (0..0.83s) -> Finish blasts at 0.95s & 1.30s!
    const seq = ctx.pose.action_seq;
    for (const [t, fwd] of [
      [0.95, 1.25],
      [1.3, 1.75],
    ] as const) {
      host.scheduleAt(seq, t, (c) => {
        host.spawnTemplet("CHUNG_Detonation_End04", {
          pos: fwdPos(c, fwd, 0.45),
          rotY: c.yaw,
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
    new ChungAimingShotHandler(),
    new ChungDetonationHandler(),
    new ChungLunaticBlowHandler(),
    new ChungImpactDetonationHandler(),
    new HeroAwakeningHandler("chung", "CHUNG_Cannon_Effect02", 0x38bdf8),
    new HeroComboHandler("chung", "CHUNG_BRUTAL_SWING_01", "CHUNG_Cannon_Effect01", false),
  ];
}

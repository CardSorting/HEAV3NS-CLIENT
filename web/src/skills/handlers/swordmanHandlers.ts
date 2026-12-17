/**
 * Elsword Base Swordman Special Active Skill Handlers (driven by compiled KOG EffectSets):
 *   - MegaSlashSkillHandler (`EffectSet_ELSWORD_MEGA_SLASH`)
 *   - FlameGeyserSkillHandler (`EffectSet_ELSWORD_FLAME_GEYSER`)
 *   - UnlimitedBladeSkillHandler (`Double_Slash_Mesh01` + `EffectSet_ELSWORD_MAGNUM_BLADE`)
 *   - FatalFurySkillHandler (`Effect_red_knight_lord_knight_Fatal_fury_slash`)
 */
import * as THREE from "three";
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";

export class MegaSlashSkillHandler implements SkillEffectHandler {
  readonly id = "mega_slash";
  readonly clipNames = ["SP1a_MegaSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Exact EffectSet_ELSWORD_MEGA_SLASH (EffectSet.lua:5-18):
    // EFFECT0: MegaSlashBackDust (t=0.0, NormalBlending)
    // EFFECT1: MegaSlash / MegaSlashHyper (START_TIME=0.40, TRACE=TRUE)
    const es = host.manifest?.effect_sets?.EffectSet_ELSWORD_MEGA_SLASH;
    const startT = es?.effects?.[1]?.start_time ?? 0.4;
    host.spawnTemplet("MegaSlashBackDust", {
      pos: new THREE.Vector3(ctx.wx, ctx.wy + 0.05, ctx.wz),
      rotY: ctx.yaw,
    });
    host.scheduleAt(ctx.pose.action_seq, startT, (c) => {
      host.spawnTemplet("MegaSlash", {
        pos: new THREE.Vector3(c.wx + c.tx * 0.7, c.wy + 0.08, c.wz + c.tz * 0.7),
        rotY: c.yaw,
        awakened: c.awakened,
        hyperName: "MegaSlashHyper",
        tracePlayer: true,
        traceOffsetLocal: [0.7, 0.08, 0],
      });
    });
  }
}

export class FlameGeyserSkillHandler implements SkillEffectHandler {
  readonly id = "flame_geyser";
  readonly clipNames = ["SP2a_FlameGeyser"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Exact EffectSet_ELSWORD_FLAME_GEYSER (EffectSet.lua:22-33) triggered on GroundHit (0.74s):
    // EFFECT0: FlameGeyserLand (NormalBlending, ZEnable)
    // EFFECT1: FlameGeyser (Size 1.3, 2.0, 1.3) / FlameGeyserHyper (Size 1.7, 2.0, 1.7, red)
    host.scheduleAt(ctx.pose.action_seq, 0.74, (c) => {
      const impact = new THREE.Vector3(c.wx + c.tx * 1.65, c.wy + 0.02, c.wz + c.tz * 1.65);
      host.spawnTemplet("FlameGeyserLand", {
        pos: impact,
        rotY: c.yaw,
      });
      host.spawnTemplet("FlameGeyser", {
        pos: impact,
        rotY: c.yaw,
        awakened: c.awakened,
        hyperName: "FlameGeyserHyper",
      });
    });
  }
}

export class UnlimitedBladeSkillHandler implements SkillEffectHandler {
  readonly id = "unlimited_blade";
  readonly clipNames = ["SP3a_UnlimitedBlade"] as const;

  onHitTriggered(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const { pose, wx, wy, wz, yaw, tx, tz, awakened } = ctx;
    // Hits 1..6: Double_Slash_Mesh01; Hit 7 (t>=1.95): EffectSet_ELSWORD_MAGNUM_BLADE (_HYPER when Awakened)
    if (pose.anim_time >= 1.95) {
      host.spawnTemplet(awakened ? "ElswordMagnumBladeHyper" : "ElswordMagnumBlade", {
        pos: new THREE.Vector3(wx + tx * 1.1, wy + 0.15, wz + tz * 1.1),
        rotY: yaw,
        tracePlayer: !awakened,
        traceOffsetLocal: [1.1, 0.15, 0],
      });
    } else {
      const odd = pose.hit_count % 2 === 1;
      host.spawnTemplet("Elsword_SI_SA_Double_Slash_Mesh01", {
        pos: new THREE.Vector3(wx + tx * 0.85, wy + 0.85, wz + tz * 0.85),
        rotY: yaw,
        rotX: odd ? 0.25 : -0.25,
        scaleMult: [0.85, 0.85, 0.85],
      });
    }
  }
}

export class FatalFurySkillHandler implements SkillEffectHandler {
  readonly id = "fatal_fury";
  readonly clipNames = ["SP2a_FatalFury"] as const;

  onHitTriggered(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Exact Effect_red_knight_lord_knight_Fatal_fury_slash (EffectSet.lua:19519-19528)
    const { pose, wx, wy, wz, yaw, tx, tz } = ctx;
    const flip = pose.hit_count % 2 === 0 ? 1 : -1;
    host.spawnTemplet("FatalFury01", {
      pos: new THREE.Vector3(wx + tx * 1.25, wy + 0.85, wz + tz * 1.25),
      rotY: yaw,
      rotX: 0.2 * flip,
      scaleMult: [1.15, 1.15, 1.15],
    });
  }
}

/**
 * Elsword 1st/2nd Job Knight Special Active Skill Handlers:
 *   - ArmageddonBladeSkillHandler (`EffectSet_ARMAGEDON_BLADE` — Sword Knight / Lord Knight)
 *   - RisingSlashSkillHandler (`Effect_red_knight_lord_knight_Rising_slash_sword` — Magic Knight / Rune Slayer)
 */
import * as THREE from "three";
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";

export class ArmageddonBladeSkillHandler implements SkillEffectHandler {
  readonly id = "armageddon_blade";
  readonly clipNames = ["SP3a_ArmageddonBlade"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Persistent ArmageddonBlade.X is bone-mounted directly to Dummy1_Rhand via
    // PersistentArmageddonBladeController (ignites at t=0.31s, persists 15s / 20s Awakened).
    host.scheduleAt(ctx.pose.action_seq, 0.31, (c) => {
      host.spawnRaw("shockwave", {
        pos: new THREE.Vector3(c.wx, c.wy + 0.08, c.wz),
        rotY: c.yaw,
        scale: [1.25, 0.9, 1.25],
        tint: c.awakened ? 0xff4538 : 0xffb84d,
        opacity: 0.78,
        timeScale: 2.0,
        lifetime: 0.65,
      });
    });
  }

  onHitTriggered(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // At ATTACK_TIME0 (1.68s): Elsword's real 7.8m bone-attached ArmageddonBlade cleaves through
    // with a 6.33m blazing SlashTrace ribbon + ground impact shockwave.
    const { wx, wy, wz, yaw, tx, tz, awakened } = ctx;
    host.spawnRaw("shockwave", {
      pos: new THREE.Vector3(wx + tx * 2.2, wy + 0.08, wz + tz * 2.2),
      rotY: yaw,
      scale: [1.85, 1.0, 1.85],
      tint: awakened ? 0xff4238 : 0xff9a38,
      opacity: 0.85,
      timeScale: 2.0,
      lifetime: 0.7,
    });
  }
}

export class RisingSlashSkillHandler implements SkillEffectHandler {
  readonly id = "rising_slash";
  readonly clipNames = ["SP2a_RisingSlash"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    // Exact Effect_red_knight_lord_knight_Rising_slash_sword (EffectSet.lua:19621-19638):
    // EFFECT0: Elsword_MagicKnight_RisingSlash01_Mesh (4 magic circles at X=-420,-170,+170,+420)
    // EFFECT1: Elsword_MagicKnight_RisingSlash04_Mesh / _HYPER (4 blades fading in at 0.60..0.70s)
    const { wx, wy, wz, yaw, awakened } = ctx;
    host.spawnTemplet("Elsword_MagicKnight_RisingSlash01_Mesh", {
      pos: new THREE.Vector3(wx, wy + 0.05, wz),
      rotY: yaw,
      scaleMult: [1.0, 1.0, 1.0],
    });
    host.spawnTemplet("Elsword_MagicKnight_RisingSlash04_Mesh", {
      pos: new THREE.Vector3(wx, wy, wz),
      rotY: yaw,
      scaleMult: [1.0, 1.0, 1.0],
      awakened,
      hyperName: "Elsword_MagicKnight_RisingSlash04_Mesh_HYPER",
    });
  }
}

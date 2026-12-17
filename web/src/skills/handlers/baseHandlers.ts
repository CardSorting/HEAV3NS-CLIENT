/**
 * Base Elsword Combat, Active & Awakening Skill Handlers:
 *   - BasicComboSkillHandler (Z/X chains, dash & jump attacks — scales up during Armageddon Blade)
 *   - KickSkillHandler (`SI_A_ES_KICK`)
 *   - AssaultSlashSkillHandler (`SP1a_AssaultSlash`)
 *   - AwakeningSkillHandler (`BoostPower`)
 */
import * as THREE from "three";
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";

export class AssaultSlashSkillHandler implements SkillEffectHandler {
  readonly id = "assault_slash";
  readonly clipNames = ["SP1a_AssaultSlash"] as const;

  onHitTriggered(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const { wx, wy, wz, yaw, tx, tz, awakened } = ctx;
    host.spawnRaw("assault_slash", {
      pos: new THREE.Vector3(wx + tx * 1.15, wy + 0.75, wz + tz * 1.15),
      rotY: yaw,
      startScale: [0.95, 0.95, 0.95],
      endScale: [1.55, 1.25, 1.35],
      vel: [tx * 4.2, 0, tz * 4.2],
      tint: awakened ? 0xff6b52 : 0xa8e4ff,
      opacity: 0.9,
      lifetime: 0.5,
    });
    host.spawnRaw("shockwave", {
      pos: new THREE.Vector3(wx + tx * 0.65, wy + 0.1, wz + tz * 0.65),
      rotY: yaw,
      scale: [0.95, 0.85, 0.95],
      tint: awakened ? 0xff5538 : 0x6ecbff,
      opacity: 0.8,
      timeScale: 2.8,
      lifetime: 0.48,
    });
  }
}

export class KickSkillHandler implements SkillEffectHandler {
  readonly id = "kick";
  readonly clipNames = ["SI_A_ES_KICK"] as const;

  onHitTriggered(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const { wx, wy, wz, yaw, tx, tz } = ctx;
    host.spawnRaw("shockwave", {
      pos: new THREE.Vector3(wx + tx * 0.85, wy + 0.75, wz + tz * 0.85),
      rotY: yaw,
      rotZ: Math.PI / 2,
      scale: [0.8, 0.8, 0.8],
      tint: 0xfff0a8,
      opacity: 0.85,
      timeScale: 3.0,
      lifetime: 0.45,
    });
  }
}

export class AwakeningSkillHandler implements SkillEffectHandler {
  readonly id = "awakening";
  readonly clipNames = ["BoostPower"] as const;

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const { wx, wy, wz, yaw } = ctx;
    host.spawnRaw("shockwave", {
      pos: new THREE.Vector3(wx, wy + 0.08, wz),
      rotY: yaw,
      scale: [1.4, 1.0, 1.4],
      tint: 0xff3b47,
      opacity: 0.85,
      timeScale: 1.8,
      lifetime: 0.8,
    });
    host.spawnTemplet("ElswordMagnumBladeHyper", {
      pos: new THREE.Vector3(wx, wy + 0.02, wz),
      rotY: yaw,
      scaleMult: [0.95, 0.95, 0.95],
    });
  }
}

export class BasicComboSkillHandler implements SkillEffectHandler {
  readonly id = "basic_combo";
  readonly clipNames = [
    "ComboZ1",
    "ComboZ2",
    "ComboZ3",
    "ComboZ4",
    "ComboZ4a",
    "ComboX1",
    "ComboX2",
    "ComboX3",
    "ComboX3a",
    "DashComboZ1",
    "DashComboZ2",
    "DashAttackX",
    "JumpAttackZ",
    "JumpAttackX",
  ] as const;

  onHitTriggered(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const { pose, wx, wy, wz, yaw, tx, tz } = ctx;
    const isHeavy = pose.anim_clip.includes("X") || pose.anim_clip.includes("4");
    const scaleBonus = pose.armageddon_secs > 0 ? 1.45 : 1.0;
    host.spawnTemplet(
      isHeavy ? "Elsword_SI_SA_Double_Slash_Mesh01" : "Elsword_Sword_Wave_Slash_M02",
      {
        pos: new THREE.Vector3(wx + tx * (0.8 * scaleBonus), wy + 0.9, wz + tz * (0.8 * scaleBonus)),
        rotY: yaw,
        rotZ: pose.hit_count % 2 === 0 ? 0.28 : -0.28,
        scaleMult: isHeavy
          ? [0.68 * scaleBonus, 0.68 * scaleBonus, 0.68 * scaleBonus]
          : [0.55 * scaleBonus, 0.55 * scaleBonus, 0.55 * scaleBonus],
        timeScale: isHeavy ? 1.6 : 2.2,
      }
    );
  }
}

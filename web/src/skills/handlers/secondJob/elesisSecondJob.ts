/**
 * Complete Elesis (Grand Master / Blazing Heart) 1st & 2nd-Job Skill FX Handlers.
 * Covers all 20 non-base Elesis active PvP skills (28/28 = 100% Elesis recovery).
 */
import type { SkillEffectHandler } from "../../types.ts";
import { forwardPos, makeHeroHandler } from "../heroFxCommon.ts";

export function createElesisSecondJobHandlers(): SkillEffectHandler[] {
  return [
    // 8809 Dodge & Slash
    makeHeroHandler("elesis_sk_8809", ["SK_8809"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", { pos: forwardPos(c, 1.2, 0.95), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 8810 Iron Body - Strong
    makeHeroHandler("elesis_sk_8810", ["SK_8810"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", { pos: forwardPos(c, 0.0, 0.15), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], tracePlayer: true, awakened: c.awakened });
    }),
    // 8821 Cross Slash
    makeHeroHandler("elesis_sk_8821", ["SK_8821"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", { pos: forwardPos(c, 1.3, 1.0), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", { pos: forwardPos(c, 1.3, 1.0), rotY: c.yaw, rotZ: 0.78, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 8822 Power Break
    makeHeroHandler("elesis_sk_8822", ["SK_8822"], (h, c) => {
      h.spawnTemplet("SA_EL_POWER_BURSTER_M02", { pos: forwardPos(c, 1.4, 0.6), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], awakened: c.awakened });
    }),
    // 8823 Spiral Blast
    makeHeroHandler("elesis_sk_8823", ["SK_8823"], (h, c) => {
      h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M02", { pos: forwardPos(c, 1.9, 1.0), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], vel: [c.tx * 7, 0, c.tz * 7], awakened: c.awakened });
      h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M08", { pos: forwardPos(c, 1.7, 1.0), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], vel: [c.tx * 7, 0, c.tz * 7], awakened: c.awakened });
    }),
    // 8824 Extinction
    makeHeroHandler("elesis_sk_8824", ["SK_8824"], (h, c) => {
      h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M02", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], vel: [c.tx * 8, 0, c.tz * 8], awakened: c.awakened });
    }),
    // 8825 Sword of Victory
    makeHeroHandler("elesis_sk_8825", ["SK_8825"], (h, c) => {
      h.spawnTemplet("ArmagedonBlade", { pos: forwardPos(c, 1.2, 0.9), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", { pos: forwardPos(c, 0.2, 0.15), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
    }),
    // 8826 Heavy Stunner
    makeHeroHandler("elesis_sk_8826", ["SK_8826"], (h, c) => {
      h.spawnTemplet("SA_EL_POWER_BURSTER_M02", { pos: forwardPos(c, 1.3, 0.8), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 8827 Leap Crash (Grand Master)
    makeHeroHandler("elesis_sk_8827", ["SK_8827"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
        h.spawnTemplet("SA_EL_POWER_BURSTER_M02", { pos: forwardPos(cc, 1.5, 0.25), rotY: cc.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: cc.awakened });
      });
    }),
    // 8828 Judgement Drive
    makeHeroHandler("elesis_sk_8828", ["SK_8828"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", { pos: forwardPos(c, 2.0, 0.15), rotY: c.yaw, scaleMult: [1.6, 1.6, 1.6], awakened: c.awakened });
      h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", { pos: forwardPos(c, 2.0, 0.5), rotY: c.yaw, scaleMult: [1.6, 1.6, 1.6], awakened: c.awakened });
    }),
    // 8829 Sonic Assault - Stab
    makeHeroHandler("elesis_sk_8829", ["SK_8829"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", { pos: forwardPos(c, 1.5, 0.95), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 8841 Sword Eruption (Pyro Knight)
    makeHeroHandler("elesis_sk_8841", ["SK_8841"], (h, c) => {
      h.spawnTemplet("FlameGeyser", { pos: forwardPos(c, 1.5, 0.15), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", { pos: forwardPos(c, 1.5, 0.1), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
    // 8842 Scaldic Sword (Blazing Heart)
    makeHeroHandler("elesis_sk_8842", ["SK_8842"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", { pos: forwardPos(c, 1.6, 0.8), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
      h.spawnTemplet("Elsword_Sword_Wave_Slash_M01", { pos: forwardPos(c, 1.8, 0.9), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 8, 0, c.tz * 8], awakened: c.awakened });
    }),
    // 8843 Burst Wave
    makeHeroHandler("elesis_sk_8843", ["SK_8843"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", { pos: forwardPos(c, 1.7, 0.9), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 8844 Sword Fire
    makeHeroHandler("elesis_sk_8844", ["SK_8844"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", { pos: forwardPos(c, 1.2, 0.15), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: c.awakened });
      h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", { pos: forwardPos(c, 1.2, 0.45), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
    }),
    // 8845 Eternal Fire
    makeHeroHandler("elesis_sk_8845", ["SK_8845"], (h, c) => {
      h.spawnTemplet("FlameGeyserHyper", { pos: forwardPos(c, 0.0, 0.15), rotY: c.yaw, scaleMult: [1.8, 1.8, 1.8], awakened: c.awakened });
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", { pos: forwardPos(c, 0.0, 0.1), rotY: c.yaw, scaleMult: [1.85, 1.85, 1.85], awakened: c.awakened });
    }),
    // 8846 Big Burst
    makeHeroHandler("elesis_sk_8846", ["SK_8846"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", { pos: forwardPos(c, 1.3, 0.8), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 8847 Burst Rising
    makeHeroHandler("elesis_sk_8847", ["SK_8847"], (h, c) => {
      h.spawnTemplet("Elsword_MagicKnight_RisingSlash04_Mesh_HYPER", { pos: forwardPos(c, 1.5, 0.2), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
      h.spawnTemplet("FlameGeyserLand", { pos: forwardPos(c, 1.5, 0.1), rotY: c.yaw, scaleMult: [1.4, 1.0, 1.4], awakened: c.awakened });
    }),
    // 8848 Infernal Blade
    makeHeroHandler("elesis_sk_8848", ["SK_8848"], (h, c) => {
      h.spawnTemplet("ArmagedonBladeHyper", { pos: forwardPos(c, 1.7, 1.0), rotY: c.yaw, scaleMult: [1.55, 1.55, 1.55], awakened: c.awakened });
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", { pos: forwardPos(c, 1.7, 0.15), rotY: c.yaw, scaleMult: [1.55, 1.55, 1.55], awakened: c.awakened });
    }),
    // 8849 Leap Crash (Blazing Heart)
    makeHeroHandler("elesis_sk_8849", ["SK_8849"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
        h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", { pos: forwardPos(cc, 1.5, 0.25), rotY: cc.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: cc.awakened });
      });
    }),
  ];
}

/**
 * Complete Ara (Sakra Devanam / Yama Raja) 1st & 2nd-Job Skill FX Handlers.
 * Covers all 29 non-base Ara active PvP skills (37/37 = 100% Ara recovery).
 */
import type { SkillEffectHandler } from "../../types.ts";
import { forwardPos, makeHeroHandler } from "../heroFxCommon.ts";

export function createAraSecondJobHandlers(): SkillEffectHandler[] {
  return [
    // 7000 Dragon Stance 2: Pulling Thrust
    makeHeroHandler("ara_sk_7000", ["SK_7000"], (h, c) => {
      h.spawnTemplet("ARA_SA_PullingPierce_M02", { pos: forwardPos(c, 1.5, 0.95), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 7004 Dragon Stance 4: Moonlight Slash
    makeHeroHandler("ara_sk_7004", ["SK_7004"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
        h.spawnTemplet("Ara_TempestDance_Blade", { pos: forwardPos(cc, 1.8, 1.0), rotY: cc.yaw, scaleMult: [1.55, 1.55, 1.55], awakened: cc.awakened });
      });
    }),
    // 7005 Matchless Truth
    makeHeroHandler("ara_sk_7005", ["SK_7005"], (h, c) => {
      h.spawnTemplet("SI_SA_ALH_DESCENT_DRAGON_Stone_A", { pos: forwardPos(c, 1.8, 0.15), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
      h.spawnTemplet("SI_SA_ALH_DESCENT_DRAGON_Stone_B", { pos: forwardPos(c, 1.8, 0.15), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 7006 Fierce Tiger Strike
    makeHeroHandler("ara_sk_7006", ["SK_7006"], (h, c) => {
      h.spawnTemplet("Ara_TempestDance_Blade", { pos: forwardPos(c, 1.5, 0.9), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
      h.spawnTemplet("Ara_TempestDance_GroundImpact", { pos: forwardPos(c, 1.5, 0.15), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
    }),
    // 7007 Flying Kite
    makeHeroHandler("ara_sk_7007", ["SK_7007"], (h, c) => {
      h.spawnTemplet("Ara_TempestDance_Blade", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 7008 Suppression
    makeHeroHandler("ara_sk_7008", ["SK_7008"], (h, c) => {
      h.spawnTemplet("Ara_TempestDance_GroundImpact", { pos: forwardPos(c, 2.0, 0.15), rotY: c.yaw, scaleMult: [1.7, 1.5, 1.7], awakened: c.awakened });
      h.spawnTemplet("SI_SA_ALH_DESCENT_DRAGON_Stone_A", { pos: forwardPos(c, 2.0, 0.15), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
    }),
    // 7009 Rakshasa Stance 1: Soul Reaping
    makeHeroHandler("ara_sk_7009", ["SK_7009"], (h, c) => {
      h.spawnTemplet("SA_ARA_SHADOW_KNOT_M01", { pos: forwardPos(c, 1.6, 0.95), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 10, 0, c.tz * 10], awakened: c.awakened });
    }),
    // 7010 Wolf Stance 4: Wolf Fang
    makeHeroHandler("ara_sk_7010", ["SK_7010"], (h, c) => {
      h.spawnTemplet("SA_ARA_SHADOW_RISING_M01", { pos: forwardPos(c, 1.6, 0.95), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], vel: [c.tx * 8, 0, c.tz * 8], awakened: c.awakened });
    }),
    // 7011 Energy Wave
    makeHeroHandler("ara_sk_7011", ["SK_7011"], (h, c) => {
      h.spawnTemplet("Ara_ShadowKnot_Sphere", { pos: forwardPos(c, 1.5, 1.0), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
    }),
    // 7012 Suppression Energy
    makeHeroHandler("ara_sk_7012", ["SK_7012"], (h, c) => {
      h.spawnTemplet("Ara_ShadowKnot_Sphere", { pos: forwardPos(c, 2.0, 0.95), rotY: c.yaw, scaleMult: [1.7, 1.7, 1.7], awakened: c.awakened });
      h.spawnTemplet("SA_ARA_SHADOW_KNOT_M01", { pos: forwardPos(c, 2.0, 0.5), rotY: c.yaw, scaleMult: [1.55, 1.55, 1.55], awakened: c.awakened });
    }),
    // 7013 Rakshasa Stance 2: Energy Burst
    makeHeroHandler("ara_sk_7013", ["SK_7013"], (h, c) => {
      h.spawnTemplet("Ara_ShadowKnot_Sphere", { pos: forwardPos(c, 1.5, 0.95), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 7014 Infernal Circle
    makeHeroHandler("ara_sk_7014", ["SK_7014"], (h, c) => {
      h.spawnTemplet("SA_ARA_SHADOW_RISING_M03", { pos: forwardPos(c, 1.8, 0.4), rotY: c.yaw, scaleMult: [1.55, 1.65, 1.55], awakened: c.awakened });
      h.spawnTemplet("SA_ARA_SHADOW_RISING_M04", { pos: forwardPos(c, 1.8, 0.7), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: c.awakened });
    }),
    // 7015 Rakshasa Stance 3: Spear Prison
    makeHeroHandler("ara_sk_7015", ["SK_7015"], (h, c) => {
      h.spawnTemplet("ARA_SA_PullingPierce_M02", { pos: forwardPos(c, 1.8, 0.8), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
      h.spawnTemplet("SA_ARA_SHADOW_KNOT_M01", { pos: forwardPos(c, 1.8, 0.5), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
    }),
    // 7016 Energy Void
    makeHeroHandler("ara_sk_7016", ["SK_7016"], (h, c) => {
      h.spawnTemplet("Ara_ShadowKnot_Sphere", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
    }),
    // 7202 Tiger Stance 2: Tiger Claw
    makeHeroHandler("ara_sk_7202", ["SK_7202"], (h, c) => {
      h.spawnTemplet("Ara_TempestDance_Blade", { pos: forwardPos(c, 1.2, 0.9), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 7205 Heavenly Strike
    makeHeroHandler("ara_sk_7205", ["SK_7205"], (h, c) => {
      h.spawnTemplet("ARA_SA_PullingPierce_M02", { pos: forwardPos(c, 1.2, 0.95), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 7206 Steel Body
    makeHeroHandler("ara_sk_7206", ["SK_7206"], (h, c) => {
      h.spawnTemplet("Ara_TempestDance_GroundImpact", { pos: forwardPos(c, 1.1, 0.8), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], awakened: c.awakened });
    }),
    // 7208 Tiger Stance 1: Rock Smash
    makeHeroHandler("ara_sk_7208", ["SK_7208"], (h, c) => {
      h.spawnTemplet("SI_SA_ALH_DESCENT_DRAGON_Stone_B", { pos: forwardPos(c, 1.3, 0.15), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], awakened: c.awakened });
    }),
    // 7209 Counter Switch
    makeHeroHandler("ara_sk_7209", ["SK_7209"], (h, c) => {
      h.spawnTemplet("Ara_TempestDance_Blade", { pos: forwardPos(c, 1.1, 0.9), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], awakened: c.awakened });
    }),
    // 7210 Dragon Stance 3: Eight Trigram Palm
    makeHeroHandler("ara_sk_7210", ["SK_7210"], (h, c) => {
      h.spawnTemplet("Ara_TempestDance_GroundImpact", { pos: forwardPos(c, 1.5, 0.85), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], awakened: c.awakened });
    }),
    // 7211 Fall
    makeHeroHandler("ara_sk_7211", ["SK_7211"], (h, c) => {
      h.spawnTemplet("SI_SA_ALH_DESCENT_DRAGON_Stone_A", { pos: forwardPos(c, 1.4, 0.15), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 7212 Tiger Stance 4: Raging Wave
    makeHeroHandler("ara_sk_7212", ["SK_7212"], (h, c) => {
      h.spawnTemplet("Ara_TempestDance_Blade", { pos: forwardPos(c, 1.5, 0.9), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 7213 Tiger Stance 3: Earth Axis
    makeHeroHandler("ara_sk_7213", ["SK_7213"], (h, c) => {
      h.spawnTemplet("Ara_TempestDance_GroundImpact", { pos: forwardPos(c, 1.2, 0.25), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
    // 7214 Wolf Stance 3: Wolf Claw
    makeHeroHandler("ara_sk_7214", ["SK_7214"], (h, c) => {
      h.spawnTemplet("SA_ARA_SHADOW_RISING_M01", { pos: forwardPos(c, 1.4, 0.9), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 7215 Life Swap
    makeHeroHandler("ara_sk_7215", ["SK_7215"], (h, c) => {
      h.spawnTemplet("SA_ARA_SHADOW_KNOT_M01", { pos: forwardPos(c, 0.0, 0.9), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], tracePlayer: true, awakened: c.awakened });
    }),
    // 7216 High Speed
    makeHeroHandler("ara_sk_7216", ["SK_7216"], (h, c) => {
      h.spawnTemplet("ARA_SA_PullingPierce_M02", { pos: forwardPos(c, 1.4, 0.95), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 7217 Mana Swap
    makeHeroHandler("ara_sk_7217", ["SK_7217"], (h, c) => {
      h.spawnTemplet("Ara_ShadowKnot_Sphere", { pos: forwardPos(c, 0.0, 0.9), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], tracePlayer: true, awakened: c.awakened });
    }),
    // 7218 Rakshasa Stance 4: Soul Escape
    makeHeroHandler("ara_sk_7218", ["SK_7218"], (h, c) => {
      h.spawnTemplet("SA_ARA_SHADOW_RISING_M04", { pos: forwardPos(c, 1.5, 0.9), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], awakened: c.awakened });
    }),
    // 7219 Repel
    makeHeroHandler("ara_sk_7219", ["SK_7219"], (h, c) => {
      h.spawnTemplet("Ara_ShadowKnot_Sphere", { pos: forwardPos(c, 0.8, 0.9), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], awakened: c.awakened });
    }),
  ];
}

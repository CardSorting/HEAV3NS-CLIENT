/**
 * Complete Rena (Wind Sneaker / Grand Archer / Night Watcher) 1st & 2nd-Job Skill FX Handlers.
 * Covers all 47 non-base Rena active PvP skills (55/55 = 100% Rena recovery).
 */
import type { SkillEffectHandler } from "../../types.ts";
import { forwardPos, makeHeroHandler } from "../heroFxCommon.ts";

export function createRenaSecondJobHandlers(): SkillEffectHandler[] {
  return [
    // Shared Common Auras (202 Tolerance Aura, 204 Blessed Aura)
    makeHeroHandler("rena_sk_202", ["SK_202"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 0.0, 0.2), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], tracePlayer: true, awakened: c.awakened });
    }),
    makeHeroHandler("rena_sk_204", ["SK_204"], (h, c) => {
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 0.0, 0.2), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], tracePlayer: true, awakened: c.awakened });
    }),
    // 3004 Crescent Kick
    makeHeroHandler("rena_sk_3004", ["SK_3004"], (h, c) => {
      h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 1.5, 0.8), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], vel: [c.tx * 7, 0, c.tz * 7], awakened: c.awakened });
    }),
    // 3005 Dive Kick Bombing
    makeHeroHandler("rena_sk_3005", ["SK_3005"], (h, c) => {
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 1.2, 0.15), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 3006 Violent Attack
    makeHeroHandler("rena_sk_3006", ["SK_3006"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 1.4, 0.7), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
      h.scheduleAt(c.pose.action_seq, 0.75, (cc) => {
        h.spawnTemplet("AeroTornado01", { pos: forwardPos(cc, 1.8, 0.15), rotY: cc.yaw, scaleMult: [1.45, 1.3, 1.45], awakened: cc.awakened });
      });
    }),
    // 3007 Sharp Fall
    makeHeroHandler("rena_sk_3007", ["SK_3007"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
        h.spawnTemplet("AeroTornado01", { pos: forwardPos(cc, 1.2, 0.15), rotY: cc.yaw, scaleMult: [1.5, 1.2, 1.5], awakened: cc.awakened });
      });
    }),
    // 3008 Airelinna - Nymph
    makeHeroHandler("rena_sk_3008", ["SK_3008"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 0.0, 0.2), rotY: c.yaw, scaleMult: [1.45, 1.2, 1.45], awakened: c.awakened });
    }),
    // 3009 Airelinna - Sylph
    makeHeroHandler("rena_sk_3009", ["SK_3009"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 0.0, 0.2), rotY: c.yaw, scaleMult: [1.55, 1.3, 1.55], awakened: c.awakened });
      h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 0.0, 0.4), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
    }),
    // 3010 Guided Arrow
    makeHeroHandler("rena_sk_3010", ["SK_3010"], (h, c) => {
      for (const [delay, hOff] of [[0.18, 1.0], [0.32, 1.2], [0.46, 0.9]] as const) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("GuidedArrow", { pos: forwardPos(cc, 1.3, hOff), rotY: cc.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [cc.tx * 12, 0, cc.tz * 12], awakened: cc.awakened });
        });
      }
    }),
    // 3011 Crazy Shot
    makeHeroHandler("rena_sk_3011", ["SK_3011"], (h, c) => {
      h.spawnTemplet("GuidedArrow", { pos: forwardPos(c, 1.6, 1.05), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 2.2, 0.3), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 3012 Wind Wall
    makeHeroHandler("rena_sk_3012", ["SK_3012"], (h, c) => {
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 1.6, 0.2), rotY: c.yaw, scaleMult: [1.35, 1.5, 1.35], awakened: c.awakened });
    }),
    // 3013 Gungnir
    makeHeroHandler("rena_sk_3013", ["SK_3013"], (h, c) => {
      h.spawnTemplet("PhoenixArrow", { pos: forwardPos(c, 2.2, 1.2), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 2.2, 0.2), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
    }),
    // 3014 Aero Strafe
    makeHeroHandler("rena_sk_3014", ["SK_3014"], (h, c) => {
      h.spawnTemplet("PhoenixArrow", { pos: forwardPos(c, 1.5, 1.15), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
    }),
    // 3015 Fatality
    makeHeroHandler("rena_sk_3015", ["SK_3015"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.4, (cc) => {
        h.spawnTemplet("PerfectStorm03", { pos: forwardPos(cc, 1.6, 0.9), rotY: cc.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: cc.awakened });
      });
    }),
    // 3016 Trapping Arrow - Buster
    makeHeroHandler("rena_sk_3016", ["SK_3016"], (h, c) => {
      h.spawnTemplet("Arrow", { pos: forwardPos(c, 1.3, 1.05), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 2.2, 0.35), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 3017 Trapping Arrow - Fungus
    makeHeroHandler("rena_sk_3017", ["SK_3017"], (h, c) => {
      h.spawnTemplet("Arrow", { pos: forwardPos(c, 1.3, 1.05), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 10, 0, c.tz * 10], awakened: c.awakened });
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 2.0, 0.25), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 3018 Call of Ruin
    makeHeroHandler("rena_sk_3018", ["SK_3018"], (h, c) => {
      h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 1.8, 0.8), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: c.awakened });
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 2.4, 0.2), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: c.awakened });
    }),
    // 3019 Karma
    makeHeroHandler("rena_sk_3019", ["SK_3019"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 2.0, 0.7), rotY: c.yaw, scaleMult: [1.65, 1.5, 1.65], vel: [c.tx * 6, 0, c.tz * 6], awakened: c.awakened });
      h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 2.2, 1.0), rotY: c.yaw, scaleMult: [1.6, 1.6, 1.6], vel: [c.tx * 6, 0, c.tz * 6], awakened: c.awakened });
    }),
    // 3020 Gliding Strike
    makeHeroHandler("rena_sk_3020", ["SK_3020"], (h, c) => {
      h.spawnTemplet("PhoenixArrow", { pos: forwardPos(c, 1.6, 1.1), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 10, -2, c.tz * 10], awakened: c.awakened });
    }),
    // 3203 Reflective Kick
    makeHeroHandler("rena_sk_3203", ["SK_3203"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 0.9, 0.9), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 3205 Siege Mode
    makeHeroHandler("rena_sk_3205", ["SK_3205"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
        h.spawnTemplet("Arrow", { pos: forwardPos(cc, 1.2, 1.0), rotY: cc.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [cc.tx * 13, 0, cc.tz * 13], awakened: cc.awakened });
      });
    }),
    // 3206 Spinning Kick
    makeHeroHandler("rena_sk_3206", ["SK_3206"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 1.0, 0.6), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 3207 Low Kick
    makeHeroHandler("rena_sk_3207", ["SK_3207"], (h, c) => {
      h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 1.0, 0.45), rotY: c.yaw, scaleMult: [0.9, 0.9, 0.9], awakened: c.awakened });
    }),
    // 3208 Middle Kick
    makeHeroHandler("rena_sk_3208", ["SK_3208"], (h, c) => {
      h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 1.05, 0.85), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 3209 Nature's Force
    makeHeroHandler("rena_sk_3209", ["SK_3209"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 0.0, 0.6), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], tracePlayer: true, awakened: c.awakened });
    }),
    // 3210 Slide Double Kick
    makeHeroHandler("rena_sk_3210", ["SK_3210"], (h, c) => {
      h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 1.2, 0.6), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
    // 3211 Assault Impact
    makeHeroHandler("rena_sk_3211", ["SK_3211"], (h, c) => {
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 1.3, 0.25), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], awakened: c.awakened });
    }),
    // 3212 Back Kick
    makeHeroHandler("rena_sk_3212", ["SK_3212"], (h, c) => {
      h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 1.0, 0.8), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 3213 High Kick
    makeHeroHandler("rena_sk_3213", ["SK_3213"], (h, c) => {
      h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 1.0, 1.15), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], awakened: c.awakened });
    }),
    // 3214 Entangle
    makeHeroHandler("rena_sk_3214", ["SK_3214"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 1.3, 0.15), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 3215 Shooting Magnum
    makeHeroHandler("rena_sk_3215", ["SK_3215"], (h, c) => {
      h.spawnTemplet("Arrow", { pos: forwardPos(c, 1.2, 1.0), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
    }),
    // 3216 Humming Wind
    makeHeroHandler("rena_sk_3216", ["SK_3216"], (h, c) => {
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 1.6, 0.2), rotY: c.yaw, scaleMult: [1.15, 1.3, 1.15], vel: [c.tx * 6, 0, c.tz * 6], awakened: c.awakened });
    }),
    // 3217 Freezing Arrow - Sting
    makeHeroHandler("rena_sk_3217", ["SK_3217"], (h, c) => {
      h.spawnTemplet("GuidedArrow", { pos: forwardPos(c, 1.2, 1.05), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
    }),
    // 3218 Freezing Arrow - Drizzle
    makeHeroHandler("rena_sk_3218", ["SK_3218"], (h, c) => {
      h.spawnTemplet("GuidedArrow", { pos: forwardPos(c, 1.2, 1.05), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
    }),
    // 3219 Arc Shot
    makeHeroHandler("rena_sk_3219", ["SK_3219"], (h, c) => {
      h.spawnTemplet("Arrow", { pos: forwardPos(c, 1.1, 1.15), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 10, 1.5, c.tz * 10], awakened: c.awakened });
    }),
    // 3220 Rapid Shot
    makeHeroHandler("rena_sk_3220", ["SK_3220"], (h, c) => {
      for (const delay of [0.15, 0.35, 0.55]) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("Arrow", { pos: forwardPos(cc, 1.1, 1.0), rotY: cc.yaw, scaleMult: [1.05, 1.05, 1.05], vel: [cc.tx * 13, 0, cc.tz * 13], awakened: cc.awakened });
        });
      }
    }),
    // 3221 Wind Blast
    makeHeroHandler("rena_sk_3221", ["SK_3221"], (h, c) => {
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 1.4, 0.4), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 8, 0, c.tz * 8], awakened: c.awakened });
    }),
    // 3222 Stigma Shot
    makeHeroHandler("rena_sk_3222", ["SK_3222"], (h, c) => {
      h.spawnTemplet("GuidedArrow", { pos: forwardPos(c, 1.2, 1.05), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
    }),
    // 3223 Evoke
    makeHeroHandler("rena_sk_3223", ["SK_3223"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 1.6, 0.6), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 3224 Binding Seed
    makeHeroHandler("rena_sk_3224", ["SK_3224"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 1.3, 0.2), rotY: c.yaw, scaleMult: [0.9, 0.9, 0.9], awakened: c.awakened });
    }),
    // 3225 Explosive Trap
    makeHeroHandler("rena_sk_3225", ["SK_3225"], (h, c) => {
      h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 1.4, 0.2), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], awakened: c.awakened });
    }),
    // 3226 Furious Engage
    makeHeroHandler("rena_sk_3226", ["SK_3226"], (h, c) => {
      h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 1.4, 0.9), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
    // 3227 Delayed Fire
    makeHeroHandler("rena_sk_3227", ["SK_3227"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 1.2, 0.5), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], awakened: c.awakened });
    }),
    // 3228 Thorn Vine Trap
    makeHeroHandler("rena_sk_3228", ["SK_3228"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 1.5, 0.2), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], awakened: c.awakened });
    }),
    // 3229 Briar Trap
    makeHeroHandler("rena_sk_3229", ["SK_3229"], (h, c) => {
      h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 1.5, 0.2), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 3230 Seeds of Wrath
    makeHeroHandler("rena_sk_3230", ["SK_3230"], (h, c) => {
      h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 1.5, 0.25), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 3231 Eldrasil's Fury
    makeHeroHandler("rena_sk_3231", ["SK_3231"], (h, c) => {
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 1.7, 0.2), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], awakened: c.awakened });
    }),
  ];
}

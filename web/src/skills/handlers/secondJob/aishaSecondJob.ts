/**
 * Complete Aisha (Elemental Master / Void Princess / Dimension Witch) 1st & 2nd-Job Skill FX Handlers.
 * Covers all 43 non-base Aisha active PvP skills (51/51 = 100% Aisha recovery).
 */
import type { SkillEffectHandler } from "../../types.ts";
import { forwardPos, makeHeroHandler } from "../heroFxCommon.ts";

export function createAishaSecondJobHandlers(): SkillEffectHandler[] {
  return [
    // Common Auras (200 Power Aura, 201 Wisdom Aura, 203 Acceleration Aura)
    makeHeroHandler("aisha_sk_200", ["SK_200"], (h, c) => {
      h.spawnTemplet("GustStorm02", { pos: forwardPos(c, 0.0, 0.25), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], tracePlayer: true, awakened: c.awakened });
    }),
    makeHeroHandler("aisha_sk_201", ["SK_201"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 0.0, 0.25), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], tracePlayer: true, awakened: c.awakened });
    }),
    makeHeroHandler("aisha_sk_203", ["SK_203"], (h, c) => {
      h.spawnTemplet("GustScrew01", { pos: forwardPos(c, 0.0, 0.25), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], tracePlayer: true, awakened: c.awakened });
    }),
    // 2003 Ice Storm
    makeHeroHandler("aisha_sk_2003", ["SK_2003"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M01", { pos: forwardPos(c, 1.8, 0.4), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
      h.spawnTemplet("GustStorm01", { pos: forwardPos(c, 1.8, 0.2), rotY: c.yaw, scaleMult: [1.35, 1.45, 1.35], awakened: c.awakened });
    }),
    // 2004 Magic Missile
    makeHeroHandler("aisha_sk_2004", ["SK_2004"], (h, c) => {
      h.spawnTemplet("FireBallBig", { pos: forwardPos(c, 1.2, 1.1), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 2005 Blizzard Shower
    makeHeroHandler("aisha_sk_2005", ["SK_2005"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M01", { pos: forwardPos(c, 2.0, 1.5), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 2.0, 0.3), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
    }),
    // 2006 Chain Lightning
    makeHeroHandler("aisha_sk_2006", ["SK_2006"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 1.6, 1.0), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 2007 Blaze Step
    makeHeroHandler("aisha_sk_2007", ["SK_2007"], (h, c) => {
      h.spawnTemplet("GustStorm01", { pos: forwardPos(c, 0.5, 0.2), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], tracePlayer: true, awakened: c.awakened });
    }),
    // 2009 Lightning Shower
    makeHeroHandler("aisha_sk_2009", ["SK_2009"], (h, c) => {
      for (const [delay, dist] of [[0.2, 1.2], [0.55, 2.4], [0.9, 3.4]] as const) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M01", { pos: forwardPos(cc, dist, 1.4), rotY: cc.yaw, scaleMult: [1.45, 1.5, 1.45], awakened: cc.awakened });
          h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(cc, dist, 0.2), rotY: cc.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: cc.awakened });
        });
      }
    }),
    // 2010 Poisonous Cloud
    makeHeroHandler("aisha_sk_2010", ["SK_2010"], (h, c) => {
      h.spawnTemplet("GustStorm02", { pos: forwardPos(c, 1.8, 0.5), rotY: c.yaw, scaleMult: [1.45, 1.2, 1.45], awakened: c.awakened });
    }),
    // 2011 Plasma Cutter
    makeHeroHandler("aisha_sk_2011", ["SK_2011"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M01", { pos: forwardPos(c, 2.2, 1.0), rotY: c.yaw, scaleMult: [1.5, 1.2, 1.5], vel: [c.tx * 8, 0, c.tz * 8], awakened: c.awakened });
    }),
    // 2012 Death Field
    makeHeroHandler("aisha_sk_2012", ["SK_2012"], (h, c) => {
      h.spawnTemplet("GustStorm02", { pos: forwardPos(c, 1.6, 0.3), rotY: c.yaw, scaleMult: [1.6, 1.35, 1.6], awakened: c.awakened });
      h.spawnTemplet("MeteoCall", { pos: forwardPos(c, 1.6, 0.7), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
    // 2013 Aging
    makeHeroHandler("aisha_sk_2013", ["SK_2013"], (h, c) => {
      h.spawnTemplet("MeteoCall", { pos: forwardPos(c, 1.8, 0.8), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 5.5, 0, c.tz * 5.5], awakened: c.awakened });
    }),
    // 2014 Phantom Breath - Dark Fall
    makeHeroHandler("aisha_sk_2014", ["SK_2014"], (h, c) => {
      h.spawnTemplet("GustStorm02", { pos: forwardPos(c, 2.0, 0.9), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [c.tx * 7, 0, c.tz * 7], awakened: c.awakened });
    }),
    // 2015 Phantom Breath - Dark Hole
    makeHeroHandler("aisha_sk_2015", ["SK_2015"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp3aA_GBH01", { pos: forwardPos(c, 2.0, 1.0), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
      h.spawnTemplet("GustStorm02", { pos: forwardPos(c, 2.0, 0.8), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 2016 Energy Spurt
    makeHeroHandler("aisha_sk_2016", ["SK_2016"], (h, c) => {
      h.spawnTemplet("GustStorm01", { pos: forwardPos(c, 0.0, 0.2), rotY: c.yaw, scaleMult: [1.55, 1.55, 1.55], awakened: c.awakened });
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 0.0, 0.6), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: c.awakened });
    }),
    // 2017 Super Nova
    makeHeroHandler("aisha_sk_2017", ["SK_2017"], (h, c) => {
      h.spawnTemplet("MeteoCall", { pos: forwardPos(c, 0.4, 1.2), rotY: c.yaw, scaleMult: [1.85, 1.85, 1.85], awakened: c.awakened });
      h.spawnTemplet("GustStorm01", { pos: forwardPos(c, 0.4, 0.3), rotY: c.yaw, scaleMult: [1.8, 1.5, 1.8], awakened: c.awakened });
    }),
    // 2018 Guillotine Press
    makeHeroHandler("aisha_sk_2018", ["SK_2018"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.65, (cc) => {
        h.spawnTemplet("MeteoCall", { pos: forwardPos(cc, 1.6, 0.3), rotY: cc.yaw, scaleMult: [1.55, 1.35, 1.55], awakened: cc.awakened });
      });
    }),
    // 2019 Magical Makeup
    makeHeroHandler("aisha_sk_2019", ["SK_2019"], (h, c) => {
      h.spawnTemplet("GustStorm02", { pos: forwardPos(c, 0.0, 0.4), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], tracePlayer: true, awakened: c.awakened });
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 0.0, 0.9), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], tracePlayer: true, awakened: c.awakened });
    }),
    // 2020 Screw Driver - Tornado
    makeHeroHandler("aisha_sk_2020", ["SK_2020"], (h, c) => {
      h.spawnTemplet("GustScrew01", { pos: forwardPos(c, 1.6, 0.8), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], vel: [c.tx * 6.5, 0, c.tz * 6.5], awakened: c.awakened });
    }),
    // 2021 Screw Driver - Driller
    makeHeroHandler("aisha_sk_2021", ["SK_2021"], (h, c) => {
      h.spawnTemplet("GustScrew01", { pos: forwardPos(c, 1.7, 0.85), rotY: c.yaw, scaleMult: [1.55, 1.35, 1.55], vel: [c.tx * 9.5, 0, c.tz * 9.5], awakened: c.awakened });
    }),
    // 2202 Teleport
    makeHeroHandler("aisha_sk_2202", ["SK_2202"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 0.0, 0.9), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 2203 Mana Shield
    makeHeroHandler("aisha_sk_2203", ["SK_2203"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 0.0, 0.9), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], tracePlayer: true, awakened: c.awakened });
    }),
    // 2206 Icicle Wave
    makeHeroHandler("aisha_sk_2206", ["SK_2206"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M01", { pos: forwardPos(c, 1.5, 0.3), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 8, 0, c.tz * 8], awakened: c.awakened });
    }),
    // 2207 Cyclone
    makeHeroHandler("aisha_sk_2207", ["SK_2207"], (h, c) => {
      h.spawnTemplet("GustScrew01", { pos: forwardPos(c, 1.4, 0.4), rotY: c.yaw, scaleMult: [1.2, 1.3, 1.2], vel: [c.tx * 4.5, 0, c.tz * 4.5], awakened: c.awakened });
    }),
    // 2208 Meditation
    makeHeroHandler("aisha_sk_2208", ["SK_2208"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 0.0, 0.5), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], tracePlayer: true, awakened: c.awakened });
    }),
    // 2209 Chain Burst
    makeHeroHandler("aisha_sk_2209", ["SK_2209"], (h, c) => {
      h.spawnTemplet("FireBallBig", { pos: forwardPos(c, 1.6, 0.7), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 2210 Statue of Glory
    makeHeroHandler("aisha_sk_2210", ["SK_2210"], (h, c) => {
      h.spawnTemplet("MeteoCall", { pos: forwardPos(c, 1.6, 0.4), rotY: c.yaw, scaleMult: [1.05, 1.25, 1.05], awakened: c.awakened });
    }),
    // 2211 Water Cannon
    makeHeroHandler("aisha_sk_2211", ["SK_2211"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 1.6, 0.9), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 2212 Shining Body
    makeHeroHandler("aisha_sk_2212", ["SK_2212"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 0.0, 0.8), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], tracePlayer: true, awakened: c.awakened });
    }),
    // 2213 Hell Stone
    makeHeroHandler("aisha_sk_2213", ["SK_2213"], (h, c) => {
      h.spawnTemplet("MeteoCall", { pos: forwardPos(c, 1.8, 0.6), rotY: c.yaw, scaleMult: [0.9, 0.9, 0.9], awakened: c.awakened });
    }),
    // 2214 Hell Drop
    makeHeroHandler("aisha_sk_2214", ["SK_2214"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
        h.spawnTemplet("MeteoCall", { pos: forwardPos(cc, 2.0, 1.3), rotY: cc.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [0, -3.5, 0], awakened: cc.awakened });
      });
    }),
    // 2215 Mana Steal
    makeHeroHandler("aisha_sk_2215", ["SK_2215"], (h, c) => {
      h.spawnTemplet("GustStorm02", { pos: forwardPos(c, 1.1, 0.9), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 2216 Petite Angkor - Time Bomb
    makeHeroHandler("aisha_sk_2216", ["SK_2216"], (h, c) => {
      h.spawnTemplet("FireBallBig", { pos: forwardPos(c, 1.4, 1.0), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 6, 0, c.tz * 6], awakened: c.awakened });
    }),
    // 2217 Petite Angkor - Heavy Stone
    makeHeroHandler("aisha_sk_2217", ["SK_2217"], (h, c) => {
      h.spawnTemplet("MeteoCall", { pos: forwardPos(c, 1.5, 1.0), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], awakened: c.awakened });
    }),
    // 2218 Shadow Body
    makeHeroHandler("aisha_sk_2218", ["SK_2218"], (h, c) => {
      h.spawnTemplet("GustStorm02", { pos: forwardPos(c, 0.0, 0.8), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], tracePlayer: true, awakened: c.awakened });
    }),
    // 2219 Vitality Drain
    makeHeroHandler("aisha_sk_2219", ["SK_2219"], (h, c) => {
      h.spawnTemplet("GustStorm01", { pos: forwardPos(c, 1.1, 0.9), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], awakened: c.awakened });
    }),
    // 2220 Energy Drain
    makeHeroHandler("aisha_sk_2220", ["SK_2220"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 1.1, 0.9), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], awakened: c.awakened });
    }),
    // 2221 Space Distortion
    makeHeroHandler("aisha_sk_2221", ["SK_2221"], (h, c) => {
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 1.4, 0.9), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
      h.spawnTemplet("GustStorm02", { pos: forwardPos(c, 1.4, 0.9), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 2222 Energetic Body
    makeHeroHandler("aisha_sk_2222", ["SK_2222"], (h, c) => {
      h.spawnTemplet("GustScrew01", { pos: forwardPos(c, 0.0, 0.8), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], tracePlayer: true, awakened: c.awakened });
    }),
    // 2223 Heavy Press
    makeHeroHandler("aisha_sk_2223", ["SK_2223"], (h, c) => {
      h.spawnTemplet("MeteoCall", { pos: forwardPos(c, 1.5, 0.4), rotY: c.yaw, scaleMult: [1.3, 1.2, 1.3], awakened: c.awakened });
    }),
    // 2224 Impact Hammer
    makeHeroHandler("aisha_sk_2224", ["SK_2224"], (h, c) => {
      h.spawnTemplet("GustStorm01", { pos: forwardPos(c, 1.5, 0.7), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 2225 Worm Hole
    makeHeroHandler("aisha_sk_2225", ["SK_2225"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp3aA_GBH01", { pos: forwardPos(c, 1.8, 0.95), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
      h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 1.8, 0.95), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
  ];
}

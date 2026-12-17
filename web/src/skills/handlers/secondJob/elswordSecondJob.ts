/**
 * Complete Elsword (Lord Knight / Rune Slayer / Infinity Sword) 1st & 2nd-Job Skill FX Handlers.
 * Covers all 40 non-base Elsword active PvP skills (48/48 = 100% Elsword recovery).
 */
import type { SkillEffectHandler } from "../../types.ts";
import { forwardPos, makeHeroHandler } from "../heroFxCommon.ts";

export function createElswordSecondJobHandlers(): SkillEffectHandler[] {
  return [
    // 1003 Triple Geyser
    makeHeroHandler("elsword_sk_1003", ["SK_1003"], (h, c) => {
      for (const [delay, dist, sc] of [[0.15, 1.3, 1.15], [0.42, 2.5, 1.3], [0.7, 3.8, 1.45]] as const) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet(cc.awakened ? "FlameGeyserHyper" : "FlameGeyser", { pos: forwardPos(cc, dist, 0.1), rotY: cc.yaw, scaleMult: [sc, sc, sc], awakened: cc.awakened });
          h.spawnTemplet("FlameGeyserLand", { pos: forwardPos(cc, dist, 0.05), rotY: cc.yaw, scaleMult: [sc, 1, sc], awakened: cc.awakened });
        });
      }
    }),
    // 1004 Spiral Blast
    makeHeroHandler("elsword_sk_1004", ["SK_1004"], (h, c) => {
      h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M02", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], vel: [c.tx * 7, 0, c.tz * 7], awakened: c.awakened });
      h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M08", { pos: forwardPos(c, 1.6, 1.0), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 7, 0, c.tz * 7], awakened: c.awakened });
    }),
    // 1006 Double Slash
    makeHeroHandler("elsword_sk_1006", ["SK_1006"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Double_Slash_Mesh01", { pos: forwardPos(c, 1.6, 1.0), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
      h.scheduleAt(c.pose.action_seq, 0.55, (cc) => {
        h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M02", { pos: forwardPos(cc, 2.3, 0.9), rotY: cc.yaw, scaleMult: [1.6, 1.6, 1.6], awakened: cc.awakened });
      });
    }),
    // 1007 Windmill
    makeHeroHandler("elsword_sk_1007", ["SK_1007"], (h, c) => {
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 0.0, 0.2), rotY: c.yaw, scaleMult: [1.3, 1.05, 1.3], tracePlayer: true, awakened: c.awakened });
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", { pos: forwardPos(c, 0.0, 0.9), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], spinY: 10, tracePlayer: true, awakened: c.awakened });
    }),
    // 1008 Sandstorm
    makeHeroHandler("elsword_sk_1008", ["SK_1008"], (h, c) => {
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 1.8, 0.2), rotY: c.yaw, scaleMult: [1.25, 1.35, 1.25], vel: [c.tx * 4.5, 0, c.tz * 4.5], awakened: c.awakened });
    }),
    // 1010 Rising Wave
    makeHeroHandler("elsword_sk_1010", ["SK_1010"], (h, c) => {
      h.spawnTemplet("Elsword_MagicKnight_RisingSlash01_Mesh", { pos: forwardPos(c, 1.2, 0.2), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
      h.scheduleAt(c.pose.action_seq, 0.35, (cc) => {
        h.spawnTemplet(cc.awakened ? "Elsword_MagicKnight_RisingSlash04_Mesh_HYPER" : "Elsword_MagicKnight_RisingSlash04_Mesh", { pos: forwardPos(cc, 2.4, 0.2), rotY: cc.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: cc.awakened });
      });
    }),
    // 1011 Sword Fire
    makeHeroHandler("elsword_sk_1011", ["SK_1011"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", { pos: forwardPos(c, 1.2, 0.15), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
      h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", { pos: forwardPos(c, 1.2, 0.4), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 1012 Phoenix Talon
    makeHeroHandler("elsword_sk_1012", ["SK_1012"], (h, c) => {
      h.spawnTemplet("PhoenixArrow", { pos: forwardPos(c, 1.4, 1.1), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
    }),
    // 1013 Storm Blade
    makeHeroHandler("elsword_sk_1013", ["SK_1013"], (h, c) => {
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 1.8, 0.2), rotY: c.yaw, scaleMult: [1.65, 1.8, 1.65], awakened: c.awakened });
      h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
        h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", { pos: forwardPos(cc, 1.8, 1.1), rotY: cc.yaw, scaleMult: [1.7, 1.7, 1.7], spinY: 12, awakened: cc.awakened });
      });
    }),
    // 1014 Luna Blade
    makeHeroHandler("elsword_sk_1014", ["SK_1014"], (h, c) => {
      h.spawnTemplet(c.awakened ? "ElswordMagnumBladeHyper" : "ElswordMagnumBlade", { pos: forwardPos(c, 1.7, 1.0), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
      h.spawnTemplet("Elsword_Sword_Wave_Slash_M01", { pos: forwardPos(c, 1.9, 1.0), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], vel: [c.tx * 7, 0, c.tz * 7], awakened: c.awakened });
    }),
    // 1015 Final Strike
    makeHeroHandler("elsword_sk_1015", ["SK_1015"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Double_Slash_Mesh01", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.65, 1.65, 1.65], awakened: c.awakened });
      h.scheduleAt(c.pose.action_seq, 0.7, (cc) => {
        h.spawnTemplet("SA_EL_POWER_BURSTER_M02", { pos: forwardPos(cc, 2.3, 0.6), rotY: cc.yaw, scaleMult: [1.7, 1.7, 1.7], awakened: cc.awakened });
      });
    }),
    // 1016 Phantom Sword
    makeHeroHandler("elsword_sk_1016", ["SK_1016"], (h, c) => {
      h.spawnTemplet("ArmagedonBlade", { pos: forwardPos(c, 1.2, 0.9), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], awakened: c.awakened });
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", { pos: forwardPos(c, 1.5, 1.0), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
    }),
    // 1017 Maelstrom Rage
    makeHeroHandler("elsword_sk_1017", ["SK_1017"], (h, c) => {
      h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 2.0, 0.2), rotY: c.yaw, scaleMult: [1.5, 1.45, 1.5], awakened: c.awakened });
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", { pos: forwardPos(c, 2.0, 1.0), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], spinY: 11, awakened: c.awakened });
    }),
    // 1018 Sword Fall
    makeHeroHandler("elsword_sk_1018", ["SK_1018"], (h, c) => {
      for (const [delay, dist] of [[0.2, 1.5], [0.45, 2.5], [0.7, 3.5]] as const) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("Elsword_MagicKnight_RisingSlash04_Mesh", { pos: forwardPos(cc, dist, 0.25), rotY: cc.yaw, scaleMult: [1.25, 1.35, 1.25], awakened: cc.awakened });
        });
      }
    }),
    // 1019 Rage Cutter
    makeHeroHandler("elsword_sk_1019", ["SK_1019"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", { pos: forwardPos(c, 1.5, 0.9), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
    }),
    // 1202 Counter Attack
    makeHeroHandler("elsword_sk_1202", ["SK_1202"], (h, c) => {
      h.spawnTemplet("MegaSlash", { pos: forwardPos(c, 1.1, 0.95), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], awakened: c.awakened });
    }),
    // 1203 Iron Body
    makeHeroHandler("elsword_sk_1203", ["SK_1203"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", { pos: forwardPos(c, 0.0, 0.15), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], tracePlayer: true, awakened: c.awakened });
    }),
    // 1205 Roll
    makeHeroHandler("elsword_sk_1205", ["SK_1205"], (h, c) => {
      h.spawnTemplet("MegaSlashBackDust", { pos: forwardPos(c, 0.2, 0.12), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 1206 Sword Wave
    makeHeroHandler("elsword_sk_1206", ["SK_1206"], (h, c) => {
      h.spawnTemplet("Elsword_Sword_Wave_Slash_M01", { pos: forwardPos(c, 1.3, 0.95), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
      h.spawnTemplet("Elsword_Sword_Wave_Slash_M02", { pos: forwardPos(c, 1.3, 0.95), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 1207 Block
    makeHeroHandler("elsword_sk_1207", ["SK_1207"], (h, c) => {
      h.spawnTemplet("MegaSlashBackDust", { pos: forwardPos(c, 0.6, 0.9), rotY: c.yaw, scaleMult: [0.9, 0.9, 0.9], awakened: c.awakened });
    }),
    // 1208 Air Slash
    makeHeroHandler("elsword_sk_1208", ["SK_1208"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", { pos: forwardPos(c, 1.2, 1.2), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 1209 Armor Break
    makeHeroHandler("elsword_sk_1209", ["SK_1209"], (h, c) => {
      h.spawnTemplet("FatalFury01", { pos: forwardPos(c, 1.3, 0.95), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 1210 Weapon Break
    makeHeroHandler("elsword_sk_1210", ["SK_1210"], (h, c) => {
      h.spawnTemplet("MegaSlash", { pos: forwardPos(c, 1.3, 0.95), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
    // 1211 Sonic Blade
    makeHeroHandler("elsword_sk_1211", ["SK_1211"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 1212 Rolling Smash
    makeHeroHandler("elsword_sk_1212", ["SK_1212"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", { pos: forwardPos(c, 1.0, 0.85), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], tracePlayer: true, awakened: c.awakened });
    }),
    // 1213 Impact Smash
    makeHeroHandler("elsword_sk_1213", ["SK_1213"], (h, c) => {
      h.spawnTemplet("FlameGeyserLand", { pos: forwardPos(c, 1.4, 0.1), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
      h.spawnTemplet("MegaSlash", { pos: forwardPos(c, 1.4, 0.85), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 1214 Explosive Fist
    makeHeroHandler("elsword_sk_1214", ["SK_1214"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", { pos: forwardPos(c, 1.2, 0.9), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], awakened: c.awakened });
    }),
    // 1215 Wind Blade
    makeHeroHandler("elsword_sk_1215", ["SK_1215"], (h, c) => {
      h.spawnTemplet("Elsword_Sword_Wave_Slash_M02", { pos: forwardPos(c, 1.5, 1.0), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 10, 0, c.tz * 10], awakened: c.awakened });
    }),
    // 1216 Splash Explosion
    makeHeroHandler("elsword_sk_1216", ["SK_1216"], (h, c) => {
      h.spawnTemplet("SA_EL_POWER_BURSTER_M02", { pos: forwardPos(c, 1.4, 0.7), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
    // 1217 Sword Enchant
    makeHeroHandler("elsword_sk_1217", ["SK_1217"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", { pos: forwardPos(c, 0.3, 0.2), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], awakened: c.awakened });
    }),
    // 1218 Critical Sword
    makeHeroHandler("elsword_sk_1218", ["SK_1218"], (h, c) => {
      h.spawnTemplet("ArmagedonBlade", { pos: forwardPos(c, 0.5, 0.9), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 1219 Fire Rune
    makeHeroHandler("elsword_sk_1219", ["SK_1219"], (h, c) => {
      h.spawnTemplet("FireBallBig", { pos: forwardPos(c, 1.2, 1.0), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 1220 Ice Rune
    makeHeroHandler("elsword_sk_1220", ["SK_1220"], (h, c) => {
      h.spawnTemplet("Elsword_Sword_Wave_Slash_M01", { pos: forwardPos(c, 1.2, 1.0), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 1221 Crescent Cut
    makeHeroHandler("elsword_sk_1221", ["SK_1221"], (h, c) => {
      h.spawnTemplet("Elsword_Sword_Wave_Slash_M01", { pos: forwardPos(c, 1.5, 1.0), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
      h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
        h.spawnTemplet("Elsword_Sword_Wave_Slash_M02", { pos: forwardPos(cc, 1.6, 1.0), rotY: cc.yaw, scaleMult: [1.45, 1.45, 1.45], vel: [cc.tx * 11, 0, cc.tz * 11], awakened: cc.awakened });
      });
    }),
    // 1222 Sword Shield
    makeHeroHandler("elsword_sk_1222", ["SK_1222"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", { pos: forwardPos(c, 0.0, 0.95), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], spinY: 8, tracePlayer: true, awakened: c.awakened });
    }),
    // 1223 Harsh Chaser
    makeHeroHandler("elsword_sk_1223", ["SK_1223"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
    }),
    // 1224 Piercing Sword
    makeHeroHandler("elsword_sk_1224", ["SK_1224"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", { pos: forwardPos(c, 1.5, 1.0), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 10, 0, c.tz * 10], awakened: c.awakened });
    }),
    // 1225 Sword Blasting
    makeHeroHandler("elsword_sk_1225", ["SK_1225"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", { pos: forwardPos(c, 1.6, 1.0), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], vel: [c.tx * 8, 0, c.tz * 8], awakened: c.awakened });
      h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M08", { pos: forwardPos(c, 1.9, 0.9), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 1226 Mirage Sting
    makeHeroHandler("elsword_sk_1226", ["SK_1226"], (h, c) => {
      h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", { pos: forwardPos(c, 1.4, 1.0), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 10, 0, c.tz * 10], awakened: c.awakened });
    }),
    // 1227 Fatal Slap
    makeHeroHandler("elsword_sk_1227", ["SK_1227"], (h, c) => {
      h.spawnTemplet("FatalFury01", { pos: forwardPos(c, 1.1, 1.0), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], awakened: c.awakened });
    }),
  ];
}

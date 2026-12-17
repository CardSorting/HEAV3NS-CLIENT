/**
 * Complete Eve (Code: Nemesis / Code: Empress / Battle Seraph) 1st & 2nd-Job Skill FX Handlers.
 * Covers all 41 non-base Eve active PvP skills (49/49 = 100% Eve recovery).
 */
import type { SkillEffectHandler } from "../../types.ts";
import { forwardPos, makeHeroHandler } from "../heroFxCommon.ts";

export function createEveSecondJobHandlers(): SkillEffectHandler[] {
  return [
    // Common Auras (205 Success Aura, 206 Destruction Aura)
    makeHeroHandler("eve_sk_205", ["SK_205"], (h, c) => {
      h.spawnTemplet("Lightning01_Nasod_Watch", { pos: forwardPos(c, 0.0, 0.8), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], tracePlayer: true, awakened: c.awakened });
    }),
    makeHeroHandler("eve_sk_206", ["SK_206"], (h, c) => {
      h.spawnTemplet("Lightning02_Nasod_Watch", { pos: forwardPos(c, 0.0, 0.8), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], tracePlayer: true, awakened: c.awakened });
    }),
    // 5004 Explosion Impact
    makeHeroHandler("eve_sk_5004", ["SK_5004"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger01", { pos: forwardPos(c, 1.8, 0.95), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
      h.scheduleAt(c.pose.action_seq, 0.55, (cc) => {
        h.spawnTemplet("Mesh_Eve_Sp3aA_GBH02", { pos: forwardPos(cc, 2.2, 0.9), rotY: cc.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: cc.awakened });
      });
    }),
    // 5005 Queen's Throne
    makeHeroHandler("eve_sk_5005", ["SK_5005"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp1aA_IllusionStrike01", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], tracePlayer: true, awakened: c.awakened });
      h.spawnTemplet("Lightning03_Nasod_Watch", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], tracePlayer: true, awakened: c.awakened });
    }),
    // 5006 Junk Break
    makeHeroHandler("eve_sk_5006", ["SK_5006"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger01", { pos: forwardPos(c, 1.8, 0.95), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
      h.scheduleAt(c.pose.action_seq, 0.4, (cc) => {
        h.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger02", { pos: forwardPos(cc, 2.2, 0.95), rotY: cc.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: cc.awakened });
      });
    }),
    // 5007 Iron Scraps
    makeHeroHandler("eve_sk_5007", ["SK_5007"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp1aA_IllusionStrike01", { pos: forwardPos(c, 0.4, 1.05), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
    }),
    // 5008 Atomic Shield
    makeHeroHandler("eve_sk_5008", ["SK_5008"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp3aA_GBH01", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: c.awakened });
      h.spawnTemplet("Lightning01_Nasod_Watch", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
    }),
    // 5009 Assault Spear - Judgement
    makeHeroHandler("eve_sk_5009", ["SK_5009"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger01", { pos: forwardPos(c, 1.9, 1.2), rotY: c.yaw, scaleMult: [1.55, 1.55, 1.55], vel: [c.tx * 8, -1.5, c.tz * 8], awakened: c.awakened });
      h.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger02", { pos: forwardPos(c, 2.2, 0.8), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
    }),
    // 5010 Sonic Wave
    makeHeroHandler("eve_sk_5010", ["SK_5010"], (h, c) => {
      h.spawnTemplet("Eve_Summon_Blader", { pos: forwardPos(c, 1.1, 0.0), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], lifetimeOverride: 1.5, awakened: c.awakened });
      h.spawnTemplet("Eve_Guardian_BladeWave01", { pos: forwardPos(c, 1.5, 0.9), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 5011 Genocide Ripper
    makeHeroHandler("eve_sk_5011", ["SK_5011"], (h, c) => {
      h.spawnTemplet("Eve_Summon_Blader", { pos: forwardPos(c, 1.3, 0.0), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], lifetimeOverride: 1.9, awakened: c.awakened });
      h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
        h.spawnTemplet("Mesh_Eve_ComboZ5Down_Blade01", { pos: forwardPos(cc, 2.0, 0.95), rotY: cc.yaw, scaleMult: [1.55, 1.55, 1.55], awakened: cc.awakened });
        h.spawnTemplet("Mesh_Eve_ComboZ5Down_Blade02", { pos: forwardPos(cc, 2.4, 0.95), rotY: cc.yaw, scaleMult: [1.55, 1.55, 1.55], awakened: cc.awakened });
      });
    }),
    // 5012 Heaven's Fist - Pressure
    makeHeroHandler("eve_sk_5012", ["SK_5012"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.35, (cc) => {
        h.spawnTemplet("Nasod_Element_Fire_PerfectStorm01", { pos: forwardPos(cc, 2.0, 0.15), rotY: cc.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: cc.awakened });
        h.spawnTemplet("Eve_Guardian_BladeWave01", { pos: forwardPos(cc, 2.0, 0.35), rotY: cc.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: cc.awakened });
      });
    }),
    // 5013 Heaven's Fist - Sweeper
    makeHeroHandler("eve_sk_5013", ["SK_5013"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.35, (cc) => {
        h.spawnTemplet("Nasod_Element_Fire_PerfectStorm01", { pos: forwardPos(cc, 2.2, 0.2), rotY: cc.yaw, scaleMult: [1.55, 1.4, 1.55], vel: [cc.tx * 7, 0, cc.tz * 7], awakened: cc.awakened });
      });
    }),
    // 5014 Space Wrench
    makeHeroHandler("eve_sk_5014", ["SK_5014"], (h, c) => {
      h.spawnTemplet("Eve_Guardian_BladeWave01", { pos: forwardPos(c, 1.6, 0.95), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], vel: [c.tx * 7.5, 0, c.tz * 7.5], awakened: c.awakened });
    }),
    // 5015 Assault Spear - Buster
    makeHeroHandler("eve_sk_5015", ["SK_5015"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger01", { pos: forwardPos(c, 1.8, 1.15), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], vel: [c.tx * 8, -1.5, c.tz * 8], awakened: c.awakened });
    }),
    // 5016 Particle Ray
    makeHeroHandler("eve_sk_5016", ["SK_5016"], (h, c) => {
      h.spawnTemplet("Wally_9th_RampageLaser01_Mesh", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
    // 5017 Sweep Rolling - Over Charge
    makeHeroHandler("eve_sk_5017", ["SK_5017"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_AttackX3_Triangle01", { pos: forwardPos(c, 1.4, 1.0), rotY: c.yaw, scaleMult: [1.55, 1.55, 1.55], vel: [c.tx * 7.5, 0, c.tz * 7.5], awakened: c.awakened });
    }),
    // 5018 Sweep Rolling - Tri-Vulcan
    makeHeroHandler("eve_sk_5018", ["SK_5018"], (h, c) => {
      for (const delay of [0.2, 0.5, 0.8]) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("Mesh_Eve_AttackX3_Triangle01", { pos: forwardPos(cc, 1.4, 1.0), rotY: cc.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [cc.tx * 9, 0, cc.tz * 9], awakened: cc.awakened });
        });
      }
    }),
    // 5019 Photon Flare
    makeHeroHandler("eve_sk_5019", ["SK_5019"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp3aA_GBH01", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
      h.spawnTemplet("Lightning01_Nasod_Watch", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
    }),
    // 5020 Giga Stream
    makeHeroHandler("eve_sk_5020", ["SK_5020"], (h, c) => {
      h.spawnTemplet("Wally_9th_RampageLaser01_Mesh", { pos: forwardPos(c, 2.0, 1.0), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
      h.spawnTemplet("Lightning03_Nasod_Watch", { pos: forwardPos(c, 1.2, 1.0), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 5021 Thousand Star
    makeHeroHandler("eve_sk_5021", ["SK_5021"], (h, c) => {
      h.spawnTemplet("Eve_ElectronBall_Small", { pos: forwardPos(c, 0.6, 1.4), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
      h.spawnTemplet("Lightning02_Nasod_Watch", { pos: forwardPos(c, 0.4, 1.3), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], tracePlayer: true, awakened: c.awakened });
    }),
    // 5022 Energy Needles
    makeHeroHandler("eve_sk_5022", ["SK_5022"], (h, c) => {
      h.spawnTemplet("Eve_ElectronBall_Small", { pos: forwardPos(c, 1.1, 1.1), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
      h.spawnTemplet("Lightning02_Nasod_Watch", { pos: forwardPos(c, 0.9, 1.1), rotY: c.yaw, scaleMult: [0.9, 0.9, 0.9], awakened: c.awakened });
    }),
    // 5023 Energetic Heart
    makeHeroHandler("eve_sk_5023", ["SK_5023"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp3aA_GBH03", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], tracePlayer: true, awakened: c.awakened });
      h.spawnTemplet("Lightning03_Nasod_Watch", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], tracePlayer: true, awakened: c.awakened });
    }),
    // 5024 Linear Divider
    makeHeroHandler("eve_sk_5024", ["SK_5024"], (h, c) => {
      h.spawnTemplet("Wally_9th_RampageLaser01_Mesh", { pos: forwardPos(c, 2.0, 1.0), rotY: c.yaw, scaleMult: [1.45, 1.35, 1.45], awakened: c.awakened });
    }),
    // 5202 Cloaking
    makeHeroHandler("eve_sk_5202", ["SK_5202"], (h, c) => {
      h.spawnTemplet("Lightning01_Nasod_Watch", { pos: forwardPos(c, 0.0, 0.95), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 5203 Mana Conversion
    makeHeroHandler("eve_sk_5203", ["SK_5203"], (h, c) => {
      h.spawnTemplet("Lightning02_Nasod_Watch", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], tracePlayer: true, awakened: c.awakened });
    }),
    // 5205 Illusion Ray
    makeHeroHandler("eve_sk_5205", ["SK_5205"], (h, c) => {
      h.spawnTemplet("Wally_9th_RampageLaser01_Mesh", { pos: forwardPos(c, 1.5, 1.0), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 5206 Tesla Shock
    makeHeroHandler("eve_sk_5206", ["SK_5206"], (h, c) => {
      h.spawnTemplet("Lightning01_Nasod_Watch", { pos: forwardPos(c, 0.0, 0.95), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
      h.spawnTemplet("Lightning03_Nasod_Watch", { pos: forwardPos(c, 0.0, 0.95), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 5208 Hornet Sting - Explosion
    makeHeroHandler("eve_sk_5208", ["SK_5208"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp1aA_IllusionStrike01", { pos: forwardPos(c, 1.4, 1.0), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 5209 Hornet Sting - Swift Charge
    makeHeroHandler("eve_sk_5209", ["SK_5209"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp1aA_IllusionStrike01", { pos: forwardPos(c, 1.4, 1.0), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
    }),
    // 5210 Metal Dust Aura
    makeHeroHandler("eve_sk_5210", ["SK_5210"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_DashAttackZ_Blade01", { pos: forwardPos(c, 0.0, 0.95), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], spinY: 9, tracePlayer: true, awakened: c.awakened });
    }),
    // 5211 Atomic Blaster - Plasma Gun
    makeHeroHandler("eve_sk_5211", ["SK_5211"], (h, c) => {
      h.spawnTemplet("Wally_9th_RampageLaser01_Mesh", { pos: forwardPos(c, 1.7, 1.0), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 5212 Atomic Blaster - Sonic Gun
    makeHeroHandler("eve_sk_5212", ["SK_5212"], (h, c) => {
      h.spawnTemplet("Wally_9th_RampageLaser01_Mesh", { pos: forwardPos(c, 1.7, 1.0), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], awakened: c.awakened });
    }),
    // 5213 Spear Burst
    makeHeroHandler("eve_sk_5213", ["SK_5213"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_Sp1aA_IllusionStrike01", { pos: forwardPos(c, 1.2, 0.6), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
    // 5214 Surface Cutting
    makeHeroHandler("eve_sk_5214", ["SK_5214"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_DashAttackZ_Blade01", { pos: forwardPos(c, 1.4, 0.95), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 5215 Oberon Guard
    makeHeroHandler("eve_sk_5215", ["SK_5215"], (h, c) => {
      h.spawnTemplet("Eve_Summon_Blader", { pos: forwardPos(c, 1.1, 0.0), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], lifetimeOverride: 1.45, awakened: c.awakened });
      h.spawnTemplet("Mesh_Eve_DashAttackZ_Blade01", { pos: forwardPos(c, 1.45, 0.95), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 5216 Spit Fire - Flush
    makeHeroHandler("eve_sk_5216", ["SK_5216"], (h, c) => {
      h.spawnTemplet("Eve_ElectronBall_Small", { pos: forwardPos(c, 1.1, 1.05), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 10, 0, c.tz * 10], awakened: c.awakened });
    }),
    // 5217 Spit Fire - Grenade
    makeHeroHandler("eve_sk_5217", ["SK_5217"], (h, c) => {
      h.spawnTemplet("Eve_ElectronBall_Mega", { pos: forwardPos(c, 1.1, 1.05), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 5218 Electronic Field
    makeHeroHandler("eve_sk_5218", ["SK_5218"], (h, c) => {
      h.spawnTemplet("Lightning01_Nasod_Watch", { pos: forwardPos(c, 0.0, 0.95), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
      h.spawnTemplet("Lightning02_Nasod_Watch", { pos: forwardPos(c, 0.0, 0.95), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 5219 El Crystal Spectrum
    makeHeroHandler("eve_sk_5219", ["SK_5219"], (h, c) => {
      h.spawnTemplet("Mesh_Eve_AttackX3_Triangle01", { pos: forwardPos(c, 1.1, 1.0), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], tracePlayer: true, awakened: c.awakened });
    }),
    // 5220 Taser Pilum
    makeHeroHandler("eve_sk_5220", ["SK_5220"], (h, c) => {
      h.spawnTemplet("Eve_ElectronBall_Mega", { pos: forwardPos(c, 1.2, 1.0), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
    }),
    // 5221 Kugel Blitz
    makeHeroHandler("eve_sk_5221", ["SK_5221"], (h, c) => {
      h.spawnTemplet("Eve_ElectronBall_Mega", { pos: forwardPos(c, 1.2, 1.0), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 6.5, 0, c.tz * 6.5], awakened: c.awakened });
      h.spawnTemplet("Lightning02_Nasod_Watch", { pos: forwardPos(c, 1.2, 1.0), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], vel: [c.tx * 6.5, 0, c.tz * 6.5], awakened: c.awakened });
    }),
  ];
}

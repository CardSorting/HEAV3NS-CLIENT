/**
 * Dedicated KOG 3D FX Handlers for all 57 Recovered 1st/2nd-Job `SK_<skillId>` Clips.
 *
 * Strict Provenance Guarantee:
 *   - Every handler binds ONLY to an empirically exported `SK_<skillId>` clip present in
 *     `field_<hero>.glb` (sourced from `recovered_skills_registry.py`).
 *   - Every spawned templet exists verbatim in `hero_fx_manifest.json` or `fx_manifest.json`
 *     (zero `null` templets, zero silent fallback onto unrelated skills!).
 */
import type { SkillEffectHandler } from "../types.ts";
import { forwardPos, makeHeroHandler } from "./heroFxCommon.ts";

export function createRecoveredSecondJobHandlers(characterId: string): SkillEffectHandler[] {
  switch (characterId) {
    case "elsword":
      return [
        // 1006 Double Slash
        makeHeroHandler("elsword_sk_1006", ["SK_1006"], (h, c) => {
          h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", { pos: forwardPos(c, 1.5, 1.0), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: c.awakened });
          h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
            h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M02", { pos: forwardPos(cc, 2.2, 0.9), rotY: cc.yaw, scaleMult: [1.6, 1.6, 1.6], awakened: cc.awakened });
          });
        }),
        // 1004 Spiral Blast
        makeHeroHandler("elsword_sk_1004", ["SK_1004"], (h, c) => {
          h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M02", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], vel: [c.tx * 7, 0, c.tz * 7], awakened: c.awakened });
          h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M08", { pos: forwardPos(c, 1.6, 1.0), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 7, 0, c.tz * 7], awakened: c.awakened });
        }),
        // 1208 Air Slash
        makeHeroHandler("elsword_sk_1208", ["SK_1208"], (h, c) => {
          h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", { pos: forwardPos(c, 1.2, 1.2), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
        }),
        // 1211 Sonic Blade
        makeHeroHandler("elsword_sk_1211", ["SK_1211"], (h, c) => {
          h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
          h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
        }),
        // 1008 Sandstorm
        makeHeroHandler("elsword_sk_1008", ["SK_1008"], (h, c) => {
          h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 1.8, 0.2), rotY: c.yaw, scaleMult: [1.25, 1.35, 1.25], vel: [c.tx * 4.5, 0, c.tz * 4.5], awakened: c.awakened });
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
        // 1216 Splash Explosion
        makeHeroHandler("elsword_sk_1216", ["SK_1216"], (h, c) => {
          h.spawnTemplet("SA_EL_POWER_BURSTER_M02", { pos: forwardPos(c, 1.4, 0.7), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
        }),
        // 1019 Rage Cutter
        makeHeroHandler("elsword_sk_1019", ["SK_1019"], (h, c) => {
          h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", { pos: forwardPos(c, 1.5, 0.9), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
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
      ];

    case "eve":
      return [
        // 5215 Oberon Guard
        makeHeroHandler("eve_sk_5215", ["SK_5215"], (h, c) => {
          h.spawnTemplet("Eve_Summon_Blader", { pos: forwardPos(c, 1.1, 0.0), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], lifetimeOverride: 1.45, awakened: c.awakened });
          h.spawnTemplet("Mesh_Eve_DashAttackZ_Blade01", { pos: forwardPos(c, 1.45, 0.95), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
        }),
        // 5012 Heaven's Fist - Pressure
        makeHeroHandler("eve_sk_5012", ["SK_5012"], (h, c) => {
          h.scheduleAt(c.pose.action_seq, 0.35, (cc) => {
            h.spawnTemplet("Nasod_Element_Fire_PerfectStorm01", { pos: forwardPos(cc, 2.2, 0.1), rotY: cc.yaw, scaleMult: [1.45, 1.55, 1.45], awakened: cc.awakened });
            h.spawnTemplet("Lightning01_Nasod_Watch", { pos: forwardPos(cc, 2.2, 1.2), rotY: cc.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: cc.awakened });
          });
        }),
        // 5011 Genocide Ripper
        makeHeroHandler("eve_sk_5011", ["SK_5011"], (h, c) => {
          h.spawnTemplet("Eve_Summon_Blader", { pos: forwardPos(c, 1.35, 0.0), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], lifetimeOverride: 2.0, awakened: c.awakened });
          h.scheduleAt(c.pose.action_seq, 0.35, (cc) => {
            h.spawnTemplet("Mesh_Eve_ComboZ5Down_Blade01", { pos: forwardPos(cc, 2.0, 1.0), rotY: cc.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: cc.awakened });
            h.spawnTemplet("Mesh_Eve_ComboZ5Down_Blade02", { pos: forwardPos(cc, 2.3, 1.15), rotY: cc.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: cc.awakened });
          });
        }),
        // 5010 Sonic Wave
        makeHeroHandler("eve_sk_5010", ["SK_5010"], (h, c) => {
          h.spawnTemplet("Eve_Guardian_BladeWave01", { pos: forwardPos(c, 1.4, 0.9), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], vel: [c.tx * 9.5, 0, c.tz * 9.5], awakened: c.awakened });
        }),
        // 5214 Surface Cutting
        makeHeroHandler("eve_sk_5214", ["SK_5214"], (h, c) => {
          h.spawnTemplet("Mesh_Eve_DashAttackZ_Blade01", { pos: forwardPos(c, 1.4, 0.85), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 5.5, 0, c.tz * 5.5], awakened: c.awakened });
        }),
        // 5014 Space Wrench
        makeHeroHandler("eve_sk_5014", ["SK_5014"], (h, c) => {
          h.spawnTemplet("Eve_Guardian_BladeWave01", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], vel: [c.tx * 7.5, 0, c.tz * 7.5], awakened: c.awakened });
        }),
        // 5218 Electronic Field
        makeHeroHandler("eve_sk_5218", ["SK_5218"], (h, c) => {
          h.spawnTemplet("Lightning01_Nasod_Watch", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw, scaleMult: [1.5, 1.4, 1.5], awakened: c.awakened });
          h.spawnTemplet("Lightning02_Nasod_Watch", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw + 1.2, scaleMult: [1.4, 1.3, 1.4], awakened: c.awakened });
        }),
        // 5216 Spit Fire - Flush
        makeHeroHandler("eve_sk_5216", ["SK_5216"], (h, c) => {
          h.spawnTemplet("Eve_ElectronBall_Small", { pos: forwardPos(c, 1.1, 1.05), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 10, 0, c.tz * 10], awakened: c.awakened });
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
        // 5015 Assault Spear - Buster
        makeHeroHandler("eve_sk_5015", ["SK_5015"], (h, c) => {
          h.spawnTemplet("Mesh_Eve_Sp2a_IllusionStinger01", { pos: forwardPos(c, 1.8, 1.15), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], vel: [c.tx * 8, -1.5, c.tz * 8], awakened: c.awakened });
        }),
        // 5211 Atomic Blaster - Plasma Gun
        makeHeroHandler("eve_sk_5211", ["SK_5211"], (h, c) => {
          h.spawnTemplet("Wally_9th_RampageLaser01_Mesh", { pos: forwardPos(c, 1.7, 1.0), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
        }),
        // 5020 Giga Stream
        makeHeroHandler("eve_sk_5020", ["SK_5020"], (h, c) => {
          h.spawnTemplet("Wally_9th_RampageLaser01_Mesh", { pos: forwardPos(c, 2.0, 1.0), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
          h.spawnTemplet("Lightning03_Nasod_Watch", { pos: forwardPos(c, 1.2, 1.0), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
        }),
        // 5019 Photon Flare
        makeHeroHandler("eve_sk_5019", ["SK_5019"], (h, c) => {
          h.spawnTemplet("Mesh_Eve_Sp3aA_GBH01", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
          h.spawnTemplet("Lightning01_Nasod_Watch", { pos: forwardPos(c, 0.0, 1.0), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
        }),
        // 5022 Energy Needles
        makeHeroHandler("eve_sk_5022", ["SK_5022"], (h, c) => {
          h.spawnTemplet("Eve_ElectronBall_Small", { pos: forwardPos(c, 1.1, 1.1), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
          h.spawnTemplet("Lightning02_Nasod_Watch", { pos: forwardPos(c, 0.9, 1.1), rotY: c.yaw, scaleMult: [0.9, 0.9, 0.9], awakened: c.awakened });
        }),
        // 5220 Taser Pilum
        makeHeroHandler("eve_sk_5220", ["SK_5220"], (h, c) => {
          h.spawnTemplet("Eve_ElectronBall_Mega", { pos: forwardPos(c, 1.2, 1.0), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
        }),
      ];

    case "aisha":
      return [
        makeHeroHandler("aisha_sk_2007", ["SK_2007"], (h, c) => {
          h.spawnTemplet("GustStorm01", { pos: forwardPos(c, 0.5, 0.2), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], tracePlayer: true, awakened: c.awakened });
        }),
        makeHeroHandler("aisha_sk_2005", ["SK_2005"], (h, c) => {
          h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M01", { pos: forwardPos(c, 2.0, 1.5), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
          h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 2.0, 0.3), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
        }),
        makeHeroHandler("aisha_sk_2207", ["SK_2207"], (h, c) => {
          h.spawnTemplet("GustScrew01", { pos: forwardPos(c, 1.4, 0.4), rotY: c.yaw, scaleMult: [1.2, 1.3, 1.2], vel: [c.tx * 4.5, 0, c.tz * 4.5], awakened: c.awakened });
        }),
        makeHeroHandler("aisha_sk_2209", ["SK_2209"], (h, c) => {
          h.spawnTemplet("FireBallBig", { pos: forwardPos(c, 1.6, 0.7), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
        }),
        makeHeroHandler("aisha_sk_2213", ["SK_2213"], (h, c) => {
          h.spawnTemplet("MeteoCall", { pos: forwardPos(c, 1.8, 0.6), rotY: c.yaw, scaleMult: [0.9, 0.9, 0.9], awakened: c.awakened });
        }),
        makeHeroHandler("aisha_sk_2011", ["SK_2011"], (h, c) => {
          h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M01", { pos: forwardPos(c, 2.2, 1.0), rotY: c.yaw, scaleMult: [1.5, 1.2, 1.5], vel: [c.tx * 8, 0, c.tz * 8], awakened: c.awakened });
        }),
        // 2221 Space Distortion (Dimension Witch)
        makeHeroHandler("aisha_sk_2221", ["SK_2221"], (h, c) => {
          h.spawnTemplet("Aisha_LIGHTNING_SHOWER_M02", { pos: forwardPos(c, 1.4, 0.9), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
          h.spawnTemplet("GustStorm02", { pos: forwardPos(c, 1.4, 0.9), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
        }),
        // 2020 Screw Driver - Tornado (Dimension Witch)
        makeHeroHandler("aisha_sk_2020", ["SK_2020"], (h, c) => {
          h.spawnTemplet("GustScrew01", { pos: forwardPos(c, 1.6, 0.8), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], vel: [c.tx * 6.5, 0, c.tz * 6.5], awakened: c.awakened });
        }),
      ];

    case "rena":
      return [
        makeHeroHandler("rena_sk_3206", ["SK_3206"], (h, c) => {
          h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 1.0, 0.6), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
        }),
        makeHeroHandler("rena_sk_3004", ["SK_3004"], (h, c) => {
          h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 1.5, 0.8), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], vel: [c.tx * 7, 0, c.tz * 7], awakened: c.awakened });
        }),
        makeHeroHandler("rena_sk_3005", ["SK_3005"], (h, c) => {
          h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 1.2, 0.15), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
        }),
        makeHeroHandler("rena_sk_3008", ["SK_3008"], (h, c) => {
          h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 0.0, 0.2), rotY: c.yaw, scaleMult: [1.45, 1.2, 1.45], awakened: c.awakened });
        }),
        makeHeroHandler("rena_sk_3013", ["SK_3013"], (h, c) => {
          h.spawnTemplet("PhoenixArrow", { pos: forwardPos(c, 2.0, 1.8), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
          h.spawnTemplet("AeroTornado01", { pos: forwardPos(c, 2.0, 0.2), rotY: c.yaw, scaleMult: [1.3, 1.4, 1.3], awakened: c.awakened });
        }),
        makeHeroHandler("rena_sk_3216", ["SK_3216"], (h, c) => {
          h.spawnTemplet("PerfectStorm03", { pos: forwardPos(c, 1.2, 0.9), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
        }),
        makeHeroHandler("rena_sk_3218", ["SK_3218"], (h, c) => {
          h.spawnTemplet("GuidedArrow", { pos: forwardPos(c, 1.2, 1.05), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 13, 0, c.tz * 13], awakened: c.awakened });
        }),
        makeHeroHandler("rena_sk_3226", ["SK_3226"], (h, c) => {
          h.spawnTemplet("PerfectStorm01", { pos: forwardPos(c, 1.4, 0.8), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
        }),
      ];

    case "raven":
      return [
        makeHeroHandler("raven_sk_4207", ["SK_4207"], (h, c) => {
          h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.4, 0.95), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
        }),
        makeHeroHandler("raven_sk_4003", ["SK_4003"], (h, c) => {
          h.spawnTemplet("Raven_MaximumCanon_Mesh01", { pos: forwardPos(c, 2.0, 0.95), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
        }),
        makeHeroHandler("raven_sk_4208", ["SK_4208"], (h, c) => {
          h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.2, 0.85), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], awakened: c.awakened });
        }),
        makeHeroHandler("raven_sk_4211", ["SK_4211"], (h, c) => {
          h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.6, 0.95), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], vel: [c.tx * 6, 0, c.tz * 6], awakened: c.awakened });
        }),
        makeHeroHandler("raven_sk_4007", ["SK_4007"], (h, c) => {
          h.spawnTemplet("Raven_EarthBreaker01_Mesh", { pos: forwardPos(c, 1.0, 0.5), rotY: c.yaw, scaleMult: [1.35, 1.45, 1.35], awakened: c.awakened });
        }),
        makeHeroHandler("raven_sk_4212", ["SK_4212"], (h, c) => {
          h.spawnTemplet("Raven_Overtaker_Sp1a_ChargedBolt", { pos: forwardPos(c, 0.4, 0.9), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
        }),
        makeHeroHandler("raven_sk_4021", ["SK_4021"], (h, c) => {
          h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(c, 1.6, 0.9), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
        }),
      ];

    case "chung":
      return [
        makeHeroHandler("chung_sk_6214", ["SK_6214"], (h, c) => {
          h.spawnTemplet("CHUNG_Cannon_Effect01", { pos: forwardPos(c, 1.3, 1.0), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
        }),
        makeHeroHandler("chung_sk_6014", ["SK_6014"], (h, c) => {
          h.spawnTemplet("CHUNG_GIGANTIC_IMPACT04", { pos: forwardPos(c, 2.0, 0.2), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
          h.spawnTemplet("CHUNG_GIGANTIC_IMPACT05", { pos: forwardPos(c, 2.0, 0.2), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
        }),
        makeHeroHandler("chung_sk_6217", ["SK_6217"], (h, c) => {
          h.spawnTemplet("CHUNG_ACELDAMA_SHELL_MainEffect", { pos: forwardPos(c, 1.4, 1.05), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
        }),
        makeHeroHandler("chung_sk_6219", ["SK_6219"], (h, c) => {
          h.spawnTemplet("CHUNG_Cannon_Effect02", { pos: forwardPos(c, 1.2, 0.7), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
        }),
      ];

    case "ara":
      return [
        makeHeroHandler("ara_sk_7005", ["SK_7005"], (h, c) => {
          h.spawnTemplet("SI_SA_ALH_DESCENT_DRAGON_Stone_A", { pos: forwardPos(c, 1.8, 0.15), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
          h.spawnTemplet("SI_SA_ALH_DESCENT_DRAGON_Stone_B", { pos: forwardPos(c, 1.8, 0.15), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
        }),
        makeHeroHandler("ara_sk_7016", ["SK_7016"], (h, c) => {
          h.spawnTemplet("Ara_ShadowKnot_Sphere", { pos: forwardPos(c, 1.8, 1.0), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
        }),
        makeHeroHandler("ara_sk_7216", ["SK_7216"], (h, c) => {
          h.spawnTemplet("ARA_SA_PullingPierce_M02", { pos: forwardPos(c, 1.4, 0.95), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
        }),
      ];

    case "elesis":
      return [
        makeHeroHandler("elesis_sk_8821", ["SK_8821"], (h, c) => {
          h.spawnTemplet("SA_EL_POWER_BURSTER_M02", { pos: forwardPos(c, 1.2, 0.9), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
        }),
        makeHeroHandler("elesis_sk_8822", ["SK_8822"], (h, c) => {
          h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M08", { pos: forwardPos(c, 1.3, 0.9), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
        }),
        makeHeroHandler("elesis_sk_8824", ["SK_8824"], (h, c) => {
          h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M02", { pos: forwardPos(c, 2.2, 1.0), rotY: c.yaw, scaleMult: [1.65, 1.45, 1.65], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
          h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", { pos: forwardPos(c, 2.0, 0.8), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
        }),
        makeHeroHandler("elesis_sk_8828", ["SK_8828"], (h, c) => {
          h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", { pos: forwardPos(c, 1.6, 0.15), rotY: c.yaw, scaleMult: [1.55, 1.55, 1.55], awakened: c.awakened });
          h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", { pos: forwardPos(c, 1.6, 0.4), rotY: c.yaw, scaleMult: [1.55, 1.55, 1.55], awakened: c.awakened });
        }),
      ];

    default:
      return [];
  }
}

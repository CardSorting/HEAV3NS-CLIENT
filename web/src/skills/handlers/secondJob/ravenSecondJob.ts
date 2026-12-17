/**
 * Complete Raven (Blade Master / Reckless Fist / Veteran Commander) 1st & 2nd-Job Skill FX Handlers.
 * Covers all 39 non-base Raven active PvP skills (47/47 = 100% Raven recovery).
 */
import type { SkillEffectHandler } from "../../types.ts";
import { forwardPos, makeHeroHandler } from "../heroFxCommon.ts";

export function createRavenSecondJobHandlers(): SkillEffectHandler[] {
  return [
    // 4003 Hypersonic Stab
    makeHeroHandler("raven_sk_4003", ["SK_4003"], (h, c) => {
      h.spawnTemplet("Raven_MaximumCanon_Mesh01", { pos: forwardPos(c, 2.0, 0.95), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
    }),
    // 4004 Shockwave - Divider
    makeHeroHandler("raven_sk_4004", ["SK_4004"], (h, c) => {
      h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.7, 0.95), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], vel: [c.tx * 10, 0, c.tz * 10], awakened: c.awakened });
    }),
    // 4005 Shockwave - Cutter
    makeHeroHandler("raven_sk_4005", ["SK_4005"], (h, c) => {
      h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.7, 0.95), rotY: c.yaw, scaleMult: [1.5, 1.4, 1.5], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
    }),
    // 4007 Flying Impact
    makeHeroHandler("raven_sk_4007", ["SK_4007"], (h, c) => {
      h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(c, 1.3, 0.8), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 4008 Giga Drive - Limiter
    makeHeroHandler("raven_sk_4008", ["SK_4008"], (h, c) => {
      h.spawnTemplet("Raven_MaximumCanon_Mesh01", { pos: forwardPos(c, 1.4, 0.95), rotY: c.yaw, scaleMult: [1.55, 1.55, 1.55], awakened: c.awakened });
    }),
    // 4009 Giga Drive - Seismic Tremor
    makeHeroHandler("raven_sk_4009", ["SK_4009"], (h, c) => {
      h.spawnTemplet("Raven_EarthBreaker01_Mesh", { pos: forwardPos(c, 1.6, 0.25), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
      h.spawnTemplet("Raven_EarthBreaker01_Stone", { pos: forwardPos(c, 1.6, 0.1), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
    }),
    // 4010 Arch-Enemy
    makeHeroHandler("raven_sk_4010", ["SK_4010"], (h, c) => {
      h.spawnTemplet("Raven_Overtaker_Sp1a_ChargedBolt", { pos: forwardPos(c, 1.3, 0.95), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 4011 Guardian Strike
    makeHeroHandler("raven_sk_4011", ["SK_4011"], (h, c) => {
      h.spawnTemplet("Raven_EarthBreaker01_Mesh", { pos: forwardPos(c, 1.8, 0.3), rotY: c.yaw, scaleMult: [1.7, 1.6, 1.7], awakened: c.awakened });
      h.spawnTemplet("Raven_EarthBreaker01_Stone", { pos: forwardPos(c, 1.8, 0.1), rotY: c.yaw, scaleMult: [1.6, 1.6, 1.6], awakened: c.awakened });
    }),
    // 4012 Valkyrie's Javelin
    makeHeroHandler("raven_sk_4012", ["SK_4012"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.35, (cc) => {
        h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(cc, 2.0, 0.35), rotY: cc.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: cc.awakened });
      });
    }),
    // 4013 Nuclear
    makeHeroHandler("raven_sk_4013", ["SK_4013"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.55, (cc) => {
        h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(cc, 2.6, 0.4), rotY: cc.yaw, scaleMult: [2.0, 2.1, 2.0], awakened: cc.awakened });
        h.spawnTemplet("Raven_EarthBreaker01_Stone", { pos: forwardPos(cc, 2.6, 0.1), rotY: cc.yaw, scaleMult: [1.8, 1.8, 1.8], awakened: cc.awakened });
      });
    }),
    // 4014 Wild Charge
    makeHeroHandler("raven_sk_4014", ["SK_4014"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
        h.spawnTemplet("Raven_MaximumCanon_Mesh01", { pos: forwardPos(cc, 1.8, 0.9), rotY: cc.yaw, scaleMult: [1.65, 1.65, 1.65], vel: [cc.tx * 9, 0, cc.tz * 9], awakened: cc.awakened });
      });
    }),
    // 4015 Bursting Blade
    makeHeroHandler("raven_sk_4015", ["SK_4015"], (h, c) => {
      h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(c, 1.6, 0.7), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
      h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.7, 0.95), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
    }),
    // 4016 Revolver Cannon - OP Bomb
    makeHeroHandler("raven_sk_4016", ["SK_4016"], (h, c) => {
      for (const delay of [0.25, 0.55, 0.85]) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("Raven_MaximumCanon_Mesh01", { pos: forwardPos(cc, 1.5, 0.95), rotY: cc.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [cc.tx * 11, 0, cc.tz * 11], awakened: cc.awakened });
        });
      }
    }),
    // 4017 Revolver Cannon - HE Bomb
    makeHeroHandler("raven_sk_4017", ["SK_4017"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
        h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(cc, 2.0, 0.9), rotY: cc.yaw, scaleMult: [1.45, 1.45, 1.45], vel: [cc.tx * 9, 0, cc.tz * 9], awakened: cc.awakened });
      });
    }),
    // 4018 Harpoon Spear
    makeHeroHandler("raven_sk_4018", ["SK_4018"], (h, c) => {
      h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(c, 1.6, 0.8), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [c.tx * 9, -2.5, c.tz * 9], awakened: c.awakened });
    }),
    // 4019 Hellfire Gatling
    makeHeroHandler("raven_sk_4019", ["SK_4019"], (h, c) => {
      for (const delay of [0.2, 0.5, 0.85]) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(cc, 1.8, 0.9), rotY: cc.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [cc.tx * 10, 0, cc.tz * 10], awakened: cc.awakened });
        });
      }
    }),
    // 4020 Giga Prominence
    makeHeroHandler("raven_sk_4020", ["SK_4020"], (h, c) => {
      for (const [delay, dist] of [[0.35, 1.4], [0.7, 2.6], [1.05, 3.8]] as const) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("Raven_EarthBreaker01_Mesh", { pos: forwardPos(cc, dist, 0.25), rotY: cc.yaw, scaleMult: [1.5, 1.6, 1.5], awakened: cc.awakened });
          h.spawnTemplet("Raven_EarthBreaker01_Stone", { pos: forwardPos(cc, dist, 0.1), rotY: cc.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: cc.awakened });
        });
      }
    }),
    // 4021 Deadly Raid
    makeHeroHandler("raven_sk_4021", ["SK_4021"], (h, c) => {
      h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(c, 1.6, 0.85), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: c.awakened });
      h.spawnTemplet("Raven_EarthBreaker01_Stone", { pos: forwardPos(c, 1.8, 0.1), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: c.awakened });
    }),
    // 4022 Ignition Crow - Napalm
    makeHeroHandler("raven_sk_4022", ["SK_4022"], (h, c) => {
      h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(c, 2.0, 0.7), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], vel: [c.tx * 8, 0, c.tz * 8], awakened: c.awakened });
    }),
    // 4023 Ignition Crow - Incinerator
    makeHeroHandler("raven_sk_4023", ["SK_4023"], (h, c) => {
      h.spawnTemplet("Raven_MaximumCanon_Mesh01", { pos: forwardPos(c, 2.0, 0.8), rotY: c.yaw, scaleMult: [1.6, 1.6, 1.6], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
      h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(c, 2.2, 0.5), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
    }),
    // 4202 Mega Drill Break
    makeHeroHandler("raven_sk_4202", ["SK_4202"], (h, c) => {
      h.spawnTemplet("Raven_MaximumCanon_Mesh01", { pos: forwardPos(c, 1.5, 0.9), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 4203 Burning Rush
    makeHeroHandler("raven_sk_4203", ["SK_4203"], (h, c) => {
      h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(c, 0.8, 0.7), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], tracePlayer: true, awakened: c.awakened });
    }),
    // 4205 Shadow Step
    makeHeroHandler("raven_sk_4205", ["SK_4205"], (h, c) => {
      h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.1, 0.9), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], awakened: c.awakened });
    }),
    // 4207 Berserker Blade
    makeHeroHandler("raven_sk_4207", ["SK_4207"], (h, c) => {
      h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.4, 0.95), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
    }),
    // 4208 Cut Tendon
    makeHeroHandler("raven_sk_4208", ["SK_4208"], (h, c) => {
      h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.2, 0.85), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], awakened: c.awakened });
    }),
    // 4209 Finishing Slash
    makeHeroHandler("raven_sk_4209", ["SK_4209"], (h, c) => {
      h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.5, 0.95), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], awakened: c.awakened });
    }),
    // 4210 Sonic Slash
    makeHeroHandler("raven_sk_4210", ["SK_4210"], (h, c) => {
      h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.4, 0.9), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 8, 0, c.tz * 8], awakened: c.awakened });
    }),
    // 4211 Wolf Fang
    makeHeroHandler("raven_sk_4211", ["SK_4211"], (h, c) => {
      h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.6, 0.9), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 4212 Charged Bolt - Hedgehog
    makeHeroHandler("raven_sk_4212", ["SK_4212"], (h, c) => {
      h.spawnTemplet("Raven_Overtaker_Sp1a_ChargedBolt", { pos: forwardPos(c, 0.0, 0.95), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 4213 Charged Bolt - Bloody Thorns
    makeHeroHandler("raven_sk_4213", ["SK_4213"], (h, c) => {
      h.spawnTemplet("Raven_Overtaker_Sp1a_ChargedBolt", { pos: forwardPos(c, 0.2, 0.95), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
    }),
    // 4214 Hell Dive
    makeHeroHandler("raven_sk_4214", ["SK_4214"], (h, c) => {
      h.spawnTemplet("Raven_EarthBreaker01_Mesh", { pos: forwardPos(c, 1.3, 0.25), rotY: c.yaw, scaleMult: [1.25, 1.25, 1.25], awakened: c.awakened });
    }),
    // 4215 Weapon Crash
    makeHeroHandler("raven_sk_4215", ["SK_4215"], (h, c) => {
      h.spawnTemplet("Raven_Overtaker_Sp1a_ChargedBolt", { pos: forwardPos(c, 1.2, 0.9), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], awakened: c.awakened });
    }),
    // 4216 Armor Crash
    makeHeroHandler("raven_sk_4216", ["SK_4216"], (h, c) => {
      h.spawnTemplet("Raven_EarthBreaker01_Stone", { pos: forwardPos(c, 1.2, 0.15), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], awakened: c.awakened });
    }),
    // 4217 X Crash
    makeHeroHandler("raven_sk_4217", ["SK_4217"], (h, c) => {
      h.spawnTemplet("Raven_EarthBreaker01_Mesh", { pos: forwardPos(c, 1.5, 0.3), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
    }),
    // 4218 Limit Crusher
    makeHeroHandler("raven_sk_4218", ["SK_4218"], (h, c) => {
      h.spawnTemplet("Raven_EarthBreaker01_Mesh", { pos: forwardPos(c, 1.3, 0.3), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
    // 4219 Haze Explosion
    makeHeroHandler("raven_sk_4219", ["SK_4219"], (h, c) => {
      h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(c, 1.5, 0.8), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 4220 Flame Sword
    makeHeroHandler("raven_sk_4220", ["SK_4220"], (h, c) => {
      h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.4, 0.9), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
    // 4221 Fatal Wound
    makeHeroHandler("raven_sk_4221", ["SK_4221"], (h, c) => {
      h.spawnTemplet("Raven_DashJumpAttackX01", { pos: forwardPos(c, 1.3, 0.9), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], awakened: c.awakened });
    }),
    // 4222 Napalm Grenade
    makeHeroHandler("raven_sk_4222", ["SK_4222"], (h, c) => {
      h.spawnTemplet("Raven_MagnumBlaster01_Mesh", { pos: forwardPos(c, 1.6, 0.4), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 7, -1, c.tz * 7], awakened: c.awakened });
    }),
  ];
}

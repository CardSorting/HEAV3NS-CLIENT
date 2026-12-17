/**
 * Complete Elesis (Grand Master / Blazing Heart) 1st & 2nd-Job Skill FX Handlers.
 * Covers all 20 non-base Elesis active PvP skills (28/28 = 100% Elesis recovery)
 * with KOG swing-aligned `scheduleAt` timings and vivid Blazing Heart fireball / flame-wave projectiles.
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../../types.ts";
import { forwardPos, makeHeroHandler } from "../heroFxCommon.ts";

function launchBlazingOrb(
  h: SkillFxRuntimeHost,
  c: SkillFrameContext,
  speed = 13.5,
  scale = 1.25,
  velY = 0,
  height = 1.05
): void {
  const pos = forwardPos(c, 1.15, height);
  const vel: [number, number, number] = [c.tx * speed, velY, c.tz * speed];
  h.spawnTemplet("FireBallBig", {
    pos,
    rotY: c.yaw,
    scaleMult: [scale, scale, scale],
    vel,
    spinY: 7.2,
    lifetimeOverride: 0.95,
    awakened: c.awakened,
  });
  h.spawnTemplet("Mesh_Elesis_SBH_Fire_Ball_Damage_M01", {
    pos: forwardPos(c, 1.15, height),
    rotY: c.yaw,
    scaleMult: [scale * 1.45, scale * 1.45, scale * 1.45],
    vel,
    spinY: 9.0,
    lifetimeOverride: 0.92,
    awakened: c.awakened,
  });
}

export function createElesisSecondJobHandlers(): SkillEffectHandler[] {
  return [
    // 8809 Dodge & Slash (high-speed dash + lunge slash)
    makeHeroHandler("elesis_sk_8809", ["SK_8809"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.2, (cc) => {
        h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", {
          pos: forwardPos(cc, 1.25, 0.95),
          rotY: cc.yaw,
          scaleMult: [1.15, 1.15, 1.15],
          vel: [cc.tx * 9.5, 0, cc.tz * 9.5],
          awakened: cc.awakened,
        });
      });
      h.scheduleAt(c.pose.action_seq, 0.65, (cc) => {
        h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", {
          pos: forwardPos(cc, 1.35, 0.95),
          rotY: cc.yaw,
          scaleMult: [1.25, 1.25, 1.25],
          vel: [cc.tx * 11.0, 0, cc.tz * 11.0],
          awakened: cc.awakened,
        });
      });
    }),
    // 8810 Iron Body - Strong
    makeHeroHandler("elesis_sk_8810", ["SK_8810"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", {
        pos: forwardPos(c, 0.0, 0.15),
        rotY: c.yaw,
        scaleMult: [1.15, 1.15, 1.15],
        tracePlayer: true,
        awakened: c.awakened,
      });
    }),
    // 8821 Cross Slash
    makeHeroHandler("elesis_sk_8821", ["SK_8821"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.24, (cc) => {
        h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh01", {
          pos: forwardPos(cc, 1.3, 1.0),
          rotY: cc.yaw,
          scaleMult: [1.2, 1.2, 1.2],
          vel: [cc.tx * 9.0, 0, cc.tz * 9.0],
          awakened: cc.awakened,
        });
        h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", {
          pos: forwardPos(cc, 1.3, 1.0),
          rotY: cc.yaw,
          rotZ: 0.78,
          scaleMult: [1.2, 1.2, 1.2],
          vel: [cc.tx * 9.0, 0, cc.tz * 9.0],
          awakened: cc.awakened,
        });
      });
    }),
    // 8822 Power Break
    makeHeroHandler("elesis_sk_8822", ["SK_8822"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.28, (cc) => {
        h.spawnTemplet("SA_EL_POWER_BURSTER_M02", {
          pos: forwardPos(cc, 1.4, 0.55),
          rotY: cc.yaw,
          scaleMult: [1.25, 1.25, 1.25],
          awakened: cc.awakened,
        });
      });
    }),
    // 8823 Spiral Blast
    makeHeroHandler("elesis_sk_8823", ["SK_8823"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.34, (cc) => {
        h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M02", {
          pos: forwardPos(cc, 1.6, 1.0),
          rotY: cc.yaw,
          scaleMult: [1.45, 1.45, 1.45],
          vel: [cc.tx * 11.5, 0, cc.tz * 11.5],
          awakened: cc.awakened,
        });
        h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M08", {
          pos: forwardPos(cc, 1.4, 1.0),
          rotY: cc.yaw,
          scaleMult: [1.25, 1.25, 1.25],
          vel: [cc.tx * 11.5, 0, cc.tz * 11.5],
          awakened: cc.awakened,
        });
      });
    }),
    // 8824 Extinction
    makeHeroHandler("elesis_sk_8824", ["SK_8824"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.42, (cc) => {
        h.spawnTemplet("SA_SSK_SPIRAL_BLAST_M02", {
          pos: forwardPos(cc, 1.8, 1.0),
          rotY: cc.yaw,
          scaleMult: [1.5, 1.5, 1.5],
          vel: [cc.tx * 12.0, 0, cc.tz * 12.0],
          awakened: cc.awakened,
        });
      });
    }),
    // 8825 Sword of Victory
    makeHeroHandler("elesis_sk_8825", ["SK_8825"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", {
        pos: forwardPos(c, 0.2, 0.15),
        rotY: c.yaw,
        scaleMult: [1.4, 1.4, 1.4],
        tracePlayer: true,
        awakened: c.awakened,
      });
      h.scheduleAt(c.pose.action_seq, 0.36, (cc) => {
        h.spawnTemplet("ArmagedonBlade", {
          pos: forwardPos(cc, 1.2, 0.9),
          rotY: cc.yaw,
          scaleMult: [1.35, 1.35, 1.35],
          awakened: cc.awakened,
        });
      });
    }),
    // 8826 Heavy Stunner
    makeHeroHandler("elesis_sk_8826", ["SK_8826"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.28, (cc) => {
        h.spawnTemplet("SA_EL_POWER_BURSTER_M02", {
          pos: forwardPos(cc, 1.3, 0.8),
          rotY: cc.yaw,
          scaleMult: [1.15, 1.15, 1.15],
          awakened: cc.awakened,
        });
      });
    }),
    // 8827 Leap Crash (Grand Master)
    makeHeroHandler("elesis_sk_8827", ["SK_8827"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.56, (cc) => {
        h.spawnTemplet("SA_EL_POWER_BURSTER_M02", {
          pos: forwardPos(cc, 1.5, 0.25),
          rotY: cc.yaw,
          scaleMult: [1.4, 1.4, 1.4],
          awakened: cc.awakened,
        });
      });
    }),
    // 8828 Judgement Drive
    makeHeroHandler("elesis_sk_8828", ["SK_8828"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.45, (cc) => {
        h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", {
          pos: forwardPos(cc, 1.8, 0.15),
          rotY: cc.yaw,
          scaleMult: [1.6, 1.6, 1.6],
          awakened: cc.awakened,
        });
        h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", {
          pos: forwardPos(cc, 1.8, 0.5),
          rotY: cc.yaw,
          scaleMult: [1.6, 1.6, 1.6],
          awakened: cc.awakened,
        });
      });
    }),
    // 8829 Sonic Assault - Stab
    makeHeroHandler("elesis_sk_8829", ["SK_8829"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.44, (cc) => {
        h.spawnTemplet("Elsword_SI_SA_Sonic_Blade_Mesh02", {
          pos: forwardPos(cc, 1.5, 0.95),
          rotY: cc.yaw,
          scaleMult: [1.3, 1.3, 1.3],
          vel: [cc.tx * 12.0, 0, cc.tz * 12.0],
          awakened: cc.awakened,
        });
      });
    }),
    // 8841 Sword Eruption (Pyro Knight / Blazing Heart)
    makeHeroHandler("elesis_sk_8841", ["SK_8841"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.32, (cc) => {
        h.spawnTemplet("FlameGeyser", {
          pos: forwardPos(cc, 1.5, 0.15),
          rotY: cc.yaw,
          scaleMult: [1.3, 1.3, 1.3],
          awakened: cc.awakened,
        });
        h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", {
          pos: forwardPos(cc, 1.5, 0.1),
          rotY: cc.yaw,
          scaleMult: [1.25, 1.25, 1.25],
          awakened: cc.awakened,
        });
        launchBlazingOrb(h, cc, 12.2, 1.1, 0, 0.95);
      });
    }),
    // 8842 Scaldic Sword (Blazing Heart — 1500 cm/s fiery dash + blazing flame wave!)
    makeHeroHandler("elesis_sk_8842", ["SK_8842"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.22, (cc) => {
        h.spawnTemplet("Elesis_SBH_FireBall_Circle", {
          pos: forwardPos(cc, 0.9, 0.95),
          rotY: cc.yaw,
          scaleMult: [1.1, 1.1, 1.1],
          awakened: cc.awakened,
        });
      });
      h.scheduleAt(c.pose.action_seq, 0.48, (cc) => {
        launchBlazingOrb(h, cc, 14.0, 1.4, 0, 1.0);
        h.spawnTemplet("Elsword_Sword_Wave_Slash_M01", {
          pos: forwardPos(cc, 1.6, 0.95),
          rotY: cc.yaw,
          scaleMult: [1.4, 1.4, 1.4],
          vel: [cc.tx * 12.0, 0, cc.tz * 12.0],
          awakened: cc.awakened,
        });
      });
    }),
    // 8843 Burst Wave (Blazing Heart — piercing blazing flame wave + twin fireballs!)
    makeHeroHandler("elesis_sk_8843", ["SK_8843"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.24, (cc) => {
        launchBlazingOrb(h, cc, 14.2, 1.45, 0, 1.05);
        h.spawnTemplet("Elesis_SBH_BlazeWing", {
          pos: forwardPos(cc, 1.4, 1.0),
          rotY: cc.yaw,
          scaleMult: [1.4, 1.4, 1.4],
          vel: [cc.tx * 13.5, 0, cc.tz * 13.5],
          lifetimeOverride: 0.95,
          awakened: cc.awakened,
        });
      });
      h.scheduleAt(c.pose.action_seq, 0.44, (cc) => {
        launchBlazingOrb(h, cc, 15.0, 1.55, 0, 1.08);
      });
    }),
    // 8844 Sword Fire (Pyro Knight — blazing slam + expanding fiery orbs!)
    makeHeroHandler("elesis_sk_8844", ["SK_8844"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.52, (cc) => {
        h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", {
          pos: forwardPos(cc, 1.2, 0.15),
          rotY: cc.yaw,
          scaleMult: [1.65, 1.65, 1.65],
          awakened: cc.awakened,
        });
        h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", {
          pos: forwardPos(cc, 1.2, 0.45),
          rotY: cc.yaw,
          scaleMult: [1.55, 1.55, 1.55],
          awakened: cc.awakened,
        });
        launchBlazingOrb(h, cc, 13.0, 1.35, 0, 0.95);
      });
    }),
    // 8845 Eternal Fire (Blazing Heart — colossal flame dome + blazing fireballs!)
    makeHeroHandler("elesis_sk_8845", ["SK_8845"], (h, c) => {
      h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", {
        pos: forwardPos(c, 0.0, 0.12),
        rotY: c.yaw,
        scaleMult: [1.5, 1.5, 1.5],
        tracePlayer: true,
        awakened: c.awakened,
      });
      h.scheduleAt(c.pose.action_seq, 0.52, (cc) => {
        h.spawnTemplet("FlameGeyserHyper", {
          pos: forwardPos(cc, 0.2, 0.15),
          rotY: cc.yaw,
          scaleMult: [1.9, 1.9, 1.9],
          awakened: cc.awakened,
        });
        launchBlazingOrb(h, cc, 13.5, 1.45, 0, 1.05);
      });
    }),
    // 8846 Big Burst (Blazing Heart — 3-shot blazing fireball salvo along 900 -> 500 -> -600 rush/backstep!)
    makeHeroHandler("elesis_sk_8846", ["SK_8846"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.18, (cc) => launchBlazingOrb(h, cc, 13.8, 1.25, 0, 1.05));
      h.scheduleAt(c.pose.action_seq, 0.38, (cc) => launchBlazingOrb(h, cc, 14.4, 1.35, 0, 1.08));
      h.scheduleAt(c.pose.action_seq, 0.62, (cc) => {
        launchBlazingOrb(h, cc, 15.2, 1.5, 0, 1.1);
        h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", {
          pos: forwardPos(cc, 1.1, 0.18),
          rotY: cc.yaw,
          scaleMult: [1.2, 1.2, 1.2],
          awakened: cc.awakened,
        });
      });
    }),
    // 8847 Burst Rising (Pyro Knight — erupting flame pillars!)
    makeHeroHandler("elesis_sk_8847", ["SK_8847"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.28, (cc) => {
        h.spawnTemplet("Elsword_MagicKnight_RisingSlash04_Mesh_HYPER", {
          pos: forwardPos(cc, 1.4, 0.2),
          rotY: cc.yaw,
          scaleMult: [1.45, 1.45, 1.45],
          awakened: cc.awakened,
        });
        h.spawnTemplet("FlameGeyserLand", {
          pos: forwardPos(cc, 1.4, 0.1),
          rotY: cc.yaw,
          scaleMult: [1.45, 1.0, 1.45],
          awakened: cc.awakened,
        });
      });
      h.scheduleAt(c.pose.action_seq, 0.5, (cc) => launchBlazingOrb(h, cc, 12.8, 1.3, 0, 0.95));
    }),
    // 8848 Infernal Blade (Blazing Heart — twin infernal slashes + blazing wave!)
    makeHeroHandler("elesis_sk_8848", ["SK_8848"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.34, (cc) => {
        h.spawnTemplet("ArmagedonBladeHyper", {
          pos: forwardPos(cc, 1.6, 1.0),
          rotY: cc.yaw,
          scaleMult: [1.55, 1.55, 1.55],
          awakened: cc.awakened,
        });
        launchBlazingOrb(h, cc, 14.5, 1.45, 0, 1.05);
      });
      h.scheduleAt(c.pose.action_seq, 0.72, (cc) => {
        h.spawnTemplet("SA_EL_MEGA_BURSTER_FIRE_CIRCLE", {
          pos: forwardPos(cc, 1.7, 0.15),
          rotY: cc.yaw,
          scaleMult: [1.6, 1.6, 1.6],
          awakened: cc.awakened,
        });
        h.spawnTemplet("Elesis_SBH_BlazeWing", {
          pos: forwardPos(cc, 1.5, 1.02),
          rotY: cc.yaw,
          scaleMult: [1.5, 1.5, 1.5],
          vel: [cc.tx * 14.0, 0, cc.tz * 14.0],
          lifetimeOverride: 1.0,
          awakened: cc.awakened,
        });
      });
    }),
    // 8849 Leap Crash (Blazing Heart — 2500 cm/s + 1000 cm/s leap + fiery landing impact!)
    makeHeroHandler("elesis_sk_8849", ["SK_8849"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.56, (cc) => {
        h.spawnTemplet("SA_EL_MEGA_BURSTER_M02", {
          pos: forwardPos(cc, 1.5, 0.25),
          rotY: cc.yaw,
          scaleMult: [1.45, 1.45, 1.45],
          awakened: cc.awakened,
        });
        launchBlazingOrb(h, cc, 13.0, 1.3, 0, 0.9);
      });
    }),
  ];
}

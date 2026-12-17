/**
 * Complete Chung (Iron Paladin / Deadly Chaser / Tactical Trooper) 1st & 2nd-Job Skill FX Handlers.
 * Covers all 44 non-base Chung active PvP skills (52/52 = 100% Chung recovery).
 */
import type { SkillEffectHandler } from "../../types.ts";
import { forwardPos, makeHeroHandler } from "../heroFxCommon.ts";

export function createChungSecondJobHandlers(): SkillEffectHandler[] {
  return [
    // Shared Common Auras (202 Tolerance Aura, 204 Blessed Aura)
    makeHeroHandler("chung_sk_202", ["SK_202"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Landing_Effect01", { pos: forwardPos(c, 0.0, 0.2), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], tracePlayer: true, awakened: c.awakened });
    }),
    makeHeroHandler("chung_sk_204", ["SK_204"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Landing_Effect01", { pos: forwardPos(c, 0.0, 0.2), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], tracePlayer: true, awakened: c.awakened });
    }),
    // 6001 Scare Chase
    makeHeroHandler("chung_sk_6001", ["SK_6001"], (h, c) => {
      h.spawnTemplet("CHUNG_ACELDAMA_SHELL_MainEffect", { pos: forwardPos(c, 1.4, 1.05), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
    }),
    // 6004 Lunatic Fury
    makeHeroHandler("chung_sk_6004", ["SK_6004"], (h, c) => {
      for (const [delay, dist] of [[0.25, 1.4], [0.65, 2.2], [1.05, 3.0]] as const) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("CHUNG_Detonation_End04", { pos: forwardPos(cc, dist, 0.45), rotY: cc.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: cc.awakened });
          h.spawnTemplet("CHUNG_GIGANTIC_IMPACT04", { pos: forwardPos(cc, dist, 0.15), rotY: cc.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: cc.awakened });
        });
      }
    }),
    // 6005 Pandemonium - Chaos
    makeHeroHandler("chung_sk_6005", ["SK_6005"], (h, c) => {
      h.spawnTemplet("CHUNG_GIGANTIC_IMPACT05", { pos: forwardPos(c, 0.0, 0.2), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: c.awakened });
      h.spawnTemplet("CHUNG_GIGANTIC_IMPACT06", { pos: forwardPos(c, 0.0, 0.3), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
    }),
    // 6006 Pandemonium - Fear
    makeHeroHandler("chung_sk_6006", ["SK_6006"], (h, c) => {
      h.spawnTemplet("CHUNG_GIGANTIC_IMPACT04", { pos: forwardPos(c, 0.0, 0.2), rotY: c.yaw, scaleMult: [1.55, 1.55, 1.55], awakened: c.awakened });
      h.spawnTemplet("CHUNG_GIGANTIC_IMPACT06", { pos: forwardPos(c, 0.0, 0.3), rotY: c.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: c.awakened });
    }),
    // 6007 Pain of Caladbolg
    makeHeroHandler("chung_sk_6007", ["SK_6007"], (h, c) => {
      h.spawnTemplet("CHUNG_GIGANTIC_IMPACT04", { pos: forwardPos(c, 1.5, 0.2), rotY: c.yaw, scaleMult: [1.7, 1.6, 1.7], awakened: c.awakened });
      h.spawnTemplet("CHUNG_Detonation_End04", { pos: forwardPos(c, 1.5, 0.7), rotY: c.yaw, scaleMult: [1.6, 1.6, 1.6], awakened: c.awakened });
    }),
    // 6008 Iron Howling
    makeHeroHandler("chung_sk_6008", ["SK_6008"], (h, c) => {
      h.spawnTemplet("CHUNG_GIGANTIC_IMPACT05", { pos: forwardPos(c, 0.0, 0.35), rotY: c.yaw, scaleMult: [1.7, 1.7, 1.7], awakened: c.awakened });
    }),
    // 6009 Land Demolisher - Heavy Arms
    makeHeroHandler("chung_sk_6009", ["SK_6009"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.55, (cc) => {
        h.spawnTemplet("CHUNG_GIGANTIC_IMPACT04", { pos: forwardPos(cc, 1.6, 0.15), rotY: cc.yaw, scaleMult: [1.6, 1.6, 1.6], awakened: cc.awakened });
        h.spawnTemplet("CHUNG_Cannon_Landing_Effect01", { pos: forwardPos(cc, 1.6, 0.2), rotY: cc.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: cc.awakened });
      });
    }),
    // 6010 Land Demolisher - Earthquake
    makeHeroHandler("chung_sk_6010", ["SK_6010"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.55, (cc) => {
        h.spawnTemplet("CHUNG_GIGANTIC_IMPACT04", { pos: forwardPos(cc, 1.6, 0.15), rotY: cc.yaw, scaleMult: [1.7, 1.6, 1.7], awakened: cc.awakened });
        h.spawnTemplet("CHUNG_GIGANTIC_IMPACT06", { pos: forwardPos(cc, 1.6, 0.25), rotY: cc.yaw, scaleMult: [1.6, 1.6, 1.6], awakened: cc.awakened });
      });
    }),
    // 6011 Artillery Strike - Quantum Ballista
    makeHeroHandler("chung_sk_6011", ["SK_6011"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.55, (cc) => {
        h.spawnTemplet("CHUNG_Detonation_End04", { pos: forwardPos(cc, 2.8, 0.5), rotY: cc.yaw, scaleMult: [1.85, 1.85, 1.85], awakened: cc.awakened });
        h.spawnTemplet("CHUNG_ACELDAMA_SHELL_MainEffect", { pos: forwardPos(cc, 2.8, 1.8), rotY: cc.yaw, scaleMult: [1.5, 1.5, 1.5], vel: [0, -6, 0], awakened: cc.awakened });
      });
    }),
    // 6012 Heavy Railgun
    makeHeroHandler("chung_sk_6012", ["SK_6012"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Effect03", { pos: forwardPos(c, 1.5, 1.0), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [c.tx * 13, 0, c.tz * 13], awakened: c.awakened });
    }),
    // 6013 Shooting Star (Deadly Chaser — 5-missile homing barrage + muzzle flash)
    makeHeroHandler("chung_sk_6013", ["SK_6013"], (h, c) => {
      h.spawnTemplet("Chung_DC_Gunfire", { pos: forwardPos(c, 1.0, 1.3), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], lifetimeOverride: 0.45, awakened: c.awakened });
      for (const [delay, vy] of [[0.2, 2.2], [0.34, 1.2], [0.48, 2.6], [0.62, 0.8], [0.76, 1.8]] as const) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("CHUNG_ACELDAMA_SHELL_MainEffect", { pos: forwardPos(cc, 1.35, 1.35), rotY: cc.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [cc.tx * 12.5, vy, cc.tz * 12.5], lifetimeOverride: 0.92, awakened: cc.awakened });
          h.spawnTemplet("CHUNG_Cannon_Effect02", { pos: forwardPos(cc, 1.05, 1.35), rotY: cc.yaw, scaleMult: [0.85, 0.85, 0.85], lifetimeOverride: 0.35, awakened: cc.awakened });
        });
      }
    }),
    // 6014 Comet Crasher
    makeHeroHandler("chung_sk_6014", ["SK_6014"], (h, c) => {
      h.spawnTemplet("CHUNG_GIGANTIC_IMPACT04", { pos: forwardPos(c, 2.0, 0.2), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
      h.spawnTemplet("CHUNG_GIGANTIC_IMPACT05", { pos: forwardPos(c, 2.0, 0.2), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 6015 Sharpshooter Syndrome
    makeHeroHandler("chung_sk_6015", ["SK_6015"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Effect03", { pos: forwardPos(c, 0.0, 0.6), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: c.awakened });
      h.spawnTemplet("CHUNG_Cannon_Landing_Effect01", { pos: forwardPos(c, 0.0, 0.15), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: c.awakened });
    }),
    // 6016 Big Bang Stream
    makeHeroHandler("chung_sk_6016", ["SK_6016"], (h, c) => {
      h.spawnTemplet("CHUNG_Detonation_End04", { pos: forwardPos(c, 1.6, 0.85), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [c.tx * 9, 0, c.tz * 9], awakened: c.awakened });
    }),
    // 6017 Chaos Cannon
    makeHeroHandler("chung_sk_6017", ["SK_6017"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Effect01", { pos: forwardPos(c, 1.3, 1.0), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], tracePlayer: true, awakened: c.awakened });
      h.spawnTemplet("CHUNG_Detonation_End04", { pos: forwardPos(c, 1.8, 0.8), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], awakened: c.awakened });
    }),
    // 6018 Carpet Bombing
    makeHeroHandler("chung_sk_6018", ["SK_6018"], (h, c) => {
      for (const [delay, dist] of [[0.3, 1.5], [0.6, 2.7], [0.9, 3.9]] as const) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("CHUNG_ACELDAMA_SHELL_MainEffect", { pos: forwardPos(cc, dist, 1.7), rotY: cc.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [0, -5, 0], awakened: cc.awakened });
          h.spawnTemplet("CHUNG_Detonation_End04", { pos: forwardPos(cc, dist, 0.35), rotY: cc.yaw, scaleMult: [1.45, 1.45, 1.45], awakened: cc.awakened });
        });
      }
    }),
    // 6019 Artillery Strike - Missile Shower
    makeHeroHandler("chung_sk_6019", ["SK_6019"], (h, c) => {
      for (const [delay, dist] of [[0.35, 2.0], [0.6, 2.8], [0.85, 3.5]] as const) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("CHUNG_ACELDAMA_SHELL_MainEffect", { pos: forwardPos(cc, dist, 1.9), rotY: cc.yaw, scaleMult: [1.3, 1.3, 1.3], vel: [0, -6, 0], awakened: cc.awakened });
        });
      }
    }),
    // 6020 Dread Chase
    makeHeroHandler("chung_sk_6020", ["SK_6020"], (h, c) => {
      for (const delay of [0.25, 0.55, 0.85]) {
        h.scheduleAt(c.pose.action_seq, delay, (cc) => {
          h.spawnTemplet("CHUNG_ACELDAMA_SHELL_MainEffect", { pos: forwardPos(cc, 1.4, 1.05), rotY: cc.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [cc.tx * 12, 0, cc.tz * 12], awakened: cc.awakened });
        });
      }
    }),
    // 6021 Tactical Field - Endurance
    makeHeroHandler("chung_sk_6021", ["SK_6021"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Landing_Effect01", { pos: forwardPos(c, 0.0, 0.15), rotY: c.yaw, scaleMult: [1.75, 1.2, 1.75], awakened: c.awakened });
    }),
    // 6022 Tactical Field - Raid
    makeHeroHandler("chung_sk_6022", ["SK_6022"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Landing_Effect01", { pos: forwardPos(c, 0.0, 0.15), rotY: c.yaw, scaleMult: [1.8, 1.3, 1.8], awakened: c.awakened });
      h.spawnTemplet("CHUNG_GIGANTIC_IMPACT05", { pos: forwardPos(c, 0.0, 0.25), rotY: c.yaw, scaleMult: [1.4, 1.4, 1.4], awakened: c.awakened });
    }),
    // 6205 Siege Shelling
    makeHeroHandler("chung_sk_6205", ["SK_6205"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.4, (cc) => {
        h.spawnTemplet("CHUNG_Cannon_Effect01", { pos: forwardPos(cc, 1.5, 0.95), rotY: cc.yaw, scaleMult: [1.25, 1.25, 1.25], vel: [cc.tx * 11, 0, cc.tz * 11], awakened: cc.awakened });
      });
    }),
    // 6206 Steel Edge
    makeHeroHandler("chung_sk_6206", ["SK_6206"], (h, c) => {
      h.spawnTemplet("CHUNG_BRUTAL_SWING_02", { pos: forwardPos(c, 1.5, 0.9), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 6207 Guard
    makeHeroHandler("chung_sk_6207", ["SK_6207"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Landing_Effect01", { pos: forwardPos(c, 0.5, 0.8), rotY: c.yaw, scaleMult: [0.95, 0.95, 0.95], awakened: c.awakened });
    }),
    // 6208 Leap Attack
    makeHeroHandler("chung_sk_6208", ["SK_6208"], (h, c) => {
      h.scheduleAt(c.pose.action_seq, 0.5, (cc) => {
        h.spawnTemplet("CHUNG_GIGANTIC_IMPACT04", { pos: forwardPos(cc, 1.3, 0.15), rotY: cc.yaw, scaleMult: [1.2, 1.2, 1.2], awakened: cc.awakened });
      });
    }),
    // 6209 Sudden Burster
    makeHeroHandler("chung_sk_6209", ["SK_6209"], (h, c) => {
      h.spawnTemplet("CHUNG_Detonation_End04", { pos: forwardPos(c, 1.4, 0.85), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], awakened: c.awakened });
    }),
    // 6210 Artillery Nova
    makeHeroHandler("chung_sk_6210", ["SK_6210"], (h, c) => {
      h.spawnTemplet("CHUNG_Detonation_End04", { pos: forwardPos(c, 1.7, 0.85), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [c.tx * 8, 0, c.tz * 8], awakened: c.awakened });
    }),
    // 6211 Burst Wolf
    makeHeroHandler("chung_sk_6211", ["SK_6211"], (h, c) => {
      h.spawnTemplet("CHUNG_BRUTAL_SWING_02", { pos: forwardPos(c, 1.5, 0.9), rotY: c.yaw, scaleMult: [1.35, 1.35, 1.35], vel: [c.tx * 8, 0, c.tz * 8], awakened: c.awakened });
    }),
    // 6212 Double Fire
    makeHeroHandler("chung_sk_6212", ["SK_6212"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Effect01", { pos: forwardPos(c, 1.2, 0.95), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
      h.scheduleAt(c.pose.action_seq, 0.35, (cc) => {
        h.spawnTemplet("CHUNG_Cannon_Effect02", { pos: forwardPos(cc, 1.3, 0.95), rotY: cc.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [cc.tx * 12, 0, cc.tz * 12], awakened: cc.awakened });
      });
    }),
    // 6213 Dual Buster
    makeHeroHandler("chung_sk_6213", ["SK_6213"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Effect03", { pos: forwardPos(c, 1.4, 0.95), rotY: c.yaw, scaleMult: [1.2, 1.2, 1.2], vel: [c.tx * 10, 0, c.tz * 10], awakened: c.awakened });
    }),
    // 6214 Head Shot
    makeHeroHandler("chung_sk_6214", ["SK_6214"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Effect01", { pos: forwardPos(c, 1.3, 1.0), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
    }),
    // 6215 Magnum Shot
    makeHeroHandler("chung_sk_6215", ["SK_6215"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Effect02", { pos: forwardPos(c, 1.3, 0.95), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 13, 0, c.tz * 13], awakened: c.awakened });
    }),
    // 6216 Rumble Shot
    makeHeroHandler("chung_sk_6216", ["SK_6216"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Effect03", { pos: forwardPos(c, 1.3, 0.95), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 10, 0, c.tz * 10], awakened: c.awakened });
    }),
    // 6217 Bullet Blitz
    makeHeroHandler("chung_sk_6217", ["SK_6217"], (h, c) => {
      h.spawnTemplet("CHUNG_ACELDAMA_SHELL_MainEffect", { pos: forwardPos(c, 1.4, 1.05), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
    }),
    // 6218 Rapid Cannon
    makeHeroHandler("chung_sk_6218", ["SK_6218"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Effect01", { pos: forwardPos(c, 1.4, 0.95), rotY: c.yaw, scaleMult: [1.15, 1.15, 1.15], vel: [c.tx * 12, 0, c.tz * 12], awakened: c.awakened });
    }),
    // 6219 Leg Shot
    makeHeroHandler("chung_sk_6219", ["SK_6219"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Effect02", { pos: forwardPos(c, 1.2, 0.7), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
    }),
    // 6220 Cannon Strike
    makeHeroHandler("chung_sk_6220", ["SK_6220"], (h, c) => {
      h.spawnTemplet("CHUNG_Detonation_End04", { pos: forwardPos(c, 1.6, 0.85), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], awakened: c.awakened });
    }),
    // 6221 Elastic Bomb - Hand Grenade
    makeHeroHandler("chung_sk_6221", ["SK_6221"], (h, c) => {
      h.spawnTemplet("CHUNG_ACELDAMA_SHELL_MainEffect", { pos: forwardPos(c, 1.3, 0.8), rotY: c.yaw, scaleMult: [1.0, 1.0, 1.0], vel: [c.tx * 8, -1.2, c.tz * 8], awakened: c.awakened });
    }),
    // 6222 Elastic Bomb - Grenade Launcher
    makeHeroHandler("chung_sk_6222", ["SK_6222"], (h, c) => {
      h.spawnTemplet("CHUNG_ACELDAMA_SHELL_MainEffect", { pos: forwardPos(c, 1.3, 0.9), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 10, -0.5, c.tz * 10], awakened: c.awakened });
    }),
    // 6223 Commander's Mark
    makeHeroHandler("chung_sk_6223", ["SK_6223"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Effect03", { pos: forwardPos(c, 1.8, 0.9), rotY: c.yaw, scaleMult: [1.1, 1.1, 1.1], vel: [c.tx * 11, 0, c.tz * 11], awakened: c.awakened });
    }),
    // 6224 Wonder Wall
    makeHeroHandler("chung_sk_6224", ["SK_6224"], (h, c) => {
      h.spawnTemplet("CHUNG_Cannon_Landing_Effect01", { pos: forwardPos(c, 0.0, 0.6), rotY: c.yaw, scaleMult: [1.3, 1.3, 1.3], tracePlayer: true, awakened: c.awakened });
    }),
    // 6225 Mortar
    makeHeroHandler("chung_sk_6225", ["SK_6225"], (h, c) => {
      h.spawnTemplet("CHUNG_ACELDAMA_SHELL_MainEffect", { pos: forwardPos(c, 1.2, 0.5), rotY: c.yaw, scaleMult: [1.05, 1.05, 1.05], vel: [c.tx * 5, 4, c.tz * 5], awakened: c.awakened });
    }),
    // 6226 Artillery Support
    makeHeroHandler("chung_sk_6226", ["SK_6226"], (h, c) => {
      h.spawnTemplet("CHUNG_Detonation_End04", { pos: forwardPos(c, 2.2, 0.4), rotY: c.yaw, scaleMult: [1.5, 1.5, 1.5], awakened: c.awakened });
    }),
  ];
}

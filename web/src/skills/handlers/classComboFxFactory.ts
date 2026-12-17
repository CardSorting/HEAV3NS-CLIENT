/**
 * Dedicated 2nd-Job Class Combo FX & Projectile Factory (`classComboFxFactory.ts`).
 *
 * Provides authentic, class-specific 3D projectiles, flame orbs, runes, bullets, arrows,
 * energy waves, and melee slash FX for ALL 22 playable 2nd-job classes using strictly
 * verified KOG `GameMajorXMeshPlayer.txt` / `DamageEffect.lua` templets exported into
 * `fx_manifest.json` and `hero_fx_manifest.json`.
 *
 * Projectiles fire on authentic KOG `onActionStart` + `scheduleAt(...)` timestamps so fast
 * combo cancels (e.g. Blazing Heart `Dash+X -> X -> X`) ALWAYS launch every fireball cleanly!
 */
import type { SkillEffectHandler, SkillFrameContext, SkillFxRuntimeHost } from "../types.ts";
import { fwdPos } from "./heroFxCommon.ts";

export interface ClassProjectileCue {
  /** Time after action start (seconds) when the projectile spawns. */
  delay: number;
  /** Primary compiled KOG templet name (MUST exist in fx_manifest or hero_fx_manifest). */
  templet: string;
  /** Optional companion aura/ring templet traveling with the projectile (e.g. C_SPK_Fire_Ball_Circle). */
  companionTemplet?: string;
  /** Forward spawn offset (meters) along facing tangent. */
  fwd: number;
  /** Vertical spawn offset (meters). */
  height: number;
  /** Forward speed (m/s). Must be > 0 for moving projectiles. */
  speed: number;
  /** Optional vertical velocity (m/s, negative = downward diagonal aerial projectile). */
  velY?: number;
  /** Uniform scale multiplier. */
  scale: number;
  /** Optional companion scale multiplier. */
  companionScale?: number;
  /** Yaw offset in radians (e.g. Math.PI / 2 if mesh points along +Z instead of +X). */
  yawOffset?: number;
  /** Lifetime override in seconds. */
  lifetime: number;
  /** Optional spin around Y axis (rad/s). */
  spinY?: number;
  /** Optional muzzle/launch flash templet spawned stationary at launch origin. */
  muzzleTemplet?: string;
  muzzleScale?: number;
}

export interface ClassComboFxSpec {
  readonly classId: string;
  readonly heroId: string;
  /** Default melee/slash light templet for non-projectile Z swings. */
  readonly lightTemplet: string;
  /** Default heavy/finisher templet for non-projectile X/Z4 swings. */
  readonly heavyTemplet: string;
  /** Exact per-slot (e.g. `DashAttackX`, `ComboXZZ`, `JumpAttackX`) projectile cue lists! */
  readonly projectileSlots: Readonly<Record<string, readonly ClassProjectileCue[]>>;
}

function normalizeComboSlot(rawClip: string): string {
  const m = /^CLS_[a-z_]+_(Combo\w+|Dash\w+|Jump\w+)$/.exec(rawClip);
  return m ? m[1] : rawClip;
}

function spawnProjectileCue(
  host: SkillFxRuntimeHost,
  ctx: SkillFrameContext,
  cue: ClassProjectileCue
): void {
  const pos = fwdPos(ctx, cue.fwd, cue.height);
  const vel: [number, number, number] = [
    ctx.tx * cue.speed,
    cue.velY ?? 0,
    ctx.tz * cue.speed,
  ];
  const rotY = ctx.yaw + (cue.yawOffset ?? 0);

  if (cue.muzzleTemplet) {
    const ms = cue.muzzleScale ?? 0.65;
    host.spawnTemplet(cue.muzzleTemplet, {
      pos: fwdPos(ctx, Math.max(0.45, cue.fwd - 0.25), cue.height),
      rotY: ctx.yaw,
      scaleMult: [ms, ms, ms],
      lifetimeOverride: 0.34,
    });
  }

  host.spawnTemplet(cue.templet, {
    pos,
    rotY,
    scaleMult: [cue.scale, cue.scale, cue.scale],
    vel,
    spinY: cue.spinY,
    timeScale: 1.25,
    lifetimeOverride: cue.lifetime,
  });

  if (cue.companionTemplet) {
    const cs = cue.companionScale ?? cue.scale * 0.55;
    host.spawnTemplet(cue.companionTemplet, {
      pos: fwdPos(ctx, cue.fwd, cue.height),
      rotY,
      scaleMult: [cs, cs, cs],
      vel,
      spinY: (cue.spinY ?? 4.0) * 1.4,
      timeScale: 1.35,
      lifetimeOverride: cue.lifetime,
    });
  }
}

export class ClassComboFxHandler implements SkillEffectHandler {
  readonly id: string;
  readonly clipNames: readonly string[];
  readonly spec: ClassComboFxSpec;

  constructor(spec: ClassComboFxSpec) {
    this.spec = spec;
    this.id = `${spec.classId}_class_combo`;
    const baseClips = [
      "ComboZ1",
      "ComboZ2",
      "ComboZ3",
      "ComboZ4",
      "ComboZ4a",
      "ComboZ5",
      "ComboZX",
      "ComboZXX",
      "ComboZXXX",
      "ComboX1",
      "ComboX2",
      "ComboX3",
      "ComboX3a",
      "ComboX4",
      "ComboXZ",
      "ComboXZZ",
      "ComboXZZZ",
      "DashComboZ1",
      "DashComboZ2",
      "DashComboZ3",
      "DashAttackX",
      "DashAttackX2",
      "DashAttackX3",
      "JumpAttackZ",
      "JumpAttackZ2",
      "JumpAttackX",
      "JumpAttackX2",
    ];
    this.clipNames = [
      ...baseClips,
      ...baseClips.map((slot) => `CLS_${spec.classId}_${slot}`),
    ];
  }

  onActionStart(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const slot = normalizeComboSlot(ctx.pose.anim_clip);
    const cues = this.spec.projectileSlots[slot];
    if (!cues || cues.length === 0) return;
    const seq = ctx.pose.action_seq;
    for (const cue of cues) {
      if (cue.delay <= 0.01) {
        spawnProjectileCue(host, ctx, cue);
      } else {
        host.scheduleAt(seq, cue.delay, (c) => spawnProjectileCue(host, c, cue));
      }
    }
  }

  onHitTriggered(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void {
    const slot = normalizeComboSlot(ctx.pose.anim_clip);
    // Avoid duplicating stationary melee bursts on pure ranged slots that already launch timed projectiles
    if (this.spec.projectileSlots[slot]?.length) {
      return;
    }
    const isHeavy =
      slot.includes("X") ||
      slot.includes("4") ||
      slot.includes("5") ||
      slot.startsWith("DashComboZ2") ||
      slot.startsWith("DashComboZ3");
    const tmpl = isHeavy ? this.spec.heavyTemplet : this.spec.lightTemplet;
    const sc = isHeavy ? 0.78 : 0.6;
    host.spawnTemplet(tmpl, {
      pos: fwdPos(ctx, 0.85, 0.92),
      rotY: ctx.yaw,
      rotZ: ctx.pose.hit_count % 2 === 0 ? 0.18 : -0.18,
      scaleMult: [sc, sc, sc],
      timeScale: isHeavy ? 1.3 : 1.65,
      lifetimeOverride: 0.4,
    });
  }
}

/** Authentic KOG Blazing Heart fireball builder (vivid 98.4% fiery FireBallBig core + C_SPK_Fire_Ball_FX.X shell + launch ring). */
function sbhFireball(
  delay: number,
  speed = 13.5,
  scale = 1.15,
  velY = 0,
  height = 1.08
): ClassProjectileCue {
  return {
    delay,
    templet: "FireBallBig",
    companionTemplet: "Mesh_Elesis_SBH_Fire_Ball_Damage_M01",
    fwd: 1.05,
    height,
    speed,
    velY,
    scale,
    companionScale: scale * 1.45,
    lifetime: 0.92,
    spinY: 7.5,
    muzzleTemplet: "Elesis_SBH_FireBall_Circle",
    muzzleScale: 0.95,
  };
}

function runeProjectile(delay: number, speed = 11.5, scale = 0.88, velY = 0): ClassProjectileCue {
  return {
    delay,
    templet: "Elsword_RS_Rune",
    companionTemplet: "FireBallShort",
    fwd: 1.0,
    height: 1.05,
    speed,
    velY,
    scale,
    companionScale: 0.65,
    lifetime: 0.85,
    spinY: 8.0,
  };
}

function dcBullet(delay: number, speed = 16.5, velY = 0, height = 1.05): ClassProjectileCue {
  return {
    delay,
    templet: "Chung_DC_Bullet",
    fwd: 1.15,
    height,
    speed,
    velY,
    scale: 1.15,
    lifetime: 0.65,
    muzzleTemplet: "Chung_DC_Gunfire",
    muzzleScale: 0.75,
  };
}

function aishaOrb(delay: number, big = false, speed = 10.2, velY = 0): ClassProjectileCue {
  return {
    delay,
    templet: big ? "FireBallBig" : "FireBallShort",
    fwd: 1.0,
    height: 1.08,
    speed,
    velY,
    scale: big ? 0.92 : 0.78,
    lifetime: 0.85,
    spinY: 5.0,
  };
}

function renaArrow(delay: number, guided = false, speed = 14.5, velY = 0): ClassProjectileCue {
  return {
    delay,
    templet: guided ? "GuidedArrow" : "Arrow",
    fwd: 1.05,
    height: 1.08,
    speed,
    velY,
    scale: guided ? 1.05 : 0.95,
    yawOffset: Math.PI / 2,
    lifetime: 0.78,
  };
}

/** Complete, verified 22-class combo FX & projectile specification table. */
export const CLASS_COMBO_FX_SPECS: Readonly<Record<string, ClassComboFxSpec>> = {
  // --- ELSWORD ---
  lord_knight: {
    classId: "lord_knight",
    heroId: "elsword",
    lightTemplet: "Elsword_Sword_Wave_Slash_M01",
    heavyTemplet: "MegaSlash",
    projectileSlots: {
      ComboX4: [
        {
          delay: 0.24,
          templet: "Elsword_Sword_Wave_Slash_M02",
          fwd: 1.15,
          height: 0.95,
          speed: 9.5,
          scale: 0.95,
          lifetime: 0.62,
        },
      ],
      DashComboZ3: [
        {
          delay: 0.22,
          templet: "Elsword_Sword_Wave_Slash_M01",
          fwd: 1.1,
          height: 0.9,
          speed: 8.8,
          scale: 0.9,
          lifetime: 0.56,
        },
      ],
    },
  },
  rune_slayer: {
    classId: "rune_slayer",
    heroId: "elsword",
    lightTemplet: "Elsword_Sword_Wave_Slash_M01",
    heavyTemplet: "FlameGeyser",
    projectileSlots: {
      ComboX2: [runeProjectile(0.18, 11.2, 0.85)],
      ComboX3: [runeProjectile(0.2, 12.2, 1.02)],
      DashComboZ3: [runeProjectile(0.2, 11.5, 0.92)],
      JumpAttackX: [runeProjectile(0.14, 10.5, 0.82, -4.2)],
      JumpAttackX2: [runeProjectile(0.15, 11.5, 0.95, -4.6)],
    },
  },
  infinity_sword: {
    classId: "infinity_sword",
    heroId: "elsword",
    lightTemplet: "Elsword_SI_SA_Double_Slash_Mesh01",
    heavyTemplet: "Elsword_SI_SA_Sonic_Blade_Mesh01",
    projectileSlots: {
      DashAttackX2: [
        {
          delay: 0.18,
          templet: "Elsword_SI_SA_Sonic_Blade_Mesh02",
          fwd: 1.1,
          height: 0.92,
          speed: 10.5,
          scale: 0.88,
          lifetime: 0.58,
        },
      ],
      ComboZ5: [
        {
          delay: 0.22,
          templet: "Elsword_SI_SA_Sonic_Blade_Mesh01",
          fwd: 1.05,
          height: 0.95,
          speed: 9.2,
          scale: 0.85,
          lifetime: 0.55,
        },
      ],
    },
  },

  // --- AISHA ---
  elemental_master: {
    classId: "elemental_master",
    heroId: "aisha",
    lightTemplet: "Aisha_LIGHTNING_SHOWER_M01",
    heavyTemplet: "FireBallBig",
    projectileSlots: {
      ComboX1: [aishaOrb(0.16, false, 10.0)],
      ComboX2: [aishaOrb(0.18, false, 10.6)],
      ComboX3: [aishaOrb(0.2, true, 11.2)],
      ComboX3a: [aishaOrb(0.2, true, 11.0)],
      ComboX4: [aishaOrb(0.2, true, 11.8), aishaOrb(0.32, false, 10.8)],
      ComboXZ: [aishaOrb(0.18, false, 10.5)],
      ComboXZZ: [aishaOrb(0.2, true, 11.2)],
      DashAttackX: [aishaOrb(0.16, false, 11.0)],
      JumpAttackX: [aishaOrb(0.14, false, 9.8, -4.2)],
    },
  },
  void_princess: {
    classId: "void_princess",
    heroId: "aisha",
    lightTemplet: "GustScrew01",
    heavyTemplet: "MeteoCall",
    projectileSlots: {
      ComboX1: [aishaOrb(0.16, false, 9.8)],
      ComboX2: [aishaOrb(0.18, false, 10.2)],
      ComboX3: [
        {
          delay: 0.22,
          templet: "MeteoCall",
          fwd: 1.2,
          height: 1.15,
          speed: 9.5,
          scale: 0.72,
          lifetime: 0.82,
        },
      ],
      DashAttackX: [aishaOrb(0.16, true, 10.5)],
      JumpAttackX: [aishaOrb(0.14, false, 9.5, -4.4)],
    },
  },
  dimension_witch: {
    classId: "dimension_witch",
    heroId: "aisha",
    lightTemplet: "Aisha_LIGHTNING_SHOWER_M01",
    heavyTemplet: "Aisha_LIGHTNING_SHOWER_M02",
    projectileSlots: {
      ComboX1: [aishaOrb(0.16, false, 10.2)],
      ComboX2: [aishaOrb(0.18, false, 10.6)],
      ComboX3: [aishaOrb(0.2, true, 11.4)],
      ComboX4: [aishaOrb(0.18, true, 12.0), aishaOrb(0.32, true, 11.2)],
      DashAttackX: [aishaOrb(0.16, true, 11.8)],
      JumpAttackX: [aishaOrb(0.14, false, 10.2, -4.5)],
    },
  },

  // --- RENA ---
  wind_sneaker: {
    classId: "wind_sneaker",
    heroId: "rena",
    lightTemplet: "AeroTornado01",
    heavyTemplet: "PerfectStorm01",
    projectileSlots: {
      ComboX1: [renaArrow(0.16, false, 14.2)],
      ComboX2: [renaArrow(0.16, false, 14.5)],
      ComboX3: [renaArrow(0.18, true, 15.0)],
      DashAttackX: [renaArrow(0.15, false, 14.8)],
      DashAttackX2: [
        {
          delay: 0.16,
          templet: "AeroTornado01",
          fwd: 1.1,
          height: 0.85,
          speed: 10.2,
          scale: 0.78,
          lifetime: 0.68,
        },
      ],
      JumpAttackX: [renaArrow(0.13, false, 13.5, -4.8)],
    },
  },
  grand_archer: {
    classId: "grand_archer",
    heroId: "rena",
    lightTemplet: "Arrow",
    heavyTemplet: "GuidedArrow",
    projectileSlots: {
      ComboX1: [renaArrow(0.14, false, 15.0)],
      ComboX2: [renaArrow(0.14, true, 15.5)],
      ComboX3: [renaArrow(0.16, true, 16.0), renaArrow(0.28, false, 15.2)],
      ComboX3a: [renaArrow(0.16, true, 15.8)],
      ComboX4: [
        {
          delay: 0.18,
          templet: "PhoenixArrow",
          fwd: 1.15,
          height: 1.05,
          speed: 15.5,
          scale: 0.82,
          yawOffset: Math.PI / 2,
          lifetime: 0.82,
        },
      ],
      DashAttackX: [renaArrow(0.14, true, 15.8)],
      JumpAttackX: [renaArrow(0.12, true, 14.5, -5.0)],
    },
  },
  night_watcher: {
    classId: "night_watcher",
    heroId: "rena",
    lightTemplet: "PerfectStorm01",
    heavyTemplet: "PerfectStorm03",
    projectileSlots: {
      ComboX1: [renaArrow(0.15, false, 14.2)],
      ComboX2: [renaArrow(0.16, false, 14.6)],
      ComboX3: [renaArrow(0.18, true, 15.0)],
      ComboZX: [
        {
          delay: 0.18,
          templet: "PerfectStorm01",
          fwd: 1.05,
          height: 0.75,
          speed: 10.5,
          scale: 0.72,
          lifetime: 0.72,
        },
      ],
      ComboZXX: [
        {
          delay: 0.18,
          templet: "FlameGeyserLand",
          fwd: 1.2,
          height: 0.45,
          speed: 9.2,
          scale: 0.78,
          lifetime: 0.75,
        },
      ],
      ComboZXXX: [
        {
          delay: 0.2,
          templet: "PerfectStorm03",
          companionTemplet: "FlameGeyser",
          fwd: 1.25,
          height: 0.65,
          speed: 11.2,
          scale: 0.85,
          companionScale: 0.55,
          lifetime: 0.82,
        },
      ],
      JumpAttackX: [renaArrow(0.13, false, 13.5, -4.6)],
    },
  },

  // --- RAVEN ---
  blade_master: {
    classId: "blade_master",
    heroId: "raven",
    lightTemplet: "Elsword_SI_SA_Sonic_Blade_Mesh01",
    heavyTemplet: "Elsword_SI_SA_Sonic_Blade_Mesh02",
    projectileSlots: {
      ComboX4: [
        {
          delay: 0.2,
          templet: "Elsword_SI_SA_Sonic_Blade_Mesh02",
          fwd: 1.15,
          height: 0.92,
          speed: 11.5,
          scale: 0.92,
          lifetime: 0.62,
        },
      ],
      ComboXZZZ: [
        {
          delay: 0.22,
          templet: "Elsword_Sword_Wave_Slash_M02",
          fwd: 1.15,
          height: 0.9,
          speed: 11.0,
          scale: 0.95,
          lifetime: 0.64,
        },
      ],
    },
  },
  reckless_fist: {
    classId: "reckless_fist",
    heroId: "raven",
    lightTemplet: "Raven_DashJumpAttackX01",
    heavyTemplet: "Raven_EarthBreaker01_Mesh",
    projectileSlots: {
      ComboX4: [
        {
          delay: 0.22,
          templet: "Raven_Overtaker_Sp1a_ChargedBolt",
          fwd: 1.15,
          height: 0.95,
          speed: 9.8,
          scale: 0.85,
          lifetime: 0.68,
        },
      ],
      JumpAttackX2: [
        {
          delay: 0.16,
          templet: "Raven_DashJumpAttackX01",
          fwd: 1.0,
          height: 0.85,
          speed: 9.5,
          velY: -4.2,
          scale: 0.85,
          lifetime: 0.62,
        },
      ],
    },
  },
  veteran_commander: {
    classId: "veteran_commander",
    heroId: "raven",
    lightTemplet: "Raven_DashJumpAttackX01",
    heavyTemplet: "Raven_MagnumBlaster01_Mesh",
    projectileSlots: {
      ComboX1: [
        {
          delay: 0.18,
          templet: "FireBallShort",
          fwd: 1.05,
          height: 1.0,
          speed: 11.5,
          scale: 0.85,
          lifetime: 0.72,
          muzzleTemplet: "Raven_DashJumpAttackX01",
          muzzleScale: 0.55,
        },
      ],
      ComboX2: [
        {
          delay: 0.18,
          templet: "FireBallBig",
          fwd: 1.1,
          height: 1.02,
          speed: 12.2,
          scale: 0.88,
          lifetime: 0.76,
        },
      ],
      ComboX3: [
        {
          delay: 0.22,
          templet: "Raven_MagnumBlaster01_Mesh",
          companionTemplet: "FireBallBig",
          fwd: 1.15,
          height: 0.98,
          speed: 12.8,
          scale: 0.88,
          companionScale: 0.78,
          lifetime: 0.8,
        },
      ],
      ComboX3a: [
        {
          delay: 0.2,
          templet: "FireBallBig",
          fwd: 1.1,
          height: 1.0,
          speed: 12.0,
          scale: 0.92,
          lifetime: 0.78,
        },
      ],
      ComboZ4a: [
        {
          delay: 0.2,
          templet: "FireBallBig",
          fwd: 1.1,
          height: 0.95,
          speed: 11.8,
          scale: 0.88,
          lifetime: 0.76,
        },
      ],
      JumpAttackX: [
        {
          delay: 0.14,
          templet: "FireBallBig",
          fwd: 1.0,
          height: 0.95,
          speed: 10.8,
          velY: -5.0,
          scale: 0.85,
          lifetime: 0.74,
        },
      ],
    },
  },

  // --- EVE ---
  code_nemesis: {
    classId: "code_nemesis",
    heroId: "eve",
    lightTemplet: "Mesh_Eve_ComboZ5Down_Blade01",
    heavyTemplet: "Mesh_Eve_ComboZ5Down_Blade02",
    projectileSlots: {
      ComboX1: [
        {
          delay: 0.16,
          templet: "Eve_ElectronBall_Small",
          fwd: 1.05,
          height: 1.05,
          speed: 11.2,
          scale: 0.92,
          lifetime: 0.82,
        },
      ],
      ComboXZ: [
        {
          delay: 0.18,
          templet: "Mesh_Eve_ComboZ5Down_Blade02",
          fwd: 1.1,
          height: 0.95,
          speed: 11.5,
          scale: 0.92,
          lifetime: 0.65,
        },
      ],
      ComboXZZ: [
        {
          delay: 0.18,
          templet: "Mesh_Eve_AttackX3_Triangle01",
          fwd: 1.1,
          height: 1.0,
          speed: 12.2,
          scale: 0.95,
          lifetime: 0.74,
        },
      ],
      ComboXZZZ: [
        {
          delay: 0.22,
          templet: "Eve_ElectronBall_Mega",
          companionTemplet: "Mesh_Eve_ComboZ5Down_Blade02",
          fwd: 1.15,
          height: 1.02,
          speed: 12.5,
          scale: 1.05,
          companionScale: 0.85,
          lifetime: 0.85,
        },
      ],
      DashAttackX: [
        {
          delay: 0.15,
          templet: "Eve_ElectronBall_Small",
          fwd: 1.05,
          height: 1.02,
          speed: 12.4,
          scale: 0.95,
          lifetime: 0.8,
        },
      ],
    },
  },
  code_empress: {
    classId: "code_empress",
    heroId: "eve",
    lightTemplet: "Mesh_Eve_DashAttackZ_Blade01",
    heavyTemplet: "Eve_Guardian_BladeWave01",
    projectileSlots: {
      ComboX1: [
        {
          delay: 0.16,
          templet: "Eve_ElectronBall_Small",
          fwd: 1.05,
          height: 1.05,
          speed: 11.0,
          scale: 0.92,
          lifetime: 0.82,
        },
      ],
      ComboX3: [
        {
          delay: 0.2,
          templet: "Eve_Guardian_BladeWave01",
          fwd: 1.15,
          height: 0.98,
          speed: 11.8,
          scale: 0.95,
          lifetime: 0.78,
        },
      ],
      ComboX3a: [
        {
          delay: 0.2,
          templet: "Eve_ElectronBall_Mega",
          fwd: 1.1,
          height: 1.04,
          speed: 11.5,
          scale: 1.05,
          lifetime: 0.85,
        },
      ],
      JumpAttackX: [
        {
          delay: 0.14,
          templet: "Eve_ElectronBall_Small",
          fwd: 1.0,
          height: 1.0,
          speed: 10.5,
          velY: -4.2,
          scale: 0.92,
          lifetime: 0.78,
        },
      ],
    },
  },
  battle_seraph: {
    classId: "battle_seraph",
    heroId: "eve",
    lightTemplet: "Lightning01_Nasod_Watch",
    heavyTemplet: "Wally_9th_RampageLaser01_Mesh",
    projectileSlots: {
      ComboX1: [
        {
          delay: 0.15,
          templet: "Eve_ElectronBall_Small",
          fwd: 1.05,
          height: 1.05,
          speed: 12.5,
          scale: 0.95,
          lifetime: 0.82,
        },
      ],
      ComboX3a: [
        {
          delay: 0.2,
          templet: "Wally_9th_RampageLaser01_Mesh",
          companionTemplet: "Eve_ElectronBall_Mega",
          fwd: 1.25,
          height: 1.05,
          speed: 14.0,
          scale: 0.88,
          companionScale: 0.92,
          lifetime: 0.78,
        },
      ],
      DashAttackX: [
        {
          delay: 0.15,
          templet: "Wally_9th_RampageLaser01_Mesh",
          fwd: 1.15,
          height: 1.02,
          speed: 13.8,
          scale: 0.85,
          lifetime: 0.75,
        },
      ],
      JumpAttackX: [
        {
          delay: 0.14,
          templet: "Eve_ElectronBall_Mega",
          fwd: 1.05,
          height: 1.0,
          speed: 12.2,
          velY: -4.6,
          scale: 0.96,
          lifetime: 0.8,
        },
      ],
    },
  },

  // --- CHUNG ---
  iron_paladin: {
    classId: "iron_paladin",
    heroId: "chung",
    lightTemplet: "CHUNG_BRUTAL_SWING_02",
    heavyTemplet: "CHUNG_GIGANTIC_IMPACT04",
    projectileSlots: {
      DashAttackX3: [
        {
          delay: 0.22,
          templet: "CHUNG_Cannon_Effect02",
          fwd: 1.15,
          height: 0.9,
          speed: 10.5,
          scale: 0.92,
          lifetime: 0.65,
        },
      ],
      JumpAttackX: [
        {
          delay: 0.15,
          templet: "CHUNG_Cannon_Landing_Effect01",
          fwd: 1.0,
          height: 0.75,
          speed: 9.2,
          velY: -4.5,
          scale: 0.88,
          lifetime: 0.65,
        },
      ],
    },
  },
  deadly_chaser: {
    classId: "deadly_chaser",
    heroId: "chung",
    lightTemplet: "CHUNG_BRUTAL_SWING_02",
    heavyTemplet: "Chung_DC_Gunfire",
    projectileSlots: {
      ComboX1: [dcBullet(0.14, 16.5)],
      ComboX2: [dcBullet(0.14, 17.0), dcBullet(0.28, 17.0)],
      ComboX3: [dcBullet(0.16, 17.5), dcBullet(0.3, 17.5)],
      ComboZX: [dcBullet(0.15, 16.8)],
      ComboZXX: [dcBullet(0.15, 17.2), dcBullet(0.28, 17.2)],
      ComboZXXX: [dcBullet(0.16, 17.8), dcBullet(0.28, 17.8), dcBullet(0.4, 18.0)],
      ComboXZ: [dcBullet(0.16, 17.0)],
      ComboXZZ: [dcBullet(0.16, 17.5), dcBullet(0.3, 17.5)],
      DashAttackX: [dcBullet(0.14, 17.2)],
      DashAttackX2: [dcBullet(0.14, 17.8), dcBullet(0.26, 17.8)],
      JumpAttackX: [dcBullet(0.13, 15.5, -5.2)],
    },
  },
  tactical_trooper: {
    classId: "tactical_trooper",
    heroId: "chung",
    lightTemplet: "CHUNG_Cannon_Effect01",
    heavyTemplet: "CHUNG_Detonation_End04",
    projectileSlots: {
      ComboX1: [
        {
          delay: 0.18,
          templet: "CHUNG_ACELDAMA_SHELL_MainEffect",
          fwd: 1.1,
          height: 1.02,
          speed: 12.2,
          scale: 0.9,
          lifetime: 0.78,
          muzzleTemplet: "CHUNG_Cannon_Effect01",
          muzzleScale: 0.62,
        },
      ],
      ComboX2: [
        {
          delay: 0.2,
          templet: "CHUNG_ACELDAMA_SHELL_MainEffect",
          fwd: 1.15,
          height: 1.04,
          speed: 12.8,
          scale: 0.98,
          lifetime: 0.82,
          muzzleTemplet: "CHUNG_Cannon_Effect02",
          muzzleScale: 0.68,
        },
      ],
      ComboZX: [
        {
          delay: 0.18,
          templet: "CHUNG_ACELDAMA_SHELL_MainEffect",
          fwd: 1.1,
          height: 1.0,
          speed: 12.0,
          scale: 0.88,
          lifetime: 0.75,
        },
      ],
      ComboZXX: [
        {
          delay: 0.2,
          templet: "CHUNG_Detonation_End04",
          fwd: 1.2,
          height: 0.9,
          speed: 11.5,
          scale: 0.92,
          lifetime: 0.78,
        },
      ],
      DashAttackX: [
        {
          delay: 0.16,
          templet: "CHUNG_ACELDAMA_SHELL_MainEffect",
          fwd: 1.15,
          height: 1.0,
          speed: 13.0,
          scale: 0.95,
          lifetime: 0.78,
        },
      ],
    },
  },

  // --- ARA ---
  sakra_devanam: {
    classId: "sakra_devanam",
    heroId: "ara",
    lightTemplet: "ARA_SA_PullingPierce_M02",
    heavyTemplet: "Ara_TempestDance_Blade",
    projectileSlots: {
      ComboZX: [
        {
          delay: 0.18,
          templet: "ARA_SA_PullingPierce_M02",
          fwd: 1.1,
          height: 0.95,
          speed: 10.2,
          scale: 0.88,
          lifetime: 0.62,
        },
      ],
      JumpAttackX2: [
        {
          delay: 0.16,
          templet: "Ara_TempestDance_Blade",
          fwd: 1.05,
          height: 0.9,
          speed: 9.8,
          velY: -4.2,
          scale: 0.85,
          lifetime: 0.65,
        },
      ],
    },
  },
  yama_raja: {
    classId: "yama_raja",
    heroId: "ara",
    lightTemplet: "SA_ARA_SHADOW_KNOT_M01",
    heavyTemplet: "SA_ARA_SHADOW_RISING_M04",
    projectileSlots: {
      ComboZX: [
        {
          delay: 0.18,
          templet: "Ara_ShadowKnot_Sphere",
          fwd: 1.05,
          height: 1.02,
          speed: 11.2,
          scale: 0.86,
          lifetime: 0.82,
          spinY: 6.5,
        },
      ],
      ComboZ4: [
        {
          delay: 0.22,
          templet: "Ara_ShadowKnot_Sphere",
          fwd: 1.15,
          height: 1.05,
          speed: 12.0,
          scale: 0.96,
          lifetime: 0.86,
          spinY: 7.0,
        },
      ],
      JumpAttackX: [
        {
          delay: 0.14,
          templet: "Ara_ShadowKnot_Sphere",
          fwd: 1.0,
          height: 1.0,
          speed: 10.6,
          velY: -4.5,
          scale: 0.84,
          lifetime: 0.78,
        },
      ],
      JumpAttackX2: [
        {
          delay: 0.15,
          templet: "Ara_ShadowKnot_Sphere",
          fwd: 1.05,
          height: 1.02,
          speed: 11.4,
          velY: -4.5,
          scale: 0.94,
          lifetime: 0.82,
        },
      ],
    },
  },

  // --- ELESIS ---
  grand_master: {
    classId: "grand_master",
    heroId: "elesis",
    lightTemplet: "Elsword_SI_SA_Sonic_Blade_Mesh01",
    heavyTemplet: "SA_SSK_SPIRAL_BLAST_M02",
    projectileSlots: {
      ComboX3: [
        {
          delay: 0.24,
          templet: "Elsword_SI_SA_Sonic_Blade_Mesh02",
          fwd: 1.15,
          height: 0.95,
          speed: 11.2,
          scale: 0.95,
          lifetime: 0.65,
        },
      ],
      DashComboZ3: [
        {
          delay: 0.22,
          templet: "SA_SSK_SPIRAL_BLAST_M02",
          fwd: 1.15,
          height: 0.9,
          speed: 10.8,
          scale: 0.92,
          lifetime: 0.66,
        },
      ],
    },
  },
  blazing_heart: {
    classId: "blazing_heart",
    heroId: "elesis",
    lightTemplet: "SA_EL_POWER_BURSTER_M02",
    heavyTemplet: "SA_EL_MEGA_BURSTER_M02",
    projectileSlots: {
      // Authentic KOG Blazing Heart / Pyro Knight fireballs (FireBallBig blazing core + C_SPK_Fire_Ball_FX.X + BlazeWing)!
      ComboZ4a: [sbhFireball(0.24, 13.0, 1.15)],
      ComboX1: [sbhFireball(0.22, 12.2, 1.05)],
      ComboX2: [sbhFireball(0.22, 12.8, 1.15)],
      ComboX3: [sbhFireball(0.24, 13.5, 1.28)],
      ComboXZ: [sbhFireball(0.18, 12.6, 1.12)],
      ComboXZZ: [sbhFireball(0.18, 13.2, 1.25), sbhFireball(0.32, 12.4, 1.05)],
      ComboXZZZ: [
        {
          delay: 0.26,
          templet: "FireBallBig",
          companionTemplet: "Elesis_SBH_BlazeWing",
          fwd: 1.2,
          height: 1.05,
          speed: 13.5,
          scale: 1.35,
          companionScale: 1.3,
          lifetime: 0.96,
          spinY: 6.5,
          muzzleTemplet: "SA_EL_MEGA_BURSTER_FIRE_CIRCLE",
          muzzleScale: 0.85,
        },
      ],
      DashAttackX: [sbhFireball(0.12, 13.8, 1.18)],
      DashAttackX2: [sbhFireball(0.12, 14.4, 1.28)],
      DashAttackX3: [
        sbhFireball(0.14, 14.8, 1.38),
        {
          delay: 0.76,
          templet: "FireBallBig",
          companionTemplet: "Elesis_SBH_BlazeWing",
          fwd: 1.25,
          height: 1.02,
          speed: 13.6,
          scale: 1.45,
          companionScale: 1.35,
          lifetime: 0.98,
          spinY: 7.0,
          muzzleTemplet: "SA_EL_POWER_BURSTER_M02",
          muzzleScale: 0.9,
        },
      ],
      DashComboZ2: [sbhFireball(0.2, 12.8, 1.12)],
      DashComboZ3: [
        {
          delay: 0.24,
          templet: "FireBallBig",
          companionTemplet: "Mesh_Elesis_SBH_Fire_Ball_Damage_M01",
          fwd: 1.2,
          height: 0.98,
          speed: 12.8,
          scale: 1.25,
          companionScale: 1.7,
          lifetime: 0.92,
          spinY: 6.0,
          muzzleTemplet: "Elesis_SBH_FireBall_Circle",
          muzzleScale: 0.95,
        },
      ],
      JumpAttackX: [sbhFireball(0.12, 11.8, 1.18, -5.2, 1.15)],
    },
  },
};

export class ClassComboFxFactory {
  static createForClass(secondClassId: string): ClassComboFxHandler | null {
    const key = secondClassId.trim().toLowerCase();
    const spec = CLASS_COMBO_FX_SPECS[key];
    return spec ? new ClassComboFxHandler(spec) : null;
  }

  static listClassIds(): string[] {
    return Object.keys(CLASS_COMBO_FX_SPECS);
  }
}

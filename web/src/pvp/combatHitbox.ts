/**
 * Deterministic 2.5D Fighting-Game Hitbox & Hurtbox Collision Engine (`combatHitbox.ts`).
 *
 * Uses authentic KOG character hurtbox dimensions (`UNIT_WIDTH = 77cm`, `UNIT_HEIGHT = 165cm`
 * from `PVP_HERO_LOW.lua`) and oriented 2.5D rail-projected OBB intersection so melee combos,
 * launchers, and Special Actives connect accurately across both flat and curved arena stages.
 * Zero DOM / Three.js dependencies (100% unit-testable in Node).
 */

import type { HitReactionKind } from "../wasm/coreBridge.ts";
import { combatFrameData } from "./combatFrameData.ts";

export interface BoxVolume25D {
  /** World-space center in KOG cm `(x, y, z)`. */
  center: [number, number, number];
  /** Unit rail tangent `(tx, tz)` in XZ plane. */
  axisXZ: [number, number];
  /** Half-extent along the 2.5D rail axis (cm). */
  halfLength: number;
  /** Half-extent vertically (cm). */
  halfHeight: number;
  /** Half-extent perpendicular to the 2.5D rail (cm). */
  halfDepth: number;
}

export interface AttackHitboxSpec extends BoxVolume25D {
  damage: number;
  knockbackX: number;
  knockbackY: number;
  hitstunSecs: number;
  hitstopSecs: number;
  reactionType: HitReactionKind;
  hitType: string;
  launchVx: number;
  launchVy: number;
  kdValue: number;
  isSpecial: boolean;
  label: string;
}

export interface ClassifiedReaction {
  reactionType: HitReactionKind;
  launchVx: number;
  launchVy: number;
  kdValue: number;
  hitstunSecs: number;
  hitstopSecs: number;
  hitType: string;
}

/** Authentic KOG `RT_FLY` sweeping blow-away knockdowns (from ClientScript/Major/*.lua). */
const FLY_KNOCKDOWN_PATTERNS = [
  "COMBOZ4A",
  "LK_COMBOX4",
  "COMBOX4",
  "LWS_COMBOZ5FRONT",
  "COMBOZZZZ",
  "COMBOZZZX_END",
  "DASH_COMBO_ZZ",
  "ST_COMBOX5A",
  "MEGA_SLASH",
  "MEGASLASH",
  "LUNA_BLADE",
  "STORM_BLADE",
  "UNLIMITED_BLADE",
  "DOUBLE_SLASH",
  "GIGA_DRIVE",
  "HYPER_SONIC",
  "IGNIS_CRUSHER",
  "ANCIENT_FIRE",
];

/** Authentic KOG `RT_DOWN` hard knockdowns (from ClientScript/Major/*.lua). */
const KNOCKDOWN_PATTERNS = [
  "COMBOZ4",
  "COMBOX3",
  "JUMPATTACKX",
  "DASHCOMBOZ2",
  "ARMAGEDDON_BLADE",
  "WINDMILL",
  "BLOODY_ACCEL",
  "SWALLOW_ASSAULT",
  "VIOLENT_ATTACK",
  "DIVE_KICK",
  "SHOOTING_STAR",
];

/** Authentic KOG `RT_UP` upward juggle launchers (from ClientScript/Major/*.lua & PVP_HERO_*.lua). */
const LAUNCHER_PATTERNS = [
  "COMBOX3A",
  "DASHATTACKX",
  "DASH_COMBO_X",
  "COMBOZ3A2",
  "ST_DASHCOMBOZ3",
  "COMBOZ4UP",
  "ST_COMBOZ4UP",
  "COMBOZZX",
  "COMBO_ZZZZ",
  "KNIGHT_DASHCOMBOZ3A",
  "KNIGHT_DASHJUMPCOMBOX3",
  "SI_A_EL_DODGE_AND_SLASH",
  "FLAME_GEYSER",
  "FLAMEGEYSER",
  "RISING_SLASH",
  "RISINGSLASH",
  "ASSAULT_SLASH",
  "ASSAULTSLASH",
  "SHARP_FALL",
  "SPINNING_KICK",
  "BURST_WAVE",
  "PHOENIX_STRIKE",
  "SCALDIC_SWORD",
  "FIRE_PLAY",
  "BLAZING_DANCE",
  "SHADOW_KNOT",
  "FLYING_KITE",
  "MATCHLESS_TRUTH",
  "TIGER_STANCE",
  "DRAGON_STANCE",
  "POWER_ASSAULT",
  "SHOCKWAVE",
  "UPPER",
  "LAUNCH",
  "RISE",
];

/**
 * Classifies an Elsword combo or skill into its authentic KOG hit-reaction physics.
 * Queries extracted KOG ClientScript Lua frame data (`combatFrameData`) first when `heroId`
 * is provided, falling back cleanly to verified KOG pattern tables.
 */
export function classifyAttackReaction(
  clipName: string,
  actionName: string,
  isSpecial: boolean,
  heroId?: string
): ClassifiedReaction {
  if (heroId) {
    const fd = combatFrameData.getHeroClip(heroId, clipName);
    if (fd) {
      const isLauncher = fd.reaction_type === "launch";
      const isFly = fd.reaction_type === "fly_knockdown";
      const isKd = fd.reaction_type === "knockdown";
      return {
        reactionType: fd.reaction_type,
        launchVx: fd.back_speed_x || (isFly ? 1400 : isKd ? 740 : isLauncher ? 740 : 400),
        launchVy: fd.back_speed_y || (isLauncher ? 1750 : isFly ? 1150 : isKd ? 920 : 0),
        kdValue: fd.force_down,
        hitstunSecs: isSpecial ? 0.56 : fd.reaction_type === "heavy" ? 0.42 : 0.34,
        hitstopSecs: fd.hitstop_secs,
        hitType: fd.hit_type,
      };
    }
  }

  const key = `${clipName} ${actionName}`.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  const compact = `${clipName}${actionName}`.toUpperCase().replace(/[^A-Z0-9]+/g, "");

  // Check exact KOG RT_UP launchers BEFORE RT_DOWN prefixes (e.g. ComboX3a before ComboX3, ComboZ4Up before ComboZ4!)
  for (const pat of LAUNCHER_PATTERNS) {
    const pCompact = pat.replace(/_/g, "");
    if (key.includes(pat) || compact.includes(pCompact)) {
      return {
        reactionType: "launch",
        launchVx: isSpecial ? 920 : 740,
        launchVy: isSpecial ? 1850 : 1800,
        kdValue: isSpecial ? 20 : 12,
        hitstunSecs: isSpecial ? 0.54 : 0.42,
        hitstopSecs: isSpecial ? 0.1 : 0.08,
        hitType: "HT_SWORD_SLASH2",
      };
    }
  }

  for (const pat of FLY_KNOCKDOWN_PATTERNS) {
    const pCompact = pat.replace(/_/g, "");
    if (key.includes(pat) || compact.includes(pCompact)) {
      return {
        reactionType: "fly_knockdown",
        launchVx: isSpecial ? 1480 : 1650,
        launchVy: isSpecial ? 1200 : 1150,
        kdValue: 100,
        hitstunSecs: isSpecial ? 0.65 : 0.5,
        hitstopSecs: isSpecial ? 0.12 : 0.09,
        hitType: "HT_SWORD_SLASH2",
      };
    }
  }

  for (const pat of KNOCKDOWN_PATTERNS) {
    const pCompact = pat.replace(/_/g, "");
    if (key.includes(pat) || compact.includes(pCompact)) {
      return {
        reactionType: "knockdown",
        launchVx: isSpecial ? 1110 : 740,
        launchVy: isSpecial ? 1050 : 920,
        kdValue: 100,
        hitstunSecs: isSpecial ? 0.62 : 0.48,
        hitstopSecs: isSpecial ? 0.12 : 0.09,
        hitType: "HT_SWORD_SLASH2",
      };
    }
  }

  if (isSpecial) {
    return {
      reactionType: "launch",
      launchVx: 820,
      launchVy: 1750,
      kdValue: 24,
      hitstunSecs: 0.56,
      hitstopSecs: 0.1,
      hitType: "HT_SWORD_SLASH2",
    };
  }

  const isHeavy = compact.includes("COMBOX") || compact.includes("DASHCOMBOZ1") || key.startsWith("SK_") || key.startsWith("SI_");
  if (isHeavy) {
    return {
      reactionType: "heavy",
      launchVx: 740,
      launchVy: 0,
      kdValue: 15,
      hitstunSecs: 0.4,
      hitstopSecs: 0.08,
      hitType: "HT_SWORD_SLASH",
    };
  }

  return {
    reactionType: "flinch",
    launchVx: 480,
    launchVy: 0,
    kdValue: 8,
    hitstunSecs: 0.34,
    hitstopSecs: 0.055,
    hitType: "HT_SWORD_SLASH",
  };
}

export const DEFAULT_HURTBOX_HALF_WIDTH = 44; // ~88cm total width (UNIT_WIDTH 77 + padding)
export const DEFAULT_HURTBOX_HALF_HEIGHT = 86; // ~172cm total height (UNIT_HEIGHT 165)
export const DEFAULT_HURTBOX_HALF_DEPTH = 90;

export function normalizeRailAxis(tangent: readonly [number, number, number]): [number, number] {
  const len = Math.hypot(tangent[0], tangent[2]);
  if (len < 1e-4) return [1, 0];
  return [tangent[0] / len, tangent[2] / len];
}

export function buildFighterHurtbox(
  pos: readonly [number, number, number],
  tangent: readonly [number, number, number],
  scale = 1.0
): BoxVolume25D {
  const halfHeight = DEFAULT_HURTBOX_HALF_HEIGHT * scale;
  return {
    center: [pos[0], pos[1] + halfHeight, pos[2]],
    axisXZ: normalizeRailAxis(tangent),
    halfLength: DEFAULT_HURTBOX_HALF_WIDTH * scale,
    halfHeight,
    halfDepth: DEFAULT_HURTBOX_HALF_DEPTH,
  };
}

export function buildForwardHitbox(opts: {
  pos: readonly [number, number, number];
  tangent: readonly [number, number, number];
  isRight: boolean;
  offsetForward: number;
  offsetY: number;
  halfLength: number;
  halfHeight: number;
  halfDepth?: number;
  damage: number;
  knockbackX: number;
  knockbackY: number;
  hitstunSecs: number;
  hitstopSecs?: number;
  reactionType?: HitReactionKind;
  hitType?: string;
  launchVx?: number;
  launchVy?: number;
  kdValue?: number;
  isSpecial: boolean;
  label: string;
}): AttackHitboxSpec {
  const axis = normalizeRailAxis(opts.tangent);
  const dir = opts.isRight ? 1 : -1;
  return {
    center: [
      opts.pos[0] + axis[0] * dir * opts.offsetForward,
      opts.pos[1] + opts.offsetY,
      opts.pos[2] + axis[1] * dir * opts.offsetForward,
    ],
    axisXZ: axis,
    halfLength: opts.halfLength,
    halfHeight: opts.halfHeight,
    halfDepth: opts.halfDepth ?? 150,
    damage: opts.damage,
    knockbackX: opts.knockbackX,
    knockbackY: opts.knockbackY,
    hitstunSecs: opts.hitstunSecs,
    hitstopSecs: opts.hitstopSecs ?? (opts.isSpecial ? 0.09 : 0.055),
    reactionType: opts.reactionType ?? (opts.isSpecial ? "knockdown" : opts.knockbackY >= 200 ? "launch" : "flinch"),
    hitType: opts.hitType ?? "HT_SWORD_SLASH",
    launchVx: opts.launchVx ?? opts.knockbackX,
    launchVy: opts.launchVy ?? opts.knockbackY,
    kdValue: opts.kdValue ?? (opts.isSpecial ? 45 : 15),
    isSpecial: opts.isSpecial,
    label: opts.label,
  };
}

/**
 * Oriented 2.5D Hitbox vs Hurtbox intersection projected onto the attacker's rail axis.
 * Returns `{ hit: true, impactPos }` when the volumes overlap, or `{ hit: false }`.
 */
export function testHitboxVsHurtbox(
  hitbox: BoxVolume25D,
  hurtbox: BoxVolume25D
): { hit: boolean; impactPos: [number, number, number] } {
  const dx = hurtbox.center[0] - hitbox.center[0];
  const dy = hurtbox.center[1] - hitbox.center[1];
  const dz = hurtbox.center[2] - hitbox.center[2];

  const [ax, az] = hitbox.axisXZ;
  const alongRail = Math.abs(dx * ax + dz * az);
  const perpDepth = Math.abs(-dx * az + dz * ax);
  const vert = Math.abs(dy);

  const hit =
    alongRail <= hitbox.halfLength + hurtbox.halfLength &&
    perpDepth <= hitbox.halfDepth + hurtbox.halfDepth &&
    vert <= hitbox.halfHeight + hurtbox.halfHeight;

  const impactPos: [number, number, number] = [
    (hitbox.center[0] + hurtbox.center[0]) * 0.5,
    (hitbox.center[1] + hurtbox.center[1]) * 0.5,
    (hitbox.center[2] + hurtbox.center[2]) * 0.5,
  ];
  return { hit, impactPos };
}

/**
 * Builds the player's active attack hitbox volume from live WASM `PlayerPose` state,
 * authentic extracted KOG Lua frame data (`combat_framedata_manifest.json`), and optional
 * live 3D weapon-bone tip coordinates (`Dummy1_Rhand` / `Bip01_R_Hand`)!
 */
export function buildPlayerActiveHitbox(
  pose: {
    pos: readonly [number, number, number];
    tangent: readonly [number, number, number];
    is_right: boolean;
    anim_clip: string;
    attack_active: boolean;
    is_special_active: boolean;
    awakened_secs: number;
    active_action_name: string;
  },
  opts?: {
    heroId?: string;
    weaponTipWorldPosCm?: readonly [number, number, number] | null;
  }
): AttackHitboxSpec | null {
  if (!pose.attack_active && !pose.is_special_active) return null;
  const heroId = opts?.heroId;
  const awakeMult = pose.awakened_secs > 0 ? 1.2 : 1.0;
  const fd = heroId ? combatFrameData.getHeroClip(heroId, pose.anim_clip) : null;
  const rx = classifyAttackReaction(pose.anim_clip, pose.active_action_name || "", pose.is_special_active, heroId);

  let offsetForward = fd?.hitbox.offset_forward ?? 102;
  let offsetY = fd?.hitbox.offset_y ?? 96;
  let halfLength = fd?.hitbox.half_length ?? 128;
  let halfHeight = fd?.hitbox.half_height ?? 118;
  let halfDepth = 160;
  let damage: number;

  if (pose.is_special_active) {
    offsetForward = fd ? Math.max(145, fd.hitbox.offset_forward) : 165;
    offsetY = fd ? fd.hitbox.offset_y : 112;
    halfLength = fd ? Math.max(220, fd.hitbox.half_length) : 265;
    halfHeight = fd ? Math.max(150, fd.hitbox.half_height) : 165;
    halfDepth = 195;
    damage = Math.round((fd ? Math.max(760, 460 * fd.damage_mult) : 1080) * awakeMult);
  } else {
    const clipU = pose.anim_clip.toUpperCase();
    const isSkill = clipU.startsWith("SK_") || clipU.startsWith("SP") || clipU.startsWith("SI_");
    if (isSkill) {
      offsetForward = fd?.hitbox.offset_forward ?? 135;
      offsetY = fd?.hitbox.offset_y ?? 100;
      halfLength = fd?.hitbox.half_length ?? 185;
      halfHeight = fd?.hitbox.half_height ?? 138;
      halfDepth = 175;
      damage = Math.round((fd ? Math.max(540, 410 * fd.damage_mult) : 760) * awakeMult);
    } else {
      const isHeavy =
        clipU.includes("X") ||
        rx.reactionType === "launch" ||
        rx.reactionType === "fly_knockdown" ||
        rx.reactionType === "knockdown";
      offsetForward = fd?.hitbox.offset_forward ?? (isHeavy ? 114 : 98);
      offsetY = fd?.hitbox.offset_y ?? 96;
      halfLength = fd?.hitbox.half_length ?? (isHeavy ? 142 : 124);
      halfHeight = fd?.hitbox.half_height ?? 118;
      halfDepth = 158;
      damage = Math.round((fd ? Math.max(340, 390 * fd.damage_mult) : isHeavy ? 580 : 410) * awakeMult);
    }
  }

  // Track live animated 3D weapon tip bone along the 2.5D rail & vertical axis when available
  // so wide swings, overhead launchers, and air slashes align to the actual 3D sword/weapon mesh!
  if (opts?.weaponTipWorldPosCm && !pose.is_special_active) {
    const axis = normalizeRailAxis(pose.tangent);
    const dir = pose.is_right ? 1 : -1;
    const dx = opts.weaponTipWorldPosCm[0] - pose.pos[0];
    const dz = opts.weaponTipWorldPosCm[2] - pose.pos[2];
    const boneFwd = (dx * axis[0] + dz * axis[1]) * dir;
    const boneY = opts.weaponTipWorldPosCm[1] - pose.pos[1];
    if (Number.isFinite(boneFwd) && boneFwd > 20 && boneFwd < 260) {
      offsetForward = offsetForward * 0.55 + boneFwd * 0.45;
    }
    if (Number.isFinite(boneY) && boneY > 20 && boneY < 240) {
      offsetY = offsetY * 0.55 + boneY * 0.45;
    }
  }

  return buildForwardHitbox({
    pos: pose.pos,
    tangent: pose.tangent,
    isRight: pose.is_right,
    offsetForward,
    offsetY,
    halfLength,
    halfHeight,
    halfDepth,
    damage,
    knockbackX: rx.launchVx,
    knockbackY: rx.launchVy,
    hitstunSecs: rx.hitstunSecs,
    hitstopSecs: rx.hitstopSecs,
    reactionType: rx.reactionType,
    hitType: rx.hitType,
    launchVx: rx.launchVx,
    launchVy: rx.launchVy,
    kdValue: rx.kdValue,
    isSpecial: pose.is_special_active,
    label: pose.active_action_name || pose.anim_clip,
  });
}

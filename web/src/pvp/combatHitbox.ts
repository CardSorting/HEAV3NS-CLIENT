/**
 * Deterministic 2.5D Fighting-Game Hitbox & Hurtbox Collision Engine (`combatHitbox.ts`).
 *
 * Uses authentic KOG character hurtbox dimensions (`UNIT_WIDTH = 77cm`, `UNIT_HEIGHT = 165cm`
 * from `PVP_HERO_LOW.lua`) and oriented 2.5D rail-projected OBB intersection so melee combos,
 * launchers, and Special Actives connect accurately across both flat and curved arena stages.
 * Zero DOM / Three.js dependencies (100% unit-testable in Node).
 */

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
  isSpecial: boolean;
  label: string;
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

/** Builds the player's active attack hitbox volume from live WASM `PlayerPose` state. */
export function buildPlayerActiveHitbox(pose: {
  pos: readonly [number, number, number];
  tangent: readonly [number, number, number];
  is_right: boolean;
  anim_clip: string;
  attack_active: boolean;
  is_special_active: boolean;
  awakened_secs: number;
  active_action_name: string;
}): AttackHitboxSpec | null {
  if (!pose.attack_active && !pose.is_special_active) return null;
  const awakeMult = pose.awakened_secs > 0 ? 1.2 : 1.0;

  if (pose.is_special_active) {
    return buildForwardHitbox({
      pos: pose.pos,
      tangent: pose.tangent,
      isRight: pose.is_right,
      offsetForward: 165,
      offsetY: 110,
      halfLength: 265,
      halfHeight: 155,
      halfDepth: 190,
      damage: Math.round(1080 * awakeMult),
      knockbackX: 460,
      knockbackY: 540,
      hitstunSecs: 0.68,
      isSpecial: true,
      label: pose.active_action_name || pose.anim_clip,
    });
  }

  const clipU = pose.anim_clip.toUpperCase();
  const isSkill = clipU.startsWith("SK_") || clipU.startsWith("SP") || clipU.startsWith("SI_");
  if (isSkill) {
    return buildForwardHitbox({
      pos: pose.pos,
      tangent: pose.tangent,
      isRight: pose.is_right,
      offsetForward: 135,
      offsetY: 98,
      halfLength: 185,
      halfHeight: 125,
      halfDepth: 170,
      damage: Math.round(760 * awakeMult),
      knockbackX: 340,
      knockbackY: 320,
      hitstunSecs: 0.45,
      isSpecial: false,
      label: pose.active_action_name || pose.anim_clip,
    });
  }

  const isHeavy = clipU.includes("X");
  return buildForwardHitbox({
    pos: pose.pos,
    tangent: pose.tangent,
    isRight: pose.is_right,
    offsetForward: isHeavy ? 112 : 96,
    offsetY: 92,
    halfLength: isHeavy ? 142 : 122,
    halfHeight: 102,
    halfDepth: 155,
    damage: Math.round((isHeavy ? 580 : 410) * awakeMult),
    knockbackX: isHeavy ? 310 : 210,
    knockbackY: isHeavy ? 240 : 0,
    hitstunSecs: isHeavy ? 0.42 : 0.34,
    isSpecial: false,
    label: pose.active_action_name || pose.anim_clip,
  });
}

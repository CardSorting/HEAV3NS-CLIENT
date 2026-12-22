/**
 * Deterministic 3D/2.5D Dungeon Hitbox, Hurtbox & Damage Resolution Engine (`dungeonHitbox.ts`).
 *
 * Consumes authentic binary KSM bone-attached volumes extracted from JoySwordCloud KOM archives:
 *   - `COLLISION_SPHERE*` (multi-sphere hurtboxes on Head / Face / Upbody / Lowbody / Body)
 *   - `ATTACK_SPHERE*` (melee body hitboxes: Rfoot, Lfoot, Rhand, Lhand, Head, etc.)
 *   - `ATTACK_LINE_START* -> ATTACK_LINE_END*` (weapon blade swept capsules)
 *   - `DISABLE_ATTACK_BOX` (per-attack-state active box mask from KOG Npc Lua)
 *
 * Mirrors `core/src/dungeon/hitbox.rs` 1:1 with zero DOM or Three.js dependencies so
 * browser 60 FPS gameplay and Node unit tests execute identical geometry math.
 */
import type { BoxVolume25D } from "../pvp/combatHitbox.ts";
import { normalizeRailAxis } from "../pvp/combatHitbox.ts";
import type {
  DungeonMobTemplate,
  LiveMobBoneOverrides,
  MobAttackStateDef,
  WorldCapsuleVolume,
  WorldSphereVolume,
} from "./types.ts";

export const DUNGEON_FORCE_DOWN_MAX = 100;

export interface HitboxContact {
  hit: boolean;
  impactPos: [number, number, number];
  penetrationCm: number;
  matchedTag: string;
}

/** Transforms a mob-local KOG cm point `(lx, ly, lz)` into world cm along its 2.5D rail heading. */
export function transformMobLocalPoint(
  mobPos: readonly [number, number, number],
  tangent: readonly [number, number, number],
  isRight: boolean,
  scale: number,
  localPt: readonly [number, number, number]
): [number, number, number] {
  const [tx, tz] = normalizeRailAxis(tangent);
  const dir = isRight ? 1 : -1;
  // In KOG D3DX space, forward along the rail maps local +X (or -X when flipped)
  const fx = tx * dir;
  const fz = tz * dir;
  // Perpendicular horizontal axis in XZ plane
  const px = -fz;
  const pz = fx;
  const lx = localPt[0] * scale;
  const ly = localPt[1] * scale;
  const lz = localPt[2] * scale;
  return [
    mobPos[0] + fx * lx + px * lz,
    mobPos[1] + ly,
    mobPos[2] + fz * lx + pz * lz,
  ];
}

/**
 * Returns true if an attack box tag (e.g. `"Rfoot"`, `"Benders"`) is active under KOG
 * `DISABLE_ATTACK_BOX` rules for the current attack state.
 */
export function isAttackBoxEnabled(tag: string, disabledBoxes: readonly string[]): boolean {
  if (!disabledBoxes || disabledBoxes.length === 0) return true;
  const tLow = tag.toLowerCase();
  for (const d of disabledBoxes) {
    const dLow = d.toLowerCase();
    if (tLow === dLow || tLow.endsWith(dLow) || dLow.endsWith(tLow)) {
      return false;
    }
  }
  return true;
}

/**
 * Resolves a mob's live world-space hurtbox spheres from either:
 *   1. Live animated Three.js `COLLISION_SPHERE*` bone transforms (when mounted in WebGL2), or
 *   2. Exact rest-pose KSM `COLLISION_SPHERE*` offsets extracted from binary KSM files, or
 *   3. Exact KOG `UNIT_WIDTH` / `UNIT_HEIGHT` fallback sphere stack (for static gates/boxes).
 */
export function buildMobHurtSpheres(
  tpl: DungeonMobTemplate,
  pos: readonly [number, number, number],
  tangent: readonly [number, number, number],
  isRight: boolean,
  liveBones?: LiveMobBoneOverrides | null
): WorldSphereVolume[] {
  if (liveBones?.collisionSpheres && liveBones.collisionSpheres.length > 0) {
    return liveBones.collisionSpheres;
  }

  const scale = Math.max(0.35, tpl.unit_scale || 1.0);
  const ksmSpheres = tpl.hitboxes.collision_spheres;
  if (ksmSpheres && ksmSpheres.length > 0) {
    return ksmSpheres.map((s) => ({
      tag: s.tag,
      center: transformMobLocalPoint(pos, tangent, isRight, scale, s.center),
      radius: Math.max(16, s.radius * scale),
    }));
  }

  // Fallback derived strictly from KOG `UNIT_WIDTH` & `UNIT_HEIGHT` (e.g., Gates / Boxes / Traps)
  const w = Math.max(40, tpl.unit_width * scale);
  const h = Math.max(80, tpl.unit_height * scale);
  const r = Math.max(w * 0.65, 36);
  const count = h > 220 ? 3 : h > 130 ? 2 : 1;
  const spheres: WorldSphereVolume[] = [];
  for (let i = 0; i < count; i++) {
    const frac = (i + 0.5) / count;
    spheres.push({
      tag: `Body${i}`,
      center: [pos[0], pos[1] + h * frac, pos[2]],
      radius: r,
    });
  }
  return spheres;
}

/**
 * Resolves a mob's active melee attack volumes (`ATTACK_SPHERE*` + weapon `ATTACK_LINE_*`)
 * filtered strictly by the attack state's `DISABLE_ATTACK_BOX` table!
 */
export function buildMobActiveAttackVolumes(
  tpl: DungeonMobTemplate,
  atkState: MobAttackStateDef,
  pos: readonly [number, number, number],
  tangent: readonly [number, number, number],
  isRight: boolean,
  liveBones?: LiveMobBoneOverrides | null
): { spheres: WorldSphereVolume[]; capsules: WorldCapsuleVolume[] } {
  const disabled = atkState.disable_attack_boxes;
  const scale = Math.max(0.35, tpl.unit_scale || 1.0);

  let spheres: WorldSphereVolume[];
  if (liveBones?.attackSpheres && liveBones.attackSpheres.length > 0) {
    spheres = liveBones.attackSpheres.filter((s) => isAttackBoxEnabled(s.tag, disabled));
  } else {
    spheres = (tpl.hitboxes.attack_spheres ?? [])
      .filter((s) => isAttackBoxEnabled(s.tag, disabled))
      .map((s) => ({
        tag: s.tag,
        center: transformMobLocalPoint(pos, tangent, isRight, scale, s.center),
        radius: Math.max(18, s.radius * scale),
      }));
  }

  let capsules: WorldCapsuleVolume[];
  if (liveBones?.attackLines && liveBones.attackLines.length > 0) {
    capsules = liveBones.attackLines.filter((c) => isAttackBoxEnabled(c.tag, disabled));
  } else {
    capsules = (tpl.hitboxes.attack_lines ?? [])
      .filter((al) => isAttackBoxEnabled(al.tag, disabled))
      .map((al) => {
        // Project rest-pose weapon blade forward along mob facing so weapon swings connect cleanly
        const reach = Math.max(
          85,
          Math.hypot(al.end[0] - al.start[0], al.end[1] - al.start[1], al.end[2] - al.start[2])
        );
        const startWorld = transformMobLocalPoint(pos, tangent, isRight, scale, [
          Math.max(35, tpl.unit_width * 0.5),
          Math.max(60, tpl.unit_height * 0.52),
          0,
        ]);
        const endWorld = transformMobLocalPoint(pos, tangent, isRight, scale, [
          Math.max(35, tpl.unit_width * 0.5) + reach,
          Math.max(55, tpl.unit_height * 0.48),
          0,
        ]);
        return {
          tag: al.tag,
          start: startWorld,
          end: endWorld,
          radius: Math.max(24, al.radius * scale),
        };
      });
  }

  // If a mob has no KSM attack spheres/lines defined (or all were disabled on a special slam),
  // synthesize a deterministic forward strike volume from its KOG UNIT_WIDTH/UNIT_HEIGHT & trigger_range
  if (spheres.length === 0 && capsules.length === 0) {
    const reach = Math.min(Math.max(85, tpl.unit_width * 1.15), Math.max(115, atkState.trigger_range * 0.55));
    const center = transformMobLocalPoint(pos, tangent, isRight, scale, [
      reach * 0.65,
      Math.max(55, tpl.unit_height * 0.5),
      0,
    ]);
    spheres.push({
      tag: atkState.state_name,
      center,
      radius: Math.max(42, reach * 0.52),
    });
  }

  return { spheres, capsules };
}

function worldToObbLocal(obb: BoxVolume25D, p: readonly [number, number, number]): [number, number, number] {
  const [ax, az] = normalizeRailAxis([obb.axisXZ[0], 0, obb.axisXZ[1]]);
  const dx = p[0] - obb.center[0];
  const dy = p[1] - obb.center[1];
  const dz = p[2] - obb.center[2];
  return [dx * ax + dz * az, dy, -dx * az + dz * ax];
}

function obbLocalToWorld(obb: BoxVolume25D, local: readonly [number, number, number]): [number, number, number] {
  const [ax, az] = normalizeRailAxis([obb.axisXZ[0], 0, obb.axisXZ[1]]);
  return [
    obb.center[0] + local[0] * ax - local[2] * az,
    obb.center[1] + local[1],
    obb.center[2] + local[0] * az + local[2] * ax,
  ];
}

/** Exact oriented 2.5D OBB vs 3D Sphere intersection (1:1 with `core/src/dungeon/hitbox.rs`). */
export function testObb25DVsSphere(obb: BoxVolume25D, sphere: WorldSphereVolume): HitboxContact {
  const local = worldToObbLocal(obb, sphere.center);
  const cx = Math.max(-obb.halfLength, Math.min(obb.halfLength, local[0]));
  const cy = Math.max(-obb.halfHeight, Math.min(obb.halfHeight, local[1]));
  const cz = Math.max(-obb.halfDepth, Math.min(obb.halfDepth, local[2]));
  const dx = local[0] - cx;
  const dy = local[1] - cy;
  const dz = local[2] - cz;
  const d2 = dx * dx + dy * dy + dz * dz;
  const r = Math.max(1, sphere.radius);
  if (d2 <= r * r) {
    const dist = Math.sqrt(d2);
    const closestWorld = obbLocalToWorld(obb, [cx, cy, cz]);
    return {
      hit: true,
      impactPos: [
        (closestWorld[0] + sphere.center[0]) * 0.5,
        (closestWorld[1] + sphere.center[1]) * 0.5,
        (closestWorld[2] + sphere.center[2]) * 0.5,
      ],
      penetrationCm: Math.max(0, r - dist),
      matchedTag: sphere.tag,
    };
  }
  return { hit: false, impactPos: [0, 0, 0], penetrationCm: 0, matchedTag: "" };
}

/** Exact oriented 2.5D OBB vs 3D Weapon Capsule intersection (convex ternary minimization). */
export function testObb25DVsCapsule(obb: BoxVolume25D, cap: WorldCapsuleVolume): HitboxContact {
  const a = worldToObbLocal(obb, cap.start);
  const b = worldToObbLocal(obb, cap.end);
  const r = Math.max(1, cap.radius);

  const evalDistSq = (t: number): { d2: number; pt: [number, number, number]; cl: [number, number, number] } => {
    const pt: [number, number, number] = [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    const cl: [number, number, number] = [
      Math.max(-obb.halfLength, Math.min(obb.halfLength, pt[0])),
      Math.max(-obb.halfHeight, Math.min(obb.halfHeight, pt[1])),
      Math.max(-obb.halfDepth, Math.min(obb.halfDepth, pt[2])),
    ];
    const d2 = (pt[0] - cl[0]) ** 2 + (pt[1] - cl[1]) ** 2 + (pt[2] - cl[2]) ** 2;
    return { d2, pt, cl };
  };

  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 14; i++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    if (evalDistSq(m1).d2 <= evalDistSq(m2).d2) {
      hi = m2;
    } else {
      lo = m1;
    }
  }
  const best = evalDistSq(0.5 * (lo + hi));
  if (best.d2 <= r * r) {
    const wPt = obbLocalToWorld(obb, best.pt);
    const wCl = obbLocalToWorld(obb, best.cl);
    return {
      hit: true,
      impactPos: [
        (wPt[0] + wCl[0]) * 0.5,
        (wPt[1] + wCl[1]) * 0.5,
        (wPt[2] + wCl[2]) * 0.5,
      ],
      penetrationCm: Math.max(0, r - Math.sqrt(best.d2)),
      matchedTag: cap.tag,
    };
  }
  return { hit: false, impactPos: [0, 0, 0], penetrationCm: 0, matchedTag: "" };
}

/** Tests an oriented 2.5D Player Attack Hitbox against ALL `COLLISION_SPHERE*` hurtboxes of a mob. */
export function testHitboxVsMobHurtSpheres(
  hitbox: BoxVolume25D,
  hurtSpheres: readonly WorldSphereVolume[]
): HitboxContact {
  let best: HitboxContact = { hit: false, impactPos: [0, 0, 0], penetrationCm: 0, matchedTag: "" };
  for (const s of hurtSpheres) {
    const res = testObb25DVsSphere(hitbox, s);
    if (res.hit && (!best.hit || res.penetrationCm > best.penetrationCm)) {
      best = res;
    }
  }
  return best;
}

/** Tests a mob's active `ATTACK_SPHERE*` & weapon `ATTACK_LINE_*` volumes against the Player Hurtbox. */
export function testMobAttackVsPlayerHurtbox(
  playerHurtbox: BoxVolume25D,
  attackSpheres: readonly WorldSphereVolume[],
  attackCapsules: readonly WorldCapsuleVolume[]
): HitboxContact {
  let best: HitboxContact = { hit: false, impactPos: [0, 0, 0], penetrationCm: 0, matchedTag: "" };
  for (const s of attackSpheres) {
    const res = testObb25DVsSphere(playerHurtbox, s);
    if (res.hit && (!best.hit || res.penetrationCm > best.penetrationCm)) {
      best = res;
    }
  }
  for (const c of attackCapsules) {
    const res = testObb25DVsCapsule(playerHurtbox, c);
    if (res.hit && (!best.hit || res.penetrationCm > best.penetrationCm)) {
      best = res;
    }
  }
  return best;
}

/** Deterministic KOG PvE damage & reaction solver (1:1 parity with `core/src/dungeon/hitbox.rs`). */
export function resolveMobDamage(opts: {
  attackerAtk: number;
  skillMult: number;
  awakened: boolean;
  comboCount: number;
  defenderDef: number;
  defenderDefenceRate: number;
  defenderSuperArmor: boolean;
  defenderInvulnerable: boolean;
  defenderFallDown: boolean;
  currentKdGauge: number;
  attackKdValue: number;
  requestedReaction: string;
}): {
  applied: boolean;
  damage: number;
  triggeredKnockdown: boolean;
  appliedHitstun: boolean;
  newKdGauge: number;
  effectiveReaction: string;
} {
  if (opts.defenderInvulnerable) {
    return {
      applied: false,
      damage: 0,
      triggeredKnockdown: false,
      appliedHitstun: false,
      newKdGauge: opts.currentKdGauge,
      effectiveReaction: "flinch",
    };
  }
  const awakeMult = opts.awakened ? 1.2 : 1.0;
  const comboScale = Math.max(0.65, Math.min(1.0, 1.0 - opts.comboCount * 0.008));
  const def = Math.max(0, opts.defenderDef);
  const defMit = Math.min(0.68, def / (def + 450));
  const guardMult = 1.0 - Math.max(0, Math.min(75, opts.defenderDefenceRate)) * 0.005;
  const raw =
    Math.max(1, opts.attackerAtk) *
    Math.max(0.2, opts.skillMult) *
    awakeMult *
    comboScale *
    (1 - defMit) *
    guardMult;
  const damage = Math.max(1, Math.round(raw));

  if (opts.defenderSuperArmor || !opts.defenderFallDown) {
    return {
      applied: true,
      damage,
      triggeredKnockdown: false,
      appliedHitstun: false,
      newKdGauge: opts.currentKdGauge,
      effectiveReaction: "flinch",
    };
  }

  const nextKd = Math.min(DUNGEON_FORCE_DOWN_MAX, opts.currentKdGauge + Math.max(0, opts.attackKdValue));
  const forcedKd =
    nextKd >= DUNGEON_FORCE_DOWN_MAX ||
    opts.requestedReaction === "knockdown" ||
    opts.requestedReaction === "fly_knockdown";

  return {
    applied: true,
    damage,
    triggeredKnockdown: forcedKd,
    appliedHitstun: true,
    newKdGauge: forcedKd ? 0 : nextKd,
    effectiveReaction: forcedKd
      ? opts.requestedReaction === "fly_knockdown"
        ? "fly_knockdown"
        : "knockdown"
      : opts.requestedReaction,
  };
}

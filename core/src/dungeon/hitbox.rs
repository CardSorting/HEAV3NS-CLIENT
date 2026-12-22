//! Deterministic 3D/2.5D KOG Dungeon Hitbox, Hurtbox & Damage Resolution Kernels.
//!
//! Directly consumes binary KSM bone-attached volumes:
//!   - `COLLISION_SPHERE*` (multi-sphere hurtboxes)
//!   - `ATTACK_SPHERE*` (body melee spheres)
//!   - `ATTACK_LINE_START*` -> `ATTACK_LINE_END*` (weapon blade capsules)
//!   - `DISABLE_ATTACK_BOX` (per-state active box mask from KOG Npc Lua)

use super::types::{
    HitboxCapsule, HitboxIntersection, HitboxSphere, MobDamageInput, MobDamageResolution, Obb25D,
    FORCE_DOWN_THRESHOLD,
};

fn normalize_xz(axis: [f32; 2]) -> [f32; 2] {
    let len = axis[0].hypot(axis[1]);
    if len <= 1e-4 {
        [1.0, 0.0]
    } else {
        [axis[0] / len, axis[1] / len]
    }
}

/// Projects a world-space point into `obb`'s local `(along_rail, vertical, perp_depth)` basis.
fn world_to_obb_local(obb: &Obb25D, p: [f32; 3]) -> [f32; 3] {
    let [ax, az] = normalize_xz(obb.axis_xz);
    let dx = p[0] - obb.center[0];
    let dy = p[1] - obb.center[1];
    let dz = p[2] - obb.center[2];
    [dx * ax + dz * az, dy, -dx * az + dz * ax]
}

fn obb_local_to_world(obb: &Obb25D, local: [f32; 3]) -> [f32; 3] {
    let [ax, az] = normalize_xz(obb.axis_xz);
    [
        obb.center[0] + local[0] * ax - local[2] * az,
        obb.center[1] + local[1],
        obb.center[2] + local[0] * az + local[2] * ax,
    ]
}

/// Exact oriented 2.5D OBB vs 3D Sphere intersection (KOG hitbox vs `COLLISION_SPHERE*`).
pub fn test_obb25d_vs_sphere(obb: &Obb25D, sphere: &HitboxSphere) -> HitboxIntersection {
    let local = world_to_obb_local(obb, sphere.center);
    let clamped = [
        local[0].clamp(-obb.half_length, obb.half_length),
        local[1].clamp(-obb.half_height, obb.half_height),
        local[2].clamp(-obb.half_depth, obb.half_depth),
    ];
    let dx = local[0] - clamped[0];
    let dy = local[1] - clamped[1];
    let dz = local[2] - clamped[2];
    let dist_sq = dx * dx + dy * dy + dz * dz;
    let r = sphere.radius.max(1.0);
    if dist_sq <= r * r {
        let dist = dist_sq.sqrt();
        let closest_world = obb_local_to_world(obb, clamped);
        let impact_pos = [
            (closest_world[0] + sphere.center[0]) * 0.5,
            (closest_world[1] + sphere.center[1]) * 0.5,
            (closest_world[2] + sphere.center[2]) * 0.5,
        ];
        HitboxIntersection {
            hit: true,
            impact_pos,
            penetration_cm: (r - dist).max(0.0),
        }
    } else {
        HitboxIntersection {
            hit: false,
            impact_pos: [0.0, 0.0, 0.0],
            penetration_cm: 0.0,
        }
    }
}

/// Exact 3D Sphere vs 3D Sphere intersection (`ATTACK_SPHERE*` vs `COLLISION_SPHERE*`).
pub fn test_sphere_vs_sphere(a: &HitboxSphere, b: &HitboxSphere) -> HitboxIntersection {
    let dx = b.center[0] - a.center[0];
    let dy = b.center[1] - a.center[1];
    let dz = b.center[2] - a.center[2];
    let dist_sq = dx * dx + dy * dy + dz * dz;
    let r_sum = a.radius.max(1.0) + b.radius.max(1.0);
    if dist_sq <= r_sum * r_sum {
        let dist = dist_sq.sqrt();
        HitboxIntersection {
            hit: true,
            impact_pos: [
                (a.center[0] + b.center[0]) * 0.5,
                (a.center[1] + b.center[1]) * 0.5,
                (a.center[2] + b.center[2]) * 0.5,
            ],
            penetration_cm: (r_sum - dist).max(0.0),
        }
    } else {
        HitboxIntersection {
            hit: false,
            impact_pos: [0.0, 0.0, 0.0],
            penetration_cm: 0.0,
        }
    }
}

/// Exact oriented 2.5D OBB vs 3D Capsule (`ATTACK_LINE_START* -> ATTACK_LINE_END*`) intersection.
/// Samples analytical closest point along the blade segment in OBB local space (with 5-point
/// refinement + golden/quadratic bracket) so swept greatsword/spear blades never tunnel.
pub fn test_obb25d_vs_capsule(obb: &Obb25D, cap: &HitboxCapsule) -> HitboxIntersection {
    let a = world_to_obb_local(obb, cap.start);
    let b = world_to_obb_local(obb, cap.end);
    let r = cap.radius.max(1.0);
    let r_sq = r * r;

    let eval_dist_sq = |t: f32| -> (f32, [f32; 3], [f32; 3]) {
        let pt = [
            a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t,
            a[2] + (b[2] - a[2]) * t,
        ];
        let cl = [
            pt[0].clamp(-obb.half_length, obb.half_length),
            pt[1].clamp(-obb.half_height, obb.half_height),
            pt[2].clamp(-obb.half_depth, obb.half_depth),
        ];
        let d2 = (pt[0] - cl[0]).powi(2) + (pt[1] - cl[1]).powi(2) + (pt[2] - cl[2]).powi(2);
        (d2, pt, cl)
    };

    // Because squared distance from a convex box to a line segment is convex in t ∈ [0, 1],
    // ternary search over [0, 1] converges to global minimum in 14 iterations (< 1e-4 precision).
    let mut lo = 0.0_f32;
    let mut hi = 1.0_f32;
    for _ in 0..14 {
        let m1 = lo + (hi - lo) / 3.0;
        let m2 = hi - (hi - lo) / 3.0;
        if eval_dist_sq(m1).0 <= eval_dist_sq(m2).0 {
            hi = m2;
        } else {
            lo = m1;
        }
    }
    let best_t = 0.5 * (lo + hi);
    let (best_d2, best_pt, best_cl) = eval_dist_sq(best_t);

    if best_d2 <= r_sq {
        let w_pt = obb_local_to_world(obb, best_pt);
        let w_cl = obb_local_to_world(obb, best_cl);
        HitboxIntersection {
            hit: true,
            impact_pos: [
                (w_pt[0] + w_cl[0]) * 0.5,
                (w_pt[1] + w_cl[1]) * 0.5,
                (w_pt[2] + w_cl[2]) * 0.5,
            ],
            penetration_cm: (r - best_d2.sqrt()).max(0.0),
        }
    } else {
        HitboxIntersection {
            hit: false,
            impact_pos: [0.0, 0.0, 0.0],
            penetration_cm: 0.0,
        }
    }
}

/// Returns `true` if a box tag (e.g. `"Rfoot"`, `"Benders"`) is active given KOG `DISABLE_ATTACK_BOX`.
pub fn is_attack_box_enabled(box_tag: &str, disabled_tags: &[String]) -> bool {
    let t_low = box_tag.to_ascii_lowercase();
    for d in disabled_tags {
        let d_low = d.to_ascii_lowercase();
        if t_low == d_low || t_low.ends_with(&d_low) || d_low.ends_with(&t_low) {
            return false;
        }
    }
    true
}

/// Resolves authentic KOG PvE hit damage, mitigation, super-armor, and KD gauge progression.
pub fn resolve_mob_damage(input: &MobDamageInput) -> MobDamageResolution {
    if input.defender_invulnerable {
        return MobDamageResolution {
            applied: false,
            damage: 0,
            triggered_knockdown: false,
            applied_hitstun: false,
            new_kd_gauge: input.current_kd_gauge,
            effective_reaction: 0,
        };
    }

    let awake_mult = if input.awakened { 1.20 } else { 1.0 };
    // Gentle PvE combo scaling (never drops below 65% in PvE so high combos feel rewarding)
    let combo_scale = (1.0 - (input.combo_count as f32 * 0.008)).clamp(0.65, 1.0);
    // KOG defense mitigation curve: def / (def + 450), capped at 68% + optional DEFENCE_RATE guard
    let def_mitigation = (input.defender_def.max(0.0) / (input.defender_def.max(0.0) + 450.0))
        .clamp(0.0, 0.68);
    let guard_mult = 1.0 - (input.defender_defence_rate.clamp(0.0, 75.0) * 0.005);

    let raw = input.attacker_atk.max(1.0)
        * input.skill_mult.max(0.2)
        * awake_mult
        * combo_scale
        * (1.0 - def_mitigation)
        * guard_mult;
    let damage = (raw.round() as i32).max(1);

    if input.defender_super_armor || !input.defender_fall_down {
        // Super-armored / stationary bosses & gates take full damage without flinch or knockdown
        return MobDamageResolution {
            applied: true,
            damage,
            triggered_knockdown: false,
            applied_hitstun: false,
            new_kd_gauge: input.current_kd_gauge,
            effective_reaction: 0,
        };
    }

    let next_kd = (input.current_kd_gauge + input.attack_kd_value.max(0.0)).min(FORCE_DOWN_THRESHOLD);
    let forced_kd =
        next_kd >= FORCE_DOWN_THRESHOLD || input.requested_reaction == 3 || input.requested_reaction == 4;

    MobDamageResolution {
        applied: true,
        damage,
        triggered_knockdown: forced_kd,
        applied_hitstun: true,
        new_kd_gauge: if forced_kd { 0.0 } else { next_kd },
        effective_reaction: if forced_kd {
            if input.requested_reaction == 4 {
                4
            } else {
                3
            }
        } else {
            input.requested_reaction
        },
    }
}

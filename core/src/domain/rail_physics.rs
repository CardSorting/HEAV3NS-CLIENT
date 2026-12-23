//! Authoritative KOG `CKTDGLineMap` 2.5D Rail-Topology, Ledge-Drop, Wall-Clamp & Multi-Tier Sweep Engine.
//!
//! Eliminates all vertical/Z teleportation on overlapping multi-platform stages (13/13 PvP Arenas + Ruben Village)
//! and eliminates all horizontal/airborne clipping outside stage walls (`BEFORE_LINE == -2` / `NEXT_LINE == -2`
//! and outer corridor boundaries). Zero I/O, zero DOM, deterministic across native Rust and `wasm32`.

use super::companion_nav::{
    dist_3d, LineSegment, WorldLineMapGraph, LINE_TYPE_BUNGEE, LINE_TYPE_HOLE, LINE_TYPE_NORMAL,
};

const HARD_WALL_SENTINEL: i32 = -2;
const SEAM_SNAP_DIST_CM: f32 = 48.0;
const CORRIDOR_Z_BAND_CM: f32 = 380.0;
const LANDING_XZ_TOL_CM: f32 = 36.0;

#[derive(Debug, Clone, Copy)]
pub struct GroundStepResult {
    pub line_index: u16,
    pub pos: [f32; 3],
    pub stepped_off_ledge: bool,
    pub hit_wall: bool,
    pub tangent_xz: [f32; 2],
}

#[derive(Debug, Clone, Copy)]
pub struct AirStepResult {
    pub line_index: u16,
    pub pos: [f32; 3],
    pub landed: bool,
    pub hit_wall: bool,
    pub tangent_xz: [f32; 2],
}

pub fn find_segment(graph: &WorldLineMapGraph, line_num: u16) -> Option<&LineSegment> {
    graph.segments.iter().find(|s| s.line_num == line_num)
}

/// Returns `+1.0` if moving forward (screen-right) increases `t` along `seg.start -> seg.end`,
/// or `-1.0` if `seg` was authored reversed relative to its travel direction.
///
/// Crucially, preserves **continuous rail-chain orientation** across curved, 90°, 180°, and 360°
/// spiral dungeon stages (`world_381`, `world_121`, `world_166`, `world_274`, `world_305..307`,
/// `world_543`) so `move_x = +1` NEVER reverses or oscillates when a curved rail bends past `dx = 0`!
pub fn rail_forward_t_sign(graph: &WorldLineMapGraph, seg: &LineSegment) -> f32 {
    // In KOG `CKTDGLineMap`, EVERY linked rail chain (`before_line >= 0 || next_line >= 0`)
    // is authored strictly in forward travel order (`start -> end` along `before_line -> next_line`),
    // including 180°/360° spiral towers (`world_381`, `world_166`, `world_305..307`, `world_543`).
    // Never invert linked chains when they curve into `-X`!
    if seg.before_line >= 0 || seg.next_line >= 0 {
        return 1.0;
    }

    // Isolated platform (`before_line < 0 && next_line < 0`): align with nearest linked rail chain
    // in 3D so jumping onto a floating platform above a spiral/curved track NEVER flips controls 180°!
    let mid = seg.midpoint();
    let Some(raw_tan) = seg.tangent_xz() else {
        return 1.0;
    };
    let mut best_ref: Option<(&LineSegment, f32)> = None;
    for cand in &graph.segments {
        if cand.line_num == seg.line_num
            || !cand.is_player_walkable()
            || (cand.before_line < 0 && cand.next_line < 0)
        {
            continue;
        }
        let (proj, xz_sq) = cand.project_xz(mid[0], mid[2]);
        let dy = (mid[1] - proj[1]).abs();
        if xz_sq <= 900.0 * 900.0 && dy <= 700.0 {
            let score = xz_sq + dy * dy;
            if best_ref.map(|b| score < b.1).unwrap_or(true) {
                best_ref = Some((cand, score));
            }
        }
    }
    if let Some((ref_seg, _)) = best_ref {
        if let Some([rx, rz]) = ref_seg.tangent_xz() {
            let dot = raw_tan[0] * rx + raw_tan[1] * rz;
            return if dot < -0.15 { -1.0 } else { 1.0 };
        }
    }

    if seg.end[0] - seg.start[0] < -1e-2 {
        -1.0
    } else {
        1.0
    }
}

/// Returns the continuous forward unit XZ tangent `(tx, tz)` for `seg` inside `graph`.
pub fn rail_forward_tangent_xz(graph: &WorldLineMapGraph, seg: &LineSegment) -> [f32; 2] {
    let Some([tx, tz]) = seg.tangent_xz() else {
        return [1.0, 0.0];
    };
    let sign = rail_forward_t_sign(graph, seg);
    [tx * sign, tz * sign]
}

/// Legacy single-segment helper preserved for external callers without a graph reference.
pub fn screen_right_tangent_xz(seg: &LineSegment) -> [f32; 2] {
    let dx = seg.end[0] - seg.start[0];
    let dz = seg.end[2] - seg.start[2];
    let len = dx.hypot(dz);
    if len <= 1e-3 {
        return [1.0, 0.0];
    }
    let tx = dx / len;
    let tz = dz / len;
    if dx < -1e-2 {
        [-tx, -tz]
    } else {
        [tx, tz]
    }
}

/// Legacy single-segment sign helper preserved for external callers.
pub fn screen_right_t_sign(seg: &LineSegment) -> f32 {
    if seg.end[0] - seg.start[0] < -1e-2 {
        -1.0
    } else {
        1.0
    }
}

/// Full 3D spawn/anchor segment lookup (`dx^2 + dz^2 + (dy * 2.5)^2`).
/// Guarantees spawning on an upper platform (`Y=480`) or a specific Z corridor (`Z=350` vs `Z=2842`)
/// binds to the exact intended segment without teleporting across stacked tiers or Z islands.
pub fn find_best_segment_3d(graph: &WorldLineMapGraph, pos: [f32; 3]) -> (u16, [f32; 3]) {
    let mut best_line = graph.segments.first().map(|s| s.line_num).unwrap_or(0);
    let mut best_pt = pos;
    let mut best_score = f32::INFINITY;

    for pass in 0..2 {
        for seg in &graph.segments {
            if !seg.is_player_walkable() {
                continue;
            }
            if pass == 0 && seg.line_type != LINE_TYPE_NORMAL {
                continue;
            }
            let (proj, xz_sq) = seg.project_xz(pos[0], pos[2]);
            let dy = pos[1] - proj[1];
            let score = xz_sq + (dy * 2.5).powi(2);
            if score < best_score {
                best_score = score;
                best_line = seg.line_num;
                best_pt = proj;
            }
        }
        if best_score.is_finite() {
            break;
        }
    }
    (best_line, best_pt)
}

fn project_param_t(seg: &LineSegment, pos: [f32; 3]) -> f32 {
    let dx = seg.end[0] - seg.start[0];
    let dz = seg.end[2] - seg.start[2];
    let len_sq = dx * dx + dz * dz;
    if len_sq <= 1e-4 {
        0.0
    } else {
        (((pos[0] - seg.start[0]) * dx + (pos[2] - seg.start[2]) * dz) / len_sq).clamp(0.0, 1.0)
    }
}

/// Checks if stepping off `edge_pos` along `out_dir_xz` has a lower walkable surface to land on
/// (distinguishing an open drop-off platform ledge from an outer stage boundary wall!).
fn has_lower_platform_below(
    graph: &WorldLineMapGraph,
    edge_pos: [f32; 3],
    out_dir_xz: [f32; 2],
    from_line: u16,
) -> bool {
    let probe_x = edge_pos[0] + out_dir_xz[0] * 32.0;
    let probe_z = edge_pos[2] + out_dir_xz[1] * 32.0;
    for seg in &graph.segments {
        if seg.line_num == from_line || !seg.is_player_walkable() {
            continue;
        }
        let (proj, xz_sq) = seg.project_xz(probe_x, probe_z);
        // Must be directly below or within a short drop arc in the same Z corridor
        if xz_sq <= 145.0 * 145.0
            && (proj[2] - edge_pos[2]).abs() <= CORRIDOR_Z_BAND_CM
            && proj[1] < edge_pos[1] - 20.0
        {
            return true;
        }
    }
    false
}

/// Checks if a genuine KOG `LT_BUNGEE` / `LT_HOLE` pit lies immediately beyond `edge_pos`.
fn has_adjacent_pit(graph: &WorldLineMapGraph, edge_pos: [f32; 3]) -> bool {
    for seg in &graph.segments {
        if seg.line_type != LINE_TYPE_BUNGEE && seg.line_type != LINE_TYPE_HOLE {
            continue;
        }
        let (proj, xz_sq) = seg.project_xz(edge_pos[0], edge_pos[2]);
        if xz_sq <= 160.0 * 160.0 && (proj[1] - edge_pos[1]).abs() <= 260.0 {
            return true;
        }
    }
    false
}

/// Returns the projected 3D point on `seg` if `(x, z)` lies strictly within the catchable
/// landing interior of `seg` (matching `step_airborne_rail` landing criteria identically).
fn project_landing_interior(
    seg: &LineSegment,
    x: f32,
    z: f32,
    ref_z: f32,
    max_overhang_cm: f32,
    max_perp_cm: f32,
) -> Option<[f32; 3]> {
    let dx = seg.end[0] - seg.start[0];
    let dz = seg.end[2] - seg.start[2];
    let len_sq = dx * dx + dz * dz;
    if len_sq <= 1e-4 {
        return None;
    }
    let t_raw = ((x - seg.start[0]) * dx + (z - seg.start[2]) * dz) / len_sq;
    let overhang_cm = if t_raw < 0.0 {
        (-t_raw) * len_sq.sqrt()
    } else if t_raw > 1.0 {
        (t_raw - 1.0) * len_sq.sqrt()
    } else {
        0.0
    };
    if overhang_cm > max_overhang_cm {
        return None;
    }
    let proj = seg.point_at(t_raw.clamp(0.0, 1.0));
    if (proj[2] - ref_z).abs() > CORRIDOR_Z_BAND_CM {
        return None;
    }
    let perp_sq = (x - proj[0]).powi(2) + (z - proj[2]).powi(2);
    if perp_sq > max_perp_cm * max_perp_cm {
        return None;
    }
    Some(proj)
}

/// Checks whether ANY walkable floor exists at or below `max_y` underneath `(x, z)` in the same Z corridor.
/// Distinguishes pass-through overhead platforms (which have a floor below) from solid raised terraces/cliffs.
fn has_floor_support_at_xz(
    graph: &WorldLineMapGraph,
    x: f32,
    z: f32,
    ref_z: f32,
    max_y: f32,
) -> bool {
    for seg in &graph.segments {
        if !seg.is_player_walkable() {
            continue;
        }
        if let Some(proj) = project_landing_interior(seg, x, z, ref_z, 0.0, LANDING_XZ_TOL_CM) {
            if proj[1] <= max_y {
                return true;
            }
        }
    }
    false
}

/// Checks if there is a walkable surface strictly beneath `pos` for platform drop-through (`CAN_DOWN`).
/// Uses the exact same catchable-interior criteria as `step_airborne_rail` so drop-through can NEVER
/// drop a player into empty void off the edge of a lower rail.
pub fn has_drop_through_below(
    graph: &WorldLineMapGraph,
    cur_line: u16,
    pos: [f32; 3],
) -> bool {
    let Some(cur) = find_segment(graph, cur_line) else {
        return false;
    };
    if !cur.can_down {
        return false;
    }
    for seg in &graph.segments {
        if seg.line_num == cur_line || !seg.is_player_walkable() {
            continue;
        }
        if let Some(proj) =
            project_landing_interior(seg, pos[0], pos[2], pos[2], 4.0, LANDING_XZ_TOL_CM)
        {
            if proj[1] < pos[1] - 30.0 {
                return true;
            }
        }
    }
    false
}

/// Finds an implicit touching continuation segment when Lua left `BEFORE_LINE`/`NEXT_LINE == -1`
/// on a continuous multi-segment floor seam.
/// Rejects overlapping duplicate rails (e.g. `world_79` L0/L7, `world_397` L1/L37) by requiring
/// the continuation's inward direction from the shared endpoint to advance along `out_dir_xz`.
fn find_touching_continuation<'a>(
    graph: &'a WorldLineMapGraph,
    from_line: u16,
    edge_pos: [f32; 3],
    out_dir_xz: [f32; 2],
) -> Option<(&'a LineSegment, bool)> {
    let mut best: Option<(&LineSegment, bool, f32)> = None;
    for seg in &graph.segments {
        if seg.line_num == from_line || !seg.is_player_walkable() {
            continue;
        }
        let ds = dist_3d(edge_pos, seg.start);
        let de = dist_3d(edge_pos, seg.end);
        let (enter_start, d) = if ds <= de { (true, ds) } else { (false, de) };
        if d > SEAM_SNAP_DIST_CM {
            continue;
        }
        if let Some([tx, tz]) = seg.tangent_xz() {
            let inward = if enter_start { [tx, tz] } else { [-tx, -tz] };
            if inward[0] * out_dir_xz[0] + inward[1] * out_dir_xz[1] <= 0.15 {
                continue;
            }
        }
        if best.map(|b| d < b.2).unwrap_or(true) {
            best = Some((seg, enter_start, d));
        }
    }
    best.map(|(s, enter_start, _)| (s, enter_start))
}

/// Advances a grounded fighter strictly along their current 2.5D LineMap rail chain by `screen_ds`
/// (positive = screen-right, negative = screen-left).
///
/// Guarantees:
/// - NEVER teleports vertically onto overlapping upper/lower platforms.
/// - NEVER teleports across disconnected Z corridors (`spiral_corridor`).
/// - Transitions smoothly across `before_line` / `next_line` curves & ramps.
/// - Steps cleanly off open elevated platform ledges (`stepped_off_ledge = true`) so gravity takes over.
/// - Clamps strictly at `-2` hard walls and outermost stage boundaries (`hit_wall = true`, zero clipping!).
pub fn step_grounded_rail(
    graph: &WorldLineMapGraph,
    cur_line: u16,
    pos: [f32; 3],
    screen_ds: f32,
) -> GroundStepResult {
    let Some(mut seg) = find_segment(graph, cur_line).filter(|s| s.is_player_walkable()) else {
        let (fl, fp) = find_best_segment_3d(graph, pos);
        let tang = find_segment(graph, fl)
            .map(|s| rail_forward_tangent_xz(graph, s))
            .unwrap_or([1.0, 0.0]);
        return GroundStepResult {
            line_index: fl,
            pos: fp,
            stepped_off_ledge: false,
            hit_wall: false,
            tangent_xz: tang,
        };
    };

    let mut t = project_param_t(seg, pos);
    let mut rem_t_signed = screen_ds * rail_forward_t_sign(graph, seg);

    for _hop in 0..8 {
        let len = seg.length_xz().max(1.0);
        let t_next = t + rem_t_signed / len;

        if (0.0..=1.0).contains(&t_next) {
            return GroundStepResult {
                line_index: seg.line_num,
                pos: seg.point_at(t_next),
                stepped_off_ledge: false,
                hit_wall: false,
                tangent_xz: rail_forward_tangent_xz(graph, seg),
            };
        }

        let crossed_end = t_next > 1.0;
        let edge_pos = if crossed_end { seg.end } else { seg.start };
        let excess = if crossed_end {
            (t_next - 1.0) * len
        } else {
            (-t_next) * len
        };
        let linked_id = if crossed_end {
            seg.next_line
        } else {
            seg.before_line
        };

        // 1. Explicit KOG hard wall (`-2`)
        if linked_id == HARD_WALL_SENTINEL {
            return GroundStepResult {
                line_index: seg.line_num,
                pos: edge_pos,
                stepped_off_ledge: false,
                hit_wall: true,
                tangent_xz: rail_forward_tangent_xz(graph, seg),
            };
        }

        // 2. Explicit linked neighbor segment (`>= 0`), rejecting corrupted distant links (> 160 cm)
        if linked_id >= 0 {
            if let Some(next_seg) = find_segment(graph, linked_id as u16)
                .filter(|s| s.is_player_walkable() && s.line_num != seg.line_num)
            {
                let ds = dist_3d(edge_pos, next_seg.start);
                let de = dist_3d(edge_pos, next_seg.end);
                if ds.min(de) <= 160.0 {
                    seg = next_seg;
                    if ds <= de {
                        t = 0.0;
                        rem_t_signed = excess;
                    } else {
                        t = 1.0;
                        rem_t_signed = -excess;
                    }
                    continue;
                }
            }
        }

        // 3. Implicit touching floor seam continuation (3D dist <= 48 cm, forward direction only)
        let [tx_cur, tz_cur] = seg.tangent_xz().unwrap_or([1.0, 0.0]);
        let out_dir = if crossed_end {
            [tx_cur, tz_cur]
        } else {
            [-tx_cur, -tz_cur]
        };
        if let Some((next_seg, enter_start)) =
            find_touching_continuation(graph, seg.line_num, edge_pos, out_dir)
        {
            seg = next_seg;
            if enter_start {
                t = 0.0;
                rem_t_signed = excess;
            } else {
                t = 1.0;
                rem_t_signed = -excess;
            }
            continue;
        }

        // 4. Open endpoint (`-1`): either an elevated ledge drop-off OR an outer stage wall!
        if has_lower_platform_below(graph, edge_pos, out_dir, seg.line_num)
            || has_adjacent_pit(graph, edge_pos)
        {
            let step_off = excess.clamp(8.0, 28.0);
            return GroundStepResult {
                line_index: seg.line_num,
                pos: [
                    edge_pos[0] + out_dir[0] * step_off,
                    edge_pos[1],
                    edge_pos[2] + out_dir[1] * step_off,
                ],
                stepped_off_ledge: true,
                hit_wall: false,
                tangent_xz: rail_forward_tangent_xz(graph, seg),
            };
        }

        // Outermost stage boundary -> hard wall clamp (zero clipping outside stage!)
        return GroundStepResult {
            line_index: seg.line_num,
            pos: edge_pos,
            stepped_off_ledge: false,
            hit_wall: true,
            tangent_xz: rail_forward_tangent_xz(graph, seg),
        };
    }

    GroundStepResult {
        line_index: seg.line_num,
        pos: seg.point_at(t),
        stepped_off_ledge: false,
        hit_wall: false,
        tangent_xz: rail_forward_tangent_xz(graph, seg),
    }
}

/// Advances an airborne fighter (jumping, falling, launched, air-juggled, or knocked down)
/// with strict 2.5D corridor confinement + curved-rail tracking + highest-crossed-surface landing sweep.
///
/// Guarantees:
/// - Airborne players and launched fighters can NEVER clip past stage boundary walls (`-2` or outer edges).
/// - Curved 2.5D arenas (`tree_of_light_top`, `besma_lake`, `spiral_corridor`, `ruben_village`) keep
///   airborne fighters smoothly aligned onto the curved rail in `(X, Z)` instead of drifting off-rail!
/// - Multi-tier platforms never cause upward snap-teleports (`vel_y > 0`) or pass-through tunneling (`vel_y <= 0`).
pub fn step_airborne_rail(
    graph: &WorldLineMapGraph,
    cur_line: u16,
    prev_pos: [f32; 3],
    cand_x: f32,
    cand_y: f32,
    cand_z: f32,
    vel_y: f32,
) -> AirStepResult {
    // 1. Confine `(cand_x, cand_z)` horizontally to the nearest ENTERABLE walkable segment in the SAME Z-corridor.
    //    Solid raised terraces/cliffs that sit above the fighter (`proj[1] > max(prev_pos[1], cand_y) + 24`)
    //    with NO lower floor underneath are treated as solid cliff faces so jumping players cannot clip inside
    //    a raised stone terrace and fall into the void beneath it!
    let mut best_horiz_line = cur_line;
    let mut best_horiz_pt = [cand_x, cand_y, cand_z];
    let mut best_horiz_sq = f32::INFINITY;
    // Allow ascending fighters (`vel_y > 0`) to track horizontally toward raised next-tier ledges
    // that their ballistic jump apex can physically clear (e.g. Tree of El Stage 1 L6->L7 +240cm),
    // while still blocking truly unreachable solid cliff walls!
    let apex_boost = if vel_y > 0.0 {
        (vel_y * vel_y) / (2.0 * 4000.0)
    } else {
        0.0
    };
    let clearance_y = prev_pos[1].max(cand_y + apex_boost) + 28.0;

    for seg in &graph.segments {
        if !seg.is_player_walkable() {
            continue;
        }
        let (proj, xz_sq) = seg.project_xz(cand_x, cand_z);
        if (proj[2] - prev_pos[2]).abs() > CORRIDOR_Z_BAND_CM {
            continue;
        }
        // Reject unsupported high terraces/cliffs unless the fighter has jumped high enough to clear them
        // or there is an actual walkable lower floor strictly beneath `(proj[0], proj[2])`.
        if proj[1] > clearance_y
            && !has_floor_support_at_xz(graph, proj[0], proj[2], prev_pos[2], clearance_y)
        {
            continue;
        }
        // Prefer staying on segments close in XZ; break exact XZ ties by vertical proximity to prev_pos[1]
        let tie_y = (proj[1] - prev_pos[1]).abs() * 0.01;
        let score = xz_sq + tie_y;
        if score < best_horiz_sq {
            best_horiz_sq = score;
            best_horiz_line = seg.line_num;
            best_horiz_pt = proj;
        }
    }

    let (conf_x, conf_z, hit_wall) = if best_horiz_sq.is_finite() {
        let overshoot_xz = ((cand_x - best_horiz_pt[0]).powi(2) + (cand_z - best_horiz_pt[2]).powi(2)).sqrt();
        // If fighter flew past the stage's outer corridor boundary (and not into a genuine bungee pit), wall-clamp!
        let allow_pit = has_adjacent_pit(graph, best_horiz_pt);
        if overshoot_xz > 2.0 && !allow_pit {
            (best_horiz_pt[0], best_horiz_pt[2], true)
        } else {
            // Keep smoothly glued to curved 2.5D rail in XZ
            (best_horiz_pt[0], best_horiz_pt[2], false)
        }
    } else {
        (cand_x, cand_z, false)
    };

    // 2. Highest-crossed-surface vertical landing sweep (ONLY while descending `vel_y <= 0.0`!)
    if vel_y <= 0.0 {
        let mut landed_line: Option<u16> = None;
        let mut landed_pt: [f32; 3] = [conf_x, cand_y, conf_z];
        let mut best_surface_y = f32::NEG_INFINITY;

        for seg in &graph.segments {
            if !seg.is_player_walkable() {
                continue;
            }
            let Some(proj) = project_landing_interior(
                seg,
                conf_x,
                conf_z,
                prev_pos[2],
                4.0,
                LANDING_XZ_TOL_CM,
            ) else {
                continue;
            };
            let surface_y = proj[1];
            // Must have crossed this surface from above (never snap UP onto a platform from underneath!)
            if prev_pos[1] >= surface_y - 18.0 && cand_y <= surface_y + 2.0 && surface_y > best_surface_y {
                best_surface_y = surface_y;
                landed_line = Some(seg.line_num);
                landed_pt = [proj[0], surface_y, proj[2]];
            }
        }

        // 3. Non-pit curved-seam floor tunneling safety guard:
        //    If descending on a non-pit stage and a small seam gap (`<= 14 cm`) caused the strict
        //    interior sweep to miss the lowest corridor floor, catch cleanly on that floor instead
        //    of tunneling underneath the map!
        if landed_line.is_none() && !has_adjacent_pit(graph, [conf_x, cand_y, conf_z]) {
            let mut seam_line: Option<u16> = None;
            let mut seam_pt = [conf_x, cand_y, conf_z];
            let mut seam_y = f32::NEG_INFINITY;
            for seg in &graph.segments {
                if !seg.is_player_walkable() {
                    continue;
                }
                let Some(proj) = project_landing_interior(
                    seg,
                    conf_x,
                    conf_z,
                    prev_pos[2],
                    14.0,
                    LANDING_XZ_TOL_CM + 12.0,
                ) else {
                    continue;
                };
                if prev_pos[1] >= proj[1] - 18.0 && cand_y <= proj[1] + 2.0 && proj[1] > seam_y {
                    seam_y = proj[1];
                    seam_line = Some(seg.line_num);
                    seam_pt = proj;
                }
            }
            if let Some(sl) = seam_line {
                landed_line = Some(sl);
                landed_pt = seam_pt;
            }
        }

        if let Some(ll) = landed_line {
            let tang = find_segment(graph, ll)
                .map(|s| rail_forward_tangent_xz(graph, s))
                .unwrap_or([1.0, 0.0]);
            return AirStepResult {
                line_index: ll,
                pos: landed_pt,
                landed: true,
                hit_wall,
                tangent_xz: tang,
            };
        }
    }

    let tang = find_segment(graph, best_horiz_line)
        .map(|s| rail_forward_tangent_xz(graph, s))
        .unwrap_or([1.0, 0.0]);
    AirStepResult {
        line_index: best_horiz_line,
        pos: [conf_x, cand_y, conf_z],
        landed: false,
        hit_wall,
        tangent_xz: tang,
    }
}

// [LAYER: DOMAIN]
//! Grounded rail-chaining, ledge-drop guard, and swept airborne integration helpers
//! for `CompanionKinematics::step`.

use super::super::companion_nav::{
    dist_3d, segment_crosses_wall, LineSegment, NavEdgeAction, SubStageMapMeta, WorldLineMapGraph,
};
use super::{CharacterPhysicsPriors, CompanionKinematics};

struct StepCtx<'a> {
    graph: &'a WorldLineMapGraph,
    meta: Option<&'a SubStageMapMeta>,
    phys: &'a CharacterPhysicsPriors,
}

struct EndpointQuery<'a> {
    cur_num: u16,
    endpoint: [f32; 3],
    move_u: [f32; 2],
    visited: &'a [u16],
}

type EndpointCandidate = (bool, f32, f32, u16, [f32; 3], Option<bool>);

pub(super) fn step_kinematics(
    kin: &mut CompanionKinematics,
    graph: &WorldLineMapGraph,
    meta: Option<&SubStageMapMeta>,
    phys: &CharacterPhysicsPriors,
    move_dir_xz: [f32; 2],
    move_speed: f32,
    dt_sec: f32,
) {
    let dt = dt_sec.clamp(0.001, 0.25);
    let ctx = StepCtx { graph, meta, phys };
    if kin.on_ground && step_grounded(kin, &ctx, move_dir_xz, move_speed, dt) {
        return;
    }
    step_airborne(kin, &ctx, move_dir_xz, move_speed, dt);
}

fn step_grounded(
    kin: &mut CompanionKinematics,
    ctx: &StepCtx<'_>,
    move_dir_xz: [f32; 2],
    move_speed: f32,
    dt: f32,
) -> bool {
    let norm = (move_dir_xz[0] * move_dir_xz[0] + move_dir_xz[1] * move_dir_xz[1]).sqrt();
    if norm <= 1e-3 || move_speed <= 0.0 {
        snap_idle_to_current_line(kin, ctx.graph);
        return true;
    }
    let move_u = [move_dir_xz[0] / norm, move_dir_xz[1] / norm];
    if move_u[0].abs() > 0.05 {
        kin.is_right = move_u[0] >= 0.0;
    }
    let mut rem_dist = move_speed * dt;
    if should_use_rail_chain(kin, ctx, move_u) {
        rem_dist = advance_along_rails(kin, ctx, move_u, rem_dist);
        if rem_dist <= 1e-3 {
            return true;
        }
    }
    if resolve_post_rail_ground_step(kin, ctx, move_u, rem_dist) {
        return true;
    }
    if !has_landing_or_bridge_ahead(kin, ctx, move_u, move_speed) {
        if let Some(cur_seg) = ctx.graph.get_line(kin.line_index) {
            let (proj, _) = cur_seg.project_xz(kin.pos[0], kin.pos[2]);
            kin.pos = proj;
            return true;
        }
    }
    kin.dropping_from_y = Some((kin.line_index, kin.pos[1]));
    kin.on_ground = false;
    kin.vel_y = 0.0;
    kin.vel_x = move_u[0] * move_speed * 0.85;
    kin.vel_z = move_u[1] * move_speed * 0.85;
    false
}

fn snap_idle_to_current_line(kin: &mut CompanionKinematics, graph: &WorldLineMapGraph) {
    if let Some(cur_seg) = graph.get_line(kin.line_index) {
        let (proj, dist_sq) = cur_seg.project_xz(kin.pos[0], kin.pos[2]);
        if dist_sq <= 28.0 * 28.0 {
            kin.pos = proj;
        }
    }
}

fn should_use_rail_chain(kin: &CompanionKinematics, ctx: &StepCtx<'_>, move_u: [f32; 2]) -> bool {
    let Some(cur_seg) = ctx.graph.get_line(kin.line_index) else {
        return false;
    };
    let Some([tx, tz]) = cur_seg.tangent_xz() else {
        return false;
    };
    if (move_u[0] * tx + move_u[1] * tz).abs() >= 0.15 {
        return true;
    }
    let probe_x = kin.pos[0] + move_u[0] * 30.0;
    let probe_z = kin.pos[2] + move_u[1] * 30.0;
    let has_lateral = ctx.graph.edges.get(&kin.line_index).is_some_and(|es| {
        es.iter().any(|e| {
            matches!(e.action, NavEdgeAction::WalkOrDash)
                && ctx.graph.get_line(e.to_line).is_some_and(|ns| {
                    WorldLineMapGraph::is_line_traversable(ns, ctx.meta) && {
                        let (p, d_sq) = ns.project_xz(probe_x, probe_z);
                        d_sq <= 65.0 * 65.0 && (p[1] - kin.pos[1]).abs() <= 85.0
                    }
                })
        })
    });
    !has_lateral
}

fn advance_along_rails(
    kin: &mut CompanionKinematics,
    ctx: &StepCtx<'_>,
    move_u: [f32; 2],
    mut rem_dist: f32,
) -> f32 {
    let mut visited = [u16::MAX; 6];
    let mut visited_len = 0usize;
    let mut entered_from_start: Option<bool> = None;

    for _ in 0..6 {
        let Some(cur_seg) = ctx.graph.get_line(kin.line_index) else {
            break;
        };
        let Some((advance_done, endpoint, explicit_nb)) = step_single_rail(
            kin,
            ctx.graph,
            cur_seg,
            move_u,
            entered_from_start,
            &mut rem_dist,
        ) else {
            break;
        };
        if advance_done {
            return rem_dist;
        }
        if visited_len < visited.len() {
            visited[visited_len] = kin.line_index;
            visited_len += 1;
        }
        let query = EndpointQuery {
            cur_num: cur_seg.line_num,
            endpoint,
            move_u,
            visited: &visited[..visited_len],
        };
        let Some((next_line, seam_proj, from_start)) =
            find_connected_endpoint_segment(ctx, &query, explicit_nb)
        else {
            break;
        };
        kin.line_index = next_line;
        kin.pos = seam_proj;
        entered_from_start = from_start;
    }
    rem_dist
}

fn step_single_rail(
    kin: &mut CompanionKinematics,
    graph: &WorldLineMapGraph,
    cur_seg: &LineSegment,
    move_u: [f32; 2],
    entered_from_start: Option<bool>,
    rem_dist: &mut f32,
) -> Option<(bool, [f32; 3], i32)> {
    let dx_seg = cur_seg.end[0] - cur_seg.start[0];
    let dz_seg = cur_seg.end[2] - cur_seg.start[2];
    let seg_len = dx_seg.hypot(dz_seg);
    if seg_len <= 1e-2 {
        return None;
    }
    let (tx, tz) = (dx_seg / seg_len, dz_seg / seg_len);
    let t_cur = (((kin.pos[0] - cur_seg.start[0]) * dx_seg
        + (kin.pos[2] - cur_seg.start[2]) * dz_seg)
        / (seg_len * seg_len))
        .clamp(0.0, 1.0);
    let dot = move_u[0] * tx + move_u[1] * tz;
    let dir_sign = match entered_from_start {
        Some(true) => 1.0f32,
        Some(false) => -1.0f32,
        None if dot.abs() <= 1e-3 => {
            *rem_dist = 0.0;
            return None;
        }
        None => {
            if dot >= 0.0 {
                1.0
            } else {
                -1.0
            }
        }
    };
    let (dist_to_end, endpoint, explicit_nb) = if dir_sign > 0.0 {
        ((1.0 - t_cur) * seg_len, cur_seg.end, cur_seg.next_line)
    } else {
        (t_cur * seg_len, cur_seg.start, cur_seg.before_line)
    };
    let advance = (*rem_dist).min(dist_to_end);
    if advance > 1e-4 {
        let t_next = (t_cur + dir_sign * (advance / seg_len)).clamp(0.0, 1.0);
        let cand_pos = cur_seg.point_at(t_next);
        if segment_crosses_wall(&graph.walls, kin.pos, cand_pos) {
            *rem_dist = 0.0;
            return None;
        }
        kin.pos = cand_pos;
        *rem_dist -= advance;
    } else {
        kin.pos = cur_seg.point_at(t_cur);
    }
    Some((*rem_dist <= 1e-3, endpoint, explicit_nb))
}

fn find_best_walk_neighbor(
    kin: &CompanionKinematics,
    ctx: &StepCtx<'_>,
) -> Option<(u16, [f32; 3], f32)> {
    let mut best: Option<(u16, [f32; 3], f32)> = None;
    for e in ctx
        .graph
        .edges
        .get(&kin.line_index)
        .map(Vec::as_slice)
        .unwrap_or(&[])
    {
        if !matches!(e.action, NavEdgeAction::WalkOrDash) {
            continue;
        }
        let Some(ns) = ctx.graph.get_line(e.to_line) else {
            continue;
        };
        if !WorldLineMapGraph::is_line_traversable(ns, ctx.meta) {
            continue;
        }
        let (proj, dist_sq) = ns.project_xz(kin.pos[0], kin.pos[2]);
        if dist_sq <= 28.0 * 28.0
            && (proj[1] - kin.pos[1]).abs() <= 95.0
            && best.is_none_or(|(_, _, b)| dist_sq < b)
        {
            best = Some((ns.line_num, proj, dist_sq));
        }
    }
    best
}

fn resolve_post_rail_ground_step(
    kin: &mut CompanionKinematics,
    ctx: &StepCtx<'_>,
    move_u: [f32; 2],
    rem_dist: f32,
) -> bool {
    let prev_pos = kin.pos;
    let next_pos = [
        kin.pos[0] + move_u[0] * rem_dist,
        kin.pos[1],
        kin.pos[2] + move_u[1] * rem_dist,
    ];
    if !segment_crosses_wall(&ctx.graph.walls, prev_pos, next_pos) {
        kin.pos = next_pos;
    }
    let best = find_best_walk_neighbor(kin, ctx);
    if let Some(cur_seg) = ctx.graph.get_line(kin.line_index) {
        let (proj, dist_sq) = cur_seg.project_xz(kin.pos[0], kin.pos[2]);
        let ux_seg = cur_seg.end[0] - cur_seg.start[0];
        let uz_seg = cur_seg.end[2] - cur_seg.start[2];
        let seg_len_sq = ux_seg * ux_seg + uz_seg * uz_seg;
        let t_raw = if seg_len_sq > 1e-3 {
            ((kin.pos[0] - cur_seg.start[0]) * ux_seg + (kin.pos[2] - cur_seg.start[2]) * uz_seg)
                / seg_len_sq
        } else {
            0.5
        };
        let past_endpoints = !(0.0..=1.0).contains(&t_raw);
        let eps = if past_endpoints { 0.05 } else { 1.0 };
        let neighbor_closer = best.is_some_and(|(_, _, nb_sq)| nb_sq + eps < dist_sq);
        let within_endpoints = !past_endpoints && dist_sq <= 28.0 * 28.0;
        let stick_radius = (rem_dist * 0.35).min(18.0);
        if (within_endpoints || dist_sq <= stick_radius * stick_radius) && !neighbor_closer {
            kin.pos = proj;
            return true;
        }
    }
    if let Some((nl, proj, _)) = best {
        kin.pos = proj;
        kin.line_index = nl;
        return true;
    }
    false
}

fn has_landing_or_bridge_ahead(
    kin: &CompanionKinematics,
    ctx: &StepCtx<'_>,
    move_u: [f32; 2],
    move_speed: f32,
) -> bool {
    ctx.graph.segments.iter().any(|seg| {
        if seg.line_num == kin.line_index || !WorldLineMapGraph::is_line_traversable(seg, ctx.meta)
        {
            return false;
        }
        let (p, d_sq) = seg.project_xz(kin.pos[0], kin.pos[2]);
        let in_forward_cone =
            (p[0] - kin.pos[0]) * move_u[0] + (p[2] - kin.pos[2]) * move_u[1] >= 0.0;
        if !in_forward_cone {
            return false;
        }
        if d_sq <= 90.0 * 90.0 && (p[1] - kin.pos[1]).abs() <= 85.0 {
            return true;
        }
        let dy_down = kin.pos[1] - p[1];
        if dy_down <= 5.0 {
            return false;
        }
        let t_fall = (2.0 * dy_down / ctx.phys.g_accel.max(1_000.0)).sqrt();
        let drop_reach = (30.0 + (move_speed * 0.85) * t_fall + 24.0).min(650.0);
        d_sq <= drop_reach * drop_reach
    })
}

fn apply_air_steering(
    kin: &mut CompanionKinematics,
    phys: &CharacterPhysicsPriors,
    move_dir_xz: [f32; 2],
    move_speed: f32,
) {
    let air_norm = move_dir_xz[0].hypot(move_dir_xz[1]);
    if air_norm <= 1e-3 || move_speed <= 0.0 || kin.vel_y > phys.jump_speed * 1.1 {
        return;
    }
    let ux = move_dir_xz[0] / air_norm;
    let uz = move_dir_xz[1] / air_norm;
    let steer_speed = if air_norm <= 1.05 {
        move_speed * 0.85
    } else {
        (air_norm * 2.0).min(move_speed * 0.85)
    };
    kin.vel_x = kin.vel_x * 0.65 + ux * steer_speed * 0.35;
    kin.vel_z = kin.vel_z * 0.65 + uz * steer_speed * 0.35;
}

fn find_swept_landing(
    kin: &CompanionKinematics,
    ctx: &StepCtx<'_>,
    prev_pos: [f32; 3],
) -> Option<(u16, [f32; 3])> {
    let mut best_land: Option<(u16, [f32; 3], f32)> = None;
    for seg in &ctx.graph.segments {
        if !WorldLineMapGraph::is_line_traversable(seg, ctx.meta) {
            continue;
        }
        if let Some((drop_line, drop_y)) = kin.dropping_from_y {
            if seg.line_num == drop_line && kin.pos[1] >= drop_y - 45.0 {
                continue;
            }
        }
        let (curr_proj, curr_xz_sq) = seg.project_xz(kin.pos[0], kin.pos[2]);
        if curr_xz_sq > 24.0 * 24.0 {
            continue;
        }
        let (prev_proj, _) = seg.project_xz(prev_pos[0], prev_pos[2]);
        let prev_clear = prev_pos[1] - prev_proj[1];
        let curr_clear = kin.pos[1] - curr_proj[1];
        let is_incline = (seg.end[1] - seg.start[1]).abs() > 1.0;
        let landed = if kin.vel_y <= 0.0 {
            prev_clear >= -20.0 && curr_clear <= 15.0
        } else {
            is_incline && prev_clear >= -6.0 && curr_clear <= 2.0 && curr_clear < prev_clear
        };
        if !landed {
            continue;
        }
        let replace = match best_land {
            None => true,
            Some((_, best_proj, best_xz_sq)) if curr_xz_sq <= 16.0 && best_xz_sq <= 16.0 => {
                curr_proj[1] > best_proj[1]
            }
            Some((_, _, best_xz_sq)) => curr_xz_sq < best_xz_sq,
        };
        if replace {
            best_land = Some((seg.line_num, curr_proj, curr_xz_sq));
        }
    }
    best_land.map(|(line, proj, _)| (line, proj))
}

fn land_on_surface(kin: &mut CompanionKinematics, line: u16, pos: [f32; 3]) {
    kin.pos = pos;
    kin.vel_x = 0.0;
    kin.vel_y = 0.0;
    kin.vel_z = 0.0;
    kin.line_index = line;
    kin.on_ground = true;
    kin.dropping_from_y = None;
}

fn step_airborne(
    kin: &mut CompanionKinematics,
    ctx: &StepCtx<'_>,
    move_dir_xz: [f32; 2],
    move_speed: f32,
    dt: f32,
) {
    apply_air_steering(kin, ctx.phys, move_dir_xz, move_speed);
    let est_step = (kin.vel_x.hypot(kin.vel_z) * dt)
        .max(kin.vel_y.abs() * dt)
        .max(0.5 * ctx.phys.g_accel * dt * dt);
    let min_substeps = if dt > 0.04 { 4 } else { 1 };
    let substeps = ((est_step / 12.0).ceil() as usize).clamp(min_substeps, 16);
    let sub_dt = dt / substeps as f32;

    for _ in 0..substeps {
        let prev_pos = kin.pos;
        let next_xz = [
            kin.pos[0] + kin.vel_x * sub_dt,
            kin.pos[1],
            kin.pos[2] + kin.vel_z * sub_dt,
        ];
        if !segment_crosses_wall(&ctx.graph.walls, prev_pos, next_xz) {
            kin.pos[0] = next_xz[0];
            kin.pos[2] = next_xz[2];
        } else {
            kin.vel_x = 0.0;
            kin.vel_z = 0.0;
        }
        kin.vel_y = (kin.vel_y - ctx.phys.g_accel * sub_dt).max(-ctx.phys.max_g_speed);
        kin.pos[1] += kin.vel_y * sub_dt;

        if let Some((line, proj)) = find_swept_landing(kin, ctx, prev_pos) {
            land_on_surface(kin, line, proj);
            return;
        }
    }

    if kin.pos[1] < -2_000.0 {
        if let Some(line) = ctx.graph.nearest_walkable_line(kin.pos, ctx.meta) {
            if let Some(seg) = ctx.graph.get_line(line) {
                land_on_surface(kin, line, seg.midpoint());
            }
        }
    }
}

fn score_endpoint_candidate(
    ctx: &StepCtx<'_>,
    query: &EndpointQuery<'_>,
    ns: &LineSegment,
    is_explicit: bool,
) -> Option<EndpointCandidate> {
    if ns.line_num == query.cur_num
        || query.visited.contains(&ns.line_num)
        || !WorldLineMapGraph::is_line_traversable(ns, ctx.meta)
    {
        return None;
    }
    let (proj, dist_xz_sq) = ns.project_xz(query.endpoint[0], query.endpoint[2]);
    let dy = (proj[1] - query.endpoint[1]).abs();
    let (max_xz, max_dy) = if is_explicit {
        (28.0, 120.0)
    } else {
        (20.0, 45.0)
    };
    if dist_xz_sq > max_xz * max_xz
        || dy > max_dy
        || segment_crosses_wall(&ctx.graph.walls, query.endpoint, proj)
    {
        return None;
    }
    let d_start = dist_3d(proj, ns.start);
    let d_end = dist_3d(proj, ns.end);
    let entered_from_start = if d_start <= 25.0 && d_start <= d_end {
        Some(true)
    } else if d_end <= 25.0 {
        Some(false)
    } else {
        None
    };
    let align_dot = endpoint_align_dot(ns, entered_from_start, query.move_u);
    if !is_explicit && align_dot < -0.35 {
        return None;
    }
    Some((
        is_explicit,
        align_dot,
        dist_xz_sq.sqrt() + dy,
        ns.line_num,
        proj,
        entered_from_start,
    ))
}

fn endpoint_align_dot(ns: &LineSegment, entered_from_start: Option<bool>, move_u: [f32; 2]) -> f32 {
    ns.tangent_xz().map_or(0.0, |[tx, tz]| {
        let sign = match entered_from_start {
            Some(true) => 1.0,
            Some(false) => -1.0,
            None => {
                if move_u[0] * tx + move_u[1] * tz >= 0.0 {
                    1.0
                } else {
                    -1.0
                }
            }
        };
        (tx * sign) * move_u[0] + (tz * sign) * move_u[1]
    })
}

fn is_better_endpoint(cand: &EndpointCandidate, best: Option<&EndpointCandidate>) -> bool {
    let Some(&(b_exp, b_align, b_dist, _, _, _)) = best else {
        return true;
    };
    let (is_explicit, align_dot, seam_dist) = (cand.0, cand.1, cand.2);
    (is_explicit && !b_exp && align_dot >= -0.25)
        || (is_explicit == b_exp
            && (align_dot > b_align + 0.05
                || ((align_dot - b_align).abs() <= 0.05 && seam_dist < b_dist)))
}

fn find_connected_endpoint_segment(
    ctx: &StepCtx<'_>,
    query: &EndpointQuery<'_>,
    explicit_nb: i32,
) -> Option<(u16, [f32; 3], Option<bool>)> {
    let mut best: Option<EndpointCandidate> = None;
    if explicit_nb >= 0 {
        if let Some(ns) = ctx.graph.get_line(explicit_nb as u16) {
            if let Some(cand) = score_endpoint_candidate(ctx, query, ns, true) {
                if is_better_endpoint(&cand, best.as_ref()) {
                    best = Some(cand);
                }
            }
        }
    }
    for ns in &ctx.graph.segments {
        if ns.line_num == query.cur_num || (explicit_nb >= 0 && ns.line_num == explicit_nb as u16) {
            continue;
        }
        let is_rev =
            ns.before_line == i32::from(query.cur_num) || ns.next_line == i32::from(query.cur_num);
        if let Some(cand) = score_endpoint_candidate(ctx, query, ns, is_rev) {
            if is_better_endpoint(&cand, best.as_ref()) {
                best = Some(cand);
            }
        }
    }
    best.map(|(_, _, _, line, proj, from_start)| (line, proj, from_start))
}

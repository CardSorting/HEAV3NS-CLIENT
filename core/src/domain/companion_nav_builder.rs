// [LAYER: DOMAIN]
//! Graph-construction helpers for `WorldLineMapGraph::from_segments`.

use std::collections::{HashMap, HashSet, VecDeque};

use super::*;

fn entry_toward_midpoint(pb: [f32; 3], seg: &LineSegment) -> [f32; 3] {
    let b_mid = seg.midpoint();
    [
        pb[0] + 0.15 * (b_mid[0] - pb[0]),
        pb[1] + 0.15 * (b_mid[1] - pb[1]),
        pb[2] + 0.15 * (b_mid[2] - pb[2]),
    ]
}

fn push_direct_walk(
    from: &LineSegment,
    to: &LineSegment,
    max_jump_height: f32,
    edges: &mut HashMap<u16, Vec<NavEdge>>,
    direct_walk_adj: &mut HashMap<u16, Vec<u16>>,
) {
    let list = edges.entry(from.line_num).or_default();
    if list.iter().any(|e| e.to_line == to.line_num) {
        return;
    }
    let (_, pa, pb) = closest_points_xz(from, to);
    if (pb[1] - pa[1]).abs() > max_jump_height {
        return;
    }
    let cost = (dist_3d(from.midpoint(), pa) + dist_3d(pb, to.midpoint())).max(1.0);
    let entry = entry_toward_midpoint(pb, to);
    list.push(NavEdge {
        to_line: to.line_num,
        action: NavEdgeAction::WalkOrDash,
        cost,
        entry_pos: entry,
        landing_pos: entry,
        required_dy: 0.0,
    });
    let adj = direct_walk_adj.entry(from.line_num).or_default();
    if !adj.contains(&to.line_num) {
        adj.push(to.line_num);
    }
}

fn min_endpoint_gap(a: &LineSegment, b: &LineSegment) -> f32 {
    [a.start, a.end]
        .iter()
        .flat_map(|&pa| [b.start, b.end].into_iter().map(move |pb| dist_3d(pa, pb)))
        .fold(f32::INFINITY, f32::min)
}

fn add_explicit_walk_links(
    segments: &[LineSegment],
    walkable: &[&LineSegment],
    by_line: &HashMap<u16, usize>,
    max_jump_height: f32,
    edges: &mut HashMap<u16, Vec<NavEdge>>,
    direct_walk_adj: &mut HashMap<u16, Vec<u16>>,
) {
    for &a in walkable {
        for &neighbor in &[a.before_line, a.next_line] {
            if neighbor < 0 {
                continue;
            }
            let Some(&b_idx) = by_line.get(&(neighbor as u16)) else {
                continue;
            };
            let b = &segments[b_idx];
            if !b.is_player_walkable() || b.line_num == a.line_num {
                continue;
            }
            push_direct_walk(a, b, max_jump_height, edges, direct_walk_adj);
            if min_endpoint_gap(a, b) <= 35.0 {
                push_direct_walk(b, a, max_jump_height, edges, direct_walk_adj);
            }
        }
    }
}

fn add_touching_seam_links(
    walkable: &[&LineSegment],
    walls: &[LineSegment],
    max_jump_height: f32,
    edges: &mut HashMap<u16, Vec<NavEdge>>,
    direct_walk_adj: &mut HashMap<u16, Vec<u16>>,
) {
    for (i, &a) in walkable.iter().enumerate() {
        for &b in &walkable[i + 1..] {
            let best_ep = [
                (a.start, b.start),
                (a.start, b.end),
                (a.end, b.start),
                (a.end, b.end),
            ]
            .into_iter()
            .min_by(|&(p1, q1), &(p2, q2)| dist_3d(p1, q1).total_cmp(&dist_3d(p2, q2)));
            if let Some((pa, pb)) = best_ep {
                if dist_3d(pa, pb) <= 20.0 && !segment_crosses_wall(walls, pa, pb) {
                    push_direct_walk(a, b, max_jump_height, edges, direct_walk_adj);
                    push_direct_walk(b, a, max_jump_height, edges, direct_walk_adj);
                }
            }
        }
    }
}

fn compute_walk_reach(
    walkable: &[&LineSegment],
    direct_walk_adj: &HashMap<u16, Vec<u16>>,
) -> HashMap<u16, HashSet<u16>> {
    let mut reach_map = HashMap::with_capacity(walkable.len());
    for &a in walkable {
        let mut reach = HashSet::new();
        let mut q = VecDeque::new();
        reach.insert(a.line_num);
        q.push_back((a.line_num, 0u8));
        while let Some((u, depth)) = q.pop_front() {
            if depth >= 10 {
                continue;
            }
            for &v in direct_walk_adj.get(&u).map(Vec::as_slice).unwrap_or(&[]) {
                if reach.insert(v) {
                    q.push_back((v, depth + 1));
                }
            }
        }
        reach_map.insert(a.line_num, reach);
    }
    reach_map
}

fn add_portal_edges_for_segment(
    a: &LineSegment,
    segments: &[LineSegment],
    by_line: &HashMap<u16, usize>,
    potal_by_group: &HashMap<i32, Vec<u16>>,
    list: &mut Vec<NavEdge>,
) {
    if a.teleport_line >= 0 {
        if let Some(&b_idx) = by_line.get(&(a.teleport_line as u16)) {
            let b = &segments[b_idx];
            if b.is_player_walkable() && b.line_num != a.line_num {
                list.push(NavEdge {
                    to_line: b.line_num,
                    action: NavEdgeAction::Portal,
                    cost: 35.0,
                    entry_pos: a.midpoint(),
                    landing_pos: b.midpoint(),
                    required_dy: 0.0,
                });
            }
        }
        return;
    }
    if a.line_type != LINE_TYPE_POTAL || a.potal_group <= 0 {
        return;
    }
    for &pid in potal_by_group
        .get(&a.potal_group)
        .map(Vec::as_slice)
        .unwrap_or(&[])
    {
        if pid != a.line_num && list.iter().all(|e| e.to_line != pid) {
            let lpos = by_line
                .get(&pid)
                .map_or(a.midpoint(), |&i| segments[i].midpoint());
            list.push(NavEdge {
                to_line: pid,
                action: NavEdgeAction::Portal,
                cost: 35.0,
                entry_pos: a.midpoint(),
                landing_pos: lpos,
                required_dy: 0.0,
            });
        }
    }
}

fn add_jump_pad_edges_for_segment(
    a: &LineSegment,
    walkable: &[&LineSegment],
    list: &mut Vec<NavEdge>,
) {
    let is_pad = matches!(a.line_type, LINE_TYPE_JUMP_UP_REL | LINE_TYPE_JUMP_UP_ABS)
        && a.jump_speed_y > 100.0;
    if !is_pad {
        return;
    }
    let pad_apex = (a.jump_speed_y * a.jump_speed_y) / (2.0 * 4_000.0) + 140.0;
    for &b in walkable {
        if a.line_num == b.line_num {
            continue;
        }
        let (dist_xz, pa, pb) = closest_points_xz(a, b);
        let dy = pb[1] - pa[1];
        if dy > 20.0 && dy <= pad_apex && dist_xz <= 950.0 {
            list.push(NavEdge {
                to_line: b.line_num,
                action: NavEdgeAction::JumpPad,
                cost: (dist_3d(pa, pb) + 45.0).max(10.0),
                entry_pos: a.midpoint(),
                landing_pos: pb,
                required_dy: 0.0,
            });
        }
    }
}

fn add_portals_and_jump_pads(
    segments: &[LineSegment],
    walkable: &[&LineSegment],
    by_line: &HashMap<u16, usize>,
    edges: &mut HashMap<u16, Vec<NavEdge>>,
) {
    let mut potal_by_group: HashMap<i32, Vec<u16>> = HashMap::new();
    for &s in walkable {
        if s.line_type == LINE_TYPE_POTAL && s.potal_group > 0 {
            potal_by_group
                .entry(s.potal_group)
                .or_default()
                .push(s.line_num);
        }
    }
    for &a in walkable {
        let list = edges.entry(a.line_num).or_default();
        add_portal_edges_for_segment(a, segments, by_line, &potal_by_group, list);
        add_jump_pad_edges_for_segment(a, walkable, list);
    }
}

fn synthesize_pair_edge(
    a: &LineSegment,
    b: &LineSegment,
    walls: &[LineSegment],
    near_walk: Option<&HashSet<u16>>,
    reach_cap: f32,
) -> Option<NavEdge> {
    let (dist_xz, pa, pb) = closest_points_xz(a, b);
    let dy = pb[1] - pa[1];

    if dist_xz <= 65.0 && dy.abs() <= 45.0 {
        if segment_crosses_wall(walls, pa, pb) {
            return None;
        }
        let entry = entry_toward_midpoint(pb, b);
        return Some(NavEdge {
            to_line: b.line_num,
            action: NavEdgeAction::WalkOrDash,
            cost: (dist_xz + dy.abs() + 20.0).max(1.0),
            entry_pos: entry,
            landing_pos: entry,
            required_dy: 0.0,
        });
    }

    if near_walk.is_some_and(|s| s.contains(&b.line_num)) && dy.abs() <= 160.0 {
        return None;
    }

    let land_b = entry_toward_midpoint(pb, b);
    let seg_travel = dist_3d(a.midpoint(), pa) + dist_3d(pb, b.midpoint());

    if dy > 35.0 && dy <= reach_cap && dist_xz <= 460.0 && !segment_crosses_wall(walls, pa, pb) {
        let action = if dist_xz > 150.0 || dy > reach_cap * 0.68 {
            NavEdgeAction::DashJump
        } else {
            NavEdgeAction::JumpUp
        };
        return Some(NavEdge {
            to_line: b.line_num,
            action,
            cost: (seg_travel + dist_xz + dy * 1.4 + 260.0).max(1.0),
            entry_pos: pa,
            landing_pos: land_b,
            required_dy: dy,
        });
    }

    if dy.abs() <= 45.0
        && dist_xz > 65.0
        && dist_xz <= 440.0
        && !segment_crosses_wall(walls, pa, pb)
    {
        return Some(NavEdge {
            to_line: b.line_num,
            action: NavEdgeAction::DashJump,
            cost: (seg_travel + dist_xz + 240.0).max(1.0),
            entry_pos: pa,
            landing_pos: land_b,
            required_dy: 0.0,
        });
    }

    if (-12_000.0..=-45.0).contains(&dy) {
        let drop_horiz = (260.0 + 600.0 * ((-dy) / 4_000.0).sqrt()).min(1_100.0);
        let is_endpoint_walkoff =
            !a.can_down && (dist_3d(pa, a.start) <= 45.0 || dist_3d(pa, a.end) <= 45.0);
        if (a.can_down || is_endpoint_walkoff)
            && dist_xz <= drop_horiz
            && !segment_crosses_wall(walls, pa, pb)
        {
            return Some(NavEdge {
                to_line: b.line_num,
                action: NavEdgeAction::DropDown,
                cost: (seg_travel + dist_xz + (-dy) * 0.55 + 220.0).max(1.0),
                entry_pos: pa,
                landing_pos: land_b,
                required_dy: 0.0,
            });
        }
    }
    None
}

fn add_synthesized_edges(
    walkable: &[&LineSegment],
    walls: &[LineSegment],
    two_hop_walk: &HashMap<u16, HashSet<u16>>,
    max_jump_height: f32,
    edges: &mut HashMap<u16, Vec<NavEdge>>,
) {
    let reach_cap = max_jump_height.max(410.0);
    for &a in walkable {
        let near_walk = two_hop_walk.get(&a.line_num);
        for &b in walkable {
            if a.line_num == b.line_num {
                continue;
            }
            if edges
                .get(&a.line_num)
                .is_some_and(|list| list.iter().any(|e| e.to_line == b.line_num))
            {
                continue;
            }
            if let Some(edge) = synthesize_pair_edge(a, b, walls, near_walk, reach_cap) {
                edges.entry(a.line_num).or_default().push(edge);
            }
        }
    }
}

pub(super) fn build_world_linemap_graph(
    world_id: i32,
    segments: Vec<LineSegment>,
    max_jump_height: f32,
) -> WorldLineMapGraph {
    let mut by_line = HashMap::with_capacity(segments.len());
    let mut walls = Vec::new();
    for (idx, seg) in segments.iter().enumerate() {
        by_line.insert(seg.line_num, idx);
        if seg.enabled && (seg.line_type == LINE_TYPE_WALL || !seg.can_pass) {
            walls.push(*seg);
        }
    }

    let walkable: Vec<&LineSegment> = segments.iter().filter(|s| s.is_player_walkable()).collect();
    let mut edges: HashMap<u16, Vec<NavEdge>> = HashMap::with_capacity(walkable.len());
    let mut direct_walk_adj: HashMap<u16, Vec<u16>> = HashMap::with_capacity(walkable.len());

    add_explicit_walk_links(
        &segments,
        &walkable,
        &by_line,
        max_jump_height,
        &mut edges,
        &mut direct_walk_adj,
    );
    add_touching_seam_links(
        &walkable,
        &walls,
        max_jump_height,
        &mut edges,
        &mut direct_walk_adj,
    );
    let two_hop_walk = compute_walk_reach(&walkable, &direct_walk_adj);
    add_portals_and_jump_pads(&segments, &walkable, &by_line, &mut edges);
    add_synthesized_edges(
        &walkable,
        &walls,
        &two_hop_walk,
        max_jump_height,
        &mut edges,
    );

    WorldLineMapGraph {
        world_id,
        segments,
        walls,
        by_line,
        edges,
    }
}

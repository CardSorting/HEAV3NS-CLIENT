// [LAYER: DOMAIN]
//! Pure 2.5D LineMap geometry, physically-validated A* navigation graph, objective targeting,
//! and character kinematics for AI dungeon companions (0% I/O).

use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap};

pub fn dist_3d(a: [f32; 3], b: [f32; 3]) -> f32 {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    let dz = a[2] - b[2];
    (dx * dx + dy * dy + dz * dz).sqrt()
}

pub const LINE_TYPE_NORMAL: u8 = 0;
pub const LINE_TYPE_WALL: u8 = 1;
pub const LINE_TYPE_POTAL: u8 = 2;
pub const LINE_TYPE_HOLE: u8 = 3;
pub const LINE_TYPE_JUMP_UP_REL: u8 = 4;
pub const LINE_TYPE_JUMP_UP_ABS: u8 = 5;
pub const LINE_TYPE_BUNGEE: u8 = 6;
pub const LINE_TYPE_MONSTER_ROAD: u8 = 7;
pub const LINE_TYPE_UNIT_ROAD: u8 = 8;

pub const CLEAR_COND_KILL_ALL_ACTIVE: u8 = 0;
pub const CLEAR_COND_KILL_KEYCODE: u8 = 1;
pub const CLEAR_COND_KILL_KEYCODE_ANY: u8 = 2;
pub const CLEAR_COND_KILL_NPC_TYPE: u8 = 3;
pub const CLEAR_COND_KILL_KEYCODE_COUNT: u8 = 4;
pub const CLEAR_COND_PORTAL_AFTER_KILL_ALL: u8 = 5;
pub const CLEAR_COND_TIME: u8 = 6;

pub const GO_TYPE_NONE: u8 = 0;
pub const GO_TYPE_RIGHT: u8 = 1;
pub const GO_TYPE_LEFT: u8 = 2;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LineSegment {
    pub line_num: u16,
    pub line_type: u8,
    pub enabled: bool,
    pub before_line: i32,
    pub next_line: i32,
    pub line_set: i32,
    pub potal_group: i32,
    pub start: [f32; 3],
    pub end: [f32; 3],
    pub teleport_line: i32,
    pub jump_speed_x: f32,
    pub jump_speed_y: f32,
    pub can_down: bool,
    pub can_pass: bool,
}

impl Default for LineSegment {
    fn default() -> Self {
        Self {
            line_num: 0,
            line_type: LINE_TYPE_NORMAL,
            enabled: true,
            before_line: -1,
            next_line: -1,
            line_set: 0,
            potal_group: 0,
            start: [0.0; 3],
            end: [0.0; 3],
            teleport_line: -1,
            jump_speed_x: 0.0,
            jump_speed_y: 0.0,
            can_down: true,
            can_pass: true,
        }
    }
}

impl LineSegment {
    pub fn is_player_walkable(&self) -> bool {
        self.enabled
            && matches!(
                self.line_type,
                LINE_TYPE_NORMAL
                    | LINE_TYPE_POTAL
                    | LINE_TYPE_JUMP_UP_REL
                    | LINE_TYPE_JUMP_UP_ABS
                    | LINE_TYPE_UNIT_ROAD
            )
    }

    pub fn midpoint(&self) -> [f32; 3] {
        [
            0.5 * (self.start[0] + self.end[0]),
            0.5 * (self.start[1] + self.end[1]),
            0.5 * (self.start[2] + self.end[2]),
        ]
    }

    pub fn min_x(&self) -> f32 {
        self.start[0].min(self.end[0])
    }

    pub fn max_x(&self) -> f32 {
        self.start[0].max(self.end[0])
    }

    pub fn min_y(&self) -> f32 {
        self.start[1].min(self.end[1])
    }

    pub fn max_y(&self) -> f32 {
        self.start[1].max(self.end[1])
    }

    pub fn length_xz(&self) -> f32 {
        let dx = self.end[0] - self.start[0];
        let dz = self.end[2] - self.start[2];
        (dx * dx + dz * dz).sqrt().max(1.0)
    }

    /// Returns the unit XZ rail tangent `(tx, tz)` from `start` toward `end`, or `None` for
    /// degenerate vertical segments.
    pub fn tangent_xz(&self) -> Option<[f32; 2]> {
        let dx = self.end[0] - self.start[0];
        let dz = self.end[2] - self.start[2];
        let len = dx.hypot(dz);
        if len > 1e-3 {
            Some([dx / len, dz / len])
        } else {
            None
        }
    }

    pub fn point_at(&self, t: f32) -> [f32; 3] {
        let tc = t.clamp(0.0, 1.0);
        [
            self.start[0] + tc * (self.end[0] - self.start[0]),
            self.start[1] + tc * (self.end[1] - self.start[1]),
            self.start[2] + tc * (self.end[2] - self.start[2]),
        ]
    }

    /// Projects world `(x, z)` onto the 3D segment parameter `t in [0.0, 1.0]` and returns
    /// `(projected_xyz, squared_distance_xz)`.
    pub fn project_xz(&self, x: f32, z: f32) -> ([f32; 3], f32) {
        let dx = self.end[0] - self.start[0];
        let dz = self.end[2] - self.start[2];
        let len_sq = dx * dx + dz * dz;
        let t = if len_sq <= 1e-4 {
            0.0
        } else {
            (((x - self.start[0]) * dx + (z - self.start[2]) * dz) / len_sq).clamp(0.0, 1.0)
        };
        let proj = self.point_at(t);
        let ddx = x - proj[0];
        let ddz = z - proj[2];
        (proj, ddx * ddx + ddz * ddz)
    }
}

/// Computes `(min_dist_xz, point_on_a_3d, point_on_b_3d)` between two segments projected onto XZ.
pub fn closest_points_xz(a: &LineSegment, b: &LineSegment) -> (f32, [f32; 3], [f32; 3]) {
    let mut best_sq = f32::INFINITY;
    let mut best_a = a.start;
    let mut best_b = b.start;

    let samples = [0.0f32, 0.25, 0.5, 0.75, 1.0];
    for &ta in &samples {
        let pa = a.point_at(ta);
        let (pb, sq) = b.project_xz(pa[0], pa[2]);
        if sq < best_sq {
            best_sq = sq;
            best_a = pa;
            best_b = pb;
        }
    }
    for &tb in &samples {
        let pb = b.point_at(tb);
        let (pa, sq) = a.project_xz(pb[0], pb[2]);
        if sq < best_sq {
            best_sq = sq;
            best_a = pa;
            best_b = pb;
        }
    }
    let ux = a.end[0] - a.start[0];
    let uz = a.end[2] - a.start[2];
    let vx = b.end[0] - b.start[0];
    let vz = b.end[2] - b.start[2];
    let det = ux * vz - uz * vx;
    if det.abs() > 1e-3 {
        let rx = b.start[0] - a.start[0];
        let rz = b.start[2] - a.start[2];
        let ta = (rx * vz - rz * vx) / det;
        let tb = (rx * uz - rz * ux) / det;
        if (0.0..=1.0).contains(&ta) && (0.0..=1.0).contains(&tb) {
            let pa = a.point_at(ta);
            let pb = b.point_at(tb);
            let dx = pa[0] - pb[0];
            let dz = pa[2] - pb[2];
            let sq = dx * dx + dz * dz;
            if sq < best_sq {
                best_sq = sq;
                best_a = pa;
                best_b = pb;
            }
        }
    }

    (best_sq.sqrt(), best_a, best_b)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WorldSpawnPoint {
    pub world_id: i32,
    pub spawn_idx: u16,
    pub pos: [f32; 3],
    pub is_right: bool,
    pub line_index: i32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SubStageMapMeta {
    pub dungeon_id: i32,
    pub stage_idx: i32,
    pub sub_stage_idx: i32,
    pub world_id: i32,
    pub start_line_set: i32,
    pub main_line_set: i32,
    pub end_line_set: i32,
    pub go_type: u8,
    pub clear_condition: u8,
    pub target_npc_ids: Vec<i32>,
    pub curtain_lines: Vec<u16>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NavEdgeAction {
    WalkOrDash,
    JumpUp,
    DashJump,
    DropDown,
    Portal,
    JumpPad,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct NavEdge {
    pub to_line: u16,
    pub action: NavEdgeAction,
    pub cost: f32,
    pub entry_pos: [f32; 3],
    pub landing_pos: [f32; 3],
    pub required_dy: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct NavStep {
    pub line_num: u16,
    pub action: NavEdgeAction,
    pub waypoint: [f32; 3],
    pub landing_pos: [f32; 3],
}

pub(super) fn segment_crosses_wall(walls: &[LineSegment], p0: [f32; 3], p1: [f32; 3]) -> bool {
    let min_x = p0[0].min(p1[0]);
    let max_x = p0[0].max(p1[0]);
    let min_z = p0[2].min(p1[2]);
    let max_z = p0[2].max(p1[2]);
    let min_y = p0[1].min(p1[1]) + 25.0;
    let max_y = p0[1].max(p1[1]) + 110.0;

    for w in walls {
        if !w.enabled {
            continue;
        }
        // Only vertical overlap between character capsule and wall height matters.
        if max_y < w.min_y() || min_y > w.max_y() {
            continue;
        }
        let w_xz_dx = w.end[0] - w.start[0];
        let w_xz_dz = w.end[2] - w.start[2];
        if w_xz_dx * w_xz_dx + w_xz_dz * w_xz_dz <= 400.0 {
            // Vertical wall column at (w.start.x, w.start.z): check if X path crosses wall X near Z.
            let wx = 0.5 * (w.start[0] + w.end[0]);
            let wz = 0.5 * (w.start[2] + w.end[2]);
            if min_x < wx - 5.0 && max_x > wx + 5.0 && min_z - 140.0 <= wz && max_z + 140.0 >= wz {
                return true;
            }
        } else {
            let ux = p1[0] - p0[0];
            let uz = p1[2] - p0[2];
            let det = ux * w_xz_dz - uz * w_xz_dx;
            if det.abs() > 1e-3 {
                let rx = w.start[0] - p0[0];
                let rz = w.start[2] - p0[2];
                let ta = (rx * w_xz_dz - rz * w_xz_dx) / det;
                let tb = (rx * uz - rz * ux) / det;
                if (0.05..=0.95).contains(&ta) && (0.0..=1.0).contains(&tb) {
                    return true;
                }
            }
        }
    }
    false
}

/// Static 2.5D navigation graph built from a dungeon world's `*_linemap.lua` segments.
#[derive(Clone, Debug, Default)]
pub struct WorldLineMapGraph {
    pub world_id: i32,
    pub segments: Vec<LineSegment>,
    pub walls: Vec<LineSegment>,
    pub by_line: HashMap<u16, usize>,
    pub edges: HashMap<u16, Vec<NavEdge>>,
}

#[path = "companion_nav_builder.rs"]
mod nav_builder;

impl WorldLineMapGraph {
    pub fn from_segments(world_id: i32, segments: Vec<LineSegment>, max_jump_height: f32) -> Self {
        nav_builder::build_world_linemap_graph(world_id, segments, max_jump_height)
    }

    pub fn get_line(&self, line_num: u16) -> Option<&LineSegment> {
        self.by_line.get(&line_num).map(|&idx| &self.segments[idx])
    }

    pub fn is_line_allowed(seg: &LineSegment, meta: Option<&SubStageMapMeta>) -> bool {
        if !seg.is_player_walkable() {
            return false;
        }
        let Some(m) = meta else {
            return true;
        };
        if m.curtain_lines.contains(&seg.line_num) {
            return true;
        }
        if m.main_line_set >= 0 {
            seg.line_set == m.main_line_set
                || seg.line_set == m.start_line_set
                || seg.line_set == m.end_line_set
        } else {
            true
        }
    }

    /// Returns `true` when `seg` is both player-walkable AND belongs to an active sub-stage line set
    /// (including `end_line_set` portals, while strictly rejecting walls/holes/bungee/disabled lines).
    pub fn is_line_traversable(seg: &LineSegment, meta: Option<&SubStageMapMeta>) -> bool {
        if !seg.is_player_walkable() {
            return false;
        }
        let in_end_set =
            meta.is_some_and(|m| m.end_line_set >= 0 && seg.line_set == m.end_line_set);
        in_end_set || Self::is_line_allowed(seg, meta)
    }

    /// Returns `true` iff a distinct traversable lower floor lies directly underneath `(pos[0], pos[2])`
    /// within drop-through tolerance (prevents dropping through solid ground floors into the void).
    pub fn has_walkable_floor_below(
        &self,
        pos: [f32; 3],
        cur_line: u16,
        meta: Option<&SubStageMapMeta>,
    ) -> bool {
        self.segments.iter().any(|seg| {
            if seg.line_num == cur_line || !Self::is_line_traversable(seg, meta) {
                return false;
            }
            let (proj, dist_xz_sq) = seg.project_xz(pos[0], pos[2]);
            dist_xz_sq <= 65.0 * 65.0 && proj[1] < pos[1] - 20.0
        })
    }

    /// Returns `true` iff any active solid wall (`LINE_TYPE_WALL`) in this world blocks the
    /// straight line of sight between `a` and `b` in the XZ plane at overlapping elevation
    /// (zero heap allocations on the combat hot path).
    pub fn has_wall_between(&self, a: [f32; 3], b: [f32; 3]) -> bool {
        for w in &self.walls {
            if w.enabled
                && w.line_type == LINE_TYPE_WALL
                && segment_crosses_wall(std::slice::from_ref(w), a, b)
            {
                return true;
            }
        }
        false
    }

    /// Finds the closest walkable line segment to `(x, y, z)`, preferring `meta`'s active line sets.
    pub fn nearest_walkable_line(
        &self,
        pos: [f32; 3],
        meta: Option<&SubStageMapMeta>,
    ) -> Option<u16> {
        let mut best: Option<(u16, f32)> = None;
        for seg in &self.segments {
            if !Self::is_line_allowed(seg, meta) {
                continue;
            }
            let (proj, dist_xz_sq) = seg.project_xz(pos[0], pos[2]);
            let dy = (proj[1] - pos[1]).abs();
            let score = dist_xz_sq + dy * dy * 4.0;
            if best.is_none_or(|(_, b)| score < b) {
                best = Some((seg.line_num, score));
            }
        }
        if best.is_some() {
            return best.map(|(l, _)| l);
        }
        for seg in &self.segments {
            if !seg.is_player_walkable() {
                continue;
            }
            let (proj, dist_xz_sq) = seg.project_xz(pos[0], pos[2]);
            let dy = (proj[1] - pos[1]).abs();
            let score = dist_xz_sq + dy * dy * 4.0;
            if best.is_none_or(|(_, b)| score < b) {
                best = Some((seg.line_num, score));
            }
        }
        best.map(|(l, _)| l)
    }

    /// Computes an A* path respecting character-specific `max_jump_height` & `LT_WALL` blockers.
    pub fn astar_path(
        &self,
        from_line: u16,
        from_pos: [f32; 3],
        goal_line: u16,
        goal_pos: [f32; 3],
        meta: Option<&SubStageMapMeta>,
    ) -> Vec<NavStep> {
        self.astar_path_with_reach(
            from_line,
            from_pos,
            goal_line,
            goal_pos,
            meta,
            f32::INFINITY,
        )
    }

    pub fn astar_path_with_reach(
        &self,
        from_line: u16,
        from_pos: [f32; 3],
        goal_line: u16,
        goal_pos: [f32; 3],
        meta: Option<&SubStageMapMeta>,
        phys_jump_reach: f32,
    ) -> Vec<NavStep> {
        if from_line == goal_line {
            return vec![NavStep {
                line_num: goal_line,
                action: NavEdgeAction::WalkOrDash,
                waypoint: goal_pos,
                landing_pos: goal_pos,
            }];
        }
        let Some(goal_seg) = self.get_line(goal_line) else {
            return Vec::new();
        };
        let goal_mid = goal_seg.midpoint();

        #[derive(Copy, Clone, PartialEq)]
        struct Node {
            f: f32,
            g: f32,
            line: u16,
        }
        impl Eq for Node {}
        impl Ord for Node {
            fn cmp(&self, other: &Self) -> Ordering {
                other
                    .f
                    .partial_cmp(&self.f)
                    .unwrap_or(Ordering::Equal)
                    .then_with(|| self.line.cmp(&other.line))
            }
        }
        impl PartialOrd for Node {
            fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
                Some(self.cmp(other))
            }
        }

        let mut open = BinaryHeap::with_capacity(24);
        let mut g_score: HashMap<u16, f32> = HashMap::with_capacity(24);
        let mut came_from: HashMap<u16, (u16, NavEdgeAction, [f32; 3], [f32; 3])> =
            HashMap::with_capacity(24);

        g_score.insert(from_line, 0.0);
        open.push(Node {
            f: dist_3d(from_pos, goal_mid),
            g: 0.0,
            line: from_line,
        });

        let mut found = false;
        while let Some(cur) = open.pop() {
            if cur.line == goal_line {
                found = true;
                break;
            }
            let cur_g = g_score.get(&cur.line).copied().unwrap_or(f32::INFINITY);
            if cur.g > cur_g + 1e-3 {
                continue;
            }
            let Some(neighbors) = self.edges.get(&cur.line) else {
                continue;
            };
            for edge in neighbors {
                if edge.required_dy > phys_jump_reach {
                    continue;
                }
                let Some(next_seg) = self.get_line(edge.to_line) else {
                    continue;
                };
                let in_end_set = meta
                    .is_some_and(|m| m.end_line_set >= 0 && next_seg.line_set == m.end_line_set);
                if !in_end_set
                    && !Self::is_line_allowed(next_seg, meta)
                    && edge.to_line != goal_line
                {
                    continue;
                }
                let travel = if cur.line == from_line {
                    dist_3d(from_pos, edge.entry_pos)
                } else {
                    0.0
                };
                let tentative_g = cur_g + edge.cost + travel;
                if tentative_g < g_score.get(&edge.to_line).copied().unwrap_or(f32::INFINITY) {
                    g_score.insert(edge.to_line, tentative_g);
                    came_from.insert(
                        edge.to_line,
                        (cur.line, edge.action, edge.entry_pos, edge.landing_pos),
                    );
                    let h = dist_3d(next_seg.midpoint(), goal_mid);
                    open.push(Node {
                        f: tentative_g + h,
                        g: tentative_g,
                        line: edge.to_line,
                    });
                }
            }
        }

        if !found {
            return Vec::new();
        }

        let mut rev = Vec::new();
        let mut cursor = goal_line;
        while let Some(&(prev, action, entry, landing)) = came_from.get(&cursor) {
            rev.push((cursor, action, entry, landing));
            if prev == from_line {
                break;
            }
            cursor = prev;
        }
        rev.reverse();
        let mut out: Vec<NavStep> = rev
            .into_iter()
            .map(|(line_num, action, entry, landing)| NavStep {
                line_num,
                action,
                waypoint: entry,
                landing_pos: landing,
            })
            .collect();
        out.push(NavStep {
            line_num: goal_line,
            action: NavEdgeAction::WalkOrDash,
            waypoint: goal_pos,
            landing_pos: goal_pos,
        });
        out
    }

    /// Resolves the sub-stage exit portal / go-next line and coordinates for `meta`.
    pub fn exit_goal_for_substage(&self, meta: &SubStageMapMeta) -> Option<(u16, [f32; 3])> {
        let candidates: Vec<&LineSegment> = if meta.end_line_set >= 0 {
            self.segments
                .iter()
                .filter(|s| s.is_player_walkable() && s.line_set == meta.end_line_set)
                .collect()
        } else {
            self.segments
                .iter()
                .filter(|s| Self::is_line_allowed(s, Some(meta)))
                .collect()
        };
        let picked = match meta.go_type {
            GO_TYPE_LEFT => candidates
                .into_iter()
                .min_by(|a, b| a.min_x().partial_cmp(&b.min_x()).unwrap_or(Ordering::Equal)),
            _ => candidates
                .into_iter()
                .max_by(|a, b| a.max_x().partial_cmp(&b.max_x()).unwrap_or(Ordering::Equal)),
        }?;
        Some((picked.line_num, picked.midpoint()))
    }
}

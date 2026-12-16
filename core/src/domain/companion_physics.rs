// [LAYER: DOMAIN]
//! Character physics priors and 2.5D LineMap kinematics for AI dungeon companions (0% I/O).

use super::companion_nav::{
    NavStep, SubStageMapMeta, WorldLineMapGraph, WorldSpawnPoint, LINE_TYPE_JUMP_UP_ABS,
    LINE_TYPE_JUMP_UP_REL, LINE_TYPE_POTAL,
};

#[path = "companion_physics_step.rs"]
mod physics_step;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CharacterPhysicsPriors {
    pub unit_type: u8,
    pub walk_speed: f32,
    pub run_speed: f32,
    pub jump_speed: f32,
    pub dash_jump_speed: f32,
    pub g_accel: f32,
    pub max_g_speed: f32,
    pub dest_gap: f32,
    pub move_gap: f32,
    pub target_near_range: f32,
    pub up_jump_rate: u32,
    pub down_jump_rate: u32,
    pub combo_range: f32,
    pub dash_trigger_range: f32,
    pub skill_mp_min: f32,
}

impl Default for CharacterPhysicsPriors {
    fn default() -> Self {
        Self {
            unit_type: 1,
            walk_speed: 500.0,
            run_speed: 740.0,
            jump_speed: 1500.0,
            dash_jump_speed: 2300.0,
            g_accel: 4000.0,
            max_g_speed: 2000.0,
            dest_gap: 400.0,
            move_gap: 300.0,
            target_near_range: 800.0,
            up_jump_rate: 40,
            down_jump_rate: 100,
            combo_range: 500.0,
            dash_trigger_range: 350.0,
            skill_mp_min: 100.0,
        }
    }
}

impl CharacterPhysicsPriors {
    /// Maximum physically achievable jump height (ballistic apex `v_y^2 / (2g)` + 30 cm landing reach).
    pub fn max_jump_reach(&self) -> f32 {
        let apex = (self.jump_speed * self.jump_speed) / (2.0 * self.g_accel.max(100.0));
        apex + 30.0
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CompanionKinematics {
    pub pos: [f32; 3],
    pub vel_x: f32,
    pub vel_y: f32,
    pub vel_z: f32,
    pub line_index: u16,
    pub on_ground: bool,
    pub is_right: bool,
    pub dropping_from_y: Option<(u16, f32)>,
}

impl CompanionKinematics {
    pub fn at_spawn(spawn: &WorldSpawnPoint) -> Self {
        Self {
            pos: spawn.pos,
            vel_x: 0.0,
            vel_y: 0.0,
            vel_z: 0.0,
            line_index: spawn.line_index.max(0) as u16,
            on_ground: true,
            is_right: spawn.is_right,
            dropping_from_y: None,
        }
    }

    pub fn trigger_jump(&mut self, phys: &CharacterPhysicsPriors, is_dash: bool, dir_xz: [f32; 2]) {
        if !self.on_ground {
            return;
        }
        self.on_ground = false;
        self.dropping_from_y = None;
        self.vel_y = phys.jump_speed;
        let speed = if is_dash {
            phys.run_speed * 0.82
        } else {
            phys.walk_speed * 0.78
        };
        let norm = dir_xz[0].hypot(dir_xz[1]);
        if norm > 1e-2 {
            let ux = dir_xz[0] / norm;
            let uz = dir_xz[1] / norm;
            if ux.abs() > 0.05 {
                self.is_right = ux >= 0.0;
            }
            let t_flight = (1.5 * phys.jump_speed / phys.g_accel.max(100.0)).max(0.25);
            // Callers may pass either a normalized unit direction (`norm <= 1.05`) or a raw
            // target-offset vector (`norm > 1.05` in world units). Never collapse unit vectors
            // to `1.0 / t_flight`!
            let target_speed = if norm <= 1.05 {
                speed * 0.85
            } else {
                (norm / t_flight).clamp(speed * 0.35, speed)
            };
            self.vel_x = ux * target_speed;
            self.vel_z = uz * target_speed;
        }
    }

    pub fn trigger_drop(&mut self, graph: &WorldLineMapGraph) {
        self.trigger_drop_with_meta(graph, None);
    }

    pub fn trigger_drop_with_meta(
        &mut self,
        graph: &WorldLineMapGraph,
        meta: Option<&SubStageMapMeta>,
    ) {
        if !self.on_ground {
            return;
        }
        if let Some(seg) = graph.get_line(self.line_index) {
            if !seg.can_down {
                return;
            }
        }
        // Authentic `CKTDGLineMap` rule: never drop through a floor when no lower walkable
        // floor exists directly underneath `(pos.x, pos.z)` (prevents clipping through solid
        // worldmap ground floors whose Lua `CAN_DOWN` defaults to `TRUE`).
        if !graph.has_walkable_floor_below(self.pos, self.line_index, meta) {
            return;
        }
        self.dropping_from_y = Some((self.line_index, self.pos[1]));
        self.on_ground = false;
        self.pos[1] -= 32.0;
        self.vel_y = -220.0;
    }

    /// Triggers portal teleport or jump-pad boost when standing on a `LT_POTAL` or `LT_JUMP_UP` segment.
    pub fn trigger_portal_or_pad(&mut self, graph: &WorldLineMapGraph, step: NavStep) -> bool {
        if !self.on_ground {
            return false;
        }
        let Some(cur) = graph.get_line(self.line_index) else {
            return false;
        };
        if cur.line_type == LINE_TYPE_POTAL && cur.teleport_line == i32::from(step.line_num) {
            if let Some(dst) = graph.get_line(step.line_num) {
                self.pos = dst.midpoint();
                self.line_index = dst.line_num;
                self.vel_x = 0.0;
                self.vel_y = 0.0;
                self.vel_z = 0.0;
                self.on_ground = true;
                self.dropping_from_y = None;
                return true;
            }
        }
        if matches!(cur.line_type, LINE_TYPE_JUMP_UP_REL | LINE_TYPE_JUMP_UP_ABS)
            && cur.jump_speed_y > 100.0
        {
            self.on_ground = false;
            self.dropping_from_y = None;
            self.vel_y = cur.jump_speed_y;
            let aim = graph
                .get_line(step.line_num)
                .map(|dst| {
                    let mid = dst.midpoint();
                    [
                        0.5 * (step.landing_pos[0] + mid[0]),
                        step.landing_pos[1],
                        0.5 * (step.landing_pos[2] + mid[2]),
                    ]
                })
                .unwrap_or(step.landing_pos);
            let dx = aim[0] - self.pos[0];
            let dy = aim[1] - self.pos[1];
            let dz = aim[2] - self.pos[2];
            let g = 4_000.0f32;
            let disc = (cur.jump_speed_y * cur.jump_speed_y - 2.0 * g * dy).max(0.0);
            let t_flight = if dy > 0.0 {
                ((cur.jump_speed_y + disc.sqrt()) / g).max(0.45)
            } else {
                (2.0 * cur.jump_speed_y / g).max(0.45)
            };
            let needed_vx = (dx / t_flight).clamp(-1_400.0, 1_400.0);
            self.vel_x = if cur.jump_speed_x.abs() > 1.0 && dx.abs() < 40.0 {
                cur.jump_speed_x
            } else {
                needed_vx
            };
            self.vel_z = (dz / t_flight).clamp(-1_400.0, 1_400.0);
            return true;
        }
        false
    }

    /// Advances 2.5D kinematics by `dt_sec` while respecting walkable `LineSegment`s, inclines,
    /// connected `BEFORE_LINE`/`NEXT_LINE` rails, walls, platform ledges, and swept airborne landings.
    pub fn step(
        &mut self,
        graph: &WorldLineMapGraph,
        meta: Option<&SubStageMapMeta>,
        phys: &CharacterPhysicsPriors,
        move_dir_xz: [f32; 2],
        move_speed: f32,
        dt_sec: f32,
    ) {
        physics_step::step_kinematics(self, graph, meta, phys, move_dir_xz, move_speed, dt_sec);
    }

    /// Computes relative `(pos_x_rel, pos_z_rel)` against `last_touch_line_index`'s `start_pos`
    /// matching `x2.exe 0x3298a390` (`pos.x - line.start.x`, `pos.z - line.start.z`).
    pub fn relative_xz(&self, graph: &WorldLineMapGraph) -> (f32, f32) {
        if let Some(seg) = graph.get_line(self.line_index) {
            (self.pos[0] - seg.start[0], self.pos[2] - seg.start[2])
        } else {
            (0.0, 0.0)
        }
    }
}

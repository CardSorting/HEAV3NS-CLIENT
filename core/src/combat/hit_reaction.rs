//! Authoritative 2.5D Fighting-Game Hit-Reaction, Ballistic Launch, Air-Juggle & Knockdown Physics.
//!
//! Zero DOM / I/O dependencies. Compiles identically to native Rust and `wasm32-unknown-unknown`.
//! Implements authentic KOG Elsword PvP reaction rules (`FORCE_DOWN_GAGE_MAX = 100`):
//!   - Grounded flinch (`DamageSmallFront` / `DamageBigFront`) with high-friction micro-recoil (zero sliding!)
//!   - Ballistic upward launch (`DamageAirUp` -> `DamageAirFall`) along the 2.5D LineMap rail
//!   - Mid-air juggle pop (`DamageAirSmall` -> `DamageAirFall`) with escalating gravity per juggle count
//!   - Hard knockdown (`DamageAirDown` -> single ground bounce `DamageAirDownLanding` -> `DamageDownFront`
//!     -> wake-up `DamageStandUpFront` with invincibility frames and KD gauge reset)

use serde::{Deserialize, Serialize};

use crate::domain::companion_nav::WorldLineMapGraph;
use crate::domain::companion_physics::CompanionKinematics;
use crate::domain::rail_physics::{step_airborne_rail, step_grounded_rail};

use super::CombatState;

pub const FORCE_DOWN_GAGE_MAX: f32 = 100.0;
/// Authentic KOG `INIT_PHYSIC.G_ACCEL = 4000` (cm/s^2).
const BASE_LAUNCH_GRAVITY: f32 = 4000.0;
const JUGGLE_GRAVITY_STEP: f32 = 340.0;
const KNOCKDOWN_GRAVITY: f32 = 4100.0;
const MAX_FALL_SPEED: f32 = 2050.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HitReactionKind {
    Flinch,
    Heavy,
    Launch,
    AirJuggle,
    FlyKnockdown,
    Knockdown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HitReactionPhase {
    None,
    GroundFlinch,
    AirLaunch,
    AirJuggle,
    AirKnockdown,
    DownLanding,
    DownGround,
    StandUp,
}

impl HitReactionPhase {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::GroundFlinch => "ground_flinch",
            Self::AirLaunch => "air_launch",
            Self::AirJuggle => "air_juggle",
            Self::AirKnockdown => "air_knockdown",
            Self::DownLanding => "down_landing",
            Self::DownGround => "down_ground",
            Self::StandUp => "stand_up",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HitReactionInput {
    pub kind: HitReactionKind,
    /// Knockback direction along 2.5D rail (`+1.0` right, `-1.0` left).
    pub dir_x: f32,
    /// Horizontal impulse magnitude (cm/s).
    #[serde(default)]
    pub vx: f32,
    /// Vertical upward launch velocity (cm/s).
    #[serde(default)]
    pub vy: f32,
    /// Grounded hitstun duration (seconds).
    #[serde(default = "default_stun_secs")]
    pub stun_secs: f32,
    /// Knockdown gauge contribution (`0..=100`; reaching `100` forces Knockdown).
    #[serde(default = "default_kd_add")]
    pub kd_add: f32,
}

fn default_stun_secs() -> f32 {
    0.34
}

fn default_kd_add() -> f32 {
    15.0
}

#[derive(Debug, Clone)]
pub struct HitReactionState {
    pub phase: HitReactionPhase,
    pub timer: f32,
    pub elapsed: f32,
    pub clip_name: &'static str,
    pub hit_seq: u32,
    pub kd_gauge: f32,
    pub juggle_count: u8,
    pub invulnerable_secs: f32,
    pub bounced: bool,
    pub rail_vel_x: f32,
    /// True on the exact frame a launched/knocked-down fighter slams into the LineMap floor.
    pub ground_slammed: bool,
}

impl Default for HitReactionState {
    fn default() -> Self {
        Self::new()
    }
}

impl HitReactionState {
    pub fn new() -> Self {
        Self {
            phase: HitReactionPhase::None,
            timer: 0.0,
            elapsed: 0.0,
            clip_name: "Wait",
            hit_seq: 0,
            kd_gauge: 0.0,
            juggle_count: 0,
            invulnerable_secs: 0.0,
            bounced: false,
            rail_vel_x: 0.0,
            ground_slammed: false,
        }
    }

    pub fn reset(&mut self) {
        *self = Self::new();
    }

    pub fn is_active(&self) -> bool {
        self.phase != HitReactionPhase::None
    }

    /// Applies an authoritative hit reaction to the player. Returns `true` if accepted,
    /// or `false` if blocked by wake-up / knockdown invulnerability frames.
    pub fn apply(
        &mut self,
        input: &HitReactionInput,
        kin: &mut CompanionKinematics,
        combat: &mut CombatState,
        tx: f32,
        tz: f32,
    ) -> bool {
        if self.invulnerable_secs > 0.0
            || matches!(
                self.phase,
                HitReactionPhase::AirKnockdown
                    | HitReactionPhase::DownLanding
                    | HitReactionPhase::DownGround
                    | HitReactionPhase::StandUp
            )
        {
            return false;
        }

        // Immediately interrupt any active player combo/skill & clear buffered dash-slide momentum
        combat.active = None;
        combat.elapsed = 0.0;
        combat.buffered_z = false;
        combat.buffered_x = false;
        combat.combo_vel_x = 0.0;

        let dir = if input.dir_x >= 0.0 { 1.0 } else { -1.0 };
        // Face incoming attack so `Damage*Front` clips orient toward the blow
        kin.is_right = dir < 0.0;

        self.kd_gauge = (self.kd_gauge + input.kd_add.max(0.0)).min(FORCE_DOWN_GAGE_MAX);
        self.hit_seq = self.hit_seq.wrapping_add(1);
        self.elapsed = 0.0;

        let force_kd = self.kd_gauge >= FORCE_DOWN_GAGE_MAX
            || self.juggle_count >= 8
            || matches!(
                input.kind,
                HitReactionKind::Knockdown | HitReactionKind::FlyKnockdown
            );

        if force_kd {
            let is_fly = input.kind == HitReactionKind::FlyKnockdown;
            // Authentic KOG `RT_FLY` (sweeping blow-away, e.g. ComboZ4a) vs `RT_DOWN` (low ground knockdown, e.g. ComboZ4/MegaSlash)
            let launch_vx = if is_fly {
                dir * (input.vx.abs() * 0.30).clamp(260.0, 580.0)
            } else {
                dir * (input.vx.abs() * 0.22).clamp(150.0, 320.0)
            };
            let launch_vy = if is_fly {
                (input.vy.abs() * 0.78).clamp(760.0, 1120.0)
            } else if input.vy.abs() > 100.0 {
                (input.vy.abs() * 0.65).clamp(560.0, 780.0)
            } else {
                // Authentic KOG `RT_DOWN` (`BACK_SPEED_Y = 0`): crisp low knockdown arc (~45-65cm), NOT a sky rocket!
                620.0
            };
            self.phase = HitReactionPhase::AirKnockdown;
            self.clip_name = "DamageAirDown";
            self.timer = 2.0;
            self.bounced = false;
            self.rail_vel_x = launch_vx;
            kin.vel_x = tx * launch_vx;
            kin.vel_z = tz * launch_vx;
            kin.vel_y = launch_vy;
            kin.on_ground = false;
            return true;
        }

        if !kin.on_ground || input.kind == HitReactionKind::AirJuggle {
            // Mid-air juggle pop! Readable eye-level juggle arc under KOG G_ACCEL=4000.
            self.juggle_count = self.juggle_count.saturating_add(1);
            let base_pop = if input.vy.abs() > 100.0 {
                (input.vy.abs() * 0.62).clamp(680.0, 960.0)
            } else {
                840.0
            };
            let pop_vy = (base_pop - (self.juggle_count as f32) * 55.0).clamp(460.0, 940.0);
            let push_vx = dir * (input.vx.abs() * 0.16).clamp(40.0, 145.0);
            self.phase = HitReactionPhase::AirJuggle;
            self.clip_name = "DamageAirSmall";
            self.timer = 0.24;
            self.rail_vel_x = push_vx;
            kin.vel_x = tx * push_vx;
            kin.vel_z = tz * push_vx;
            kin.vel_y = pop_vy;
            kin.on_ground = false;
            return true;
        }

        if input.kind == HitReactionKind::Launch {
            // Authentic KOG `RT_UP` launcher (damped defender launch -> 1150..1480 cm/s under G=4000 = 170..275cm eye-level PvP juggle!)
            self.juggle_count = 1;
            let launch_vy = (input.vy.abs() * 0.72).clamp(1150.0, 1480.0);
            let launch_vx = dir * (input.vx.abs() * 0.18).clamp(65.0, 210.0);
            self.phase = HitReactionPhase::AirLaunch;
            self.clip_name = "DamageAirUp";
            self.timer = 1.9;
            self.rail_vel_x = launch_vx;
            kin.vel_x = tx * launch_vx;
            kin.vel_z = tz * launch_vx;
            kin.vel_y = launch_vy;
            kin.on_ground = false;
            return true;
        }

        // Grounded flinch or heavy stagger: true 0 recoil when Lua `BACK_SPEED_X = 0` (`ComboZ1`/`ComboX1`),
        // and tight micro-step (`<= 72 cm/s`) so grounded `ZZZ` combos never push targets out of melee range!
        let recoil_vx = if input.vx.abs() < 1.0 {
            0.0
        } else {
            dir * (input.vx.abs() * 0.08).clamp(18.0, 72.0)
        };
        self.phase = HitReactionPhase::GroundFlinch;
        self.clip_name = if input.kind == HitReactionKind::Heavy {
            "DamageBigFront"
        } else {
            "DamageSmallFront"
        };
        self.timer = input.stun_secs.clamp(0.24, 0.54);
        self.rail_vel_x = recoil_vx;
        kin.vel_x = tx * recoil_vx;
        kin.vel_z = tz * recoil_vx;
        kin.vel_y = 0.0;
        true
    }

    /// Advances hit-reaction physics along the authoritative 2.5D LineMap rail topology.
    /// Returns `true` if hit-reaction owns player motion this frame (locking out normal inputs).
    pub fn step(
        &mut self,
        dt: f32,
        kin: &mut CompanionKinematics,
        graph: &WorldLineMapGraph,
        tx: f32,
        tz: f32,
    ) -> bool {
        self.ground_slammed = false;
        if self.invulnerable_secs > 0.0 {
            self.invulnerable_secs = (self.invulnerable_secs - dt).max(0.0);
        }

        if self.phase == HitReactionPhase::None {
            if self.kd_gauge > 0.0 {
                self.kd_gauge = (self.kd_gauge - 24.0 * dt).max(0.0);
            }
            self.juggle_count = 0;
            return false;
        }

        self.elapsed += dt;
        self.timer = (self.timer - dt).max(0.0);

        match self.phase {
            HitReactionPhase::None => return false,
            HitReactionPhase::GroundFlinch => {
                // Crisp ground friction stops micro-recoil in < 0.06s (zero sliding, keeps ZZZ combos tight!)
                self.rail_vel_x *= (-28.0 * dt).exp();
                if self.rail_vel_x.abs() < 4.0 {
                    self.rail_vel_x = 0.0;
                }
                kin.vel_x = tx * self.rail_vel_x;
                kin.vel_z = tz * self.rail_vel_x;
                kin.vel_y = 0.0;
                if self.rail_vel_x.abs() > 1e-3 {
                    let gres = step_grounded_rail(graph, kin.line_index, kin.pos, self.rail_vel_x * dt);
                    kin.line_index = gres.line_index;
                    kin.pos = gres.pos;
                    if gres.hit_wall {
                        self.rail_vel_x = 0.0;
                        kin.vel_x = 0.0;
                        kin.vel_z = 0.0;
                    } else if gres.stepped_off_ledge {
                        kin.on_ground = false;
                        kin.vel_y = -40.0;
                        self.phase = HitReactionPhase::AirLaunch;
                        self.clip_name = "DamageAirFall";
                        self.timer = 1.6;
                    }
                }
                if self.timer <= 0.0 && self.phase == HitReactionPhase::GroundFlinch {
                    self.phase = HitReactionPhase::None;
                    self.rail_vel_x = 0.0;
                    kin.vel_x = 0.0;
                    kin.vel_z = 0.0;
                }
            }
            HitReactionPhase::AirLaunch | HitReactionPhase::AirJuggle => {
                let g = BASE_LAUNCH_GRAVITY + (self.juggle_count as f32) * JUGGLE_GRAVITY_STEP;
                kin.vel_y = (kin.vel_y - g * dt).max(-MAX_FALL_SPEED);
                self.rail_vel_x *= (-1.8 * dt).exp();
                kin.vel_x = tx * self.rail_vel_x;
                kin.vel_z = tz * self.rail_vel_x;

                let prev_pos = kin.pos;
                let ares = step_airborne_rail(
                    graph,
                    kin.line_index,
                    prev_pos,
                    prev_pos[0] + kin.vel_x * dt,
                    prev_pos[1] + kin.vel_y * dt,
                    prev_pos[2] + kin.vel_z * dt,
                    kin.vel_y,
                );
                kin.pos = ares.pos;
                kin.line_index = ares.line_index;
                if ares.hit_wall {
                    self.rail_vel_x = 0.0;
                    kin.vel_x = 0.0;
                    kin.vel_z = 0.0;
                }

                if self.phase == HitReactionPhase::AirJuggle && self.timer <= 0.0 {
                    self.phase = HitReactionPhase::AirLaunch;
                }
                if self.phase == HitReactionPhase::AirLaunch {
                    let target_clip = if kin.vel_y > 60.0 {
                        "DamageAirUp"
                    } else {
                        "DamageAirFall"
                    };
                    if self.clip_name != target_clip {
                        self.clip_name = target_clip;
                        self.elapsed = 0.0;
                        self.hit_seq = self.hit_seq.wrapping_add(1);
                    }
                }

                if ares.landed {
                    kin.vel_x = 0.0;
                    kin.vel_z = 0.0;
                    kin.vel_y = 0.0;
                    kin.on_ground = true;
                    self.rail_vel_x = 0.0;
                    self.phase = HitReactionPhase::DownLanding;
                    self.clip_name = "DamageAirDownLanding";
                    // Authentic KOG `ESSI_DAMAGE_AIR_DOWN_LANDING` (`Down.ogg` @ 0.029s & 0.46s, INVINCIBLE={0,100})
                    self.timer = 0.42;
                    self.elapsed = 0.0;
                    self.ground_slammed = true;
                    self.hit_seq = self.hit_seq.wrapping_add(1);
                }
            }
            HitReactionPhase::AirKnockdown => {
                kin.vel_y = (kin.vel_y - KNOCKDOWN_GRAVITY * dt).max(-MAX_FALL_SPEED);
                self.rail_vel_x *= (-1.4 * dt).exp();
                kin.vel_x = tx * self.rail_vel_x;
                kin.vel_z = tz * self.rail_vel_x;

                let prev_pos = kin.pos;
                let ares = step_airborne_rail(
                    graph,
                    kin.line_index,
                    prev_pos,
                    prev_pos[0] + kin.vel_x * dt,
                    prev_pos[1] + kin.vel_y * dt,
                    prev_pos[2] + kin.vel_z * dt,
                    kin.vel_y,
                );
                kin.pos = ares.pos;
                kin.line_index = ares.line_index;
                if ares.hit_wall {
                    self.rail_vel_x = 0.0;
                    kin.vel_x = 0.0;
                    kin.vel_z = 0.0;
                }
                if ares.landed {
                    if !self.bounced {
                        // Authentic KOG single ground micro-bounce on hard knockdown slam!
                        self.bounced = true;
                        self.rail_vel_x *= 0.25;
                        kin.vel_x = tx * self.rail_vel_x;
                        kin.vel_z = tz * self.rail_vel_x;
                        kin.vel_y = 320.0;
                        kin.on_ground = false;
                        self.clip_name = "DamageAirDownLanding";
                        self.elapsed = 0.0;
                        self.ground_slammed = true;
                        self.hit_seq = self.hit_seq.wrapping_add(1);
                    } else {
                        // Dead-stop on second touch-down (zero ground sliding!)
                        kin.vel_x = 0.0;
                        kin.vel_z = 0.0;
                        kin.vel_y = 0.0;
                        kin.on_ground = true;
                        self.rail_vel_x = 0.0;
                        self.phase = HitReactionPhase::DownGround;
                        self.clip_name = "DamageDownFront";
                        self.timer = 0.40;
                        self.elapsed = 0.0;
                        self.ground_slammed = true;
                        self.hit_seq = self.hit_seq.wrapping_add(1);
                    }
                }
            }
            HitReactionPhase::DownLanding => {
                kin.vel_x = 0.0;
                kin.vel_z = 0.0;
                kin.vel_y = 0.0;
                if self.timer <= 0.0 {
                    self.phase = HitReactionPhase::DownGround;
                    self.clip_name = "DamageDownFront";
                    self.timer = 0.34;
                    self.elapsed = 0.0;
                    self.hit_seq = self.hit_seq.wrapping_add(1);
                }
            }
            HitReactionPhase::DownGround => {
                kin.vel_x = 0.0;
                kin.vel_z = 0.0;
                kin.vel_y = 0.0;
                if self.timer <= 0.0 {
                    self.phase = HitReactionPhase::StandUp;
                    self.clip_name = "DamageStandUpFront";
                    self.timer = 0.38;
                    self.elapsed = 0.0;
                    self.invulnerable_secs = 0.72; // Golden wake-up i-frames!
                    self.kd_gauge = 0.0;
                    self.juggle_count = 0;
                    self.hit_seq = self.hit_seq.wrapping_add(1);
                }
            }
            HitReactionPhase::StandUp => {
                kin.vel_x = 0.0;
                kin.vel_z = 0.0;
                kin.vel_y = 0.0;
                if self.timer <= 0.0 {
                    self.phase = HitReactionPhase::None;
                }
            }
        }

        true
    }
}

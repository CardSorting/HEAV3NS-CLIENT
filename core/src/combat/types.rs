//! Core domain types and constants for Elsword Swordman combat, combos, and skills.

use serde::{Deserialize, Serialize};

pub const SKILL_SLOT_COUNT: usize = 8;
pub const COMBO_ACTION_COUNT: usize = 27;
pub const MAX_MP: f32 = 300.0;
pub const PASSIVE_MP_REGEN_PER_SEC: f32 = 12.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CombatAction {
    ComboZ1,
    ComboZ2,
    ComboZ3,
    ComboZ4,
    ComboZ4a,
    ComboZ5,
    ComboZX,
    ComboZXX,
    ComboZXXX,
    ComboX1,
    ComboX2,
    ComboX3,
    ComboX3a,
    ComboX4,
    ComboXZ,
    ComboXZZ,
    ComboXZZZ,
    DashComboZ1,
    DashComboZ2,
    DashComboZ3,
    DashAttackX,
    DashAttackX2,
    DashAttackX3,
    JumpAttackZ,
    JumpAttackZ2,
    JumpAttackX,
    JumpAttackX2,
    // Skill Slot A (1..4 -> A, S, D, C)
    SkillMegaSlash,
    SkillAssaultSlash,
    SkillFlameGeyser,
    SkillUnlimitedBlade,
    // Skill Slot B (5..8 -> Q, W, E, R or Space-swapped A, S, D, C)
    SkillKick,
    SkillFatalFury,
    SkillArmageddonBlade,
    SkillRisingSlash,
    // Left Ctrl Awakening
    SkillAwakening,
}

#[derive(Debug, Clone, Copy)]
pub struct ActionSpec {
    pub clip_name: &'static str,
    pub display_name: &'static str,
    pub duration: f32,
    pub cancel_start: f32,
    pub cancel_end: f32,
    pub next_z: Option<CombatAction>,
    pub next_x: Option<CombatAction>,
    pub hit_windows: &'static [(f32, f32)],
    pub shake_times: &'static [f32],
    pub shake_strength: f32,
    pub mp_gain: f32,
    pub is_skill: bool,
    pub is_special_active: bool,
    pub air_only: bool,
    pub udp_state: u8,
}

#[derive(Debug, Clone, Copy)]
pub struct SkillSlotSpec {
    pub slot: u8, // 1..=8 (1..4 = Slot A, 5..8 = Slot B)
    pub skill_id: u16,
    pub action: CombatAction,
    pub name: &'static str,
    pub mp_cost: f32,
    pub cooldown: f32,
}

pub struct CombatStepOutput {
    pub attack_active: bool,
    pub hit_window_index: u8,
    pub camera_shake: f32,
    pub notice: String,
    pub hit_triggered: bool,
    pub speed_impulse_x: f32,
    pub speed_impulse_y: Option<f32>,
    pub use_root_motion: bool,
}

fn default_anim_speed() -> f32 {
    1.0
}

fn default_true() -> bool {
    true
}

fn default_recovered() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HeroSkillSlotOverride {
    pub slot: u8, // 1..=8
    pub name: String,
    pub mp_cost: f32,
    pub cooldown: f32,
    pub duration: f32,
    #[serde(default)]
    pub clip_name: Option<String>,
    #[serde(default = "default_recovered")]
    pub recovered: bool,
    #[serde(default)]
    pub anim_start: f32,
    #[serde(default = "default_anim_speed")]
    pub anim_speed: f32,
    #[serde(default = "default_true")]
    pub apply_anim_move: bool,
    /// Authentic KOG Lua `SPEED_TIME0..N` entries: `[speed_x_cm_s, speed_y_cm_s, trigger_time_s, mode]`.
    #[serde(default)]
    pub speed_events: Vec<[f32; 4]>,
    /// Authentic KOG Lua `ATTACK_TIME0..N` windows `[[start_s, end_s], ...]`.
    #[serde(default)]
    pub hit_windows: Vec<[f32; 2]>,
    /// Authentic KOG Lua `SPEED_Y` vertical stall impulse on aerial cast (cm/s).
    #[serde(default)]
    pub air_speed_y: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClassComboOverride {
    pub slot: String,
    pub clip_name: String,
    pub name: String,
    pub duration: f32,
    #[serde(default)]
    pub cancel_start: Option<f32>,
    #[serde(default)]
    pub cancel_end: Option<f32>,
    #[serde(default)]
    pub next_z: Option<String>,
    #[serde(default)]
    pub next_x: Option<String>,
    #[serde(default = "default_anim_speed")]
    pub anim_speed: f32,
    #[serde(default = "default_true")]
    pub apply_anim_move: bool,
    /// Authentic KOG Lua `SPEED_TIME0..N` entries: `[speed_x_cm_s, speed_y_cm_s, trigger_time_s, mode]`.
    #[serde(default)]
    pub speed_events: Vec<[f32; 4]>,
    /// Authentic KOG Lua `ATTACK_TIME0..N` windows `[[start_s, end_s], ...]`.
    #[serde(default)]
    pub hit_windows: Vec<[f32; 2]>,
    /// Authentic KOG Lua `SPEED_Y` vertical stall impulse on aerial combo (cm/s).
    #[serde(default)]
    pub air_speed_y: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BaseComboPhysicsOverride {
    pub slot: String,
    #[serde(default = "default_anim_speed")]
    pub anim_speed: f32,
    #[serde(default = "default_true")]
    pub apply_anim_move: bool,
    #[serde(default)]
    pub speed_events: Vec<[f32; 4]>,
    /// Authentic KOG Lua `ATTACK_TIME0..N` windows `[[start_s, end_s], ...]`.
    #[serde(default)]
    pub hit_windows: Vec<[f32; 2]>,
    /// Authentic KOG Lua `SPEED_Y` vertical stall impulse on aerial combo (cm/s).
    #[serde(default)]
    pub air_speed_y: Option<f32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct HeroSkillProfileInput {
    pub slots: Vec<HeroSkillSlotOverride>,
    #[serde(default)]
    pub awake_duration: Option<f32>,
    #[serde(default)]
    pub supports_armageddon_buff: bool,
    #[serde(default)]
    pub combos: Vec<ClassComboOverride>,
    #[serde(default)]
    pub base_combo_physics: Vec<BaseComboPhysicsOverride>,
}

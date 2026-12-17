//! Core domain types and constants for Elsword Swordman combat, combos, and skills.

use serde::{Deserialize, Serialize};

pub const SKILL_SLOT_COUNT: usize = 8;
pub const MAX_MP: f32 = 300.0;
pub const PASSIVE_MP_REGEN_PER_SEC: f32 = 12.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CombatAction {
    ComboZ1,
    ComboZ2,
    ComboZ3,
    ComboZ4,
    ComboZ4a,
    ComboX1,
    ComboX2,
    ComboX3,
    ComboX3a,
    DashComboZ1,
    DashComboZ2,
    DashAttackX,
    JumpAttackZ,
    JumpAttackX,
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
    pub camera_shake: f32,
    pub notice: String,
    pub hit_triggered: bool,
}

fn default_anim_speed() -> f32 {
    1.0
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
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct HeroSkillProfileInput {
    pub slots: Vec<HeroSkillSlotOverride>,
    #[serde(default)]
    pub awake_duration: Option<f32>,
    #[serde(default)]
    pub supports_armageddon_buff: bool,
}

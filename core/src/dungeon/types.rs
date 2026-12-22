//! Pure-Rust Singular-Difficulty Dungeon Domain Types, Hitbox Primitives & Clear Metrics.
//!
//! Zero I/O, zero DOM, deterministic across native Rust (`cargo test`) and `wasm32`.

use serde::{Deserialize, Serialize};

/// Canonical singular difficulty constant (replaces legacy Normal/Hard/Expert/Hell split).
pub const SINGULAR_DIFFICULTY: u8 = 0;

/// Maximum co-op party size in an Elsword dungeon instance.
pub const MAX_DUNGEON_PARTY_SIZE: usize = 4;

/// Knockdown gauge threshold matching KOG `FORCE_DOWN >= 100`.
pub const FORCE_DOWN_THRESHOLD: f32 = 100.0;

/// Authentic KOG `CLEAR_CONDITION` codes from `Enum.lua`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum ClearConditionKind {
    KillAllActiveNpc = 0,
    KillKeycodeNpc = 1,
    KillKeycodeNpcAny = 2,
    KillNpcType = 3,
    KillAllActiveNpcStage = 4,
    PortalLineSet = 5,
    TimeElapsed = 6,
    KillKeycodeNpcCount = 7,
    KillNpcTypeCount = 8,
}

impl ClearConditionKind {
    pub fn from_code(code: u8) -> Self {
        match code {
            0 => Self::KillAllActiveNpc,
            1 => Self::KillKeycodeNpc,
            2 => Self::KillKeycodeNpcAny,
            3 => Self::KillNpcType,
            4 => Self::KillAllActiveNpcStage,
            5 => Self::PortalLineSet,
            6 => Self::TimeElapsed,
            7 => Self::KillKeycodeNpcCount,
            8 => Self::KillNpcTypeCount,
            _ => Self::KillAllActiveNpc,
        }
    }
}

/// Authentic KOG `CLEAR_TYPE` codes from `Enum.lua`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(u8)]
pub enum ClearType {
    SubStage = 0,
    Stage = 1,
    StageForce = 2,
    StageSecret = 3,
    GameClear = 4,
    Failure = 5,
}

impl ClearType {
    pub fn from_code(code: u8) -> Self {
        match code {
            0 => Self::SubStage,
            1 => Self::Stage,
            2 => Self::StageForce,
            3 => Self::StageSecret,
            4 => Self::GameClear,
            5 => Self::Failure,
            _ => Self::Stage,
        }
    }
}

/// Oriented 2.5D bounding volume aligned to a stage rail axis `(axis_x, axis_z)` in KOG cm.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Obb25D {
    pub center: [f32; 3],
    pub axis_xz: [f32; 2],
    pub half_length: f32,
    pub half_height: f32,
    pub half_depth: f32,
}

/// World-space sphere derived from KOG KSM `COLLISION_SPHERE*` or `ATTACK_SPHERE*`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HitboxSphere {
    pub tag: String,
    pub center: [f32; 3],
    pub radius: f32,
}

/// World-space swept capsule derived from KOG weapon `ATTACK_LINE_START*` -> `ATTACK_LINE_END*`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HitboxCapsule {
    pub tag: String,
    pub start: [f32; 3],
    pub end: [f32; 3],
    pub radius: f32,
}

/// Result of testing an attacker hitbox against a defender's hurtbox volume(s).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct HitboxIntersection {
    pub hit: bool,
    pub impact_pos: [f32; 3],
    pub penetration_cm: f32,
}

/// Authentic KOG damage category (`DT_PHYSIC` / `DT_MAGIC`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DamageCategory {
    Physical,
    Magical,
}

/// Input parameters for deterministic KOG PvE damage & reaction resolution.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct MobDamageInput {
    pub attacker_atk: f32,
    pub skill_mult: f32,
    pub awakened: bool,
    pub combo_count: u32,
    pub defender_def: f32,
    pub defender_defence_rate: f32,
    pub defender_super_armor: bool,
    pub defender_invulnerable: bool,
    pub defender_fall_down: bool,
    pub current_kd_gauge: f32,
    pub attack_kd_value: f32,
    pub requested_reaction: u8, // 0=flinch, 1=heavy, 2=launch, 3=knockdown, 4=fly_knockdown
}

/// Resolved damage, reaction, and updated knockdown gauge.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct MobDamageResolution {
    pub applied: bool,
    pub damage: i32,
    pub triggered_knockdown: bool,
    pub applied_hitstun: bool,
    pub new_kd_gauge: f32,
    pub effective_reaction: u8,
}

/// Authoritative Dungeon Stage Readiness lifecycle barrier preventing mobs from
/// targeting or damaging players while stage worlds, mob GLBs, or skill decks load.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DungeonReadinessPhase {
    LoadingAssets,
    SpawningGrace,
    CombatLive,
    Transitioning,
    Cleared,
}

impl DungeonReadinessPhase {
    /// Strict invariant: mobs may ONLY target, chase, or strike the player in `CombatLive`.
    pub const fn allows_mob_targeting(self) -> bool {
        matches!(self, Self::CombatLive)
    }

    /// Strict invariant: player is fully immune to mob damage outside `CombatLive`.
    pub const fn is_player_protected(self) -> bool {
        !matches!(self, Self::CombatLive)
    }
}

/// Elsword Dungeon Clear Rank Grade.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum DungeonRankGrade {
    F,
    E,
    D,
    C,
    B,
    A,
    S,
    SS,
}

impl DungeonRankGrade {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::SS => "SS",
            Self::S => "S",
            Self::A => "A",
            Self::B => "B",
            Self::C => "C",
            Self::D => "D",
            Self::E => "E",
            Self::F => "F",
        }
    }
}

/// Metrics collected during a singular-difficulty dungeon clear for rank & reward settlement.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct DungeonClearMetrics {
    pub clear_time_secs: f32,
    pub max_combo: u32,
    pub skill_kills: u32,
    pub total_kills: u32,
    pub damage_taken: u32,
    pub player_max_hp: u32,
    pub stages_cleared: u32,
}

/// Settled dungeon clear scorecard.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct DungeonRankSummary {
    pub combo_grade: DungeonRankGrade,
    pub technical_grade: DungeonRankGrade,
    pub time_grade: DungeonRankGrade,
    pub damaged_grade: DungeonRankGrade,
    pub overall_grade: DungeonRankGrade,
    pub bonus_exp_pct: u32,
    pub bonus_ed_pct: u32,
}

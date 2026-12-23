//! Deterministic Dungeon Stage/Sub-stage Clear Conditions, Transitions & Rank Settlement.
//!
//! Parity with `JoySwordCloud/elsword-rust/src/ui/dungeons/mod.rs` & `ResultData_new.lua`.

use serde::{Deserialize, Serialize};

use super::types::{
    ClearConditionKind, ClearType, DungeonClearMetrics, DungeonRankGrade, DungeonRankSummary,
};

/// Minimal live mob snapshot evaluated by sub-stage clear conditions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClearEvalMob {
    pub npc_id: i32,
    pub key_code: i8,
    pub active: bool,
    pub alive: bool,
    pub is_combat_npc: bool,
}

/// Single `CLEAR_COND*` rule extracted from KOG `Dungeon_*.lua`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ClearConditionRule {
    pub kind: ClearConditionKind,
    pub target_npc_ids: Vec<i32>,
    pub key_codes: Vec<i8>,
    pub portal_line_index: i32,
    pub clear_time_secs: f32,
    pub next_stages: Vec<NextStageOption>,
}

/// Weighted `NEXT_STAGE*` target under a `CLEAR_COND*` rule.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct NextStageOption {
    pub clear_type: ClearType,
    pub next_stage_idx: i32,
    pub next_sub_stage_idx: i32,
    pub rate: u32,
}

/// Evaluates whether `rule` is satisfied by the current sub-stage mobs, elapsed time, and player line.
pub fn evaluate_clear_condition(
    rule: &ClearConditionRule,
    mobs: &[ClearEvalMob],
    elapsed_secs: f32,
    player_line_index: i32,
) -> bool {
    match rule.kind {
        ClearConditionKind::KillAllActiveNpc | ClearConditionKind::KillAllActiveNpcStage => {
            !mobs.iter().any(|m| m.alive && m.active && m.is_combat_npc)
        }
        ClearConditionKind::KillNpcType | ClearConditionKind::KillNpcTypeCount => {
            if rule.target_npc_ids.is_empty() {
                return !mobs.iter().any(|m| m.alive && m.active && m.is_combat_npc);
            }
            // Must have at least one matching spawned target AND all of them must be dead.
            // Prevents unspawned optional/secret targets (e.g. Luto Gate 593) from auto-clearing Frame 1.
            let matching: Vec<_> = mobs
                .iter()
                .filter(|m| rule.target_npc_ids.contains(&m.npc_id))
                .collect();
            !matching.is_empty() && matching.iter().all(|m| !m.alive)
        }
        ClearConditionKind::KillKeycodeNpc | ClearConditionKind::KillKeycodeNpcCount => {
            let matching: Vec<_> = if rule.key_codes.is_empty() {
                mobs.iter().filter(|m| m.key_code > 0).collect()
            } else {
                mobs.iter()
                    .filter(|m| rule.key_codes.contains(&m.key_code))
                    .collect()
            };
            !matching.is_empty() && matching.iter().all(|m| !m.alive)
        }
        ClearConditionKind::KillKeycodeNpcAny => {
            if rule.key_codes.is_empty() {
                return mobs.iter().any(|m| !m.alive && m.key_code > 0);
            }
            rule.key_codes.iter().any(|&kc| {
                let matching: Vec<_> = mobs.iter().filter(|m| m.key_code == kc).collect();
                !matching.is_empty() && matching.iter().all(|m| !m.alive)
            })
        }
        ClearConditionKind::PortalLineSet => {
            rule.portal_line_index >= 0 && player_line_index == rule.portal_line_index
        }
        ClearConditionKind::TimeElapsed => elapsed_secs >= rule.clear_time_secs.max(0.0),
    }
}

/// Deterministic weighted selection of `NEXT_STAGE*` (matching JoySwordCloud `resolve_next_stage_seeded`).
pub fn select_next_stage(
    options: &[NextStageOption],
    current_stage_idx: i32,
    seed: u64,
) -> Option<NextStageOption> {
    let valid: Vec<&NextStageOption> = options
        .iter()
        .filter(|o| {
            o.next_stage_idx >= 0
                || o.clear_type == ClearType::GameClear
                || o.clear_type == ClearType::Failure
        })
        .collect();
    if valid.is_empty() {
        return None;
    }
    let mut chosen = if valid.len() == 1 || seed == 0 {
        *valid[0]
    } else {
        let total: u64 = valid.iter().map(|o| u64::from(o.rate.max(1))).sum();
        let mut roll = (seed % total.max(1)) as i64;
        let mut picked = *valid[0];
        for o in &valid {
            roll -= i64::from(o.rate.max(1));
            if roll < 0 {
                picked = **o;
                break;
            }
        }
        picked
    };
    if chosen.clear_type == ClearType::SubStage {
        chosen.next_stage_idx = current_stage_idx;
    }
    Some(chosen)
}

fn grade_to_points(g: DungeonRankGrade) -> u32 {
    match g {
        DungeonRankGrade::SS => 7,
        DungeonRankGrade::S => 6,
        DungeonRankGrade::A => 5,
        DungeonRankGrade::B => 4,
        DungeonRankGrade::C => 3,
        DungeonRankGrade::D => 2,
        DungeonRankGrade::E => 1,
        DungeonRankGrade::F => 0,
    }
}

fn points_to_grade(pts: u32) -> DungeonRankGrade {
    match pts {
        7.. => DungeonRankGrade::SS,
        6 => DungeonRankGrade::S,
        5 => DungeonRankGrade::A,
        4 => DungeonRankGrade::B,
        3 => DungeonRankGrade::C,
        2 => DungeonRankGrade::D,
        1 => DungeonRankGrade::E,
        0 => DungeonRankGrade::F,
    }
}

/// Computes authentic Elsword Dungeon Clear Grades (Combo, Technical, Time, Damaged -> Overall SS..F).
pub fn compute_dungeon_rank(m: &DungeonClearMetrics) -> DungeonRankSummary {
    let combo_grade = match m.max_combo {
        45.. => DungeonRankGrade::SS,
        28..=44 => DungeonRankGrade::S,
        18..=27 => DungeonRankGrade::A,
        12..=17 => DungeonRankGrade::B,
        7..=11 => DungeonRankGrade::C,
        3..=6 => DungeonRankGrade::D,
        1..=2 => DungeonRankGrade::E,
        0 => DungeonRankGrade::F,
    };

    let tech_ratio = if m.total_kills == 0 {
        0.5
    } else {
        (m.skill_kills as f32) / (m.total_kills as f32)
    };
    let technical_grade = if tech_ratio >= 0.70 {
        DungeonRankGrade::SS
    } else if tech_ratio >= 0.50 {
        DungeonRankGrade::S
    } else if tech_ratio >= 0.35 {
        DungeonRankGrade::A
    } else if tech_ratio >= 0.22 {
        DungeonRankGrade::B
    } else if tech_ratio >= 0.12 {
        DungeonRankGrade::C
    } else {
        DungeonRankGrade::D
    };

    // Target par time scales cleanly with stage count (~38s per stage for SS, ~55s per stage for S)
    let stages = m.stages_cleared.max(1) as f32;
    let secs_per_stage = m.clear_time_secs.max(1.0) / stages;
    let time_grade = if secs_per_stage <= 38.0 {
        DungeonRankGrade::SS
    } else if secs_per_stage <= 55.0 {
        DungeonRankGrade::S
    } else if secs_per_stage <= 80.0 {
        DungeonRankGrade::A
    } else if secs_per_stage <= 110.0 {
        DungeonRankGrade::B
    } else if secs_per_stage <= 150.0 {
        DungeonRankGrade::C
    } else {
        DungeonRankGrade::D
    };

    let dmg_ratio = (m.damage_taken as f32) / (m.player_max_hp.max(1) as f32);
    let damaged_grade = if dmg_ratio <= 0.05 {
        DungeonRankGrade::SS
    } else if dmg_ratio <= 0.20 {
        DungeonRankGrade::S
    } else if dmg_ratio <= 0.45 {
        DungeonRankGrade::A
    } else if dmg_ratio <= 0.75 {
        DungeonRankGrade::B
    } else if dmg_ratio <= 1.15 {
        DungeonRankGrade::C
    } else {
        DungeonRankGrade::D
    };

    let total_pts = grade_to_points(combo_grade)
        + grade_to_points(technical_grade)
        + grade_to_points(time_grade)
        + grade_to_points(damaged_grade);
    let avg_pts = (total_pts + 2) / 4; // round to nearest
    let overall_grade = points_to_grade(avg_pts);

    let (bonus_exp_pct, bonus_ed_pct) = match overall_grade {
        DungeonRankGrade::SS => (35, 30),
        DungeonRankGrade::S => (25, 22),
        DungeonRankGrade::A => (18, 15),
        DungeonRankGrade::B => (12, 10),
        DungeonRankGrade::C => (6, 5),
        _ => (0, 0),
    };

    DungeonRankSummary {
        combo_grade,
        technical_grade,
        time_grade,
        damaged_grade,
        overall_grade,
        bonus_exp_pct,
        bonus_ed_pct,
    }
}

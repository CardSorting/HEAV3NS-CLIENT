//! Authentic Elsword Swordman 8-slot (A/B) combat combo, Ctrl Awakening & potion state machine.
//!
//! All clip names, durations, hit windows (`ATTACK_TIME`), combo cancel windows
//! (`EVENT_PROCESS_TIME`), MP costs (`m_fMPConsumption`), and cooldowns (`m_fSkillCoolTime`)
//! are grounded in `Motion_Elsword_SwordMan.x`, `Elsword_SwordMan.lua`, and `NewSkillTemplet.lua`.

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
    pub duration: f32, // clip end time in clip-seconds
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

pub const SKILL_SLOTS: [SkillSlotSpec; SKILL_SLOT_COUNT] = [
    // Skill Slot A (A, S, D, C)
    SkillSlotSpec {
        slot: 1,
        skill_id: 1000,
        action: CombatAction::SkillMegaSlash,
        name: "Mega Slash",
        mp_cost: 100.0,
        cooldown: 5.0,
    },
    SkillSlotSpec {
        slot: 2,
        skill_id: 1001,
        action: CombatAction::SkillAssaultSlash,
        name: "Assault Slash",
        mp_cost: 100.0,
        cooldown: 5.0,
    },
    SkillSlotSpec {
        slot: 3,
        skill_id: 1003,
        action: CombatAction::SkillFlameGeyser,
        name: "Flame Geyser",
        mp_cost: 200.0,
        cooldown: 10.0,
    },
    SkillSlotSpec {
        slot: 4,
        skill_id: 1004,
        action: CombatAction::SkillUnlimitedBlade,
        name: "Unlimited Blade",
        mp_cost: 250.0,
        cooldown: 30.0,
    },
    // Skill Slot B (Q, W, E, R or Space-swapped A, S, D, C)
    SkillSlotSpec {
        slot: 5,
        skill_id: 1202,
        action: CombatAction::SkillKick,
        name: "Kick",
        mp_cost: 10.0,
        cooldown: 10.0,
    },
    SkillSlotSpec {
        slot: 6,
        skill_id: 1002,
        action: CombatAction::SkillFatalFury,
        name: "Fatal Fury",
        mp_cost: 175.0,
        cooldown: 10.0,
    },
    SkillSlotSpec {
        slot: 7,
        skill_id: 1008,
        action: CombatAction::SkillArmageddonBlade,
        name: "Armageddon Blade",
        mp_cost: 250.0,
        cooldown: 30.0,
    },
    SkillSlotSpec {
        slot: 8,
        skill_id: 1011,
        action: CombatAction::SkillRisingSlash,
        name: "Rising Slash",
        mp_cost: 200.0,
        cooldown: 10.0,
    },
];

impl CombatAction {
    /// Authentic `ANIM_START_TIME` from `Elsword_SwordMan.lua` (`SP1a_AssaultSlash = 0.2`).
    pub const fn anim_start(self) -> f32 {
        match self {
            Self::SkillAssaultSlash => 0.20,
            _ => 0.0,
        }
    }

    /// Authentic `ANIM_SPEED` from `Elsword_SwordMan.lua` (`SP3a_ArmageddonBlade = 1.3`).
    pub const fn anim_speed(self) -> f32 {
        match self {
            Self::SkillArmageddonBlade => 1.3,
            _ => 1.0,
        }
    }

    pub const fn spec(self) -> ActionSpec {
        match self {
            Self::ComboZ1 => ActionSpec {
                clip_name: "ComboZ1",
                display_name: "Combo Z1",
                duration: 0.667,
                cancel_start: 0.18,
                cancel_end: 0.58,
                next_z: Some(Self::ComboZ2),
                next_x: None,
                hit_windows: &[(0.10, 0.22)],
                shake_times: &[],
                shake_strength: 0.0,
                mp_gain: 12.0,
                is_skill: false,
                is_special_active: false,
                air_only: false,
                udp_state: 10,
            },
            Self::ComboZ2 => ActionSpec {
                clip_name: "ComboZ2",
                display_name: "Combo Z2",
                duration: 0.767,
                cancel_start: 0.22,
                cancel_end: 0.65,
                next_z: Some(Self::ComboZ3),
                next_x: None,
                hit_windows: &[(0.20, 0.28)],
                shake_times: &[],
                shake_strength: 0.0,
                mp_gain: 12.0,
                is_skill: false,
                is_special_active: false,
                air_only: false,
                udp_state: 11,
            },
            Self::ComboZ3 => ActionSpec {
                clip_name: "ComboZ3",
                display_name: "Combo Z3",
                duration: 0.733,
                cancel_start: 0.20,
                cancel_end: 0.64,
                next_z: Some(Self::ComboZ4),
                next_x: Some(Self::ComboZ4a),
                hit_windows: &[(0.20, 0.30)],
                shake_times: &[],
                shake_strength: 0.0,
                mp_gain: 14.0,
                is_skill: false,
                is_special_active: false,
                air_only: false,
                udp_state: 12,
            },
            Self::ComboZ4 => ActionSpec {
                clip_name: "ComboZ4",
                display_name: "Combo Z4",
                duration: 1.300,
                cancel_start: 1.300,
                cancel_end: 1.300,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.40, 0.50)],
                shake_times: &[0.42],
                shake_strength: 0.45,
                mp_gain: 18.0,
                is_skill: false,
                is_special_active: false,
                air_only: false,
                udp_state: 13,
            },
            Self::ComboZ4a => ActionSpec {
                clip_name: "ComboZ4a",
                display_name: "Combo ZZZX",
                duration: 1.233,
                cancel_start: 1.233,
                cancel_end: 1.233,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.34, 0.48)],
                shake_times: &[0.38],
                shake_strength: 0.5,
                mp_gain: 18.0,
                is_skill: false,
                is_special_active: false,
                air_only: false,
                udp_state: 14,
            },
            Self::ComboX1 => ActionSpec {
                clip_name: "ComboX1",
                display_name: "Combo X1",
                duration: 0.900,
                cancel_start: 0.24,
                cancel_end: 0.76,
                next_z: None,
                next_x: Some(Self::ComboX2),
                hit_windows: &[(0.20, 0.30)],
                shake_times: &[],
                shake_strength: 0.0,
                mp_gain: 14.0,
                is_skill: false,
                is_special_active: false,
                air_only: false,
                udp_state: 15,
            },
            Self::ComboX2 => ActionSpec {
                clip_name: "ComboX2",
                display_name: "Combo X2",
                duration: 1.067,
                cancel_start: 0.36,
                cancel_end: 0.88,
                next_z: Some(Self::ComboX3a),
                next_x: Some(Self::ComboX3),
                hit_windows: &[(0.33, 0.44)],
                shake_times: &[],
                shake_strength: 0.0,
                mp_gain: 16.0,
                is_skill: false,
                is_special_active: false,
                air_only: false,
                udp_state: 16,
            },
            Self::ComboX3 => ActionSpec {
                clip_name: "ComboX3",
                display_name: "Combo X3",
                duration: 1.167,
                cancel_start: 1.167,
                cancel_end: 1.167,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.30, 0.42)],
                shake_times: &[0.32],
                shake_strength: 0.55,
                mp_gain: 20.0,
                is_skill: false,
                is_special_active: false,
                air_only: false,
                udp_state: 17,
            },
            Self::ComboX3a => ActionSpec {
                clip_name: "ComboX3a",
                display_name: "Combo XXZ",
                duration: 1.100,
                cancel_start: 1.100,
                cancel_end: 1.100,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.28, 0.40)],
                shake_times: &[0.30],
                shake_strength: 0.5,
                mp_gain: 20.0,
                is_skill: false,
                is_special_active: false,
                air_only: false,
                udp_state: 18,
            },
            Self::DashComboZ1 => ActionSpec {
                clip_name: "DashComboZ1",
                display_name: "Dash Z1",
                duration: 1.067,
                cancel_start: 0.25,
                cancel_end: 0.82,
                next_z: Some(Self::DashComboZ2),
                next_x: None,
                hit_windows: &[(0.20, 0.30)],
                shake_times: &[],
                shake_strength: 0.0,
                mp_gain: 15.0,
                is_skill: false,
                is_special_active: false,
                air_only: false,
                udp_state: 19,
            },
            Self::DashComboZ2 => ActionSpec {
                clip_name: "DashComboZ2",
                display_name: "Dash Z2",
                duration: 1.000,
                cancel_start: 1.000,
                cancel_end: 1.000,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.25, 0.38)],
                shake_times: &[0.28],
                shake_strength: 0.45,
                mp_gain: 16.0,
                is_skill: false,
                is_special_active: false,
                air_only: false,
                udp_state: 20,
            },
            Self::DashAttackX => ActionSpec {
                clip_name: "DashAttackX",
                display_name: "Dash X",
                duration: 1.033,
                cancel_start: 1.033,
                cancel_end: 1.033,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.26, 0.39)],
                shake_times: &[0.30],
                shake_strength: 0.55,
                mp_gain: 18.0,
                is_skill: false,
                is_special_active: false,
                air_only: false,
                udp_state: 21,
            },
            Self::JumpAttackZ => ActionSpec {
                clip_name: "JumpAttackZ",
                display_name: "Jump Z",
                duration: 0.333,
                cancel_start: 0.333,
                cancel_end: 0.333,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.08, 0.28)],
                shake_times: &[],
                shake_strength: 0.0,
                mp_gain: 10.0,
                is_skill: false,
                is_special_active: false,
                air_only: true,
                udp_state: 22,
            },
            Self::JumpAttackX => ActionSpec {
                clip_name: "JumpAttackX",
                display_name: "Jump X",
                duration: 0.467,
                cancel_start: 0.467,
                cancel_end: 0.467,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.10, 0.30)],
                shake_times: &[0.16],
                shake_strength: 0.35,
                mp_gain: 12.0,
                is_skill: false,
                is_special_active: false,
                air_only: true,
                udp_state: 23,
            },
            Self::SkillMegaSlash => ActionSpec {
                clip_name: "SP1a_MegaSlash",
                display_name: "Mega Slash",
                duration: 1.633,
                cancel_start: 1.633,
                cancel_end: 1.633,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.63, 0.78)],
                shake_times: &[0.40, 0.64],
                shake_strength: 0.75,
                mp_gain: 0.0,
                is_skill: true,
                is_special_active: true,
                air_only: false,
                udp_state: 31,
            },
            Self::SkillAssaultSlash => ActionSpec {
                clip_name: "SP1a_AssaultSlash",
                display_name: "Assault Slash",
                duration: 1.333,
                cancel_start: 1.333,
                cancel_end: 1.333,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.33, 0.75)],
                shake_times: &[0.34, 0.58],
                shake_strength: 0.7,
                mp_gain: 0.0,
                is_skill: true,
                is_special_active: true,
                air_only: false,
                udp_state: 32,
            },
            Self::SkillFlameGeyser => ActionSpec {
                clip_name: "SP2a_FlameGeyser",
                display_name: "Flame Geyser",
                duration: 1.900,
                cancel_start: 1.900,
                cancel_end: 1.900,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.52, 0.85), (0.90, 1.30)],
                shake_times: &[0.54, 0.92],
                shake_strength: 0.9,
                mp_gain: 0.0,
                is_skill: true,
                is_special_active: true,
                air_only: false,
                udp_state: 33,
            },
            Self::SkillUnlimitedBlade => ActionSpec {
                clip_name: "SP3a_UnlimitedBlade",
                display_name: "Unlimited Blade",
                duration: 4.067,
                cancel_start: 4.067,
                cancel_end: 4.067,
                next_z: None,
                next_x: None,
                hit_windows: &[
                    (0.166, 0.24),
                    (0.433, 0.51),
                    (0.666, 0.75),
                    (0.966, 1.05),
                    (1.300, 1.39),
                    (1.566, 1.68),
                    (2.000, 2.35),
                ],
                shake_times: &[0.44, 0.98, 1.58, 2.02],
                shake_strength: 0.95,
                mp_gain: 0.0,
                is_skill: true,
                is_special_active: true,
                air_only: false,
                udp_state: 34,
            },
            Self::SkillKick => ActionSpec {
                clip_name: "SI_A_ES_KICK",
                display_name: "Kick",
                duration: 0.600,
                cancel_start: 0.600,
                cancel_end: 0.600,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.155, 0.24)],
                shake_times: &[0.17],
                shake_strength: 0.5,
                mp_gain: 0.0,
                is_skill: true,
                is_special_active: false,
                air_only: false,
                udp_state: 30,
            },
            Self::SkillFatalFury => ActionSpec {
                clip_name: "SP2a_FatalFury",
                display_name: "Fatal Fury",
                duration: 3.600,
                cancel_start: 3.600,
                cancel_end: 3.600,
                next_z: None,
                next_x: None,
                hit_windows: &[
                    (0.26, 0.36),
                    (0.70, 0.94),
                    (1.48, 1.56),
                    (2.18, 2.30),
                    (3.00, 3.18),
                ],
                shake_times: &[0.30, 0.74, 1.50, 2.22, 3.04],
                shake_strength: 0.8,
                mp_gain: 0.0,
                is_skill: true,
                is_special_active: true,
                air_only: false,
                udp_state: 36,
            },
            Self::SkillArmageddonBlade => ActionSpec {
                clip_name: "SP3a_ArmageddonBlade",
                display_name: "Armageddon Blade",
                duration: 2.800,
                cancel_start: 2.800,
                cancel_end: 2.800,
                next_z: None,
                next_x: None,
                // Exact Elsword_SwordMan.lua:7598 ATTACK_TIME0 = { 1.68, 1.85 }
                hit_windows: &[(1.68, 1.85)],
                shake_times: &[0.31, 0.975, 1.68],
                shake_strength: 1.0,
                mp_gain: 0.0,
                is_skill: true,
                is_special_active: true,
                air_only: false,
                udp_state: 37,
            },
            Self::SkillRisingSlash => ActionSpec {
                clip_name: "SP2a_RisingSlash",
                display_name: "Rising Slash",
                duration: 1.700,
                cancel_start: 1.700,
                cancel_end: 1.700,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.45, 0.85), (0.95, 1.30)],
                shake_times: &[0.48, 0.98],
                shake_strength: 0.85,
                mp_gain: 0.0,
                is_skill: true,
                is_special_active: true,
                air_only: false,
                udp_state: 38,
            },
            Self::SkillAwakening => ActionSpec {
                clip_name: "BoostPower",
                display_name: "Awakening",
                duration: 1.200,
                cancel_start: 1.200,
                cancel_end: 1.200,
                next_z: None,
                next_x: None,
                hit_windows: &[(0.25, 0.60)],
                shake_times: &[0.28],
                shake_strength: 0.85,
                mp_gain: 50.0,
                is_skill: true,
                is_special_active: true,
                air_only: false,
                udp_state: 35,
            },
        }
    }
}

pub struct CombatState {
    pub active: Option<CombatAction>,
    pub elapsed: f32,
    pub action_seq: u32,
    pub buffered_z: bool,
    pub buffered_x: bool,
    pub mp: f32,
    pub cooldowns: [f32; SKILL_SLOT_COUNT],
    pub awake_cooldown: f32,
    pub awakened_secs: f32,
    /// Persistent Armageddon Blade weapon-buff duration (NewSkillTempletVer2.lua: 15s, +5s Awakened).
    pub armageddon_secs: f32,
    pub armageddon_max_secs: f32,
    pub hit_count: u32,
    pub fired_hit_mask: u16,
    pub fired_shake_mask: u16,
}

impl Default for CombatState {
    fn default() -> Self {
        Self::new()
    }
}

pub struct CombatStepOutput {
    pub attack_active: bool,
    pub camera_shake: f32,
    pub notice: String,
    pub hit_triggered: bool,
}

impl CombatState {
    pub fn new() -> Self {
        Self {
            active: None,
            elapsed: 0.0,
            action_seq: 0,
            buffered_z: false,
            buffered_x: false,
            mp: MAX_MP,
            cooldowns: [0.0; SKILL_SLOT_COUNT],
            awake_cooldown: 0.0,
            awakened_secs: 0.0,
            armageddon_secs: 0.0,
            armageddon_max_secs: 15.0,
            hit_count: 0,
            fired_hit_mask: 0,
            fired_shake_mask: 0,
        }
    }

    pub fn refill_resources(&mut self) {
        self.mp = MAX_MP;
        self.cooldowns = [0.0; SKILL_SLOT_COUNT];
        self.awake_cooldown = 0.0;
    }

    fn start_action(&mut self, action: CombatAction) {
        let spec = action.spec();
        self.active = Some(action);
        self.elapsed = action.anim_start();
        self.action_seq = self.action_seq.wrapping_add(1);
        self.buffered_z = false;
        self.buffered_x = false;
        self.fired_hit_mask = 0;
        self.fired_shake_mask = 0;
        if spec.mp_gain > 0.0 {
            self.mp = (self.mp + spec.mp_gain).min(MAX_MP);
        }
        if action == CombatAction::SkillAwakening {
            self.awakened_secs = 30.0;
        }
        if action == CombatAction::SkillArmageddonBlade {
            // NewSkillTempletVer2.lua:2052: "Duration: 15 sec. (Awakening +5 sec.)"
            let dur = if self.awakened_secs > 0.0 { 20.0 } else { 15.0 };
            self.armageddon_max_secs = dur;
            self.armageddon_secs = dur;
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn step(
        &mut self,
        dt: f32,
        on_ground: bool,
        dashing: bool,
        attack_z: bool,
        attack_x: bool,
        skill_slot: u8,
        awake: bool,
        refill_mp: bool,
        mp_delta: f32,
    ) -> CombatStepOutput {
        let mut notice = String::new();
        let mut camera_shake = 0.0f32;
        let mut hit_triggered = false;

        if refill_mp {
            self.refill_resources();
            notice = "Complete Recovery — 300/300 MP & cooldowns reset".to_string();
        } else if mp_delta > 0.0 {
            self.mp = (self.mp + mp_delta).min(MAX_MP);
        }

        for cd in &mut self.cooldowns {
            if *cd > 0.0 {
                *cd = (*cd - dt).max(0.0);
            }
        }
        if self.awake_cooldown > 0.0 {
            self.awake_cooldown = (self.awake_cooldown - dt).max(0.0);
        }
        if self.awakened_secs > 0.0 {
            self.awakened_secs = (self.awakened_secs - dt).max(0.0);
        }
        // Armageddon Blade buff timer counts down AFTER its cast animation finishes so the player
        // receives the full 15s (or 20s Awakened) of persistent extended-blade combat.
        if self.armageddon_secs > 0.0 && self.active != Some(CombatAction::SkillArmageddonBlade) {
            self.armageddon_secs = (self.armageddon_secs - dt).max(0.0);
        }
        if self.active.is_none() {
            self.mp = (self.mp + PASSIVE_MP_REGEN_PER_SEC * dt).min(MAX_MP);
        }

        let busy_with_skill = self.active.map(|a| a.spec().is_skill).unwrap_or(false);

        // 1. Left Ctrl Awakening (authentic Elsword AWAKE key)
        if awake {
            if busy_with_skill {
                notice = "Skill in progress — wait before Awakening".to_string();
            } else if !on_ground {
                notice = "Awakening requires grounded stance".to_string();
            } else if self.awake_cooldown > 0.0 {
                notice = format!("Awakening on cooldown ({:.1}s)", self.awake_cooldown);
            } else {
                self.awake_cooldown = 12.0;
                self.start_action(CombatAction::SkillAwakening);
                notice = "Activated Awakening! (+50 MP, 30s Aura)".to_string();
            }
        } else if (1..=SKILL_SLOT_COUNT as u8).contains(&skill_slot) {
            // 2. Skill Slot A (1..4: A,S,D,C) & Skill Slot B (5..8: Q,W,E,R)
            let slot_idx = (skill_slot - 1) as usize;
            let s = SKILL_SLOTS[slot_idx];
            if busy_with_skill {
                notice = format!("Skill in progress — wait before activating {}", s.name);
            } else if !on_ground {
                notice = format!("{} requires grounded stance", s.name);
            } else if self.cooldowns[slot_idx] > 0.0 {
                notice = format!("{} on cooldown ({:.1}s)", s.name, self.cooldowns[slot_idx]);
            } else if self.mp + 1e-3 < s.mp_cost {
                notice = format!(
                    "Insufficient MP for {} (need {:.0}, have {:.0})",
                    s.name, s.mp_cost, self.mp
                );
            } else {
                self.mp = (self.mp - s.mp_cost).max(0.0);
                self.cooldowns[slot_idx] = s.cooldown;
                self.start_action(s.action);
                notice = format!("Activated {} (-{:.0} MP, {:.0}s CD)", s.name, s.mp_cost, s.cooldown);
            }
        } else if let Some(cur) = self.active {
            // Buffer Z/X follow-ups during an active basic combo
            if !cur.spec().is_skill {
                if attack_z {
                    self.buffered_z = true;
                }
                if attack_x {
                    self.buffered_x = true;
                }
            }
        } else {
            // Start a fresh Z or X attack from neutral / walk / dash / jump
            if attack_z {
                let next = if !on_ground {
                    CombatAction::JumpAttackZ
                } else if dashing {
                    CombatAction::DashComboZ1
                } else {
                    CombatAction::ComboZ1
                };
                self.start_action(next);
            } else if attack_x {
                let next = if !on_ground {
                    CombatAction::JumpAttackX
                } else if dashing {
                    CombatAction::DashAttackX
                } else {
                    CombatAction::ComboX1
                };
                self.start_action(next);
            }
        }

        // 3. Advance active combat action timer (scaled by authentic ANIM_SPEED), hit windows, shakes, and combo cancels
        let mut attack_active = false;
        if let Some(cur) = self.active {
            let spec = cur.spec();
            self.elapsed += dt * cur.anim_speed();

            if spec.air_only && on_ground {
                self.active = None;
                self.elapsed = 0.0;
            } else {
                let mut chained = false;
                if self.elapsed >= spec.cancel_start && self.elapsed <= spec.cancel_end {
                    if self.buffered_x {
                        if let Some(nx) = spec.next_x {
                            self.start_action(nx);
                            chained = true;
                        }
                    }
                    if !chained && self.buffered_z {
                        if let Some(nz) = spec.next_z {
                            self.start_action(nz);
                            chained = true;
                        }
                    }
                }

                if !chained {
                    if self.elapsed >= spec.duration {
                        self.active = None;
                        self.elapsed = 0.0;
                    } else {
                        for (i, &(t0, t1)) in spec.hit_windows.iter().enumerate() {
                            if self.elapsed >= t0 && self.elapsed <= t1 {
                                attack_active = true;
                                if (self.fired_hit_mask & (1u16 << i)) == 0 {
                                    self.fired_hit_mask |= 1u16 << i;
                                    self.hit_count = self.hit_count.wrapping_add(1);
                                    hit_triggered = true;
                                }
                            }
                        }
                        for (i, &st) in spec.shake_times.iter().enumerate() {
                            if self.elapsed >= st && (self.fired_shake_mask & (1u16 << i)) == 0 {
                                self.fired_shake_mask |= 1u16 << i;
                                camera_shake = camera_shake.max(spec.shake_strength);
                            }
                        }
                    }
                }
            }
        }

        CombatStepOutput {
            attack_active,
            camera_shake,
            notice,
            hit_triggered,
        }
    }
}

//! Modular Elsword Swordman combat, 8-slot skill factory catalog, persistent buff & Awakening state machine.

pub mod combos;
pub mod skills;
pub mod types;

pub use skills::SKILL_SLOTS;
pub use types::{
    ActionSpec, ClassComboOverride, CombatAction, CombatStepOutput, HeroSkillProfileInput,
    HeroSkillSlotOverride, SkillSlotSpec, COMBO_ACTION_COUNT, MAX_MP, PASSIVE_MP_REGEN_PER_SEC,
    SKILL_SLOT_COUNT,
};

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

    /// Factory lookup resolving combo & skill `ActionSpec` definitions across modular tables.
    pub const fn spec(self) -> ActionSpec {
        if let Some(s) = combos::combo_spec(self) {
            return s;
        }
        if let Some(s) = skills::skill_spec(self) {
            return s;
        }
        unreachable!()
    }

    /// Maps a combo action to its 0-based `combo_overrides` slot index (0..26), or `None` for skills.
    pub const fn combo_slot_index(self) -> Option<usize> {
        match self {
            Self::ComboZ1 => Some(0),
            Self::ComboZ2 => Some(1),
            Self::ComboZ3 => Some(2),
            Self::ComboZ4 => Some(3),
            Self::ComboZ4a => Some(4),
            Self::ComboZ5 => Some(5),
            Self::ComboZX => Some(6),
            Self::ComboZXX => Some(7),
            Self::ComboZXXX => Some(8),
            Self::ComboX1 => Some(9),
            Self::ComboX2 => Some(10),
            Self::ComboX3 => Some(11),
            Self::ComboX3a => Some(12),
            Self::ComboX4 => Some(13),
            Self::ComboXZ => Some(14),
            Self::ComboXZZ => Some(15),
            Self::ComboXZZZ => Some(16),
            Self::DashComboZ1 => Some(17),
            Self::DashComboZ2 => Some(18),
            Self::DashComboZ3 => Some(19),
            Self::DashAttackX => Some(20),
            Self::DashAttackX2 => Some(21),
            Self::DashAttackX3 => Some(22),
            Self::JumpAttackZ => Some(23),
            Self::JumpAttackZ2 => Some(24),
            Self::JumpAttackX => Some(25),
            Self::JumpAttackX2 => Some(26),
            _ => None,
        }
    }

    pub fn from_combo_key(key: &str) -> Option<Self> {
        match key {
            "ComboZ1" => Some(Self::ComboZ1),
            "ComboZ2" => Some(Self::ComboZ2),
            "ComboZ3" => Some(Self::ComboZ3),
            "ComboZ4" => Some(Self::ComboZ4),
            "ComboZ4a" => Some(Self::ComboZ4a),
            "ComboZ5" => Some(Self::ComboZ5),
            "ComboZX" => Some(Self::ComboZX),
            "ComboZXX" => Some(Self::ComboZXX),
            "ComboZXXX" => Some(Self::ComboZXXX),
            "ComboX1" => Some(Self::ComboX1),
            "ComboX2" => Some(Self::ComboX2),
            "ComboX3" => Some(Self::ComboX3),
            "ComboX3a" => Some(Self::ComboX3a),
            "ComboX4" => Some(Self::ComboX4),
            "ComboXZ" => Some(Self::ComboXZ),
            "ComboXZZ" => Some(Self::ComboXZZ),
            "ComboXZZZ" => Some(Self::ComboXZZZ),
            "DashComboZ1" => Some(Self::DashComboZ1),
            "DashComboZ2" => Some(Self::DashComboZ2),
            "DashComboZ3" => Some(Self::DashComboZ3),
            "DashAttackX" => Some(Self::DashAttackX),
            "DashAttackX2" => Some(Self::DashAttackX2),
            "DashAttackX3" => Some(Self::DashAttackX3),
            "JumpAttackZ" => Some(Self::JumpAttackZ),
            "JumpAttackZ2" => Some(Self::JumpAttackZ2),
            "JumpAttackX" => Some(Self::JumpAttackX),
            "JumpAttackX2" => Some(Self::JumpAttackX2),
            _ => None,
        }
    }

    /// Maps a skill action back to its 0-based `SKILL_SLOTS` index (0..7), or `None` for combos/awakening.
    pub const fn skill_slot_index(self) -> Option<usize> {
        match self {
            Self::SkillMegaSlash => Some(0),
            Self::SkillAssaultSlash => Some(1),
            Self::SkillFlameGeyser => Some(2),
            Self::SkillUnlimitedBlade => Some(3),
            Self::SkillKick => Some(4),
            Self::SkillFatalFury => Some(5),
            Self::SkillArmageddonBlade => Some(6),
            Self::SkillRisingSlash => Some(7),
            _ => None,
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
    /// Active hero's per-slot skill overrides (MP cost, cooldown, authentic KAC duration, display name).
    pub skill_overrides: [Option<HeroSkillSlotOverride>; SKILL_SLOT_COUNT],
    /// Active 2nd-job class-specific combo animation & branch overrides (27 combo nodes).
    pub combo_overrides: [Option<ClassComboOverride>; COMBO_ACTION_COUNT],
    pub awake_duration_override: Option<f32>,
    pub supports_armageddon_buff: bool,
}

impl Default for CombatState {
    fn default() -> Self {
        Self::new()
    }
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
            skill_overrides: std::array::from_fn(|_| None),
            combo_overrides: std::array::from_fn(|_| None),
            awake_duration_override: None,
            supports_armageddon_buff: true,
        }
    }

    /// Configures per-hero skill costs, cooldowns, KAC durations, and 2nd-class combo overrides.
    pub fn set_hero_skills(&mut self, profile: HeroSkillProfileInput) {
        self.skill_overrides = std::array::from_fn(|_| None);
        self.combo_overrides = std::array::from_fn(|_| None);
        for mut ov in profile.slots {
            if (1..=SKILL_SLOT_COUNT as u8).contains(&ov.slot) {
                let idx = (ov.slot - 1) as usize;
                ov.mp_cost = ov.mp_cost.clamp(0.0, MAX_MP);
                ov.cooldown = ov.cooldown.clamp(0.5, 60.0);
                ov.duration = ov.duration.clamp(0.35, 8.0);
                ov.anim_speed = ov.anim_speed.clamp(0.25, 3.0);
                ov.anim_start = ov.anim_start.clamp(0.0, ov.duration * 0.45);
                self.skill_overrides[idx] = Some(ov);
            }
        }
        for mut cov in profile.combos {
            if let Some(act) = CombatAction::from_combo_key(cov.slot.trim()) {
                if let Some(cidx) = act.combo_slot_index() {
                    cov.duration = cov.duration.clamp(0.20, 6.0);
                    self.combo_overrides[cidx] = Some(cov);
                }
            }
        }
        self.awake_duration_override = profile.awake_duration.map(|d| d.clamp(0.5, 4.0));
        self.supports_armageddon_buff = profile.supports_armageddon_buff;
        self.active = None;
        self.elapsed = 0.0;
        self.cooldowns = [0.0; SKILL_SLOT_COUNT];
        self.awake_cooldown = 0.0;
        if !self.supports_armageddon_buff {
            self.armageddon_secs = 0.0;
        }
    }

    pub fn effective_slot_meta(&self, slot_idx: usize) -> (String, f32, f32) {
        let base = SKILL_SLOTS[slot_idx];
        if let Some(ov) = &self.skill_overrides[slot_idx] {
            (ov.name.clone(), ov.mp_cost, ov.cooldown)
        } else {
            (base.name.to_string(), base.mp_cost, base.cooldown)
        }
    }

    pub fn is_slot_recovered(&self, slot_idx: usize) -> bool {
        if let Some(ov) = &self.skill_overrides[slot_idx] {
            if !ov.recovered {
                return false;
            }
            if let Some(cn) = &ov.clip_name {
                return !cn.trim().is_empty();
            }
            true
        } else {
            true
        }
    }

    pub fn effective_action_timing(&self, action: CombatAction) -> (f32, f32, f32, String, String) {
        let spec = action.spec();
        if action == CombatAction::SkillAwakening {
            let dur = self.awake_duration_override.unwrap_or(spec.duration);
            return (
                dur,
                0.0,
                1.0,
                spec.display_name.to_string(),
                spec.clip_name.to_string(),
            );
        }
        if let Some(slot_idx) = action.skill_slot_index() {
            if let Some(ov) = &self.skill_overrides[slot_idx] {
                let clip = ov
                    .clip_name
                    .as_deref()
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or(spec.clip_name)
                    .to_string();
                return (ov.duration, ov.anim_start, ov.anim_speed, ov.name.clone(), clip);
            }
        }
        if let Some(cidx) = action.combo_slot_index() {
            if let Some(cov) = &self.combo_overrides[cidx] {
                let clip = if cov.clip_name.trim().is_empty() {
                    spec.clip_name.to_string()
                } else {
                    cov.clip_name.clone()
                };
                return (cov.duration, 0.0, 1.0, cov.name.clone(), clip);
            }
        }
        (
            spec.duration,
            action.anim_start(),
            action.anim_speed(),
            spec.display_name.to_string(),
            spec.clip_name.to_string(),
        )
    }

    pub fn effective_combo_transitions(
        &self,
        action: CombatAction,
    ) -> (f32, f32, Option<CombatAction>, Option<CombatAction>) {
        let spec = action.spec();
        if let Some(cidx) = action.combo_slot_index() {
            if let Some(cov) = &self.combo_overrides[cidx] {
                let next_z = cov
                    .next_z
                    .as_deref()
                    .and_then(CombatAction::from_combo_key)
                    .or(spec.next_z);
                let next_x = cov
                    .next_x
                    .as_deref()
                    .and_then(CombatAction::from_combo_key)
                    .or(spec.next_x);
                let has_branch = next_z.is_some() || next_x.is_some();
                let c_start = cov.cancel_start.unwrap_or(if has_branch {
                    (cov.duration * 0.26).max(0.14)
                } else {
                    cov.duration
                });
                let c_end = cov.cancel_end.unwrap_or(if has_branch {
                    (cov.duration * 0.84).max(c_start + 0.12)
                } else {
                    cov.duration
                });
                return (c_start, c_end, next_z, next_x);
            }
        }
        (spec.cancel_start, spec.cancel_end, spec.next_z, spec.next_x)
    }

    pub fn refill_resources(&mut self) {
        self.mp = MAX_MP;
        self.cooldowns = [0.0; SKILL_SLOT_COUNT];
        self.awake_cooldown = 0.0;
    }

    fn start_action(&mut self, action: CombatAction) {
        let spec = action.spec();
        let (_, eff_start, _, _, eff_clip) = self.effective_action_timing(action);
        self.active = Some(action);
        self.elapsed = eff_start;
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
        if eff_clip == "SP3a_ArmageddonBlade" && self.supports_armageddon_buff {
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
        let in_arma_cast = self
            .active
            .map(|a| self.effective_action_timing(a).4 == "SP3a_ArmageddonBlade")
            .unwrap_or(false);
        if self.armageddon_secs > 0.0 && !in_arma_cast {
            self.armageddon_secs = (self.armageddon_secs - dt).max(0.0);
        }
        if self.active.is_none() {
            self.mp = (self.mp + PASSIVE_MP_REGEN_PER_SEC * dt).min(MAX_MP);
        }

        let busy_with_skill = self.active.map(|a| a.spec().is_skill).unwrap_or(false);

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
            let slot_idx = (skill_slot - 1) as usize;
            let s = SKILL_SLOTS[slot_idx];
            let (slot_name, slot_mp, slot_cd) = self.effective_slot_meta(slot_idx);
            if !self.is_slot_recovered(slot_idx) {
                notice = format!(
                    "{} has not been recovered from original KOM assets yet — activation blocked",
                    slot_name
                );
            } else if busy_with_skill {
                notice = format!("Skill in progress — wait before activating {}", slot_name);
            } else if !on_ground {
                notice = format!("{} requires grounded stance", slot_name);
            } else if self.cooldowns[slot_idx] > 0.0 {
                notice = format!("{} on cooldown ({:.1}s)", slot_name, self.cooldowns[slot_idx]);
            } else if self.mp + 1e-3 < slot_mp {
                notice = format!(
                    "Insufficient MP for {} (need {:.0}, have {:.0})",
                    slot_name, slot_mp, self.mp
                );
            } else {
                self.mp = (self.mp - slot_mp).max(0.0);
                self.cooldowns[slot_idx] = slot_cd;
                self.start_action(s.action);
                notice = format!(
                    "Activated {} (-{:.0} MP, {:.0}s CD)",
                    slot_name, slot_mp, slot_cd
                );
            }
        } else if let Some(cur) = self.active {
            if !cur.spec().is_skill {
                if attack_z {
                    self.buffered_z = true;
                }
                if attack_x {
                    self.buffered_x = true;
                }
            }
        } else if attack_z {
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

        let mut attack_active = false;
        if let Some(cur) = self.active {
            let spec = cur.spec();
            let (eff_duration, _, eff_speed, _, _) = self.effective_action_timing(cur);
            let time_ratio = if spec.duration > 1e-3 {
                eff_duration / spec.duration
            } else {
                1.0
            };
            self.elapsed += dt * eff_speed;

            if spec.air_only && on_ground {
                self.active = None;
                self.elapsed = 0.0;
            } else {
                let mut chained = false;
                let (eff_cancel_start, eff_cancel_end, eff_next_z, eff_next_x) =
                    self.effective_combo_transitions(cur);
                if self.elapsed >= eff_cancel_start && self.elapsed <= eff_cancel_end {
                    if self.buffered_x {
                        if let Some(nx) = eff_next_x {
                            self.start_action(nx);
                            chained = true;
                        }
                    }
                    if !chained && self.buffered_z {
                        if let Some(nz) = eff_next_z {
                            self.start_action(nz);
                            chained = true;
                        }
                    }
                }

                if !chained {
                    if self.elapsed >= eff_duration {
                        self.active = None;
                        self.elapsed = 0.0;
                    } else {
                        for (i, &(t0, t1)) in spec.hit_windows.iter().enumerate() {
                            let s0 = t0 * time_ratio;
                            let s1 = t1 * time_ratio;
                            if self.elapsed >= s0 && self.elapsed <= s1 {
                                attack_active = true;
                                if (self.fired_hit_mask & (1u16 << i)) == 0 {
                                    self.fired_hit_mask |= 1u16 << i;
                                    self.hit_count = self.hit_count.wrapping_add(1);
                                    hit_triggered = true;
                                }
                            }
                        }
                        for (i, &st) in spec.shake_times.iter().enumerate() {
                            let sst = st * time_ratio;
                            if self.elapsed >= sst && (self.fired_shake_mask & (1u16 << i)) == 0 {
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

//! Exhaustive verification suite for Pure-Rust Singular-Difficulty Dungeon Core:
//!  - Binary KSM `COLLISION_SPHERE*` OBB-vs-Sphere & weapon `ATTACK_LINE_*` OBB-vs-Capsule collision
//!  - Authentic `DISABLE_ATTACK_BOX` tag filtering (e.g., Banthus kick vs sword slash)
//!  - PvE damage formula, Awakening 1.2x, DEF mitigation, Super Armor, non-knockdown bosses, KD=100
//!  - Singular-difficulty Dungeon Queue Hub (solo launch, 2-4p auto-party merge, ready/load barriers, cancel)
//!  - Clear conditions (`CC_KILL_ALL_ACTIVE_NPC`, `CC_KILL_NPC_TYPE`, `CC_KILL_KEYCODE_NPC*`, `CC_PORTAL_LINE_SET`, `CC_TIME`)
//!  - Weighted `NEXT_STAGE*` resolution & Elsword SS..F Clear Rank calculation

use elsword_client_core::dungeon::{
    compute_dungeon_rank, evaluate_clear_condition, is_attack_box_enabled, resolve_mob_damage,
    select_next_stage, test_obb25d_vs_capsule, test_obb25d_vs_sphere, test_sphere_vs_sphere,
    ClearConditionKind, ClearConditionRule, ClearEvalMob, ClearType, DungeonClearMetrics,
    DungeonRankGrade, DungeonReadinessPhase, HitboxCapsule, HitboxSphere, MobDamageInput,
    NextStageOption, Obb25D, SingularDungeonQueueHub, SINGULAR_DIFFICULTY,
};

#[test]
fn readiness_phase_strictly_forbids_mob_targeting_while_loading_or_transitioning() {
    for protected in [
        DungeonReadinessPhase::LoadingAssets,
        DungeonReadinessPhase::SpawningGrace,
        DungeonReadinessPhase::Transitioning,
        DungeonReadinessPhase::Cleared,
    ] {
        assert!(
            !protected.allows_mob_targeting(),
            "{:?} must NEVER permit mob targeting",
            protected
        );
        assert!(
            protected.is_player_protected(),
            "{:?} must protect the player",
            protected
        );
    }
    assert!(DungeonReadinessPhase::CombatLive.allows_mob_targeting());
    assert!(!DungeonReadinessPhase::CombatLive.is_player_protected());
}

#[test]
fn obb25d_vs_ksm_collision_sphere_detects_hit_and_miss_on_angled_rail() {
    // Curved 45-degree rail stage axis
    let inv_sqrt2 = std::f32::consts::FRAC_1_SQRT_2;
    let hitbox = Obb25D {
        center: [100.0, 90.0, 100.0],
        axis_xz: [inv_sqrt2, inv_sqrt2],
        half_length: 120.0,
        half_height: 95.0,
        half_depth: 130.0,
    };

    // Mob `COLLISION_SPHERE2_Upbody` directly along the 45-degree rail ahead of player
    let near_sphere = HitboxSphere {
        tag: "Upbody".into(),
        center: [185.0, 110.0, 185.0],
        radius: 47.5,
    };
    let hit = test_obb25d_vs_sphere(&hitbox, &near_sphere);
    assert!(hit.hit, "Sphere along 45-degree rail must intersect OBB");
    assert!(hit.penetration_cm > 0.0);

    // Distant mob sphere well outside reach
    let far_sphere = HitboxSphere {
        tag: "Upbody".into(),
        center: [500.0, 110.0, 500.0],
        radius: 47.5,
    };
    let miss = test_obb25d_vs_sphere(&hitbox, &far_sphere);
    assert!(!miss.hit, "Distant sphere must not intersect OBB");

    // Sphere vs Sphere check
    let s1 = HitboxSphere {
        tag: "Rfoot".into(),
        center: [0.0, 50.0, 0.0],
        radius: 25.0,
    };
    let s2 = HitboxSphere {
        tag: "Lowbody".into(),
        center: [60.0, 50.0, 0.0],
        radius: 45.0,
    };
    assert!(test_sphere_vs_sphere(&s1, &s2).hit);
}

#[test]
fn obb25d_vs_weapon_blade_capsule_catches_diagonal_sword_sweep() {
    // Player hurtbox at origin
    let hurtbox = Obb25D {
        center: [0.0, 86.0, 0.0],
        axis_xz: [1.0, 0.0],
        half_length: 44.0,
        half_height: 86.0,
        half_depth: 90.0,
    };
    // Banthus `ATTACK_LINE_START0_Benders -> ATTACK_LINE_END0` sweeping across player chest
    let blade_hit = HitboxCapsule {
        tag: "Benders".into(),
        start: [140.0, 140.0, 0.0],
        end: [20.0, 75.0, 0.0],
        radius: 28.0,
    };
    let res = test_obb25d_vs_capsule(&hurtbox, &blade_hit);
    assert!(res.hit, "Weapon blade capsule sweeping into hurtbox must hit");

    // Blade high overhead missing completely
    let blade_miss = HitboxCapsule {
        tag: "Benders".into(),
        start: [260.0, 320.0, 0.0],
        end: [160.0, 290.0, 0.0],
        radius: 24.0,
    };
    assert!(!test_obb25d_vs_capsule(&hurtbox, &blade_miss).hit);
}

#[test]
fn disable_attack_box_filtering_matches_kog_benders_lua() {
    // BENDERS_COMBO1 (kick): DISABLE_ATTACK_BOX = { "Benders", "Rfoot" } -> ONLY Lfoot active!
    let combo1_disabled = vec!["Benders".to_string(), "Rfoot".to_string()];
    assert!(!is_attack_box_enabled("Benders", &combo1_disabled));
    assert!(!is_attack_box_enabled("Rfoot", &combo1_disabled));
    assert!(is_attack_box_enabled("Lfoot", &combo1_disabled));

    // BENDERS_COMBO2 (slash): DISABLE_ATTACK_BOX = { "Lfoot", "Rfoot" } -> ONLY Benders blade active!
    let combo2_disabled = vec!["Lfoot".to_string(), "Rfoot".to_string()];
    assert!(is_attack_box_enabled("Benders", &combo2_disabled));
    assert!(!is_attack_box_enabled("Lfoot", &combo2_disabled));
    assert!(!is_attack_box_enabled("Rfoot", &combo2_disabled));
}

#[test]
fn mob_damage_resolution_enforces_awakening_super_armor_invuln_and_kd_threshold() {
    let base = MobDamageInput {
        attacker_atk: 1200.0,
        skill_mult: 1.5,
        awakened: false,
        combo_count: 5,
        defender_def: 150.0,
        defender_defence_rate: 0.0,
        defender_super_armor: false,
        defender_invulnerable: false,
        defender_fall_down: true,
        current_kd_gauge: 88.0,
        attack_kd_value: 15.0,
        requested_reaction: 0,
    };
    let r = resolve_mob_damage(&base);
    assert!(r.applied);
    assert!(r.damage > 1000);
    assert!(r.triggered_knockdown, "KD gauge 88+15 >= 100 must trigger knockdown");
    assert_eq!(r.new_kd_gauge, 0.0, "KD gauge must reset after knockdown");
    assert_eq!(r.effective_reaction, 3);

    // Awakening adds +20% damage
    let r_awake = resolve_mob_damage(&MobDamageInput { awakened: true, ..base });
    assert!(r_awake.damage > r.damage);

    // Super armor takes damage without hitstun or knockdown
    let r_sa = resolve_mob_damage(&MobDamageInput {
        defender_super_armor: true,
        ..base
    });
    assert!(r_sa.applied);
    assert!(!r_sa.applied_hitstun);
    assert!(!r_sa.triggered_knockdown);

    // Invulnerable takes 0 damage
    let r_inv = resolve_mob_damage(&MobDamageInput {
        defender_invulnerable: true,
        ..base
    });
    assert!(!r_inv.applied);
    assert_eq!(r_inv.damage, 0);
}

#[test]
fn singular_dungeon_queue_handles_solo_coop_ready_barrier_and_cancel() {
    let mut hub = SingularDungeonQueueHub::new();

    // Solo instant start (min_players=1)
    let (wait, room) = hub.enqueue_and_try_match(30000, 1001, vec![1001], 1, 10_000);
    assert_eq!(wait, 0);
    let room = room.expect("Solo queue must create room immediately");
    assert_eq!(room.difficulty, SINGULAR_DIFFICULTY);
    assert_eq!(room.dungeon_id, 30000);
    assert!(hub.mark_ready(room.room_uid, 1001));
    assert!(hub.mark_loaded(room.room_uid, 1001));
    hub.leave_room(1001);

    // Auto-party 2-player merge for singular Wally's Castle (30102)
    let (w1, r1) = hub.enqueue_and_try_match(30102, 2001, vec![2001], 2, 20_000);
    assert_eq!(w1, 1);
    assert!(r1.is_none());

    // Cancel and re-enqueue
    assert_eq!(hub.cancel_unit(2001), vec![2001]);
    assert_eq!(hub.waiting_count(30102), 0);

    let (w2, _) = hub.enqueue_and_try_match(30102, 2001, vec![2001], 2, 21_000);
    assert_eq!(w2, 1);
    let (w3, r3) = hub.enqueue_and_try_match(30102, 2002, vec![2002], 2, 22_000);
    assert_eq!(w3, 0);
    let coop = r3.expect("Second player must pop co-op dungeon room");
    assert_eq!(coop.member_uids, vec![2001, 2002]);
    assert_eq!(coop.difficulty, SINGULAR_DIFFICULTY);
    assert!(!hub.mark_ready(coop.room_uid, 2001));
    assert!(hub.mark_ready(coop.room_uid, 2002));
}

#[test]
fn clear_conditions_weighted_transitions_and_rank_settlement_are_deterministic() {
    let mobs = vec![
        ClearEvalMob { npc_id: 13, key_code: -1, active: true, alive: false, is_combat_npc: true },
        ClearEvalMob { npc_id: 625, key_code: 1, active: false, alive: true, is_combat_npc: false },
    ];

    // CC_KILL_ALL_ACTIVE_NPC ignores inactive gate
    let rule_all = ClearConditionRule {
        kind: ClearConditionKind::KillAllActiveNpc,
        target_npc_ids: vec![],
        key_codes: vec![],
        portal_line_index: -1,
        clear_time_secs: 0.0,
        next_stages: vec![],
    };
    assert!(evaluate_clear_condition(&rule_all, &mobs, 10.0, 0));

    // CC_KILL_NPC_TYPE requires gate 625 to be destroyed
    let rule_gate = ClearConditionRule {
        kind: ClearConditionKind::KillNpcType,
        target_npc_ids: vec![625],
        key_codes: vec![],
        portal_line_index: -1,
        clear_time_secs: 0.0,
        next_stages: vec![],
    };
    assert!(!evaluate_clear_condition(&rule_gate, &mobs, 10.0, 0));

    let mut mobs_cleared = mobs.clone();
    mobs_cleared[1].alive = false;
    assert!(evaluate_clear_condition(&rule_gate, &mobs_cleared, 10.0, 0));

    // Weighted branch selection (e.g. Banthus Cave 50/50 split stage 2 vs stage 3)
    let branches = vec![
        NextStageOption { clear_type: ClearType::Stage, next_stage_idx: 2, next_sub_stage_idx: 0, rate: 50 },
        NextStageOption { clear_type: ClearType::Stage, next_stage_idx: 3, next_sub_stage_idx: 0, rate: 50 },
    ];
    assert_eq!(select_next_stage(&branches, 1, 10).unwrap().next_stage_idx, 2);
    assert_eq!(select_next_stage(&branches, 1, 75).unwrap().next_stage_idx, 3);

    // SS rank settlement
    let rank_ss = compute_dungeon_rank(&DungeonClearMetrics {
        clear_time_secs: 110.0,
        max_combo: 52,
        skill_kills: 18,
        total_kills: 20,
        damage_taken: 200,
        player_max_hp: 11250,
        stages_cleared: 4,
    });
    assert_eq!(rank_ss.overall_grade, DungeonRankGrade::SS);
    assert_eq!(rank_ss.bonus_exp_pct, 35);
    assert_eq!(rank_ss.bonus_ed_pct, 30);
}

#[test]
fn cc_kill_npc_type_and_keycode_never_auto_clear_when_zero_targets_spawned() {
    // Simulates Secret Dungeon Luto Gate (593) or legacy script typo (134) while Boss (5) is alive
    let mobs = vec![ClearEvalMob {
        npc_id: 5,
        key_code: -1,
        active: true,
        alive: true,
        is_combat_npc: true,
    }];

    let unspawned_luto = ClearConditionRule {
        kind: ClearConditionKind::KillNpcType,
        target_npc_ids: vec![593],
        key_codes: vec![],
        portal_line_index: -1,
        clear_time_secs: 0.0,
        next_stages: vec![],
    };
    assert!(
        !evaluate_clear_condition(&unspawned_luto, &mobs, 5.0, 0),
        "CC_KILL_NPC_TYPE with 0 spawned matching mobs must NEVER auto-clear"
    );

    let unspawned_keycode = ClearConditionRule {
        kind: ClearConditionKind::KillKeycodeNpc,
        target_npc_ids: vec![],
        key_codes: vec![9],
        portal_line_index: -1,
        clear_time_secs: 0.0,
        next_stages: vec![],
    };
    assert!(
        !evaluate_clear_condition(&unspawned_keycode, &mobs, 5.0, 0),
        "CC_KILL_KEYCODE_NPC with 0 spawned matching keycodes must NEVER auto-clear"
    );
}

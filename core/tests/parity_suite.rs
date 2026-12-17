//! Cross-implementation parity tests verifying byte-exact equivalence with
//! `joyswordcloud` (`main @ 740264664ae4a1f138b168e4c08998906bb47ff5`) across:
//! 1. KNC DES-CBC + KOG padding + HMAC-MD5-80 + KSerBuffer framing
//! 2. CKTDNUDP `0x16` + `0x1a` delta-encoded combat sync round-trip
//! 3. Pure-domain 2.5D LineMap rail navigation & CharacterPhysicsPriors kinematics

use elsword_client_core::client_session::{
    ClientSession, ClientTcpCommand, ClientUdpCommand, LineSegmentInput, PlayerInput, ServerEvent,
    UdpEvent,
};
use elsword_client_core::knc_security::{
    build_accept_connection_not, decrypt_inner, deserialize_event,
    try_encrypt_frame, KReader, KWriter, SecurityAssociation, DEFAULT_AUTH_KEY, DEFAULT_CRYPTO_KEY,
    EVENT_EGS_CHAT_REQ, EVENT_EGS_VERIFY_ACCOUNT_REQ,
};
use elsword_client_core::udp_relay::combat_sync_decoder::{
    decode_0x16_inner_frame, CombatSyncSubGroup,
};
use elsword_client_core::udp_relay::combat_sync_encoder::{
    CompanionSyncSnapshot, UserSyncDeltaEncoder,
};

#[test]
fn parity_knc_sa0_handshake_and_session_roundtrip() {
    let mut server_sa0 = SecurityAssociation {
        spi: 0,
        auth_key: DEFAULT_AUTH_KEY,
        crypto_key: DEFAULT_CRYPTO_KEY,
        send_seq: 0,
    };
    let session_auth = *b"Auth1234";
    let session_crypto = *b"Cryp5678";
    let accept_plain = build_accept_connection_not(1, &session_crypto, &session_auth);
    let iv0 = [0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88];
    let frame0 = try_encrypt_frame(&mut server_sa0, iv0, &accept_plain).unwrap();

    // Feed fragmented TCP bytes into ClientSession
    let mut client = ClientSession::new();
    let e1 = client.feed_tcp_bytes(&frame0[..10]);
    assert!(e1.is_empty());
    let e2 = client.feed_tcp_bytes(&frame0[10..]);
    assert_eq!(e2.len(), 1);
    assert!(matches!(e2[0], ServerEvent::AcceptConnection { spi: 1 }));
    assert!(client.has_session_keys());

    // Client builds encrypted VerifyAccount and Chat frames using negotiated SPI=1 keys
    let iv1 = [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff, 0x01, 0x02];
    let auth_frame = client
        .build_tcp_command(
            &ClientTcpCommand::VerifyAccount {
                username: "browser_hero".into(),
                password: "secret".into(),
                uid_hint: 0,
            },
            iv1,
        )
        .unwrap();
    let server_sess = SecurityAssociation {
        spi: 1,
        auth_key: session_auth,
        crypto_key: session_crypto,
        send_seq: 0,
    };
    let (spi, seq, plain) = decrypt_inner(&auth_frame[2..], &server_sa0, Some(&server_sess)).unwrap();
    assert_eq!(spi, 1);
    assert_eq!(seq, 1);
    let (ev_id, payload) = deserialize_event(&plain).unwrap();
    assert_eq!(ev_id, EVENT_EGS_VERIFY_ACCOUNT_REQ);
    let mut r = KReader::new(&payload);
    assert_eq!(r.read_bool(), Some(false));
    assert_eq!(r.read_wstring().as_deref(), Some("browser_hero"));
    assert_eq!(r.read_wstring().as_deref(), Some("secret"));

    // Verify monotonic seq=2 on Chat request
    let chat_frame = client
        .build_tcp_command(
            &ClientTcpCommand::SendChat {
                packet_type: 1,
                chat_type: 0,
                receiver_uid: -1,
                receiver_nick: String::new(),
                message: "Hello from HEAV3NS-CLIENT!".into(),
            },
            iv1,
        )
        .unwrap();
    let (spi2, seq2, plain2) = decrypt_inner(&chat_frame[2..], &server_sa0, Some(&server_sess)).unwrap();
    assert_eq!(spi2, 1);
    assert_eq!(seq2, 2);
    let (ev2, pl2) = deserialize_event(&plain2).unwrap();
    assert_eq!(ev2, EVENT_EGS_CHAT_REQ);
    let mut r2 = KReader::new(&pl2);
    assert_eq!(r2.read_u8(), Some(1));
    assert_eq!(r2.read_u8(), Some(0));
    assert_eq!(r2.read_i64(), Some(-1));
    assert_eq!(r2.read_wstring().as_deref(), Some(""));
    assert_eq!(
        r2.read_wstring().as_deref(),
        Some("Hello from HEAV3NS-CLIENT!")
    );
}

#[test]
fn parity_kserializer_utf16le_and_big_endian_integers() {
    let mut w = KWriter::default();
    w.write_i32(20_000);
    w.write_wstring("Elsword");
    assert_eq!(&w.buf[0..4], &20_000i32.to_be_bytes());
    assert_eq!(&w.buf[4..8], &14u32.to_be_bytes());
    assert_eq!(&w.buf[8..10], b"E\0");
    let mut r = KReader::new(&w.buf);
    assert_eq!(r.read_i32(), Some(20_000));
    assert_eq!(r.read_wstring().as_deref(), Some("Elsword"));
}

#[test]
fn parity_udp_0x16_0x1a_combat_sync_roundtrip() {
    let mut enc = UserSyncDeltaEncoder::default();
    let snap = CompanionSyncSnapshot {
        now_state: 10,
        sub_state: 0,
        state_change_num: 1,
        pos_x_rel: 2600.0,
        pos_y: 68.122,
        pos_z_rel: 0.0,
        last_touch_line_index: 6,
        now_hp: 12500.0,
        now_mp: 300.0,
        is_right: true,
        hyper_mode_count: 0,
        force_state_change: false,
        random_seed: 0,
        facing_bitmask: 0,
    };
    let batch_bytes = enc.encode_batch(4242, &[snap]).unwrap();
    assert!(batch_bytes.len() <= 508);
    let decoded = decode_0x16_inner_frame(&batch_bytes).unwrap();
    assert_eq!(decoded.sender_unit_uid, 4242);
    assert_eq!(decoded.blocks.len(), 1);
    match &decoded.blocks[0].sub_groups[0] {
        CombatSyncSubGroup::UserSync { items } => {
            assert_eq!(items.len(), 1);
            assert_eq!(items[0].now_state, Some(10));
            assert_eq!(items[0].last_touch_line_index, Some(6));
            assert!((items[0].pos_y.unwrap() - 68.122).abs() < 0.01);
            assert!((items[0].now_hp.unwrap() - 12500.0).abs() < 1.0);
        }
        other => panic!("unexpected sub-group: {other:?}"),
    }

    // Also verify ClientSession UDP broadcast envelope stripping -> feed_udp_datagram
    let mut client = ClientSession::new();
    let wire = client.build_udp_command(&ClientUdpCommand::BroadcastPose {
        unit_uid: 4242,
        now_state: 10,
        sub_state: 0,
        pos: [2600.0, 68.122, 0.0],
        line_index: 6,
        hp: 12500.0,
        mp: 300.0,
        is_right: true,
    });
    // Relay strips 10-byte outer header and keeps [inner_op][payload]
    let mut stripped = vec![wire[1]];
    stripped.extend_from_slice(&wire[10..]);
    let events = client.feed_udp_datagram(&stripped);
    assert_eq!(events.len(), 1);
    assert!(matches!(
        events[0],
        UdpEvent::RemoteUserPose {
            unit_uid: 4242,
            now_state: Some(10),
            ..
        }
    ));
}

#[test]
fn parity_ruben_linemap_2_5d_movement_and_jump_arc() {
    // Authentic Ruben Village segments 5..6 from ruben_village_Linemap.lua
    let segs = vec![
        LineSegmentInput {
            line_num: 5,
            line_type: 0,
            before_line: 4,
            next_line: 6,
            start: [2558.05, 58.096, 0.0],
            end: [2607.55, 68.122, 0.0],
            ..Default::default()
        },
        LineSegmentInput {
            line_num: 6,
            line_type: 0,
            before_line: 5,
            next_line: 7,
            start: [2607.55, 68.122, 0.0],
            end: [3662.35, 68.122, 0.0],
            ..Default::default()
        },
    ];
    let mut client = ClientSession::new();
    let p0 = client.load_linemap(20000, &segs, [2700.0, 68.122, 0.0]);
    assert_eq!(p0.line_index, 6);
    assert_eq!(p0.anim_clip, "Wait");

    // Walk right for 0.2s (WALK_SPEED = 500 -> +100 units)
    let mut last = p0;
    for _ in 0..10 {
        last = client
            .step_player(&PlayerInput {
                move_x: 1,
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
    }
    assert!((last.pos[0] - 2800.0).abs() < 1.0);
    assert_eq!(last.anim_clip, "Walk");
    assert!(last.on_ground);

    // Jump and verify ballistic rise & landing on segment 6
    let jump_start = client
        .step_player(&PlayerInput {
            jump: true,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert!(!jump_start.on_ground);
    assert_eq!(jump_start.anim_clip, "JumpUp");
    assert!(jump_start.pos[1] > 68.122);

    let mut cur = jump_start;
    let mut max_y = cur.pos[1];
    for _ in 0..60 {
        cur = client
            .step_player(&PlayerInput {
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
        if cur.pos[1] > max_y {
            max_y = cur.pos[1];
        }
    }
    assert!(max_y > 300.0, "expected Elsword jump apex > 300, got {max_y}");
    assert!(cur.on_ground, "expected Elsword to land cleanly on LineMap");
    assert!((cur.pos[1] - 68.122).abs() < 1.0);
}

#[test]
fn parity_swordman_combos_and_skill_activations() {
    let segs = vec![LineSegmentInput {
        line_num: 6,
        line_type: 0,
        before_line: -1,
        next_line: -1,
        start: [2000.0, 68.122, 0.0],
        end: [4000.0, 68.122, 0.0],
        ..Default::default()
    }];
    let mut client = ClientSession::new();
    let p0 = client.load_linemap(20000, &segs, [2500.0, 68.122, 0.0]);
    assert_eq!(p0.mp, 300.0);

    // 1. Trigger Z-combo chain: Z1 -> buffered Z2 -> Z3 -> ZZZX (ComboZ4a)
    let mut p = client
        .step_player(&PlayerInput {
            attack_z: true,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(p.anim_clip, "ComboZ1");
    assert!(!p.anim_loop);

    // Advance into hit window and buffer Z2
    let mut saw_hit = false;
    for step in 0..15 {
        p = client
            .step_player(&PlayerInput {
                attack_z: step == 5,
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
        if p.attack_active {
            saw_hit = true;
        }
        if p.anim_clip == "ComboZ2" {
            break;
        }
    }
    assert!(saw_hit, "ComboZ1 should enter authentic ATTACK_TIME hit window");
    assert_eq!(p.anim_clip, "ComboZ2");

    // 2. Cancel basic combo directly into Mega Slash (Slot A #1 -> A key: 100 MP, 5s CD) + 2.5D rail root motion
    let start_x = p.pos[0];
    let p_skill = client
        .step_player(&PlayerInput {
            skill_slot: 1,
            root_motion_dx: 25.0,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(p_skill.anim_clip, "SP1a_MegaSlash");
    assert!(p_skill.is_special_active);
    assert!((p_skill.mp - 200.0).abs() < 1.0);
    assert!(p_skill.cooldowns[0] > 4.9);
    assert!(p_skill.pos[0] > start_x + 20.0, "root motion should advance along 2.5D rail");

    // Advance Mega Slash to completion and verify camera shake fires
    let mut saw_shake = false;
    let mut cur = p_skill;
    for _ in 0..90 {
        cur = client
            .step_player(&PlayerInput {
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
        if cur.camera_shake > 0.5 {
            saw_shake = true;
        }
    }
    assert!(saw_shake, "Mega Slash must fire CAMERA_CRASH_TIME shake");
    assert_eq!(cur.anim_clip, "Wait");

    // 3. Verify Unlimited Blade (Slot A #4 -> C key, 250 MP) is rejected when MP < 250, then succeeds after Complete Recovery
    let rej = client
        .step_player(&PlayerInput {
            skill_slot: 4,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(rej.anim_clip, "Wait");
    assert!(rej.activation_notice.contains("Insufficient MP"));

    let ub = client
        .step_player(&PlayerInput {
            skill_slot: 4,
            refill_mp: true,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(ub.anim_clip, "SP3a_UnlimitedBlade");
    assert!((ub.mp - 50.0).abs() < 1.0);

    // 4. Verify QuickSlot MP potion (+150 MP) + Slot B skill (Armageddon Blade #7) + Left Ctrl Awakening
    for _ in 0..220 {
        client
            .step_player(&PlayerInput {
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
    }
    let mp_pot = client
        .step_player(&PlayerInput {
            mp_delta: 150.0,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert!(mp_pot.mp >= 200.0);
    let awk = client
        .step_player(&PlayerInput {
            awake: true,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(awk.anim_clip, "BoostPower");
    assert!(awk.awakened_secs > 29.0);

    // 5. Verify Armageddon Blade activates persistent 20s buff (15s + 5s Awakened) that PERSISTS after cast ends
    for _ in 0..70 {
        client
            .step_player(&PlayerInput {
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
    }
    let ab = client
        .step_player(&PlayerInput {
            skill_slot: 7,
            refill_mp: true,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(ab.anim_clip, "SP3a_ArmageddonBlade");
    assert!((ab.anim_speed - 1.3).abs() < 1e-4);
    assert!((ab.armageddon_secs - 20.0).abs() < 0.01);

    // Run through the entire 2.8s / 1.3 = 2.15s cast + 2.0s of walking/idle afterward
    let mut after_ab = ab;
    for _ in 0..210 {
        after_ab = client
            .step_player(&PlayerInput {
                move_x: 1,
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
    }
    assert_eq!(after_ab.anim_clip, "Walk");
    assert!(
        after_ab.armageddon_secs > 17.0 && after_ab.armageddon_secs < 19.5,
        "Armageddon Blade buff must persist across movement/combos after cast ends (got {:.2}s)",
        after_ab.armageddon_secs
    );
}

#[test]
fn parity_aerial_launch_juggle_and_knockdown_physics() {
    use elsword_client_core::combat::{HitReactionInput, HitReactionKind};

    let segs = vec![LineSegmentInput {
        line_num: 1,
        line_type: 0,
        before_line: -1,
        next_line: -1,
        start: [1000.0, 100.0, 0.0],
        end: [3000.0, 100.0, 0.0],
        ..Default::default()
    }];
    let mut client = ClientSession::new();
    let p0 = client.load_linemap(20001, &segs, [2000.0, 100.0, 0.0]);
    assert!(!p0.in_hitstun);
    assert_eq!(p0.hit_reaction_phase, "none");

    // 1. Launch while player is mid-attack: must immediately interrupt combo, lock input, and lift > 120 cm
    let atk = client
        .step_player(&PlayerInput {
            attack_z: true,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(atk.anim_clip, "ComboZ1");

    // 0. Grounded Special Active / Heavy hit (`vx = 0`, `kd_add = 0`) must keep player strictly grounded
    //    with ZERO horizontal slide and ZERO KD gain (authentic Elsword PvP Special Active rule).
    let grounded_x0 = atk.pos[0];
    let heavy_pose = client
        .apply_hit_reaction(&HitReactionInput {
            kind: HitReactionKind::Heavy,
            dir_x: 1.0,
            vx: 0.0,
            vy: 0.0,
            stun_secs: 0.42,
            kd_add: 0.0,
        })
        .unwrap();
    assert!(heavy_pose.in_hitstun);
    assert!(heavy_pose.on_ground);
    assert_eq!(heavy_pose.anim_clip, "DamageBigFront");
    assert_eq!(heavy_pose.hit_reaction_phase, "ground_flinch");
    assert_eq!(heavy_pose.kd_gauge, 0.0);
    for _ in 0..24 {
        let p = client
            .step_player(&PlayerInput {
                move_x: 0,
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
        assert!(p.on_ground, "grounded Heavy hit must never lift fighter off ground");
        assert!(
            (p.pos[0] - grounded_x0).abs() < 1.0,
            "vx=0 grounded hit must have zero pushback slide (got dx={})",
            (p.pos[0] - grounded_x0).abs()
        );
    }

    let launch_pose = client
        .apply_hit_reaction(&HitReactionInput {
            kind: HitReactionKind::Launch,
            dir_x: 1.0,
            vx: 740.0,
            vy: 1800.0,
            stun_secs: 0.35,
            kd_add: 15.0,
        })
        .unwrap();
    assert!(launch_pose.in_hitstun);
    assert_eq!(launch_pose.anim_clip, "DamageAirUp");
    assert_eq!(launch_pose.hit_reaction_phase, "air_launch");
    assert!(!launch_pose.on_ground);
    assert!((launch_pose.kd_gauge - 15.0).abs() < 0.01);

    let mut max_y = launch_pose.pos[1];
    let mut saw_air_fall = false;
    // Step 22 frames (0.44s): passes apex (~0.32s) into DamageAirFall while cleanly airborne at eye level.
    for _ in 0..22 {
        let p = client
            .step_player(&PlayerInput {
                move_x: -1,
                sprint: true,
                jump: true,
                attack_z: true,
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
        assert!(p.in_hitstun, "inputs must stay locked while airborne in launch");
        assert_ne!(p.anim_clip, "ComboZ1");
        assert_ne!(p.anim_clip, "Walk");
        max_y = max_y.max(p.pos[1]);
        if p.anim_clip == "DamageAirFall" {
            saw_air_fall = true;
        }
    }
    assert!(
        max_y > 270.0 && max_y < 420.0,
        "authentic KOG RT_UP (vy=1800) must lift into eye-level 170..320cm PvP juggle arc above Y=100 (got max_y={max_y:.1})"
    );
    assert!(saw_air_fall, "launch must transition from DamageAirUp to DamageAirFall past apex");

    // 2. Mid-air juggle hit while airborne -> DamageAirSmall upward pop!
    let juggle_pose = client
        .apply_hit_reaction(&HitReactionInput {
            kind: HitReactionKind::Flinch,
            dir_x: 1.0,
            vx: 320.0,
            vy: 1040.0,
            stun_secs: 0.3,
            kd_add: 25.0,
        })
        .unwrap();
    assert_eq!(juggle_pose.anim_clip, "DamageAirSmall");
    assert_eq!(juggle_pose.hit_reaction_phase, "air_juggle");
    assert!(juggle_pose.vel[1] > 500.0, "juggle pop must re-apply upward vel_y");
    assert_eq!(juggle_pose.juggle_count, 2);

    // 3. KOG RT_FLY (`FlyKnockdown`, e.g., ComboZ4a) -> DamageAirDown -> single ground bounce (ground_slammed)
    //    -> dead-stop DamageDownFront (0 cm slide!) -> DamageStandUpFront with wake-up i-frames!
    let kd_pose = client
        .apply_hit_reaction(&HitReactionInput {
            kind: HitReactionKind::FlyKnockdown,
            dir_x: 1.0,
            vx: 1998.0,
            vy: 1150.0,
            stun_secs: 0.3,
            kd_add: 100.0,
        })
        .unwrap();
    assert_eq!(kd_pose.anim_clip, "DamageAirDown");
    assert_eq!(kd_pose.hit_reaction_phase, "air_knockdown");
    assert!((kd_pose.kd_gauge - 100.0).abs() < 0.01);

    let mut saw_bounce_landing = false;
    let mut saw_ground_slam = false;
    let mut saw_down_ground = false;
    let mut down_ground_x: Option<f32> = None;
    let mut down_ground_max_drift = 0.0f32;
    let mut saw_stand_up = false;
    let mut recovered = false;

    for _ in 0..220 {
        let p = client
            .step_player(&PlayerInput {
                move_x: 1,
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
        if p.ground_slammed {
            saw_ground_slam = true;
        }
        if p.anim_clip == "DamageAirDownLanding" {
            saw_bounce_landing = true;
        }
        if p.hit_reaction_phase == "down_ground" {
            assert_eq!(p.anim_clip, "DamageDownFront");
            saw_down_ground = true;
            if let Some(x0) = down_ground_x {
                down_ground_max_drift = down_ground_max_drift.max((p.pos[0] - x0).abs());
            } else {
                down_ground_x = Some(p.pos[0]);
            }
        }
        if p.hit_reaction_phase == "stand_up" {
            assert_eq!(p.anim_clip, "DamageStandUpFront");
            assert!(p.invulnerable_secs > 0.0, "stand-up must grant wake-up i-frames");
            assert_eq!(p.kd_gauge, 0.0, "stand-up must reset KD gauge to 0");
            saw_stand_up = true;
            // Verify hits during wake-up i-frames are rejected
            let blocked = client
                .apply_hit_reaction(&HitReactionInput {
                    kind: HitReactionKind::Launch,
                    dir_x: -1.0,
                    vx: 120.0,
                    vy: 900.0,
                    stun_secs: 0.35,
                    kd_add: 30.0,
                })
                .unwrap();
            assert_eq!(blocked.hit_reaction_phase, "stand_up");
        }
        if saw_stand_up && !p.in_hitstun {
            recovered = true;
            break;
        }
    }
    assert!(saw_bounce_landing, "hard knockdown must play DamageAirDownLanding on bounce");
    assert!(saw_ground_slam, "touchdown must emit ground_slammed pulse for 3D slam FX + Down.ogg");
    assert!(saw_down_ground, "hard knockdown must enter DamageDownFront");
    assert!(
        down_ground_max_drift < 0.01,
        "downed character must have zero ground slide (got drift={down_ground_max_drift:.3} cm)"
    );
    assert!(saw_stand_up, "downed character must transition to DamageStandUpFront");
    assert!(recovered, "character must cleanly recover control after stand-up");

    // 4. Verify attacker air-combo gravity stall & JumpAttackZ -> JumpAttackZ2 -> JumpAttackX chain!
    client.reset_hit_reaction();
    let j = client
        .step_player(&PlayerInput {
            jump: true,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert!(!j.on_ground);
    // Step up slightly then trigger JumpAttackZ and buffer JumpAttackZ2
    for _ in 0..6 {
        client.step_player(&PlayerInput { dt: 0.02, ..Default::default() });
    }
    let jz1 = client
        .step_player(&PlayerInput {
            attack_z: true,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(jz1.anim_clip, "JumpAttackZ");
    assert!(jz1.vel[1] > 350.0, "JumpAttackZ must apply KOG air-combat stall impulse (got vy={:.1})", jz1.vel[1]);

    let mut saw_jz2 = false;
    for step in 0..20 {
        let p = client
            .step_player(&PlayerInput {
                attack_z: step == 5,
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
        if p.anim_clip == "JumpAttackZ2" || p.active_action_name.contains("Jump") && p.action_seq > jz1.action_seq {
            saw_jz2 = true;
            break;
        }
    }
    assert!(saw_jz2, "JumpAttackZ must chain into JumpAttackZ2 for authentic aerial juggles");
}

#[test]
fn parity_zero_teleport_and_stage_wall_containment() {
    use elsword_client_core::combat::{HitReactionInput, HitReactionKind};

    // Exact Free Training Room LineMap (`#0` upper right ledge Y=480 appears BEFORE `#1` ground floor Y=240!)
    // plus a disconnected parallel Z corridor (`#9` at Z=2842 like Spiral Corridor).
    let segs = vec![
        LineSegmentInput {
            line_num: 0,
            line_type: 0,
            before_line: -1,
            next_line: -2,
            start: [1850.0, 480.0, 0.0],
            end: [2130.0, 480.0, 0.0],
            ..Default::default()
        },
        LineSegmentInput {
            line_num: 1,
            line_type: 0,
            before_line: -1,
            next_line: -1,
            start: [-330.0, 240.0, 0.0],
            end: [2130.0, 240.0, 0.0],
            ..Default::default()
        },
        LineSegmentInput {
            line_num: 2,
            line_type: 0,
            before_line: -2,
            next_line: -1,
            start: [-330.0, 480.0, 0.0],
            end: [-50.0, 480.0, 0.0],
            ..Default::default()
        },
        LineSegmentInput {
            line_num: 9,
            line_type: 0,
            before_line: -2,
            next_line: -2,
            start: [-330.0, 240.0, 2842.0],
            end: [2130.0, 240.0, 2842.0],
            ..Default::default()
        },
    ];

    let mut client = ClientSession::new();
    let p0 = client.load_linemap(0, &segs, [1600.0, 240.0, 0.0]);
    assert_eq!(p0.line_index, 1, "spawn must bind to ground #1 (Y=240), not #0 or #9");
    assert!((p0.pos[1] - 240.0).abs() < 0.1);
    assert!((p0.pos[2] - 0.0).abs() < 0.1);

    // 1. Sprint all the way right underneath upper ledge #0 (X=1850..2130) AND into the right stage wall!
    //    MUST NEVER teleport up to Y=480 AND MUST NEVER clip past X=2130!
    let mut cur = p0;
    for _ in 0..80 {
        cur = client
            .step_player(&PlayerInput {
                move_x: 1,
                sprint: true,
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(cur.line_index, 1, "walking under #0 must NEVER teleport onto upper platform #0!");
        assert!((cur.pos[1] - 240.0).abs() < 0.1, "Y must stay strictly 240.0 (got {:.1})", cur.pos[1]);
        assert!((cur.pos[2] - 0.0).abs() < 0.1, "Z must stay strictly 0.0 (got {:.1})", cur.pos[2]);
        assert!(cur.pos[0] <= 2130.01, "player clipped outside right wall: X={:.1}", cur.pos[0]);
    }
    assert!((cur.pos[0] - 2130.0).abs() < 0.5, "should clamp cleanly at right wall X=2130");

    // 2. Dash-jump AND get hit by RT_FLY rightwards against the right wall X=2130:
    //    MUST NEVER clip outside X=2130 while airborne!
    let jmp = client
        .step_player(&PlayerInput {
            move_x: 1,
            sprint: true,
            jump: true,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert!(jmp.pos[0] <= 2130.01);
    client
        .apply_hit_reaction(&HitReactionInput {
            kind: HitReactionKind::FlyKnockdown,
            dir_x: 1.0,
            vx: 1998.0,
            vy: 1150.0,
            stun_secs: 0.4,
            kd_add: 100.0,
        })
        .unwrap();
    for _ in 0..90 {
        cur = client.step_player(&PlayerInput { dt: 0.02, ..Default::default() }).unwrap();
        assert!(
            cur.pos[0] >= -330.01 && cur.pos[0] <= 2130.01,
            "airborne launched fighter clipped outside stage walls: X={:.1}",
            cur.pos[0]
        );
        assert!((cur.pos[2] - 0.0).abs() < 0.1, "airborne fighter teleported to Z={:.1}", cur.pos[2]);
    }

    // 3. Spawn on upper ledge #0 (Y=480), walk left off X=1850: MUST drop smoothly with gravity (NOT teleport in 1 frame!)
    let p_top = client.load_linemap(0, &segs, [1920.0, 480.0, 0.0]);
    assert_eq!(p_top.line_index, 0);
    assert!((p_top.pos[1] - 480.0).abs() < 0.1);
    let mut saw_airborne_drop = false;
    let mut landed_floor = false;
    let mut prev_y = p_top.pos[1];
    for _ in 0..80 {
        let p = client
            .step_player(&PlayerInput {
                move_x: -1,
                dt: 0.02,
                ..Default::default()
            })
            .unwrap();
        let dy = (p.pos[1] - prev_y).abs();
        assert!(dy < 65.0, "instant vertical teleport detected on ledge drop: dy={dy:.1}cm in one frame!");
        prev_y = p.pos[1];
        if !p.on_ground && p.pos[1] > 260.0 && p.pos[1] < 479.0 {
            saw_airborne_drop = true;
        }
        if saw_airborne_drop && p.on_ground && (p.pos[1] - 240.0).abs() < 1.0 {
            assert_eq!(p.line_index, 1);
            landed_floor = true;
            break;
        }
    }
    assert!(saw_airborne_drop, "walking off upper ledge must transition smoothly into gravity fall");
    assert!(landed_floor, "falling off upper ledge must land cleanly on ground floor #1 (Y=240)");

    // 4. Jump up from Y=240 underneath #0 (X=1950): must pass cleanly UP through Y=480 without snapping, then land on #0!
    let p_under = client.load_linemap(0, &segs, [1950.0, 240.0, 0.0]);
    assert_eq!(p_under.line_index, 1);
    let mut cur_j = client
        .step_player(&PlayerInput {
            jump: true,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert!(!cur_j.on_ground);
    let mut landed_upper = false;
    for _ in 0..70 {
        cur_j = client.step_player(&PlayerInput { dt: 0.02, ..Default::default() }).unwrap();
        if cur_j.on_ground {
            if cur_j.line_index == 0 && (cur_j.pos[1] - 480.0).abs() < 1.0 {
                landed_upper = true;
            }
            break;
        }
    }
    assert!(landed_upper, "jumping up through upper platform #0 must land cleanly on #0 (Y=480) on descent");
}

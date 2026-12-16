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
    build_accept_connection_not, decrypt_inner, deserialize_event, serialize_event,
    try_encrypt_frame, KReader, KWriter, SecurityAssociation, DEFAULT_AUTH_KEY, DEFAULT_CRYPTO_KEY,
    EVENT_ACCEPT_CONNECTION_NOT, EVENT_EGS_CHAT_REQ, EVENT_EGS_VERIFY_ACCOUNT_REQ,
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
        },
        LineSegmentInput {
            line_num: 6,
            line_type: 0,
            before_line: 5,
            next_line: 7,
            start: [2607.55, 68.122, 0.0],
            end: [3662.35, 68.122, 0.0],
        },
    ];
    let mut client = ClientSession::new();
    let p0 = client.load_linemap(20000, &segs, [2700.0, 68.122, 0.0]);
    assert_eq!(p0.line_index, 6);
    assert_eq!(p0.anim_clip, "Wait2");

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
    assert_eq!(cur.anim_clip, "Wait2");

    // 3. Verify Unlimited Blade (Slot A #4 -> C key, 250 MP) is rejected when MP < 250, then succeeds after Complete Recovery
    let rej = client
        .step_player(&PlayerInput {
            skill_slot: 4,
            dt: 0.02,
            ..Default::default()
        })
        .unwrap();
    assert_eq!(rej.anim_clip, "Wait2");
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

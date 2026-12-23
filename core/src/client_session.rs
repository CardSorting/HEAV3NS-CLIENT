//! Stateless-transport KNC + CKTDNUDP + 2.5D LineMap browser client session core.
//!
//! Zero OS sockets, zero Tokio, zero DOM dependencies. Compiles identically to native Rust
//! (for integration/parity tests) and `wasm32-unknown-unknown` (for the browser runtime).

use serde::{Deserialize, Serialize};

use crate::combat::{
    CombatState, CombatStepOutput, HeroSkillProfileInput, HitReactionInput, HitReactionState,
    MAX_MP, SKILL_SLOT_COUNT,
};
use crate::domain::companion_nav::{
    LineSegment, WorldLineMapGraph, WorldSpawnPoint, LINE_TYPE_JUMP_UP_ABS, LINE_TYPE_JUMP_UP_REL,
    LINE_TYPE_POTAL,
};
use crate::domain::companion_physics::{CharacterPhysicsPriors, CompanionKinematics};
use crate::domain::rail_physics::{
    find_best_segment_3d, find_segment, has_drop_through_below, rail_forward_t_sign,
    rail_forward_tangent_xz, step_airborne_rail, step_grounded_rail,
};
use crate::knc_security::{
    decrypt_inner, deserialize_event, serialize_event, try_encrypt_frame, KReader, KWriter,
    SecurityAssociation, DEFAULT_AUTH_KEY, DEFAULT_CRYPTO_KEY, EVENT_ACCEPT_CONNECTION_NOT,
    EVENT_EGS_BATTLE_FIELD_JOIN_USER_LOAD_COMPLETE_NOT, EVENT_EGS_BATTLE_FIELD_NPC_LOAD_COMPLETE_REQ,
    EVENT_EGS_CHAT_ACK, EVENT_EGS_CHAT_NOT, EVENT_EGS_CHAT_REQ, EVENT_EGS_CONNECT_ACK,
    EVENT_EGS_CONNECT_REQ, EVENT_EGS_CREATE_UNIT_ACK, EVENT_EGS_CREATE_UNIT_REQ,
    EVENT_EGS_FIELD_LOADING_COMPLETE_ACK, EVENT_EGS_FIELD_LOADING_COMPLETE_REQ,
    EVENT_EGS_JOIN_BATTLE_FIELD_ACK, EVENT_EGS_JOIN_BATTLE_FIELD_REQ,
    EVENT_EGS_MY_UNIT_AND_INVENTORY_INFO_LIST_ACK, EVENT_EGS_MY_UNIT_AND_INVENTORY_INFO_LIST_REQ,
    EVENT_EGS_SELECT_UNIT_1_NOT, EVENT_EGS_SELECT_UNIT_4_NOT, EVENT_EGS_SELECT_UNIT_ACK,
    EVENT_EGS_SELECT_UNIT_REQ, EVENT_EGS_STATE_CHANGE_FIELD_ACK, EVENT_EGS_STATE_CHANGE_FIELD_REQ,
    EVENT_EGS_UPDATE_BATTLE_FIELD_USER_POS_NOT, EVENT_EGS_VERIFY_ACCOUNT_ACK,
    EVENT_EGS_VERIFY_ACCOUNT_REQ, EVENT_HEART_BEAT,
};
use crate::udp_relay::combat_sync_decoder::{
    decode_0x16_inner_frame, f16_bits_to_f32, CombatSyncSubGroup,
};
use crate::udp_relay::combat_sync_encoder::{CompanionSyncSnapshot, UserSyncDeltaEncoder};
use crate::udp_relay::protocol::{
    UDP_OP_COMBAT_SYNC_BATCH, UDP_OP_NAT_ECHO_ACK, UDP_OP_NAT_ECHO_REQ, UDP_OP_RELAY_BROADCAST,
    UDP_OP_RELAY_CONNECT_ACK, UDP_OP_RELAY_CONNECT_REQ, UDP_OP_RELAY_SET_PEERS_ACK,
    UDP_OP_RELAY_SET_PEERS_REQ,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnitSummary {
    pub owner_user_uid: i64,
    pub unit_uid: i64,
    pub unit_class: u8,
    pub nickname: String,
    pub ed: i32,
    pub level: u8,
    pub exp: i32,
    pub base_hp: i32,
    pub total_hp: i32,
    pub last_map_id: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum ServerEvent {
    AcceptConnection {
        spi: u16,
    },
    ConnectAck {
        ok: i32,
        udp_port: i32,
    },
    VerifyAccountAck {
        ok: i32,
        user_uid: i64,
    },
    UnitList {
        ok: i32,
        max_slots: i32,
        units: Vec<UnitSummary>,
    },
    CreateUnitAck {
        ok: i32,
        owner_uid: i64,
        unit_uid: i64,
    },
    SelectUnitInfo {
        ok: i32,
        unit: UnitSummary,
    },
    SelectUnitPlayStatus {
        ok: i32,
    },
    SelectUnitAck {
        ok: i32,
    },
    StateChangeFieldAck {
        ok: i32,
    },
    FieldLoadingCompleteAck {
        ok: i32,
    },
    ChatAck {
        ok: i32,
    },
    ChatNot {
        packet_type: u8,
        sender_uid: i64,
        sender_nick: String,
        receiver_nick: String,
        receiver_uid: i64,
        chat_type: u8,
        message: String,
    },
    JoinBattleFieldAck {
        ok: i32,
    },
    OtherEvent {
        event_id: u16,
        payload_len: usize,
    },
    ProtocolError {
        reason: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "cmd")]
pub enum ClientTcpCommand {
    Heartbeat,
    EgsConnect,
    VerifyAccount {
        username: String,
        password: String,
        uid_hint: i64,
    },
    ListUnits,
    CreateUnit {
        nickname: String,
        unit_class: i32,
    },
    SelectUnit {
        unit_uid: i64,
    },
    EnterVillage {
        map_id: i32,
    },
    FieldLoadingComplete,
    SendChat {
        packet_type: u8,
        chat_type: u8,
        receiver_uid: i64,
        receiver_nick: String,
        message: String,
    },
    JoinBattleField {
        field_id: i32,
    },
    BattleFieldLoadComplete,
    BattleFieldPos {
        x: f32,
        y: f32,
        z: f32,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "cmd")]
pub enum ClientUdpCommand {
    NatEcho {
        user_uid: i64,
    },
    RelayConnect {
        unit_uid: i64,
        seq: u32,
        ts: u32,
    },
    SetPeers {
        unit_uid: i64,
        seq: u32,
        peers: Vec<i64>,
    },
    BroadcastPose {
        unit_uid: i64,
        now_state: u8,
        sub_state: u8,
        pos: [f32; 3],
        line_index: u16,
        hp: f32,
        mp: f32,
        is_right: bool,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum UdpEvent {
    NatEchoAck { port: u16 },
    RelayConnectAck { unit_uid: i64, seq: u32 },
    SetPeersAck { unit_uid: i64, seq: u32 },
    RemoteUserPose {
        unit_uid: i64,
        now_state: Option<u8>,
        pos_x: Option<f32>,
        pos_y: Option<f32>,
        pos_z: Option<f32>,
        line_index: Option<u16>,
        hp: Option<f32>,
        mp: Option<f32>,
        is_right: Option<bool>,
    },
    RemoteNpcSync {
        npc_uid: i32,
        pos: [f32; 3],
        hp: f32,
        now_state: u8,
    },
    OtherUdp {
        opcode: u8,
        len: usize,
    },
}

fn default_true() -> bool {
    true
}

fn default_neg_one() -> i32 {
    -1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LineSegmentInput {
    pub line_num: u16,
    pub line_type: u8,
    pub before_line: i32,
    pub next_line: i32,
    pub start: [f32; 3],
    pub end: [f32; 3],
    #[serde(default)]
    pub line_set: i32,
    #[serde(default = "default_true")]
    pub can_down: bool,
    #[serde(default = "default_neg_one")]
    pub teleport_line: i32,
    #[serde(default)]
    pub potal_group: i32,
    #[serde(default)]
    pub jump_speed_x: f32,
    #[serde(default)]
    pub jump_speed_y: f32,
}

impl Default for LineSegmentInput {
    fn default() -> Self {
        Self {
            line_num: 0,
            line_type: 0,
            before_line: -1,
            next_line: -1,
            start: [0.0; 3],
            end: [0.0; 3],
            line_set: 0,
            can_down: true,
            teleport_line: -1,
            potal_group: 0,
            jump_speed_x: 0.0,
            jump_speed_y: 0.0,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PlayerInput {
    pub move_x: i8, // -1 left, 0 idle, +1 right
    pub sprint: bool,
    pub jump: bool,
    pub dt: f32,
    #[serde(default)]
    pub drop_down: bool, // Drop through upper `can_down` platform (ArrowDown + Jump / double-tap Down)
    #[serde(default)]
    pub attack_z: bool,
    #[serde(default)]
    pub attack_x: bool,
    #[serde(default)]
    pub skill_slot: u8, // 0 = none, 1..4 = Slot A (A/S/D/C), 5..8 = Slot B (Q/W/E/R)
    #[serde(default)]
    pub awake: bool, // Left Ctrl Awakening
    #[serde(default)]
    pub refill_mp: bool,
    #[serde(default)]
    pub mp_delta: f32, // MP restored by consumable QuickSlot potion
    #[serde(default)]
    pub root_motion_dx: f32, // per-frame Bip01.x delta (Elsword cm) along facing direction
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlayerPose {
    pub pos: [f32; 3],
    pub vel: [f32; 3],
    pub line_index: u16,
    pub on_ground: bool,
    pub is_right: bool,
    pub anim_clip: String,
    pub anim_time: f32,
    pub anim_speed: f32,
    pub anim_loop: bool,
    pub action_seq: u32,
    pub tangent: [f32; 3],
    pub udp_state: u8,
    pub mp: f32,
    pub max_mp: f32,
    pub cooldowns: [f32; SKILL_SLOT_COUNT],
    pub awakened_secs: f32,
    pub armageddon_secs: f32,
    pub armageddon_max_secs: f32,
    pub attack_active: bool,
    pub hit_window_index: u8,
    pub hit_triggered: bool,
    pub hit_count: u32,
    pub camera_shake: f32,
    pub active_action_name: String,
    pub is_special_active: bool,
    pub activation_notice: String,
    pub in_hitstun: bool,
    pub hit_reaction_phase: String,
    pub invulnerable_secs: f32,
    pub kd_gauge: f32,
    pub juggle_count: u8,
    pub ground_slammed: bool,
}

pub struct ClientSession {
    sa0: SecurityAssociation,
    session_sa: Option<SecurityAssociation>,
    rx_buf: Vec<u8>,
    udp_encoder: UserSyncDeltaEncoder,
    udp_frame_seq: u32,
    world_graph: Option<WorldLineMapGraph>,
    phys: CharacterPhysicsPriors,
    kin: Option<CompanionKinematics>,
    combat: CombatState,
    hit_reaction: HitReactionState,
    portal_cooldown: f32,
}

impl Default for ClientSession {
    fn default() -> Self {
        Self::new()
    }
}

impl ClientSession {
    pub fn new() -> Self {
        Self {
            sa0: SecurityAssociation {
                spi: 0,
                auth_key: DEFAULT_AUTH_KEY,
                crypto_key: DEFAULT_CRYPTO_KEY,
                send_seq: 0,
            },
            session_sa: None,
            rx_buf: Vec::with_capacity(8192),
            udp_encoder: UserSyncDeltaEncoder::default(),
            udp_frame_seq: 0,
            world_graph: None,
            phys: CharacterPhysicsPriors::default(),
            kin: None,
            combat: CombatState::new(),
            hit_reaction: HitReactionState::new(),
            portal_cooldown: 0.0,
        }
    }

    pub fn has_session_keys(&self) -> bool {
        self.session_sa.is_some()
    }

    /// Resets KNC/UDP networking state for a fresh connection while preserving loaded LineMap & kinematics.
    pub fn reset_network(&mut self) {
        self.sa0.send_seq = 0;
        self.session_sa = None;
        self.rx_buf.clear();
        self.udp_encoder = UserSyncDeltaEncoder::default();
        self.udp_frame_seq = 0;
    }

    /// Feeds incoming raw bytes from the TCP WebSocket tunnel and returns all decoded events.
    pub fn feed_tcp_bytes(&mut self, bytes: &[u8]) -> Vec<ServerEvent> {
        self.rx_buf.extend_from_slice(bytes);
        let mut out = Vec::new();
        while self.rx_buf.len() >= 2 {
            let total_len = u16::from_le_bytes([self.rx_buf[0], self.rx_buf[1]]) as usize;
            if !(26..=65_535).contains(&total_len) {
                self.rx_buf.clear();
                out.push(ServerEvent::ProtocolError {
                    reason: format!("invalid KNC frame length: {total_len}"),
                });
                break;
            }
            if self.rx_buf.len() < total_len {
                break;
            }
            let frame: Vec<u8> = self.rx_buf.drain(..total_len).collect();
            let inner = &frame[2..];
            let spi = u16::from_le_bytes([inner[0], inner[1]]);
            let Some((_rx_spi, _seq, plain)) =
                decrypt_inner(inner, &self.sa0, self.session_sa.as_ref())
            else {
                out.push(ServerEvent::ProtocolError {
                    reason: format!("KNC frame decrypt/HMAC failed (spi={spi}, len={total_len})"),
                });
                continue;
            };
            let Some((event_id, payload)) = deserialize_event(&plain) else {
                out.push(ServerEvent::ProtocolError {
                    reason: "KEvent deserialize failed".to_string(),
                });
                continue;
            };
            out.push(self.decode_event(event_id, &payload));
        }
        out
    }

    fn decode_event(&mut self, event_id: u16, payload: &[u8]) -> ServerEvent {
        match event_id {
            EVENT_ACCEPT_CONNECTION_NOT => {
                let mut r = KReader::new(payload);
                let spi = r.read_u16().unwrap_or(1);
                let auth_len = r.read_u32().unwrap_or(0) as usize;
                let auth = r.read_bytes(auth_len).unwrap_or_default();
                let crypto_len = r.read_u32().unwrap_or(0) as usize;
                let crypto = r.read_bytes(crypto_len).unwrap_or_default();
                if auth.len() == 8 && crypto.len() == 8 {
                    let mut auth_key = [0u8; 8];
                    let mut crypto_key = [0u8; 8];
                    auth_key.copy_from_slice(auth);
                    crypto_key.copy_from_slice(crypto);
                    self.session_sa = Some(SecurityAssociation {
                        spi,
                        auth_key,
                        crypto_key,
                        send_seq: 0,
                    });
                    ServerEvent::AcceptConnection { spi }
                } else {
                    ServerEvent::ProtocolError {
                        reason: "malformed EVENT_ACCEPT_CONNECTION_NOT keys".to_string(),
                    }
                }
            }
            EVENT_EGS_CONNECT_ACK => {
                let mut r = KReader::new(payload);
                ServerEvent::ConnectAck {
                    ok: r.read_i32().unwrap_or(-1),
                    udp_port: r.read_i32().unwrap_or(9401),
                }
            }
            EVENT_EGS_VERIFY_ACCOUNT_ACK => {
                let mut r = KReader::new(payload);
                ServerEvent::VerifyAccountAck {
                    ok: r.read_i32().unwrap_or(-1),
                    user_uid: r.read_i64().unwrap_or(0),
                }
            }
            EVENT_EGS_MY_UNIT_AND_INVENTORY_INFO_LIST_ACK => {
                let mut r = KReader::new(payload);
                let ok = r.read_i32().unwrap_or(-1);
                let max_slots = r.read_i32().unwrap_or(8);
                let count = r.read_u32().unwrap_or(0) as usize;
                let mut units = Vec::with_capacity(count.min(32));
                if count > 0 {
                    // Parse first unit prefix directly (full multi-unit skip requires equip/skill maps;
                    // Phase 1 accounts have 1-2 characters and we parse the full prefix cleanly).
                    if let Some(u) = parse_kunit_info_prefix(&mut r) {
                        units.push(u);
                    }
                }
                ServerEvent::UnitList {
                    ok,
                    max_slots,
                    units,
                }
            }
            EVENT_EGS_CREATE_UNIT_ACK => {
                let mut r = KReader::new(payload);
                ServerEvent::CreateUnitAck {
                    ok: r.read_i32().unwrap_or(-1),
                    owner_uid: r.read_i64().unwrap_or(0),
                    unit_uid: r.read_i64().unwrap_or(0),
                }
            }
            EVENT_EGS_SELECT_UNIT_1_NOT => {
                let mut r = KReader::new(payload);
                let ok = r.read_i32().unwrap_or(-1);
                if let Some(unit) = parse_kunit_info_prefix(&mut r) {
                    self.udp_encoder = UserSyncDeltaEncoder::default();
                    ServerEvent::SelectUnitInfo { ok, unit }
                } else {
                    ServerEvent::ProtocolError {
                        reason: "failed to parse KUnitInfo in 0x002a".to_string(),
                    }
                }
            }
            EVENT_EGS_SELECT_UNIT_4_NOT => {
                let mut r = KReader::new(payload);
                ServerEvent::SelectUnitPlayStatus {
                    ok: r.read_i32().unwrap_or(-1),
                }
            }
            EVENT_EGS_SELECT_UNIT_ACK => {
                let mut r = KReader::new(payload);
                ServerEvent::SelectUnitAck {
                    ok: r.read_i32().unwrap_or(-1),
                }
            }
            EVENT_EGS_STATE_CHANGE_FIELD_ACK => {
                let mut r = KReader::new(payload);
                ServerEvent::StateChangeFieldAck {
                    ok: r.read_i32().unwrap_or(-1),
                }
            }
            EVENT_EGS_FIELD_LOADING_COMPLETE_ACK => {
                let mut r = KReader::new(payload);
                ServerEvent::FieldLoadingCompleteAck {
                    ok: r.read_i32().unwrap_or(-1),
                }
            }
            EVENT_EGS_CHAT_ACK => {
                let mut r = KReader::new(payload);
                ServerEvent::ChatAck {
                    ok: r.read_i32().unwrap_or(-1),
                }
            }
            EVENT_EGS_CHAT_NOT => {
                let mut r = KReader::new(payload);
                ServerEvent::ChatNot {
                    packet_type: r.read_u8().unwrap_or(0),
                    sender_uid: r.read_i64().unwrap_or(0),
                    sender_nick: r.read_wstring().unwrap_or_default(),
                    receiver_nick: r.read_wstring().unwrap_or_default(),
                    receiver_uid: r.read_i64().unwrap_or(0),
                    chat_type: r.read_u8().unwrap_or(0),
                    message: r.read_wstring().unwrap_or_default(),
                }
            }
            EVENT_EGS_JOIN_BATTLE_FIELD_ACK => {
                let mut r = KReader::new(payload);
                ServerEvent::JoinBattleFieldAck {
                    ok: r.read_i32().unwrap_or(-1),
                }
            }
            _ => ServerEvent::OtherEvent {
                event_id,
                payload_len: payload.len(),
            },
        }
    }

    /// Encodes and encrypts a client command into a ready-to-send KNC wire frame.
    pub fn build_tcp_command(
        &mut self,
        cmd: &ClientTcpCommand,
        iv: [u8; 8],
    ) -> Result<Vec<u8>, &'static str> {
        let sa = self.session_sa.as_mut().ok_or("session SA not established")?;
        let (event_id, payload) = match cmd {
            ClientTcpCommand::Heartbeat => (EVENT_HEART_BEAT, Vec::new()),
            ClientTcpCommand::EgsConnect => {
                let mut w = KWriter::default();
                w.write_i32(0);
                (EVENT_EGS_CONNECT_REQ, w.buf)
            }
            ClientTcpCommand::VerifyAccount {
                username,
                password,
                uid_hint,
            } => {
                let mut w = KWriter::default();
                w.write_bool(false);
                w.write_wstring(username);
                w.write_wstring(password);
                w.write_i64(*uid_hint);
                (EVENT_EGS_VERIFY_ACCOUNT_REQ, w.buf)
            }
            ClientTcpCommand::ListUnits => (EVENT_EGS_MY_UNIT_AND_INVENTORY_INFO_LIST_REQ, Vec::new()),
            ClientTcpCommand::CreateUnit {
                nickname,
                unit_class,
            } => {
                let mut w = KWriter::default();
                w.write_wstring(nickname);
                w.write_i32(*unit_class);
                (EVENT_EGS_CREATE_UNIT_REQ, w.buf)
            }
            ClientTcpCommand::SelectUnit { unit_uid } => {
                let mut w = KWriter::default();
                w.write_i64(*unit_uid);
                (EVENT_EGS_SELECT_UNIT_REQ, w.buf)
            }
            ClientTcpCommand::EnterVillage { map_id } => {
                let mut w = KWriter::default();
                w.write_i32(*map_id);
                (EVENT_EGS_STATE_CHANGE_FIELD_REQ, w.buf)
            }
            ClientTcpCommand::FieldLoadingComplete => {
                (EVENT_EGS_FIELD_LOADING_COMPLETE_REQ, Vec::new())
            }
            ClientTcpCommand::SendChat {
                packet_type,
                chat_type,
                receiver_uid,
                receiver_nick,
                message,
            } => {
                let mut w = KWriter::default();
                w.write_u8(*packet_type);
                w.write_u8(*chat_type);
                w.write_i64(*receiver_uid);
                w.write_wstring(receiver_nick);
                w.write_wstring(message);
                (EVENT_EGS_CHAT_REQ, w.buf)
            }
            ClientTcpCommand::JoinBattleField { field_id } => {
                let mut w = KWriter::default();
                w.write_i32(*field_id);
                (EVENT_EGS_JOIN_BATTLE_FIELD_REQ, w.buf)
            }
            ClientTcpCommand::BattleFieldLoadComplete => {
                (EVENT_EGS_BATTLE_FIELD_JOIN_USER_LOAD_COMPLETE_NOT, Vec::new())
            }
            ClientTcpCommand::BattleFieldPos { x, y, z } => {
                let mut w = KWriter::default();
                w.write_f32(*x);
                w.write_f32(*y);
                w.write_f32(*z);
                (EVENT_EGS_UPDATE_BATTLE_FIELD_USER_POS_NOT, w.buf)
            }
        };
        let plain = serialize_event(event_id, &payload);
        try_encrypt_frame(sa, iv, &plain)
    }

    pub fn build_battlefield_npc_load_complete_req(
        &mut self,
        iv: [u8; 8],
    ) -> Result<Vec<u8>, &'static str> {
        let sa = self.session_sa.as_mut().ok_or("session SA not established")?;
        let plain = serialize_event(EVENT_EGS_BATTLE_FIELD_NPC_LOAD_COMPLETE_REQ, &[]);
        try_encrypt_frame(sa, iv, &plain)
    }

    /// Encodes a client `CKTDNUDP` datagram for the UDP WebSocket tunnel.
    pub fn build_udp_command(&mut self, cmd: &ClientUdpCommand) -> Vec<u8> {
        match cmd {
            ClientUdpCommand::NatEcho { user_uid } => {
                let mut out = Vec::with_capacity(15);
                out.push(UDP_OP_NAT_ECHO_REQ);
                out.extend_from_slice(&user_uid.to_le_bytes());
                out.extend_from_slice(&[127, 0, 0, 1]);
                out.extend_from_slice(&9401u16.to_le_bytes());
                out
            }
            ClientUdpCommand::RelayConnect { unit_uid, seq, ts } => {
                let mut out = Vec::with_capacity(17);
                out.push(UDP_OP_RELAY_CONNECT_REQ);
                out.extend_from_slice(&unit_uid.to_le_bytes());
                out.extend_from_slice(&seq.to_le_bytes());
                out.extend_from_slice(&ts.to_le_bytes());
                out
            }
            ClientUdpCommand::SetPeers {
                unit_uid,
                seq,
                peers,
            } => {
                let mut out = Vec::with_capacity(13 + peers.len() * 8);
                out.push(UDP_OP_RELAY_SET_PEERS_REQ);
                out.extend_from_slice(&unit_uid.to_le_bytes());
                out.extend_from_slice(&seq.to_le_bytes());
                for p in peers {
                    out.extend_from_slice(&p.to_le_bytes());
                }
                out
            }
            ClientUdpCommand::BroadcastPose {
                unit_uid,
                now_state,
                sub_state,
                pos,
                line_index,
                hp,
                mp,
                is_right,
            } => {
                self.udp_frame_seq = self.udp_frame_seq.wrapping_add(1);
                let snap = CompanionSyncSnapshot {
                    now_state: *now_state,
                    sub_state: *sub_state,
                    state_change_num: (self.udp_frame_seq & 0xff) as u8,
                    pos_x_rel: pos[0],
                    pos_y: pos[1],
                    pos_z_rel: pos[2],
                    last_touch_line_index: (*line_index).min(u8::MAX as u16) as u8,
                    now_hp: *hp,
                    now_mp: *mp,
                    is_right: *is_right,
                    hyper_mode_count: 0,
                    force_state_change: false,
                    random_seed: 0,
                    facing_bitmask: 0,
                };
                let inner = self
                    .udp_encoder
                    .encode_batch(*unit_uid, &[snap])
                    .unwrap_or_default();
                let mut out = Vec::with_capacity(10 + inner.len());
                out.push(UDP_OP_RELAY_BROADCAST);
                out.push(UDP_OP_COMBAT_SYNC_BATCH);
                out.extend_from_slice(&unit_uid.to_le_bytes());
                // `inner` already starts with 0x16; relay strips outer 10B and delivers [inner_op][payload]
                out.extend_from_slice(inner.get(1..).unwrap_or(&[]));
                out
            }
        }
    }

    /// Decodes an incoming `CKTDNUDP` datagram received from the UDP WebSocket tunnel.
    pub fn feed_udp_datagram(&self, data: &[u8]) -> Vec<UdpEvent> {
        let Some(&op) = data.first() else {
            return Vec::new();
        };
        match op {
            UDP_OP_NAT_ECHO_ACK if data.len() >= 9 => {
                let port = u16::from_le_bytes([data[7], data[8]]);
                vec![UdpEvent::NatEchoAck { port }]
            }
            UDP_OP_RELAY_CONNECT_ACK if data.len() >= 13 => {
                let unit_uid = i64::from_le_bytes(data[1..9].try_into().unwrap());
                let seq = u32::from_le_bytes(data[9..13].try_into().unwrap());
                vec![UdpEvent::RelayConnectAck { unit_uid, seq }]
            }
            UDP_OP_RELAY_SET_PEERS_ACK if data.len() >= 13 => {
                let unit_uid = i64::from_le_bytes(data[1..9].try_into().unwrap());
                let seq = u32::from_le_bytes(data[9..13].try_into().unwrap());
                vec![UdpEvent::SetPeersAck { unit_uid, seq }]
            }
            UDP_OP_COMBAT_SYNC_BATCH => {
                let Ok(batch) = decode_0x16_inner_frame(data) else {
                    return vec![UdpEvent::OtherUdp {
                        opcode: op,
                        len: data.len(),
                    }];
                };
                let mut out = Vec::new();
                for block in batch.blocks {
                    for group in block.sub_groups {
                        match group {
                            CombatSyncSubGroup::UserSync { items } => {
                                for u in items {
                                    out.push(UdpEvent::RemoteUserPose {
                                        unit_uid: batch.sender_unit_uid,
                                        now_state: u.now_state,
                                        pos_x: u.pos_x_rel_f16.map(f16_bits_to_f32),
                                        pos_y: u.pos_y,
                                        pos_z: u.pos_z_rel_f16.map(f16_bits_to_f32),
                                        line_index: u.last_touch_line_index.map(u16::from),
                                        hp: u.now_hp,
                                        mp: u.now_mp,
                                        is_right: u.flags.map(|f| f.is_right),
                                    });
                                }
                            }
                            CombatSyncSubGroup::NpcFullSync { items } => {
                                for n in items {
                                    out.push(UdpEvent::RemoteNpcSync {
                                        npc_uid: n.npc_uid,
                                        pos: [
                                            f16_bits_to_f32(n.pos_x_rel_f16),
                                            f16_bits_to_f32(n.pos_y_rel_f16),
                                            f16_bits_to_f32(n.pos_z_rel_f16),
                                        ],
                                        hp: n.now_hp,
                                        now_state: n.now_state,
                                    });
                                }
                            }
                            _ => {}
                        }
                    }
                }
                out
            }
            _ => vec![UdpEvent::OtherUdp {
                opcode: op,
                len: data.len(),
            }],
        }
    }

    /// Initializes the pure-domain 2.5D LineMap rail graph and places the player at `spawn_pos`.
    pub fn load_linemap(
        &mut self,
        world_id: i32,
        segments: &[LineSegmentInput],
        spawn_pos: [f32; 3],
    ) -> PlayerPose {
        let converted: Vec<LineSegment> = segments
            .iter()
            .map(|s| LineSegment {
                line_num: s.line_num,
                line_type: s.line_type,
                enabled: true,
                before_line: s.before_line,
                next_line: s.next_line,
                line_set: s.line_set,
                potal_group: s.potal_group,
                start: s.start,
                end: s.end,
                teleport_line: s.teleport_line,
                jump_speed_x: s.jump_speed_x,
                jump_speed_y: s.jump_speed_y,
                can_down: s.can_down,
                can_pass: true,
            })
            .collect();
        let graph = WorldLineMapGraph::from_segments(world_id, converted, self.phys.max_jump_reach());
        let (start_line, snapped_spawn) = find_best_segment_3d(&graph, spawn_pos);
        let spawn = WorldSpawnPoint {
            world_id,
            spawn_idx: 0,
            pos: snapped_spawn,
            is_right: true,
            line_index: start_line as i32,
        };
        let kin = CompanionKinematics::at_spawn(&spawn);
        self.hit_reaction.reset();
        self.portal_cooldown = 0.0;
        let idle_combat = CombatStepOutput {
            attack_active: false,
            hit_window_index: 0,
            camera_shake: 0.0,
            notice: String::new(),
            hit_triggered: false,
            speed_impulse_x: 0.0,
            speed_impulse_y: None,
            use_root_motion: true,
        };
        let pose = self.pose_from_kin(&graph, &kin, false, false, &idle_combat);
        self.world_graph = Some(graph);
        self.kin = Some(kin);
        pose
    }

    /// Configures active hero's 8-slot skill MP costs, cooldowns, and real KAC durations.
    pub fn set_hero_skills(&mut self, profile: HeroSkillProfileInput) {
        self.combat.set_hero_skills(profile);
    }

    /// Resets active hit-reaction, KD gauge, juggle counter, and wake-up invulnerability.
    pub fn reset_hit_reaction(&mut self) {
        self.hit_reaction.reset();
    }

    /// Applies an authoritative 2.5D hit reaction (flinch, heavy, launch, air juggle, or knockdown)
    /// to the player, interrupting active attacks and initializing ballistic kinematics.
    pub fn apply_hit_reaction(&mut self, input: &HitReactionInput) -> Option<PlayerPose> {
        let graph = self.world_graph.as_ref()?;
        let kin = self.kin.as_mut()?;
        let cur_seg = find_segment(graph, kin.line_index)
            .or_else(|| graph.segments.first())?;
        let [tx, tz] = rail_forward_tangent_xz(graph, cur_seg);

        self.hit_reaction.apply(input, kin, &mut self.combat, tx, tz);
        let kin_copy = *kin;
        let idle_combat = CombatStepOutput {
            attack_active: false,
            hit_window_index: 0,
            camera_shake: 0.0,
            notice: String::new(),
            hit_triggered: false,
            speed_impulse_x: 0.0,
            speed_impulse_y: None,
            use_root_motion: false,
        };
        Some(self.pose_from_kin(graph, &kin_copy, false, false, &idle_combat))
    }

    /// Steps player 2.5D LineMap physics & Elsword Swordman combat/skill state for one frame.
    pub fn step_player(&mut self, input: &PlayerInput) -> Option<PlayerPose> {
        let graph = self.world_graph.as_ref()?;
        let kin = self.kin.as_mut()?;
        let dt = input.dt.clamp(0.001, 0.05);
        if self.portal_cooldown > 0.0 {
            self.portal_cooldown = (self.portal_cooldown - dt).max(0.0);
        }

        let cur_seg = find_segment(graph, kin.line_index)
            .or_else(|| graph.segments.first())?;
        let [tx, tz] = rail_forward_tangent_xz(graph, cur_seg);

        if self.hit_reaction.step(dt, kin, graph, tx, tz) {
            // Player is in authoritative hitstun / aerial launch / juggle / knockdown / standup:
            // lock out all locomotion, jump, and attack inputs while still decaying cooldowns & buffs.
            let combat_out = self.combat.step(
                dt,
                kin.on_ground,
                false,
                false,
                false,
                0,
                false,
                input.refill_mp,
                input.mp_delta,
            );
            let kin_copy = *kin;
            return Some(self.pose_from_kin(graph, &kin_copy, false, false, &combat_out));
        }

        let moving = input.move_x != 0;
        let was_dashing = moving && input.sprint && kin.on_ground;

        // Allow facing flip before starting a fresh attack/skill (locked once an attack/skill is in progress)
        if self.combat.active.is_none() {
            if input.move_x > 0 {
                kin.is_right = true;
            } else if input.move_x < 0 {
                kin.is_right = false;
            }
        }

        let combat_out = self.combat.step(
            dt,
            kin.on_ground,
            was_dashing,
            input.attack_z,
            input.attack_x,
            input.skill_slot,
            input.awake,
            input.refill_mp,
            input.mp_delta,
        );

        let in_ground_combat = self
            .combat
            .active
            .map(|a| !a.spec().air_only)
            .unwrap_or(false);

        if !in_ground_combat && kin.on_ground {
            if input.drop_down && has_drop_through_below(graph, kin.line_index, kin.pos) {
                // Authentic Elsword upper-platform drop-through (`CAN_DOWN = TRUE`)
                kin.pos[1] -= 22.0;
                kin.vel_y = -180.0;
                kin.on_ground = false;
            } else if input.jump {
                let dir = [tx * (input.move_x as f32), tz * (input.move_x as f32)];
                kin.trigger_jump(&self.phys, input.sprint, dir);
            }
        }

        // Authentic KOG Lua `SPEED_TIME` vertical launch impulse (e.g. Blazing Heart aerial recoil hop)
        if let Some(vy) = combat_out.speed_impulse_y {
            if vy > 10.0 {
                kin.vel_y = vy;
                kin.on_ground = false;
            }
        }

        if kin.on_ground {
            let signed_ds = if in_ground_combat {
                let face_sign = if kin.is_right { 1.0 } else { -1.0 };
                let rm = if combat_out.use_root_motion {
                    input.root_motion_dx.clamp(-150.0, 150.0)
                } else {
                    0.0
                };
                let speed_dx = (combat_out.speed_impulse_x * dt).clamp(-150.0, 150.0);
                (rm + speed_dx).clamp(-150.0, 150.0) * face_sign
            } else {
                let speed = if !moving {
                    0.0
                } else if input.sprint {
                    self.phys.run_speed
                } else {
                    self.phys.walk_speed
                };
                speed * (input.move_x as f32) * dt
            };

            if signed_ds.abs() > 1e-4 {
                let gres = step_grounded_rail(graph, kin.line_index, kin.pos, signed_ds);
                kin.line_index = gres.line_index;
                kin.pos = gres.pos;
                if gres.hit_wall {
                    kin.vel_x = 0.0;
                    kin.vel_z = 0.0;
                    kin.vel_y = 0.0;
                } else if gres.stepped_off_ledge {
                    // Natural gravity drop off open elevated ledge (zero instant floor teleport!)
                    let spd = (signed_ds / dt).clamp(-self.phys.run_speed, self.phys.run_speed);
                    kin.vel_x = gres.tangent_xz[0] * spd * 0.72;
                    kin.vel_z = gres.tangent_xz[1] * spd * 0.72;
                    kin.vel_y = -40.0;
                    kin.on_ground = false;
                } else {
                    let spd = signed_ds / dt;
                    kin.vel_x = gres.tangent_xz[0] * spd;
                    kin.vel_z = gres.tangent_xz[1] * spd;
                    kin.vel_y = 0.0;
                }
            } else {
                kin.vel_x = 0.0;
                kin.vel_z = 0.0;
                kin.vel_y = 0.0;
            }

            // Authentic KOG `LT_POTAL` warp & `LT_JUMP_UP_REL/ABS` spring jump pads
            if kin.on_ground && self.portal_cooldown <= 0.0 {
                if let Some(pseg) = find_segment(graph, kin.line_index) {
                    if pseg.line_type == LINE_TYPE_POTAL && pseg.teleport_line >= 0 {
                        if let Some(dst) = find_segment(graph, pseg.teleport_line as u16) {
                            kin.line_index = dst.line_num;
                            kin.pos = dst.midpoint();
                            kin.vel_x = 0.0;
                            kin.vel_z = 0.0;
                            kin.vel_y = 0.0;
                            self.portal_cooldown = 1.0;
                        }
                    } else if matches!(
                        pseg.line_type,
                        LINE_TYPE_JUMP_UP_REL | LINE_TYPE_JUMP_UP_ABS
                    ) {
                        let [ptx, ptz] = rail_forward_tangent_xz(graph, pseg);
                        let jvy = if pseg.jump_speed_y > 100.0 {
                            pseg.jump_speed_y
                        } else {
                            2150.0
                        };
                        let jvx = if pseg.jump_speed_x.abs() > 1.0 {
                            pseg.jump_speed_x
                        } else {
                            320.0
                        };
                        kin.vel_x = ptx * jvx;
                        kin.vel_z = ptz * jvx;
                        kin.vel_y = jvy;
                        kin.on_ground = false;
                        self.portal_cooldown = 0.35;
                    }
                }
            }
        } else {
            // Air control + authentic KOG `SPEED_TIME` aerial recoil/dash + G_ACCEL = 4000, MAX_G_SPEED = -2000
            if combat_out.speed_impulse_x.abs() > 1.0 {
                let face_sign = if kin.is_right { 1.0 } else { -1.0 };
                kin.vel_x = tx * combat_out.speed_impulse_x * face_sign;
                kin.vel_z = tz * combat_out.speed_impulse_x * face_sign;
            } else if moving {
                let speed = if input.sprint {
                    self.phys.run_speed * 0.9
                } else {
                    self.phys.walk_speed * 0.85
                };
                kin.vel_x = tx * speed * (input.move_x as f32);
                kin.vel_z = tz * speed * (input.move_x as f32);
            }
            // Authentic KOG air-combat gravity stall: executing an aerial combo/attack halves gravity so
            // `JumpZ -> JumpZ2 -> JumpX` hangs cleanly beside a launched opponent!
            let eff_gravity = if self.combat.active.is_some() {
                self.phys.g_accel * 0.50
            } else {
                self.phys.g_accel
            };
            kin.vel_y = (kin.vel_y - eff_gravity * dt).max(-self.phys.max_g_speed);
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
                kin.vel_x = 0.0;
                kin.vel_z = 0.0;
            }
            if ares.landed {
                kin.vel_y = 0.0;
                kin.on_ground = true;
            }
        }

        let kin_copy = *kin;
        Some(self.pose_from_kin(graph, &kin_copy, moving, input.sprint, &combat_out))
    }

    fn pose_from_kin(
        &self,
        graph: &WorldLineMapGraph,
        kin: &CompanionKinematics,
        moving: bool,
        sprint: bool,
        combat_out: &CombatStepOutput,
    ) -> PlayerPose {
        let seg = find_segment(graph, kin.line_index)
            .or_else(|| graph.segments.first());
        let tangent = if let Some(s) = seg {
            let [tx, tz] = rail_forward_tangent_xz(graph, s);
            let dy = (s.end[1] - s.start[1]) * rail_forward_t_sign(graph, s);
            let hl = (s.end[0] - s.start[0]).hypot(s.end[2] - s.start[2]).max(1e-3);
            let l = (1.0 + (dy / hl).powi(2)).sqrt();
            [tx / l, (dy / hl) / l, tz / l]
        } else {
            [1.0, 0.0, 0.0]
        };

        let (anim_clip, anim_time, anim_speed, anim_loop, udp_state, active_action_name, is_special_active) =
            if self.hit_reaction.is_active() {
                (
                    self.hit_reaction.clip_name.to_string(),
                    self.hit_reaction.elapsed,
                    1.0,
                    false,
                    9,
                    String::new(),
                    false,
                )
            } else if let Some(action) = self.combat.active {
                let sp = action.spec();
                let (_, _, eff_speed, eff_name, eff_clip) = self.combat.effective_action_timing(action);
                (
                    eff_clip,
                    self.combat.elapsed,
                    eff_speed,
                    false,
                    sp.udp_state,
                    eff_name,
                    sp.is_special_active,
                )
            } else if !kin.on_ground {
                let clip = if kin.vel_y > 0.0 {
                    if sprint {
                        "DashJump"
                    } else {
                        "JumpUp"
                    }
                } else {
                    "JumpDown"
                };
                (clip.to_string(), 0.0, 1.0, true, 4, String::new(), false)
            } else if moving {
                if sprint {
                    ("Dash".to_string(), 0.0, 1.0, true, 3, String::new(), false)
                } else {
                    ("Walk".to_string(), 0.0, 1.0, true, 2, String::new(), false)
                }
            } else {
                // Use full 1.000s animated SwordMan `Wait` (31 keyframes, 67 bones) rather than
                // the 0.033s single-frame `Wait2` bind stub from Motion_Elsword_Field.x.
                ("Wait".to_string(), 0.0, 1.0, true, 1, String::new(), false)
            };

        PlayerPose {
            pos: kin.pos,
            vel: [kin.vel_x, kin.vel_y, kin.vel_z],
            line_index: kin.line_index,
            on_ground: kin.on_ground,
            is_right: kin.is_right,
            anim_clip,
            anim_time,
            anim_speed,
            anim_loop,
            action_seq: self.combat.action_seq.wrapping_add(self.hit_reaction.hit_seq),
            tangent,
            udp_state,
            mp: self.combat.mp,
            max_mp: MAX_MP,
            cooldowns: self.combat.cooldowns,
            awakened_secs: self.combat.awakened_secs,
            armageddon_secs: self.combat.armageddon_secs,
            armageddon_max_secs: self.combat.armageddon_max_secs,
            attack_active: combat_out.attack_active,
            hit_window_index: combat_out.hit_window_index,
            hit_triggered: combat_out.hit_triggered,
            hit_count: self.combat.hit_count,
            camera_shake: combat_out.camera_shake,
            active_action_name,
            is_special_active,
            activation_notice: combat_out.notice.clone(),
            in_hitstun: self.hit_reaction.is_active(),
            hit_reaction_phase: self.hit_reaction.phase.as_str().to_string(),
            invulnerable_secs: self.hit_reaction.invulnerable_secs,
            kd_gauge: self.hit_reaction.kd_gauge,
            juggle_count: self.hit_reaction.juggle_count,
            ground_slammed: self.hit_reaction.ground_slammed,
        }
    }
}

/// Parses the leading fixed + string fields of `KUnitInfo` matching `write_kunit_info`
/// (`joyswordcloud/elsword-rust/src/ui/knc_handlers.rs:175-219`).
fn parse_kunit_info_prefix(r: &mut KReader<'_>) -> Option<UnitSummary> {
    let owner_user_uid = r.read_i64()?;
    let _auth_level = r.read_u8()?;
    let unit_uid = r.read_i64()?;
    let _server_group = r.read_u32()?;
    let unit_class = r.read_u8()?;
    let nickname = r.read_wstring()?;
    let _ip = r.read_wstring()?;
    let _port = r.read_u16()?;
    let ed = r.read_i32()?;
    let level = r.read_u8()?;
    let exp = r.read_i32()?;
    // Exact `write_kunit_pvp_summary` (`elsword-rust/src/ui/pvp/wire/profile.rs:10-21`, 31 bytes):
    let _vs_point = r.read_i32()?;
    let _win = r.read_i32()?;
    let _lose = r.read_i32()?;
    let _seceder = r.read_i32()?;
    let _rating = r.read_i32()?;
    let _b0 = r.read_bool()?;
    let _rank = r.read_u8()?;
    let _k_factor = r.read_u32()?;
    let _b1 = r.read_bool()?;
    let _apoint = r.read_i32()?;
    let _sp = r.read_i32()?;
    let _csp = r.read_i32()?;
    let _z0 = r.read_i32()?;
    let _empty = r.read_wstring()?;
    let _now_base_exp = r.read_i32()?;
    let _next_base_exp = r.read_i32()?;
    let _z1 = r.read_i32()?;
    let base_hp = r.read_i32()?;
    let _ = (r.read_i32()?, r.read_i32()?, r.read_i32()?, r.read_i32()?);
    let total_hp = r.read_i32()?;
    let _ = (r.read_i32()?, r.read_i32()?, r.read_i32()?, r.read_i32()?);
    let last_map_id = r.read_i32()?;
    Some(UnitSummary {
        owner_user_uid,
        unit_uid,
        unit_class,
        nickname,
        ed,
        level,
        exp,
        base_hp,
        total_hp,
        last_map_id,
    })
}

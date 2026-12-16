// [LAYER: CORE]
//! Retail-verified Elsword UDP/CKTDNUDP & KLBSUdpEcho wire codec.
//!
//! All field offsets, byte orders, packet lengths, and forwarding transformations match static x86
//! disassemblies of retail `x2.exe` and `GameServer.exe` documented in `docs/reports/REPORT-006`.

use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4};

/// Direct peer holepunch probe/ack (`x2.exe 0x331e6f13`, `GameServer.exe 0x532595`). Ignored by relay.
pub const UDP_OP_HOLEPUNCH_REQ: u8 = 0x01;
pub const UDP_OP_HOLEPUNCH_ACK: u8 = 0x02;
/// `CKTDNUDP::ConnectTestToRelay` session bind & keepalive (`17` bytes, `UnitUID`).
pub const UDP_OP_RELAY_CONNECT_REQ: u8 = 0x03;
pub const UDP_OP_RELAY_CONNECT_ACK: u8 = 0x04;
/// `CKTDNUDP::SendToPeer` explicit-recipient relay envelope (`3 + 8*count + inner_len`, no sender UID).
pub const UDP_OP_RELAY_SEND_TO_PEER: u8 = 0x06;
/// Server-originated `LanBugCheck` ping/pong opcodes (`17` bytes).
pub const UDP_OP_LAN_BUG_REQ_A: u8 = 0x07;
pub const UDP_OP_LAN_BUG_ACK_A: u8 = 0x08;
pub const UDP_OP_LAN_BUG_REQ_B: u8 = 0x09;
pub const UDP_OP_LAN_BUG_ACK_B: u8 = 0x0a;
/// `CKTDNUDP` relay peer-list synchronization (`13 + 8*N` -> `13` bytes).
pub const UDP_OP_RELAY_SET_PEERS_REQ: u8 = 0x0e;
pub const UDP_OP_RELAY_SET_PEERS_ACK: u8 = 0x0f;
/// `CKTDNUDP::BroadCast` relay broadcast envelope (`10 + inner_len`, carries `sender_UnitUID`).
pub const UDP_OP_RELAY_BROADCAST: u8 = 0x10;
/// `KLBSUdpEcho` NAT external port check (`15` -> `9` bytes, `UserUID`).
pub const UDP_OP_NAT_ECHO_REQ: u8 = 0x12;
pub const UDP_OP_NAT_ECHO_ACK: u8 = 0x13;
/// Inner `XPT_UNIT_PING_REQ` / `ACK` carried inside `0x06` / `0x10` envelopes.
pub const UDP_OP_UNIT_PING_REQ: u8 = 0x14;
pub const UDP_OP_UNIT_PING_ACK: u8 = 0x15;
/// Synthetic UID base for server-hosted PvP bots (`9_000_000_000`) & Dungeon AI Companions (`9_500_000_000`).
pub const VIRTUAL_PEER_UID_BASE: i64 = 9_000_000_000;
/// Inner batched combat/movement frame sync (`x2.exe 0x32f8b9e8`).
pub const UDP_OP_COMBAT_SYNC_BATCH: u8 = 0x16;

/// Hard maximum received UDP datagram accepted by `x2.exe` (`0x331e75c9: cmp ebx, 0x1fc; ja drop`).
pub const CLIENT_MAX_RX_DATAGRAM_BYTES: usize = 508;
/// Maximum raw UDP ingress datagram buffered by our relay (`3 + 8*8 + 508 = 575`, rounded to `1024`).
pub const SERVER_MAX_INGRESS_DATAGRAM_BYTES: usize = 1024;
/// Maximum explicit peer UIDs accepted per `0x0e` or `0x06` packet (covers 3v3 teams safely).
pub const MAX_RELAY_PEERS_PER_PACKET: usize = 8;

/// Retail `x2.exe` relay keepalive interval (`30.0s`, constant `0x332cf1e8`).
pub const CLIENT_RELAY_KEEPALIVE_INTERVAL_MS: i64 = 30_000;
/// Retail `GameServer.exe` expiry (`350.0s` at `0x532c6e`); restored relay defaults to `90s`.
pub const RETAIL_RELAY_IDLE_TIMEOUT_MS: i64 = 350_000;
/// Default hardened idle expiry (`3x` the client keepalive cadence).
pub const DEFAULT_RELAY_SESSION_TTL_MS: i64 = 90_000;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RelayIngressPacket {
    HolepunchProbe {
        opcode: u8,
        unit_uid: i64,
        flag: u8,
    },
    NatEchoReq {
        user_uid: i64,
        internal_ip: Ipv4Addr,
        internal_port: u16,
    },
    ConnectReq {
        unit_uid: i64,
        peer_list_seq: u32,
        timestamp: u32,
    },
    SetPeersReq {
        sender_unit_uid: i64,
        peer_list_seq: u32,
        peer_uids: Vec<i64>,
    },
    BroadcastData {
        inner_op: u8,
        sender_unit_uid: i64,
        inner_payload: Vec<u8>,
    },
    SendToPeerData {
        inner_op: u8,
        target_unit_uids: Vec<i64>,
        inner_payload: Vec<u8>,
    },
    LanBugAck {
        opcode: u8,
        payload: Vec<u8>,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ProtocolDecodeError {
    Empty,
    IngressTooLarge {
        len: usize,
        max: usize,
    },
    InvalidLength {
        opcode: u8,
        len: usize,
        expected: &'static str,
    },
    InvalidRecipientCount {
        count_byte: u8,
    },
    TooManyPeers {
        count: usize,
        max: usize,
    },
    InnerFrameTooLargeForClient {
        len: usize,
        max: usize,
    },
    UnknownOpcode(u8),
}

fn read_i64_le(buf: &[u8], off: usize) -> i64 {
    i64::from_le_bytes(buf[off..off + 8].try_into().expect("8-byte slice"))
}

fn read_u32_le(buf: &[u8], off: usize) -> u32 {
    u32::from_le_bytes(buf[off..off + 4].try_into().expect("4-byte slice"))
}

fn read_u16_le(buf: &[u8], off: usize) -> u16 {
    u16::from_le_bytes(buf[off..off + 2].try_into().expect("2-byte slice"))
}

/// Decodes and validates a raw UDP ingress datagram against retail `x2.exe`/`GameServer.exe` bounds.
pub fn decode_ingress_datagram(raw: &[u8]) -> Result<RelayIngressPacket, ProtocolDecodeError> {
    if raw.is_empty() {
        return Err(ProtocolDecodeError::Empty);
    }
    if raw.len() > SERVER_MAX_INGRESS_DATAGRAM_BYTES {
        return Err(ProtocolDecodeError::IngressTooLarge {
            len: raw.len(),
            max: SERVER_MAX_INGRESS_DATAGRAM_BYTES,
        });
    }
    let op = raw[0];
    match op {
        UDP_OP_HOLEPUNCH_REQ
        | UDP_OP_HOLEPUNCH_ACK
        | UDP_OP_NAT_ECHO_REQ
        | UDP_OP_RELAY_CONNECT_REQ
        | UDP_OP_LAN_BUG_ACK_A
        | UDP_OP_LAN_BUG_ACK_B => decode_fixed_control_datagram(op, raw),
        UDP_OP_RELAY_SET_PEERS_REQ => decode_set_peers_req(op, raw),
        UDP_OP_RELAY_BROADCAST => decode_broadcast_data(op, raw),
        UDP_OP_RELAY_SEND_TO_PEER => decode_send_to_peer_data(op, raw),
        other => Err(ProtocolDecodeError::UnknownOpcode(other)),
    }
}

fn decode_fixed_control_datagram(
    op: u8,
    raw: &[u8],
) -> Result<RelayIngressPacket, ProtocolDecodeError> {
    match op {
        UDP_OP_HOLEPUNCH_REQ | UDP_OP_HOLEPUNCH_ACK => {
            if raw.len() != 10 {
                return Err(ProtocolDecodeError::InvalidLength {
                    opcode: op,
                    len: raw.len(),
                    expected: "10 bytes",
                });
            }
            Ok(RelayIngressPacket::HolepunchProbe {
                opcode: op,
                unit_uid: read_i64_le(raw, 1),
                flag: raw[9],
            })
        }
        UDP_OP_NAT_ECHO_REQ => {
            if raw.len() != 15 {
                return Err(ProtocolDecodeError::InvalidLength {
                    opcode: op,
                    len: raw.len(),
                    expected: "15 bytes (1 + 14)",
                });
            }
            let ip = Ipv4Addr::new(raw[9], raw[10], raw[11], raw[12]);
            Ok(RelayIngressPacket::NatEchoReq {
                user_uid: read_i64_le(raw, 1),
                internal_ip: ip,
                internal_port: read_u16_le(raw, 13),
            })
        }
        UDP_OP_RELAY_CONNECT_REQ => {
            if raw.len() != 17 {
                return Err(ProtocolDecodeError::InvalidLength {
                    opcode: op,
                    len: raw.len(),
                    expected: "17 bytes (1 + 16)",
                });
            }
            Ok(RelayIngressPacket::ConnectReq {
                unit_uid: read_i64_le(raw, 1),
                peer_list_seq: read_u32_le(raw, 9),
                timestamp: read_u32_le(raw, 13),
            })
        }
        UDP_OP_LAN_BUG_ACK_A | UDP_OP_LAN_BUG_ACK_B => {
            if raw.len() != 17 {
                return Err(ProtocolDecodeError::InvalidLength {
                    opcode: op,
                    len: raw.len(),
                    expected: "17 bytes",
                });
            }
            Ok(RelayIngressPacket::LanBugAck {
                opcode: op,
                payload: raw[1..].to_vec(),
            })
        }
        other => Err(ProtocolDecodeError::UnknownOpcode(other)),
    }
}

fn decode_set_peers_req(op: u8, raw: &[u8]) -> Result<RelayIngressPacket, ProtocolDecodeError> {
    if raw.len() < 13 || !(raw.len() - 13).is_multiple_of(8) {
        return Err(ProtocolDecodeError::InvalidLength {
            opcode: op,
            len: raw.len(),
            expected: "13 + 8*N bytes",
        });
    }
    let count = (raw.len() - 13) / 8;
    if count > MAX_RELAY_PEERS_PER_PACKET {
        return Err(ProtocolDecodeError::TooManyPeers {
            count,
            max: MAX_RELAY_PEERS_PER_PACKET,
        });
    }
    let mut peer_uids = Vec::with_capacity(count);
    for i in 0..count {
        peer_uids.push(read_i64_le(raw, 13 + i * 8));
    }
    Ok(RelayIngressPacket::SetPeersReq {
        sender_unit_uid: read_i64_le(raw, 1),
        peer_list_seq: read_u32_le(raw, 9),
        peer_uids,
    })
}

fn decode_broadcast_data(op: u8, raw: &[u8]) -> Result<RelayIngressPacket, ProtocolDecodeError> {
    if raw.len() < 10 {
        return Err(ProtocolDecodeError::InvalidLength {
            opcode: op,
            len: raw.len(),
            expected: ">= 10 bytes",
        });
    }
    let inner_op = raw[1];
    let sender_unit_uid = read_i64_le(raw, 2);
    let inner_payload = &raw[10..];
    let forwarded_len = 1 + inner_payload.len();
    if forwarded_len > CLIENT_MAX_RX_DATAGRAM_BYTES {
        return Err(ProtocolDecodeError::InnerFrameTooLargeForClient {
            len: forwarded_len,
            max: CLIENT_MAX_RX_DATAGRAM_BYTES,
        });
    }
    Ok(RelayIngressPacket::BroadcastData {
        inner_op,
        sender_unit_uid,
        inner_payload: inner_payload.to_vec(),
    })
}

fn decode_send_to_peer_data(op: u8, raw: &[u8]) -> Result<RelayIngressPacket, ProtocolDecodeError> {
    if raw.len() < 11 {
        return Err(ProtocolDecodeError::InvalidLength {
            opcode: op,
            len: raw.len(),
            expected: ">= 11 bytes",
        });
    }
    let inner_op = raw[1];
    let signed_count = raw[2] as i8;
    if signed_count <= 0 {
        return Err(ProtocolDecodeError::InvalidRecipientCount { count_byte: raw[2] });
    }
    let count = signed_count as usize;
    if count > MAX_RELAY_PEERS_PER_PACKET {
        return Err(ProtocolDecodeError::TooManyPeers {
            count,
            max: MAX_RELAY_PEERS_PER_PACKET,
        });
    }
    let header_len = 3 + count * 8;
    if raw.len() < header_len {
        return Err(ProtocolDecodeError::InvalidLength {
            opcode: op,
            len: raw.len(),
            expected: "3 + 8*count + inner_payload",
        });
    }
    let mut target_unit_uids = Vec::with_capacity(count);
    for i in 0..count {
        target_unit_uids.push(read_i64_le(raw, 3 + i * 8));
    }
    let inner_payload = &raw[header_len..];
    let forwarded_len = 1 + inner_payload.len();
    if forwarded_len > CLIENT_MAX_RX_DATAGRAM_BYTES {
        return Err(ProtocolDecodeError::InnerFrameTooLargeForClient {
            len: forwarded_len,
            max: CLIENT_MAX_RX_DATAGRAM_BYTES,
        });
    }
    Ok(RelayIngressPacket::SendToPeerData {
        inner_op,
        target_unit_uids,
        inner_payload: inner_payload.to_vec(),
    })
}

/// Extracts an IPv4 address from IPv4 or IPv4-mapped IPv6 `SocketAddr` for retail `0x13` echo.
pub fn socket_addr_to_ipv4(addr: SocketAddr) -> Option<SocketAddrV4> {
    match addr {
        SocketAddr::V4(v4) => Some(v4),
        SocketAddr::V6(v6) => v6
            .ip()
            .to_ipv4_mapped()
            .map(|ip4| SocketAddrV4::new(ip4, v6.port())),
    }
}

/// Serializes `0x13` `KLBSUdpEcho` reply (`[0x13][4B in_addr][4B LE port]`, `9` bytes).
pub fn encode_nat_echo_ack(observed: SocketAddrV4) -> [u8; 9] {
    let mut out = [0u8; 9];
    out[0] = UDP_OP_NAT_ECHO_ACK;
    out[1..5].copy_from_slice(&observed.ip().octets());
    out[5..9].copy_from_slice(&u32::from(observed.port()).to_le_bytes());
    out
}

/// Serializes `0x04` `CKTDNUDP` relay connect ACK (`17` bytes).
pub fn encode_connect_ack(unit_uid: i64, synced_seq: u32, timestamp: u32) -> [u8; 17] {
    let mut out = [0u8; 17];
    out[0] = UDP_OP_RELAY_CONNECT_ACK;
    out[1..9].copy_from_slice(&unit_uid.to_le_bytes());
    out[9..13].copy_from_slice(&synced_seq.to_le_bytes());
    out[13..17].copy_from_slice(&timestamp.to_le_bytes());
    out
}

/// Serializes `0x0f` relay peer-list ACK (`13` bytes).
pub fn encode_set_peers_ack(unit_uid: i64, peer_list_seq: u32) -> [u8; 13] {
    let mut out = [0u8; 13];
    out[0] = UDP_OP_RELAY_SET_PEERS_ACK;
    out[1..9].copy_from_slice(&unit_uid.to_le_bytes());
    out[9..13].copy_from_slice(&peer_list_seq.to_le_bytes());
    out
}

/// Builds the stripped forwarded datagram `[inner_op][inner_payload]` expected by `x2.exe`.
pub fn encode_stripped_forward(
    inner_op: u8,
    inner_payload: &[u8],
) -> Result<Vec<u8>, ProtocolDecodeError> {
    let total = 1 + inner_payload.len();
    if total > CLIENT_MAX_RX_DATAGRAM_BYTES {
        return Err(ProtocolDecodeError::InnerFrameTooLargeForClient {
            len: total,
            max: CLIENT_MAX_RX_DATAGRAM_BYTES,
        });
    }
    let mut out = Vec::with_capacity(total);
    out.push(inner_op);
    out.extend_from_slice(inner_payload);
    Ok(out)
}

/// Client-side wire helper for `0x12` NAT echo request (`15` bytes).
pub fn encode_nat_echo_req(user_uid: i64, internal_ip: Ipv4Addr, internal_port: u16) -> [u8; 15] {
    let mut out = [0u8; 15];
    out[0] = UDP_OP_NAT_ECHO_REQ;
    out[1..9].copy_from_slice(&user_uid.to_le_bytes());
    out[9..13].copy_from_slice(&internal_ip.octets());
    out[13..15].copy_from_slice(&internal_port.to_le_bytes());
    out
}

/// Client-side wire helper for `0x03` relay connect/keepalive request (`17` bytes).
pub fn encode_connect_req(unit_uid: i64, peer_list_seq: u32, timestamp: u32) -> [u8; 17] {
    let mut out = [0u8; 17];
    out[0] = UDP_OP_RELAY_CONNECT_REQ;
    out[1..9].copy_from_slice(&unit_uid.to_le_bytes());
    out[9..13].copy_from_slice(&peer_list_seq.to_le_bytes());
    out[13..17].copy_from_slice(&timestamp.to_le_bytes());
    out
}

/// Client-side wire helper for `0x0e` relay peer registration request (`13 + 8*N` bytes).
pub fn encode_set_peers_req(
    sender_unit_uid: i64,
    peer_list_seq: u32,
    peer_uids: &[i64],
) -> Vec<u8> {
    let mut out = Vec::with_capacity(13 + peer_uids.len() * 8);
    out.push(UDP_OP_RELAY_SET_PEERS_REQ);
    out.extend_from_slice(&sender_unit_uid.to_le_bytes());
    out.extend_from_slice(&peer_list_seq.to_le_bytes());
    for &uid in peer_uids {
        out.extend_from_slice(&uid.to_le_bytes());
    }
    out
}

/// Client-side wire helper for `0x10` relay broadcast envelope (`10 + inner_payload.len()`).
pub fn encode_relay_broadcast(inner_op: u8, sender_unit_uid: i64, inner_payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(10 + inner_payload.len());
    out.push(UDP_OP_RELAY_BROADCAST);
    out.push(inner_op);
    out.extend_from_slice(&sender_unit_uid.to_le_bytes());
    out.extend_from_slice(inner_payload);
    out
}

/// Client-side wire helper for `0x06` explicit-recipient relay envelope (`3 + 8*N + inner_payload.len()`).
pub fn encode_send_to_peer(inner_op: u8, target_uids: &[i64], inner_payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(3 + target_uids.len() * 8 + inner_payload.len());
    out.push(UDP_OP_RELAY_SEND_TO_PEER);
    out.push(inner_op);
    out.push(target_uids.len().min(u8::MAX as usize) as u8);
    for &uid in target_uids {
        out.extend_from_slice(&uid.to_le_bytes());
    }
    out.extend_from_slice(inner_payload);
    out
}

/// Inner `0x14` `XPT_UNIT_PING_REQ` (`13` bytes).
pub fn encode_unit_ping_req(sender_unit_uid: i64, timestamp: u32) -> [u8; 13] {
    let mut out = [0u8; 13];
    out[0] = UDP_OP_UNIT_PING_REQ;
    out[1..9].copy_from_slice(&sender_unit_uid.to_le_bytes());
    out[9..13].copy_from_slice(&timestamp.to_le_bytes());
    out
}

/// Inner `0x15` `XPT_UNIT_PING_ACK` (`14` bytes).
pub fn encode_unit_ping_ack(unit_uid: i64, timestamp: u32, flag: u8) -> [u8; 14] {
    let mut out = [0u8; 14];
    out[0] = UDP_OP_UNIT_PING_ACK;
    out[1..9].copy_from_slice(&unit_uid.to_le_bytes());
    out[9..13].copy_from_slice(&timestamp.to_le_bytes());
    out[13] = flag;
    out
}

/// Synthesizes a `0x15` `XPT_UNIT_PING_ACK` (`14` bytes) for a server-hosted virtual peer
/// from the stripped `0x14` inner payload (`[8B src_uid][4B timestamp]`).
pub fn encode_virtual_unit_ping_ack(responder_uid: i64, ping_inner_payload: &[u8]) -> [u8; 14] {
    let ts = ping_inner_payload
        .get(8..12)
        .and_then(|s| s.try_into().ok())
        .map_or(0, u32::from_le_bytes);
    encode_unit_ping_ack(responder_uid, ts, 0)
}

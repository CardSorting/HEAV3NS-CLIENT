// [LAYER: CORE]
//! Strictly passive, standalone decoder for retail `x2.exe` P2P `UDP_OP_COMBAT_SYNC_BATCH (0x16)`
//! and `CX2GUUser` delta-compressed frame sync (`0x1a` / `KXPT_UNIT_USER_SYNC_PACK`).
//!
//! Wire layout reconstructed from static x86 disassembly of `client/data/x2.exe`
//! (`fe84cc1a95fc38b6d0d441997298828b133c7645e10a879978903e504d52d2f1`):
//! - Batch flush / zlib compress: `0x32f8b880`, `0x32f8bcd0`, `0x32f8b9e8`
//! - Receive / zlib inflate / sub-op dispatch: `0x32a4b4d4..0x32a4b6e9` (`0x32a4b71c`)
//! - `0x1a` delta serializer / deserializer: `0x32f8c100`, `0x32f8c380`
//! - Hard RX / decompressed cap (`508` B = `0x1fc`): `0x331e75c9`
//!
//! Strictly passive: does NOT alter live `UdpRelayEngine` forwarding behavior and NEVER fabricates
//! `skill_id`, attacker UID, or combo counts absent from the `0x16`/`0x1a` wire format.

use std::collections::{HashMap, HashSet, VecDeque};
use std::io::{Read, Write};

use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use flate2::Compression;

use super::protocol::{CLIENT_MAX_RX_DATAGRAM_BYTES, UDP_OP_COMBAT_SYNC_BATCH};

pub const SUB_OP_NPC_FULL_SYNC: u8 = 0x17;
pub const SUB_OP_NPC_MINI_SYNC: u8 = 0x18;
pub const SUB_OP_PET_SYNC: u8 = 0x19;
pub const SUB_OP_USER_SYNC: u8 = 0x1a;

pub const PET_SYNC_ITEM_BYTES: usize = 26;
pub const NPC_FULL_SYNC_BASE_BYTES: usize = 32;
pub const NPC_MINI_SYNC_ITEM_BYTES: usize = 9;
pub const COMBAT_SYNC_BATCH_HEADER_BYTES: usize = 12;
pub const OBSERVED_AUTHORITY: &str = "OBSERVED";
const MAX_DEDUP_WINDOW_PER_UNIT: usize = 1024;

// `0x1a` 16-bit `delta_mask` bit constants (`x2.exe 0x32f8c100` / `0x32f8c380`).
pub const MASK_NOW_STATE: u16 = 0x0001;
pub const MASK_SUB_STATE: u16 = 0x0002;
pub const MASK_STATE_CHANGE_NUM: u16 = 0x0004;
pub const MASK_POS_X_REL_F16: u16 = 0x0008;
pub const MASK_POS_Y: u16 = 0x0010;
pub const MASK_POS_Z_REL_F16: u16 = 0x0020;
pub const MASK_LAST_TOUCH_LINE_INDEX: u16 = 0x0040;
pub const MASK_NOW_HP: u16 = 0x0080;
pub const MASK_NOW_MP: u16 = 0x0100;
pub const MASK_FLAGS_HYPER_MODE: u16 = 0x0200;
pub const MASK_UNKNOWN_BIT10_I8: u16 = 0x0400;
pub const MASK_RANDOM_SEED: u16 = 0x0800;
pub const MASK_UNKNOWN_CLASS_BYTE_0: u16 = 0x1000;
pub const MASK_UNKNOWN_CLASS_BYTE_1: u16 = 0x2000;
pub const MASK_UNKNOWN_CLASS_BYTE_2: u16 = 0x4000;
pub const MASK_FACING_BITMASK: u16 = 0x8000;

/// Typed fail-closed errors returned by the passive `0x16`/`0x1a` decoder.
#[derive(Clone, Debug, PartialEq, Eq, thiserror::Error)]
pub enum CombatSyncDecodeError {
    #[error("inner frame is empty")]
    EmptyFrame,
    #[error("unexpected inner opcode 0x{0:02x} (expected 0x16)")]
    UnexpectedOpcode(u8),
    #[error("frame length {len} exceeds x2.exe max RX cap {max}")]
    FrameTooLarge { len: usize, max: usize },
    #[error("truncated 0x16 batch header: need {needed} bytes, got {actual}")]
    TruncatedHeader { needed: usize, actual: usize },
    #[error("0x16 batch contains zero blocks")]
    NoBlocks,
    #[error("truncated block header at offset {offset}")]
    TruncatedBlockHeader { offset: usize },
    #[error("block at offset {offset} declared zero wire length")]
    EmptyBlock { offset: usize },
    #[error("block at offset {offset} wire length {declared} exceeds remaining {remaining} bytes")]
    TruncatedBlockPayload {
        offset: usize,
        declared: usize,
        remaining: usize,
    },
    #[error("uncompressed block length {len} exceeds x2.exe cap {max}")]
    BlockTooLarge { len: usize, max: usize },
    #[error("zlib-compressed block failed decompression")]
    ZlibDecompressFailed,
    #[error("zlib-decompressed block exceeded x2.exe hard cap {max} bytes")]
    DecompressedBlockTooLarge { max: usize },
    #[error("truncated sub-group header in block {block_index}")]
    TruncatedSubGroupHeader { block_index: usize },
    #[error("sub-group 0x{sub_op:02x} declared zero item count")]
    ZeroSubGroupCount { sub_op: u8 },
    #[error("unknown 0x16 sub-opcode 0x{0:02x}")]
    UnknownSubOpcode(u8),
    #[error("truncated sub-group 0x{sub_op:02x} payload: need {needed} bytes, got {remaining}")]
    TruncatedSubGroupPayload {
        sub_op: u8,
        needed: usize,
        remaining: usize,
    },
    #[error("non-finite f32 value in 0x1a field '{field}'")]
    NonFiniteFloat { field: &'static str },
}

/// Decoded `0x1a` bit 9 (`0x0200`) packed flag byte (`x2.exe 0x329cb9fe..0x329cba33`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct UserSyncFlags {
    pub raw: u8,
    pub hyper_mode_count: u8,
    pub force_state_change: bool,
    /// Bit 6 (`0x40`, `SyncData+0x1e`): exact semantic UNVERIFIED, preserved raw.
    pub unknown_flag_bit6: bool,
    pub is_right: bool,
}

impl UserSyncFlags {
    pub fn from_byte(raw: u8) -> Self {
        Self {
            raw,
            hyper_mode_count: raw & 0x03,
            force_state_change: (raw & 0x20) != 0,
            unknown_flag_bit6: (raw & 0x40) != 0,
            is_right: (raw & 0x80) != 0,
        }
    }

    pub fn to_byte(self) -> u8 {
        (self.raw & 0x1c)
            | (self.hyper_mode_count & 0x03)
            | (u8::from(self.force_state_change) << 5)
            | (u8::from(self.unknown_flag_bit6) << 6)
            | (u8::from(self.is_right) << 7)
    }
}

/// Single decoded `0x1a` (`CX2GUUser`) frame sync item.
#[derive(Clone, Debug, PartialEq)]
pub struct UserSyncItem {
    pub item_frame_seq: u32,
    pub delta_mask: u16,
    pub now_state: Option<u8>,
    pub sub_state: Option<u8>,
    pub state_change_num: Option<u8>,
    pub pos_x_rel_f16: Option<u16>,
    pub pos_y: Option<f32>,
    pub pos_z_rel_f16: Option<u16>,
    pub last_touch_line_index: Option<u8>,
    pub now_hp: Option<f32>,
    pub now_mp: Option<f32>,
    pub flags: Option<UserSyncFlags>,
    /// Bit 10 (`0x0400`, `SyncData+0x44`): raw signed byte, semantic UNVERIFIED.
    pub unknown_bit10_i8: Option<i8>,
    pub random_seed: Option<u16>,
    /// Bits 12–14 (`[+0x3611]`, `[+0x3610]`, `[+0x3612]`): per-class bytes, semantic UNVERIFIED.
    pub unknown_class_bytes: [Option<u8>; 3],
    pub facing_bitmask: Option<u32>,
}

/// Single decoded `0x17` (`SUB_OP_NPC_FULL_SYNC`) host-authoritative NPC sync item
/// (`x2.exe 0x32b20e00` packer / `0x32f8c5e0` unpacker: 32-byte base + 0..2 optional bytes).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct NpcFullSyncItem {
    pub npc_uid: i32,
    pub now_hp: f32,
    pub now_state: u8,
    pub pos_x_rel_f16: u16,
    pub pos_y_rel_f16: u16,
    pub pos_z_rel_f16: u16,
    pub last_touch_line_index: u8,
    pub flags: u8,
    pub is_right: bool,
    pub target_unit_idx: Option<u8>,
    pub attacker_unit_idx: Option<u8>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum CombatSyncSubGroup {
    UserSync {
        items: Vec<UserSyncItem>,
    },
    NpcFullSync {
        items: Vec<NpcFullSyncItem>,
    },
    Skipped {
        sub_op: u8,
        count: u8,
        raw_len: usize,
    },
}

#[derive(Clone, Debug, PartialEq)]
pub struct CombatSyncBlock {
    pub is_zlib_compressed: bool,
    pub wire_len: usize,
    pub decompressed_len: usize,
    pub sub_groups: Vec<CombatSyncSubGroup>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct CombatSyncBatch {
    pub sender_unit_uid: i64,
    pub frame_seq: u32,
    pub blocks: Vec<CombatSyncBlock>,
}

/// Passive observation delta emitted by `CombatSyncTracker` for each unique `(unit, frame_seq)`.
#[derive(Clone, Debug, PartialEq)]
pub struct ObservedCombatSyncDelta {
    pub authority: &'static str,
    pub sender_unit_uid: i64,
    pub item_frame_seq: u32,
    pub delta_mask: u16,
    pub now_hp: Option<f32>,
    pub hp_delta: Option<f32>,
    pub now_mp: Option<f32>,
    pub mp_delta: Option<f32>,
    pub hyper_mode_count: Option<u8>,
    pub hyper_mode_delta: Option<i8>,
    pub now_state: Option<u8>,
    pub prev_state: Option<u8>,
    pub state_changed: bool,
    pub unknown_flag_bit6: Option<bool>,
    pub unknown_bit10_i8: Option<i8>,
    pub unknown_class_bytes: [u8; 3],
}

/// Converts an IEEE 754 binary16 (`f16`) bit pattern to `f32`.
pub fn f16_bits_to_f32(bits: u16) -> f32 {
    let sign = ((bits & 0x8000) as u32) << 16;
    let exp = ((bits >> 10) & 0x1f) as u32;
    let frac = (bits & 0x03ff) as u32;
    if exp == 0 {
        if frac == 0 {
            return f32::from_bits(sign);
        }
        let (mut f, mut e) = (frac, -14i32);
        while (f & 0x0400) == 0 {
            f <<= 1;
            e -= 1;
        }
        return f32::from_bits(sign | (((e + 127) as u32) << 23) | ((f & 0x03ff) << 13));
    }
    if exp == 31 {
        return f32::from_bits(sign | 0x7f80_0000 | (frac << 13));
    }
    f32::from_bits(sign | ((exp + 112) << 23) | (frac << 13))
}

/// Decode a full stripped inner frame `[0x16][batch_payload]` (`<= 508` B).
pub fn decode_0x16_inner_frame(
    inner_frame: &[u8],
) -> Result<CombatSyncBatch, CombatSyncDecodeError> {
    if inner_frame.is_empty() {
        return Err(CombatSyncDecodeError::EmptyFrame);
    }
    if inner_frame.len() > CLIENT_MAX_RX_DATAGRAM_BYTES {
        return Err(CombatSyncDecodeError::FrameTooLarge {
            len: inner_frame.len(),
            max: CLIENT_MAX_RX_DATAGRAM_BYTES,
        });
    }
    if inner_frame[0] != UDP_OP_COMBAT_SYNC_BATCH {
        return Err(CombatSyncDecodeError::UnexpectedOpcode(inner_frame[0]));
    }
    decode_0x16_batch(&inner_frame[1..])
}

/// Decode the payload following opcode `0x16` (`[i64 LE sender_unit_uid][u32 LE frame_seq][blocks...]`).
pub fn decode_0x16_batch(payload: &[u8]) -> Result<CombatSyncBatch, CombatSyncDecodeError> {
    if payload.len() > CLIENT_MAX_RX_DATAGRAM_BYTES {
        return Err(CombatSyncDecodeError::FrameTooLarge {
            len: payload.len(),
            max: CLIENT_MAX_RX_DATAGRAM_BYTES,
        });
    }
    if payload.len() < COMBAT_SYNC_BATCH_HEADER_BYTES {
        return Err(CombatSyncDecodeError::TruncatedHeader {
            needed: COMBAT_SYNC_BATCH_HEADER_BYTES,
            actual: payload.len(),
        });
    }
    let sender_unit_uid = i64::from_le_bytes(payload[0..8].try_into().unwrap());
    let frame_seq = u32::from_le_bytes(payload[8..12].try_into().unwrap());

    let mut cursor = COMBAT_SYNC_BATCH_HEADER_BYTES;
    let mut blocks = Vec::new();
    while cursor < payload.len() {
        let block_offset = cursor;
        if cursor + 2 > payload.len() {
            return Err(CombatSyncDecodeError::TruncatedBlockHeader {
                offset: block_offset,
            });
        }
        let block_hdr = u16::from_le_bytes(payload[cursor..cursor + 2].try_into().unwrap());
        cursor += 2;
        let is_zlib_compressed = (block_hdr & 0x8000) != 0;
        let wire_len = (block_hdr & 0x7fff) as usize;
        if wire_len == 0 {
            return Err(CombatSyncDecodeError::EmptyBlock {
                offset: block_offset,
            });
        }
        let remaining = payload.len() - cursor;
        if wire_len > remaining {
            return Err(CombatSyncDecodeError::TruncatedBlockPayload {
                offset: block_offset,
                declared: wire_len,
                remaining,
            });
        }
        let wire_slice = &payload[cursor..cursor + wire_len];
        cursor += wire_len;

        let decompressed_owned: Vec<u8>;
        let block_bytes: &[u8] = if is_zlib_compressed {
            let mut decoder = ZlibDecoder::new(wire_slice);
            let mut out = Vec::with_capacity(wire_len.min(CLIENT_MAX_RX_DATAGRAM_BYTES));
            decoder
                .by_ref()
                .take((CLIENT_MAX_RX_DATAGRAM_BYTES + 1) as u64)
                .read_to_end(&mut out)
                .map_err(|_| CombatSyncDecodeError::ZlibDecompressFailed)?;
            if out.len() > CLIENT_MAX_RX_DATAGRAM_BYTES {
                return Err(CombatSyncDecodeError::DecompressedBlockTooLarge {
                    max: CLIENT_MAX_RX_DATAGRAM_BYTES,
                });
            }
            decompressed_owned = out;
            &decompressed_owned
        } else {
            if wire_len > CLIENT_MAX_RX_DATAGRAM_BYTES {
                return Err(CombatSyncDecodeError::BlockTooLarge {
                    len: wire_len,
                    max: CLIENT_MAX_RX_DATAGRAM_BYTES,
                });
            }
            wire_slice
        };

        let sub_groups = decode_block_sub_groups(blocks.len(), frame_seq, block_bytes)?;
        blocks.push(CombatSyncBlock {
            is_zlib_compressed,
            wire_len,
            decompressed_len: block_bytes.len(),
            sub_groups,
        });
    }

    if blocks.is_empty() {
        return Err(CombatSyncDecodeError::NoBlocks);
    }
    Ok(CombatSyncBatch {
        sender_unit_uid,
        frame_seq,
        blocks,
    })
}

fn decode_block_sub_groups(
    block_index: usize,
    frame_seq: u32,
    block_bytes: &[u8],
) -> Result<Vec<CombatSyncSubGroup>, CombatSyncDecodeError> {
    if block_bytes.is_empty() {
        return Err(CombatSyncDecodeError::TruncatedSubGroupHeader { block_index });
    }
    let mut sub_groups = Vec::new();
    let mut pos = 0usize;
    while pos < block_bytes.len() {
        if pos + 2 > block_bytes.len() {
            return Err(CombatSyncDecodeError::TruncatedSubGroupHeader { block_index });
        }
        let (sub_op, count) = (block_bytes[pos], block_bytes[pos + 1]);
        pos += 2;
        if count == 0 {
            return Err(CombatSyncDecodeError::ZeroSubGroupCount { sub_op });
        }
        sub_groups.push(decode_single_sub_group(
            block_bytes,
            &mut pos,
            sub_op,
            count,
            frame_seq,
        )?);
    }
    Ok(sub_groups)
}

fn decode_single_sub_group(
    block_bytes: &[u8],
    pos: &mut usize,
    sub_op: u8,
    count: u8,
    frame_seq: u32,
) -> Result<CombatSyncSubGroup, CombatSyncDecodeError> {
    match sub_op {
        SUB_OP_USER_SYNC => {
            let mut items = Vec::with_capacity(count as usize);
            for idx in 0..count {
                let seq = frame_seq.wrapping_sub((count - 1 - idx) as u32);
                items.push(decode_user_sync_item(block_bytes, pos, seq)?);
            }
            Ok(CombatSyncSubGroup::UserSync { items })
        }
        SUB_OP_PET_SYNC => {
            let needed = (count as usize) * PET_SYNC_ITEM_BYTES;
            let remaining = block_bytes.len() - *pos;
            if needed > remaining {
                return Err(CombatSyncDecodeError::TruncatedSubGroupPayload {
                    sub_op,
                    needed,
                    remaining,
                });
            }
            *pos += needed;
            Ok(CombatSyncSubGroup::Skipped {
                sub_op,
                count,
                raw_len: needed,
            })
        }
        SUB_OP_NPC_FULL_SYNC => {
            if let Some((items, next_pos)) =
                try_decode_npc_full_sync_items(block_bytes, *pos, count)
            {
                *pos = next_pos;
                Ok(CombatSyncSubGroup::NpcFullSync { items })
            } else {
                let raw_len = block_bytes.len() - *pos;
                *pos = block_bytes.len();
                Ok(CombatSyncSubGroup::Skipped {
                    sub_op,
                    count,
                    raw_len,
                })
            }
        }
        SUB_OP_NPC_MINI_SYNC => {
            let exact_needed = (count as usize) * NPC_MINI_SYNC_ITEM_BYTES;
            let remaining = block_bytes.len() - *pos;
            let raw_len = if exact_needed < remaining
                && matches!(
                    block_bytes[*pos + exact_needed],
                    SUB_OP_NPC_FULL_SYNC..=SUB_OP_USER_SYNC
                ) {
                *pos += exact_needed;
                exact_needed
            } else {
                *pos = block_bytes.len();
                remaining
            };
            Ok(CombatSyncSubGroup::Skipped {
                sub_op,
                count,
                raw_len,
            })
        }
        other => Err(CombatSyncDecodeError::UnknownSubOpcode(other)),
    }
}

fn try_decode_npc_full_sync_items(
    buf: &[u8],
    start_pos: usize,
    count: u8,
) -> Option<(Vec<NpcFullSyncItem>, usize)> {
    let mut pos = start_pos;
    let mut items = Vec::with_capacity(count as usize);
    for _ in 0..count {
        if pos + NPC_FULL_SYNC_BASE_BYTES > buf.len() {
            return None;
        }
        let base = &buf[pos..pos + NPC_FULL_SYNC_BASE_BYTES];
        pos += NPC_FULL_SYNC_BASE_BYTES;
        let npc_uid = i32::from_le_bytes(base[0..4].try_into().ok()?);
        let now_hp = f32::from_le_bytes(base[9..13].try_into().ok()?);
        let now_state = base[15];
        let pos_x_rel_f16 = u16::from_le_bytes(base[16..18].try_into().ok()?);
        let pos_y_rel_f16 = u16::from_le_bytes(base[18..20].try_into().ok()?);
        let pos_z_rel_f16 = u16::from_le_bytes(base[20..22].try_into().ok()?);
        let last_touch_line_index = base[22];
        let flags = base[23];
        if !now_hp.is_finite()
            || !f16_bits_to_f32(pos_x_rel_f16).is_finite()
            || !f16_bits_to_f32(pos_y_rel_f16).is_finite()
            || !f16_bits_to_f32(pos_z_rel_f16).is_finite()
        {
            return None;
        }
        let target_unit_idx = if (flags & 0x20) != 0 {
            if pos >= buf.len() {
                return None;
            }
            let b = buf[pos];
            pos += 1;
            Some(b & 0x7f)
        } else {
            None
        };
        let attacker_unit_idx = if (flags & 0x08) != 0 {
            if pos >= buf.len() {
                return None;
            }
            let b = buf[pos];
            pos += 1;
            Some(b)
        } else {
            None
        };
        items.push(NpcFullSyncItem {
            npc_uid,
            now_hp,
            now_state,
            pos_x_rel_f16,
            pos_y_rel_f16,
            pos_z_rel_f16,
            last_touch_line_index,
            flags,
            is_right: (flags & 0x80) != 0,
            target_unit_idx,
            attacker_unit_idx,
        });
    }
    if pos < buf.len() && !matches!(buf[pos], SUB_OP_NPC_FULL_SYNC..=SUB_OP_USER_SYNC) {
        return None;
    }
    Some((items, pos))
}

/// Encodes a single `0x17` (`SUB_OP_NPC_FULL_SYNC`) wire item (`x2.exe 0x32f8c5e0` layout).
pub fn encode_npc_full_sync_item(item: &NpcFullSyncItem, out: &mut Vec<u8>) {
    let mut base = [0u8; NPC_FULL_SYNC_BASE_BYTES];
    base[0..4].copy_from_slice(&item.npc_uid.to_le_bytes());
    base[9..13].copy_from_slice(&item.now_hp.to_le_bytes());
    base[15] = item.now_state;
    base[16..18].copy_from_slice(&item.pos_x_rel_f16.to_le_bytes());
    base[18..20].copy_from_slice(&item.pos_y_rel_f16.to_le_bytes());
    base[20..22].copy_from_slice(&item.pos_z_rel_f16.to_le_bytes());
    base[22] = item.last_touch_line_index;
    let mut flags = item.flags & !(0x80 | 0x20 | 0x08);
    if item.is_right {
        flags |= 0x80;
    }
    if item.target_unit_idx.is_some() {
        flags |= 0x20;
    }
    if item.attacker_unit_idx.is_some() {
        flags |= 0x08;
    }
    base[23] = flags;
    out.extend_from_slice(&base);
    if let Some(t) = item.target_unit_idx {
        out.push(t & 0x7f);
    }
    if let Some(a) = item.attacker_unit_idx {
        out.push(a);
    }
}

fn read_u8(buf: &[u8], pos: &mut usize) -> Result<u8, CombatSyncDecodeError> {
    if *pos >= buf.len() {
        return Err(CombatSyncDecodeError::TruncatedSubGroupPayload {
            sub_op: SUB_OP_USER_SYNC,
            needed: 1,
            remaining: 0,
        });
    }
    let val = buf[*pos];
    *pos += 1;
    Ok(val)
}

fn read_u16(buf: &[u8], pos: &mut usize) -> Result<u16, CombatSyncDecodeError> {
    let rem = buf.len().saturating_sub(*pos);
    if rem < 2 {
        return Err(CombatSyncDecodeError::TruncatedSubGroupPayload {
            sub_op: SUB_OP_USER_SYNC,
            needed: 2,
            remaining: rem,
        });
    }
    let val = u16::from_le_bytes(buf[*pos..*pos + 2].try_into().unwrap());
    *pos += 2;
    Ok(val)
}

fn read_u32(buf: &[u8], pos: &mut usize) -> Result<u32, CombatSyncDecodeError> {
    let rem = buf.len().saturating_sub(*pos);
    if rem < 4 {
        return Err(CombatSyncDecodeError::TruncatedSubGroupPayload {
            sub_op: SUB_OP_USER_SYNC,
            needed: 4,
            remaining: rem,
        });
    }
    let val = u32::from_le_bytes(buf[*pos..*pos + 4].try_into().unwrap());
    *pos += 4;
    Ok(val)
}

fn read_f32(
    buf: &[u8],
    pos: &mut usize,
    field: &'static str,
) -> Result<f32, CombatSyncDecodeError> {
    let val = f32::from_bits(read_u32(buf, pos)?);
    if !val.is_finite() {
        return Err(CombatSyncDecodeError::NonFiniteFloat { field });
    }
    Ok(val)
}

fn decode_masked<T>(
    mask: u16,
    bit: u16,
    f: impl FnOnce() -> Result<T, CombatSyncDecodeError>,
) -> Result<Option<T>, CombatSyncDecodeError> {
    if (mask & bit) != 0 {
        Ok(Some(f()?))
    } else {
        Ok(None)
    }
}

fn decode_user_sync_item(
    buf: &[u8],
    pos: &mut usize,
    item_frame_seq: u32,
) -> Result<UserSyncItem, CombatSyncDecodeError> {
    let m = read_u16(buf, pos)?;
    Ok(UserSyncItem {
        item_frame_seq,
        delta_mask: m,
        now_state: decode_masked(m, MASK_NOW_STATE, || read_u8(buf, pos))?,
        sub_state: decode_masked(m, MASK_SUB_STATE, || read_u8(buf, pos))?,
        state_change_num: decode_masked(m, MASK_STATE_CHANGE_NUM, || read_u8(buf, pos))?,
        pos_x_rel_f16: decode_masked(m, MASK_POS_X_REL_F16, || read_u16(buf, pos))?,
        pos_y: decode_masked(m, MASK_POS_Y, || read_f32(buf, pos, "pos_y"))?,
        pos_z_rel_f16: decode_masked(m, MASK_POS_Z_REL_F16, || read_u16(buf, pos))?,
        last_touch_line_index: decode_masked(m, MASK_LAST_TOUCH_LINE_INDEX, || read_u8(buf, pos))?,
        now_hp: decode_masked(m, MASK_NOW_HP, || read_f32(buf, pos, "now_hp"))?,
        now_mp: decode_masked(m, MASK_NOW_MP, || read_f32(buf, pos, "now_mp"))?,
        flags: decode_masked(m, MASK_FLAGS_HYPER_MODE, || {
            Ok(UserSyncFlags::from_byte(read_u8(buf, pos)?))
        })?,
        unknown_bit10_i8: decode_masked(m, MASK_UNKNOWN_BIT10_I8, || Ok(read_u8(buf, pos)? as i8))?,
        random_seed: decode_masked(m, MASK_RANDOM_SEED, || read_u16(buf, pos))?,
        unknown_class_bytes: [
            decode_masked(m, MASK_UNKNOWN_CLASS_BYTE_0, || read_u8(buf, pos))?,
            decode_masked(m, MASK_UNKNOWN_CLASS_BYTE_1, || read_u8(buf, pos))?,
            decode_masked(m, MASK_UNKNOWN_CLASS_BYTE_2, || read_u8(buf, pos))?,
        ],
        facing_bitmask: decode_masked(m, MASK_FACING_BITMASK, || read_u32(buf, pos))?,
    })
}

#[derive(Default, Debug)]
struct UnitTrackState {
    seen_order: VecDeque<u32>,
    seen_set: HashSet<u32>,
    last_hp: Option<f32>,
    last_mp: Option<f32>,
    last_hyper_mode_count: Option<u8>,
    last_state: Option<u8>,
    last_unknown_flag_bit6: Option<bool>,
    last_unknown_bit10_i8: Option<i8>,
    last_unknown_class_bytes: [u8; 3],
}

impl UnitTrackState {
    fn record_seq_if_new(&mut self, seq: u32) -> bool {
        if !self.seen_set.insert(seq) {
            return false;
        }
        self.seen_order.push_back(seq);
        if self.seen_order.len() > MAX_DEDUP_WINDOW_PER_UNIT {
            if let Some(evicted) = self.seen_order.pop_front() {
                self.seen_set.remove(&evicted);
            }
        }
        true
    }
}

/// Passive per-unit state tracker for decoded `0x16`/`0x1a` batches.
#[derive(Default, Debug)]
pub struct CombatSyncTracker {
    units: HashMap<i64, UnitTrackState>,
    duplicates_skipped: u64,
    items_processed: u64,
}

impl CombatSyncTracker {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn duplicates_skipped(&self) -> u64 {
        self.duplicates_skipped
    }

    pub fn items_processed(&self) -> u64 {
        self.items_processed
    }

    pub fn ingest_batch(&mut self, batch: &CombatSyncBatch) -> Vec<ObservedCombatSyncDelta> {
        let mut deltas = Vec::new();
        let unit = self.units.entry(batch.sender_unit_uid).or_default();

        for block in &batch.blocks {
            for sub_group in &block.sub_groups {
                let CombatSyncSubGroup::UserSync { items } = sub_group else {
                    continue;
                };
                for item in items {
                    if !unit.record_seq_if_new(item.item_frame_seq) {
                        self.duplicates_skipped += 1;
                        continue;
                    }
                    self.items_processed += 1;
                    deltas.push(apply_user_sync_item(unit, batch.sender_unit_uid, item));
                }
            }
        }
        deltas
    }
}

fn apply_user_sync_item(
    unit: &mut UnitTrackState,
    sender_unit_uid: i64,
    item: &UserSyncItem,
) -> ObservedCombatSyncDelta {
    let hp_delta = unit.last_hp.zip(item.now_hp).map(|(p, c)| c - p);
    if let Some(c) = item.now_hp {
        unit.last_hp = Some(c);
    }
    let mp_delta = unit.last_mp.zip(item.now_mp).map(|(p, c)| c - p);
    if let Some(c) = item.now_mp {
        unit.last_mp = Some(c);
    }
    let curr_hyper = item.flags.map(|f| f.hyper_mode_count);
    let hyper_mode_delta = unit
        .last_hyper_mode_count
        .zip(curr_hyper)
        .map(|(p, c)| (c as i8) - (p as i8));
    if let Some(c) = curr_hyper {
        unit.last_hyper_mode_count = Some(c);
    }
    let prev_state = unit.last_state;
    let state_changed = prev_state.zip(item.now_state).is_some_and(|(p, c)| p != c);
    if let Some(c) = item.now_state {
        unit.last_state = Some(c);
    }
    if let Some(f) = item.flags {
        unit.last_unknown_flag_bit6 = Some(f.unknown_flag_bit6);
    }
    if let Some(v) = item.unknown_bit10_i8 {
        unit.last_unknown_bit10_i8 = Some(v);
    }
    for (idx, b) in item.unknown_class_bytes.iter().enumerate() {
        if let Some(val) = b {
            unit.last_unknown_class_bytes[idx] = *val;
        }
    }

    ObservedCombatSyncDelta {
        authority: OBSERVED_AUTHORITY,
        sender_unit_uid,
        item_frame_seq: item.item_frame_seq,
        delta_mask: item.delta_mask,
        now_hp: unit.last_hp,
        hp_delta,
        now_mp: unit.last_mp,
        mp_delta,
        hyper_mode_count: unit.last_hyper_mode_count,
        hyper_mode_delta,
        now_state: unit.last_state,
        prev_state,
        state_changed,
        unknown_flag_bit6: unit.last_unknown_flag_bit6,
        unknown_bit10_i8: unit.last_unknown_bit10_i8,
        unknown_class_bytes: unit.last_unknown_class_bytes,
    }
}

/// Synthetic protocol-spec encoder helper for round-trip fixture testing.
pub fn encode_0x16_batch_for_test(
    sender_unit_uid: i64,
    frame_seq: u32,
    blocks: &[(&[CombatSyncSubGroup], bool)],
) -> Vec<u8> {
    let mut out = Vec::with_capacity(64);
    out.push(UDP_OP_COMBAT_SYNC_BATCH);
    out.extend_from_slice(&sender_unit_uid.to_le_bytes());
    out.extend_from_slice(&frame_seq.to_le_bytes());

    for (sub_groups, compress) in blocks {
        let mut raw_block = Vec::new();
        for sg in *sub_groups {
            match sg {
                CombatSyncSubGroup::UserSync { items } => {
                    raw_block.push(SUB_OP_USER_SYNC);
                    raw_block.push(items.len() as u8);
                    for item in items {
                        encode_user_sync_item(item, &mut raw_block);
                    }
                }
                CombatSyncSubGroup::NpcFullSync { items } => {
                    raw_block.push(SUB_OP_NPC_FULL_SYNC);
                    raw_block.push(items.len() as u8);
                    for item in items {
                        encode_npc_full_sync_item(item, &mut raw_block);
                    }
                }
                CombatSyncSubGroup::Skipped {
                    sub_op,
                    count,
                    raw_len,
                } => {
                    raw_block.push(*sub_op);
                    raw_block.push(*count);
                    raw_block.extend(std::iter::repeat_n(0x5au8, *raw_len));
                }
            }
        }
        if *compress {
            let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
            enc.write_all(&raw_block).expect("zlib write");
            let compressed = enc.finish().expect("zlib finish");
            let hdr = 0x8000u16 | (compressed.len() as u16 & 0x7fff);
            out.extend_from_slice(&hdr.to_le_bytes());
            out.extend_from_slice(&compressed);
        } else {
            let hdr = raw_block.len() as u16 & 0x7fff;
            out.extend_from_slice(&hdr.to_le_bytes());
            out.extend_from_slice(&raw_block);
        }
    }
    out
}

pub(crate) fn encode_user_sync_item(item: &UserSyncItem, out: &mut Vec<u8>) {
    fn put_u8(m: &mut u16, out: &mut Vec<u8>, bit: u16, v: Option<u8>) {
        if let Some(x) = v {
            *m |= bit;
            out.push(x);
        }
    }
    fn put_u16(m: &mut u16, out: &mut Vec<u8>, bit: u16, v: Option<u16>) {
        if let Some(x) = v {
            *m |= bit;
            out.extend_from_slice(&x.to_le_bytes());
        }
    }
    fn put_f32(m: &mut u16, out: &mut Vec<u8>, bit: u16, v: Option<f32>) {
        if let Some(x) = v {
            *m |= bit;
            out.extend_from_slice(&x.to_le_bytes());
        }
    }
    let mask_offset = out.len();
    out.extend_from_slice(&0u16.to_le_bytes());
    let mut m = 0u16;
    put_u8(&mut m, out, MASK_NOW_STATE, item.now_state);
    put_u8(&mut m, out, MASK_SUB_STATE, item.sub_state);
    put_u8(&mut m, out, MASK_STATE_CHANGE_NUM, item.state_change_num);
    put_u16(&mut m, out, MASK_POS_X_REL_F16, item.pos_x_rel_f16);
    put_f32(&mut m, out, MASK_POS_Y, item.pos_y);
    put_u16(&mut m, out, MASK_POS_Z_REL_F16, item.pos_z_rel_f16);
    put_u8(
        &mut m,
        out,
        MASK_LAST_TOUCH_LINE_INDEX,
        item.last_touch_line_index,
    );
    put_f32(&mut m, out, MASK_NOW_HP, item.now_hp);
    put_f32(&mut m, out, MASK_NOW_MP, item.now_mp);
    put_u8(
        &mut m,
        out,
        MASK_FLAGS_HYPER_MODE,
        item.flags.map(UserSyncFlags::to_byte),
    );
    put_u8(
        &mut m,
        out,
        MASK_UNKNOWN_BIT10_I8,
        item.unknown_bit10_i8.map(|v| v as u8),
    );
    put_u16(&mut m, out, MASK_RANDOM_SEED, item.random_seed);
    put_u8(
        &mut m,
        out,
        MASK_UNKNOWN_CLASS_BYTE_0,
        item.unknown_class_bytes[0],
    );
    put_u8(
        &mut m,
        out,
        MASK_UNKNOWN_CLASS_BYTE_1,
        item.unknown_class_bytes[1],
    );
    put_u8(
        &mut m,
        out,
        MASK_UNKNOWN_CLASS_BYTE_2,
        item.unknown_class_bytes[2],
    );
    if let Some(x) = item.facing_bitmask {
        m |= MASK_FACING_BITMASK;
        out.extend_from_slice(&x.to_le_bytes());
    }
    out[mask_offset..mask_offset + 2].copy_from_slice(&m.to_le_bytes());
}

// [WASM DIVERGENCE #3]: Server-only `validate_combat_sync_for_cheats` wrapper (lines 911..924
// of joyswordcloud @ 7402646) omitted from client mirror; all 0x16/0x1a decoders verbatim.

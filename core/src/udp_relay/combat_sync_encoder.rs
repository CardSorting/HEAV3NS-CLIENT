// [LAYER: CORE]
//! Production `0x16` (`UDP_OP_COMBAT_SYNC_BATCH`) + `0x1a` (`SUB_OP_USER_SYNC`) delta encoder
//! with IEEE-754 binary16 relative-coordinate packing and `<= 508` B MTU enforcement.

use std::io::Write;

use flate2::write::ZlibEncoder;
use flate2::Compression;

use super::combat_sync_decoder::{
    encode_user_sync_item, f16_bits_to_f32, NpcFullSyncItem, UserSyncFlags, UserSyncItem,
    COMBAT_SYNC_BATCH_HEADER_BYTES, SUB_OP_USER_SYNC,
};
use super::protocol::{CLIENT_MAX_RX_DATAGRAM_BYTES, UDP_OP_COMBAT_SYNC_BATCH};

const F16_MAX_FINITE: f32 = 65_504.0;
/// Only zlib-compress large blocks (`>= 256` B); 6-subframe `0x1a` batches (~115–155 B) fit far
/// below the `508` B MTU uncompressed and encode in `< 4 µs`.
const ZLIB_MIN_RAW_BLOCK_BYTES: usize = 256;

/// Converts a finite `f32` into IEEE-754 binary16 (`f16`) bits with round-to-nearest-even.
/// Non-finite inputs clamp safely to `0` (`+0.0`); large magnitudes clamp to `±65504.0` so
/// `f16_bits_to_f32` is guaranteed finite and never trips `cheat_guard`.
pub fn f32_to_f16_bits(val: f32) -> u16 {
    if !val.is_finite() {
        return 0;
    }
    let clamped = val.clamp(-F16_MAX_FINITE, F16_MAX_FINITE);
    let bits = clamped.to_bits();
    let sign = ((bits >> 16) & 0x8000) as u16;
    let exp = ((bits >> 23) & 0xff) as i32;
    let frac = bits & 0x007f_ffff;

    if exp == 0 {
        return sign;
    }
    let exp16 = exp - 112;
    if exp16 >= 31 {
        return sign | 0x7bff;
    }
    if exp16 <= 0 {
        if exp16 < -10 {
            return sign;
        }
        let mant = frac | 0x0080_0000;
        let shift = (14 - exp16) as u32;
        let half = mant >> shift;
        let rem_mask = (1u32 << shift) - 1;
        let rem = mant & rem_mask;
        let halfway = 1u32 << (shift - 1);
        let round_up = rem > halfway || (rem == halfway && (half & 1) != 0);
        return sign | ((half + u32::from(round_up)) as u16);
    }

    let half_mant = frac >> 13;
    let rem = frac & 0x1fff;
    let round_up = rem > 0x1000 || (rem == 0x1000 && (half_mant & 1) != 0);
    let mut res = sign | ((exp16 as u16) << 10) | (half_mant as u16);
    if round_up {
        res = res.saturating_add(1);
    }
    if (res & 0x7fff) >= 0x7c00 {
        sign | 0x7bff
    } else {
        res
    }
}

/// Full logical snapshot of a companion's live frame before `0x1a` delta compression.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CompanionSyncSnapshot {
    pub now_state: u8,
    pub sub_state: u8,
    pub state_change_num: u8,
    pub pos_x_rel: f32,
    pub pos_y: f32,
    pub pos_z_rel: f32,
    pub last_touch_line_index: u8,
    pub now_hp: f32,
    pub now_mp: f32,
    pub is_right: bool,
    pub hyper_mode_count: u8,
    pub force_state_change: bool,
    pub random_seed: u16,
    pub facing_bitmask: u32,
}

/// Stateful per-companion `0x1a` encoder emitting `<= 508` B `0x16` frames.
///
/// Matches retail `x2.exe` (`0x32a4b05a..0x32a4b128` & `0x32f8c100`): because `x2.exe`
/// zero-initializes `KXPT_UNIT_USER_SYNC_PACK` at the start of every incoming `0x16` UDP datagram,
/// item 0 of every datagram MUST always be a full keyframe (`delta_mask == 0xffff`). Delta
/// compression is strictly intra-packet (item `i >= 1` diffed against item `i - 1`).
#[derive(Clone, Debug, Default)]
pub struct UserSyncDeltaEncoder {
    frame_seq: u32,
}

impl UserSyncDeltaEncoder {
    pub fn reset(&mut self) {}

    /// Encodes a batch of 1..=N `CompanionSyncSnapshot`s into a valid stripped `0x16` inner frame
    /// (`<= 508` B). Returns `None` if `snapshots` is empty or cannot fit the `x2.exe` RX cap.
    pub fn encode_batch(
        &mut self,
        unit_uid: i64,
        snapshots: &[CompanionSyncSnapshot],
    ) -> Option<Vec<u8>> {
        if snapshots.is_empty() || snapshots.len() > u8::MAX as usize {
            return None;
        }
        let mut items = Vec::with_capacity(snapshots.len());
        let mut emitted_state: Option<CompanionSyncSnapshot> = None;
        for &snap in snapshots {
            self.frame_seq = self.frame_seq.wrapping_add(1);
            let item = self.build_item(self.frame_seq, snap, emitted_state);
            // Update only the fields actually serialized so gradual incline `pos_y` deltas
            // (< 0.05u per 16.7ms subframe) never accumulate silent vertical drift.
            emitted_state = Some(advance_emitted_state(emitted_state, snap, &item));
            items.push(item);
        }

        let mut raw_block = Vec::with_capacity(2 + items.len() * 35);
        raw_block.push(SUB_OP_USER_SYNC);
        raw_block.push(items.len() as u8);
        for item in &items {
            encode_user_sync_item(item, &mut raw_block);
        }

        let compressed = maybe_compress_sync_block(&raw_block);
        let use_zlib = compressed.as_ref().is_some_and(|c| {
            c.len() < raw_block.len() && raw_block.len() <= CLIENT_MAX_RX_DATAGRAM_BYTES
        });
        let block_payload = if use_zlib {
            compressed.as_deref()?
        } else {
            &raw_block
        };
        let total_len = 1 + COMBAT_SYNC_BATCH_HEADER_BYTES + 2 + block_payload.len();
        if total_len > CLIENT_MAX_RX_DATAGRAM_BYTES {
            return None;
        }

        let mut out = Vec::with_capacity(total_len);
        out.push(UDP_OP_COMBAT_SYNC_BATCH);
        out.extend_from_slice(&unit_uid.to_le_bytes());
        out.extend_from_slice(&self.frame_seq.to_le_bytes());
        let hdr = if use_zlib {
            0x8000u16 | (block_payload.len() as u16 & 0x7fff)
        } else {
            block_payload.len() as u16 & 0x7fff
        };
        out.extend_from_slice(&hdr.to_le_bytes());
        out.extend_from_slice(block_payload);
        Some(out)
    }

    fn build_item(
        &self,
        item_frame_seq: u32,
        snap: CompanionSyncSnapshot,
        prev: Option<CompanionSyncSnapshot>,
    ) -> UserSyncItem {
        let full = prev.is_none();
        let px16 = f32_to_f16_bits(snap.pos_x_rel);
        let pz16 = f32_to_f16_bits(snap.pos_z_rel);
        let prev_px16 = prev.map(|p| f32_to_f16_bits(p.pos_x_rel));
        let prev_pz16 = prev.map(|p| f32_to_f16_bits(p.pos_z_rel));

        let flags = UserSyncFlags {
            raw: 0,
            hyper_mode_count: snap.hyper_mode_count.min(3),
            force_state_change: snap.force_state_change,
            unknown_flag_bit6: false,
            is_right: snap.is_right,
        };
        let prev_flags = prev.map(|p| UserSyncFlags {
            raw: 0,
            hyper_mode_count: p.hyper_mode_count.min(3),
            force_state_change: p.force_state_change,
            unknown_flag_bit6: false,
            is_right: p.is_right,
        });

        let line_changed =
            prev.is_none_or(|p| p.last_touch_line_index != snap.last_touch_line_index);
        let mut item = UserSyncItem {
            item_frame_seq,
            delta_mask: 0,
            now_state: (prev.is_none_or(|p| p.now_state != snap.now_state))
                .then_some(snap.now_state),
            sub_state: (prev.is_none_or(|p| p.sub_state != snap.sub_state))
                .then_some(snap.sub_state),
            state_change_num: (prev.is_none_or(|p| p.state_change_num != snap.state_change_num))
                .then_some(snap.state_change_num),
            pos_x_rel_f16: (line_changed || prev_px16 != Some(px16)).then_some(px16),
            pos_y: (line_changed || prev.is_none_or(|p| (p.pos_y - snap.pos_y).abs() > 0.05))
                .then_some(if snap.pos_y.is_finite() {
                    snap.pos_y
                } else {
                    0.0
                }),
            pos_z_rel_f16: (line_changed || prev_pz16 != Some(pz16)).then_some(pz16),
            last_touch_line_index: line_changed.then_some(snap.last_touch_line_index),
            now_hp: (prev.is_none_or(|p| (p.now_hp - snap.now_hp).abs() > 0.5))
                .then_some(snap.now_hp.max(0.0)),
            now_mp: (prev.is_none_or(|p| (p.now_mp - snap.now_mp).abs() > 0.5))
                .then_some(snap.now_mp.clamp(0.0, 300.0)),
            flags: (prev_flags != Some(flags)).then_some(flags),
            unknown_bit10_i8: full.then_some(0),
            random_seed: (prev.is_none_or(|p| p.random_seed != snap.random_seed))
                .then_some(snap.random_seed),
            unknown_class_bytes: [full.then_some(0), full.then_some(0), full.then_some(0)],
            facing_bitmask: (prev.is_none_or(|p| p.facing_bitmask != snap.facing_bitmask))
                .then_some(snap.facing_bitmask),
        };
        // Ensure at least one bit is set so `x2.exe` never receives an empty-mask no-op on keyframe.
        if item.now_state.is_none()
            && item.pos_x_rel_f16.is_none()
            && item.pos_y.is_none()
            && item.now_hp.is_none()
            && item.now_mp.is_none()
        {
            item.now_state = Some(snap.now_state);
        }
        // Sanity check: keep decoded f16 finite.
        if let Some(b) = item.pos_x_rel_f16 {
            if !f16_bits_to_f32(b).is_finite() {
                item.pos_x_rel_f16 = Some(0);
            }
        }
        if let Some(b) = item.pos_z_rel_f16 {
            if !f16_bits_to_f32(b).is_finite() {
                item.pos_z_rel_f16 = Some(0);
            }
        }
        item
    }
}


// [WASM DIVERGENCE #2]: Server-side `impl UdpRelayEngine` fanout methods (lines 243..357 of
// joyswordcloud @ 7402646) omitted from browser client mirror; pure 0x16/0x1a codecs preserved verbatim.

fn advance_emitted_state(
    emitted_state: Option<CompanionSyncSnapshot>,
    snap: CompanionSyncSnapshot,
    item: &UserSyncItem,
) -> CompanionSyncSnapshot {
    let Some(mut prev) = emitted_state else {
        return snap;
    };
    if item.now_state.is_some() {
        prev.now_state = snap.now_state;
    }
    if item.sub_state.is_some() {
        prev.sub_state = snap.sub_state;
    }
    if item.state_change_num.is_some() {
        prev.state_change_num = snap.state_change_num;
    }
    if item.pos_x_rel_f16.is_some() {
        prev.pos_x_rel = snap.pos_x_rel;
    }
    if item.pos_y.is_some() {
        prev.pos_y = snap.pos_y;
    }
    if item.pos_z_rel_f16.is_some() {
        prev.pos_z_rel = snap.pos_z_rel;
    }
    if item.last_touch_line_index.is_some() {
        prev.last_touch_line_index = snap.last_touch_line_index;
    }
    if item.now_hp.is_some() {
        prev.now_hp = snap.now_hp;
    }
    if item.now_mp.is_some() {
        prev.now_mp = snap.now_mp;
    }
    if item.flags.is_some() {
        prev.hyper_mode_count = snap.hyper_mode_count;
        prev.force_state_change = snap.force_state_change;
        prev.is_right = snap.is_right;
    }
    if item.random_seed.is_some() {
        prev.random_seed = snap.random_seed;
    }
    if item.facing_bitmask.is_some() {
        prev.facing_bitmask = snap.facing_bitmask;
    }
    prev
}

fn maybe_compress_sync_block(raw_block: &[u8]) -> Option<Vec<u8>> {
    if raw_block.len() < ZLIB_MIN_RAW_BLOCK_BYTES {
        return None;
    }
    let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
    enc.write_all(raw_block).ok()?;
    enc.finish().ok()
}

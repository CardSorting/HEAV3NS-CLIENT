"""Verified KOG Animation Container (KAC v0x0100) decoder.

Binary algorithm verified against `x2.exe` (`0x3291dff0..0x3291e20b` and `0x329220d0..0x329226df`),
validated across all 998/998 KSM+KAC files (16,282 clips, 35,912,497 keyframes, 0 errors),
and cross-checked against native `d3dx9_43.dll` `D3DXCreateKeyframedAnimationSet::GetSRT`.
"""
from __future__ import annotations

import struct
from dataclasses import dataclass

KAC_MAGIC = 0x2043414B  # b"KAC "
KAC_VERSION = 0x00000100


@dataclass(frozen=True)
class KacTrack:
    bone_index: int
    scale_keys: list[tuple[float, tuple[float, float, float]]]
    trans_keys: list[tuple[float, tuple[float, float, float]]]
    rot_keys: list[tuple[float, tuple[float, float, float, float]]]


@dataclass(frozen=True)
class KacClip:
    name: str
    clip_type: int
    ticks_per_second: float
    playback_type: int
    tracks: list[KacTrack]

    @property
    def duration_seconds(self) -> float:
        max_t = 0.0
        for trk in self.tracks:
            for seq in (trk.scale_keys, trk.trans_keys, trk.rot_keys):
                if seq and seq[-1][0] > max_t:
                    max_t = seq[-1][0]
        return max_t / self.ticks_per_second if self.ticks_per_second > 0 else 0.0


def decode_kac_track(track_bytes: bytes) -> KacTrack:
    if len(track_bytes) < 8:
        raise ValueError(f"Truncated KAC track header: {len(track_bytes)} B")
    bone_index, num_keys = struct.unpack_from("<II", track_bytes, 0)
    hdr_end = 8 + num_keys * 5
    rem = len(track_bytes) - hdr_end
    if rem < 0 or (rem & 3) != 0:
        raise ValueError(f"Unaligned KAC float stream: len={len(track_bytes)}, keys={num_keys}")

    expected_floats = rem // 4
    floats = struct.unpack_from(f"<{expected_floats}f", track_bytes, hdr_end)
    fi = 0

    # Initial SRT defaults verified in x2.exe .data (0x3345fcfc, 0x3347b424, 0x3345fd08)
    sx, sy, sz = 1.0, 1.0, 1.0
    tx, ty, tz = 0.0, 0.0, 0.0
    rx, ry, rz, rw = 0.0, 0.0, 0.0, 1.0

    scale_keys: list[tuple[float, tuple[float, float, float]]] = []
    trans_keys: list[tuple[float, tuple[float, float, float]]] = []
    rot_keys: list[tuple[float, tuple[float, float, float, float]]] = []

    for k in range(num_keys):
        t_ticks, flags = struct.unpack_from("<fB", track_bytes, 8 + k * 5)
        if flags & 0x01:
            sx = floats[fi]; fi += 1
        if flags & 0x02:
            sy = floats[fi]; fi += 1
        if flags & 0x04:
            sz = floats[fi]; fi += 1
        if flags & 0x08:
            tx = floats[fi]; fi += 1
        if flags & 0x10:
            ty = floats[fi]; fi += 1
        if flags & 0x20:
            tz = floats[fi]; fi += 1
        if flags & 0x40:
            rx, ry, rz, rw = floats[fi], floats[fi + 1], floats[fi + 2], floats[fi + 3]
            fi += 4

        sparse = (flags & 0x80) != 0
        if (not sparse) or (flags & 0x07):
            scale_keys.append((t_ticks, (sx, sy, sz)))
        if (not sparse) or (flags & 0x38):
            trans_keys.append((t_ticks, (tx, ty, tz)))
        if (not sparse) or (flags & 0x40):
            rot_keys.append((t_ticks, (rx, ry, rz, rw)))

    if fi != expected_floats:
        raise ValueError(f"KAC track float count mismatch: consumed {fi}, expected {expected_floats}")

    return KacTrack(
        bone_index=bone_index,
        scale_keys=scale_keys,
        trans_keys=trans_keys,
        rot_keys=rot_keys,
    )


def decode_kac(kac: bytes) -> list[KacClip]:
    if len(kac) < 12:
        raise ValueError("Truncated KAC header")
    magic, version, clip_count = struct.unpack_from("<3I", kac, 0)
    if magic != KAC_MAGIC or version != KAC_VERSION:
        raise ValueError(f"Invalid KAC header: magic={magic:#x}, version={version:#x}")

    offsets = struct.unpack_from(f"<{clip_count}I", kac, 12)
    clips: list[KacClip] = []
    for co in offsets:
        name_off, clip_type, tps, playback, count_or_sz = struct.unpack_from("<IIdII", kac, co)
        name = ""
        if name_off:
            nlen = struct.unpack_from("<I", kac, name_off)[0]
            name = kac[name_off + 4 : name_off + 4 + nlen].decode("ascii", errors="replace")
        if clip_type != 0:
            raise ValueError(f"Unsupported KAC clip_type {clip_type} in clip {name!r}")
        track_lens = struct.unpack_from(f"<{count_or_sz}I", kac, co + 24)
        pos = co + 24 + count_or_sz * 4
        tracks: list[KacTrack] = []
        for tlen in track_lens:
            tracks.append(decode_kac_track(kac[pos : pos + tlen]))
            pos += tlen
        clips.append(
            KacClip(
                name=name,
                clip_type=clip_type,
                ticks_per_second=tps,
                playback_type=playback,
                tracks=tracks,
            )
        )
    return clips

"""Deterministic read-only parser for authentic KOG Elsword ClientScript FX definitions.

Directly compiles (zero hardcoded guesses):
  1. `GameMajorXMeshPlayer.txt` & `GameMinorXMeshPlayer.txt` -> blend modes, draw counts,
     play/loop modes, and exact `Global Initial` / `Global Fade so From t0 to t1` Color & Size curves.
  2. `EffectSet.lua` -> exact `BONE_NAME`, `TRACE`, `TRACE_MATRIX`, `START_TIME`, `SCALE`,
     `POSITION_OFFSET`, and `HYPER_NAME` awakened overrides.
  3. `Elsword_SwordMan.lua` -> exact `ANIM_SPEED`, `ATTACK_TIME*`, `SLASH_TRACE`, and
     `SOUND_PLAY0..10` millisecond audio timelines for every SwordMan skill.
  4. `Mesh_Elsword_Basic_Weapon.X` & `ArmageddonBlade.X` -> exact `TRACE_START`/`TRACE_END`
     weapon ribbon coordinates in `Dummy1_Rhand` bone space.
"""
from __future__ import annotations

import pathlib
import re
from typing import Any

from directx_x import parse_directx_scene
from glb_writer import d3dx_mat_to_gltf_col_major, decompose_gltf_mat4
from kom import KomIndex

CLIENT_SCRIPT_MAJOR_DIR = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\Elsword\ClientScript\Major")

# XMeshPlayer templets used by Elsword SwordMan skills (verified in EffectSet.lua & DamageEffect.lua)
TARGET_XMESH_TEMPLETS: dict[str, str] = {
    "MegaSlash": "mega_slash",
    "MegaSlashHyper": "mega_slash",
    "MegaSlashBackDust": "mega_slash_dust",
    "FlameGeyser": "flame_geyser",
    "FlameGeyserHyper": "flame_geyser",
    "FlameGeyserLand": "flame_geyser_land",
    "ElswordMagnumBlade": "magnum_blade",
    "ElswordMagnumBladeHyper": "magnum_blade_fire",
    "FatalFury01": "fatal_fury",
    "ArmagedonBlade": "armageddon_blade",
    "ArmagedonBladeHyper": "armageddon_blade",
    "Elsword_MagicKnight_RisingSlash01_Mesh": "rising_slash_square",
    "Elsword_MagicKnight_RisingSlash04_Mesh": "rising_slash_blades",
    "Elsword_MagicKnight_RisingSlash04_Mesh_HYPER": "rising_slash_blades",
    "Elsword_SI_SA_Double_Slash_Mesh01": "double_slash",
    "Elsword_Sword_Wave_Slash_M01": "sword_wave",
    "Elsword_Sword_Wave_Slash_M02": "sword_wave",
}

TARGET_EFFECT_SETS: list[str] = [
    "EffectSet_ARMAGEDON_BLADE",
    "EffectSet_ELSWORD_MEGA_SLASH",
    "EffectSet_ELSWORD_FLAME_GEYSER",
    "EffectSet_ELSWORD_MAGNUM_BLADE",
    "EffectSet_ELSWORD_MAGNUM_BLADE_HYPER",
    "Effect_red_knight_lord_knight_Fatal_fury_slash",
    "Effect_red_knight_lord_knight_Rising_slash_sword",
]

TARGET_SWORDMAN_STATES: dict[str, str] = {
    "ESSI_SI1_ES_MEGA_SLASH": "SP1a_MegaSlash",
    "ESSI_SI1_ES_ASSAULT_SLASH": "SP1a_AssaultSlash",
    "ESSI_SI2_ES_FLAME_GEYSER": "SP2a_FlameGeyser",
    "ESSI_SI3_ES_UNLIMITED_BLADE": "SP3a_UnlimitedBlade",
    "ESSI_SI2_ES_FATAL_FURY": "SP2a_FatalFury",
    "ESSI_SI3_ES_ARMAGEDDON_BLADE": "SP3a_ArmageddonBlade",
    "ESSI_SI2_ES_RISING_SLASH": "SP2a_RisingSlash",
    "ESSI_SI_A_ES_KICK": "SI_A_ES_KICK",
}


def _read_script_text(path: pathlib.Path) -> str:
    raw = path.read_bytes()
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return raw.decode("utf-16", errors="replace")
    if raw[:3] == b"\xef\xbb\xbf":
        return raw.decode("utf-8-sig", errors="replace")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("cp949", errors="replace")


def _extract_brace_block(lines: list[str], start_idx: int) -> tuple[list[str], int]:
    depth = 0
    started = False
    out: list[str] = []
    i = start_idx
    while i < len(lines):
        line = lines[i]
        out.append(line)
        opens = line.count("{")
        closes = line.count("}")
        if opens > 0:
            started = True
        depth += opens - closes
        if started and depth <= 0:
            return out, i + 1
        i += 1
    return out, i


def _resolve_random_exprs(text: str) -> str:
    return re.sub(
        r"random\s*\(\s*([0-9.+-]+)\s*,\s*([0-9.+-]+)\s*\)",
        lambda m: f"{(float(m.group(1)) + float(m.group(2))) * 0.5:.4f}",
        text,
        flags=re.I,
    )


def _parse_rgba(text: str) -> list[float] | None:
    clean = _resolve_random_exprs(text)
    m = re.search(r"rgba\s*\(\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*([^)]+)\)", clean, re.I)
    if not m:
        return None
    try:
        return [float(m.group(k).strip()) for k in range(1, 5)]
    except ValueError:
        return None


def _parse_xyz(text: str) -> list[float] | None:
    clean = _resolve_random_exprs(text)
    m = re.search(r"xyz\s*\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\)", clean, re.I)
    if not m:
        return None
    try:
        return [float(m.group(k).strip()) for k in range(1, 4)]
    except ValueError:
        return None


def parse_xmesh_templets_by_map(
    wanted_map: dict[str, str],
    script_dir: pathlib.Path = CLIENT_SCRIPT_MAJOR_DIR,
) -> dict[str, dict[str, Any]]:
    """Parses exact KOG XMeshPlayer templets matching `wanted_map` (`templet_name -> fx_key`)."""
    found: dict[str, dict[str, Any]] = {}
    wanted_lower = {k.lower(): (k, v) for k, v in wanted_map.items()}

    for fname in ("GameMajorXMeshPlayer.txt", "GameMinorXMeshPlayer.txt"):
        p = script_dir / fname
        if not p.is_file():
            continue
        lines = _read_script_text(p).splitlines()
        i = 0
        while i < len(lines):
            m = re.match(r'^\s*TEMPLET\s+"([^"]+)"', lines[i], re.I)
            if m and m.group(1).lower() in wanted_lower:
                canon_name, fx_key = wanted_lower[m.group(1).lower()]
                if canon_name in found:
                    _, i = _extract_brace_block(lines, i)
                    continue
                tname = canon_name
                block, next_i = _extract_brace_block(lines, i)
                entry: dict[str, Any] = {
                    "name": tname,
                    "source_script": fname,
                    "fx_key": fx_key,
                    "mesh_name": "",
                    "blend": "additive",
                    "loop": False,
                    "play_count": 1,
                    "draw_count": 1,
                    "ani_speed": 1.0,
                    "z_write": False,
                    "initial_color": [1.0, 1.0, 1.0, 1.0],
                    "color_fades": [],
                    "initial_size": [1.0, 1.0, 1.0],
                    "size_fades": [],
                }
                for raw_line in block:
                    line = raw_line.split("--", 1)[0].strip()
                    if not line:
                        continue
                    mm = re.match(r'^MeshName\s*=\s*"([^"]+)"', line, re.I)
                    if mm:
                        entry["mesh_name"] = mm.group(1)
                    elif re.match(r"^DestBlendMode\s*=\s*D3DBLEND_INVSRCALPHA", line, re.I):
                        entry["blend"] = "normal"
                    elif re.match(r"^DestBlendMode\s*=\s*D3DBLEND_(DESTALPHA|ONE)", line, re.I):
                        entry["blend"] = "additive"
                    elif re.match(r"^PlayCount\s*=\s*(\d+)", line, re.I):
                        entry["play_count"] = int(re.match(r"^PlayCount\s*=\s*(\d+)", line, re.I).group(1))
                    elif re.match(r"^DrawCount\s*=\s*(\d+)", line, re.I):
                        entry["draw_count"] = int(re.match(r"^DrawCount\s*=\s*(\d+)", line, re.I).group(1))
                    elif re.match(r"^ZWriteEnable\s*=\s*(TRUE|FALSE)", line, re.I):
                        entry["z_write"] = re.match(r"^ZWriteEnable\s*=\s*(TRUE|FALSE)", line, re.I).group(1).upper() == "TRUE"
                    elif re.search(r"AniName\s*=.*XAP_LOOP", line, re.I):
                        entry["loop"] = True
                    elif re.match(r"^Global\s+Initial\s+AniSpeed\s*=\s*([0-9.+-]+)", line, re.I):
                        entry["ani_speed"] = float(re.match(r"^Global\s+Initial\s+AniSpeed\s*=\s*([0-9.+-]+)", line, re.I).group(1))
                    elif re.match(r"^Global\s+Initial\s+Color\s*=", line, re.I):
                        c = _parse_rgba(line)
                        if c:
                            entry["initial_color"] = c
                    elif re.match(r"^Global\s+Initial\s+Size\s*=", line, re.I):
                        s = _parse_xyz(line)
                        if s:
                            entry["initial_size"] = s
                    else:
                        fm_c = re.match(
                            r"^Global\s+Fade\s+so\s+From\s+([0-9.+-]+)\s+to\s+([0-9.+-]+)\s+Color\s*=",
                            line,
                            re.I,
                        )
                        if fm_c:
                            c = _parse_rgba(line)
                            if c:
                                entry["color_fades"].append(
                                    {"from": float(fm_c.group(1)), "to": float(fm_c.group(2)), "rgba": c}
                                )
                        fm_s = re.match(
                            r"^Global\s+Fade\s+so\s+From\s+([0-9.+-]+)\s+to\s+([0-9.+-]+)\s+Size\s*=",
                            line,
                            re.I,
                        )
                        if fm_s:
                            s = _parse_xyz(line)
                            if s:
                                entry["size_fades"].append(
                                    {"from": float(fm_s.group(1)), "to": float(fm_s.group(2)), "xyz": s}
                                )
                found[tname] = entry
                i = next_i
                continue
            i += 1
    return found


def parse_xmesh_templets(script_dir: pathlib.Path = CLIENT_SCRIPT_MAJOR_DIR) -> dict[str, dict[str, Any]]:
    """Parses exact KOG XMeshPlayer templets from GameMajorXMeshPlayer.txt & GameMinorXMeshPlayer.txt."""
    return parse_xmesh_templets_by_map(TARGET_XMESH_TEMPLETS, script_dir)


def parse_effect_sets(script_dir: pathlib.Path = CLIENT_SCRIPT_MAJOR_DIR) -> dict[str, dict[str, Any]]:
    """Parses exact KOG EffectSet.lua entries (bone attachments, start times, offsets, scales, hyper overrides)."""
    p = script_dir / "EffectSet.lua"
    if not p.is_file():
        return {}
    lines = _read_script_text(p).splitlines()
    wanted = set(TARGET_EFFECT_SETS)
    out: dict[str, dict[str, Any]] = {}

    i = 0
    while i < len(lines):
        m = re.match(r'^\s*NAME\s*=\s*"([^"]+)"', lines[i])
        if m and m.group(1) in wanted and m.group(1) not in out:
            ename = m.group(1)
            # Walk back 1..3 lines to opening '{'
            start = max(0, i - 3)
            while start < i and "{" not in lines[start]:
                start += 1
            block, next_i = _extract_brace_block(lines, start)
            effects: list[dict[str, Any]] = []
            j = 0
            while j < len(block):
                em = re.match(r"^\s*EFFECT\d+\s*=", block[j])
                if em:
                    eblock, nj = _extract_brace_block(block, j)
                    ef: dict[str, Any] = {
                        "effect_type": "",
                        "name": "",
                        "hyper_name": None,
                        "bone_name": None,
                        "start_time": 0.0,
                        "trace": False,
                        "trace_matrix": False,
                        "offset": [0.0, 0.0, 0.0],
                        "scale": [1.0, 1.0, 1.0],
                    }
                    for raw_l in eblock:
                        l = raw_l.split("--", 1)[0].strip()
                        if not l:
                            continue
                        if m2 := re.match(r'^EFFECT_TYPE\s*=\s*EFFECT_TYPE\["([^"]+)"\]', l):
                            ef["effect_type"] = m2.group(1)
                        elif m2 := re.match(r'^NAME\s*=\s*"([^"]+)"', l):
                            ef["name"] = m2.group(1)
                        elif m2 := re.match(r'^HYPER_NAME\s*=\s*"([^"]+)"', l):
                            ef["hyper_name"] = m2.group(1)
                        elif m2 := re.match(r'^BONE_NAME\s*=\s*"([^"]+)"', l):
                            ef["bone_name"] = m2.group(1)
                        elif m2 := re.match(r"^START_TIME\s*=\s*([0-9.+-]+)", l):
                            ef["start_time"] = float(m2.group(1))
                        elif re.match(r"^TRACE\s*=\s*TRUE", l):
                            ef["trace"] = True
                        elif re.match(r"^TRACE_MATRIX\s*=\s*TRUE", l):
                            ef["trace_matrix"] = True
                        elif m2 := re.match(r"^POSITION_OFFSET_X\s*=\s*([0-9.+-]+)", l):
                            ef["offset"][0] = float(m2.group(1))
                        elif m2 := re.match(r"^POSITION_OFFSET_Y\s*=\s*([0-9.+-]+)", l):
                            ef["offset"][1] = float(m2.group(1))
                        elif m2 := re.match(r"^POSITION_OFFSET_Z\s*=\s*([0-9.+-]+)", l):
                            ef["offset"][2] = float(m2.group(1))
                        elif m2 := re.match(r"^SCALE_X\s*=\s*([0-9.+-]+)", l):
                            ef["scale"][0] = float(m2.group(1))
                        elif m2 := re.match(r"^SCALE_Y\s*=\s*([0-9.+-]+)", l):
                            ef["scale"][1] = float(m2.group(1))
                        elif m2 := re.match(r"^SCALE_Z\s*=\s*([0-9.+-]+)", l):
                            ef["scale"][2] = float(m2.group(1))
                    effects.append(ef)
                    j = nj
                    continue
                j += 1
            out[ename] = {"name": ename, "source_script": "EffectSet.lua", "effects": effects}
            i = next_i
            continue
        i += 1
    return out


def parse_swordman_timelines(script_dir: pathlib.Path = CLIENT_SCRIPT_MAJOR_DIR) -> dict[str, dict[str, Any]]:
    """Parses exact ANIM_SPEED, ATTACK_TIME*, SLASH_TRACE, and SOUND_PLAY* cues from Elsword_SwordMan.lua."""
    p = script_dir / "Elsword_SwordMan.lua"
    if not p.is_file():
        return {}
    lines = _read_script_text(p).splitlines()
    out: dict[str, dict[str, Any]] = {}

    i = 0
    while i < len(lines):
        matched_state = None
        for st in TARGET_SWORDMAN_STATES:
            if re.match(rf"^\s*{st}\s*=", lines[i]):
                matched_state = st
                break
        if matched_state:
            clip_name = TARGET_SWORDMAN_STATES[matched_state]
            block, next_i = _extract_brace_block(lines, i)
            anim_speed = 1.0
            attack_times: list[list[float]] = []
            sounds: list[dict[str, Any]] = []
            slash_trace: list[float] | None = None
            seen_sound_slot: set[str] = set()
            for raw_l in block:
                l = raw_l.split("--", 1)[0].strip()
                if not l:
                    continue
                if m2 := re.match(r"^ANIM_SPEED\s*=\s*([0-9.+-]+)", l):
                    anim_speed = float(m2.group(1))
                elif m2 := re.match(r"^SLASH_TRACE\s*=\s*\{\s*([0-9.+-]+)\s*,\s*([0-9.+-]+)", l):
                    slash_trace = [float(m2.group(1)), float(m2.group(2))]
                elif m2 := re.match(r"^ATTACK_TIME\d+\s*=\s*\{\s*([0-9.+-]+)\s*,\s*([0-9.+-]+)", l):
                    attack_times.append([float(m2.group(1)), float(m2.group(2))])
                elif m2 := re.match(r'^(SOUND_PLAY\d+)\s*=\s*\{\s*([0-9.+-]+)\s*,\s*"([^"]+)"', l):
                    slot_tag, t_val, ogg = m2.group(1), float(m2.group(2)), m2.group(3)
                    # UnlimitedBlade defines 3 random voice variants with duplicate SOUND_PLAY0..10; keep variant 1
                    if slot_tag not in seen_sound_slot:
                        seen_sound_slot.add(slot_tag)
                        sounds.append({"time": t_val, "ogg": ogg})
            sounds.sort(key=lambda s: s["time"])
            out[clip_name] = {
                "state_name": matched_state,
                "source_script": "Elsword_SwordMan.lua",
                "anim_speed": anim_speed,
                "slash_trace": slash_trace,
                "attack_times": attack_times,
                "sounds": sounds,
            }
            i = next_i
            continue
        i += 1
    return out


def extract_weapon_trace_points(idx: KomIndex) -> dict[str, Any]:
    """Extracts exact TRACE_START/TRACE_END bone-space coordinates from Weapon.X & ArmageddonBlade.X."""

    def mat_mul_row(a: tuple[float, ...], b: tuple[float, ...]) -> tuple[float, ...]:
        res = [0.0] * 16
        for r in range(4):
            for c in range(4):
                res[r * 4 + c] = sum(a[r * 4 + k] * b[k * 4 + c] for k in range(4))
        return tuple(res)

    ident = (1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0)

    def find_trace_in_bone_space(x_name: str, start_tok: str, end_tok: str) -> tuple[list[float], list[float]]:
        raw = idx.read_bytes(x_name)
        sc = parse_directx_scene(raw)
        pts: dict[str, list[float]] = {}

        def walk(fr, parent_m: tuple[float, ...], under_rhand: bool) -> None:
            is_rhand = fr.name.lower() == "dummy1_rhand"
            cur_m = ident if is_rhand else mat_mul_row(fr.local_matrix, parent_m)
            nl = fr.name.lower()
            if nl == start_tok.lower() or nl == end_tok.lower():
                t, _, _ = decompose_gltf_mat4(d3dx_mat_to_gltf_col_major(cur_m))
                pts[nl] = [round(t[0], 3), round(t[1], 3), round(t[2], 3)]
            for ch in fr.children:
                walk(ch, cur_m, under_rhand or is_rhand)

        for rf in sc.frames:
            walk(rf, ident, False)
        return pts[start_tok.lower()], pts[end_tok.lower()]

    norm_s, norm_e = find_trace_in_bone_space("Mesh_Elsword_Basic_Weapon.X", "TRACE_START0", "TRACE_END0")
    arma_s, arma_e = find_trace_in_bone_space("ArmageddonBlade.X", "TRACE_START1", "TRACE_END1")
    return {
        "bone_name": "Dummy1_Rhand",
        "normal_start": norm_s,
        "normal_end": norm_e,
        "armageddon_start": arma_s,
        "armageddon_end": arma_e,
    }

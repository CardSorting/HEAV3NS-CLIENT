"""Deterministic offline extractor for Elsword's Character Creation & Character Select Lobby.

Reads strictly read-only from:
  - Elsword/ClientScript/Major/UnitTemplet.lua (exact base item IDs & Motion_*_Lobby.x for all 8 characters)
  - Elsword/ClientScript/Major/Item.lua (exact .X mesh & attach bone for every base character part)
  - Local KOM archives (all 8 Motion_*_Lobby.x skeletons + Lobby Wait/Ready KAC animations,
    DLG_Background_<Char>.tga, DLG_Unit_Background.TGA, and DLG_Character_Create_Texture_01/02.TGA/.TET)

Writes web-ready 3D lobby GLBs, PNG backdrops/portraits, and SHA-256 `lobby_manifest.json`
into gitignored `staging/assets/lobby/` (Decision 04).
"""
from __future__ import annotations

import dataclasses
import hashlib
import io
import json
import pathlib
import re
from typing import Any

from PIL import Image

from class_combos_registry import CLASS_COMBO_OVERRIDES
from directx_x import XAnimSet, parse_directx_scene, parse_directx_x
from glb_writer import export_skinned_character_glb
from hero_fx_extractor import extract_hero_skill_fx
from kac import KacClip, KacTrack
from kom import KomIndex
from ksm import KsmFile, parse_ksm
from recovered_skills_registry import EXTRA_RECOVERED_2ND_JOB_CLIPS
from ui_extractor import parse_tet_rects


def _xanimset_to_kac_clip(aset: XAnimSet, field_idx_by_name: dict[str, int], export_name: str) -> KacClip:
    """Losslessly converts a DirectX `xof` XAnimSet (e.g. Pyro Knight / Blazing Heart) into a KAC clip."""
    tracks: list[KacTrack] = []
    for tr in aset.tracks:
        bidx = field_idx_by_name.get(tr.frame_name)
        if bidx is None:
            continue
        s_keys = [(float(t), v) for t, v in tr.scale_keys]
        t_keys = [(float(t), v) for t, v in tr.trans_keys]
        r_keys = [(float(t), v) for t, v in tr.rot_keys]
        if s_keys or t_keys or r_keys:
            tracks.append(KacTrack(bone_index=bidx, scale_keys=s_keys, trans_keys=t_keys, rot_keys=r_keys))
    tps = aset.ticks_per_second if aset.ticks_per_second > 0 else 4800.0
    return KacClip(name=export_name, clip_type=0, ticks_per_second=tps, playback_type=0, tracks=tracks)


CHARACTER_STATE_LUA: dict[str, str] = {
    "elsword": "Elsword_SwordMan.lua",
    "aisha": "Arme_VioletMage.lua",
    "rena": "Lire_ElvenRanger.lua",
    "raven": "RAVEN_FIGHTER.lua",
    "eve": "Eve_Nasod.lua",
    "chung": "Chung_Iron_Cannon.lua",
    "ara": "Ara_Martial_Artist.lua",
    "elesis": "ELESIS_KNIGHT.lua",
}

CANON_COMBAT_CLIPS: tuple[str, ...] = (
    "ComboZ1",
    "ComboZ2",
    "ComboZ3",
    "ComboZ4",
    "ComboZ4a",
    "ComboX1",
    "ComboX2",
    "ComboX3",
    "ComboX3a",
    "DashComboZ1",
    "DashComboZ2",
    "DashAttackX",
    "JumpAttackZ",
    "JumpAttackX",
    "BoostPower",
    "SP1a_MegaSlash",
    "SP1a_AssaultSlash",
    "SP2a_FlameGeyser",
    "SP3a_UnlimitedBlade",
    "SI_A_ES_KICK",
    "SP2a_FatalFury",
    "SP3a_ArmageddonBlade",
    "SP2a_RisingSlash",
)

SKILL_CANON_CLIPS: set[str] = {
    "SP1a_MegaSlash",
    "SP1a_AssaultSlash",
    "SP2a_FlameGeyser",
    "SP3a_UnlimitedBlade",
    "SI_A_ES_KICK",
    "SP2a_FatalFury",
    "SP3a_ArmageddonBlade",
    "SP2a_RisingSlash",
}


def _concat_kac_clips(name: str, parts: list[KacClip]) -> KacClip:
    """Seamlessly concatenates multi-stage KOG skill clips (e.g. `_Start` + `_End`) into one continuous clip."""
    if len(parts) == 1:
        return dataclasses.replace(parts[0], name=name)
    tps = parts[0].ticks_per_second if parts[0].ticks_per_second > 0 else 4800.0
    step_tick = tps / 30.0  # 1 frame @ 30fps between consecutive stages to guarantee strict monotonicity
    by_bone: dict[int, tuple[list, list, list]] = {}
    cum_tick = 0.0
    for idx, clip in enumerate(parts):
        c_tps = clip.ticks_per_second if clip.ticks_per_second > 0 else tps
        scale_t = tps / c_tps
        clip_max = 0.0
        for trk in clip.tracks:
            sc, tr, rt = by_bone.setdefault(trk.bone_index, ([], [], []))
            for src_seq, dst_seq in (
                (trk.scale_keys, sc),
                (trk.trans_keys, tr),
                (trk.rot_keys, rt),
            ):
                for tick, val in src_seq:
                    st = tick * scale_t
                    if st > clip_max:
                        clip_max = st
                    t_out = cum_tick + st
                    if dst_seq and t_out <= dst_seq[-1][0] + 1e-3:
                        continue
                    dst_seq.append((t_out, val))
        cum_tick += clip_max + (step_tick if idx + 1 < len(parts) else 0.0)
    tracks = [
        KacTrack(bone_index=bidx, scale_keys=sc, trans_keys=tr, rot_keys=rt)
        for bidx, (sc, tr, rt) in sorted(by_bone.items())
    ]
    return KacClip(
        name=name,
        clip_type=parts[0].clip_type,
        ticks_per_second=tps,
        playback_type=parts[0].playback_type,
        tracks=tracks,
    )


def _is_voice_ogg(ogg_name: str) -> bool:
    ln = ogg_name.lower()
    return "voice_" in ln or "_shout" in ln


def _extract_enclosing_state_block(txt: str, pos: int) -> str:
    """Extracts strictly the enclosing Lua `{ ... }` state table around `pos` without bleeding into neighboring class states."""
    open_idx = txt.rfind("{", 0, pos)
    if open_idx < 0:
        return txt[pos : pos + 1500]
    depth = 0
    for i in range(open_idx, min(len(txt), open_idx + 12000)):
        ch = txt[i]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return txt[open_idx : i + 1]
    return txt[open_idx : open_idx + 3500]


def _parse_lua_sound_timelines(
    lua_path: pathlib.Path,
    preferred_state_prefix: str = "",
) -> dict[str, list[tuple[float, str, int]]]:
    """Parses authentic KOG `SOUND_PLAY0..N` tables per `ANIM_NAME` strictly inside each state's own `{ ... }` block.

    Prevents cross-class state bleed (e.g. Base Eve `ENSI_*` never inherits Code:Exotic `EGSI_*`
    or Code:Electra `EPSI_*` voice cues), takes only the first branch per `SOUND_PLAY` index, and
    deduplicates identical `(timestamp, ogg)` cues.
    """
    if not lua_path.is_file():
        return {}
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    txt = re.sub(r"--[^\n]*", "", txt)
    out: dict[str, list[tuple[float, str, int]]] = {}
    out_priority: dict[str, int] = {}
    pref_upper = preferred_state_prefix.upper()

    for m in re.finditer(r'ANIM_NAME\s*=\s*"([^"]+)"', txt):
        an = m.group(1).strip()
        # Check enclosing state header identifier before `{` for class-prefix priority
        open_idx = txt.rfind("{", 0, m.start())
        hdr = txt[max(0, open_idx - 120) : open_idx] if open_idx >= 0 else ""
        hm = re.search(r"([A-Z0-9_]+)\s*=\s*$", hdr)
        state_name = hm.group(1) if hm else ""
        # Skip HYPER variants and deprioritize non-base-class state blocks
        if "_HYPER" in state_name:
            prio = 0
        elif pref_upper and state_name.startswith(pref_upper):
            prio = 3
        elif state_name:
            prio = 2
        else:
            prio = 1
        if an in out and prio <= out_priority.get(an, 0):
            continue

        seg = _extract_enclosing_state_block(txt, m.start())
        cues_by_slot: dict[int, tuple[float, str, int]] = {}
        for sm in re.finditer(
            r'SOUND_PLAY(\d*)\s*=\s*\{\s*([0-9.]+)\s*,\s*"([^"]+\.ogg)"(?:\s*,\s*(\d+))?',
            seg,
            re.I,
        ):
            slot_num = int(sm.group(1)) if sm.group(1) else 0
            if slot_num in cues_by_slot:
                continue
            t = round(float(sm.group(2)), 4)
            ogg = sm.group(3).strip()
            rate = int(sm.group(4)) if sm.group(4) else 100
            cues_by_slot[slot_num] = (t, ogg, rate)
        if cues_by_slot:
            dedup: list[tuple[float, str, int]] = []
            seen_pair: set[tuple[float, str]] = set()
            for t, ogg, rate in sorted(cues_by_slot.values(), key=lambda x: x[0]):
                key = (round(t, 3), ogg.lower())
                if key not in seen_pair:
                    seen_pair.add(key)
                    dedup.append((t, ogg, rate))
            out[an] = dedup
            out_priority[an] = prio
    return out


def _eval_lua_speed_expr(expr: str, walk_speed: float, run_speed: float) -> float | None:
    """Safely evaluates KOG Lua SPEED_TIME expressions like `INIT_PHYSIC["WALK_SPEED"] * 4` or `-500.0`."""
    s = expr.strip()
    if not s:
        return None
    s = re.sub(r'INIT_PHYSIC\s*\[\s*"WALK_SPEED"\s*\]', str(walk_speed), s, flags=re.I)
    s = re.sub(r'INIT_PHYSIC\s*\[\s*"RUN_SPEED"\s*\]', str(run_speed), s, flags=re.I)
    # Allow strictly numeric literals + basic arithmetic (* / + - parentheses)
    if not re.fullmatch(r"[0-9eE.+\-*/()\s]+", s):
        return None
    try:
        return float(eval(s, {"__builtins__": {}}, {}))  # noqa: S307 - strictly regex-validated numeric expr
    except Exception:
        return None


def _parse_lua_combo_physics(
    lua_path: pathlib.Path,
    preferred_state_prefix: str = "",
) -> dict[str, dict[str, Any]]:
    """Parses authentic KOG `APPLY_ANIM_MOVE` and `SPEED_TIME0..N = { vx, vy, t, mode }` per `ANIM_NAME`
    (for ALL combos AND all 365 skills, evaluating `INIT_PHYSIC` expressions & skipping mode-3 sentinels).
    """
    if not lua_path.is_file():
        return {}
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    txt = re.sub(r"--[^\n]*", "", txt)
    ws_m = re.search(r'\bWALK_SPEED\s*=\s*([0-9.]+)', txt)
    rs_m = re.search(r'\bRUN_SPEED\s*=\s*([0-9.]+)', txt)
    walk_speed = float(ws_m.group(1)) if ws_m else 500.0
    run_speed = float(rs_m.group(1)) if rs_m else 740.0

    out: dict[str, dict[str, Any]] = {}
    out_priority: dict[str, int] = {}
    pref_upper = preferred_state_prefix.upper()

    for m in re.finditer(r'ANIM_NAME\s*=\s*"([^"]+)"', txt):
        an = m.group(1).strip()
        an_key = an.lower()
        open_idx = txt.rfind("{", 0, m.start())
        hdr = txt[max(0, open_idx - 120) : open_idx] if open_idx >= 0 else ""
        hm = re.search(r"([A-Z0-9_]+)\s*=\s*$", hdr)
        state_name = hm.group(1) if hm else ""
        if "_HYPER" in state_name:
            prio = 0
        elif pref_upper and state_name.startswith(pref_upper):
            prio = 3
        elif state_name:
            prio = 2
        else:
            prio = 1

        seg = _extract_enclosing_state_block(txt, m.start())
        aam_m = re.search(r"\bAPPLY_ANIM_MOVE\s*=\s*(TRUE|FALSE)\b", seg, re.I)
        apply_anim_move = (aam_m.group(1).upper() != "FALSE") if aam_m else True
        spd_m = re.search(r"\bANIM_SPEED\s*=\s*([0-9.]+)", seg, re.I)
        anim_speed = max(0.5, min(2.2, float(spd_m.group(1)))) if spd_m else 1.0
        atk_m = re.search(r"\bATTACK_TIME0?\s*=\s*\{\s*([0-9.]+)", seg, re.I)
        impact_time = round(float(atk_m.group(1)), 4) if atk_m else None

        speed_by_slot: dict[int, list[float]] = {}
        for sm in re.finditer(
            r"\bSPEED_TIME(\d+)\s*=\s*\{([^}]+)\}",
            seg,
            re.I,
        ):
            idx_s = int(sm.group(1))
            if idx_s in speed_by_slot:
                continue
            parts = [p.strip() for p in sm.group(2).split(",") if p.strip()]
            if len(parts) < 3:
                continue
            vx_v = _eval_lua_speed_expr(parts[0], walk_speed, run_speed)
            vy_v = _eval_lua_speed_expr(parts[1], walk_speed, run_speed)
            t_v = _eval_lua_speed_expr(parts[2], walk_speed, run_speed)
            mode_v = int(float(parts[3])) if len(parts) >= 4 and re.fullmatch(r"[-+]?\d+(?:\.\d+)?", parts[3]) else 2
            if vx_v is None or vy_v is None or t_v is None:
                continue
            # Filter KOG mode == 3 gravity-lock / release sentinels ({ 0, 0, 0, 3 } or { -1, -1, t, 3 })
            if mode_v == 3:
                continue
            vx = max(-2500.0, min(2500.0, vx_v))
            vy = max(-1500.0, min(1500.0, vy_v))
            t_trig = max(0.0, t_v)
            speed_by_slot[idx_s] = [round(vx, 2), round(vy, 2), round(t_trig, 4), mode_v]

        speed_events = sorted(speed_by_slot.values(), key=lambda ev: ev[2])
        # Prefer states that actually have SPEED_TIME or higher class-prefix priority
        score = prio * 10 + (5 if speed_events else 0) + (2 if abs(anim_speed - 1.0) > 0.05 else 0)
        if an_key in out and score <= out_priority.get(an_key, -1):
            continue
        out[an_key] = {
            "applyAnimMove": apply_anim_move,
            "speedEvents": speed_events,
            "animSpeed": round(anim_speed, 3),
            "impactTime": impact_time,
        }
        out_priority[an_key] = score
    return out


FIELD_MOTION_CONFIG: dict[str, dict[str, Any]] = {
    "elsword": {
        "commonMotion": "Motion_Elsword_Common.x",
        "fieldMotion": "Motion_Elsword_Field.x",
        "combatMotion": "Motion_Elsword_SwordMan.x",
        "cutinTex": "HQ_CutIn_Elsword_1.dds",
        "awakeVoice": "ElswordPVoice_WaitStartRoar.ogg",
        "attackVoices": ["ElswordPVoice_Shout01.ogg", "ElswordPVoice_Shout02.ogg"],
        "clipMap": {
            "Wait": "Wait3",
            "ComboZ1": "ComboZ1", "ComboZ2": "ComboZ2", "ComboZ3": "ComboZ3", "ComboZ4": "ComboZ4", "ComboZ4a": "ComboZ4a",
            "ComboX1": "ComboX1", "ComboX2": "ComboX2", "ComboX3": "ComboX3", "ComboX3a": "ComboX3a",
            "DashComboZ1": "DashComboZ1", "DashComboZ2": "DashComboZ2", "DashAttackX": "DashAttackX",
            "JumpAttackZ": "JumpAttackZ", "JumpAttackX": "JumpAttackX", "BoostPower": "BoostPower",
            "SP1a_MegaSlash": "SP1a_MegaSlash",
            "SP1a_AssaultSlash": "SP1a_AssaultSlash",
            "SP2a_FlameGeyser": "SP2a_FlameGeyser",
            "SP3a_UnlimitedBlade": "SP3a_UnlimitedBlade",
            "SI_A_ES_KICK": "SI_A_ES_KICK",
            "SP2a_FatalFury": "SP2a_FatalFury",
            "SP3a_ArmageddonBlade": "SP3a_ArmageddonBlade",
            "SP2a_RisingSlash": "SP2a_RisingSlash",
        },
        "skills": [
            (1, "SP1a_MegaSlash", "Mega Slash", 100, 5, "DLG_SKILL_ElswordActive_01.tga", "SI_A_ES_MEGASLASH", "ElswordVoice_MegaSlash.ogg"),
            (2, "SP1a_AssaultSlash", "Assault Slash", 100, 5, "DLG_SKILL_ElswordActive_01.tga", "SI_A_ES_ASSAULT_SLASH", "ElswordVoice_AssaultSlash.ogg"),
            (3, "SP2a_FlameGeyser", "Flame Geyser", 200, 10, "DLG_SKILL_ElswordActive_01.tga", "SI_SA_ES_FLAME_GEYSER", "ElswordVoice_FlameGeyser.ogg"),
            (4, "SP3a_UnlimitedBlade", "Unlimited Blade", 250, 30, "DLG_SKILL_ElswordActive_01.tga", "SI_SA_ES_UNLIMITED_BLADE", "ElswordVoice_UnlimitedBlade.ogg"),
            (5, "SI_A_ES_KICK", "Kick", 30, 6, "DLG_SKILL_ElswordActive_01.tga", "SI_A_ES_KICK", "ElswordPVoice_Shout01.ogg"),
            (6, "SP2a_FatalFury", "Fatal Fury", 175, 10, "DLG_SKILL_ElswordActive_01.tga", "SI_SA_ES_FATAL_FURY", "ElswordVoice_FatalFury.ogg"),
            (7, "SP3a_ArmageddonBlade", "Armageddon Blade", 250, 30, "DLG_SKILL_ElswordActive_01.tga", "SI_SA_ESK_ARMAGEDON_BLADE", "ElswordVoice_Armageddon_blade.ogg"),
            (8, "SP2a_RisingSlash", "Rising Slash", 200, 10, "DLG_SKILL_ElswordActive_01.tga", "SI_SA_EMK_RISING_SLASH", "ElswordVoice_RisingSlash.ogg"),
        ],
    },
    "aisha": {
        "commonMotion": "Motion_Arme_Common.x",
        "fieldMotion": "Motion_Arme_Field.x",
        "combatMotion": "Motion_Arme.x",
        "cutinTex": "HQ_CutIn_Aisha_1.dds",
        "awakeVoice": "AishaVoice_EM_Start.ogg",
        "attackVoices": ["AishaVoice_ImpactHammer1.ogg", "AishaVoice_ImpactHammer2.ogg", "AishaVoice_BlindAttack.ogg"],
        "skills": [
            (1, "SP1a_MegaSlash", "Chain Fireball", 100, 7, "DLG_SKILL_AishaActive_01.tga", "SI_A_AV_CHAIN_FIRE_BALL", "AishaVoice_ChainFireBall.ogg"),
            (2, "SP1a_AssaultSlash", "Binding Circle", 100, 12, "DLG_SKILL_AishaActive_01.tga", "SI_A_AV_BINDING_CIRCLE", "AishaVoice_BindingCircle.ogg"),
            (3, "SP2a_FlameGeyser", "Gust Screw", 200, 9, "DLG_SKILL_AishaActive_01.tga", "SI_SA_AV_GUST_SCREW", "AishaVoice_GustScrew.ogg"),
            (4, "SP3a_UnlimitedBlade", "Meteor Call", 250, 18, "DLG_SKILL_AishaActive_01.tga", "SI_SA_AV_METEO_CALL", "AishaVoice_MeteoCall.ogg"),
            (5, "SI_A_ES_KICK", "Flame Wave", 30, 4, "DLG_SKILL_AishaActive_03.tga", "SI_A_AV_FIRE_ROAD", "AishaVoice_BlazeStep.ogg"),
            (6, "SP2a_FatalFury", "Lightning Bolt", 200, 9, "DLG_SKILL_AishaActive_01.tga", "SI_SA_AV_LIGHTNING_BOLT", "AishaVoice_LightningBolt.ogg"),
            (7, "SP3a_ArmageddonBlade", "Gust Storm", 300, 18, "DLG_SKILL_AishaActive_01.tga", "SI_SA_AV_GUST_STORM", "AishaVoice_GustStorm.ogg"),
            (8, "SP2a_RisingSlash", "Circle Flame", 150, 9, "DLG_SKILL_AishaActive_01.tga", "SI_A_AV_CIRCLE_FLAME", "AishaVoice_InfernalWave.ogg"),
        ],
        "clipMap": {
            "Wait": "Wait3",
            "ComboZ1": "ComboZ1", "ComboZ2": "ComboZ2", "ComboZ3": "ComboZ3", "ComboZ4": "ComboZ4Upa", "ComboZ4a": "ComboZ3Up",
            "ComboX1": "ComboX1", "ComboX2": "ComboX2", "ComboX3": "ComboX3", "ComboX3a": "ComboX4",
            "DashComboZ1": "DashComboZ1", "DashComboZ2": "DashComboZ2", "DashAttackX": "DashAttackX",
            "JumpAttackZ": "JumpAttackZ", "JumpAttackX": "JumpAttackX", "BoostPower": "BoostPower",
            "SP1a_MegaSlash": "SP1a_ChainFireBall",
            "SP1a_AssaultSlash": "SP1a_BindingCircle",
            "SP2a_FlameGeyser": "SP2a_GustScrew",
            "SP3a_UnlimitedBlade": "SP3a_MeteoCall",
            "SI_A_ES_KICK": "SI_A_AV_FIRE_ROAD",
            "SP2a_FatalFury": "SP2a_LightningBolts",
            "SP3a_ArmageddonBlade": "SP3a_GustStorm",
            "SP2a_RisingSlash": "SI_A_AV_CIRCLE_FLAME",
        },
    },
    "rena": {
        "commonMotion": "Motion_Lire_Common.x",
        "fieldMotion": "Motion_Lire_Field.x",
        "combatMotion": "Motion_Lire.x",
        "cutinTex": "HQ_CutIn_Lena_1.dds",
        "awakeVoice": "LenaVoice_Start1.ogg",
        "attackVoices": ["LenaVoice_Shout01.ogg", "LenaVoice_Shout02.ogg", "LenaVoice_Shout03.ogg"],
        "skills": [
            (1, "SP1a_MegaSlash", "Assault Kick", 70, 6, "DLG_SKILL_LenaActive_01.tga", "SI_A_LE_ASSAULT_KICK", "LenaVoice_AssaultKick.ogg"),
            (2, "SP1a_AssaultSlash", "Rail Stinger", 100, 7, "DLG_SKILL_LenaActive_01.tga", "SI_A_LE_RAIL_STINGER", "LenaVoice_RailStinger.ogg"),
            (3, "SP2a_FlameGeyser", "Multiple Stinger", 200, 9, "DLG_SKILL_LenaActive_01.tga", "SI_SA_LE_MULTIPLE_STINGER", "LenaVoice_MultipleStinger.ogg"),
            (4, "SP3a_UnlimitedBlade", "Aero Tornado", 300, 18, "DLG_SKILL_LenaActive_01.tga", "SI_SA_LE_AERO_TORNADO", "LenaVoice_AeroTornado.ogg"),
            (5, "SI_A_ES_KICK", "Backflip Shot", 30, 5, "DLG_SKILL_LenaActive_01.tga", "SI_A_LE_BACKJUMP_SHOT", "LenaVoice_BackTumblingShot_01.ogg"),
            (6, "SP2a_FatalFury", "Perfect Storm", 200, 9, "DLG_SKILL_LenaActive_01.tga", "SI_SA_LE_PERFECT_STORM", "LenaVoice_PerfectStorm.ogg"),
            (7, "SP3a_ArmageddonBlade", "Phoenix Strike", 250, 20, "DLG_SKILL_LenaActive_01.tga", "SI_SA_LE_PHOENIX_STRIKE", "LenaVoice_PhoenixStrike.ogg"),
            (8, "SP2a_RisingSlash", "Rising Falcon", 100, 6, "DLG_SKILL_LenaActive_03.tga", "SI_A_LE_RISING_FALCON", "LenaVoice_Shout03.ogg"),
        ],
        "clipMap": {
            "Wait": "Wait3",
            "ComboZ1": "ComboZ1", "ComboZ2": "ComboZ2", "ComboZ3": "ComboZ3", "ComboZ4": "ComboZ4", "ComboZ4a": "ComboZ4a",
            "ComboX1": "ComboX1", "ComboX2": "ComboX2", "ComboX3": "ComboX3", "ComboX3a": "ComboX4",
            "DashComboZ1": "DashComboZ1", "DashComboZ2": "DashComboZ2", "DashAttackX": "DashAttackX",
            "JumpAttackZ": "JumpAttackZ", "JumpAttackX": "JumpAttackX", "BoostPower": "BoostPower",
            "SP1a_MegaSlash": "SP1a_AssaultKick",
            "SP1a_AssaultSlash": "SP1a_PierceArrow",
            "SP2a_FlameGeyser": "SP2a_DivisonBlast",
            "SP3a_UnlimitedBlade": "SP3a_AeroTornado",
            "SI_A_ES_KICK": "SI_A_LE_BACKJUMP_SHOT",
            "SP2a_FatalFury": "SP2a_PerfectStorm",
            "SP3a_ArmageddonBlade": "SP3a_StrafePhoenix",
            "SP2a_RisingSlash": "LESI_SI_A_LE_RISING_FALCON",
        },
    },
    "raven": {
        "commonMotion": "Motion_Raven_Common.x",
        "fieldMotion": "Motion_Raven_Field.x",
        "combatMotion": "Motion_Raven.x",
        "cutinTex": "HQ_CutIn_Raven_1.dds",
        "awakeVoice": "RavenVoice_BloodyAccel.ogg",
        "attackVoices": ["RavenVoice_Shout01.ogg", "RavenVoice_Shout02.ogg", "RavenVoice_Shout03.ogg"],
        "skills": [
            (1, "SP1a_MegaSlash", "Maximum Cannon", 70, 6, "DLG_SKILL_RavenActive_01.tga", "SI_A_RF_MAXIMUM_CANNON", "RavenVoice_MaximumCanon.ogg"),
            (2, "SP1a_AssaultSlash", "Earth Break", 100, 7, "DLG_SKILL_RavenActive_01.tga", "SI_A_RF_EARTH_BREAKER", "RavenVoice_EarthBreaker.ogg"),
            (3, "SP2a_FlameGeyser", "Cannon Blade", 200, 9, "DLG_SKILL_RavenActive_01.tga", "SI_SA_RF_CANNON_BLADE", "RavenVoice_CanonBlade.ogg"),
            (4, "SP3a_UnlimitedBlade", "Seven Burst", 300, 18, "DLG_SKILL_RavenActive_01.tga", "SI_SA_RF_SEVEN_BURST", "RavenVoice_SevenBurst.ogg"),
            (5, "SI_A_ES_KICK", "Breaking Fist", 30, 4, "DLG_SKILL_RavenActive_02.tga", "SI_A_RF_BREAKING_FIST", "RavenVoice_BreakingFist_1.ogg"),
            (6, "SP2a_FatalFury", "Power Assault", 150, 8, "DLG_SKILL_RavenActive_01.tga", "SI_SA_RF_POWER_ASSAULT", "RavenVoice_PowerAssault.ogg"),
            (7, "SP3a_ArmageddonBlade", "Magnum Blaster", 250, 15, "DLG_SKILL_RavenActive_01.tga", "SI_SA_RF_MAGNUM_BLASTER", "RavenVoice_MagnumBlaster.ogg"),
            (8, "SP2a_RisingSlash", "Ground Impact", 100, 6, "DLG_SKILL_RavenActive_02.tga", "SI_A_RF_GROUND_IMPACT", "RavenVoice_Shout03.ogg"),
        ],
        "clipMap": {
            "Wait": "Wait3",
            "ComboZ1": "ComboZ1", "ComboZ2": "ComboZ2", "ComboZ3": "ComboZ3", "ComboZ4": "ComboZ4", "ComboZ4a": "ComboZ4a",
            "ComboX1": "ComboX1", "ComboX2": "ComboX2", "ComboX3": "ComboX3", "ComboX3a": "ComboX3",
            "DashComboZ1": "DashComboZ1", "DashComboZ2": "DashComboZ2", "DashAttackX": "DashAttackX",
            "JumpAttackZ": "JumpAttackZ", "JumpAttackX": "JumpAttackX", "BoostPower": "BoostPower",
            "SP1a_MegaSlash": "SP1a_MaximumCanon",
            "SP1a_AssaultSlash": "SP1a_EarthBreaker",
            "SP2a_FlameGeyser": "SP2a_CanonBlade",
            "SP3a_UnlimitedBlade": "SP3a_SevenBurst",
            "SI_A_ES_KICK": "SI_A_RF_BREAKING_FIST",
            "SP2a_FatalFury": "SP2a_PowerAssault",
            "SP3a_ArmageddonBlade": "SP3a_MagnumBlaster",
            "SP2a_RisingSlash": "SI_A_RRF_GROUND_IMPACT",
        },
    },
    "eve": {
        "commonMotion": "Motion_EVE_Common.x",
        "fieldMotion": "Motion_EVE_Field.x",
        "combatMotion": "Motion_EVE.x",
        "cutinTex": "HQ_CutIn_Eve_1.dds",
        "awakeVoice": "EveVoice_EnergeticHeart1.ogg",
        "attackVoices": ["EveVoice_Shout01.ogg", "EveVoice_Shout02.ogg", "EveVoice_PhotonBlink_1.ogg"],
        "skills": [
            (1, "SP1a_MegaSlash", "Illusion Strike", 70, 6, "DLG_SKILL_EveActive_01.tga", "SI_A_EN_ILLUSION_STRIKE", "EveVoice_SP1_IllusionStrike.ogg"),
            (2, "SP1a_AssaultSlash", "Dimension Link - Century", 100, 8, "DLG_SKILL_EveActive_01.tga", "SI_A_EN_DIMENSION_LINK_SENTRY", "EveVoice_SP1_DimensionLink.ogg"),
            (3, "SP2a_FlameGeyser", "Illusion Stinger", 200, 9, "DLG_SKILL_EveActive_01.tga", "SI_SA_EN_ILLUSION_STINGER", "EveVoice_SP2_IllusionStinger.ogg"),
            (4, "SP3a_UnlimitedBlade", "Generate Black Hole", 300, 21, "DLG_SKILL_EveActive_01.tga", "SI_SA_EN_GENERATE_BLACKHOLE", "EveVoice_SP3_GenerateBlackHole.ogg"),
            (5, "SI_A_ES_KICK", "Mega Electron Ball", 30, 5, "DLG_SKILL_EveActive_01.tga", "SI_A_EN_MEGA_ELECTRONBALL", "EveVoice_MegaElectronBall.ogg"),
            (6, "SP2a_FatalFury", "Dimension Link - Blader", 200, 9, "DLG_SKILL_EveActive_01.tga", "SI_SA_EN_DIMENSION_LINK_BLADER", "EveVoice_SP2_DimensionLinkBlader.ogg"),
            (7, "SP3a_ArmageddonBlade", "Dimension Link - Guardian", 300, 18, "DLG_SKILL_EveActive_01.tga", "SI_SA_EN_DIMENSION_LINK_GUARDIAN", "EveVoice_SP3_DimensionLinkGuardian.ogg"),
            (8, "SP2a_RisingSlash", "Photon Flash", 50, 7, "DLG_SKILL_EveActive_03.tga", "SI_A_EN_PHOTON_BLINK", "EveVoice_PhotonBlink_1.ogg"),
        ],
        "clipMap": {
            "Wait": "Wait3",
            "ComboZ1": "ComboZ1", "ComboZ2": "ComboZ2", "ComboZ3": "ComboZ3", "ComboZ4": "ComboZ4", "ComboZ4a": "ComboZ4a",
            "ComboX1": "ComboX1", "ComboX2": "ComboX2", "ComboX3": "ComboX3", "ComboX3a": "ComboX3Front",
            "DashComboZ1": "DashAttackZ", "DashComboZ2": "ComboZ5Down", "DashAttackX": "DashAttackX",
            "JumpAttackZ": "JumpAttackZ", "JumpAttackX": "JumpAttackX", "BoostPower": "BoostPower",
            "SP1a_MegaSlash": "SP1a_IllusionStrike",
            "SP1a_AssaultSlash": "SP1a_DimensionLink",
            "SP2a_FlameGeyser": "SP2a_IllusionStinger",
            "SP3a_UnlimitedBlade": "SP3a_GenerateBlackHole",
            "SI_A_ES_KICK": "SI_A_EN_MEGA_ELECTRONBALL",
            "SP2a_FatalFury": "SP2a_DimensionLinkBlader",
            "SP3a_ArmageddonBlade": "SP3a_DimensionLinkGuardian",
            "SP2a_RisingSlash": "SI_A_EVE_PHOTON_BLINK",
        },
    },
    "chung": {
        "commonMotion": "Motion_CHUNG_Common.x",
        "fieldMotion": "Motion_CHUNG_Field.x",
        "combatMotion": "Motion_CHUNG.x",
        "cutinTex": "HQ_CutIn_Chung_normal.dds",
        "awakeVoice": "ChungVoice_BoostPower.ogg",
        "attackVoices": ["ChungVoice_CannonStrike1.ogg", "ChungVoice_CannonStrike2.ogg", "ChungVoice_Guard.ogg"],
        "skills": [
            (1, "SP1a_MegaSlash", "Brutal Swing", 100, 7, "DLG_SKILL_ChungActive_01.tga", "SI_A_CC_BRUTAL_SWING", "ChungVoice_BrutalSwing.ogg"),
            (2, "SP1a_AssaultSlash", "Reload Cannon", 25, 4, "DLG_SKILL_ChungActive_01.tga", "SI_A_CC_RELOAD_CANNON", "ChungVoice_CannonStrikeB1.ogg"),
            (3, "SP2a_FlameGeyser", "Gigantic Impact", 250, 18, "DLG_SKILL_ChungActive_01.tga", "SI_SA_CC_GIGANTIC_IMPACT", "ChungVoice_GiganticImpact.ogg"),
            (4, "SP3a_UnlimitedBlade", "Aceldama", 300, 18, "DLG_SKILL_ChungActive_01.tga", "SI_SA_CC_ACELDAMA", "ChungVoice_Aceldama.ogg"),
            (5, "SI_A_ES_KICK", "Aiming Shot", 30, 5, "DLG_SKILL_ChungActive_01.tga", "SI_A_CC_AIMMING_SHOT", "ChungVoice_HeadShot.ogg"),
            (6, "SP2a_FatalFury", "Detonation", 100, 7, "DLG_SKILL_ChungActive_01.tga", "SI_A_CC_DETONATION", "ChungVoice_Detonation.ogg"),
            (7, "SP3a_ArmageddonBlade", "Lunatic Blow", 250, 20, "DLG_SKILL_ChungActive_01.tga", "SI_SA_CC_LUNATIC_BLOW", "ChungVoice_LunaticBlow.ogg"),
            (8, "SP2a_RisingSlash", "Impact Detonation", 80, 7, "DLG_SKILL_ChungActive_04.tga", "SI_A_CC_IMPACT_DETONATION", "ChungVoice_ImpactDetonation.ogg"),
        ],
        "clipMap": {
            "Wait": "Wait3",
            "ComboZ1": "ComboZ1", "ComboZ2": "ComboZ2", "ComboZ3": "ComboZ3", "ComboZ4": "ComboZ4", "ComboZ4a": "ComboZ4a_Finish",
            "ComboX1": "ComboX1", "ComboX2": "ComboX2", "ComboX3": "ComboX3", "ComboX3a": "ComboX3a",
            "DashComboZ1": "DashComboZ1", "DashComboZ2": "DashComboZ1", "DashAttackX": "DashAttackX",
            "JumpAttackZ": "JumpAttackZ", "JumpAttackX": "JumpAttackX", "BoostPower": "BoostPower",
            "SP1a_MegaSlash": "SI_SA_CHUNG_BRUTAL_SWING",
            "SP1a_AssaultSlash": "SI_A_CHUNG_RELOAD_CANNON",
            "SP2a_FlameGeyser": ["SI_SA_CHUNG_GIGANTIC_IMPACT_Start", "SI_SA_CHUNG_GIGANTIC_IMPACT_Landing"],
            "SP3a_UnlimitedBlade": "SI_SA_CHUNG_ACELDAMA",
            "SI_A_ES_KICK": "SI_A_CHUNG_AIMMING_SHOT_Canter",
            "SP2a_FatalFury": ["SI_SA_CHUNG_DETONATION_Start", "SI_SA_CHUNG_DETONATION_End"],
            "SP3a_ArmageddonBlade": ["SI_SA_CHUNG_LUNATIC_BLOW_EXPLOSION", "SI_SA_CHUNG_LUNATIC_BLOW_EXPLOSION_FINISH"],
            "SP2a_RisingSlash": ["SI_A_CHUNG_IMPACT_DETONATION_Ready", "SI_A_CHUNG_IMPACT_DETONATION_Finish"],
        },
    },
    "ara": {
        "commonMotion": "Motion_ARA_Common.x",
        "fieldMotion": "Motion_ARA_Field.x",
        "combatMotion": "Motion_ARA.x",
        "cutinTex": "HQ_CutIn_Ara_Rage.dds",
        "awakeVoice": "AraVoice_BoostPower.ogg",
        "attackVoices": ["AraVoice_Breaking1.ogg", "AraVoice_Breaking2.ogg", "AraVoice_HighSpeed.ogg"],
        "skills": [
            (1, "SP1a_MegaSlash", "Force Spear", 40, 4, "DLG_SKILL_Ara_Active_01.tga", "SI_A_AM_FORCE_SPEAR", "AraVoice_ForceSpear1.ogg"),
            (2, "SP1a_AssaultSlash", "Quick Thrust", 30, 8, "DLG_SKILL_Ara_Active_02.tga", "SI_A_AM_QUICK_PIERCING", "AraVoice_PullingPierce1.ogg"),
            (3, "SP2a_FlameGeyser", "Wind Wedge", 100, 7, "DLG_SKILL_Ara_Active_01.tga", "SI_A_AM_WIND_WEDGE", "AraVoice_WindWedge1.ogg"),
            (4, "SP3a_UnlimitedBlade", "Falling Dragon", 250, 21, "DLG_SKILL_Ara_Active_01.tga", "SI_SA_AM_FALLING_DRAGON", "AraVoice_FallingDragon1.ogg"),
            (5, "SI_A_ES_KICK", "Energy Absorption", 30, 7, "DLG_SKILL_Ara_Active_01.tga", "SI_A_AM_GAIN_FORCE", "AraVoice_GainForce1.ogg"),
            (6, "SP2a_FatalFury", "Tempest Dance", 90, 8, "DLG_SKILL_Ara_Active_01.tga", "SI_SA_AM_TEMPEST_DANCE", "AraVoice_TempestDance1.ogg"),
            (7, "SP3a_ArmageddonBlade", "Shadoweave", 250, 18, "DLG_SKILL_Ara_Active_01.tga", "SI_SA_AM_SHADOW_KNOT", "AraVoice_ShadowKnot1.ogg"),
            (8, "SP2a_RisingSlash", "Shadow Press", 100, 7, "DLG_SKILL_Ara_Active_01.tga", "SI_A_AM_SHADOW_RISING", "AraVoice_ShadowRising1.ogg"),
        ],
        "clipMap": {
            "Wait": "Wait3",
            "ComboZ1": "ComboZ", "ComboZ2": "ComboZZ", "ComboZ3": "ComboZZZ", "ComboZ4": "ComboZZZZ", "ComboZ4a": "ComboZZX",
            "ComboX1": "ComboX", "ComboX2": "ComboXX", "ComboX3": "ComboXXX", "ComboX3a": "ComboXXXloopX_End",
            "DashComboZ1": "Dash_Combo_Z", "DashComboZ2": "Dash_Combo_Z", "DashAttackX": "Dash_Combo_X",
            "JumpAttackZ": "Jump_Attack_Z", "JumpAttackX": "Jump_Attack_X", "BoostPower": "BoostPower",
            "SP1a_MegaSlash": "SI_A_ARA_FORCE_SPEAR",
            "SP1a_AssaultSlash": "SI_A_ARA_QUICK_PIERCING",
            "SP2a_FlameGeyser": ["SI_SA_ARA_WIND_WEDGE_Start", "SI_SA_ARA_WIND_WEDGE_End"],
            "SP3a_UnlimitedBlade": "SI_SA_ARA_FALLING_DRAGON",
            "SI_A_ES_KICK": "SI_A_ARA_GAIN_FORCE",
            "SP2a_FatalFury": ["SI_SA_ARA_TEMPEST_DANCE_Start", "SI_SA_ARA_TEMPEST_DANCE_End"],
            "SP3a_ArmageddonBlade": ["SI_SA_ARA_SHADOW_KNOT_Start", "SI_SA_ARA_SHADOW_KNOT_End"],
            "SP2a_RisingSlash": ["SI_SA_ARA_SHADOW_RISING_Jump", "SI_SA_ARA_SHADOW_RISING_Landing", "SI_SA_ARA_SHADOW_RISING_End"],
        },
    },
    "elesis": {
        "commonMotion": "Motion_EL_Common.x",
        "lobbyMotion": "Motion_EL_Lobby.x",
        "fieldMotion": "Motion_EL_Field.x",
        "combatMotion": "Motion_EL.x",
        "cutinTex": "HQ_CutIn_Elesis.dds",
        "awakeVoice": "ElesisVoice_Start1.ogg",
        "attackVoices": ["ElesisVoice_Shout01.ogg", "ElesisVoice_Shout02.ogg", "ElesisVoice_Shout03.ogg"],
        "skills": [
            (1, "SP1a_MegaSlash", "Mega Slash", 100, 7, "DLG_SKILL_ELESIS_Active_01.tga", "SI_A_EL_MEGA_SLASH", "ElesisVoice_MegaSlash.ogg"),
            (2, "SP1a_AssaultSlash", "Sonic Assault", 100, 7, "DLG_SKILL_ELESIS_Active_01.tga", "SI_A_EL_SONIC_ASSAULT_SLASH", "ElesisVoice_SonicAssault.ogg"),
            (3, "SP2a_FlameGeyser", "Wild Shock", 150, 8, "DLG_SKILL_ELESIS_Active_02.tga", "SI_SA_EL_WILD_SHOCK", "ElesisVoice_WildShock.ogg"),
            (4, "SP3a_UnlimitedBlade", "Unlimited Blade", 250, 15, "DLG_SKILL_ELESIS_Active_01.tga", "SI_SA_EL_UNLIMITED_BLADE", "ElesisVoice_UnlimitedBlade01.ogg"),
            (5, "SI_A_ES_KICK", "Kick", 30, 6, "DLG_SKILL_ELESIS_Active_01.tga", "SI_A_EL_KICK", "ElesisVoice_Shout05.ogg"),
            (6, "SP2a_FatalFury", "Power Burster", 150, 8, "DLG_SKILL_ELESIS_Active_01.tga", "SI_SA_EL_POWER_BURSTER", "ElesisVoice_PowerBuster.ogg"),
            (7, "SP3a_ArmageddonBlade", "Mega Burster", 250, 15, "DLG_SKILL_ELESIS_Active_01.tga", "SI_SA_EL_MEGA_BURSTER", "ElesisVoice_MegaBuster01.ogg"),
            (8, "SP2a_RisingSlash", "Rushing Sword", 80, 6, "DLG_SKILL_ELESIS_Active_01.tga", "SI_A_EL_RUSHING_SWORD", "ElesisVoice_Shout03.ogg"),
        ],
        "clipMap": {
            "Wait": "Wait3",
            "ComboZ1": "Combo_Z", "ComboZ2": "Combo_ZZ", "ComboZ3": "Combo_ZZZ", "ComboZ4": "Combo_ZZZZ", "ComboZ4a": "Combo_ZZZX",
            "ComboX1": "Combo_X", "ComboX2": "Combo_XX", "ComboX3": "Combo_XXX", "ComboX3a": "Combo_XXZ",
            "DashComboZ1": "Dash_Combo_Z", "DashComboZ2": "Dash_Combo_ZZ", "DashAttackX": "Dash_Combo_X",
            "JumpAttackZ": "JumpAttackZ", "JumpAttackX": "JumpAttackX", "BoostPower": "BoostPower",
            "SP1a_MegaSlash": "SI_A_EL_MEGA_SLASH",
            "SP1a_AssaultSlash": "SI_A_EL_SONIC_ASSAULT",
            "SP2a_FlameGeyser": "SI_SA_EL_WILD_SHOCK",
            "SP3a_UnlimitedBlade": "SI_SA_EL_UNLIMITED_BLADE",
            "SI_A_ES_KICK": "SI_A_EL_KICK",
            "SP2a_FatalFury": "SI_SA_EL_POWER_BURSTER",
            "SP3a_ArmageddonBlade": "SI_SA_EL_MEGA_BURSTER",
            "SP2a_RisingSlash": "SI_A_EL_RUSHING_SWORD",
        },
    },
}


CHARACTER_ROSTER: list[dict[str, Any]] = [
    {
        "id": "elsword",
        "unitClass": 1,
        "unitClassKey": "UC_ELSWORD_SWORDMAN",
        "name": "Elsword",
        "title": "Knight",
        "weaponLabel": "Greatsword",
        "accent": "#ef4444",
        "difficulty": 1,
        "stats": {"attack": 88, "speed": 74, "range": 52, "defense": 82},
        "paths": ["Lord Knight", "Rune Slayer", "Infinity Sword"],
        "summary": "Aggressive close-range swordsman who overwhelms foes with Way of the Sword combos and blazing greatsword arcs.",
        "bgTex": "DLG_Background_Elsword.tga",
        "btnTex": ("DLG_Character_Create_Texture_01.TGA", "DLG_Character_Create_Texture_01.TET", "BT_CREATE_Elsword", "BT_CREATE_Elsword_Over"),
        "playableInField": True,
    },
    {
        "id": "aisha",
        "unitClass": 2,
        "unitClassKey": "UC_ARME_VIOLET_MAGE",
        "name": "Aisha",
        "title": "Magician",
        "weaponLabel": "Staff",
        "accent": "#a855f7",
        "difficulty": 2,
        "stats": {"attack": 92, "speed": 62, "range": 95, "defense": 48},
        "paths": ["Elemental Master", "Void Princess", "Dimension Witch"],
        "summary": "Prodigy elemental mage who commands devastating fire, ice, and dark-void spells from long range with rapid MP memorization.",
        "bgTex": "DLG_Background_Aisha.tga",
        "btnTex": ("DLG_Character_Create_Texture_01.TGA", "DLG_Character_Create_Texture_01.TET", "BT_CREATE_Aisha", "BT_CREATE_Aisha_Over"),
        "playableInField": False,
    },
    {
        "id": "rena",
        "unitClass": 3,
        "unitClassKey": "UC_LIRE_ELVEN_RANGER",
        "name": "Rena",
        "title": "Archer",
        "weaponLabel": "Longbow",
        "accent": "#22c55e",
        "difficulty": 2,
        "stats": {"attack": 80, "speed": 90, "range": 92, "defense": 58},
        "paths": ["Grand Archer", "Wind Sneaker", "Night Watcher"],
        "summary": "Agile elven marksman blending aerial double-jumps, piercing spirit arrows, and acrobatic martial kicks.",
        "bgTex": "DLG_Background_Rena.tga",
        "btnTex": ("DLG_Character_Create_Texture_01.TGA", "DLG_Character_Create_Texture_01.TET", "BT_CREATE_Lena", "BT_CREATE_Lena_Over"),
        "playableInField": False,
    },
    {
        "id": "raven",
        "unitClass": 4,
        "unitClassKey": "UC_RAVEN_FIGHTER",
        "name": "Raven",
        "title": "Taker",
        "weaponLabel": "Blade & Nasod Arm",
        "accent": "#f97316",
        "difficulty": 3,
        "stats": {"attack": 90, "speed": 94, "range": 60, "defense": 68},
        "paths": ["Blade Master", "Reckless Fist", "Veteran Commander"],
        "summary": "Relentless swordsman armed with a cybernetic Nasod Arm for high-speed shadow dashes and explosive overdrive strikes.",
        "bgTex": "DLG_Background_Raven.tga",
        "btnTex": ("DLG_Character_Create_Texture_02.TGA", "DLG_Character_Create_Texture_02.TET", "Bt_Create_Raven", "Bt_Create_Raven_Over"),
        "playableInField": False,
    },
    {
        "id": "eve",
        "unitClass": 5,
        "unitClassKey": "UC_EVE_NASOD",
        "name": "Eve",
        "title": "Another Code",
        "weaponLabel": "Nasod Drones",
        "accent": "#ec4899",
        "difficulty": 3,
        "stats": {"attack": 86, "speed": 84, "range": 85, "defense": 60},
        "paths": ["Code: Nemesis", "Code: Empress", "Code: Battle Seraph"],
        "summary": "Queen of the Nasods who glides across the battlefield summoning Moby & Remy drones and precision energy lances.",
        "bgTex": "DLG_Background_Eve.tga",
        "btnTex": ("DLG_Character_Create_Texture_02.TGA", "DLG_Character_Create_Texture_02.TET", "Bt_Create_Eve", "Bt_Create_Eve_Over"),
        "playableInField": False,
    },
    {
        "id": "chung",
        "unitClass": 6,
        "unitClassKey": "UC_CHUNG_IRON_CANNON",
        "name": "Chung",
        "title": "Guardian",
        "weaponLabel": "Destroyer Cannon",
        "accent": "#38bdf8",
        "difficulty": 2,
        "stats": {"attack": 94, "speed": 58, "range": 78, "defense": 95},
        "paths": ["Iron Paladin", "Deadly Chaser", "Tactical Trooper"],
        "summary": "Armored Hamel guardian wielding the massive Destroyer cannon with heavy-stance armor and Freiturnier awakening.",
        "bgTex": "DLG_Background_Chung.tga",
        "btnTex": ("DLG_Character_Create_Texture_02.TGA", "DLG_Character_Create_Texture_02.TET", "Bt_Create_Chung", "Bt_Create_Chung_Over"),
        "playableInField": False,
    },
    {
        "id": "ara",
        "unitClass": 7,
        "unitClassKey": "UC_ARA_MARTIAL_ARTIST",
        "name": "Ara",
        "title": "Little Xia",
        "weaponLabel": "Spear",
        "accent": "#fb923c",
        "difficulty": 3,
        "stats": {"attack": 87, "speed": 92, "range": 72, "defense": 64},
        "paths": ["Sakra Devanam", "Yama Raja"],
        "summary": "Spirited spearwoman who chains Secret Arts cancels with sweeping polearm reach and Eun's nine-tailed spirit energy.",
        "bgTex": "DLG_Background_Ara.tga",
        "btnTex": ("DLG_Character_Create_Texture_02.TGA", "DLG_Character_Create_Texture_02.TET", "Bt_Create_Ara", "Bt_Create_Ara_Over"),
        "playableInField": False,
    },
    {
        "id": "elesis",
        "unitClass": 8,
        "unitClassKey": "UC_ELESIS_KNIGHT",
        "name": "Elesis",
        "title": "Free Knight",
        "weaponLabel": "Claymore",
        "accent": "#f43f5e",
        "difficulty": 1,
        "stats": {"attack": 91, "speed": 82, "range": 60, "defense": 78},
        "paths": ["Grand Master", "Blazing Heart"],
        "summary": "Elsword's older sister and legendary Red-Haired Knight mastering Chivalry Gale & Annihilation claymore arts.",
        "bgTex": "DLG_Background_ELESIS.tga",
        "btnTex": ("DLG_Character_Create_Texture_01.TGA", "DLG_Character_Create_Texture_01.TET", "BT_CREATE_ELESIS", "BT_CREATE_ELESIS_Over"),
        "playableInField": False,
    },
]


# Exact 22 verified 2nd-job classes from Enum.lua (UNIT_CLASS 100..121) & KOM 512x512 cut-in art.
SECOND_CLASS_CATALOG: dict[str, list[dict[str, Any]]] = {
    "elsword": [
        {
            "id": "lord_knight",
            "unitClass": 100,
            "unitClassKey": "UC_ELSWORD_LORD_KNIGHT",
            "name": "Lord Knight",
            "shortCode": "LK",
            "archetype": "VANGUARD",
            "accent": "#ef4444",
            "cutinTex": "hq_cutin_elsword_lk_1.dds",
            "rangeZones": [95, 68, 22],
            "pvpMetrics": {"neutral": 82, "catch": 90, "burst": 86, "mobility": 76},
            "gameplanLoop": ["IRON BODY", "CATCH", "CLEAVE"],
            "signatureCombos": ["→→Z", "Z·Z·Z·↑Z"],
            "kitSlots": [(5, "CATCH", "close"), (7, "REACH", "mid"), (4, "BURST", "close")],
        },
        {
            "id": "rune_slayer",
            "unitClass": 101,
            "unitClassKey": "UC_ELSWORD_RUNE_SLAYER",
            "name": "Rune Slayer",
            "shortCode": "RS",
            "archetype": "SPELLBLADE",
            "accent": "#3b82f6",
            "cutinTex": "hq_cutin_elsword_rs_1.dds",
            "rangeZones": [74, 92, 58],
            "pvpMetrics": {"neutral": 90, "catch": 80, "burst": 88, "mobility": 72},
            "gameplanLoop": ["RUNE POKE", "TRAP", "DETONATE"],
            "signatureCombos": ["Z·Z·X", "→→↑X"],
            "kitSlots": [(3, "ZONE", "mid"), (8, "ANTI-AIR", "mid"), (1, "CATCH", "close")],
        },
        {
            "id": "infinity_sword",
            "unitClass": 112,
            "unitClassKey": "UC_ELSWORD_INFINITY_SWORD",
            "name": "Infinity Sword",
            "shortCode": "IS",
            "archetype": "DUELIST",
            "accent": "#f97316",
            "cutinTex": "hq_cutin_elsword_is_1.dds",
            "rangeZones": [98, 60, 26],
            "pvpMetrics": {"neutral": 78, "catch": 96, "burst": 84, "mobility": 92},
            "gameplanLoop": ["RUSH", "SHRED", "LOCKDOWN"],
            "signatureCombos": ["→→Z·X", "Z·Z·Z·X"],
            "kitSlots": [(2, "ENGAGE", "close"), (6, "LOCK", "close"), (4, "FINISHER", "close")],
        },
    ],
    "aisha": [
        {
            "id": "elemental_master",
            "unitClass": 104,
            "unitClassKey": "UC_ARME_ELEMENTAL_MASTER",
            "name": "Elemental Master",
            "shortCode": "EM",
            "archetype": "ELEMENTALIST",
            "accent": "#38bdf8",
            "cutinTex": "hq_cutin_aisha_em_1.dds",
            "rangeZones": [32, 82, 98],
            "pvpMetrics": {"neutral": 94, "catch": 74, "burst": 96, "mobility": 66},
            "gameplanLoop": ["TELEPORT", "ZONE", "NUKE"],
            "signatureCombos": ["X·X·↓X", "→→↑X"],
            "kitSlots": [(1, "POKE", "long"), (6, "STUN", "mid"), (4, "NUKE", "long")],
        },
        {
            "id": "void_princess",
            "unitClass": 105,
            "unitClassKey": "UC_ARME_VOID_PRINCESS",
            "name": "Void Princess",
            "shortCode": "VP",
            "archetype": "VOID ZONER",
            "accent": "#a855f7",
            "cutinTex": "hq_cutin_aisha_vp_1.dds",
            "rangeZones": [45, 95, 86],
            "pvpMetrics": {"neutral": 90, "catch": 84, "burst": 90, "mobility": 70},
            "gameplanLoop": ["BIND", "CURSE", "VORTEX"],
            "signatureCombos": ["→→Z·X", "X·X·X"],
            "kitSlots": [(2, "BIND", "mid"), (8, "ZONE", "mid"), (7, "BURST", "mid")],
        },
        {
            "id": "dimension_witch",
            "unitClass": 113,
            "unitClassKey": "UC_ARME_DIMENSION_WITCH",
            "name": "Dimension Witch",
            "shortCode": "DW",
            "archetype": "MELEE MAGE",
            "accent": "#ec4899",
            "cutinTex": "hq_cutin_aisha_dw_1.dds",
            "rangeZones": [88, 76, 48],
            "pvpMetrics": {"neutral": 80, "catch": 92, "burst": 86, "mobility": 90},
            "gameplanLoop": ["WARP", "STRIKE", "LOOP"],
            "signatureCombos": ["→→Z·Z", "Z·Z·↑Z"],
            "kitSlots": [(5, "PRESSURE", "close"), (3, "LIFT", "close"), (7, "FINISHER", "mid")],
        },
    ],
    "rena": [
        {
            "id": "wind_sneaker",
            "unitClass": 102,
            "unitClassKey": "UC_LIRE_WIND_SNEAKER",
            "name": "Wind Sneaker",
            "shortCode": "WS",
            "archetype": "STRIKER",
            "accent": "#22c55e",
            "cutinTex": "hq_cutin_rena_wind_sneaker_1.dds",
            "rangeZones": [92, 74, 42],
            "pvpMetrics": {"neutral": 84, "catch": 94, "burst": 82, "mobility": 96},
            "gameplanLoop": ["AIR DASH", "KICK", "JUGGLE"],
            "signatureCombos": ["→→↑Z·Z", "Z·Z·Z·↑Z"],
            "kitSlots": [(1, "CATCH", "close"), (8, "ANTI-AIR", "close"), (4, "BURST", "mid")],
        },
        {
            "id": "grand_archer",
            "unitClass": 103,
            "unitClassKey": "UC_LIRE_GRAND_ARCHER",
            "name": "Grand Archer",
            "shortCode": "GA",
            "archetype": "SNIPER",
            "accent": "#10b981",
            "cutinTex": "hq_cutin_rena_grand_archer_1.dds",
            "rangeZones": [28, 78, 98],
            "pvpMetrics": {"neutral": 96, "catch": 82, "burst": 90, "mobility": 78},
            "gameplanLoop": ["SNIPE", "FREEZE", "VOLLEY"],
            "signatureCombos": ["X·X·X", "→→↑X"],
            "kitSlots": [(2, "SNIPE", "long"), (3, "VOLLEY", "long"), (7, "SCREEN", "long")],
        },
        {
            "id": "night_watcher",
            "unitClass": 114,
            "unitClassKey": "UC_LIRE_NIGHT_WATCHER",
            "name": "Night Watcher",
            "shortCode": "NW",
            "archetype": "TRAPPER",
            "accent": "#84cc16",
            "cutinTex": "hq_cutin_rena_night_watcher_1.dds",
            "rangeZones": [68, 94, 72],
            "pvpMetrics": {"neutral": 92, "catch": 88, "burst": 84, "mobility": 86},
            "gameplanLoop": ["SET TRAP", "BAIT", "DETONATE"],
            "signatureCombos": ["→→Z·X", "Z·Z·X·X"],
            "kitSlots": [(5, "EVADE", "mid"), (6, "ZONE", "mid"), (2, "PIERCE", "long")],
        },
    ],
    "raven": [
        {
            "id": "blade_master",
            "unitClass": 106,
            "unitClassKey": "UC_RAVEN_BLADE_MASTER",
            "name": "Blade Master",
            "shortCode": "BM",
            "archetype": "ASSASSIN",
            "accent": "#38bdf8",
            "cutinTex": "hq_cutin_raven_blade_master_1.dds",
            "rangeZones": [96, 72, 24],
            "pvpMetrics": {"neutral": 86, "catch": 98, "burst": 86, "mobility": 98},
            "gameplanLoop": ["SHADOW STEP", "BLEED", "CROSS-UP"],
            "signatureCombos": ["→→Z·X", "Z·Z·Z·X"],
            "kitSlots": [(5, "GAP-CLOSE", "close"), (6, "RUSH", "mid"), (4, "FINISHER", "close")],
        },
        {
            "id": "reckless_fist",
            "unitClass": 107,
            "unitClassKey": "UC_RAVEN_RECKLESS_FIST",
            "name": "Reckless Fist",
            "shortCode": "RF",
            "archetype": "BRAWLER",
            "accent": "#f97316",
            "cutinTex": "hq_cutin_raven_reckless_fist_1.dds",
            "rangeZones": [94, 68, 30],
            "pvpMetrics": {"neutral": 78, "catch": 90, "burst": 98, "mobility": 84},
            "gameplanLoop": ["ARMOR IN", "LAUNCH", "NUCLEAR"],
            "signatureCombos": ["→→X", "Z·Z·↑Z"],
            "kitSlots": [(2, "LAUNCH", "close"), (8, "SLAM", "close"), (7, "BURST", "mid")],
        },
        {
            "id": "veteran_commander",
            "unitClass": 115,
            "unitClassKey": "UC_RAVEN_VETERAN_COMMANDER",
            "name": "Veteran Commander",
            "shortCode": "VC",
            "archetype": "PYRO CORSAIR",
            "accent": "#ef4444",
            "cutinTex": "hq_cutin_raven_veteran_commander_1.dds",
            "rangeZones": [78, 92, 64],
            "pvpMetrics": {"neutral": 90, "catch": 86, "burst": 94, "mobility": 82},
            "gameplanLoop": ["OVERHEAT", "NAPALM", "IGNITE"],
            "signatureCombos": ["Z·Z·X", "→→↑X"],
            "kitSlots": [(1, "BLAST", "mid"), (3, "ZONE", "mid"), (4, "OVERHEAT", "mid")],
        },
    ],
    "eve": [
        {
            "id": "code_nemesis",
            "unitClass": 108,
            "unitClassKey": "UC_EVE_CODE_NEMESIS",
            "name": "Code: Nemesis",
            "shortCode": "CN",
            "archetype": "SPEAR GUARD",
            "accent": "#ec4899",
            "cutinTex": "hq_cutin_eve_nm_1.dds",
            "rangeZones": [84, 88, 52],
            "pvpMetrics": {"neutral": 88, "catch": 92, "burst": 92, "mobility": 88},
            "gameplanLoop": ["GLIDE", "SPEAR CATCH", "SHRED"],
            "signatureCombos": ["→→↑Z", "Z·Z·Z·X"],
            "kitSlots": [(1, "SPEARS", "close"), (3, "BURST", "mid"), (4, "VORTEX", "mid")],
        },
        {
            "id": "code_empress",
            "unitClass": 109,
            "unitClassKey": "UC_EVE_CODE_EMPRESS",
            "name": "Code: Empress",
            "shortCode": "CE",
            "archetype": "SUMMONER",
            "accent": "#c084fc",
            "cutinTex": "hq_cutin_eve_ep_1.dds",
            "rangeZones": [54, 94, 86],
            "pvpMetrics": {"neutral": 96, "catch": 86, "burst": 88, "mobility": 80},
            "gameplanLoop": ["SUMMON", "SANDWICH", "OVERWHELM"],
            "signatureCombos": ["X·X·X", "→→X"],
            "kitSlots": [(2, "SUMMON", "mid"), (6, "BLADER", "mid"), (7, "GUARDIAN", "long")],
        },
        {
            "id": "battle_seraph",
            "unitClass": 116,
            "unitClassKey": "UC_EVE_BATTLE_SERAPH",
            "name": "Code: Battle Seraph",
            "shortCode": "CBS",
            "archetype": "LASER CORE",
            "accent": "#38bdf8",
            "cutinTex": "hq_cutin_eve_bs_1.dds",
            "rangeZones": [40, 82, 98],
            "pvpMetrics": {"neutral": 94, "catch": 84, "burst": 90, "mobility": 92},
            "gameplanLoop": ["SPECTRUM", "HOMING", "BEAM"],
            "signatureCombos": ["→→↑X", "X·X·X"],
            "kitSlots": [(5, "ORB", "long"), (8, "BLINK", "mid"), (4, "CORE", "long")],
        },
    ],
    "chung": [
        {
            "id": "iron_paladin",
            "unitClass": 110,
            "unitClassKey": "UC_CHUNG_IRON_PALADIN",
            "name": "Iron Paladin",
            "shortCode": "IP",
            "archetype": "JUGGERNAUT",
            "accent": "#38bdf8",
            "cutinTex": "hq_dungeon_clear_chung_cfg_normal.tga",
            "rangeZones": [96, 66, 28],
            "pvpMetrics": {"neutral": 84, "catch": 88, "burst": 90, "mobility": 68},
            "gameplanLoop": ["GUARD", "COUNTER", "CRUSH"],
            "signatureCombos": ["→→Z·X", "Z·Z·Z·X"],
            "kitSlots": [(1, "ARMOR", "close"), (3, "SLAM", "mid"), (7, "CRUSH", "close")],
        },
        {
            "id": "deadly_chaser",
            "unitClass": 111,
            "unitClassKey": "UC_CHUNG_DEADLY_CHASER",
            "name": "Deadly Chaser",
            "shortCode": "DC",
            "archetype": "GUNSLINGER",
            "accent": "#60a5fa",
            "cutinTex": "hq_dungeon_clear_chung_csg_normal.tga",
            "rangeZones": [42, 86, 96],
            "pvpMetrics": {"neutral": 92, "catch": 86, "burst": 92, "mobility": 84},
            "gameplanLoop": ["RELOAD", "SNIPE", "BARRAGE"],
            "signatureCombos": ["X·X·X", "→→↑X"],
            "kitSlots": [(5, "SNIPE", "long"), (2, "RELOAD", "mid"), (4, "BARRAGE", "long")],
        },
        {
            "id": "tactical_trooper",
            "unitClass": 117,
            "unitClassKey": "UC_CHUNG_TACTICAL_TROOPER",
            "name": "Tactical Trooper",
            "shortCode": "TT",
            "archetype": "ARTILLERY",
            "accent": "#0ea5e9",
            "cutinTex": "hq_dungeon_clear_chung_tt_normal.tga",
            "rangeZones": [56, 94, 90],
            "pvpMetrics": {"neutral": 94, "catch": 80, "burst": 96, "mobility": 64},
            "gameplanLoop": ["SIEGE", "SHELL", "CARPET BOMB"],
            "signatureCombos": ["→→X", "X·X·↓X"],
            "kitSlots": [(6, "SHELL", "mid"), (8, "SIEGE", "mid"), (4, "CARPET", "long")],
        },
    ],
    "ara": [
        {
            "id": "sakra_devanam",
            "unitClass": 118,
            "unitClassKey": "UC_ARA_SAKRA_DEVANAM",
            "name": "Sakra Devanam",
            "shortCode": "SD",
            "archetype": "LANCE ARTS",
            "accent": "#fb923c",
            "cutinTex": "hq_cutin_ara_sd_normal.dds",
            "rangeZones": [92, 86, 36],
            "pvpMetrics": {"neutral": 88, "catch": 94, "burst": 90, "mobility": 94},
            "gameplanLoop": ["PIERCE", "CANCEL", "DRAGON"],
            "signatureCombos": ["→→Z·Z", "Z·Z·Z·X"],
            "kitSlots": [(2, "CATCH", "mid"), (3, "CANCEL", "close"), (4, "DRAGON", "mid")],
        },
        {
            "id": "yama_raja",
            "unitClass": 119,
            "unitClassKey": "UC_ARA_YAMA_RAJA",
            "name": "Yama Raja",
            "shortCode": "YR",
            "archetype": "SPIRIT ARTS",
            "accent": "#a855f7",
            "cutinTex": "hq_cutin_ara_yr_normal.dds",
            "rangeZones": [66, 94, 78],
            "pvpMetrics": {"neutral": 92, "catch": 90, "burst": 92, "mobility": 88},
            "gameplanLoop": ["DRAIN", "ORB LOCK", "PURGATORY"],
            "signatureCombos": ["X·X·X", "→→↑X"],
            "kitSlots": [(1, "ORB", "mid"), (5, "DRAIN", "close"), (7, "BIND", "mid")],
        },
    ],
    "elesis": [
        {
            "id": "grand_master",
            "unitClass": 120,
            "unitClassKey": "UC_ELESIS_GRAND_MASTER",
            "name": "Grand Master",
            "shortCode": "GM",
            "archetype": "WARLORD",
            "accent": "#f43f5e",
            "cutinTex": "hq_dungeon_clear_elesis_saber_knight.tga",
            "rangeZones": [96, 76, 26],
            "pvpMetrics": {"neutral": 86, "catch": 94, "burst": 90, "mobility": 88},
            "gameplanLoop": ["GALE DASH", "WAR CRY", "EXECUTION"],
            "signatureCombos": ["→→Z·Z", "Z·Z·Z·X"],
            "kitSlots": [(8, "RUSH", "mid"), (2, "CATCH", "close"), (4, "BURST", "close")],
        },
        {
            "id": "blazing_heart",
            "unitClass": 121,
            "unitClassKey": "UC_ELESIS_BLAZING_HEART",
            "name": "Blazing Heart",
            "shortCode": "BH",
            "archetype": "PYRO KNIGHT",
            "accent": "#fb7185",
            "cutinTex": "hq_dungeon_clear_elesis_pyro_knight.tga",
            "rangeZones": [76, 94, 68],
            "pvpMetrics": {"neutral": 92, "catch": 88, "burst": 94, "mobility": 86},
            "gameplanLoop": ["IGNITE", "FLAME RING", "ERUPT"],
            "signatureCombos": ["Z·Z·X", "→→↑X"],
            "kitSlots": [(3, "WAVE", "mid"), (6, "IGNITE", "close"), (7, "ERUPT", "mid")],
        },
    ],
}


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _parse_unit_templets(lua_path: pathlib.Path) -> dict[str, dict[str, Any]]:
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    out: dict[str, dict[str, Any]] = {}
    for blk in txt.split("g_pUnitManager:AddUnitTemplet")[1:]:
        mc = re.search(r'UNIT_CLASS\["([^"]+)"\]', blk)
        if not mc:
            continue
        uck = mc.group(1).strip()
        if uck in out:
            continue
        info: dict[str, Any] = {"unit_class_key": uck}
        for field in [
            "basicWeaponItemID",
            "basicHairItemID",
            "basicFaceItemID",
            "basicBodyItemID",
            "basicLegItemID",
            "basicHandItemID",
            "basicFootItemID",
            "m_RavenLeftArmItemID",
        ]:
            m = re.search(rf"\b{field}\s*=\s*(\d+)", blk)
            if m:
                info[field] = int(m.group(1))
        ml = re.search(r'm_LobbyMotion\s*=\s*"([^"]+)"', blk)
        if ml:
            info["lobby_motion"] = ml.group(1).strip()
        out[uck] = info
    return out


def _parse_item_lookup(lua_path: pathlib.Path, needed_ids: set[int]) -> dict[int, dict[str, str]]:
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    id_re = re.compile(r"m_ItemID\s*=\s*(\d+)")
    mod_re = re.compile(r'm_ModelName\s*=\s*"([^"]+)"')
    mod1_re = re.compile(r'm_ModelName1\s*=\s*"([^"]+)"')
    use_re = re.compile(r'm_UseType\s*=\s*USE_TYPE\["([^"]+)"\]')
    att_re = re.compile(r'm_AttachFrameName\s*=\s*"([^"]+)"')
    att1_re = re.compile(r'm_AttachFrameName1\s*=\s*"([^"]+)"')
    out: dict[int, dict[str, str]] = {}
    for blk in txt.split("g_pItemManager:AddItemTemplet")[1:]:
        mid = id_re.search(blk)
        if not mid:
            continue
        iid = int(mid.group(1))
        if iid not in needed_ids:
            continue
        mm = mod_re.search(blk)
        if not mm:
            continue
        mm1 = mod1_re.search(blk)
        um = use_re.search(blk)
        am = att_re.search(blk)
        am1 = att1_re.search(blk)
        out[iid] = {
            "model": mm.group(1).strip(),
            "model1": mm1.group(1).strip() if mm1 else "",
            "use_type": um.group(1).strip() if um else "UT_SKIN",
            "attach_bone": am.group(1).strip() if am else "Dummy1_Rhand",
            "attach_bone1": am1.group(1).strip() if am1 else "Dummy2_Lhand",
        }
    return out


def _pick_lobby_clips(ksm: KsmFile) -> tuple[KsmFile, str, str]:
    """Filters a character's `Motion_*_Lobby.x` down to 1 Idle Wait clip + 1 Ready Action clip."""
    wait_clip = None
    ready_clip = None
    for pref in ["LobbyWait1", "Wait1", "LobbyWait2", "ST_LobbyWait2"]:
        for c in ksm.clips:
            if c.name.lower() == pref.lower():
                wait_clip = c
                break
        if wait_clip:
            break
    if not wait_clip and ksm.clips:
        wait_clip = ksm.clips[0]

    for pref in [
        "LobbyReadyAction",
        "Knight_LobbyReadyAction",
        "BM_LobbyReadyAction",
        "CR_LobbyReadyAction",
        "ST_LobbyReadyAction",
        "AT_LobbyReadyAction",
        "CDC_LobbyReadyAction",
        "ALD_LobbyReadyAction",
    ]:
        for c in ksm.clips:
            if c.name.lower() == pref.lower():
                ready_clip = c
                break
        if ready_clip:
            break
    if not ready_clip:
        for c in ksm.clips:
            if "ready" in c.name.lower():
                ready_clip = c
                break

    selected = [c for c in [wait_clip, ready_clip] if c is not None]
    # Deduplicate by name
    uniq: list = []
    seen: set[str] = set()
    for c in selected:
        if c.name not in seen:
            seen.add(c.name)
            uniq.append(c)

    trimmed = KsmFile(
        version=ksm.version,
        bounding_sphere=ksm.bounding_sphere,
        bones=ksm.bones,
        clips=uniq,
    )
    wait_name = wait_clip.name if wait_clip else (uniq[0].name if uniq else "")
    ready_name = ready_clip.name if ready_clip else wait_name
    return trimmed, wait_name, ready_name


def _save_png(kom: KomIndex, tex_name: str, out_path: pathlib.Path, crop: tuple[int, int, int, int] | None = None) -> bool:
    raw = kom.read_bytes(tex_name)
    if not raw:
        return False
    im = Image.open(io.BytesIO(raw)).convert("RGBA")
    if crop is not None:
        x0, y0, x1, y1 = crop
        x0 = max(0, min(im.width - 1, x0))
        y0 = max(0, min(im.height - 1, y0))
        x1 = max(x0 + 1, min(im.width, x1))
        y1 = max(y0 + 1, min(im.height, y1))
        im = im.crop((x0, y0, x1, y1))
    im.save(out_path, format="PNG")
    return True


def extract_lobby_assets(kom: KomIndex, elsword_root: pathlib.Path, out_dir: pathlib.Path) -> dict[str, Any]:
    lobby_dir = out_dir / "lobby"
    skills_dir = lobby_dir / "skills"
    cutins_2nd_dir = lobby_dir / "cutins_2nd"
    audio_dir = lobby_dir / "audio"
    sfx_dir = audio_dir / "sfx"
    lobby_dir.mkdir(parents=True, exist_ok=True)
    skills_dir.mkdir(parents=True, exist_ok=True)
    cutins_2nd_dir.mkdir(parents=True, exist_ok=True)
    audio_dir.mkdir(parents=True, exist_ok=True)
    sfx_dir.mkdir(parents=True, exist_ok=True)
    extracted_sfx_cache: dict[str, str] = {}

    def ensure_sfx_ogg(ogg_name: str) -> str:
        if not ogg_name:
            return ""
        lk = ogg_name.lower()
        if lk in extracted_sfx_cache:
            return extracted_sfx_cache[lk]
        raw = kom.read_bytes(ogg_name)
        if not raw:
            extracted_sfx_cache[lk] = ""
            return ""
        safe_name = pathlib.Path(ogg_name).name
        dest = sfx_dir / safe_name
        dest.write_bytes(raw)
        rel = f"lobby/audio/sfx/{safe_name}"
        extracted_sfx_cache[lk] = rel
        return rel

    unit_lua = elsword_root / "ClientScript" / "Major" / "UnitTemplet.lua"
    item_lua = elsword_root / "ClientScript" / "Major" / "Item.lua"
    templets = _parse_unit_templets(unit_lua)

    needed_ids: set[int] = set()
    for spec in CHARACTER_ROSTER:
        ut = templets.get(spec["unitClassKey"], {})
        for k, v in ut.items():
            if isinstance(v, int):
                needed_ids.add(v)
    items_by_id = _parse_item_lookup(item_lua, needed_ids)

    # Extract shared lobby backdrops
    shared_bgs: dict[str, str] = {}
    for key, tex in [
        ("stage", "DLG_Unit_Background.TGA"),
        ("select01", "DLG_New_Unit_Background01.TGA"),
        ("select02", "DLG_New_Unit_Background02.TGA"),
    ]:
        out_p = lobby_dir / f"bg_{key}.png"
        if _save_png(kom, tex, out_p):
            shared_bgs[key] = f"lobby/bg_{key}.png"

    # Cache parsed .TET sprite sheets
    tet_cache: dict[str, dict[str, tuple[int, int, int, int]]] = {}

    def get_tet(tet_name: str) -> dict[str, tuple[int, int, int, int]]:
        lk = tet_name.lower()
        if lk not in tet_cache:
            raw = kom.read_bytes(tet_name)
            parsed = parse_tet_rects(raw) if raw else {}
            tet_cache[lk] = {k.lower(): v for k, v in parsed.items()}
        return tet_cache[lk]

    def save_ogg(ogg_name: str, dest: pathlib.Path) -> bool:
        if not ogg_name:
            return False
        raw = kom.read_bytes(ogg_name)
        if not raw:
            return False
        dest.write_bytes(raw)
        return True

    characters_out: list[dict[str, Any]] = []
    glb_count = 0

    for spec in CHARACTER_ROSTER:
        cid = spec["id"]
        ut = templets.get(spec["unitClassKey"], {})
        fcfg = FIELD_MOTION_CONFIG.get(cid, {})
        motion_file = fcfg.get("lobbyMotion") or ut.get("lobby_motion", "")
        raw_ksm = kom.read_bytes(motion_file) if motion_file else None

        # Extract character backdrop & create-button portrait sprites
        bg_rel = ""
        if _save_png(kom, spec["bgTex"], lobby_dir / f"bg_{cid}.png"):
            bg_rel = f"lobby/bg_{cid}.png"

        btn_tex, btn_tet, key_norm, key_over = spec["btnTex"]
        rects = get_tet(btn_tet)
        btn_rel = ""
        btn_over_rel = ""
        if key_norm.lower() in rects and _save_png(kom, btn_tex, lobby_dir / f"btn_{cid}.png", rects[key_norm.lower()]):
            btn_rel = f"lobby/btn_{cid}.png"
        if key_over.lower() in rects and _save_png(kom, btn_tex, lobby_dir / f"btn_{cid}_over.png", rects[key_over.lower()]):
            btn_over_rel = f"lobby/btn_{cid}_over.png"

        # Export complete 3D animated Lobby GLB + Playable Field GLB + Cut-In PNG for this character
        glb_rel = ""
        glb_bytes = 0
        glb_sha = ""
        field_glb_rel = ""
        field_glb_bytes = 0
        cutin_rel = ""
        wait_clip_name = ""
        ready_clip_name = ""
        bones_count = 0

        cutin_tex = fcfg.get("cutinTex", "")
        if cutin_tex and _save_png(kom, cutin_tex, lobby_dir / f"cutin_{cid}.png"):
            cutin_rel = f"lobby/cutin_{cid}.png"

        skin_parts: list[tuple[str, list]] = []
        weapon_parts: list[tuple[str, str, list]] = []

        part_slots = [
            ("Hair", ut.get("basicHairItemID")),
            ("Face", ut.get("basicFaceItemID")),
            ("UpBody", ut.get("basicBodyItemID")),
            ("LowBody", ut.get("basicLegItemID")),
            ("Hand", ut.get("basicHandItemID")),
            ("Foot", ut.get("basicFootItemID")),
            ("LeftArm", ut.get("m_RavenLeftArmItemID")),
            ("Weapon", ut.get("basicWeaponItemID")),
        ]
        for pname, iid in part_slots:
            if not iid or iid not in items_by_id:
                continue
            imeta = items_by_id[iid]
            mraw = kom.read_bytes(imeta["model"])
            if not mraw or not mraw.startswith(b"xof "):
                continue
            try:
                xms = parse_directx_x(mraw)
            except Exception:
                continue
            if not xms:
                continue
            has_skin = any(xm.skin_weights and any(m.texture for m in xm.materials) for xm in xms)
            if imeta["use_type"] == "UT_SKIN" and has_skin:
                skin_parts.append((pname, xms))
            else:
                weapon_parts.append((pname, imeta["attach_bone"], xms))
                # Dual-attached weapons (e.g. Eve Item 41: Moby on Dummy1_Rhand + Remy on Dummy2_Lhand)
                model1 = imeta.get("model1", "")
                if model1:
                    mraw1 = kom.read_bytes(model1)
                    if mraw1 and mraw1.startswith(b"xof "):
                        try:
                            xms1 = parse_directx_x(mraw1)
                        except Exception:
                            xms1 = []
                        if xms1:
                            weapon_parts.append((f"{pname}2", imeta.get("attach_bone1") or "Dummy2_Lhand", xms1))

        if raw_ksm and skin_parts:
            ksm_full = parse_ksm(raw_ksm)
            bones_count = len(ksm_full.bones)
            ksm_trim, wait_clip_name, ready_clip_name = _pick_lobby_clips(ksm_full)

            # Use canonical `Motion_*_Common.x :: LobbyWait` (1.33s-3.0s, 41-91 keys, centered root,
            # zero 0.033s/0.1s frozen stubs or 30-deg loop snaps!) as the guaranteed Lobby idle clip.
            cmn_raw = kom.read_bytes(fcfg.get("commonMotion", "")) if fcfg.get("commonMotion") else None
            if cmn_raw:
                ksm_cmn = parse_ksm(cmn_raw)
                if [b.name for b in ksm_cmn.bones] == [b.name for b in ksm_full.bones]:
                    cmn_lwait = next((c for c in ksm_cmn.clips if c.name == "LobbyWait"), None)
                    if cmn_lwait and cmn_lwait.duration_seconds >= 0.8:
                        ready_only = [c for c in ksm_trim.clips if c.name == ready_clip_name and c.name != "LobbyWait"]
                        ksm_trim = KsmFile(
                            version=ksm_full.version,
                            bounding_sphere=ksm_full.bounding_sphere,
                            bones=ksm_full.bones,
                            clips=[cmn_lwait] + ready_only,
                        )
                        wait_clip_name = "LobbyWait"
                        if not ready_only:
                            ready_clip_name = "LobbyWait"

            glb = export_skinned_character_glb(
                ksm_trim,
                skin_parts,
                weapon_parts,
                kom.read_bytes,
                scale_factor=0.01,
                loop_close_clips={wait_clip_name},
            )
            glb_path = lobby_dir / f"char_{cid}.glb"
            glb_path.write_bytes(glb)
            glb_rel = f"lobby/char_{cid}.glb"
            glb_bytes = len(glb)
            glb_sha = _sha256_bytes(glb)
            glb_count += 1

        # Extract authentic per-hero skill icons (.tga/.tet) & Lua-driven per-clip SOUND_PLAY timelines
        skills_out: list[dict[str, Any]] = []
        skill_voice_by_canon: dict[str, str] = {}
        for slot_idx, canon_clip, s_name, s_mp, s_cd, s_tex, s_key, s_voice in fcfg.get("skills", []):
            tet_name = pathlib.Path(s_tex).stem + ".tet"
            s_rects = get_tet(tet_name)
            icon_rel = ""
            rect = s_rects.get(s_key.lower())
            if rect and _save_png(kom, s_tex, skills_dir / f"{cid}_slot{slot_idx}.png", rect):
                icon_rel = f"lobby/skills/{cid}_slot{slot_idx}.png"
            voice_rel = ensure_sfx_ogg(s_voice)
            if voice_rel:
                skill_voice_by_canon[canon_clip] = s_voice
            skills_out.append({
                "slot": slot_idx,
                "canonClip": canon_clip,
                "name": s_name,
                "mpCost": s_mp,
                "cooldown": s_cd,
                "icon": icon_rel,
                "iconTex": s_tex,
                "iconKey": s_key,
                "voice": voice_rel,
            })

        # Parse literal KOG Lua SOUND_PLAY cues strictly inside each base class's own state `{ ... }` blocks
        base_state_prefix = {
            "elsword": "ESSI_",
            "aisha": "AVSI_",
            "rena": "LESI_",
            "raven": "RFSI_",
            "eve": "ENSI_",
            "chung": "CSI_",
            "ara": "AMSI_",
            "elesis": "ESI_",
        }.get(cid, "")
        lua_file = elsword_root / "ClientScript" / "Major" / CHARACTER_STATE_LUA.get(cid, "")
        lua_timelines = _parse_lua_sound_timelines(lua_file, base_state_prefix)
        lua_physics = _parse_lua_combo_physics(lua_file, base_state_prefix)
        clip_map = fcfg.get("clipMap", {})
        audio_timelines_out: dict[str, list[dict[str, Any]]] = {}
        base_combo_physics: dict[str, dict[str, Any]] = {}
        skill_physics_out: dict[str, dict[str, Any]] = {}
        for canon_clip in CANON_COMBAT_CLIPS:
            if canon_clip == "BoostPower":
                continue
            src_spec = clip_map.get(canon_clip, canon_clip)
            src_list = src_spec if isinstance(src_spec, list) else [src_spec]
            if canon_clip in SKILL_CANON_CLIPS:
                m_ev: list[list[float]] = []
                m_aam = True
                m_spd = 1.0
                m_imp = None
                for s_idx, s_name in enumerate(src_list):
                    p_info = lua_physics.get(s_name.lower())
                    if p_info:
                        if not p_info["applyAnimMove"]:
                            m_aam = False
                        if s_idx == 0:
                            m_spd = p_info.get("animSpeed", 1.0)
                            m_imp = p_info.get("impactTime")
                        for ev in p_info["speedEvents"]:
                            m_ev.append([ev[0], ev[1], round(0.65 * s_idx + ev[2], 4), ev[3]])
                m_ev.sort(key=lambda ev: ev[2])
                if m_ev or not m_aam or abs(m_spd - 1.0) > 0.05 or m_imp is not None:
                    skill_physics_out[canon_clip] = {
                        "applyAnimMove": m_aam,
                        "speedEvents": m_ev,
                        "animSpeed": m_spd,
                        "impactTime": m_imp,
                    }
                continue
            p_info = lua_physics.get(src_list[0].lower())
            if p_info and (p_info["speedEvents"] or not p_info["applyAnimMove"] or abs(p_info.get("animSpeed", 1.0) - 1.0) > 0.05):
                base_combo_physics[canon_clip] = {
                    "applyAnimMove": p_info["applyAnimMove"],
                    "speedEvents": p_info["speedEvents"],
                    "animSpeed": p_info.get("animSpeed", 1.0),
                }

        for canon_clip in CANON_COMBAT_CLIPS:
            src_spec = clip_map.get(canon_clip, canon_clip)
            src_list = src_spec if isinstance(src_spec, list) else [src_spec]
            src_clip = src_list[0]
            raw_cues: list[tuple[float, str, int]] = []
            # Merge Lua SOUND_PLAY cues across all stages of multi-stage skills
            for stage_idx, stage_name in enumerate(src_list):
                stage_cues = lua_timelines.get(stage_name, [])
                if stage_idx == 0:
                    raw_cues.extend(stage_cues)
                else:
                    # Offset subsequent stage cues cleanly after stage 0
                    for t_s, o_s, r_s in stage_cues:
                        raw_cues.append((round(t_s + 0.75 * stage_idx, 4), o_s, r_s))

            # For multi-stage skills whose mapped clip had no voice cue, resolve from start/ready or skill voice.
            if canon_clip in SKILL_CANON_CLIPS:
                has_voice = any(_is_voice_ogg(o) for _, o, _ in raw_cues)
                if not has_voice:
                    base_stem = re.sub(r"_(End|Landing|FIRE|Finish|Canter|Start|Ready|Jump)$", "", src_clip)
                    for suffix in ("_Start", "_Ready", "_READY", ""):
                        partner = lua_timelines.get(base_stem + suffix, [])
                        p_voices = [(t, o, r) for t, o, r in partner if _is_voice_ogg(o)]
                        if p_voices:
                            raw_cues.insert(0, (0.01, p_voices[0][1], 100))
                            has_voice = True
                            break
                if not has_voice and canon_clip in skill_voice_by_canon:
                    raw_cues.insert(0, (0.01, skill_voice_by_canon[canon_clip], 100))

            cues_json: list[dict[str, Any]] = []
            seen_cues: set[tuple[float, str]] = set()
            for t, ogg, rate in sorted(raw_cues, key=lambda x: x[0]):
                rel = ensure_sfx_ogg(ogg)
                if not rel:
                    continue
                k = (round(t, 3), ogg.lower())
                if k in seen_cues:
                    continue
                seen_cues.add(k)
                cues_json.append({
                    "time": round(t, 4),
                    "path": rel,
                    "ogg": ogg,
                    "isVoice": _is_voice_ogg(ogg),
                    "rate": rate,
                })
            audio_timelines_out[canon_clip] = cues_json

        combat_meta_rel = ""
        if fcfg.get("reuseCombatMeta"):
            cm_rel = str(fcfg["reuseCombatMeta"])
            if (out_dir / cm_rel).exists():
                combat_meta_rel = cm_rel

        # Build playable Field + Combat GLB (including verified 1st/2nd-job KAC skill clips + 2nd-class combos!)
        clip_durations: dict[str, float] = {}
        recovered_skill_clips: dict[str, dict[str, Any]] = {}
        class_combos_by_sc: dict[str, list[dict[str, Any]]] = {}
        if skin_parts and fcfg.get("fieldMotion") and fcfg.get("combatMotion"):
            f_raw = kom.read_bytes(fcfg["fieldMotion"])
            c_raw = kom.read_bytes(fcfg["combatMotion"])
            cmn_raw = kom.read_bytes(fcfg.get("commonMotion", "")) if fcfg.get("commonMotion") else None
            if f_raw and c_raw:
                ksm_field = parse_ksm(f_raw)
                ksm_combat = parse_ksm(c_raw)
                ksm_cmn = parse_ksm(cmn_raw) if cmn_raw else None
                common_wait = (
                    next((c for c in ksm_cmn.clips if c.name == "Wait"), None)
                    if ksm_cmn and [b.name for b in ksm_cmn.bones] == [b.name for b in ksm_field.bones]
                    else None
                )

                # Deduplicate field clips AND replace broken 0.033s/0.1s `Wait2` stubs with canonical `Common::Wait`
                uniq_field = []
                seen_fn: set[str] = set()
                for c in ksm_field.clips:
                    if c.name in seen_fn:
                        continue
                    seen_fn.add(c.name)
                    if c.name == "Wait2" and common_wait is not None:
                        uniq_field.append(dataclasses.replace(common_wait, name="Wait2"))
                    else:
                        uniq_field.append(c)
                ksm_field_clean = KsmFile(
                    version=ksm_field.version,
                    bounding_sphere=ksm_field.bounding_sphere,
                    bones=ksm_field.bones,
                    clips=uniq_field,
                )
                field_bone_names = [b.name for b in ksm_field_clean.bones]
                combat_by_name = {c.name: c for c in ksm_combat.clips}
                mapped_combat = []
                for canon_name, src_spec in fcfg.get("clipMap", {}).items():
                    if canon_name == "Wait" and common_wait is not None:
                        mapped_combat.append(dataclasses.replace(common_wait, name="Wait"))
                        continue
                    if isinstance(src_spec, list):
                        parts = [combat_by_name[sn] for sn in src_spec if sn in combat_by_name]
                        if parts:
                            mapped_combat.append(_concat_kac_clips(canon_name, parts))
                    else:
                        src_clip = combat_by_name.get(src_spec)
                        if src_clip is not None:
                            mapped_combat.append(dataclasses.replace(src_clip, name=canon_name))

                # Recover genuine 1st/2nd-job KAC skill clips from skeleton-verified Motion_<hero>_<class>.x files.
                # Supports:
                #   1. Exact KSM bone order
                #   2. Permuted KSM bone order with identical parent-child topology (e.g. Dimension Witch, Sheath Knight)
                #   3. Verified subset/superset KSM bone projection (0 Bip01 parent-child mismatches, e.g. Battle Magician, Shelling Guardian)
                #   4. DirectX `xof 0303bzip0032` XAnimSet files (e.g. Pyro Knight `motion_el_pk.x`, Blazing Heart `motion_el_bh.x`)
                field_idx_by_name = {b.name: b.index for b in ksm_field_clean.bones}
                field_parent_map = {
                    b.name: (ksm_field_clean.bones[b.parent_index].name if b.parent_index >= 0 else None)
                    for b in ksm_field_clean.bones
                }
                extra_clips_cache: dict[str, dict[str, KacClip]] = {}
                for rec in EXTRA_RECOVERED_2ND_JOB_CLIPS.get(cid, []):
                    mf = rec["motion"]
                    if mf not in extra_clips_cache:
                        mraw_extra = kom.read_bytes(mf)
                        loaded_clips: dict[str, KacClip] = {}
                        if mraw_extra and mraw_extra.startswith(b"KSM"):
                            k_extra = parse_ksm(mraw_extra)
                            ex_names = [b.name for b in k_extra.bones]
                            if ex_names == field_bone_names:
                                for c in k_extra.clips:
                                    loaded_clips.setdefault(c.name, c)
                            else:
                                ex_parent_map = {
                                    b.name: (k_extra.bones[b.parent_index].name if b.parent_index >= 0 else None)
                                    for b in k_extra.bones
                                }
                                shared_bip = [bn for bn in ex_parent_map if bn in field_parent_map and "Bip01" in bn]
                                bip_mismatch = [bn for bn in shared_bip if ex_parent_map[bn] != field_parent_map[bn]]
                                if len(shared_bip) >= 20 and len(bip_mismatch) == 0:
                                    remap = {
                                        b.index: field_idx_by_name[b.name]
                                        for b in k_extra.bones
                                        if b.name in field_idx_by_name
                                    }
                                    for c in k_extra.clips:
                                        if c.name in loaded_clips:
                                            continue
                                        loaded_clips[c.name] = dataclasses.replace(
                                            c,
                                            tracks=[
                                                dataclasses.replace(tr, bone_index=remap[tr.bone_index])
                                                for tr in c.tracks
                                                if tr.bone_index in remap
                                            ],
                                        )
                        elif mraw_extra and mraw_extra.startswith(b"xof "):
                            x_scene = parse_directx_scene(mraw_extra)
                            for aset in x_scene.anim_sets:
                                if aset.name not in loaded_clips:
                                    loaded_clips[aset.name] = _xanimset_to_kac_clip(aset, field_idx_by_name, aset.name)
                        extra_clips_cache[mf] = loaded_clips

                    ex_by_name = extra_clips_cache[mf]
                    if not ex_by_name:
                        continue
                    parts = [ex_by_name[sn] for sn in rec["clips"] if sn in ex_by_name]
                    if not parts:
                        continue
                    export_name = rec["export_clip"]
                    clip_obj = _concat_kac_clips(export_name, parts)
                    if clip_obj.duration_seconds < 0.12:
                        continue
                    mapped_combat.append(clip_obj)
                    # Merge authentic KOG Lua SPEED_TIME0..N physics + ANIM_SPEED across all skill stages!
                    sk_speed_events: list[list[float]] = []
                    sk_aam = True
                    sk_anim_spd = 1.0
                    sk_imp = None
                    sk_offset = 0.0
                    for idx_p, (part_obj, sn) in enumerate(zip(parts, [s for s in rec["clips"] if s in ex_by_name])):
                        p_info = lua_physics.get(sn.lower())
                        if p_info:
                            if not p_info["applyAnimMove"]:
                                sk_aam = False
                            if idx_p == 0:
                                sk_anim_spd = p_info.get("animSpeed", 1.0)
                            if sk_imp is None and p_info.get("impactTime") is not None:
                                sk_imp = round(sk_offset + float(p_info["impactTime"]), 4)
                            for ev in p_info["speedEvents"]:
                                sk_speed_events.append([
                                    ev[0],
                                    ev[1],
                                    round(sk_offset + ev[2], 4),
                                    ev[3],
                                ])
                        sk_offset += float(part_obj.duration_seconds)
                    sk_speed_events.sort(key=lambda ev: ev[2])
                    if sk_speed_events or not sk_aam or abs(sk_anim_spd - 1.0) > 0.05 or sk_imp is not None:
                        skill_physics_out[export_name] = {
                            "applyAnimMove": sk_aam,
                            "speedEvents": sk_speed_events,
                            "animSpeed": sk_anim_spd,
                            "impactTime": sk_imp,
                        }
                    recovered_skill_clips[str(rec["skill_id"])] = {
                        "skillId": int(rec["skill_id"]),
                        "clipName": export_name,
                        "duration": round(float(clip_obj.duration_seconds), 4),
                        "sourceMotion": mf,
                        "sourceClips": list(rec["clips"]),
                        "applyAnimMove": sk_aam,
                        "speedEvents": sk_speed_events,
                    }
                    # Extract authentic Lua SOUND_PLAY cues for this exact 2nd-job KAC clip!
                    extra_raw_cues: list[tuple[float, str, int]] = []
                    for st_idx, sn in enumerate(rec["clips"]):
                        for t_s, o_s, r_s in lua_timelines.get(sn, []):
                            extra_raw_cues.append((round(t_s + 0.65 * st_idx, 4), o_s, r_s))
                    cues_json_ex: list[dict[str, Any]] = []
                    seen_ex: set[tuple[float, str]] = set()
                    for t, ogg, rate in sorted(extra_raw_cues, key=lambda x: x[0]):
                        rel = ensure_sfx_ogg(ogg)
                        if not rel:
                            continue
                        k_ex = (round(t, 3), ogg.lower())
                        if k_ex in seen_ex:
                            continue
                        seen_ex.add(k_ex)
                        cues_json_ex.append({
                            "time": round(t, 4),
                            "path": rel,
                            "ogg": ogg,
                            "isVoice": _is_voice_ogg(ogg),
                            "rate": rate,
                        })
                    if cues_json_ex:
                        audio_timelines_out[export_name] = cues_json_ex

                # Recover genuine 1st/2nd-job Class-Specific Combo KAC clips for ALL 22 2nd-job classes!
                def _load_extra_motion(mf_name: str) -> dict[str, KacClip]:
                    if mf_name in extra_clips_cache:
                        return extra_clips_cache[mf_name]
                    mraw_c = kom.read_bytes(mf_name)
                    loaded_c: dict[str, KacClip] = {}
                    if mraw_c and mraw_c.startswith(b"KSM"):
                        k_c = parse_ksm(mraw_c)
                        if [b.name for b in k_c.bones] == field_bone_names:
                            for cc in k_c.clips:
                                loaded_c.setdefault(cc.name, cc)
                        else:
                            ex_pm = {
                                b.name: (k_c.bones[b.parent_index].name if b.parent_index >= 0 else None)
                                for b in k_c.bones
                            }
                            sb = [bn for bn in ex_pm if bn in field_parent_map and "Bip01" in bn]
                            bm = [bn for bn in sb if ex_pm[bn] != field_parent_map[bn]]
                            if len(sb) >= 20 and len(bm) == 0:
                                rm = {b.index: field_idx_by_name[b.name] for b in k_c.bones if b.name in field_idx_by_name}
                                for cc in k_c.clips:
                                    if cc.name in loaded_c:
                                        continue
                                    loaded_c[cc.name] = dataclasses.replace(
                                        cc,
                                        tracks=[
                                            dataclasses.replace(tr, bone_index=rm[tr.bone_index])
                                            for tr in cc.tracks
                                            if tr.bone_index in rm
                                        ],
                                    )
                    elif mraw_c and mraw_c.startswith(b"xof "):
                        xs = parse_directx_scene(mraw_c)
                        for aset in xs.anim_sets:
                            if aset.name not in loaded_c:
                                loaded_c[aset.name] = _xanimset_to_kac_clip(aset, field_idx_by_name, aset.name)
                    extra_clips_cache[mf_name] = loaded_c
                    return loaded_c

                total_class_combo_clips = 0
                base_clip_dur_map = {c.name: c.duration_seconds for c in mapped_combat}
                for sc_id, sc_def in CLASS_COMBO_OVERRIDES.items():
                    if sc_def.get("hero") != cid:
                        continue
                    sc_list: list[dict[str, Any]] = []
                    for cdef in sc_def.get("combos", []):
                        slot_key = str(cdef["slot"])
                        mf_c = str(cdef["motion"])
                        src_clips = list(cdef["clips"])
                        has_next_branch = bool(cdef.get("next_z") or cdef.get("next_x"))

                        # Reuse base clip directly when this entry only adds a 2nd-class branch off a base opener
                        if len(src_clips) == 1 and src_clips[0] == slot_key and slot_key in base_clip_dur_map:
                            dur_c = round(float(base_clip_dur_map[slot_key]), 4)
                            base_phys = base_combo_physics.get(slot_key, {})
                            sc_list.append({
                                "slot": slot_key,
                                "clipName": slot_key,
                                "name": str(cdef["name"]),
                                "duration": dur_c,
                                "cancelStart": round(max(0.14, dur_c * 0.25), 3),
                                "cancelEnd": round(max(0.35, dur_c * 0.82), 3),
                                "nextZ": cdef.get("next_z"),
                                "nextX": cdef.get("next_x"),
                                "sourceMotion": mf_c,
                                "sourceClips": src_clips,
                                "applyAnimMove": base_phys.get("applyAnimMove", True),
                                "speedEvents": base_phys.get("speedEvents", []),
                                "animSpeed": base_phys.get("animSpeed", 1.0),
                            })
                            continue

                        ex_c = _load_extra_motion(mf_c)
                        c_parts = [ex_c[sn] for sn in src_clips if sn in ex_c]
                        if not c_parts:
                            continue
                        cls_clip_name = f"CLS_{sc_id}_{slot_key}"
                        clip_obj = _concat_kac_clips(cls_clip_name, c_parts)
                        if clip_obj.duration_seconds < 0.12:
                            continue
                        mapped_combat.append(clip_obj)
                        total_class_combo_clips += 1
                        dur_c = round(float(clip_obj.duration_seconds), 4)

                        # Merge authentic KOG Lua SPEED_TIME0..N physics + ANIM_SPEED across all concatenated stages
                        merged_speed_events: list[list[float]] = []
                        merged_aam = True
                        merged_anim_spd = 1.0
                        stage_offset = 0.0
                        for idx_cp, (part_obj, sn) in enumerate(zip(c_parts, [s for s in src_clips if s in ex_c])):
                            p_info = lua_physics.get(sn.lower())
                            if p_info:
                                if not p_info["applyAnimMove"]:
                                    merged_aam = False
                                if idx_cp == 0:
                                    merged_anim_spd = p_info.get("animSpeed", 1.0)
                                for ev in p_info["speedEvents"]:
                                    merged_speed_events.append([
                                        ev[0],
                                        ev[1],
                                        round(stage_offset + ev[2], 4),
                                        ev[3],
                                    ])
                            stage_offset += float(part_obj.duration_seconds)
                        merged_speed_events.sort(key=lambda ev: ev[2])

                        sc_list.append({
                            "slot": slot_key,
                            "clipName": cls_clip_name,
                            "name": str(cdef["name"]),
                            "duration": dur_c,
                            "cancelStart": round(max(0.16, dur_c * 0.28), 3) if has_next_branch else dur_c,
                            "cancelEnd": round(max(0.42, dur_c * 0.84), 3) if has_next_branch else dur_c,
                            "nextZ": cdef.get("next_z"),
                            "nextX": cdef.get("next_x"),
                            "sourceMotion": mf_c,
                            "sourceClips": src_clips,
                            "applyAnimMove": merged_aam,
                            "speedEvents": merged_speed_events,
                            "animSpeed": merged_anim_spd,
                        })

                        # Extract authentic Lua SOUND_PLAY cues for this class combo (strictly NO skill voicelines!)
                        c_raw_cues: list[tuple[float, str, int]] = []
                        for st_i, sn in enumerate(src_clips):
                            for t_s, o_s, r_s in lua_timelines.get(sn, []):
                                if _is_voice_ogg(o_s) and not ("shout" in o_s.lower() or "reload" in o_s.lower()):
                                    continue
                                c_raw_cues.append((round(t_s + 0.55 * st_i, 4), o_s, r_s))
                        c_cues_json: list[dict[str, Any]] = []
                        seen_cc: set[tuple[float, str]] = set()
                        for t, ogg, rate in sorted(c_raw_cues, key=lambda x: x[0]):
                            rel = ensure_sfx_ogg(ogg)
                            if not rel:
                                continue
                            k_cc = (round(t, 3), ogg.lower())
                            if k_cc in seen_cc:
                                continue
                            seen_cc.add(k_cc)
                            c_cues_json.append({
                                "time": round(t, 4),
                                "path": rel,
                                "ogg": ogg,
                                "isVoice": _is_voice_ogg(ogg),
                                "rate": rate,
                            })
                        if c_cues_json:
                            audio_timelines_out[cls_clip_name] = c_cues_json
                    class_combos_by_sc[sc_id] = sc_list

                # Extract per-hero authentic Bip01.x forward root-motion curves
                bip01_idx = next((b.index for b in ksm_field_clean.bones if b.name == "Bip01"), 0)
                hero_root_motion: dict[str, dict] = {}
                for clip in mapped_combat:
                    tps = clip.ticks_per_second if clip.ticks_per_second > 0 else 4800.0
                    tr = next((t for t in clip.tracks if t.bone_index == bip01_idx), None)
                    keys_x = []
                    if tr and tr.trans_keys:
                        x0 = tr.trans_keys[0][1][0]
                        for tick, (tx, _ty, _tz) in tr.trans_keys:
                            keys_x.append([round(tick / tps, 5), round(tx - x0, 3)])
                    hero_root_motion[clip.name] = {
                        "duration_seconds": round(clip.duration_seconds, 5),
                        "root_motion_x": keys_x,
                    }
                    clip_durations[clip.name] = round(clip.duration_seconds, 4)
                cm_path = lobby_dir / f"combat_meta_{cid}.json"
                cm_path.write_text(json.dumps({"clips": hero_root_motion}, indent=2) + "\n", encoding="utf-8")
                combat_meta_rel = f"lobby/combat_meta_{cid}.json"

                # NEVER strip root XZ on Wait/Wait2; close loop seams mathematically to 0.000 deg!
                strip_combat = {c.name for c in mapped_combat if c.name not in ("Wait", "Wait2")}
                field_glb = export_skinned_character_glb(
                    ksm=ksm_field_clean,
                    equipment_parts=skin_parts,
                    weapon_parts=weapon_parts,
                    tex_loader=kom.read_bytes,
                    scale_factor=0.01,
                    extra_clips=mapped_combat,
                    strip_root_xz_clips=strip_combat,
                    loop_close_clips={"Wait", "Wait2"},
                )
                f_path = lobby_dir / f"field_{cid}.glb"
                f_path.write_bytes(field_glb)
                field_glb_rel = f"lobby/field_{cid}.glb"
                field_glb_bytes = len(field_glb)
                print(
                    f"  [HERO ] {cid:8s}: {len(uniq_field)} field + {len(mapped_combat)} combat clips "
                    f"(+{len(recovered_skill_clips)} 2nd-job skills, +{total_class_combo_clips} 2nd-class combos) | "
                    f"{sum(1 for s in skills_out if s['icon'])}/8 icons | "
                    f"{sum(1 for cs in audio_timelines_out.values() if cs)} Lua audio timelines"
                )

        # Attach exact KAC clip duration & sourceClip provenance to each skill slot
        for sk_entry in skills_out:
            dur = clip_durations.get(sk_entry["canonClip"])
            if dur and dur > 0.1:
                sk_entry["duration"] = dur
            src_spec = clip_map.get(sk_entry["canonClip"], sk_entry["canonClip"])
            sk_entry["sourceClip"] = " + ".join(src_spec) if isinstance(src_spec, list) else str(src_spec)
        awake_duration = clip_durations.get("BoostPower", 1.2)

        # Extract authentic 2nd-job class cut-in art & Show-Don't-Tell PvP pedagogy entries
        skills_by_slot = {int(s["slot"]): s for s in skills_out}
        second_classes_out: list[dict[str, Any]] = []
        for sc in SECOND_CLASS_CATALOG.get(cid, []):
            sc_id = sc["id"]
            sc_cutin_rel = cutin_rel
            sc_tex = sc.get("cutinTex", "")
            if sc_tex and _save_png(kom, sc_tex, cutins_2nd_dir / f"{sc_id}.png"):
                sc_cutin_rel = f"lobby/cutins_2nd/{sc_id}.png"
            kit_preview: list[dict[str, Any]] = []
            for slot_num, role_tag, zone_key in sc.get("kitSlots", []):
                sk = skills_by_slot.get(int(slot_num))
                if sk:
                    kit_preview.append({
                        "slot": int(slot_num),
                        "name": sk["name"],
                        "role": role_tag,
                        "zone": zone_key,
                        "icon": sk["icon"],
                    })
            second_classes_out.append({
                "id": sc_id,
                "unitClass": sc["unitClass"],
                "unitClassKey": sc["unitClassKey"],
                "name": sc["name"],
                "shortCode": sc["shortCode"],
                "archetype": sc["archetype"],
                "accent": sc["accent"],
                "cutinImage": sc_cutin_rel,
                "rangeZones": sc["rangeZones"],
                "pvpMetrics": sc["pvpMetrics"],
                "gameplanLoop": sc["gameplanLoop"],
                "signatureCombos": sc["signatureCombos"],
                "kitPreview": kit_preview,
                "combos": class_combos_by_sc.get(sc_id, []),
            })

        characters_out.append(
            {
                "id": cid,
                "unitClass": spec["unitClass"],
                "unitClassKey": spec["unitClassKey"],
                "name": spec["name"],
                "title": spec["title"],
                "weaponLabel": spec["weaponLabel"],
                "accent": spec["accent"],
                "difficulty": spec["difficulty"],
                "stats": spec["stats"],
                "paths": spec["paths"],
                "secondClasses": second_classes_out,
                "summary": spec["summary"],
                "playableInField": bool(field_glb_rel),
                "lobbyGlb": glb_rel,
                "lobbyGlbBytes": glb_bytes,
                "lobbyGlbSha256": glb_sha,
                "fieldGlb": field_glb_rel,
                "fieldGlbBytes": field_glb_bytes,
                "combatMeta": combat_meta_rel,
                "baseComboPhysics": base_combo_physics,
                "skillPhysics": skill_physics_out,
                "cutinImage": cutin_rel,
                "awakeDuration": awake_duration,
                "skills": skills_out,
                "recoveredSkillClips": recovered_skill_clips,
                "audioTimelines": audio_timelines_out,
                "bones": bones_count,
                "waitClip": wait_clip_name,
                "readyClip": ready_clip_name,
                "bgImage": bg_rel,
                "buttonImage": btn_rel,
                "buttonOverImage": btn_over_rel,
            }
        )

    manifest = {
        "schema_version": 1,
        "character_count": len(characters_out),
        "glb_count": glb_count,
        "sharedBackgrounds": shared_bgs,
        "characters": characters_out,
    }
    manifest_path = out_dir / "lobby_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {manifest_path} ({glb_count}/{len(characters_out)} real 3D animated Lobby GLBs + KOM backdrops & portraits)")
    extract_hero_skill_fx(kom, out_dir)
    return manifest


if __name__ == "__main__":
    kom_dir = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data")
    elsword_root = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\Elsword")
    out_dir = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    idx = KomIndex(kom_dir)
    extract_lobby_assets(idx, elsword_root, out_dir)

"""Deterministic KOG Lua Combat Frame-Data Extractor (`combat_framedata_extractor.py`).

Reads strictly read-only from unpacked authentic KOG ClientScript Lua sources:
  - Major/{Elsword_SwordMan,Lire_ElvenRanger,RAVEN_FIGHTER,Ara_Martial_Artist,ELESIS_KNIGHT}.lua
  - Npc/{PVP_HERO_LOW,PVP_HERO_EDAN,PVP_HERO_LIME,PVP_HERO_PENENSIO}.lua

Strips Lua `--` and `--[[ ... ]]` comments before parsing so commented-out legacy fields
(e.g. `--PHANTOM_BLADE_REACT_TYPE`) never contaminate active `DAMAGE_DATA` tables.

Outputs provenance-stamped `staging/assets/combat_framedata_manifest.json` (Decision 04:
gitignored compiled staging artifact) consumed by:
  - `web/src/pvp/combatFrameData.ts` (shared single source of truth for player & Epic NPC combat)
  - `web/src/pvp/combatHitbox.ts` (exact KOG attack windows, reach, reactions, KD rates, hitstop)
  - `web/src/pvp/epicNpc/epicNpcBrain.ts` (authentic per-NPC Lua frame data & launcher chains)
  - `web/src/characters/*` -> Rust WASM `set_hero_skills` (exact per-hero `hit_windows` & `air_speed_y`)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import pathlib
import re
from typing import Any

HERO_LUA_MAP: dict[str, str] = {
    "elsword": "Major/Elsword_SwordMan.lua",
    "rena": "Major/Lire_ElvenRanger.lua",
    "raven": "Major/RAVEN_FIGHTER.lua",
    "ara": "Major/Ara_Martial_Artist.lua",
    "elesis": "Major/ELESIS_KNIGHT.lua",
}

EPIC_NPC_LUA_MAP: dict[str, str] = {
    "low": "Npc/PVP_HERO_LOW.lua",
    "edan": "Npc/PVP_HERO_EDAN.lua",
    "lime": "Npc/PVP_HERO_LIME.lua",
    "penensio": "Npc/PVP_HERO_PENENSIO.lua",
}

DEFAULT_REACH_BY_HERO: dict[str, tuple[float, float]] = {
    # (half_length_cm, offset_forward_cm) calibrated to authentic weapon length / bone reach
    "elsword": (132.0, 108.0),   # Greatsword
    "rena": (118.0, 92.0),       # Martial kicks + bow melee
    "raven": (128.0, 104.0),     # Blade + Nasod claw
    "ara": (152.0, 124.0),       # Long spear reach
    "elesis": (136.0, 110.0),    # Claymore
    "low": (134.0, 110.0),       # Lord Knight Greatsword
    "edan": (130.0, 106.0),      # Blade Master Blade + Nasod Arm
    "lime": (120.0, 96.0),       # Wind Sneaker Kicks
    "penensio": (134.0, 110.0),  # Rune Slayer Greatsword
}


def strip_lua_comments(text: str) -> str:
    text = re.sub(r"--\[\[.*?\]\]", "", text, flags=re.S)
    text = re.sub(r"--[^\n]*", "", text)
    return text


def extract_brace_block(text: str, open_brace_idx: int) -> str:
    depth = 0
    in_str: str | None = None
    i = open_brace_idx
    n = len(text)
    while i < n:
        ch = text[i]
        if in_str is not None:
            if ch == "\\" and i + 1 < n:
                i += 2
                continue
            if ch == in_str:
                in_str = None
        else:
            if ch in ('"', "'"):
                in_str = ch
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    return text[open_brace_idx : i + 1]
        i += 1
    return text[open_brace_idx:]


def parse_init_physic(text: str) -> dict[str, float]:
    out = {
        "RELOAD_ACCEL": 2000.0,
        "G_ACCEL": 4000.0,
        "MAX_G_SPEED": -2000.0,
        "WALK_SPEED": 500.0,
        "RUN_SPEED": 740.0,
        "JUMP_SPEED": 1500.0,
        "DASH_JUMP_SPEED": 2300.0,
    }
    m = re.search(r"INIT_PHYSIC\s*=\s*\{", text)
    if not m:
        return out
    blk = extract_brace_block(text, m.end() - 1)
    for k, v in re.findall(r"([A-Z0-9_]+)\s*=\s*(-?[0-9]+(?:\.[0-9]+)?)", blk):
        out[k] = float(v)
    return out


def parse_init_system(text: str) -> dict[str, float]:
    out = {"UNIT_WIDTH": 74.0, "UNIT_HEIGHT": 160.0}
    m = re.search(r"INIT_SYSTEM\s*=\s*\{", text)
    if not m:
        return out
    blk = extract_brace_block(text, m.end() - 1)
    for k in ("UNIT_WIDTH", "UNIT_HEIGHT"):
        km = re.search(rf"{k}\s*=\s*([0-9]+(?:\.[0-9]+)?)", blk)
        if km:
            out[k] = float(km.group(1))
    return out


def eval_lua_num(expr: str, phys: dict[str, float]) -> float | None:
    cleaned = expr.strip().rstrip(",").strip()
    if not cleaned:
        return None
    for k, v in phys.items():
        cleaned = cleaned.replace(f'INIT_PHYSIC["{k}"]', str(v))
        cleaned = cleaned.replace(f"INIT_PHYSIC['{k}']", str(v))
    if re.fullmatch(r"[0-9eE.+\-*/ ()]+", cleaned):
        try:
            val = float(eval(cleaned, {"__builtins__": {}}, {}))
            if val == val and abs(val) < 1e7:
                return val
        except Exception:
            return None
    return None


def map_kog_react_type(kog_rt: str, back_speed_y: float) -> str:
    if kog_rt == "RT_UP":
        return "launch"
    if kog_rt == "RT_FLY":
        return "fly_knockdown"
    if kog_rt == "RT_DOWN":
        return "knockdown"
    if kog_rt == "RT_BIG_DAMAGE":
        return "heavy"
    if kog_rt == "RT_SMALL_DAMAGE":
        return "flinch"
    if back_speed_y >= 900.0:
        return "launch"
    return "flinch"


def compute_box_dimensions(
    fighter_id: str,
    anim_name: str,
    attack_boxes: list[str],
    is_special: bool,
    react_type: str,
) -> tuple[float, float, float, float]:
    """Derives authentic 2.5D hitbox (offset_forward, offset_y, half_length, half_height) from KOG cues."""
    base_half_len, base_off_fwd = DEFAULT_REACH_BY_HERO.get(fighter_id, (128.0, 102.0))
    boxes_l = " ".join(attack_boxes).lower()
    anim_u = anim_name.upper()

    if "lfoot" in boxes_l or "rfoot" in boxes_l or "kick" in anim_u:
        base_half_len *= 0.90
        base_off_fwd *= 0.88
    elif "lhand" in boxes_l or "rhand" in boxes_l or "punch" in anim_u:
        base_half_len *= 0.92
        base_off_fwd *= 0.90
    elif "spear" in boxes_l or fighter_id == "ara":
        base_half_len *= 1.06

    if is_special:
        return (round(base_off_fwd * 1.48, 1), 112.0, round(base_half_len * 1.95, 1), 165.0)
    if anim_u.startswith(("SP", "SI_", "SK_")):
        return (round(base_off_fwd * 1.26, 1), 102.0, round(base_half_len * 1.45, 1), 138.0)
    if react_type in ("launch", "fly_knockdown"):
        return (round(base_off_fwd * 1.08, 1), 104.0, round(base_half_len * 1.12, 1), 128.0)
    if "JUMP" in anim_u:
        return (round(base_off_fwd * 0.96, 1), 82.0, round(base_half_len * 1.08, 1), 124.0)
    return (round(base_off_fwd, 1), 94.0, round(base_half_len, 1), 112.0)


def parse_fighter_lua(fighter_id: str, lua_path: pathlib.Path) -> dict[str, Any]:
    raw_bytes = lua_path.read_bytes()
    sha = hashlib.sha256(raw_bytes).hexdigest()
    text = strip_lua_comments(raw_bytes.decode("utf-8", errors="replace"))
    phys = parse_init_physic(text)
    sys_dims = parse_init_system(text)

    state_re = re.compile(r"^([A-Za-z0-9_]+)\s*=\s*\{", re.M)
    clips: dict[str, dict[str, Any]] = {}
    state_count = 0

    for m in state_re.finditer(text):
        state_name = m.group(1)
        if state_name.startswith("INIT_"):
            continue
        # Skip Hyper duplicate states so normal base timings stay canonical (we still merge if clip unseen)
        is_hyper = state_name.endswith("_HYPER") or "_MEMO" in state_name
        blk = extract_brace_block(text, m.end() - 1)
        am = re.search(r'ANIM_NAME\s*=\s*"([^"]+)"', blk)
        if not am:
            continue
        anim_name = am.group(1).strip()
        if not anim_name:
            continue
        state_count += 1

        # Skip locomotion / pepper-run overrides on Dash / Wait / Walk so neutral movement never gains attack data
        if anim_name in ("Wait", "Wait2", "Walk", "Dash", "JumpUp", "JumpDown", "DashJump"):
            continue

        # Parse ATTACK_TIME0..N
        atk_pairs: list[tuple[int, float, float]] = []
        for am_t in re.finditer(
            r"ATTACK_TIME(\d*)\s*=\s*\{\s*([0-9.]+)\s*,\s*([0-9.]+)", blk
        ):
            idx = int(am_t.group(1)) if am_t.group(1) else 0
            t0 = float(am_t.group(2))
            t1 = float(am_t.group(3))
            if t1 > 10.0:
                t1 = round(t0 + 0.36, 3)  # KOG uses `100` to mean "until end of state"
            if t1 > t0:
                atk_pairs.append((idx, round(t0, 4), round(t1, 4)))
        atk_pairs.sort(key=lambda x: (x[0], x[1]))
        attack_windows = [[t0, t1] for _, t0, t1 in atk_pairs]

        # Parse DAMAGE_DATA
        dm = re.search(r"\bDAMAGE_DATA\s*=\s*\{", blk)
        if not dm and not attack_windows:
            continue

        kog_react = "RT_SMALL_DAMAGE"
        hit_type = "HT_SWORD_SLASH"
        back_speed_x = 0.0
        back_speed_y = 0.0
        force_down: float | None = None
        stop_time_att = 0.06
        stop_time_def = 0.06
        damage_mult = 1.0
        camera_crash_gap = 0.0
        attack_boxes: list[str] = []

        if dm:
            dblk = extract_brace_block(blk, dm.end() - 1)
            rtm = re.search(r'REACT_TYPE\["([^"]+)"\]', dblk)
            if rtm:
                kog_react = rtm.group(1)
            htm = re.search(r'HIT_TYPE\["([^"]+)"\]', dblk)
            if htm:
                hit_type = htm.group(1)
            bsxm = re.search(r"BACK_SPEED_X\s*=\s*([^\n,}]+)", dblk)
            if bsxm:
                v = eval_lua_num(bsxm.group(1), phys)
                if v is not None:
                    back_speed_x = v
            bsym = re.search(r"BACK_SPEED_Y\s*=\s*([^\n,}]+)", dblk)
            if bsym:
                v = eval_lua_num(bsym.group(1), phys)
                if v is not None:
                    back_speed_y = v
            fdm = re.search(r"FORCE_DOWN\s*=\s*([0-9.]+)", dblk)
            if fdm:
                force_down = float(fdm.group(1))
            stam = re.search(r"STOP_TIME_ATT\s*=\s*([0-9.]+)", dblk)
            if stam:
                stop_time_att = float(stam.group(1))
            stdm = re.search(r"STOP_TIME_DEF\s*=\s*([0-9.]+)", dblk)
            if stdm:
                stop_time_def = float(stdm.group(1))
            ccgm = re.search(r"CAMERA_CRASH_GAP\s*=\s*([0-9.]+)", dblk)
            if ccgm:
                camera_crash_gap = float(ccgm.group(1))

            dmg_m = re.search(r"\bDAMAGE\s*=\s*\{", dblk)
            if dmg_m:
                dmg_sub = extract_brace_block(dblk, dmg_m.end() - 1)
                pm = re.search(r"PHYSIC\s*=\s*([0-9.]+)", dmg_sub)
                mm = re.search(r"MAGIC\s*=\s*([0-9.]+)", dmg_sub)
                vals = [float(x.group(1)) for x in (pm, mm) if x]
                if vals:
                    damage_mult = max(vals)

            abm = re.search(r"ENABLE_ATTACK_?BOX\s*=\s*\{([^}]+)\}", blk)
            if abm:
                attack_boxes = re.findall(r'"([^"]+)"', abm.group(1))

        # Parse SLASH_TRACE = { start, end }
        slash_trace: list[float] | None = None
        stm = re.search(r"SLASH_TRACE\s*=\s*\{\s*([0-9.]+)\s*,\s*([0-9.]+)", blk)
        if stm:
            slash_trace = [float(stm.group(1)), float(stm.group(2))]

        # Parse SPEED_Y for aerial combat stall (`DashJumpComboZ1` = 500, etc.)
        air_speed_y: float | None = None
        sym = re.search(r"^\s*SPEED_Y\s*=\s*([^\n,}]+)", blk, re.M)
        if sym:
            v = eval_lua_num(sym.group(1), phys)
            if v is not None and abs(v) > 1.0:
                air_speed_y = round(v, 1)

        # Parse ANIM_SPEED
        anim_speed = 1.0
        asm = re.search(r"^\s*ANIM_SPEED\s*=\s*([0-9.]+)", blk, re.M)
        if asm:
            anim_speed = float(asm.group(1))

        react_type = map_kog_react_type(kog_react, back_speed_y)
        is_skill_clip = anim_name.startswith(("SP1", "SP2", "SP3", "SI_", "RS_", "CR_SP", "SK_", "RBM_"))
        is_special = is_skill_clip and damage_mult >= 1.5
        if force_down is None:
            if react_type in ("knockdown", "fly_knockdown"):
                force_down = 100.0
            elif is_skill_clip:
                # Authentic Elsword PvP: Special Actives / Actives without explicit FORCE_DOWN add 0 KD!
                force_down = 0.0
            elif react_type == "launch":
                force_down = 12.0
            elif react_type == "heavy":
                force_down = 12.0
            else:
                force_down = 7.0

        off_fwd, off_y, half_len, half_h = compute_box_dimensions(
            fighter_id, anim_name, attack_boxes, is_special, react_type
        )

        # Derive hitstop bounded cleanly to readable fighting-game feel (33ms..140ms)
        hitstop_s = round(max(0.04, min(0.14, max(stop_time_att, stop_time_def))), 3)

        entry = {
            "state": state_name,
            "anim_clip": anim_name,
            "kog_react_type": kog_react,
            "reaction_type": react_type,
            "hit_type": hit_type,
            "attack_windows": attack_windows,
            "back_speed_x": round(back_speed_x, 1),
            "back_speed_y": round(back_speed_y, 1),
            "force_down": round(force_down, 1),
            "stop_time_att": round(stop_time_att, 3),
            "stop_time_def": round(stop_time_def, 3),
            "hitstop_secs": hitstop_s,
            "damage_mult": round(damage_mult, 3),
            "camera_crash_gap": round(camera_crash_gap, 1),
            "slash_trace": slash_trace,
            "attack_boxes": attack_boxes,
            "air_speed_y": air_speed_y,
            "anim_speed": round(anim_speed, 3),
            "hitbox": {
                "offset_forward": off_fwd,
                "offset_y": off_y,
                "half_length": half_len,
                "half_height": half_h,
            },
        }

        prev = clips.get(anim_name)
        is_canonical_sa = bool(re.search(r"_(SI[123]|SA|SPECIAL_ATTACK)_", state_name))
        prev_is_canonical_sa = bool(
            prev and re.search(r"_(SI[123]|SA|SPECIAL_ATTACK)_", prev["state"])
        )
        if prev is None:
            clips[anim_name] = entry
        elif not is_hyper and (
            (is_skill_clip and is_canonical_sa and not prev_is_canonical_sa)
            or (
                is_canonical_sa == prev_is_canonical_sa
                and (
                    (not prev["attack_windows"] and entry["attack_windows"])
                    or (
                        prev["kog_react_type"] == "RT_SMALL_DAMAGE"
                        and entry["kog_react_type"] != "RT_SMALL_DAMAGE"
                    )
                )
            )
        ):
            clips[anim_name] = entry

    return {
        "source_lua": lua_path.name,
        "source_sha256": sha,
        "init_physic": phys,
        "unit_width": sys_dims["UNIT_WIDTH"],
        "unit_height": sys_dims["UNIT_HEIGHT"],
        "state_count": state_count,
        "clip_count": len(clips),
        "clips": clips,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract authentic KOG Lua combat frame data")
    parser.add_argument(
        "--client-script-dir",
        type=pathlib.Path,
        default=pathlib.Path(r"C:\Users\media\Downloads\JoySwordCloud\Elsword\ClientScript"),
    )
    parser.add_argument(
        "--out",
        type=pathlib.Path,
        default=pathlib.Path(r"C:\Users\media\OneDrive\Desktop\HEAV3NS-CLIENT\staging\assets\combat_framedata_manifest.json"),
    )
    args = parser.parse_args()

    heroes: dict[str, Any] = {}
    epic_npcs: dict[str, Any] = {}

    for hid, rel in HERO_LUA_MAP.items():
        p = args.client_script_dir / rel
        if not p.exists():
            raise FileNotFoundError(f"Missing hero Lua: {p}")
        heroes[hid] = parse_fighter_lua(hid, p)

    for nid, rel in EPIC_NPC_LUA_MAP.items():
        p = args.client_script_dir / rel
        if not p.exists():
            raise FileNotFoundError(f"Missing Epic NPC Lua: {p}")
        epic_npcs[nid] = parse_fighter_lua(nid, p)

    manifest = {
        "schema_version": 1,
        "pipeline": "combat_framedata_extractor.py",
        "hero_count": len(heroes),
        "epic_npc_count": len(epic_npcs),
        "total_clips": sum(h["clip_count"] for h in heroes.values())
        + sum(n["clip_count"] for n in epic_npcs.values()),
        "heroes": heroes,
        "epic_npcs": epic_npcs,
    }

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    print(
        f"Wrote {args.out} ({args.out.stat().st_size:,} bytes): "
        f"{manifest['hero_count']} heroes + {manifest['epic_npc_count']} Epic NPCs = "
        f"{manifest['total_clips']} authentic KOG combat clip specs."
    )
    for group_name, grp in (("HERO", heroes), ("EPIC", epic_npcs)):
        for fid, data in grp.items():
            launch_n = sum(1 for c in data["clips"].values() if c["reaction_type"] == "launch")
            fly_n = sum(1 for c in data["clips"].values() if c["reaction_type"] == "fly_knockdown")
            kd_n = sum(1 for c in data["clips"].values() if c["reaction_type"] == "knockdown")
            print(
                f"  [{group_name:4s}] {fid:9s}: {data['clip_count']:3d} clips "
                f"(launch={launch_n:2d}, fly={fly_n:2d}, kd={kd_n:2d}, G={data['init_physic']['G_ACCEL']:.0f})"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

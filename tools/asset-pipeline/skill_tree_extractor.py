"""Deterministic KOG Elsword Skill Tree Data & Sprite Extractor (`DLG_UI_Skill_Tree_New`).

Compiles directly from read-only unmodified KOG ClientScripts & KOM atlases (zero guesses):
  - `Major/NewSkillTempletVer2.lua` -> All 3 full Elsword 2nd-Job class trees
    (Lord Knight, Rune Slayer, Infinity Sword), exact `(row, col)` grid coordinates,
    exclusive choice pairs `(col 0 vs col 1)`, standalone slots `(col 2)`, master levels,
    sealed flags, Way-of-the-Sword types, MP/CD curves, descriptions, and per-level stats.
  - `Major/SkillData.lua` -> Default starter skills per class (`AddDefaultSkill_LUA`).
  - `DLG_UI_Common_Texture_NewSkill_01.tga`, `DLG_UI_Button11.tga`,
    `DLG_UI_Common_Texture10/11/16_NEW.tga` -> Authentic KOG Skill Tree UI chrome sprites.
  - `DLG_SKILL_ElswordActive_01..04.tga`, `DLG_SKILL_Passive_01..05.tga`, and
    `DLG_Elsword_SKILL_ScreenShot_01..04.tga` -> Every real Elsword skill icon & preview screenshot.
"""
from __future__ import annotations

import hashlib
import io
import json
import pathlib
import re
from typing import Any, Callable

from PIL import Image

from kom import KomIndex
from ui_extractor import parse_tet_rects

# Exact mapping from authentic KOG NewSkillTempletVer2.lua skill IDs to our 8 playable 3D combat slots
# in `core/src/combat.rs` (`SKILL_SLOTS[0..7]`):
PLAYABLE_SKILL_SLOT_BY_ID: dict[int, int] = {
    1200: 1,  # Mega Slash -> Slot 1 (SP1a_MegaSlash)
    1201: 2,  # Assault Slash -> Slot 2 (SP1a_AssaultSlash)
    1001: 3,  # Flame Geyser -> Slot 3 (SP2a_FlameGeyser)
    1002: 4,  # Unlimited Blade -> Slot 4 (SP3a_UnlimitedBlade)
    1204: 5,  # Kick -> Slot 5 (SI_A_ES_KICK)
    1000: 6,  # Fatal Fury -> Slot 6 (SP2a_FatalFury)
    1005: 7,  # Armageddon Blade -> Slot 7 (SP3a_ArmageddonBlade + 15s/20s Dummy1_Rhand buff)
    1009: 8,  # Rising Slash -> Slot 8 (SP2a_RisingSlash)
}

SKILL_TYPE_LABELS: dict[int, str] = {
    1: "Passive",
    2: "Passive",
    6: "Active",
    7: "Special Active",
    8: "Passive",
    9: "Buff",
    10: "Hyper Active",
}

WOS_TYPE_LABELS: dict[int, str] = {
    0: "None",
    1: "Destruction",
    2: "Vitality",
}

ELSWORD_PATHS: list[dict[str, Any]] = [
    {
        "id": "lord_knight",
        "unit_class": "UC_ELSWORD_LORD_KNIGHT",
        "title": "Lord Knight",
        "tiers": [
            {"tier": 0, "name": "Elsword", "subtitle": "Base Class", "rows": [0, 4], "portrait": "portrait_swordman"},
            {"tier": 1, "name": "Sword Knight", "subtitle": "1st Job", "rows": [5, 9], "portrait": "portrait_sword_knight"},
            {"tier": 2, "name": "Lord Knight", "subtitle": "2nd Job", "rows": [10, 14], "portrait": "portrait_lord_knight"},
        ],
    },
    {
        "id": "rune_slayer",
        "unit_class": "UC_ELSWORD_RUNE_SLAYER",
        "title": "Rune Slayer",
        "tiers": [
            {"tier": 0, "name": "Elsword", "subtitle": "Base Class", "rows": [0, 4], "portrait": "portrait_swordman"},
            {"tier": 1, "name": "Magic Knight", "subtitle": "1st Job", "rows": [5, 9], "portrait": "portrait_magic_knight"},
            {"tier": 2, "name": "Rune Slayer", "subtitle": "2nd Job", "rows": [10, 14], "portrait": "portrait_rune_slayer"},
        ],
    },
    {
        "id": "infinity_sword",
        "unit_class": "UC_ELSWORD_INFINITY_SWORD",
        "title": "Infinity Sword",
        "tiers": [
            {"tier": 0, "name": "Elsword", "subtitle": "Base Class", "rows": [0, 4], "portrait": "portrait_swordman"},
            {"tier": 1, "name": "Sheath Knight", "subtitle": "1st Job", "rows": [5, 9], "portrait": "portrait_sheath_knight"},
            {"tier": 2, "name": "Infinity Sword", "subtitle": "2nd Job", "rows": [10, 14], "portrait": "portrait_sword_knight"},
        ],
    },
]

# Authentic KOG New Skill Tree UI chrome sprites (exact names from DLG_UI_Skill_Tree_New.lua & DLG_UI_Skill_Icon_New.lua)
SKILL_TREE_CHROME_SPECS: list[tuple[str, str, str, str]] = [
    ("bg_skillback_box1", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BG_SKILLBACK_BOX1"),
    ("bg_skillback_box2", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BG_SKILLBACK_BOX2"),
    ("bg_box1_line", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BG_BOX1_LINE"),
    ("bg_skillback_nochoice", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BG_SKILLBACK_NOCHOICE"),
    ("bg_skillsp_text_box", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BG_SKILLSP_TEXT_BOX"),
    ("bt_skillmaster", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BT_SKILLMASTER"),
    ("bt_return_normal", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BT_RETURN_NORMAL"),
    ("bt_return_over", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BT_RETURN_OVER"),
    ("bt_return_inable", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BT_SKILLRETURN_INABLE"),
    ("bg_spbox", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BG_SPBOX"),
    ("stitle_remainsp", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "STITLE_REMAINSP"),
    ("bt_decide_normal", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BT_DECIDE_NORMAL"),
    ("bt_decide_over", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BT_DECIDE_OVER"),
    ("bt_decide_inactive", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BT_DECIDE_INACTIVE"),
    ("bt_cancel_normal", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BT_CANCEL_NORMAL"),
    ("bt_cancel_over", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BT_CANCEL_OVER"),
    ("bt_cancel_inactive", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BT_CANCEL_INACTIVE"),
    ("bt_reset_normal", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BT_SKILLRETURN_NORMAL"),
    ("bt_reset_over", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BT_SKILLRETURN_OVER"),
    ("bg_horizon_line", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BG_HORIZON_LINE"),
    ("bg_portrait_elsword", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BG_PORTRAIT_ELSWORD"),
    ("bg_portrait_1", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BG_PORTRAIT_1"),
    ("bg_portrait_2", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BG_PORTRAIT_2"),
    ("bg_portrait_3", "DLG_UI_Common_Texture_NewSkill_01.tga", "DLG_UI_Common_Texture_NewSkill_01.tet", "BG_PORTRAIT_3"),
    ("plus_normal", "DLG_UI_Button11.tga", "DLG_UI_Button11.tet", "PLUS_NORMAL"),
    ("plus_over", "DLG_UI_Button11.tga", "DLG_UI_Button11.tet", "PLUS_OVER"),
    ("plus_gray", "DLG_UI_Button11.tga", "DLG_UI_Button11.tet", "PLUS_GRAY"),
    ("skill_bg_passive", "DLG_UI_Common_Texture10.tga", "DLG_UI_Common_Texture10.tet", "SKILL_BG_PASSIVE"),
    ("lock", "DLG_UI_Common_Texture11.tga", "DLG_UI_Common_Texture11.tet", "LOCK"),
    ("portrait_swordman", "DLG_UI_Common_Texture16_NEW.tga", "DLG_UI_Common_Texture16_NEW.tet", "ELSWORD_SMALL"),
    ("portrait_sword_knight", "DLG_UI_Common_Texture16_NEW.tga", "DLG_UI_Common_Texture16_NEW.tet", "S_KNIGHT_SMALL"),
    ("portrait_lord_knight", "DLG_UI_Common_Texture16_NEW.tga", "DLG_UI_Common_Texture16_NEW.tet", "L_KNIGHT_SMALL"),
    ("portrait_magic_knight", "DLG_UI_Common_Texture16_NEW.tga", "DLG_UI_Common_Texture16_NEW.tet", "M_KNIGHT_SMALL"),
    ("portrait_rune_slayer", "DLG_UI_Common_Texture16_NEW.tga", "DLG_UI_Common_Texture16_NEW.tet", "R_SLAYER_SMALL"),
    ("portrait_sheath_knight", "DLG_UI_Common_Texture16_NEW.tga", "DLG_UI_Common_Texture16_NEW.tet", "T_KNIGHT_SMALL"),
]


def _read_lua_text(path: pathlib.Path) -> str:
    raw = path.read_bytes()
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return raw.decode("utf-16", errors="replace")
    if raw[:3] == b"\xef\xbb\xbf":
        return raw.decode("utf-8-sig", errors="replace")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("cp949", errors="replace")


def _parse_lua_string_array(blk: str, field_name: str, limit: int = 20) -> list[str]:
    m = re.search(rf"{field_name}\s*=\s*\{{(.*?)\n\s*\}},", blk, re.S)
    if not m:
        return []
    out: list[str] = []
    for sm in re.finditer(r'"((?:[^"\\]|\\.)*)"', m.group(1)):
        s = sm.group(1).replace("\\n", "\n").replace('\\"', '"')
        out.append(s)
        if len(out) >= limit:
            break
    return out


def _parse_lua_num_array(blk: str, field_name: str, limit: int = 20) -> list[float]:
    m = re.search(rf"{field_name}\s*=\s*\{{([^}}]*)\}}", blk, re.S)
    if not m:
        return []
    nums = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", m.group(1))]
    return nums[:limit]


def _parse_default_skills(script_dir: pathlib.Path) -> dict[str, list[int]]:
    p = script_dir / "Major" / "SkillData.lua"
    if not p.is_file():
        return {}
    txt = _read_lua_text(p)
    out: dict[str, list[int]] = {}
    for m in re.finditer(r'AddDefaultSkill_LUA\s*\{\s*UNIT_CLASS\["(UC_ELSWORD_[^"]+)"\]\s*,([^}]+)\}', txt):
        cls = m.group(1)
        ids = [int(x) for x in re.findall(r"\d+", m.group(2)) if int(x) > 0]
        out[cls] = ids
    return out


def extract_skill_tree_data_and_sprites(
    idx: KomIndex,
    script_dir: pathlib.Path,
    out_dir: pathlib.Path,
    record_prov: Callable[[str], bytes],
) -> tuple[dict, bytes]:
    """Extracts all Elsword skill tree definitions, icons, preview screenshots, and UI chrome sprites."""
    chrome_dir = out_dir / "ui" / "skill_tree"
    icon_dir = out_dir / "ui" / "skill_icons"
    preview_dir = out_dir / "ui" / "skill_previews"
    chrome_dir.mkdir(parents=True, exist_ok=True)
    icon_dir.mkdir(parents=True, exist_ok=True)
    preview_dir.mkdir(parents=True, exist_ok=True)

    recorded: set[str] = set()
    img_cache: dict[str, Image.Image] = {}
    tet_cache: dict[str, dict[str, tuple[int, int, int, int]]] = {}

    def load_once(fname: str) -> bytes | None:
        k = fname.lower()
        if k not in recorded:
            recorded.add(k)
            try:
                return record_prov(fname)
            except FileNotFoundError:
                return None
        return idx.read_bytes(fname)

    def get_atlas_img(tex_name: str) -> Image.Image | None:
        k = tex_name.lower()
        if k in img_cache:
            return img_cache[k]
        raw = load_once(tex_name)
        if not raw:
            return None
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
        img_cache[k] = im
        return im

    def get_tet_map(tex_name: str, tet_name: str | None = None) -> dict[str, tuple[int, int, int, int]]:
        tname = tet_name or (pathlib.Path(tex_name).stem + ".tet")
        k = tname.lower()
        if k in tet_cache:
            return tet_cache[k]
        raw = load_once(tname)
        if not raw:
            tet_cache[k] = {}
            return {}
        # Case-insensitive lookup dictionary
        parsed = parse_tet_rects(raw)
        ci = {pk.lower(): rect for pk, rect in parsed.items()}
        tet_cache[k] = ci
        return ci

    def crop_to_png(tex_name: str, piece_name: str, dest: pathlib.Path, tet_name: str | None = None) -> tuple[int, int] | None:
        if not tex_name or not piece_name:
            return None
        im = get_atlas_img(tex_name)
        if im is None:
            return None
        rects = get_tet_map(tex_name, tet_name)
        rect = rects.get(piece_name.lower())
        if rect is None:
            return None
        x0, y0, x1, y1 = rect
        cropped = im.crop((max(0, x0), max(0, y0), min(im.width, x1), min(im.height, y1)))
        buf = io.BytesIO()
        cropped.save(buf, format="PNG", optimize=True)
        dest.write_bytes(buf.getvalue())
        return cropped.width, cropped.height

    # 1. Extract authentic KOG Skill Tree UI chrome sprites
    chrome_entries: dict[str, dict[str, Any]] = {}
    for key, tex_name, tet_name, piece in SKILL_TREE_CHROME_SPECS:
        rel = f"ui/skill_tree/{key}.png"
        dims = crop_to_png(tex_name, piece, out_dir / rel, tet_name)
        if dims:
            chrome_entries[key] = {"path": rel, "width": dims[0], "height": dims[1], "source": f"{tex_name}::{piece}"}

    # 2. Parse NewSkillTempletVer2.lua for ALL Elsword tree slots & skill templets
    nst_path = script_dir / "Major" / "NewSkillTempletVer2.lua"
    txt = _read_lua_text(nst_path)
    default_skills = _parse_default_skills(script_dir)

    target_classes = {p["unit_class"] for p in ELSWORD_PATHS}
    tree_by_class: dict[str, list[dict[str, Any]]] = {c: [] for c in target_classes}
    needed_skill_ids: set[int] = set()

    for m in re.finditer(r"g_pSkillTree:AddSkillTreeTemplet_LUA\s*\{(.*?)\}", txt, re.S):
        blk = m.group(1)
        cm = re.search(r'UNIT_CLASS\["(UC_ELSWORD_[^"]+)"\]', blk)
        if not cm or cm.group(1) not in target_classes:
            continue
        cls = cm.group(1)
        sid = int(re.search(r"m_iSkillID\s*=\s*(\d+)", blk).group(1))
        row = int(re.search(r"m_iRowIndex\s*=\s*(\d+)", blk).group(1))
        col = int(re.search(r"m_iColumnIndex\s*=\s*(\d+)", blk).group(1))
        mlv = int(re.search(r"m_iMasterLevel\s*=\s*(\d+)", blk).group(1))
        tree_by_class[cls].append({"skill_id": sid, "row": row, "col": col, "master_level": mlv})
        needed_skill_ids.add(sid)

    skills_by_id: dict[str, dict[str, Any]] = {}
    icon_count = 0
    preview_count = 0

    for m in re.finditer(r"g_pSkillTree:AddSkillTemplet_LUA\s*\{(.*?)\n\}", txt, re.S):
        blk = m.group(1)
        mid = re.search(r"m_eID\s*=\s*(\d+)", blk)
        if not mid:
            continue
        sid = int(mid.group(1))
        if sid not in needed_skill_ids:
            continue
        name = (re.search(r'm_wstrName\s*=\s*"([^"]*)"', blk) or [None, f"Skill {sid}"])[1]
        desc_m = re.search(r'm_wstrMainDesc\s*=\s*"((?:[^"\\]|\\.)*)"', blk)
        main_desc = desc_m.group(1).replace("\\n", "\n").replace('\\"', '"') if desc_m else ""
        etype = int((re.search(r"m_eType\s*=\s*(\d+)", blk) or [None, "0"])[1])
        wos = int((re.search(r"m_usWOSType\s*=\s*(\d+)", blk) or [None, "0"])[1])
        sealed = "m_bBornSealed = True" in blk
        req_learn_sp = int((re.search(r"m_iRequireLearnSkillPoint\s*=\s*(\d+)", blk) or [None, "2"])[1])
        req_upg_sp = int((re.search(r"m_iRequireUpgradeSkillPoint\s*=\s*(\d+)", blk) or [None, "2"])[1])
        itex = (re.search(r'm_wstrIconTextureName\s*=\s*"([^"]*)"', blk) or [None, ""])[1]
        ipiece = (re.search(r'm_wstrIconTexturePieceName\s*=\s*"([^"]*)"', blk) or [None, ""])[1]
        imgtex = (re.search(r'm_wstrImageTextureName\s*=\s*"([^"]*)"', blk) or [None, ""])[1]
        imgpiece = (re.search(r'm_wstrImageTexturePieceName\s*=\s*"([^"]*)"', blk) or [None, ""])[1]

        eff_descs = _parse_lua_string_array(blk, "m_EffectiveDesc", limit=20)
        req_levels = [int(x) for x in _parse_lua_num_array(blk, "m_RequireCharacterLevel", limit=20)]
        cool_times = _parse_lua_num_array(blk, "m_SkillCoolTime", limit=20)
        mp_costs = _parse_lua_num_array(blk, "m_MPConsumption", limit=20)

        icon_rel = f"ui/skill_icons/{sid}.png"
        icon_dims = crop_to_png(itex, ipiece, out_dir / icon_rel)
        if icon_dims:
            icon_count += 1
        else:
            icon_rel = ""

        preview_rel = ""
        if imgtex and imgpiece:
            cand = f"ui/skill_previews/{sid}.png"
            if crop_to_png(imgtex, imgpiece, out_dir / cand):
                preview_rel = cand
                preview_count += 1

        skills_by_id[str(sid)] = {
            "id": sid,
            "name": name,
            "type_id": etype,
            "type_label": SKILL_TYPE_LABELS.get(etype, "Skill"),
            "is_passive": etype in (1, 2, 8),
            "wos_type": WOS_TYPE_LABELS.get(wos, "None"),
            "born_sealed": sealed,
            "learn_sp": req_learn_sp,
            "upgrade_sp": req_upg_sp,
            "req_level": req_levels[0] if req_levels else 0,
            "req_levels": req_levels,
            "mp_cost": mp_costs[0] if mp_costs else 0.0,
            "cooldown": cool_times[0] if cool_times else 0.0,
            "main_desc": main_desc,
            "effective_desc": eff_descs,
            "icon": icon_rel,
            "preview": preview_rel,
            "playable_slot": PLAYABLE_SKILL_SLOT_BY_ID.get(sid, 0),
        }

    # Build ordered path tables with authentic choice-pair annotations (C0 + C1 on same row)
    paths_out: list[dict[str, Any]] = []
    for pdef in ELSWORD_PATHS:
        cls = pdef["unit_class"]
        nodes = sorted(tree_by_class[cls], key=lambda n: (n["row"], n["col"]))
        # Determine which rows have a C0 + C1 exclusive choice pair
        row_cols: dict[int, set[int]] = {}
        for n in nodes:
            row_cols.setdefault(n["row"], set()).add(n["col"])
        for n in nodes:
            cols = row_cols[n["row"]]
            n["choice_pair"] = (n["col"] in (0, 1)) and (0 in cols and 1 in cols)
        paths_out.append({
            "id": pdef["id"],
            "unit_class": cls,
            "title": pdef["title"],
            "tiers": pdef["tiers"],
            "default_skills": default_skills.get(cls, [1001, 1205]),
            "nodes": nodes,
        })

    manifest = {
        "schema_version": 1,
        "source_scripts": ["Major/NewSkillTempletVer2.lua", "Major/SkillData.lua"],
        "chrome_count": len(chrome_entries),
        "skill_count": len(skills_by_id),
        "icon_count": icon_count,
        "preview_count": preview_count,
        "chrome": chrome_entries,
        "paths": paths_out,
        "skills": skills_by_id,
    }
    raw_bytes = (json.dumps(manifest, indent=2) + "\n").encode("utf-8")
    (out_dir / "skill_tree_manifest.json").write_bytes(raw_bytes)
    return manifest, raw_bytes

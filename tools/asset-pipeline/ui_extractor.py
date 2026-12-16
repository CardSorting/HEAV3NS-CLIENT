"""Deterministic extractor for original Elsword UI textures, .tet sprite rects,
skill icons, character portraits, minimaps, and Special Active anime cut-ins.

Reads strictly read-only from KOM archives and writes web-ready PNGs + SHA-256
`ui_manifest.json` into gitignored `staging/assets/ui/` (Decision 04).
"""
from __future__ import annotations

import hashlib
import io
import json
import pathlib
import re
from typing import Callable

from PIL import Image

from kom import KomIndex

_ADD_RECT_RE = re.compile(
    r'AddRect\s*\(\s*"([^"]+)"\s*,'
    r'\s*D3DXVECTOR2\s*\(([^)]+)\)\s*,'
    r'\s*D3DXVECTOR2\s*\(([^)]+)\)\s*,'
    r'\s*D3DXVECTOR2\s*\(([^)]+)\)\s*,'
    r'\s*D3DXVECTOR2\s*\(([^)]+)\)',
    re.S,
)


def _eval_num(expr: str) -> float:
    cleaned = expr.strip()
    if not re.fullmatch(r"[0-9eE.+\-*/()\s]+", cleaned):
        raise ValueError(f"Unsafe .tet numeric expression: {cleaned!r}")
    return float(eval(cleaned, {"__builtins__": {}}, {}))


def parse_tet_rects(raw: bytes) -> dict[str, tuple[int, int, int, int]]:
    """Parses plaintext KOG `.tet` `m_pTEX:AddRect(...)` sprite-sheet rectangles."""
    txt = raw.decode("utf-8-sig", errors="replace")
    out: dict[str, tuple[int, int, int, int]] = {}
    for m in _ADD_RECT_RE.finditer(txt):
        name = m.group(1)
        p1 = [_eval_num(v) for v in m.group(2).split(",")]
        p4 = [_eval_num(v) for v in m.group(5).split(",")]
        x0, y0 = int(round(p1[0])), int(round(p1[1]))
        x1, y1 = int(round(p4[0])), int(round(p4[1]))
        if x1 > x0 and y1 > y0:
            out[name] = (x0, y0, x1, y1)
    return out


# (output_key, texture_filename, tet_filename_or_None, piece_name_or_None)
UI_SPRITE_SPECS: list[tuple[str, str, str | None, str | None]] = [
    # Top-left Status Frame, HP/MP/Rage bars & Awakening Beads
    ("gage_bg", "DLG_UI_Common_Texture63_NEW.tga", "DLG_UI_Common_Texture63_NEW.TET", "GAGE_BG"),
    ("hp_bar", "DLG_UI_Common_Texture63_NEW.tga", "DLG_UI_Common_Texture63_NEW.TET", "HP"),
    ("mp_bar", "DLG_UI_Common_Texture63_NEW.tga", "DLG_UI_Common_Texture63_NEW.TET", "MP"),
    ("mp_active", "DLG_UI_Common_Texture63_NEW.tga", "DLG_UI_Common_Texture63_NEW.TET", "MP_ACTIVE"),
    ("mp_100_tick", "DLG_UI_Common_Texture63_NEW.tga", "DLG_UI_Common_Texture63_NEW.TET", "MP_100_BAR"),
    ("rage_bg", "DLG_UI_Common_Texture63_NEW.tga", "DLG_UI_Common_Texture63_NEW.TET", "RAGE_BG"),
    ("rage_bead", "DLG_UI_Common_Texture63_NEW.tga", "DLG_UI_Common_Texture63_NEW.TET", "RAGE_BEAD"),
    ("rage_fill", "DLG_UI_Common_Texture63_NEW.tga", "DLG_UI_Common_Texture63_NEW.TET", "RAGE"),
    ("ell_1", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "BG_ELL_1"),
    ("ell_2", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "BG_ELL_2"),
    ("ell_3", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "BG_ELL_3"),
    ("ell_gray", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "BG_ELL_GRAY"),
    # Elsword Portrait + Way of the Sword + Z/X Command Icons
    ("portrait_elsword", "DLG_UI_Common_Texture16_NEW.tga", "DLG_UI_Common_Texture16_NEW.tet", "ELSWORD_COLOR"),
    ("wos_bg", "DLG_UI_Common_Texture16_NEW.tga", "DLG_UI_Common_Texture16_NEW.tet", "EL_BG"),
    ("wos_blue", "DLG_UI_Common_Texture16_NEW.tga", "DLG_UI_Common_Texture16_NEW.tet", "EL_BLUE_FULL"),
    ("wos_red", "DLG_UI_Common_Texture16_NEW.tga", "DLG_UI_Common_Texture16_NEW.tet", "EL_RED_FULL"),
    ("icon_z", "DLG_UI_Common_Texture16_NEW.tga", "DLG_UI_Common_Texture16_NEW.tet", "Z_R"),
    ("icon_x", "DLG_UI_Common_Texture16_NEW.tga", "DLG_UI_Common_Texture16_NEW.tet", "X_R"),
    # Authentic 54x54 Elsword Swordman Skill Icons (Slot A + Slot B)
    ("icon_kick", "DLG_SKILL_ElswordActive_01.tga", "DLG_SKILL_ElswordActive_01.tet", "SI_A_ES_KICK"),
    ("icon_mega_slash", "DLG_SKILL_ElswordActive_01.tga", "DLG_SKILL_ElswordActive_01.tet", "SI_A_ES_MEGASLASH"),
    ("icon_assault_slash", "DLG_SKILL_ElswordActive_01.tga", "DLG_SKILL_ElswordActive_01.tet", "SI_A_ES_ASSAULT_SLASH"),
    ("icon_flame_geyser", "DLG_SKILL_ElswordActive_01.tga", "DLG_SKILL_ElswordActive_01.tet", "SI_SA_ES_FLAME_GEYSER"),
    ("icon_unlimited_blade", "DLG_SKILL_ElswordActive_01.tga", "DLG_SKILL_ElswordActive_01.tet", "SI_SA_ES_UNLIMITED_BLADE"),
    ("icon_fatal_fury", "DLG_SKILL_ElswordActive_01.tga", "DLG_SKILL_ElswordActive_01.tet", "SI_SA_ES_FATAL_FURY"),
    ("icon_armageddon_blade", "DLG_SKILL_ElswordActive_01.tga", "DLG_SKILL_ElswordActive_01.tet", "SI_SA_ESK_ARMAGEDON_BLADE"),
    ("icon_rising_slash", "DLG_SKILL_ElswordActive_01.tga", "DLG_SKILL_ElswordActive_01.tet", "SI_SA_EMK_RISING_SLASH"),
    ("icon_counter", "DLG_SKILL_ElswordActive_01.tga", "DLG_SKILL_ElswordActive_01.tet", "SI_A_ES_COUNTER"),
    # QuickSlot Consumables, Materials & Starter Equipment Icons (Item Bag / Character Paperdoll)
    ("icon_potion_hp", "HQ_Shop_Item_PotionHp_3.dds", None, None),
    ("icon_potion_mp", "HQ_Shop_Item_PotionMp_3.dds", None, None),
    ("icon_potion_complete", "HQ_Shop_Item_130165.dds", None, None),
    ("icon_potion_mana_adv", "HQ_Shop_Item_78902.dds", None, None),
    ("icon_el_shard", "HQ_Shop_Item_130047.dds", None, None),
    ("icon_resurrection_stone", "HQ_Shop_Item_127030.dds", None, None),
    ("icon_magic_stone", "HQ_Shop_Item_109945.dds", None, None),
    ("icon_eq_weapon", "HQ_Shop_Elsword_US_Weapon01.dds", None, None),
    ("icon_eq_top", "HQ_Shop_Elsword_US_Upbody01.dds", None, None),
    ("icon_eq_bottom", "HQ_Shop_Elsword_US_Lowbody01.dds", None, None),
    ("icon_eq_gloves", "HQ_Shop_Elsword_US_Hand01.dds", None, None),
    ("icon_eq_shoes", "HQ_Shop_Elsword_US_Foot01.dds", None, None),
    ("icon_eq_hair", "HQ_Shop_Elsword_US_Hair01.dds", None, None),
    ("icon_eq_ring", "HQ_Shop_COMMON_Elite_AC_Ring_30011.dds", None, None),
    ("standing_elsword", "HQ_Standing_Elsword_01.dds", None, None),
    # Skill / QuickSlot / Swap / Chat / Minimap / EXP / Menu Frames
    ("skill_slot", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "SKILL_SLOT"),
    ("quick_slot", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "QUICK_SLOT"),
    ("skillslot_change", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "BG_SKILLSLOT_CHANGE"),
    ("menu_myinfo", "DLG_Menu_Button.tga", "DLG_Menu_Button.tet", "MyInfo_Normal"),
    ("menu_quest", "DLG_Menu_Button.tga", "DLG_Menu_Button.tet", "Quest_Normal"),
    ("menu_community", "DLG_Menu_Button.tga", "DLG_Menu_Button.tet", "Messenger_Normal"),
    ("menu_option", "DLG_Menu_Button.tga", "DLG_Menu_Button.tet", "Option_Normal"),
    ("menu_shop", "DLG_Menu_Button.tga", "DLG_Menu_Button.tet", "Shop_Normal"),
    ("chat_bg", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "CHAT_BG"),
    ("chat_input", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "CHAT_INFUT"),
    ("minimap_bg", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "MINIMAP_BG"),
    ("channel_bg", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "CHANNEL_BG"),
    ("exp_label", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "EXP"),
    ("exp_bg_left", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "EXP_BG_LEFT"),
    ("exp_bg_center", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "EXP_BG_CENTER"),
    ("exp_bg_right", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "EXP_BG_RIGHT"),
    ("exp_fill", "DLG_InGameExpGage.tga", "DLG_InGameExpGage.tet", "MID_GAGE_BLUE"),
    ("menu_new", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "MENU_NEW"),
    ("evolution_icon", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "EVOLUTION_EFFECT"),
    # Combo Ranks & Gauge + Authentic Red Combo Digits 0..9
    ("combo_s", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "COMBO_S"),
    ("combo_a", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "COMBO_A"),
    ("combo_b", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "COMBO_B"),
    ("combo_c", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "COMBO_C"),
    ("combo_gage_bg", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "COMBO_GAGE_BG"),
    ("combo_gage", "DLG_UI_Common_Texture64_NEW.tga", "DLG_UI_Common_Texture64_NEW.tet", "COMBO_GAGE"),
    ("num_red_0", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "RED_NUM_0"),
    ("num_red_1", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "RED_NUM_1"),
    ("num_red_2", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "RED_NUM_2"),
    ("num_red_3", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "RED_NUM_3"),
    ("num_red_4", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "RED_NUM_4"),
    ("num_red_5", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "RED_NUM_5"),
    ("num_red_6", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "RED_NUM_6"),
    ("num_red_7", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "RED_NUM_7"),
    ("num_red_8", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "RED_NUM_8"),
    ("num_red_9", "DLG_UI_Common_Texture65_NEW.tga", "DLG_UI_Common_Texture65_NEW.tet", "RED_NUM_9"),
    # Ruben Village Minimap & Elsword Special Active Anime Cut-Ins
    ("minimap_ruben", "Minimap_Ruben_Village.tga", None, None),
    ("cutin_elsword_1", "HQ_CutIn_Elsword_1.dds", None, None),
    ("cutin_elsword_2", "HQ_CutIn_Elsword_2.dds", None, None),
    ("cutin_elsword_3", "HQ_CutIn_Elsword_3.dds", None, None),
]


def extract_ui_sprites(
    idx: KomIndex,
    out_dir: pathlib.Path,
    record_prov: Callable[[str], bytes],
) -> tuple[dict, bytes]:
    """Extracts all authentic Elsword UI sprites to `out_dir/ui/*.png` and returns `(ui_manifest, json_bytes)`."""
    ui_dir = out_dir / "ui"
    ui_dir.mkdir(parents=True, exist_ok=True)

    img_cache: dict[str, Image.Image] = {}
    tet_cache: dict[str, dict[str, tuple[int, int, int, int]]] = {}
    recorded_sources: set[str] = set()

    def load_img(fname: str) -> Image.Image:
        k = fname.lower()
        if k not in img_cache:
            raw = record_prov(fname) if k not in recorded_sources else idx.read_bytes(fname)
            recorded_sources.add(k)
            assert raw is not None, f"Missing UI texture {fname}"
            im = Image.open(io.BytesIO(raw))
            if im.mode != "RGBA":
                im = im.convert("RGBA")
            img_cache[k] = im
        return img_cache[k]

    def load_tet(fname: str) -> dict[str, tuple[int, int, int, int]]:
        k = fname.lower()
        if k not in tet_cache:
            raw = record_prov(fname) if k not in recorded_sources else idx.read_bytes(fname)
            recorded_sources.add(k)
            assert raw is not None, f"Missing UI .tet {fname}"
            tet_cache[k] = parse_tet_rects(raw)
        return tet_cache[k]

    sprites: dict[str, dict] = {}
    for key, tex_name, tet_name, piece_name in UI_SPRITE_SPECS:
        src_img = load_img(tex_name)
        if tet_name and piece_name:
            rects = load_tet(tet_name)
            if piece_name not in rects:
                raise KeyError(f"Piece {piece_name!r} not found in {tet_name}")
            x0, y0, x1, y1 = rects[piece_name]
            cropped = src_img.crop((x0, y0, min(x1, src_img.width), min(y1, src_img.height)))
        else:
            cropped = src_img

        buf = io.BytesIO()
        cropped.save(buf, format="PNG", optimize=True)
        png_bytes = buf.getvalue()
        rel_path = f"ui/{key}.png"
        (out_dir / rel_path).write_bytes(png_bytes)
        sprites[key] = {
            "path": rel_path,
            "width": cropped.width,
            "height": cropped.height,
            "bytes": len(png_bytes),
            "sha256": hashlib.sha256(png_bytes).hexdigest(),
            "source_texture": tex_name,
            "source_piece": piece_name,
        }

    ui_manifest = {"schema_version": 1, "sprite_count": len(sprites), "sprites": sprites}
    ui_bytes = (json.dumps(ui_manifest, indent=2) + "\n").encode("utf-8")
    (out_dir / "ui_manifest.json").write_bytes(ui_bytes)
    return ui_manifest, ui_bytes

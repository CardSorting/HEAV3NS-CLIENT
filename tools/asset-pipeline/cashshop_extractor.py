"""Deterministic offline extractor for the complete 8-hero Elsword Cash Shop catalog & KOM icons.

Reads strictly read-only from:
  - JoySwordCloud production 23-category Cash Shop TSV manifests (7,395 products + 545 packages)
  - Authoritative CashItemPrice.lua TSV (11,814 prices)
  - Original Elsword ClientScript Item.lua & CashShopItemList.lua
  - Original local KOM archives (`HQ_Shop_*.dds` / `.tga` icons + `Mesh_EL_*` Elesis KOM sets)

Writes web-ready PNG icons and SHA-256 content-hashed `cashshop_manifest.json` (schema v2) into
gitignored `staging/assets/` (Decision 04: compiled assets stay outside Git).
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
import pathlib
import re
from typing import Any

from PIL import Image

from kom import KomIndex
from ksm import parse_ksm

CATEGORY_META: dict[int, tuple[str, str]] = {
    11: ("fashion", "Weapon"),
    12: ("fashion", "Top"),
    13: ("fashion", "Bottom"),
    14: ("fashion", "Hair"),
    15: ("fashion", "Gloves"),
    16: ("fashion", "Shoes"),
    17: ("fashion", "One-Piece Suit"),
    21: ("accessory", "Support"),
    22: ("accessory", "Head & Face"),
    23: ("accessory", "Back & Top"),
    24: ("accessory", "Bottom & Tail"),
    25: ("accessory", "Arm"),
    26: ("accessory", "Ring"),
    27: ("accessory", "Necklace"),
    31: ("usable", "Recovery"),
    32: ("usable", "Premium & Cubes"),
    33: ("usable", "Reset & Scrolls"),
    34: ("usable", "Special Utility"),
    41: ("setup", "Slots & Storage"),
    42: ("setup", "Setup"),
    43: ("setup", "Setup"),
    51: ("package", "Costume Bundles"),
    61: ("summon", "Pets"),
    62: ("summon", "Pet Care"),
    63: ("summon", "Mounts"),
}

UNIT_TYPE_TO_HERO: dict[str, str] = {
    "UT_ELSWORD": "elsword",
    "UT_ARME": "aisha",
    "UT_LIRE": "rena",
    "UT_RAVEN": "raven",
    "UT_EVE": "eve",
    "UT_CHUNG": "chung",
    "UT_ARA": "ara",
    "UT_ELESIS": "elesis",
    "UT_NONE": "all",
}

ALL_HERO_IDS: tuple[str, ...] = (
    "elsword",
    "aisha",
    "rena",
    "raven",
    "eve",
    "chung",
    "ara",
    "elesis",
)

# Non-mesh utility subcategories stay generously capped while fashion/accessory/packages recover ALL verified items
NON_MESH_SUBCAT_CAPS: dict[int, int] = {
    31: 24,
    32: 28,
    33: 20,
    34: 20,
    41: 18,
    61: 28,
    62: 14,
    63: 24,
}

# Authentic KOM Elesis Cash Shop sets present in local KOM archives (matching Elsword/Ara set numbers)
ELESIS_KOM_CASH_SETS: list[dict[str, Any]] = [
    {
        "set_code": "",
        "set_name": "Free Knight Boutique",
        "price_mult": 1.0,
        "parts": [
            (11, "EP_WEAPON_HAND", "UT_ATTACH_ANIM", "Dummy1_Rhand", "Mesh_EL_Cash_Weapon_Sorted.X", "", "HQ_Shop_EL_Cash_Weapon.dds", "Claymore", 950),
            (14, "EP_DEFENCE_HAIR", "UT_SKIN", "", "Mesh_EL_Cash_Hair_Sorted.X", "", "HQ_Shop_EL_Cash_Hair10.dds", "Hair", 750),
            (12, "EP_DEFENCE_BODY", "UT_SKIN", "", "Mesh_EL_Cash_Upbody_Sorted.X", "", "HQ_Shop_EL_Cash_Upbody.dds", "Top Piece", 700),
            (13, "EP_DEFENCE_LEG", "UT_SKIN", "", "Mesh_EL_Cash_Lowbody_Sorted.X", "", "HQ_Shop_EL_Cash_Lowbody.dds", "Bottom Piece", 700),
            (15, "EP_DEFENCE_HAND", "UT_SKIN", "", "Mesh_EL_Cash_Hand_Sorted.X", "", "HQ_Shop_EL_Cash_Hand.dds", "Gloves", 450),
            (16, "EP_DEFENCE_FOOT", "UT_SKIN", "", "Mesh_EL_Cash_Foot_Sorted.X", "", "HQ_Shop_EL_Cash_Foot.dds", "Shoes", 450),
        ],
    },
    {
        "set_code": "10",
        "set_name": "Tactical Casual",
        "price_mult": 1.0,
        "parts": [
            (11, "EP_WEAPON_HAND", "UT_ATTACH_ANIM", "Dummy1_Rhand", "Mesh_EL_Cash_Weapon10_Sorted.X", "", "HQ_Shop_EL_Cash_Weapon10.dds", "Claymore (Crimson)", 1000),
            (11, "EP_WEAPON_HAND", "UT_ATTACH_ANIM", "Dummy1_Rhand", "Mesh_EL_Cash_Weapon10_Sorted.X", "Mesh_EL_Cash_Weapon10A.xet", "HQ_Shop_EL_Cash_Weapon10A.dds", "Claymore (Noir)", 1000),
            (14, "EP_DEFENCE_HAIR", "UT_SKIN", "", "Mesh_EL_Cash_Hair10_Sorted.X", "", "HQ_Shop_EL_Cash_Hair10.dds", "Hair", 800),
            (14, "EP_DEFENCE_HAIR", "UT_SKIN", "", "Mesh_EL_Cash_Hair10_Sorted_A.X", "", "HQ_Shop_EL_Cash_Hair10_A.dds", "Hair (Alt)", 800),
            (12, "EP_DEFENCE_BODY", "UT_SKIN", "", "Mesh_EL_Cash_Upbody10_Sorted.X", "", "HQ_Shop_EL_Cash_Upbody10.dds", "Top Piece", 750),
            (13, "EP_DEFENCE_LEG", "UT_SKIN", "", "Mesh_EL_Cash_Lowbody10_Sorted.X", "", "HQ_Shop_EL_Cash_Lowbody10.dds", "Bottom Piece", 750),
            (15, "EP_DEFENCE_HAND", "UT_SKIN", "", "Mesh_EL_Cash_Hand10_Sorted.X", "", "HQ_Shop_EL_Cash_Hand10.dds", "Gloves", 480),
            (16, "EP_DEFENCE_FOOT", "UT_SKIN", "", "Mesh_EL_Cash_Foot10_Sorted.X", "", "HQ_Shop_EL_Cash_Foot10.dds", "Shoes", 480),
        ],
    },
    {
        "set_code": "20",
        "set_name": "Hunter's Checkered",
        "price_mult": 1.0,
        "parts": [
            (11, "EP_WEAPON_HAND", "UT_ATTACH_ANIM", "Dummy1_Rhand", "Mesh_EL_Cash_Weapon20_Sorted.X", "", "HQ_Shop_EL_Cash_Weapon20.dds", "Claymore (Red)", 1050),
            (11, "EP_WEAPON_HAND", "UT_ATTACH_ANIM", "Dummy1_Rhand", "Mesh_EL_Cash_Weapon20_Sorted.X", "Mesh_EL_Cash_Weapon20A.xet", "HQ_Shop_EL_Cash_Weapon20A.dds", "Claymore (Ivory)", 1050),
            (14, "EP_DEFENCE_HAIR", "UT_SKIN", "", "Mesh_EL_Cash_Hair20_Sorted.X", "", "HQ_Shop_EL_Cash_Hair20.dds", "Hair", 800),
            (12, "EP_DEFENCE_BODY", "UT_SKIN", "", "Mesh_EL_Cash_Upbody20_Sorted.X", "", "HQ_Shop_EL_Cash_Upbody20.dds", "Top Piece", 750),
            (13, "EP_DEFENCE_LEG", "UT_SKIN", "", "Mesh_EL_Cash_Lowbody20_Sorted.X", "", "HQ_Shop_EL_Cash_Lowbody20.dds", "Bottom Piece", 750),
            (15, "EP_DEFENCE_HAND", "UT_SKIN", "", "Mesh_EL_Cash_Hand20_Sorted.X", "", "HQ_Shop_EL_Cash_Hand20.dds", "Gloves", 480),
            (16, "EP_DEFENCE_FOOT", "UT_SKIN", "", "Mesh_EL_Cash_Foot20_Sorted.X", "", "HQ_Shop_EL_Cash_Foot20.dds", "Shoes", 480),
        ],
    },
    {
        "set_code": "180",
        "set_name": "Idol Band",
        "price_mult": 1.1,
        "parts": [
            (11, "EP_WEAPON_HAND", "UT_ATTACH_ANIM", "Dummy1_Rhand", "Mesh_EL_Cash_Weapon180_Sorted.X", "", "HQ_Shop_EL_Cash_Weapon180.dds", "Guitar Claymore (Pink)", 1200),
            (11, "EP_WEAPON_HAND", "UT_ATTACH_ANIM", "Dummy1_Rhand", "Mesh_EL_Cash_Weapon180_Sorted.X", "Mesh_EL_Cash_Weapon180A.xet", "HQ_Shop_EL_Cash_Weapon180A.dds", "Guitar Claymore (Gold)", 1200),
            (14, "EP_DEFENCE_HAIR", "UT_SKIN", "", "Mesh_EL_Cash_Hair180_Sorted.X", "", "HQ_Shop_EL_Cash_Hair180.dds", "Hair", 850),
            (12, "EP_DEFENCE_BODY", "UT_SKIN", "", "Mesh_EL_Cash_Upbody180_Sorted.X", "", "HQ_Shop_EL_Cash_Upbody180.dds", "Top Piece", 800),
            (13, "EP_DEFENCE_LEG", "UT_SKIN", "", "Mesh_EL_Cash_Lowbody180_Sorted.X", "", "HQ_Shop_EL_Cash_Lowbody180.dds", "Bottom Piece", 800),
            (15, "EP_DEFENCE_HAND", "UT_SKIN", "", "Mesh_EL_Cash_Hand180_Sorted.X", "", "HQ_Shop_EL_Cash_Hand180.dds", "Gloves", 500),
            (16, "EP_DEFENCE_FOOT", "UT_SKIN", "", "Mesh_EL_Cash_Foot180_Sorted.X", "", "HQ_Shop_EL_Cash_Foot180.dds", "Shoes", 500),
        ],
    },
    {
        "set_code": "580",
        "set_name": "Captain Rudolph",
        "price_mult": 1.15,
        "parts": [
            (11, "EP_WEAPON_HAND", "UT_ATTACH_ANIM", "Dummy1_Rhand", "Mesh_EL_Cash_Weapon580_Sorted.X", "", "HQ_Shop_EL_Cash_Upbody580.dds", "Candy Claymore", 1150),
            (11, "EP_WEAPON_HAND", "UT_ATTACH_ANIM", "Dummy1_Rhand", "Mesh_EL_Cash_Weapon580_Sorted.X", "Mesh_EL_Cash_Weapon580A.xet", "HQ_Shop_EL_Cash_Upbody580A.dds", "Candy Claymore (Snow)", 1150),
        ],
    },
    {
        "set_code": "860",
        "set_name": "Velder Royal Dress",
        "price_mult": 1.2,
        "parts": [
            (17, "EP_ONEPIECE_FASHION", "UT_SKIN", "", "Mesh_EL_Cash_Upbody860_Sorted.X", "", "HQ_Shop_EL_Cash_Upbody860.dds", "One-Piece Suit", 1600),
        ],
    },
]

# Additional authentic KOM Elesis accessories
ELESIS_KOM_ACCESSORIES: list[tuple[int, str, str, str, str, str, str, str, int]] = [
    (23, "EP_AC_FACE2", "UT_ATTACH_NORMAL", "Bip01_Head", "MESH_EL_CASH_AC_FACE2_259120_Sorted.X", "", "HQ_Shop_EL_AC_FACE2_131870.dds", "Elesis's Scarlet Visor", 650),
    (23, "EP_AC_FACE2", "UT_ATTACH_NORMAL", "Bip01_Head", "MESH_EL_CASH_AC_FACE2_259130_Sorted.X", "", "HQ_Shop_EL_AC_FACE2_131870A.dds", "Elesis's Royal Monocle", 650),
    (23, "EP_AC_FACE3", "UT_ATTACH_NORMAL", "Bip01_Head", "MESH_EL_CASH_AC_FACE3_215670_Sorted.X", "", "HQ_Shop_EL_AC_FACE2_111680.dds", "Elesis's Rose Cheek Emblem", 600),
    (24, "EP_AC_BODY", "UT_ATTACH_NORMAL", "Bip01_Spine1", "Mesh_EL_AC_Upbody_81947_Sorted.X", "", "HQ_Shop_EL_AC_Upbody_81947.dds", "Elesis's Red Knight Cape", 900),
]

_ASCII_NAME_RE = re.compile(r"^[\x20-\x7E]+$")


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _parse_lua_prices(tsv_path: pathlib.Path) -> dict[int, int]:
    prices: dict[int, int] = {}
    if not tsv_path.exists():
        return prices
    for line in tsv_path.read_text(encoding="utf-8-sig", errors="replace").splitlines()[1:]:
        parts = line.split("\t")
        if len(parts) >= 2:
            try:
                pid = int(parts[0].strip())
                price = int(parts[1].strip())
                if price > 0:
                    prices[pid] = price
            except ValueError:
                continue
    return prices


def _parse_packages(tsv_path: pathlib.Path) -> dict[int, list[int]]:
    pkgs: dict[int, list[int]] = {}
    if not tsv_path.exists():
        return pkgs
    for line in tsv_path.read_text(encoding="utf-8-sig", errors="replace").splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        parts = s.split("\t")
        if len(parts) < 2:
            continue
        try:
            pno = int(parts[0].strip())
            items = [int(x.strip()) for x in parts[1].split(",") if x.strip()]
            if items:
                pkgs[pno] = items
        except ValueError:
            continue
    return pkgs


def _parse_cashshop_featured(lua_path: pathlib.Path) -> tuple[set[int], set[int]]:
    hot_ids: set[int] = set()
    new_ids: set[int] = set()
    if not lua_path.exists():
        return hot_ids, new_ids
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    m_new = re.search(r"NEW_ITEM\s*=\s*\{(.*?)\}\s*,\s*HOT_ITEM", txt, re.S)
    if m_new:
        for m in re.finditer(r"\{\s*(\d+)\s*,", m_new.group(1)):
            new_ids.add(int(m.group(1)))
    m_hot = re.search(r"HOT_ITEM\s*=\s*\{(.*?)\}\s*(?:,|})", txt, re.S)
    if m_hot:
        for m in re.finditer(r"\{\s*(\d+)\s*,", m_hot.group(1)):
            hot_ids.add(int(m.group(1)))
    return hot_ids, new_ids


def _parse_item_lua_full(lua_path: pathlib.Path) -> dict[int, dict[str, Any]]:
    """Single-pass streaming parser over Item.lua capturing catalog + 3D mesh provenance for all items."""
    out: dict[int, dict[str, Any]] = {}
    if not lua_path.exists():
        return out
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    id_re = re.compile(r"m_ItemID\s*=\s*(\d+)")
    name_re = re.compile(r'm_Name\s*=\s*"([^"]*)"')
    desc_re = re.compile(r'm_Description\s*=\s*"([^"]*)"')
    sdesc_re = re.compile(r'm_DescriptionInShop\s*=\s*"([^"]*)"')
    img_re = re.compile(r'm_ShopImage\s*=\s*"([^"]*)"')
    unit_re = re.compile(r'm_UnitType\s*=\s*UNIT_TYPE\["([^"]+)"\]')
    eq_re = re.compile(r'm_EqipPosition\s*=\s*EQIP_POSITION\["([^"]+)"\]')
    grade_re = re.compile(r'm_ItemGrade\s*=\s*ITEM_GRADE\["([^"]+)"\]')
    mod_re = re.compile(r'm_ModelName\s*=\s*"([^"]+)"')
    mod1_re = re.compile(r'm_ModelName1\s*=\s*"([^"]+)"')
    hero_mod_re = re.compile(r'(ELSWORD|AISHA|RENA|RAVEN|EVE|CHUNG|ARA|ELESIS)_MODEL_NAME\s*=\s*"([^"]+)"')
    use_re = re.compile(r'm_UseType\s*=\s*USE_TYPE\["([^"]+)"\]')
    att_re = re.compile(r'm_AttachFrameName\s*=\s*"([^"]+)"')
    xet_re = re.compile(r'm_TextureChangeXETName\s*=\s*"([^"]+)"')
    fash_re = re.compile(r"m_bFashion\s*=\s*[Tt]rue")

    for blk in txt.split("g_pItemManager:AddItemTemplet")[1:]:
        m_id = id_re.search(blk)
        if not m_id:
            continue
        iid = int(m_id.group(1))
        nm = name_re.search(blk)
        dm = desc_re.search(blk)
        sdm = sdesc_re.search(blk)
        im = img_re.search(blk)
        um = unit_re.search(blk)
        em = eq_re.search(blk)
        gm = grade_re.search(blk)
        mm = mod_re.search(blk)
        mm1 = mod1_re.search(blk)
        usm = use_re.search(blk)
        am = att_re.search(blk)
        xm = xet_re.search(blk)

        sdesc = sdm.group(1).strip() if sdm else ""
        desc = sdesc if (sdesc and sdesc != "Test Test Test") else (dm.group(1).strip() if dm else "")
        m0 = mm.group(1).strip() if mm else ""
        if m0 == "0":
            m0 = ""
        m1 = mm1.group(1).strip() if mm1 else ""
        if m1 == "0":
            m1 = ""
        xet = xm.group(1).strip() if xm else ""
        if xet == "0":
            xet = ""
        hero_models: dict[str, str] = {}
        for hm_m in hero_mod_re.finditer(blk):
            h_key = hm_m.group(1).lower()
            h_val = hm_m.group(2).strip()
            if h_val and h_val != "0":
                hero_models[h_key] = h_val
        if "m_CommonItemModelNameList" in blk:
            idx_c = blk.find("m_CommonItemModelNameList")
            sub_c = blk[idx_c : idx_c + 2400]
            for cm_m in re.finditer(r'UNIT_TYPE\s*=\s*UNIT_TYPE\["([^"]+)"\]\s*,\s*NAME\s*=\s*"([^"]+)"', sub_c):
                hk = UNIT_TYPE_TO_HERO.get(cm_m.group(1).strip())
                hv = cm_m.group(2).strip()
                if hk and hk != "all" and hv and hv != "0":
                    hero_models[hk] = hv

        out[iid] = {
            "name": nm.group(1).strip() if nm else "",
            "desc": desc,
            "shop_image": im.group(1).strip() if im else "",
            "unit_type": um.group(1).strip() if um else "UT_NONE",
            "equip_pos": em.group(1).strip() if em else "",
            "grade": gm.group(1).strip() if gm else "IG_NORMAL",
            "model_name": m0,
            "model_name1": m1,
            "hero_models": hero_models,
            "use_type": usm.group(1).strip() if usm else "",
            "attach_bone": am.group(1).strip() if am else "",
            "xet_name": xet,
            "is_fashion": bool(fash_re.search(blk)),
            "has_attached_fx": (
                ("ATTACHED_MESH" in blk)
                or ("ATTACHED_PARTICLE" in blk)
                or ("m_AttachedMeshList" in blk)
                or ("m_AttachedParticleList" in blk)
            ),
            "can_hyper": ("m_bCanHyperMode" in blk and "true" in blk.lower()),
        }
    return out


def _clean_text(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("\\n", " ")).strip()


def _is_readable_english(s: str) -> bool:
    if not s or len(s) < 3:
        return False
    low = s.lower()
    if (
        s.startswith("Package ")
        or s.startswith("Item ")
        or s.startswith("Cash Item ")
        or low.startswith("recovered ")
    ):
        return False
    # Allow printable ASCII plus common typographic punctuation (em-dash, smart apostrophe, accented latin)
    cleaned = s.replace("\u2019", "'").replace("\u2018", "'").replace("\u2013", "-").replace("\u2014", "-")
    return bool(_ASCII_NAME_RE.match(cleaned))


def _icon_rel_for_name(filename: str) -> str:
    safe_stem = re.sub(r"[^a-zA-Z0-9_]+", "_", pathlib.Path(filename).stem).lower()
    return f"cashshop/{safe_stem}.png"


def _decode_kom_icon_to_png(kom: KomIndex, filename: str) -> bytes | None:
    entry = kom.get_entry(filename)
    if entry is None:
        return None
    raw = kom.read_bytes(filename)
    if raw is None:
        return None
    try:
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
        if max(im.size) > 96:
            im.thumbnail((96, 96), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="PNG", optimize=True)
        return buf.getvalue()
    except Exception:
        return None


def _item_has_kom_visual(kom: KomIndex, meta: dict[str, Any] | None) -> bool:
    if not meta:
        return False
    m0 = meta.get("model_name", "")
    if m0 and kom.get_entry(m0) is not None:
        return True
    for hm in (meta.get("hero_models") or {}).values():
        if hm and kom.get_entry(hm) is not None:
            return True
    return bool(meta.get("has_attached_fx"))


EQ_TO_2015_CAT: dict[str, int] = {
    "EP_WEAPON_HAND": 11,
    "EP_DEFENCE_BODY": 12,
    "EP_DEFENCE_LEG": 13,
    "EP_DEFENCE_HAIR": 14,
    "EP_DEFENCE_HAND": 15,
    "EP_DEFENCE_FOOT": 16,
    "EP_ONEPIECE_FASHION": 17,
    "EP_AC_WEAPON": 21,
    "EP_AC_FACE1": 22,
    "EP_AC_FACE2": 22,
    "EP_AC_FACE3": 22,
    "EP_AC_BODY": 23,
    "EP_AC_LEG": 24,
    "EP_AC_ARM": 25,
}

HERO_KSM_FILES: dict[str, str] = {
    "elsword": "Motion_Elsword_Field.x",
    "aisha": "Motion_Arme_Field.x",
    "rena": "Motion_Lire_Field.x",
    "raven": "Motion_Raven_Field.x",
    "eve": "Motion_EVE_Field.x",
    "chung": "Motion_CHUNG_Field.x",
    "ara": "Motion_ARA_Field.x",
    "elesis": "Motion_EL_Field.x",
}

HERO_DEFAULT_WEAPON_BONE: dict[str, str] = {
    "elsword": "Dummy1_Rhand",
    "aisha": "Dummy1_Rhand",
    "rena": "Dummy2_Lhand",
    "raven": "Dummy1_Rhand",
    "eve": "Dummy1_Rhand",
    "chung": "Dummy1_Rhand",
    "ara": "Dummy3_Weapon",
    "elesis": "Dummy1_Rhand",
    "all": "Dummy1_Rhand",
}

HERO_PREFIX_TOKENS: dict[str, tuple[str, ...]] = {
    "elsword": ("mesh_elsword_",),
    "aisha": ("mesh_arme_", "mesh_aisha_"),
    "rena": ("mesh_lire_", "mesh_rena_"),
    "raven": ("mesh_raven_",),
    "eve": ("mesh_eve_",),
    "chung": ("mesh_chung_",),
    "ara": ("mesh_ara_",),
    "elesis": ("mesh_el_", "mesh_elesis_"),
}

SLOT_MESH_CONFLICT_TOKENS: dict[str, tuple[str, ...]] = {
    "EP_WEAPON_HAND": ("upbody", "lowbody", "_foot", "_hair", "_hand"),
    "EP_DEFENCE_HAIR": ("upbody", "lowbody", "_foot", "_hand", "_weapon"),
    "EP_DEFENCE_BODY": ("lowbody", "_foot", "_hair", "_hand", "_weapon"),
    "EP_DEFENCE_LEG": ("upbody", "_foot", "_hair", "_hand", "_weapon"),
    "EP_DEFENCE_HAND": ("upbody", "lowbody", "_foot", "_hair", "_weapon"),
    "EP_DEFENCE_FOOT": ("upbody", "lowbody", "_hair", "_hand", "_weapon"),
}

RENTAL_OR_JUNK_2015_RE = re.compile(
    r"\(\s*\d+\s*day|\b\d+\s*(?:days?|hari|tage|jours|dias)\b|\bday\s*cube|\(old\)|pc\s*bang|\btest\b|"
    r"^\[cobo\]|^\[ariel\]|\btrial\b|\brental\b|\bexpired\b|\bcube\b|\bpackage\b|\bchest\b|\bpouch\b|"
    r"\bscroll\b|\bmascote\s+da\b|\bschutzrune\b|\bdes\s+eldrit\b|\bdauerhaft\b",
    re.I,
)
RENTAL_OR_JUNK_CJK_RE = re.compile(
    r"PC방|피시방|기간제|\d+\s*일|큐브|패키지|테스트|코보|아리엘|상자|봉인|랜덤|보급|체험|"
    r"\[PC\]|期間|\d+\s*日|キューブ|パッケージ|体験|レンタル|ガチャ|宝箱|イベント用",
    re.I,
)
HERO_DISPLAY_LABEL: dict[str, str] = {
    "elsword": "Elsword",
    "aisha": "Aisha",
    "rena": "Rena",
    "raven": "Raven",
    "eve": "Eve",
    "chung": "Chung",
    "ara": "Ara",
    "elesis": "Elesis",
}
HERO_DEFAULT_WEAPON_WORD: dict[str, str] = {
    "elsword": "Sword",
    "aisha": "Staff",
    "rena": "Bow",
    "raven": "Blade",
    "eve": "Drone",
    "chung": "Cannon",
    "ara": "Spear",
    "elesis": "Claymore",
}
CJK_HERO_TAG_TO_ID: dict[str, str] = {
    "엘소드": "elsword",
    "엘스": "elsword",
    "エルス": "elsword",
    "아이샤": "aisha",
    "アイシャ": "aisha",
    "레나": "rena",
    "レナ": "rena",
    "레이븐": "raven",
    "レイヴン": "raven",
    "이브": "eve",
    "イヴ": "eve",
    "청": "chung",
    "ラシェ": "chung",
    "아라": "ara",
    "アラ": "ara",
    "엘리시스": "elesis",
    "エリシス": "elesis",
}
_HERO_PAREN_EN_RE = re.compile(r"\((Elsword|Aisha|Rena|Raven|Eve|Chung|Ara|Elesis)\)", re.I)
_CJK_HERO_PAREN_RE = re.compile(r"[（(]\s*([^）)]+)\s*[）)]\s*$")


def _translate_kog_ib_name(raw_name: str, hero_id: str, equip_pos: str) -> str | None:
    """Deterministically translate Korean/Japanese-only 2015 KOG Ice Burner names to official NA English."""
    nm = _clean_text(raw_name)
    if not nm or RENTAL_OR_JUNK_CJK_RE.search(nm):
        return None
    # Reject cross-hero tagged items (e.g. Chung weapon tagged UT_ELSWORD in PC-bang blocks)
    m_ht = _CJK_HERO_PAREN_RE.search(nm)
    if m_ht:
        tag_hero = CJK_HERO_TAG_TO_ID.get(m_ht.group(1).strip())
        if tag_hero and hero_id != "all" and tag_hero != hero_id:
            return None
        core = nm[: m_ht.start()].strip()
    else:
        core = nm

    # Normalize full-width Latin letters/hyphens (e.g. Mｋ-2 -> Mk-2, － -> -)
    core = (
        core.replace("\uff4b", "k")
        .replace("\uff2b", "K")
        .replace("\uff0d", "-")
        .replace("\u2212", "-")
        .replace("\u30fc", "\u30fc")
    )

    hero_suffix = f" ({HERO_DISPLAY_LABEL[hero_id]})" if hero_id in HERO_DISPLAY_LABEL else ""
    wep_default = HERO_DEFAULT_WEAPON_WORD.get(hero_id, "Weapon")

    def _std_part(rest: str) -> str | None:
        r = rest.strip(" -–—·:()（）")
        # Special named parts first (longest-first)
        special_map = (
            ("蒼き羽根飾り", "Feather of Ventus"),
            ("蒼き嵐翼", "Wings of Ventus"),
            ("ムーンクレイモア", "Moon Claymore"),
            ("ムーンスタッフ", "Moon Staff"),
            ("ムーンブレード", "Moon Blade"),
            ("ムーンキャノン", "Moon Cannon"),
            ("ムーンスピア", "Moon Spear"),
            ("ムーンソード", "Moon Sword"),
            ("ムーンボウ", "Moon Bow"),
            ("ムーンギア", "Moon Drone"),
            ("ムーンクラウン", "Moon Crown"),
            ("ムーンティアラ", "Moon Tiara"),
            ("月の残影", "Trace of the Moon"),
            ("수룡의 날개", "Wings of the Water Dragon"),
            ("수룡의 뿔", "Horns"),
            ("스파인 보우", "Spine Bow"),
            ("로열 플레이트", "Royal Plate"),
            ("헤드기어", "Headgear"),
            ("암 버클", "Arm Buckle"),
            ("이어커프", "Earcuff"),
            ("이어링", "Earrings"),
            ("나락령", "Spirit Mask"),
            ("책가방", "Backpack"),
            ("리코더", "Recorder"),
            ("크라운", "Crown"),
            ("티아라", "Tiara"),
            ("고글", "Goggles"),
            ("ゴーグル", "Goggles"),
            ("ウィング", "Wings"),
            ("클레이모어", "Claymore"),
            ("クレイモア", "Claymore"),
            ("블레이드", "Blade"),
            ("ブレード", "Blade"),
            ("스태프", "Staff"),
            ("スタッフ", "Staff"),
            ("ワンド", "Staff"),
            ("스피어", "Spear"),
            ("スピア", "Spear"),
            ("캐논", "Cannon"),
            ("キャノン", "Cannon"),
            ("보우", "Bow"),
            ("ボウ", "Bow"),
            ("소드", "Sword"),
            ("ソード", "Sword"),
            ("사이드", "Scythe"),
            ("대검", "Sword"),
            ("장검", "Blade"),
            ("장창", "Spear"),
            ("철포", "Cannon"),
            ("활", "Bow"),
            ("기어", "Drone"),
            ("ギア", "Drone"),
            ("무기", wep_default),
            ("アーマー", "Top Piece"),
            ("ボトムス", "Bottom Piece"),
            ("グラブ", "Gloves"),
            ("シューズ", "Shoes"),
            ("上衣", "Top Piece"),
            ("下衣", "Bottom Piece"),
            ("手袋", "Gloves"),
            ("靴", "Shoes"),
            ("ヘア", "Hair"),
            ("상의", "Top Piece"),
            ("하의", "Bottom Piece"),
            ("장갑", "Gloves"),
            ("신발", "Shoes"),
            ("헤어", "Hair"),
            ("두건", "Hood Hair"),
            ("모자", "Hat Hair"),
            ("날개", "Wings"),
            ("가면", "Mask"),
            ("투구", "Helm"),
            ("망토", "Cape"),
            ("마크", "Mark"),
            ("라이트", "Light Wings"),
            ("글라스", "Glasses"),
            ("그리브", "Greaves"),
            ("건틀릿", "Gauntlets"),
            ("새버톤", "Sabatons"),
            ("윙츠", "Wingz"),
            ("윙", "Wings"),
            ("혼", "Horn"),
        )
        for token, en in special_map:
            if token in r:
                return en
        # Fallback by equip_pos for well-known body slots
        pos_fallback = {
            "EP_WEAPON_HAND": wep_default,
            "EP_DEFENCE_BODY": "Top Piece",
            "EP_DEFENCE_LEG": "Bottom Piece",
            "EP_DEFENCE_HAND": "Gloves",
            "EP_DEFENCE_FOOT": "Shoes",
            "EP_DEFENCE_HAIR": "Hair",
        }
        return pos_fallback.get(equip_pos)

    # 1. Ignition Caligo (Event23)
    if core.startswith("이그니션 칼리고"):
        rest = core[len("이그니션 칼리고") :]
        part = _std_part(rest)
        if part:
            return f"Ignition Caligo {part}{hero_suffix}"

    # 2. Evil Tracer 2 & Evil Tracer 1 Wings (Event24 / Event10)
    if core.startswith("이블 트레이서"):
        rest = core[len("이블 트레이서") :].lstrip(" -–—")
        boss_map = (
            ("타란바슈", "Evil Tracer 2 - Tarambashu"),
            ("코랄 서펀트", "Evil Tracer 2 - Coral Serpent"),
            ("켈라이노", "Evil Tracer 2 - Kelaino"),
            ("아발란쉬", "Evil Tracer 2 - Avalanche"),
            ("진 카리스", "Evil Tracer 2 - True Karis"),
            ("타락한 헬퍼트", "Evil Tracer 2 - Fallen Helputt"),
            ("마그만타", "Evil Tracer 2 - Magmanta"),
            ("란", "Evil Tracer 2 - Ran"),
            ("베르드", "Evil Tracer - Berthe"),
            ("애머시스트", "Evil Tracer - Amethyst"),
            ("클로에", "Evil Tracer - Chloe"),
            ("스프리건", "Evil Tracer - Spriggan"),
            ("레드 퍼핏", "Evil Tracer - Red Puppet"),
            ("디몬 플랜트", "Evil Tracer - Plant Overlord"),
        )
        for b_kr, b_en in boss_map:
            if rest.startswith(b_kr):
                part = _std_part(rest[len(b_kr) :])
                if part:
                    return f"{b_en} {part}{hero_suffix}"

    # 3. Nasod Battle Suit MK2 & MK-B (Event21 / Event21A — JP Katakana & KR)
    for prefix, series_en in (
        ("ナソードバトルスーツMk-2", "Nasod Battle Suit MK2"),
        ("ナソードバトルスーツMK-2", "Nasod Battle Suit MK2"),
        ("ナソードバトルスーツMk-B", "Nasod Battle Suit MK-B"),
        ("ナソードバトルスーツMK-B", "Nasod Battle Suit MK-B"),
        ("나소드 배틀 슈트 MK2", "Nasod Battle Suit MK2"),
        ("나소드 배틀 슈트 MK-2", "Nasod Battle Suit MK2"),
        ("나소드 배틀 슈트 MK-B", "Nasod Battle Suit MK-B"),
    ):
        if core.startswith(prefix):
            part = _std_part(core[len(prefix) :])
            if part:
                return f"{series_en} {part}{hero_suffix}"

    # 4. Salvatore Ventus (Event22 — JP Katakana)
    if core.startswith("サルヴァトーレベントス"):
        part = _std_part(core[len("サルヴァトーレベントス") :])
        if part:
            return f"Salvatore Ventus {part}{hero_suffix}"

    # 5. Salvatore Ebalon (Event18 — JP Katakana)
    if core.startswith("サルヴァトーレイベルン"):
        part = _std_part(core[len("サルヴァトーレイベルン") :])
        if part:
            return f"Salvatore Ebalon {part}{hero_suffix}"

    # 6. Salvatore Denif (Event11 — KR)
    if core.startswith("살바토르 데니프"):
        rest = core[len("살바토르 데니프") :]
        part = _std_part(rest)
        if part:
            if hero_id == "elsword" and part == "Claymore":
                part = "Sword"
            return f"Salvatore Denif {part}{hero_suffix}"

    # 7. Thanatos - Death Instinct (Event27 — KR)
    if core.startswith("타나토스"):
        rest = re.sub(r"^타나토스\s*(?:-\s*죽음의\s*본능)?", "", core)
        part = _std_part(rest)
        if part:
            return f"Thanatos - Death Instinct {part}{hero_suffix}"

    # 8. Miracle Alchemist (Event28 — KR)
    if core.startswith("미라클 알케미스트"):
        part = _std_part(core[len("미라클 알케미스트") :])
        if part:
            return f"Miracle Alchemist {part}{hero_suffix}"

    # 9. Korean IB Wingz, Earrings, Earcuffs, Arm Buckles & Missing IB Pieces
    kr_ib_prefixes = (
        ("드래곤 나이트-다크사이드", "Dragon Knight - Dark Side"),
        ("드래곤 나이트-아바돈", "Dragon Knight - Abaddon"),
        ("로열 메이드-실버", "Royal Maid - Silver"),
        ("로열 메이드-골드", "Royal Maid - Gold"),
        ("로열 서번트-실버", "Royal Servant - Silver"),
        ("로열 서번트-골드", "Royal Servant - Gold"),
        ("로열 블러드", "Royal Blood"),
        ("살바토르 이벨른", "Salvatore Ebalon"),
        ("살바토르 솔레스", "Salvatore Solace"),
        ("벨더 임페리얼 가드", "Velder Imperial Guard"),
        ("벨더 임페리얼", "Velder Imperial"),
        ("벨더 아카데미", "Velder Academy"),
        ("쉐도우 인큐버스", "Shadow Incubus"),
        ("그레이스 페어리", "Grace Fairy"),
        ("홀리 유니콘", "Holy Unicorn"),
        ("금강 천야차", "Heavenly Diamond Yaksha"),
        ("금강천야차", "Heavenly Diamond Yaksha"),
        ("금강야차", "Diamond Yaksha"),
        ("아크엔젤", "Archangel"),
        ("아크데빌", "Archdevil"),
        ("역습의 칼날", "Blade of Counterattack"),
    )
    for k_pref, en_pref in kr_ib_prefixes:
        if core.startswith(k_pref):
            part = _std_part(core[len(k_pref) :])
            if part:
                return f"{en_pref} {part}{hero_suffix}"

    return None
PKG_RENTAL_OR_JUNK_2015_RE = re.compile(
    r"\(\s*\d+\s*day|\b\d+\s*(?:days?|hari|tage|jours|dias)\b|\(old\)|pc\s*bang|\btest\b|"
    r"^\[cobo\]|^\[ariel\]|\btrial\b|\brental\b|\bexpired\b|\bdauerhaft\b",
    re.I,
)

SLOT_DEFAULT_ATTACH_BONE_2015: dict[str, str] = {
    "EP_AC_BODY": "Bip01_Spine1",
    "EP_AC_FACE1": "Bip01_Head",
    "EP_AC_FACE2": "Bip01_Head",
    "EP_AC_FACE3": "Bip01_Head",
    "EP_AC_LEG": "Bip01_Pelvis",
    "EP_AC_ARM": "Bip01_R_Forearm",
}
IB_2015_SERIES_RE = re.compile(
    r"Salvatore|Archangel|Archdevil|Royal Blood|Royal Maid|Royal Servant|Royal Battle|"
    r"El Search Party Officer|Velder Imperial|Evil Tracer|Nasod Battle|Nasod Lightsaber|"
    r"Dragon Knight|Yaksha|Glacial|Henir|Hameling|Shadow Incubus|Holy Unicorn|Imperial Guard|"
    r"Gold Falcon|Velder Academy|Thanatos|Grace Fairy|Dark Shadow|Hamel Navy|Hamel Arctic|"
    r"Monster Hunter|El Officer|Seraphim|Celestial Master|Miracle Alchemist|Millennium Fox|"
    r"Archpriest|Elpheus|Solace|Denif|Ventus|Gaia|Ebalon|Rosso|Ignition|Caligo|Perkisas",
    re.I,
)

SLOT_BASE_PRICE_2015: dict[int, int] = {
    11: 1100,
    12: 750,
    13: 750,
    14: 800,
    15: 480,
    16: 480,
    17: 1600,
    21: 750,
    22: 650,
    23: 900,
    24: 800,
    25: 650,
}


def _parse_package_item_data_lua(lua_path: pathlib.Path) -> dict[int, list[int]]:
    pkgs: dict[int, list[int]] = {}
    if not lua_path.exists():
        return pkgs
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    for m in re.finditer(r"AddPackageItemData\s*\(\s*(\d+)\s*,\s*(\d+)", txt):
        pkgs.setdefault(int(m.group(1)), []).append(int(m.group(2)))
    return pkgs


def extract_cashshop_catalog_and_icons(
    kom: KomIndex,
    elsword_root: pathlib.Path,
    rust_root: pathlib.Path,
    out_dir: pathlib.Path,
    elsword_root_2015: pathlib.Path | None = None,
) -> dict[str, Any]:
    cashshop_items_dir = rust_root / "src" / "ui" / "cashshop_items"
    prices_tsv = rust_root / "src" / "core" / "cashshop" / "cash_item_prices.tsv"
    packages_tsv = cashshop_items_dir / "packages_manifest.tsv"
    item_lua = elsword_root / "ClientScript" / "Major" / "Item.lua"
    featured_lua = elsword_root / "ClientScript" / "Major" / "CashShopItemList.lua"

    lua_prices = _parse_lua_prices(prices_tsv)
    packages_map = _parse_packages(packages_tsv)
    hot_ids, new_ids = _parse_cashshop_featured(featured_lua)

    raw_products: list[dict[str, Any]] = []
    seen_pno: set[int] = set()
    for tsv_path in sorted(cashshop_items_dir.glob("cat_*.tsv")):
        for line in tsv_path.read_text(encoding="utf-8-sig", errors="replace").splitlines():
            s = line.strip()
            if not s or s.startswith("#"):
                continue
            cols = s.split("\t", 13)
            if len(cols) < 14:
                continue
            try:
                pno = int(cols[0])
                pid = int(cols[1])
                cat_no = int(cols[6])
                raw_sale = max(1, int(cols[7]))
                raw_real = max(1, int(cols[8]))
                price = lua_prices.get(pid, raw_sale)
                if pno in seen_pno:
                    continue
                seen_pno.add(pno)
                raw_products.append({
                    "product_no": pno,
                    "product_id": pid,
                    "is_sale": cols[2] != "0",
                    "is_event": cols[3] != "0",
                    "is_show": cols[4] != "0",
                    "cash_inven_skip": cols[5] != "0",
                    "category_no": cat_no,
                    "sale_price": price,
                    "real_price": max(price, raw_real),
                    "period": int(cols[9]),
                    "quantity": max(1, int(cols[10])),
                    "enable_gift": cols[11] != "0",
                    "limit_level": int(cols[12]),
                    "name": cols[13].strip(),
                })
            except ValueError:
                continue

    item_meta = _parse_item_lua_full(item_lua)
    item_meta_2015: dict[int, dict[str, Any]] = {}
    if elsword_root_2015 is not None and (elsword_root_2015 / "ClientScript" / "Major" / "Item.lua").exists():
        item_meta_2015 = _parse_item_lua_full(elsword_root_2015 / "ClientScript" / "Major" / "Item.lua")

    # Deduplicate by (category_no, product_id) for wearables — ALWAYS prefer Permanent (period == 0)
    # over 15d/30d rental duplicates so the Cash Shop is crisp and every costume is permanent!
    best_by_cat_pid: dict[tuple[int, int], dict[str, Any]] = {}
    non_mesh_by_cat: dict[int, list[dict[str, Any]]] = {}

    for p in raw_products:
        cat_no = p["category_no"]
        if cat_no not in CATEGORY_META or not p["is_show"]:
            continue
        meta = item_meta.get(p["product_id"], {})
        meta15 = item_meta_2015.get(p["product_id"])
        unit_type = meta.get("unit_type", "UT_NONE")
        if unit_type not in UNIT_TYPE_TO_HERO:
            continue
        hero_id = UNIT_TYPE_TO_HERO[unit_type]

        display_name = _clean_text(p["name"])
        if not _is_readable_english(display_name):
            display_name = _clean_text(meta.get("name", ""))

        # Authoritative 2015-first alignment: when 2015 Item.lua shares the same (unit_type, equip_pos)
        # and either re-assigned this ID to a newer official EventNN IB (e.g. 88615..88678 Ventus,
        # 88717..88722 Elesis Ignition Caligo, 82068..82081 Ara/Elesis Evil Tracer 2) or fixed a
        # JoySwordCloud cat_*.tsv cross-hero typo (e.g. Ara Royal Maid/Yaksha tagged Aisha/Chung),
        # align both display_name AND shop_image/model_name with 2015 Item.lua so icon, name, and 3D mesh match 100%!
        if (
            meta15
            and meta.get("equip_pos")
            and meta15.get("equip_pos") == meta.get("equip_pos")
            and meta15.get("unit_type") == unit_type
            and meta15.get("model_name")
            and kom.get_entry(meta15["model_name"]) is not None
        ):
            m13_lo = (meta.get("model_name") or "").lower()
            m15_lo = (meta15.get("model_name") or "").lower()
            m_htag = _HERO_PAREN_EN_RE.search(display_name)
            hero_tag_mismatch = bool(m_htag and hero_id != "all" and m_htag.group(1).lower() != hero_id)
            ev13 = re.search(r"event_[a-z_]*(\d+)_", m13_lo)
            ev15 = re.search(r"event_[a-z_]*(\d+)_", m15_lo)
            event_reassigned = bool(ev13 and ev15 and ev13.group(1) != ev15.group(1))
            if event_reassigned or hero_tag_mismatch:
                nm15 = _clean_text(meta15.get("name", ""))
                loc15 = nm15 if _is_readable_english(nm15) else _translate_kog_ib_name(nm15, hero_id, meta["equip_pos"])
                if loc15 and _is_readable_english(loc15):
                    display_name = loc15
                    if meta15.get("shop_image") and kom.get_entry(meta15["shop_image"]) is not None:
                        meta = meta15

        if not _is_readable_english(display_name):
            continue

        shop_img = meta.get("shop_image", "")
        if not shop_img or kom.get_entry(shop_img) is None:
            continue

        pkg_items = packages_map.get(p["product_no"], [])
        has_3d = _item_has_kom_visual(kom, meta)
        has_fx = bool(meta.get("has_attached_fx") or meta.get("can_hyper"))

        if cat_no == 51:
            # Infer package heroId from its constituent items if package item itself is UT_NONE
            comp_heroes: set[str] = set()
            comp_mesh_hits = 0
            for cid in pkg_items:
                cm = item_meta.get(cid)
                if cm:
                    ch = UNIT_TYPE_TO_HERO.get(cm.get("unit_type", "UT_NONE"), "all")
                    if ch != "all":
                        comp_heroes.add(ch)
                    if _item_has_kom_visual(kom, cm):
                        comp_mesh_hits += 1
                    if cm.get("has_attached_fx") or cm.get("can_hyper"):
                        has_fx = True
            # Authoritatively align package heroId with unanimous non-universal component heroId
            # (fixes KOG Item.lua swapped container tags like Raven/Eve/Rena Alps Packages!)
            if len(comp_heroes) == 1:
                hero_id = next(iter(comp_heroes))
                for ut_k, h_v in UNIT_TYPE_TO_HERO.items():
                    if h_v == hero_id:
                        unit_type = ut_k
                        break
            if comp_mesh_hits == 0:
                continue
            has_3d = True

        # Fashion (11..17) & Accessories (21..27): keep EVERY item with verified KOM 3D mesh or KOM FX!
        is_wearable_cat = (11 <= cat_no <= 17) or (21 <= cat_no <= 27) or (cat_no == 51)
        if (11 <= cat_no <= 17) and not has_3d:
            continue
        if (21 <= cat_no <= 27) and not has_3d:
            # Keep rings/necklaces (26/27) if they are stat-only jewelry, drop missing-mesh visual accs
            if cat_no not in (26, 27):
                continue

        is_hot = (p["product_id"] in hot_ids) or (p["product_no"] in hot_ids)
        is_new = (p["product_id"] in new_ids) or (p["product_no"] in new_ids)
        score = 0
        if p["period"] == 0:
            score += 200
        elif p["period"] >= 30:
            score += 40
        if has_3d:
            score += 80
        if has_fx:
            score += 45
        if is_hot:
            score += 35
        if is_new:
            score += 25
        if meta.get("desc"):
            score += 10
        if pkg_items:
            score += 30
        if p["sale_price"] >= 100:
            score += 5

        cand = {
            **p,
            "name": display_name,
            "desc": _clean_text(meta.get("desc", "")),
            "shop_image": shop_img,
            "unit_type": unit_type,
            "hero_id": hero_id,
            "equip_pos": meta.get("equip_pos", ""),
            "grade": meta.get("grade", "IG_NORMAL"),
            "is_hot": is_hot,
            "is_new": is_new,
            "has_3d_mesh": has_3d,
            "has_special_fx": has_fx,
            "package_items": pkg_items,
            "score": score,
        }

        if is_wearable_cat:
            if cat_no == 51:
                dedup_key = (cat_no, hero_id, display_name.lower(), tuple(sorted(pkg_items)))
            else:
                dedup_key = (
                    cat_no,
                    hero_id,
                    display_name.lower(),
                    shop_img.lower(),
                    meta.get("model_name", "").lower(),
                    meta.get("xet_name", "").lower(),
                )
            prev = best_by_cat_pid.get(dedup_key)
            if prev is None or cand["score"] > prev["score"] or (
                cand["score"] == prev["score"] and cand["sale_price"] < prev["sale_price"]
            ):
                best_by_cat_pid[dedup_key] = cand
        else:
            non_mesh_by_cat.setdefault(cat_no, []).append(cand)

    # Assemble candidate list across all categories
    chosen_cands: list[dict[str, Any]] = sorted(
        best_by_cat_pid.values(),
        key=lambda x: (x["category_no"], -x["score"], x["hero_id"], x["name"]),
    )

    for cat_no, cap in sorted(NON_MESH_SUBCAT_CAPS.items()):
        cands = non_mesh_by_cat.get(cat_no, [])
        cands.sort(key=lambda x: (-x["score"], x["sale_price"], x["name"]))
        seen_names: set[str] = set()
        taken = 0
        for cand in cands:
            if taken >= cap:
                break
            nk = cand["name"].lower()
            if nk in seen_names:
                continue
            seen_names.add(nk)
            chosen_cands.append(cand)
            taken += 1

    # --- Recover Authentic Elesis Costumes, Packages, Accessories & Claymores from KOM + Item.lua ---
    synthetic_gear_sources: dict[str, dict[str, Any]] = {}
    next_synth_id = 990_100
    elesis_existing_pids = {c["product_id"] for c in chosen_cands if c["hero_id"] == "elesis"}

    # 1. Authentic KOM Elesis Cash Shop Costume Sets + Matching Costume Bundles!
    for cset in ELESIS_KOM_CASH_SETS:
        bundle_comps: list[dict[str, Any]] = []
        bundle_icon = ""
        for cat_no, eq_pos, use_type, attach_bone, mesh_name, xet_name, icon_name, part_label, price in cset["parts"]:
            if kom.get_entry(mesh_name) is None or kom.get_entry(icon_name) is None:
                continue
            if xet_name and kom.get_entry(xet_name) is None:
                xet_name = ""
            sid = next_synth_id
            next_synth_id += 1
            full_name = f"Elesis's {cset['set_name']} {part_label}"
            synthetic_gear_sources[str(sid)] = {
                "model_name": mesh_name,
                "model_name1": "",
                "use_type": use_type,
                "attach_bone": attach_bone,
                "attach_bone1": "",
                "xet_name": xet_name,
                "unit_type": "UT_ELESIS",
                "hero_id": "elesis",
                "equip_pos": eq_pos,
                "can_hyper": False,
                "attached_meshes": [],
                "attached_particles": [],
            }
            chosen_cands.append({
                "product_no": sid,
                "product_id": sid,
                "is_sale": True,
                "is_event": False,
                "is_show": True,
                "cash_inven_skip": False,
                "category_no": cat_no,
                "sale_price": price,
                "real_price": price,
                "period": 0,
                "quantity": 1,
                "enable_gift": True,
                "limit_level": 1,
                "name": full_name,
                "desc": f"Authentic Elesis {cset['set_name']} costume recovered directly from Elsword KOM archives.",
                "shop_image": icon_name,
                "unit_type": "UT_ELESIS",
                "hero_id": "elesis",
                "equip_pos": eq_pos,
                "grade": "IG_ELITE",
                "is_hot": cset["set_code"] in ("10", "180", "860"),
                "is_new": cset["set_code"] in ("180", "860"),
                "has_3d_mesh": True,
                "has_special_fx": False,
                "package_items": [],
                "score": 320,
            })
            # Include primary (non-alt) pieces in full Costume Bundle
            if not xet_name and "(Alt)" not in part_label:
                bundle_comps.append({
                    "item_id": sid,
                    "name": full_name,
                    "equipPos": eq_pos,
                    "unitType": "UT_ELESIS",
                    "heroId": "elesis",
                    "shop_image": icon_name,
                    "has3dMesh": True,
                })
                if eq_pos == "EP_DEFENCE_BODY" or not bundle_icon:
                    bundle_icon = icon_name

        if len(bundle_comps) >= 4 and bundle_icon:
            bid = next_synth_id
            next_synth_id += 1
            chosen_cands.append({
                "product_no": bid,
                "product_id": bid,
                "is_sale": True,
                "is_event": False,
                "is_show": True,
                "cash_inven_skip": False,
                "category_no": 51,
                "sale_price": 2390,
                "real_price": 2990,
                "period": 0,
                "quantity": 1,
                "enable_gift": True,
                "limit_level": 1,
                "name": f"Elesis {cset['set_name']} Costume Package",
                "desc": f"Complete {len(bundle_comps)}-piece {cset['set_name']} costume bundle for Elesis.",
                "shop_image": bundle_icon,
                "unit_type": "UT_ELESIS",
                "hero_id": "elesis",
                "equip_pos": "",
                "grade": "IG_UNIQUE",
                "is_hot": True,
                "is_new": True,
                "has_3d_mesh": True,
                "has_special_fx": False,
                "package_items": [],
                "prebuilt_pkg_components": bundle_comps,
                "score": 360,
            })

    # 2. Authentic KOM Elesis Accessories
    for cat_no, eq_pos, use_type, attach_bone, mesh_name, xet_name, icon_name, full_name, price in ELESIS_KOM_ACCESSORIES:
        if kom.get_entry(mesh_name) is None or kom.get_entry(icon_name) is None:
            continue
        sid = next_synth_id
        next_synth_id += 1
        synthetic_gear_sources[str(sid)] = {
            "model_name": mesh_name,
            "model_name1": "",
            "use_type": use_type,
            "attach_bone": attach_bone,
            "attach_bone1": "",
            "xet_name": xet_name,
            "unit_type": "UT_ELESIS",
            "hero_id": "elesis",
            "equip_pos": eq_pos,
            "can_hyper": False,
            "attached_meshes": [],
            "attached_particles": [],
        }
        chosen_cands.append({
            "product_no": sid,
            "product_id": sid,
            "is_sale": True,
            "is_event": False,
            "is_show": True,
            "cash_inven_skip": False,
            "category_no": cat_no,
            "sale_price": price,
            "real_price": price,
            "period": 0,
            "quantity": 1,
            "enable_gift": True,
            "limit_level": 1,
            "name": full_name,
            "desc": "Authentic Elesis accessory recovered directly from Elsword KOM archives.",
            "shop_image": icon_name,
            "unit_type": "UT_ELESIS",
            "hero_id": "elesis",
            "equip_pos": eq_pos,
            "grade": "IG_ELITE",
            "is_hot": False,
            "is_new": True,
            "has_3d_mesh": True,
            "has_special_fx": False,
            "package_items": [],
            "score": 280,
        })

    # 3. Authentic Elesis Claymores from Item.lua with verified KOM meshes & icons (deduped by model+xet)
    seen_el_weapon_keys: set[tuple[str, str]] = set()
    for iid, meta in sorted(item_meta.items()):
        if iid in elesis_existing_pids:
            continue
        if meta.get("unit_type") != "UT_ELESIS":
            continue
        if meta.get("equip_pos") != "EP_WEAPON_HAND":
            continue
        m0 = meta.get("model_name", "")
        ic = meta.get("shop_image", "")
        nm = _clean_text(meta.get("name", ""))
        if not m0 or not ic or not _is_readable_english(nm):
            continue
        if kom.get_entry(m0) is None or kom.get_entry(ic) is None:
            continue
        wk = (m0.lower(), meta.get("xet_name", "").lower())
        if wk in seen_el_weapon_keys:
            continue
        seen_el_weapon_keys.add(wk)
        grade = meta.get("grade", "IG_NORMAL")
        price = 1250 if grade == "IG_UNIQUE" else (950 if grade == "IG_ELITE" else 700)
        chosen_cands.append({
            "product_no": 980_000 + iid,
            "product_id": iid,
            "is_sale": True,
            "is_event": False,
            "is_show": True,
            "cash_inven_skip": False,
            "category_no": 11,
            "sale_price": price,
            "real_price": price,
            "period": 0,
            "quantity": 1,
            "enable_gift": True,
            "limit_level": 1,
            "name": nm,
            "desc": _clean_text(meta.get("desc", "")) or f"Authentic Elesis Claymore ({nm}) recovered from Item.lua & KOM.",
            "shop_image": ic,
            "unit_type": "UT_ELESIS",
            "hero_id": "elesis",
            "equip_pos": "EP_WEAPON_HAND",
            "grade": grade,
            "is_hot": grade == "IG_UNIQUE",
            "is_new": False,
            "has_3d_mesh": True,
            "has_special_fx": bool(meta.get("has_attached_fx") or meta.get("can_hyper")),
            "package_items": [],
            "score": 260 if grade == "IG_UNIQUE" else 220,
        })

    # --- 4. Recover 2015 Item Mall Costumes, Ice Burners, Accessories & Costume Packages for ALL 8 Heroes ---
    if elsword_root_2015 is not None and item_meta_2015:
        pkg_lua_2015 = elsword_root_2015 / "ClientScript" / "Major" / "PackageItemData.lua"
        for iid_2015, meta_2015 in item_meta_2015.items():
            if iid_2015 not in item_meta:
                item_meta[iid_2015] = meta_2015

        # Load exact KSM bone tables for all 8 heroes so every attached weapon/accessory passes 100% bone checks
        hero_bone_sets: dict[str, set[str]] = {}
        for hid, ksm_fn in HERO_KSM_FILES.items():
            ksm_raw = kom.read_bytes(ksm_fn)
            if ksm_raw:
                hero_bone_sets[hid] = {b.name.lower() for b in parse_ksm(ksm_raw).bones if b.name}

        used_pnos: set[int] = {c["product_no"] for c in chosen_cands}
        used_pids: set[int] = {c["product_id"] for c in chosen_cands}
        existing_mesh_keys: set[tuple[str, str, str, str]] = set()
        for c in chosen_cands:
            if c["category_no"] == 51:
                continue
            pid_c = c["product_id"]
            cm13 = item_meta.get(pid_c) or {}
            cm15 = item_meta_2015.get(pid_c) or {}
            # Match gear_mesh_extractor 2015-first precedence when slots match
            if cm15 and cm15.get("model_name") and (not cm13.get("equip_pos") or cm15.get("equip_pos") == cm13.get("equip_pos")):
                cm = cm15
            else:
                cm = cm13 or synthetic_gear_sources.get(str(pid_c)) or {}
            m0 = (cm.get("model_name") or "").lower()
            xet = (cm.get("xet_name") or "").lower()
            if xet and kom.get_entry(xet) is None:
                xet = ""
            if m0:
                existing_mesh_keys.add((c["hero_id"], c.get("equip_pos", ""), m0, xet))

        def _is_valid_2015_wearable(meta: dict[str, Any]) -> tuple[bool, int, str]:
            ut = meta.get("unit_type", "UT_NONE")
            if ut not in UNIT_TYPE_TO_HERO:
                return (False, 0, "")
            hid = UNIT_TYPE_TO_HERO[ut]
            eq = meta.get("equip_pos", "")
            cat_no = EQ_TO_2015_CAT.get(eq, 0)
            if not cat_no:
                return (False, 0, "")
            if not meta.get("is_fashion") and not eq.startswith("EP_AC_"):
                return (False, 0, "")
            m0 = meta.get("model_name", "")
            ic = meta.get("shop_image", "")
            if not m0 or not ic or kom.get_entry(m0) is None or kom.get_entry(ic) is None:
                return (False, 0, "")
            utype = meta.get("use_type", "")
            if cat_no in (12, 13, 14, 15, 16, 17) and utype != "UT_SKIN":
                return (False, 0, "")
            lm = m0.lower()
            inferred = next(
                (h for h, toks in HERO_PREFIX_TOKENS.items() if any(lm.startswith(t) for t in toks)),
                None,
            )
            # Recover hero-specific skinned costumes tagged UT_NONE in KOG Item.lua (e.g. Elesis Promotion sets)
            if inferred and hid == "all" and utype == "UT_SKIN":
                hid = inferred
            if inferred and hid != "all" and inferred != hid:
                return (False, 0, "")
            if hid == "all" and cat_no in (12, 13, 14, 15, 16, 17):
                return (False, 0, "")
            if hid == "eve" and eq == "EP_WEAPON_HAND":
                m1 = meta.get("model_name1", "")
                if not m1 or kom.get_entry(m1) is None:
                    alt_m1 = re.sub(r"_a(\.[xy])$", r"_b\1", m0, flags=re.I)
                    if alt_m1.lower() == m0.lower() or kom.get_entry(alt_m1) is None:
                        return (False, 0, "")
            if eq in SLOT_MESH_CONFLICT_TOKENS and any(tok in lm for tok in SLOT_MESH_CONFLICT_TOKENS[eq]):
                return (False, 0, "")
            if utype != "UT_SKIN":
                default_bone = SLOT_DEFAULT_ATTACH_BONE_2015.get(eq, HERO_DEFAULT_WEAPON_BONE.get(hid, "Dummy1_Rhand"))
                ab = meta.get("attach_bone", "") or default_bone
                if ab == "0":
                    ab = default_bone
                targets = ALL_HERO_IDS if hid == "all" else (hid,)
                if any(ab.lower() not in hero_bone_sets.get(th, set()) for th in targets):
                    return (False, 0, "")
            return (True, cat_no, hid)

        # Deduplicate 2015 single wearables strictly by (hero_id, equip_pos, model_name, xet_name)
        EXCLUDED_2015_BROKEN_IDS: set[int] = {180066, 90002180, 90002181}
        best_2015_by_mk: dict[tuple[str, str, str, str], tuple[int, int, int, str, dict[str, Any], str]] = {}
        for iid, meta in item_meta_2015.items():
            if iid in used_pids or iid in EXCLUDED_2015_BROKEN_IDS:
                continue
            ok, cat_no, hid = _is_valid_2015_wearable(meta)
            if not ok:
                continue
            raw_nm = _clean_text(meta.get("name", ""))
            is_translated_ib = False
            if _is_readable_english(raw_nm):
                if RENTAL_OR_JUNK_2015_RE.search(raw_nm):
                    continue
                nm = raw_nm
            else:
                loc_nm = _translate_kog_ib_name(raw_nm, hid, meta["equip_pos"])
                if not loc_nm or not _is_readable_english(loc_nm):
                    continue
                nm = loc_nm
                is_translated_ib = True
            m0 = meta["model_name"]
            xet = meta.get("xet_name", "")
            if xet and kom.get_entry(xet) is None:
                xet = ""
            mk = (hid, meta["equip_pos"], m0.lower(), xet.lower())
            if mk in existing_mesh_keys:
                continue
            gr = meta.get("grade", "IG_NORMAL")
            is_ib = bool(IB_2015_SERIES_RE.search(nm))
            score = (
                (80 if is_ib else 0)
                + (20 if not is_translated_ib else 0)
                + (40 if gr == "IG_UNIQUE" else 25 if gr == "IG_ELITE" else 10)
                + (15 if meta.get("has_attached_fx") or meta.get("can_hyper") else 0)
                + (10 if "(" not in nm else 0)
            )
            prev = best_2015_by_mk.get(mk)
            if prev is None or score > prev[0] or (score == prev[0] and iid < prev[1]):
                best_2015_by_mk[mk] = (score, iid, cat_no, hid, meta, nm)

        next_2015_pno = 1_500_000_000

        def _alloc_2015_pno(preferred_id: int) -> int:
            nonlocal next_2015_pno
            if preferred_id not in used_pnos:
                used_pnos.add(preferred_id)
                return preferred_id
            while next_2015_pno in used_pnos:
                next_2015_pno += 1
            pno = next_2015_pno
            used_pnos.add(pno)
            next_2015_pno += 1
            return pno

        added_2015_singles = 0
        for mk, (_score, iid, cat_no, hid, meta, nm) in sorted(best_2015_by_mk.items(), key=lambda kv: (kv[1][2], kv[1][3], kv[1][1])):
            gr = meta.get("grade", "IG_NORMAL")
            is_ib = bool(IB_2015_SERIES_RE.search(nm))
            base_price = SLOT_BASE_PRICE_2015.get(cat_no, 750)
            if is_ib or gr == "IG_UNIQUE":
                price = int(round(base_price * 1.45 / 10.0) * 10)
            elif gr == "IG_ELITE":
                price = int(round(base_price * 1.15 / 10.0) * 10)
            else:
                price = base_price
            pno = _alloc_2015_pno(iid)
            used_pids.add(iid)
            raw_desc = _clean_text(meta.get("desc", ""))
            clean_desc = raw_desc if _is_readable_english(raw_desc) else (
                f"Authentic 2015 Ice Burner relic ({nm}) recovered from KOG Elsword client archives."
                if is_ib
                else "Authentic 2015 Elsword costume recovered from client archives."
            )
            chosen_cands.append({
                "product_no": pno,
                "product_id": iid,
                "is_sale": True,
                "is_event": False,
                "is_show": True,
                "cash_inven_skip": False,
                "category_no": cat_no,
                "sale_price": price,
                "real_price": price,
                "period": 0,
                "quantity": 1,
                "enable_gift": True,
                "limit_level": 1,
                "name": nm,
                "desc": clean_desc,
                "shop_image": meta["shop_image"],
                "unit_type": next((ut_k for ut_k, hv in UNIT_TYPE_TO_HERO.items() if hv == hid), meta.get("unit_type", "UT_NONE")),
                "hero_id": hid,
                "equip_pos": meta["equip_pos"],
                "grade": "IG_UNIQUE" if is_ib else gr,
                "is_hot": is_ib and cat_no in (11, 14, 23),
                "is_new": True,
                "has_3d_mesh": True,
                "has_special_fx": bool(meta.get("has_attached_fx") or meta.get("can_hyper")),
                "package_items": [],
                "score": 310 if is_ib else 250,
            })
            added_2015_singles += 1

        # Recover 2015 4+ piece Costume Packages from PackageItemData.lua
        pkgs_2015 = _parse_package_item_data_lua(pkg_lua_2015)
        existing_pkg_keys: set[tuple[str, str]] = {
            (c["hero_id"], c["name"].lower()) for c in chosen_cands if c["category_no"] == 51
        }
        added_2015_pkgs = 0
        for pkg_id, comp_ids in sorted(pkgs_2015.items()):
            if pkg_id in used_pids:
                continue
            pmeta = item_meta_2015.get(pkg_id)
            if not pmeta:
                continue
            pnm = _clean_text(pmeta.get("name", ""))
            pic = pmeta.get("shop_image", "")
            if not _is_readable_english(pnm) or PKG_RENTAL_OR_JUNK_2015_RE.search(pnm):
                continue
            if not pic or kom.get_entry(pic) is None:
                continue
            valid_comps: list[dict[str, Any]] = []
            comp_heroes: set[str] = set()
            has_fx = False
            for cid in comp_ids:
                cm = item_meta.get(cid)
                if not cm:
                    continue
                ok_c, _c_cat, c_hid = _is_valid_2015_wearable(cm)
                if not ok_c:
                    continue
                cnm = _clean_text(cm.get("name", ""))
                if not _is_readable_english(cnm):
                    continue
                if c_hid != "all":
                    comp_heroes.add(c_hid)
                if cm.get("has_attached_fx") or cm.get("can_hyper"):
                    has_fx = True
                valid_comps.append({
                    "item_id": cid,
                    "name": cnm,
                    "equipPos": cm["equip_pos"],
                    "unitType": cm.get("unit_type", "UT_NONE"),
                    "heroId": c_hid,
                    "shop_image": cm["shop_image"],
                    "has3dMesh": True,
                })
            if len(valid_comps) < 4 or len(comp_heroes) != 1:
                continue
            pkg_hero = next(iter(comp_heroes))
            if (pkg_hero, pnm.lower()) in existing_pkg_keys:
                continue
            existing_pkg_keys.add((pkg_hero, pnm.lower()))
            pkg_ut = next((ut_k for ut_k, hv in UNIT_TYPE_TO_HERO.items() if hv == pkg_hero), "UT_NONE")
            pno = _alloc_2015_pno(pkg_id)
            used_pids.add(pkg_id)
            is_ib_pkg = bool(IB_2015_SERIES_RE.search(pnm))
            chosen_cands.append({
                "product_no": pno,
                "product_id": pkg_id,
                "is_sale": True,
                "is_event": False,
                "is_show": True,
                "cash_inven_skip": False,
                "category_no": 51,
                "sale_price": 2990 if is_ib_pkg else 2390,
                "real_price": 3590 if is_ib_pkg else 2990,
                "period": 0,
                "quantity": 1,
                "enable_gift": True,
                "limit_level": 1,
                "name": pnm,
                "desc": _clean_text(pmeta.get("desc", "")) or f"Complete {len(valid_comps)}-piece costume package recovered from 2015 Elsword archives.",
                "shop_image": pic,
                "unit_type": pkg_ut,
                "hero_id": pkg_hero,
                "equip_pos": "",
                "grade": "IG_UNIQUE" if is_ib_pkg else "IG_ELITE",
                "is_hot": is_ib_pkg,
                "is_new": True,
                "has_3d_mesh": True,
                "has_special_fx": has_fx,
                "package_items": [],
                "prebuilt_pkg_components": valid_comps,
                "score": 350 if is_ib_pkg else 300,
            })
            added_2015_pkgs += 1

        print(
            f"Recovered {added_2015_singles} new 2015 single wearables/IBs + "
            f"{added_2015_pkgs} new 2015 costume packages across all 8 heroes."
        )

    # Collect EVERY unique icon filename needed (products + package components) and decode in parallel!
    icons_dir = out_dir / "cashshop"
    icons_dir.mkdir(parents=True, exist_ok=True)
    needed_icon_names: dict[str, str] = {}

    def register_icon(shop_img: str) -> str:
        if not shop_img:
            return ""
        lk = shop_img.lower()
        if lk not in needed_icon_names:
            needed_icon_names[lk] = shop_img
        return _icon_rel_for_name(shop_img)

    for cand in chosen_cands:
        register_icon(cand["shop_image"])
        for comp in cand.get("prebuilt_pkg_components", []):
            register_icon(comp.get("shop_image", ""))
        for cid in cand.get("package_items", []):
            cm = item_meta.get(cid)
            if cm and cm.get("shop_image") and kom.get_entry(cm["shop_image"]) is not None:
                register_icon(cm["shop_image"])

    extracted_icons: dict[str, str] = {}

    def decode_and_write(item_pair: tuple[str, str]) -> tuple[str, str | None]:
        lk, orig_name = item_pair
        rel = _icon_rel_for_name(orig_name)
        out_path = out_dir / rel
        if out_path.exists() and out_path.stat().st_size > 64:
            return lk, rel
        png_bytes = _decode_kom_icon_to_png(kom, orig_name)
        if not png_bytes:
            return lk, None
        out_path.write_bytes(png_bytes)
        return lk, rel

    with ThreadPoolExecutor(max_workers=8) as pool:
        for lk, rel in pool.map(decode_and_write, needed_icon_names.items()):
            if rel:
                extracted_icons[lk] = rel

    # Materialize final product list
    selected_products: list[dict[str, Any]] = []
    by_hero_counts: dict[str, int] = {}
    by_hero_3d_counts: dict[str, int] = {}

    for cand in chosen_cands:
        icon_rel = extracted_icons.get(cand["shop_image"].lower())
        if not icon_rel:
            continue
        cat_no = cand["category_no"]
        main_tab, sub_label = CATEGORY_META[cat_no]
        if main_tab == "accessory":
            ep_label_map = {
                "EP_AC_BODY": "Back",
                "EP_AC_FACE1": "Head",
                "EP_AC_FACE2": "Face",
                "EP_AC_FACE3": "Face",
                "EP_AC_LEG": "Bottom Acc",
                "EP_AC_ARM": "Arm",
                "EP_AC_RING": "Ring",
                "EP_AC_NECKLESS": "Necklace",
                "EP_AC_WEAPON": "Support",
            }
            sub_label = ep_label_map.get(cand["equip_pos"], sub_label)

        pkg_details: list[dict[str, Any]] = []
        if cand.get("prebuilt_pkg_components"):
            for comp in cand["prebuilt_pkg_components"]:
                c_icon = extracted_icons.get(comp.get("shop_image", "").lower(), icon_rel)
                pkg_details.append({
                    "item_id": comp["item_id"],
                    "name": comp["name"],
                    "equipPos": comp["equipPos"],
                    "unitType": comp["unitType"],
                    "heroId": comp["heroId"],
                    "icon": c_icon,
                    "has3dMesh": True,
                })
        elif cand["package_items"]:
            for cid in cand["package_items"]:
                cm = item_meta.get(cid, {})
                cname = _clean_text(cm.get("name", "")) or f"Item #{cid}"
                c_ut = cm.get("unit_type", cand["unit_type"])
                c_hero = UNIT_TYPE_TO_HERO.get(c_ut, cand["hero_id"])
                c_img = cm.get("shop_image", "")
                c_icon = extracted_icons.get(c_img.lower(), icon_rel) if c_img else icon_rel
                pkg_details.append({
                    "item_id": cid,
                    "name": cname,
                    "equipPos": cm.get("equip_pos", ""),
                    "unitType": c_ut,
                    "heroId": c_hero,
                    "icon": c_icon,
                    "has3dMesh": _item_has_kom_visual(kom, cm),
                })

        default_desc = cand["desc"] or (
            f"Authentic Elsword {sub_label} item from the Elrios Cash Shop."
            if not pkg_details
            else f"Complete bundle containing {len(pkg_details)} authentic Elsword items."
        )

        hero_id = cand["hero_id"]
        by_hero_counts[hero_id] = by_hero_counts.get(hero_id, 0) + 1
        if cand["has_3d_mesh"]:
            by_hero_3d_counts[hero_id] = by_hero_3d_counts.get(hero_id, 0) + 1

        selected_products.append({
            "productNo": cand["product_no"],
            "productId": cand["product_id"],
            "name": cand["name"],
            "description": default_desc,
            "categoryNo": cat_no,
            "categoryLabel": sub_label,
            "mainTab": main_tab,
            "salePrice": cand["sale_price"],
            "realPrice": cand["real_price"],
            "period": cand["period"],
            "quantity": cand["quantity"],
            "isSale": cand["is_sale"],
            "isHot": cand["is_hot"],
            "isNew": cand["is_new"],
            "enableGift": cand["enable_gift"],
            "limitLevel": cand["limit_level"],
            "unitType": cand["unit_type"],
            "heroId": hero_id,
            "equipPos": cand["equip_pos"],
            "grade": cand["grade"],
            "has3dMesh": cand["has_3d_mesh"],
            "hasSpecialFx": cand["has_special_fx"],
            "icon": icon_rel,
            "sourceImage": cand["shop_image"],
            "packageItems": pkg_details,
        })

    # Replace partial/non-3D legacy summon stubs with ALL 54 authentic 3D Pets + 5 authentic 3D Riding Mounts
    # from companions_manifest.json so every single companion in the Item Mall is a real, summonable 3D premium item!
    companions_manifest_path = out_dir / "companions_manifest.json"
    if companions_manifest_path.exists():
        comp_data = json.loads(companions_manifest_path.read_text(encoding="utf-8"))
        # Remove stale/non-3D summon entries and update universal counts
        removed_summons = [p for p in selected_products if p["mainTab"] == "summon"]
        selected_products = [p for p in selected_products if p["mainTab"] != "summon"]
        for rp in removed_summons:
            h = rp["heroId"]
            by_hero_counts[h] = max(0, by_hero_counts.get(h, 0) - 1)
            if rp.get("has3dMesh"):
                by_hero_3d_counts[h] = max(0, by_hero_3d_counts.get(h, 0) - 1)

        used_pnos = {p["productNo"] for p in selected_products}
        next_comp_pno = 590_000

        def _alloc_companion_pno(item_ids: list[int]) -> tuple[int, int]:
            nonlocal next_comp_pno
            for iid in item_ids:
                if iid not in used_pnos:
                    used_pnos.add(iid)
                    return iid, iid
            while next_comp_pno in used_pnos:
                next_comp_pno += 1
            pno = next_comp_pno
            used_pnos.add(pno)
            next_comp_pno += 1
            return pno, (item_ids[0] if item_ids else pno)

        def _pet_tier_and_category(pet: dict[str, Any]) -> tuple[str, str, int, str]:
            fam = (pet.get("family") or "").lower()
            pid = (pet.get("id") or "").lower()
            if fam in ("nine-tails", "dragon", "spirit"):
                cat = "Mythic"
            elif fam in ("arcane", "forest", "nasod"):
                cat = "Arcane"
            elif fam == "seasonal":
                cat = "Event"
            else:
                cat = "Mascots"

            if fam in ("nine-tails", "dragon", "spirit") or "ancient" in pid or "death_scythe" in pid:
                return "ssr", "IG_UNIQUE", 3800, cat
            if fam in ("arcane", "martial", "nasod", "forest"):
                return "sr", "IG_ELITE", 2400, cat
            return "r", "IG_RARE", 1500, cat

        for mount in comp_data.get("mounts", []):
            pno, pid = _alloc_companion_pno(list(mount.get("itemIds") or []))
            selected_products.append({
                "productNo": pno,
                "productId": pid,
                "name": mount["name"],
                "description": mount.get("description") or f"Premium 3D Riding Mount ({mount['subtitle']}).",
                "categoryNo": 63,
                "categoryLabel": "Mounts",
                "mainTab": "summon",
                "salePrice": 4800,
                "realPrice": 4800,
                "period": 0,
                "quantity": 1,
                "isSale": True,
                "isHot": False,
                "isNew": True,
                "enableGift": True,
                "limitLevel": 1,
                "unitType": "UT_NONE",
                "heroId": "all",
                "equipPos": "",
                "grade": "IG_UNIQUE",
                "has3dMesh": True,
                "hasSpecialFx": False,
                "icon": mount["iconPath"],
                "sourceImage": mount["iconPath"],
                "companionKind": "mount",
                "companionId": mount["id"],
                "companionCategory": "Mounts",
                "packageItems": [],
            })
            by_hero_counts["all"] = by_hero_counts.get("all", 0) + 1
            by_hero_3d_counts["all"] = by_hero_3d_counts.get("all", 0) + 1

        for pet in comp_data.get("pets", []):
            pno, pid = _alloc_companion_pno(list(pet.get("itemIds") or []))
            _tier, grade, price, comp_cat = _pet_tier_and_category(pet)
            move_label = "Flying" if pet.get("isFlying") else "Ground"
            selected_products.append({
                "productNo": pno,
                "productId": pid,
                "name": pet["name"],
                "description": f"Premium 3D {comp_cat} Pet Companion ({pet['family']} · {move_label}). Permanently unlocks in your Companions Gallery (U).",
                "categoryNo": 61,
                "categoryLabel": "Pets",
                "mainTab": "summon",
                "salePrice": price,
                "realPrice": price,
                "period": 0,
                "quantity": 1,
                "isSale": True,
                "isHot": False,
                "isNew": False,
                "enableGift": True,
                "limitLevel": 1,
                "unitType": "UT_NONE",
                "heroId": "all",
                "equipPos": "",
                "grade": grade,
                "has3dMesh": True,
                "hasSpecialFx": False,
                "icon": pet["iconPath"],
                "sourceImage": pet["iconPath"],
                "companionKind": "pet",
                "companionId": pet["id"],
                "companionCategory": comp_cat,
                "packageItems": [],
            })
            by_hero_counts["all"] = by_hero_counts.get("all", 0) + 1
            by_hero_3d_counts["all"] = by_hero_3d_counts.get("all", 0) + 1

    # Ensure every single hero has featured Hot picks so every hero's Hot tab is rich on first open
    for hero_id in (*ALL_HERO_IDS, "all"):
        hero_hot = sum(1 for p in selected_products if p["heroId"] == hero_id and p["isHot"])
        if hero_hot < 10:
            for p in selected_products:
                if p["heroId"] == hero_id and not p["isHot"] and p["has3dMesh"]:
                    p["isHot"] = True
                    hero_hot += 1
                    if hero_hot >= 12:
                        break

    manifest = {
        "schema_version": 2,
        "default_kching_balance": 100_000,
        "total_production_products": len(raw_products),
        "total_production_packages": len(packages_map),
        "total_lua_prices": len(lua_prices),
        "product_count": len(selected_products),
        "icon_count": len(extracted_icons),
        "by_hero_counts": dict(sorted(by_hero_counts.items())),
        "by_hero_3d_counts": dict(sorted(by_hero_3d_counts.items())),
        "synthetic_gear_sources": synthetic_gear_sources,
        "products": selected_products,
    }
    manifest_bytes = (json.dumps(manifest, separators=(",", ":")) + "\n").encode("utf-8")
    manifest_path = out_dir / "cashshop_manifest.json"
    manifest_path.write_bytes(manifest_bytes)
    print(
        f"Wrote {manifest_path} ({len(selected_products)} authentic items across ALL 8 heroes + universal, "
        f"{len(extracted_icons)} real KOM icons, {len(manifest_bytes)/1024:.0f} KB) | "
        f"by_hero={dict(sorted(by_hero_counts.items()))}"
    )
    return {
        "manifest": manifest,
        "bytes": len(manifest_bytes),
        "sha256": _sha256_bytes(manifest_bytes),
    }


if __name__ == "__main__":
    kom_dir = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data")
    kom_dir_2015 = pathlib.Path(r"C:\Users\media\OneDrive\Desktop\2015\Elsword-V5.0318.6_3\client\data")
    elsword_root = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\Elsword")
    elsword_root_2015 = pathlib.Path(
        r"C:\Users\media\OneDrive\Desktop\2015\Elsword-V5.0318.6_3\JP_TW_EU_CN_US\Trunk\KncWX2Server"
    )
    rust_root = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\elsword-rust")
    out_dir = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    kom_dirs = [kom_dir] + ([kom_dir_2015] if kom_dir_2015.exists() else [])
    idx = KomIndex(kom_dirs)
    extract_cashshop_catalog_and_icons(
        idx,
        elsword_root,
        rust_root,
        out_dir,
        elsword_root_2015=elsword_root_2015 if elsword_root_2015.exists() else None,
    )

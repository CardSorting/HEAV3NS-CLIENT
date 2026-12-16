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

import hashlib
import io
import json
import pathlib
import re
from typing import Any

from PIL import Image

from directx_x import parse_directx_x
from glb_writer import export_skinned_character_glb
from kom import KomIndex
from ksm import KsmFile, parse_ksm
from ui_extractor import parse_tet_rects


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
        "paths": ["Sakra Devanam", "Yama Raja", "Asura"],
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
        "paths": ["Grand Master", "Blazing Heart", "Crimson Avenger"],
        "summary": "Elsword's older sister and legendary Red-Haired Knight mastering Chivalry Gale & Annihilation claymore arts.",
        "bgTex": "DLG_Background_ELESIS.tga",
        "btnTex": ("DLG_Character_Create_Texture_01.TGA", "DLG_Character_Create_Texture_01.TET", "BT_CREATE_ELESIS", "BT_CREATE_ELESIS_Over"),
        "playableInField": False,
    },
]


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
    use_re = re.compile(r'm_UseType\s*=\s*USE_TYPE\["([^"]+)"\]')
    att_re = re.compile(r'm_AttachFrameName\s*=\s*"([^"]+)"')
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
        um = use_re.search(blk)
        am = att_re.search(blk)
        out[iid] = {
            "model": mm.group(1).strip(),
            "use_type": um.group(1).strip() if um else "UT_SKIN",
            "attach_bone": am.group(1).strip() if am else "Dummy1_Rhand",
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
    lobby_dir.mkdir(parents=True, exist_ok=True)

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
            tet_cache[lk] = parse_tet_rects(raw) if raw else {}
        return tet_cache[lk]

    characters_out: list[dict[str, Any]] = []
    glb_count = 0

    for spec in CHARACTER_ROSTER:
        cid = spec["id"]
        ut = templets.get(spec["unitClassKey"], {})
        motion_file = ut.get("lobby_motion", "")
        raw_ksm = kom.read_bytes(motion_file) if motion_file else None

        # Extract character backdrop & create-button portrait sprites
        bg_rel = ""
        if _save_png(kom, spec["bgTex"], lobby_dir / f"bg_{cid}.png"):
            bg_rel = f"lobby/bg_{cid}.png"

        btn_tex, btn_tet, key_norm, key_over = spec["btnTex"]
        rects = get_tet(btn_tet)
        btn_rel = ""
        btn_over_rel = ""
        if key_norm in rects and _save_png(kom, btn_tex, lobby_dir / f"btn_{cid}.png", rects[key_norm]):
            btn_rel = f"lobby/btn_{cid}.png"
        if key_over in rects and _save_png(kom, btn_tex, lobby_dir / f"btn_{cid}_over.png", rects[key_over]):
            btn_over_rel = f"lobby/btn_{cid}_over.png"

        # Export complete 3D animated Lobby GLB for this character
        glb_rel = ""
        glb_bytes = 0
        glb_sha = ""
        wait_clip_name = ""
        ready_clip_name = ""
        bones_count = 0

        if raw_ksm:
            ksm_full = parse_ksm(raw_ksm)
            bones_count = len(ksm_full.bones)
            ksm_trim, wait_clip_name, ready_clip_name = _pick_lobby_clips(ksm_full)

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

            if skin_parts:
                glb = export_skinned_character_glb(
                    ksm_trim,
                    skin_parts,
                    weapon_parts,
                    kom.read_bytes,
                    scale_factor=0.01,
                )
                glb_path = lobby_dir / f"char_{cid}.glb"
                glb_path.write_bytes(glb)
                glb_rel = f"lobby/char_{cid}.glb"
                glb_bytes = len(glb)
                glb_sha = _sha256_bytes(glb)
                glb_count += 1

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
                "summary": spec["summary"],
                "playableInField": spec["playableInField"],
                "lobbyGlb": glb_rel,
                "lobbyGlbBytes": glb_bytes,
                "lobbyGlbSha256": glb_sha,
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
    return manifest


if __name__ == "__main__":
    kom_dir = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data")
    elsword_root = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\Elsword")
    out_dir = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    idx = KomIndex(kom_dir)
    extract_lobby_assets(idx, elsword_root, out_dir)

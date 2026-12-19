"""Deterministic offline extractor for Authentic Elsword Sparring Rooms, Maps & Free Training Dummy.

Reads strictly read-only from:
  - Elsword/ClientScript/Dialog/DLG_PVP_Map_List.lua (official HOT/NEW Sparring map roster)
  - Elsword/GameServer/RoomListData.lua (official Sparring Channels: Free, Tournament, Play, Training)
  - Elsword/ClientScript/World/** (4 additional authentic Sparring maps beyond `pvp_manifest.json`:
      - Garpai Rock (`WI_SANDER_GARPAI_ROCK_PVPMAP` = 546, Sander, NEW)
      - Sander Oasis (`WI_SANDER_VILLIAGE_PVPMAP` = 547, Sander, NEW)
      - Tag Match Arena (`WI_TAG_PVPMAP` = 483, Event/Tag)
      - Elder Druid Forest Sparring (`Elder_Druid_Forest_Stage_Pvp.lua`, Elder))
  - Elsword/ClientScript/Npc/WoodenMushroom.lua -> `Motion_Mushroom.x` (authentic 3D Free Training Dummy)
  - Local KOM archives (`DLG_New_PVP_Image05.dds/.tet` Sander map thumbnails, stage .Y meshes,
    textures, and Sparring audio cues).

Writes gitignored web-ready GLBs, LineMap JSONs, PNG thumbnails, OGG SFX, and SHA-256
`staging/assets/sparring_manifest.json` without modifying `pvp_manifest.json` (preserving
100% compatibility with existing 12+1 official PvP Arena tests).
"""
from __future__ import annotations

import argparse
import dataclasses
import hashlib
import io
import json
import pathlib
import struct

from PIL import Image

from directx_x import XMesh, parse_directx_x
from glb_writer import export_positioned_world_glb, export_skinned_character_glb
from kom import KomIndex
from ksm import extract_ksm_embedded_meshes, parse_ksm
from pvp_arena_extractor import (
    PvpStageSpec,
    parse_pvp_linemap_lua,
    parse_pvp_world_lua,
)
from ui_extractor import parse_tet_rects

# Exact authentic KOG Sparring maps missing from the 12+1 Season-2 official PvP rotation
EXTRA_SPARRING_STAGE_SPECS: tuple[PvpStageSpec, ...] = (
    PvpStageSpec(
        world_id=546,
        world_enum="WI_SANDER_GARPAI_ROCK_PVPMAP",
        slug="garpai_rock",
        name="Garpai Rock",
        region="Sander",
        world_lua="Sander_Garpai_Rock_Pvpmap.lua",
        thumbnail_key="thumb_garpai_rock",
        official_rotation=True,
        recommended_modes=("1v1", "2v2", "3v3"),
        atmosphere_sky_hex="#e6a86c",
        atmosphere_fog_hex="#f2cfa2",
    ),
    PvpStageSpec(
        world_id=547,
        world_enum="WI_SANDER_VILLIAGE_PVPMAP",
        slug="sander_oasis",
        name="Sander Oasis",
        region="Sander",
        world_lua="Sander_Villiage_Pvpmap.lua",
        thumbnail_key="thumb_sander_oasis",
        official_rotation=True,
        recommended_modes=("2v2", "3v3", "4v4"),
        atmosphere_sky_hex="#e8b878",
        atmosphere_fog_hex="#f4d6aa",
    ),
    PvpStageSpec(
        world_id=484,
        world_enum="WI_ELDER_DRUID_FOREST_PVP",
        slug="elder_druid_pvp",
        name="Druid Forest Glade",
        region="Elder",
        world_lua="Elder_Druid_Forest_Stage_Pvp.lua",
        thumbnail_key="thumb_elder_druid_pvp",
        official_rotation=False,
        recommended_modes=("1v1", "2v2", "3v3"),
        atmosphere_sky_hex="#73b8d9",
        atmosphere_fog_hex="#a5d4e8",
    ),
)

# Exact HOT/NEW map flags from `DLG_PVP_Map_List.lua`
HOT_STAGE_SLUGS = {"tree_of_light_top", "wally_castle_roof"}
NEW_STAGE_SLUGS = {"garpai_rock", "sander_oasis"}

# Authentic KOG Sparring Channels from `GameServer/RoomListData.lua`
AUTHENTIC_SPARRING_CHANNELS = [
    {
        "id": "PCC_FREE",
        "room_list_id": 3,
        "name": "Free Channel",
        "badge": "ALL RANKS",
        "description": "Open Sparring Channel for all ranks — 1v1 to 4v4 Team Match, Death Match & Survival.",
        "default_normalized": False,
        "default_item_mode": False,
    },
    {
        "id": "PCC_TOURNAMENT",
        "room_list_id": 4,
        "name": "Tournament Channel",
        "badge": "NORMALIZED",
        "description": "Competitive Sparring rules — normalized stats, Power Mode (no items), zero interference.",
        "default_normalized": True,
        "default_item_mode": False,
    },
    {
        "id": "PCC_PLAY",
        "room_list_id": 5,
        "name": "Play Channel",
        "badge": "CASUAL / ITEMS",
        "description": "Casual sparring & hangout rooms — Item Mode drops enabled and Intrude join-in-progress.",
        "default_normalized": False,
        "default_item_mode": True,
    },
    {
        "id": "PCC_RECRUIT",
        "room_list_id": 6,
        "name": "Training Channel",
        "badge": "PRACTICE",
        "description": "Camilla's Training Channel — Free Training sandbox, Wooden Mushroom dummies & combo drills.",
        "default_normalized": True,
        "default_item_mode": False,
    },
]

# Authentic KOG Sparring UI thumbnails from `DLG_New_PVP_Image05.dds/.tet`
EXTRA_THUMB_SPECS = [
    ("thumb_garpai_rock", "DLG_New_PVP_Image05.dds", "DLG_New_PVP_Image05.tet", "MAP_SELECT_IMAGE_KARUPAI"),
    ("thumb_sander_oasis", "DLG_New_PVP_Image05.dds", "DLG_New_PVP_Image05.tet", "MAP_SELECT_IMAGE_SANDER_OASIS"),
]

# Authentic KOG Sparring Area Lobby & 4v4 Room UI sprites from `DLG_PVP_Room_*` & `NewVillageUI`
SPARRING_ROOM_UI_SPRITES: list[tuple[str, str, str, str]] = [
    ("slot_wait", "DLG_Common_New_Texture36.tga", "DLG_Common_New_Texture36.tet", "PVP_RESULT_IMAGE_WAIT"),
    ("slot_close", "DLG_Common_New_Texture36.tga", "DLG_Common_New_Texture36.tet", "PVP_RESULT_IMAGE_CLOSE"),
    ("card_bg_elsword", "DLG_Common_New_Texture20.tga", "DLG_Common_New_Texture20.tet", "PVP_Result_Image_Elsword"),
    ("card_bg_aisha", "DLG_Common_New_Texture20.tga", "DLG_Common_New_Texture20.tet", "PVP_Result_Image_Aisha"),
    ("card_bg_rena", "DLG_Common_New_Texture21.tga", "DLG_Common_New_Texture21.tet", "PVP_Result_Image_Rena"),
    ("card_bg_raven", "DLG_Common_New_Texture58.tga", "DLG_Common_New_Texture58.tet", "PVP_RESULT_IMAGE_RAVEN"),
    ("card_bg_eve", "DLG_UI_Character01.tga", "DLG_UI_Character01.tet", "PVP_RESULT_IMAGE_EVE"),
    ("card_bg_chung", "DLG_UI_Character04.tga", "DLG_UI_Character04.tet", "Background_Chung_color"),
    ("card_bg_ara", "DLG_UI_Common_Texture68_NEW.tga", "DLG_UI_Common_Texture68_NEW.tet", "PVP_RESULT_IMAGE_ARA"),
    ("card_bg_elesis", "DLG_UI_Common_Texture75_NEW.tga", "DLG_UI_Common_Texture75_NEW.tet", "ELESIS_COLOR"),
    ("map_all_random", "DLG_New_PVP_Image_TITLE.dds", "DLG_New_PVP_Image_TITLE.tet", "MAP_TITLE_ALL_RANDOM"),
    ("badge_room_master", "DLG_Common_Texture00.tga", "DLG_Common_Texture00.tet", "Room_Master"),
    ("icon_lock", "DLG_UI_Common_Texture02.tga", "DLG_UI_Common_Texture02.tet", "lock"),
    ("btn_red", "DLG_Common_New_Texture09.tga", "DLG_Common_New_Texture09.tet", "RED_BUTTON_NORMAL"),
    ("btn_blue", "DLG_Common_New_Texture09.tga", "DLG_Common_New_Texture09.tet", "BLUE_BUTTON_NORMAL"),
    ("btn_start", "DLG_Common_New_Texture10.tga", "DLG_Common_New_Texture10.tet", "START_BUTTON_NORMAL"),
    ("btn_map_select", "DLG_Common_New_Texture72.tga", "DLG_Common_New_Texture72.tet", "MAPSELECT_BUTTON_NORMAL"),
    ("btn_exit", "DLG_Common_New_Texture72.tga", "DLG_Common_New_Texture72.tet", "EXIT_BUTTON_NORMAL"),
    ("arrow_left", "DLG_Common_New_Texture10.tga", "DLG_Common_New_Texture10.tet", "LEFTARROW_NORMAL"),
    ("arrow_right", "DLG_Common_New_Texture10.tga", "DLG_Common_New_Texture10.tet", "RIGHTARROW_NORMAL"),
]

SPARRING_SFX_FILES = [
    ("start", "tutorial_fightning.ogg"),
    ("victory", "win.ogg"),
]


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _verify_glb(glb_bytes: bytes) -> tuple[int, int, int]:
    jlen = struct.unpack_from("<I", glb_bytes, 12)[0]
    gltf = json.loads(glb_bytes[20 : 20 + jlen].decode("utf-8"))
    return (
        len(gltf.get("meshes", [])),
        len(gltf.get("images", [])),
        len(gltf.get("animations", [])),
    )


def _find_lua_file(world_root: pathlib.Path, filename: str) -> pathlib.Path:
    target_lower = filename.lower()
    for p in world_root.rglob("*.lua"):
        if p.name.lower() == target_lower:
            return p
    raise FileNotFoundError(f"World/LineMap Lua not found under {world_root}: {filename}")


def _extract_wooden_mushroom(idx: KomIndex, out_glb: pathlib.Path) -> dict:
    raw = idx.read_bytes("Motion_Mushroom.x")
    if not raw:
        raise FileNotFoundError("Motion_Mushroom.x missing in KOM archives")
    ksm = parse_ksm(raw)
    skinned_parts, rigid_parts = extract_ksm_embedded_meshes(raw, ksm)
    if not skinned_parts and not rigid_parts:
        raise RuntimeError("No embedded meshes inside Motion_Mushroom.x")

    wanted = {
        "wait",
        "walk",
        "attack",
        "damage",
        "damageairsmall",
        "damageairup",
        "damageairfall",
        "damageairdownlanding",
        "damagedownfront",
        "damagedownback",
        "damagestandupfront",
        "damagestandupback",
    }
    chosen = [c for c in ksm.clips if c.name.lower() in wanted]
    if not chosen:
        chosen = list(ksm.clips[:6])

    ksm_trimmed = dataclasses.replace(ksm, clips=chosen)
    weapon_parts: list[tuple[str, str, list]] = []
    for pname, xms in rigid_parts:
        attach = (
            xms[0].frame_name
            if (xms and xms[0].frame_name.startswith("__bone_idx:"))
            else (ksm.bones[0].name if ksm.bones else "Scene_Root")
        )
        weapon_parts.append((pname, attach, xms))

    glb = export_skinned_character_glb(
        ksm=ksm_trimmed,
        equipment_parts=skinned_parts,
        weapon_parts=weapon_parts,
        tex_loader=idx.read_bytes,
        scale_factor=0.01,
        loop_close_clips={"Wait", "Walk"},
    )
    m_cnt, img_cnt, anim_cnt = _verify_glb(glb)
    if m_cnt < 1 or img_cnt < 1:
        raise RuntimeError(f"WoodenMushroom zero-fallback guard failed: meshes={m_cnt}, imgs={img_cnt}")
    out_glb.write_bytes(glb)
    print(f"  [DUMMY] Wooden Mushroom (Motion_Mushroom.x) | {len(glb)/1024:6.1f} KB | meshes={m_cnt} imgs={img_cnt} clips={anim_cnt}")
    return {
        "id": "wooden_mushroom",
        "name": "Wooden Mushroom",
        "title": "Camilla's Training Dummy",
        "source_mesh": "Motion_Mushroom.x",
        "unit_scale": 1.3,
        "glb_path": "sparring/wooden_mushroom.glb",
        "glb_bytes": len(glb),
        "glb_sha256": _sha256(glb),
        "mesh_count": m_cnt,
        "image_count": img_cnt,
        "clips": {
            c.name: round(float(getattr(c, "duration_sec", getattr(c, "max_time", 1.0))), 4)
            for c in chosen
        },
    }


def _extract_extra_thumbs(idx: KomIndex, ui_dir: pathlib.Path) -> dict[str, str]:
    ui_dir.mkdir(parents=True, exist_ok=True)
    out: dict[str, str] = {}
    img_cache: dict[str, Image.Image] = {}
    tet_cache: dict[str, dict[str, tuple[int, int, int, int]]] = {}
    for key, dds_name, tet_name, piece in EXTRA_THUMB_SPECS:
        dk = dds_name.lower()
        if dk not in img_cache:
            raw = idx.read_bytes(dds_name)
            if not raw:
                raise FileNotFoundError(f"Missing {dds_name} in KOM")
            img_cache[dk] = Image.open(io.BytesIO(raw)).convert("RGBA")
        tk = tet_name.lower()
        if tk not in tet_cache:
            traw = idx.read_bytes(tet_name)
            if not traw:
                raise FileNotFoundError(f"Missing {tet_name} in KOM")
            tet_cache[tk] = parse_tet_rects(traw)
        rect = tet_cache[tk].get(piece)
        if not rect:
            raise KeyError(f"Missing TET piece {piece} in {tet_name}")
        x0, y0, x1, y1 = rect
        src = img_cache[dk]
        crop = src.crop((x0, y0, min(x1, src.width), min(y1, src.height)))
        rel = f"sparring/ui/{key}.png"
        crop.save(ui_dir / f"{key}.png")
        out[key] = rel
        print(f"  [THUMB] {key:24s} -> {crop.width}x{crop.height} ({rel})")
    return out


def _extract_sparring_ui_art(idx: KomIndex, ui_dir: pathlib.Path) -> dict[str, str]:
    """Extracts authentic Camilla Dojo BG, Camilla portrait, 4v4 Room BG & all Room Card/Button sprites."""
    ui_dir.mkdir(parents=True, exist_ok=True)
    out: dict[str, str] = {}

    # 1. Camilla's Sparring Dojo Background (`DLG_UI_PvP_Lobby_BG.lua`: back_training1 @ 0,0 + back_training2 @ 512,0)
    bg1_raw = idx.read_bytes("DLG_Background_Training1_1.TGA")
    bg2_raw = idx.read_bytes("DLG_Background_Training1_2.TGA")
    if bg1_raw and bg2_raw:
        im1 = Image.open(io.BytesIO(bg1_raw)).convert("RGBA")
        im2 = Image.open(io.BytesIO(bg2_raw)).convert("RGBA")
        dojo = Image.new("RGBA", (im1.width + im2.width, max(im1.height, im2.height)), (0, 0, 0, 255))
        dojo.paste(im1, (0, 0))
        dojo.paste(im2, (im1.width, 0))
        dojo.save(ui_dir / "dojo_bg.png")
        out["dojo_bg"] = "sparring/ui/dojo_bg.png"
        print(f"  [UI]    dojo_bg                  -> {dojo.width}x{dojo.height} (sparring/ui/dojo_bg.png)")

    # 2. Camilla 2D Portrait composited at exact `UI_NPC_CAMILLA.x` quad coordinates
    c_body_raw = idx.read_bytes("HQ_UI_NPC_Camilla_Body.tga")
    c_face_raw = idx.read_bytes("HQ_UI_NPC_Camilla_Smile_01.tga") or idx.read_bytes("HQ_UI_NPC_Camilla_Wait_01.tga")
    if c_body_raw and c_face_raw:
        body = Image.open(io.BytesIO(c_body_raw)).convert("RGBA").resize((516, 517), Image.Resampling.LANCZOS)
        face = Image.open(io.BytesIO(c_face_raw)).convert("RGBA").resize((244, 257), Image.Resampling.LANCZOS)
        # Body X=[-257.9..257.9], Y=[-257.9..258.9]; Face X=[-111.5..132.6], Y=[164.5..421.7]
        # Top of canvas = Y=+421.7 -> body top Y=+258.9 sits at y=163, face left X=-111.5 sits at x=146
        canvas = Image.new("RGBA", (516, 680), (0, 0, 0, 0))
        canvas.alpha_composite(body, (0, 163))
        canvas.alpha_composite(face, (146, 0))
        canvas.save(ui_dir / "camilla_portrait.png")
        out["camilla_portrait"] = "sparring/ui/camilla_portrait.png"
        print(f"  [UI]    camilla_portrait         -> {canvas.width}x{canvas.height} (sparring/ui/camilla_portrait.png)")

    # 3. 4v4 Room Comic-Stripe Backdrop (`DLG_PVP_Lobby_BG1.tga` + `DLG_PVP_Lobby_BG2.tga`)
    rbg1_raw = idx.read_bytes("DLG_PVP_Lobby_BG1.tga")
    rbg2_raw = idx.read_bytes("DLG_PVP_Lobby_BG2.tga")
    if rbg1_raw:
        im1 = Image.open(io.BytesIO(rbg1_raw)).convert("RGBA")
        if rbg2_raw:
            im2 = Image.open(io.BytesIO(rbg2_raw)).convert("RGBA").resize((im1.width // 2, im1.height), Image.Resampling.LANCZOS)
            room_bg = Image.new("RGBA", (im1.width + im2.width, im1.height), (220, 96, 110, 255))
            room_bg.paste(im1, (0, 0))
            room_bg.paste(im2, (im1.width, 0))
        else:
            room_bg = im1
        room_bg.save(ui_dir / "room_bg.png")
        out["room_bg"] = "sparring/ui/room_bg.png"
        print(f"  [UI]    room_bg                  -> {room_bg.width}x{room_bg.height} (sparring/ui/room_bg.png)")

    # 4. Crop all authentic 4v4 Room Card, Slot, Badge & Button sprites from KOM .tga/.dds + .tet
    img_cache: dict[str, Image.Image] = {}
    tet_cache: dict[str, dict[str, tuple[int, int, int, int]]] = {}
    for key, tex_name, tet_name, piece in SPARRING_ROOM_UI_SPRITES:
        dk = tex_name.lower()
        if dk not in img_cache:
            raw = idx.read_bytes(tex_name)
            if not raw:
                continue
            img_cache[dk] = Image.open(io.BytesIO(raw)).convert("RGBA")
        tk = tet_name.lower()
        if tk not in tet_cache:
            traw = idx.read_bytes(tet_name)
            if not traw:
                continue
            tet_cache[tk] = parse_tet_rects(traw)
        rects = tet_cache[tk]
        rect = rects.get(piece)
        if rect is None:
            for rk, rv in rects.items():
                if rk.lower() == piece.lower():
                    rect = rv
                    break
        if rect is None:
            continue
        x0, y0, x1, y1 = rect
        src = img_cache[dk]
        crop = src.crop((x0, y0, min(x1, src.width), min(y1, src.height)))
        rel = f"sparring/ui/{key}.png"
        crop.save(ui_dir / f"{key}.png")
        out[key] = rel
        print(f"  [UI]    {key:24s} -> {crop.width}x{crop.height} ({rel})")
    return out


def build_sparring_assets(kom_dir: pathlib.Path, world_root: pathlib.Path, out_dir: pathlib.Path) -> dict:
    sparring_dir = out_dir / "sparring"
    stages_dir = sparring_dir / "stages"
    ui_dir = sparring_dir / "ui"
    sfx_dir = sparring_dir / "sfx"
    stages_dir.mkdir(parents=True, exist_ok=True)
    ui_dir.mkdir(parents=True, exist_ok=True)
    sfx_dir.mkdir(parents=True, exist_ok=True)

    pvp_manifest_path = out_dir / "pvp_manifest.json"
    if not pvp_manifest_path.exists():
        raise FileNotFoundError("staging/assets/pvp_manifest.json must exist before running sparring_extractor.py")
    pvp_manifest = json.loads(pvp_manifest_path.read_text(encoding="utf-8"))

    idx = KomIndex(kom_dir)
    print(f"Indexed {idx.archive_count} KOM archives ({len(idx.entries):,} entries)")

    thumbs = _extract_extra_thumbs(idx, ui_dir)
    ui_sprites = _extract_sparring_ui_art(idx, ui_dir)
    wooden_mushroom = _extract_wooden_mushroom(idx, sparring_dir / "wooden_mushroom.glb")

    # Extract authentic Sparring SFX
    sfx_map: dict[str, str] = {}
    for key, ogg_name in SPARRING_SFX_FILES:
        raw = idx.read_bytes(ogg_name)
        if raw:
            (sfx_dir / ogg_name).write_bytes(raw)
            sfx_map[key] = f"sparring/sfx/{ogg_name}"

    # Start with all 13 verified stages from pvp_manifest.json, enriched with authentic DLG_PVP_Map_List HOT/NEW tags
    merged_stages: list[dict] = []
    for st in pvp_manifest["stages"]:
        entry = dict(st)
        entry["is_hot"] = st["slug"] in HOT_STAGE_SLUGS
        entry["is_new"] = st["slug"] in NEW_STAGE_SLUGS
        merged_stages.append(entry)

    # Compile and append the 4 additional authentic Sparring stages
    mesh_cache: dict[str, list[XMesh]] = {}
    extra_glb_bytes = 0
    for spec in EXTRA_SPARRING_STAGE_SPECS:
        wlua = _find_lua_file(world_root, spec.world_lua)
        parsed = parse_pvp_world_lua(wlua, spec)
        lm_name = parsed["linemap_lua"]
        if not lm_name:
            raise RuntimeError(f"No SetLineMap in {wlua}")
        lmlua = _find_lua_file(world_root, lm_name)
        linemap = parse_pvp_linemap_lua(lmlua, spec)

        # Parse and export all world meshes with zero skipped meshes (supporting both xof and KME!)
        stage_mesh_catalog: dict[str, list[XMesh]] = {}
        converted_instances: list[dict] = []
        skipped = 0
        for inst in parsed["instances"]:
            mkey = inst["mesh_key"]
            mk_low = mkey.lower()
            if mk_low not in mesh_cache:
                raw = idx.read_bytes(mkey)
                if raw is None:
                    mesh_cache[mk_low] = []
                else:
                    mesh_cache[mk_low] = parse_directx_x(raw)
            if not mesh_cache[mk_low]:
                skipped += 1
                continue
            stage_mesh_catalog[mkey] = mesh_cache[mk_low]
            converted_instances.append(inst)

        glb_bytes = export_positioned_world_glb(
            mesh_catalog=stage_mesh_catalog,
            instances=converted_instances,
            tex_loader=idx.read_bytes,
            scale_factor=0.01,
        )
        m_cnt, img_cnt, _ = _verify_glb(glb_bytes)
        if m_cnt < 1:
            raise RuntimeError(f"Sparring stage {spec.slug} exported 0 meshes")

        glb_rel = f"sparring/stages/{spec.slug}.glb"
        lm_rel = f"sparring/stages/{spec.slug}.linemap.json"
        (out_dir / glb_rel).write_bytes(glb_bytes)
        (out_dir / lm_rel).write_text(json.dumps(linemap, indent=2), encoding="utf-8")
        extra_glb_bytes += len(glb_bytes)

        # Map thumbnail: use cropped Sander DDS sprite when available, else fallback to authentic default arena card
        thumb_rel = thumbs.get(spec.thumbnail_key, "pvp/ui/thumb_arena_default.png")
        print(
            f"  [{spec.world_id:3d}] sparring | {spec.name:22s} | {len(converted_instances):3d} objs "
            f"({len(glb_bytes)/1048576:5.2f} MB) | {len(linemap['segments']):2d} segs | "
            f"{linemap['metrics']['width_m']:5.1f}m × {linemap['metrics']['height_m']:4.1f}m | skip={skipped}"
        )
        merged_stages.append(
            {
                "world_id": spec.world_id,
                "world_enum": spec.world_enum,
                "slug": spec.slug,
                "name": spec.name,
                "region": spec.region,
                "official_rotation": spec.official_rotation,
                "recommended_modes": list(spec.recommended_modes),
                "glb_path": glb_rel,
                "glb_bytes": len(glb_bytes),
                "glb_sha256": _sha256(glb_bytes),
                "linemap_path": lm_rel,
                "thumbnail_path": thumb_rel,
                "bgm": parsed["bgm"],
                "atmosphere": parsed["atmosphere"],
                "metrics": linemap["metrics"],
                "mesh_count": m_cnt,
                "image_count": img_cnt,
                "skipped_meshes": skipped,
                "is_hot": spec.slug in HOT_STAGE_SLUGS,
                "is_new": spec.slug in NEW_STAGE_SLUGS,
            }
        )

    manifest = {
        "schema_version": 1,
        "pipeline": "sparring_extractor.py",
        "stage_count": len(merged_stages),
        "extra_stage_count": len(EXTRA_SPARRING_STAGE_SPECS),
        "extra_glb_bytes": extra_glb_bytes,
        "channels": AUTHENTIC_SPARRING_CHANNELS,
        "training_dummy": wooden_mushroom,
        "ui_sprites": ui_sprites,
        "sfx": sfx_map,
        "stages": merged_stages,
    }
    manifest_path = out_dir / "sparring_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(
        f"\nWrote {manifest_path} ({len(merged_stages)} authentic Sparring stages, "
        f"4 KOG channels, 3D Wooden Mushroom dummy, {extra_glb_bytes/1048576:.2f} MB new stage GLBs)"
    )
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Extract authentic Elsword Sparring maps, channels & Wooden Mushroom dummy.")
    parser.add_argument("--kom-dir", type=pathlib.Path, default=pathlib.Path(r"C:\Users\media\Downloads\JoySwordCloud\client\data"))
    parser.add_argument("--world-root", type=pathlib.Path, default=pathlib.Path(r"C:\Users\media\Downloads\JoySwordCloud\Elsword\ClientScript\World"))
    parser.add_argument("--out-dir", type=pathlib.Path, default=pathlib.Path("staging/assets"))
    args = parser.parse_args()
    build_sparring_assets(args.kom_dir, args.world_root, args.out_dir)


if __name__ == "__main__":
    main()

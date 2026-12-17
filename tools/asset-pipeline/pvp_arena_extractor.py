"""Deterministic offline extractor for Elsword Official Season 2 PvP Arena Stages & PvP Queue UI.

Reads strictly read-only from:
  - Elsword/ClientScript/World/** (exact official Season 2 Arena .lua & _linemap.lua scripts
    matching JoySwordCloud's `SEASON2_ARENA_MAP_IDS` plus `TrainingCenter_FreeStage`)
  - Local KOM archives (100% of arena .Y meshes, SkyDomes, DDS/TGA textures,
    `dlg_new_pvp_image*.dds/.tet` stage preview thumbnails, `hq_rank_*.dds` rank crests,
    and `minimap_arena.dds`)

Writes web-ready GLBs, LineMap JSONs, PNG thumbnails/crests, and SHA-256 `pvp_manifest.json`
into gitignored `staging/assets/pvp/` (Decision 04).
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import pathlib
import re
from dataclasses import dataclass

from PIL import Image

from directx_x import XMesh, parse_directx_x
from glb_writer import export_positioned_world_glb
from kom import KomIndex
from ui_extractor import parse_tet_rects


@dataclass(frozen=True)
class PvpStageSpec:
    world_id: int
    world_enum: str
    slug: str
    name: str
    region: str
    world_lua: str
    thumbnail_key: str
    official_rotation: bool
    recommended_modes: tuple[str, ...]
    atmosphere_sky_hex: str
    atmosphere_fog_hex: str


# Exact parity with JoySwordCloud `elsword-rust/src/core/pvp/matchmaking/rules.rs` SEASON2_ARENA_MAP_IDS
# ordered with classic competitive stages first, plus Free Training Room (`world_id = 0`).
PVP_STAGE_SPECS: tuple[PvpStageSpec, ...] = (
    PvpStageSpec(
        world_id=67,
        world_enum="WI_ELDER_WALLY_CASTLE_ROOF_STAGE4",
        slug="wally_castle_roof",
        name="Wally's Castle Roof",
        region="Elder",
        world_lua="Elder_Wally_Castle_Roof_Stage4.lua",
        thumbnail_key="thumb_wally_castle_roof",
        official_rotation=True,
        recommended_modes=("1v1", "2v2"),
        atmosphere_sky_hex="#3c4c86",
        atmosphere_fog_hex="#4e5d94",
    ),
    PvpStageSpec(
        world_id=346,
        world_enum="WI_ELDER_BRIDGE_HOPE_PVPMAP",
        slug="hope_bridge",
        name="Hope Bridge",
        region="Velder",
        world_lua="Velder_Bridge_Hope_Stage_Pvp.lua",
        thumbnail_key="thumb_hope_bridge",
        official_rotation=True,
        recommended_modes=("1v1", "2v2", "3v3"),
        atmosphere_sky_hex="#4a3852",
        atmosphere_fog_hex="#5d425c",
    ),
    PvpStageSpec(
        world_id=292,
        world_enum="WI_PEITA_OFFERING_PVP_STAGE",
        slug="altar_of_dedication",
        name="Altar of Dedication",
        region="Feita",
        world_lua="Peita_Offerings_Stage_Pvp.lua",
        thumbnail_key="thumb_altar_of_dedication",
        official_rotation=True,
        recommended_modes=("1v1", "2v2"),
        atmosphere_sky_hex="#1c1424",
        atmosphere_fog_hex="#281a30",
    ),
    PvpStageSpec(
        world_id=1,
        world_enum="WI_FOREST_OF_EL",
        slug="forest_of_el",
        name="Forest of El",
        region="Ruben",
        world_lua="ElTreeDown.lua",
        thumbnail_key="thumb_forest_of_el",
        official_rotation=True,
        recommended_modes=("1v1", "2v2"),
        atmosphere_sky_hex="#8ad8ec",
        atmosphere_fog_hex="#b4ebe2",
    ),
    PvpStageSpec(
        world_id=2,
        world_enum="WI_TREE_OF_LIGHT_TOP",
        slug="tree_of_light_top",
        name="Tree of Light Top",
        region="Ruben",
        world_lua="Ruben_El_Tree_Stage_Pvp.lua",
        thumbnail_key="thumb_tree_of_light_top",
        official_rotation=True,
        recommended_modes=("2v2", "3v3"),
        atmosphere_sky_hex="#7fd4eb",
        atmosphere_fog_hex="#a6e6de",
    ),
    PvpStageSpec(
        world_id=34,
        world_enum="WI_ELDER_BENDERS_CAVE_STAGE3",
        slug="banthus_cave",
        name="Banthus' Cave",
        region="Elder",
        world_lua="Elder_Benders_Cave_Stage3.lua",
        thumbnail_key="thumb_banthus_cave",
        official_rotation=True,
        recommended_modes=("1v1", "2v2"),
        atmosphere_sky_hex="#2a2433",
        atmosphere_fog_hex="#3c3348",
    ),
    PvpStageSpec(
        world_id=73,
        world_enum="WI_ELDER_WALLY_CASTLE_CENTER_STAGE4",
        slug="wally_castle_center",
        name="Wally's Castle Center",
        region="Elder",
        world_lua="Elder_Wally_Castle_Center_Stage4.lua",
        thumbnail_key="thumb_wally_castle_center",
        official_rotation=True,
        recommended_modes=("1v1", "2v2"),
        atmosphere_sky_hex="#394474",
        atmosphere_fog_hex="#4d5788",
    ),
    PvpStageSpec(
        world_id=162,
        world_enum="WI_BESMA_BESMA_LAKE_PVPMAP",
        slug="besma_lake",
        name="Besma Lake",
        region="Besma",
        world_lua="Besma_Besma_Lake_PvpMap.lua",
        thumbnail_key="thumb_besma_lake",
        official_rotation=True,
        recommended_modes=("2v2", "3v3"),
        atmosphere_sky_hex="#7fc6e8",
        atmosphere_fog_hex="#a6d8eb",
    ),
    PvpStageSpec(
        world_id=169,
        world_enum="WI_BESMA_AIR_SHIP_PVPMAP",
        slug="cargo_airship",
        name="Bethma Cargo Airship",
        region="Besma",
        world_lua="Besma_Air_Ship_Pvpmap.lua",
        thumbnail_key="thumb_cargo_airship",
        official_rotation=True,
        recommended_modes=("2v2", "3v3"),
        atmosphere_sky_hex="#73b8e0",
        atmosphere_fog_hex="#a8d4eb",
    ),
    PvpStageSpec(
        world_id=243,
        world_enum="WI_SUMMER_2008_PVP",
        slug="eleos_bay",
        name="Eleos Bay",
        region="Event",
        world_lua="SUMMER_2008_PVP.lua",
        thumbnail_key="thumb_eleos_bay",
        official_rotation=True,
        recommended_modes=("2v2", "3v3"),
        atmosphere_sky_hex="#6ccff6",
        atmosphere_fog_hex="#a6e6fa",
    ),
    PvpStageSpec(
        world_id=293,
        world_enum="WI_PEITA_SPIRAL_CORRIDOR_PVP_STAGE",
        slug="spiral_corridor",
        name="Spiral Corridor",
        region="Feita",
        world_lua="Peita_Spiral_Corridor_Pvp.lua",
        thumbnail_key="thumb_spiral_corridor",
        official_rotation=True,
        recommended_modes=("2v2", "3v3"),
        atmosphere_sky_hex="#251d33",
        atmosphere_fog_hex="#362a47",
    ),
    PvpStageSpec(
        world_id=347,
        world_enum="WI_WINTER_PVPMAP",
        slug="winter_velder",
        name="Winter Velder",
        region="Velder",
        world_lua="pvp_winter_Velder.lua",
        thumbnail_key="thumb_winter_velder",
        official_rotation=True,
        recommended_modes=("1v1", "2v2", "3v3"),
        atmosphere_sky_hex="#b8d4e8",
        atmosphere_fog_hex="#d4e6f2",
    ),
    PvpStageSpec(
        world_id=0,
        world_enum="WI_TRAINING_CENTER_FREESTAGE",
        slug="training_room",
        name="Free Training Room",
        region="Sparring",
        world_lua="TrainingCenter_FreeStage.lua",
        thumbnail_key="thumb_arena_default",
        official_rotation=False,
        recommended_modes=("1v1", "Practice"),
        atmosphere_sky_hex="#8cd4e8",
        atmosphere_fog_hex="#bce6f0",
    ),
)

# (output_key, kom_texture, kom_tet_or_None, piece_name_or_None)
PVP_UI_SPRITE_SPECS: list[tuple[str, str, str | None, str | None]] = [
    # Stage preview thumbnails from official KOG PvP map atlases
    ("thumb_forest_of_el", "DLG_NEW_PVP_IMAGE.dds", "DLG_NEW_PVP_IMAGE.tet", "PVP_EL_TREE_LOW"),
    ("thumb_tree_of_light_top", "DLG_NEW_PVP_IMAGE.dds", "DLG_NEW_PVP_IMAGE.tet", "PVP_EL_TREE_HIGH"),
    ("thumb_wally_castle_center", "DLG_NEW_PVP_IMAGE.dds", "DLG_NEW_PVP_IMAGE.tet", "PVP_WALLY_CASTLE_CENTER"),
    ("thumb_wally_castle_roof", "DLG_NEW_PVP_IMAGE.dds", "DLG_NEW_PVP_IMAGE.tet", "PVP_WALLY_CASTLE_ROOF"),
    ("thumb_banthus_cave", "DLG_NEW_PVP_IMAGE02.dds", "DLG_NEW_PVP_IMAGE02.tet", "PVP_BENDERS_ROOM"),
    ("thumb_besma_lake", "DLG_NEW_PVP_IMAGE02.dds", "DLG_NEW_PVP_IMAGE02.tet", "PVP_BESMA_LAKE"),
    ("thumb_cargo_airship", "DLG_NEW_PVP_IMAGE02.dds", "DLG_NEW_PVP_IMAGE02.tet", "PVP_AIR_SHIP_IN"),
    ("thumb_eleos_bay", "DLG_NEW_PVP_IMAGE02.dds", "DLG_NEW_PVP_IMAGE02.tet", "PVP_Eleos_Bay"),
    ("thumb_altar_of_dedication", "DLG_NEW_PVP_IMAGE03.dds", "DLG_NEW_PVP_IMAGE03.tet", "MAP_SELECT_IMAGE_DURAHAN"),
    ("thumb_spiral_corridor", "DLG_NEW_PVP_IMAGE04.dds", "DLG_NEW_PVP_IMAGE04.tet", "PVP_Dark_Forest"),
    ("thumb_arena_default", "DLG_NEW_PVP_IMAGE03.dds", "DLG_NEW_PVP_IMAGE03.tet", "map_select_image_Arena"),
    ("thumb_hope_bridge", "DLG_NEW_PVP_IMAGE04.dds", "DLG_NEW_PVP_IMAGE04.tet", "PVP_Hope_Bridge"),
    ("thumb_winter_velder", "DLG_NEW_PVP_IMAGE04.dds", "DLG_NEW_PVP_IMAGE04.tet", "PVP_Velder_Winter"),
    ("thumb_all_random", "DLG_NEW_PVP_IMAGE03.dds", "DLG_NEW_PVP_IMAGE03.tet", "MAP_SELECT_IMAGE_ALL_RANDOM"),
    ("thumb_hot_random", "DLG_NEW_PVP_IMAGE03.dds", "DLG_NEW_PVP_IMAGE03.tet", "MAP_SELECT_IMAGE_HOT_RANDOM"),
    # Official KOG PvP Arena Minimap Icon & Rank Emblems (F -> SS)
    ("minimap_arena", "minimap_arena.dds", None, None),
    ("rank_f", "HQ_Rank_F.dds", None, None),
    ("rank_e", "HQ_Rank_E.dds", None, None),
    ("rank_d", "HQ_Rank_D.dds", None, None),
    ("rank_c", "HQ_Rank_C.dds", None, None),
    ("rank_b", "HQ_Rank_B.dds", None, None),
    ("rank_a", "HQ_Rank_A.dds", None, None),
    ("rank_s", "HQ_Rank_S.dds", None, None),
    ("rank_ss", "HQ_Rank_SS.dds", None, None),
]


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _rgb_floats_to_hex(r: float, g: float, b: float) -> str:
    ri = max(0, min(255, int(round(r * 255.0))))
    gi = max(0, min(255, int(round(g * 255.0))))
    bi = max(0, min(255, int(round(b * 255.0))))
    return f"#{ri:02x}{gi:02x}{bi:02x}"


def _parse_vec3_args(block: str, method: str) -> tuple[float, float, float] | None:
    m = re.search(
        rf"{method}\s*\(\s*(?:D3DXVECTOR3\s*\(\s*)?([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)",
        block,
    )
    if not m:
        return None
    return (float(m.group(1)), float(m.group(2)), float(m.group(3)))


def parse_pvp_world_lua(lua_path: pathlib.Path, spec: PvpStageSpec) -> dict:
    """Parses world objects, sky domes, fog, lighting, BGM, and LineMap reference from a KOG World Lua."""
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")

    lm_m = re.search(r'SetLineMap\s*\(\s*"([^"]+)"\s*\)', txt)
    bgm_m = re.search(r'SetBGM\s*\(\s*"([^"]+)"\s*\)', txt)

    light_pos = _parse_vec3_args(txt, "SetLightPos") or (500.0, 1000.0, -2000.0)

    light_color_hex = "#fff8ec"
    lc_m = re.search(
        r"SetLightColor_LUA\s*\(\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)",
        txt,
    )
    if lc_m:
        light_color_hex = _rgb_floats_to_hex(float(lc_m.group(1)), float(lc_m.group(2)), float(lc_m.group(3)))

    fog_hex = spec.atmosphere_fog_hex
    fog_near = 55.0
    fog_far = 260.0
    fog_m = re.search(
        r"SetFogWorld\s*\(\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*,[^)]*D3DXCOLOR\s*\(\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)",
        txt,
    )
    if fog_m:
        fn_cm = max(1200.0, abs(float(fog_m.group(1))))
        ff_cm = max(fn_cm + 2500.0, abs(float(fog_m.group(2))))
        fog_near = round(fn_cm * 0.01, 2)
        fog_far = round(min(ff_cm * 0.01, 320.0), 2)
        fog_hex = _rgb_floats_to_hex(float(fog_m.group(3)), float(fog_m.group(4)), float(fog_m.group(5)))

    instances: list[dict] = []

    # 1. SkyDomes (placed backdrop meshes)
    sky_blocks = txt.split("CreateSkyDome()")
    for s_idx, blk in enumerate(sky_blocks[1:]):
        # Stop at next CreateObjectMesh or CreateSkyDome
        cut = blk.find("g_pObjectMesh")
        if cut != -1:
            blk = blk[:cut]
        m_mesh = re.search(r'SetDomeMesh\s*\(\s*"([^"]+)"\s*\)', blk)
        if not m_mesh:
            continue
        mesh_name = m_mesh.group(1)
        pos = _parse_vec3_args(blk, "SetPos") or (0.0, 0.0, 0.0)
        rot = _parse_vec3_args(blk, "SetAngleDegree") or (0.0, 0.0, 0.0)
        scl = _parse_vec3_args(blk, "SetScale") or (1.0, 1.0, 1.0)
        alpha = ("SetAlphaObject( true )" in blk) or ("bAlphaBlend = true" in blk)
        instances.append(
            {
                "name": f"SkyDome_{s_idx}_{mesh_name}",
                "mesh_key": mesh_name,
                "alpha_blend": alpha,
                "pos": pos,
                "rot_deg": rot,
                "scale": scl,
                "is_sky": True,
            }
        )

    # 2. World static ObjectMeshes (preserving all placed instances with exact pos/rot/scale)
    obj_blocks = txt.split("CreateObjectMesh()")
    for o_idx, blk in enumerate(obj_blocks[1:]):
        m_mesh = re.search(r'SetXMesh\s*\(\s*"([^"]+)"\s*\)', blk)
        if not m_mesh:
            continue
        mesh_name = m_mesh.group(1)
        pos = _parse_vec3_args(blk, "SetPos") or (0.0, 0.0, 0.0)
        rot = _parse_vec3_args(blk, "SetAngleDegree") or (0.0, 0.0, 0.0)
        scl = _parse_vec3_args(blk, "SetScale") or (1.0, 1.0, 1.0)
        alpha = ("SetAlphaObject( true )" in blk) or ("bAlphaBlend = true" in blk)
        instances.append(
            {
                "name": f"Obj_{o_idx}_{mesh_name}",
                "mesh_key": mesh_name,
                "alpha_blend": alpha,
                "pos": pos,
                "rot_deg": rot,
                "scale": scl,
                "is_sky": False,
            }
        )

    return {
        "linemap_lua": lm_m.group(1) if lm_m else None,
        "bgm": bgm_m.group(1) if bgm_m else None,
        "instances": instances,
        "atmosphere": {
            "sky_color": spec.atmosphere_sky_hex,
            "fog_color": fog_hex,
            "fog_near": fog_near,
            "fog_far": fog_far,
            "light_color": light_color_hex,
            "light_pos": [round(light_pos[0], 2), round(light_pos[1], 2), round(light_pos[2], 2)],
        },
    }


def parse_pvp_linemap_lua(lua_path: pathlib.Path, spec: PvpStageSpec) -> dict:
    """Parses authentic KOG PvP LineMap segments, land height, and Red/Blue team spawns."""
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")

    lh_m = re.search(r"SetLandHeight\s*\(\s*([-+0-9.eE]+)\s*\)", txt)
    land_height = float(lh_m.group(1)) if lh_m else 0.0

    red_spawns: list[dict] = []
    blue_spawns: list[dict] = []
    for tm in re.finditer(
        r"SetTeamStartPos\s*\(\s*(true|false)\s*,\s*D3DXVECTOR3\s*\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\)\s*,\s*(true|false)\s*,\s*(-?\d+)\s*\)",
        txt,
    ):
        is_red = tm.group(1) == "true"
        entry = {
            "pos": [round(float(tm.group(2)), 3), round(float(tm.group(3)), 3), round(float(tm.group(4)), 3)],
            "is_right": tm.group(5) == "true",
            "line_index": int(tm.group(6)),
        }
        if is_red:
            red_spawns.append(entry)
        else:
            blue_spawns.append(entry)

    npc_spawns: list[dict] = []
    for sm in re.finditer(
        r"AddStartPos\s*\(\s*(-?\d+)\s*,\s*D3DXVECTOR3\s*\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\)\s*,\s*(true|false)\s*,\s*(-?\d+)\s*\)",
        txt,
    ):
        npc_spawns.append(
            {
                "index": int(sm.group(1)),
                "pos": [round(float(sm.group(2)), 3), round(float(sm.group(3)), 3), round(float(sm.group(4)), 3)],
                "is_right": sm.group(5) == "true",
                "line_index": int(sm.group(6)),
            }
        )

    segments: list[dict] = []
    has_bungee_pit = False
    for blk in txt.split("g_pLineMap:AddLine_LUA")[1:]:
        end_brace = blk.find("}")
        if end_brace == -1:
            continue
        body = blk[:end_brace]
        # Skip explicitly disabled segments if ENABLE = FALSE
        if re.search(r"ENABLE\s*=\s*FALSE", body):
            continue
        m_num = re.search(r"LINE_NUM\s*=\s*(-?\d+)", body)
        m_before = re.search(r"BEFORE_LINE\s*=\s*(-?\d+)", body)
        m_next = re.search(r"NEXT_LINE\s*=\s*(-?\d+)", body)
        m_start = re.search(r"START_POS\s*=\s*D3DXVECTOR3\s*\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\)", body)
        m_end = re.search(r"END_POS\s*=\s*D3DXVECTOR3\s*\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\)", body)
        if not (m_num and m_start and m_end):
            continue
        ltype = 0
        if "LT_WALL" in body:
            ltype = 1
        elif "LT_POTAL" in body:
            ltype = 2
        elif "LT_HOLE" in body:
            ltype = 3
        elif "LT_JUMP_UP_REL" in body:
            ltype = 4
        elif "LT_JUMP_UP_ABS" in body:
            ltype = 5
        elif "LT_BUNGEE" in body:
            ltype = 6
            has_bungee_pit = True
        can_pass = bool(re.search(r"CAN_PASS\s*=\s*TRUE", body))
        can_down = not bool(re.search(r"CAN_DOWN\s*=\s*FALSE", body))
        m_tp = re.search(r"TELEPORT_LINE\s*=\s*(-?\d+)", body)
        m_pg = re.search(r"POTAL_GROUP\s*=\s*(-?\d+)", body)
        m_sf = re.search(r"STOP_FACTOR\s*=\s*([-+0-9.eE]+)", body)
        m_speed = re.search(r"SPEED\s*=\s*([-+0-9.eE]+)", body)
        segments.append(
            {
                "line_num": int(m_num.group(1)),
                "line_type": ltype,
                "before_line": int(m_before.group(1)) if m_before else -1,
                "next_line": int(m_next.group(1)) if m_next else -1,
                "start": [round(float(m_start.group(1)), 3), round(float(m_start.group(2)), 3), round(float(m_start.group(3)), 3)],
                "end": [round(float(m_end.group(1)), 3), round(float(m_end.group(2)), 3), round(float(m_end.group(3)), 3)],
                "can_pass": can_pass,
                "can_down": can_down,
                "teleport_line": int(m_tp.group(1)) if m_tp else -1,
                "potal_group": int(m_pg.group(1)) if m_pg else 0,
                "stop_factor": float(m_sf.group(1)) if m_sf else 1.0,
                "speed": float(m_speed.group(1)) if m_speed else 0.0,
            }
        )

    # Pick authoritative spawn: first Red Team spawn -> first NPC spawn -> midpoint of widest floor segment
    walkable = [s for s in segments if s["line_type"] == 0] or segments
    if red_spawns:
        default_spawn = list(red_spawns[0]["pos"])
    elif npc_spawns:
        default_spawn = list(npc_spawns[0]["pos"])
    elif walkable:
        s0 = walkable[0]
        default_spawn = [
            round((s0["start"][0] + s0["end"][0]) * 0.5, 3),
            round(max(s0["start"][1], s0["end"][1]) + 10.0, 3),
            round((s0["start"][2] + s0["end"][2]) * 0.5, 3),
        ]
    else:
        default_spawn = [0.0, land_height + 20.0, 0.0]

    # Ensure blue_spawns always has a valid opposite-side ground spawn on the same primary floor
    # (fixes Training Room spawning Blue Epic NPC perched on a narrow upper corner ledge!).
    if not blue_spawns and walkable:
        same_floor_npcs = [
            ns for ns in npc_spawns
            if abs(ns["pos"][1] - default_spawn[1]) < 40.0
            and abs(ns["pos"][2] - default_spawn[2]) < 120.0
            and abs(ns["pos"][0] - default_spawn[0]) >= 350.0
        ]
        if same_floor_npcs:
            best_ns = max(same_floor_npcs, key=lambda ns: abs(ns["pos"][0] - default_spawn[0]))
            blue_spawns.append(
                {
                    "pos": list(best_ns["pos"]),
                    "is_right": best_ns["pos"][0] < default_spawn[0],
                    "line_index": best_ns["line_index"],
                }
            )
        else:
            widest = max(walkable, key=lambda s: abs(s["end"][0] - s["start"][0]))
            mid_x = (widest["start"][0] + widest["end"][0]) * 0.5
            bx = widest["end"][0] - 280.0 if default_spawn[0] < mid_x else widest["start"][0] + 280.0
            t = (bx - widest["start"][0]) / max(1.0, widest["end"][0] - widest["start"][0])
            t = max(0.1, min(0.9, t))
            blue_spawns.append(
                {
                    "pos": [
                        round(widest["start"][0] + (widest["end"][0] - widest["start"][0]) * t, 3),
                        round(widest["start"][1] + (widest["end"][1] - widest["start"][1]) * t, 3),
                        round(widest["start"][2] + (widest["end"][2] - widest["start"][2]) * t, 3),
                    ],
                    "is_right": bx < default_spawn[0],
                    "line_index": widest["line_num"],
                }
            )

    # Compute real LineMap bounds & layout classification
    xs = [p for s in walkable for p in (s["start"][0], s["end"][0])] or [0.0]
    ys = [p for s in walkable for p in (s["start"][1], s["end"][1])] or [0.0]
    width_m = round((max(xs) - min(xs)) * 0.01, 1)
    height_m = round((max(ys) - min(ys)) * 0.01, 1)

    # Count distinct elevation tiers (bucketed by 120 cm = 1.2m)
    y_tiers = sorted({int(round(min(s["start"][1], s["end"][1]) / 120.0)) for s in walkable})
    tier_count = max(1, len(y_tiers))
    if tier_count <= 2 and height_m < 3.5:
        layout_tag = "flat"
    elif tier_count >= 5 or height_m >= 9.0:
        layout_tag = "vertical"
    else:
        layout_tag = "tiered"

    return {
        "world_id": spec.world_id,
        "slug": spec.slug,
        "name": spec.name,
        "source": lua_path.name,
        "land_height": round(land_height, 3),
        "spawn": default_spawn,
        "red_spawns": red_spawns,
        "blue_spawns": blue_spawns,
        "npc_spawns": npc_spawns,
        "segments": segments,
        "metrics": {
            "width_m": width_m,
            "height_m": height_m,
            "tier_count": tier_count,
            "segment_count": len(segments),
            "walkable_count": len(walkable),
            "layout_tag": layout_tag,
            "has_bungee_pit": has_bungee_pit,
        },
    }


def _extract_pvp_ui_sprites(idx: KomIndex, ui_dir: pathlib.Path) -> dict[str, dict]:
    ui_dir.mkdir(parents=True, exist_ok=True)
    img_cache: dict[str, Image.Image] = {}
    tet_cache: dict[str, dict[str, tuple[int, int, int, int]]] = {}
    out: dict[str, dict] = {}

    for key, tex_name, tet_name, piece_name in PVP_UI_SPRITE_SPECS:
        tkey = tex_name.lower()
        if tkey not in img_cache:
            raw = idx.read_bytes(tex_name)
            if not raw:
                raise FileNotFoundError(f"PvP UI texture missing in KOM: {tex_name}")
            img_cache[tkey] = Image.open(io.BytesIO(raw)).convert("RGBA")
        src = img_cache[tkey]
        if tet_name and piece_name:
            k_tet = tet_name.lower()
            if k_tet not in tet_cache:
                traw = idx.read_bytes(tet_name)
                if not traw:
                    raise FileNotFoundError(f"PvP UI .tet missing in KOM: {tet_name}")
                tet_cache[k_tet] = parse_tet_rects(traw)
            rect = tet_cache[k_tet].get(piece_name)
            if rect is None:
                # Case-insensitive fallback
                for rk, rv in tet_cache[k_tet].items():
                    if rk.lower() == piece_name.lower():
                        rect = rv
                        break
            if rect is None:
                raise KeyError(f"Piece {piece_name!r} not found in {tet_name}")
            cropped = src.crop(rect)
        else:
            cropped = src

        buf = io.BytesIO()
        cropped.save(buf, format="PNG", optimize=True)
        png_bytes = buf.getvalue()
        out_path = ui_dir / f"{key}.png"
        out_path.write_bytes(png_bytes)
        out[key] = {
            "path": f"pvp/ui/{key}.png",
            "width": cropped.width,
            "height": cropped.height,
            "bytes": len(png_bytes),
            "sha256": _sha256(png_bytes),
            "source_tex": tex_name,
            "source_piece": piece_name,
        }
    return out


def build_pvp_assets(kom_dir: pathlib.Path, script_dir: pathlib.Path, out_dir: pathlib.Path) -> dict:
    pvp_root = out_dir / "pvp"
    stages_dir = pvp_root / "stages"
    ui_dir = pvp_root / "ui"
    stages_dir.mkdir(parents=True, exist_ok=True)
    ui_dir.mkdir(parents=True, exist_ok=True)

    idx = KomIndex(kom_dir)
    print(f"Indexed {idx.archive_count} KOM archives ({len(idx.entries):,} entries)")

    # Index all ClientScript/World/*.lua case-insensitively
    world_luas = {p.name.lower(): p for p in (script_dir / "World").rglob("*.lua")}

    # 1. Extract authentic KOG PvP UI sprites (thumbnails + ranks + minimap icon)
    ui_sprites = _extract_pvp_ui_sprites(idx, ui_dir)
    print(f"Extracted {len(ui_sprites)} authentic KOG PvP UI sprites -> {ui_dir}")

    # 2. Extract all 13 PvP Arena stages (12 official Season 2 rotation + Free Training Room)
    parsed_x_cache: dict[str, list[XMesh]] = {}
    stage_records: list[dict] = []
    total_glb_bytes = 0

    for spec in PVP_STAGE_SPECS:
        wpath = world_luas.get(spec.world_lua.lower())
        if wpath is None:
            raise FileNotFoundError(f"World Lua missing for {spec.world_enum}: {spec.world_lua}")

        world_info = parse_pvp_world_lua(wpath, spec)
        lm_name = world_info["linemap_lua"]
        if not lm_name:
            raise RuntimeError(f"No SetLineMap found in {spec.world_lua}")
        lm_path = world_luas.get(lm_name.lower())
        if lm_path is None:
            raise FileNotFoundError(f"LineMap Lua missing for {spec.world_enum}: {lm_name}")

        linemap = parse_pvp_linemap_lua(lm_path, spec)

        # Parse all referenced .Y meshes for this stage
        stage_mesh_catalog: dict[str, list[XMesh]] = {}
        converted_instances: list[dict] = []
        skipped_meshes: list[str] = []

        for inst in world_info["instances"]:
            mname = inst["mesh_key"]
            mkey = mname.lower()
            if mkey not in parsed_x_cache:
                raw = idx.read_bytes(mname)
                if raw is None or not raw.startswith(b"xof "):
                    parsed_x_cache[mkey] = []
                else:
                    try:
                        parsed_x_cache[mkey] = parse_directx_x(raw)
                    except Exception:
                        parsed_x_cache[mkey] = []
            meshes = parsed_x_cache[mkey]
            if not meshes:
                skipped_meshes.append(mname)
                continue
            stage_mesh_catalog[mname] = meshes
            converted_instances.append(inst)

        glb_bytes = export_positioned_world_glb(
            mesh_catalog=stage_mesh_catalog,
            instances=converted_instances,
            tex_loader=idx.read_bytes,
            scale_factor=0.01,
        )
        glb_rel = f"pvp/stages/{spec.slug}.glb"
        (out_dir / glb_rel).write_bytes(glb_bytes)
        total_glb_bytes += len(glb_bytes)

        lm_bytes = (json.dumps(linemap, indent=2) + "\n").encode("utf-8")
        lm_rel = f"pvp/stages/{spec.slug}.linemap.json"
        (out_dir / lm_rel).write_bytes(lm_bytes)

        m = linemap["metrics"]
        print(
            f"  [{spec.world_id:3d}] {spec.name:24s} | {len(converted_instances):2d} objs "
            f"({len(glb_bytes)/1024/1024:4.2f} MB) | {m['segment_count']:2d} segs | "
            f"{m['width_m']:4.1f}m × {m['height_m']:4.1f}m ({m['layout_tag']:8s}) | "
            f"R={len(linemap['red_spawns'])} B={len(linemap['blue_spawns'])}"
        )

        stage_records.append(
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
                "linemap_bytes": len(lm_bytes),
                "linemap_sha256": _sha256(lm_bytes),
                "thumbnail_key": spec.thumbnail_key,
                "thumbnail_path": ui_sprites[spec.thumbnail_key]["path"],
                "bgm": world_info["bgm"],
                "atmosphere": world_info["atmosphere"],
                "land_height": linemap["land_height"],
                "spawn": linemap["spawn"],
                "red_spawn_count": len(linemap["red_spawns"]),
                "blue_spawn_count": len(linemap["blue_spawns"]),
                "object_count": len(converted_instances),
                "skipped_meshes": skipped_meshes,
                "metrics": m,
            }
        )

    manifest = {
        "schema_version": 1,
        "pipeline": "heav3ns-client/pvp-arena-pipeline",
        "world_scale": 0.01,
        "official_stage_count": sum(1 for s in stage_records if s["official_rotation"]),
        "stage_count": len(stage_records),
        "total_glb_bytes": total_glb_bytes,
        "match_modes": [
            {"match_type": 0, "code": "1v1_team", "label": "1v1 Match", "team_size": 1, "game_type": 0, "win_kills": 3, "time_limit_secs": 300},
            {"match_type": 1, "code": "2v2_team", "label": "2v2 Match", "team_size": 2, "game_type": 0, "win_kills": 4, "time_limit_secs": 300},
            {"match_type": 2, "code": "3v3_team", "label": "3v3 Match", "team_size": 3, "game_type": 0, "win_kills": 6, "time_limit_secs": 300},
            {"match_type": 3, "code": "1v1_dm", "label": "1v1 Brawl", "team_size": 1, "game_type": 1, "win_kills": 5, "time_limit_secs": 420},
            {"match_type": 4, "code": "2v2_dm", "label": "2v2 Brawl", "team_size": 2, "game_type": 1, "win_kills": 8, "time_limit_secs": 420},
            {"match_type": 5, "code": "3v3_dm", "label": "3v3 Brawl", "team_size": 3, "game_type": 1, "win_kills": 12, "time_limit_secs": 420},
        ],
        "ui_sprites": ui_sprites,
        "stages": stage_records,
    }
    manifest_path = out_dir / "pvp_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(
        f"\nWrote {manifest_path} ({len(stage_records)} PvP stages, "
        f"{total_glb_bytes/1024/1024:.2f} MB total GLBs, {len(ui_sprites)} UI sprites)"
    )
    return manifest


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--kom-dir", type=pathlib.Path, default=pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data"))
    ap.add_argument("--script-dir", type=pathlib.Path, default=pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\Elsword\ClientScript"))
    ap.add_argument("--out-dir", type=pathlib.Path, default=pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets")
    args = ap.parse_args()
    build_pvp_assets(args.kom_dir, args.script_dir, args.out_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

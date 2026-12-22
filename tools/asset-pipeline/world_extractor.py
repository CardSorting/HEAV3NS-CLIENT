"""Deterministic offline extractor for Elsword Towns, Rest Areas & Velder Ship to Hamel.

Reads strictly read-only from:
  - Elsword/ClientScript/World/NewVillage/** (all 8 Towns)
  - Elsword/ClientScript/World/Field_World/** (all 7 Rest Areas; all other combat fields omitted)
  - Elsword/ClientScript/World/Hamel/Velder_Battle_Ship/Velder_Battle_Ship_Stage.lua
    (the Velder-destined Battleship to Hamel, `WI_BATTLE_FIELD_VELDER_SHIP_STAGE`)
  - Local KOM archives (all .Y world meshes, SkyDomes, DDS/TGA textures, authentic KOG
    minimap textures, and BGM OGG tracks)

Writes web-ready GLBs, LineMap JSONs, minimap PNGs, BGM OGGs, and SHA-256 `worlds_manifest.json`
into gitignored `staging/assets/worlds/` (Decision 04).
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


@dataclass(frozen=True)
class WorldStageSpec:
    world_id: int
    world_enum: str
    slug: str
    name: str
    short_name: str
    region: str
    category: str  # "town" | "rest_area" | "field"
    world_lua: str
    minimap_key: str
    atmosphere_sky_hex: str
    atmosphere_fog_hex: str
    override_spawn: tuple[float, float, float] | None = None
    override_linemap_lua: str | None = None


# All 8 Towns, all 7 Rest Areas, and 1 selected Field (Velder Ship to Hamel).
# All other battle fields are intentionally omitted.
WORLD_STAGE_SPECS: tuple[WorldStageSpec, ...] = (
    # --- TOWNS (8) ---
    WorldStageSpec(
        world_id=258,
        world_enum="WI_VILLAGE_RUBEN",
        slug="ruben_village",
        name="Ruben Village",
        short_name="Ruben",
        region="Ruben",
        category="town",
        world_lua="ruben_village.lua",
        minimap_key="minimap_ruben_village",
        atmosphere_sky_hex="#9be2e8",
        atmosphere_fog_hex="#c1f2e6",
        override_spawn=(2700.0, 68.122, 0.0),
    ),
    WorldStageSpec(
        world_id=263,
        world_enum="WI_VILLAGE_ELDER",
        slug="elder_village",
        name="Elder Village",
        short_name="Elder",
        region="Elder",
        category="town",
        world_lua="Elder_village.lua",
        minimap_key="minimap_elder_village",
        atmosphere_sky_hex="#7cc2e8",
        atmosphere_fog_hex="#b5ddf0",
    ),
    WorldStageSpec(
        world_id=262,
        world_enum="WI_VILLAGE_BESMA",
        slug="besma_village",
        name="Bethma Village",
        short_name="Bethma",
        region="Bethma",
        category="town",
        world_lua="Besma_Village.lua",
        minimap_key="minimap_besma_village",
        atmosphere_sky_hex="#d99464",
        atmosphere_fog_hex="#ebc09a",
    ),
    WorldStageSpec(
        world_id=265,
        world_enum="WI_VILLAGE_ALTERA",
        slug="altera_village",
        name="Altera Village",
        short_name="Altera",
        region="Altera",
        category="town",
        world_lua="Altera_Village.lua",
        minimap_key="minimap_altera_village",
        atmosphere_sky_hex="#7abce8",
        atmosphere_fog_hex="#b4daf2",
    ),
    WorldStageSpec(
        world_id=268,
        world_enum="WI_VILLAGE_PEITA",
        slug="feita_village",
        name="Feita Village",
        short_name="Feita",
        region="Feita",
        category="town",
        world_lua="Field_Peita_Villeage.lua",
        minimap_key="minimap_peita_gate",
        atmosphere_sky_hex="#332a47",
        atmosphere_fog_hex="#4e4266",
    ),
    WorldStageSpec(
        world_id=326,
        world_enum="WI_VILLAGE_VELDER",
        slug="velder_village",
        name="Velder Village",
        short_name="Velder",
        region="Velder",
        category="town",
        world_lua="Velder_village.lua",
        minimap_key="minimap_velder_village",
        atmosphere_sky_hex="#594154",
        atmosphere_fog_hex="#78586b",
    ),
    WorldStageSpec(
        world_id=417,
        world_enum="WI_VILLAGE_HAMEL",
        slug="hamel_village",
        name="Hamel Village",
        short_name="Hamel",
        region="Hamel",
        category="town",
        world_lua="Village_Hamel.lua",
        minimap_key="minimap_hamel_village",
        atmosphere_sky_hex="#78c4f0",
        atmosphere_fog_hex="#b3dff7",
    ),
    WorldStageSpec(
        world_id=491,
        world_enum="WI_VILLAGE_SANDER",
        slug="sander_village",
        name="Sander Village",
        short_name="Sander",
        region="Sander",
        category="town",
        world_lua="Villeage_Sander.lua",
        minimap_key="minimap_besma_village",
        atmosphere_sky_hex="#e6b073",
        atmosphere_fog_hex="#f2cfa2",
    ),
    # --- REST AREAS (7) ---
    WorldStageSpec(
        world_id=494,
        world_enum="WI_BATTLE_FIELD_ELDER_FIELD_REST_00",
        slug="elder_rest",
        name="Elder Rest Area",
        short_name="Elder Rest",
        region="Elder",
        category="rest_area",
        world_lua="Field_Elder_Stage_Rest.lua",
        minimap_key="minimap_elder_gate",
        atmosphere_sky_hex="#82c4e8",
        atmosphere_fog_hex="#b5dff0",
    ),
    WorldStageSpec(
        world_id=497,
        world_enum="WI_BATTLE_FIELD_BESMA_FIELD_REST_00",
        slug="besma_rest",
        name="Bethma Rest Area",
        short_name="Bethma Rest",
        region="Bethma",
        category="rest_area",
        world_lua="Field_Besma_Stage_Rest.lua",
        minimap_key="minimap_besma_gate",
        atmosphere_sky_hex="#d69163",
        atmosphere_fog_hex="#e8ba96",
    ),
    WorldStageSpec(
        world_id=502,
        world_enum="WI_BATTLE_FIELD_ALTERA_FIELD_REST_00",
        slug="altera_rest",
        name="Altera Rest Area",
        short_name="Altera Rest",
        region="Altera",
        category="rest_area",
        world_lua="Field_Altera_Rest_Stage.lua",
        minimap_key="minimap_altera_gate",
        atmosphere_sky_hex="#7dbbe8",
        atmosphere_fog_hex="#b3d9f0",
    ),
    WorldStageSpec(
        world_id=507,
        world_enum="WI_BATTLE_FIELD_PEITA_FIELD_REST_00",
        slug="feita_rest",
        name="Feita Rest Area",
        short_name="Feita Rest",
        region="Feita",
        category="rest_area",
        world_lua="Peita_Field_Rest_Stage.lua",
        minimap_key="minimap_peita_gate",
        atmosphere_sky_hex="#332a47",
        atmosphere_fog_hex="#4e4266",
        override_linemap_lua="Peita_Field_Rest_Stage_Linemap.lua",
    ),
    WorldStageSpec(
        world_id=512,
        world_enum="WI_BATTLE_FIELD_VELDER_FIELD_REST_00",
        slug="velder_rest",
        name="Velder Rest Area",
        short_name="Velder Rest",
        region="Velder",
        category="rest_area",
        world_lua="Field_Velder_Rest_Stage.lua",
        minimap_key="minimap_velder_gate",
        atmosphere_sky_hex="#54425c",
        atmosphere_fog_hex="#735b7a",
    ),
    WorldStageSpec(
        world_id=517,
        world_enum="WI_BATTLE_FIELD_HAMEL_FIELD_REST_00",
        slug="hamel_rest",
        name="Hamel Rest Area",
        short_name="Hamel Rest",
        region="Hamel",
        category="rest_area",
        world_lua="Field_Hamel_Rest_Stage.lua",
        minimap_key="minimap_hamel_gate",
        atmosphere_sky_hex="#78c4f0",
        atmosphere_fog_hex="#b3dff7",
    ),
    WorldStageSpec(
        world_id=534,
        world_enum="WI_BATTLE_FIELD_SANDER_FIELD_REST_00",
        slug="sander_rest",
        name="Sander Rest Area",
        short_name="Sander Rest",
        region="Sander",
        category="rest_area",
        world_lua="Field_Sander_Rest_Stage.lua",
        minimap_key="minimap_besma_gate",
        atmosphere_sky_hex="#e6b073",
        atmosphere_fog_hex="#f2cfa2",
    ),
    # --- SELECTED FIELD (1): Velder-destined Battleship to Hamel ---
    WorldStageSpec(
        world_id=420,
        world_enum="WI_BATTLE_FIELD_VELDER_SHIP_STAGE",
        slug="velder_ship_to_hamel",
        name="Velder Ship to Hamel",
        short_name="Hamel Ship",
        region="Velder → Hamel",
        category="field",
        world_lua="Velder_Battle_Ship_Stage.lua",
        minimap_key="minimap_velder_gate",
        atmosphere_sky_hex="#6eb3f0",
        atmosphere_fog_hex="#9acbf7",
    ),
    # --- GUILD HALL (1): Authentic Elrios Grand Market & Guild Plaza (`WI_SQUARE_MARKET`) ---
    # Pure 2.5D side-scrolling multi-tier gathering plaza (12 tiers, 0.0-0.5cm 3D floor parity, 56/56 textures)
    WorldStageSpec(
        world_id=163,
        world_enum="WI_SQUARE_MARKET",
        slug="guild_hall",
        name="Elrios Guild Hall",
        short_name="Guild Hall",
        region="Guild Plaza",
        category="guild_hall",
        world_lua="Square_Market.lua",
        minimap_key="minimap_ruben_village",
        atmosphere_sky_hex="#7fd2f2",
        atmosphere_fog_hex="#b7e5f7",
        override_spawn=(2000.0, 0.0, 0.0),
    ),
)

# Authentic KOG minimap textures from local KOM archives
MINIMAP_SPECS: list[tuple[str, str]] = [
    ("minimap_ruben_village", "Minimap_Ruben_Village.tga"),
    ("minimap_elder_village", "Minimap_Elder_Village.tga"),
    ("minimap_elder_gate", "Minimap_Elder_Gate.tga"),
    ("minimap_besma_village", "Minimap_Besma_Village.tga"),
    ("minimap_besma_gate", "Minimap_Besma_Gate.tga"),
    ("minimap_altera_village", "Minimap_Altera_Village.tga"),
    ("minimap_altera_gate", "Minimap_Altera_Gate.tga"),
    ("minimap_peita_gate", "Minimap_Peita_Gate.tga"),
    ("minimap_velder_village", "Minimap_Belder_Village.tga"),
    ("minimap_velder_gate", "Minimap_Belder_Gate.tga"),
    ("minimap_hamel_village", "Minimap_Hamel_Village.tga"),
    ("minimap_hamel_gate", "Minimap_Hamel_Gate.tga"),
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


def parse_world_lua(lua_path: pathlib.Path, spec: WorldStageSpec) -> dict:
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
    fog_near = 58.0
    fog_far = 265.0
    fog_m = re.search(
        r"SetFogWorld\s*\(\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*,[^)]*D3DXCOLOR\s*\(\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)",
        txt,
    )
    if fog_m:
        fn_cm = max(1500.0, abs(float(fog_m.group(1))))
        ff_cm = max(fn_cm + 3000.0, abs(float(fog_m.group(2))))
        fog_near = round(min(fn_cm * 0.01, 140.0), 2)
        fog_far = round(min(ff_cm * 0.01, 360.0), 2)
        r_f, g_f, b_f = float(fog_m.group(3)), float(fog_m.group(4)), float(fog_m.group(5))
        # Guard against pure-black uninitialized fog in some town scripts
        if r_f + g_f + b_f > 0.08:
            fog_hex = _rgb_floats_to_hex(r_f, g_f, b_f)

    instances: list[dict] = []
    uv_scrolls: list[dict] = []
    sky_rotations: list[dict] = []
    fx_anchors: list[dict] = []

    # 0. Spatial fountain / waterfall / ember / alchemy-bubble anchors from Add3DEffectBGM_LUA
    for ogg, x, y, z in re.findall(
        r'Add3DEffectBGM_LUA\s*\(\s*"([^"]+)"\s*,\s*([-+0-9.]+)\s*,\s*([-+0-9.]+)\s*,\s*([-+0-9.]+)',
        txt,
    ):
        low = ogg.lower()
        kind = None
        if "fountain" in low:
            kind = "fountain"
        elif "waterfall" in low:
            kind = "waterfall"
        elif "fire" in low:
            kind = "embers"
        elif "alchemy_bubble" in low:
            kind = "bubbles"
        elif "water" in low or "stream" in low:
            kind = "mist"
        if kind:
            fx_anchors.append(
                {
                    "kind": kind,
                    "pos": [round(float(x), 2), round(float(y), 2), round(float(z), 2)],
                    "source": ogg,
                }
            )

    # 1. SkyDomes (placed backdrop meshes)
    sky_blocks = txt.split("CreateSkyDome()")
    for s_idx, blk in enumerate(sky_blocks[1:]):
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
        alpha = ("SetAlphaObject( true )" in blk) or ("SetAlphaObject(true)" in blk) or ("bAlphaBlend = true" in blk)
        node_name = f"SkyDome_{s_idx}_{mesh_name}"
        m_rot = re.search(r"SetRotationSpeed\s*\(\s*([-+0-9.eE]+)\s*\)", blk)
        if m_rot and abs(float(m_rot.group(1))) > 1e-6:
            sky_rotations.append({"node": node_name, "degPerSec": round(float(m_rot.group(1)), 4)})
        instances.append(
            {
                "name": node_name,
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
        alpha = ("SetAlphaObject( true )" in blk) or ("SetAlphaObject(true)" in blk) or ("bAlphaBlend = true" in blk)
        node_name = f"Obj_{o_idx}_{mesh_name}"
        m_uv = re.search(r"SetTex0UVSpeed\s*\(\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*\)", blk)
        if m_uv:
            su, sv = float(m_uv.group(1)), float(m_uv.group(2))
            if abs(su) > 1e-6 or abs(sv) > 1e-6:
                uv_scrolls.append({"node": node_name, "u": round(su, 4), "v": round(sv, 4)})
        instances.append(
            {
                "name": node_name,
                "mesh_key": mesh_name,
                "alpha_blend": alpha,
                "pos": pos,
                "rot_deg": rot,
                "scale": scl,
                "is_sky": False,
            }
        )

    return {
        "linemap_lua": spec.override_linemap_lua or (lm_m.group(1) if lm_m else None),
        "bgm": bgm_m.group(1) if bgm_m else None,
        "instances": instances,
        "uv_scrolls": uv_scrolls,
        "sky_rotations": sky_rotations,
        "fx_anchors": fx_anchors,
        "atmosphere": {
            "sky_color": spec.atmosphere_sky_hex,
            "fog_color": fog_hex,
            "fog_near": fog_near,
            "fog_far": fog_far,
            "light_color": light_color_hex,
            "light_pos": [round(light_pos[0], 2), round(light_pos[1], 2), round(light_pos[2], 2)],
        },
    }


def _pick_ground_spawn(
    spec: WorldStageSpec,
    walkable: list[dict],
    start_positions: list[dict],
    land_height: float,
) -> list[float]:
    if spec.override_spawn is not None:
        return [round(spec.override_spawn[0], 3), round(spec.override_spawn[1], 3), round(spec.override_spawn[2], 3)]

    if start_positions:
        # Prefer start_pos with lowest index (typically player entry #1)
        first_sp = min(start_positions, key=lambda s: s["index"])
        return list(first_sp["pos"])

    if walkable:
        # Pick the primary ground-floor walkable segment closest to the horizontal center of the world
        xs = [p for s in walkable for p in (s["start"][0], s["end"][0])]
        ys = [min(s["start"][1], s["end"][1]) for s in walkable]
        mid_x = (min(xs) + max(xs)) * 0.5
        ground_y = min(ys)
        ground_segs = [s for s in walkable if min(s["start"][1], s["end"][1]) <= ground_y + 180.0]
        candidates = ground_segs or walkable
        best = min(
            candidates,
            key=lambda s: abs(((s["start"][0] + s["end"][0]) * 0.5) - mid_x),
        )
        return [
            round((best["start"][0] + best["end"][0]) * 0.5, 3),
            round(max(best["start"][1], best["end"][1]) + 10.0, 3),
            round((best["start"][2] + best["end"][2]) * 0.5, 3),
        ]

    return [0.0, round(land_height + 20.0, 3), 0.0]


def parse_world_linemap_lua(lua_path: pathlib.Path, spec: WorldStageSpec) -> dict:
    """Parses authentic KOG LineMap segments, land height, and start positions."""
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")

    lh_m = re.search(r"SetLandHeight\s*\(\s*([-+0-9.eE]+)\s*\)", txt)
    land_height = float(lh_m.group(1)) if lh_m else 0.0

    start_positions: list[dict] = []
    for sm in re.finditer(
        r"AddStartPos\s*\(\s*(-?\d+)\s*,\s*D3DXVECTOR3\s*\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\)\s*,\s*(true|false)\s*,\s*(-?\d+)\s*\)",
        txt,
    ):
        start_positions.append(
            {
                "index": int(sm.group(1)),
                "pos": [round(float(sm.group(2)), 3), round(float(sm.group(3)), 3), round(float(sm.group(4)), 3)],
                "is_right": sm.group(5) == "true",
                "line_index": int(sm.group(6)),
            }
        )

    segments: list[dict] = []
    for blk in txt.split("AddLine_LUA")[1:]:
        end_brace = blk.find("}")
        if end_brace == -1:
            continue
        body = blk[:end_brace]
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

    walkable = [s for s in segments if s["line_type"] == 0] or segments
    default_spawn = _pick_ground_spawn(spec, walkable, start_positions, land_height)

    xs = [p for s in walkable for p in (s["start"][0], s["end"][0])] or [0.0]
    ys = [p for s in walkable for p in (s["start"][1], s["end"][1])] or [0.0]
    width_m = round((max(xs) - min(xs)) * 0.01, 1)
    height_m = round((max(ys) - min(ys)) * 0.01, 1)

    return {
        "world_id": spec.world_id,
        "slug": spec.slug,
        "name": spec.name,
        "category": spec.category,
        "region": spec.region,
        "source": lua_path.name,
        "land_height": round(land_height, 3),
        "spawn": default_spawn,
        "start_positions": start_positions,
        "segments": segments,
        "metrics": {
            "width_m": width_m,
            "height_m": height_m,
            "min_x": round(min(xs), 3),
            "max_x": round(max(xs), 3),
            "segment_count": len(segments),
            "walkable_count": len(walkable),
        },
    }


def _extract_minimaps(idx: KomIndex, mm_dir: pathlib.Path) -> dict[str, dict]:
    mm_dir.mkdir(parents=True, exist_ok=True)
    out: dict[str, dict] = {}
    for key, tex_name in MINIMAP_SPECS:
        raw = idx.read_bytes(tex_name)
        if not raw:
            continue
        img = Image.open(io.BytesIO(raw)).convert("RGBA")
        buf = io.BytesIO()
        img.save(buf, format="PNG", optimize=True)
        png_bytes = buf.getvalue()
        out_path = mm_dir / f"{key}.png"
        out_path.write_bytes(png_bytes)
        out[key] = {
            "path": f"worlds/minimaps/{key}.png",
            "width": img.width,
            "height": img.height,
            "bytes": len(png_bytes),
            "sha256": _sha256(png_bytes),
            "source_tex": tex_name,
        }
    return out


def build_world_assets(kom_dir: pathlib.Path, script_dir: pathlib.Path, out_dir: pathlib.Path) -> dict:
    worlds_root = out_dir / "worlds"
    mm_dir = worlds_root / "minimaps"
    bgm_dir = worlds_root / "bgm"
    worlds_root.mkdir(parents=True, exist_ok=True)
    mm_dir.mkdir(parents=True, exist_ok=True)
    bgm_dir.mkdir(parents=True, exist_ok=True)

    idx = KomIndex(kom_dir)
    print(f"Indexed {idx.archive_count} KOM archives ({len(idx.entries):,} entries)")

    world_luas = {p.name.lower(): p for p in (script_dir / "World").rglob("*.lua")}

    # 1. Extract authentic KOG minimaps
    minimaps = _extract_minimaps(idx, mm_dir)
    print(f"Extracted {len(minimaps)} authentic KOG minimaps -> {mm_dir}")

    # 2. Extract all 16 worlds (8 Towns, 7 Rest Areas, 1 Field: Velder Ship to Hamel)
    parsed_x_cache: dict[str, list[XMesh]] = {}
    world_records: list[dict] = []
    extracted_bgms: dict[str, str] = {}
    total_glb_bytes = 0

    for spec in WORLD_STAGE_SPECS:
        wpath = world_luas.get(spec.world_lua.lower())
        if wpath is None:
            raise FileNotFoundError(f"World Lua missing for {spec.world_enum}: {spec.world_lua}")

        world_info = parse_world_lua(wpath, spec)
        lm_name = world_info["linemap_lua"]
        if not lm_name:
            raise RuntimeError(f"No SetLineMap found in {spec.world_lua}")
        lm_path = world_luas.get(lm_name.lower())
        if lm_path is None:
            raise FileNotFoundError(f"LineMap Lua missing for {spec.world_enum}: {lm_name}")

        linemap = parse_world_linemap_lua(lm_path, spec)

        # Parse all referenced .Y meshes for this world
        stage_mesh_catalog: dict[str, list[XMesh]] = {}
        converted_instances: list[dict] = []
        skipped_meshes: list[str] = []

        for inst in world_info["instances"]:
            mname = inst["mesh_key"]
            mkey = mname.lower()
            if mkey not in parsed_x_cache:
                raw = idx.read_bytes(mname)
                if raw is None or not (raw.startswith(b"xof ") or raw.startswith(b"KME ")):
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
        glb_rel = f"worlds/{spec.slug}.glb"
        (out_dir / glb_rel).write_bytes(glb_bytes)
        total_glb_bytes += len(glb_bytes)

        lm_bytes = (json.dumps(linemap, indent=2) + "\n").encode("utf-8")
        lm_rel = f"worlds/{spec.slug}.linemap.json"
        (out_dir / lm_rel).write_bytes(lm_bytes)

        # Extract authentic BGM OGG if available in KOM
        bgm_name = world_info["bgm"]
        bgm_rel: str | None = None
        if bgm_name:
            bkey = bgm_name.lower()
            if bkey in extracted_bgms:
                bgm_rel = extracted_bgms[bkey]
            else:
                bgm_raw = idx.read_bytes(bgm_name)
                if bgm_raw:
                    bgm_rel = f"worlds/bgm/{bgm_name}"
                    (out_dir / bgm_rel).write_bytes(bgm_raw)
                    extracted_bgms[bkey] = bgm_rel

        mm_info = minimaps.get(spec.minimap_key) or minimaps.get("minimap_ruben_village")
        m = linemap["metrics"]
        print(
            f"  [{spec.world_id:3d}] {spec.category:9s} | {spec.name:22s} | "
            f"{len(converted_instances):3d} objs ({len(glb_bytes)/1024/1024:5.2f} MB) | "
            f"{m['segment_count']:3d} segs | {m['width_m']:5.1f}m × {m['height_m']:4.1f}m | "
            f"skip={len(skipped_meshes)}"
        )

        world_records.append(
            {
                "world_id": spec.world_id,
                "world_enum": spec.world_enum,
                "slug": spec.slug,
                "name": spec.name,
                "short_name": spec.short_name,
                "region": spec.region,
                "category": spec.category,
                "glb_path": glb_rel,
                "glb_bytes": len(glb_bytes),
                "glb_sha256": _sha256(glb_bytes),
                "linemap_path": lm_rel,
                "linemap_bytes": len(lm_bytes),
                "linemap_sha256": _sha256(lm_bytes),
                "minimap_key": spec.minimap_key,
                "minimap_path": mm_info["path"] if mm_info else "ui/minimap_ruben.png",
                "bgm": bgm_name,
                "bgm_path": bgm_rel,
                "atmosphere": world_info["atmosphere"],
                "land_height": linemap["land_height"],
                "spawn": linemap["spawn"],
                "object_count": len(converted_instances),
                "skipped_meshes": skipped_meshes,
                "metrics": m,
            }
        )

    manifest = {
        "schema_version": 1,
        "pipeline": "heav3ns-client/world-stage-pipeline",
        "world_scale": 0.01,
        "world_count": len(world_records),
        "town_count": sum(1 for w in world_records if w["category"] == "town"),
        "rest_area_count": sum(1 for w in world_records if w["category"] == "rest_area"),
        "field_count": sum(1 for w in world_records if w["category"] == "field"),
        "guild_hall_count": sum(1 for w in world_records if w["category"] == "guild_hall"),
        "total_glb_bytes": total_glb_bytes,
        "minimaps": minimaps,
        "worlds": world_records,
    }
    manifest_path = out_dir / "worlds_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(
        f"\nWrote {manifest_path} ({len(world_records)} worlds: "
        f"{manifest['town_count']} towns, {manifest['rest_area_count']} rest areas, "
        f"{manifest['field_count']} field; {total_glb_bytes/1024/1024:.2f} MB total GLBs)"
    )
    return manifest


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--kom-dir", type=pathlib.Path, default=pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data"))
    ap.add_argument("--script-dir", type=pathlib.Path, default=pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\Elsword\ClientScript"))
    ap.add_argument("--out-dir", type=pathlib.Path, default=pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets")
    args = ap.parse_args()
    build_world_assets(args.kom_dir, args.script_dir, args.out_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

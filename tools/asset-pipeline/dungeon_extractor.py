"""Deterministic offline extractor for Elsword Dungeons, Stage Worlds, Mobs & Binary KSM Hitboxes.

Reads strictly read-only from JoySwordCloud:
  - Elsword/ClientScript/Dungeon/*.lua (49 singular-difficulty canonical dungeons; parses both
    standard `NPC_GROUP` and Sander `NPC_GROUP0..N`, `DUNGEON_MAP`, `CURTAIN_GROUP`, `CLEAR_COND*`)
  - Elsword/ClientScript/Npc/*.lua (full mob AI, physics, attack states, `ATTACK_TIME*`,
    `DISABLE_ATTACK_BOX`, `DAMAGE_DATA`, `WEAPON*`, `ATTACH_MESH*`, `CHANGE_TEX_XET`)
  - Elsword/ClientScript/World/WorldData.lua + World/**/*.lua (all 263 dungeon stage worlds & LineMaps)
  - elsword-rust/src/core/mobs/{npc_templets,npc_stats,npc_attack_states,exp_table}.tsv
  - elsword-rust/src/core/drops/monster_drops.tsv
  - client/data/*.kom (all 145 KOM archives: .Y world meshes, SkyDomes, KSM/KAC mob rigs,
    weapon KSMs, DDS/TGA textures, XET texture overrides, and dungeon BGM OGGs)

Collapses legacy Normal/Hard/Expert (and Common/Hell) difficulty tiers into ONE singular canonical
difficulty per dungeon (preserving the richest full stage graph per dungeon).

Writes web-ready GLBs, LineMap JSONs, dungeon definitions, mob/hitbox manifests, BGM OGGs,
and SHA-256 `dungeons_manifest.json` exclusively into gitignored `staging/assets/` (Decision 04).
"""
from __future__ import annotations

import argparse
import csv
import dataclasses
import hashlib
import json
import pathlib
import re
import struct
import time
from collections import defaultdict
from dataclasses import dataclass
from typing import Any

from directx_x import XMesh, parse_directx_x
from glb_writer import (
    export_positioned_world_glb,
    export_skinned_character_glb,
    export_static_world_glb,
)
from kom import KomIndex
from ksm import (
    extract_ksm_embedded_meshes,
    extract_ksm_hitboxes,
    parse_ksm,
)

# ---------------------------------------------------------------------------
# Authentic Singular-Difficulty Dungeon Metadata Registry (49 Canonical Dungeons)
# ---------------------------------------------------------------------------
# Keyed by normalized base script name (stripping _Normal/_Hard/_Expert/_Common/_Hell.lua).
# Order defines canonical Elrios progression from Ruben -> Sander -> Secret -> Special.
@dataclass(frozen=True)
class DungeonMetaSpec:
    base_key: str
    slug: str
    name: str
    region: str
    region_order: int
    order_in_region: int
    category: str  # "standard" | "secret" | "henir" | "defence"
    sky_hex: str
    fog_hex: str
    summary: str


DUNGEON_META_SPECS: tuple[DungeonMetaSpec, ...] = (
    # --- 1. RUBEN (3) ---
    DungeonMetaSpec("dungeon_ruben_el_tree", "ruben_tree_of_el", "Tree of El", "Ruben", 1, 1, "standard", "#8ed8e6", "#bfeef2", "Defend the sacred El Tree from Banthus's bandit raid."),
    DungeonMetaSpec("dungeon_ruben_ruin_of_elf", "ruben_forest_ruins", "Forest Ruins", "Ruben", 1, 2, "standard", "#7ecce0", "#b3e5e0", "Pursue William Phoru through the ancient elven ruins."),
    DungeonMetaSpec("dungeon_ruben_swamp", "ruben_white_mist_swamp", "White Mist Swamp", "Ruben", 1, 3, "standard", "#6da89a", "#9ac9ba", "Traverse the mist-shrouded marsh to confront the Ancient Phoru."),
    # --- 2. ELDER (5 + 1 Secret) ---
    DungeonMetaSpec("dungeon_elder_druid_forest", "elder_shadow_forest", "Shadow Forest", "Elder", 2, 1, "standard", "#537a6e", "#7ea89a", "Clear the cursed woods haunted by the Ancient Ent."),
    DungeonMetaSpec("dungeon_elder_benders_cave", "elder_banthus_cave", "Banthus' Cave", "Elder", 2, 2, "standard", "#48425e", "#6e6787", "Corner Awakened Banthus deep inside his subterranean hideout."),
    DungeonMetaSpec("dungeon_elder_below_passage", "elder_underground_waterway", "Underground Waterway", "Elder", 2, 3, "standard", "#3a5a72", "#5f829c", "Infiltrate Elder's flooded sewers guarded by Robo N8."),
    DungeonMetaSpec("dungeon_elder_wally_castle_roof", "elder_suburbs_wally_castle", "Suburbs of Wally's Castle", "Elder", 2, 4, "standard", "#6f8fb8", "#9cb6d6", "Storm the fortified approaches to Lord Wally's keep."),
    DungeonMetaSpec("dungeon_elder_wally_castle_center", "elder_wallys_castle", "Wally's Castle", "Elder", 2, 5, "standard", "#526385", "#7a8cad", "Breach the inner stronghold and dismantle Wally No. 8."),
    DungeonMetaSpec("dungeon_elder_secret", "secret_wallys_underground_lab", "Wally's Underground Laboratory", "Elder", 2, 6, "secret", "#3a2e4d", "#5c4a75", "Secret Dungeon: Confront Nasod Inspector deep beneath Wally's Castle."),
    # --- 3. BETHMA (6 + 1 Secret) ---
    DungeonMetaSpec("dungeon_besma_dragon_road", "bethma_dragon_road", "Dragon Road", "Bethma", 3, 1, "standard", "#d68d5c", "#e8b48c", "Scale the crimson canyon paths patrolled by Lizardman Raiders."),
    DungeonMetaSpec("dungeon_besma_lake", "bethma_lake", "Bethma Lake", "Bethma", 3, 2, "standard", "#cf9160", "#e6bb95", "Cross the sunlit canyon oasis toward Lizardman territory."),
    DungeonMetaSpec("dungeon_besma_lake_night", "bethma_lake_night", "Bethma Lake (Night)", "Bethma", 3, 3, "standard", "#383559", "#5c5785", "Ambush the Shadow Lizardmen under the desert moon."),
    DungeonMetaSpec("dungeon_besma_dragon_nest", "bethma_dragon_nest", "Dragon Nest", "Bethma", 3, 4, "standard", "#8c3b2b", "#b85c48", "Descend into the volcanic crater to face Kayak the Shaman."),
    DungeonMetaSpec("dungeon_besma_mine2", "bethma_richian_mine", "Richian Mine", "Bethma", 3, 5, "standard", "#6e4e3a", "#99745c", "Smash through Nasod excavation rigs inside the canyon mines."),
    DungeonMetaSpec("dungeon_besma_air_ship", "bethma_cargo_airship", "Cargo Airship", "Bethma", 3, 6, "standard", "#c47e52", "#dfa57d", "Board the fleeing airship fleet soaring over Bethma Canyon."),
    DungeonMetaSpec("dungeon_besma_secret", "secret_dragon_nest_abyss", "Dragon Nest: Abyss", "Bethma", 3, 7, "secret", "#5e241f", "#8a3d35", "Secret Dungeon: Slay the Ancient Bone Dragon in the burning abyss."),
    # --- 4. ALTERA (6 + 1 Secret) ---
    DungeonMetaSpec("dungeon_altera_battle_air_ship", "altera_black_crow", "Black Crow", "Altera", 4, 1, "standard", "#527da3", "#7ea6c9", "Board the Nasod flagship and duel Captain Raven."),
    DungeonMetaSpec("dungeon_altera_plain_recycle", "altera_return_plains", "Return Plains", "Altera", 4, 2, "standard", "#6ea8c9", "#9ccce6", "Fight across the outer floating meadows of Altera Island."),
    DungeonMetaSpec("dungeon_altera_below_tunnel", "altera_transporting_tunnel", "Transporting Tunnel B4-1", "Altera", 4, 3, "standard", "#38526e", "#5b7a99", "Navigate the subterranean Nasod rail tunnels and defeat Alterasia."),
    DungeonMetaSpec("dungeon_altera_plain", "altera_plains", "Altera Plains", "Altera", 4, 4, "standard", "#74b0d4", "#a4d1eb", "Advance through fortified Nasod outposts toward the Foundry."),
    DungeonMetaSpec("dungeon_altera_nasod_factory", "altera_nasod_foundry", "Nasod Foundry", "Altera", 4, 5, "standard", "#4d4761", "#736b8c", "Shut down the industrial core guarded by Crow Rider."),
    DungeonMetaSpec("dungeon_altera_core", "altera_core", "Altera Core", "Altera", 4, 6, "standard", "#2c3e66", "#4b6294", "Shatter the elemental power cores and vanquish King Nasod."),
    DungeonMetaSpec("dungeon_altera_secret", "secret_contaminated_area", "Transporting Tunnel: Contaminated Area", "Altera", 4, 7, "secret", "#2f4f3e", "#4e7a62", "Secret Dungeon: Purge the mutated Alterasia Type-H outbreak."),
    # --- 5. FEITA / PEITA (6) ---
    DungeonMetaSpec("dungeon_peita_offerings", "feita_shrine_entrance", "Shrine of Dedication Entrance", "Feita", 5, 1, "standard", "#3a2f52", "#5a4b78", "Breach the demon-occupied gates of Feita's cathedral."),
    DungeonMetaSpec("dungeon_peita_spiral_corridor", "feita_spiral_corridor", "Spiral Corridor", "Feita", 5, 2, "standard", "#332a4a", "#524570", "Ascend the haunted stone stairs guarded by Durahan Knight."),
    DungeonMetaSpec("dungeon_peita_chapel", "feita_underground_chapel", "Underground Chapel", "Feita", 5, 3, "standard", "#2c2440", "#493e66", "Challenge Amethyst in the sunken cathedral nave."),
    DungeonMetaSpec("dungeon_peita_under_garden", "feita_underground_garden", "Underground Garden", "Feita", 5, 4, "standard", "#2b3b42", "#47606b", "Clear the overgrown crypts ruled by Plant Overlord."),
    DungeonMetaSpec("dungeon_peita_tower_heart", "feita_spire_heart", "Heart of Spire", "Feita", 5, 5, "standard", "#382647", "#5a3f70", "Scale the central spire to defeat Cutty Sark and Glitter Necromancers."),
    DungeonMetaSpec("dungeon_peita_offerings_alter", "feita_altar_of_dedication", "Altar of Dedication", "Feita", 5, 6, "standard", "#2a1f3d", "#483663", "Confront Berthe at the corrupted Dark El altar."),
    # --- 6. VELDER (6 + 1 Secret) ---
    DungeonMetaSpec("dungeon_velder_third_dwelling", "velder_third_commercial", "Third Commercial Area", "Velder", 6, 1, "standard", "#5c3d4f", "#825a70", "Repel the Glitter vanguard invading Velder's residential district."),
    DungeonMetaSpec("dungeon_velder_bridge_hope", "velder_hope_bridge", "Hope Bridge", "Velder", 6, 2, "standard", "#614252", "#876174", "Hold the grand stone bridge against the demon siege."),
    DungeonMetaSpec("dungeon_velder_palace_entrance", "velder_palace_entrance", "Palace Entrance", "Velder", 6, 3, "standard", "#52374a", "#78536d", "Fight through the royal courtyard to defeat Chloe."),
    DungeonMetaSpec("dungeon_velder_bridge_burning", "velder_burning_hope_bridge", "Burning Hope Bridge", "Velder", 6, 4, "standard", "#6e342d", "#994e45", "Battle across the blazing ruins against Crazy Puppet."),
    DungeonMetaSpec("dungeon_velder_market", "velder_commercial_area_1", "Commercial Area 1", "Velder", 6, 5, "standard", "#5e363c", "#87535b", "Purge the demon garrison entrenched in Velder's market plaza."),
    DungeonMetaSpec("dungeon_velder_gate", "velder_southern_gate", "Southern Gate", "Velder", 6, 6, "standard", "#4f2a38", "#754255", "Shatter the demon siege line and defeat Joaquin."),
    DungeonMetaSpec("dungeon_velder_secret", "secret_hallucinations_belder", "Hallucinations in Belder", "Velder", 6, 7, "secret", "#3d1e38", "#61335a", "Secret Dungeon: Confront the phantom legions of Joaquin's alchemy."),
    # --- 7. HAMEL (7) ---
    DungeonMetaSpec("dungeon_hamel_outskirts_resiam", "hamel_resiam_outskirts", "Resiam Outskirts", "Hamel", 7, 1, "standard", "#4c8cb8", "#7bb4d9", "Dive into the flooded coastal ruins outside Hamel."),
    DungeonMetaSpec("dungeon_hamel_break_resiam", "hamel_sunken_resiam", "Sunken Resiam", "Hamel", 7, 2, "standard", "#37739e", "#609ac4", "Navigate the submerged spires guarded by Coral Sea Serpent."),
    DungeonMetaSpec("dungeon_hamel_waterway", "hamel_ancient_waterway", "Ancient Waterway", "Hamel", 7, 3, "standard", "#336185", "#5788ad", "Traverse Hamel's ancient aqueducts against Shadow Master."),
    DungeonMetaSpec("dungeon_hamel_waterway_core", "hamel_waterway_core", "Heart of the Ancient Waterway", "Hamel", 7, 4, "standard", "#2b5275", "#4c789e", "Purify the central reservoir controlled by Victor."),
    DungeonMetaSpec("dungeon_hamel_cave_of_magmanta", "hamel_magmantas_cave", "Magmanta's Cave", "Hamel", 7, 5, "standard", "#423452", "#67537d", "Descend into the crystal caverns of the giant spider Magmanta."),
    DungeonMetaSpec("dungeon_hamel_frozen_water_temple", "hamel_temple_frozen_water", "Temple of Frozen Water", "Hamel", 7, 6, "standard", "#4a82a8", "#78add1", "Storm the glacial temple defended by Avalanche."),
    DungeonMetaSpec("dungeon_hamel_frozen_water_hall", "hamel_halls_of_water", "Halls of Water", "Hamel", 7, 7, "standard", "#3c6996", "#6493bf", "Face Ran in the sanctum of the Water Seal."),
    # --- 8. SANDER (4) ---
    DungeonMetaSpec("dungeon_sander_dry_sander", "sander_barren_sander", "Barren Sander", "Sander", 8, 1, "standard", "#d9a266", "#ebc294", "Cross the wind-scoured dunes patrolled by Trock tribes."),
    DungeonMetaSpec("dungeon_sander_garpai_rock", "sander_garpai_rock", "Garpai Rock", "Sander", 8, 2, "standard", "#cf9457", "#e3b481", "Scale the Harpy cliffs to confront Celaeno."),
    DungeonMetaSpec("dungeon_sander_den_of_trock", "sander_trocks_lair", "Trock's Lair", "Sander", 8, 3, "standard", "#9c6340", "#bf8763", "Infiltrate the subterranean Trock fortress of Waldo."),
    DungeonMetaSpec("dungeon_sander_karuso_village", "sander_caluso_village", "Caluso Tribal Village", "Sander", 8, 4, "standard", "#c98b52", "#e0ad7b", "Duel Chief Karu in the windswept Caluso canyon citadel."),
    # --- 9. SPECIAL (2) ---
    DungeonMetaSpec("dungeon_henir_space", "special_henir_time_space", "Henir's Time and Space", "Special", 9, 1, "henir", "#2b2147", "#4b3b75", "The ultimate cross-region boss-rush gauntlet through Time and Space."),
    DungeonMetaSpec("dungeon_defence", "special_gate_of_darkness", "Gate of Darkness", "Special", 9, 2, "defence", "#381c36", "#5e315b", "Defend the dimensional rift against waves of Demon invaders."),
)

META_BY_BASE: dict[str, DungeonMetaSpec] = {m.base_key: m for m in DUNGEON_META_SPECS}

# Known KOG ClientScript typos in READY_NPC / NPC_GROUP
NPC_ENUM_ALIASES: dict[str, str] = {
    "NUI_NUI_GHOST_CLOWN_THUNDER": "NUI_GHOST_CLOWN_THUNDER",
    "NUI_RASH_BUGI_TROG": "NUI_RASH_BUGI_TROCK",
    "NUI_LIZARDMAN_SAURUS_KING": "NUI_LIZARDMAN_SAURUS",
}

CLEAR_CONDITION_MAP: dict[str, int] = {
    "CC_KILL_ALL_ACTIVE_NPC": 0,
    "CC_KILL_KEYCODE_NPC": 1,
    "CC_KILL_KEYCODE_NPC_ANY": 2,
    "CC_KILL_NPC_TYPE": 3,
    "CC_KILL_ALL_ACTIVE_NPC_STAGE": 4,
    "CC_PORTAL_LINE_SET": 5,
    "CC_TIME": 6,
    "CC_KILL_KEYCODE_NPC_COUNT": 7,
    "CC_KILL_NPC_TYPE_COUNT": 8,
}

CLEAR_TYPE_MAP: dict[str, int] = {
    "CT_SUB_STAGE": 0,
    "CT_STAGE": 1,
    "CT_STAGE_FORCE": 2,
    "CT_STAGE_SECRET": 3,
    "CT_GAME": 4,
    "CT_FAILURE": 5,
}

GO_TYPE_MAP: dict[str, str] = {
    "GT_NONE": "none",
    "GT_RIGHT": "right",
    "GT_LEFT": "left",
    "GT_UP": "up",
    "GT_DOWN": "down",
}


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")


def _strip_lua_comments(text: str) -> str:
    text = re.sub(r"--\[\[.*?\]\]", "", text, flags=re.S)
    text = re.sub(r"--[^\n]*", "", text)
    return text


def _extract_brace_block(text: str, open_idx: int) -> tuple[str, int]:
    """Returns `(block_including_braces, close_idx_exclusive)` starting from `{`."""
    depth = 0
    in_str: str | None = None
    i = open_idx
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
                    return text[open_idx : i + 1], i + 1
        i += 1
    return text[open_idx:], n


def _verify_glb(glb_bytes: bytes) -> tuple[int, int, int]:
    if len(glb_bytes) < 28 or glb_bytes[:4] != b"glTF":
        raise ValueError("Invalid GLB magic")
    json_len = struct.unpack_from("<I", glb_bytes, 12)[0]
    gltf = json.loads(glb_bytes[20 : 20 + json_len].decode("utf-8"))
    return (
        len(gltf.get("meshes", [])),
        len(gltf.get("images", [])),
        len(gltf.get("animations", [])),
    )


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


def _parse_enum_table(enum_lua: pathlib.Path, table_name: str) -> dict[str, int]:
    """Parses `WORLD_ID = { WI_FOO = 123, ... }` from KOG `Enum.lua`."""
    txt = _strip_lua_comments(enum_lua.read_text(encoding="utf-8-sig", errors="replace"))
    m = re.search(rf"\b{table_name}\s*=\s*\{{", txt)
    if not m:
        return {}
    blk, _ = _extract_brace_block(txt, m.end() - 1)
    out: dict[str, int] = {}
    cur_val = 0
    for line in blk.splitlines():
        s = line.strip()
        if not s or s in ("{", "}"):
            continue
        em = re.match(r"([A-Z0-9_]+)\s*=\s*(-?\d+)", s)
        if em:
            cur_val = int(em.group(2))
            out[em.group(1)] = cur_val
            cur_val += 1
            continue
        bare = re.match(r"([A-Z0-9_]+)\s*,", s)
        if bare:
            out[bare.group(1)] = cur_val
            cur_val += 1
    return out


# ---------------------------------------------------------------------------
# World & LineMap Extraction (Preserving LINE_SET for Dungeon Curtains!)
# ---------------------------------------------------------------------------
def parse_dungeon_world_lua(lua_text: str, default_sky: str, default_fog: str) -> dict[str, Any]:
    txt = _strip_lua_comments(lua_text)
    lm_m = re.search(r'SetLineMap\s*\(\s*"([^"]+)"\s*\)', txt)
    bgm_m = re.search(r'SetBGM\s*\(\s*"([^"]+)"\s*\)', txt)
    light_pos = _parse_vec3_args(txt, "SetLightPos") or (500.0, 1000.0, -2000.0)

    light_color_hex = "#fff8ec"
    lc_m = re.search(
        r"SetLightColor_LUA\s*\(\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)\s*,\s*([-+0-9.eE]+)",
        txt,
    )
    if lc_m:
        light_color_hex = _rgb_floats_to_hex(
            float(lc_m.group(1)), float(lc_m.group(2)), float(lc_m.group(3))
        )

    fog_hex = default_fog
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
        if r_f + g_f + b_f > 0.08:
            fog_hex = _rgb_floats_to_hex(r_f, g_f, b_f)

    instances: list[dict[str, Any]] = []
    for s_idx, blk in enumerate(txt.split("CreateSkyDome()")[1:]):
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

    for o_idx, blk in enumerate(txt.split("CreateObjectMesh()")[1:]):
        m_mesh = re.search(r'SetXMesh\s*\(\s*"([^"]+)"\s*\)', blk)
        if not m_mesh:
            continue
        mesh_name = m_mesh.group(1)
        pos = _parse_vec3_args(blk, "SetPos") or (0.0, 0.0, 0.0)
        rot = _parse_vec3_args(blk, "SetAngleDegree") or (0.0, 0.0, 0.0)
        scl = _parse_vec3_args(blk, "SetScale") or (1.0, 1.0, 1.0)
        alpha = ("SetAlphaObject( true )" in blk) or ("SetAlphaObject(true)" in blk) or ("bAlphaBlend = true" in blk)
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
            "sky_color": default_sky,
            "fog_color": fog_hex,
            "fog_near": fog_near,
            "fog_far": fog_far,
            "light_color": light_color_hex,
            "light_pos": [round(light_pos[0], 2), round(light_pos[1], 2), round(light_pos[2], 2)],
        },
    }


def parse_dungeon_linemap_lua(
    lua_text: str, world_id: int, world_enum: str, source_name: str
) -> dict[str, Any]:
    """Parses full dungeon LineMap including `LINE_SET`, `AddStartPos`, `LT_WALL`, `LT_POTAL`, `LT_JUMP_UP_*`."""
    txt = _strip_lua_comments(lua_text)
    lh_m = re.search(r"SetLandHeight\s*\(\s*([-+0-9.eE]+)\s*\)", txt)
    land_height = float(lh_m.group(1)) if lh_m else 0.0

    start_positions: list[dict[str, Any]] = []
    for sm in re.finditer(
        r"AddStartPos\s*\(\s*(-?\d+)\s*,\s*D3DXVECTOR3\s*\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\)\s*,\s*(true|false)\s*,\s*(-?\d+)\s*\)",
        txt,
        re.I,
    ):
        start_positions.append(
            {
                "index": int(sm.group(1)),
                "pos": [
                    round(float(sm.group(2)), 2),
                    round(float(sm.group(3)), 2),
                    round(float(sm.group(4)), 2),
                ],
                "is_right": sm.group(5).lower() == "true",
                "line_index": int(sm.group(6)),
            }
        )

    segments: list[dict[str, Any]] = []
    for blk in txt.split("AddLine_LUA")[1:]:
        open_brace = blk.find("{")
        if open_brace == -1:
            continue
        body, _ = _extract_brace_block(blk, open_brace)
        enabled = not bool(re.search(r"ENABLE\s*=\s*FALSE", body))
        m_num = re.search(r"LINE_NUM\s*=\s*(-?\d+)", body)
        m_before = re.search(r"BEFORE_LINE\s*=\s*(-?\d+)", body)
        m_next = re.search(r"NEXT_LINE\s*=\s*(-?\d+)", body)
        m_set = re.search(r"LINE_SET\s*=\s*(-?\d+)", body)
        m_start = re.search(
            r"START_POS\s*=\s*D3DXVECTOR3\s*\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\)", body
        )
        m_end = re.search(
            r"END_POS\s*=\s*D3DXVECTOR3\s*\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\)", body
        )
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
        elif "LT_MONSTER_ROAD" in body:
            ltype = 7
        elif "LT_UNIT_ROAD" in body:
            ltype = 8
        if not enabled:
            continue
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
                "line_set": int(m_set.group(1)) if m_set else 0,
                "before_line": int(m_before.group(1)) if m_before else -1,
                "next_line": int(m_next.group(1)) if m_next else -1,
                "start": [
                    round(float(m_start.group(1)), 2),
                    round(float(m_start.group(2)), 2),
                    round(float(m_start.group(3)), 2),
                ],
                "end": [
                    round(float(m_end.group(1)), 2),
                    round(float(m_end.group(2)), 2),
                    round(float(m_end.group(3)), 2),
                ],
                "can_pass": can_pass,
                "can_down": can_down,
                "teleport_line": int(m_tp.group(1)) if m_tp else -1,
                "potal_group": int(m_pg.group(1)) if m_pg else 0,
                "stop_factor": float(m_sf.group(1)) if m_sf else 1.0,
                "speed": float(m_speed.group(1)) if m_speed else 0.0,
            }
        )

    walkable = [s for s in segments if s["line_type"] in (0, 2, 4, 5, 8)] or segments
    walkable_line_nums = {s["line_num"] for s in walkable}
    # Default player spawn: lowest index in start_positions lying on a PLAYER-WALKABLE segment
    # (NEVER `LT_MONSTER_ROAD` type 7 or `LT_WALL` type 1, fixing worlds 289, 379, 441, 446, 465, 541!)
    walkable_starts = [
        sp for sp in start_positions if sp["line_index"] in walkable_line_nums
    ]
    if walkable_starts:
        sp0 = min(walkable_starts, key=lambda s: s["index"])
        spawn = list(sp0["pos"])
    elif walkable:
        leftmost = min(walkable, key=lambda s: min(s["start"][0], s["end"][0]))
        spawn = [
            round((leftmost["start"][0] + leftmost["end"][0]) * 0.5, 2),
            round(max(leftmost["start"][1], leftmost["end"][1]) + 10.0, 2),
            round((leftmost["start"][2] + leftmost["end"][2]) * 0.5, 2),
        ]
    else:
        spawn = [0.0, round(land_height + 20.0, 2), 0.0]

    xs = [p for s in walkable for p in (s["start"][0], s["end"][0])] or [0.0]
    ys = [p for s in walkable for p in (s["start"][1], s["end"][1])] or [0.0]

    return {
        "world_id": world_id,
        "world_enum": world_enum,
        "source": source_name,
        "land_height": round(land_height, 2),
        "spawn": spawn,
        "start_positions": start_positions,
        "segments": segments,
        "metrics": {
            "width_m": round((max(xs) - min(xs)) * 0.01, 1),
            "height_m": round((max(ys) - min(ys)) * 0.01, 1),
            "min_x": round(min(xs), 2),
            "max_x": round(max(xs), 2),
            "segment_count": len(segments),
            "walkable_count": len(walkable),
        },
    }


# ---------------------------------------------------------------------------
# Dungeon Script Parser (Full Stages, Sub-Stages, Curtains, Clear Conds, NPC_GROUP0..N)
# ---------------------------------------------------------------------------
def _parse_npc_group_entries(
    group_blk: str,
    npc_enum_to_id: dict[str, int],
    start_pos_map: dict[int, dict[str, Any]],
    fallback_pos: list[float],
    default_npc_lv: int,
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    i = 1  # skip outer '{'
    n = len(group_blk) - 1
    while i < n:
        pos = group_blk.find("{", i, n)
        if pos == -1:
            break
        entry_blk, end_i = _extract_brace_block(group_blk, pos)
        i = end_i

        nm = re.search(r'NPC_ID\s*=\s*NPC_UNIT_ID\["([^"]+)"\]', entry_blk)
        if not nm:
            continue
        raw_enum = nm.group(1)
        enum_name = NPC_ENUM_ALIASES.get(raw_enum, raw_enum)
        npc_id = npc_enum_to_id.get(enum_name)
        if npc_id is None:
            continue

        # START_POS = { 2, } or { 2, 3, }
        sp_id = 1
        spm = re.search(r"START_POS\s*=\s*\{([^}]*)\}", entry_blk)
        if spm:
            nums = re.findall(r"-?\d+", spm.group(1))
            if nums:
                sp_id = int(nums[0])

        sp_entry = start_pos_map.get(sp_id)
        xyz = list(sp_entry["pos"]) if sp_entry else list(fallback_pos)
        default_right = bool(sp_entry["is_right"]) if sp_entry else False

        rm = re.search(r"\bIS_RIGHT\s*=\s*(TRUE|FALSE)", entry_blk)
        is_right = (rm.group(1) == "TRUE") if rm else default_right

        am = re.search(r"\bACTIVE\s*=\s*(TRUE|FALSE)", entry_blk)
        active = (am.group(1) != "FALSE") if am else True

        gm = re.search(r"\bGAGE_BAR\s*=\s*(TRUE|FALSE)", entry_blk)
        gage_bar = (gm.group(1) == "TRUE") if gm else False

        sgm = re.search(r"\bSHOW_GAGE\s*=\s*(TRUE|FALSE)", entry_blk)
        show_gage = (sgm.group(1) != "FALSE") if sgm else True

        ndm = re.search(r"\bNO_DROP\s*=\s*(TRUE|FALSE)", entry_blk)
        no_drop = (ndm.group(1) == "TRUE") if ndm else False

        kcm = re.search(r"\bKEY_CODE\s*=\s*(-?\d+)", entry_blk)
        key_code = int(kcm.group(1)) if kcm else -1

        fcm = re.search(r"\bFOCUS_CAMERA\s*=\s*(TRUE|FALSE)", entry_blk)
        focus_camera = (fcm.group(1) == "TRUE") if fcm else gage_bar

        sbm = re.search(r"\bSHOW_BOSS_NAME\s*=\s*(TRUE|FALSE)", entry_blk)
        show_boss_name = (sbm.group(1) == "TRUE") if sbm else gage_bar

        ssbm = re.search(r"\bSHOW_SUB_BOSS_NAME\s*=\s*(TRUE|FALSE)", entry_blk)
        show_sub_boss_name = (ssbm.group(1) == "TRUE") if ssbm else False

        bhlm = re.search(r"\bBOSS_GAGE_HP_LINES\s*=\s*(\d+)", entry_blk)
        boss_hp_lines = int(bhlm.group(1)) if bhlm else (3 if show_boss_name else 1)

        lvm = re.search(r"\bLEVEL\s*=\s*(\d+)", entry_blk)
        level = int(lvm.group(1)) if lvm else default_npc_lv

        out.append(
            {
                "npc_id": npc_id,
                "npc_enum": enum_name,
                "level": max(1, level),
                "start_pos_id": sp_id,
                "pos": xyz,
                "is_right": is_right,
                "active": active,
                "boss_gauge": gage_bar or show_boss_name,
                "show_boss_name": show_boss_name,
                "show_sub_boss_name": show_sub_boss_name,
                "boss_hp_lines": max(1, boss_hp_lines),
                "show_gage": show_gage,
                "no_drop": no_drop,
                "key_code": key_code,
                "focus_camera": focus_camera,
            }
        )
    return out


def parse_dungeon_script_lua(
    lua_path: pathlib.Path,
    world_enum_to_id: dict[str, int],
    npc_enum_to_id: dict[str, int],
    linemaps_by_world_id: dict[int, dict[str, Any]],
    default_npc_lv: int,
) -> dict[str, Any]:
    txt = _strip_lua_comments(lua_path.read_text(encoding="utf-8-sig", errors="replace"))

    # 1. DUNGEON_MAP (minimap room graph)
    dungeon_map: list[dict[str, Any]] = []
    dm_m = re.search(r"\bDUNGEON_MAP\s*=\s*\{", txt)
    if dm_m:
        dm_blk, _ = _extract_brace_block(txt, dm_m.end() - 1)
        for st_m in re.finditer(r"\bSTAGE(\d+)\s*=\s*\{", dm_blk):
            s_idx = int(st_m.group(1))
            s_blk, _ = _extract_brace_block(dm_blk, st_m.end() - 1)
            for sub_m in re.finditer(
                r"\bSUB_STAGE(\d+)\s*=\s*\{\s*(-?\d+)\s*,\s*(-?\d+)(?:\s*,\s*(TRUE|FALSE))?",
                s_blk,
            ):
                dungeon_map.append(
                    {
                        "stage_idx": s_idx,
                        "sub_stage_idx": int(sub_m.group(1)),
                        "x": int(sub_m.group(2)),
                        "y": int(sub_m.group(3)),
                        "is_boss": sub_m.group(4) == "TRUE",
                    }
                )

    # 2. All STAGE<n> blocks
    stages: list[dict[str, Any]] = []
    # Restrict search to STAGE_LIST block so helper functions at bottom never collide
    sl_m = re.search(r"\bSTAGE_LIST\s*=\s*\{", txt)
    stage_scope = _extract_brace_block(txt, sl_m.end() - 1)[0] if sl_m else txt

    # Locate top-level STAGE<n> inside STAGE_LIST (depth == 1)
    # Using brace-aware scanner avoids matching STAGE0 inside DUNGEON_MAP!
    inner = stage_scope[1:-1]
    idx = 0
    n = len(inner)
    while idx < n:
        # Find next identifier = {
        m = re.search(r"\b(DUNGEON_MAP|STAGE(\d+))\s*=\s*\{", inner[idx:])
        if not m:
            break
        key = m.group(1)
        open_pos = idx + m.end() - 1
        blk, next_idx = _extract_brace_block(inner, open_pos)
        idx = next_idx
        if key == "DUNGEON_MAP":
            continue
        stage_idx = int(m.group(2))

        wm = re.search(r'WORLD_ID\s*=\s*WORLD_ID\["([^"]+)"\]', blk)
        world_enum = wm.group(1) if wm else ""
        world_id = world_enum_to_id.get(world_enum, 0)
        lm = linemaps_by_world_id.get(world_id)
        start_pos_map = (
            {sp["index"]: sp for sp in lm["start_positions"]} if lm else {}
        )
        fallback_pos = lm["spawn"] if lm else [0.0, 0.0, 0.0]

        # READY_NPC
        ready_npc_ids: list[int] = []
        rnm = re.search(r"\bREADY_NPC\s*=\s*\{", blk)
        if rnm:
            rn_blk, _ = _extract_brace_block(blk, rnm.end() - 1)
            for en in re.findall(r'NPC_UNIT_ID\["([^"]+)"\]', rn_blk):
                nid = npc_enum_to_id.get(NPC_ENUM_ALIASES.get(en, en))
                if nid is not None and nid not in ready_npc_ids:
                    ready_npc_ids.append(nid)

        # SUB_STAGE<j> blocks inside this STAGE
        sub_stages: list[dict[str, Any]] = []
        s_inner = blk[1:-1]
        si = 0
        sn = len(s_inner)
        while si < sn:
            sub_m = re.search(r"\bSUB_STAGE(\d+)\s*=\s*\{", s_inner[si:])
            if not sub_m:
                break
            sub_idx = int(sub_m.group(1))
            sub_open = si + sub_m.end() - 1
            sub_blk, sub_next = _extract_brace_block(s_inner, sub_open)
            si = sub_next

            sls = re.search(r"\bSTART_LINE_SET\s*=\s*(-?\d+)", sub_blk)
            mls = re.search(r"\bMAIN_LINE_SET\s*=\s*(-?\d+)", sub_blk)
            els = re.search(r"\bEND_LINE_SET\s*=\s*(-?\d+)", sub_blk)
            gt_m = re.search(r'GO_TYPE\s*=\s*GO_TYPE\["([^"]+)"\]', sub_blk)

            # CURTAIN_GROUP
            curtains: list[dict[str, Any]] = []
            cg_m = re.search(r"\bCURTAIN_GROUP\s*=\s*\{", sub_blk)
            if cg_m:
                cg_blk, _ = _extract_brace_block(sub_blk, cg_m.end() - 1)
                ci = 1
                while ci < len(cg_blk) - 1:
                    cpos = cg_blk.find("{", ci, len(cg_blk) - 1)
                    if cpos == -1:
                        break
                    cb, cend = _extract_brace_block(cg_blk, cpos)
                    ci = cend
                    lim = re.search(r"\bLINE_INDEX\s*=\s*(-?\d+)", cb)
                    if not lim:
                        continue
                    curtains.append(
                        {
                            "line_index": int(lim.group(1)),
                            "at_start": bool(re.search(r"\bAT_START\s*=\s*TRUE", cb)),
                            "look_left": bool(re.search(r"\bLOOK_LEFT\s*=\s*TRUE", cb)),
                        }
                    )

            # CLEAR_COND<k>
            clear_conds: list[dict[str, Any]] = []
            for cc_m in re.finditer(r"\bCLEAR_COND(\d+)\s*=\s*\{", sub_blk):
                cc_idx = int(cc_m.group(1))
                cc_blk, _ = _extract_brace_block(sub_blk, cc_m.end() - 1)
                cond_m = re.search(r'CLEAR_CONDITION\["([^"]+)"\]', cc_blk)
                cond_name = cond_m.group(1) if cond_m else "CC_KILL_ALL_ACTIVE_NPC"
                cond_code = CLEAR_CONDITION_MAP.get(cond_name, 0)

                target_npc_ids: list[int] = []
                nid_m = re.search(r"\bNPC_ID\s*=\s*\{", cc_blk)
                if nid_m:
                    nb, _ = _extract_brace_block(cc_blk, nid_m.end() - 1)
                    for en in re.findall(r'NPC_UNIT_ID\["([^"]+)"\]', nb):
                        nid = npc_enum_to_id.get(NPC_ENUM_ALIASES.get(en, en))
                        if nid is not None:
                            target_npc_ids.append(nid)

                key_codes: list[int] = []
                kc_blk_m = re.search(r"\bKEY_CODE\s*=\s*\{([^}]*)\}", cc_blk)
                if kc_blk_m:
                    key_codes = [int(x) for x in re.findall(r"-?\d+", kc_blk_m.group(1))]

                portal_ls_m = re.search(r"\bPORTAL_LINE_INDEX\s*=\s*(-?\d+)", cc_blk)
                clear_time_m = re.search(r"\bCLEAR_TIME\s*=\s*([0-9.]+)", cc_blk)

                next_stages: list[dict[str, Any]] = []
                for ns_m in re.finditer(
                    r'NEXT_STAGE\d*\s*=\s*\{\s*CLEAR_TYPE\["([^"]+)"\]\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(\d+)',
                    cc_blk,
                ):
                    next_stages.append(
                        {
                            "clear_type": CLEAR_TYPE_MAP.get(ns_m.group(1), 1),
                            "clear_type_name": ns_m.group(1),
                            "next_stage_idx": int(ns_m.group(2)),
                            "next_sub_stage_idx": int(ns_m.group(3)),
                            "rate": int(ns_m.group(4)),
                        }
                    )

                clear_conds.append(
                    {
                        "cond_idx": cc_idx,
                        "condition": cond_name,
                        "condition_code": cond_code,
                        "target_npc_ids": target_npc_ids,
                        "key_codes": key_codes,
                        "portal_line_index": int(portal_ls_m.group(1)) if portal_ls_m else -1,
                        "clear_time_secs": float(clear_time_m.group(1)) if clear_time_m else 0.0,
                        "next_stages": next_stages,
                    }
                )

            # NPC_GROUP or NPC_GROUP0..N (fixing Sander's multi-variant groups!)
            npc_groups: list[list[dict[str, Any]]] = []
            for ng_m in re.finditer(r"\bNPC_GROUP(\d*)\s*=\s*\{", sub_blk):
                ng_blk, _ = _extract_brace_block(sub_blk, ng_m.end() - 1)
                parsed_group = _parse_npc_group_entries(
                    ng_blk, npc_enum_to_id, start_pos_map, fallback_pos, default_npc_lv
                )
                if parsed_group:
                    npc_groups.append(parsed_group)

            primary_npcs = npc_groups[0] if npc_groups else []

            sub_stages.append(
                {
                    "sub_stage_idx": sub_idx,
                    "start_line_set": int(sls.group(1)) if sls else -1,
                    "main_line_set": int(mls.group(1)) if mls else 0,
                    "end_line_set": int(els.group(1)) if els else -1,
                    "go_type": GO_TYPE_MAP.get(gt_m.group(1), "right") if gt_m else "right",
                    "curtains": curtains,
                    "clear_conds": clear_conds,
                    "npcs": primary_npcs,
                    "variant_group_count": len(npc_groups),
                }
            )

        sub_stages.sort(key=lambda s: s["sub_stage_idx"])
        stages.append(
            {
                "stage_idx": stage_idx,
                "world_id": world_id,
                "world_enum": world_enum,
                "ready_npc_ids": ready_npc_ids,
                "sub_stages": sub_stages,
            }
        )

    stages.sort(key=lambda s: s["stage_idx"])
    return {"dungeon_map": dungeon_map, "stages": stages}


# ---------------------------------------------------------------------------
# Mob Lua + Binary KSM Hitbox & Rig Extractor
# ---------------------------------------------------------------------------
def _parse_xet_overrides(raw: bytes | None) -> dict[str, str]:
    if not raw:
        return {}
    txt = raw.decode("utf-8-sig", errors="replace")
    out: dict[str, str] = {}
    for m in re.finditer(r'AddChangeTexture\s*\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)', txt):
        out[m.group(1).lower()] = m.group(2)
    return out


def _apply_tex_overrides(meshes: list[XMesh], ov: dict[str, str]) -> list[XMesh]:
    if not ov:
        return meshes
    out: list[XMesh] = []
    for xm in meshes:
        new_mats = []
        for mat in xm.materials:
            if mat.texture and mat.texture.lower() in ov:
                new_mats.append(dataclasses.replace(mat, texture=ov[mat.texture.lower()]))
            else:
                new_mats.append(mat)
        out.append(dataclasses.replace(xm, materials=new_mats))
    return out


def _eval_lua_num(expr: str, phys: dict[str, float]) -> float | None:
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


def _map_react_type(kog_rt: str, back_y: float) -> str:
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
    if back_y >= 900.0:
        return "launch"
    return "flinch"


def parse_mob_lua(lua_text: str) -> dict[str, Any]:
    txt = _strip_lua_comments(lua_text)

    # INIT_SYSTEM
    unit_width = 65.0
    unit_height = 140.0
    unit_scale = 1.0
    sm = re.search(r"\bINIT_SYSTEM\s*=\s*\{", txt)
    if sm:
        sblk, _ = _extract_brace_block(txt, sm.end() - 1)
        m = re.search(r"\bUNIT_WIDTH\s*=\s*([0-9.]+)", sblk)
        if m:
            unit_width = float(m.group(1))
        m = re.search(r"\bUNIT_HEIGHT\s*=\s*([0-9.]+)", sblk)
        if m:
            unit_height = float(m.group(1))
        m = re.search(r"\bUNIT_SCALE\s*=\s*([0-9.]+)", sblk)
        if m:
            unit_scale = float(m.group(1))

    # INIT_MOTION
    motion_file = ""
    xet_files: list[str] = []
    mm = re.search(r"\bINIT_MOTION\s*=\s*\{", txt)
    if mm:
        mblk, _ = _extract_brace_block(txt, mm.end() - 1)
        fm = re.search(r'\bMOTION_FILE_NAME\s*=\s*"([^"]+)"', mblk)
        if fm:
            motion_file = fm.group(1)
        for xm in re.finditer(r'(?:CHANGE_TEX_XET|MOTION_ANI_TEX_XET)\s*=\s*"([^"]+)"', mblk):
            if xm.group(1) not in xet_files:
                xet_files.append(xm.group(1))

    # INIT_PHYSIC
    phys = {
        "WALK_SPEED": 360.0,
        "RUN_SPEED": 560.0,
        "JUMP_SPEED": 1400.0,
        "G_ACCEL": 4000.0,
        "MAX_G_SPEED": -2000.0,
    }
    pm = re.search(r"\bINIT_PHYSIC\s*=\s*\{", txt)
    if pm:
        pblk, _ = _extract_brace_block(txt, pm.end() - 1)
        for k, v in re.findall(r"([A-Z0-9_]+)\s*=\s*(-?[0-9]+(?:\.[0-9]+)?)", pblk):
            phys[k] = float(v)

    # INIT_COMPONENT (weapons, attachments, fall_down, super_armor, defence, scale)
    weapons: list[dict[str, Any]] = []
    fall_down = True
    defence_rate = 0.0
    hitted_type = "HTD_MEAT"
    cm = re.search(r"\bINIT_COMPONENT\s*=\s*\{", txt)
    if cm:
        cblk, _ = _extract_brace_block(txt, cm.end() - 1)
        if re.search(r"\bFALL_DOWN\s*=\s*FALSE", cblk):
            fall_down = False
        drm = re.search(r"\bDEFENCE_RATE\s*=\s*([0-9.]+)", cblk)
        if drm:
            defence_rate = float(drm.group(1))
        htm = re.search(r'HITTED_TYPE\["([^"]+)"\]', cblk)
        if htm:
            hitted_type = htm.group(1)
        # Parse WEAPON0..N blocks
        for wm in re.finditer(r"\bWEAPON\d+\s*=\s*\{", cblk):
            wblk, _ = _extract_brace_block(cblk, wm.end() - 1)
            fn = re.search(r'WEAPON_FILE_NAME\s*=\s*"([^"]+)"', wblk)
            bn = re.search(r'WEAPON_BONE_NAME\s*=\s*"([^"]+)"', wblk)
            if fn and bn:
                sx = re.search(r"WEAPON_SCALE_X\s*=\s*([0-9.]+)", wblk)
                sy = re.search(r"WEAPON_SCALE_Y\s*=\s*([0-9.]+)", wblk)
                sz = re.search(r"WEAPON_SCALE_Z\s*=\s*([0-9.]+)", wblk)
                weapons.append(
                    {
                        "file": fn.group(1),
                        "bone": bn.group(1),
                        "scale": [
                            float(sx.group(1)) if sx else 1.0,
                            float(sy.group(1)) if sy else 1.0,
                            float(sz.group(1)) if sz else 1.0,
                        ],
                    }
                )
        for am in re.finditer(r"\bATTACH_MESH\d*\s*=\s*\{", cblk):
            ablk, _ = _extract_brace_block(cblk, am.end() - 1)
            fn = re.search(r'ATTACH_MESH_NAME\s*=\s*"([^"]+)"', ablk)
            bn = re.search(r'ATTACH_BONE_NAME\s*=\s*"([^"]+)"', ablk)
            if fn and bn:
                weapons.append({"file": fn.group(1), "bone": bn.group(1), "scale": [1.0, 1.0, 1.0]})

    # INIT_AI
    ai = {
        "target_near_range": 650.0,
        "target_range": 1350.0,
        "target_lost_range": 1900.0,
        "dest_gap": 130.0,
        "move_gap": 150.0,
        "patrol_range": 420.0,
        "can_jump": True,
        "fly_unit": False,
    }
    aim = re.search(r"\bINIT_AI\s*=\s*\{", txt)
    if aim:
        ablk, _ = _extract_brace_block(txt, aim.end() - 1)
        for key, lua_k in (
            ("target_near_range", "TARGET_NEAR_RANGE"),
            ("target_range", "TARGET_RANGE"),
            ("target_lost_range", "TARGET_LOST_RANGE"),
            ("dest_gap", "DEST_GAP"),
            ("move_gap", "MOVE_GAP"),
            ("patrol_range", "PATROL_RANGE"),
        ):
            km = re.search(rf"\b{lua_k}\s*=\s*([0-9.]+)", ablk)
            if km:
                ai[key] = float(km.group(1))
        if re.search(r"\bFLY_UNIT\s*=\s*TRUE", ablk):
            ai["fly_unit"] = True
        if re.search(r"\bUP_JUMP_RATE\s*=\s*0\b", ablk):
            ai["can_jump"] = False

    # Collect state cooldowns from INIT_STATE + trigger distances from CT_* blocks
    state_cooldowns: dict[str, float] = {}
    ism = re.search(r"\bINIT_STATE\s*=\s*\{", txt)
    if ism:
        isblk, _ = _extract_brace_block(txt, ism.end() - 1)
        for stm in re.finditer(
            r'STATE_NAME\s*=\s*"([^"]+)"[^}]*?STATE_COOL_TIME\s*=\s*([0-9.]+)', isblk
        ):
            state_cooldowns[stm.group(1)] = float(stm.group(2))

    # Map state_name -> max trigger DISTANCE_TO_TARGET_NEAR from CT_<state>
    trigger_ranges: dict[str, float] = {}
    for ctm in re.finditer(
        r'SCT_CONDITION_TABLE"\s*\]\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"', txt
    ):
        target_state, ct_name = ctm.group(1), ctm.group(2)
        cbm = re.search(rf"\b{re.escape(ct_name)}\s*=\s*\{{", txt)
        if cbm:
            cblk, _ = _extract_brace_block(txt, cbm.end() - 1)
            dm = re.search(r"\bDISTANCE_TO_TARGET_NEAR\s*=\s*([0-9.]+)", cblk)
            if dm:
                trigger_ranges[target_state] = max(
                    trigger_ranges.get(target_state, 0.0), float(dm.group(1))
                )

    # Parse all attack states with ATTACK_TIME* / DAMAGE_DATA / DAMAGE_EFFECT + state SOUND_PLAY* cues
    attack_states: list[dict[str, Any]] = []
    seen_anims: set[str] = set()
    hurt_sounds: list[str] = []
    die_sounds: list[str] = []
    intro_sounds: list[str] = []
    sound_play_re = re.compile(
        r'SOUND_PLAY\d*\s*=\s*\{\s*([0-9.]+)\s*,\s*"([^"]+\.(?:ogg|wav))"',
        re.IGNORECASE,
    )
    state_re = re.compile(r"^([A-Za-z0-9_]+)\s*=\s*\{", re.M)
    for m in state_re.finditer(txt):
        st_name = m.group(1)
        if st_name.startswith("INIT_"):
            continue
        blk, _ = _extract_brace_block(txt, m.end() - 1)
        am = re.search(r'\bANIM_NAME\s*=\s*"([^"]+)"', blk)
        if not am:
            continue
        anim_name = am.group(1).strip()
        if not anim_name:
            continue

        state_cues = [
            (round(float(sm.group(1)), 3), sm.group(2).strip())
            for sm in sound_play_re.finditer(blk)
        ]
        st_low = st_name.lower()
        anim_low = anim_name.lower()
        if state_cues:
            if any(k in st_low or k in anim_low for k in ("die", "dying", "destroy", "break", "broken")):
                for _, sf in state_cues:
                    if sf not in die_sounds:
                        die_sounds.append(sf)
            elif any(k in st_low or k in anim_low for k in ("damage", "hitted", "down")):
                for _, sf in state_cues:
                    if sf not in hurt_sounds:
                        hurt_sounds.append(sf)
            elif any(k in st_low or k in anim_low for k in ("start", "ready", "waitstart")):
                for _, sf in state_cues:
                    if sf not in intro_sounds:
                        intro_sounds.append(sf)

        atk_pairs: list[tuple[int, float, float]] = []
        for tm in re.finditer(r"ATTACK_TIME(\d*)\s*=\s*\{\s*([0-9.]+)\s*,\s*([0-9.]+)", blk):
            tidx = int(tm.group(1)) if tm.group(1) else 0
            t0 = float(tm.group(2))
            t1 = float(tm.group(3))
            if t1 > 10.0:
                t1 = round(t0 + 0.35, 3)
            if t1 > t0:
                atk_pairs.append((tidx, round(t0, 3), round(t1, 3)))
        atk_pairs.sort(key=lambda x: (x[0], x[1]))

        has_damage_data = bool(re.search(r"\bDAMAGE_DATA\s*=\s*\{", blk))
        has_effect_atk = bool(re.search(r"\b(?:CREATE_DAMAGE_EFFECT|DAMAGE_EFFECT|EFFECT_SET)\b", blk))
        if not atk_pairs and not has_damage_data and not has_effect_atk:
            continue
        if anim_name in ("Wait", "Walk", "Dash", "JumpUp", "JumpDown", "Start", "Win"):
            continue

        # DISABLE_ATTACK_BOX
        disabled_boxes: list[str] = []
        dabm = re.search(r"\bDISABLE_ATTACK_BOX\s*=\s*\{", blk)
        if dabm:
            dablk, _ = _extract_brace_block(blk, dabm.end() - 1)
            disabled_boxes = re.findall(r'"([^"]+)"', dablk)

        super_armor = bool(re.search(r"\bSUPER_ARMOR\s*=\s*\{", blk))
        damage_mult = 1.0
        damage_type = "DT_PHYSIC"
        hit_type = "HT_SWORD_SLASH"
        kog_react = "RT_SMALL_DAMAGE"
        back_x = 320.0
        back_y = 0.0
        force_down = 12.0
        stop_time = 0.06

        ddm = re.search(r"\bDAMAGE_DATA\s*=\s*\{", blk)
        if ddm:
            dblk, _ = _extract_brace_block(blk, ddm.end() - 1)
            dtm = re.search(r'DAMAGE_TYPE\["([^"]+)"\]', dblk)
            if dtm:
                damage_type = dtm.group(1)
            htm = re.search(r'HIT_TYPE\["([^"]+)"\]', dblk)
            if htm:
                hit_type = htm.group(1)
            rtm = re.search(r'REACT_TYPE\["([^"]+)"\]', dblk)
            if rtm:
                kog_react = rtm.group(1)
            for dk in ("PHYSIC", "MAGIC"):
                dkm = re.search(rf"\b{dk}\s*=\s*([0-9.]+)", dblk)
                if dkm:
                    v = float(dkm.group(1))
                    if v > 0:
                        damage_mult = max(damage_mult, v) if dk == "MAGIC" and damage_mult != 1.0 else v
            bxm = re.search(r"\bBACK_SPEED_X\s*=\s*([^\n,}]+)", dblk)
            if bxm:
                ev = _eval_lua_num(bxm.group(1), phys)
                if ev is not None:
                    back_x = abs(ev)
            bym = re.search(r"\bBACK_SPEED_Y\s*=\s*([^\n,}]+)", dblk)
            if bym:
                ev = _eval_lua_num(bym.group(1), phys)
                if ev is not None:
                    back_y = max(0.0, ev)
            fdm = re.search(r"\bFORCE_DOWN\s*=\s*([0-9.]+)", dblk)
            if fdm:
                force_down = float(fdm.group(1))
            stm = re.search(r"\bSTOP_TIME_DEF\s*=\s*([0-9.]+)", dblk)
            if stm:
                stop_time = float(stm.group(1))

        windows = [[t0, t1] for _, t0, t1 in atk_pairs] if atk_pairs else [[0.35, 0.72]]
        is_ranged = has_effect_atk and not atk_pairs
        trig_range = trigger_ranges.get(st_name, 520.0 if is_ranged else 240.0)
        dedup_key = f"{st_name}:{anim_name}"
        if dedup_key in seen_anims:
            continue
        seen_anims.add(dedup_key)

        attack_states.append(
            {
                "state_name": st_name,
                "anim_name": anim_name,
                "attack_windows": windows,
                "disable_attack_boxes": disabled_boxes,
                "damage_mult": round(max(0.25, min(6.0, damage_mult)), 2),
                "damage_type": damage_type,
                "hit_type": hit_type,
                "reaction_type": _map_react_type(kog_react, back_y),
                "back_speed_x": round(back_x, 1),
                "back_speed_y": round(back_y, 1),
                "force_down": round(force_down, 1),
                "stop_time": round(max(0.03, min(0.25, stop_time)), 3),
                "super_armor": super_armor,
                "is_ranged": is_ranged,
                "trigger_range": round(trig_range, 1),
                "cooldown": round(state_cooldowns.get(st_name, 2.2 if is_ranged else 1.4), 2),
                "sound_cues": [[t_s, fn] for t_s, fn in state_cues[:4]],
            }
        )

    # Cap to 8 distinct attack patterns per mob (prioritizing named combos/skills & ranged)
    attack_states = attack_states[:8]

    return {
        "unit_width": round(unit_width, 1),
        "unit_height": round(unit_height, 1),
        "unit_scale": round(unit_scale, 3),
        "motion_file": motion_file,
        "xet_files": xet_files,
        "weapons": weapons,
        "physics": {
            "walk_speed": round(phys.get("WALK_SPEED", 360.0), 1),
            "run_speed": round(phys.get("RUN_SPEED", 560.0), 1),
            "jump_speed": round(phys.get("JUMP_SPEED", 1400.0), 1),
            "gravity": round(phys.get("G_ACCEL", 4000.0), 1),
        },
        "fall_down": fall_down,
        "defence_rate": round(defence_rate, 1),
        "hitted_type": hitted_type,
        "ai": ai,
        "attack_states": attack_states,
        "sfx": {
            "hurt": hurt_sounds[:3],
            "die": die_sounds[:3],
            "intro": intro_sounds[:2],
        },
    }


def _select_mob_clips(ksm_clips: list, attack_anims: set[str]) -> list:
    """Selects essential locomotion, attack, damage, and death clips for a dungeon mob GLB."""
    wanted_exact = {
        "wait", "wait01", "wait1", "walk", "dash", "run",
        "jumpup", "jumpdown", "jumplanding", "start", "win",
        "damagesmall", "damagesmallfront", "damagebig", "damagebigfront",
        "damageair", "damageairup", "damageairdown", "damageairfall",
        "damagedownfront", "standupfront", "die", "dying", "dyingfront", "dyinglandfront",
        "open", "destroy", "broken", "break",
    } | {a.lower() for a in attack_anims}

    selected = []
    seen: set[str] = set()
    for c in ksm_clips:
        low = c.name.lower()
        if low in wanted_exact or any(
            low.startswith(p)
            for p in ("wait", "walk", "dash", "attack", "combo", "damage", "die", "dying", "standup", "skill", "jump")
        ):
            if low not in seen:
                selected.append(c)
                seen.add(low)
    if not selected and ksm_clips:
        selected = [ksm_clips[0]]
    # Cap at 22 clips per mob so GLBs stay lean & quick to load
    return selected[:22]


def _extract_mob_rig_and_hitboxes(
    idx: KomIndex,
    motion_file: str,
    xet_files: list[str],
    weapons: list[dict[str, Any]],
    attack_anims: set[str],
    out_glb_path: pathlib.Path,
    force: bool,
) -> dict[str, Any]:
    raw = idx.read_bytes(motion_file)
    if raw is None:
        raise FileNotFoundError(f"Mob motion missing in KOM: {motion_file}")

    tex_ov: dict[str, str] = {}
    for xf in xet_files:
        tex_ov.update(_parse_xet_overrides(idx.read_bytes(xf)))

    hitboxes: dict[str, Any] = {
        "bounding_sphere": [0.0, 80.0, 0.0, 80.0],
        "collision_spheres": [],
        "attack_spheres": [],
        "attack_lines": [],
    }
    clip_durations: dict[str, float] = {}

    if raw.startswith(b"KSM "):
        ksm = parse_ksm(raw)
        hitboxes = extract_ksm_hitboxes(raw, ksm)
        chosen_clips = _select_mob_clips(ksm.clips, attack_anims)
        for c in chosen_clips:
            clip_durations[c.name] = round(max(0.15, c.duration_seconds), 3)

        # Also extract weapon ATTACK_LINE_START / ATTACK_LINE_END & meshes!
        weapon_parts: list[tuple[str, str, list[XMesh]]] = []
        for wi, w in enumerate(weapons):
            wraw = idx.read_bytes(w["file"])
            if not wraw:
                continue
            if wraw.startswith(b"KSM "):
                wksm = parse_ksm(wraw)
                whb = extract_ksm_hitboxes(wraw, wksm)
                for al in whb.get("attack_lines", []):
                    al["attach_bone"] = w["bone"]
                    al["weapon_scale"] = w["scale"]
                    hitboxes["attack_lines"].append(al)
                for asp in whb.get("attack_spheres", []):
                    asp["attach_bone"] = w["bone"]
                    hitboxes["attack_spheres"].append(asp)
                wskin, wrigid = extract_ksm_embedded_meshes(wraw, wksm, tex_ov)
                all_wmeshes = [xm for _, xms in (wskin + wrigid) for xm in xms]
                if all_wmeshes:
                    weapon_parts.append((f"Weapon{wi}", w["bone"], all_wmeshes))
            elif wraw.startswith(b"xof ") or wraw.startswith(b"KME "):
                try:
                    wmeshes = _apply_tex_overrides(parse_directx_x(wraw), tex_ov)
                    if wmeshes:
                        weapon_parts.append((f"Weapon{wi}", w["bone"], wmeshes))
                except Exception:
                    pass

        if force or not out_glb_path.exists():
            skinned_parts, rigid_parts = extract_ksm_embedded_meshes(raw, ksm, tex_ov)
            for pname, xms in rigid_parts:
                attach_target = (
                    xms[0].frame_name
                    if (xms and xms[0].frame_name.startswith("__bone_idx:"))
                    else next((b.name for b in ksm.bones if b.name == pname), ksm.bones[0].name if ksm.bones else "Scene_Root")
                )
                weapon_parts.append((pname, attach_target, xms))

            if skinned_parts or weapon_parts:
                ksm_trimmed = dataclasses.replace(ksm, clips=chosen_clips)
                glb = export_skinned_character_glb(
                    ksm=ksm_trimmed,
                    equipment_parts=skinned_parts,
                    weapon_parts=weapon_parts,
                    tex_loader=idx.read_bytes,
                    scale_factor=0.01,
                    loop_close_clips={c.name for c in chosen_clips if any(k in c.name.lower() for k in ("wait", "walk", "dash", "run"))},
                )
                out_glb_path.parent.mkdir(parents=True, exist_ok=True)
                out_glb_path.write_bytes(glb)

    elif raw.startswith(b"xof ") or raw.startswith(b"KME "):
        xmeshes = _apply_tex_overrides(parse_directx_x(raw), tex_ov)
        if xmeshes:
            xs = [p[0] for xm in xmeshes for p in xm.positions]
            ys = [p[1] for xm in xmeshes for p in xm.positions]
            zs = [p[2] for xm in xmeshes for p in xm.positions]
            if xs:
                cx, cy, cz = (min(xs) + max(xs)) * 0.5, (min(ys) + max(ys)) * 0.5, (min(zs) + max(zs)) * 0.5
                rad = max(25.0, max(max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)) * 0.5)
                hitboxes["bounding_sphere"] = [round(cx, 2), round(cy, 2), round(cz, 2), round(rad, 2)]
                hitboxes["collision_spheres"].append(
                    {
                        "bone": "StaticRoot",
                        "tag": "Body",
                        "center": [round(cx, 2), round(cy, 2), round(cz, 2)],
                        "radius": round(rad, 2),
                    }
                )
            if force or not out_glb_path.exists():
                glb = export_static_world_glb(
                    [(motion_file, xmeshes, False)],
                    tex_loader=idx.read_bytes,
                    scale_factor=0.01,
                )
                out_glb_path.parent.mkdir(parents=True, exist_ok=True)
                out_glb_path.write_bytes(glb)

    glb_bytes = out_glb_path.read_bytes() if out_glb_path.exists() else b""
    m_cnt, img_cnt, anim_cnt = _verify_glb(glb_bytes) if glb_bytes else (0, 0, 0)
    return {
        "hitboxes": hitboxes,
        "clips": clip_durations,
        "glb_bytes": len(glb_bytes),
        "glb_sha256": _sha256(glb_bytes) if glb_bytes else "",
        "mesh_count": m_cnt,
        "image_count": img_cnt,
        "anim_count": anim_cnt,
    }


# ---------------------------------------------------------------------------
# Main Orchestrator: All 49 Singular Dungeons, 263 Worlds, 600+ Mobs
# ---------------------------------------------------------------------------
def build_dungeon_assets(
    jsc_root: pathlib.Path,
    out_dir: pathlib.Path,
    force: bool = False,
    skip_world_glbs: bool = False,
    skip_mob_glbs: bool = False,
) -> dict[str, Any]:
    t0 = time.time()
    kom_dir = jsc_root / "client/data"
    script_dir = jsc_root / "Elsword/ClientScript"
    rust_src = jsc_root / "elsword-rust/src"

    d_dir = script_dir / "Dungeon"
    n_dir = script_dir / "Npc"
    w_dir = script_dir / "World"
    enum_lua = script_dir / "Major/Enum.lua"

    dungeons_root = out_dir / "dungeons"
    defs_dir = dungeons_root / "defs"
    worlds_dir = dungeons_root / "worlds"
    mobs_dir = dungeons_root / "mobs"
    bgm_dir = dungeons_root / "bgm"
    for p in (dungeons_root, defs_dir, worlds_dir, mobs_dir, bgm_dir):
        p.mkdir(parents=True, exist_ok=True)

    print(f"[DUNGEON-EXT] Indexing KOM archives in {kom_dir} ...")
    idx = KomIndex(kom_dir)
    print(f"[DUNGEON-EXT] Indexed {idx.archive_count} KOM archives ({len(idx.entries):,} entries) in {time.time()-t0:.1f}s")

    # 1. Load enums & TSV catalogs
    world_enum_to_id = _parse_enum_table(enum_lua, "WORLD_ID")
    npc_templets_by_id: dict[int, dict[str, str]] = {}
    npc_enum_to_id: dict[str, int] = {}
    for row in csv.DictReader((rust_src / "core/mobs/npc_templets.tsv").open(encoding="utf-8"), delimiter="\t"):
        nid = int(row["npc_id"])
        npc_templets_by_id[nid] = row
        npc_enum_to_id[row["enum_name"]] = nid

    npc_stats_by_id: dict[int, dict[str, str]] = {}
    for row in csv.DictReader((rust_src / "core/mobs/npc_stats.tsv").open(encoding="utf-8"), delimiter="\t"):
        npc_stats_by_id[int(row["npc_id"])] = row

    npc_atk_meta_by_id: dict[int, dict[str, str]] = {}
    for row in csv.DictReader((rust_src / "core/mobs/npc_attack_states.tsv").open(encoding="utf-8"), delimiter="\t"):
        npc_atk_meta_by_id[int(row["npc_id"])] = row

    npc_exp_by_lv: dict[int, int] = {}
    exp_path = rust_src / "core/mobs/exp_table.tsv"
    if exp_path.exists():
        for row in csv.DictReader(exp_path.open(encoding="utf-8"), delimiter="\t"):
            lv = int(row.get("level", row.get("lv", "1")))
            xp = int(row.get("exp", row.get("base_exp", "100")))
            npc_exp_by_lv[lv] = xp

    monster_drops_by_npc: dict[int, list[dict[str, Any]]] = defaultdict(list)
    md_path = rust_src / "core/drops/monster_drops.tsv"
    if md_path.exists():
        for row in csv.DictReader(md_path.open(encoding="utf-8"), delimiter="\t"):
            try:
                nid = int(row["npc_id"])
                item_id = int(row["item_id"])
                rate = float(row.get("rate", "0.05"))
                if len(monster_drops_by_npc[nid]) < 6:
                    monster_drops_by_npc[nid].append({"item_id": item_id, "rate": round(rate, 4)})
            except Exception:
                continue

    # Parse WorldData.lua -> world_enum -> dataFileName
    wd_txt = _strip_lua_comments((w_dir / "WorldData.lua").read_text(encoding="utf-8-sig", errors="replace"))
    world_enum_to_lua: dict[str, str] = {}
    for blk in wd_txt.split("AddWorldData")[1:]:
        em = re.search(r'WORLD_ID\["([^"]+)"\]', blk)
        fm = re.search(r'dataFileName\s*=\s*"([^"]+)"', blk)
        if em and fm:
            world_enum_to_lua[em.group(1)] = fm.group(1)

    world_lua_files = {p.name.lower(): p for p in w_dir.rglob("*.lua")}
    npc_lua_files = {p.name.lower(): p for p in n_dir.rglob("*.lua")}
    music_dir = kom_dir / "music"
    music_files = (
        {p.name.lower(): p for p in music_dir.rglob("*.ogg")}
        if music_dir.exists()
        else {}
    )

    # 2. Collapse dungeons.tsv into 49 singular canonical dungeons
    dungeons_rows = list(csv.DictReader((rust_src / "ui/dungeons/dungeons.tsv").open(encoding="utf-8"), delimiter="\t"))
    groups: dict[str, list[dict[str, str]]] = defaultdict(list)
    for row in dungeons_rows:
        sf = row["script_file"]
        if not (d_dir / sf).exists():
            continue
        base = re.sub(r"_(Normal|Hard|Expert|Common|Hell)\.lua$", "", sf, flags=re.I)
        base = re.sub(r"\.lua$", "", base, flags=re.I).lower()
        if base in META_BY_BASE:
            groups[base].append(row)

    prio = {"hell": 5, "expert": 4, "hard": 3, "common": 2, "normal": 1}

    def pick_singular(items: list[dict[str, str]]) -> dict[str, str]:
        def key(d: dict[str, str]) -> tuple[int, int]:
            m = re.search(r"_(Normal|Hard|Expert|Common|Hell)\.lua$", d["script_file"], re.I)
            return (prio.get(m.group(1).lower(), 0) if m else 10, int(d["dungeon_id"]))

        return max(items, key=key)

    selected_dungeons: list[tuple[DungeonMetaSpec, dict[str, str]]] = []
    for spec in DUNGEON_META_SPECS:
        items = groups.get(spec.base_key)
        if not items:
            raise RuntimeError(f"Expected dungeon missing in JoySwordCloud: {spec.base_key}")
        selected_dungeons.append((spec, pick_singular(items)))

    print(f"[DUNGEON-EXT] Collapsed 227 legacy rows -> {len(selected_dungeons)} singular-difficulty dungeons")

    # 3. Discover all referenced WORLD_IDs across the 49 dungeons (associating default sky/fog tint)
    world_default_tint: dict[str, tuple[str, str]] = {}
    for spec, row in selected_dungeons:
        txt = _strip_lua_comments((d_dir / row["script_file"]).read_text(encoding="utf-8-sig", errors="replace"))
        for we in re.findall(r'WORLD_ID\["([^"]+)"\]', txt):
            if we not in world_default_tint:
                world_default_tint[we] = (spec.sky_hex, spec.fog_hex)

    # 4. Extract all unique Dungeon Stage Worlds (LineMaps + GLBs + BGM)
    linemaps_by_world_id: dict[int, dict[str, Any]] = {}
    world_manifest_entries: dict[int, dict[str, Any]] = {}
    parsed_x_cache: dict[str, list[XMesh]] = {}
    extracted_bgms: dict[str, str] = {}
    worlds_built = 0
    worlds_reused = 0

    for w_enum, (sky_hex, fog_hex) in sorted(world_default_tint.items()):
        wid = world_enum_to_id.get(w_enum)
        if wid is None:
            continue
        w_lua_name = world_enum_to_lua.get(w_enum)
        if not w_lua_name:
            continue
        w_lua_path = world_lua_files.get(w_lua_name.lower())
        w_txt = w_lua_path.read_text(encoding="utf-8-sig", errors="replace") if w_lua_path else None
        if w_txt is None:
            kb = idx.read_bytes(w_lua_name)
            w_txt = kb.decode("utf-8-sig", errors="replace") if kb else None
        if w_txt is None:
            continue

        winfo = parse_dungeon_world_lua(w_txt, sky_hex, fog_hex)
        lm_name = winfo["linemap_lua"]
        lm_txt = None
        if lm_name:
            lp = world_lua_files.get(lm_name.lower())
            if lp:
                lm_txt = lp.read_text(encoding="utf-8-sig", errors="replace")
            else:
                kb = idx.read_bytes(lm_name)
                if kb:
                    lm_txt = kb.decode("utf-8-sig", errors="replace")
        if lm_txt is None:
            continue

        linemap = parse_dungeon_linemap_lua(lm_txt, wid, w_enum, lm_name or w_lua_name)
        linemaps_by_world_id[wid] = linemap

        lm_rel = f"dungeons/worlds/world_{wid}.linemap.json"
        lm_path = out_dir / lm_rel
        lm_bytes = json.dumps(linemap, separators=(",", ":")).encode("utf-8")
        lm_path.write_bytes(lm_bytes)

        # BGM extraction (checks KOM archive first, then client/data/music/*.ogg)
        bgm_rel: str | None = None
        if winfo["bgm"]:
            bgm_key = pathlib.Path(winfo["bgm"]).name.lower()
            if bgm_key not in extracted_bgms:
                braw = idx.read_bytes(winfo["bgm"]) or idx.read_bytes(bgm_key)
                if braw is None and bgm_key in music_files:
                    braw = music_files[bgm_key].read_bytes()
                if braw:
                    safe_bgm = _slugify(pathlib.Path(bgm_key).stem) + pathlib.Path(bgm_key).suffix.lower()
                    brel = f"dungeons/bgm/{safe_bgm}"
                    (out_dir / brel).write_bytes(braw)
                    extracted_bgms[bgm_key] = brel
            bgm_rel = extracted_bgms.get(bgm_key)

        glb_rel = f"dungeons/worlds/world_{wid}.glb"
        glb_path = out_dir / glb_rel
        if not skip_world_glbs:
            if force or not glb_path.exists():
                mesh_catalog: dict[str, list[XMesh]] = {}
                for inst in winfo["instances"]:
                    mk = inst["mesh_key"]
                    mkl = mk.lower()
                    if mkl not in parsed_x_cache:
                        mraw = idx.read_bytes(mk)
                        if mraw:
                            try:
                                parsed_x_cache[mkl] = parse_directx_x(mraw)
                            except Exception:
                                parsed_x_cache[mkl] = []
                        else:
                            parsed_x_cache[mkl] = []
                    mesh_catalog[mk] = parsed_x_cache[mkl]
                glb_bytes = export_positioned_world_glb(
                    mesh_catalog=mesh_catalog,
                    instances=winfo["instances"],
                    tex_loader=idx.read_bytes,
                    scale_factor=0.01,
                )
                glb_path.write_bytes(glb_bytes)
                worlds_built += 1
            else:
                worlds_reused += 1

        glb_size = glb_path.stat().st_size if glb_path.exists() else 0
        world_manifest_entries[wid] = {
            "world_id": wid,
            "world_enum": w_enum,
            "glb_path": glb_rel,
            "glb_bytes": glb_size,
            "linemap_path": lm_rel,
            "linemap_sha256": _sha256(lm_bytes),
            "bgm_path": bgm_rel,
            "atmosphere": winfo["atmosphere"],
            "metrics": linemap["metrics"],
        }

    print(
        f"[DUNGEON-EXT] Processed {len(world_manifest_entries)} unique dungeon worlds "
        f"(built={worlds_built}, cached={worlds_reused}, bgms={len(extracted_bgms)}) in {time.time()-t0:.1f}s"
    )

    # 5. Parse all 49 singular dungeons using the resolved LineMap start positions
    referenced_npc_ids: set[int] = set()
    dungeon_index_entries: list[dict[str, Any]] = []

    for spec, row in selected_dungeons:
        did = int(row["dungeon_id"])
        min_lv = max(1, int(row["min_lv"]))
        max_lv = max(min_lv, int(row["max_lv"]))
        npc_lv = max(min_lv, int(row["npc_lv"]))
        lua_path = d_dir / row["script_file"]

        parsed = parse_dungeon_script_lua(
            lua_path=lua_path,
            world_enum_to_id=world_enum_to_id,
            npc_enum_to_id=npc_enum_to_id,
            linemaps_by_world_id=linemaps_by_world_id,
            default_npc_lv=npc_lv,
        )

        # Attach world manifest refs to each stage & gather all referenced NPCs + boss summary
        boss_npc_id = 0
        boss_name = ""
        total_spawns = 0
        total_subs = 0
        dungeon_world_ids: list[int] = []
        dungeon_bgms: list[str] = []

        for st in parsed["stages"]:
            wid = st["world_id"]
            wmeta = world_manifest_entries.get(wid)
            if wmeta:
                st["world"] = wmeta
                if wid not in dungeon_world_ids:
                    dungeon_world_ids.append(wid)
                if wmeta["bgm_path"] and wmeta["bgm_path"] not in dungeon_bgms:
                    dungeon_bgms.append(wmeta["bgm_path"])
            for nid in st["ready_npc_ids"]:
                referenced_npc_ids.add(nid)
            for sub in st["sub_stages"]:
                total_subs += 1
                for npc in sub["npcs"]:
                    nid = npc["npc_id"]
                    referenced_npc_ids.add(nid)
                    total_spawns += 1
                    if npc["boss_gauge"] or npc["show_boss_name"]:
                        boss_npc_id = nid
                        boss_name = npc_templets_by_id.get(nid, {}).get("name", "") or npc["npc_enum"]
                for cc in sub["clear_conds"]:
                    for nid in cc["target_npc_ids"]:
                        referenced_npc_ids.add(nid)

        # Guarantee 100% stage BGM coverage (if a stage world had no SetBGM, inherit dungeon BGM)
        if dungeon_bgms:
            for st in parsed["stages"]:
                wmeta = st.get("world")
                if wmeta and not wmeta.get("bgm_path"):
                    st["world"] = {**wmeta, "bgm_path": dungeon_bgms[0]}

        # Reconcile KOG legacy script CC_KILL_NPC_TYPE typos where ALL clear conditions target
        # NPC IDs that never spawn in that sub-stage (e.g., Tree of El Stage 2 targeting NUI_PPORU_GIANT_WHITE
        # [134] when NUI_BENDERS_NORMAL [5] is the actual spawned boss!) AND patch invalid -1 NEXT_STAGE indices.
        valid_stage_indices = {st["stage_idx"] for st in parsed["stages"]}
        for st_pos, st in enumerate(parsed["stages"]):
            next_seq_stage = (
                parsed["stages"][st_pos + 1]["stage_idx"]
                if st_pos + 1 < len(parsed["stages"])
                else -1
            )
            for sub in st["sub_stages"]:
                for cc in sub["clear_conds"]:
                    for ns in cc["next_stages"]:
                        if ns["clear_type"] in (1, 2, 3) and ns["next_stage_idx"] not in valid_stage_indices:
                            if next_seq_stage >= 0:
                                ns["next_stage_idx"] = next_seq_stage
                                ns["next_sub_stage_idx"] = 0
                            else:
                                ns["clear_type"] = 4
                                ns["clear_type_name"] = "CT_GAME"
                                ns["next_stage_idx"] = 0
                                ns["next_sub_stage_idx"] = 0
                spawned_ids = {npc["npc_id"] for npc in sub["npcs"]}
                boss_ids = [
                    npc["npc_id"]
                    for npc in sub["npcs"]
                    if npc.get("boss_gauge") or npc.get("show_boss_name")
                ]
                conds = sub["clear_conds"]
                if not conds:
                    continue
                any_satisfiable = False
                for cc in conds:
                    code = cc["condition_code"]
                    if code in (3, 8):
                        if not cc["target_npc_ids"] or any(nid in spawned_ids for nid in cc["target_npc_ids"]):
                            any_satisfiable = True
                            break
                    else:
                        any_satisfiable = True
                        break
                if not any_satisfiable:
                    for cc in conds:
                        if cc["condition_code"] in (3, 8):
                            if boss_ids:
                                cc["target_npc_ids"] = sorted(set(boss_ids))
                            else:
                                cc["condition"] = "CC_KILL_ALL_ACTIVE_NPC"
                                cc["condition_code"] = 0
                                cc["target_npc_ids"] = []

        # Fallback boss discovery: last stage last non-gate/non-box mob
        if not boss_npc_id and parsed["stages"]:
            last_st = parsed["stages"][-1]
            for sub in reversed(last_st["sub_stages"]):
                for npc in reversed(sub["npcs"]):
                    t = npc_templets_by_id.get(npc["npc_id"], {})
                    if t.get("class_type", "") == "NCT_BASIC":
                        boss_npc_id = npc["npc_id"]
                        boss_name = t.get("name", "") or npc["npc_enum"]
                        break
                if boss_npc_id:
                    break

        if not boss_name:
            boss_name = f"{spec.name} Boss"

        def_payload = {
            "dungeon_id": did,
            "slug": spec.slug,
            "name": spec.name,
            "region": spec.region,
            "region_order": spec.region_order,
            "order_in_region": spec.order_in_region,
            "category": spec.category,
            "difficulty": "singular",
            "min_level": min_lv,
            "max_level": max_lv,
            "npc_level": npc_lv,
            "source_script": row["script_file"],
            "boss_npc_id": boss_npc_id,
            "boss_name": boss_name,
            "summary": spec.summary,
            "bgm_tracks": dungeon_bgms,
            "dungeon_map": parsed["dungeon_map"],
            "stages": parsed["stages"],
        }
        def_rel = f"dungeons/defs/{spec.slug}.json"
        def_bytes = json.dumps(def_payload, separators=(",", ":")).encode("utf-8")
        (out_dir / def_rel).write_bytes(def_bytes)

        dungeon_index_entries.append(
            {
                "dungeon_id": did,
                "slug": spec.slug,
                "name": spec.name,
                "region": spec.region,
                "region_order": spec.region_order,
                "order_in_region": spec.order_in_region,
                "category": spec.category,
                "difficulty": "singular",
                "min_level": min_lv,
                "max_level": max_lv,
                "npc_level": npc_lv,
                "boss_npc_id": boss_npc_id,
                "boss_name": boss_name,
                "summary": spec.summary,
                "stage_count": len(parsed["stages"]),
                "sub_stage_count": total_subs,
                "mob_spawn_count": total_spawns,
                "world_count": len(dungeon_world_ids),
                "def_path": def_rel,
                "def_sha256": _sha256(def_bytes),
                "sky_color": spec.sky_hex,
                "fog_color": spec.fog_hex,
            }
        )

    print(
        f"[DUNGEON-EXT] Compiled {len(dungeon_index_entries)} singular dungeon defs referencing "
        f"{len(referenced_npc_ids)} unique NPC templates"
    )

    # 6. Extract all referenced Dungeon Mobs + Binary KSM Hitboxes + Deduplicated GLB Rigs
    mob_models_cache: dict[str, dict[str, Any]] = {}
    mob_templates_out: dict[str, dict[str, Any]] = {}
    mobs_with_ksm_hitboxes = 0
    mobs_with_weapon_lines = 0
    mobs_built = 0

    for nid in sorted(referenced_npc_ids):
        t = npc_templets_by_id.get(nid)
        if not t:
            continue
        lua_name = t["lua_file"]
        p = npc_lua_files.get(lua_name.lower())
        raw_lua = p.read_text(encoding="utf-8-sig", errors="replace") if p else None
        if raw_lua is None:
            kb = idx.read_bytes(lua_name)
            raw_lua = kb.decode("utf-8-sig", errors="replace") if kb else None
        if raw_lua is None:
            continue

        mob_lua = parse_mob_lua(raw_lua)
        motion_file = mob_lua["motion_file"]
        if not motion_file or idx.get_entry(motion_file) is None:
            continue

        # Deduplicate GLB by (motion_file, xet_files, weapons)
        sig_parts = [
            motion_file.lower(),
            "|".join(sorted(x.lower() for x in mob_lua["xet_files"])),
            "|".join(sorted(f"{w['file'].lower()}@{w['bone'].lower()}" for w in mob_lua["weapons"])),
        ]
        sig_key = "::".join(sig_parts)
        sig_hash = hashlib.sha1(sig_key.encode("utf-8")).hexdigest()[:8]
        model_slug = f"{_slugify(pathlib.Path(motion_file).stem)}_{sig_hash}"
        glb_rel = f"dungeons/mobs/{model_slug}.glb"
        glb_path = out_dir / glb_rel

        if sig_key not in mob_models_cache:
            atk_anims = {a["anim_name"] for a in mob_lua["attack_states"]}
            if skip_mob_glbs:
                # Still extract full binary KSM hitboxes even when skipping GLB writes!
                raw_m = idx.read_bytes(motion_file)
                hb = (
                    extract_ksm_hitboxes(raw_m, parse_ksm(raw_m))
                    if raw_m and raw_m.startswith(b"KSM ")
                    else {"bounding_sphere": [0, 80, 0, 80], "collision_spheres": [], "attack_spheres": [], "attack_lines": []}
                )
                mob_models_cache[sig_key] = {
                    "glb_path": glb_rel,
                    "hitboxes": hb,
                    "clips": {},
                    "glb_bytes": glb_path.stat().st_size if glb_path.exists() else 0,
                    "glb_sha256": "",
                    "mesh_count": 0,
                    "image_count": 0,
                    "anim_count": 0,
                }
            else:
                existed = glb_path.exists()
                rig_info = _extract_mob_rig_and_hitboxes(
                    idx=idx,
                    motion_file=motion_file,
                    xet_files=mob_lua["xet_files"],
                    weapons=mob_lua["weapons"],
                    attack_anims=atk_anims,
                    out_glb_path=glb_path,
                    force=force,
                )
                if not existed or force:
                    mobs_built += 1
                mob_models_cache[sig_key] = {
                    "glb_path": glb_rel if rig_info["glb_bytes"] > 0 else "",
                    **rig_info,
                }

        rig = mob_models_cache[sig_key]
        if rig["hitboxes"]["collision_spheres"] or rig["hitboxes"]["attack_spheres"]:
            mobs_with_ksm_hitboxes += 1
        if rig["hitboxes"]["attack_lines"]:
            mobs_with_weapon_lines += 1

        st = npc_stats_by_id.get(nid, {})
        am = npc_atk_meta_by_id.get(nid, {})
        u_width = float(am.get("unit_width") or mob_lua["unit_width"] or 65.0)
        u_height = float(am.get("unit_height") or mob_lua["unit_height"] or 140.0)

        mob_templates_out[str(nid)] = {
            "npc_id": nid,
            "enum_name": t["enum_name"],
            "name": t["name"] or t["enum_name"].replace("NUI_", "").replace("_", " ").title(),
            "class_type": t["class_type"],
            "is_combat_npc": t["is_npc"] == "1",
            "lua_file": lua_name,
            "motion_file": motion_file,
            "glb_path": rig["glb_path"],
            "glb_bytes": rig["glb_bytes"],
            "glb_sha256": rig["glb_sha256"],
            "is_invisible_helper": rig["glb_bytes"] == 0,
            "unit_width": round(u_width, 1),
            "unit_height": round(u_height, 1),
            "unit_scale": mob_lua["unit_scale"],
            "stats": {
                "max_hp": int(float(st.get("max_hp", "3000"))),
                "atk_phys": int(float(st.get("atk_phys", "450"))),
                "atk_mag": int(float(st.get("atk_mag", "450"))),
                "def_phys": int(float(st.get("def_phys", "90"))),
                "def_mag": int(float(st.get("def_mag", "90"))),
                "exp_weight": int(float(st.get("hard_exp", "6"))),
                "damage_type": st.get("damage_type", "DT_PHYSIC"),
                "defence_rate": mob_lua["defence_rate"],
                "fall_down": mob_lua["fall_down"],
                "hitted_type": mob_lua["hitted_type"],
            },
            "physics": mob_lua["physics"],
            "ai": mob_lua["ai"],
            "hitboxes": rig["hitboxes"],
            "attack_states": mob_lua["attack_states"],
            "sfx": mob_lua["sfx"],
            "clips": rig["clips"],
            "drops": monster_drops_by_npc.get(nid, []),
        }

    # 6b. Extract Authentic KOG DamageSound.lua Hitbox SFX + Per-Mob Combat SFX from KOM archives
    sfx_hits_dir = out_dir / "dungeons/sfx/hits"
    sfx_mobs_dir = out_dir / "dungeons/sfx/mobs"
    sfx_hits_dir.mkdir(parents=True, exist_ok=True)
    sfx_mobs_dir.mkdir(parents=True, exist_ok=True)

    def _extract_kom_sfx(filename: str, target_dir: pathlib.Path, rel_prefix: str) -> str:
        entry = idx.get_entry(filename)
        if entry is None:
            return ""
        safe_name = entry.name.lower()
        out_p = target_dir / safe_name
        if force or not out_p.exists():
            raw = idx.read_bytes(entry.name)
            if not raw:
                return ""
            out_p.write_bytes(raw)
        return f"{rel_prefix}/{safe_name}"

    damage_sound_table: dict[str, dict[str, str]] = {}
    extracted_hit_sfx: set[str] = set()
    ds_lua_path = jsc_root / "Elsword/ClientScript/Major/DamageSound.lua"
    if ds_lua_path.exists():
        ds_txt = ds_lua_path.read_text(encoding="utf-8-sig", errors="replace")
        for ht_name, body in re.findall(r"(HT_[A-Z0-9_]+)\s*=\s*\{([^}]*)\}", ds_txt):
            sub_map: dict[str, str] = {}
            for htd_name, wav_fn in re.findall(r'(HTD_[A-Z0-9_]+)\s*=\s*"([^"]+)"', body):
                rel = _extract_kom_sfx(wav_fn, sfx_hits_dir, "dungeons/sfx/hits")
                if rel:
                    sub_map[htd_name] = rel
                    extracted_hit_sfx.add(rel)
            if sub_map:
                damage_sound_table[ht_name] = sub_map

    common_sfx: dict[str, str] = {}
    for key, fn in (
        ("crit", "Critical_Hit.wav"),
        ("curtain_hit", "CurtainHit.ogg"),
        ("ground_hit", "GroundHit.ogg"),
        ("ground_hit2", "GroundHit2.ogg"),
        ("sword_crash", "swordcrash.ogg"),
        ("guard", "Elsword_Guard.ogg"),
    ):
        rel = _extract_kom_sfx(fn, sfx_hits_dir, "dungeons/sfx/hits")
        if rel:
            common_sfx[key] = rel
            extracted_hit_sfx.add(rel)

    mob_sfx_by_id: dict[str, dict[str, Any]] = {}
    extracted_mob_sfx: set[str] = set()
    for nid_str, mtpl in mob_templates_out.items():
        atk_map: dict[str, list[list[Any]]] = {}
        for atk in mtpl.get("attack_states", []):
            resolved_cues: list[list[Any]] = []
            for t_s, fn in atk.get("sound_cues", []):
                rel = _extract_kom_sfx(fn, sfx_mobs_dir, "dungeons/sfx/mobs")
                if rel:
                    resolved_cues.append([t_s, rel])
                    extracted_mob_sfx.add(rel)
            if resolved_cues:
                atk_map[atk["state_name"]] = resolved_cues
        raw_sfx = mtpl.get("sfx", {})
        hurt_rel = [
            r for fn in raw_sfx.get("hurt", [])
            if (r := _extract_kom_sfx(fn, sfx_mobs_dir, "dungeons/sfx/mobs"))
        ]
        die_rel = [
            r for fn in raw_sfx.get("die", [])
            if (r := _extract_kom_sfx(fn, sfx_mobs_dir, "dungeons/sfx/mobs"))
        ]
        intro_rel = [
            r for fn in raw_sfx.get("intro", [])
            if (r := _extract_kom_sfx(fn, sfx_mobs_dir, "dungeons/sfx/mobs"))
        ]
        for r in hurt_rel + die_rel + intro_rel:
            extracted_mob_sfx.add(r)
        mob_sfx_by_id[nid_str] = {
            "hitted_type": mtpl["stats"]["hitted_type"],
            "hurt": hurt_rel,
            "die": die_rel,
            "intro": intro_rel,
            "attacks": atk_map,
        }

    sfx_manifest = {
        "schema_version": 1,
        "hit_sfx_count": len(extracted_hit_sfx),
        "mob_sfx_count": len(extracted_mob_sfx),
        "damage_sound_table": damage_sound_table,
        "common_sfx": common_sfx,
        "mob_sfx_by_id": mob_sfx_by_id,
    }
    sfx_manifest_rel = "dungeons/sfx/dungeon_sfx_manifest.json"
    sfx_manifest_bytes = json.dumps(sfx_manifest, separators=(",", ":")).encode("utf-8")
    (out_dir / sfx_manifest_rel).write_bytes(sfx_manifest_bytes)
    print(
        f"[DUNGEON-EXT] Extracted authentic KOG combat SFX: "
        f"{len(extracted_hit_sfx)} DamageSound.lua hit SFX + {len(extracted_mob_sfx)} per-mob SFX"
    )

    mobs_manifest = {
        "schema_version": 1,
        "mob_count": len(mob_templates_out),
        "unique_glb_rigs": len(mob_models_cache),
        "mobs_with_ksm_hitboxes": mobs_with_ksm_hitboxes,
        "mobs_with_weapon_attack_lines": mobs_with_weapon_lines,
        "mobs": mob_templates_out,
    }
    mobs_manifest_rel = "dungeons/mobs/dungeon_mobs_manifest.json"
    mobs_manifest_bytes = json.dumps(mobs_manifest, separators=(",", ":")).encode("utf-8")
    (out_dir / mobs_manifest_rel).write_bytes(mobs_manifest_bytes)

    # 7. Write master dungeons_manifest.json
    regions = sorted(
        {(d["region_order"], d["region"]) for d in dungeon_index_entries},
        key=lambda x: x[0],
    )
    master_manifest = {
        "schema_version": 1,
        "difficulty_mode": "singular",
        "dungeon_count": len(dungeon_index_entries),
        "world_count": len(world_manifest_entries),
        "mob_template_count": len(mob_templates_out),
        "unique_mob_rigs": len(mob_models_cache),
        "mobs_with_ksm_hitboxes": mobs_with_ksm_hitboxes,
        "mobs_with_weapon_attack_lines": mobs_with_weapon_lines,
        "mobs_manifest_path": mobs_manifest_rel,
        "mobs_manifest_sha256": _sha256(mobs_manifest_bytes),
        "sfx_manifest_path": sfx_manifest_rel,
        "sfx_manifest_sha256": _sha256(sfx_manifest_bytes),
        "hit_sfx_count": len(extracted_hit_sfx),
        "mob_sfx_count": len(extracted_mob_sfx),
        "regions": [r[1] for r in regions],
        "dungeons": dungeon_index_entries,
    }
    master_path = out_dir / "dungeons_manifest.json"
    master_path.write_bytes(json.dumps(master_manifest, indent=2).encode("utf-8"))

    elapsed = time.time() - t0
    print(
        f"[DUNGEON-EXT] COMPLETE in {elapsed:.1f}s -> {master_path} "
        f"({len(dungeon_index_entries)} singular dungeons, {len(world_manifest_entries)} worlds, "
        f"{len(mob_templates_out)} mobs, {len(mob_models_cache)} unique GLB rigs, "
        f"{mobs_with_ksm_hitboxes} KSM hitbox rigs, {mobs_with_weapon_lines} weapon blade capsules)"
    )
    return master_manifest


def main() -> int:
    ap = argparse.ArgumentParser(description="Extract singular-difficulty Elsword dungeons, worlds, mobs & KSM hitboxes.")
    ap.add_argument(
        "--joysword-root",
        type=pathlib.Path,
        default=pathlib.Path(r"C:\Users\media\Downloads\JoySwordCloud"),
        help="Path to JoySwordCloud repository containing Elsword/, elsword-rust/, and client/data/*.kom",
    )
    ap.add_argument(
        "--out-dir",
        type=pathlib.Path,
        default=pathlib.Path("staging/assets"),
        help="Gitignored staging assets directory (default: staging/assets)",
    )
    ap.add_argument("--force", action="store_true", help="Overwrite existing GLB files")
    ap.add_argument("--skip-world-glbs", action="store_true", help="Skip world GLB export (extract manifests/linemaps only)")
    ap.add_argument("--skip-mob-glbs", action="store_true", help="Skip mob GLB export (extract manifests/hitboxes only)")
    args = ap.parse_args()

    build_dungeon_assets(
        jsc_root=args.joysword_root,
        out_dir=args.out_dir,
        force=args.force,
        skip_world_glbs=args.skip_world_glbs,
        skip_mob_glbs=args.skip_mob_glbs,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

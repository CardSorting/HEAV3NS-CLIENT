"""Deterministic offline extractor for Authentic Elsword Town, Rest Area & Guild Hall 3D NPCs.

Reads strictly read-only from:
  - Elsword/ClientScript/Dialog/DLG_Map_Village.lua (exact per-town HouseIDList rosters)
  - Elsword/ClientScript/Dialog/DLG_Map_House.lua (exact NPCMeshName, NPCMeshPos, NPCMeshRot,
    NPCMeshScale, COMMON_NPC_LOCATION per-world overrides, JoinArea, and NPCJoinTalk/NPCByeTalk OGGs)
  - Local KOM archives (KSM v0x0200 embedded skinned NPC meshes + KAC Wait01/Talk/Bye clips,
    static XOF props like Postbox/Billboard, DDS/TGA textures, and authentic OGG greetings)

Writes deduplicated animated GLBs, OGG voice clips, and SHA-256 `town_npcs_manifest.json`
into gitignored `staging/assets/npcs/` (Decision 04).
"""
from __future__ import annotations

import argparse
import dataclasses
import hashlib
import json
import pathlib
import re
import struct

from directx_x import parse_directx_x
from glb_writer import export_skinned_character_glb, export_static_world_glb
from kom import KomIndex
from ksm import extract_ksm_embedded_meshes, parse_ksm


# Canonical world_enum -> world_slug mapping across all 8 Towns and 7 Rest Areas
WORLD_ENUM_TO_SLUG: dict[str, str] = {
    "WI_VILLAGE_RUBEN": "ruben_village",
    "WI_VILLAGE_ELDER": "elder_village",
    "WI_VILLAGE_BESMA": "besma_village",
    "WI_VILLAGE_ALTERA": "altera_village",
    "WI_VILLAGE_PEITA": "feita_village",
    "WI_VILLAGE_VELDER": "velder_village",
    "WI_VILLAGE_HAMEL": "hamel_village",
    "WI_VILLAGE_SANDER": "sander_village",
    "WI_BATTLE_FIELD_ELDER_FIELD_REST_00": "elder_rest",
    "WI_BATTLE_FIELD_BESMA_FIELD_REST_00": "besma_rest",
    "WI_BATTLE_FIELD_ALTERA_FIELD_REST_00": "altera_rest",
    "WI_BATTLE_FIELD_PEITA_FIELD_REST_00": "feita_rest",
    "WI_BATTLE_FIELD_VELDER_FIELD_REST_00": "velder_rest",
    "WI_BATTLE_FIELD_HAMEL_FIELD_REST_00": "hamel_rest",
    "WI_BATTLE_FIELD_SANDER_FIELD_REST_00": "sander_rest",
}

# Authentic English display metadata, service bindings, and greetings per House ID
HOUSE_METADATA: dict[str, dict] = {
    "HI_ANNE_HOUSE": {
        "name": "Anne",
        "title": "Equipment Merchant",
        "role": "shop",
        "services": ["shop", "bag"],
        "greeting": "Welcome to Ruben Village! Need fresh gear or a quick polish for your blade?",
    },
    "HI_HAGERS_HOUSE": {
        "name": "Haggard",
        "title": "Ruben Village Chief",
        "role": "chief",
        "services": ["guild", "world_travel"],
        "greeting": "The El Tree watches over Ruben. Travel safely across Elrios, young adventurer!",
    },
    "HI_LOW_TRAINNING_ZONE": {
        "name": "Lowe",
        "title": "Combat Instructor",
        "role": "sparring",
        "services": ["sparring"],
        "greeting": "Sharp footwork wins every match! Ready to open a Sparring Room and test your combos?",
    },
    "HI_ADAMS_HOUSE": {
        "name": "Adams",
        "title": "Alchemist",
        "role": "alchemist",
        "services": ["bag", "shop"],
        "greeting": "El alchemy binds raw crystal energy into pure strength.",
    },
    "HI_ECHO_ALCHEMIST_HOUSE": {
        "name": "Echo",
        "title": "Elder Alchemist",
        "role": "alchemist",
        "services": ["bag", "shop"],
        "greeting": "Ooh, fascinating aura! Let me check your potions and elixirs.",
    },
    "HI_HOFMANN_HOUSE": {
        "name": "Hoffman",
        "title": "Elder Village Chief",
        "role": "chief",
        "services": ["guild", "world_travel"],
        "greeting": "Welcome to Elder! Keep your wits sharp around Wally's Castle.",
    },
    "HI_LUICHEL_HOUSE": {
        "name": "Luichel",
        "title": "Accessory Merchant",
        "role": "shop",
        "services": ["shop", "bag"],
        "greeting": "Style is half the victory! Browse the boutique whenever you're ready.",
    },
    "HI_LENPAD_HOUSE": {
        "name": "Lenphad",
        "title": "Master Blacksmith",
        "role": "blacksmith",
        "services": ["bag", "shop"],
        "greeting": "A dull weapon fails when you need it most. Let's inspect your equipment.",
    },
    "HI_CHACHABUK_HOUSE": {
        "name": "Chacha Buch",
        "title": "Bethma Shaman",
        "role": "chief",
        "services": ["guild", "world_travel"],
        "greeting": "May the spirits of Bethma Canyon guide your steps.",
    },
    "HI_RICHANG_HOUSE": {
        "name": "Richian",
        "title": "Accessory Specialist",
        "role": "shop",
        "services": ["shop", "bag"],
        "greeting": "Looking for something dazzling from Bethma? You've come to the right stall!",
    },
    "HI_STELLA_HOUSE": {
        "name": "Stella",
        "title": "Bethma Innkeeper",
        "role": "alchemist",
        "services": ["bag", "shop"],
        "greeting": "Catch your breath here in Bethma Village—the canyon winds are fierce today.",
    },
    "HI_TOMA_HOUSE": {
        "name": "Toma",
        "title": "Bethma Blacksmith",
        "role": "blacksmith",
        "services": ["bag", "shop"],
        "greeting": "Hammered steel from Dragon Road! Show me what you're carrying.",
    },
    "HI_ADEL_HOUSE": {
        "name": "Adel",
        "title": "Ponggo Chief",
        "role": "chief",
        "services": ["guild", "world_travel"],
        "greeting": "Welcome to Altera Island! The Ponggos stand with the El Search Party.",
    },
    "HI_AMOS_ALCHEMIST_HOUSE": {
        "name": "Amos",
        "title": "Ponggo Alchemist",
        "role": "alchemist",
        "services": ["bag", "shop"],
        "greeting": "Nasod cores and El shards make remarkable catalysts!",
    },
    "HI_AGATHA_EQUIP_SHOP_HOUSE": {
        "name": "Agatha",
        "title": "Altera Blacksmith",
        "role": "blacksmith",
        "services": ["bag", "shop"],
        "greeting": "Precision Ponggo forging—guaranteed to hold against Nasod armor.",
    },
    "HI_AIDA_ACCESSORY_HOUSE": {
        "name": "Aida",
        "title": "Altera Accessory Artisan",
        "role": "shop",
        "services": ["shop", "bag"],
        "greeting": "Finest ornaments in the skies of Altera!",
    },
    "HI_ALLEGRO_PEITA_HOUSE": {
        "name": "Allegro",
        "title": "Feita Scribe",
        "role": "chief",
        "services": ["guild", "world_travel"],
        "greeting": "The Sanctuary of Feita stands vigilant against the demon vanguard.",
    },
    "HI_LENTO_PEITA_HOUSE": {
        "name": "Lento",
        "title": "Feita Knight Quartermaster",
        "role": "blacksmith",
        "services": ["bag", "shop"],
        "greeting": "Keep your gear battle-ready—the Altar of Dedication is no place for hesitation.",
    },
    "HI_GRAIL": {
        "name": "Graille",
        "title": "Velder Alchemist",
        "role": "alchemist",
        "services": ["bag", "shop"],
        "greeting": "Velder's garrison needs every elixir we can brew.",
    },
    "HI_NOEL": {
        "name": "Noel",
        "title": "Velder Accessory Artisan",
        "role": "shop",
        "services": ["shop", "bag"],
        "greeting": "Even in the capital's siege, craftsmanship endures.",
    },
    "HI_VANESSA": {
        "name": "Vanessa",
        "title": "Red Knights Commander",
        "role": "chief",
        "services": ["guild", "world_travel"],
        "greeting": "Hold the line! The battleship to Hamel waits beyond the Velder Rest Area.",
    },
    "HI_PRAUS": {
        "name": "Praus",
        "title": "Velder Field Scout",
        "role": "scout",
        "services": ["world_travel"],
        "greeting": "Routes to the Velder Ship to Hamel are clear—head east whenever you're ready.",
    },
    "HI_HANNA": {
        "name": "Hanna",
        "title": "Velder Blacksmith",
        "role": "blacksmith",
        "services": ["bag", "shop"],
        "greeting": "Need reinforcement before boarding the ship to Hamel?",
    },
    "HI_HORATIO": {
        "name": "Horatio",
        "title": "Hamel Master Blacksmith",
        "role": "blacksmith",
        "services": ["bag", "shop"],
        "greeting": "Hamel's water-tempered blades are unmatched across the continent.",
    },
    "HI_LUCY": {
        "name": "Lucy",
        "title": "Hamel Accessory Merchant",
        "role": "shop",
        "services": ["shop", "bag"],
        "greeting": "Welcome to the Capital of Water! Care to see our latest accessories?",
    },
    "HI_DAISY": {
        "name": "Daisy",
        "title": "Hamel City Clerk",
        "role": "alchemist",
        "services": ["bag", "shop"],
        "greeting": "The canals of Hamel welcome all allies of the El Search Party.",
    },
    "HI_PENENSIO": {
        "name": "Penensio",
        "title": "Red Knights Captain",
        "role": "chief",
        "services": ["sparring", "guild"],
        "greeting": "Discipline and precision! Meet me in the Sparring Room if you seek a real test.",
    },
    "HI_DENKA": {
        "name": "Denka",
        "title": "Hamel Researcher",
        "role": "alchemist",
        "services": ["world_travel", "bag"],
        "greeting": "The Water Temple's resonance points directly toward Sander!",
    },
    "HI_ROSEANG": {
        "name": "Roseang",
        "title": "Sander Accessory Merchant",
        "role": "shop",
        "services": ["shop", "bag"],
        "greeting": "Treasures spun from desert wind and gold—welcome to Sander!",
    },
    "HI_EMIRATE": {
        "name": "Emirate",
        "title": "Sander Wind Chief",
        "role": "chief",
        "services": ["guild", "world_travel"],
        "greeting": "May the desert winds carry your guild to glory.",
    },
    "HI_VAPOR": {
        "name": "Vapor",
        "title": "Sander Alchemist",
        "role": "alchemist",
        "services": ["bag", "shop"],
        "greeting": "Stay hydrated in the Barren Sander heat—stock up on supplies here.",
    },
    "HI_DAPPAR": {
        "name": "Dafarr",
        "title": "Sander Blacksmith",
        "role": "blacksmith",
        "services": ["bag", "shop"],
        "greeting": "Strong metal survives the sandstorms. Let's inspect your kit.",
    },
    "HI_CAMILLA_PVP_HOUSE": {
        "name": "Camilla",
        "title": "Sparring & Arena Master",
        "role": "sparring",
        "services": ["sparring"],
        "greeting": "Ready to sharpen your edge? Open a custom Sparring Room or enter Free Training anytime!",
    },
    "HI_ARIEL_EVENT_HOUSE": {
        "name": "Ariel",
        "title": "Cobo Services & Guild Steward",
        "role": "guild",
        "services": ["guild", "shop"],
        "greeting": "Hello from Cobo Service! Manage your Guild, enter the Guild Hall, or check the boutique.",
    },
    "HI_PRIVATE_BANK": {
        "name": "Luriel",
        "title": "Cobo Bank & Guild Storage",
        "role": "bank",
        "services": ["bag", "guild"],
        "greeting": "Cobo Bank keeps your gear and guild valuables safe across every town!",
    },
    "HI_GLAVE_HOUSE": {
        "name": "Glave",
        "title": "Keeper of Space-Time",
        "role": "portal",
        "services": ["world_travel", "sparring"],
        "greeting": "Space and time bend at my fingertips. Where in Elrios shall I send you?",
    },
    "HI_HELLEN_SHOP_HOUSE": {
        "name": "Helen",
        "title": "Field Rest Area Merchant",
        "role": "shop",
        "services": ["bag", "shop", "world_travel"],
        "greeting": "Take a breather at the Rest Area! Supplies, repairs, and fast travel are right here.",
    },
    "HI_POSTBOX": {
        "name": "Cobo Postbox",
        "title": "Elrios Mail & Guild Notices",
        "role": "post",
        "services": ["guild"],
        "greeting": "Check your guild notices and messages across all of Elrios.",
    },
    "HI_BILLBOARD": {
        "name": "Town Bulletin Board",
        "title": "Guild Recruitment & Sparring Board",
        "role": "board",
        "services": ["guild", "sparring"],
        "greeting": "Browse recruiting guilds on the Guild Board or join an open Sparring Room.",
    },
}

PREFERRED_CLIPS = ("Wait01", "Wait", "Wait02", "Talk", "Bye")


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _strip_lua_comments(text: str) -> str:
    text = re.sub(r"--\[\[.*?\]\]", "", text, flags=re.S)
    text = re.sub(r"--[^\n]*", "", text)
    return text


def _slugify(name: str) -> str:
    s = re.sub(r"\.[^.]+$", "", name).lower()
    s = re.sub(r"[^a-z0-9]+", "_", s).strip("_")
    return s


def _verify_glb(glb_bytes: bytes) -> tuple[int, int, int]:
    jlen = struct.unpack_from("<I", glb_bytes, 12)[0]
    gltf = json.loads(glb_bytes[20 : 20 + jlen].decode("utf-8"))
    return (
        len(gltf.get("meshes", [])),
        len(gltf.get("images", [])),
        len(gltf.get("animations", [])),
    )


def _export_npc_mesh_glb(idx: KomIndex, mesh_name: str) -> tuple[bytes, list[str], int, int]:
    raw = idx.read_bytes(mesh_name)
    if raw is None:
        raise FileNotFoundError(f"NPC mesh missing in KOM: {mesh_name}")

    if raw.startswith(b"KSM "):
        ksm = parse_ksm(raw)
        skinned_parts, rigid_parts = extract_ksm_embedded_meshes(raw, ksm)
        if not skinned_parts and not rigid_parts:
            raise RuntimeError(f"No embedded meshes inside KSM NPC {mesh_name}")

        # Keep concise authentic clips (Wait01 / Talk / Bye) so NPC GLBs stay lightweight & fast to load
        by_name = {c.name.lower(): c for c in ksm.clips}
        chosen = []
        seen_names: set[str] = set()
        for pref in PREFERRED_CLIPS:
            c = by_name.get(pref.lower())
            if c is not None and c.name not in seen_names:
                chosen.append(c)
                seen_names.add(c.name)
        if not chosen and ksm.clips:
            chosen = [ksm.clips[0]]

        ksm_trimmed = dataclasses.replace(ksm, clips=chosen)
        weapon_parts: list[tuple[str, str, list]] = []
        for pname, xms in rigid_parts:
            # Attach rigid sub-parts to their matching bone name (or root bone)
            bname = next((b.name for b in ksm.bones if b.name == pname), ksm.bones[0].name if ksm.bones else "Scene_Root")
            weapon_parts.append((pname, bname, xms))

        glb = export_skinned_character_glb(
            ksm=ksm_trimmed,
            equipment_parts=skinned_parts,
            weapon_parts=weapon_parts,
            tex_loader=idx.read_bytes,
            scale_factor=0.01,
            loop_close_clips={c.name for c in chosen if "wait" in c.name.lower()},
        )
        m_cnt, img_cnt, _ = _verify_glb(glb)
        return glb, [c.name for c in chosen], m_cnt, img_cnt

    if raw.startswith(b"xof ") or raw.startswith(b"KME "):
        xmeshes = parse_directx_x(raw)
        if not xmeshes:
            raise RuntimeError(f"No meshes parsed from static NPC {mesh_name}")
        glb = export_static_world_glb([(mesh_name, xmeshes, False)], tex_loader=idx.read_bytes, scale_factor=0.01)
        m_cnt, img_cnt, _ = _verify_glb(glb)
        return glb, [], m_cnt, img_cnt

    raise ValueError(f"Unsupported NPC mesh format for {mesh_name}: {raw[:16]!r}")


def _parse_houses(house_lua: pathlib.Path) -> dict[str, dict]:
    txt = _strip_lua_comments(house_lua.read_text(encoding="utf-8-sig", errors="replace"))
    houses: dict[str, dict] = {}

    for m in re.finditer(r'House\s*\[\s*HOUSE_ID\["([^"]+)"\]\s*\]\s*=\s*\{', txt):
        hid = m.group(1)
        i = m.end()
        depth = 1
        while i < len(txt) and depth > 0:
            if txt[i] == "{":
                depth += 1
            elif txt[i] == "}":
                depth -= 1
            i += 1
        body = txt[m.end() : i - 1]

        m_mesh = re.search(r'NPCMeshName\s*=\s*"([^"]+)"', body)
        if not m_mesh:
            continue

        m_pos = re.search(r"NPCMeshPos\s*=\s*\{\s*([^,]+),\s*([^,]+),\s*([^}]+)\}", body)
        m_rot = re.search(r"NPCMeshRot\s*=\s*\{\s*([^,]+),\s*([^,]+),\s*([^}]+)\}", body)
        m_scl = re.search(r"NPCMeshScale\s*=\s*\{\s*([^,]+),\s*([^,]+),\s*([^}]+)\}", body)
        m_area = re.search(r"JoinArea\s*=\s*([-+0-9.]+)", body)
        m_type = re.search(r'Type\s*=\s*HOUSE_TYPE\["([^"]+)"\]', body)
        m_join = re.search(r"NPCJoinTalk\s*=\s*\{([^}]*)\}", body)
        m_bye = re.search(r"NPCByeTalk\s*=\s*\{([^}]*)\}", body)

        join_oggs = re.findall(r'"([^"]+\.ogg)"', m_join.group(1), re.I) if m_join else []
        bye_oggs = re.findall(r'"([^"]+\.ogg)"', m_bye.group(1), re.I) if m_bye else []

        common_locs: dict[str, dict] = {}
        m_cl = re.search(r"COMMON_NPC_LOCATION\s*=\s*\{", body)
        if m_cl:
            ci = m_cl.end()
            cdepth = 1
            while ci < len(body) and cdepth > 0:
                if body[ci] == "{":
                    cdepth += 1
                elif body[ci] == "}":
                    cdepth -= 1
                ci += 1
            cl_body = body[m_cl.end() : ci - 1]
            for lm in re.finditer(r'\{\s*WORLD_ID\["([^"]+)"\]\s*,([^}]+)\}', cl_body):
                w_enum = lm.group(1)
                nums = [float(x) for x in re.findall(r"[-+]?\d+(?:\.\d+)?", lm.group(2))]
                if len(nums) >= 3:
                    common_locs[w_enum] = {
                        "pos": [round(nums[0], 3), round(nums[1], 3), round(nums[2], 3)],
                        "rot": [round(nums[3], 2), round(nums[4], 2), round(nums[5], 2)] if len(nums) >= 6 else [0.0, 0.0, 0.0],
                        "join_area": round(nums[6], 1) if len(nums) >= 7 else None,
                    }

        houses[hid] = {
            "house_id": hid,
            "house_type": m_type.group(1) if m_type else "HT_NPC_HOUSE",
            "mesh_name": m_mesh.group(1),
            "pos": [round(float(m_pos.group(1)), 3), round(float(m_pos.group(2)), 3), round(float(m_pos.group(3)), 3)] if m_pos else [0.0, 0.0, 0.0],
            "rot": [round(float(m_rot.group(1)), 2), round(float(m_rot.group(2)), 2), round(float(m_rot.group(3)), 2)] if m_rot else [0.0, 0.0, 0.0],
            "scale": [round(float(m_scl.group(1)), 3), round(float(m_scl.group(2)), 3), round(float(m_scl.group(3)), 3)] if m_scl else [1.3, 1.3, 1.3],
            "join_area": round(float(m_area.group(1)), 1) if m_area else 480.0,
            "join_oggs": join_oggs,
            "bye_oggs": bye_oggs,
            "common_locs": common_locs,
        }
    return houses


def _parse_village_rosters(village_lua: pathlib.Path) -> dict[str, list[str]]:
    txt = _strip_lua_comments(village_lua.read_text(encoding="utf-8-sig", errors="replace"))
    by_world_slug: dict[str, list[str]] = {}
    for m in re.finditer(r'Village\s*\[\s*VILLAGE_MAP_ID\["([^"]+)"\]\s*\]\s*=\s*\{', txt):
        i = m.end()
        depth = 1
        while i < len(txt) and depth > 0:
            if txt[i] == "{":
                depth += 1
            elif txt[i] == "}":
                depth -= 1
            i += 1
        body = txt[m.end() : i - 1]
        m_wid = re.search(r'WORLD_ID\s*=\s*WORLD_ID\["([^"]+)"\]', body)
        if not m_wid:
            continue
        w_enum = m_wid.group(1)
        slug = WORLD_ENUM_TO_SLUG.get(w_enum)
        if not slug:
            continue
        m_hl = re.search(r"HouseIDList\s*=\s*\{([^}]*)\}", body)
        if not m_hl:
            continue
        hids = re.findall(r'HOUSE_ID\["([^"]+)"\]', m_hl.group(1))
        by_world_slug[slug] = hids
    return by_world_slug


def build_town_npc_assets(kom_dir: pathlib.Path, script_dir: pathlib.Path, out_dir: pathlib.Path) -> dict:
    npcs_root = out_dir / "npcs"
    sfx_root = npcs_root / "sfx"
    npcs_root.mkdir(parents=True, exist_ok=True)
    sfx_root.mkdir(parents=True, exist_ok=True)

    idx = KomIndex(kom_dir)
    print(f"Indexed {idx.archive_count} KOM archives ({len(idx.entries):,} entries)")

    houses = _parse_houses(script_dir / "Dialog" / "DLG_Map_House.lua")
    rosters = _parse_village_rosters(script_dir / "Dialog" / "DLG_Map_Village.lua")

    # Ensure Ruben Village also includes Camilla & Ariel (commented out in legacy Ruben block,
    # placed cleanly on Ruben Village's walkable plaza so players can reach Sparring & Guild immediately!)
    ruben_extra = [
        ("HI_CAMILLA_PVP_HOUSE", [1450.0, 95.0, 120.0], [0.0, -15.0, 0.0]),
        ("HI_ARIEL_EVENT_HOUSE", [3450.0, 72.0, 180.0], [0.0, 15.0, 0.0]),
    ]

    # Ensure Feita Rest mirrors Feita Village's Helen/Glave or town NPCs cleanly
    if "feita_rest" not in rosters:
        rosters["feita_rest"] = ["HI_HELLEN_SHOP_HOUSE", "HI_GLAVE_HOUSE", "HI_POSTBOX", "HI_BILLBOARD"]

    # Build placements per world slug
    world_placements: dict[str, list[dict]] = {}
    needed_meshes: set[str] = set()
    needed_oggs: set[str] = set()

    slug_to_enum = {v: k for k, v in WORLD_ENUM_TO_SLUG.items()}

    for slug, hids in rosters.items():
        w_enum = slug_to_enum[slug]
        entries: list[dict] = []
        seen_hids: set[str] = set()
        for hid in hids:
            if hid in seen_hids or hid not in houses:
                continue
            seen_hids.add(hid)
            h = houses[hid]
            cl = h["common_locs"].get(w_enum)
            pos = cl["pos"] if cl else h["pos"]
            rot = cl["rot"] if cl else h["rot"]
            area = (cl["join_area"] if (cl and cl["join_area"]) else h["join_area"])
            # Skip unplaced (0,0,0) universal NPCs if they lacked a COMMON_NPC_LOCATION for this world
            if pos == [0.0, 0.0, 0.0] and h["common_locs"]:
                continue
            meta = HOUSE_METADATA.get(
                hid,
                {
                    "name": hid.replace("HI_", "").replace("_HOUSE", "").replace("_", " ").title(),
                    "title": "Town NPC",
                    "role": "npc",
                    "services": ["talk"],
                    "greeting": "Welcome to Elrios!",
                },
            )
            mkey = _slugify(h["mesh_name"])
            needed_meshes.add(h["mesh_name"])
            join_ogg = h["join_oggs"][0] if h["join_oggs"] else None
            bye_ogg = h["bye_oggs"][0] if h["bye_oggs"] else None
            if join_ogg:
                needed_oggs.add(join_ogg)
            if bye_ogg:
                needed_oggs.add(bye_ogg)
            entries.append(
                {
                    "house_id": hid,
                    "npc_key": mkey,
                    "name": meta["name"],
                    "title": meta["title"],
                    "role": meta["role"],
                    "services": list(meta["services"]),
                    "greeting": meta["greeting"],
                    "pos": pos,
                    "rot_deg": rot,
                    "scale": h["scale"],
                    "join_area": area,
                    "join_sfx": f"npcs/sfx/{join_ogg}" if join_ogg else None,
                    "bye_sfx": f"npcs/sfx/{bye_ogg}" if bye_ogg else None,
                }
            )

        if slug == "ruben_village":
            for hid, pos, rot in ruben_extra:
                if hid in seen_hids or hid not in houses:
                    continue
                h = houses[hid]
                meta = HOUSE_METADATA[hid]
                mkey = _slugify(h["mesh_name"])
                needed_meshes.add(h["mesh_name"])
                join_ogg = h["join_oggs"][0] if h["join_oggs"] else None
                if join_ogg:
                    needed_oggs.add(join_ogg)
                entries.append(
                    {
                        "house_id": hid,
                        "npc_key": mkey,
                        "name": meta["name"],
                        "title": meta["title"],
                        "role": meta["role"],
                        "services": list(meta["services"]),
                        "greeting": meta["greeting"],
                        "pos": pos,
                        "rot_deg": rot,
                        "scale": h["scale"],
                        "join_area": 420.0,
                        "join_sfx": f"npcs/sfx/{join_ogg}" if join_ogg else None,
                        "bye_sfx": None,
                    }
                )
        world_placements[slug] = entries

    # Add curated Guild Hall NPCs along Square_LineMap.lua's Grand Promenade (1.46m behind X=9354 rail, facing -90° toward player & camera)
    guild_hall_specs = [
        ("HI_ARIEL_EVENT_HOUSE", [9500.0, 0.0, 1200.0], [0.0, -90.0, 0.0], "Welcome to the Elrios Guild Hall! Manage guild ranks, skills, and hall buffs here."),
        ("HI_CAMILLA_PVP_HOUSE", [9500.0, 0.0, 200.0], [0.0, -90.0, 0.0], "Want a friendly guild spar? Create a private Sparring Room right from the Guild Hall!"),
        ("HI_PRIVATE_BANK", [9500.0, 0.0, -700.0], [0.0, -90.0, 0.0], "Guild storage and Cobo Bank services are always open for guild members."),
        ("HI_BILLBOARD", [9500.0, 0.0, 2100.0], [0.0, -90.0, 0.0], "Post guild notices or recruit new heroes on the Elrios Guild Board."),
    ]
    gh_entries: list[dict] = []
    for hid, pos, rot, greet in guild_hall_specs:
        if hid not in houses:
            continue
        h = houses[hid]
        meta = HOUSE_METADATA[hid]
        mkey = _slugify(h["mesh_name"])
        needed_meshes.add(h["mesh_name"])
        join_ogg = h["join_oggs"][0] if h["join_oggs"] else None
        if join_ogg:
            needed_oggs.add(join_ogg)
        gh_entries.append(
            {
                "house_id": hid,
                "npc_key": mkey,
                "name": meta["name"],
                "title": meta["title"],
                "role": meta["role"],
                "services": list(meta["services"]),
                "greeting": greet,
                "pos": pos,
                "rot_deg": rot,
                "scale": h["scale"],
                "join_area": 460.0,
                "join_sfx": f"npcs/sfx/{join_ogg}" if join_ogg else None,
                "bye_sfx": None,
            }
        )
    world_placements["guild_hall"] = gh_entries

    # Export deduplicated 3D NPC GLBs
    models: dict[str, dict] = {}
    total_glb_bytes = 0
    for mesh_name in sorted(needed_meshes):
        mkey = _slugify(mesh_name)
        glb_bytes, clips, m_cnt, img_cnt = _export_npc_mesh_glb(idx, mesh_name)
        if m_cnt < 1 or img_cnt < 1:
            raise RuntimeError(f"Zero-fallback guard failed for NPC {mesh_name}: meshes={m_cnt}, images={img_cnt}")
        rel = f"npcs/{mkey}.glb"
        (out_dir / rel).write_bytes(glb_bytes)
        total_glb_bytes += len(glb_bytes)
        models[mkey] = {
            "npc_key": mkey,
            "source_mesh": mesh_name,
            "glb_path": rel,
            "glb_bytes": len(glb_bytes),
            "glb_sha256": _sha256(glb_bytes),
            "mesh_count": m_cnt,
            "image_count": img_cnt,
            "clips": clips,
        }
        print(f"  [NPC] {mkey:32s} | {len(glb_bytes)/1024:6.1f} KB | meshes={m_cnt:2d} imgs={img_cnt:2d} | clips={clips}")

    # Export authentic OGG voice greetings
    extracted_sfx = 0
    available_sfx: set[str] = set()
    for ogg in sorted(needed_oggs):
        raw = idx.read_bytes(ogg)
        if raw:
            (sfx_root / ogg).write_bytes(raw)
            available_sfx.add(f"npcs/sfx/{ogg}")
            extracted_sfx += 1

    # Clear any missing SFX pointers cleanly so runtime never 404s
    total_placements = 0
    for slug, entries in world_placements.items():
        for e in entries:
            if e["join_sfx"] and e["join_sfx"] not in available_sfx:
                e["join_sfx"] = None
            if e["bye_sfx"] and e["bye_sfx"] not in available_sfx:
                e["bye_sfx"] = None
            total_placements += 1

    manifest = {
        "schema_version": 1,
        "pipeline": "heav3ns-client/town-npc-pipeline",
        "world_scale": 0.01,
        "model_count": len(models),
        "world_count": len(world_placements),
        "placement_count": total_placements,
        "sfx_count": extracted_sfx,
        "total_glb_bytes": total_glb_bytes,
        "models": models,
        "worlds": world_placements,
    }
    mpath = out_dir / "town_npcs_manifest.json"
    mpath.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(
        f"\nWrote {mpath} ({len(models)} unique animated 3D NPCs, "
        f"{total_placements} placements across {len(world_placements)} worlds, "
        f"{extracted_sfx} authentic OGG greetings, {total_glb_bytes/1024/1024:.2f} MB total GLBs)"
    )
    return manifest


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--kom-dir", type=pathlib.Path, default=pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data"))
    ap.add_argument("--script-dir", type=pathlib.Path, default=pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\Elsword\ClientScript"))
    ap.add_argument("--out-dir", type=pathlib.Path, default=pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets")
    args = ap.parse_args()
    build_town_npc_assets(args.kom_dir, args.script_dir, args.out_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

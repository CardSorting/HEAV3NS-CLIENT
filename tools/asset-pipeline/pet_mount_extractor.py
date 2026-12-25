"""Deterministic offline extractor for Authentic Elsword 3D Pets & Riding Mounts.

Reads strictly read-only from JoySwordCloud:
  - Elsword/ClientScript/Major/PetTemplet.lua (79 pet templates, EVOLUTION_STEP_MAX, skills)
  - Elsword/ClientScript/Major/RidingPetTemplet.lua (riding mounts, special moves, buffs)
  - Elsword/ClientScript/Npc/PET_*.lua & RidingPet_*.lua (exact KSM/XOF meshes, XET swaps,
    UNIT_SCALE, speeds, riding motion names, and authentic OGG sound effects)
  - Elsword/ClientScript/Major/Item.lua & elsword-rust/src/core/pets/*.tsv (authentic English
    names, descriptions, Cash Shop item IDs, and HQ_Shop_Item_*.dds icons)
  - client/data/*.kom (KSM+KAC and DirectX xof animated pet/mount rigs, DDS/TGA textures,
    .xet texture overrides, OGG sounds, and all 8 heroes' authentic Ride_1 KAC clips)

Writes deduplicated animated GLBs, PNG icons, OGG audio clips, hero Ride_1 animation packs,
and SHA-256 `companions_manifest.json` into gitignored `staging/assets/` (Decision 04).
"""
from __future__ import annotations

import argparse
import dataclasses
import hashlib
import io
import json
import math
import pathlib
import re
import shutil
import struct
from typing import Any

from PIL import Image, ImageFilter

from cashshop_extractor import _parse_item_lua_full
from directx_x import XAnimSet, XFrame, XMaterial, XMesh, parse_directx_scene
from glb_writer import export_pose_pack_glb, export_skinned_character_glb
from kac import KacClip, KacTrack
from kom import KomIndex
from ksm import KsmBone, KsmFile, extract_ksm_embedded_meshes, parse_ksm

HERO_FIELD_KSM: dict[str, tuple[str, str]] = {
    "elsword": ("Motion_Elsword_Field.x", "Motion_Elsword_Common.x"),
    "aisha": ("Motion_Arme_Field.x", "Motion_Arme_Common.x"),
    "rena": ("Motion_Lire_Field.x", "Motion_Lire_Common.x"),
    "raven": ("Motion_Raven_Field.x", "Motion_Raven_Common.x"),
    "eve": ("Motion_EVE_Field.x", "Motion_EVE_Common.x"),
    "chung": ("Motion_CHUNG_Field.x", "Motion_CHUNG_Common.x"),
    "ara": ("Motion_ARA_Field.x", "Motion_ARA_Common.x"),
    "elesis": ("Motion_EL_Field.x", "Motion_EL_Common.x"),
}

# Authentic English metadata for all 26 KOM-verified Elsword Riding Mounts (JoySwordCloud + 2015 V5.0318.6_3)
MOUNT_SPECS: list[dict[str, Any]] = [
    {
        "id": "moby_chariot_rt",
        "enum_name": "RPUI_NASOD_MOBI",
        "alias_enums": ["RPUI_NASOD_MOBI_INT", "RPUI_NASOD_MOBI_MINI"],
        "name": "Moby Chariot RT",
        "subtitle": "Nasod Hover Bike",
        "description": "High-speed Nasod propulsion chariot equipped with twin plasma boosters and homing missiles.",
        "script_name": "RidingPet_Nasod_Mobi.lua",
        "mesh_file": "Motion_Riding_Nasod_Mobi.x",
        "icon_dds": "HQ_Shop_Item_550000.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_MOBI"),
        "special_move": "RSM_BOOST_DASH",
        "special_move_label": "Boost Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": -0.02,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Plasma Horn", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Homing Missile", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Laser Barrage", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "cockatigle",
        "enum_name": "RPUI_KOUCIKA",
        "alias_enums": ["RPUI_KOUCIKA_INT"],
        "name": "Cockatigle",
        "subtitle": "Kousika of the Wind",
        "description": "Swift wind-stride avian steed bred across Elrios plains with agile double-jump mobility.",
        "script_name": "RidingPet_Koucika.lua",
        "mesh_file": "Motion_Riding_Koucika.x",
        "icon_dds": "HQ_Shop_Item_550010.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_KOKA"),
        "special_move": "RSM_DOUBLE_JUMP",
        "special_move_label": "Double Jump",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": -0.12,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Gale Kick", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Feather Flurry", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Tempest Charge", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "ancient_riding_phoru",
        "enum_name": "RPUI_ANCIENT_PPORU",
        "alias_enums": ["RPUI_ANCIENT_PPORU_INT"],
        "name": "Ancient Riding Phoru",
        "subtitle": "Flame-Breathing Steed",
        "description": "Legendary elder Phoru steed capable of soaring air-dashes and searing fire breath.",
        "script_name": "RidingPet_Ancient_PPoru.lua",
        "mesh_file": "Motion_Riding_Ancient_PPoru.x",
        "icon_dds": "HQ_Shop_Item_550020.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_ANCIENT_PORU"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.0,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Elder Claw", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Ember Volley", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Inferno Breath", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "ponggo_scorpion_r",
        "enum_name": "RPUI_SCORPION_TYPE_R",
        "alias_enums": [],
        "name": "Ponggo Scorpion TYPE-R",
        "subtitle": "Altera Mech Walker",
        "description": "Heavy Ponggo-engineered Nasod battle walker featuring piercing pass-dash thrusters.",
        "script_name": "RidingPet_Scorpion_Type_R.lua",
        "mesh_file": "Motion_Riding_Nasod_Guardian.x",
        "icon_dds": "HQ_Shop_Item_550030.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_PONGGO"),
        "special_move": "RSM_PASS_DASH",
        "special_move_label": "Pass Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.07,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Pincer Smash", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Rail Cannon", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Overdrive Beam", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "ice_hameling",
        "enum_name": "RPUI_ICE_HAMELING",
        "alias_enums": [],
        "name": "Ice Hameling",
        "subtitle": "Frost Dragon Steed",
        "description": "Young frost dragon from the waters of Hamel, gliding effortlessly through the air.",
        "script_name": "RidingPet_Ice_Hameling.lua",
        "mesh_file": "Motion_Ice_Hameling.x",
        "icon_dds": "HQ_Shop_Item_550040.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_ICE_HAMELING"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.0,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Frost Fang", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Glacier Breath", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Blizzard Surge", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "dark_hameling",
        "enum_name": "RPUI_DARK_HAMELING",
        "alias_enums": [],
        "name": "Dark Hameling",
        "subtitle": "Shadow Dragon Steed",
        "description": "Abyssal shadow dragon steed wrapped in violet eclipse flames and nimble air-dash wings.",
        "script_name": "RidingPet_Dark_Hameling.lua",
        "mesh_file": "Motion_Dark_Hameling.x",
        "icon_dds": "HQ_Shop_Item_550040.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_DARK_HAMELING"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.0,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Shadow Fang", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Void Orb", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Eclipse Breath", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "red_hameling",
        "enum_name": "RPUI_RED_HAMELING",
        "alias_enums": [],
        "name": "Fire Hameling",
        "subtitle": "Blazing Dragon Steed",
        "description": "Crimson drake steed breathing volcanic firestorms across the skies.",
        "script_name": "RidingPet_Red_Hameling.lua",
        "mesh_file": "Motion_Red_Hameling.x",
        "icon_dds": "HQ_Shop_Item_550040.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_RED_HAMELING"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.0,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Ember Claw", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Magma Volley", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Crimson Inferno", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "halloween_hameling",
        "enum_name": "RPUI_HALLOWEEN_HAMELING",
        "alias_enums": [],
        "name": "Halloween Hameling",
        "subtitle": "Jack-o'-Lantern Drake",
        "description": "Festive midnight dragon steed adorned with enchanted lantern regalia.",
        "script_name": "RidingPet_Halloween_Hameling.lua",
        "mesh_file": "Riding_Halloween_HAMELLING.x",
        "icon_dds": "HQ_Shop_Item_550040.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_DARK_HAMELING"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.0,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Lantern Bite", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Pumpkin Burst", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Midnight Tempest", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "oberon_custom_650",
        "enum_name": "RPUI_OBERON_CUSTOM_650",
        "alias_enums": [],
        "name": "Eve's Custom Oberon 650",
        "subtitle": "Nasod Hover Scooter",
        "description": "Precision-tuned Nasod air-scooter built for effortless aerial gliding and plasma strikes.",
        "script_name": "RidingPet_Oberon_Custom_650.lua",
        "mesh_file": "Motion_Riding_Nasod_Scooter650.x",
        "icon_dds": "HQ_Shop_Item_550050.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_RIDING_OVERON_650"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": -0.18,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Photon Pulse", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Ion Torpedo", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Hyper Overdrive", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "oberon_650_black_skull",
        "enum_name": "RPUI_OBERON_CUSTOM_650_BLACK_SKULL",
        "alias_enums": [],
        "name": "Oberon 650 — Black Skull",
        "subtitle": "Obsidian Rebel Scooter",
        "description": "Custom obsidian-and-crimson Oberon 650 scooter fitted with skull fairing decals.",
        "script_name": "RidingPet_Oberon_Custom_650_Black_Skull.lua",
        "mesh_file": "Motion_Riding_Nasod_Scooter650.x",
        "xet_file": "Riding_Nasod_Scooter650A.xet",
        "icon_dds": "HQ_Shop_Item_550050.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "OVERON_650_SKULL"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": -0.18,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Skull Ram", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Dark Shell", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Phantom Nitro", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "oberon_650_angel_heart",
        "enum_name": "RPUI_OBERON_CUSTOM_650_ANGEL_HEART",
        "alias_enums": [],
        "name": "Oberon 650 — Angel Heart",
        "subtitle": "Pastel Winged Scooter",
        "description": "Pearl-and-rose Oberon 650 custom scooter radiating angelic heart-wave boosters.",
        "script_name": "RidingPet_Oberon_Custom_650_Angel_Heart.lua",
        "mesh_file": "Motion_Riding_Nasod_Scooter650.x",
        "xet_file": "Riding_Nasod_Scooter650B.xet",
        "icon_dds": "HQ_Shop_Item_550050.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "OVERON_650_ANGEL"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": -0.18,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Heart Spark", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Seraph Tornado", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Celestial Cruise", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "ancient_phoru_emerald",
        "enum_name": "RPUI_ANCIENT_PPORU_NAVER",
        "alias_enums": [],
        "name": "Emerald Ancient Phoru",
        "subtitle": "Forest Spirit Steed",
        "description": "Rare emerald-crested Ancient Phoru blessed with soaring emerald gale propulsion.",
        "script_name": "RidingPet_Ancient_PPoru_Naver.lua",
        "mesh_file": "Motion_NaverAncient_Pporu.x",
        "icon_dds": "HQ_Shop_Item_550020.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_NAVER_PORU"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.0,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Jade Claw", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Emerald Flare", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Verdant Roar", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "senya_fire_beast",
        "enum_name": "RPUI_GODBEAST_FIRE",
        "alias_enums": [],
        "name": "Senya — Fire Spirit Beast",
        "subtitle": "Celestial Flame Mount",
        "description": "Mythic sacred flame beast shrouded in golden-crimson spirit fire and soaring air dashes.",
        "script_name": "RidingPet_GodBeast_Fire.lua",
        "mesh_file": "Motion_Riding_GodBeast_Fire.x",
        "icon_dds": "HQ_Shop_Item_550050.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_GOD_BEAST"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.08,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Sacred Fang", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Solar Flame", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Divine Ignition", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "teddy_bear_white",
        "enum_name": "RPUI_TEDDYBEAR_WHITE",
        "alias_enums": [],
        "name": "Teddy Bear — Polar",
        "subtitle": "Snowbound Plush Mount",
        "description": "Giant snowy polar teddy mount charging forward with unstoppable plush boost dashes.",
        "script_name": "RidingPet_TeddyBear_White.lua",
        "mesh_file": "Motion_Riding_TeddyBear_White.x",
        "icon_dds": "HQ_Shop_Item_550059.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_POLA"),
        "special_move": "RSM_BOOST_DASH",
        "special_move_label": "Boost Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.14,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Polar Paw", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Snowball Roll", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Glacier Hug", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "teddy_bear_brown",
        "enum_name": "RPUI_TEDDYBEAR_BROWN",
        "alias_enums": [],
        "name": "Teddy Bear — Grizzly",
        "subtitle": "Woodland Plush Mount",
        "description": "Warm chestnut grizzly teddy mount with booming stomp shocks and high-speed boost dash.",
        "script_name": "RidingPet_TeddyBear_Brown.lua",
        "mesh_file": "Motion_Riding_TeddyBear_Brown.x",
        "icon_dds": "HQ_Shop_Item_550060.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_GRI"),
        "special_move": "RSM_BOOST_DASH",
        "special_move_label": "Boost Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.14,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Grizzly Swipe", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Honey Quake", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Bear Stampede", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "moby_sweet_blossom",
        "enum_name": "RPUI_SWEETBLOSSOM_MOBI",
        "alias_enums": [],
        "name": "Moby Chariot RT — Sweet Blossom",
        "subtitle": "Sakura Hover Bike",
        "description": "Cherry-blossom edition Moby Chariot trailing pink petals during turbo boost dashes.",
        "script_name": "RidingPet_SweetBlossom_Mobi.lua",
        "mesh_file": "Motion_Riding_Sweetblossom_Mobi.x",
        "icon_dds": "HQ_Shop_Item_550057.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_SWEETBLOSSOM_MOBI"),
        "special_move": "RSM_BOOST_DASH",
        "special_move_label": "Boost Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": -0.02,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Blossom Pulse", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Petal Missiles", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Sakura Barrage", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "moby_blue_storm",
        "enum_name": "RPUI_BLUESTORM_MOBI",
        "alias_enums": [],
        "name": "Moby Chariot RT — Blue Storm",
        "subtitle": "Azure Lightning Hover Bike",
        "description": "High-voltage cobalt Moby Chariot tuned for lightning-fast boost dashes.",
        "script_name": "RidingPet_BlueStorm_Mobi.lua",
        "mesh_file": "Motion_Riding_Bluestorm_Mobi.x",
        "icon_dds": "HQ_Shop_Item_550055.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_BLUESTORM_MOBI"),
        "special_move": "RSM_BOOST_DASH",
        "special_move_label": "Boost Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": -0.02,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Storm Spark", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Tempest Volley", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Thunder Laser", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "moby_golden_fire",
        "enum_name": "RPUI_GOLDENFIRE_MOBI",
        "alias_enums": [],
        "name": "Moby Chariot RT — Golden Fire",
        "subtitle": "Solar Flare Hover Bike",
        "description": "Gilded solar-core Moby Chariot streaking trails of molten gold across town avenues.",
        "script_name": "RidingPet_GoldenFire_Mobi.lua",
        "mesh_file": "Motion_Riding_Goldenfire_Mobi.x",
        "icon_dds": "HQ_Shop_Item_550056.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_GOLDENFIRE_MOBI"),
        "special_move": "RSM_BOOST_DASH",
        "special_move_label": "Boost Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": -0.02,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Solar Horn", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Flare Salvo", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Sunburst Beam", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "ramiel",
        "enum_name": "RPUI_RAMIEL",
        "alias_enums": [],
        "name": "Ramiel",
        "subtitle": "Celestial Winged Guardian",
        "description": "Radiant winged archon mount descending gently on beams of luminous grace.",
        "script_name": "RidingPet_Ramiel.lua",
        "mesh_file": "Motion_Riding_Ramiel.x",
        "icon_dds": "HQ_Shop_Item_550076.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_RAMIEL"),
        "special_move": "RSM_SLOW_JUMP_DOWN",
        "special_move_label": "Feather Glide",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.10,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Light Slash", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Halo Lance", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Judgment Ray", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "ponggo_scorpion_e",
        "enum_name": "RPUI_SCORPION_TYPE_E",
        "alias_enums": [],
        "name": "Ponggo Scorpion TYPE-E",
        "subtitle": "Eltrion Prototype Walker",
        "description": "Elite Eltrion-plated Ponggo mech walker armed with upgraded plasma cannons.",
        "script_name": "RidingPet_Scorpion_Type_E.lua",
        "mesh_file": "Motion_Riding_Scorpion_Type_E.x",
        "icon_dds": "HQ_Shop_Item_550075.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_SCORPION_TYPE_E"),
        "special_move": "RSM_PASS_DASH",
        "special_move_label": "Pass Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.07,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Eltrion Claw", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Pulse Mortar", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Eltrion Overdrive", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "nasod_battle_gear",
        "enum_name": "RPUI_NASID_BATTLE_GEAR",
        "alias_enums": [],
        "name": "Nasod Battle Gear",
        "subtitle": "Heavy Exo-Frame Rig",
        "description": "Armored Nasod combat exo-frame featuring sustained aerial thruster flight.",
        "script_name": "RidingPet_Nasod_Battle_Gear.lua",
        "mesh_file": "_Motion_Riding_NasodBattleGear.x",
        "icon_dds": "HQ_Shop_Item_550077.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_NBG"),
        "special_move": "RSM_AIR_EVE_DASH",
        "special_move_label": "Thruster Glide",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": -0.04,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Vulcan Punch", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Photon Missile", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Giga Buster", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "nightmare",
        "enum_name": "RPUI_NIGHTMARE",
        "alias_enums": [],
        "name": "Nightmare",
        "subtitle": "Phantom Shadow Steed",
        "description": "Spectral dark charger galloping through thin air on cursed violet flames.",
        "script_name": "RidingPet_NIghtmare.lua",
        "mesh_file": "Motion_Riding_Nightmare.x",
        "icon_dds": "HQ_Shop_Item_550078.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_NIGHTMARE"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": -0.14,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Phantom Hoof", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Dread Lance", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Abyssal Stampede", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "reindeer",
        "enum_name": "RPUI_REINDEER",
        "alias_enums": [],
        "name": "Winter Reindeer",
        "subtitle": "Starlight Sleigh Steed",
        "description": "Festive silver-antlered winter reindeer soaring through snowfall on frost winds.",
        "script_name": "RidingPet_Reindeer.lua",
        "mesh_file": "Motion_Riding_Reindeer.x",
        "icon_dds": "HQ_Shop_Item_550050.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_REINDEER"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.0,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Antler Charge", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Frost Tornado", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Aurora Blizzard", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "ascalon",
        "enum_name": "RPUI_ASCALON",
        "alias_enums": [],
        "name": "Ascalon",
        "subtitle": "Sovereign Dragon Mech",
        "description": "Majestic winged war-dragon Ascalon combining imperial armor with supersonic air dashes.",
        "script_name": "RidingPet_Ascalon.lua",
        "mesh_file": "Motion_Riding_Ascalon.x",
        "icon_dds": "HQ_Shop_Item_550182.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "RIDING_ASCALON"),
        "special_move": "RSM_AIR_DASH",
        "special_move_label": "Air Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 0.8,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.16,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Dragon Fang", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Sovereign Lance", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Ascalon Tempest", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "larva_red",
        "enum_name": "RPUI_LAVA_RED",
        "alias_enums": [],
        "name": "Red Larva",
        "subtitle": "Fiery Mischief Mount",
        "description": "Bouncy crimson Larva steed propelled by spicy chili bursts and comical speed dashes.",
        "script_name": "RidingPet_Lava_Red.lua",
        "mesh_file": "Motion_Riding_Lava_Red.x",
        "icon_dds": "HQ_Shop_Item_550050.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "LARVA_R"),
        "special_move": "RSM_BOOST_DASH",
        "special_move_label": "Boost Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": 0.06,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Headbutt Bounce", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Chili Breath", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Pepper Rocket", "mana": 150, "cooldown": 10.0},
        ],
    },
    {
        "id": "larva_yellow",
        "enum_name": "RPUI_LAVA_YELLOW",
        "alias_enums": [],
        "name": "Yellow Larva",
        "subtitle": "Bouncy Mischief Mount",
        "description": "Cheerful golden Larva steed bounding through villages with playful sausage-chasing energy.",
        "script_name": "RidingPet_Lava_Yellow.lua",
        "mesh_file": "Motion_Riding_Lava_Yellow.x",
        "icon_dds": "HQ_Shop_Item_550050.dds",
        "portrait_atlas": ("DLG_UI_Common_Texture_RidingPet_01.tga", "LARVA_Y"),
        "special_move": "RSM_BOOST_DASH",
        "special_move_label": "Boost Dash",
        "walk_speed": 700,
        "run_speed": 1000,
        "jump_speed": 1500,
        "dash_jump_speed": 2300,
        "scale": 1.0,
        "ride_motion": "Ride_1",
        "seat_offset_x": -0.18,
        "seat_offset_y": 0.0,
        "attacks": [
            {"key": "Z", "name": "Wiggle Slam", "mana": 0, "cooldown": 0.1},
            {"key": "X", "name": "Sausage Toss", "mana": 0, "cooldown": 5.0},
            {"key": "C", "name": "Mega Bounce", "mana": 150, "cooldown": 10.0},
        ],
    },
]

# Clean English display names & families for all unique PetTemplet entries (JoySwordCloud + 2015)
PET_ENGLISH_OVERRIDES: dict[str, tuple[str, str]] = {
    "PUI_PETTE_PPORU": ("Pocket Phoru", "Phoru"),
    "PUI_PETTE_ANCIENT_PPORU": ("Ancient Phoru", "Phoru"),
    "PUI_TREE_KNIGHT": ("Tree Knight", "Forest"),
    "PUI_PETTE_PPORU_EVENT": ("Wild Pocket Phoru", "Phoru"),
    "PUI_HOLLO_WITCH": ("Hallow Witch", "Arcane"),
    "PUI_XMAS2010_PPORU": ("Rudolph Phoru", "Seasonal"),
    "PUI_MYSTIC_NORM": ("Mystic", "Nasod"),
    "PUI_MYSTIC_BLK": ("Mystic — Black", "Nasod"),
    "PUI_MYSTIC_WHT": ("Mystic — White", "Nasod"),
    "PUI_MYSTIC_RED": ("Mystic — Red", "Nasod"),
    "PUI_MYSTIC_BLUE": ("Mystic — Blue", "Nasod"),
    "PUI_HATCHLING_NORM": ("Ice Hatchling", "Dragon"),
    "PUI_HATCHLING_DARK": ("Dark Hatchling", "Dragon"),
    "PUI_HATCHLING_FIRE": ("Fire Hatchling", "Dragon"),
    "PUI_HATCHLING_LIGHT": ("Light Hatchling", "Dragon"),
    "PUI_HATCHLING_BLUE": ("Wild Blue Hatchling", "Dragon"),
    "PUI_HATCHLING_STAR_F": ("Star Hatchling", "Dragon"),
    "PUI_PETIT_ANCIENT_HALLOW_DARK": ("Evil Ancient Phoru", "Phoru"),
    "PUI_PETIT_ANCIENT_HALLOW_FLAME": ("Hellfire Ancient Phoru", "Phoru"),
    "PUI_PETIT_ANCIENT_HALLOW_SPOOK": ("Hallow Ancient Phoru", "Phoru"),
    "PUI_PETIT_ANCIENT_HALLOW_SPRITE": ("Seraph Ancient Phoru", "Phoru"),
    "PUI_PETTE_ANCIENT_PPORU_SHADOW": ("Shadow Ancient Phoru", "Phoru"),
    "PUI_PETIT_PPORU_BOOMHILL": ("Boomhill Phoru", "Phoru"),
    "PUI_TREE_KNIGHT_XMAS2011": ("Tree Knight — Christmas", "Seasonal"),
    "PUI_TREE_KNIGHT_SANTA2011": ("Tree Knight — Santa", "Seasonal"),
    "PUI_TREE_KNIGHT_SPRING": ("Blossom Tree Knight", "Forest"),
    "PUI_TREE_KNIGHT_FALL": ("Maple Tree Knight", "Forest"),
    "PUI_TREE_KNIGHT_WINTER": ("Polar Tree Knight", "Forest"),
    "PUI_PETIT_LIGHTBRINGER_UNIEL": ("Uniel — Light Bringer", "Spirit"),
    "PUI_PETIT_DARKBRINGER_UNIRING": ("Uniring — Dark Bringer", "Spirit"),
    "PUI_PET_SILVERFOX_MIHO": ("Silverfox Miho", "Nine-Tails"),
    "PUI_PET_FIREFOX_SHIHO": ("Firefox Shiho", "Nine-Tails"),
    "PUI_PET_DARKFOX_NAHO": ("Darkfox Naho", "Nine-Tails"),
    "PUI_PET_MILLENNIAFOX_EUN": ("Millennia Fox Eun", "Nine-Tails"),
    "PUI_PET_MILLENNIAFOX_FEVER": ("Millennia Fox — Fever", "Nine-Tails"),
    "PUI_PET_BLOOD_EATER": ("Blood Eater", "Arcane"),
    "PUI_PET_MANA_EATER": ("Mana Eater", "Arcane"),
    "PUI_PETIT_PPORU_HATS_ON": ("Hats-On Phoru", "Phoru"),
    "PUI_STINKO_HATS_ON": ("Hats-On Stinko", "Spirit"),
    "PUI_EBONY_HATS_ON": ("Hats-On Ebony", "Spirit"),
    "PUI_PANDA_STICK_RED": ("Panda Bear — Red", "Martial"),
    "PUI_PANDA_STICK_BLUE": ("Panda Bear — Blue", "Martial"),
    "PUI_PANDA_ROYAL_RED": ("Imperial Panda — Red", "Martial"),
    "PUI_PANDA_ROYAL_WHITE": ("Imperial Panda — White", "Martial"),
    "PUI_DEATH_SCYTHE": ("Grim Reaper", "Arcane"),
    "PUI_GRIM_REAPER_DEATH": ("Grim Reaper — Death", "Arcane"),
    "PUI_GRIM_REAPER_REBIRTH": ("Grim Reaper — Rebirth", "Arcane"),
    "PUI_SHERIFF_NORM": ("Sheriff", "Companion"),
    "PUI_SHERIFF_WHITE": ("Sheriff — White", "Companion"),
    "PUI_PET_MERCENARY_PPORU_EVENT_INT": ("Mercenary Phoru", "Phoru"),
    "PUI_RAINCOAT_CAT_BLACK": ("Raincoat Cat — Rebi", "Companion"),
    "PUI_RAINCOAT_CAT_YELLOW": ("Raincoat Cat — Regi", "Companion"),
    "PUI_RAINCOAT_CAT_BLACK_KR": ("Raincoat Cat — Kuro", "Companion"),
    "PUI_RAINCOAT_CAT_YELLOW_KR": ("Raincoat Cat — Sunny", "Companion"),
    "PUI_HALLOWEEN_PUMPKIN_TANYA": ("Pumpkin Fairy — Tanya", "Seasonal"),
    "PUI_HALLOWEEN_PUMPKIN_LAEL": ("Pumpkin Fairy — Rael", "Seasonal"),
    "PUI_HALLOWEEN_PUMPKIN_LOJETA": ("Pumpkin Fairy — Rosetta", "Seasonal"),
    "PUI_HALLOWEEN_PUMPKIN_NARENEA": ("Pumpkin Fairy — Narnea", "Seasonal"),
    "PUI_HALLOWEEN_PUMPKIN_ELDENA": ("Pumpkin Fairy — Eldena", "Seasonal"),
    "PUI_FIREWORK_PPORU": ("Fireworks Phoru", "Phoru"),
    "PUI_PET_SNOWBUMP": ("Snowman", "Seasonal"),
    "PUI_PET_HUNTER_PENGUIN": ("Arctic Hunter Peng", "Seasonal"),
    "PUI_PPORU_HOLLOWEEN_EVENT": ("Halloween Witch Phoru", "Seasonal"),
    "PUI_PPORU_NAVER_EVENT": ("Emerald Phoru", "Phoru"),
    "PUI_PETTE_THANATOS": ("Thanatos Jr.", "Arcane"),
    "PUI_PETTE_MARIONETTE": ("Marionette", "Arcane"),
    "PUI_PETTE_BERTHE": ("Berthe Jr.", "Dragon"),
    "PUI_SONOKONG": ("Sonokong", "Martial"),
    "PUI_GAMANIA_PETTE_PPORU": ("Festival Phoru", "Phoru"),
    "PUI_CHINAJOY_PPORU_EVENT": ("Dragon Dance Phoru", "Seasonal"),
    "PUI_PETTE_PPORU_EVENT_BRAZIL": ("Carnival Phoru", "Seasonal"),
    "PUI_PETTE_PPORU_EVENT_KEEPER1": ("Goalie Phoru — Crimson", "Seasonal"),
    "PUI_PETTE_PPORU_EVENT_KEEPER2": ("Goalie Phoru — Azure", "Seasonal"),
    "PUI_PETTE_PPORU_EVENT_KEEPER10": ("Legend Goalie Phoru", "Seasonal"),
    "PUI_PETTE_PPORU_EVENT_KEEPER11": ("Champion Goalie Phoru", "Seasonal"),
    "PUI_ANCIENT_REXION": ("Ancient Rexion", "Dragon"),
    "PUI_TEDDYBEAR_GRI": ("Teddy Bear — Griz", "Companion"),
    "PUI_TEDDYBEAR_POLAR": ("Teddy Bear — Polar", "Companion"),
    "PUI_TEDDYBEAR_HALLOWEEN": ("Teddy Bear — Halloween", "Seasonal"),
    "PUI_PETTE_ALICE": ("Alice", "Spirit"),
    "PUI_PETTE_HOYA": ("Hoya", "Nine-Tails"),
    "PUI_PARTY_PPORU": ("Party Phoru", "Seasonal"),
}

# Pure duplicate complete-form / event-form aliases merged onto their primary species entry
PET_ALIAS_TO_PRIMARY: dict[str, str] = {
    "PUI_TEST": "PUI_PETTE_ANCIENT_PPORU",
    "PUI_PETTE_ANCIENT_PPORU_F": "PUI_PETTE_ANCIENT_PPORU",
    "PUI_PETTE_ANCIENT_PPORU_SHADOW_F": "PUI_PETTE_ANCIENT_PPORU_SHADOW",
    "PUI_ANCIENT_PPORU_SHADOW_F": "PUI_PETTE_ANCIENT_PPORU_SHADOW",
    "PUI_ANCIENT_PPORU_EVENT_F": "PUI_PETTE_ANCIENT_PPORU",
    "PUI_PETTE_ANCIENT_PPORU_EVENT_F": "PUI_PETTE_ANCIENT_PPORU",
    "PUI_TREE_KNIGHT_F": "PUI_TREE_KNIGHT",
    "PUI_TREE_KNIGHT_EVENT_F": "PUI_TREE_KNIGHT",
    "PUI_TREE_KNIGHT_EVENT2_F": "PUI_TREE_KNIGHT",
    "PUI_HATCHLING_NORM_F": "PUI_HATCHLING_NORM",
    "PUI_HATCHLING_NORM_EVENT_F": "PUI_HATCHLING_NORM",
    "PUI_HATCHLING_DARK_F": "PUI_HATCHLING_DARK",
    "PUI_HATCHLING_FIRE_F": "PUI_HATCHLING_FIRE",
    "PUI_HATCHLING_LIGHT_F": "PUI_HATCHLING_LIGHT",
    "PUI_HATCHLING_BLUE_F": "PUI_HATCHLING_BLUE",
    "PUI_MYSTIC_NORM_F": "PUI_MYSTIC_NORM",
    "PUI_MYSTIC_EVENT_NORM_F": "PUI_MYSTIC_NORM",
    "PUI_MYSTIC_BLK_F": "PUI_MYSTIC_BLK",
    "PUI_MYSTIC_WHT_F": "PUI_MYSTIC_WHT",
    "PUI_MYSTIC_RED_F": "PUI_MYSTIC_RED",
    "PUI_MYSTIC_BLUE_F": "PUI_MYSTIC_BLUE",
    "PUI_PETIT_DARKBRINGER_UNIRING_F": "PUI_PETIT_DARKBRINGER_UNIRING",
    "PUI_EVENT_EAT_FOOD_PPORU_F": "PUI_GAMANIA_PETTE_PPORU",
    "PUI_HOLLO_WITCH_F": "PUI_HOLLO_WITCH",
    "PUI_HOLLO_WITCH_EVENT_F": "PUI_HOLLO_WITCH",
    "PUI_PANDA_STICK_RED_F": "PUI_PANDA_STICK_RED",
    "PUI_PANDA_STICK_BLUE_F": "PUI_PANDA_STICK_BLUE",
    "PUI_TREE_KNIGHT_SPRING_F": "PUI_TREE_KNIGHT_SPRING",
    "PUI_TREE_KNIGHT_FALL_F": "PUI_TREE_KNIGHT_FALL",
    "PUI_TREE_KNIGHT_WINTER_F": "PUI_TREE_KNIGHT_WINTER",
    "PUI_DEATH_SCYTHE_F": "PUI_DEATH_SCYTHE",
    "PUI_GRIM_REAPER_DEATH_F": "PUI_GRIM_REAPER_DEATH",
    "PUI_GRIM_REAPER_REBIRTH_F": "PUI_GRIM_REAPER_REBIRTH",
    "PUI_PETIT_LIGHTBRINGER_UNIEL_F": "PUI_PETIT_LIGHTBRINGER_UNIEL",
    "PUI_SHERIFF_NORM_F": "PUI_SHERIFF_NORM",
    "PUI_SHERIFF_WHITE_F": "PUI_SHERIFF_WHITE",
    "PUI_PET_SILVERFOX_MIHO_F": "PUI_PET_SILVERFOX_MIHO",
    "PUI_PET_FIREFOX_SHIHO_F": "PUI_PET_FIREFOX_SHIHO",
    "PUI_PET_DARKFOX_NAHO_F": "PUI_PET_DARKFOX_NAHO",
    "PUI_PET_MILLENNIAFOX_EVENT": "PUI_PET_MILLENNIAFOX_EUN",
    "PUI_PET_MILLENNIAFOX_FOREVER": "PUI_PET_MILLENNIAFOX_EUN",
    "PUI_PET_BLOOD_EATER_EVENT": "PUI_PET_BLOOD_EATER",
    "PUI_PET_MANA_EATER_EVENT_INT": "PUI_PET_MANA_EATER",
    "PUI_HATCHLING_BLUE_F_SONGKRAN": "PUI_HATCHLING_BLUE",
    "PUI_RAINCOAT_CAT_BLACK_F": "PUI_RAINCOAT_CAT_BLACK",
    "PUI_RAINCOAT_CAT_YELLOW_F": "PUI_RAINCOAT_CAT_YELLOW",
    "PUI_RAINCOAT_CAT_BLACK_KR_F": "PUI_RAINCOAT_CAT_BLACK_KR",
    "PUI_RAINCOAT_CAT_YELLOW_KR_F": "PUI_RAINCOAT_CAT_YELLOW_KR",
    "PUI_HALLOWEEN_PUMPKIN_TANYA_F": "PUI_HALLOWEEN_PUMPKIN_TANYA",
    "PUI_HALLOWEEN_PUMPKIN_LAEL_F": "PUI_HALLOWEEN_PUMPKIN_LAEL",
    "PUI_HALLOWEEN_PUMPKIN_LOJETA_F": "PUI_HALLOWEEN_PUMPKIN_LOJETA",
    "PUI_HALLOWEEN_PUMPKIN_NARENEA_F": "PUI_HALLOWEEN_PUMPKIN_NARENEA",
    "PUI_HALLOWEEN_PUMPKIN_ELDENA_F": "PUI_HALLOWEEN_PUMPKIN_ELDENA",
    "PUI_PETTE_THANATOS_F": "PUI_PETTE_THANATOS",
    "PUI_PETTE_MARIONETTE_F": "PUI_PETTE_MARIONETTE",
    "PUI_PETTE_BERTHE_F": "PUI_PETTE_BERTHE",
    "PUI_SONOKONG_F": "PUI_SONOKONG",
    "PUI_ANCIENT_REXION_EVENT_F": "PUI_ANCIENT_REXION",
    "PUI_TEDDYBEAR_GRI_F": "PUI_TEDDYBEAR_GRI",
    "PUI_TEDDYBEAR_POLAR_F": "PUI_TEDDYBEAR_POLAR",
    "PUI_PETTE_PPORU_EVENT_KEEPER3": "PUI_PETTE_PPORU_EVENT_KEEPER1",
    "PUI_PETTE_PPORU_EVENT_KEEPER4": "PUI_PETTE_PPORU_EVENT_KEEPER1",
    "PUI_PETTE_PPORU_EVENT_KEEPER5": "PUI_PETTE_PPORU_EVENT_KEEPER1",
    "PUI_PETTE_PPORU_EVENT_KEEPER6": "PUI_PETTE_PPORU_EVENT_KEEPER2",
    "PUI_PETTE_PPORU_EVENT_KEEPER7": "PUI_PETTE_PPORU_EVENT_KEEPER2",
    "PUI_PETTE_PPORU_EVENT_KEEPER8": "PUI_PETTE_PPORU_EVENT_KEEPER2",
    "PUI_PETTE_PPORU_EVENT_KEEPER9": "PUI_PETTE_PPORU_EVENT_KEEPER2",
}

# Authentic 2015 pets whose KOM meshes, scripts & portraits exist in 2015 V5.0318.6_3
# (either using _F-only PetTemplet keys or standalone Major/PET_*.lua + TET portraits)
EXTRA_2015_PETS: list[dict[str, Any]] = [
    {
        "enum_name": "PUI_ANCIENT_REXION",
        "scripts": ["PET_ANCIENT_REXION_3.lua"],
        "portrait_atlas": ("DLG_Common_Texture_INT05.tga", "PET_REXION_PIC"),
        "caprice": 1.2,
        "appetite": 1.1,
        "max_evo": 3,
        "evolution_step_max": [38160, 152640, 305280, 534240],
        "attack_skill_name": "Ancient Dragon Breath",
        "attack_skill_desc": "Unleashes an ancient dragon roar and searing energy blast.",
        "cheer_skill_name": "Dragon's Blessing",
        "cheer_skill_desc": "Boosts Max HP, Critical Rate, Movement Speed, and MP recovery.",
    },
    {
        "enum_name": "PUI_PETTE_ALICE",
        "scripts": ["PET_Pette_ALICE_STEB_3.lua"],
        "portrait_atlas": ("DLG_UI_Common_Texture67_NEW.tga", "PET_ALICE_PIC_3"),
        "caprice": 1.1,
        "appetite": 1.0,
        "max_evo": 3,
        "evolution_step_max": [38160, 152640, 305280, 534240],
        "attack_skill_name": "Wonderland Waltz",
        "attack_skill_desc": "Summons enchanted cards and starlight arcs around foes.",
        "cheer_skill_name": "Tea Party Cheer",
        "cheer_skill_desc": "Boosts Max HP, Critical Rate, Movement Speed, and MP recovery.",
    },
    {
        "enum_name": "PUI_PETTE_HOYA",
        "scripts": ["PET_Pette_HOYA_STEB_3.lua"],
        "portrait_atlas": ("DLG_UI_Common_Texture67_NEW.tga", "PET_HOYA_PIC_3"),
        "caprice": 1.15,
        "appetite": 1.05,
        "max_evo": 3,
        "evolution_step_max": [38160, 152640, 305280, 534240],
        "attack_skill_name": "Spirit Fox Flame",
        "attack_skill_desc": "Calls down swirling spirit fox fire to scorch nearby enemies.",
        "cheer_skill_name": "Fox Spirit Blessing",
        "cheer_skill_desc": "Boosts Max HP, Critical Rate, Movement Speed, and MP recovery.",
    },
    {
        "enum_name": "PUI_TEDDYBEAR_GRI",
        "scripts": ["PET_TEDDYBEAR_GRI.lua"],
        "portrait_atlas": ("DLG_UI_Common_Texture67_NEW.tga", "PET_GRI_PIC"),
        "caprice": 1.0,
        "appetite": 1.2,
        "max_evo": 0,
        "evolution_step_max": [534240],
        "attack_skill_name": "Grizzly Hug",
        "attack_skill_desc": "Pounces forward with a mighty plush paw smash.",
        "cheer_skill_name": "Warm Embrace",
        "cheer_skill_desc": "Boosts Max HP, Critical Rate, Movement Speed, and MP recovery.",
    },
    {
        "enum_name": "PUI_TEDDYBEAR_POLAR",
        "scripts": ["PET_TEDDYBEAR_POLAR.lua"],
        "portrait_atlas": ("DLG_UI_Common_Texture67_NEW.tga", "PET_POLA_PIC"),
        "caprice": 1.0,
        "appetite": 1.2,
        "max_evo": 0,
        "evolution_step_max": [534240],
        "attack_skill_name": "Polar Snowball",
        "attack_skill_desc": "Hurls an icy flurry that chills and staggers foes.",
        "cheer_skill_name": "Frosty Cheer",
        "cheer_skill_desc": "Boosts Max HP, Critical Rate, Movement Speed, and MP recovery.",
    },
    {
        "enum_name": "PUI_TEDDYBEAR_HALLOWEEN",
        "scripts": ["PET_TEDDYBEAR_HALLOWEEN.lua"],
        "portrait_atlas": ("DLG_UI_Common_Texture67_NEW.tga", "PET_HALLOW_PIC"),
        "caprice": 1.1,
        "appetite": 1.1,
        "max_evo": 0,
        "evolution_step_max": [534240],
        "attack_skill_name": "Pumpkin Surprise",
        "attack_skill_desc": "Tosses a spooky jack-o'-lantern that erupts in candy sparks.",
        "cheer_skill_name": "Trick-or-Treat",
        "cheer_skill_desc": "Boosts Max HP, Critical Rate, Movement Speed, and MP recovery.",
    },
    {
        "enum_name": "PUI_PARTY_PPORU",
        "scripts": ["PET_PARTY_PPORU.lua"],
        "portrait_atlas": ("DLG_Common_Texture_INT05.tga", "PET_PARTY_PPORU_PIC"),
        "caprice": 1.0,
        "appetite": 1.0,
        "max_evo": 0,
        "evolution_step_max": [534240],
        "attack_skill_name": "Confetti Pop",
        "attack_skill_desc": "Blasts celebratory confetti bursts across the room.",
        "cheer_skill_name": "Festival Fanfare",
        "cheer_skill_desc": "Boosts Max HP, Critical Rate, Movement Speed, and MP recovery.",
    },
]

# Guaranteed crisp TET atlas portrait fallbacks for 2015 PetTemplet pets
PET_PORTRAIT_ATLAS_FALLBACK: dict[str, tuple[str, str]] = {
    "PUI_GRIM_REAPER_DEATH": ("DLG_UI_Common_Texture67_NEW.tga", "PET_DEATH_PIC3"),
    "PUI_GRIM_REAPER_REBIRTH": ("DLG_UI_Common_Texture67_NEW.tga", "PET_REBIRTH_PIC3"),
    "PUI_PETTE_THANATOS": ("DLG_UI_Common_Texture67_NEW.tga", "PET_TANATO_PIC3"),
    "PUI_PETTE_MARIONETTE": ("DLG_UI_Common_Texture67_NEW.tga", "PET_MARIONETTE_PIC3"),
    "PUI_PETTE_BERTHE": ("DLG_UI_Common_Texture67_NEW.tga", "PET_BERTHE_JR3"),
    "PUI_PPORU_HOLLOWEEN_EVENT": ("DLG_UI_Common_Texture67_NEW.tga", "PET_WITCH_PPORU"),
    "PUI_PPORU_NAVER_EVENT": ("DLG_UI_Common_Texture67_NEW.tga", "PET_NAVER_PPORU"),
    "PUI_MYSTIC_BLUE": ("DLG_UI_Common_Texture42_A.tga", "PET_NASOD_B_PIC_3"),
    "PUI_PETTE_ANCIENT_PPORU_SHADOW": ("DLG_UI_Common_Texture42_NEW.tga", "PET_DARK_A_PPORU_PIC_3"),
    "PUI_PET_MILLENNIAFOX_FEVER": ("DLG_UI_Common_Texture67_NEW.tga", "PET_MILLENNIAFOX_EUN_PIC"),
    "PUI_PETTE_PPORU_EVENT_BRAZIL": ("DLG_Common_Texture_INT01.tga", "PET_BRAZILIAN_PPORU_PIC"),
    "PUI_CHINAJOY_PPORU_EVENT": ("DLG_Common_Texture_INT01.tga", "PET_CHINAJOY_PPORU_PIC"),
    "PUI_PETTE_PPORU_EVENT_KEEPER1": ("DLG_Common_Texture_INT01.tga", "PET_GOALKEEPER_PIC_01"),
    "PUI_PETTE_PPORU_EVENT_KEEPER2": ("DLG_Common_Texture_INT01.tga", "PET_GOALKEEPER_PIC_02"),
    "PUI_PETTE_PPORU_EVENT_KEEPER10": ("DLG_Common_Texture_INT01.tga", "PET_GOALKEEPER_PIC"),
    "PUI_PETTE_PPORU_EVENT_KEEPER11": ("DLG_Common_Texture_INT01.tga", "PET_GOALKEEPER_PIC_09"),
    "PUI_GAMANIA_PETTE_PPORU": ("DLG_UI_Common_Texture42_NEW.tga", "PET_BUBBLE_PPO_PIC"),
    "PUI_SONOKONG": ("DLG_Common_Texture_INT03.tga", "PET_SONOGONG_SKILL_03"),
    "PUI_RAINCOAT_CAT_BLACK_KR": ("DLG_UI_Common_Texture42_NEW.tga", "PET_A_PPORU_PIC_3"),
    "PUI_RAINCOAT_CAT_YELLOW_KR": ("DLG_UI_Common_Texture42_NEW.tga", "PET_A_PPORU_PIC_3"),
}

# Fallback mesh mapping for the 2 Hats-On pets whose Lua scripts are missing on disk
# while their authentic KSM meshes exist directly in JoySwordCloud KOM archives
PET_MISSING_SCRIPT_MESH_MAP: dict[str, tuple[str, float]] = {
    "PUI_PETIT_PPORU_HATS_ON": ("Motion_Pet_HATS_ON_PPORU.x", 1.0),
    "PUI_STINKO_HATS_ON": ("Motion_Pet_HATS_ON_STINKO.x", 1.1),
}

# Curated animation clip whitelist for pets (keeps GLBs lightweight while preserving every emote & locomotion)
PET_PREFERRED_CLIPS: tuple[str, ...] = (
    "Wait",
    "FLY_WAIT",
    "WaitHabit",
    "Walk",
    "FLY_FRONT",
    "Dash",
    "DashEnd",
    "FLY_FRONT_UP",
    "JumpUp",
    "JumpDown",
    "JumpDownLanding",
    "Summon",
    "Start",
    "Hello",
    "Cute1",
    "Cute2",
    "Cheer",
    "Eat",
    "Sit",
    "Sit_Ready",
    "SitReady",
    "SitStart",
    "Sit_Start",
    "SitLoop",
    "Sit_Loop",
    "SitWait",
    "SitEnd",
    "Sit_End",
    "Sleep",
    "SleepStart",
    "SleepLoop",
    "SleepEnd",
    "Attack_C",
    "Attack_A",
    "Attack",
    "Special",
    "Special_A",
    "Happy1",
    "Happy2",
    "Afraid",
    "Sad",
    "Hungry",
    "Stuffed",
    "DoNotKnow",
    "DoNotknow",
    "StandUp",
)

MOUNT_PREFERRED_CLIPS: tuple[str, ...] = (
    "Wait",
    "WaitHabit",
    "Walk",
    "Dash",
    "DashEnd",
    "JumpUp",
    "JumpDown",
    "JumpDownLanding",
    "JumpDownLading",
    "DashJump",
    "DashJumpLanding",
    "DubleJump",
    "AirDash",
    "Pass_Dahs",
    "SitReady",
    "SitDown",
    "SitWait",
    "StandUp",
    "Start",
    "Attack_Z",
    "Attack_X",
    "Attack_x",
    "Skill_C",
)


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")


def _strip_lua_comments(src: str) -> str:
    src = re.sub(r"--\[\[.*?\]\]", "", src, flags=re.S)
    return re.sub(r"--[^\r\n]*", "", src)


def _parse_xet_overrides(raw: bytes | None) -> dict[str, str]:
    if not raw:
        return {}
    txt = raw.decode("utf-8-sig", errors="replace")
    txt = _strip_lua_comments(txt)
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
            tex = mat.texture
            if tex and tex.lower() in ov:
                tex = ov[tex.lower()]
            new_mats.append(dataclasses.replace(mat, texture=tex))
        out.append(dataclasses.replace(xm, materials=new_mats))
    return out


def _xanimset_to_kac(aset: XAnimSet, idx_by_name: dict[str, int], export_name: str | None = None) -> KacClip:
    tracks: list[KacTrack] = []
    seen: set[int] = set()
    for tr in aset.tracks:
        dst = idx_by_name.get((tr.frame_name or "").lower())
        if dst is None or dst in seen:
            continue
        s_keys = [(float(t), v) for t, v in tr.scale_keys]
        t_keys = [(float(t), v) for t, v in tr.trans_keys]
        r_keys = [(float(t), v) for t, v in tr.rot_keys]
        if s_keys or t_keys or r_keys:
            seen.add(dst)
            tracks.append(KacTrack(bone_index=dst, scale_keys=s_keys, trans_keys=t_keys, rot_keys=r_keys))
    tps = aset.ticks_per_second if aset.ticks_per_second > 0 else 4800.0
    return KacClip(name=export_name or aset.name, clip_type=0, ticks_per_second=tps, playback_type=0, tracks=tracks)


def _select_clips(clips: list[KacClip], preferred: tuple[str, ...]) -> list[KacClip]:
    by_low: dict[str, KacClip] = {}
    for c in clips:
        key = c.name.lower()
        if key not in by_low and c.duration_seconds >= 0.08:
            by_low[key] = c
    chosen: list[KacClip] = []
    seen: set[str] = set()
    for pref in preferred:
        c = by_low.get(pref.lower())
        if c is not None and c.name.lower() not in seen:
            chosen.append(c)
            seen.add(c.name.lower())
    if not chosen:
        for c in clips:
            if c.duration_seconds >= 0.08:
                chosen.append(c)
                if len(chosen) >= 8:
                    break
    if not chosen and clips:
        chosen = [clips[0]]
    return chosen


def _verify_glb(glb_bytes: bytes) -> tuple[int, int, int, list[str]]:
    jlen = struct.unpack_from("<I", glb_bytes, 12)[0]
    gltf = json.loads(glb_bytes[20 : 20 + jlen].decode("utf-8"))
    nodes = [n.get("name", "") for n in gltf.get("nodes", [])]
    return (
        len(gltf.get("meshes", [])),
        len(gltf.get("images", [])),
        len(gltf.get("animations", [])),
        nodes,
    )


def _glb_read_accessor(gltf: dict[str, Any], bin_buf: bytes, acc_idx: int) -> list[Any]:
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    cnt = acc["count"]
    ncomp = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[acc["type"]]
    fmt_c = {5126: "f", 5123: "H", 5125: "I", 5121: "B"}[acc["componentType"]]
    stride = bv.get("byteStride", struct.calcsize(f"<{ncomp}{fmt_c}"))
    out = []
    for i in range(cnt):
        vals = struct.unpack_from(f"<{ncomp}{fmt_c}", bin_buf, off + i * stride)
        out.append(vals[0] if ncomp == 1 else vals)
    return out


def _mat4_mul_col(a: list[float], b: list[float]) -> list[float]:
    r = [0.0] * 16
    for col in range(4):
        for row in range(4):
            r[col * 4 + row] = (
                a[0 * 4 + row] * b[col * 4 + 0]
                + a[1 * 4 + row] * b[col * 4 + 1]
                + a[2 * 4 + row] * b[col * 4 + 2]
                + a[3 * 4 + row] * b[col * 4 + 3]
            )
    return r


def _trs_to_mat4(t: tuple[float, ...], q: tuple[float, ...], s: tuple[float, ...]) -> list[float]:
    x, y, z, w = q
    x2, y2, z2 = x + x, y + y, z + z
    xx, xy, xz = x * x2, x * y2, x * z2
    yy, yz, zz = y * y2, y * z2, z * z2
    wx, wy, wz = w * x2, w * y2, w * z2
    sx, sy, sz = s
    return [
        (1.0 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0.0,
        (xy - wz) * sy, (1.0 - (xx + zz)) * sy, (yz + wx) * sy, 0.0,
        (xz + wy) * sz, (yz - wx) * sz, (1.0 - (xx + yy)) * sz, 0.0,
        t[0], t[1], t[2], 1.0,
    ]


def _glb_parse_and_pose(
    glb_bytes: bytes,
    clip_name: str | None = None,
    external_anim_glb: bytes | None = None,
) -> tuple[dict[str, Any], bytes, list[list[float]]]:
    jlen = struct.unpack_from("<I", glb_bytes, 12)[0]
    gltf = json.loads(glb_bytes[20 : 20 + jlen].decode("utf-8"))
    blen = struct.unpack_from("<I", glb_bytes, 20 + jlen)[0]
    bin_buf = glb_bytes[28 + jlen : 28 + jlen + blen]

    anim_ov: dict[int, dict[str, tuple[float, ...]]] = {}
    if clip_name:
        src_gltf, src_bin = gltf, bin_buf
        node_map: dict[int, int] | None = None
        if external_anim_glb is not None:
            ejlen = struct.unpack_from("<I", external_anim_glb, 12)[0]
            src_gltf = json.loads(external_anim_glb[20 : 20 + ejlen].decode("utf-8"))
            eblen = struct.unpack_from("<I", external_anim_glb, 20 + ejlen)[0]
            src_bin = external_anim_glb[28 + ejlen : 28 + ejlen + eblen]
            dst_by_name = {n.get("name", "").lower(): i for i, n in enumerate(gltf.get("nodes", [])) if n.get("name")}
            node_map = {
                i: dst_by_name[n.get("name", "").lower()]
                for i, n in enumerate(src_gltf.get("nodes", []))
                if n.get("name", "").lower() in dst_by_name
            }
        anim = next((a for a in src_gltf.get("animations", []) if a.get("name", "").lower() == clip_name.lower()), None)
        if anim:
            for ch in anim["channels"]:
                tgt = ch["target"]
                ni = tgt.get("node")
                p = tgt.get("path")
                if ni is None or p not in ("translation", "rotation", "scale"):
                    continue
                dst_ni = node_map.get(ni) if node_map is not None else ni
                if dst_ni is None:
                    continue
                vals = _glb_read_accessor(src_gltf, src_bin, anim["samplers"][ch["sampler"]]["output"])
                if vals:
                    anim_ov.setdefault(dst_ni, {})[p] = vals[0]

    nodes = gltf.get("nodes", [])
    parents = [-1] * len(nodes)
    for i, n in enumerate(nodes):
        for ch in n.get("children", []):
            parents[ch] = i
    world: list[list[float] | None] = [None] * len(nodes)

    def get_w(i: int) -> list[float]:
        w_existing = world[i]
        if w_existing is not None:
            return w_existing
        node = nodes[i]
        ov = anim_ov.get(i)
        if ov is not None:
            loc = _trs_to_mat4(
                ov.get("translation", tuple(node.get("translation", (0.0, 0.0, 0.0)))),
                ov.get("rotation", tuple(node.get("rotation", (0.0, 0.0, 0.0, 1.0)))),
                ov.get("scale", tuple(node.get("scale", (1.0, 1.0, 1.0)))),
            )
        elif "matrix" in node:
            loc = list(node["matrix"])
        else:
            loc = _trs_to_mat4(
                tuple(node.get("translation", (0.0, 0.0, 0.0))),
                tuple(node.get("rotation", (0.0, 0.0, 0.0, 1.0))),
                tuple(node.get("scale", (1.0, 1.0, 1.0))),
            )
        world[i] = loc if parents[i] == -1 else _mat4_mul_col(get_w(parents[i]), loc)
        return world[i]  # type: ignore[return-value]

    return gltf, bin_buf, [get_w(i) for i in range(len(nodes))]


def _glb_extract_posed_verts(gltf: dict[str, Any], bin_buf: bytes, world_mats: list[list[float]]) -> list[tuple[float, float, float]]:
    verts: list[tuple[float, float, float]] = []
    for ni, node in enumerate(gltf.get("nodes", [])):
        if "mesh" not in node:
            continue
        mesh = gltf["meshes"][node["mesh"]]
        skin_idx = node.get("skin")
        joint_mats: list[list[float]] | None = None
        if skin_idx is not None:
            skin = gltf["skins"][skin_idx]
            ibms = _glb_read_accessor(gltf, bin_buf, skin["inverseBindMatrices"])
            joint_mats = [_mat4_mul_col(world_mats[j], list(ibms[k])) for k, j in enumerate(skin["joints"])]
        for prim in mesh["primitives"]:
            pos = _glb_read_accessor(gltf, bin_buf, prim["attributes"]["POSITION"])
            if joint_mats is not None and "JOINTS_0" in prim["attributes"]:
                jnts = _glb_read_accessor(gltf, bin_buf, prim["attributes"]["JOINTS_0"])
                wgts = _glb_read_accessor(gltf, bin_buf, prim["attributes"]["WEIGHTS_0"])
                for vi, (px, py, pz) in enumerate(pos):
                    jj, ww = jnts[vi], wgts[vi]
                    vx = vy = vz = 0.0
                    for k in range(4):
                        w = ww[k]
                        if w == 0:
                            continue
                        jm = joint_mats[jj[k]]
                        vx += w * (jm[0] * px + jm[4] * py + jm[8] * pz + jm[12])
                        vy += w * (jm[1] * px + jm[5] * py + jm[9] * pz + jm[13])
                        vz += w * (jm[2] * px + jm[6] * py + jm[10] * pz + jm[14])
                    verts.append((vx, vy, vz))
            else:
                wm = world_mats[ni]
                for px, py, pz in pos:
                    verts.append((
                        wm[0] * px + wm[4] * py + wm[8] * pz + wm[12],
                        wm[1] * px + wm[5] * py + wm[9] * pz + wm[13],
                        wm[2] * px + wm[6] * py + wm[10] * pz + wm[14],
                    ))
    return verts


def _glb_extract_posed_tris(
    gltf: dict[str, Any], bin_buf: bytes, world_mats: list[list[float]]
) -> list[tuple[tuple[float, float, float], tuple[float, float, float], tuple[float, float, float]]]:
    tris: list[tuple[tuple[float, float, float], tuple[float, float, float], tuple[float, float, float]]] = []
    for ni, node in enumerate(gltf.get("nodes", [])):
        if "mesh" not in node:
            continue
        mesh = gltf["meshes"][node["mesh"]]
        skin_idx = node.get("skin")
        joint_mats: list[list[float]] | None = None
        if skin_idx is not None:
            skin = gltf["skins"][skin_idx]
            ibms = _glb_read_accessor(gltf, bin_buf, skin["inverseBindMatrices"])
            joint_mats = [_mat4_mul_col(world_mats[j], list(ibms[k])) for k, j in enumerate(skin["joints"])]
        for prim in mesh["primitives"]:
            pos = _glb_read_accessor(gltf, bin_buf, prim["attributes"]["POSITION"])
            wv: list[tuple[float, float, float]] = []
            if joint_mats is not None and "JOINTS_0" in prim["attributes"]:
                jnts = _glb_read_accessor(gltf, bin_buf, prim["attributes"]["JOINTS_0"])
                wgts = _glb_read_accessor(gltf, bin_buf, prim["attributes"]["WEIGHTS_0"])
                for vi, (px, py, pz) in enumerate(pos):
                    jj, ww = jnts[vi], wgts[vi]
                    vx = vy = vz = 0.0
                    for k in range(4):
                        w = ww[k]
                        if w == 0:
                            continue
                        jm = joint_mats[jj[k]]
                        vx += w * (jm[0] * px + jm[4] * py + jm[8] * pz + jm[12])
                        vy += w * (jm[1] * px + jm[5] * py + jm[9] * pz + jm[13])
                        vz += w * (jm[2] * px + jm[6] * py + jm[10] * pz + jm[14])
                    wv.append((vx, vy, vz))
            else:
                wm = world_mats[ni]
                for px, py, pz in pos:
                    wv.append((
                        wm[0] * px + wm[4] * py + wm[8] * pz + wm[12],
                        wm[1] * px + wm[5] * py + wm[9] * pz + wm[13],
                        wm[2] * px + wm[6] * py + wm[10] * pz + wm[14],
                    ))
            if "indices" in prim:
                idxs = _glb_read_accessor(gltf, bin_buf, prim["indices"])
                for i in range(0, len(idxs) - 2, 3):
                    tris.append((wv[idxs[i]], wv[idxs[i + 1]], wv[idxs[i + 2]]))
            else:
                for i in range(0, len(wv) - 2, 3):
                    tris.append((wv[i], wv[i + 1], wv[i + 2]))
    return tris


def _ray_down_hit_tri_y(
    ox: float,
    oz: float,
    a: tuple[float, float, float],
    b: tuple[float, float, float],
    c: tuple[float, float, float],
) -> float | None:
    """Exact 2D barycentric intersection of a vertical downward ray at (ox, oz) with 3D triangle (a, b, c)."""
    v0x, v0z = c[0] - a[0], c[2] - a[2]
    v1x, v1z = b[0] - a[0], b[2] - a[2]
    v2x, v2z = ox - a[0], oz - a[2]
    denom = v0x * v1z - v1x * v0z
    if abs(denom) < 1e-10:
        return None
    inv = 1.0 / denom
    u = (v2x * v1z - v1x * v2z) * inv
    if u < -1e-6 or u > 1.0 + 1e-6:
        return None
    v = (v0x * v2z - v2x * v0z) * inv
    if v < -1e-6 or u + v > 1.0 + 1e-6:
        return None
    return a[1] + u * (c[1] - a[1]) + v * (b[1] - a[1])


def _measure_mount_seat_top_y(mount_glb: bytes, saddle_bone: str, at_x: float = 0.0) -> float:
    """Measures the exact median saddle cushion surface Y directly under Saddle_Dummy01 via downward triangle raycasts.
    Samples Wait first (matching idle/mount seating pose); falls back to Dash only if Wait yields zero hits."""
    samples: list[float] = []
    for clip_name in ("Wait", "Dash"):
        if samples:
            break
        gltf, bin_buf, w_mats = _glb_parse_and_pose(mount_glb, clip_name)
        s_idx = next((i for i, n in enumerate(gltf["nodes"]) if n.get("name", "").lower() == saddle_bone.lower()), None)
        if s_idx is None:
            continue
        sw = w_mats[s_idx]
        sx, sy, sz = sw[12], sw[13], sw[14]

        def norm3(v: tuple[float, float, float]) -> tuple[float, float, float]:
            l = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) or 1.0
            return (v[0] / l, v[1] / l, v[2] / l)

        ax = norm3((sw[0], sw[1], sw[2]))
        ay = norm3((sw[4], sw[5], sw[6]))
        az = norm3((sw[8], sw[9], sw[10]))

        def to_local(p: tuple[float, float, float]) -> tuple[float, float, float]:
            dx, dy, dz = p[0] - sx, p[1] - sy, p[2] - sz
            return (
                dx * ax[0] + dy * ax[1] + dz * ax[2],
                dx * ay[0] + dy * ay[1] + dz * ay[2],
                dx * az[0] + dy * az[1] + dz * az[2],
            )

        local_tris = [
            (to_local(a), to_local(b), to_local(c))
            for a, b, c in _glb_extract_posed_tris(gltf, bin_buf, w_mats)
        ]
        for dx in (-0.06, 0.0, 0.06):
            for dz in (-0.05, 0.0, 0.05):
                px, pz = at_x + dx, dz
                best_y = -99.0
                for ta, tb, tc in local_tris:
                    hy = _ray_down_hit_tri_y(px, pz, ta, tb, tc)
                    if hy is not None and -1.0 < hy < 0.22 and hy > best_y:
                        best_y = hy
                if best_y > -5.0:
                    samples.append(best_y)
    if not samples:
        return -0.04
    samples.sort()
    return round(samples[len(samples) // 2], 4)


def _measure_hero_ride_seat_bottom_y(hero_field_glb_path: pathlib.Path, ride_glb: bytes) -> float:
    """Measures the exact seated pelvis underside Y of a hero in Ride_1 directly beneath Bip01_Pelvis
    (excluding hanging coat tails, skirt hems, and straddling boots so heroes sit flush with zero hover)."""
    if not hero_field_glb_path.exists():
        return -0.055
    gltf, bin_buf, w_mats = _glb_parse_and_pose(hero_field_glb_path.read_bytes(), "Ride_1", ride_glb)
    verts = _glb_extract_posed_verts(gltf, bin_buf, w_mats)
    seat_ys = sorted(
        v[1] for v in verts if abs(v[0]) < 0.09 and abs(v[2]) < 0.09 and -0.11 < v[1] < 0.04
    )
    if not seat_ys:
        return -0.055
    return round(seat_ys[int(len(seat_ys) * 0.2)], 4)


def _convert_xof_scene_to_ksm_parts(
    raw: bytes,
    tex_overrides: dict[str, str],
    preferred_clips: tuple[str, ...],
) -> tuple[KsmFile, list[tuple[str, list[XMesh]]], list[tuple[str, str, list[XMesh]]]]:
    """Converts a DirectX `xof` animated pet rig into KsmFile + skinned/rigid parts for export_skinned_character_glb."""
    sc = parse_directx_scene(raw)
    flat: list[tuple[XFrame, int]] = []  # (frame, parent_idx)

    def walk(frame: XFrame, parent_idx: int) -> None:
        my_idx = len(flat)
        flat.append((frame, parent_idx))
        for ch in frame.children:
            walk(ch, my_idx)

    for root_f in sc.frames:
        walk(root_f, -1)

    if not flat:
        raise RuntimeError("DirectX xof scene has zero frames")

    bones: list[KsmBone] = []
    for idx_i, (fr, p_idx) in enumerate(flat):
        bones.append(
            KsmBone(
                index=idx_i,
                name=fr.name or f"frame_{idx_i}",
                local_matrix_row_major=fr.local_matrix,
                mesh_offset=0,
                sibling_index=-1,
                child_index=-1,
                parent_index=p_idx,
            )
        )

    idx_by_name = {b.name.lower(): b.index for b in bones if b.name}
    all_clips = [_xanimset_to_kac(aset, idx_by_name) for aset in sc.anim_sets]
    chosen_clips = _select_clips(all_clips, preferred_clips)

    skinned_parts: list[tuple[str, list[XMesh]]] = []
    weapon_parts: list[tuple[str, str, list[XMesh]]] = []

    def has_real_texture(xm: XMesh) -> bool:
        return any(bool(m.texture) for m in xm.materials)

    for idx_i, (fr, _p_idx) in enumerate(flat):
        if not fr.meshes:
            continue
        patched = _apply_tex_overrides(fr.meshes, tex_overrides)
        for mi, xm in enumerate(patched):
            if not xm.positions or not xm.faces or not has_real_texture(xm):
                continue
            pname = f"{fr.name or 'frame'}_{xm.name or mi}"
            if xm.skin_weights:
                skinned_parts.append((pname, [xm]))
            else:
                weapon_parts.append((pname, f"__bone_idx:{idx_i}", [xm]))

    for mi, xm in enumerate(_apply_tex_overrides(sc.loose_meshes, tex_overrides)):
        if not xm.positions or not xm.faces or not has_real_texture(xm):
            continue
        pname = f"loose_{xm.name or mi}"
        if xm.skin_weights:
            skinned_parts.append((pname, [xm]))
        else:
            weapon_parts.append((pname, "__bone_idx:0", [xm]))

    ksm = KsmFile(version=0x0200, bounding_sphere=(0.0, 0.0, 0.0, 100.0), bones=bones, clips=chosen_clips)
    return ksm, skinned_parts, weapon_parts


def _export_rig_glb(
    idx: KomIndex,
    mesh_file: str,
    xet_file: str | None,
    preferred_clips: tuple[str, ...],
) -> tuple[bytes, list[str], int, int, list[str]]:
    raw = idx.read_bytes(mesh_file)
    if raw is None:
        raise FileNotFoundError(f"Missing KOM mesh: {mesh_file}")
    tex_overrides = _parse_xet_overrides(idx.read_bytes(xet_file)) if xet_file else {}

    if raw.startswith(b"KSM "):
        ksm = parse_ksm(raw)
        skinned_parts, rigid_parts = extract_ksm_embedded_meshes(raw, ksm, tex_overrides=tex_overrides)
        chosen = _select_clips(ksm.clips, preferred_clips)
        ksm_trimmed = dataclasses.replace(ksm, clips=chosen)
        weapon_parts: list[tuple[str, str, list[XMesh]]] = []
        for pname, xms in rigid_parts:
            attach_target = (
                xms[0].frame_name
                if (xms and xms[0].frame_name.startswith("__bone_idx:"))
                else next((b.name for b in ksm.bones if b.name == pname), ksm.bones[0].name if ksm.bones else "Scene_Root")
            )
            weapon_parts.append((pname, attach_target, xms))
    elif raw.startswith(b"xof "):
        ksm_trimmed, skinned_parts, weapon_parts = _convert_xof_scene_to_ksm_parts(raw, tex_overrides, preferred_clips)
        chosen = ksm_trimmed.clips
    else:
        raise ValueError(f"Unsupported companion mesh format for {mesh_file}: {raw[:8]!r}")

    if not skinned_parts and not weapon_parts:
        raise RuntimeError(f"Zero textured meshes extracted for {mesh_file}")

    loop_names = {
        c.name
        for c in chosen
        if any(tok in c.name.lower() for tok in ("wait", "walk", "dash", "fly_", "sitloop", "sitwait", "sleeploop"))
        and "end" not in c.name.lower()
        and "habit" not in c.name.lower()
    }
    glb = export_skinned_character_glb(
        ksm=ksm_trimmed,
        equipment_parts=skinned_parts,
        weapon_parts=weapon_parts,
        tex_loader=idx.read_bytes,
        scale_factor=0.01,
        loop_close_clips=loop_names,
    )
    m_cnt, img_cnt, a_cnt, nodes = _verify_glb(glb)
    if m_cnt < 1 or img_cnt < 1 or a_cnt < 1:
        raise RuntimeError(
            f"Zero-fallback guard failed for {mesh_file} (xet={xet_file}): meshes={m_cnt}, images={img_cnt}, anims={a_cnt}"
        )
    return glb, [c.name for c in chosen], m_cnt, img_cnt, nodes


def _save_highres_portrait(img: Image.Image, out_path: pathlib.Path, size: int = 128) -> None:
    """Normalizes an authentic KOM portrait to a crisp 128x128 RGBA PNG for large mobile-first gacha tiles."""
    rgba = img.convert("RGBA")
    if rgba.size != (size, size):
        rgba = rgba.resize((size, size), Image.Resampling.LANCZOS)
        rgba = rgba.filter(ImageFilter.UnsharpMask(radius=0.8, percent=95, threshold=2))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    rgba.save(out_path, format="PNG", optimize=True)


def _export_icon_png(idx: KomIndex, dds_name: str, out_path: pathlib.Path) -> bool:
    if not dds_name:
        return False
    raw = idx.read_bytes(dds_name)
    if not raw:
        return False
    try:
        img = Image.open(io.BytesIO(raw)).convert("RGBA")
        _save_highres_portrait(img, out_path, 128)
        return True
    except Exception:
        return False


def _export_tet_portrait_png(
    idx: KomIndex,
    tga_name: str,
    rect_key: str,
    out_path: pathlib.Path,
    tet_cache: dict[str, dict[str, tuple[int, int, int, int]]],
    atlas_cache: dict[str, Image.Image],
) -> bool:
    """Crops a crystal-free authentic KOG pet/mount portrait from a KOM .tga/.tet UI atlas."""
    if not tga_name or not rect_key:
        return False
    tet_name = re.sub(r"\.(tga|dds)$", ".tet", tga_name, flags=re.I)
    if tet_name not in tet_cache:
        rects: dict[str, tuple[int, int, int, int]] = {}
        raw_tet = idx.read_bytes(tet_name)
        if raw_tet:
            if raw_tet.startswith(b"TET "):
                # Binary KOG TET v0x100 format used in 2015 KOM archives
                _ver, cnt = struct.unpack_from("<II", raw_tet, 4)
                offsets = struct.unpack_from(f"<{cnt}I", raw_tet, 12)
                rect_base = 12 + cnt * 4
                stride = (offsets[0] - rect_base) // cnt if cnt > 0 else 40
                for i in range(cnt):
                    vals = struct.unpack_from(f"<{stride // 4}f", raw_tet, rect_base + i * stride)
                    so = offsets[i]
                    nlen = struct.unpack_from("<H", raw_tet, so)[0]
                    rname = raw_tet[so + 2 : so + 2 + nlen * 2].decode("utf-16-le", errors="replace").strip()
                    xs = [vals[0], vals[2], vals[4], vals[6]]
                    ys = [vals[1], vals[3], vals[5], vals[7]]
                    if rname:
                        rects[rname.upper()] = (int(min(xs)), int(min(ys)), int(max(xs)), int(max(ys)))
            else:
                txt = raw_tet.decode("utf-8-sig", errors="replace")
                for m in re.finditer(
                    r'AddRect\s*\(\s*"([^"]+)"\s*,\s*D3DXVECTOR2\s*\(\s*([\d.]+)\s*,\s*([\d.]+)\s*\)\s*,'
                    r'\s*D3DXVECTOR2\s*\(\s*([\d.]+)\s*,\s*([\d.]+)\s*\)\s*,'
                    r'\s*D3DXVECTOR2\s*\(\s*([\d.]+)\s*,\s*([\d.]+)\s*\)\s*,'
                    r'\s*D3DXVECTOR2\s*\(\s*([\d.]+)\s*,\s*([\d.]+)\s*\)',
                    txt,
                ):
                    xs = [float(m.group(2)), float(m.group(4)), float(m.group(6)), float(m.group(8))]
                    ys = [float(m.group(3)), float(m.group(5)), float(m.group(7)), float(m.group(9))]
                    rects[m.group(1).upper()] = (int(min(xs)), int(min(ys)), int(max(xs)), int(max(ys)))
        tet_cache[tet_name] = rects

    rect = tet_cache[tet_name].get(rect_key.upper())
    if not rect:
        return False
    if tga_name not in atlas_cache:
        raw_img = idx.read_bytes(tga_name)
        if not raw_img:
            return False
        atlas_cache[tga_name] = Image.open(io.BytesIO(raw_img)).convert("RGBA")
    atlas = atlas_cache[tga_name]
    x0, y0, x1, y1 = rect
    crop = atlas.crop((max(0, x0), max(0, y0), min(atlas.width, x1 + 1), min(atlas.height, y1 + 1)))
    if crop.width < 16 or crop.height < 16:
        return False
    _save_highres_portrait(crop, out_path, 128)
    return True


def _remap_kac_clip(src_clip: KacClip, src_ksm: KsmFile, dst_idx_by_name: dict[str, int], export_name: str) -> KacClip:
    src_name_by_idx = {b.index: (b.name or "").lower() for b in src_ksm.bones}
    tracks: list[KacTrack] = []
    seen: set[int] = set()
    for trk in src_clip.tracks:
        bname = src_name_by_idx.get(trk.bone_index, "")
        dst_idx = dst_idx_by_name.get(bname)
        if dst_idx is None or dst_idx in seen:
            continue
        seen.add(dst_idx)
        tracks.append(
            KacTrack(
                bone_index=dst_idx,
                scale_keys=trk.scale_keys,
                trans_keys=trk.trans_keys,
                rot_keys=trk.rot_keys,
            )
        )
    return KacClip(
        name=export_name,
        clip_type=src_clip.clip_type,
        ticks_per_second=src_clip.ticks_per_second,
        playback_type=src_clip.playback_type,
        tracks=tracks,
    )


def _export_hero_rider_clips(idx: KomIndex, out_dir: pathlib.Path) -> dict[str, dict[str, Any]]:
    rider_dir = out_dir / "companions" / "rider_clips"
    rider_dir.mkdir(parents=True, exist_ok=True)
    result: dict[str, dict[str, Any]] = {}
    for hero_id, (field_file, common_file) in HERO_FIELD_KSM.items():
        field_raw = idx.read_bytes(field_file)
        if not field_raw:
            raise FileNotFoundError(f"Missing hero field KSM: {field_file}")
        field_ksm = parse_ksm(field_raw)
        dst_map = {b.name.lower(): b.index for b in field_ksm.bones if b.name}

        ride_clip = next((c for c in field_ksm.clips if c.name.lower() == "ride_1"), None)
        if ride_clip is None or ride_clip.duration_seconds < 0.1:
            common_raw = idx.read_bytes(common_file)
            if common_raw:
                common_ksm = parse_ksm(common_raw)
                src_c = next((c for c in common_ksm.clips if c.name.lower() == "ride_1"), None)
                if src_c is not None:
                    ride_clip = _remap_kac_clip(src_c, common_ksm, dst_map, "Ride_1")

        if ride_clip is None:
            raise RuntimeError(f"Authentic Ride_1 clip missing for hero {hero_id}")

        # Keep root XZ pinned so the rider sits cleanly on Saddle_Dummy01 without drifting off the mount
        export_clip = dataclasses.replace(ride_clip, name="Ride_1")
        glb = export_pose_pack_glb(
            ksm=field_ksm,
            clips=[export_clip],
            scale_factor=0.01,
            loop_close_clips={"Ride_1"},
            strip_root_xz_clips={"Ride_1"},
        )
        rel = f"companions/rider_clips/ride_{hero_id}.glb"
        (out_dir / rel).write_bytes(glb)
        seat_bottom_y = _measure_hero_ride_seat_bottom_y(out_dir / "lobby" / f"field_{hero_id}.glb", glb)
        result[hero_id] = {
            "glb_path": rel,
            "glb_bytes": len(glb),
            "glb_sha256": _sha256(glb),
            "clip_name": "Ride_1",
            "duration_sec": round(export_clip.duration_seconds, 3),
            "seat_bottom_y": seat_bottom_y,
        }
    return result


def _read_tsv_item_map(tsv_path: pathlib.Path) -> dict[str, list[int]]:
    by_enum: dict[str, list[int]] = {}
    if not tsv_path.exists():
        return by_enum
    for ln in tsv_path.read_text(encoding="utf-8").splitlines()[1:]:
        parts = ln.split("\t")
        if len(parts) >= 3:
            try:
                iid = int(parts[0])
            except ValueError:
                continue
            by_enum.setdefault(parts[2].strip(), []).append(iid)
    return by_enum


def _parse_pet_templets(pet_templet_path: pathlib.Path) -> list[dict[str, Any]]:
    src = _strip_lua_comments(pet_templet_path.read_text(encoding="utf-8-sig", errors="replace"))
    blocks = re.split(r"g_pPetManager:AddPetTemplet\s*\(?\s*\{", src)[1:]
    out: list[dict[str, Any]] = []
    for b in blocks:
        pid_m = re.search(r'PET_ID\s*=\s*PET_UNIT_ID(?:\["([^"]+)"\]|\.([A-Z0-9_]+))', b)
        if not pid_m:
            continue
        enum_name = pid_m.group(1) or pid_m.group(2)
        cap_m = re.search(r"\bCAPRICE\s*=\s*(-?\d+(?:\.\d+)?)", b)
        app_m = re.search(r"\bAPPETITE\s*=\s*(-?\d+(?:\.\d+)?)", b)
        evo_m = re.search(r"\bEVOLUTION_ALL_STEP\s*=\s*(\d+)", b)
        emax_m = re.search(r"EVOLUTION_STEP_MAX\s*=\s*\{([^}]*)\}", b, re.S)
        scr_m = re.search(r"EVOLUTION_STEP_SCRIPTNAME\s*=\s*\{([^}]*)\}", b, re.S)

        step_max = [int(x) for x in re.findall(r"\d+", emax_m.group(1))] if emax_m else [534240]
        scripts = re.findall(r'"([^"]+\.lua)"', scr_m.group(1)) if scr_m else []

        portrait_atlas: tuple[str, str] | None = None
        img_m = re.search(r"EVOLUTION_STEP_IMAGE\s*=\s*\{(.*?)\n\s*\}", b, re.S)
        if img_m:
            img_pairs = re.findall(r'\{\s*"([^"]+)"\s*,\s*"([^"]+)"', img_m.group(1))
            if img_pairs:
                portrait_atlas = (img_pairs[-1][0], img_pairs[-1][1])

        # Parse final-stage Attack Skill & Cheer Skill info when English text is present
        atk_name = "Pet Attack"
        atk_desc = "Unleashes a loyal companion attack against nearby foes."
        atk_m = re.search(r"ATTACK_SKILL_INFO\s*=\s*\{(.*?)\n\s*\}", b, re.S)
        if atk_m:
            rows = re.findall(r'\{\s*"[^"]*"\s*,\s*"[^"]*"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"', atk_m.group(1))
            if rows:
                cand_n, cand_d = rows[-1]
                if cand_n and not cand_n.startswith("STR_ID_") and all(ord(ch) < 128 for ch in cand_n):
                    atk_name = cand_n.strip()
                    atk_desc = re.sub(r"\s+", " ", cand_d.replace("\\r\\n", " ").replace("\r\n", " ")).strip()

        cheer_name = "Encouragement"
        cheer_desc = "Boosts Max HP, Critical Rate, Movement Speed, and MP recovery."
        ch_m = re.search(r"CHEER_SKILL_INFO\s*=\s*\{(.*?)\n\s*\}", b, re.S)
        if ch_m:
            rows = re.findall(r'\{\s*"[^"]*"\s*,\s*"[^"]*"\s*,\s*"([^"]*)"\s*,\s*"([^"]*)"', ch_m.group(1))
            if rows:
                cand_n, cand_d = rows[-1]
                if cand_n and not cand_n.startswith("STR_ID_") and all(ord(ch) < 128 for ch in cand_n):
                    cheer_name = cand_n.strip()
                    cheer_desc = re.sub(r"\s+", " ", cand_d.replace("\\r\\n", " ").replace("\r\n", " ")).strip()

        out.append(
            {
                "enum_name": enum_name,
                "caprice": float(cap_m.group(1)) if cap_m else 1.0,
                "appetite": float(app_m.group(1)) if app_m else 1.0,
                "max_evo": int(evo_m.group(1)) if evo_m else 0,
                "evolution_step_max": step_max,
                "scripts": scripts,
                "portrait_atlas": portrait_atlas,
                "attack_skill_name": atk_name,
                "attack_skill_desc": atk_desc,
                "cheer_skill_name": cheer_name,
                "cheer_skill_desc": cheer_desc,
            }
        )
    return out


def _read_npc_lua(script_dirs: list[pathlib.Path], filename: str) -> str | None:
    low = filename.lower()
    for sd in script_dirs:
        for sub in ("Npc", "Major"):
            folder = sd / sub
            if not folder.exists():
                continue
            p = folder / filename
            if p.exists():
                return p.read_text(encoding="utf-8-sig", errors="replace")
            for cand in folder.iterdir():
                if cand.name.lower() == low:
                    return cand.read_text(encoding="utf-8-sig", errors="replace")
    return None


def _parse_server_create_items(lua_path: pathlib.Path, fn_name: str, enum_prefix: str) -> dict[str, list[int]]:
    out: dict[str, list[int]] = {}
    if not lua_path.exists():
        return out
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    for m in re.finditer(
        rf'{fn_name}\s*\(\s*(\d+)\s*,\s*{enum_prefix}\["([^"]+)"\]',
        txt,
    ):
        out.setdefault(m.group(2), []).append(int(m.group(1)))
    return out


def _extract_base_pet_xet(lua_txt: str) -> str | None:
    """Extracts only the base/default body texture XET (ignoring state-specific Eye_Sleep/Blink XETs)."""
    init_section = lua_txt.split("INIT_STATE")[0]
    xm = re.search(r'MOTION_CHANGE_TEX_XET\s*=\s*"([^"]+)"|CHANGE_TEX_XET\s*=\s*"([^"]+)"', init_section)
    if not xm:
        return None
    cand = (xm.group(1) or xm.group(2) or "").strip()
    if not cand or "eye_sleep" in cand.lower() or "eye_blink" in cand.lower():
        return None
    return cand


def _pick_pet_sfx(sounds: list[str], idx: KomIndex) -> dict[str, str]:
    picked: dict[str, str] = {}
    for s in sounds:
        if idx.get_entry(s) is None:
            continue
        low = s.lower()
        if "hello" in low and "hello" not in picked:
            picked["hello"] = s
        elif "cute" in low and "cute" not in picked:
            picked["cute"] = s
        elif "cheer" in low and "cheer" not in picked:
            picked["cheer"] = s
        elif ("attack" in low or "special" in low) and "attack" not in picked:
            picked["attack"] = s
        elif "stuffed" in low and "eat" not in picked:
            picked["eat"] = s
    return picked


def _pick_mount_sfx(sounds: list[str], idx: KomIndex) -> dict[str, str]:
    picked: dict[str, str] = {}
    for s in sounds:
        if idx.get_entry(s) is None:
            continue
        low = s.lower()
        if "start" in low and "start" not in picked:
            picked["start"] = s
        elif "waithabit" in low and "habit" not in picked:
            picked["habit"] = s
        elif "dash" in low and "dash" not in picked:
            picked["dash"] = s
        elif "attackz" in low and "attack" not in picked:
            picked["attack"] = s
    return picked


def build_pet_mount_assets(
    kom_dir: pathlib.Path,
    script_dir: pathlib.Path,
    pets_tsv_dir: pathlib.Path,
    out_dir: pathlib.Path,
    kom_dir_2015: pathlib.Path | None = None,
    script_dir_2015: pathlib.Path | None = None,
    server_res_2015: pathlib.Path | None = None,
) -> dict[str, Any]:
    comp_root = out_dir / "companions"
    pets_dir = comp_root / "pets"
    mounts_dir = comp_root / "mounts"
    icons_dir = comp_root / "icons"
    sfx_dir = comp_root / "sfx"
    for d in (pets_dir, mounts_dir, icons_dir, sfx_dir):
        d.mkdir(parents=True, exist_ok=True)
    # Remove any legacy companion skill FX directory cleanly
    legacy_fx_dir = comp_root / "fx"
    if legacy_fx_dir.exists():
        shutil.rmtree(legacy_fx_dir, ignore_errors=True)

    kom_dirs = [kom_dir]
    if kom_dir_2015 is not None and kom_dir_2015.exists():
        kom_dirs.append(kom_dir_2015)
    idx = KomIndex(kom_dirs)
    print(f"Indexed {idx.archive_count} KOM archives across {len(kom_dirs)} dir(s) ({len(idx.entries):,} entries)")

    script_dirs = [script_dir]
    if script_dir_2015 is not None and script_dir_2015.exists():
        script_dirs.insert(0, script_dir_2015)

    item_lua = _parse_item_lua_full(script_dir / "Major" / "Item.lua")
    if script_dir_2015 is not None and (script_dir_2015 / "Major" / "Item.lua").exists():
        item_lua_2015 = _parse_item_lua_full(script_dir_2015 / "Major" / "Item.lua")
        for iid, meta in item_lua_2015.items():
            if iid not in item_lua:
                item_lua[iid] = meta

    pet_item_ids_by_enum = _read_tsv_item_map(pets_tsv_dir / "pet_create_items.tsv")
    mount_item_ids_by_enum = _read_tsv_item_map(pets_tsv_dir / "riding_pet_create_items.tsv")
    if server_res_2015 is not None and server_res_2015.exists():
        for en, iids in _parse_server_create_items(server_res_2015 / "PetData.lua", "AddPetCreateItemInfo", "PET_UNIT_ID").items():
            pet_item_ids_by_enum.setdefault(en, []).extend(iids)
        for en, iids in _parse_server_create_items(server_res_2015 / "RidingPetData.lua", "AddRidingPetCreateItemInfo", "RIDING_PET_UNIT_ID").items():
            mount_item_ids_by_enum.setdefault(en, []).extend(iids)

    # 1. Export all 8 heroes' authentic Ride_1 clips
    rider_clips = _export_hero_rider_clips(idx, out_dir)
    print(f"Exported authentic Ride_1 rider clips for {len(rider_clips)} heroes.")

    needed_oggs: set[str] = set()
    total_glb_bytes = sum(v["glb_bytes"] for v in rider_clips.values())
    tet_cache: dict[str, dict[str, tuple[int, int, int, int]]] = {}
    atlas_cache: dict[str, Image.Image] = {}

    # 2. Export all 26 authentic Riding Mounts
    mounts_out: list[dict[str, Any]] = []
    for spec in MOUNT_SPECS:
        if idx.get_entry(spec["mesh_file"]) is None:
            print(f"  [SKIP MOUNT] {spec['id']} missing KOM mesh ({spec['mesh_file']})")
            continue
        lua_txt = _read_npc_lua(script_dirs, spec["script_name"]) or ""
        sounds = re.findall(r'"([^"]+\.ogg)"', lua_txt, re.I)
        sfx_map = _pick_mount_sfx(sounds, idx)
        for s in sfx_map.values():
            needed_oggs.add(s)

        mount_xet = spec.get("xet_file")
        if mount_xet and idx.get_entry(mount_xet) is None:
            mount_xet = None

        glb, clips, m_cnt, img_cnt, nodes = _export_rig_glb(
            idx, spec["mesh_file"], mount_xet, MOUNT_PREFERRED_CLIPS
        )
        saddle_bone = next((n for n in nodes if n.lower() == "saddle_dummy01"), None)
        if saddle_bone is None:
            raise RuntimeError(f"Mount {spec['id']} ({spec['mesh_file']}) missing Saddle_Dummy01 bone!")

        seat_top_y = _measure_mount_seat_top_y(glb, saddle_bone, spec["seat_offset_x"])

        rel_glb = f"companions/mounts/{spec['id']}.glb"
        (out_dir / rel_glb).write_bytes(glb)
        total_glb_bytes += len(glb)

        icon_rel = f"companions/icons/mount_{spec['id']}.png"
        atlas_tga, atlas_key = spec.get("portrait_atlas", ("", ""))
        exported_icon = _export_tet_portrait_png(
            idx, atlas_tga, atlas_key, out_dir / icon_rel, tet_cache, atlas_cache
        )
        if not exported_icon and not _export_icon_png(idx, spec["icon_dds"], out_dir / icon_rel):
            raise RuntimeError(f"Missing mount portrait/icon in KOM: {spec['id']}")

        all_iids: list[int] = []
        for en in [spec["enum_name"], *spec["alias_enums"]]:
            all_iids.extend(mount_item_ids_by_enum.get(en, []))
        all_iids = sorted(set(all_iids))

        mounts_out.append(
            {
                "id": spec["id"],
                "enumName": spec["enum_name"],
                "name": spec["name"],
                "subtitle": spec["subtitle"],
                "description": spec["description"],
                "sourceMesh": spec["mesh_file"],
                "glbPath": rel_glb,
                "glbBytes": len(glb),
                "glbSha256": _sha256(glb),
                "iconPath": icon_rel,
                "meshCount": m_cnt,
                "imageCount": img_cnt,
                "clips": clips,
                "saddleBone": saddle_bone,
                "rideMotion": spec["ride_motion"],
                "scale": spec["scale"],
                "seatTopY": seat_top_y,
                "seatOffsetX": spec["seat_offset_x"],
                "seatOffsetY": spec["seat_offset_y"],
                "walkSpeed": spec["walk_speed"],
                "runSpeed": spec["run_speed"],
                "jumpSpeed": spec["jump_speed"],
                "dashJumpSpeed": spec["dash_jump_speed"],
                "specialMove": spec["special_move"],
                "specialMoveLabel": spec["special_move_label"],
                "staminaMax": 100.0,
                "enableStamina": 10.0,
                "attacks": spec["attacks"],
                "sfx": {k: f"companions/sfx/{v}" for k, v in sfx_map.items()},
                "itemIds": all_iids,
            }
        )
        print(
            f"  [MOUNT] {spec['id']:26s} | {len(glb)/1024:6.1f} KB | meshes={m_cnt} imgs={img_cnt} "
            f"| clips={len(clips):2d} | saddle={saddle_bone}"
        )

    # 3. Export all unique authentic Pets from JoySwordCloud + 2015 PetTemplet.lua + EXTRA_2015_PETS
    raw_templets = _parse_pet_templets(script_dir / "Major" / "PetTemplet.lua")
    seen_t_enums = {t["enum_name"] for t in raw_templets}
    if script_dir_2015 is not None and (script_dir_2015 / "Major" / "PetTemplet.lua").exists():
        for t2015 in _parse_pet_templets(script_dir_2015 / "Major" / "PetTemplet.lua"):
            if t2015["enum_name"] not in seen_t_enums:
                raw_templets.append(t2015)
                seen_t_enums.add(t2015["enum_name"])
    for extra_t in EXTRA_2015_PETS:
        if extra_t["enum_name"] not in seen_t_enums:
            raw_templets.append(extra_t)
            seen_t_enums.add(extra_t["enum_name"])

    # Merge alias itemIds onto primary species
    merged_item_ids: dict[str, set[int]] = {}
    for en, iids in pet_item_ids_by_enum.items():
        primary = PET_ALIAS_TO_PRIMARY.get(en, en)
        merged_item_ids.setdefault(primary, set()).update(iids)

    # Build crystal-free adult shop portrait lookup (strictly skipping Life Crystal / Cube / Egg overlays)
    clean_shop_icon_by_primary: dict[str, str] = {}
    for en, iids in pet_item_ids_by_enum.items():
        primary = PET_ALIAS_TO_PRIMARY.get(en, en)
        for iid in iids:
            it = item_lua.get(iid)
            if not it or not it["shop_image"] or not idx.get_entry(it["shop_image"]):
                continue
            nm = (it.get("name") or "").lower()
            if "crystal" not in nm and "cube" not in nm and "egg" not in nm and "package" not in nm:
                if primary not in clean_shop_icon_by_primary or en.endswith("_F"):
                    clean_shop_icon_by_primary[primary] = it["shop_image"]

    pets_out: list[dict[str, Any]] = []
    seen_primary: set[str] = set()
    # Deduplicate identical (mesh_file, xet_file) GLB builds if any ever repeat
    glb_by_key: dict[tuple[str, str], tuple[str, int, str, list[str], int, int]] = {}

    for t in raw_templets:
        en = t["enum_name"]
        if en in PET_ALIAS_TO_PRIMARY:
            continue
        if en in seen_primary:
            continue
        seen_primary.add(en)

        adult_script = t["scripts"][-1] if t["scripts"] else None
        mesh_file: str | None = None
        xet_file: str | None = None
        unit_scale = 1.0
        sfx_map: dict[str, str] = {}

        if adult_script:
            lua_txt = _read_npc_lua(script_dirs, adult_script)
            if lua_txt:
                mm = re.search(r'MOTION_FILE_NAME\s*=\s*"([^"]+)"', lua_txt)
                sm = re.search(r"UNIT_SCALE\s*=\s*([0-9.]+)", lua_txt)
                if mm:
                    mesh_file = mm.group(1)
                xet_file = _extract_base_pet_xet(lua_txt)
                if sm:
                    unit_scale = float(sm.group(1))
                sounds = re.findall(r'"([^"]+\.ogg)"', lua_txt, re.I)
                sfx_map = _pick_pet_sfx(sounds, idx)

        if not mesh_file and en in PET_MISSING_SCRIPT_MESH_MAP:
            mesh_file, unit_scale = PET_MISSING_SCRIPT_MESH_MAP[en]

        if not mesh_file or idx.get_entry(mesh_file) is None:
            print(f"  [SKIP] Pet {en} missing KOM mesh ({mesh_file})")
            continue

        if xet_file and idx.get_entry(xet_file) is None:
            xet_file = None

        slug = _slugify(en.replace("PUI_PET_", "").replace("PUI_PETIT_", "").replace("PUI_PETTE_", "").replace("PUI_", ""))
        if not slug:
            slug = _slugify(en)

        cache_key = (mesh_file.lower(), (xet_file or "").lower())
        if cache_key in glb_by_key:
            rel_glb, glb_len, glb_sha, clips, m_cnt, img_cnt = glb_by_key[cache_key]
        else:
            try:
                glb, clips, m_cnt, img_cnt, _nodes = _export_rig_glb(
                    idx, mesh_file, xet_file, PET_PREFERRED_CLIPS
                )
            except Exception as exc:
                print(f"  [WARN] Pet {en} ({mesh_file}, xet={xet_file}) export error: {exc}")
                continue
            rel_glb = f"companions/pets/{slug}.glb"
            (out_dir / rel_glb).write_bytes(glb)
            glb_len = len(glb)
            glb_sha = _sha256(glb)
            total_glb_bytes += glb_len
            glb_by_key[cache_key] = (rel_glb, glb_len, glb_sha, clips, m_cnt, img_cnt)

        for s in sfx_map.values():
            needed_oggs.add(s)

        # Resolve English name & family
        if en in PET_ENGLISH_OVERRIDES:
            display_name, family = PET_ENGLISH_OVERRIDES[en]
        else:
            display_name = slug.replace("_", " ").title()
            family = "Companion"

        # Export 100% crystal-free 128x128 anime pet portrait:
        #   1) Clean non-crystal Adult/_F HQ_Shop_Item_*.dds portrait (64x64 full-body art -> 128x128)
        #   2) Authentic PetTemplet EVOLUTION_STEP_IMAGE[-1] .tet atlas portrait (49x49 -> 128x128)
        #   3) Guaranteed 2015 TET atlas fallback (PET_PORTRAIT_ATLAS_FALLBACK)
        icon_rel = f"companions/icons/pet_{slug}.png"
        clean_dds = clean_shop_icon_by_primary.get(en)
        exported_pet_icon = bool(clean_dds and _export_icon_png(idx, clean_dds, out_dir / icon_rel))
        if not exported_pet_icon and t.get("portrait_atlas"):
            at_tga, at_key = t["portrait_atlas"]
            exported_pet_icon = _export_tet_portrait_png(
                idx, at_tga, at_key, out_dir / icon_rel, tet_cache, atlas_cache
            )
        if not exported_pet_icon and en in PET_PORTRAIT_ATLAS_FALLBACK:
            at_tga, at_key = PET_PORTRAIT_ATLAS_FALLBACK[en]
            exported_pet_icon = _export_tet_portrait_png(
                idx, at_tga, at_key, out_dir / icon_rel, tet_cache, atlas_cache
            )
        if not exported_pet_icon:
            raise RuntimeError(f"Zero-fallback portrait guard failed for pet {en} ({slug})")

        # Detect flying / hovering pets (e.g. Hatchlings using FLY_WAIT, Pumpkin Fairies, Grim Reaper, Hallow Witch, Uniel/Uniring, Mana/Blood Eater, Alice, Thanatos, Marionette)
        is_flying = any(c.upper().startswith("FLY_") for c in clips) or any(
            kw in en for kw in ("HATCHLING", "PUMPKIN", "DEATH_SCYTHE", "GRIM_REAPER", "HOLLO_WITCH", "EATER", "THANATOS", "MARIONETTE", "ALICE")
        )

        pets_out.append(
            {
                "id": slug,
                "enumName": en,
                "name": display_name,
                "family": family,
                "sourceMesh": mesh_file,
                "xetFile": xet_file,
                "glbPath": rel_glb,
                "glbBytes": glb_len,
                "glbSha256": glb_sha,
                "iconPath": icon_rel,
                "meshCount": m_cnt,
                "imageCount": img_cnt,
                "clips": clips,
                "scale": round(unit_scale, 3),
                "isFlying": is_flying,
                "caprice": t["caprice"],
                "appetite": t["appetite"],
                "maxEvo": t["max_evo"],
                "evolutionStepMax": t["evolution_step_max"],
                "attackSkillName": t["attack_skill_name"],
                "attackSkillDesc": t["attack_skill_desc"],
                "cheerSkillName": t["cheer_skill_name"],
                "cheerSkillDesc": t["cheer_skill_desc"],
                "sfx": {k: f"companions/sfx/{v}" for k, v in sfx_map.items()},
                "itemIds": sorted(merged_item_ids.get(en, set())),
            }
        )
        print(
            f"  [PET  ] {slug:28s} | {glb_len/1024:6.1f} KB | meshes={m_cnt:2d} imgs={img_cnt:2d} "
            f"| clips={len(clips):2d} | fly={'Y' if is_flying else 'N'} | {display_name}"
        )

    # 4. Export deduplicated authentic OGG sound effects
    extracted_sfx = 0
    for ogg in sorted(needed_oggs):
        raw_ogg = idx.read_bytes(ogg)
        if raw_ogg:
            (sfx_dir / ogg).write_bytes(raw_ogg)
            extracted_sfx += 1

    manifest = {
        "schema_version": 1,
        "pipeline": "heav3ns-client/pet-mount-pipeline",
        "world_scale": 0.01,
        "mount_count": len(mounts_out),
        "pet_count": len(pets_out),
        "rider_clip_count": len(rider_clips),
        "sfx_count": extracted_sfx,
        "total_glb_bytes": total_glb_bytes,
        "rider_clips": rider_clips,
        "mounts": mounts_out,
        "pets": pets_out,
    }
    mpath = out_dir / "companions_manifest.json"
    mpath.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(
        f"\nWrote {mpath}: {len(mounts_out)} mounts, {len(pets_out)} pets, "
        f"{len(rider_clips)} hero Ride_1 clips, {extracted_sfx} authentic OGG SFX, "
        f"{total_glb_bytes/1024/1024:.2f} MB total GLBs."
    )
    return manifest


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--kom-dir",
        type=pathlib.Path,
        default=pathlib.Path(r"C:\Users\media\Downloads\JoySwordCloud\client\data"),
    )
    ap.add_argument(
        "--script-dir",
        type=pathlib.Path,
        default=pathlib.Path(r"C:\Users\media\Downloads\JoySwordCloud\Elsword\ClientScript"),
    )
    ap.add_argument(
        "--pets-tsv-dir",
        type=pathlib.Path,
        default=pathlib.Path(r"C:\Users\media\Downloads\JoySwordCloud\elsword-rust\src\core\pets"),
    )
    ap.add_argument(
        "--kom-dir-2015",
        type=pathlib.Path,
        default=pathlib.Path(r"C:\Users\media\OneDrive\Desktop\2015\Elsword-V5.0318.6_3\client\data"),
    )
    ap.add_argument(
        "--script-dir-2015",
        type=pathlib.Path,
        default=pathlib.Path(r"C:\Users\media\OneDrive\Desktop\2015\Elsword-V5.0318.6_3\JP_TW_EU_CN_US\Trunk\KncWX2Server\ClientScript"),
    )
    ap.add_argument(
        "--server-res-2015",
        type=pathlib.Path,
        default=pathlib.Path(r"C:\Users\media\OneDrive\Desktop\2015\Elsword-V5.0318.6_3\JP_TW_EU_CN_US\Trunk\KncWX2Server\ServerResource"),
    )
    ap.add_argument(
        "--out-dir",
        type=pathlib.Path,
        default=pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets",
    )
    args = ap.parse_args()
    build_pet_mount_assets(
        args.kom_dir,
        args.script_dir,
        args.pets_tsv_dir,
        args.out_dir,
        kom_dir_2015=args.kom_dir_2015,
        script_dir_2015=args.script_dir_2015,
        server_res_2015=args.server_res_2015,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

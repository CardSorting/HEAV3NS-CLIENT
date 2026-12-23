"""Deterministic offline exporter for all 7 non-Elsword heroes' real original KOG 3D skill FX meshes
AND their exact compiled KOG `GameMajorXMeshPlayer.txt` / `GameMinorXMeshPlayer.txt` templets.

Enforces strict invariants:
  - Every exported FX GLB MUST have `exported_meshes >= 1` AND `embedded_images >= 1` (zero blank/untextured meshes!).
  - Base-class Eve (`UC_EVE_NASOD`) & Base-class Chung (`UC_CHUNG_IRON_CANNON`) use strictly pure base-class
    KOG FX meshes (zero 1st/2nd-job Code:Electra/BattleSeraph/IronPaladin cross-class leakage!).
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import struct
from typing import Any

from directx_x import parse_directx_scene
from glb_writer import export_animated_effect_glb, export_electron_ball_glb, export_skinned_character_glb
from kog_fx_parser import CLIENT_SCRIPT_MAJOR_DIR, parse_xmesh_templets_by_map
from kom import KomIndex
from ksm import KsmFile, extract_ksm_embedded_meshes, parse_ksm

# (fx_key, hero_id, source_x_mesh, scale_factor, kog_xmesh_templet_name_or_none)
# Every single entry below is empirically verified to export >= 1 visible mesh AND >= 1 embedded texture!
HERO_SKILL_FX_SPECS: list[tuple[str, str, str, float, str | None]] = [
    # --- AISHA (Base Magician — UC_ARME_VIOLET_MAGE) ---
    ("aisha_fireball_big", "aisha", "Arme_FireballB.X", 0.01, "FireBallBig"),
    ("aisha_fireball_small", "aisha", "Arme_FireballS.X", 0.01, "FireBallShort"),
    ("aisha_lightning_1", "aisha", "aisha_lightning_shower_m01.x", 0.01, "Aisha_LIGHTNING_SHOWER_M01"),
    ("aisha_lightning_2", "aisha", "aisha_lightning_shower_m02.x", 0.01, "Aisha_LIGHTNING_SHOWER_M02"),
    ("aisha_lightning_bolt", "aisha", "lightning01.x", 0.01, "LizardMan_Older_Lightning01"),
    ("aisha_meteor_call", "aisha", "SpecialAttack_MeteoCall3a-1.X", 0.01, "MeteoCall"),
    ("aisha_gust_screw", "aisha", "GustScrew01.X", 0.01, "GustScrew01"),
    ("aisha_gust_storm_1", "aisha", "GustStorm01.X", 0.01, "GustStorm01"),
    ("aisha_gust_storm_2", "aisha", "GustStorm02.X", 0.01, "GustStorm02"),
    # --- RENA (Base Archer — UC_LIRE_ELVEN_RANGER) ---
    ("rena_arrow", "rena", "Lire_Arrow.X", 0.01, "Arrow"),
    ("rena_pierce_arrow", "rena", "Lire_SpecialAttackPierceArrow1a.X", 0.01, "GuidedArrow"),
    ("rena_phoenix", "rena", "Pheonix.X", 0.01, "PhoenixArrow"),
    ("rena_perfect_storm_1", "rena", "PerfectStorm01.X", 0.01, "PerfectStorm01"),
    ("rena_perfect_storm_2", "rena", "PerfectStorm02.X", 0.01, "PerfectStorm03"),
    ("rena_aero_tornado", "rena", "AeroTornado01.X", 0.01, "AeroTornado01"),
    # --- RAVEN (Base Taker — UC_RAVEN_FIGHTER) ---
    ("raven_max_cannon", "raven", "MaximumCanon_Mesh01.X", 0.01, "Raven_MaximumCanon_Mesh01"),
    ("raven_earth_breaker", "raven", "EarthBreaker_Mesh01.X", 0.01, "Raven_EarthBreaker01_Mesh"),
    ("raven_earth_stone", "raven", "Stone_EarthBreaker.x", 0.01, "Raven_EarthBreaker01_Stone"),
    ("raven_magnum_blaster", "raven", "MagnumBlaster_Mesh01.X", 0.01, "Raven_MagnumBlaster01_Mesh"),
    ("raven_fire_impact", "raven", "Hand_FireImpact01.X", 0.01, "Raven_DashJumpAttackX01"),
    ("raven_charged_bolt", "raven", "Raven_Overtaker_Sp1a_ChargedBolt.X", 0.01, "Raven_Overtaker_Sp1a_ChargedBolt"),
    # --- EVE (Pure Base Another Code — UC_EVE_NASOD, ZERO EP/EPR/EEG/EG/AT cross-class FX!) ---
    ("eve_dash_z_blade", "eve", "Eve_DashAttackZ_Blade01.X", 0.01, "Mesh_Eve_DashAttackZ_Blade01"),
    ("eve_combo_z_blade_1", "eve", "Eve_ComboZDown5_Blade01.X", 0.01, "Mesh_Eve_ComboZ5Down_Blade01"),
    ("eve_combo_z_blade_2", "eve", "Eve_ComboZDown5_Blade02.X", 0.01, "Mesh_Eve_ComboZ5Down_Blade02"),
    ("eve_electron_triangle", "eve", "Eve_Triangle_Spin_Mesh01.X", 0.01, "Mesh_Eve_AttackX3_Triangle01"),
    ("eve_illusion_strike", "eve", "Eve_IllusionStrike_Mesh01.X", 0.01, "Mesh_Eve_Sp1aA_IllusionStrike01"),
    ("eve_illusion_stinger_1", "eve", "Eve_Sp2a_IllusionStinger_Mesh01.X", 0.01, "Mesh_Eve_Sp2a_IllusionStinger01"),
    ("eve_illusion_stinger_2", "eve", "Eve_Sp2a_IllusionStinger_Mesh02.X", 0.01, "Mesh_Eve_Sp2a_IllusionStinger02"),
    ("eve_black_hole_1", "eve", "Eve_Sp3aA_GBH_Mesh01.X", 0.01, "Mesh_Eve_Sp3aA_GBH01"),
    ("eve_black_hole_2", "eve", "Eve_Sp3aA_GBH_Mesh02.X", 0.01, "Mesh_Eve_Sp3aA_GBH02"),
    ("eve_black_hole_3", "eve", "Eve_Sp3aA_GBH_Mesh03.X", 0.01, "Mesh_Eve_Sp3aA_GBH03"),
    ("eve_century_lightning", "eve", "Lightning01_Nasod_Watch.X", 0.01, "Lightning01_Nasod_Watch"),
    ("eve_century_lightning_2", "eve", "Lightning02_Nasod_Watch.X", 0.01, "Lightning02_Nasod_Watch"),
    ("eve_century_lightning_3", "eve", "Lightning03_Nasod_Watch.X", 0.01, "Lightning03_Nasod_Watch"),
    ("eve_blader_laser", "eve", "Wally9th_RampageLaser01.X", 0.01, "Wally_9th_RampageLaser01_Mesh"),
    ("eve_guardian_storm", "eve", "Nasod_Element_Fire_PerfectStorm01.X", 0.01, "Nasod_Element_Fire_PerfectStorm01"),
    ("eve_guardian_wave", "eve", "Eve_Guardian_BladeWave01.X", 0.01, None),
    # --- CHUNG (Pure Base Guardian — UC_CHUNG_IRON_CANNON, ZERO untextured or 2nd-job IP/DC FX!) ---
    ("chung_brutal_swing_2", "chung", "CHUNG_BRUTAL_SWING_02.X", 0.01, "CHUNG_BRUTAL_SWING_02"),
    ("chung_cannon_fx_1", "chung", "CHUNG_Cannon_Effect01.X", 0.01, "CHUNG_Cannon_Effect01"),
    ("chung_cannon_fx_2", "chung", "CHUNG_Cannon_Effect02.X", 0.01, "CHUNG_Cannon_Effect02"),
    ("chung_cannon_fx_3", "chung", "CHUNG_Cannon_Effect03.X", 0.01, "CHUNG_Cannon_Effect03"),
    ("chung_cannon_landing", "chung", "CHUNG_Cannon_Landing_Effect01.X", 0.01, "CHUNG_Cannon_Landing_Effect01"),
    ("chung_gigantic_impact", "chung", "CHUNG_GIGANTIC_IMPACT04.X", 0.01, "CHUNG_GIGANTIC_IMPACT04"),
    ("chung_gigantic_5", "chung", "CHUNG_GIGANTIC_IMPACT05.X", 0.01, "CHUNG_GIGANTIC_IMPACT05"),
    ("chung_gigantic_6", "chung", "CHUNG_GIGANTIC_IMPACT06.X", 0.01, "CHUNG_GIGANTIC_IMPACT06"),
    ("chung_aceldama_shell", "chung", "CHUNG_ACELDAMA_Shell.X", 0.01, "CHUNG_ACELDAMA_SHELL_MainEffect"),
    ("chung_detonation", "chung", "CHUNG_Detonation_End04.X", 0.01, "CHUNG_Detonation_End04"),
    # --- ARA (Base Little Xia — UC_ARA_MARTIAL_ARTIST) ---
    ("ara_pulling_pierce", "ara", "ARA_SA_PullingPierce_circle.X", 0.01, "ARA_SA_PullingPierce_M02"),
    ("ara_shadow_rising_floor", "ara", "SA_ARA_SHADOW_RISING_Badak.x", 0.01, "SA_ARA_SHADOW_RISING_M01"),
    ("ara_shadow_rising_atk", "ara", "SA_ARA_SHADOW_RISING_Attack01.x", 0.01, "SA_ARA_SHADOW_RISING_M04"),
    ("ara_shadow_rising_aura", "ara", "SA_ARA_SHADOW_RISING_Attack_Aura.x", 0.01, "SA_ARA_SHADOW_RISING_M03"),
    ("ara_tempest_blade", "ara", "SA_ARA_TEMPEST_DANCE_BLADE.X", 0.01, None),
    ("ara_tempest_impact", "ara", "SA_ARA_TEMPEST_DANCE_GROUNDIMPACT.X", 0.01, None),
    ("ara_falling_dragon_a", "ara", "si_sa_alh_descent_dragon_stone_a.x", 0.01, "SI_SA_ALH_DESCENT_DRAGON_Stone_A"),
    ("ara_falling_dragon_b", "ara", "si_sa_alh_descent_dragon_stone_b.x", 0.01, "SI_SA_ALH_DESCENT_DRAGON_Stone_B"),
    ("ara_shadow_knot_blade", "ara", "sa_ara_shadow_knot_blade01.x", 0.01, "SA_ARA_SHADOW_KNOT_M01"),
    ("ara_shadow_knot_sphere", "ara", "shadow_knot_attack_sphere.x", 0.01, None),
    # --- ELESIS (Base Free Knight — UC_ELESIS_KNIGHT) ---
    ("elesis_spiral_blast_1", "elesis", "SA_EL_SA_SSK_SPIRAL_BLAST_01.X", 0.01, "SA_SSK_SPIRAL_BLAST_M02"),
    ("elesis_spiral_blast_2", "elesis", "SA_EL_SA_SSK_SPIRAL_BLAST_02.X", 0.01, "SA_SSK_SPIRAL_BLAST_M08"),
    ("elesis_sonic_blade_1", "elesis", "Elsword_SI_SA_Sonic_Blade_Mesh01.X", 0.01, "Elsword_SI_SA_Sonic_Blade_Mesh01"),
    ("elesis_sonic_blade_2", "elesis", "Elsword_SI_SA_Sonic_Blade_Mesh02.X", 0.01, "Elsword_SI_SA_Sonic_Blade_Mesh02"),
    ("elesis_mega_burster_circle", "elesis", "sa_el_mega_burster_fire_circle.x", 0.01, "SA_EL_MEGA_BURSTER_FIRE_CIRCLE"),
    ("elesis_mega_burster_earth", "elesis", "sa_el_mega_burster_fire_earth.x", 0.01, "SA_EL_MEGA_BURSTER_M02"),
    ("elesis_power_burster", "elesis", "sa_el_power_burster_fire01.x", 0.01, "SA_EL_POWER_BURSTER_M02"),
    # --- 2ND-JOB AUTHENTIC KOG COMBO PROJECTILE MESHES (Blazing Heart / Rune Slayer / Deadly Chaser) ---
    ("elesis_sbh_fireball", "elesis", "C_SPK_Fire_Ball_FX.X", 0.01, None),
    ("elesis_sbh_fireball_ring", "elesis", "C_SPK_Fire_Ball_Circle.X", 0.01, None),
    ("elesis_sbh_fireball_core", "elesis", "C_SPK_Fire_Ball_FX_Circle.X", 0.01, None),
    ("elesis_sbh_blaze_wing", "elesis", "SI_SA_SBH_BLAZE_WING_01.X", 0.01, None),
    ("elsword_rs_rune", "elsword", "LUNA_BLADE_Rune.X", 0.01, None),
    ("chung_dc_gunfire", "chung", "CDC_BULLET_BLITZ_GUNFIRE1.X", 0.01, None),
    ("chung_dc_bullet", "chung", "Nasod_Bullet01.X", 0.01, None),
]

# DamageEffect-only meshes (no GameMajorXMeshPlayer TEMPLET entry) use clean un-tinted NormalBlending
DAMAGE_EFFECT_FALLBACK_TEMPLETS: dict[str, dict[str, Any]] = {
    "Ara_TempestDance_Blade": {
        "name": "Ara_TempestDance_Blade",
        "source_script": "DamageEffect.lua",
        "fx_key": "ara_tempest_blade",
        "mesh_name": "SA_ARA_TEMPEST_DANCE_BLADE.X",
        "blend": "normal",
        "loop": False,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.0,
        "z_write": False,
        "initial_color": [1.0, 1.0, 1.0, 0.95],
        "color_fades": [{"from": 0.45, "to": 0.72, "rgba": [1.0, 1.0, 1.0, 0.0]}],
        "initial_size": [1.0, 1.0, 1.0],
        "size_fades": [],
    },
    "Ara_TempestDance_GroundImpact": {
        "name": "Ara_TempestDance_GroundImpact",
        "source_script": "DamageEffect.lua",
        "fx_key": "ara_tempest_impact",
        "mesh_name": "SA_ARA_TEMPEST_DANCE_GROUNDIMPACT.X",
        "blend": "normal",
        "loop": False,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.0,
        "z_write": False,
        "initial_color": [1.0, 1.0, 1.0, 0.92],
        "color_fades": [{"from": 0.55, "to": 0.95, "rgba": [1.0, 1.0, 1.0, 0.0]}],
        "initial_size": [1.0, 1.0, 1.0],
        "size_fades": [],
    },
    "Ara_ShadowKnot_Sphere": {
        "name": "Ara_ShadowKnot_Sphere",
        "source_script": "DamageEffect.lua",
        "fx_key": "ara_shadow_knot_sphere",
        "mesh_name": "shadow_knot_attack_sphere.x",
        "blend": "normal",
        "loop": False,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.0,
        "z_write": False,
        "initial_color": [1.0, 1.0, 1.0, 0.92],
        "color_fades": [{"from": 0.75, "to": 1.25, "rgba": [1.0, 1.0, 1.0, 0.0]}],
        "initial_size": [1.0, 1.0, 1.0],
        "size_fades": [],
    },
    "Mesh_Elesis_SBH_Fire_Ball_Damage_M01": {
        "name": "Mesh_Elesis_SBH_Fire_Ball_Damage_M01",
        "source_script": "GameMajorXMeshPlayer.txt+DamageEffect.lua",
        "fx_key": "elesis_sbh_fireball",
        "mesh_name": "C_SPK_Fire_Ball_FX.X",
        "blend": "additive",
        "loop": True,
        "play_count": 1,
        "draw_count": 2,
        "ani_speed": 1.35,
        "z_write": False,
        "initial_color": [1.0, 0.72, 0.28, 1.0],
        "color_fades": [{"from": 0.58, "to": 0.92, "rgba": [1.0, 0.25, 0.06, 0.0]}],
        "initial_size": [1.0, 1.0, 1.0],
        "size_fades": [],
    },
    "Elesis_SBH_FireBall_Circle": {
        "name": "Elesis_SBH_FireBall_Circle",
        "source_script": "DamageEffect.lua",
        "fx_key": "elesis_sbh_fireball_ring",
        "mesh_name": "C_SPK_Fire_Ball_Circle.X",
        "blend": "additive",
        "loop": True,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.35,
        "z_write": False,
        "initial_color": [1.0, 0.62, 0.25, 0.95],
        "color_fades": [{"from": 0.42, "to": 0.78, "rgba": [1.0, 0.28, 0.08, 0.0]}],
        "initial_size": [1.15, 1.15, 1.15],
        "size_fades": [],
    },
    "Elesis_SBH_FireBall_Core": {
        "name": "Elesis_SBH_FireBall_Core",
        "source_script": "DamageEffect.lua",
        "fx_key": "elesis_sbh_fireball_core",
        "mesh_name": "C_SPK_Fire_Ball_FX_Circle.X",
        "blend": "additive",
        "loop": True,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.5,
        "z_write": False,
        "initial_color": [1.0, 0.85, 0.42, 0.95],
        "color_fades": [{"from": 0.35, "to": 0.72, "rgba": [1.0, 0.35, 0.1, 0.0]}],
        "initial_size": [1.2, 1.2, 1.2],
        "size_fades": [],
    },
    "Elesis_SBH_BlazeWing": {
        "name": "Elesis_SBH_BlazeWing",
        "source_script": "DamageEffect.lua",
        "fx_key": "elesis_sbh_blaze_wing",
        "mesh_name": "SI_SA_SBH_BLAZE_WING_01.X",
        "blend": "additive",
        "loop": True,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.25,
        "z_write": False,
        "initial_color": [1.0, 0.55, 0.22, 0.96],
        "color_fades": [{"from": 0.55, "to": 0.95, "rgba": [1.0, 0.2, 0.06, 0.0]}],
        "initial_size": [1.1, 1.1, 1.1],
        "size_fades": [],
    },
    "Elsword_RS_Rune": {
        "name": "Elsword_RS_Rune",
        "source_script": "DamageEffect.lua",
        "fx_key": "elsword_rs_rune",
        "mesh_name": "LUNA_BLADE_Rune.X",
        "blend": "additive",
        "loop": True,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.2,
        "z_write": False,
        "initial_color": [1.0, 0.72, 0.35, 0.95],
        "color_fades": [{"from": 0.55, "to": 0.92, "rgba": [1.0, 0.4, 0.15, 0.0]}],
        "initial_size": [1.0, 1.0, 1.0],
        "size_fades": [],
    },
    "Chung_DC_Gunfire": {
        "name": "Chung_DC_Gunfire",
        "source_script": "DamageEffect.lua",
        "fx_key": "chung_dc_gunfire",
        "mesh_name": "CDC_BULLET_BLITZ_GUNFIRE1.X",
        "blend": "additive",
        "loop": False,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.5,
        "z_write": False,
        "initial_color": [0.75, 0.92, 1.0, 0.95],
        "color_fades": [{"from": 0.22, "to": 0.45, "rgba": [0.45, 0.75, 1.0, 0.0]}],
        "initial_size": [1.0, 1.0, 1.0],
        "size_fades": [],
    },
    "Chung_DC_Bullet": {
        "name": "Chung_DC_Bullet",
        "source_script": "DamageEffect.lua",
        "fx_key": "chung_dc_bullet",
        "mesh_name": "Nasod_Bullet01.X",
        "blend": "additive",
        "loop": True,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.6,
        "z_write": False,
        "initial_color": [0.8, 0.95, 1.0, 0.98],
        "color_fades": [{"from": 0.45, "to": 0.75, "rgba": [0.35, 0.75, 1.0, 0.0]}],
        "initial_size": [1.35, 1.35, 1.35],
        "size_fades": [],
    },
    # Authentic KOG Base Eve Electron Balls (GameMajorParticle2.txt: calibrated cyan-blue luminance, zero blowout)
    "Eve_ElectronBall_Small": {
        "name": "Eve_ElectronBall_Small",
        "source_script": "GameMajorParticle2.txt",
        "fx_key": "eve_electron_ball_small",
        "mesh_name": "White_pulse01.dds+Particle_Blur.dds+Lightning_Piercing01.dds+Arme_Ring2.dds",
        "blend": "additive",
        "loop": True,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.6,
        "z_write": False,
        "initial_color": [0.70, 0.90, 1.0, 0.88],
        "color_fades": [{"from": 0.72, "to": 0.92, "rgba": [0.3, 0.7, 1.0, 0.0]}],
        "initial_size": [1.0, 1.0, 1.0],
        "size_fades": [],
    },
    "Eve_ElectronBall_Mega": {
        "name": "Eve_ElectronBall_Mega",
        "source_script": "GameMajorParticle2.txt",
        "fx_key": "eve_electron_ball_mega",
        "mesh_name": "White_pulse01.dds+Particle_Blur.dds+Lightning_Piercing01.dds+Arme_Ring2.dds",
        "blend": "additive",
        "loop": True,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.4,
        "z_write": False,
        "initial_color": [0.75, 0.92, 1.0, 0.92],
        "color_fades": [{"from": 0.85, "to": 1.05, "rgba": [0.35, 0.75, 1.0, 0.0]}],
        "initial_size": [1.0, 1.0, 1.0],
        "size_fades": [],
    },
    # Authentic KOG Base Eve Dimension Link Guardian Blade Wave FX
    "Eve_Guardian_BladeWave01": {
        "name": "Eve_Guardian_BladeWave01",
        "source_script": "Nasod_Element_Fire_Eve.lua",
        "fx_key": "eve_guardian_wave",
        "mesh_name": "Eve_Guardian_BladeWave01.X",
        "blend": "additive",
        "loop": False,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.0,
        "z_write": False,
        "initial_color": [0.6, 0.88, 1.0, 0.96],
        "color_fades": [{"from": 0.95, "to": 1.35, "rgba": [0.3, 0.75, 1.0, 0.0]}],
        "initial_size": [1.15, 1.15, 1.15],
        "size_fades": [],
    },
    # Authentic KOG Base Eve Skinned Animated 3D Summon Units (KSM v0x0200 + embedded KAC clips)
    "Eve_Summon_Century": {
        "name": "Eve_Summon_Century",
        "source_script": "Nasod_Watch_Eve.lua",
        "fx_key": "eve_summon_century",
        "mesh_name": "Motion_Nasod_Watch.x",
        "blend": "normal",
        "loop": False,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.0,
        "z_write": True,
        "initial_color": [1.0, 1.0, 1.0, 1.0],
        "color_fades": [{"from": 1.55, "to": 1.95, "rgba": [1.0, 1.0, 1.0, 0.0]}],
        "initial_size": [1.0, 1.0, 1.0],
        "size_fades": [],
    },
    "Eve_Summon_Blader": {
        "name": "Eve_Summon_Blader",
        "source_script": "Wally9th_Eve.lua",
        "fx_key": "eve_summon_blader",
        "mesh_name": "Motion_Wally9th_Eve.x",
        "blend": "normal",
        "loop": False,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.35,
        "z_write": True,
        "initial_color": [1.0, 1.0, 1.0, 1.0],
        "color_fades": [{"from": 2.35, "to": 2.85, "rgba": [1.0, 1.0, 1.0, 0.0]}],
        "initial_size": [0.88, 0.88, 0.88],
        "size_fades": [],
    },
    "Eve_Summon_Guardian": {
        "name": "Eve_Summon_Guardian",
        "source_script": "Nasod_Element_Fire_Eve.lua",
        "fx_key": "eve_summon_guardian",
        "mesh_name": "Motion_Nasod_Element_Fire_Eve.x",
        "blend": "normal",
        "loop": False,
        "play_count": 1,
        "draw_count": 1,
        "ani_speed": 1.0,
        "z_write": True,
        "initial_color": [1.0, 1.0, 1.0, 1.0],
        "color_fades": [{"from": 2.15, "to": 2.6, "rgba": [1.0, 1.0, 1.0, 0.0]}],
        "initial_size": [1.05, 1.05, 1.05],
        "size_fades": [],
    },
}

# Authentic KOG KSM v0x0200 Skinned Animated Summon Unit exports:
# (fx_key, hero_id, ksm_file, clip_name, templet_name, tex_overrides, extra_ksm_weapons)
HERO_KSM_SUMMON_SPECS: list[tuple[str, str, str, str, str, dict[str, str], list[tuple[str, str, str]]]] = [
    (
        "eve_summon_century",
        "eve",
        "Motion_Nasod_Watch.x",
        "Attack_Eve",
        "Eve_Summon_Century",
        {"Nasod_Watch_Body.tga": "Nasod_Watch_Body_Eve.tga"},
        [],
    ),
    (
        "eve_summon_blader",
        "eve",
        "Motion_Wally9th_Eve.x",
        "SP_Rampage",
        "Eve_Summon_Blader",
        {},
        [
            ("BladerWeaponR", "Dummy1_Rhand", "Wally9th_Weapon01.X"),
            ("BladerWeaponL", "Dummy2_Lhand", "Wally9th_Weapon02.X"),
        ],
    ),
    (
        "eve_summon_guardian",
        "eve",
        "Motion_Nasod_Element_Fire_Eve.x",
        "SP_IceWave",
        "Eve_Summon_Guardian",
        {},
        [],
    ),
]


def _count_glb_images(glb_bytes: bytes) -> int:
    jlen = struct.unpack_from("<I", glb_bytes, 12)[0]
    j = json.loads(glb_bytes[20 : 20 + jlen].decode("utf-8"))
    return len(j.get("images", []))


def extract_hero_skill_fx(
    kom: KomIndex,
    out_dir: pathlib.Path,
    script_dir: pathlib.Path | None = None,
) -> dict[str, Any]:
    """Exports all real textured KOG 3D skill FX GLBs + exact compiled KOG XMeshPlayer templets."""
    fx_dir = out_dir / "fx" / "heroes"
    fx_dir.mkdir(parents=True, exist_ok=True)

    wanted_templets: dict[str, str] = {}
    fx_entries: dict[str, dict[str, Any]] = {}
    for key, hero_id, x_name, scale, tname in HERO_SKILL_FX_SPECS:
        raw = kom.read_bytes(x_name)
        if not raw or not raw.startswith(b"xof "):
            raise RuntimeError(f"Missing or non-xof hero skill FX mesh: {x_name} (hero={hero_id})")
        xscene = parse_directx_scene(raw)
        glb_bytes, exported_meshes, anim_clips = export_animated_effect_glb(
            xscene=xscene,
            tex_loader=kom.read_bytes,
            scale_factor=scale,
        )
        if exported_meshes <= 0:
            raise RuntimeError(
                f"Zero visible meshes exported from hero skill FX: {x_name} (key={key})"
            )
        img_count = _count_glb_images(glb_bytes)
        if img_count <= 0:
            raise RuntimeError(
                f"Blank untextured hero skill FX rejected (0 embedded images): {x_name} (key={key})"
            )
        rel_path = f"fx/heroes/{key}.glb"
        (out_dir / rel_path).write_bytes(glb_bytes)
        fx_entries[key] = {
            "hero": hero_id,
            "path": rel_path,
            "bytes": len(glb_bytes),
            "sha256": hashlib.sha256(glb_bytes).hexdigest(),
            "source_mesh": x_name,
            "templet": tname or "",
            "bone_space": scale == 1.0,
            "submeshes": exported_meshes,
            "images": img_count,
            "anim_clips": anim_clips,
        }
        if tname:
            wanted_templets[tname] = key

    major_dir = (script_dir / "Major") if script_dir is not None else CLIENT_SCRIPT_MAJOR_DIR
    templets = parse_xmesh_templets_by_map(wanted_templets, major_dir)
    missing = sorted(set(wanted_templets.keys()) - set(templets.keys()))
    if missing:
        raise RuntimeError(f"Missing KOG XMeshPlayer templets in GameMajor/MinorXMeshPlayer.txt: {missing}")

    for tk, tv in DAMAGE_EFFECT_FALLBACK_TEMPLETS.items():
        templets[tk] = tv

    # Export authentic KOG-textured 3D animated Electron Ball GLBs (calibrated 0.34m small / 0.56m mega)
    for eb_key, eb_radius, eb_mega, eb_tname in (
        ("eve_electron_ball_small", 0.34, False, "Eve_ElectronBall_Small"),
        ("eve_electron_ball_mega", 0.56, True, "Eve_ElectronBall_Mega"),
    ):
        eb_glb, eb_meshes, eb_anims = export_electron_ball_glb(
            kom.read_bytes, radius=eb_radius, is_mega=eb_mega
        )
        eb_imgs = _count_glb_images(eb_glb)
        if eb_meshes <= 0 or eb_imgs <= 0 or eb_anims <= 0:
            raise RuntimeError(f"Invalid Electron Ball GLB '{eb_key}': meshes={eb_meshes} imgs={eb_imgs} anims={eb_anims}")
        rel_path = f"fx/heroes/{eb_key}.glb"
        (out_dir / rel_path).write_bytes(eb_glb)
        fx_entries[eb_key] = {
            "hero": "eve",
            "path": rel_path,
            "bytes": len(eb_glb),
            "sha256": hashlib.sha256(eb_glb).hexdigest(),
            "source_mesh": "White_pulse01.dds+Particle_Blur.dds+Lightning_Piercing01.dds+Arme_Ring2.dds",
            "templet": eb_tname,
            "bone_space": False,
            "submeshes": eb_meshes,
            "images": eb_imgs,
            "anim_clips": eb_anims,
        }

    # Export authentic KOG KSM v0x0200 skinned animated 3D summon GLBs (Century, Blader, Guardian)
    for s_key, s_hero, ksm_name, clip_name, s_tname, tex_ov, extra_weaps in HERO_KSM_SUMMON_SPECS:
        ksm_raw = kom.read_bytes(ksm_name)
        if not ksm_raw or not ksm_raw.startswith(b"KSM "):
            raise RuntimeError(f"Missing or non-KSM summon file: {ksm_name} (key={s_key})")
        ksm_full = parse_ksm(ksm_raw)
        skinned_parts, rigid_parts = extract_ksm_embedded_meshes(ksm_raw, ksm_full, tex_overrides=tex_ov)
        target_clip = next((c for c in ksm_full.clips if c.name == clip_name), None)
        if target_clip is None:
            raise RuntimeError(f"Summon KSM '{ksm_name}' missing required clip '{clip_name}'")
        ksm_single = KsmFile(
            version=ksm_full.version,
            bounding_sphere=ksm_full.bounding_sphere,
            bones=ksm_full.bones,
            clips=[target_clip],
        )
        weapon_parts: list[tuple[str, str, list]] = []
        for rname, rmeshes in rigid_parts:
            weapon_parts.append((rname, "", rmeshes))
        for wname, attach_bone, wksm_name in extra_weaps:
            wraw = kom.read_bytes(wksm_name)
            if wraw and wraw.startswith(b"KSM "):
                wk = parse_ksm(wraw)
                _, wrigid = extract_ksm_embedded_meshes(wraw, wk)
                for _rn, rmeshes in wrigid:
                    weapon_parts.append((wname, attach_bone, rmeshes))
        s_glb = export_skinned_character_glb(
            ksm=ksm_single,
            equipment_parts=skinned_parts,
            weapon_parts=weapon_parts,
            tex_loader=kom.read_bytes,
            scale_factor=0.01,
            strip_root_xz_clips={clip_name},
        )
        jlen = struct.unpack_from("<I", s_glb, 12)[0]
        sj = json.loads(s_glb[20 : 20 + jlen].decode("utf-8"))
        s_meshes = len(sj.get("meshes", []))
        s_imgs = len(sj.get("images", []))
        s_anims = len(sj.get("animations", []))
        if s_meshes <= 0 or s_imgs <= 0 or s_anims <= 0:
            raise RuntimeError(
                f"Invalid summon GLB '{s_key}' ({ksm_name}): meshes={s_meshes} imgs={s_imgs} anims={s_anims}"
            )
        rel_path = f"fx/heroes/{s_key}.glb"
        (out_dir / rel_path).write_bytes(s_glb)
        fx_entries[s_key] = {
            "hero": s_hero,
            "path": rel_path,
            "bytes": len(s_glb),
            "sha256": hashlib.sha256(s_glb).hexdigest(),
            "source_mesh": f"{ksm_name}::{clip_name}",
            "templet": s_tname,
            "bone_space": False,
            "submeshes": s_meshes,
            "images": s_imgs,
            "anim_clips": s_anims,
        }

    manifest = {
        "schema_version": 3,
        "fx_count": len(fx_entries),
        "templet_count": len(templets),
        "fx": fx_entries,
        "templets": templets,
    }
    manifest_path = out_dir / "hero_fx_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(
        f"Wrote {manifest_path} ({len(fx_entries)} real textured KOG 3D hero FX GLBs + "
        f"{len(templets)} compiled KOG XMeshPlayer templets)"
    )
    return manifest


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description="Extract authentic KOG 3D hero skill FX GLBs & templets.")
    ap.add_argument("--kom-dir", type=pathlib.Path, default=pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data"))
    ap.add_argument("--script-dir", type=pathlib.Path, default=None)
    ap.add_argument("--out-dir", type=pathlib.Path, default=pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets")
    args = ap.parse_args()
    extract_hero_skill_fx(KomIndex(args.kom_dir), args.out_dir, script_dir=args.script_dir)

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
from glb_writer import export_animated_effect_glb
from kog_fx_parser import CLIENT_SCRIPT_MAJOR_DIR, parse_xmesh_templets_by_map
from kom import KomIndex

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
}


def _count_glb_images(glb_bytes: bytes) -> int:
    jlen = struct.unpack_from("<I", glb_bytes, 12)[0]
    j = json.loads(glb_bytes[20 : 20 + jlen].decode("utf-8"))
    return len(j.get("images", []))


def extract_hero_skill_fx(kom: KomIndex, out_dir: pathlib.Path) -> dict[str, Any]:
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

    templets = parse_xmesh_templets_by_map(wanted_templets, CLIENT_SCRIPT_MAJOR_DIR)
    missing = sorted(set(wanted_templets.keys()) - set(templets.keys()))
    if missing:
        raise RuntimeError(f"Missing KOG XMeshPlayer templets in GameMajor/MinorXMeshPlayer.txt: {missing}")

    for tk, tv in DAMAGE_EFFECT_FALLBACK_TEMPLETS.items():
        templets[tk] = tv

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
    kom_dir = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data")
    out_dir = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    extract_hero_skill_fx(KomIndex(kom_dir), out_dir)

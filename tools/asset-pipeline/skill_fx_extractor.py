"""Deterministic exporter for real original Elsword 3D skill effect meshes (.X -> GLB)
and authentic Elsword skill voice / SFX audio (.ogg) from KOM archives.

Replaces all placeholder primitive geometry with KOG's original 3D effect meshes and
textures under gitignored `staging/assets/fx/` and `staging/assets/sfx/` (Decision 04).
"""
from __future__ import annotations

import hashlib
import json
import pathlib
from typing import Callable

from directx_x import XMaterial, parse_directx_x
from glb_writer import export_static_world_glb
from kom import KomIndex

# (fx_key, source_x_mesh, fallback_texture_if_xof_material_omits_it, scale_factor)
SKILL_FX_MESH_SPECS: list[tuple[str, str, str | None, float]] = [
    ("mega_slash", "Effect_ElSword_MegaSlash.X", "MegaSlash.tga", 0.01),
    ("mega_slash_dust", "Effect_ElSword_MegaSlashBackDust.X", "MegaSlash.tga", 0.01),
    ("assault_slash", "AssaultSlash02.X", "Elsword_01_AssaultSlash02.tga", 0.01),
    ("flame_geyser", "Effect_ElSword_FlameGager.X", "FlameGager.tga", 0.01),
    ("flame_geyser_land", "Effect_ElSword_FlameGagerLand.X", "FlameGager.tga", 0.01),
    ("magnum_blade", "Effect_ElSword_MagnumBlade.X", "Effect_ElSword_MagnumBlade.tga", 0.01),
    ("magnum_blade_fire", "Effect_ElSword_MagnumBladeFire.X", "Effect_ElSword_MagnumBladeFire.tga", 0.01),
    ("fatal_fury", "FatalFury01.X", "sp1a-2.tga", 0.01),
    ("armageddon_blade", "ArmageddonBlade.X", "MagicBlade01.tga", 0.01),
    ("armageddon_slash", "Gigantic_slash_ArmagedonBlade.X", "ELK_Grand_Slash_Sword.tga", 0.01),
    ("rising_slash_blades", "RisingSlash_Blade01.X", "MagicBlade01.tga", 0.01),
    ("rising_slash_square", "RisingSlash_MagicSquare01.X", "MagicSquare_Red01.tga", 0.01),
    ("double_slash", "Elsword_Double_Slash_Mesh01.X", "sp1a-2.tga", 0.01),
    ("sword_wave", "Elsword_Sword_Wave_Slash.X", "Elsword_Sword_Wave.tga", 0.01),
    ("shockwave", "DownEffect_ShockWave.X", "DownEffect_ShockWave.tga", 0.01),
]

# (sfx_key, source_ogg_filename)
SKILL_SFX_SPECS: list[tuple[str, str]] = [
    ("voice_mega_slash", "ElswordVoice_MegaSlash.ogg"),
    ("voice_assault_slash", "ElswordVoice_AssaultSlash.ogg"),
    ("sfx_assault_slash", "Elsword_AssaultSlash.ogg"),
    ("voice_flame_geyser", "ElswordVoice_FlameGeyser.ogg"),
    ("sfx_flame_geyser", "Elsword_FlameGeyser.ogg"),
    ("voice_unlimited_blade", "ElswordVoice_UnlimitedBlade.ogg"),
    ("voice_fatal_fury", "ElswordVoice_FatalFury.ogg"),
    ("voice_armageddon_blade", "ElswordVoice_Armageddon_blade.ogg"),
    ("sfx_armageddon_blade", "Elsword_Armageddon_Blade1.ogg"),
    ("voice_rising_slash", "ElswordVoice_RisingSlash.ogg"),
    ("sfx_rising_slash", "Elsword_RisingSlash2.ogg"),
]


def extract_skill_fx_and_sfx(
    idx: KomIndex,
    out_dir: pathlib.Path,
    record_prov: Callable[[str], bytes],
) -> tuple[dict, bytes]:
    """Exports all real 3D skill effect GLBs and authentic OGG voice/SFX files."""
    fx_dir = out_dir / "fx"
    sfx_dir = out_dir / "sfx"
    fx_dir.mkdir(parents=True, exist_ok=True)
    sfx_dir.mkdir(parents=True, exist_ok=True)

    recorded: set[str] = set()

    def load_once(fname: str) -> bytes | None:
        k = fname.lower()
        if k not in recorded:
            recorded.add(k)
            try:
                return record_prov(fname)
            except FileNotFoundError:
                return None
        return idx.read_bytes(fname)

    fx_entries: dict[str, dict] = {}
    for key, x_name, fallback_tex, scale in SKILL_FX_MESH_SPECS:
        raw = load_once(x_name)
        if not raw or not raw.startswith(b"xof "):
            raise RuntimeError(f"Missing or non-xof skill effect mesh: {x_name}")
        meshes = parse_directx_x(raw)
        if not meshes:
            raise RuntimeError(f"Zero meshes parsed from skill effect: {x_name}")

        # Attach fallback texture if the DirectX .X file left TextureFilename empty (e.g. XMeshPlayer .xet override)
        if fallback_tex:
            for xm in meshes:
                if not xm.materials:
                    xm.materials.append(XMaterial(diffuse=(1.0, 1.0, 1.0, 1.0), texture=fallback_tex))
                else:
                    for mat in xm.materials:
                        if not mat.texture:
                            mat.texture = fallback_tex

        glb_bytes = export_static_world_glb(
            entries=[(key, meshes, True)],
            tex_loader=load_once,
            scale_factor=scale,
        )
        rel_path = f"fx/{key}.glb"
        (out_dir / rel_path).write_bytes(glb_bytes)
        fx_entries[key] = {
            "path": rel_path,
            "bytes": len(glb_bytes),
            "sha256": hashlib.sha256(glb_bytes).hexdigest(),
            "source_mesh": x_name,
            "fallback_texture": fallback_tex,
            "submeshes": len(meshes),
            "verts": sum(len(m.positions) for m in meshes),
        }

    sfx_entries: dict[str, dict] = {}
    for key, ogg_name in SKILL_SFX_SPECS:
        raw = load_once(ogg_name)
        if not raw:
            continue
        rel_path = f"sfx/{key}.ogg"
        (out_dir / rel_path).write_bytes(raw)
        sfx_entries[key] = {
            "path": rel_path,
            "bytes": len(raw),
            "sha256": hashlib.sha256(raw).hexdigest(),
            "source_audio": ogg_name,
        }

    fx_manifest = {
        "schema_version": 1,
        "fx_count": len(fx_entries),
        "sfx_count": len(sfx_entries),
        "fx": fx_entries,
        "sfx": sfx_entries,
    }
    fx_bytes = (json.dumps(fx_manifest, indent=2) + "\n").encode("utf-8")
    (out_dir / "fx_manifest.json").write_bytes(fx_bytes)
    return fx_manifest, fx_bytes

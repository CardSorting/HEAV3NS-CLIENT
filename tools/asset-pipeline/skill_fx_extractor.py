"""Deterministic exporter for real original Elsword 3D skill effect meshes (.X -> animated GLB),
authentic KOG ClientScript FX/Buff/Audio timelines (`GameMajorXMeshPlayer.txt`, `EffectSet.lua`,
`Elsword_SwordMan.lua`), `SlashTrace` weapon ribbon textures, and all 25 Elsword skill OGG clips.

Replaces all hardcoded guesses with KOG's exact parsed script definitions under gitignored
`staging/assets/fx/` and `staging/assets/sfx/` (Decision 04).
"""
from __future__ import annotations

import hashlib
import io
import json
import math
import pathlib
from typing import Callable

from PIL import Image

from directx_x import parse_directx_scene
from glb_writer import export_animated_effect_glb
from kog_fx_parser import (
    extract_weapon_trace_points,
    parse_effect_sets,
    parse_swordman_timelines,
    parse_xmesh_templets,
)
from kom import KomIndex

# (fx_key, source_x_mesh, scale_factor)
# Note: `armageddon_blade` is bone-parented directly to `Dummy1_Rhand` (inside `Elsword_Root` which
# already applies 0.01 world scale), so it exports at native 1.0 bone-space scale!
SKILL_FX_MESH_SPECS: list[tuple[str, str, float]] = [
    ("mega_slash", "Effect_ElSword_MegaSlash.X", 0.01),
    ("mega_slash_dust", "Effect_ElSword_MegaSlashBackDust.X", 0.01),
    ("assault_slash", "AssaultSlash02.X", 0.01),
    ("flame_geyser", "Effect_ElSword_FlameGager.X", 0.01),
    ("flame_geyser_land", "Effect_ElSword_FlameGagerLand.X", 0.01),
    ("magnum_blade", "Effect_ElSword_MagnumBlade.X", 0.01),
    ("magnum_blade_fire", "Effect_ElSword_MagnumBladeFire.X", 0.01),
    ("fatal_fury", "FatalFury01.X", 0.01),
    ("armageddon_blade", "ArmageddonBlade.X", 1.0),
    ("armageddon_slash", "Gigantic_slash_ArmagedonBlade.X", 0.01),
    ("rising_slash_blades", "RisingSlash_Blade01.X", 0.01),
    ("rising_slash_square", "RisingSlash_MagicSquare01.X", 0.01),
    ("double_slash", "Elsword_Double_Slash_Mesh01.X", 0.01),
    ("sword_wave", "Elsword_Sword_Wave_Slash.X", 0.01),
    ("shockwave", "DownEffect_ShockWave.X", 0.01),
]

# All 25 authentic OGG voice & SFX files referenced by Elsword_SwordMan.lua SOUND_PLAY0..10
SKILL_SFX_SPECS: list[tuple[str, str]] = [
    ("energy", "Energy.ogg"),
    ("slash", "Slash.ogg"),
    ("slash2", "Slash2.ogg"),
    ("slash4", "Slash4.ogg"),
    ("power_slash", "PowerSlash.ogg"),
    ("ground_hit", "GroundHit.ogg"),
    ("voice_shout01", "ElswordVoice_Shout01.ogg"),
    ("voice_shout02", "ElswordVoice_Shout02.ogg"),
    ("voice_shout07", "ElswordVoice_Shout07.ogg"),
    ("voice_mega_slash", "ElswordVoice_MegaSlash.ogg"),
    ("voice_assault_slash", "ElswordVoice_AssaultSlash.ogg"),
    ("sfx_assault_slash", "Elsword_AssaultSlash.ogg"),
    ("voice_flame_geyser", "ElswordVoice_FlameGeyser.ogg"),
    ("sfx_flame_geyser", "Elsword_FlameGeyser.ogg"),
    ("voice_unlimited_blade", "ElswordVoice_UnlimitedBlade.ogg"),
    ("voice_fatal_fury", "ElswordVoice_FatalFury.ogg"),
    ("voice_armageddon_blade", "ElswordVoice_Armageddon_blade.ogg"),
    ("sfx_armageddon_blade1", "Elsword_Armageddon_Blade1.ogg"),
    ("sfx_armageddon_blade2", "Elsword_Armageddon_Blade2.ogg"),
    ("sfx_armageddon_blade3", "Elsword_Armageddon_Blade3.ogg"),
    ("sfx_blade_out", "Elsword_BladeOut.ogg"),
    ("voice_rising_slash", "ElswordVoice_RisingSlash.ogg"),
    ("sfx_rising_slash1", "Elsword_RisingSlash1.ogg"),
    ("sfx_rising_slash2", "Elsword_RisingSlash2.ogg"),
    ("sfx_kick", "Elsword_Kick.ogg"),
]

SLASH_TRACE_TEX_SPECS: list[tuple[str, str]] = [
    ("normal", "elsword_slashtrace_texture.dds"),
    ("fire", "elsword_slashtrace_texture_fire.dds"),
]


def extract_skill_fx_and_sfx(
    idx: KomIndex,
    out_dir: pathlib.Path,
    record_prov: Callable[[str], bytes],
    script_dir: pathlib.Path | None = None,
) -> tuple[dict, bytes]:
    """Exports all real animated 3D skill FX GLBs, SlashTrace textures, 25 OGG clips, and KOG script tables."""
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
    for key, x_name, scale in SKILL_FX_MESH_SPECS:
        raw = load_once(x_name)
        if not raw or not raw.startswith(b"xof "):
            raise RuntimeError(f"Missing or non-xof skill effect mesh: {x_name}")
        xscene = parse_directx_scene(raw)
        glb_bytes, exported_meshes, anim_clips = export_animated_effect_glb(
            xscene=xscene,
            tex_loader=load_once,
            scale_factor=scale,
        )
        if exported_meshes <= 0:
            raise RuntimeError(f"Zero visible textured meshes exported from skill effect: {x_name}")
        rel_path = f"fx/{key}.glb"
        (out_dir / rel_path).write_bytes(glb_bytes)
        fx_entries[key] = {
            "path": rel_path,
            "bytes": len(glb_bytes),
            "sha256": hashlib.sha256(glb_bytes).hexdigest(),
            "source_mesh": x_name,
            "bone_space": scale == 1.0,
            "submeshes": exported_meshes,
            "anim_clips": anim_clips,
        }

    # Export real KOG SlashTrace DDS textures -> PNG with smooth ribbon alpha feathering
    # (DXT1 DDS textures lack an alpha channel; synthesizing clean straight alpha prevents
    # opaque rectangular ribbon boxes on sword swings & skills.)
    slash_trace = extract_weapon_trace_points(idx)
    slash_trace["textures"] = {}
    for tex_key, dds_name in SLASH_TRACE_TEX_SPECS:
        raw = load_once(dds_name)
        if not raw:
            continue
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
        a_min, _ = im.getchannel("A").getextrema()
        if a_min >= 250:
            w, h = im.size
            px = list(im.get_flattened_data())
            feathered: list[tuple[int, int, int, int]] = []
            for y in range(h):
                v = y / max(1, h - 1)
                # Taper alpha cleanly to 0 at hilt (v=0) and tip outer border (v=1)
                edge_v = math.sin(math.pi * v)
                for x in range(w):
                    u = x / max(1, w - 1)
                    r, g, b, _ = px[y * w + x]
                    peak = max(r, g, b)
                    if tex_key == "fire":
                        alpha_f = (peak / 255.0) * (edge_v ** 0.45) * ((1.0 - u) ** 0.35)
                        a = max(0, min(255, int(alpha_f * 255.0 + 0.5)))
                        if a <= 2:
                            feathered.append((0, 0, 0, 0))
                        else:
                            boost = 255.0 / max(peak, 1)
                            feathered.append((
                                min(255, int(r * boost + 0.5)),
                                min(255, int(g * boost + 0.5)),
                                min(255, int(b * boost + 0.5)),
                                a,
                            ))
                    else:
                        # Normal slash ribbon: bright crescent near blade tip (v~0.78),
                        # feathering smoothly to 0 at hilt (v=0), outer edge (v=1), and tail (u=1)
                        tail_u = (1.0 - u) ** 0.9
                        blade_bias = 0.25 + 0.75 * (v ** 0.65)
                        alpha_f = (peak / 255.0) * (edge_v ** 0.7) * tail_u * blade_bias
                        a = max(0, min(255, int(alpha_f * 255.0 + 0.5)))
                        if a <= 2:
                            feathered.append((0, 0, 0, 0))
                        else:
                            feathered.append((r, g, b, a))
            im.putdata(feathered)
        buf = io.BytesIO()
        im.save(buf, format="PNG", optimize=True)
        png_bytes = buf.getvalue()
        rel_path = f"fx/slashtrace_{tex_key}.png"
        (out_dir / rel_path).write_bytes(png_bytes)
        slash_trace["textures"][tex_key] = rel_path

    # Export all 25 real KOG OGG clips & map ogg filename -> sfx_key
    sfx_entries: dict[str, dict] = {}
    ogg_to_key: dict[str, str] = {}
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
        ogg_to_key[ogg_name.lower()] = key

    # Compile authentic KOG ClientScript definitions (zero hardcoded guesses!)
    major_dir = (script_dir / "Major") if script_dir is not None else None
    templets = parse_xmesh_templets(major_dir) if major_dir else parse_xmesh_templets()
    effect_sets = parse_effect_sets(major_dir) if major_dir else parse_effect_sets()
    skill_timelines = parse_swordman_timelines(major_dir) if major_dir else parse_swordman_timelines()
    for clip_meta in skill_timelines.values():
        resolved_sounds = []
        for s in clip_meta.get("sounds", []):
            sk = ogg_to_key.get(s["ogg"].lower())
            if sk:
                resolved_sounds.append({"time": s["time"], "sfx_key": sk, "ogg": s["ogg"]})
        clip_meta["sounds"] = resolved_sounds

    fx_manifest = {
        "schema_version": 2,
        "fx_count": len(fx_entries),
        "sfx_count": len(sfx_entries),
        "fx": fx_entries,
        "sfx": sfx_entries,
        "templets": templets,
        "effect_sets": effect_sets,
        "skill_timelines": skill_timelines,
        "slash_trace": slash_trace,
    }
    fx_bytes = (json.dumps(fx_manifest, indent=2) + "\n").encode("utf-8")
    (out_dir / "fx_manifest.json").write_bytes(fx_bytes)
    return fx_manifest, fx_bytes

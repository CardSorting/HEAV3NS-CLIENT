"""Deterministic Phase 1 Offline Asset Pipeline for HEAV3NS-CLIENT (Decision 04).

Reads read-only from original local KOM custody archives and plaintext ClientScript Lua,
converts Ruben Village + Elsword Swordman (7 modular gear parts + 68-bone KSM + 7 KAC clips)
into web-native glTF 2.0 / GLB + JSON LineMap under gitignored `staging/assets/`, and writes
a SHA-256 content-hashed, provenance-tracked `manifest.json`.
"""
from __future__ import annotations

import argparse
import dataclasses
import hashlib
import json
import pathlib
import re
import sys

from directx_x import parse_directx_x
from glb_writer import export_skinned_character_glb, export_static_world_glb
from kom import KomIndex
from ksm import parse_ksm
from skill_fx_extractor import extract_skill_fx_and_sfx
from skill_tree_extractor import extract_skill_tree_data_and_sprites
from ui_extractor import extract_ui_sprites

ELSWORD_SKIN_PARTS = [
    ("Hair", "Mesh_ElSword_Basic_Hair_Sorted.x"),
    ("Face", "Mesh_ElSword_Basic_Face_Sorted.x"),
    ("UpBody", "Mesh_ElSword_Basic_UpBody_Sorted.x"),
    ("LowBody", "Mesh_ElSword_Basic_LowBody_Sorted.x"),
    ("Hand", "Mesh_ElSword_Basic_Hand_Sorted.x"),
    ("Foot", "Mesh_ElSword_Basic_Foot_Sorted.x"),
]

ELSWORD_WEAPON_PARTS = [
    ("Weapon", "Dummy1_Rhand", "Mesh_Elsword_Basic_Weapon.X"),
]

ELSWORD_MOTION_FILE = "Motion_Elsword_Field.x"
ELSWORD_COMBAT_MOTION_FILE = "Motion_Elsword_SwordMan.x"

# Authentic Elsword Swordman combat & skill KAC clips merged onto the identical 68-bone skeleton
ELSWORD_COMBAT_CLIPS = [
    "Wait",
    "ComboZ1",
    "ComboZ2",
    "ComboZ3",
    "ComboZ4",
    "ComboZ4a",
    "ComboX1",
    "ComboX2",
    "ComboX3",
    "ComboX3a",
    "DashComboZ1",
    "DashComboZ2",
    "DashAttackX",
    "JumpAttackZ",
    "JumpAttackX",
    "SI_A_ES_KICK",
    "SP1a_MegaSlash",
    "SP1a_AssaultSlash",
    "SP2a_FlameGeyser",
    "SP3a_UnlimitedBlade",
    "SP2a_FatalFury",
    "SP3a_ArmageddonBlade",
    "SP2a_RisingSlash",
    "BoostPower",
]


def parse_ruben_world_lua(lua_path: pathlib.Path) -> list[tuple[str, bool]]:
    """Extracts (mesh_filename, is_alpha_blend) entries from ruben_village.lua."""
    text = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    blocks = text.split("g_pWorld:CreateObjectMesh()")
    seen: set[str] = set()
    out: list[tuple[str, bool]] = []
    for blk in blocks[1:]:
        m = re.search(r'SetXMesh\s*\(\s*"([^"]+)"\s*\)', blk)
        if not m:
            continue
        mesh_name = m.group(1)
        alpha = "SetAlphaObject( true )" in blk or "bAlphaBlend = true" in blk
        key = mesh_name.lower()
        if key not in seen:
            seen.add(key)
            out.append((mesh_name, alpha))
    return out


def parse_linemap_lua(lua_path: pathlib.Path) -> dict:
    """Extracts 2.5D LineMap rail segments from ruben_village_Linemap.lua."""
    text = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    segments = []
    for blk in text.split("g_pLineMap:AddLine_LUA")[1:]:
        end_brace = blk.find("}")
        if end_brace == -1:
            continue
        body = blk[:end_brace]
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
        elif "LT_BUNGEE" in body:
            ltype = 6
        segments.append({
            "line_num": int(m_num.group(1)),
            "line_type": ltype,
            "before_line": int(m_before.group(1)) if m_before else -1,
            "next_line": int(m_next.group(1)) if m_next else -1,
            "start": [float(m_start.group(1)), float(m_start.group(2)), float(m_start.group(3))],
            "end": [float(m_end.group(1)), float(m_end.group(2)), float(m_end.group(3))],
        })
    return {
        "world_id": 20000,
        "name": "Ruben Village",
        "source": lua_path.name,
        "spawn": [2700.0, 68.122, 0.0],
        "segments": segments,
    }


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def build_assets(kom_dir: pathlib.Path, script_dir: pathlib.Path, out_dir: pathlib.Path) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    idx = KomIndex(kom_dir)
    print(f"Indexed {idx.archive_count} KOM archives ({len(idx.entries):,} entries)")

    provenance: list[dict] = []

    def load_with_prov(name: str) -> bytes:
        ent = idx.get_entry(name)
        if ent is None:
            raise FileNotFoundError(f"Asset not found in KOM index: {name}")
        raw = idx.read_bytes(name)
        assert raw is not None
        provenance.append({
            "name": ent.name,
            "kom": ent.kom_path.name,
            "size": len(raw),
            "sha256": sha256_bytes(raw),
        })
        return raw

    # 1. Build Elsword Swordman animated GLB (KSM + 6 skinned parts + rigid weapon + 7 field + 24 combat/skill KAC clips)
    ksm_raw = load_with_prov(ELSWORD_MOTION_FILE)
    ksm = parse_ksm(ksm_raw)
    print(f"Parsed {ELSWORD_MOTION_FILE}: {len(ksm.bones)} bones, {len(ksm.clips)} KAC clips ({[c.name for c in ksm.clips]})")

    combat_raw = load_with_prov(ELSWORD_COMBAT_MOTION_FILE)
    ksm_combat = parse_ksm(combat_raw)
    if [b.name for b in ksm_combat.bones] != [b.name for b in ksm.bones]:
        raise RuntimeError("Bone hierarchy mismatch between Motion_Elsword_Field.x and Motion_Elsword_SwordMan.x")
    combat_by_name = {c.name: c for c in ksm_combat.clips}
    selected_combat_clips = [combat_by_name[name] for name in ELSWORD_COMBAT_CLIPS if name in combat_by_name]
    print(f"Merged {ELSWORD_COMBAT_MOTION_FILE}: {len(selected_combat_clips)} combat/skill clips")

    # Replace Elsword's broken 0.033s 2-keyframe `Wait2` field stub with the real 1.000s 31-keyframe `Wait` loop
    real_wait = combat_by_name.get("Wait")
    if real_wait is not None:
        ksm = dataclasses.replace(
            ksm,
            clips=[
                dataclasses.replace(real_wait, name="Wait2") if c.name == "Wait2" else c
                for c in ksm.clips
            ],
        )

    # Extract authentic Bip01.x forward root-motion curves (cm vs seconds) before stripping horizontal root drift
    bip01_idx = next(b.index for b in ksm.bones if b.name == "Bip01")
    combat_root_motion: dict[str, dict] = {}
    for clip in selected_combat_clips:
        tps = clip.ticks_per_second if clip.ticks_per_second > 0 else 4800.0
        tr = next((t for t in clip.tracks if t.bone_index == bip01_idx), None)
        keys_x = []
        if tr and tr.trans_keys:
            x0 = tr.trans_keys[0][1][0]
            for tick, (tx, _ty, _tz) in tr.trans_keys:
                keys_x.append([round(tick / tps, 5), round(tx - x0, 3)])
        combat_root_motion[clip.name] = {
            "duration_seconds": round(clip.duration_seconds, 5),
            "root_motion_x": keys_x,
        }

    skin_parts = []
    for label, fname in ELSWORD_SKIN_PARTS:
        raw = load_with_prov(fname)
        meshes = parse_directx_x(raw)
        print(f"  Equipment {label:8s} ({fname}): {len(meshes)} mesh(es), {sum(len(m.positions) for m in meshes)} verts")
        skin_parts.append((label, meshes))

    weapon_parts = []
    for label, bone_name, fname in ELSWORD_WEAPON_PARTS:
        raw = load_with_prov(fname)
        meshes = parse_directx_x(raw)
        print(f"  Weapon    {label:8s} ({fname} -> {bone_name}): {len(meshes)} mesh(es), {sum(len(m.positions) for m in meshes)} verts")
        weapon_parts.append((label, bone_name, meshes))

    elsword_glb = export_skinned_character_glb(
        ksm=ksm,
        equipment_parts=skin_parts,
        weapon_parts=weapon_parts,
        tex_loader=idx.read_bytes,
        scale_factor=0.01,
        extra_clips=selected_combat_clips,
        strip_root_xz_clips={c.name for c in selected_combat_clips if c.name != "Wait"},
        loop_close_clips={"Wait", "Wait2"},
    )
    elsword_path = out_dir / "elsword_swordman.glb"
    elsword_path.write_bytes(elsword_glb)
    print(f"Wrote {elsword_path} ({len(elsword_glb):,} B)")

    combat_meta_bytes = (json.dumps({"clips": combat_root_motion}, indent=2) + "\n").encode("utf-8")
    combat_meta_path = out_dir / "elsword_combat_meta.json"
    combat_meta_path.write_bytes(combat_meta_bytes)
    print(f"Wrote {combat_meta_path} ({len(combat_root_motion)} combat clip root-motion curves)")

    # 2. Build Ruben Village static world GLB + LineMap JSON
    ruben_lua = script_dir / "World" / "NewVillage" / "ruben_village.lua"
    ruben_linemap_lua = script_dir / "World" / "NewVillage" / "ruben_village_Linemap.lua"
    world_mesh_specs = parse_ruben_world_lua(ruben_lua)
    world_entries = []
    skipped = []
    for mesh_name, is_alpha in world_mesh_specs:
        ent = idx.get_entry(mesh_name)
        if ent is None:
            skipped.append(mesh_name)
            continue
        raw = idx.read_bytes(mesh_name)
        if raw is None or not raw.startswith(b"xof "):
            skipped.append(mesh_name)
            continue
        try:
            meshes = parse_directx_x(raw)
            world_entries.append((mesh_name, meshes, is_alpha))
            provenance.append({
                "name": ent.name,
                "kom": ent.kom_path.name,
                "size": len(raw),
                "sha256": sha256_bytes(raw),
            })
        except Exception as exc:
            skipped.append(f"{mesh_name} ({exc})")

    print(f"Parsed Ruben Village: {len(world_entries)} world .Y meshes converted, {len(skipped)} skipped")
    ruben_glb = export_static_world_glb(world_entries, tex_loader=idx.read_bytes, scale_factor=0.01)
    ruben_path = out_dir / "ruben_village.glb"
    ruben_path.write_bytes(ruben_glb)
    print(f"Wrote {ruben_path} ({len(ruben_glb):,} B)")

    linemap = parse_linemap_lua(ruben_linemap_lua)
    linemap_bytes = (json.dumps(linemap, indent=2) + "\n").encode("utf-8")
    linemap_path = out_dir / "ruben_village.linemap.json"
    linemap_path.write_bytes(linemap_bytes)
    print(f"Wrote {linemap_path} ({len(linemap['segments'])} segments)")

    # 2b. Extract authentic Elsword UI sprites, icons, minimap, and Special Active cut-ins
    ui_manifest, ui_manifest_bytes = extract_ui_sprites(idx, out_dir, load_with_prov)
    print(f"Extracted {ui_manifest['sprite_count']} original Elsword UI sprites to {out_dir / 'ui'}")

    # 2c. Extract authentic 3D Elsword skill effect GLBs + voice/SFX audio (zero placeholder geometry)
    fx_manifest, fx_manifest_bytes = extract_skill_fx_and_sfx(idx, out_dir, load_with_prov, script_dir=script_dir)
    print(
        f"Extracted {fx_manifest['fx_count']} real 3D skill effect GLBs + "
        f"{fx_manifest['sfx_count']} authentic OGG skill audio clips"
    )

    # 2d. Extract complete authentic KOG New Skill Tree data, icons, previews, and UI chrome sprites
    st_manifest, st_manifest_bytes = extract_skill_tree_data_and_sprites(idx, script_dir, out_dir, load_with_prov)
    print(
        f"Extracted authentic Elsword Skill Tree: {st_manifest.get('skill_count', 0)} skills, "
        f"{st_manifest.get('icon_count', 0)} icons, {st_manifest.get('preview_count', 0)} screenshots, "
        f"{st_manifest.get('chrome_count', 0)} UI chrome sprites"
    )

    # 3. Write versioned, SHA-256 content-hashed manifest.json (Decision 04)
    manifest = {
        "schema_version": 1,
        "pipeline": "heav3ns-client/phase1-asset-pipeline",
        "world_scale": 0.01,
        "artifacts": {
            "elsword_swordman": {
                "path": "elsword_swordman.glb",
                "bytes": len(elsword_glb),
                "sha256": sha256_bytes(elsword_glb),
                "bones": len(ksm.bones),
                "animations": [
                    {"name": c.name, "duration_seconds": round(c.duration_seconds, 5), "tracks": len(c.tracks)}
                    for c in (list(ksm.clips) + selected_combat_clips)
                ],
            },
            "elsword_combat_meta": {
                "path": "elsword_combat_meta.json",
                "bytes": len(combat_meta_bytes),
                "sha256": sha256_bytes(combat_meta_bytes),
                "clip_count": len(combat_root_motion),
            },
            "ruben_village": {
                "path": "ruben_village.glb",
                "bytes": len(ruben_glb),
                "sha256": sha256_bytes(ruben_glb),
                "converted_meshes": len(world_entries),
                "skipped_meshes": skipped,
            },
            "ruben_village_linemap": {
                "path": "ruben_village.linemap.json",
                "bytes": len(linemap_bytes),
                "sha256": sha256_bytes(linemap_bytes),
                "segment_count": len(linemap["segments"]),
            },
            "ui_manifest": {
                "path": "ui_manifest.json",
                "bytes": len(ui_manifest_bytes),
                "sha256": sha256_bytes(ui_manifest_bytes),
                "sprite_count": ui_manifest["sprite_count"],
            },
            "fx_manifest": {
                "path": "fx_manifest.json",
                "bytes": len(fx_manifest_bytes),
                "sha256": sha256_bytes(fx_manifest_bytes),
                "fx_count": fx_manifest["fx_count"],
                "sfx_count": fx_manifest["sfx_count"],
            },
            "skill_tree_manifest": {
                "path": "skill_tree_manifest.json",
                "bytes": len(st_manifest_bytes),
                "sha256": sha256_bytes(st_manifest_bytes),
                "skill_count": st_manifest.get("skill_count", 0),
                "icon_count": st_manifest.get("icon_count", 0),
                "preview_count": st_manifest.get("preview_count", 0),
                "chrome_count": st_manifest.get("chrome_count", 0),
            },
        },
        "source_provenance_count": len(provenance),
        "source_provenance": provenance,
    }
    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {manifest_path} ({len(provenance)} source provenance records)")
    return manifest


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--kom-dir", type=pathlib.Path, default=pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data"))
    ap.add_argument("--script-dir", type=pathlib.Path, default=pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\Elsword\ClientScript"))
    ap.add_argument("--out-dir", type=pathlib.Path, default=pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets")
    args = ap.parse_args()
    build_assets(args.kom_dir, args.script_dir, args.out_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

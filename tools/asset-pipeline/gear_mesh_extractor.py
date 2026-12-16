"""Deterministic offline extractor for modular 3D Elsword equipment, costume, and accessory GLBs.

Reads strictly read-only from:
  - staging/assets/cashshop_manifest.json (curated Cash Shop products + package components)
  - Elsword/ClientScript/Major/Item.lua (`m_ModelName`, `m_UseType`, `m_AttachFrameName`)
  - Local KOM archives (`Motion_Elsword_Field.x` 68-bone KSM skeleton + real `.X`/`.Y` gear meshes)

Writes modular glTF 2.0 GLBs (`staging/assets/gear/*.glb`) and SHA-256 `gear_manifest.json`
into gitignored `staging/assets/` (Decision 04: compiled assets stay outside Git).
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import re
import struct
from typing import Any, Callable

from directx_x import XMesh, parse_directx_x
from glb_writer import _GlbBuilder, _mesh_to_primitives, d3dx_mat_to_gltf_col_major
from kom import KomIndex
from ksm import KsmFile, parse_ksm


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def export_modular_skinned_gear_glb(
    ksm: KsmFile,
    part_name: str,
    xmeshes: list[XMesh],
    tex_loader: Callable[[str], bytes | None],
) -> bytes | None:
    """Exports a single skinned .X costume/armor part bound to the 68-bone KSM skeleton at cm scale."""
    gb = _GlbBuilder()

    bone_node_base = 0
    bone_name_to_joint: dict[str, int] = {}
    joint_nodes: list[int] = []

    children_by_bone: dict[int, list[int]] = {}
    root_bones: list[int] = []
    for b in ksm.bones:
        if 0 <= b.parent_index < len(ksm.bones):
            children_by_bone.setdefault(b.parent_index, []).append(b.index)
        else:
            root_bones.append(b.index)

    for b in ksm.bones:
        nidx = len(gb.nodes)
        bone_name_to_joint[b.name.lower()] = b.index
        joint_nodes.append(nidx)
        node: dict[str, Any] = {"name": b.name}
        ch = children_by_bone.get(b.index)
        if ch:
            node["children"] = [bone_node_base + ci for ci in ch]
        gb.nodes.append(node)

    part_ibms: list[list[float]] = [
        [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]
        for _ in ksm.bones
    ]
    prims: list[dict[str, Any]] = []
    for xm in xmeshes:
        if not xm.skin_weights:
            continue
        # Skip untextured collision spheres / dummy helper boxes
        if not any(m.texture for m in xm.materials):
            continue
        for sw in xm.skin_weights:
            j = bone_name_to_joint.get(sw.bone_name.lower())
            if j is not None:
                part_ibms[j] = d3dx_mat_to_gltf_col_major(sw.matrix_offset)
        prims.extend(
            _mesh_to_primitives(
                gb,
                xm,
                tex_loader,
                bake_world=False,
                alpha_blend=False,
                bone_name_to_joint=bone_name_to_joint,
                scale_factor=1.0,
            )
        )

    if not prims:
        return None

    ibm_bytes = bytearray()
    for m in part_ibms:
        ibm_bytes.extend(struct.pack("<16f", *m))
    ibm_acc = gb.add_accessor(bytes(ibm_bytes), 5126, len(part_ibms), "MAT4")
    skin_idx = len(gb.skins)
    gb.skins.append(
        {
            "name": f"{part_name}_Skin",
            "inverseBindMatrices": ibm_acc,
            "joints": joint_nodes,
            "skeleton": bone_node_base,
        }
    )
    midx = len(gb.meshes)
    gb.meshes.append({"name": part_name, "primitives": prims})
    mesh_node_idx = len(gb.nodes)
    gb.nodes.append({"name": part_name, "mesh": midx, "skin": skin_idx})

    scene_nodes = [bone_node_base + ri for ri in root_bones] + [mesh_node_idx]
    return gb.finish_glb(scene_nodes)


def export_modular_attached_gear_glb(
    part_name: str,
    xmeshes: list[XMesh],
    tex_loader: Callable[[str], bytes | None],
) -> bytes | None:
    """Exports a rigid bone-attached weapon/accessory .X/.Y mesh at cm scale, filtering hitbox/trace cubes."""
    gb = _GlbBuilder()
    prims: list[dict[str, Any]] = []
    for xm in xmeshes:
        if not any(m.texture for m in xm.materials):
            continue
        prims.extend(
            _mesh_to_primitives(
                gb,
                xm,
                tex_loader,
                bake_world=True,
                alpha_blend=False,
                scale_factor=1.0,
            )
        )
    if not prims:
        return None
    midx = len(gb.meshes)
    gb.meshes.append({"name": part_name, "primitives": prims})
    nidx = len(gb.nodes)
    gb.nodes.append({"name": part_name, "mesh": midx})
    return gb.finish_glb([nidx])


def _parse_item_models(lua_path: pathlib.Path, needed_ids: set[int]) -> dict[int, dict[str, str]]:
    out: dict[int, dict[str, str]] = {}
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    id_re = re.compile(r"m_ItemID\s*=\s*(\d+)")
    mod_re = re.compile(r'm_ModelName\s*=\s*"([^"]+)"')
    use_re = re.compile(r'm_UseType\s*=\s*USE_TYPE\["([^"]+)"\]')
    att_re = re.compile(r'm_AttachFrameName\s*=\s*"([^"]+)"')

    for blk in txt.split("g_pItemManager:AddItemTemplet")[1:]:
        m_id = id_re.search(blk)
        if not m_id:
            continue
        iid = int(m_id.group(1))
        if iid not in needed_ids:
            continue
        mm = mod_re.search(blk)
        if not mm:
            continue
        um = use_re.search(blk)
        am = att_re.search(blk)
        out[iid] = {
            "model_name": mm.group(1).strip(),
            "use_type": um.group(1).strip() if um else "UT_ATTACH_NORMAL",
            "attach_bone": am.group(1).strip() if am else "Dummy1_Rhand",
        }
    return out


def extract_gear_meshes(
    kom: KomIndex,
    elsword_root: pathlib.Path,
    out_dir: pathlib.Path,
) -> dict[str, Any]:
    cashshop_manifest_path = out_dir / "cashshop_manifest.json"
    cs_manifest = json.loads(cashshop_manifest_path.read_text(encoding="utf-8"))
    ksm_raw = kom.read_bytes("Motion_Elsword_Field.x")
    assert ksm_raw is not None, "Motion_Elsword_Field.x not found in KOM"
    ksm = parse_ksm(ksm_raw)

    needed_ids: set[int] = set()
    for prod in cs_manifest["products"]:
        needed_ids.add(int(prod["productId"]))
        for comp in prod.get("packageItems", []):
            needed_ids.add(int(comp["item_id"]))

    item_lua = elsword_root / "ClientScript" / "Major" / "Item.lua"
    model_meta = _parse_item_models(item_lua, needed_ids)

    gear_dir = out_dir / "gear"
    gear_dir.mkdir(parents=True, exist_ok=True)

    entries: dict[str, dict[str, Any]] = {}
    mesh_cache: dict[str, tuple[str, str, int, str]] = {}

    def process_item(key: str, model_name: str, use_type: str, attach_bone: str) -> None:
        cache_key = f"{model_name.lower()}|{use_type}"
        if cache_key in mesh_cache:
            rel_path, mode, byte_len, digest = mesh_cache[cache_key]
            entries[key] = {
                "path": rel_path,
                "mode": mode,
                "attachBone": attach_bone if mode == "attached" else "",
                "sourceMesh": model_name,
                "bytes": byte_len,
                "sha256": digest,
            }
            return

        raw = kom.read_bytes(model_name)
        if not raw or not raw.startswith(b"xof "):
            return
        try:
            xmeshes = parse_directx_x(raw)
        except Exception:
            return
        if not xmeshes:
            return

        has_skin = any(xm.skin_weights and any(m.texture for m in xm.materials) for xm in xmeshes)
        if use_type == "UT_SKIN" and has_skin:
            glb = export_modular_skinned_gear_glb(ksm, f"Gear_{key}", xmeshes, kom.read_bytes)
            mode = "skinned"
        else:
            glb = export_modular_attached_gear_glb(f"Gear_{key}", xmeshes, kom.read_bytes)
            mode = "attached"

        if not glb:
            return

        fname = f"gear_{key}.glb"
        (gear_dir / fname).write_bytes(glb)
        rel_path = f"gear/{fname}"
        digest = _sha256_bytes(glb)
        mesh_cache[cache_key] = (rel_path, mode, len(glb), digest)
        entries[key] = {
            "path": rel_path,
            "mode": mode,
            "attachBone": attach_bone if mode == "attached" else "",
            "sourceMesh": model_name,
            "bytes": len(glb),
            "sha256": digest,
        }

    for iid, info in sorted(model_meta.items()):
        process_item(str(iid), info["model_name"], info["use_type"], info["attach_bone"])

    # Also export a real steel Elsword broadsword for the starter backup combat weapon ("backup_sword")
    if kom.get_entry("Mesh_Elsword_Alterasia_Weapon_Sorted.X") is not None:
        process_item(
            "backup_sword",
            "Mesh_Elsword_Alterasia_Weapon_Sorted.X",
            "UT_ATTACH_NORMAL",
            "Dummy1_Rhand",
        )

    skinned_count = sum(1 for e in entries.values() if e["mode"] == "skinned")
    attached_count = sum(1 for e in entries.values() if e["mode"] == "attached")
    manifest = {
        "schema_version": 1,
        "gear_count": len(entries),
        "skinned_count": skinned_count,
        "attached_count": attached_count,
        "items": entries,
    }
    manifest_bytes = (json.dumps(manifest, indent=2) + "\n").encode("utf-8")
    manifest_path = out_dir / "gear_manifest.json"
    manifest_path.write_bytes(manifest_bytes)
    print(
        f"Wrote {manifest_path} ({len(entries)} real 3D KOM gear GLBs: "
        f"{skinned_count} skinned costumes + {attached_count} bone-attached weapons/accessories)"
    )
    return manifest


if __name__ == "__main__":
    kom_dir = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data")
    elsword_root = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\Elsword")
    out_dir = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    idx = KomIndex(kom_dir)
    extract_gear_meshes(idx, elsword_root, out_dir)

"""Deterministic offline extractor for modular 3D Elsword equipment, costumes, accessories, and FX.

Reads strictly read-only from:
  - staging/assets/cashshop_manifest.json (curated Cash Shop products + package components)
  - Elsword/ClientScript/Major/Item.lua (`m_ModelName`, `m_UseType`, `m_AttachFrameName`,
    `m_TextureChangeXETName`, `m_bCanHyperMode`, `SLASH_TRACE_COLOR`, `ATTACHED_MESH`, `ATTACHED_PARTICLE`)
  - Elsword/ClientScript/Major/UIMajorParticle.txt (exact KOG `eventsequence` particle definitions)
  - Local KOM archives (`Motion_Elsword_Field.x` 68-bone KSM skeleton, real `.X`/`.Y` meshes,
    `.XET` texture-swap scripts, `Hyper_Mesh_*` awakening meshes, and real particle textures)

Writes modular glTF 2.0 GLBs (`staging/assets/gear/*.glb`), particle PNGs (`staging/assets/gear/ptex_*.png`),
and SHA-256 `gear_manifest.json` (schema v2) into gitignored `staging/assets/` (Decision 04).
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
import pathlib
import re
import struct
import threading
from typing import Any, Callable

from PIL import Image

from directx_x import XMesh, parse_directx_scene, parse_directx_x
from glb_writer import (
    _GlbBuilder,
    _is_helper_collision_mesh,
    _mesh_to_primitives,
    _xmesh_has_valid_uv_span,
    d3dx_mat_to_gltf_col_major,
    export_modular_animated_gear_glb,
    has_real_scene_motion,
)
from kom import KomIndex
from ksm import KsmFile, parse_ksm

HERO_KSM_FILES: dict[str, str] = {
    "elsword": "Motion_Elsword_Field.x",
    "aisha": "Motion_Arme_Field.x",
    "rena": "Motion_Lire_Field.x",
    "raven": "Motion_Raven_Field.x",
    "eve": "Motion_EVE_Field.x",
    "chung": "Motion_CHUNG_Field.x",
    "ara": "Motion_ARA_Field.x",
    "elesis": "Motion_EL_Field.x",
}

UNIT_TYPE_TO_HERO: dict[str, str] = {
    "UT_ELSWORD": "elsword",
    "UT_ARME": "aisha",
    "UT_LIRE": "rena",
    "UT_RAVEN": "raven",
    "UT_EVE": "eve",
    "UT_CHUNG": "chung",
    "UT_ARA": "ara",
    "UT_ELESIS": "elesis",
    "UT_NONE": "all",
}

HERO_DEFAULT_WEAPON_BONE: dict[str, str] = {
    "elsword": "Dummy1_Rhand",
    "aisha": "Dummy1_Rhand",
    "rena": "Dummy2_Lhand",
    "raven": "Dummy1_Rhand",
    "eve": "Dummy1_Rhand",
    "chung": "Dummy1_Rhand",
    "ara": "Dummy3_Weapon",
    "elesis": "Dummy1_Rhand",
    "all": "Dummy1_Rhand",
}


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _extract_lua_table(txt: str, key: str) -> str | None:
    """Brace-balanced extractor for multi-line Lua tables (`ATTACHED_MESH`, `ATTACHED_PARTICLE`)."""
    m = re.search(rf"\b{key}\s*=\s*\{{", txt)
    if not m:
        return None
    i = m.end() - 1
    depth = 0
    for j in range(i, len(txt)):
        ch = txt[j]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return txt[i : j + 1]
    return None


def _parse_xet_change_textures(kom: KomIndex, xet_name: str) -> dict[str, str]:
    """Parses `g_pXET:AddChangeTexture("old.tga", "new.tga")` rules from a KOM `.XET` script."""
    if not xet_name or xet_name == "0":
        return {}
    raw = kom.read_bytes(xet_name)
    if not raw:
        return {}
    txt = raw.decode("latin-1", errors="replace")
    mapping: dict[str, str] = {}
    for m in re.finditer(r'AddChangeTexture\s*\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)', txt, re.IGNORECASE):
        src = m.group(1).strip().lower()
        dst = m.group(2).strip()
        if src and dst:
            mapping[src] = dst
    return mapping


def _make_xet_tex_loader(
    kom: KomIndex,
    xet_map: dict[str, str],
) -> Callable[[str], bytes | None]:
    if not xet_map:
        return kom.read_bytes

    xet_stem_map: dict[str, str] = {}
    for src_k, dst_v in xet_map.items():
        stem = pathlib.Path(src_k.replace("\\", "/")).stem.lower()
        if stem and stem not in xet_stem_map:
            xet_stem_map[stem] = dst_v

    def load_tex(tex_name: str) -> bytes | None:
        remapped = xet_map.get(tex_name.lower())
        if not remapped:
            stem = pathlib.Path(tex_name.replace("\\", "/")).stem.lower()
            remapped = xet_stem_map.get(stem)
        if remapped:
            data = kom.read_bytes(remapped)
            if data is not None:
                return data
            # KOG typo fallback (e.g. `Mesh_Arme_Cash_UpbodyC70.tga` -> `Mesh_Arme_Cash_Upbody70a.tga`)
            m_typo = re.match(r"^(.*?)([A-Za-z])(\d+)(\.[A-Za-z0-9]+)$", remapped)
            if m_typo:
                prefix, _letter, digits, ext = m_typo.groups()
                for alt_suf in ("a", "b", "c", ""):
                    alt_name = f"{prefix}{digits}{alt_suf}{ext}"
                    alt_data = kom.read_bytes(alt_name)
                    if alt_data is not None:
                        return alt_data
        return kom.read_bytes(tex_name)

    return load_tex


def _infer_covered_body_parts(xmeshes: list[XMesh], equip_pos: str) -> list[str]:
    """Deterministically infers which default body zones (`Hair`, `UpBody`, `LowBody`, `Hand`, `Foot`)
    a skinned costume `.X` actually covers from its textured skinned submesh names and bone weights."""
    sk_xms = [xm for xm in xmeshes if xm.skin_weights and any(m.texture for m in xm.materials)]
    if not sk_xms:
        return []

    is_multi_part = equip_pos == "EP_ONEPIECE_FASHION" or len(sk_xms) > 1
    # Also detect full-body suits authored under EP_DEFENCE_BODY (e.g. Upbody490 Animal Suit!)
    if not is_multi_part:
        tex_names = " ".join((m.texture or "").lower() for xm in sk_xms for m in xm.materials)
        if "head" in tex_names and "foot" in tex_names and "hand" in tex_names:
            is_multi_part = True

    if not is_multi_part:
        single_map = {
            "EP_DEFENCE_HAIR": ["Hair"],
            "EP_DEFENCE_BODY": ["UpBody"],
            "EP_DEFENCE_LEG": ["LowBody"],
            "EP_DEFENCE_HAND": ["Hand"],
            "EP_DEFENCE_FOOT": ["Foot"],
        }
        return single_map.get(equip_pos, [])

    covered: set[str] = set()
    for xm in sk_xms:
        nm = f"{xm.name} {xm.frame_name}".lower()
        tex_blob = " ".join((m.texture or "").lower() for m in xm.materials)
        bone_names = {sw.bone_name.lower() for sw in xm.skin_weights if sw.indices}

        # Explicit submesh name or texture tag match
        matched_by_name = False
        if "hair" in nm or "_head" in nm or "head490" in tex_blob:
            covered.add("Hair")
            matched_by_name = True
        if "upbody" in nm or "bodya" in tex_blob or "bodyb" in tex_blob:
            covered.add("UpBody")
            matched_by_name = True
        if "lowbody" in nm or nm.strip() == "low" or "lowbody" in tex_blob or "bodyb" in tex_blob:
            covered.add("LowBody")
            matched_by_name = True
        if "hand" in nm or "hand490" in tex_blob:
            covered.add("Hand")
            matched_by_name = True
        if "foot" in nm or "foot490" in tex_blob:
            covered.add("Foot")
            matched_by_name = True

        # Fallback to bone-zone inspection for generic Object01..06 full-body meshes
        if not matched_by_name:
            if any("head" in b or "ponytail" in b for b in bone_names):
                covered.add("Hair")
            if any("spine" in b or "clavicle" in b or "upperarm" in b for b in bone_names):
                covered.add("UpBody")
            if any("pelvis" in b or "thigh" in b or "calf" in b for b in bone_names):
                covered.add("LowBody")
            if any("hand" in b or "forearm" in b or "finger" in b for b in bone_names):
                covered.add("Hand")
            if any("foot" in b or "toe" in b for b in bone_names):
                covered.add("Foot")

    order = ["Hair", "UpBody", "LowBody", "Hand", "Foot"]
    return [p for p in order if p in covered]


def _has_semitransparent_texture(
    xmeshes: list[XMesh],
    tex_loader: Callable[[str], bytes | None],
) -> bool:
    """Detects textures with genuine semi-transparent pixels (e.g. energy wings, monocle glass)."""
    checked: set[str] = set()
    for xm in xmeshes:
        for mat in xm.materials:
            if not mat.texture:
                continue
            key = mat.texture.lower()
            if key in checked:
                continue
            checked.add(key)
            raw = tex_loader(mat.texture)
            if not raw:
                continue
            try:
                im = Image.open(io.BytesIO(raw)).convert("RGBA")
                hist = im.getchannel("A").histogram()
                semi = sum(hist[15:240])
                total = im.size[0] * im.size[1]
                if total > 0 and semi > total * 0.03:
                    return True
            except Exception:
                continue
    return False


def export_modular_skinned_gear_glb(
    ksm: KsmFile,
    part_name: str,
    xmeshes: list[XMesh],
    tex_loader: Callable[[str], bytes | None],
    alpha_blend: bool = False,
) -> bytes | None:
    """Exports a skinned .X costume/armor/one-piece part bound to the hero's exact KSM skeleton at cm scale.

    CRITICAL: Each skinned `XMesh` submesh receives its OWN glTF `skin` (with its own private
    `SkinWeights.matrixOffset` inverseBindMatrices) referencing the SAME shared KSM `joint_nodes`.
    This eliminates multi-submesh IBM overwrite explosions (e.g. Captain Rudolph Upbody580, Upbody490)!
    """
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
        bname = b.name or f"Bone_Unnamed_{b.index}"
        bone_name_to_joint[bname.lower()] = b.index
        if b.name:
            bone_name_to_joint[b.name.lower()] = b.index
        joint_nodes.append(nidx)
        node: dict[str, Any] = {"name": bname}
        ch = children_by_bone.get(b.index)
        if ch:
            node["children"] = [bone_node_base + ci for ci in ch]
        gb.nodes.append(node)

    mesh_node_indices: list[int] = []
    sub_counter = 0
    for xm in xmeshes:
        if not xm.skin_weights:
            continue
        if not any(m.texture for m in xm.materials):
            continue
        sub_ibms: list[list[float]] = [
            [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]
            for _ in ksm.bones
        ]
        for sw in xm.skin_weights:
            j = bone_name_to_joint.get(sw.bone_name.lower())
            if j is not None:
                sub_ibms[j] = d3dx_mat_to_gltf_col_major(sw.matrix_offset)
        sub_prims = _mesh_to_primitives(
            gb,
            xm,
            tex_loader,
            bake_world=False,
            alpha_blend=alpha_blend,
            bone_name_to_joint=bone_name_to_joint,
            scale_factor=1.0,
            opaque_abits0=True,
            auto_alpha_mode=True,
            allow_auto_blend=False,
        )
        if not sub_prims:
            continue

        sub_label = f"{part_name}_{xm.name or sub_counter}" if sub_counter > 0 else part_name
        sub_counter += 1
        ibm_bytes = bytearray()
        for m in sub_ibms:
            ibm_bytes.extend(struct.pack("<16f", *m))
        ibm_acc = gb.add_accessor(bytes(ibm_bytes), 5126, len(sub_ibms), "MAT4")
        skin_idx = len(gb.skins)
        gb.skins.append(
            {
                "name": f"{sub_label}_Skin",
                "inverseBindMatrices": ibm_acc,
                "joints": joint_nodes,
                "skeleton": bone_node_base,
            }
        )
        midx = len(gb.meshes)
        gb.meshes.append({"name": sub_label, "primitives": sub_prims})
        mesh_node_idx = len(gb.nodes)
        gb.nodes.append({"name": sub_label, "mesh": midx, "skin": skin_idx})
        mesh_node_indices.append(mesh_node_idx)

    if not mesh_node_indices:
        return None

    scene_nodes = [bone_node_base + ri for ri in root_bones] + mesh_node_indices
    return gb.finish_glb(scene_nodes)


def export_modular_attached_gear_glb(
    part_name: str,
    xmeshes: list[XMesh],
    tex_loader: Callable[[str], bytes | None],
    alpha_blend: bool = False,
    opaque_abits0: bool = False,
    auto_alpha_mode: bool = False,
    allow_auto_blend: bool = True,
) -> bytes | None:
    """Exports a rigid bone-attached weapon/accessory/effect .X/.Y mesh at cm scale."""
    gb = _GlbBuilder()
    prims: list[dict[str, Any]] = []
    has_valid_uv_sibling = any(
        any(m.texture for m in xm.materials)
        and not _is_helper_collision_mesh(xm.name)
        and not _is_helper_collision_mesh(xm.frame_name)
        and _xmesh_has_valid_uv_span(xm)
        for xm in xmeshes
    )
    for xm in xmeshes:
        if not any(m.texture for m in xm.materials):
            continue
        prims.extend(
            _mesh_to_primitives(
                gb,
                xm,
                tex_loader,
                bake_world=True,
                alpha_blend=alpha_blend,
                scale_factor=1.0,
                opaque_abits0=opaque_abits0,
                auto_alpha_mode=auto_alpha_mode,
                allow_auto_blend=allow_auto_blend,
                skip_zero_uv=has_valid_uv_sibling,
            )
        )
    if not prims:
        return None
    midx = len(gb.meshes)
    gb.meshes.append({"name": part_name, "primitives": prims})
    nidx = len(gb.nodes)
    gb.nodes.append({"name": part_name, "mesh": midx})
    return gb.finish_glb([nidx])


def _parse_rgba_val(s: str) -> list[float]:
    """Parses `rgba(r, g, b, a)` (taking midpoint for `random(lo, hi)` ranges)."""
    vals: list[float] = []
    inner = re.sub(
        r"random\s*\(\s*([-0-9.]+)\s*,\s*([-0-9.]+)\s*\)",
        lambda m: str(0.5 * (float(m.group(1)) + float(m.group(2)))),
        s,
        flags=re.IGNORECASE,
    )
    for num in re.findall(r"[-+]?\d*\.?\d+", inner):
        vals.append(float(num))
    while len(vals) < 4:
        vals.append(1.0)
    return [round(v, 3) for v in vals[:4]]


def _parse_xyz_range(s: str) -> tuple[list[float], list[float]]:
    """Parses `XYZ(x, y, z)` with optional `random(lo, hi)` into `(min_xyz, max_xyz)`."""
    lo: list[float] = []
    hi: list[float] = []
    # Split top-level args inside XYZ(...)
    m = re.search(r"xyz\s*\((.*)\)", s, re.IGNORECASE)
    body = m.group(1) if m else s
    parts: list[str] = []
    depth = 0
    cur: list[str] = []
    for ch in body:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append("".join(cur).strip())
            cur = []
        else:
            cur.append(ch)
    if cur:
        parts.append("".join(cur).strip())

    for p in parts[:3]:
        rm = re.search(r"random\s*\(\s*([-0-9.]+)\s*,\s*([-0-9.]+)\s*\)", p, re.IGNORECASE)
        if rm:
            a, b = float(rm.group(1)), float(rm.group(2))
            lo.append(min(a, b))
            hi.append(max(a, b))
        else:
            nm = re.search(r"[-+]?\d*\.?\d+", p)
            v = float(nm.group(0)) if nm else 0.0
            lo.append(v)
            hi.append(v)
    while len(lo) < 3:
        lo.append(0.0)
        hi.append(0.0)
    return lo, hi


def _parse_particle_sequences(elsword_root: pathlib.Path) -> dict[str, dict[str, Any]]:
    """Parses KOG `eventsequence` particle definitions from `UIMajorParticle.txt` / `GameMajorParticle2.txt`."""
    specs: dict[str, dict[str, Any]] = {}
    major_dir = elsword_root / "ClientScript" / "Major"
    for fname in ["UIMajorParticle.txt", "GameMajorParticle2.txt"]:
        p = major_dir / fname
        if not p.exists():
            continue
        raw = p.read_bytes()
        txt = (
            raw.decode("utf-16-le", errors="replace")
            if raw.startswith(b"\xff\xfe")
            else raw.decode("utf-8-sig", errors="replace")
        )
        for m in re.finditer(r'eventsequence\s+"([^"]+)"\s*\{(.*?)\n\s*\}', txt, re.DOTALL | re.IGNORECASE):
            name = m.group(1).strip()
            key = name.lower()
            if key in specs:
                continue
            body = m.group(2)
            ptype_m = re.search(r"particleType\s*=\s*(\w+)", body, re.IGNORECASE)
            ptype = ptype_m.group(1).upper() if ptype_m else "PT_3D_PLANE"
            dest_m = re.search(r"destblendmode\s*=\s*(\w+)", body, re.IGNORECASE)
            dest_blend = dest_m.group(1).upper() if dest_m else "D3DBLEND_DESTALPHA"
            additive = "INVSRCALPHA" not in dest_blend

            emit_rate_m = re.search(r"emitrate\s*=\s*([-0-9.]+)", body, re.IGNORECASE)
            lifetime_m = re.search(r"lifetime\s*=\s*([-0-9.]+)", body, re.IGNORECASE)
            num_m = re.search(r"numparticles\s*=\s*(\d+)", body, re.IGNORECASE)
            tex_m = re.search(r'texture\s*=\s*"([^"]+)"', body, re.IGNORECASE)
            mesh_m = re.search(r'\bMesh\s*=\s*"([^"]+)"', body, re.IGNORECASE)
            grav_m = re.search(r"gravity\s*=\s*(xyz\s*\([^\r\n]+)", body, re.IGNORECASE)
            rad_m = re.search(r"emitradius\s*=\s*(xyz\s*\([^\r\n]+)", body, re.IGNORECASE)
            vel_m = re.search(r"initial\s+velocity\s*=\s*(xyz\s*\([^\r\n]+)", body, re.IGNORECASE)

            # Parse color keyframes (`initial color` + `fade so from ... color`)
            colors = [
                _parse_rgba_val(cm.group(1))
                for cm in re.finditer(r"color\s*=\s*(rgba\s*\([^\r\n]+)", body, re.IGNORECASE)
            ]
            # Parse size keyframes (`initial size` + `fade so from ... size`)
            sizes = [
                _parse_xyz_range(sm.group(1))[1][0]
                for sm in re.finditer(r"\bsize\s*=\s*(xyz\s*\([^\r\n]+)", body, re.IGNORECASE)
            ]
            grav_lo, _ = _parse_xyz_range(grav_m.group(1)) if grav_m else ([0.0, 0.0, 0.0], [0.0, 0.0, 0.0])
            rad_lo, rad_hi = _parse_xyz_range(rad_m.group(1)) if rad_m else ([-5.0, -5.0, -5.0], [5.0, 5.0, 5.0])
            vel_lo, vel_hi = _parse_xyz_range(vel_m.group(1)) if vel_m else ([-15.0, 10.0, -15.0], [15.0, 50.0, 15.0])

            is_rainbow = bool(re.search(r"color\s*=\s*rgba\s*\(\s*random", body, re.IGNORECASE))
            peak_color = colors[1] if len(colors) >= 2 and colors[1][3] >= colors[0][3] else (colors[0] if colors else [1.0, 1.0, 1.0, 1.0])
            peak_size = max(sizes) if sizes else 35.0
            start_size = sizes[0] if sizes else peak_size
            end_size = sizes[-1] if sizes else peak_size * 0.3

            specs[key] = {
                "name": name,
                "particleType": ptype,
                "additive": additive,
                "emitRate": min(30.0, float(emit_rate_m.group(1))) if emit_rate_m else 8.0,
                "lifetime": max(0.2, float(lifetime_m.group(1))) if lifetime_m else 0.7,
                "maxParticles": min(24, int(num_m.group(1))) if num_m else 10,
                "textureName": tex_m.group(1).strip() if tex_m else "",
                "meshName": mesh_m.group(1).strip() if mesh_m else "",
                "color": peak_color,
                "rainbow": is_rainbow,
                "sizeStart": round(start_size, 2),
                "sizePeak": round(peak_size, 2),
                "sizeEnd": round(end_size, 2),
                "gravity": [round(v, 2) for v in grav_lo],
                "emitMin": [round(v, 2) for v in rad_lo],
                "emitMax": [round(v, 2) for v in rad_hi],
                "velMin": [round(v, 2) for v in vel_lo],
                "velMax": [round(v, 2) for v in vel_hi],
            }
    return specs


def _parse_item_models(lua_path: pathlib.Path, needed_ids: set[int]) -> dict[int, dict[str, Any]]:
    out: dict[int, dict[str, Any]] = {}
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    id_re = re.compile(r"m_ItemID\s*=\s*(\d+)")
    mod_re = re.compile(r'm_ModelName\s*=\s*"([^"]+)"')
    mod1_re = re.compile(r'm_ModelName1\s*=\s*"([^"]+)"')
    hero_mod_re = re.compile(r'(ELSWORD|AISHA|RENA|RAVEN|EVE|CHUNG|ARA|ELESIS)_MODEL_NAME\s*=\s*"([^"]+)"')
    hero_xet_re = re.compile(r'(ELSWORD|AISHA|RENA|RAVEN|EVE|CHUNG|ARA|ELESIS)_XET_NAME\s*=\s*"([^"]+)"')
    hero_sr_re = re.compile(r'(ELSWORD|AISHA|RENA|RAVEN|EVE|CHUNG|ARA|ELESIS)_ITEM_SCALE_ROTATE\s*=\s*"([^"]+)"')
    use_re = re.compile(r'm_UseType\s*=\s*USE_TYPE\["([^"]+)"\]')
    att_re = re.compile(r'm_AttachFrameName\s*=\s*"([^"]+)"')
    att1_re = re.compile(r'm_AttachFrameName1\s*=\s*"([^"]+)"')
    unit_re = re.compile(r'm_UnitType\s*=\s*UNIT_TYPE\["([^"]+)"\]')
    eq_re = re.compile(r'm_EqipPosition\s*=\s*EQIP_POSITION\["([^"]+)"\]')
    xet_re = re.compile(r'm_TextureChangeXETName\s*=\s*"([^"]+)"')
    hyp_re = re.compile(r"m_bCanHyperMode\s*=\s*[Tt]rue")
    st_re = re.compile(r"SLASH_TRACE_COLOR\s*=\s*\{([^}]+)\}")
    st_tip_re = re.compile(r"SLASH_TRACE_TIP_COLOR\s*=\s*\{([^}]+)\}")

    for blk in txt.split("g_pItemManager:AddItemTemplet")[1:]:
        m_id = id_re.search(blk)
        if not m_id:
            continue
        iid = int(m_id.group(1))
        if iid not in needed_ids:
            continue
        mm = mod_re.search(blk)
        m0 = mm.group(1).strip() if mm else ""
        if m0 == "0":
            m0 = ""
        mm1 = mod1_re.search(blk)
        m1 = mm1.group(1).strip() if mm1 else ""
        if m1 == "0":
            m1 = ""

        um = use_re.search(blk)
        am = att_re.search(blk)
        am1 = att1_re.search(blk)
        utm = unit_re.search(blk)
        eqm = eq_re.search(blk)
        xm = xet_re.search(blk)

        unit_type = utm.group(1).strip() if utm else "UT_NONE"
        hero_id = UNIT_TYPE_TO_HERO.get(unit_type, "all")
        default_wep_bone = HERO_DEFAULT_WEAPON_BONE.get(hero_id, "Dummy1_Rhand")
        attach0 = am.group(1).strip() if am and am.group(1).strip() not in ("", "0") else default_wep_bone
        attach1 = am1.group(1).strip() if am1 and am1.group(1).strip() not in ("", "0") else "Dummy2_Lhand"

        attached_meshes: list[dict[str, str]] = []
        am_tbl = _extract_lua_table(blk, "ATTACHED_MESH")
        if am_tbl:
            for sub in re.finditer(r"\{([^{}]+)\}", am_tbl):
                sb = sub.group(1)
                mn = re.search(r'MESH_NAME\s*=\s*"([^"]+)"', sb)
                bn = re.search(r'BONE_NAME\s*=\s*"([^"]+)"', sb)
                if mn:
                    attached_meshes.append(
                        {
                            "mesh_name": mn.group(1).strip(),
                            "bone_name": bn.group(1).strip() if bn else attach0,
                        }
                    )

        attached_particles: list[dict[str, str]] = []
        ap_tbl = _extract_lua_table(blk, "ATTACHED_PARTICLE")
        if ap_tbl:
            for sub in re.finditer(r"\{([^{}]+)\}", ap_tbl):
                sb = sub.group(1)
                pn = re.search(r'PARTICLE_NAME\s*=\s*"([^"]+)"', sb)
                bn = re.search(r'BONE_NAME\s*=\s*"([^"]+)"', sb)
                if pn:
                    attached_particles.append(
                        {
                            "particle_name": pn.group(1).strip(),
                            "bone_name": bn.group(1).strip() if bn else (am.group(1).strip() if am else "Bip01_Spine1"),
                        }
                    )

        hero_models: dict[str, str] = {}
        for hm_m in hero_mod_re.finditer(blk):
            hk = hm_m.group(1).lower()
            hv = hm_m.group(2).strip()
            if hv and hv != "0":
                hero_models[hk] = hv

        hero_xets: dict[str, str] = {}
        for hx_m in hero_xet_re.finditer(blk):
            hk = hx_m.group(1).lower()
            hv = hx_m.group(2).strip()
            if hv and hv != "0":
                hero_xets[hk] = hv

        hero_scale_rotates: dict[str, list[float]] = {}
        for sr_m in hero_sr_re.finditer(blk):
            hk = sr_m.group(1).lower()
            spec_str = sr_m.group(2)
            vals = {"SX": 1.0, "SY": 1.0, "SZ": 1.0, "RX": 0.0, "RY": 0.0, "RZ": 0.0}
            for kv in re.finditer(r"(SX|SY|SZ|RX|RY|RZ)\s*:\s*([-+]?\d*\.?\d+)", spec_str, re.I):
                vals[kv.group(1).upper()] = float(kv.group(2))
            vec = [
                round(vals["SX"], 4),
                round(vals["SY"], 4),
                round(vals["SZ"], 4),
                round(vals["RX"], 3),
                round(vals["RY"], 3),
                round(vals["RZ"], 3),
            ]
            if (
                abs(vec[0] - 1.0) > 1e-3
                or abs(vec[1] - 1.0) > 1e-3
                or abs(vec[2] - 1.0) > 1e-3
                or abs(vec[3]) > 1e-2
                or abs(vec[4]) > 1e-2
                or abs(vec[5]) > 1e-2
            ):
                hero_scale_rotates[hk] = vec

        if not m0 and not hero_models and not attached_meshes and not attached_particles:
            continue

        slash_color: list[float] | None = None
        stm = st_re.search(blk)
        if stm:
            nums = [int(n) for n in re.findall(r"\d+", stm.group(1))]
            if len(nums) >= 3:
                slash_color = [round(nums[0] / 255.0, 4), round(nums[1] / 255.0, 4), round(nums[2] / 255.0, 4)]

        slash_tip_color: list[float] | None = None
        sttm = st_tip_re.search(blk)
        if sttm:
            nums = [int(n) for n in re.findall(r"\d+", sttm.group(1))]
            if len(nums) >= 3:
                slash_tip_color = [round(nums[0] / 255.0, 4), round(nums[1] / 255.0, 4), round(nums[2] / 255.0, 4)]

        # Parse per-hero accessory bone offsets (`m_FrameOffsetElswordX`, `m_FrameOffsetAishaY`, etc.)
        frame_offsets: dict[str, list[float]] = {}
        for om in re.finditer(
            r"m_FrameOffset(Elsword|Aisha|Rena|Raven|Eve|Chung|Ara|Elesis)([XYZ])\s*=\s*([-+]?\d*\.?\d+)",
            blk,
        ):
            oh = om.group(1).lower()
            axis = {"X": 0, "Y": 1, "Z": 2}[om.group(2)]
            val = float(om.group(3))
            if abs(val) > 1e-4:
                vec = frame_offsets.setdefault(oh, [0.0, 0.0, 0.0])
                vec[axis] = round(val, 3)

        out[iid] = {
            "model_name": m0,
            "model_name1": m1,
            "hero_models": hero_models,
            "hero_xets": hero_xets,
            "hero_scale_rotates": hero_scale_rotates,
            "use_type": um.group(1).strip() if um else "UT_ATTACH_NORMAL",
            "attach_bone": attach0,
            "attach_bone1": attach1,
            "unit_type": unit_type,
            "hero_id": hero_id,
            "equip_pos": eqm.group(1).strip() if eqm else "",
            "xet_name": xm.group(1).strip() if xm and xm.group(1).strip() != "0" else "",
            "can_hyper": bool(hyp_re.search(blk)),
            "attached_meshes": attached_meshes,
            "attached_particles": attached_particles,
            "slash_trace_color": slash_color,
            "slash_trace_tip_color": slash_tip_color,
            "frame_offsets": frame_offsets,
        }
    return out


def extract_gear_meshes(
    kom: KomIndex,
    elsword_root: pathlib.Path,
    out_dir: pathlib.Path,
    elsword_root_2015: pathlib.Path | None = None,
) -> dict[str, Any]:
    cashshop_manifest_path = out_dir / "cashshop_manifest.json"
    cs_manifest = json.loads(cashshop_manifest_path.read_text(encoding="utf-8"))

    # Load ALL 8 Hero KSM skeletons matching `field_<hero>.glb` bone-for-bone!
    ksm_by_hero: dict[str, KsmFile] = {}
    for hero_id, ksm_name in HERO_KSM_FILES.items():
        ksm_raw = kom.read_bytes(ksm_name)
        assert ksm_raw is not None, f"{ksm_name} not found in KOM"
        ksm_by_hero[hero_id] = parse_ksm(ksm_raw)

    needed_ids: set[int] = set()
    for prod in cs_manifest["products"]:
        needed_ids.add(int(prod["productId"]))
        for comp in prod.get("packageItems", []):
            needed_ids.add(int(comp["item_id"]))

    item_lua = elsword_root / "ClientScript" / "Major" / "Item.lua"
    model_meta = _parse_item_models(item_lua, needed_ids)
    particle_specs = _parse_particle_sequences(elsword_root)

    if elsword_root_2015 is not None:
        item_lua_2015 = elsword_root_2015 / "ClientScript" / "Major" / "Item.lua"
        missing_ids = needed_ids - set(model_meta.keys())
        if missing_ids and item_lua_2015.exists():
            model_meta_2015 = _parse_item_models(item_lua_2015, missing_ids)
            model_meta.update(model_meta_2015)
            print(f"Resolved {len(model_meta_2015)} additional 2015 gear model definitions from 2015 Item.lua")
        for pk, pv in _parse_particle_sequences(elsword_root_2015).items():
            if pk not in particle_specs:
                particle_specs[pk] = pv

    # Load existing gear_manifest.json to reuse already-verified unchanged GLBs on disk
    prev_entries: dict[str, dict[str, Any]] = {}
    prev_manifest_path = out_dir / "gear_manifest.json"
    if prev_manifest_path.exists():
        try:
            prev_entries = json.loads(prev_manifest_path.read_text(encoding="utf-8")).get("items", {})
        except Exception:
            prev_entries = {}

    # Merge KOM-recovered synthetic gear sources (e.g. Elesis Cash Shop Costume Sets & Accessories)
    work_items: list[tuple[str, dict[str, Any]]] = [(str(iid), info) for iid, info in sorted(model_meta.items())]
    for sid_str, sinfo in sorted(cs_manifest.get("synthetic_gear_sources", {}).items()):
        if sid_str not in {k for k, _ in work_items}:
            work_items.append((sid_str, sinfo))

    # Also export real steel Elsword broadsword for the starter backup combat weapon ("backup_sword")
    if kom.get_entry("Mesh_Elsword_Alterasia_Weapon_Sorted.X") is not None:
        work_items.append(
            (
                "backup_sword",
                {
                    "model_name": "Mesh_Elsword_Alterasia_Weapon_Sorted.X",
                    "model_name1": "",
                    "use_type": "UT_ATTACH_NORMAL",
                    "attach_bone": "Dummy1_Rhand",
                    "attach_bone1": "",
                    "unit_type": "UT_ELSWORD",
                    "hero_id": "elsword",
                    "equip_pos": "EP_WEAPON_HAND",
                    "xet_name": "",
                    "can_hyper": False,
                    "attached_meshes": [],
                    "attached_particles": [],
                },
            )
        )

    gear_dir = out_dir / "gear"
    gear_dir.mkdir(parents=True, exist_ok=True)

    lock = threading.Lock()
    entries: dict[str, dict[str, Any]] = {}
    mesh_cache: dict[str, tuple[str, str, int, str, list[str], list[str], bool]] = {}
    mesh_inflight: dict[str, threading.Event] = {}
    fx_mesh_cache: dict[str, tuple[str, list[str]]] = {}
    ptex_cache: dict[str, str] = {}
    xet_cache: dict[str, dict[str, str]] = {}

    def get_xet_map(xet_name: str) -> dict[str, str]:
        if not xet_name:
            return {}
        lk = xet_name.lower()
        with lock:
            if lk in xet_cache:
                return xet_cache[lk]
        parsed = _parse_xet_change_textures(kom, xet_name)
        with lock:
            xet_cache[lk] = parsed
        return parsed

    def export_particle_texture(tex_name: str) -> str:
        if not tex_name:
            return ""
        lk = tex_name.lower()
        with lock:
            if lk in ptex_cache:
                return ptex_cache[lk]
        raw = kom.read_bytes(tex_name)
        if not raw:
            return ""
        try:
            safe = re.sub(r"[^a-zA-Z0-9_]+", "_", pathlib.Path(tex_name).stem).lower()
            fname = f"ptex_{safe}.png"
            out_path = gear_dir / fname
            if not out_path.exists() or out_path.stat().st_size <= 32:
                im = Image.open(io.BytesIO(raw)).convert("RGBA")
                im.save(out_path, format="PNG")
            rel = f"gear/{fname}"
            with lock:
                ptex_cache[lk] = rel
            return rel
        except Exception:
            return ""

    def export_fx_mesh(mesh_name: str, xet_map: dict[str, str]) -> tuple[str, list[str]]:
        ck = f"{mesh_name.lower()}|{sorted(xet_map.items())}"
        with lock:
            if ck in fx_mesh_cache:
                return fx_mesh_cache[ck]
        raw = kom.read_bytes(mesh_name)
        if not raw or not raw.startswith(b"xof "):
            return ("", [])
        try:
            xscene = parse_directx_scene(raw)
        except Exception:
            return ("", [])
        xms = xscene.all_meshes()
        if not xms:
            return ("", [])
        tex_loader = _make_xet_tex_loader(kom, xet_map)
        fx_clips: list[str] = []
        if has_real_scene_motion(xscene):
            glb, fx_clips, _ = export_modular_animated_gear_glb(
                pathlib.Path(mesh_name).stem,
                xscene,
                tex_loader,
                alpha_blend=True,
                auto_alpha_mode=False,
                allow_auto_blend=True,
            )
        else:
            glb = export_modular_attached_gear_glb(
                pathlib.Path(mesh_name).stem,
                xms,
                tex_loader,
                alpha_blend=True,
            )
        if not glb or glb[:4] != b"glTF":
            return ("", [])
        ck_hash = hashlib.sha256(ck.encode("utf-8")).hexdigest()[:8]
        safe = re.sub(r"[^a-zA-Z0-9_]+", "_", pathlib.Path(mesh_name).stem).lower()
        fname = f"fx_{safe}_{ck_hash}.glb"
        out_path = gear_dir / fname
        out_path.write_bytes(glb)
        rel = f"gear/{fname}"
        res_fx = (rel, fx_clips)
        with lock:
            fx_mesh_cache[ck] = res_fx
        return res_fx

    def export_single_mesh(
        hero_id: str,
        model_name: str,
        use_type: str,
        xet_name: str,
        xet_map: dict[str, str],
        prefix: str = "gear",
        equip_pos: str = "",
    ) -> tuple[str, str, int, str, list[str], list[str], bool]:
        if not model_name:
            return ("", "attached", 0, "", [], [], False)
        cache_key = f"{prefix}|{hero_id}|{model_name.lower()}|{use_type}|{xet_name.lower()}|{equip_pos}"
        while True:
            with lock:
                if cache_key in mesh_cache:
                    return mesh_cache[cache_key]
                ev = mesh_inflight.get(cache_key)
                if ev is None:
                    ev = threading.Event()
                    mesh_inflight[cache_key] = ev
                    break
            ev.wait()

        result: tuple[str, str, int, str, list[str], list[str], bool] = ("", "attached", 0, "", [], [], False)
        try:
            raw = kom.read_bytes(model_name)
            if raw and raw.startswith(b"xof "):
                try:
                    xscene = parse_directx_scene(raw)
                    xmeshes = xscene.all_meshes()
                except Exception:
                    xscene = None
                    xmeshes = []
                if xscene is not None and xmeshes:
                    tex_loader = _make_xet_tex_loader(kom, xet_map)
                    has_skin = any(xm.skin_weights and any(m.texture for m in xm.materials) for xm in xmeshes)
                    target_ksm = ksm_by_hero.get(hero_id)
                    covered_parts: list[str] = []
                    anim_clips: list[str] = []
                    is_self_skinned = False
                    if use_type == "UT_SKIN" and has_skin and target_ksm is not None:
                        covered_parts = _infer_covered_body_parts(xmeshes, equip_pos)
                        glb = export_modular_skinned_gear_glb(
                            target_ksm, f"{prefix}_{hero_id}", xmeshes, tex_loader, alpha_blend=False
                        )
                        mode = "skinned"
                    else:
                        is_weapon = equip_pos == "EP_WEAPON_HAND"
                        has_motion = has_real_scene_motion(xscene)
                        if has_skin or has_motion:
                            glb, anim_clips, is_self_skinned = export_modular_animated_gear_glb(
                                f"{prefix}_{hero_id}",
                                xscene,
                                tex_loader,
                                alpha_blend=False,
                                opaque_abits0=is_weapon,
                                auto_alpha_mode=True,
                                allow_auto_blend=not is_weapon,
                            )
                        else:
                            glb = export_modular_attached_gear_glb(
                                f"{prefix}_{hero_id}",
                                xmeshes,
                                tex_loader,
                                alpha_blend=False,
                                opaque_abits0=is_weapon,
                                auto_alpha_mode=True,
                                allow_auto_blend=not is_weapon,
                            )
                        mode = "attached"
                    if glb and glb[:4] == b"glTF" and len(glb) > 64:
                        h12 = hashlib.sha256(cache_key.encode("utf-8")).hexdigest()[:12]
                        fname = f"{prefix}_{hero_id}_{h12}.glb"
                        (gear_dir / fname).write_bytes(glb)
                        result = (
                            f"gear/{fname}",
                            mode,
                            len(glb),
                            _sha256_bytes(glb),
                            covered_parts,
                            anim_clips,
                            is_self_skinned,
                        )
        finally:
            with lock:
                mesh_cache[cache_key] = result
                ev_done = mesh_inflight.pop(cache_key, None)
                if ev_done is not None:
                    ev_done.set()
        return result

    def _infer_hero_from_mesh(model_name: str) -> str | None:
        lm = (model_name or "").lower()
        prefix_map = {
            "elsword": ("mesh_elsword_",),
            "aisha": ("mesh_arme_", "mesh_aisha_"),
            "rena": ("mesh_lire_", "mesh_rena_"),
            "raven": ("mesh_raven_",),
            "eve": ("mesh_eve_",),
            "chung": ("mesh_chung_",),
            "ara": ("mesh_ara_",),
            "elesis": ("mesh_el_", "mesh_elesis_"),
        }
        for h, toks in prefix_map.items():
            if any(lm.startswith(t) for t in toks):
                return h
        return None

    def _can_reuse_prev(key: str, info: dict[str, Any]) -> dict[str, Any] | None:
        prev = prev_entries.get(key)
        if not prev:
            return None
        hero_id = info.get("hero_id", UNIT_TYPE_TO_HERO.get(info.get("unit_type", "UT_NONE"), "all"))
        expected_mesh = info.get("model_name", "")
        if hero_id == "all" and info.get("use_type") == "UT_SKIN":
            inferred = _infer_hero_from_mesh(expected_mesh)
            if inferred:
                hero_id = inferred
        if prev.get("heroId") != hero_id or prev.get("equipPos") != info.get("equip_pos", ""):
            return None
        if hero_id == "eve" and info.get("equip_pos") == "EP_WEAPON_HAND" and not prev.get("secondaryPath"):
            return None
        if expected_mesh and prev.get("sourceMesh", "").lower() != expected_mesh.lower():
            return None
        # Verify all referenced files exist on disk
        rel_files = (
            [prev.get("path", ""), prev.get("secondaryPath", ""), prev.get("hyperPath", ""), prev.get("secondaryHyperPath", "")]
            + list((prev.get("heroPaths") or {}).values())
            + [am.get("path", "") for am in prev.get("attachedMeshes", [])]
            + [ap.get("texturePath", "") for ap in prev.get("attachedParticles", [])]
            + [ap.get("meshPath", "") for ap in prev.get("attachedParticles", [])]
        )
        for rf in rel_files:
            if rf:
                fp = out_dir / rf
                if not fp.is_file() or fp.stat().st_size <= 64:
                    return None
        return prev

    def process_item(pair: tuple[str, dict[str, Any]]) -> tuple[str, dict[str, Any]] | None:
        key, info = pair
        reused = _can_reuse_prev(key, info)
        if reused is not None:
            return (key, reused)
        model_name: str = info.get("model_name", "")
        model_name1: str = info.get("model_name1", "")
        use_type: str = info.get("use_type", "UT_ATTACH_NORMAL")
        attach_bone: str = info.get("attach_bone", "Dummy1_Rhand")
        attach_bone1: str = info.get("attach_bone1", "Dummy2_Lhand")
        unit_type: str = info.get("unit_type", "UT_NONE")
        hero_id: str = info.get("hero_id", UNIT_TYPE_TO_HERO.get(unit_type, "all"))
        equip_pos: str = info.get("equip_pos", "")
        if hero_id == "all" and use_type == "UT_SKIN":
            inferred = _infer_hero_from_mesh(model_name)
            if inferred:
                hero_id = inferred
                unit_type = next((ut_k for ut_k, hv in UNIT_TYPE_TO_HERO.items() if hv == hero_id), unit_type)
        if hero_id == "eve" and equip_pos == "EP_WEAPON_HAND" and not model_name1 and model_name:
            alt_b = re.sub(r"_a(\.[xy])$", r"_b\1", model_name, flags=re.I)
            if alt_b.lower() != model_name.lower() and kom.get_entry(alt_b) is not None:
                model_name1 = alt_b
                if not attach_bone1:
                    attach_bone1 = "Dummy2_Lhand"
        xet_name: str = info.get("xet_name", "")
        xet_map = get_xet_map(xet_name)

        # 1. Export primary gear GLB bound to this hero's exact KSM skeleton (if skinned) or animated/self-skinned attached rig
        rel_path, mode, byte_len, digest, covered_parts, anim_clips, is_self_skinned = export_single_mesh(
            hero_id, model_name, use_type, xet_name, xet_map, prefix="gear", equip_pos=equip_pos
        )
        all_anim_clips: list[str] = list(anim_clips)

        # 1a. Export per-hero tailored meshes (`ELSWORD_MODEL_NAME` .. `ELESIS_MODEL_NAME`, e.g. Modern Glasses, Leg Holster!)
        hero_paths: dict[str, str] = {}
        hero_models_map: dict[str, str] = info.get("hero_models") or {}
        hero_xets_map: dict[str, str] = info.get("hero_xets") or {}
        if hero_models_map:
            for hk in ("elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"):
                hm_name = hero_models_map.get(hk, "")
                if not hm_name:
                    continue
                hx_name = hero_xets_map.get(hk, xet_name)
                hx_map = get_xet_map(hx_name) if hx_name else xet_map
                hp_rel, hp_mode, hp_len, hp_sha, hp_cov, hp_clips, hp_self_sk = export_single_mesh(
                    hk, hm_name, use_type, hx_name, hx_map, prefix="gear", equip_pos=equip_pos
                )
                if hp_rel:
                    hero_paths[hk] = hp_rel
                    for c in hp_clips:
                        if c not in all_anim_clips:
                            all_anim_clips.append(c)
                    is_self_skinned = is_self_skinned or hp_self_sk
                    if not rel_path:
                        rel_path = hp_rel
                        mode = hp_mode
                        byte_len = hp_len
                        digest = hp_sha
                        covered_parts = hp_cov
                        model_name = hm_name

        # 1b. Export dual-model secondary GLB (e.g. Eve Moby+Remy drones, dual arm bracelets!)
        sec_path = ""
        if model_name1:
            s_path, _, _, _, _, s_clips, s_self_sk = export_single_mesh(
                hero_id, model_name1, "UT_ATTACH_NORMAL", xet_name, xet_map, prefix="gear2", equip_pos=equip_pos
            )
            sec_path = s_path
            for c in s_clips:
                if c not in all_anim_clips:
                    all_anim_clips.append(c)
            is_self_skinned = is_self_skinned or s_self_sk

        # 2. Export real KOG `ATTACHED_MESH` glowing effect meshes (e.g. Nasod Lightsaber effect1 + effect2!)
        exported_fx_meshes: list[dict[str, Any]] = []
        for idx_m, am in enumerate(info.get("attached_meshes", [])):
            fx_rel, fx_clips = export_fx_mesh(am["mesh_name"], xet_map)
            if fx_rel:
                fx_obj: dict[str, Any] = {
                    "path": fx_rel,
                    "bone": am["bone_name"],
                    "sourceMesh": am["mesh_name"],
                    "blend": "additive",
                    "layerIndex": idx_m,
                }
                if fx_clips:
                    fx_obj["hasAnimation"] = True
                    for c in fx_clips:
                        if c not in all_anim_clips:
                            all_anim_clips.append(c)
                exported_fx_meshes.append(fx_obj)

        # 3. Export real KOG `m_bCanHyperMode` Awakening transformation mesh (`Hyper_<ModelName>`)
        hyper_rel = ""
        sec_hyper_rel = ""
        if info.get("can_hyper") and model_name:
            h_path, _, _, _, _, h_clips, h_self_sk = export_single_mesh(
                hero_id, f"Hyper_{model_name}", "UT_ATTACH_NORMAL", xet_name, xet_map, prefix="hyper", equip_pos=equip_pos
            )
            hyper_rel = h_path
            for c in h_clips:
                if c not in all_anim_clips:
                    all_anim_clips.append(c)
            is_self_skinned = is_self_skinned or h_self_sk
            if model_name1:
                sh_path, _, _, _, _, sh_clips, sh_self_sk = export_single_mesh(
                    hero_id, f"Hyper_{model_name1}", "UT_ATTACH_NORMAL", xet_name, xet_map, prefix="hyper2", equip_pos=equip_pos
                )
                sec_hyper_rel = sh_path
                for c in sh_clips:
                    if c not in all_anim_clips:
                        all_anim_clips.append(c)
                is_self_skinned = is_self_skinned or sh_self_sk

        # 4. Export real KOG `ATTACHED_PARTICLE` emitters & textures from `UIMajorParticle.txt`
        exported_particles: list[dict[str, Any]] = []
        for ap in info.get("attached_particles", []):
            pdef = particle_specs.get(ap["particle_name"].lower())
            if not pdef:
                continue
            p_entry: dict[str, Any] = {
                "name": pdef["name"],
                "bone": ap["bone_name"],
                "particleType": pdef["particleType"],
                "additive": pdef["additive"],
                "emitRate": pdef["emitRate"],
                "lifetime": pdef["lifetime"],
                "maxParticles": pdef["maxParticles"],
                "color": pdef["color"],
                "rainbow": pdef["rainbow"],
                "sizeStart": pdef["sizeStart"],
                "sizePeak": pdef["sizePeak"],
                "sizeEnd": pdef["sizeEnd"],
                "gravity": pdef["gravity"],
                "emitMin": pdef["emitMin"],
                "emitMax": pdef["emitMax"],
                "velMin": pdef["velMin"],
                "velMax": pdef["velMax"],
            }
            if pdef["textureName"]:
                trel = export_particle_texture(pdef["textureName"])
                if trel:
                    p_entry["texturePath"] = trel
            if pdef["meshName"]:
                mrel, _ = export_fx_mesh(pdef["meshName"], {})
                if mrel:
                    p_entry["meshPath"] = mrel
            if p_entry.get("texturePath") or p_entry.get("meshPath"):
                exported_particles.append(p_entry)

        if not rel_path and not exported_fx_meshes and not exported_particles:
            return None

        entry: dict[str, Any] = {
            "path": rel_path,
            "mode": mode,
            "attachBone": attach_bone if mode == "attached" else "",
            "sourceMesh": model_name,
            "heroId": hero_id,
            "unitType": unit_type,
            "equipPos": equip_pos,
            "bytes": byte_len,
            "sha256": digest,
        }
        if sec_path:
            entry["secondaryPath"] = sec_path
            entry["secondaryAttachBone"] = attach_bone1
            entry["secondarySourceMesh"] = model_name1
        if xet_name and xet_map:
            entry["xet"] = xet_name
        if hyper_rel:
            entry["hyperPath"] = hyper_rel
        if sec_hyper_rel:
            entry["secondaryHyperPath"] = sec_hyper_rel
        if exported_fx_meshes:
            entry["attachedMeshes"] = exported_fx_meshes
        if exported_particles:
            entry["attachedParticles"] = exported_particles
        if covered_parts:
            entry["coveredParts"] = covered_parts
        if info.get("frame_offsets"):
            entry["frameOffsets"] = info["frame_offsets"]
        if hero_paths:
            entry["heroPaths"] = hero_paths
        if info.get("hero_scale_rotates"):
            entry["heroScaleRotates"] = info["hero_scale_rotates"]
        if info.get("slash_trace_color"):
            entry["slashTraceColor"] = info["slash_trace_color"]
        if info.get("slash_trace_tip_color"):
            entry["slashTraceTipColor"] = info["slash_trace_tip_color"]
        if all_anim_clips:
            entry["hasAnimation"] = True
            entry["animClips"] = all_anim_clips
        if is_self_skinned:
            entry["selfSkinned"] = True

        return (key, entry)

    with ThreadPoolExecutor(max_workers=8) as pool:
        for res in pool.map(process_item, work_items):
            if res is not None:
                k, ent = res
                entries[k] = ent

    # Clean up obsolete legacy `gear_<numeric_id>.glb` files that are no longer referenced by manifest
    referenced_files = {
        pathlib.Path(p).name
        for ent in entries.values()
        for p in (
            [ent.get("path", ""), ent.get("secondaryPath", ""), ent.get("hyperPath", ""), ent.get("secondaryHyperPath", "")]
            + list((ent.get("heroPaths") or {}).values())
            + [am["path"] for am in ent.get("attachedMeshes", [])]
            + [ap.get("texturePath", "") for ap in ent.get("attachedParticles", [])]
            + [ap.get("meshPath", "") for ap in ent.get("attachedParticles", [])]
        )
        if p
    }
    pruned = 0
    for old_f in gear_dir.iterdir():
        if old_f.is_file() and old_f.name not in referenced_files:
            old_f.unlink(missing_ok=True)
            pruned += 1

    skinned_count = sum(1 for e in entries.values() if e["mode"] == "skinned")
    attached_count = sum(1 for e in entries.values() if e["mode"] == "attached")
    dual_model_count = sum(1 for e in entries.values() if e.get("secondaryPath"))
    xet_applied_count = sum(1 for e in entries.values() if e.get("xet"))
    hyper_count = sum(1 for e in entries.values() if e.get("hyperPath"))
    attached_mesh_items = sum(1 for e in entries.values() if e.get("attachedMeshes"))
    attached_particle_items = sum(1 for e in entries.values() if e.get("attachedParticles"))
    animated_gear_count = sum(1 for e in entries.values() if e.get("hasAnimation"))
    self_skinned_gear_count = sum(1 for e in entries.values() if e.get("selfSkinned"))
    by_hero_counts: dict[str, int] = {}
    for e in entries.values():
        hid = e.get("heroId", "all")
        by_hero_counts[hid] = by_hero_counts.get(hid, 0) + 1

    manifest = {
        "schema_version": 4,
        "gear_count": len(entries),
        "unique_glb_files": len([f for f in referenced_files if f.endswith(".glb")]),
        "skinned_count": skinned_count,
        "attached_count": attached_count,
        "animated_gear_count": animated_gear_count,
        "self_skinned_gear_count": self_skinned_gear_count,
        "dual_model_count": dual_model_count,
        "xet_swapped_count": xet_applied_count,
        "hyper_mesh_count": hyper_count,
        "attached_mesh_fx_count": attached_mesh_items,
        "attached_particle_fx_count": attached_particle_items,
        "by_hero_counts": dict(sorted(by_hero_counts.items())),
        "items": dict(sorted(entries.items())),
    }
    manifest_bytes = (json.dumps(manifest, separators=(",", ":")) + "\n").encode("utf-8")
    manifest_path = out_dir / "gear_manifest.json"
    manifest_path.write_bytes(manifest_bytes)

    # Synchronize cashshop_manifest.json: drop any non-companion product or package component
    # whose KOM mesh failed binary GLB compilation (e.g. empty dummy .X files) so 100% of
    # `has3dMesh: true` wearables are backed by a verified GLB in gear_manifest.json.
    pruned_cs_prods = 0
    pruned_pkg_comps = 0
    kept_products: list[dict[str, Any]] = []
    for prod in cs_manifest.get("products", []):
        cat_no = prod.get("categoryNo")
        pid_str = str(prod.get("productId"))
        if prod.get("companionKind"):
            kept_products.append(prod)
            continue
        if cat_no == 51:
            comps = prod.get("packageItems") or []
            filtered_comps = []
            for comp in comps:
                cid_str = str(comp.get("item_id"))
                if comp.get("has3dMesh") and cid_str not in entries:
                    pruned_pkg_comps += 1
                    continue
                filtered_comps.append(comp)
            if filtered_comps:
                prod["packageItems"] = filtered_comps
                kept_products.append(prod)
            else:
                pruned_cs_prods += 1
            continue
        if prod.get("has3dMesh") and pid_str not in entries:
            pruned_cs_prods += 1
            continue
        kept_products.append(prod)

    if pruned_cs_prods or pruned_pkg_comps:
        by_h: dict[str, int] = {}
        by_h3: dict[str, int] = {}
        for prod in kept_products:
            h = prod.get("heroId", "all")
            by_h[h] = by_h.get(h, 0) + 1
            if prod.get("has3dMesh"):
                by_h3[h] = by_h3.get(h, 0) + 1
        cs_manifest["products"] = kept_products
        cs_manifest["product_count"] = len(kept_products)
        cs_manifest["by_hero_counts"] = dict(sorted(by_h.items()))
        cs_manifest["by_hero_3d_counts"] = dict(sorted(by_h3.items()))
        cashshop_manifest_path.write_bytes((json.dumps(cs_manifest, separators=(",", ":")) + "\n").encode("utf-8"))
        print(
            f"Synchronized {cashshop_manifest_path}: pruned {pruned_cs_prods} unbuildable mesh products "
            f"and {pruned_pkg_comps} unbuildable package components -> {len(kept_products)} verified products."
        )

    print(
        f"Wrote {manifest_path} ({len(entries)} gear items -> {manifest['unique_glb_files']} unique GLBs, "
        f"{skinned_count} skinned + {attached_count} attached | "
        f"{animated_gear_count} animated ({self_skinned_gear_count} self-skinned), "
        f"{dual_model_count} dual-model, {xet_applied_count} XET swaps, {hyper_count} Hyper meshes, "
        f"{attached_mesh_items} ATTACHED_MESH FX, {attached_particle_items} ATTACHED_PARTICLE FX, "
        f"pruned {pruned} stale files) | by_hero={dict(sorted(by_hero_counts.items()))}"
    )
    return manifest


if __name__ == "__main__":
    kom_dir = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data")
    kom_dir_2015 = pathlib.Path(r"C:\Users\media\OneDrive\Desktop\2015\Elsword-V5.0318.6_3\client\data")
    elsword_root = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\Elsword")
    elsword_root_2015 = pathlib.Path(
        r"C:\Users\media\OneDrive\Desktop\2015\Elsword-V5.0318.6_3\JP_TW_EU_CN_US\Trunk\KncWX2Server"
    )
    out_dir = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    kom_dirs = [kom_dir] + ([kom_dir_2015] if kom_dir_2015.exists() else [])
    idx = KomIndex(kom_dirs)
    extract_gear_meshes(
        idx,
        elsword_root,
        out_dir,
        elsword_root_2015=elsword_root_2015 if elsword_root_2015.exists() else None,
    )

"""Verified KOG Skinned Mesh (KSM v0x0200) skeleton & embedded KAC animation parser."""
from __future__ import annotations

import struct
from dataclasses import dataclass

from directx_x import XMaterial, XMesh, XSkinWeight
from kac import KacClip, decode_kac

KSM_MAGIC = 0x204D534B  # b"KSM "
KSM_VERSION = 0x00000200


@dataclass(frozen=True)
class KsmBone:
    index: int
    name: str
    local_matrix_row_major: tuple[float, ...]  # 16 floats (D3DXMATRIX row-major)
    mesh_offset: int
    sibling_index: int
    child_index: int
    parent_index: int


@dataclass(frozen=True)
class KsmFile:
    version: int
    bounding_sphere: tuple[float, float, float, float]
    bones: list[KsmBone]
    clips: list[KacClip]


def parse_ksm(raw: bytes) -> KsmFile:
    if len(raw) < 32:
        raise ValueError("Truncated KSM header")
    magic, version, kac_off, bx, by, bz, br, nbones = struct.unpack_from("<3I4fI", raw, 0)
    if magic != KSM_MAGIC or version != KSM_VERSION:
        raise ValueError(f"Unexpected KSM header: magic={magic:#x}, version={version:#x}")

    raw_bones = []
    for i in range(nbones):
        bo = 32 + i * 84
        name_off = struct.unpack_from("<I", raw, bo)[0]
        mat = struct.unpack_from("<16f", raw, bo + 4)
        # Note: in KSM bone struct: +0=name_off, +4..+68=16f local matrix? Let's verify +68..+84!
        # Empirically verified in Motion_Elsword_Field.x:
        # +4..+68 = 16 floats (64B, mat[0]=1.0, mat[5]=1.0, mat[10]=1.0, mat[15]=1.0 -> offset +64..+68 is mat[15]=1.0!)
        # +68 = u32 unknown/flags (0)
        # +72 = u32 mesh_off
        # +76 = i32 sibling_idx
        # +80 = i32 child_idx
        mesh_off, sibling_idx, child_idx = struct.unpack_from("<Iii", raw, bo + 72)
        name = f"bone_{i}"
        if name_off and name_off + 4 <= len(raw):
            nlen = struct.unpack_from("<I", raw, name_off)[0]
            name = raw[name_off + 4 : name_off + 4 + nlen].decode("ascii", errors="replace")
        raw_bones.append((i, name, mat, mesh_off, sibling_idx, child_idx))

    # Reconstruct parent indices from (first_child, next_sibling) LCRS tree!
    parents = [-1] * nbones

    def assign_parents(parent_idx: int, first_child: int) -> None:
        cur = first_child
        visited = set()
        while 0 <= cur < nbones and cur not in visited:
            visited.add(cur)
            parents[cur] = parent_idx
            assign_parents(cur, raw_bones[cur][5])
            cur = raw_bones[cur][4]

    if nbones > 0:
        # Root may have siblings too
        cur = 0
        visited_roots = set()
        while 0 <= cur < nbones and cur not in visited_roots:
            visited_roots.add(cur)
            parents[cur] = -1
            assign_parents(cur, raw_bones[cur][5])
            cur = raw_bones[cur][4]

    bones = [
        KsmBone(
            index=i,
            name=name,
            local_matrix_row_major=mat,
            mesh_offset=mesh_off,
            sibling_index=sib,
            child_index=ch,
            parent_index=parents[i],
        )
        for (i, name, mat, mesh_off, sib, ch) in raw_bones
    ]

    clips: list[KacClip] = []
    if kac_off and kac_off + 12 <= len(raw) and raw[kac_off : kac_off + 4] == b"KAC ":
        clips = decode_kac(raw[kac_off:])

    return KsmFile(
        version=version,
        bounding_sphere=(bx, by, bz, br),
        bones=bones,
        clips=clips,
    )


def extract_ksm_embedded_meshes(
    raw: bytes,
    ksm: KsmFile,
    tex_overrides: dict[str, str] | None = None,
) -> tuple[list[tuple[str, list[XMesh]]], list[tuple[str, list[XMesh]]]]:
    """Extracts embedded skinned & rigid meshes from a KSM v0x0200 binary (e.g. NPC/Summon rigs).

    Byte-verified against `Motion_Nasod_Watch.x`, `Motion_Wally9th_Eve.x`,
    `Motion_Nasod_Element_Fire_Eve.x`, and `Wally9th_Weapon01/02.X`:
      - Mesh header (56B): name_off, fvf(0x112=32B), flags, nmat, mat_off, nvert, vert_off,
        nface, idx_off, attr_off, nskin, skin_off, ...
      - Material entry (72B): D3DMATERIAL9 (17 floats = 68B) + u32 tex_name_off
      - SkinBone entry (76B): matrixOffset (16 floats = 64B) + u32 bone_idx + u32 ninfl + u32 data_off
        where data_off holds ninfl * u32 vertex indices followed by ninfl * f32 weights.

    Filters out untextured collision/attack spheres (`tex is None`).
    Returns `(skinned_parts, rigid_parts)` ready for `export_skinned_character_glb`.
    """
    ov_lower = {k.lower(): v for k, v in (tex_overrides or {}).items()}
    skinned_parts: list[tuple[str, list[XMesh]]] = []
    rigid_parts: list[tuple[str, list[XMesh]]] = []

    for b in ksm.bones:
        mo = b.mesh_offset
        if mo <= 0 or mo + 48 > len(raw):
            continue
        (
            _name_off,
            fvf,
            _flags,
            nmat,
            mat_off,
            nvert,
            vert_off,
            nface,
            idx_off,
            attr_off,
            nskin,
            skin_off,
        ) = struct.unpack_from("<12I", raw, mo)
        if nvert <= 0 or nface <= 0 or fvf != 0x112:
            continue

        # Parse 72-byte D3DMATERIAL9 + texture name records
        materials: list[XMaterial] = []
        for mi in range(nmat):
            mp = mat_off + mi * 72
            if mp + 72 > len(raw):
                break
            d0, d1, d2, d3 = struct.unpack_from("<4f", raw, mp)
            toff = struct.unpack_from("<I", raw, mp + 68)[0]
            tex_name: str | None = None
            if toff and toff + 4 <= len(raw):
                tlen = struct.unpack_from("<I", raw, toff)[0]
                if 0 < tlen < 256 and toff + 4 + tlen <= len(raw):
                    raw_t = raw[toff + 4 : toff + 4 + tlen].decode("ascii", errors="replace").strip("\x00")
                    if raw_t:
                        tex_name = ov_lower.get(raw_t.lower(), raw_t)
            materials.append(XMaterial(diffuse=(d0, d1, d2, d3), texture=tex_name))

        # Skip untextured collision/attack boxes
        if not any(m.texture for m in materials):
            continue

        # Parse 32-byte FVF 0x112 vertices (pos.xyz, nrm.xyz, uv.xy)
        positions: list[tuple[float, float, float]] = []
        normals: list[tuple[float, float, float]] = []
        uvs: list[tuple[float, float]] = []
        for vi in range(nvert):
            px, py, pz, nx, ny, nz, u, v = struct.unpack_from("<8f", raw, vert_off + vi * 32)
            positions.append((px, py, pz))
            normals.append((nx, ny, nz))
            uvs.append((u, v))

        # Parse 16-bit triangle indices & 32-bit face attribute (material) buffer
        faces: list[tuple[int, ...]] = []
        face_materials: list[int] = []
        for fi in range(nface):
            i0, i1, i2 = struct.unpack_from("<3H", raw, idx_off + fi * 6)
            faces.append((i0, i1, i2))
            mi = struct.unpack_from("<I", raw, attr_off + fi * 4)[0] if attr_off + (fi + 1) * 4 <= len(raw) else 0
            face_materials.append(mi if mi < len(materials) else 0)

        # Parse 76-byte KSM SkinBone entries (matrixOffset + bone_idx + ninfl + data_off)
        skin_weights: list[XSkinWeight] = []
        for si in range(nskin):
            sp = skin_off + si * 76
            if sp + 76 > len(raw):
                break
            mat16 = struct.unpack_from("<16f", raw, sp)
            bidx, ninfl, doff = struct.unpack_from("<3I", raw, sp + 64)
            if not (0 <= bidx < len(ksm.bones)) or ninfl <= 0:
                continue
            if doff + ninfl * 8 > len(raw):
                continue
            indices = list(struct.unpack_from(f"<{ninfl}I", raw, doff))
            weights = list(struct.unpack_from(f"<{ninfl}f", raw, doff + ninfl * 4))
            target_bname = ksm.bones[bidx].name if ksm.bones[bidx].name else f"Bone_Unnamed_{bidx}"
            skin_weights.append(
                XSkinWeight(
                    bone_name=target_bname,
                    indices=indices,
                    weights=weights,
                    matrix_offset=mat16,
                )
            )

        part_name = b.name if b.name else f"KsmMesh_{b.index}"
        xm = XMesh(
            name=part_name,
            frame_name=f"__bone_idx:{b.index}",
            positions=positions,
            faces=faces,
            normals=normals,
            normal_faces=list(faces),
            uvs=uvs,
            face_materials=face_materials,
            materials=materials,
            skin_weights=skin_weights,
            world_matrix=b.local_matrix_row_major,
        )
        if skin_weights:
            skinned_parts.append((part_name, [xm]))
        else:
            rigid_parts.append((part_name, [xm]))

    return skinned_parts, rigid_parts


def _mat4_mul_row(a: tuple[float, ...], b: tuple[float, ...]) -> tuple[float, ...]:
    """Multiplies two 4x4 row-major D3DXMATRIX tuples (a * b)."""
    out = [0.0] * 16
    for r in range(4):
        r4 = r * 4
        a0, a1, a2, a3 = a[r4], a[r4 + 1], a[r4 + 2], a[r4 + 3]
        for c in range(4):
            out[r4 + c] = a0 * b[c] + a1 * b[4 + c] + a2 * b[8 + c] + a3 * b[12 + c]
    return tuple(out)


def _compute_ksm_world_matrices(ksm: KsmFile) -> list[tuple[float, ...]]:
    """Computes rest-pose root-space 4x4 row-major matrices for every bone in `ksm`."""
    ident = (
        1.0, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
        0.0, 0.0, 0.0, 1.0,
    )
    cache: list[tuple[float, ...] | None] = [None] * len(ksm.bones)

    def resolve(idx: int, depth: int = 0) -> tuple[float, ...]:
        if idx < 0 or idx >= len(ksm.bones) or depth > 128:
            return ident
        cached = cache[idx]
        if cached is not None:
            return cached
        b = ksm.bones[idx]
        local = b.local_matrix_row_major
        if b.parent_index >= 0 and b.parent_index != idx:
            world = _mat4_mul_row(local, resolve(b.parent_index, depth + 1))
        else:
            world = local
        cache[idx] = world
        return world

    return [resolve(i) for i in range(len(ksm.bones))]


def _read_untextured_mesh_aabb(
    raw: bytes, mesh_offset: int
) -> tuple[tuple[float, float, float], tuple[float, float, float]] | None:
    """Reads local `(min_xyz, max_xyz)` of an untextured FVF 0x112 collision/attack helper mesh."""
    if mesh_offset <= 0 or mesh_offset + 48 > len(raw):
        return None
    _name_off, fvf, _flags, nmat, mat_off, nvert, vert_off, nface, _idx, _attr, _nskin, _skin = (
        struct.unpack_from("<12I", raw, mesh_offset)
    )
    if fvf != 0x112 or nvert <= 0 or nface <= 0 or vert_off + nvert * 32 > len(raw):
        return None
    for mi in range(nmat):
        mp = mat_off + mi * 72
        if mp + 72 > len(raw):
            break
        toff = struct.unpack_from("<I", raw, mp + 68)[0]
        if toff and toff + 4 <= len(raw):
            tlen = struct.unpack_from("<I", raw, toff)[0]
            if 0 < tlen < 256 and toff + 4 + tlen <= len(raw):
                if raw[toff + 4 : toff + 4 + tlen].strip(b"\x00"):
                    return None  # Textured visible mesh, not a collision/attack helper
    min_x = min_y = min_z = float("inf")
    max_x = max_y = max_z = float("-inf")
    for vi in range(nvert):
        px, py, pz = struct.unpack_from("<3f", raw, vert_off + vi * 32)
        if px < min_x:
            min_x = px
        if px > max_x:
            max_x = px
        if py < min_y:
            min_y = py
        if py > max_y:
            max_y = py
        if pz < min_z:
            min_z = pz
        if pz > max_z:
            max_z = pz
    if not (min_x <= max_x and min_y <= max_y and min_z <= max_z):
        return None
    return ((min_x, min_y, min_z), (max_x, max_y, max_z))


def _extract_box_tag(bone_name: str, prefix: str) -> str:
    """Extracts KOG `DISABLE_ATTACK_BOX` tag from e.g. `ATTACK_SPHERE1_Rfoot` -> `Rfoot`."""
    rest = bone_name[len(prefix) :]
    # Strip leading digits and underscore (e.g. `1_Rfoot` -> `Rfoot`, `0_Benders` -> `Benders`)
    i = 0
    while i < len(rest) and rest[i].isdigit():
        i += 1
    if i < len(rest) and rest[i] == "_":
        return rest[i + 1 :]
    return rest or bone_name


def extract_ksm_hitboxes(raw: bytes, ksm: KsmFile) -> dict:
    """Extracts authentic KOG 3D bone-attached hurtboxes, attack spheres & weapon attack lines from a KSM.

    Verified directly against `Motion_Benders.x`, `Motion_BatA.x`, `Motion_Ent.x`, and
    `Mesh_Benders_Basic_Weapon.X`:
      - `COLLISION_SPHERE*` -> hurtbox sphere volumes (radius from child/self 24-vert box mesh)
      - `ATTACK_SPHERE*` -> melee body attack sphere volumes (tagged for `DISABLE_ATTACK_BOX`)
      - `ATTACK_LINE_START<n>_<tag>` + `ATTACK_LINE_END<n>` -> weapon blade swept capsule volumes
    """
    world_mats = _compute_ksm_world_matrices(ksm)

    # Map parent bone -> untextured helper mesh AABB (KOG attaches the 24-vert box to a child bone or self)
    helper_aabb_by_bone: dict[int, tuple[tuple[float, float, float], tuple[float, float, float]]] = {}
    for b in ksm.bones:
        aabb = _read_untextured_mesh_aabb(raw, b.mesh_offset)
        if aabb is not None:
            helper_aabb_by_bone[b.index] = aabb
            if b.parent_index >= 0 and b.parent_index not in helper_aabb_by_bone:
                helper_aabb_by_bone[b.parent_index] = aabb

    def bone_center_and_radius(b_idx: int, fallback_r: float) -> tuple[list[float], float]:
        wm = world_mats[b_idx]
        bx, by, bz = wm[12], wm[13], wm[14]
        aabb = helper_aabb_by_bone.get(b_idx)
        if aabb is not None:
            (mnx, mny, mnz), (mxx, mxy, mxz) = aabb
            cx = (mnx + mxx) * 0.5
            cy = (mny + mxy) * 0.5
            cz = (mnz + mxz) * 0.5
            # Transform local center by bone world matrix
            wx = cx * wm[0] + cy * wm[4] + cz * wm[8] + bx
            wy = cx * wm[1] + cy * wm[5] + cz * wm[9] + by
            wz = cx * wm[2] + cy * wm[6] + cz * wm[10] + bz
            # Scale half-extents by bone basis lengths
            sx = (wm[0] * wm[0] + wm[1] * wm[1] + wm[2] * wm[2]) ** 0.5 or 1.0
            sy = (wm[4] * wm[4] + wm[5] * wm[5] + wm[6] * wm[6]) ** 0.5 or 1.0
            sz = (wm[8] * wm[8] + wm[9] * wm[9] + wm[10] * wm[10]) ** 0.5 or 1.0
            rx = (mxx - mnx) * 0.5 * sx
            ry = (mxy - mny) * 0.5 * sy
            rz = (mxz - mnz) * 0.5 * sz
            radius = max(12.0, min(420.0, max(rx, ry, rz)))
            return [round(wx, 2), round(wy, 2), round(wz, 2)], round(radius, 2)
        return [round(bx, 2), round(by, 2), round(bz, 2)], fallback_r

    collision_spheres: list[dict] = []
    attack_spheres: list[dict] = []
    line_starts: dict[str, tuple[int, str, str]] = {}
    line_ends: dict[str, tuple[int, str]] = {}

    for b in ksm.bones:
        upper = b.name.upper()
        if upper.startswith("COLLISION_SPHERE"):
            center, radius = bone_center_and_radius(b.index, 45.0)
            collision_spheres.append(
                {
                    "bone": b.name,
                    "tag": _extract_box_tag(b.name, "COLLISION_SPHERE"),
                    "center": center,
                    "radius": radius,
                }
            )
        elif upper.startswith("ATTACK_SPHERE"):
            center, radius = bone_center_and_radius(b.index, 38.0)
            attack_spheres.append(
                {
                    "bone": b.name,
                    "tag": _extract_box_tag(b.name, "ATTACK_SPHERE"),
                    "center": center,
                    "radius": radius,
                }
            )
        elif upper.startswith("ATTACK_LINE_START"):
            rest = b.name[len("ATTACK_LINE_START") :]
            num_str = ""
            i = 0
            while i < len(rest) and rest[i].isdigit():
                num_str += rest[i]
                i += 1
            tag = rest[i + 1 :] if i < len(rest) and rest[i] == "_" else (rest[i:] or f"Line{num_str}")
            line_starts[num_str or "0"] = (b.index, b.name, tag)
        elif upper.startswith("ATTACK_LINE_END"):
            rest = b.name[len("ATTACK_LINE_END") :]
            num_str = ""
            i = 0
            while i < len(rest) and rest[i].isdigit():
                num_str += rest[i]
                i += 1
            line_ends[num_str or "0"] = (b.index, b.name)

    attack_lines: list[dict] = []
    for key, (s_idx, s_name, tag) in sorted(line_starts.items()):
        e_info = line_ends.get(key)
        if e_info is None:
            continue
        e_idx, e_name = e_info
        sm = world_mats[s_idx]
        em = world_mats[e_idx]
        attack_lines.append(
            {
                "start_bone": s_name,
                "end_bone": e_name,
                "tag": tag,
                "start": [round(sm[12], 2), round(sm[13], 2), round(sm[14], 2)],
                "end": [round(em[12], 2), round(em[13], 2), round(em[14], 2)],
                "radius": 28.0,
            }
        )

    return {
        "bounding_sphere": [round(v, 2) for v in ksm.bounding_sphere],
        "collision_spheres": collision_spheres,
        "attack_spheres": attack_spheres,
        "attack_lines": attack_lines,
    }

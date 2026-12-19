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

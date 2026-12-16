"""Verified KOG Skinned Mesh (KSM v0x0200) skeleton & embedded KAC animation parser."""
from __future__ import annotations

import struct
from dataclasses import dataclass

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

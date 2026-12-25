"""Deterministic glTF 2.0 / GLB 2.0 exporter for static DirectX .Y worlds and
KSM+KAC skinned animated Elsword characters.

Coordinate system conversion (Empirically verified against d3dx9_43.dll to 4.02e-8):
  - D3D9 Left-Handed (row-major, +Z forward) -> glTF 2.0 Right-Handed (col-major, -Z forward)
  - Position / Translation: (x, y, z) -> (x, y, -z)
  - Normal:                 (nx, ny, nz) -> (nx, ny, -nz)
  - Triangle winding:       (i0, i1, i2) -> (i0, i2, i1)
  - Matrix (D3DX row -> glTF col): M_rh_col = S * M_lh_row^T * S, where S = diag(1, 1, -1)
    (stored column-major in glTF = flattened rows of M_rh_col^T = S * M_lh_row * S!)
  - Quaternion (D3DX -> glTF): (qx, qy, qz, qw) -> (-qx, -qy, +qz, +qw)
"""
from __future__ import annotations

import io
import json
import math
import struct
from typing import Callable

from PIL import Image

from directx_x import XFrame, XMesh, XScene
from ksm import KsmFile


def decompose_gltf_mat4(m: list[float]) -> tuple[tuple[float, float, float], tuple[float, float, float, float], tuple[float, float, float]]:
    """Decomposes a column-major RH 4x4 glTF matrix into (translation, unit_quat_xyzw, scale)."""
    tx, ty, tz = m[12], m[13], m[14]
    c0x, c0y, c0z = m[0], m[1], m[2]
    c1x, c1y, c1z = m[4], m[5], m[6]
    c2x, c2y, c2z = m[8], m[9], m[10]

    sx = math.sqrt(c0x * c0x + c0y * c0y + c0z * c0z)
    sy = math.sqrt(c1x * c1x + c1y * c1y + c1z * c1z)
    sz = math.sqrt(c2x * c2x + c2y * c2y + c2z * c2z)

    if sx < 1e-6 or sy < 1e-6 or sz < 1e-6:
        return ((tx, ty, tz), (0.0, 0.0, 0.0, 1.0), (sx, sy, sz))

    r00, r10, r20 = c0x / sx, c0y / sx, c0z / sx
    r01, r11, r21 = c1x / sy, c1y / sy, c1z / sy
    r02, r12, r22 = c2x / sz, c2y / sz, c2z / sz

    # Ensure det(R) > 0 (handle mirrored frames by flipping sz)
    det = (
        r00 * (r11 * r22 - r12 * r21)
        - r01 * (r10 * r22 - r12 * r20)
        + r02 * (r10 * r21 - r11 * r20)
    )
    if det < 0.0:
        sz = -sz
        r02, r12, r22 = -r02, -r12, -r22

    # Shepperd's method for robust SO(3) -> quaternion (x, y, z, w)
    trace = r00 + r11 + r22
    if trace > 0.0:
        s = math.sqrt(trace + 1.0) * 2.0
        qw = 0.25 * s
        qx = (r21 - r12) / s
        qy = (r02 - r20) / s
        qz = (r10 - r01) / s
    elif r00 > r11 and r00 > r22:
        s = math.sqrt(1.0 + r00 - r11 - r22) * 2.0
        qw = (r21 - r12) / s
        qx = 0.25 * s
        qy = (r01 + r10) / s
        qz = (r02 + r20) / s
    elif r11 > r22:
        s = math.sqrt(1.0 + r11 - r00 - r22) * 2.0
        qw = (r02 - r20) / s
        qx = (r01 + r10) / s
        qy = 0.25 * s
        qz = (r12 + r21) / s
    else:
        s = math.sqrt(1.0 + r22 - r00 - r11) * 2.0
        qw = (r10 - r01) / s
        qx = (r02 + r20) / s
        qy = (r12 + r21) / s
        qz = 0.25 * s

    n = math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw)
    if n < 1e-8:
        q = (0.0, 0.0, 0.0, 1.0)
    else:
        q = (qx / n, qy / n, qz / n, qw / n)
    return ((tx, ty, tz), q, (sx, sy, sz))


def d3dx_mat_to_gltf_col_major(m_row: tuple[float, ...]) -> list[float]:
    """Converts row-major LH D3DXMATRIX to column-major RH glTF matrix.

    Since glTF stores column-major [col0, col1, col2, col3] and M_rh_col = S * M_lh_row^T * S,
    the column-major storage of M_rh_col is literally row-major storage of (S * M_lh_row * S)!
    """
    s = (1.0, 1.0, -1.0, 1.0)
    out = [0.0] * 16
    for r in range(4):
        for c in range(4):
            out[r * 4 + c] = s[r] * m_row[r * 4 + c] * s[c]
    return out


def d3dx_quat_to_gltf(q: tuple[float, float, float, float]) -> tuple[float, float, float, float]:
    """Converts DirectX KAC / ID3DXKeyframedAnimationSet quaternion to glTF 2.0 RH unit quaternion.

    ID3DXKeyframedAnimationSet stores conjugated D3DX quaternions (-x, -y, -z, w); composing
    with D3DX-LH-to-glTF-RH (-x, -y, +z, w) yields (+x, +y, -z, +w). Empirically verified on
    Motion_Elsword_Field.x Wait2: Bip01_L_Foot/R_Foot Y=17.82, Pelvis Y=68.44, Head Y=121.16.
    """
    x, y, z, w = q[0], q[1], -q[2], q[3]
    n = math.sqrt(x * x + y * y + z * z + w * w)
    if n < 1e-8:
        return (0.0, 0.0, 0.0, 1.0)
    return (x / n, y / n, z / n, w / n)


def transform_point_row(p: tuple[float, float, float], m: tuple[float, ...]) -> tuple[float, float, float]:
    x, y, z = p
    return (
        x * m[0] + y * m[4] + z * m[8] + m[12],
        x * m[1] + y * m[5] + z * m[9] + m[13],
        x * m[2] + y * m[6] + z * m[10] + m[14],
    )


def mat3_det_row(m: tuple[float, ...]) -> float:
    """Determinant of the upper-left 3x3 linear part of a row-major 4x4 matrix."""
    return (
        m[0] * (m[5] * m[10] - m[6] * m[9])
        - m[1] * (m[4] * m[10] - m[6] * m[8])
        + m[2] * (m[4] * m[9] - m[5] * m[8])
    )


def transform_normal_row(n: tuple[float, float, float], m: tuple[float, ...]) -> tuple[float, float, float]:
    """Transforms a normal by the cofactor (inverse-transpose) of upper 3x3 so mirrored/scaled matrices keep outward normals."""
    x, y, z = n
    # Cofactor matrix of upper 3x3 of row-major M (for v_row * M, n_row' = n_row * adj(M)^T = n_row * cof(M))
    c00 = m[5] * m[10] - m[6] * m[9]
    c01 = -(m[4] * m[10] - m[6] * m[8])
    c02 = m[4] * m[9] - m[5] * m[8]
    c10 = -(m[1] * m[10] - m[2] * m[9])
    c11 = m[0] * m[10] - m[2] * m[8]
    c12 = -(m[0] * m[9] - m[1] * m[8])
    c20 = m[1] * m[6] - m[2] * m[5]
    c21 = -(m[0] * m[6] - m[2] * m[4])
    c22 = m[0] * m[5] - m[1] * m[4]
    nx = x * c00 + y * c10 + z * c20
    ny = x * c01 + y * c11 + z * c21
    nz = x * c02 + y * c12 + z * c22
    l = math.sqrt(nx * nx + ny * ny + nz * nz)
    if l <= 1e-8:
        # Degenerate fallback to direct linear transform
        nx = x * m[0] + y * m[4] + z * m[8]
        ny = x * m[1] + y * m[5] + z * m[9]
        nz = x * m[2] + y * m[6] + z * m[10]
        l = math.sqrt(nx * nx + ny * ny + nz * nz)
    return (nx / l, ny / l, nz / l) if l > 1e-8 else (0.0, 1.0, 0.0)


class _GlbBuilder:
    def __init__(self) -> None:
        self.bin = bytearray()
        self.buffer_views: list[dict] = []
        self.accessors: list[dict] = []
        self.images: list[dict] = []
        self.samplers: list[dict] = []
        self.textures: list[dict] = []
        self.materials: list[dict] = []
        self.meshes: list[dict] = []
        self.nodes: list[dict] = []
        self.skins: list[dict] = []
        self.animations: list[dict] = []
        self._tex_cache: dict[str, int] = {}
        self._sampler_cache: dict[tuple[int, int], int] = {}
        self._tex_alpha_mode: dict[int, str] = {}
        self._mat_cache: dict[tuple, int] = {}

    def get_sampler(self, wrap_s: int = 10497, wrap_t: int = 10497) -> int:
        key = (wrap_s, wrap_t)
        if key in self._sampler_cache:
            return self._sampler_cache[key]
        idx = len(self.samplers)
        self.samplers.append({
            "magFilter": 9729,
            "minFilter": 9987,
            "wrapS": wrap_s,
            "wrapT": wrap_t,
        })
        self._sampler_cache[key] = idx
        return idx

    def _pad4(self) -> None:
        while len(self.bin) & 3:
            self.bin.append(0)

    def add_buffer_view(self, data: bytes, target: int | None = None) -> int:
        self._pad4()
        off = len(self.bin)
        self.bin.extend(data)
        bv: dict = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target is not None:
            bv["target"] = target
        idx = len(self.buffer_views)
        self.buffer_views.append(bv)
        return idx

    def add_accessor(
        self,
        data: bytes,
        comp_type: int,
        count: int,
        acc_type: str,
        target: int | None = None,
        min_vals: list[float] | None = None,
        max_vals: list[float] | None = None,
    ) -> int:
        bv = self.add_buffer_view(data, target=target)
        acc: dict = {
            "bufferView": bv,
            "componentType": comp_type,
            "count": count,
            "type": acc_type,
        }
        if min_vals is not None:
            acc["min"] = min_vals
        if max_vals is not None:
            acc["max"] = max_vals
        idx = len(self.accessors)
        self.accessors.append(acc)
        return idx

    def add_png_texture(
        self,
        key: str,
        raw_tex_bytes: bytes | None,
        premultiply_alpha: bool = False,
        opaque_abits0: bool = False,
        preserve_fx_alpha: bool = False,
        wrap_mode: int | None = None,
    ) -> int | None:
        if not raw_tex_bytes:
            return None
        lk = (
            f"{key.lower()}:{'pm' if premultiply_alpha else 'std'}:"
            f"{'op0' if opaque_abits0 else 'raw'}:"
            f"{'fxa' if preserve_fx_alpha else 'std'}:"
            f"{wrap_mode if wrap_mode is not None else 'def'}"
        )
        if lk in self._tex_cache:
            return self._tex_cache[lk]
        try:
            is_tga_32_abits0 = (
                key.lower().endswith(".tga")
                and len(raw_tex_bytes) >= 18
                and raw_tex_bytes[16] == 32
                and (raw_tex_bytes[17] & 0x0F) == 0
            )
            img = Image.open(io.BytesIO(raw_tex_bytes))
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGBA")
            # Fix legacy 32-bit TGAs with uninitialized or gloss-mask alpha (e.g. Eve Hair/Lowbody570,
            # Military Knife, Event_Weapon07) where alpha=0 hides 80-95% of painted UV artwork!
            # Never strip genuine 0..255 transparency on skill FX textures (e.g. MagicBlade01.tga).
            if img.mode == "RGBA":
                ext = img.getextrema()
                has_rgb = ext[0][1] > 0 or ext[1][1] > 0 or ext[2][1] > 0
                strip_alpha = False
                if ext[3][1] == 0 and has_rgb:
                    strip_alpha = True
                elif not preserve_fx_alpha and has_rgb and ext[3][0] < 255 and (is_tga_32_abits0 or opaque_abits0):
                    if is_tga_32_abits0 and opaque_abits0:
                        strip_alpha = True
                    else:
                        hist = img.getchannel("A").histogram()
                        tot = max(1, img.size[0] * img.size[1])
                        p_semi = sum(hist[1:255]) / tot
                        p_low = sum(hist[:32]) / tot
                        low_thresh = 0.01 if is_tga_32_abits0 else 0.50
                        if p_low > low_thresh:
                            px_flat = list(img.get_flattened_data())
                            low_rgbs = [(r, g, b) for r, g, b, a in px_flat if a < 32]
                            nonblk = sum(1 for r, g, b in low_rgbs if (r > 24 or g > 24 or b > 24))
                            uniq_low = len(set(low_rgbs[:: max(1, len(low_rgbs) // 256)]))
                            if (p_semi < 0.01 and nonblk > len(low_rgbs) * 0.5) or (
                                is_tga_32_abits0 and nonblk > len(low_rgbs) * 0.85 and uniq_low >= 50
                            ):
                                strip_alpha = True
                if strip_alpha:
                    img = img.convert("RGB")
            # For opaque black-background DXT1/24-bit FX sprites (e.g. CHUNG_Cannon_Effect01/02,
            # Rune_MagicSquare03_LB, Rush_Impact02), synthesize straight luminance-keyed alpha
            # so black corners never render as opaque boxes in Normal or Additive blending.
            if preserve_fx_alpha:
                rgba_chk = img.convert("RGBA")
                a_min, _ = rgba_chk.getchannel("A").getextrema()
                if a_min >= 250:
                    w, h = rgba_chk.size
                    borders = (
                        [rgba_chk.getpixel((x, 0)) for x in range(w)]
                        + [rgba_chk.getpixel((x, h - 1)) for x in range(w)]
                        + [rgba_chk.getpixel((0, y)) for y in range(h)]
                        + [rgba_chk.getpixel((w - 1, y)) for y in range(h)]
                    )
                    b_lum_avg = sum((p[0] + p[1] + p[2]) / 3.0 for p in borders) / max(1, len(borders))
                    if b_lum_avg < 12.0:
                        px = list(rgba_chk.get_flattened_data())
                        keyed: list[tuple[int, int, int, int]] = []
                        for r, g, b, _ in px:
                            a = max(r, g, b)
                            if a <= 2:
                                keyed.append((0, 0, 0, 0))
                            else:
                                scale = 255.0 / a
                                keyed.append((
                                    min(255, int(r * scale + 0.5)),
                                    min(255, int(g * scale + 0.5)),
                                    min(255, int(b * scale + 0.5)),
                                    a,
                                ))
                        rgba_chk.putdata(keyed)
                        img = rgba_chk
            if premultiply_alpha:
                img = img.convert("RGBA")
                px = list(img.get_flattened_data())
                img.putdata([((r * a) // 255, (g * a) // 255, (b * a) // 255, a) for r, g, b, a in px])
            # Classify final sanitized texture alpha AFTER abits=0 gloss-mask stripping so
            # opaque RGB textures NEVER inherit alphaMode="BLEND" (depthWrite=false) from siblings!
            detected_alpha_mode = "OPAQUE"
            if img.mode == "RGBA":
                a_ext = img.getchannel("A").getextrema()
                if a_ext[0] < 250:
                    a_hist = img.getchannel("A").histogram()
                    a_tot = max(1, img.size[0] * img.size[1])
                    semi_frac = sum(a_hist[15:240]) / a_tot
                    detected_alpha_mode = "BLEND" if semi_frac > 0.03 else "MASK"
            buf = io.BytesIO()
            img.save(buf, format="PNG", optimize=True)
            png_bytes = buf.getvalue()
        except Exception:
            return None
        bv = self.add_buffer_view(png_bytes)
        img_idx = len(self.images)
        self.images.append({"bufferView": bv, "mimeType": "image/png", "name": key})
        tex_idx = len(self.textures)
        tex_entry: dict = {"source": img_idx}
        if wrap_mode is not None:
            tex_entry["sampler"] = self.get_sampler(wrap_mode, wrap_mode)
        self.textures.append(tex_entry)
        self._tex_cache[lk] = tex_idx
        self._tex_alpha_mode[tex_idx] = detected_alpha_mode
        return tex_idx

    def add_material(
        self,
        name: str,
        diffuse: tuple[float, float, float, float],
        tex_idx: int | None,
        alpha_blend: bool = False,
        double_sided: bool = True,
        alpha_mode: str | None = None,
    ) -> int:
        resolved_mode = alpha_mode if alpha_mode is not None else ("BLEND" if alpha_blend else ("MASK" if tex_idx is not None else "OPAQUE"))
        key = (tex_idx, round(diffuse[0], 3), round(diffuse[1], 3), round(diffuse[2], 3), round(diffuse[3], 3), resolved_mode)
        if key in self._mat_cache:
            return self._mat_cache[key]
        pbr: dict = {
            "baseColorFactor": [diffuse[0], diffuse[1], diffuse[2], diffuse[3]],
            "metallicFactor": 0.0,
            "roughnessFactor": 0.9,
        }
        if tex_idx is not None:
            pbr["baseColorTexture"] = {"index": tex_idx}
        mat: dict = {
            "name": name or f"mat_{len(self.materials)}",
            "pbrMetallicRoughness": pbr,
            "doubleSided": double_sided,
        }
        if resolved_mode == "BLEND":
            mat["alphaMode"] = "BLEND"
        elif resolved_mode == "MASK" and tex_idx is not None:
            mat["alphaMode"] = "MASK"
            mat["alphaCutoff"] = 0.25
        idx = len(self.materials)
        self.materials.append(mat)
        self._mat_cache[key] = idx
        return idx

    def finish_glb(self, scene_nodes: list[int]) -> bytes:
        self._pad4()
        gltf: dict = {
            "asset": {"version": "2.0", "generator": "HEAV3NS-CLIENT Phase 1 Pipeline"},
            "scene": 0,
            "scenes": [{"nodes": scene_nodes}],
            "nodes": self.nodes,
            "meshes": self.meshes,
            "materials": self.materials,
            "accessors": self.accessors,
            "bufferViews": self.buffer_views,
            "buffers": [{"byteLength": len(self.bin)}],
        }
        if self.textures:
            gltf["textures"] = self.textures
            gltf["images"] = self.images
        if self.samplers:
            gltf["samplers"] = self.samplers
        if self.skins:
            gltf["skins"] = self.skins
        if self.animations:
            gltf["animations"] = self.animations

        json_bytes = json.dumps(gltf, separators=(",", ":"), sort_keys=True).encode("utf-8")
        while len(json_bytes) & 3:
            json_bytes += b" "
        total_len = 12 + 8 + len(json_bytes) + 8 + len(self.bin)
        out = bytearray()
        out.extend(struct.pack("<3I", 0x46546C67, 2, total_len))
        out.extend(struct.pack("<2I", len(json_bytes), 0x4E4F534A))
        out.extend(json_bytes)
        out.extend(struct.pack("<2I", len(self.bin), 0x004E4942))
        out.extend(self.bin)
        return bytes(out)


def _xmesh_has_valid_uv_span(xmesh: XMesh, threshold: float = 0.008) -> bool:
    if not xmesh.uvs:
        return False
    us = [u for u, _ in xmesh.uvs]
    vs = [v for _, v in xmesh.uvs]
    return (max(us) - min(us)) >= threshold or (max(vs) - min(vs)) >= threshold


def _is_helper_collision_mesh(name: str) -> bool:
    low = (name or "").strip().lower()
    return (
        low.startswith("collision_sphere")
        or low.startswith("attack_line")
        or low.startswith("attack_sphere")
        or low.startswith("dummy_")
    )


def _mesh_to_primitives(
    gb: _GlbBuilder,
    xmesh: XMesh,
    tex_loader: Callable[[str], bytes | None],
    bake_world: bool,
    alpha_blend: bool,
    bone_name_to_joint: dict[str, int] | None = None,
    scale_factor: float = 1.0,
    premultiply_alpha: bool = False,
    opaque_abits0: bool = False,
    auto_alpha_mode: bool = False,
    allow_auto_blend: bool = True,
    skip_zero_uv: bool = False,
    preserve_fx_alpha: bool = False,
    auto_clamp_sampler: bool = False,
) -> list[dict]:
    if not xmesh.positions or not xmesh.faces:
        return []
    if _is_helper_collision_mesh(xmesh.name) or _is_helper_collision_mesh(xmesh.frame_name):
        return []
    if skip_zero_uv and not _xmesh_has_valid_uv_span(xmesh):
        return []

    nv = len(xmesh.positions)
    is_mirrored = bake_world and mat3_det_row(xmesh.world_matrix) < -1e-6
    # Auto-detect inside-out winding on mirrored skinned / unbaked .X meshes (e.g. Hair30/50/90, Upbody580)
    # where 3ds Max exported negative-det vertex indices against outward vertex normals!
    if not bake_world and xmesh.normals and len(xmesh.faces) >= 4:
        has_nf_chk = len(xmesh.normal_faces) == len(xmesh.faces)
        inv_cnt = 0
        chk_cnt = 0
        step_f = max(1, len(xmesh.faces) // 48)
        for fi in range(0, len(xmesh.faces), step_f):
            face = xmesh.faces[fi]
            if len(face) < 3:
                continue
            nf = xmesh.normal_faces[fi] if has_nf_chk and len(xmesh.normal_faces[fi]) == len(face) else face
            i0, i1, i2 = face[0], face[2], face[1]  # Default LH->RH winding
            n0i, n1i, n2i = nf[0], nf[2], nf[1]
            if max(i0, i1, i2) >= nv or max(n0i, n1i, n2i) >= len(xmesh.normals):
                continue
            p0 = xmesh.positions[i0]
            p1 = xmesh.positions[i1]
            p2 = xmesh.positions[i2]
            # Convert to RH (x, y, -z)
            e1 = (p1[0] - p0[0], p1[1] - p0[1], -(p1[2] - p0[2]))
            e2 = (p2[0] - p0[0], p2[1] - p0[1], -(p2[2] - p0[2]))
            cx = e1[1] * e2[2] - e1[2] * e2[1]
            cy = e1[2] * e2[0] - e1[0] * e2[2]
            cz = e1[0] * e2[1] - e1[1] * e2[0]
            if cx * cx + cy * cy + cz * cz < 1e-10:
                continue
            rn0, rn1, rn2 = xmesh.normals[n0i], xmesh.normals[n1i], xmesh.normals[n2i]
            anx = rn0[0] + rn1[0] + rn2[0]
            any_ = rn0[1] + rn1[1] + rn2[1]
            anz = -(rn0[2] + rn1[2] + rn2[2])
            dot = cx * anx + cy * any_ + cz * anz
            chk_cnt += 1
            if dot < -1e-5:
                inv_cnt += 1
        if chk_cnt >= 8 and (inv_cnt / chk_cnt) > 0.68:
            is_mirrored = True
    # Build per-vertex skin weights (top 4 weights normalized) if skinned
    v_joints: list[tuple[int, int, int, int]] | None = None
    v_weights: list[tuple[float, float, float, float]] | None = None
    if bone_name_to_joint is not None and xmesh.skin_weights:
        influences: list[list[tuple[int, float]]] = [[] for _ in range(nv)]
        for sw in xmesh.skin_weights:
            j_idx = bone_name_to_joint.get(sw.bone_name.lower())
            if j_idx is None:
                continue
            for vi, w in zip(sw.indices, sw.weights):
                if 0 <= vi < nv and w > 1e-6:
                    influences[vi].append((j_idx, w))
        v_joints = []
        v_weights = []
        for infl in influences:
            infl.sort(key=lambda pair: pair[1], reverse=True)
            top = infl[:4]
            s = sum(w for _, w in top)
            if s > 1e-6:
                top = [(j, w / s) for j, w in top]
            else:
                top = [(0, 1.0)]
            while len(top) < 4:
                top.append((0, 0.0))
            v_joints.append((top[0][0], top[1][0], top[2][0], top[3][0]))
            v_weights.append((top[0][1], top[1][1], top[2][1], top[3][1]))

    # Group triangles by material index
    by_mat: dict[int, list[tuple[int, int, int, int, int, int]]] = {}
    has_nf = len(xmesh.normal_faces) == len(xmesh.faces) and len(xmesh.normals) > 0
    single_broadcast_mi = xmesh.face_materials[0] if len(xmesh.face_materials) == 1 else 0
    for fi, face in enumerate(xmesh.faces):
        if len(face) < 3:
            continue
        mi = xmesh.face_materials[fi] if fi < len(xmesh.face_materials) else single_broadcast_mi
        nf = xmesh.normal_faces[fi] if has_nf and len(xmesh.normal_faces[fi]) == len(face) else face
        bucket = by_mat.setdefault(mi, [])
        # Fan triangulation + LH->RH winding flip (0, k+1, k); reverse back if baked mirror matrix (det < 0)
        for k in range(1, len(face) - 1):
            if is_mirrored:
                bucket.append((face[0], face[k], face[k + 1], nf[0], nf[k], nf[k + 1]))
            else:
                bucket.append((face[0], face[k + 1], face[k], nf[0], nf[k + 1], nf[k]))

    primitives: list[dict] = []
    for mi, tris in sorted(by_mat.items()):
        if not tris:
            continue
        pos_data = bytearray()
        nrm_data = bytearray()
        uv_data = bytearray()
        jnt_data = bytearray()
        wgt_data = bytearray()
        idx_data = bytearray()

        vert_map: dict[tuple[int, int], int] = {}
        min_p = [1e30, 1e30, 1e30]
        max_p = [-1e30, -1e30, -1e30]
        min_uv = [1e30, 1e30]
        max_uv = [-1e30, -1e30]
        vcount = 0

        for v0, v1, v2, n0, n1, n2 in tris:
            for vi, ni in ((v0, n0), (v1, n1), (v2, n2)):
                if vi >= nv:
                    continue
                key = (vi, ni)
                out_i = vert_map.get(key)
                if out_i is None:
                    out_i = vcount
                    vert_map[key] = out_i
                    vcount += 1
                    p = xmesh.positions[vi]
                    if bake_world:
                        p = transform_point_row(p, xmesh.world_matrix)
                    px, py, pz = p[0] * scale_factor, p[1] * scale_factor, -p[2] * scale_factor
                    pos_data.extend(struct.pack("<3f", px, py, pz))
                    for ci, cv in enumerate((px, py, pz)):
                        if cv < min_p[ci]:
                            min_p[ci] = cv
                        if cv > max_p[ci]:
                            max_p[ci] = cv

                    nrm = xmesh.normals[ni] if 0 <= ni < len(xmesh.normals) else (0.0, 1.0, 0.0)
                    if bake_world:
                        nrm = transform_normal_row(nrm, xmesh.world_matrix)
                    nrm_data.extend(struct.pack("<3f", nrm[0], nrm[1], -nrm[2]))

                    uv = xmesh.uvs[vi] if vi < len(xmesh.uvs) else (0.0, 0.0)
                    if uv[0] < min_uv[0]:
                        min_uv[0] = uv[0]
                    if uv[0] > max_uv[0]:
                        max_uv[0] = uv[0]
                    if uv[1] < min_uv[1]:
                        min_uv[1] = uv[1]
                    if uv[1] > max_uv[1]:
                        max_uv[1] = uv[1]
                    uv_data.extend(struct.pack("<2f", uv[0], uv[1]))

                    if v_joints is not None and v_weights is not None:
                        jnt_data.extend(struct.pack("<4H", *v_joints[vi]))
                        wgt_data.extend(struct.pack("<4f", *v_weights[vi]))
                idx_data.extend(struct.pack("<I", out_i))

        if vcount == 0 or not idx_data:
            continue
        # Skip degenerate zero-span primitives (e.g. hidden rest-scale-0 particle submeshes)
        if max(max_p[0] - min_p[0], max_p[1] - min_p[1], max_p[2] - min_p[2]) < 1e-4:
            continue

        pos_acc = gb.add_accessor(bytes(pos_data), 5126, vcount, "VEC3", target=34962, min_vals=min_p, max_vals=max_p)
        nrm_acc = gb.add_accessor(bytes(nrm_data), 5126, vcount, "VEC3", target=34962)
        uv_acc = gb.add_accessor(bytes(uv_data), 5126, vcount, "VEC2", target=34962)
        idx_acc = gb.add_accessor(bytes(idx_data), 5125, len(idx_data) // 4, "SCALAR", target=34963)
        attrs = {"POSITION": pos_acc, "NORMAL": nrm_acc, "TEXCOORD_0": uv_acc}
        if v_joints is not None and v_weights is not None:
            attrs["JOINTS_0"] = gb.add_accessor(bytes(jnt_data), 5123, vcount, "VEC4", target=34962)
            attrs["WEIGHTS_0"] = gb.add_accessor(bytes(wgt_data), 5126, vcount, "VEC4", target=34962)

        xmat = xmesh.materials[mi] if 0 <= mi < len(xmesh.materials) else None
        tex_idx = None
        diffuse = (1.0, 1.0, 1.0, 1.0)
        mname = f"{xmesh.name}_m{mi}"
        tex_name = xmat.texture if (xmat is not None and xmat.texture) else None
        used_fallback_tex = False
        if tex_name is None:
            # Inherit primary mesh texture if an auxiliary face slot omitted its texture filename
            fallback_mat = next((m for m in xmesh.materials if m.texture), None)
            if fallback_mat is not None:
                tex_name = fallback_mat.texture
                used_fallback_tex = True
        if xmat is not None and not used_fallback_tex:
            diffuse = xmat.diffuse
        if tex_name:
            wrap_mode: int | None = None
            if auto_clamp_sampler:
                needs_repeat = (
                    min_uv[0] < -0.02
                    or max_uv[0] > 1.02
                    or min_uv[1] < -0.02
                    or max_uv[1] > 1.02
                )
                wrap_mode = 10497 if needs_repeat else 33071
            tex_idx = gb.add_png_texture(
                tex_name,
                tex_loader(tex_name),
                premultiply_alpha=premultiply_alpha,
                opaque_abits0=opaque_abits0,
                preserve_fx_alpha=preserve_fx_alpha,
                wrap_mode=wrap_mode,
            )
            mname = tex_name
        mat_alpha_mode: str | None = None
        if auto_alpha_mode:
            if tex_idx is not None:
                detected = gb._tex_alpha_mode.get(tex_idx, "OPAQUE")
                if detected == "BLEND" and not allow_auto_blend:
                    detected = "MASK"
                mat_alpha_mode = detected
            else:
                mat_alpha_mode = "OPAQUE"
        mat_idx = gb.add_material(mname, diffuse, tex_idx, alpha_blend=alpha_blend, alpha_mode=mat_alpha_mode)
        primitives.append({"attributes": attrs, "indices": idx_acc, "material": mat_idx})
    return primitives


def export_static_world_glb(
    entries: list[tuple[str, list[XMesh], bool]],
    tex_loader: Callable[[str], bytes | None],
    scale_factor: float = 0.01,
) -> bytes:
    """Exports a collection of DirectX .Y static world meshes into one glTF 2.0 GLB."""
    gb = _GlbBuilder()
    scene_nodes: list[int] = []
    for obj_name, xmeshes, alpha_blend in entries:
        prims: list[dict] = []
        for xm in xmeshes:
            prims.extend(_mesh_to_primitives(gb, xm, tex_loader, bake_world=True, alpha_blend=alpha_blend, scale_factor=scale_factor))
        if not prims:
            continue
        mesh_idx = len(gb.meshes)
        gb.meshes.append({"name": obj_name, "primitives": prims})
        node_idx = len(gb.nodes)
        gb.nodes.append({"name": obj_name, "mesh": mesh_idx})
        scene_nodes.append(node_idx)
    return gb.finish_glb(scene_nodes)


def _d3dx_euler_deg_to_gltf_quat(rx_deg: float, ry_deg: float, rz_deg: float) -> tuple[float, float, float, float]:
    """Converts D3DX left-handed Euler degrees (Pitch X, Yaw Y, Roll Z -> Rz*Rx*Ry row-major) to glTF RH quaternion."""
    rx, ry, rz = math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)

    # Row-major D3DX rotation matrices: R_z * R_x * R_y (D3DXMatrixRotationYawPitchRoll)
    def mul4(a: list[float], b: list[float]) -> list[float]:
        out = [0.0] * 16
        for r in range(4):
            for c in range(4):
                out[r * 4 + c] = sum(a[r * 4 + k] * b[k * 4 + c] for k in range(4))
        return out

    m_x = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1]
    m_y = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]
    m_z = [cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    m_lh = mul4(mul4(m_z, m_x), m_y)
    m_gltf = d3dx_mat_to_gltf_col_major(tuple(m_lh))
    _, quat, _ = decompose_gltf_mat4(m_gltf)
    return quat


def export_positioned_world_glb(
    mesh_catalog: dict[str, list[XMesh]],
    instances: list[dict],
    tex_loader: Callable[[str], bytes | None],
    scale_factor: float = 0.01,
) -> bytes:
    """Exports placed DirectX .Y world objects & SkyDomes into one glTF 2.0 GLB with mesh instancing.

    Each instance dict may contain:
      - `name`: node display name
      - `mesh_key`: key into `mesh_catalog`
      - `alpha_blend`: bool
      - `pos`: (x, y, z) in D3DX cm coordinates (converted via `(x*s, y*s, -z*s)`)
      - `rot_deg`: (rx, ry, rz) in D3DX degrees
      - `scale`: (sx, sy, sz)
    """
    gb = _GlbBuilder()
    scene_nodes: list[int] = []
    built_mesh_cache: dict[tuple[str, bool], int | None] = {}

    for inst in instances:
        mesh_key = str(inst["mesh_key"])
        alpha_blend = bool(inst.get("alpha_blend", False))
        cache_k = (mesh_key.lower(), alpha_blend)
        if cache_k not in built_mesh_cache:
            xmeshes = mesh_catalog.get(mesh_key, [])
            prims: list[dict] = []
            for xm in xmeshes:
                prims.extend(
                    _mesh_to_primitives(
                        gb,
                        xm,
                        tex_loader,
                        bake_world=True,
                        alpha_blend=alpha_blend,
                        scale_factor=scale_factor,
                    )
                )
            if prims:
                mesh_idx = len(gb.meshes)
                gb.meshes.append({"name": mesh_key, "primitives": prims})
                built_mesh_cache[cache_k] = mesh_idx
            else:
                built_mesh_cache[cache_k] = None

        mesh_idx = built_mesh_cache[cache_k]
        if mesh_idx is None:
            continue

        node: dict = {"name": str(inst.get("name", mesh_key)), "mesh": mesh_idx}
        px, py, pz = inst.get("pos", (0.0, 0.0, 0.0))
        if abs(px) > 1e-4 or abs(py) > 1e-4 or abs(pz) > 1e-4:
            node["translation"] = [round(px * scale_factor, 5), round(py * scale_factor, 5), round(-pz * scale_factor, 5)]
        rx, ry, rz = inst.get("rot_deg", (0.0, 0.0, 0.0))
        if abs(rx) > 1e-4 or abs(ry) > 1e-4 or abs(rz) > 1e-4:
            q = _d3dx_euler_deg_to_gltf_quat(rx, ry, rz)
            node["rotation"] = [round(q[0], 6), round(q[1], 6), round(q[2], 6), round(q[3], 6)]
        sx, sy, sz = inst.get("scale", (1.0, 1.0, 1.0))
        if abs(sx - 1.0) > 1e-4 or abs(sy - 1.0) > 1e-4 or abs(sz - 1.0) > 1e-4:
            node["scale"] = [round(sx, 5), round(sy, 5), round(sz, 5)]

        node_idx = len(gb.nodes)
        gb.nodes.append(node)
        scene_nodes.append(node_idx)

    return gb.finish_glb(scene_nodes)


def _quat_slerp(
    q0: tuple[float, float, float, float],
    q1: tuple[float, float, float, float],
    t: float,
) -> tuple[float, float, float, float]:
    """Shortest-arc spherical linear interpolation between unit quaternions."""
    x0, y0, z0, w0 = q0
    x1, y1, z1, w1 = q1
    dot = x0 * x1 + y0 * y1 + z0 * z1 + w0 * w1
    if dot < 0.0:
        x1, y1, z1, w1 = -x1, -y1, -z1, -w1
        dot = -dot
    if dot > 0.9995:
        rx = x0 + t * (x1 - x0)
        ry = y0 + t * (y1 - y0)
        rz = z0 + t * (z1 - z0)
        rw = w0 + t * (w1 - w0)
        n = math.sqrt(rx * rx + ry * ry + rz * rz + rw * rw)
        return (rx / n, ry / n, rz / n, rw / n) if n > 1e-8 else (0.0, 0.0, 0.0, 1.0)
    theta_0 = math.acos(max(-1.0, min(1.0, dot)))
    sin_0 = math.sin(theta_0)
    s0 = math.sin((1.0 - t) * theta_0) / sin_0
    s1 = math.sin(t * theta_0) / sin_0
    rx = s0 * x0 + s1 * x1
    ry = s0 * y0 + s1 * y1
    rz = s0 * z0 + s1 * z1
    rw = s0 * w0 + s1 * w1
    n = math.sqrt(rx * rx + ry * ry + rz * rz + rw * rw)
    return (rx / n, ry / n, rz / n, rw / n) if n > 1e-8 else (0.0, 0.0, 0.0, 1.0)


def _close_loop_translations(
    vals: list[tuple[float, float, float]],
) -> list[tuple[float, float, float]]:
    """Smoothly feathers the tail of a looping idle translation track onto keyframe 0."""
    n = len(vals)
    if n < 3:
        return vals
    dx = vals[-1][0] - vals[0][0]
    dy = vals[-1][1] - vals[0][1]
    dz = vals[-1][2] - vals[0][2]
    if math.sqrt(dx * dx + dy * dy + dz * dz) < 1e-4:
        out = list(vals)
        out[-1] = vals[0]
        return out
    blend_len = max(2, min(6, n // 8))
    out = list(vals)
    for k in range(blend_len):
        idx = n - blend_len + k
        u = (k + 1) / blend_len
        w = 0.5 - 0.5 * math.cos(math.pi * u)  # C1 cosine ease-in
        vx, vy, vz = out[idx]
        out[idx] = (
            vx + (vals[0][0] - vx) * w,
            vy + (vals[0][1] - vy) * w,
            vz + (vals[0][2] - vz) * w,
        )
    out[-1] = vals[0]
    return out


def _close_loop_quaternions(
    quats: list[tuple[float, float, float, float]],
    is_nub: bool = False,
) -> list[tuple[float, float, float, float]]:
    """Enforces shortest-arc continuity, suppresses Nub 180-deg spikes, and closes loop seam to 0 deg."""
    n = len(quats)
    if n == 0:
        return quats
    # First pass: hemisphere continuity + Nub degenerate spike clamp
    out: list[tuple[float, float, float, float]] = [quats[0]]
    for i in range(1, n):
        gq = quats[i]
        prev = out[-1]
        dot = prev[0] * gq[0] + prev[1] * gq[1] + prev[2] * gq[2] + prev[3] * gq[3]
        if dot < 0.0:
            gq = (-gq[0], -gq[1], -gq[2], -gq[3])
            dot = -dot
        if is_nub and dot < 0.5:  # > 120 deg jump on zero-vertex end-effector Nub
            gq = prev
        out.append(gq)

    if n < 3:
        return out

    # Align target q0 to the hemisphere of out[-1]
    q0 = out[0]
    qend = out[-1]
    dot_end = q0[0] * qend[0] + q0[1] * qend[1] + q0[2] * qend[2] + q0[3] * qend[3]
    q_target = (-q0[0], -q0[1], -q0[2], -q0[3]) if dot_end < 0.0 else q0
    seam_deg = math.degrees(2.0 * math.acos(min(1.0, abs(dot_end))))
    if seam_deg > 0.05:
        blend_len = max(2, min(6, n // 8))
        for k in range(blend_len):
            idx = n - blend_len + k
            u = (k + 1) / blend_len
            w = 0.5 - 0.5 * math.cos(math.pi * u)
            out[idx] = _quat_slerp(out[idx], q_target, w)
    out[-1] = q_target

    # Final hemisphere continuity guarantee across every adjacent pair
    for i in range(1, n):
        prev = out[i - 1]
        cur = out[i]
        if prev[0] * cur[0] + prev[1] * cur[1] + prev[2] * cur[2] + prev[3] * cur[3] < 0.0:
            out[i] = (-cur[0], -cur[1], -cur[2], -cur[3])
    return out


def export_skinned_character_glb(
    ksm: KsmFile,
    equipment_parts: list[tuple[str, list[XMesh]]],
    weapon_parts: list[tuple[str, str, list[XMesh]]],
    tex_loader: Callable[[str], bytes | None],
    scale_factor: float = 0.01,
    extra_clips: list | None = None,
    strip_root_xz_clips: set[str] | None = None,
    loop_close_clips: set[str] | None = None,
) -> bytes:
    """Exports a KSM skeleton + modular skinned .X equipment + attached weapon + KAC animations to GLB 2.0."""
    gb = _GlbBuilder()

    # 1. Root wrapper node scaling Elsword cm-units -> meter-scale cleanly!
    root_idx = len(gb.nodes)
    gb.nodes.append({"name": "Elsword_Root", "scale": [scale_factor, scale_factor, scale_factor], "children": []})

    # 2. Build bone hierarchy nodes (node index = 1 + bone.index)
    bone_node_base = len(gb.nodes)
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
        safe_bname = b.name if b.name else f"Bone_Unnamed_{b.index}"
        bone_name_to_joint[safe_bname.lower()] = b.index
        joint_nodes.append(nidx)
        mat_col = d3dx_mat_to_gltf_col_major(b.local_matrix_row_major)
        node: dict = {"name": safe_bname}
        # Preserve full TRS (translation + rotation + scale) for non-identity KSM rest bones
        # (critical for Epic NPC rigs where 48-61 bones carry non-identity rest orientations!)
        if any(abs(mat_col[i] - (1.0 if i in (0, 5, 10, 15) else 0.0)) > 1e-5 for i in range(16)):
            t_vec, r_quat, s_vec = decompose_gltf_mat4(mat_col)
            if any(abs(v) > 1e-5 for v in t_vec):
                node["translation"] = [round(t_vec[0], 6), round(t_vec[1], 6), round(t_vec[2], 6)]
            if abs(r_quat[0]) > 1e-5 or abs(r_quat[1]) > 1e-5 or abs(r_quat[2]) > 1e-5 or abs(r_quat[3] - 1.0) > 1e-5:
                node["rotation"] = [round(r_quat[0], 6), round(r_quat[1], 6), round(r_quat[2], 6), round(r_quat[3], 6)]
            if any(abs(v - 1.0) > 1e-4 for v in s_vec):
                node["scale"] = [round(s_vec[0], 6), round(s_vec[1], 6), round(s_vec[2], 6)]
        ch = children_by_bone.get(b.index)
        if ch:
            node["children"] = [bone_node_base + ci for ci in ch]
        gb.nodes.append(node)

    gb.nodes[root_idx]["children"].extend([bone_node_base + ri for ri in root_bones])

    # 3 & 4. Export each modular skinned equipment part (Hair, Face, UpBody, LowBody, Hand, Foot)
    # Each part gets its own glTF `skin` referencing the SAME shared 68-bone `joints` array so
    # parts authored in different local origins (e.g., Hair vs Face both bound to Bip01_Head)
    # preserve their exact per-part `SkinWeights.matrixOffset` inverseBindMatrices!
    for part_name, xmeshes in equipment_parts:
        part_ibms: list[list[float]] = [
            [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0]
            for _ in ksm.bones
        ]
        prims: list[dict] = []
        for xm in xmeshes:
            if not xm.skin_weights:
                continue
            for sw in xm.skin_weights:
                j = bone_name_to_joint.get(sw.bone_name.lower())
                if j is not None:
                    part_ibms[j] = d3dx_mat_to_gltf_col_major(sw.matrix_offset)
            prims.extend(
                _mesh_to_primitives(
                    gb, xm, tex_loader,
                    bake_world=False,
                    alpha_blend=False,
                    bone_name_to_joint=bone_name_to_joint,
                    scale_factor=1.0,
                )
            )
        if not prims:
            continue
        ibm_bytes = bytearray()
        for m in part_ibms:
            ibm_bytes.extend(struct.pack("<16f", *m))
        ibm_acc = gb.add_accessor(bytes(ibm_bytes), 5126, len(part_ibms), "MAT4")
        part_skin_idx = len(gb.skins)
        gb.skins.append({
            "name": f"{part_name}_Skin",
            "inverseBindMatrices": ibm_acc,
            "joints": joint_nodes,
            "skeleton": bone_node_base,
        })
        midx = len(gb.meshes)
        gb.meshes.append({"name": part_name, "primitives": prims})
        nidx = len(gb.nodes)
        gb.nodes.append({"name": part_name, "mesh": midx, "skin": part_skin_idx})
        gb.nodes[root_idx]["children"].append(nidx)

    # 5. Attach rigid weapon/prop mesh directly to its target bone (named dummy bone OR exact KSM `__bone_idx:<N>`)
    # Filter out untextured 24-vert TraceStart/TraceEnd helper cubes.
    for wname, attach_bone, xmeshes in weapon_parts:
        is_exact_ksm_bone = attach_bone.startswith("__bone_idx:")
        prims = []
        for xm in xmeshes:
            if not any(m.texture for m in xm.materials):
                continue
            # Rigid KSM embedded meshes are already in their owning bone's local space — do NOT double-bake local_matrix!
            prims.extend(
                _mesh_to_primitives(
                    gb,
                    xm,
                    tex_loader,
                    bake_world=not is_exact_ksm_bone,
                    alpha_blend=False,
                    scale_factor=1.0,
                )
            )
        if not prims:
            continue
        midx = len(gb.meshes)
        gb.meshes.append({"name": wname, "primitives": prims})
        nidx = len(gb.nodes)
        gb.nodes.append({"name": wname, "mesh": midx})
        if is_exact_ksm_bone:
            bi = int(attach_bone.split(":", 1)[1])
            parent_j = bi if 0 <= bi < len(ksm.bones) else None
        else:
            parent_j = bone_name_to_joint.get(attach_bone.lower())
        parent_node = (bone_node_base + parent_j) if parent_j is not None else root_idx
        gb.nodes[parent_node].setdefault("children", []).append(nidx)

    # 6. Export ALL verified KAC v0x0100 animation clips (field movement + merged SwordMan combat/skill clips)
    all_clips = list(ksm.clips)
    seen_clip_names = {c.name for c in all_clips}
    if extra_clips:
        for ec in extra_clips:
            if ec.name not in seen_clip_names:
                all_clips.append(ec)
                seen_clip_names.add(ec.name)

    bip01_bone_idx = bone_name_to_joint.get("bip01", -1)
    strip_set = strip_root_xz_clips or set()
    loop_close_set = loop_close_clips or set()

    time_acc_cache: dict[bytes, int] = {}

    def _get_time_accessor(times: list[float]) -> int:
        raw_t = struct.pack(f"<{len(times)}f", *times)
        cached = time_acc_cache.get(raw_t)
        if cached is not None:
            return cached
        acc_idx = gb.add_accessor(
            raw_t,
            5126,
            len(times),
            "SCALAR",
            min_vals=[min(times)],
            max_vals=[max(times)],
        )
        time_acc_cache[raw_t] = acc_idx
        return acc_idx

    for clip in all_clips:
        tps = clip.ticks_per_second if clip.ticks_per_second > 0 else 4800.0
        channels: list[dict] = []
        samplers: list[dict] = []
        strip_this_clip = clip.name in strip_set
        close_loop_this_clip = clip.name in loop_close_set
        for trk in clip.tracks:
            if not (0 <= trk.bone_index < len(ksm.bones)):
                continue
            target_node = bone_node_base + trk.bone_index
            bone_name = ksm.bones[trk.bone_index].name
            is_nub = bone_name.endswith("Nub")

            # Translation track (lossless constant-endpoint collapse + shared time accessor)
            if trk.trans_keys:
                times = [t / tps for t, _ in trk.trans_keys]
                strip_xz = strip_this_clip and trk.bone_index == bip01_bone_idx
                t_vals: list[tuple[float, float, float]] = []
                for _, (tx, ty, tz) in trk.trans_keys:
                    if strip_xz:
                        # Preserve authentic vertical hop/slam (ty); forward rail lunge is applied
                        # via the 2.5D LineMap physics engine using exported root_motion_x curves.
                        t_vals.append((0.0, ty, 0.0))
                    else:
                        t_vals.append((tx, ty, -tz))
                if close_loop_this_clip:
                    t_vals = _close_loop_translations(t_vals)
                if len(t_vals) > 2:
                    v0 = t_vals[0]
                    if all(abs(v[0] - v0[0]) < 1e-5 and abs(v[1] - v0[1]) < 1e-5 and abs(v[2] - v0[2]) < 1e-5 for v in t_vals):
                        times = [times[0], times[-1]]
                        t_vals = [v0, v0]
                t_acc = _get_time_accessor(times)
                v_bytes = bytearray()
                for vx, vy, vz in t_vals:
                    v_bytes.extend(struct.pack("<3f", vx, vy, vz))
                v_acc = gb.add_accessor(bytes(v_bytes), 5126, len(times), "VEC3")
                s_idx = len(samplers)
                samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                channels.append({"sampler": s_idx, "target": {"node": target_node, "path": "translation"}})

            # Rotation track (verified D3DX -> glTF quaternion conversion: (+x, +y, -z, +w))
            if trk.rot_keys:
                times = [t / tps for t, _ in trk.rot_keys]
                g_quats = [d3dx_quat_to_gltf(q) for _, q in trk.rot_keys]
                if close_loop_this_clip:
                    g_quats = _close_loop_quaternions(g_quats, is_nub=is_nub)
                else:
                    # Enforce shortest-arc quaternion continuity between consecutive keys
                    for i in range(1, len(g_quats)):
                        prev_q = g_quats[i - 1]
                        gq = g_quats[i]
                        dot = prev_q[0]*gq[0] + prev_q[1]*gq[1] + prev_q[2]*gq[2] + prev_q[3]*gq[3]
                        if dot < 0.0:
                            g_quats[i] = (-gq[0], -gq[1], -gq[2], -gq[3])
                if len(g_quats) > 2:
                    q0 = g_quats[0]
                    if all(
                        abs(q[0] - q0[0]) < 1e-5
                        and abs(q[1] - q0[1]) < 1e-5
                        and abs(q[2] - q0[2]) < 1e-5
                        and abs(q[3] - q0[3]) < 1e-5
                        for q in g_quats
                    ):
                        times = [times[0], times[-1]]
                        g_quats = [q0, q0]
                t_acc = _get_time_accessor(times)
                v_bytes = bytearray()
                for gq in g_quats:
                    v_bytes.extend(struct.pack("<4f", *gq))
                v_acc = gb.add_accessor(bytes(v_bytes), 5126, len(times), "VEC4")
                s_idx = len(samplers)
                samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                channels.append({"sampler": s_idx, "target": {"node": target_node, "path": "rotation"}})

            # Scale track (skip constant identity [1,1,1] per glTF 2.0 spec; collapse constant non-identity)
            if trk.scale_keys:
                s_vals = [v for _, v in trk.scale_keys]
                is_identity = all(
                    abs(v[0] - 1.0) < 1e-5 and abs(v[1] - 1.0) < 1e-5 and abs(v[2] - 1.0) < 1e-5
                    for v in s_vals
                )
                if not is_identity:
                    times = [t / tps for t, _ in trk.scale_keys]
                    if len(s_vals) > 2:
                        s0 = s_vals[0]
                        if all(abs(v[0] - s0[0]) < 1e-5 and abs(v[1] - s0[1]) < 1e-5 and abs(v[2] - s0[2]) < 1e-5 for v in s_vals):
                            times = [times[0], times[-1]]
                            s_vals = [s0, s0]
                    t_acc = _get_time_accessor(times)
                    v_bytes = bytearray()
                    for sx, sy, sz in s_vals:
                        v_bytes.extend(struct.pack("<3f", sx, sy, sz))
                    v_acc = gb.add_accessor(bytes(v_bytes), 5126, len(times), "VEC3")
                    s_idx = len(samplers)
                    samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                    channels.append({"sampler": s_idx, "target": {"node": target_node, "path": "scale"}})

        if channels:
            gb.animations.append({"name": clip.name, "channels": channels, "samplers": samplers})

    return gb.finish_glb([root_idx])


def _prune_vec3_track(
    times: list[float],
    vals: list[tuple[float, float, float]],
    eps: float = 0.05,
) -> tuple[list[float], list[tuple[float, float, float]]]:
    """Losslessly collapses constant and linearly-interpolatable interior VEC3 keyframes within `eps`."""
    n = len(vals)
    if n <= 2:
        return times, vals
    v0 = vals[0]
    if all(
        abs(v[0] - v0[0]) < eps and abs(v[1] - v0[1]) < eps and abs(v[2] - v0[2]) < eps
        for v in vals[1:]
    ):
        return [times[0], times[-1]], [v0, v0]
    out_t = [times[0]]
    out_v = [vals[0]]
    for i in range(1, n - 1):
        t0, a = out_t[-1], out_v[-1]
        t1, b = times[i], vals[i]
        t2, c = times[i + 1], vals[i + 1]
        u = (t1 - t0) / max(1e-6, t2 - t0)
        ix = a[0] + (c[0] - a[0]) * u
        iy = a[1] + (c[1] - a[1]) * u
        iz = a[2] + (c[2] - a[2]) * u
        if max(abs(b[0] - ix), abs(b[1] - iy), abs(b[2] - iz)) > eps:
            out_t.append(t1)
            out_v.append(b)
    out_t.append(times[-1])
    out_v.append(vals[-1])
    return out_t, out_v


def _prune_quat_track(
    times: list[float],
    quats: list[tuple[float, float, float, float]],
    eps_deg: float = 0.25,
) -> tuple[list[float], list[tuple[float, float, float, float]]]:
    """Losslessly collapses constant and SLERP-interpolatable interior quaternion keyframes within `eps_deg`."""
    n = len(quats)
    if n <= 2:
        return times, quats
    q0 = quats[0]
    if all(
        2.0 * math.degrees(math.acos(min(1.0, abs(q[0]*q0[0] + q[1]*q0[1] + q[2]*q0[2] + q[3]*q0[3])))) < eps_deg
        for q in quats[1:]
    ):
        return [times[0], times[-1]], [q0, q0]
    out_t = [times[0]]
    out_q = [quats[0]]
    for i in range(1, n - 1):
        t0, a = out_t[-1], out_q[-1]
        t1, b = times[i], quats[i]
        t2, c = times[i + 1], quats[i + 1]
        u = (t1 - t0) / max(1e-6, t2 - t0)
        interp = _quat_slerp(a, c, u)
        dot = abs(b[0]*interp[0] + b[1]*interp[1] + b[2]*interp[2] + b[3]*interp[3])
        if 2.0 * math.degrees(math.acos(min(1.0, dot))) > eps_deg:
            out_t.append(t1)
            out_q.append(b)
    out_t.append(times[-1])
    out_q.append(quats[-1])
    return out_t, out_q


def export_pose_pack_glb(
    ksm: KsmFile,
    clips: list,
    strip_root_xz_clips: set[str] | None = None,
    loop_close_clips: set[str] | None = None,
    scale_factor: float = 0.01,
) -> bytes:
    """Exports a lightweight Animation-Only glTF 2.0 GLB (0 meshes, 0 textures, 0 skins) whose
    node names match `field_<hero>.glb` and `lobby_<hero>.glb` 1:1 with epsilon keyframe pruning."""
    gb = _GlbBuilder()
    root_idx = len(gb.nodes)
    gb.nodes.append({"name": "Elsword_Root", "scale": [scale_factor, scale_factor, scale_factor], "children": []})

    bone_node_base = len(gb.nodes)
    children_by_bone: dict[int, list[int]] = {}
    root_bones: list[int] = []
    bip01_bone_idx = -1
    pelvis_bone_idx = -1
    for b in ksm.bones:
        bl = (b.name or "").lower()
        if bl == "bip01":
            bip01_bone_idx = b.index
        elif bl == "bip01_pelvis":
            pelvis_bone_idx = b.index
        if 0 <= b.parent_index < len(ksm.bones):
            children_by_bone.setdefault(b.parent_index, []).append(b.index)
        else:
            root_bones.append(b.index)

    for b in ksm.bones:
        safe_bname = b.name if b.name else f"Bone_Unnamed_{b.index}"
        node: dict = {"name": safe_bname}
        ch = children_by_bone.get(b.index)
        if ch:
            node["children"] = [bone_node_base + ci for ci in ch]
        gb.nodes.append(node)
    gb.nodes[root_idx]["children"].extend([bone_node_base + ri for ri in root_bones])

    strip_set = strip_root_xz_clips or set()
    loop_close_set = loop_close_clips or set()
    time_acc_cache: dict[bytes, int] = {}

    def _get_time_acc(times: list[float]) -> int:
        raw_t = struct.pack(f"<{len(times)}f", *times)
        cached = time_acc_cache.get(raw_t)
        if cached is not None:
            return cached
        acc_idx = gb.add_accessor(raw_t, 5126, len(times), "SCALAR", min_vals=[min(times)], max_vals=[max(times)])
        time_acc_cache[raw_t] = acc_idx
        return acc_idx

    for clip in clips:
        tps = clip.ticks_per_second if clip.ticks_per_second > 0 else 4800.0
        channels: list[dict] = []
        samplers: list[dict] = []
        strip_this = clip.name in strip_set
        close_this = clip.name in loop_close_set

        for trk in clip.tracks:
            if not (0 <= trk.bone_index < len(ksm.bones)):
                continue
            target_node = bone_node_base + trk.bone_index
            bone_name = ksm.bones[trk.bone_index].name
            is_nub = bone_name.endswith("Nub")

            if trk.trans_keys:
                times = [t / tps for t, _ in trk.trans_keys]
                lock_xz = strip_this and (trk.bone_index == bip01_bone_idx or trk.bone_index == pelvis_bone_idx)
                t0_x = trk.trans_keys[0][1][0]
                t0_z = -trk.trans_keys[0][1][2]
                t_vals = [
                    (t0_x, ty, t0_z) if lock_xz else (tx, ty, -tz)
                    for _, (tx, ty, tz) in trk.trans_keys
                ]
                if close_this:
                    t_vals = _close_loop_translations(t_vals)
                times, t_vals = _prune_vec3_track(times, t_vals, eps=0.05)
                t_acc = _get_time_acc(times)
                v_b = bytearray()
                for vx, vy, vz in t_vals:
                    v_b.extend(struct.pack("<3f", vx, vy, vz))
                v_acc = gb.add_accessor(bytes(v_b), 5126, len(times), "VEC3")
                s_idx = len(samplers)
                samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                channels.append({"sampler": s_idx, "target": {"node": target_node, "path": "translation"}})

            if trk.rot_keys:
                times = [t / tps for t, _ in trk.rot_keys]
                g_quats = [d3dx_quat_to_gltf(q) for _, q in trk.rot_keys]
                if close_this:
                    g_quats = _close_loop_quaternions(g_quats, is_nub=is_nub)
                else:
                    for i in range(1, len(g_quats)):
                        prev_q = g_quats[i - 1]
                        gq = g_quats[i]
                        if prev_q[0]*gq[0] + prev_q[1]*gq[1] + prev_q[2]*gq[2] + prev_q[3]*gq[3] < 0.0:
                            g_quats[i] = (-gq[0], -gq[1], -gq[2], -gq[3])
                times, g_quats = _prune_quat_track(times, g_quats, eps_deg=0.25)
                # Re-ensure shortest-arc continuity after interior pruning
                for i in range(1, len(g_quats)):
                    prev_q = g_quats[i - 1]
                    gq = g_quats[i]
                    if prev_q[0]*gq[0] + prev_q[1]*gq[1] + prev_q[2]*gq[2] + prev_q[3]*gq[3] < 0.0:
                        g_quats[i] = (-gq[0], -gq[1], -gq[2], -gq[3])
                t_acc = _get_time_acc(times)
                v_b = bytearray()
                for gq in g_quats:
                    v_b.extend(struct.pack("<4f", *gq))
                v_acc = gb.add_accessor(bytes(v_b), 5126, len(times), "VEC4")
                s_idx = len(samplers)
                samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                channels.append({"sampler": s_idx, "target": {"node": target_node, "path": "rotation"}})

            if trk.scale_keys:
                s_vals = [v for _, v in trk.scale_keys]
                if not all(abs(v[0] - 1.0) < 1e-4 and abs(v[1] - 1.0) < 1e-4 and abs(v[2] - 1.0) < 1e-4 for v in s_vals):
                    times = [t / tps for t, _ in trk.scale_keys]
                    times, s_vals = _prune_vec3_track(times, s_vals, eps=0.003)
                    t_acc = _get_time_acc(times)
                    v_b = bytearray()
                    for sx, sy, sz in s_vals:
                        v_b.extend(struct.pack("<3f", sx, sy, sz))
                    v_acc = gb.add_accessor(bytes(v_b), 5126, len(times), "VEC3")
                    s_idx = len(samplers)
                    samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                    channels.append({"sampler": s_idx, "target": {"node": target_node, "path": "scale"}})

        if channels:
            gb.animations.append({"name": clip.name, "channels": channels, "samplers": samplers})

    return gb.finish_glb([root_idx])


_HIDDEN_FX_FRAME_TOKENS = ("attack_line", "trace_start", "trace_end", "collision", "hitbox")


def _is_hidden_fx_frame(name: str) -> bool:
    nl = name.lower()
    return any(tok in nl for tok in _HIDDEN_FX_FRAME_TOKENS)


def export_animated_effect_glb(
    xscene: XScene,
    tex_loader: Callable[[str], bytes | None],
    scale_factor: float = 0.01,
) -> tuple[bytes, int, int]:
    """Exports an animated DirectX .X skill effect scene (Frame tree + AnimationSet) to glTF 2.0 GLB.

    Filters out untextured 3ds Max dummy/hitbox cubes (`ATTACK_LINE_*`, `TRACE_*`, `tex=[None]`),
    preserves exact Frame hierarchy and decomposes rest + keyframed AnimationKey transforms
    into clean RH glTF TRS animations. Returns `(glb_bytes, exported_mesh_count, anim_clip_count)`.
    """
    gb = _GlbBuilder()
    root_idx = len(gb.nodes)
    gb.nodes.append({"name": "FX_Root", "scale": [scale_factor, scale_factor, scale_factor], "children": []})

    frame_name_to_node: dict[str, int] = {}
    exported_meshes = [0]

    def build_frame(fr: XFrame, parent_node: int, hidden_ancestor: bool) -> None:
        is_hidden = hidden_ancestor or _is_hidden_fx_frame(fr.name)
        mat_col = d3dx_mat_to_gltf_col_major(fr.local_matrix)
        t, q, s = decompose_gltf_mat4(mat_col)

        node: dict = {
            "name": fr.name or f"frame_{len(gb.nodes)}",
            "translation": [t[0], t[1], t[2]],
            "rotation": [q[0], q[1], q[2], q[3]],
            "scale": [s[0], s[1], s[2]],
        }
        prims: list[dict] = []
        if not is_hidden:
            for xm in fr.meshes:
                # Filter out untextured 3ds Max dummy/hitbox boxes
                if not any(mat.texture for mat in xm.materials):
                    continue
                prims.extend(
                    _mesh_to_primitives(
                        gb,
                        xm,
                        tex_loader,
                        bake_world=False,
                        alpha_blend=True,
                        scale_factor=1.0,
                        premultiply_alpha=False,
                        preserve_fx_alpha=True,
                        auto_clamp_sampler=True,
                    )
                )
        if prims:
            midx = len(gb.meshes)
            gb.meshes.append({"name": fr.name or f"fx_mesh_{midx}", "primitives": prims})
            node["mesh"] = midx
            exported_meshes[0] += 1

        nidx = len(gb.nodes)
        gb.nodes.append(node)
        gb.nodes[parent_node].setdefault("children", []).append(nidx)
        if fr.name:
            frame_name_to_node[fr.name] = nidx
            frame_name_to_node.setdefault(fr.name.lower(), nidx)

        for ch in fr.children:
            build_frame(ch, nidx, is_hidden)

    for rf in xscene.frames:
        build_frame(rf, root_idx, False)

    for xm in xscene.loose_meshes:
        if not any(mat.texture for mat in xm.materials):
            continue
        prims = _mesh_to_primitives(
            gb,
            xm,
            tex_loader,
            bake_world=False,
            alpha_blend=True,
            scale_factor=1.0,
            premultiply_alpha=False,
            preserve_fx_alpha=True,
            auto_clamp_sampler=True,
        )
        if prims:
            midx = len(gb.meshes)
            gb.meshes.append({"name": xm.name or f"fx_loose_{midx}", "primitives": prims})
            nidx = len(gb.nodes)
            gb.nodes.append({"name": xm.name or f"fx_loose_{midx}", "mesh": midx})
            gb.nodes[root_idx]["children"].append(nidx)
            exported_meshes[0] += 1

    # Export DirectX AnimationSets -> real glTF 2.0 TRS animation clips!
    for aset in xscene.anim_sets:
        tps = aset.ticks_per_second if aset.ticks_per_second > 0 else 4800.0
        channels: list[dict] = []
        samplers: list[dict] = []

        for trk in aset.tracks:
            if _is_hidden_fx_frame(trk.frame_name):
                continue
            target_node = frame_name_to_node.get(trk.frame_name)
            if target_node is None:
                target_node = frame_name_to_node.get(trk.frame_name.lower())
            if target_node is None:
                continue

            if trk.mat_keys:
                times = [tk / tps for tk, _ in trk.mat_keys]
                t_acc = gb.add_accessor(
                    struct.pack(f"<{len(times)}f", *times),
                    5126, len(times), "SCALAR",
                    min_vals=[min(times)], max_vals=[max(times)],
                )
                pos_b, rot_b, scl_b = bytearray(), bytearray(), bytearray()
                prev_q = None
                for _, m_row in trk.mat_keys:
                    t, q, s = decompose_gltf_mat4(d3dx_mat_to_gltf_col_major(m_row))
                    if prev_q is not None:
                        if prev_q[0]*q[0] + prev_q[1]*q[1] + prev_q[2]*q[2] + prev_q[3]*q[3] < 0.0:
                            q = (-q[0], -q[1], -q[2], -q[3])
                    prev_q = q
                    pos_b.extend(struct.pack("<3f", *t))
                    rot_b.extend(struct.pack("<4f", *q))
                    scl_b.extend(struct.pack("<3f", *s))
                for path_name, data_b, acc_type in (
                    ("translation", pos_b, "VEC3"),
                    ("rotation", rot_b, "VEC4"),
                    ("scale", scl_b, "VEC3"),
                ):
                    v_acc = gb.add_accessor(bytes(data_b), 5126, len(times), acc_type)
                    s_idx = len(samplers)
                    samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                    channels.append({"sampler": s_idx, "target": {"node": target_node, "path": path_name}})
            else:
                if trk.trans_keys:
                    times = [tk / tps for tk, _ in trk.trans_keys]
                    t_acc = gb.add_accessor(
                        struct.pack(f"<{len(times)}f", *times),
                        5126, len(times), "SCALAR",
                        min_vals=[min(times)], max_vals=[max(times)],
                    )
                    v_b = bytearray()
                    for _, (tx, ty, tz) in trk.trans_keys:
                        v_b.extend(struct.pack("<3f", tx, ty, -tz))
                    v_acc = gb.add_accessor(bytes(v_b), 5126, len(times), "VEC3")
                    s_idx = len(samplers)
                    samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                    channels.append({"sampler": s_idx, "target": {"node": target_node, "path": "translation"}})

                if trk.rot_keys:
                    times = [tk / tps for tk, _ in trk.rot_keys]
                    t_acc = gb.add_accessor(
                        struct.pack(f"<{len(times)}f", *times),
                        5126, len(times), "SCALAR",
                        min_vals=[min(times)], max_vals=[max(times)],
                    )
                    v_b = bytearray()
                    prev_q = None
                    for _, q in trk.rot_keys:
                        gq = d3dx_quat_to_gltf(q)
                        if prev_q is not None:
                            if prev_q[0]*gq[0] + prev_q[1]*gq[1] + prev_q[2]*gq[2] + prev_q[3]*gq[3] < 0.0:
                                gq = (-gq[0], -gq[1], -gq[2], -gq[3])
                        prev_q = gq
                        v_b.extend(struct.pack("<4f", *gq))
                    v_acc = gb.add_accessor(bytes(v_b), 5126, len(times), "VEC4")
                    s_idx = len(samplers)
                    samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                    channels.append({"sampler": s_idx, "target": {"node": target_node, "path": "rotation"}})

                if trk.scale_keys:
                    times = [tk / tps for tk, _ in trk.scale_keys]
                    t_acc = gb.add_accessor(
                        struct.pack(f"<{len(times)}f", *times),
                        5126, len(times), "SCALAR",
                        min_vals=[min(times)], max_vals=[max(times)],
                    )
                    v_b = bytearray()
                    for _, (sx, sy, sz) in trk.scale_keys:
                        v_b.extend(struct.pack("<3f", sx, sy, sz))
                    v_acc = gb.add_accessor(bytes(v_b), 5126, len(times), "VEC3")
                    s_idx = len(samplers)
                    samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                    channels.append({"sampler": s_idx, "target": {"node": target_node, "path": "scale"}})

        if channels:
            gb.animations.append({"name": aset.name or "Normal", "channels": channels, "samplers": samplers})

    return gb.finish_glb([root_idx]), exported_meshes[0], len(gb.animations)


def export_electron_ball_glb(
    tex_loader: Callable[[str], bytes | None],
    radius: float = 0.45,
    is_mega: bool = False,
) -> tuple[bytes, int, int]:
    """Exports an authentic animated 3D Eve Electron Ball GLB built strictly from KOG's verified
    `GameMajorParticle2.txt` KOM textures:
      - `White_pulse01.dds`        (`Light_Eve_AttackX_Ball01`: electric cyan-blue core RGBA(0.5, 0.8, 1.0))
      - `Particle_Blur.dds`        (`Light_Eve_AttackX_Ball02`: outer cyan aura halo RGBA(0.2, 0.6, 1.0))
      - `Lightning_Piercing01.dds` (`Lightning_Eve_AttackX_Ball03`: crackling lightning arcs)
      - `Arme_Ring2.dds`           (`Ring_Eve_AttackX_Ball05`: pulsing cyan energy ring)

    Uses crossed 3D orthogonal quads + animated spinning lightning/ring layers so the projectile is
    vivid, luminous, and 100% readable from every 2.5D/3D camera angle.
    """
    gb = _GlbBuilder()
    root_idx = len(gb.nodes)
    gb.nodes.append({"name": "ElectronBall_Root", "children": []})

    def make_crossed_quads_mesh(
        name: str,
        r: float,
        tex_name: str,
        rgba: tuple[float, float, float, float],
        planes: int = 3,
    ) -> int | None:
        raw_tex = tex_loader(tex_name)
        tex_idx = gb.add_png_texture(
            tex_name,
            raw_tex,
            premultiply_alpha=False,
            preserve_fx_alpha=True,
            wrap_mode=33071,
        )
        if tex_idx is None:
            return None
        mat_idx = gb.add_material(tex_name, rgba, tex_idx, alpha_blend=True, double_sided=True)

        # Build 1, 2, or 3 orthogonal crossed quads centered at origin
        quads = [
            # XY plane (facing camera Z)
            ((-r, -r, 0.0), (r, -r, 0.0), (r, r, 0.0), (-r, r, 0.0), (0.0, 0.0, 1.0)),
            # YZ plane (facing travel X)
            ((0.0, -r, -r), (0.0, -r, r), (0.0, r, r), (0.0, r, -r), (1.0, 0.0, 0.0)),
            # XZ plane (horizontal)
            ((-r, 0.0, -r), (r, 0.0, -r), (r, 0.0, r), (-r, 0.0, r), (0.0, 1.0, 0.0)),
        ][:planes]

        pos_b, nrm_b, uv_b, idx_b = bytearray(), bytearray(), bytearray(), bytearray()
        min_p = [1e30, 1e30, 1e30]
        max_p = [-1e30, -1e30, -1e30]
        vcount = 0
        for p0, p1, p2, p3, nrm in quads:
            base = vcount
            for pt, uv in ((p0, (0.0, 1.0)), (p1, (1.0, 1.0)), (p2, (1.0, 0.0)), (p3, (0.0, 0.0))):
                pos_b.extend(struct.pack("<3f", *pt))
                nrm_b.extend(struct.pack("<3f", *nrm))
                uv_b.extend(struct.pack("<2f", *uv))
                for ci, cv in enumerate(pt):
                    min_p[ci] = min(min_p[ci], cv)
                    max_p[ci] = max(max_p[ci], cv)
                vcount += 1
            idx_b.extend(struct.pack("<6I", base, base + 1, base + 2, base, base + 2, base + 3))

        pos_acc = gb.add_accessor(bytes(pos_b), 5126, vcount, "VEC3", target=34962, min_vals=min_p, max_vals=max_p)
        nrm_acc = gb.add_accessor(bytes(nrm_b), 5126, vcount, "VEC3", target=34962)
        uv_acc = gb.add_accessor(bytes(uv_b), 5126, vcount, "VEC2", target=34962)
        idx_acc = gb.add_accessor(bytes(idx_b), 5125, len(idx_b) // 4, "SCALAR", target=34963)
        midx = len(gb.meshes)
        gb.meshes.append({
            "name": name,
            "primitives": [{"attributes": {"POSITION": pos_acc, "NORMAL": nrm_acc, "TEXCOORD_0": uv_acc}, "indices": idx_acc, "material": mat_idx}],
        })
        return midx

    # 4 precision-calibrated KOG GameMajorParticle2 layers (rich electric cyan-blue core, halo,
    # crackling lightning, and counter-rotating outer ring — calibrated opacity prevents white blowout!)
    layers = [
        ("CorePulse", radius * 0.85, "White_pulse01.dds", (0.62, 0.90, 1.0, 0.88), 2, 1.0),
        ("OuterHalo", radius * 1.40, "Particle_Blur.dds", (0.12, 0.52, 1.0, 0.54), 1, -0.5),
        ("LightningArcs", radius * (1.42 if is_mega else 1.32), "Lightning_Piercing01.dds", (0.72, 0.92, 1.0, 0.86), 1, 2.0),
        ("EnergyRing", radius * (1.55 if is_mega else 1.45), "Arme_Ring2.dds", (0.28, 0.74, 1.0, 0.64), 1, -1.5),
    ]

    channels: list[dict] = []
    samplers: list[dict] = []
    times = [0.0, 0.25, 0.5, 0.75, 1.0]
    t_acc = gb.add_accessor(
        struct.pack(f"<{len(times)}f", *times),
        5126, len(times), "SCALAR",
        min_vals=[0.0], max_vals=[1.0],
    )
    exported = 0

    for lname, lr, tex_name, rgba, planes, spin_dir in layers:
        midx = make_crossed_quads_mesh(lname, lr, tex_name, rgba, planes=planes)
        if midx is None:
            continue
        nidx = len(gb.nodes)
        gb.nodes.append({"name": lname, "mesh": midx, "scale": [1.0, 1.0, 1.0], "rotation": [0.0, 0.0, 0.0, 1.0]})
        gb.nodes[root_idx]["children"].append(nidx)
        exported += 1

        # Smooth spin around Z (billboard face) + rhythmic electric pulse scale
        rot_b = bytearray()
        scl_b = bytearray()
        for k, t in enumerate(times):
            ang = spin_dir * t * math.pi * 2.0
            qz = math.sin(ang * 0.5)
            qw = math.cos(ang * 0.5)
            rot_b.extend(struct.pack("<4f", 0.0, 0.0, qz, qw))
            pulse = 0.88 + 0.24 * (1.0 if (k % 2 == 1) else 0.0)
            scl_b.extend(struct.pack("<3f", pulse, pulse, pulse))
        r_acc = gb.add_accessor(bytes(rot_b), 5126, len(times), "VEC4")
        s_acc = gb.add_accessor(bytes(scl_b), 5126, len(times), "VEC3")
        sr = len(samplers)
        samplers.append({"input": t_acc, "output": r_acc, "interpolation": "LINEAR"})
        channels.append({"sampler": sr, "target": {"node": nidx, "path": "rotation"}})
        ss = len(samplers)
        samplers.append({"input": t_acc, "output": s_acc, "interpolation": "LINEAR"})
        channels.append({"sampler": ss, "target": {"node": nidx, "path": "scale"}})

    if channels:
        gb.animations.append({"name": "ElectronBall_Loop", "channels": channels, "samplers": samplers})

    return gb.finish_glb([root_idx]), exported, len(gb.animations)


def has_real_scene_motion(xscene: XScene) -> bool:
    """Returns True iff the DirectX .X scene contains at least one non-hidden animation track
    whose keyframed transforms actually move across time (filters out 2-frame static pose stubs)."""
    if not xscene.anim_sets:
        return False
    for aset in xscene.anim_sets:
        for trk in aset.tracks:
            if _is_hidden_fx_frame(trk.frame_name):
                continue
            if len(trk.mat_keys) >= 2:
                m0 = trk.mat_keys[0][1]
                if any(any(abs(m[i] - m0[i]) > 1e-4 for i in range(16)) for _, m in trk.mat_keys[1:]):
                    return True
            if len(trk.trans_keys) >= 2:
                v0 = trk.trans_keys[0][1]
                if any(any(abs(v[i] - v0[i]) > 1e-4 for i in range(3)) for _, v in trk.trans_keys[1:]):
                    return True
            if len(trk.rot_keys) >= 2:
                q0 = trk.rot_keys[0][1]
                if any(abs(abs(sum(q[i] * q0[i] for i in range(4))) - 1.0) > 1e-4 for _, q in trk.rot_keys[1:]):
                    return True
            if len(trk.scale_keys) >= 2:
                s0 = trk.scale_keys[0][1]
                if any(any(abs(s[i] - s0[i]) > 1e-4 for i in range(3)) for _, s in trk.scale_keys[1:]):
                    return True
    return False


def has_static_anim_pose_offset(xscene: XScene) -> bool:
    """Returns True if the first AnimationSet's keyframe 0 differs significantly from the
    frame's rest FrameTransformMatrix (e.g. static UT_ATTACH_ANIM accessories positioned by
    keyframe 0 rather than FrameTransformMatrix, like Item 81003)."""
    if not xscene.anim_sets:
        return False
    fmap: dict[str, tuple[float, ...]] = {}

    def _collect(fr: XFrame) -> None:
        if fr.name:
            fmap[fr.name.lower()] = fr.local_matrix
        for ch in fr.children:
            _collect(ch)

    for rf in xscene.frames:
        _collect(rf)

    for trk in xscene.anim_sets[0].tracks:
        if _is_hidden_fx_frame(trk.frame_name):
            continue
        lm = fmap.get(trk.frame_name.lower())
        if lm is None:
            continue
        if trk.mat_keys:
            m0 = trk.mat_keys[0][1]
            dt = math.sqrt((m0[12] - lm[12]) ** 2 + (m0[13] - lm[13]) ** 2 + (m0[14] - lm[14]) ** 2)
            dr = max(abs(m0[i] - lm[i]) for i in (0, 1, 2, 4, 5, 6, 8, 9, 10))
            if dt > 1.0 or dr > 0.05:
                return True
        if trk.trans_keys:
            t0 = trk.trans_keys[0][1]
            dt = math.sqrt((t0[0] - lm[12]) ** 2 + (t0[1] - lm[13]) ** 2 + (t0[2] - lm[14]) ** 2)
            if dt > 1.0:
                return True
    return False


def _dedup_key_series(keys: list[tuple[int, object]]) -> list[tuple[int, object]]:
    """Ensures strictly increasing keyframe ticks (glTF 2.0 requires monotonically increasing input times)."""
    if len(keys) <= 1:
        return keys
    out: list[tuple[int, object]] = []
    last_tk = -1
    for tk, val in sorted(keys, key=lambda kv: kv[0]):
        if tk == last_tk and out:
            out[-1] = (tk, val)
        else:
            out.append((tk, val))
            last_tk = tk
    return out


def export_modular_animated_gear_glb(
    part_name: str,
    xscene: XScene,
    tex_loader: Callable[[str], bytes | None],
    alpha_blend: bool = False,
    opaque_abits0: bool = False,
    auto_alpha_mode: bool = True,
    allow_auto_blend: bool = True,
    premultiply_alpha: bool = False,
) -> tuple[bytes | None, list[str], bool]:
    """Exports an animated rigid OR self-skinned DirectX .X weapon/accessory/FX model at cm scale.

    Preserves:
      - Full `XFrame` node hierarchy (for rigid animated weapons/halos/drones & internal jiggle/wing bones)
      - Internal self-skinned `SkinnedMesh`es (`Jiggle_Bone_*`, `Bone01..03`, etc.) mounted at identity
        under `GearAnim_Root` so `bindMatrix = Identity` and Three.js `AttachedBindMode` evaluates
        `targetBone.matrixWorld * boneLocal * IBM * v` with exact DirectX 9 `ID3DXSkinInfo` parity
      - Per-material alpha classification (`OPAQUE` / `MASK` / `BLEND`) AFTER `abits=0` sanitization
      - All real `AnimationSet` clips converted to glTF 2.0 TRS animations with shortest-arc quaternion
        continuity and deduplicated strictly-increasing timestamps.

    Returns `(glb_bytes_or_None, exported_clip_names, is_self_skinned)`.
    """
    gb = _GlbBuilder()
    root_idx = len(gb.nodes)
    gb.nodes.append({"name": f"{part_name}_AnimRoot", "children": []})

    frame_name_to_node: dict[str, int] = {}
    frame_priority: dict[str, int] = {}
    skinned_pending: list[tuple[str, XMesh]] = []
    exported_mesh_count = [0]
    has_valid_uv_sibling = any(
        any(mat.texture for mat in xm.materials)
        and not _is_helper_collision_mesh(xm.name)
        and not _is_helper_collision_mesh(xm.frame_name)
        and _xmesh_has_valid_uv_span(xm)
        for xm in xscene.all_meshes()
    )

    def register_frame(name: str, nidx: int, prio: int) -> None:
        if not name:
            return
        if prio >= frame_priority.get(name, -1):
            frame_name_to_node[name] = nidx
            frame_priority[name] = prio
        lk = name.lower()
        if prio >= frame_priority.get(lk, -1):
            frame_name_to_node[lk] = nidx
            frame_priority[lk] = prio

    def build_frame(fr: XFrame, parent_node: int, hidden_ancestor: bool) -> None:
        is_hidden = hidden_ancestor or _is_hidden_fx_frame(fr.name)
        mat_col = d3dx_mat_to_gltf_col_major(fr.local_matrix)
        t, q, s = decompose_gltf_mat4(mat_col)

        node: dict = {"name": fr.name or f"frame_{len(gb.nodes)}"}
        if any(abs(v) > 1e-5 for v in t):
            node["translation"] = [round(t[0], 6), round(t[1], 6), round(t[2], 6)]
        if abs(q[0]) > 1e-5 or abs(q[1]) > 1e-5 or abs(q[2]) > 1e-5 or abs(q[3] - 1.0) > 1e-5:
            node["rotation"] = [round(q[0], 6), round(q[1], 6), round(q[2], 6), round(q[3], 6)]
        if any(abs(v - 1.0) > 1e-4 for v in s):
            node["scale"] = [round(s[0], 6), round(s[1], 6), round(s[2], 6)]

        rigid_prims: list[dict] = []
        if not is_hidden:
            for xm in fr.meshes:
                if not any(mat.texture for mat in xm.materials):
                    continue
                if xm.skin_weights:
                    skinned_pending.append((fr.name or xm.name or part_name, xm))
                else:
                    rigid_prims.extend(
                        _mesh_to_primitives(
                            gb,
                            xm,
                            tex_loader,
                            bake_world=False,
                            alpha_blend=alpha_blend,
                            scale_factor=1.0,
                            premultiply_alpha=premultiply_alpha,
                            opaque_abits0=opaque_abits0,
                            auto_alpha_mode=auto_alpha_mode,
                            allow_auto_blend=allow_auto_blend,
                            skip_zero_uv=has_valid_uv_sibling,
                        )
                    )
        if rigid_prims:
            midx = len(gb.meshes)
            gb.meshes.append({"name": fr.name or f"{part_name}_m{midx}", "primitives": rigid_prims})
            node["mesh"] = midx
            exported_mesh_count[0] += 1

        nidx = len(gb.nodes)
        gb.nodes.append(node)
        gb.nodes[parent_node].setdefault("children", []).append(nidx)

        prio = (2 if fr.children else 0) + (2 if rigid_prims else 0) + (1 if fr.meshes else 0)
        register_frame(fr.name, nidx, prio)

        for ch in fr.children:
            build_frame(ch, nidx, is_hidden)

    for rf in xscene.frames:
        build_frame(rf, root_idx, False)

    for xm in xscene.loose_meshes:
        if not any(mat.texture for mat in xm.materials):
            continue
        if xm.skin_weights:
            skinned_pending.append((xm.name or part_name, xm))
        else:
            prims = _mesh_to_primitives(
                gb,
                xm,
                tex_loader,
                bake_world=False,
                alpha_blend=alpha_blend,
                scale_factor=1.0,
                premultiply_alpha=premultiply_alpha,
                opaque_abits0=opaque_abits0,
                auto_alpha_mode=auto_alpha_mode,
                allow_auto_blend=allow_auto_blend,
                skip_zero_uv=has_valid_uv_sibling,
            )
            if prims:
                midx = len(gb.meshes)
                gb.meshes.append({"name": xm.name or f"{part_name}_loose_{midx}", "primitives": prims})
                nidx = len(gb.nodes)
                gb.nodes.append({"name": xm.name or f"{part_name}_loose_{midx}", "mesh": midx})
                gb.nodes[root_idx]["children"].append(nidx)
                exported_mesh_count[0] += 1

    # Bind self-skinned meshes directly under root_idx at IDENTITY transform so bindMatrix = Identity!
    is_self_skinned = False
    for sk_idx, (sk_label, xm) in enumerate(skinned_pending):
        joint_nodes: list[int] = []
        joint_ibms: list[list[float]] = []
        local_bone_to_joint: dict[str, int] = {}
        for sw in xm.skin_weights:
            bn = sw.bone_name
            bn_low = bn.lower()
            if bn_low in local_bone_to_joint:
                continue
            target_n = frame_name_to_node.get(bn)
            if target_n is None:
                target_n = frame_name_to_node.get(bn_low)
            if target_n is None:
                continue
            local_bone_to_joint[bn_low] = len(joint_nodes)
            joint_nodes.append(target_n)
            joint_ibms.append(d3dx_mat_to_gltf_col_major(sw.matrix_offset))

        if not joint_nodes:
            # Fallback to rigid baked export if no matching internal bones exist
            prims = _mesh_to_primitives(
                gb,
                xm,
                tex_loader,
                bake_world=True,
                alpha_blend=alpha_blend,
                scale_factor=1.0,
                premultiply_alpha=premultiply_alpha,
                opaque_abits0=opaque_abits0,
                auto_alpha_mode=auto_alpha_mode,
                allow_auto_blend=allow_auto_blend,
            )
            if prims:
                midx = len(gb.meshes)
                gb.meshes.append({"name": sk_label, "primitives": prims})
                nidx = len(gb.nodes)
                gb.nodes.append({"name": sk_label, "mesh": midx})
                gb.nodes[root_idx]["children"].append(nidx)
                exported_mesh_count[0] += 1
            continue

        sk_prims = _mesh_to_primitives(
            gb,
            xm,
            tex_loader,
            bake_world=False,
            alpha_blend=alpha_blend,
            bone_name_to_joint=local_bone_to_joint,
            scale_factor=1.0,
            premultiply_alpha=premultiply_alpha,
            opaque_abits0=opaque_abits0,
            auto_alpha_mode=auto_alpha_mode,
            allow_auto_blend=allow_auto_blend,
        )
        if not sk_prims:
            continue

        ibm_bytes = bytearray()
        for m in joint_ibms:
            ibm_bytes.extend(struct.pack("<16f", *m))
        ibm_acc = gb.add_accessor(bytes(ibm_bytes), 5126, len(joint_ibms), "MAT4")
        skin_i = len(gb.skins)
        gb.skins.append(
            {
                "name": f"{sk_label}_SelfSkin_{sk_idx}",
                "inverseBindMatrices": ibm_acc,
                "joints": joint_nodes,
                "skeleton": root_idx,
            }
        )
        midx = len(gb.meshes)
        gb.meshes.append({"name": sk_label, "primitives": sk_prims})
        nidx = len(gb.nodes)
        gb.nodes.append({"name": sk_label, "mesh": midx, "skin": skin_i})
        gb.nodes[root_idx]["children"].append(nidx)
        exported_mesh_count[0] += 1
        is_self_skinned = True

    if exported_mesh_count[0] == 0:
        return None, [], False

    # Export DirectX AnimationSets -> glTF 2.0 TRS animations
    time_acc_cache: dict[bytes, int] = {}

    def _get_time_acc(times: list[float]) -> int:
        raw_t = struct.pack(f"<{len(times)}f", *times)
        cached = time_acc_cache.get(raw_t)
        if cached is not None:
            return cached
        acc_i = gb.add_accessor(raw_t, 5126, len(times), "SCALAR", min_vals=[min(times)], max_vals=[max(times)])
        time_acc_cache[raw_t] = acc_i
        return acc_i

    clip_names: list[str] = []
    for aset in xscene.anim_sets:
        tps = aset.ticks_per_second if aset.ticks_per_second > 0 else 4800.0
        channels: list[dict] = []
        samplers: list[dict] = []
        has_any_moving_channel = False

        for trk in aset.tracks:
            if _is_hidden_fx_frame(trk.frame_name):
                continue
            target_node = frame_name_to_node.get(trk.frame_name)
            if target_node is None:
                target_node = frame_name_to_node.get(trk.frame_name.lower())
            if target_node is None:
                continue

            if trk.mat_keys:
                dedup = _dedup_key_series(trk.mat_keys)  # type: ignore[arg-type]
                if not dedup:
                    continue
                t0 = dedup[0][0]
                times = [(tk - t0) / tps for tk, _ in dedup]
                ts_vals: list[tuple[float, float, float]] = []
                qs_vals: list[tuple[float, float, float, float]] = []
                ss_vals: list[tuple[float, float, float]] = []
                prev_q: tuple[float, float, float, float] | None = None
                for _, m_row in dedup:
                    tv, qv, sv = decompose_gltf_mat4(d3dx_mat_to_gltf_col_major(m_row))  # type: ignore[arg-type]
                    if prev_q is not None:
                        if prev_q[0] * qv[0] + prev_q[1] * qv[1] + prev_q[2] * qv[2] + prev_q[3] * qv[3] < 0.0:
                            qv = (-qv[0], -qv[1], -qv[2], -qv[3])
                    prev_q = qv
                    ts_vals.append(tv)
                    qs_vals.append(qv)
                    ss_vals.append(sv)

                if len(times) >= 2:
                    if (
                        any(any(abs(v[i] - ts_vals[0][i]) > 1e-4 for i in range(3)) for v in ts_vals[1:])
                        or any(abs(abs(sum(q[i] * qs_vals[0][i] for i in range(4))) - 1.0) > 1e-4 for q in qs_vals[1:])
                        or any(any(abs(v[i] - ss_vals[0][i]) > 1e-4 for i in range(3)) for v in ss_vals[1:])
                    ):
                        has_any_moving_channel = True

                # Emit T, R, S channels (collapsing >2 identical frames to 2 endpoints for compact GLBs)
                for path_name, vals, acc_type, comp_cnt in (
                    ("translation", ts_vals, "VEC3", 3),
                    ("rotation", qs_vals, "VEC4", 4),
                    ("scale", ss_vals, "VEC3", 3),
                ):
                    cur_t = times
                    cur_v = vals
                    if len(cur_v) > 2:
                        v0 = cur_v[0]
                        if all(all(abs(v[i] - v0[i]) < 1e-5 for i in range(comp_cnt)) for v in cur_v[1:]):
                            cur_t = [cur_t[0], cur_t[-1]]
                            cur_v = [v0, v0]
                    t_acc = _get_time_acc(cur_t)
                    v_b = bytearray()
                    fmt = "<4f" if comp_cnt == 4 else "<3f"
                    for item in cur_v:
                        v_b.extend(struct.pack(fmt, *item))
                    v_acc = gb.add_accessor(bytes(v_b), 5126, len(cur_t), acc_type)
                    s_idx = len(samplers)
                    samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                    channels.append({"sampler": s_idx, "target": {"node": target_node, "path": path_name}})
            else:
                if trk.trans_keys:
                    dedup_t = _dedup_key_series(trk.trans_keys)  # type: ignore[arg-type]
                    t0 = dedup_t[0][0]
                    times = [(tk - t0) / tps for tk, _ in dedup_t]
                    t_vals = [(v[0], v[1], -v[2]) for _, v in dedup_t]  # type: ignore[index]
                    if len(t_vals) >= 2 and any(any(abs(v[i] - t_vals[0][i]) > 1e-4 for i in range(3)) for v in t_vals[1:]):
                        has_any_moving_channel = True
                    t_acc = _get_time_acc(times)
                    v_b = bytearray()
                    for vx, vy, vz in t_vals:
                        v_b.extend(struct.pack("<3f", vx, vy, vz))
                    v_acc = gb.add_accessor(bytes(v_b), 5126, len(times), "VEC3")
                    s_idx = len(samplers)
                    samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                    channels.append({"sampler": s_idx, "target": {"node": target_node, "path": "translation"}})

                if trk.rot_keys:
                    dedup_r = _dedup_key_series(trk.rot_keys)  # type: ignore[arg-type]
                    t0 = dedup_r[0][0]
                    times = [(tk - t0) / tps for tk, _ in dedup_r]
                    q_vals: list[tuple[float, float, float, float]] = []
                    prev_q = None
                    for _, q_raw in dedup_r:
                        gq = d3dx_quat_to_gltf(q_raw)  # type: ignore[arg-type]
                        if prev_q is not None:
                            if prev_q[0] * gq[0] + prev_q[1] * gq[1] + prev_q[2] * gq[2] + prev_q[3] * gq[3] < 0.0:
                                gq = (-gq[0], -gq[1], -gq[2], -gq[3])
                        prev_q = gq
                        q_vals.append(gq)
                    if len(q_vals) >= 2 and any(abs(abs(sum(q[i] * q_vals[0][i] for i in range(4))) - 1.0) > 1e-4 for q in q_vals[1:]):
                        has_any_moving_channel = True
                    t_acc = _get_time_acc(times)
                    v_b = bytearray()
                    for gq in q_vals:
                        v_b.extend(struct.pack("<4f", *gq))
                    v_acc = gb.add_accessor(bytes(v_b), 5126, len(times), "VEC4")
                    s_idx = len(samplers)
                    samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                    channels.append({"sampler": s_idx, "target": {"node": target_node, "path": "rotation"}})

                if trk.scale_keys:
                    dedup_s = _dedup_key_series(trk.scale_keys)  # type: ignore[arg-type]
                    t0 = dedup_s[0][0]
                    times = [(tk - t0) / tps for tk, _ in dedup_s]
                    s_vals = [v for _, v in dedup_s]
                    if len(s_vals) >= 2 and any(any(abs(v[i] - s_vals[0][i]) > 1e-4 for i in range(3)) for v in s_vals[1:]):  # type: ignore[index]
                        has_any_moving_channel = True
                    t_acc = _get_time_acc(times)
                    v_b = bytearray()
                    for sx, sy, sz in s_vals:  # type: ignore[misc]
                        v_b.extend(struct.pack("<3f", sx, sy, sz))
                    v_acc = gb.add_accessor(bytes(v_b), 5126, len(times), "VEC3")
                    s_idx = len(samplers)
                    samplers.append({"input": t_acc, "output": v_acc, "interpolation": "LINEAR"})
                    channels.append({"sampler": s_idx, "target": {"node": target_node, "path": "scale"}})

        if channels and has_any_moving_channel:
            cname = aset.name or "Normal"
            gb.animations.append({"name": cname, "channels": channels, "samplers": samplers})
            clip_names.append(cname)
        elif not has_any_moving_channel and aset is xscene.anim_sets[0]:
            # Static posed UT_ATTACH_ANIM clip: bake keyframe-0 TRS onto the glTF nodes so
            # DirectX keyframe-0 placement is preserved even without a runtime AnimationMixer.
            for trk in aset.tracks:
                if _is_hidden_fx_frame(trk.frame_name):
                    continue
                target_node = frame_name_to_node.get(trk.frame_name)
                if target_node is None:
                    target_node = frame_name_to_node.get(trk.frame_name.lower())
                if target_node is None:
                    continue
                nd = gb.nodes[target_node]
                if trk.mat_keys:
                    tv, qv, sv = decompose_gltf_mat4(d3dx_mat_to_gltf_col_major(trk.mat_keys[0][1]))
                    nd["translation"] = [round(tv[0], 6), round(tv[1], 6), round(tv[2], 6)]
                    nd["rotation"] = [round(qv[0], 6), round(qv[1], 6), round(qv[2], 6), round(qv[3], 6)]
                    nd["scale"] = [round(sv[0], 6), round(sv[1], 6), round(sv[2], 6)]
                else:
                    if trk.trans_keys:
                        tx, ty, tz = trk.trans_keys[0][1]
                        nd["translation"] = [round(tx, 6), round(ty, 6), round(-tz, 6)]
                    if trk.rot_keys:
                        gq = d3dx_quat_to_gltf(trk.rot_keys[0][1])
                        nd["rotation"] = [round(gq[0], 6), round(gq[1], 6), round(gq[2], 6), round(gq[3], 6)]
                    if trk.scale_keys:
                        sx, sy, sz = trk.scale_keys[0][1]
                        nd["scale"] = [round(sx, 6), round(sy, 6), round(sz, 6)]

    return gb.finish_glb([root_idx]), clip_names, is_self_skinned

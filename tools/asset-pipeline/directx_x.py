"""Parser for Microsoft DirectX 9 .X / .Y files (xof 0303bzip0032, bin 0032, txt 0032).

Extracts Frame hierarchies, FrameTransformMatrix, Mesh (positions, triangles, normals, UVs,
material lists, TextureFilename), and SkinWeights (bone name, vertex indices, weights, IBM).
"""
from __future__ import annotations

import re
import struct
import zlib
from dataclasses import dataclass, field


@dataclass
class XMaterial:
    name: str = ""
    diffuse: tuple[float, float, float, float] = (1.0, 1.0, 1.0, 1.0)
    texture: str | None = None


@dataclass
class XSkinWeight:
    bone_name: str
    indices: list[int]
    weights: list[float]
    matrix_offset: tuple[float, ...]  # 16 floats row-major D3DXMATRIX


@dataclass
class XMesh:
    name: str
    world_matrix: tuple[float, ...]  # 16 floats row-major D3DXMATRIX
    positions: list[tuple[float, float, float]] = field(default_factory=list)
    faces: list[list[int]] = field(default_factory=list)
    normals: list[tuple[float, float, float]] = field(default_factory=list)
    normal_faces: list[list[int]] = field(default_factory=list)
    uvs: list[tuple[float, float]] = field(default_factory=list)
    face_materials: list[int] = field(default_factory=list)
    materials: list[XMaterial] = field(default_factory=list)
    skin_weights: list[XSkinWeight] = field(default_factory=list)


IDENTITY_MAT = (
    1.0, 0.0, 0.0, 0.0,
    0.0, 1.0, 0.0, 0.0,
    0.0, 0.0, 1.0, 0.0,
    0.0, 0.0, 0.0, 1.0,
)


def mul_mat4_row(a: tuple[float, ...], b: tuple[float, ...]) -> tuple[float, ...]:
    out = [0.0] * 16
    for r in range(4):
        for c in range(4):
            out[r * 4 + c] = (
                a[r * 4 + 0] * b[0 * 4 + c]
                + a[r * 4 + 1] * b[1 * 4 + c]
                + a[r * 4 + 2] * b[2 * 4 + c]
                + a[r * 4 + 3] * b[3 * 4 + c]
            )
    return tuple(out)


def decompress_mszip_xof(raw: bytes) -> bytes:
    """Decompresses Microsoft DirectX xof 0303bzip0032 MSZIP CK blocks."""
    pos = 20
    out = bytearray()
    prev_dict = b""
    while pos + 6 <= len(raw):
        u_len, c_len = struct.unpack_from("<HH", raw, pos)
        pos += 4
        if c_len < 2 or pos + c_len > len(raw):
            break
        if raw[pos : pos + 2] != b"CK":
            raise ValueError(f"Expected MSZIP CK marker at offset {pos}")
        body = raw[pos + 2 : pos + c_len]
        d = zlib.decompressobj(-15, zdict=prev_dict)
        dec = d.decompress(body, u_len)
        out.extend(dec)
        prev_dict = (prev_dict + dec)[-32768:]
        pos += c_len
    return bytes(out)


# ---------------------------------------------------------------------------
# DirectX Binary Token Stream Parser (for bin & decompressed bzip)
# ---------------------------------------------------------------------------
TOK_NAME = 1
TOK_STRING = 2
TOK_INTEGER = 3
TOK_GUID = 5
TOK_INTEGER_LIST = 6
TOK_FLOAT_LIST = 7
TOK_OBRACE = 10
TOK_CBRACE = 11
TOK_TEMPLATE = 31


class _BinStream:
    def __init__(self, buf: bytes) -> None:
        self.buf = buf
        self.pos = 0
        self.n = len(buf)
        self.tokens: list[tuple[int, object]] = []
        self._tokenize()
        self.idx = 0

    def _tokenize(self) -> None:
        buf, pos, n = self.buf, 0, self.n
        toks = self.tokens
        while pos + 2 <= n:
            tok = struct.unpack_from("<H", buf, pos)[0]
            pos += 2
            if tok == TOK_NAME:
                slen = struct.unpack_from("<I", buf, pos)[0]
                pos += 4
                toks.append((TOK_NAME, buf[pos : pos + slen].decode("latin1", errors="replace")))
                pos += slen
            elif tok == TOK_STRING:
                slen = struct.unpack_from("<I", buf, pos)[0]
                pos += 4
                toks.append((TOK_STRING, buf[pos : pos + slen].decode("latin1", errors="replace")))
                pos += slen + 2  # skip trailing terminator token (SEMICOLON/COMMA)
            elif tok == TOK_INTEGER:
                val = struct.unpack_from("<i", buf, pos)[0]
                pos += 4
                toks.append((TOK_INTEGER, val))
            elif tok == TOK_GUID:
                pos += 16
            elif tok == TOK_INTEGER_LIST:
                cnt = struct.unpack_from("<I", buf, pos)[0]
                pos += 4
                vals = list(struct.unpack_from(f"<{cnt}i", buf, pos))
                pos += cnt * 4
                toks.append((TOK_INTEGER_LIST, vals))
            elif tok == TOK_FLOAT_LIST:
                cnt = struct.unpack_from("<I", buf, pos)[0]
                pos += 4
                vals = list(struct.unpack_from(f"<{cnt}f", buf, pos))
                pos += cnt * 4
                toks.append((TOK_FLOAT_LIST, vals))
            elif tok in (TOK_OBRACE, TOK_CBRACE, TOK_TEMPLATE):
                toks.append((tok, None))
            else:
                # Punctuation / type keywords — ignored
                pass

    def peek(self) -> tuple[int, object] | None:
        return self.tokens[self.idx] if self.idx < len(self.tokens) else None

    def next(self) -> tuple[int, object]:
        t = self.tokens[self.idx]
        self.idx += 1
        return t

    def skip_block(self) -> None:
        depth = 1
        while self.idx < len(self.tokens) and depth > 0:
            t, _ = self.next()
            if t == TOK_OBRACE:
                depth += 1
            elif t == TOK_CBRACE:
                depth -= 1

    def collect_ints_floats_strings(self) -> tuple[list[int], list[float], list[str]]:
        ints: list[int] = []
        floats: list[float] = []
        strings: list[str] = []
        while self.idx < len(self.tokens):
            t, v = self.peek()
            if t in (TOK_OBRACE, TOK_CBRACE, TOK_NAME, TOK_TEMPLATE):
                break
            self.next()
            if t == TOK_INTEGER:
                ints.append(v)  # type: ignore[arg-type]
            elif t == TOK_INTEGER_LIST:
                ints.extend(v)  # type: ignore[arg-type]
            elif t == TOK_FLOAT_LIST:
                floats.extend(v)  # type: ignore[arg-type]
            elif t == TOK_STRING:
                strings.append(v)  # type: ignore[arg-type]
        return ints, floats, strings


def _parse_bin_block(
    st: _BinStream,
    type_name: str,
    obj_name: str,
    parent_mat: tuple[float, ...],
    meshes_out: list[XMesh],
    cur_mesh: XMesh | None = None,
    cur_mat: XMaterial | None = None,
) -> tuple[float, ...] | None:
    if type_name == "Frame":
        local_mat = IDENTITY_MAT
        # First scan direct children; FrameTransformMatrix appears before child Frames/Meshes
        frame_meshes: list[XMesh] = []
        child_frames: list[int] = []
        world_mat = parent_mat
        while st.idx < len(st.tokens):
            t, v = st.peek()
            if t == TOK_CBRACE:
                st.next()
                break
            if t == TOK_TEMPLATE:
                st.next()
                # skip template definition
                while st.idx < len(st.tokens) and st.next()[0] != TOK_OBRACE:
                    pass
                st.skip_block()
                continue
            if t == TOK_NAME:
                st.next()
                cname = v  # type: ignore[assignment]
                sub_name = ""
                if st.peek() and st.peek()[0] == TOK_NAME:
                    sub_name = st.next()[1]  # type: ignore[assignment]
                if st.peek() and st.peek()[0] == TOK_OBRACE:
                    st.next()
                    if cname == "FrameTransformMatrix":
                        _, flts, _ = st.collect_ints_floats_strings()
                        if len(flts) >= 16:
                            local_mat = tuple(flts[:16])
                            world_mat = mul_mat4_row(local_mat, parent_mat)
                        st.skip_block()
                    else:
                        _parse_bin_block(st, cname, sub_name, world_mat, meshes_out, cur_mesh, cur_mat)
                continue
            st.next()
        return world_mat

    if type_name == "Mesh":
        ints, flts, _ = st.collect_ints_floats_strings()
        mesh = XMesh(name=obj_name or "mesh", world_matrix=parent_mat)
        if ints and flts:
            nv = ints[0]
            mesh.positions = [(flts[i * 3], flts[i * 3 + 1], flts[i * 3 + 2]) for i in range(min(nv, len(flts) // 3))]
            if len(ints) >= 2:
                nf = ints[1]
                ip = 2
                for _ in range(nf):
                    if ip >= len(ints):
                        break
                    fc = ints[ip]
                    ip += 1
                    mesh.faces.append(ints[ip : ip + fc])
                    ip += fc
        while st.idx < len(st.tokens):
            t, v = st.peek()
            if t == TOK_CBRACE:
                st.next()
                break
            if t == TOK_NAME:
                st.next()
                cname = v  # type: ignore[assignment]
                sub_name = ""
                if st.peek() and st.peek()[0] == TOK_NAME:
                    sub_name = st.next()[1]  # type: ignore[assignment]
                if st.peek() and st.peek()[0] == TOK_OBRACE:
                    st.next()
                    _parse_bin_block(st, cname, sub_name, parent_mat, meshes_out, mesh, None)
                continue
            st.next()
        meshes_out.append(mesh)
        return None

    if type_name == "MeshNormals" and cur_mesh is not None:
        ints, flts, _ = st.collect_ints_floats_strings()
        if ints and flts:
            nn = ints[0]
            cur_mesh.normals = [(flts[i * 3], flts[i * 3 + 1], flts[i * 3 + 2]) for i in range(min(nn, len(flts) // 3))]
            if len(ints) >= 2:
                nf = ints[1]
                ip = 2
                for _ in range(nf):
                    if ip >= len(ints):
                        break
                    fc = ints[ip]
                    ip += 1
                    cur_mesh.normal_faces.append(ints[ip : ip + fc])
                    ip += fc
        st.skip_block()
        return None

    if type_name == "MeshTextureCoords" and cur_mesh is not None:
        ints, flts, _ = st.collect_ints_floats_strings()
        if ints and flts:
            nuv = ints[0]
            cur_mesh.uvs = [(flts[i * 2], flts[i * 2 + 1]) for i in range(min(nuv, len(flts) // 2))]
        st.skip_block()
        return None

    if type_name == "MeshMaterialList" and cur_mesh is not None:
        ints, _, _ = st.collect_ints_floats_strings()
        if len(ints) >= 2:
            nf = ints[1]
            cur_mesh.face_materials = ints[2 : 2 + nf]
        while st.idx < len(st.tokens):
            t, v = st.peek()
            if t == TOK_CBRACE:
                st.next()
                break
            if t == TOK_NAME:
                st.next()
                cname = v  # type: ignore[assignment]
                sub_name = ""
                if st.peek() and st.peek()[0] == TOK_NAME:
                    sub_name = st.next()[1]  # type: ignore[assignment]
                if st.peek() and st.peek()[0] == TOK_OBRACE:
                    st.next()
                    _parse_bin_block(st, cname, sub_name, parent_mat, meshes_out, cur_mesh, None)
                continue
            st.next()
        return None

    if type_name == "Material" and cur_mesh is not None:
        _, flts, _ = st.collect_ints_floats_strings()
        mat = XMaterial(
            name=obj_name,
            diffuse=(flts[0], flts[1], flts[2], flts[3]) if len(flts) >= 4 else (1.0, 1.0, 1.0, 1.0),
        )
        while st.idx < len(st.tokens):
            t, v = st.peek()
            if t == TOK_CBRACE:
                st.next()
                break
            if t == TOK_NAME:
                st.next()
                cname = v  # type: ignore[assignment]
                sub_name = ""
                if st.peek() and st.peek()[0] == TOK_NAME:
                    sub_name = st.next()[1]  # type: ignore[assignment]
                if st.peek() and st.peek()[0] == TOK_OBRACE:
                    st.next()
                    _parse_bin_block(st, cname, sub_name, parent_mat, meshes_out, cur_mesh, mat)
                continue
            st.next()
        cur_mesh.materials.append(mat)
        return None

    if type_name == "TextureFilename" and cur_mat is not None:
        _, _, strs = st.collect_ints_floats_strings()
        if strs:
            cur_mat.texture = strs[0]
        st.skip_block()
        return None

    if type_name == "SkinWeights" and cur_mesh is not None:
        ints, flts, strs = st.collect_ints_floats_strings()
        if strs and ints and len(flts) >= 16:
            nw = ints[0]
            v_indices = ints[1 : 1 + nw]
            v_weights = flts[:nw]
            mat_off = tuple(flts[nw : nw + 16])
            if len(mat_off) == 16:
                cur_mesh.skin_weights.append(
                    XSkinWeight(
                        bone_name=strs[0],
                        indices=v_indices,
                        weights=v_weights,
                        matrix_offset=mat_off,
                    )
                )
        st.skip_block()
        return None

    st.skip_block()
    return None


def _parse_bin_x(buf: bytes) -> list[XMesh]:
    st = _BinStream(buf)
    meshes: list[XMesh] = []
    while st.idx < len(st.tokens):
        t, v = st.next()
        if t == TOK_TEMPLATE:
            while st.idx < len(st.tokens) and st.next()[0] != TOK_OBRACE:
                pass
            st.skip_block()
        elif t == TOK_NAME:
            cname = v  # type: ignore[assignment]
            sub_name = ""
            if st.peek() and st.peek()[0] == TOK_NAME:
                sub_name = st.next()[1]  # type: ignore[assignment]
            if st.peek() and st.peek()[0] == TOK_OBRACE:
                st.next()
                _parse_bin_block(st, cname, sub_name, IDENTITY_MAT, meshes)
    return meshes


# ---------------------------------------------------------------------------
# DirectX Text .X Parser (for xof 0303txt 0032 — e.g. Hair mesh!)
# ---------------------------------------------------------------------------
_TXT_TOK_RE = re.compile(
    r'"([^"]*)"|([{}])|([A-Za-z_][A-Za-z0-9_.\-]*)|([-+]?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][-+]?\d+)?)'
)


def _parse_txt_x(text: str) -> list[XMesh]:
    # Strip comments (# or //)
    text = re.sub(r"(?m)(?://|#).*$", "", text)
    toks: list[tuple[str, str]] = []
    for m in _TXT_TOK_RE.finditer(text):
        if m.group(1) is not None:
            toks.append(("STR", m.group(1)))
        elif m.group(2) is not None:
            toks.append((m.group(2), m.group(2)))
        elif m.group(3) is not None:
            toks.append(("ID", m.group(3)))
        elif m.group(4) is not None:
            toks.append(("NUM", m.group(4)))

    pos = [0]
    n = len(toks)
    meshes: list[XMesh] = []

    def skip_block() -> None:
        depth = 1
        while pos[0] < n and depth > 0:
            k = toks[pos[0]][0]
            pos[0] += 1
            if k == "{":
                depth += 1
            elif k == "}":
                depth -= 1

    def read_nums() -> list[float]:
        out = []
        while pos[0] < n and toks[pos[0]][0] == "NUM":
            out.append(float(toks[pos[0]][1]))
            pos[0] += 1
        return out

    def parse_block(tname: str, oname: str, parent_mat: tuple[float, ...], cur_mesh: XMesh | None = None, cur_mat: XMaterial | None = None) -> None:
        if tname == "template":
            skip_block()
            return
        if tname == "Frame":
            wmat = parent_mat
            while pos[0] < n:
                k, v = toks[pos[0]]
                if k == "}":
                    pos[0] += 1
                    break
                if k == "ID":
                    pos[0] += 1
                    sub_name = ""
                    if pos[0] < n and toks[pos[0]][0] == "ID":
                        sub_name = toks[pos[0]][1]
                        pos[0] += 1
                    if pos[0] < n and toks[pos[0]][0] == "{":
                        pos[0] += 1
                        if v == "FrameTransformMatrix":
                            nums = read_nums()
                            if len(nums) >= 16:
                                wmat = mul_mat4_row(tuple(nums[:16]), parent_mat)
                            skip_block()
                        else:
                            parse_block(v, sub_name, wmat, cur_mesh, cur_mat)
                    continue
                pos[0] += 1
            return
        if tname == "Mesh":
            nums = read_nums()
            mesh = XMesh(name=oname or "mesh", world_matrix=parent_mat)
            if nums:
                nv = int(nums[0])
                p = 1
                mesh.positions = [(nums[p + i * 3], nums[p + i * 3 + 1], nums[p + i * 3 + 2]) for i in range(nv)]
                p += nv * 3
                if p < len(nums):
                    nf = int(nums[p])
                    p += 1
                    for _ in range(nf):
                        fc = int(nums[p])
                        p += 1
                        mesh.faces.append([int(x) for x in nums[p : p + fc]])
                        p += fc
            while pos[0] < n:
                k, v = toks[pos[0]]
                if k == "}":
                    pos[0] += 1
                    break
                if k == "ID":
                    pos[0] += 1
                    sub_name = ""
                    if pos[0] < n and toks[pos[0]][0] == "ID":
                        sub_name = toks[pos[0]][1]
                        pos[0] += 1
                    if pos[0] < n and toks[pos[0]][0] == "{":
                        pos[0] += 1
                        parse_block(v, sub_name, parent_mat, mesh, None)
                    continue
                pos[0] += 1
            meshes.append(mesh)
            return
        if tname == "MeshNormals" and cur_mesh is not None:
            nums = read_nums()
            if nums:
                nn = int(nums[0])
                p = 1
                cur_mesh.normals = [(nums[p + i * 3], nums[p + i * 3 + 1], nums[p + i * 3 + 2]) for i in range(nn)]
                p += nn * 3
                if p < len(nums):
                    nf = int(nums[p])
                    p += 1
                    for _ in range(nf):
                        fc = int(nums[p])
                        p += 1
                        cur_mesh.normal_faces.append([int(x) for x in nums[p : p + fc]])
                        p += fc
            skip_block()
            return
        if tname == "MeshTextureCoords" and cur_mesh is not None:
            nums = read_nums()
            if nums:
                nuv = int(nums[0])
                cur_mesh.uvs = [(nums[1 + i * 2], nums[1 + i * 2 + 1]) for i in range(nuv)]
            skip_block()
            return
        if tname == "MeshMaterialList" and cur_mesh is not None:
            nums = read_nums()
            if len(nums) >= 2:
                nf = int(nums[1])
                cur_mesh.face_materials = [int(x) for x in nums[2 : 2 + nf]]
            while pos[0] < n:
                k, v = toks[pos[0]]
                if k == "}":
                    pos[0] += 1
                    break
                if k == "ID":
                    pos[0] += 1
                    sub_name = ""
                    if pos[0] < n and toks[pos[0]][0] == "ID":
                        sub_name = toks[pos[0]][1]
                        pos[0] += 1
                    if pos[0] < n and toks[pos[0]][0] == "{":
                        pos[0] += 1
                        parse_block(v, sub_name, parent_mat, cur_mesh, None)
                    continue
                pos[0] += 1
            return
        if tname == "Material" and cur_mesh is not None:
            nums = read_nums()
            mat = XMaterial(
                name=oname,
                diffuse=(nums[0], nums[1], nums[2], nums[3]) if len(nums) >= 4 else (1.0, 1.0, 1.0, 1.0),
            )
            while pos[0] < n:
                k, v = toks[pos[0]]
                if k == "}":
                    pos[0] += 1
                    break
                if k == "ID":
                    pos[0] += 1
                    sub_name = ""
                    if pos[0] < n and toks[pos[0]][0] == "ID":
                        sub_name = toks[pos[0]][1]
                        pos[0] += 1
                    if pos[0] < n and toks[pos[0]][0] == "{":
                        pos[0] += 1
                        parse_block(v, sub_name, parent_mat, cur_mesh, mat)
                    continue
                pos[0] += 1
            cur_mesh.materials.append(mat)
            return
        if tname == "TextureFilename" and cur_mat is not None:
            if pos[0] < n and toks[pos[0]][0] == "STR":
                cur_mat.texture = toks[pos[0]][1]
                pos[0] += 1
            skip_block()
            return
        if tname == "SkinWeights" and cur_mesh is not None:
            bname = ""
            if pos[0] < n and toks[pos[0]][0] == "STR":
                bname = toks[pos[0]][1]
                pos[0] += 1
            nums = read_nums()
            if bname and nums:
                nw = int(nums[0])
                v_idx = [int(x) for x in nums[1 : 1 + nw]]
                v_wgt = [float(x) for x in nums[1 + nw : 1 + 2 * nw]]
                mat_off = tuple(float(x) for x in nums[1 + 2 * nw : 1 + 2 * nw + 16])
                if len(mat_off) == 16:
                    cur_mesh.skin_weights.append(XSkinWeight(bname, v_idx, v_wgt, mat_off))
            skip_block()
            return
        skip_block()

    while pos[0] < n:
        k, v = toks[pos[0]]
        pos[0] += 1
        if k == "ID":
            if v == "template":
                while pos[0] < n and toks[pos[0]][0] != "{":
                    pos[0] += 1
                if pos[0] < n:
                    pos[0] += 1
                    skip_block()
                continue
            sub_name = ""
            if pos[0] < n and toks[pos[0]][0] == "ID":
                sub_name = toks[pos[0]][1]
                pos[0] += 1
            if pos[0] < n and toks[pos[0]][0] == "{":
                pos[0] += 1
                parse_block(v, sub_name, IDENTITY_MAT)
    return meshes


def parse_directx_x(raw: bytes) -> list[XMesh]:
    if not raw.startswith(b"xof "):
        raise ValueError(f"Not a DirectX xof file: {raw[:16]!r}")
    hdr = raw[:16].decode("ascii", errors="replace")
    if hdr.startswith("xof 0303bzip"):
        return _parse_bin_x(decompress_mszip_xof(raw))
    if hdr.startswith("xof 0303bin"):
        return _parse_bin_x(raw[16:])
    if hdr.startswith("xof 0303txt"):
        return _parse_txt_x(raw[16:].decode("latin1", errors="replace"))
    raise ValueError(f"Unsupported DirectX xof header: {hdr!r}")

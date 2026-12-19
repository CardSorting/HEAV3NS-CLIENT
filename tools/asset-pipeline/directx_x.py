"""Parser for Microsoft DirectX 9 .X / .Y files (xof 0303bzip0032, bin 0032, txt 0032).

Extracts:
  - Full `XFrame` hierarchies & `FrameTransformMatrix`
  - `Mesh` (positions, triangles, normals, UVs, material lists, named Material references,
    `TextureFilename`, and `SkinWeights`)
  - `AnimationSet` / `Animation` / `AnimationKey` (types 0=rot, 1=scale, 2=trans, 4=matrix)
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
    frame_name: str = ""
    positions: list[tuple[float, float, float]] = field(default_factory=list)
    faces: list[list[int]] = field(default_factory=list)
    normals: list[tuple[float, float, float]] = field(default_factory=list)
    normal_faces: list[list[int]] = field(default_factory=list)
    uvs: list[tuple[float, float]] = field(default_factory=list)
    face_materials: list[int] = field(default_factory=list)
    materials: list[XMaterial] = field(default_factory=list)
    skin_weights: list[XSkinWeight] = field(default_factory=list)


@dataclass
class XFrame:
    name: str
    local_matrix: tuple[float, ...]  # 16 floats row-major D3DXMATRIX
    meshes: list[XMesh] = field(default_factory=list)
    children: list["XFrame"] = field(default_factory=list)


@dataclass
class XAnimTrack:
    frame_name: str
    rot_keys: list[tuple[int, tuple[float, float, float, float]]] = field(default_factory=list)  # (tick, (x,y,z,w))
    scale_keys: list[tuple[int, tuple[float, float, float]]] = field(default_factory=list)
    trans_keys: list[tuple[int, tuple[float, float, float]]] = field(default_factory=list)
    mat_keys: list[tuple[int, tuple[float, ...]]] = field(default_factory=list)  # (tick, 16-float row-major)


@dataclass
class XAnimSet:
    name: str
    ticks_per_second: float = 4800.0
    tracks: list[XAnimTrack] = field(default_factory=list)


@dataclass
class XScene:
    frames: list[XFrame] = field(default_factory=list)
    loose_meshes: list[XMesh] = field(default_factory=list)
    anim_sets: list[XAnimSet] = field(default_factory=list)

    def all_meshes(self) -> list[XMesh]:
        out: list[XMesh] = list(self.loose_meshes)

        def walk(fr: XFrame) -> None:
            out.extend(fr.meshes)
            for ch in fr.children:
                walk(ch)

        for rf in self.frames:
            walk(rf)
        return out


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


def _decompress_mszip_block_lenient(body: bytes, u_len: int, prev_dict: bytes) -> bytes:
    """Decompresses one MSZIP CK block, patching Microsoft D3DX's omitted-NLEN stored-block quirk if hit."""
    try:
        d = zlib.decompressobj(-15, zdict=prev_dict) if prev_dict else zlib.decompressobj(-15)
        return d.decompress(body, u_len)
    except zlib.error as exc:
        if "invalid stored block lengths" not in str(exc).lower():
            raise
        # Binary-search the exact byte where zlib stops cleanly before the malformed stored sub-block
        lo, hi = 0, len(body)
        best_out = b""
        while lo < hi:
            mid = (lo + hi + 1) // 2
            try:
                d_probe = zlib.decompressobj(-15, zdict=prev_dict) if prev_dict else zlib.decompressobj(-15)
                out_probe = d_probe.decompress(body[:mid])
                lo = mid
                best_out = out_probe
            except zlib.error:
                hi = mid - 1
        rem_out = u_len - len(best_out)
        if rem_out <= 0:
            raise
        for ins_at in range(max(0, lo - 4), min(len(body) - 1, lo + 4)):
            cand_len = struct.unpack_from("<H", body, ins_at)[0]
            if cand_len == rem_out:
                nlen = (~cand_len) & 0xFFFF
                patched = body[: ins_at + 2] + struct.pack("<H", nlen) + body[ins_at + 2 :]
                try:
                    d_fix = zlib.decompressobj(-15, zdict=prev_dict) if prev_dict else zlib.decompressobj(-15)
                    dec_fix = d_fix.decompress(patched, u_len)
                    if len(dec_fix) == u_len:
                        return dec_fix
                except zlib.error:
                    continue
        raise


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
        dec = _decompress_mszip_block_lenient(body, u_len, prev_dict)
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
                pos += slen + 2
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


def _store_anim_key(track: XAnimTrack, key_type: int, nkeys: int, ints: list[int], flts: list[float]) -> None:
    """Decodes DirectX AnimationKey arrays into `track` for key types 0 (rot), 1 (scale), 2 (pos), 4 (mat4)."""
    # ints starts with [key_type, nkeys, tick0, count0, tick1, count1, ...]
    ip = 2
    fp = 0
    for _ in range(nkeys):
        if ip + 1 >= len(ints):
            break
        tick = ints[ip]
        cnt = ints[ip + 1]
        ip += 2
        if fp + cnt > len(flts):
            break
        vals = flts[fp : fp + cnt]
        fp += cnt
        if key_type == 0 and cnt == 4:
            # DirectX .X AnimationKey rot is (w, x, y, z) -> normalize to (x, y, z, w)
            track.rot_keys.append((tick, (vals[1], vals[2], vals[3], vals[0])))
        elif key_type == 1 and cnt == 3:
            track.scale_keys.append((tick, (vals[0], vals[1], vals[2])))
        elif key_type == 2 and cnt == 3:
            track.trans_keys.append((tick, (vals[0], vals[1], vals[2])))
        elif key_type == 4 and cnt == 16:
            track.mat_keys.append((tick, tuple(vals)))


def _parse_bin_scene(buf: bytes) -> XScene:
    st = _BinStream(buf)
    scene = XScene()
    named_mats: dict[str, XMaterial] = {}
    ticks_per_sec = [4800.0]

    def parse_material_block(mat_name: str) -> XMaterial:
        _, flts, _ = st.collect_ints_floats_strings()
        mat = XMaterial(
            name=mat_name,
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
                if st.peek() and st.peek()[0] == TOK_NAME:
                    st.next()
                if st.peek() and st.peek()[0] == TOK_OBRACE:
                    st.next()
                    if cname == "TextureFilename":
                        _, _, strs = st.collect_ints_floats_strings()
                        if strs:
                            mat.texture = strs[0]
                    st.skip_block()
                continue
            st.next()
        if mat_name:
            named_mats[mat_name] = mat
        return mat

    def parse_block(
        type_name: str,
        obj_name: str,
        parent_mat: tuple[float, ...],
        parent_frame: XFrame | None = None,
        cur_mesh: XMesh | None = None,
        cur_anim_set: XAnimSet | None = None,
        cur_anim_track: XAnimTrack | None = None,
    ) -> None:
        if type_name == "AnimTicksPerSecond":
            ints, _, _ = st.collect_ints_floats_strings()
            if ints and ints[0] > 0:
                ticks_per_sec[0] = float(ints[0])
            st.skip_block()
            return

        if type_name == "Material":
            mat = parse_material_block(obj_name)
            if cur_mesh is not None:
                cur_mesh.materials.append(mat)
            return

        if type_name == "Frame":
            frame = XFrame(name=obj_name, local_matrix=IDENTITY_MAT)
            if parent_frame is not None:
                parent_frame.children.append(frame)
            else:
                scene.frames.append(frame)
            world_mat = parent_mat
            while st.idx < len(st.tokens):
                t, v = st.peek()
                if t == TOK_CBRACE:
                    st.next()
                    break
                if t == TOK_TEMPLATE:
                    st.next()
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
                                frame.local_matrix = tuple(flts[:16])
                                world_mat = mul_mat4_row(frame.local_matrix, parent_mat)
                            st.skip_block()
                        else:
                            parse_block(cname, sub_name, world_mat, frame, cur_mesh, cur_anim_set, cur_anim_track)
                    continue
                st.next()
            return

        if type_name == "Mesh":
            ints, flts, _ = st.collect_ints_floats_strings()
            fname = parent_frame.name if parent_frame is not None else ""
            mesh = XMesh(name=obj_name or fname or "mesh", world_matrix=parent_mat, frame_name=fname)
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
                        parse_block(cname, sub_name, parent_mat, parent_frame, mesh)
                    continue
                st.next()
            if parent_frame is not None:
                parent_frame.meshes.append(mesh)
            else:
                scene.loose_meshes.append(mesh)
            return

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
            return

        if type_name == "MeshTextureCoords" and cur_mesh is not None:
            ints, flts, _ = st.collect_ints_floats_strings()
            if ints and flts:
                nuv = ints[0]
                cur_mesh.uvs = [(flts[i * 2], flts[i * 2 + 1]) for i in range(min(nuv, len(flts) // 2))]
            st.skip_block()
            return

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
                if t == TOK_OBRACE:
                    # Named material reference: { MatName }
                    st.next()
                    ref_name = ""
                    if st.peek() and st.peek()[0] == TOK_NAME:
                        ref_name = st.next()[1]  # type: ignore[assignment]
                    st.skip_block()
                    if ref_name in named_mats:
                        cur_mesh.materials.append(named_mats[ref_name])
                    continue
                if t == TOK_NAME:
                    st.next()
                    cname = v  # type: ignore[assignment]
                    sub_name = ""
                    if st.peek() and st.peek()[0] == TOK_NAME:
                        sub_name = st.next()[1]  # type: ignore[assignment]
                    if st.peek() and st.peek()[0] == TOK_OBRACE:
                        st.next()
                        parse_block(cname, sub_name, parent_mat, parent_frame, cur_mesh)
                    continue
                st.next()
            return

        if type_name == "SkinWeights" and cur_mesh is not None:
            ints, flts, strs = st.collect_ints_floats_strings()
            if strs and ints and len(flts) >= 16:
                nw = ints[0]
                v_indices = ints[1 : 1 + nw]
                v_weights = flts[:nw]
                mat_off = tuple(flts[nw : nw + 16])
                if len(mat_off) == 16:
                    cur_mesh.skin_weights.append(XSkinWeight(strs[0], v_indices, v_weights, mat_off))
            st.skip_block()
            return

        if type_name == "AnimationSet":
            aset = XAnimSet(name=obj_name or "AnimSet", ticks_per_second=ticks_per_sec[0])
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
                        parse_block(cname, sub_name, parent_mat, None, None, aset, None)
                    continue
                st.next()
            if aset.tracks:
                scene.anim_sets.append(aset)
            return

        if type_name == "Animation" and cur_anim_set is not None:
            trk = XAnimTrack(frame_name="")
            while st.idx < len(st.tokens):
                t, v = st.peek()
                if t == TOK_CBRACE:
                    st.next()
                    break
                if t == TOK_OBRACE:
                    st.next()
                    if st.peek() and st.peek()[0] == TOK_NAME:
                        trk.frame_name = st.next()[1]  # type: ignore[assignment]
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
                        parse_block(cname, sub_name, parent_mat, None, None, cur_anim_set, trk)
                    continue
                st.next()
            if trk.frame_name and (trk.rot_keys or trk.scale_keys or trk.trans_keys or trk.mat_keys):
                cur_anim_set.tracks.append(trk)
            return

        if type_name == "AnimationKey" and cur_anim_track is not None:
            ints, flts, _ = st.collect_ints_floats_strings()
            if len(ints) >= 2:
                _store_anim_key(cur_anim_track, ints[0], ints[1], ints, flts)
            st.skip_block()
            return

        st.skip_block()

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
                parse_block(cname, sub_name, IDENTITY_MAT)
    return scene


# ---------------------------------------------------------------------------
# DirectX Text .X Parser (for xof 0303txt 0032)
# ---------------------------------------------------------------------------
_TXT_TOK_RE = re.compile(
    r'"([^"]*)"|([{}])|([A-Za-z_][A-Za-z0-9_.\-]*)|([-+]?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][-+]?\d+)?)'
)


def _parse_txt_scene(text: str) -> XScene:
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
    scene = XScene()
    named_mats: dict[str, XMaterial] = {}
    ticks_per_sec = [4800.0]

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

    def parse_material_block(mat_name: str) -> XMaterial:
        nums = read_nums()
        mat = XMaterial(
            name=mat_name,
            diffuse=(nums[0], nums[1], nums[2], nums[3]) if len(nums) >= 4 else (1.0, 1.0, 1.0, 1.0),
        )
        while pos[0] < n:
            k, v = toks[pos[0]]
            if k == "}":
                pos[0] += 1
                break
            if k == "ID":
                pos[0] += 1
                if pos[0] < n and toks[pos[0]][0] == "ID":
                    pos[0] += 1
                if pos[0] < n and toks[pos[0]][0] == "{":
                    pos[0] += 1
                    if v == "TextureFilename":
                        if pos[0] < n and toks[pos[0]][0] == "STR":
                            mat.texture = toks[pos[0]][1]
                            pos[0] += 1
                    skip_block()
                continue
            pos[0] += 1
        if mat_name:
            named_mats[mat_name] = mat
        return mat

    def parse_block(
        tname: str,
        oname: str,
        parent_mat: tuple[float, ...],
        parent_frame: XFrame | None = None,
        cur_mesh: XMesh | None = None,
        cur_anim_set: XAnimSet | None = None,
        cur_anim_track: XAnimTrack | None = None,
    ) -> None:
        if tname == "template":
            skip_block()
            return
        if tname == "AnimTicksPerSecond":
            nums = read_nums()
            if nums and nums[0] > 0:
                ticks_per_sec[0] = float(nums[0])
            skip_block()
            return
        if tname == "Material":
            mat = parse_material_block(oname)
            if cur_mesh is not None:
                cur_mesh.materials.append(mat)
            return
        if tname == "Frame":
            frame = XFrame(name=oname, local_matrix=IDENTITY_MAT)
            if parent_frame is not None:
                parent_frame.children.append(frame)
            else:
                scene.frames.append(frame)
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
                                frame.local_matrix = tuple(nums[:16])
                                wmat = mul_mat4_row(frame.local_matrix, parent_mat)
                            skip_block()
                        else:
                            parse_block(v, sub_name, wmat, frame, cur_mesh, cur_anim_set, cur_anim_track)
                    continue
                pos[0] += 1
            return
        if tname == "Mesh":
            nums = read_nums()
            fname = parent_frame.name if parent_frame is not None else ""
            mesh = XMesh(name=oname or fname or "mesh", world_matrix=parent_mat, frame_name=fname)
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
                        parse_block(v, sub_name, parent_mat, parent_frame, mesh)
                    continue
                pos[0] += 1
            if parent_frame is not None:
                parent_frame.meshes.append(mesh)
            else:
                scene.loose_meshes.append(mesh)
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
                if k == "{":
                    # Material reference block: { PDX12_-_Default }
                    pos[0] += 1
                    ref_name = ""
                    if pos[0] < n and toks[pos[0]][0] == "ID":
                        ref_name = toks[pos[0]][1]
                        pos[0] += 1
                    skip_block()
                    if ref_name in named_mats:
                        cur_mesh.materials.append(named_mats[ref_name])
                    continue
                if k == "ID":
                    pos[0] += 1
                    sub_name = ""
                    if pos[0] < n and toks[pos[0]][0] == "ID":
                        sub_name = toks[pos[0]][1]
                        pos[0] += 1
                    if pos[0] < n and toks[pos[0]][0] == "{":
                        pos[0] += 1
                        parse_block(v, sub_name, parent_mat, parent_frame, cur_mesh)
                    continue
                pos[0] += 1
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
        if tname == "AnimationSet":
            aset = XAnimSet(name=oname or "AnimSet", ticks_per_second=ticks_per_sec[0])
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
                        parse_block(v, sub_name, parent_mat, None, None, aset, None)
                    continue
                pos[0] += 1
            if aset.tracks:
                scene.anim_sets.append(aset)
            return
        if tname == "Animation" and cur_anim_set is not None:
            trk = XAnimTrack(frame_name="")
            while pos[0] < n:
                k, v = toks[pos[0]]
                if k == "}":
                    pos[0] += 1
                    break
                if k == "{":
                    pos[0] += 1
                    if pos[0] < n and toks[pos[0]][0] == "ID":
                        trk.frame_name = toks[pos[0]][1]
                        pos[0] += 1
                    skip_block()
                    continue
                if k == "ID":
                    pos[0] += 1
                    sub_name = ""
                    if pos[0] < n and toks[pos[0]][0] == "ID":
                        sub_name = toks[pos[0]][1]
                        pos[0] += 1
                    if pos[0] < n and toks[pos[0]][0] == "{":
                        pos[0] += 1
                        parse_block(v, sub_name, parent_mat, None, None, cur_anim_set, trk)
                    continue
                pos[0] += 1
            if trk.frame_name and (trk.rot_keys or trk.scale_keys or trk.trans_keys or trk.mat_keys):
                cur_anim_set.tracks.append(trk)
            return
        if tname == "AnimationKey" and cur_anim_track is not None:
            nums = read_nums()
            if len(nums) >= 2:
                key_type = int(nums[0])
                nkeys = int(nums[1])
                p = 2
                for _ in range(nkeys):
                    if p + 1 >= len(nums):
                        break
                    tick = int(nums[p])
                    cnt = int(nums[p + 1])
                    p += 2
                    if p + cnt > len(nums):
                        break
                    vals = nums[p : p + cnt]
                    p += cnt
                    if key_type == 0 and cnt == 4:
                        cur_anim_track.rot_keys.append((tick, (vals[1], vals[2], vals[3], vals[0])))
                    elif key_type == 1 and cnt == 3:
                        cur_anim_track.scale_keys.append((tick, (vals[0], vals[1], vals[2])))
                    elif key_type == 2 and cnt == 3:
                        cur_anim_track.trans_keys.append((tick, (vals[0], vals[1], vals[2])))
                    elif key_type == 4 and cnt == 16:
                        cur_anim_track.mat_keys.append((tick, tuple(vals)))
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
    return scene


def parse_directx_scene(raw: bytes) -> XScene:
    if not raw.startswith(b"xof "):
        raise ValueError(f"Not a DirectX xof file: {raw[:16]!r}")
    hdr = raw[:16].decode("ascii", errors="replace")
    if hdr.startswith("xof 0303bzip"):
        return _parse_bin_scene(decompress_mszip_xof(raw))
    if hdr.startswith("xof 0303bin"):
        return _parse_bin_scene(raw[16:])
    if hdr.startswith("xof 0303txt"):
        return _parse_txt_scene(raw[16:].decode("latin1", errors="replace"))
    raise ValueError(f"Unsupported DirectX xof header: {hdr!r}")


def parse_kme(raw: bytes, name: str = "kme_mesh") -> list[XMesh]:
    """Parses KOG binary static mesh (`KME `) files used by Elder & Altera Village `.Y` assets."""
    if len(raw) < 60 or not raw.startswith(b"KME "):
        raise ValueError(f"Not a KOG KME mesh file: {raw[:16]!r}")

    (
        _magic,
        _version,
        fvf,
        options,
        mat_count,
        mat_offset,
        vtx_count,
        vtx_offset,
        face_count,
        idx_offset,
        attr_offset,
    ) = struct.unpack_from("<11I", raw, 0)

    materials: list[XMaterial] = []
    for i in range(mat_count):
        moff = mat_offset + i * 72
        if moff + 72 > len(raw):
            break
        r, g, b, a = struct.unpack_from("<4f", raw, moff)
        tex_off = struct.unpack_from("<I", raw, moff + 68)[0]
        tex_name: str | None = None
        if tex_off and tex_off + 4 <= len(raw):
            slen = struct.unpack_from("<I", raw, tex_off)[0]
            if 0 < slen < 512 and tex_off + 4 + slen <= len(raw):
                tex_name = raw[tex_off + 4 : tex_off + 4 + slen].decode("latin1", errors="replace").rstrip("\x00")
        materials.append(XMaterial(name=f"kme_mat_{i}", diffuse=(r, g, b, a), texture=tex_name))

    has_xyz = bool(fvf & 0x002)
    has_normal = bool(fvf & 0x010)
    has_diffuse = bool(fvf & 0x040)
    has_specular = bool(fvf & 0x080)
    tex_count = (fvf >> 8) & 0x0F

    stride = (
        (12 if has_xyz else 0)
        + (12 if has_normal else 0)
        + (4 if has_diffuse else 0)
        + (4 if has_specular else 0)
        + tex_count * 8
    )
    if stride <= 0 or not has_xyz:
        raise ValueError(f"Unsupported KME FVF: 0x{fvf:x}")

    positions: list[tuple[float, float, float]] = []
    normals: list[tuple[float, float, float]] = []
    uvs: list[tuple[float, float]] = []

    for i in range(vtx_count):
        cur = vtx_offset + i * stride
        if cur + stride > len(raw):
            break
        px, py, pz = struct.unpack_from("<3f", raw, cur)
        cur += 12
        positions.append((px, py, pz))
        if has_normal:
            nx, ny, nz = struct.unpack_from("<3f", raw, cur)
            cur += 12
            normals.append((nx, ny, nz))
        if has_diffuse:
            cur += 4
        if has_specular:
            cur += 4
        if tex_count > 0:
            u, v = struct.unpack_from("<2f", raw, cur)
            uvs.append((u, v))

    use_32bit = bool(options & 0x01)
    idx_fmt = "<3I" if use_32bit else "<3H"
    idx_step = 12 if use_32bit else 6

    faces: list[list[int]] = []
    face_materials: list[int] = []
    for f in range(face_count):
        ioff = idx_offset + f * idx_step
        if ioff + idx_step > len(raw):
            break
        i0, i1, i2 = struct.unpack_from(idx_fmt, raw, ioff)
        faces.append([i0, i1, i2])
        aoff = attr_offset + f * 4
        if attr_offset and aoff + 4 <= len(raw):
            face_materials.append(struct.unpack_from("<I", raw, aoff)[0])
        else:
            face_materials.append(0)

    return [
        XMesh(
            name=name,
            world_matrix=IDENTITY_MAT,
            frame_name=name,
            positions=positions,
            faces=faces,
            normals=normals,
            normal_faces=[list(f) for f in faces] if normals else [],
            uvs=uvs,
            face_materials=face_materials,
            materials=materials,
        )
    ]


def parse_directx_x(raw: bytes) -> list[XMesh]:
    if raw.startswith(b"KME "):
        return parse_kme(raw)
    return parse_directx_scene(raw).all_meshes()

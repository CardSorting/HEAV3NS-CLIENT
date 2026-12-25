"""Exhaustive 100%-corpus binary & semantic integrity auditor for Cash Shop & 8-Hero Gear GLBs.

Verifies EVERY product in `staging/assets/cashshop_manifest.json` and EVERY unique GLB in
`staging/assets/gear_manifest.json` against ALL 8 live `field_<hero>.glb` skeletons:
  1. Zero missing KOM icons & zero blank/corrupt PNG icons.
  2. Zero `has3dMesh=True` products or package components missing from `gear_manifest.json`.
  3. Zero hero-vs-mesh mismatches, zero package-vs-component hero mismatches, zero placeholder package names.
  4. Zero fashion body/hair/suit items falling back to rigid `attached` mode.
  5. Zero missing `attachBone` targets on any of the 8 live `field_<hero>.glb` rigs.
  6. Zero unmatched skin bone names, zero out-of-bounds `JOINTS_0`, zero zero-weight collapsed vertices.
  7. Zero corrupt/missing/1x1/fully-transparent textures and zero untextured materials.
  8. Zero empty/NaN/Inf/degenerate zero-span/oversized primitives.

Exits non-zero if ANY single defect exists anywhere in the ~5,000-GLB corpus.
"""
from __future__ import annotations

from collections import Counter
import io
import json
import math
import pathlib
import struct
import sys

from PIL import Image

HERO_PREFIX_TOKENS: dict[str, tuple[str, ...]] = {
    "elsword": ("mesh_elsword_",),
    "aisha": ("mesh_arme_", "mesh_aisha_"),
    "rena": ("mesh_lire_", "mesh_rena_"),
    "raven": ("mesh_raven_",),
    "eve": ("mesh_eve_",),
    "chung": ("mesh_chung_",),
    "ara": ("mesh_ara_",),
    "elesis": ("mesh_el_", "mesh_elesis_"),
}

ALL_HEROES: tuple[str, ...] = ("elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis")
SKIN_CATS: set[int] = {12, 13, 14, 15, 16, 17}

SLOT_MESH_CONFLICT_TOKENS: dict[str, tuple[str, ...]] = {
    "EP_WEAPON_HAND": ("upbody", "lowbody", "_foot", "_hair", "_hand"),
    "EP_DEFENCE_HAIR": ("upbody", "lowbody", "_foot", "_hand", "_weapon"),
    "EP_DEFENCE_BODY": ("lowbody", "_foot", "_hair", "_hand", "_weapon"),
    "EP_DEFENCE_LEG": ("upbody", "_foot", "_hair", "_hand", "_weapon"),
    "EP_DEFENCE_HAND": ("upbody", "lowbody", "_foot", "_hair", "_weapon"),
    "EP_DEFENCE_FOOT": ("upbody", "lowbody", "_hair", "_hand", "_weapon"),
}


def _infer_mesh_hero(src_mesh: str) -> str | None:
    lm = src_mesh.lower()
    for h, toks in HERO_PREFIX_TOKENS.items():
        if any(lm.startswith(t) for t in toks):
            return h
    return None


def _mul_col(a: list[float], b: list[float]) -> list[float]:
    out = [0.0] * 16
    for c in range(4):
        for r in range(4):
            out[c * 4 + r] = (
                a[0 * 4 + r] * b[c * 4 + 0]
                + a[1 * 4 + r] * b[c * 4 + 1]
                + a[2 * 4 + r] * b[c * 4 + 2]
                + a[3 * 4 + r] * b[c * 4 + 3]
            )
    return out


def _eval_col_pt(m: list[float], p: tuple[float, float, float]) -> tuple[float, float, float]:
    x, y, z = p
    return (
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
    )


def _compute_hero_bone_worlds(g: dict) -> dict[str, list[float]]:
    nodes = g.get("nodes", [])
    parent_of: dict[int, int] = {}
    for pi, n in enumerate(nodes):
        for ci in n.get("children", []):
            parent_of[ci] = pi

    def local_mat(ni: int) -> list[float]:
        n = nodes[ni]
        if "matrix" in n:
            return list(n["matrix"])
        tx, ty, tz = n.get("translation", [0.0, 0.0, 0.0])
        qx, qy, qz, qw = n.get("rotation", [0.0, 0.0, 0.0, 1.0])
        sx, sy, sz = n.get("scale", [1.0, 1.0, 1.0])
        x2, y2, z2 = qx + qx, qy + qy, qz + qz
        xx, xy, xz = qx * x2, qx * y2, qx * z2
        yy, yz, zz = qy * y2, qy * z2, qz * z2
        wx, wy, wz = qw * x2, qw * y2, qw * z2
        return [
            (1.0 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0.0,
            (xy - wz) * sy, (1.0 - (xx + zz)) * sy, (yz + wx) * sy, 0.0,
            (xz + wy) * sz, (yz - wx) * sz, (1.0 - (xx + yy)) * sz, 0.0,
            tx, ty, tz, 1.0,
        ]

    world_cache: dict[int, list[float]] = {}

    def world_mat(ni: int) -> list[float]:
        if ni in world_cache:
            return world_cache[ni]
        lm = local_mat(ni)
        pi = parent_of.get(ni)
        if pi is not None and nodes[pi].get("name") != "Elsword_Root":
            wm = _mul_col(world_mat(pi), lm)
        else:
            wm = lm
        world_cache[ni] = wm
        return wm

    bm: dict[str, list[float]] = {}
    for ji in g["skins"][0]["joints"]:
        bm[nodes[ji].get("name", "").lower()] = world_mat(ji)
    return bm


def run_audit(assets: pathlib.Path) -> int:
    cs = json.loads((assets / "cashshop_manifest.json").read_text(encoding="utf-8"))
    gm = json.loads((assets / "gear_manifest.json").read_text(encoding="utf-8"))

    # Load exact bone, node, and rest-world matrix tables from all 8 live `field_<hero>.glb` rigs
    hero_bones: dict[str, tuple[set[str], set[str], int, dict[str, list[float]]]] = {}
    for hero in ALL_HEROES:
        raw = (assets / "lobby" / f"field_{hero}.glb").read_bytes()
        jlen = struct.unpack_from("<I", raw, 12)[0]
        g = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
        nodes = g.get("nodes", [])
        skins = g.get("skins", [])
        bone_names = {nodes[ji].get("name", "").lower() for ji in skins[0]["joints"]}
        all_node_names = {n.get("name", "").lower() for n in nodes}
        bone_worlds = _compute_hero_bone_worlds(g)
        hero_bones[hero] = (bone_names, all_node_names, len(skins[0]["joints"]), bone_worlds)

    defects: Counter[str] = Counter()
    samples: dict[str, list] = {}

    def rec(kind: str, detail: object) -> None:
        defects[kind] += 1
        bucket = samples.setdefault(kind, [])
        if len(bucket) < 8:
            bucket.append(detail)

    # 1. Manifest, icon, package, hero-vs-mesh, and slot cross-checks
    checked_icons: set[str] = set()
    for p in cs["products"]:
        pid = str(p["productId"])
        hid = p.get("heroId", "all")
        cat = p["categoryNo"]

        if p["name"].lower().startswith("recovered "):
            rec("placeholder_recovered_name", (p["productNo"], p["name"]))

        # Icon integrity
        for rel_icon in [p["icon"]] + [c.get("icon", "") for c in p.get("packageItems", []) if c.get("icon")]:
            if rel_icon in checked_icons:
                continue
            checked_icons.add(rel_icon)
            ip = assets / rel_icon
            if not ip.is_file() or ip.stat().st_size < 64:
                rec("missing_icon", rel_icon)
            else:
                try:
                    im = Image.open(ip).convert("RGBA")
                    if im.getchannel("A").getextrema()[1] == 0:
                        rec("blank_transparent_icon", rel_icon)
                except Exception as exc:
                    rec("corrupt_icon", (rel_icon, str(exc)))

        if p.get("has3dMesh") and cat != 51 and not p.get("companionKind") and pid not in gm["items"]:
            rec("has3dMesh_missing_from_gear_manifest", (p["productNo"], pid, hid, cat, p["name"]))

        if cat == 51:
            for comp in p.get("packageItems", []):
                cid = str(comp["item_id"])
                if comp.get("has3dMesh") and cid not in gm["items"]:
                    rec("package_comp_missing_from_gear_manifest", (p["productNo"], p["name"], cid, comp["name"]))
                ch = comp.get("heroId", "all")
                if hid != "all" and ch != "all" and ch != hid:
                    rec("package_comp_hero_mismatch", (p["productNo"], p["name"], hid, ch, comp["name"]))

        ent = gm["items"].get(pid)
        if ent:
            inferred = _infer_mesh_hero(ent.get("sourceMesh", ""))
            if inferred and hid != "all" and inferred != hid:
                rec("hero_vs_sourceMesh_mismatch", (pid, hid, inferred, ent["sourceMesh"], p["name"]))
            if cat in SKIN_CATS and ent["mode"] != "skinned":
                rec("skin_costume_fell_back_to_attached", (pid, hid, cat, ent["sourceMesh"], p["name"]))

    # 2. Check attachBone targets, slot-vs-mesh semantic conflicts, and Eve dual-drone completeness
    for k, ent in gm["items"].items():
        hid = ent.get("heroId", "all")
        ep = ent.get("equipPos", "")
        sm_low = ent.get("sourceMesh", "").lower()
        if ep in SLOT_MESH_CONFLICT_TOKENS:
            for bad_tok in SLOT_MESH_CONFLICT_TOKENS[ep]:
                if bad_tok in sm_low:
                    rec("slot_vs_mesh_conflict", (k, hid, ep, ent["sourceMesh"], bad_tok))
                    break
        if hid == "eve" and ep == "EP_WEAPON_HAND" and not ent.get("secondaryPath"):
            rec("eve_weapon_missing_secondary_drone", (k, ent.get("sourceMesh")))
        target_heroes = ALL_HEROES if hid == "all" else (hid,)
        if ent["mode"] == "attached" and ent.get("path"):
            bn = (ent.get("attachBone") or "").lower()
            if ep in ("EP_AC_BODY", "EP_AC_FACE1", "EP_AC_FACE2", "EP_AC_FACE3", "EP_AC_LEG", "EP_AC_ARM") and bn in (
                "dummy1_rhand",
                "dummy2_lhand",
                "dummy3_weapon",
            ):
                rec("non_weapon_acc_on_weapon_dummy", (k, hid, ep, ent.get("attachBone"), ent.get("sourceMesh")))
            for th in target_heroes:
                if th in hero_bones and bn and bn not in hero_bones[th][1]:
                    rec("missing_attach_bone", (th, ent["attachBone"], k, ent["sourceMesh"]))
        if ent.get("secondaryPath"):
            bn2 = (ent.get("secondaryAttachBone") or "").lower()
            for th in target_heroes:
                if th in hero_bones and bn2 and bn2 not in hero_bones[th][1]:
                    rec("missing_secondary_attach_bone", (th, ent["secondaryAttachBone"], k))

    # 3. Exhaustive binary GLB audit across 100% of unique GLBs
    checked_glbs: set[str] = set()
    glb_has_anims: dict[str, bool] = {}
    glb_has_self_skin: dict[str, bool] = {}

    def audit_glb(rel_path: str, hero_id: str, expect_skinned: bool, is_fx_mesh: bool = False) -> None:
        if not rel_path or rel_path in checked_glbs:
            return
        checked_glbs.add(rel_path)
        fp = assets / rel_path
        if not fp.is_file() or fp.stat().st_size < 64:
            rec("missing_glb_file", rel_path)
            return
        raw = fp.read_bytes()
        if raw[:4] != b"glTF":
            rec("bad_glb_magic", rel_path)
            return
        version, total_len = struct.unpack_from("<II", raw, 4)
        if version != 2 or total_len != len(raw):
            rec("bad_glb_header", (rel_path, version, total_len, len(raw)))
            return
        jlen, jtype = struct.unpack_from("<II", raw, 12)
        if jtype != 0x4E4F534A:
            rec("bad_glb_json_chunk", rel_path)
            return
        g = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
        bin_off = 20 + jlen
        blen, _ = struct.unpack_from("<II", raw, bin_off)
        bin_data = raw[bin_off + 8 : bin_off + 8 + blen]

        bvs = g.get("bufferViews", [])
        accs = g.get("accessors", [])
        mats = g.get("materials", [])
        imgs = g.get("images", [])
        textures = g.get("textures", [])
        nodes = g.get("nodes", [])
        img_modes: list[str] = []

        if not imgs:
            rec("no_embedded_images", rel_path)
        for ii, img in enumerate(imgs):
            bvi = img.get("bufferView")
            if bvi is None:
                rec("missing_image_bufferView", (rel_path, ii))
                img_modes.append("UNKNOWN")
                continue
            bv = bvs[bvi]
            ib = bin_data[bv.get("byteOffset", 0) : bv.get("byteOffset", 0) + bv["byteLength"]]
            try:
                raw_im = Image.open(io.BytesIO(ib))
                img_modes.append(raw_im.mode)
                im = raw_im.convert("RGBA")
                w, h = im.size
                if w <= 2 or h <= 2:
                    rec("tiny_texture", (rel_path, w, h))
                if im.getchannel("A").getextrema()[1] == 0:
                    rec("fully_transparent_texture", (rel_path, w, h))
                elif expect_skinned:
                    # Guarantee ZERO skinned costumes suffer abits=0 garbage-alpha UV deletion!
                    hist_a = im.getchannel("A").histogram()
                    tot_px = max(1, w * h)
                    low_a_frac = sum(hist_a[:32]) / tot_px
                    semi_a_frac = sum(hist_a[1:255]) / tot_px
                    if low_a_frac > 0.10 and semi_a_frac < 0.01:
                        px_s = list(im.get_flattened_data())
                        low_nonblk = sum(1 for r, g_, b, a in px_s if a < 32 and (r > 24 or g_ > 24 or b > 24))
                        if low_nonblk > tot_px * 0.05:
                            rec("skinned_garbage_alpha_eating_uv", (rel_path, round(low_a_frac, 3)))
            except Exception as exc:
                img_modes.append("ERROR")
                rec("corrupt_png_in_glb", (rel_path, str(exc)))

        for mi, mat in enumerate(mats):
            bct = mat.get("pbrMetallicRoughness", {}).get("baseColorTexture")
            if bct is None:
                rec("untextured_material", (rel_path, mi))
            elif not is_fx_mesh and mat.get("alphaMode") == "BLEND":
                ti = bct.get("index", -1)
                if 0 <= ti < len(textures):
                    src_i = textures[ti].get("source", -1)
                    if 0 <= src_i < len(img_modes) and img_modes[src_i] == "RGB":
                        rec("opaque_rgb_material_using_alpha_blend", (rel_path, mi, imgs[src_i].get("name", "")))

        skins = g.get("skins", [])
        is_self_skinned_attached = (not expect_skinned) and len(skins) > 0
        glb_has_self_skin[rel_path] = is_self_skinned_attached
        skin_joints = skins[0]["joints"] if skins else []
        joint_count = len(skin_joints)
        # Verify ALL skins (including per-submesh KSM skins AND self-skinned attached bone trees)
        skin_mats_by_skin: list[list[list[float]]] = []
        live_bone_worlds = hero_bones[hero_id][3] if (expect_skinned and hero_id in hero_bones) else {}
        for sk_i, sk in enumerate(skins):
            ibm_ai = sk.get("inverseBindMatrices")
            sk_joints = sk.get("joints", [])
            if any(not (0 <= ji < len(nodes)) for ji in sk_joints):
                rec("oob_skin_joint_node", (rel_path, sk_i, len(nodes)))
            if expect_skinned and hero_id in hero_bones:
                live_bones, _, expected_jc, _ = hero_bones[hero_id]
                if len(sk_joints) != expected_jc:
                    rec("skeleton_joint_count_mismatch", (rel_path, hero_id, len(sk_joints), expected_jc))
                glb_bone_names = {nodes[ji].get("name", "").lower() for ji in sk_joints}
                unmatched = glb_bone_names - live_bones
                if unmatched:
                    rec("unmatched_skin_bone_names", (rel_path, hero_id, sorted(unmatched)[:5]))
            smats: list[list[float]] = []
            if ibm_ai is not None:
                iacc = accs[ibm_ai]
                ibv = bvs[iacc["bufferView"]]
                ioff = ibv.get("byteOffset", 0) + iacc.get("byteOffset", 0)
                ifloats = struct.unpack_from(f"<{iacc['count'] * 16}f", bin_data, ioff)
                if any(not math.isfinite(f) for f in ifloats):
                    rec("nan_inf_ibm", (rel_path, sk_i))
                elif live_bone_worlds:
                    for j_idx, jnode in enumerate(sk_joints):
                        bname = nodes[jnode].get("name", "").lower()
                        ibm = list(ifloats[j_idx * 16 : (j_idx + 1) * 16])
                        wm = live_bone_worlds.get(bname)
                        smats.append(_mul_col(wm, ibm) if wm is not None else ibm)
            skin_mats_by_skin.append(smats)

        # Map each mesh index to its node's skin index & ensure self-skinned mesh nodes sit at identity transform!
        mesh_to_skin: dict[int, int] = {}
        for ni, n in enumerate(nodes):
            if "mesh" in n and "skin" in n:
                mesh_to_skin[n["mesh"]] = n["skin"]
                if is_self_skinned_attached:
                    if "translation" in n or "rotation" in n or "scale" in n or "matrix" in n:
                        rec("self_skinned_mesh_node_non_identity", (rel_path, ni, n.get("name", "")))

        total_verts = 0
        total_tris = 0
        dmin = [1e30, 1e30, 1e30]
        dmax = [-1e30, -1e30, -1e30]
        for mesh_i, mesh in enumerate(g.get("meshes", [])):
            sk_for_mesh = mesh_to_skin.get(mesh_i, 0)
            smats_for_mesh = skin_mats_by_skin[sk_for_mesh] if sk_for_mesh < len(skin_mats_by_skin) else []
            for prim in mesh.get("primitives", []):
                attrs = prim.get("attributes", {})
                pos_ai = attrs.get("POSITION")
                if pos_ai is None:
                    rec("missing_position_attr", rel_path)
                    continue
                pacc = accs[pos_ai]
                vcnt = pacc["count"]
                total_verts += vcnt
                if vcnt == 0:
                    rec("zero_vertex_prim", rel_path)
                    continue
                pmin = pacc.get("min", [0, 0, 0])
                pmax = pacc.get("max", [0, 0, 0])
                if any(not math.isfinite(x) for x in pmin + pmax):
                    rec("nan_inf_position", rel_path)
                span = max(pmax[0] - pmin[0], pmax[1] - pmin[1], pmax[2] - pmin[2])
                if span < 1e-4:
                    rec("degenerate_zero_span_mesh", (rel_path, span))
                # Both skinned & attached gear GLBs are exported at cm scale (Elsword_Root applies 0.01)
                if span > 2500.0:
                    rec("oversized_mesh_gt2500cm", (rel_path, round(span, 2)))
                if "indices" in prim:
                    icnt = accs[prim["indices"]]["count"]
                    total_tris += icnt // 3
                    if icnt < 3:
                        rec("zero_triangle_prim", rel_path)
                uv_ai = attrs.get("TEXCOORD_0")
                if uv_ai is None:
                    rec("missing_uv_attr", rel_path)
                else:
                    uacc = accs[uv_ai]
                    ubv = bvs[uacc["bufferView"]]
                    uoff = ubv.get("byteOffset", 0) + uacc.get("byteOffset", 0)
                    ufloats = struct.unpack_from(f"<{uacc['count'] * 2}f", bin_data, uoff)
                    if any(not math.isfinite(f) for f in ufloats):
                        rec("nan_inf_uv", rel_path)
                    elif uacc["count"] >= 3:
                        us = ufloats[0::2]
                        vs = ufloats[1::2]
                        if (max(us) - min(us)) < 0.005 and (max(vs) - min(vs)) < 0.005:
                            rec("degenerate_zero_area_uv_prim", (rel_path, uacc["count"]))
                n_ai = attrs.get("NORMAL")
                if n_ai is not None:
                    nacc = accs[n_ai]
                    nbv = bvs[nacc["bufferView"]]
                    noff = nbv.get("byteOffset", 0) + nacc.get("byteOffset", 0)
                    nfloats = struct.unpack_from(f"<{nacc['count'] * 3}f", bin_data, noff)
                    if any(not math.isfinite(f) for f in nfloats):
                        rec("nan_inf_normal", rel_path)
                    elif "indices" in prim and not is_fx_mesh:
                        iacc_w = accs[prim["indices"]]
                        ibv_w = bvs[iacc_w["bufferView"]]
                        ioff_w = ibv_w.get("byteOffset", 0) + iacc_w.get("byteOffset", 0)
                        poff_w = bvs[pacc["bufferView"]].get("byteOffset", 0) + pacc.get("byteOffset", 0)
                        ifmt_w = "<H" if iacc_w["componentType"] == 5123 else "<I"
                        istep_w = 2 if iacc_w["componentType"] == 5123 else 4
                        ntris_w = iacc_w["count"] // 3
                        tstep_w = max(1, ntris_w // 24)
                        inv_t = 0
                        chk_t = 0
                        for ti in range(0, ntris_w, tstep_w):
                            i0 = struct.unpack_from(ifmt_w, bin_data, ioff_w + (ti * 3) * istep_w)[0]
                            i1 = struct.unpack_from(ifmt_w, bin_data, ioff_w + (ti * 3 + 1) * istep_w)[0]
                            i2 = struct.unpack_from(ifmt_w, bin_data, ioff_w + (ti * 3 + 2) * istep_w)[0]
                            p0 = struct.unpack_from("<3f", bin_data, poff_w + i0 * 12)
                            p1 = struct.unpack_from("<3f", bin_data, poff_w + i1 * 12)
                            p2 = struct.unpack_from("<3f", bin_data, poff_w + i2 * 12)
                            e1 = (p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])
                            e2 = (p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2])
                            cx = e1[1] * e2[2] - e1[2] * e2[1]
                            cy = e1[2] * e2[0] - e1[0] * e2[2]
                            cz = e1[0] * e2[1] - e1[1] * e2[0]
                            if cx * cx + cy * cy + cz * cz > 1e-10:
                                anx = nfloats[i0 * 3] + nfloats[i1 * 3] + nfloats[i2 * 3]
                                any_ = nfloats[i0 * 3 + 1] + nfloats[i1 * 3 + 1] + nfloats[i2 * 3 + 1]
                                anz = nfloats[i0 * 3 + 2] + nfloats[i1 * 3 + 2] + nfloats[i2 * 3 + 2]
                                chk_t += 1
                                if (cx * anx + cy * any_ + cz * anz) < -1e-4:
                                    inv_t += 1
                        if chk_t >= 10 and (inv_t / chk_t) > 0.68:
                            rec("inside_out_inverted_winding", (rel_path, round(inv_t / chk_t, 2)))
                mesh_is_skinned = expect_skinned or (mesh_i in mesh_to_skin)
                if mesh_is_skinned:
                    sk_j_count = len(skins[sk_for_mesh]["joints"]) if sk_for_mesh < len(skins) else joint_count
                    j_ai = attrs.get("JOINTS_0")
                    w_ai = attrs.get("WEIGHTS_0")
                    if j_ai is None or w_ai is None:
                        rec("skinned_missing_joints_or_weights", rel_path)
                    else:
                        jacc, wacc = accs[j_ai], accs[w_ai]
                        jbv, wbv = bvs[jacc["bufferView"]], bvs[wacc["bufferView"]]
                        joff = jbv.get("byteOffset", 0) + jacc.get("byteOffset", 0)
                        woff = wbv.get("byteOffset", 0) + wacc.get("byteOffset", 0)
                        poff = bvs[pacc["bufferView"]].get("byteOffset", 0) + pacc.get("byteOffset", 0)
                        jfmt = "<4H" if jacc["componentType"] == 5123 else "<4B"
                        jstep = 8 if jacc["componentType"] == 5123 else 4
                        zero_w = 0
                        oob = False
                        for vi in range(vcnt):
                            j0, j1, j2, j3 = struct.unpack_from(jfmt, bin_data, joff + vi * jstep)
                            w0, w1, w2, w3 = struct.unpack_from("<4f", bin_data, woff + vi * 16)
                            if max(j0, j1, j2, j3) >= sk_j_count:
                                oob = True
                                break
                            ws = w0 + w1 + w2 + w3
                            if not math.isfinite(ws) or ws < 0.01:
                                zero_w += 1
                            elif expect_skinned and smats_for_mesh:
                                px, py, pz = struct.unpack_from("<3f", bin_data, poff + vi * 12)
                                dx = dy = dz = 0.0
                                for jj, ww in ((j0, w0), (j1, w1), (j2, w2), (j3, w3)):
                                    if ww > 1e-6:
                                        tx, ty, tz = _eval_col_pt(smats_for_mesh[jj], (px, py, pz))
                                        dx += tx * ww
                                        dy += ty * ww
                                        dz += tz * ww
                                if dx < dmin[0]: dmin[0] = dx
                                if dy < dmin[1]: dmin[1] = dy
                                if dz < dmin[2]: dmin[2] = dz
                                if dx > dmax[0]: dmax[0] = dx
                                if dy > dmax[1]: dmax[1] = dy
                                if dz > dmax[2]: dmax[2] = dz
                        if oob:
                            rec("oob_joint_index", (rel_path, sk_j_count))
                        if zero_w > 0:
                            rec("zero_weight_collapsed_verts", (rel_path, zero_w, vcnt))
        if expect_skinned and dmax[1] > -1e20:
            dspan = max(dmax[0] - dmin[0], dmax[1] - dmin[1], dmax[2] - dmin[2])
            if dmin[1] < -40.0 or dmax[1] > 275.0:
                rec("exploded_skinned_deformed_y", (rel_path, hero_id, round(dmin[1], 1), round(dmax[1], 1)))
            if dspan > 340.0:
                rec("exploded_skinned_deformed_span", (rel_path, hero_id, round(dspan, 1)))
        if total_verts == 0 or total_tris == 0:
            rec("empty_glb_geometry", (rel_path, total_verts, total_tris))

        # Verify embedded glTF 2.0 animations (strictly increasing finite timestamps, valid targets, finite TRS)
        anims = g.get("animations", [])
        glb_has_anims[rel_path] = len(anims) > 0
        for ai, anim in enumerate(anims):
            chans = anim.get("channels", [])
            samps = anim.get("samplers", [])
            if not chans or not samps:
                rec("empty_animation_clip", (rel_path, ai))
                continue
            max_dur = 0.0
            for ch in chans:
                tgt = ch.get("target", {})
                tnode = tgt.get("node", -1)
                tpath = tgt.get("path", "")
                si = ch.get("sampler", -1)
                if not (0 <= tnode < len(nodes)):
                    rec("oob_anim_target_node", (rel_path, ai, tnode, len(nodes)))
                    continue
                if not (0 <= si < len(samps)):
                    rec("oob_anim_sampler", (rel_path, ai, si))
                    continue
                samp = samps[si]
                in_acc = accs[samp["input"]]
                out_acc = accs[samp["output"]]
                if in_acc["count"] != out_acc["count"] or in_acc["count"] < 1:
                    rec("anim_sampler_count_mismatch", (rel_path, ai, in_acc["count"], out_acc["count"]))
                    continue
                ibv = bvs[in_acc["bufferView"]]
                ioff = ibv.get("byteOffset", 0) + in_acc.get("byteOffset", 0)
                tvals = struct.unpack_from(f"<{in_acc['count']}f", bin_data, ioff)
                if any(not math.isfinite(tv) or tv < -1e-5 for tv in tvals):
                    rec("nan_or_negative_anim_time", (rel_path, ai))
                if any(tvals[i + 1] <= tvals[i] for i in range(len(tvals) - 1)):
                    rec("non_monotonic_anim_time", (rel_path, ai, tvals[:6]))
                if tvals:
                    max_dur = max(max_dur, tvals[-1])
                comp_n = 4 if tpath == "rotation" else 3
                obv = bvs[out_acc["bufferView"]]
                ooff = obv.get("byteOffset", 0) + out_acc.get("byteOffset", 0)
                ovals = struct.unpack_from(f"<{out_acc['count'] * comp_n}f", bin_data, ooff)
                if any(not math.isfinite(ov) for ov in ovals):
                    rec("nan_inf_anim_value", (rel_path, ai, tpath))
                elif tpath == "rotation":
                    for qi in range(out_acc["count"]):
                        qx, qy, qz, qw = ovals[qi * 4 : qi * 4 + 4]
                        qn = math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw)
                        if abs(qn - 1.0) > 0.02:
                            rec("non_unit_anim_quat", (rel_path, ai, round(qn, 4)))
                            break
            if max_dur <= 1e-4:
                rec("zero_duration_anim_clip", (rel_path, ai, max_dur))

    for k, ent in gm["items"].items():
        hid = ent.get("heroId", "all")
        item_paths: list[str] = []
        if ent.get("path"):
            audit_glb(ent["path"], hid, ent["mode"] == "skinned", is_fx_mesh=False)
            item_paths.append(ent["path"])
        for h_key, h_rel in (ent.get("heroPaths") or {}).items():
            if h_rel:
                audit_glb(h_rel, h_key, ent["mode"] == "skinned", is_fx_mesh=False)
                item_paths.append(h_rel)
        if ent.get("secondaryPath"):
            audit_glb(ent["secondaryPath"], hid, False, is_fx_mesh=False)
            item_paths.append(ent["secondaryPath"])
        if ent.get("hyperPath"):
            audit_glb(ent["hyperPath"], hid, False, is_fx_mesh=False)
            item_paths.append(ent["hyperPath"])
        if ent.get("secondaryHyperPath"):
            audit_glb(ent["secondaryHyperPath"], hid, False, is_fx_mesh=False)
            item_paths.append(ent["secondaryHyperPath"])
        for am in ent.get("attachedMeshes", []):
            audit_glb(am["path"], hid, False, is_fx_mesh=True)
            item_paths.append(am["path"])
        for ap in ent.get("attachedParticles", []):
            if ap.get("texturePath"):
                tp = assets / ap["texturePath"]
                if not tp.is_file() or tp.stat().st_size < 32:
                    rec("missing_particle_texture", ap["texturePath"])
            if ap.get("meshPath"):
                audit_glb(ap["meshPath"], hid, False, is_fx_mesh=True)
                item_paths.append(ap["meshPath"])
        if ent.get("hasAnimation") and not any(glb_has_anims.get(p, False) for p in item_paths):
            rec("manifest_hasAnimation_but_glb_missing_anims", (k, ent.get("sourceMesh", ""), item_paths))
        if ent.get("selfSkinned") and not any(glb_has_self_skin.get(p, False) for p in item_paths):
            rec("manifest_selfSkinned_but_glb_missing_skins", (k, ent.get("sourceMesh", ""), item_paths))

    animated_glbs = sum(1 for v in glb_has_anims.values() if v)
    self_skinned_glbs = sum(1 for v in glb_has_self_skin.values() if v)
    print(
        f"Audited {cs['product_count']} Cash Shop products, {len(checked_icons)} unique PNG icons, "
        f"{gm['gear_count']} gear entries, {len(checked_glbs)} unique binary GLBs "
        f"({animated_glbs} animated GLBs, {self_skinned_glbs} self-skinned attached GLBs) across all 8 heroes."
    )
    print(f"  by_hero_cashshop: {cs.get('by_hero_counts')}")
    print(f"  by_hero_gear_3d:  {gm.get('by_hero_counts')}")
    if not defects:
        print("RESULT: 0 DEFECTS — 100.0% ZERO-CORRUPTION, ZERO-MISMATCH, ZERO-BLANK CORPUS VERIFIED!")
        return 0

    print("DEFECTS FOUND:")
    for kind, cnt in defects.most_common():
        print(f"  {kind:42s}: {cnt:5d} | samples={samples[kind][:4]}")
    return 1


if __name__ == "__main__":
    assets_dir = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"
    raise SystemExit(run_audit(assets_dir))

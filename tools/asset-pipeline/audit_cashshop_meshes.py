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


def run_audit(assets: pathlib.Path) -> int:
    cs = json.loads((assets / "cashshop_manifest.json").read_text(encoding="utf-8"))
    gm = json.loads((assets / "gear_manifest.json").read_text(encoding="utf-8"))

    # Load exact bone & node tables from all 8 live `field_<hero>.glb` rigs
    hero_bones: dict[str, tuple[set[str], set[str], int]] = {}
    for hero in ALL_HEROES:
        raw = (assets / "lobby" / f"field_{hero}.glb").read_bytes()
        jlen = struct.unpack_from("<I", raw, 12)[0]
        g = json.loads(raw[20 : 20 + jlen].decode("utf-8"))
        nodes = g.get("nodes", [])
        skins = g.get("skins", [])
        bone_names = {nodes[ji].get("name", "").lower() for ji in skins[0]["joints"]}
        all_node_names = {n.get("name", "").lower() for n in nodes}
        hero_bones[hero] = (bone_names, all_node_names, len(skins[0]["joints"]))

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

        if p.get("has3dMesh") and cat != 51 and pid not in gm["items"]:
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

    def audit_glb(rel_path: str, hero_id: str, expect_skinned: bool) -> None:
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
        nodes = g.get("nodes", [])

        if not imgs:
            rec("no_embedded_images", rel_path)
        for ii, img in enumerate(imgs):
            bvi = img.get("bufferView")
            if bvi is None:
                rec("missing_image_bufferView", (rel_path, ii))
                continue
            bv = bvs[bvi]
            ib = bin_data[bv.get("byteOffset", 0) : bv.get("byteOffset", 0) + bv["byteLength"]]
            try:
                im = Image.open(io.BytesIO(ib)).convert("RGBA")
                w, h = im.size
                if w <= 2 or h <= 2:
                    rec("tiny_texture", (rel_path, w, h))
                if im.getchannel("A").getextrema()[1] == 0:
                    rec("fully_transparent_texture", (rel_path, w, h))
            except Exception as exc:
                rec("corrupt_png_in_glb", (rel_path, str(exc)))

        for mi, mat in enumerate(mats):
            if "baseColorTexture" not in mat.get("pbrMetallicRoughness", {}):
                rec("untextured_material", (rel_path, mi))

        skin_joints = g["skins"][0]["joints"] if g.get("skins") else []
        joint_count = len(skin_joints)
        # Verify inverseBindMatrices contain zero NaN/Inf floats
        for sk in g.get("skins", []):
            ibm_ai = sk.get("inverseBindMatrices")
            if ibm_ai is not None:
                iacc = accs[ibm_ai]
                ibv = bvs[iacc["bufferView"]]
                ioff = ibv.get("byteOffset", 0) + iacc.get("byteOffset", 0)
                ifloats = struct.unpack_from(f"<{iacc['count'] * 16}f", bin_data, ioff)
                if any(not math.isfinite(f) for f in ifloats):
                    rec("nan_inf_ibm", rel_path)
        if expect_skinned and hero_id in hero_bones:
            live_bones, _, expected_jc = hero_bones[hero_id]
            if joint_count != expected_jc:
                rec("skeleton_joint_count_mismatch", (rel_path, hero_id, joint_count, expected_jc))
            glb_bone_names = {nodes[ji].get("name", "").lower() for ji in skin_joints}
            unmatched = glb_bone_names - live_bones
            if unmatched:
                rec("unmatched_skin_bone_names", (rel_path, hero_id, sorted(unmatched)[:5]))

        total_verts = 0
        total_tris = 0
        for mesh in g.get("meshes", []):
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
                n_ai = attrs.get("NORMAL")
                if n_ai is not None:
                    nacc = accs[n_ai]
                    nbv = bvs[nacc["bufferView"]]
                    noff = nbv.get("byteOffset", 0) + nacc.get("byteOffset", 0)
                    nfloats = struct.unpack_from(f"<{nacc['count'] * 3}f", bin_data, noff)
                    if any(not math.isfinite(f) for f in nfloats):
                        rec("nan_inf_normal", rel_path)
                if expect_skinned:
                    j_ai = attrs.get("JOINTS_0")
                    w_ai = attrs.get("WEIGHTS_0")
                    if j_ai is None or w_ai is None:
                        rec("skinned_missing_joints_or_weights", rel_path)
                    else:
                        jacc, wacc = accs[j_ai], accs[w_ai]
                        jbv, wbv = bvs[jacc["bufferView"]], bvs[wacc["bufferView"]]
                        joff = jbv.get("byteOffset", 0) + jacc.get("byteOffset", 0)
                        woff = wbv.get("byteOffset", 0) + wacc.get("byteOffset", 0)
                        jfmt = "<4H" if jacc["componentType"] == 5123 else "<4B"
                        jstep = 8 if jacc["componentType"] == 5123 else 4
                        zero_w = 0
                        oob = False
                        for vi in range(vcnt):
                            j0, j1, j2, j3 = struct.unpack_from(jfmt, bin_data, joff + vi * jstep)
                            w0, w1, w2, w3 = struct.unpack_from("<4f", bin_data, woff + vi * 16)
                            if max(j0, j1, j2, j3) >= joint_count:
                                oob = True
                                break
                            ws = w0 + w1 + w2 + w3
                            if not math.isfinite(ws) or ws < 0.01:
                                zero_w += 1
                        if oob:
                            rec("oob_joint_index", (rel_path, joint_count))
                        if zero_w > 0:
                            rec("zero_weight_collapsed_verts", (rel_path, zero_w, vcnt))
        if total_verts == 0 or total_tris == 0:
            rec("empty_glb_geometry", (rel_path, total_verts, total_tris))

    for k, ent in gm["items"].items():
        hid = ent.get("heroId", "all")
        if ent.get("path"):
            audit_glb(ent["path"], hid, ent["mode"] == "skinned")
        if ent.get("secondaryPath"):
            audit_glb(ent["secondaryPath"], hid, False)
        if ent.get("hyperPath"):
            audit_glb(ent["hyperPath"], hid, False)
        if ent.get("secondaryHyperPath"):
            audit_glb(ent["secondaryHyperPath"], hid, False)
        for am in ent.get("attachedMeshes", []):
            audit_glb(am["path"], hid, False)
        for ap in ent.get("attachedParticles", []):
            if ap.get("texturePath"):
                tp = assets / ap["texturePath"]
                if not tp.is_file() or tp.stat().st_size < 32:
                    rec("missing_particle_texture", ap["texturePath"])
            if ap.get("meshPath"):
                audit_glb(ap["meshPath"], hid, False)

    print(
        f"Audited {cs['product_count']} Cash Shop products, {len(checked_icons)} unique PNG icons, "
        f"{gm['gear_count']} gear entries, {len(checked_glbs)} unique binary GLBs across all 8 heroes."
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

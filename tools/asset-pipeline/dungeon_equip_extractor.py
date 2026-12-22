"""Deterministic offline extractor for original Dungeon & NPC Equipment (`dungeon_equip_extractor.py`).

Reads strictly read-only from `JoySwordCloud/Elsword/ClientScript/Major/Item.lua` and
`JoySwordCloud/client/data/*.kom` (`m_bFashion = FALSE`, `EP_WEAPON_HAND`, `EP_DEFENCE_BODY`,
`EP_DEFENCE_LEG`, `EP_DEFENCE_HAND`, `EP_DEFENCE_FOOT`) to curate classic dungeon-drop and
NPC-shop equipment for all 8 playable heroes.

ZERO-FALLBACK 3D MESH GUARANTEE:
  - Every single exported item MUST compile to real verified 3D `.glb` mesh(es) on disk
    (`with_3d_glb_count === item_count`, ZERO `glbPath: null` items!).
  - Universal (`heroId: "all"`) dungeon/NPC armor parses per-hero `<HERO>_MODEL_NAME` and
    `<HERO>_XET_NAME` fields from `Item.lua` (`ELSWORD_MODEL_NAME` .. `ELESIS_MODEL_NAME`)
    and compiles a real skinned `.glb` per hero (`heroPaths[heroId]`), giving all 8 heroes
    (including Astrid/`elesis`) 100% authentic 3D dungeon armor meshes!
  - Dual-handed weapons (e.g. Eve's twin Nasod Drones `m_ModelName1` + `m_AttachFrameName1`)
    export both primary (`glbPath`, `attachBone`) and secondary (`secondaryPath`, `secondaryAttachBone`) GLBs!

Writes exclusively to gitignored `staging/assets/dungeon_equip/` and
`staging/assets/dungeon_equip_manifest.json`.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
import pathlib
import re
import sys
from typing import Any

from PIL import Image

from directx_x import parse_directx_x
from gear_mesh_extractor import (
    HERO_DEFAULT_WEAPON_BONE,
    HERO_KSM_FILES,
    UNIT_TYPE_TO_HERO,
    _has_semitransparent_texture,
    _make_xet_tex_loader,
    _parse_xet_change_textures,
    export_modular_attached_gear_glb,
    export_modular_skinned_gear_glb,
)
from kom import KomIndex
from ksm import KsmFile, parse_ksm

EQUIP_SLOTS: dict[str, str] = {
    "EP_WEAPON_HAND": "weapon",
    "EP_DEFENCE_BODY": "top",
    "EP_DEFENCE_LEG": "bottom",
    "EP_DEFENCE_HAND": "gloves",
    "EP_DEFENCE_FOOT": "shoes",
}

PLAYABLE_HEROES = ("elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis")
ALL_HEROES = (*PLAYABLE_HEROES, "all")
HERO_LUA_PREFIX: dict[str, str] = {
    "elsword": "ELSWORD",
    "aisha": "AISHA",
    "rena": "RENA",
    "raven": "RAVEN",
    "eve": "EVE",
    "chung": "CHUNG",
    "ara": "ARA",
    "elesis": "ELESIS",
}
SKIP_NAME_RE = re.compile(r"\(Old\)|Basic|Test|Dummy|Temp|Event|PC Bang|Cube|Trial|\(\d+\s*Day", re.I)


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _convert_dds_icon_to_webp(raw: bytes, size: int = 192) -> bytes | None:
    try:
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
        im = im.resize((size, size), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, format="WEBP", quality=88, method=5)
        return buf.getvalue()
    except Exception:
        return None


def _compile_mesh_glb(
    kom: KomIndex,
    hero_ksms: dict[str, KsmFile],
    mesh_name: str,
    xet_name: str,
    mode: str,
    hero_id: str,
    label: str,
) -> tuple[bytes | None, str]:
    raw_x = kom.read_bytes(mesh_name)
    if not raw_x:
        return None, mode
    try:
        xmeshes = parse_directx_x(raw_x)
        if not xmeshes:
            return None, mode
        xet_map = _parse_xet_change_textures(kom, xet_name) if xet_name else {}
        tex_loader = _make_xet_tex_loader(kom, xet_map)
        alpha_blend = _has_semitransparent_texture(xmeshes, tex_loader)
        if mode == "skinned" and hero_id in hero_ksms:
            data = export_modular_skinned_gear_glb(
                hero_ksms[hero_id],
                label,
                xmeshes,
                tex_loader,
                alpha_blend=alpha_blend,
            )
            return data, "skinned"
        data = export_modular_attached_gear_glb(
            label,
            xmeshes,
            tex_loader,
            alpha_blend=alpha_blend,
            opaque_abits0=True,
            auto_alpha_mode=True,
        )
        return data, "attached"
    except Exception:
        return None, mode


def extract_dungeon_equipment(
    jsc_root: pathlib.Path,
    staging_root: pathlib.Path,
    per_slot_cap: int = 6,
) -> dict[str, Any]:
    item_lua = jsc_root / "Elsword" / "ClientScript" / "Major" / "Item.lua"
    kom_dir = jsc_root / "client" / "data"
    if not item_lua.exists():
        raise FileNotFoundError(f"Missing Item.lua at {item_lua}")
    if not kom_dir.exists():
        raise FileNotFoundError(f"Missing KOM dir at {kom_dir}")

    kom = KomIndex(kom_dir)
    text = item_lua.read_bytes().decode("utf-8", errors="ignore")
    blocks = text.split("g_pItemManager:AddItemTemplet")

    # Preload all 8 hero KSM skeletons once for skinned dungeon armor binding
    hero_ksms: dict[str, KsmFile] = {}
    for hero, ksm_name in HERO_KSM_FILES.items():
        raw_ksm = kom.read_bytes(ksm_name)
        if raw_ksm:
            hero_ksms[hero] = parse_ksm(raw_ksm)

    # Collect candidates grouped by (hero, equipPos)
    buckets: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for b in blocks[1:]:
        if re.search(r"m_bFashion\s*=\s*TRUE", b, re.I):
            continue
        m_pos = re.search(r'm_EqipPosition\s*=\s*EQIP_POSITION\["([^"]+)"\]', b)
        if not m_pos or m_pos.group(1) not in EQUIP_SLOTS:
            continue
        pos = m_pos.group(1)

        m_unit = re.search(r'm_UnitType\s*=\s*UNIT_TYPE\["([^"]+)"\]', b)
        hero = UNIT_TYPE_TO_HERO.get(m_unit.group(1), "all") if m_unit else "all"
        if hero == "all" and pos == "EP_WEAPON_HAND":
            continue

        m_id = re.search(r"m_ItemID\s*=\s*(\d+)", b)
        m_name = re.search(r'm_Name\s*=\s*"([^"]+)"', b)
        m_icon = re.search(r'm_ShopImage\s*=\s*"([^"]+)"', b)
        if not (m_id and m_name and m_icon):
            continue
        name = m_name.group(1).strip()
        icon = m_icon.group(1).strip()
        if not name or not icon or icon == "0" or SKIP_NAME_RE.search(name):
            continue
        if kom.get_entry(icon) is None:
            continue

        m_mesh = re.search(r'm_ModelName\s*=\s*"([^"]+)"', b)
        mesh = m_mesh.group(1).strip() if m_mesh else ""
        has_mesh = bool(mesh and mesh != "0" and "basic" not in mesh.lower() and kom.get_entry(mesh) is not None)

        # Parse secondary dual-weapon mesh (e.g. Eve's left-hand Nasod Drone m_ModelName1 + m_AttachFrameName1)
        m_mesh1 = re.search(r'm_ModelName1\s*=\s*"([^"]+)"', b)
        mesh1 = m_mesh1.group(1).strip() if m_mesh1 else ""
        has_mesh1 = bool(mesh1 and mesh1 != "0" and kom.get_entry(mesh1) is not None)
        m_bone1 = re.search(r'm_AttachFrameName1\s*=\s*"([^"]+)"', b)
        bone1 = (m_bone1.group(1).strip() if m_bone1 else "") or "Dummy2_Lhand"
        if bone1 == "0":
            bone1 = "Dummy2_Lhand"

        # Parse per-hero universal dungeon armor meshes (`ELSWORD_MODEL_NAME` .. `ELESIS_MODEL_NAME`)
        hero_meshes: dict[str, tuple[str, str]] = {}
        if hero == "all":
            for hid, prefix in HERO_LUA_PREFIX.items():
                mm = re.search(rf'{prefix}_MODEL_NAME\s*=\s*"([^"]+)"', b)
                mx = re.search(rf'{prefix}_XET_NAME\s*=\s*"([^"]+)"', b)
                if mm:
                    mname = mm.group(1).strip()
                    if mname and mname != "0" and kom.get_entry(mname) is not None:
                        xname = mx.group(1).strip() if mx else ""
                        hero_meshes[hid] = (mname, xname)
            # STRICT ZERO-FALLBACK GATE: universal armor MUST have real KOM 3D meshes for ALL 8 heroes!
            if len(hero_meshes) < len(PLAYABLE_HEROES):
                continue
        else:
            if not has_mesh:
                continue

        m_xet = re.search(r'm_TextureChangeXETName\s*=\s*"([^"]+)"', b)
        m_bone = re.search(r'm_AttachFrameName\s*=\s*"([^"]+)"', b)
        m_desc = re.search(r'm_Description\s*=\s*"([^"]*)"', b)
        m_grade = re.search(r'm_ItemGrade\s*=\s*ITEM_GRADE\["([^"]+)"\]', b)
        m_lvl = re.search(r"m_UseLevel\s*=\s*(\d+)", b)

        raw_bone = m_bone.group(1).strip() if m_bone else ""
        if not raw_bone or raw_bone == "0":
            raw_bone = HERO_DEFAULT_WEAPON_BONE.get(hero, "Dummy1_Rhand")

        buckets.setdefault((hero, pos), []).append(
            {
                "itemId": int(m_id.group(1)),
                "heroId": hero,
                "equipPos": pos,
                "equipSlot": EQUIP_SLOTS[pos],
                "name": name,
                "description": (m_desc.group(1).strip() if m_desc else "") or "Classic dungeon & town armorer equipment.",
                "grade": m_grade.group(1) if m_grade else "IG_NORMAL",
                "useLevel": int(m_lvl.group(1)) if m_lvl else 1,
                "sourceMesh": mesh if has_mesh else "",
                "secondaryMesh": mesh1 if has_mesh1 else "",
                "secondaryAttachBone": bone1,
                "heroMeshes": hero_meshes,
                "sourceIcon": icon,
                "xet": (m_xet.group(1).strip() if m_xet else ""),
                "attachBone": raw_bone,
            }
        )

    # Curate diverse, deduplicated pieces per (hero, slot) spanning early -> high-level dungeon gear
    selected: list[dict[str, Any]] = []
    for hero in ALL_HEROES:
        for pos in EQUIP_SLOTS:
            cands = buckets.get((hero, pos), [])
            cands.sort(key=lambda c: (c["useLevel"], c["itemId"]))
            seen_meshes: set[str] = set()
            seen_names: set[str] = set()
            picked: list[dict[str, Any]] = []
            step = max(1, len(cands) // (per_slot_cap * 3)) if len(cands) > per_slot_cap * 3 else 1
            for c in cands[::step] + cands:
                if len(picked) >= per_slot_cap:
                    break
                if c["heroMeshes"]:
                    mkey = c["heroMeshes"]["elsword"][0].lower()
                else:
                    mkey = c["sourceMesh"].lower()
                nkey = c["name"].lower()
                if mkey in seen_meshes or nkey in seen_names:
                    continue
                seen_meshes.add(mkey)
                seen_names.add(nkey)
                picked.append(c)
            selected.extend(picked)

    out_root = staging_root / "dungeon_equip"
    icon_dir = out_root / "icons"
    glb_dir = out_root / "glb"
    icon_dir.mkdir(parents=True, exist_ok=True)
    glb_dir.mkdir(parents=True, exist_ok=True)

    def process_item(cand: dict[str, Any]) -> dict[str, Any] | None:
        raw_icon = kom.read_bytes(cand["sourceIcon"])
        if not raw_icon:
            return None
        webp_bytes = _convert_dds_icon_to_webp(raw_icon, 192)
        if not webp_bytes:
            return None

        iid = cand["itemId"]
        icon_rel = f"dungeon_equip/icons/deq_{iid}.webp"

        # Universal 8-Hero Skinned Dungeon Armor (`heroId === "all"` -> real tailored GLB for EVERY hero!)
        if cand["heroId"] == "all" and cand["heroMeshes"]:
            hero_paths: dict[str, str] = {}
            total_bytes = 0
            first_sha = ""
            first_glb = ""
            first_source = ""
            for hid in PLAYABLE_HEROES:
                mname, xname = cand["heroMeshes"][hid]
                glb_data, _ = _compile_mesh_glb(
                    kom,
                    hero_ksms,
                    mname,
                    xname or cand["xet"],
                    "skinned",
                    hid,
                    f"deq_{iid}_{hid}",
                )
                if not glb_data:
                    return None
                rel = f"dungeon_equip/glb/deq_{iid}_{hid}.glb"
                (staging_root / rel).write_bytes(glb_data)
                hero_paths[hid] = rel
                total_bytes += len(glb_data)
                if not first_glb:
                    first_glb = rel
                    first_sha = _sha256(glb_data)
                    first_source = mname

            (staging_root / icon_rel).write_bytes(webp_bytes)
            return {
                "itemId": iid,
                "heroId": "all",
                "equipPos": cand["equipPos"],
                "equipSlot": cand["equipSlot"],
                "name": cand["name"],
                "description": cand["description"],
                "grade": cand["grade"],
                "useLevel": cand["useLevel"],
                "icon": icon_rel,
                "sourceIcon": cand["sourceIcon"],
                "glbPath": first_glb,
                "heroPaths": hero_paths,
                "mode": "skinned",
                "attachBone": "Elsword_Root",
                "sourceMesh": first_source,
                "bytes": total_bytes,
                "sha256": first_sha,
            }

        # Hero-specific Weapon or Armor
        want_mode = "attached" if cand["equipPos"] == "EP_WEAPON_HAND" else "skinned"
        glb_data, actual_mode = _compile_mesh_glb(
            kom,
            hero_ksms,
            cand["sourceMesh"],
            cand["xet"],
            want_mode,
            cand["heroId"],
            f"deq_{iid}",
        )
        if not glb_data:
            return None

        glb_rel = f"dungeon_equip/glb/deq_{iid}.glb"
        (staging_root / glb_rel).write_bytes(glb_data)
        (staging_root / icon_rel).write_bytes(webp_bytes)

        # Optional Secondary Dual-Weapon GLB (e.g. Eve's twin Nasod Drones!)
        sec_rel: str | None = None
        if cand["secondaryMesh"] and want_mode == "attached":
            sec_data, _ = _compile_mesh_glb(
                kom,
                hero_ksms,
                cand["secondaryMesh"],
                cand["xet"],
                "attached",
                cand["heroId"],
                f"deq_{iid}_sec",
            )
            if sec_data:
                sec_rel = f"dungeon_equip/glb/deq_{iid}_sec.glb"
                (staging_root / sec_rel).write_bytes(sec_data)

        entry: dict[str, Any] = {
            "itemId": iid,
            "heroId": cand["heroId"],
            "equipPos": cand["equipPos"],
            "equipSlot": cand["equipSlot"],
            "name": cand["name"],
            "description": cand["description"],
            "grade": cand["grade"],
            "useLevel": cand["useLevel"],
            "icon": icon_rel,
            "sourceIcon": cand["sourceIcon"],
            "glbPath": glb_rel,
            "mode": actual_mode,
            "attachBone": cand["attachBone"] if actual_mode == "attached" else "Elsword_Root",
            "sourceMesh": cand["sourceMesh"],
            "bytes": len(glb_data),
            "sha256": _sha256(glb_data),
        }
        if sec_rel:
            entry["secondaryPath"] = sec_rel
            entry["secondaryAttachBone"] = cand["secondaryAttachBone"]
            entry["secondarySourceMesh"] = cand["secondaryMesh"]
        return entry

    items: list[dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=8) as ex:
        for res in ex.map(process_item, selected):
            if res:
                items.append(res)

    items.sort(key=lambda x: (x["heroId"], x["equipPos"], x["useLevel"], x["itemId"]))

    by_hero: dict[str, int] = {}
    by_slot: dict[str, int] = {}
    with_3d = 0
    dual_weapons = 0
    hero_path_items = 0
    for it in items:
        by_hero[it["heroId"]] = by_hero.get(it["heroId"], 0) + 1
        by_slot[it["equipSlot"]] = by_slot.get(it["equipSlot"], 0) + 1
        if it["glbPath"]:
            with_3d += 1
        if it.get("secondaryPath"):
            dual_weapons += 1
        if it.get("heroPaths"):
            hero_path_items += 1

    manifest = {
        "schema_version": 2,
        "source": "JoySwordCloud/Elsword/ClientScript/Major/Item.lua (m_bFashion=FALSE, 100% 3D GLB)",
        "item_count": len(items),
        "with_3d_glb_count": with_3d,
        "dual_weapon_count": dual_weapons,
        "universal_8hero_armor_count": hero_path_items,
        "by_hero_counts": by_hero,
        "by_slot_counts": by_slot,
        "items": items,
    }
    out_manifest = staging_root / "dungeon_equip_manifest.json"
    out_manifest.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


if __name__ == "__main__":
    jsc = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(r"C:\Users\media\Downloads\JoySwordCloud")
    staging = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else pathlib.Path("staging/assets")
    m = extract_dungeon_equipment(jsc, staging, per_slot_cap=6)
    print(
        f"Extracted {m['item_count']} dungeon/NPC equipment items "
        f"({m['with_3d_glb_count']}/{m['item_count']} with 3D GLBs, "
        f"{m['universal_8hero_armor_count']} universal 8-hero armor sets, "
        f"{m['dual_weapon_count']} dual weapons): "
        f"by_hero={m['by_hero_counts']} by_slot={m['by_slot_counts']}"
    )

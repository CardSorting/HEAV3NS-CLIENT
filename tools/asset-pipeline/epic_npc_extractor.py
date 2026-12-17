"""Deterministic offline extractor for Elsword's Official Epic PvP Hero NPCs.

Reads strictly read-only from:
  - Elsword/ServerResource/PvpNpcData_EN.lua (official ratings, levels, ranks)
  - Elsword/ClientScript/Npc/PVP_HERO_*.lua (exact Motion KSM, WEAPON0, ATTACH_MESH*, physics)
  - Local KOM archives (Motion_PVP_HERO_*.x KSM embedded skinned meshes + 100+ KAC clips,
    weapon/accessory .X/.Y meshes, PVP_HERO_*.xet texture swaps, and official portraits)

Exports web-ready GLBs and SHA-256 `pvp_epic_npcs_manifest.json` into gitignored
`staging/assets/pvp/epic_npcs/` (Decision 04).
"""
from __future__ import annotations

import argparse
import dataclasses
import hashlib
import io
import json
import pathlib
import re
from dataclasses import dataclass

from PIL import Image

from directx_x import XMesh, parse_directx_x
from glb_writer import export_skinned_character_glb
from kom import KomIndex
from ksm import extract_ksm_embedded_meshes, parse_ksm


@dataclass(frozen=True)
class EpicNpcSpec:
    id: str
    npc_enum: str
    name: str
    title: str
    class_title: str
    hero_archetype: str
    level: int
    rating: int
    rank_code: str
    motion_file: str
    lua_file: str
    xet_file: str | None
    portrait_kom: str | None
    unit_scale: float
    walk_speed: float
    run_speed: float
    jump_speed: float
    max_hp: int
    signature_skills: tuple[tuple[str, str, int, float, str], ...]
    # (clip_name, display_name, mp_cost, damage_mult, fx_action_key)


EPIC_NPC_SPECS: tuple[EpicNpcSpec, ...] = (
    EpicNpcSpec(
        id="low",
        npc_enum="NUI_PVP_HERO_LOW",
        name="Low",
        title="El Search Party Captain",
        class_title="Lord Knight",
        hero_archetype="elsword",
        level=70,
        rating=1400,
        rank_code="a",
        motion_file="Motion_PVP_HERO_LOW.x",
        lua_file="PVP_HERO_LOW.lua",
        xet_file=None,
        portrait_kom="HQ_UI_NPC_LOW_WAIT_01.TGA",
        unit_scale=1.08,
        walk_speed=550.0,
        run_speed=814.0,
        jump_speed=1650.0,
        max_hp=11500,
        signature_skills=(
            ("SP1a_MegaSlash", "Mega Slash", 100, 1.85, "SP1a_MegaSlash"),
            ("SP1a_AssaultSlash", "Assault Slash", 100, 1.75, "SP1a_AssaultSlash"),
            ("SP2a_FlameGeyser", "Flame Geyser", 180, 2.35, "SP2a_FlameGeyser"),
        ),
    ),
    EpicNpcSpec(
        id="edan",
        npc_enum="NUI_PVP_HERO_EDAN",
        name="Edan",
        title="Blood Colonel",
        class_title="Blade Master",
        hero_archetype="raven",
        level=80,
        rating=3000,
        rank_code="ss",
        motion_file="Motion_PVP_HERO_EDAN.x",
        lua_file="PVP_HERO_EDAN.lua",
        xet_file=None,
        portrait_kom=None,
        unit_scale=1.02,
        walk_speed=550.0,
        run_speed=797.5,
        jump_speed=1650.0,
        max_hp=12800,
        signature_skills=(
            ("SI_A_RBM_ONE_FLASH", "One Flash", 90, 1.70, "SP1a_AssaultSlash"),
            ("SI_SA_RST_SHOCKWAVE", "Shockwave - Cutter", 150, 2.15, "SP2a_RisingSlash"),
            ("RBM_GIGA_DRIVE", "Giga Drive", 220, 2.55, "SP2a_FlameGeyser"),
        ),
    ),
    EpicNpcSpec(
        id="lime",
        npc_enum="NUI_PVP_HERO_LIME",
        name="Lime",
        title="Elven Striker",
        class_title="Wind Sneaker",
        hero_archetype="rena",
        level=70,
        rating=1900,
        rank_code="s",
        motion_file="Motion_PVP_HERO_LIME.x",
        lua_file="PVP_HERO_LIME.lua",
        xet_file="PVP_HERO_LIME.xet",
        portrait_kom=None,
        unit_scale=1.0,
        walk_speed=550.0,
        run_speed=797.5,
        jump_speed=1650.0,
        max_hp=11200,
        signature_skills=(
            ("CR_SP1a_SpinningKick", "Spinning Kick", 100, 1.80, "SI_A_ES_KICK"),
            ("SP1a_AssaultKick", "Assault Kick", 100, 1.75, "SP1a_AssaultSlash"),
            ("SP2a_PerfectStorm", "Perfect Storm", 200, 2.30, "SP2a_RisingSlash"),
        ),
    ),
    EpicNpcSpec(
        id="penensio",
        npc_enum="NUI_PVP_HERO_PENENSIO",
        name="Penensio",
        title="Velder Red Knight",
        class_title="Rune Slayer",
        hero_archetype="elsword",
        level=80,
        rating=2200,
        rank_code="s",
        motion_file="Motion_PVP_HERO_PENENSIO.x",
        lua_file="PVP_HERO_PENENSIO.lua",
        xet_file="PVP_HERO_PENENSIO.xet",
        portrait_kom=None,
        unit_scale=1.05,
        walk_speed=550.0,
        run_speed=814.0,
        jump_speed=1650.0,
        max_hp=12200,
        signature_skills=(
            ("SP2a_RisingSlash", "Rising Slash", 160, 2.10, "SP2a_RisingSlash"),
            ("RS_LUNA_BLADE", "Luna Blade", 200, 2.35, "SP1a_MegaSlash"),
            ("SP3a_StormBlade", "Storm Blade", 240, 2.60, "SP2a_FlameGeyser"),
        ),
    ),
)

BASE_EPIC_CLIPS: tuple[str, ...] = (
    "Wait",
    "Walk",
    "Dash",
    "JumpUp",
    "JumpDown",
    "ComboZ1",
    "ComboZ2",
    "ComboZ3",
    "ComboZ4",
    "ComboZ3a2",
    "ComboX1",
    "ComboX2",
    "ComboX3a",
    "DashAttackX",
    "DashComboZ2",
    "ST_DashComboZ3",
    "LK_ComboX4",
    "LWS_ComboZ5Front",
    "JumpAttackZ",
    "JumpAttackX",
    "DamageSmallFront",
    "DamageBigFront",
    "DamageAirUp",
    "DamageAirSmall",
    "DamageAirFall",
    "DamageAirDown",
    "DamageAirDownLanding",
    "DamageDownFront",
    "DamageStandUpFront",
    "BoostPower",
    "Win",
    "Lose",
    "Start",
)


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _parse_xet_overrides(raw: bytes | None) -> dict[str, str]:
    if not raw:
        return {}
    txt = raw.decode("utf-8-sig", errors="replace")
    out: dict[str, str] = {}
    for m in re.finditer(r'AddChangeTexture\s*\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)', txt):
        out[m.group(1).lower()] = m.group(2)
    return out


def _apply_tex_overrides(meshes: list[XMesh], ov: dict[str, str]) -> list[XMesh]:
    if not ov:
        return meshes
    out: list[XMesh] = []
    for xm in meshes:
        new_mats = []
        for mat in xm.materials:
            if mat.texture and mat.texture.lower() in ov:
                new_mats.append(dataclasses.replace(mat, texture=ov[mat.texture.lower()]))
            else:
                new_mats.append(mat)
        out.append(dataclasses.replace(xm, materials=new_mats))
    return out


def _parse_lua_attachments(lua_path: pathlib.Path) -> list[tuple[str, str, str]]:
    """Extracts (label, bone_name, mesh_file) from WEAPON* and ATTACH_MESH* blocks."""
    txt = lua_path.read_text(encoding="utf-8-sig", errors="replace")
    # Limit to INIT_COMPONENT block
    comp_m = re.search(r"INIT_COMPONENT\s*=\s*\{(.*?)\n\}", txt, re.S)
    scope = comp_m.group(1) if comp_m else txt[:4500]
    out: list[tuple[str, str, str]] = []
    for idx_w, m in enumerate(
        re.finditer(
            r'WEAPON_FILE_NAME\s*=\s*"([^"]+)"[^}]*?WEAPON_BONE_NAME\s*=\s*"([^"]+)"',
            scope,
            re.S,
        )
    ):
        out.append((f"Weapon{idx_w}", m.group(2), m.group(1)))
    for idx_a, m in enumerate(
        re.finditer(
            r'ATTACH_MESH_NAME\s*=\s*"([^"]+)"[^}]*?ATTACH_BONE_NAME\s*=\s*"([^"]+)"',
            scope,
            re.S,
        )
    ):
        out.append((f"Attach{idx_a}", m.group(2), m.group(1)))
    return out


def _pick_epic_clips(ksm_clips, extra_names: list[str]) -> list:
    by_name = {c.name: c for c in ksm_clips}
    by_lower = {c.name.lower(): c for c in ksm_clips}
    wanted = list(BASE_EPIC_CLIPS) + list(extra_names)
    selected = []
    seen = set()
    for name in wanted:
        clip = by_name.get(name) or by_lower.get(name.lower())
        if clip is None:
            # Handle variant Win/Lose/Start clip names (e.g. RBM_Win, RS_Start)
            for c in ksm_clips:
                if c.name.lower().endswith(f"_{name.lower()}"):
                    clip = dataclasses.replace(c, name=name)
                    break
        if clip is not None and clip.name not in seen:
            seen.add(clip.name)
            selected.append(clip)
    return selected


def build_epic_npcs(kom_dir: pathlib.Path, script_dir: pathlib.Path, out_dir: pathlib.Path) -> dict:
    npc_out_dir = out_dir / "pvp" / "epic_npcs"
    npc_out_dir.mkdir(parents=True, exist_ok=True)
    idx = KomIndex(kom_dir)
    print(f"Indexed {idx.archive_count} KOM archives ({len(idx.entries):,} entries)")

    records: list[dict] = []
    total_bytes = 0

    for spec in EPIC_NPC_SPECS:
        raw_ksm = idx.read_bytes(spec.motion_file)
        if not raw_ksm:
            raise FileNotFoundError(f"Missing Epic NPC motion KSM in KOM: {spec.motion_file}")
        ksm = parse_ksm(raw_ksm)

        xet_raw = idx.read_bytes(spec.xet_file) if spec.xet_file else None
        tex_overrides = _parse_xet_overrides(xet_raw)

        # 1. Extract embedded skinned body parts directly from Motion_PVP_HERO_*.x
        skinned_parts, rigid_parts = extract_ksm_embedded_meshes(raw_ksm, ksm, tex_overrides=tex_overrides)
        if not skinned_parts:
            raise RuntimeError(f"No embedded skinned body meshes extracted from {spec.motion_file}")

        # 2. Extract weapon + accessory attachments from PVP_HERO_*.lua
        lua_path = script_dir / "Npc" / spec.lua_file
        bone_names = {b.name for b in ksm.bones}
        bone_names_lower = {b.name.lower() for b in ksm.bones}
        weapon_parts: list[tuple[str, str, list[XMesh]]] = []

        for label, bone_name, mesh_file in _parse_lua_attachments(lua_path):
            if bone_name not in bone_names:
                continue
            mraw = idx.read_bytes(mesh_file)
            if not mraw or not mraw.startswith(b"xof "):
                continue
            try:
                xms = _apply_tex_overrides(parse_directx_x(mraw), tex_overrides)
            except Exception:
                continue
            if not xms:
                continue
            # STRICT SKINNING GUARD:
            # Only treat an attachment as a SkinnedMesh if its SkinWeights actually target bones
            # that exist in this Epic NPC's KSM skeleton! Hyper capes (`Hyper_Mesh_*_AC_Upbody_*`)
            # carry internal cape bones (`Bone01..04`) NOT in the KSM skeleton — routing them to
            # `skinned_parts` would pin every vertex to joint 0 (the floor!). Instead, rigidly
            # attach them to their declared `WEAPON_BONE_NAME` (`Bip01_Spine`) with proper accessory label!
            matched_skin_bones = sum(
                1
                for xm in xms
                for sw in xm.skin_weights
                if sw.bone_name.lower() in bone_names_lower
            )
            clean_label = f"Accessory_{label}" if "_ac_" in mesh_file.lower() else label
            if matched_skin_bones > 0:
                skinned_parts.append((clean_label, xms))
            else:
                # Strip foreign skin weights & attach cleanly to the declared KSM bone socket
                rigid_xms = [dataclasses.replace(xm, skin_weights=[]) for xm in xms]
                weapon_parts.append((clean_label, bone_name, rigid_xms))

        # Also include any embedded rigid KSM parts if present
        for rlabel, rmeshes in rigid_parts:
            if rlabel in bone_names:
                weapon_parts.append((f"Rigid_{rlabel}", rlabel, rmeshes))

        # 3. Curate combat/movement/hitstun/skill KAC clips & build GLB
        skill_clips = [s[0] for s in spec.signature_skills]
        selected_clips = _pick_epic_clips(ksm.clips, skill_clips)
        trimmed_ksm = dataclasses.replace(ksm, clips=selected_clips)

        strip_set = {
            c.name
            for c in selected_clips
            if c.name not in ("Wait", "Walk", "Dash", "JumpUp", "JumpDown", "Win", "Lose", "Start")
        }

        glb_bytes = export_skinned_character_glb(
            ksm=trimmed_ksm,
            equipment_parts=skinned_parts,
            weapon_parts=weapon_parts,
            tex_loader=idx.read_bytes,
            scale_factor=0.01 * spec.unit_scale,
            strip_root_xz_clips=strip_set,
            loop_close_clips={"Wait"},
        )
        glb_rel = f"pvp/epic_npcs/epic_{spec.id}.glb"
        (out_dir / glb_rel).write_bytes(glb_bytes)
        total_bytes += len(glb_bytes)

        # Optional authentic portrait PNG (e.g. Low has HQ_UI_NPC_LOW_WAIT_01.TGA!)
        portrait_rel: str | None = None
        if spec.portrait_kom:
            praw = idx.read_bytes(spec.portrait_kom)
            if praw:
                img = Image.open(io.BytesIO(praw)).convert("RGBA")
                # Crop top-center portrait square if tall standing art
                if img.height > img.width * 1.2:
                    side = min(img.width, int(img.height * 0.55))
                    left = (img.width - side) // 2
                    img = img.crop((left, 0, left + side, side))
                img.thumbnail((160, 160), Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                img.save(buf, format="PNG", optimize=True)
                portrait_rel = f"pvp/epic_npcs/portrait_{spec.id}.png"
                (out_dir / portrait_rel).write_bytes(buf.getvalue())

        clip_durations = {c.name: round(c.duration_seconds, 4) for c in selected_clips}
        print(
            f"  [EPIC] {spec.name:9s} ({spec.class_title:12s}, Rank {spec.rank_code.upper():2s}) | "
            f"{len(ksm.bones):2d} bones, {len(skinned_parts)} skin + {len(weapon_parts)} attach | "
            f"{len(selected_clips):2d} clips | {len(glb_bytes)/1024/1024:.2f} MB"
        )

        records.append(
            {
                "id": spec.id,
                "npc_enum": spec.npc_enum,
                "name": spec.name,
                "title": spec.title,
                "class_title": spec.class_title,
                "hero_archetype": spec.hero_archetype,
                "level": spec.level,
                "rating": spec.rating,
                "rank_code": spec.rank_code,
                "glb_path": glb_rel,
                "glb_bytes": len(glb_bytes),
                "glb_sha256": _sha256(glb_bytes),
                "portrait_path": portrait_rel,
                "unit_scale": spec.unit_scale,
                "walk_speed": spec.walk_speed,
                "run_speed": spec.run_speed,
                "jump_speed": spec.jump_speed,
                "max_hp": spec.max_hp,
                "clips": clip_durations,
                "signature_skills": [
                    {
                        "clip": s[0],
                        "name": s[1],
                        "mp_cost": s[2],
                        "damage_mult": s[3],
                        "fx_action": s[4],
                    }
                    for s in spec.signature_skills
                ],
            }
        )

    manifest = {
        "schema_version": 1,
        "pipeline": "heav3ns-client/pvp-epic-npc-pipeline",
        "epic_npc_count": len(records),
        "total_glb_bytes": total_bytes,
        "epic_npcs": records,
    }
    mpath = out_dir / "pvp_epic_npcs_manifest.json"
    mpath.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"\nWrote {mpath} ({len(records)} Epic NPCs, {total_bytes/1024/1024:.2f} MB total)")
    return manifest


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--kom-dir", type=pathlib.Path, default=pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data"))
    ap.add_argument("--script-dir", type=pathlib.Path, default=pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\Elsword\ClientScript"))
    ap.add_argument("--out-dir", type=pathlib.Path, default=pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets")
    args = ap.parse_args()
    build_epic_npcs(args.kom_dir, args.script_dir, args.out_dir)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Automated unit tests for HEAV3NS-CLIENT offline KOM/KSM/KAC/DirectX/GLB pipeline."""
from __future__ import annotations

import json
import math
import pathlib
import struct
import unittest

from directx_x import parse_directx_x
from glb_writer import d3dx_quat_to_gltf
from kac import decode_kac, decode_kac_track
from kom import KomIndex
from ksm import parse_ksm

KOM_DIR = pathlib.Path(r"c:\Users\media\Downloads\JoySwordCloud\client\data")
STAGING_DIR = pathlib.Path(__file__).resolve().parents[2] / "staging" / "assets"


class TestKacAndPipeline(unittest.TestCase):
    def test_synthetic_kac_track_bitmask_decoding(self) -> None:
        # Synthetic track: bone=9, 2 keys:
        # key0: t=0.0, flags=0x78 (tx,ty,tz + quat)
        # key1: t=160.0, flags=0x10 (ty only, bit7=0 -> emits all 3 channels with updated ty)
        buf = bytearray()
        buf.extend(struct.pack("<II", 9, 2))
        buf.extend(struct.pack("<fB", 0.0, 0x78))
        buf.extend(struct.pack("<fB", 160.0, 0x10))
        # floats: tx=1, ty=2, tz=3, q=(0,0,0,1), then ty=5
        buf.extend(struct.pack("<8f", 1.0, 2.0, 3.0, 0.0, 0.0, 0.0, 1.0, 5.0))
        trk = decode_kac_track(bytes(buf))
        self.assertEqual(trk.bone_index, 9)
        self.assertEqual(len(trk.scale_keys), 2)
        self.assertEqual(trk.scale_keys[0][1], (1.0, 1.0, 1.0))
        self.assertEqual(trk.trans_keys[0][1], (1.0, 2.0, 3.0))
        self.assertEqual(trk.trans_keys[1][1], (1.0, 5.0, 3.0))
        self.assertEqual(trk.rot_keys[1][1], (0.0, 0.0, 0.0, 1.0))

    def test_d3dx_quat_to_gltf_preserves_unit_norm_and_handedness(self) -> None:
        gq = d3dx_quat_to_gltf((0.5, 0.5, 0.5, 0.5))
        self.assertAlmostEqual(sum(x * x for x in gq), 1.0, places=6)
        self.assertEqual(gq, (0.5, 0.5, -0.5, 0.5))

    @unittest.skipUnless(KOM_DIR.is_dir(), "local KOM custody dir not present")
    def test_real_motion_elsword_field_ksm_and_kac(self) -> None:
        idx = KomIndex(KOM_DIR)
        raw = idx.read_bytes("Motion_Elsword_Field.x")
        self.assertIsNotNone(raw)
        ksm = parse_ksm(raw)
        self.assertEqual(len(ksm.bones), 68)
        self.assertEqual(ksm.bones[0].name, "Scene_Root")
        self.assertEqual(ksm.bones[1].name, "Bip01")
        clip_names = [c.name for c in ksm.clips]
        self.assertEqual(clip_names, ["Wait2", "Dash", "DashJump", "JumpDown", "JumpUp", "Walk", "Ride_1"])
        walk = next(c for c in ksm.clips if c.name == "Walk")
        self.assertAlmostEqual(walk.duration_seconds, 0.733333, places=3)

    @unittest.skipUnless(KOM_DIR.is_dir(), "local KOM custody dir not present")
    def test_real_directx_mszip_and_txt_equipment_parse(self) -> None:
        idx = KomIndex(KOM_DIR)
        upbody = parse_directx_x(idx.read_bytes("Mesh_ElSword_Basic_UpBody_Sorted.x"))
        self.assertGreater(len(upbody), 0)
        self.assertTrue(any(len(m.skin_weights) > 0 for m in upbody))
        hair = parse_directx_x(idx.read_bytes("Mesh_ElSword_Basic_Hair_Sorted.x"))
        self.assertGreater(len(hair), 0)
        self.assertTrue(any(len(m.skin_weights) > 0 and len(m.positions) > 50 for m in hair))

    @unittest.skipUnless((STAGING_DIR / "manifest.json").is_file(), "staging assets not built yet")
    def test_staged_glbs_have_valid_glb_header_and_kac_clips(self) -> None:
        manifest = json.loads((STAGING_DIR / "manifest.json").read_text(encoding="utf-8"))
        for key in ("elsword_swordman", "ruben_village"):
            info = manifest["artifacts"][key]
            p = STAGING_DIR / info["path"]
            data = p.read_bytes()
            magic, ver, total = struct.unpack_from("<3I", data, 0)
            self.assertEqual(magic, 0x46546C67)
            self.assertEqual(ver, 2)
            self.assertEqual(total, len(data))
            jlen, jtype = struct.unpack_from("<2I", data, 12)
            self.assertEqual(jtype, 0x4E4F534A)
            gltf = json.loads(data[20 : 20 + jlen].decode("utf-8"))
            self.assertGreater(len(gltf["meshes"]), 0)
            if key == "elsword_swordman":
                self.assertEqual(len(gltf["skins"]), 6)
                self.assertEqual(len(gltf["animations"]), 31)
                anim_names = {a["name"] for a in gltf["animations"]}
                for expected in ("Wait", "Wait2", "Walk", "Dash", "ComboZ1", "ComboZ4", "ComboX1", "ComboX3", "SP1a_MegaSlash", "SP1a_AssaultSlash", "SP2a_FlameGeyser", "SP3a_UnlimitedBlade", "SP2a_FatalFury", "SP3a_ArmageddonBlade", "SP2a_RisingSlash", "SI_A_ES_KICK", "BoostPower"):
                    self.assertIn(expected, anim_names)
                wait_anim = next(a for a in gltf["animations"] if a["name"] == "Wait")
                wait_dur = max(gltf["accessors"][s["input"]]["max"][0] for s in wait_anim["samplers"] if "max" in gltf["accessors"][s["input"]])
                self.assertGreaterEqual(wait_dur, 0.9, "Idle Wait clip must be a full animated loop (>= 0.9s)")
        combat_meta = json.loads((STAGING_DIR / manifest["artifacts"]["elsword_combat_meta"]["path"]).read_text(encoding="utf-8"))
        self.assertEqual(len(combat_meta["clips"]), 24)
        self.assertGreater(combat_meta["clips"]["SP3a_UnlimitedBlade"]["root_motion_x"][-1][1], 500.0)

        ui_manifest = json.loads((STAGING_DIR / manifest["artifacts"]["ui_manifest"]["path"]).read_text(encoding="utf-8"))
        self.assertGreaterEqual(ui_manifest["sprite_count"], 75)
        for req_sprite in (
            "gage_bg",
            "hp_bar",
            "mp_bar",
            "portrait_elsword",
            "standing_elsword",
            "wos_bg",
            "icon_mega_slash",
            "icon_flame_geyser",
            "icon_unlimited_blade",
            "icon_fatal_fury",
            "icon_armageddon_blade",
            "icon_rising_slash",
            "icon_potion_complete",
            "icon_eq_weapon",
            "skillslot_change",
            "minimap_ruben",
            "cutin_elsword_1",
            "num_red_0",
        ):
            self.assertIn(req_sprite, ui_manifest["sprites"])
            sp = STAGING_DIR / ui_manifest["sprites"][req_sprite]["path"]
            self.assertTrue(sp.is_file(), f"Missing extracted UI sprite {sp}")

        fx_manifest = json.loads((STAGING_DIR / manifest["artifacts"]["fx_manifest"]["path"]).read_text(encoding="utf-8"))
        self.assertEqual(fx_manifest["schema_version"], 2)
        self.assertGreaterEqual(fx_manifest["fx_count"], 15)
        self.assertEqual(fx_manifest["sfx_count"], 25)
        for req_fx in ("mega_slash", "assault_slash", "flame_geyser", "flame_geyser_land", "fatal_fury", "armageddon_blade", "rising_slash_blades", "rising_slash_square", "magnum_blade_fire", "double_slash", "shockwave"):
            self.assertIn(req_fx, fx_manifest["fx"])
            fp = STAGING_DIR / fx_manifest["fx"][req_fx]["path"]
            self.assertTrue(fp.is_file(), f"Missing extracted 3D skill effect GLB {fp}")

        # Verify compiled KOG XMeshPlayer templets, EffectSets, SkillTimelines, and SlashTrace coordinates
        self.assertIn("ArmagedonBlade", fx_manifest["templets"])
        self.assertTrue(fx_manifest["templets"]["ArmagedonBlade"]["loop"])
        self.assertEqual(fx_manifest["templets"]["ArmagedonBlade"]["play_count"], 999999)
        self.assertEqual(fx_manifest["templets"]["FlameGeyserLand"]["blend"], "normal")
        self.assertEqual(fx_manifest["templets"]["MegaSlashBackDust"]["blend"], "normal")
        self.assertEqual(fx_manifest["templets"]["FlameGeyser"]["blend"], "additive")
        self.assertEqual(fx_manifest["templets"]["FlameGeyser"]["initial_size"], [1.3, 2.0, 1.3])
        arm_es = fx_manifest["effect_sets"]["EffectSet_ARMAGEDON_BLADE"]["effects"][0]
        self.assertEqual(arm_es["bone_name"], "Dummy1_Rhand")
        self.assertTrue(arm_es["trace_matrix"])
        self.assertEqual(fx_manifest["slash_trace"]["bone_name"], "Dummy1_Rhand")
        self.assertGreater(fx_manifest["slash_trace"]["armageddon_start"][2], 600.0)
        self.assertGreater(fx_manifest["slash_trace"]["normal_start"][2], 150.0)
        self.assertGreaterEqual(len(fx_manifest["skill_timelines"]["SP3a_ArmageddonBlade"]["sounds"]), 6)

        # Regression checks: animated 3D skill FX have real glTF animations, real UVs, and ZERO hitbox dummy cubes
        def load_fx_gltf(fx_key: str) -> dict:
            data = (STAGING_DIR / fx_manifest["fx"][fx_key]["path"]).read_bytes()
            jlen = struct.unpack_from("<I", data, 12)[0]
            return json.loads(data[20 : 20 + jlen].decode("utf-8"))

        arm = load_fx_gltf("armageddon_blade")
        self.assertEqual(len(arm["meshes"]), 1, "ArmageddonBlade must strip ATTACK_LINE hitbox cubes")
        self.assertEqual(arm["nodes"][0]["scale"], [1.0, 1.0, 1.0], "ArmageddonBlade must export in native Dummy1_Rhand bone space")
        self.assertGreaterEqual(len(arm.get("animations", [])), 1)
        rsb = load_fx_gltf("rising_slash_blades")
        self.assertEqual(len(rsb["meshes"]), 4, "RisingSlash_Blade01 must keep 4 swords and strip 8 hitbox cubes")
        self.assertGreaterEqual(len(rsb.get("animations", [])), 1)
        fg = load_fx_gltf("flame_geyser")
        self.assertEqual(len(fg["meshes"]), 5, "FlameGager must keep 5 flame cylinders and strip 2 hitbox cubes")
        self.assertGreaterEqual(len(fg.get("animations", [])), 1)
        for m in fg["meshes"]:
            for p in m["primitives"]:
                self.assertIn("TEXCOORD_0", p["attributes"], "FlameGager must preserve real UVs")
        ms = load_fx_gltf("mega_slash")
        self.assertEqual(len(ms["meshes"]), 3)
        self.assertGreaterEqual(len(ms.get("animations", [])), 1)
        for m in ms["meshes"]:
            for p in m["primitives"]:
                self.assertIn("TEXCOORD_0", p["attributes"], "MegaSlash must preserve real UVs")

        # Verify authentic KOG New Skill Tree manifest, icons, previews, and chrome sprites
        st_manifest = json.loads((STAGING_DIR / manifest["artifacts"]["skill_tree_manifest"]["path"]).read_text(encoding="utf-8"))
        self.assertEqual(len(st_manifest["paths"]), 3)
        self.assertGreaterEqual(st_manifest["skill_count"], 50)
        self.assertGreaterEqual(st_manifest["icon_count"], 50)
        self.assertGreaterEqual(st_manifest["preview_count"], 35)
        self.assertGreaterEqual(st_manifest["chrome_count"], 30)
        # Verify Armageddon Blade (1005) & Rising Slash (1009) have extracted icon + preview screenshot
        for sid in ("1005", "1009", "1001", "1200", "1002"):
            sk = st_manifest["skills"][sid]
            self.assertTrue((STAGING_DIR / sk["icon"]).is_file(), f"Missing skill icon for {sid}")
            self.assertTrue((STAGING_DIR / sk["preview"]).is_file(), f"Missing skill preview screenshot for {sid}")

    @unittest.skipUnless(KOM_DIR.is_dir(), "local KOM custody dir not present")
    def test_real_kme_binary_world_meshes_parse(self) -> None:
        idx = KomIndex(KOM_DIR)
        for fname in ("Elder_Village_Bank_ground.Y", "Altera_village_alpa_plan2.Y"):
            raw = idx.read_bytes(fname)
            self.assertIsNotNone(raw)
            self.assertTrue(raw.startswith(b"KME "))
            meshes = parse_directx_x(raw)
            self.assertEqual(len(meshes), 1)
            self.assertGreater(len(meshes[0].positions), 0)
            self.assertGreater(len(meshes[0].faces), 0)
            self.assertGreater(len(meshes[0].materials), 0)
            self.assertTrue(any(m.texture for m in meshes[0].materials))

    @unittest.skipUnless((STAGING_DIR / "worlds_manifest.json").is_file(), "worlds manifest not built yet")
    def test_staged_worlds_manifest_has_all_towns_rest_areas_and_hamel_ship(self) -> None:
        wm = json.loads((STAGING_DIR / "worlds_manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(wm["world_count"], 16)
        self.assertEqual(wm["town_count"], 8)
        self.assertEqual(wm["rest_area_count"], 7)
        self.assertEqual(wm["field_count"], 1)
        for w in wm["worlds"]:
            self.assertEqual(w["skipped_meshes"], [], f"Unexpected skipped meshes in {w['slug']}")
            glb_path = STAGING_DIR / w["glb_path"]
            self.assertTrue(glb_path.is_file(), f"Missing GLB {glb_path}")
            self.assertEqual(glb_path.read_bytes()[:4], b"glTF")


if __name__ == "__main__":
    unittest.main()

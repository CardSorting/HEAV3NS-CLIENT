"""Verification & adversarial scrutiny tests for extracted singular-difficulty dungeons, worlds, mobs & KSM hitboxes."""
from __future__ import annotations

import json
import pathlib
import unittest

ASSETS_ROOT = pathlib.Path("staging/assets")


class TestDungeonPipelineArtifacts(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.manifest_path = ASSETS_ROOT / "dungeons_manifest.json"
        if not cls.manifest_path.exists():
            raise unittest.SkipTest("staging/assets/dungeons_manifest.json not staged yet")
        cls.manifest = json.loads(cls.manifest_path.read_text(encoding="utf-8"))
        cls.mobs_manifest = json.loads(
            (ASSETS_ROOT / cls.manifest["mobs_manifest_path"]).read_text(encoding="utf-8")
        )

    def test_singular_difficulty_49_dungeons_and_zero_legacy_tier_duplicates(self) -> None:
        self.assertEqual(self.manifest["difficulty_mode"], "singular")
        self.assertEqual(self.manifest["dungeon_count"], 49)
        self.assertEqual(len(self.manifest["dungeons"]), 49)

        slugs = set()
        for d in self.manifest["dungeons"]:
            self.assertEqual(d["difficulty"], "singular")
            self.assertNotIn(d["slug"], slugs, f"Duplicate dungeon slug: {d['slug']}")
            slugs.add(d["slug"])
            self.assertGreaterEqual(d["stage_count"], 1, f"{d['slug']} has 0 stages")
            self.assertGreaterEqual(d["sub_stage_count"], 1, f"{d['slug']} has 0 sub-stages")
            self.assertGreaterEqual(d["mob_spawn_count"], 1, f"{d['slug']} has 0 mob spawns")

    def test_sander_npc_group0_recovery_is_complete(self) -> None:
        sander = {d["slug"]: d for d in self.manifest["dungeons"] if d["region"] == "Sander"}
        self.assertEqual(len(sander), 4)
        for slug, d in sander.items():
            # Previously JoySwordCloud TSV only saw 1-4 mobs in Sander because it missed NPC_GROUP0..N!
            self.assertGreaterEqual(
                d["mob_spawn_count"],
                25,
                f"Sander dungeon {slug} should have full NPC_GROUP0 spawns, got {d['mob_spawn_count']}",
            )
            self.assertGreaterEqual(d["stage_count"], 4, f"Sander dungeon {slug} missing stages")

    def test_all_263_dungeon_worlds_and_linemaps_valid_on_disk(self) -> None:
        self.assertEqual(self.manifest["world_count"], 263)
        checked_worlds = set()
        for d in self.manifest["dungeons"]:
            dd = json.loads((ASSETS_ROOT / d["def_path"]).read_text(encoding="utf-8"))
            for st in dd["stages"]:
                w = st.get("world")
                self.assertIsNotNone(w, f"Missing world ref in {d['slug']} stage {st['stage_idx']}")
                wid = w["world_id"]
                if wid in checked_worlds:
                    continue
                checked_worlds.add(wid)
                glb_p = ASSETS_ROOT / w["glb_path"]
                lm_p = ASSETS_ROOT / w["linemap_path"]
                self.assertTrue(glb_p.exists() and glb_p.stat().st_size > 100, f"Invalid world GLB {glb_p}")
                self.assertTrue(lm_p.exists() and lm_p.stat().st_size > 100, f"Invalid linemap {lm_p}")
                lm = json.loads(lm_p.read_text(encoding="utf-8"))
                self.assertGreater(len(lm["segments"]), 0, f"Empty linemap {lm_p}")
                self.assertIn("line_set", lm["segments"][0])

    def test_mobs_glbs_and_binary_ksm_hitboxes_and_benders_disable_attack_box(self) -> None:
        mobs = self.mobs_manifest["mobs"]
        self.assertGreaterEqual(len(mobs), 590)
        self.assertGreaterEqual(self.mobs_manifest["mobs_with_ksm_hitboxes"], 500)
        self.assertGreaterEqual(self.mobs_manifest["mobs_with_weapon_attack_lines"], 50)

        missing_glbs = []
        visible_mobs = 0
        for nid, mob in mobs.items():
            if mob.get("is_invisible_helper") or not mob["glb_path"]:
                continue
            visible_mobs += 1
            gp = ASSETS_ROOT / mob["glb_path"]
            if not gp.exists() or gp.stat().st_size < 100:
                missing_glbs.append((nid, mob["enum_name"], mob["glb_path"]))
        self.assertGreaterEqual(visible_mobs, 560)
        self.assertEqual(missing_glbs, [], f"Missing/empty mob GLBs: {missing_glbs[:10]}")

        benders = next((v for v in mobs.values() if v["enum_name"] == "NUI_BENDERS_UPGRADE_NORMAL"), None)
        self.assertIsNotNone(benders, "NUI_BENDERS_UPGRADE_NORMAL must be extracted")
        assert benders is not None
        self.assertGreaterEqual(len(benders["hitboxes"]["collision_spheres"]), 3)
        self.assertGreaterEqual(len(benders["hitboxes"]["attack_spheres"]), 2)
        self.assertGreaterEqual(len(benders["hitboxes"]["attack_lines"]), 1)
        self.assertEqual(benders["hitboxes"]["attack_lines"][0]["tag"], "Benders")

        combo1 = next((a for a in benders["attack_states"] if a["state_name"] == "BENDERS_COMBO1"), None)
        combo2 = next((a for a in benders["attack_states"] if a["state_name"] == "BENDERS_COMBO2"), None)
        self.assertIsNotNone(combo1)
        self.assertIsNotNone(combo2)
        assert combo1 is not None and combo2 is not None
        self.assertIn("Benders", combo1["disable_attack_boxes"])
        self.assertIn("Rfoot", combo1["disable_attack_boxes"])
        self.assertIn("Lfoot", combo2["disable_attack_boxes"])
        self.assertIn("Rfoot", combo2["disable_attack_boxes"])


if __name__ == "__main__":
    unittest.main()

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

    def test_all_317_stages_have_authentic_bgm_on_disk(self) -> None:
        total_stages = 0
        missing_bgm = []
        for d in self.manifest["dungeons"]:
            dd = json.loads((ASSETS_ROOT / d["def_path"]).read_text(encoding="utf-8"))
            for st in dd["stages"]:
                total_stages += 1
                w = st.get("world") or {}
                bgm = w.get("bgm_path")
                if not bgm:
                    missing_bgm.append((d["slug"], st["stage_idx"], "null"))
                    continue
                bp = ASSETS_ROOT / bgm
                if not bp.exists() or bp.stat().st_size < 1000:
                    missing_bgm.append((d["slug"], st["stage_idx"], bgm))
        self.assertEqual(total_stages, 317)
        self.assertEqual(missing_bgm, [], f"Stages missing authentic BGM on disk: {missing_bgm[:10]}")

    def test_authentic_damage_sound_and_mob_sfx_extracted_on_disk(self) -> None:
        sfx_rel = self.manifest.get("sfx_manifest_path")
        self.assertTrue(sfx_rel, "dungeons_manifest.json must reference sfx_manifest_path")
        sfx_path = ASSETS_ROOT / str(sfx_rel)
        self.assertTrue(sfx_path.exists(), f"Missing {sfx_path}")
        sfx = json.loads(sfx_path.read_text(encoding="utf-8"))
        self.assertGreaterEqual(sfx["hit_sfx_count"], 40)
        self.assertGreaterEqual(sfx["mob_sfx_count"], 900)

        dst = sfx["damage_sound_table"]
        for key in ("HT_DEFAULT", "HT_SWORD_SLASH", "HT_SPEAR_HIT", "HT_KICK_SLASH", "HT_ARROW_HIT", "HT_FIRE", "HT_LIGHTNING"):
            self.assertIn(key, dst, f"Missing DamageSound.lua table {key}")

        # Verify every referenced hit SFX file exists on disk
        for ht, row in dst.items():
            for htd, rel in row.items():
                fp = ASSETS_ROOT / rel
                self.assertTrue(fp.exists() and fp.stat().st_size > 100, f"Missing hit SFX {ht}/{htd} -> {rel}")

        # Verify Banthus (NPC 5) has authentic vocal/attack cues on disk
        banthus_sfx = sfx["mob_sfx_by_id"].get("5")
        self.assertIsNotNone(banthus_sfx, "Banthus (5) must have extracted mob SFX")
        assert banthus_sfx is not None
        self.assertGreater(len(banthus_sfx["hurt"]), 0)
        self.assertGreater(len(banthus_sfx["intro"]), 0)
        self.assertGreater(len(banthus_sfx["attacks"]), 0)
        for rel in banthus_sfx["hurt"] + banthus_sfx["die"] + banthus_sfx["intro"]:
            self.assertTrue((ASSETS_ROOT / rel).exists(), f"Missing mob SFX {rel}")

    def test_boss_clear_conditions_reconciled_across_all_49_dungeons(self) -> None:
        tree = json.loads((ASSETS_ROOT / "dungeons/defs/ruben_tree_of_el.json").read_text(encoding="utf-8"))
        stage2 = tree["stages"][-1]
        cond0 = stage2["sub_stages"][0]["clear_conds"][0]
        self.assertIn(5, cond0["target_npc_ids"], "Tree of El Stage 2 must target Banthus (5), not legacy typo 134")
        self.assertNotIn(134, cond0["target_npc_ids"])

        # Across ALL 49 dungeons, no sub-stage may have ALL CC_KILL_NPC_TYPE conditions targeting unspawned IDs
        broken = []
        for d in self.manifest["dungeons"]:
            dd = json.loads((ASSETS_ROOT / d["def_path"]).read_text(encoding="utf-8"))
            for st in dd["stages"]:
                for sub in st["sub_stages"]:
                    conds = sub["clear_conds"]
                    if not conds:
                        continue
                    spawned = {n["npc_id"] for n in sub["npcs"]}
                    satisfiable = any(
                        (cc["condition_code"] not in (3, 8))
                        or (not cc["target_npc_ids"])
                        or any(nid in spawned for nid in cc["target_npc_ids"])
                        for cc in conds
                    )
                    if not satisfiable:
                        broken.append((d["slug"], st["stage_idx"], sub["sub_stage_idx"]))
        self.assertEqual(broken, [], f"Sub-stages with unsatisfiable CC_KILL_NPC_TYPE: {broken}")

    def test_all_263_worlds_spawn_on_walkable_segments_and_stage_graphs_valid(self) -> None:
        bad_spawns = []
        bad_transitions = []
        checked_worlds = set()
        for d in self.manifest["dungeons"]:
            dd = json.loads((ASSETS_ROOT / d["def_path"]).read_text(encoding="utf-8"))
            stage_ids = {st["stage_idx"] for st in dd["stages"]}
            for st in dd["stages"]:
                w = st["world"]
                wid = w["world_id"]
                if wid not in checked_worlds:
                    checked_worlds.add(wid)
                    lm = json.loads((ASSETS_ROOT / w["linemap_path"]).read_text(encoding="utf-8"))
                    walkable = [s for s in lm["segments"] if s["line_type"] in (0, 2, 4, 5, 8)]
                    sp = lm["spawn"]
                    best_d = 1e9
                    for s in walkable:
                        dx = s["end"][0] - s["start"][0]
                        dy = s["end"][1] - s["start"][1]
                        dz = s["end"][2] - s["start"][2]
                        l2 = dx * dx + dz * dz
                        t = max(0.0, min(1.0, ((sp[0] - s["start"][0]) * dx + (sp[2] - s["start"][2]) * dz) / l2)) if l2 > 1e-4 else 0.0
                        px, py, pz = s["start"][0] + dx * t, s["start"][1] + dy * t, s["start"][2] + dz * t
                        dist = ((sp[0] - px) ** 2 + (sp[1] - py) ** 2 + (sp[2] - pz) ** 2) ** 0.5
                        if dist < best_d:
                            best_d = dist
                    if best_d > 300.0:
                        bad_spawns.append((wid, d["slug"], st["stage_idx"], round(best_d, 1)))
                for sub in st["sub_stages"]:
                    for cc in sub["clear_conds"]:
                        for ns in cc["next_stages"]:
                            if ns["clear_type"] in (1, 2, 3) and ns["next_stage_idx"] not in stage_ids:
                                bad_transitions.append((d["slug"], st["stage_idx"], sub["sub_stage_idx"], ns))
        self.assertEqual(bad_spawns, [], f"Worlds spawning >3m off player-walkable rails: {bad_spawns}")
        self.assertEqual(bad_transitions, [], f"Stages with broken NEXT_STAGE targets: {bad_transitions}")


if __name__ == "__main__":
    unittest.main()

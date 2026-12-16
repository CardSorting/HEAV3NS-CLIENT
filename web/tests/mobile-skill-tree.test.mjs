/**
 * Automated Node unit tests for the Mobile-First Skill Tree view model & invariants
 * against the real extracted KOG Season-2 `skill_tree_manifest.json` (70 skills).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  buildMobileTierModels,
  computeMobileSlotGroups,
  computeSkillActionModel,
} from "../src/skills/mobileSkillTreeModel.ts";
import { SkillTreeState } from "../src/skills/skillTreeState.ts";

const MANIFEST_PATH = path.resolve(
  import.meta.dirname,
  "../../staging/assets/skill_tree_manifest.json"
);

function loadRealState() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  return new SkillTreeState(manifest, "/staging/assets");
}

test("Mobile skill tree tier model preserves all 3 job tiers and exclusive choice pairs", () => {
  const st = loadRealState();
  const activePath = st.getActivePath();
  assert.ok(activePath);

  const allTiers = buildMobileTierModels(activePath, st, "all");
  assert.equal(allTiers.length, 3);
  assert.ok(allTiers.some((t) => t.rows.some((r) => r.pair !== null)));

  const liveTiers = buildMobileTierModels(activePath, st, "live");
  assert.ok(liveTiers.length >= 1);
  for (const t of liveTiers) {
    for (const r of t.rows) {
      const nodes = [...(r.pair ?? []), ...(r.soloLeft ? [r.soloLeft] : []), ...(r.soloRight ? [r.soloRight] : [])];
      assert.ok(nodes.some((n) => (st.getSkill(n.skill_id)?.playable_slot ?? 0) > 0));
    }
  }

  const eqTiers = buildMobileTierModels(activePath, st, "equipped");
  assert.ok(eqTiers.length >= 1);
  for (const t of eqTiers) {
    for (const r of t.rows) {
      const nodes = [...(r.pair ?? []), ...(r.soloLeft ? [r.soloLeft] : []), ...(r.soloRight ? [r.soloRight] : [])];
      assert.ok(nodes.some((n) => st.equippedIds.includes(n.skill_id)));
    }
  }
});

test("Mobile skill action model resolves choice-lock partner name, seal state, and Slot A/B equip grouping", () => {
  const st = loadRealState();
  const activePath = st.getActivePath();
  assert.ok(activePath);

  // Find a real exclusive choice pair on Lord Knight
  const pairNode0 = activePath.nodes.find((n) => n.choice_pair && n.col === 0);
  assert.ok(pairNode0);
  const pairNode1 = activePath.nodes.find((n) => n.row === pairNode0.row && n.col === 1);
  assert.ok(pairNode1);

  // Ensure node0 is unsealed & learned -> node1 must report lockedByChoice + partner name
  st.unsealSkill(pairNode0.skill_id);
  st.unsealSkill(pairNode1.skill_id);
  if (st.getLevel(pairNode1.skill_id) > 0) {
    while (st.refundSkill(pairNode1.skill_id)) {
      // refund partner first
    }
  }
  if (st.getLevel(pairNode0.skill_id) === 0) {
    assert.equal(st.learnSkill(pairNode0.skill_id), true);
  }
  const lockedModel = computeSkillActionModel(st, activePath, pairNode1.skill_id);
  assert.ok(lockedModel);
  assert.equal(lockedModel.lockedByChoice, true);
  assert.equal(lockedModel.canLearn, false);
  assert.equal(lockedModel.canEquip, false);
  assert.equal(lockedModel.choicePartnerName, st.getSkill(pairNode0.skill_id)?.name ?? null);

  // Check Slot A (A,S,D,C) and Slot B (Q,W,E,R) grouping
  st.selectedSkillId = 1005; // Armageddon Blade on Slot E (idx 6 -> Bar B)
  const groups = computeMobileSlotGroups(st);
  assert.deepEqual(
    groups.barA.map((s) => s.key),
    ["A", "S", "D", "C"]
  );
  assert.deepEqual(
    groups.barB.map((s) => s.key),
    ["Q", "W", "E", "R"]
  );
  const eSlot = groups.barB.find((s) => s.key === "E");
  assert.ok(eSlot);
  assert.equal(eSlot.skillId, 1005);
  assert.equal(eSlot.isSelected, true);
});

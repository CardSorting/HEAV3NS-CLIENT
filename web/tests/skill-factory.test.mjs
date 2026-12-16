/**
 * Automated Node unit tests for the modular Skill Factory & KOG Skill Tree State modules:
 *   - `kogCurves.ts` (KOG XMeshPlayer RGBA/XYZ curve evaluation & `#CRRGGBB...#CX` HTML escaping)
 *   - `skillTreeState.ts` (tested directly against real `staging/assets/skill_tree_manifest.json`!)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { evalColorTimeline, evalSizeTimeline, formatKogDescHtml } from "../src/skills/kogCurves.ts";
import { SkillTreeState } from "../src/skills/skillTreeState.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_TREE_MANIFEST_PATH = path.resolve(
  __dirname,
  "../../staging/assets/skill_tree_manifest.json"
);

test("KOG XMeshPlayer color & size timeline evaluators interpolate exact keyframe segments", () => {
  // Authentic RisingSlash04 color fade: 0 -> 0.3 across 0.600..0.700, 0.3 -> 0 across 1.333..1.500
  const fades = [
    { from: 0.6, to: 0.7, rgba: [1, 1, 1, 0.3] },
    { from: 1.333, to: 1.5, rgba: [1, 1, 1, 0] },
  ];
  assert.equal(evalColorTimeline([1, 1, 1, 0], fades, 0.2)[3], 0);
  assert.ok(Math.abs(evalColorTimeline([1, 1, 1, 0], fades, 0.65)[3] - 0.15) < 1e-6);
  assert.ok(Math.abs(evalColorTimeline([1, 1, 1, 0], fades, 1.0)[3] - 0.3) < 1e-6);
  assert.equal(evalColorTimeline([1, 1, 1, 0], fades, 1.55)[3], 0);

  // Authentic size curve interpolation
  const s = evalSizeTimeline([1, 1, 1], [{ from: 0.1, to: 0.5, xyz: [2, 3, 2] }], 0.3);
  assert.deepEqual(s, [1.5, 2.0, 1.5]);

  // Safe KOG color tag formatting & HTML escaping
  const html = formatKogDescHtml("<script>#C4488FFVitality#CX\n#CFF4444Destruction#CX");
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes('&lt;script&gt;<span style="color:#4488FF;font-weight:700;">Vitality</span><br />'));
});

test("SkillTreeState enforces SP budget, exclusive choice pairs, Camilla unsealing, staged Apply/Cancel, and Slot A/B equip", () => {
  const manifest = JSON.parse(fs.readFileSync(SKILL_TREE_MANIFEST_PATH, "utf-8"));
  const state = new SkillTreeState(manifest, "/staging/assets");

  assert.equal(state.getSummary().pathId, "lord_knight");
  assert.equal(state.getRemainingSp(), 100);
  assert.equal(state.hasPendingChanges(), false);

  // 1. Armageddon Blade (1005) Lv.5 -> Lv.6 deducts 3 SP and keeps paired Double Slash (1006) choice-locked
  const path = state.getActivePath();
  assert.ok(path);
  const doubleSlashNode = path.nodes.find((n) => n.skill_id === 1006);
  assert.ok(doubleSlashNode);
  assert.equal(state.isLockedByChoicePair(path, doubleSlashNode), true);
  assert.equal(state.learnSkill(1006), false, "Choice-locked pair must not be learnable");

  assert.equal(state.learnSkill(1005), true);
  assert.equal(state.getLevel(1005), 6);
  assert.equal(state.getRemainingSp(), 97);
  assert.equal(state.hasPendingChanges(), true);

  // Cancel reverts staged SP change cleanly
  state.cancelPending();
  assert.equal(state.getLevel(1005), 5);
  assert.equal(state.getRemainingSp(), 100);
  assert.equal(state.hasPendingChanges(), false);

  // 2. Refunding Armageddon Blade (1005) down to Lv.0 unlocks Double Slash (1006)
  for (let i = 0; i < 5; i++) assert.equal(state.refundSkill(1005), true);
  assert.equal(state.getLevel(1005), 0);
  assert.equal(state.isLockedByChoicePair(path, doubleSlashNode), false);
  assert.equal(state.learnSkill(1006), true);
  assert.equal(state.getLevel(1006), 1);

  // 3. Sealed skill (Armor Break 1209) cannot be learned until Camilla unseal
  assert.equal(state.learnSkill(1209), false);
  assert.ok(state.unsealSkill(1209));
  assert.equal(state.learnSkill(1209), true);
  assert.equal(state.applyPending(), true);
  assert.equal(state.hasPendingChanges(), false);

  // 4. Class path switch to Rune Slayer + Slot A/B equip swap
  assert.equal(state.selectPath("rune_slayer"), true);
  assert.equal(state.selectedSkillId, 1009); // Rising Slash
  const eq = state.equipSkillToSlot(1009, 0);
  assert.equal(eq.ok, true);
  assert.equal(state.equippedIds[0], 1009);
  assert.equal(state.equippedIds[7], 1200); // Mega Slash swapped cleanly into Slot R
});

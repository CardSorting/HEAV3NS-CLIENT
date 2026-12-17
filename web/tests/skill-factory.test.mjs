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

test("SkillTreeState starts at PvP Lv.65 with ALL skills unlocked, zero seals, staged Apply/Cancel, and Slot A/B equip", () => {
  const manifest = JSON.parse(fs.readFileSync(SKILL_TREE_MANIFEST_PATH, "utf-8"));
  const state = new SkillTreeState(manifest, "/staging/assets");

  const summary = state.getSummary();
  assert.equal(summary.pathId, "lord_knight");
  assert.equal(summary.pvpLevel, 65);
  assert.equal(summary.allSkillsUnlocked, true, "All PvP skills must start unlocked at Lv.65");
  assert.equal(summary.sealedCount, 0, "Zero skills may remain Camilla-sealed in PvP mode");
  assert.equal(summary.unlockedCount, Object.keys(manifest.skills).length);
  assert.equal(state.hasPendingChanges(), false);

  // 1. Both skills in a formerly exclusive choice pair (1005 & 1006) are simultaneously unlocked & learnable in PvP
  const path = state.getActivePath();
  assert.ok(path);
  const doubleSlashNode = path.nodes.find((n) => n.skill_id === 1006);
  assert.ok(doubleSlashNode);
  assert.equal(state.isLockedByChoicePair(path, doubleSlashNode), false);
  assert.ok(state.getLevel(1006) >= 5, "Double Slash must start unlocked at Lv.65");

  const spBefore = state.getRemainingSp();
  assert.equal(state.learnSkill(1005), true);
  assert.equal(state.getLevel(1005), 6);
  assert.ok(state.getRemainingSp() < spBefore);
  assert.equal(state.hasPendingChanges(), true);

  // Cancel reverts staged SP change cleanly
  state.cancelPending();
  assert.equal(state.getLevel(1005), 5);
  assert.equal(state.getRemainingSp(), spBefore);
  assert.equal(state.hasPendingChanges(), false);

  // 2. Formerly sealed skill (Armor Break 1209) is immediately unsealed & upgradeable at Lv.65
  const armorBreak = state.getSkill(1209);
  assert.ok(armorBreak);
  assert.equal(state.isSealed(armorBreak), false);
  assert.equal(state.learnSkill(1209), true);
  assert.equal(state.applyPending(), true);
  assert.equal(state.hasPendingChanges(), false);

  // 3. Class path switch to Rune Slayer + Slot A/B equip swap
  assert.equal(state.selectPath("rune_slayer"), true);
  assert.equal(state.selectedSkillId, 1009); // Rising Slash
  const eq = state.equipSkillToSlot(1009, 0);
  assert.equal(eq.ok, true);
  assert.equal(state.equippedIds[0], 1009);
  assert.equal(state.equippedIds[7], 1200); // Mega Slash swapped cleanly into Slot R
});

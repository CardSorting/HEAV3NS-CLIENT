/**
 * Automated Node unit tests for the modular Skill Factory & SP-Free Class-Scoped PvP Skill Deck:
 *   - `kogCurves.ts` (KOG XMeshPlayer RGBA/XYZ curve evaluation & `#CRRGGBB...#CX` HTML escaping)
 *   - `skillTreeState.ts` (tested directly against real 22-class `staging/assets/skill_tree_manifest.json`!)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { evalColorTimeline, evalSizeTimeline, formatKogDescHtml } from "../src/skills/kogCurves.ts";
import { SkillTreeState } from "../src/skills/skillTreeState.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STAGING_ASSETS = path.resolve(__dirname, "../../staging/assets");
const SKILL_TREE_MANIFEST_PATH = path.join(STAGING_ASSETS, "skill_tree_manifest.json");

test("KOG XMeshPlayer color & size timeline evaluators interpolate exact keyframe segments", () => {
  const fades = [
    { from: 0.6, to: 0.7, rgba: [1, 1, 1, 0.3] },
    { from: 1.333, to: 1.5, rgba: [1, 1, 1, 0] },
  ];
  assert.equal(evalColorTimeline([1, 1, 1, 0], fades, 0.2)[3], 0);
  assert.ok(Math.abs(evalColorTimeline([1, 1, 1, 0], fades, 0.65)[3] - 0.15) < 1e-6);
  assert.ok(Math.abs(evalColorTimeline([1, 1, 1, 0], fades, 1.0)[3] - 0.3) < 1e-6);
  assert.equal(evalColorTimeline([1, 1, 1, 0], fades, 1.55)[3], 0);

  const s = evalSizeTimeline([1, 1, 1], [{ from: 0.1, to: 0.5, xyz: [2, 3, 2] }], 0.3);
  assert.deepEqual(s, [1.5, 2.0, 1.5]);

  const html = formatKogDescHtml("<script>#C4488FFVitality#CX\n#CFF4444Destruction#CX");
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes('&lt;script&gt;<span style="color:#4488FF;font-weight:700;">Vitality</span><br />'));
});

test("SkillTreeState enforces SP-free Lv.65 PvP decks across ALL 22 2nd classes with strict zero-cross-hero isolation", () => {
  const manifest = JSON.parse(fs.readFileSync(SKILL_TREE_MANIFEST_PATH, "utf-8"));
  assert.equal(manifest.schema_version, 2);
  assert.equal(manifest.sp_removed, true);
  assert.equal(manifest.pvp_level, 65);
  assert.equal(manifest.class_count, 22);

  // Verify every single one of the 22 classes has valid icons on disk & 8 default equipped skills
  for (const p of manifest.paths) {
    assert.equal(p.default_equipped.length, 8, `${p.id} must have 8 default equipped skills`);
    assert.ok(p.skill_ids.length >= 18, `${p.id} must expose its full active class kit`);
    for (const sid of p.skill_ids) {
      const sk = manifest.skills[String(sid)];
      assert.ok(sk, `Missing skill ${sid} in ${p.id}`);
      assert.ok(
        sk.character_ids.includes(p.character_id),
        `Cross-hero leak: ${p.id} (${p.character_id}) contains ${sk.name} (${sk.character_ids.join(",")})`
      );
      assert.equal(
        fs.existsSync(path.join(STAGING_ASSETS, sk.icon)),
        true,
        `Missing KOM icon for ${sk.name}: ${sk.icon}`
      );
      assert.ok(sk.playable_slot >= 1 && sk.playable_slot <= 8);
      assert.ok(sk.when_to_use && sk.key_effect && sk.trade_off);
    }
  }

  // Initialize directly as Eve -> Code: Empress (NEVER defaults to Elsword!)
  const state = new SkillTreeState(manifest, "/staging/assets", "eve", "code_empress");
  const summary = state.getSummary();
  assert.equal(summary.characterId, "eve");
  assert.equal(summary.pathId, "code_empress");
  assert.equal(summary.classTitle, "Code: Empress");
  assert.equal(summary.pvpLevel, 65);
  assert.equal(summary.spRemoved, true);
  assert.equal(summary.allSkillsUnlocked, true);

  const eveSkills = state.getActiveClassSkills();
  assert.ok(eveSkills.some((s) => s.name === "Dimension Link - Guardian"));
  assert.ok(eveSkills.some((s) => s.name === "Oberon Guard"));
  assert.equal(
    eveSkills.some((s) => s.name === "Armageddon Blade" || s.name === "Flame Geyser"),
    false,
    "Eve Code: Empress must NEVER contain Elsword skills"
  );

  // Attempting to equip an Elsword skill (1005 Armageddon Blade) onto Eve must be strictly rejected
  const badEquip = state.equipSkillToSlot(1005, 0);
  assert.equal(badEquip.ok, false);

  // Equipping a Code: Empress skill (Oberon Guard 5215) to Slot A (0) succeeds & updates live snapshot
  const oberon = eveSkills.find((s) => s.name === "Oberon Guard");
  assert.ok(oberon);
  const eq = state.equipSkillToSlot(oberon.id, 0);
  assert.equal(eq.ok, true);
  assert.equal(state.getEquippedIds()[0], oberon.id);
  const snap = state.buildEquipSnapshot();
  assert.equal(snap[0].name, "Oberon Guard");
  assert.ok(snap[0].playableSlot >= 1 && snap[0].playableSlot <= 8);

  // Switching active class to Elesis -> Blazing Heart shows real Elesis skills, and keeps Eve's loadout isolated
  assert.equal(state.setActiveClass("elesis", "blazing_heart"), true);
  const bhSkills = state.getActiveClassSkills();
  assert.ok(bhSkills.some((s) => s.name === "Infernal Blade"));
  assert.ok(bhSkills.some((s) => s.name === "Eternal Fire"));
  assert.equal(bhSkills.some((s) => s.name === "Oberon Guard"), false);

  // Switching back to Eve -> Code: Empress restores her customized Oberon Guard loadout
  assert.equal(state.setActiveClass("eve", "code_empress"), true);
  assert.equal(state.getEquippedIds()[0], oberon.id);
  assert.equal(state.resetLoadoutToDefault(), true);
  assert.notEqual(state.getEquippedIds()[0], oberon.id);
});

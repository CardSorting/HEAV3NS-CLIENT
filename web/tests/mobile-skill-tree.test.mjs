/**
 * Automated Node unit tests for the Unified Slot-First Show-Don't-Tell PvP Skill Deck
 * (shared across BOTH desktop & mobile with zero divergence):
 *   - Combat-purpose filtering (`all`, `close`, `ranged`, `finisher`, `utility`) strictly scoped to active class
 *   - Slot-First target selection (`selectTargetSlot` -> `equipSkillToSlot`)
 *   - Plain-English `what_it_does` + `effect_tag` + Live 2.5D SVG Arena Action Diagram across all 7 shapes
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { SkillTreeState } from "../src/skills/skillTreeState.ts";
import { renderSkillHitboxSvg } from "../src/skills/unifiedSkillDeckRenderer.ts";

const MANIFEST_PATH = path.resolve(
  import.meta.dirname,
  "../../staging/assets/skill_tree_manifest.json"
);

function loadState(charId, classId) {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  return new SkillTreeState(manifest, "/staging/assets", charId, classId);
}

test("Unified Slot-First PvP Skill Deck filters cleanly by combat purpose and binds targetSlotIndex", () => {
  const st = loadState("aisha", "elemental_master");
  assert.equal(st.activeCharacterId, "aisha");
  assert.equal(st.activePathId, "elemental_master");
  assert.equal(st.targetSlotIndex, 0);

  const all = st.getFilteredClassSkills("all");
  const close = st.getFilteredClassSkills("close");
  const ranged = st.getFilteredClassSkills("ranged");
  const finisher = st.getFilteredClassSkills("finisher");
  const utility = st.getFilteredClassSkills("utility");

  assert.equal(close.length + ranged.length + finisher.length + utility.length, all.length);
  assert.ok(ranged.length > 0 && finisher.length > 0 && utility.length > 0);
  assert.ok(all.every((s) => s.what_it_does.length >= 12 && s.effect_tag.length >= 3));

  // Slot-First workflow: pick Slot [D] (idx 2), then equip Teleport (2202) directly into targetSlotIndex
  assert.equal(st.selectTargetSlot(2), true);
  assert.equal(st.targetSlotIndex, 2);
  const teleport = all.find((s) => s.name === "Teleport");
  assert.ok(teleport);
  const eq = st.equipSkillToSlot(teleport.id);
  assert.equal(eq.ok, true);
  assert.equal(st.getEquippedIds()[2], teleport.id);
});

test("Show-Don't-Tell SVG 2.5D Action Diagram renders clean geometry and effect_tag for all 7 hitbox shapes", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const allSkills = Object.values(manifest.skills);
  const shapes = ["melee", "dash", "projectile", "beam", "aoe", "summon", "self"];

  for (const shape of shapes) {
    const sample = allSkills.find((s) => s.hitbox_shape === shape);
    assert.ok(sample, `Manifest should contain at least one skill with hitbox_shape='${shape}'`);
    const svg = renderSkillHitboxSvg(sample, "#38bdf8");
    assert.ok(svg.startsWith("<svg "));
    assert.ok(svg.includes("YOU") && svg.includes("FOE"));
    assert.ok(svg.includes(sample.effect_tag));
    assert.equal(svg.includes("NaN") || svg.includes("undefined"), false);
  }
});

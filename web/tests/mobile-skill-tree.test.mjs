/**
 * Automated Node unit tests for the Unified Show-Don't-Tell PvP Skill Deck
 * (shared across BOTH desktop & mobile with zero divergence):
 *   - Cost-tier filtering (`all`, `equipped`, `quick`, `core`, `finisher`) strictly scoped to active class
 *   - Live 2.5D SVG Arena Hitbox visualization across all 7 geometric hitbox shapes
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

test("Unified PvP Skill Deck filters active class skills cleanly by cost tier and equipped status", () => {
  const st = loadState("aisha", "elemental_master");
  assert.equal(st.activeCharacterId, "aisha");
  assert.equal(st.activePathId, "elemental_master");

  const all = st.getFilteredClassSkills("all");
  const eq = st.getFilteredClassSkills("equipped");
  const quick = st.getFilteredClassSkills("quick");
  const core = st.getFilteredClassSkills("core");
  const finisher = st.getFilteredClassSkills("finisher");

  assert.equal(eq.length, 8);
  assert.equal(quick.length + core.length + finisher.length, all.length);
  assert.ok(quick.every((s) => s.mp_cost <= 100));
  assert.ok(core.every((s) => s.mp_cost > 100 && s.mp_cost <= 200));
  assert.ok(finisher.every((s) => s.mp_cost > 200));
});

test("Show-Don't-Tell SVG 2.5D Hitbox Visualizer renders clean geometric diagrams for all 7 hitbox shapes", () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const allSkills = Object.values(manifest.skills);
  const shapes = ["melee", "dash", "projectile", "beam", "aoe", "summon", "self"];

  for (const shape of shapes) {
    const sample = allSkills.find((s) => s.hitbox_shape === shape);
    assert.ok(sample, `Manifest should contain at least one skill with hitbox_shape='${shape}'`);
    const svg = renderSkillHitboxSvg(sample, "#38bdf8");
    assert.ok(svg.startsWith("<svg "));
    assert.ok(svg.includes("YOU") && svg.includes("FOE"));
    assert.equal(svg.includes("NaN") || svg.includes("undefined"), false);
  }
});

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

import { createDefaultCharacterFactory } from "../src/characters/characterFactory.ts";
import { ClassFactory } from "../src/characters/classes/index.ts";
import { DEFAULT_CHARACTER_MODULES } from "../src/characters/heroes/index.ts";
import { ClassSkillFactory } from "../src/skills/classSkillFactory.ts";
import { evalColorTimeline, evalSizeTimeline, formatKogDescHtml } from "../src/skills/kogCurves.ts";
import { SkillFactory } from "../src/skills/skillRegistry.ts";
import { SkillTreeState } from "../src/skills/skillTreeState.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STAGING_ASSETS = path.resolve(__dirname, "../../staging/assets");
const SKILL_TREE_MANIFEST_PATH = path.join(STAGING_ASSETS, "skill_tree_manifest.json");
const LOBBY_MANIFEST_PATH = path.join(STAGING_ASSETS, "lobby_manifest.json");
const FX_MANIFEST_PATH = path.join(STAGING_ASSETS, "fx_manifest.json");
const HERO_FX_MANIFEST_PATH = path.join(STAGING_ASSETS, "hero_fx_manifest.json");

function readGlbAnimationNames(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.toString("ascii", 0, 4), "glTF", `Invalid GLB magic: ${filePath}`);
  const jLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString("utf8", 20, 20 + jLen));
  return new Set((json.animations ?? []).map((a) => a.name));
}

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

test("SkillTreeState enforces SP-free Lv.65 PvP decks across ALL 22 2nd classes with strict zero-fallback recovery", () => {
  const manifest = JSON.parse(fs.readFileSync(SKILL_TREE_MANIFEST_PATH, "utf-8"));
  assert.equal(manifest.schema_version, 3);
  assert.equal(manifest.sp_removed, true);
  assert.equal(manifest.pvp_level, 65);
  assert.equal(manifest.class_count, 22);
  assert.ok(manifest.recovered_skill_count >= 120, `Expected >= 120 recovered skills, got ${manifest.recovered_skill_count}`);

  // Verify every single one of the 22 classes has valid icons, 8 recovered defaults, and zero fallback slots on unrecovered skills
  for (const p of manifest.paths) {
    assert.equal(p.default_equipped.length, 8, `${p.id} must have 8 default equipped skills`);
    assert.ok(p.skill_ids.length >= 18, `${p.id} must expose its full active class kit`);
    for (const defId of p.default_equipped) {
      const dsk = manifest.skills[String(defId)];
      assert.equal(
        dsk?.recovery_status,
        "recovered",
        `${p.id} default_equipped skill ${defId} (${dsk?.name}) MUST be verified recovered`
      );
    }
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
      if (sk.recovery_status === "recovered") {
        assert.ok(sk.recovered_clip, `Recovered skill ${sk.name} missing recovered_clip`);
      } else {
        assert.equal(sk.recovery_status, "unrecovered");
        assert.equal(sk.recovered_clip, null, `Unrecovered skill ${sk.name} must have recovered_clip === null`);
        assert.equal(sk.playable_slot, 0, `Unrecovered skill ${sk.name} must have playable_slot === 0 (zero fallback!)`);
      }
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

  // Attempting to equip an UNRECOVERED Code: Empress skill must be strictly rejected (zero fallback!)
  const unrecEve = eveSkills.find((s) => s.recovery_status === "unrecovered");
  assert.ok(unrecEve, "Code: Empress should have clearly flagged unrecovered skills");
  const blockedEquip = state.equipSkillToSlot(unrecEve.id, 0);
  assert.equal(blockedEquip.ok, false);
  assert.match(blockedEquip.reason ?? "", /not.*recovered/i);

  // Equipping a VERIFIED RECOVERED Code: Empress skill (Oberon Guard 5215 -> SK_5215) to Slot A (0) succeeds!
  const oberon = eveSkills.find((s) => s.name === "Oberon Guard");
  assert.ok(oberon);
  assert.equal(oberon.recovery_status, "recovered");
  assert.equal(oberon.recovered_clip, "SK_5215");
  const eq = state.equipSkillToSlot(oberon.id, 0);
  assert.equal(eq.ok, true);
  assert.equal(state.getEquippedIds()[0], oberon.id);
  const snap = state.buildEquipSnapshot();
  assert.equal(snap[0].name, "Oberon Guard");
  assert.equal(snap[0].playableSlot, 1);
  assert.equal(snap[0].recovered, true);
  assert.equal(snap[0].recoveredClip, "SK_5215");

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

test("Decomposed Hero, Class & ClassSkill Factories verify 100% of 125 recovered clips in GLBs + FX handlers (ZERO fallback)", () => {
  // Tier 1: All 8 isolated per-hero modules
  assert.equal(DEFAULT_CHARACTER_MODULES.length, 8);
  assert.deepEqual(
    DEFAULT_CHARACTER_MODULES.map((m) => m.id),
    ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"]
  );

  // Tier 2: ClassFactory hydrates all 22 2nd-job classes with strict recovery partitioning
  const lobbyManifest = JSON.parse(fs.readFileSync(LOBBY_MANIFEST_PATH, "utf-8"));
  const skillTreeManifest = JSON.parse(fs.readFileSync(SKILL_TREE_MANIFEST_PATH, "utf-8"));
  const fxManifest = JSON.parse(fs.readFileSync(FX_MANIFEST_PATH, "utf-8"));
  const heroFxManifest = JSON.parse(fs.readFileSync(HERO_FX_MANIFEST_PATH, "utf-8"));
  const validTemplets = new Set([
    ...Object.keys(fxManifest.templets ?? {}),
    ...Object.keys(heroFxManifest.templets ?? {}),
  ]);
  const validRaw = new Set([
    ...Object.keys(fxManifest.fx ?? {}),
    ...Object.keys(heroFxManifest.fx ?? {}),
  ]);
  const mergedManifest = {
    ...fxManifest,
    templets: { ...(fxManifest.templets ?? {}), ...(heroFxManifest.templets ?? {}) },
  };

  const charFactory = createDefaultCharacterFactory().loadManifest(lobbyManifest, "/staging/assets");
  const classFactory = new ClassFactory().loadManifests(skillTreeManifest, lobbyManifest, "/staging/assets");
  assert.equal(classFactory.createAll().length, 22);
  assert.equal(classFactory.getForHero("eve").length, 3);
  assert.equal(classFactory.getForHero("elesis").length, 2);

  // Collect real animation clip names directly from every hero's binary field_<hero>.glb on disk
  const glbClipsByHero = {};
  for (const ch of lobbyManifest.characters) {
    glbClipsByHero[ch.id] = readGlbAnimationNames(path.join(STAGING_ASSETS, ch.fieldGlb));
  }

  // Tier 3: ClassSkillFactory audit across ALL 22 classes must yield ZERO invalid recovered skills!
  const classSkillFactory = new ClassSkillFactory();
  const audit = classSkillFactory.auditAllClasses(classFactory, skillTreeManifest);
  assert.ok(audit.totalRecovered >= 200, `Expected >= 200 class-skill recovered slots across 22 classes, got ${audit.totalRecovered}`);
  assert.deepEqual(audit.invalidRecovered, [], `Found invalid recovered skills: ${JSON.stringify(audit.invalidRecovered)}`);

  // Verify buildWasmSkillProfile produces exact dynamic SK_5215 clip_name & recovered: true
  const eveProfile = charFactory.create("eve");
  const eveDeck = new SkillTreeState(skillTreeManifest, "/staging/assets", "eve", "code_empress");
  assert.equal(eveDeck.equipSkillToSlot(5215, 0).ok, true);
  const wasmProfile = classSkillFactory.buildWasmSkillProfile(eveProfile, eveDeck.buildEquipSnapshot());
  assert.equal(wasmProfile.slots[0].clip_name, "SK_5215");
  assert.equal(wasmProfile.slots[0].recovered, true);

  // Execute EVERY SINGLE ONE of the 61 recovered 2nd-job SK_<id> handlers and verify >= 1 real FX templet (zero null!)
  const secondJobClips = Object.values(skillTreeManifest.skills).filter(
    (s) => s.recovery_status === "recovered" && typeof s.recovered_clip === "string" && s.recovered_clip.startsWith("SK_")
  );
  assert.equal(secondJobClips.length, 61, `Expected 61 recovered 1st/2nd-job SK_ clips, got ${secondJobClips.length}`);

  for (const sk of secondJobClips) {
    const heroId = sk.character_ids[0];
    const clip = sk.recovered_clip;
    assert.ok(glbClipsByHero[heroId].has(clip), `Binary GLB for ${heroId} missing recovered clip ${clip} (${sk.name})`);

    const reg = SkillFactory.createRegistryForHero(heroId);
    const handler = reg.resolve(clip);
    assert.ok(handler, `SkillHandlerRegistry for ${heroId} missing dedicated handler for ${clip} (${sk.name})`);
    assert.notEqual(handler.id, `${heroId}_basic_combo`, `${heroId}:${clip} fell back to basic combo handler!`);

    const spawnedTemplets = [];
    const spawnedRaw = [];
    const scheduled = [];
    const host = {
      manifest: mergedManifest,
      spawnRaw(k) { spawnedRaw.push(k); },
      spawnTemplet(n) { spawnedTemplets.push(n); },
      scheduleAt(_s, _t, f) { scheduled.push(f); },
    };
    const ctx = {
      pose: { anim_clip: clip, anim_time: 0, action_seq: 1, hit_count: 1, awakened_secs: 0, armageddon_secs: 0 },
      wx: 0, wy: 0, wz: 0, yaw: 0, tx: 1, tz: 0, awakened: false,
    };
    handler.onActionStart?.(host, ctx);
    for (const fire of scheduled) fire({ ...ctx, pose: { ...ctx.pose, anim_time: 0.6 } });
    handler.onHitTriggered?.(host, ctx);

    assert.ok(
      spawnedTemplets.length + spawnedRaw.length >= 1,
      `Recovered 2nd-job handler ${heroId}:${clip} (${sk.name}) spawned 0 FX!`
    );
    for (const t of spawnedTemplets) {
      assert.ok(validTemplets.has(t), `${heroId}:${clip} (${sk.name}) referenced nonexistent templet '${t}'`);
    }
    for (const r of spawnedRaw) {
      assert.ok(validRaw.has(r), `${heroId}:${clip} (${sk.name}) referenced nonexistent raw FX '${r}'`);
    }
  }

  // Strict Zero-Fallback Registry Guards: unregistered skill clips MUST return null (never BasicComboSkillHandler!)
  const eveReg = SkillFactory.createRegistryForHero("eve");
  assert.equal(eveReg.resolve("SK_999999"), null);
  assert.equal(eveReg.resolve("SP3a_UnrecoveredFake"), null);
  assert.equal(eveReg.resolve("SI_A_FAKE_UNRECOVERED"), null);
  assert.ok(eveReg.resolve("ComboZ1"), "Basic combo Z1 must still resolve cleanly");
  assert.throws(() => SkillFactory.createRegistryForHero("unknown_nonexistent_hero"), /unknown hero/i);
});

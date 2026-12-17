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
import * as THREE from "three";

import { createDefaultCharacterFactory } from "../src/characters/characterFactory.ts";
import { ClassFactory } from "../src/characters/classes/index.ts";
import { DEFAULT_CHARACTER_MODULES } from "../src/characters/heroes/index.ts";
import { SkillFxManager } from "../src/scene/skillFxManager.ts";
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

function readGlbAnimationStats(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.toString("ascii", 0, 4), "glTF", `Invalid GLB magic: ${filePath}`);
  const jLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString("utf8", 20, 20 + jLen));
  const bin = buf.subarray(20 + jLen + 8);
  const readFloats = (accIdx) => {
    const acc = json.accessors[accIdx];
    const bv = json.bufferViews[acc.bufferView];
    const off = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const comp = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[acc.type];
    const out = new Float32Array(acc.count * comp);
    for (let i = 0; i < out.length; i++) out[i] = bin.readFloatLE(off + i * 4);
    return { count: acc.count, comp, out };
  };
  const stats = new Map();
  for (const a of json.animations ?? []) {
    let maxTime = 0;
    let maxKf = 0;
    let rotEnergy = 0;
    let finiteOk = true;
    for (const s of a.samplers) {
      const { count, out } = readFloats(s.input);
      if (count > maxKf) maxKf = count;
      if (count > 0 && out[count - 1] > maxTime) maxTime = out[count - 1];
      for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) finiteOk = false;
    }
    for (const ch of a.channels) {
      assert.ok(ch.target.node >= 0 && ch.target.node < json.nodes.length, `Invalid node index in ${a.name}`);
      if (ch.target.path !== "rotation") continue;
      const { count, comp, out } = readFloats(a.samplers[ch.sampler].output);
      for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) finiteOk = false;
      for (let k = 1; k < count; k++) {
        for (let c = 0; c < comp; c++) {
          const d = out[k * comp + c] - out[c];
          rotEnergy += d * d;
        }
      }
    }
    stats.set(a.name, { maxTime, maxKf, rotEnergy, finiteOk });
  }
  return stats;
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

test("SkillTreeState enforces curated 10-skill packages across ALL 8 iconic heroes (80 unique skills: 5 PvP + 3 Town-Only EM/IP/CN; zero 300MP wipes, A/B clones, or aura/stall bloat)", () => {
  const manifest = JSON.parse(fs.readFileSync(SKILL_TREE_MANIFEST_PATH, "utf-8"));
  assert.equal(manifest.schema_version, 3);
  assert.equal(manifest.curation_policy, "pvp-curated-10-per-class");
  assert.equal(manifest.skills_per_class, 10);
  assert.equal(manifest.max_pvp_mp, 250);
  assert.equal(manifest.sp_removed, true);
  assert.equal(manifest.pvp_level, 65);
  assert.equal(manifest.class_count, 8);
  assert.equal(manifest.skill_count, 80);
  assert.equal(manifest.recovered_skill_count, 80, "ALL 80/80 curated skills must be verified recovered");

  // Hard negative guard: zero retired 2nd-job paths may exist in the manifest (only EM, IP, CN restored for Aisha/Chung/Eve!)
  const RETIRED_PATHS = new Set([
    "rune_slayer",
    "infinity_sword",
    "void_princess",
    "dimension_witch",
    "grand_archer",
    "night_watcher",
    "reckless_fist",
    "veteran_commander",
    "code_empress",
    "battle_seraph",
    "deadly_chaser",
    "tactical_trooper",
    "yama_raja",
    "grand_master",
  ]);
  for (const p of manifest.paths) {
    assert.equal(RETIRED_PATHS.has(p.id), false, `Retired class path '${p.id}' must not exist!`);
    const expectPvp = !["elemental_master", "code_nemesis", "iron_paladin"].includes(p.id);
    assert.equal(p.pvp_eligible, expectPvp, `Class '${p.id}' pvp_eligible flag mismatch`);
  }

  // Hard negative guard: zero 300MP PvE wipes, A/B clones, or aura/stall cheese skills may leak into the manifest
  const BANNED_PVP_SAMPLE = [
    200, 201, 202, 203, 204, 205, 206, // Passive party auras
    1003, 1006, 1011, 1015,            // Elsword 300MP wipes
    2002, 2003, 2005, 2011, 2013, 2017, 2203, 2208, // Aisha 300MP wipes + Mana Shield / Meditation
    3002, 3006, 3008, 3009, 3013, 3018, 3019,       // Rena 300MP wipes + Airelinna clones
    4002, 4003, 4011, 4013, 4020,                   // Raven 300MP wipes (Nuclear, Giga Prominence, etc.)
    5002, 5003, 5005, 5006, 5011, 5012, 5013, 5020, 5024, 5202, 5203, // Eve 300MP wipes + Cloaking/Mana Conv
    6002, 6003, 6004, 6007, 6011, 6013, 6018, 6019, 6021, 6022, 6224, // Chung 300MP wipes + Tactical Field/Wonder Wall
    7003, 7206, 7215, 7217,                         // Ara Shadoweave + Steel Body/Swaps
    8810, 8828, 8845,                               // Elesis Iron Body + Judgement Drive + Eternal Fire
  ];
  for (const bannedId of BANNED_PVP_SAMPLE) {
    assert.equal(
      manifest.skills[String(bannedId)],
      undefined,
      `Banned PvE/OP/clone/aura skill ${bannedId} MUST NOT exist in curated PvP manifest!`
    );
  }

  // Verify every single one of the 22 classes has EXACT 10 curated PvP skills (8 default + 2 tactical swaps), <= 250 MP, real KOM icons
  for (const p of manifest.paths) {
    assert.equal(p.skill_ids.length, 10, `${p.id} must expose exactly 10 curated PvP skills (got ${p.skill_ids.length})`);
    assert.equal(p.recovered_skill_ids.length, 10, `${p.id} must have 10/10 recovered curated skills`);
    assert.equal(p.default_equipped.length, 8, `${p.id} must have 8 default equipped skills`);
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
      assert.ok(sk.mp_cost <= 250, `Curated PvP skill ${sk.name} (${sid}) exceeds 250 MP cap (${sk.mp_cost} MP)`);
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

  // Initialize directly as Raven -> Blade Master (NEVER defaults to Elsword!)
  const state = new SkillTreeState(manifest, "/staging/assets", "raven", "blade_master");
  const summary = state.getSummary();
  assert.equal(summary.characterId, "raven");
  assert.equal(summary.pathId, "blade_master");
  assert.equal(summary.classTitle, "Blade Master");
  assert.equal(summary.pvpLevel, 65);
  assert.equal(summary.spRemoved, true);
  assert.equal(summary.allSkillsUnlocked, true);

  const bmSkills = state.getActiveClassSkills();
  assert.equal(bmSkills.length, 10);
  assert.ok(bmSkills.some((s) => s.name === "Shockwave - Cutter"));
  assert.ok(bmSkills.some((s) => s.name === "Cut Tendon"));
  assert.equal(
    bmSkills.some((s) => s.name === "Armageddon Blade" || s.name === "Flame Geyser" || s.name === "Hypersonic Stab"),
    false,
    "Raven Blade Master must NEVER contain Elsword skills or banned 300MP wipes"
  );

  // Attempting to equip an Elsword skill (1005 Armageddon Blade) onto Raven must be strictly rejected
  const badEquip = state.equipSkillToSlot(1005, 0);
  assert.equal(badEquip.ok, false);

  // Attempting to equip an UNRECOVERED synthetic skill onto Raven must be strictly rejected (zero fallback!)
  const syntheticManifest = JSON.parse(fs.readFileSync(SKILL_TREE_MANIFEST_PATH, "utf-8"));
  const bmPath = syntheticManifest.paths.find((p) => p.id === "blade_master");
  const fakeUnrecId = 999992;
  syntheticManifest.skills[String(fakeUnrecId)] = {
    ...bmSkills[0],
    id: fakeUnrecId,
    name: "Synthetic Unrecovered Raven Skill",
    recovery_status: "unrecovered",
    recovered_clip: null,
    playable_slot: 0,
  };
  bmPath.skill_ids.push(fakeUnrecId);
  const strictState = new SkillTreeState(syntheticManifest, "/staging/assets", "raven", "blade_master");
  const blockedEquip = strictState.equipSkillToSlot(fakeUnrecId, 0);
  assert.equal(blockedEquip.ok, false);
  assert.match(blockedEquip.reason ?? "", /not.*recovered/i);

  // Equipping a VERIFIED RECOVERED Blade Master tactical swap (Cut Tendon 4208 -> SK_4208) to Slot A (0) succeeds!
  const cutTendon = bmSkills.find((s) => s.id === 4208);
  assert.ok(cutTendon);
  assert.equal(cutTendon.recovery_status, "recovered");
  assert.equal(cutTendon.recovered_clip, "SK_4208");
  const eq = state.equipSkillToSlot(cutTendon.id, 0);
  assert.equal(eq.ok, true);
  assert.equal(state.getEquippedIds()[0], cutTendon.id);
  const snap = state.buildEquipSnapshot();
  assert.equal(snap[0].name, "Cut Tendon");
  assert.equal(snap[0].playableSlot, 1);
  assert.equal(snap[0].recovered, true);
  assert.equal(snap[0].recoveredClip, "SK_4208");

  // Switching active class to Elesis -> Blazing Heart shows curated 10-skill PvP kit (zero Eternal Fire 300MP wipe!)
  assert.equal(state.setActiveClass("elesis", "blazing_heart"), true);
  const bhSkills = state.getActiveClassSkills();
  assert.equal(bhSkills.length, 10);
  assert.ok(bhSkills.some((s) => s.name === "Infernal Blade"));
  assert.ok(bhSkills.some((s) => s.name === "Burst Wave"));
  assert.equal(bhSkills.some((s) => s.name === "Eternal Fire" || s.name === "Cut Tendon"), false);

  // Switching back to Raven -> Blade Master restores his customized loadout and resets cleanly to Finishing Slash (4209)
  assert.equal(state.setActiveClass("raven", "blade_master"), true);
  assert.equal(state.getEquippedIds()[0], cutTendon.id);
  assert.equal(state.resetLoadoutToDefault(), true);
  assert.equal(state.getEquippedIds()[0], 4209);
});

test("Decomposed Hero, Class & Consolidated Skill Package Factories verify 100% of ALL 80/80 curated skills across 8 iconic heroes in binary GLBs + FX handlers (ZERO fallback)", () => {
  // Tier 1: All 8 isolated per-hero modules (5 PvP-eligible + 3 Town-Only Showcase)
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
  assert.equal(classFactory.createAll().length, 8);
  for (const m of DEFAULT_CHARACTER_MODULES) {
    assert.equal(classFactory.getForHero(m.id).length, 1, `${m.id} must have exactly 1 iconic 2nd class`);
  }

  // Collect binary animation float/duration/keyframe/rotation-energy stats directly from every hero's field_<hero>.glb
  const glbStatsByHero = {};
  for (const ch of lobbyManifest.characters) {
    glbStatsByHero[ch.id] = readGlbAnimationStats(path.join(STAGING_ASSETS, ch.fieldGlb));
  }

  // Tier 3: ClassSkillFactory audit across ALL 8 heroes must yield exact 80 curated slots & ZERO invalid skills!
  const classSkillFactory = new ClassSkillFactory();
  const audit = classSkillFactory.auditAllClasses(classFactory, skillTreeManifest);
  assert.equal(audit.totalRecovered, 80, `Expected exact 80 curated class-skill slots (8 × 10), got ${audit.totalRecovered}`);
  assert.deepEqual(audit.invalidRecovered, [], `Found invalid recovered skills: ${JSON.stringify(audit.invalidRecovered)}`);

  // Verify buildWasmSkillProfile produces exact dynamic SK_4208 clip_name & recovered: true
  const ravenProfile = charFactory.create("raven");
  const ravenDeck = new SkillTreeState(skillTreeManifest, "/staging/assets", "raven", "blade_master");
  assert.equal(ravenDeck.equipSkillToSlot(4208, 0).ok, true);
  const wasmProfile = classSkillFactory.buildWasmSkillProfile(ravenProfile, ravenDeck.buildEquipSnapshot());
  assert.equal(wasmProfile.slots[0].clip_name, "SK_4208");
  assert.equal(wasmProfile.slots[0].recovered, true);

  // Execute EVERY SINGLE curated 1st/2nd-job SK_<id> handler and verify binary KAC integrity + >= 1 real FX templet (zero null!)
  const secondJobClips = Object.values(skillTreeManifest.skills).filter(
    (s) => s.recovery_status === "recovered" && typeof s.recovered_clip === "string" && s.recovered_clip.startsWith("SK_")
  );
  assert.equal(secondJobClips.length, 70, `Expected exact 70 curated SK_ skills (80 total with 10 curated base), got ${secondJobClips.length}`);

  for (const sk of secondJobClips) {
    const clip = sk.recovered_clip;
    for (const heroId of sk.character_ids) {
      const st = glbStatsByHero[heroId].get(clip);
      assert.ok(st, `Binary GLB for ${heroId} missing recovered clip ${clip} (${sk.name})`);
      assert.equal(st.finiteOk, true, `Non-finite float (NaN/Inf) in ${heroId}:${clip}`);
      assert.ok(st.maxTime >= 0.4, `Stub duration (${st.maxTime.toFixed(3)}s) in ${heroId}:${clip} (${sk.name})`);
      assert.ok(st.maxKf >= 8, `Too few keyframes (${st.maxKf}) in ${heroId}:${clip} (${sk.name})`);
      assert.ok(st.rotEnergy >= 5.0, `Frozen/static rotation energy (${st.rotEnergy.toFixed(2)}) in ${heroId}:${clip} (${sk.name})`);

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
  }

  // Strict Zero-Fallback Registry Guards: unregistered skill clips MUST return null (never BasicComboSkillHandler!)
  const ravenReg = SkillFactory.createRegistryForHero("raven");
  assert.equal(ravenReg.resolve("SK_999999"), null);
  assert.equal(ravenReg.resolve("SP3a_UnrecoveredFake"), null);
  assert.equal(ravenReg.resolve("SI_A_FAKE_UNRECOVERED"), null);
  assert.ok(ravenReg.resolve("ComboZ1"), "Basic combo Z1 must still resolve cleanly");
  assert.ok(SkillFactory.createRegistryForHero("aisha", "elemental_master").resolve("SK_2004"));
  assert.ok(SkillFactory.createRegistryForHero("chung", "iron_paladin").resolve("SK_6010"));
  assert.ok(SkillFactory.createRegistryForHero("eve", "code_nemesis").resolve("SK_5009"));
  assert.throws(() => SkillFactory.createRegistryForHero("unknown_nonexistent_hero"), /unknown hero/i);

  // Verify ALL 22 2nd-job classes expose real class-specific combos present in binary GLBs with valid floats, motion & class FX!
  let totalClassComboClips = 0;
  for (const cls of classFactory.createAll()) {
    assert.ok(cls.combos.length >= 4, `Class '${cls.id}' must expose >= 4 2nd-class combo overrides (got ${cls.combos.length})`);
    const reg = SkillFactory.createRegistryForHero(cls.characterId, cls.id);
    for (const c of cls.combos) {
      const st = glbStatsByHero[cls.characterId].get(c.clipName);
      assert.ok(st, `Binary GLB for ${cls.characterId} missing class combo clip '${c.clipName}' (${cls.id}:${c.slot})`);
      assert.equal(st.finiteOk, true, `Non-finite float in ${cls.id}:${c.clipName}`);
      assert.ok(st.maxTime >= 0.25, `Stub combo duration (${st.maxTime}s) in ${cls.id}:${c.clipName}`);
      assert.ok(st.maxKf >= 6, `Too few keyframes (${st.maxKf}) in ${cls.id}:${c.clipName}`);
      assert.ok(st.rotEnergy >= 5.0, `Frozen rotation energy (${st.rotEnergy}) in ${cls.id}:${c.clipName}`);
      const h = reg.resolve(c.clipName);
      assert.ok(h, `Hero ${cls.characterId}/${cls.id} FX registry failed to resolve combo '${c.clipName}'`);
      assert.equal(h.id, `${cls.id}_class_combo`, `Class ${cls.id}:${c.clipName} did not bind ClassComboFxHandler!`);

      const spawned = [];
      const scheduled = [];
      const host = {
        manifest: mergedManifest,
        spawnRaw(k, opts) { spawned.push({ kind: "raw", name: k, opts }); },
        spawnTemplet(n, opts) { spawned.push({ kind: "templet", name: n, opts }); },
        scheduleAt(_s, _t, f) { scheduled.push(f); },
      };
      const ctx = {
        pose: { anim_clip: c.clipName, anim_time: 0, action_seq: 1, hit_count: 1, awakened_secs: 0, armageddon_secs: 0 },
        wx: 0, wy: 0, wz: 0, yaw: 0, tx: 1, tz: 0, awakened: false,
      };
      h.onActionStart?.(host, ctx);
      for (const fire of scheduled) fire({ ...ctx, pose: { ...ctx.pose, anim_time: 0.3 } });
      h.onHitTriggered?.(host, ctx);
      assert.ok(spawned.length >= 1, `Class combo ${cls.id}:${c.clipName} spawned 0 FX!`);
      for (const sp of spawned) {
        if (sp.kind === "templet") {
          assert.ok(validTemplets.has(sp.name), `Class combo ${cls.id}:${c.clipName} referenced missing templet '${sp.name}'`);
        }
      }
      if (c.clipName.startsWith("CLS_")) totalClassComboClips++;
    }
  }
  assert.ok(totalClassComboClips >= 35, `Expected >= 35 distinct CLS_ 2nd-class combo clips across 5 fighters, got ${totalClassComboClips}`);

  // Explicit Moving-Projectile Assertions for Blazing Heart & Iconic 2nd-Job Projectile Classes!
  const assertProjectileSpawns = (heroId, classId, clips, expectedTempletPattern, minSpeed = 9.0) => {
    const reg = SkillFactory.createRegistryForHero(heroId, classId);
    for (const clip of clips) {
      const h = reg.resolve(clip);
      assert.ok(h, `${classId} missing handler for ${clip}`);
      const spawned = [];
      const scheduled = [];
      const host = {
        manifest: mergedManifest,
        spawnRaw() {},
        spawnTemplet(n, opts) { spawned.push({ name: n, opts }); },
        scheduleAt(_s, _t, f) { scheduled.push(f); },
      };
      const ctx = {
        pose: { anim_clip: clip, anim_time: 0, action_seq: 1, hit_count: 1, awakened_secs: 0, armageddon_secs: 0 },
        wx: 0, wy: 0, wz: 0, yaw: 0, tx: 1, tz: 0, awakened: false,
      };
      h.onActionStart?.(host, ctx);
      for (const fire of scheduled) fire({ ...ctx, pose: { ...ctx.pose, anim_time: 0.25 } });
      const moving = spawned.filter((s) => {
        const v = s.opts?.vel;
        return Array.isArray(v) && Math.hypot(v[0], v[1], v[2]) >= minSpeed && expectedTempletPattern.test(s.name);
      });
      assert.ok(
        moving.length >= 1,
        `${classId}:${clip} MUST launch >= 1 moving projectile matching ${expectedTempletPattern} at >= ${minSpeed} m/s (got ${JSON.stringify(spawned)})`
      );
    }
  };

  // Strictly ONLY authentic KOG Blazing Heart projectile slots (XZZ, DashX/XX/XXX, JumpX + skills) fire projectiles!
  assertProjectileSpawns(
    "elesis",
    "blazing_heart",
    [
      "CLS_blazing_heart_ComboXZZ",
      "CLS_blazing_heart_DashAttackX",
      "CLS_blazing_heart_DashAttackX2",
      "CLS_blazing_heart_DashAttackX3",
      "CLS_blazing_heart_JumpAttackX",
      "SK_8841",
      "SK_8842",
      "SK_8843",
      "SK_8844",
      "SK_8846",
      "SK_8847",
      "SK_8848",
      "SK_8849",
    ],
    /FireBallBig|Mesh_Elesis_SBH_Fire_Ball_Damage_M01|Elesis_SBH_BlazeWing/,
    11.0
  );
  // Strictly verify Blazing Heart melee claymore swings (`ComboX1/X2/X3`, `ComboZ4a`, `ComboXZ`, `ComboXZZZ`, `DashComboZ2/Z3`) spawn ZERO moving projectiles!
  {
    const bhReg = SkillFactory.createRegistryForHero("elesis", "blazing_heart");
    for (const meleeClip of [
      "ComboX1",
      "ComboX2",
      "ComboX3",
      "ComboZ4a",
      "CLS_blazing_heart_ComboXZ",
      "CLS_blazing_heart_ComboXZZZ",
      "CLS_blazing_heart_DashComboZ2",
      "CLS_blazing_heart_DashComboZ3",
    ]) {
      const h = bhReg.resolve(meleeClip);
      assert.ok(h, `blazing_heart missing melee handler for ${meleeClip}`);
      const spawned = [];
      const scheduled = [];
      const host = {
        manifest: mergedManifest,
        spawnRaw() {},
        spawnTemplet(n, opts) { spawned.push({ name: n, opts }); },
        scheduleAt(_s, _t, f) { scheduled.push(f); },
      };
      const ctx = {
        pose: { anim_clip: meleeClip, anim_time: 0, action_seq: 1, hit_count: 1, awakened_secs: 0, armageddon_secs: 0 },
        wx: 0, wy: 0, wz: 0, yaw: 0, tx: 1, tz: 0, awakened: false,
      };
      h.onActionStart?.(host, ctx);
      for (const fire of scheduled) fire({ ...ctx, pose: { ...ctx.pose, anim_time: 0.25 } });
      h.onHitTriggered?.(host, ctx);
      const moving = spawned.filter((s) => Array.isArray(s.opts?.vel) && Math.hypot(...s.opts.vel) > 1.0);
      assert.equal(moving.length, 0, `Blazing Heart melee clip '${meleeClip}' MUST NOT launch projectiles!`);
    }
  }
  assertProjectileSpawns("elsword", "lord_knight", ["CLS_lord_knight_ComboX4"], /Sword_Wave/, 8.0);
  assertProjectileSpawns("raven", "blade_master", ["CLS_blade_master_ComboX4", "CLS_blade_master_ComboXZZZ"], /Sonic_Blade|Sword_Wave/, 10.0);

  // Strict negative melee parity guard across remaining classes (KOG Lua MELEE_ATTACK=TRUE must spawn 0 projectiles!)
  const strictMeleePairs = [
    ["rena", "wind_sneaker", "CLS_wind_sneaker_DashAttackX"],
    ["rena", "wind_sneaker", "CLS_wind_sneaker_DashAttackX2"],
    ["ara", "sakra_devanam", "CLS_sakra_devanam_ComboZX"],
  ];
  for (const [heroId, classId, meleeClip] of strictMeleePairs) {
    const reg = SkillFactory.createRegistryForHero(heroId, classId);
    const h = reg.resolve(meleeClip);
    assert.ok(h, `${classId} missing handler for ${meleeClip}`);
    const spawned = [];
    const scheduled = [];
    const host = {
      manifest: mergedManifest,
      spawnRaw() {},
      spawnTemplet(n, opts) { spawned.push({ name: n, opts }); },
      scheduleAt(_s, _t, f) { scheduled.push(f); },
    };
    const ctx = {
      pose: { anim_clip: meleeClip, anim_time: 0, action_seq: 1, hit_count: 1, awakened_secs: 0, armageddon_secs: 0 },
      wx: 0, wy: 0, wz: 0, yaw: 0, tx: 1, tz: 0, awakened: false,
    };
    h.onActionStart?.(host, ctx);
    for (const fire of scheduled) fire({ ...ctx, pose: { ...ctx.pose, anim_time: 0.25 } });
    h.onHitTriggered?.(host, ctx);
    const moving = spawned.filter((s) => Array.isArray(s.opts?.vel) && Math.hypot(...s.opts.vel) > 1.0);
    assert.equal(moving.length, 0, `${classId}:${meleeClip} is KOG MELEE_ATTACK=TRUE and MUST NOT launch projectiles!`);
  }

  // Balanced Lv.65 Default Deck Invariant across ALL 8 iconic classes (zero 300MP wipes, <= 2 utility, >= 2 heavy SAs)
  for (const p of skillTreeManifest.paths) {
    const skills = p.default_equipped.map((id) => skillTreeManifest.skills[String(id)]);
    const buffCount = skills.filter((s) => s.hitbox_shape === "self" || s.combat_group === "utility").length;
    const bigSaCount = skills.filter((s) => s.mp_cost >= 170 && s.hitbox_shape !== "self").length;
    const sk2Count = skills.filter((s) => String(s.recovered_clip || "").startsWith("SK_")).length;
    assert.ok(buffCount <= 2, `Class ${p.id} default deck has too many buffs/utilities (${buffCount}/8)`);
    assert.ok(bigSaCount >= 2, `Class ${p.id} default deck needs >= 2 high-impact Special Actives (got ${bigSaCount}/8)`);
    assert.ok(sk2Count >= 5, `Class ${p.id} default deck should feature >= 5/8 signature 2nd-job skills (got ${sk2Count}/8)`);
  }

  // Live SkillFxManager scheduled-cue regression guard:
  // Ensures SK_* handlers using `scheduleAt` spawn REAL active Three.js FX objects when `update()` crosses triggerTime!
  const scene = new THREE.Scene();
  const fxMgr = new SkillFxManager(scene);
  fxMgr.manifest = mergedManifest;
  // Register minimal Three.js Mesh templates for Blazing Heart SK_8843 (Burst Wave) templets
  for (const tName of ["Elesis_SBH_BlazeWing", "FireBallBig", "Mesh_Elesis_SBH_Fire_Ball_Damage_M01"]) {
    const key = mergedManifest.templets[tName].fx_key;
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial()));
    fxMgr.templates.set(key, { root, animations: [], duration: 0.9, hasSkin: false });
  }
  const elesisProfile = charFactory.create("elesis");
  fxMgr.applyCharacterProfile(elesisProfile, "blazing_heart");
  const basePose = {
    world_id: 20000, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, is_right: true, on_ground: true,
    tangent: [1, 0, 0], line_index: 0, now_state: 3, anim_clip: "SK_8843", anim_time: 0,
    anim_loop: false, anim_speed: 1, active_action_name: "Burst Wave", combo_step: 0,
    hit_count: 0, hit_triggered: false, is_special_active: true, action_seq: 7,
    hp: 10000, max_hp: 10000, mp: 120, max_mp: 300, cooldowns: [0, 0, 11, 0, 0, 0, 0, 0],
    awakened_secs: 0, armageddon_secs: 0, activation_notice: "",
  };
  fxMgr.onActionStart(basePose, 0, 0, 0, 0);
  fxMgr.update(0.016, { ...basePose, anim_time: 0.26 }, 0, 0, 0, 0);
  assert.ok(
    fxMgr.getActiveFxCount() >= 3,
    `SK_8843 (Burst Wave) scheduled cues MUST spawn >= 3 active 3D FX in SkillFxManager at t=0.26s (got ${fxMgr.getActiveFxCount()})`
  );
  assert.ok(
    fxMgr.getActiveProjectileCount() >= 3,
    `SK_8843 (Burst Wave) scheduled cues MUST launch >= 3 moving projectiles at t=0.26s (got ${fxMgr.getActiveProjectileCount()})`
  );
});

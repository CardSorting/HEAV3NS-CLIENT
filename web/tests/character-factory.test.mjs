/**
 * Automated unit tests for the Modular Character Factory (`web/src/characters/`)
 * and Pure Lua `SOUND_PLAY` Multi-Hero Audio Invariants (`SkillAudioPlayer`):
 *   1. All 8 El Search Party modules registered with distinct archetypes & capabilities
 *   2. Custom 9th hero registration without modifying renderer/HUD/audio
 *   3. STRICT AUDIO INVARIANTS across all 8 heroes × 23 combat/skill clips:
 *      - Zero named skill voicelines ever leak onto standard Z/X/Dash/Jump attacks
 *      - Zero voice spam on pure-weapon Z1/Z2 openers (Elsword, Elesis, Aisha, Rena, Raven, Eve, Chung)
 *      - Zero cross-hero voice leakage (every voice OGG belongs strictly to its own hero!)
 *      - Every extracted OGG exists on disk, and SkillAudioPlayer fires cues ONCE at exact Lua timestamps
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { SkillAudioPlayer } from "../src/audio/skillAudio.ts";
import {
  CharacterFactory,
  createDefaultCharacterFactory,
} from "../src/characters/characterFactory.ts";
import {
  getCharacterPvpRestrictionReason,
  isCharacterCombatEnabled,
  isCharacterPvpEligible,
} from "../src/characters/heroes/index.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STAGING_ASSETS = path.resolve(__dirname, "../../staging/assets");
const MANIFEST_PATH = path.join(STAGING_ASSETS, "lobby_manifest.json");

function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
}

const HERO_VOICE_PREFIXES = {
  elsword: ["elswordvoice_", "elswordpvoice_"],
  aisha: ["armevoice_", "aishavoice_", "sound_arme_"],
  rena: ["lenavoice_"],
  raven: ["ravenvoice_"],
  eve: ["evevoice_"],
  chung: ["chungvoice_"],
  ara: ["aravoice_"],
  elesis: ["elesisvoice_"],
};

const BASIC_ATTACK_CLIPS = [
  "ComboZ1",
  "ComboZ2",
  "ComboZ3",
  "ComboZ4",
  "ComboZ4a",
  "ComboX1",
  "ComboX2",
  "ComboX3",
  "ComboX3a",
  "DashComboZ1",
  "DashComboZ2",
  "DashAttackX",
  "JumpAttackZ",
  "JumpAttackX",
];

const PURE_WEAPON_Z1_Z2_HEROES = ["elsword", "aisha", "rena", "raven", "eve", "chung", "elesis"];

test("CharacterFactory registers all 8 hero modules (5 PvP + 3 Town-Only) and enforces canonical PvP eligibility", () => {
  const factory = createDefaultCharacterFactory();
  assert.deepEqual(factory.getRegisteredIds(), [
    "elsword",
    "aisha",
    "rena",
    "raven",
    "eve",
    "chung",
    "ara",
    "elesis",
  ]);

  factory.loadManifest(loadManifest(), "/staging/assets");
  const profiles = factory.createAll();
  assert.equal(profiles.length, 8);

  // Verify PvP & Combat eligibility contract: 5 full PvP fighters, 3 Visual-Only (Aisha/EM, Eve/CN, Chung/IP)
  for (const [heroId, clsId] of [
    ["elsword", "lord_knight"],
    ["rena", "wind_sneaker"],
    ["raven", "blade_master"],
    ["ara", "sakra_devanam"],
    ["elesis", "blazing_heart"],
  ]) {
    assert.equal(isCharacterCombatEnabled(heroId, clsId), true, `${heroId}/${clsId} must have combat enabled`);
    assert.equal(isCharacterPvpEligible(heroId, clsId), true, `${heroId}/${clsId} must be PvP eligible`);
    assert.equal(getCharacterPvpRestrictionReason(heroId, clsId), null);
    assert.equal(factory.create(heroId).capabilities.combatEnabled, true);
    assert.equal(factory.create(heroId).capabilities.pvpEligible, true);
  }
  for (const [heroId, clsId] of [
    ["aisha", "elemental_master"],
    ["eve", "code_nemesis"],
    ["chung", "iron_paladin"],
  ]) {
    assert.equal(isCharacterCombatEnabled(heroId, clsId), false, `${heroId}/${clsId} must disable Z/X & skills (visuals only)`);
    assert.equal(isCharacterPvpEligible(heroId, clsId), false, `${heroId}/${clsId} must be blocked from PvP`);
    assert.ok(getCharacterPvpRestrictionReason(heroId, clsId), `${heroId}/${clsId} must provide restriction reason`);
    const prof = factory.create(heroId);
    assert.equal(prof.capabilities.playableInField, true, `${heroId} must remain playable in Town/Free-Roam for visuals`);
    assert.equal(prof.capabilities.combatEnabled, false);
    assert.equal(prof.capabilities.pvpEligible, false);
    assert.ok(prof.capabilities.pvpRestrictionReason);
  }

  const elsword = factory.create("elsword");
  assert.equal(elsword.archetype, "swordsman");
  assert.equal(elsword.fx.mode, "elsword-kog-registry");
  assert.equal(elsword.capabilities.supportsGearManifestSwap, true);
  assert.equal(elsword.capabilities.supportsArmageddonBuff, true);
  assert.equal(elsword.meshes.portraitUrl, "/staging/assets/ui/portrait_elsword.png");

  const elesis = factory.create("elesis");
  assert.equal(elesis.archetype, "claymore-knight");
  assert.equal(elesis.fx.mode, "kog-skill-registry");
  assert.equal(elesis.capabilities.supportsGearManifestSwap, true);
  assert.equal(elesis.capabilities.supportsArmageddonBuff, false);
  assert.equal(elesis.meshes.fieldGlbUrl, "/staging/assets/lobby/field_elesis.glb");
  assert.equal(elesis.meshes.cutinUrl, "/staging/assets/lobby/cutin_elesis.png");
  assert.equal(elesis.skills.slots.length, 8);
  assert.equal(elesis.skills.equippedSlots.length, 8);
  assert.equal(elesis.skills.clipToDisplayName["SP2a_FlameGeyser"], "Wild Shock");
  assert.equal(elesis.skills.equippedSlots[2].iconUrl, "/staging/assets/lobby/skills/elesis_slot3.png");

  // ALL 8 heroes now support 3D Cash Shop costume & weapon mesh swaps!
  for (const prof of profiles) {
    assert.equal(prof.capabilities.supportsGearManifestSwap, true, `${prof.id} must support 3D gear manifest swaps`);
  }

  const rena = factory.create("rena");
  assert.equal(rena.fx.weaponAttachBone, "Dummy2_Lhand");
  const ara = factory.create("ara");
  assert.equal(ara.fx.weaponAttachBone, "Dummy3_Weapon");

  assert.strictEqual(factory.create("elesis"), elesis);
  assert.throws(() => factory.create("unknown_hero"), /no manifest template/i);
});

test("CharacterFactory supports registering a 9th hero module without touching runtime subsystems", () => {
  const manifest = loadManifest();
  const addTemplate = {
    ...manifest.characters[0],
    id: "add",
    unitClass: 9,
    unitClassKey: "UC_ADD_TRACER",
    name: "Add",
    title: "Tracer",
    weaponLabel: "Nasod Dynamo",
    accent: "#8b5cf6",
    fieldGlb: "lobby/field_elsword.glb",
  };
  const customFactory = new CharacterFactory(false);
  customFactory.registerModule({
    id: "add",
    archetype: "nasod",
    defaultClassTitle: "Tracer",
    weaponAttachBone: "Dummy1_Rhand",
    fxMode: "hero-accent-burst",
    supportsGearManifestSwap: false,
    supportsSkillTreeCustomEquip: false,
    supportsArmageddonBuff: false,
    hasCustomCutinByClip: false,
  });
  customFactory.loadManifest({ ...manifest, characters: [addTemplate] }, "/staging/assets");

  const add = customFactory.create("add");
  assert.equal(add.id, "add");
  assert.equal(add.archetype, "nasod");
  assert.equal(add.fx.accentHex, "#8b5cf6");
});

test("STRICT AUDIO INVARIANTS: zero skill voicelines on Z/X attacks, zero cross-hero voice leakage, all OGGs on disk", () => {
  const manifest = loadManifest();
  const factory = createDefaultCharacterFactory().loadManifest(manifest, "/staging/assets");

  for (const profile of factory.createAll()) {
    const allowedPrefixes = HERO_VOICE_PREFIXES[profile.id];
    assert.ok(allowedPrefixes, `Missing voice prefix spec for ${profile.id}`);

    // 1. Every single OGG in every clip timeline must exist on disk & voice cues must belong strictly to THIS hero
    for (const [clipName, cues] of Object.entries(profile.voices.timelines)) {
      for (const cue of cues) {
        const rel = cue.url.replace(/^\/staging\/assets\//, "");
        assert.equal(
          fs.existsSync(path.join(STAGING_ASSETS, rel)),
          true,
          `${profile.id}::${clipName} missing audio file ${rel}`
        );
        if (cue.isVoice) {
          const lo = cue.ogg.toLowerCase();
          assert.equal(
            allowedPrefixes.some((p) => lo.startsWith(p)),
            true,
            `Cross-hero voice leak: ${profile.id}::${clipName} referenced '${cue.ogg}'`
          );
        }
      }
    }

    // 2. Basic Z/X/Dash/Jump attacks MUST NEVER contain named skill voicelines — ONLY short grunts/shouts/reload
    for (const atkClip of BASIC_ATTACK_CLIPS) {
      const cues = profile.voices.timelines[atkClip] ?? [];
      for (const cue of cues) {
        if (cue.isVoice) {
          const lo = cue.ogg.toLowerCase();
          assert.equal(
            lo.includes("shout") || lo.includes("reload"),
            true,
            `Forbidden skill voiceline '${cue.ogg}' on basic attack ${profile.id}::${atkClip}`
          );
        }
      }
    }

    // 3. Pure-weapon Z1/Z2 openers must have ZERO voice cues (authentic KOG Lua behavior)
    if (PURE_WEAPON_Z1_Z2_HEROES.includes(profile.id)) {
      for (const opener of ["ComboZ1", "ComboZ2"]) {
        const voiceCues = (profile.voices.timelines[opener] ?? []).filter((c) => c.isVoice);
        assert.equal(
          voiceCues.length,
          0,
          `${profile.id}::${opener} must have 0 voice cues (got ${voiceCues.map((c) => c.ogg).join(", ")})`
        );
      }
    }

    // 4. BoostPower (Awakening) must have ZERO misplaced voice cues
    const awakeVoices = (profile.voices.timelines["BoostPower"] ?? []).filter((c) => c.isVoice);
    assert.equal(awakeVoices.length, 0, `${profile.id}::BoostPower must not play misplaced speech`);
  }
});

test("SkillAudioPlayer fires exact Lua SOUND_PLAY cues ONCE at exact timestamps (zero double-play)", () => {
  const factory = createDefaultCharacterFactory().loadManifest(loadManifest(), "/staging/assets");
  const audio = new SkillAudioPlayer();
  audio.muted = true; // Record fired events without attempting headless WebAudio playback

  // Elesis Z1: ONLY Slash.ogg at 0.10s, zero voice
  audio.setActiveCharacterProfile(factory.create("elesis"));
  audio.clearRecentEvents();
  audio.update({ anim_loop: false, action_seq: 1, anim_clip: "ComboZ1", anim_time: 0.05 });
  assert.equal(audio.getRecentEvents().length, 0);
  audio.update({ anim_loop: false, action_seq: 1, anim_clip: "ComboZ1", anim_time: 0.12 });
  assert.deepEqual(
    audio.getRecentEvents().map((e) => [e.ogg, e.isVoice]),
    [["Slash.ogg", false]]
  );
  // Calling update again on same action_seq must NOT double-fire
  audio.update({ anim_loop: false, action_seq: 1, anim_clip: "ComboZ1", anim_time: 0.25 });
  assert.equal(audio.getRecentEvents().length, 1);

  // Elesis Wild Shock (SP2a_FlameGeyser): Energy.ogg (0.06s) -> ElesisVoice_WildShock.ogg (0.15s) -> Slash2.ogg (0.55s)
  audio.clearRecentEvents();
  audio.update({ anim_loop: false, action_seq: 2, anim_clip: "SP2a_FlameGeyser", anim_time: 0.08 });
  audio.update({ anim_loop: false, action_seq: 2, anim_clip: "SP2a_FlameGeyser", anim_time: 0.20 });
  audio.update({ anim_loop: false, action_seq: 2, anim_clip: "SP2a_FlameGeyser", anim_time: 0.60 });
  assert.deepEqual(
    audio.getRecentEvents().map((e) => [e.ogg, e.isVoice]),
    [
      ["Energy.ogg", false],
      ["ElesisVoice_WildShock.ogg", true],
      ["Slash2.ogg", false],
    ]
  );
});

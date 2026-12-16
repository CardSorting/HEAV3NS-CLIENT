/**
 * Automated unit tests for the Modular Character Factory (`web/src/characters/`):
 *   1. All 8 El Search Party modules registered with distinct archetypes & capabilities
 *   2. Hydrated `CharacterRuntimeProfile` for all 8 heroes (meshes, field GLBs, 8 skills,
 *      KOM icons, KOM voicelines, FX mode, capabilities)
 *   3. Custom hero module registration (extensibility without modifying renderer/HUD/audio)
 *   4. `SkillAudioPlayer` driven strictly by `CharacterRuntimeProfile.voices`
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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.resolve(__dirname, "../../staging/assets/lobby_manifest.json");

function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
}

test("CharacterFactory registers all 8 hero modules and hydrates complete CharacterRuntimeProfiles", () => {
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

  // Elsword profile declares KOG registry FX, Elsword audio timeline, and GearManifest swap
  const elsword = factory.create("elsword");
  assert.equal(elsword.archetype, "swordsman");
  assert.equal(elsword.fx.mode, "elsword-kog-registry");
  assert.equal(elsword.voices.useElswordTimeline, true);
  assert.equal(elsword.capabilities.supportsGearManifestSwap, true);
  assert.equal(elsword.capabilities.supportsArmageddonBuff, true);
  assert.equal(elsword.meshes.portraitUrl, "/staging/assets/ui/portrait_elsword.png");

  // Elesis & Aisha profiles declare hero-accent FX, isolated voice banks, and own KOM assets
  const elesis = factory.create("elesis");
  assert.equal(elesis.archetype, "claymore-knight");
  assert.equal(elesis.fx.mode, "hero-accent-burst");
  assert.equal(elesis.voices.useElswordTimeline, false);
  assert.equal(elesis.capabilities.supportsGearManifestSwap, false);
  assert.equal(elesis.capabilities.supportsArmageddonBuff, false);
  assert.equal(elesis.meshes.fieldGlbUrl, "/staging/assets/lobby/field_elesis.glb");
  assert.equal(elesis.meshes.cutinUrl, "/staging/assets/lobby/cutin_elesis.png");
  assert.equal(elesis.skills.slots.length, 8);
  assert.equal(elesis.skills.equippedSlots.length, 8);
  assert.equal(elesis.skills.clipToDisplayName["SP2a_FlameGeyser"], "Wild Shock");
  assert.equal(elesis.skills.equippedSlots[2].iconUrl, "/staging/assets/lobby/skills/elesis_slot3.png");

  const aisha = factory.create("aisha");
  assert.equal(aisha.archetype, "mage");
  assert.equal(aisha.skills.clipToDisplayName["SP1a_MegaSlash"], "Chain Fireball");
  assert.equal(aisha.meshes.cutinUrl, "/staging/assets/lobby/cutin_aisha.png");

  // Rena uses left-hand weapon bone (`Dummy1_Lhand`) for her longbow
  const rena = factory.create("rena");
  assert.equal(rena.fx.weaponAttachBone, "Dummy1_Lhand");

  // Cached object identity on repeated create()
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
    fieldGlb: "lobby/field_eve.glb",
  };
  const customFactory = new CharacterFactory(false);
  customFactory.registerModule({
    id: "add",
    archetype: "nasod",
    defaultClassTitle: "Tracer",
    weaponAttachBone: "Dummy1_Rhand",
    fxMode: "hero-accent-burst",
    useElswordAudioTimeline: false,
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
  assert.equal(add.voices.useElswordTimeline, false);
});

test("SkillAudioPlayer resolves hero-specific KOM voicelines strictly from CharacterRuntimeProfile", () => {
  const factory = createDefaultCharacterFactory().loadManifest(loadManifest(), "/staging/assets");
  const audio = new SkillAudioPlayer();

  const elesis = factory.create("elesis");
  audio.setActiveCharacterProfile(elesis);
  assert.equal(audio.getActiveCharacterId(), "elesis");
  assert.equal(
    audio.resolveVoiceUrlForClip("SP2a_FlameGeyser"),
    "/staging/assets/lobby/audio/elesis_slot3.ogg"
  );
  assert.equal(
    audio.resolveVoiceUrlForClip("BoostPower"),
    "/staging/assets/lobby/audio/elesis_awake.ogg"
  );

  const aisha = factory.create("aisha");
  audio.setActiveCharacterProfile(aisha);
  assert.equal(audio.getActiveCharacterId(), "aisha");
  assert.equal(
    audio.resolveVoiceUrlForClip("SP1a_MegaSlash"),
    "/staging/assets/lobby/audio/aisha_slot1.ogg"
  );
  assert.match(audio.resolveVoiceUrlForClip("ComboZ1") ?? "", /\/lobby\/audio\/aisha_atk\d\.ogg$/);
});

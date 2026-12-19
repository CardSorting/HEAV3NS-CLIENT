/**
 * Automated tests for Original Elsword Character Select & Create Lobby:
 *   1. Extracted KOM lobby manifest & 8/8 real 3D GLB + backdrop + button sprite custody
 *   2. Nickname validation rules (length, characters, case-insensitive duplicates)
 *   3. LobbyState transitions (starter seed, create, select, delete, 6-slot cap, auto-route)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  LobbyState,
  MAX_CHARACTER_SLOTS,
  PVP_START_LEVEL,
  validateNickname,
} from "../src/lobby/lobbyState.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STAGING_ASSETS = path.resolve(__dirname, "../../staging/assets");
const MANIFEST_PATH = path.join(STAGING_ASSETS, "lobby_manifest.json");

function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
}

test("KOM lobby_manifest.json has all 8 iconic heroes (5 PvP + 3 Town-Only: Aisha/EM, Eve/CN, Chung/IP) with real GLB & sprites on disk", () => {
  assert.equal(fs.existsSync(MANIFEST_PATH), true, "lobby_manifest.json must exist in staging/assets");
  const manifest = loadManifest();
  assert.equal(manifest.character_count, 8);
  assert.equal(manifest.characters.length, 8);

  const expectedIds = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"];
  assert.deepEqual(
    manifest.characters.map((c) => c.id),
    expectedIds
  );

  for (const c of manifest.characters) {
    assert.ok(c.lobbyGlb, `${c.id} must have lobbyGlb`);
    assert.ok(c.fieldGlb, `${c.id} must have playable fieldGlb`);
    assert.equal(c.playableInField, true, `${c.id} must be playableInField`);
    assert.ok(c.cutinImage, `${c.id} must have cutinImage`);
    assert.ok(c.bgImage, `${c.id} must have bgImage`);
    assert.ok(c.buttonImage, `${c.id} must have buttonImage`);
    assert.ok(c.waitClip, `${c.id} must have waitClip`);
    assert.ok(c.readyClip, `${c.id} must have readyClip`);
    assert.ok(c.bones >= 60, `${c.id} skeleton should have >= 60 bones (got ${c.bones})`);

    const glbFile = path.join(STAGING_ASSETS, c.lobbyGlb);
    const fieldGlbFile = path.join(STAGING_ASSETS, c.fieldGlb);
    const cutinFile = path.join(STAGING_ASSETS, c.cutinImage);
    const bgFile = path.join(STAGING_ASSETS, c.bgImage);
    const btnFile = path.join(STAGING_ASSETS, c.buttonImage);
    assert.equal(fs.existsSync(glbFile), true, `Missing lobby GLB ${glbFile}`);
    assert.equal(fs.existsSync(fieldGlbFile), true, `Missing playable field GLB ${fieldGlbFile}`);
    assert.equal(fs.existsSync(cutinFile), true, `Missing Cut-In sprite ${cutinFile}`);
    assert.equal(fs.existsSync(bgFile), true, `Missing bg ${bgFile}`);
    assert.equal(fs.existsSync(btnFile), true, `Missing btn ${btnFile}`);
    assert.ok(fs.statSync(glbFile).size > 200_000, `${c.id} lobby GLB must contain real mesh+motion data`);
    assert.ok(fs.statSync(fieldGlbFile).size > 1_000_000, `${c.id} field GLB must contain full field+combat clips`);

    // Verify all 8 authentic per-hero skills, KOM icons, Lua audio timelines, and combatMeta
    assert.equal(c.skills?.length, 8, `${c.id} must define all 8 hero skills`);
    assert.ok(c.combatMeta && fs.existsSync(path.join(STAGING_ASSETS, c.combatMeta)), `${c.id} must have combatMeta JSON`);
    assert.ok(c.audioTimelines && Object.keys(c.audioTimelines).length >= 18, `${c.id} must have extracted Lua audioTimelines`);
    for (const sk of c.skills) {
      assert.ok(sk.icon && fs.existsSync(path.join(STAGING_ASSETS, sk.icon)), `${c.id} slot ${sk.slot} missing KOM icon`);
      assert.ok(sk.voice && fs.existsSync(path.join(STAGING_ASSETS, sk.voice)), `${c.id} slot ${sk.slot} missing KOM voice .ogg`);
    }

    // Verify available 2nd-job classes with authentic KOM 2nd-job cut-ins & Show-Don't-Tell pedagogy data
    assert.ok(Array.isArray(c.secondClasses) && c.secondClasses.length >= 1, `${c.id} must define >= 1 second class`);
    for (const sc of c.secondClasses) {
      assert.ok(sc.unitClass >= 100, `${sc.id} must use a 2nd-job UNIT_CLASS >= 100`);
      assert.ok(sc.cutinImage && fs.existsSync(path.join(STAGING_ASSETS, sc.cutinImage)), `${sc.id} missing 2nd-job cutin PNG`);
      assert.equal(sc.rangeZones?.length, 3, `${sc.id} must have [close, mid, long] rangeZones`);
      assert.equal(sc.gameplanLoop?.length, 3, `${sc.id} must have 3-step visual gameplanLoop`);
      assert.equal(sc.kitPreview?.length, 3, `${sc.id} must have 3 interactive kitPreview icons`);
    }
  }

  const totalSecondClasses = manifest.characters.reduce((acc, c) => acc + c.secondClasses.length, 0);
  assert.equal(totalSecondClasses, 8, "All 8 iconic classes (LK, EM, WS, BM, CN, IP, SD, BH) must be present in lobby_manifest.json");
  for (const c of manifest.characters) {
    assert.equal(c.secondClasses.length, 1, `${c.id} must expose exactly 1 iconic 2nd class`);
    const expectPvp = !["aisha", "eve", "chung"].includes(c.id);
    assert.equal(c.pvpEligible, expectPvp, `${c.id} lobby_manifest pvpEligible mismatch`);
    assert.equal(c.secondClasses[0].pvpEligible, expectPvp, `${c.secondClasses[0].id} pvpEligible mismatch`);
  }
});

test("validateNickname enforces 2-12 char alphanumeric/underscore/hyphen & duplicate rules", () => {
  const existing = [{ nickname: "Elsword" }];

  assert.equal(validateNickname("A", existing).ok, false);
  assert.equal(validateNickname("TooLongNickname123", existing).ok, false);
  assert.equal(validateNickname("Bad Name", existing).ok, false);
  assert.equal(validateNickname("Bad@Name", existing).ok, false);
  assert.equal(validateNickname("elsword", existing).ok, false);

  const okRes = validateNickname("  Flame_01  ", existing);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.normalized, "Flame_01");
});

test("LobbyState PvP lifecycle: Lv.65 2nd-class starter, 2nd-class creation, select, delete, 6-slot cap", () => {
  const manifest = loadManifest();
  const st = new LobbyState(manifest, false);

  assert.equal(st.screen, "select");
  assert.equal(st.roster.length, 1);
  assert.equal(st.getSelectedCharacter()?.characterId, "elsword");
  assert.equal(st.getSelectedCharacter()?.level, PVP_START_LEVEL);
  assert.equal(st.getSelectedCharacter()?.secondClassId, "lord_knight");
  assert.equal(st.getSelectedCharacter()?.classTitle, "Lord Knight");
  assert.equal(st.getSelectedCharacter()?.unitClass, 100);

  // Open create lobby, switch hero to Elesis, and choose Blazing Heart (2nd job)
  st.openCreateLobby();
  assert.equal(st.screen, "create");
  const tpl = st.selectCreateTemplate("elesis");
  assert.equal(tpl?.id, "elesis");
  assert.equal(st.getActivePreviewTemplate().id, "elesis");
  assert.equal(st.getActiveCreateSecondClass()?.id, "blazing_heart");

  const bh = st.selectCreateSecondClass("blazing_heart");
  assert.equal(bh?.id, "blazing_heart");
  assert.equal(bh?.unitClass, 121);

  // Reject invalid nickname
  const bad = st.createCharacter("elesis", "!");
  assert.equal(bad.ok, false);
  assert.equal(st.screen, "create");

  // Create valid Lv.65 Blazing Heart -> auto-transitions to Select Screen with 2nd class persisted
  const created = st.createCharacter("elesis", "CrimsonKnight");
  assert.equal(created.ok, false, "13 chars should be rejected");
  const createdOk = st.createCharacter("elesis", "CrimsonRed");
  assert.equal(createdOk.ok, true);
  assert.equal(st.screen, "select");
  assert.equal(st.roster.length, 2);
  assert.equal(st.getSelectedCharacter()?.nickname, "CrimsonRed");
  assert.equal(st.getSelectedCharacter()?.characterId, "elesis");
  assert.equal(st.getSelectedCharacter()?.level, 65);
  assert.equal(st.getSelectedCharacter()?.secondClassId, "blazing_heart");
  assert.equal(st.getSelectedCharacter()?.classTitle, "Blazing Heart");
  assert.equal(st.getSelectedCharacter()?.unitClass, 121);

  // Fill remaining slots up to MAX_CHARACTER_SLOTS (16) across all 8 PvP & Town-Only heroes
  const extraChars = [
    ["aisha", "ElemMage", "elemental_master", "Ruben Village · Town Only"],
    ["chung", "IronTank", "iron_paladin", "Ruben Village · Town Only"],
    ["eve", "NasodQueen", "code_nemesis", "Ruben Village · Town Only"],
    ["raven", "BladeArm", "blade_master", "PvP Arena · Ruben"],
    ["rena", "WindKick", "wind_sneaker", "PvP Arena · Ruben"],
    ["ara", "SpearFox", "sakra_devanam", "PvP Arena · Ruben"],
    ["elsword", "KnightAlt", "lord_knight", "PvP Arena · Ruben"],
    ["aisha", "MageAlt", "elemental_master", "Ruben Village · Town Only"],
    ["rena", "ArcherAlt", "wind_sneaker", "PvP Arena · Ruben"],
    ["raven", "RavenAlt", "blade_master", "PvP Arena · Ruben"],
    ["eve", "EveAlt", "code_nemesis", "Ruben Village · Town Only"],
    ["chung", "ChungAlt", "iron_paladin", "Ruben Village · Town Only"],
    ["ara", "AraAlt", "sakra_devanam", "PvP Arena · Ruben"],
    ["elesis", "FlameAlt", "blazing_heart", "PvP Arena · Ruben"],
  ];
  for (const [cid, nick, scId, expectedLoc] of extraChars) {
    const res = st.createCharacter(cid, nick, scId);
    assert.equal(res.ok, true, `Failed to create ${nick}: ${res.error}`);
    assert.equal(res.character?.level, 65);
    assert.equal(res.character?.secondClassId, scId);
    assert.equal(res.character?.location, expectedLoc);
  }
  assert.equal(MAX_CHARACTER_SLOTS, 16);
  assert.equal(st.roster.length, MAX_CHARACTER_SLOTS);

  // 17th character must be rejected
  const overflow = st.createCharacter("elsword", "RuneBlade");
  assert.equal(overflow.ok, false);
  assert.match(overflow.error ?? "", /full/i);

  // Delete all characters -> auto-routes back to Create Lobby
  for (const ch of [...st.roster]) {
    assert.equal(st.deleteCharacter(ch.uid).ok, true);
  }
  assert.equal(st.roster.length, 0);
  assert.equal(st.screen, "create");
});

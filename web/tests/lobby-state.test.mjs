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

import { LobbyState, MAX_CHARACTER_SLOTS, validateNickname } from "../src/lobby/lobbyState.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STAGING_ASSETS = path.resolve(__dirname, "../../staging/assets");
const MANIFEST_PATH = path.join(STAGING_ASSETS, "lobby_manifest.json");

function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
}

test("KOM lobby_manifest.json has all 8 original characters with real GLB & sprites on disk", () => {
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

    // Verify all 8 authentic per-hero skills, KOM icons, KOM skill voicelines, awake/attack voices, and combatMeta
    assert.equal(c.skills?.length, 8, `${c.id} must define all 8 hero skills`);
    assert.ok(c.combatMeta && fs.existsSync(path.join(STAGING_ASSETS, c.combatMeta)), `${c.id} must have combatMeta JSON`);
    assert.ok(c.voices?.awake && fs.existsSync(path.join(STAGING_ASSETS, c.voices.awake)), `${c.id} must have awake voice .ogg`);
    assert.ok((c.voices?.attack?.length ?? 0) >= 2, `${c.id} must have >= 2 attack shout voices`);
    for (const sk of c.skills) {
      assert.ok(sk.icon && fs.existsSync(path.join(STAGING_ASSETS, sk.icon)), `${c.id} slot ${sk.slot} missing KOM icon`);
      assert.ok(sk.voice && fs.existsSync(path.join(STAGING_ASSETS, sk.voice)), `${c.id} slot ${sk.slot} missing KOM voice .ogg`);
    }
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

test("LobbyState lifecycle: starter seed, create -> select, delete, 6-slot cap, empty -> create", () => {
  const manifest = loadManifest();
  const st = new LobbyState(manifest, false);

  assert.equal(st.screen, "select");
  assert.equal(st.roster.length, 1);
  assert.equal(st.getSelectedCharacter()?.characterId, "elsword");

  // Open create lobby & switch template to Elesis
  st.openCreateLobby();
  assert.equal(st.screen, "create");
  const tpl = st.selectCreateTemplate("elesis");
  assert.equal(tpl?.id, "elesis");
  assert.equal(st.getActivePreviewTemplate().id, "elesis");

  // Reject invalid nickname
  const bad = st.createCharacter("elesis", "!");
  assert.equal(bad.ok, false);
  assert.equal(st.screen, "create");

  // Create valid Elesis -> auto-transitions to Select Screen with new hero selected
  const created = st.createCharacter("elesis", "CrimsonKnight");
  assert.equal(created.ok, false, "13 chars should be rejected");
  const createdOk = st.createCharacter("elesis", "CrimsonRed");
  assert.equal(createdOk.ok, true);
  assert.equal(st.screen, "select");
  assert.equal(st.roster.length, 2);
  assert.equal(st.getSelectedCharacter()?.nickname, "CrimsonRed");
  assert.equal(st.getSelectedCharacter()?.characterId, "elesis");

  // Fill remaining slots up to MAX_CHARACTER_SLOTS (6)
  const extraChars = [
    ["aisha", "ArcaneMage"],
    ["rena", "WindRanger"],
    ["raven", "BladeArm"],
    ["eve", "NasodQueen"],
  ];
  for (const [cid, nick] of extraChars) {
    assert.equal(st.createCharacter(cid, nick).ok, true);
  }
  assert.equal(st.roster.length, MAX_CHARACTER_SLOTS);

  // 7th character must be rejected
  const overflow = st.createCharacter("chung", "IronGuard");
  assert.equal(overflow.ok, false);
  assert.match(overflow.error ?? "", /full/i);

  // Delete all characters -> auto-routes back to Create Lobby
  for (const ch of [...st.roster]) {
    assert.equal(st.deleteCharacter(ch.uid).ok, true);
  }
  assert.equal(st.roster.length, 0);
  assert.equal(st.screen, "create");
});

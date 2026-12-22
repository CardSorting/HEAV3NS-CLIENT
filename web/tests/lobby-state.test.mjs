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
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { InventoryState } from "../src/inventory/inventoryState.ts";
import {
  CURATED_STARTER_COSTUMES,
  buildStarterCostumeEquipped,
  describeHeroOutfitLabel,
} from "../src/inventory/starterCostumes.ts";
import {
  LobbyState,
  MAX_CHARACTER_SLOTS,
  PVP_START_LEVEL,
  validateNickname,
} from "../src/lobby/lobbyState.ts";
import { createShaderGlobals } from "../src/scene/characterShaders.ts";
import {
  EquipmentVisualManager,
  resolveDefaultBodyPartName,
} from "../src/scene/equipmentVisuals.ts";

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

function stripEmbeddedTexturesForNodeGltf(buf) {
  const jlen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jlen).toString("utf8"));
  delete gltf.images;
  delete gltf.textures;
  for (const mat of gltf.materials ?? []) {
    if (mat.pbrMetallicRoughness) {
      delete mat.pbrMetallicRoughness.baseColorTexture;
      delete mat.pbrMetallicRoughness.metallicRoughnessTexture;
    }
    delete mat.normalTexture;
    delete mat.emissiveTexture;
    delete mat.occlusionTexture;
  }
  const jBytes = Buffer.from(JSON.stringify(gltf), "utf8");
  const jPad = (4 - (jBytes.length % 4)) % 4;
  const jChunk = Buffer.concat([jBytes, Buffer.alloc(jPad, 0x20)]);
  const binChunk = buf.subarray(20 + jlen);
  const out = Buffer.alloc(12 + 8 + jChunk.length + binChunk.length);
  out.write("glTF", 0, "ascii");
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(jChunk.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jChunk.copy(out, 20);
  binChunk.copy(out, 20 + jChunk.length);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

test("LIVE THREE.JS ALL-8-HEROES LOBBY & CREATE COSTUME PROOF: 8 real lobby GLBs x 40 curated starter pieces bind with zero missing bones and preserve weapons", async () => {
  if (typeof globalThis.self === "undefined") globalThis.self = globalThis;
  const lobbyManifest = loadManifest();
  const gearManifest = JSON.parse(
    fs.readFileSync(path.join(STAGING_ASSETS, "gear_manifest.json"), "utf8")
  );
  const loader = new GLTFLoader();
  const globals = createShaderGlobals();
  const mgr = new EquipmentVisualManager(globals, 1);
  mgr.setPreserveDefaultWeaponWhenEmpty(true);
  mgr.setManifest(gearManifest, "/staging/assets");

  // Local disk fetch shim for EquipmentVisualManager.fetchGlb (zero network needed)
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const rel = String(url).replace(/^\/staging\/assets\//, "");
    const abs = path.join(STAGING_ASSETS, rel);
    if (!fs.existsSync(abs)) {
      return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    }
    const stripped = stripEmbeddedTexturesForNodeGltf(fs.readFileSync(abs));
    return { ok: true, status: 200, arrayBuffer: async () => stripped };
  };

  try {
    const expectedSlots = ["Hair", "UpBody", "LowBody", "Hand", "Foot"];
    for (const tpl of lobbyManifest.characters) {
      const lobbyBuf = stripEmbeddedTexturesForNodeGltf(
        fs.readFileSync(path.join(STAGING_ASSETS, tpl.lobbyGlb))
      );
      const gltf = await loader.parseAsync(lobbyBuf, "");
      const starterEquipped = buildStarterCostumeEquipped(tpl.id);

      // Collect live lobby rig bone set & default part references BEFORE mounting
      const rigBones = new Set();
      const defaultParts = new Map();
      gltf.scene.traverse((obj) => {
        if (obj.isBone) rigBones.add(obj);
        const key = resolveDefaultBodyPartName(obj);
        if (key) {
          const list = defaultParts.get(key) ?? [];
          list.push(obj);
          defaultParts.set(key, list);
        }
      });
      assert.ok(rigBones.size >= 60, `${tpl.id} lobby rig must have >= 60 bones`);

      // Pre-warm costume GLBs off-scene & attach with deferSync (mirrors LobbyStage3D exact protocol)
      await mgr.preloadEquippedGlbs(starterEquipped, tpl.id);
      mgr.attachCharacterRig(
        gltf.scene,
        { heroId: tpl.id, supportsGearManifestSwap: true },
        { deferSync: true }
      );
      await mgr.syncEquipped(starterEquipped);

      const summary = mgr.getActiveVisualSummary();
      assert.equal(summary.activeCharacterId, tpl.id);
      assert.deepEqual(
        Object.keys(summary.mountedSlots).sort(),
        [...expectedSlots].sort(),
        `${tpl.id} lobby rig must mount all 5 starter costume slots`
      );
      for (const slotKey of expectedSlots) {
        const mv = summary.mountedSlots[slotKey];
        assert.equal(mv.mode, "skinned", `${tpl.id} ${slotKey} must mount as skinned`);
        assert.ok(mv.verts > 0, `${tpl.id} ${slotKey} must have > 0 vertices`);
      }

      // All 5 default body meshes (including Ara's Hair_1!) must be hidden; Face & Weapon(s) MUST stay visible!
      for (const hiddenPart of expectedSlots) {
        const parts = defaultParts.get(hiddenPart) ?? [];
        assert.ok(parts.length > 0, `${tpl.id} lobby GLB missing default ${hiddenPart}`);
        for (const p of parts) {
          assert.equal(p.visible, false, `${tpl.id} default ${hiddenPart} (${p.name}) must be hidden under starter costume`);
        }
      }
      for (const keepPart of tpl.id === "eve" ? ["Face", "Weapon", "Weapon2"] : ["Face", "Weapon"]) {
        const parts = defaultParts.get(keepPart) ?? [];
        assert.ok(parts.length > 0, `${tpl.id} lobby GLB missing ${keepPart}`);
        for (const p of parts) {
          assert.equal(p.visible, true, `${tpl.id} ${keepPart} must stay visible in Create/Lobby starter outfit`);
        }
      }

      // Verify 100% of mounted SkinnedMesh bones point to LIVE bones in this lobby rig (zero unmapped bones!)
      const elswordRoot = gltf.scene.getObjectByName("Elsword_Root");
      assert.ok(elswordRoot, `${tpl.id} lobby GLB must contain Elsword_Root`);
      const mountedSkinned = elswordRoot.children.filter(
        (c) => c.isSkinnedMesh && !c.userData?.isElswordOutline && !resolveDefaultBodyPartName(c)
      );
      assert.ok(
        mountedSkinned.length >= 5,
        `${tpl.id} must have >= 5 mounted starter SkinnedMeshes under Elsword_Root (got ${mountedSkinned.length})`
      );
      for (const sm of mountedSkinned) {
        assert.ok(sm.skeleton && sm.skeleton.bones.length > 0, `${tpl.id} mounted ${sm.name} missing skeleton`);
        for (const b of sm.skeleton.bones) {
          assert.equal(rigBones.has(b), true, `${tpl.id} mounted ${sm.name} bound to non-rig bone '${b.name}'`);
        }
      }

      // Toggle Base Armor Look ({}): all 5 starter meshes unmount, default armor restores, Weapon(s) STILL visible!
      await mgr.syncEquipped({});
      const baseSummary = mgr.getActiveVisualSummary();
      assert.equal(Object.keys(baseSummary.mountedSlots).length, 0, `${tpl.id} Base Look must have 0 mounted slots`);
      for (const restoredPart of [...expectedSlots, "Face", "Weapon"]) {
        for (const p of defaultParts.get(restoredPart) ?? []) {
          assert.equal(p.visible, true, `${tpl.id} Base Look must restore ${restoredPart}`);
        }
      }

      mgr.detachCharacterRig();
    }
  } finally {
    globalThis.fetch = origFetch;
    mgr.dispose();
  }
});

test("Lobby wardrobe read-only queries, outfit labels, and zero-flash wiring contracts", () => {
  const inv = new InventoryState();
  assert.equal(inv.activeHeroId, "elsword");

  // getEquippedForHero must read every hero's curated outfit WITHOUT mutating activeHeroId
  for (const [heroId, set] of Object.entries(CURATED_STARTER_COSTUMES)) {
    const eq = inv.getEquippedForHero(heroId);
    assert.equal(inv.activeHeroId, "elsword", "getEquippedForHero must never mutate activeHeroId");
    assert.equal(describeHeroOutfitLabel(heroId, eq, true), set.setName);
    assert.equal(describeHeroOutfitLabel(heroId, eq, false), "Base Armor Look");
  }

  // Customizing one hero's wardrobe updates label & is reflected cleanly via getEquippedForHero
  inv.setActiveHero("ara");
  inv.unequipSlot("costume_hair");
  const customAra = inv.getEquippedForHero("ara");
  assert.equal(customAra.costume_hair, undefined);
  assert.equal(describeHeroOutfitLabel("ara", customAra, true), "Custom Wardrobe (4 pcs)");

  // Architectural wiring contracts (shared manifest, pre-warm, weapon preservation, live toggle, update tick)
  const stageSrc = fs.readFileSync(path.resolve(__dirname, "../src/lobby/lobbyStage3d.ts"), "utf8");
  const uiSrc = fs.readFileSync(path.resolve(__dirname, "../src/ui/lobbyUi.ts"), "utf8");
  const rendererSrc = fs.readFileSync(path.resolve(__dirname, "../src/lobby/lobbyRenderer.ts"), "utf8");
  const mainSrc = fs.readFileSync(path.resolve(__dirname, "../src/main.ts"), "utf8");

  assert.match(stageSrc, /setPreserveDefaultWeaponWhenEmpty\(true\)/);
  assert.match(stageSrc, /preloadEquippedGlbs\(/);
  assert.match(stageSrc, /deferSync:\s*true/);
  assert.match(stageSrc, /equipmentVisuals\.update\(dt,\s*false\)/);
  assert.match(stageSrc, /attachedRigSeq/);
  assert.match(uiSrc, /onToggleOutfitPreview/);
  assert.match(uiSrc, /buildStarterCostumeEquipped/);
  assert.match(rendererSrc, /data-action="toggle-outfit"/);
  assert.match(mainSrc, /getHeroEquipped\(heroId\)/);
  assert.match(mainSrc, /lobby\.setGearManifest\(/);
});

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
  STANDARD_STARTER_PACKAGE_NAME,
  buildStarterCostumeEquipped,
  describeHeroOutfitLabel,
} from "../src/inventory/starterCostumes.ts";
import {
  LobbyState,
  MAX_CHARACTER_SLOTS,
  PVP_START_LEVEL,
  validateNickname,
} from "../src/lobby/lobbyState.ts";
import {
  ROSTER_PAGE_SIZE,
  computeRosterPageSlice,
  generateAstralynNickname,
} from "../src/lobby/lobbyRenderer.ts";
import { computeCanonicalFrontYaw } from "../src/lobby/lobbyStage3d.ts";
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

test("LIVE THREE.JS ALL-8-HEROES LOBBY & FIELD ITEM MALL PACKAGE PROOF: 16 real GLBs x 48 unified Winter Atelier pieces bind with zero missing bones & dual Crystal Lamps", async () => {
  if (typeof globalThis.self === "undefined") globalThis.self = globalThis;
  const lobbyManifest = loadManifest();
  const loader = new GLTFLoader();
  const globals = createShaderGlobals();
  const mgr = new EquipmentVisualManager(globals, 1);
  mgr.setPreserveDefaultWeaponWhenEmpty(true);

  // Local disk fetch shim for EquipmentVisualManager.loadManifest() + fetchGlb() (exercises real atomic merge!)
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const rel = String(url).replace(/^\/staging\/assets\//, "");
    const abs = path.join(STAGING_ASSETS, rel);
    if (!fs.existsSync(abs)) {
      return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0), json: async () => null };
    }
    if (rel.endsWith(".json")) {
      const text = fs.readFileSync(abs, "utf8");
      return { ok: true, status: 200, json: async () => JSON.parse(text) };
    }
    const stripped = stripEmbeddedTexturesForNodeGltf(fs.readFileSync(abs));
    return { ok: true, status: 200, arrayBuffer: async () => stripped };
  };

  try {
    const mergedManifest = await mgr.loadManifest("/staging/assets");
    assert.ok(mergedManifest, "EquipmentVisualManager.loadManifest must load and merge gear + dungeon_equip manifests");

    const expectedMountedSlots = ["Hair", "UpBody", "LowBody", "Hand", "Foot", "weapon_visual"];
    const skinnedSlots = ["Hair", "UpBody", "LowBody", "Hand", "Foot"];

    for (const tpl of lobbyManifest.characters) {
      const starterEquipped = buildStarterCostumeEquipped(tpl.id);
      const rigVariants = [
        { kind: "lobby", relPath: tpl.lobbyGlb },
        { kind: "field", relPath: `lobby/field_${tpl.id}.glb` },
      ];

      for (const variant of rigVariants) {
        const rigBuf = stripEmbeddedTexturesForNodeGltf(
          fs.readFileSync(path.join(STAGING_ASSETS, variant.relPath))
        );
        const gltf = await loader.parseAsync(rigBuf, "");

        // Collect live rig bone set & default part references BEFORE mounting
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
        assert.ok(rigBones.size >= 60, `${tpl.id} ${variant.kind} rig must have >= 60 bones`);

        // Pre-warm all 6 package GLBs off-scene & attach with deferSync (mirrors LobbyStage3D exact protocol)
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
          [...expectedMountedSlots].sort(),
          `${tpl.id} ${variant.kind} rig must mount all 6 Item Mall package slots (Hair..Foot + Weapon)`
        );
        for (const slotKey of skinnedSlots) {
          const mv = summary.mountedSlots[slotKey];
          assert.equal(mv.mode, "skinned", `${tpl.id} ${variant.kind} ${slotKey} must mount as skinned`);
          assert.ok(mv.verts > 0, `${tpl.id} ${variant.kind} ${slotKey} must have > 0 vertices`);
        }
        const wepMv = summary.mountedSlots.weapon_visual;
        assert.equal(wepMv.mode, "attached", `${tpl.id} ${variant.kind} weapon must mount as attached`);
        assert.ok(wepMv.verts > 0, `${tpl.id} ${variant.kind} weapon must have > 0 vertices`);
        assert.notEqual(wepMv.bone, "Elsword_Root", `${tpl.id} ${variant.kind} weapon must bind to a real hand/weapon bone`);
        if (tpl.id === "eve") {
          assert.equal(wepMv.isDualModel, true, `Eve ${variant.kind} Crystal Lamps must mount BOTH dual drones!`);
        }

        // All 6 replaced default meshes (including Ara's Hair_1 & Eve's Weapon2) MUST be hidden; Face MUST stay visible!
        const hiddenParts = tpl.id === "eve"
          ? ["Hair", "UpBody", "LowBody", "Hand", "Foot", "Weapon", "Weapon2"]
          : ["Hair", "UpBody", "LowBody", "Hand", "Foot", "Weapon"];
        for (const hiddenPart of hiddenParts) {
          const parts = defaultParts.get(hiddenPart) ?? [];
          assert.ok(parts.length > 0, `${tpl.id} ${variant.kind} GLB missing default ${hiddenPart}`);
          for (const p of parts) {
            assert.equal(
              p.visible,
              false,
              `${tpl.id} ${variant.kind} default ${hiddenPart} (${p.name}) must be hidden under Item Mall package`
            );
          }
        }
        for (const p of defaultParts.get("Face") ?? []) {
          assert.equal(p.visible, true, `${tpl.id} ${variant.kind} Face must stay visible`);
        }

        // Verify 100% of mounted SkinnedMesh bones point to LIVE bones in this rig (zero unmapped bones!)
        const elswordRoot = gltf.scene.getObjectByName("Elsword_Root");
        assert.ok(elswordRoot, `${tpl.id} ${variant.kind} GLB must contain Elsword_Root`);
        const mountedSkinned = elswordRoot.children.filter(
          (c) => c.isSkinnedMesh && !c.userData?.isElswordOutline && !resolveDefaultBodyPartName(c)
        );
        assert.ok(
          mountedSkinned.length >= 5,
          `${tpl.id} ${variant.kind} must have >= 5 mounted package SkinnedMeshes under Elsword_Root (got ${mountedSkinned.length})`
        );
        for (const sm of mountedSkinned) {
          assert.ok(sm.skeleton && sm.skeleton.bones.length > 0, `${tpl.id} ${variant.kind} mounted ${sm.name} missing skeleton`);
          for (const b of sm.skeleton.bones) {
            assert.equal(rigBones.has(b), true, `${tpl.id} ${variant.kind} mounted ${sm.name} bound to non-rig bone '${b.name}'`);
          }
        }

        // Toggle Base Armor Look ({}): all 6 package meshes unmount, default Hair/Armor/Weapon(s) restore!
        await mgr.syncEquipped({});
        const baseSummary = mgr.getActiveVisualSummary();
        assert.equal(Object.keys(baseSummary.mountedSlots).length, 0, `${tpl.id} ${variant.kind} Base Look must have 0 mounted slots`);
        for (const restoredPart of [...skinnedSlots, "Face", "Weapon"]) {
          for (const p of defaultParts.get(restoredPart) ?? []) {
            assert.equal(p.visible, true, `${tpl.id} ${variant.kind} Base Look must restore ${restoredPart}`);
          }
        }

        mgr.detachCharacterRig();
      }
    }
  } finally {
    globalThis.fetch = origFetch;
    mgr.dispose();
  }
});

test("Lobby wardrobe read-only queries, outfit labels, and zero-flash wiring contracts", () => {
  const inv = new InventoryState();
  assert.equal(inv.activeHeroId, "elsword");

  // getEquippedForHero must read every hero's unified Winter Atelier package WITHOUT mutating activeHeroId
  for (const [heroId, set] of Object.entries(CURATED_STARTER_COSTUMES)) {
    const eq = inv.getEquippedForHero(heroId);
    assert.equal(inv.activeHeroId, "elsword", "getEquippedForHero must never mutate activeHeroId");
    assert.equal(set.setName, STANDARD_STARTER_PACKAGE_NAME);
    assert.equal(describeHeroOutfitLabel(heroId, eq, true), STANDARD_STARTER_PACKAGE_NAME);
    assert.equal(describeHeroOutfitLabel(heroId, eq, false), "Base Armor Look");
  }

  // Customizing one hero's package updates label & is reflected cleanly via getEquippedForHero
  inv.setActiveHero("ara");
  inv.unequipSlot("costume_hair");
  const customAra = inv.getEquippedForHero("ara");
  assert.equal(customAra.costume_hair, undefined);
  assert.equal(describeHeroOutfitLabel("ara", customAra, true), "Custom Wardrobe (5 pcs)");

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
  assert.match(mainSrc, /setPortraitLocked\(/);

  // Zenith UX & hardening contracts: AAA panoramic showcase, zero-scroll pagination, camera zoom, shockwave pulse, safe 2-step delete
  assert.match(rendererSrc, /lob-demo-dossier/);
  assert.match(rendererSrc, /lob-stage-arrow/);
  assert.match(rendererSrc, /lob-stage-flash/);
  assert.match(rendererSrc, /data-dock-tab="heroes"/);
  assert.match(rendererSrc, /lob-del-confirm/);
  assert.match(rendererSrc, /data-confirm-delete-uid/);
  assert.match(rendererSrc, /prevStripScrollTop/);
  assert.match(rendererSrc, /data-action="randomize-nick"/);
  assert.match(stageSrc, /setCameraZoomMode/);
  assert.match(stageSrc, /triggerShowcasePulse/);
  assert.match(stageSrc, /shockwaveMesh/);
  assert.match(stageSrc, /energyPillarMesh/);
  assert.match(stageSrc, /floorHaloMesh/);
  assert.match(stageSrc, /computeHeroVisualMetrics/);
  assert.match(stageSrc, /prewarmHeroes/);
  assert.match(stageSrc, /computeCanonicalFrontYaw/);
  assert.match(uiSrc, /lobby-stage-watermark/);
  assert.match(uiSrc, /lob-bg-spotlight/);
  assert.match(rendererSrc, /lob-gc-pointer/);
  assert.match(rendererSrc, /lob-skill-spotlight/);
  assert.match(rendererSrc, /lob-quick-recruit/);
  assert.match(rendererSrc, /Combat & Dungeons/);
  assert.equal(uiSrc.includes('src=""'), false, "lobbyUi.ts must not render empty src=\"\" on #lobby-bg-img");
  assert.match(uiSrc, /handleLobbyKeyDown/);
  assert.match(uiSrc, /setPortraitLocked/);
  assert.match(uiSrc, /toggleCameraZoom/);
  assert.match(uiSrc, /playHeroSkillVoice/);
  assert.match(uiSrc, /prewarmHeroes/);
  assert.match(uiSrc, /dispose\(/);
});

test("LIVE THREE.JS ALL-8-HEROES FRONT-FACING PROOF: computeCanonicalFrontYaw aims every hero Face directly toward +Z camera", async () => {
  if (typeof globalThis.self === "undefined") globalThis.self = globalThis;
  const manifest = loadManifest();
  const loader = new GLTFLoader();

  for (const tpl of manifest.characters) {
    const buf = stripEmbeddedTexturesForNodeGltf(
      fs.readFileSync(path.join(STAGING_ASSETS, tpl.lobbyGlb))
    );
    const gltf = await loader.parseAsync(buf, "");
    const waitClip = gltf.animations.find((a) => a.name === tpl.waitClip) ?? gltf.animations[0];
    const yaw = computeCanonicalFrontYaw(gltf.scene, waitClip, 0);

    // Apply computed yaw, evaluate wait clip, and prove world-space Face normal points strictly toward +Z (dot >= 0.96)
    gltf.scene.rotation.y = yaw;
    const mixer = new THREE.AnimationMixer(gltf.scene);
    mixer.clipAction(waitClip).reset().play();
    mixer.setTime(0.5);
    gltf.scene.updateMatrixWorld(true);

    let faceMesh = null;
    gltf.scene.traverse((o) => {
      if (!faceMesh && o.isSkinnedMesh && /face/i.test(o.name)) faceMesh = o;
    });
    assert.ok(faceMesh, `${tpl.id} lobby GLB missing skinned Face mesh`);
    const pos = faceMesh.geometry.attributes.position;
    const norm = faceMesh.geometry.attributes.normal;
    const avg = new THREE.Vector3();
    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const n0 = new THREE.Vector3();
    const rotQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    for (let i = 0; i < pos.count; i += 4) {
      v0.fromBufferAttribute(pos, i);
      v1.copy(v0);
      faceMesh.applyBoneTransform(i, v1);
      n0.fromBufferAttribute(norm, i);
      const tip = v0.clone().addScaledVector(n0, 0.01);
      faceMesh.applyBoneTransform(i, tip);
      avg.add(tip.sub(v1).normalize().applyQuaternion(rotQuat));
    }
    avg.y = 0;
    avg.normalize();
    assert.ok(
      avg.z >= 0.96,
      `${tpl.id} face forward Z after computeCanonicalFrontYaw must be >= 0.96 (got ${avg.z.toFixed(3)}, yaw=${(yaw * 180 / Math.PI).toFixed(1)}deg)`
    );
    mixer.stopAllAction();
  }
});

test("computeRosterPageSlice paginates 1-16 character slots into zero-scroll pages of 8 cleanly", () => {
  assert.equal(ROSTER_PAGE_SIZE, 8);
  const six = [1, 2, 3, 4, 5, 6];
  const pSix = computeRosterPageSlice(six, 0);
  assert.equal(pSix.totalPages, 1);
  assert.equal(pSix.page, 0);
  assert.deepEqual(pSix.items, six);

  const sixteen = Array.from({ length: 16 }, (_, i) => i + 1);
  const p0 = computeRosterPageSlice(sixteen, -5);
  assert.equal(p0.totalPages, 2);
  assert.equal(p0.page, 0);
  assert.equal(p0.items.length, 8);
  assert.equal(p0.items[0], 1);

  const p1 = computeRosterPageSlice(sixteen, 99);
  assert.equal(p1.page, 1);
  assert.equal(p1.items.length, 8);
  assert.equal(p1.items[0], 9);
  assert.equal(p1.items[7], 16);
});

test("generateAstralynNickname produces unique valid 2-12 char names across all 8 heroes even when pool is exhausted", () => {
  const manifest = loadManifest();
  const st = new LobbyState(manifest, false);
  for (const ch of manifest.characters) {
    const generated = generateAstralynNickname(ch.id, st.roster, 3);
    assert.equal(validateNickname(generated, st.roster).ok, true, `Generated name '${generated}' for ${ch.id} must be valid`);
  }
  // Exhaust entire elsword pool and verify numeric fallback stays unique & <= 12 chars
  const fakeRoster = ["Vaelion", "Solcrest", "Dawnblade", "Aurelius", "Sunveil", "Radiant"].map((nickname, idx) => ({
    uid: `u_${idx}`,
    characterId: "elsword",
    unitClass: 100,
    nickname,
    level: 65,
    classTitle: "Lord Knight",
    location: "PvP Arena · Ruben",
    createdAt: idx,
  }));
  const fallback = generateAstralynNickname("elsword", fakeRoster, 0);
  assert.equal(validateNickname(fallback, fakeRoster).ok, true, `Fallback name '${fallback}' must pass validation`);
});

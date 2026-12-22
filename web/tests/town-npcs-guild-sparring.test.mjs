import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  GUILD_LEVEL_EXP_TABLE,
  GuildState,
  computeGuildLevelFromExp,
  validateGuildName,
} from "../src/guild/guildState.ts";
import {
  ROLEPLAY_THEME_LIST,
  SPARRING_BOT_PARTNERS,
  SPARRING_MAX_SLOTS,
  SparringRoomState,
  validateSparringTitle,
} from "../src/sparring/sparringRoomState.ts";
import {
  QUICK_RP_ACTIONS,
  ROLEPLAY_MOODS,
  ROLEPLAY_MOOD_LIST,
  STORY_TEMPLATES,
  evaluateStoryDiceRoll,
  formatStoryRoomCode,
  generateCastNpcReaction,
} from "../src/sparring/roleplayEngine.ts";
import {
  computeCardScissorRect,
  computeSparringCardFraming,
  computeSparringCardHeadAnchor,
  resolveSparringAvatarAsset,
} from "../src/sparring/sparringRoom3DStage.ts";
import { HudEventBus } from "../src/hud/hudEventBus.ts";
import { WindowManagerWidget } from "../src/hud/widgets/utilityWidgets.ts";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { WorldGroundConformer } from "../src/scene/worldGroundConformer.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, "../../staging/assets");
const NPC_MANIFEST_PATH = path.join(ASSETS_DIR, "town_npcs_manifest.json");
const PVP_MANIFEST_PATH = path.join(ASSETS_DIR, "pvp_manifest.json");
const SPARRING_MANIFEST_PATH = path.join(ASSETS_DIR, "sparring_manifest.json");

test("town_npcs_manifest.json exports authentic animated 3D Town, Rest Area & Guild Hall NPCs with valid GLBs and OGG voices", () => {
  assert.ok(fs.existsSync(NPC_MANIFEST_PATH), "staging/assets/town_npcs_manifest.json must exist");
  const manifest = JSON.parse(fs.readFileSync(NPC_MANIFEST_PATH, "utf8"));

  assert.ok(manifest.model_count >= 35, `Expected >= 35 unique 3D NPC models, got ${manifest.model_count}`);
  assert.ok(manifest.placement_count >= 90, `Expected >= 90 town/rest/guild placements, got ${manifest.placement_count}`);
  assert.ok(manifest.sfx_count >= 50, `Expected >= 50 authentic OGG greetings, got ${manifest.sfx_count}`);

  // Every Town, Rest Area, and the 3D Guild Hall must have placed NPCs
  for (const worldSlug of [
    "ruben_village",
    "elder_village",
    "besma_village",
    "altera_village",
    "feita_village",
    "velder_village",
    "hamel_village",
    "sander_village",
    "elder_rest",
    "besma_rest",
    "altera_rest",
    "velder_rest",
    "hamel_rest",
    "sander_rest",
    "guild_hall",
  ]) {
    const list = manifest.worlds[worldSlug];
    assert.ok(Array.isArray(list) && list.length >= 2, `Expected >= 2 NPCs in ${worldSlug}`);
    for (const pl of list) {
      assert.ok(manifest.models[pl.npc_key], `Missing model '${pl.npc_key}' for ${pl.house_id} in ${worldSlug}`);
      if (pl.join_sfx) {
        assert.ok(fs.existsSync(path.join(ASSETS_DIR, pl.join_sfx)), `Missing NPC voice ${pl.join_sfx}`);
      }
    }
  }

  // Every unique 3D NPC model GLB must exist on disk, pass glTF magic header, and have real meshes & textures
  for (const [key, model] of Object.entries(manifest.models)) {
    const glbFile = path.join(ASSETS_DIR, model.glb_path);
    assert.ok(fs.existsSync(glbFile), `Missing NPC GLB: ${model.glb_path}`);
    const header = fs.readFileSync(glbFile).subarray(0, 4).toString("ascii");
    assert.equal(header, "glTF", `Invalid GLB header for NPC ${key}`);
    assert.ok(model.mesh_count >= 1, `NPC ${key} has zero meshes`);
    assert.ok(model.image_count >= 1, `NPC ${key} has zero embedded textures`);
  }

  // Strict reachability invariant: ALL 98 placed NPCs across ALL 16 worlds must be within
  // their join_area interaction radius of a walkable LineMap segment (zero unreachable NPCs!)
  const worldsManifest = JSON.parse(
    fs.readFileSync(path.join(ASSETS_DIR, "worlds_manifest.json"), "utf8")
  );
  const worldBySlug = Object.fromEntries(worldsManifest.worlds.map((w) => [w.slug, w]));
  for (const [slug, list] of Object.entries(manifest.worlds)) {
    const worldEntry = worldBySlug[slug];
    assert.ok(worldEntry, `NPC world '${slug}' must exist in worlds_manifest.json`);
    const lm = JSON.parse(
      fs.readFileSync(path.join(ASSETS_DIR, worldEntry.linemap_path), "utf8")
    );
    const walkSegs = lm.segments.filter((s) => s.line_type === 0);
    for (const pl of list) {
      let bestDist = Infinity;
      for (const s of walkSegs) {
        const vx = s.end[0] - s.start[0];
        const vy = s.end[1] - s.start[1];
        const vz = s.end[2] - s.start[2];
        const l2 = vx * vx + vz * vz || 1;
        const t = Math.max(
          0,
          Math.min(1, ((pl.pos[0] - s.start[0]) * vx + (pl.pos[2] - s.start[2]) * vz) / l2)
        );
        const px = s.start[0] + vx * t;
        const py = s.start[1] + vy * t;
        const pz = s.start[2] + vz * t;
        const d = Math.hypot(pl.pos[0] - px, (pl.pos[1] - py) * 0.5, pl.pos[2] - pz);
        if (d < bestDist) bestDist = d;
      }
      const radius = Math.max(360, pl.join_area || 450);
      assert.ok(
        bestDist <= radius,
        `NPC ${pl.name} in ${slug} is unreachable: ${bestDist.toFixed(1)}cm > radius ${radius}cm`
      );
    }
  }

  // Guild Hall plaza zero-overlap invariant: NPCs stand behind the Z=0 ground rail on Square_Market
  for (const ghNpc of manifest.worlds.guild_hall) {
    assert.ok(
      ghNpc.pos[2] >= 140 && ghNpc.pos[1] === 0,
      `Guild Hall NPC ${ghNpc.name} should stand behind Z=0 ground rail (got pos=${JSON.stringify(ghNpc.pos)})`
    );
  }

  // Strict authentic KOG ownership invariants:
  // 1) Ruben Village must have ONLY its authentic 4 DLG_Map_Village houses (zero invented Camilla/Ariel in Ruben river!)
  const rubenIds = manifest.worlds.ruben_village.map((n) => n.house_id).sort();
  assert.deepEqual(rubenIds, ["HI_ANNE_HOUSE", "HI_HAGERS_HOUSE", "HI_LOW_TRAINNING_ZONE", "HI_POSTBOX"]);
  // 2) Worlds without a KOG DLG_Map_Village HouseIDList (velder_ship_to_hamel, feita_rest) must NOT spawn stray NPCs
  assert.equal((manifest.worlds.velder_ship_to_hamel ?? []).length, 0);
  assert.equal((manifest.worlds.feita_rest ?? []).length, 0);
  // 3) Zero unplaced (0,0,0) fallback coordinates anywhere
  for (const [slug, list] of Object.entries(manifest.worlds)) {
    for (const pl of list) {
      assert.ok(
        !(pl.pos[0] === 0 && pl.pos[1] === 0 && pl.pos[2] === 0),
        `Unplaced (0,0,0) NPC ${pl.name} in ${slug}`
      );
    }
  }
});

test("STRICT ANTI-CLIPPING: all 38 skinned/static NPC GLBs stand cleanly at minY >= -0.15m in Wait01 and Sky_island terrain is conformed", async () => {
  const prevSelf = globalThis.self;
  const prevCreateBitmap = globalThis.createImageBitmap;
  if (typeof globalThis.self === "undefined") {
    globalThis.self = globalThis;
  }
  if (typeof globalThis.createImageBitmap === "undefined") {
    globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(NPC_MANIFEST_PATH, "utf8"));
    const loader = new GLTFLoader();
    const parseGlb = (buf) =>
      new Promise((res, rej) =>
        loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "", res, rej)
      );
    const v = new THREE.Vector3();

    for (const [key, meta] of Object.entries(manifest.models)) {
      const buf = fs.readFileSync(path.join(ASSETS_DIR, meta.glb_path));
      const gltf = await parseGlb(buf);
      const scene = gltf.scene;
      if (gltf.animations && gltf.animations.length > 0) {
        const mixer = new THREE.AnimationMixer(scene);
        const clip =
          gltf.animations.find((c) => c.name.toLowerCase() === "wait01") ?? gltf.animations[0];
        mixer.clipAction(clip).play();
        mixer.update(0.05);
      }
      scene.updateMatrixWorld(true);
      let minY = Infinity;
      scene.traverse((obj) => {
        if (obj.isSkinnedMesh) {
          obj.skeleton.update();
          const pos = obj.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i);
            obj.applyBoneTransform(i, v);
            v.applyMatrix4(obj.matrixWorld);
            if (v.y < minY) minY = v.y;
          }
        } else if (obj.isMesh) {
          const pos = obj.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
            if (v.y < minY) minY = v.y;
          }
        }
      });
      assert.ok(
        minY >= -0.15,
        `NPC '${key}' clips underground in Wait01 pose (minY=${minY.toFixed(3)}m < -0.15m)`
      );
    }

    // Verify WorldGroundConformer keeps floating Sky_island terrain while excluding SkyDomes
    const root = new THREE.Group();
    const islandGeo = new THREE.BufferGeometry();
    islandGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array([-5, 54.0, -5, 5, 54.0, -5, 0, 54.0, 5]), 3)
    );
    const islandMesh = new THREE.Mesh(islandGeo, new THREE.MeshBasicMaterial());
    islandMesh.name = "Obj_21_Field_Altera_Rest_Stage_Sky_island_Land_D.Y";
    root.add(islandMesh);

    const skyGeo = new THREE.BufferGeometry();
    skyGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array([-5, 54.5, -5, 5, 54.5, -5, 0, 54.5, 5]), 3)
    );
    const skyMesh = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial());
    skyMesh.name = "SkyDome_0_FIELD_ALTERA_STAGE0_SKY.Y";
    root.add(skyMesh);

    const conformer = new WorldGroundConformer();
    conformer.buildFromWorldRoot(root);
    const sampled = conformer.sampleSurfaceY(0, 0, 53.95, { maxLiftAboveM: 0.6, maxDropBelowM: 0.6 });
    assert.ok(sampled !== null && Math.abs(sampled - 54.012) < 0.02, `Expected Sky_island surface ~54.012m, got ${sampled}`);

    // STRICT GUILD HALL REAL-GLB AABB 3D CLEARANCE INVARIANT:
    // Load actual guild_hall.glb AND each Guild Hall NPC's scaled/skinned GLB, then verify
    // ZERO triangle intersections (+15cm safety margin) against balconies, ceilings, crates,
    // or stalls — AND zero front camera sightline obstructions!
    const ghGltf = await parseGlb(fs.readFileSync(path.join(ASSETS_DIR, "worlds/guild_hall.glb")));
    ghGltf.scene.updateMatrixWorld(true);
    const ghMeshes = [];
    ghGltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      ghMeshes.push({ mesh: o, box: new THREE.Box3().setFromObject(o) });
    });
    const triBox = new THREE.Box3();
    const v0 = new THREE.Vector3();
    const v1 = new THREE.Vector3();
    const v2 = new THREE.Vector3();

    for (const pl of manifest.worlds.guild_hall) {
      const meta = manifest.models[pl.npc_key];
      const npcGltf = await parseGlb(fs.readFileSync(path.join(ASSETS_DIR, meta.glb_path)));
      const npcScene = npcGltf.scene;
      if (npcGltf.animations && npcGltf.animations.length > 0) {
        const mixer = new THREE.AnimationMixer(npcScene);
        const clip =
          npcGltf.animations.find((c) => c.name.toLowerCase() === "wait01") ??
          npcGltf.animations[0];
        mixer.clipAction(clip).play();
        mixer.update(0.05);
      }
      npcScene.position.set(pl.pos[0] / 100, pl.pos[1] / 100, -pl.pos[2] / 100);
      npcScene.rotation.set(0, (-(pl.rot_deg?.[1] ?? 0) * Math.PI) / 180, 0);
      npcScene.scale.set(pl.scale[0], pl.scale[1], pl.scale[2]);
      npcScene.updateMatrixWorld(true);

      const npcBox = new THREE.Box3();
      npcScene.traverse((obj) => {
        if (obj.isSkinnedMesh) {
          obj.skeleton.update();
          const pos = obj.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i);
            obj.applyBoneTransform(i, v);
            v.applyMatrix4(obj.matrixWorld);
            npcBox.expandByPoint(v);
          }
        } else if (obj.isMesh) {
          const pos = obj.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
            npcBox.expandByPoint(v);
          }
        }
      });

      const testBox = npcBox.clone();
      testBox.min.x -= 0.15;
      testBox.max.x += 0.15;
      testBox.min.z -= 0.15;
      testBox.max.z += 0.15;
      testBox.max.y += 0.15;
      testBox.min.y = Math.max(testBox.min.y + 0.18, 0.18);

      const frontBox = new THREE.Box3(
        new THREE.Vector3(npcBox.min.x, Math.max(npcBox.min.y + 0.2, 0.2), npcBox.max.z),
        new THREE.Vector3(npcBox.max.x, npcBox.max.y, 3.5)
      );

      const bodyHits = new Set();
      const frontHits = new Set();
      for (const gm of ghMeshes) {
        const checkBody = gm.box.intersectsBox(testBox);
        const checkFront = gm.box.intersectsBox(frontBox);
        if (!checkBody && !checkFront) continue;
        const pos = gm.mesh.geometry.attributes.position;
        const idx = gm.mesh.geometry.index;
        const count = idx ? idx.count : pos.count;
        for (let i = 0; i < count; i += 3) {
          const a = idx ? idx.getX(i) : i;
          const b = idx ? idx.getX(i + 1) : i + 1;
          const c = idx ? idx.getX(i + 2) : i + 2;
          v0.fromBufferAttribute(pos, a).applyMatrix4(gm.mesh.matrixWorld);
          v1.fromBufferAttribute(pos, b).applyMatrix4(gm.mesh.matrixWorld);
          v2.fromBufferAttribute(pos, c).applyMatrix4(gm.mesh.matrixWorld);
          triBox.makeEmpty().expandByPoint(v0).expandByPoint(v1).expandByPoint(v2);
          if (checkBody && triBox.intersectsBox(testBox)) bodyHits.add(gm.mesh.name);
          if (checkFront && triBox.intersectsBox(frontBox)) frontHits.add(gm.mesh.name);
        }
      }
      assert.equal(
        bodyHits.size,
        0,
        `Guild Hall NPC '${pl.name}' at ${JSON.stringify(pl.pos)} (scale=${JSON.stringify(pl.scale)}) clips into 3D meshes: ${[...bodyHits].join(", ")}`
      );
      assert.equal(
        frontHits.size,
        0,
        `Guild Hall NPC '${pl.name}' at ${JSON.stringify(pl.pos)} is obstructed from front camera by: ${[...frontHits].join(", ")}`
      );
    }
  } finally {
    if (prevSelf === undefined) delete globalThis.self;
    else globalThis.self = prevSelf;
    if (prevCreateBitmap === undefined) delete globalThis.createImageBitmap;
    else globalThis.createImageBitmap = prevCreateBitmap;
  }
});

test("GuildState enforces GuildData.lua Honor EXP curve, 6-tier ranks, Guild SP skills, Guild Board & Guild Chat", () => {
  assert.equal(GUILD_LEVEL_EXP_TABLE[0], 0);
  assert.equal(GUILD_LEVEL_EXP_TABLE[1], 70);
  assert.equal(computeGuildLevelFromExp(0).level, 1);
  assert.equal(computeGuildLevelFromExp(70).level, 2);
  assert.equal(computeGuildLevelFromExp(1557).level, 10);

  assert.equal(validateGuildName("A").ok, false);
  assert.equal(validateGuildName("Valid Guild 01").ok, true);

  const st = new GuildState(false);
  st.setPlayerIdentity("CrimsonRed", "Blazing Heart", 65);
  assert.equal(st.guild, null);

  const created = st.createGuild("HeavensKnights", "👑", "#facc15", "Meet in the Guild Hall!");
  assert.equal(created.ok, true);
  assert.equal(st.guild?.name, "HeavensKnights");
  assert.equal(st.getPlayerMember()?.grade, "GUG_MASTER");
  assert.equal(st.getAvailableSkillPoints(), 2);

  // Contribute Honor EXP -> level up guild and earn more SP
  st.contributeHonor(100);
  assert.ok((st.guild?.level ?? 0) >= 2);
  assert.ok(st.getAvailableSkillPoints() >= 4);

  // Upgrade & reset Guild Skills
  assert.equal(st.upgradeSkill("focused_strikes").ok, true);
  assert.equal(st.guild?.skillLevels["focused_strikes"], 1);
  assert.equal(st.resetSkills().ok, true);
  assert.equal(st.guild?.skillLevels["focused_strikes"], undefined);

  // Invite, promote, demote, kick member
  assert.equal(st.inviteMember("WindKick", "Wind Sneaker").ok, true);
  const invited = st.guild?.members.find((m) => m.nickname === "WindKick");
  assert.ok(invited);
  assert.equal(invited.grade, "GUG_NEW_USER");
  assert.equal(st.changeMemberGrade(invited.id, -1).ok, true);
  assert.equal(invited.grade, "GUG_NORMAL_USER");
  assert.equal(st.kickMember(invited.id).ok, true);
  assert.equal(st.guild?.members.some((m) => m.nickname === "WindKick"), false);

  // Post on Guild Board & Guild Chat
  assert.equal(st.postBoardAd("Recruiting active sparring heroes!").ok, true);
  assert.equal(st.boardAds[0].guildName, "HeavensKnights");
  assert.equal(st.postGuildChat("Heading to the 3D Guild Hall!").ok, true);
  assert.ok((st.guild?.chat.length ?? 0) >= 2);

  // Disband & join a seeded board guild
  assert.equal(st.leaveOrDisbandGuild().ok, true);
  assert.equal(st.guild, null);
  assert.equal(st.joinBoardGuild("ad_red_knights").ok, true);
  assert.equal(st.guild?.name, "Velder Vanguard");
});

test("sparring_manifest.json exports all 16 authentic Sparring maps (incl. Garpai Rock, Sander Oasis & Druid Glade), 4 KOG channels & 3D Wooden Mushroom", () => {
  assert.ok(fs.existsSync(SPARRING_MANIFEST_PATH), "staging/assets/sparring_manifest.json must exist");
  const sm = JSON.parse(fs.readFileSync(SPARRING_MANIFEST_PATH, "utf8"));
  assert.equal(sm.stage_count, 16, "Must export all 16 authentic Sparring stages");
  assert.equal(sm.channels.length, 4, "Must include all 4 official RoomListData.lua channels");
  assert.deepEqual(
    sm.channels.map((c) => c.id),
    ["PCC_FREE", "PCC_TOURNAMENT", "PCC_PLAY", "PCC_RECRUIT"]
  );

  // Verify Garpai Rock, Sander Oasis, Druid Forest Glade & Free Training Room GLBs + LineMaps + thumbnails
  for (const slug of ["garpai_rock", "sander_oasis", "elder_druid_pvp", "training_room", "wally_castle_roof"]) {
    const st = sm.stages.find((s) => s.slug === slug);
    assert.ok(st, `Missing Sparring stage '${slug}'`);
    const skippedCount = Array.isArray(st.skipped_meshes)
      ? st.skipped_meshes.length
      : (st.skipped_meshes ?? 0);
    assert.equal(skippedCount, 0, `Stage '${slug}' must have 0 skipped meshes`);
    const glbPath = path.join(ASSETS_DIR, st.glb_path);
    assert.ok(fs.existsSync(glbPath), `Missing stage GLB: ${st.glb_path}`);
    assert.equal(fs.readFileSync(glbPath).subarray(0, 4).toString("ascii"), "glTF");
    assert.ok(fs.existsSync(path.join(ASSETS_DIR, st.linemap_path)), `Missing LineMap: ${st.linemap_path}`);
    assert.ok(fs.existsSync(path.join(ASSETS_DIR, st.thumbnail_path)), `Missing thumbnail: ${st.thumbnail_path}`);
  }
  // Verify authentic HOT / NEW map badges from DLG_PVP_Map_List.lua
  assert.equal(sm.stages.find((s) => s.slug === "wally_castle_roof")?.is_hot, true);
  assert.equal(sm.stages.find((s) => s.slug === "garpai_rock")?.is_new, true);
  assert.equal(sm.stages.find((s) => s.slug === "sander_oasis")?.is_new, true);

  // Verify authentic 3D Wooden Mushroom Training Dummy (`Motion_Mushroom.x`)
  assert.ok(sm.training_dummy, "training_dummy must be exported");
  const dummyGlb = path.join(ASSETS_DIR, sm.training_dummy.glb_path);
  assert.ok(fs.existsSync(dummyGlb), "Missing Wooden Mushroom GLB");
  assert.equal(fs.readFileSync(dummyGlb).subarray(0, 4).toString("ascii"), "glTF");
  assert.ok(sm.training_dummy.clips.Wait > 0, "Wooden Mushroom must include Wait clip");
  assert.ok(sm.training_dummy.clips.Damage > 0, "Wooden Mushroom must include Damage clip");

  // Verify ALL authentic Sparring Area Lobby & 4v4 Card Room UI sprites extracted from KOM exist as valid PNGs
  assert.ok(sm.ui_sprites, "ui_sprites must be exported in sparring_manifest.json");
  for (const key of [
    "dojo_bg",
    "camilla_portrait",
    "room_bg",
    "slot_wait",
    "slot_close",
    "card_bg_elsword",
    "card_bg_aisha",
    "card_bg_rena",
    "card_bg_raven",
    "card_bg_eve",
    "card_bg_chung",
    "card_bg_ara",
    "card_bg_elesis",
    "badge_room_master",
    "icon_lock",
    "btn_red",
    "btn_blue",
    "btn_start",
    "btn_map_select",
    "btn_exit",
    "arrow_left",
    "arrow_right",
    "map_all_random",
  ]) {
    const rel = sm.ui_sprites[key];
    assert.ok(rel, `Missing ui_sprites['${key}']`);
    const pngFile = path.join(ASSETS_DIR, rel);
    assert.ok(fs.existsSync(pngFile), `Missing Sparring UI PNG: ${rel}`);
    const sig = fs.readFileSync(pngFile).subarray(0, 4);
    assert.deepEqual([...sig], [0x89, 0x50, 0x4e, 0x47], `Invalid PNG signature for ${key}`);
  }

  // CSS regression guard: .el-window.spar-fullscreen-win must NEVER declare display: flex/block (keeps modal hidden until .open)
  const css = fs.readFileSync(path.resolve(__dirname, "../src/ui/elswordHud.css"), "utf8");
  const m = css.match(/\.el-window\.spar-fullscreen-win\s*\{([^}]+)\}/);
  assert.ok(m, ".el-window.spar-fullscreen-win rule must exist");
  assert.equal(/\bdisplay\s*:/i.test(m[1]), false, ".el-window.spar-fullscreen-win must not override .el-window display:none");
});

test("SparringRoomState supports 4 KOG channels, 4 modes, 8-slot O/X locking, Item/Power toggles, Random Map, Quick Join & Free Training", () => {
  assert.equal(validateSparringTitle("X").ok, false);
  assert.equal(validateSparringTitle("Garpai Rock 1v1 · Power Mode").ok, true);

  const st = new SparringRoomState();
  const sm = JSON.parse(fs.readFileSync(SPARRING_MANIFEST_PATH, "utf8"));
  st.setStages(sm.stages);
  st.setChannels(sm.channels);
  st.setPlayerIdentity("BladeArm", "Blade Master", 65);
  assert.equal(st.stages.length, 16);

  // Channel filtering works across all 4 official channels
  st.setActiveChannel("PCC_TOURNAMENT");
  assert.ok(st.getFilteredRooms().every((r) => r.channelId === "PCC_TOURNAMENT"));
  st.setActiveChannel("PCC_FREE");

  // Create password-protected custom Team Death Match room with Observer & Intrude
  const created = st.createRoom({
    title: "Guild 2v2 Death Match",
    channelId: "PCC_FREE",
    mode: "team_death_match",
    stageSlug: "garpai_rock",
    maxPlayers: 4,
    killGoal: 8,
    timeLimitSecs: 400,
    password: "elrios",
    itemsEnabled: false,
    normalizedStats: true,
    allowIntrude: true,
    observerEnabled: true,
  });
  assert.equal(created.ok, true);
  assert.equal(st.view, "room");
  assert.equal(st.isPlayerHost(), true);
  assert.equal(st.getActiveRoom()?.password, "elrios");
  assert.equal(st.getActiveRoom()?.stageSlug, "garpai_rock");
  assert.equal(st.getOpenCapacity(st.getActiveRoom()), 4);

  // Authentic 4-slot (2v2 max) O/X Host Slot Locking: close slot #1 (Red 2) -> capacity 4 -> 3, then re-open -> 4
  assert.equal(SPARRING_MAX_SLOTS, 4);
  assert.equal(st.getActiveRoom()?.slotLocked.length, 4);
  assert.equal(st.toggleSlotLock(1).ok, true);
  assert.equal(st.getOpenCapacity(st.getActiveRoom()), 3);
  assert.equal(st.toggleSlotLock(1).ok, true);
  assert.equal(st.getOpenCapacity(st.getActiveRoom()), 4);
  // Cannot lock occupied slot #0 or out-of-range slot #4
  assert.equal(st.toggleSlotLock(0).ok, false);
  assert.equal(st.toggleSlotLock(4).ok, false);

  // Host live rule controls: Item/Power Mode, Kill Goal stepper, Time Limit stepper, Random stage
  assert.equal(st.toggleItemMode().ok, true);
  assert.equal(st.getActiveRoom()?.itemsEnabled, true);
  assert.equal(st.stepKillGoal(1).ok, true);
  assert.equal(st.getActiveRoom()?.killGoal, 12);
  assert.equal(st.stepTimeLimit(-1).ok, true);
  assert.equal(st.getActiveRoom()?.timeLimitSecs, 300);
  assert.equal(st.setRoomStage("random").ok, true);
  assert.ok(st.getStageBySlug("random")?.slug, "Random map must resolve to a valid stage");
  // Quick stage cycling (◀ ▶) + 1-click 1v1 <-> 2v2 format toggle
  assert.equal(st.stepRoomStage(1).ok, true);
  assert.notEqual(st.getActiveRoom()?.stageSlug, "random");
  assert.equal(st.setRoomFormat(2).ok, true);
  assert.equal(st.getOpenCapacity(st.getActiveRoom()), 2);
  assert.equal(st.setRoomFormat(4).ok, true);
  assert.equal(st.getOpenCapacity(st.getActiveRoom()), 4);

  // Switch team & add Wooden Mushroom + Official Epic NPC sparring partner
  assert.equal(st.togglePlayerTeam().ok, true);
  assert.equal(st.getActiveRoom()?.participants.find((p) => p.isPlayer)?.team, "blue");

  const botSpec = SPARRING_BOT_PARTNERS[0];
  assert.equal(st.addBotPartner(botSpec.id).ok, true);
  assert.equal(st.getActiveRoom()?.participants.length, 2);
  assert.equal(st.postRoomChat("GL HF!").ok, true);

  // Leave room -> bot keeps room alive -> test wrong vs right password on rejoin
  const roomId = st.getActiveRoom().id;
  st.leaveActiveRoom();
  assert.equal(st.view, "browser");
  assert.equal(st.joinRoom(roomId, "wrong").ok, false);
  assert.equal(st.joinRoom(roomId, "elrios").ok, true);
  assert.equal(st.view, "room");

  // 1-click Camilla Free Training auto-spawns Wooden Mushroom on Blue Team
  const ft = st.createQuickFreeTraining();
  assert.equal(ft.ok, true);
  assert.equal(ft.room?.mode, "free_training");
  assert.equal(ft.room?.stageSlug, "training_room");
  assert.ok(ft.room?.participants.some((p) => p.botEpicId === "wooden_mushroom"));

  // Quick Join & Screenshot #1 rule-based Quick-Join buttons work cleanly
  st.leaveActiveRoom();
  assert.equal(st.quickJoin().ok, true);
  st.leaveActiveRoom();
  const qj = st.quickJoinByRule("team_death_match", true);
  assert.equal(qj.ok, true);
  assert.equal(qj.room?.mode, "team_death_match");
  assert.equal(qj.room?.itemsEnabled, true);
});

test("SparringRoom3DStage scissor-rect math, framing bounds & all 13 hero/bot 3D GLBs resolve with zero fallbacks", () => {
  // 1. WebGL bottom-up scissor conversion + viewport clamping
  const canvasRect = { left: 0, top: 0, right: 1280, bottom: 720, width: 1280, height: 720 };
  const cardTopLeft = { left: 30, top: 60, right: 250, bottom: 320, width: 220, height: 260 };
  const sc = computeCardScissorRect(cardTopLeft, canvasRect);
  assert.ok(sc);
  assert.equal(sc.x, 30);
  assert.equal(sc.y, 720 - 320); // WebGL origin is bottom-left!
  assert.equal(sc.width, 220);
  assert.equal(sc.height, 260);
  assert.ok(Math.abs(sc.aspect - 220 / 260) < 1e-6);

  // Offscreen / collapsed card returns null
  assert.equal(
    computeCardScissorRect({ left: 1300, top: 10, right: 1400, bottom: 200, width: 100, height: 190 }, canvasRect),
    null
  );
  assert.equal(
    computeCardScissorRect({ left: 20, top: 20, right: 24, bottom: 24, width: 4, height: 4 }, canvasRect),
    null
  );

  // 2. Full-body vertical card framing for heroes & shorter Wooden Mushroom dummy
  const heroFrame = computeSparringCardFraming(0, 2.05, 0.72, 32);
  assert.ok(heroFrame.distance >= 3.2 && heroFrame.distance <= 8.5);
  assert.ok(heroFrame.lookY > 0.8 && heroFrame.lookY < 1.3);
  const dummyFrame = computeSparringCardFraming(0, 1.55, 0.72, 32);
  assert.ok(dummyFrame.distance >= 2.6 && dummyFrame.distance < heroFrame.distance);

  // 3. Every playable hero (8) + Epic NPC (4) + Wooden Mushroom (1) resolves to a real glTF binary on disk
  for (const heroId of ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"]) {
    const resolved = resolveSparringAvatarAsset({ isPlayer: true, isBot: false, heroId });
    assert.equal(resolved.kind, "player");
    const abs = path.join(ASSETS_DIR, resolved.glbRelPath);
    assert.ok(fs.existsSync(abs), `Missing 3D player avatar GLB for ${heroId}: ${resolved.glbRelPath}`);
    assert.equal(fs.readFileSync(abs).subarray(0, 4).toString("ascii"), "glTF");
  }
  for (const epicId of ["low", "edan", "lime", "penensio"]) {
    const resolved = resolveSparringAvatarAsset({ isPlayer: false, isBot: true, heroId: "elsword", botEpicId: epicId });
    assert.equal(resolved.kind, "epic_npc");
    const abs = path.join(ASSETS_DIR, resolved.glbRelPath);
    assert.ok(fs.existsSync(abs), `Missing 3D Epic NPC GLB for ${epicId}: ${resolved.glbRelPath}`);
    assert.equal(fs.readFileSync(abs).subarray(0, 4).toString("ascii"), "glTF");
  }
  const dummy = resolveSparringAvatarAsset({ isPlayer: false, isBot: true, heroId: "elsword", botEpicId: "wooden_mushroom" });
  assert.equal(dummy.kind, "dummy");
  assert.ok(fs.existsSync(path.join(ASSETS_DIR, dummy.glbRelPath)));

  // 4. CSS regression guard: no mint edge bleed on .els-pcard, exact 226:337 container-query portrait lock, and overlay Bag/Shop z-index
  const css = fs.readFileSync(path.resolve(__dirname, "../src/ui/elswordHud.css"), "utf8");
  const cardRule = css.match(/\.els-pcard\s*\{([^}]+)\}/);
  assert.ok(cardRule, ".els-pcard CSS rule must exist");
  assert.equal(/#a4e3d7/i.test(cardRule[1]), false, ".els-pcard must not bleed mint #a4e3d7 behind Close/Hero cards");
  assert.match(cardRule[1], /226\s*\/\s*337/, ".els-pcard must preserve true 226:337 KOG portrait card ratio");
  assert.match(css, /\.els-team-box\s*\{[^}]*container-type:\s*size/, ".els-team-box must use container-type: size for distortion-free mobile portrait cards");
  assert.match(css, /\.els-map-preview\s*\{[^}]*aspect-ratio:\s*207\s*\/\s*176/, "Stage preview must lock to native 207:176 KOG thumbnail ratio (never stretch vertically)");
  assert.match(css, /\.els-center-panel\s*\{[^}]*align-self:\s*center/, "Center command deck must align vertically with Red/Blue portrait cards");
  assert.match(css, /\.els-cta-start\s*\{/, "Center panel must render clean vector START [F8] CTA button");
  assert.match(css, /\.els-cta-exit\s*\{/, "Center panel must render clean full-width Exit button");
  assert.equal(/\.els-rules-card\s*\{/.test(css), false, "Cluttered Match Rules card must stay removed from center panel");
  assert.match(css, /#win-bag\.is-sparring-overlay[\s\S]*?z-index:\s*82/);
  assert.match(css, /#win-bag\.is-sparring-overlay[\s\S]*?width:\s*100vw/, "Sparring Room Wardrobe must span full 100vw width instead of a cramped side drawer");
  assert.match(css, /body\.sparring-wardrobe-overlay\.bag-costume-preview\s+#win-sparring/, "3D Costume Preview must cleanly reveal the live #viewport hero when opened over Sparring Room");
  assert.match(css, /#win-shop\.is-sparring-overlay[\s\S]*?z-index:\s*82/);
  // Equipment stats & stat deltas must stay removed from Wardrobe UI
  const invRendererSrc = fs.readFileSync(path.resolve(__dirname, "../src/inventory/inventoryRenderer.ts"), "utf8");
  assert.equal(/hoyo-stat-list|hoyo-delta-row|formatStatsChips/.test(invRendererSrc), false, "Wardrobe renderer must not display equipment stats or stat delta pills");
  // Standard IMVU Chat UI sits above standard windows (z:40) & Sparring Lobby/Room (z:65), and Sparring dock removes Pose/Awaken/custom Chat
  assert.match(css, /#el-chat\.imvu-chat\s*\{[^}]*z-index:\s*70/, "Standard Chat UI must elevate above standard windows and Sparring Lobby/Room");
  assert.match(css, /body\.sparring-open\s+#el-chat\.imvu-chat/, "Standard Chat UI must dock cleanly in Sparring Lobby/Room");
  const sparringUiSrc = fs.readFileSync(path.resolve(__dirname, "../src/ui/sparringUi.ts"), "utf8");
  assert.equal(/data-spar-trigger-pose|data-spar-toggle-awaken|data-spar-toggle-chat|els-chat-pop/.test(sparringUiSrc), false, "Sparring bottom dock must not duplicate Pose, Awaken, or custom Chat");

  // 5. STRICT TDZ BOOT GUARD: all cross-controller *Ref lets in main.ts must be declared BEFORE new ElswordHud / new InventoryController
  const mainSrc = fs.readFileSync(path.resolve(__dirname, "../src/main.ts"), "utf8");
  const firstHudIdx = mainSrc.indexOf("new ElswordHud(");
  const firstInvIdx = mainSrc.indexOf("new InventoryController(");
  assert.ok(firstHudIdx > 0 && firstInvIdx > firstHudIdx);
  for (const refName of [
    "hudRef",
    "posePickerRef",
    "inventoryRef",
    "skillTreeRef",
    "pvpArenaRef",
    "worldMapRef",
    "guildRef",
    "sparringRef",
    "npcDialogRef",
    "cashShopRef",
    "coreRef",
  ]) {
    const declIdx = mainSrc.indexOf(`let ${refName}`);
    assert.ok(
      declIdx > 0 && declIdx < firstHudIdx,
      `TDZ hazard: 'let ${refName}' must be hoisted before 'new ElswordHud(' (found at ${declIdx}, hud at ${firstHudIdx})`
    );
  }
});

test("WindowManagerWidget stacks Bag (I) and Cash Shop (M) as live overlays over Sparring Room without closing the room", () => {
  const bus = new HudEventBus();
  const events = [];
  const wm = new WindowManagerWidget();
  // Inject minimal context directly without requiring a browser DOM
  wm.ctx = {
    bus,
    getInventory: () => null,
    callbacks: {
      onWindowChange: (id) => events.push(id),
    },
  };

  // Open Sparring Room
  wm.toggleWindow("win-sparring");
  assert.equal(wm.getBaseWindowId(), "win-sparring");
  assert.equal(wm.getOverlayWindowId(), null);
  assert.equal(wm.isWindowOpen("win-sparring"), true);

  // Open Bag (I) inside Sparring Room -> stacks as overlay, Sparring stays open!
  wm.toggleWindow("win-bag");
  assert.equal(wm.getBaseWindowId(), "win-sparring");
  assert.equal(wm.getOverlayWindowId(), "win-bag");
  assert.equal(wm.isWindowOpen("win-sparring"), true);
  assert.equal(wm.isWindowOpen("win-bag"), true);

  // Switch straight from Bag overlay to Cash Shop / Stylist (M) overlay -> Sparring still open!
  wm.toggleWindow("win-shop");
  assert.equal(wm.getBaseWindowId(), "win-sparring");
  assert.equal(wm.getOverlayWindowId(), "win-shop");
  assert.equal(wm.isWindowOpen("win-sparring"), true);

  // Close top window (Esc / Close button on Shop) -> closes ONLY overlay, returning cleanly to Sparring Room!
  wm.closeTopWindow();
  assert.equal(wm.getBaseWindowId(), "win-sparring");
  assert.equal(wm.getOverlayWindowId(), null);
  assert.equal(wm.isWindowOpen("win-sparring"), true);
  assert.equal(wm.isWindowOpen("win-shop"), false);

  // Second closeTopWindow() closes Sparring Room completely
  wm.closeTopWindow();
  assert.equal(wm.getBaseWindowId(), null);
  assert.equal(wm.isWindowOpen("win-sparring"), false);
  assert.deepEqual(events, ["win-sparring", "win-bag", "win-shop", "win-sparring", null]);
});

test("Interactive Roleplay & Story Rooms Engine: 5 3D moods, 8 story templates, d20 fate rolls, Cast NPC personas & Chronicle", () => {
  // 1. All 5 live 3D atmosphere moods have calibrated Three.js lighting params
  assert.equal(ROLEPLAY_MOOD_LIST.length, 5);
  for (const mood of ROLEPLAY_MOOD_LIST) {
    assert.ok(ROLEPLAY_MOODS[mood.id], `Missing mood '${mood.id}'`);
    assert.ok(mood.hemiIntensity > 0 && mood.keyIntensity > 0 && mood.rimIntensity > 0);
    assert.match(mood.accentHex, /^#[0-9a-f]{6}$/i);
  }

  // 2. All 8 story templates map to valid themes, moods, authentic stages, and 3 branching choices
  const sm = JSON.parse(fs.readFileSync(SPARRING_MANIFEST_PATH, "utf8"));
  const validStageSlugs = new Set(sm.stages.map((s) => s.slug));
  const validThemes = new Set(ROLEPLAY_THEME_LIST.map((t) => t.id));
  assert.equal(STORY_TEMPLATES.length, 8);
  for (const tpl of STORY_TEMPLATES) {
    assert.ok(validThemes.has(tpl.theme), `Template '${tpl.id}' uses invalid theme '${tpl.theme}'`);
    assert.ok(ROLEPLAY_MOODS[tpl.mood], `Template '${tpl.id}' uses invalid mood '${tpl.mood}'`);
    assert.ok(validStageSlugs.has(tpl.stageSlug), `Template '${tpl.id}' stage '${tpl.stageSlug}' missing from manifest`);
    assert.equal(tpl.choices.length, 3, `Template '${tpl.id}' must define exactly 3 branching choices`);
  }
  assert.equal(QUICK_RP_ACTIONS.length, 6);
  assert.equal(formatStoryRoomCode(102), "EL-102");

  // 3. Tabletop d20 fate roll evaluator covers all 4 narrative tiers
  assert.equal(evaluateStoryDiceRoll("Elsword", 20, 20).tier, "critical_success");
  assert.equal(evaluateStoryDiceRoll("Elsword", 20, 14).tier, "success");
  assert.equal(evaluateStoryDiceRoll("Elsword", 20, 7).tier, "complication");
  assert.equal(evaluateStoryDiceRoll("Elsword", 20, 2).tier, "dramatic_twist");

  // 4. All 5 Cast NPC personas return authentic in-character replies across greeting, theme, and choice triggers
  for (const botId of ["low", "edan", "lime", "penensio", "wooden_mushroom"]) {
    const greet = generateCastNpcReaction(botId, "fantasy", "Hey everyone!", "chat", 0);
    assert.ok(greet && greet.text.length > 4, `Expected greeting reply from ${botId}`);
    const choiceReply = generateCastNpcReaction(botId, "drama", "Reveal the informant", "choice", 1);
    assert.ok(choiceReply && choiceReply.text.length > 4, `Expected choice reply from ${botId}`);
    const themeReply = generateCastNpcReaction(botId, "slice_of_life", "Passing the tea", "chat", 2);
    assert.ok(themeReply && themeReply.text.length > 4, `Expected theme reply from ${botId}`);
  }

  // 5. Overhead #el-head-bubble anchor positions cleanly over the player's 3D card viewport
  const headAnchor = computeSparringCardHeadAnchor({ left: 100, top: 140, right: 280, bottom: 400, width: 180, height: 260 });
  assert.equal(headAnchor.visible, true);
  assert.equal(headAnchor.x, 190);
  assert.equal(headAnchor.headY, 176);
  assert.equal(computeSparringCardHeadAnchor(null).visible, false);

  // 6. SparringRoomState Roleplay Director mutations: filtering, bookmarks, templates, mood, privacy, choices, dice & chronicle
  const st = new SparringRoomState();
  st.setStages(sm.stages);
  st.setChannels(sm.channels);
  st.setPlayerIdentity("Rena", "Wind Sneaker", 65);

  // Seeded rooms all have theme, mood, roomCode, chapter, scenario, choices & chronicle
  const allRooms = st.getRoleplayRooms();
  assert.ok(allRooms.length >= 5);
  for (const r of allRooms) {
    assert.ok(validThemes.has(r.theme));
    assert.ok(ROLEPLAY_MOODS[r.mood]);
    assert.match(r.roomCode, /^EL-\d+$/);
    assert.ok(r.scenario.length > 10);
    assert.equal(r.choices.length, 3);
    assert.ok(r.chronicle.length >= 1);
  }

  // Filter by theme, room code search, and favorites
  st.filterTheme = "drama";
  assert.ok(st.getRoleplayRooms().every((r) => r.theme === "drama"));
  st.filterTheme = "all";

  const targetRoom = allRooms[0];
  st.searchQuery = targetRoom.roomCode;
  assert.equal(st.getRoleplayRooms().length, 1);
  assert.equal(st.getRoleplayRooms()[0].id, targetRoom.id);
  st.searchQuery = "";

  assert.equal(st.toggleFavoriteRoom(targetRoom.id), true);
  st.filterFavoritesOnly = true;
  assert.deepEqual(
    st.getRoleplayRooms().map((r) => r.id),
    [targetRoom.id]
  );
  st.filterFavoritesOnly = false;

  // Host creates a room, applies a template, shifts mood/theme/privacy, triggers choice, rolls fate d20 & logs dialogue
  const created = st.createRoom({
    title: "Starlit Guild Lounge",
    theme: "chill",
    mood: "arcane",
    scenario: "Lanterns glow softly along the canal.",
    stageSlug: "eleos_bay",
    maxPlayers: 4,
  });
  assert.equal(created.ok, true);
  const active = st.getActiveRoom();
  assert.ok(active);
  assert.equal(active.theme, "chill");
  assert.equal(active.mood, "arcane");

  assert.equal(st.setRoomMood("hearthfire").ok, true);
  assert.equal(active.mood, "hearthfire");
  assert.equal(st.setRoomTheme("drama").ok, true);
  assert.equal(active.theme, "drama");
  assert.equal(st.setRoomPrivacy("secret").ok, true);
  assert.equal(active.password, "secret");

  assert.equal(st.applyStoryTemplate("tpl_druid_glade").ok, true);
  assert.equal(active.stageSlug, "elder_druid_pvp");
  assert.equal(active.mood, "arcane");
  assert.equal(active.theme, "fantasy");

  const prevChapter = active.chapter;
  const choiceRes = st.triggerStoryChoice(0);
  assert.equal(choiceRes.ok, true);
  assert.equal(active.chapter, prevChapter + 1);
  assert.ok(active.chronicle.some((e) => e.kind === "choice"));

  const diceRes = st.rollFateDice(20);
  assert.equal(diceRes.ok, true);
  assert.ok(diceRes.outcome && diceRes.outcome.roll >= 1 && diceRes.outcome.roll <= 20);
  assert.ok(active.chronicle.some((e) => e.kind === "dice"));

  assert.equal(st.pushStoryBeat("A mysterious hooded messenger arrives at the arch!").ok, true);
  assert.ok(active.storyBeats.some((b) => b.includes("hooded messenger")));

  st.recordChronicleDialogue("Rena", "*smiles warmly* Welcome to our story!");
  assert.ok(active.chronicle.some((e) => e.kind === "dialogue" && e.speaker === "Rena"));

  // 7. Zero legacy "Sparring" / PvP competition labels in Roleplay Rooms UI, HTML, and Camilla NPC dialog
  const sparringUiSrc = fs.readFileSync(path.resolve(__dirname, "../src/ui/sparringUi.ts"), "utf8");
  const indexHtmlSrc = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");
  const npcDialogSrc = fs.readFileSync(path.resolve(__dirname, "../src/ui/npcDialogUi.ts"), "utf8");
  for (const forbidden of [
    "Sparring Area",
    "Team Death Match",
    "Competition Channel",
    "Power Mode",
    "Sparring Lobby",
    "Open Sparring",
  ]) {
    assert.equal(sparringUiSrc.includes(forbidden), false, `sparringUi.ts must not contain legacy label '${forbidden}'`);
    assert.equal(indexHtmlSrc.includes(forbidden), false, `index.html must not contain legacy label '${forbidden}'`);
    assert.equal(npcDialogSrc.includes(forbidden), false, `npcDialogUi.ts must not contain legacy label '${forbidden}'`);
  }

  // 8. RP Room Header layout resilience & safe-area invariants (zero crushed titles, zero notch/popover clipping)
  const css = fs.readFileSync(path.resolve(__dirname, "../src/ui/elswordHud.css"), "utf8");
  assert.ok(sparringUiSrc.includes('class="rp-hdr-ico-btn" data-spar-leave'), "RP Room header must include compact Back button");
  assert.ok(sparringUiSrc.includes('class="rp-close-btn rp-room-close" data-spar-close-all'), "RP Room header must include Close button");
  assert.ok(sparringUiSrc.includes('data-rp-export-invite'), "RP Room header must preserve compact PNG invite card export");
  assert.match(css, /\.rp-room-header\s*\{[^}]*border-radius:\s*12px[\s\S]*?background:/, "RP Room header must render inside a styled obsidian-gold glass bar");
  assert.match(css, /\.rp-room-title\s*\{[^}]*min-width:\s*64px[\s\S]*?text-overflow:\s*ellipsis/, "RP Room title must reserve readable min-width and cleanly truncate");
  assert.match(css, /\.els-spar-room\s*\{[^}]*env\(safe-area-inset-left/, "RP Room container must respect safe-area insets");
  assert.match(css, /\.rp-room-header\s+\.rp-theme-lbl[\s\S]*?display:\s*none/, "Compact mobile RP Room header must collapse verbose badge labels to preserve title width");
  assert.match(css, /\.rp-actions-popover\s*\{[^}]*max-height:[\s\S]*?overflow-y:\s*auto/, "RP Actions popover must stay scrollable within short mobile landscape viewports");
});

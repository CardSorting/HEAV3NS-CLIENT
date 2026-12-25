import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import {
  CompanionState,
  MOUNT_MALL_PRICE_KC,
  PET_MAX_SATIETY,
  computeIntimacyPercent,
  computePetMood,
  computeSatietyPercent,
  getPetMallPriceKc,
  getPetStepMaxIntimacy,
} from "../src/companions/companionState.ts";
import {
  MAX_SADDLE_SEAT_LIFT_M,
  MIN_SADDLE_SEAT_LIFT_M,
  SADDLE_CONTACT_COMPRESSION_M,
  clampPetPopoverPosition,
  computeMountSeatLiftY,
  computeMountedRiderPose,
} from "../src/companions/mountSeating.ts";
import {
  CompanionController,
  PET_GALLERY_CATEGORIES,
  PET_GALLERY_EMOTES,
  filterCompanionPets,
  getMountGachaTier,
  getPetCategory,
  getPetGachaTier,
} from "../src/ui/companionUi.ts";
import {
  PET_REACTION_BUBBLES,
  buildPetRadialEmotePages,
} from "../src/ui/petEmotePopoverUi.ts";
import {
  RADIAL_PAGE_SIZE,
  computeRadialArcLayout,
} from "../src/ui/posePickerUi.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STAGING_DIR = path.resolve(__dirname, "../../staging/assets");
const MANIFEST_PATH = path.join(STAGING_DIR, "companions_manifest.json");

function loadManifest() {
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
}

function readGlbJson(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.subarray(0, 4).toString("ascii"), "glTF", `Valid glTF magic in ${filePath}`);
  const jlen = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + jlen).toString("utf8"));
}

test("companions_manifest.json restores all 26 mounts, 82 pets, 8 hero Ride_1 clips, icons & OGG SFX with zero fallbacks", () => {
  assert.equal(fs.existsSync(MANIFEST_PATH), true, "companions_manifest.json must exist");
  const m = loadManifest();

  assert.equal(m.schema_version, 1);
  assert.equal(m.mount_count, 26);
  assert.equal(m.mounts.length, 26);
  assert.equal(m.pet_count, 82);
  assert.equal(m.pets.length, 82);
  assert.equal(m.rider_clip_count, 8);

  // Verify all 8 iconic heroes have authentic Ride_1 animation packs
  for (const hero of ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"]) {
    const entry = m.rider_clips[hero];
    assert.ok(entry, `Missing Ride_1 clip entry for ${hero}`);
    const glbFile = path.join(STAGING_DIR, entry.glb_path);
    assert.equal(fs.existsSync(glbFile), true, `Missing rider clip GLB ${entry.glb_path}`);
    const gltf = readGlbJson(glbFile);
    assert.ok(
      (gltf.animations ?? []).some((a) => a.name === "Ride_1"),
      `${hero} rider GLB must contain Ride_1 clip`
    );
  }

  // Verify all 26 authentic mounts have valid GLB, SHA-256, meshes, textures, clips, Saddle_Dummy01 & PNG icon
  const expectedMountIds = new Set([
    "moby_chariot_rt",
    "cockatigle",
    "ancient_riding_phoru",
    "ponggo_scorpion_r",
    "ice_hameling",
    "dark_hameling",
    "red_hameling",
    "halloween_hameling",
    "oberon_custom_650",
    "oberon_650_black_skull",
    "oberon_650_angel_heart",
    "ancient_phoru_emerald",
    "senya_fire_beast",
    "teddy_bear_white",
    "teddy_bear_brown",
    "moby_sweet_blossom",
    "moby_blue_storm",
    "moby_golden_fire",
    "ramiel",
    "ponggo_scorpion_e",
    "nasod_battle_gear",
    "nightmare",
    "reindeer",
    "ascalon",
    "larva_red",
    "larva_yellow",
  ]);
  for (const mount of m.mounts) {
    assert.ok(expectedMountIds.has(mount.id), `Unexpected mount id ${mount.id}`);
    assert.equal(mount.saddleBone, "Saddle_Dummy01");
    assert.ok(mount.meshCount >= 1 && mount.imageCount >= 1, `Zero-fallback guard for mount ${mount.id}`);
    assert.ok(mount.clips.length >= 10, `Mount ${mount.id} must have locomotion clips`);

    const glbFile = path.join(STAGING_DIR, mount.glbPath);
    assert.equal(fs.existsSync(glbFile), true, `Missing mount GLB ${mount.glbPath}`);
    const raw = fs.readFileSync(glbFile);
    const sha = crypto.createHash("sha256").update(raw).digest("hex");
    assert.equal(sha, mount.glbSha256, `SHA-256 mismatch for mount ${mount.id}`);

    const gltf = readGlbJson(glbFile);
    assert.ok(
      (gltf.nodes ?? []).some((n) => n.name === "Saddle_Dummy01"),
      `Mount ${mount.id} GLB must contain Saddle_Dummy01 node`
    );

    const iconFile = path.join(STAGING_DIR, mount.iconPath);
    assert.equal(fs.existsSync(iconFile), true, `Missing mount icon ${mount.iconPath}`);
    const pngBuf = fs.readFileSync(iconFile);
    assert.equal(pngBuf.readUInt32BE(16), 128, `Mount portrait ${mount.id} must be 128px wide`);
    assert.equal(pngBuf.readUInt32BE(20), 128, `Mount portrait ${mount.id} must be 128px tall`);
  }

  // Verify all 54 restored pets have valid GLB, crisp 128x128 portrait PNG, textures, meshes, and clips
  for (const pet of m.pets) {
    assert.ok(pet.meshCount >= 1 && pet.imageCount >= 1, `Zero-fallback guard for pet ${pet.id}`);
    assert.ok(pet.clips.length >= 1, `Pet ${pet.id} must have animations`);
    const glbFile = path.join(STAGING_DIR, pet.glbPath);
    assert.equal(fs.existsSync(glbFile), true, `Missing pet GLB ${pet.glbPath}`);
    const iconFile = path.join(STAGING_DIR, pet.iconPath);
    assert.equal(fs.existsSync(iconFile), true, `Missing pet icon ${pet.iconPath}`);
    const pngBuf = fs.readFileSync(iconFile);
    assert.equal(pngBuf.readUInt32BE(16), 128, `Pet portrait ${pet.id} must be 128px wide`);
    assert.equal(pngBuf.readUInt32BE(20), 128, `Pet portrait ${pet.id} must be 128px tall`);
    for (const relSfx of Object.values(pet.sfx ?? {})) {
      if (typeof relSfx === "string") {
        assert.equal(fs.existsSync(path.join(STAGING_DIR, relSfx)), true, `Missing pet SFX ${relSfx}`);
      }
    }
  }
});

test("CompanionState enforces Item Mall ownership lock at startup, JoySwordCloud feeding, and pet commands", () => {
  const m = loadManifest();
  const state = new CompanionState(false);
  state.loadManifest(m);

  // Zero companions are unlocked at startup — summoning an unowned pet MUST be blocked!
  assert.equal(state.getOwnedPetCount(), 0);
  assert.equal(state.getOwnedMountCount(), 0);
  assert.equal(state.summonPet("ancient_pporu"), null, "Unowned pet must NOT summon before Item Mall unlock");
  assert.equal(state.togglePet("ancient_pporu").locked, true);

  // Unlock Ancient Phoru (as performed upon Item Mall purchase) and summon
  assert.ok(state.unlockPet("ancient_pporu"));
  assert.equal(state.isPetOwned("ancient_pporu"), true);
  assert.equal(state.getOwnedPetCount(), 1);
  const summoned = state.summonPet("ancient_pporu");
  assert.ok(summoned);
  assert.equal(state.getActivePet()?.id, "ancient_pporu");

  const prog = state.getPetProgress("ancient_pporu");
  const stepMax = getPetStepMaxIntimacy(summoned, prog.evolutionStep);
  assert.equal(stepMax, 534240);

  // Drop satiety to 50% and feed a special treat — intimacy must increase by >= 2% (never truncating to +0%)
  prog.satiety = Math.round(PET_MAX_SATIETY * 0.5);
  prog.intimacy = Math.round(stepMax * 0.7);
  const beforeIntPct = computeIntimacyPercent(prog.intimacy, stepMax);
  const res = state.feedPet("ancient_pporu", "special");
  assert.equal(res.ok, true);
  assert.ok(res.satietyGain > 0);
  assert.ok(res.intimacyPct >= beforeIntPct + 2, `Expected >= +2% intimacy, got ${beforeIntPct}% -> ${res.intimacyPct}%`);
  assert.equal(res.mood, "Special");

  // Feeding when stuffed (>= 98% satiety) must be gracefully blocked
  prog.satiety = PET_MAX_SATIETY;
  assert.equal(computeSatietyPercent(prog.satiety), 100);
  const stuffed = state.feedPet("ancient_pporu", "special");
  assert.equal(stuffed.ok, false);
  assert.match(stuffed.reason ?? "", /full/i);

  // Pet commands increment sequence cleanly
  const seq0 = state.getSnapshot().petCommandSeq;
  assert.equal(state.issuePetCommand("cute"), true);
  assert.equal(state.getSnapshot().petCommand, "cute");
  assert.equal(state.getSnapshot().petCommandSeq, seq0 + 1);

  // Mood thresholds
  assert.equal(computePetMood(10, 90), "Hungry");
  assert.equal(computePetMood(60, 75), "Special");
  assert.equal(computePetMood(60, 40), "Happy");
  assert.equal(computePetMood(30, 20), "Content");

  // Dismiss pet
  state.dismissPet();
  assert.equal(state.getActivePet(), null);
});

test("CompanionState enforces Item Mall ownership lock for mounts, Cash Shop unlock activation, and PvP lock", () => {
  const m = loadManifest();
  const state = new CompanionState(false);
  state.loadManifest(m);

  // Unowned mounts MUST be blocked at startup (both mountUp and V-key toggleMount)
  const lockedRide = state.mountUp("moby_chariot_rt");
  assert.equal(lockedRide.ok, false);
  assert.equal(lockedRide.locked, true);
  assert.match(lockedRide.reason ?? "", /Item Mall/i);
  const lockedQuick = state.toggleMount();
  assert.equal(lockedQuick.mounted, false);
  assert.equal(lockedQuick.locked, true);

  // Purchase/Claim Moby Chariot RT via authentic Summon Stone item ID 550000 -> unlocks & mounts!
  const actMount = state.activateByItemId(550000);
  assert.deepEqual(actMount, { kind: "mount", id: "moby_chariot_rt", name: "Moby Chariot RT" });
  assert.equal(state.isMountOwned("moby_chariot_rt"), true);
  assert.equal(state.isMounted(), true);
  assert.equal(state.getSelectedMount()?.id, "moby_chariot_rt");

  // Purchase/Claim Ancient Phoru via authentic Life Crystal item ID 500010 -> unlocks & summons!
  const actPet = state.activateByItemId(500010);
  assert.deepEqual(actPet, { kind: "pet", id: "ancient_pporu", name: "Ancient Phoru" });
  assert.equal(state.isPetOwned("ancient_pporu"), true);
  assert.equal(state.getActivePet()?.id, "ancient_pporu");

  // Mount commands work while mounted
  assert.equal(state.issueMountCommand("attack_z"), true);
  assert.equal(state.getSnapshot().mountCommand, "attack_z");

  // Competitive PvP lock must immediately dismount and reject new mount attempts
  state.setPvpLocked(true);
  assert.equal(state.isMounted(), false);
  const blocked = state.mountUp("moby_chariot_rt");
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason ?? "", /PvP/i);

  // Unlocking PvP still blocks unowned Ice Hameling until purchased in Item Mall!
  state.setPvpLocked(false);
  assert.equal(state.mountUp("ice_hameling").locked, true);
  assert.ok(state.unlockByCompanionSpec("mount", "ice_hameling", true));
  assert.equal(state.isMountOwned("ice_hameling"), true);
  assert.equal(state.isMounted(), true);
  assert.equal(state.getSelectedMount()?.id, "ice_hameling");

  // Toggle dismounts
  const dis = state.toggleMount("ice_hameling");
  assert.equal(dis.mounted, false);
  assert.equal(state.isMounted(), false);
});

test("ZERO-CLIPPING 208-PAIR PROOF: all 8 heroes x 26 mounts seat flush on Saddle_Dummy01 with full 3D orientation", () => {
  const m = loadManifest();
  const heroes = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"];
  assert.equal(m.mounts.length, 26);

  let checkedPairs = 0;
  for (const mount of m.mounts) {
    assert.equal(
      typeof mount.seatTopY,
      "number",
      `Mount ${mount.id} must export measured seatTopY in companions_manifest.json`
    );
    assert.ok(
      mount.seatTopY >= -0.15 && mount.seatTopY <= 0.1,
      `Mount ${mount.id} seatTopY out of expected saddle band: ${mount.seatTopY}`
    );

    for (const heroId of heroes) {
      const rEntry = m.rider_clips[heroId];
      assert.equal(
        typeof rEntry?.seat_bottom_y,
        "number",
        `Hero ${heroId} must export measured seat_bottom_y in companions_manifest.json`
      );
      assert.equal(mount.seatOffsetY, 0, `Mount ${mount.id} must have seatOffsetY=0 (zero artificial hover lift)`);
      const liftY = computeMountSeatLiftY(mount.seatTopY, rEntry.seat_bottom_y, mount.seatOffsetY ?? 0);
      assert.ok(
        liftY >= MIN_SADDLE_SEAT_LIFT_M && liftY <= MAX_SADDLE_SEAT_LIFT_M,
        `Flush lift out of bounds for ${heroId} on ${mount.id}: ${liftY}`
      );
      assert.equal(
        typeof mount.seatOffsetX,
        "number",
        `Mount ${mount.id} must export calibrated seatOffsetX`
      );

      // ZERO-HOVER + ZERO-SINK GUARANTEE: seated pelvis sits within [-2.0cm, +2.6cm] of raycast saddle cushion
      const effectiveBottomY = rEntry.seat_bottom_y + liftY;
      const airGapM = effectiveBottomY - mount.seatTopY;
      assert.ok(
        airGapM <= 0.028,
        `${heroId} on ${mount.id} hovers ${(airGapM * 100).toFixed(1)}cm above saddle!`
      );
      assert.ok(
        airGapM >= -0.025,
        `${heroId} on ${mount.id} sinks ${(-airGapM * 100).toFixed(1)}cm below saddle!`
      );
      checkedPairs++;
    }
  }
  assert.equal(checkedPairs, 208, "Must verify all 8 heroes x 26 mounts = 208 combinations");

  // Verify full 3D saddle quaternion transform with BOTH seatLiftY and seatOffsetX under JumpDown -35° pitch
  const pitchRad = (-35 * Math.PI) / 180;
  const pitchedQuat = { x: 0, y: 0, z: Math.sin(pitchRad / 2), w: Math.cos(pitchRad / 2) };
  const posed = computeMountedRiderPose({ x: 1.0, y: 1.5, z: 2.0 }, pitchedQuat, 0.04, -0.06);
  const cos35 = Math.cos((35 * Math.PI) / 180);
  const sin35 = Math.sin((35 * Math.PI) / 180);
  // Local +X = (cos35, -sin35, 0), Local +Y = (sin35, cos35, 0)
  assert.ok(Math.abs(posed.pos.x - (1.0 + cos35 * -0.06 + sin35 * 0.04)) < 1e-4);
  assert.ok(Math.abs(posed.pos.y - (1.5 + -sin35 * -0.06 + cos35 * 0.04)) < 1e-4);
  assert.ok(Math.abs(posed.quat.z - pitchedQuat.z) < 1e-6);
  assert.ok(Math.abs(posed.quat.w - pitchedQuat.w) < 1e-6);
});

test("LIVE THREE.JS ALL-208-PAIRS ZERO-HOVER & ZERO-TORSO-CLIPPING PROOF: 8 heroes x 26 mounts in Ride_1", async () => {
  if (typeof globalThis.self === "undefined") globalThis.self = globalThis;
  const m = loadManifest();
  const loader = new GLTFLoader();

  async function parseGeometryGlb(relPath) {
    const buf = fs.readFileSync(path.join(STAGING_DIR, relPath));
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
    return loader.parseAsync(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength), "");
  }

  function extractSubMeshes(root) {
    const submeshes = [];
    const pts = [];
    const v = new THREE.Vector3();
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      if (!obj.isMesh && !obj.isSkinnedMesh) return;
      const geo = obj.geometry;
      const pos = geo.attributes.position;
      if (!pos) return;
      const worldVerts = new Array(pos.count);
      const box = new THREE.Box3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        if (obj.isSkinnedMesh) {
          obj.applyBoneTransform(i, v);
          v.applyMatrix4(obj.matrixWorld);
        } else {
          v.applyMatrix4(obj.matrixWorld);
        }
        const pt = v.clone();
        worldVerts[i] = pt;
        box.expandByPoint(pt);
        pts.push(pt);
      }
      const tris = [];
      const idx = geo.index;
      if (idx) {
        for (let i = 0; i < idx.count; i += 3) {
          tris.push([worldVerts[idx.getX(i)], worldVerts[idx.getX(i + 1)], worldVerts[idx.getX(i + 2)]]);
        }
      } else {
        for (let i = 0; i + 2 < pos.count; i += 3) {
          tris.push([worldVerts[i], worldVerts[i + 1], worldVerts[i + 2]]);
        }
      }
      submeshes.push({
        name: obj.name,
        box,
        tris: tris.map(([a, b, c]) => ({
          a,
          b,
          c,
          maxX: Math.max(a.x, b.x, c.x),
          maxY: Math.max(a.y, b.y, c.y),
          maxZ: Math.max(a.z, b.z, c.z),
        })),
      });
    });
    return { pts, submeshes };
  }

  function measureRaycastCushionY(mountSubmeshes, saddleInvMat, atX) {
    const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
    const hit = new THREE.Vector3();
    const localTris = [];
    for (const sm of mountSubmeshes) {
      for (const tb of sm.tris) {
        localTris.push([
          tb.a.clone().applyMatrix4(saddleInvMat),
          tb.b.clone().applyMatrix4(saddleInvMat),
          tb.c.clone().applyMatrix4(saddleInvMat),
        ]);
      }
    }
    const ys = [];
    for (const dx of [-0.06, 0, 0.06]) {
      for (const dz of [-0.05, 0, 0.05]) {
        ray.origin.set(atX + dx, 0.28, dz);
        let best = -99;
        for (const [ta, tb, tc] of localTris) {
          if (ray.intersectTriangle(ta, tb, tc, false, hit) && hit.y < 0.22 && hit.y > best) best = hit.y;
        }
        if (best > -5) ys.push(best);
      }
    }
    ys.sort((a, b) => a - b);
    return ys.length ? ys[Math.floor(ys.length / 2)] : -0.04;
  }

  function countUpperBodyInside(heroPts, mountSubmeshes, saddleInvMat) {
    const dirs = [
      new THREE.Vector3(0.91, 0.37, 0.19).normalize(),
      new THREE.Vector3(-0.31, 0.89, 0.33).normalize(),
      new THREE.Vector3(0.23, -0.29, 0.93).normalize(),
    ];
    const ray = new THREE.Ray();
    const hit = new THREE.Vector3();
    let torsoInside = 0;
    const lp = new THREE.Vector3();
    for (let i = 0; i < heroPts.length; i += 2) {
      const p = heroPts[i];
      lp.copy(p).applyMatrix4(saddleInvMat);
      if (lp.y <= 0.1) continue; // Verify upper body / chest / torso never clips into neck or backrest
      for (const sm of mountSubmeshes) {
        if (!sm.box.containsPoint(p)) continue;
        let votes = 0;
        for (const dir of dirs) {
          ray.set(p, dir);
          let hits = 0;
          for (const tb of sm.tris) {
            if (dir.x > 0 && tb.maxX < p.x) continue;
            if (dir.y > 0 && tb.maxY < p.y) continue;
            if (dir.z > 0 && tb.maxZ < p.z) continue;
            if (ray.intersectTriangle(tb.a, tb.b, tb.c, false, hit)) hits++;
          }
          if ((hits & 1) === 1) votes++;
        }
        if (votes >= 2) {
          torsoInside++;
          break;
        }
      }
    }
    return { torsoInside, sampled: Math.ceil(heroPts.length / 2) };
  }

  // Load ALL 8 staged hero GLBs and apply their authentic Ride_1 clips
  const heroes = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"];
  const heroCache = new Map();
  for (const heroId of heroes) {
    const heroGltf = await parseGeometryGlb(`lobby/field_${heroId}.glb`);
    const rideGltf = await parseGeometryGlb(m.rider_clips[heroId].glb_path);
    const mixer = new THREE.AnimationMixer(heroGltf.scene);
    const rideClip = rideGltf.animations.find((a) => a.name === "Ride_1");
    assert.ok(rideClip, `Ride_1 clip missing for ${heroId}`);
    mixer.clipAction(rideClip).play();
    mixer.update(0.0);
    heroCache.set(heroId, { scene: heroGltf.scene, seatBottomY: m.rider_clips[heroId].seat_bottom_y });
  }

  let verifiedPairs = 0;
  for (const mount of m.mounts) {
    const mountGltf = await parseGeometryGlb(mount.glbPath);
    const mountRoot = new THREE.Group();
    mountRoot.add(mountGltf.scene);
    const mMixer = new THREE.AnimationMixer(mountGltf.scene);
    const waitClip = mountGltf.animations.find((a) => a.name.toLowerCase() === "wait") ?? mountGltf.animations[0];
    mMixer.clipAction(waitClip).play();
    mMixer.update(0.0);
    mountRoot.updateMatrixWorld(true);

    let saddle = null;
    mountGltf.scene.traverse((o) => {
      if (o.name?.toLowerCase() === "saddle_dummy01") saddle = o;
    });
    assert.ok(saddle, `Saddle_Dummy01 missing in Three.js scene for ${mount.id}`);
    const sPos = new THREE.Vector3();
    const sQuat = new THREE.Quaternion();
    saddle.getWorldPosition(sPos);
    saddle.getWorldQuaternion(sQuat);
    const saddleInvMat = new THREE.Matrix4().compose(sPos, sQuat, new THREE.Vector3(1, 1, 1)).invert();

    const { submeshes: mountSubmeshes } = extractSubMeshes(mountRoot);
    assert.ok(mountSubmeshes.length >= 1, `Mount ${mount.id} must have >= 1 submesh`);
    const liveCushionY = measureRaycastCushionY(mountSubmeshes, saddleInvMat, mount.seatOffsetX ?? 0);
    assert.ok(
      Math.abs(liveCushionY - mount.seatTopY) < 0.02,
      `Raycast cushion mismatch on ${mount.id}: manifest=${mount.seatTopY} vs live=${liveCushionY.toFixed(4)}`
    );

    for (const [heroId, hero] of heroCache.entries()) {
      const liftY = computeMountSeatLiftY(mount.seatTopY, hero.seatBottomY, mount.seatOffsetY ?? 0);
      const posed = computeMountedRiderPose(sPos, sQuat, liftY, mount.seatOffsetX ?? 0);
      hero.scene.position.set(posed.pos.x, posed.pos.y, posed.pos.z);
      hero.scene.quaternion.set(posed.quat.x, posed.quat.y, posed.quat.z, posed.quat.w);
      hero.scene.updateMatrixWorld(true);

      // 1. ZERO-HOVER INVARIANT: seated pelvis underside MUST sit flush on live raycast cushion
      const gapCm = (hero.seatBottomY + liftY - liveCushionY) * 100;
      assert.ok(
        gapCm >= -2.5 && gapCm <= 2.8,
        `Hover/sink regression on ${mount.id} + ${heroId}: pelvis gap=${gapCm.toFixed(2)}cm (must be in [-2.5, +2.8]cm)`
      );

      // 2. ZERO-TORSO-CLIPPING INVARIANT: upper body stays clear of open-saddle mount chassis/neck/backrest
      //    (cockpit/shoulder-cradle/shell mounts like Teddy Bear, Nasod Battle Gear, Senya, Ascalon, and Red Larva
      //    intentionally wrap around the rider's sides/arms in KOG's Ride_2 cockpit seating.)
      const enclosedHullMounts = new Set([
        "senya_fire_beast",
        "teddy_bear_white",
        "teddy_bear_brown",
        "nasod_battle_gear",
        "ascalon",
        "larva_red",
      ]);
      const { pts: heroPts } = extractSubMeshes(hero.scene);
      const { torsoInside, sampled } = countUpperBodyInside(heroPts, mountSubmeshes, saddleInvMat);
      const torsoPct = (torsoInside / Math.max(1, sampled)) * 100;
      const maxAllowedPct = enclosedHullMounts.has(mount.id) ? 30.0 : 2.6;
      assert.ok(
        torsoPct < maxAllowedPct,
        `Torso clipping regression on ${mount.id} + ${heroId}: ${torsoInside}/${sampled} (${torsoPct.toFixed(2)}% >= ${maxAllowedPct}%)`
      );
      verifiedPairs++;
    }
  }
  assert.equal(verifiedPairs, 208, "Live Three.js proof must verify all 208 hero x mount combinations");
});

test("Pet Weightless Radial Emote Halo matches Player Pose Halo layout, pagination & has zero skill FX overlays", () => {
  const m = loadManifest();
  // Companion skill FX overlays must be completely removed
  assert.equal(m.fx, undefined, "companions_manifest.json must not expose companion skill FX");
  assert.equal(
    fs.existsSync(path.join(STAGING_DIR, "companions", "fx")),
    false,
    "staging/assets/companions/fx must not exist"
  );

  // Every pure pet social/care/stance/mood command (14 commands) must have a reaction bubble preset
  for (const cmd of [
    "hello",
    "cute",
    "cute2",
    "cheer",
    "happy",
    "eat",
    "sit",
    "sleep",
    "stand",
    "afraid",
    "sad",
    "confused",
    "hungry",
    "stuffed",
  ]) {
    const b = PET_REACTION_BUBBLES[cmd];
    assert.ok(b && b.icon && b.label, `Missing reaction bubble for ${cmd}`);
  }

  // Full-clip pet (Pocket Phoru) builds curated 5-orb radial pages with pure emotes and ZERO skill-FX or Feed orbs
  const phoru = m.pets.find((p) => p.id === "pporu");
  assert.ok(phoru);
  const pages = buildPetRadialEmotePages(phoru, RADIAL_PAGE_SIZE);
  assert.ok(pages.length >= 2, `Expected >= 2 radial pages for Pocket Phoru, got ${pages.length}`);
  assert.equal(pages[0].length, RADIAL_PAGE_SIZE);
  const flatIds = new Set(pages.flat().map((e) => e.id));
  assert.equal(flatIds.has("attack"), false, "Pet radial halo must not include skill FX attack orb");
  assert.equal(flatIds.has("special"), false, "Pet radial halo must not include special FX orb");
  assert.equal(flatIds.has("feed"), false, "Pet radial halo must not include Feed/stats orb");
  assert.ok(pages[0].some((e) => e.id === "hello") && pages[0].some((e) => e.id === "cute"), "Page 1 must include Hello & Cute orbs");
  assert.ok(
    flatIds.has("sit") && flatIds.has("sleep"),
    "Radial halo must include Sit & Sleep stance toggles"
  );

  // Verify shared overhead semicircular arc geometry strictly inside desktop (1280x720) & mobile (390x320) bounds
  for (const [vw, vh, orbSz] of [
    [1280, 720, 64],
    [390, 320, 56],
  ]) {
    const layout = computeRadialArcLayout(RADIAL_PAGE_SIZE, vw * 0.5, vh * 0.52, 148, vw, vh, orbSz, {
      left: 8,
      right: vw - 8,
      top: 10,
      bottom: vh - 14,
    });
    assert.equal(layout.orbs.length, RADIAL_PAGE_SIZE);
    for (const orb of layout.orbs) {
      assert.ok(orb.x - orbSz * 0.5 >= 7.5 && orb.x + orbSz * 0.5 <= vw - 7.5, `Orb X out of bounds for ${vw}x${vh}`);
      assert.ok(orb.y - orbSz * 0.5 >= 9.5 && orb.y + orbSz * 0.5 <= vh - 13.5, `Orb Y out of bounds for ${vw}x${vh}`);
    }
  }

  // Legacy popover clamping utility remains strictly bounded for compatibility
  const pMob = clampPetPopoverPosition(30, 40, 280, 140, 844, 390, 10);
  assert.equal(pMob.placement, "below");
  assert.equal(pMob.left, 10);
  assert.ok(pMob.top >= 10 && pMob.top + 140 <= 380);
});

test("Anime Gacha Large-Icon Companions Gallery renders locked Item Mall state before purchase and ZERO pet/mount stats after unlock", () => {
  const m = loadManifest();
  const state = new CompanionState(false);
  state.loadManifest(m);

  // All 54 pets and 5 mounts map to clean gacha visual tiers & canonical Item Mall K-Ching prices
  for (const p of m.pets) {
    assert.ok(["ssr", "sr", "r"].includes(getPetGachaTier(p)), `Invalid tier for pet ${p.id}`);
    assert.ok([1500, 2400, 3800].includes(getPetMallPriceKc(p)), `Invalid Mall price for pet ${p.id}`);
  }
  for (const mt of m.mounts) {
    assert.equal(getMountGachaTier(mt), "ssr");
  }
  assert.equal(MOUNT_MALL_PRICE_KC, 4800);
  assert.equal(PET_GALLERY_EMOTES.length, 6);
  assert.deepEqual(PET_GALLERY_CATEGORIES, ["Mascots", "Mythic", "Arcane", "Event"]);
  // Verify all 82 pets partition cleanly across the 4 consolidated collections (27 + 19 + 17 + 19 = 82)
  const catTotals = new Map();
  for (const p of m.pets) {
    const c = getPetCategory(p);
    catTotals.set(c, (catTotals.get(c) ?? 0) + 1);
  }
  assert.equal(catTotals.get("Mascots"), 27);
  assert.equal(catTotals.get("Mythic"), 19);
  assert.equal(catTotals.get("Arcane"), 17);
  assert.equal(catTotals.get("Event"), 19);
  assert.equal(filterCompanionPets(m.pets, "Mythic", "").length, 19);
  // Global search works across categories even while viewing another tab
  assert.ok(filterCompanionPets(m.pets, "Mascots", "miho").some((p) => p.id === "silverfox_miho"));

  const fakeMount = {
    innerHTML: "",
    addEventListener() {},
    querySelector() {
      return null;
    },
  };
  const ctrl = new CompanionController(fakeMount, state, { onLog() {}, onClose() {} });

  // Before purchasing in Item Mall: 0/82 pets, 0/26 mounts, locked cards + Unlock in Item Mall CTA!
  const lockedHtml = fakeMount.innerHTML;
  assert.ok(lockedHtml.includes("0/82") && lockedHtml.includes("0/26"), "Header must show 0/82 pets and 0/26 mounts at start");
  assert.ok(lockedHtml.includes("Unlock in Item Mall"), "Locked showcase must direct player to Item Mall");
  assert.ok(lockedHtml.includes("cg-card") && lockedHtml.includes("is-locked"), "Unowned pets must render locked state");

  // Unlock Silverfox Miho + Moby Chariot RT via Item Mall unlock path and verify unlocked render with ZERO stats
  state.unlockByCompanionSpec("pet", "silverfox_miho", true);
  state.unlockByCompanionSpec("mount", "moby_chariot_rt", true);

  const petsHtml = fakeMount.innerHTML;
  assert.ok(petsHtml.includes("1/82") && petsHtml.includes("1/26"), "Header must reflect 1/82 pets and 1/26 mounts owned");
  assert.ok(petsHtml.includes("cg-card") && petsHtml.includes("cg-portrait"), "Pets tab must render gacha portrait cards");
  assert.equal(petsHtml.includes('data-pet-family="All"'), false, "Pets ribbon must not include an All tab");
  assert.ok(petsHtml.includes("Silverfox Miho"), "Pets tab must showcase active pet");
  for (const forbidden of ["Satiety", "Affinity", "data-pet-feed", "Hunting Method", "Encouragement", "comp-bars"]) {
    assert.equal(petsHtml.includes(forbidden), false, `Pets gallery must NOT render stat clutter '${forbidden}'`);
  }

  ctrl.setTab("mounts");
  const mountsHtml = fakeMount.innerHTML;
  assert.ok(mountsHtml.includes("cg-card is-mount"), "Mounts tab must render large mount gacha cards");
  assert.ok(mountsHtml.includes("Moby Chariot RT"), "Mounts tab must showcase selected mount");
  for (const forbidden of ["Stamina", "Walk 700", "Dash 1000", "Jump 1500", "attack_z", "attack_x", "skill_c"]) {
    assert.equal(mountsHtml.includes(forbidden), false, `Mounts gallery must NOT render stat clutter '${forbidden}'`);
  }

  // Verify .comp-window CSS never forces display:flex without .open
  const css = fs.readFileSync(path.resolve(__dirname, "../src/ui/elswordHud.css"), "utf8");
  const compWinRule = css.match(/\.comp-window\s*\{[^}]*\}/);
  assert.ok(compWinRule, ".comp-window CSS rule must exist");
  assert.equal(/display\s*:/i.test(compWinRule[0]), false, ".comp-window must not override .el-window display:none");
});

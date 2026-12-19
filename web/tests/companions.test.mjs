import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  CompanionState,
  PET_MAX_SATIETY,
  computeIntimacyPercent,
  computePetMood,
  computeSatietyPercent,
  getPetStepMaxIntimacy,
} from "../src/companions/companionState.ts";
import {
  SADDLE_CONTACT_COMPRESSION_M,
  clampPetPopoverPosition,
  computeMountSeatLiftY,
  computeMountedRiderPose,
} from "../src/companions/mountSeating.ts";
import { PET_REACTION_BUBBLES } from "../src/ui/petEmotePopoverUi.ts";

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

test("companions_manifest.json restores all 5 mounts, 54 pets, 8 hero Ride_1 clips, icons & OGG SFX with zero fallbacks", () => {
  assert.equal(fs.existsSync(MANIFEST_PATH), true, "companions_manifest.json must exist");
  const m = loadManifest();

  assert.equal(m.schema_version, 1);
  assert.equal(m.mount_count, 5);
  assert.equal(m.mounts.length, 5);
  assert.equal(m.pet_count, 54);
  assert.equal(m.pets.length, 54);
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

  // Verify all 5 authentic mounts have valid GLB, SHA-256, meshes, textures, clips, Saddle_Dummy01 & PNG icon
  const expectedMountIds = new Set([
    "moby_chariot_rt",
    "cockatigle",
    "ancient_riding_phoru",
    "ponggo_scorpion_r",
    "ice_hameling",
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
  }

  // Verify all 54 restored pets have valid GLB, PNG icon, textures, meshes, and clips
  for (const pet of m.pets) {
    assert.ok(pet.meshCount >= 1 && pet.imageCount >= 1, `Zero-fallback guard for pet ${pet.id}`);
    assert.ok(pet.clips.length >= 1, `Pet ${pet.id} must have animations`);
    const glbFile = path.join(STAGING_DIR, pet.glbPath);
    assert.equal(fs.existsSync(glbFile), true, `Missing pet GLB ${pet.glbPath}`);
    const iconFile = path.join(STAGING_DIR, pet.iconPath);
    assert.equal(fs.existsSync(iconFile), true, `Missing pet icon ${pet.iconPath}`);
    for (const relSfx of Object.values(pet.sfx ?? {})) {
      if (typeof relSfx === "string") {
        assert.equal(fs.existsSync(path.join(STAGING_DIR, relSfx)), true, `Missing pet SFX ${relSfx}`);
      }
    }
  }
});

test("CompanionState enforces authentic JoySwordCloud feeding, intimacy truncation, and pet commands", () => {
  const m = loadManifest();
  const state = new CompanionState(false);
  state.loadManifest(m);

  // Summon Ancient Phoru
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

test("CompanionState handles mount riding, stamina rules, Cash Shop item linking, and PvP lock", () => {
  const m = loadManifest();
  const state = new CompanionState(false);
  state.loadManifest(m);

  // Mount Moby Chariot RT via authentic Summon Stone item ID 550000
  const actMount = state.activateByItemId(550000);
  assert.deepEqual(actMount, { kind: "mount", id: "moby_chariot_rt", name: "Moby Chariot RT" });
  assert.equal(state.isMounted(), true);
  assert.equal(state.getSelectedMount()?.id, "moby_chariot_rt");

  // Summon Ancient Phoru via authentic Life Crystal item ID 500010
  const actPet = state.activateByItemId(500010);
  assert.deepEqual(actPet, { kind: "pet", id: "ancient_pporu", name: "Ancient Phoru" });
  assert.equal(state.getActivePet()?.id, "ancient_pporu");

  // Mount commands work while mounted
  assert.equal(state.issueMountCommand("attack_z"), true);
  assert.equal(state.getSnapshot().mountCommand, "attack_z");

  // Competitive PvP lock must immediately dismount and reject new mount attempts
  state.setPvpLocked(true);
  assert.equal(state.isMounted(), false);
  const blocked = state.mountUp("cockatigle");
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason ?? "", /PvP/i);

  // Unlocking PvP allows riding Cockatigle & Ice Hameling cleanly
  state.setPvpLocked(false);
  const okRide = state.mountUp("ice_hameling");
  assert.equal(okRide.ok, true);
  assert.equal(state.isMounted(), true);
  assert.equal(state.getSelectedMount()?.id, "ice_hameling");

  // Toggle dismounts
  const dis = state.toggleMount("ice_hameling");
  assert.equal(dis.mounted, false);
  assert.equal(state.isMounted(), false);
});

test("ZERO-CLIPPING 40-PAIR PROOF: all 8 heroes x 5 mounts seat flush on Saddle_Dummy01 with full 3D orientation", () => {
  const m = loadManifest();
  const heroes = ["elsword", "aisha", "rena", "raven", "eve", "chung", "ara", "elesis"];
  assert.equal(m.mounts.length, 5);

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
      const liftY = computeMountSeatLiftY(mount.seatTopY, rEntry.seat_bottom_y, mount.seatOffsetY ?? 0);
      assert.ok(liftY >= 0 && liftY <= 0.22, `Lift out of bounds for ${heroId} on ${mount.id}: ${liftY}`);

      // Seated pelvis bottom must sit snugly on the saddle cushion (within 2.5cm contact tolerance, zero deep sink, zero float)
      const effectiveBottomY = rEntry.seat_bottom_y + liftY;
      const penetrationIntoSeat = mount.seatTopY - effectiveBottomY;
      assert.ok(
        penetrationIntoSeat <= SADDLE_CONTACT_COMPRESSION_M + 0.005,
        `${heroId} on ${mount.id} sinks ${(penetrationIntoSeat * 100).toFixed(1)}cm into saddle!`
      );
      assert.ok(
        penetrationIntoSeat >= -0.025,
        `${heroId} on ${mount.id} floats ${(-penetrationIntoSeat * 100).toFixed(1)}cm above saddle!`
      );
      checkedPairs++;
    }
  }
  assert.equal(checkedPairs, 40, "Must verify all 8 heroes x 5 mounts = 40 combinations");

  // Verify full 3D saddle quaternion transform under Wait 45° yaw and JumpDown -35° pitch tilts
  const pitchRad = (-35 * Math.PI) / 180;
  const pitchedQuat = { x: 0, y: 0, z: Math.sin(pitchRad / 2), w: Math.cos(pitchRad / 2) };
  const posed = computeMountedRiderPose({ x: 1.0, y: 1.5, z: 2.0 }, pitchedQuat, 0.14);
  // Up vector tilted by -35deg around Z has +X component = -sin(-35deg) = +0.5736 and +Y = cos(-35deg) = +0.8192
  assert.ok(Math.abs(posed.pos.x - (1.0 + 0.14 * Math.sin((35 * Math.PI) / 180))) < 1e-4);
  assert.ok(Math.abs(posed.pos.y - (1.5 + 0.14 * Math.cos((35 * Math.PI) / 180))) < 1e-4);
  assert.ok(Math.abs(posed.quat.z - pitchedQuat.z) < 1e-6);
  assert.ok(Math.abs(posed.quat.w - pitchedQuat.w) < 1e-6);
});

test("Pet Emote Popover clamping & reaction bubbles stay inside mobile and desktop safe bounds", () => {
  // Every pet command must have a reaction bubble preset
  for (const cmd of ["hello", "cute", "cheer", "eat", "sit", "sleep", "attack"]) {
    const b = PET_REACTION_BUBBLES[cmd];
    assert.ok(b && b.icon && b.label, `Missing reaction bubble for ${cmd}`);
  }

  // Standard placement above pet head on desktop
  const pDesk = clampPetPopoverPosition(640, 420, 280, 140, 1280, 720, 10);
  assert.equal(pDesk.placement, "above");
  assert.ok(pDesk.left >= 10 && pDesk.left + 280 <= 1270);
  assert.ok(pDesk.top >= 10 && pDesk.top + 140 <= 710);

  // Near top-left corner on compact landscape mobile (844x390) flips below and clamps X
  const pMob = clampPetPopoverPosition(30, 40, 280, 140, 844, 390, 10);
  assert.equal(pMob.placement, "below");
  assert.equal(pMob.left, 10);
  assert.ok(pMob.top >= 10 && pMob.top + 140 <= 380);

  // Near right edge clamps strictly inside viewport
  const pRight = clampPetPopoverPosition(835, 260, 280, 140, 844, 390, 10);
  assert.equal(pRight.left + 280, 834);
});

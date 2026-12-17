import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildFighterHurtbox,
  buildPlayerActiveHitbox,
  testHitboxVsHurtbox,
} from "../src/pvp/combatHitbox.ts";
import { EpicNpcBrain } from "../src/pvp/epicNpc/epicNpcBrain.ts";
import { PvpState } from "../src/pvp/pvpState.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, "../../staging/assets");
const EPIC_MANIFEST_PATH = path.join(ASSETS_DIR, "pvp_epic_npcs_manifest.json");
const PVP_MANIFEST_PATH = path.join(ASSETS_DIR, "pvp_manifest.json");

function makePlayerPose(overrides = {}) {
  return {
    pos: [-860, 480, 0],
    vel: [0, 0, 0],
    line_index: 0,
    on_ground: true,
    is_right: true,
    anim_clip: "Wait",
    anim_time: 0,
    anim_speed: 1,
    anim_loop: true,
    action_seq: 1,
    tangent: [1, 0, 0],
    udp_state: 0,
    mp: 300,
    max_mp: 300,
    cooldowns: [0, 0, 0, 0, 0, 0, 0, 0],
    awakened_secs: 0,
    armageddon_secs: 0,
    armageddon_max_secs: 0,
    attack_active: false,
    hit_triggered: false,
    hit_count: 0,
    camera_shake: 0,
    active_action_name: "",
    is_special_active: false,
    activation_notice: "",
    ...overrides,
  };
}

test("pvp_epic_npcs_manifest.json exports all 4 official Epic PvP Hero NPCs (Low, Edan, Lime, Penensio) with valid GLBs and KAC clips", () => {
  assert.ok(fs.existsSync(EPIC_MANIFEST_PATH), "staging/assets/pvp_epic_npcs_manifest.json must exist");
  const manifest = JSON.parse(fs.readFileSync(EPIC_MANIFEST_PATH, "utf8"));
  assert.equal(manifest.epic_npc_count, 4);
  assert.deepEqual(
    manifest.epic_npcs.map((e) => e.id),
    ["low", "edan", "lime", "penensio"]
  );

  for (const npc of manifest.epic_npcs) {
    const glbFile = path.join(ASSETS_DIR, npc.glb_path);
    assert.ok(fs.existsSync(glbFile), `Missing Epic NPC GLB: ${npc.glb_path}`);
    const rawGlb = fs.readFileSync(glbFile);
    assert.equal(rawGlb.subarray(0, 4).toString("ascii"), "glTF");
    assert.ok(npc.glb_bytes > 1_000_000, `Epic NPC GLB unexpectedly tiny for ${npc.id}: ${npc.glb_bytes}`);

    // STRICT SKINNING REGRESSION GUARD:
    // Every SkinnedMesh in every Epic NPC GLB MUST bind to real skeleton joints (maxJoint > 0),
    // preventing foreign-skeleton Hyper capes (`Weapon1`) from collapsing to joint 0 / floor!
    const jsonLen = rawGlb.readUInt32LE(12);
    const gltf = JSON.parse(rawGlb.subarray(20, 20 + jsonLen).toString("utf8"));
    const binStart = 28 + jsonLen;
    for (const node of gltf.nodes) {
      if (node.mesh === undefined || node.skin === undefined) continue;
      const mesh = gltf.meshes[node.mesh];
      let maxJoint = 0;
      for (const prim of mesh.primitives) {
        const acc = gltf.accessors[prim.attributes.JOINTS_0];
        const bv = gltf.bufferViews[acc.bufferView];
        const off = binStart + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
        for (let i = 0; i < acc.count * 4; i++) {
          const j = rawGlb.readUInt16LE(off + i * 2);
          if (j > maxJoint) maxJoint = j;
        }
      }
      assert.ok(
        maxJoint > 0,
        `Epic NPC ${npc.id} SkinnedMesh '${node.name}' is pinned to joint 0 (floor collapse defect)!`
      );
    }

    assert.ok(Object.keys(npc.clips).length >= 20, `Expected >= 20 KAC clips for ${npc.id}`);
    for (const reqClip of ["Wait", "Walk", "Dash", "ComboZ1", "DamageSmallFront"]) {
      assert.ok(npc.clips[reqClip] > 0, `Missing core clip ${reqClip} on Epic NPC ${npc.id}`);
    }
    assert.equal(npc.signature_skills.length, 3);
    for (const sk of npc.signature_skills) {
      assert.ok(npc.clips[sk.clip] > 0, `Missing signature skill clip ${sk.clip} on Epic NPC ${npc.id}`);
    }
  }
});

test("Solo PvP Queue automatically spawns an Official Epic NPC challenger (random or explicitly chosen)", () => {
  const pvpManifest = JSON.parse(fs.readFileSync(PVP_MANIFEST_PATH, "utf8"));
  const epicManifest = JSON.parse(fs.readFileSync(EPIC_MANIFEST_PATH, "utf8"));
  const state = new PvpState(pvpManifest, false, epicManifest.epic_npcs);

  // Random solo queue assigns an Epic NPC
  state.startQueue({ serverBacked: false });
  assert.equal(state.tick(4.0, 1), "match_found");
  const pending = state.getSnapshot().pendingMatch;
  assert.ok(pending !== null);
  assert.ok(pending.epicNpc !== null, "Solo player queue MUST assign an Epic PvP Hero NPC");
  assert.ok(pending.opponents[0].includes(pending.epicNpc.name));

  // Explicit challenger selection (Edan)
  state.cancelQueue();
  state.setSelectedEpicNpc("edan");
  state.startQueue({ serverBacked: false });
  state.tick(4.0, 99);
  assert.equal(state.getSnapshot().pendingMatch?.epicNpc?.id, "edan");
});

test("EpicNpcBrain pursues player along real Wally's Castle Roof LineMap, trades hits, and settles KO & Victory", () => {
  const epicManifest = JSON.parse(fs.readFileSync(EPIC_MANIFEST_PATH, "utf8"));
  const wallyLm = JSON.parse(
    fs.readFileSync(path.join(ASSETS_DIR, "pvp/stages/wally_castle_roof.linemap.json"), "utf8")
  );
  const lowSpec = epicManifest.epic_npcs.find((e) => e.id === "low");
  assert.ok(lowSpec);

  const brain = new EpicNpcBrain({
    spec: lowSpec,
    segments: wallyLm.segments,
    spawnPos: wallyLm.blue_spawns[0].pos,
    landHeight: wallyLm.land_height,
    winKills: 1,
    playerMaxHp: 11250,
  });

  const playerPose = makePlayerPose({ pos: [...wallyLm.red_spawns[0].pos] });
  const initialDist = Math.abs(brain.getPose().pos[0] - playerPose.pos[0]);

  // Step ~5.4s so Low finishes intro, traverses the multi-tier Wally's Castle Roof, and attacks the player
  let sawPlayerDamaged = false;
  for (let i = 0; i < 180; i++) {
    const res = brain.step(0.03, playerPose);
    if (res.playerTookDamage > 0) sawPlayerDamaged = true;
  }
  const afterDist = Math.abs(brain.getPose().pos[0] - playerPose.pos[0]);
  assert.ok(afterDist < initialDist - 300, `Expected Low to close distance (${initialDist} -> ${afterDist})`);
  assert.ok(sawPlayerDamaged, "Expected Epic NPC Low to land melee/skill hits when player stands still");

  // Now test full-window player melee hit (hit_triggered=false, attack_active=true) connects cleanly!
  const npcNow = brain.getPose();
  const meleeHit = brain.step(
    0.03,
    makePlayerPose({
      pos: [npcNow.pos[0] - 110, npcNow.pos[1], npcNow.pos[2]],
      is_right: true,
      attack_active: true,
      hit_triggered: false, // Must still connect anywhere inside active hitbox window!
      is_special_active: false,
      anim_clip: "ComboZ1",
      action_seq: 9,
    })
  );
  assert.ok(meleeHit.npcTookDamage > 0, "Full-window player melee hitbox must deal damage even when hit_triggered=false");
  assert.ok(meleeHit.debugBoxes.playerHitbox !== null);

  // Now player strikes Low repeatedly with Special Actives until KO & Victory!
  let totalDmg = 0;
  let seq = 10;
  let finalRes = null;
  for (let i = 0; i < 60; i++) {
    const npcPos = brain.getPose().pos;
    const attackPose = makePlayerPose({
      pos: [npcPos[0] - 120, npcPos[1], npcPos[2]],
      is_right: true,
      attack_active: true,
      hit_triggered: true,
      is_special_active: true,
      action_seq: ++seq,
      awakened_secs: 20,
    });
    const res = brain.step(0.04, attackPose);
    totalDmg += res.npcTookDamage;
    // Wait out brief hitstun/i-frames between hits
    for (let j = 0; j < 25; j++) {
      finalRes = brain.step(0.04, makePlayerPose({ pos: [npcPos[0] - 120, npcPos[1], npcPos[2]] }));
    }
    if (brain.matchWinner) break;
  }
  assert.ok(totalDmg >= lowSpec.max_hp, `Expected >= ${lowSpec.max_hp} damage dealt (got ${totalDmg})`);
  assert.equal(brain.redScore, 1);
  assert.equal(brain.matchWinner, "red");
  assert.equal(finalRes?.matchWinner, "red");
});

test("2.5D Hitbox vs Hurtbox intersection handles straight and curved rails accurately", () => {
  const diagTangent = [Math.SQRT1_2, 0, Math.SQRT1_2];
  const attackerPos = [100, 200, 100];
  const hitbox = buildPlayerActiveHitbox({
    pos: attackerPos,
    tangent: diagTangent,
    is_right: true,
    anim_clip: "ComboZ1",
    attack_active: true,
    is_special_active: false,
    awakened_secs: 0,
    active_action_name: "ComboZ1",
  });
  assert.ok(hitbox !== null);

  // Target 140cm ahead along the 45-degree curved rail -> MUST hit
  const inFront = buildFighterHurtbox([100 + 140 * Math.SQRT1_2, 200, 100 + 140 * Math.SQRT1_2], diagTangent);
  assert.equal(testHitboxVsHurtbox(hitbox, inFront).hit, true);

  // Target 250cm behind the attacker -> MUST miss
  const behind = buildFighterHurtbox([100 - 250 * Math.SQRT1_2, 200, 100 - 250 * Math.SQRT1_2], diagTangent);
  assert.equal(testHitboxVsHurtbox(hitbox, behind).hit, false);
});

test("All 5 active playable hero field GLBs contain authentic KOG Damage/Hitstun KAC clips and EpicNpcBrain enforces player hitstun, hitstop, and anti-slide separation", () => {
  for (const heroId of ["elsword", "rena", "raven", "ara", "elesis"]) {
    const glbPath = path.join(ASSETS_DIR, `lobby/field_${heroId}.glb`);
    const raw = fs.readFileSync(glbPath);
    const jsonLen = raw.readUInt32LE(12);
    const gltf = JSON.parse(raw.subarray(20, 20 + jsonLen).toString("utf8"));
    const clipNames = new Set((gltf.animations ?? []).map((a) => a.name));
    for (const dmgClip of ["DamageSmallFront", "DamageBigFront", "DamageAirDown", "DamageDownFront", "DamageStandUpFront"]) {
      assert.ok(clipNames.has(dmgClip), `field_${heroId}.glb missing authentic KOG hitstun clip '${dmgClip}'`);
    }
  }

  const epicManifest = JSON.parse(fs.readFileSync(EPIC_MANIFEST_PATH, "utf8"));
  const trainLm = JSON.parse(
    fs.readFileSync(path.join(ASSETS_DIR, "pvp/stages/training_room.linemap.json"), "utf8")
  );
  const edanSpec = epicManifest.epic_npcs.find((e) => e.id === "edan");
  assert.ok(edanSpec);

  const brain = new EpicNpcBrain({
    spec: edanSpec,
    segments: trainLm.segments,
    spawnPos: [trainLm.spawn[0] + 130, trainLm.spawn[1], trainLm.spawn[2]],
    landHeight: trainLm.land_height,
    winKills: 3,
  });

  const playerPose = makePlayerPose({ pos: [...trainLm.spawn] });
  let hitRes = null;
  let minSepObserved = Infinity;
  for (let i = 0; i < 90; i++) {
    const res = brain.step(0.03, playerPose);
    const sep = Math.abs(res.npcPose.pos[0] - playerPose.pos[0]);
    if (sep < minSepObserved) minSepObserved = sep;
    if (res.playerTookDamage > 0 && !hitRes) {
      hitRes = res;
      break;
    }
  }
  assert.ok(hitRes !== null, "Edan must hit player in close range");
  assert.ok(hitRes.playerHitstunSecs >= 0.3, `Expected playerHitstunSecs >= 0.3s (got ${hitRes.playerHitstunSecs})`);
  assert.ok(
    hitRes.playerHitstunClip === "DamageSmallFront" ||
      hitRes.playerHitstunClip === "DamageBigFront" ||
      hitRes.playerHitstunClip === "DamageAirDown",
    `Unexpected playerHitstunClip: ${hitRes.playerHitstunClip}`
  );
  assert.ok(hitRes.hitstopSecs > 0, "Expected hitstopSecs > 0 on solid contact");
  assert.ok(minSepObserved >= 80, `Fighters overlapped/slid through each other (minSep=${minSepObserved}cm)`);

  // Verify player cannot hit back while hitstunned
  const blockedCounter = brain.step(
    0.03,
    makePlayerPose({
      pos: [...trainLm.spawn],
      attack_active: true,
      hit_triggered: true,
      action_seq: 99,
    })
  );
  assert.equal(blockedCounter.npcTookDamage, 0, "Player attack must be blocked during hitstun/hitstop");
});

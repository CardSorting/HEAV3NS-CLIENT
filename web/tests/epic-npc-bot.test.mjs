import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  combatFrameData,
  enrichWasmSkillProfileWithFrameData,
} from "../src/pvp/combatFrameData.ts";
import {
  buildFighterHurtbox,
  buildPlayerActiveHitbox,
  classifyAttackReaction,
  testHitboxVsHurtbox,
} from "../src/pvp/combatHitbox.ts";
import { EpicNpcBrain } from "../src/pvp/epicNpc/epicNpcBrain.ts";
import { PvpState } from "../src/pvp/pvpState.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, "../../staging/assets");
const EPIC_MANIFEST_PATH = path.join(ASSETS_DIR, "pvp_epic_npcs_manifest.json");
const PVP_MANIFEST_PATH = path.join(ASSETS_DIR, "pvp_manifest.json");
const FRAMEDATA_MANIFEST_PATH = path.join(ASSETS_DIR, "combat_framedata_manifest.json");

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

    assert.ok(Object.keys(npc.clips).length >= 24, `Expected >= 24 KAC clips for ${npc.id}`);
    for (const reqClip of [
      "Wait",
      "Walk",
      "Dash",
      "ComboZ1",
      "DamageSmallFront",
      "DamageBigFront",
      "DamageAirUp",
      "DamageAirSmall",
      "DamageAirFall",
      "DamageAirDown",
      "DamageAirDownLanding",
      "DamageDownFront",
      "DamageStandUpFront",
    ]) {
      assert.ok(npc.clips[reqClip] > 0, `Missing core/aerial damage clip ${reqClip} on Epic NPC ${npc.id}`);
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

  // Step back briefly so Low's grounded ZZZ combo hitstun expires cleanly before testing player counter-attack
  for (let i = 0; i < 25; i++) {
    const r = brain.step(
      0.03,
      makePlayerPose({ pos: [brain.getPose().pos[0] - 420, brain.getPose().pos[1], brain.getPose().pos[2]] })
    );
    if (r.playerHitstunSecs <= 0 && r.hitstopSecs <= 0) break;
  }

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
      in_hitstun: false,
      action_seq: ++seq,
      awakened_secs: 20,
    });
    const res = brain.step(0.04, attackPose);
    totalDmg += res.npcTookDamage;
    // Space out briefly so hitstop + hit cooldown clear between casts
    for (let j = 0; j < 25; j++) {
      finalRes = brain.step(
        0.04,
        makePlayerPose({ pos: [npcPos[0] - 420, npcPos[1], npcPos[2]], in_hitstun: false })
      );
      if (finalRes.npcPose.aiState === "walk" || finalRes.npcPose.aiState === "dash") break;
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
    for (const dmgClip of [
      "DamageSmallFront",
      "DamageBigFront",
      "DamageAirUp",
      "DamageAirSmall",
      "DamageAirFall",
      "DamageAirDown",
      "DamageAirDownLanding",
      "DamageDownFront",
      "DamageStandUpFront",
    ]) {
      assert.ok(clipNames.has(dmgClip), `field_${heroId}.glb missing authentic KOG ground/aerial hitstun clip '${dmgClip}'`);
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
  assert.ok(hitRes.playerHitReaction !== null, "Expected authoritative playerHitReaction payload for WASM");
  assert.ok(
    hitRes.playerHitstunClip === "DamageSmallFront" ||
      hitRes.playerHitstunClip === "DamageBigFront" ||
      hitRes.playerHitstunClip === "DamageAirUp" ||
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
      in_hitstun: true,
      action_seq: 99,
    })
  );
  assert.equal(blockedCounter.npcTookDamage, 0, "Player attack must be blocked during hitstun/hitstop");
});

test("Aerial launch, mid-air juggle (DamageAirSmall), single bounce knockdown (DamageAirDownLanding -> DamageDownFront -> DamageStandUpFront), and zero-slide physics work on both EpicNpcBrain and compiled WASM", async () => {
  // 0. Hydrate authentic KOG Lua combat frame-data manifest & verify exact KOG Lua truth!
  assert.ok(fs.existsSync(FRAMEDATA_MANIFEST_PATH), "staging/assets/combat_framedata_manifest.json must exist");
  const fdManifest = JSON.parse(fs.readFileSync(FRAMEDATA_MANIFEST_PATH, "utf8"));
  assert.equal(fdManifest.hero_count, 5);
  assert.equal(fdManifest.epic_npc_count, 4);
  assert.ok(fdManifest.total_clips >= 300, `Expected >= 300 authentic KOG combat clips (got ${fdManifest.total_clips})`);
  combatFrameData.loadFromObject(fdManifest);

  // Authentic KOG Lua reactions (verified directly from Elsword_SwordMan.lua / RAVEN_FIGHTER.lua / Lire_ElvenRanger.lua)
  assert.equal(classifyAttackReaction("ComboZ1", "ComboZ1", false, "elsword").reactionType, "flinch");
  assert.equal(classifyAttackReaction("ComboX1", "ComboX1", false, "elsword").reactionType, "heavy");
  assert.equal(classifyAttackReaction("ComboX3a", "Combo XXZ", false, "elsword").reactionType, "launch");
  assert.equal(classifyAttackReaction("ComboX3a", "Combo XXZ", false, "elsword").launchVy, 1800);
  assert.equal(classifyAttackReaction("DashAttackX", "Dash X", false, "elsword").reactionType, "launch");
  assert.equal(classifyAttackReaction("DashAttackX", "Dash X", false, "elsword").launchVy, 1950);
  assert.equal(classifyAttackReaction("ComboZ4a", "Combo ZZZX", false, "elsword").reactionType, "fly_knockdown");
  assert.equal(classifyAttackReaction("ComboZ4", "Combo Z4", false, "elsword").reactionType, "knockdown");
  assert.equal(classifyAttackReaction("ComboZ3a2", "Raven Launcher", false, "raven").reactionType, "launch");
  assert.equal(classifyAttackReaction("DashComboZ2", "Rena Launcher", false, "rena").reactionType, "launch");

  // Verify enrichWasmSkillProfileWithFrameData injects real KOG Lua ATTACK_TIME windows
  const enriched = enrichWasmSkillProfileWithFrameData("elsword", {
    slots: [{ slot: 1, name: "Mega Slash", mp_cost: 100, cooldown: 5, duration: 1.2, clip_name: "SP1a_MegaSlash" }],
  });
  assert.ok((enriched.base_combo_physics?.length ?? 0) >= 10, "Must enrich base combo hit_windows from KOG Lua");

  // 2. Full EpicNpcBrain authentic KOG RT_UP (ComboX3a 1800 cm/s) -> air-juggle -> RT_FLY (ComboZ4a) bounce -> zero-slide down -> standup i-frames!
  const epicManifest = JSON.parse(fs.readFileSync(EPIC_MANIFEST_PATH, "utf8"));
  const trainLm = JSON.parse(
    fs.readFileSync(path.join(ASSETS_DIR, "pvp/stages/training_room.linemap.json"), "utf8")
  );
  const lowSpec = epicManifest.epic_npcs.find((e) => e.id === "low");
  assert.ok(lowSpec);
  assert.ok(lowSpec.clips["ComboX3a"] > 0, "Epic NPC Low must export authentic ComboX3a launcher clip");
  assert.ok(lowSpec.clips["JumpAttackZ"] > 0, "Epic NPC Low must export JumpAttackZ aerial juggle clip");

  const brain = new EpicNpcBrain({
    spec: lowSpec,
    segments: trainLm.segments,
    spawnPos: [trainLm.spawn[0] + 115, trainLm.spawn[1], trainLm.spawn[2]],
    landHeight: trainLm.land_height,
    winKills: 3,
  });

  // Finish intro grace (~1.0s)
  for (let i = 0; i < 36; i++) {
    brain.step(0.03, makePlayerPose({ pos: [trainLm.spawn[0] - 400, trainLm.spawn[1], trainLm.spawn[2]] }), "elsword");
  }

  const baseY = brain.getPose().pos[1];
  // Hit 1: Authentic Elsword RT_UP Launcher ComboX3a (vy=1800) lifts NPC > 260 cm!
  const launchRes = brain.step(
    0.02,
    makePlayerPose({
      pos: [brain.getPose().pos[0] - 110, baseY, brain.getPose().pos[2]],
      is_right: true,
      attack_active: true,
      anim_clip: "ComboX3a",
      active_action_name: "Combo XXZ",
      action_seq: 50,
    }),
    "elsword"
  );
  assert.equal(launchRes.npcReactionCallout, "LAUNCH!");
  assert.equal(launchRes.npcReactionApplied, "launch");
  assert.equal(launchRes.npcPose.aiState, "air_launch");
  assert.equal(launchRes.npcPose.animClip, "DamageAirUp");

  let maxNpcY = baseY;
  let sawAirFall = false;
  // Step 22 frames (0.44s): passes apex (~0.32s) into DamageAirFall while cleanly airborne at eye level.
  for (let i = 0; i < 22; i++) {
    const r = brain.step(0.02, makePlayerPose({ pos: [brain.getPose().pos[0] - 110, baseY, brain.getPose().pos[2]] }), "elsword");
    maxNpcY = Math.max(maxNpcY, r.npcPose.pos[1]);
    if (r.npcPose.animClip === "DamageAirFall") sawAirFall = true;
  }
  const liftCm = maxNpcY - baseY;
  assert.ok(
    liftCm > 160 && liftCm < 320,
    `Authentic RT_UP Launcher must lift NPC into eye-level 160..320cm PvP juggle arc (got +${liftCm.toFixed(1)}cm)`
  );
  assert.ok(sawAirFall, "Launched NPC must transition from DamageAirUp to DamageAirFall past apex");

  // Hit 2: Mid-air ComboZ1 automatically upgrades to air-juggle (DamageAirSmall, AIR COMBO!)
  const midAirNpc = brain.getPose();
  const juggleRes = brain.step(
    0.02,
    makePlayerPose({
      pos: [midAirNpc.pos[0] - 100, midAirNpc.pos[1] - 20, midAirNpc.pos[2]],
      is_right: true,
      attack_active: true,
      anim_clip: "ComboZ1",
      active_action_name: "ComboZ1",
      action_seq: 51,
    }),
    "elsword"
  );
  assert.equal(juggleRes.npcReactionCallout, "AIR COMBO!");
  assert.equal(juggleRes.npcPose.aiState, "air_juggle");
  assert.equal(juggleRes.npcPose.animClip, "DamageAirSmall");

  // Clear hitstop + hit cooldown, then Hit 3: Authentic RT_FLY finisher (ComboZ4a) -> bounce -> zero-slide down -> standup i-frames!
  for (let i = 0; i < 12; i++) {
    brain.step(0.02, makePlayerPose({ pos: [brain.getPose().pos[0] - 100, baseY, brain.getPose().pos[2]] }), "elsword");
  }
  const airNpc2 = brain.getPose();
  const kdRes = brain.step(
    0.02,
    makePlayerPose({
      pos: [airNpc2.pos[0] - 100, airNpc2.pos[1] - 10, airNpc2.pos[2]],
      is_right: true,
      attack_active: true,
      anim_clip: "ComboZ4a",
      active_action_name: "Combo ZZZX",
      action_seq: 52,
    }),
    "elsword"
  );
  assert.equal(kdRes.npcReactionCallout, "KNOCKDOWN!");
  assert.equal(kdRes.npcReactionApplied, "fly_knockdown");
  assert.equal(kdRes.npcPose.aiState, "knockdown_air");
  assert.equal(kdRes.npcPose.animClip, "DamageAirDown");

  let sawBounce = false;
  let sawSlam = false;
  let sawDownGround = false;
  let downX0 = null;
  let downMaxDrift = 0;
  let sawStandup = false;
  for (let i = 0; i < 220; i++) {
    const r = brain.step(0.02, makePlayerPose({ pos: [trainLm.spawn[0] - 500, baseY, trainLm.spawn[2]] }), "elsword");
    if (r.npcGroundSlammed) sawSlam = true;
    if (r.npcPose.animClip === "DamageAirDownLanding") sawBounce = true;
    if (r.npcPose.aiState === "down_ground") {
      sawDownGround = true;
      assert.equal(r.npcPose.animClip, "DamageDownFront");
      if (downX0 === null) downX0 = r.npcPose.pos[0];
      downMaxDrift = Math.max(downMaxDrift, Math.abs(r.npcPose.pos[0] - downX0));
    }
    if (r.npcPose.aiState === "standup") {
      sawStandup = true;
      assert.equal(r.npcPose.animClip, "DamageStandUpFront");
      assert.ok(r.npcPose.invulnerableSecs > 0, "Stand-up must grant wake-up i-frames");
      assert.equal(r.npcPose.kdGauge, 0, "Stand-up must reset KD gauge to 0");
      break;
    }
  }
  assert.ok(sawBounce, "Hard knockdown must play DamageAirDownLanding on bounce");
  assert.ok(sawSlam, "Hard knockdown touchdown must fire npcGroundSlammed for 3D slam FX");
  assert.ok(sawDownGround, "Hard knockdown must settle into DamageDownFront");
  assert.ok(downMaxDrift < 0.01, `Downed NPC must have zero ground slide (got drift=${downMaxDrift})`);
  assert.ok(sawStandup, "Downed NPC must wake up via DamageStandUpFront");

  // 3. Direct compiled WASM binary verification (`session_apply_hit_reaction` + `fly_knockdown` + `ground_slammed`)
  const wasmPath = path.resolve(__dirname, "../public/wasm/elsword_client_core.wasm");
  assert.ok(fs.existsSync(wasmPath), "Compiled elsword_client_core.wasm must exist");
  const wasmBytes = fs.readFileSync(wasmPath);
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const ex = instance.exports;
  assert.equal(typeof ex.session_apply_hit_reaction, "function", "WASM must export session_apply_hit_reaction");
  assert.equal(typeof ex.session_reset_hit_reaction, "function", "WASM must export session_reset_hit_reaction");

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const callJson = (fn, payload) => {
    const bytes = enc.encode(JSON.stringify(payload));
    const ptr = ex.wasm_alloc(bytes.length || 1);
    new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
    fn(ptr, bytes.length);
    ex.wasm_free(ptr, bytes.length || 1);
    const outPtr = ex.wasm_last_out_ptr();
    const outLen = ex.wasm_last_out_len();
    return JSON.parse(dec.decode(new Uint8Array(ex.memory.buffer, outPtr, outLen).slice()));
  };

  const segBytes = enc.encode(JSON.stringify(trainLm.segments));
  const segPtr = ex.wasm_alloc(segBytes.length);
  new Uint8Array(ex.memory.buffer, segPtr, segBytes.length).set(segBytes);
  ex.session_load_linemap(trainLm.world_id, segPtr, segBytes.length, trainLm.spawn[0], trainLm.spawn[1], trainLm.spawn[2]);
  ex.wasm_free(segPtr, segBytes.length);

  const wasmLaunch = callJson(ex.session_apply_hit_reaction, {
    kind: "launch",
    dir_x: -1,
    vx: 740,
    vy: 1800,
    stun_secs: 0.4,
    kd_add: 15,
  });
  assert.equal(wasmLaunch.in_hitstun, true);
  assert.equal(wasmLaunch.anim_clip, "DamageAirUp");
  assert.equal(wasmLaunch.hit_reaction_phase, "air_launch");

  let wasmMaxY = wasmLaunch.pos[1];
  for (let i = 0; i < 22; i++) {
    const p = callJson(ex.session_step_player, { move_x: 1, sprint: true, jump: true, dt: 0.02 });
    wasmMaxY = Math.max(wasmMaxY, p.pos[1]);
  }
  const wasmLiftCm = wasmMaxY - trainLm.spawn[1];
  assert.ok(
    wasmLiftCm > 160 && wasmLiftCm < 320,
    `WASM RT_UP launch (vy=1800) must lift player into eye-level 160..320cm PvP juggle arc (got +${wasmLiftCm.toFixed(1)}cm)`
  );
});

test("Authentic PvP launch, knockback & KD frequency: grounded ZZZ & Special Actives keep target grounded with 0-KD/tight recoil; only true RT_UP/RT_DOWN/RT_FLY launch or knock down", () => {
  const fdManifest = JSON.parse(fs.readFileSync(FRAMEDATA_MANIFEST_PATH, "utf8"));
  combatFrameData.loadFromObject(fdManifest);

  // 1. Grounded Special Actives MUST classify as heavy (RT_BIG_DAMAGE) with 0 KD — NEVER launch/KD!
  for (const [clip, label, heroId] of [
    ["SP1a_AssaultSlash", "Assault Slash", "elsword"],
    ["SP2a_FlameGeyser", "Flame Geyser", "elsword"],
    ["SP3a_ArmageddonBlade", "Armageddon Blade", "elsword"],
    ["CR_SP1a_SpinningKick", "Spinning Kick", "rena"],
  ]) {
    const spec = classifyAttackReaction(clip, label, true, heroId);
    assert.equal(spec.reactionType, "heavy", `${label} (${clip}) must be grounded heavy hitstun, not ${spec.reactionType}`);
    assert.equal(spec.kdValue, 0, `${label} (${clip}) Special Active must add 0 KD (got ${spec.kdValue})`);
  }

  // 2. Grounded ComboZ1 -> ComboZ2 -> ComboZ3 + Grounded Special Active on EpicNpcBrain stays strictly grounded!
  const epicManifest = JSON.parse(fs.readFileSync(EPIC_MANIFEST_PATH, "utf8"));
  const trainLm = JSON.parse(
    fs.readFileSync(path.join(ASSETS_DIR, "pvp/stages/training_room.linemap.json"), "utf8")
  );
  const lowSpec = epicManifest.epic_npcs.find((e) => e.id === "low");
  assert.ok(lowSpec);

  const brain = new EpicNpcBrain({
    spec: lowSpec,
    segments: trainLm.segments,
    spawnPos: [trainLm.spawn[0] + 115, trainLm.spawn[1], trainLm.spawn[2]],
    landHeight: trainLm.land_height,
    winKills: 3,
  });

  // Finish intro grace
  for (let i = 0; i < 36; i++) {
    brain.step(0.03, makePlayerPose({ pos: [trainLm.spawn[0] - 400, trainLm.spawn[1], trainLm.spawn[2]] }), "elsword");
  }

  const startX = brain.getPose().pos[0];
  const baseY = brain.getPose().pos[1];

  // Grounded Special Active: Assault Slash must keep Low grounded with 0 KD!
  const saRes = brain.step(
    0.02,
    makePlayerPose({
      pos: [brain.getPose().pos[0] - 110, baseY, brain.getPose().pos[2]],
      is_right: true,
      attack_active: true,
      is_special_active: true,
      anim_clip: "SP1a_AssaultSlash",
      active_action_name: "Assault Slash",
      action_seq: 101,
    }),
    "elsword"
  );
  assert.ok(saRes.npcTookDamage > 0, "Assault Slash must deal damage");
  assert.equal(saRes.npcReactionApplied, "heavy", "Assault Slash must apply grounded heavy hitstun");
  assert.equal(saRes.npcPose.aiState, "hitstun", "Assault Slash must keep NPC in grounded hitstun");
  assert.equal(saRes.npcPose.onGround, true, "Assault Slash must NOT launch NPC off ground");
  assert.equal(saRes.npcPose.kdGauge, 0, "Grounded Special Active must add 0 KD");

  // Clear hitstop + hit cooldown
  for (let i = 0; i < 10; i++) {
    brain.step(0.02, makePlayerPose({ pos: [brain.getPose().pos[0] - 110, baseY, brain.getPose().pos[2]] }), "elsword");
  }

  // Grounded ComboZ1 -> ComboZ2 -> ComboZ3 bread-and-butter string: tight melee pushback, zero launch/KD!
  let seq = 110;
  for (const clip of ["ComboZ1", "ComboZ2", "ComboZ3"]) {
    const r = brain.step(
      0.02,
      makePlayerPose({
        pos: [brain.getPose().pos[0] - 105, baseY, brain.getPose().pos[2]],
        is_right: true,
        attack_active: true,
        anim_clip: clip,
        active_action_name: clip,
        action_seq: ++seq,
      }),
      "elsword"
    );
    assert.ok(r.npcTookDamage > 0, `${clip} must connect`);
    assert.equal(r.npcPose.aiState, "hitstun", `${clip} must stay in grounded hitstun (not launch/KD)`);
    assert.equal(r.npcPose.onGround, true, `${clip} must stay grounded`);
    for (let k = 0; k < 8; k++) {
      brain.step(0.02, makePlayerPose({ pos: [brain.getPose().pos[0] - 105, baseY, brain.getPose().pos[2]] }), "elsword");
    }
  }
  const totalPushback = Math.abs(brain.getPose().pos[0] - startX);
  assert.ok(
    totalPushback < 95,
    `Grounded Assault Slash + ZZZ must keep target tightly in melee range (total pushback=${totalPushback.toFixed(1)}cm)`
  );
  assert.ok(
    brain.getPose().kdGauge > 0 && brain.getPose().kdGauge <= 40,
    `Grounded ZZZ should only accumulate moderate KD (got ${brain.getPose().kdGauge})`
  );

  // Intentional RT_DOWN finisher (ComboZ4) must deliver a crisp LOW ground-skimming knockdown (< 100cm lift)!
  const z4Res = brain.step(
    0.02,
    makePlayerPose({
      pos: [brain.getPose().pos[0] - 105, baseY, brain.getPose().pos[2]],
      is_right: true,
      attack_active: true,
      anim_clip: "ComboZ4",
      active_action_name: "ComboZ4",
      action_seq: ++seq,
    }),
    "elsword"
  );
  assert.equal(z4Res.npcReactionApplied, "knockdown");
  assert.equal(z4Res.npcPose.aiState, "knockdown_air");
  let z4MaxY = baseY;
  for (let i = 0; i < 40; i++) {
    const r = brain.step(0.02, makePlayerPose({ pos: [trainLm.spawn[0] - 500, baseY, trainLm.spawn[2]] }), "elsword");
    z4MaxY = Math.max(z4MaxY, r.npcPose.pos[1]);
  }
  const z4Lift = z4MaxY - baseY;
  assert.ok(
    z4Lift > 15 && z4Lift < 105,
    `Grounded RT_DOWN knockdown must be low ground-skimming arc (15..105cm), not sky-rocket (got +${z4Lift.toFixed(1)}cm)`
  );
});

test("ALL 13 PvP Arena Stages enforce zero vertical/Z teleportation and strict stage wall containment in BOTH compiled WASM and EpicNpcBrain", async () => {
  const pvpManifest = JSON.parse(fs.readFileSync(PVP_MANIFEST_PATH, "utf8"));
  const epicManifest = JSON.parse(fs.readFileSync(EPIC_MANIFEST_PATH, "utf8"));
  const lowSpec = epicManifest.epic_npcs.find((e) => e.id === "low");
  assert.ok(lowSpec);

  // Verify Training Room Blue spawn is on the main sparring floor (Y=240), not corner upper ledge (Y=480)
  const trainLm = JSON.parse(
    fs.readFileSync(path.join(ASSETS_DIR, "pvp/stages/training_room.linemap.json"), "utf8")
  );
  assert.equal(trainLm.blue_spawns[0].pos[1], 240, "Training Room blue spawn must be on main ground floor Y=240");

  const wasmPath = path.resolve(__dirname, "../public/wasm/elsword_client_core.wasm");
  const { instance } = await WebAssembly.instantiate(fs.readFileSync(wasmPath), {});
  const ex = instance.exports;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const callJson = (fn, payload) => {
    const bytes = enc.encode(JSON.stringify(payload));
    const ptr = ex.wasm_alloc(bytes.length || 1);
    new Uint8Array(ex.memory.buffer, ptr, bytes.length).set(bytes);
    fn(ptr, bytes.length);
    ex.wasm_free(ptr, bytes.length || 1);
    const outPtr = ex.wasm_last_out_ptr();
    const outLen = ex.wasm_last_out_len();
    return JSON.parse(dec.decode(new Uint8Array(ex.memory.buffer, outPtr, outLen).slice()));
  };

  for (const st of pvpManifest.stages) {
    const lm = JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, st.linemap_path), "utf8"));
    const walkable = lm.segments.filter((s) => s.line_type === 0);
    const minX = Math.min(...walkable.flatMap((s) => [s.start[0], s.end[0]]));
    const maxX = Math.max(...walkable.flatMap((s) => [s.start[0], s.end[0]]));

    // Load stage into compiled Rust WASM
    const segBytes = enc.encode(JSON.stringify(lm.segments));
    const segPtr = ex.wasm_alloc(segBytes.length);
    new Uint8Array(ex.memory.buffer, segPtr, segBytes.length).set(segBytes);
    ex.session_load_linemap(lm.world_id, segPtr, segBytes.length, lm.spawn[0], lm.spawn[1], lm.spawn[2]);
    ex.wasm_free(segPtr, segBytes.length);

    let prev = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.02 });
    const hasPortal = lm.segments.some((s) => s.line_type === 2);

    // Sprint right 140 frames (2.8s), then sprint left 140 frames, then dash-jump + RT_FLY launch!
    for (let step = 0; step < 300; step++) {
      const dir = step < 140 ? 1 : -1;
      const doJump = step === 40 || step === 180 || step === 250;
      const cur = callJson(ex.session_step_player, {
        move_x: dir,
        sprint: true,
        jump: doJump,
        dt: 0.02,
      });
      assert.ok(
        cur.pos[0] >= minX - 25 && cur.pos[0] <= maxX + 25,
        `Stage '${st.slug}' WASM player clipped outside X bounds [${minX}, ${maxX}]: X=${cur.pos[0].toFixed(1)} at step=${step}`
      );
      if (!hasPortal) {
        const frameDist = Math.hypot(
          cur.pos[0] - prev.pos[0],
          cur.pos[1] - prev.pos[1],
          cur.pos[2] - prev.pos[2]
        );
        assert.ok(
          frameDist < 120,
          `Stage '${st.slug}' WASM player teleported ${frameDist.toFixed(1)}cm in 1 frame (from ${prev.pos.map((v) => v.toFixed(0))} to ${cur.pos.map((v) => v.toFixed(0))})!`
        );
      }
      prev = cur;
    }

    // Verify EpicNpcBrain also stays strictly inside stage bounds with zero teleportation!
    const brain = new EpicNpcBrain({
      spec: lowSpec,
      segments: lm.segments,
      spawnPos: lm.blue_spawns[0].pos,
      landHeight: lm.land_height,
      winKills: 3,
    });
    let prevNpc = brain.getPose();
    for (let step = 0; step < 80; step++) {
      const res = brain.step(0.03, makePlayerPose({ pos: [...lm.spawn], in_hitstun: false }), "elsword");
      const curNpc = res.npcPose;
      assert.ok(
        curNpc.pos[0] >= minX - 25 && curNpc.pos[0] <= maxX + 25,
        `Stage '${st.slug}' Epic NPC clipped outside X bounds [${minX}, ${maxX}]: X=${curNpc.pos[0].toFixed(1)}`
      );
      const npcDist = Math.hypot(
        curNpc.pos[0] - prevNpc.pos[0],
        curNpc.pos[1] - prevNpc.pos[1],
        curNpc.pos[2] - prevNpc.pos[2]
      );
      assert.ok(
        npcDist < 180,
        `Stage '${st.slug}' Epic NPC teleported ${npcDist.toFixed(1)}cm in 1 frame!`
      );
      prevNpc = curNpc;
    }
  }
});

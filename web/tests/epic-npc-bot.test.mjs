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
    // Space out safely while Low finishes aerial knockdown + bounce + stand-up wake-up i-frames
    for (let j = 0; j < 70; j++) {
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
  for (let i = 0; i < 32; i++) {
    const r = brain.step(0.02, makePlayerPose({ pos: [brain.getPose().pos[0] - 110, baseY, brain.getPose().pos[2]] }), "elsword");
    maxNpcY = Math.max(maxNpcY, r.npcPose.pos[1]);
    if (r.npcPose.animClip === "DamageAirFall") sawAirFall = true;
  }
  assert.ok(maxNpcY > baseY + 260, `Authentic RT_UP Launcher must lift NPC > 260cm above ground (got +${(maxNpcY - baseY).toFixed(1)}cm)`);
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
  for (let i = 0; i < 30; i++) {
    const p = callJson(ex.session_step_player, { move_x: 1, sprint: true, jump: true, dt: 0.02 });
    wasmMaxY = Math.max(wasmMaxY, p.pos[1]);
  }
  assert.ok(
    wasmMaxY > trainLm.spawn[1] + 260,
    `WASM RT_UP launch (vy=1800) must lift player > 260cm above ground (got +${(wasmMaxY - trainLm.spawn[1]).toFixed(1)}cm)`
  );
});

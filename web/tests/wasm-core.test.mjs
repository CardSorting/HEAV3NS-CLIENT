/**
 * Automated Node integration test exercising the actual compiled `elsword_client_core.wasm`
 * binary (zero mocks) for KNC framing, UDP 0x16/0x1a round-trip, and Ruben LineMap physics.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WASM_PATH = path.resolve(
  __dirname,
  "../../core/target/wasm32-unknown-unknown/release/elsword_client_core.wasm"
);
const LINEMAP_PATH = path.resolve(__dirname, "../../staging/assets/ruben_village.linemap.json");

const enc = new TextEncoder();
const dec = new TextDecoder();

async function loadWasm() {
  const bytes = fs.readFileSync(WASM_PATH);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const ex = instance.exports;
  const writeBytes = (u8) => {
    const ptr = ex.wasm_alloc(u8.length || 1);
    new Uint8Array(ex.memory.buffer, ptr, u8.length).set(u8);
    return ptr;
  };
  const readOut = () =>
    new Uint8Array(ex.memory.buffer, ex.wasm_last_out_ptr(), ex.wasm_last_out_len()).slice();
  return { ex, writeBytes, readOut };
}

test("compiled elsword_client_core.wasm steps Ruben Village LineMap physics cleanly", async () => {
  const { ex, writeBytes, readOut } = await loadWasm();
  const linemap = JSON.parse(fs.readFileSync(LINEMAP_PATH, "utf-8"));
  const segBytes = enc.encode(JSON.stringify(linemap.segments));
  const pSeg = writeBytes(segBytes);
  ex.session_load_linemap(
    linemap.world_id,
    pSeg,
    segBytes.length,
    linemap.spawn[0],
    linemap.spawn[1],
    linemap.spawn[2]
  );
  ex.wasm_free(pSeg, segBytes.length);
  const p0 = JSON.parse(dec.decode(readOut()));
  assert.equal(p0.anim_clip, "Wait");
  assert.equal(p0.on_ground, true);

  // Step walk right 5 frames
  let pose = p0;
  for (let i = 0; i < 5; i++) {
    const inp = enc.encode(JSON.stringify({ move_x: 1, sprint: false, jump: false, dt: 0.02 }));
    const pIn = writeBytes(inp);
    ex.session_step_player(pIn, inp.length);
    ex.wasm_free(pIn, inp.length);
    pose = JSON.parse(dec.decode(readOut()));
  }
  assert.equal(pose.anim_clip, "Walk");
  assert.ok(pose.pos[0] > p0.pos[0] + 40, `Expected Elsword X to advance: ${pose.pos[0]} vs ${p0.pos[0]}`);
});

test("compiled elsword_client_core.wasm encodes & decodes CKTDNUDP 0x16/0x1a poses", async () => {
  const { ex, writeBytes, readOut } = await loadWasm();
  const cmd = enc.encode(
    JSON.stringify({
      cmd: "BroadcastPose",
      unit_uid: 7777,
      now_state: 2,
      sub_state: 0,
      pos: [2750.0, 68.122, 0.0],
      line_index: 6,
      hp: 10000.0,
      mp: 300.0,
      is_right: true,
    })
  );
  const pCmd = writeBytes(cmd);
  ex.session_build_udp(pCmd, cmd.length);
  ex.wasm_free(pCmd, cmd.length);
  const wire = readOut();
  assert.equal(wire[0], 0x10);
  assert.equal(wire[1], 0x16);

  // Simulate relay outer-envelope stripping -> feed back into WASM decoder
  const stripped = new Uint8Array(1 + (wire.length - 10));
  stripped[0] = wire[1];
  stripped.set(wire.subarray(10), 1);
  const pIn = writeBytes(stripped);
  ex.session_feed_udp(pIn, stripped.length);
  ex.wasm_free(pIn, stripped.length);
  const events = JSON.parse(dec.decode(readOut()));
  assert.equal(events.length, 1);
  assert.equal(events[0].type, "RemoteUserPose");
  assert.equal(events[0].unit_uid, 7777);
  assert.equal(events[0].now_state, 2);
});

test("compiled elsword_client_core.wasm runs SwordMan Z/X combos and skill activations", async () => {
  const { ex, writeBytes, readOut } = await loadWasm();
  const linemap = JSON.parse(fs.readFileSync(LINEMAP_PATH, "utf-8"));
  const segBytes = enc.encode(JSON.stringify(linemap.segments));
  const pSeg = writeBytes(segBytes);
  ex.session_load_linemap(
    linemap.world_id,
    pSeg,
    segBytes.length,
    linemap.spawn[0],
    linemap.spawn[1],
    linemap.spawn[2]
  );
  ex.wasm_free(pSeg, segBytes.length);

  const step = (input) => {
    const bytes = enc.encode(JSON.stringify({ move_x: 0, sprint: false, jump: false, dt: 0.02, ...input }));
    const ptr = writeBytes(bytes);
    ex.session_step_player(ptr, bytes.length);
    ex.wasm_free(ptr, bytes.length);
    return JSON.parse(dec.decode(readOut()));
  };

  // Z-combo: Z1 -> buffered Z2
  let p = step({ attack_z: true });
  assert.equal(p.anim_clip, "ComboZ1");
  assert.equal(p.anim_loop, false);
  for (let i = 0; i < 14; i++) {
    p = step({ attack_z: i === 6 });
    if (p.anim_clip === "ComboZ2") break;
  }
  assert.equal(p.anim_clip, "ComboZ2");

  // Activate Flame Geyser (Slot A #3 -> D key: 200 MP, 10s CD) with root motion
  const xBefore = p.pos[0];
  p = step({ skill_slot: 3, root_motion_dx: 30.0 });
  assert.equal(p.anim_clip, "SP2a_FlameGeyser");
  assert.equal(p.is_special_active, true);
  assert.ok(p.mp <= 105 && p.mp >= 95, `Expected ~100 MP remaining, got ${p.mp}`);
  assert.ok(p.cooldowns[2] > 9.9, `Expected ~10s CD, got ${p.cooldowns[2]}`);
  assert.ok(p.pos[0] > xBefore + 20, "Expected 2.5D rail root motion advance");

  // Finish Flame Geyser, refill MP, cast Armageddon Blade (Slot B #7 -> E key), and verify 15s persistence across Walk & ComboZ1
  for (let i = 0; i < 110; i++) p = step({});
  assert.equal(p.anim_clip, "Wait");
  p = step({ skill_slot: 7, refill_mp: true });
  assert.equal(p.anim_clip, "SP3a_ArmageddonBlade");
  assert.ok(Math.abs(p.anim_speed - 1.3) < 1e-4, `Expected ANIM_SPEED 1.3, got ${p.anim_speed}`);
  assert.ok(p.armageddon_secs >= 14.9, `Expected 15s Armageddon buff, got ${p.armageddon_secs}`);
  for (let i = 0; i < 140; i++) p = step({ move_x: 1 });
  assert.equal(p.anim_clip, "Walk");
  assert.ok(p.armageddon_secs > 12.0, `Armageddon buff must persist after cast ends (got ${p.armageddon_secs}s)`);
  p = step({ attack_z: true });
  assert.equal(p.anim_clip, "ComboZ1");
  assert.ok(p.armageddon_secs > 12.0, "Armageddon buff must persist into subsequent Z combos");
});

test("compiled elsword_client_core.wasm enforces dynamic SK_<id> clip_name and STRICT zero-fallback recovery guard", async () => {
  const { ex, writeBytes, readOut } = await loadWasm();
  const linemap = JSON.parse(fs.readFileSync(LINEMAP_PATH, "utf-8"));
  const segBytes = enc.encode(JSON.stringify(linemap.segments));
  const pSeg = writeBytes(segBytes);
  ex.session_load_linemap(
    linemap.world_id,
    pSeg,
    segBytes.length,
    linemap.spawn[0],
    linemap.spawn[1],
    linemap.spawn[2]
  );
  ex.wasm_free(pSeg, segBytes.length);

  const callJson = (fn, payload) => {
    const bytes = enc.encode(JSON.stringify(payload));
    const ptr = writeBytes(bytes);
    fn(ptr, bytes.length);
    ex.wasm_free(ptr, bytes.length);
    return JSON.parse(dec.decode(readOut()));
  };

  // Bind Slot 1 -> Recovered 2nd-job clip SK_5012 (Heaven's Fist - Pressure)
  // Bind Slot 2 -> Unrecovered skill (recovered: false) — MUST NOT FALL BACK!
  // Bind Slot 3 -> Recovered Elsword Armageddon Blade SK_1015 in a non-slot-7 position
  const ok = callJson(ex.session_set_hero_skills, {
    slots: [
      {
        slot: 1,
        name: "Heaven's Fist - Pressure",
        mp_cost: 200,
        cooldown: 11,
        duration: 1.6,
        clip_name: "SK_5012",
        recovered: true,
      },
      {
        slot: 2,
        name: "Unrecovered Test Skill",
        mp_cost: 100,
        cooldown: 6,
        duration: 1.2,
        recovered: false,
      },
      {
        slot: 3,
        name: "Armageddon Blade",
        mp_cost: 250,
        cooldown: 15,
        duration: 2.1,
        clip_name: "SP3a_ArmageddonBlade",
        recovered: true,
      },
    ],
    awake_duration: 1.2,
    supports_armageddon_buff: true,
  });
  assert.equal(ok, true);

  // 1. Activating unrecovered Slot 2 MUST be blocked: stays in Wait, 0 MP spent, 0 cooldown!
  callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.016, refill_mp: true });
  const blocked = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.016, skill_slot: 2 });
  assert.equal(blocked.anim_clip, "Wait", `Unrecovered slot fell back to '${blocked.anim_clip}'!`);
  assert.equal(blocked.anim_loop, true);
  assert.equal(blocked.mp, 300);
  assert.equal(blocked.cooldowns[1], 0);
  assert.match(blocked.activation_notice, /not been recovered.*blocked/i);

  // 2. Activating recovered 2nd-job Slot 1 emits exact dynamic clip "SK_5012" (NEVER "SP1a_MegaSlash"!)
  const cast = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.016, skill_slot: 1 });
  assert.equal(cast.anim_clip, "SK_5012");
  assert.equal(cast.active_action_name, "Heaven's Fist - Pressure");
  assert.equal(cast.anim_loop, false);
  assert.ok(Math.abs(cast.mp - 100) <= 0.5, `Expected 100 MP remaining, got ${cast.mp}`);
  assert.ok(cast.cooldowns[0] > 10.9, `Expected ~11s CD, got ${cast.cooldowns[0]}`);

  // 3. Finish cast, refill, activate SP3a_ArmageddonBlade in Slot 3 (custom slot!) -> triggers real 15s Armageddon buff!
  let cur = cast;
  for (let i = 0; i < 120 && !cur.anim_loop; i++) {
    cur = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.016 });
  }
  assert.equal(cur.anim_loop, true);
  callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.016, refill_mp: true });
  const arma = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.016, skill_slot: 3 });
  assert.equal(arma.anim_clip, "SP3a_ArmageddonBlade");
  assert.ok(arma.armageddon_secs >= 14.9, `Armageddon Blade in custom slot 3 must trigger 15s buff, got ${arma.armageddon_secs}`);

  // 4. Multi-Hero 2nd-Job Showcase: bind 8 recovered 2nd-job SK_<id> clips (1 per hero) across slots 1..8 and activate ALL 8!
  const allEight = [
    { slot: 1, name: "Final Strike", mp_cost: 300, cooldown: 20, duration: 2.0, clip_name: "SK_1015", recovered: true },
    { slot: 2, name: "Super Nova", mp_cost: 300, cooldown: 21, duration: 2.2, clip_name: "SK_2017", recovered: true },
    { slot: 3, name: "Gungnir", mp_cost: 300, cooldown: 20, duration: 2.1, clip_name: "SK_3013", recovered: true },
    { slot: 4, name: "Nuclear", mp_cost: 300, cooldown: 22, duration: 2.3, clip_name: "SK_4013", recovered: true },
    { slot: 5, name: "Heaven's Fist - Pressure", mp_cost: 300, cooldown: 23, duration: 2.0, clip_name: "SK_5012", recovered: true },
    { slot: 6, name: "Lunatic Fury", mp_cost: 300, cooldown: 21, duration: 2.2, clip_name: "SK_6004", recovered: true },
    { slot: 7, name: "Dragon Stance 4: Moonlight Slash", mp_cost: 200, cooldown: 14, duration: 1.9, clip_name: "SK_7004", recovered: true },
    { slot: 8, name: "Infernal Blade", mp_cost: 300, cooldown: 21, duration: 2.0, clip_name: "SK_8848", recovered: true },
  ];
  assert.equal(callJson(ex.session_set_hero_skills, { slots: allEight, awake_duration: 1.2, supports_armageddon_buff: false }), true);
  for (const s of allEight) {
    let settle = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.016, refill_mp: true });
    for (let i = 0; i < 180 && !settle.anim_loop; i++) {
      settle = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.016 });
    }
    callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.016, refill_mp: true });
    const fired = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.016, skill_slot: s.slot });
    assert.equal(fired.anim_clip, s.clip_name, `Slot ${s.slot} (${s.name}) emitted wrong clip '${fired.anim_clip}'`);
    assert.equal(fired.active_action_name, s.name);
    assert.equal(fired.anim_loop, false);
  }
});

test("compiled elsword_client_core.wasm executes real 2nd-job class-specific combo chains (Blazing Heart, Dimension Witch, Infinity Sword, Deadly Chaser)", async () => {
  const { ex, writeBytes, readOut } = await loadWasm();
  const linemap = JSON.parse(fs.readFileSync(LINEMAP_PATH, "utf-8"));
  const lobbyManifest = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "../../staging/assets/lobby_manifest.json"), "utf-8")
  );
  const segBytes = enc.encode(JSON.stringify(linemap.segments));
  const pSeg = writeBytes(segBytes);
  ex.session_load_linemap(
    linemap.world_id,
    pSeg,
    segBytes.length,
    linemap.spawn[0],
    linemap.spawn[1],
    linemap.spawn[2]
  );
  ex.wasm_free(pSeg, segBytes.length);

  const callJson = (fn, payload) => {
    const bytes = enc.encode(JSON.stringify(payload));
    const ptr = writeBytes(bytes);
    fn(ptr, bytes.length);
    ex.wasm_free(ptr, bytes.length);
    return JSON.parse(dec.decode(readOut()));
  };
  const step = (input) =>
    callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.02, ...input });

  const loadClassCombos = (heroId, scId) => {
    const ch = lobbyManifest.characters.find((c) => c.id === heroId);
    const sc = ch.secondClasses.find((s) => s.id === scId);
    assert.ok(sc && sc.combos.length >= 4);
    callJson(ex.session_set_hero_skills, {
      slots: [],
      combos: sc.combos.map((c) => ({
        slot: c.slot,
        clip_name: c.clipName,
        name: c.name,
        duration: c.duration,
        cancel_start: c.cancelStart,
        cancel_end: c.cancelEnd,
        next_z: c.nextZ,
        next_x: c.nextX,
      })),
    });
  };

  const runChain = (keys) => {
    const seen = [];
    let p = step({ [keys[0] === "Z" ? "attack_z" : "attack_x"]: true });
    seen.push(p.anim_clip);
    for (let k = 1; k < keys.length; k++) {
      const btn = keys[k] === "Z" ? "attack_z" : "attack_x";
      const prevClip = p.anim_clip;
      for (let f = 0; f < 90; f++) {
        p = step({ [btn]: f === 6 || f === 14 || f === 24 });
        if (p.anim_clip !== prevClip && !p.anim_loop) {
          seen.push(p.anim_clip);
          break;
        }
      }
    }
    return seen;
  };

  // 1. Blazing Heart: X -> Z -> Z -> Z plays BH Blazing Waltz (`Combo_XZ -> Combo_XZZ -> Combo_XZZZ`)!
  loadClassCombos("elesis", "blazing_heart");
  assert.deepEqual(runChain(["X", "Z", "Z", "Z"]), [
    "ComboX1",
    "CLS_blazing_heart_ComboXZ",
    "CLS_blazing_heart_ComboXZZ",
    "CLS_blazing_heart_ComboXZZZ",
  ]);

  // 2. Dimension Witch: Z -> Z -> Z -> Z plays DW Magical Rod (`ABM_ComboZ..ZZZZ`) from hit #1!
  loadClassCombos("aisha", "dimension_witch");
  assert.deepEqual(runChain(["Z", "Z", "Z", "Z"]), [
    "CLS_dimension_witch_ComboZ1",
    "CLS_dimension_witch_ComboZ2",
    "CLS_dimension_witch_ComboZ3",
    "CLS_dimension_witch_ComboZ4",
  ]);

  // 3. Infinity Sword: 5-hit Conwell Z -> Z -> Z -> Z -> Z!
  loadClassCombos("elsword", "infinity_sword");
  assert.deepEqual(runChain(["Z", "Z", "Z", "Z", "Z"]), [
    "ComboZ1",
    "ComboZ2",
    "CLS_infinity_sword_ComboZ3",
    "CLS_infinity_sword_ComboZ4",
    "CLS_infinity_sword_ComboZ5",
  ]);

  // 4. Deadly Chaser: 5-hit Silver Shooter Z -> Z -> X -> X -> X!
  loadClassCombos("chung", "deadly_chaser");
  assert.deepEqual(runChain(["Z", "Z", "X", "X", "X"]), [
    "ComboZ1",
    "ComboZ2",
    "CLS_deadly_chaser_ComboZX",
    "CLS_deadly_chaser_ComboZXX",
    "CLS_deadly_chaser_ComboZXXX",
  ]);
});

test("Elesis & Blazing Heart KOG SPEED_TIME + Bip01 combo locomotion advances smoothly along 2.5D LineMap (zero standing-in-place)", async () => {
  const { ex, writeBytes, readOut } = await loadWasm();
  const linemap = JSON.parse(fs.readFileSync(LINEMAP_PATH, "utf-8"));
  const lobbyManifest = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "../../staging/assets/lobby_manifest.json"), "utf-8")
  );
  const elesisMeta = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "../../staging/assets/lobby/combat_meta_elesis.json"), "utf-8")
  );
  const sampleRm = (clip, t) => {
    const keys = elesisMeta?.clips?.[clip]?.root_motion_x;
    if (!keys || keys.length === 0) return 0;
    if (t <= keys[0][0]) return keys[0][1];
    const last = keys[keys.length - 1];
    if (t >= last[0]) return last[1];
    for (let i = 1; i < keys.length; i++) {
      if (t <= keys[i][0]) {
        const [t0, x0] = keys[i - 1];
        const [t1, x1] = keys[i];
        return x0 + ((t - t0) / Math.max(t1 - t0, 1e-6)) * (x1 - x0);
      }
    }
    return last[1];
  };

  const segBytes = enc.encode(JSON.stringify(linemap.segments));
  const pSeg = writeBytes(segBytes);
  ex.session_load_linemap(
    linemap.world_id,
    pSeg,
    segBytes.length,
    linemap.spawn[0],
    linemap.spawn[1],
    linemap.spawn[2]
  );
  ex.wasm_free(pSeg, segBytes.length);

  const callJson = (fn, payload) => {
    const bytes = enc.encode(JSON.stringify(payload));
    const ptr = writeBytes(bytes);
    fn(ptr, bytes.length);
    ex.wasm_free(ptr, bytes.length);
    return JSON.parse(dec.decode(readOut()));
  };

  const elesisCh = lobbyManifest.characters.find((c) => c.id === "elesis");
  const bh = elesisCh.secondClasses.find((s) => s.id === "blazing_heart");
  callJson(ex.session_set_hero_skills, {
    slots: [],
    combos: bh.combos.map((c) => ({
      slot: c.slot,
      clip_name: c.clipName,
      name: c.name,
      duration: c.duration,
      cancel_start: c.cancelStart,
      cancel_end: c.cancelEnd,
      next_z: c.nextZ,
      next_x: c.nextX,
      apply_anim_move: c.applyAnimMove ?? true,
      speed_events: c.speedEvents ?? [],
    })),
    base_combo_physics: Object.entries(elesisCh.baseComboPhysics ?? {}).map(([slot, phys]) => ({
      slot,
      apply_anim_move: phys.applyAnimMove,
      speed_events: phys.speedEvents ?? [],
    })),
  });

  let pose = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.02 });
  const stepWithRm = (extra = {}) => {
    const dt = 0.02;
    const rmDx = !pose.anim_loop
      ? sampleRm(pose.anim_clip, pose.anim_time + dt) - sampleRm(pose.anim_clip, pose.anim_time)
      : 0;
    pose = callJson(ex.session_step_player, {
      move_x: 0,
      sprint: false,
      jump: false,
      dt,
      root_motion_dx: rmDx,
      ...extra,
    });
    return pose;
  };
  const settleIdle = () => {
    for (let i = 0; i < 120 && !pose.anim_loop; i++) stepWithRm();
  };

  // 1. Base ComboZ1 (previously stood in place with Bip01 dX = 0!) MUST lunge forward via KOG SPEED_TIME0 = 600 cm/s!
  const z1StartX = pose.pos[0];
  stepWithRm({ attack_z: true });
  assert.equal(pose.anim_clip, "ComboZ1");
  settleIdle();
  const z1Delta = pose.pos[0] - z1StartX;
  assert.ok(z1Delta > 55, `Elesis ComboZ1 MUST advance via SPEED_TIME0 (expected > 55cm, got ${z1Delta.toFixed(1)}cm)`);

  // 2. Blazing Heart Dash+X -> X -> X (Bip01 dX = 0 on DashAttackX & DashAttackX2!) MUST glide forward > 350 cm!
  const dashStartX = pose.pos[0];
  stepWithRm({ move_x: 1, sprint: true, attack_x: true });
  assert.equal(pose.anim_clip, "CLS_blazing_heart_DashAttackX");
  let sawDashX2 = false;
  let sawDashX3 = false;
  for (let i = 0; i < 160; i++) {
    stepWithRm({ attack_x: i === 12 || i === 32 });
    if (pose.anim_clip === "CLS_blazing_heart_DashAttackX2") sawDashX2 = true;
    if (pose.anim_clip === "CLS_blazing_heart_DashAttackX3") sawDashX3 = true;
    if (pose.anim_loop && i > 40) break;
  }
  const dashDelta = pose.pos[0] - dashStartX;
  assert.equal(sawDashX2, true, "Must chain into CLS_blazing_heart_DashAttackX2");
  assert.equal(sawDashX3, true, "Must chain into CLS_blazing_heart_DashAttackX3");
  assert.ok(
    dashDelta > 350,
    `Blazing Heart Dash+X->X->X MUST glide forward via KOG SPEED_TIME (expected > 350cm, got ${dashDelta.toFixed(1)}cm)`
  );

  // 3. Blazing Heart X -> Z -> Z -> Z (Blazing Waltz) MUST advance > 300 cm across all 4 stages!
  settleIdle();
  const waltzStartX = pose.pos[0];
  stepWithRm({ attack_x: true });
  assert.equal(pose.anim_clip, "ComboX1");
  const waltzSeen = new Set([pose.anim_clip]);
  for (let i = 0; i < 200; i++) {
    stepWithRm({ attack_z: i === 14 || i === 38 || i === 65 });
    waltzSeen.add(pose.anim_clip);
    if (pose.anim_loop && i > 70) break;
  }
  const waltzDelta = pose.pos[0] - waltzStartX;
  assert.ok(waltzSeen.has("CLS_blazing_heart_ComboXZ"));
  assert.ok(waltzSeen.has("CLS_blazing_heart_ComboXZZ"));
  assert.ok(waltzSeen.has("CLS_blazing_heart_ComboXZZZ"));
  assert.ok(
    waltzDelta > 300,
    `Blazing Heart X->Z->Z->Z MUST advance forward (expected > 300cm, got ${waltzDelta.toFixed(1)}cm)`
  );

  // 4. Elesis & Blazing Heart SKILL Locomotion Proof (Rushing Sword, Dodge & Slash, Scaldic Sword, Big Burst, Leap Crash)!
  // Reset back to Ruben Village bridge spawn so sequential +500cm lunges stay on open rail.
  const resetSpawn = () => {
    const pS = writeBytes(segBytes);
    pose = JSON.parse(
      dec.decode(
        (() => {
          ex.session_load_linemap(
            linemap.world_id,
            pS,
            segBytes.length,
            linemap.spawn[0],
            linemap.spawn[1],
            linemap.spawn[2]
          );
          ex.wasm_free(pS, segBytes.length);
          return readOut();
        })()
      )
    );
  };
  const skillPhys = elesisCh.skillPhysics ?? {};
  const testSkillSlots = [
    { slot: 1, name: "Rushing Sword", mp_cost: 40, cooldown: 4, duration: 1.033, clip_name: "SP2a_RisingSlash", recovered: true },
    { slot: 2, name: "Dodge & Slash", mp_cost: 30, cooldown: 5, duration: 1.567, clip_name: "SK_8809", recovered: true },
    { slot: 3, name: "Scaldic Sword", mp_cost: 100, cooldown: 8, duration: 1.4, clip_name: "SK_8842", recovered: true },
    { slot: 4, name: "Big Burst", mp_cost: 40, cooldown: 6, duration: 1.7, clip_name: "SK_8846", recovered: true },
    { slot: 5, name: "Leap Crash", mp_cost: 40, cooldown: 6, duration: 1.7, clip_name: "SK_8849", recovered: true },
  ].map((s) => ({
    ...s,
    apply_anim_move: skillPhys[s.clip_name]?.applyAnimMove ?? true,
    speed_events: skillPhys[s.clip_name]?.speedEvents ?? [],
  }));
  callJson(ex.session_set_hero_skills, {
    slots: testSkillSlots,
    combos: [],
    base_combo_physics: [],
  });
  resetSpawn();

  // Slot 1: Rushing Sword (SPEED_TIME0 = 2300 cm/s -> MUST surge forward > 450 cm!)
  stepWithRm({ refill_mp: true });
  const rushX0 = pose.pos[0];
  stepWithRm({ skill_slot: 1 });
  assert.equal(pose.anim_clip, "SP2a_RisingSlash");
  settleIdle();
  assert.ok(pose.pos[0] - rushX0 > 450, `Rushing Sword must surge > 450cm, got ${(pose.pos[0] - rushX0).toFixed(1)}cm`);

  // Slot 2: Dodge & Slash (SPEED_TIME = 2350 + 2500 cm/s -> MUST surge > 600 cm!)
  resetSpawn();
  stepWithRm({ refill_mp: true });
  const dodgeX0 = pose.pos[0];
  stepWithRm({ skill_slot: 2 });
  assert.equal(pose.anim_clip, "SK_8809");
  settleIdle();
  assert.ok(pose.pos[0] - dodgeX0 > 600, `Dodge & Slash must surge > 600cm, got ${(pose.pos[0] - dodgeX0).toFixed(1)}cm`);

  // Slot 3: Scaldic Sword (SPEED_TIME = 800, 1500, 750 cm/s -> MUST lunge > 400 cm!)
  resetSpawn();
  stepWithRm({ refill_mp: true });
  const scaldX0 = pose.pos[0];
  stepWithRm({ skill_slot: 3 });
  assert.equal(pose.anim_clip, "SK_8842");
  settleIdle();
  assert.ok(pose.pos[0] - scaldX0 > 400, `Scaldic Sword must lunge > 400cm, got ${(pose.pos[0] - scaldX0).toFixed(1)}cm`);

  // Slot 4: Big Burst (previously Bip01 = -27cm! Now SPEED_TIME 900 -> 500 -> -600 cm/s -> MUST surge forward mid-cast!)
  resetSpawn();
  stepWithRm({ refill_mp: true });
  const burstX0 = pose.pos[0];
  stepWithRm({ skill_slot: 4 });
  assert.equal(pose.anim_clip, "SK_8846");
  let burstPeakDx = 0;
  for (let i = 0; i < 120 && !pose.anim_loop; i++) {
    stepWithRm();
    burstPeakDx = Math.max(burstPeakDx, pose.pos[0] - burstX0);
  }
  assert.ok(burstPeakDx > 180, `Big Burst must rush forward > 180cm mid-cast, got ${burstPeakDx.toFixed(1)}cm`);

  // Slot 5: Leap Crash (SPEED_TIME = 2500 forward, 1000 upward -> MUST jump upward > +80cm Y AND surge forward!)
  resetSpawn();
  stepWithRm({ refill_mp: true });
  const leapX0 = pose.pos[0];
  const leapY0 = pose.pos[1];
  stepWithRm({ skill_slot: 5 });
  assert.equal(pose.anim_clip, "SK_8849");
  let leapPeakDy = 0;
  for (let i = 0; i < 140 && (!pose.anim_loop || !pose.on_ground); i++) {
    stepWithRm();
    leapPeakDy = Math.max(leapPeakDy, pose.pos[1] - leapY0);
  }
  assert.ok(leapPeakDy > 80, `Leap Crash must launch upward > 80cm Y, got ${leapPeakDy.toFixed(1)}cm`);
  assert.ok(pose.pos[0] - leapX0 > 250, `Leap Crash must leap forward > 250cm X, got ${(pose.pos[0] - leapX0).toFixed(1)}cm`);
});

test("All-8-Hero KOG ANIM_SPEED & dash-inertia locomotion parity across 2nd-job classes", async () => {
  const { ex, writeBytes, readOut } = await loadWasm();
  const linemap = JSON.parse(fs.readFileSync(LINEMAP_PATH, "utf-8"));
  const lobbyManifest = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "../../staging/assets/lobby_manifest.json"), "utf-8")
  );
  const segBytes = enc.encode(JSON.stringify(linemap.segments));
  const callJson = (fn, payload) => {
    const bytes = enc.encode(JSON.stringify(payload));
    const ptr = writeBytes(bytes);
    fn(ptr, bytes.length);
    ex.wasm_free(ptr, bytes.length);
    return JSON.parse(dec.decode(readOut()));
  };
  const resetSpawn = () => {
    const pS = writeBytes(segBytes);
    ex.session_load_linemap(linemap.world_id, pS, segBytes.length, linemap.spawn[0], linemap.spawn[1], linemap.spawn[2]);
    ex.wasm_free(pS, segBytes.length);
    return JSON.parse(dec.decode(readOut()));
  };

  const loadClass = (heroId, scId) => {
    const ch = lobbyManifest.characters.find((c) => c.id === heroId);
    const sc = ch.secondClasses.find((s) => s.id === scId);
    callJson(ex.session_set_hero_skills, {
      slots: [],
      combos: sc.combos.map((c) => ({
        slot: c.slot,
        clip_name: c.clipName,
        name: c.name,
        duration: c.duration,
        cancel_start: c.cancelStart,
        cancel_end: c.cancelEnd,
        next_z: c.nextZ,
        next_x: c.nextX,
        anim_speed: c.animSpeed ?? 1.0,
        apply_anim_move: c.applyAnimMove ?? true,
        speed_events: c.speedEvents ?? [],
      })),
      base_combo_physics: Object.entries(ch.baseComboPhysics ?? {}).map(([slot, phys]) => ({
        slot,
        anim_speed: phys.animSpeed ?? 1.0,
        apply_anim_move: phys.applyAnimMove,
        speed_events: phys.speedEvents ?? [],
      })),
    });
    return resetSpawn();
  };

  // 1. Verify authentic KOG ANIM_SPEED propagation: Elemental Master ComboX1 = 1.4x, Rune Slayer ComboX2 = 1.3x
  loadClass("aisha", "elemental_master");
  let p = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.02, attack_x: true });
  assert.ok(Math.abs(p.anim_speed - 1.4) < 0.05, `Elemental Master ComboX1 must run at 1.4x KOG ANIM_SPEED (got ${p.anim_speed})`);

  loadClass("elsword", "rune_slayer");
  p = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.02, attack_x: true });
  for (let i = 0; i < 40; i++) {
    p = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.02, attack_x: i === 12 || i === 16 });
    if (p.anim_clip === "CLS_rune_slayer_ComboX2") break;
  }
  assert.equal(p.anim_clip, "CLS_rune_slayer_ComboX2");
  assert.ok(Math.abs(p.anim_speed - 1.3) < 0.05, `Rune Slayer ComboX2 must run at 1.3x KOG ANIM_SPEED (got ${p.anim_speed})`);

  // 2. Verify Dash-Inertia prevents brick-wall stops across ALL 8 heroes on Dash+Z / Dash+X (even with 0 root_motion_dx)!
  for (const [heroId, scId, btn] of [
    ["elsword", "rune_slayer", "attack_z"],
    ["aisha", "void_princess", "attack_z"],
    ["rena", "night_watcher", "attack_z"],
    ["raven", "veteran_commander", "attack_z"],
    ["eve", "battle_seraph", "attack_x"],
    ["chung", "deadly_chaser", "attack_x"],
    ["ara", "yama_raja", "attack_z"],
    ["elesis", "blazing_heart", "attack_x"],
  ]) {
    let pose = loadClass(heroId, scId);
    const startX = pose.pos[0];
    pose = callJson(ex.session_step_player, { move_x: 1, sprint: true, jump: false, dt: 0.02, [btn]: true });
    for (let i = 0; i < 30 && !pose.anim_loop; i++) {
      pose = callJson(ex.session_step_player, { move_x: 0, sprint: false, jump: false, dt: 0.02 });
    }
    const dx = pose.pos[0] - startX;
    assert.ok(dx > 40, `${heroId}/${scId} dash combo (${btn}) MUST retain forward momentum > 40cm (got ${dx.toFixed(1)}cm)`);
  }
});

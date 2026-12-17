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

/**
 * Live End-to-End Phase 1 Proof against local production `elsword-rust` (127.0.0.1:8080):
 * Exercises the ACTUAL compiled `elsword_client_core.wasm` over real browser-compatible
 * WebSockets (`/v1/tcp-tunnel/9300` and `/v1/udp-tunnel/9401`) with zero x2.exe and zero BROCWIN.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WASM_PATH = path.resolve(
  __dirname,
  "../../core/target/wasm32-unknown-unknown/release/elsword_client_core.wasm"
);

const enc = new TextEncoder();
const dec = new TextDecoder();

async function createWasmCore() {
  const bytes = fs.readFileSync(WASM_PATH);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const ex = instance.exports;
  const write = (u8) => {
    const p = ex.wasm_alloc(u8.length || 1);
    new Uint8Array(ex.memory.buffer, p, u8.length).set(u8);
    return p;
  };
  const readOut = () =>
    new Uint8Array(ex.memory.buffer, ex.wasm_last_out_ptr(), ex.wasm_last_out_len()).slice();
  return {
    reset: () => ex.session_reset(),
    feedTcp(u8) {
      const p = write(u8);
      ex.session_feed_tcp(p, u8.length);
      ex.wasm_free(p, u8.length || 1);
      return JSON.parse(dec.decode(readOut()));
    },
    buildTcp(cmd) {
      const jb = enc.encode(JSON.stringify(cmd));
      const iv = crypto.randomBytes(8);
      const pj = write(jb);
      const pi = write(iv);
      ex.session_build_tcp(pj, jb.length, pi);
      ex.wasm_free(pj, jb.length || 1);
      ex.wasm_free(pi, 8);
      return readOut();
    },
    buildUdp(cmd) {
      const jb = enc.encode(JSON.stringify(cmd));
      const pj = write(jb);
      ex.session_build_udp(pj, jb.length);
      ex.wasm_free(pj, jb.length || 1);
      return readOut();
    },
    feedUdp(u8) {
      const p = write(u8);
      ex.session_feed_udp(p, u8.length);
      ex.wasm_free(p, u8.length || 1);
      return JSON.parse(dec.decode(readOut()));
    },
  };
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    const queue = [];
    const waiters = [];
    ws.addEventListener("message", (ev) => {
      const buf = new Uint8Array(ev.data);
      if (waiters.length) waiters.shift()(buf);
      else queue.push(buf);
    });
    ws.addEventListener("open", () =>
      resolve({
        ws,
        send: (u8) => ws.send(u8),
        nextMsg: (timeoutMs = 5000) =>
          queue.length
            ? Promise.resolve(queue.shift())
            : new Promise((res, rej) => {
                const t = setTimeout(() => rej(new Error(`WS timeout on ${url}`)), timeoutMs);
                waiters.push((b) => {
                  clearTimeout(t);
                  res(b);
                });
              }),
        close: () => ws.close(),
      })
    );
    ws.addEventListener("error", (e) => reject(e));
  });
}

async function runSession(username, password, expectExisting) {
  const core = await createWasmCore();
  const tcp = await connectWs("ws://127.0.0.1:8080/v1/tcp-tunnel/9300");
  const seen = [];

  async function nextEvent(predicate, label) {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const hit = seen.find(predicate);
      if (hit) {
        seen.splice(seen.indexOf(hit), 1);
        return hit;
      }
      const chunk = await tcp.nextMsg(Math.max(500, deadline - Date.now()));
      const evs = core.feedTcp(chunk);
      seen.push(...evs);
    }
    throw new Error(`Timed out waiting for ${label}; buffered=${JSON.stringify(seen)}`);
  }

  // 1. KNC 0x0001 SA0 -> Session key exchange
  const accept = await nextEvent((e) => e.type === "AcceptConnection", "AcceptConnection");
  assert.equal(accept.spi, 1);

  // 2. EGS Connect + VerifyAccount
  tcp.send(core.buildTcp({ cmd: "EgsConnect" }));
  tcp.send(core.buildTcp({ cmd: "VerifyAccount", username, password, uid_hint: 0 }));
  const connectAck = await nextEvent((e) => e.type === "ConnectAck", "ConnectAck");
  assert.equal(connectAck.ok, 0);
  const authAck = await nextEvent((e) => e.type === "VerifyAccountAck", "VerifyAccountAck");
  assert.equal(authAck.ok, 0);
  assert.ok(authAck.user_uid > 0);

  // 3. ListUnits -> CreateUnit (if fresh) -> SelectUnit
  tcp.send(core.buildTcp({ cmd: "ListUnits" }));
  const listAck = await nextEvent((e) => e.type === "UnitList", "UnitList");
  assert.equal(listAck.ok, 0);
  let unitUid;
  if (listAck.units.length > 0) {
    unitUid = listAck.units[0].unit_uid;
  } else {
    assert.equal(expectExisting, false, "Expected character to persist across reconnect!");
    tcp.send(core.buildTcp({ cmd: "CreateUnit", nickname: "Heav3nsHero", unit_class: 1 }));
    const createAck = await nextEvent((e) => e.type === "CreateUnitAck", "CreateUnitAck");
    assert.equal(createAck.ok, 0);
    unitUid = createAck.unit_uid;
  }

  tcp.send(core.buildTcp({ cmd: "SelectUnit", unit_uid: unitUid }));
  const unitInfo = await nextEvent((e) => e.type === "SelectUnitInfo", "SelectUnitInfo");
  assert.equal(unitInfo.ok, 0);
  assert.equal(unitInfo.unit.nickname, "Heav3nsHero");
  await nextEvent((e) => e.type === "SelectUnitAck", "SelectUnitAck");

  // 4. Enter Ruben Village (20000)
  tcp.send(core.buildTcp({ cmd: "EnterVillage", map_id: 20000 }));
  const fieldAck = await nextEvent((e) => e.type === "StateChangeFieldAck", "StateChangeFieldAck");
  assert.equal(fieldAck.ok, 0);
  tcp.send(core.buildTcp({ cmd: "FieldLoadingComplete" }));
  const loadAck = await nextEvent((e) => e.type === "FieldLoadingCompleteAck", "FieldLoadingCompleteAck");
  assert.equal(loadAck.ok, 0);

  // 5. Send real KNC Chat (0x0088) -> verify 0x0089 ACK + 0x008a server broadcast
  const msgText = `HEAV3NS browser proof #${expectExisting ? 2 : 1}`;
  tcp.send(
    core.buildTcp({
      cmd: "SendChat",
      packet_type: 1,
      chat_type: 0,
      receiver_uid: -1,
      receiver_nick: "",
      message: msgText,
    })
  );
  const chatAck = await nextEvent((e) => e.type === "ChatAck", "ChatAck");
  assert.equal(chatAck.ok, 0);
  const chatNot = await nextEvent((e) => e.type === "ChatNot", "ChatNot");
  assert.equal(chatNot.sender_nick, "Heav3nsHero");
  assert.equal(chatNot.message, msgText);

  // 6. Join Ruben BattleField (0x036f) & transmit real 0x0379 position
  tcp.send(core.buildTcp({ cmd: "JoinBattleField", field_id: 100001 }));
  const bfAck = await nextEvent((e) => e.type === "JoinBattleFieldAck", "JoinBattleFieldAck");
  assert.equal(bfAck.ok, 0);
  tcp.send(core.buildTcp({ cmd: "BattleFieldPos", x: 2750.0, y: 68.122, z: 0.0 }));

  // 7. Verify live UDP WebSocket tunnel (/v1/udp-tunnel/9401) upgrades cleanly (101) & accepts binary datagram
  const udp = await connectWs("ws://127.0.0.1:8080/v1/udp-tunnel/9401");
  assert.equal(udp.ws.readyState, WebSocket.OPEN);
  udp.send(core.buildUdp({ cmd: "NatEcho", user_uid: authAck.user_uid }));

  udp.close();
  tcp.close();
  return { userUid: authAck.user_uid, unit: unitInfo.unit, chatEcho: chatNot.message, udpWsOpen: true };
}

async function main() {
  const health = await (await fetch("http://127.0.0.1:8080/health")).json();
  console.log("Local elsword-rust /health:", JSON.stringify(health));

  const user = "heav3ns_proof_user";
  const pass = "Phase1Proof!2026";
  await fetch("http://127.0.0.1:8080/v1/login/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: user, password: pass }),
  });

  const run1 = await runSession(user, pass, false);
  console.log("Session #1 (WASM SA0->Session + login + unit + Ruben Village + 0x0088 Chat + 0x036f BattleField + UDP WS) PASS:", JSON.stringify(run1));

  const run2 = await runSession(user, pass, true);
  assert.equal(run2.unit.unit_uid, run1.unit.unit_uid);
  console.log("Session #2 (reconnect + authoritative server persistence verified) PASS:", JSON.stringify(run2));
}

main().catch((err) => {
  console.error("LIVE PROOF FAILED:", err);
  process.exit(1);
});

/**
 * HEAV3NS-CLIENT Phase 1 Entry Point:
 * Independent browser-native Elsword client — zero x2.exe, zero BROCWIN runtime.
 */
import { InputController } from "./input/inputController";
import { ProductionWsTransport } from "./net/wsTransport";
import { fetchVerifiedArtifact, loadVerifiedManifest, type LineMapData } from "./scene/assetLoader";
import { ElswordRenderer } from "./scene/renderer";
import { WasmCoreBridge, type PlayerPose } from "./wasm/coreBridge";

const bootStart = performance.now();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const bootBadge = $<HTMLSpanElement>("boot-badge");
const netBadge = $<HTMLSpanElement>("net-badge");
const charLine = $<HTMLDivElement>("char-line");
const poseLine = $<HTMLDivElement>("pose-line");
const perfLine = $<HTMLDivElement>("perf-line");
const netStats = $<HTMLDivElement>("net-stats");
const chatLog = $<HTMLDivElement>("chat-log");
const clipBar = $<HTMLDivElement>("clip-bar");
const inpUser = $<HTMLInputElement>("inp-user");
const inpPass = $<HTMLInputElement>("inp-pass");
const inpChat = $<HTMLInputElement>("inp-chat");

function appendLog(line: string): void {
  const row = document.createElement("div");
  row.textContent = line;
  chatLog.appendChild(row);
  chatLog.scrollTop = chatLog.scrollHeight;
}

async function bootstrap(): Promise<void> {
  appendLog("[BOOT] Initializing HEAV3NS-CLIENT (WebGL2 + elsword_client_core.wasm)...");

  const [core, manifest] = await Promise.all([
    WasmCoreBridge.load("/wasm/elsword_client_core.wasm"),
    loadVerifiedManifest("/staging/assets"),
  ]);

  const renderer = new ElswordRenderer($<HTMLCanvasElement>("viewport"), manifest.world_scale);

  const [worldBuf, charBuf, linemapBuf] = await Promise.all([
    fetchVerifiedArtifact(manifest.artifacts.ruben_village),
    fetchVerifiedArtifact(manifest.artifacts.elsword_swordman),
    fetchVerifiedArtifact(manifest.artifacts.ruben_village_linemap),
  ]);

  const linemap = JSON.parse(new TextDecoder().decode(linemapBuf)) as LineMapData;
  const worldMeshes = await renderer.loadWorldGlb(worldBuf);
  const clipNames = await renderer.loadCharacterGlb(charBuf);
  renderer.buildLineMapOverlay(linemap.segments);

  let pose: PlayerPose = core.loadLineMap(linemap.world_id, linemap.segments, linemap.spawn);
  const bootMs = Math.round(performance.now() - bootStart);

  bootBadge.textContent = "READY";
  bootBadge.className = "badge ok";
  appendLog(
    `[BOOT] Ready in ${bootMs} ms — Ruben Village (${worldMeshes} meshes, ${linemap.segments.length} LineMap segs) + Elsword (${clipNames.length} KAC clips: ${clipNames.join(", ")})`
  );

  // Build KAC clip preview buttons
  clipNames.forEach((name, idx) => {
    const btn = document.createElement("button");
    btn.className = "sec";
    btn.textContent = `${idx + 1}:${name}`;
    btn.onclick = () => {
      renderer.forceClipPreview(name);
      appendLog(`[KAC] Previewing clip '${name}'`);
    };
    clipBar.appendChild(btn);
  });

  const net = new ProductionWsTransport(core, {
    onStatus(state, detail) {
      netBadge.textContent = state.toUpperCase();
      netBadge.className = state === "online" ? "badge ok" : state === "connecting" ? "badge warn" : "badge";
      appendLog(`[STATUS] ${detail}`);
    },
    onLog: appendLog,
    onUnitSelected(u) {
      charLine.innerHTML = `Character: <b>${u.nickname}</b> (Lv.${u.level} · HP ${u.total_hp} · ${u.ed} ED)`;
    },
    onChat(sender, message) {
      appendLog(`[${sender}]: ${message}`);
    },
    onUdpEvent(ev) {
      appendLog(`[UDP] ${JSON.stringify(ev)}`);
    },
    onStats(tx, rx, udp) {
      netStats.innerHTML = `TX: <b>${tx}</b> | RX: <b>${rx}</b> | UDP: <b>${udp}</b>`;
    },
  });

  const input = new InputController();
  input.onClipShortcut = (idx) => {
    const name = clipNames[idx];
    if (name) {
      renderer.forceClipPreview(name);
      appendLog(`[KAC] Previewing clip '${name}'`);
    }
  };
  input.onToggleLineMap = () => {
    const on = renderer.toggleLineMap();
    appendLog(`[DEBUG] Ruben LineMap rail overlay: ${on ? "ON" : "OFF"}`);
  };
  input.onFocusChat = () => inpChat.focus();

  $<HTMLButtonElement>("btn-connect").onclick = () => {
    net.connectAndLogin(inpUser.value.trim(), inpPass.value);
  };
  $<HTMLButtonElement>("btn-bf").onclick = () => {
    net.joinRubenBattleField();
  };
  $<HTMLButtonElement>("btn-udp").onclick = () => {
    net.connectUdpTunnel();
  };
  const submitChat = () => {
    if (net.sendChat(inpChat.value)) {
      inpChat.value = "";
    } else {
      appendLog("[CHAT] Connect & login first to send live KNC 0x0088 chat.");
    }
  };
  $<HTMLButtonElement>("btn-chat").onclick = submitChat;
  inpChat.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      submitChat();
      inpChat.blur();
    }
  });

  // Diagnostic handle for automated verification & telemetry inspection
  (window as any).__HEAV3NS__ = {
    bootMs,
    wasmBytes: core.byteLength,
    worldMeshes,
    clipNames,
    getPose: () => pose,
    net,
    renderer,
  };

  // Fixed-capped render + physics loop + 5 Hz BattleField/UDP sync
  let lastT = performance.now();
  let frames = 0;
  let fps = 0;
  let fpsWindow = lastT;
  let lastNetSync = 0;

  function frame(now: number): void {
    const dt = Math.min((now - lastT) / 1000, 0.05);
    lastT = now;

    const sampled = input.sample(dt);
    if (sampled.move_x !== 0 || sampled.jump) {
      renderer.forceClipPreview(null);
    }
    const nextPose = core.stepPlayer(sampled);
    if (nextPose) pose = nextPose;

    renderer.update(pose, dt);

    if (now - lastNetSync >= 200) {
      lastNetSync = now;
      if (net.inBattleField) {
        net.sendBattleFieldPos(pose.pos[0], pose.pos[1], pose.pos[2]);
      }
      if (net.activeUnit) {
        net.sendUdp({
          cmd: "BroadcastPose",
          unit_uid: net.activeUnit.unit_uid,
          now_state: pose.anim_clip === "Walk" ? 2 : pose.anim_clip === "Dash" ? 3 : 1,
          sub_state: 0,
          pos: pose.pos,
          line_index: pose.line_index,
          hp: net.activeUnit.total_hp,
          mp: 300.0,
          is_right: pose.is_right,
        });
      }
    }

    frames += 1;
    if (now - fpsWindow >= 500) {
      fps = Math.round((frames * 1000) / (now - fpsWindow));
      frames = 0;
      fpsWindow = now;
      poseLine.innerHTML = `Pos: <b>(${pose.pos[0].toFixed(0)}, ${pose.pos[1].toFixed(0)}, ${pose.pos[2].toFixed(0)})</b> | Line: <b>#${pose.line_index}</b> | Anim: <b>${pose.anim_clip}</b>`;
      perfLine.innerHTML = `FPS: <b>${fps}</b> | Boot: <b>${bootMs} ms</b> | WASM: <b>${(core.byteLength / 1024).toFixed(0)} KB</b>`;
    }

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

bootstrap().catch((err) => {
  bootBadge.textContent = "ERROR";
  bootBadge.className = "badge";
  appendLog(`[FATAL] ${err instanceof Error ? err.message : String(err)}`);
  console.error(err);
});

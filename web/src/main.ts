/**
 * HEAV3NS-CLIENT Entry Point:
 * Independent browser-native Elsword client — zero x2.exe, zero BROCWIN runtime.
 * Supports 2.5D LineMap locomotion, SwordMan Z/X combos, 6 authentic skills with
 * Bip01.x root motion, MP/cooldowns, 3D VFX, and live production KNC/UDP networking.
 */
import { InputController } from "./input/inputController";
import { ProductionWsTransport } from "./net/wsTransport";
import {
  fetchVerifiedArtifact,
  loadVerifiedManifest,
  sampleRootMotionX,
  type CombatMetaData,
  type LineMapData,
} from "./scene/assetLoader";
import { ElswordRenderer } from "./scene/renderer";
import { WasmCoreBridge, type PlayerPose } from "./wasm/coreBridge";

const bootStart = performance.now();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const bootBadge = $<HTMLSpanElement>("boot-badge");
const awakeBadge = $<HTMLSpanElement>("awake-badge");
const netBadge = $<HTMLSpanElement>("net-badge");
const charLine = $<HTMLDivElement>("char-line");
const poseLine = $<HTMLDivElement>("pose-line");
const perfLine = $<HTMLDivElement>("perf-line");
const netStats = $<HTMLDivElement>("net-stats");
const combatLine = $<HTMLDivElement>("combat-line");
const mpFill = $<HTMLDivElement>("mp-fill");
const mpText = $<HTMLDivElement>("mp-text");
const skillBanner = $<HTMLDivElement>("skill-banner");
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

  const [worldBuf, charBuf, linemapBuf, combatMetaBuf] = await Promise.all([
    fetchVerifiedArtifact(manifest.artifacts.ruben_village),
    fetchVerifiedArtifact(manifest.artifacts.elsword_swordman),
    fetchVerifiedArtifact(manifest.artifacts.ruben_village_linemap),
    manifest.artifacts.elsword_combat_meta
      ? fetchVerifiedArtifact(manifest.artifacts.elsword_combat_meta)
      : Promise.resolve(null),
  ]);

  const linemap = JSON.parse(new TextDecoder().decode(linemapBuf)) as LineMapData;
  const combatMeta = combatMetaBuf
    ? (JSON.parse(new TextDecoder().decode(combatMetaBuf)) as CombatMetaData)
    : null;

  const worldMeshes = await renderer.loadWorldGlb(worldBuf);
  const clipNames = await renderer.loadCharacterGlb(charBuf);
  renderer.buildLineMapOverlay(linemap.segments);

  let pose: PlayerPose = core.loadLineMap(linemap.world_id, linemap.segments, linemap.spawn);
  const bootMs = Math.round(performance.now() - bootStart);

  bootBadge.textContent = "READY";
  bootBadge.className = "badge ok";
  appendLog(
    `[BOOT] Ready in ${bootMs} ms — Ruben Village (${worldMeshes} meshes, ${linemap.segments.length} segs) + Elsword (${clipNames.length} KAC clips: field + SwordMan combat/skills)`
  );

  // Quick preview buttons for the 7 base field clips
  const fieldPreviewClips = clipNames.slice(0, 7);
  fieldPreviewClips.forEach((name, idx) => {
    const btn = document.createElement("button");
    btn.className = "sec";
    btn.style.padding = "2px 6px";
    btn.style.fontSize = "10px";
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
    const name = fieldPreviewClips[idx];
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

  // Bind clickable Combat & Skill Hotbar buttons
  $<HTMLButtonElement>("btn-atk-z").onclick = () => input.queueAttack("z");
  $<HTMLButtonElement>("btn-atk-x").onclick = () => input.queueAttack("x");
  $<HTMLButtonElement>("btn-refill-mp").onclick = () => input.queueRefillMp();

  const skillBtns: HTMLButtonElement[] = [];
  for (let slot = 1; slot <= 6; slot++) {
    const btn = $<HTMLButtonElement>(`btn-sk-${slot}`);
    btn.onclick = () => input.queueSkill(slot);
    skillBtns.push(btn);
  }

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
    input,
    net,
    renderer,
  };

  let lastT = performance.now();
  let frames = 0;
  let fps = 0;
  let fpsWindow = lastT;
  let lastNetSync = 0;
  let lastBannerSeq = -1;
  let bannerTimer = 0;

  function updateCombatHud(p: PlayerPose, dt: number): void {
    const pct = Math.max(0, Math.min(100, (p.mp / p.max_mp) * 100));
    mpFill.style.width = `${pct.toFixed(1)}%`;
    mpText.textContent = `${Math.round(p.mp)} / ${Math.round(p.max_mp)} MP`;

    if (p.awakened_secs > 0) {
      awakeBadge.style.display = "inline-block";
      awakeBadge.className = "badge hot";
      awakeBadge.textContent = `AWAKENED ${p.awakened_secs.toFixed(0)}s`;
    } else {
      awakeBadge.style.display = "none";
    }

    const stateLabel = p.active_action_name
      ? `${p.active_action_name}${p.attack_active ? " [HIT]" : ""}`
      : p.anim_clip;
    combatLine.innerHTML = `Combat: <b>${stateLabel}</b> | Hits: <b>${p.hit_count}</b>`;

    for (let i = 0; i < skillBtns.length; i++) {
      const btn = skillBtns[i];
      const cd = p.cooldowns[i] ?? 0;
      const cost = Number(btn.dataset.cost ?? "0");
      const cdEl = btn.querySelector(".skill-cd") as HTMLSpanElement;
      if (cd > 0.05) {
        btn.classList.add("on-cd");
        cdEl.textContent = `${cd.toFixed(1)}s`;
      } else {
        btn.classList.remove("on-cd");
      }
      btn.classList.toggle("oom", cd <= 0.05 && p.mp + 0.01 < cost);
    }

    if (p.activation_notice) {
      appendLog(`[COMBAT] ${p.activation_notice}`);
    }
    if (p.is_special_active && p.action_seq !== lastBannerSeq) {
      lastBannerSeq = p.action_seq;
      skillBanner.textContent = `${p.active_action_name}!`;
      skillBanner.classList.add("show");
      bannerTimer = 1.1;
    }
    if (bannerTimer > 0) {
      bannerTimer = Math.max(0, bannerTimer - dt);
      if (bannerTimer === 0) {
        skillBanner.classList.remove("show");
      }
    }
  }

  function frame(now: number): void {
    const dt = Math.min((now - lastT) / 1000, 0.05);
    lastT = now;

    // Sample authentic per-frame Bip01.x forward root-motion delta along the 2.5D rail
    const rmDx = !pose.anim_loop
      ? sampleRootMotionX(combatMeta, pose.anim_clip, pose.anim_time + dt) -
        sampleRootMotionX(combatMeta, pose.anim_clip, pose.anim_time)
      : 0;

    const sampled = input.sample(dt, rmDx);
    if (
      sampled.move_x !== 0 ||
      sampled.jump ||
      sampled.attack_z ||
      sampled.attack_x ||
      (sampled.skill_slot ?? 0) > 0
    ) {
      renderer.forceClipPreview(null);
    }
    const nextPose = core.stepPlayer(sampled);
    if (nextPose) pose = nextPose;

    renderer.update(pose, dt);
    updateCombatHud(pose, dt);

    if (now - lastNetSync >= 200) {
      lastNetSync = now;
      if (net.inBattleField) {
        net.sendBattleFieldPos(pose.pos[0], pose.pos[1], pose.pos[2]);
      }
      if (net.activeUnit) {
        net.sendUdp({
          cmd: "BroadcastPose",
          unit_uid: net.activeUnit.unit_uid,
          now_state: pose.udp_state,
          sub_state: 0,
          pos: pose.pos,
          line_index: pose.line_index,
          hp: net.activeUnit.total_hp,
          mp: pose.mp,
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

/**
 * Browser WebSocket transport wired directly to local production `elsword-rust` (127.0.0.1:8080)
 * via `/v1/tcp-tunnel/9300` and `/v1/udp-tunnel/9401` (Decision 05: local-first proof).
 */
import type { ServerEvent, UdpEvent, UnitSummary, WasmCoreBridge } from "../wasm/coreBridge";
import { resolveConfiguredApiBaseUrl } from "./onlineServiceClient";

export interface NetCallbacks {
  onStatus(state: "disconnected" | "connecting" | "online", detail: string): void;
  onLog(line: string): void;
  onUnitSelected(unit: UnitSummary): void;
  onChat(sender: string, message: string): void;
  onUdpEvent(ev: UdpEvent): void;
  onStats(tx: number, rx: number, udp: number): void;
  /** Fired when HEAV3NS-SERVER SessionContextBridge terminates the tunnel (CloseFrame 4001). */
  onSessionTerminated?(reason: string): void;
}

const MAX_AUTO_RECONNECT_ATTEMPTS = 6;

export class ProductionWsTransport {
  private tcpWs: WebSocket | null = null;
  private udpWs: WebSocket | null = null;
  private heartbeatTimer: number | null = null;
  private udpKeepaliveTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private manualDisconnect = false;
  private pendingCreds: { username: string; password: string } | null = null;
  public userUid = 0;
  public activeUnit: UnitSummary | null = null;
  public inBattleField = false;
  public txCount = 0;
  public rxCount = 0;
  public udpCount = 0;
  private udpSeq = 0;
  private readonly apiBaseUrl: string;

  constructor(
    private readonly core: WasmCoreBridge,
    private readonly cb: NetCallbacks,
    apiBaseUrl = resolveConfiguredApiBaseUrl()
  ) {
    this.apiBaseUrl = apiBaseUrl.replace(/\/+$/, "");
  }

  private wsBaseUrl(): string {
    if (this.apiBaseUrl) {
      return this.apiBaseUrl.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:");
    }
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}`;
  }

  async connectAndLogin(username: string, password: string): Promise<void> {
    this.disconnect();
    this.manualDisconnect = false;
    this.reconnectAttempt = 0;
    this.core.reset();
    this.pendingCreds = { username, password };
    this.cb.onStatus("connecting", "Connecting to /v1/tcp-tunnel/9300...");
    this.cb.onLog(`[NET] Ensuring account '${username}' via POST /v1/login/register (idempotent)...`);

    // Best-effort registration on HEAV3NS-SERVER (409 already exists is completely fine)
    try {
      await fetch(`${this.apiBaseUrl}/v1/login/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
    } catch {
      // Ignore if server handles auto-provision or offline
    }

    this.openTcpSocket();
  }

  private openTcpSocket(): void {
    const wsUrl = `${this.wsBaseUrl()}/v1/tcp-tunnel/9300`;
    const ws = new WebSocket(wsUrl);
    ws.binaryType = "arraybuffer";
    this.tcpWs = ws;

    ws.addEventListener("open", () => {
      this.reconnectAttempt = 0;
      this.cb.onLog(`[TCP] WebSocket open -> ${wsUrl} (awaiting KNC 0x0001 SA handshake)`);
    });

    ws.addEventListener("message", (ev) => {
      if (!(ev.data instanceof ArrayBuffer)) return;
      const bytes = new Uint8Array(ev.data);
      this.rxCount += 1;
      this.emitStats();
      const events = this.core.feedTcpBytes(bytes);
      for (const e of events) {
        this.handleServerEvent(e);
      }
    });

    ws.addEventListener("close", (ev) => {
      this.stopTimers();
      // HEAV3NS-SERVER SessionContextBridge sends CloseFrame 4001 on containment / revoke-all / supersede
      if (ev.code === 4001) {
        const reason = ev.reason || "session_terminated_by_server";
        this.cb.onLog(`[TCP] Session terminated by server (4001: ${reason}) — auto-reconnect halted.`);
        this.cb.onStatus("disconnected", `Session ended (${reason})`);
        this.manualDisconnect = true;
        this.pendingCreds = null;
        if (this.udpWs) {
          this.udpWs.close();
          this.udpWs = null;
        }
        this.cb.onSessionTerminated?.(reason);
        return;
      }

      this.cb.onLog(`[TCP] Closed (code=${ev.code})`);
      this.cb.onStatus("disconnected", `Closed (${ev.code})`);

      if (
        !this.manualDisconnect &&
        ev.code !== 1000 &&
        this.pendingCreds &&
        this.reconnectAttempt < MAX_AUTO_RECONNECT_ATTEMPTS
      ) {
        this.reconnectAttempt += 1;
        const baseMs = Math.min(15_000, 1_000 * Math.pow(2, this.reconnectAttempt - 1));
        const jitterMs = Math.floor(Math.random() * 400);
        const delayMs = baseMs + jitterMs;
        this.cb.onLog(
          `[TCP] Scheduling reconnect attempt ${this.reconnectAttempt}/${MAX_AUTO_RECONNECT_ATTEMPTS} in ${delayMs}ms...`
        );
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          if (!this.manualDisconnect && this.pendingCreds) {
            this.core.reset();
            this.openTcpSocket();
          }
        }, delayMs);
      }
    });

    ws.addEventListener("error", () => {
      this.cb.onLog("[TCP] WebSocket error — checking HEAV3NS-SERVER availability...");
    });
  }

  sendTcp(cmd: Record<string, unknown>): boolean {
    if (!this.tcpWs || this.tcpWs.readyState !== WebSocket.OPEN) return false;
    const frame = this.core.buildTcpCommand(cmd);
    if (frame.length === 0) return false;
    this.tcpWs.send(frame);
    this.txCount += 1;
    this.emitStats();
    return true;
  }

  sendChat(message: string): boolean {
    const trimmed = message.trim();
    if (!trimmed) return false;
    return this.sendTcp({
      cmd: "SendChat",
      packet_type: 1,
      chat_type: 0,
      receiver_uid: -1,
      receiver_nick: "",
      message: trimmed,
    });
  }

  joinRubenBattleField(): boolean {
    this.cb.onLog("[FIELD] Sending EVENT_EGS_JOIN_BATTLE_FIELD_REQ (0x036f, field=100001)...");
    return this.sendTcp({ cmd: "JoinBattleField", field_id: 100001 });
  }

  sendBattleFieldPos(x: number, y: number, z: number): void {
    if (!this.inBattleField) return;
    this.sendTcp({ cmd: "BattleFieldPos", x, y, z });
  }

  connectUdpTunnel(): void {
    if (this.udpWs && this.udpWs.readyState === WebSocket.OPEN) return;
    const wsUrl = `${this.wsBaseUrl()}/v1/udp-tunnel/9401`;
    const ws = new WebSocket(wsUrl);
    ws.binaryType = "arraybuffer";
    this.udpWs = ws;

    ws.addEventListener("open", () => {
      this.cb.onLog(`[UDP] WebSocket open -> ${wsUrl}`);
      if (this.userUid > 0) {
        this.sendUdp({ cmd: "NatEcho", user_uid: this.userUid });
      }
      if (this.activeUnit) {
        this.udpSeq += 1;
        this.sendUdp({
          cmd: "RelayConnect",
          unit_uid: this.activeUnit.unit_uid,
          seq: this.udpSeq,
          ts: Math.floor(performance.now()),
        });
      }
      this.udpKeepaliveTimer = window.setInterval(() => {
        if (this.activeUnit) {
          this.udpSeq += 1;
          this.sendUdp({
            cmd: "RelayConnect",
            unit_uid: this.activeUnit.unit_uid,
            seq: this.udpSeq,
            ts: Math.floor(performance.now()),
          });
        }
      }, 20_000);
    });

    ws.addEventListener("message", (ev) => {
      if (!(ev.data instanceof ArrayBuffer)) return;
      const events = this.core.feedUdpDatagram(new Uint8Array(ev.data));
      this.udpCount += 1;
      this.emitStats();
      for (const ue of events) {
        this.cb.onUdpEvent(ue);
      }
    });

    ws.addEventListener("close", (ev) => {
      this.cb.onLog(`[UDP] Closed (code=${ev.code})`);
      if (this.udpKeepaliveTimer !== null) {
        clearInterval(this.udpKeepaliveTimer);
        this.udpKeepaliveTimer = null;
      }
    });
  }

  sendUdp(cmd: Record<string, unknown>): boolean {
    if (!this.udpWs || this.udpWs.readyState !== WebSocket.OPEN) return false;
    const dgram = this.core.buildUdpCommand(cmd);
    if (dgram.length === 0) return false;
    this.udpWs.send(dgram);
    this.udpCount += 1;
    this.emitStats();
    return true;
  }

  private handleServerEvent(ev: ServerEvent): void {
    switch (ev.type) {
      case "AcceptConnection": {
        this.cb.onLog(`[KNC] 0x0001 SA handshake complete (SPI=${ev.spi}); authenticating...`);
        this.sendTcp({ cmd: "EgsConnect" });
        if (this.pendingCreds) {
          this.sendTcp({
            cmd: "VerifyAccount",
            username: this.pendingCreds.username,
            password: this.pendingCreds.password,
            uid_hint: 0,
          });
        }
        this.heartbeatTimer = window.setInterval(() => {
          this.sendTcp({ cmd: "Heartbeat" });
        }, 15_000);
        break;
      }
      case "ConnectAck": {
        this.cb.onLog(`[KNC] 0x001b EGS_CONNECT_ACK ok=${ev.ok} udp_port=${ev.udp_port}`);
        break;
      }
      case "VerifyAccountAck": {
        this.userUid = ev.user_uid;
        this.cb.onLog(`[KNC] 0x001f VERIFY_ACCOUNT_ACK ok=${ev.ok} user_uid=${ev.user_uid}`);
        if (ev.ok === 0) {
          this.sendTcp({ cmd: "ListUnits" });
        } else {
          this.cb.onStatus("disconnected", `Auth rejected (ok=${ev.ok})`);
        }
        break;
      }
      case "UnitList": {
        this.cb.onLog(`[KNC] 0x0023 UNIT_LIST ok=${ev.ok} units=${ev.units.length}`);
        if (ev.units.length > 0) {
          const u = ev.units[0];
          this.cb.onLog(`[KNC] Selecting unit '${u.nickname}' (uid=${u.unit_uid}, Lv.${u.level})`);
          this.sendTcp({ cmd: "SelectUnit", unit_uid: u.unit_uid });
        } else {
          const nick = `Els${Math.floor(1000 + Math.random() * 8999)}`;
          this.cb.onLog(`[KNC] No characters yet — creating Elsword '${nick}' (0x0024)...`);
          this.sendTcp({ cmd: "CreateUnit", nickname: nick, unit_class: 1 });
        }
        break;
      }
      case "CreateUnitAck": {
        this.cb.onLog(`[KNC] 0x0025 CREATE_UNIT_ACK ok=${ev.ok} unit_uid=${ev.unit_uid}`);
        if (ev.ok === 0 && ev.unit_uid > 0) {
          this.sendTcp({ cmd: "SelectUnit", unit_uid: ev.unit_uid });
        }
        break;
      }
      case "SelectUnitInfo": {
        this.activeUnit = ev.unit;
        this.cb.onUnitSelected(ev.unit);
        this.cb.onLog(
          `[KNC] 0x002a SELECT_UNIT_1_NOT '${ev.unit.nickname}' Lv.${ev.unit.level} HP=${ev.unit.total_hp} ED=${ev.unit.ed} map=${ev.unit.last_map_id}`
        );
        break;
      }
      case "SelectUnitAck": {
        this.cb.onLog(`[KNC] 0x0029 SELECT_UNIT_ACK ok=${ev.ok} — entering Ruben Village (20000)...`);
        this.sendTcp({ cmd: "EnterVillage", map_id: 20000 });
        break;
      }
      case "StateChangeFieldAck": {
        this.cb.onLog(`[KNC] 0x0232 STATE_CHANGE_FIELD_ACK ok=${ev.ok}`);
        this.sendTcp({ cmd: "FieldLoadingComplete" });
        break;
      }
      case "FieldLoadingCompleteAck": {
        this.cb.onStatus("online", "ONLINE — Ruben Village (20000)");
        this.cb.onLog(`[KNC] 0x0234 FIELD_LOADING_COMPLETE_ACK ok=${ev.ok} — Live session active!`);
        break;
      }
      case "ChatAck": {
        this.cb.onLog(`[CHAT] 0x0089 CHAT_ACK ok=${ev.ok}`);
        break;
      }
      case "ChatNot": {
        this.cb.onChat(ev.sender_nick, ev.message);
        break;
      }
      case "JoinBattleFieldAck": {
        this.inBattleField = ev.ok === 0;
        this.cb.onLog(`[FIELD] 0x0370 JOIN_BATTLE_FIELD_ACK ok=${ev.ok}`);
        if (ev.ok === 0) {
          this.sendTcp({ cmd: "BattleFieldLoadComplete" });
          this.cb.onStatus("online", "ONLINE — Ruben BattleField (0x0379 sync)");
        }
        break;
      }
      case "ProtocolError": {
        this.cb.onLog(`[ERR] ${ev.reason}`);
        break;
      }
      default:
        break;
    }
  }

  private emitStats(): void {
    this.cb.onStats(this.txCount, this.rxCount, this.udpCount);
  }

  private stopTimers(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.udpKeepaliveTimer !== null) {
      clearInterval(this.udpKeepaliveTimer);
      this.udpKeepaliveTimer = null;
    }
  }

  disconnect(): void {
    this.manualDisconnect = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopTimers();
    if (this.tcpWs) {
      this.tcpWs.close(1000, "client_disconnect");
      this.tcpWs = null;
    }
    if (this.udpWs) {
      this.udpWs.close(1000, "client_disconnect");
      this.udpWs = null;
    }
    this.inBattleField = false;
  }
}

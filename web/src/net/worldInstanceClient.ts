/**
 * Multi-Tenant Live Shared-World MMORPG Town Instance WebSocket Client (`worldInstanceClient.ts`).
 *
 * Connects `HEAV3NS-CLIENT` to `HEAV3NS-SERVER` `WS /v1/world/ws/:world_slug` with full parity
 * to GALXAI's `ADR-0008`, `ADR-0009`, `ADR-0014`, and `REPORT-043` streaming guarantees:
 * - Three-boundary tenant realm scoping (`realm_id`, `world_slug`, `channel_id`) + `generation_epoch`.
 * - 20 Hz server-coalesced `world_delta_batch` unpacking (cutting N² move frames up to 48×).
 * - Monotonic `room_seq` tracking with zero-rewind `resume_from_seq` replay on reconnect &
 *   `stream_gap` self-healing + automatic `sync_request` reconciliation for unknown AOI peers.
 * - Client-side Pong Watchdog (detects silent half-open TCP zombies after 2 missed pongs),
 *   browser `online` fast-reconnect, NTP-style EMA `rttMs`/`jitterMs`/`serverClockOffsetMs`,
 *   O(1) private town whispers (`world_whisper`), zero-reconnect `zone_transfer`, and `CloseFrame 4001`.
 */
import { resolveConfiguredApiBaseUrl } from "./onlineServiceClient.ts";

export interface RemoteWorldAvatar {
  peer_id: string;
  account_id: string | null;
  user_uid: number;
  unit_uid: number;
  nickname: string;
  hero_id: string;
  second_class_id: string;
  level: number;
  guild_name: string | null;
  guild_emblem: string | null;
  realm_id?: string;
  world_slug: string;
  channel_id: string;
  pos: [number, number, number];
  vel: [number, number, number];
  is_right: boolean;
  anim_state: string;
  pose_id: string | null;
  mount_id: string | null;
  pet_id: string | null;
  updated_at_ms: number;
}

export interface WorldInstancePopulation {
  realm_id?: string;
  world_slug: string;
  channel_id: string;
  player_count: number;
  capacity: number;
  generation_epoch?: number;
  room_seq?: number;
}

export interface WorldHelloOptions {
  token?: string;
  realm_id?: string;
  nickname: string;
  hero_id: string;
  second_class_id: string;
  unit_uid?: number;
  level?: number;
  guild_name?: string | null;
  guild_emblem?: string | null;
  pos?: [number, number, number];
  is_right?: boolean;
  mount_id?: string | null;
  pet_id?: string | null;
  channel_id?: string;
  resume_from_seq?: number;
}

export interface WorldSyncStats {
  realmId: string;
  worldSlug: string;
  channelId: string;
  generationEpoch: number;
  lastRoomSeq: number;
  batchesReceived: number;
  deltasApplied: number;
  gapsRecovered: number;
  syncRequestsSent: number;
  watchdogReconnects: number;
  connectTimeouts: number;
  reconnectAttempts: number;
  rttMs: number | null;
  jitterMs: number;
  serverClockOffsetMs: number;
  connected: boolean;
  state: "disconnected" | "connecting" | "connected";
}

export interface WorldInstanceCallbacks {
  onSnapshot?: (info: {
    selfPeerId: string;
    realmId: string;
    worldSlug: string;
    channelId: string;
    generationEpoch: number;
    roomSeq: number;
    onlineCount: number;
    remotePlayers: RemoteWorldAvatar[];
  }) => void;
  onPlayerJoin?: (avatar: RemoteWorldAvatar, onlineCount: number) => void;
  onPlayerLeave?: (peerId: string, nickname: string, onlineCount: number) => void;
  onPlayerMove?: (delta: {
    peer_id: string;
    pos: [number, number, number];
    vel: [number, number, number];
    is_right: boolean;
    anim_state: string;
    pose_id: string | null;
    updated_at_ms: number;
  }) => void;
  onPlayerAppearance?: (avatar: RemoteWorldAvatar) => void;
  onWorldChat?: (msg: {
    peer_id: string;
    sender_nick: string;
    message: string;
    realm_id: string;
    world_slug: string;
    channel_id: string;
    is_self: boolean;
  }) => void;
  onWorldWhisper?: (msg: {
    from_peer_id: string;
    from_nick: string;
    to_peer_id: string;
    message: string;
    realm_id: string;
    world_slug: string;
    is_self: boolean;
  }) => void;
  onStreamGap?: (gap: {
    reason: string;
    requested_after?: number;
    oldest_available?: number;
    current_seq?: number;
    skipped?: number;
  }) => void;
  onConnectionChange?: (connected: boolean, worldSlug: string, channelId: string) => void;
  onSessionTerminated?: (reason: string) => void;
}

const MOVE_MIN_INTERVAL_MS = 66; // ~15 Hz
const MOVE_KEEPALIVE_MS = 4_000;
const PING_INTERVAL_MS = 15_000;
const CONNECT_HANDSHAKE_TIMEOUT_MS = 12_000;
const MAX_MISSED_PONGS = 2;
const SYNC_REQUEST_COOLDOWN_MS = 3_000;
const FAST_RECONNECT_ATTEMPTS = 8;
const SLOW_RECONNECT_INTERVAL_MS = 30_000;
const WS_CONNECTING = 0;
const WS_OPEN = 1;

export async function fetchWorldInstances(
  baseUrl = resolveConfiguredApiBaseUrl(),
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
  realmId?: string
): Promise<{ totalOnline: number; instances: WorldInstancePopulation[] }> {
  try {
    const clean = baseUrl.replace(/\/+$/, "");
    const qs = realmId ? `?realm_id=${encodeURIComponent(realmId)}` : "";
    const resp = await fetchImpl(`${clean}/v1/worlds/instances${qs}`);
    if (!resp.ok) return { totalOnline: 0, instances: [] };
    const data = (await resp.json()) as {
      ok?: boolean;
      total_online?: number;
      instances?: WorldInstancePopulation[];
    };
    if (!data.ok) return { totalOnline: 0, instances: [] };
    return {
      totalOnline: data.total_online ?? 0,
      instances: Array.isArray(data.instances) ? data.instances : [],
    };
  } catch {
    return { totalOnline: 0, instances: [] };
  }
}

export class WorldInstanceClient {
  private readonly baseUrl: string;
  private readonly cb: WorldInstanceCallbacks;
  private readonly wsFactory: (url: string) => WebSocket;
  private ws: WebSocket | null = null;
  private manualClose = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private readonly onWindowOnlineBound: () => void;
  private readonly onVisibilityChangeBound: () => void;
  private onlineListenerAttached = false;
  private visibilityListenerAttached = false;

  public selfPeerId = "";
  public realmId = "elrios-main";
  public worldSlug = "ruben_village";
  public channelId = "ch-1";
  public generationEpoch = 1;
  public lastRoomSeq = 0;
  public onlineCount = 0;
  public connected = false;
  public rttMs: number | null = null;
  public jitterMs = 0;
  public serverClockOffsetMs = 0;

  private batchesReceived = 0;
  private deltasApplied = 0;
  private gapsRecovered = 0;
  private syncRequestsSent = 0;
  private watchdogReconnects = 0;
  private connectTimeouts = 0;
  private isReconnectOpen = false;
  private awaitingPong = false;
  private missedPongs = 0;
  private lastSyncRequestMs = 0;

  private lastHello: WorldHelloOptions | null = null;
  private helloProvider: (() => WorldHelloOptions) | null = null;
  private lastSentMoveMs = 0;
  private lastSentPos: [number, number, number] = [NaN, NaN, NaN];
  private lastSentRight = true;
  private lastSentAnim = "";
  private lastSentPose: string | null = null;
  private readonly peers = new Map<string, RemoteWorldAvatar>();

  constructor(
    cb: WorldInstanceCallbacks,
    baseUrl = resolveConfiguredApiBaseUrl(),
    wsFactory: (url: string) => WebSocket = (url) => new WebSocket(url)
  ) {
    this.cb = cb;
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.wsFactory = wsFactory;
    this.onWindowOnlineBound = () => {
      if (!this.manualClose && !this.connected && this.lastHello) {
        this.clearReconnectTimer();
        this.reconnectAttempt = 0;
        this.isReconnectOpen = true;
        if (this.ws && this.ws.readyState !== WS_OPEN) {
          this.closeSocketOnly();
        }
        this.openSocket();
      }
    };
    this.onVisibilityChangeBound = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        this.handleVisibilityResume();
      }
    };
  }

  /**
   * Called when the browser tab or native shell returns to the foreground.
   * Immediately pings + requests an authoritative snapshot if connected, or cancels
   * slow-retry backoff and reconnects immediately with `resume_from_seq`.
   */
  public handleVisibilityResume(): void {
    if (this.manualClose || !this.lastHello) return;
    if (this.ws && this.ws.readyState === WS_OPEN) {
      if (!this.awaitingPong) {
        this.awaitingPong = true;
      }
      this.sendJson({ type: "ping", ts: Date.now() });
      this.requestSyncSnapshot();
    } else if (!this.isConnecting()) {
      this.clearReconnectTimer();
      this.reconnectAttempt = 0;
      this.isReconnectOpen = true;
      this.openSocket();
    }
  }

  public isConnecting(): boolean {
    return Boolean(this.ws && this.ws.readyState === WS_CONNECTING);
  }

  public getReconnectAttempt(): number {
    return this.reconnectAttempt;
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearConnectTimer(): void {
    if (this.connectTimer !== null) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  private closeSocketOnly(): void {
    this.clearConnectTimer();
    this.stopPingLoop();
    const stale = this.ws;
    this.ws = null;
    this.connected = false;
    if (stale) {
      try {
        stale.close(1000, "superseded");
      } catch {
        // ignore
      }
    }
  }

  private resolveWsUrl(worldSlug: string): string {
    const slug = encodeURIComponent(worldSlug.trim().toLowerCase() || "ruben_village");
    const realmQs = `?realm_id=${encodeURIComponent(this.realmId)}`;
    if (this.baseUrl) {
      const wsBase = this.baseUrl.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:");
      return `${wsBase}/v1/world/ws/${slug}${realmQs}`;
    }
    if (typeof window !== "undefined" && window.location) {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      return `${proto}//${window.location.host}/v1/world/ws/${slug}${realmQs}`;
    }
    return `ws://127.0.0.1:8080/v1/world/ws/${slug}${realmQs}`;
  }

  private attachOnlineListener(): void {
    if (!this.onlineListenerAttached && typeof window !== "undefined") {
      window.addEventListener("online", this.onWindowOnlineBound);
      this.onlineListenerAttached = true;
    }
    if (!this.visibilityListenerAttached && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisibilityChangeBound);
      this.visibilityListenerAttached = true;
    }
  }

  private detachOnlineListener(): void {
    if (this.onlineListenerAttached && typeof window !== "undefined") {
      window.removeEventListener("online", this.onWindowOnlineBound);
      this.onlineListenerAttached = false;
    }
    if (this.visibilityListenerAttached && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.onVisibilityChangeBound);
      this.visibilityListenerAttached = false;
    }
  }

  /**
   * Registers a live hello snapshot supplier so every reconnect or foreground resume
   * sends the player's latest bearer token, hero, companions, guild, and live position.
   */
  public setHelloProvider(provider: (() => WorldHelloOptions) | null): void {
    this.helloProvider = provider;
  }

  public getRemotePlayers(): RemoteWorldAvatar[] {
    return Array.from(this.peers.values());
  }

  public getSyncStats(): WorldSyncStats {
    const state: WorldSyncStats["state"] = this.connected
      ? "connected"
      : this.isConnecting()
        ? "connecting"
        : "disconnected";
    return {
      realmId: this.realmId,
      worldSlug: this.worldSlug,
      channelId: this.channelId,
      generationEpoch: this.generationEpoch,
      lastRoomSeq: this.lastRoomSeq,
      batchesReceived: this.batchesReceived,
      deltasApplied: this.deltasApplied,
      gapsRecovered: this.gapsRecovered,
      syncRequestsSent: this.syncRequestsSent,
      watchdogReconnects: this.watchdogReconnects,
      connectTimeouts: this.connectTimeouts,
      reconnectAttempts: this.reconnectAttempt,
      rttMs: this.rttMs,
      jitterMs: this.jitterMs,
      serverClockOffsetMs: this.serverClockOffsetMs,
      connected: this.connected,
      state,
    };
  }

  public connect(worldSlug: string, hello: WorldHelloOptions): void {
    this.disconnect();
    this.manualClose = false;
    this.reconnectAttempt = 0;
    this.isReconnectOpen = false;
    this.lastRoomSeq = hello.resume_from_seq ?? 0;
    this.realmId = (hello.realm_id ?? this.realmId).trim().toLowerCase() || "elrios-main";
    this.worldSlug = worldSlug.trim().toLowerCase() || "ruben_village";
    this.lastHello = { ...hello, realm_id: this.realmId };
    this.attachOnlineListener();
    this.openSocket();
  }

  private openSocket(): void {
    if (typeof WebSocket === "undefined" && this.wsFactory.toString().includes("new WebSocket")) {
      return;
    }
    const url = this.resolveWsUrl(this.worldSlug);
    let sock: WebSocket;
    try {
      sock = this.wsFactory(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = sock;
    this.clearConnectTimer();
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      if (this.ws === sock && sock.readyState === WS_CONNECTING && !this.manualClose) {
        // Abort half-open TCP/TLS CONNECTING stalls (e.g. mobile LTE/5G handoff) instead of waiting 75-120s
        this.connectTimeouts += 1;
        this.closeSocketOnly();
        this.isReconnectOpen = true;
        this.scheduleReconnect();
      }
    }, CONNECT_HANDSHAKE_TIMEOUT_MS);
    const maybeUnrefConnect = this.connectTimer as unknown as { unref?: () => void };
    if (typeof maybeUnrefConnect.unref === "function") maybeUnrefConnect.unref();

    sock.addEventListener("open", () => {
      if (this.ws !== sock) return;
      this.clearConnectTimer();
      this.reconnectAttempt = 0;
      this.connected = true;
      this.awaitingPong = false;
      this.missedPongs = 0;
      // Reset dirty movement baseline so the first tick after (re)connect immediately broadcasts live pose
      this.lastSentPos = [NaN, NaN, NaN];
      this.lastSentMoveMs = 0;
      if (this.helloProvider) {
        try {
          const fresh = this.helloProvider();
          this.lastHello = {
            ...this.lastHello,
            ...fresh,
            realm_id: this.realmId,
          };
        } catch {
          // Keep last known hello if provider throws transiently
        }
      }
      if (this.lastHello) {
        const resumeSeq =
          this.isReconnectOpen && this.lastRoomSeq > 0
            ? this.lastRoomSeq
            : this.lastHello.resume_from_seq;
        this.sendJson({
          type: "hello",
          ...this.lastHello,
          realm_id: this.realmId,
          channel_id: this.isReconnectOpen ? this.channelId : this.lastHello.channel_id,
          ...(resumeSeq && resumeSeq > 0 ? { resume_from_seq: resumeSeq } : {}),
        });
      }
      this.isReconnectOpen = false;
      this.startPingLoop();
      this.cb.onConnectionChange?.(true, this.worldSlug, this.channelId);
    });

    sock.addEventListener("message", (ev: MessageEvent) => {
      if (this.ws !== sock || typeof ev.data !== "string") return;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(ev.data) as Record<string, unknown>;
      } catch {
        return;
      }
      this.handleServerMessage(parsed);
    });

    sock.addEventListener("close", (ev: CloseEvent) => {
      if (this.ws !== sock) return;
      this.clearConnectTimer();
      this.ws = null;
      this.connected = false;
      this.stopPingLoop();
      this.cb.onConnectionChange?.(false, this.worldSlug, this.channelId);

      if (ev.code === 4001) {
        this.manualClose = true;
        this.peers.clear();
        this.cb.onSessionTerminated?.(ev.reason || "session_terminated_by_server");
        return;
      }
      // CloseFrame 4008 (slow_consumer), 4009 (heartbeat), or transient drop -> clean reconnect with resume_from_seq
      if (!this.manualClose && ev.code !== 1000) {
        this.isReconnectOpen = true;
        this.scheduleReconnect();
      }
    });

    sock.addEventListener("error", () => {
      // close event handles reconnect cleanly
    });
  }

  private trackSeq(msg: Record<string, unknown>): void {
    const seq = Number(msg.seq ?? msg.room_seq ?? 0);
    if (Number.isFinite(seq) && seq > this.lastRoomSeq) {
      this.lastRoomSeq = seq;
    }
    const epoch = Number(msg.generation_epoch ?? 0);
    if (Number.isFinite(epoch) && epoch > 0) {
      this.generationEpoch = epoch;
    }
  }

  /** Requests an authoritative in-band `world_snapshot` (rate-limited to 1 per 3s) without reconnecting. */
  public requestSyncSnapshot(): boolean {
    const now = Date.now();
    if (now - this.lastSyncRequestMs < SYNC_REQUEST_COOLDOWN_MS) return false;
    if (this.sendJson({ type: "sync_request" })) {
      this.lastSyncRequestMs = now;
      this.syncRequestsSent += 1;
      return true;
    }
    return false;
  }

  private applySingleMoveDelta(raw: Record<string, unknown>): void {
    const pid = String(raw.peer_id ?? "");
    if (!pid || pid === this.selfPeerId) return;
    const pos = (Array.isArray(raw.pos) ? raw.pos : [0, 0, 0]) as [number, number, number];
    const vel = (Array.isArray(raw.vel) ? raw.vel : [0, 0, 0]) as [number, number, number];
    const isRight = raw.is_right !== false;
    const animState = String(raw.anim_state ?? "wait");
    const poseId = typeof raw.pose_id === "string" ? raw.pose_id : null;
    const updatedAtMs = Number(raw.updated_at_ms ?? Date.now());
    const existing = this.peers.get(pid);
    if (existing) {
      existing.pos = pos;
      existing.vel = vel;
      existing.is_right = isRight;
      existing.anim_state = animState;
      existing.pose_id = poseId;
      existing.updated_at_ms = updatedAtMs;
    } else {
      // Unknown peer entered AOI or missed join -> trigger rate-limited authoritative snapshot resync!
      this.requestSyncSnapshot();
    }
    this.deltasApplied += 1;
    this.cb.onPlayerMove?.({
      peer_id: pid,
      pos,
      vel,
      is_right: isRight,
      anim_state: animState,
      pose_id: poseId,
      updated_at_ms: updatedAtMs,
    });
  }

  private handleServerMessage(msg: Record<string, unknown>): void {
    this.trackSeq(msg);
    switch (msg.type) {
      case "world_snapshot": {
        this.selfPeerId = String(msg.self_peer_id ?? "");
        this.realmId = String(msg.realm_id ?? this.realmId);
        this.worldSlug = String(msg.world_slug ?? this.worldSlug);
        this.channelId = String(msg.channel_id ?? "ch-1");
        this.generationEpoch = Number(msg.generation_epoch ?? this.generationEpoch);
        const roomSeq = Number(msg.room_seq ?? this.lastRoomSeq);
        if (Number.isFinite(roomSeq)) {
          this.lastRoomSeq = roomSeq;
        }
        this.onlineCount = Number(msg.online_count ?? 1);
        this.lastSentPos = [NaN, NaN, NaN];
        this.lastSentMoveMs = 0;
        this.peers.clear();
        const rawList = Array.isArray(msg.players) ? (msg.players as RemoteWorldAvatar[]) : [];
        const remotes: RemoteWorldAvatar[] = [];
        for (const av of rawList) {
          if (av.peer_id && av.peer_id !== this.selfPeerId) {
            this.peers.set(av.peer_id, av);
            remotes.push(av);
          }
        }
        this.cb.onSnapshot?.({
          selfPeerId: this.selfPeerId,
          realmId: this.realmId,
          worldSlug: this.worldSlug,
          channelId: this.channelId,
          generationEpoch: this.generationEpoch,
          roomSeq: this.lastRoomSeq,
          onlineCount: this.onlineCount,
          remotePlayers: remotes,
        });
        break;
      }
      case "stream_gap": {
        this.gapsRecovered += 1;
        this.cb.onStreamGap?.({
          reason: String(msg.reason ?? "stream_gap"),
          requested_after:
            typeof msg.requested_after === "number" ? msg.requested_after : undefined,
          oldest_available:
            typeof msg.oldest_available === "number" ? msg.oldest_available : undefined,
          current_seq: typeof msg.current_seq === "number" ? msg.current_seq : undefined,
          skipped: typeof msg.skipped === "number" ? msg.skipped : undefined,
        });
        break;
      }
      case "player_join": {
        const av = msg.avatar as RemoteWorldAvatar | undefined;
        const count = Number(msg.online_count ?? this.peers.size + 1);
        this.onlineCount = count;
        if (av && av.peer_id && av.peer_id !== this.selfPeerId) {
          this.peers.set(av.peer_id, av);
          this.cb.onPlayerJoin?.(av, count);
        }
        break;
      }
      case "player_leave": {
        const pid = String(msg.peer_id ?? "");
        const nick = String(msg.nickname ?? "");
        const count = Number(msg.online_count ?? Math.max(1, this.peers.size));
        this.onlineCount = count;
        if (pid) {
          this.peers.delete(pid);
          this.cb.onPlayerLeave?.(pid, nick, count);
        }
        break;
      }
      case "player_move": {
        this.applySingleMoveDelta(msg);
        break;
      }
      case "world_delta_batch": {
        this.batchesReceived += 1;
        const deltas = Array.isArray(msg.deltas)
          ? (msg.deltas as Array<Record<string, unknown>>)
          : [];
        for (const d of deltas) {
          this.applySingleMoveDelta(d);
        }
        break;
      }
      case "player_appearance": {
        const av = msg.avatar as RemoteWorldAvatar | undefined;
        if (av && av.peer_id && av.peer_id !== this.selfPeerId) {
          this.peers.set(av.peer_id, av);
          this.cb.onPlayerAppearance?.(av);
        }
        break;
      }
      case "world_chat": {
        const pid = String(msg.peer_id ?? "");
        this.cb.onWorldChat?.({
          peer_id: pid,
          sender_nick: String(msg.sender_nick ?? "Player"),
          message: String(msg.message ?? ""),
          realm_id: String(msg.realm_id ?? this.realmId),
          world_slug: String(msg.world_slug ?? this.worldSlug),
          channel_id: String(msg.channel_id ?? this.channelId),
          is_self: pid === this.selfPeerId,
        });
        break;
      }
      case "world_whisper": {
        const fromId = String(msg.from_peer_id ?? "");
        this.cb.onWorldWhisper?.({
          from_peer_id: fromId,
          from_nick: String(msg.from_nick ?? "Player"),
          to_peer_id: String(msg.to_peer_id ?? ""),
          message: String(msg.message ?? ""),
          realm_id: String(msg.realm_id ?? this.realmId),
          world_slug: String(msg.world_slug ?? this.worldSlug),
          is_self: fromId === this.selfPeerId,
        });
        break;
      }
      case "pong": {
        this.awaitingPong = false;
        this.missedPongs = 0;
        const now = Date.now();
        const sentTs = Number(msg.ts ?? 0);
        const serverMs = Number(msg.server_ms ?? 0);
        if (Number.isFinite(sentTs) && sentTs > 0) {
          const sampleRtt = Math.max(0, now - sentTs);
          if (this.rttMs === null) {
            this.rttMs = sampleRtt;
            this.jitterMs = 0;
          } else {
            const delta = Math.abs(sampleRtt - this.rttMs);
            this.jitterMs = Math.round(this.jitterMs * 0.75 + delta * 0.25);
            this.rttMs = Math.round(this.rttMs * 0.75 + sampleRtt * 0.25);
          }
          if (Number.isFinite(serverMs) && serverMs > 0) {
            const sampleOffset = serverMs + sampleRtt / 2 - now;
            this.serverClockOffsetMs = Math.round(
              this.serverClockOffsetMs === 0
                ? sampleOffset
                : this.serverClockOffsetMs * 0.75 + sampleOffset * 0.25
            );
          }
        }
        break;
      }
      default:
        break;
    }
  }

  /**
   * Atomically transfers the player to another town/world (and optionally another realm tenant)
   * over the same persistent WebSocket (zero reconnect delay).
   */
  public transferWorld(
    targetWorldSlug: string,
    pos?: [number, number, number],
    channelId?: string,
    targetRealmId?: string
  ): void {
    const clean = targetWorldSlug.trim().toLowerCase() || "ruben_village";
    this.worldSlug = clean;
    if (targetRealmId) {
      this.realmId = targetRealmId.trim().toLowerCase() || "elrios-main";
    }
    this.lastRoomSeq = 0;
    if (this.lastHello) {
      this.lastHello.pos = pos ?? this.lastHello.pos;
      this.lastHello.realm_id = this.realmId;
    }
    this.lastSentPos = [NaN, NaN, NaN];
    this.clearReconnectTimer();
    if (this.ws && this.ws.readyState === WS_OPEN) {
      this.sendJson({
        type: "zone_transfer",
        target_world_slug: clean,
        ...(targetRealmId ? { target_realm_id: this.realmId } : {}),
        pos: pos ?? [0, 0, 0],
        channel_id: channelId,
      });
    } else if (!this.manualClose && this.lastHello) {
      // Close any stale CONNECTING/CLOSING socket before opening a new one so sockets never leak or race.
      if (this.ws) {
        this.closeSocketOnly();
      }
      this.isReconnectOpen = false;
      this.openSocket();
    }
  }

  public transferRealm(targetRealmId: string, targetWorldSlug = this.worldSlug): void {
    this.transferWorld(targetWorldSlug, this.lastHello?.pos, undefined, targetRealmId);
  }

  /**
   * Streams dirty-checked player movement at up to 15 Hz (plus 4s keepalive when idle).
   */
  public sendMovement(
    pos: [number, number, number],
    vel: [number, number, number],
    isRight: boolean,
    animState: string,
    poseId: string | null = null
  ): boolean {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return false;
    const now = Date.now();
    const dx = pos[0] - this.lastSentPos[0];
    const dy = pos[1] - this.lastSentPos[1];
    const dz = pos[2] - this.lastSentPos[2];
    const distSq = Number.isFinite(dx * dx + dy * dy + dz * dz) ? dx * dx + dy * dy + dz * dz : 1e9;
    const stateChanged =
      isRight !== this.lastSentRight ||
      animState !== this.lastSentAnim ||
      poseId !== this.lastSentPose;
    const movedEnough = distSq >= 16; // >= 4 cm
    const keepaliveDue = now - this.lastSentMoveMs >= MOVE_KEEPALIVE_MS;

    if (!stateChanged && !movedEnough && !keepaliveDue) return false;
    if (!stateChanged && now - this.lastSentMoveMs < MOVE_MIN_INTERVAL_MS) return false;

    this.lastSentMoveMs = now;
    this.lastSentPos = [pos[0], pos[1], pos[2]];
    this.lastSentRight = isRight;
    this.lastSentAnim = animState;
    this.lastSentPose = poseId;
    if (this.lastHello) {
      this.lastHello.pos = [pos[0], pos[1], pos[2]];
      this.lastHello.is_right = isRight;
    }

    return this.sendJson({
      type: "move",
      pos,
      vel,
      is_right: isRight,
      anim_state: animState,
      pose_id: poseId,
    });
  }

  public sendAppearance(patch: Partial<WorldHelloOptions>): boolean {
    if (this.lastHello) {
      Object.assign(this.lastHello, patch);
    }
    return this.sendJson({ type: "appearance", ...patch });
  }

  public sendTownChat(message: string): boolean {
    const clean = message.trim();
    if (!clean) return false;
    return this.sendJson({ type: "chat", message: clean });
  }

  public sendWhisper(targetPeerId: string, message: string): boolean {
    const cleanTarget = targetPeerId.trim();
    const cleanMsg = message.trim();
    if (!cleanTarget || !cleanMsg) return false;
    return this.sendJson({ type: "whisper", to_peer_id: cleanTarget, message: cleanMsg });
  }

  /** Exposed for deterministic tests of the client-side half-open TCP pong watchdog. */
  public checkHeartbeatWatchdogTick(): boolean {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return false;
    if (this.awaitingPong) {
      this.missedPongs += 1;
      if (this.missedPongs >= MAX_MISSED_PONGS) {
        this.watchdogReconnects += 1;
        this.awaitingPong = false;
        this.missedPongs = 0;
        const stale = this.ws;
        this.ws = null;
        this.connected = false;
        this.stopPingLoop();
        try {
          stale.close(4009, "pong_watchdog_timeout");
        } catch {
          // ignore
        }
        this.isReconnectOpen = true;
        this.scheduleReconnect();
        return true;
      }
    }
    this.awaitingPong = true;
    this.sendJson({ type: "ping", ts: Date.now() });
    return false;
  }

  private sendJson(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.awaitingPong = true;
    this.sendJson({ type: "ping", ts: Date.now() });
    this.pingTimer = setInterval(() => {
      this.checkHeartbeatWatchdogTick();
    }, PING_INTERVAL_MS);
    const maybeUnref = this.pingTimer as unknown as { unref?: () => void };
    if (typeof maybeUnref.unref === "function") maybeUnref.unref();
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.manualClose || !this.lastHello || this.reconnectTimer !== null) {
      return;
    }
    this.reconnectAttempt += 1;
    // Fast exponential backoff for attempts 1..8 (1s..15s), then gentle capped 30s slow-retry
    // so long container restarts or flaky Wi-Fi never permanently orphan a live town session.
    const delayMs =
      this.reconnectAttempt <= FAST_RECONNECT_ATTEMPTS
        ? Math.min(15_000, 1_000 * Math.pow(2, this.reconnectAttempt - 1)) +
          Math.floor(Math.random() * 400)
        : SLOW_RECONNECT_INTERVAL_MS + Math.floor(Math.random() * 2_500);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manualClose && this.lastHello) {
        this.openSocket();
      }
    }, delayMs);
    const maybeUnref = this.reconnectTimer as unknown as { unref?: () => void };
    if (typeof maybeUnref.unref === "function") maybeUnref.unref();
  }

  public disconnect(): void {
    this.manualClose = true;
    this.detachOnlineListener();
    this.clearReconnectTimer();
    this.closeSocketOnly();
    this.peers.clear();
  }
}

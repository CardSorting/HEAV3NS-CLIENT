/**
 * Typed HTTP + Bearer Session + SSE Client for `HEAV3NS-SERVER` (`onlineServiceClient.ts`).
 *
 * Implements GALXAI's Epoch-Fenced Auth & Single-Flight SWR Client Invariants:
 * - Monotonic `authEpoch` fencing: login/logout/revoke-all/401 bumps `authEpoch` so stale in-flight
 *   responses can NEVER overwrite newer authenticated or logged-out state.
 * - In-flight Single-Flight deduplication on `registerOrLogin` and `syncProfileState`.
 * - Optimistic `expected_revision` CAS + automatic `409 Conflict` server-profile self-healing.
 * - Server-authoritative idempotent Cash Shop & Gacha Wish settlement (`Idempotency-Key`).
 */

export interface OnlineBootstrapInfo {
  ok: boolean;
  service: string;
  online_mode: boolean;
  asset_base_url: string;
  capabilities: {
    auth_sessions: boolean;
    cloud_profile_sync: boolean;
    knc_tcp_tunnel: string;
    knc_udp_tunnel: string;
    live_sse_stream: string;
    guilds: boolean;
    sparring_rooms: boolean;
    pvp_queue: string;
    dungeon_queue: string;
  };
}

export interface OnlineAccountSummary {
  account_id: string;
  user_uid: number;
  username: string;
  status: string;
  platform_role: string;
}

export interface OnlineCharacterUnit {
  unit_uid: number;
  owner_user_uid: number;
  account_id: string;
  client_uid: string;
  hero_id: string;
  second_class_id: string;
  unit_class: number;
  nickname: string;
  level: number;
  exp: number;
  ed: number;
  base_hp: number;
  total_hp: number;
  last_map_id: number;
  last_world_slug: string;
  created_at: string;
}

export interface OnlineProfileBundle {
  account_id: string;
  user_uid: number;
  username: string;
  selected_unit_uid: number | null;
  selected_client_uid: string | null;
  kching_balance: number;
  characters: OnlineCharacterUnit[];
  inventory_json: Record<string, unknown>;
  cashshop_json: Record<string, unknown>;
  economy_json: Record<string, unknown>;
  companions_json: Record<string, unknown>;
  skills_json: Record<string, unknown>;
  poses_json: Record<string, unknown>;
  worlds_favorites: string[];
  revision: number;
  updated_at: string;
}

export interface OnlineProfilePatch {
  expected_revision?: number;
  selected_unit_uid?: number;
  selected_client_uid?: string;
  kching_balance?: number;
  inventory_json?: Record<string, unknown>;
  cashshop_json?: Record<string, unknown>;
  economy_json?: Record<string, unknown>;
  companions_json?: Record<string, unknown>;
  skills_json?: Record<string, unknown>;
  poses_json?: Record<string, unknown>;
  worlds_favorites?: string[];
}

export interface OnlineSettlementResult {
  ok: boolean;
  tx_id?: string;
  receipt_hash?: string;
  deduplicated?: boolean;
  kching_balance?: number;
  revision?: number;
  drops?: Array<{ pull_index: number; rarity: number; reward_id: string }>;
  error?: string;
}

export interface OnlinePresencePeer {
  account_id: string;
  user_uid: number;
  unit_uid: number;
  nickname: string;
  hero_id: string;
  second_class_id: string;
  world_slug: string;
  map_id: number;
  pos: [number, number, number];
  is_right: boolean;
  pose_id: string | null;
  last_seen_ms: number;
}

export interface OnlineAuthResult {
  ok: boolean;
  offline?: boolean;
  token?: string;
  account?: OnlineAccountSummary;
  profile?: OnlineProfileBundle;
  error?: string;
}

export interface OnlineEventMessage {
  event: string;
  data: Record<string, unknown>;
}

const TOKEN_STORAGE_KEY = "heav3ns_online_token_v1";

function safeReadToken(): string {
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis && globalThis.localStorage) {
      return globalThis.localStorage.getItem(TOKEN_STORAGE_KEY) ?? "";
    }
  } catch {
    // ignore storage restriction
  }
  return "";
}

function safeWriteToken(token: string): void {
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis && globalThis.localStorage) {
      if (token) globalThis.localStorage.setItem(TOKEN_STORAGE_KEY, token);
      else globalThis.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage restriction
  }
}

function generateIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "")
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export function resolveConfiguredApiBaseUrl(): string {
  const envBase = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_HEAV3NS_API_BASE;
  return (envBase ?? "").trim().replace(/\/+$/, "");
}

export function resolveConfiguredAssetBaseUrl(fallback = "/staging/assets"): string {
  const envBase = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_HEAV3NS_ASSET_BASE;
  const trimmed = (envBase ?? "").trim().replace(/\/+$/, "");
  return trimmed || fallback;
}

export class OnlineServiceClient {
  public readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private token: string;
  private authEpoch = 0;
  private inFlightLogin: Promise<OnlineAuthResult> | null = null;
  private inFlightProfileSync: Promise<OnlineProfileBundle | null> | null = null;
  public serverReachable = false;
  public bootstrapInfo: OnlineBootstrapInfo | null = null;
  public account: OnlineAccountSummary | null = null;
  public profile: OnlineProfileBundle | null = null;
  public onProfileHealed?: (profile: OnlineProfileBundle) => void;

  constructor(
    baseUrl = resolveConfiguredApiBaseUrl(),
    fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
    initialToken?: string
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetchImpl = fetchImpl;
    this.token = initialToken !== undefined ? initialToken : safeReadToken();
  }

  public getAuthEpoch(): number {
    return this.authEpoch;
  }

  public getToken(): string {
    return this.token;
  }

  public isAuthenticated(): boolean {
    return Boolean(this.token && this.account);
  }

  public setToken(token: string): void {
    this.authEpoch += 1;
    this.token = token.trim();
    safeWriteToken(this.token);
  }

  private headers(withAuth = true, extra?: Record<string, string>): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": "application/json", ...(extra ?? {}) };
    if (withAuth && this.token) {
      h.Authorization = `Bearer ${this.token}`;
    }
    return h;
  }

  public async probeBootstrap(): Promise<OnlineBootstrapInfo | null> {
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/bootstrap`, {
        method: "GET",
      });
      if (!resp.ok) {
        this.serverReachable = false;
        return null;
      }
      const data = (await resp.json()) as OnlineBootstrapInfo;
      if (data?.ok) {
        this.serverReachable = true;
        this.bootstrapInfo = data;
        return data;
      }
      this.serverReachable = false;
      return null;
    } catch {
      this.serverReachable = false;
      return null;
    }
  }

  public async restoreSession(): Promise<OnlineAuthResult> {
    if (!this.token) {
      return { ok: false, error: "No stored session token." };
    }
    const startedEpoch = this.authEpoch;
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/auth/me`, {
        method: "GET",
        headers: this.headers(true),
      });
      if (startedEpoch !== this.authEpoch) {
        return { ok: false, error: "Session epoch superseded." };
      }
      if (!resp.ok) {
        if (resp.status === 401 || resp.status === 403) {
          this.setToken("");
          this.account = null;
          this.profile = null;
        }
        return { ok: false, error: `HTTP ${resp.status}` };
      }
      const data = (await resp.json()) as {
        ok?: boolean;
        principal?: OnlineAccountSummary;
        profile?: OnlineProfileBundle;
      };
      if (startedEpoch !== this.authEpoch) {
        return { ok: false, error: "Session epoch superseded." };
      }
      if (data.ok && data.principal) {
        this.serverReachable = true;
        this.account = data.principal;
        this.profile = data.profile ?? null;
        return {
          ok: true,
          token: this.token,
          account: data.principal,
          profile: data.profile,
        };
      }
      return { ok: false, error: "Invalid session response." };
    } catch {
      return { ok: false, offline: true, error: "Server unreachable." };
    }
  }

  public async registerOrLogin(username: string, password: string): Promise<OnlineAuthResult> {
    if (this.inFlightLogin) {
      return this.inFlightLogin;
    }
    const startedEpoch = this.authEpoch;
    const task = (async (): Promise<OnlineAuthResult> => {
      const payload = JSON.stringify({ username: username.trim(), password });
      try {
        let resp = await this.fetchImpl(`${this.baseUrl}/v1/auth/login`, {
          method: "POST",
          headers: this.headers(false),
          body: payload,
        });
        if (resp.status === 401) {
          const regResp = await this.fetchImpl(`${this.baseUrl}/v1/auth/register`, {
            method: "POST",
            headers: this.headers(false),
            body: payload,
          });
          if (regResp.ok) {
            resp = regResp;
          }
        }
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          token?: string;
          account?: OnlineAccountSummary;
          profile?: OnlineProfileBundle;
          error?: { message?: string };
        };
        if (startedEpoch !== this.authEpoch) {
          return { ok: false, error: "Auth state changed during login." };
        }
        if (!resp.ok || !data.ok || !data.token) {
          return {
            ok: false,
            error: data.error?.message ?? `Authentication failed (HTTP ${resp.status})`,
          };
        }
        this.serverReachable = true;
        this.setToken(data.token);
        this.account = data.account ?? null;
        this.profile = data.profile ?? null;
        return {
          ok: true,
          token: data.token,
          account: data.account,
          profile: data.profile,
        };
      } catch {
        this.serverReachable = false;
        return { ok: false, offline: true, error: "Online server unreachable; staying in offline mode." };
      }
    })();
    this.inFlightLogin = task;
    try {
      return await task;
    } finally {
      if (this.inFlightLogin === task) {
        this.inFlightLogin = null;
      }
    }
  }

  public async logout(): Promise<void> {
    const prevToken = this.token;
    this.setToken("");
    this.account = null;
    this.profile = null;
    if (prevToken) {
      try {
        await this.fetchImpl(`${this.baseUrl}/v1/auth/logout`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${prevToken}` },
        });
      } catch {
        // ignore network failure during logout
      }
    }
  }

  public async revokeAllSessions(): Promise<boolean> {
    const prevToken = this.token;
    this.setToken("");
    this.account = null;
    this.profile = null;
    if (!prevToken) return false;
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/auth/revoke-all`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${prevToken}` },
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  /**
   * Epoch-fenced, single-flight profile sync with optimistic `expected_revision` CAS
   * and automatic `409 Conflict` server-profile self-healing.
   */
  public async syncProfileState(patch: OnlineProfilePatch): Promise<OnlineProfileBundle | null> {
    if (!this.token) return null;
    if (this.inFlightProfileSync) {
      return this.inFlightProfileSync;
    }
    const startedEpoch = this.authEpoch;
    const task = (async (): Promise<OnlineProfileBundle | null> => {
      try {
        const resp = await this.fetchImpl(`${this.baseUrl}/v1/profile/state`, {
          method: "PUT",
          headers: this.headers(true),
          body: JSON.stringify(patch),
        });
        if (startedEpoch !== this.authEpoch) return null;
        if (resp.status === 401 || resp.status === 403) {
          this.setToken("");
          this.account = null;
          this.profile = null;
          return null;
        }
        if (resp.status === 409) {
          const conflict = (await resp.json().catch(() => ({}))) as {
            profile?: OnlineProfileBundle;
          };
          if (startedEpoch !== this.authEpoch) return null;
          if (conflict.profile) {
            this.profile = conflict.profile;
            this.onProfileHealed?.(conflict.profile);
            return conflict.profile;
          }
          return null;
        }
        if (!resp.ok) return null;
        const data = (await resp.json()) as { ok?: boolean; profile?: OnlineProfileBundle };
        if (startedEpoch !== this.authEpoch) return null;
        if (data.ok && data.profile) {
          this.profile = data.profile;
          return data.profile;
        }
        return null;
      } catch {
        return null;
      }
    })();

    this.inFlightProfileSync = task;
    try {
      return await task;
    } finally {
      if (this.inFlightProfileSync === task) {
        this.inFlightProfileSync = null;
      }
    }
  }

  /**
   * Server-authoritative idempotent Cash Shop settlement (`Idempotency-Key` protected).
   */
  public async purchaseCashShopItem(
    itemId: string,
    priceKc: number,
    quantity = 1,
    idempotencyKey?: string
  ): Promise<OnlineSettlementResult> {
    if (!this.token) return { ok: false, error: "Not authenticated." };
    const startedEpoch = this.authEpoch;
    const idem = idempotencyKey?.trim() || generateIdempotencyKey("cs");
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/cashshop/purchase`, {
        method: "POST",
        headers: this.headers(true, { "Idempotency-Key": idem }),
        body: JSON.stringify({ item_id: itemId, price_kc: priceKc, quantity }),
      });
      const data = (await resp.json().catch(() => ({}))) as Omit<OnlineSettlementResult, "error"> & {
        error?: { message?: string } | string;
      };
      if (startedEpoch !== this.authEpoch) {
        return { ok: false, error: "Session epoch superseded." };
      }
      if (!resp.ok || !data.ok) {
        const msg =
          typeof data.error === "string"
            ? data.error
            : data.error?.message ?? `HTTP ${resp.status}`;
        return { ok: false, error: msg };
      }
      if (this.profile && typeof data.kching_balance === "number") {
        this.profile = {
          ...this.profile,
          kching_balance: data.kching_balance,
          revision: data.revision ?? this.profile.revision,
        };
      }
      return {
        ...data,
        error: typeof data.error === "string" ? data.error : data.error?.message,
      };
    } catch {
      return { ok: false, error: "Server unreachable." };
    }
  }

  /**
   * Server-authoritative idempotent Gacha Wish settlement (`POST /v1/economy/wish`).
   */
  public async castGachaWish(
    bannerId: string,
    count: 1 | 10 = 1,
    idempotencyKey?: string
  ): Promise<OnlineSettlementResult> {
    if (!this.token) return { ok: false, error: "Not authenticated." };
    const startedEpoch = this.authEpoch;
    const idem = idempotencyKey?.trim() || generateIdempotencyKey("wish");
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/economy/wish`, {
        method: "POST",
        headers: this.headers(true, { "Idempotency-Key": idem }),
        body: JSON.stringify({ banner_id: bannerId, count }),
      });
      const data = (await resp.json().catch(() => ({}))) as Omit<OnlineSettlementResult, "error"> & {
        error?: { message?: string } | string;
      };
      if (startedEpoch !== this.authEpoch) {
        return { ok: false, error: "Session epoch superseded." };
      }
      if (!resp.ok || !data.ok) {
        const msg =
          typeof data.error === "string"
            ? data.error
            : data.error?.message ?? `HTTP ${resp.status}`;
        return { ok: false, error: msg };
      }
      if (this.profile && typeof data.revision === "number") {
        this.profile = { ...this.profile, revision: data.revision };
      }
      return {
        ...data,
        error: typeof data.error === "string" ? data.error : data.error?.message,
      };
    } catch {
      return { ok: false, error: "Server unreachable." };
    }
  }

  public async createCharacter(input: {
    nickname: string;
    hero_id: string;
    second_class_id: string;
    client_uid?: string;
  }): Promise<OnlineCharacterUnit | null> {
    if (!this.token) return null;
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/roster/characters`, {
        method: "POST",
        headers: this.headers(true),
        body: JSON.stringify(input),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { ok?: boolean; character?: OnlineCharacterUnit };
      return data.ok ? data.character ?? null : null;
    } catch {
      return null;
    }
  }

  public async listGuilds(): Promise<unknown[]> {
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/guilds`);
      if (!resp.ok) return [];
      const data = (await resp.json()) as { ok?: boolean; guilds?: unknown[] };
      return data.ok && Array.isArray(data.guilds) ? data.guilds : [];
    } catch {
      return [];
    }
  }

  public async listSparringRooms(): Promise<unknown[]> {
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/sparring/rooms`);
      if (!resp.ok) return [];
      const data = (await resp.json()) as { ok?: boolean; rooms?: unknown[] };
      return data.ok && Array.isArray(data.rooms) ? data.rooms : [];
    } catch {
      return [];
    }
  }

  public async sendPresenceHeartbeat(input: {
    unit_uid: number;
    nickname: string;
    hero_id: string;
    second_class_id: string;
    world_slug: string;
    map_id?: number;
    pos: [number, number, number];
    is_right?: boolean;
    pose_id?: string | null;
  }): Promise<OnlinePresencePeer[]> {
    if (!this.token) return [];
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/presence/heartbeat`, {
        method: "POST",
        headers: this.headers(true),
        body: JSON.stringify(input),
      });
      if (!resp.ok) return [];
      const data = (await resp.json()) as { ok?: boolean; peers?: OnlinePresencePeer[] };
      return data.ok && Array.isArray(data.peers) ? data.peers : [];
    } catch {
      return [];
    }
  }

  public async sendOnlineChat(input: {
    sender_nick: string;
    message: string;
    world_slug?: string;
    channel?: string;
  }): Promise<boolean> {
    if (!this.token) return false;
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/chat/send`, {
        method: "POST",
        headers: this.headers(true),
        body: JSON.stringify(input),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  public subscribeEvents(
    topic: string,
    onEvent: (msg: OnlineEventMessage) => void
  ): () => void {
    if (typeof EventSource === "undefined") {
      return () => {};
    }
    const url = `${this.baseUrl}/v1/events/stream?topic=${encodeURIComponent(topic)}`;
    const es = new EventSource(url);
    const eventTypes = [
      "chat.message",
      "presence.update",
      "guild.created",
      "sparring.room_created",
      "sparring.chronicle",
    ];
    for (const evName of eventTypes) {
      es.addEventListener(evName, (evt: MessageEvent) => {
        try {
          const parsed = JSON.parse(String(evt.data ?? "{}")) as Record<string, unknown>;
          onEvent({ event: evName, data: parsed });
        } catch {
          // ignore malformed SSE payload
        }
      });
    }
    return () => {
      es.close();
    };
  }
}

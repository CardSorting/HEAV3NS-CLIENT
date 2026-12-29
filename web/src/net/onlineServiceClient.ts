/**
 * Typed HTTP + Bearer Session + SSE Client for `HEAV3NS-SERVER` (`onlineServiceClient.ts`).
 *
 * Implements GALXAI & HEAV3NS-SERVER Zenith Client Invariants:
 * - Monotonic `authEpoch` fencing (stale login/restore/sync responses can never overwrite newer state).
 * - In-flight Single-Flight deduplication on `registerOrLogin` and `syncProfileState`.
 * - Optimistic `expected_revision` CAS + automatic `409 Conflict` server-profile self-healing.
 * - Server-authoritative idempotent Cash Shop & Gacha Wish settlement (`Idempotency-Key`) with
 *   bounded single jittered retry ONLY on retryable `503 capacity` or `409 settlement_in_flight`.
 * - Complete endpoint parity: Auth, `revoke-all`, Cloud Profile, 16-Slot Roster, Cash Shop,
 *   Gacha Wish, Guilds, Sparring/RP Rooms, Presence, Chat, and `Last-Event-ID`/`stream.gap` SSE.
 */

import { setRuntimeAssetCdnBase } from "./cdnAssetUrl.ts";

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

export interface OnlineCashShopOrderLine {
  item_id: string;
  product_no?: number;
  product_id?: number;
  name?: string;
  category_label?: string;
  archetype?: string;
  hero_id?: string;
  price_kc: number;
  quantity: number;
}

export interface OnlineCashShopOrderRequest {
  items: OnlineCashShopOrderLine[];
  delivery_mode: "equip" | "bag" | "locker" | "gift";
  gift_recipient?: string;
}

export interface OnlineSettlementResult {
  ok: boolean;
  tx_id?: string;
  receipt_hash?: string;
  work_status?: string;
  deduplicated?: boolean;
  kching_balance?: number;
  paid_kching?: number;
  bonus_kching?: number;
  total_spent_kc?: number;
  delivery_mode?: string;
  claimed_count?: number;
  locker_entries?: Array<Record<string, unknown>>;
  owned_product_nos?: number[];
  spent_tickets?: number;
  spent_astrals?: number;
  wallet?: {
    astrals?: number;
    limitedVouchers?: number;
    standardTickets?: number;
    radiantStardust?: number;
    lumenShards?: number;
  };
  pity?: {
    fiveStarPity?: number;
    fourStarPity?: number;
    totalPulls?: number;
  };
  revision?: number;
  drops?: Array<{ pull_index: number; rarity: number; reward_id: string }>;
  classification?: string;
  retryable?: boolean;
  retry_after_secs?: number;
  error?: string;
}

export interface OnlineGuildRecord {
  guild_id: string;
  name: string;
  emblem: string;
  tagline: string;
  notice: string;
  level: number;
  honor_exp: number;
  max_members: number;
  members: Array<{
    account_id: string;
    user_uid: number;
    nickname: string;
    hero_id: string;
    second_class_id: string;
    grade: string;
    online: boolean;
  }>;
}

export interface OnlineSparringSlotRecord {
  slot_index: number;
  team: string;
  open: boolean;
  occupant_account_id: string | null;
  occupant_nickname: string | null;
  occupant_hero_id: string | null;
  ready: boolean;
  is_host: boolean;
  is_ai_harness?: boolean;
  model_id?: string | null;
}

export interface OnlineSparringChronicleEntry {
  id: string;
  sender: string;
  kind: string;
  text: string;
  created_at: string;
}

export interface OnlineSparringRoomRecord {
  room_id: string;
  room_code: string;
  channel_id: string;
  mode: string;
  theme: string;
  mood: string;
  title: string;
  scenario: string;
  stage_slug: string;
  host_account_id: string;
  host_nickname: string;
  max_players: number;
  slots?: OnlineSparringSlotRecord[];
  chronicles?: OnlineSparringChronicleEntry[];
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

export interface IapCatalogProduct {
  product_id: string;
  title: string;
  subtitle: string;
  kind: "consumable" | "non_renewing_pass";
  usd_cents: number;
  display_price_usd: string;
  base_kching: number;
  first_time_bonus_kching: number;
  repeat_bonus_kching: number;
  blessing_days: number;
  badge: string | null;
  first_time_bonus_available: boolean;
  effective_bonus_kching: number;
  total_kching: number;
}

export interface PromoRedemptionEntry {
  code: string;
  title: string;
  kching_granted: number;
  astrals_granted: number;
  blessing_days_granted: number;
  redeemed_at: string;
}

export interface IapCatalogResponse {
  ok: boolean;
  currency_conversion_rate: { kching_to_astrals: number; astrals_per_wish: number };
  wallet: {
    kching_balance: number;
    paid_kching: number;
    bonus_kching: number;
    astrals: number;
    blessing_expires_at_ms: number | null;
  };
  products: IapCatalogProduct[];
  promo_history?: PromoRedemptionEntry[];
}

export interface RedeemPromoCodeResult {
  ok: boolean;
  tx_id?: string;
  receipt_hash?: string;
  deduplicated?: boolean;
  code?: string;
  title?: string;
  kching_granted?: number;
  astrals_granted?: number;
  blessing_days_granted?: number;
  kching_balance?: number;
  bonus_kching?: number;
  astrals?: number;
  blessing_expires_at_ms?: number | null;
  redeemed_at?: string;
  revision?: number;
  error?: string;
}

export interface IapVerifyResult {
  ok: boolean;
  pending?: boolean;
  finish_allowed?: boolean;
  deduplicated?: boolean;
  tx_id?: string;
  receipt_hash?: string;
  product_id?: string;
  paid_kching_granted?: number;
  bonus_kching_granted?: number;
  total_kching_granted?: number;
  first_time_bonus_applied?: boolean;
  kching_balance?: number;
  paid_kching?: number;
  bonus_kching?: number;
  blessing_expires_at_ms?: number | null;
  revision?: number;
  error?: string;
}

export interface IapRestoreReceipt {
  platform: "apple" | "google";
  signed_transaction_info?: string;
  package_name?: string;
  product_id?: string;
  purchase_token?: string;
  order_id?: string;
}

export interface IapRestoreResult {
  ok: boolean;
  restored_count?: number;
  already_credited_count?: number;
  kching_balance?: number;
  astrals?: number;
  blessing_expires_at_ms?: number | null;
  revision?: number;
  error?: string;
}

export interface ConvertKcResult {
  ok: boolean;
  tx_id?: string;
  receipt_hash?: string;
  deduplicated?: boolean;
  converted_kc?: number;
  granted_astrals?: number;
  kching_balance?: number;
  astrals?: number;
  revision?: number;
  error?: string;
}

export interface OnlineAuthResult {
  ok: boolean;
  offline?: boolean;
  status?: number;
  code?: string;
  classification?: string;
  retryAfterSecs?: number;
  requestId?: string;
  token?: string;
  account?: OnlineAccountSummary;
  profile?: OnlineProfileBundle;
  error?: string;
}

export interface OnlineEventMessage {
  id?: string;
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

export function generateIdempotencyKey(prefix: string): string {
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

interface ParsedServerError {
  message: string;
  code?: string;
  classification?: string;
  retryable: boolean;
  retryAfterSecs?: number;
}

function parseServerError(
  status: number,
  headers: Headers,
  body: Record<string, unknown>
): ParsedServerError {
  const rawErr = body.error;
  const code =
    typeof rawErr === "object" && rawErr !== null && "code" in rawErr
      ? String((rawErr as { code?: unknown }).code ?? "")
      : status === 502 || status === 503 || status === 504
        ? "service_unavailable"
        : undefined;
  const message =
    typeof rawErr === "string"
      ? rawErr
      : typeof rawErr === "object" && rawErr !== null && "message" in rawErr
        ? String((rawErr as { message?: unknown }).message ?? `HTTP ${status}`)
        : status === 502 || status === 503 || status === 504
          ? "The server is waking up or temporarily unavailable. Please try again in a moment."
          : `HTTP ${status}`;
  const classification =
    typeof body.classification === "string"
      ? body.classification
      : status === 502 || status === 503 || status === 504
        ? "capacity"
        : undefined;
  const retryAfterHdr = Number(headers.get("retry-after") ?? "");
  const retryAfterSecs = Number.isFinite(retryAfterHdr) && retryAfterHdr > 0 ? retryAfterHdr : undefined;
  const retryable =
    body.retryable === true ||
    status === 502 ||
    status === 504 ||
    (status === 503 && classification !== "containment") ||
    (status === 409 && code === "settlement_in_flight");
  return { message, code, classification, retryable, retryAfterSecs };
}

function isTransientGatewayStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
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
  public onSessionInvalidated?: (reason: string) => void;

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

  /**
   * Immediately clears local session state and bumps `authEpoch` when notified of external
   * revocation (e.g., KNC WebSocket `CloseFrame 4001` or sibling tab logout broadcast).
   */
  public handleExternalRevocation(reason: string): void {
    const wasAuthed = Boolean(this.token || this.account);
    this.setToken("");
    this.account = null;
    this.profile = null;
    if (wasAuthed) {
      this.onSessionInvalidated?.(reason);
    }
  }

  private headers(withAuth = true, extra?: Record<string, string>): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": "application/json", ...(extra ?? {}) };
    if (withAuth && this.token) {
      h.Authorization = `Bearer ${this.token}`;
    }
    return h;
  }

  private checkAuthStatus(status: number, reason: string): boolean {
    if (status === 401 || status === 403) {
      this.handleExternalRevocation(reason);
      return true;
    }
    return false;
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs = 15_000
  ): Promise<Response> {
    if (init.signal || typeof AbortController === "undefined" || timeoutMs <= 0) {
      return this.fetchImpl(url, init);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  public async probeBootstrap(): Promise<OnlineBootstrapInfo | null> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const resp = await this.fetchWithTimeout(
          `${this.baseUrl}/v1/bootstrap`,
          { method: "GET" },
          12_000
        );
        if (!resp.ok) {
          if (attempt === 0 && isTransientGatewayStatus(resp.status)) {
            await sleepMs(350);
            continue;
          }
          this.serverReachable = false;
          return null;
        }
        const data = (await resp.json()) as OnlineBootstrapInfo;
        if (data?.ok) {
          this.serverReachable = true;
          this.bootstrapInfo = data;
          if (typeof data.asset_base_url === "string" && /^https?:\/\//i.test(data.asset_base_url)) {
            setRuntimeAssetCdnBase(data.asset_base_url);
          }
          return data;
        }
        this.serverReachable = false;
        return null;
      } catch {
        if (attempt === 0) {
          await sleepMs(350);
          continue;
        }
        this.serverReachable = false;
        return null;
      }
    }
    this.serverReachable = false;
    return null;
  }

  public async restoreSession(): Promise<OnlineAuthResult> {
    if (!this.token) {
      return { ok: false, error: "No stored session token." };
    }
    const startedEpoch = this.authEpoch;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const resp = await this.fetchWithTimeout(
          `${this.baseUrl}/v1/auth/me`,
          {
            method: "GET",
            headers: this.headers(true),
          },
          12_000
        );
        if (startedEpoch !== this.authEpoch) {
          return { ok: false, error: "Session epoch superseded." };
        }
        if (!resp.ok) {
          if (attempt === 0 && isTransientGatewayStatus(resp.status)) {
            await sleepMs(400);
            continue;
          }
          this.checkAuthStatus(resp.status, `session_restore_http_${resp.status}`);
          return { ok: false, status: resp.status, error: `HTTP ${resp.status}` };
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
        if (attempt === 0 && startedEpoch === this.authEpoch) {
          await sleepMs(400);
          continue;
        }
        return { ok: false, offline: true, error: "Server unreachable." };
      }
    }
    return { ok: false, offline: true, error: "Server unreachable." };
  }

  private async submitCredentials(
    endpoint: "/v1/auth/login" | "/v1/auth/register",
    username: string,
    password: string
  ): Promise<OnlineAuthResult> {
    if (this.inFlightLogin) {
      return this.inFlightLogin;
    }
    const startedEpoch = this.authEpoch;
    const isSafeColdBootRetry = endpoint === "/v1/auth/login";
    const task = (async (): Promise<OnlineAuthResult> => {
      const payload = JSON.stringify({ username: username.trim(), password });
      const maxAttempts = isSafeColdBootRetry ? 2 : 1;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        try {
          const resp = await this.fetchWithTimeout(
            `${this.baseUrl}${endpoint}`,
            {
              method: "POST",
              headers: this.headers(false),
              body: payload,
            },
            15_000
          );
          const raw = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
          const requestId = resp.headers.get("x-request-id") ?? undefined;
          if (startedEpoch !== this.authEpoch) {
            return { ok: false, error: "Auth state changed during request." };
          }
          if (!resp.ok || raw.ok !== true || typeof raw.token !== "string") {
            const parsed = parseServerError(resp.status, resp.headers, raw);
            if (
              attempt + 1 < maxAttempts &&
              isTransientGatewayStatus(resp.status) &&
              parsed.classification !== "containment"
            ) {
              await sleepMs(450);
              continue;
            }
            return {
              ok: false,
              status: resp.status,
              code: parsed.code,
              classification: parsed.classification,
              retryAfterSecs: parsed.retryAfterSecs,
              requestId,
              error: parsed.message,
            };
          }
          const account = (raw.account as OnlineAccountSummary | undefined) ?? undefined;
          const profile = (raw.profile as OnlineProfileBundle | undefined) ?? undefined;
          this.serverReachable = true;
          this.setToken(raw.token);
          this.account = account ?? null;
          this.profile = profile ?? null;
          return {
            ok: true,
            status: resp.status,
            requestId,
            token: raw.token,
            account,
            profile,
          };
        } catch {
          if (attempt + 1 < maxAttempts && startedEpoch === this.authEpoch) {
            await sleepMs(450);
            continue;
          }
          this.serverReachable = false;
          return {
            ok: false,
            offline: true,
            error: "Online server unreachable; staying in offline mode.",
          };
        }
      }
      this.serverReachable = false;
      return {
        ok: false,
        offline: true,
        error: "Online server unreachable; staying in offline mode.",
      };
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

  /** Explicit Sign In (`POST /v1/auth/login`) without silent auto-registration. */
  public async login(username: string, password: string): Promise<OnlineAuthResult> {
    return this.submitCredentials("/v1/auth/login", username, password);
  }

  /** Explicit Account Creation (`POST /v1/auth/register`) returning structured 409/429/400 errors. */
  public async register(username: string, password: string): Promise<OnlineAuthResult> {
    return this.submitCredentials("/v1/auth/register", username, password);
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
          error?: { code?: string; message?: string };
        };
        if (startedEpoch !== this.authEpoch) {
          return { ok: false, error: "Auth state changed during login." };
        }
        if (!resp.ok || !data.ok || !data.token) {
          return {
            ok: false,
            status: resp.status,
            code: data.error?.code,
            error: data.error?.message ?? `Authentication failed (HTTP ${resp.status})`,
          };
        }
        this.serverReachable = true;
        this.setToken(data.token);
        this.account = data.account ?? null;
        this.profile = data.profile ?? null;
        return {
          ok: true,
          status: resp.status,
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

  /** Apple Guideline 5.1.1(v) & Google Play self-service in-app account deletion (`DELETE /v1/auth/account`). */
  public async deleteAccount(
    confirmUsername: string,
    reason?: string
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.token) return { ok: false, error: "Not signed in." };
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/auth/account`, {
        method: "DELETE",
        headers: this.headers(true),
        body: JSON.stringify({ confirm_username: confirmUsername.trim(), reason }),
      });
      const raw = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok || raw.ok !== true) {
        const parsed = parseServerError(resp.status, resp.headers, raw);
        return { ok: false, error: parsed.message };
      }
      this.setToken("");
      this.account = null;
      this.profile = null;
      return { ok: true };
    } catch {
      return { ok: false, error: "Server unreachable; could not delete account." };
    }
  }

  // ---------------------------------------------------------------------------
  // Mobile IAP (Apple StoreKit 2 + Google Play Billing v7) & K-Ching -> Astrals
  // ---------------------------------------------------------------------------
  public async getIapCatalog(): Promise<IapCatalogResponse | null> {
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/iap/catalog`, {
        method: "GET",
        headers: this.headers(true),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as IapCatalogResponse;
      return data?.ok ? data : null;
    } catch {
      return null;
    }
  }

  public async verifyAppleIap(signedTransactionInfo: string): Promise<IapVerifyResult> {
    if (!this.token) return { ok: false, error: "Sign in required before purchase verification." };
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/iap/apple/verify`, {
        method: "POST",
        headers: this.headers(true),
        body: JSON.stringify({ signed_transaction_info: signedTransactionInfo }),
      });
      const raw = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok || raw.ok !== true) {
        const parsed = parseServerError(resp.status, resp.headers, raw);
        return { ok: false, error: parsed.message };
      }
      if (this.profile && typeof raw.kching_balance === "number") {
        this.profile = {
          ...this.profile,
          kching_balance: raw.kching_balance,
          revision: typeof raw.revision === "number" ? raw.revision : this.profile.revision,
        };
      }
      return raw as unknown as IapVerifyResult;
    } catch {
      return { ok: false, error: "Could not reach server to verify Apple purchase." };
    }
  }

  public async verifyGoogleIap(input: {
    package_name?: string;
    product_id: string;
    purchase_token: string;
    order_id?: string;
    obfuscated_account_id?: string;
  }): Promise<IapVerifyResult> {
    if (!this.token) return { ok: false, error: "Sign in required before purchase verification." };
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/iap/google/verify`, {
        method: "POST",
        headers: this.headers(true),
        body: JSON.stringify(input),
      });
      const raw = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if ((!resp.ok && resp.status !== 202) || raw.ok !== true) {
        const parsed = parseServerError(resp.status, resp.headers, raw);
        return { ok: false, error: parsed.message };
      }
      if (this.profile && typeof raw.kching_balance === "number") {
        this.profile = {
          ...this.profile,
          kching_balance: raw.kching_balance,
          revision: typeof raw.revision === "number" ? raw.revision : this.profile.revision,
        };
      }
      return raw as unknown as IapVerifyResult;
    } catch {
      return { ok: false, error: "Could not reach server to verify Google Play purchase." };
    }
  }

  public async verifySandboxIap(productId: string, txId?: string): Promise<IapVerifyResult> {
    if (!this.token) return { ok: false, error: "Sign in required." };
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/iap/sandbox/verify`, {
        method: "POST",
        headers: this.headers(true),
        body: JSON.stringify({ product_id: productId, tx_id: txId }),
      });
      const raw = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok || raw.ok !== true) {
        const parsed = parseServerError(resp.status, resp.headers, raw);
        return { ok: false, error: parsed.message };
      }
      if (this.profile && typeof raw.kching_balance === "number") {
        this.profile = {
          ...this.profile,
          kching_balance: raw.kching_balance,
          revision: typeof raw.revision === "number" ? raw.revision : this.profile.revision,
        };
      }
      return raw as unknown as IapVerifyResult;
    } catch {
      return { ok: false, error: "Could not reach server for sandbox grant." };
    }
  }

  public async restoreIapPurchases(receipts: IapRestoreReceipt[]): Promise<IapRestoreResult> {
    if (!this.token) return { ok: false, error: "Sign in required to restore purchases." };
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/iap/restore`, {
        method: "POST",
        headers: this.headers(true),
        body: JSON.stringify({ receipts }),
      });
      const raw = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok || raw.ok !== true) {
        const parsed = parseServerError(resp.status, resp.headers, raw);
        return { ok: false, error: parsed.message };
      }
      if (this.profile && typeof raw.kching_balance === "number") {
        this.profile = {
          ...this.profile,
          kching_balance: raw.kching_balance,
          revision: typeof raw.revision === "number" ? raw.revision : this.profile.revision,
        };
      }
      return raw as unknown as IapRestoreResult;
    } catch {
      return { ok: false, error: "Could not reach server to restore purchases." };
    }
  }

  /** Atomic 1:1 `K-Ching -> Astrals` server conversion (`POST /v1/economy/convert-kc`). */
  public async convertKChingToAstrals(
    amountKc: number,
    idempotencyKey?: string
  ): Promise<ConvertKcResult> {
    if (!this.token) return { ok: false, error: "Sign in required to convert K-Ching." };
    const idem = idempotencyKey?.trim() || generateIdempotencyKey("conv");
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/economy/convert-kc`, {
        method: "POST",
        headers: this.headers(true, { "Idempotency-Key": idem }),
        body: JSON.stringify({ amount_kc: Math.floor(amountKc) }),
      });
      const raw = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok || raw.ok !== true) {
        const parsed = parseServerError(resp.status, resp.headers, raw);
        return { ok: false, error: parsed.message };
      }
      if (this.profile && typeof raw.kching_balance === "number") {
        const prevEco =
          this.profile.economy_json && typeof this.profile.economy_json === "object"
            ? this.profile.economy_json
            : {};
        const prevWallet =
          prevEco.wallet && typeof prevEco.wallet === "object"
            ? (prevEco.wallet as Record<string, unknown>)
            : {};
        this.profile = {
          ...this.profile,
          kching_balance: raw.kching_balance,
          revision: typeof raw.revision === "number" ? raw.revision : this.profile.revision,
          ...(typeof raw.astrals === "number"
            ? {
                economy_json: {
                  ...prevEco,
                  wallet: { ...prevWallet, astrals: raw.astrals },
                },
              }
            : {}),
        };
      }
      return raw as unknown as ConvertKcResult;
    } catch {
      return { ok: false, error: "Could not reach server for currency conversion." };
    }
  }

  /** Server-authoritative Promo Code / Coupon redemption (`POST /v1/iap/promo/redeem`). */
  public async redeemPromoCode(
    code: string,
    idempotencyKey?: string
  ): Promise<RedeemPromoCodeResult> {
    if (!this.token) return { ok: false, error: "Sign in required to redeem promo codes." };
    const clean = code.trim().toUpperCase();
    const idem = idempotencyKey?.trim() || generateIdempotencyKey("promo");
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/iap/promo/redeem`, {
        method: "POST",
        headers: this.headers(true, { "Idempotency-Key": idem }),
        body: JSON.stringify({ code: clean }),
      });
      const raw = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      if (!resp.ok || raw.ok !== true) {
        const parsed = parseServerError(resp.status, resp.headers, raw);
        return { ok: false, error: parsed.message };
      }
      if (this.profile && typeof raw.kching_balance === "number") {
        const prevEco =
          this.profile.economy_json && typeof this.profile.economy_json === "object"
            ? this.profile.economy_json
            : {};
        const prevWallet =
          prevEco.wallet && typeof prevEco.wallet === "object"
            ? (prevEco.wallet as Record<string, unknown>)
            : {};
        this.profile = {
          ...this.profile,
          kching_balance: raw.kching_balance,
          revision: typeof raw.revision === "number" ? raw.revision : this.profile.revision,
          ...(typeof raw.astrals === "number"
            ? {
                economy_json: {
                  ...prevEco,
                  wallet: { ...prevWallet, astrals: raw.astrals },
                },
              }
            : {}),
        };
      }
      return raw as unknown as RedeemPromoCodeResult;
    } catch {
      return { ok: false, error: "Could not reach server to redeem promo code." };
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
        if (this.checkAuthStatus(resp.status, `profile_sync_http_${resp.status}`)) {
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

  private async executeIdempotentSettlement(
    path: string,
    payload: Record<string, unknown>,
    idempotencyKey: string,
    maxRetries = 1
  ): Promise<OnlineSettlementResult> {
    if (!this.token) return { ok: false, error: "Not authenticated." };
    const startedEpoch = this.authEpoch;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const resp = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method: "POST",
          headers: this.headers(true, { "Idempotency-Key": idempotencyKey }),
          body: JSON.stringify(payload),
        });
        const raw = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
        if (startedEpoch !== this.authEpoch) {
          return { ok: false, error: "Session epoch superseded." };
        }
        if (this.checkAuthStatus(resp.status, `settlement_http_${resp.status}`)) {
          return { ok: false, error: `HTTP ${resp.status}`, retryable: false };
        }
        if (!resp.ok || raw.ok !== true) {
          const parsed = parseServerError(resp.status, resp.headers, raw);
          // Bounded single retry ONLY for retryable 503 capacity or 409 settlement_in_flight
          // (never retries containment kill-switches or payload_mismatch!).
          if (parsed.retryable && attempt < maxRetries) {
            const delayMs = Math.min(400, Math.max(40, (parsed.retryAfterSecs ?? 0.1) * 100));
            await new Promise((r) => setTimeout(r, delayMs));
            continue;
          }
          return {
            ok: false,
            error: parsed.message,
            classification: parsed.classification,
            retryable: parsed.retryable,
            retry_after_secs: parsed.retryAfterSecs,
          };
        }

        const result: OnlineSettlementResult = {
          ok: true,
          tx_id: typeof raw.tx_id === "string" ? raw.tx_id : undefined,
          receipt_hash:
            typeof raw.receipt_hash === "string"
              ? raw.receipt_hash
              : resp.headers.get("x-heav3ns-work-sha256") ?? undefined,
          work_status: resp.headers.get("x-heav3ns-work-status") ?? undefined,
          deduplicated: Boolean(raw.deduplicated),
          kching_balance:
            typeof raw.kching_balance === "number" ? raw.kching_balance : undefined,
          paid_kching: typeof raw.paid_kching === "number" ? raw.paid_kching : undefined,
          bonus_kching: typeof raw.bonus_kching === "number" ? raw.bonus_kching : undefined,
          total_spent_kc:
            typeof raw.total_spent_kc === "number"
              ? raw.total_spent_kc
              : typeof raw.spent_kc === "number"
                ? raw.spent_kc
                : undefined,
          delivery_mode: typeof raw.delivery_mode === "string" ? raw.delivery_mode : undefined,
          claimed_count: typeof raw.claimed_count === "number" ? raw.claimed_count : undefined,
          locker_entries: Array.isArray(raw.locker_entries)
            ? (raw.locker_entries as Array<Record<string, unknown>>)
            : undefined,
          owned_product_nos: Array.isArray(raw.owned_product_nos)
            ? (raw.owned_product_nos as number[])
            : undefined,
          spent_tickets: typeof raw.spent_tickets === "number" ? raw.spent_tickets : undefined,
          spent_astrals: typeof raw.spent_astrals === "number" ? raw.spent_astrals : undefined,
          wallet:
            raw.wallet && typeof raw.wallet === "object"
              ? (raw.wallet as OnlineSettlementResult["wallet"])
              : undefined,
          pity:
            raw.pity && typeof raw.pity === "object"
              ? (raw.pity as OnlineSettlementResult["pity"])
              : undefined,
          revision: typeof raw.revision === "number" ? raw.revision : undefined,
          drops: Array.isArray(raw.drops)
            ? (raw.drops as OnlineSettlementResult["drops"])
            : undefined,
        };
        if (this.profile) {
          const prevEco =
            this.profile.economy_json && typeof this.profile.economy_json === "object"
              ? this.profile.economy_json
              : {};
          const prevWallet =
            prevEco.wallet && typeof prevEco.wallet === "object"
              ? (prevEco.wallet as Record<string, unknown>)
              : {};
          this.profile = {
            ...this.profile,
            kching_balance: result.kching_balance ?? this.profile.kching_balance,
            revision: result.revision ?? this.profile.revision,
            ...(result.wallet
              ? {
                  economy_json: {
                    ...prevEco,
                    wallet: { ...prevWallet, ...result.wallet },
                  },
                }
              : {}),
          };
        }
        return result;
      } catch {
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 80));
          continue;
        }
        return { ok: false, retryable: true, error: "Server unreachable." };
      }
    }
    return { ok: false, retryable: true, error: "Settlement retry budget exhausted." };
  }

  /**
   * Server-authoritative idempotent Cash Shop single-item settlement (`Idempotency-Key` protected).
   */
  public async purchaseCashShopItem(
    itemId: string,
    priceKc: number,
    quantity = 1,
    idempotencyKey?: string
  ): Promise<OnlineSettlementResult> {
    const idem = idempotencyKey?.trim() || generateIdempotencyKey("cs");
    return this.executeIdempotentSettlement(
      "/v1/cashshop/purchase",
      { item_id: itemId, price_kc: priceKc, quantity },
      idem
    );
  }

  /**
   * Server-authoritative atomic single- or multi-item Cash Shop checkout (`POST /v1/cashshop/purchase`).
   * Settles complete Fitting Room Looks, Costume Packages, Accessories, Companions, Carts, and Gifts
   * in ONE durable WAL transaction.
   */
  public async purchaseCashShopOrder(
    order: OnlineCashShopOrderRequest,
    idempotencyKey?: string
  ): Promise<OnlineSettlementResult> {
    const idem = idempotencyKey?.trim() || generateIdempotencyKey("cso");
    return this.executeIdempotentSettlement(
      "/v1/cashshop/purchase",
      {
        items: order.items,
        delivery_mode: order.delivery_mode,
        ...(order.gift_recipient ? { gift_recipient: order.gift_recipient } : {}),
      },
      idem
    );
  }

  /**
   * Server-authoritative idempotent Cash Locker claim (`POST /v1/cashshop/locker/claim`).
   */
  public async claimCashShopLocker(
    input: { entry_id?: string; claim_all?: boolean },
    idempotencyKey?: string
  ): Promise<OnlineSettlementResult> {
    const idem = idempotencyKey?.trim() || generateIdempotencyKey("csl");
    return this.executeIdempotentSettlement(
      "/v1/cashshop/locker/claim",
      {
        ...(input.entry_id ? { entry_id: input.entry_id } : {}),
        ...(input.claim_all ? { claim_all: true } : {}),
      },
      idem
    );
  }

  /**
   * Server-authoritative idempotent Gacha Wish settlement (`POST /v1/economy/wish`).
   */
  public async castGachaWish(
    bannerId: string,
    count: 1 | 10 = 1,
    idempotencyKey?: string
  ): Promise<OnlineSettlementResult> {
    const idem = idempotencyKey?.trim() || generateIdempotencyKey("wish");
    return this.executeIdempotentSettlement(
      "/v1/economy/wish",
      { banner_id: bannerId, count },
      idem
    );
  }

  // ---------------------------------------------------------------------------
  // 16-Slot Character Roster
  // ---------------------------------------------------------------------------
  public async listCharacters(): Promise<OnlineCharacterUnit[]> {
    if (!this.token) return [];
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/roster/characters`, {
        headers: this.headers(true),
      });
      if (!resp.ok) return [];
      const data = (await resp.json()) as { ok?: boolean; characters?: OnlineCharacterUnit[] };
      return data.ok && Array.isArray(data.characters) ? data.characters : [];
    } catch {
      return [];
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

  public async deleteCharacter(unitUid: number): Promise<boolean> {
    if (!this.token) return false;
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/roster/characters/${unitUid}`, {
        method: "DELETE",
        headers: this.headers(true),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  public async selectCharacter(unitUid: number): Promise<OnlineCharacterUnit | null> {
    if (!this.token) return null;
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/roster/select`, {
        method: "PUT",
        headers: this.headers(true),
        body: JSON.stringify({ unit_uid: unitUid }),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { ok?: boolean; character?: OnlineCharacterUnit };
      return data.ok ? data.character ?? null : null;
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Guilds & Sparring / RP Rooms
  // ---------------------------------------------------------------------------
  public async listGuilds(): Promise<OnlineGuildRecord[]> {
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/guilds`);
      if (!resp.ok) return [];
      const data = (await resp.json()) as { ok?: boolean; guilds?: OnlineGuildRecord[] };
      return data.ok && Array.isArray(data.guilds) ? data.guilds : [];
    } catch {
      return [];
    }
  }

  public async createGuild(input: {
    name: string;
    emblem?: string;
    tagline?: string;
    nickname: string;
    hero_id: string;
    second_class_id: string;
  }): Promise<OnlineGuildRecord | null> {
    if (!this.token) return null;
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/guilds`, {
        method: "POST",
        headers: this.headers(true),
        body: JSON.stringify(input),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { ok?: boolean; guild?: OnlineGuildRecord };
      return data.ok ? data.guild ?? null : null;
    } catch {
      return null;
    }
  }

  public async joinGuild(
    guildId: string,
    input: { nickname: string; hero_id: string; second_class_id: string }
  ): Promise<OnlineGuildRecord | null> {
    if (!this.token) return null;
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/guilds/${encodeURIComponent(guildId)}/join`, {
        method: "POST",
        headers: this.headers(true),
        body: JSON.stringify(input),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { ok?: boolean; guild?: OnlineGuildRecord };
      return data.ok ? data.guild ?? null : null;
    } catch {
      return null;
    }
  }

  public async leaveGuild(guildId: string): Promise<boolean> {
    if (!this.token) return false;
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/guilds/${encodeURIComponent(guildId)}/leave`, {
        method: "POST",
        headers: this.headers(true),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  public async listSparringRooms(): Promise<OnlineSparringRoomRecord[]> {
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/sparring/rooms`);
      if (!resp.ok) return [];
      const data = (await resp.json()) as { ok?: boolean; rooms?: OnlineSparringRoomRecord[] };
      return data.ok && Array.isArray(data.rooms) ? data.rooms : [];
    } catch {
      return [];
    }
  }

  public async getSparringRoom(roomId: string): Promise<OnlineSparringRoomRecord | null> {
    try {
      const resp = await this.fetchImpl(
        `${this.baseUrl}/v1/sparring/rooms/${encodeURIComponent(roomId)}`
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as { ok?: boolean; room?: OnlineSparringRoomRecord };
      return data.ok ? data.room ?? null : null;
    } catch {
      return null;
    }
  }

  public async createSparringRoom(input: {
    host_nickname: string;
    host_hero_id: string;
    title: string;
    scenario?: string;
    mode?: string;
    theme?: string;
    mood?: string;
    stage_slug?: string;
    max_players?: number;
    rp_room_only?: boolean;
    is_ai_harness?: boolean;
    model_id?: string;
  }): Promise<OnlineSparringRoomRecord | null> {
    if (!this.token) return null;
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/sparring/rooms`, {
        method: "POST",
        headers: this.headers(true),
        body: JSON.stringify(input),
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { ok?: boolean; room?: OnlineSparringRoomRecord };
      return data.ok ? data.room ?? null : null;
    } catch {
      return null;
    }
  }

  public async joinSparringRoom(
    roomId: string,
    input: {
      nickname: string;
      hero_id: string;
      preferred_slot?: number;
      rp_room_only?: boolean;
      is_ai_harness?: boolean;
      model_id?: string;
    }
  ): Promise<OnlineSparringRoomRecord | null> {
    if (!this.token) return null;
    try {
      const resp = await this.fetchImpl(
        `${this.baseUrl}/v1/sparring/rooms/${encodeURIComponent(roomId)}/join`,
        {
          method: "POST",
          headers: this.headers(true),
          body: JSON.stringify(input),
        }
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as { ok?: boolean; room?: OnlineSparringRoomRecord };
      return data.ok ? data.room ?? null : null;
    } catch {
      return null;
    }
  }

  public async leaveSparringRoom(roomId: string): Promise<boolean> {
    if (!this.token) return false;
    try {
      const resp = await this.fetchImpl(
        `${this.baseUrl}/v1/sparring/rooms/${encodeURIComponent(roomId)}/leave`,
        {
          method: "POST",
          headers: this.headers(true),
        }
      );
      return resp.ok;
    } catch {
      return false;
    }
  }

  public async appendSparringChronicle(
    roomId: string,
    input: { sender: string; kind?: string; text: string }
  ): Promise<boolean> {
    if (!this.token) return false;
    try {
      const resp = await this.fetchImpl(
        `${this.baseUrl}/v1/sparring/rooms/${encodeURIComponent(roomId)}/chronicle`,
        {
          method: "POST",
          headers: this.headers(true),
          body: JSON.stringify(input),
        }
      );
      return resp.ok;
    } catch {
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // Presence, Chat & Resilient SSE
  // ---------------------------------------------------------------------------
  public async listPresence(worldSlug?: string): Promise<OnlinePresencePeer[]> {
    try {
      const q = worldSlug ? `?world_slug=${encodeURIComponent(worldSlug)}` : "";
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/presence${q}`);
      if (!resp.ok) return [];
      const data = (await resp.json()) as { ok?: boolean; peers?: OnlinePresencePeer[] };
      return data.ok && Array.isArray(data.peers) ? data.peers : [];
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
      if (this.checkAuthStatus(resp.status, `presence_http_${resp.status}`)) {
        return [];
      }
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
      if (this.checkAuthStatus(resp.status, `chat_http_${resp.status}`)) {
        return false;
      }
      return resp.ok;
    } catch {
      return false;
    }
  }

  public subscribeEvents(
    topic: string,
    onEvent: (msg: OnlineEventMessage) => void,
    onGap?: () => void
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
      "guild.member_joined",
      "sparring.room_created",
      "sparring.member_joined",
      "sparring.chronicle",
      "stream.gap",
    ];
    for (const evName of eventTypes) {
      es.addEventListener(evName, (evt: MessageEvent) => {
        try {
          const parsed = JSON.parse(String(evt.data ?? "{}")) as Record<string, unknown>;
          if (evName === "stream.gap") {
            onGap?.();
            return;
          }
          onEvent({
            id: typeof evt.lastEventId === "string" && evt.lastEventId ? evt.lastEventId : undefined,
            event: evName,
            data: parsed,
          });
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

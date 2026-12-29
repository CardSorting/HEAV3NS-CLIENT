/**
 * Resilient Cloud Profile, Offline Outbox Queue, Cross-Tab BroadcastChannel & Live Presence Bridge
 * (`onlineSyncBridge.ts`).
 *
 * Bridges `OnlineServiceClient` with `HEAV3NS-CLIENT` pure state stores:
 * - Durable local offline outbox (`heav3ns_sync_outbox_v1`, max 64 entries) with stable
 *   `Idempotency-Key`s so offline purchases, wishes, and profile patches drain automatically in FIFO
 *   order upon reconnect with zero double-charges.
 * - Cross-tab `BroadcastChannel("heav3ns_online_sync_v1")` synchronizing logout, revoke-all,
 *   and authoritative profile revisions across sibling browser tabs.
 * - Automatic `409 Conflict` server-profile self-healing & `stream.gap` SSE re-hydration.
 */
import type {
  CashShopCheckoutRequest,
  CashShopCheckoutSettlementResult,
  CashShopLockerClaimSettlementResult,
  CashShopServerLockerEntry,
} from "../cashshop/types.ts";
import {
  generateIdempotencyKey,
  type OnlineAuthResult,
  type OnlineCashShopOrderRequest,
  type OnlineEventMessage,
  type OnlinePresencePeer,
  type OnlineProfileBundle,
  type OnlineProfilePatch,
  type OnlineServiceClient,
} from "./onlineServiceClient.ts";

export interface SyncBridgeCallbacks {
  collectPatch: () => OnlineProfilePatch;
  onHydrateProfile?: (profile: OnlineProfileBundle) => void;
  onRemoteChat?: (sender: string, message: string, worldSlug: string) => void;
  onPresencePeers?: (peers: OnlinePresencePeer[]) => void;
  onSessionInvalidated?: (reason: string) => void;
  onStatusLog?: (line: string) => void;
}

export type OutboxEntry =
  | {
      id: string;
      kind: "cashshop_purchase";
      idempotencyKey: string;
      itemId: string;
      priceKc: number;
      quantity: number;
      createdAtMs: number;
    }
  | {
      id: string;
      kind: "cashshop_order";
      idempotencyKey: string;
      order: OnlineCashShopOrderRequest;
      createdAtMs: number;
    }
  | {
      id: string;
      kind: "cashshop_locker_claim";
      idempotencyKey: string;
      entryId?: string;
      claimAll?: boolean;
      createdAtMs: number;
    }
  | {
      id: string;
      kind: "gacha_wish";
      idempotencyKey: string;
      bannerId: string;
      count: 1 | 10;
      createdAtMs: number;
    }
  | {
      id: string;
      kind: "profile_patch";
      patch: OnlineProfilePatch;
      createdAtMs: number;
    };

export interface SyncBridgeDiagnostics {
  serverReachable: boolean;
  authenticated: boolean;
  username: string | null;
  revision: number | null;
  authEpoch: number;
  outboxLength: number;
  sseActive: boolean;
}

export interface WishSettlementResult {
  ok: boolean;
  settledOnline: boolean;
  queuedOffline?: boolean;
  tx_id?: string;
  receipt_hash?: string;
  deduplicated?: boolean;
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
  error?: string;
}

const OUTBOX_STORAGE_KEY = "heav3ns_sync_outbox_v1";
const MAX_OUTBOX_ITEMS = 64;
const BROADCAST_CHANNEL_NAME = "heav3ns_online_sync_v1";

function loadOutboxFromStorage(): OutboxEntry[] {
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis && globalThis.localStorage) {
      const raw = globalThis.localStorage.getItem(OUTBOX_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as OutboxEntry[]).slice(0, MAX_OUTBOX_ITEMS) : [];
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function saveOutboxToStorage(entries: OutboxEntry[]): void {
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis && globalThis.localStorage) {
      if (entries.length === 0) {
        globalThis.localStorage.removeItem(OUTBOX_STORAGE_KEY);
      } else {
        globalThis.localStorage.setItem(
          OUTBOX_STORAGE_KEY,
          JSON.stringify(entries.slice(0, MAX_OUTBOX_ITEMS))
        );
      }
    }
  } catch {
    // ignore storage errors
  }
}

export class OnlineSyncBridge {
  private readonly client: OnlineServiceClient;
  private readonly cb: SyncBridgeCallbacks;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private presenceTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribeSse: (() => void) | null = null;
  private pendingPatch: OnlineProfilePatch | null = null;
  private outbox: OutboxEntry[] = [];
  private drainingOutbox = false;
  private profileFlushInFlight = false;
  private needsFollowupProfileFlush = false;
  private channel: BroadcastChannel | null = null;
  private onlineListenerBound = false;
  private readonly debounceMs: number;

  constructor(client: OnlineServiceClient, cb: SyncBridgeCallbacks, debounceMs = 1200) {
    this.client = client;
    this.cb = cb;
    this.debounceMs = debounceMs;
    this.outbox = loadOutboxFromStorage();

    this.client.onProfileHealed = (healed) => {
      this.cb.onHydrateProfile?.(healed);
      this.broadcastCrossTab({ type: "profile_rev", revision: healed.revision });
      this.cb.onStatusLog?.(
        `[ONLINE] Reconciled profile revision conflict -> server rev ${healed.revision}.`
      );
    };
    this.client.onSessionInvalidated = (reason) => {
      this.stopLiveStreams();
      this.cb.onSessionInvalidated?.(reason);
      this.cb.onStatusLog?.(`[ONLINE] Session invalidated (${reason}).`);
    };

    this.initCrossTabChannel();
    this.bindBrowserOnlineRecovery();
  }

  private initCrossTabChannel(): void {
    if (typeof BroadcastChannel === "undefined") return;
    try {
      this.channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      const maybeUnref = this.channel as unknown as { unref?: () => void };
      if (typeof maybeUnref.unref === "function") {
        maybeUnref.unref();
      }
      this.channel.onmessage = (ev: MessageEvent) => {
        const msg = ev.data as { type?: string; revision?: number; reason?: string } | null;
        if (!msg || typeof msg.type !== "string") return;
        if (msg.type === "auth_logout" || msg.type === "auth_revoke_all") {
          this.stopLiveStreams();
          this.client.handleExternalRevocation(msg.reason ?? msg.type);
        } else if (
          msg.type === "profile_rev" &&
          typeof msg.revision === "number" &&
          this.client.profile &&
          msg.revision > this.client.profile.revision
        ) {
          void this.client.restoreSession().then((res) => {
            if (res.ok && res.profile) {
              this.cb.onHydrateProfile?.(res.profile);
            }
          });
        }
      };
    } catch {
      this.channel = null;
    }
  }

  private broadcastCrossTab(payload: Record<string, unknown>): void {
    try {
      this.channel?.postMessage(payload);
    } catch {
      // ignore closed channel
    }
  }

  private bindBrowserOnlineRecovery(): void {
    if (this.onlineListenerBound) return;
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      this.onlineListenerBound = true;
      window.addEventListener("online", () => {
        this.cb.onStatusLog?.("[ONLINE] Network restored — draining offline sync outbox...");
        void this.drainOutbox();
      });
    }
  }

  public getOutboxLength(): number {
    return this.outbox.length;
  }

  public getDiagnostics(): SyncBridgeDiagnostics {
    return {
      serverReachable: this.client.serverReachable,
      authenticated: this.client.isAuthenticated(),
      username: this.client.account?.username ?? null,
      revision: this.client.profile?.revision ?? null,
      authEpoch: this.client.getAuthEpoch(),
      outboxLength: this.outbox.length,
      sseActive: this.unsubscribeSse !== null,
    };
  }

  private pushOutbox(entry: OutboxEntry): void {
    if (this.outbox.length >= MAX_OUTBOX_ITEMS) {
      this.outbox.shift();
    }
    this.outbox.push(entry);
    saveOutboxToStorage(this.outbox);
  }

  /**
   * Executes a server-authoritative Cash Shop purchase if online, or queues it in the durable
   * idempotent outbox if offline so it settles cleanly upon reconnection without double-charging.
   */
  public async settleOrQueueCashShopPurchase(
    itemId: string,
    priceKc: number,
    quantity = 1,
    idempotencyKey = generateIdempotencyKey("cs")
  ): Promise<boolean> {
    if (!this.client.isAuthenticated()) {
      this.pushOutbox({
        id: idempotencyKey,
        kind: "cashshop_purchase",
        idempotencyKey,
        itemId,
        priceKc,
        quantity,
        createdAtMs: Date.now(),
      });
      return false;
    }
    const res = await this.client.purchaseCashShopItem(itemId, priceKc, quantity, idempotencyKey);
    if (res.ok) {
      if (res.revision) {
        this.broadcastCrossTab({ type: "profile_rev", revision: res.revision });
      }
      return true;
    }
    if (res.retryable) {
      this.pushOutbox({
        id: idempotencyKey,
        kind: "cashshop_purchase",
        idempotencyKey,
        itemId,
        priceKc,
        quantity,
        createdAtMs: Date.now(),
      });
    }
    return false;
  }

  /**
   * Executes an atomic multi-item or single-item Cash Shop order against `POST /v1/cashshop/purchase`.
   * - Authenticated + server accepts -> returns authoritative `kching_balance`, `locker_entries`, `revision`.
   * - Authenticated + hard server reject (insufficient balance / containment / validation) -> returns `ok: false`
   *   so the UI rejects cleanly without granting phantom items!
   * - Authenticated + retryable transient transport drop -> queues in durable FIFO outbox with original `Idempotency-Key`.
   * - Unauthenticated local guest mode -> returns `ok: true, settledOnline: false` without polluting another account's outbox.
   */
  public async settleOrQueueCashShopOrder(
    req: CashShopCheckoutRequest
  ): Promise<CashShopCheckoutSettlementResult> {
    const idem = req.idempotency_key?.trim() || generateIdempotencyKey("cso");
    const order: OnlineCashShopOrderRequest = {
      items: req.items,
      delivery_mode: req.delivery_mode,
      gift_recipient: req.gift_recipient,
    };
    if (!this.client.isAuthenticated()) {
      return {
        ok: true,
        settledOnline: false,
        queuedOffline: false,
      };
    }
    const res = await this.client.purchaseCashShopOrder(order, idem);
    if (res.ok) {
      if (res.revision) {
        this.broadcastCrossTab({ type: "profile_rev", revision: res.revision });
      }
      return {
        ok: true,
        settledOnline: true,
        tx_id: res.tx_id,
        receipt_hash: res.receipt_hash,
        deduplicated: res.deduplicated,
        kching_balance: res.kching_balance,
        revision: res.revision,
        locker_entries: res.locker_entries as CashShopServerLockerEntry[] | undefined,
        owned_product_nos: res.owned_product_nos,
      };
    }
    if (res.retryable) {
      this.pushOutbox({
        id: idem,
        kind: "cashshop_order",
        idempotencyKey: idem,
        order,
        createdAtMs: Date.now(),
      });
      return {
        ok: true,
        settledOnline: false,
        queuedOffline: true,
        retryable: true,
        error: res.error,
      };
    }
    return {
      ok: false,
      settledOnline: false,
      classification: res.classification,
      retryable: false,
      error: res.error ?? "Cash Shop purchase rejected by server.",
    };
  }

  /**
   * Executes a server-authoritative Cash Locker claim (`POST /v1/cashshop/locker/claim`).
   */
  public async settleOrQueueCashShopLockerClaim(input: {
    entryId?: string;
    claimAll?: boolean;
    idempotencyKey?: string;
  }): Promise<CashShopLockerClaimSettlementResult> {
    const idem = input.idempotencyKey?.trim() || generateIdempotencyKey("csl");
    if (!this.client.isAuthenticated()) {
      return { ok: true, settledOnline: false, queuedOffline: false };
    }
    const res = await this.client.claimCashShopLocker(
      { entry_id: input.entryId, claim_all: input.claimAll },
      idem
    );
    if (res.ok) {
      if (res.revision) {
        this.broadcastCrossTab({ type: "profile_rev", revision: res.revision });
      }
      return {
        ok: true,
        settledOnline: true,
        claimed_count: res.claimed_count,
        revision: res.revision,
      };
    }
    if (res.retryable) {
      this.pushOutbox({
        id: idem,
        kind: "cashshop_locker_claim",
        idempotencyKey: idem,
        entryId: input.entryId,
        claimAll: input.claimAll,
        createdAtMs: Date.now(),
      });
      return { ok: true, settledOnline: false, queuedOffline: true, error: res.error };
    }
    return {
      ok: false,
      settledOnline: false,
      error: res.error ?? "Cash Locker claim rejected by server.",
    };
  }

  /**
   * Executes a server-authoritative Gacha Wish (`POST /v1/economy/wish`) with `Idempotency-Key`:
   * - Flushes any pending dirty profile patch first so recently claimed free diary/voucher/shatter
   *   rewards are committed on the server before wish balance verification.
   * - Returns authoritative `wallet`, `tx_id`, `pity`, and `revision` on accept.
   * - Hard server reject (insufficient currency / cap / containment) returns `ok: false` so the
   *   client never grants phantom pulls or silently swallows errors.
   * - Queues in durable FIFO outbox ONLY on retryable transient transport drops.
   */
  public async settleGachaWishOrder(
    bannerId: string,
    count: 1 | 10 = 1,
    idempotencyKey = generateIdempotencyKey("wish")
  ): Promise<WishSettlementResult> {
    if (!this.client.isAuthenticated()) {
      return { ok: true, settledOnline: false, queuedOffline: false };
    }
    if (this.syncTimer || this.pendingPatch || this.profileFlushInFlight) {
      await this.flushProfileSync();
    }
    const res = await this.client.castGachaWish(bannerId, count, idempotencyKey);
    if (res.ok) {
      if (res.revision) {
        this.broadcastCrossTab({ type: "profile_rev", revision: res.revision });
      }
      return {
        ok: true,
        settledOnline: true,
        tx_id: res.tx_id,
        receipt_hash: res.receipt_hash,
        deduplicated: res.deduplicated,
        spent_tickets: res.spent_tickets,
        spent_astrals: res.spent_astrals,
        wallet: res.wallet,
        pity: res.pity,
        revision: res.revision,
        drops: res.drops,
      };
    }
    if (res.retryable) {
      this.pushOutbox({
        id: idempotencyKey,
        kind: "gacha_wish",
        idempotencyKey,
        bannerId,
        count,
        createdAtMs: Date.now(),
      });
      return {
        ok: true,
        settledOnline: false,
        queuedOffline: true,
        retryable: true,
        error: res.error,
      };
    }
    return {
      ok: false,
      settledOnline: false,
      classification: res.classification,
      retryable: false,
      error: res.error ?? "Wish could not be completed by server.",
    };
  }

  public async settleOrQueueGachaWish(
    bannerId: string,
    count: 1 | 10 = 1,
    idempotencyKey = generateIdempotencyKey("wish")
  ): Promise<boolean> {
    if (!this.client.isAuthenticated()) {
      this.pushOutbox({
        id: idempotencyKey,
        kind: "gacha_wish",
        idempotencyKey,
        bannerId,
        count,
        createdAtMs: Date.now(),
      });
      return false;
    }
    const res = await this.settleGachaWishOrder(bannerId, count, idempotencyKey);
    return res.ok && res.settledOnline;
  }

  /**
   * Drains persisted offline mutations in strict FIFO order using their original `Idempotency-Key`s.
   */
  public async drainOutbox(): Promise<number> {
    if (this.drainingOutbox || !this.client.isAuthenticated() || this.outbox.length === 0) {
      return 0;
    }
    this.drainingOutbox = true;
    let drained = 0;
    try {
      while (this.outbox.length > 0 && this.client.isAuthenticated()) {
        const head = this.outbox[0];
        let succeeded = false;
        let stopDraining = false;

        if (head.kind === "cashshop_purchase") {
          const res = await this.client.purchaseCashShopItem(
            head.itemId,
            head.priceKc,
            head.quantity,
            head.idempotencyKey
          );
          if (res.ok) {
            succeeded = true;
          } else if (res.retryable) {
            stopDraining = true;
          } else {
            // Non-retryable validation/conflict error: drop poisonous head so queue never wedges
            succeeded = true;
          }
        } else if (head.kind === "cashshop_order") {
          const res = await this.client.purchaseCashShopOrder(head.order, head.idempotencyKey);
          if (res.ok) {
            if (res.revision) {
              this.broadcastCrossTab({ type: "profile_rev", revision: res.revision });
            }
            succeeded = true;
          } else if (res.retryable) {
            stopDraining = true;
          } else {
            succeeded = true;
          }
        } else if (head.kind === "cashshop_locker_claim") {
          const res = await this.client.claimCashShopLocker(
            { entry_id: head.entryId, claim_all: head.claimAll },
            head.idempotencyKey
          );
          if (res.ok) {
            if (res.revision) {
              this.broadcastCrossTab({ type: "profile_rev", revision: res.revision });
            }
            succeeded = true;
          } else if (res.retryable) {
            stopDraining = true;
          } else {
            succeeded = true;
          }
        } else if (head.kind === "gacha_wish") {
          const res = await this.client.castGachaWish(
            head.bannerId,
            head.count,
            head.idempotencyKey
          );
          if (res.ok) {
            succeeded = true;
          } else if (res.retryable) {
            stopDraining = true;
          } else {
            succeeded = true;
          }
        } else if (head.kind === "profile_patch") {
          const synced = await this.client.syncProfileState({
            ...head.patch,
            expected_revision: this.client.profile?.revision,
          });
          if (synced) {
            succeeded = true;
          } else {
            stopDraining = true;
          }
        }

        if (stopDraining) break;
        if (succeeded) {
          this.outbox.shift();
          saveOutboxToStorage(this.outbox);
          drained += 1;
        }
      }
      if (drained > 0) {
        this.cb.onStatusLog?.(`[ONLINE] Drained ${drained} queued offline mutation(s) cleanly.`);
      }
    } finally {
      this.drainingOutbox = false;
    }
    return drained;
  }

  public async initializeAutoConnect(): Promise<boolean> {
    if (this.client.isAuthenticated() && this.client.account) {
      if (this.client.profile) {
        this.cb.onHydrateProfile?.(this.client.profile);
      }
      this.startLiveStreams();
      void this.drainOutbox();
      this.cb.onStatusLog?.(
        `[ONLINE] Adopted active session for '${this.client.account.username}' (rev ${this.client.profile?.revision ?? 0}).`
      );
      return true;
    }
    const boot = this.client.bootstrapInfo ?? (await this.client.probeBootstrap());
    if (!boot) {
      this.cb.onStatusLog?.("[ONLINE] Server offline — running in local fallback mode.");
      return false;
    }
    this.cb.onStatusLog?.(`[ONLINE] Connected to ${boot.service} (assets=${boot.asset_base_url})`);
    if (this.client.getToken()) {
      const restored = await this.client.restoreSession();
      if (restored.ok && restored.profile) {
        this.cb.onHydrateProfile?.(restored.profile);
        this.startLiveStreams();
        void this.drainOutbox();
        this.cb.onStatusLog?.(
          `[ONLINE] Session restored for '${restored.account?.username ?? "player"}' (rev ${restored.profile.revision}).`
        );
        return true;
      }
    }
    return false;
  }

  private completeAuthHydration(res: OnlineAuthResult, fallbackName: string): void {
    if (res.profile) {
      this.cb.onHydrateProfile?.(res.profile);
    }
    this.startLiveStreams();
    void this.drainOutbox();
    this.cb.onStatusLog?.(
      `[ONLINE] Authenticated '${res.account?.username ?? fallbackName}' (uid=${res.account?.user_uid ?? 0}).`
    );
  }

  public async loginAccount(username: string, password: string): Promise<OnlineAuthResult> {
    const res = await this.client.login(username, password);
    if (!res.ok) {
      this.cb.onStatusLog?.(`[ONLINE] ${res.error ?? "Sign in failed."}`);
      return res;
    }
    this.completeAuthHydration(res, username);
    return res;
  }

  public async registerAccount(username: string, password: string): Promise<OnlineAuthResult> {
    const res = await this.client.register(username, password);
    if (!res.ok) {
      this.cb.onStatusLog?.(`[ONLINE] ${res.error ?? "Account creation failed."}`);
      return res;
    }
    this.completeAuthHydration(res, username);
    return res;
  }

  public async loginAndHydrate(username: string, password: string): Promise<boolean> {
    const res = await this.client.registerOrLogin(username, password);
    if (!res.ok) {
      this.cb.onStatusLog?.(`[ONLINE] ${res.error ?? "Offline fallback active."}`);
      return false;
    }
    this.completeAuthHydration(res, username);
    return true;
  }

  public async logoutAndBroadcast(revokeAll = false): Promise<void> {
    this.stopLiveStreams();
    if (revokeAll) {
      await this.client.revokeAllSessions();
      this.broadcastCrossTab({ type: "auth_revoke_all", reason: "sibling_tab_revoke_all" });
    } else {
      await this.client.logout();
      this.broadcastCrossTab({ type: "auth_logout", reason: "sibling_tab_logout" });
    }
  }

  public startLiveStreams(topic = "global:chat"): void {
    this.stopLiveStreams();
    this.unsubscribeSse = this.client.subscribeEvents(
      topic,
      (msg: OnlineEventMessage) => {
        if (msg.event === "chat.message") {
          const sender = String(msg.data.sender_nick ?? "Player");
          const message = String(msg.data.message ?? "");
          const worldSlug = String(msg.data.world_slug ?? "ruben_village");
          if (message) {
            this.cb.onRemoteChat?.(sender, message, worldSlug);
          }
        }
      },
      () => {
        // stream.gap received from GameStreamHubDO -> resync authoritative state
        this.cb.onStatusLog?.("[ONLINE] SSE stream gap detected — refreshing cloud state...");
        void this.client.restoreSession().then((res) => {
          if (res.ok && res.profile) {
            this.cb.onHydrateProfile?.(res.profile);
          }
        });
      }
    );
  }

  public startPresenceLoop(
    getSnapshot: () => {
      unit_uid: number;
      nickname: string;
      hero_id: string;
      second_class_id: string;
      world_slug: string;
      pos: [number, number, number];
      is_right: boolean;
      pose_id?: string | null;
    } | null,
    intervalMs = 15_000
  ): void {
    if (this.presenceTimer !== null) {
      clearInterval(this.presenceTimer);
    }
    this.presenceTimer = setInterval(() => {
      if (!this.client.isAuthenticated()) return;
      const snap = getSnapshot();
      if (!snap) return;
      void this.client.sendPresenceHeartbeat(snap).then((peers) => {
        if (peers.length > 0) {
          this.cb.onPresencePeers?.(peers);
        }
      });
    }, intervalMs);
  }

  public scheduleProfileSync(extraPatch?: OnlineProfilePatch): void {
    if (!this.client.isAuthenticated()) return;
    this.pendingPatch = {
      ...(this.pendingPatch ?? {}),
      ...(extraPatch ?? {}),
    };
    if (this.syncTimer !== null) {
      clearTimeout(this.syncTimer);
    }
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void this.flushProfileSync();
    }, this.debounceMs);
  }

  public async flushProfileSync(): Promise<OnlineProfileBundle | null> {
    if (!this.client.isAuthenticated()) return null;
    if (this.profileFlushInFlight) {
      // Never drop a post-purchase inventory/wardrobe flush because an older debounced sync was in flight
      this.needsFollowupProfileFlush = true;
      return null;
    }
    this.profileFlushInFlight = true;
    let lastSynced: OnlineProfileBundle | null = null;
    try {
      do {
        this.needsFollowupProfileFlush = false;
        if (this.syncTimer !== null) {
          clearTimeout(this.syncTimer);
          this.syncTimer = null;
        }
        const collected = this.cb.collectPatch();
        const merged: OnlineProfilePatch = {
          ...collected,
          ...(this.pendingPatch ?? {}),
          expected_revision: this.client.profile?.revision,
        };
        this.pendingPatch = null;
        const synced = await this.client.syncProfileState(merged);
        if (synced) {
          lastSynced = synced;
          this.broadcastCrossTab({ type: "profile_rev", revision: synced.revision });
        } else if (this.client.isAuthenticated()) {
          this.pushOutbox({
            id: generateIdempotencyKey("prof"),
            kind: "profile_patch",
            patch: merged,
            createdAtMs: Date.now(),
          });
          break;
        } else {
          break;
        }
      } while (this.needsFollowupProfileFlush && this.client.isAuthenticated());
    } finally {
      this.profileFlushInFlight = false;
    }
    return lastSynced;
  }

  public stopLiveStreams(): void {
    if (this.unsubscribeSse) {
      this.unsubscribeSse();
      this.unsubscribeSse = null;
    }
    if (this.presenceTimer !== null) {
      clearInterval(this.presenceTimer);
      this.presenceTimer = null;
    }
    if (this.syncTimer !== null) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
  }

  public dispose(): void {
    this.stopLiveStreams();
    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        // ignore already closed
      }
      this.channel = null;
    }
  }
}

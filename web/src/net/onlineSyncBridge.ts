/**
 * Debounced Cloud Profile & Live Presence Synchronization Bridge (`onlineSyncBridge.ts`).
 *
 * Bridges `OnlineServiceClient` with `HEAV3NS-CLIENT` pure state stores so player
 * progression (roster, economy, companions, poses, world favorites) syncs seamlessly
 * to `HEAV3NS-SERVER` when online while falling back cleanly to localStorage when offline.
 */
import type {
  OnlineEventMessage,
  OnlinePresencePeer,
  OnlineProfileBundle,
  OnlineProfilePatch,
  OnlineServiceClient,
} from "./onlineServiceClient.ts";

export interface SyncBridgeCallbacks {
  collectPatch: () => OnlineProfilePatch;
  onHydrateProfile?: (profile: OnlineProfileBundle) => void;
  onRemoteChat?: (sender: string, message: string, worldSlug: string) => void;
  onPresencePeers?: (peers: OnlinePresencePeer[]) => void;
  onStatusLog?: (line: string) => void;
}

export class OnlineSyncBridge {
  private readonly client: OnlineServiceClient;
  private readonly cb: SyncBridgeCallbacks;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private presenceTimer: ReturnType<typeof setInterval> | null = null;
  private unsubscribeSse: (() => void) | null = null;
  private pendingPatch: OnlineProfilePatch | null = null;
  private readonly debounceMs: number;

  constructor(client: OnlineServiceClient, cb: SyncBridgeCallbacks, debounceMs = 1200) {
    this.client = client;
    this.cb = cb;
    this.debounceMs = debounceMs;
    this.client.onProfileHealed = (healed) => {
      this.cb.onHydrateProfile?.(healed);
      this.cb.onStatusLog?.(
        `[ONLINE] Reconciled profile revision conflict -> server rev ${healed.revision}.`
      );
    };
  }

  public async initializeAutoConnect(): Promise<boolean> {
    const boot = await this.client.probeBootstrap();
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
        this.cb.onStatusLog?.(
          `[ONLINE] Session restored for '${restored.account?.username ?? "player"}' (rev ${restored.profile.revision}).`
        );
        return true;
      }
    }
    return false;
  }

  public async loginAndHydrate(username: string, password: string): Promise<boolean> {
    const res = await this.client.registerOrLogin(username, password);
    if (!res.ok) {
      this.cb.onStatusLog?.(`[ONLINE] ${res.error ?? "Offline fallback active."}`);
      return false;
    }
    if (res.profile) {
      this.cb.onHydrateProfile?.(res.profile);
    }
    this.startLiveStreams();
    this.cb.onStatusLog?.(
      `[ONLINE] Authenticated '${res.account?.username ?? username}' (uid=${res.account?.user_uid ?? 0}).`
    );
    return true;
  }

  public startLiveStreams(topic = "global:chat"): void {
    this.stopLiveStreams();
    this.unsubscribeSse = this.client.subscribeEvents(topic, (msg: OnlineEventMessage) => {
      if (msg.event === "chat.message") {
        const sender = String(msg.data.sender_nick ?? "Player");
        const message = String(msg.data.message ?? "");
        const worldSlug = String(msg.data.world_slug ?? "ruben_village");
        if (message) {
          this.cb.onRemoteChat?.(sender, message, worldSlug);
        }
      }
    });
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
    const collected = this.cb.collectPatch();
    const merged: OnlineProfilePatch = {
      ...collected,
      ...(this.pendingPatch ?? {}),
      expected_revision: this.client.profile?.revision,
    };
    this.pendingPatch = null;
    return this.client.syncProfileState(merged);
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
}

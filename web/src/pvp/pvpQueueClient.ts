/**
 * Production HTTP Matchmaking Bridge (`JoySwordCloud` `/v1/pvp/arena/*`).
 *
 * Uses the exact endpoints implemented in `elsword-rust/src/ui/pvp/http/queue.rs`:
 *   - `POST   /v1/pvp/arena/enqueue`
 *   - `GET    /v1/pvp/arena/queue/:unit_uid`
 *   - `POST   /v1/pvp/arena/heartbeat/:unit_uid`
 *   - `DELETE /v1/pvp/arena/queue/:unit_uid`
 *
 * Fails gracefully to local practice matchmaking when the browser client is running
 * offline without a live `127.0.0.1:8080` session.
 */
import { resolveConfiguredApiBaseUrl } from "../net/onlineServiceClient.ts";
import type { PvpMatchType } from "./types.ts";

export interface EnqueueResponse {
  serverBacked: boolean;
  queued: boolean;
  queueDepth: number;
  estimatedWaitSecs: number;
  error?: string;
}

export interface QueuePollResponse {
  online: boolean;
  queued: boolean;
  matched: boolean;
  matchId?: string;
  mapWorldId?: number;
  queueDepth?: number;
  estimatedWaitSecs?: number;
}

export class PvpQueueClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(
    baseUrl = resolveConfiguredApiBaseUrl(),
    fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetchImpl = fetchImpl;
  }

  public async enqueue(
    username: string,
    unitUid: number,
    matchType: PvpMatchType
  ): Promise<EnqueueResponse> {
    if (!username || unitUid <= 0) {
      return { serverBacked: false, queued: true, queueDepth: 2, estimatedWaitSecs: 4 };
    }
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/pvp/arena/enqueue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          unit_uid: unitUid,
          match_type: matchType,
          region: "global",
          ping_ms: 25,
        }),
      });
      if (!resp.ok) {
        return {
          serverBacked: false,
          queued: true,
          queueDepth: 2,
          estimatedWaitSecs: 4,
          error: `HTTP ${resp.status}`,
        };
      }
      const data = (await resp.json()) as {
        queued?: boolean;
        queue_depth?: number;
        estimated_wait_ms?: number;
      };
      return {
        serverBacked: true,
        queued: data.queued !== false,
        queueDepth: Math.max(1, data.queue_depth ?? 1),
        estimatedWaitSecs: Math.max(2, Math.round((data.estimated_wait_ms ?? 8000) / 1000)),
      };
    } catch {
      return { serverBacked: false, queued: true, queueDepth: 2, estimatedWaitSecs: 4 };
    }
  }

  public async pollStatus(unitUid: number): Promise<QueuePollResponse> {
    if (unitUid <= 0) {
      return { online: false, queued: true, matched: false };
    }
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/pvp/arena/queue/${unitUid}`);
      if (!resp.ok) return { online: false, queued: false, matched: false };
      const data = (await resp.json()) as {
        queued?: boolean;
        in_match?: boolean;
        match_id?: number | string;
        map_id?: number;
        world_id?: number;
        queue_depth?: number;
        estimated_wait_ms?: number;
      };
      const matched = Boolean(data.in_match || data.match_id);
      return {
        online: true,
        queued: Boolean(data.queued),
        matched,
        matchId: data.match_id != null ? String(data.match_id) : undefined,
        mapWorldId: data.world_id ?? data.map_id,
        queueDepth: data.queue_depth,
        estimatedWaitSecs:
          typeof data.estimated_wait_ms === "number"
            ? Math.max(1, Math.round(data.estimated_wait_ms / 1000))
            : undefined,
      };
    } catch {
      return { online: false, queued: false, matched: false };
    }
  }

  public async sendHeartbeat(unitUid: number): Promise<boolean> {
    if (unitUid <= 0) return false;
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/pvp/arena/heartbeat/${unitUid}`, {
        method: "POST",
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  public async cancel(unitUid: number): Promise<boolean> {
    if (unitUid <= 0) return true;
    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/v1/pvp/arena/queue/${unitUid}`, {
        method: "DELETE",
      });
      return resp.ok;
    } catch {
      return false;
    }
  }
}

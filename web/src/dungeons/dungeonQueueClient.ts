/**
 * Singular-Difficulty Dungeon Queue HTTP/WebSocket Client (`dungeonQueueClient.ts`).
 *
 * Talks cleanly to JoySwordCloud / HEAV3NS dungeon queue APIs when online, falling back
 * deterministically to offline/solo-ready local queue pops when disconnected.
 */
export interface DungeonQueueTicketResponse {
  ok: boolean;
  serverBacked: boolean;
  queueDepth?: number;
  estimatedWaitSecs?: number;
  roomUid?: number;
}

import { resolveConfiguredApiBaseUrl } from "../net/onlineServiceClient.ts";

export class DungeonQueueClient {
  private readonly baseUrl: string;
  private readonly offlineOnly: boolean;

  constructor(baseUrl = resolveConfiguredApiBaseUrl(), offlineOnly = false) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.offlineOnly = offlineOnly;
  }

  public async enqueue(opts: {
    dungeonId: number;
    unitUid: number;
    username: string;
    mode: "solo" | "party";
  }): Promise<DungeonQueueTicketResponse> {
    if (this.offlineOnly || typeof fetch === "undefined") {
      return { ok: true, serverBacked: false, queueDepth: 2, estimatedWaitSecs: 3 };
    }
    try {
      const resp = await fetch(`${this.baseUrl}/api/dungeon/queue`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          dungeon_id: opts.dungeonId,
          difficulty: 0, // Canonical singular difficulty
          mode: opts.mode === "solo" ? 0 : 1,
          unit_uid: opts.unitUid,
          username: opts.username,
        }),
      });
      if (!resp.ok) {
        return { ok: true, serverBacked: false, queueDepth: 2, estimatedWaitSecs: 3 };
      }
      const data = (await resp.json()) as {
        waiting?: number;
        estimated_wait_secs?: number;
        room_uid?: number;
      };
      return {
        ok: true,
        serverBacked: true,
        queueDepth: data.waiting ?? 1,
        estimatedWaitSecs: data.estimated_wait_secs ?? 3,
        roomUid: data.room_uid,
      };
    } catch {
      return { ok: true, serverBacked: false, queueDepth: 2, estimatedWaitSecs: 3 };
    }
  }

  public async cancel(unitUid: number): Promise<void> {
    if (this.offlineOnly || typeof fetch === "undefined") return;
    try {
      await fetch(`${this.baseUrl}/api/dungeon/queue/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ unit_uid: unitUid }),
      });
    } catch {
      // Ignore network errors on cancel
    }
  }
}

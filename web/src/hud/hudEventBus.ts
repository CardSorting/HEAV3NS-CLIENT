/**
 * Lightweight typed Pub/Sub Event Bus (`HudEventBus`) decoupling HUD widgets
 * so combat, status, quick-slots, chat, and quest tracking never directly import each other.
 */
import type { HudEventBusLike, HudEventMap } from "./types.ts";

type AnyHandler = (payload: unknown) => void;

export class HudEventBus implements HudEventBusLike {
  private readonly listeners = new Map<keyof HudEventMap, Set<AnyHandler>>();

  public on<K extends keyof HudEventMap>(
    event: K,
    handler: (payload: HudEventMap[K]) => void
  ): () => void {
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set<AnyHandler>();
      this.listeners.set(event, bucket);
    }
    const fn = handler as AnyHandler;
    bucket.add(fn);
    return () => {
      bucket?.delete(fn);
    };
  }

  public emit<K extends keyof HudEventMap>(event: K, payload: HudEventMap[K]): void {
    const bucket = this.listeners.get(event);
    if (!bucket || bucket.size === 0) return;
    for (const handler of Array.from(bucket)) {
      handler(payload);
    }
  }

  public listenerCount(event?: keyof HudEventMap): number {
    if (event) return this.listeners.get(event)?.size ?? 0;
    let total = 0;
    for (const bucket of this.listeners.values()) total += bucket.size;
    return total;
  }

  public clear(): void {
    this.listeners.clear();
  }
}

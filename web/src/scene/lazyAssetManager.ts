/**
 * Deduplicated Lazy Asset Scheduler & Background Idle Prefetcher (`LazyAssetManager`).
 *
 * Eliminates monolithic boot stalls by separating:
 *   1. Critical boot path (WASM core + lightweight manifests + Lobby hero)
 *   2. On-demand lazy tasks (`ensure(key)` — deduplicated, retry-safe on failure)
 *   3. Low-priority idle background prefetching (`scheduleIdlePrefetch(key, priority)`)
 *      via `requestIdleCallback` (with `setTimeout` fallback) that runs sequentially
 *      during browser idle slices without starving active 3D rendering or user clicks.
 */

export type LazyTaskStatus = "idle" | "queued" | "loading" | "loaded" | "error";

export interface LazyTaskSnapshot {
  key: string;
  label: string;
  status: LazyTaskStatus;
  priority: number;
  prefetched: boolean;
  durationMs: number | null;
  error: string | null;
}

export interface LazyAssetTelemetry {
  registeredCount: number;
  loadedCount: number;
  loadingCount: number;
  queuedPrefetchCount: number;
  idlePrefetchedKeys: string[];
  loadedKeys: string[];
  tasks: LazyTaskSnapshot[];
}

interface RegisteredTask<T = unknown> {
  key: string;
  label: string;
  loader: () => Promise<T>;
  status: LazyTaskStatus;
  priority: number;
  prefetched: boolean;
  promise: Promise<T> | null;
  value: T | undefined;
  hasValue: boolean;
  durationMs: number | null;
  error: string | null;
}

export interface IdleSchedulerAdapter {
  requestIdle: (cb: () => void, timeoutMs: number) => number;
  cancelIdle: (handle: number) => void;
  now: () => number;
}

function createDefaultIdleAdapter(): IdleSchedulerAdapter {
  const g = globalThis as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
  };
  return {
    requestIdle(cb, timeoutMs) {
      if (typeof g.requestIdleCallback === "function") {
        return g.requestIdleCallback(cb, { timeout: timeoutMs });
      }
      return Number(g.setTimeout(cb, Math.min(250, timeoutMs)));
    },
    cancelIdle(handle) {
      if (typeof g.cancelIdleCallback === "function") {
        g.cancelIdleCallback(handle);
      } else {
        g.clearTimeout(handle);
      }
    },
    now: () => (typeof performance !== "undefined" ? performance.now() : Date.now()),
  };
}

export class LazyAssetManager {
  private readonly tasks = new Map<string, RegisteredTask>();
  private readonly idleQueue: string[] = [];
  private readonly idleAdapter: IdleSchedulerAdapter;
  private idleHandle: number | null = null;
  private idleRunning = false;
  private disposed = false;

  constructor(idleAdapter?: IdleSchedulerAdapter) {
    this.idleAdapter = idleAdapter ?? createDefaultIdleAdapter();
  }

  /** Registers a named lazy asset task. Re-registering an unloaded key updates its loader cleanly. */
  public register<T>(key: string, loader: () => Promise<T>, label = key): void {
    const existing = this.tasks.get(key);
    if (existing && (existing.status === "loaded" || existing.status === "loading")) {
      return;
    }
    this.tasks.set(key, {
      key,
      label,
      loader,
      status: "idle",
      priority: 100,
      prefetched: false,
      promise: null,
      value: undefined,
      hasValue: false,
      durationMs: null,
      error: null,
    });
  }

  public has(key: string): boolean {
    return this.tasks.has(key);
  }

  public isLoaded(key: string): boolean {
    return this.tasks.get(key)?.status === "loaded";
  }

  public getStatus(key: string): LazyTaskStatus | null {
    return this.tasks.get(key)?.status ?? null;
  }

  /**
   * Ensures a registered lazy task is loaded, deduplicating concurrent callers.
   * If a previous attempt failed, calling `ensure(key)` retries cleanly.
   */
  public ensure<T = unknown>(key: string): Promise<T> {
    const task = this.tasks.get(key) as RegisteredTask<T> | undefined;
    if (!task) {
      return Promise.reject(new Error(`LazyAssetManager: unknown asset task '${key}'`));
    }
    if (task.status === "loaded" && task.hasValue) {
      return Promise.resolve(task.value as T);
    }
    if (task.promise) {
      return task.promise;
    }
    // Remove from idle queue if it was waiting there — user/runtime requested it directly now.
    const qIdx = this.idleQueue.indexOf(key);
    if (qIdx >= 0) {
      this.idleQueue.splice(qIdx, 1);
    }

    task.status = "loading";
    task.error = null;
    const t0 = this.idleAdapter.now();

    const p = Promise.resolve()
      .then(() => task.loader())
      .then((res) => {
        task.value = res;
        task.hasValue = true;
        task.status = "loaded";
        task.durationMs = Math.max(0, Math.round(this.idleAdapter.now() - t0));
        return res;
      })
      .catch((err) => {
        task.status = "error";
        task.error = err instanceof Error ? err.message : String(err);
        task.promise = null;
        throw err;
      });

    task.promise = p;
    return p;
  }

  /**
   * Queues a registered task to prefetch sequentially during browser idle time.
   * Lower `priority` numbers execute first (e.g. 10 = Ruben Village, 20 = Skill Tree, 50 = PvP).
   */
  public scheduleIdlePrefetch(key: string, priority = 50): void {
    if (this.disposed) return;
    const task = this.tasks.get(key);
    if (!task) return;
    if (task.status === "loaded" || task.status === "loading") return;

    task.priority = Math.min(task.priority, priority);
    if (!this.idleQueue.includes(key)) {
      task.status = "queued";
      this.idleQueue.push(key);
    }
    this.idleQueue.sort((a, b) => {
      const ta = this.tasks.get(a)?.priority ?? 100;
      const tb = this.tasks.get(b)?.priority ?? 100;
      return ta - tb;
    });
    this.pumpIdleQueue();
  }

  private pumpIdleQueue(): void {
    if (this.disposed || this.idleRunning || this.idleHandle !== null) return;
    if (this.idleQueue.length === 0) return;

    this.idleHandle = this.idleAdapter.requestIdle(() => {
      this.idleHandle = null;
      if (this.disposed || this.idleQueue.length === 0) return;
      const nextKey = this.idleQueue.shift()!;
      const task = this.tasks.get(nextKey);
      if (!task || task.status === "loaded" || task.status === "loading") {
        this.pumpIdleQueue();
        return;
      }
      this.idleRunning = true;
      task.prefetched = true;
      void this.ensure(nextKey)
        .catch(() => {
          // Idle prefetch failures are non-fatal; explicit `ensure(key)` will retry on demand.
        })
        .finally(() => {
          this.idleRunning = false;
          this.pumpIdleQueue();
        });
    }, 1200);
  }

  public getTelemetry(): LazyAssetTelemetry {
    const tasks: LazyTaskSnapshot[] = [];
    const loadedKeys: string[] = [];
    const idlePrefetchedKeys: string[] = [];
    let loadingCount = 0;

    for (const t of this.tasks.values()) {
      tasks.push({
        key: t.key,
        label: t.label,
        status: t.status,
        priority: t.priority,
        prefetched: t.prefetched,
        durationMs: t.durationMs,
        error: t.error,
      });
      if (t.status === "loaded") {
        loadedKeys.push(t.key);
        if (t.prefetched) idlePrefetchedKeys.push(t.key);
      } else if (t.status === "loading") {
        loadingCount += 1;
      }
    }

    return {
      registeredCount: this.tasks.size,
      loadedCount: loadedKeys.length,
      loadingCount,
      queuedPrefetchCount: this.idleQueue.length,
      idlePrefetchedKeys,
      loadedKeys,
      tasks,
    };
  }

  public dispose(): void {
    this.disposed = true;
    if (this.idleHandle !== null) {
      this.idleAdapter.cancelIdle(this.idleHandle);
      this.idleHandle = null;
    }
    this.idleQueue.length = 0;
  }
}

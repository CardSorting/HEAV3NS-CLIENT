/**
 * Dedicated Concurrency-Bounded Dungeon Lazy Asset Loader (`dungeonLazyLoader.ts`).
 *
 * Eliminates slow dungeon entrances via 3-tier progressive asset streaming:
 *   - Tier 0 (Boot): 0 bytes fetched.
 *   - Tier 1 (Dungeon World Map Open): Fetches ONLY `dungeons_manifest.json` (~38 KB)
 *     without blocking on the 1.52 MB `dungeon_mobs_manifest.json`!
 *   - Tier 2 (Node Hover / Select on Dungeon World Map): Speculatively prefetches
 *     `defs/<slug>.json`, `dungeon_mobs_manifest.json`, Stage 0 LineMap, Stage 0 World GLB,
 *     and Stage 0 unique Mob GLBs in the background at bounded concurrency (`4`).
 *   - Tier 3 (In-Dungeon Lookahead): Automatically pre-warms Stage `N+1` (LineMap,
 *     World GLB, unique Mob GLBs) while the player clears Stage `N`.
 *
 * Zero DOM / Three.js dependencies (100% unit-testable in Node!).
 */
import type {
  DungeonDef,
  DungeonIndexEntry,
  DungeonManifest,
  DungeonMobsManifest,
  DungeonStageDef,
  DungeonWorldLineMap,
} from "./types.ts";

export interface DungeonPrefetchHooks {
  prefetchWorldGlb?: (worldKey: string, glbUrl: string) => Promise<void> | void;
  prefetchMobGlbs?: (glbPaths: readonly string[]) => Promise<void> | void;
}

export interface DungeonLazyTelemetry {
  catalogLoaded: boolean;
  mobsManifestLoaded: boolean;
  cachedDefCount: number;
  cachedLineMapCount: number;
  prefetchedWorldCount: number;
  prefetchedMobGlbCount: number;
  cacheHits: number;
  networkFetches: number;
  inFlightRequests: number;
}

export interface StageBundle {
  stage: DungeonStageDef;
  linemap: DungeonWorldLineMap;
  mobsManifest: DungeonMobsManifest;
  uniqueMobGlbPaths: string[];
}

type FetchLike = typeof fetch;

export class DungeonLazyAssetLoader {
  private readonly assetBase: string;
  private readonly fetchImpl: FetchLike;
  private readonly maxConcurrentPrefetch: number;

  private catalog: DungeonManifest | null = null;
  private catalogPromise: Promise<DungeonManifest> | null = null;

  private mobsManifest: DungeonMobsManifest | null = null;
  private mobsPromise: Promise<DungeonMobsManifest> | null = null;

  private readonly defCache = new Map<string, DungeonDef>();
  private readonly defInFlight = new Map<string, Promise<DungeonDef>>();

  private readonly linemapCache = new Map<number, DungeonWorldLineMap>();
  private readonly linemapInFlight = new Map<number, Promise<DungeonWorldLineMap>>();

  private readonly prefetchedWorldKeys = new Set<string>();
  private readonly prefetchedMobPaths = new Set<string>();

  private activePrefetchSeq = 0;
  private cacheHits = 0;
  private networkFetches = 0;
  private inFlightCount = 0;

  constructor(
    assetBase = "/staging/assets",
    opts?: { fetchImpl?: FetchLike; maxConcurrentPrefetch?: number }
  ) {
    this.assetBase = assetBase.replace(/\/+$/, "");
    this.fetchImpl = opts?.fetchImpl ?? ((...args) => fetch(...args));
    this.maxConcurrentPrefetch = Math.max(1, opts?.maxConcurrentPrefetch ?? 4);
  }

  private async fetchJson<T>(relPath: string): Promise<T> {
    this.networkFetches += 1;
    this.inFlightCount += 1;
    try {
      const resp = await this.fetchImpl(`${this.assetBase}/${relPath}`);
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} loading ${relPath}`);
      }
      return (await resp.json()) as T;
    } finally {
      this.inFlightCount = Math.max(0, this.inFlightCount - 1);
    }
  }

  /** Tier 1: Fast lightweight catalog fetch (`dungeons_manifest.json` only, ~38 KB). */
  public async ensureCatalog(): Promise<DungeonManifest> {
    if (this.catalog) {
      this.cacheHits += 1;
      return this.catalog;
    }
    if (!this.catalogPromise) {
      this.catalogPromise = this.fetchJson<DungeonManifest>("dungeons_manifest.json")
        .then((m) => {
          this.catalog = m;
          return m;
        })
        .catch((err) => {
          this.catalogPromise = null;
          throw err;
        });
    }
    return this.catalogPromise;
  }

  public getCachedCatalog(): DungeonManifest | null {
    return this.catalog;
  }

  /** Lazily fetches & caches the shared mob templates & KSM hitbox manifest once. */
  public async ensureMobsManifest(): Promise<DungeonMobsManifest> {
    if (this.mobsManifest) {
      this.cacheHits += 1;
      return this.mobsManifest;
    }
    const cat = await this.ensureCatalog();
    if (!this.mobsPromise) {
      this.mobsPromise = this.fetchJson<DungeonMobsManifest>(cat.mobs_manifest_path)
        .then((m) => {
          this.mobsManifest = m;
          return m;
        })
        .catch((err) => {
          this.mobsPromise = null;
          throw err;
        });
    }
    return this.mobsPromise;
  }

  public getCachedMobsManifest(): DungeonMobsManifest | null {
    return this.mobsManifest;
  }

  /** Lazily fetches & caches a single dungeon's stage/sub-stage definition JSON. */
  public async ensureDungeonDef(entry: Pick<DungeonIndexEntry, "slug" | "def_path">): Promise<DungeonDef> {
    const cached = this.defCache.get(entry.slug);
    if (cached) {
      this.cacheHits += 1;
      return cached;
    }
    let pending = this.defInFlight.get(entry.slug);
    if (!pending) {
      pending = this.fetchJson<DungeonDef>(entry.def_path)
        .then((def) => {
          this.defCache.set(entry.slug, def);
          this.defInFlight.delete(entry.slug);
          return def;
        })
        .catch((err) => {
          this.defInFlight.delete(entry.slug);
          throw err;
        });
      this.defInFlight.set(entry.slug, pending);
    }
    return pending;
  }

  /** Lazily fetches & caches a dungeon stage world's LineMap JSON. */
  public async ensureWorldLineMap(worldId: number, linemapPath: string): Promise<DungeonWorldLineMap> {
    const cached = this.linemapCache.get(worldId);
    if (cached) {
      this.cacheHits += 1;
      return cached;
    }
    let pending = this.linemapInFlight.get(worldId);
    if (!pending) {
      pending = this.fetchJson<DungeonWorldLineMap>(linemapPath)
        .then((lm) => {
          this.linemapCache.set(worldId, lm);
          this.linemapInFlight.delete(worldId);
          return lm;
        })
        .catch((err) => {
          this.linemapInFlight.delete(worldId);
          throw err;
        });
      this.linemapInFlight.set(worldId, pending);
    }
    return pending;
  }

  /** Collects unique visible mob GLB paths needed for `stage` (deduplicated!). */
  public collectStageMobGlbPaths(
    stage: DungeonStageDef,
    mobsManifest: DungeonMobsManifest,
    subStageOnly?: number
  ): string[] {
    const paths = new Set<string>();
    const subs =
      typeof subStageOnly === "number"
        ? stage.sub_stages.filter((s) => s.sub_stage_idx === subStageOnly)
        : stage.sub_stages;
    for (const sub of subs) {
      for (const npc of sub.npcs) {
        const tpl = mobsManifest.mobs[String(npc.npc_id)];
        if (tpl?.glb_path) paths.add(tpl.glb_path);
      }
    }
    return Array.from(paths);
  }

  /**
   * Loads everything needed to enter `stageIdx` in parallel (def, mobsManifest, linemap,
   * and triggers world + sub-stage-0 mob GLB prefetching).
   */
  public async loadStageBundle(
    def: DungeonDef,
    stageIdx: number,
    hooks?: DungeonPrefetchHooks
  ): Promise<StageBundle> {
    const stage = def.stages.find((s) => s.stage_idx === stageIdx) ?? def.stages[0];
    if (!stage?.world) {
      throw new Error(`Missing world metadata for ${def.slug} stage ${stageIdx}`);
    }
    const worldKey = `dungeon_w_${stage.world_id}`;
    const worldUrl = `${this.assetBase}/${stage.world.glb_path}`;

    // Fire world GLB prefetch + linemap + mobsManifest all in parallel!
    if (hooks?.prefetchWorldGlb) {
      this.prefetchedWorldKeys.add(worldKey);
      void Promise.resolve(hooks.prefetchWorldGlb(worldKey, worldUrl)).catch(() => {});
    }
    const [linemap, mobsManifest] = await Promise.all([
      this.ensureWorldLineMap(stage.world_id, stage.world.linemap_path),
      this.ensureMobsManifest(),
    ]);

    const firstSubIdx = stage.sub_stages[0]?.sub_stage_idx ?? 0;
    const uniqueMobGlbPaths = this.collectStageMobGlbPaths(stage, mobsManifest, firstSubIdx);
    if (hooks?.prefetchMobGlbs && uniqueMobGlbPaths.length > 0) {
      for (const gp of uniqueMobGlbPaths) this.prefetchedMobPaths.add(gp);
      void Promise.resolve(hooks.prefetchMobGlbs(uniqueMobGlbPaths)).catch(() => {});
    }
    return { stage, linemap, mobsManifest, uniqueMobGlbPaths };
  }

  /**
   * Tier 2 Speculative Prefetch: called when the user selects/hovers a dungeon node on the
   * Dungeon World Map so Stage 0 world + mobs are ALREADY warm when they click Enter!
   */
  public prefetchDungeonEntry(
    entry: Pick<DungeonIndexEntry, "slug" | "def_path">,
    hooks?: DungeonPrefetchHooks
  ): Promise<void> {
    const seq = ++this.activePrefetchSeq;
    return (async () => {
      try {
        const [def, mobsManifest] = await Promise.all([
          this.ensureDungeonDef(entry),
          this.ensureMobsManifest(),
        ]);
        if (seq !== this.activePrefetchSeq) return;
        const st0 = def.stages[0];
        if (!st0?.world) return;

        const tasks: Array<Promise<void>> = [
          this.ensureWorldLineMap(st0.world_id, st0.world.linemap_path).then(() => {}),
        ];
        const worldKey = `dungeon_w_${st0.world_id}`;
        if (hooks?.prefetchWorldGlb && !this.prefetchedWorldKeys.has(worldKey)) {
          this.prefetchedWorldKeys.add(worldKey);
          tasks.push(
            Promise.resolve(
              hooks.prefetchWorldGlb(worldKey, `${this.assetBase}/${st0.world.glb_path}`)
            ).catch(() => {})
          );
        }
        const firstSubIdx = st0.sub_stages[0]?.sub_stage_idx ?? 0;
        const mobPaths = this.collectStageMobGlbPaths(st0, mobsManifest, firstSubIdx).filter(
          (p) => !this.prefetchedMobPaths.has(p)
        );
        if (hooks?.prefetchMobGlbs && mobPaths.length > 0) {
          for (const mp of mobPaths) this.prefetchedMobPaths.add(mp);
          // Batch in chunks of `maxConcurrentPrefetch` so UI stays 60 FPS responsive
          for (let i = 0; i < mobPaths.length; i += this.maxConcurrentPrefetch) {
            if (seq !== this.activePrefetchSeq) return;
            const chunk = mobPaths.slice(i, i + this.maxConcurrentPrefetch);
            tasks.push(Promise.resolve(hooks.prefetchMobGlbs(chunk)).catch(() => {}));
          }
        }
        await Promise.all(tasks);
      } catch {
        // Speculative prefetch failures are silent and never block user action
      }
    })();
  }

  /**
   * Tier 3 In-Dungeon Lookahead: pre-warms Stage `N+1` (or next sub-stage's mob GLBs)
   * in the background while the player is actively fighting Stage `N`.
   */
  public prefetchNextStage(
    def: DungeonDef,
    currentStageIdx: number,
    hooks?: DungeonPrefetchHooks
  ): Promise<void> {
    return (async () => {
      try {
        const mobsManifest = await this.ensureMobsManifest();
        // Also warm remaining sub-stages in current stage
        const curStage = def.stages.find((s) => s.stage_idx === currentStageIdx);
        if (curStage && hooks?.prefetchMobGlbs) {
          const restCurMobs = this.collectStageMobGlbPaths(curStage, mobsManifest).filter(
            (p) => !this.prefetchedMobPaths.has(p)
          );
          if (restCurMobs.length > 0) {
            for (const p of restCurMobs) this.prefetchedMobPaths.add(p);
            await Promise.resolve(hooks.prefetchMobGlbs(restCurMobs)).catch(() => {});
          }
        }

        const nextStage = def.stages.find((s) => s.stage_idx > currentStageIdx);
        if (!nextStage?.world) return;
        const tasks: Array<Promise<void>> = [
          this.ensureWorldLineMap(nextStage.world_id, nextStage.world.linemap_path).then(() => {}),
        ];
        const worldKey = `dungeon_w_${nextStage.world_id}`;
        if (hooks?.prefetchWorldGlb && !this.prefetchedWorldKeys.has(worldKey)) {
          this.prefetchedWorldKeys.add(worldKey);
          tasks.push(
            Promise.resolve(
              hooks.prefetchWorldGlb(worldKey, `${this.assetBase}/${nextStage.world.glb_path}`)
            ).catch(() => {})
          );
        }
        const nextMobs = this.collectStageMobGlbPaths(
          nextStage,
          mobsManifest,
          nextStage.sub_stages[0]?.sub_stage_idx ?? 0
        ).filter((p) => !this.prefetchedMobPaths.has(p));
        if (hooks?.prefetchMobGlbs && nextMobs.length > 0) {
          for (const p of nextMobs) this.prefetchedMobPaths.add(p);
          tasks.push(Promise.resolve(hooks.prefetchMobGlbs(nextMobs)).catch(() => {}));
        }
        await Promise.all(tasks);
      } catch {
        // Silent background lookahead
      }
    })();
  }

  public cancelSpeculativePrefetch(): void {
    this.activePrefetchSeq += 1;
  }

  public getTelemetry(): DungeonLazyTelemetry {
    return {
      catalogLoaded: this.catalog !== null,
      mobsManifestLoaded: this.mobsManifest !== null,
      cachedDefCount: this.defCache.size,
      cachedLineMapCount: this.linemapCache.size,
      prefetchedWorldCount: this.prefetchedWorldKeys.size,
      prefetchedMobGlbCount: this.prefetchedMobPaths.size,
      cacheHits: this.cacheHits,
      networkFetches: this.networkFetches,
      inFlightRequests: this.inFlightCount,
    };
  }
}

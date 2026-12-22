/**
 * Pure, Framework-Agnostic State Machine for Singular-Difficulty Dungeon Queue & Matchmaking.
 *
 * Parity with `core/src/dungeon/queue.rs` & `JoySwordCloud/elsword-rust/src/core/dungeon_queue_hub.rs`,
 * unified around ONE singular canonical difficulty per dungeon (zero Normal/Hard/Very Hard split).
 */
import type {
  DungeonClearRecord,
  DungeonIndexEntry,
  DungeonManifest,
  DungeonPartyMember,
  DungeonQueueMode,
  DungeonQueuePhase,
  DungeonQueueSnapshot,
  DungeonRankGrade,
} from "./types.ts";

export const DUNGEON_READY_TIMEOUT_SECS = 15;
const CLEAR_RECORDS_STORAGE_KEY = "heav3ns_dungeon_clear_records_v1";

const RANK_ORDER: Record<DungeonRankGrade, number> = {
  F: 0,
  E: 1,
  D: 2,
  C: 3,
  B: 4,
  A: 5,
  S: 6,
  SS: 7,
};

const COOP_ADVENTURERS: ReadonlyArray<{ name: string; classTitle: string }> = [
  { name: "ElSearchVanguard", classTitle: "Lord Knight" },
  { name: "SylphArrow", classTitle: "Grand Archer" },
  { name: "CrimsonBlade", classTitle: "Blade Master" },
  { name: "CelestialSpear", classTitle: "Sakra Devanam" },
  { name: "PyroValkyrie", classTitle: "Blazing Heart" },
  { name: "RubenScout", classTitle: "Wind Sneaker" },
];

export class DungeonQueueState {
  public readonly manifest: DungeonManifest;
  public readonly bySlug = new Map<string, DungeonIndexEntry>();
  public readonly byId = new Map<number, DungeonIndexEntry>();

  private phase: DungeonQueuePhase = "idle";
  private selectedRegion = "All";
  private selectedSlug: string;
  private searchQuery = "";
  private queueMode: DungeonQueueMode = "solo";

  private searchElapsedSecs = 0;
  private estimatedWaitSecs = 3;
  private queueDepth = 1;
  private readyCountdownSecs = DUNGEON_READY_TIMEOUT_SECS;
  private serverBacked = false;

  private playerName = "ElSearchHero";
  private playerClassTitle = "Sword Knight";
  private playerLevel = 65;

  private party: DungeonPartyMember[] = [];
  private pendingDungeon: DungeonIndexEntry | null = null;
  private activeDungeon: DungeonIndexEntry | null = null;
  private clearRecords: Record<string, DungeonClearRecord> = {};
  private queueCounter = 0;

  constructor(manifest: DungeonManifest, restoreStorage = true) {
    this.manifest = manifest;
    for (const d of manifest.dungeons) {
      this.bySlug.set(d.slug, d);
      this.byId.set(d.dungeon_id, d);
    }
    this.selectedSlug = manifest.dungeons[0]?.slug ?? "ruben_tree_of_el";
    if (restoreStorage) {
      this.loadRecords();
    }
  }

  private loadRecords(): void {
    try {
      const raw = globalThis.localStorage?.getItem(CLEAR_RECORDS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, DungeonClearRecord>;
      if (parsed && typeof parsed === "object") {
        this.clearRecords = parsed;
      }
    } catch {
      // Ignore restricted storage
    }
  }

  private persistRecords(): void {
    try {
      globalThis.localStorage?.setItem(CLEAR_RECORDS_STORAGE_KEY, JSON.stringify(this.clearRecords));
    } catch {
      // Ignore restricted storage
    }
  }

  public setPlayerIdentity(name: string, classTitle: string, level: number): void {
    this.playerName = name || "ElSearchHero";
    this.playerClassTitle = classTitle || "Sword Knight";
    this.playerLevel = Math.max(1, level);
  }

  public getRegions(): string[] {
    return ["All", ...this.manifest.regions];
  }

  public setRegion(region: string): void {
    this.selectedRegion = region;
    const filtered = this.getFilteredDungeons();
    if (filtered.length > 0 && !filtered.some((d) => d.slug === this.selectedSlug)) {
      this.selectedSlug = filtered[0].slug;
    }
  }

  public setSearchQuery(query: string): void {
    this.searchQuery = query.trim();
  }

  public selectDungeon(slug: string): boolean {
    if (!this.bySlug.has(slug)) return false;
    this.selectedSlug = slug;
    return true;
  }

  public getSelectedDungeon(): DungeonIndexEntry {
    return this.bySlug.get(this.selectedSlug) ?? this.manifest.dungeons[0];
  }

  public getFilteredDungeons(): DungeonIndexEntry[] {
    const q = this.searchQuery.toLowerCase();
    return this.manifest.dungeons.filter((d) => {
      if (this.selectedRegion !== "All" && d.region !== this.selectedRegion) return false;
      if (q) {
        const hay = `${d.name} ${d.region} ${d.boss_name} ${d.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  /** Instant Solo Entry into the selected singular-difficulty dungeon. */
  public startSolo(slug?: string): DungeonIndexEntry | null {
    const target = slug ? this.bySlug.get(slug) : this.getSelectedDungeon();
    if (!target) return null;
    this.selectedSlug = target.slug;
    this.queueMode = "solo";
    this.pendingDungeon = null;
    this.activeDungeon = target;
    this.party = [
      {
        uid: 1,
        name: this.playerName,
        classTitle: this.playerClassTitle,
        level: this.playerLevel,
        ready: true,
        isLeader: true,
        isCompanion: false,
      },
    ];
    this.phase = "loading";
    return target;
  }

  /** Enqueues into the Singular-Difficulty Auto-Party Dungeon Queue. */
  public startPartyQueue(opts?: {
    slug?: string;
    serverBacked?: boolean;
    estimatedWaitSecs?: number;
    queueDepth?: number;
  }): boolean {
    if (this.phase === "searching" || this.phase === "ready_check" || this.phase === "loading") {
      return false;
    }
    const target = opts?.slug ? this.bySlug.get(opts.slug) : this.getSelectedDungeon();
    if (!target) return false;
    this.selectedSlug = target.slug;
    this.queueMode = "party";
    this.serverBacked = Boolean(opts?.serverBacked);
    this.searchElapsedSecs = 0;
    this.estimatedWaitSecs = Math.max(2, Math.round(opts?.estimatedWaitSecs ?? 3));
    this.queueDepth = Math.max(1, opts?.queueDepth ?? 2);
    this.pendingDungeon = target;
    this.party = [
      {
        uid: 1,
        name: this.playerName,
        classTitle: this.playerClassTitle,
        level: this.playerLevel,
        ready: false,
        isLeader: true,
        isCompanion: false,
      },
    ];
    this.phase = "searching";
    return true;
  }

  public updateQueueTelemetry(queueDepth: number, estimatedWaitSecs: number): void {
    this.queueDepth = Math.max(1, queueDepth);
    this.estimatedWaitSecs = Math.max(1, Math.round(estimatedWaitSecs));
  }

  public cancelQueue(): boolean {
    if (this.phase !== "searching" && this.phase !== "ready_check") return false;
    this.phase = "idle";
    this.searchElapsedSecs = 0;
    this.pendingDungeon = null;
    this.readyCountdownSecs = DUNGEON_READY_TIMEOUT_SECS;
    this.party = [];
    return true;
  }

  public triggerReadyCheck(opts?: {
    dungeonId?: number;
    partyMembers?: DungeonPartyMember[];
    seed?: number;
  }): DungeonIndexEntry | null {
    const target =
      (typeof opts?.dungeonId === "number" ? this.byId.get(opts.dungeonId) : null) ??
      this.pendingDungeon ??
      this.getSelectedDungeon();
    if (!target) return null;
    this.pendingDungeon = target;
    this.selectedSlug = target.slug;
    this.readyCountdownSecs = DUNGEON_READY_TIMEOUT_SECS;
    const seed = opts?.seed ?? ++this.queueCounter * 131;

    if (opts?.partyMembers && opts.partyMembers.length > 0) {
      this.party = opts.partyMembers;
    } else {
      const partnerCount = 1 + (Math.abs(seed) % 2); // 2–3 player party pop
      const members: DungeonPartyMember[] = [
        {
          uid: 1,
          name: this.playerName,
          classTitle: this.playerClassTitle,
          level: this.playerLevel,
          ready: false,
          isLeader: true,
          isCompanion: false,
        },
      ];
      for (let i = 0; i < partnerCount; i++) {
        const adv = COOP_ADVENTURERS[(Math.abs(seed) + i) % COOP_ADVENTURERS.length];
        members.push({
          uid: 100 + i,
          name: adv.name,
          classTitle: adv.classTitle,
          level: Math.max(target.min_level, Math.min(65, target.max_level + 2)),
          ready: true,
          isLeader: false,
          isCompanion: true,
        });
      }
      this.party = members;
    }
    this.phase = "ready_check";
    return target;
  }

  public acceptReadyCheck(): DungeonIndexEntry | null {
    if (this.phase !== "ready_check" || !this.pendingDungeon) return null;
    const target = this.pendingDungeon;
    this.pendingDungeon = null;
    this.activeDungeon = target;
    for (const m of this.party) m.ready = true;
    this.phase = "loading";
    return target;
  }

  public tick(dt: number, seed = Date.now()): "none" | "ready_check" | "ready_timeout" {
    if (this.phase === "searching") {
      this.searchElapsedSecs += dt;
      if (!this.serverBacked && this.searchElapsedSecs >= 2.6) {
        this.triggerReadyCheck({ seed });
        return "ready_check";
      }
      return "none";
    }
    if (this.phase === "ready_check") {
      this.readyCountdownSecs = Math.max(0, this.readyCountdownSecs - dt);
      if (this.readyCountdownSecs <= 0) {
        this.cancelQueue();
        return "ready_timeout";
      }
    }
    return "none";
  }

  public markDungeonLoaded(): void {
    if (this.activeDungeon) {
      this.phase = "in_dungeon";
    }
  }

  public markDungeonCleared(rank: DungeonRankGrade, clearSecs: number): void {
    if (this.activeDungeon) {
      const slug = this.activeDungeon.slug;
      const prev = this.clearRecords[slug];
      const nextBestRank =
        prev && RANK_ORDER[prev.bestRank] > RANK_ORDER[rank] ? prev.bestRank : rank;
      const nextFastest = prev ? Math.min(prev.fastestSecs, clearSecs) : clearSecs;
      this.clearRecords[slug] = {
        bestRank: nextBestRank,
        fastestSecs: Math.round(nextFastest * 10) / 10,
        clears: (prev?.clears ?? 0) + 1,
      };
      this.persistRecords();
    }
    this.phase = "cleared";
  }

  public leaveDungeon(): void {
    this.activeDungeon = null;
    this.pendingDungeon = null;
    this.party = [];
    this.phase = "idle";
    this.searchElapsedSecs = 0;
  }

  public getSnapshot(): DungeonQueueSnapshot {
    return {
      phase: this.phase,
      selectedRegion: this.selectedRegion,
      selectedSlug: this.selectedSlug,
      searchQuery: this.searchQuery,
      queueMode: this.queueMode,
      searchElapsedSecs: this.searchElapsedSecs,
      estimatedWaitSecs: this.estimatedWaitSecs,
      queueDepth: this.queueDepth,
      readyCountdownSecs: this.readyCountdownSecs,
      serverBacked: this.serverBacked,
      party: this.party.map((m) => ({ ...m })),
      activeDungeon: this.activeDungeon,
      clearRecords: { ...this.clearRecords },
    };
  }
}

/**
 * Pure, framework-agnostic State Machine for Elsword Official PvP Queue & Arena Stages.
 *
 * Parity invariants with JoySwordCloud (`elsword-rust/src/core/pvp/matchmaking/rules.rs`):
 *  - `match_type = (format === "deathmatch" ? 3 : 0) + (teamSize - 1)` in `0..=5`
 *  - Official win kills & time limits:
 *      0: 1v1 Match (3 kills, 300s) | 1: 2v2 Match (4 kills, 300s) | 2: 3v3 Match (6 kills, 300s)
 *      3: 1v1 Brawl (5 kills, 420s) | 4: 2v2 Brawl (8 kills, 420s) | 5: 3v3 Brawl (12 kills, 420s)
 *  - Official Map Veto / Ban system (`MAX_MAP_BANS = 3`) excludes banned maps from random queue picks.
 */
import type { EpicNpcEntry, EpicNpcPose } from "./epicNpc/types.ts";
import type {
  PvpActiveMatch,
  PvpGameFormat,
  PvpManifest,
  PvpMatchModeSpec,
  PvpMatchType,
  PvpQueuePhase,
  PvpQueueSnapshot,
  PvpRankCode,
  PvpStageEntry,
  PvpStageFilter,
  PvpTeamSize,
} from "./types.ts";

export const MAX_MAP_BANS = 3;
export const MATCH_READY_TIMEOUT_SECS = 15;
const BANS_STORAGE_KEY = "heav3ns_pvp_banned_stages_v1";

export const OFFICIAL_PVP_MODES: readonly PvpMatchModeSpec[] = [
  { match_type: 0, code: "1v1_team", label: "1v1 Match", team_size: 1, game_type: 0, win_kills: 3, time_limit_secs: 300 },
  { match_type: 1, code: "2v2_team", label: "2v2 Match", team_size: 2, game_type: 0, win_kills: 4, time_limit_secs: 300 },
  { match_type: 2, code: "3v3_team", label: "3v3 Match", team_size: 3, game_type: 0, win_kills: 6, time_limit_secs: 300 },
  { match_type: 3, code: "1v1_dm", label: "1v1 Brawl", team_size: 1, game_type: 1, win_kills: 5, time_limit_secs: 420 },
  { match_type: 4, code: "2v2_dm", label: "2v2 Brawl", team_size: 2, game_type: 1, win_kills: 8, time_limit_secs: 420 },
  { match_type: 5, code: "3v3_dm", label: "3v3 Brawl", team_size: 3, game_type: 1, win_kills: 12, time_limit_secs: 420 },
] as const;

const PRACTICE_CALLSIGNS: readonly string[] = [
  "KOG_RedBlade",
  "VelderVanguard",
  "FeitaTempest",
  "WallyDuelist",
  "RubenStriker",
  "SakraSpear",
  "BlazeValkyrie",
  "WindKickPro",
];

export function computeMatchType(teamSize: PvpTeamSize, format: PvpGameFormat): PvpMatchType {
  return ((format === "deathmatch" ? 3 : 0) + (teamSize - 1)) as PvpMatchType;
}

export function getMatchModeSpec(matchType: PvpMatchType): PvpMatchModeSpec {
  return OFFICIAL_PVP_MODES[matchType] ?? OFFICIAL_PVP_MODES[0];
}

export function resolveRankFromRating(rp: number): PvpRankCode {
  if (rp >= 2400) return "ss";
  if (rp >= 2000) return "s";
  if (rp >= 1700) return "a";
  if (rp >= 1450) return "b";
  if (rp >= 1200) return "c";
  if (rp >= 950) return "d";
  if (rp >= 700) return "e";
  return "f";
}

export class PvpState {
  public readonly manifest: PvpManifest;
  public readonly stagesBySlug = new Map<string, PvpStageEntry>();
  public readonly stagesByWorldId = new Map<number, PvpStageEntry>();
  public epicNpcs: EpicNpcEntry[] = [];

  private phase: PvpQueuePhase = "idle";
  private selectedTeamSize: PvpTeamSize = 1;
  private selectedFormat: PvpGameFormat = "team";
  private selectedStageSlug: string;
  private selectedEpicNpcId = "random";
  private stageFilter: PvpStageFilter = "all";
  private bannedSlugs = new Set<string>();

  private searchElapsedSecs = 0;
  private estimatedWaitSecs = 6;
  private queueDepth = 1;
  private serverBacked = false;
  private pendingMatch: PvpActiveMatch | null = null;
  private readyCountdownSecs = MATCH_READY_TIMEOUT_SECS;
  private activeMatch: PvpActiveMatch | null = null;
  private epicNpcPose: EpicNpcPose | null = null;
  private ratingPoints = 1850;
  private wins = 14;
  private losses = 6;
  private matchCounter = 0;
  private pvpEligible = true;
  private pvpRestrictionReason: string | null = null;

  constructor(manifest: PvpManifest, restoreStorage = true, epicNpcs: EpicNpcEntry[] = []) {
    this.manifest = manifest;
    this.epicNpcs = epicNpcs;
    for (const s of manifest.stages) {
      this.stagesBySlug.set(s.slug, s);
      this.stagesByWorldId.set(s.world_id, s);
    }
    this.selectedStageSlug = manifest.stages[0]?.slug ?? "wally_castle_roof";
    if (restoreStorage) {
      this.loadBans();
    }
  }

  public setEpicNpcs(list: EpicNpcEntry[]): void {
    this.epicNpcs = list;
  }

  /**
   * Authoritative domain gate controlling whether the active character may enter PvP Queue or Arena stages.
   * Immediately cancels any active queue / ready-check if switching to a PvP-restricted character (anti-smuggling).
   */
  public setFighterEligibility(eligible: boolean, reason?: string | null): void {
    this.pvpEligible = eligible;
    this.pvpRestrictionReason = eligible
      ? null
      : (reason ??
        "PvP Arena is disabled for this character (Town & Free-Roam Showcase only). Switch to a PvP-eligible fighter in Lobby.");
    if (!eligible && (this.phase === "searching" || this.phase === "match_found")) {
      this.cancelQueue();
    }
  }

  public isFighterPvpEligible(): boolean {
    return this.pvpEligible;
  }

  public getPvpRestrictionReason(): string | null {
    return this.pvpRestrictionReason;
  }

  public setSelectedEpicNpc(npcId: string): void {
    if (npcId === "random" || this.epicNpcs.some((e) => e.id === npcId)) {
      this.selectedEpicNpcId = npcId;
    }
  }

  public pickEpicNpc(seed: number, explicitId?: string): EpicNpcEntry | null {
    if (this.epicNpcs.length === 0) return null;
    const target = explicitId ?? this.selectedEpicNpcId;
    if (target && target !== "random") {
      const exact = this.epicNpcs.find((e) => e.id === target);
      if (exact) return exact;
    }
    return this.epicNpcs[Math.abs(Math.floor(seed)) % this.epicNpcs.length] ?? this.epicNpcs[0];
  }

  private loadBans(): void {
    try {
      const raw = globalThis.localStorage?.getItem(BANS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const slug of parsed) {
          if (typeof slug === "string" && this.stagesBySlug.has(slug) && this.bannedSlugs.size < MAX_MAP_BANS) {
            const st = this.stagesBySlug.get(slug);
            if (st?.official_rotation) this.bannedSlugs.add(slug);
          }
        }
      }
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }

  private persistBans(): void {
    try {
      globalThis.localStorage?.setItem(BANS_STORAGE_KEY, JSON.stringify(Array.from(this.bannedSlugs)));
    } catch {
      // Ignore storage failures
    }
  }

  public getMatchType(): PvpMatchType {
    return computeMatchType(this.selectedTeamSize, this.selectedFormat);
  }

  public getActiveMode(): PvpMatchModeSpec {
    return getMatchModeSpec(this.getMatchType());
  }

  public setTeamSize(size: PvpTeamSize): void {
    if (this.phase === "searching" || this.phase === "match_found") return;
    this.selectedTeamSize = size;
  }

  public setFormat(format: PvpGameFormat): void {
    if (this.phase === "searching" || this.phase === "match_found") return;
    this.selectedFormat = format;
  }

  public setStageFilter(filter: PvpStageFilter): void {
    this.stageFilter = filter;
  }

  public selectStage(slug: string): boolean {
    if (!this.stagesBySlug.has(slug)) return false;
    this.selectedStageSlug = slug;
    return true;
  }

  public getSelectedStage(): PvpStageEntry {
    return this.stagesBySlug.get(this.selectedStageSlug) ?? this.manifest.stages[0];
  }

  public getFilteredStages(): PvpStageEntry[] {
    return this.manifest.stages.filter((s) => {
      if (this.stageFilter === "all") return true;
      if (this.stageFilter === "official") return s.official_rotation;
      return s.metrics.layout_tag === this.stageFilter;
    });
  }

  /** Toggles an official rotation stage in/out of the player's Map Veto list (max 3). */
  public toggleBanStage(slug: string): { ok: boolean; banned: boolean; reason?: string } {
    const stage = this.stagesBySlug.get(slug);
    if (!stage) return { ok: false, banned: false, reason: "Unknown stage" };
    if (!stage.official_rotation) {
      return { ok: false, banned: false, reason: "Training Room is not in ranked rotation" };
    }
    if (this.bannedSlugs.has(slug)) {
      this.bannedSlugs.delete(slug);
      this.persistBans();
      return { ok: true, banned: false };
    }
    if (this.bannedSlugs.size >= MAX_MAP_BANS) {
      return { ok: false, banned: false, reason: `Maximum ${MAX_MAP_BANS} map bans active` };
    }
    this.bannedSlugs.add(slug);
    this.persistBans();
    return { ok: true, banned: true };
  }

  public isStageBanned(slug: string): boolean {
    return this.bannedSlugs.has(slug);
  }

  public getEligibleOfficialStages(): PvpStageEntry[] {
    const official = this.manifest.stages.filter((s) => s.official_rotation);
    const unbanned = official.filter((s) => !this.bannedSlugs.has(s.slug));
    return unbanned.length > 0 ? unbanned : official;
  }

  /** Deterministically selects an eligible unbanned official stage matching JoySwordCloud rotation semantics. */
  public selectQueueStage(seed: number, preferredWorldId?: number): PvpStageEntry {
    if (typeof preferredWorldId === "number") {
      const exact = this.stagesByWorldId.get(preferredWorldId);
      if (exact) return exact;
    }
    const pool = this.getEligibleOfficialStages();
    const idx = Math.abs(Math.floor(seed)) % pool.length;
    return pool[idx] ?? this.manifest.stages[0];
  }

  public startQueue(opts?: { serverBacked?: boolean; estimatedWaitSecs?: number; queueDepth?: number }): boolean {
    if (!this.pvpEligible) {
      return false;
    }
    if (this.phase === "searching" || this.phase === "match_found" || this.phase === "loading") {
      return false;
    }
    this.phase = "searching";
    this.searchElapsedSecs = 0;
    this.serverBacked = Boolean(opts?.serverBacked);
    this.estimatedWaitSecs = Math.max(2, Math.round(opts?.estimatedWaitSecs ?? 4));
    this.queueDepth = Math.max(1, opts?.queueDepth ?? 2);
    this.pendingMatch = null;
    return true;
  }

  public updateQueueTelemetry(queueDepth: number, estimatedWaitSecs: number): void {
    this.queueDepth = Math.max(1, queueDepth);
    this.estimatedWaitSecs = Math.max(1, Math.round(estimatedWaitSecs));
  }

  public cancelQueue(): boolean {
    if (this.phase !== "searching" && this.phase !== "match_found") return false;
    this.phase = "idle";
    this.searchElapsedSecs = 0;
    this.pendingMatch = null;
    this.readyCountdownSecs = MATCH_READY_TIMEOUT_SECS;
    return true;
  }

  /** Advances queue search or Match Found ready timer by `dt` seconds. Returns transition event if any. */
  public tick(dt: number, seed = Date.now()): "none" | "match_found" | "ready_timeout" | "match_time_up" {
    if (!this.pvpEligible && (this.phase === "searching" || this.phase === "match_found")) {
      this.cancelQueue();
      return "none";
    }
    if (this.phase === "searching") {
      this.searchElapsedSecs += dt;
      // Offline / Practice instant match pop after 3.5s so players can test full Queue -> Ready -> Arena flow
      if (!this.serverBacked && this.searchElapsedSecs >= 3.5) {
        this.triggerMatchFound({ source: "practice", seed });
        return "match_found";
      }
      return "none";
    }
    if (this.phase === "match_found") {
      this.readyCountdownSecs = Math.max(0, this.readyCountdownSecs - dt);
      if (this.readyCountdownSecs <= 0) {
        this.cancelQueue();
        return "ready_timeout";
      }
      return "none";
    }
    if (this.phase === "in_arena" && this.activeMatch) {
      this.activeMatch.remainingSecs = Math.max(0, this.activeMatch.remainingSecs - dt);
      if (this.activeMatch.remainingSecs <= 0) {
        return "match_time_up";
      }
    }
    return "none";
  }

  public triggerMatchFound(opts?: {
    source?: "server" | "practice";
    worldId?: number;
    matchId?: string;
    seed?: number;
    epicNpcId?: string;
  }): PvpActiveMatch | null {
    if (!this.pvpEligible) {
      this.cancelQueue();
      return null;
    }
    const mode = this.getActiveMode();
    const seed = opts?.seed ?? ++this.matchCounter * 7919;
    const stage = this.selectQueueStage(seed, opts?.worldId);
    const source = opts?.source ?? (this.serverBacked ? "server" : "practice");
    // Solo player queue always spawns an authentic Official Epic PvP Hero NPC challenger!
    const epicNpc = source === "practice" ? this.pickEpicNpc(seed, opts?.epicNpcId) : null;
    const opponents: string[] = [];
    const teammates: string[] = [];
    if (epicNpc) {
      opponents.push(`[EPIC] ${epicNpc.name}`);
    }
    for (let i = opponents.length; i < mode.team_size; i++) {
      opponents.push(PRACTICE_CALLSIGNS[(this.matchCounter + i) % PRACTICE_CALLSIGNS.length]);
    }
    for (let i = 1; i < mode.team_size; i++) {
      teammates.push(PRACTICE_CALLSIGNS[(this.matchCounter + 4 + i) % PRACTICE_CALLSIGNS.length]);
    }
    const match: PvpActiveMatch = {
      matchId: opts?.matchId ?? `ARENA-${Date.now().toString(36).toUpperCase()}`,
      mode,
      stage,
      source,
      playerTeam: "red",
      redScore: 0,
      blueScore: 0,
      winKills: mode.win_kills,
      remainingSecs: mode.time_limit_secs,
      totalSecs: mode.time_limit_secs,
      opponents,
      teammates,
      epicNpc,
      winner: null,
    };
    this.pendingMatch = match;
    this.readyCountdownSecs = MATCH_READY_TIMEOUT_SECS;
    this.phase = "match_found";
    this.selectedStageSlug = stage.slug;
    return match;
  }

  public acceptMatch(): PvpActiveMatch | null {
    if (!this.pvpEligible) {
      this.cancelQueue();
      return null;
    }
    if (this.phase !== "match_found" || !this.pendingMatch) return null;
    const match = this.pendingMatch;
    this.pendingMatch = null;
    this.activeMatch = match;
    this.epicNpcPose = null;
    this.phase = "loading";
    return match;
  }

  public enterStageDirectly(slug: string, epicNpcId?: string): PvpActiveMatch | null {
    if (!this.pvpEligible) return null;
    const stage = this.stagesBySlug.get(slug);
    if (!stage) return null;
    const mode = this.getActiveMode();
    const epicNpc = this.pickEpicNpc(++this.matchCounter * 3571, epicNpcId);
    this.selectedStageSlug = stage.slug;
    this.pendingMatch = null;
    const match: PvpActiveMatch = {
      matchId: `SPAR-${stage.slug.toUpperCase()}`,
      mode,
      stage,
      source: "practice",
      playerTeam: "red",
      redScore: 0,
      blueScore: 0,
      winKills: mode.win_kills,
      remainingSecs: mode.time_limit_secs,
      totalSecs: mode.time_limit_secs,
      opponents: [epicNpc ? `[EPIC] ${epicNpc.name}` : "Sparring Dummy"],
      teammates: [],
      epicNpc,
      winner: null,
    };
    this.activeMatch = match;
    this.epicNpcPose = null;
    this.phase = "loading";
    return match;
  }

  public markArenaLoaded(): void {
    if (this.activeMatch) {
      this.phase = "in_arena";
    }
  }

  public syncEpicNpcClash(
    npcPose: EpicNpcPose,
    redScore: number,
    blueScore: number,
    winner: "red" | "blue" | null
  ): void {
    this.epicNpcPose = npcPose;
    if (!this.activeMatch) return;
    this.activeMatch.redScore = redScore;
    this.activeMatch.blueScore = blueScore;
    if (winner && !this.activeMatch.winner) {
      this.activeMatch.winner = winner;
      if (winner === "red") {
        this.wins += 1;
        this.ratingPoints += 24;
      } else {
        this.losses += 1;
        this.ratingPoints = Math.max(500, this.ratingPoints - 14);
      }
    }
  }

  public recordScore(team: "red" | "blue", delta = 1): void {
    if (!this.activeMatch) return;
    if (team === "red") {
      this.activeMatch.redScore = Math.min(this.activeMatch.winKills, this.activeMatch.redScore + delta);
    } else {
      this.activeMatch.blueScore = Math.min(this.activeMatch.winKills, this.activeMatch.blueScore + delta);
    }
  }

  public leaveArena(): void {
    this.activeMatch = null;
    this.pendingMatch = null;
    this.epicNpcPose = null;
    this.phase = "idle";
    this.searchElapsedSecs = 0;
  }

  public getSnapshot(): PvpQueueSnapshot {
    return {
      phase: this.phase,
      selectedTeamSize: this.selectedTeamSize,
      selectedFormat: this.selectedFormat,
      matchType: this.getMatchType(),
      selectedStageSlug: this.selectedStageSlug,
      selectedEpicNpcId: this.selectedEpicNpcId,
      stageFilter: this.stageFilter,
      bannedSlugs: Array.from(this.bannedSlugs),
      searchElapsedSecs: this.searchElapsedSecs,
      estimatedWaitSecs: this.estimatedWaitSecs,
      queueDepth: this.queueDepth,
      serverBacked: this.serverBacked,
      pendingMatch: this.pendingMatch,
      readyCountdownSecs: this.readyCountdownSecs,
      activeMatch: this.activeMatch,
      epicNpcPose: this.epicNpcPose,
      activeLocationName: this.activeMatch ? this.activeMatch.stage.name : "Ruben Village",
      rankCode: resolveRankFromRating(this.ratingPoints),
      ratingPoints: this.ratingPoints,
      wins: this.wins,
      losses: this.losses,
      pvpEligible: this.pvpEligible,
      pvpRestrictionReason: this.pvpRestrictionReason,
    };
  }
}

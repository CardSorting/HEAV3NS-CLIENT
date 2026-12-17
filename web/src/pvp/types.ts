/**
 * Official Elsword Season 2 PvP Queue & Arena Stage Type Contracts.
 * Mirrors JoySwordCloud `elsword-rust/src/core/pvp/matchmaking/rules.rs` (`MATCH_TYPE 0..5`
 * and `SEASON2_ARENA_MAP_IDS`) plus `staging/assets/pvp_manifest.json`.
 */

import type { LineSegmentInput } from "../wasm/coreBridge.ts";
import type { EpicNpcEntry, EpicNpcPose } from "./epicNpc/types.ts";

export type PvpMatchType = 0 | 1 | 2 | 3 | 4 | 5;
export type PvpTeamSize = 1 | 2 | 3;
export type PvpGameFormat = "team" | "deathmatch";
export type PvpStageLayoutTag = "flat" | "tiered" | "vertical";
export type PvpStageFilter = "all" | "official" | "flat" | "tiered" | "vertical";
export type PvpQueuePhase = "idle" | "searching" | "match_found" | "loading" | "in_arena";
export type PvpRankCode = "f" | "e" | "d" | "c" | "b" | "a" | "s" | "ss";

export interface PvpMatchModeSpec {
  match_type: PvpMatchType;
  code: string;
  label: string;
  team_size: PvpTeamSize;
  game_type: 0 | 1;
  win_kills: number;
  time_limit_secs: number;
}

export interface PvpStageAtmosphere {
  sky_color: string;
  fog_color: string;
  fog_near: number;
  fog_far: number;
  light_color: string;
  light_pos: [number, number, number];
}

export interface PvpStageMetrics {
  width_m: number;
  height_m: number;
  tier_count: number;
  segment_count: number;
  walkable_count: number;
  layout_tag: PvpStageLayoutTag;
  has_bungee_pit: boolean;
}

export interface PvpStageEntry {
  world_id: number;
  world_enum: string;
  slug: string;
  name: string;
  region: string;
  official_rotation: boolean;
  recommended_modes: string[];
  glb_path: string;
  glb_bytes: number;
  glb_sha256: string;
  linemap_path: string;
  linemap_bytes: number;
  linemap_sha256: string;
  thumbnail_key: string;
  thumbnail_path: string;
  bgm: string | null;
  atmosphere: PvpStageAtmosphere;
  land_height: number;
  spawn: [number, number, number];
  red_spawn_count: number;
  blue_spawn_count: number;
  object_count: number;
  skipped_meshes: string[];
  metrics: PvpStageMetrics;
}

export interface PvpUiSpriteRecord {
  path: string;
  width: number;
  height: number;
  bytes: number;
  sha256: string;
}

export interface PvpManifest {
  schema_version: number;
  pipeline: string;
  world_scale: number;
  official_stage_count: number;
  stage_count: number;
  total_glb_bytes: number;
  match_modes: PvpMatchModeSpec[];
  ui_sprites: Record<string, PvpUiSpriteRecord>;
  stages: PvpStageEntry[];
}

export interface PvpSpawnPoint {
  pos: [number, number, number];
  is_right: boolean;
  line_index: number;
}

export interface PvpStageLineMap {
  world_id: number;
  slug: string;
  name: string;
  source: string;
  land_height: number;
  spawn: [number, number, number];
  red_spawns: PvpSpawnPoint[];
  blue_spawns: PvpSpawnPoint[];
  npc_spawns: Array<PvpSpawnPoint & { index: number }>;
  segments: LineSegmentInput[];
  metrics: PvpStageMetrics;
}

export interface PvpActiveMatch {
  matchId: string;
  mode: PvpMatchModeSpec;
  stage: PvpStageEntry;
  source: "server" | "practice";
  playerTeam: "red" | "blue";
  redScore: number;
  blueScore: number;
  winKills: number;
  remainingSecs: number;
  totalSecs: number;
  opponents: string[];
  teammates: string[];
  epicNpc: EpicNpcEntry | null;
  winner: "red" | "blue" | null;
}

export interface PvpQueueSnapshot {
  phase: PvpQueuePhase;
  selectedTeamSize: PvpTeamSize;
  selectedFormat: PvpGameFormat;
  matchType: PvpMatchType;
  selectedStageSlug: string;
  selectedEpicNpcId: string;
  stageFilter: PvpStageFilter;
  bannedSlugs: string[];
  searchElapsedSecs: number;
  estimatedWaitSecs: number;
  queueDepth: number;
  serverBacked: boolean;
  pendingMatch: PvpActiveMatch | null;
  readyCountdownSecs: number;
  activeMatch: PvpActiveMatch | null;
  epicNpcPose: EpicNpcPose | null;
  activeLocationName: string;
  rankCode: PvpRankCode;
  ratingPoints: number;
  wins: number;
  losses: number;
  /** False for Town-Only showcase characters (Aisha/EM, Chung/IP, Eve/CN) — hard-blocks PvP queue & arenas. */
  pvpEligible: boolean;
  /** Human-readable restriction notice when `pvpEligible === false`. */
  pvpRestrictionReason: string | null;
}

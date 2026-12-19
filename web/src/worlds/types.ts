/**
 * Type definitions for the restored Elsword World Catalog (Towns, Rest Areas & Velder Ship to Hamel)
 * backed by `staging/assets/worlds_manifest.json`.
 */
import type { LineSegmentInput } from "../wasm/coreBridge";

export type WorldCategory = "town" | "rest_area" | "field" | "guild_hall";

export type WorldCategoryFilter = "all" | WorldCategory;

export interface WorldAtmosphere {
  sky_color: string;
  fog_color: string;
  fog_near: number;
  fog_far: number;
  light_color: string;
  light_pos: [number, number, number];
}

export interface WorldStageMetrics {
  width_m: number;
  height_m: number;
  min_x: number;
  max_x: number;
  segment_count: number;
  walkable_count: number;
}

export interface WorldStageEntry {
  world_id: number;
  world_enum: string;
  slug: string;
  name: string;
  short_name: string;
  region: string;
  category: WorldCategory;
  glb_path: string;
  glb_bytes: number;
  glb_sha256: string;
  linemap_path: string;
  linemap_bytes: number;
  linemap_sha256: string;
  minimap_key: string;
  minimap_path: string;
  bgm: string | null;
  bgm_path: string | null;
  atmosphere: WorldAtmosphere;
  land_height: number;
  spawn: [number, number, number];
  object_count: number;
  skipped_meshes: string[];
  metrics: WorldStageMetrics;
}

export interface WorldLineMapData {
  world_id: number;
  slug: string;
  name: string;
  category: WorldCategory;
  region: string;
  source: string;
  land_height: number;
  spawn: [number, number, number];
  segments: LineSegmentInput[];
  metrics: WorldStageMetrics;
}

export interface WorldsManifest {
  schema_version: number;
  pipeline: string;
  world_scale: number;
  world_count: number;
  town_count: number;
  rest_area_count: number;
  field_count: number;
  guild_hall_count?: number;
  total_glb_bytes: number;
  worlds: WorldStageEntry[];
}

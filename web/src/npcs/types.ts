/**
 * Type definitions for Authentic 3D Town, Rest Area & Guild Hall NPCs
 * backed by `staging/assets/town_npcs_manifest.json`.
 */

export type NpcServiceId = "shop" | "bag" | "sparring" | "guild" | "world_travel" | "talk";

export interface TownNpcModelMeta {
  npc_key: string;
  source_mesh: string;
  glb_path: string;
  glb_bytes: number;
  glb_sha256: string;
  mesh_count: number;
  image_count: number;
  clips: string[];
}

export interface TownNpcPlacement {
  house_id: string;
  npc_key: string;
  name: string;
  title: string;
  role: string;
  services: NpcServiceId[];
  greeting: string;
  pos: [number, number, number];
  rot_deg: [number, number, number];
  scale: [number, number, number];
  join_area: number;
  join_sfx: string | null;
  bye_sfx: string | null;
}

export interface TownNpcsManifest {
  schema_version: number;
  pipeline: string;
  world_scale: number;
  model_count: number;
  world_count: number;
  placement_count: number;
  sfx_count: number;
  total_glb_bytes: number;
  models: Record<string, TownNpcModelMeta>;
  worlds: Record<string, TownNpcPlacement[]>;
}

export interface ProjectedNpcPlate {
  houseId: string;
  name: string;
  title: string;
  role: string;
  screenX: number;
  screenY: number;
  distanceCm: number;
  inRange: boolean;
  visible: boolean;
}

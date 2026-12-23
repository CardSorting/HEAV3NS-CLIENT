/**
 * Strict TypeScript Contracts for Restored Singular-Difficulty Elsword Dungeons,
 * Stage LineMaps, Mobs, Binary KSM Hitboxes, Queue Matchmaking, and Clear Results.
 */
import type { HitReactionKind, LineSegmentInput } from "../wasm/coreBridge.ts";

export type DungeonCategory = "standard" | "secret" | "henir" | "defence";

export type DungeonGoDirection = "none" | "right" | "left" | "up" | "down";

export type DungeonRankGrade = "SS" | "S" | "A" | "B" | "C" | "D" | "E" | "F";

export interface DungeonIndexEntry {
  dungeon_id: number;
  slug: string;
  name: string;
  region: string;
  region_order: number;
  order_in_region: number;
  category: DungeonCategory;
  difficulty: "singular";
  min_level: number;
  max_level: number;
  npc_level: number;
  boss_npc_id: number;
  boss_name: string;
  summary: string;
  stage_count: number;
  sub_stage_count: number;
  mob_spawn_count: number;
  world_count: number;
  def_path: string;
  def_sha256: string;
  sky_color: string;
  fog_color: string;
}

export interface DungeonManifest {
  schema_version: number;
  difficulty_mode: "singular";
  dungeon_count: number;
  world_count: number;
  mob_template_count: number;
  unique_mob_rigs: number;
  mobs_with_ksm_hitboxes: number;
  mobs_with_weapon_attack_lines: number;
  mobs_manifest_path: string;
  mobs_manifest_sha256: string;
  sfx_manifest_path?: string;
  sfx_manifest_sha256?: string;
  regions: string[];
  dungeons: DungeonIndexEntry[];
}

export interface DungeonMapNode {
  stage_idx: number;
  sub_stage_idx: number;
  x: number;
  y: number;
  is_boss: boolean;
}

export interface DungeonCurtainDef {
  line_index: number;
  at_start: boolean;
  look_left: boolean;
}

export interface DungeonNextStageDef {
  clear_type: number; // 0=SUB_STAGE, 1=STAGE, 2=STAGE_FORCE, 3=STAGE_SECRET, 4=GAME, 5=FAILURE
  clear_type_name: string;
  next_stage_idx: number;
  next_sub_stage_idx: number;
  rate: number;
}

export interface DungeonClearCondDef {
  cond_idx: number;
  condition: string;
  condition_code: number;
  target_npc_ids: number[];
  key_codes: number[];
  portal_line_index: number;
  clear_time_secs: number;
  next_stages: DungeonNextStageDef[];
}

export interface DungeonNpcSpawnDef {
  npc_id: number;
  npc_enum: string;
  level: number;
  start_pos_id: number;
  pos: [number, number, number];
  is_right: boolean;
  active: boolean;
  boss_gauge: boolean;
  show_boss_name: boolean;
  show_sub_boss_name: boolean;
  boss_hp_lines: number;
  show_gage: boolean;
  no_drop: boolean;
  key_code: number;
  focus_camera: boolean;
}

export interface DungeonSubStageDef {
  sub_stage_idx: number;
  start_line_set: number;
  main_line_set: number;
  end_line_set: number;
  go_type: DungeonGoDirection;
  curtains: DungeonCurtainDef[];
  clear_conds: DungeonClearCondDef[];
  npcs: DungeonNpcSpawnDef[];
  variant_group_count: number;
}

export interface DungeonWorldMeta {
  world_id: number;
  world_enum: string;
  glb_path: string;
  glb_bytes: number;
  linemap_path: string;
  linemap_sha256: string;
  bgm_path: string | null;
  atmosphere: {
    sky_color: string;
    fog_color: string;
    fog_near: number;
    fog_far: number;
    light_color: string;
    light_pos: [number, number, number];
  };
  metrics: {
    width_m: number;
    height_m: number;
    min_x: number;
    max_x: number;
    segment_count: number;
    walkable_count: number;
  };
}

export interface DungeonStageDef {
  stage_idx: number;
  world_id: number;
  world_enum: string;
  world?: DungeonWorldMeta;
  ready_npc_ids: number[];
  sub_stages: DungeonSubStageDef[];
}

export interface DungeonDef {
  dungeon_id: number;
  slug: string;
  name: string;
  region: string;
  region_order: number;
  order_in_region: number;
  category: DungeonCategory;
  difficulty: "singular";
  min_level: number;
  max_level: number;
  npc_level: number;
  source_script: string;
  boss_npc_id: number;
  boss_name: string;
  summary: string;
  bgm_tracks: string[];
  dungeon_map: DungeonMapNode[];
  stages: DungeonStageDef[];
}

export interface DungeonLineSegment extends LineSegmentInput {
  line_set?: number;
}

export interface DungeonWorldLineMap {
  world_id: number;
  world_enum: string;
  source: string;
  land_height: number;
  spawn: [number, number, number];
  start_positions: Array<{
    index: number;
    pos: [number, number, number];
    is_right: boolean;
    line_index: number;
  }>;
  segments: DungeonLineSegment[];
  metrics: {
    width_m: number;
    height_m: number;
    min_x: number;
    max_x: number;
    segment_count: number;
    walkable_count: number;
  };
}

// ---------------------------------------------------------------------------
// Mob Templates & Binary KSM Hitbox Contracts
// ---------------------------------------------------------------------------
export interface KsmSphereHitbox {
  bone: string;
  tag: string;
  center: [number, number, number];
  radius: number;
  attach_bone?: string;
}

export interface KsmAttackLineHitbox {
  start_bone: string;
  end_bone: string;
  tag: string;
  start: [number, number, number];
  end: [number, number, number];
  radius: number;
  attach_bone?: string;
  weapon_scale?: [number, number, number];
}

export interface MobKsmHitboxSet {
  bounding_sphere: [number, number, number, number];
  collision_spheres: KsmSphereHitbox[];
  attack_spheres: KsmSphereHitbox[];
  attack_lines: KsmAttackLineHitbox[];
}

export interface MobAttackStateDef {
  state_name: string;
  anim_name: string;
  attack_windows: Array<[number, number]>;
  disable_attack_boxes: string[];
  damage_mult: number;
  damage_type: string;
  hit_type: string;
  reaction_type: HitReactionKind;
  back_speed_x: number;
  back_speed_y: number;
  force_down: number;
  stop_time: number;
  super_armor: boolean;
  is_ranged: boolean;
  trigger_range: number;
  cooldown: number;
  sound_cues?: Array<[number, string]>;
}

export interface DungeonMobSfxRefs {
  hurt: string[];
  die: string[];
  intro: string[];
}

export interface DungeonMobTemplate {
  npc_id: number;
  enum_name: string;
  name: string;
  class_type: string;
  is_combat_npc: boolean;
  lua_file: string;
  motion_file: string;
  glb_path: string;
  glb_bytes: number;
  glb_sha256: string;
  is_invisible_helper?: boolean;
  unit_width: number;
  unit_height: number;
  unit_scale: number;
  stats: {
    max_hp: number;
    atk_phys: number;
    atk_mag: number;
    def_phys: number;
    def_mag: number;
    exp_weight: number;
    damage_type: string;
    defence_rate: number;
    fall_down: boolean;
    hitted_type: string;
  };
  physics: {
    walk_speed: number;
    run_speed: number;
    jump_speed: number;
    gravity: number;
  };
  ai: {
    target_near_range: number;
    target_range: number;
    target_lost_range: number;
    dest_gap: number;
    move_gap: number;
    patrol_range: number;
    can_jump: boolean;
    fly_unit: boolean;
  };
  hitboxes: MobKsmHitboxSet;
  attack_states: MobAttackStateDef[];
  sfx?: DungeonMobSfxRefs;
  clips: Record<string, number>;
  drops: Array<{ item_id: number; rate: number }>;
}

export interface DungeonMobSfxManifestEntry {
  hitted_type: string;
  hurt: string[];
  die: string[];
  intro: string[];
  attacks: Record<string, Array<[number, string]>>;
}

export interface DungeonSfxManifest {
  schema_version: number;
  hit_sfx_count: number;
  mob_sfx_count: number;
  damage_sound_table: Record<string, Record<string, string>>;
  common_sfx: Record<string, string>;
  mob_sfx_by_id: Record<string, DungeonMobSfxManifestEntry>;
}

export interface DungeonMobsManifest {
  schema_version: number;
  mob_count: number;
  unique_glb_rigs: number;
  mobs_with_ksm_hitboxes: number;
  mobs_with_weapon_attack_lines: number;
  mobs: Record<string, DungeonMobTemplate>;
}

// ---------------------------------------------------------------------------
// Live Runtime & Queue State Types
// ---------------------------------------------------------------------------
export type MobAiState =
  | "idle"
  | "patrol"
  | "chase"
  | "attack"
  | "hitstun"
  | "launch"
  | "knockdown"
  | "standup"
  | "dead";

export interface WorldSphereVolume {
  tag: string;
  center: [number, number, number];
  radius: number;
}

export interface WorldCapsuleVolume {
  tag: string;
  start: [number, number, number];
  end: [number, number, number];
  radius: number;
}

export interface LiveMobBoneOverrides {
  collisionSpheres?: WorldSphereVolume[];
  attackSpheres?: WorldSphereVolume[];
  attackLines?: WorldCapsuleVolume[];
}

export interface LiveDungeonMobPose {
  uid: number;
  npcId: number;
  name: string;
  classType: string;
  level: number;
  pos: [number, number, number];
  tangent: [number, number, number];
  isRight: boolean;
  onGround: boolean;
  aiState: MobAiState;
  animClip: string;
  animLoop: boolean;
  animTime: number;
  actionSeq: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  active: boolean;
  isBoss: boolean;
  isSubBoss: boolean;
  bossHpLines: number;
  showGage: boolean;
  keyCode: number;
  superArmor: boolean;
  invulnerable: boolean;
  hitFlashSecs: number;
  kdGauge: number;
  unitScale: number;
  unitWidth: number;
  unitHeight: number;
  glbPath: string;
  attackActive: boolean;
  hurtSpheres: WorldSphereVolume[];
  activeAttackSpheres: WorldSphereVolume[];
  activeAttackLines: WorldCapsuleVolume[];
}

export interface DungeonProjectile {
  id: number;
  sourceMobUid: number;
  pos: [number, number, number];
  vel: [number, number, number];
  radius: number;
  damage: number;
  reactionType: HitReactionKind;
  knockbackX: number;
  knockbackY: number;
  hitType: string;
  ttlSecs: number;
  colorHex: number;
}

export interface DungeonFloorDrop {
  id: number;
  kind: "ed" | "hp_orb" | "mp_orb" | "item";
  pos: [number, number, number];
  velY: number;
  amount: number;
  itemId?: number;
  label: string;
  collected: boolean;
  ageSecs: number;
}

export interface DungeonRewardChest {
  index: number;
  opened: boolean;
  edBonus: number;
  expBonus: number;
  itemName: string;
  rarity: "common" | "rare" | "elite" | "unique";
}

export interface DungeonClearScorecard {
  dungeonId: number;
  dungeonSlug: string;
  dungeonName: string;
  clearTimeSecs: number;
  maxCombo: number;
  totalKills: number;
  skillKills: number;
  damageTaken: number;
  stagesCleared: number;
  comboGrade: DungeonRankGrade;
  technicalGrade: DungeonRankGrade;
  timeGrade: DungeonRankGrade;
  damagedGrade: DungeonRankGrade;
  overallGrade: DungeonRankGrade;
  baseExp: number;
  bonusExp: number;
  totalExp: number;
  baseEd: number;
  bonusEd: number;
  totalEd: number;
  itemsLooted: string[];
  chests: DungeonRewardChest[];
  selectedChestIndex: number | null;
}

export type DungeonQueuePhase =
  | "idle"
  | "searching"
  | "ready_check"
  | "loading"
  | "in_dungeon"
  | "cleared";

export type DungeonQueueMode = "solo" | "party";

export interface DungeonClearRecord {
  bestRank: DungeonRankGrade;
  fastestSecs: number;
  clears: number;
}

export interface DungeonPartyMember {
  uid: number;
  name: string;
  classTitle: string;
  level: number;
  ready: boolean;
  isLeader: boolean;
  isCompanion: boolean;
}

export interface DungeonQueueSnapshot {
  phase: DungeonQueuePhase;
  selectedRegion: string;
  selectedSlug: string;
  searchQuery: string;
  queueMode: DungeonQueueMode;
  searchElapsedSecs: number;
  estimatedWaitSecs: number;
  queueDepth: number;
  readyCountdownSecs: number;
  serverBacked: boolean;
  party: DungeonPartyMember[];
  activeDungeon: DungeonIndexEntry | null;
  clearRecords: Record<string, DungeonClearRecord>;
}

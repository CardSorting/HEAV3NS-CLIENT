/**
 * Canonical shared TypeScript domain types for HEAV3NS-CLIENT's modular Skill Factory,
 * KOG XMeshPlayer/EffectSet FX execution, and KOG Season-2 Skill Tree UI.
 */
import type * as THREE from "three";
import type { SlashTraceSpec } from "../scene/slashTrace";
import type { PlayerPose } from "../wasm/coreBridge";

export interface ColorFadeKey {
  from: number;
  to: number;
  rgba: [number, number, number, number];
}

export interface SizeFadeKey {
  from: number;
  to: number;
  xyz: [number, number, number];
}

export interface KogTempletSpec {
  name: string;
  source_script: string;
  fx_key: string;
  mesh_name: string;
  blend: "additive" | "normal";
  loop: boolean;
  play_count: number;
  draw_count: number;
  ani_speed: number;
  z_write: boolean;
  initial_color: [number, number, number, number];
  color_fades: ColorFadeKey[];
  initial_size: [number, number, number];
  size_fades: SizeFadeKey[];
}

export interface KogEffectSetItem {
  effect_type: string;
  name: string;
  hyper_name: string | null;
  bone_name: string | null;
  start_time: number;
  trace: boolean;
  trace_matrix: boolean;
  offset: [number, number, number];
  scale: [number, number, number];
}

export interface KogEffectSetSpec {
  name: string;
  source_script: string;
  effects: KogEffectSetItem[];
}

export interface KogSkillTimelineSpec {
  state_name: string;
  source_script: string;
  anim_speed: number;
  slash_trace: [number, number] | null;
  attack_times: [number, number][];
  sounds: { time: number; sfx_key: string; ogg: string }[];
}

export interface FxManifestEntry {
  path: string;
  bytes: number;
  sha256: string;
  source_mesh: string;
  bone_space?: boolean;
  submeshes?: number;
  anim_clips?: number;
}

export interface FxManifest {
  schema_version?: number;
  fx_count: number;
  sfx_count: number;
  fx: Record<string, FxManifestEntry>;
  sfx: Record<string, { path: string; source_audio: string }>;
  templets?: Record<string, KogTempletSpec>;
  effect_sets?: Record<string, KogEffectSetSpec>;
  skill_timelines?: Record<string, KogSkillTimelineSpec>;
  slash_trace?: SlashTraceSpec;
}

export interface SpawnTempletOptions {
  pos: THREE.Vector3;
  rotY: number;
  rotX?: number;
  rotZ?: number;
  scaleMult?: [number, number, number];
  vel?: [number, number, number];
  spinY?: number;
  awakened?: boolean;
  hyperName?: string | null;
  tracePlayer?: boolean;
  traceOffsetLocal?: [number, number, number];
  timeScale?: number;
  lifetimeOverride?: number;
}

export interface SpawnRawOptions {
  pos: THREE.Vector3;
  rotY: number;
  rotX?: number;
  rotZ?: number;
  scale?: [number, number, number];
  startScale?: [number, number, number];
  endScale?: [number, number, number];
  vel?: [number, number, number];
  spinY?: number;
  tracePlayer?: boolean;
  traceOffsetLocal?: [number, number, number];
  loop?: boolean;
  tint?: number;
  opacity?: number;
  blending?: THREE.Blending;
  timeScale?: number;
  lifetime?: number;
}

export interface SkillFrameContext {
  pose: PlayerPose;
  wx: number;
  wy: number;
  wz: number;
  yaw: number;
  tx: number;
  tz: number;
  awakened: boolean;
}

/**
 * Execution surface exposed by `SkillFxManager` to modular skill handlers so each handler
 * remains decoupled from Three.js pool internals, GLTFLoader, and mixer lifecycle management.
 */
export interface SkillFxRuntimeHost {
  readonly manifest: FxManifest | null;
  spawnTemplet(templetName: string, opts: SpawnTempletOptions): void;
  spawnRaw(key: string, opts: SpawnRawOptions): void;
  scheduleAt(
    actionSeq: number,
    triggerTime: number,
    fire: (ctx: SkillFrameContext) => void
  ): void;
}

/** Modular skill handler contract created & managed by `SkillFactory`. */
export interface SkillEffectHandler {
  readonly id: string;
  readonly clipNames: readonly string[];
  onActionStart?(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void;
  onHitTriggered?(host: SkillFxRuntimeHost, ctx: SkillFrameContext): void;
}

export type SkillPvpRole =
  | "CATCH"
  | "PRESSURE"
  | "ZONE"
  | "SUMMON"
  | "ARMOR"
  | "MOBILITY"
  | "BURST";

export type SkillTierBucket = "quick" | "core" | "finisher";

export type SkillHitboxShape =
  | "melee"
  | "dash"
  | "projectile"
  | "beam"
  | "aoe"
  | "summon"
  | "self";

export type SkillRangeZone = "close" | "mid" | "long" | "self";

export type SkillCombatGroup = "close" | "ranged" | "finisher" | "utility";

export type SkillRecoveryStatus = "recovered" | "unrecovered";

export interface SkillTreeSkill {
  id: number;
  character_id: string;
  character_ids: string[];
  name: string;
  type_label: string;
  mp_cost: number;
  cooldown: number;
  icon: string;
  recovery_status: SkillRecoveryStatus;
  recovered_clip: string | null;
  anim_duration: number;
  playable_slot: number;
  is_native_3d: boolean;
  role: SkillPvpRole;
  combat_group: SkillCombatGroup;
  effect_tag: string;
  tier_bucket: SkillTierBucket;
  mp_bars: 0 | 1 | 2 | 3;
  hitbox_shape: SkillHitboxShape;
  range_zone: SkillRangeZone;
  what_it_does: string;
  when_to_use: string;
  key_effect: string;
  trade_off: string;
}

export interface SkillTreePath {
  id: string;
  character_id: string;
  unit_class: string;
  title: string;
  archetype: string;
  accent: string;
  cutin: string;
  skill_ids: number[];
  recovered_skill_ids?: number[];
  default_equipped: number[];
}

export interface SkillTreeManifest {
  schema_version: number;
  pvp_level: number;
  sp_removed: boolean;
  strict_recovery?: boolean;
  source_scripts: string[];
  class_count: number;
  skill_count: number;
  recovered_skill_count?: number;
  icon_count: number;
  paths: SkillTreePath[];
  skills: Record<string, SkillTreeSkill>;
}

export interface EquippedSlotInfo {
  hudSlotIndex: number;
  skillId: number;
  playableSlot: number;
  name: string;
  iconUrl: string;
  mpCost: number;
  cooldown?: number;
  recovered?: boolean;
  recoveredClip?: string | null;
  duration?: number;
}

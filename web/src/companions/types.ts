/**
 * Canonical domain types for Restored 3D Pets & Riding Mounts (`HEAV3NS-CLIENT`).
 * Mirrors JoySwordCloud `PetTemplet.lua`, `RidingPetTemplet.lua`, `PetData.lua`,
 * `RidingPetData.lua`, and `elsword-rust/src/core/pets/feeding.rs`.
 */

export interface RiderClipManifestEntry {
  glb_path: string;
  glb_bytes: number;
  glb_sha256: string;
  clip_name: string;
  duration_sec: number;
  seat_bottom_y?: number;
}

export interface CompanionFxSpec {
  id: string;
  sourceMesh: string;
  glbPath: string;
  glbBytes: number;
  glbSha256: string;
  meshCount: number;
  imageCount: number;
  animCount: number;
  clips: string[];
  motion: "projectile" | "burst" | string;
  scale: number;
  durationSec: number;
  tintHex: string;
  additive: boolean;
}

export interface MountAttackSpec {
  key: "Z" | "X" | "C" | string;
  name: string;
  mana: number;
  cooldown: number;
}

export interface MountSpec {
  id: string;
  enumName: string;
  name: string;
  subtitle: string;
  description: string;
  sourceMesh: string;
  glbPath: string;
  glbBytes: number;
  glbSha256: string;
  iconPath: string;
  meshCount: number;
  imageCount: number;
  clips: string[];
  saddleBone: string;
  rideMotion: string;
  scale: number;
  seatTopY?: number;
  seatOffsetX?: number;
  seatOffsetY: number;
  skillFxKey?: string;
  walkSpeed: number;
  runSpeed: number;
  jumpSpeed: number;
  dashJumpSpeed: number;
  specialMove: string;
  specialMoveLabel: string;
  staminaMax: number;
  enableStamina: number;
  attacks: MountAttackSpec[];
  sfx: Partial<Record<"start" | "habit" | "dash" | "attack", string>>;
  itemIds: number[];
}

export interface PetSpec {
  id: string;
  enumName: string;
  name: string;
  family: string;
  sourceMesh: string;
  xetFile: string | null;
  glbPath: string;
  glbBytes: number;
  glbSha256: string;
  iconPath: string;
  meshCount: number;
  imageCount: number;
  clips: string[];
  scale: number;
  isFlying: boolean;
  caprice: number;
  appetite: number;
  maxEvo: number;
  evolutionStepMax: number[];
  attackSkillName: string;
  attackSkillDesc: string;
  cheerSkillName: string;
  cheerSkillDesc: string;
  skillFxKey?: string;
  sfx: Partial<Record<"hello" | "cute" | "cheer" | "attack" | "eat", string>>;
  itemIds: number[];
}

export interface CompanionsManifest {
  schema_version: number;
  pipeline: string;
  world_scale: number;
  mount_count: number;
  pet_count: number;
  fx_count?: number;
  rider_clip_count: number;
  sfx_count: number;
  total_glb_bytes: number;
  rider_clips: Record<string, RiderClipManifestEntry>;
  fx?: Record<string, CompanionFxSpec>;
  mounts: MountSpec[];
  pets: PetSpec[];
}

export type PetCommandType =
  | "hello"
  | "cute"
  | "cute2"
  | "cheer"
  | "happy"
  | "sit"
  | "sleep"
  | "stand"
  | "eat"
  | "attack"
  | "special"
  | "afraid"
  | "sad"
  | "confused"
  | "hungry"
  | "stuffed";
export type MountCommandType = "habit" | "attack_z" | "attack_x" | "skill_c" | "sit";
export type PetMood = "Special" | "Happy" | "Content" | "Hungry";

export interface PetProgressState {
  petId: string;
  nickname: string;
  satiety: number; // 0..4800 (PET_MAX_SATIETY from x2.exe 0x32fe7274)
  intimacy: number; // 0..evolutionStepMax[step]
  evolutionStep: number;
  totalFeeds: number;
}

export interface PetFeedResult {
  ok: boolean;
  reason?: string;
  petId: string;
  petName: string;
  satietyGain: number;
  intimacyGain: number;
  satietyPct: number;
  intimacyPct: number;
  mood: PetMood;
}

export interface CompanionSnapshot {
  loaded: boolean;
  activePet: PetSpec | null;
  activePetProgress: PetProgressState | null;
  selectedMount: MountSpec | null;
  mounted: boolean;
  mountStamina: number;
  mountStaminaMax: number;
  pvpLocked: boolean;
  petCommand: PetCommandType | null;
  petCommandSeq: number;
  mountCommand: MountCommandType | null;
  mountCommandSeq: number;
}

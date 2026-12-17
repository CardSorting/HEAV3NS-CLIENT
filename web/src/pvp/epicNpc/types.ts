/**
 * Official Epic PvP Hero NPC Type Contracts (`pvp_epic_npcs_manifest.json`).
 */
import type { AttackHitboxSpec, BoxVolume25D } from "../combatHitbox.ts";

export interface EpicNpcSignatureSkill {
  clip: string;
  name: string;
  mp_cost: number;
  damage_mult: number;
  fx_action: string;
}

export interface EpicNpcEntry {
  id: string;
  npc_enum: string;
  name: string;
  title: string;
  class_title: string;
  hero_archetype: string;
  level: number;
  rating: number;
  rank_code: string;
  glb_path: string;
  glb_bytes: number;
  glb_sha256: string;
  portrait_path: string | null;
  unit_scale: number;
  walk_speed: number;
  run_speed: number;
  jump_speed: number;
  max_hp: number;
  clips: Record<string, number>;
  signature_skills: EpicNpcSignatureSkill[];
}

export interface EpicNpcManifest {
  schema_version: number;
  pipeline: string;
  epic_npc_count: number;
  total_glb_bytes: number;
  epic_npcs: EpicNpcEntry[];
}

export type EpicNpcAiState =
  | "intro"
  | "idle"
  | "walk"
  | "dash"
  | "jump"
  | "attack"
  | "skill"
  | "hitstun"
  | "knockdown"
  | "ko"
  | "victory"
  | "defeat";

export interface EpicNpcPose {
  npcId: string;
  name: string;
  title: string;
  classTitle: string;
  level: number;
  rankCode: string;
  rating: number;
  pos: [number, number, number];
  tangent: [number, number, number];
  isRight: boolean;
  onGround: boolean;
  lineIndex: number;
  aiState: EpicNpcAiState;
  animClip: string;
  animLoop: boolean;
  animTime: number;
  actionSeq: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  hitFlashSecs: number;
  invulnerableSecs: number;
  activeSkillName: string;
  activeSkillFxAction: string | null;
  skillCastSeq: number;
}

export interface PvpClashTickResult {
  npcPose: EpicNpcPose;
  playerHp: number;
  playerMaxHp: number;
  playerTookDamage: number;
  playerHitFlashSecs: number;
  playerHitstunSecs: number;
  playerHitstunClip: string | null;
  playerHitSeq: number;
  hitstopSecs: number;
  playerImpactPos: [number, number, number] | null;
  npcTookDamage: number;
  npcImpactPos: [number, number, number] | null;
  playerKoTriggered: boolean;
  npcKoTriggered: boolean;
  npcCastSkillName: string | null;
  npcCastFxAction: string | null;
  matchWinner: "red" | "blue" | null;
  debugBoxes: {
    playerHurtbox: BoxVolume25D;
    npcHurtbox: BoxVolume25D;
    playerHitbox: AttackHitboxSpec | null;
    npcHitbox: AttackHitboxSpec | null;
  };
}

/**
 * Canonical domain contracts for HEAV3NS-CLIENT's Modular Character Factory (`web/src/characters/`).
 *
 * Centralizes every character's identity, 3D mesh/motion URLs, 8-slot skill loadout,
 * voice bank, 3D FX policy, and runtime capabilities into one typed `CharacterRuntimeProfile`
 * so renderer, audio, FX, equipment visuals, and HUD stay 100% decoupled from hero-ID branching.
 */
import type { LobbyCharacterTemplate, LobbyComboPhysicsSpec } from "../lobby/types.ts";
import type { EquippedSlotInfo } from "../ui/skillTreeUi.ts";

export type CharacterId =
  | "elsword"
  | "aisha"
  | "rena"
  | "raven"
  | "eve"
  | "chung"
  | "ara"
  | "elesis";

export type CharacterArchetype =
  | "swordsman"
  | "mage"
  | "archer"
  | "taker"
  | "nasod"
  | "guardian"
  | "martial-artist"
  | "claymore-knight";

export interface CharacterMeshProfile {
  lobbyGlbUrl: string;
  fieldGlbUrl: string;
  combatMetaUrl: string | null;
  bgUrl: string;
  buttonUrl: string;
  buttonOverUrl: string;
  portraitUrl: string;
  cutinUrl: string;
  boneCount: number;
  waitClip: string;
  readyClip: string;
}

export interface CharacterSkillEntry {
  slot: number;
  skillId: number;
  canonClip: string;
  name: string;
  mpCost: number;
  cooldown: number;
  duration: number;
  iconUrl: string;
  voiceUrl: string;
}

export interface CharacterSkillProfile {
  slots: CharacterSkillEntry[];
  equippedSlots: EquippedSlotInfo[];
  clipToDisplayName: Record<string, string>;
  awakeDuration: number;
  baseComboPhysics: Record<string, LobbyComboPhysicsSpec>;
  skillPhysics: Record<string, LobbyComboPhysicsSpec>;
}

export interface CharacterAudioCue {
  time: number;
  url: string;
  ogg: string;
  isVoice: boolean;
  rate: number;
}

export interface CharacterVoiceProfile {
  /** Authentic per-clip KOG Lua `SOUND_PLAY` cues keyed by canonical clip name. */
  timelines: Record<string, CharacterAudioCue[]>;
}

export interface CharacterFxProfile {
  mode: "elsword-kog-registry" | "kog-skill-registry" | "hero-accent-burst";
  accentHex: string;
  accentRgb: [number, number, number];
  weaponAttachBone: string;
  supportsArmageddonBuff: boolean;
  supportsSlashTrace: boolean;
}

export interface CharacterCapabilities {
  playableInField: boolean;
  /** False for visual-only showcase characters (Aisha/EM, Chung/IP, Eve/CN) — disables Z/X attacks, skills & awakening. */
  combatEnabled: boolean;
  pvpEligible: boolean;
  pvpRestrictionReason: string | null;
  supportsGearManifestSwap: boolean;
  supportsSkillTreeCustomEquip: boolean;
  supportsArmageddonBuff: boolean;
  supportsSlashTrace: boolean;
  hasCustomCutinByClip: boolean;
}

export interface CharacterRuntimeProfile {
  readonly id: string;
  readonly archetype: CharacterArchetype;
  readonly unitClass: number;
  readonly unitClassKey: string;
  readonly name: string;
  readonly title: string;
  readonly defaultClassTitle: string;
  readonly weaponLabel: string;
  readonly accentHex: string;
  readonly meshes: CharacterMeshProfile;
  readonly skills: CharacterSkillProfile;
  readonly voices: CharacterVoiceProfile;
  readonly fx: CharacterFxProfile;
  readonly capabilities: CharacterCapabilities;
}

export interface CharacterModuleSpec {
  readonly id: CharacterId | string;
  readonly archetype: CharacterArchetype;
  readonly defaultClassTitle: string;
  readonly weaponAttachBone: string;
  readonly portraitOverrideUrl?: string;
  readonly fxMode: "elsword-kog-registry" | "kog-skill-registry" | "hero-accent-burst";
  readonly supportsGearManifestSwap: boolean;
  readonly supportsSkillTreeCustomEquip: boolean;
  readonly supportsArmageddonBuff: boolean;
  readonly supportsSlashTrace: boolean;
  readonly hasCustomCutinByClip: boolean;
  /** Whether this hero can use Z/X attacks, skills & awakening in the field (defaults true if omitted). */
  readonly combatEnabled?: boolean;
  /** Whether this hero is allowed to enter PvP Matchmaking & PvP Arena stages (defaults true if omitted). */
  readonly pvpEligible?: boolean;
  /** User-facing explanation when `pvpEligible === false`. */
  readonly pvpRestrictionReason?: string;
}

export type CharacterProfileBuilder = (
  tpl: LobbyCharacterTemplate,
  baseUrl: string
) => CharacterRuntimeProfile;

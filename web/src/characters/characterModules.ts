/**
 * Modular Per-Character Definitions (`characterModules.ts`).
 *
 * Each of the 8 El Search Party heroes owns a self-contained `CharacterModuleSpec`
 * declaring its archetype, weapon attach bone, audio/FX pipeline mode, and capabilities.
 * Adding a 9th hero (e.g., Add, Lu/Ciel, Rose, Ain) only requires adding one module here
 * or registering it dynamically on `CharacterFactory`.
 */
import type { CharacterModuleSpec } from "./types.ts";

export const ELSWORD_MODULE: CharacterModuleSpec = {
  id: "elsword",
  archetype: "swordsman",
  defaultClassTitle: "Swordman",
  weaponAttachBone: "Dummy1_Rhand",
  portraitOverrideUrl: "ui/portrait_elsword.png",
  fxMode: "elsword-kog-registry",
  useElswordAudioTimeline: true,
  supportsGearManifestSwap: true,
  supportsSkillTreeCustomEquip: true,
  supportsArmageddonBuff: true,
  hasCustomCutinByClip: true,
};

export const AISHA_MODULE: CharacterModuleSpec = {
  id: "aisha",
  archetype: "mage",
  defaultClassTitle: "Magician",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "hero-accent-burst",
  useElswordAudioTimeline: false,
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: false,
  supportsArmageddonBuff: false,
  hasCustomCutinByClip: false,
};

export const RENA_MODULE: CharacterModuleSpec = {
  id: "rena",
  archetype: "archer",
  defaultClassTitle: "Archer",
  weaponAttachBone: "Dummy1_Lhand",
  fxMode: "hero-accent-burst",
  useElswordAudioTimeline: false,
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: false,
  supportsArmageddonBuff: false,
  hasCustomCutinByClip: false,
};

export const RAVEN_MODULE: CharacterModuleSpec = {
  id: "raven",
  archetype: "taker",
  defaultClassTitle: "Taker",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "hero-accent-burst",
  useElswordAudioTimeline: false,
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: false,
  supportsArmageddonBuff: false,
  hasCustomCutinByClip: false,
};

export const EVE_MODULE: CharacterModuleSpec = {
  id: "eve",
  archetype: "nasod",
  defaultClassTitle: "Another Code",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "hero-accent-burst",
  useElswordAudioTimeline: false,
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: false,
  supportsArmageddonBuff: false,
  hasCustomCutinByClip: false,
};

export const CHUNG_MODULE: CharacterModuleSpec = {
  id: "chung",
  archetype: "guardian",
  defaultClassTitle: "Guardian",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "hero-accent-burst",
  useElswordAudioTimeline: false,
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: false,
  supportsArmageddonBuff: false,
  hasCustomCutinByClip: false,
};

export const ARA_MODULE: CharacterModuleSpec = {
  id: "ara",
  archetype: "martial-artist",
  defaultClassTitle: "Little Xia",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "hero-accent-burst",
  useElswordAudioTimeline: false,
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: false,
  supportsArmageddonBuff: false,
  hasCustomCutinByClip: false,
};

export const ELESIS_MODULE: CharacterModuleSpec = {
  id: "elesis",
  archetype: "claymore-knight",
  defaultClassTitle: "Free Knight",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "hero-accent-burst",
  useElswordAudioTimeline: false,
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: false,
  supportsArmageddonBuff: false,
  hasCustomCutinByClip: false,
};

export const DEFAULT_CHARACTER_MODULES: readonly CharacterModuleSpec[] = [
  ELSWORD_MODULE,
  AISHA_MODULE,
  RENA_MODULE,
  RAVEN_MODULE,
  EVE_MODULE,
  CHUNG_MODULE,
  ARA_MODULE,
  ELESIS_MODULE,
] as const;

import type { CharacterModuleSpec } from "../types.ts";

export const RAVEN_SECOND_CLASS_IDS = ["blade_master", "reckless_fist", "veteran_commander"] as const;

export const RAVEN_MODULE: CharacterModuleSpec = {
  id: "raven",
  archetype: "taker",
  defaultClassTitle: "Blade Master",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "kog-skill-registry",
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: true,
  supportsArmageddonBuff: false,
  supportsSlashTrace: true,
  hasCustomCutinByClip: false,
};

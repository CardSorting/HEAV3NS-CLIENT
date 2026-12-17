import type { CharacterModuleSpec } from "../types.ts";

export const ELESIS_SECOND_CLASS_IDS = ["grand_master", "blazing_heart"] as const;

export const ELESIS_MODULE: CharacterModuleSpec = {
  id: "elesis",
  archetype: "claymore-knight",
  defaultClassTitle: "Grand Master",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "kog-skill-registry",
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: true,
  supportsArmageddonBuff: false,
  supportsSlashTrace: true,
  hasCustomCutinByClip: false,
};

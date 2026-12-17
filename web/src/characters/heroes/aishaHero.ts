import type { CharacterModuleSpec } from "../types.ts";

export const AISHA_SECOND_CLASS_IDS = ["elemental_master", "void_princess", "dimension_witch"] as const;

export const AISHA_MODULE: CharacterModuleSpec = {
  id: "aisha",
  archetype: "mage",
  defaultClassTitle: "Elemental Master",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "kog-skill-registry",
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: true,
  supportsArmageddonBuff: false,
  supportsSlashTrace: false,
  hasCustomCutinByClip: false,
};

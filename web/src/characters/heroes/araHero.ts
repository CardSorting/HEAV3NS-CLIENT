import type { CharacterModuleSpec } from "../types.ts";

export const ARA_SECOND_CLASS_IDS = ["sakra_devanam", "yama_raja"] as const;

export const ARA_MODULE: CharacterModuleSpec = {
  id: "ara",
  archetype: "martial-artist",
  defaultClassTitle: "Sakra Devanam",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "kog-skill-registry",
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: true,
  supportsArmageddonBuff: false,
  supportsSlashTrace: true,
  hasCustomCutinByClip: false,
};

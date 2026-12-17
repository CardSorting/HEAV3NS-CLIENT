import type { CharacterModuleSpec } from "../types.ts";

export const ARA_SECOND_CLASS_IDS = ["sakra_devanam"] as const;

export const ARA_MODULE: CharacterModuleSpec = {
  id: "ara",
  archetype: "martial-artist",
  defaultClassTitle: "Sakra Devanam",
  weaponAttachBone: "Dummy3_Weapon",
  fxMode: "kog-skill-registry",
  supportsGearManifestSwap: true,
  supportsSkillTreeCustomEquip: true,
  supportsArmageddonBuff: false,
  supportsSlashTrace: true,
  hasCustomCutinByClip: false,
};

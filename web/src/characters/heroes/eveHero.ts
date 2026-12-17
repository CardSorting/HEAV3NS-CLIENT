import type { CharacterModuleSpec } from "../types.ts";

export const EVE_SECOND_CLASS_IDS = ["code_nemesis", "code_empress", "battle_seraph"] as const;

export const EVE_MODULE: CharacterModuleSpec = {
  id: "eve",
  archetype: "nasod",
  defaultClassTitle: "Code: Nemesis",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "kog-skill-registry",
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: true,
  supportsArmageddonBuff: false,
  supportsSlashTrace: false,
  hasCustomCutinByClip: false,
};

import type { CharacterModuleSpec } from "../types.ts";

export const CHUNG_SECOND_CLASS_IDS = ["iron_paladin", "deadly_chaser", "tactical_trooper"] as const;

export const CHUNG_MODULE: CharacterModuleSpec = {
  id: "chung",
  archetype: "guardian",
  defaultClassTitle: "Iron Paladin",
  weaponAttachBone: "Dummy1_Rhand",
  fxMode: "kog-skill-registry",
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: true,
  supportsArmageddonBuff: false,
  supportsSlashTrace: false,
  hasCustomCutinByClip: false,
};

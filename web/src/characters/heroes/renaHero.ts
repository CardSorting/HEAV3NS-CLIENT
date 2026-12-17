import type { CharacterModuleSpec } from "../types.ts";

export const RENA_SECOND_CLASS_IDS = ["wind_sneaker", "grand_archer", "night_watcher"] as const;

export const RENA_MODULE: CharacterModuleSpec = {
  id: "rena",
  archetype: "archer",
  defaultClassTitle: "Wind Sneaker",
  weaponAttachBone: "Dummy1_Lhand",
  fxMode: "kog-skill-registry",
  supportsGearManifestSwap: false,
  supportsSkillTreeCustomEquip: true,
  supportsArmageddonBuff: false,
  supportsSlashTrace: false,
  hasCustomCutinByClip: false,
};

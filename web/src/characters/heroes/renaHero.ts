import type { CharacterModuleSpec } from "../types.ts";

export const RENA_SECOND_CLASS_IDS = ["wind_sneaker"] as const;

export const RENA_MODULE: CharacterModuleSpec = {
  id: "rena",
  archetype: "archer",
  defaultClassTitle: "Wind Sneaker",
  weaponAttachBone: "Dummy2_Lhand",
  fxMode: "kog-skill-registry",
  supportsGearManifestSwap: true,
  supportsSkillTreeCustomEquip: true,
  supportsArmageddonBuff: false,
  supportsSlashTrace: false,
  hasCustomCutinByClip: false,
};

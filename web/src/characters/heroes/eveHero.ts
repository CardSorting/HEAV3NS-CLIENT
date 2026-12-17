import type { CharacterModuleSpec } from "../types.ts";

export const EVE_SECOND_CLASS_IDS = ["code_nemesis"] as const;

export const EVE_PVP_RESTRICTION_REASON =
  "Eve (Code: Nemesis) is Visual Showcase Only — Z/X attacks, skills, and PvP Arena are disabled.";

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
  combatEnabled: false,
  pvpEligible: false,
  pvpRestrictionReason: EVE_PVP_RESTRICTION_REASON,
};

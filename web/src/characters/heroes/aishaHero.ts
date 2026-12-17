import type { CharacterModuleSpec } from "../types.ts";

export const AISHA_SECOND_CLASS_IDS = ["elemental_master"] as const;

export const AISHA_PVP_RESTRICTION_REASON =
  "Aisha (Elemental Master) is Visual Showcase Only — Z/X attacks, skills, and PvP Arena are disabled.";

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
  combatEnabled: false,
  pvpEligible: false,
  pvpRestrictionReason: AISHA_PVP_RESTRICTION_REASON,
};

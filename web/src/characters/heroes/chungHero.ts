import type { CharacterModuleSpec } from "../types.ts";

export const CHUNG_SECOND_CLASS_IDS = ["iron_paladin"] as const;

export const CHUNG_PVP_RESTRICTION_REASON =
  "Chung (Iron Paladin) is Visual Showcase Only — Z/X attacks, skills, and PvP Arena are disabled.";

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
  combatEnabled: false,
  pvpEligible: false,
  pvpRestrictionReason: CHUNG_PVP_RESTRICTION_REASON,
};

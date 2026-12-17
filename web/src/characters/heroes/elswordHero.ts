import type { CharacterModuleSpec } from "../types.ts";

export const ELSWORD_SECOND_CLASS_IDS = ["lord_knight", "rune_slayer", "infinity_sword"] as const;

export const ELSWORD_MODULE: CharacterModuleSpec = {
  id: "elsword",
  archetype: "swordsman",
  defaultClassTitle: "Lord Knight",
  weaponAttachBone: "Dummy1_Rhand",
  portraitOverrideUrl: "ui/portrait_elsword.png",
  fxMode: "elsword-kog-registry",
  supportsGearManifestSwap: true,
  supportsSkillTreeCustomEquip: true,
  supportsArmageddonBuff: true,
  supportsSlashTrace: true,
  hasCustomCutinByClip: true,
};

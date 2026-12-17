/**
 * Backwards-compatible facade re-exporting all 8 decomposed per-hero modules
 * and canonical PvP eligibility helpers from `web/src/characters/heroes/`.
 */
export {
  AISHA_MODULE,
  ARA_MODULE,
  CHUNG_MODULE,
  DEFAULT_CHARACTER_MODULES,
  ELESIS_MODULE,
  ELSWORD_MODULE,
  EVE_MODULE,
  getCharacterPvpRestrictionReason,
  HERO_SECOND_CLASS_MAP,
  isCharacterCombatEnabled,
  isCharacterPvpEligible,
  PVP_RESTRICTED_CLASS_IDS,
  PVP_RESTRICTED_HERO_IDS,
  RAVEN_MODULE,
  RENA_MODULE,
  VISUAL_ONLY_CLASS_IDS,
  VISUAL_ONLY_HERO_IDS,
} from "./heroes/index.ts";

/**
 * Barrel export for all 8 decomposed Hero Modules (`web/src/characters/heroes/`):
 *   - 5 PvP-Eligible Competitive Fighters: Elsword (LK), Rena (WS), Raven (BM), Ara (SD), Elesis (BH)
 *   - 3 Town & Free-Roam Showcase Heroes (PvP Disabled): Aisha (EM), Eve (CN), Chung (IP)
 */
import type { CharacterModuleSpec } from "../types.ts";
import { AISHA_MODULE, AISHA_SECOND_CLASS_IDS } from "./aishaHero.ts";
import { ARA_MODULE, ARA_SECOND_CLASS_IDS } from "./araHero.ts";
import { CHUNG_MODULE, CHUNG_SECOND_CLASS_IDS } from "./chungHero.ts";
import { ELESIS_MODULE, ELESIS_SECOND_CLASS_IDS } from "./elesisHero.ts";
import { ELSWORD_MODULE, ELSWORD_SECOND_CLASS_IDS } from "./elswordHero.ts";
import { EVE_MODULE, EVE_SECOND_CLASS_IDS } from "./eveHero.ts";
import { RAVEN_MODULE, RAVEN_SECOND_CLASS_IDS } from "./ravenHero.ts";
import { RENA_MODULE, RENA_SECOND_CLASS_IDS } from "./renaHero.ts";

export {
  AISHA_MODULE,
  AISHA_SECOND_CLASS_IDS,
  ARA_MODULE,
  ARA_SECOND_CLASS_IDS,
  CHUNG_MODULE,
  CHUNG_SECOND_CLASS_IDS,
  ELESIS_MODULE,
  ELESIS_SECOND_CLASS_IDS,
  ELSWORD_MODULE,
  ELSWORD_SECOND_CLASS_IDS,
  EVE_MODULE,
  EVE_SECOND_CLASS_IDS,
  RAVEN_MODULE,
  RAVEN_SECOND_CLASS_IDS,
  RENA_MODULE,
  RENA_SECOND_CLASS_IDS,
};

export const HERO_SECOND_CLASS_MAP: Readonly<Record<string, readonly string[]>> = {
  elsword: ELSWORD_SECOND_CLASS_IDS,
  aisha: AISHA_SECOND_CLASS_IDS,
  rena: RENA_SECOND_CLASS_IDS,
  raven: RAVEN_SECOND_CLASS_IDS,
  eve: EVE_SECOND_CLASS_IDS,
  chung: CHUNG_SECOND_CLASS_IDS,
  ara: ARA_SECOND_CLASS_IDS,
  elesis: ELESIS_SECOND_CLASS_IDS,
};

export const DEFAULT_CHARACTER_MODULES: readonly CharacterModuleSpec[] = [
  ELSWORD_MODULE,
  AISHA_MODULE,
  RENA_MODULE,
  RAVEN_MODULE,
  EVE_MODULE,
  CHUNG_MODULE,
  ARA_MODULE,
  ELESIS_MODULE,
] as const;

const MODULE_BY_ID: Readonly<Record<string, CharacterModuleSpec>> = Object.fromEntries(
  DEFAULT_CHARACTER_MODULES.map((m) => [m.id, m])
);

export const PVP_RESTRICTED_HERO_IDS: ReadonlySet<string> = new Set(
  DEFAULT_CHARACTER_MODULES.filter((m) => m.pvpEligible === false).map((m) => m.id)
);

export const PVP_RESTRICTED_CLASS_IDS: ReadonlySet<string> = new Set(
  DEFAULT_CHARACTER_MODULES.filter((m) => m.pvpEligible === false).flatMap(
    (m) => HERO_SECOND_CLASS_MAP[m.id] ?? []
  )
);

export const VISUAL_ONLY_HERO_IDS: ReadonlySet<string> = new Set(
  DEFAULT_CHARACTER_MODULES.filter((m) => m.combatEnabled === false).map((m) => m.id)
);

export const VISUAL_ONLY_CLASS_IDS: ReadonlySet<string> = new Set(
  DEFAULT_CHARACTER_MODULES.filter((m) => m.combatEnabled === false).flatMap(
    (m) => HERO_SECOND_CLASS_MAP[m.id] ?? []
  )
);

/** Single-source domain predicate: returns true iff the hero/class may execute Z/X attacks, skills & awakening. */
export function isCharacterCombatEnabled(characterId: string, secondClassId?: string): boolean {
  const heroKey = characterId.trim().toLowerCase();
  if (VISUAL_ONLY_HERO_IDS.has(heroKey)) return false;
  if (secondClassId && VISUAL_ONLY_CLASS_IDS.has(secondClassId.trim().toLowerCase())) {
    return false;
  }
  const mod = MODULE_BY_ID[heroKey];
  if (mod && mod.combatEnabled === false) return false;
  return true;
}

/** Single-source domain predicate: returns true iff the hero/class is eligible to enter PvP Matchmaking & Arenas. */
export function isCharacterPvpEligible(characterId: string, secondClassId?: string): boolean {
  const heroKey = characterId.trim().toLowerCase();
  if (PVP_RESTRICTED_HERO_IDS.has(heroKey)) return false;
  if (secondClassId && PVP_RESTRICTED_CLASS_IDS.has(secondClassId.trim().toLowerCase())) {
    return false;
  }
  const mod = MODULE_BY_ID[heroKey];
  if (mod && mod.pvpEligible === false) return false;
  return true;
}

/** Returns the human-readable restriction notice when `isCharacterPvpEligible` is false, or null if eligible. */
export function getCharacterPvpRestrictionReason(
  characterId: string,
  secondClassId?: string
): string | null {
  if (isCharacterPvpEligible(characterId, secondClassId)) return null;
  const mod = MODULE_BY_ID[characterId.trim().toLowerCase()];
  return (
    mod?.pvpRestrictionReason ??
    "PvP Arena is disabled for this character (Town & Free-Roam Showcase only). Switch to a PvP-eligible fighter in Lobby."
  );
}

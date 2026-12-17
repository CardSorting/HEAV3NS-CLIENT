/**
 * Barrel export for all 8 decomposed Hero Modules (`web/src/characters/heroes/`).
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

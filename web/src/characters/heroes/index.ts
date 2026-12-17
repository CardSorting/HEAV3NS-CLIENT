/**
 * Barrel export for all 5 active decomposed Hero Modules (`web/src/characters/heroes/`).
 */
import type { CharacterModuleSpec } from "../types.ts";
import { ARA_MODULE, ARA_SECOND_CLASS_IDS } from "./araHero.ts";
import { ELESIS_MODULE, ELESIS_SECOND_CLASS_IDS } from "./elesisHero.ts";
import { ELSWORD_MODULE, ELSWORD_SECOND_CLASS_IDS } from "./elswordHero.ts";
import { RAVEN_MODULE, RAVEN_SECOND_CLASS_IDS } from "./ravenHero.ts";
import { RENA_MODULE, RENA_SECOND_CLASS_IDS } from "./renaHero.ts";

export {
  ARA_MODULE,
  ARA_SECOND_CLASS_IDS,
  ELESIS_MODULE,
  ELESIS_SECOND_CLASS_IDS,
  ELSWORD_MODULE,
  ELSWORD_SECOND_CLASS_IDS,
  RAVEN_MODULE,
  RAVEN_SECOND_CLASS_IDS,
  RENA_MODULE,
  RENA_SECOND_CLASS_IDS,
};

export const HERO_SECOND_CLASS_MAP: Readonly<Record<string, readonly string[]>> = {
  elsword: ELSWORD_SECOND_CLASS_IDS,
  rena: RENA_SECOND_CLASS_IDS,
  raven: RAVEN_SECOND_CLASS_IDS,
  ara: ARA_SECOND_CLASS_IDS,
  elesis: ELESIS_SECOND_CLASS_IDS,
};

export const DEFAULT_CHARACTER_MODULES: readonly CharacterModuleSpec[] = [
  ELSWORD_MODULE,
  RENA_MODULE,
  RAVEN_MODULE,
  ARA_MODULE,
  ELESIS_MODULE,
] as const;

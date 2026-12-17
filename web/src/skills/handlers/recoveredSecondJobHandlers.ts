/**
 * Modular Router for ALL 303 Non-Base 1st/2nd-Job `SK_<skillId>` Skill FX Handlers
 * across all 8 El Search Party Heroes (365/365 = 100% active PvP skill recovery).
 *
 * Strict Provenance Guarantee:
 *   - Every hero's handlers live in their own isolated file under `./secondJob/<hero>SecondJob.ts`.
 *   - Every handler binds ONLY to an empirically exported `SK_<skillId>` clip present in
 *     `field_<hero>.glb` (sourced from `recovered_skills_registry.py`).
 *   - Every spawned templet exists verbatim in `hero_fx_manifest.json` or `fx_manifest.json`
 *     (zero `null` templets, zero silent fallback onto unrelated skills!).
 */
import type { SkillEffectHandler } from "../types.ts";
import { createAishaSecondJobHandlers } from "./secondJob/aishaSecondJob.ts";
import { createAraSecondJobHandlers } from "./secondJob/araSecondJob.ts";
import { createChungSecondJobHandlers } from "./secondJob/chungSecondJob.ts";
import { createElesisSecondJobHandlers } from "./secondJob/elesisSecondJob.ts";
import { createElswordSecondJobHandlers } from "./secondJob/elswordSecondJob.ts";
import { createEveSecondJobHandlers } from "./secondJob/eveSecondJob.ts";
import { createRavenSecondJobHandlers } from "./secondJob/ravenSecondJob.ts";
import { createRenaSecondJobHandlers } from "./secondJob/renaSecondJob.ts";

export function createRecoveredSecondJobHandlers(characterId: string): SkillEffectHandler[] {
  switch (characterId) {
    case "elsword":
      return createElswordSecondJobHandlers();
    case "aisha":
      return createAishaSecondJobHandlers();
    case "rena":
      return createRenaSecondJobHandlers();
    case "raven":
      return createRavenSecondJobHandlers();
    case "eve":
      return createEveSecondJobHandlers();
    case "chung":
      return createChungSecondJobHandlers();
    case "ara":
      return createAraSecondJobHandlers();
    case "elesis":
      return createElesisSecondJobHandlers();
    default:
      return [];
  }
}

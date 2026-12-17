/**
 * Unified Router for Curated Competitive PvP 1st/2nd-Job `SK_<skillId>` Skill FX Handlers
 * across all 8 El Search Party Heroes (22 classes × exact 10 curated PvP skills).
 *
 * Delegates directly to the consolidated declarative `../packages/` engine
 * (replacing 8 legacy fragmented `secondJob/*SecondJob.ts` files).
 */
import type { SkillEffectHandler } from "../types.ts";
import { createCuratedPvpSkillHandlers } from "../packages/curatedPvpPackages.ts";

export function createRecoveredSecondJobHandlers(characterId: string): SkillEffectHandler[] {
  return createCuratedPvpSkillHandlers(characterId);
}

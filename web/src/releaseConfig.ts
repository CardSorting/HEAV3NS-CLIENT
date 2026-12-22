/**
 * Authoritative Initial-Release Feature Policy (`releaseConfig.ts` — ADR-0009).
 *
 * For the initial release of HEAV3NS-CLIENT, PvP and combat actions are strictly disabled
 * across ALL heroes:
 *   - Zero Z/X attacks
 *   - Zero skill activation or Awakening
 *   - Zero PvP queue or Arena entry
 *
 * Ruben Village exploration, Character Lobby, Item Bag, Cash Shop Dress-Up Boutique,
 * and Idle Poses remain fully active while the underlying WASM combat & PvP modules
 * stay preserved and verified for future release promotion.
 */

export interface ReleasePolicy {
  readonly initialReleasePvpDisabled: boolean;
  readonly combatActionsEnabled: boolean;
  readonly pvpQueueEnabled: boolean;
  readonly restrictionReason: string;
}

export const INITIAL_RELEASE_POLICY: ReleasePolicy = Object.freeze({
  initialReleasePvpDisabled: true,
  combatActionsEnabled: false,
  pvpQueueEnabled: false,
  restrictionReason:
    "PvP, Z/X attacks, skill activation, and PvP queue are disabled for the initial release (ADR-0009).",
});

export function resolveEffectiveCombatEnabled(
  heroCombatEnabled: boolean,
  policy: ReleasePolicy = INITIAL_RELEASE_POLICY
): boolean {
  return policy.combatActionsEnabled && heroCombatEnabled;
}

/**
 * Resolves live combat enablement inside 3D Sparring / Roleplay Room stages.
 * Enables Z/X attacks, Awakening, and Dynamic Auto-Rotating Skills ONLY for
 * combat-parity heroes while keeping Town ADR-0009 locks and Aisha/Chung/Eve
 * showcase isolation strictly intact.
 */
export function resolveSparringStageCombatEnabled(heroCombatEnabled: boolean): boolean {
  return heroCombatEnabled;
}

/**
 * Resolves live PvE combat enablement inside restored Singular-Difficulty Dungeons.
 * Enables Z/X attacks, Awakening, and Skills for combat-parity heroes inside Dungeon
 * instances while preserving Town ADR-0009 locks and Aisha/Chung/Eve PvP isolation.
 */
export function resolveDungeonCombatEnabled(heroCombatEnabled: boolean): boolean {
  return heroCombatEnabled;
}

export function resolveEffectivePvpEligible(
  heroPvpEligible: boolean,
  policy: ReleasePolicy = INITIAL_RELEASE_POLICY
): boolean {
  return policy.pvpQueueEnabled && heroPvpEligible;
}

export function resolveEffectivePvpRestrictionReason(
  heroRestrictionReason: string | null | undefined,
  policy: ReleasePolicy = INITIAL_RELEASE_POLICY
): string | null {
  if (!policy.pvpQueueEnabled) {
    return policy.restrictionReason;
  }
  return heroRestrictionReason ?? null;
}

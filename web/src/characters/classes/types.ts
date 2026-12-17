/**
 * Domain contracts for the dedicated 2nd-Job Class Factory (`web/src/characters/classes/`).
 */
import type { LobbyClassComboSpec, LobbySecondClassSpec } from "../../lobby/types.ts";
import type { SkillTreePath } from "../../skills/types.ts";

export interface SecondClassRuntimeProfile {
  readonly id: string;
  readonly characterId: string;
  readonly unitClass: number;
  readonly unitClassKey: string;
  readonly title: string;
  readonly shortCode: string;
  readonly archetype: string;
  readonly accentHex: string;
  readonly cutinUrl: string;
  readonly allSkillIds: readonly number[];
  readonly recoveredSkillIds: readonly number[];
  readonly unrecoveredSkillIds: readonly number[];
  readonly defaultEquippedIds: readonly number[];
  readonly combos: readonly LobbyClassComboSpec[];
  readonly pedagogy: LobbySecondClassSpec | null;
  readonly rawPath: SkillTreePath;
}

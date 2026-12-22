/**
 * Open/Closed Dungeon Factory Contracts (`web/src/dungeons/factories/types.ts`).
 *
 * Breaks all 49 singular-difficulty Elsword dungeons into extensible region & mode
 * strategy handlers with deterministic mechanics profiles, boss rules, drop/EXP
 * multipliers, spawn grace periods, and stage lifecycle hooks.
 */
import type {
  DungeonCategory,
  DungeonDef,
  DungeonIndexEntry,
  DungeonMobTemplate,
} from "../types.ts";

export interface DungeonMechanicsProfile {
  readonly handlerId: string;
  readonly region: string;
  readonly category: DungeonCategory;
  readonly biomeTag: string;
  /** Singular-difficulty mob HP calibration multiplier applied uniformly across the dungeon. */
  readonly mobHpMultiplier: number;
  /** Singular-difficulty mob ATK calibration multiplier. */
  readonly mobAtkMultiplier: number;
  /** EXP reward multiplier for clears & kills in this dungeon archetype. */
  readonly expMultiplier: number;
  /** ED reward multiplier for drops & clear settlement. */
  readonly edMultiplier: number;
  /** Post-load spawn grace duration (secs) before mobs can acquire aggro (zero load-ambush!). */
  readonly spawnGraceSecs: number;
  /** Optional boss Super Armor cadence bonus (true for elite/secret/endgame bosses). */
  readonly enhancedBossSuperArmor: boolean;
  /** Rest-stage HP/MP heal percentage (e.g., Henir rest rooms restore 50% HP + 100 MP). */
  readonly stageTransitionHealPct: number;
  /** Region-authentic subtitle shown on the loading curtain & Dungeon World Map. */
  readonly entranceSubtitle: string;
  /** Ambient accent hex used on map pins, route lines & stage badges. */
  readonly accentHex: string;
}

export interface DungeonFactoryBuildOptions {
  playerMaxHp?: number;
  playerAtk?: number;
  seed?: number;
}

export interface DungeonStageHooks {
  /** Called when a stage enters `combat_live` after assets finish streaming. */
  onStageCombatStart?: (stageIdx: number, totalStages: number) => string | null;
  /** Called when a sub-stage clears; returns optional bonus HP heal fraction (0..1). */
  getStageTransitionHealPct?: (stageIdx: number, subStageIdx: number) => number;
}

export interface IDungeonHandler {
  /** Unique handler identifier (e.g. `"ruben"`, `"elder"`, `"secret"`, `"henir"`). */
  readonly id: string;
  /** Evaluation priority (higher wins — e.g. Secret/Henir/Defence beat generic Region). */
  readonly priority: number;
  /** Returns true when this handler owns the given dungeon entry/definition. */
  matches(target: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean;
  /** Produces the deterministic singular-difficulty mechanics & balance profile for `target`. */
  buildProfile(target: Pick<DungeonIndexEntry, "slug" | "name" | "region" | "category" | "min_level" | "max_level">): DungeonMechanicsProfile;
  /** Optional stage lifecycle hooks (e.g. Henir rest-stage recovery, Secret Dungeon elite callouts). */
  createHooks(def: DungeonDef): DungeonStageHooks;
}

export interface DungeonBuiltInstance {
  readonly handler: IDungeonHandler;
  readonly profile: DungeonMechanicsProfile;
  readonly hooks: DungeonStageHooks;
  readonly dungeon: DungeonDef;
  readonly mobTemplates: Record<string, DungeonMobTemplate>;
}

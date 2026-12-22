/**
 * Abstract Base Dungeon Strategy Handler (`baseDungeonHandler.ts`).
 *
 * Encapsulates canonical singular-difficulty invariants shared by all 49 dungeons:
 *   - Unified singular difficulty (zero Normal/Hard/Very Hard fragmentation)
 *   - Mandatory post-load spawn grace (`>= 1.0s`) so mobs NEVER ambush a loading player
 *   - Deterministic level-band calibration & clean lifecycle hooks
 */
import type { DungeonDef, DungeonIndexEntry } from "../types.ts";
import type {
  DungeonMechanicsProfile,
  DungeonStageHooks,
  IDungeonHandler,
} from "./types.ts";

export interface BaseDungeonHandlerConfig {
  id: string;
  priority: number;
  regionLabel: string;
  biomeTag: string;
  mobHpMultiplier: number;
  mobAtkMultiplier: number;
  expMultiplier: number;
  edMultiplier: number;
  spawnGraceSecs: number;
  enhancedBossSuperArmor: boolean;
  stageTransitionHealPct: number;
  entranceSubtitle: string;
  accentHex: string;
}

export abstract class BaseDungeonHandler implements IDungeonHandler {
  public readonly id: string;
  public readonly priority: number;
  protected readonly cfg: BaseDungeonHandlerConfig;

  constructor(cfg: BaseDungeonHandlerConfig) {
    this.id = cfg.id;
    this.priority = cfg.priority;
    this.cfg = {
      ...cfg,
      // Enforce non-zero post-load spawn grace invariant across ALL handlers
      spawnGraceSecs: Math.max(1.0, cfg.spawnGraceSecs),
    };
  }

  public abstract matches(target: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean;

  public buildProfile(
    target: Pick<DungeonIndexEntry, "slug" | "name" | "region" | "category" | "min_level" | "max_level">
  ): DungeonMechanicsProfile {
    return Object.freeze({
      handlerId: this.id,
      region: target.region,
      category: target.category,
      biomeTag: this.cfg.biomeTag,
      mobHpMultiplier: this.cfg.mobHpMultiplier,
      mobAtkMultiplier: this.cfg.mobAtkMultiplier,
      expMultiplier: this.cfg.expMultiplier,
      edMultiplier: this.cfg.edMultiplier,
      spawnGraceSecs: this.cfg.spawnGraceSecs,
      enhancedBossSuperArmor: this.cfg.enhancedBossSuperArmor,
      stageTransitionHealPct: this.cfg.stageTransitionHealPct,
      entranceSubtitle: this.cfg.entranceSubtitle,
      accentHex: this.cfg.accentHex,
    });
  }

  public createHooks(_def: DungeonDef): DungeonStageHooks {
    return {
      getStageTransitionHealPct: () => this.cfg.stageTransitionHealPct,
    };
  }
}

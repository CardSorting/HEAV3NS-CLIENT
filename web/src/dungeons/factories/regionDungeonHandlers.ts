/**
 * Concrete Region & Special-Mode Dungeon Handlers (`regionDungeonHandlers.ts`).
 *
 * 11 concrete Open/Closed handlers partitioning all 49 restored singular-difficulty
 * dungeons across the 8 Elrios continents + Secret Dungeons + Henir + Gate of Darkness.
 */
import type { DungeonDef, DungeonIndexEntry } from "../types.ts";
import { BaseDungeonHandler } from "./baseDungeonHandler.ts";
import type { DungeonStageHooks, IDungeonHandler } from "./types.ts";

/** 1. Ruben Forest Dungeons (Tree of El, Forest Ruins, White Mist Swamp). */
export class RubenDungeonHandler extends BaseDungeonHandler {
  constructor() {
    super({
      id: "ruben",
      priority: 10,
      regionLabel: "Ruben",
      biomeTag: "emerald_forest",
      mobHpMultiplier: 0.85,
      mobAtkMultiplier: 0.85,
      expMultiplier: 1.0,
      edMultiplier: 1.0,
      spawnGraceSecs: 1.4,
      enhancedBossSuperArmor: false,
      stageTransitionHealPct: 0.12,
      entranceSubtitle: "Ruben Sacred Woods · Singular Run",
      accentHex: "#34d399",
    });
  }
  public matches(t: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean {
    return t.category === "standard" && t.region === "Ruben";
  }
}

/** 2. Elder Kingdom Dungeons (Shadow Forest -> Wally's Castle). */
export class ElderDungeonHandler extends BaseDungeonHandler {
  constructor() {
    super({
      id: "elder",
      priority: 10,
      regionLabel: "Elder",
      biomeTag: "iron_stronghold",
      mobHpMultiplier: 0.95,
      mobAtkMultiplier: 0.95,
      expMultiplier: 1.1,
      edMultiplier: 1.1,
      spawnGraceSecs: 1.35,
      enhancedBossSuperArmor: false,
      stageTransitionHealPct: 0.1,
      entranceSubtitle: "Elder Stronghold · Singular Run",
      accentHex: "#60a5fa",
    });
  }
  public matches(t: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean {
    return t.category === "standard" && t.region === "Elder";
  }
}

/** 3. Bethma Canyon Dungeons (Dragon Road -> Cargo Airship). */
export class BethmaDungeonHandler extends BaseDungeonHandler {
  constructor() {
    super({
      id: "bethma",
      priority: 10,
      regionLabel: "Bethma",
      biomeTag: "crimson_canyon",
      mobHpMultiplier: 1.0,
      mobAtkMultiplier: 1.0,
      expMultiplier: 1.2,
      edMultiplier: 1.2,
      spawnGraceSecs: 1.3,
      enhancedBossSuperArmor: false,
      stageTransitionHealPct: 0.1,
      entranceSubtitle: "Bethma Canyon · Singular Run",
      accentHex: "#fb923c",
    });
  }
  public matches(t: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean {
    return t.category === "standard" && t.region === "Bethma";
  }
}

/** 4. Altera Floating Island Dungeons (Black Crow -> Altera Core). */
export class AlteraDungeonHandler extends BaseDungeonHandler {
  constructor() {
    super({
      id: "altera",
      priority: 10,
      regionLabel: "Altera",
      biomeTag: "nasod_citadel",
      mobHpMultiplier: 1.08,
      mobAtkMultiplier: 1.05,
      expMultiplier: 1.3,
      edMultiplier: 1.28,
      spawnGraceSecs: 1.25,
      enhancedBossSuperArmor: true,
      stageTransitionHealPct: 0.1,
      entranceSubtitle: "Altera Nasod Island · Singular Run",
      accentHex: "#38bdf8",
    });
  }
  public matches(t: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean {
    return t.category === "standard" && t.region === "Altera";
  }
}

/** 5. Feita Cathedral Dungeons (Shrine Entrance -> Altar of Dedication). */
export class FeitaDungeonHandler extends BaseDungeonHandler {
  constructor() {
    super({
      id: "feita",
      priority: 10,
      regionLabel: "Feita",
      biomeTag: "demon_cathedral",
      mobHpMultiplier: 1.15,
      mobAtkMultiplier: 1.1,
      expMultiplier: 1.4,
      edMultiplier: 1.35,
      spawnGraceSecs: 1.25,
      enhancedBossSuperArmor: true,
      stageTransitionHealPct: 0.12,
      entranceSubtitle: "Feita Demon Spire · Singular Run",
      accentHex: "#a78bfa",
    });
  }
  public matches(t: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean {
    return t.category === "standard" && t.region === "Feita";
  }
}

/** 6. Velder Capital Siege Dungeons (Third Commercial -> Southern Gate). */
export class VelderDungeonHandler extends BaseDungeonHandler {
  constructor() {
    super({
      id: "velder",
      priority: 10,
      regionLabel: "Velder",
      biomeTag: "burning_capital",
      mobHpMultiplier: 1.22,
      mobAtkMultiplier: 1.15,
      expMultiplier: 1.5,
      edMultiplier: 1.45,
      spawnGraceSecs: 1.25,
      enhancedBossSuperArmor: true,
      stageTransitionHealPct: 0.12,
      entranceSubtitle: "Velder Capital Siege · Singular Run",
      accentHex: "#f43f5e",
    });
  }
  public matches(t: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean {
    return t.category === "standard" && t.region === "Velder";
  }
}

/** 7. Hamel Water Capital Dungeons (Resiam Outskirts -> Halls of Water). */
export class HamelDungeonHandler extends BaseDungeonHandler {
  constructor() {
    super({
      id: "hamel",
      priority: 10,
      regionLabel: "Hamel",
      biomeTag: "sunken_sanctum",
      mobHpMultiplier: 1.28,
      mobAtkMultiplier: 1.2,
      expMultiplier: 1.65,
      edMultiplier: 1.55,
      spawnGraceSecs: 1.25,
      enhancedBossSuperArmor: true,
      stageTransitionHealPct: 0.14,
      entranceSubtitle: "Hamel Water Capital · Singular Run",
      accentHex: "#22d3ee",
    });
  }
  public matches(t: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean {
    return t.category === "standard" && t.region === "Hamel";
  }
}

/** 8. Sander Desert Dungeons (Barren Sander -> Caluso Village, full NPC_GROUP0..N waves). */
export class SanderDungeonHandler extends BaseDungeonHandler {
  constructor() {
    super({
      id: "sander",
      priority: 10,
      regionLabel: "Sander",
      biomeTag: "sunscorched_dunes",
      mobHpMultiplier: 1.35,
      mobAtkMultiplier: 1.25,
      expMultiplier: 1.8,
      edMultiplier: 1.7,
      spawnGraceSecs: 1.25,
      enhancedBossSuperArmor: true,
      stageTransitionHealPct: 0.15,
      entranceSubtitle: "Sander Wind Dunes · Singular Run",
      accentHex: "#f59e0b",
    });
  }
  public matches(t: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean {
    return t.category === "standard" && t.region === "Sander";
  }
}

/** 9. Secret Dungeons (All 4 Hell-Graph Secret Dungeons with elevated rewards & elite bosses). */
export class SecretDungeonHandler extends BaseDungeonHandler {
  constructor() {
    super({
      id: "secret",
      priority: 30,
      regionLabel: "Secret",
      biomeTag: "secret_abyss",
      mobHpMultiplier: 1.45,
      mobAtkMultiplier: 1.32,
      expMultiplier: 2.2,
      edMultiplier: 2.1,
      spawnGraceSecs: 1.35,
      enhancedBossSuperArmor: true,
      stageTransitionHealPct: 0.18,
      entranceSubtitle: "Secret Dungeon · Singular Endgame Run",
      accentHex: "#c084fc",
    });
  }
  public matches(t: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean {
    return t.category === "secret";
  }
  public override createHooks(def: DungeonDef): DungeonStageHooks {
    return {
      onStageCombatStart: (stageIdx, total) =>
        stageIdx === total - 1
          ? `WARNING: Secret Boss Chamber — ${def.boss_name} awaits!`
          : null,
      getStageTransitionHealPct: () => this.cfg.stageTransitionHealPct,
    };
  }
}

/** 10. Henir's Time and Space (58-room Boss Rush with rest-stage HP recovery milestones). */
export class HenirDungeonHandler extends BaseDungeonHandler {
  constructor() {
    super({
      id: "henir",
      priority: 40,
      regionLabel: "Special",
      biomeTag: "astral_rift",
      mobHpMultiplier: 1.38,
      mobAtkMultiplier: 1.25,
      expMultiplier: 2.4,
      edMultiplier: 2.25,
      spawnGraceSecs: 1.4,
      enhancedBossSuperArmor: true,
      stageTransitionHealPct: 0.25,
      entranceSubtitle: "Henir's Time & Space · Boss Rush Gauntlet",
      accentHex: "#818cf8",
    });
  }
  public matches(t: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean {
    return t.category === "henir" || t.slug === "special_henir_time_space";
  }
  public override createHooks(): DungeonStageHooks {
    const restStages = new Set([9, 19, 29, 38, 47]);
    return {
      onStageCombatStart: (stageIdx) =>
        restStages.has(stageIdx) ? "Henir Rest Sanctuary — Vitality Restored!" : null,
      getStageTransitionHealPct: (stageIdx) => (restStages.has(stageIdx) ? 0.65 : 0.22),
    };
  }
}

/** 11. Gate of Darkness (Dimensional Wave Defence). */
export class DefenceDungeonHandler extends BaseDungeonHandler {
  constructor() {
    super({
      id: "defence",
      priority: 40,
      regionLabel: "Special",
      biomeTag: "dark_gate",
      mobHpMultiplier: 1.25,
      mobAtkMultiplier: 1.18,
      expMultiplier: 2.0,
      edMultiplier: 1.9,
      spawnGraceSecs: 1.5,
      enhancedBossSuperArmor: true,
      stageTransitionHealPct: 0.2,
      entranceSubtitle: "Gate of Darkness · Dimensional Defence",
      accentHex: "#e879f9",
    });
  }
  public matches(t: Pick<DungeonIndexEntry, "slug" | "region" | "category">): boolean {
    return t.category === "defence" || t.slug === "special_gate_of_darkness";
  }
}

export function createBuiltinDungeonHandlers(): IDungeonHandler[] {
  return [
    new HenirDungeonHandler(),
    new DefenceDungeonHandler(),
    new SecretDungeonHandler(),
    new RubenDungeonHandler(),
    new ElderDungeonHandler(),
    new BethmaDungeonHandler(),
    new AlteraDungeonHandler(),
    new FeitaDungeonHandler(),
    new VelderDungeonHandler(),
    new HamelDungeonHandler(),
    new SanderDungeonHandler(),
  ];
}

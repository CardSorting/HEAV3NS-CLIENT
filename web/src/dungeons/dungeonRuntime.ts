/**
 * Authoritative Singular-Difficulty Dungeon Run Controller (`dungeonRuntime.ts`).
 *
 * Orchestrates full live gameplay across any of the 49 extracted Elsword dungeons:
 *   - Stage & Sub-stage progression (`STAGE0..N`, `SUB_STAGE0..M`, `DUNGEON_MAP` graph)
 *   - Sub-stage curtains (`CURTAIN_GROUP`, `MAIN_LINE_SET`, `END_LINE_SET`) & `GO ->` arrows
 *   - Authentic KOG clear conditions (`CC_KILL_ALL_ACTIVE_NPC`, `CC_KILL_NPC_TYPE`,
 *     `CC_KILL_KEYCODE_NPC*`, `CC_PORTAL_LINE_SET`, `CC_TIME`)
 *   - Two-way 3D/2.5D combat collision (Player active hitbox vs Mob `COLLISION_SPHERE*` hurtboxes,
 *     Mob `ATTACK_SPHERE*` / weapon `ATTACK_LINE_*` & projectiles vs Player hurtbox)
 *   - Floor drops (ED, HP/MP orbs, loot items) with auto-magnet pickup
 *   - Boss multi-bar HP telemetry & Elsword SS–F Rank + 4-Chest Reward Box settlement
 *   - Zero DOM / Three.js dependencies (100% unit-testable in Node!)
 */
import type { HitReactionInput, PlayerPose } from "../wasm/coreBridge.ts";
import { resolveHeroHitType } from "../audio/dungeonAudio.ts";
import {
  buildFighterHurtbox,
  buildPlayerActiveHitbox,
  type BoxVolume25D,
} from "../pvp/combatHitbox.ts";
import {
  testHitboxVsMobHurtSpheres,
  testMobAttackVsPlayerHurtbox,
  testObb25DVsSphere,
} from "./dungeonHitbox.ts";
import { DungeonMobEntity } from "./dungeonMobBrain.ts";
import type {
  DungeonClearCondDef,
  DungeonClearScorecard,
  DungeonDef,
  DungeonFloorDrop,
  DungeonGoDirection,
  DungeonLineSegment,
  DungeonMobTemplate,
  DungeonNextStageDef,
  DungeonProjectile,
  DungeonRankGrade,
  DungeonRewardChest,
  DungeonStageDef,
  DungeonSubStageDef,
  DungeonWorldLineMap,
  LiveDungeonMobPose,
  LiveMobBoneOverrides,
} from "./types.ts";

import type {
  DungeonMechanicsProfile,
  DungeonStageHooks,
} from "./factories/types.ts";

export type DungeonReadinessPhase =
  | "loading_assets"
  | "spawning_grace"
  | "combat_live"
  | "transitioning"
  | "cleared";

export interface DungeonTickImpactEvent {
  target: "mob" | "player";
  mobUid?: number;
  mobNpcId?: number;
  hitType?: string;
  defenderHittedType?: string;
  damage: number;
  isCrit: boolean;
  isSpecial: boolean;
  pos: [number, number, number];
  label: string;
  killed?: boolean;
}

export interface DungeonMobSoundCueEvent {
  mobUid: number;
  npcId: number;
  filename: string;
}

export interface DungeonTickResult {
  mobs: LiveDungeonMobPose[];
  projectiles: DungeonProjectile[];
  drops: DungeonFloorDrop[];
  bossMob: LiveDungeonMobPose | null;
  playerHp: number;
  playerMaxHp: number;
  playerHitReaction: HitReactionInput | null;
  playerHitFlash: boolean;
  playerCombo: number;
  impacts: DungeonTickImpactEvent[];
  mobSoundCues: DungeonMobSoundCueEvent[];
  pickedUpDrops: DungeonFloorDrop[];
  subStageCleared: boolean;
  goDirection: DungeonGoDirection;
  activeCurtainLineIndices: number[];
  exitPortalPos: [number, number, number] | null;
  pendingTransition:
    | { kind: "sub_stage"; nextSubStageIdx: number }
    | { kind: "stage"; nextStageIdx: number; nextSubStageIdx: number }
    | { kind: "dungeon_clear"; scorecard: DungeonClearScorecard }
    | null;
  elapsedSecs: number;
  readiness: DungeonReadinessPhase;
  spawnGraceRemainingSecs: number;
  playerTargetable: boolean;
  stageNotice: string | null;
  stageIdx: number;
  subStageIdx: number;
  totalStages: number;
  clearedNodes: string[];
  playerHitboxDebug: BoxVolume25D | null;
  playerHurtboxDebug: BoxVolume25D;
}

const RANK_POINTS: Record<DungeonRankGrade, number> = {
  F: 0,
  E: 1,
  D: 2,
  C: 3,
  B: 4,
  A: 5,
  S: 6,
  SS: 7,
};

const POINTS_TO_RANK: DungeonRankGrade[] = ["F", "E", "D", "C", "B", "A", "S", "SS"];

const CHEST_LOOT_POOL: ReadonlyArray<{ name: string; rarity: DungeonRewardChest["rarity"] }> = [
  { name: "Refined Magic Stone", rarity: "common" },
  { name: "Blessed Enhancement Stone", rarity: "rare" },
  { name: "El Shard (Mystery)", rarity: "rare" },
  { name: "Dual Magic Stone of Pursuit", rarity: "elite" },
  { name: "Heroic Dungeon Boss Cube", rarity: "unique" },
];

export function evaluateDungeonClearCond(
  cond: DungeonClearCondDef,
  mobs: readonly DungeonMobEntity[],
  subStageElapsedSecs: number,
  playerLineIndex: number
): boolean {
  switch (cond.condition_code) {
    case 0: // CC_KILL_ALL_ACTIVE_NPC
    case 4: // CC_KILL_ALL_ACTIVE_NPC_STAGE
      return !mobs.some((m) => m.alive && m.active && m.tpl.is_combat_npc && !m.isGate && !m.isBox);
    case 3: // CC_KILL_NPC_TYPE
    case 8: // CC_KILL_NPC_TYPE_COUNT
      if (cond.target_npc_ids.length === 0) {
        return !mobs.some((m) => m.alive && m.active && m.tpl.is_combat_npc);
      }
      // Must match at least one spawned mob AND all matching mobs must be dead!
      // Prevents unspawned optional/secret targets (e.g. Luto Gate 593) from auto-clearing Frame 1.
      {
        const matching = mobs.filter((m) => cond.target_npc_ids.includes(m.tpl.npc_id));
        return matching.length > 0 && matching.every((m) => !m.alive);
      }
    case 1: // CC_KILL_KEYCODE_NPC
    case 7: // CC_KILL_KEYCODE_NPC_COUNT
      {
        const matching =
          cond.key_codes.length === 0
            ? mobs.filter((m) => m.spawn.key_code > 0)
            : mobs.filter((m) => cond.key_codes.includes(m.spawn.key_code));
        return matching.length > 0 && matching.every((m) => !m.alive);
      }
    case 2: // CC_KILL_KEYCODE_NPC_ANY
      if (cond.key_codes.length === 0) {
        return mobs.some((m) => !m.alive && m.spawn.key_code > 0);
      }
      return cond.key_codes.some((kc) => {
        const group = mobs.filter((m) => m.spawn.key_code === kc);
        return group.length > 0 && group.every((m) => !m.alive);
      });
    case 5: // CC_PORTAL_LINE_SET
      return cond.portal_line_index >= 0 && playerLineIndex === cond.portal_line_index;
    case 6: // CC_TIME
      return subStageElapsedSecs >= Math.max(0, cond.clear_time_secs);
    default:
      return !mobs.some((m) => m.alive && m.active && m.tpl.is_combat_npc);
  }
}

export function selectNextStageWeighted(
  options: readonly DungeonNextStageDef[],
  currentStageIdx: number,
  seed: number
): DungeonNextStageDef | null {
  const valid = options.filter(
    (o) => o.next_stage_idx >= 0 || o.clear_type === 4 || o.clear_type === 5
  );
  if (valid.length === 0) return null;
  let picked = valid[0];
  if (valid.length > 1 && seed !== 0) {
    const total = valid.reduce((acc, o) => acc + Math.max(1, o.rate), 0);
    let roll = Math.abs(Math.floor(seed)) % Math.max(1, total);
    for (const o of valid) {
      roll -= Math.max(1, o.rate);
      if (roll < 0) {
        picked = o;
        break;
      }
    }
  }
  if (picked.clear_type === 0) {
    return { ...picked, next_stage_idx: currentStageIdx };
  }
  return picked;
}

export function computeDungeonRankSummary(opts: {
  clearTimeSecs: number;
  maxCombo: number;
  skillKills: number;
  totalKills: number;
  damageTaken: number;
  playerMaxHp: number;
  stagesCleared: number;
}): {
  comboGrade: DungeonRankGrade;
  technicalGrade: DungeonRankGrade;
  timeGrade: DungeonRankGrade;
  damagedGrade: DungeonRankGrade;
  overallGrade: DungeonRankGrade;
  bonusExpPct: number;
  bonusEdPct: number;
} {
  const comboGrade: DungeonRankGrade =
    opts.maxCombo >= 45
      ? "SS"
      : opts.maxCombo >= 28
        ? "S"
        : opts.maxCombo >= 18
          ? "A"
          : opts.maxCombo >= 12
            ? "B"
            : opts.maxCombo >= 7
              ? "C"
              : opts.maxCombo >= 3
                ? "D"
                : opts.maxCombo >= 1
                  ? "E"
                  : "F";

  const techRatio = opts.totalKills === 0 ? 0.5 : opts.skillKills / opts.totalKills;
  const technicalGrade: DungeonRankGrade =
    techRatio >= 0.7
      ? "SS"
      : techRatio >= 0.5
        ? "S"
        : techRatio >= 0.35
          ? "A"
          : techRatio >= 0.22
            ? "B"
            : techRatio >= 0.12
              ? "C"
              : "D";

  const secsPerStage = Math.max(1, opts.clearTimeSecs) / Math.max(1, opts.stagesCleared);
  const timeGrade: DungeonRankGrade =
    secsPerStage <= 38
      ? "SS"
      : secsPerStage <= 55
        ? "S"
        : secsPerStage <= 80
          ? "A"
          : secsPerStage <= 110
            ? "B"
            : secsPerStage <= 150
              ? "C"
              : "D";

  const dmgRatio = opts.damageTaken / Math.max(1, opts.playerMaxHp);
  const damagedGrade: DungeonRankGrade =
    dmgRatio <= 0.05
      ? "SS"
      : dmgRatio <= 0.2
        ? "S"
        : dmgRatio <= 0.45
          ? "A"
          : dmgRatio <= 0.75
            ? "B"
            : dmgRatio <= 1.15
              ? "C"
              : "D";

  const totalPts =
    RANK_POINTS[comboGrade] +
    RANK_POINTS[technicalGrade] +
    RANK_POINTS[timeGrade] +
    RANK_POINTS[damagedGrade];
  const avgIdx = Math.min(7, Math.floor((totalPts + 2) / 4));
  const overallGrade = POINTS_TO_RANK[avgIdx] ?? "B";

  const bonusMap: Record<DungeonRankGrade, [number, number]> = {
    SS: [35, 30],
    S: [25, 22],
    A: [18, 15],
    B: [12, 10],
    C: [6, 5],
    D: [0, 0],
    E: [0, 0],
    F: [0, 0],
  };
  const [bonusExpPct, bonusEdPct] = bonusMap[overallGrade];
  return {
    comboGrade,
    technicalGrade,
    timeGrade,
    damagedGrade,
    overallGrade,
    bonusExpPct,
    bonusEdPct,
  };
}

export class DungeonRuntimeController {
  public readonly dungeon: DungeonDef;
  public readonly mechanics: DungeonMechanicsProfile;
  private readonly hooks: DungeonStageHooks;
  private readonly mobTemplates: Record<string, DungeonMobTemplate>;
  private readonly runSeed: number;

  public readiness: DungeonReadinessPhase = "loading_assets";
  private spawnGraceRemainingSecs = 0;
  private pendingStageNotice: string | null = null;

  public stageIdx = 0;
  public subStageIdx = 0;
  private stageLineMap: DungeonWorldLineMap | null = null;
  private mobs: DungeonMobEntity[] = [];
  private projectiles: DungeonProjectile[] = [];
  private drops: DungeonFloorDrop[] = [];
  private clearedNodes = new Set<string>();

  private nextMobUid = 1;
  private nextProjId = 1;
  private nextDropId = 1;

  public playerHp: number;
  public playerMaxHp: number;
  public playerAtk: number;
  private playerInvulnSecs = 0;
  private playerCombo = 0;
  private playerComboDecaySecs = 0;
  private maxCombo = 0;
  private totalKills = 0;
  private skillKills = 0;
  private damageTaken = 0;
  private accumulatedExp = 0;
  private accumulatedEd = 0;
  private itemsLooted: string[] = [];

  private elapsedSecs = 0;
  private subStageElapsedSecs = 0;
  private subStageCleared = false;
  private matchedNextTarget: DungeonNextStageDef | null = null;
  private matchedClearCondCode = -1;
  private gateAnchorPos: [number, number, number] | null = null;
  private stageSpawnPos: [number, number, number] | null = null;
  private transitionArmedSecs = 0;
  private dungeonCleared = false;
  public scorecard: DungeonClearScorecard | null = null;

  constructor(opts: {
    dungeon: DungeonDef;
    mobTemplates: Record<string, DungeonMobTemplate>;
    playerMaxHp?: number;
    playerAtk?: number;
    seed?: number;
    mechanics?: DungeonMechanicsProfile;
    hooks?: DungeonStageHooks;
  }) {
    this.dungeon = opts.dungeon;
    this.mobTemplates = opts.mobTemplates;
    this.mechanics = opts.mechanics ?? {
      handlerId: "default",
      region: opts.dungeon.region,
      category: opts.dungeon.category,
      biomeTag: "standard",
      mobHpMultiplier: 1.0,
      mobAtkMultiplier: 1.0,
      expMultiplier: 1.0,
      edMultiplier: 1.0,
      spawnGraceSecs: 1.25,
      enhancedBossSuperArmor: false,
      stageTransitionHealPct: 0.1,
      entranceSubtitle: `${opts.dungeon.region} · Singular Run`,
      accentHex: "#f97316",
    };
    this.hooks = opts.hooks ?? {};
    this.playerMaxHp = Math.max(2500, opts.playerMaxHp ?? 12500);
    this.playerHp = this.playerMaxHp;
    this.playerAtk = Math.max(450, opts.playerAtk ?? 1450);
    this.runSeed = opts.seed ?? Date.now();
  }

  /** Locks mob targeting & player damage immediately before async stage streaming begins. */
  public beginAssetLoading(): void {
    this.readiness = "loading_assets";
    this.spawnGraceRemainingSecs = 0;
  }

  /** Transitions from `loading_assets` into brief spawn grace (mobs remain passive until grace expires). */
  public markStageAssetsReady(skipGraceForTests = false): void {
    if (this.dungeonCleared) {
      this.readiness = "cleared";
      return;
    }
    if (skipGraceForTests || this.mechanics.spawnGraceSecs <= 0) {
      this.readiness = "combat_live";
      this.spawnGraceRemainingSecs = 0;
    } else {
      this.readiness = "spawning_grace";
      this.spawnGraceRemainingSecs = this.mechanics.spawnGraceSecs;
    }
    this.pendingStageNotice =
      this.hooks.onStageCombatStart?.(this.stageIdx, this.dungeon.stages.length) ?? null;
  }

  /** Locks mob aggro atomically when transitioning between rooms/stages. */
  public beginStageTransition(): void {
    this.readiness = "transitioning";
    this.spawnGraceRemainingSecs = 0;
  }

  public isPlayerTargetable(): boolean {
    return this.readiness === "combat_live";
  }

  public getCurrentStage(): DungeonStageDef {
    return (
      this.dungeon.stages.find((s) => s.stage_idx === this.stageIdx) ??
      this.dungeon.stages[0]
    );
  }

  public getCurrentSubStage(): DungeonSubStageDef {
    const st = this.getCurrentStage();
    return (
      st.sub_stages.find((sub) => sub.sub_stage_idx === this.subStageIdx) ??
      st.sub_stages[0]
    );
  }

  /** Loads a stage's LineMap and spawns the active sub-stage's authentic KOG NPCs.
   * Leaves `readiness = "loading_assets"` until `markStageAssetsReady()` is called after 3D rigs load! */
  public enterStage(
    stageIdx: number,
    subStageIdx: number,
    linemap: DungeonWorldLineMap,
    opts?: { autoReady?: boolean }
  ): { spawnPos: [number, number, number]; mobs: LiveDungeonMobPose[] } {
    this.readiness = "loading_assets";
    this.spawnGraceRemainingSecs = 0;
    this.stageIdx = stageIdx;
    this.subStageIdx = subStageIdx;
    this.stageLineMap = linemap;
    this.projectiles = [];
    this.drops = [];
    this.spawnSubStageMobs();

    const healPct = this.hooks.getStageTransitionHealPct?.(stageIdx, subStageIdx) ?? 0;
    if (stageIdx > 0 && healPct > 0) {
      this.playerHp = Math.min(this.playerMaxHp, this.playerHp + Math.round(this.playerMaxHp * healPct));
    }

    if (opts?.autoReady) {
      this.markStageAssetsReady(true);
    }

    const spawnPos = this.resolveSubStagePlayerSpawn(linemap);
    this.stageSpawnPos = [spawnPos[0], spawnPos[1], spawnPos[2]];
    return {
      spawnPos,
      mobs: this.mobs.map((m) => m.getPose()),
    };
  }

  /** Transitions cleanly to another sub-stage inside the SAME world stage without reloading GLB. */
  public enterSubStageInSameWorld(
    subStageIdx: number,
    opts?: { autoReady?: boolean }
  ): { spawnPos: [number, number, number] | null; mobs: LiveDungeonMobPose[] } {
    this.clearedNodes.add(`${this.stageIdx}:${this.subStageIdx}`);
    this.readiness = "loading_assets";
    this.spawnGraceRemainingSecs = 0;
    this.subStageIdx = subStageIdx;
    this.projectiles = [];
    this.spawnSubStageMobs();
    if (opts?.autoReady) {
      this.markStageAssetsReady(true);
    }
    const spawnPos = this.stageLineMap ? this.resolveSubStagePlayerSpawn(this.stageLineMap) : null;
    if (spawnPos) this.stageSpawnPos = [spawnPos[0], spawnPos[1], spawnPos[2]];
    return { spawnPos, mobs: this.mobs.map((m) => m.getPose()) };
  }

  private resolveSubStagePlayerSpawn(linemap: DungeonWorldLineMap): [number, number, number] {
    // On Stage entry (`subStageIdx === 0`), ALWAYS honor authentic KOG `LineMap.spawn` (`START_POS`)!
    // Many stages (e.g., Tree of El Stage 1 spiral `world_381`) run right-to-left or vertically from
    // `linemap.spawn` toward the exit Gate — picking leftmost segment would skip the entire stage!
    if (this.subStageIdx === 0) {
      return [linemap.spawn[0], linemap.spawn[1], linemap.spawn[2]];
    }
    const sub = this.getCurrentSubStage();
    if (sub && sub.main_line_set >= 0) {
      const segs = linemap.segments.filter(
        (s) => s.line_type === 0 && (s.line_set ?? 0) === sub.main_line_set
      );
      if (segs.length > 0) {
        const leftmost = segs.reduce((a, b) =>
          Math.min(a.start[0], a.end[0]) <= Math.min(b.start[0], b.end[0]) ? a : b
        );
        return [
          (leftmost.start[0] + leftmost.end[0]) * 0.5,
          Math.max(leftmost.start[1], leftmost.end[1]) + 10,
          (leftmost.start[2] + leftmost.end[2]) * 0.5,
        ];
      }
    }
    return [linemap.spawn[0], linemap.spawn[1], linemap.spawn[2]];
  }

  private spawnSubStageMobs(): void {
    this.mobs = [];
    this.subStageCleared = false;
    this.subStageElapsedSecs = 0;
    this.matchedNextTarget = null;
    this.matchedClearCondCode = -1;
    this.gateAnchorPos = null;
    this.transitionArmedSecs = 0;

    const sub = this.getCurrentSubStage();
    if (!sub) return;

    for (const sp of sub.npcs) {
      const tpl = this.mobTemplates[String(sp.npc_id)];
      if (!tpl) continue;
      // Skip non-interactive decorative gate posts (`*_POST` with 0 attacks and not a clear target)
      const isGatePost =
        tpl.enum_name.includes("GATE_POST") || tpl.enum_name.includes("POST_");
      const isClearTarget = sub.clear_conds.some((c) => c.target_npc_ids.includes(sp.npc_id));
      const isBossNpc = sp.boss_gauge || sp.show_boss_name || sp.show_sub_boss_name;
      if (isGatePost && !isClearTarget) continue;
      if (tpl.is_invisible_helper && !isClearTarget && !isBossNpc) continue;

      const entity = new DungeonMobEntity(this.nextMobUid++, sp, tpl, {
        hpMult: this.mechanics.mobHpMultiplier,
        atkMult: this.mechanics.mobAtkMultiplier,
        enhancedBossSuperArmor: this.mechanics.enhancedBossSuperArmor,
      });
      // Bosses are ALWAYS active on entry so boss chambers never stall or skip!
      if (entity.isBoss || entity.isSubBoss) {
        entity.active = true;
      }
      if (entity.isGate && (!this.gateAnchorPos || isClearTarget)) {
        this.gateAnchorPos = [entity.pos[0], entity.pos[1], entity.pos[2]];
      }
      this.mobs.push(entity);
    }

    // Wave-Trigger Guard: If a sub-stage has 0 active combat mobs (e.g. Lua wave-triggered
    // spawns in Altera Core / Velder), auto-activate its dormant combat mobs so the room
    // is genuinely playable and NEVER auto-clears empty on Frame 1!
    const hasActiveCombat = this.mobs.some(
      (m) => m.alive && m.active && m.tpl.is_combat_npc && !m.isGate && !m.isBox
    );
    if (!hasActiveCombat) {
      for (const m of this.mobs) {
        if (m.tpl.is_combat_npc && !m.isGate && !m.isBox) {
          m.active = true;
        }
      }
    }
  }

  /** Returns active world bounds clamping mobs & player inside the current sub-stage's curtains. */
  public getActiveLineSetBounds(): { minX: number; maxX: number; landHeight: number } {
    const lm = this.stageLineMap;
    if (!lm) return { minX: -2000, maxX: 4000, landHeight: -400 };
    const sub = this.getCurrentSubStage();
    const walkable = lm.segments.filter((s) => s.line_type === 0);
    const pool =
      !this.subStageCleared && sub && sub.main_line_set >= 0
        ? walkable.filter(
            (s) =>
              (s.line_set ?? 0) === sub.main_line_set ||
              (sub.start_line_set >= 0 && (s.line_set ?? 0) === sub.start_line_set)
          )
        : walkable;
    const usePool = pool.length > 0 ? pool : walkable;
    let minX = Infinity;
    let maxX = -Infinity;
    for (const s of usePool) {
      minX = Math.min(minX, s.start[0], s.end[0]);
      maxX = Math.max(maxX, s.start[0], s.end[0]);
    }
    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
      return { minX: lm.metrics.min_x, maxX: lm.metrics.max_x, landHeight: lm.land_height };
    }
    return { minX, maxX, landHeight: lm.land_height };
  }

  /**
   * Returns true if `moveX` would push the player across a currently CLOSED `CURTAIN_GROUP`
   * barrier into an unspawned sub-stage room (`sub0` -> `sub1` before clearing `sub0`).
   * Walking AWAY from the closed curtain is always permitted.
   */
  public isInputBlockedByClosedCurtain(playerPose: PlayerPose, moveX: -1 | 0 | 1): boolean {
    if (moveX === 0 || this.subStageCleared || this.dungeonCleared) return false;
    const lm = this.stageLineMap;
    const sub = this.getCurrentSubStage();
    if (!lm || !sub || sub.curtains.length === 0) return false;

    const dirX = playerPose.tangent[0] * moveX;
    const dirZ = playerPose.tangent[2] * moveX;

    for (const c of sub.curtains) {
      const seg = lm.segments.find((s) => s.line_num === c.line_index);
      if (!seg) continue;
      const mx = (seg.start[0] + seg.end[0]) * 0.5;
      const mz = (seg.start[2] + seg.end[2]) * 0.5;
      const toX = mx - playerPose.pos[0];
      const toZ = mz - playerPose.pos[2];
      const dist = Math.hypot(toX, toZ);
      const movingTowardCurtain = toX * dirX + toZ * dirZ > 12;
      if (dist <= 220 && movingTowardCurtain) {
        return true;
      }
      // Also prevent pushing further past a closed exit curtain (`at_start === false`) if already standing on it
      if (!c.at_start && playerPose.line_index === c.line_index && moveX > 0) {
        return true;
      }
    }
    return false;
  }

  /** Computes the exit portal 3D position: Priority 1 = destroyed Gate anchor, Priority 2 = lowest `END_LINE_SET` floor,
   * Priority 3 = walkable endpoint farthest from stage spawn (or `GO_TYPE` edge). */
  public getExitPortalPosition(): [number, number, number] | null {
    const lm = this.stageLineMap;
    const sub = this.getCurrentSubStage();
    if (!lm || !sub) return null;

    if (this.gateAnchorPos) {
      return [this.gateAnchorPos[0], this.gateAnchorPos[1], this.gateAnchorPos[2]];
    }

    if (sub.end_line_set >= 0) {
      const endSegs = lm.segments.filter(
        (s) =>
          (s.line_type === 0 || s.line_type === 2 || s.line_type === 8) &&
          (s.line_set ?? 0) === sub.end_line_set
      );
      if (endSegs.length > 0) {
        // Pick the lowest walkable segment in `end_line_set` so elevated ceiling platforms never trap the portal!
        const seg = endSegs.reduce((a, b) =>
          Math.min(a.start[1], a.end[1]) <= Math.min(b.start[1], b.end[1]) ? a : b
        );
        return [
          (seg.start[0] + seg.end[0]) * 0.5,
          (seg.start[1] + seg.end[1]) * 0.5,
          (seg.start[2] + seg.end[2]) * 0.5,
        ];
      }
    }

    const walkable = lm.segments.filter((s) => s.line_type === 0);
    if (walkable.length === 0) return null;
    if (sub.go_type === "left") {
      const seg = walkable.reduce((a, b) =>
        Math.min(a.start[0], a.end[0]) <= Math.min(b.start[0], b.end[0]) ? a : b
      );
      const useStart = seg.start[0] <= seg.end[0];
      return useStart ? [...seg.start] : [...seg.end];
    }
    if (sub.go_type === "right") {
      const seg = walkable.reduce((a, b) =>
        Math.max(a.start[0], a.end[0]) >= Math.max(b.start[0], b.end[0]) ? a : b
      );
      const useEnd = seg.end[0] >= seg.start[0];
      return useEnd ? [...seg.end] : [...seg.start];
    }

    // For spiral / vertical / unspecified GO_TYPE stages, place exit at the walkable endpoint
    // farthest from the player's stage spawn so it is never directly on top of spawn!
    const ref = this.stageSpawnPos ?? lm.spawn;
    let bestPt: [number, number, number] = [...walkable[walkable.length - 1].end];
    let bestDistSq = -1;
    for (const seg of walkable) {
      for (const pt of [seg.start, seg.end]) {
        const dSq =
          (pt[0] - ref[0]) ** 2 + (pt[1] - ref[1]) ** 2 + (pt[2] - ref[2]) ** 2;
        if (dSq > bestDistSq) {
          bestDistSq = dSq;
          bestPt = [pt[0], pt[1], pt[2]];
        }
      }
    }
    return bestPt;
  }

  /** Selects one of the 4 Dungeon Clear Reward Chests after clear settlement. */
  public selectRewardChest(index: number): DungeonRewardChest | null {
    if (!this.scorecard || this.scorecard.selectedChestIndex !== null) return null;
    const chest = this.scorecard.chests[index];
    if (!chest) return null;
    chest.opened = true;
    this.scorecard.selectedChestIndex = index;
    this.scorecard.totalEd += chest.edBonus;
    this.scorecard.totalExp += chest.expBonus;
    this.scorecard.itemsLooted.push(chest.itemName);
    return chest;
  }

  private buildScorecard(): DungeonClearScorecard {
    const stagesCleared = Math.max(1, this.clearedNodes.size + 1);
    const summary = computeDungeonRankSummary({
      clearTimeSecs: this.elapsedSecs,
      maxCombo: this.maxCombo,
      skillKills: this.skillKills,
      totalKills: this.totalKills,
      damageTaken: this.damageTaken,
      playerMaxHp: this.playerMaxHp,
      stagesCleared,
    });
    const baseExp = Math.round(
      Math.max(1200, this.accumulatedExp + this.dungeon.npc_level * 480) *
        this.mechanics.expMultiplier
    );
    const bonusExp = Math.round((baseExp * summary.bonusExpPct) / 100);
    const baseEd = Math.round(
      Math.max(1500, this.accumulatedEd + this.dungeon.npc_level * 320) *
        this.mechanics.edMultiplier
    );
    const bonusEd = Math.round((baseEd * summary.bonusEdPct) / 100);

    const chests: DungeonRewardChest[] = [0, 1, 2, 3].map((idx) => {
      const loot = CHEST_LOOT_POOL[(Math.abs(this.runSeed) + idx * 7) % CHEST_LOOT_POOL.length];
      return {
        index: idx,
        opened: false,
        edBonus: Math.round(baseEd * (0.25 + idx * 0.08)),
        expBonus: Math.round(baseExp * (0.15 + idx * 0.05)),
        itemName: loot.name,
        rarity: loot.rarity,
      };
    });

    return {
      dungeonId: this.dungeon.dungeon_id,
      dungeonSlug: this.dungeon.slug,
      dungeonName: this.dungeon.name,
      clearTimeSecs: Math.round(this.elapsedSecs * 10) / 10,
      maxCombo: this.maxCombo,
      totalKills: this.totalKills,
      skillKills: this.skillKills,
      damageTaken: this.damageTaken,
      stagesCleared,
      comboGrade: summary.comboGrade,
      technicalGrade: summary.technicalGrade,
      timeGrade: summary.timeGrade,
      damagedGrade: summary.damagedGrade,
      overallGrade: summary.overallGrade,
      baseExp,
      bonusExp,
      totalExp: baseExp + bonusExp,
      baseEd,
      bonusEd,
      totalEd: baseEd + bonusEd,
      itemsLooted: [...this.itemsLooted],
      chests,
      selectedChestIndex: null,
    };
  }

  private spawnMobDrops(mob: DungeonMobEntity): void {
    if (mob.spawn.no_drop || mob.isGate) return;
    const baseEd = Math.max(120, mob.spawn.level * 45 * (mob.isBoss ? 8 : 1));
    this.drops.push({
      id: this.nextDropId++,
      kind: "ed",
      pos: [mob.pos[0], mob.pos[1] + 55, mob.pos[2]],
      velY: 420,
      amount: baseEd,
      label: `${baseEd} ED`,
      collected: false,
      ageSecs: 0,
    });
    if (mob.isBox || mob.isBoss || (this.nextDropId % 3 === 0)) {
      const isHp = mob.isBoss || this.playerHp < this.playerMaxHp * 0.72;
      this.drops.push({
        id: this.nextDropId++,
        kind: isHp ? "hp_orb" : "mp_orb",
        pos: [mob.pos[0] + 45, mob.pos[1] + 65, mob.pos[2]],
        velY: 480,
        amount: isHp ? Math.round(this.playerMaxHp * 0.16) : 55,
        label: isHp ? "+HP Orb" : "+MP Orb",
        collected: false,
        ageSecs: 0,
      });
    }
    if ((mob.isBoss || mob.tpl.drops.length > 0) && (mob.isBoss || this.nextDropId % 4 === 0)) {
      const dropRef = mob.tpl.drops[0];
      this.drops.push({
        id: this.nextDropId++,
        kind: "item",
        pos: [mob.pos[0] - 42, mob.pos[1] + 70, mob.pos[2]],
        velY: 510,
        amount: 1,
        itemId: dropRef?.item_id ?? 10001,
        label: mob.isBoss ? `${mob.tpl.name}'s Trophy` : "Dungeon Relic Shard",
        collected: false,
        ageSecs: 0,
      });
    }
  }

  /**
   * Advances the entire dungeon simulation by `dt` seconds, resolving:
   *   1. Player active hitbox vs ALL mob binary KSM `COLLISION_SPHERE*` hurtboxes
   *   2. All mob AI ticks, `ATTACK_SPHERE*` / weapon `ATTACK_LINE_*` vs Player hurtbox
   *   3. Ranged mob projectiles vs Player hurtbox
   *   4. Floor drop physics & magnetic pickup
   *   5. Authentic KOG `CLEAR_COND*` evaluation & curtain / stage / clear transitions
   */
  public tick(
    dt: number,
    playerPose: PlayerPose,
    opts?: {
      heroId?: string;
      weaponTipWorldPosCm?: readonly [number, number, number] | null;
      mobBoneOverrides?: ReadonlyMap<number, LiveMobBoneOverrides>;
    }
  ): DungeonTickResult {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const playerHurtbox = buildFighterHurtbox(playerPose.pos, playerPose.tangent);
    const segments: DungeonLineSegment[] = this.stageLineMap?.segments ?? [];
    const bounds = this.getActiveLineSetBounds();
    const stageNotice = this.pendingStageNotice;
    this.pendingStageNotice = null;

    // HARD LOADING & TRANSITION BARRIER:
    // While assets are still loading or transitioning, mobs CANNOT target, chase, or strike
    // the player, stage clocks remain paused, and player is 100% protected!
    if (this.readiness === "loading_assets" || this.readiness === "transitioning") {
      for (const mob of this.mobs) {
        const liveBones = opts?.mobBoneOverrides?.get(mob.uid) ?? null;
        mob.tick(safeDt, playerPose.pos, segments, bounds, liveBones, { allowTargeting: false });
      }
      const mobPoses = this.mobs.map((m) => m.getPose());
      const bossMob =
        mobPoses.find((m) => m.alive && m.isBoss) ??
        mobPoses.find((m) => m.alive && m.isSubBoss) ??
        null;
      const sub = this.getCurrentSubStage();
      return {
        mobs: mobPoses,
        projectiles: [],
        drops: this.drops.filter((d) => !d.collected),
        bossMob,
        playerHp: this.playerHp,
        playerMaxHp: this.playerMaxHp,
        playerHitReaction: null,
        playerHitFlash: false,
        playerCombo: this.playerCombo,
        impacts: [],
        mobSoundCues: [],
        pickedUpDrops: [],
        subStageCleared: this.subStageCleared,
        goDirection: "none",
        activeCurtainLineIndices: (sub?.curtains ?? []).map((c) => c.line_index),
        exitPortalPos: null,
        pendingTransition: null,
        elapsedSecs: this.elapsedSecs,
        readiness: this.readiness,
        spawnGraceRemainingSecs: this.spawnGraceRemainingSecs,
        playerTargetable: false,
        stageNotice,
        stageIdx: this.stageIdx,
        subStageIdx: this.subStageIdx,
        totalStages: this.dungeon.stages.length,
        clearedNodes: Array.from(this.clearedNodes),
        playerHitboxDebug: null,
        playerHurtboxDebug: playerHurtbox,
      };
    }

    // Advance post-load Spawn Grace (ends smoothly after timer OR immediately if player strikes!)
    if (this.readiness === "spawning_grace") {
      this.spawnGraceRemainingSecs = Math.max(0, this.spawnGraceRemainingSecs - safeDt);
      if (this.spawnGraceRemainingSecs <= 0 || playerPose.attack_active || playerPose.is_special_active) {
        this.readiness = "combat_live";
        this.spawnGraceRemainingSecs = 0;
      }
    }

    const allowMobTargeting = this.readiness === "combat_live";
    if (!this.dungeonCleared && allowMobTargeting) {
      this.elapsedSecs += safeDt;
      this.subStageElapsedSecs += safeDt;
    }
    if (this.playerInvulnSecs > 0) {
      this.playerInvulnSecs = Math.max(0, this.playerInvulnSecs - safeDt);
    }
    if (this.playerCombo > 0) {
      this.playerComboDecaySecs -= safeDt;
      if (this.playerComboDecaySecs <= 0) this.playerCombo = 0;
    }

    const playerHitbox = buildPlayerActiveHitbox(playerPose, {
      heroId: opts?.heroId,
      weaponTipWorldPosCm: opts?.weaponTipWorldPosCm,
    });

    const impacts: DungeonTickImpactEvent[] = [];
    const mobSoundCues: DungeonMobSoundCueEvent[] = [];
    let playerHitReaction: HitReactionInput | null = null;
    let playerHitFlash = false;

    // 1. Tick all mobs + spawn ranged projectiles + collect authentic `SOUND_PLAY` cues
    for (const mob of this.mobs) {
      const liveBones = opts?.mobBoneOverrides?.get(mob.uid) ?? null;
      const proj = mob.tick(safeDt, playerPose.pos, segments, bounds, liveBones, {
        allowTargeting: allowMobTargeting,
      });
      if (proj && allowMobTargeting) {
        this.projectiles.push({ id: this.nextProjId++, ...proj });
      }
      const cues = mob.drainPendingAttackSoundCues();
      for (const filename of cues) {
        mobSoundCues.push({ mobUid: mob.uid, npcId: mob.tpl.npc_id, filename });
      }
    }

    // 2. Player Attack Hitbox -> Every Alive Mob's KSM `COLLISION_SPHERE*` Hurtboxes
    if (playerHitbox && !this.dungeonCleared) {
      const hitWindowBucket = Math.floor(playerPose.anim_time / 0.14);
      const hitKey = `${playerPose.action_seq}:${playerHitbox.isSpecial ? hitWindowBucket : 0}`;
      const skillMult = Math.max(0.65, playerHitbox.damage / 420);

      for (const mob of this.mobs) {
        if (!mob.alive) continue;
        if (mob.lastPlayerHitKey === hitKey || mob.playerHitCooldown > 0) continue;

        const contact = testHitboxVsMobHurtSpheres(playerHitbox, mob.getHurtSpheres());
        if (!contact.hit) continue;

        const hitRes = mob.applyPlayerHit({
          attackerAtk: this.playerAtk,
          skillMult,
          awakened: playerPose.awakened_secs > 0,
          comboCount: this.playerCombo,
          attackKdValue: playerHitbox.kdValue,
          reactionType: playerHitbox.reactionType,
          knockbackX: playerHitbox.knockbackX,
          knockbackY: playerHitbox.knockbackY,
          attackerIsRight: playerPose.is_right,
          attackerPos: playerPose.pos,
        });

        if (hitRes.applied) {
          mob.lastPlayerHitKey = hitKey;
          mob.playerHitCooldown = playerHitbox.isSpecial ? 0.11 : 0.16;
          this.playerCombo += 1;
          this.playerComboDecaySecs = 3.2;
          if (this.playerCombo > this.maxCombo) this.maxCombo = this.playerCombo;

          if (hitRes.killed) {
            this.totalKills += 1;
            if (playerHitbox.isSpecial) this.skillKills += 1;
            this.accumulatedExp += Math.max(85, mob.tpl.stats.exp_weight * mob.spawn.level * 18);
            this.spawnMobDrops(mob);
          }

          impacts.push({
            target: "mob",
            mobUid: mob.uid,
            mobNpcId: mob.tpl.npc_id,
            hitType: resolveHeroHitType(opts?.heroId, playerHitbox.isSpecial, playerHitbox.label),
            defenderHittedType: mob.tpl.stats.hitted_type || "HTD_MEAT",
            damage: hitRes.damage,
            isCrit: playerHitbox.isSpecial || this.playerCombo % 5 === 0,
            isSpecial: playerHitbox.isSpecial,
            pos: contact.impactPos,
            label: `${playerHitbox.label} [${contact.matchedTag}]`,
            killed: hitRes.killed,
          });
        }
      }
    }

    // 3. Mob Active Melee Hitboxes (`ATTACK_SPHERE*` + weapon `ATTACK_LINE_*`) -> Player Hurtbox
    if (allowMobTargeting && this.playerInvulnSecs <= 0 && !this.dungeonCleared) {
      for (const mob of this.mobs) {
        if (!mob.alive) continue;
        const winIdx = mob.getActiveAttackWindowIndex();
        const atk = mob.getCurrentAttackState();
        if (winIdx < 0 || !atk || atk.is_ranged) continue;
        if (!mob.canAttackWindowHitPlayer(winIdx)) continue;

        const contact = testMobAttackVsPlayerHurtbox(
          playerHurtbox,
          mob.getActiveAttackSpheres(),
          mob.getActiveAttackLines()
        );
        if (!contact.hit) continue;

        mob.markAttackWindowHitPlayer(winIdx);
        const baseAtk =
          atk.damage_type === "DT_MAGIC" ? mob.tpl.stats.atk_mag : mob.tpl.stats.atk_phys;
        const dmg = Math.max(
          80,
          Math.round(baseAtk * atk.damage_mult * 0.58 * this.mechanics.mobAtkMultiplier)
        );
        this.playerHp = Math.max(1, this.playerHp - dmg);
        this.damageTaken += dmg;
        this.playerInvulnSecs = 0.72;
        playerHitFlash = true;
        playerHitReaction = {
          kind: atk.reaction_type,
          dir_x: mob.isRight ? 1 : -1,
          vx: atk.back_speed_x,
          vy: atk.back_speed_y,
          stun_secs: atk.reaction_type === "knockdown" ? 0.55 : 0.32,
          kd_add: atk.force_down,
        };
        impacts.push({
          target: "player",
          mobUid: mob.uid,
          mobNpcId: mob.tpl.npc_id,
          hitType: atk.hit_type || "HT_DEFAULT",
          defenderHittedType: "HTD_MEAT",
          damage: dmg,
          isCrit: mob.isBoss,
          isSpecial: mob.isBoss,
          pos: contact.impactPos,
          label: `${mob.tpl.name} (${contact.matchedTag})`,
        });
        break;
      }
    }

    // 4. Ranged Mob Projectiles -> Player Hurtbox
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.ttlSecs -= safeDt;
      p.pos[0] += p.vel[0] * safeDt;
      p.pos[1] += p.vel[1] * safeDt;
      p.pos[2] += p.vel[2] * safeDt;
      if (p.ttlSecs <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }
      if (allowMobTargeting && this.playerInvulnSecs <= 0 && !this.dungeonCleared) {
        const contact = testObb25DVsSphere(playerHurtbox, {
          tag: "Projectile",
          center: p.pos,
          radius: p.radius,
        });
        if (contact.hit) {
          this.playerHp = Math.max(1, this.playerHp - p.damage);
          this.damageTaken += p.damage;
          this.playerInvulnSecs = 0.7;
          playerHitFlash = true;
          playerHitReaction = {
            kind: p.reactionType,
            dir_x: p.vel[0] >= 0 ? 1 : -1,
            vx: p.knockbackX,
            vy: p.knockbackY,
            stun_secs: 0.34,
            kd_add: 15,
          };
          impacts.push({
            target: "player",
            mobUid: p.sourceMobUid,
            hitType: p.hitType || "HT_ARROW_HIT",
            defenderHittedType: "HTD_MEAT",
            damage: p.damage,
            isCrit: false,
            isSpecial: false,
            pos: contact.impactPos,
            label: "Projectile",
          });
          this.projectiles.splice(i, 1);
        }
      }
    }

    // 5. Floor Drops Physics & Magnetic Pickup
    const pickedUpDrops: DungeonFloorDrop[] = [];
    for (const drop of this.drops) {
      if (drop.collected) continue;
      drop.ageSecs += safeDt;
      drop.velY = Math.max(-1200, drop.velY - 2200 * safeDt);
      drop.pos[1] = Math.max(playerPose.pos[1] + 24, drop.pos[1] + drop.velY * safeDt);
      const dist = Math.hypot(
        playerPose.pos[0] - drop.pos[0],
        playerPose.pos[1] + 60 - drop.pos[1],
        playerPose.pos[2] - drop.pos[2]
      );
      if (dist <= 240 && drop.ageSecs >= 0.25) {
        drop.collected = true;
        pickedUpDrops.push(drop);
        if (drop.kind === "ed") this.accumulatedEd += drop.amount;
        else if (drop.kind === "hp_orb") {
          this.playerHp = Math.min(this.playerMaxHp, this.playerHp + drop.amount);
        } else if (drop.kind === "item") {
          this.itemsLooted.push(drop.label);
        }
      }
    }

    // 6. Evaluate Sub-Stage Clear Conditions (`CLEAR_COND0..N`)
    // HARD INVARIANT: A boss chamber can NEVER clear while ANY boss mob is still alive!
    const sub = this.getCurrentSubStage();
    const anyBossAlive = this.mobs.some((m) => m.alive && m.isBoss);
    let pendingTransition: DungeonTickResult["pendingTransition"] = null;

    if (!this.subStageCleared && sub && !this.dungeonCleared && !anyBossAlive) {
      const conds = sub.clear_conds;
      if (conds.length === 0) {
        if (!this.mobs.some((m) => m.alive && m.active && m.tpl.is_combat_npc && !m.isGate && !m.isBox)) {
          this.subStageCleared = true;
        }
      } else {
        // Check if at least one declared condition is satisfiable against the live spawned mobs
        const anyCondSatisfiable = conds.some((c) => {
          if (c.condition_code === 3 || c.condition_code === 8) {
            return (
              c.target_npc_ids.length === 0 ||
              this.mobs.some((m) => c.target_npc_ids.includes(m.tpl.npc_id))
            );
          }
          if (c.condition_code === 1 || c.condition_code === 7 || c.condition_code === 2) {
            return (
              c.key_codes.length === 0 ||
              this.mobs.some((m) => c.key_codes.includes(m.spawn.key_code))
            );
          }
          return true;
        });

        if (!anyCondSatisfiable) {
          // Runtime defense-in-depth fallback: require all bosses & active combat mobs dead
          const allDead = !this.mobs.some(
            (m) => m.alive && (m.isBoss || (m.active && m.tpl.is_combat_npc && !m.isGate && !m.isBox))
          );
          if (allDead) {
            this.subStageCleared = true;
            this.matchedNextTarget = selectNextStageWeighted(
              conds[0].next_stages,
              this.stageIdx,
              this.runSeed + this.stageIdx * 31 + this.subStageIdx
            );
          }
        } else {
          for (const c of conds) {
            if (evaluateDungeonClearCond(c, this.mobs, this.subStageElapsedSecs, playerPose.line_index)) {
              this.subStageCleared = true;
              this.matchedClearCondCode = c.condition_code;
              this.matchedNextTarget = selectNextStageWeighted(
                c.next_stages,
                this.stageIdx,
                this.runSeed + this.stageIdx * 31 + this.subStageIdx
              );
              break;
            }
          }
        }
      }
    }

    // Resolve cleared stage/sub-stage transition
    const exitPortalPos = this.subStageCleared && !this.dungeonCleared ? this.getExitPortalPosition() : null;
    if (this.subStageCleared && !this.dungeonCleared) {
      // Second hard Boss-Alive lock: NEVER allow dungeon clear while any boss is alive
      if (anyBossAlive) {
        this.subStageCleared = false;
        this.transitionArmedSecs = 0;
      } else {
        this.transitionArmedSecs += safeDt;
        const nextTarget = this.resolveEffectiveNextTarget();

        if (nextTarget.clear_type === 4) {
          // CT_GAME: Dungeon Cleared! (Brief 0.9s dramatic finish pause before scorecard)
          if (this.transitionArmedSecs >= 0.9) {
            this.dungeonCleared = true;
            this.readiness = "cleared";
            this.clearedNodes.add(`${this.stageIdx}:${this.subStageIdx}`);
            this.scorecard = this.buildScorecard();
            pendingTransition = { kind: "dungeon_clear", scorecard: this.scorecard };
          }
        } else if (exitPortalPos) {
          const portalHorizDist = Math.hypot(
            playerPose.pos[0] - exitPortalPos[0],
            playerPose.pos[2] - exitPortalPos[2]
          );
          const portalVertDist = Math.abs(playerPose.pos[1] - exitPortalPos[1]);
          const inPortal = portalHorizDist <= 240 && portalVertDist <= 280;
          const portalLineCleared = this.matchedClearCondCode === 5;
          // Destroyed Gate room advances smoothly once player is right at the shattered Gate
          const clearedGateNearby = Boolean(
            this.gateAnchorPos &&
              this.transitionArmedSecs >= 0.75 &&
              portalHorizDist <= 380 &&
              portalVertDist <= 280
          );

          // Bulletproof `CT_SUB_STAGE` crossing detection across ALL 185 multi-sub-stage stages:
          // Stepping onto ANY segment in `end_line_set` OR `nextSub.main_line_set`, OR passing within
          // 320cm horizontally of any `end_line_set` segment immediately spawns the next sub-stage & its secondary boss!
          let crossedSubStageBoundary = false;
          if (nextTarget.clear_type === 0 && nextTarget.next_stage_idx === this.stageIdx && this.stageLineMap && sub) {
            const playerSeg = this.stageLineMap.segments.find((s) => s.line_num === playerPose.line_index);
            const nextSub = this.getCurrentStage().sub_stages.find(
              (s) => s.sub_stage_idx === nextTarget.next_sub_stage_idx
            );
            const playerSet = playerSeg?.line_set ?? -999;
            if (
              (sub.end_line_set >= 0 && playerSet === sub.end_line_set) ||
              (nextSub && nextSub.main_line_set >= 0 && playerSet === nextSub.main_line_set)
            ) {
              crossedSubStageBoundary = true;
            } else if (sub.end_line_set >= 0) {
              for (const seg of this.stageLineMap.segments) {
                if ((seg.line_set ?? 0) !== sub.end_line_set) continue;
                const mx = (seg.start[0] + seg.end[0]) * 0.5;
                const mz = (seg.start[2] + seg.end[2]) * 0.5;
                if (Math.hypot(playerPose.pos[0] - mx, playerPose.pos[2] - mz) <= 320) {
                  crossedSubStageBoundary = true;
                  break;
                }
              }
            }
          }

          if (inPortal || portalLineCleared || clearedGateNearby || crossedSubStageBoundary) {
            if (nextTarget.clear_type === 0 && nextTarget.next_stage_idx === this.stageIdx) {
              pendingTransition = {
                kind: "sub_stage",
                nextSubStageIdx: nextTarget.next_sub_stage_idx,
              };
            } else {
              this.clearedNodes.add(`${this.stageIdx}:${this.subStageIdx}`);
              pendingTransition = {
                kind: "stage",
                nextStageIdx: nextTarget.next_stage_idx,
                nextSubStageIdx: nextTarget.next_sub_stage_idx,
              };
            }
          }
        }
      }
    }

    const mobPoses = this.mobs.map((m) => m.getPose());
    const bossMob =
      mobPoses.find((m) => m.alive && m.isBoss) ??
      mobPoses.find((m) => m.alive && m.isSubBoss) ??
      null;

    return {
      mobs: mobPoses,
      projectiles: [...this.projectiles],
      drops: this.drops.filter((d) => !d.collected),
      bossMob,
      playerHp: this.playerHp,
      playerMaxHp: this.playerMaxHp,
      playerHitReaction,
      playerHitFlash,
      playerCombo: this.playerCombo,
      impacts,
      mobSoundCues,
      pickedUpDrops,
      subStageCleared: this.subStageCleared,
      goDirection: this.subStageCleared ? sub?.go_type ?? "right" : "none",
      activeCurtainLineIndices: this.subStageCleared
        ? []
        : (sub?.curtains ?? []).map((c) => c.line_index),
      exitPortalPos,
      pendingTransition,
      elapsedSecs: this.elapsedSecs,
      readiness: this.readiness,
      spawnGraceRemainingSecs: this.spawnGraceRemainingSecs,
      playerTargetable: allowMobTargeting,
      stageNotice,
      stageIdx: this.stageIdx,
      subStageIdx: this.subStageIdx,
      totalStages: this.dungeon.stages.length,
      clearedNodes: Array.from(this.clearedNodes),
      playerHitboxDebug: playerHitbox,
      playerHurtboxDebug: playerHurtbox,
    };
  }

  private resolveEffectiveNextTarget(): DungeonNextStageDef {
    if (this.matchedNextTarget) return this.matchedNextTarget;
    const st = this.getCurrentStage();
    const nextSub = st.sub_stages.find((s) => s.sub_stage_idx > this.subStageIdx);
    if (nextSub) {
      return {
        clear_type: 0,
        clear_type_name: "CT_SUB_STAGE",
        next_stage_idx: this.stageIdx,
        next_sub_stage_idx: nextSub.sub_stage_idx,
        rate: 100,
      };
    }
    const nextSt = this.dungeon.stages.find((s) => s.stage_idx > this.stageIdx);
    if (nextSt) {
      return {
        clear_type: 1,
        clear_type_name: "CT_STAGE",
        next_stage_idx: nextSt.stage_idx,
        next_sub_stage_idx: nextSt.sub_stages[0]?.sub_stage_idx ?? 0,
        rate: 100,
      };
    }
    return {
      clear_type: 4,
      clear_type_name: "CT_GAME",
      next_stage_idx: 0,
      next_sub_stage_idx: 0,
      rate: 100,
    };
  }
}

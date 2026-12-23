/**
 * Deterministic 2.5D LineMap Dungeon Mob, Boss, Gate, Box & Trap AI Engine (`dungeonMobBrain.ts`).
 *
 * Drives authentic KOG dungeon entities directly from extracted Lua `INIT_AI`, `INIT_PHYSIC`,
 * `ATTACK_TIME0..N`, `DISABLE_ATTACK_BOX`, and binary KSM `COLLISION_SPHERE*` / `ATTACK_SPHERE*` /
 * weapon `ATTACK_LINE_*` data:
 *   - Ground & flying mobs (patrol, target acquisition, chase/dash, jump-chase, melee & ranged attacks)
 *   - Bosses & Sub-bosses (multi-bar HP, super-armor telegraphs, knockback resistance)
 *   - Breakable Gates (`NCT_THING_GATE`), Treasure Boxes (`NCT_THING_BOX`), Houses (`NCT_THING_HOUSE`), Traps (`NCT_THING_TRAP`)
 *   - Zero DOM / Three.js dependencies (100% unit-testable in Node!)
 */
import type { HitReactionKind } from "../wasm/coreBridge.ts";
import {
  buildMobActiveAttackVolumes,
  buildMobHurtSpheres,
  resolveMobDamage,
} from "./dungeonHitbox.ts";
import type {
  DungeonLineSegment,
  DungeonMobTemplate,
  DungeonNpcSpawnDef,
  LiveDungeonMobPose,
  LiveMobBoneOverrides,
  MobAiState,
  MobAttackStateDef,
  WorldCapsuleVolume,
  WorldSphereVolume,
} from "./types.ts";

const GRAVITY = 4000;
const MAX_FALL_SPEED = 2000;
const STANDUP_INVULN_SECS = 0.8;

export interface MobTickProjectileSpawn {
  sourceMobUid: number;
  pos: [number, number, number];
  vel: [number, number, number];
  radius: number;
  damage: number;
  reactionType: HitReactionKind;
  knockbackX: number;
  knockbackY: number;
  hitType: string;
  ttlSecs: number;
  colorHex: number;
}

export class DungeonMobEntity {
  public readonly uid: number;
  public readonly spawn: DungeonNpcSpawnDef;
  public readonly tpl: DungeonMobTemplate;

  public pos: [number, number, number];
  public tangent: [number, number, number] = [1, 0, 0];
  public currentLineNum = -1;
  public isRight: boolean;
  public onGround = true;
  /** Signed velocity along the mob's current 2.5D rail tangent (`cm/s`), NEVER raw world X. */
  public velRail = 0;
  public velY = 0;
  private railFloorY: number;

  public hp: number;
  public maxHp: number;
  public alive = true;
  public active: boolean;
  public readonly isBoss: boolean;
  public readonly isSubBoss: boolean;
  public readonly isGate: boolean;
  public readonly isBox: boolean;
  public readonly isHouse: boolean;
  public readonly isTrap: boolean;
  public readonly isStationary: boolean;

  public aiState: MobAiState = "idle";
  public animClip = "Wait";
  public animLoop = true;
  public animTime = 0;
  public actionSeq = 1;
  public hitFlashSecs = 0;
  public kdGauge = 0;
  public superArmor = false;
  public invulnerableSecs = 0;

  private stateTimer = 0.35;
  private decisionCooldown = 0.35;
  private attackCooldowns = new Map<string, number>();
  private currentAttack: MobAttackStateDef | null = null;
  private attackDuration = 0.8;
  private attackHitSeqFired = new Set<number>();
  private firedSoundCueIndices = new Set<number>();
  private pendingAttackSoundCues: string[] = [];
  private rangedFiredForAction = false;
  private patrolOriginX: number;
  private patrolDir: -1 | 1 = 1;
  private flyHomeY: number;

  // Player-hit deduplication per attack window so multi-hit skills connect cleanly without 60fps double-hits
  public lastPlayerHitKey = "";
  public playerHitCooldown = 0;

  private hurtSpheres: WorldSphereVolume[] = [];
  private activeAttackSpheres: WorldSphereVolume[] = [];
  private activeAttackLines: WorldCapsuleVolume[] = [];
  private attackActiveNow = false;

  constructor(
    uid: number,
    spawn: DungeonNpcSpawnDef,
    tpl: DungeonMobTemplate,
    scaling?: { hpMult?: number; atkMult?: number; enhancedBossSuperArmor?: boolean }
  ) {
    this.uid = uid;
    this.spawn = spawn;
    this.tpl = tpl;

    this.pos = [spawn.pos[0], spawn.pos[1], spawn.pos[2]];
    this.railFloorY = spawn.pos[1];
    this.patrolOriginX = spawn.pos[0];
    this.flyHomeY = spawn.pos[1] + (tpl.ai.fly_unit ? 110 : 0);
    this.isRight = spawn.is_right;
    this.active = spawn.active;

    this.isBoss = spawn.boss_gauge || spawn.show_boss_name;
    this.isSubBoss = !this.isBoss && spawn.show_sub_boss_name;
    this.isGate = tpl.class_type === "NCT_THING_GATE";
    this.isBox = tpl.class_type === "NCT_THING_BOX";
    this.isHouse = tpl.class_type === "NCT_THING_HOUSE";
    this.isTrap = tpl.class_type === "NCT_THING_TRAP";
    this.isStationary = this.isGate || this.isBox || this.isHouse || this.isTrap;

    // Singular-difficulty HP scaling calibrated by its DungeonFactory handler
    const lvScale = 1 + Math.max(0, spawn.level - 1) * 0.045;
    const hpMult = Math.max(0.4, scaling?.hpMult ?? 1.0);
    const rawHp = Math.round(Math.max(300, tpl.stats.max_hp) * lvScale * hpMult);
    this.maxHp = this.isGate ? Math.min(rawHp, Math.max(900, Math.round(1200 * lvScale))) : rawHp;
    this.hp = this.maxHp;

    this.animClip = this.pickClip(["Wait", "Wait01", "Wait1", "Start"]);
    this.hurtSpheres = buildMobHurtSpheres(this.tpl, this.pos, this.tangent, this.isRight);
  }

  private pickClip(candidates: string[]): string {
    const keys = Object.keys(this.tpl.clips);
    if (keys.length === 0) return candidates[0] ?? "Wait";
    const lowerMap = new Map(keys.map((k) => [k.toLowerCase(), k]));
    for (const c of candidates) {
      const exact = lowerMap.get(c.toLowerCase());
      if (exact) return exact;
    }
    for (const c of candidates) {
      const prefix = c.toLowerCase();
      const found = keys.find((k) => k.toLowerCase().startsWith(prefix));
      if (found) return found;
    }
    return keys[0];
  }

  private clipDuration(clip: string, fallback = 0.72): number {
    return Math.max(0.28, this.tpl.clips[clip] ?? fallback);
  }

  private setState(next: MobAiState, clipCandidates: string[], loop: boolean, timer = 0.5): void {
    this.aiState = next;
    this.animClip = this.pickClip(clipCandidates);
    this.animLoop = loop;
    this.animTime = 0;
    this.actionSeq += 1;
    this.stateTimer = timer;
  }

  /** Applies damage & hit-reaction from a verified player hitbox intersection. */
  public applyPlayerHit(opts: {
    attackerAtk: number;
    skillMult: number;
    awakened: boolean;
    comboCount: number;
    attackKdValue: number;
    reactionType: HitReactionKind;
    knockbackX: number;
    knockbackY: number;
    attackerIsRight: boolean;
    attackerPos?: readonly [number, number, number];
  }): { applied: boolean; damage: number; killed: boolean } {
    if (!this.alive) return { applied: false, damage: 0, killed: false };

    const res = resolveMobDamage({
      attackerAtk: opts.attackerAtk,
      skillMult: opts.skillMult,
      awakened: opts.awakened,
      comboCount: opts.comboCount,
      defenderDef: this.tpl.stats.def_phys,
      defenderDefenceRate: this.tpl.stats.defence_rate,
      defenderSuperArmor: this.superArmor || this.isStationary,
      defenderInvulnerable: this.invulnerableSecs > 0,
      defenderFallDown: this.tpl.stats.fall_down && !this.isStationary,
      currentKdGauge: this.kdGauge,
      attackKdValue: opts.attackKdValue,
      requestedReaction: opts.reactionType,
    });

    if (!res.applied) return { applied: false, damage: 0, killed: false };

    this.hp = Math.max(0, this.hp - res.damage);
    this.hitFlashSecs = 0.16;
    this.kdGauge = res.newKdGauge;

    // Resolve knockback push direction strictly along THIS mob's local 2.5D rail tangent
    // (away from attackerPos when known), preventing reversed-rail/spiral sign inversions!
    let pushDir: 1 | -1 = opts.attackerIsRight ? 1 : -1;
    let faceDir: boolean | null = null;
    if (opts.attackerPos) {
      const alongDot =
        (opts.attackerPos[0] - this.pos[0]) * this.tangent[0] +
        (opts.attackerPos[2] - this.pos[2]) * this.tangent[2];
      if (Math.abs(alongDot) > 14) {
        pushDir = alongDot > 0 ? -1 : 1;
        faceDir = alongDot > 0;
      }
    }

    if (this.hp <= 0) {
      this.alive = false;
      this.superArmor = false;
      this.currentAttack = null;
      this.attackActiveNow = false;
      this.activeAttackSpheres = [];
      this.activeAttackLines = [];
      if (!this.isStationary) {
        this.velRail = pushDir * 210;
        this.velY = this.onGround ? 300 : Math.max(this.velY, 220);
        this.onGround = false;
      } else {
        this.velRail = 0;
        this.velY = 0;
      }
      this.setState(
        "dead",
        [
          "Die",
          "Dying",
          "DyingFront",
          "DyingLandFront",
          "DyingBack",
          "Break",
          "Open",
          "DamageDownFront",
          "DamageDownBack",
          "DamageAirDownLanding",
          "DamageAirDown",
          "DamageBigFront",
          "DamageBig",
          "DamageSmall",
          "Damage",
        ],
        false,
        1.35
      );
      return { applied: true, damage: res.damage, killed: true };
    }

    if (res.appliedHitstun) {
      this.currentAttack = null;
      this.attackActiveNow = false;
      this.superArmor = false;
      if (faceDir !== null) {
        this.isRight = faceDir;
      }

      if (res.triggeredKnockdown) {
        this.velRail = pushDir * Math.min(460, Math.max(240, opts.knockbackX * 0.56));
        this.velY = Math.min(720, Math.max(480, opts.knockbackY * 0.56));
        this.onGround = false;
        this.setState(
          "knockdown",
          ["DamageDownFront", "DamageDownBack", "DamageAirDown", "DamageBigFront", "DamageBig"],
          false,
          0.95
        );
      } else if (res.effectiveReaction === "launch") {
        this.velRail = pushDir * Math.min(320, Math.max(130, opts.knockbackX * 0.36));
        this.velY = Math.min(920, Math.max(720, opts.knockbackY * 0.68));
        this.onGround = false;
        this.setState(
          "launch",
          ["DamageAirUp", "DamageAirSmall", "DamageAir", "DamageBigFront", "DamageSmall"],
          false,
          0.7
        );
      } else if (!this.onGround && !this.tpl.ai.fly_unit) {
        // Air-Juggle Preservation: hitting an already-airborne mob keeps it in smooth ballistic
        // launch physics instead of switching to grounded hitstun & snapping Y to the floor!
        this.velRail = pushDir * Math.min(240, Math.max(95, opts.knockbackX * 0.3));
        this.velY = Math.max(this.velY, 340);
        this.setState(
          "launch",
          ["DamageAirSmall", "DamageAirUp", "DamageAir", "DamageBigFront", "DamageSmall"],
          false,
          0.6
        );
      } else {
        this.velRail = pushDir * Math.min(220, Math.max(70, opts.knockbackX * 0.26));
        this.setState(
          "hitstun",
          res.effectiveReaction === "heavy"
            ? ["DamageBigFront", "DamageBig", "DamageSmallFront", "DamageSmall", "Damage"]
            : ["DamageSmallFront", "DamageSmall", "Damage", "DamageBig"],
          false,
          res.effectiveReaction === "heavy" ? 0.42 : 0.32
        );
      }
    }

    return { applied: true, damage: res.damage, killed: false };
  }

  /** Checks if an active mob attack window has NOT yet struck the player for this swing. */
  public canAttackWindowHitPlayer(windowIndex: number): boolean {
    return !this.attackHitSeqFired.has(windowIndex);
  }

  public markAttackWindowHitPlayer(windowIndex: number): void {
    this.attackHitSeqFired.add(windowIndex);
  }

  public getCurrentAttackState(): MobAttackStateDef | null {
    return this.currentAttack;
  }

  public getActiveAttackWindowIndex(): number {
    if (!this.currentAttack || this.aiState !== "attack") return -1;
    for (let i = 0; i < this.currentAttack.attack_windows.length; i++) {
      const [t0, t1] = this.currentAttack.attack_windows[i];
      if (this.animTime >= t0 && this.animTime <= t1) return i;
    }
    return -1;
  }

  private isMobWalkableSegment(s: DungeonLineSegment): boolean {
    return (
      s.line_type === 0 ||
      s.line_type === 2 ||
      s.line_type === 4 ||
      s.line_type === 5 ||
      s.line_type === 7 ||
      s.line_type === 8
    );
  }

  private segmentForwardSign(s: DungeonLineSegment): 1 | -1 {
    if (s.before_line >= 0 || s.next_line >= 0) return 1;
    const dx = s.end[0] - s.start[0];
    const dz = s.end[2] - s.start[2];
    return dx < -10 && Math.abs(dx) > Math.abs(dz) * 1.5 ? -1 : 1;
  }

  private segmentForwardTangent(s: DungeonLineSegment): [number, number, number] {
    const dx = s.end[0] - s.start[0];
    const dz = s.end[2] - s.start[2];
    const len = Math.hypot(dx, dz) || 1;
    const sign = this.segmentForwardSign(s);
    return [(dx / len) * sign, 0, (dz / len) * sign];
  }

  /** Binds `currentLineNum` once in 3D (strictly preferring segments near mob's spawn height & Z). */
  private ensureBoundSegment(segments: readonly DungeonLineSegment[]): DungeonLineSegment | null {
    if (this.currentLineNum >= 0) {
      const existing = segments.find(
        (s) => s.line_num === this.currentLineNum && this.isMobWalkableSegment(s)
      );
      if (existing) return existing;
    }
    let best: DungeonLineSegment | null = null;
    let bestScore = Infinity;
    for (const s of segments) {
      if (!this.isMobWalkableSegment(s)) continue;
      const dx = s.end[0] - s.start[0];
      const dy = s.end[1] - s.start[1];
      const dz = s.end[2] - s.start[2];
      const lenSq = dx * dx + dz * dz;
      const t =
        lenSq > 1e-4
          ? Math.max(0, Math.min(1, ((this.pos[0] - s.start[0]) * dx + (this.pos[2] - s.start[2]) * dz) / lenSq))
          : 0;
      const px = s.start[0] + dx * t;
      const py = s.start[1] + dy * t;
      const pz = s.start[2] + dz * t;
      const xzSq = (this.pos[0] - px) ** 2 + (this.pos[2] - pz) ** 2;
      const vertPen = (this.pos[1] - py) ** 2 * 6.25;
      const score = xzSq + vertPen;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (best) {
      this.currentLineNum = best.line_num;
      this.tangent = this.segmentForwardTangent(best);
    }
    return best;
  }

  /**
   * Rail-Locked 2.5D Mob Stepper (mirrors Rust `step_grounded_rail`):
   * Advances smoothly along `currentLineNum` -> `before_line`/`next_line`/forward touching seam,
   * clamping cleanly at walls & bounds so hitstun/launch/knockback can NEVER teleport a mob
   * onto an upper platform, another Z corridor, or an opposite spiral arm!
   */
  private stepAlongRail(
    segments: readonly DungeonLineSegment[],
    signedDs: number,
    bounds: { minX: number; maxX: number; landHeight: number },
    syncYToFloor: boolean
  ): { floorY: number; hitWall: boolean } {
    const boundSeg = this.ensureBoundSegment(segments);
    if (!boundSeg) return { floorY: this.railFloorY, hitWall: false };
    let seg: DungeonLineSegment = boundSeg;

    const segDx = seg.end[0] - seg.start[0];
    const segDz = seg.end[2] - seg.start[2];
    const segLenSq = segDx * segDx + segDz * segDz;
    let t =
      segLenSq > 1e-4
        ? Math.max(0, Math.min(1, ((this.pos[0] - seg.start[0]) * segDx + (this.pos[2] - seg.start[2]) * segDz) / segLenSq))
        : 0;
    let rem = signedDs * this.segmentForwardSign(seg);
    let hitWall = false;

    for (let hop = 0; hop < 4; hop++) {
      const dx = seg.end[0] - seg.start[0];
      const dy = seg.end[1] - seg.start[1];
      const dz = seg.end[2] - seg.start[2];
      const len = Math.max(1, Math.hypot(dx, dz));
      const tNext = t + rem / len;

      if (tNext >= 0 && tNext <= 1) {
        const nx = seg.start[0] + dx * tNext;
        const ny = seg.start[1] + dy * tNext;
        const nz = seg.start[2] + dz * tNext;
        // Clamp softly inside sub-stage bounds if moving outward past room curtain
        if (nx < bounds.minX && rem * dx < 0) {
          hitWall = true;
          break;
        }
        if (nx > bounds.maxX && rem * dx > 0) {
          hitWall = true;
          break;
        }
        this.pos[0] = nx;
        this.pos[2] = nz;
        this.railFloorY = ny;
        if (syncYToFloor) this.pos[1] = ny;
        this.currentLineNum = seg.line_num;
        this.tangent = this.segmentForwardTangent(seg);
        return { floorY: ny, hitWall: false };
      }

      const crossedEnd = tNext > 1;
      const edge = crossedEnd ? seg.end : seg.start;
      const excess = crossedEnd ? (tNext - 1) * len : -tNext * len;
      const linkedId = crossedEnd ? seg.next_line : seg.before_line;

      if (linkedId === -2) {
        this.pos[0] = edge[0];
        this.pos[2] = edge[2];
        this.railFloorY = edge[1];
        if (syncYToFloor) this.pos[1] = edge[1];
        this.currentLineNum = seg.line_num;
        this.tangent = this.segmentForwardTangent(seg);
        return { floorY: edge[1], hitWall: true };
      }

      let nextSeg: DungeonLineSegment | null = null;
      let enterStart = true;

      if (linkedId >= 0) {
        const cand = segments.find(
          (s) => s.line_num === linkedId && s.line_num !== seg!.line_num && this.isMobWalkableSegment(s)
        );
        if (cand) {
          const ds = Math.hypot(edge[0] - cand.start[0], edge[1] - cand.start[1], edge[2] - cand.start[2]);
          const de = Math.hypot(edge[0] - cand.end[0], edge[1] - cand.end[1], edge[2] - cand.end[2]);
          if (Math.min(ds, de) <= 160) {
            nextSeg = cand;
            enterStart = ds <= de;
          }
        }
      }

      if (!nextSeg) {
        // Forward-only touching seam continuation (rejects duplicate overlapping rails!)
        const outX = (crossedEnd ? dx : -dx) / len;
        const outZ = (crossedEnd ? dz : -dz) / len;
        let bestD = 48;
        for (const cand of segments) {
          if (cand.line_num === seg.line_num || !this.isMobWalkableSegment(cand)) continue;
          const ds = Math.hypot(edge[0] - cand.start[0], edge[1] - cand.start[1], edge[2] - cand.start[2]);
          const de = Math.hypot(edge[0] - cand.end[0], edge[1] - cand.end[1], edge[2] - cand.end[2]);
          const es = ds <= de;
          const d = es ? ds : de;
          if (d > bestD) continue;
          const cdx = cand.end[0] - cand.start[0];
          const cdz = cand.end[2] - cand.start[2];
          const clen = Math.hypot(cdx, cdz) || 1;
          const inX = (es ? cdx : -cdx) / clen;
          const inZ = (es ? cdz : -cdz) / clen;
          if (inX * outX + inZ * outZ <= 0.15) continue;
          bestD = d;
          nextSeg = cand;
          enterStart = es;
        }
      }

      if (nextSeg) {
        seg = nextSeg;
        t = enterStart ? 0 : 1;
        rem = enterStart ? excess : -excess;
        continue;
      }

      // Reached edge of segment with no linked continuation -> clamp cleanly at edge (NEVER teleport!)
      this.pos[0] = edge[0];
      this.pos[2] = edge[2];
      this.railFloorY = edge[1];
      if (syncYToFloor) this.pos[1] = edge[1];
      this.currentLineNum = seg.line_num;
      this.tangent = this.segmentForwardTangent(seg);
      return { floorY: edge[1], hitWall: true };
    }

    const curDx = seg.end[0] - seg.start[0];
    const curDy = seg.end[1] - seg.start[1];
    const curDz = seg.end[2] - seg.start[2];
    const fy = seg.start[1] + curDy * t;
    this.pos[0] = seg.start[0] + curDx * t;
    this.pos[2] = seg.start[2] + curDz * t;
    this.railFloorY = fy;
    if (syncYToFloor) this.pos[1] = fy;
    this.currentLineNum = seg.line_num;
    this.tangent = this.segmentForwardTangent(seg);
    return { floorY: fy, hitWall };
  }

  /** Advances mob AI, 2.5D LineMap physics, attack windows & bone-locked hitboxes by `dt` seconds. */
  public tick(
    dt: number,
    playerPos: readonly [number, number, number],
    segments: readonly DungeonLineSegment[],
    bounds: { minX: number; maxX: number; landHeight: number },
    liveBones?: LiveMobBoneOverrides | null,
    opts?: { allowTargeting?: boolean }
  ): MobTickProjectileSpawn | null {
    const allowTargeting = opts?.allowTargeting ?? true;
    this.animTime += dt;
    if (this.hitFlashSecs > 0) this.hitFlashSecs = Math.max(0, this.hitFlashSecs - dt);
    if (this.invulnerableSecs > 0) this.invulnerableSecs = Math.max(0, this.invulnerableSecs - dt);
    if (this.playerHitCooldown > 0) this.playerHitCooldown = Math.max(0, this.playerHitCooldown - dt);
    for (const [k, cd] of this.attackCooldowns) {
      if (cd > 0) this.attackCooldowns.set(k, Math.max(0, cd - dt));
    }

    let spawnedProjectile: MobTickProjectileSpawn | null = null;
    this.attackActiveNow = false;
    this.activeAttackSpheres = [];
    this.activeAttackLines = [];

    if (!this.alive) {
      if (!this.isStationary && !this.onGround) {
        this.velY = Math.max(-MAX_FALL_SPEED, this.velY - GRAVITY * dt);
        const step = this.stepAlongRail(segments, this.velRail * dt, bounds, false);
        if (step.hitWall) this.velRail = 0;
        this.pos[1] += this.velY * dt;
        if (this.pos[1] <= step.floorY && this.velY <= 0) {
          this.pos[1] = step.floorY;
          this.velRail = 0;
          this.velY = 0;
          this.onGround = true;
        }
      }
      this.hurtSpheres = [];
      return null;
    }

    // Hard Loading / Spawn-Grace Anti-Targeting Lock: mobs remain strictly idle,
    // NEVER acquire player aggro, NEVER attack, and NEVER spawn projectiles while loading!
    if (!allowTargeting) {
      this.currentAttack = null;
      this.superArmor = false;
      if (this.aiState !== "idle") {
        this.setState("idle", ["Wait", "Wait01", "Start"], true, 0.25);
      }
      this.stepAlongRail(segments, 0, bounds, !this.tpl.ai.fly_unit);
      this.hurtSpheres = buildMobHurtSpheres(this.tpl, this.pos, this.tangent, this.isRight, liveBones);
      return null;
    }

    // Stationary objects (Gates, Boxes, Houses, Traps)
    if (this.isStationary) {
      if (this.isTrap && this.tpl.attack_states.length > 0) {
        this.stateTimer -= dt;
        if (this.stateTimer <= 0) {
          const atk = this.tpl.attack_states[0];
          this.currentAttack = atk;
          this.attackActiveNow = true;
          this.attackHitSeqFired.clear();
          const vols = buildMobActiveAttackVolumes(this.tpl, atk, this.pos, this.tangent, this.isRight, liveBones);
          this.activeAttackSpheres = vols.spheres;
          this.activeAttackLines = vols.capsules;
          this.stateTimer = 1.6;
        }
      }
      this.hurtSpheres = buildMobHurtSpheres(this.tpl, this.pos, this.tangent, this.isRight, liveBones);
      return null;
    }

    // Active combat AI & reaction state machine (100% rail-locked — ZERO hit teleportation!)
    let desiredRailDs = 0;
    if (this.aiState === "hitstun") {
      this.stateTimer -= dt;
      desiredRailDs = this.velRail * dt;
      this.velRail *= Math.max(0, 1 - dt * 8);
      if (this.stateTimer <= 0) {
        this.velRail = 0;
        this.setState("idle", ["Wait", "Wait01"], true, 0.2);
      }
    } else if (this.aiState === "launch" || this.aiState === "knockdown") {
      this.velY = Math.max(-MAX_FALL_SPEED, this.velY - GRAVITY * dt);
      const step = this.stepAlongRail(segments, this.velRail * dt, bounds, false);
      if (step.hitWall) this.velRail = 0;
      else this.velRail *= Math.max(0, 1 - dt * 2.5);
      this.pos[1] += this.velY * dt;
      if (this.pos[1] <= step.floorY && this.velY <= 0) {
        this.pos[1] = step.floorY;
        this.velRail = 0;
        this.velY = 0;
        this.onGround = true;
        if (this.aiState === "knockdown") {
          this.invulnerableSecs = STANDUP_INVULN_SECS;
          this.setState("standup", ["StandUpFront", "StandUp", "Wait"], false, 0.55);
        } else {
          this.setState("idle", ["Wait", "Wait01"], true, 0.25);
        }
      }
    } else if (this.aiState === "standup") {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.setState("idle", ["Wait", "Wait01"], true, 0.2);
      }
    } else if (this.aiState === "attack" && this.currentAttack) {
      const atk = this.currentAttack;
      this.superArmor = atk.super_armor || this.isBoss;
      // Fire authentic KOG `SOUND_PLAY0..N` cues at their exact animation timestamps
      const cues = atk.sound_cues;
      if (cues && cues.length > 0) {
        for (let i = 0; i < cues.length; i++) {
          if (this.firedSoundCueIndices.has(i)) continue;
          const [tCue, filename] = cues[i];
          if (this.animTime >= tCue) {
            this.firedSoundCueIndices.add(i);
            if (filename) this.pendingAttackSoundCues.push(filename);
          }
        }
      }
      const winIdx = this.getActiveAttackWindowIndex();
      if (winIdx >= 0) {
        if (atk.is_ranged) {
          if (!this.rangedFiredForAction) {
            this.rangedFiredForAction = true;
            const dir = this.isRight ? 1 : -1;
            const baseAtk =
              atk.damage_type === "DT_MAGIC" ? this.tpl.stats.atk_mag : this.tpl.stats.atk_phys;
            const dmg = Math.max(95, Math.round(baseAtk * atk.damage_mult * 0.72));
            spawnedProjectile = {
              sourceMobUid: this.uid,
              pos: [
                this.pos[0] + this.tangent[0] * dir * 65,
                this.pos[1] + Math.max(65, this.tpl.unit_height * 0.55),
                this.pos[2] + this.tangent[2] * dir * 65,
              ],
              vel: [this.tangent[0] * dir * 780, 0, this.tangent[2] * dir * 780],
              radius: 42,
              damage: dmg,
              reactionType: atk.reaction_type,
              knockbackX: atk.back_speed_x,
              knockbackY: atk.back_speed_y,
              hitType: atk.hit_type,
              ttlSecs: 2.2,
              colorHex: atk.damage_type === "DT_MAGIC" ? 0xa855f7 : 0xf97316,
            };
          }
        } else {
          this.attackActiveNow = true;
          const vols = buildMobActiveAttackVolumes(this.tpl, atk, this.pos, this.tangent, this.isRight, liveBones);
          this.activeAttackSpheres = vols.spheres;
          this.activeAttackLines = vols.capsules;
        }
      }

      if (this.animTime >= this.attackDuration) {
        this.currentAttack = null;
        this.superArmor = false;
        this.decisionCooldown = this.isBoss ? 0.45 : 0.75;
        this.setState("idle", ["Wait", "Wait01"], true, 0.35);
      }
    } else {
      // Neutral AI: target acquisition, pursuit, patrol, and attack selection from KOG `INIT_AI`
      const dx = playerPos[0] - this.pos[0];
      const dy = playerPos[1] - this.pos[1];
      const dz = playerPos[2] - this.pos[2];
      const dist = Math.hypot(dx, dy, dz);
      const horizDist = Math.hypot(dx, dz);

      this.decisionCooldown -= dt;

      const aggroRange = Math.max(this.tpl.ai.target_range, this.isBoss ? 2200 : 1200);
      if (dist <= aggroRange) {
        // Project player offset onto the local 2.5D rail tangent so curved/spiral/Z-axis stages work!
        const alongDot = dx * this.tangent[0] + dz * this.tangent[2];
        if (Math.abs(alongDot) > 16) {
          this.isRight = alongDot >= 0;
        }

        // Try selecting an off-cooldown attack whose authentic KOG trigger_range covers the player
        let pickedAttack: MobAttackStateDef | null = null;
        if (this.decisionCooldown <= 0 && this.tpl.attack_states.length > 0) {
          for (const atk of this.tpl.attack_states) {
            const cd = this.attackCooldowns.get(atk.state_name) ?? 0;
            if (cd > 0) continue;
            const effRange = Math.max(125, atk.trigger_range * 0.75);
            if (horizDist <= effRange && Math.abs(dy) <= (atk.is_ranged ? 220 : 175)) {
              pickedAttack = atk;
              break;
            }
          }
        }

        if (pickedAttack) {
          this.currentAttack = pickedAttack;
          this.attackHitSeqFired.clear();
          this.firedSoundCueIndices.clear();
          this.rangedFiredForAction = false;
          const dur = this.clipDuration(pickedAttack.anim_name, 0.85);
          const lastWinEnd =
            pickedAttack.attack_windows.length > 0
              ? pickedAttack.attack_windows[pickedAttack.attack_windows.length - 1][1]
              : 0.65;
          this.attackDuration = Math.max(dur, lastWinEnd + 0.16);
          this.attackCooldowns.set(pickedAttack.state_name, Math.max(1.1, pickedAttack.cooldown));
          this.setState("attack", [pickedAttack.anim_name, "Attack", "Combo1"], false, this.attackDuration);
        } else if (horizDist > Math.max(95, this.tpl.ai.dest_gap * 0.85)) {
          // Chase player strictly along the local 2.5D stage rail!
          const dir = alongDot >= 0 ? 1 : -1;
          const useRun = horizDist > 360;
          const spd = Math.max(
            180,
            Math.min(720, (useRun ? this.tpl.physics.run_speed : this.tpl.physics.walk_speed) * 0.82)
          );
          desiredRailDs = dir * spd * dt;
          if (this.aiState !== "chase") {
            this.setState("chase", useRun ? ["Dash", "Run", "Walk"] : ["Walk", "Dash"], true, 0.5);
          }
        } else {
          if (this.aiState !== "idle") {
            this.setState("idle", ["Wait", "Wait01"], true, 0.3);
          }
        }
      } else {
        // Gentle patrol around spawn origin strictly along the 2.5D rail
        const patRange = Math.max(120, Math.min(420, this.tpl.ai.patrol_range));
        const spd = Math.max(120, this.tpl.physics.walk_speed * 0.45);
        desiredRailDs = this.patrolDir * spd * dt;
        this.isRight = this.patrolDir > 0;
        if (this.pos[0] > this.patrolOriginX + patRange) this.patrolDir = -1;
        if (this.pos[0] < this.patrolOriginX - patRange) this.patrolDir = 1;
        if (this.aiState !== "patrol") {
          this.setState("patrol", ["Walk", "Wait"], true, 1.0);
        }
      }
    }

    // Ground & LineMap rail stepping (or hover altitude for flying bats/bees/harpies)
    if (this.aiState !== "launch" && this.aiState !== "knockdown") {
      const canSnapFloor = !this.tpl.ai.fly_unit && this.onGround;
      const step = this.stepAlongRail(segments, desiredRailDs, bounds, canSnapFloor);
      if (step.hitWall && this.aiState === "patrol") {
        this.patrolDir = this.patrolDir > 0 ? -1 : 1;
      }
      if (this.tpl.ai.fly_unit) {
        const targetY = Math.max(step.floorY + 85, this.flyHomeY);
        this.pos[1] += (targetY - this.pos[1]) * Math.min(1, dt * 4);
        this.onGround = false;
      } else if (!this.onGround) {
        this.velY = Math.max(-MAX_FALL_SPEED, this.velY - GRAVITY * dt);
        this.pos[1] += this.velY * dt;
        if (this.pos[1] <= step.floorY && this.velY <= 0) {
          this.pos[1] = step.floorY;
          this.velY = 0;
          this.onGround = true;
        }
      } else {
        this.onGround = true;
      }
    }

    // Refresh hurtbox spheres (live Three.js bone positions if mounted, else exact KSM rest offsets)
    this.hurtSpheres = buildMobHurtSpheres(this.tpl, this.pos, this.tangent, this.isRight, liveBones);
    return spawnedProjectile;
  }

  public drainPendingAttackSoundCues(): string[] {
    if (this.pendingAttackSoundCues.length === 0) return [];
    const out = this.pendingAttackSoundCues;
    this.pendingAttackSoundCues = [];
    return out;
  }

  public getHurtSpheres(): readonly WorldSphereVolume[] {
    return this.hurtSpheres;
  }

  public getActiveAttackSpheres(): readonly WorldSphereVolume[] {
    return this.activeAttackSpheres;
  }

  public getActiveAttackLines(): readonly WorldCapsuleVolume[] {
    return this.activeAttackLines;
  }

  public getPose(): LiveDungeonMobPose {
    return {
      uid: this.uid,
      npcId: this.tpl.npc_id,
      name: this.tpl.name,
      classType: this.tpl.class_type,
      level: this.spawn.level,
      pos: [this.pos[0], this.pos[1], this.pos[2]],
      tangent: [this.tangent[0], this.tangent[1], this.tangent[2]],
      isRight: this.isRight,
      onGround: this.onGround,
      aiState: this.aiState,
      animClip: this.animClip,
      animLoop: this.animLoop,
      animTime: this.animTime,
      actionSeq: this.actionSeq,
      hp: this.hp,
      maxHp: this.maxHp,
      alive: this.alive,
      active: this.active,
      isBoss: this.isBoss,
      isSubBoss: this.isSubBoss,
      bossHpLines: this.spawn.boss_hp_lines,
      showGage: this.spawn.show_gage,
      keyCode: this.spawn.key_code,
      superArmor: this.superArmor,
      invulnerable: this.invulnerableSecs > 0,
      hitFlashSecs: this.hitFlashSecs,
      kdGauge: this.kdGauge,
      unitScale: this.tpl.unit_scale,
      unitWidth: this.tpl.unit_width,
      unitHeight: this.tpl.unit_height,
      glbPath: this.tpl.glb_path,
      attackActive: this.attackActiveNow,
      hurtSpheres: this.hurtSpheres,
      activeAttackSpheres: this.activeAttackSpheres,
      activeAttackLines: this.activeAttackLines,
    };
  }
}

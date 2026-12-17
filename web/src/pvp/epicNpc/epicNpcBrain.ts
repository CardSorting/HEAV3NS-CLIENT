/**
 * Pure, Deterministic 2.5D LineMap Epic NPC Combat Brain & Two-Way Hitbox/Hurtbox Clash Engine.
 *
 * Drives authentic Elsword Epic PvP Hero NPCs (`Low`, `Edan`, `Lime`, `Penensio`) along
 * any stage's real 2.5D LineMap rail with:
 *   - Spatial pursuit (Walk / Dash / Platform Dash-Jump), spacing footsies, and rail clamping
 *   - Multi-hit Z/X melee chains + MP-gated signature Special Actives
 *   - Exact full-window 2.5D Hitbox vs Hurtbox collision in BOTH directions (zero 1-frame drop!)
 *   - Hitstun, knockback, KD i-frames, multi-hit Special Active cadence, KO/Respawn & Settlement
 *   - Zero DOM / Three.js dependencies (100% unit-testable in Node!)
 */
import type { LineSegmentInput, PlayerPose } from "../../wasm/coreBridge.ts";
import {
  buildFighterHurtbox,
  buildForwardHitbox,
  buildPlayerActiveHitbox,
  testHitboxVsHurtbox,
  type AttackHitboxSpec,
} from "../combatHitbox.ts";
import type {
  EpicNpcAiState,
  EpicNpcEntry,
  EpicNpcPose,
  EpicNpcSignatureSkill,
  PvpClashTickResult,
} from "./types.ts";

const GRAVITY = 4200; // cm/s^2 matching KOG INIT_PHYSIC
const MAX_MP = 300;
const PLAYER_DEFAULT_MAX_HP = 11250;
const MIN_FIGHTER_SEPARATION_CM = 82; // Authentic 2.5D body pushbox prevents overlap/sliding through!

interface GroundProjection {
  y: number;
  z: number;
  lineIndex: number;
  tangent: [number, number, number];
}

export class EpicNpcBrain {
  public readonly spec: EpicNpcEntry;
  private readonly segments: LineSegmentInput[];
  private readonly walkable: LineSegmentInput[];
  private readonly minX: number;
  private readonly maxX: number;
  private readonly spawnPos: [number, number, number];
  private readonly landHeight: number;
  private readonly winKills: number;

  private pos: [number, number, number];
  private velY = 0;
  private velX = 0;
  private tangent: [number, number, number] = [1, 0, 0];
  private lineIndex = 0;
  private onGround = true;
  private isRight = false;

  private aiState: EpicNpcAiState = "intro";
  private stateTimer = 0.85;
  private animClip = "Start";
  private animLoop = false;
  private animTime = 0;
  private actionSeq = 1;

  private hp: number;
  private maxHp: number;
  private mp = 120;
  private playerHp: number;
  private playerMaxHp: number;
  private playerInvulnSecs = 0;
  private playerHitFlashSecs = 0;
  private playerHitstunSecs = 0;
  private playerHitstunClip: string | null = null;
  private playerHitSeq = 0;
  private playerHitComboTaken = 0;
  private hitstopSecs = 0;

  private hitFlashSecs = 0;
  private invulnerableSecs = 0.85;
  private hitComboTaken = 0;

  // Epic NPC active swing/skill hitbox window
  private attackHitCount = 0;
  private attackMaxHits = 1;
  private attackHitStart = 0.14;
  private attackHitEnd = 0.42;
  private attackNextHitAt = 0.14;
  private currentAttackDamage = 360;
  private currentAttackRange = 115;
  private currentAttackOffset = 92;

  private activeSkill: EpicNpcSignatureSkill | null = null;
  private skillCastSeq = 0;
  private comboStage = 0;
  private decisionCooldown = 0.25;
  private skillCooldown = 3.5;

  // Player -> Epic NPC per-action hit tracking (full active window, multi-hit for Special Actives!)
  private lastPlayerActionSeq = -1;
  private playerActionHitsLanded = 0;
  private playerHitCooldown = 0;

  public redScore = 0;
  public blueScore = 0;
  public matchWinner: "red" | "blue" | null = null;

  constructor(opts: {
    spec: EpicNpcEntry;
    segments: LineSegmentInput[];
    spawnPos: [number, number, number];
    landHeight: number;
    winKills?: number;
    playerMaxHp?: number;
  }) {
    this.spec = opts.spec;
    this.segments = opts.segments;
    this.walkable = opts.segments.filter((s) => s.line_type === 0);
    const pool = this.walkable.length > 0 ? this.walkable : opts.segments;

    let minX = Infinity;
    let maxX = -Infinity;
    for (const s of pool) {
      minX = Math.min(minX, s.start[0], s.end[0]);
      maxX = Math.max(maxX, s.start[0], s.end[0]);
    }
    this.minX = Number.isFinite(minX) ? minX + 40 : -1500;
    this.maxX = Number.isFinite(maxX) ? maxX - 40 : 1500;
    this.spawnPos = [...opts.spawnPos];
    this.landHeight = opts.landHeight;
    this.winKills = Math.max(1, opts.winKills ?? 3);

    this.maxHp = opts.spec.max_hp;
    this.hp = this.maxHp;
    this.playerMaxHp = opts.playerMaxHp ?? PLAYER_DEFAULT_MAX_HP;
    this.playerHp = this.playerMaxHp;

    this.pos = [...this.spawnPos];
    const ground = this.projectToRail(this.pos[0], this.pos[1]);
    if (ground) {
      this.pos[1] = ground.y;
      this.pos[2] = ground.z;
      this.lineIndex = ground.lineIndex;
      this.tangent = ground.tangent;
    }
    this.animClip = this.pickClip(["Start", "Wait"]);
    this.animLoop = this.animClip === "Wait";
  }

  private pickClip(candidates: string[]): string {
    for (const c of candidates) {
      if (this.spec.clips[c] !== undefined) return c;
    }
    return "Wait";
  }

  private clipDuration(clip: string, fallback = 0.65): number {
    return Math.max(0.25, this.spec.clips[clip] ?? fallback);
  }

  private projectToRail(x: number, refY: number): GroundProjection | null {
    const pool = this.walkable.length > 0 ? this.walkable : this.segments;
    let best: GroundProjection | null = null;
    let bestScore = Infinity;

    for (const s of pool) {
      const sx = s.start[0];
      const ex = s.end[0];
      const lo = Math.min(sx, ex);
      const hi = Math.max(sx, ex);
      const span = Math.max(1, hi - lo);
      const clampedX = Math.max(lo, Math.min(hi, x));
      const xDist = Math.abs(x - clampedX);
      const t = Math.abs(ex - sx) > 1e-3 ? (clampedX - sx) / (ex - sx) : 0;
      const y = s.start[1] + (s.end[1] - s.start[1]) * t;
      const z = s.start[2] + (s.end[2] - s.start[2]) * t;

      const yDist = Math.abs(y - refY);
      const abovePenalty = y > refY + 45 ? 450 : 0;
      const score = xDist * 3.0 + yDist + abovePenalty - Math.min(span, 200) * 0.01;
      if (score < bestScore) {
        bestScore = score;
        const dx = ex - sx;
        const dz = s.end[2] - s.start[2];
        const len = Math.hypot(dx, dz) || 1;
        best = {
          y,
          z,
          lineIndex: s.line_num,
          tangent: [dx / len, 0, dz / len],
        };
      }
    }
    return best;
  }

  private transition(
    next: EpicNpcAiState,
    clipCandidates: string[],
    loop: boolean,
    durationOverride?: number
  ): void {
    this.aiState = next;
    this.animClip = this.pickClip(clipCandidates);
    this.animLoop = loop;
    this.animTime = 0;
    this.actionSeq += 1;
    this.stateTimer = durationOverride ?? this.clipDuration(this.animClip);
  }

  public getPose(): EpicNpcPose {
    return {
      npcId: this.spec.id,
      name: this.spec.name,
      title: this.spec.title,
      classTitle: this.spec.class_title,
      level: this.spec.level,
      rankCode: this.spec.rank_code,
      rating: this.spec.rating,
      pos: [this.pos[0], this.pos[1], this.pos[2]],
      tangent: [this.tangent[0], this.tangent[1], this.tangent[2]],
      isRight: this.isRight,
      onGround: this.onGround,
      lineIndex: this.lineIndex,
      aiState: this.aiState,
      animClip: this.animClip,
      animLoop: this.animLoop,
      animTime: this.animTime,
      actionSeq: this.actionSeq,
      hp: Math.max(0, Math.round(this.hp)),
      maxHp: this.maxHp,
      mp: Math.round(this.mp),
      maxMp: MAX_MP,
      hitFlashSecs: this.hitFlashSecs,
      invulnerableSecs: this.invulnerableSecs,
      activeSkillName: this.activeSkill?.name ?? "",
      activeSkillFxAction: this.activeSkill?.fx_action ?? null,
      skillCastSeq: this.skillCastSeq,
    };
  }

  private buildNpcActiveHitbox(): AttackHitboxSpec | null {
    if (this.aiState !== "attack" && this.aiState !== "skill") return null;
    if (this.animTime < this.attackHitStart || this.animTime > this.attackHitEnd) return null;
    const isSkill = this.aiState === "skill";
    return buildForwardHitbox({
      pos: this.pos,
      tangent: this.tangent,
      isRight: this.isRight,
      offsetForward: this.currentAttackOffset,
      offsetY: isSkill ? 105 : 92,
      halfLength: this.currentAttackRange,
      halfHeight: isSkill ? 135 : 98,
      halfDepth: isSkill ? 175 : 155,
      damage: this.currentAttackDamage,
      knockbackX: isSkill ? 420 : 220,
      knockbackY: isSkill ? 360 : 0,
      hitstunSecs: isSkill ? 0.55 : 0.35,
      isSpecial: isSkill,
      label: this.activeSkill?.name ?? this.animClip,
    });
  }

  public step(dt: number, playerPose: PlayerPose): PvpClashTickResult {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);

    // Hitstop freeze frames on solid combat contact: locks both fighters' motion cleanly so hits feel weighty (zero sliding!)
    if (this.hitstopSecs > 0) {
      this.hitstopSecs = Math.max(0, this.hitstopSecs - safeDt);
      const playerHurtbox = buildFighterHurtbox(playerPose.pos, playerPose.tangent, 1.0);
      const npcHurtbox = buildFighterHurtbox(this.pos, this.tangent, this.spec.unit_scale);
      return {
        npcPose: this.getPose(),
        playerHp: Math.round(this.playerHp),
        playerMaxHp: this.playerMaxHp,
        playerTookDamage: 0,
        playerHitFlashSecs: this.playerHitFlashSecs,
        playerHitstunSecs: this.playerHitstunSecs,
        playerHitstunClip: this.playerHitstunSecs > 0 ? this.playerHitstunClip : null,
        playerHitSeq: this.playerHitSeq,
        hitstopSecs: this.hitstopSecs,
        playerImpactPos: null,
        npcTookDamage: 0,
        npcImpactPos: null,
        playerKoTriggered: false,
        npcKoTriggered: false,
        npcCastSkillName: null,
        npcCastFxAction: null,
        matchWinner: this.matchWinner,
        debugBoxes: {
          playerHurtbox,
          npcHurtbox,
          playerHitbox: buildPlayerActiveHitbox(playerPose),
          npcHitbox: this.buildNpcActiveHitbox(),
        },
      };
    }

    this.animTime += safeDt;
    this.hitFlashSecs = Math.max(0, this.hitFlashSecs - safeDt);
    this.invulnerableSecs = Math.max(0, this.invulnerableSecs - safeDt);
    this.playerInvulnSecs = Math.max(0, this.playerInvulnSecs - safeDt);
    this.playerHitFlashSecs = Math.max(0, this.playerHitFlashSecs - safeDt);
    if (this.playerHitstunSecs > 0) {
      this.playerHitstunSecs = Math.max(0, this.playerHitstunSecs - safeDt);
      if (this.playerHitstunSecs <= 0) {
        this.playerHitstunClip = null;
      }
    }
    this.playerHitCooldown = Math.max(0, this.playerHitCooldown - safeDt);
    this.decisionCooldown = Math.max(0, this.decisionCooldown - safeDt);
    this.skillCooldown = Math.max(0, this.skillCooldown - safeDt);

    if (this.aiState !== "ko" && !this.matchWinner) {
      this.mp = Math.min(MAX_MP, this.mp + safeDt * 14);
    }

    let npcTookDamage = 0;
    let npcImpactPos: [number, number, number] | null = null;
    let playerTookDamage = 0;
    let playerImpactPos: [number, number, number] | null = null;
    let npcKoTriggered = false;
    let playerKoTriggered = false;
    let npcCastSkillName: string | null = null;
    let npcCastFxAction: string | null = null;

    const playerHurtbox = buildFighterHurtbox(playerPose.pos, playerPose.tangent, 1.0);
    const npcHurtbox = buildFighterHurtbox(this.pos, this.tangent, this.spec.unit_scale);
    const playerHitbox = buildPlayerActiveHitbox(playerPose);
    let npcHitbox: AttackHitboxSpec | null = null;

    if (this.matchWinner) {
      return {
        npcPose: this.getPose(),
        playerHp: Math.round(this.playerHp),
        playerMaxHp: this.playerMaxHp,
        playerTookDamage: 0,
        playerHitFlashSecs: this.playerHitFlashSecs,
        playerHitstunSecs: 0,
        playerHitstunClip: null,
        playerHitSeq: this.playerHitSeq,
        hitstopSecs: 0,
        playerImpactPos: null,
        npcTookDamage: 0,
        npcImpactPos: null,
        playerKoTriggered: false,
        npcKoTriggered: false,
        npcCastSkillName: null,
        npcCastFxAction: null,
        matchWinner: this.matchWinner,
        debugBoxes: { playerHurtbox, npcHurtbox, playerHitbox, npcHitbox: null },
      };
    }

    // 1. FULL-WINDOW PLAYER -> EPIC NPC HITBOX COLLISION (blocked while player is hitstunned!)
    if (playerHitbox && this.playerHitstunSecs <= 0 && this.invulnerableSecs <= 0 && this.aiState !== "ko") {
      if (playerPose.action_seq !== this.lastPlayerActionSeq) {
        this.lastPlayerActionSeq = playerPose.action_seq;
        this.playerActionHitsLanded = 0;
        this.playerHitCooldown = 0;
      }
      const maxHitsForAction = playerHitbox.isSpecial ? 3 : 1;
      if (this.playerActionHitsLanded < maxHitsForAction && this.playerHitCooldown <= 0) {
        const hitTest = testHitboxVsHurtbox(playerHitbox, npcHurtbox);
        if (hitTest.hit) {
          this.playerActionHitsLanded += 1;
          this.playerHitCooldown = playerHitbox.isSpecial ? 0.24 : 0.16;

          npcTookDamage = playerHitbox.damage;
          npcImpactPos = hitTest.impactPos;
          this.hp = Math.max(0, this.hp - npcTookDamage);
          this.mp = Math.min(MAX_MP, this.mp + 14);
          this.hitFlashSecs = 0.2;
          this.hitstopSecs = playerHitbox.isSpecial ? 0.08 : 0.05;
          this.activeSkill = null;
          this.hitComboTaken += 1;

          // Tight grounded micro-recoil (zero ice-skating slide across the floor!)
          const pushDir = playerPose.is_right ? 1 : -1;
          this.velX = pushDir * (playerHitbox.isSpecial ? 190 : 95);
          this.isRight = !playerPose.is_right;

          if (this.hp <= 0) {
            this.redScore += 1;
            npcKoTriggered = true;
            this.invulnerableSecs = 2.4;
            this.hitComboTaken = 0;
            this.velX = pushDir * 160;
            if (this.redScore >= this.winKills) {
              this.matchWinner = "red";
              this.transition("defeat", ["Lose", "DamageDownFront"], false, 4.0);
            } else {
              this.transition("ko", ["DamageDownFront", "DamageAirDown", "Lose"], false, 2.2);
            }
          } else if (this.hitComboTaken >= 5 || (playerHitbox.isSpecial && this.playerActionHitsLanded >= 3)) {
            this.hitComboTaken = 0;
            this.invulnerableSecs = 0.72;
            this.velX = pushDir * 210;
            this.velY = Math.max(480, playerHitbox.knockbackY * 0.85);
            this.onGround = false;
            this.transition("knockdown", ["DamageAirDown", "DamageBigFront"], false, 0.72);
          } else {
            this.transition(
              "hitstun",
              playerHitbox.isSpecial ? ["DamageBigFront", "DamageSmallFront"] : ["DamageSmallFront", "DamageBigFront"],
              false,
              playerHitbox.hitstunSecs
            );
          }
        }
      }
    }

    // 2. STEP EPIC NPC AI & FULL-WINDOW EPIC NPC -> PLAYER HITBOX COLLISION
    const dxToPlayer = playerPose.pos[0] - this.pos[0];
    const absDx = Math.abs(dxToPlayer);
    const dyToPlayer = playerPose.pos[1] - this.pos[1];

    if (this.aiState === "ko") {
      this.stateTimer -= safeDt;
      this.velX *= Math.exp(-16 * safeDt);
      if (this.stateTimer <= 0) {
        this.respawnNpc();
      }
    } else if (this.aiState === "intro" || this.aiState === "hitstun" || this.aiState === "knockdown") {
      this.stateTimer -= safeDt;
      // High ground friction kills ice-skating while preserving clean airborne arc on knockdown
      this.velX *= Math.exp((this.onGround ? -22 : -4) * safeDt);
      if (Math.abs(this.velX) < 6) this.velX = 0;
      if (this.stateTimer <= 0) {
        this.velX = 0;
        this.transition("idle", ["Wait"], true, 0.2);
      }
    } else if (this.aiState === "attack" || this.aiState === "skill") {
      this.stateTimer -= safeDt;
      const dir = this.isRight ? 1 : -1;
      // Plant feet once in body-contact distance or once the hit connects (zero sliding through player!)
      if (this.animTime < this.attackHitStart && absDx > MIN_FIGHTER_SEPARATION_CM + 22 && this.attackHitCount === 0) {
        this.velX = dir * (this.aiState === "skill" ? 130 : 85);
      } else {
        this.velX = 0;
      }

      npcHitbox = this.buildNpcActiveHitbox();
      if (
        npcHitbox &&
        this.attackHitCount < this.attackMaxHits &&
        this.animTime >= this.attackNextHitAt
      ) {
        const playerHasIframes = this.playerInvulnSecs > 0 || playerPose.is_special_active;
        if (!playerHasIframes) {
          const hitTest = testHitboxVsHurtbox(npcHitbox, playerHurtbox);
          if (hitTest.hit) {
            this.attackHitCount += 1;
            this.attackNextHitAt = this.animTime + 0.28;
            this.velX = 0; // Stop immediately on hit contact (zero slide!)
            playerTookDamage = npcHitbox.damage;
            playerImpactPos = hitTest.impactPos;
            this.playerHp = Math.max(0, this.playerHp - playerTookDamage);
            this.playerHitFlashSecs = 0.28;
            this.playerHitSeq += 1;
            this.playerHitComboTaken += 1;
            this.mp = Math.min(MAX_MP, this.mp + 16);

            // Authentic Player Hitstun & Knockdown (locks player movement & drives real Damage* KAC clips!)
            const isKnockdown = this.aiState === "skill" || this.playerHitComboTaken >= 4;
            if (isKnockdown) {
              this.playerHitComboTaken = 0;
              this.playerHitstunSecs = 0.72;
              this.playerHitstunClip = "DamageAirDown";
              this.playerInvulnSecs = 1.05; // Wake-up grace prevents infinite stunlock
              this.hitstopSecs = 0.08;
            } else {
              this.playerHitstunSecs = this.comboStage >= 2 ? 0.44 : 0.34;
              this.playerHitstunClip = this.comboStage >= 2 ? "DamageBigFront" : "DamageSmallFront";
              this.playerInvulnSecs = 0.24;
              this.hitstopSecs = 0.055;
            }

            if (this.playerHp <= 0) {
              this.blueScore += 1;
              playerKoTriggered = true;
              this.playerHp = this.playerMaxHp;
              this.playerInvulnSecs = 1.6;
              this.playerHitstunSecs = 0;
              this.playerHitstunClip = null;
              this.playerHitComboTaken = 0;
              if (this.blueScore >= this.winKills) {
                this.matchWinner = "blue";
                this.activeSkill = null;
                this.transition("victory", ["Win", "BoostPower", "Wait"], false, 4.0);
              }
            }
          }
        }
      }

      if (this.stateTimer <= 0 && !this.matchWinner) {
        if (this.aiState === "attack" && this.comboStage < 2 && absDx <= 190 && Math.abs(dyToPlayer) <= 135) {
          this.startMeleeStep(this.comboStage + 1);
        } else {
          this.activeSkill = null;
          this.comboStage = 0;
          this.decisionCooldown = 0.3;
          this.transition("idle", ["Wait"], true, 0.3);
        }
      }
    } else {
      this.isRight = dxToPlayer >= 0;
      const moveDir = this.isRight ? 1 : -1;

      let startedOffense = false;
      if (this.decisionCooldown <= 0 && Math.abs(dyToPlayer) <= 165) {
        const castable = this.pickCastableSkill();
        if (castable && this.skillCooldown <= 0 && absDx <= 300) {
          this.startSignatureSkill(castable);
          npcCastSkillName = castable.name;
          npcCastFxAction = castable.fx_action;
          startedOffense = true;
        } else if (absDx <= 178) {
          this.startMeleeStep(0);
          startedOffense = true;
        }
      }

      if (!startedOffense) {
        if (this.onGround && dyToPlayer > 110 && absDx < 700) {
          this.velY = dyToPlayer > 260 ? Math.max(this.spec.jump_speed * 1.32, 2150) : this.spec.jump_speed;
          this.onGround = false;
          this.velX = moveDir * this.spec.walk_speed * 0.92;
          this.transition("jump", ["JumpUp", "JumpDown"], false, 0.78);
        } else if (!this.onGround) {
          if (absDx > 35) {
            this.velX = moveDir * this.spec.walk_speed * 0.75;
          }
        } else if (absDx > 360) {
          this.velX = moveDir * this.spec.run_speed * 0.88;
          if (this.aiState !== "dash") {
            this.transition("dash", ["Dash", "Walk"], true, 0.5);
          }
        } else if (absDx > 145) {
          this.velX = moveDir * this.spec.walk_speed * 0.82;
          if (this.aiState !== "walk") {
            this.transition("walk", ["Walk", "Dash"], true, 0.5);
          }
        } else {
          this.velX = 0;
          if (this.aiState !== "idle") {
            this.transition("idle", ["Wait"], true, 0.3);
          }
        }
      }
    }

    // 3. Integrate 2.5D LineMap Kinematics, Gravity & Soft Fighter Body Pushbox (zero overlap/sliding through!)
    this.pos[0] = Math.max(this.minX, Math.min(this.maxX, this.pos[0] + this.velX * safeDt));

    if (this.aiState !== "ko" && Math.abs(this.pos[1] - playerPose.pos[1]) < 120) {
      const sepDx = this.pos[0] - playerPose.pos[0];
      const absSep = Math.abs(sepDx);
      if (absSep < MIN_FIGHTER_SEPARATION_CM) {
        const pushSign = sepDx === 0 ? (this.isRight ? -1 : 1) : Math.sign(sepDx);
        this.pos[0] = Math.max(
          this.minX,
          Math.min(this.maxX, playerPose.pos[0] + pushSign * MIN_FIGHTER_SEPARATION_CM)
        );
        if (Math.sign(this.velX) === -pushSign) {
          this.velX = 0;
        }
      }
    }

    if (!this.onGround) {
      this.velY -= GRAVITY * safeDt;
      this.pos[1] += this.velY * safeDt;
      const proj = this.projectToRail(this.pos[0], this.pos[1]);
      if (proj && this.velY <= 0 && this.pos[1] <= proj.y + 18) {
        this.pos[1] = proj.y;
        this.pos[2] = proj.z;
        this.lineIndex = proj.lineIndex;
        this.tangent = proj.tangent;
        this.velY = 0;
        this.velX = 0; // Stop horizontal slide immediately upon landing!
        this.onGround = true;
        if (this.aiState === "jump") {
          this.transition("idle", ["Wait"], true, 0.15);
        }
      }
    } else {
      const proj = this.projectToRail(this.pos[0], this.pos[1]);
      if (proj) {
        if (proj.y < this.pos[1] - 55) {
          this.onGround = false;
          this.velY = -120;
        } else {
          this.pos[1] = proj.y;
          this.pos[2] = proj.z;
          this.lineIndex = proj.lineIndex;
          this.tangent = proj.tangent;
        }
      }
    }

    if (this.pos[1] < this.landHeight - 180) {
      this.respawnNpc(false);
    }

    return {
      npcPose: this.getPose(),
      playerHp: Math.round(this.playerHp),
      playerMaxHp: this.playerMaxHp,
      playerTookDamage,
      playerHitFlashSecs: this.playerHitFlashSecs,
      playerHitstunSecs: this.playerHitstunSecs,
      playerHitstunClip: this.playerHitstunSecs > 0 ? this.playerHitstunClip : null,
      playerHitSeq: this.playerHitSeq,
      hitstopSecs: this.hitstopSecs,
      playerImpactPos,
      npcTookDamage,
      npcImpactPos,
      playerKoTriggered,
      npcKoTriggered,
      npcCastSkillName,
      npcCastFxAction,
      matchWinner: this.matchWinner,
      debugBoxes: {
        playerHurtbox: buildFighterHurtbox(playerPose.pos, playerPose.tangent, 1.0),
        npcHurtbox: buildFighterHurtbox(this.pos, this.tangent, this.spec.unit_scale),
        playerHitbox,
        npcHitbox,
      },
    };
  }

  private pickCastableSkill(): EpicNpcSignatureSkill | null {
    const ready = this.spec.signature_skills.filter((s) => this.mp >= s.mp_cost);
    if (ready.length === 0) return null;
    return ready[this.skillCastSeq % ready.length];
  }

  private startMeleeStep(stage: number): void {
    this.comboStage = stage;
    const clipChoices =
      stage === 0 ? ["ComboZ1", "ComboX1"] : stage === 1 ? ["ComboZ2", "ComboX2"] : ["ComboZ3", "ComboX2"];
    const clip = this.pickClip(clipChoices);
    const dur = Math.min(0.68, this.clipDuration(clip, 0.52));
    this.activeSkill = null;
    this.attackHitCount = 0;
    this.attackMaxHits = 1;
    this.attackHitStart = dur * 0.22;
    this.attackHitEnd = dur * 0.76;
    this.attackNextHitAt = this.attackHitStart;
    this.currentAttackDamage = stage === 2 ? 520 : 360;
    this.currentAttackOffset = 92;
    this.currentAttackRange = 118;
    this.transition("attack", [clip], false, dur);
  }

  private startSignatureSkill(skill: EpicNpcSignatureSkill): void {
    this.mp = Math.max(0, this.mp - skill.mp_cost);
    this.skillCooldown = 6.0;
    this.skillCastSeq += 1;
    this.activeSkill = skill;
    const dur = Math.min(1.45, Math.max(0.75, this.clipDuration(skill.clip, 1.05)));
    this.attackHitCount = 0;
    this.attackMaxHits = 2;
    this.attackHitStart = dur * 0.22;
    this.attackHitEnd = dur * 0.82;
    this.attackNextHitAt = this.attackHitStart;
    this.currentAttackDamage = Math.round(390 * skill.damage_mult);
    this.currentAttackOffset = 140;
    this.currentAttackRange = 210;
    this.transition("skill", [skill.clip, "ComboX2", "ComboZ3"], false, dur);
  }

  private respawnNpc(restoreHp = true): void {
    this.pos = [...this.spawnPos];
    const proj = this.projectToRail(this.pos[0], this.pos[1]);
    if (proj) {
      this.pos[1] = proj.y;
      this.pos[2] = proj.z;
      this.lineIndex = proj.lineIndex;
      this.tangent = proj.tangent;
    }
    this.velX = 0;
    this.velY = 0;
    this.onGround = true;
    if (restoreHp) {
      this.hp = this.maxHp;
      this.mp = Math.max(this.mp, 100);
    }
    this.invulnerableSecs = 1.25;
    this.activeSkill = null;
    this.transition("idle", ["Wait"], true, 0.35);
  }
}

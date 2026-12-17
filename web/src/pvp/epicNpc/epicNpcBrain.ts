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
import type {
  HitReactionInput,
  HitReactionKind,
  LineSegmentInput,
  PlayerPose,
} from "../../wasm/coreBridge.ts";
import { combatFrameData, type KogClipFrameData } from "../combatFrameData.ts";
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
  ReactionCallout,
} from "./types.ts";

const GRAVITY = 4200; // cm/s^2 matching KOG INIT_PHYSIC
const BASE_LAUNCH_GRAVITY = 4000; // Matches Rust `hit_reaction.rs` & KOG `G_ACCEL = 4000` 1:1
const JUGGLE_GRAVITY_STEP = 340;
const KNOCKDOWN_GRAVITY = 4100;
const MAX_FALL_SPEED = 2050;
const FORCE_DOWN_GAGE_MAX = 100;
const MAX_MP = 300;
const PLAYER_DEFAULT_MAX_HP = 11250;
const MIN_FIGHTER_SEPARATION_CM = 82; // Authentic 2.5D body pushbox prevents grounded overlap/sliding through!
const PUSHBOX_VERTICAL_BAND_CM = 95; // Allows clean aerial launches & overhead jump-overs!

/** Authentic per-Epic-NPC KOG Lua launcher chains (verified in PVP_HERO_*.lua). */
const EPIC_COMBO_CHAINS: Record<string, string[][]> = {
  low: [["ComboZ1"], ["ComboZ2"], ["ComboX3a", "DashAttackX", "LK_ComboX4", "ComboZ3"]],
  edan: [["ComboZ1"], ["ComboZ2"], ["ComboZ3a2", "ST_DashComboZ3", "ComboZ3"]],
  lime: [["ComboZ1"], ["ComboZ2"], ["DashComboZ2", "LWS_ComboZ5Front", "ComboZ3"]],
  penensio: [["ComboZ1"], ["ComboZ2"], ["ComboX3a", "DashAttackX", "ComboZ3"]],
};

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
  private kdGauge = 0;
  private juggleCount = 0;
  private kdBounced = false;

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

  // Player -> Epic NPC per-window hit tracking (exact KOG multi-hit `ATTACK_TIME0..N` cadence!)
  private lastPlayerActionSeq = -1;
  private lastPlayerHitWindowKey = -1;
  private playerActionHitsLanded = 0;
  private playerHitCooldown = 0;
  private currentNpcFrameData: KogClipFrameData | null = null;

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
      kdGauge: Math.round(this.kdGauge),
      juggleCount: this.juggleCount,
      activeSkillName: this.activeSkill?.name ?? "",
      activeSkillFxAction: this.activeSkill?.fx_action ?? null,
      skillCastSeq: this.skillCastSeq,
    };
  }

  private buildNpcActiveHitbox(): AttackHitboxSpec | null {
    if (this.aiState !== "attack" && this.aiState !== "skill") return null;
    if (this.animTime < this.attackHitStart || this.animTime > this.attackHitEnd) return null;
    const isSkill = this.aiState === "skill";
    const fd = this.currentNpcFrameData;
    const isAirAttack = this.animClip === "JumpAttackZ" || this.animClip === "JumpAttackX";
    const isKdFinisher = isSkill && this.attackHitCount >= 1;
    const isLauncher =
      !isKdFinisher &&
      (fd?.reaction_type === "launch" ||
        (!fd && ((!isSkill && this.comboStage >= 2) || (isSkill && this.attackHitCount === 0))));
    const isFly = !isKdFinisher && fd?.reaction_type === "fly_knockdown";
    const reactionType: HitReactionKind = isKdFinisher
      ? "knockdown"
      : isAirAttack
        ? this.animClip === "JumpAttackX"
          ? "knockdown"
          : "air_juggle"
        : isFly
          ? "fly_knockdown"
          : isLauncher
            ? "launch"
            : fd?.reaction_type ?? (this.comboStage === 1 ? "heavy" : "flinch");

    const launchVx = isKdFinisher
      ? Math.max(740, fd?.back_speed_x ?? 980)
      : fd?.back_speed_x || (isFly ? 1480 : isLauncher ? 740 : this.comboStage === 1 ? 620 : 420);
    const launchVy = isKdFinisher
      ? Math.max(960, fd?.back_speed_y ?? 1050)
      : fd?.back_speed_y || (isFly ? 1150 : isLauncher ? 1800 : isAirAttack ? 980 : 0);
    const kdValue = isKdFinisher
      ? 100
      : fd?.force_down ?? (isFly ? 100 : isLauncher ? 15 : this.comboStage === 1 ? 15 : 8);
    const hitstopSecs = fd?.hitstop_secs ?? (isSkill ? 0.095 : isLauncher ? 0.08 : 0.055);
    const hitType = fd?.hit_type ?? (isSkill || isLauncher ? "HT_SWORD_SLASH2" : "HT_SWORD_SLASH");

    return buildForwardHitbox({
      pos: this.pos,
      tangent: this.tangent,
      isRight: this.isRight,
      offsetForward: fd?.hitbox.offset_forward ?? this.currentAttackOffset,
      offsetY: fd?.hitbox.offset_y ?? (isSkill ? 105 : 94),
      halfLength: fd?.hitbox.half_length ?? this.currentAttackRange,
      halfHeight: fd?.hitbox.half_height ?? (isSkill ? 145 : 118),
      halfDepth: isSkill ? 175 : 158,
      damage: this.currentAttackDamage,
      knockbackX: launchVx,
      knockbackY: launchVy,
      hitstunSecs: isSkill ? 0.55 : this.comboStage >= 1 ? 0.4 : 0.34,
      hitstopSecs,
      reactionType,
      hitType,
      launchVx,
      launchVy,
      kdValue,
      isSpecial: isSkill,
      label: this.activeSkill?.name ?? this.animClip,
    });
  }

  private isNpcReactionInvulnerable(): boolean {
    return (
      this.invulnerableSecs > 0 ||
      this.aiState === "knockdown_air" ||
      this.aiState === "down_landing" ||
      this.aiState === "down_ground" ||
      this.aiState === "standup" ||
      this.aiState === "ko" ||
      this.aiState === "defeat" ||
      this.aiState === "victory"
    );
  }

  private isNpcAirReaction(): boolean {
    return (
      this.aiState === "air_launch" ||
      this.aiState === "air_juggle" ||
      this.aiState === "knockdown_air"
    );
  }

  private isNpcDownOrRecovering(): boolean {
    return (
      this.aiState === "down_landing" ||
      this.aiState === "down_ground" ||
      this.aiState === "standup" ||
      this.aiState === "ko"
    );
  }

  public step(
    dt: number,
    playerPose: PlayerPose,
    playerHeroId?: string,
    playerWeaponTipWorldPosCm?: readonly [number, number, number] | null
  ): PvpClashTickResult {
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
        playerHitReaction: null,
        hitstopSecs: this.hitstopSecs,
        playerImpactPos: null,
        playerHitType: null,
        npcTookDamage: 0,
        npcImpactPos: null,
        npcHitType: null,
        npcReactionApplied: null,
        npcGroundSlammed: false,
        npcReactionCallout: null,
        playerReactionCallout: null,
        playerKoTriggered: false,
        npcKoTriggered: false,
        npcCastSkillName: null,
        npcCastFxAction: null,
        matchWinner: this.matchWinner,
        debugBoxes: {
          playerHurtbox,
          npcHurtbox,
          playerHitbox: buildPlayerActiveHitbox(playerPose, {
            heroId: playerHeroId,
            weaponTipWorldPosCm: playerWeaponTipWorldPosCm,
          }),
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
    let npcHitType: string | null = null;
    let npcReactionApplied: HitReactionKind | null = null;
    let npcGroundSlammed = false;
    let npcReactionCallout: ReactionCallout | null = null;
    let playerTookDamage = 0;
    let playerImpactPos: [number, number, number] | null = null;
    let playerHitType: string | null = null;
    let playerHitReaction: HitReactionInput | null = null;
    let playerReactionCallout: ReactionCallout | null = null;
    let npcKoTriggered = false;
    let playerKoTriggered = false;
    let npcCastSkillName: string | null = null;
    let npcCastFxAction: string | null = null;

    if (
      this.aiState !== "hitstun" &&
      !this.isNpcAirReaction() &&
      !this.isNpcDownOrRecovering() &&
      this.kdGauge > 0
    ) {
      this.kdGauge = Math.max(0, this.kdGauge - 24 * safeDt);
      if (this.kdGauge === 0) this.juggleCount = 0;
    }

    const playerHurtbox = buildFighterHurtbox(playerPose.pos, playerPose.tangent, 1.0);
    const npcHurtbox = buildFighterHurtbox(this.pos, this.tangent, this.spec.unit_scale);
    const playerHitbox = buildPlayerActiveHitbox(playerPose, {
      heroId: playerHeroId,
      weaponTipWorldPosCm: playerWeaponTipWorldPosCm,
    });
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
        playerHitReaction: null,
        hitstopSecs: 0,
        playerImpactPos: null,
        playerHitType: null,
        npcTookDamage: 0,
        npcImpactPos: null,
        npcHitType: null,
        npcReactionApplied: null,
        npcGroundSlammed: false,
        npcReactionCallout: null,
        playerReactionCallout: null,
        playerKoTriggered: false,
        npcKoTriggered: false,
        npcCastSkillName: null,
        npcCastFxAction: null,
        matchWinner: this.matchWinner,
        debugBoxes: { playerHurtbox, npcHurtbox, playerHitbox, npcHitbox: null },
      };
    }

    // 1. FULL-WINDOW PLAYER -> EPIC NPC HITBOX COLLISION (blocked while player is hitstunned or NPC has KD/wake-up i-frames!)
    // Trust authoritative Rust WASM `playerPose.in_hitstun` whenever present (single source of truth!).
    const playerInHitstun =
      typeof playerPose.in_hitstun === "boolean" ? playerPose.in_hitstun : this.playerHitstunSecs > 0;
    if (playerHitbox && !playerInHitstun && !this.isNpcReactionInvulnerable()) {
      if (playerPose.action_seq !== this.lastPlayerActionSeq) {
        this.lastPlayerActionSeq = playerPose.action_seq;
        this.lastPlayerHitWindowKey = -1;
        this.playerActionHitsLanded = 0;
        this.playerHitCooldown = 0;
      }
      const winIdx = playerPose.hit_window_index ?? 0;
      const winKey = playerPose.action_seq * 32 + winIdx;
      const freshWindow = winIdx > 0 && winKey !== this.lastPlayerHitWindowKey;
      const maxHitsForAction = playerHitbox.isSpecial ? 3 : winIdx > 1 ? winIdx : 1;
      const canLandHit =
        (freshWindow && this.playerActionHitsLanded < Math.max(maxHitsForAction, 4)) ||
        (this.playerActionHitsLanded < maxHitsForAction && this.playerHitCooldown <= 0);
      if (canLandHit) {
        const hitTest = testHitboxVsHurtbox(playerHitbox, npcHurtbox);
        if (hitTest.hit) {
          this.playerActionHitsLanded += 1;
          this.lastPlayerHitWindowKey = winKey;
          this.playerHitCooldown = playerHitbox.isSpecial ? 0.22 : 0.14;

          npcTookDamage = playerHitbox.damage;
          npcImpactPos = hitTest.impactPos;
          npcHitType = playerHitbox.hitType;
          this.hp = Math.max(0, this.hp - npcTookDamage);
          this.mp = Math.min(MAX_MP, this.mp + 14);
          this.hitFlashSecs = 0.2;
          this.activeSkill = null;

          const pushDir = playerPose.is_right ? 1 : -1;
          this.isRight = !playerPose.is_right;

          // Multi-hit Special Actives launch on hits 1..2 and slam down on final hit #3!
          let effectiveReaction = playerHitbox.reactionType;
          let kdAdd = playerHitbox.kdValue;
          if (playerHitbox.isSpecial && maxHitsForAction > 1 && this.playerActionHitsLanded < maxHitsForAction) {
            effectiveReaction = "launch";
            kdAdd = Math.min(28, Math.max(15, playerHitbox.kdValue));
          } else if (playerHitbox.isSpecial && this.playerActionHitsLanded >= maxHitsForAction) {
            effectiveReaction =
              playerHitbox.reactionType === "fly_knockdown" ? "fly_knockdown" : "knockdown";
            kdAdd = FORCE_DOWN_GAGE_MAX;
          }

          this.kdGauge = Math.min(FORCE_DOWN_GAGE_MAX, this.kdGauge + kdAdd);

          if (this.hp <= 0) {
            this.redScore += 1;
            npcKoTriggered = true;
            this.invulnerableSecs = 2.4;
            this.kdGauge = 0;
            this.juggleCount = 0;
            this.hitstopSecs = 0.1;
            this.velX = pushDir * 320;
            this.velY = 980;
            this.onGround = false;
            npcReactionApplied = "knockdown";
            if (this.redScore >= this.winKills) {
              this.matchWinner = "red";
              this.transition("defeat", ["Lose", "DamageDownFront"], false, 4.0);
            } else {
              this.transition("ko", ["DamageAirDown", "DamageDownFront", "Lose"], false, 2.2);
            }
          } else {
            const forceKd =
              this.kdGauge >= FORCE_DOWN_GAGE_MAX ||
              this.juggleCount >= 4 ||
              effectiveReaction === "knockdown" ||
              effectiveReaction === "fly_knockdown";

            if (forceKd) {
              // Authentic KOG `RT_FLY` / `RT_DOWN` -> single bounce `DamageAirDownLanding` -> `DamageDownFront` -> `DamageStandUpFront`
              const isFly = effectiveReaction === "fly_knockdown";
              this.kdBounced = false;
              const rawVx = Math.abs(playerHitbox.launchVx || (isFly ? 1480 : 740));
              this.velX = isFly
                ? pushDir * Math.max(320, Math.min(820, rawVx * 0.42))
                : pushDir * Math.max(220, Math.min(460, rawVx * 0.34));
              this.velY = isFly
                ? Math.max(840, Math.min(1480, Math.abs(playerHitbox.launchVy || 1150)))
                : Math.max(820, Math.min(1220, Math.abs(playerHitbox.launchVy || 940)));
              this.onGround = false;
              this.hitstopSecs = Math.max(0.08, playerHitbox.hitstopSecs);
              npcReactionApplied = isFly ? "fly_knockdown" : "knockdown";
              npcReactionCallout = "KNOCKDOWN!";
              this.transition("knockdown_air", ["DamageAirDown", "DamageBigFront"], false, 2.2);
            } else if (!this.onGround || effectiveReaction === "air_juggle") {
              // Authentic KOG Mid-Air Juggle Pop (`DamageAirSmall`, diminishing pop under G_ACCEL = 4000!)
              this.juggleCount += 1;
              const basePop = Math.abs(playerHitbox.launchVy) > 100 ? Math.min(1260, Math.abs(playerHitbox.launchVy)) : 1040;
              const popVy = Math.max(580, Math.min(1240, basePop - this.juggleCount * 95));
              this.velX = pushDir * Math.max(60, Math.min(210, Math.abs(playerHitbox.launchVx || 360) * 0.25));
              this.velY = popVy;
              this.onGround = false;
              this.hitstopSecs = Math.max(0.055, Math.min(0.085, playerHitbox.hitstopSecs));
              npcReactionApplied = "air_juggle";
              npcReactionCallout = "AIR COMBO!";
              this.transition("air_juggle", ["DamageAirSmall", "DamageAirUp", "DamageSmallFront"], false, 0.24);
            } else if (effectiveReaction === "launch") {
              // Authentic KOG `RT_UP` Ballistic Launcher (`BACK_SPEED_Y = 1250..2050 cm/s` under `G_ACCEL = 4000`)!
              this.juggleCount = 1;
              this.velX = pushDir * Math.max(95, Math.min(340, Math.abs(playerHitbox.launchVx || 740) * 0.28));
              this.velY = Math.max(1250, Math.min(2050, Math.abs(playerHitbox.launchVy || 1750)));
              this.onGround = false;
              this.hitstopSecs = Math.max(0.07, playerHitbox.hitstopSecs);
              npcReactionApplied = "launch";
              npcReactionCallout = "LAUNCH!";
              this.transition("air_launch", ["DamageAirUp", "DamageAirSmall", "DamageBigFront"], false, 2.2);
            } else {
              // Grounded flinch or heavy stagger with tight high-friction micro-recoil (zero sliding!)
              this.velX = pushDir * Math.min(115, Math.max(0, Math.abs(playerHitbox.launchVx || 480) * 0.14));
              this.hitstopSecs = Math.max(0.045, Math.min(0.095, playerHitbox.hitstopSecs));
              npcReactionApplied = effectiveReaction === "heavy" ? "heavy" : "flinch";
              this.transition(
                "hitstun",
                effectiveReaction === "heavy"
                  ? ["DamageBigFront", "DamageSmallFront"]
                  : ["DamageSmallFront", "DamageBigFront"],
                false,
                playerHitbox.hitstunSecs
              );
            }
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
      this.velX *= Math.exp((this.onGround ? -18 : -1.8) * safeDt);
      if (this.onGround && Math.abs(this.velX) < 5) this.velX = 0;
      if (this.stateTimer <= 0) {
        this.respawnNpc();
      }
    } else if (this.aiState === "intro" || this.aiState === "hitstun") {
      this.stateTimer -= safeDt;
      this.velX *= Math.exp(-24 * safeDt);
      if (Math.abs(this.velX) < 4) this.velX = 0;
      if (this.stateTimer <= 0) {
        this.velX = 0;
        this.transition("idle", ["Wait"], true, 0.18);
      }
    } else if (this.aiState === "air_launch" || this.aiState === "air_juggle") {
      this.stateTimer -= safeDt;
      this.velX *= Math.exp(-1.8 * safeDt);
      if (this.aiState === "air_juggle" && this.stateTimer <= 0) {
        this.aiState = "air_launch";
      }
      if (this.aiState === "air_launch") {
        const targetClip = this.velY > 60 ? "DamageAirUp" : "DamageAirFall";
        if (this.animClip !== targetClip && this.spec.clips[targetClip] !== undefined) {
          this.animClip = targetClip;
          this.animTime = 0;
          this.actionSeq += 1;
        }
      }
    } else if (this.aiState === "knockdown_air" || this.aiState === "knockdown") {
      this.stateTimer -= safeDt;
      this.velX *= Math.exp(-1.4 * safeDt);
    } else if (this.aiState === "down_landing") {
      this.stateTimer -= safeDt;
      this.velX = 0;
      if (this.stateTimer <= 0) {
        this.transition("down_ground", ["DamageDownFront", "DamageAirDownLanding"], false, 0.36);
      }
    } else if (this.aiState === "down_ground") {
      this.stateTimer -= safeDt;
      this.velX = 0;
      if (this.stateTimer <= 0) {
        this.invulnerableSecs = 0.72; // Golden wake-up i-frames matching Rust WASM 1:1!
        this.kdGauge = 0;
        this.juggleCount = 0;
        this.transition("standup", ["DamageStandUpFront", "Wait"], false, 0.38);
      }
    } else if (this.aiState === "standup") {
      this.stateTimer -= safeDt;
      this.velX = 0;
      if (this.stateTimer <= 0) {
        this.transition("idle", ["Wait"], true, 0.15);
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
        const playerPhase = playerPose.hit_reaction_phase ?? "none";
        const playerHasIframes =
          this.playerInvulnSecs > 0 ||
          (playerPose.invulnerable_secs ?? 0) > 0 ||
          playerPose.is_special_active ||
          playerPhase === "air_knockdown" ||
          playerPhase === "down_landing" ||
          playerPhase === "down_ground" ||
          playerPhase === "stand_up";
        if (!playerHasIframes) {
          const hitTest = testHitboxVsHurtbox(npcHitbox, playerHurtbox);
          if (hitTest.hit) {
            this.attackHitCount += 1;
            this.attackNextHitAt = this.animTime + 0.28;
            this.velX = 0; // Stop immediately on hit contact (zero slide!)
            playerTookDamage = npcHitbox.damage;
            playerImpactPos = hitTest.impactPos;
            playerHitType = npcHitbox.hitType;
            this.playerHp = Math.max(0, this.playerHp - playerTookDamage);
            this.playerHitFlashSecs = 0.28;
            this.playerHitSeq += 1;
            this.playerHitComboTaken += 1;
            this.mp = Math.min(MAX_MP, this.mp + 16);

            // Emit authoritative 2.5D HitReactionInput for Rust WASM `core.applyHitReaction(...)`!
            const attackDir = this.isRight ? 1 : -1;
            const willForceKd =
              npcHitbox.reactionType === "knockdown" ||
              npcHitbox.reactionType === "fly_knockdown" ||
              (playerPose.kd_gauge ?? 0) + npcHitbox.kdValue >= FORCE_DOWN_GAGE_MAX ||
              (playerPose.juggle_count ?? 0) >= 4;
            const reactionKind: HitReactionKind = willForceKd
              ? npcHitbox.reactionType === "fly_knockdown"
                ? "fly_knockdown"
                : "knockdown"
              : !playerPose.on_ground
                ? "air_juggle"
                : npcHitbox.reactionType;

            playerHitReaction = {
              kind: reactionKind,
              dir_x: attackDir,
              vx: npcHitbox.launchVx,
              vy: npcHitbox.launchVy,
              stun_secs: npcHitbox.hitstunSecs,
              kd_add: npcHitbox.kdValue,
            };

            if (reactionKind === "knockdown" || reactionKind === "fly_knockdown") {
              this.playerHitComboTaken = 0;
              this.playerHitstunSecs = 0.72;
              this.playerHitstunClip = "DamageAirDown";
              this.playerInvulnSecs = 0.25;
              this.hitstopSecs = Math.max(0.08, npcHitbox.hitstopSecs);
              playerReactionCallout = "KNOCKDOWN!";
            } else if (reactionKind === "air_juggle") {
              this.playerHitstunSecs = 0.34;
              this.playerHitstunClip = "DamageAirSmall";
              this.playerInvulnSecs = 0.16;
              this.hitstopSecs = Math.max(0.055, npcHitbox.hitstopSecs);
              playerReactionCallout = "AIR COMBO!";
            } else if (reactionKind === "launch") {
              this.playerHitstunSecs = 0.56;
              this.playerHitstunClip = "DamageAirUp";
              this.playerInvulnSecs = 0.16;
              this.hitstopSecs = Math.max(0.075, npcHitbox.hitstopSecs);
              playerReactionCallout = "LAUNCH!";
            } else {
              this.playerHitstunSecs = npcHitbox.hitstunSecs;
              this.playerHitstunClip = reactionKind === "heavy" ? "DamageBigFront" : "DamageSmallFront";
              this.playerInvulnSecs = 0.18;
              this.hitstopSecs = Math.max(0.045, npcHitbox.hitstopSecs);
            }

            if (this.playerHp <= 0) {
              this.blueScore += 1;
              playerKoTriggered = true;
              this.playerHp = this.playerMaxHp;
              this.playerInvulnSecs = 1.6;
              this.playerHitstunSecs = 0;
              this.playerHitstunClip = null;
              this.playerHitComboTaken = 0;
              playerHitReaction = null;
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
        if (!this.onGround && absDx <= 175 && Math.abs(dyToPlayer) <= 135 && this.spec.clips["JumpAttackZ"] !== undefined) {
          // Authentic aerial juggle follow-up when both fighters are mid-air!
          this.startAirJuggleSwing();
          startedOffense = true;
        } else if (this.onGround && dyToPlayer > 110 && absDx < 700) {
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

    // 3. Integrate 2.5D LineMap Kinematics, Ballistic Gravity, Corner Clamping & Elevation-Aware Body Pushbox
    const nextX = this.pos[0] + this.velX * safeDt;
    if (nextX <= this.minX || nextX >= this.maxX) {
      this.pos[0] = Math.max(this.minX, Math.min(this.maxX, nextX));
      if (this.isNpcAirReaction()) {
        // Authentic corner juggle wall stop!
        this.velX = 0;
      }
    } else {
      this.pos[0] = nextX;
    }

    const playerDowned =
      playerPose.hit_reaction_phase === "down_ground" || playerPose.hit_reaction_phase === "stand_up";
    if (
      !this.isNpcDownOrRecovering() &&
      !playerDowned &&
      Math.abs(this.pos[1] - playerPose.pos[1]) < PUSHBOX_VERTICAL_BAND_CM
    ) {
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
      const effGravity =
        this.aiState === "air_launch" || this.aiState === "air_juggle"
          ? BASE_LAUNCH_GRAVITY + this.juggleCount * JUGGLE_GRAVITY_STEP
          : this.aiState === "knockdown_air" || this.aiState === "ko"
            ? KNOCKDOWN_GRAVITY
            : GRAVITY;
      this.velY = Math.max(-MAX_FALL_SPEED, this.velY - effGravity * safeDt);
      const prevY = this.pos[1];
      this.pos[1] += this.velY * safeDt;
      const proj = this.projectToRail(this.pos[0], this.pos[1]);
      if (proj && this.velY <= 0 && (prevY >= proj.y - 28 || this.animTime > 0.08) && this.pos[1] <= proj.y + 8) {
        this.pos[1] = proj.y;
        this.pos[2] = proj.z;
        this.lineIndex = proj.lineIndex;
        this.tangent = proj.tangent;
        if (this.aiState === "knockdown_air") {
          if (!this.kdBounced) {
            // Single authentic KOG ground micro-bounce on hard knockdown slam!
            this.kdBounced = true;
            this.velX *= 0.28;
            this.velY = 460;
            this.onGround = false;
            npcGroundSlammed = true;
            this.animClip = this.pickClip(["DamageAirDownLanding", "DamageDownFront"]);
            this.animTime = 0;
            this.actionSeq += 1;
          } else {
            // Dead-stop on second touch-down (zero ground slide!)
            this.velY = 0;
            this.velX = 0;
            this.onGround = true;
            npcGroundSlammed = true;
            this.transition("down_ground", ["DamageDownFront", "DamageAirDownLanding"], false, 0.4);
          }
        } else if (this.aiState === "air_launch" || this.aiState === "air_juggle") {
          this.velY = 0;
          this.velX = 0;
          this.onGround = true;
          npcGroundSlammed = true;
          // Authentic KOG `DamageAirDownLanding` (`0.42s` double-thud bounce clip with invincibility)
          this.transition("down_landing", ["DamageAirDownLanding", "DamageDownFront"], false, 0.42);
        } else if (this.aiState === "ko") {
          this.velY = 0;
          this.velX = 0;
          this.onGround = true;
          if (this.animClip !== "DamageDownFront" && this.spec.clips["DamageDownFront"] !== undefined) {
            this.animClip = "DamageDownFront";
            this.animTime = 0;
            this.actionSeq += 1;
          }
        } else {
          this.velY = 0;
          this.velX = 0;
          this.onGround = true;
          if (this.aiState === "jump") {
            this.transition("idle", ["Wait"], true, 0.15);
          }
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
      playerHitReaction,
      hitstopSecs: this.hitstopSecs,
      playerImpactPos,
      playerHitType,
      npcTookDamage,
      npcImpactPos,
      npcHitType,
      npcReactionApplied,
      npcGroundSlammed,
      npcReactionCallout,
      playerReactionCallout,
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
    const chains = EPIC_COMBO_CHAINS[this.spec.id] ?? [["ComboZ1"], ["ComboZ2"], ["ComboZ3", "ComboX2"]];
    const clipChoices = chains[Math.min(stage, chains.length - 1)] ?? ["ComboZ1"];
    const clip = this.pickClip(clipChoices);
    const fd = combatFrameData.getEpicNpcClip(this.spec.id, clip);
    this.currentNpcFrameData = fd;
    const dur = Math.min(0.85, this.clipDuration(clip, 0.54));
    this.activeSkill = null;
    this.attackHitCount = 0;
    this.attackMaxHits = Math.max(1, fd?.attack_windows.length ?? 1);
    const firstWin = fd?.attack_windows[0];
    this.attackHitStart = firstWin ? Math.min(dur * 0.6, firstWin[0]) : dur * 0.22;
    this.attackHitEnd = firstWin ? Math.max(this.attackHitStart + 0.1, Math.min(dur, firstWin[1] + 0.08)) : dur * 0.76;
    this.attackNextHitAt = this.attackHitStart;
    this.currentAttackDamage = fd ? Math.round(350 * fd.damage_mult) : stage === 2 ? 520 : 360;
    this.currentAttackOffset = fd?.hitbox.offset_forward ?? 96;
    this.currentAttackRange = fd?.hitbox.half_length ?? 124;
    this.transition("attack", [clip], false, dur);
  }

  private startAirJuggleSwing(): void {
    const clip = this.pickClip(["JumpAttackZ", "JumpAttackX"]);
    const fd = combatFrameData.getEpicNpcClip(this.spec.id, clip);
    this.currentNpcFrameData = fd;
    const dur = Math.min(0.45, this.clipDuration(clip, 0.35));
    this.velY = Math.max(this.velY, 380); // Air-combo vertical stall
    this.activeSkill = null;
    this.attackHitCount = 0;
    this.attackMaxHits = 1;
    this.attackHitStart = 0.08;
    this.attackHitEnd = dur * 0.85;
    this.attackNextHitAt = this.attackHitStart;
    this.currentAttackDamage = fd ? Math.round(360 * fd.damage_mult) : 390;
    this.currentAttackOffset = fd?.hitbox.offset_forward ?? 94;
    this.currentAttackRange = fd?.hitbox.half_length ?? 120;
    this.transition("attack", [clip], false, dur);
  }

  private startSignatureSkill(skill: EpicNpcSignatureSkill): void {
    this.mp = Math.max(0, this.mp - skill.mp_cost);
    this.skillCooldown = 6.0;
    this.skillCastSeq += 1;
    this.activeSkill = skill;
    const fd = combatFrameData.getEpicNpcClip(this.spec.id, skill.clip);
    this.currentNpcFrameData = fd;
    const dur = Math.min(1.45, Math.max(0.75, this.clipDuration(skill.clip, 1.05)));
    this.attackHitCount = 0;
    this.attackMaxHits = Math.max(2, fd?.attack_windows.length ?? 2);
    const firstWin = fd?.attack_windows[0];
    this.attackHitStart = firstWin ? Math.min(dur * 0.55, firstWin[0]) : dur * 0.22;
    this.attackHitEnd = dur * 0.84;
    this.attackNextHitAt = this.attackHitStart;
    this.currentAttackDamage = Math.round(390 * skill.damage_mult);
    this.currentAttackOffset = fd?.hitbox.offset_forward ?? 140;
    this.currentAttackRange = fd?.hitbox.half_length ?? 210;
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
    this.kdGauge = 0;
    this.juggleCount = 0;
    this.kdBounced = false;
    if (restoreHp) {
      this.hp = this.maxHp;
      this.mp = Math.max(this.mp, 100);
    }
    this.invulnerableSecs = 1.25;
    this.activeSkill = null;
    this.transition("idle", ["Wait"], true, 0.35);
  }
}

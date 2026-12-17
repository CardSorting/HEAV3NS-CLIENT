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

/** Authentic KOG grounded bread-and-butter pressure (`Z -> ZZ -> ZZZ`) + occasional telegraphed launcher mix-ups! */
const EPIC_GROUND_COMBO_CHAINS: Record<string, string[][]> = {
  low: [["ComboZ1"], ["ComboZ2"], ["ComboZ3"]],
  edan: [["ComboZ1"], ["ComboZ2"], ["ComboZ3"]],
  lime: [["ComboZ1"], ["ComboZ2"], ["ComboZ3"]],
  penensio: [["ComboZ1"], ["ComboZ2"], ["ComboZ3"]],
};

const EPIC_LAUNCHER_FINISHERS: Record<string, string[]> = {
  low: ["ComboX3a", "DashAttackX", "ComboZ3"],
  edan: ["ComboZ3a2", "ST_DashComboZ3", "ComboZ3"],
  lime: ["DashComboZ2", "ComboZ3"],
  penensio: ["ComboX3a", "DashAttackX", "ComboZ3"],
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
  private comboCycleCount = 0;
  private decisionCooldown = 0.25;
  private skillCooldown = 5.5;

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
    const ground = this.findBestSegment3D(this.pos);
    if (ground) {
      this.pos[0] = ground.pos[0];
      this.pos[1] = ground.pos[1];
      this.pos[2] = ground.pos[2];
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

  private isWalkableSeg(s: LineSegmentInput): boolean {
    return s.line_type === 0 || s.line_type === 2 || s.line_type === 4 || s.line_type === 5 || s.line_type === 8;
  }

  private segByNum(num: number): LineSegmentInput | null {
    for (const s of this.segments) {
      if (s.line_num === num) return s;
    }
    return null;
  }

  private segScreenRightTangent(s: LineSegmentInput): [number, number, number] {
    const dx = s.end[0] - s.start[0];
    const dz = s.end[2] - s.start[2];
    const len = Math.hypot(dx, dz) || 1;
    const sign = dx < -1e-2 ? -1 : 1;
    return [(dx / len) * sign, 0, (dz / len) * sign];
  }

  private projectOnSeg(s: LineSegmentInput, x: number, z: number): {
    pos: [number, number, number];
    xzSq: number;
    t: number;
    overhangCm: number;
  } {
    const dx = s.end[0] - s.start[0];
    const dy = s.end[1] - s.start[1];
    const dz = s.end[2] - s.start[2];
    const lenSq = dx * dx + dz * dz;
    const tRaw = lenSq > 1e-4 ? ((x - s.start[0]) * dx + (z - s.start[2]) * dz) / lenSq : 0;
    const t = Math.max(0, Math.min(1, tRaw));
    const px = s.start[0] + dx * t;
    const py = s.start[1] + dy * t;
    const pz = s.start[2] + dz * t;
    const xzSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    const len = Math.sqrt(Math.max(lenSq, 1e-4));
    const overhangCm = tRaw < 0 ? -tRaw * len : tRaw > 1 ? (tRaw - 1) * len : 0;
    return { pos: [px, py, pz], xzSq, t, overhangCm };
  }

  private findBestSegment3D(pos: readonly [number, number, number]): {
    pos: [number, number, number];
    lineIndex: number;
    tangent: [number, number, number];
  } | null {
    const pool = this.walkable.length > 0 ? this.walkable : this.segments;
    let best: { pos: [number, number, number]; lineIndex: number; tangent: [number, number, number] } | null = null;
    let bestScore = Infinity;
    for (const s of pool) {
      if (!this.isWalkableSeg(s)) continue;
      const p = this.projectOnSeg(s, pos[0], pos[2]);
      const dy = pos[1] - p.pos[1];
      const score = p.xzSq + dy * dy * 6.25;
      if (score < bestScore) {
        bestScore = score;
        best = {
          pos: p.pos,
          lineIndex: s.line_num,
          tangent: this.segScreenRightTangent(s),
        };
      }
    }
    return best;
  }

  private hasLowerPlatformBelow(edgePos: readonly [number, number, number], outX: number, outZ: number, fromLine: number): boolean {
    const px = edgePos[0] + outX * 32;
    const pz = edgePos[2] + outZ * 32;
    for (const s of this.segments) {
      if (s.line_num === fromLine || !this.isWalkableSeg(s)) continue;
      const p = this.projectOnSeg(s, px, pz);
      if (p.xzSq <= 145 * 145 && Math.abs(p.pos[2] - edgePos[2]) <= 380 && p.pos[1] < edgePos[1] - 20) {
        return true;
      }
    }
    return false;
  }

  private stepGroundedRail(screenDs: number): { steppedOffLedge: boolean; hitWall: boolean } {
    let initSeg = this.segByNum(this.lineIndex);
    if (!initSeg || !this.isWalkableSeg(initSeg)) {
      const f = this.findBestSegment3D(this.pos);
      if (!f) return { steppedOffLedge: false, hitWall: false };
      this.pos = [...f.pos];
      this.lineIndex = f.lineIndex;
      this.tangent = f.tangent;
      initSeg = this.segByNum(this.lineIndex);
      if (!initSeg) return { steppedOffLedge: false, hitWall: false };
    }
    let seg: LineSegmentInput = initSeg;

    const proj = this.projectOnSeg(seg, this.pos[0], this.pos[2]);
    let t = proj.t;
    let rem = screenDs * (seg.end[0] - seg.start[0] < -1e-2 ? -1 : 1);

    for (let hop = 0; hop < 8; hop++) {
      const len = Math.max(1, Math.hypot(seg.end[0] - seg.start[0], seg.end[2] - seg.start[2]));
      const tNext = t + rem / len;
      if (tNext >= 0 && tNext <= 1) {
        this.pos = [
          seg.start[0] + (seg.end[0] - seg.start[0]) * tNext,
          seg.start[1] + (seg.end[1] - seg.start[1]) * tNext,
          seg.start[2] + (seg.end[2] - seg.start[2]) * tNext,
        ];
        this.lineIndex = seg.line_num;
        this.tangent = this.segScreenRightTangent(seg);
        return { steppedOffLedge: false, hitWall: false };
      }

      const crossedEnd = tNext > 1;
      const edge: [number, number, number] = crossedEnd ? [...seg.end] : [...seg.start];
      const excess = crossedEnd ? (tNext - 1) * len : -tNext * len;
      const linked: number = crossedEnd ? seg.next_line : seg.before_line;

      if (linked === -2) {
        this.pos = edge;
        this.lineIndex = seg.line_num;
        this.tangent = this.segScreenRightTangent(seg);
        return { steppedOffLedge: false, hitWall: true };
      }

      let nextSeg: LineSegmentInput | null = linked >= 0 ? this.segByNum(linked) : null;
      if (nextSeg && (!this.isWalkableSeg(nextSeg) || nextSeg.line_num === seg.line_num)) {
        nextSeg = null;
      }
      if (!nextSeg) {
        let bestD = 48;
        for (const cand of this.segments) {
          if (cand.line_num === seg.line_num || !this.isWalkableSeg(cand)) continue;
          const ds = Math.hypot(edge[0] - cand.start[0], edge[1] - cand.start[1], edge[2] - cand.start[2]);
          const de = Math.hypot(edge[0] - cand.end[0], edge[1] - cand.end[1], edge[2] - cand.end[2]);
          const d = Math.min(ds, de);
          if (d < bestD) {
            bestD = d;
            nextSeg = cand;
          }
        }
      }

      if (nextSeg) {
        const ds = Math.hypot(edge[0] - nextSeg.start[0], edge[1] - nextSeg.start[1], edge[2] - nextSeg.start[2]);
        const de = Math.hypot(edge[0] - nextSeg.end[0], edge[1] - nextSeg.end[1], edge[2] - nextSeg.end[2]);
        seg = nextSeg;
        if (ds <= de) {
          t = 0;
          rem = excess;
        } else {
          t = 1;
          rem = -excess;
        }
        continue;
      }

      const dx = seg.end[0] - seg.start[0];
      const dz = seg.end[2] - seg.start[2];
      const sl = Math.hypot(dx, dz) || 1;
      const outX = (crossedEnd ? 1 : -1) * (dx / sl);
      const outZ = (crossedEnd ? 1 : -1) * (dz / sl);
      if (this.hasLowerPlatformBelow(edge, outX, outZ, seg.line_num)) {
        const stepOff = Math.max(8, Math.min(28, excess));
        this.pos = [edge[0] + outX * stepOff, edge[1], edge[2] + outZ * stepOff];
        this.lineIndex = seg.line_num;
        this.tangent = this.segScreenRightTangent(seg);
        return { steppedOffLedge: true, hitWall: false };
      }

      this.pos = edge;
      this.lineIndex = seg.line_num;
      this.tangent = this.segScreenRightTangent(seg);
      return { steppedOffLedge: false, hitWall: true };
    }
    return { steppedOffLedge: false, hitWall: false };
  }

  private stepAirborneRail(
    prevPos: readonly [number, number, number],
    candX: number,
    candY: number,
    candZ: number,
    velY: number
  ): { landed: boolean; hitWall: boolean } {
    let bestLine = this.lineIndex;
    let bestPt: [number, number, number] = [candX, candY, candZ];
    let bestScore = Infinity;

    for (const s of this.segments) {
      if (!this.isWalkableSeg(s)) continue;
      const p = this.projectOnSeg(s, candX, candZ);
      if (Math.abs(p.pos[2] - prevPos[2]) > 380) continue;
      const score = p.xzSq + Math.abs(p.pos[1] - prevPos[1]) * 0.01;
      if (score < bestScore) {
        bestScore = score;
        bestLine = s.line_num;
        bestPt = p.pos;
      }
    }

    let confX = candX;
    let confZ = candZ;
    let hitWall = false;
    if (Number.isFinite(bestScore)) {
      const overshoot = Math.hypot(candX - bestPt[0], candZ - bestPt[2]);
      confX = bestPt[0];
      confZ = bestPt[2];
      if (overshoot > 2.0) {
        hitWall = true;
      }
    }

    if (velY <= 0) {
      let landedSeg: LineSegmentInput | null = null;
      let landedPt: [number, number, number] = [confX, candY, confZ];
      let bestSurfaceY = -Infinity;
      for (const s of this.segments) {
        if (!this.isWalkableSeg(s)) continue;
        const p = this.projectOnSeg(s, confX, confZ);
        if (p.overhangCm > 4.0) continue;
        if (Math.abs(p.pos[2] - prevPos[2]) > 380) continue;
        if (p.xzSq > 36 * 36) continue;
        const sy = p.pos[1];
        if (prevPos[1] >= sy - 18 && candY <= sy + 2 && sy > bestSurfaceY) {
          bestSurfaceY = sy;
          landedSeg = s;
          landedPt = [p.pos[0], sy, p.pos[2]];
        }
      }
      if (landedSeg) {
        this.pos = landedPt;
        this.lineIndex = landedSeg.line_num;
        this.tangent = this.segScreenRightTangent(landedSeg);
        return { landed: true, hitWall };
      }
    }

    this.pos = [confX, candY, confZ];
    this.lineIndex = bestLine;
    const hSeg = this.segByNum(bestLine);
    if (hSeg) this.tangent = this.segScreenRightTangent(hSeg);
    return { landed: false, hitWall };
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
    // Strictly respect authentic KOG Lua `REACT_TYPE` — NEVER force grounded skills to launch or knockdown!
    const reactionType: HitReactionKind = isAirAttack
      ? this.animClip === "JumpAttackX"
        ? "knockdown"
        : "air_juggle"
      : fd?.reaction_type ?? (isSkill ? "heavy" : this.comboStage === 2 ? "heavy" : "flinch");

    const launchVx = fd
      ? fd.back_speed_x
      : reactionType === "fly_knockdown"
        ? 1480
        : reactionType === "launch"
          ? 740
          : reactionType === "knockdown"
            ? 740
            : this.comboStage === 0
              ? 0
              : 420;
    const launchVy = fd
      ? fd.back_speed_y
      : reactionType === "launch"
        ? 1750
        : reactionType === "fly_knockdown"
          ? 1100
          : 0;
    const kdValue = fd
      ? fd.force_down
      : reactionType === "knockdown" || reactionType === "fly_knockdown"
        ? 100
        : isSkill
          ? 0
          : this.comboStage === 2
            ? 12
            : 7;
    const hitstopSecs = fd?.hitstop_secs ?? (isSkill ? 0.085 : 0.055);
    const hitType = fd?.hit_type ?? (isSkill || reactionType === "launch" ? "HT_SWORD_SLASH2" : "HT_SWORD_SLASH");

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
      hitstunSecs: isSkill ? 0.48 : this.comboStage >= 1 ? 0.38 : 0.34,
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

          // Strictly honor authentic KOG Lua `REACT_TYPE` & `FORCE_DOWN` (never artificially force grounded skills to launch/KD!)
          const effectiveReaction = playerHitbox.reactionType;
          const kdAdd = playerHitbox.kdValue;

          this.kdGauge = Math.min(FORCE_DOWN_GAGE_MAX, this.kdGauge + kdAdd);

          if (this.hp <= 0) {
            this.redScore += 1;
            npcKoTriggered = true;
            this.invulnerableSecs = 2.4;
            this.kdGauge = 0;
            this.juggleCount = 0;
            this.hitstopSecs = 0.1;
            this.velX = pushDir * 280;
            this.velY = 720;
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
              this.juggleCount >= 8 ||
              effectiveReaction === "knockdown" ||
              effectiveReaction === "fly_knockdown";

            if (forceKd) {
              // Authentic KOG `RT_FLY` (sweeping blow-away) vs `RT_DOWN` (crisp low ground knockdown!)
              const isFly = effectiveReaction === "fly_knockdown";
              this.kdBounced = false;
              const rawVx = Math.abs(playerHitbox.launchVx || (isFly ? 1480 : 740));
              this.velX = isFly
                ? pushDir * Math.max(260, Math.min(580, rawVx * 0.30))
                : pushDir * Math.max(150, Math.min(320, rawVx * 0.22));
              this.velY = isFly
                ? Math.max(760, Math.min(1120, Math.abs(playerHitbox.launchVy || 1100) * 0.78))
                : Math.abs(playerHitbox.launchVy) > 100
                  ? Math.max(560, Math.min(780, Math.abs(playerHitbox.launchVy) * 0.65))
                  : 620;
              this.onGround = false;
              this.hitstopSecs = Math.max(0.075, playerHitbox.hitstopSecs);
              npcReactionApplied = isFly ? "fly_knockdown" : "knockdown";
              npcReactionCallout = "KNOCKDOWN!";
              this.transition("knockdown_air", ["DamageAirDown", "DamageBigFront"], false, 2.0);
            } else if (!this.onGround || effectiveReaction === "air_juggle") {
              // Authentic KOG Mid-Air Juggle Pop (`DamageAirSmall`, eye-level juggle arc under G_ACCEL = 4000!)
              this.juggleCount += 1;
              const basePop =
                Math.abs(playerHitbox.launchVy) > 100
                  ? Math.max(680, Math.min(960, Math.abs(playerHitbox.launchVy) * 0.62))
                  : 840;
              const popVy = Math.max(460, Math.min(940, basePop - this.juggleCount * 55));
              this.velX = pushDir * Math.max(40, Math.min(145, Math.abs(playerHitbox.launchVx || 360) * 0.16));
              this.velY = popVy;
              this.onGround = false;
              this.hitstopSecs = Math.max(0.05, Math.min(0.08, playerHitbox.hitstopSecs));
              npcReactionApplied = "air_juggle";
              npcReactionCallout = "AIR COMBO!";
              this.transition("air_juggle", ["DamageAirSmall", "DamageAirUp", "DamageSmallFront"], false, 0.24);
            } else if (effectiveReaction === "launch") {
              // Authentic KOG `RT_UP` Ballistic Launcher (170..275cm eye-level PvP juggle arc!)
              this.juggleCount = 1;
              this.velX = pushDir * Math.max(65, Math.min(210, Math.abs(playerHitbox.launchVx || 740) * 0.18));
              this.velY = Math.max(1150, Math.min(1480, Math.abs(playerHitbox.launchVy || 1750) * 0.72));
              this.onGround = false;
              this.hitstopSecs = Math.max(0.065, playerHitbox.hitstopSecs);
              npcReactionApplied = "launch";
              npcReactionCallout = "LAUNCH!";
              this.transition("air_launch", ["DamageAirUp", "DamageAirSmall", "DamageBigFront"], false, 1.9);
            } else {
              // Grounded flinch or heavy stagger: true 0 recoil when Lua BSX=0 (`ComboZ1`/`ComboX1`), minimal step otherwise!
              const rawVx = Math.abs(playerHitbox.launchVx);
              this.velX = rawVx < 1 ? 0 : pushDir * Math.max(18, Math.min(72, rawVx * 0.08));
              this.hitstopSecs = Math.max(0.04, Math.min(0.085, playerHitbox.hitstopSecs));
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
      this.velX *= Math.exp(-28 * safeDt);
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
              (playerPose.juggle_count ?? 0) >= 8;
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

    // 3. Integrate Authoritative 2.5D Rail Topology, Ballistic Gravity, Wall Clamping & Elevation-Aware Pushbox
    if (!this.onGround) {
      const effGravity =
        this.aiState === "air_launch" || this.aiState === "air_juggle"
          ? BASE_LAUNCH_GRAVITY + this.juggleCount * JUGGLE_GRAVITY_STEP
          : this.aiState === "knockdown_air" || this.aiState === "ko"
            ? KNOCKDOWN_GRAVITY
            : GRAVITY;
      this.velY = Math.max(-MAX_FALL_SPEED, this.velY - effGravity * safeDt);
      const prevPos: [number, number, number] = [this.pos[0], this.pos[1], this.pos[2]];
      const candX = prevPos[0] + this.tangent[0] * this.velX * safeDt;
      const candY = prevPos[1] + this.velY * safeDt;
      const candZ = prevPos[2] + this.tangent[2] * this.velX * safeDt;
      const ares = this.stepAirborneRail(prevPos, candX, candY, candZ, this.velY);
      if (ares.hitWall) {
        this.velX = 0;
      }
      if (ares.landed) {
        if (this.aiState === "knockdown_air") {
          if (!this.kdBounced) {
            // Single authentic KOG ground micro-bounce on hard knockdown slam!
            this.kdBounced = true;
            this.velX *= 0.25;
            this.velY = 320;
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
      if (Math.abs(this.velX) > 1e-3) {
        const gres = this.stepGroundedRail(this.velX * safeDt);
        if (gres.hitWall) {
          this.velX = 0;
        } else if (gres.steppedOffLedge) {
          this.onGround = false;
          this.velY = -40;
          this.velX *= 0.72;
        }
      }
    }

    // Elevation-aware 2.5D body pushbox along the rail tangent (never pushes NPC out of bounds or across Z!)
    const playerDowned =
      playerPose.hit_reaction_phase === "down_ground" || playerPose.hit_reaction_phase === "stand_up";
    if (
      !this.isNpcDownOrRecovering() &&
      !playerDowned &&
      Math.abs(this.pos[1] - playerPose.pos[1]) < PUSHBOX_VERTICAL_BAND_CM &&
      Math.abs(this.pos[2] - playerPose.pos[2]) < 160
    ) {
      const sepAlong =
        (this.pos[0] - playerPose.pos[0]) * this.tangent[0] +
        (this.pos[2] - playerPose.pos[2]) * this.tangent[2];
      const absSep = Math.abs(sepAlong);
      if (absSep < MIN_FIGHTER_SEPARATION_CM) {
        const pushSign = sepAlong === 0 ? (this.isRight ? -1 : 1) : Math.sign(sepAlong);
        const pushAmt = pushSign * (MIN_FIGHTER_SEPARATION_CM - absSep);
        if (this.onGround) {
          this.stepGroundedRail(pushAmt);
        } else {
          const prevP: [number, number, number] = [this.pos[0], this.pos[1], this.pos[2]];
          this.stepAirborneRail(
            prevP,
            prevP[0] + this.tangent[0] * pushAmt,
            prevP[1],
            prevP[2] + this.tangent[2] * pushAmt,
            10 // keep airborne during horizontal push separation
          );
        }
        if (Math.sign(this.velX) === -pushSign) {
          this.velX = 0;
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
    if (stage === 0) {
      this.comboCycleCount += 1;
    }
    const groundChains = EPIC_GROUND_COMBO_CHAINS[this.spec.id] ?? [["ComboZ1"], ["ComboZ2"], ["ComboZ3"]];
    // Authentic Elsword PvP pacing: 75% grounded `ZZZ` combo pressure, 25% deliberate launcher mix-up!
    const useLauncherMixup = stage === 2 && this.comboCycleCount % 4 === 0;
    const clipChoices = useLauncherMixup
      ? EPIC_LAUNCHER_FINISHERS[this.spec.id] ?? ["ComboZ3"]
      : groundChains[Math.min(stage, groundChains.length - 1)] ?? ["ComboZ1"];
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
    this.skillCooldown = 8.5;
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
    const proj = this.findBestSegment3D(this.pos);
    if (proj) {
      this.pos[0] = proj.pos[0];
      this.pos[1] = proj.pos[1];
      this.pos[2] = proj.pos[2];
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

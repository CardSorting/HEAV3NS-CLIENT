/**
 * Pure, Deterministic Dynamic Auto-Rotating Skill Engine (`DynamicSkillRotator`).
 *
 * Eliminates mandatory Skill Tree (`K`) setup or 8-key memorization in 3D Sparring /
 * Roleplay Rooms by automatically organizing a hero's entire recovered skill kit into
 * 3 ergonomic action lanes (`FLOW`, `BURST`, `ULT`) that rotate dynamically as skills
 * are cast or placed on cooldown:
 *   - Lane 0 (`A` / Orb 1 — `FLOW`):  Low-MP combo openers & fast linkers
 *   - Lane 1 (`S` / Orb 2 — `BURST`): Mid-MP heavy breakers & launchers
 *   - Lane 2 (`D` / Orb 3 — `ULT`):   High-MP signature finishers & hyper skills
 *
 * Rotation guarantees:
 *   1. Post-cast auto-advance: Casting a lane's active skill smoothly advances to the next
 *      skill in that lane's cycle (confirmed via either direct trigger or WASM `action_seq`
 *      with zero double-advance).
 *   2. Cooldown-aware auto-promotion: If the active head skill is cooling down while another
 *      skill in the same lane is ready (or has materially shorter cooldown), that ready skill
 *      automatically rotates into the slot after a short visual settle beat.
 *   3. Zero empty lanes when any playable skill exists: Even sparse kits cleanly populate all
 *      visible lanes without duplicate wasted slots where possible.
 *   4. Zero DOM dependencies: Pure state machine fully testable in Node.
 */
import type { EquippedSlotInfo } from "./types.ts";
import type { PlayerPose } from "../wasm/coreBridge.ts";

export type DynamicSkillLaneRole = "FLOW" | "BURST" | "ULT";

export interface DynamicSkillLaneSpec {
  readonly laneIndex: 0 | 1 | 2;
  readonly keyLabel: "A" | "S" | "D";
  readonly roleLabel: DynamicSkillLaneRole;
}

export const DYNAMIC_SKILL_LANES: readonly DynamicSkillLaneSpec[] = Object.freeze([
  { laneIndex: 0, keyLabel: "A", roleLabel: "FLOW" },
  { laneIndex: 1, keyLabel: "S", roleLabel: "BURST" },
  { laneIndex: 2, keyLabel: "D", roleLabel: "ULT" },
]);

export interface DynamicLaneSnapshot {
  readonly laneIndex: 0 | 1 | 2;
  readonly keyLabel: "A" | "S" | "D";
  readonly roleLabel: DynamicSkillLaneRole;
  readonly active: EquippedSlotInfo | null;
  readonly next: EquippedSlotInfo | null;
  readonly queueIndex: number;
  readonly queueLength: number;
  readonly cooldownSecs: number;
  readonly mpChargePct: number;
  readonly canCast: boolean;
  readonly rotationSeq: number;
}

interface InternalLaneState {
  queue: EquippedSlotInfo[];
  cursor: number;
  rotationSeq: number;
  /** Elapsed time (s) until cooldown auto-promotion is allowed after a manual/cast advance. */
  settleTimerSecs: number;
}

const CAST_SETTLE_GRACE_SECS = 0.45;
const COOLDOWN_ACTIVE_EPS = 0.08;
const COOLDOWN_PROMOTE_MARGIN_SECS = 0.6;

/** Shortens verbose skill titles cleanly for compact combat orb pills (e.g. "Armageddon Blade" -> "Armageddon"). */
export function formatCompactSkillLabel(name: string): string {
  const clean = name.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
  if (clean.length <= 13) return clean;
  const words = clean.split(" ");
  if (words.length >= 2 && `${words[0]} ${words[1]}`.length <= 14) {
    return `${words[0]} ${words[1]}`;
  }
  return words[0]!.length <= 13 ? words[0]! : `${clean.slice(0, 11)}…`;
}

/**
 * Pure partitioning algorithm distributing a hero's playable skills across 3 dynamic
 * lanes (`FLOW`, `BURST`, `ULT`) ordered by MP cost, guaranteeing zero dead lanes.
 */
export function partitionSkillsIntoDynamicLanes(
  deck: readonly EquippedSlotInfo[]
): [EquippedSlotInfo[], EquippedSlotInfo[], EquippedSlotInfo[]] {
  // Filter to strictly recovered, playable skills and deduplicate by playableSlot
  const seenPlayable = new Set<number>();
  const playable: EquippedSlotInfo[] = [];
  for (const s of deck) {
    if (!s || s.recovered === false || s.playableSlot < 1 || s.playableSlot > 8) continue;
    if (seenPlayable.has(s.playableSlot)) continue;
    seenPlayable.add(s.playableSlot);
    playable.push(s);
  }

  if (playable.length === 0) {
    return [[], [], []];
  }

  // Sort ascending by MP cost (tie-break by cooldown then original HUD slot index for determinism)
  const sorted = [...playable].sort(
    (a, b) =>
      a.mpCost - b.mpCost ||
      (a.cooldown ?? 0) - (b.cooldown ?? 0) ||
      a.hudSlotIndex - b.hudSlotIndex
  );

  if (sorted.length === 1) {
    return [[sorted[0]!], [sorted[0]!], [sorted[0]!]];
  }
  if (sorted.length === 2) {
    return [[sorted[0]!], [sorted[1]!], [sorted[1]!, sorted[0]!]];
  }
  if (sorted.length === 3) {
    return [[sorted[0]!], [sorted[1]!], [sorted[2]!]];
  }

  // For 4..8 skills, partition cleanly into 3 balanced MP tiers:
  //   - ULT gets the top ~1/3 highest-MP finishers (at least 1, up to 2..3)
  //   - FLOW gets the lowest ~1/3 fast openers (at least 1)
  //   - BURST gets the middle core breakers (at least 1)
  const n = sorted.length;
  const flowCount = Math.max(1, Math.ceil(n / 3));
  const ultCount = Math.max(1, Math.floor(n / 3));
  const burstCount = Math.max(1, n - flowCount - ultCount);

  const flow = sorted.slice(0, flowCount);
  const burst = sorted.slice(flowCount, flowCount + burstCount);
  // Present the most iconic finisher (highest MP or signature) first in ULT, rotating through finishers
  const ult = sorted.slice(flowCount + burstCount).reverse();

  return [flow, burst, ult];
}

export class DynamicSkillRotator {
  private readonly lanes: [InternalLaneState, InternalLaneState, InternalLaneState] = [
    { queue: [], cursor: 0, rotationSeq: 0, settleTimerSecs: 0 },
    { queue: [], cursor: 0, rotationSeq: 0, settleTimerSecs: 0 },
    { queue: [], cursor: 0, rotationSeq: 0, settleTimerSecs: 0 },
  ];

  private lastObservedActionSeq = -1;
  private lastMp = 300;
  private lastCooldowns: number[] = [0, 0, 0, 0, 0, 0, 0, 0];
  private pendingCastLane: { laneIndex: 0 | 1 | 2; playableSlot: number; expiresAt: number } | null = null;
  private elapsedSecs = 0;

  /** Replaces the hero/class skill deck and rebuilds all 3 auto-rotating lanes deterministically. */
  public setDeck(slots: readonly EquippedSlotInfo[]): void {
    const partitioned = partitionSkillsIntoDynamicLanes(slots);
    for (let i = 0; i < 3; i++) {
      const lane = this.lanes[i]!;
      lane.queue = partitioned[i]!;
      lane.cursor = 0;
      lane.settleTimerSecs = 0;
      lane.rotationSeq += 1;
    }
    this.pendingCastLane = null;
  }

  /** Returns the currently active `EquippedSlotInfo` for a lane (0..2), or null if empty. */
  public getActiveSkill(laneIndex: 0 | 1 | 2): EquippedSlotInfo | null {
    const lane = this.lanes[laneIndex];
    if (!lane || lane.queue.length === 0) return null;
    return lane.queue[lane.cursor % lane.queue.length] ?? null;
  }

  /**
   * Resolves a player tap/keypress on lane `laneIndex` (`0=A`, `1=S`, `2=D`).
   * Picks the active skill (or automatically falls back to another ready skill in the same
   * lane if the head skill is cooling down), records a pending cast confirmation, and returns
   * the `playableSlot` (`1..8`) to dispatch to WASM.
   */
  public resolveLaneTrigger(
    laneIndex: 0 | 1 | 2
  ): { playableSlot: number; skill: EquippedSlotInfo } | null {
    const lane = this.lanes[laneIndex];
    if (!lane || lane.queue.length === 0) return null;

    // Prefer current head if ready; otherwise auto-pick first ready & affordable skill in this lane
    let chosenIdx = lane.cursor % lane.queue.length;
    const head = lane.queue[chosenIdx]!;
    if (!this.isSkillReadyAndAffordable(head)) {
      const readyIdx = this.findBestAvailableIndex(lane, chosenIdx);
      if (readyIdx !== -1) {
        chosenIdx = readyIdx;
        lane.cursor = readyIdx;
        lane.rotationSeq += 1;
      }
    }

    const chosen = lane.queue[chosenIdx]!;
    this.pendingCastLane = {
      laneIndex,
      playableSlot: chosen.playableSlot,
      expiresAt: this.elapsedSecs + 0.35,
    };
    return { playableSlot: chosen.playableSlot, skill: chosen };
  }

  /**
   * Advances the rotator from the live authoritative WASM `PlayerPose`:
   *   - Detects confirmed skill casts (via `action_seq` + matching clip/slot or newly started cooldown)
   *     and advances that lane cleanly to the next skill in its cycle.
   *   - Automatically promotes a ready skill inside a lane whenever its active head is on cooldown.
   */
  public syncPose(pose: PlayerPose, dt: number): boolean {
    const safeDt = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0));
    this.elapsedSecs += safeDt;
    const prevCooldowns = this.lastCooldowns;
    const nextCooldowns = Array.from({ length: 8 }, (_, idx) => pose.cooldowns[idx] ?? 0);
    this.lastMp = pose.mp;

    let anyRotated = false;

    for (const lane of this.lanes) {
      if (lane.settleTimerSecs > 0) {
        lane.settleTimerSecs = Math.max(0, lane.settleTimerSecs - safeDt);
      }
    }

    if (this.pendingCastLane && this.elapsedSecs > this.pendingCastLane.expiresAt) {
      this.pendingCastLane = null;
    }

    // 1. Detect freshly triggered cooldowns (authoritative proof a playableSlot was actually cast!)
    const newlyCastPlayableSlots = new Set<number>();
    for (let idx = 0; idx < 8; idx++) {
      if (nextCooldowns[idx]! > prevCooldowns[idx]! + 0.25) {
        newlyCastPlayableSlots.add(idx + 1);
      }
    }

    // Also confirm via WASM action_seq + recoveredClip match (covers 0-cooldown actives!)
    const actionChanged = pose.action_seq !== this.lastObservedActionSeq;
    this.lastObservedActionSeq = pose.action_seq;

    for (let li = 0 as 0 | 1 | 2; li < 3; li = (li + 1) as 0 | 1 | 2) {
      const lane = this.lanes[li]!;
      if (lane.queue.length <= 1) continue;

      const active = lane.queue[lane.cursor % lane.queue.length]!;
      const confirmedByCd = newlyCastPlayableSlots.has(active.playableSlot);
      const confirmedByPending =
        actionChanged &&
        this.pendingCastLane?.laneIndex === li &&
        this.pendingCastLane.playableSlot === active.playableSlot &&
        Boolean(pose.active_action_name);
      const confirmedByClip =
        actionChanged &&
        Boolean(active.recoveredClip) &&
        pose.anim_clip === active.recoveredClip;

      if (confirmedByCd || confirmedByPending || confirmedByClip) {
        this.advanceLane(lane);
        if (this.pendingCastLane?.laneIndex === li) {
          this.pendingCastLane = null;
        }
        anyRotated = true;
      }
    }

    this.lastCooldowns = nextCooldowns;

    // 2. Cooldown-aware auto-promotion: if a lane's active skill is still cooling down
    //    and another skill in that lane is ready (or significantly sooner), promote it!
    for (const lane of this.lanes) {
      if (lane.queue.length <= 1 || lane.settleTimerSecs > 0) continue;
      const curIdx = lane.cursor % lane.queue.length;
      const head = lane.queue[curIdx]!;
      const headCd = this.getSkillCooldown(head);
      if (headCd <= COOLDOWN_ACTIVE_EPS) continue;

      const betterIdx = this.findBestAvailableIndex(lane, curIdx);
      if (betterIdx !== -1 && betterIdx !== curIdx) {
        const betterCd = this.getSkillCooldown(lane.queue[betterIdx]!);
        if (betterCd <= COOLDOWN_ACTIVE_EPS || betterCd + COOLDOWN_PROMOTE_MARGIN_SECS < headCd) {
          lane.cursor = betterIdx;
          lane.rotationSeq += 1;
          lane.settleTimerSecs = CAST_SETTLE_GRACE_SECS;
          anyRotated = true;
        }
      }
    }

    return anyRotated;
  }

  /** Returns immutable snapshots for all 3 dynamic skill lanes (`FLOW`, `BURST`, `ULT`). */
  public getSnapshots(): [DynamicLaneSnapshot, DynamicLaneSnapshot, DynamicLaneSnapshot] {
    return DYNAMIC_SKILL_LANES.map((spec) => {
      const lane = this.lanes[spec.laneIndex]!;
      const len = lane.queue.length;
      const idx = len > 0 ? lane.cursor % len : 0;
      const active = len > 0 ? lane.queue[idx]! : null;
      const next = len > 1 ? lane.queue[(idx + 1) % len]! : null;
      const cd = active ? this.getSkillCooldown(active) : 0;
      const cost = active ? Math.max(0, active.mpCost) : 0;
      const mpChargePct =
        !active ? 0 : cost <= 0 ? 100 : Math.max(0, Math.min(100, (this.lastMp / cost) * 100));
      const canCast = Boolean(active && cd <= COOLDOWN_ACTIVE_EPS && this.lastMp + 0.01 >= cost);
      return {
        laneIndex: spec.laneIndex,
        keyLabel: spec.keyLabel,
        roleLabel: spec.roleLabel,
        active,
        next,
        queueIndex: idx,
        queueLength: len,
        cooldownSecs: cd,
        mpChargePct,
        canCast,
        rotationSeq: lane.rotationSeq,
      };
    }) as [DynamicLaneSnapshot, DynamicLaneSnapshot, DynamicLaneSnapshot];
  }

  private advanceLane(lane: InternalLaneState): void {
    if (lane.queue.length <= 1) return;
    const prevIdx = lane.cursor % lane.queue.length;
    const nextIdx = (prevIdx + 1) % lane.queue.length;

    // Prefer immediate next skill in cycle if ready; otherwise search forward for a ready skill
    let targetIdx = nextIdx;
    if (this.getSkillCooldown(lane.queue[nextIdx]!) > COOLDOWN_ACTIVE_EPS) {
      const readyIdx = this.findBestAvailableIndex(lane, prevIdx);
      if (readyIdx !== -1 && readyIdx !== prevIdx) {
        targetIdx = readyIdx;
      }
    }

    lane.cursor = targetIdx;
    lane.rotationSeq += 1;
    lane.settleTimerSecs = CAST_SETTLE_GRACE_SECS;
  }

  private getSkillCooldown(skill: EquippedSlotInfo): number {
    const idx = skill.playableSlot - 1;
    return idx >= 0 && idx < this.lastCooldowns.length ? (this.lastCooldowns[idx] ?? 0) : 0;
  }

  private isSkillReadyAndAffordable(skill: EquippedSlotInfo): boolean {
    return (
      this.getSkillCooldown(skill) <= COOLDOWN_ACTIVE_EPS &&
      this.lastMp + 0.01 >= Math.max(0, skill.mpCost)
    );
  }

  private findBestAvailableIndex(lane: InternalLaneState, excludeIdx: number): number {
    const len = lane.queue.length;
    // Pass 1: ready AND affordable, scanning cyclically forward from excludeIdx
    for (let step = 1; step <= len; step++) {
      const idx = (excludeIdx + step) % len;
      if (idx === excludeIdx) continue;
      if (this.isSkillReadyAndAffordable(lane.queue[idx]!)) return idx;
    }
    // Pass 2: off cooldown even if currently building MP
    for (let step = 1; step <= len; step++) {
      const idx = (excludeIdx + step) % len;
      if (idx === excludeIdx) continue;
      if (this.getSkillCooldown(lane.queue[idx]!) <= COOLDOWN_ACTIVE_EPS) return idx;
    }
    // Pass 3: shortest remaining cooldown
    let bestIdx = -1;
    let bestCd = Number.POSITIVE_INFINITY;
    for (let step = 1; step <= len; step++) {
      const idx = (excludeIdx + step) % len;
      if (idx === excludeIdx) continue;
      const cd = this.getSkillCooldown(lane.queue[idx]!);
      if (cd < bestCd) {
        bestCd = cd;
        bestIdx = idx;
      }
    }
    return bestIdx;
  }
}

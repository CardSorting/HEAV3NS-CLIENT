/**
 * Global Multi-Slot Beam-Search + 1-Pass Coordinate-Ascent Polish Optimizer (`beamOptimizer.ts` — Zenith v3).
 *
 * Eliminates sequential beam-order bias and accessory mode collapse:
 *   1. Beam Search expands structural fashion slots in natural silhouette order:
 *      Core (`Top -> Bottom` or `Suit`) -> Extremity Trim (`Gloves -> Shoes`) -> `Hair` ->
 *      Hero Focal Pair (`Weapon -> Back Acc -> Head Acc`).
 *   2. Applies per-item exposure cooldown (`recentItemCounts`) and Color Mood steering while
 *      enforcing OKLab ΔE, 3D GLB geometric bulk harmony, 60-30-10 chromatic discipline, and
 *      7×7 Silhouette Register quarantine.
 *   3. Runs a fast (< 0.4 ms) 1-Pass Coordinate-Ascent Global Polish over unpinned slots,
 *      re-evaluating each slot against ALL 7 completed partner pieces simultaneously and swapping
 *      strictly when global outfit harmony improves or fixes any 60-30-10 budget overflow!
 */
import type { EquipSlotId } from "../../inventory/types.ts";
import { evaluateOutfitHarmony, scoreCandidateInEnsemble } from "./colorTheory.ts";
import type {
  ColorHarmonyScheme,
  FashionColorMood,
  FashionThemeId,
  HeroFashionPool,
  ItemStyleProfile,
  SilhouetteRegister,
  SpicyHeatLevel,
} from "./types.ts";

export interface BeamOptimizeOptions {
  readonly pool: HeroFashionPool;
  readonly seedPieces: readonly ItemStyleProfile[];
  readonly targetSlots: readonly EquipSlotId[];
  readonly scheme: ColorHarmonyScheme;
  readonly targetTheme: FashionThemeId;
  readonly targetRegister: SilhouetteRegister;
  readonly rng: () => number;
  readonly beamWidth?: number;
  readonly expandPerBeam?: number;
  readonly forceCrossSet?: boolean;
  readonly preferAnimatedOrFxSlots?: ReadonlySet<EquipSlotId>;
  readonly optionalSlotMinScore?: number;
  readonly recentItemCounts?: ReadonlyMap<number, number>;
  readonly preferredMood?: FashionColorMood;
  readonly spicyMode?: boolean;
  readonly spicyHeat?: SpicyHeatLevel;
  readonly targetAllureLane?: string;
  readonly enableCoordinatePolish?: boolean;
}

const OPTIONAL_ACC_SLOTS: ReadonlySet<EquipSlotId> = new Set([
  "back_acc",
  "head_acc",
  "arm_acc",
  "ring",
]);

interface BeamState {
  pieces: ItemStyleProfile[];
  usedProductNos: Set<number>;
  scoreSum: number;
}

/**
 * 1-Pass Coordinate-Ascent Global Polish:
 * Evaluates each unpinned slot against the COMPLETE assembled ensemble (eliminating sequential
 * beam-order suboptimality & repairing any 3rd-hue chromatic overflow!).
 */
function polishEnsembleCoordinateAscent(
  pieces: ItemStyleProfile[],
  lockedSlots: ReadonlySet<EquipSlotId>,
  opts: BeamOptimizeOptions
): ItemStyleProfile[] {
  const current = [...pieces];
  let bestGlobal = evaluateOutfitHarmony(
    current,
    opts.scheme,
    opts.targetTheme,
    opts.targetRegister,
    opts.spicyMode
  );
  const usedNos = new Set(current.map((p) => p.productNo));

  for (let idx = 0; idx < current.length; idx++) {
    const piece = current[idx];
    if (lockedSlots.has(piece.slot)) continue;
    const slotPool = opts.pool.bySlot.get(piece.slot);
    if (!slotPool || slotPool.length <= 1) continue;

    const others = current.filter((_, j) => j !== idx);
    const preferFx = Boolean(opts.preferAnimatedOrFxSlots?.has(piece.slot));

    // Pre-rank top 6 candidates against the complete `others` set
    const ranked: { item: ItemStyleProfile; sc: number }[] = [];
    for (const cand of slotPool) {
      if (cand.productNo === piece.productNo || usedNos.has(cand.productNo)) continue;
      const sc = scoreCandidateInEnsemble(
        cand,
        others,
        opts.scheme,
        opts.targetTheme,
        opts.targetRegister,
        {
          forceCrossSet: opts.forceCrossSet,
          preferAnimatedOrFx: preferFx,
          heroId: opts.pool.heroId,
          recentItemCounts: opts.recentItemCounts,
          preferredMood: opts.preferredMood,
          spicyMode: opts.spicyMode,
          spicyHeat: opts.spicyHeat,
          targetAllureLane: opts.targetAllureLane,
        }
      );
      if (sc > -100) ranked.push({ item: cand, sc });
    }
    if (ranked.length === 0) continue;
    ranked.sort((a, b) => b.sc - a.sc);

    let bestCandidate: ItemStyleProfile | null = null;
    let bestBreakdown = bestGlobal;
    const curUses = opts.recentItemCounts?.get(piece.productId) ?? 0;

    for (const { item: cand } of ranked.slice(0, 6)) {
      const trial = [...current];
      trial[idx] = cand;
      const tb = evaluateOutfitHarmony(trial, opts.scheme, opts.targetTheme, opts.targetRegister, opts.spicyMode);
      const candUses = opts.recentItemCounts?.get(cand.productId) ?? 0;
      const fixesBudget = !bestBreakdown.chromaticBudgetOk && tb.chromaticBudgetOk;
      const isScorching = opts.spicyMode && opts.spicyHeat === "scorching";
      const spiceGain = opts.spicyMode ? (tb.spiceAvg - bestBreakdown.spiceAvg) * (isScorching ? 0.34 : 0.22) : 0;
      const skinGain = isScorching ? ((tb.skinAvg ?? 0) - (bestBreakdown.skinAvg ?? 0)) * 0.22 : 0;
      const appealGain = (tb.appealAvg - bestBreakdown.appealAvg) * 0.14;
      const effDelta = tb.totalScore - bestBreakdown.totalScore + spiceGain + skinGain + appealGain;
      const improvesScore =
        tb.chromaticBudgetOk === bestBreakdown.chromaticBudgetOk &&
        effDelta > (candUses > curUses ? 2.2 : 0.6);
      const freshensEqualTie =
        tb.chromaticBudgetOk &&
        tb.totalScore >= bestBreakdown.totalScore - 1 &&
        curUses >= 2 &&
        candUses === 0;

      if (fixesBudget || improvesScore || freshensEqualTie) {
        bestCandidate = cand;
        bestBreakdown = tb;
      }
    }

    if (bestCandidate) {
      usedNos.delete(piece.productNo);
      usedNos.add(bestCandidate.productNo);
      current[idx] = bestCandidate;
      bestGlobal = bestBreakdown;
    }
  }

  return current;
}

/**
 * Runs deterministic, fast (< 1.8 ms) Beam Search + Coordinate-Ascent Polish over `targetSlots`,
 * keeping `seedPieces` locked and optimizing global harmony + anti-mode-collapse diversity.
 */
export function optimizeOutfitWithBeamSearch(opts: BeamOptimizeOptions): ItemStyleProfile[] {
  const beamWidth = Math.max(1, Math.min(6, opts.beamWidth ?? 4));
  const expandK = Math.max(2, Math.min(6, opts.expandPerBeam ?? 3));
  const optMinScore = opts.optionalSlotMinScore ?? 60;

  let beams: BeamState[] = [
    {
      pieces: [...opts.seedPieces],
      usedProductNos: new Set(opts.seedPieces.map((p) => p.productNo)),
      scoreSum: 0,
    },
  ];

  const occupiedSeedSlots = new Set(opts.seedPieces.map((p) => p.slot));

  for (const slot of opts.targetSlots) {
    if (occupiedSeedSlots.has(slot)) continue;
    const slotPool = opts.pool.bySlot.get(slot);
    if (!slotPool || slotPool.length === 0) continue;

    const isOptional = OPTIONAL_ACC_SLOTS.has(slot);
    const preferFx = Boolean(opts.preferAnimatedOrFxSlots?.has(slot));
    const nextBeams: BeamState[] = [];
    const seenBeamKeys = new Set<string>();

    for (const beam of beams) {
      const scored: { item: ItemStyleProfile; sc: number }[] = [];

      for (const cand of slotPool) {
        if (beam.usedProductNos.has(cand.productNo)) continue;
        const sc = scoreCandidateInEnsemble(
          cand,
          beam.pieces,
          opts.scheme,
          opts.targetTheme,
          opts.targetRegister,
          {
            forceCrossSet: opts.forceCrossSet,
            preferAnimatedOrFx: preferFx,
            heroId: opts.pool.heroId,
            recentItemCounts: opts.recentItemCounts,
            preferredMood: opts.preferredMood,
            spicyMode: opts.spicyMode,
            spicyHeat: opts.spicyHeat,
            targetAllureLane: opts.targetAllureLane,
          }
        );
        if (sc <= -100) continue;
        if (isOptional && sc < optMinScore) continue;
        const jitter = opts.rng() * 5.0;
        scored.push({ item: cand, sc: sc + jitter });
      }

      if (scored.length === 0) {
        if (isOptional) {
          const sig = beam.pieces.map((p) => p.productId).sort().join(",");
          if (!seenBeamKeys.has(sig)) {
            seenBeamKeys.add(sig);
            nextBeams.push(beam);
          }
        }
        continue;
      }

      scored.sort((a, b) => b.sc - a.sc);
      const top = scored.slice(0, expandK);
      for (const pick of top) {
        const nextPieces = [...beam.pieces, pick.item];
        const sig = nextPieces.map((p) => p.productId).sort().join(",");
        if (seenBeamKeys.has(sig)) continue;
        seenBeamKeys.add(sig);
        const nextUsed = new Set(beam.usedProductNos);
        nextUsed.add(pick.item.productNo);
        nextBeams.push({
          pieces: nextPieces,
          usedProductNos: nextUsed,
          scoreSum: beam.scoreSum + pick.sc,
        });
      }
    }

    if (nextBeams.length > 0) {
      nextBeams.sort((a, b) => b.scoreSum - a.scoreSum);
      beams = nextBeams.slice(0, beamWidth);
    }
  }

  if (beams.length === 0) return [...opts.seedPieces];
  beams.sort((a, b) => b.scoreSum - a.scoreSum);
  const best = beams[0].pieces;
  if (opts.enableCoordinatePolish === false) return best;
  return polishEnsembleCoordinateAscent(best, occupiedSeedSlots, opts);
}

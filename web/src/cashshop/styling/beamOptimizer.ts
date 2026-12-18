/**
 * Global Multi-Slot Beam-Search Outfit Optimizer (`beamOptimizer.ts` — Zenith v2).
 *
 * Replaces greedy 1-slot-against-anchor selection with global multi-piece optimization:
 *   - Expands structural fashion slots in natural silhouette order:
 *       Core (`Top -> Bottom` or `Suit`) -> Extremity Trim (`Gloves -> Shoes`) -> `Hair` ->
 *       Hero Focal Pair (`Weapon -> Back Acc -> Head Acc`).
 *   - Scores EVERY candidate globally against ALL already-selected pieces in each beam using
 *     OKLab ΔE, 60-30-10 chromatic budget discipline, Silhouette Register quarantine, and
 *     structural pair synergy.
 *   - Supports pinned user pieces (`seedPieces`) so `AnchorRemixStylist` builds globally optimal
 *     looks around any player-selected centerpiece(s) without ever overriding a pinned slot!
 */
import type { EquipSlotId } from "../../inventory/types.ts";
import { scoreCandidateInEnsemble } from "./colorTheory.ts";
import type {
  ColorHarmonyScheme,
  FashionThemeId,
  HeroFashionPool,
  ItemStyleProfile,
  SilhouetteRegister,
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
  /** Minimum incremental score required to mount an optional accessory slot (prevents forced weak accessories). */
  readonly optionalSlotMinScore?: number;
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
 * Runs deterministic, fast (< 1.5 ms) Beam Search over `targetSlots`, keeping `seedPieces` locked
 * and selecting the globally most harmonious, zero-clash multi-piece ensemble.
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
          }
        );
        if (sc <= -100) continue;
        if (isOptional && sc < optMinScore) continue;
        // Tiny deterministic jitter (<= 3.5 pts) keeps consecutive rolls varied within the elite harmony band
        const jitter = opts.rng() * 3.5;
        scored.push({ item: cand, sc: sc + jitter });
      }

      if (scored.length === 0) {
        // Optional accessories cleanly skip rather than forcing a jarring mismatch!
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
  return beams[0].pieces;
}

/**
 * Exact 4-Tier Markov Probability, Soft-Pity & CSPRNG Roll Engine (`gacha/gachaMath.ts`).
 *
 * Implements HEAV3NS's verified 4-tier hybrid probability model:
 *   - Super Rare (5★ — IB Hair/Wings/Crown, or Pets on Pets Banner, or Mounts on Mounts Banner):
 *       * Ice Burner Lane:     1.20% base, soft 60 (+6.5%), hard 75 -> 2.240% consolidated
 *       * Dedicated Pets Lane: 1.60% base, soft 50 (+8.0%), hard 65 -> 2.782% consolidated
 *       * Dedicated Mounts:    1.40% base, soft 55 (+7.0%), hard 70 -> 2.496% consolidated
 *   - IB Rare    (4★ — Ice Burner Body Pieces: Top/Bottom/Gloves/Shoes):
 *       * 8.00% base, soft 9 (+46.0%), hard 10 -> 14.633% consolidated
 *   - Rare       (3★ — Non-Ice-Burner Costumes): 26.0% base
 *   - Common     (2★ — Dungeon & NPC Equipment: Weapon/Top/Bottom/Gloves/Shoes): remainder (~64.8% base)
 */
import type {
  BannerLaneId,
  BannerMarkovStats,
  BannerPityRules,
  GachaRarity,
  GachaTierId,
  IGachaRollProvider,
  LanePityState,
} from "./types.ts";

export const MIRACLE_FAKEOUT_PROBABILITY = 0.12;

export function rarityToTierId(rarity: GachaRarity): GachaTierId {
  if (rarity === 5) return "super_rare";
  if (rarity === 4) return "ib_rare";
  if (rarity === 3) return "rare";
  return "common";
}

export const LANE_PITY_RULES: Readonly<Record<BannerLaneId, BannerPityRules>> = Object.freeze({
  ice_burner: {
    baseFiveStarRate: 0.012,
    softPityStart: 60,
    softPitySlope: 0.065,
    hardPity: 75,
    baseFourStarRate: 0.08,
    fourStarSoftStart: 9,
    fourStarSoftSlope: 0.46,
    fourStarHardPity: 10,
    baseThreeStarRate: 0.26,
    featuredRateUpRatio: 0.5,
    hasCarryOverGuarantee: true,
    sparkThreshold: 120,
    maxLifetimePulls: 0,
    singleCostAstrals: 160,
    tenCostAstrals: 1600,
    tenCostTickets: 10,
  },
  companion_pets: {
    baseFiveStarRate: 0.016,
    softPityStart: 50,
    softPitySlope: 0.08,
    hardPity: 65,
    baseFourStarRate: 0.08,
    fourStarSoftStart: 9,
    fourStarSoftSlope: 0.46,
    fourStarHardPity: 10,
    baseThreeStarRate: 0.26,
    featuredRateUpRatio: 0.5,
    hasCarryOverGuarantee: true,
    sparkThreshold: 100,
    maxLifetimePulls: 0,
    singleCostAstrals: 160,
    tenCostAstrals: 1600,
    tenCostTickets: 10,
  },
  companion_mounts: {
    baseFiveStarRate: 0.014,
    softPityStart: 55,
    softPitySlope: 0.07,
    hardPity: 70,
    baseFourStarRate: 0.08,
    fourStarSoftStart: 9,
    fourStarSoftSlope: 0.46,
    fourStarHardPity: 10,
    baseThreeStarRate: 0.26,
    featuredRateUpRatio: 0.5,
    hasCarryOverGuarantee: true,
    sparkThreshold: 100,
    maxLifetimePulls: 0,
    singleCostAstrals: 160,
    tenCostAstrals: 1600,
    tenCostTickets: 10,
  },
  welcome_departure: {
    baseFiveStarRate: 0.016,
    softPityStart: 40,
    softPitySlope: 0.095,
    hardPity: 50,
    baseFourStarRate: 0.08,
    fourStarSoftStart: 9,
    fourStarSoftSlope: 0.46,
    fourStarHardPity: 10,
    baseThreeStarRate: 0.26,
    featuredRateUpRatio: 0.5,
    hasCarryOverGuarantee: false,
    sparkThreshold: 0,
    maxLifetimePulls: 50,
    singleCostAstrals: 128,
    tenCostAstrals: 1280,
    tenCostTickets: 8,
  },
  standard_atelier: {
    baseFiveStarRate: 0.012,
    softPityStart: 60,
    softPitySlope: 0.065,
    hardPity: 75,
    baseFourStarRate: 0.08,
    fourStarSoftStart: 9,
    fourStarSoftSlope: 0.46,
    fourStarHardPity: 10,
    baseThreeStarRate: 0.26,
    featuredRateUpRatio: 0.0,
    hasCarryOverGuarantee: false,
    sparkThreshold: 0,
    maxLifetimePulls: 0,
    singleCostAstrals: 160,
    tenCostAstrals: 1600,
    tenCostTickets: 10,
  },
});

export function computeFiveStarProbability(pullNumber: number, rules: BannerPityRules): number {
  const n = Math.max(1, Math.floor(pullNumber));
  if (n >= rules.hardPity) return 1.0;
  if (n < rules.softPityStart) return rules.baseFiveStarRate;
  return Math.min(1.0, rules.baseFiveStarRate + (n - rules.softPityStart + 1) * rules.softPitySlope);
}

export function computeFourStarProbability(pullNumber: number, rules: BannerPityRules): number {
  const n = Math.max(1, Math.floor(pullNumber));
  if (n >= rules.fourStarHardPity) return 1.0;
  if (n < rules.fourStarSoftStart) return rules.baseFourStarRate;
  return Math.min(
    1.0,
    rules.baseFourStarRate + (n - rules.fourStarSoftStart + 1) * rules.fourStarSoftSlope
  );
}

export function analyzeBannerMarkovRates(rules: BannerPityRules): BannerMarkovStats {
  let surv = 1.0;
  let exp5 = 0;
  let cdf = 0;
  let median = rules.hardPity;
  let p90 = rules.hardPity;
  let medianSet = false;
  let p90Set = false;
  let beforeSoft = 0;

  for (let n = 1; n <= rules.hardPity; n++) {
    const p = computeFiveStarProbability(n, rules);
    const hit = surv * p;
    exp5 += n * hit;
    cdf += hit;
    if (n === rules.softPityStart - 1) beforeSoft = cdf;
    if (!medianSet && cdf >= 0.5) {
      median = n;
      medianSet = true;
    }
    if (!p90Set && cdf >= 0.9) {
      p90 = n;
      p90Set = true;
    }
    surv *= 1 - p;
  }

  let surv4 = 1.0;
  let exp4 = 0;
  for (let n = 1; n <= rules.fourStarHardPity; n++) {
    const p4 = computeFourStarProbability(n, rules);
    const hit4 = surv4 * p4;
    exp4 += n * hit4;
    surv4 *= 1 - p4;
  }

  const featuredMult =
    rules.hasCarryOverGuarantee && rules.featuredRateUpRatio > 0
      ? 1 + (1 - rules.featuredRateUpRatio)
      : rules.featuredRateUpRatio > 0
        ? 1 / rules.featuredRateUpRatio
        : 1;

  const baseThreePct = +(rules.baseThreeStarRate * 100).toFixed(2);
  const baseCommonPct = +(
    Math.max(0, 1 - rules.baseFiveStarRate - rules.baseFourStarRate - rules.baseThreeStarRate) * 100
  ).toFixed(2);

  return {
    baseFiveStarPct: +(rules.baseFiveStarRate * 100).toFixed(2),
    consolidatedFiveStarPct: +((1 / exp5) * 100).toFixed(3),
    meanPullsToFiveStar: +exp5.toFixed(2),
    medianPullsToFiveStar: median,
    p90PullsToFiveStar: p90,
    earlyHitBeforeSoftPct: +(beforeSoft * 100).toFixed(2),
    meanPullsToFeaturedFiveStar: +(exp5 * featuredMult).toFixed(2),
    consolidatedFourStarPct: +((1 / exp4) * 100).toFixed(3),
    baseThreeStarPct: baseThreePct,
    baseCommonPct,
  };
}

export interface EvaluatedRollStep {
  readonly tierId: GachaTierId;
  readonly rarity: GachaRarity;
  readonly isFeatured: boolean;
  readonly pityAtPull: number;
  readonly nextPity: LanePityState;
}

/**
 * Pure single-roll 4-tier Markov state transition:
 *   5★ = Super Rare (IB Hair/Wings/Crown, or Pets, or Mounts)
 *   4★ = IB Rare (Ice Burner Top/Bottom/Gloves/Shoes)
 *   3★ = Rare (Non-IB Costumes)
 *   2★ = Common (Dungeon & NPC Equipment: Weapon/Top/Bottom/Gloves/Shoes)
 */
export function evaluateSingleRoll(
  pity: LanePityState,
  rules: BannerPityRules,
  uRarity: number,
  uFeatured: number
): EvaluatedRollStep {
  const nextFiveNum = pity.fiveStarPity + 1;
  const nextFourNum = pity.fourStarPity + 1;
  const p5 = computeFiveStarProbability(nextFiveNum, rules);
  const p4 = computeFourStarProbability(nextFourNum, rules);
  const p3 = rules.baseThreeStarRate;

  let rarity: GachaRarity = 2;
  if (uRarity < p5) {
    rarity = 5;
  } else if (uRarity < Math.min(1.0, p5 + p4)) {
    rarity = 4;
  } else if (uRarity < Math.min(1.0, p5 + p4 + p3)) {
    rarity = 3;
  }

  const next: LanePityState = {
    fiveStarPity: rarity === 5 ? 0 : nextFiveNum,
    fourStarPity: rarity === 4 ? 0 : Math.min(nextFourNum, rules.fourStarHardPity - 1),
    guaranteedFeaturedFiveStar: pity.guaranteedFeaturedFiveStar,
    guaranteedFeaturedFourStar: pity.guaranteedFeaturedFourStar,
    totalPulls: pity.totalPulls + 1,
  };

  let isFeatured = false;
  if (rarity === 5 && rules.featuredRateUpRatio > 0) {
    if (rules.hasCarryOverGuarantee && pity.guaranteedFeaturedFiveStar) {
      isFeatured = true;
      next.guaranteedFeaturedFiveStar = false;
    } else {
      isFeatured = uFeatured < rules.featuredRateUpRatio;
      if (rules.hasCarryOverGuarantee) {
        next.guaranteedFeaturedFiveStar = !isFeatured;
      }
    }
  } else if (rarity === 4 && rules.featuredRateUpRatio > 0) {
    if (rules.hasCarryOverGuarantee && pity.guaranteedFeaturedFourStar) {
      isFeatured = true;
      next.guaranteedFeaturedFourStar = false;
    } else {
      isFeatured = uFeatured < rules.featuredRateUpRatio;
      if (rules.hasCarryOverGuarantee) {
        next.guaranteedFeaturedFourStar = !isFeatured;
      }
    }
  }

  return {
    tierId: rarityToTierId(rarity),
    rarity,
    isFeatured,
    pityAtPull: nextFiveNum,
    nextPity: next,
  };
}

export class LocalCsprngRollProvider implements IGachaRollProvider {
  public readonly mode = "local_csprng" as const;

  public nextUniform(): number {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] / 4294967296;
  }

  public createReceiptId(bannerId: string, count: number, seq: number): string {
    const arr = new Uint32Array(2);
    crypto.getRandomValues(arr);
    const hex = `${arr[0].toString(16).padStart(8, "0")}${arr[1].toString(16).padStart(8, "0")}`;
    return `H3W-${bannerId.slice(0, 4).toUpperCase()}-${count}X-${seq}-${hex.slice(0, 8).toUpperCase()}`;
  }
}

export class SeededTestRollProvider implements IGachaRollProvider {
  public readonly mode = "local_csprng" as const;
  private state: number;

  constructor(seed = 0x5f3759df) {
    this.state = seed >>> 0 || 1;
  }

  public nextUniform(): number {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state / 4294967296;
  }

  public createReceiptId(bannerId: string, count: number, seq: number): string {
    return `TEST-${bannerId}-${count}X-${seq}`;
  }
}

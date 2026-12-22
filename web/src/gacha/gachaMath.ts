/**
 * Exact 4-Tier Markov Probability, Soft-Pity & CSPRNG Roll Engine (`gacha/gachaMath.ts`).
 *
 * Implements HEAV3NS's verified flagship scarce 4-tier probability model (Genshin/HSR scarcity + Abundance):
 *   - Super Rare (5★ SSR — IB Weapons/Hair/Wings/Crowns, or Pets on Pets Banner, or Mounts on Mounts Banner):
 *       * Ice Burner & Standard: 0.60% base, soft 74 (+6.0%/pull), hard 90 -> 1.605% consolidated
 *       * Dedicated Pets Lane:   0.75% base, soft 66 (+7.0%/pull), hard 80 -> 1.843% consolidated
 *       * Dedicated Mounts Lane: 0.70% base, soft 70 (+6.5%/pull), hard 85 -> 1.734% consolidated
 *       * Newcomer Welcome Lane: 0.80% base, soft 40 (+9.5%/pull), hard 50 -> 2.754% consolidated (50-pull cap)
 *   - IB Rare    (4★ SR — Ice Burner Body Pieces: Top/Bottom/Gloves/Shoes):
 *       * 4.20% base, soft 9 (+48.0%), hard 10 -> 12.553% consolidated (10-pull 4★+ guaranteed)
 *   - Rare       (3★ R — Non-Ice-Burner Costumes): 7.20% base (scarce boutique drop)
 *   - Common     (2★ N — Dungeon & NPC Equipment: Weapon/Top/Bottom/Gloves/Shoes): 88.00% base (IB/Std)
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
  if (rarity === 2) return "common";
  return "crystal_filler";
}

export const LANE_PITY_RULES: Readonly<Record<BannerLaneId, BannerPityRules>> = Object.freeze({
  ice_burner: {
    baseFiveStarRate: 0.005,
    softPityStart: 74,
    softPitySlope: 0.06,
    hardPity: 90,
    baseFourStarRate: 0.035,
    fourStarSoftStart: 9,
    fourStarSoftSlope: 0.48,
    fourStarHardPity: 10,
    baseThreeStarRate: 0.05,
    baseEquipmentRate: 0.14,
    featuredRateUpRatio: 0.5,
    hasCarryOverGuarantee: true,
    sparkThreshold: 160,
    maxLifetimePulls: 0,
    singleCostAstrals: 160,
    tenCostAstrals: 1600,
    tenCostTickets: 10,
  },
  companion_pets: {
    baseFiveStarRate: 0.0065,
    softPityStart: 66,
    softPitySlope: 0.07,
    hardPity: 80,
    baseFourStarRate: 0.035,
    fourStarSoftStart: 9,
    fourStarSoftSlope: 0.48,
    fourStarHardPity: 10,
    baseThreeStarRate: 0.05,
    baseEquipmentRate: 0.14,
    featuredRateUpRatio: 0.5,
    hasCarryOverGuarantee: true,
    sparkThreshold: 140,
    maxLifetimePulls: 0,
    singleCostAstrals: 160,
    tenCostAstrals: 1600,
    tenCostTickets: 10,
  },
  companion_mounts: {
    baseFiveStarRate: 0.006,
    softPityStart: 70,
    softPitySlope: 0.065,
    hardPity: 85,
    baseFourStarRate: 0.035,
    fourStarSoftStart: 9,
    fourStarSoftSlope: 0.48,
    fourStarHardPity: 10,
    baseThreeStarRate: 0.05,
    baseEquipmentRate: 0.14,
    featuredRateUpRatio: 0.5,
    hasCarryOverGuarantee: true,
    sparkThreshold: 140,
    maxLifetimePulls: 0,
    singleCostAstrals: 160,
    tenCostAstrals: 1600,
    tenCostTickets: 10,
  },
  welcome_departure: {
    baseFiveStarRate: 0.0075,
    softPityStart: 40,
    softPitySlope: 0.095,
    hardPity: 50,
    baseFourStarRate: 0.035,
    fourStarSoftStart: 9,
    fourStarSoftSlope: 0.48,
    fourStarHardPity: 10,
    baseThreeStarRate: 0.05,
    baseEquipmentRate: 0.14,
    featuredRateUpRatio: 0.5,
    hasCarryOverGuarantee: false,
    sparkThreshold: 0,
    maxLifetimePulls: 50,
    singleCostAstrals: 128,
    tenCostAstrals: 1280,
    tenCostTickets: 8,
  },
  standard_atelier: {
    baseFiveStarRate: 0.005,
    softPityStart: 74,
    softPitySlope: 0.06,
    hardPity: 90,
    baseFourStarRate: 0.035,
    fourStarSoftStart: 9,
    fourStarSoftSlope: 0.48,
    fourStarHardPity: 10,
    baseThreeStarRate: 0.05,
    baseEquipmentRate: 0.14,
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
  const baseCommonPct = +(rules.baseEquipmentRate * 100).toFixed(2);
  const baseCrystalFillerPct = +(
    Math.max(
      0,
      1 -
        rules.baseFiveStarRate -
        rules.baseFourStarRate -
        rules.baseThreeStarRate -
        rules.baseEquipmentRate
    ) * 100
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
    baseCrystalFillerPct,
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
  const p2 = rules.baseEquipmentRate;

  let rarity: GachaRarity = 1;
  if (uRarity < p5) {
    rarity = 5;
  } else if (uRarity < Math.min(1.0, p5 + p4)) {
    rarity = 4;
  } else if (uRarity < Math.min(1.0, p5 + p4 + p3)) {
    rarity = 3;
  } else if (uRarity < Math.min(1.0, p5 + p4 + p3 + p2)) {
    rarity = 2;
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

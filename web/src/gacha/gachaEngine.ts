/**
 * Pure, Atomic Narrative Social Roleplay Gacha Engine (`gacha/gachaEngine.ts`).
 *
 * Guarantees:
 *   - Atomic Commit-Before-Animation: currency deduction, pity/guarantee/crest updates,
 *     owned prize tracking, duplicate Stardust Alchemy, and 200-entry Pull History commit
 *     synchronously in a single transaction before any animation begins.
 *   - Independent per-lane carry-over pity & 50/50 guarantee (`chronicle_couture`,
 *     `astral_menagerie`, `aether_props`, `welcome_departure`, `standard_atelier`).
 *   - Blue Archive-inspired Starlight Crest Spark (`120` / `100`) that NEVER resets pity!
 *   - Permanent 300-Pull Standard Grand Selector + 50-Pull 20%-Off Welcome Departure cap.
 *   - 12% Celestial Miracle fakeout trigger on 5★ pulls.
 */
import { EconomyLedger } from "./economyLedger.ts";
import {
  MIRACLE_FAKEOUT_PROBABILITY,
  LocalCsprngRollProvider,
  evaluateSingleRoll,
} from "./gachaMath.ts";
import { GACHA_BANNERS, getBannerSpec } from "./bannerCatalog.ts";
import type {
  AbundanceMilestoneSpec,
  AbundanceMilestoneStatus,
  BannerLaneId,
  CrystalPouchEntry,
  GachaBannerId,
  GachaBannerPool,
  GachaHistoryEntry,
  GachaPrizeSpec,
  GachaPullItemResult,
  GachaRarity,
  GachaRollOutcome,
  IGachaRollProvider,
  LanePityState,
} from "./types.ts";

const STORAGE_KEY = "heav3ns_gacha_engine_v2";
const MAX_HISTORY_PER_LANE = 200;
export const STANDARD_SELECTOR_THRESHOLD = 300;

export const STARDUST_DUPE_5 = 25;
export const STARDUST_NEW_5 = 10;
export const STARDUST_DUPE_4 = 5;
export const STARDUST_NEW_4 = 2;
export const SHARDS_DUPE_3 = 15;
export const SHARDS_NEW_3 = 10;
export const SHARDS_DUPE_2 = 10;
export const SHARDS_NEW_2 = 5;
export const SHARDS_CRYSTAL_RESONANCE = 2;
export const TEN_PULL_ABUNDANCE_SHARDS = 15;
export const FIRST_FIVE_STAR_ASTRAL_REBATE = 160;

export const ABUNDANCE_MILESTONES: readonly AbundanceMilestoneSpec[] = Object.freeze([
  { threshold: 10, title: "First Resonance Cascade", label: "+2 Starlight Vouchers", icon: "🎫", limitedVouchers: 2 },
  { threshold: 25, title: "Starlight Cache", label: "+320 ✦ & +2 Tickets", icon: "🎁", astrals: 320, standardTickets: 2 },
  { threshold: 50, title: "Half-Century Boon", label: "+5 Starlight Vouchers", icon: "🌠", limitedVouchers: 5 },
  { threshold: 80, title: "Radiant Harvest", label: "+640 ✦ & +3 Vouchers", icon: "✨", astrals: 640, limitedVouchers: 3 },
  { threshold: 120, title: "Sovereign Bounty", label: "+5 Vouchers & +25 ✨", icon: "👑", limitedVouchers: 5, radiantStardust: 25 },
  { threshold: 180, title: "Astral Treasury", label: "+800 ✦ & +5 Tickets", icon: "💎", astrals: 800, standardTickets: 5 },
  { threshold: 240, title: "Celestial Vault", label: "+8 Starlight Vouchers", icon: "🌟", limitedVouchers: 8 },
  { threshold: 300, title: "Grand Abundance Crown", label: "+1,600 ✦ & +10 Vouchers", icon: "🏆", astrals: 1600, limitedVouchers: 10 },
]);

function createEmptyPity(): LanePityState {
  return {
    fiveStarPity: 0,
    fourStarPity: 0,
    guaranteedFeaturedFiveStar: false,
    guaranteedFeaturedFourStar: false,
    totalPulls: 0,
  };
}

interface PersistedGachaState {
  pityByLane: Record<BannerLaneId, LanePityState>;
  crestsByBanner: Record<string, number>;
  ownedPrizeIds: string[];
  historyByLane: Record<BannerLaneId, GachaHistoryEntry[]>;
  standardSelectorClaimed: boolean;
  unlockedVignettes: string[];
  claimedAbundanceMilestones?: number[];
  firstFiveStarRebateLanes?: BannerLaneId[];
  crystalPouch?: Record<string, CrystalPouchEntry>;
  rollSeq: number;
}

export class GachaEngine {
  public readonly economy: EconomyLedger;
  private readonly provider: IGachaRollProvider;
  private readonly persistEnabled: boolean;
  private readonly listeners = new Set<() => void>();

  private pityByLane: Record<BannerLaneId, LanePityState> = {
    ice_burner: createEmptyPity(),
    companion_pets: createEmptyPity(),
    companion_mounts: createEmptyPity(),
    welcome_departure: createEmptyPity(),
    standard_atelier: createEmptyPity(),
  };
  private crestsByBanner: Record<string, number> = {};
  private readonly ownedPrizeIds = new Set<string>();
  private readonly unlockedVignettes = new Set<string>();
  private historyByLane: Record<BannerLaneId, GachaHistoryEntry[]> = {
    ice_burner: [],
    companion_pets: [],
    companion_mounts: [],
    welcome_departure: [],
    standard_atelier: [],
  };
  private standardSelectorClaimed = false;
  private readonly claimedAbundanceMilestones = new Set<number>();
  private readonly firstFiveStarRebateLanes = new Set<BannerLaneId>();
  private crystalPouch: Record<number, CrystalPouchEntry> = {};
  private rollSeq = 0;

  constructor(
    economy: EconomyLedger,
    options?: { provider?: IGachaRollProvider; persist?: boolean }
  ) {
    this.economy = economy;
    this.provider = options?.provider ?? new LocalCsprngRollProvider();
    this.persistEnabled = options?.persist ?? typeof window !== "undefined";
    this.restore();
  }

  public onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    this.save();
    for (const cb of this.listeners) cb();
  }

  public getRollProviderMode(): IGachaRollProvider["mode"] {
    return this.provider.mode;
  }

  public getLanePity(lane: BannerLaneId): LanePityState {
    return { ...(this.pityByLane[lane] ?? createEmptyPity()) };
  }

  public getBannerCrests(bannerId: GachaBannerId): number {
    return this.crestsByBanner[bannerId] ?? 0;
  }

  public getLaneHistory(lane: BannerLaneId): readonly GachaHistoryEntry[] {
    return this.historyByLane[lane] ?? [];
  }

  public isPrizeOwned(prizeId: string): boolean {
    return this.ownedPrizeIds.has(prizeId);
  }

  public markPrizeOwned(prizeId: string): void {
    if (!prizeId) return;
    this.ownedPrizeIds.add(prizeId);
  }

  public getOwnedCount(): number {
    return this.ownedPrizeIds.size;
  }

  public getUnlockedVignettes(): string[] {
    return Array.from(this.unlockedVignettes);
  }

  /** Returns all collected Crystal/Star/Stone filler relics ready to shatter into Astrals & Lumen Shards. */
  public getCrystalPouchSummary(): {
    items: readonly CrystalPouchEntry[];
    totalCount: number;
    totalShatterAstrals: number;
    totalShatterShards: number;
  } {
    const gradeOrder = { star_core: 0, crystal: 1, fragment: 2 } as const;
    const items = Object.values(this.crystalPouch)
      .filter((e) => e.count > 0)
      .map((e) => ({ ...e }))
      .sort((a, b) => gradeOrder[a.grade] - gradeOrder[b.grade] || b.count - a.count || a.itemId - b.itemId);
    let totalCount = 0;
    let totalShatterAstrals = 0;
    let totalShatterShards = 0;
    for (const it of items) {
      totalCount += it.count;
      totalShatterAstrals += it.count * it.shatterAstrals;
      totalShatterShards += it.count * it.shatterShards;
    }
    return { items, totalCount, totalShatterAstrals, totalShatterShards };
  }

  /** Breaks apart `qty` of a specific collected Star/Crystal/Stone into Astrals (`✦`) & Lumen Shards (`✧`). */
  public shatterCrystal(
    itemId: number,
    qty = 1
  ): { ok: boolean; error?: string; countBroken: number; astralsGained: number; shardsGained: number; name?: string } {
    const entry = this.crystalPouch[itemId];
    const want = Math.max(1, Math.floor(qty));
    if (!entry || entry.count < want) {
      return { ok: false, error: "Not enough crystals to break apart.", countBroken: 0, astralsGained: 0, shardsGained: 0 };
    }
    entry.count -= want;
    const astralsGained = want * entry.shatterAstrals;
    const shardsGained = want * entry.shatterShards;
    if (entry.count <= 0) delete this.crystalPouch[itemId];
    this.economy.applyDelta({ astrals: astralsGained, lumenShards: shardsGained });
    this.emit();
    return { ok: true, countBroken: want, astralsGained, shardsGained, name: entry.name };
  }

  /** Breaks apart ALL collected Stars, Crystals & Stones in one tap to forge new Wishes! */
  public shatterAllCrystals(): {
    ok: boolean;
    error?: string;
    countBroken: number;
    astralsGained: number;
    shardsGained: number;
  } {
    const sum = this.getCrystalPouchSummary();
    if (sum.totalCount <= 0) {
      return { ok: false, error: "No crystal relics in your pouch to break apart.", countBroken: 0, astralsGained: 0, shardsGained: 0 };
    }
    this.crystalPouch = {};
    this.economy.applyDelta({ astrals: sum.totalShatterAstrals, lumenShards: sum.totalShatterShards });
    this.emit();
    return {
      ok: true,
      countBroken: sum.totalCount,
      astralsGained: sum.totalShatterAstrals,
      shardsGained: sum.totalShatterShards,
    };
  }

  private addCrystalToPouch(prize: GachaPrizeSpec): void {
    const itemId = prize.crystalItemId;
    if (!itemId) return;
    const existing = this.crystalPouch[itemId];
    if (existing) {
      existing.count += 1;
      return;
    }
    this.crystalPouch[itemId] = {
      itemId,
      name: prize.name,
      icon: prize.icon,
      grade: prize.crystalGrade ?? "fragment",
      gradeLabel: prize.slotTag ?? "Relic Stone",
      shatterAstrals: prize.shatterAstrals ?? 4,
      shatterShards: prize.shatterShards ?? 4,
      count: 1,
    };
  }

  private pickWeightedCrystalFiller(fillers: readonly GachaPrizeSpec[], uPick: number): GachaPrizeSpec {
    const fragments = fillers.filter((f) => f.crystalGrade === "fragment");
    const crystals = fillers.filter((f) => f.crystalGrade === "crystal");
    const starCores = fillers.filter((f) => f.crystalGrade === "star_core");
    let bucket: readonly GachaPrizeSpec[] = fillers;
    if (uPick < 0.62 && fragments.length > 0) bucket = fragments;
    else if (uPick < 0.9 && crystals.length > 0) bucket = crystals;
    else if (starCores.length > 0) bucket = starCores;
    const subU = (uPick * 97.31) % 1;
    return this.pickFromPool(bucket, subU);
  }

  public isDepartureCompleted(): boolean {
    const spec = getBannerSpec("departure_skies");
    return (
      spec.rules.maxLifetimePulls > 0 &&
      this.getLanePity("welcome_departure").totalPulls >= spec.rules.maxLifetimePulls
    );
  }

  public getStandardSelectorState(): {
    progress: number;
    threshold: number;
    canClaim: boolean;
    claimed: boolean;
  } {
    const progress = this.getLanePity("standard_atelier").totalPulls;
    return {
      progress,
      threshold: STANDARD_SELECTOR_THRESHOLD,
      canClaim: !this.standardSelectorClaimed && progress >= STANDARD_SELECTOR_THRESHOLD,
      claimed: this.standardSelectorClaimed,
    };
  }

  public getTotalWishesCast(): number {
    let total = 0;
    for (const lane of Object.values(this.pityByLane)) {
      total += lane.totalPulls;
    }
    return total;
  }

  public getAbundanceMilestoneState(): {
    totalWishes: number;
    items: readonly AbundanceMilestoneStatus[];
    claimableCount: number;
    firstClaimable: AbundanceMilestoneStatus | null;
    nextTarget: AbundanceMilestoneStatus | null;
  } {
    const totalWishes = this.getTotalWishesCast();
    const items: AbundanceMilestoneStatus[] = ABUNDANCE_MILESTONES.map((m) => {
      const unlocked = totalWishes >= m.threshold;
      const claimed = this.claimedAbundanceMilestones.has(m.threshold);
      return { ...m, unlocked, claimed, canClaim: unlocked && !claimed };
    });
    const firstClaimable = items.find((i) => i.canClaim) ?? null;
    const nextTarget = items.find((i) => !i.claimed) ?? null;
    const claimableCount = items.filter((i) => i.canClaim).length;
    return { totalWishes, items, claimableCount, firstClaimable, nextTarget };
  }

  public claimAbundanceMilestone(threshold: number): {
    ok: boolean;
    error?: string;
    milestone?: AbundanceMilestoneSpec;
  } {
    const spec = ABUNDANCE_MILESTONES.find((m) => m.threshold === threshold);
    if (!spec) return { ok: false, error: "Unknown abundance milestone." };
    if (this.claimedAbundanceMilestones.has(threshold)) {
      return { ok: false, error: "Abundance milestone already claimed." };
    }
    const total = this.getTotalWishesCast();
    if (total < threshold) {
      return { ok: false, error: `Cast ${threshold - total} more wishes to unlock ${spec.title}.` };
    }
    this.claimedAbundanceMilestones.add(threshold);
    this.economy.applyDelta({
      astrals: spec.astrals ?? 0,
      limitedVouchers: spec.limitedVouchers ?? 0,
      standardTickets: spec.standardTickets ?? 0,
      radiantStardust: spec.radiantStardust ?? 0,
    });
    this.emit();
    return { ok: true, milestone: spec };
  }

  public getPullCost(bannerId: GachaBannerId, count: 1 | 10): {
    ticketCost: number;
    singleCostAstrals: number;
    currencyKind: "limited" | "standard";
  } {
    const spec = getBannerSpec(bannerId);
    const ticketCost = count === 10 ? spec.rules.tenCostTickets : 1;
    return {
      ticketCost,
      singleCostAstrals: spec.rules.singleCostAstrals,
      currencyKind: spec.currencyKind,
    };
  }

  private pickFromPool(items: readonly GachaPrizeSpec[], u: number): GachaPrizeSpec {
    const idx = Math.min(items.length - 1, Math.floor(u * items.length));
    return items[idx];
  }

  /**
   * Executes an atomic 1× or 10× wish commit (deduct -> roll -> grant -> history -> persist).
   * Returns complete structured results for Act I-IV ritual playback.
   */
  public executeWish(
    bannerId: GachaBannerId,
    count: 1 | 10,
    heroId: string,
    pool: GachaBannerPool
  ): GachaRollOutcome {
    const spec = getBannerSpec(bannerId);
    const lane = spec.lane;
    const pityBefore = this.getLanePity(lane);

    // Enforce Welcome Departure 50-pull lifetime cap
    if (spec.rules.maxLifetimePulls > 0) {
      const remaining = spec.rules.maxLifetimePulls - pityBefore.totalPulls;
      if (remaining < count) {
        return {
          ok: false,
          error:
            remaining <= 0
              ? "Departure of the Skies has already concluded!"
              : `Only ${remaining} Welcome Wishes remain on Departure of the Skies.`,
          bannerId,
          heroId,
          count,
          receiptId: "",
          results: [],
          highestRarity: 2,
          hasMiracleFakeout: false,
          ticketsSpent: 0,
          astralsSpent: 0,
          crestsEarned: 0,
          totalStardustAwarded: 0,
          totalLumenShardsAwarded: 0,
          celebrationAstralsAwarded: 0,
          pityAfter: pityBefore,
          crestsAfter: this.getBannerCrests(bannerId),
        };
      }
    }

    const { ticketCost, singleCostAstrals, currencyKind } = this.getPullCost(bannerId, count);
    const deduction = this.economy.deductForPull(currencyKind, ticketCost, singleCostAstrals);
    if (!deduction.ok) {
      return {
        ok: false,
        error: deduction.error,
        bannerId,
        heroId,
        count,
        receiptId: "",
        results: [],
        highestRarity: 3,
        hasMiracleFakeout: false,
        ticketsSpent: 0,
        astralsSpent: 0,
        crestsEarned: 0,
        totalStardustAwarded: 0,
        totalLumenShardsAwarded: 0,
        celebrationAstralsAwarded: 0,
        pityAfter: pityBefore,
        crestsAfter: this.getBannerCrests(bannerId),
      };
    }

    this.rollSeq += 1;
    const receiptId = this.provider.createReceiptId(bannerId, count, this.rollSeq);
    const now = Date.now();

    let curPity = pityBefore;
    const results: GachaPullItemResult[] = [];
    let highestRarity: GachaRarity = 1;
    let hasMiracleFakeout = false;
    let totalStardust = 0;
    let totalShards = 0;

    for (let i = 0; i < count; i++) {
      const uRarity = this.provider.nextUniform();
      const uFeatured = this.provider.nextUniform();
      const uPick = this.provider.nextUniform();
      const uMiracle = this.provider.nextUniform();

      const step = evaluateSingleRoll(curPity, spec.rules, uRarity, uFeatured);
      curPity = step.nextPity;

      let prize: GachaPrizeSpec;
      if (step.rarity === 5) {
        const src =
          step.isFeatured && pool.featuredSuperRare.length > 0
            ? pool.featuredSuperRare
            : pool.standardSuperRare.length > 0
              ? pool.standardSuperRare
              : pool.featuredSuperRare;
        prize = this.pickFromPool(src, uPick);
      } else if (step.rarity === 4) {
        const src =
          step.isFeatured && pool.featuredIbRare.length > 0
            ? pool.featuredIbRare
            : pool.standardIbRare.length > 0
              ? pool.standardIbRare
              : pool.featuredIbRare;
        prize = this.pickFromPool(src, uPick);
      } else if (step.rarity === 3) {
        prize = this.pickFromPool(pool.rareCostumes, uPick);
      } else if (step.rarity === 2) {
        prize = this.pickFromPool(pool.commonEquipment, uPick);
      } else {
        prize =
          pool.crystalFillers.length > 0
            ? this.pickWeightedCrystalFiller(pool.crystalFillers, uPick)
            : this.pickFromPool(pool.commonEquipment, uPick);
      }

      const isNew = !this.ownedPrizeIds.has(prize.id);
      this.ownedPrizeIds.add(prize.id);
      if (prize.kind === "crystal_filler") {
        this.addCrystalToPouch(prize);
      }
      if (prize.storyVignetteTitle) {
        this.unlockedVignettes.add(prize.storyVignetteTitle);
      } else if (step.rarity === 5 && spec.storyScenarioTitle) {
        this.unlockedVignettes.add(spec.storyScenarioTitle);
      }

      let stardustAwarded = 0;
      let lumenShardsAwarded = 0;
      if (step.rarity === 5) {
        stardustAwarded = isNew ? STARDUST_NEW_5 : STARDUST_DUPE_5;
      } else if (step.rarity === 4) {
        stardustAwarded = isNew ? STARDUST_NEW_4 : STARDUST_DUPE_4;
      } else if (step.rarity === 3) {
        lumenShardsAwarded = isNew ? SHARDS_NEW_3 : SHARDS_DUPE_3;
      } else if (step.rarity === 2) {
        lumenShardsAwarded = isNew ? SHARDS_NEW_2 : SHARDS_DUPE_2;
      } else {
        lumenShardsAwarded = SHARDS_CRYSTAL_RESONANCE;
      }
      totalStardust += stardustAwarded;
      totalShards += lumenShardsAwarded;

      const miracleFakeout = step.rarity === 5 && uMiracle < MIRACLE_FAKEOUT_PROBABILITY;
      if (miracleFakeout) hasMiracleFakeout = true;
      if (step.rarity > highestRarity) highestRarity = step.rarity;

      results.push({
        index: i,
        tierId: step.tierId,
        rarity: step.rarity,
        isFeatured: step.isFeatured,
        isNew,
        prize,
        pityAtPull: step.pityAtPull,
        stardustAwarded,
        lumenShardsAwarded,
        miracleFakeout,
      });

      this.historyByLane[lane].unshift({
        id: `${receiptId}-${i}`,
        timestamp: now + i,
        bannerId,
        lane,
        heroId,
        tierId: step.tierId,
        rarity: step.rarity,
        prizeId: prize.id,
        prizeName: prize.name,
        prizeKind: prize.kind,
        isFeatured: step.isFeatured,
        isDuplicate: !isNew,
        pityAtPull: step.pityAtPull,
      });
    }

    // Enforce bounded 200-entry history per lane
    if (this.historyByLane[lane].length > MAX_HISTORY_PER_LANE) {
      this.historyByLane[lane].length = MAX_HISTORY_PER_LANE;
    }

    this.pityByLane[lane] = curPity;

    const crestsEarned = spec.rules.sparkThreshold > 0 ? count : 0;
    if (crestsEarned > 0) {
      this.crestsByBanner[bannerId] = (this.crestsByBanner[bannerId] ?? 0) + crestsEarned;
    }

    if (count === 10) {
      totalShards += TEN_PULL_ABUNDANCE_SHARDS;
    }

    // Rule of Abundance: First-time 5★ Super Rare pull on each banner lane awards a celebratory +160 ✦ Free Wish Rebate!
    let celebrationAstralsAwarded = 0;
    if (highestRarity === 5 && !this.firstFiveStarRebateLanes.has(lane)) {
      this.firstFiveStarRebateLanes.add(lane);
      celebrationAstralsAwarded = FIRST_FIVE_STAR_ASTRAL_REBATE;
    }

    if (totalStardust > 0 || totalShards > 0 || celebrationAstralsAwarded > 0) {
      this.economy.applyDelta({
        astrals: celebrationAstralsAwarded,
        radiantStardust: totalStardust,
        lumenShards: totalShards,
      });
    }

    this.emit();

    return {
      ok: true,
      bannerId,
      heroId,
      count,
      receiptId,
      results,
      highestRarity,
      hasMiracleFakeout,
      ticketsSpent: deduction.ticketsSpent,
      astralsSpent: deduction.astralsSpent,
      crestsEarned,
      totalStardustAwarded: totalStardust,
      totalLumenShardsAwarded: totalShards,
      celebrationAstralsAwarded,
      pityAfter: { ...curPity },
      crestsAfter: this.getBannerCrests(bannerId),
    };
  }

  /**
   * Redeems Starlight Crests (Blue Archive Spark) for a chosen Featured 5★ prize
   * WITHOUT resetting the player's pity counter!
   */
  public redeemSpark(
    bannerId: GachaBannerId,
    prize: GachaPrizeSpec
  ): { ok: boolean; error?: string; isNew?: boolean; stardustAwarded?: number } {
    const spec = getBannerSpec(bannerId);
    const cost = spec.rules.sparkThreshold;
    if (cost <= 0) {
      return { ok: false, error: "This banner does not use Starlight Crest Spark." };
    }
    const have = this.getBannerCrests(bannerId);
    if (have < cost) {
      return { ok: false, error: `Need ${cost - have} more Starlight Crests to Spark.` };
    }
    this.crestsByBanner[bannerId] = have - cost;
    const isNew = !this.ownedPrizeIds.has(prize.id);
    this.ownedPrizeIds.add(prize.id);
    if (prize.storyVignetteTitle) this.unlockedVignettes.add(prize.storyVignetteTitle);
    const stardustAwarded = isNew ? STARDUST_NEW_5 : STARDUST_DUPE_5;
    this.economy.applyDelta({ radiantStardust: stardustAwarded });
    this.emit();
    return { ok: true, isNew, stardustAwarded };
  }

  /** Redeems the one-time 300-Pull Wanderer's Atelier Grand Selector! */
  public redeemStandardSelector(
    prize: GachaPrizeSpec
  ): { ok: boolean; error?: string; isNew?: boolean } {
    const st = this.getStandardSelectorState();
    if (!st.canClaim) {
      return {
        ok: false,
        error: st.claimed
          ? "300-Pull Grand Selector already claimed."
          : `Need ${st.threshold - st.progress} more Standard Wishes.`,
      };
    }
    this.standardSelectorClaimed = true;
    const isNew = !this.ownedPrizeIds.has(prize.id);
    this.ownedPrizeIds.add(prize.id);
    this.emit();
    return { ok: true, isNew };
  }

  public getAllBanners() {
    return GACHA_BANNERS;
  }

  private save(): void {
    if (!this.persistEnabled || typeof localStorage === "undefined") return;
    try {
      const payload: PersistedGachaState = {
        pityByLane: this.pityByLane,
        crestsByBanner: this.crestsByBanner,
        ownedPrizeIds: Array.from(this.ownedPrizeIds),
        historyByLane: this.historyByLane,
        standardSelectorClaimed: this.standardSelectorClaimed,
        unlockedVignettes: Array.from(this.unlockedVignettes),
        claimedAbundanceMilestones: Array.from(this.claimedAbundanceMilestones),
        firstFiveStarRebateLanes: Array.from(this.firstFiveStarRebateLanes),
        crystalPouch: Object.fromEntries(
          Object.entries(this.crystalPouch).map(([k, v]) => [k, { ...v }])
        ),
        rollSeq: this.rollSeq,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* ignore quota errors */
    }
  }

  private restore(): void {
    if (!this.persistEnabled || typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedGachaState>;
      if (parsed.pityByLane) {
        for (const lane of Object.keys(this.pityByLane) as BannerLaneId[]) {
          if (parsed.pityByLane[lane]) {
            this.pityByLane[lane] = { ...createEmptyPity(), ...parsed.pityByLane[lane] };
          }
        }
      }
      if (parsed.crestsByBanner && typeof parsed.crestsByBanner === "object") {
        this.crestsByBanner = { ...parsed.crestsByBanner };
      }
      for (const id of parsed.ownedPrizeIds ?? []) this.ownedPrizeIds.add(id);
      for (const v of parsed.unlockedVignettes ?? []) this.unlockedVignettes.add(v);
      for (const m of parsed.claimedAbundanceMilestones ?? []) this.claimedAbundanceMilestones.add(m);
      for (const l of parsed.firstFiveStarRebateLanes ?? []) this.firstFiveStarRebateLanes.add(l);
      if (parsed.crystalPouch && typeof parsed.crystalPouch === "object") {
        this.crystalPouch = {};
        for (const [k, v] of Object.entries(parsed.crystalPouch)) {
          if (v && typeof v.itemId === "number" && v.count > 0) {
            this.crystalPouch[Number(k)] = { ...v };
          }
        }
      }
      if (parsed.historyByLane) {
        for (const lane of Object.keys(this.historyByLane) as BannerLaneId[]) {
          if (Array.isArray(parsed.historyByLane[lane])) {
            this.historyByLane[lane] = parsed.historyByLane[lane].slice(0, MAX_HISTORY_PER_LANE);
          }
        }
      }
      this.standardSelectorClaimed = Boolean(parsed.standardSelectorClaimed);
      if (typeof parsed.rollSeq === "number") this.rollSeq = parsed.rollSeq;
    } catch {
      /* ignore corrupt storage */
    }
  }
}

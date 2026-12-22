/**
 * Domain Types for HEAV3NS Narrative Social Roleplay Celestial Wish System (`gacha/types.ts`).
 *
 * Pure, DOM-free contracts covering:
 *   - 4 Narrative RP Banner Lanes (`chronicle_couture`, `astral_menagerie`, `aether_props`, `standard_atelier`)
 *     plus the one-time 50-pull Welcome Departure banner (`welcome_departure`).
 *   - Exact Markov soft-pity / hard-pity / 50-50 carry-over guarantee / Blue Archive Spark (`Starlight Crests`).
 *   - Unified Sovereign Economy Ledger (`Astrals`, `Starlight Vouchers`, `Wanderer's Tickets`,
 *     `Radiant Stardust`, `Lumen Shards`) + Pure-RP Daily Commissions & 7-Day Starlight Diary.
 *   - Decoupled `IGachaRollProvider` boundary (local CSPRNG offline, server-authoritative WebSocket online).
 */

export type GachaRarity = 3 | 4 | 5;

export type BannerLaneId =
  | "chronicle_couture"
  | "astral_menagerie"
  | "aether_props"
  | "welcome_departure"
  | "standard_atelier";

export type GachaBannerId =
  | "ch1_starlight_choir"
  | "menagerie_skybound"
  | "aether_props_wings"
  | "departure_skies"
  | "wanderers_atelier";

export type BannerCurrencyKind = "limited" | "standard";

export type GachaPrizeKind =
  | "couture_package"
  | "fashion_piece"
  | "animated_wing"
  | "fx_prop"
  | "roleplay_suit"
  | "riding_mount"
  | "spirit_pet";

export interface GachaPrizeSpec {
  readonly id: string;
  readonly rarity: GachaRarity;
  readonly kind: GachaPrizeKind;
  readonly name: string;
  readonly subtitle: string;
  readonly icon: string;
  readonly heroId: string;
  /** Cash Shop `productNo` for gear/packages/accessories (if applicable). */
  readonly productNo?: number;
  /** Gear manifest key (`productId` / itemId) for live 3D try-on & Inventory grant. */
  readonly gearKey?: string;
  /** Companion manifest ID for Riding Mounts & Spirit Pets. */
  readonly companionId?: string;
  readonly companionKind?: "pet" | "mount";
  /** Piece count for Complete Couture Packages (e.g. 6 pieces unpacked atomically). */
  readonly packagePieceCount?: number;
  /** True when the 3D prop supports `Hyper_Mesh_*` Resonance Transformation or glowing FX. */
  readonly hasResonanceFx?: boolean;
  /** Optional Story Room vignette unlocked on first pull of a featured 5★ prize. */
  readonly storyVignetteTitle?: string;
  readonly loreEpigraph?: string;
}

export interface BannerPityRules {
  readonly baseFiveStarRate: number;
  readonly softPityStart: number;
  readonly softPitySlope: number;
  readonly hardPity: number;
  readonly baseFourStarRate: number;
  readonly fourStarSoftStart: number;
  readonly fourStarSoftSlope: number;
  readonly fourStarHardPity: number;
  readonly featuredRateUpRatio: number;
  readonly hasCarryOverGuarantee: boolean;
  /** Spark threshold in Starlight Crests (`0` = no spark, e.g. Standard/Welcome). */
  readonly sparkThreshold: number;
  /** Max lifetime pulls (`50` for Departure Welcome banner, `0` = unlimited). */
  readonly maxLifetimePulls: number;
  /** Astral cost per single pull (`160` standard, `128` for 20%-off Departure). */
  readonly singleCostAstrals: number;
  /** Ten-pull cost in Astrals (`1600` standard, `1280` for 20%-off Departure). */
  readonly tenCostAstrals: number;
  /** Ten-pull cost in Tickets/Vouchers (`10` standard, `8` for 20%-off Departure). */
  readonly tenCostTickets: number;
}

export interface BannerMarkovStats {
  readonly baseFiveStarPct: number;
  readonly consolidatedFiveStarPct: number;
  readonly meanPullsToFiveStar: number;
  readonly medianPullsToFiveStar: number;
  readonly p90PullsToFiveStar: number;
  readonly earlyHitBeforeSoftPct: number;
  readonly meanPullsToFeaturedFiveStar: number;
  readonly consolidatedFourStarPct: number;
}

export interface GachaBannerPool {
  readonly featuredFiveStar: readonly GachaPrizeSpec[];
  readonly standardFiveStar: readonly GachaPrizeSpec[];
  readonly featuredFourStar: readonly GachaPrizeSpec[];
  readonly standardFourStar: readonly GachaPrizeSpec[];
  readonly threeStar: readonly GachaPrizeSpec[];
}

export type BannerAtmosphereTheme = "feathers" | "blossoms" | "plasma" | "sunbeams";

export interface GachaBannerSpec {
  readonly id: GachaBannerId;
  readonly lane: BannerLaneId;
  readonly currencyKind: BannerCurrencyKind;
  readonly chapterTag: string;
  readonly title: string;
  readonly subtitle: string;
  readonly loreHook: string;
  readonly accentHex: string;
  readonly secondaryHex: string;
  readonly bannerArtUrl: string;
  /** Seamless Google Flow Veo 3.1 looping 720p background video. */
  readonly bannerVideoUrl: string;
  /** Bespoke Canvas2D atmospheric particle theme layered over the living banner. */
  readonly atmosphereTheme: BannerAtmosphereTheme;
  readonly tribes: readonly string[];
  readonly storyScenarioTitle?: string;
  readonly rotationEndsAtIso: string | null;
  readonly rules: BannerPityRules;
}

export interface LanePityState {
  fiveStarPity: number;
  fourStarPity: number;
  guaranteedFeaturedFiveStar: boolean;
  guaranteedFeaturedFourStar: boolean;
  totalPulls: number;
}

export interface GachaPullItemResult {
  readonly index: number;
  readonly rarity: GachaRarity;
  readonly isFeatured: boolean;
  readonly isNew: boolean;
  readonly prize: GachaPrizeSpec;
  readonly pityAtPull: number;
  readonly stardustAwarded: number;
  readonly lumenShardsAwarded: number;
  /** True on 12% of 5★ pulls -> triggers Blue Archive-style envelope fakeout upgrade! */
  readonly miracleFakeout: boolean;
}

export interface GachaRollOutcome {
  readonly ok: boolean;
  readonly error?: string;
  readonly bannerId: GachaBannerId;
  readonly heroId: string;
  readonly count: 1 | 10;
  readonly receiptId: string;
  readonly results: readonly GachaPullItemResult[];
  readonly highestRarity: GachaRarity;
  readonly hasMiracleFakeout: boolean;
  readonly ticketsSpent: number;
  readonly astralsSpent: number;
  readonly crestsEarned: number;
  readonly totalStardustAwarded: number;
  readonly totalLumenShardsAwarded: number;
  readonly pityAfter: LanePityState;
  readonly crestsAfter: number;
}

export interface GachaHistoryEntry {
  readonly id: string;
  readonly timestamp: number;
  readonly bannerId: GachaBannerId;
  readonly lane: BannerLaneId;
  readonly heroId: string;
  readonly rarity: GachaRarity;
  readonly prizeId: string;
  readonly prizeName: string;
  readonly prizeKind: GachaPrizeKind;
  readonly isFeatured: boolean;
  readonly isDuplicate: boolean;
  readonly pityAtPull: number;
}

export interface EconomyWallet {
  astrals: number;
  limitedVouchers: number;
  standardTickets: number;
  radiantStardust: number;
  lumenShards: number;
  blessingDaysRemaining: number;
  blessingClaimedTodayKey: string | null;
}

export type DailyCommissionId = "visit_realm" | "pose_or_photo" | "companion_or_story";

export interface DailyCommissionProgress {
  readonly id: DailyCommissionId;
  readonly title: string;
  readonly desc: string;
  readonly icon: string;
  readonly rewardAstrals: number;
  readonly completed: boolean;
  readonly claimed: boolean;
}

export interface StarlightDiaryDay {
  readonly day: number;
  readonly label: string;
  readonly icon: string;
  readonly astrals?: number;
  readonly limitedVouchers?: number;
  readonly standardTickets?: number;
}

export interface MonthlyExchangeOffer {
  readonly id: string;
  readonly title: string;
  readonly desc: string;
  readonly icon: string;
  readonly costCurrency: "lumenShards" | "radiantStardust";
  readonly costAmount: number;
  readonly grantCurrency: "limitedVouchers" | "standardTickets";
  readonly grantAmount: number;
  /** `0` = unlimited (e.g. Radiant Stardust -> Starlight Vouchers). */
  readonly monthlyLimit: number;
}

export interface IGachaRollProvider {
  readonly mode: "local_csprng" | "server_ws";
  nextUniform(): number;
  createReceiptId(bannerId: string, count: number, seq: number): string;
}

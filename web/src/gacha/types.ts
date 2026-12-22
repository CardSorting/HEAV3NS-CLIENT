/**
 * Domain Types for HEAV3NS Factory-Driven 5-Tier Celestial Wish System (`gacha/types.ts`).
 *
 * Clear 5-Tier Scarce Rarity Hierarchy (enforced by `GachaTierClassifierFactory`):
 *   - `crystal_filler` (1★ C):  Quest & Dungeon Stars, Crystals, Stones, Shards, Gems & Orbs (break apart for new rolls!)
 *   - `common`         (2★ U):  Original JoySwordCloud Dungeon & NPC 3D Equipment (`weapon`, `top`, `bottom`, `gloves`, `shoes`)
 *   - `rare`           (3★ R):  Scarce Non-Ice-Burner Regular Costumes
 *   - `ib_rare`        (4★ SR): Ice Burner Body Pieces (`top`, `bottom`, `gloves`, `shoes`)
 *   - `super_rare`     (5★ SSR):
 *       * Ice Burner Banners -> Ice Burner Weapons, Accessories & Hair (`weapon`, `hair`, `wings`, `crown`, etc.)
 *       * Pets Banner        -> Animated 3D Pets (dedicated banner, strictly Pets)
 *       * Mounts Banner      -> Animated 3D Riding Mounts (dedicated banner, strictly Mounts)
 */
import type { EquipSlotId } from "../inventory/types.ts";

export type GachaTierId = "crystal_filler" | "common" | "rare" | "ib_rare" | "super_rare";

/** Numeric rarity rank matching the 5-tier hierarchy: 1=Crystal Relic, 2=Equipment, 3=Rare, 4=IB Rare, 5=Super Rare. */
export type GachaRarity = 1 | 2 | 3 | 4 | 5;

export type CrystalFillerGrade = "fragment" | "crystal" | "star_core";

export interface CrystalFillerEntry {
  readonly itemId: number;
  readonly name: string;
  readonly sourceType: string;
  readonly grade: CrystalFillerGrade;
  readonly gradeLabel: string;
  readonly shatterAstrals: number;
  readonly shatterShards: number;
  readonly icon: string;
  readonly iconSha256: string;
  readonly description: string;
}

export interface CrystalFillerManifest {
  readonly version: number;
  readonly source: string;
  readonly item_count: number;
  readonly grade_counts: Record<CrystalFillerGrade, number>;
  readonly items: readonly CrystalFillerEntry[];
}

export interface CrystalPouchEntry {
  readonly itemId: number;
  readonly name: string;
  readonly icon: string;
  readonly grade: CrystalFillerGrade;
  readonly gradeLabel: string;
  readonly shatterAstrals: number;
  readonly shatterShards: number;
  readonly locked?: boolean;
  count: number;
}

export interface CrystalShatterResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly countBroken: number;
  readonly astralsGained: number;
  readonly shardsGained: number;
  readonly vouchersForged: number;
  readonly shatterPityProgress: number;
  readonly shatterPityThreshold: number;
  readonly name?: string;
}

export type BannerLaneId =
  | "ice_burner"
  | "companion_pets"
  | "companion_mounts"
  | "welcome_departure"
  | "standard_atelier";

export type GachaBannerId =
  | "ib_starlight_choir"
  | "companion_pets"
  | "companion_mounts"
  | "departure_skies"
  | "wanderers_atelier";

export type BannerCurrencyKind = "limited" | "standard";

export type BannerAtmosphereTheme = "feathers" | "blossoms" | "plasma" | "sunbeams";

export type GachaPrizeKind =
  | "crystal_filler"
  | "dungeon_equipment"
  | "regular_costume"
  | "ib_body_piece"
  | "ib_weapon"
  | "ib_accessory_hair"
  | "riding_mount"
  | "spirit_pet";

export interface DungeonEquipEntry {
  readonly itemId: number;
  readonly heroId: string;
  readonly equipPos: string;
  readonly equipSlot: EquipSlotId;
  readonly name: string;
  readonly description: string;
  readonly grade: string;
  readonly useLevel: number;
  readonly icon: string;
  readonly sourceIcon: string;
  readonly glbPath: string;
  readonly heroPaths?: Record<string, string>;
  readonly secondaryPath?: string;
  readonly secondaryAttachBone?: string;
  readonly secondarySourceMesh?: string;
  readonly mode: "skinned" | "attached";
  readonly attachBone: string;
  readonly sourceMesh: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface DungeonEquipManifest {
  readonly schema_version: number;
  readonly source: string;
  readonly item_count: number;
  readonly with_3d_glb_count: number;
  readonly by_hero_counts: Record<string, number>;
  readonly by_slot_counts: Record<string, number>;
  readonly items: readonly DungeonEquipEntry[];
}

export interface GachaPrizeSpec {
  readonly id: string;
  readonly tierId: GachaTierId;
  readonly rarity: GachaRarity;
  readonly kind: GachaPrizeKind;
  readonly name: string;
  readonly subtitle: string;
  /** Compact prestige category badge (`IB Weapon`, `IB Wings`, `IB Crown`, `IB Hair`, `3D Pet`, `3D Mount`, etc.). */
  readonly slotTag?: string;
  readonly icon: string;
  readonly heroId: string;
  /** Equipment or Costume slot (`weapon`/`top`/`bottom`/`gloves`/`shoes`/`costume_*`/`acc_*`). */
  readonly equipSlot?: EquipSlotId;
  /** Cash Shop `productNo` for costumes/IB items. */
  readonly productNo?: number;
  /** Dungeon/NPC Equipment itemId (for `dungeon_equipment` drops). */
  readonly dungeonEquipItemId?: number;
  /** Quest/Dungeon Crystal/Star/Stone filler itemId & scarce shatter pity yields. */
  readonly crystalItemId?: number;
  readonly crystalGrade?: CrystalFillerGrade;
  readonly shatterAstrals?: number;
  readonly shatterShards?: number;
  /** Gear manifest key (`productId` / itemId) for live 3D rendering. */
  readonly gearKey?: string;
  /** Companion manifest ID for Riding Mounts & Spirit Pets. */
  readonly companionId?: string;
  readonly companionKind?: "pet" | "mount";
  /** True when the 3D asset supports glowing FX or animated wings. */
  readonly hasResonanceFx?: boolean;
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
  /** Base probability of rolling Rare (3★ Non-IB Costume). */
  readonly baseThreeStarRate: number;
  /** Base probability of rolling Dungeon/NPC 3D Equipment (2★); remainder is 1★ Crystal/Star/Stone Filler Relics. */
  readonly baseEquipmentRate: number;
  readonly featuredRateUpRatio: number;
  readonly hasCarryOverGuarantee: boolean;
  /** Spark threshold in Starlight Crests (`0` = no spark). */
  readonly sparkThreshold: number;
  /** Max lifetime pulls (`50` for Departure Welcome banner, `0` = unlimited). */
  readonly maxLifetimePulls: number;
  readonly singleCostAstrals: number;
  readonly tenCostAstrals: number;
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
  readonly baseThreeStarPct: number;
  readonly baseCommonPct: number;
  readonly baseCrystalFillerPct: number;
}

export interface GachaBannerPool {
  readonly featuredSuperRare: readonly GachaPrizeSpec[];
  readonly standardSuperRare: readonly GachaPrizeSpec[];
  readonly featuredIbRare: readonly GachaPrizeSpec[];
  readonly standardIbRare: readonly GachaPrizeSpec[];
  readonly rareCostumes: readonly GachaPrizeSpec[];
  readonly commonEquipment: readonly GachaPrizeSpec[];
  readonly crystalFillers: readonly GachaPrizeSpec[];
}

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
  readonly bannerVideoUrl: string;
  readonly atmosphereTheme: BannerAtmosphereTheme;
  readonly superRareLabel: string;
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
  readonly tierId: GachaTierId;
  readonly rarity: GachaRarity;
  readonly isFeatured: boolean;
  readonly isNew: boolean;
  readonly prize: GachaPrizeSpec;
  readonly pityAtPull: number;
  readonly stardustAwarded: number;
  readonly lumenShardsAwarded: number;
  /** True on 12% of Super Rare pulls -> triggers Blue Archive-style envelope fakeout upgrade! */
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
  /** First-time per-lane 5★ Celebration Astral Rebate (+160 ✦ Rule of Abundance bonus!). */
  readonly celebrationAstralsAwarded: number;
  readonly pityAfter: LanePityState;
  readonly crestsAfter: number;
}

export interface GachaHistoryEntry {
  readonly id: string;
  readonly timestamp: number;
  readonly bannerId: GachaBannerId;
  readonly lane: BannerLaneId;
  readonly heroId: string;
  readonly tierId: GachaTierId;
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

export interface AbundanceMilestoneSpec {
  readonly threshold: number;
  readonly title: string;
  readonly label: string;
  readonly icon: string;
  readonly astrals?: number;
  readonly limitedVouchers?: number;
  readonly standardTickets?: number;
  readonly radiantStardust?: number;
}

export interface AbundanceMilestoneStatus extends AbundanceMilestoneSpec {
  readonly unlocked: boolean;
  readonly claimed: boolean;
  readonly canClaim: boolean;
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
  readonly monthlyLimit: number;
}

export interface IGachaRollProvider {
  readonly mode: "local_csprng" | "server_ws";
  nextUniform(): number;
  createReceiptId(bannerId: string, count: number, seq: number): string;
}

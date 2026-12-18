/**
 * Canonical types for HEAV3NS-CLIENT's Zenith v2 Factory-Pattern Fashion Showcase Stylist (`styling/`).
 */
import type { CashShopCatalogItem } from "../types.ts";
import type { EquipSlotId } from "../../inventory/types.ts";

export type FashionColorFamily =
  | "crimson"
  | "gold"
  | "bronze"
  | "rose"
  | "emerald"
  | "azure"
  | "cobalt"
  | "violet"
  | "obsidian"
  | "silver"
  | "ivory";

export type FashionTemperature = "warm" | "cool" | "neutral";

export type FashionThemeId =
  | "royal"
  | "celestial"
  | "gothic"
  | "cyber"
  | "street"
  | "oriental"
  | "whimsical";

export type SilhouetteRegister =
  | "regal_armor"
  | "formal_tailored"
  | "fantasy_mythic"
  | "cyber_tech"
  | "street_urban"
  | "casual_beach"
  | "novelty_gag";

export type AccessorySubRole =
  | ""
  | "cloak_cape"
  | "wings"
  | "halo_aura"
  | "tail"
  | "pet_mini"
  | "eyewear"
  | "headpiece"
  | "mask_gag";

export type ColorHarmonyScheme =
  | "exact_set"
  | "monochrome"
  | "analogous"
  | "complementary"
  | "royal_contrast"
  | "pastel_duo";

export type AllureArchetypeTag =
  | ""
  | "bikini_resort"
  | "dark_succubus"
  | "maid_coquette"
  | "rebel_biker"
  | "wild_huntress"
  | "silk_oriental"
  | "celestial_muse"
  | "accent_allure";

export type SpicyFocusLane =
  | "all"
  | "bikini_resort"
  | "dark_succubus"
  | "maid_coquette"
  | "rebel_biker"
  | "wild_huntress"
  | "silk_oriental"
  | "celestial_muse"
  | "after_hours_remix";

export type SpicyHeatLevel = "spicy" | "scorching";

export type HairKind = "" | "hat_hair" | "twintail" | "flowing" | "sleek";

export type AccessoryVibe =
  | ""
  | "sunglasses_chic"
  | "blush_beauty"
  | "demon_wings"
  | "angel_wings"
  | "fairy_wings"
  | "cyber_wings"
  | "kemono_tail"
  | "kemono_ears"
  | "dragon_tail"
  | "maid_lace"
  | "royal_crown"
  | "cyber_visor"
  | "face_mask"
  | "chef_novelty"
  | "vampire_cloak"
  | "halo_radiant";

export type FashionStyleModeId =
  | "auto"
  | "curated_set"
  | "color_harmony"
  | "theme_editorial"
  | "animated_fx"
  | "anchor_remix"
  | "spicy_allure";

export type FashionColorMood = "any" | "warm" | "cool" | "noir_gold" | "pastel";

export type OkLabTriplet = readonly [number, number, number];

/** Compact JSON record stored per productId in `staging/assets/fashion_style_index.json` (schema v3). */
export interface CompactFashionStyleEntry {
  p: string; // primaryHex
  a: string; // accentHex
  t3?: string; // tertiaryHex
  pl?: [number, number, number]; // primary OKLab [L, a, b]
  al?: [number, number, number]; // accent OKLab [L, a, b]
  pr?: number; // primary area ratio (0.30..0.95)
  h: number; // hue 0..359 or -1 for achromatic
  s: number; // sat 0..100
  l: number; // light 0..100
  c: FashionColorFamily;
  t: FashionTemperature;
  th: FashionThemeId[];
  reg?: SilhouetteRegister;
  sub?: AccessorySubRole;
  bk?: number; // real 3D GLB silhouette bulk tier (0=sleek, 1=tailored, 2=voluminous/armored)
  sp?: number; // real 3D GLB bounding-box span in cm
  sk?: string; // KOG mesh seriesKey (e.g. "cash_380", "event_07")
  vk?: string; // KOG XET variantKey (e.g. "A", "B")
  ns?: string; // Named Ice Burner / Cash series slug (e.g. "salvatore_solace")
  an?: number; // 1 if GLB has live embedded .X animations
  ss?: number; // 1 if self-skinned internal bone rig
  fx?: number; // 1 if ATTACHED_MESH / ATTACHED_PARTICLE / Hyper Awakening FX
  ap?: number; // Universal Visual Appeal Score (0..100)
  sp2?: number; // Spicy Allure Score (0..100)
  skp?: number; // Real GLB Texture Anime Skin-Exposure Ratio (0..100)
  hk?: HairKind; // Hair Silhouette & Hat-Clip Classifier (hat_hair / twintail / flowing / sleek)
  spg?: AllureArchetypeTag; // 7-Named-Lane Allure Archetype Tag
  av?: AccessoryVibe; // Strict 16-class Accessory Vibe Classifier
}

export interface FashionStyleIndex {
  schema_version: number;
  item_count: number;
  series_linked_count: number;
  named_series_count: number;
  color_family_counts: Record<string, number>;
  theme_counts: Record<string, number>;
  register_counts?: Record<string, number>;
  items: Record<string, CompactFashionStyleEntry>;
}

/** Rich runtime fashion descriptor attached to every 3D wearable Cash Shop item. */
export interface ItemStyleProfile {
  readonly productNo: number;
  readonly productId: number;
  readonly heroId: string;
  readonly slot: EquipSlotId;
  readonly item: CashShopCatalogItem;
  readonly primaryHex: string;
  readonly accentHex: string;
  readonly tertiaryHex: string;
  readonly primaryLab: OkLabTriplet;
  readonly accentLab: OkLabTriplet;
  readonly primaryRatio: number;
  readonly hue: number;
  readonly sat: number;
  readonly light: number;
  readonly colorFamily: FashionColorFamily;
  readonly temperature: FashionTemperature;
  readonly themes: readonly FashionThemeId[];
  readonly register: SilhouetteRegister;
  readonly subRole: AccessorySubRole;
  readonly bulkTier: 0 | 1 | 2;
  readonly spanCm: number;
  readonly seriesKey: string;
  readonly variantKey: string;
  readonly namedSeries: string;
  readonly hasAnimation: boolean;
  readonly selfSkinned: boolean;
  readonly hasSpecialFx: boolean;
  readonly appealScore: number; // 0..100
  readonly spiceScore: number; // 0..100
  readonly skinPct: number; // 0..100 real GLB skin exposure
  readonly hairKind: HairKind; // hat_hair / twintail / flowing / sleek
  readonly allureTag: AllureArchetypeTag;
  readonly accVibe: AccessoryVibe;
}

export interface StyleMatchBreakdown {
  readonly totalScore: number; // 0..100
  readonly colorScore: number; // 0..35 (OKLab + 60-30-10 discipline + value sculpting)
  readonly themeScore: number; // 0..25 (Theme cohesion)
  readonly registerScore: number; // 0..20 (Silhouette & formality register cohesion)
  readonly pairScore: number; // 0..12 (Structural pairs, 3D proportion & KOG series synergy)
  readonly completenessScore: number; // 0..8 (Full silhouette balance)
  readonly chromaticFamilyCount: number; // Distinct non-neutral fabric color families
  readonly chromaticBudgetOk: boolean; // <= 2 chromatic fabric families (true 60-30-10!)
  readonly distinctSeriesCount: number; // How many distinct KOG series were blended
  readonly appealAvg: number; // 0..100 mean universal visual appeal
  readonly spiceAvg: number; // 0..100 mean spicy allure score
  readonly skinAvg?: number; // 0..100 mean real body skin exposure
  readonly valueContrastScore: number; // 0..10 sculptural light/dark separation
}

export interface StyledLookPlan {
  readonly strategyId: Exclude<FashionStyleModeId, "auto">;
  readonly strategyLabel: string;
  readonly lookTitle: string;
  readonly subtitle: string;
  readonly themeId: FashionThemeId;
  readonly themeLabel: string;
  readonly register: SilhouetteRegister;
  readonly registerLabel: string;
  readonly harmonyScheme: ColorHarmonyScheme;
  readonly harmonyLabel: string;
  readonly colorFamily: FashionColorFamily;
  readonly swatches: readonly string[]; // 3..4 real hex swatches
  readonly score: StyleMatchBreakdown;
  readonly pinnedCount: number;
  readonly spicyMode: boolean;
  readonly spicyHeat?: SpicyHeatLevel;
  readonly spicyLaneId?: string;
  /** Ordered productNos to apply into the Fitting Room. */
  readonly productNos: readonly number[];
  /** Selected pieces by slot for direct inspection & telemetry. */
  readonly pieces: readonly ItemStyleProfile[];
  /** Signature hash used by anti-repeat history to guarantee fresh outfits on consecutive clicks. */
  readonly lookSignature: string;
}

export interface StyleGenerationContext {
  readonly heroId: string;
  readonly seed?: number;
  readonly recentSignatures: ReadonlySet<string>;
  /** Sliding-window per-item usage frequency for anti-mode-collapse exposure cooldown. */
  readonly recentItemCounts?: ReadonlyMap<number, number>;
  readonly preferredTheme?: FashionThemeId;
  readonly preferredColor?: FashionColorFamily;
  readonly preferredMood?: FashionColorMood;
  /** When true, engages high-allure Spicy fashion curation (8 lanes + real GLB skin discovery). */
  readonly spicyMode?: boolean;
  /** Spicy intensity tier (`spicy` vs `scorching` max allure). */
  readonly spicyHeat?: SpicyHeatLevel;
  /** Optional focused Spicy allure lane (`bikini_resort`, `dark_succubus`, `wild_huntress`, etc.). */
  readonly spicyLane?: SpicyFocusLane;
  /** Recently used Spicy lane IDs for automatic lane-breadth rotation across consecutive clicks. */
  readonly recentSpicyLanes?: readonly string[];
  /** Optional user-pinned pieces preserved verbatim while styling remaining slots around them. */
  readonly pinnedPieces?: readonly ItemStyleProfile[];
}

/** Open/Closed Factory Strategy interface for modular fashion stylists. */
export interface FashionStylistStrategy {
  readonly id: Exclude<FashionStyleModeId, "auto">;
  readonly label: string;
  readonly badge: string;
  readonly description: string;
  generateLook(
    pool: HeroFashionPool,
    ctx: StyleGenerationContext
  ): StyledLookPlan | null;
}

/** Pre-indexed per-hero wearable fashion catalog for O(1) slot/series/theme/color/register queries. */
export interface HeroFashionPool {
  readonly heroId: string;
  readonly allWearables: readonly ItemStyleProfile[];
  readonly byProductNo: ReadonlyMap<number, ItemStyleProfile>;
  readonly packages: readonly CashShopCatalogItem[];
  readonly bySlot: ReadonlyMap<EquipSlotId, readonly ItemStyleProfile[]>;
  readonly bySeriesVariant: ReadonlyMap<string, readonly ItemStyleProfile[]>;
  readonly byNamedSeries: ReadonlyMap<string, readonly ItemStyleProfile[]>;
  readonly byTheme: ReadonlyMap<FashionThemeId, readonly ItemStyleProfile[]>;
  readonly byColor: ReadonlyMap<FashionColorFamily, readonly ItemStyleProfile[]>;
  readonly byRegister: ReadonlyMap<SilhouetteRegister, readonly ItemStyleProfile[]>;
  readonly animatedOrFx: readonly ItemStyleProfile[];
  readonly spicyWearables: readonly ItemStyleProfile[];
}

export const FASHION_THEME_LABELS: Record<FashionThemeId, { label: string; icon: string }> = {
  royal: { label: "Royal & Knightly", icon: "👑" },
  celestial: { label: "Celestial & Solar", icon: "☀️" },
  gothic: { label: "Dark Gothic", icon: "🦇" },
  cyber: { label: "Cyber & Nasod", icon: "⚡" },
  street: { label: "Modern Street", icon: "🎧" },
  oriental: { label: "Mythic Oriental", icon: "🐉" },
  whimsical: { label: "Whimsical & Chic", icon: "🎀" },
};

export const SILHOUETTE_REGISTER_LABELS: Record<SilhouetteRegister, string> = {
  regal_armor: "Regal Armor",
  formal_tailored: "Tailored Formal",
  fantasy_mythic: "Mythic Fantasy",
  cyber_tech: "Cyber Tech",
  street_urban: "Urban Street",
  casual_beach: "Coastal Resort",
  novelty_gag: "Playful Novelty",
};

export const HARMONY_SCHEME_LABELS: Record<ColorHarmonyScheme, string> = {
  exact_set: "Signature Ensemble",
  monochrome: "Monochrome Edit",
  analogous: "Analogous Flow",
  complementary: "Complementary Pop",
  royal_contrast: "Royal Contrast",
  pastel_duo: "Pastel Duo",
};

export const COLOR_FAMILY_LABELS: Record<FashionColorFamily, string> = {
  crimson: "Crimson",
  gold: "Solar Gold",
  bronze: "Warm Bronze",
  rose: "Blush Rose",
  emerald: "Emerald",
  azure: "Frost Azure",
  cobalt: "Royal Cobalt",
  violet: "Obsidian Violet",
  obsidian: "Noir Obsidian",
  silver: "Chrome Silver",
  ivory: "Pure Ivory",
};

export const STYLE_MODE_OPTIONS: readonly {
  id: FashionStyleModeId;
  label: string;
  icon: string;
  hint: string;
}[] = [
  { id: "auto", label: "Auto Mix", icon: "✨", hint: "Rotates sets, OKLab color mix, themes & animated FX" },
  { id: "curated_set", label: "Full Set", icon: "👑", hint: "Complete matched Ice Burner & Cash series + paired FX" },
  { id: "color_harmony", label: "Color Mix", icon: "🎨", hint: "True cross-set 60-30-10 OKLab color-theory styling" },
  { id: "theme_editorial", label: "Theme Edit", icon: "🎭", hint: "Register-locked aesthetic tribe editorial lookbook" },
  { id: "animated_fx", label: "Animated FX", icon: "⚡", hint: "Coordinated ensemble built around live animated capes/wings/halos" },
  { id: "anchor_remix", label: "Build Around", icon: "📌", hint: "Keeps your pinned/worn centerpiece & styles every other slot around it" },
];

export const COLOR_MOOD_OPTIONS: readonly {
  id: FashionColorMood;
  label: string;
  icon: string;
}[] = [
  { id: "any", label: "Any", icon: "🌈" },
  { id: "warm", label: "Warm", icon: "🔥" },
  { id: "cool", label: "Cool", icon: "❄️" },
  { id: "noir_gold", label: "Noir & Gold", icon: "🖤" },
  { id: "pastel", label: "Pastel", icon: "🌸" },
];

export const SPICY_HEAT_OPTIONS: readonly {
  id: SpicyHeatLevel;
  label: string;
  icon: string;
}[] = [
  { id: "spicy", label: "Spicy", icon: "🌶️" },
  { id: "scorching", label: "Scorching Max", icon: "🔥" },
];

export const SPICY_LANE_OPTIONS: readonly {
  id: SpicyFocusLane;
  label: string;
  icon: string;
}[] = [
  { id: "all", label: "All Spicy", icon: "🌶️" },
  { id: "bikini_resort", label: "Swim", icon: "🏖️" },
  { id: "dark_succubus", label: "Siren", icon: "🦇" },
  { id: "maid_coquette", label: "Maid", icon: "🎀" },
  { id: "rebel_biker", label: "Rebel", icon: "⚡" },
  { id: "wild_huntress", label: "Huntress", icon: "🏹" },
  { id: "silk_oriental", label: "Silk", icon: "🌸" },
  { id: "celestial_muse", label: "Muse", icon: "👑" },
  { id: "after_hours_remix", label: "Remix", icon: "✨" },
];

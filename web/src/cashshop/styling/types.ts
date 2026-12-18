/**
 * Canonical types for HEAV3NS-CLIENT's Factory-Pattern Fashion Showcase Stylist (`styling/`).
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

export type ColorHarmonyScheme =
  | "exact_set"
  | "monochrome"
  | "analogous"
  | "complementary"
  | "royal_contrast"
  | "pastel_duo";

export type FashionStyleModeId =
  | "auto"
  | "curated_set"
  | "color_harmony"
  | "theme_editorial"
  | "animated_fx";

/** Compact JSON record stored per productId in `staging/assets/fashion_style_index.json`. */
export interface CompactFashionStyleEntry {
  p: string; // primaryHex
  a: string; // accentHex
  h: number; // hue 0..359 or -1 for achromatic
  s: number; // sat 0..100
  l: number; // light 0..100
  c: FashionColorFamily;
  t: FashionTemperature;
  th: FashionThemeId[];
  sk?: string; // KOG mesh seriesKey (e.g. "cash_380", "event_07")
  vk?: string; // KOG XET variantKey (e.g. "A", "B")
  ns?: string; // Named Ice Burner / Cash series slug (e.g. "salvatore_solace")
  an?: number; // 1 if GLB has live embedded .X animations
  ss?: number; // 1 if self-skinned internal bone rig
  fx?: number; // 1 if ATTACHED_MESH / ATTACHED_PARTICLE / Hyper Awakening FX
}

export interface FashionStyleIndex {
  schema_version: number;
  item_count: number;
  series_linked_count: number;
  named_series_count: number;
  color_family_counts: Record<string, number>;
  theme_counts: Record<string, number>;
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
  readonly hue: number;
  readonly sat: number;
  readonly light: number;
  readonly colorFamily: FashionColorFamily;
  readonly temperature: FashionTemperature;
  readonly themes: readonly FashionThemeId[];
  readonly seriesKey: string;
  readonly variantKey: string;
  readonly namedSeries: string;
  readonly hasAnimation: boolean;
  readonly selfSkinned: boolean;
  readonly hasSpecialFx: boolean;
}

export interface StyleMatchBreakdown {
  readonly totalScore: number; // 0..100
  readonly colorScore: number; // 0..40
  readonly themeScore: number; // 0..30
  readonly pairScore: number; // 0..20
  readonly completenessScore: number; // 0..10
}

export interface StyledLookPlan {
  readonly strategyId: Exclude<FashionStyleModeId, "auto">;
  readonly strategyLabel: string;
  readonly lookTitle: string;
  readonly subtitle: string;
  readonly themeId: FashionThemeId;
  readonly themeLabel: string;
  readonly harmonyScheme: ColorHarmonyScheme;
  readonly harmonyLabel: string;
  readonly colorFamily: FashionColorFamily;
  readonly swatches: readonly string[]; // 3..4 real hex swatches
  readonly score: StyleMatchBreakdown;
  /** Ordered productNos (or package + accessories) to apply into the Fitting Room. */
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
  readonly preferredTheme?: FashionThemeId;
  readonly preferredColor?: FashionColorFamily;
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

/** Pre-indexed per-hero wearable fashion catalog for O(1) slot/series/theme/color queries. */
export interface HeroFashionPool {
  readonly heroId: string;
  readonly allWearables: readonly ItemStyleProfile[];
  readonly packages: readonly CashShopCatalogItem[];
  readonly bySlot: ReadonlyMap<EquipSlotId, readonly ItemStyleProfile[]>;
  readonly bySeriesVariant: ReadonlyMap<string, readonly ItemStyleProfile[]>;
  readonly byNamedSeries: ReadonlyMap<string, readonly ItemStyleProfile[]>;
  readonly byTheme: ReadonlyMap<FashionThemeId, readonly ItemStyleProfile[]>;
  readonly byColor: ReadonlyMap<FashionColorFamily, readonly ItemStyleProfile[]>;
  readonly animatedOrFx: readonly ItemStyleProfile[];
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
  { id: "auto", label: "Auto Mix", icon: "✨", hint: "Rotates sets, color harmony, themes & animated FX" },
  { id: "curated_set", label: "Full Set", icon: "👑", hint: "Complete matched Ice Burner & Cash series + paired FX" },
  { id: "color_harmony", label: "Color Mix", icon: "🎨", hint: "Bespoke cross-set outfit using real color theory" },
  { id: "theme_editorial", label: "Theme Edit", icon: "🎭", hint: "Coordinated aesthetic tribe lookbook" },
  { id: "animated_fx", label: "Animated FX", icon: "⚡", hint: "Built around live animated capes, wings, halos & glow gear" },
];

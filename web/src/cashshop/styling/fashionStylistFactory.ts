/**
 * Modular Zenith v2 Fashion Stylist Factory (`FashionStylistFactory`).
 *
 * Open/Closed Factory Pattern managing 5 concrete `FashionStylistStrategy` implementations:
 *   - `curated_set`      (`CuratedSetStylist`)
 *   - `color_harmony`    (`ColorHarmonyStylist`)
 *   - `theme_editorial`  (`ThemeEditorialStylist`)
 *   - `animated_fx`      (`AnimatedFxShowcaseStylist`)
 *   - `anchor_remix`     (`AnchorRemixStylist` — automatically engaged when user pins >= 1 slot!)
 */
import {
  AnchorRemixStylist,
  AnimatedFxShowcaseStylist,
  ColorHarmonyStylist,
  CuratedSetStylist,
  SpicyAllureStylist,
  ThemeEditorialStylist,
} from "./strategies.ts";
import type {
  FashionColorFamily,
  FashionColorMood,
  FashionStyleModeId,
  FashionStylistStrategy,
  FashionThemeId,
  HeroFashionPool,
  ItemStyleProfile,
  SpicyFocusLane,
  SpicyHeatLevel,
  StyledLookPlan,
} from "./types.ts";

export type FashionStylistCreator = () => FashionStylistStrategy;

const DEFAULT_AUTO_ROTATION: readonly Exclude<FashionStyleModeId, "auto">[] = [
  "curated_set",
  "animated_fx",
  "color_harmony",
  "theme_editorial",
];

const SPICY_AUTO_ROTATION: readonly Exclude<FashionStyleModeId, "auto">[] = [
  "spicy_allure",
  "spicy_allure",
  "spicy_allure",
  "color_harmony",
  "animated_fx",
  "curated_set",
];

export class FashionStylistFactory {
  private readonly creators = new Map<Exclude<FashionStyleModeId, "auto">, FashionStylistCreator>();
  private readonly recentSignaturesByHero = new Map<string, string[]>();
  private readonly recentItemHistoryByHero = new Map<string, number[][]>();
  private readonly recentSpicyLanesByHero = new Map<string, string[]>();
  private readonly autoCursorByHero = new Map<string, number>();
  private readonly maxHistoryPerHero = 16;
  private readonly itemExposureWindow = 8;
  private readonly spicyLaneWindow = 7;

  constructor() {
    this.registerDefaultStrategies();
  }

  private registerDefaultStrategies(): void {
    this.registerStrategy("curated_set", () => new CuratedSetStylist());
    this.registerStrategy("color_harmony", () => new ColorHarmonyStylist());
    this.registerStrategy("theme_editorial", () => new ThemeEditorialStylist());
    this.registerStrategy("animated_fx", () => new AnimatedFxShowcaseStylist());
    this.registerStrategy("anchor_remix", () => new AnchorRemixStylist());
    this.registerStrategy("spicy_allure", () => new SpicyAllureStylist());
  }

  registerStrategy(
    id: Exclude<FashionStyleModeId, "auto">,
    creator: FashionStylistCreator
  ): this {
    this.creators.set(id, creator);
    return this;
  }

  createStrategy(id: Exclude<FashionStyleModeId, "auto">): FashionStylistStrategy {
    const creator = this.creators.get(id);
    if (!creator) {
      throw new Error(`Unknown FashionStylistStrategy '${id}'`);
    }
    return creator();
  }

  getRegisteredStrategies(): Exclude<FashionStyleModeId, "auto">[] {
    return Array.from(this.creators.keys());
  }

  clearHistory(heroId?: string): void {
    if (heroId) {
      this.recentSignaturesByHero.delete(heroId);
      this.recentItemHistoryByHero.delete(heroId);
      this.recentSpicyLanesByHero.delete(heroId);
      this.autoCursorByHero.delete(heroId);
    } else {
      this.recentSignaturesByHero.clear();
      this.recentItemHistoryByHero.clear();
      this.recentSpicyLanesByHero.clear();
      this.autoCursorByHero.clear();
    }
  }

  private getRecentItemCounts(heroId: string): Map<number, number> {
    const counts = new Map<number, number>();
    const window = this.recentItemHistoryByHero.get(heroId) ?? [];
    for (const ids of window) {
      for (const id of ids) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    return counts;
  }

  private recordHistory(heroId: string, plan: StyledLookPlan): void {
    const list = this.recentSignaturesByHero.get(heroId) ?? [];
    list.push(plan.lookSignature);
    if (list.length > this.maxHistoryPerHero) {
      list.splice(0, list.length - this.maxHistoryPerHero);
    }
    this.recentSignaturesByHero.set(heroId, list);

    const itemWin = this.recentItemHistoryByHero.get(heroId) ?? [];
    itemWin.push(plan.pieces.map((p) => p.productId));
    if (itemWin.length > this.itemExposureWindow) {
      itemWin.splice(0, itemWin.length - this.itemExposureWindow);
    }
    this.recentItemHistoryByHero.set(heroId, itemWin);

    if (plan.spicyLaneId) {
      const lanes = this.recentSpicyLanesByHero.get(heroId) ?? [];
      lanes.push(plan.spicyLaneId);
      if (lanes.length > this.spicyLaneWindow) {
        lanes.splice(0, lanes.length - this.spicyLaneWindow);
      }
      this.recentSpicyLanesByHero.set(heroId, lanes);
    }
  }

  /**
   * Generates a globally optimized, register-locked, 60-30-10 OKLab color-coordinated outfit
   * with sliding-window per-item exposure cooldown (eliminating accessory/piece mode collapse!).
   */
  generateStyledLook(
    pool: HeroFashionPool,
    options?: {
      mode?: FashionStyleModeId;
      seed?: number;
      preferredTheme?: FashionThemeId;
      preferredColor?: FashionColorFamily;
      preferredMood?: FashionColorMood;
      spicyMode?: boolean;
      spicyHeat?: SpicyHeatLevel;
      spicyLane?: SpicyFocusLane;
      pinnedPieces?: readonly ItemStyleProfile[];
    }
  ): StyledLookPlan | null {
    const pinned = options?.pinnedPieces ?? [];
    const spicyLane = options?.spicyLane ?? "all";
    const spicyMode = Boolean(options?.spicyMode) || spicyLane !== "all";
    const spicyHeat: SpicyHeatLevel = options?.spicyHeat ?? "scorching";
    const mode =
      pinned.length > 0 && (!options?.mode || options.mode === "auto")
        ? "anchor_remix"
        : spicyLane !== "all" && (!options?.mode || options.mode === "auto")
        ? "spicy_allure"
        : (options?.mode ?? "auto");
    const recentList = this.recentSignaturesByHero.get(pool.heroId) ?? [];
    const recentSet = new Set(recentList);
    const recentItemCounts = this.getRecentItemCounts(pool.heroId);
    const recentSpicyLanes = this.recentSpicyLanesByHero.get(pool.heroId) ?? [];

    const registered = this.getRegisteredStrategies();
    const rotation = spicyMode ? SPICY_AUTO_ROTATION : DEFAULT_AUTO_ROTATION;
    let order: Exclude<FashionStyleModeId, "auto">[];

    if (mode !== "auto" && this.creators.has(mode)) {
      order = [mode, ...rotation.filter((id) => id !== mode && this.creators.has(id))];
    } else {
      const cursor =
        options?.seed !== undefined
          ? Math.abs(Math.floor(options.seed)) % rotation.length
          : this.autoCursorByHero.get(pool.heroId) ?? 0;
      const rot = rotation.filter((id) => this.creators.has(id));
      const base = rot.length > 0 ? rot : registered;
      order = [...base.slice(cursor % base.length), ...base.slice(0, cursor % base.length)];
      if (options?.seed === undefined) {
        this.autoCursorByHero.set(pool.heroId, (cursor + 1) % base.length);
      }
    }

    for (let i = 0; i < order.length; i++) {
      const strat = this.createStrategy(order[i]);
      const plan = strat.generateLook(pool, {
        heroId: pool.heroId,
        seed: options?.seed !== undefined ? options.seed + i * 31 : undefined,
        recentSignatures: recentSet,
        recentItemCounts,
        preferredTheme: options?.preferredTheme,
        preferredColor: options?.preferredColor,
        preferredMood: options?.preferredMood,
        spicyMode,
        spicyHeat,
        spicyLane,
        recentSpicyLanes,
        pinnedPieces: pinned,
      });
      if (plan && plan.productNos.length > 0) {
        this.recordHistory(pool.heroId, plan);
        return plan;
      }
    }

    // Reset anti-repeat memory if hero has a compact wardrobe and retry once
    this.recentSignaturesByHero.delete(pool.heroId);
    const emptyRecent = new Set<string>();
    for (let i = 0; i < order.length; i++) {
      const strat = this.createStrategy(order[i]);
      const plan = strat.generateLook(pool, {
        heroId: pool.heroId,
        seed: options?.seed !== undefined ? options.seed + i * 97 + 7 : undefined,
        recentSignatures: emptyRecent,
        recentItemCounts,
        preferredTheme: options?.preferredTheme,
        preferredColor: options?.preferredColor,
        preferredMood: options?.preferredMood,
        spicyMode,
        spicyHeat,
        spicyLane,
        recentSpicyLanes,
        pinnedPieces: pinned,
      });
      if (plan && plan.productNos.length > 0) {
        this.recordHistory(pool.heroId, plan);
        return plan;
      }
    }

    return null;
  }
}

export function createDefaultFashionStylistFactory(): FashionStylistFactory {
  return new FashionStylistFactory();
}

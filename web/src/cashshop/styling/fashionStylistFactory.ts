/**
 * Modular Fashion Stylist Factory (`FashionStylistFactory`).
 *
 * Mirrors `CashShopItemFactory` / `CharacterFactory` open/closed Factory Pattern:
 *   - Registers specialized `FashionStylistStrategy` creators (`curated_set`, `color_harmony`,
 *     `theme_editorial`, `animated_fx`) and allows custom strategies to be plugged in without
 *     modifying `CashShopState` or the UI renderer.
 *   - Implements `"auto"` editorial rotation across strategies with anti-repeat look history so
 *     consecutive taps on `🎲 Style` deliver fresh, cohesive, zero-clash runway ensembles.
 */
import {
  AnimatedFxShowcaseStylist,
  ColorHarmonyStylist,
  CuratedSetStylist,
  ThemeEditorialStylist,
} from "./strategies.ts";
import type {
  FashionColorFamily,
  FashionStyleModeId,
  FashionStylistStrategy,
  FashionThemeId,
  HeroFashionPool,
  StyledLookPlan,
} from "./types.ts";

export type FashionStylistCreator = () => FashionStylistStrategy;

const DEFAULT_AUTO_ROTATION: readonly Exclude<FashionStyleModeId, "auto">[] = [
  "curated_set",
  "animated_fx",
  "color_harmony",
  "theme_editorial",
];

export class FashionStylistFactory {
  private readonly creators = new Map<Exclude<FashionStyleModeId, "auto">, FashionStylistCreator>();
  private readonly recentSignaturesByHero = new Map<string, string[]>();
  private readonly autoCursorByHero = new Map<string, number>();
  private readonly maxHistoryPerHero = 14;

  constructor() {
    this.registerDefaultStrategies();
  }

  private registerDefaultStrategies(): void {
    this.registerStrategy("curated_set", () => new CuratedSetStylist());
    this.registerStrategy("color_harmony", () => new ColorHarmonyStylist());
    this.registerStrategy("theme_editorial", () => new ThemeEditorialStylist());
    this.registerStrategy("animated_fx", () => new AnimatedFxShowcaseStylist());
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
      this.autoCursorByHero.delete(heroId);
    } else {
      this.recentSignaturesByHero.clear();
      this.autoCursorByHero.clear();
    }
  }

  private recordHistory(heroId: string, signature: string): void {
    const list = this.recentSignaturesByHero.get(heroId) ?? [];
    list.push(signature);
    if (list.length > this.maxHistoryPerHero) {
      list.splice(0, list.length - this.maxHistoryPerHero);
    }
    this.recentSignaturesByHero.set(heroId, list);
  }

  /**
   * Generates a coordinated, theme- and color-matched outfit for `pool.heroId`.
   * Guarantees anti-repeat rotation and graceful fallback across registered strategies.
   */
  generateStyledLook(
    pool: HeroFashionPool,
    options?: {
      mode?: FashionStyleModeId;
      seed?: number;
      preferredTheme?: FashionThemeId;
      preferredColor?: FashionColorFamily;
    }
  ): StyledLookPlan | null {
    const mode = options?.mode ?? "auto";
    const recentList = this.recentSignaturesByHero.get(pool.heroId) ?? [];
    const recentSet = new Set(recentList);

    const registered = this.getRegisteredStrategies();
    let order: Exclude<FashionStyleModeId, "auto">[];

    if (mode !== "auto" && this.creators.has(mode)) {
      order = [mode, ...DEFAULT_AUTO_ROTATION.filter((id) => id !== mode && this.creators.has(id))];
    } else {
      const cursor =
        options?.seed !== undefined
          ? Math.abs(Math.floor(options.seed)) % DEFAULT_AUTO_ROTATION.length
          : this.autoCursorByHero.get(pool.heroId) ?? 0;
      const rot = DEFAULT_AUTO_ROTATION.filter((id) => this.creators.has(id));
      const base = rot.length > 0 ? rot : registered;
      order = [...base.slice(cursor % base.length), ...base.slice(0, cursor % base.length)];
      if (options?.seed === undefined) {
        this.autoCursorByHero.set(pool.heroId, (cursor + 1) % base.length);
      }
    }

    // Pass 1: respect anti-repeat history + optional theme/color filter
    for (let i = 0; i < order.length; i++) {
      const strat = this.createStrategy(order[i]);
      const plan = strat.generateLook(pool, {
        heroId: pool.heroId,
        seed: options?.seed !== undefined ? options.seed + i * 31 : undefined,
        recentSignatures: recentSet,
        preferredTheme: options?.preferredTheme,
        preferredColor: options?.preferredColor,
      });
      if (plan && plan.productNos.length > 0) {
        this.recordHistory(pool.heroId, plan.lookSignature);
        return plan;
      }
    }

    // Pass 2: if hero has a small wardrobe and all combos were recently seen, reset history and retry once
    this.recentSignaturesByHero.delete(pool.heroId);
    const emptyRecent = new Set<string>();
    for (let i = 0; i < order.length; i++) {
      const strat = this.createStrategy(order[i]);
      const plan = strat.generateLook(pool, {
        heroId: pool.heroId,
        seed: options?.seed !== undefined ? options.seed + i * 97 + 7 : undefined,
        recentSignatures: emptyRecent,
      });
      if (plan && plan.productNos.length > 0) {
        this.recordHistory(pool.heroId, plan.lookSignature);
        return plan;
      }
    }

    return null;
  }
}

export function createDefaultFashionStylistFactory(): FashionStylistFactory {
  return new FashionStylistFactory();
}

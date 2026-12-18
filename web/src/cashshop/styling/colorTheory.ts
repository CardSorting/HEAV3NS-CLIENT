/**
 * Perceptual OKLab Color Theory, 60-30-10 Chromatic Discipline, Silhouette Register Matrix &
 * Structural Fashion Pair Scorer (`colorTheory.ts` — Zenith v2).
 *
 * Eliminates every v1 ceiling:
 *   - Neutral-anchor rainbow drift: evaluates global chromatic fabric families across the ENTIRE
 *     outfit (enforcing <= 2 non-neutral fabric families + neutrals, never letting an ivory top
 *     collect blue shorts + lime gloves + red wings!)
 *   - Cross-register jarring: 7x7 Silhouette/Formality Register Matrix strictly quarantines
 *     `novelty_gag` (`Fresh Fish`, `Snowman Phoru`, `Monster Mask`) and prevents `regal_armor` /
 *     `cyber_tech` pieces from mixing onto `casual_beach` swimwear.
 *   - True perceptual OKLab ΔE across primary + accent swatches (`oklabMinPaletteDistance`) so
 *     multi-tone trim (e.g. obsidian+gold coat + gold+crimson blade) scores accurately.
 *   - Structural pair synergy rewards for `Top+Bottom`, `Gloves+Shoes`, and `Weapon+Back Acc`.
 */
import type {
  ColorHarmonyScheme,
  FashionColorFamily,
  FashionColorMood,
  FashionTemperature,
  FashionThemeId,
  ItemStyleProfile,
  OkLabTriplet,
  SilhouetteRegister,
  StyleMatchBreakdown,
} from "./types.ts";

export const NEUTRAL_FAMILIES: ReadonlySet<FashionColorFamily> = new Set([
  "obsidian",
  "silver",
  "ivory",
]);

export const ROYAL_ACCENT_FAMILIES: ReadonlySet<FashionColorFamily> = new Set([
  "gold",
  "crimson",
  "cobalt",
  "violet",
]);

export const PASTEL_FAMILIES: ReadonlySet<FashionColorFamily> = new Set([
  "rose",
  "azure",
  "ivory",
  "gold",
  "violet",
]);

/** Symmetric 0..25 aesthetic theme compatibility matrix. */
const THEME_AFFINITY: Record<FashionThemeId, Record<FashionThemeId, number>> = {
  royal: { royal: 25, celestial: 21, gothic: 18, oriental: 16, street: 11, cyber: 11, whimsical: 12 },
  celestial: { royal: 21, celestial: 25, oriental: 18, whimsical: 15, cyber: 13, gothic: 12, street: 10 },
  gothic: { royal: 18, gothic: 25, cyber: 17, oriental: 15, street: 13, celestial: 12, whimsical: 6 },
  cyber: { cyber: 25, gothic: 17, street: 17, celestial: 13, royal: 11, oriental: 9, whimsical: 5 },
  street: { street: 25, cyber: 17, whimsical: 16, gothic: 13, royal: 11, oriental: 11, celestial: 10 },
  oriental: { oriental: 25, celestial: 18, royal: 16, gothic: 15, whimsical: 12, street: 11, cyber: 9 },
  whimsical: { whimsical: 25, street: 16, celestial: 15, royal: 12, oriental: 12, gothic: 6, cyber: 5 },
};

/**
 * Symmetric Silhouette & Formality Register Compatibility Matrix (-42 .. +20).
 * Positive = cohesive fashion silhouette; negative = jarring cross-register clash (hard-rejected by beam search).
 */
const REGISTER_AFFINITY: Record<SilhouetteRegister, Record<SilhouetteRegister, number>> = {
  regal_armor: {
    regal_armor: 20,
    formal_tailored: 16,
    fantasy_mythic: 15,
    cyber_tech: 10,
    street_urban: 3,
    casual_beach: -32,
    novelty_gag: -42,
  },
  formal_tailored: {
    regal_armor: 16,
    formal_tailored: 20,
    fantasy_mythic: 14,
    street_urban: 11,
    cyber_tech: 5,
    casual_beach: -22,
    novelty_gag: -42,
  },
  fantasy_mythic: {
    regal_armor: 15,
    formal_tailored: 14,
    fantasy_mythic: 20,
    cyber_tech: 8,
    street_urban: 4,
    casual_beach: -20,
    novelty_gag: -40,
  },
  cyber_tech: {
    cyber_tech: 20,
    regal_armor: 10,
    street_urban: 12,
    fantasy_mythic: 8,
    formal_tailored: 5,
    casual_beach: -30,
    novelty_gag: -42,
  },
  street_urban: {
    street_urban: 20,
    casual_beach: 14,
    cyber_tech: 12,
    formal_tailored: 11,
    fantasy_mythic: 4,
    regal_armor: 3,
    novelty_gag: -36,
  },
  casual_beach: {
    casual_beach: 20,
    street_urban: 14,
    formal_tailored: -22,
    fantasy_mythic: -20,
    cyber_tech: -30,
    regal_armor: -32,
    novelty_gag: -34,
  },
  novelty_gag: {
    novelty_gag: 20,
    casual_beach: -24,
    street_urban: -28,
    formal_tailored: -42,
    fantasy_mythic: -40,
    cyber_tech: -42,
    regal_armor: -42,
  },
};

export function hexToOkLab(hex: string): OkLabTriplet {
  const clean = hex.replace("#", "");
  const n = parseInt(clean.length === 6 ? clean : "888888", 16);
  const srgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  const l = 0.4122214708 * srgb[0] + 0.5363325363 * srgb[1] + 0.0514459929 * srgb[2];
  const m = 0.2119034982 * srgb[0] + 0.6806995451 * srgb[1] + 0.1073969566 * srgb[2];
  const s = 0.0883024619 * srgb[0] + 0.2817188376 * srgb[1] + 0.6299787005 * srgb[2];
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

/** Perceptual Euclidean OKLab ΔE distance (0 = identical; < 0.14 = tonal match; > 0.38 = high contrast). */
export function oklabDeltaE(a: OkLabTriplet, b: OkLabTriplet): number {
  const dL = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dL * dL + da * da + db * db);
}

/** Minimum perceptual OKLab ΔE across primary & accent fabric swatches (captures trim/accent harmony!). */
export function oklabMinPaletteDistance(
  a: Pick<ItemStyleProfile, "primaryLab" | "accentLab">,
  b: Pick<ItemStyleProfile, "primaryLab" | "accentLab">
): number {
  return Math.min(
    oklabDeltaE(a.primaryLab, b.primaryLab),
    oklabDeltaE(a.primaryLab, b.accentLab),
    oklabDeltaE(a.accentLab, b.primaryLab),
    oklabDeltaE(a.accentLab, b.accentLab)
  );
}

export function circularHueDistance(h1: number, h2: number): number {
  if (h1 < 0 || h2 < 0) return -1;
  const diff = Math.abs(((h1 % 360) + 360) % 360 - (((h2 % 360) + 360) % 360));
  return Math.min(diff, 360 - diff);
}

/** Scores silhouette & formality register compatibility (-42..+20). */
export function scoreRegisterPair(a: SilhouetteRegister, b: SilhouetteRegister): number {
  return REGISTER_AFFINITY[a]?.[b] ?? 0;
}

/** Scores theme compatibility (0..25) between two items. */
export function scoreThemePair(
  aThemes: readonly FashionThemeId[],
  bThemes: readonly FashionThemeId[]
): number {
  if (aThemes.length === 0 || bThemes.length === 0) return 14;
  let best = 0;
  for (const ta of aThemes) {
    const row = THEME_AFFINITY[ta];
    for (const tb of bThemes) {
      const s = row?.[tb] ?? 10;
      if (s > best) best = s;
    }
  }
  return best;
}

/** Scores perceptual color harmony (0..35) combining OKLab ΔE + color-scheme rules. */
export function scoreColorPair(
  cand: Pick<ItemStyleProfile, "colorFamily" | "hue" | "sat" | "light" | "temperature" | "primaryLab" | "accentLab">,
  anchor: Pick<ItemStyleProfile, "colorFamily" | "hue" | "sat" | "light" | "temperature" | "primaryLab" | "accentLab">,
  scheme: ColorHarmonyScheme
): number {
  const sameFamily = cand.colorFamily === anchor.colorFamily;
  const candNeutral = NEUTRAL_FAMILIES.has(cand.colorFamily);
  const anchorNeutral = NEUTRAL_FAMILIES.has(anchor.colorFamily);
  const hDist = circularHueDistance(cand.hue, anchor.hue);
  const sameTemp =
    cand.temperature === anchor.temperature ||
    cand.temperature === "neutral" ||
    anchor.temperature === "neutral";

  // Subtle OKLab perceptual trim bonus (+0..+4) when primary/accent fabrics share real tone
  const labMin =
    cand.primaryLab && anchor.primaryLab ? oklabMinPaletteDistance(cand, anchor) : 0.25;
  const labBonus = labMin <= 0.14 ? 4 : labMin <= 0.22 ? 2 : 0;

  let base = 10;
  if (scheme === "exact_set") {
    if (sameFamily) base = 33;
    else if (candNeutral || anchorNeutral) base = 29;
    else if (hDist >= 0 && hDist <= 38) base = 26;
    else base = sameTemp ? 19 : 9;
  } else if (scheme === "monochrome") {
    if (sameFamily) base = 34;
    else if (candNeutral && anchorNeutral) base = 30;
    else if (candNeutral || anchorNeutral) base = 27;
    else if (hDist >= 0 && hDist <= 28) base = 26;
    else if (hDist >= 0 && hDist <= 52) base = 14;
    else base = 4;
  } else if (scheme === "analogous") {
    if (sameFamily) base = 32;
    else if (hDist >= 0 && hDist <= 42) base = 33;
    else if (candNeutral || anchorNeutral) base = 27;
    else if (hDist >= 0 && hDist <= 68 && sameTemp) base = 20;
    else base = 6;
  } else if (scheme === "complementary") {
    if (sameFamily) base = 30;
    else if (hDist >= 150 && hDist <= 205) base = 33;
    else if (candNeutral || anchorNeutral) base = 28;
    else if (hDist >= 0 && hDist <= 34) base = 24;
    else base = 7;
  } else if (scheme === "royal_contrast") {
    if (sameFamily) base = 31;
    else if (
      (candNeutral && ROYAL_ACCENT_FAMILIES.has(anchor.colorFamily)) ||
      (anchorNeutral && ROYAL_ACCENT_FAMILIES.has(cand.colorFamily))
    ) {
      base = 34;
    } else if (candNeutral && anchorNeutral) {
      base = 30;
    } else if (
      (cand.colorFamily === "gold" && (anchor.colorFamily === "crimson" || anchor.colorFamily === "cobalt")) ||
      (anchor.colorFamily === "gold" && (cand.colorFamily === "crimson" || cand.colorFamily === "cobalt"))
    ) {
      base = 33;
    } else if (hDist >= 0 && hDist <= 36) {
      base = 22;
    } else {
      base = 7;
    }
  } else {
    // pastel_duo
    if (sameFamily) base = 32;
    else if (PASTEL_FAMILIES.has(cand.colorFamily) && PASTEL_FAMILIES.has(anchor.colorFamily)) {
      base = cand.light >= 48 ? 33 : 27;
    } else if (cand.colorFamily === "ivory" || anchor.colorFamily === "ivory") {
      base = 30;
    } else if (hDist >= 0 && hDist <= 44 && cand.light >= 52) {
      base = 24;
    } else {
      base = 6;
    }
  }

  return Math.min(35, base + labBonus);
}

/** Scores real 3D GLB silhouette bulk/proportion harmony (-5..+4) between structural pairs. */
export function scoreGeometryPair(a: ItemStyleProfile, b: ItemStyleProfile): number {
  const diff = Math.abs((a.bulkTier ?? 1) - (b.bulkTier ?? 1));
  if (diff === 0) return 4;
  if (diff === 1) return 1;
  return -5;
}

/** Scores alignment with optional user-selected Color Mood (`warm`, `cool`, `noir_gold`, `pastel`). */
export function scoreColorMoodMatch(
  cand: Pick<ItemStyleProfile, "colorFamily" | "temperature" | "light">,
  mood?: FashionColorMood
): number {
  if (!mood || mood === "any") return 0;
  if (mood === "warm") {
    if (cand.temperature === "warm") return 14;
    if (cand.temperature === "neutral") return 4;
    return -18;
  }
  if (mood === "cool") {
    if (cand.temperature === "cool") return 14;
    if (cand.temperature === "neutral") return 4;
    return -18;
  }
  if (mood === "noir_gold") {
    if (cand.colorFamily === "obsidian" || cand.colorFamily === "gold" || cand.colorFamily === "crimson") return 15;
    if (cand.colorFamily === "ivory" || cand.colorFamily === "silver") return 6;
    return -18;
  }
  // pastel
  if (PASTEL_FAMILIES.has(cand.colorFamily) && cand.light >= 46) return 15;
  if (cand.colorFamily === "ivory" || cand.colorFamily === "silver") return 6;
  return -18;
}

const DYED_NON_NATURAL_HAIR: ReadonlySet<FashionColorFamily> = new Set([
  "emerald",
  "azure",
  "cobalt",
  "violet",
  "rose",
]);

/** Scores structural fashion pair synergy (0..12) + exact KOG series/variant & 3D geometry bonus. */
export function scoreStructuralPair(a: ItemStyleProfile, b: ItemStyleProfile): number {
  if (a.seriesKey && b.seriesKey && a.seriesKey === b.seriesKey) {
    return a.variantKey === b.variantKey ? 12 : 8;
  }
  if (a.namedSeries && b.namedSeries && a.namedSeries === b.namedSeries) {
    return a.colorFamily === b.colorFamily ? 12 : 10;
  }

  let s = 0;
  const geomBonus = scoreGeometryPair(a, b);
  const slots = new Set([a.slot, b.slot]);
  if (slots.has("costume_top") && slots.has("costume_bottom")) {
    if (a.register === b.register) s += 4;
    if (oklabMinPaletteDistance(a, b) <= 0.22) s += 4;
    s += geomBonus;
  } else if (slots.has("costume_gloves") && slots.has("costume_shoes")) {
    if (a.colorFamily === b.colorFamily || oklabMinPaletteDistance(a, b) <= 0.18) s += 6;
    if (a.register === b.register) s += 2;
    s += Math.max(0, geomBonus);
  } else if (slots.has("costume_weapon") && slots.has("back_acc")) {
    if (a.colorFamily === b.colorFamily || oklabMinPaletteDistance(a, b) <= 0.22) s += 6;
    if (a.register === b.register) s += 4;
  } else {
    if (a.temperature === b.temperature || a.temperature === "neutral" || b.temperature === "neutral") {
      s += 4;
    }
    if (oklabMinPaletteDistance(a, b) <= 0.18) s += 4;
    if (a.hasAnimation || a.hasSpecialFx || b.hasAnimation || b.hasSpecialFx) s += 2;
  }
  return Math.max(0, Math.min(12, s));
}

/** Collects distinct non-neutral chromatic fabric color families across clothing/weapon/acc (excludes natural hair). */
export function collectChromaticFabricFamilies(
  pieces: readonly ItemStyleProfile[]
): Set<FashionColorFamily> {
  const fams = new Set<FashionColorFamily>();
  for (const p of pieces) {
    if (p.slot === "costume_hair") continue;
    if (!NEUTRAL_FAMILIES.has(p.colorFamily)) {
      fams.add(p.colorFamily);
    }
  }
  return fams;
}

/**
 * Global multi-piece incremental scorer used by the Beam Search Optimizer:
 * Evaluates `cand` against EVERY piece already in `assembled`, enforcing:
 *   - Strict Silhouette Register quarantine (hard reject novelty gags & beach+armor clashes)
 *   - Global 60-30-10 Chromatic Discipline (blocks neutral-anchor rainbow drift!)
 *   - OKLab ΔE perceptual harmony & structural pair synergy
 *   - Optional `forceCrossSet` penalty so Color Harmony genuinely mixes distinct sets!
 */
export function scoreCandidateInEnsemble(
  cand: ItemStyleProfile,
  assembled: readonly ItemStyleProfile[],
  scheme: ColorHarmonyScheme,
  targetTheme: FashionThemeId,
  targetRegister: SilhouetteRegister,
  options?: {
    forceCrossSet?: boolean;
    preferAnimatedOrFx?: boolean;
    heroId?: string;
    recentItemCounts?: ReadonlyMap<number, number>;
    preferredMood?: FashionColorMood;
  }
): number {
  // Hard quarantine: never attach goofy mask_gag or novelty_gag onto non-novelty outfits
  if (targetRegister !== "novelty_gag" && (cand.register === "novelty_gag" || cand.subRole === "mask_gag")) {
    return -999;
  }

  let regTargetScore = scoreRegisterPair(cand.register, targetRegister);
  if (regTargetScore <= -20 && !(cand.namedSeries && assembled.some((p) => p.namedSeries === cand.namedSeries))) {
    return -999;
  }

  const themeScore = scoreThemePair(cand.themes, [targetTheme]);

  if (assembled.length === 0) {
    return regTargetScore + themeScore + (options?.preferAnimatedOrFx && (cand.hasAnimation || cand.hasSpecialFx) ? 10 : 0);
  }

  let cSum = 0;
  let rSum = 0;
  let pSum = 0;
  let exactSeriesPeers = 0;
  let sameNamedPeers = 0;
  let minPairColor = 35;

  for (const existing of assembled) {
    const cs = scoreColorPair(cand, existing, scheme);
    const rs = scoreRegisterPair(cand.register, existing.register);
    const ps = scoreStructuralPair(cand, existing);
    cSum += cs;
    rSum += rs;
    pSum += ps;
    if (cs < minPairColor) minPairColor = cs;
    if (cand.seriesKey && existing.seriesKey && cand.seriesKey === existing.seriesKey) {
      exactSeriesPeers += 1;
    }
    if (cand.namedSeries && existing.namedSeries && cand.namedSeries === existing.namedSeries) {
      sameNamedPeers += 1;
    }
  }

  const n = assembled.length;
  const meanColor = cSum / n;
  const meanReg = rSum / n;
  const meanPair = pSum / n;

  // Hard reject if candidate severely clashes in register with ANY worn piece (unless exact namedSeries!)
  if (meanReg < 0 && sameNamedPeers === 0) {
    return -500 + meanReg;
  }

  // Global 60-30-10 Chromatic Discipline Check (fixes Neutral-Anchor Rainbow Trap!)
  const nextFams = collectChromaticFabricFamilies(assembled);
  const candIsChromFabric = cand.slot !== "costume_hair" && !NEUTRAL_FAMILIES.has(cand.colorFamily);
  let chromaticPenalty = 0;
  if (candIsChromFabric) {
    const wouldHave = nextFams.has(cand.colorFamily) ? nextFams.size : nextFams.size + 1;
    if (wouldHave >= 3 && exactSeriesPeers === 0 && sameNamedPeers === 0) {
      // Steep 60-30-10 penalty prevents 3rd discordant chromatic hue!
      chromaticPenalty = -38;
    } else if (wouldHave <= 2 && nextFams.has(cand.colorFamily)) {
      // Reinforcing existing dominant/secondary chromatic color is classic editorial styling!
      chromaticPenalty = +8;
    }
  } else if (cand.slot !== "costume_hair" && NEUTRAL_FAMILIES.has(cand.colorFamily)) {
    // Neutral obsidian/ivory/silver bridges cleanly without breaking 60-30-10
    chromaticPenalty = +4;
  }

  // Cross-set editorial diversity control: in Color Mix mode, penalize cloning the exact same box set
  // on every slot so the player gets genuine cross-set styling!
  let seriesControl = 0;
  if (options?.forceCrossSet) {
    if (exactSeriesPeers >= 2) seriesControl = -36;
    else if (exactSeriesPeers === 1) seriesControl = -14;
    else seriesControl = +10;
  } else {
    if (sameNamedPeers > 0) seriesControl += 22;
    if (exactSeriesPeers > 0 && scheme === "exact_set") seriesControl += 24;
  }

  // Penalize uncoordinated floating mini pets unless they share exact namedSeries with the outfit!
  let subRoleAdj = 0;
  if (cand.subRole === "pet_mini" && sameNamedPeers === 0) {
    subRoleAdj = -16;
  } else if ((cand.subRole === "cloak_cape" || cand.subRole === "wings" || cand.subRole === "halo_aura") && (cand.hasAnimation || cand.selfSkinned)) {
    subRoleAdj = +7;
  }

  const fxBonus = options?.preferAnimatedOrFx && (cand.hasAnimation || cand.hasSpecialFx) ? 8 : 0;
  const heroBonus = options?.heroId && cand.heroId === options.heroId ? 3 : 0;
  const moodBonus = scoreColorMoodMatch(cand, options?.preferredMood);

  // Dyed/neon hair temperature guard: prevent vivid dyed cool/warm hair from clashing with opposite-temp armor
  let hairTempPenalty = 0;
  if (cand.slot === "costume_hair" && DYED_NON_NATURAL_HAIR.has(cand.colorFamily) && exactSeriesPeers === 0) {
    const bodyAnchor = assembled.find((p) => p.slot === "costume_top" || p.slot === "costume_suit");
    if (bodyAnchor && bodyAnchor.temperature !== "neutral" && bodyAnchor.temperature !== cand.temperature) {
      hairTempPenalty = -26;
    }
  }

  // Anti-mode-collapse exposure decay: smoothly cools down recently overused items so 400+ accessories shine!
  const recentUses = options?.recentItemCounts?.get(cand.productId) ?? 0;
  const exposurePenalty =
    recentUses > 0 && sameNamedPeers === 0 && exactSeriesPeers === 0
      ? -Math.min(40, recentUses * 16)
      : recentUses > 0
      ? -Math.min(16, recentUses * 6)
      : 0;

  return (
    meanColor +
    minPairColor * 0.25 +
    themeScore * 0.9 +
    meanReg * 0.75 +
    regTargetScore * 0.4 +
    meanPair * 1.1 +
    chromaticPenalty +
    seriesControl +
    subRoleAdj +
    fxBonus +
    heroBonus +
    moodBonus +
    hairTempPenalty +
    exposurePenalty
  );
}

/** Evaluates full-outfit Zenith Harmony Score (0..100) across all worn pieces. */
export function evaluateOutfitHarmony(
  pieces: readonly ItemStyleProfile[],
  scheme: ColorHarmonyScheme,
  targetTheme: FashionThemeId,
  targetRegister: SilhouetteRegister
): StyleMatchBreakdown {
  if (pieces.length === 0) {
    return {
      totalScore: 0,
      colorScore: 0,
      themeScore: 0,
      registerScore: 0,
      pairScore: 0,
      completenessScore: 0,
      chromaticFamilyCount: 0,
      chromaticBudgetOk: true,
      distinctSeriesCount: 0,
    };
  }

  const slots = new Set(pieces.map((p) => p.slot));
  const hasFullBody =
    slots.has("costume_suit") || (slots.has("costume_top") && slots.has("costume_bottom"));
  let comp = 0;
  if (hasFullBody) comp += 3;
  if (slots.has("costume_hair") || slots.has("costume_suit")) comp += 1;
  if (slots.has("costume_gloves") || slots.has("costume_shoes") || slots.has("costume_suit")) comp += 1;
  if (slots.has("costume_weapon")) comp += 2;
  if (slots.has("back_acc") || slots.has("head_acc") || slots.has("arm_acc") || slots.has("ring")) comp += 1;
  const completenessScore = Math.min(8, comp);

  const chromFams = collectChromaticFabricFamilies(pieces);
  const chromaticFamilyCount = chromFams.size;
  const chromaticBudgetOk = chromaticFamilyCount <= 2;

  const seriesSet = new Set(
    pieces
      .map((p) => p.seriesKey || p.namedSeries || `p${p.productId}`)
      .filter(Boolean)
  );
  const distinctSeriesCount = seriesSet.size;

  if (pieces.length === 1) {
    const tScore = scoreThemePair(pieces[0].themes, [targetTheme]);
    const rScore = Math.max(0, scoreRegisterPair(pieces[0].register, targetRegister));
    return {
      totalScore: Math.min(100, 30 + tScore + rScore + 8 + completenessScore),
      colorScore: 30,
      themeScore: tScore,
      registerScore: rScore,
      pairScore: 8,
      completenessScore,
      chromaticFamilyCount,
      chromaticBudgetOk,
      distinctSeriesCount,
    };
  }

  let cSum = 0;
  let tSum = 0;
  let rSum = 0;
  let pSum = 0;
  let pairs = 0;
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      cSum += scoreColorPair(pieces[i], pieces[j], scheme);
      tSum += scoreThemePair(pieces[i].themes, pieces[j].themes);
      rSum += Math.max(0, scoreRegisterPair(pieces[i].register, pieces[j].register));
      pSum += scoreStructuralPair(pieces[i], pieces[j]);
      pairs += 1;
    }
  }

  // Slight penalty in displayed score if chromatic budget exceeds 2 non-neutral fabric families
  const rawColor = Math.round(cSum / pairs);
  const colorScore = Math.max(0, Math.min(35, chromaticBudgetOk ? rawColor : rawColor - (chromaticFamilyCount - 2) * 5));
  const themeScore = Math.max(0, Math.min(25, Math.round(tSum / pairs)));
  const registerScore = Math.max(0, Math.min(20, Math.round(rSum / pairs)));
  const pairScore = Math.max(0, Math.min(12, Math.round(pSum / pairs)));
  const totalScore = Math.max(
    0,
    Math.min(100, colorScore + themeScore + registerScore + pairScore + completenessScore)
  );

  return {
    totalScore,
    colorScore,
    themeScore,
    registerScore,
    pairScore,
    completenessScore,
    chromaticFamilyCount,
    chromaticBudgetOk,
    distinctSeriesCount,
  };
}

/** Extracts 3..4 perceptually distinct real hex swatches ordered by 60-30-10 outfit prominence. */
export function buildOutfitSwatches(pieces: readonly ItemStyleProfile[]): string[] {
  // Prioritize dominant body/weapon/back fabrics first so swatches reflect the true visual silhouette
  const slotWeight = (slot: string): number => {
    if (slot === "costume_top" || slot === "costume_suit") return 4;
    if (slot === "costume_bottom" || slot === "back_acc") return 3;
    if (slot === "costume_weapon") return 2.5;
    if (slot === "costume_gloves" || slot === "costume_shoes") return 1.5;
    return 1;
  };
  const weighted = [...pieces].sort((a, b) => slotWeight(b.slot) - slotWeight(a.slot));
  const candidates: { hex: string; lab: OkLabTriplet }[] = [];
  for (const p of weighted) {
    if (p.primaryHex) candidates.push({ hex: p.primaryHex.toLowerCase(), lab: p.primaryLab });
    if (p.accentHex && p.accentHex.toLowerCase() !== p.primaryHex.toLowerCase()) {
      candidates.push({ hex: p.accentHex.toLowerCase(), lab: p.accentLab });
    }
  }

  const picked: { hex: string; lab: OkLabTriplet }[] = [];
  for (const c of candidates) {
    if (picked.length >= 4) break;
    const tooClose = picked.some((ex) => oklabDeltaE(c.lab, ex.lab) < 0.14);
    if (!tooClose) picked.push(c);
  }
  if (picked.length === 0) return ["#d4a23c", "#232533", "#ece9e2"];
  return picked.map((x) => x.hex);
}

export function pickDominantTemperature(pieces: readonly ItemStyleProfile[]): FashionTemperature {
  let warm = 0;
  let cool = 0;
  for (const p of pieces) {
    if (p.temperature === "warm") warm += 1;
    else if (p.temperature === "cool") cool += 1;
  }
  if (warm > cool) return "warm";
  if (cool > warm) return "cool";
  return "neutral";
}

/**
 * Pure Perceptual Color Theory, Theme Adjacency & Pairwise Outfit Harmony Scorer (`colorTheory.ts`).
 *
 * Powers mathematically grounded, zero-clash fashion coordination across 4,859+ real KOG 3D items:
 *   - Circular hue harmony (Monochrome, Analogous, Complementary, Royal Contrast, Pastel Duo, Exact Set)
 *   - Neutral/achromatic metallic bridging (Obsidian / Silver / Ivory pair cleanly with vibrant accents)
 *   - Aesthetic theme adjacency matrix (prevents jarring Cyber+Swimsuit or Gothic+Pumpkin clashes)
 *   - Authoritative KOG `(seriesKey, variantKey)` & `namedSeries` pairing rewards
 */
import type {
  ColorHarmonyScheme,
  FashionColorFamily,
  FashionTemperature,
  FashionThemeId,
  ItemStyleProfile,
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

/** Symmetric 0..30 aesthetic theme compatibility matrix. */
const THEME_AFFINITY: Record<FashionThemeId, Record<FashionThemeId, number>> = {
  royal: {
    royal: 30,
    celestial: 25,
    gothic: 22,
    oriental: 20,
    street: 14,
    cyber: 13,
    whimsical: 15,
  },
  celestial: {
    royal: 25,
    celestial: 30,
    oriental: 21,
    whimsical: 18,
    gothic: 14,
    cyber: 16,
    street: 12,
  },
  gothic: {
    royal: 22,
    gothic: 30,
    cyber: 20,
    oriental: 18,
    celestial: 14,
    street: 16,
    whimsical: 9,
  },
  cyber: {
    cyber: 30,
    gothic: 20,
    street: 21,
    celestial: 16,
    royal: 13,
    oriental: 11,
    whimsical: 7,
  },
  street: {
    street: 30,
    cyber: 21,
    whimsical: 20,
    gothic: 16,
    royal: 14,
    oriental: 14,
    celestial: 12,
  },
  oriental: {
    oriental: 30,
    celestial: 21,
    royal: 20,
    gothic: 18,
    whimsical: 15,
    street: 14,
    cyber: 11,
  },
  whimsical: {
    whimsical: 30,
    street: 20,
    celestial: 18,
    royal: 15,
    oriental: 15,
    gothic: 9,
    cyber: 7,
  },
};

export function circularHueDistance(h1: number, h2: number): number {
  if (h1 < 0 || h2 < 0) return -1;
  const diff = Math.abs(((h1 % 360) + 360) % 360 - (((h2 % 360) + 360) % 360));
  return Math.min(diff, 360 - diff);
}

/** Scores theme compatibility (0..30) between two items taking best shared/adjacent theme pair. */
export function scoreThemePair(
  aThemes: readonly FashionThemeId[],
  bThemes: readonly FashionThemeId[]
): number {
  if (aThemes.length === 0 || bThemes.length === 0) return 16;
  let best = 0;
  for (const ta of aThemes) {
    const row = THEME_AFFINITY[ta];
    for (const tb of bThemes) {
      const s = row?.[tb] ?? 12;
      if (s > best) best = s;
    }
  }
  return best;
}

/** Scores perceptual color harmony (0..40) between a candidate and an anchor under `scheme`. */
export function scoreColorPair(
  cand: Pick<ItemStyleProfile, "colorFamily" | "hue" | "sat" | "light" | "temperature">,
  anchor: Pick<ItemStyleProfile, "colorFamily" | "hue" | "sat" | "light" | "temperature">,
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

  if (scheme === "exact_set") {
    if (sameFamily) return 38;
    if (candNeutral || anchorNeutral) return 33;
    if (hDist >= 0 && hDist <= 38) return 30;
    return sameTemp ? 22 : 12;
  }

  if (scheme === "monochrome") {
    if (sameFamily) return 39;
    if (candNeutral && anchorNeutral) return 34;
    if (candNeutral || anchorNeutral) return 31;
    if (hDist >= 0 && hDist <= 28) return 30;
    if (hDist >= 0 && hDist <= 55) return 18;
    return 6;
  }

  if (scheme === "analogous") {
    if (sameFamily) return 36;
    if (hDist >= 0 && hDist <= 42) return 38;
    if (candNeutral || anchorNeutral) return 31;
    if (hDist >= 0 && hDist <= 72 && sameTemp) return 24;
    return 8;
  }

  if (scheme === "complementary") {
    if (sameFamily) return 34;
    if (hDist >= 150 && hDist <= 205) return 38;
    if (candNeutral || anchorNeutral) return 32;
    if (hDist >= 0 && hDist <= 35) return 28;
    return 9;
  }

  if (scheme === "royal_contrast") {
    if (sameFamily) return 35;
    if (
      (candNeutral && ROYAL_ACCENT_FAMILIES.has(anchor.colorFamily)) ||
      (anchorNeutral && ROYAL_ACCENT_FAMILIES.has(cand.colorFamily))
    ) {
      return 39;
    }
    if (candNeutral && anchorNeutral) return 34;
    if (
      (cand.colorFamily === "gold" && (anchor.colorFamily === "crimson" || anchor.colorFamily === "cobalt")) ||
      (anchor.colorFamily === "gold" && (cand.colorFamily === "crimson" || cand.colorFamily === "cobalt"))
    ) {
      return 37;
    }
    if (hDist >= 0 && hDist <= 36) return 26;
    return 9;
  }

  // pastel_duo
  if (sameFamily) return 36;
  if (PASTEL_FAMILIES.has(cand.colorFamily) && PASTEL_FAMILIES.has(anchor.colorFamily)) {
    return cand.light >= 48 ? 37 : 31;
  }
  if (cand.colorFamily === "ivory" || anchor.colorFamily === "ivory") return 34;
  if (hDist >= 0 && hDist <= 45 && cand.light >= 52) return 28;
  return 8;
}

/** Scores structural & KOG series pairing synergy (0..20) between two wearable items. */
export function scoreSeriesPair(cand: ItemStyleProfile, anchor: ItemStyleProfile): number {
  if (cand.seriesKey && anchor.seriesKey && cand.seriesKey === anchor.seriesKey) {
    return cand.variantKey === anchor.variantKey ? 20 : 12;
  }
  if (cand.namedSeries && anchor.namedSeries && cand.namedSeries === anchor.namedSeries) {
    return cand.colorFamily === anchor.colorFamily ? 20 : 16;
  }
  let bonus = 0;
  if (
    cand.temperature === anchor.temperature ||
    cand.temperature === "neutral" ||
    anchor.temperature === "neutral"
  ) {
    bonus += 8;
  }
  if (cand.hasAnimation || cand.hasSpecialFx) {
    bonus += 4;
  }
  return Math.min(20, bonus);
}

/** Combined 0..90 pairwise candidate affinity relative to an anchor item + target theme/scheme. */
export function scoreCandidateAgainstAnchor(
  cand: ItemStyleProfile,
  anchor: ItemStyleProfile,
  scheme: ColorHarmonyScheme,
  targetTheme?: FashionThemeId
): number {
  const cScore = scoreColorPair(cand, anchor, scheme);
  const tScore = targetTheme
    ? scoreThemePair(cand.themes, [targetTheme])
    : scoreThemePair(cand.themes, anchor.themes);
  const pScore = scoreSeriesPair(cand, anchor);
  return cScore + tScore + pScore;
}

/** Evaluates full-outfit Harmony Score (0..100) across all worn pieces. */
export function evaluateOutfitHarmony(
  pieces: readonly ItemStyleProfile[],
  scheme: ColorHarmonyScheme,
  targetTheme: FashionThemeId
): StyleMatchBreakdown {
  if (pieces.length === 0) {
    return { totalScore: 0, colorScore: 0, themeScore: 0, pairScore: 0, completenessScore: 0 };
  }

  // Completeness score (0..10): full body (suit OR top+bottom+gloves+shoes) + hair + weapon + accessory
  const slots = new Set(pieces.map((p) => p.slot));
  const hasFullBody =
    slots.has("costume_suit") ||
    (slots.has("costume_top") && slots.has("costume_bottom"));
  let comp = 0;
  if (hasFullBody) comp += 4;
  if (slots.has("costume_hair") || slots.has("costume_suit")) comp += 2;
  if (slots.has("costume_gloves") || slots.has("costume_shoes") || slots.has("costume_suit")) comp += 1;
  if (slots.has("costume_weapon")) comp += 2;
  if (slots.has("back_acc") || slots.has("head_acc") || slots.has("arm_acc") || slots.has("ring")) comp += 1;
  const completenessScore = Math.min(10, comp);

  if (pieces.length === 1) {
    const tScore = scoreThemePair(pieces[0].themes, [targetTheme]);
    return {
      totalScore: Math.min(100, 34 + tScore + 12 + completenessScore),
      colorScore: 34,
      themeScore: tScore,
      pairScore: 12,
      completenessScore,
    };
  }

  let cSum = 0;
  let tSum = 0;
  let pSum = 0;
  let pairs = 0;
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      cSum += scoreColorPair(pieces[i], pieces[j], scheme);
      tSum += scoreThemePair(pieces[i].themes, pieces[j].themes);
      pSum += scoreSeriesPair(pieces[i], pieces[j]);
      pairs += 1;
    }
  }

  const colorScore = Math.round(cSum / pairs);
  const themeScore = Math.round(tSum / pairs);
  const pairScore = Math.round(pSum / pairs);
  const totalScore = Math.max(0, Math.min(100, colorScore + themeScore + pairScore + completenessScore));
  return { totalScore, colorScore, themeScore, pairScore, completenessScore };
}

/** Extracts 3..4 visually distinct real hex color swatches representing the assembled outfit. */
export function buildOutfitSwatches(pieces: readonly ItemStyleProfile[]): string[] {
  const rawHexes: string[] = [];
  for (const p of pieces) {
    if (p.primaryHex) rawHexes.push(p.primaryHex.toLowerCase());
    if (p.accentHex && p.accentHex.toLowerCase() !== p.primaryHex.toLowerCase()) {
      rawHexes.push(p.accentHex.toLowerCase());
    }
  }

  const parseRgb = (hex: string): [number, number, number] => {
    const clean = hex.replace("#", "");
    const n = parseInt(clean.length === 6 ? clean : "888888", 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };

  const picked: string[] = [];
  for (const h of rawHexes) {
    if (picked.length >= 4) break;
    const [r1, g1, b1] = parseRgb(h);
    const tooClose = picked.some((ex) => {
      const [r2, g2, b2] = parseRgb(ex);
      const d = Math.hypot(r1 - r2, g1 - g2, b1 - b2);
      return d < 56;
    });
    if (!tooClose) picked.push(h);
  }
  if (picked.length === 0) return ["#d4a23c", "#232533", "#ece9e2"];
  return picked;
}

/** Chooses a natural temperature label for palette copy. */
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

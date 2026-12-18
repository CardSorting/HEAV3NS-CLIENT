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
  AccessoryVibe,
  ColorHarmonyScheme,
  FashionColorFamily,
  FashionColorMood,
  FashionTemperature,
  FashionThemeId,
  ItemStyleProfile,
  OkLabTriplet,
  SilhouetteRegister,
  SpicyHeatLevel,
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

/** Scores real 3D GLB silhouette bulk/proportion harmony (-14..+11) between structural pairs. */
export function scoreGeometryPair(a: ItemStyleProfile, b: ItemStyleProfile, spicyMode = false): number {
  const slots = new Set([a.slot, b.slot]);
  // Core body proportion (Top + Bottom): sleek+sleek or sleek+tailored flatters; bulky+bulky looks boxy
  if (slots.has("costume_top") && slots.has("costume_bottom")) {
    const ba = a.bulkTier ?? 1;
    const bb = b.bulkTier ?? 1;
    if (ba === 0 && bb === 0) return spicyMode ? 11 : 6;
    if ((ba === 0 && bb === 1) || (ba === 1 && bb === 0)) return spicyMode ? 7 : 4;
    if ((ba === 0 && bb === 2) || (ba === 2 && bb === 0)) return spicyMode ? 5 : 3;
    if (ba === 1 && bb === 1) return spicyMode ? 3 : 4;
    if (ba === 2 && bb === 2) return spicyMode ? -14 : -4;
    return spicyMode ? -4 : 1;
  }
  const diff = Math.abs((a.bulkTier ?? 1) - (b.bulkTier ?? 1));
  if (diff === 0) return 4;
  if (diff === 1) return 1;
  return -5;
}

/**
 * Scores sculptural OKLab Lightness separation (value contrast) & flattering hair-to-body face framing.
 * Avoids flat muddy monotone blobs while rewarding crisp light/dark couture contrast.
 */
export function scoreValueSculptingPair(a: ItemStyleProfile, b: ItemStyleProfile): number {
  if (!a.primaryLab || !b.primaryLab) return 0;
  const dL = Math.abs(a.primaryLab[0] - b.primaryLab[0]);
  const slots = new Set([a.slot, b.slot]);
  if (slots.has("costume_hair") && (slots.has("costume_top") || slots.has("costume_suit"))) {
    // Crisp face-framing contrast between hair & collar/top makes the character face pop!
    if (dL >= 0.22 && dL <= 0.78) return 5;
    if (dL >= 0.14) return 2;
    return -3;
  }
  if (slots.has("costume_top") && slots.has("costume_bottom")) {
    // Deliberate value sculpting at the waist prevents washed-out monochrome mush
    if (dL >= 0.16 && dL <= 0.72) return 5;
    if (dL >= 0.08) return 2;
    return 0;
  }
  return 0;
}

/**
 * Scores magnetic high-allure color pairings (Noir+Crimson, Noir+Rose, Noir+Gold, Ivory+Rose, Coastal Resort).
 */
export function scoreMagneticPalettePair(
  a: Pick<ItemStyleProfile, "colorFamily" | "primaryLab">,
  b: Pick<ItemStyleProfile, "colorFamily" | "primaryLab">
): number {
  const f1 = a.colorFamily;
  const f2 = b.colorFamily;
  const pair = (x: FashionColorFamily, y: FashionColorFamily) =>
    (f1 === x && f2 === y) || (f1 === y && f2 === x);
  if (
    pair("obsidian", "crimson") ||
    pair("obsidian", "rose") ||
    pair("obsidian", "gold") ||
    pair("ivory", "rose") ||
    pair("ivory", "crimson") ||
    pair("obsidian", "violet") ||
    pair("ivory", "azure") ||
    pair("rose", "azure")
  ) {
    return 8;
  }
  if (pair("obsidian", "ivory") || pair("ivory", "gold") || pair("crimson", "gold")) {
    return 6;
  }
  return 0;
}

/**
 * Strict 3D Hat-on-Hat Mesh Clip Guard (`-999` = hard quarantine!).
 * Never mounts top-of-head accessories (ears, lace headdress, crown, halo, headpiece) onto a
 * `hat_hair` GLB (Sailor Beret, Officer Hat, Witch Hat, Hood, etc.) — eliminates 100% of
 * physical 3D hat-on-hat mesh clipping while still allowing face-level blush & sunglasses!
 */
export function scoreHairHeadClipGuard(
  a: Pick<ItemStyleProfile, "slot" | "hairKind" | "accVibe" | "subRole">,
  b: Pick<ItemStyleProfile, "slot" | "hairKind" | "accVibe" | "subRole">
): number {
  const hair = a.slot === "costume_hair" ? a : b.slot === "costume_hair" ? b : null;
  const head = a.slot === "head_acc" ? a : b.slot === "head_acc" ? b : null;
  if (!hair || !head) return 0;
  if (hair.hairKind === "hat_hair") {
    const isTopOfHeadAcc =
      head.accVibe === "kemono_ears" ||
      head.accVibe === "maid_lace" ||
      head.accVibe === "royal_crown" ||
      head.accVibe === "halo_radiant" ||
      head.subRole === "headpiece";
    if (isTopOfHeadAcc) return -999;
    return -6;
  }
  // Bare twintail/flowing hair + alluring ears/lace/halo/blush = zero clip & peak framing!
  if (hair.hairKind === "twintail" || hair.hairKind === "flowing") {
    return 6;
  }
  return 0;
}

/**
 * Real GLB Skin-Exposure Continuity & Hourglass Silhouette Chemistry (`-22..+14`).
 * Rewards high-skin daring silhouettes paired with sleek `bk=0` shoes/cuffs and penalizes
 * heavy plate gauntlets/boots clashing against swimsuits, corsets, or open-midriff tops!
 */
export function scoreSkinSilhouetteChemistry(
  a: Pick<ItemStyleProfile, "slot" | "skinPct" | "bulkTier">,
  b: Pick<ItemStyleProfile, "slot" | "skinPct" | "bulkTier">,
  spicyMode = false,
  scorching = false
): number {
  if (!spicyMode) return 0;
  const slots = new Set([a.slot, b.slot]);
  // Top + Bottom hourglass skin continuity
  if (slots.has("costume_top") && slots.has("costume_bottom")) {
    const minSk = Math.min(a.skinPct, b.skinPct);
    const maxSk = Math.max(a.skinPct, b.skinPct);
    if (minSk >= 20) return scorching ? 14 : 9;
    if (maxSk >= 28 && minSk >= 10) return scorching ? 10 : 6;
    if (maxSk >= 32 && (a.bulkTier === 2 || b.bulkTier === 2)) return -18;
    return 0;
  }
  // High-skin body + sleek shoes/gloves continuity vs bulky plate gauntlet/boot clash
  const body =
    a.slot === "costume_top" || a.slot === "costume_bottom" || a.slot === "costume_suit"
      ? a
      : b.slot === "costume_top" || b.slot === "costume_bottom" || b.slot === "costume_suit"
      ? b
      : null;
  const trim =
    a.slot === "costume_gloves" || a.slot === "costume_shoes"
      ? a
      : b.slot === "costume_gloves" || b.slot === "costume_shoes"
      ? b
      : null;
  if (body && trim && body.skinPct >= 20) {
    if (trim.bulkTier === 0 || trim.skinPct >= 14) return scorching ? 10 : 6;
    if (trim.bulkTier === 2 && trim.skinPct < 6) return -22;
  }
  return 0;
}

/**
 * Strict 7-Lane × 16-Accessory-Vibe Compatibility Matrix (`-999` = hard quarantine!).
 * Guarantees ZERO sci-fi Nasod Scouters, ZERO Chef Hats, ZERO face-obscuring Demon/Tracer Masks,
 * ZERO Cyber Wings on Bikinis/Maids, ZERO Dragon Tails on Swimwear, and exact editorial synergy!
 */
export function scoreSpicyAccessoryVibe(
  accVibe: AccessoryVibe,
  lane: string,
  spicyMode = false
): number {
  if (!accVibe) return 0;
  // Chef hats, novelty sunflowers, O2 tanks, cuckoo crowns are NEVER allowed in Spicy mode
  if (accVibe === "chef_novelty") return spicyMode ? -999 : -40;
  if (!spicyMode) {
    if (accVibe === "blush_beauty") return 6;
    return 0;
  }

  // Blush / Rose Cheek Emblem is universally flattering across EVERY alluring look!
  if (accVibe === "blush_beauty") return 18;

  // Cyber visors / scouters & full face-obscuring masks are hard-quarantined from ALL Spicy looks
  // so the hero's alluring anime face stays 100% visible & unobstructed!
  if (accVibe === "cyber_visor" || accVibe === "face_mask") {
    return -999;
  }

  // Cyber/Nasod mechanical wings ONLY belong on rebel_biker & wild_huntress (Battle Suit)!
  if (accVibe === "cyber_wings") {
    return lane === "rebel_biker" || lane === "wild_huntress" ? 16 : -999;
  }

  if (lane === "bikini_resort") {
    if (accVibe === "sunglasses_chic" || accVibe === "fairy_wings") return 20;
    if (accVibe === "angel_wings" || accVibe === "halo_radiant" || accVibe === "kemono_ears") return 12;
    if (
      accVibe === "dragon_tail" ||
      accVibe === "vampire_cloak" ||
      accVibe === "kemono_tail" ||
      accVibe === "royal_crown" ||
      accVibe === "maid_lace" ||
      accVibe === "demon_wings"
    ) {
      return -999;
    }
    return 0;
  }

  if (lane === "dark_succubus") {
    if (accVibe === "demon_wings" || accVibe === "vampire_cloak" || accVibe === "dragon_tail" || accVibe === "maid_lace") return 20;
    if (accVibe === "royal_crown" || accVibe === "halo_radiant" || accVibe === "kemono_ears") return 12;
    if (accVibe === "sunglasses_chic" || accVibe === "kemono_tail" || accVibe === "fairy_wings") return -999;
    return 0;
  }

  if (lane === "maid_coquette") {
    if (accVibe === "maid_lace" || accVibe === "fairy_wings" || accVibe === "angel_wings" || accVibe === "kemono_ears" || accVibe === "kemono_tail") return 20;
    if (accVibe === "dragon_tail" || accVibe === "sunglasses_chic" || accVibe === "vampire_cloak") return -999;
    return 4;
  }

  if (lane === "rebel_biker") {
    if (accVibe === "sunglasses_chic" || accVibe === "demon_wings" || accVibe === "kemono_ears" || accVibe === "kemono_tail") return 18;
    if (accVibe === "maid_lace" || accVibe === "royal_crown" || accVibe === "fairy_wings") return -999;
    return 2;
  }

  if (lane === "wild_huntress") {
    if (accVibe === "kemono_ears" || accVibe === "kemono_tail" || accVibe === "demon_wings" || accVibe === "fairy_wings") return 20;
    if (accVibe === "sunglasses_chic" || accVibe === "dragon_tail" || accVibe === "angel_wings") return 12;
    if (accVibe === "maid_lace" || accVibe === "royal_crown" || accVibe === "vampire_cloak") return -999;
    return 2;
  }

  if (lane === "silk_oriental") {
    if (accVibe === "kemono_ears" || accVibe === "kemono_tail" || accVibe === "fairy_wings" || accVibe === "halo_radiant") return 20;
    if (accVibe === "sunglasses_chic" || accVibe === "dragon_tail" || accVibe === "maid_lace") return -999;
    return 4;
  }

  if (lane === "celestial_muse") {
    if (accVibe === "angel_wings" || accVibe === "halo_radiant" || accVibe === "royal_crown" || accVibe === "fairy_wings") return 20;
    if (accVibe === "sunglasses_chic" || accVibe === "kemono_tail" || accVibe === "dragon_tail") return -999;
    return 2;
  }

  // after_hours_remix / generic Spicy: allow glamorous wings, blush, shades, lace, kemono; still ban cyber_visor/face_mask/chef_novelty
  if (accVibe === "demon_wings" || accVibe === "angel_wings" || accVibe === "fairy_wings" || accVibe === "maid_lace" || accVibe === "sunglasses_chic" || accVibe === "kemono_ears") {
    return 16;
  }
  return 2;
}

/**
 * Spicy Allure register compatibility: unlocks sleek Swimwear + Street/Allure accents & Maid/Dress +
 * Dark Siren Wings/Horns while maintaining strict quarantine against novelty gags & heavy plate armor.
 */
export function scoreEffectiveRegisterPair(
  a: ItemStyleProfile,
  b: ItemStyleProfile,
  spicyMode = false
): number {
  const base = scoreRegisterPair(a.register, b.register);
  if (!spicyMode) return base;
  if (a.register === "novelty_gag" || b.register === "novelty_gag") return -42;
  if (a.accVibe === "cyber_visor" || b.accVibe === "cyber_visor") return -42;
  if (a.accVibe === "face_mask" || b.accVibe === "face_mask") return -42;
  if (a.accVibe === "chef_novelty" || b.accVibe === "chef_novelty") return -42;
  const regs = new Set([a.register, b.register]);
  const hasAllureAcc =
    a.allureTag === "accent_allure" ||
    b.allureTag === "accent_allure" ||
    a.accVibe === "blush_beauty" ||
    b.accVibe === "blush_beauty" ||
    a.subRole === "wings" ||
    b.subRole === "wings" ||
    a.subRole === "tail" ||
    b.subRole === "tail" ||
    a.subRole === "eyewear" ||
    b.subRole === "eyewear" ||
    a.subRole === "headpiece" ||
    b.subRole === "headpiece";
  if (hasAllureAcc && a.register !== "regal_armor" && b.register !== "regal_armor") {
    return Math.max(base, 15);
  }
  if (regs.has("casual_beach") && (hasAllureAcc || a.slot === "costume_hair" || b.slot === "costume_hair" || a.slot === "costume_weapon" || b.slot === "costume_weapon")) {
    return Math.max(base, 14);
  }
  if (regs.has("formal_tailored") && regs.has("fantasy_mythic")) {
    return 18;
  }
  if (regs.has("street_urban") && (regs.has("fantasy_mythic") || regs.has("casual_beach") || regs.has("formal_tailored"))) {
    return Math.max(base, 15);
  }
  return base;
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

/** Scores structural fashion pair synergy (0..12) + exact KOG series/variant, 3D geometry & value sculpting. */
export function scoreStructuralPair(a: ItemStyleProfile, b: ItemStyleProfile, spicyMode = false): number {
  if (a.seriesKey && b.seriesKey && a.seriesKey === b.seriesKey) {
    return a.variantKey === b.variantKey ? 12 : 8;
  }
  if (a.namedSeries && b.namedSeries && a.namedSeries === b.namedSeries) {
    return a.colorFamily === b.colorFamily ? 12 : 10;
  }

  let s = 0;
  const geomBonus = scoreGeometryPair(a, b, spicyMode);
  const sculptBonus = scoreValueSculptingPair(a, b);
  const slots = new Set([a.slot, b.slot]);
  if (slots.has("costume_top") && slots.has("costume_bottom")) {
    if (a.register === b.register || (spicyMode && scoreEffectiveRegisterPair(a, b, true) >= 14)) s += 4;
    if (oklabMinPaletteDistance(a, b) <= 0.24) s += 3;
    s += geomBonus + Math.round(sculptBonus * 0.6);
  } else if (slots.has("costume_gloves") && slots.has("costume_shoes")) {
    if (a.colorFamily === b.colorFamily || oklabMinPaletteDistance(a, b) <= 0.18) s += 6;
    if (a.register === b.register) s += 2;
    s += Math.max(0, geomBonus);
  } else if (slots.has("costume_weapon") && slots.has("back_acc")) {
    if (a.colorFamily === b.colorFamily || oklabMinPaletteDistance(a, b) <= 0.22) s += 6;
    if (a.register === b.register || spicyMode) s += 4;
  } else if (slots.has("costume_hair") && (slots.has("costume_top") || slots.has("costume_suit"))) {
    s += 4 + sculptBonus;
    const hair = a.slot === "costume_hair" ? a : b;
    if (hair.bulkTier === 2) s += spicyMode ? 4 : 2;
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
    spicyMode?: boolean;
    spicyHeat?: SpicyHeatLevel;
    targetAllureLane?: string;
  }
): number {
  const spicy = Boolean(options?.spicyMode);
  const scorching = spicy && options?.spicyHeat === "scorching";
  const activeLane =
    options?.targetAllureLane ||
    assembled.find((p) => p.slot === "costume_top" || p.slot === "costume_suit")?.allureTag ||
    "";

  // Hard quarantine: never attach goofy mask_gag, novelty_gag, or chef_novelty onto non-novelty outfits
  if (
    targetRegister !== "novelty_gag" &&
    (cand.register === "novelty_gag" || cand.subRole === "mask_gag" || cand.accVibe === "chef_novelty")
  ) {
    return -999;
  }
  // In Spicy mode, strictly block goofy mini-pets, drab starter weapons/gear, and clashing accessory vibes!
  if (spicy && (cand.subRole === "pet_mini" || cand.appealScore <= 38)) {
    return -999;
  }
  // In Spicy mode, back accessories must be genuine couture focal accents (wings, cloak, tail, halo)
  // rather than random uncategorized back props (e.g. Western Gunman Rifle / backpacks) unless exact series match!
  if (
    spicy &&
    cand.slot === "back_acc" &&
    !cand.accVibe &&
    !cand.subRole &&
    !(cand.namedSeries && assembled.some((p) => p.namedSeries === cand.namedSeries))
  ) {
    return -999;
  }
  const accVibeScore = scoreSpicyAccessoryVibe(cand.accVibe, activeLane, spicy);
  if (accVibeScore <= -500) {
    return -999;
  }
  // ZERO Hat-on-Hat 3D Mesh Clipping across ALL modes!
  let hairClipBonus = 0;
  for (const existing of assembled) {
    const hc = scoreHairHeadClipGuard(cand, existing);
    if (hc <= -500) return -999;
    hairClipBonus += hc;
  }

  let regTargetScore = scoreRegisterPair(cand.register, targetRegister);
  if (spicy && regTargetScore < 14) {
    // Allow cross-register allure pairings (swimwear + wings/eyewear/hair, maid/dress + dark siren)
    const isAllureAcc =
      cand.allureTag === "accent_allure" ||
      cand.subRole === "wings" ||
      cand.subRole === "tail" ||
      cand.subRole === "eyewear" ||
      cand.subRole === "headpiece" ||
      cand.slot === "costume_hair" ||
      cand.slot === "costume_weapon";
    if (isAllureAcc && cand.register !== "regal_armor" && targetRegister !== "regal_armor") {
      regTargetScore = Math.max(regTargetScore, 15);
    } else if (targetRegister === "casual_beach" && isAllureAcc && cand.register !== "regal_armor") {
      regTargetScore = 14;
    } else if (
      (targetRegister === "formal_tailored" && cand.register === "fantasy_mythic") ||
      (targetRegister === "fantasy_mythic" && cand.register === "formal_tailored")
    ) {
      regTargetScore = 18;
    } else if (
      (targetRegister === "street_urban" && (cand.register === "fantasy_mythic" || cand.register === "casual_beach")) ||
      (targetRegister === "fantasy_mythic" && cand.register === "street_urban")
    ) {
      regTargetScore = 15;
    }
  }
  if (regTargetScore <= -20 && !(cand.namedSeries && assembled.some((p) => p.namedSeries === cand.namedSeries))) {
    return -999;
  }

  const themeScore = scoreThemePair(cand.themes, [targetTheme]);
  // Universal Visual Appeal & Couture Prestige term (active in ALL modes so drab filler loses!)
  const appealAdj = (cand.appealScore - 56) * 0.34;
  // Spicy Allure term (strongly prioritizes sleek/high-skin silhouettes, bare flowing hair & magnetic accents)
  let spiceAdj = 0;
  if (spicy) {
    spiceAdj = (cand.spiceScore - 50) * (scorching ? 0.85 : 0.68);
    if (cand.register === "regal_armor" && !cand.allureTag) {
      spiceAdj -= scorching ? 34 : 26;
    }
    if (cand.slot === "costume_hair") {
      if (cand.hairKind === "hat_hair") {
        spiceAdj -= scorching ? 34 : 22; // Strongly avoid opaque baked hats covering bare hair & face!
      } else if (cand.hairKind === "twintail") {
        spiceAdj += scorching ? 22 : 14;
      } else if (cand.hairKind === "flowing") {
        spiceAdj += scorching ? 18 : 12;
      } else if (cand.bulkTier === 2) {
        spiceAdj += 8;
      }
    }
    if (
      cand.slot === "costume_top" ||
      cand.slot === "costume_bottom" ||
      cand.slot === "costume_suit" ||
      cand.slot === "costume_shoes"
    ) {
      if (cand.bulkTier === 0) {
        spiceAdj += scorching ? 14 : 9; // Fitted/cropped/mini/heels silhouette bonus!
      }
      if (cand.skinPct > 0) {
        spiceAdj += Math.min(28, cand.skinPct * (scorching ? 0.65 : 0.35)); // Real GLB skin-exposure magnetism!
      }
    }
    // Weapon proportion & aesthetic guard on Resort/Maid looks (avoid heavy dark tank cannons on bikinis!)
    if (cand.slot === "costume_weapon") {
      if ((activeLane === "bikini_resort" || activeLane === "maid_coquette") && cand.bulkTier === 2) {
        spiceAdj -= 18;
      } else if (cand.bulkTier <= 1) {
        spiceAdj += 8;
      }
    }
  }

  if (assembled.length === 0) {
    return (
      regTargetScore +
      themeScore +
      appealAdj +
      spiceAdj +
      (options?.preferAnimatedOrFx && (cand.hasAnimation || cand.hasSpecialFx) ? 10 : 0)
    );
  }

  let cSum = 0;
  let rSum = 0;
  let pSum = 0;
  let magSum = 0;
  let allureSynergy = 0;
  let exactSeriesPeers = 0;
  let sameNamedPeers = 0;
  let minPairColor = 35;

  for (const existing of assembled) {
    const cs = scoreColorPair(cand, existing, scheme);
    const rs = scoreEffectiveRegisterPair(cand, existing, spicy);
    const ps = scoreStructuralPair(cand, existing, spicy);
    cSum += cs;
    rSum += rs;
    pSum += ps;
    if (cs < minPairColor) minPairColor = cs;
    if (spicy) {
      magSum += scoreMagneticPalettePair(cand, existing);
      magSum += scoreSkinSilhouetteChemistry(cand, existing, true, scorching);
      if (cand.allureTag && existing.allureTag) {
        if (cand.allureTag === existing.allureTag) allureSynergy += 6;
        else if (cand.allureTag === "accent_allure" || existing.allureTag === "accent_allure") allureSynergy += 5;
      }
    }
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
  const meanMag = spicy ? (magSum / n) + Math.min(12, allureSynergy) : 0;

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
  // Strongly prefer hero-native couture accessories over generic universal spam (eliminates Fennec Tail/Wyvern Wing monotony!)
  const isAccSlot =
    cand.slot === "back_acc" || cand.slot === "head_acc" || cand.slot === "arm_acc" || cand.slot === "ring";
  const heroBonus =
    options?.heroId && cand.heroId === options.heroId
      ? isAccSlot
        ? 12
        : 4
      : isAccSlot && spicy
      ? -4
      : 0;
  const moodBonus = scoreColorMoodMatch(cand, options?.preferredMood);

  // Dyed/neon hair temperature guard: prevent vivid dyed cool/warm hair from clashing with opposite-temp armor
  let hairTempPenalty = 0;
  if (cand.slot === "costume_hair" && DYED_NON_NATURAL_HAIR.has(cand.colorFamily) && exactSeriesPeers === 0) {
    const bodyAnchor = assembled.find((p) => p.slot === "costume_top" || p.slot === "costume_suit");
    if (bodyAnchor && bodyAnchor.temperature !== "neutral" && bodyAnchor.temperature !== cand.temperature) {
      hairTempPenalty = -26;
    }
  }

  // Anti-mode-collapse exposure decay: extra-strong cooldown on universal accessories so 400+ pieces shine!
  const recentUses = options?.recentItemCounts?.get(cand.productId) ?? 0;
  const exposurePenalty =
    recentUses > 0 && sameNamedPeers === 0 && exactSeriesPeers === 0
      ? -Math.min(64, recentUses * (isAccSlot && cand.heroId === "all" ? 30 : 20))
      : recentUses > 0
      ? -Math.min(20, recentUses * 8)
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
    hairClipBonus +
    appealAdj +
    spiceAdj +
    meanMag +
    accVibeScore +
    exposurePenalty
  );
}

/** Evaluates full-outfit Zenith v4 Harmony, Appeal & Spicy Allure Score (0..100) across all worn pieces. */
export function evaluateOutfitHarmony(
  pieces: readonly ItemStyleProfile[],
  scheme: ColorHarmonyScheme,
  targetTheme: FashionThemeId,
  targetRegister: SilhouetteRegister,
  spicyMode = false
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
      appealAvg: 0,
      spiceAvg: 0,
      valueContrastScore: 0,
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
  const appealAvg = Math.round(pieces.reduce((acc, p) => acc + p.appealScore, 0) / pieces.length);
  const spiceAvg = Math.round(pieces.reduce((acc, p) => acc + p.spiceScore, 0) / pieces.length);
  const bodyPieces = pieces.filter(
    (p) => p.slot === "costume_top" || p.slot === "costume_bottom" || p.slot === "costume_suit"
  );
  const skinAvg =
    bodyPieces.length > 0
      ? Math.round(bodyPieces.reduce((acc, p) => acc + p.skinPct, 0) / bodyPieces.length)
      : 0;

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
      appealAvg,
      spiceAvg,
      valueContrastScore: 5,
    };
  }

  let cSum = 0;
  let tSum = 0;
  let rSum = 0;
  let pSum = 0;
  let sculptSum = 0;
  let pairs = 0;
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      cSum += scoreColorPair(pieces[i], pieces[j], scheme);
      tSum += scoreThemePair(pieces[i].themes, pieces[j].themes);
      rSum += Math.max(0, scoreEffectiveRegisterPair(pieces[i], pieces[j], spicyMode));
      pSum += scoreStructuralPair(pieces[i], pieces[j], spicyMode);
      sculptSum += Math.max(0, scoreValueSculptingPair(pieces[i], pieces[j]));
      pairs += 1;
    }
  }

  const valueContrastScore = Math.min(10, Math.round(sculptSum));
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
    appealAvg,
    spiceAvg,
    skinAvg,
    valueContrastScore,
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

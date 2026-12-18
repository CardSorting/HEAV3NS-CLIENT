/**
 * Concrete Fashion Stylist Strategies (`strategies.ts`) for `FashionStylistFactory`.
 *
 * Implements 4 specialized, theme- and color-coordinated fashion generators:
 *   1. `CuratedSetStylist`        — Full matched Ice Burner / Cash series ensembles (from BOTH KOG
 *                                   `(seriesKey, variantKey)` sets & `cat 51` packages) + paired FX/accessories.
 *   2. `ColorHarmonyStylist`      — Editorial cross-set mix-and-match built around real color theory
 *                                   (`Monochrome`, `Analogous`, `Complementary`, `Royal Contrast`, `Pastel Duo`).
 *   3. `ThemeEditorialStylist`    — Aesthetic-tribe lookbook (`Royal`, `Celestial`, `Gothic`, `Cyber`,
 *                                   `Street`, `Oriental`, `Whimsical`) with cohesive temperature & silhouette.
 *   4. `AnimatedFxShowcaseStylist`— Builds a color- & theme-matched ensemble around a live animated
 *                                   self-skinned cape/wing/tail, rotating halo, or glowing FX centerpiece.
 */
import type { EquipSlotId } from "../../inventory/types.ts";
import {
  buildOutfitSwatches,
  evaluateOutfitHarmony,
  scoreCandidateAgainstAnchor,
  scoreColorPair,
  scoreSeriesPair,
  scoreThemePair,
} from "./colorTheory.ts";
import {
  COLOR_FAMILY_LABELS,
  FASHION_THEME_LABELS,
  HARMONY_SCHEME_LABELS,
  type ColorHarmonyScheme,
  type FashionColorFamily,
  type FashionStylistStrategy,
  type FashionThemeId,
  type HeroFashionPool,
  type ItemStyleProfile,
  type StyleGenerationContext,
  type StyledLookPlan,
} from "./types.ts";

const BODY_SLOTS: readonly EquipSlotId[] = [
  "costume_top",
  "costume_bottom",
  "costume_gloves",
  "costume_shoes",
];

/** Deterministic mulberry32 PRNG when `seed` is provided; Math.random otherwise. */
export function makeRng(seed?: number): () => number {
  if (seed === undefined) return Math.random;
  let s = (Math.floor(seed) ^ 0x6d2b79f5) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeightedTop<T>(
  scored: readonly { item: T; score: number }[],
  rng: () => number,
  topK = 5,
  minDeltaFromBest = 16
): T | null {
  if (scored.length === 0) return null;
  const sorted = [...scored].sort((a, b) => b.score - a.score);
  const bestScore = sorted[0].score;
  const band = sorted
    .filter((entry) => entry.score >= bestScore - minDeltaFromBest)
    .slice(0, Math.max(1, topK));
  // Cubic score weighting strongly favors the cleanest harmony match while retaining editorial variety
  let totalW = 0;
  const weights = band.map((entry, idx) => {
    const gap = Math.max(0, entry.score - (bestScore - minDeltaFromBest) + 2);
    const w = gap * gap * (1 / (1 + idx * 0.28));
    totalW += w;
    return w;
  });
  let r = rng() * totalW;
  for (let i = 0; i < band.length; i++) {
    r -= weights[i];
    if (r <= 0) return band[i].item;
  }
  return band[0].item;
}

function cleanSeriesTitle(rawName: string): string {
  // Strips hero parens, slot suffixes ("Top Piece", "Shoes", "Hair", "Weapon", "Package") -> crisp set name
  return rawName
    .replace(/\((?:Elsword|Aisha|Rena|Raven|Eve|Chung|Ara|Elesis)\)/gi, "")
    .replace(/\b(Package|Costume\s*Set|Set|Top\s*Piece|Bottom\s*Piece|Gloves|Shoes|Hair|Weapon|Sword|Claymore|Staff|Bow|Blade|Drone|Cannon|Spear|Suit|One-?Piece)\b/gi, "")
    .replace(/[-–—:]\s*$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function buildLookSignature(strategyId: string, pieces: readonly ItemStyleProfile[]): string {
  const ids = pieces
    .map((p) => `${p.slot}:${p.productId}`)
    .sort()
    .join("|");
  return `${strategyId}::${ids}`;
}

/** Picks the best color- & theme-matched piece for `slot` relative to `anchor`, with optional extra bonus fn. */
function pickBestSlotMatch(
  pool: HeroFashionPool,
  slot: EquipSlotId,
  anchor: ItemStyleProfile,
  scheme: ColorHarmonyScheme,
  targetTheme: FashionThemeId,
  rng: () => number,
  options?: {
    topK?: number;
    minScore?: number;
    preferDifferentSeries?: boolean;
    preferAnimatedOrFx?: boolean;
    excludeProductNos?: ReadonlySet<number>;
  }
): ItemStyleProfile | null {
  const cands = pool.bySlot.get(slot);
  if (!cands || cands.length === 0) return null;
  const exclude = options?.excludeProductNos;
  const scored: { item: ItemStyleProfile; score: number }[] = [];

  for (const c of cands) {
    if (exclude && exclude.has(c.productNo)) continue;
    let sc = scoreCandidateAgainstAnchor(c, anchor, scheme, targetTheme);
    // Reward exact namedSeries links on accessories & weapons (e.g. Officer's Cape + Officer's Uniform!)
    if (c.namedSeries && anchor.namedSeries && c.namedSeries === anchor.namedSeries) {
      sc += 26;
    }
    if (c.seriesKey && anchor.seriesKey && c.seriesKey === anchor.seriesKey) {
      sc += c.variantKey === anchor.variantKey ? 28 : 10;
    }
    if (options?.preferDifferentSeries && c.seriesKey && anchor.seriesKey && c.seriesKey === anchor.seriesKey) {
      sc -= 14;
    }
    if (options?.preferAnimatedOrFx && (c.hasAnimation || c.hasSpecialFx)) {
      sc += 14;
    }
    // Slight preference for hero-specific accessories over generic universal ones when tied
    if (c.heroId === pool.heroId) sc += 3;
    if (options?.minScore !== undefined && sc < options.minScore) continue;
    scored.push({ item: c, score: sc });
  }

  return pickWeightedTop(scored, rng, options?.topK ?? 4, 14);
}

/** Picks 1..2 non-clashing accessories (back_acc prioritized, then head_acc or arm_acc) that genuinely match the outfit! */
function pickCoordinatedAccessories(
  pool: HeroFashionPool,
  anchor: ItemStyleProfile,
  scheme: ColorHarmonyScheme,
  targetTheme: FashionThemeId,
  rng: () => number,
  maxAccessories = 2,
  preferAnimated = true
): ItemStyleProfile[] {
  const out: ItemStyleProfile[] = [];
  const accSlots: readonly EquipSlotId[] = ["back_acc", "head_acc", "arm_acc"];
  const used = new Set<number>([anchor.productNo]);

  for (const slot of accSlots) {
    if (out.length >= maxAccessories) break;
    // Strict minimum compatibility threshold (>= 62/90 raw score) so we NEVER slap a clashing accessory on!
    const picked = pickBestSlotMatch(pool, slot, anchor, scheme, targetTheme, rng, {
      topK: 4,
      minScore: 62,
      preferAnimatedOrFx: preferAnimated,
      excludeProductNos: used,
    });
    if (picked) {
      out.push(picked);
      used.add(picked.productNo);
    }
  }
  return out;
}

function finalizeLookPlan(
  strategy: FashionStylistStrategy,
  pieces: ItemStyleProfile[],
  scheme: ColorHarmonyScheme,
  themeId: FashionThemeId,
  colorFamily: FashionColorFamily,
  lookTitle: string,
  subtitle: string
): StyledLookPlan {
  // Deduplicate by slot (keeping first/highest-priority selection per slot; never let Suit conflict with Top/Bottom)
  const bySlot = new Map<EquipSlotId, ItemStyleProfile>();
  const hasSuit = pieces.some((p) => p.slot === "costume_suit");
  for (const p of pieces) {
    if (hasSuit && BODY_SLOTS.includes(p.slot)) continue;
    if (!bySlot.has(p.slot)) bySlot.set(p.slot, p);
  }
  const orderedSlots: EquipSlotId[] = [
    "costume_hair",
    "costume_suit",
    "costume_top",
    "costume_bottom",
    "costume_gloves",
    "costume_shoes",
    "costume_weapon",
    "back_acc",
    "head_acc",
    "arm_acc",
    "ring",
  ];
  const finalPieces: ItemStyleProfile[] = [];
  for (const sl of orderedSlots) {
    const hit = bySlot.get(sl);
    if (hit) finalPieces.push(hit);
  }

  const score = evaluateOutfitHarmony(finalPieces, scheme, themeId);
  const swatches = buildOutfitSwatches(finalPieces);
  const themeMeta = FASHION_THEME_LABELS[themeId];
  return {
    strategyId: strategy.id,
    strategyLabel: strategy.label,
    lookTitle,
    subtitle,
    themeId,
    themeLabel: themeMeta.label,
    harmonyScheme: scheme,
    harmonyLabel: HARMONY_SCHEME_LABELS[scheme],
    colorFamily,
    swatches,
    score,
    productNos: finalPieces.map((p) => p.productNo),
    pieces: finalPieces,
    lookSignature: buildLookSignature(strategy.id, finalPieces),
  };
}

// ============================================================================
// Strategy 1: CuratedSetStylist — Authoritative KOG Series + Paired Accessories
// ============================================================================
export class CuratedSetStylist implements FashionStylistStrategy {
  readonly id = "curated_set" as const;
  readonly label = "Signature Set";
  readonly badge = "👑 Full Set";
  readonly description = "Matches full KOG Ice Burner & Cash series sets by exact variant + paired accessories.";

  generateLook(pool: HeroFashionPool, ctx: StyleGenerationContext): StyledLookPlan | null {
    const rng = makeRng(ctx.seed);

    // Collect all rich KOG (seriesKey|variantKey) ensembles with >= 3 distinct body/weapon/hair slots
    const candidates: {
      key: string;
      pieces: ItemStyleProfile[];
      anchor: ItemStyleProfile;
      weight: number;
    }[] = [];

    for (const [svKey, members] of pool.bySeriesVariant.entries()) {
      const slotMap = new Map<EquipSlotId, ItemStyleProfile>();
      for (const m of members) {
        if (!slotMap.has(m.slot)) slotMap.set(m.slot, m);
      }
      const distinct = Array.from(slotMap.values());
      const hasBody =
        slotMap.has("costume_suit") ||
        (slotMap.has("costume_top") && slotMap.has("costume_bottom"));
      if (!hasBody || distinct.length < 3) continue;

      const anchor =
        slotMap.get("costume_top") ??
        slotMap.get("costume_suit") ??
        slotMap.get("costume_weapon") ??
        distinct[0];
      if (ctx.preferredTheme && !anchor.themes.includes(ctx.preferredTheme)) continue;
      if (ctx.preferredColor && anchor.colorFamily !== ctx.preferredColor) continue;

      let weight = distinct.length * 14;
      if (anchor.namedSeries) weight += 16; // Ice Burners & iconic named series stand out
      if (distinct.some((p) => p.hasAnimation || p.hasSpecialFx)) weight += 12;
      candidates.push({ key: svKey, pieces: distinct, anchor, weight });
    }

    // Also include single One-Piece Suits as curated anchors (great for Elesis / Ara / novelty suits!)
    for (const suit of pool.bySlot.get("costume_suit") ?? []) {
      if (ctx.preferredTheme && !suit.themes.includes(ctx.preferredTheme)) continue;
      if (ctx.preferredColor && suit.colorFamily !== ctx.preferredColor) continue;
      candidates.push({ key: `suit:${suit.productId}`, pieces: [suit], anchor: suit, weight: 58 });
    }

    if (candidates.length === 0) return null;

    // Shuffle deterministically & skip recently shown signatures
    const shuffled = [...candidates].sort((a, b) => {
      const sa = a.weight + rng() * 65;
      const sb = b.weight + rng() * 65;
      return sb - sa;
    });

    for (const cand of shuffled.slice(0, 14)) {
      const assembled = [...cand.pieces];
      const anchor = cand.anchor;
      const themeId = ctx.preferredTheme ?? anchor.themes[0] ?? "royal";
      const slotsPresent = new Set(assembled.map((p) => p.slot));

      // Fill missing Hair or Weapon with exact namedSeries / color-matched complement
      if (!slotsPresent.has("costume_suit")) {
        for (const reqSlot of ["costume_hair", "costume_gloves", "costume_shoes"] as const) {
          if (!slotsPresent.has(reqSlot)) {
            const fill = pickBestSlotMatch(pool, reqSlot, anchor, "exact_set", themeId, rng, { topK: 3 });
            if (fill) {
              assembled.push(fill);
              slotsPresent.add(reqSlot);
            }
          }
        }
      }
      if (!slotsPresent.has("costume_weapon")) {
        const wep = pickBestSlotMatch(pool, "costume_weapon", anchor, "exact_set", themeId, rng, {
          topK: 4,
          preferAnimatedOrFx: true,
        });
        if (wep) {
          assembled.push(wep);
          slotsPresent.add("costume_weapon");
        }
      }

      // Pair 1..2 matching accessories (strictly >= 62 harmony — prioritizes exact namedSeries cape/wings/halo!)
      const accs = pickCoordinatedAccessories(pool, anchor, "exact_set", themeId, rng, 2, true);
      for (const a of accs) {
        if (!slotsPresent.has(a.slot)) {
          assembled.push(a);
          slotsPresent.add(a.slot);
        }
      }

      const rawBase = cleanSeriesTitle(anchor.item.spec.name);
      const lookTitle = rawBase.length >= 4 ? rawBase : `${COLOR_FAMILY_LABELS[anchor.colorFamily]} ${FASHION_THEME_LABELS[themeId].label}`;
      const plan = finalizeLookPlan(
        this,
        assembled,
        "exact_set",
        themeId,
        anchor.colorFamily,
        lookTitle,
        `${FASHION_THEME_LABELS[themeId].icon} ${HARMONY_SCHEME_LABELS.exact_set}`
      );
      if (!ctx.recentSignatures.has(plan.lookSignature)) {
        return plan;
      }
    }

    return null;
  }
}

// ============================================================================
// Strategy 2: ColorHarmonyStylist — True Cross-Set Color-Theory Mix & Match
// ============================================================================
export class ColorHarmonyStylist implements FashionStylistStrategy {
  readonly id = "color_harmony" as const;
  readonly label = "Color Harmony";
  readonly badge = "🎨 Color Mix";
  readonly description = "Curates bespoke cross-set outfits using real perceptual color theory & complementary pairs.";

  private readonly schemes: readonly ColorHarmonyScheme[] = [
    "royal_contrast",
    "monochrome",
    "analogous",
    "complementary",
    "pastel_duo",
  ];

  generateLook(pool: HeroFashionPool, ctx: StyleGenerationContext): StyledLookPlan | null {
    const rng = makeRng(ctx.seed);
    const tops = pool.bySlot.get("costume_top") ?? [];
    const suits = pool.bySlot.get("costume_suit") ?? [];
    const anchorPool = tops.length > 0 ? tops : suits;
    if (anchorPool.length === 0) return null;

    const filteredAnchors = anchorPool.filter((a) => {
      if (ctx.preferredColor && a.colorFamily !== ctx.preferredColor) return false;
      if (ctx.preferredTheme && !a.themes.includes(ctx.preferredTheme)) return false;
      return true;
    });
    const usableAnchors = filteredAnchors.length > 0 ? filteredAnchors : anchorPool;

    for (let attempt = 0; attempt < 12; attempt++) {
      const scheme = this.schemes[Math.floor(rng() * this.schemes.length)];
      const anchor = usableAnchors[Math.floor(rng() * usableAnchors.length)];
      const themeId = ctx.preferredTheme ?? anchor.themes[0] ?? "royal";

      const assembled: ItemStyleProfile[] = [anchor];
      const used = new Set<number>([anchor.productNo]);

      if (anchor.slot === "costume_top") {
        // Intentional editorial mix-and-match: cross-set Bottom, Hair, Gloves, Shoes matched strictly by color + theme!
        const mixSlots: readonly { slot: EquipSlotId; diffSeries: boolean }[] = [
          { slot: "costume_bottom", diffSeries: true },
          { slot: "costume_hair", diffSeries: true },
          { slot: "costume_gloves", diffSeries: false },
          { slot: "costume_shoes", diffSeries: true },
          { slot: "costume_weapon", diffSeries: true },
        ];
        for (const { slot, diffSeries } of mixSlots) {
          const picked = pickBestSlotMatch(pool, slot, anchor, scheme, themeId, rng, {
            topK: 5,
            preferDifferentSeries: diffSeries,
            preferAnimatedOrFx: slot === "costume_weapon",
            excludeProductNos: used,
          });
          if (picked) {
            assembled.push(picked);
            used.add(picked.productNo);
          }
        }
      } else {
        const wep = pickBestSlotMatch(pool, "costume_weapon", anchor, scheme, themeId, rng, {
          topK: 5,
          preferAnimatedOrFx: true,
          excludeProductNos: used,
        });
        if (wep) {
          assembled.push(wep);
          used.add(wep.productNo);
        }
      }

      const accs = pickCoordinatedAccessories(pool, anchor, scheme, themeId, rng, 2, true);
      assembled.push(...accs);

      const colorLabel = COLOR_FAMILY_LABELS[anchor.colorFamily];
      const schemeLabel = HARMONY_SCHEME_LABELS[scheme];
      const lookTitle = `${colorLabel} ${FASHION_THEME_LABELS[themeId].label.split("&")[0].trim()}`;
      const plan = finalizeLookPlan(
        this,
        assembled,
        scheme,
        themeId,
        anchor.colorFamily,
        lookTitle,
        `🎨 ${schemeLabel}`
      );
      if (!ctx.recentSignatures.has(plan.lookSignature) && plan.score.totalScore >= 72) {
        return plan;
      }
    }

    return null;
  }
}

// ============================================================================
// Strategy 3: ThemeEditorialStylist — Aesthetic Tribe Lookbook
// ============================================================================
export class ThemeEditorialStylist implements FashionStylistStrategy {
  readonly id = "theme_editorial" as const;
  readonly label = "Theme Editorial";
  readonly badge = "🎭 Theme Edit";
  readonly description = "Builds a cohesive lookbook strictly inside one Elsword fashion tribe & color temperature.";

  generateLook(pool: HeroFashionPool, ctx: StyleGenerationContext): StyledLookPlan | null {
    const rng = makeRng(ctx.seed);

    // Find themes well-represented on this hero (at least 1 top/suit + 2 other wearables)
    const themeIds: FashionThemeId[] = ctx.preferredTheme
      ? [ctx.preferredTheme]
      : (["royal", "celestial", "gothic", "cyber", "street", "oriental", "whimsical"] as const).filter((th) => {
          const members = pool.byTheme.get(th) ?? [];
          return members.some((m) => m.slot === "costume_top" || m.slot === "costume_suit") && members.length >= 3;
        });

    if (themeIds.length === 0) return null;

    for (let attempt = 0; attempt < 12; attempt++) {
      const themeId = themeIds[Math.floor(rng() * themeIds.length)];
      const themeItems = pool.byTheme.get(themeId) ?? [];
      const anchors = themeItems.filter(
        (m) =>
          (m.slot === "costume_top" || m.slot === "costume_suit") &&
          (!ctx.preferredColor || m.colorFamily === ctx.preferredColor)
      );
      if (anchors.length === 0) continue;

      const anchor = anchors[Math.floor(rng() * anchors.length)];
      const scheme: ColorHarmonyScheme =
        themeId === "royal" || themeId === "gothic"
          ? "royal_contrast"
          : themeId === "whimsical" || themeId === "celestial"
          ? "pastel_duo"
          : "analogous";

      const assembled: ItemStyleProfile[] = [anchor];
      const used = new Set<number>([anchor.productNo]);

      const targetSlots: EquipSlotId[] =
        anchor.slot === "costume_suit"
          ? ["costume_weapon"]
          : ["costume_bottom", "costume_hair", "costume_gloves", "costume_shoes", "costume_weapon"];

      for (const slot of targetSlots) {
        const picked = pickBestSlotMatch(pool, slot, anchor, scheme, themeId, rng, {
          topK: 4,
          preferAnimatedOrFx: slot === "costume_weapon",
          excludeProductNos: used,
        });
        if (picked) {
          assembled.push(picked);
          used.add(picked.productNo);
        }
      }

      const accs = pickCoordinatedAccessories(pool, anchor, scheme, themeId, rng, 2, true);
      assembled.push(...accs);

      const themeMeta = FASHION_THEME_LABELS[themeId];
      const lookTitle = `${themeMeta.label} · ${COLOR_FAMILY_LABELS[anchor.colorFamily]}`;
      const plan = finalizeLookPlan(
        this,
        assembled,
        scheme,
        themeId,
        anchor.colorFamily,
        lookTitle,
        `${themeMeta.icon} ${themeMeta.label}`
      );
      if (!ctx.recentSignatures.has(plan.lookSignature)) {
        return plan;
      }
    }

    return null;
  }
}

// ============================================================================
// Strategy 4: AnimatedFxShowcaseStylist — Built Around Live Animated / FX Centerpiece
// ============================================================================
export class AnimatedFxShowcaseStylist implements FashionStylistStrategy {
  readonly id = "animated_fx" as const;
  readonly label = "Animated FX";
  readonly badge = "⚡ Animated FX";
  readonly description = "Showcases a live animated cape, wing, tail, halo, or glowing weapon with a coordinated outfit.";

  generateLook(pool: HeroFashionPool, ctx: StyleGenerationContext): StyledLookPlan | null {
    const rng = makeRng(ctx.seed);
    const centerpieces = pool.animatedOrFx.filter((item) => {
      if (ctx.preferredTheme && !item.themes.includes(ctx.preferredTheme)) return false;
      if (ctx.preferredColor && item.colorFamily !== ctx.preferredColor) return false;
      return (
        item.slot === "back_acc" ||
        item.slot === "head_acc" ||
        item.slot === "costume_weapon" ||
        item.slot === "arm_acc"
      );
    });
    if (centerpieces.length === 0) return null;

    // Prioritize hero-specific animated/self-skinned masterpieces (Officer's Cape, Shade of the Sun, Nasod Lightsaber, etc.)
    const weightedCenterpieces = [...centerpieces].sort((a, b) => {
      const score = (p: ItemStyleProfile) =>
        (p.selfSkinned ? 24 : 0) +
        (p.hasAnimation ? 20 : 0) +
        (p.hasSpecialFx ? 16 : 0) +
        (p.heroId === pool.heroId ? 14 : 0) +
        rng() * 55;
      return score(b) - score(a);
    });

    for (const centerpiece of weightedCenterpieces.slice(0, 12)) {
      const themeId = ctx.preferredTheme ?? centerpiece.themes[0] ?? "celestial";
      const scheme: ColorHarmonyScheme =
        centerpiece.colorFamily === "obsidian" || centerpiece.colorFamily === "gold" || centerpiece.colorFamily === "crimson"
          ? "royal_contrast"
          : "analogous";

      const assembled: ItemStyleProfile[] = [centerpiece];
      const used = new Set<number>([centerpiece.productNo]);

      // Build the base outfit around the centerpiece: prefer exact namedSeries outfit if one exists!
      let outfitAnchor: ItemStyleProfile | null = null;
      if (centerpiece.namedSeries) {
        const seriesPeers = (pool.byNamedSeries.get(centerpiece.namedSeries) ?? []).filter(
          (p) => p.slot === "costume_top" || p.slot === "costume_suit"
        );
        if (seriesPeers.length > 0) {
          outfitAnchor = pickWeightedTop(
            seriesPeers.map((p) => ({
              item: p,
              score: scoreColorPair(p, centerpiece, scheme) + scoreThemePair(p.themes, centerpiece.themes) + scoreSeriesPair(p, centerpiece),
            })),
            rng,
            3
          );
        }
      }
      if (!outfitAnchor) {
        outfitAnchor =
          pickBestSlotMatch(pool, "costume_top", centerpiece, scheme, themeId, rng, {
            topK: 5,
            excludeProductNos: used,
          }) ??
          pickBestSlotMatch(pool, "costume_suit", centerpiece, scheme, themeId, rng, {
            topK: 4,
            excludeProductNos: used,
          });
      }

      if (outfitAnchor) {
        assembled.push(outfitAnchor);
        used.add(outfitAnchor.productNo);

        // Complete the rest of the body ensemble matched to outfitAnchor + centerpiece!
        if (outfitAnchor.slot === "costume_top") {
          for (const slot of ["costume_bottom", "costume_hair", "costume_gloves", "costume_shoes"] as const) {
            const p = pickBestSlotMatch(pool, slot, outfitAnchor, "exact_set", themeId, rng, {
              topK: 3,
              excludeProductNos: used,
            });
            if (p) {
              assembled.push(p);
              used.add(p.productNo);
            }
          }
        }
      }

      // Add weapon if centerpiece wasn't already a weapon
      if (centerpiece.slot !== "costume_weapon") {
        const wep = pickBestSlotMatch(
          pool,
          "costume_weapon",
          outfitAnchor ?? centerpiece,
          scheme,
          themeId,
          rng,
          { topK: 4, preferAnimatedOrFx: true, excludeProductNos: used }
        );
        if (wep) {
          assembled.push(wep);
          used.add(wep.productNo);
        }
      }

      // Optionally pair 1 complementary secondary accessory on a distinct slot
      const secSlot: EquipSlotId = centerpiece.slot === "back_acc" ? "head_acc" : "back_acc";
      const secAcc = pickBestSlotMatch(pool, secSlot, centerpiece, scheme, themeId, rng, {
        topK: 3,
        minScore: 64,
        preferAnimatedOrFx: true,
        excludeProductNos: used,
      });
      if (secAcc) {
        assembled.push(secAcc);
      }

      const cpShort = cleanSeriesTitle(centerpiece.item.spec.name) || centerpiece.item.spec.name;
      const fxTag = centerpiece.selfSkinned
        ? "Live Animated Motion"
        : centerpiece.hasAnimation
        ? "Animated FX"
        : "Glow Showcase";
      const plan = finalizeLookPlan(
        this,
        assembled,
        scheme,
        themeId,
        centerpiece.colorFamily,
        cpShort,
        `⚡ ${fxTag}`
      );
      if (!ctx.recentSignatures.has(plan.lookSignature)) {
        return plan;
      }
    }

    return null;
  }
}

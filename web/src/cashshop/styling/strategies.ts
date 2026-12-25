/**
 * Concrete Zenith v2 Fashion Stylist Strategies (`strategies.ts`) for `FashionStylistFactory`.
 *
 * All 5 strategies run Global Multi-Slot Beam Search (`beamOptimizer.ts`) with perceptual
 * OKLab ΔE, 60-30-10 chromatic budget discipline, Silhouette Register quarantine, and
 * structural pair cohesion:
 *   1. `CuratedSetStylist`         — Full matched KOG Ice Burner & Cash series + paired FX/accessories
 *   2. `ColorHarmonyStylist`       — True cross-set 60-30-10 OKLab color-theory mix & match
 *   3. `ThemeEditorialStylist`     — Register-locked aesthetic tribe editorial lookbook
 *   4. `AnimatedFxShowcaseStylist` — Flagship live animated cape/wing/tail/halo/glow weapon showcase
 *   5. `AnchorRemixStylist`        — Builds a globally optimal ensemble AROUND user-pinned pieces (`📌`)
 */
import { ACCESSORY_SLOT_IDS, isAccessorySlot, type EquipSlotId } from "../../inventory/types.ts";
import { optimizeOutfitWithBeamSearch } from "./beamOptimizer.ts";
import {
  buildOutfitSwatches,
  evaluateOutfitHarmony,
  NEUTRAL_FAMILIES,
  scoreColorMoodMatch,
  scoreColorPair,
  scoreRegisterPair,
  scoreThemePair,
} from "./colorTheory.ts";
import {
  COLOR_FAMILY_LABELS,
  FASHION_THEME_LABELS,
  HARMONY_SCHEME_LABELS,
  SILHOUETTE_REGISTER_LABELS,
  type AllureArchetypeTag,
  type ColorHarmonyScheme,
  type FashionColorFamily,
  type FashionStylistStrategy,
  type FashionThemeId,
  type HeroFashionPool,
  type ItemStyleProfile,
  type SilhouetteRegister,
  type SpicyFocusLane,
  type SpicyHeatLevel,
  type StyleGenerationContext,
  type StyledLookPlan,
} from "./types.ts";

const BODY_SLOTS: readonly EquipSlotId[] = [
  "costume_top",
  "costume_bottom",
  "costume_gloves",
  "costume_shoes",
];

const FX_PREF_SLOTS: ReadonlySet<EquipSlotId> = new Set([
  "costume_weapon",
  "back_acc",
  "head_acc",
]);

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

function cleanSeriesTitle(rawName: string): string {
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

function finalizeLookPlan(
  strategy: FashionStylistStrategy,
  pieces: ItemStyleProfile[],
  scheme: ColorHarmonyScheme,
  themeId: FashionThemeId,
  register: SilhouetteRegister,
  colorFamily: FashionColorFamily,
  lookTitle: string,
  subtitle: string,
  pinnedCount = 0,
  spicyMode = false,
  spicyLaneId?: string,
  spicyHeat?: SpicyHeatLevel
): StyledLookPlan {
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
    ...ACCESSORY_SLOT_IDS,
  ];
  const finalPieces: ItemStyleProfile[] = [];
  for (const sl of orderedSlots) {
    const hit = bySlot.get(sl);
    if (hit) finalPieces.push(hit);
  }

  const score = evaluateOutfitHarmony(finalPieces, scheme, themeId, register, spicyMode);
  const swatches = buildOutfitSwatches(finalPieces);
  const themeMeta = FASHION_THEME_LABELS[themeId] ?? FASHION_THEME_LABELS.royal;
  return {
    strategyId: strategy.id,
    strategyLabel: strategy.label,
    lookTitle,
    subtitle: spicyMode && !subtitle.includes("🌶️") ? `🌶️ Spicy · ${subtitle}` : subtitle,
    themeId,
    themeLabel: themeMeta.label,
    register,
    registerLabel: SILHOUETTE_REGISTER_LABELS[register],
    harmonyScheme: scheme,
    harmonyLabel: HARMONY_SCHEME_LABELS[scheme],
    colorFamily,
    swatches,
    score,
    pinnedCount,
    spicyMode,
    spicyHeat: spicyMode ? spicyHeat ?? "scorching" : undefined,
    spicyLaneId,
    productNos: finalPieces.map((p) => p.productNo),
    pieces: finalPieces,
    lookSignature: buildLookSignature(spicyMode ? `${strategy.id}:spicy` : strategy.id, finalPieces),
  };
}

/** Chooses the natural non-neutral focal color family of an ensemble (falling back to primary neutral). */
function resolvePrimaryColorFamily(pieces: readonly ItemStyleProfile[], fallback: FashionColorFamily): FashionColorFamily {
  const chrom = pieces.find((p) => p.slot !== "costume_hair" && !NEUTRAL_FAMILIES.has(p.colorFamily));
  return chrom?.colorFamily ?? pieces[0]?.colorFamily ?? fallback;
}

// ============================================================================
// Strategy 1: CuratedSetStylist — Authoritative KOG Series + Beam-Paired FX
// ============================================================================
export class CuratedSetStylist implements FashionStylistStrategy {
  readonly id = "curated_set" as const;
  readonly label = "Signature Set";
  readonly badge = "👑 Full Set";
  readonly description = "Matches full KOG Ice Burner & Cash series by exact variant + register-verified accessories.";

  generateLook(pool: HeroFashionPool, ctx: StyleGenerationContext): StyledLookPlan | null {
    const rng = makeRng(ctx.seed);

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
      if (anchor.register === "novelty_gag" && ctx.preferredTheme !== "whimsical") continue;
      if (ctx.preferredTheme && !anchor.themes.includes(ctx.preferredTheme)) continue;
      if (ctx.preferredColor && anchor.colorFamily !== ctx.preferredColor) continue;

      let weight = distinct.length * 14 + (anchor.appealScore - 50) * 0.6;
      if (anchor.namedSeries) weight += 20;
      if (distinct.some((p) => p.hasAnimation || p.hasSpecialFx)) weight += 12;
      if (ctx.spicyMode) {
        const avgSpice = distinct.reduce((acc, p) => acc + p.spiceScore, 0) / distinct.length;
        const maxSkin = Math.max(...distinct.map((p) => p.skinPct));
        weight += (avgSpice - 45) * 1.9 + maxSkin * (ctx.spicyHeat === "scorching" ? 1.1 : 0.6) + (anchor.allureTag ? 22 : 0);
        if (anchor.register === "regal_armor" && !anchor.allureTag) weight -= 45;
      }
      weight += scoreColorMoodMatch(anchor, ctx.preferredMood);
      const anchorRecent = ctx.recentItemCounts?.get(anchor.productId) ?? 0;
      weight -= Math.min(48, anchorRecent * 22);
      candidates.push({ key: svKey, pieces: distinct, anchor, weight });
    }

    // Include non-gag suits as curated anchors (helpful for heroes with compact catalogs like Elesis)
    for (const suit of pool.bySlot.get("costume_suit") ?? []) {
      if (suit.register === "novelty_gag" && ctx.preferredTheme !== "whimsical") continue;
      if (ctx.preferredTheme && !suit.themes.includes(ctx.preferredTheme)) continue;
      if (ctx.preferredColor && suit.colorFamily !== ctx.preferredColor) continue;
      const sRecent = ctx.recentItemCounts?.get(suit.productId) ?? 0;
      const spiceBoost = ctx.spicyMode ? (suit.spiceScore - 45) * 1.8 + (suit.allureTag ? 22 : 0) : 0;
      candidates.push({
        key: `suit:${suit.productId}`,
        pieces: [suit],
        anchor: suit,
        weight:
          54 +
          (suit.appealScore - 50) * 0.6 +
          spiceBoost +
          scoreColorMoodMatch(suit, ctx.preferredMood) -
          Math.min(44, sRecent * 20),
      });
    }

    if (candidates.length === 0) return null;

    const shuffled = [...candidates].sort((a, b) => b.weight + rng() * 65 - (a.weight + rng() * 65));

    for (const cand of shuffled.slice(0, 14)) {
      const anchor = cand.anchor;
      const themeId = ctx.preferredTheme ?? anchor.themes[0] ?? "royal";
      const register = anchor.register;
      const isSuit = cand.pieces.some((p) => p.slot === "costume_suit");

      const targetSlots: EquipSlotId[] = isSuit
        ? ["costume_weapon", "back_acc", "head_acc"]
        : ["costume_bottom", "costume_gloves", "costume_shoes", "costume_hair", "costume_weapon", "back_acc", "head_acc"];

      // Never seed novelty_gag / mask_gag pieces onto non-novelty outfits; in Spicy mode, also exclude
      // drab (ap<=38), face_mask, cyber_visor, chef_novelty, or Scorching hat_hair seeds!
      const nonGagPieces =
        register !== "novelty_gag"
          ? cand.pieces.filter((p) => p.register !== "novelty_gag" && p.subRole !== "mask_gag")
          : cand.pieces;
      const curatedSeeds = ctx.spicyMode
        ? nonGagPieces.filter(
            (p) =>
              p.appealScore > 38 &&
              p.accVibe !== "face_mask" &&
              p.accVibe !== "cyber_visor" &&
              p.accVibe !== "chef_novelty" &&
              !(ctx.spicyHeat === "scorching" && p.slot === "costume_hair" && p.hairKind === "hat_hair")
          )
        : nonGagPieces;

      const assembled = optimizeOutfitWithBeamSearch({
        pool,
        seedPieces: curatedSeeds.length > 0 ? curatedSeeds : nonGagPieces,
        targetSlots,
        scheme: "exact_set",
        targetTheme: themeId,
        targetRegister: register,
        rng,
        beamWidth: 3,
        expandPerBeam: 3,
        forceCrossSet: false,
        preferAnimatedOrFxSlots: FX_PREF_SLOTS,
        optionalSlotMinScore: ctx.spicyMode ? 82 : 66,
        recentItemCounts: ctx.recentItemCounts,
        preferredMood: ctx.preferredMood,
        spicyMode: ctx.spicyMode,
        spicyHeat: ctx.spicyHeat,
        targetAllureLane: anchor.allureTag || undefined,
      });

      const rawBase = cleanSeriesTitle(anchor.item.spec.name);
      const colorFam = resolvePrimaryColorFamily(assembled, anchor.colorFamily);
      const lookTitle =
        rawBase.length >= 4 ? rawBase : `${COLOR_FAMILY_LABELS[colorFam]} ${FASHION_THEME_LABELS[themeId].label}`;
      const plan = finalizeLookPlan(
        this,
        assembled,
        "exact_set",
        themeId,
        register,
        colorFam,
        lookTitle,
        `${FASHION_THEME_LABELS[themeId].icon} ${HARMONY_SCHEME_LABELS.exact_set}`,
        0,
        Boolean(ctx.spicyMode)
      );
      if (!ctx.recentSignatures.has(plan.lookSignature)) {
        return plan;
      }
    }
    return null;
  }
}

// ============================================================================
// Strategy 2: ColorHarmonyStylist — True Cross-Set 60-30-10 OKLab Beam Search
// ============================================================================
export class ColorHarmonyStylist implements FashionStylistStrategy {
  readonly id = "color_harmony" as const;
  readonly label = "Color Harmony";
  readonly badge = "🎨 Color Mix";
  readonly description = "Curates genuine cross-set outfits with 60-30-10 OKLab color discipline & zero rainbow drift.";

  private readonly schemes: readonly ColorHarmonyScheme[] = [
    "royal_contrast",
    "monochrome",
    "analogous",
    "complementary",
    "pastel_duo",
  ];

  generateLook(pool: HeroFashionPool, ctx: StyleGenerationContext): StyledLookPlan | null {
    const rng = makeRng(ctx.seed);
    const tops = (pool.bySlot.get("costume_top") ?? []).filter((t) => t.register !== "novelty_gag");
    const suits = (pool.bySlot.get("costume_suit") ?? []).filter((s) => s.register !== "novelty_gag");
    const anchorPool = tops.length > 0 ? tops : suits;
    if (anchorPool.length === 0) return null;

    const filtered = anchorPool.filter((a) => {
      if (ctx.spicyMode && a.appealScore <= 38) return false;
      if (ctx.preferredColor && a.colorFamily !== ctx.preferredColor) return false;
      if (ctx.preferredTheme && !a.themes.includes(ctx.preferredTheme)) return false;
      if (ctx.preferredMood && ctx.preferredMood !== "any" && scoreColorMoodMatch(a, ctx.preferredMood) < 0) return false;
      return true;
    });
    const usableAnchors = filtered.length > 0 ? filtered : anchorPool;
    // Prefer high-appeal (& high-spice when Spicy is ON), least-recently-used anchors
    const rankedAnchors = [...usableAnchors].sort((a, b) => {
      const scoreA =
        a.appealScore * 0.55 +
        (ctx.spicyMode ? a.spiceScore * 1.45 + (a.allureTag ? 18 : 0) : 0) -
        (ctx.recentItemCounts?.get(a.productId) ?? 0) * 20;
      const scoreB =
        b.appealScore * 0.55 +
        (ctx.spicyMode ? b.spiceScore * 1.45 + (b.allureTag ? 18 : 0) : 0) -
        (ctx.recentItemCounts?.get(b.productId) ?? 0) * 20;
      return scoreB - scoreA + (rng() - 0.5) * 28;
    });

    let bestFallback: StyledLookPlan | null = null;
    for (let attempt = 0; attempt < Math.min(12, rankedAnchors.length); attempt++) {
      const scheme =
        ctx.preferredMood === "noir_gold"
          ? "royal_contrast"
          : ctx.preferredMood === "pastel"
          ? "pastel_duo"
          : this.schemes[Math.floor(rng() * this.schemes.length)];
      const anchor = rankedAnchors[attempt];
      const themeId = ctx.preferredTheme ?? anchor.themes[0] ?? "royal";
      const register = anchor.register;

      // Structural expansion order: Top -> Bottom (silhouette pair) -> Gloves -> Shoes (trim pair) -> Hair -> Weapon -> Back -> Head
      const targetSlots: EquipSlotId[] =
        anchor.slot === "costume_suit"
          ? ["costume_weapon", "back_acc", "head_acc"]
          : [
              "costume_bottom",
              "costume_gloves",
              "costume_shoes",
              "costume_hair",
              "costume_weapon",
              "back_acc",
              "head_acc",
            ];

      const assembled = optimizeOutfitWithBeamSearch({
        pool,
        seedPieces: [anchor],
        targetSlots,
        scheme,
        targetTheme: themeId,
        targetRegister: register,
        rng,
        beamWidth: 4,
        expandPerBeam: 3,
        forceCrossSet: tops.length >= 6, // True cross-set mix whenever hero has rich wardrobe!
        preferAnimatedOrFxSlots: FX_PREF_SLOTS,
        optionalSlotMinScore: ctx.spicyMode ? 82 : 68,
        recentItemCounts: ctx.recentItemCounts,
        preferredMood: ctx.preferredMood,
        spicyMode: ctx.spicyMode,
        spicyHeat: ctx.spicyHeat,
        targetAllureLane: anchor.allureTag || undefined,
      });

      const colorFam = resolvePrimaryColorFamily(assembled, anchor.colorFamily);
      const lookTitle = `${COLOR_FAMILY_LABELS[colorFam]} ${SILHOUETTE_REGISTER_LABELS[register]}`;
      const plan = finalizeLookPlan(
        this,
        assembled,
        scheme,
        themeId,
        register,
        colorFam,
        lookTitle,
        `🎨 ${HARMONY_SCHEME_LABELS[scheme]}`,
        0,
        Boolean(ctx.spicyMode)
      );

      if (!ctx.recentSignatures.has(plan.lookSignature)) {
        if (plan.score.chromaticBudgetOk && plan.score.totalScore >= 76) {
          return plan;
        }
        if (!bestFallback || plan.score.totalScore > bestFallback.score.totalScore) {
          bestFallback = plan;
        }
      }
    }

    return bestFallback;
  }
}

// ============================================================================
// Strategy 3: ThemeEditorialStylist — Register-Locked Aesthetic Tribe Lookbook
// ============================================================================
export class ThemeEditorialStylist implements FashionStylistStrategy {
  readonly id = "theme_editorial" as const;
  readonly label = "Theme Editorial";
  readonly badge = "🎭 Theme Edit";
  readonly description = "Builds a register-locked lookbook strictly inside one Elsword fashion tribe.";

  generateLook(pool: HeroFashionPool, ctx: StyleGenerationContext): StyledLookPlan | null {
    const rng = makeRng(ctx.seed);

    const themeIds: FashionThemeId[] = ctx.preferredTheme
      ? [ctx.preferredTheme]
      : (["royal", "celestial", "gothic", "cyber", "street", "oriental", "whimsical"] as const).filter((th) => {
          const members = (pool.byTheme.get(th) ?? []).filter((m) => m.register !== "novelty_gag");
          return members.some((m) => m.slot === "costume_top" || m.slot === "costume_suit") && members.length >= 3;
        });
    if (themeIds.length === 0) return null;

    for (let attempt = 0; attempt < 12; attempt++) {
      const themeId = themeIds[Math.floor(rng() * themeIds.length)];
      const anchorsRaw = (pool.byTheme.get(themeId) ?? []).filter(
        (m) =>
          (m.slot === "costume_top" || m.slot === "costume_suit") &&
          m.register !== "novelty_gag" &&
          (!ctx.preferredColor || m.colorFamily === ctx.preferredColor)
      );
      if (anchorsRaw.length === 0) continue;
      const moodAnchors =
        ctx.preferredMood && ctx.preferredMood !== "any"
          ? anchorsRaw.filter((m) => scoreColorMoodMatch(m, ctx.preferredMood) >= 0)
          : anchorsRaw;
      const anchors = moodAnchors.length > 0 ? moodAnchors : anchorsRaw;
      anchors.sort((a, b) => {
        const sA =
          a.appealScore * 0.5 +
          (ctx.spicyMode ? a.spiceScore * 1.4 : 0) -
          (ctx.recentItemCounts?.get(a.productId) ?? 0) * 18;
        const sB =
          b.appealScore * 0.5 +
          (ctx.spicyMode ? b.spiceScore * 1.4 : 0) -
          (ctx.recentItemCounts?.get(b.productId) ?? 0) * 18;
        return sB - sA + (rng() - 0.5) * 28;
      });

      const anchor = anchors[0];
      const register = anchor.register;
      const scheme: ColorHarmonyScheme =
        ctx.preferredMood === "noir_gold"
          ? "royal_contrast"
          : ctx.preferredMood === "pastel"
          ? "pastel_duo"
          : themeId === "royal" || themeId === "gothic"
          ? "royal_contrast"
          : themeId === "whimsical" || themeId === "celestial"
          ? "pastel_duo"
          : "analogous";

      const targetSlots: EquipSlotId[] =
        anchor.slot === "costume_suit"
          ? ["costume_weapon", "back_acc", "head_acc"]
          : [
              "costume_bottom",
              "costume_gloves",
              "costume_shoes",
              "costume_hair",
              "costume_weapon",
              "back_acc",
              "head_acc",
            ];

      const assembled = optimizeOutfitWithBeamSearch({
        pool,
        seedPieces: [anchor],
        targetSlots,
        scheme,
        targetTheme: themeId,
        targetRegister: register,
        rng,
        beamWidth: 4,
        expandPerBeam: 3,
        forceCrossSet: false,
        preferAnimatedOrFxSlots: FX_PREF_SLOTS,
        optionalSlotMinScore: ctx.spicyMode ? 82 : 68,
        recentItemCounts: ctx.recentItemCounts,
        preferredMood: ctx.preferredMood,
        spicyMode: ctx.spicyMode,
        spicyHeat: ctx.spicyHeat,
        targetAllureLane: anchor.allureTag || undefined,
      });

      const colorFam = resolvePrimaryColorFamily(assembled, anchor.colorFamily);
      const themeMeta = FASHION_THEME_LABELS[themeId] ?? FASHION_THEME_LABELS.royal;
      const lookTitle = `${themeMeta.label} · ${COLOR_FAMILY_LABELS[colorFam]}`;
      const plan = finalizeLookPlan(
        this,
        assembled,
        scheme,
        themeId,
        register,
        colorFam,
        lookTitle,
        `${themeMeta.icon} ${SILHOUETTE_REGISTER_LABELS[register]}`,
        0,
        Boolean(ctx.spicyMode)
      );
      if (!ctx.recentSignatures.has(plan.lookSignature)) {
        return plan;
      }
    }
    return null;
  }
}

// ============================================================================
// Strategy 4: AnimatedFxShowcaseStylist — Flagship Live Animated/FX Centerpiece
// ============================================================================
export class AnimatedFxShowcaseStylist implements FashionStylistStrategy {
  readonly id = "animated_fx" as const;
  readonly label = "Animated FX";
  readonly badge = "⚡ Animated FX";
  readonly description = "Builds a register- & OKLab-matched runway look around a live animated cape, wing, halo, or glow blade.";

  generateLook(pool: HeroFashionPool, ctx: StyleGenerationContext): StyledLookPlan | null {
    const rng = makeRng(ctx.seed);

    // Strictly quarantine novelty gags ("Fresh Fish", "Pumpkin") from headlining Flagship Animated FX!
    const centerpieces = pool.animatedOrFx.filter((item) => {
      if (item.register === "novelty_gag" || item.subRole === "mask_gag") return false;
      if (
        ctx.spicyMode &&
        (item.subRole === "pet_mini" ||
          item.accVibe === "cyber_visor" ||
          item.accVibe === "face_mask" ||
          item.accVibe === "chef_novelty" ||
          item.appealScore <= 38 ||
          (item.spiceScore < 50 && !item.allureTag))
      )
        return false;
      if (ctx.preferredTheme && !item.themes.includes(ctx.preferredTheme)) return false;
      if (ctx.preferredColor && item.colorFamily !== ctx.preferredColor) return false;
      return item.slot === "costume_weapon" || (isAccessorySlot(item.slot) && item.slot !== "ring");
    });
    if (centerpieces.length === 0) return null;

    const ranked = [...centerpieces].sort((a, b) => {
      const rank = (p: ItemStyleProfile) =>
        (p.selfSkinned ? 24 : 0) +
        (p.hasAnimation ? 20 : 0) +
        (p.hasSpecialFx ? 14 : 0) +
        (p.subRole === "cloak_cape" || p.subRole === "wings" || p.subRole === "halo_aura" ? 12 : 0) +
        (p.heroId === pool.heroId ? 12 : 0) +
        (p.subRole === "pet_mini" ? -12 : 0) +
        (p.appealScore - 50) * 0.4 +
        (ctx.spicyMode ? (p.spiceScore - 40) * 1.6 : 0) +
        scoreColorMoodMatch(p, ctx.preferredMood) -
        Math.min(54, (ctx.recentItemCounts?.get(p.productId) ?? 0) * 24) +
        rng() * 58;
      return rank(b) - rank(a);
    });

    for (const centerpiece of ranked.slice(0, 12)) {
      const themeId = ctx.preferredTheme ?? centerpiece.themes[0] ?? "celestial";
      let register = centerpiece.register;
      const scheme: ColorHarmonyScheme =
        centerpiece.colorFamily === "obsidian" || centerpiece.colorFamily === "gold" || centerpiece.colorFamily === "crimson"
          ? "royal_contrast"
          : "analogous";

      // If centerpiece belongs to an iconic namedSeries (Officer's Cape, Velder Cloak, Solace Halo),
      // seed its matching Top/Suit first; in Spicy mode without namedSeries, pair with hero's top Spicy body!
      const seedPieces: ItemStyleProfile[] = [centerpiece];
      if (centerpiece.namedSeries) {
        const seriesBody = (pool.byNamedSeries.get(centerpiece.namedSeries) ?? []).filter(
          (p) =>
            (p.slot === "costume_top" || p.slot === "costume_suit") &&
            (!ctx.spicyMode || p.appealScore > 38)
        );
        if (seriesBody.length > 0) {
          seriesBody.sort(
            (a, b) =>
              scoreColorPair(b, centerpiece, scheme) +
              scoreRegisterPair(b.register, register) -
              (scoreColorPair(a, centerpiece, scheme) + scoreRegisterPair(a.register, register))
          );
          seedPieces.push(seriesBody[0]);
          register = seriesBody[0].register;
        }
      } else if (ctx.spicyMode) {
        const spicyBodies = [
          ...(pool.bySlot.get("costume_top") ?? []),
          ...(pool.bySlot.get("costume_suit") ?? []),
        ].filter((p) => p.register !== "novelty_gag" && p.appealScore > 38 && (p.spiceScore >= 68 || p.allureTag !== ""));
        if (spicyBodies.length > 0) {
          spicyBodies.sort(
            (a, b) =>
              b.spiceScore * 1.2 +
              scoreColorPair(b, centerpiece, scheme) -
              (ctx.recentItemCounts?.get(b.productId) ?? 0) * 20 -
              (a.spiceScore * 1.2 +
                scoreColorPair(a, centerpiece, scheme) -
                (ctx.recentItemCounts?.get(a.productId) ?? 0) * 20) +
              (rng() - 0.5) * 24
          );
          seedPieces.push(spicyBodies[0]);
          register = spicyBodies[0].register;
        }
      }

      const hasSuit = seedPieces.some((p) => p.slot === "costume_suit");
      const targetSlots: EquipSlotId[] = hasSuit
        ? ["costume_weapon", "back_acc", "head_acc"]
        : [
            "costume_top",
            "costume_bottom",
            "costume_gloves",
            "costume_shoes",
            "costume_hair",
            "costume_weapon",
            "back_acc",
            "head_acc",
          ];

      const bodySeed = seedPieces.find((p) => p.slot === "costume_top" || p.slot === "costume_suit");
      const assembled = optimizeOutfitWithBeamSearch({
        pool,
        seedPieces,
        targetSlots,
        scheme,
        targetTheme: themeId,
        targetRegister: register,
        rng,
        beamWidth: 4,
        expandPerBeam: 3,
        forceCrossSet: false,
        preferAnimatedOrFxSlots: FX_PREF_SLOTS,
        optionalSlotMinScore: ctx.spicyMode ? 82 : 68,
        recentItemCounts: ctx.recentItemCounts,
        preferredMood: ctx.preferredMood,
        spicyMode: ctx.spicyMode,
        spicyHeat: ctx.spicyHeat,
        targetAllureLane: bodySeed?.allureTag || centerpiece.allureTag || undefined,
      });

      const cpShort = cleanSeriesTitle(centerpiece.item.spec.name) || centerpiece.item.spec.name;
      const colorFam = resolvePrimaryColorFamily(assembled, centerpiece.colorFamily);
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
        register,
        colorFam,
        cpShort,
        `⚡ ${fxTag}`,
        0,
        Boolean(ctx.spicyMode)
      );
      if (!ctx.recentSignatures.has(plan.lookSignature)) {
        return plan;
      }
    }
    return null;
  }
}

// ============================================================================
// Strategy 5: AnchorRemixStylist — Interactive "Build Around My Pinned Piece(s)"
// ============================================================================
export class AnchorRemixStylist implements FashionStylistStrategy {
  readonly id = "anchor_remix" as const;
  readonly label = "Build Around";
  readonly badge = "📌 Build Around";
  readonly description = "Preserves your pinned/worn piece(s) and runs Global Beam Search to match every other slot.";

  generateLook(pool: HeroFashionPool, ctx: StyleGenerationContext): StyledLookPlan | null {
    const rng = makeRng(ctx.seed);
    const pinned = (ctx.pinnedPieces ?? []).filter(Boolean);

    // If user clicked "Build Around" with nothing pinned yet, auto-anchor on a signature high-editorial piece!
    let seeds: ItemStyleProfile[] = [...pinned];
    if (seeds.length === 0) {
      const heroPool = pool.allWearables.filter(
        (p) =>
          p.register !== "novelty_gag" &&
          (p.slot === "costume_weapon" || p.slot === "back_acc" || p.slot === "costume_top")
      );
      if (heroPool.length === 0) return null;
      seeds = [heroPool[Math.floor(rng() * heroPool.length)]];
    }

    // Derive anchor theme, silhouette register, and chromatic scheme from the pinned centerpiece(s)
    const primarySeed =
      seeds.find((s) => s.slot === "costume_top" || s.slot === "costume_suit") ??
      seeds.find((s) => s.slot === "back_acc" || s.slot === "costume_weapon") ??
      seeds[0];
    const themeId = ctx.preferredTheme ?? primarySeed.themes[0] ?? "royal";
    const register = primarySeed.register;
    const scheme: ColorHarmonyScheme = NEUTRAL_FAMILIES.has(primarySeed.colorFamily)
      ? "royal_contrast"
      : primarySeed.temperature === "warm"
      ? "analogous"
      : "monochrome";

    const hasSuit = seeds.some((p) => p.slot === "costume_suit");
    const hasBodyPart = seeds.some((p) => BODY_SLOTS.includes(p.slot));
    const targetSlots: EquipSlotId[] = hasSuit
      ? ["costume_weapon", "back_acc", "head_acc"]
      : [
          ...(hasBodyPart ? [] : (["costume_top"] as EquipSlotId[])),
          "costume_top",
          "costume_bottom",
          "costume_gloves",
          "costume_shoes",
          "costume_hair",
          "costume_weapon",
          "back_acc",
          "head_acc",
        ];

    const dedupTargets = Array.from(new Set(targetSlots));

    for (let attempt = 0; attempt < 6; attempt++) {
      const assembled = optimizeOutfitWithBeamSearch({
        pool,
        seedPieces: seeds,
        targetSlots: dedupTargets,
        scheme,
        targetTheme: themeId,
        targetRegister: register,
        rng,
        beamWidth: 4,
        expandPerBeam: 4,
        forceCrossSet: false,
        preferAnimatedOrFxSlots: FX_PREF_SLOTS,
        optionalSlotMinScore: ctx.spicyMode ? 82 : 68,
        recentItemCounts: ctx.recentItemCounts,
        preferredMood: ctx.preferredMood,
        spicyMode: ctx.spicyMode,
        spicyHeat: ctx.spicyHeat,
        targetAllureLane: primarySeed.allureTag || undefined,
      });

      const seedShort = cleanSeriesTitle(primarySeed.item.spec.name) || primarySeed.item.spec.name;
      const colorFam = resolvePrimaryColorFamily(assembled, primarySeed.colorFamily);
      const lookTitle = pinned.length > 0 ? `Styled for ${seedShort}` : `${seedShort} Edit`;
      const plan = finalizeLookPlan(
        this,
        assembled,
        scheme,
        themeId,
        register,
        colorFam,
        lookTitle,
        pinned.length > 0 ? `📌 ${pinned.length} Pinned · ${SILHOUETTE_REGISTER_LABELS[register]}` : `🎯 ${HARMONY_SCHEME_LABELS[scheme]}`,
        pinned.length,
        Boolean(ctx.spicyMode)
      );
      if (!ctx.recentSignatures.has(plan.lookSignature) || attempt === 5) {
        return plan;
      }
    }
    return null;
  }
}

// ============================================================================
// Strategy 6: SpicyAllureStylist — Zenith v6 8-Lane Real-Skin Ultra-Spicy Couture
// ============================================================================
const SPICY_CORE_LANES: readonly Exclude<SpicyFocusLane, "all">[] = [
  "bikini_resort",
  "dark_succubus",
  "maid_coquette",
  "rebel_biker",
  "wild_huntress",
  "silk_oriental",
  "celestial_muse",
  "after_hours_remix",
];

const SPICY_LANE_TITLES: Record<string, string> = {
  bikini_resort: "Riviera Heat",
  dark_succubus: "Midnight Succubus",
  maid_coquette: "Velvet Coquette",
  rebel_biker: "Rebel Spotlight",
  wild_huntress: "Wild Huntress",
  silk_oriental: "Kitsune Silk",
  celestial_muse: "Celestial Muse",
  after_hours_remix: "After-Hours Remix",
  accent_allure: "After-Hours Allure",
};

const SPICY_LANE_SCHEMES: Record<string, ColorHarmonyScheme> = {
  bikini_resort: "complementary",
  dark_succubus: "royal_contrast",
  maid_coquette: "pastel_duo",
  rebel_biker: "royal_contrast",
  wild_huntress: "royal_contrast",
  silk_oriental: "analogous",
  celestial_muse: "pastel_duo",
  after_hours_remix: "royal_contrast",
};

export class SpicyAllureStylist implements FashionStylistStrategy {
  readonly id = "spicy_allure" as const;
  readonly label = "Spicy Allure";
  readonly badge = "🌶️ Spicy Allure";
  readonly description =
    "Zenith v6 8-lane real-skin couture: Bikini Resort, Dark Succubus, Velvet Coquette, Rebel Biker, Wild Huntress, Kitsune Silk, Celestial Muse & After-Hours Remix.";

  generateLook(pool: HeroFashionPool, ctx: StyleGenerationContext): StyledLookPlan | null {
    const rng = makeRng(ctx.seed);
    const heat: SpicyHeatLevel = ctx.spicyHeat ?? "scorching";
    const scorching = heat === "scorching";

    const rawBodyAnchors = [
      ...(pool.bySlot.get("costume_top") ?? []),
      ...(pool.bySlot.get("costume_suit") ?? []),
    ].filter(
      (p) =>
        p.register !== "novelty_gag" &&
        p.subRole !== "mask_gag" &&
        p.appealScore > 38 &&
        p.accVibe !== "chef_novelty" &&
        p.accVibe !== "cyber_visor" &&
        p.accVibe !== "face_mask"
    );
    if (rawBodyAnchors.length === 0) return null;

    // Honor optional user theme/color/mood filters while keeping a safe fallback pool
    const filtered = rawBodyAnchors.filter((p) => {
      if (ctx.preferredTheme && !p.themes.includes(ctx.preferredTheme)) return false;
      if (ctx.preferredColor && p.colorFamily !== ctx.preferredColor) return false;
      if (ctx.preferredMood && ctx.preferredMood !== "any" && scoreColorMoodMatch(p, ctx.preferredMood) < 0) {
        return false;
      }
      return true;
    });
    const basePool = filtered.length > 0 ? filtered : rawBodyAnchors;

    // Partition available anchors by the 7 named allure lanes + after_hours_remix
    const lanePools = new Map<Exclude<SpicyFocusLane, "all">, ItemStyleProfile[]>();
    const namedLanes: readonly Exclude<AllureArchetypeTag, "" | "accent_allure">[] = [
      "bikini_resort",
      "dark_succubus",
      "maid_coquette",
      "rebel_biker",
      "wild_huntress",
      "silk_oriental",
      "celestial_muse",
    ];
    for (const lane of namedLanes) {
      const hits = basePool.filter((p) => p.allureTag === lane);
      if (hits.length > 0) lanePools.set(lane, hits);
    }

    // After-Hours Remix lane: highest-skin / sleekest form-fitting Tops blended cross-set!
    const remixTops = basePool.filter(
      (p) =>
        p.slot === "costume_top" &&
        (p.bulkTier === 0 || p.skinPct >= 18 || p.spiceScore >= 72 || p.allureTag !== "")
    );
    if (remixTops.length >= 2) {
      lanePools.set("after_hours_remix", remixTops);
    }

    const availableLanes = SPICY_CORE_LANES.filter((l) => (lanePools.get(l)?.length ?? 0) > 0);
    const recentLanes = ctx.recentSpicyLanes ?? [];

    let laneOrder: Exclude<SpicyFocusLane, "all">[];
    if (ctx.spicyLane && ctx.spicyLane !== "all" && lanePools.has(ctx.spicyLane)) {
      laneOrder = [ctx.spicyLane, ...availableLanes.filter((l) => l !== ctx.spicyLane)];
    } else if (availableLanes.length > 0) {
      laneOrder = [...availableLanes].sort((a, b) => {
        const idxA = recentLanes.lastIndexOf(a);
        const idxB = recentLanes.lastIndexOf(b);
        const ageA = idxA === -1 ? -100 : idxA;
        const ageB = idxB === -1 ? -100 : idxB;
        if (ageA !== ageB) return ageA - ageB;
        return rng() - 0.5;
      });
    } else {
      laneOrder = ["after_hours_remix"];
    }

    let bestFallback: StyledLookPlan | null = null;

    for (const chosenLane of laneOrder.slice(0, 4)) {
      const isRemix = chosenLane === "after_hours_remix";
      const laneAnchorPool =
        lanePools.get(chosenLane) ??
        basePool.filter((p) => p.spiceScore >= 65 || p.bulkTier === 0 || p.skinPct >= 18);
      const effectivePool = laneAnchorPool.length > 0 ? laneAnchorPool : basePool;

      const ranked = [...effectivePool].sort((a, b) => {
        const rank = (p: ItemStyleProfile) =>
          p.spiceScore * (scorching ? 1.85 : 1.7) +
          p.skinPct * (scorching ? 1.25 : 0.6) +
          p.appealScore * 0.55 +
          (p.bulkTier === 0 ? (scorching ? 24 : 18) : p.bulkTier === 1 ? 6 : -14) +
          (p.allureTag === chosenLane ? 18 : 0) +
          scoreColorMoodMatch(p, ctx.preferredMood) -
          Math.min(64, (ctx.recentItemCounts?.get(p.productId) ?? 0) * 30) +
          rng() * 36;
        return rank(b) - rank(a);
      });

      for (const anchor of ranked.slice(0, 6)) {
        const themeId = ctx.preferredTheme ?? anchor.themes[0] ?? "gothic";
        const register = anchor.register;
        const scheme: ColorHarmonyScheme =
          ctx.preferredMood === "noir_gold"
            ? "royal_contrast"
            : ctx.preferredMood === "pastel"
            ? "pastel_duo"
            : SPICY_LANE_SCHEMES[chosenLane] ??
              (anchor.colorFamily === "obsidian" || anchor.colorFamily === "crimson"
                ? "royal_contrast"
                : anchor.colorFamily === "rose" || anchor.colorFamily === "ivory"
                ? "pastel_duo"
                : "analogous");

        const seedPieces: ItemStyleProfile[] = [anchor];
        const keepRatio = scorching ? 0.38 : 0.48;
        const keepMatchingBottom =
          !isRemix && anchor.slot === "costume_top" && Boolean(anchor.seriesKey) && rng() < keepRatio;
        if (keepMatchingBottom) {
          const svPeers = pool.bySeriesVariant.get(`${anchor.seriesKey}|${anchor.variantKey}`) ?? [];
          const matchBottom = svPeers.find((p) => p.slot === "costume_bottom");
          if (matchBottom) seedPieces.push(matchBottom);
        }

        const targetSlots: EquipSlotId[] =
          anchor.slot === "costume_suit"
            ? ["costume_hair", "costume_weapon", "back_acc", "head_acc"]
            : [
                "costume_bottom",
                "costume_shoes",
                "costume_gloves",
                "costume_hair",
                "costume_weapon",
                "back_acc",
                "head_acc",
              ];

        const effectiveAllureLane = isRemix
          ? anchor.allureTag || "wild_huntress"
          : chosenLane;

        const assembled = optimizeOutfitWithBeamSearch({
          pool,
          seedPieces,
          targetSlots,
          scheme,
          targetTheme: themeId,
          targetRegister: register,
          rng,
          beamWidth: 4,
          expandPerBeam: 4,
          forceCrossSet: isRemix || (!keepMatchingBottom && basePool.length >= 8),
          preferAnimatedOrFxSlots: FX_PREF_SLOTS,
          optionalSlotMinScore: 84, // Editorial restraint + zero forced filler accessories!
          recentItemCounts: ctx.recentItemCounts,
          preferredMood: ctx.preferredMood,
          spicyMode: true,
          spicyHeat: heat,
          targetAllureLane: effectiveAllureLane,
        });

        const colorFam = resolvePrimaryColorFamily(assembled, anchor.colorFamily);
        const laneTitle = SPICY_LANE_TITLES[chosenLane] ?? "Allure Edit";
        const rawBase = cleanSeriesTitle(anchor.item.spec.name);
        const lookTitle =
          rawBase.length >= 4 && !isRemix && keepMatchingBottom
            ? `${rawBase} · ${laneTitle}`
            : `${COLOR_FAMILY_LABELS[colorFam]} ${laneTitle}`;
        const heatBadge = scorching ? "🔥" : "🌶️";
        const plan = finalizeLookPlan(
          this,
          assembled,
          scheme,
          themeId,
          register,
          colorFam,
          lookTitle,
          `${heatBadge} ${laneTitle} · ${HARMONY_SCHEME_LABELS[scheme]}`,
          0,
          true,
          chosenLane,
          heat
        );

        if (!ctx.recentSignatures.has(plan.lookSignature)) {
          if (plan.score.chromaticBudgetOk && plan.score.totalScore >= 78 && plan.score.spiceAvg >= 60) {
            return plan;
          }
          if (
            !bestFallback ||
            plan.score.spiceAvg + (plan.score.skinAvg ?? 0) * 0.4 + plan.score.totalScore >
              bestFallback.score.spiceAvg + (bestFallback.score.skinAvg ?? 0) * 0.4 + bestFallback.score.totalScore
          ) {
            bestFallback = plan;
          }
        }
      }
    }
    return bestFallback;
  }
}

/** Convenience export for unit testing theme/register cohesion directly. */
export { scoreThemePair };

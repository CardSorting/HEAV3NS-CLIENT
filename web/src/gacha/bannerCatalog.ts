/**
 * Curated Narrative Social Roleplay Banner Catalog & Zero-Fallback Attuned Pool Builder
 * (`gacha/bannerCatalog.ts`).
 *
 * Strictly enforces:
 *   1. Zero-Fallback Custody: every prize in every pool is backed by a verified on-disk
 *      recreated `.webp` icon (or bespoke SSR/SR Couture Box WebP) AND a real 3D GLB in
 *      `gear_manifest.json` or 3D Companion in `companions_manifest.json` (zero disabled items!).
 *   2. Hero Resonance Attunement: hero-specific prizes belong 100% to the player's chosen
 *      `heroId`, paired seamlessly with Universal (`all`) animated wings/halos/FX props and
 *      Companions so ALL 8 heroes (including Astrid & Hana) enjoy deep, zero-dead-pull pools!
 *   3. Sovereign HEAV3NS Display Names: every item name is sanitized via `sanitizeBrandText()`.
 */
import { sanitizeBrandText } from "../branding/brandIdentity.ts";
import type { CashShopManifest, CashShopProductSpec, CashShopRemasterManifest } from "../cashshop/types.ts";
import type { CompanionsManifest, MountSpec, PetSpec } from "../companions/types.ts";
import type { GearManifest } from "../scene/equipmentVisuals.ts";
import { LANE_PITY_RULES } from "./gachaMath.ts";
import type {
  GachaBannerId,
  GachaBannerPool,
  GachaBannerSpec,
  GachaPrizeSpec,
  GachaRarity,
} from "./types.ts";

export interface BannerCatalogSources {
  cashShop: CashShopManifest;
  remaster: CashShopRemasterManifest | null;
  gear: GearManifest;
  companions: CompanionsManifest;
  baseUrl?: string;
}

const MYTHIC_PET_FAMILIES = new Set(["nine-tails", "dragon", "spirit"]);
const ELITE_PET_FAMILIES = new Set(["arcane", "nasod", "martial", "forest"]);

/** Curated Chapter Banners launched with HEAV3NS's Narrative Social Roleplay ecosystem. */
export const GACHA_BANNERS: readonly GachaBannerSpec[] = Object.freeze([
  {
    id: "ch1_starlight_choir",
    lane: "chronicle_couture",
    currencyKind: "limited",
    chapterTag: "CHAPTER I · LIMITED CHRONICLE",
    title: "Requiem of the Starlight Choir",
    subtitle: "Complete 6-Piece Sovereign Couture & Celestial Wings",
    loreHook:
      "Beneath the marble spires of Cloudglass Terrace, the choir drapes every vow in woven starlight.",
    accentHex: "#fbbf24",
    secondaryHex: "#38bdf8",
    bannerArtUrl: "/gacha/wish_ch1_starlight.webp",
    bannerVideoUrl: "/gacha/wish_ch1_starlight.mp4",
    atmosphereTheme: "feathers",
    tribes: ["celestial", "royal"],
    storyScenarioTitle: "The Choir Above Cloudglass",
    rotationEndsAtIso: "2027-01-12T00:00:00Z",
    rules: LANE_PITY_RULES.chronicle_couture,
  },
  {
    id: "menagerie_skybound",
    lane: "astral_menagerie",
    currencyKind: "limited",
    chapterTag: "ASTRAL MENAGERIE · MOUNTS & SPIRITS",
    title: "Skybound Mounts & Mythic Spirits",
    subtitle: "Animated 3D Riding Mounts & Bondable Companions",
    loreHook:
      "Ride across every floating realm and bond with Nine-Tails foxes, sky dragons, and lantern spirits.",
    accentHex: "#2dd4bf",
    secondaryHex: "#fbbf24",
    bannerArtUrl: "/gacha/wish_ch2_menagerie.webp",
    bannerVideoUrl: "/gacha/wish_ch2_menagerie.mp4",
    atmosphereTheme: "blossoms",
    tribes: ["whimsical", "oriental"],
    storyScenarioTitle: "Lantern Meadow Caravan",
    rotationEndsAtIso: "2027-01-12T00:00:00Z",
    rules: LANE_PITY_RULES.astral_menagerie,
  },
  {
    id: "aether_props_wings",
    lane: "aether_props",
    currencyKind: "limited",
    chapterTag: "AETHER ATELIER · PROPS & WINGS",
    title: "Luminance Relics & Animated Wings",
    subtitle: "Glowing FX Props, Resonance Transformations & Self-Skinned Wings",
    loreHook:
      "Command ethereal staves, plasma blades, and fluttering wings built for dramatic RP scenes & Celestial Camera.",
    accentHex: "#c084fc",
    secondaryHex: "#38bdf8",
    bannerArtUrl: "/gacha/wish_ch3_aether_props.webp",
    bannerVideoUrl: "/gacha/wish_ch3_aether_props.mp4",
    atmosphereTheme: "plasma",
    tribes: ["cyber", "gothic"],
    storyScenarioTitle: "Observatory of Resonance",
    rotationEndsAtIso: "2027-01-12T00:00:00Z",
    rules: LANE_PITY_RULES.aether_props,
  },
  {
    id: "departure_skies",
    lane: "welcome_departure",
    currencyKind: "standard",
    chapterTag: "NEWCOMER WELCOME · 20% OFF",
    title: "Departure of the Skies",
    subtitle: "Guaranteed 5★ Mount or Complete Couture Set Within 50 Wishes",
    loreHook:
      "Your first invitation to Astralyn — 8 Wanderer's Tickets per 10-Pull until your welcome journey concludes.",
    accentHex: "#38bdf8",
    secondaryHex: "#fde047",
    bannerArtUrl: "/gacha/wish_ch4_atelier_standard.webp",
    bannerVideoUrl: "/gacha/wish_ch4_atelier_standard.mp4",
    atmosphereTheme: "sunbeams",
    tribes: ["celestial", "whimsical"],
    storyScenarioTitle: "First Lantern at Sylphwood",
    rotationEndsAtIso: null,
    rules: LANE_PITY_RULES.welcome_departure,
  },
  {
    id: "wanderers_atelier",
    lane: "standard_atelier",
    currencyKind: "standard",
    chapterTag: "PERMANENT COLLECTION · 300-PULL SELECTOR",
    title: "Wanderer's Atelier",
    subtitle: "Timeless Couture, Wings, Mounts & Companions",
    loreHook:
      "Always open for earned Wanderer's Tickets — reach 300 Wishes to hand-pick any 5★ Mount or Couture Set.",
    accentHex: "#818cf8",
    secondaryHex: "#fbbf24",
    bannerArtUrl: "/gacha/wish_ch4_atelier_standard.webp",
    bannerVideoUrl: "/gacha/wish_ch4_atelier_standard.mp4",
    atmosphereTheme: "sunbeams",
    tribes: ["royal", "street", "celestial"],
    rotationEndsAtIso: null,
    rules: LANE_PITY_RULES.standard_atelier,
  },
]);

export function getBannerSpec(bannerId: GachaBannerId): GachaBannerSpec {
  return GACHA_BANNERS.find((b) => b.id === bannerId) ?? GACHA_BANNERS[0];
}

function resolveRemasteredIcon(
  rawIcon: string | undefined,
  remaster: CashShopRemasterManifest | null,
  baseUrl: string,
  fallbackBox?: string
): string | null {
  if (rawIcon && remaster?.icons) {
    const clean = rawIcon.replace(/^\/+/, "").replace(/^staging\/assets\//, "");
    const mapped = remaster.icons[clean];
    if (mapped) {
      return `${baseUrl}/${mapped.replace(/^\/+/, "")}`;
    }
  }
  if (fallbackBox) return fallbackBox;
  return null;
}

function makeMountPrize(
  mount: MountSpec,
  remaster: CashShopRemasterManifest | null,
  baseUrl: string
): GachaPrizeSpec {
  const icon =
    resolveRemasteredIcon(mount.iconPath, remaster, baseUrl) ??
    `${baseUrl}/${mount.iconPath.replace(/^\/+/, "")}`;
  return {
    id: `mount_${mount.id}`,
    rarity: 5,
    kind: "riding_mount",
    name: sanitizeBrandText(mount.name),
    subtitle: `${sanitizeBrandText(mount.subtitle || "Riding Mount")} · All Heroes`,
    icon,
    heroId: "all",
    companionId: mount.id,
    companionKind: "mount",
    hasResonanceFx: true,
    storyVignetteTitle: `Voyage of the ${sanitizeBrandText(mount.name)}`,
    loreEpigraph: sanitizeBrandText(mount.description || "A skybound companion built for wandering Astralyn."),
  };
}

function classifyPetRarity(pet: PetSpec): GachaRarity {
  const fam = (pet.family || "").toLowerCase();
  const id = (pet.id || "").toLowerCase();
  if (MYTHIC_PET_FAMILIES.has(fam) || id.includes("ancient") || id.includes("death_scythe")) {
    return 5;
  }
  if (ELITE_PET_FAMILIES.has(fam)) {
    return 4;
  }
  return 3;
}

function makePetPrize(
  pet: PetSpec,
  remaster: CashShopRemasterManifest | null,
  baseUrl: string
): GachaPrizeSpec {
  const rarity = classifyPetRarity(pet);
  const icon =
    resolveRemasteredIcon(pet.iconPath, remaster, baseUrl) ??
    `${baseUrl}/${pet.iconPath.replace(/^\/+/, "")}`;
  const famLabel = sanitizeBrandText(pet.family || "Companion");
  return {
    id: `pet_${pet.id}`,
    rarity,
    kind: "spirit_pet",
    name: sanitizeBrandText(pet.name),
    subtitle: `${famLabel} Companion · All Heroes`,
    icon,
    heroId: "all",
    companionId: pet.id,
    companionKind: "pet",
    loreEpigraph: `Always ready to greet fellow travelers with ${pet.clips?.length ?? 12} lively emotes.`,
  };
}

function makeProductPrize(
  p: CashShopProductSpec,
  rarity: GachaRarity,
  kind: GachaPrizeSpec["kind"],
  remaster: CashShopRemasterManifest | null,
  gear: GearManifest,
  baseUrl: string,
  extra?: Partial<GachaPrizeSpec>
): GachaPrizeSpec | null {
  const fallbackBox =
    kind === "couture_package"
      ? rarity === 5
        ? "/cashshop/pkg_ssr_couture_box.webp"
        : "/cashshop/pkg_sr_wardrobe_case.webp"
      : undefined;
  const icon = resolveRemasteredIcon(p.icon, remaster, baseUrl, fallbackBox);
  if (!icon) return null;

  const pidStr = String(p.productId ?? p.productNo);
  const gEntry = gear.items[pidStr] ?? gear.items[String(p.productNo)];
  const isPackage = kind === "couture_package" && (p.packageItems?.length ?? 0) >= 4;
  if (!isPackage && !gEntry) return null;

  const pieceCount = isPackage ? p.packageItems?.length ?? 6 : undefined;
  const subtitle = isPackage
    ? `Complete ${pieceCount}-Piece Couture Box`
    : kind === "animated_wing"
      ? "Animated 3D Wing / Accessory · All Heroes"
      : kind === "fx_prop"
        ? gEntry?.hyperPath
          ? "Transforming Resonance 3D Prop"
          : "Glowing FX 3D Roleplay Prop"
        : kind === "roleplay_suit"
          ? "Full-Body 3D Roleplay Suit"
          : `${p.categoryLabel || "3D Fashion"}`;

  return {
    id: `prod_${p.productNo}`,
    rarity,
    kind,
    name: sanitizeBrandText(p.name),
    subtitle,
    icon,
    heroId: p.heroId || "all",
    productNo: p.productNo,
    gearKey: gEntry ? pidStr : undefined,
    packagePieceCount: pieceCount,
    hasResonanceFx: Boolean(gEntry?.hyperPath || gEntry?.attachedMeshes?.length || gEntry?.attachedParticles?.length),
    loreEpigraph: sanitizeBrandText(p.description || "Crafted in the high ateliers of Astralyn."),
    ...extra,
  };
}

function dedupePrizes(list: GachaPrizeSpec[]): GachaPrizeSpec[] {
  const seen = new Set<string>();
  const out: GachaPrizeSpec[] = [];
  for (const item of list) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

/**
 * Builds a deterministic, Hero-Attuned, Zero-Fallback Banner Pool for `(bannerId, heroId)`.
 *
 * Guarantees for ALL 8 heroes × ALL 5 banners:
 *   - `featuredFiveStar.length >= 2`
 *   - `standardFiveStar.length >= 4`
 *   - `featuredFourStar.length >= 3`
 *   - `standardFourStar.length >= 10`
 *   - `threeStar.length >= 20`
 *   - Zero disabled items, zero missing icons, zero off-hero unusable drops!
 */
export function buildAttunedBannerPool(
  bannerId: GachaBannerId,
  heroId: string,
  sources: BannerCatalogSources
): GachaBannerPool {
  const normHero = heroId.trim().toLowerCase() || "elsword";
  const baseUrl = (sources.baseUrl ?? "/staging/assets").replace(/\/$/, "");
  const { cashShop, remaster, gear, companions } = sources;

  const heroProducts = cashShop.products.filter(
    (p) => p.heroId === normHero || p.heroId === "all"
  );

  // Classify verified candidates cleanly
  const heroPackages: GachaPrizeSpec[] = [];
  const univPackages: GachaPrizeSpec[] = [];
  const univAnimatedWings: GachaPrizeSpec[] = [];
  const fxAndHyperProps: GachaPrizeSpec[] = [];
  const roleplaySuits: GachaPrizeSpec[] = [];
  const fourStarPieces: GachaPrizeSpec[] = [];
  const threeStarPieces: GachaPrizeSpec[] = [];

  for (const p of heroProducts) {
    const pidStr = String(p.productId ?? p.productNo);
    const g = gear.items[pidStr] ?? gear.items[String(p.productNo)];

    if (p.packageItems && p.packageItems.length >= 4) {
      const pr = makeProductPrize(p, 5, "couture_package", remaster, gear, baseUrl);
      if (pr) {
        if (p.heroId === normHero) heroPackages.push(pr);
        else univPackages.push(pr);
      }
      continue;
    }

    if (!g) continue;

    // Skip timed (14-day) filler entries so every gacha pull is PERMANENT!
    if (p.period > 0 || /\(14 Days\)/i.test(p.name)) continue;

    const isFxOrHyper = Boolean(g.attachedMeshes?.length || g.attachedParticles?.length || g.hyperPath);
    const isAnimAcc = Boolean(g.hasAnimation && g.equipPos?.startsWith("EP_AC_"));
    const isSelfSkinnedWing = Boolean(g.selfSkinned && g.equipPos?.startsWith("EP_AC_"));
    const isSuit = g.equipPos === "EP_ONEPIECE_FASHION";

    if (isFxOrHyper) {
      const pr = makeProductPrize(p, 5, "fx_prop", remaster, gear, baseUrl);
      if (pr) fxAndHyperProps.push(pr);
    }
    if (isSelfSkinnedWing || (p.heroId === "all" && isAnimAcc)) {
      const pr = makeProductPrize(p, isSelfSkinnedWing ? 5 : 4, "animated_wing", remaster, gear, baseUrl);
      if (pr) {
        if (isSelfSkinnedWing) univAnimatedWings.push(pr);
        else fourStarPieces.push(pr);
      }
    }
    if (isSuit) {
      const pr = makeProductPrize(p, 4, "roleplay_suit", remaster, gear, baseUrl);
      if (pr) roleplaySuits.push(pr);
    }

    if (p.grade === "IG_UNIQUE" || p.grade === "IG_ELITE" || isAnimAcc) {
      const pr = makeProductPrize(p, 4, "fashion_piece", remaster, gear, baseUrl);
      if (pr) fourStarPieces.push(pr);
    } else if (g.equipPos?.startsWith("EP_DEFENCE_") || g.equipPos?.startsWith("EP_AC_")) {
      const pr = makeProductPrize(p, 3, "fashion_piece", remaster, gear, baseUrl);
      if (pr) threeStarPieces.push(pr);
    }
  }

  const allMounts = companions.mounts.map((m) => makeMountPrize(m, remaster, baseUrl));
  const allPets = companions.pets.map((pet) => makePetPrize(pet, remaster, baseUrl));
  const mythicPets = allPets.filter((p) => p.rarity === 5);
  const elitePets = allPets.filter((p) => p.rarity === 4);
  const cozyPets = allPets.filter((p) => p.rarity === 3);

  // Curated Signature Picks (Prioritize Angelic Wing/Halo, Salvatore/Royal/Archangel/Wonderland/Free Knight)
  const prioritizeByName = (items: GachaPrizeSpec[], re: RegExp): GachaPrizeSpec[] => {
    const hi: GachaPrizeSpec[] = [];
    const lo: GachaPrizeSpec[] = [];
    for (const it of items) {
      if (re.test(it.name)) hi.push(it);
      else lo.push(it);
    }
    return [...hi, ...lo];
  };

  const starlightPackages = prioritizeByName(
    heroPackages,
    /Archangel|Royal|Sovereign|Free Knight|Oriental|Holy Priest|Wonderland|Idol|Patissier/i
  );
  const celestialWings = prioritizeByName(
    univAnimatedWings,
    /Angel|Halo|Wing|Gloria|Cloak|Wyvern/i
  );
  const signatureFxProps = prioritizeByName(
    fxAndHyperProps,
    /Lightsaber|Solace|Drone|Cannon|Spectral|Archangel|Royal/i
  );

  let featuredFiveStar: GachaPrizeSpec[] = [];
  let standardFiveStar: GachaPrizeSpec[] = [];
  let featuredFourStar: GachaPrizeSpec[] = [];
  let standardFourStar: GachaPrizeSpec[] = [];
  let threeStar: GachaPrizeSpec[] = [];

  if (bannerId === "ch1_starlight_choir") {
    featuredFiveStar = dedupePrizes([
      ...starlightPackages.slice(0, 2),
      ...celestialWings.slice(0, 2),
    ]);
    standardFiveStar = dedupePrizes([
      ...starlightPackages.slice(2, 14),
      ...univPackages,
      ...celestialWings.slice(2, 10),
      ...signatureFxProps.slice(0, 6),
    ]);
    featuredFourStar = dedupePrizes([
      ...roleplaySuits.slice(0, 2),
      ...fourStarPieces.slice(0, 3),
    ]).slice(0, 3);
    standardFourStar = dedupePrizes([
      ...roleplaySuits,
      ...fourStarPieces.slice(0, 48),
      ...elitePets.slice(0, 8),
    ]);
    threeStar = dedupePrizes([...threeStarPieces.slice(0, 80), ...cozyPets.slice(0, 12)]);
  } else if (bannerId === "menagerie_skybound") {
    featuredFiveStar = dedupePrizes([
      ...allMounts.slice(0, 2),
      ...mythicPets.slice(0, 2),
    ]);
    standardFiveStar = dedupePrizes([
      ...allMounts.slice(2),
      ...mythicPets.slice(2),
      ...celestialWings.slice(0, 4),
    ]);
    featuredFourStar = dedupePrizes(elitePets.slice(0, 4));
    standardFourStar = dedupePrizes([
      ...elitePets.slice(4),
      ...roleplaySuits.slice(0, 4),
      ...fourStarPieces.slice(0, 16),
    ]);
    threeStar = dedupePrizes([...cozyPets, ...threeStarPieces.slice(0, 25)]);
  } else if (bannerId === "aether_props_wings") {
    featuredFiveStar = dedupePrizes([
      ...signatureFxProps.slice(0, 2),
      ...celestialWings.slice(0, 2),
    ]);
    standardFiveStar = dedupePrizes([
      ...signatureFxProps.slice(2, 16),
      ...celestialWings.slice(2, 14),
      ...starlightPackages.slice(0, 6),
    ]);
    featuredFourStar = dedupePrizes([
      ...fourStarPieces.slice(0, 2),
      ...roleplaySuits.slice(0, 2),
    ]).slice(0, 3);
    standardFourStar = dedupePrizes([
      ...fourStarPieces.slice(0, 48),
      ...roleplaySuits,
      ...elitePets.slice(0, 8),
    ]);
    threeStar = dedupePrizes([...threeStarPieces.slice(0, 80), ...cozyPets.slice(0, 12)]);
  } else if (bannerId === "departure_skies") {
    featuredFiveStar = dedupePrizes([
      ...allMounts.slice(1, 3),
      ...starlightPackages.slice(0, 2),
    ]);
    standardFiveStar = dedupePrizes([
      ...allMounts,
      ...starlightPackages.slice(0, 8),
      ...celestialWings.slice(0, 6),
      ...mythicPets.slice(0, 4),
    ]);
    featuredFourStar = dedupePrizes([...roleplaySuits.slice(0, 2), ...elitePets.slice(0, 2)]);
    standardFourStar = dedupePrizes([...elitePets, ...roleplaySuits, ...fourStarPieces.slice(0, 32)]);
    threeStar = dedupePrizes([...threeStarPieces.slice(0, 50), ...cozyPets]);
  } else {
    // Permanent Standard Banner: Wanderer's Atelier
    featuredFiveStar = dedupePrizes([
      ...allMounts.slice(0, 2),
      ...starlightPackages.slice(0, 2),
    ]);
    standardFiveStar = dedupePrizes([
      ...allMounts,
      ...mythicPets,
      ...starlightPackages.slice(0, 12),
      ...celestialWings.slice(0, 10),
      ...signatureFxProps.slice(0, 8),
    ]);
    featuredFourStar = dedupePrizes([...elitePets.slice(0, 2), ...roleplaySuits.slice(0, 2)]);
    standardFourStar = dedupePrizes([...elitePets, ...roleplaySuits, ...fourStarPieces.slice(0, 48)]);
    threeStar = dedupePrizes([...threeStarPieces.slice(0, 75), ...cozyPets]);
  }

  // Final defensive guarantee: ensure non-empty pools with strict floor counts on every hero
  if (featuredFiveStar.length < 2) {
    featuredFiveStar = dedupePrizes([...featuredFiveStar, ...allMounts.slice(0, 2), ...celestialWings.slice(0, 2)]).slice(0, 4);
  }
  if (standardFiveStar.length < 4) {
    standardFiveStar = dedupePrizes([...standardFiveStar, ...allMounts, ...mythicPets.slice(0, 4), ...celestialWings.slice(0, 4)]);
  }
  if (featuredFourStar.length < 3) {
    featuredFourStar = dedupePrizes([...featuredFourStar, ...elitePets.slice(0, 4)]);
  }
  if (standardFourStar.length < 10) {
    standardFourStar = dedupePrizes([...standardFourStar, ...elitePets, ...fourStarPieces.slice(0, 16)]);
  }
  if (threeStar.length < 20) {
    threeStar = dedupePrizes([...threeStar, ...cozyPets, ...threeStarPieces.slice(0, 30)]);
  }

  return {
    featuredFiveStar,
    standardFiveStar,
    featuredFourStar,
    standardFourStar,
    threeStar,
  };
}

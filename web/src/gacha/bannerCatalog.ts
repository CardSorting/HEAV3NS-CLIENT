/**
 * Curated Banner Registry & Factory Facade (`gacha/bannerCatalog.ts`).
 *
 * Exposes the 5 cleanly separated Narrative RP Banners:
 *   1. `ib_starlight_choir` — Ice Burner Banner (Super Rare = IB Weapons, Hair, Wings, Crowns & Accessories; IB Rare = IB Body Pieces)
 *   2. `companion_pets`     — Dedicated Pets Banner (Super Rare = Animated 3D Pets ONLY)
 *   3. `companion_mounts`   — Dedicated Mounts Banner (Super Rare = Animated 3D Riding Mounts ONLY)
 *   4. `departure_skies`    — Newcomer Welcome 20%-Off Banner (50 Pulls Max)
 *   5. `wanderers_atelier`  — Permanent Standard Banner (300-Pull Grand Selector)
 *
 * Delegates all item classification and pool assembly to `GachaBannerPoolFactory`.
 */
import {
  createDefaultBannerPoolFactory,
  type BannerCatalogSources,
} from "./factories/bannerPoolFactory.ts";
import { LANE_PITY_RULES } from "./gachaMath.ts";
import type { GachaBannerId, GachaBannerPool, GachaBannerSpec } from "./types.ts";

export type { BannerCatalogSources };

export const GACHA_BANNERS: readonly GachaBannerSpec[] = Object.freeze([
  {
    id: "ib_starlight_choir",
    lane: "ice_burner",
    currencyKind: "limited",
    chapterTag: "ICE BURNER · LIMITED CHRONICLE",
    title: "Requiem of the Starlight Choir",
    subtitle: "Super Rare IB Weapons, Wings, Crowns & Hair · IB Rare Body Pieces",
    loreHook:
      "Unseal sovereign Ice Burner weapons, wings, crowns, and hairpieces from the starlight spires of Astralyn.",
    accentHex: "#fbbf24",
    secondaryHex: "#38bdf8",
    bannerArtUrl: "/gacha/wish_ch1_starlight.webp",
    bannerVideoUrl: "/gacha/wish_ch1_starlight.mp4",
    atmosphereTheme: "feathers",
    superRareLabel: "IB Weapons, Wings, Crowns & Hair",
    tribes: ["celestial", "royal"],
    storyScenarioTitle: "The Choir Above Cloudglass",
    rotationEndsAtIso: "2027-01-12T00:00:00Z",
    rules: LANE_PITY_RULES.ice_burner,
  },
  {
    id: "companion_pets",
    lane: "companion_pets",
    currencyKind: "limited",
    chapterTag: "DEDICATED PETS BANNER · SUPER RARE",
    title: "Astral Menagerie: Spirit Pets",
    subtitle: "Super Rare Animated 3D Pets (Nine-Tails, Dragons & Companions)",
    loreHook:
      "Adopt bondable 3D spirit companions with full animated radial emote halos — strictly Pets, zero mounts.",
    accentHex: "#2dd4bf",
    secondaryHex: "#fbbf24",
    bannerArtUrl: "/gacha/wish_ch2_menagerie.webp",
    bannerVideoUrl: "/gacha/wish_ch2_menagerie.mp4",
    atmosphereTheme: "blossoms",
    superRareLabel: "Animated 3D Pets",
    tribes: ["whimsical", "oriental"],
    storyScenarioTitle: "Lantern Meadow Caravan",
    rotationEndsAtIso: "2027-01-12T00:00:00Z",
    rules: LANE_PITY_RULES.companion_pets,
  },
  {
    id: "companion_mounts",
    lane: "companion_mounts",
    currencyKind: "limited",
    chapterTag: "DEDICATED MOUNTS BANNER · SUPER RARE",
    title: "Skybound Riding Mounts",
    subtitle: "Super Rare Animated 3D Riding Mounts (Chariot, Hameling & More)",
    loreHook:
      "Glide across every Astralyn town & sanctuary aboard animated 3D mounts — strictly Mounts, zero pets.",
    accentHex: "#c084fc",
    secondaryHex: "#38bdf8",
    bannerArtUrl: "/gacha/wish_ch3_aether_props.webp",
    bannerVideoUrl: "/gacha/wish_ch3_aether_props.mp4",
    atmosphereTheme: "plasma",
    superRareLabel: "Animated 3D Mounts",
    tribes: ["cyber", "royal"],
    storyScenarioTitle: "Observatory of Resonance",
    rotationEndsAtIso: "2027-01-12T00:00:00Z",
    rules: LANE_PITY_RULES.companion_mounts,
  },
  {
    id: "departure_skies",
    lane: "welcome_departure",
    currencyKind: "standard",
    chapterTag: "NEWCOMER WELCOME · 20% OFF",
    title: "Departure of the Skies",
    subtitle: "Guaranteed Super Rare IB Weapon or Accessory Within 50 Wishes",
    loreHook:
      "8 Wanderer's Tickets per 10-Pull until your 50-wish welcome chronicle concludes.",
    accentHex: "#38bdf8",
    secondaryHex: "#fde047",
    bannerArtUrl: "/gacha/wish_ch4_atelier_standard.webp",
    bannerVideoUrl: "/gacha/wish_ch4_atelier_standard.mp4",
    atmosphereTheme: "sunbeams",
    superRareLabel: "IB Weapons, Wings, Crowns & Hair",
    tribes: ["celestial", "whimsical"],
    storyScenarioTitle: "First Lantern at Sylphwood",
    rotationEndsAtIso: null,
    rules: LANE_PITY_RULES.welcome_departure,
  },
  {
    id: "wanderers_atelier",
    lane: "standard_atelier",
    currencyKind: "standard",
    chapterTag: "PERMANENT STANDARD · 300-PULL SELECTOR",
    title: "Wanderer's Atelier",
    subtitle: "Timeless Ice Burner Weapons, Wings, Crowns & Boutique Costumes",
    loreHook:
      "Always open for earned Wanderer's Tickets — reach 300 Wishes to hand-pick any Super Rare IB weapon or relic.",
    accentHex: "#818cf8",
    secondaryHex: "#fbbf24",
    bannerArtUrl: "/gacha/wish_ch4_atelier_standard.webp",
    bannerVideoUrl: "/gacha/wish_ch4_atelier_standard.mp4",
    atmosphereTheme: "sunbeams",
    superRareLabel: "IB Weapons, Wings, Crowns & Hair",
    tribes: ["royal", "street", "celestial"],
    rotationEndsAtIso: null,
    rules: LANE_PITY_RULES.standard_atelier,
  },
]);

const DEFAULT_POOL_FACTORY = createDefaultBannerPoolFactory();

export function getBannerSpec(bannerId: GachaBannerId): GachaBannerSpec {
  return GACHA_BANNERS.find((b) => b.id === bannerId) ?? GACHA_BANNERS[0];
}

export function buildAttunedBannerPool(
  bannerId: GachaBannerId,
  heroId: string,
  sources: BannerCatalogSources
): GachaBannerPool {
  return DEFAULT_POOL_FACTORY.buildPool(bannerId, heroId, sources);
}

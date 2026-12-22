/**
 * Custom Celestial Astral Profile Card State (`profileCardState.ts`).
 *
 * Gives every HEAV3NS player a collectible, personalized social card showcasing
 * their chosen painted banner, frame rarity tier, original HEAV3NS title crest,
 * custom mood/bio, active hero portrait, favorite companion, and saved Lookbook code.
 */

export type ProfileCardTier = "r" | "sr" | "ssr";

export interface ProfileBannerSpec {
  id: string;
  label: string;
  url: string;
  tier: ProfileCardTier;
}

export const PROFILE_BANNERS: readonly ProfileBannerSpec[] = Object.freeze([
  { id: "celestial_sanctum", label: "Celestial Sanctum", url: "/splash/splash-keyart-sky.webp", tier: "ssr" },
  { id: "starlight_gate", label: "Starlight Gate", url: "/splash/splash-keyart-portal.webp", tier: "ssr" },
  { id: "couture_runway", label: "Atelier Runway", url: "/cashshop/spotlight_couture.webp", tier: "sr" },
  { id: "companion_meadow", label: "Companion Haven", url: "/cashshop/spotlight_companions.webp", tier: "sr" },
  { id: "world_atlas", label: "Astralyn Atlas", url: "/worlds/world-atlas-bg.webp", tier: "r" },
  { id: "aurora_vault", label: "Aurora Vault", url: "/sky/sky_aurora.webp", tier: "ssr" },
  { id: "golden_horizon", label: "Golden Horizon", url: "/sky/sky_golden.webp", tier: "sr" },
  { id: "starlight_sky", label: "Midnight Starlight", url: "/sky/sky_starlight.webp", tier: "r" },
]);

export const PROFILE_TITLES: readonly string[] = Object.freeze([
  "Starlight Traveler",
  "Atelier Curator",
  "Chronicle Keeper",
  "Dawnbreaker",
  "Skyward Voyager",
  "Sanctuary Host",
  "Lunar Architect",
  "Celestial Icon",
]);

export const PROFILE_MOOD_TAGS: readonly string[] = Object.freeze([
  "✨ Styling",
  "🎭 Roleplaying",
  "🌄 Exploring",
  "📸 Photo Mode",
  "☕ Chilling",
  "🎵 Listening",
]);

export interface ProfileCardData {
  displayName: string;
  titleCrest: string;
  bio: string;
  moodTag: string;
  bannerId: string;
  frameTier: ProfileCardTier;
  pinnedLookCode: string;
  favoriteCompanionName: string;
}

const STORAGE_KEY = "heav3ns_profile_card_v1";

const DEFAULT_CARD: ProfileCardData = {
  displayName: "Vanguard",
  titleCrest: "Starlight Traveler",
  bio: "Exploring the floating sanctums and curating celestial looks.",
  moodTag: "✨ Styling",
  bannerId: "celestial_sanctum",
  frameTier: "ssr",
  pinnedLookCode: "",
  favoriteCompanionName: "",
};

export class ProfileCardState {
  private data: ProfileCardData = { ...DEFAULT_CARD };

  constructor(load = true) {
    if (load) this.hydrate();
  }

  public getData(): ProfileCardData {
    return { ...this.data };
  }

  public getBannerSpec(): ProfileBannerSpec {
    return PROFILE_BANNERS.find((b) => b.id === this.data.bannerId) ?? PROFILE_BANNERS[0];
  }

  public update(patch: Partial<ProfileCardData>): ProfileCardData {
    if (typeof patch.displayName === "string") {
      const clean = patch.displayName.replace(/[\r\n\t]+/g, " ").trim().slice(0, 24);
      if (clean) this.data.displayName = clean;
    }
    if (typeof patch.titleCrest === "string" && PROFILE_TITLES.includes(patch.titleCrest)) {
      this.data.titleCrest = patch.titleCrest;
    }
    if (typeof patch.bio === "string") {
      this.data.bio = patch.bio.replace(/[\r\n\t]+/g, " ").trim().slice(0, 120);
    }
    if (typeof patch.moodTag === "string" && PROFILE_MOOD_TAGS.includes(patch.moodTag)) {
      this.data.moodTag = patch.moodTag;
    }
    if (typeof patch.bannerId === "string" && PROFILE_BANNERS.some((b) => b.id === patch.bannerId)) {
      this.data.bannerId = patch.bannerId;
    }
    if (patch.frameTier && (patch.frameTier === "r" || patch.frameTier === "sr" || patch.frameTier === "ssr")) {
      this.data.frameTier = patch.frameTier;
    }
    if (typeof patch.pinnedLookCode === "string") {
      this.data.pinnedLookCode = patch.pinnedLookCode.trim().slice(0, 420);
    }
    if (typeof patch.favoriteCompanionName === "string") {
      this.data.favoriteCompanionName = patch.favoriteCompanionName.trim().slice(0, 40);
    }
    this.persist();
    return this.getData();
  }

  private hydrate(): void {
    if (typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<ProfileCardData>;
      this.update(parsed);
    } catch {
      // Ignore corrupt prefs
    }
  }

  private persist(): void {
    if (typeof localStorage === "undefined") return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore quota errors
    }
  }
}

/**
 * Pure-logic state container for the World Travel Atlas & Catalog
 * (8 Towns, 7 Rest Areas, Velder Ship to Hamel, and Guild Hall) with
 * focus inspection, persistent favorites, recent warps, and keyboard traversal.
 */
import type {
  WorldCategory,
  WorldCategoryFilter,
  WorldsManifest,
  WorldStageEntry,
} from "./types.ts";
import { ELRIOS_WORLD_CHAIN } from "./worldGraph.ts";

const FAVORITES_STORAGE_KEY = "heav3ns_world_favorites_v1";
const MAX_RECENT_WORLDS = 4;

const REMOVED_DUPLICATE_SLUGS = new Set<string>(["feita_rest"]);

export class WorldCatalogState {
  private manifest: WorldsManifest | null = null;
  private readonly bySlug = new Map<string, WorldStageEntry>();
  private readonly byWorldId = new Map<number, WorldStageEntry>();
  private activeSlug = "ruben_village";
  private focusedSlug = "ruben_village";
  private categoryFilter: WorldCategoryFilter = "all";
  private favoritesOnly = false;
  private travelingSlug: string | null = null;
  private readonly favorites = new Set<string>();
  private recentSlugs: string[] = [];

  constructor(persistFavorites = true) {
    if (persistFavorites) {
      this.hydrateFavorites();
    }
  }

  public loadManifest(manifest: WorldsManifest): void {
    const filteredWorlds = manifest.worlds.filter((w) => !REMOVED_DUPLICATE_SLUGS.has(w.slug));
    this.manifest = {
      ...manifest,
      worlds: filteredWorlds,
      world_count: filteredWorlds.length,
      town_count: filteredWorlds.filter((w) => w.category === "town").length,
      rest_area_count: filteredWorlds.filter((w) => w.category === "rest_area").length,
      field_count: filteredWorlds.filter((w) => w.category === "field").length,
      guild_hall_count: filteredWorlds.filter((w) => w.category === "guild_hall").length,
    };
    this.bySlug.clear();
    this.byWorldId.clear();
    for (const w of filteredWorlds) {
      this.bySlug.set(w.slug, w);
      this.byWorldId.set(w.world_id, w);
    }
    if (!this.bySlug.has(this.activeSlug) && filteredWorlds.length > 0) {
      this.activeSlug = filteredWorlds[0].slug;
    }
    if (!this.bySlug.has(this.focusedSlug)) {
      this.focusedSlug = this.activeSlug;
    }
    // Prune any persisted favorite slugs not in the live manifest
    for (const slug of Array.from(this.favorites)) {
      if (!this.bySlug.has(slug)) {
        this.favorites.delete(slug);
      }
    }
    this.recentSlugs = this.recentSlugs.filter((s) => this.bySlug.has(s));
  }

  public getManifest(): WorldsManifest | null {
    return this.manifest;
  }

  public getWorlds(): WorldStageEntry[] {
    return this.manifest?.worlds ?? [];
  }

  public getWorldBySlug(slug: string): WorldStageEntry | undefined {
    return this.bySlug.get(slug);
  }

  public getWorldById(worldId: number): WorldStageEntry | undefined {
    return this.byWorldId.get(worldId);
  }

  public getActiveSlug(): string {
    return this.activeSlug;
  }

  public getActiveWorld(): WorldStageEntry | undefined {
    return this.bySlug.get(this.activeSlug);
  }

  public setActiveSlug(slug: string): void {
    if (this.bySlug.has(slug) || slug === "ruben_village") {
      this.activeSlug = slug;
      this.focusedSlug = slug;
      this.recordRecent(slug);
    }
  }

  public getFocusedSlug(): string {
    return this.focusedSlug;
  }

  public getFocusedWorld(): WorldStageEntry | undefined {
    return this.bySlug.get(this.focusedSlug) ?? this.getActiveWorld();
  }

  public setFocusedSlug(slug: string): void {
    if (this.bySlug.has(slug)) {
      this.focusedSlug = slug;
    }
  }

  /** Steps focused waypoint West (-1) or East (+1) along the continental route. */
  public stepFocusedAlongChain(delta: -1 | 1): WorldStageEntry | undefined {
    const idx = ELRIOS_WORLD_CHAIN.indexOf(this.focusedSlug);
    if (idx < 0) {
      const fallback = delta > 0 ? ELRIOS_WORLD_CHAIN[0] : ELRIOS_WORLD_CHAIN[ELRIOS_WORLD_CHAIN.length - 1];
      this.setFocusedSlug(fallback);
      return this.getFocusedWorld();
    }
    const nextIdx = Math.max(0, Math.min(ELRIOS_WORLD_CHAIN.length - 1, idx + delta));
    const nextSlug = ELRIOS_WORLD_CHAIN[nextIdx];
    this.setFocusedSlug(nextSlug);
    return this.getFocusedWorld();
  }

  public getCategoryFilter(): WorldCategoryFilter {
    return this.categoryFilter;
  }

  public setCategoryFilter(filter: WorldCategoryFilter): void {
    this.categoryFilter = filter;
    this.favoritesOnly = false;
  }

  public isFavoritesOnly(): boolean {
    return this.favoritesOnly;
  }

  public setFavoritesOnly(enabled: boolean): void {
    this.favoritesOnly = enabled;
    if (enabled) {
      this.categoryFilter = "all";
    }
  }

  public isFavorite(slug: string): boolean {
    return this.favorites.has(slug);
  }

  public toggleFavorite(slug: string): boolean {
    if (this.manifest && !this.bySlug.has(slug)) return false;
    let nowFav = false;
    if (this.favorites.has(slug)) {
      this.favorites.delete(slug);
    } else {
      this.favorites.add(slug);
      nowFav = true;
    }
    this.persistFavorites();
    return nowFav;
  }

  public getFavoriteSlugs(): string[] {
    return Array.from(this.favorites);
  }

  public getFavoriteCount(): number {
    return this.favorites.size;
  }

  public recordRecent(slug: string): void {
    if (!slug) return;
    this.recentSlugs = [slug, ...this.recentSlugs.filter((s) => s !== slug)].slice(
      0,
      MAX_RECENT_WORLDS
    );
  }

  public getRecentSlugs(): readonly string[] {
    return this.recentSlugs;
  }

  public getTravelingSlug(): string | null {
    return this.travelingSlug;
  }

  public setTravelingSlug(slug: string | null): void {
    this.travelingSlug = slug;
  }

  public getFilteredWorlds(): WorldStageEntry[] {
    const all = this.getWorlds();
    if (this.favoritesOnly) {
      return all.filter((w) => this.favorites.has(w.slug));
    }
    if (this.categoryFilter === "all") return all;
    return all.filter((w) => w.category === this.categoryFilter);
  }

  public getCounts(): { all: number; town: number; rest_area: number; field: number; guild_hall: number } {
    const all = this.getWorlds();
    return {
      all: all.length,
      town: all.filter((w) => w.category === "town").length,
      rest_area: all.filter((w) => w.category === "rest_area").length,
      field: all.filter((w) => w.category === "field").length,
      guild_hall: all.filter((w) => w.category === "guild_hall").length,
    };
  }

  public static formatCategoryLabel(category: WorldCategory): string {
    switch (category) {
      case "town":
        return "Town";
      case "rest_area":
        return "Rest Area";
      case "field":
        return "Field";
      case "guild_hall":
        return "Sanctuary";
    }
  }

  private hydrateFavorites(): void {
    try {
      if (typeof localStorage === "undefined") return;
      const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (typeof entry === "string" && entry.length > 0 && entry.length < 64) {
            this.favorites.add(entry);
          }
        }
      }
    } catch {
      // Ignore corrupt storage or sandboxed privacy restrictions
    }
  }

  private persistFavorites(): void {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(Array.from(this.favorites)));
    } catch {
      // Ignore quota / privacy errors
    }
  }
}

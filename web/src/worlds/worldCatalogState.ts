/**
 * Pure-logic state container for the restored Elsword World Catalog
 * (8 Towns, 7 Rest Areas, and the Velder Ship to Hamel).
 */
import type {
  WorldCategory,
  WorldCategoryFilter,
  WorldsManifest,
  WorldStageEntry,
} from "./types";

export class WorldCatalogState {
  private manifest: WorldsManifest | null = null;
  private readonly bySlug = new Map<string, WorldStageEntry>();
  private readonly byWorldId = new Map<number, WorldStageEntry>();
  private activeSlug = "ruben_village";
  private categoryFilter: WorldCategoryFilter = "all";
  private travelingSlug: string | null = null;

  public loadManifest(manifest: WorldsManifest): void {
    this.manifest = manifest;
    this.bySlug.clear();
    this.byWorldId.clear();
    for (const w of manifest.worlds) {
      this.bySlug.set(w.slug, w);
      this.byWorldId.set(w.world_id, w);
    }
    if (!this.bySlug.has(this.activeSlug) && manifest.worlds.length > 0) {
      this.activeSlug = manifest.worlds[0].slug;
    }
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
    }
  }

  public getCategoryFilter(): WorldCategoryFilter {
    return this.categoryFilter;
  }

  public setCategoryFilter(filter: WorldCategoryFilter): void {
    this.categoryFilter = filter;
  }

  public getTravelingSlug(): string | null {
    return this.travelingSlug;
  }

  public setTravelingSlug(slug: string | null): void {
    this.travelingSlug = slug;
  }

  public getFilteredWorlds(): WorldStageEntry[] {
    const all = this.getWorlds();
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
        return "Guild Hall";
    }
  }
}

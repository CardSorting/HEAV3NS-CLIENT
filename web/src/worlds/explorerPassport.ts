/**
 * Astralyn Explorer Passport & Realm Stamp Book (`explorerPassport.ts`).
 *
 * Tracks which of the 17 HEAV3NS realms a player has visited (persisted in
 * `localStorage` under `heav3ns_passport_v1`), surfacing live `X / 17`
 * exploration progress and painted postcard stamps inside the Astral Card (`J`).
 */
import { WORLD_DISPLAY_IDENTITY } from "../branding/brandIdentity.ts";

const STORAGE_KEY = "heav3ns_passport_v1";

export const ALL_PASSPORT_REALM_SLUGS: readonly string[] = Object.freeze(
  Object.keys(WORLD_DISPLAY_IDENTITY)
);

export class ExplorerPassport {
  private readonly visited = new Set<string>();

  constructor(load = true) {
    if (load) this.hydrate();
  }

  public stampZone(slug: string): boolean {
    const norm = String(slug || "").toLowerCase().trim();
    if (!WORLD_DISPLAY_IDENTITY[norm]) return false;
    if (this.visited.has(norm)) return false;
    this.visited.add(norm);
    this.persist();
    return true;
  }

  public hasVisited(slug: string): boolean {
    return this.visited.has(String(slug || "").toLowerCase().trim());
  }

  public getVisitedSlugs(): string[] {
    return Array.from(this.visited);
  }

  public getSummary(): { visited: number; total: number; pct: number } {
    const total = ALL_PASSPORT_REALM_SLUGS.length;
    const visited = ALL_PASSPORT_REALM_SLUGS.filter((s) => this.visited.has(s)).length;
    return {
      visited,
      total,
      pct: total > 0 ? Math.round((visited / total) * 100) : 0,
    };
  }

  private hydrate(): void {
    if (typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const arr = JSON.parse(raw) as unknown;
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (typeof item === "string" && WORLD_DISPLAY_IDENTITY[item]) {
            this.visited.add(item);
          }
        }
      }
    } catch {
      // Ignore corrupt passport
    }
  }

  private persist(): void {
    if (typeof localStorage === "undefined") return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(this.visited)));
    } catch {
      // Ignore quota errors
    }
  }
}

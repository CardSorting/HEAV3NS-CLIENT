/**
 * World Travel & Map Selector Controller (`WorldMapController`).
 *
 * Presents all restored Elsword Towns (8), Rest Areas (7), and the Velder Ship to Hamel (1)
 * backed by `staging/assets/worlds_manifest.json`, with authentic KOG minimap previews,
 * category tabs, and instant WebGL2 stage hot-swapping.
 */
import { WorldCatalogState } from "../worlds/worldCatalogState";
import { ELRIOS_WORLD_CHAIN, getAdjacentWorldSlugs } from "../worlds/worldGraph";
import type {
  WorldCategoryFilter,
  WorldsManifest,
  WorldStageEntry,
} from "../worlds/types";

export interface WorldMapCallbacks {
  onTravel: (world: WorldStageEntry) => Promise<void>;
  onLog: (msg: string) => void;
  onClose?: () => void;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class WorldMapController {
  public readonly state = new WorldCatalogState();
  private readonly mount: HTMLElement;
  private readonly cb: WorldMapCallbacks;
  private readonly assetBase: string;
  private loadPromise: Promise<WorldsManifest | null> | null = null;
  private loadError: string | null = null;

  constructor(mount: HTMLElement, cb: WorldMapCallbacks, assetBase = "/staging/assets") {
    this.mount = mount;
    this.cb = cb;
    this.assetBase = assetBase;
    this.mount.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const retryBtn = target.closest<HTMLButtonElement>("[data-world-retry]");
      if (retryBtn) {
        this.loadError = null;
        this.loadPromise = null;
        this.render();
        void this.ensureLoaded();
        return;
      }
      const tabBtn = target.closest<HTMLButtonElement>("[data-world-tab]");
      if (tabBtn?.dataset.worldTab) {
        this.state.setCategoryFilter(tabBtn.dataset.worldTab as WorldCategoryFilter);
        this.render();
        return;
      }
      const travelBtn = target.closest<HTMLButtonElement>("[data-travel-slug]");
      if (travelBtn?.dataset.travelSlug) {
        void this.travelToSlug(travelBtn.dataset.travelSlug);
      }
    });
    this.render();
  }

  public async ensureLoaded(): Promise<WorldsManifest | null> {
    if (this.state.getManifest()) return this.state.getManifest();
    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        try {
          const resp = await fetch(`${this.assetBase}/worlds_manifest.json`);
          if (!resp.ok) {
            this.loadError = `Failed to load worlds_manifest.json (${resp.status})`;
            this.loadPromise = null;
            this.cb.onLog(`[WORLD] ${this.loadError}`);
            this.render();
            return null;
          }
          const manifest = (await resp.json()) as WorldsManifest;
          this.state.loadManifest(manifest);
          this.loadError = null;
          this.render();
          return manifest;
        } catch (err) {
          this.loadError = err instanceof Error ? err.message : String(err);
          this.loadPromise = null;
          this.cb.onLog(`[WORLD] Failed to load worlds catalog: ${this.loadError}`);
          this.render();
          return null;
        }
      })();
    }
    return this.loadPromise;
  }

  public getManifest(): WorldsManifest | null {
    return this.state.getManifest();
  }

  public setActiveSlug(slug: string): void {
    this.state.setActiveSlug(slug);
    this.render();
  }

  public async travelToSlug(slug: string): Promise<void> {
    await this.ensureLoaded();
    const world = this.state.getWorldBySlug(slug);
    if (!world) {
      this.cb.onLog(`[WORLD] Unknown destination '${slug}'.`);
      return;
    }
    if (this.state.getTravelingSlug()) return;
    if (this.state.getActiveSlug() === world.slug) {
      this.cb.onClose?.();
      return;
    }
    this.state.setTravelingSlug(world.slug);
    this.render();
    try {
      await this.cb.onTravel(world);
      this.state.setActiveSlug(world.slug);
      this.cb.onClose?.();
    } catch (err) {
      this.cb.onLog(
        `[WORLD] Travel to ${world.name} failed: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      this.state.setTravelingSlug(null);
      this.render();
    }
  }

  public render(): void {
    const manifest = this.state.getManifest();
    if (!manifest) {
      this.mount.innerHTML = `<div class="wm-empty">${
        this.loadError
          ? `${escapeHtml(this.loadError)}<div style="margin-top:10px;"><button type="button" class="wm-travel-btn" data-world-retry="1" style="padding:0 14px;">Retry</button></div>`
          : "Loading Towns, Rest Areas & Velder Ship to Hamel..."
      }</div>`;
      return;
    }

    const counts = this.state.getCounts();
    const activeFilter = this.state.getCategoryFilter();
    const activeSlug = this.state.getActiveSlug();
    const travelingSlug = this.state.getTravelingSlug();
    const worlds = this.state.getFilteredWorlds();

    const tabs: Array<{ id: WorldCategoryFilter; label: string; count: number }> = [
      { id: "all", label: "All Worlds", count: counts.all },
      { id: "town", label: "Towns", count: counts.town },
      { id: "rest_area", label: "Rest Areas", count: counts.rest_area },
      { id: "field", label: "Hamel Ship", count: counts.field },
      { id: "guild_hall", label: "Guild Hall", count: counts.guild_hall },
    ];

    const tabsHtml = tabs
      .map(
        (t) =>
          `<button type="button" class="wm-tab${activeFilter === t.id ? " active" : ""}" data-world-tab="${t.id}">
            ${escapeHtml(t.label)} <span class="wm-tab-count">${t.count}</span>
          </button>`
      )
      .join("");

    const cardsHtml = worlds
      .map((w) => {
        const isCurrent = w.slug === activeSlug;
        const isTraveling = w.slug === travelingSlug;
        const catLabel = WorldCatalogState.formatCategoryLabel(w.category);
        const sizeMb = (w.glb_bytes / (1024 * 1024)).toFixed(1);
        const btnLabel = isTraveling ? "Traveling..." : isCurrent ? "Current" : "Travel";
        return `<article class="wm-card${isCurrent ? " is-current" : ""}${isTraveling ? " is-traveling" : ""}">
          <div class="wm-thumb-wrap">
            <img class="wm-thumb" src="${escapeHtml(`${this.assetBase}/${w.minimap_path}`)}" alt="${escapeHtml(w.name)}" loading="lazy" decoding="async" />
            <span class="wm-cat-badge wm-cat-${escapeHtml(w.category)}">${escapeHtml(catLabel)}</span>
            <span class="wm-region-badge">${escapeHtml(w.region)}</span>
          </div>
          <div class="wm-card-body">
            <div class="wm-card-title">${escapeHtml(w.name)}</div>
            <div class="wm-card-meta">${w.metrics.width_m.toFixed(0)}m · ${w.metrics.segment_count} rails · ${sizeMb} MB</div>
            <button type="button" class="wm-travel-btn${isCurrent ? " is-current" : ""}" data-travel-slug="${escapeHtml(w.slug)}" ${isTraveling ? "disabled" : ""}>
              ${btnLabel}
            </button>
          </div>
        </article>`;
      })
      .join("");

    const activeWorld = this.state.getActiveWorld();
    const adj = getAdjacentWorldSlugs(activeSlug);
    const westWorld = adj.west ? this.state.getWorldBySlug(adj.west) : undefined;
    const eastWorld = adj.east ? this.state.getWorldBySlug(adj.east) : undefined;

    const transitNodesHtml = ELRIOS_WORLD_CHAIN.map((slug, idx) => {
      const w = this.state.getWorldBySlug(slug);
      if (!w) return "";
      const isCur = slug === activeSlug;
      const isAdj = slug === adj.west || slug === adj.east;
      const connector =
        idx < ELRIOS_WORLD_CHAIN.length - 1
          ? `<span class="wm-transit-link${isCur || slug === adj.west ? " is-near" : ""}" aria-hidden="true"></span>`
          : "";
      return `<button
        type="button"
        class="wm-transit-node wm-tn-${escapeHtml(w.category)}${isCur ? " is-current" : ""}${isAdj ? " is-adjacent" : ""}"
        data-travel-slug="${escapeHtml(w.slug)}"
        title="${escapeHtml(`${w.name} (${w.region})`)}">
        <span class="wm-tn-dot"></span>
        <span class="wm-tn-lbl">${escapeHtml(w.short_name)}</span>
      </button>${connector}`;
    }).join("");

    const routeRibbonHtml = activeWorld
      ? `<div class="wm-route-ribbon" aria-label="Connected Elrios Route">
          <button type="button" class="wm-route-btn" ${westWorld ? `data-travel-slug="${escapeHtml(westWorld.slug)}"` : "disabled"}>
            ◀ ${westWorld ? escapeHtml(westWorld.short_name) : "West Edge"}
          </button>
          <span class="wm-route-here">● ${escapeHtml(activeWorld.name)}</span>
          <button type="button" class="wm-route-btn" ${eastWorld ? `data-travel-slug="${escapeHtml(eastWorld.slug)}"` : "disabled"}>
            ${eastWorld ? escapeHtml(eastWorld.short_name) : "East Edge"} ▶
          </button>
        </div>
        <div class="wm-transit-strip" role="navigation" aria-label="Continental Elrios Transit Chain">${transitNodesHtml}</div>`
      : "";

    this.mount.innerHTML = `
      ${routeRibbonHtml}
      <div class="wm-toolbar">
        <div class="wm-tabs" role="tablist" aria-label="World Categories">${tabsHtml}</div>
        <div class="wm-summary">${counts.town} Towns · ${counts.rest_area} Rest Areas · ${counts.field} Ship Field</div>
      </div>
      <div class="wm-grid">${cardsHtml}</div>
    `;
  }
}

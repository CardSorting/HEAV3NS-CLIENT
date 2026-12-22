/**
 * Modern Anime Gacha World Travel Atlas Controller (`WorldMapController`).
 *
 * Powers `#win-worlds` (hotkey `N`) with flagship anime-RPG cartography UX
 * (inspired by Genshin Impact / Honkai: Star Rail / Wuthering Waves):
 *   - Full-bleed illustrated continental Atlas with curved Bezier leyline routes
 *     and large (`64–78px`) visual Waypoint Medallions showing each zone's art.
 *   - Minimal text discipline: zero technical telemetry, zero paragraphs,
 *     icon-first `>= 48px` filter pills & large 1-tap/2-tap targets.
 *   - Dual view paradigm: Spatial Interactive Atlas ↔ Large-Tile Visual Gallery.
 *   - Right-hand floating Destination Inspector with panoramic art, `★` favorite
 *     pinning, adjacent West/East quick-hop buttons, and a `52px` Teleport CTA.
 *   - Hardened resilience: scroll-preserving incremental sync, 2D kinetic pan with
 *     drag-vs-tap click suppression, 12s fetch timeout + clean retry, inline error
 *     recovery toast, full keyboard navigation, and leak-free `dispose()`.
 */
import {
  ATLAS_CANVAS_HEIGHT,
  ATLAS_CANVAS_WIDTH,
  buildAtlasRoutePaths,
  computeAtlasCenterScroll,
  formatWorldDisplayName,
  getAtlasPlacement,
  getCategoryIcon,
} from "../worlds/worldAtlasLayout";
import { getWorldDisplayIdentity, getWorldDisplayName } from "../branding/brandIdentity";
import { WorldCatalogState } from "../worlds/worldCatalogState";
import { getAdjacentWorldSlugs } from "../worlds/worldGraph";
import type {
  WorldCategoryFilter,
  WorldsManifest,
  WorldStageEntry,
} from "../worlds/types";
import { DRAG_THRESHOLD_PX, bindDragScroll } from "./touchDragScroll";

export interface WorldMapCallbacks {
  onTravel: (world: WorldStageEntry) => Promise<void>;
  onLog: (msg: string) => void;
  onClose?: () => void;
}

export type WorldMapViewMode = "atlas" | "gallery";

const ATLAS_ZOOM_STEPS = [0.85, 1.0, 1.25, 1.5] as const;
const FETCH_TIMEOUT_MS = 12_000;

function worldLabel(world: Pick<WorldStageEntry, "slug" | "name" | "short_name">): string {
  return getWorldDisplayName(world.slug, formatWorldDisplayName(world));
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
  private toastMessage: string | null = null;
  private toastIsError = false;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  private viewMode: WorldMapViewMode = "atlas";
  private zoomIndex = 1; // 1.0x default
  private atlasPanCleanup: (() => void) | null = null;
  private galleryDragCleanup: (() => void) | null = null;
  private lastTappedPinSlug: string | null = null;
  private lastTappedPinAt = 0;
  private suppressClickUntil = 0;
  private centeredOnFirstManifest = false;

  private readonly onClickBound: (e: MouseEvent) => void;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;

  constructor(mount: HTMLElement, cb: WorldMapCallbacks, assetBase = "/staging/assets") {
    this.mount = mount;
    this.cb = cb;
    this.assetBase = assetBase;

    this.onClickBound = (e: MouseEvent) => this.handleMountClick(e);
    this.onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);

    this.mount.addEventListener("click", this.onClickBound);
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this.onKeyDownBound);
    }
    this.render();
  }

  public async ensureLoaded(): Promise<WorldsManifest | null> {
    if (this.state.getManifest()) return this.state.getManifest();
    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = ac ? setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS) : null;
        try {
          const resp = await fetch(`${this.assetBase}/worlds_manifest.json`, {
            signal: ac?.signal,
          });
          if (!resp.ok) {
            this.loadError = "Unable to load the World Map right now.";
            this.loadPromise = null;
            this.cb.onLog(`[WORLD] Failed to load worlds_manifest.json (${resp.status})`);
            this.render();
            return null;
          }
          const manifest = (await resp.json()) as WorldsManifest;
          this.state.loadManifest(manifest);
          this.loadError = null;
          this.render();
          if (!this.centeredOnFirstManifest) {
            this.centeredOnFirstManifest = true;
            this.centerAtlasOnSlug(this.state.getActiveSlug(), false);
          }
          return manifest;
        } catch (err) {
          this.loadError = "Unable to load the World Map right now.";
          this.loadPromise = null;
          this.cb.onLog(
            `[WORLD] Failed to load worlds catalog: ${err instanceof Error ? err.message : String(err)}`
          );
          this.render();
          return null;
        } finally {
          if (timer !== null) clearTimeout(timer);
        }
      })();
    }
    return this.loadPromise;
  }

  public getManifest(): WorldsManifest | null {
    return this.state.getManifest();
  }

  public getViewMode(): WorldMapViewMode {
    return this.viewMode;
  }

  public setViewMode(mode: WorldMapViewMode): void {
    if (this.viewMode === mode) return;
    this.viewMode = mode;
    this.render();
    if (mode === "atlas") {
      this.centerAtlasOnSlug(this.state.getFocusedSlug(), false);
    }
  }

  public getZoom(): number {
    return ATLAS_ZOOM_STEPS[this.zoomIndex] ?? 1.0;
  }

  public setActiveSlug(slug: string): void {
    this.state.setActiveSlug(slug);
    this.render();
  }

  /** Called when `#win-worlds` opens so the Atlas focuses & centers on the current location. */
  public onOpen(): void {
    if (!this.state.getManifest()) {
      this.render();
      return;
    }
    this.state.setFocusedSlug(this.state.getActiveSlug());
    this.syncInteractiveDomOrRender();
    if (this.viewMode === "atlas") {
      this.centerAtlasOnSlug(this.state.getActiveSlug(), false);
    }
  }

  public focusSlug(slug: string, centerMap = true): void {
    if (!this.state.getWorldBySlug(slug)) return;
    this.state.setFocusedSlug(slug);
    this.syncInteractiveDomOrRender();
    if (centerMap && this.viewMode === "atlas") {
      this.centerAtlasOnSlug(slug, true);
    }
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
    this.clearToast();
    this.state.setFocusedSlug(world.slug);
    this.state.setTravelingSlug(world.slug);
    this.syncInteractiveDomOrRender();
    try {
      await this.cb.onTravel(world);
      this.state.setActiveSlug(world.slug);
      this.cb.onClose?.();
    } catch (err) {
      const displayName = worldLabel(world);
      this.showToast(`Could not travel to ${displayName}. Tap to retry.`, true);
      this.cb.onLog(
        `[WORLD] Travel to ${displayName} failed: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      this.state.setTravelingSlug(null);
      this.syncInteractiveDomOrRender();
    }
  }

  public dispose(): void {
    this.mount.removeEventListener("click", this.onClickBound);
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", this.onKeyDownBound);
    }
    this.teardownScrollBindings();
    this.clearToastTimer();
  }

  private isWindowVisible(): boolean {
    const win = this.mount.closest<HTMLElement>(".el-window");
    return Boolean(win?.classList.contains("open"));
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (!this.isWindowVisible() || !this.state.getManifest()) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if (e.key === "ArrowLeft") {
      e.preventDefault();
      const next = this.state.stepFocusedAlongChain(-1);
      if (next) this.focusSlug(next.slug, true);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = this.state.stepFocusedAlongChain(1);
      if (next) this.focusSlug(next.slug, true);
    } else if (e.key === "Home") {
      e.preventDefault();
      this.focusSlug(this.state.getActiveSlug(), true);
    } else if (e.key === "Enter") {
      const focused = this.state.getFocusedWorld();
      if (focused && focused.slug !== this.state.getActiveSlug()) {
        e.preventDefault();
        void this.travelToSlug(focused.slug);
      }
    }
  }

  private handleMountClick(e: MouseEvent): void {
    if (performance.now() < this.suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (target.closest("[data-world-close]")) {
      this.cb.onClose?.();
      return;
    }
    if (target.closest("[data-world-retry]")) {
      this.loadError = null;
      this.loadPromise = null;
      this.render();
      void this.ensureLoaded();
      return;
    }
    if (target.closest("[data-world-locate]")) {
      const active = this.state.getActiveSlug();
      this.state.setCategoryFilter("all");
      this.state.setFocusedSlug(active);
      this.render();
      this.centerAtlasOnSlug(active, true);
      return;
    }
    const viewBtn = target.closest<HTMLButtonElement>("[data-world-view]");
    if (viewBtn?.dataset.worldView) {
      this.setViewMode(viewBtn.dataset.worldView === "gallery" ? "gallery" : "atlas");
      return;
    }
    const zoomBtn = target.closest<HTMLButtonElement>("[data-world-zoom]");
    if (zoomBtn?.dataset.worldZoom) {
      this.adjustZoom(zoomBtn.dataset.worldZoom === "in" ? 1 : -1);
      return;
    }
    const favBtn = target.closest<HTMLButtonElement>("[data-world-fav]");
    if (favBtn?.dataset.worldFav) {
      e.stopPropagation();
      const slug = favBtn.dataset.worldFav;
      const nowFav = this.state.toggleFavorite(slug);
      const w = this.state.getWorldBySlug(slug);
      if (w) {
        this.showToast(
          nowFav
            ? `★ Pinned ${worldLabel(w)}`
            : `Removed ${worldLabel(w)}`,
          false
        );
      }
      this.syncInteractiveDomOrRender();
      return;
    }
    const tabBtn = target.closest<HTMLButtonElement>("[data-world-tab]");
    if (tabBtn?.dataset.worldTab) {
      const tab = tabBtn.dataset.worldTab;
      if (tab === "favorites") {
        this.state.setFavoritesOnly(!this.state.isFavoritesOnly());
      } else {
        this.state.setCategoryFilter(tab as WorldCategoryFilter);
      }
      const filtered = this.state.getFilteredWorlds();
      if (
        filtered.length > 0 &&
        !filtered.some((w) => w.slug === this.state.getFocusedSlug())
      ) {
        this.state.setFocusedSlug(filtered[0].slug);
        this.syncInteractiveDomOrRender();
        if (this.viewMode === "atlas") {
          this.centerAtlasOnSlug(filtered[0].slug, true);
        }
      } else {
        this.syncInteractiveDomOrRender();
      }
      return;
    }
    const focusBtn = target.closest<HTMLButtonElement>("[data-focus-slug]");
    if (focusBtn?.dataset.focusSlug) {
      const slug = focusBtn.dataset.focusSlug;
      const now = performance.now();
      const isSecondTap =
        this.state.getFocusedSlug() === slug &&
        this.lastTappedPinSlug === slug &&
        now - this.lastTappedPinAt < 900;
      this.lastTappedPinSlug = slug;
      this.lastTappedPinAt = now;
      if (isSecondTap && slug !== this.state.getActiveSlug()) {
        void this.travelToSlug(slug);
      } else {
        this.focusSlug(slug, true);
      }
      return;
    }
    const travelBtn = target.closest<HTMLButtonElement>("[data-travel-slug]");
    if (travelBtn?.dataset.travelSlug) {
      void this.travelToSlug(travelBtn.dataset.travelSlug);
    }
  }

  private adjustZoom(delta: -1 | 1): void {
    const nextIdx = Math.max(0, Math.min(ATLAS_ZOOM_STEPS.length - 1, this.zoomIndex + delta));
    if (nextIdx === this.zoomIndex) return;
    this.zoomIndex = nextIdx;
    this.applyAtlasZoom();
    this.centerAtlasOnSlug(this.state.getFocusedSlug(), true);
  }

  private applyAtlasZoom(): void {
    const canvas = this.mount.querySelector<HTMLElement>(".wma-atlas-canvas");
    const zoomLbl = this.mount.querySelector<HTMLElement>(".wma-zoom-readout");
    const zoom = this.getZoom();
    if (canvas) {
      canvas.style.setProperty("--atlas-zoom", String(zoom));
    }
    if (zoomLbl) {
      zoomLbl.textContent = `${Math.round(zoom * 100)}%`;
    }
  }

  private centerAtlasOnSlug(slug: string, smooth: boolean): void {
    if (typeof requestAnimationFrame === "undefined") return;
    requestAnimationFrame(() => {
      const vp = this.mount.querySelector<HTMLElement>(".wma-atlas-viewport");
      const canvas = this.mount.querySelector<HTMLElement>(".wma-atlas-canvas");
      if (!vp || !canvas) return;
      const insp = this.mount.querySelector<HTMLElement>(".wma-inspector-host");
      const rightInset = insp ? insp.offsetWidth + 16 : 0;
      const node = getAtlasPlacement(slug);
      const cw = canvas.offsetWidth || ATLAS_CANVAS_WIDTH;
      const ch = canvas.offsetHeight || ATLAS_CANVAS_HEIGHT;
      const target = computeAtlasCenterScroll(
        node.x,
        node.y,
        cw,
        ch,
        vp.clientWidth,
        vp.clientHeight,
        rightInset,
        Math.max(vp.scrollWidth, cw + rightInset)
      );
      if (typeof vp.scrollTo === "function") {
        vp.scrollTo({
          left: target.scrollLeft,
          top: target.scrollTop,
          behavior: smooth ? "smooth" : "auto",
        });
      } else {
        vp.scrollLeft = target.scrollLeft;
        vp.scrollTop = target.scrollTop;
      }
    });
  }

  private showToast(msg: string, isError: boolean): void {
    this.toastMessage = msg;
    this.toastIsError = isError;
    this.clearToastTimer();
    this.syncToastDom();
    this.toastTimer = setTimeout(() => {
      this.toastTimer = null;
      this.toastMessage = null;
      this.toastIsError = false;
      this.syncToastDom();
    }, isError ? 4200 : 2200);
  }

  private clearToast(): void {
    this.clearToastTimer();
    this.toastMessage = null;
    this.toastIsError = false;
    this.syncToastDom();
  }

  private clearToastTimer(): void {
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  }

  private syncToastDom(): void {
    const el = this.mount.querySelector<HTMLElement>(".wma-toast");
    if (!el) return;
    if (this.toastMessage) {
      el.hidden = false;
      el.classList.toggle("is-error", this.toastIsError);
      el.textContent = this.toastMessage;
    } else {
      el.hidden = true;
      el.textContent = "";
    }
  }

  private teardownScrollBindings(): void {
    this.atlasPanCleanup?.();
    this.atlasPanCleanup = null;
    this.galleryDragCleanup?.();
    this.galleryDragCleanup = null;
  }

  /**
   * 2D grab-to-pan for mouse/pen inside the Atlas viewport (native compositor scroll
   * stays 60fps on touchscreens) with strict click suppression after dragging.
   */
  private bindAtlasPan(vp: HTMLElement): () => void {
    let dragging = false;
    let isTouch = false;
    let moved = false;
    let activePtrId: number | null = null;
    let startX = 0;
    let startY = 0;
    let startScrollL = 0;
    let startScrollT = 0;

    const onDown = (e: PointerEvent) => {
      isTouch = e.pointerType === "touch";
      if (!isTouch && e.button !== 0) return;
      dragging = true;
      moved = false;
      activePtrId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startScrollL = vp.scrollLeft;
      startScrollT = vp.scrollTop;
      if (!isTouch) vp.classList.add("is-grabbing");
    };

    const onMove = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== activePtrId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
        moved = true;
      }
      if (moved && !isTouch) {
        vp.scrollLeft = startScrollL - dx;
        vp.scrollTop = startScrollT - dy;
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== activePtrId) return;
      dragging = false;
      activePtrId = null;
      vp.classList.remove("is-grabbing");
      if (moved) {
        this.suppressClickUntil = performance.now() + 180;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        this.adjustZoom(e.deltaY < 0 ? 1 : -1);
      }
    };

    vp.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("pointercancel", onUp, { passive: true });
    vp.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      vp.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      vp.removeEventListener("wheel", onWheel);
    };
  }

  /**
   * Preserves Atlas scroll position when switching focus/favorites/filters in Atlas mode,
   * falling back to full render if the shell isn't mounted yet or in Gallery mode.
   */
  private syncInteractiveDomOrRender(): void {
    const manifest = this.state.getManifest();
    if (!manifest || this.viewMode !== "atlas") {
      this.render();
      return;
    }
    const shell = this.mount.querySelector<HTMLElement>(".wma-shell");
    if (!shell) {
      this.render();
      return;
    }

    const activeSlug = this.state.getActiveSlug();
    const focusedSlug = this.state.getFocusedSlug();
    const travelingSlug = this.state.getTravelingSlug();
    const matchingSlugs = new Set(this.state.getFilteredWorlds().map((w) => w.slug));

    // 1. Update pin classes & favorite badges in-place (zero scroll reset, zero image flicker!)
    shell.querySelectorAll<HTMLButtonElement>(".wma-pin[data-focus-slug]").forEach((pin) => {
      const slug = pin.dataset.focusSlug ?? "";
      const isCur = slug === activeSlug;
      const isFoc = slug === focusedSlug;
      const isFav = this.state.isFavorite(slug);
      const isMatch = matchingSlugs.has(slug);
      pin.classList.toggle("is-current", isCur);
      pin.classList.toggle("is-focused", isFoc);
      pin.classList.toggle("is-favorite", isFav);
      pin.classList.toggle("is-dimmed", !isMatch);
      pin.setAttribute("aria-pressed", String(isFoc));
      const starBadge = pin.querySelector<HTMLElement>(".wma-pin-star");
      if (starBadge) starBadge.hidden = !isFav;
    });

    // 2. Refresh inspector card & filter bar in-place
    const inspHost = shell.querySelector<HTMLElement>(".wma-inspector-host");
    if (inspHost) {
      inspHost.innerHTML = this.renderInspectorHtml(activeSlug, focusedSlug, travelingSlug);
    }
    const filterHost = shell.querySelector<HTMLElement>(".wma-filter-dock");
    if (filterHost) {
      filterHost.innerHTML = this.renderFilterPillsHtml();
    }
    this.syncToastDom();
  }

  private renderFilterPillsHtml(): string {
    const counts = this.state.getCounts();
    const activeFilter = this.state.getCategoryFilter();
    const favOnly = this.state.isFavoritesOnly();
    const favCount = this.state.getFavoriteCount();

    const tabs: Array<{ id: string; icon: string; label: string; count: number; active: boolean }> = [
      { id: "all", icon: "✦", label: "All", count: counts.all, active: !favOnly && activeFilter === "all" },
      { id: "town", icon: "🏰", label: "Towns", count: counts.town, active: !favOnly && activeFilter === "town" },
      { id: "rest_area", icon: "⛺", label: "Rest", count: counts.rest_area, active: !favOnly && activeFilter === "rest_area" },
      { id: "field", icon: "⛵", label: "Galleon", count: counts.field, active: !favOnly && activeFilter === "field" },
      { id: "guild_hall", icon: "🏛️", label: "Sanctuary", count: counts.guild_hall, active: !favOnly && activeFilter === "guild_hall" },
      { id: "favorites", icon: "★", label: "Pins", count: favCount, active: favOnly },
    ];

    return tabs
      .map(
        (t) => `<button
          type="button"
          class="wma-filter-pill${t.active ? " active" : ""}"
          data-world-tab="${escapeHtml(t.id)}"
          aria-pressed="${t.active}"
          title="${escapeHtml(t.label)}">
          <span class="wma-fp-ico" aria-hidden="true">${t.icon}</span>
          <span class="wma-fp-lbl">${escapeHtml(t.label)}</span>
          <span class="wma-fp-cnt">${t.count}</span>
        </button>`
      )
      .join("");
  }

  private renderInspectorHtml(
    activeSlug: string,
    focusedSlug: string,
    travelingSlug: string | null
  ): string {
    const world = this.state.getWorldBySlug(focusedSlug) ?? this.state.getActiveWorld();
    if (!world) return "";

    const placement = getAtlasPlacement(world.slug);
    const displayName = worldLabel(world);
    const catIcon = getCategoryIcon(world.category);
    const catLabel = WorldCatalogState.formatCategoryLabel(world.category);
    const isCurrent = world.slug === activeSlug;
    const isTraveling = world.slug === travelingSlug;
    const isFav = this.state.isFavorite(world.slug);

    const adj = getAdjacentWorldSlugs(world.slug);
    const westWorld = adj.west ? this.state.getWorldBySlug(adj.west) : undefined;
    const eastWorld = adj.east ? this.state.getWorldBySlug(adj.east) : undefined;

    const ctaText = isTraveling ? "⟳ TRAVELING..." : isCurrent ? "✓ CURRENT LOCATION" : "✦ TELEPORT";

    return `<aside class="wma-inspector" style="--wm-accent:${escapeHtml(placement.accent)};" aria-label="Selected Destination">
      <div class="wma-insp-banner">
        <img
          class="wma-insp-art"
          src="${escapeHtml(`${this.assetBase}/${world.minimap_path}`)}"
          alt="${escapeHtml(displayName)}"
          decoding="async"
        />
        <div class="wma-insp-scrim" aria-hidden="true"></div>
        <span class="wma-insp-cat wm-cat-${escapeHtml(world.category)}">
          <span aria-hidden="true">${catIcon}</span> ${escapeHtml(catLabel)}
        </span>
        <button
          type="button"
          class="wma-fav-btn${isFav ? " is-active" : ""}"
          data-world-fav="${escapeHtml(world.slug)}"
          aria-pressed="${isFav}"
          aria-label="${isFav ? "Remove pin" : "Pin favorite"}"
          title="${isFav ? "Unpin favorite" : "Pin favorite"}">
          ${isFav ? "★" : "☆"}
        </button>
        <div class="wma-insp-title-wrap">
          <div class="wma-insp-kicker" style="font-size:10px;font-weight:800;letter-spacing:0.14em;color:var(--wm-accent);margin-bottom:2px;">${escapeHtml(getWorldDisplayIdentity(world.slug)?.regionKicker ?? "")}</div>
          <h2 class="wma-insp-title">${escapeHtml(displayName)}</h2>
        </div>
      </div>

      <div class="wma-insp-actions">
        ${
          westWorld || eastWorld
            ? `<div class="wma-hop-row">
                <button
                  type="button"
                  class="wma-hop-btn"
                  ${westWorld ? `data-focus-slug="${escapeHtml(westWorld.slug)}"` : "disabled"}
                  aria-label="${westWorld ? `West: ${escapeHtml(worldLabel(westWorld))}` : "Western edge"}">
                  <span class="wma-hop-arr" aria-hidden="true">◀</span>
                  <span class="wma-hop-name">${westWorld ? escapeHtml(getAtlasPlacement(westWorld.slug).pinLabel) : "—"}</span>
                </button>
                <button
                  type="button"
                  class="wma-hop-btn"
                  ${eastWorld ? `data-focus-slug="${escapeHtml(eastWorld.slug)}"` : "disabled"}
                  aria-label="${eastWorld ? `East: ${escapeHtml(worldLabel(eastWorld))}` : "Eastern edge"}">
                  <span class="wma-hop-name">${eastWorld ? escapeHtml(getAtlasPlacement(eastWorld.slug).pinLabel) : "—"}</span>
                  <span class="wma-hop-arr" aria-hidden="true">▶</span>
                </button>
              </div>`
            : ""
        }

        <button
          type="button"
          class="wma-teleport-cta${isCurrent ? " is-current" : ""}${isTraveling ? " is-traveling" : ""}"
          data-travel-slug="${escapeHtml(world.slug)}"
          ${isTraveling ? "disabled" : ""}>
          ${ctaText}
        </button>
      </div>
    </aside>`;
  }

  private renderAtlasStageHtml(
    worlds: ReadonlyArray<WorldStageEntry>,
    activeSlug: string,
    focusedSlug: string
  ): string {
    const matchingSlugs = new Set(this.state.getFilteredWorlds().map((w) => w.slug));
    const routes = buildAtlasRoutePaths(activeSlug);

    const routesSvg = routes
      .map(
        (r) =>
          `<path class="wma-route-line wma-route-${r.kind}${r.isAdjacentToActive ? " is-adjacent" : ""}" d="${r.pathD}" />`
      )
      .join("");

    const pinsHtml = worlds
      .map((w) => {
        const p = getAtlasPlacement(w.slug);
        const isCur = w.slug === activeSlug;
        const isFoc = w.slug === focusedSlug;
        const isFav = this.state.isFavorite(w.slug);
        const isMatch = matchingSlugs.has(w.slug);
        const icon = getCategoryIcon(w.category);
        const leftPct = ((p.x / ATLAS_CANVAS_WIDTH) * 100).toFixed(3);
        const topPct = ((p.y / ATLAS_CANVAS_HEIGHT) * 100).toFixed(3);
        const displayName = worldLabel(w);

        return `<button
          type="button"
          class="wma-pin wma-pin-${p.tier} wm-cat-${escapeHtml(w.category)}${isCur ? " is-current" : ""}${isFoc ? " is-focused" : ""}${isFav ? " is-favorite" : ""}${!isMatch ? " is-dimmed" : ""}"
          style="left:${leftPct}%;top:${topPct}%;--pin-accent:${escapeHtml(p.accent)};"
          data-focus-slug="${escapeHtml(w.slug)}"
          aria-pressed="${isFoc}"
          aria-label="${escapeHtml(displayName)}${isCur ? " (Current Location)" : ""}">
          ${isCur ? `<span class="wma-pin-beacon" aria-hidden="true"></span>` : ""}
          <span class="wma-pin-ring" aria-hidden="true">
            <img
              class="wma-pin-thumb"
              src="${escapeHtml(`${this.assetBase}/${w.minimap_path}`)}"
              alt=""
              loading="lazy"
              decoding="async"
            />
          </span>
          <span class="wma-pin-ico" aria-hidden="true">${icon}</span>
          <span class="wma-pin-star" aria-hidden="true"${isFav ? "" : " hidden"}>★</span>
          <span class="wma-pin-label">${escapeHtml(p.pinLabel)}</span>
        </button>`;
      })
      .join("");

    const zoomPct = Math.round(this.getZoom() * 100);

    return `<div class="wma-atlas-viewport" role="region" aria-label="Interactive World Atlas">
        <div class="wma-atlas-stage-pad">
          <div class="wma-atlas-canvas" style="--atlas-zoom:${this.getZoom()};">
            <div class="wma-atlas-art" aria-hidden="true"></div>
            <svg class="wma-routes-svg" viewBox="0 0 ${ATLAS_CANVAS_WIDTH} ${ATLAS_CANVAS_HEIGHT}" preserveAspectRatio="none" aria-hidden="true">
              ${routesSvg}
            </svg>
            <div class="wma-pins-layer">${pinsHtml}</div>
          </div>
        </div>
      </div>
      <div class="wma-zoom-pad" role="group" aria-label="Map Zoom">
        <button type="button" class="wma-zoom-btn" data-world-zoom="out" aria-label="Zoom out">−</button>
        <span class="wma-zoom-readout">${zoomPct}%</span>
        <button type="button" class="wma-zoom-btn" data-world-zoom="in" aria-label="Zoom in">+</button>
      </div>`;
  }

  private renderGalleryStageHtml(
    filteredWorlds: ReadonlyArray<WorldStageEntry>,
    activeSlug: string,
    travelingSlug: string | null
  ): string {
    if (filteredWorlds.length === 0) {
      return `<div class="wma-gallery-viewport">
        <div class="wma-empty-state">
          <div class="wma-empty-ico" aria-hidden="true">★</div>
          <div class="wma-empty-title">No Pinned Destinations</div>
          <button type="button" class="wma-retry-btn" data-world-tab="all">Show All</button>
        </div>
      </div>`;
    }

    const cardsHtml = filteredWorlds
      .map((w) => {
        const p = getAtlasPlacement(w.slug);
        const displayName = worldLabel(w);
        const icon = getCategoryIcon(w.category);
        const isCurrent = w.slug === activeSlug;
        const isTraveling = w.slug === travelingSlug;
        const isFav = this.state.isFavorite(w.slug);

        return `<article class="wma-tile${isCurrent ? " is-current" : ""}${isTraveling ? " is-traveling" : ""}" style="--tile-accent:${escapeHtml(p.accent)};">
          <button
            type="button"
            class="wma-tile-hit"
            data-travel-slug="${escapeHtml(w.slug)}"
            ${isTraveling ? "disabled" : ""}
            aria-label="${escapeHtml(displayName)}${isCurrent ? " (Current Location)" : " — Teleport"}">
            <img
              class="wma-tile-art"
              src="${escapeHtml(`${this.assetBase}/${w.minimap_path}`)}"
              alt=""
              loading="lazy"
              decoding="async"
            />
            <div class="wma-tile-scrim" aria-hidden="true"></div>
            <span class="wma-tile-cat wm-cat-${escapeHtml(w.category)}" aria-hidden="true">${icon}</span>
            ${isCurrent ? `<span class="wma-tile-here">✦ HERE</span>` : ""}
            ${isTraveling ? `<span class="wma-tile-here is-go">⟳ GO</span>` : ""}
            <div class="wma-tile-foot">
              <span class="wma-tile-name">${escapeHtml(displayName)}</span>
            </div>
          </button>
          <button
            type="button"
            class="wma-tile-fav${isFav ? " is-active" : ""}"
            data-world-fav="${escapeHtml(w.slug)}"
            aria-pressed="${isFav}"
            aria-label="${isFav ? "Unpin favorite" : "Pin favorite"}">
            ${isFav ? "★" : "☆"}
          </button>
        </article>`;
      })
      .join("");

    return `<div class="wma-gallery-viewport" role="region" aria-label="Destination Gallery">
      <div class="wma-gallery-grid">${cardsHtml}</div>
    </div>`;
  }

  public render(): void {
    const prevVp = this.mount.querySelector<HTMLElement>(".wma-atlas-viewport");
    const savedScrollL = prevVp?.scrollLeft ?? null;
    const savedScrollT = prevVp?.scrollTop ?? null;

    this.teardownScrollBindings();

    const manifest = this.state.getManifest();
    if (!manifest) {
      this.mount.innerHTML = `<div class="wma-shell is-loading">
        <div class="wma-topbar">
          <div class="wma-topbar-left">
            <span class="wma-brand-pill"><span aria-hidden="true">🗺️</span><span>WORLD MAP</span></span>
          </div>
          <div class="wma-topbar-right">
            <button type="button" class="wma-icon-btn wma-close-btn" data-world-close="1" aria-label="Close World Map">✕</button>
          </div>
        </div>
        <div class="wma-empty-state">
          ${
            this.loadError
              ? `<div class="wma-empty-ico" aria-hidden="true">✦</div>
                 <div class="wma-empty-title">${escapeHtml(this.loadError)}</div>
                 <button type="button" class="wma-retry-btn" data-world-retry="1">↻ Retry</button>`
              : `<div class="el-lazy-spinner" aria-hidden="true"></div>
                 <div class="wma-empty-title">Charting the Atlas...</div>`
          }
        </div>
      </div>`;
      return;
    }

    const activeSlug = this.state.getActiveSlug();
    const focusedSlug = this.state.getFocusedSlug();
    const travelingSlug = this.state.getTravelingSlug();
    const activeWorld = this.state.getActiveWorld();
    const activeName = activeWorld ? worldLabel(activeWorld) : "Sanctuary";
    const allWorlds = this.state.getWorlds();
    const filteredWorlds = this.state.getFilteredWorlds();

    const stageHtml =
      this.viewMode === "atlas"
        ? this.renderAtlasStageHtml(allWorlds, activeSlug, focusedSlug)
        : this.renderGalleryStageHtml(filteredWorlds, activeSlug, travelingSlug);

    const inspectorHtml =
      this.viewMode === "atlas"
        ? `<div class="wma-inspector-host">${this.renderInspectorHtml(activeSlug, focusedSlug, travelingSlug)}</div>`
        : "";

    this.mount.innerHTML = `<div class="wma-shell wma-mode-${this.viewMode}">
      ${stageHtml}

      <div class="wma-topbar">
        <div class="wma-topbar-left">
          <span class="wma-brand-pill">
            <span class="wma-brand-ico" aria-hidden="true">🗺️</span>
            <span class="wma-brand-title">WORLD MAP</span>
          </span>
          <button type="button" class="wma-here-pill" data-world-locate="1" title="Center on current location">
            <span class="wma-here-dot" aria-hidden="true"></span>
            <span>${escapeHtml(activeName)}</span>
          </button>
        </div>

        <div class="wma-topbar-right">
          <button
            type="button"
            class="wma-icon-btn"
            data-world-locate="1"
            aria-label="Center on current location"
            title="Locate Me (Home)">◎</button>
          <button
            type="button"
            class="wma-icon-btn${this.viewMode === "gallery" ? " is-active" : ""}"
            data-world-view="${this.viewMode === "atlas" ? "gallery" : "atlas"}"
            aria-label="${this.viewMode === "atlas" ? "Switch to Large Tiles" : "Switch to World Atlas"}"
            title="${this.viewMode === "atlas" ? "Large-Tile View" : "Atlas Map View"}">${this.viewMode === "atlas" ? "⊞" : "🗺️"}</button>
          <button
            type="button"
            class="wma-icon-btn wma-close-btn"
            data-world-close="1"
            aria-label="Close World Map"
            title="Close (Esc)">✕</button>
        </div>
      </div>

      ${inspectorHtml}

      <div class="wma-toast${this.toastIsError ? " is-error" : ""}" role="status" aria-live="polite"${this.toastMessage ? "" : " hidden"}>${this.toastMessage ? escapeHtml(this.toastMessage) : ""}</div>

      <nav class="wma-filter-dock" aria-label="Destination Filters">
        ${this.renderFilterPillsHtml()}
      </nav>
    </div>`;

    const vp = this.mount.querySelector<HTMLElement>(".wma-atlas-viewport");
    if (vp) {
      if (savedScrollL !== null && savedScrollT !== null) {
        vp.scrollLeft = savedScrollL;
        vp.scrollTop = savedScrollT;
      }
      this.atlasPanCleanup = this.bindAtlasPan(vp);
    }

    const gal = this.mount.querySelector<HTMLElement>(".wma-gallery-viewport");
    if (gal) {
      this.galleryDragCleanup = bindDragScroll(gal, "y");
    }
  }
}

/**
 * Spatial Dungeon World Map, Contextual Queue Drawer, Boss HP & Clear Scorecard Controller
 * (`dungeonUi.ts`).
 *
 * Architecture & UX Guarantees:
 *   1. **Fast Tier-1 Open**: Opening the Dungeon World Map (`#win-dungeons`, hotkey `F`)
 *      fetches ONLY `dungeons_manifest.json` (~38 KB) via `DungeonLazyAssetLoader` —
 *      never blocking on the 1.52 MB `dungeon_mobs_manifest.json`!
 *   2. **Contextual Queue Visibility**: The Dungeon Queue Drawer (Enter Solo / Find Party
 *      Queue) is ONLY visible when the Dungeon World Map is open AND the player has
 *      selected a dungeon node on the map (`isQueueMenuVisible() === mapOpen && queueDrawerVisible`).
 *   3. **Speculative Tier-2 Prefetch**: Hovering or selecting a dungeon node immediately
 *      pre-warms its Stage 0 definition, LineMap, World GLB, and unique Mob GLBs in the
 *      background so entrance feels instantaneous.
 *   4. **Immediate Close-on-Entrance**: Clicking Enter Solo or Accept Ready Check closes
 *      the Dungeon World Map & Queue Drawer SYNCHRONOUSLY before any async asset loading
 *      begins, delegating directly to the buffered transition curtain.
 *   5. **Readiness & Factory HUD**: Displays Boss multi-bar HP, `DUNGEON_MAP` minimap,
 *      `GO ->` arrows, Spawn Protection / Loading indicators, factory stage notices,
 *      and the Elsword SS–F Clear Rank + 4-Chest Reward Modal.
 */
import {
  DungeonLazyAssetLoader,
  type DungeonPrefetchHooks,
} from "../dungeons/dungeonLazyLoader.ts";
import { DungeonQueueClient } from "../dungeons/dungeonQueueClient.ts";
import { DungeonQueueState } from "../dungeons/dungeonQueueState.ts";
import type { DungeonReadinessPhase } from "../dungeons/dungeonRuntime.ts";
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";
import {
  ALL_REGION_NAV_ORDER,
  buildContinentalRegionRoutes,
  buildDungeonRegionNodeLayout,
  DUNGEON_CONTINENT_MAP_ART_URL,
  DUNGEON_MAP_HEIGHT,
  DUNGEON_MAP_WIDTH,
  getAllDungeonRegionPlacements,
  getDungeonRegionPlacement,
  resolveRecommendedNextDungeon,
} from "../dungeons/dungeonWorldMapLayout.ts";
import {
  createDefaultDungeonFactory,
  DungeonFactory,
} from "../dungeons/factories/dungeonFactory.ts";
import type {
  DungeonClearScorecard,
  DungeonDef,
  DungeonIndexEntry,
  DungeonManifest,
  DungeonMobsManifest,
  DungeonWorldLineMap,
  LiveDungeonMobPose,
} from "../dungeons/types.ts";

export type DungeonWorldMapView = "continent" | "region";

export interface DungeonUiCallbacks {
  onEnterDungeon: (entry: DungeonIndexEntry) => Promise<void>;
  onLeaveDungeon: () => Promise<void>;
  onSelectRewardChest: (chestIndex: number) => void;
  onToggleHitboxDebug: () => boolean;
  onCloseWindow: (immediate?: boolean) => void;
  onLog: (msg: string) => void;
  getOnlineSession: () => { username: string; unitUid: number } | null;
  getPrefetchHooks?: () => DungeonPrefetchHooks;
}

const BOSS_BAR_COLORS = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#06b6d4",
  "#6366f1",
  "#a855f7",
];

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtSecs(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? "0" : ""}${rem}`;
}

export class DungeonController {
  private readonly mount: HTMLElement;
  private readonly overlays: HTMLElement;
  private readonly cb: DungeonUiCallbacks;
  public readonly lazyLoader: DungeonLazyAssetLoader;
  public readonly factory: DungeonFactory;
  private readonly queueClient: DungeonQueueClient;

  public state: DungeonQueueState | null = null;
  private manifest: DungeonManifest | null = null;
  private loadingEntrySlug: string | null = null;

  // Strict Dungeon World Map & Contextual Queue visibility state
  private mapOpen = false;
  private mapView: DungeonWorldMapView = "continent";
  private focusedRegion = "Ruben";
  private queueDrawerVisible = false;
  private lastOverlayPhase = "";
  private lastQueueDisplaySec = -1;
  private lastLiveHudStructKey = "";
  private lastLiveElapsedSec = -1;
  private lastBossHpRendered = -1;
  private lastGraceTenthRendered = -1;
  private showcaseHeroWarning: string | null = null;

  // Live run HUD state
  private activeDef: DungeonDef | null = null;
  private activeScorecard: DungeonClearScorecard | null = null;
  private activeBoss: LiveDungeonMobPose | null = null;
  private activeStageIdx = 0;
  private activeSubStageIdx = 0;
  private activeElapsedSecs = 0;
  private activeClearedNodes: string[] = [];
  private activeGoDir = "none";
  private activeReadiness: DungeonReadinessPhase = "loading_assets";
  private activeSpawnGraceSecs = 0;
  private activeStageNotice: string | null = null;
  private stageNoticeTimerSecs = 0;
  private hitboxDebugOn = false;

  constructor(
    mount: HTMLElement,
    overlays: HTMLElement,
    cb: DungeonUiCallbacks,
    opts?: {
      assetBase?: string;
      lazyLoader?: DungeonLazyAssetLoader;
      factory?: DungeonFactory;
    }
  ) {
    this.mount = mount;
    this.overlays = overlays;
    this.cb = cb;
    const assetBase = (opts?.assetBase ?? "/staging/assets").replace(/\/+$/, "");
    this.lazyLoader = opts?.lazyLoader ?? new DungeonLazyAssetLoader(assetBase);
    this.factory = opts?.factory ?? createDefaultDungeonFactory();
    this.queueClient = new DungeonQueueClient("");

    this.mount.addEventListener("click", (e) => this.handleMountClick(e));
    this.mount.addEventListener("input", (e) => this.handleMountInput(e));
    this.mount.addEventListener("mouseover", (e) => this.handleMountHover(e));
    this.overlays.addEventListener("click", (e) => this.handleOverlayClick(e));
    // Stay completely empty until the user explicitly opens the Dungeon World Map!
    this.mount.innerHTML = "";
  }

  /** Tier-1 fast catalog load (`dungeons_manifest.json` ~38 KB only). */
  public async ensureLoaded(): Promise<DungeonManifest | null> {
    if (this.manifest && this.state) return this.manifest;
    try {
      const manifest = await this.lazyLoader.ensureCatalog();
      this.manifest = manifest;
      if (!this.state) {
        this.state = new DungeonQueueState(manifest, true);
      }
      this.renderWindow();
      return manifest;
    } catch (err) {
      this.cb.onLog(
        `[DUNGEON] Failed to load catalog: ${err instanceof Error ? err.message : String(err)}`
      );
      this.renderWindow("Unable to load Elrios Dungeon World Map.");
      return null;
    }
  }

  /** Called whenever `#win-dungeons` opens so the user starts on the Spatial World Map. */
  public onMapOpen(): void {
    this.mapOpen = true;
    // Queue menu stays strictly hidden until the user selects a dungeon node on the map
    const phase = this.state?.getSnapshot().phase;
    this.queueDrawerVisible = phase === "searching" || phase === "ready_check";
    if (!this.queueDrawerVisible) {
      this.mapView = "continent";
    }
    this.renderWindow();
    void this.ensureLoaded();
  }

  /** Called whenever `#win-dungeons` closes (Esc, Close button, or dungeon entrance). */
  public onMapClosed(): void {
    this.mapOpen = false;
    this.queueDrawerVisible = false;
    this.lazyLoader.cancelSpeculativePrefetch();
    this.renderWindow();
  }

  public isMapOpen(): boolean {
    return this.mapOpen;
  }

  public getMapView(): DungeonWorldMapView {
    return this.mapView;
  }

  /** Invariant: Queue Menu is ONLY visible while the Dungeon World Map is open & a node is selected. */
  public isQueueMenuVisible(): boolean {
    return this.mapOpen && this.queueDrawerVisible && this.state !== null;
  }

  public getMobsManifest(): DungeonMobsManifest | null {
    return this.lazyLoader.getCachedMobsManifest();
  }

  public async fetchDungeonDef(entry: DungeonIndexEntry): Promise<DungeonDef> {
    return this.lazyLoader.ensureDungeonDef(entry);
  }

  public async fetchWorldLineMap(
    worldId: number,
    linemapPath: string
  ): Promise<DungeonWorldLineMap> {
    return this.lazyLoader.ensureWorldLineMap(worldId, linemapPath);
  }

  public setPlayerIdentity(name: string, classTitle: string, level: number): void {
    this.state?.setPlayerIdentity(name, classTitle, level);
  }

  public setShowcaseHeroWarning(warning: string | null): void {
    this.showcaseHeroWarning = warning;
    this.renderOverlays();
  }

  public tick(dt: number): void {
    if (this.stageNoticeTimerSecs > 0) {
      this.stageNoticeTimerSecs = Math.max(0, this.stageNoticeTimerSecs - dt);
      if (this.stageNoticeTimerSecs === 0) {
        this.activeStageNotice = null;
        this.renderOverlays();
      }
    }
    if (!this.state) return;
    const ev = this.state.tick(dt);
    const snap = this.state.getSnapshot();
    const phaseChanged = snap.phase !== this.lastOverlayPhase;

    if (ev === "ready_check" || ev === "ready_timeout" || phaseChanged) {
      this.lastOverlayPhase = snap.phase;
      this.lastQueueDisplaySec =
        snap.phase === "ready_check"
          ? Math.ceil(snap.readyCountdownSecs)
          : Math.floor(snap.searchElapsedSecs);
      this.renderOverlays();
      if (this.mapOpen) this.renderWindow();
      return;
    }

    // Surgical 1 Hz in-place timer text patch during searching/ready_check so we NEVER
    // destroy `<button data-dg-accept>` at 60 FPS while the user clicks it!
    if (snap.phase === "searching") {
      const sec = Math.floor(snap.searchElapsedSecs);
      if (sec !== this.lastQueueDisplaySec) {
        this.lastQueueDisplaySec = sec;
        const pillSec = this.overlays.querySelector?.(".dg-queue-sec");
        if (pillSec) pillSec.textContent = `${sec}s`;
        const cancelSec = this.mount.querySelector?.(".dg-cancel-sec");
        if (cancelSec) cancelSec.textContent = `${sec}s`;
      }
    } else if (snap.phase === "ready_check") {
      const sec = Math.ceil(snap.readyCountdownSecs);
      if (sec !== this.lastQueueDisplaySec) {
        this.lastQueueDisplaySec = sec;
        const timerEl = this.overlays.querySelector?.(".dg-ready-timer");
        if (timerEl) timerEl.textContent = `Ready Check: ${sec}s`;
      }
    }
  }

  public syncLiveRunHud(opts: {
    def: DungeonDef;
    stageIdx: number;
    subStageIdx: number;
    elapsedSecs: number;
    clearedNodes: string[];
    goDirection: string;
    bossMob: LiveDungeonMobPose | null;
    readiness?: DungeonReadinessPhase;
    spawnGraceRemainingSecs?: number;
    stageNotice?: string | null;
  }): void {
    this.activeDef = opts.def;
    this.activeStageIdx = opts.stageIdx;
    this.activeSubStageIdx = opts.subStageIdx;
    this.activeElapsedSecs = opts.elapsedSecs;
    this.activeClearedNodes = opts.clearedNodes;
    this.activeGoDir = opts.goDirection;
    this.activeBoss = opts.bossMob;
    if (opts.readiness) this.activeReadiness = opts.readiness;
    if (typeof opts.spawnGraceRemainingSecs === "number") {
      this.activeSpawnGraceSecs = opts.spawnGraceRemainingSecs;
    }
    if (opts.stageNotice) {
      this.activeStageNotice = opts.stageNotice;
      this.stageNoticeTimerSecs = 3.8;
    }

    const phase = this.state?.getSnapshot().phase ?? "";
    const bossAlive = Boolean(opts.bossMob && opts.bossMob.alive);
    const structKey = [
      phase,
      opts.def.slug,
      opts.stageIdx,
      opts.subStageIdx,
      opts.clearedNodes.length,
      opts.goDirection,
      this.activeReadiness,
      bossAlive ? `${opts.bossMob!.uid}:${opts.bossMob!.superArmor ? 1 : 0}` : "noboss",
      this.activeStageNotice ?? "",
      this.showcaseHeroWarning ?? "",
      this.hitboxDebugOn ? "1" : "0",
      this.activeScorecard ? "sc" : "",
    ].join("|");

    // Full DOM rebuild ONLY on structural transitions (stage change, boss spawn/death, GO arrow, notice).
    // On normal combat hits & timer ticks, surgically patch text/width in-place with ZERO innerHTML wipes!
    if (structKey !== this.lastLiveHudStructKey) {
      this.lastLiveHudStructKey = structKey;
      this.lastLiveElapsedSec = Math.floor(opts.elapsedSecs);
      this.lastBossHpRendered = bossAlive ? opts.bossMob!.hp : -1;
      this.lastGraceTenthRendered = Math.round(this.activeSpawnGraceSecs * 10);
      this.renderOverlays();
      return;
    }

    const curSec = Math.floor(opts.elapsedSecs);
    if (curSec !== this.lastLiveElapsedSec) {
      this.lastLiveElapsedSec = curSec;
      const subEl = this.overlays.querySelector?.<HTMLElement>(".dg-live-sub");
      if (subEl) {
        subEl.textContent = `Stage ${this.activeStageIdx + 1}/${this.activeDef.stages.length} · Room ${this.activeSubStageIdx + 1} · ${fmtSecs(this.activeElapsedSecs)}`;
      }
    }

    if (bossAlive && opts.bossMob && opts.bossMob.hp !== this.lastBossHpRendered) {
      this.lastBossHpRendered = opts.bossMob.hp;
      const b = opts.bossMob;
      const lines = Math.max(1, b.bossHpLines || 3);
      const hpFrac = Math.max(0, Math.min(1, b.hp / Math.max(1, b.maxHp)));
      const exactBar = hpFrac * lines;
      const barIdx = Math.max(0, Math.min(lines - 1, Math.ceil(exactBar) - 1));
      const barFill = Math.max(0, Math.min(1, exactBar - barIdx)) * 100;
      const fgColor = BOSS_BAR_COLORS[barIdx % BOSS_BAR_COLORS.length];
      const bgColor =
        barIdx > 0 ? BOSS_BAR_COLORS[(barIdx - 1) % BOSS_BAR_COLORS.length] : "#18181b";
      const fillEl = this.overlays.querySelector?.<HTMLElement>(".dg-boss-fill");
      if (fillEl) {
        fillEl.style.width = `${barFill.toFixed(1)}%`;
        fillEl.style.background = fgColor;
      }
      const trackEl = this.overlays.querySelector?.<HTMLElement>(".dg-boss-track");
      if (trackEl) trackEl.style.background = bgColor;
      const txtEl = this.overlays.querySelector?.<HTMLElement>(".dg-boss-hp-txt");
      if (txtEl) txtEl.textContent = `${b.hp.toLocaleString()} / ${b.maxHp.toLocaleString()}`;
      const multEl = this.overlays.querySelector?.<HTMLElement>(".dg-boss-mult");
      if (multEl) multEl.textContent = `×${Math.max(1, Math.ceil(exactBar))}`;
    }

    if (this.activeReadiness === "spawning_grace") {
      const tenth = Math.round(this.activeSpawnGraceSecs * 10);
      if (tenth !== this.lastGraceTenthRendered) {
        this.lastGraceTenthRendered = tenth;
        const graceEl = this.overlays.querySelector?.<HTMLElement>(".dg-readiness-pill.is-grace");
        if (graceEl) {
          graceEl.textContent = `🛡️ Spawn Protection (${this.activeSpawnGraceSecs.toFixed(1)}s) · Attack to Engage`;
        }
      }
    }
  }

  public showClearScorecard(scorecard: DungeonClearScorecard): void {
    this.activeScorecard = scorecard;
    this.activeReadiness = "cleared";
    this.state?.markDungeonCleared(scorecard.overallGrade, scorecard.clearTimeSecs);
    this.renderOverlays();
    if (this.mapOpen) this.renderWindow();
  }

  public clearLiveRunHud(): void {
    this.activeDef = null;
    this.activeScorecard = null;
    this.activeBoss = null;
    this.activeGoDir = "none";
    this.activeStageNotice = null;
    this.stageNoticeTimerSecs = 0;
    this.lastLiveHudStructKey = "";
    this.lastLiveElapsedSec = -1;
    this.lastBossHpRendered = -1;
    this.state?.leaveDungeon();
    this.renderOverlays();
    if (this.mapOpen) this.renderWindow();
  }

  /**
   * Synchronously closes the Dungeon World Map & Contextual Queue Drawer on entrance
   * BEFORE any async stage loading begins!
   */
  public closeMapForEntrance(): void {
    this.mapOpen = false;
    this.queueDrawerVisible = false;
    this.activeScorecard = null;
    this.cb.onCloseWindow(true);
    this.renderWindow();
    this.renderOverlays();
  }

  public async launchDungeon(entry: DungeonIndexEntry): Promise<void> {
    if (this.loadingEntrySlug) return;
    this.loadingEntrySlug = entry.slug;
    // Close Dungeon World Map & Queue UI IMMEDIATELY before async streaming starts!
    this.closeMapForEntrance();
    try {
      await this.cb.onEnterDungeon(entry);
      this.state?.markDungeonLoaded();
      this.lastOverlayPhase = this.state?.getSnapshot().phase ?? "";
      this.renderOverlays();
    } catch (err) {
      console.error(`[DUNGEON] Failed to enter ${entry.name}:`, err);
      this.state?.leaveDungeon();
      this.lastOverlayPhase = "idle";
      this.cb.onLog(
        `[DUNGEON] Failed to enter ${entry.name}: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      this.loadingEntrySlug = null;
      this.renderOverlays();
      if (this.mapOpen) this.renderWindow();
    }
  }

  private triggerNodePrefetch(slug: string): void {
    const entry = this.state?.bySlug.get(slug);
    if (!entry) return;
    void this.lazyLoader.prefetchDungeonEntry(entry, this.cb.getPrefetchHooks?.());
  }

  private handleMountHover(e: MouseEvent): void {
    if (!this.mapOpen || !this.state) return;
    const node = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-dg-select]");
    if (node?.dataset.dgSelect) {
      this.triggerNodePrefetch(node.dataset.dgSelect);
    }
  }

  private handleMountInput(e: Event): void {
    const inp = (e.target as HTMLElement | null)?.closest<HTMLInputElement>("[data-dg-search]");
    if (!inp || !this.state) return;
    this.state.setSearchQuery(inp.value);
    if (inp.value.trim().length > 0) {
      this.state.setRegion("All");
    }
    this.renderWindow();
  }

  private handleMountClick(e: MouseEvent): void {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (target.closest("[data-dg-close-map]")) {
      this.onMapClosed();
      this.cb.onCloseWindow();
      return;
    }

    if (!this.state) return;

    if (target.closest("[data-dg-back-continent]")) {
      this.mapView = "continent";
      this.queueDrawerVisible = false;
      this.state.setSearchQuery("");
      this.renderWindow();
      return;
    }

    if (target.closest("[data-dg-close-queue]")) {
      this.queueDrawerVisible = false;
      this.renderWindow();
      return;
    }

    const regPin = target.closest<HTMLElement>("[data-dg-open-region]");
    if (regPin?.dataset.dgOpenRegion) {
      this.focusedRegion = regPin.dataset.dgOpenRegion;
      this.mapView = "region";
      this.queueDrawerVisible = false;
      this.state.setSearchQuery("");
      this.state.setRegion(this.focusedRegion);
      this.renderWindow();
      return;
    }

    const stepBtn = target.closest<HTMLElement>("[data-dg-step-region]");
    if (stepBtn?.dataset.dgStepRegion) {
      const delta = Number(stepBtn.dataset.dgStepRegion) || 1;
      const order = ALL_REGION_NAV_ORDER;
      const curIdx = Math.max(0, order.indexOf(this.focusedRegion));
      const nextIdx = (curIdx + delta + order.length) % order.length;
      this.focusedRegion = order[nextIdx];
      this.mapView = "region";
      this.queueDrawerVisible = false;
      this.state.setSearchQuery("");
      this.state.setRegion(this.focusedRegion);
      this.renderWindow();
      return;
    }

    const nodePin = target.closest<HTMLElement>("[data-dg-select]");
    if (nodePin?.dataset.dgSelect) {
      const slug = nodePin.dataset.dgSelect;
      const entry = this.state.bySlug.get(slug);
      if (entry) {
        this.focusedRegion = entry.region;
        this.mapView = "region";
        this.state.setRegion(entry.region);
        this.state.selectDungeon(slug);
        this.queueDrawerVisible = true;
        this.triggerNodePrefetch(slug);
        this.renderWindow();
      }
      return;
    }

    const soloBtn = target.closest<HTMLElement>("[data-dg-solo]");
    if (soloBtn) {
      // Strictly gate solo launch through the open map & queue drawer
      if (!this.isQueueMenuVisible()) return;
      const slug = soloBtn.dataset.dgSolo || this.state.getSelectedDungeon().slug;
      const entry = this.state.startSolo(slug);
      if (entry) void this.launchDungeon(entry);
      return;
    }

    const queueBtn = target.closest<HTMLElement>("[data-dg-queue]");
    if (queueBtn) {
      if (!this.isQueueMenuVisible()) return;
      const entry = this.state.getSelectedDungeon();
      this.triggerNodePrefetch(entry.slug);
      const online = this.cb.getOnlineSession();
      void this.queueClient
        .enqueue({
          dungeonId: entry.dungeon_id,
          unitUid: online?.unitUid ?? 1,
          username: online?.username ?? "ElSearchHero",
          mode: "party",
        })
        .then((res) => {
          this.state?.startPartyQueue({
            slug: entry.slug,
            serverBacked: res.serverBacked,
            queueDepth: res.queueDepth,
            estimatedWaitSecs: res.estimatedWaitSecs,
          });
          this.renderWindow();
          this.renderOverlays();
        });
      return;
    }

    if (target.closest("[data-dg-cancel]")) {
      const online = this.cb.getOnlineSession();
      if (online) void this.queueClient.cancel(online.unitUid);
      this.state.cancelQueue();
      this.renderWindow();
      this.renderOverlays();
    }
  }

  private handleOverlayClick(e: MouseEvent): void {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (target.closest("[data-dg-accept]")) {
      const entry = this.state?.acceptReadyCheck();
      if (entry) void this.launchDungeon(entry);
      return;
    }
    if (target.closest("[data-dg-decline]")) {
      this.state?.cancelQueue();
      this.renderOverlays();
      if (this.mapOpen) this.renderWindow();
      return;
    }
    if (target.closest("[data-dg-leave]")) {
      void this.cb.onLeaveDungeon();
      return;
    }
    if (target.closest("[data-dg-replay]")) {
      const slug = this.activeScorecard?.dungeonSlug;
      if (slug && this.state) {
        const entry = this.state.startSolo(slug);
        if (entry) void this.launchDungeon(entry);
      }
      return;
    }
    if (target.closest("[data-dg-hitbox-toggle]")) {
      this.hitboxDebugOn = this.cb.onToggleHitboxDebug();
      this.renderOverlays();
      return;
    }
    const chestBtn = target.closest<HTMLElement>("[data-dg-chest]");
    if (chestBtn?.dataset.dgChest !== undefined) {
      this.cb.onSelectRewardChest(Number(chestBtn.dataset.dgChest));
      this.renderOverlays();
    }
  }

  public renderWindow(errorText?: string): void {
    if (!this.mapOpen) {
      this.mount.innerHTML = "";
      return;
    }
    if (errorText) {
      this.mount.innerHTML = `<div class="dg-empty">${esc(errorText)}</div>`;
      return;
    }
    if (!this.state || !this.manifest) {
      this.mount.innerHTML = `
        <div class="dg-empty">
          <div class="dg-empty-title">Opening Elrios Dungeon World Map...</div>
          <div class="dg-empty-sub">Loading lightweight 49-dungeon continental atlas (~38 KB)</div>
        </div>
      `;
      return;
    }

    const snap = this.state.getSnapshot();
    const sel = this.state.getSelectedDungeon();
    const showQueueDrawer = this.isQueueMenuVisible();
    const searchActive = snap.searchQuery.trim().length > 0;
    const regionMeta = getDungeonRegionPlacement(this.focusedRegion);
    const allDungeons = this.manifest.dungeons;
    const totalDungeons = allDungeons.length;
    const totalCleared = allDungeons.filter((d) => Boolean(snap.clearRecords[d.slug])).length;
    const masteryPct = totalDungeons > 0 ? Math.round((totalCleared / totalDungeons) * 100) : 0;
    const recommendedNext = resolveRecommendedNextDungeon(allDungeons, snap.clearRecords);
    const activeStep: 1 | 2 | 3 = showQueueDrawer ? 3 : this.mapView === "region" || searchActive ? 2 : 1;

    // Continental Overview vs Region Spatial Trail vs Search Results
    let mapBodyHtml = "";
    if (searchActive) {
      const matches = this.state.getFilteredDungeons();
      mapBodyHtml = `
        <div class="dg-search-results">
          <div class="dg-sr-head">
            <span>✦ Matching Operations (${matches.length})</span>
            <span class="dg-sr-sub">Select any stage card to open its Tactical Brief &amp; Queue</span>
          </div>
          <div class="dg-sr-grid">
            ${matches
              .map((d) => {
                const prof = this.factory.resolveProfile(d);
                const rMeta = getDungeonRegionPlacement(d.region);
                const rec = snap.clearRecords[d.slug];
                const isNext = recommendedNext?.slug === d.slug;
                return `
                  <button type="button" class="dg-card${showQueueDrawer && d.slug === sel.slug ? " selected" : ""}${isNext ? " is-next" : ""}" data-dg-select="${esc(d.slug)}" style="--dg-sky:${esc(prof.accentHex)};">
                    <div class="dg-card-thumb" style="background-image:url('${esc(resolveCdnAssetUrl(rMeta.mapArtUrl))}');"></div>
                    <div class="dg-card-body">
                      <div class="dg-card-top">
                        <span class="dg-card-region">${esc(rMeta.chapterCode)} · ${esc(d.region)}</span>
                        ${d.category !== "standard" ? `<span class="dg-cat dg-cat-${esc(d.category)}">${esc(d.category.toUpperCase())}</span>` : ""}
                        ${rec ? `<span class="dg-card-rank">${esc(rec.bestRank)}</span>` : isNext ? `<span class="dg-card-next">NEXT</span>` : ""}
                      </div>
                      <div class="dg-card-name">${esc(d.name)}</div>
                      <div class="dg-card-meta">Lv.${d.min_level}–${d.max_level} · ${d.stage_count} Stages · ☠ ${esc(d.boss_name)}</div>
                    </div>
                  </button>`;
              })
              .join("")}
          </div>
        </div>
      `;
    } else if (this.mapView === "continent") {
      const regionPins = getAllDungeonRegionPlacements();
      const routes = buildContinentalRegionRoutes();
      mapBodyHtml = `
        <div class="dg-atlas-stage dg-atlas-continent">
          <div class="dg-atlas-canvas dg-has-painted-art">
            <div class="dg-atlas-art dg-continent-art" style="background-image:url('${esc(resolveCdnAssetUrl(DUNGEON_CONTINENT_MAP_ART_URL))}');" aria-hidden="true"></div>
            <div class="dg-atlas-scrim dg-continent-scrim" aria-hidden="true"></div>

            <!-- Floating Continental Cartouche & Pedagogical Quick-Jump Frontier -->
            <div class="dg-continent-banner">
              <div class="dg-cb-left">
                <div class="dg-cb-kicker">✦ ASTRALYN EXPEDITION ATLAS · SINGULAR DIFFICULTY</div>
                <div class="dg-cb-title">Elrios Continental Campaign</div>
              </div>
              <div class="dg-cb-right">
                <div class="dg-mastery-pill" title="Total Dungeons Conquered">
                  <span class="dg-mp-lbl">CONQUEST</span>
                  <div class="dg-mp-track"><div class="dg-mp-fill" style="width:${masteryPct}%;"></div></div>
                  <b>${totalCleared}/${totalDungeons}</b>
                </div>
                ${
                  recommendedNext
                    ? `<button type="button" class="dg-next-jump-btn" data-dg-select="${esc(recommendedNext.slug)}" title="Jump directly to your next uncleared frontier dungeon">
                        <span class="dg-nj-dot" aria-hidden="true"></span>
                        <span>NEXT: <b>${esc(recommendedNext.name)}</b></span>
                      </button>`
                    : ""
                }
              </div>
            </div>

            <!-- Delicate Cartographic Compass Rose Watermark -->
            <svg class="dg-compass-rose" viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r="48" fill="none" stroke="rgba(253,224,71,0.34)" stroke-width="1" stroke-dasharray="4 6" />
              <circle cx="60" cy="60" r="34" fill="none" stroke="rgba(186,230,253,0.28)" stroke-width="0.8" />
              <polygon points="60,8 65,52 60,60 55,52" fill="rgba(253,224,71,0.72)" />
              <polygon points="60,112 65,68 60,60 55,68" fill="rgba(186,230,253,0.45)" />
              <polygon points="8,60 52,55 60,60 52,65" fill="rgba(186,230,253,0.45)" />
              <polygon points="112,60 68,55 60,60 68,65" fill="rgba(186,230,253,0.45)" />
              <circle cx="60" cy="60" r="4" fill="#fef08a" />
            </svg>

            <svg class="dg-route-svg" viewBox="0 0 ${DUNGEON_MAP_WIDTH} ${DUNGEON_MAP_HEIGHT}" preserveAspectRatio="none" aria-hidden="true">
              ${routes
                .map((r) => {
                  const fromDungs = allDungeons.filter((d) => d.region === r.fromKey);
                  const fromCleared =
                    fromDungs.length > 0 && fromDungs.every((d) => Boolean(snap.clearRecords[d.slug]));
                  return `
                    <path class="dg-route-glow dg-route-${r.kind}${fromCleared ? " is-cleared" : ""}" d="${r.pathD}" fill="none" />
                    <path class="dg-route-path dg-route-${r.kind}${fromCleared ? " is-cleared" : ""}" d="${r.pathD}" fill="none" />
                  `;
                })
                .join("")}
            </svg>

            ${regionPins
              .map((rp) => {
                const inReg = allDungeons.filter((d) => d.region === rp.region);
                const count = inReg.length;
                const cleared = inReg.filter((d) => Boolean(snap.clearRecords[d.slug])).length;
                const allDone = count > 0 && cleared === count;
                const isFrontier = recommendedNext?.region === rp.region;
                const pct = count > 0 ? Math.round((cleared / count) * 100) : 0;
                return `
                  <button
                    type="button"
                    class="dg-region-pin${rp.tier === "rift" ? " is-rift" : ""}${isFrontier ? " is-frontier" : ""}${allDone ? " is-mastered" : ""}"
                    data-dg-open-region="${esc(rp.region)}"
                    style="left:${rp.xPct.toFixed(2)}%;top:${rp.yPct.toFixed(2)}%;--pin-accent:${esc(rp.accentHex)};"
                  >
                    ${isFrontier ? `<span class="dg-pin-beacon">NEXT</span>` : ""}
                    <span class="dg-rpin-medallion" style="background-image:url('${esc(resolveCdnAssetUrl(rp.mapArtUrl))}');">
                      <span class="dg-rpin-ch">${esc(rp.chapterCode)}</span>
                    </span>
                    <span class="dg-rpin-plate">
                      <span class="dg-rpin-name">${esc(rp.label)}${allDone ? " ★" : ""}</span>
                      <span class="dg-rpin-meta">${esc(rp.levelRange)} · ${cleared}/${count}</span>
                      <span class="dg-rpin-bar"><i style="width:${pct}%;"></i></span>
                    </span>
                  </button>
                `;
              })
              .join("")}

            <div class="dg-atlas-legend">
              <span class="dg-leg-item"><i class="is-next"></i> Next Frontier</span>
              <span class="dg-leg-item"><i class="is-done"></i> Mastered</span>
              <span class="dg-leg-item"><i class="is-rift"></i> Astral Rift</span>
            </div>
          </div>
        </div>
      `;
    } else {
      const regionDungeons = allDungeons.filter((d) => d.region === this.focusedRegion);
      const regionCleared = regionDungeons.filter((d) => Boolean(snap.clearRecords[d.slug])).length;
      const regionPct =
        regionDungeons.length > 0 ? Math.round((regionCleared / regionDungeons.length) * 100) : 0;
      const layout = buildDungeonRegionNodeLayout(regionDungeons);

      mapBodyHtml = `
        <div class="dg-atlas-stage dg-atlas-region" style="--region-accent:${esc(regionMeta.accentHex)};">
          <div class="dg-atlas-canvas dg-has-painted-art">
            <div class="dg-atlas-art dg-region-art" style="background-image:url('${esc(resolveCdnAssetUrl(regionMeta.mapArtUrl))}');" aria-hidden="true"></div>
            <div class="dg-atlas-scrim dg-region-scrim" aria-hidden="true"></div>

            <!-- Gacha Chapter Title Cartouche + Prev/Next Chapter Steppers -->
            <div class="dg-chapter-cartouche">
              <div class="dg-cc-main">
                <div class="dg-cc-kicker">${esc(regionMeta.chapterCode)} · ${esc(regionMeta.biomeTag)} · ${esc(regionMeta.levelRange)}</div>
                <div class="dg-cc-title">${esc(regionMeta.label)} — ${esc(regionMeta.subtitle)}</div>
                <div class="dg-cc-lore">${esc(regionMeta.loreBrief)}</div>
              </div>
              <div class="dg-cc-controls">
                <div class="dg-mastery-pill">
                  <span class="dg-mp-lbl">CHAPTER</span>
                  <div class="dg-mp-track"><div class="dg-mp-fill" style="width:${regionPct}%;"></div></div>
                  <b>${regionCleared}/${regionDungeons.length}</b>
                </div>
                <div class="dg-cc-steppers">
                  <button type="button" class="dg-step-btn" data-dg-step-region="-1" title="Previous Chapter">◀ Prev</button>
                  <button type="button" class="dg-step-btn" data-dg-step-region="1" title="Next Chapter">Next ▶</button>
                </div>
              </div>
            </div>

            <svg class="dg-route-svg" viewBox="0 0 ${DUNGEON_MAP_WIDTH} ${DUNGEON_MAP_HEIGHT}" preserveAspectRatio="none" aria-hidden="true">
              ${layout.routes
                .map((r) => {
                  const isClearedLink = Boolean(snap.clearRecords[r.fromKey]);
                  const isNextLink = recommendedNext?.slug === r.toKey;
                  return `
                    <path class="dg-route-glow dg-route-${r.kind}${isClearedLink ? " is-cleared" : ""}${isNextLink ? " is-frontier" : ""}" d="${r.pathD}" fill="none" />
                    <path class="dg-route-path dg-route-${r.kind}${isClearedLink ? " is-cleared" : ""}${isNextLink ? " is-frontier" : ""}" d="${r.pathD}" fill="none" />
                  `;
                })
                .join("")}
            </svg>

            ${layout.nodes
              .map((node) => {
                const d = node.entry;
                const prof = this.factory.resolveProfile(d);
                const rec = snap.clearRecords[d.slug];
                const isSelected = showQueueDrawer && d.slug === sel.slug;
                const isNext = recommendedNext?.slug === d.slug;
                return `
                  <button
                    type="button"
                    class="dg-node-pin${isSelected ? " is-selected" : ""}${node.isSecretBranch ? " is-secret" : ""}${rec ? " is-cleared" : ""}${isNext ? " is-frontier" : ""}"
                    data-dg-select="${esc(d.slug)}"
                    style="left:${node.xPct.toFixed(2)}%;top:${node.yPct.toFixed(2)}%;--pin-accent:${esc(prof.accentHex)};"
                  >
                    ${isNext ? `<span class="dg-pin-beacon">NEXT</span>` : ""}
                    <span class="dg-npin-top">
                      <span class="dg-npin-code">${esc(node.stageCode)}</span>
                      <span class="dg-npin-badge${rec ? " is-rank" : ""}">${rec ? esc(rec.bestRank) : d.category === "secret" ? "SECRET" : `Lv.${d.min_level}`}</span>
                    </span>
                    <span class="dg-npin-name">${esc(d.name)}</span>
                    <span class="dg-npin-boss">☠ ${esc(d.boss_name)} · ${d.stage_count} Stg</span>
                  </button>
                `;
              })
              .join("")}

            <div class="dg-atlas-legend">
              <span class="dg-leg-item"><i class="is-next"></i> Next Objective</span>
              <span class="dg-leg-item"><i class="is-done"></i> Conquered</span>
              <span class="dg-leg-item"><i class="is-secret"></i> Secret Branch</span>
              <span class="dg-leg-hint">Click any Stage Pin to open Tactical Brief &amp; Deploy</span>
            </div>
          </div>
        </div>
      `;
    }

    // Contextual Tactical Operation Brief & Queue Drawer — ONLY mounted when `isQueueMenuVisible() === true`!
    let queueDrawerHtml = "";
    if (showQueueDrawer) {
      const prof = this.factory.resolveProfile(sel);
      const selRegionMeta = getDungeonRegionPlacement(sel.region);
      const selRegionDungeons = allDungeons.filter((d) => d.region === sel.region);
      const selNodeMeta = buildDungeonRegionNodeLayout(selRegionDungeons).nodes.find(
        (n) => n.entry.slug === sel.slug
      );
      const rec = snap.clearRecords[sel.slug];
      const isQueued = snap.phase === "searching" || snap.phase === "ready_check";
      const catLabel =
        sel.category === "secret"
          ? "SECRET RIFT"
          : sel.category === "henir"
            ? "TIME & SPACE"
            : sel.category === "defence"
              ? "DEFENCE OPERATION"
              : "STORY OPERATION";
      const estBaseExp = Math.round(Math.max(1200, sel.npc_level * 620) * prof.expMultiplier);
      const estBaseEd = Math.round(Math.max(1500, sel.npc_level * 410) * prof.edMultiplier);

      queueDrawerHtml = `
        <aside class="dg-queue-drawer" data-dg-queue-panel="open" style="--dg-sky:${esc(prof.accentHex)};--dg-fog:${esc(sel.fog_color)};">
          <div class="dg-qd-top">
            <span class="dg-qd-kicker">✦ ${esc(selRegionMeta.chapterCode)} · ${esc(selNodeMeta?.stageCode ?? "STAGE")} · ${catLabel}</span>
            <button type="button" class="dg-mini-btn" data-dg-close-queue aria-label="Hide Tactical Brief">✕</button>
          </div>
          <div class="dg-hero-banner dg-hero-illustrated" style="background-image:linear-gradient(180deg, rgba(6,11,24,0.22) 0%, rgba(6,11,24,0.88) 72%, rgba(6,11,24,0.96) 100%), url('${esc(resolveCdnAssetUrl(selRegionMeta.mapArtUrl))}');">
            <span class="dg-hero-region-chip">${esc(selRegionMeta.label.toUpperCase())} · ${esc(selRegionMeta.biomeTag)}</span>
            <h3 class="dg-hero-title">${esc(sel.name)}</h3>
            <p class="dg-hero-summary">${esc(sel.summary)}</p>
          </div>

          <div class="dg-stats-grid">
            <div class="dg-stat"><span>RECOMMENDED</span><b>Lv.${sel.min_level}–${sel.max_level}</b></div>
            <div class="dg-stat"><span>BOSS TARGET</span><b>☠ ${esc(sel.boss_name)}</b></div>
            <div class="dg-stat"><span>EXPEDITION</span><b>${sel.stage_count} Stages · ${sel.sub_stage_count} Rooms</b></div>
            <div class="dg-stat"><span>HOSTILES</span><b>${sel.mob_spawn_count} Enemies</b></div>
          </div>

          <div class="dg-tactical-section">
            <div class="dg-ts-lbl">TACTICAL CONDITIONS</div>
            <div class="dg-factory-pills">
              <span class="dg-fpill is-accent">⚔️ Singular Difficulty</span>
              <span class="dg-fpill">🛡️ ${prof.spawnGraceSecs.toFixed(1)}s Spawn Shield</span>
              <span class="dg-fpill">✦ EXP ×${prof.expMultiplier.toFixed(2)}</span>
              ${prof.enhancedBossSuperArmor ? `<span class="dg-fpill is-warn">🔥 Armored Boss</span>` : ""}
              ${sel.category === "henir" ? `<span class="dg-fpill is-heal">💚 Rest-Stage Heal</span>` : ""}
            </div>
          </div>

          <div class="dg-tactical-section">
            <div class="dg-ts-lbl">EXPECTED VICTORY SPOILS</div>
            <div class="dg-spoils-row">
              <span class="dg-spoil-chip is-exp">✦ ~${estBaseExp.toLocaleString()} EXP</span>
              <span class="dg-spoil-chip is-ed">◈ ~${estBaseEd.toLocaleString()} ED</span>
              <span class="dg-spoil-chip is-cube">🎁 4-Chest Victory Cube</span>
            </div>
          </div>

          ${
            rec
              ? `<div class="dg-record-bar is-cleared">★ Best Rank <b>${esc(rec.bestRank)}</b> · Fastest <b>${fmtSecs(rec.fastestSecs)}</b> · Clears <b>${rec.clears}</b></div>`
              : `<div class="dg-record-bar">✦ First-Clear Ready · Stage assets streaming lazily in background</div>`
          }

          <div class="dg-actions">
            <button type="button" class="dg-btn dg-btn-primary" data-dg-solo="${esc(sel.slug)}" ${this.loadingEntrySlug ? "disabled" : ""}>
              ${this.loadingEntrySlug === sel.slug ? "Deploying..." : "⚔️ Deploy Solo"}
            </button>
            ${
              isQueued
                ? `<button type="button" class="dg-btn dg-btn-danger" data-dg-cancel>✕ Cancel Queue (<span class="dg-cancel-sec">${Math.floor(snap.searchElapsedSecs)}s</span>)</button>`
                : `<button type="button" class="dg-btn dg-btn-queue" data-dg-queue ${this.loadingEntrySlug ? "disabled" : ""}>👥 Find Party Queue</button>`
            }
          </div>
        </aside>
      `;
    }

    this.mount.innerHTML = `
      <div class="dg-shell dg-worldmap-shell${showQueueDrawer ? " has-queue-drawer" : ""}">
        <div class="dg-toolbar">
          <div class="dg-wm-top-row">
            <div class="dg-wm-nav">
              ${
                this.mapView === "region" || searchActive
                  ? `<button type="button" class="dg-back-atlas-btn" data-dg-back-continent>← Continent Atlas</button>`
                  : `<span class="dg-wm-crumb">✦ ELRIOS CAMPAIGN ATLAS</span>`
              }
              <div class="dg-wayfinder" aria-label="Campaign Flow">
                <span class="dg-wf-step${activeStep === 1 ? " is-active" : activeStep > 1 ? " is-done" : ""}"><b>1</b> Realm</span>
                <span class="dg-wf-sep" aria-hidden="true">›</span>
                <span class="dg-wf-step${activeStep === 2 ? " is-active" : activeStep > 2 ? " is-done" : ""}"><b>2</b> Stage</span>
                <span class="dg-wf-sep" aria-hidden="true">›</span>
                <span class="dg-wf-step${activeStep === 3 ? " is-active" : ""}"><b>3</b> Deploy</span>
              </div>
            </div>
            <div class="dg-toolbar-right">
              <input type="search" class="dg-search" data-dg-search value="${esc(snap.searchQuery)}" placeholder="Search stages or bosses..." />
              <button type="button" class="dg-mini-btn dg-mini-danger" data-dg-close-map title="Close Dungeon World Map (Esc)">✕ Close</button>
            </div>
          </div>
          <div class="dg-region-tabs" role="tablist" aria-label="Campaign Chapters">
            ${this.manifest.regions
              .map((r) => {
                const rm = getDungeonRegionPlacement(r);
                const rDungs = allDungeons.filter((d) => d.region === r);
                const rClr = rDungs.filter((d) => Boolean(snap.clearRecords[d.slug])).length;
                const isAct = this.mapView === "region" && this.focusedRegion === r && !searchActive;
                const isFront = recommendedNext?.region === r;
                return `<button type="button" class="dg-reg-tab${isAct ? " active" : ""}${isFront ? " is-frontier" : ""}" data-dg-open-region="${esc(r)}">
                  <span class="dg-rt-ch">${esc(rm.chapterCode)}</span>
                  <span>${esc(r)}</span>
                  <span class="dg-rt-cnt">${rClr === rDungs.length && rDungs.length > 0 ? "★" : `${rClr}/${rDungs.length}`}</span>
                </button>`;
              })
              .join("")}
          </div>
        </div>
        <div class="dg-worldmap-body">
          ${mapBodyHtml}
          ${queueDrawerHtml}
        </div>
      </div>
    `;
  }

  public renderOverlays(): void {
    const snap = this.state?.getSnapshot();
    const parts: string[] = [];

    // 1. Queue searching toast
    if (snap?.phase === "searching" && snap.selectedSlug) {
      const sel = this.state?.bySlug.get(snap.selectedSlug);
      parts.push(`
        <div class="dg-queue-pill">
          <span class="dg-queue-dot"></span>
          <span>Queueing: <b>${esc(sel?.name ?? "Dungeon")}</b> (Singular) · <span class="dg-queue-sec">${Math.floor(snap.searchElapsedSecs)}s</span></span>
          <button type="button" class="dg-mini-btn" data-dg-decline>Cancel</button>
        </div>
      `);
    }

    // 2. Ready Check Modal
    if (snap?.phase === "ready_check") {
      const sel = this.state?.bySlug.get(snap.selectedSlug);
      parts.push(`
        <div class="dg-modal-backdrop">
          <div class="dg-ready-card">
            <div class="dg-ready-kicker">DUNGEON PARTY MATCHED · SINGULAR DIFFICULTY</div>
            <h3>${esc(sel?.name ?? "Dungeon")}</h3>
            <div class="dg-ready-meta">${esc(sel?.region ?? "")} · Lv.${sel?.min_level ?? 1}–${sel?.max_level ?? 65} · Boss: ${esc(sel?.boss_name ?? "")}</div>
            <div class="dg-ready-party">
              ${snap.party
                .map(
                  (m) =>
                    `<div class="dg-party-chip${m.ready ? " is-ready" : ""}"><b>${esc(m.name)}</b><span>${esc(m.classTitle)} · Lv.${m.level}</span></div>`
                )
                .join("")}
            </div>
            <div class="dg-ready-timer">Ready Check: ${Math.ceil(snap.readyCountdownSecs)}s</div>
            <div class="dg-ready-actions">
              <button type="button" class="dg-btn dg-btn-primary" data-dg-accept>✓ Accept &amp; Enter</button>
              <button type="button" class="dg-btn dg-btn-danger" data-dg-decline>✕ Decline</button>
            </div>
          </div>
        </div>
      `);
    }

    // 3. In-Dungeon HUD (Boss Multi-Bar HP, Spawn Protection Badge, Stage Notice, Minimap, GO Arrow)
    if (this.activeDef && snap?.phase === "in_dungeon") {
      if (this.showcaseHeroWarning) {
        parts.push(
          `<div class="dg-readiness-pill is-loading">🔒 ${esc(this.showcaseHeroWarning)}</div>`
        );
      } else if (this.activeReadiness === "loading_assets" || this.activeReadiness === "transitioning") {
        parts.push(
          `<div class="dg-readiness-pill is-loading">🛡️ Streaming Stage Assets · Mobs Disengaged</div>`
        );
      } else if (this.activeReadiness === "spawning_grace" && this.activeSpawnGraceSecs > 0.05) {
        parts.push(
          `<div class="dg-readiness-pill is-grace">🛡️ Spawn Protection (${this.activeSpawnGraceSecs.toFixed(1)}s) · Attack to Engage</div>`
        );
      }

      if (this.activeStageNotice) {
        parts.push(`<div class="dg-stage-notice">${esc(this.activeStageNotice)}</div>`);
      }

      const b = this.activeBoss;
      if (b && b.alive) {
        const lines = Math.max(1, b.bossHpLines || 3);
        const hpFrac = Math.max(0, Math.min(1, b.hp / Math.max(1, b.maxHp)));
        const exactBar = hpFrac * lines;
        const barIdx = Math.max(0, Math.min(lines - 1, Math.ceil(exactBar) - 1));
        const barFill = Math.max(0, Math.min(1, exactBar - barIdx)) * 100;
        const fgColor = BOSS_BAR_COLORS[barIdx % BOSS_BAR_COLORS.length];
        const bgColor =
          barIdx > 0 ? BOSS_BAR_COLORS[(barIdx - 1) % BOSS_BAR_COLORS.length] : "#18181b";
        parts.push(`
          <div class="dg-boss-hud">
            <div class="dg-boss-head">
              <span class="dg-boss-badge">${b.isBoss ? "BOSS" : "MINI-BOSS"}</span>
              <span class="dg-boss-name">${esc(b.name)}</span>
              <span class="dg-boss-lv">Lv.${b.level}</span>
              ${b.superArmor ? `<span class="dg-sa-tag">SUPER ARMOR</span>` : ""}
              <span class="dg-boss-mult">×${Math.max(1, Math.ceil(exactBar))}</span>
            </div>
            <div class="dg-boss-track" style="background:${bgColor};">
              <div class="dg-boss-fill" style="width:${barFill.toFixed(1)}%;background:${fgColor};"></div>
              <span class="dg-boss-hp-txt">${b.hp.toLocaleString()} / ${b.maxHp.toLocaleString()}</span>
            </div>
          </div>
        `);
      }

      const mapNodes = this.activeDef.dungeon_map;
      const minX = mapNodes.length ? Math.min(...mapNodes.map((n) => n.x)) : 0;
      const maxX = mapNodes.length ? Math.max(...mapNodes.map((n) => n.x)) : 100;
      const minY = mapNodes.length ? Math.min(...mapNodes.map((n) => n.y)) : 0;
      const maxY = mapNodes.length ? Math.max(...mapNodes.map((n) => n.y)) : 100;
      const spanX = Math.max(40, maxX - minX);
      const spanY = Math.max(40, maxY - minY);

      parts.push(`
        <div class="dg-live-hud">
          <div class="dg-live-top">
            <div>
              <div class="dg-live-title">${esc(this.activeDef.name)}</div>
              <div class="dg-live-sub">Stage ${this.activeStageIdx + 1}/${this.activeDef.stages.length} · Room ${this.activeSubStageIdx + 1} · ${fmtSecs(this.activeElapsedSecs)}</div>
            </div>
            <div class="dg-live-btns">
              <button type="button" class="dg-mini-btn${this.hitboxDebugOn ? " active" : ""}" data-dg-hitbox-toggle title="Toggle KSM 3D Hitboxes (H)">Hitboxes</button>
              <button type="button" class="dg-mini-btn dg-mini-danger" data-dg-leave>Leave</button>
            </div>
          </div>
          ${
            mapNodes.length > 0
              ? `<div class="dg-minimap">
                  ${mapNodes
                    .map((n) => {
                      const left = 10 + ((n.x - minX) / spanX) * 80;
                      const top = 16 + ((n.y - minY) / spanY) * 68;
                      const isCur =
                        n.stage_idx === this.activeStageIdx &&
                        n.sub_stage_idx === this.activeSubStageIdx;
                      const isCleared = this.activeClearedNodes.includes(
                        `${n.stage_idx}:${n.sub_stage_idx}`
                      );
                      return `<span class="dg-mm-node${isCur ? " is-cur" : ""}${isCleared ? " is-cleared" : ""}${n.is_boss ? " is-boss" : ""}" style="left:${left.toFixed(1)}%;top:${top.toFixed(1)}%;">${n.is_boss ? "☠" : ""}</span>`;
                    })
                    .join("")}
                </div>`
              : ""
          }
        </div>
      `);

      if (this.activeGoDir !== "none") {
        const arrow =
          this.activeGoDir === "left"
            ? "⬅ GO"
            : this.activeGoDir === "up"
              ? "⬆ GO"
              : this.activeGoDir === "down"
                ? "⬇ GO"
                : "GO ➡";
        parts.push(`<div class="dg-go-banner">${arrow}</div>`);
      }
    }

    // 4. Ceremonial Full-Scale Dungeon Clear & Victory Treasure Selection Modal
    if (this.activeScorecard) {
      const sc = this.activeScorecard;
      const gradeKey = sc.overallGrade.toLowerCase();
      const chestPicked = sc.selectedChestIndex !== null;
      const rankTitle =
        sc.overallGrade === "SS"
          ? "CELESTIAL PERFECTION"
          : sc.overallGrade === "S"
            ? "SUPREME TRIUMPH"
            : sc.overallGrade === "A"
              ? "VALIANT VICTORY"
              : sc.overallGrade === "B"
                ? "HONORED CLEAR"
                : "DUNGEON CONQUERED";
      const lootChips =
        sc.itemsLooted.length > 0
          ? sc.itemsLooted
              .map((item) => `<span class="dg-loot-chip">✦ ${esc(item)}</span>`)
              .join("")
          : `<span class="dg-loot-chip is-muted">Select a Victory Chest below to claim your Relic</span>`;

      parts.push(`
        <div class="dg-modal-backdrop dg-clear-backdrop" role="dialog" aria-modal="true" aria-label="Dungeon Clear Victory Ceremony">
          <div class="dg-clear-rays" aria-hidden="true"></div>
          <div class="dg-clear-embers" aria-hidden="true">
            <i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>
          </div>
          <div class="dg-clear-card dg-clear-ceremony">
            <div class="dg-ceremony-crest" aria-hidden="true">
              <span class="dg-crest-wing"></span>
              <span class="dg-crest-star">✦ VICTORY · DUNGEON CLEARED ✦</span>
              <span class="dg-crest-wing"></span>
            </div>

            <div class="dg-clear-hero">
              <div class="dg-clear-hero-text">
                <div class="dg-clear-rank-subtitle">${rankTitle}</div>
                <h2 class="dg-clear-title">${esc(sc.dungeonName)}</h2>
                <div class="dg-clear-stats-bar">
                  <div class="dg-stat-pill"><span>⏱ TIME</span><b>${fmtSecs(sc.clearTimeSecs)}</b></div>
                  <div class="dg-stat-pill"><span>🔥 MAX COMBO</span><b>${sc.maxCombo.toLocaleString()}</b></div>
                  <div class="dg-stat-pill"><span>⚔️ DEFEATED</span><b>${sc.totalKills.toLocaleString()}</b></div>
                  <div class="dg-stat-pill"><span>🗺️ STAGES</span><b>${sc.stagesCleared}</b></div>
                </div>
              </div>
              <div class="dg-rank-medallion dg-rank-${esc(gradeKey)}" aria-label="Final Rank ${esc(sc.overallGrade)}">
                <div class="dg-rank-ring" aria-hidden="true"></div>
                <span class="dg-rank-letter">${esc(sc.overallGrade)}</span>
                <span class="dg-rank-cap">RANK</span>
              </div>
            </div>

            <div class="dg-ceremony-grid">
              <div class="dg-ceremony-panel">
                <div class="dg-panel-heading">COMBAT EVALUATION</div>
                <div class="dg-grade-row">
                  <div class="dg-grade-tile">
                    <span class="dg-grade-lbl">COMBO</span>
                    <b class="dg-grade-val dg-gv-${esc(sc.comboGrade.toLowerCase())}">${esc(sc.comboGrade)}</b>
                  </div>
                  <div class="dg-grade-tile">
                    <span class="dg-grade-lbl">TECHNICAL</span>
                    <b class="dg-grade-val dg-gv-${esc(sc.technicalGrade.toLowerCase())}">${esc(sc.technicalGrade)}</b>
                  </div>
                  <div class="dg-grade-tile">
                    <span class="dg-grade-lbl">CLEAR TIME</span>
                    <b class="dg-grade-val dg-gv-${esc(sc.timeGrade.toLowerCase())}">${esc(sc.timeGrade)}</b>
                  </div>
                  <div class="dg-grade-tile">
                    <span class="dg-grade-lbl">SURVIVAL</span>
                    <b class="dg-grade-val dg-gv-${esc(sc.damagedGrade.toLowerCase())}">${esc(sc.damagedGrade)}</b>
                  </div>
                </div>
              </div>

              <div class="dg-ceremony-panel">
                <div class="dg-panel-heading">VICTORY SPOILS</div>
                <div class="dg-reward-totals">
                  <div class="dg-reward-tile is-exp">
                    <span class="dg-rew-lbl">EXPERIENCE</span>
                    <b class="dg-rew-val">+${sc.totalExp.toLocaleString()} <span>EXP</span></b>
                    <small>Base ${sc.baseExp.toLocaleString()} + Rank Bonus ${sc.bonusExp.toLocaleString()}</small>
                  </div>
                  <div class="dg-reward-tile is-ed">
                    <span class="dg-rew-lbl">GOLD HARVEST</span>
                    <b class="dg-rew-val">+${sc.totalEd.toLocaleString()} <span>ED</span></b>
                    <small>Base ${sc.baseEd.toLocaleString()} + Rank Bonus ${sc.bonusEd.toLocaleString()}</small>
                  </div>
                </div>
                <div class="dg-loot-strip">${lootChips}</div>
              </div>
            </div>

            <div class="dg-chest-section">
              <div class="dg-chest-title${chestPicked ? " is-claimed" : ""}">
                ${chestPicked ? "✦ VICTORY TREASURE CLAIMED! ✦" : "✦ CHOOSE YOUR VICTORY TREASURE CHEST ✦"}
              </div>
              <div class="dg-chests">
                ${sc.chests
                  .map((c) => {
                    const isPicked = sc.selectedChestIndex === c.index;
                    const isUnpickedOther = chestPicked && !isPicked;
                    const rarityCls = `is-${esc(c.rarity)}`;
                    return `
                    <button type="button" class="dg-chest${c.opened ? " opened" : ""}${isPicked ? " is-picked" : ""}${isUnpickedOther ? " is-dimmed" : ""} ${rarityCls}" data-dg-chest="${c.index}" ${chestPicked ? "disabled" : ""}>
                      <div class="dg-chest-glow" aria-hidden="true"></div>
                      <div class="dg-chest-ico">${c.opened ? "✨" : "🎁"}</div>
                      <div class="dg-chest-lbl">${c.opened ? esc(c.itemName) : `Victory Chest #${c.index + 1}`}</div>
                      ${
                        c.opened
                          ? `<div class="dg-chest-sub">+${c.edBonus.toLocaleString()} ED · +${c.expBonus.toLocaleString()} EXP</div>`
                          : `<div class="dg-chest-cta">TAP TO UNSEAL</div>`
                      }
                    </button>`;
                  })
                  .join("")}
              </div>
            </div>

            <div class="dg-ceremony-actions">
              <button type="button" class="dg-btn dg-btn-ceremony-replay" data-dg-replay>↻ Run Dungeon Again</button>
              <button type="button" class="dg-btn dg-btn-ceremony-exit" data-dg-leave>✦ Return to Village</button>
            </div>
          </div>
        </div>
      `);
    }

    this.overlays.innerHTML = parts.join("");
  }
}

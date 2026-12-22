/**
 * Singular-Difficulty Elsword Dungeon Queue, Minimap, Boss HP & Clear Scorecard UI Controller
 * (`dungeonUi.ts`).
 *
 * Powers:
 *   - `#win-dungeons` (hotkey `F`): Browse all 49 restored singular-difficulty dungeons across
 *     Ruben -> Sander + Secret Dungeons + Henir/Gate of Darkness with ONE-TAP Solo Entry or
 *     Auto-Party Queue (zero legacy Normal/Hard/Very Hard selector clutter!).
 *   - `#dungeon-overlays`: Ready-Check Pop, Top-Center Multi-Bar Boss HP Gauge, Top-Right
 *     `DUNGEON_MAP` Minimap, Animated `GO ->` / `STAGE CLEAR` banners, Hitbox Debug toggle (`H`),
 *     and Elsword SS–F Clear Rank + 4-Chest Reward Box Modal.
 */
import { DungeonQueueClient } from "../dungeons/dungeonQueueClient.ts";
import { DungeonQueueState } from "../dungeons/dungeonQueueState.ts";
import type {
  DungeonClearScorecard,
  DungeonDef,
  DungeonIndexEntry,
  DungeonManifest,
  DungeonMobsManifest,
  DungeonWorldLineMap,
  LiveDungeonMobPose,
} from "../dungeons/types.ts";

export interface DungeonUiCallbacks {
  onEnterDungeon: (
    entry: DungeonIndexEntry,
    def: DungeonDef,
    mobsManifest: DungeonMobsManifest,
    firstLineMap: DungeonWorldLineMap
  ) => Promise<void>;
  onLeaveDungeon: () => Promise<void>;
  onSelectRewardChest: (chestIndex: number) => void;
  onToggleHitboxDebug: () => boolean;
  onCloseWindow: () => void;
  onLog: (msg: string) => void;
  getOnlineSession: () => { username: string; unitUid: number } | null;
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
  private readonly assetBase: string;
  private readonly queueClient: DungeonQueueClient;

  public state: DungeonQueueState | null = null;
  private manifest: DungeonManifest | null = null;
  private mobsManifest: DungeonMobsManifest | null = null;
  private loadPromise: Promise<DungeonManifest | null> | null = null;
  private defCache = new Map<string, DungeonDef>();
  private linemapCache = new Map<number, DungeonWorldLineMap>();
  private loadingEntrySlug: string | null = null;

  private activeDef: DungeonDef | null = null;
  private activeScorecard: DungeonClearScorecard | null = null;
  private activeBoss: LiveDungeonMobPose | null = null;
  private activeStageIdx = 0;
  private activeSubStageIdx = 0;
  private activeElapsedSecs = 0;
  private activeClearedNodes: string[] = [];
  private activeGoDir = "none";
  private hitboxDebugOn = false;

  constructor(
    mount: HTMLElement,
    overlays: HTMLElement,
    cb: DungeonUiCallbacks,
    assetBase = "/staging/assets"
  ) {
    this.mount = mount;
    this.overlays = overlays;
    this.cb = cb;
    this.assetBase = assetBase.replace(/\/+$/, "");
    this.queueClient = new DungeonQueueClient("");

    this.mount.addEventListener("click", (e) => this.handleMountClick(e));
    this.mount.addEventListener("input", (e) => this.handleMountInput(e));
    this.overlays.addEventListener("click", (e) => this.handleOverlayClick(e));
    this.renderWindow();
  }

  public async ensureLoaded(): Promise<DungeonManifest | null> {
    if (this.manifest && this.mobsManifest) return this.manifest;
    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        try {
          const resp = await fetch(`${this.assetBase}/dungeons_manifest.json`);
          if (!resp.ok) throw new Error(`dungeons_manifest.json HTTP ${resp.status}`);
          const manifest = (await resp.json()) as DungeonManifest;
          const mResp = await fetch(`${this.assetBase}/${manifest.mobs_manifest_path}`);
          if (!mResp.ok) throw new Error(`dungeon_mobs_manifest.json HTTP ${mResp.status}`);
          const mobsManifest = (await mResp.json()) as DungeonMobsManifest;

          this.manifest = manifest;
          this.mobsManifest = mobsManifest;
          this.state = new DungeonQueueState(manifest, true);
          this.renderWindow();
          return manifest;
        } catch (err) {
          this.loadPromise = null;
          this.cb.onLog(
            `[DUNGEON] Failed to load catalog: ${err instanceof Error ? err.message : String(err)}`
          );
          this.renderWindow("Unable to load Dungeons catalog.");
          return null;
        }
      })();
    }
    return this.loadPromise;
  }

  public getMobsManifest(): DungeonMobsManifest | null {
    return this.mobsManifest;
  }

  public async fetchDungeonDef(entry: DungeonIndexEntry): Promise<DungeonDef> {
    const cached = this.defCache.get(entry.slug);
    if (cached) return cached;
    const resp = await fetch(`${this.assetBase}/${entry.def_path}`);
    if (!resp.ok) throw new Error(`Failed to fetch ${entry.def_path} (${resp.status})`);
    const def = (await resp.json()) as DungeonDef;
    this.defCache.set(entry.slug, def);
    return def;
  }

  public async fetchWorldLineMap(worldId: number, linemapPath: string): Promise<DungeonWorldLineMap> {
    const cached = this.linemapCache.get(worldId);
    if (cached) return cached;
    const resp = await fetch(`${this.assetBase}/${linemapPath}`);
    if (!resp.ok) throw new Error(`Failed to fetch ${linemapPath} (${resp.status})`);
    const lm = (await resp.json()) as DungeonWorldLineMap;
    this.linemapCache.set(worldId, lm);
    return lm;
  }

  public setPlayerIdentity(name: string, classTitle: string, level: number): void {
    this.state?.setPlayerIdentity(name, classTitle, level);
  }

  public tick(dt: number): void {
    if (!this.state) return;
    const ev = this.state.tick(dt);
    const snap = this.state.getSnapshot();
    if (ev === "ready_check" || ev === "ready_timeout" || snap.phase === "searching" || snap.phase === "ready_check") {
      this.renderOverlays();
      this.renderWindow();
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
  }): void {
    this.activeDef = opts.def;
    this.activeStageIdx = opts.stageIdx;
    this.activeSubStageIdx = opts.subStageIdx;
    this.activeElapsedSecs = opts.elapsedSecs;
    this.activeClearedNodes = opts.clearedNodes;
    this.activeGoDir = opts.goDirection;
    this.activeBoss = opts.bossMob;
    this.renderOverlays();
  }

  public showClearScorecard(scorecard: DungeonClearScorecard): void {
    this.activeScorecard = scorecard;
    this.state?.markDungeonCleared(scorecard.overallGrade, scorecard.clearTimeSecs);
    this.renderOverlays();
    this.renderWindow();
  }

  public clearLiveRunHud(): void {
    this.activeDef = null;
    this.activeScorecard = null;
    this.activeBoss = null;
    this.activeGoDir = "none";
    this.state?.leaveDungeon();
    this.renderOverlays();
    this.renderWindow();
  }

  private async launchDungeon(entry: DungeonIndexEntry): Promise<void> {
    if (this.loadingEntrySlug) return;
    this.loadingEntrySlug = entry.slug;
    this.renderWindow();
    this.renderOverlays();
    try {
      await this.ensureLoaded();
      if (!this.mobsManifest) throw new Error("Mob manifest unavailable");
      const def = await this.fetchDungeonDef(entry);
      const firstStage = def.stages[0];
      if (!firstStage?.world?.linemap_path) {
        throw new Error(`Stage 0 world missing for ${entry.name}`);
      }
      const firstLm = await this.fetchWorldLineMap(firstStage.world_id, firstStage.world.linemap_path);
      this.activeScorecard = null;
      this.cb.onCloseWindow();
      await this.cb.onEnterDungeon(entry, def, this.mobsManifest, firstLm);
      this.state?.markDungeonLoaded();
      this.renderOverlays();
    } catch (err) {
      this.state?.leaveDungeon();
      this.cb.onLog(
        `[DUNGEON] Failed to enter ${entry.name}: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      this.loadingEntrySlug = null;
      this.renderWindow();
      this.renderOverlays();
    }
  }

  private handleMountInput(e: Event): void {
    const inp = (e.target as HTMLElement | null)?.closest<HTMLInputElement>("[data-dg-search]");
    if (!inp || !this.state) return;
    this.state.setSearchQuery(inp.value);
    this.renderWindow();
  }

  private handleMountClick(e: MouseEvent): void {
    const target = e.target as HTMLElement | null;
    if (!target || !this.state) return;

    const regBtn = target.closest<HTMLElement>("[data-dg-region]");
    if (regBtn?.dataset.dgRegion) {
      this.state.setRegion(regBtn.dataset.dgRegion);
      this.renderWindow();
      return;
    }

    const card = target.closest<HTMLElement>("[data-dg-select]");
    if (card?.dataset.dgSelect) {
      this.state.selectDungeon(card.dataset.dgSelect);
      this.renderWindow();
      return;
    }

    const soloBtn = target.closest<HTMLElement>("[data-dg-solo]");
    if (soloBtn) {
      const slug = soloBtn.dataset.dgSolo || this.state.getSelectedDungeon().slug;
      const entry = this.state.startSolo(slug);
      if (entry) void this.launchDungeon(entry);
      return;
    }

    const queueBtn = target.closest<HTMLElement>("[data-dg-queue]");
    if (queueBtn) {
      const entry = this.state.getSelectedDungeon();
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
      this.renderWindow();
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
    if (errorText) {
      this.mount.innerHTML = `<div class="dg-empty">${esc(errorText)}</div>`;
      return;
    }
    if (!this.state || !this.manifest) {
      this.mount.innerHTML = `<div class="dg-empty">Loading 49 Restored Dungeons...</div>`;
      return;
    }
    const snap = this.state.getSnapshot();
    const list = this.state.getFilteredDungeons();
    const sel = this.state.getSelectedDungeon();
    const rec = snap.clearRecords[sel.slug];
    const regions = this.state.getRegions();
    const isQueued = snap.phase === "searching" || snap.phase === "ready_check";

    this.mount.innerHTML = `
      <div class="dg-shell">
        <div class="dg-toolbar">
          <div class="dg-region-tabs" role="tablist">
            ${regions
              .map(
                (r) => `<button type="button" class="dg-reg-tab${snap.selectedRegion === r ? " active" : ""}" data-dg-region="${esc(r)}">${esc(r)}</button>`
              )
              .join("")}
          </div>
          <input type="search" class="dg-search" data-dg-search value="${esc(snap.searchQuery)}" placeholder="Search dungeons or bosses..." />
        </div>
        <div class="dg-body">
          <div class="dg-list">
            ${list
              .map((d) => {
                const dr = snap.clearRecords[d.slug];
                const badge =
                  d.category === "secret"
                    ? `<span class="dg-cat dg-cat-secret">SECRET</span>`
                    : d.category === "henir"
                      ? `<span class="dg-cat dg-cat-henir">HENIR</span>`
                      : d.category === "defence"
                        ? `<span class="dg-cat dg-cat-def">DEFENCE</span>`
                        : "";
                return `
                  <button type="button" class="dg-card${d.slug === sel.slug ? " selected" : ""}" data-dg-select="${esc(d.slug)}" style="--dg-sky:${esc(d.sky_color)};">
                    <div class="dg-card-top">
                      <span class="dg-card-region">${esc(d.region)}</span>
                      ${badge}
                      ${dr ? `<span class="dg-card-rank">${esc(dr.bestRank)}</span>` : ""}
                    </div>
                    <div class="dg-card-name">${esc(d.name)}</div>
                    <div class="dg-card-meta">Lv.${d.min_level}–${d.max_level} · ${d.stage_count} Stages · Boss: ${esc(d.boss_name)}</div>
                  </button>`;
              })
              .join("")}
          </div>
          <div class="dg-inspector" style="--dg-sky:${esc(sel.sky_color)};--dg-fog:${esc(sel.fog_color)};">
            <div class="dg-hero-banner">
              <div class="dg-hero-kicker">${esc(sel.region.toUpperCase())} · SINGULAR DIFFICULTY</div>
              <h3 class="dg-hero-title">${esc(sel.name)}</h3>
              <p class="dg-hero-summary">${esc(sel.summary)}</p>
            </div>
            <div class="dg-stats-grid">
              <div class="dg-stat"><span>Level</span><b>Lv.${sel.min_level}–${sel.max_level}</b></div>
              <div class="dg-stat"><span>Boss</span><b>${esc(sel.boss_name)}</b></div>
              <div class="dg-stat"><span>Stages</span><b>${sel.stage_count} (${sel.sub_stage_count} Rooms)</b></div>
              <div class="dg-stat"><span>Enemies</span><b>${sel.mob_spawn_count} Mobs</b></div>
            </div>
            ${
              rec
                ? `<div class="dg-record-bar">Best Clear: <b>Rank ${esc(rec.bestRank)}</b> · Fastest: <b>${fmtSecs(rec.fastestSecs)}</b> · Clears: <b>${rec.clears}</b></div>`
                : `<div class="dg-record-bar">Unified Singular Difficulty · Authentic KOG Stage Graph & KSM Hitboxes</div>`
            }
            <div class="dg-actions">
              <button type="button" class="dg-btn dg-btn-primary" data-dg-solo="${esc(sel.slug)}" ${this.loadingEntrySlug ? "disabled" : ""}>
                ${this.loadingEntrySlug === sel.slug ? "Entering Dungeon..." : "⚔️ Enter Solo Now"}
              </button>
              ${
                isQueued
                  ? `<button type="button" class="dg-btn dg-btn-danger" data-dg-cancel>✕ Cancel Queue (${Math.floor(snap.searchElapsedSecs)}s)</button>`
                  : `<button type="button" class="dg-btn dg-btn-queue" data-dg-queue ${this.loadingEntrySlug ? "disabled" : ""}>👥 Find Party Queue</button>`
              }
            </div>
          </div>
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
          <span>Queueing: <b>${esc(sel?.name ?? "Dungeon")}</b> (Singular) · ${Math.floor(snap.searchElapsedSecs)}s</span>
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
                  (m) => `<div class="dg-party-chip${m.ready ? " is-ready" : ""}"><b>${esc(m.name)}</b><span>${esc(m.classTitle)} · Lv.${m.level}</span></div>`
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

    // 3. In-Dungeon HUD (Boss Multi-Bar HP, Stage Banner, Minimap, GO Arrow, Leave Button)
    if (this.activeDef && snap?.phase === "in_dungeon") {
      const b = this.activeBoss;
      if (b && b.alive) {
        const lines = Math.max(1, b.bossHpLines || 3);
        const hpFrac = Math.max(0, Math.min(1, b.hp / Math.max(1, b.maxHp)));
        const exactBar = hpFrac * lines;
        const barIdx = Math.max(0, Math.min(lines - 1, Math.ceil(exactBar) - 1));
        const barFill = Math.max(0, Math.min(1, exactBar - barIdx)) * 100;
        const fgColor = BOSS_BAR_COLORS[barIdx % BOSS_BAR_COLORS.length];
        const bgColor = barIdx > 0 ? BOSS_BAR_COLORS[(barIdx - 1) % BOSS_BAR_COLORS.length] : "#18181b";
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

      // Dungeon Stage Header + Mini-graph + Exit/Hitbox controls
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
                      const isCur = n.stage_idx === this.activeStageIdx && n.sub_stage_idx === this.activeSubStageIdx;
                      const isCleared = this.activeClearedNodes.includes(`${n.stage_idx}:${n.sub_stage_idx}`);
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

    // 4. Dungeon Clear Result & 4-Chest Reward Box Modal
    if (this.activeScorecard) {
      const sc = this.activeScorecard;
      parts.push(`
        <div class="dg-modal-backdrop">
          <div class="dg-clear-card">
            <div class="dg-clear-kicker">DUNGEON CLEAR · SINGULAR DIFFICULTY</div>
            <div class="dg-clear-header">
              <div>
                <h2>${esc(sc.dungeonName)}</h2>
                <div class="dg-clear-sub">Clear Time ${fmtSecs(sc.clearTimeSecs)} · Max Combo ${sc.maxCombo} · Kills ${sc.totalKills}</div>
              </div>
              <div class="dg-rank-badge dg-rank-${esc(sc.overallGrade.toLowerCase())}">${esc(sc.overallGrade)}</div>
            </div>
            <div class="dg-grade-row">
              <div><span>Combo</span><b>${esc(sc.comboGrade)}</b></div>
              <div><span>Technical</span><b>${esc(sc.technicalGrade)}</b></div>
              <div><span>Time</span><b>${esc(sc.timeGrade)}</b></div>
              <div><span>Damaged</span><b>${esc(sc.damagedGrade)}</b></div>
            </div>
            <div class="dg-reward-totals">
              <span>EXP <b>+${sc.totalExp.toLocaleString()}</b></span>
              <span>ED <b>+${sc.totalEd.toLocaleString()}</b></span>
            </div>
            <div class="dg-chest-title">${sc.selectedChestIndex === null ? "Choose Your Dungeon Reward Cube:" : "Reward Cube Claimed!"}</div>
            <div class="dg-chests">
              ${sc.chests
                .map(
                  (c) => `
                  <button type="button" class="dg-chest${c.opened ? " opened" : ""}" data-dg-chest="${c.index}" ${sc.selectedChestIndex !== null ? "disabled" : ""}>
                    <div class="dg-chest-ico">${c.opened ? "✨" : "🎁"}</div>
                    <div class="dg-chest-lbl">${c.opened ? esc(c.itemName) : `Cube #${c.index + 1}`}</div>
                    ${c.opened ? `<div class="dg-chest-sub">+${c.edBonus.toLocaleString()} ED</div>` : ""}
                  </button>`
                )
                .join("")}
            </div>
            <div class="dg-ready-actions">
              <button type="button" class="dg-btn dg-btn-primary" data-dg-replay>↻ Run Again</button>
              <button type="button" class="dg-btn dg-btn-queue" data-dg-leave>🏰 Return to Village</button>
            </div>
          </div>
        </div>
      `);
    }

    this.overlays.innerHTML = parts.join("");
  }
}

/**
 * Official PvP Queue & Arena Stage Controller (`PvpArenaController`).
 *
 * Orchestrates `PvpState`, `PvpQueueClient`, `PvpQueueRenderer`, live stage LineMap fetching,
 * 250ms matchmaking/countdown ticks, and seamless stage hot-swapping via `main.ts` callbacks.
 */
import { getClassDisplayName, sanitizeBrandText } from "../branding/brandIdentity.ts";
import type { EpicNpcManifest, EpicNpcPose } from "../pvp/epicNpc/types.ts";
import { PvpQueueClient } from "../pvp/pvpQueueClient.ts";
import { PvpQueueRenderer } from "../pvp/pvpQueueRenderer.ts";
import { PvpState } from "../pvp/pvpState.ts";
import type {
  PvpActiveMatch,
  PvpManifest,
  PvpQueueSnapshot,
  PvpStageEntry,
  PvpStageLineMap,
} from "../pvp/types.ts";

export interface PvpControllerCallbacks {
  onEnterArenaStage(stage: PvpStageEntry, linemap: PvpStageLineMap, match: PvpActiveMatch): Promise<void>;
  onReturnToVillage(): Promise<void>;
  onOpenLobby?(): void;
  onOpenWindow(): void;
  onCloseWindow(): void;
  onLog(msg: string): void;
  getOnlineSession(): { username: string; unitUid: number } | null;
}

export interface PvpFighterEligibility {
  pvpEligible: boolean;
  restrictionReason?: string | null;
}

export class PvpArenaController {
  public state: PvpState | null = null;
  private readonly client = new PvpQueueClient();
  private readonly renderer: PvpQueueRenderer;
  private readonly cb: PvpControllerCallbacks;
  private readonly assetBase: string;
  private readonly linemapCache = new Map<string, PvpStageLineMap>();
  private tickTimer: number | null = null;
  private pollAccum = 0;
  private heartbeatAccum = 0;
  private isTransitioning = false;
  private loadPromise: Promise<PvpManifest | null> | null = null;
  private loadedManifest: PvpManifest | null = null;
  private readonly modalMount: HTMLElement;
  private pendingEligibility: PvpFighterEligibility = { pvpEligible: true, restrictionReason: null };

  constructor(
    modalMount: HTMLElement,
    overlayMount: HTMLElement,
    cb: PvpControllerCallbacks,
    assetBase = "/staging/assets"
  ) {
    this.modalMount = modalMount;
    this.cb = cb;
    this.assetBase = assetBase.replace(/\/+$/, "");
    this.renderer = new PvpQueueRenderer(
      modalMount,
      overlayMount,
      {
        onSelectTeamSize: (sz) => {
          this.state?.setTeamSize(sz);
          this.render();
        },
        onSelectFormat: (fmt) => {
          this.state?.setFormat(fmt);
          this.render();
        },
        onSelectFilter: (flt) => {
          this.state?.setStageFilter(flt);
          this.render();
        },
        onSelectStage: (slug) => {
          this.state?.selectStage(slug);
          this.render();
        },
        onSelectEpicNpc: (npcId) => {
          this.state?.setSelectedEpicNpc(npcId);
          this.render();
        },
        onToggleBan: (slug) => {
          if (!this.state) return;
          const res = this.state.toggleBanStage(slug);
          if (!res.ok && res.reason) {
            this.cb.onLog(`[PVP] ${res.reason}`);
          } else {
            const st = this.state.stagesBySlug.get(slug);
            this.cb.onLog(`[PVP] ${res.banned ? "Vetoed" : "Restored"} stage: ${st?.name ?? slug}`);
          }
          this.render();
        },
        onStartQueue: () => {
          void this.startQueue();
        },
        onCancelQueue: () => {
          void this.cancelQueue();
        },
        onAcceptMatch: () => {
          void this.acceptPendingMatch();
        },
        onDeclineMatch: () => {
          void this.cancelQueue();
        },
        onEnterStage: (slug) => {
          void this.enterStageDirectly(slug);
        },
        onRematch: () => {
          const cur = this.state?.getSnapshot().activeMatch;
          if (cur) {
            void this.enterStageDirectly(cur.stage.slug);
          }
        },
        onReturnToVillage: () => {
          void this.returnToVillage();
        },
        onOpenLobby: () => {
          this.cb.onCloseWindow();
          this.cb.onOpenLobby?.();
        },
        onOpenWindow: () => this.cb.onOpenWindow(),
        onCloseWindow: () => this.cb.onCloseWindow(),
      },
      this.assetBase
    );
  }

  public isLoaded(): boolean {
    return this.state !== null;
  }

  public getManifest(): PvpManifest | null {
    return this.loadedManifest;
  }

  public async ensureLoaded(): Promise<PvpManifest | null> {
    return this.load();
  }

  public async load(): Promise<PvpManifest | null> {
    if (this.loadedManifest && this.state) return this.loadedManifest;
    if (this.loadPromise) return this.loadPromise;
    if (!this.state) {
      this.modalMount.innerHTML =
        `<div class="el-lazy-loading"><span class="el-lazy-spinner" aria-hidden="true"></span><span>Loading PvP Arena stages…</span></div>`;
    }
    this.loadPromise = (async () => {
      try {
        const [resp, epicResp] = await Promise.all([
          fetch(`${this.assetBase}/pvp_manifest.json`),
          fetch(`${this.assetBase}/pvp_epic_npcs_manifest.json`).catch(() => null),
        ]);
        if (!resp.ok) {
          this.cb.onLog(`[PVP] Failed to load pvp_manifest.json (${resp.status})`);
          this.loadPromise = null;
          return null;
        }
        const manifest = (await resp.json()) as PvpManifest;
        let epicList: EpicNpcManifest["epic_npcs"] = [];
        if (epicResp && epicResp.ok) {
          const epicManifest = (await epicResp.json()) as EpicNpcManifest;
          epicList = epicManifest.epic_npcs ?? [];
        }
        this.state = new PvpState(manifest, true, epicList);
        this.loadedManifest = manifest;
        this.state.setFighterEligibility(
          this.pendingEligibility.pvpEligible,
          this.pendingEligibility.restrictionReason
        );
        this.startTickLoop();
        this.render();
        this.cb.onLog(
          `[PVP] Official Arena ready: ${manifest.official_stage_count} stages + ${epicList.length} Epic PvP NPCs (${epicList.map((e) => e.name).join(", ")}). Press P to queue.`
        );
        return manifest;
      } catch (err) {
        this.loadPromise = null;
        this.cb.onLog(`[PVP] Manifest load error: ${String(err)}`);
        return null;
      }
    })();
    return this.loadPromise;
  }

  public setFighterIdentity(
    nickname: string,
    classTitle: string,
    eligibility?: PvpFighterEligibility
  ): void {
    const displayNick = sanitizeBrandText(nickname);
    const displayClass = getClassDisplayName(classTitle);
    this.renderer.setFighterIdentity(displayNick, displayClass);
    if (eligibility) {
      this.pendingEligibility = {
        pvpEligible: eligibility.pvpEligible,
        restrictionReason: eligibility.restrictionReason ?? null,
      };
      const wasSearching = this.state?.getSnapshot().phase === "searching";
      this.state?.setFighterEligibility(
        this.pendingEligibility.pvpEligible,
        this.pendingEligibility.restrictionReason
      );
      if (wasSearching && !this.pendingEligibility.pvpEligible) {
        const sess = this.cb.getOnlineSession();
        if (sess && sess.unitUid > 0) {
          void this.client.cancel(sess.unitUid);
        }
        this.cb.onLog(`[PVP] Queue cancelled — ${displayClass} is disabled from PvP Arena.`);
      }
    }
    this.render();
  }

  public getSnapshot(): PvpQueueSnapshot | null {
    return this.state?.getSnapshot() ?? null;
  }

  public syncEpicNpcClash(
    npcPose: EpicNpcPose,
    redScore: number,
    blueScore: number,
    winner: "red" | "blue" | null
  ): void {
    if (!this.state) return;
    const prevSnap = this.state.getSnapshot();
    const prevHp = prevSnap.epicNpcPose?.hp ?? -1;
    const prevWinner = prevSnap.activeMatch?.winner ?? null;
    this.state.syncEpicNpcClash(npcPose, redScore, blueScore, winner);
    if ((winner && !prevWinner) || (prevHp >= 0 && npcPose.hp !== prevHp)) {
      this.render();
    }
  }

  public render(): void {
    if (!this.state) return;
    this.renderer.render(
      this.state.manifest,
      this.state.getSnapshot(),
      this.state.getFilteredStages(),
      this.state.getSelectedStage(),
      this.state.epicNpcs
    );
  }

  public async startQueue(): Promise<void> {
    if (!this.state) return;
    if (!this.state.isFighterPvpEligible()) {
      this.cb.onLog(
        `[PVP] Blocked: ${this.state.getPvpRestrictionReason() ?? "PvP Arena is disabled for this character."}`
      );
      this.render();
      return;
    }
    const matchType = this.state.getMatchType();
    const mode = this.state.getActiveMode();
    const sess = this.cb.getOnlineSession();
    const res = await this.client.enqueue(sess?.username ?? "", sess?.unitUid ?? 0, matchType);
    const ok = this.state.startQueue({
      serverBacked: res.serverBacked,
      estimatedWaitSecs: res.estimatedWaitSecs,
      queueDepth: res.queueDepth,
    });
    if (ok) {
      this.pollAccum = 0;
      this.heartbeatAccum = 0;
      this.cb.onLog(
        `[PVP] Entered ${mode.label} Queue (${res.serverBacked ? "Live Server Matchmaker" : "Instant Arena Matchmaker"}, est. ~${res.estimatedWaitSecs}s)`
      );
      this.render();
    }
  }

  public async cancelQueue(): Promise<void> {
    if (!this.state) return;
    const sess = this.cb.getOnlineSession();
    if (sess && sess.unitUid > 0) {
      await this.client.cancel(sess.unitUid);
    }
    if (this.state.cancelQueue()) {
      this.cb.onLog("[PVP] Cancelled matchmaking queue.");
      this.render();
    }
  }

  public async acceptPendingMatch(): Promise<void> {
    if (!this.state || this.isTransitioning) return;
    if (!this.state.isFighterPvpEligible()) {
      this.state.cancelQueue();
      this.cb.onLog(
        `[PVP] Blocked: ${this.state.getPvpRestrictionReason() ?? "PvP Arena is disabled for this character."}`
      );
      this.render();
      return;
    }
    const match = this.state.acceptMatch();
    if (!match) return;
    this.render();
    await this.loadAndEnterMatch(match);
  }

  public async enterStageDirectly(slug: string): Promise<void> {
    if (!this.state || this.isTransitioning) return;
    if (!this.state.isFighterPvpEligible()) {
      this.cb.onLog(
        `[PVP] Blocked: ${this.state.getPvpRestrictionReason() ?? "PvP Arena is disabled for this character."}`
      );
      this.render();
      return;
    }
    const match = this.state.enterStageDirectly(slug);
    if (!match) return;
    this.render();
    await this.loadAndEnterMatch(match);
  }

  private async fetchStageLineMap(stage: PvpStageEntry): Promise<PvpStageLineMap> {
    const cached = this.linemapCache.get(stage.slug);
    if (cached) return cached;
    const resp = await fetch(`${this.assetBase}/${stage.linemap_path}`);
    if (!resp.ok) {
      throw new Error(`Failed to fetch LineMap for ${stage.slug}: HTTP ${resp.status}`);
    }
    const lm = (await resp.json()) as PvpStageLineMap;
    this.linemapCache.set(stage.slug, lm);
    return lm;
  }

  private async loadAndEnterMatch(match: PvpActiveMatch): Promise<void> {
    this.isTransitioning = true;
    try {
      this.cb.onCloseWindow();
      this.cb.onLog(`[PVP] Loading Arena Stage: ${match.stage.name} (${match.stage.metrics.segment_count} LineMap segs)...`);
      const linemap = await this.fetchStageLineMap(match.stage);
      await this.cb.onEnterArenaStage(match.stage, linemap, match);
      this.state?.markArenaLoaded();
      this.render();
      this.cb.onLog(
        `[PVP] Entered ${match.stage.name} (${match.mode.label} · Target ${match.winKills} KOs). Press P to switch stages or Exit.`
      );
    } catch (err) {
      this.cb.onLog(`[PVP] Failed to enter ${match.stage.name}: ${String(err)}`);
      this.state?.leaveArena();
      this.render();
    } finally {
      this.isTransitioning = false;
    }
  }

  public async returnToVillage(): Promise<void> {
    if (!this.state || this.isTransitioning) return;
    this.isTransitioning = true;
    try {
      this.cb.onCloseWindow();
      await this.cb.onReturnToVillage();
      this.state.leaveArena();
      this.render();
      this.cb.onLog("[PVP] Returned to Sylphwood Haven.");
    } finally {
      this.isTransitioning = false;
    }
  }

  private startTickLoop(): void {
    if (this.tickTimer !== null) return;
    this.tickTimer = window.setInterval(() => {
      if (!this.state) return;
      const snap = this.state.getSnapshot();
      if (snap.phase === "idle" || snap.phase === "loading") return;

      const dt = 0.25;
      const transition = this.state.tick(dt);
      if (transition === "match_found") {
        const pending = this.state.getSnapshot().pendingMatch;
        this.cb.onLog(`[PVP] MATCH FOUND! Stage: ${pending?.stage.name ?? "Arena"} — Click Accept within 15s!`);
      } else if (transition === "ready_timeout") {
        this.cb.onLog("[PVP] Ready check timed out — returned to idle.");
      }

      // Live server poll & heartbeat while server-backed searching
      if (snap.phase === "searching" && snap.serverBacked) {
        this.pollAccum += dt;
        this.heartbeatAccum += dt;
        const sess = this.cb.getOnlineSession();
        if (sess && sess.unitUid > 0) {
          if (this.pollAccum >= 2.0) {
            this.pollAccum = 0;
            void this.client.pollStatus(sess.unitUid).then((poll) => {
              if (!this.state || this.state.getSnapshot().phase !== "searching") return;
              if (poll.matched) {
                this.state.triggerMatchFound({
                  source: "server",
                  worldId: poll.mapWorldId,
                  matchId: poll.matchId,
                });
                this.render();
              } else if (poll.queueDepth !== undefined && poll.estimatedWaitSecs !== undefined) {
                this.state.updateQueueTelemetry(poll.queueDepth, poll.estimatedWaitSecs);
              }
            });
          }
          if (this.heartbeatAccum >= 10.0) {
            this.heartbeatAccum = 0;
            void this.client.sendHeartbeat(sess.unitUid);
          }
        }
      }

      this.render();
    }, 250);
  }

  public dispose(): void {
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }
}

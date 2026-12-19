/**
 * Mobile-First Interactive Roleplay & Story Rooms UI (`sparringUi.ts`).
 *
 * Complete modern social-RP redesign (IMVU + VRChat + HoYoverse glassmorphic ergonomics)
 * built directly atop our 16 real 3D stages, 8 playable 3D heroes (`SparringRoom3DStage`),
 * live full-width Wardrobe & Cash Shop integration, and unified standard IMVU Chat UI:
 *   1. **Story Rooms Browser (`rp-browser`)**:
 *      - Clean top bar (`✦ STORY ROOMS`, live search, `+ Host Story`, close)
 *      - Horizontal theme filter pills (`All`, `Fantasy & Lore`, `Chill & Hangout`,
 *        `Intrigue & Drama`, `Tavern & Slice of Life`)
 *      - Responsive visual story cards with real 3D stage backdrops, privacy badge,
 *        cast count (`1/4`), Host-authored scenario hook, and 1-tap `Join Story →`
 *   2. **Interactive 3D Roleplay Room (`rp-room`)**:
 *      - Live Scenario / Story Beat bar where the Host sets themes & pushes plot twists
 *        directly into the unified IMVU Chat bubbles (`*story narration*`)
 *      - Mobile-first 2+2 side-by-side live 3D Cast Stage (`226:337` portrait cards with
 *        360° drag-to-spin, live equipped costumes/weapons/accessories, and overhead
 *        `#el-head-bubble` speech bubbles right above your 3D avatar!)
 *      - Compact Center Scene Card (`207:176` backdrop preview, quick `‹ ›` scene cycling,
 *        16-scene visual picker, `✦ Enter 3D Scene`, `⇄ Switch Seat`, `← Leave`)
 *      - Clean bottom bar reserving bottom-left for the unified standard IMVU Chat UI and
 *        bottom-right for `🎒 Wardrobe (I)` & `👗 Stylist (M)`
 */
import type { CharacterRuntimeProfile } from "../characters/types";
import type { EquipSlotId, InventoryItem } from "../inventory/types";
import type { PvpManifest } from "../pvp/types";
import {
  computeSparringCardHeadAnchor,
  SparringRoom3DStage,
} from "../sparring/sparringRoom3DStage";
import {
  ROLEPLAY_THEME_LIST,
  ROLEPLAY_THEMES,
  SPARRING_BOT_PARTNERS,
  SparringRoomState,
} from "../sparring/sparringRoomState";
import type {
  RoleplayThemeId,
  SparringLaunchPayload,
  SparringManifest,
  SparringRoom,
} from "../sparring/types";

export interface SparringUiCallbacks {
  onLaunchStage: (payload: SparringLaunchPayload) => Promise<void>;
  onReturnToTown: () => Promise<void>;
  onOpenOutfits?: () => void;
  onOpenShop?: () => void;
  onStoryNarration?: (line: string) => void;
  onLog: (msg: string) => void;
  onClose: () => void;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class SparringRoomController {
  public readonly state = new SparringRoomState();
  public readonly stage3d: SparringRoom3DStage;
  private readonly mount: HTMLElement;
  private readonly cb: SparringUiCallbacks;
  private readonly assetBase: string;
  private manifestPromise: Promise<SparringManifest | null> | null = null;
  private manifestLoaded = false;
  private windowVisible = false;

  // Interactive modal & popover states
  private createModalOpen = false;
  private mapPickerOpen = false;
  private scenarioModalOpen = false;
  private castMenuOpen = false;

  // Host Story Creator draft state
  private draftTheme: RoleplayThemeId = "fantasy";
  private draftTitle: string = ROLEPLAY_THEMES.fantasy.sampleTitles[0]!;
  private draftScenario: string = ROLEPLAY_THEMES.fantasy.defaultScenario;
  private draftStageSlug = "sander_oasis";
  private draftMaxPlayers: 2 | 4 = 4;

  private feedback = "";
  private feedbackErr = false;
  private launching = false;
  private countdownLabel = "";

  constructor(mount: HTMLElement, cb: SparringUiCallbacks, assetBase = "/staging/assets") {
    this.mount = mount;
    this.cb = cb;
    this.assetBase = assetBase;
    this.stage3d = new SparringRoom3DStage(assetBase);
    this.bindEvents();
    this.render();
  }

  public setWindowVisible(visible: boolean): void {
    this.windowVisible = visible;
    if (!visible) {
      this.stage3d.stop();
      return;
    }
    this.syncStage3D();
  }

  public setPlayerProfile(
    profile: CharacterRuntimeProfile | null,
    equipped?: Partial<Record<EquipSlotId, InventoryItem>>
  ): void {
    this.stage3d.setPlayerProfile(profile);
    if (equipped) {
      this.stage3d.syncPlayerEquipped(equipped);
    }
  }

  public syncPlayerEquipped(equipped: Partial<Record<EquipSlotId, InventoryItem>>): void {
    this.stage3d.syncPlayerEquipped(equipped);
  }

  public setPlayerPreviewOverlay(
    preview: Partial<Record<EquipSlotId, InventoryItem>> | null
  ): void {
    this.stage3d.setPlayerPreviewOverlay(preview);
  }

  public setPlayerAwakened(awakened: boolean): void {
    this.stage3d.setPlayerAwakened(awakened);
  }

  public spinPlayerCard(deltaRad: number): void {
    this.stage3d.spinPlayerCard(deltaRad);
  }

  /** Returns the screen-space anchor right above the player's live 3D head inside their RP Room card. */
  public getPlayerHeadAnchor(): { x: number; headY: number; visible: boolean } {
    if (this.state.view !== "room" || !this.state.getActiveRoom()) {
      return { x: 0, headY: 0, visible: false };
    }
    const vp = this.mount.querySelector<HTMLElement>(
      ".els-pcard-filled.is-me .els-pcard-3d-viewport"
    );
    return computeSparringCardHeadAnchor(vp?.getBoundingClientRect());
  }

  private syncStage3D(): void {
    const active = this.state.getActiveRoom();
    const winOpen =
      typeof document !== "undefined" &&
      Boolean(document.getElementById("win-sparring")?.classList.contains("open"));
    const actuallyVisible = this.windowVisible || winOpen;
    if (!actuallyVisible || this.state.view !== "room" || !active) {
      this.stage3d.stop();
      return;
    }
    const roomEl = this.mount.querySelector<HTMLElement>(".els-spar-room");
    if (!roomEl) {
      this.stage3d.stop();
      return;
    }
    this.stage3d.attachToRoomElement(roomEl);
    this.stage3d.syncParticipants(active.participants);
  }

  public async ensureLoaded(): Promise<SparringManifest | null> {
    if (this.manifestLoaded) return null;
    if (!this.manifestPromise) {
      this.manifestPromise = (async () => {
        try {
          const resp = await fetch(`${this.assetBase}/sparring_manifest.json`);
          if (resp.ok) {
            const manifest = (await resp.json()) as SparringManifest;
            this.state.setStages(manifest.stages);
            this.state.setChannels(manifest.channels);
            this.state.trainingDummy = manifest.training_dummy ?? null;
            this.state.uiSprites = manifest.ui_sprites ?? {};
            this.state.sfx = manifest.sfx ?? {};
            this.manifestLoaded = true;
            this.render();
            return manifest;
          }
          const fallback = await fetch(`${this.assetBase}/pvp_manifest.json`);
          if (!fallback.ok) {
            this.manifestPromise = null;
            return null;
          }
          const pvp = (await fallback.json()) as PvpManifest;
          this.state.setStages(pvp.stages);
          this.manifestLoaded = true;
          this.render();
          return null;
        } catch {
          this.manifestPromise = null;
          return null;
        }
      })();
    }
    return this.manifestPromise;
  }

  private setFeedback(msg: string, isErr = false): void {
    this.feedback = msg;
    this.feedbackErr = isErr;
    this.render();
  }

  public triggerStartHotkey(): void {
    const room = this.state.getActiveRoom();
    if (room && this.state.view === "room" && !this.mapPickerOpen && !this.scenarioModalOpen) {
      void this.launchActiveRoom(room);
    }
  }

  private async launchActiveRoom(room: SparringRoom): Promise<void> {
    if (this.launching) return;
    await this.ensureLoaded();
    const stage = this.state.getStageBySlug(room.stageSlug);
    if (!stage) {
      this.setFeedback("3D scene catalog still loading — please wait.", true);
      return;
    }
    this.launching = true;
    this.mapPickerOpen = false;
    this.scenarioModalOpen = false;
    this.castMenuOpen = false;
    this.countdownLabel = "ENTERING SCENE...";
    this.render();

    try {
      await this.cb.onLaunchStage({
        room,
        stage,
        dummySpec: this.state.trainingDummy,
        startSfxPath: null,
      });
      this.state.inActiveStage = true;
      this.cb.onClose();
    } catch (err) {
      this.setFeedback(
        `Could not enter 3D scene: ${err instanceof Error ? err.message : String(err)}`,
        true
      );
    } finally {
      this.launching = false;
      this.countdownLabel = "";
      this.render();
    }
  }

  private bindEvents(): void {
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", (e) => {
        if (e.key === "F8") {
          const win = document.getElementById("win-sparring");
          if (win?.classList.contains("open") && this.state.view === "room") {
            e.preventDefault();
            this.triggerStartHotkey();
          }
        }
      });
    }

    this.mount.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      if (target.closest("[data-spar-close-all]")) {
        this.createModalOpen = false;
        this.mapPickerOpen = false;
        this.scenarioModalOpen = false;
        this.castMenuOpen = false;
        this.cb.onClose();
        return;
      }

      const themeFilterBtn = target.closest<HTMLButtonElement>("[data-rp-theme-filter]");
      if (themeFilterBtn?.dataset.rpThemeFilter) {
        this.state.filterTheme = themeFilterBtn.dataset.rpThemeFilter as "all" | RoleplayThemeId;
        this.render();
        return;
      }

      if (target.closest("[data-spar-open-create]")) {
        this.createModalOpen = true;
        this.feedback = "";
        this.render();
        return;
      }

      if (target.closest("[data-spar-close-create]")) {
        this.createModalOpen = false;
        this.render();
        return;
      }

      const draftThemeBtn = target.closest<HTMLButtonElement>("[data-rp-draft-theme]");
      if (draftThemeBtn?.dataset.rpDraftTheme) {
        const nextTheme = draftThemeBtn.dataset.rpDraftTheme as RoleplayThemeId;
        this.draftTheme = nextTheme;
        const spec = ROLEPLAY_THEMES[nextTheme];
        this.draftTitle = spec.sampleTitles[0]!;
        this.draftScenario = spec.defaultScenario;
        this.render();
        return;
      }

      if (target.closest("[data-spar-random-title]")) {
        const spec = ROLEPLAY_THEMES[this.draftTheme];
        const nextTitle =
          spec.sampleTitles[Math.floor(Math.random() * spec.sampleTitles.length)]!;
        this.draftTitle = nextTitle;
        const inp = this.mount.querySelector<HTMLInputElement>("#spar-create-title");
        if (inp) inp.value = nextTitle;
        return;
      }

      const maxBtn = target.closest<HTMLButtonElement>("[data-spar-draft-max]");
      if (maxBtn?.dataset.sparDraftMax) {
        this.draftMaxPlayers = Number(maxBtn.dataset.sparDraftMax) === 2 ? 2 : 4;
        this.render();
        return;
      }

      if (target.closest("[data-spar-submit-create]")) {
        const titleInp = this.mount.querySelector<HTMLInputElement>("#spar-create-title");
        const scenInp = this.mount.querySelector<HTMLTextAreaElement>("#rp-create-scenario");
        const passInp = this.mount.querySelector<HTMLInputElement>("#spar-create-pass");
        const stageSel = this.mount.querySelector<HTMLSelectElement>("#rp-create-stage");

        const spec = ROLEPLAY_THEMES[this.draftTheme];
        this.draftTitle = titleInp?.value || this.draftTitle;
        this.draftScenario = scenInp?.value || spec.defaultScenario;
        this.draftStageSlug = stageSel?.value || this.draftStageSlug;

        const res = this.state.createRoom({
          title: this.draftTitle,
          channelId: spec.channelId,
          mode: spec.defaultMode,
          stageSlug: this.draftStageSlug,
          maxPlayers: this.draftMaxPlayers,
          killGoal: 0,
          timeLimitSecs: 0,
          password: passInp?.value ?? "",
          theme: this.draftTheme,
          scenario: this.draftScenario,
        });
        if (!res.ok) {
          this.setFeedback(res.error ?? "Could not host story room.", true);
        } else {
          this.createModalOpen = false;
          this.feedback = "";
          this.cb.onLog(`[STORY] Hosted Room '${res.room?.title}'`);
          if (res.room?.scenario) {
            this.cb.onStoryNarration?.(`[Story]: *${res.room.scenario}*`);
          }
          this.render();
        }
        return;
      }

      const joinCard = target.closest<HTMLElement>("[data-spar-join]");
      if (joinCard?.dataset.sparJoin) {
        const rid = joinCard.dataset.sparJoin;
        const room = this.state.rooms.find((r) => r.id === rid);
        let pass = "";
        if (room?.password && typeof window !== "undefined") {
          pass = window.prompt(`Enter private passcode for "${room.title}":`) ?? "";
        }
        const res = this.state.joinRoom(rid, pass);
        if (!res.ok) {
          this.setFeedback(res.error ?? "Could not join room.", true);
        } else {
          this.feedback = "";
          this.castMenuOpen = false;
          this.scenarioModalOpen = false;
          if (res.room?.scenario) {
            this.cb.onStoryNarration?.(`[Story]: *${res.room.scenario}*`);
          }
          this.render();
        }
        return;
      }

      if (target.closest("[data-spar-leave]")) {
        const wasInStage = this.state.inActiveStage;
        this.mapPickerOpen = false;
        this.scenarioModalOpen = false;
        this.castMenuOpen = false;
        this.state.leaveActiveRoom();
        this.render();
        if (wasInStage) {
          void this.cb.onReturnToTown();
        }
        return;
      }

      if (target.closest("[data-rp-toggle-cast]")) {
        this.castMenuOpen = !this.castMenuOpen;
        this.render();
        return;
      }

      if (target.closest("[data-rp-open-scenario]")) {
        this.scenarioModalOpen = true;
        this.castMenuOpen = false;
        this.render();
        return;
      }

      if (target.closest("[data-rp-close-scenario]")) {
        this.scenarioModalOpen = false;
        this.render();
        return;
      }

      const roomThemeBtn = target.closest<HTMLButtonElement>("[data-rp-room-theme]");
      if (roomThemeBtn?.dataset.rpRoomTheme) {
        this.state.setRoomTheme(roomThemeBtn.dataset.rpRoomTheme as RoleplayThemeId);
        this.render();
        return;
      }

      if (target.closest("[data-rp-save-scenario]")) {
        const inp = this.mount.querySelector<HTMLTextAreaElement>("#rp-edit-scenario");
        const txt = inp?.value ?? "";
        const res = this.state.pushStoryBeat(txt);
        if (!res.ok) {
          this.setFeedback(res.error ?? "Could not update scenario.", true);
        } else {
          this.scenarioModalOpen = false;
          this.feedback = "";
          this.cb.onStoryNarration?.(`[Story]: *${res.room?.scenario}*`);
          this.render();
        }
        return;
      }

      if (target.closest("[data-spar-open-map-picker]")) {
        this.mapPickerOpen = true;
        this.castMenuOpen = false;
        this.render();
        return;
      }

      if (target.closest("[data-spar-close-map-picker]")) {
        this.mapPickerOpen = false;
        this.render();
        return;
      }

      const pickRoomStage = target.closest<HTMLButtonElement>("[data-spar-pick-room-stage]");
      if (pickRoomStage?.dataset.sparPickRoomStage) {
        this.state.setRoomStage(pickRoomStage.dataset.sparPickRoomStage);
        this.mapPickerOpen = false;
        this.render();
        return;
      }

      const stageStep = target.closest<HTMLButtonElement>("[data-spar-stage-step]");
      if (stageStep?.dataset.sparStageStep) {
        this.state.stepRoomStage(Number(stageStep.dataset.sparStageStep) as -1 | 1);
        this.render();
        return;
      }

      if (target.closest("[data-rp-switch-side]")) {
        const res = this.state.togglePlayerTeam();
        if (!res.ok) this.setFeedback(res.error ?? "No open seat on the other side.", true);
        else {
          this.feedback = "";
          this.render();
        }
        return;
      }

      const slotToggle = target.closest<HTMLButtonElement>("[data-spar-slot-toggle]");
      if (slotToggle?.dataset.sparSlotToggle !== undefined) {
        const idx = Number(slotToggle.dataset.sparSlotToggle);
        const res = this.state.toggleSlotLock(idx);
        if (!res.ok) this.setFeedback(res.error ?? "Cannot toggle seat.", true);
        else {
          this.feedback = "";
          this.render();
        }
        return;
      }

      const botBtn = target.closest<HTMLButtonElement>("[data-spar-add-bot]");
      if (botBtn?.dataset.sparAddBot) {
        const res = this.state.addBotPartner(botBtn.dataset.sparAddBot);
        if (!res.ok) this.setFeedback(res.error ?? "All open seats are full.", true);
        else {
          this.feedback = "";
          this.castMenuOpen = false;
          this.render();
        }
        return;
      }

      const kickBtn = target.closest<HTMLButtonElement>("[data-spar-kick]");
      if (kickBtn?.dataset.sparKick) {
        this.state.removeParticipant(kickBtn.dataset.sparKick);
        this.render();
        return;
      }

      if (target.closest("[data-spar-open-outfits]")) {
        this.cb.onOpenOutfits?.();
        return;
      }

      if (target.closest("[data-spar-open-shop]")) {
        this.cb.onOpenShop?.();
        return;
      }

      if (target.closest("[data-spar-launch]")) {
        const room = this.state.getActiveRoom();
        if (room) void this.launchActiveRoom(room);
      }
    });

    this.mount.addEventListener("input", (e) => {
      const target = e.target as HTMLInputElement | HTMLTextAreaElement | null;
      if (!target) return;
      if (target.id === "rp-browser-search") {
        this.state.searchQuery = target.value;
        const pos = (target as HTMLInputElement).selectionStart;
        this.render();
        const fresh = this.mount.querySelector<HTMLInputElement>("#rp-browser-search");
        if (fresh) {
          fresh.focus();
          if (pos !== null) fresh.setSelectionRange(pos, pos);
        }
      } else if (target.id === "spar-create-title") {
        this.draftTitle = target.value;
      } else if (target.id === "rp-create-scenario") {
        this.draftScenario = target.value;
      }
    });

    // Interactive 360° 3D Avatar Turntable Drag + Tap-to-Pose on any occupied Cast Card!
    this.mount.addEventListener("pointerdown", (e) => {
      const target = e.target as HTMLElement | null;
      const vp = target?.closest<HTMLElement>(".els-pcard-3d-viewport[data-slot-idx]");
      if (!vp) return;
      const idx = Number(vp.dataset.slotIdx);
      if (this.stage3d.beginCardDrag(idx, e.clientX)) {
        vp.setPointerCapture?.(e.pointerId);
      }
    });
    this.mount.addEventListener("pointermove", (e) => {
      this.stage3d.moveCardDrag(e.clientX);
    });
    const finishDrag = () => this.stage3d.endCardDrag();
    this.mount.addEventListener("pointerup", finishDrag);
    this.mount.addEventListener("pointercancel", finishDrag);
  }

  public render(): void {
    const active = this.state.getActiveRoom();
    if (active && this.state.view !== "room") {
      this.state.view = "room";
    }
    if (this.state.view === "room" && active) {
      this.mount.innerHTML = this.renderMobileRoleplayRoom(active);
      this.syncStage3D();
      return;
    }
    this.stage3d.stop();
    this.mount.innerHTML = this.renderMobileStoryBrowser();
  }

  private resolveStageThumbnail(stageSlug: string): { name: string; thumb: string } {
    if (stageSlug === "random") {
      return {
        name: "Surprise Scene",
        thumb: `${this.assetBase}/pvp/ui/thumb_arena_default.png`,
      };
    }
    const st = this.state.stages.find((s) => s.slug === stageSlug);
    return {
      name: st?.name ?? stageSlug.replace(/_/g, " "),
      thumb: st?.thumbnail_path
        ? `${this.assetBase}/${st.thumbnail_path}`
        : `${this.assetBase}/pvp/ui/thumb_arena_default.png`,
    };
  }

  /** SCREEN 1: Mobile-First Interactive Roleplay & Story Room Browser */
  private renderMobileStoryBrowser(): string {
    const rooms = this.state.getRoleplayRooms();
    const totalRooms = this.state.rooms.length;

    const themePillsHtml = [
      `<button type="button" class="rp-theme-pill ${this.state.filterTheme === "all" ? "is-active" : ""}" data-rp-theme-filter="all">✨ All Stories <span>${totalRooms}</span></button>`,
      ...ROLEPLAY_THEME_LIST.map((t) => {
        const cnt = this.state.rooms.filter((r) => r.theme === t.id).length;
        return `<button type="button" class="rp-theme-pill ${this.state.filterTheme === t.id ? "is-active" : ""}" style="--rp-accent:${t.accent}" data-rp-theme-filter="${t.id}">${t.icon} ${escapeHtml(t.shortLabel)} <span>${cnt}</span></button>`;
      }),
    ].join("");

    const cardsHtml =
      rooms.length === 0
        ? `<div class="rp-empty-state">
            <div class="rp-empty-ico">🎭</div>
            <div class="rp-empty-title">No Matching Story Rooms</div>
            <div class="rp-empty-sub">Start a new interactive storyline with your own theme, backdrop, and cast!</div>
            <button type="button" class="rp-host-btn" data-spar-open-create>+ Host a Story</button>
          </div>`
        : rooms
            .map((r) => {
              const theme = ROLEPLAY_THEMES[r.theme] ?? ROLEPLAY_THEMES.fantasy;
              const openCap = this.state.getOpenCapacity(r);
              const { name: sceneName, thumb } = this.resolveStageThumbnail(r.stageSlug);
              return `
                <article class="rp-story-card" style="--rp-accent:${theme.accent}" data-spar-join="${r.id}" role="button" tabindex="0">
                  <div class="rp-card-banner">
                    <img src="${thumb}" alt="${escapeHtml(sceneName)}" loading="lazy" />
                    <div class="rp-card-banner-top">
                      <span class="rp-badge-theme">${theme.icon} ${escapeHtml(theme.shortLabel)}</span>
                      <div class="rp-card-badges-right">
                        <span class="rp-badge-privacy ${r.password ? "is-private" : ""}">${r.password ? "🔒 Private" : "🌐 Open"}</span>
                        <span class="rp-badge-cast">👥 ${r.participants.length}/${openCap}</span>
                      </div>
                    </div>
                    <span class="rp-badge-scene">📍 ${escapeHtml(sceneName)}</span>
                  </div>
                  <div class="rp-card-body">
                    <h3 class="rp-card-title">${escapeHtml(r.title)}</h3>
                    <p class="rp-card-scenario">“${escapeHtml(r.scenario)}”</p>
                    <div class="rp-card-foot">
                      <span class="rp-card-host">Hosted by <b>${escapeHtml(r.hostName)}</b></span>
                      <span class="rp-card-join">Join Story →</span>
                    </div>
                  </div>
                </article>`;
            })
            .join("");

    return `
      <div class="els-spar-screen rp-browser-screen">
        <header class="rp-top-bar">
          <div class="rp-brand">
            <span class="rp-brand-spark">✦</span>
            <span class="rp-brand-title">STORY ROOMS</span>
            <span class="rp-brand-sub">${totalRooms} Live</span>
          </div>
          <div class="rp-search-wrap">
            <input id="rp-browser-search" class="rp-search-inp" type="search" placeholder="Search stories, themes, scenes..." value="${escapeHtml(this.state.searchQuery)}" aria-label="Search Story Rooms" />
          </div>
          <div class="rp-top-acts">
            <button type="button" class="rp-host-btn" data-spar-open-create>+ Host Story</button>
            <button type="button" class="rp-close-btn" data-spar-close-all aria-label="Close Story Rooms">✕</button>
          </div>
        </header>

        <nav class="rp-theme-bar" aria-label="Roleplay Themes">${themePillsHtml}</nav>

        ${this.feedback ? `<div class="rp-toast ${this.feedbackErr ? "is-err" : ""}">${escapeHtml(this.feedback)}</div>` : ""}

        <main class="rp-browser-scroll">
          <div class="rp-story-grid">${cardsHtml}</div>
        </main>

        ${this.createModalOpen ? this.renderHostStoryModal() : ""}
      </div>
    `;
  }

  /** SCREEN 2: Mobile-First Interactive 3D Roleplay Room */
  private renderMobileRoleplayRoom(room: SparringRoom): string {
    const isHost = this.state.isPlayerHost();
    const theme = ROLEPLAY_THEMES[room.theme] ?? ROLEPLAY_THEMES.fantasy;
    const stage =
      room.stageSlug === "random"
        ? null
        : this.state.stages.find((s) => s.slug === room.stageSlug) ?? this.state.stages[0];
    const stageIdx = stage ? this.state.stages.findIndex((s) => s.slug === stage.slug) + 1 : 0;
    const openCap = this.state.getOpenCapacity(room);

    const renderCastCard = (slotIdx: number) => {
      const occ = room.participants.find((p) => p.slotIndex === slotIdx);
      if (!occ) {
        const locked = Boolean(room.slotLocked[slotIdx]);
        return `
          <button type="button" class="els-pcard rp-seat-empty ${locked ? "is-private" : "is-open"}"
            ${isHost ? `data-spar-slot-toggle="${slotIdx}"` : "disabled"}
            title="${isHost ? (locked ? "Tap to Open Seat" : "Tap to Make Seat Private") : ""}">
            <span class="rp-seat-ico">${locked ? "🔒" : "✦"}</span>
            <span class="rp-seat-title">${locked ? "Private Seat" : "Open Seat"}</span>
            <span class="rp-seat-sub">${isHost ? (locked ? "Tap to open" : "Tap to lock") : locked ? "Closed by host" : "Waiting for cast..."}</span>
          </button>`;
      }
      const alreadyLoaded = this.stage3d.isSlotLoaded(slotIdx);
      return `
        <div class="els-pcard els-pcard-filled rp-cast-card ${occ.isPlayer ? "is-me" : ""}" data-slot-card="${slotIdx}">
          <div class="rp-card-aura" aria-hidden="true"></div>
          ${occ.isHost ? `<span class="rp-host-crown">👑 Host</span>` : ""}
          <div class="els-pcard-3d-viewport${alreadyLoaded ? " is-3d-ready" : ""}" data-slot-idx="${slotIdx}" title="Drag to spin 360° · Tap to react">
            <span class="els-pcard-3d-loading" aria-hidden="true">Loading 3D…</span>
          </div>
          <div class="els-pcard-footer-stack">
            <div class="els-pcard-plate rp-cast-plate">
              <div class="els-pcard-name-row">
                <span class="els-pcard-nick">${escapeHtml(occ.nickname)}</span>
                <div class="els-pcard-plate-acts">
                  ${
                    occ.isPlayer
                      ? `<button type="button" class="els-pcard-wardrobe" data-spar-open-outfits title="Open Wardrobe (I)">👗</button>`
                      : ""
                  }
                  ${
                    isHost && !occ.isPlayer
                      ? `<button type="button" class="els-pcard-kick" data-spar-kick="${occ.id}" title="Remove from scene">✕</button>`
                      : ""
                  }
                </div>
              </div>
              <div class="els-pcard-sub-row">
                <span class="els-pcard-cls">${escapeHtml(occ.classTitle)}</span>
              </div>
            </div>
          </div>
        </div>`;
    };

    return `
      <div class="els-spar-screen els-spar-room rp-room-screen" style="--rp-accent:${theme.accent}">
        <!-- TOP STORY HEADER -->
        <header class="rp-room-header">
          <div class="rp-room-title-group">
            <span class="rp-badge-theme">${theme.icon} ${escapeHtml(theme.shortLabel)}</span>
            <span class="rp-room-lock">${room.password ? "🔒" : "🌐"}</span>
            <span class="rp-room-title">${escapeHtml(room.title)}</span>
            <span class="rp-room-cast-cnt">👥 ${room.participants.length}/${openCap}</span>
          </div>
          <div class="rp-room-header-acts">
            ${
              isHost
                ? `
              <button type="button" class="rp-hdr-pill" data-rp-open-scenario title="Edit Storyline, Theme & Push Plot Twist">📖 Scenario</button>
              <div class="rp-cast-dropdown-wrap">
                <button type="button" class="rp-hdr-pill is-cast ${this.castMenuOpen ? "is-open" : ""}" data-rp-toggle-cast title="Invite NPC Cast Partner">+ Cast ▾</button>
                ${
                  this.castMenuOpen
                    ? `<div class="rp-cast-popover">
                        <div class="rp-cast-pop-head">Invite Scene Cast</div>
                        ${SPARRING_BOT_PARTNERS.map(
                          (b) =>
                            `<button type="button" class="rp-cast-opt" data-spar-add-bot="${b.id}">+ ${escapeHtml(b.nickname)} <span>${escapeHtml(b.classTitle)}</span></button>`
                        ).join("")}
                      </div>`
                    : ""
                }
              </div>`
                : ""
            }
          </div>
        </header>

        <!-- LIVE INTERACTIVE SCENARIO RIBBON -->
        <div class="rp-scenario-ribbon">
          <span class="rp-scenario-tag">📖 STORY</span>
          <span class="rp-scenario-text">“${escapeHtml(room.scenario)}”</span>
          ${isHost ? `<button type="button" class="rp-scenario-edit-btn" data-rp-open-scenario>✎ Edit</button>` : ""}
        </div>

        <!-- MAIN 2+2 LIVE 3D CAST STAGE + CENTER SCENE CARD -->
        <div class="els-room-grid rp-stage-grid">
          <div class="els-team-box rp-cast-wing is-left">
            ${[0, 1].map(renderCastCard).join("")}
          </div>

          <div class="els-comic-card els-center-panel rp-scene-card">
            <div class="els-stage-zone">
              <div class="els-map-preview">
                <button type="button" class="els-map-hit" data-spar-open-map-picker ${!isHost ? "disabled" : ""} title="${isHost ? "Choose 3D Scene Backdrop" : "Active Scene Backdrop"}">
                  <div class="els-map-head">
                    <span class="els-map-label">${room.stageSlug === "random" ? "Surprise Scene" : escapeHtml(stage?.name ?? room.stageSlug)}</span>
                    <span class="els-map-badge">${room.stageSlug === "random" ? "ALL" : `${Math.max(1, stageIdx)}/${Math.max(1, this.state.stages.length)}`}</span>
                  </div>
                  ${
                    room.stageSlug === "random"
                      ? `<div class="els-all-random-art is-mini"><b>STORY</b><span>SCENE</span></div>`
                      : `<img class="els-map-thumb" src="${this.assetBase}/${stage?.thumbnail_path ?? "pvp/ui/thumb_arena_default.png"}" alt="${escapeHtml(stage?.name ?? "")}" />`
                  }
                  ${isHost ? `<span class="els-map-picker-pill">🗺 Change Scene ▾</span>` : ""}
                </button>
                ${
                  isHost
                    ? `
                  <button type="button" class="els-map-cycle is-prev" data-spar-stage-step="-1" aria-label="Previous Scene">‹</button>
                  <button type="button" class="els-map-cycle is-next" data-spar-stage-step="1" aria-label="Next Scene">›</button>`
                    : ""
                }
              </div>
            </div>

            <div class="els-action-dock rp-scene-actions">
              <button type="button" class="rp-enter-scene-btn" data-spar-launch ${this.launching ? "disabled" : ""} title="Enter Live 3D Scene (F8)">
                <span>${this.launching ? escapeHtml(this.countdownLabel || "LOADING...") : "✦ Enter 3D Scene"}</span>
              </button>
              <div class="rp-sub-actions">
                <button type="button" class="rp-ghost-btn" data-rp-switch-side title="Move to the other side of the stage">⇄ Switch Side</button>
                <button type="button" class="rp-leave-btn" data-spar-leave title="Return to Story Rooms">← Leave</button>
              </div>
            </div>
          </div>

          <div class="els-team-box rp-cast-wing is-right">
            ${[2, 3].map(renderCastCard).join("")}
          </div>
        </div>

        <!-- BOTTOM-RIGHT COMPACT WARDROBE SHORTCUTS (Unified Standard IMVU Chat UI sits cleanly on bottom-left!) -->
        <div class="els-room-dock">
          <div class="els-dock-actions">
            <button type="button" class="els-dock-btn is-accent" data-spar-open-outfits title="Open Wardrobe (I)">🎒 Wardrobe (I)</button>
            <button type="button" class="els-dock-btn is-shop" data-spar-open-shop title="Open Fashion Stylist (M)">👗 Stylist (M)</button>
          </div>
        </div>

        ${this.feedback ? `<div class="els-room-toast ${this.feedbackErr ? "is-err" : ""}">${escapeHtml(this.feedback)}</div>` : ""}
        ${this.mapPickerOpen ? this.renderSelectSceneModal(room) : ""}
        ${this.scenarioModalOpen ? this.renderEditScenarioModal(room) : ""}
      </div>
    `;
  }

  /** SCREEN 3: Mobile-First `Host a Story` Modal */
  private renderHostStoryModal(): string {
    return `
      <div class="els-modal-backdrop">
        <div class="rp-modal-card">
          <div class="rp-modal-head">
            <span class="rp-modal-title">✦ Host a Story Room</span>
            <button type="button" class="rp-close-btn" data-spar-close-create aria-label="Close">✕</button>
          </div>
          <div class="rp-modal-body">
            <label class="rp-field-lbl">Story Theme</label>
            <div class="rp-modal-themes">
              ${ROLEPLAY_THEME_LIST.map(
                (t) =>
                  `<button type="button" class="rp-theme-pill ${this.draftTheme === t.id ? "is-active" : ""}" style="--rp-accent:${t.accent}" data-rp-draft-theme="${t.id}">${t.icon} ${escapeHtml(t.shortLabel)}</button>`
              ).join("")}
            </div>

            <label class="rp-field-lbl" for="spar-create-title">Room Title</label>
            <div class="rp-inline-row">
              <input id="spar-create-title" class="rp-inp" maxlength="32" placeholder="Name your story lounge..." value="${escapeHtml(this.draftTitle)}" />
              <button type="button" class="rp-ghost-btn" data-spar-random-title title="Random Story Idea">🎲</button>
            </div>

            <label class="rp-field-lbl" for="rp-create-scenario">Interactive Scenario / Opening Hook</label>
            <textarea id="rp-create-scenario" class="rp-textarea" rows="2" maxlength="180" placeholder="Set the scene, mood, or opening prompt for your guests...">${escapeHtml(this.draftScenario)}</textarea>

            <div class="rp-two-col">
              <div class="rp-col-field">
                <label class="rp-field-lbl" for="rp-create-stage">3D Scene Backdrop</label>
                <select id="rp-create-stage" class="rp-inp">
                  <option value="random" ${this.draftStageSlug === "random" ? "selected" : ""}>✨ Surprise Scene</option>
                  ${this.state.stages
                    .map(
                      (st) =>
                        `<option value="${st.slug}" ${this.draftStageSlug === st.slug ? "selected" : ""}>${escapeHtml(st.name)}</option>`
                    )
                    .join("")}
                </select>
              </div>
              <div class="rp-col-field">
                <label class="rp-field-lbl" for="spar-create-pass">Private Passcode (Optional)</label>
                <input id="spar-create-pass" class="rp-inp" maxlength="12" placeholder="Leave blank for Open" />
              </div>
            </div>

            <div class="rp-size-row">
              <span class="rp-field-lbl">Room Size</span>
              <div class="rp-size-pills">
                <button type="button" class="rp-ghost-btn ${this.draftMaxPlayers === 2 ? "is-picked" : ""}" data-spar-draft-max="2">1-on-1 Private (2)</button>
                <button type="button" class="rp-ghost-btn ${this.draftMaxPlayers === 4 ? "is-picked" : ""}" data-spar-draft-max="4">Group Story (4)</button>
              </div>
            </div>

            <div class="rp-modal-foot">
              <button type="button" class="rp-ghost-btn" data-spar-close-create>Cancel</button>
              <button type="button" class="rp-host-btn" data-spar-submit-create>✦ Open Story Room</button>
            </div>
          </div>
        </div>
      </div>`;
  }

  /** Host Live Storyteller Modal: Update Scenario, Switch Theme & Broadcast Plot Beat into Chat */
  private renderEditScenarioModal(room: SparringRoom): string {
    return `
      <div class="els-modal-backdrop">
        <div class="rp-modal-card">
          <div class="rp-modal-head">
            <span class="rp-modal-title">📖 Live Storyteller · Scenario &amp; Theme</span>
            <button type="button" class="rp-close-btn" data-rp-close-scenario aria-label="Close">✕</button>
          </div>
          <div class="rp-modal-body">
            <label class="rp-field-lbl">Active Room Theme</label>
            <div class="rp-modal-themes">
              ${ROLEPLAY_THEME_LIST.map(
                (t) =>
                  `<button type="button" class="rp-theme-pill ${room.theme === t.id ? "is-active" : ""}" style="--rp-accent:${t.accent}" data-rp-room-theme="${t.id}">${t.icon} ${escapeHtml(t.shortLabel)}</button>`
              ).join("")}
            </div>
            <label class="rp-field-lbl" for="rp-edit-scenario">Scene Prompt / Next Plot Beat (broadcasts into Room Chat)</label>
            <textarea id="rp-edit-scenario" class="rp-textarea" rows="3" maxlength="180" placeholder="Describe what happens next in the story...">${escapeHtml(room.scenario)}</textarea>
            <div class="rp-modal-foot">
              <button type="button" class="rp-ghost-btn" data-rp-close-scenario>Cancel</button>
              <button type="button" class="rp-host-btn" data-rp-save-scenario>✦ Update &amp; Narrate</button>
            </div>
          </div>
        </div>
      </div>`;
  }

  /** Visual 16-Scene Backdrop Picker Modal */
  private renderSelectSceneModal(room: SparringRoom): string {
    return `
      <div class="els-modal-backdrop">
        <div class="rp-modal-card rp-scene-modal">
          <div class="rp-modal-head">
            <span class="rp-modal-title">🗺 Choose 3D Scene Backdrop (${this.state.stages.length} Locations)</span>
            <button type="button" class="rp-close-btn" data-spar-close-map-picker aria-label="Close">✕</button>
          </div>
          <div class="rp-modal-body">
            <div class="spar-stage-grid els-map-grid">
              <button type="button" class="spar-pick-stage spar-pick-random ${room.stageSlug === "random" ? "active" : ""}" data-spar-pick-room-stage="random">
                <div class="els-all-random-art is-mini"><b>STORY</b><span>RANDOM</span></div>
                <span>Surprise Scene</span>
              </button>
              ${this.state.stages
                .map((st) => {
                  const thumb = st.thumbnail_path
                    ? `${this.assetBase}/${st.thumbnail_path}`
                    : `${this.assetBase}/pvp/ui/thumb_arena_default.png`;
                  return `
                    <button type="button" class="spar-pick-stage ${room.stageSlug === st.slug ? "active" : ""}" data-spar-pick-room-stage="${st.slug}">
                      <div class="spar-thumb-wrap">
                        <img src="${thumb}" alt="${escapeHtml(st.name)}" loading="lazy" />
                      </div>
                      <span>${escapeHtml(st.name)}</span>
                    </button>`;
                })
                .join("")}
            </div>
          </div>
        </div>
      </div>`;
  }
}

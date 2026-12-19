/**
 * Authentic Elsword Sparring Area Channel Lobby & 4v4 Card Room UI (`sparringUi.ts`).
 *
 * Pixel-faithful restoration of classic Season 2 Elsword's two Sparring screens using
 * 100% extracted KOM artwork (`staging/assets/sparring/ui/*.png`):
 *   1. **Sparring Area Channel Lobby** (`DLG_UI_PvP_Lobby_BG` + `UI_NPC_CAMILLA` + `DLG_UI_PVP_NEW`):
 *      - Full-screen Camilla Dojo wooden background (`dojo_bg.png`) + Camilla 2D portrait (`camilla_portrait.png`)
 *      - Camilla speech box ("Put up a good fight! I've got my eye on you.") + Exit button
 *      - Left Channel Sidebar (`Free Channel` with "No rewards for winning or losing" tooltip,
 *        `Play Channel`, `Training Channel`, `Competition Channel`)
 *      - Top Mode Tabs (`All | Team Match | Team D. Match | Survival`) + 5 Quick-Join pills
 *        (`Team-Match Item/Power`, `Team Death Match Item/Power`, `Survival Item`)
 *      - 2-Column Room Table (12 slots/page, `Lock | Status | Gameplay | Mode | Player(s) | Kills | Room name`),
 *        pagination (`◀ 1/1 ▶`), Free Training shortcut & `Create a room` modal
 *   2. **4v4 Card Sparring Room** (`DLG_PVP_Room_Team_Back` + `DLG_PVP_Room_Character_Slot` + `DLG_PVP_Room_Now_Map`):
 *      - Full-screen pink/crimson comic backdrop (`room_bg.png`) + Mode & locked Room Title banner
 *      - Red Team (top 4 vertical cards) & Blue Team (bottom 4 vertical cards) using authentic
 *        `slot_wait.png`, `slot_close.png`, pastel `card_bg_<hero>.png`, and `badge_room_master.png`
 *      - Top-right `Battle Options` cream polka-dot card (`Mode`, `Kills`, `Playtime` with `arrow_left/right.png`,
 *        glossy `btn_red.png` / `btn_blue.png`, and `btn_start.png` `Start [F8]`)
 *      - Bottom-left Map card (`Randomize All` / real stage DDS thumbnail, `btn_map_select.png`, `btn_exit.png`)
 *        opening the authentic 16-stage Map Picker modal!
 */
import type { CharacterRuntimeProfile } from "../characters/types";
import type { EquipSlotId, InventoryItem } from "../inventory/types";
import type { PvpManifest } from "../pvp/types";
import { SparringRoom3DStage } from "../sparring/sparringRoom3DStage";
import {
  KOG_DEFAULT_ROOM_TITLES,
  SPARRING_BOT_PARTNERS,
  SPARRING_KILL_PRESETS,
  SPARRING_MODE_META,
  SPARRING_TIME_PRESETS,
  SparringRoomState,
} from "../sparring/sparringRoomState";
import type {
  SparringChannelId,
  SparringLaunchPayload,
  SparringManifest,
  SparringMode,
  SparringRoom,
} from "../sparring/types";

export interface SparringUiCallbacks {
  onLaunchStage: (payload: SparringLaunchPayload) => Promise<void>;
  onReturnToTown: () => Promise<void>;
  onOpenOutfits?: () => void;
  onOpenShop?: () => void;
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

function formatTimeSecs(secs: number): string {
  if (secs <= 0) return "∞";
  return `${secs}`;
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

  // Create Room modal & Select Map modal overlay states
  private createModalOpen = false;
  private mapPickerOpen = false;
  private chatOpen = false;

  // Create form draft state (DLG_Create_PVP_Room — mobile-first 2v2 max)
  private draftTitle = KOG_DEFAULT_ROOM_TITLES[0]!;
  private draftMode: SparringMode = "team_death_match";
  private draftStageSlug = "random";
  private draftMaxPlayers: 2 | 4 = 4;
  private draftKills = 4;
  private draftTimeSecs = 500;
  private draftItems = true;
  private draftNormalized = true;
  private draftIntrude = false;
  private draftObserver = false;

  private camillaLine = "Put up a good fight! I've got my eye on you.";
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

  /** Controls GPU loop lifecycle — suspends 3D card rendering completely when `#win-sparring` is closed. */
  public setWindowVisible(visible: boolean): void {
    this.windowVisible = visible;
    if (!visible) {
      this.stage3d.stop();
      return;
    }
    this.syncStage3D();
  }

  /** Syncs active player hero profile + equipped wardrobe into the live 3D Sparring Room card. */
  public setPlayerProfile(
    profile: CharacterRuntimeProfile | null,
    equipped?: Partial<Record<EquipSlotId, InventoryItem>>
  ): void {
    this.stage3d.setPlayerProfile(profile);
    if (equipped) {
      this.stage3d.syncPlayerEquipped(equipped);
    }
  }

  /** Instant live 3D outfit sync whenever the player equips/unequips items in Bag or Cash Shop. */
  public syncPlayerEquipped(equipped: Partial<Record<EquipSlotId, InventoryItem>>): void {
    this.stage3d.syncPlayerEquipped(equipped);
  }

  /** Live Cash Shop / Zenith Fashion Stylist try-on overlay directly inside the player's 3D room card! */
  public setPlayerPreviewOverlay(
    preview: Partial<Record<EquipSlotId, InventoryItem>> | null
  ): void {
    this.stage3d.setPlayerPreviewOverlay(preview);
  }

  public setPlayerAwakened(awakened: boolean): void {
    this.stage3d.setPlayerAwakened(awakened);
    if (this.state.view === "room") {
      this.render();
    }
  }

  public spinPlayerCard(deltaRad: number): void {
    this.stage3d.spinPlayerCard(deltaRad);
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

  private uiUrl(key: string, fallback = ""): string {
    const rel = this.state.uiSprites[key];
    return rel ? `${this.assetBase}/${rel}` : fallback ? `${this.assetBase}/${fallback}` : "";
  }

  private setFeedback(msg: string, isErr = false): void {
    this.feedback = msg;
    this.feedbackErr = isErr;
    this.camillaLine = msg;
    this.render();
  }

  public triggerStartHotkey(): void {
    const room = this.state.getActiveRoom();
    if (room && this.state.view === "room" && !this.mapPickerOpen) {
      void this.launchActiveRoom(room);
    }
  }

  private async launchActiveRoom(room: SparringRoom): Promise<void> {
    if (this.launching) return;
    await this.ensureLoaded();
    const stage = this.state.getStageBySlug(room.stageSlug);
    if (!stage) {
      this.setFeedback("Sparring stage manifest still loading — please wait.", true);
      return;
    }
    this.launching = true;
    this.mapPickerOpen = false;
    if (room.mode !== "free_training") {
      for (const step of ["3", "2", "1", "FIGHT!"]) {
        this.countdownLabel = step;
        this.render();
        await new Promise((r) => setTimeout(r, step === "FIGHT!" ? 160 : 200));
      }
    } else {
      this.countdownLabel = "ENTERING...";
      this.render();
    }

    try {
      await this.cb.onLaunchStage({
        room,
        stage,
        dummySpec: this.state.trainingDummy,
        startSfxPath: this.state.sfx.start ?? null,
      });
      this.state.inActiveStage = true;
      this.cb.onClose();
    } catch (err) {
      this.setFeedback(
        `Failed to launch stage: ${err instanceof Error ? err.message : String(err)}`,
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
        this.cb.onClose();
        return;
      }

      const chBtn = target.closest<HTMLButtonElement>("[data-spar-channel]");
      if (chBtn?.dataset.sparChannel) {
        const cid = chBtn.dataset.sparChannel as SparringChannelId;
        this.state.setActiveChannel(cid);
        this.state.page = 1;
        const ch = this.state.getActiveChannel();
        this.draftNormalized = ch.default_normalized;
        this.draftItems = ch.default_item_mode;
        this.camillaLine = ch.description;
        this.feedback = "";
        this.render();
        return;
      }

      const filterBtn = target.closest<HTMLButtonElement>("[data-spar-filter]");
      if (filterBtn?.dataset.sparFilter) {
        this.state.filterMode = filterBtn.dataset.sparFilter as "all" | SparringMode;
        this.state.page = 1;
        this.render();
        return;
      }

      // Authentic Screenshot #1 top-right Quick-Join Mode pills!
      const qjRuleBtn = target.closest<HTMLButtonElement>("[data-spar-qj-mode]");
      if (qjRuleBtn?.dataset.sparQjMode) {
        const mode = qjRuleBtn.dataset.sparQjMode as SparringMode;
        const items = qjRuleBtn.dataset.sparQjItems === "1";
        const res = this.state.quickJoinByRule(mode, items);
        if (!res.ok) this.setFeedback(res.error ?? "Could not join room.", true);
        else {
          this.createModalOpen = false;
          this.mapPickerOpen = false;
          this.feedback = "";
          this.render();
        }
        return;
      }

      if (target.closest("[data-spar-quick-training]")) {
        const res = this.state.createQuickFreeTraining();
        if (res.ok && res.room) {
          this.cb.onLog(`[SPARRING] Entered Camilla's Free Training Room #${res.room.roomNumber}`);
          void this.launchActiveRoom(res.room);
        }
        return;
      }

      const pageStep = target.closest<HTMLButtonElement>("[data-spar-page-step]");
      if (pageStep?.dataset.sparPageStep) {
        const total = Math.max(1, Math.ceil(this.state.getFilteredRooms(false).length / 12));
        this.state.page = Math.max(1, Math.min(total, this.state.page + Number(pageStep.dataset.sparPageStep)));
        this.render();
        return;
      }

      if (target.closest("[data-spar-open-create]")) {
        const ch = this.state.getActiveChannel();
        this.draftNormalized = ch.default_normalized;
        this.draftItems = ch.default_item_mode;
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

      if (target.closest("[data-spar-open-map-picker]")) {
        this.mapPickerOpen = true;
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

      if (target.closest("[data-spar-random-title]")) {
        const next =
          KOG_DEFAULT_ROOM_TITLES[Math.floor(Math.random() * KOG_DEFAULT_ROOM_TITLES.length)]!;
        this.draftTitle = next;
        const inp = this.mount.querySelector<HTMLInputElement>("#spar-create-title");
        if (inp) inp.value = next;
        return;
      }

      const modeBtn = target.closest<HTMLButtonElement>("[data-spar-draft-mode]");
      if (modeBtn?.dataset.sparDraftMode) {
        const mode = modeBtn.dataset.sparDraftMode as SparringMode;
        this.draftMode = mode;
        const meta = SPARRING_MODE_META[mode];
        this.draftKills = meta.defaultKills;
        this.draftTimeSecs = meta.defaultTimeSecs;
        if (mode === "free_training") this.draftStageSlug = "training_room";
        this.render();
        return;
      }

      const maxBtn = target.closest<HTMLButtonElement>("[data-spar-draft-max]");
      if (maxBtn?.dataset.sparDraftMax) {
        this.draftMaxPlayers = (Number(maxBtn.dataset.sparDraftMax) === 2 ? 2 : 4);
        this.render();
        return;
      }

      const killStep = target.closest<HTMLButtonElement>("[data-spar-draft-kill-step]");
      if (killStep?.dataset.sparDraftKillStep) {
        const presets = SPARRING_KILL_PRESETS[this.draftMode];
        if (presets.length > 1) {
          const cur = presets.indexOf(this.draftKills);
          const d = Number(killStep.dataset.sparDraftKillStep);
          this.draftKills = presets[((cur < 0 ? 0 : cur) + d + presets.length) % presets.length]!;
          this.render();
        }
        return;
      }

      const timeStep = target.closest<HTMLButtonElement>("[data-spar-draft-time-step]");
      if (timeStep?.dataset.sparDraftTimeStep && this.draftMode !== "free_training") {
        const cur = SPARRING_TIME_PRESETS.indexOf(this.draftTimeSecs);
        const d = Number(timeStep.dataset.sparDraftTimeStep);
        this.draftTimeSecs =
          SPARRING_TIME_PRESETS[
            ((cur < 0 ? 2 : cur) + d + SPARRING_TIME_PRESETS.length) % SPARRING_TIME_PRESETS.length
          ]!;
        this.render();
        return;
      }

      if (target.closest("[data-spar-submit-create]")) {
        const titleInp = this.mount.querySelector<HTMLInputElement>("#spar-create-title");
        const passInp = this.mount.querySelector<HTMLInputElement>("#spar-create-pass");
        const itemsChk = this.mount.querySelector<HTMLInputElement>("#spar-create-items");
        const normChk = this.mount.querySelector<HTMLInputElement>("#spar-create-norm");
        const intrudeChk = this.mount.querySelector<HTMLInputElement>("#spar-create-intrude");
        const obsChk = this.mount.querySelector<HTMLInputElement>("#spar-create-observer");

        this.draftItems = Boolean(itemsChk?.checked);
        this.draftNormalized = Boolean(normChk?.checked);
        this.draftIntrude = Boolean(intrudeChk?.checked);
        this.draftObserver = Boolean(obsChk?.checked);
        this.draftTitle = titleInp?.value || this.draftTitle;

        const res = this.state.createRoom({
          title: this.draftTitle,
          channelId: this.state.activeChannelId,
          mode: this.draftMode,
          stageSlug: this.draftStageSlug,
          maxPlayers: this.draftMaxPlayers,
          killGoal: this.draftKills,
          timeLimitSecs: this.draftTimeSecs,
          password: passInp?.value ?? "",
          itemsEnabled: this.draftItems,
          normalizedStats: this.draftNormalized,
          allowIntrude: this.draftIntrude,
          observerEnabled: this.draftObserver,
        });
        if (!res.ok) {
          this.setFeedback(res.error ?? "Failed to create room.", true);
        } else {
          this.createModalOpen = false;
          this.cb.onLog(`[SPARRING] Created Room #${res.room?.roomNumber}: ${res.room?.title}`);
          this.feedback = "";
          this.render();
        }
        return;
      }

      const joinRow = target.closest<HTMLElement>("[data-spar-join]");
      if (joinRow?.dataset.sparJoin) {
        const rid = joinRow.dataset.sparJoin;
        const room = this.state.rooms.find((r) => r.id === rid);
        let pass = "";
        if (room?.password && typeof window !== "undefined") {
          pass = window.prompt(`Enter password for Room #${room.roomNumber} (${room.title}):`) ?? "";
        }
        const res = this.state.joinRoom(rid, pass);
        if (!res.ok) {
          this.setFeedback(res.error ?? "Could not join room.", true);
        } else {
          this.feedback = "";
          this.render();
        }
        return;
      }

      if (target.closest("[data-spar-leave]")) {
        const wasInStage = this.state.inActiveStage;
        this.mapPickerOpen = false;
        this.state.leaveActiveRoom();
        this.render();
        if (wasInStage) {
          void this.cb.onReturnToTown();
        }
        return;
      }

      const teamBtn = target.closest<HTMLButtonElement>("[data-spar-set-team]");
      if (teamBtn?.dataset.sparSetTeam) {
        const room = this.state.getActiveRoom();
        const me = room?.participants.find((p) => p.isPlayer);
        if (room && me && me.team !== teamBtn.dataset.sparSetTeam) {
          const res = this.state.togglePlayerTeam();
          if (!res.ok) this.setFeedback(res.error ?? "No open slot on that team.", true);
          else this.render();
        }
        return;
      }

      const slotToggle = target.closest<HTMLButtonElement>("[data-spar-slot-toggle]");
      if (slotToggle?.dataset.sparSlotToggle !== undefined) {
        const idx = Number(slotToggle.dataset.sparSlotToggle);
        const res = this.state.toggleSlotLock(idx);
        if (!res.ok) this.setFeedback(res.error ?? "Cannot toggle slot.", true);
        else {
          this.feedback = "";
          this.render();
        }
        return;
      }

      if (target.closest("[data-spar-toggle-items]")) {
        this.state.toggleItemMode();
        this.render();
        return;
      }

      const roomModeStep = target.closest<HTMLButtonElement>("[data-spar-room-mode-step]");
      if (roomModeStep?.dataset.sparRoomModeStep) {
        const active = this.state.getActiveRoom();
        if (active) {
          const modes: SparringMode[] = ["team_match", "team_death_match", "survival", "free_training"];
          const curIdx = Math.max(0, modes.indexOf(active.mode));
          const delta = Number(roomModeStep.dataset.sparRoomModeStep);
          const nextMode = modes[(curIdx + delta + modes.length) % modes.length]!;
          this.state.setRoomMode(nextMode);
          this.render();
        }
        return;
      }

      if (target.closest("[data-spar-toggle-norm]")) {
        this.state.toggleNormalizedStats();
        this.render();
        return;
      }

      if (target.closest("[data-spar-toggle-intrude]")) {
        this.state.toggleIntrude();
        this.render();
        return;
      }

      const stageStep = target.closest<HTMLButtonElement>("[data-spar-stage-step]");
      if (stageStep?.dataset.sparStageStep) {
        this.state.stepRoomStage(Number(stageStep.dataset.sparStageStep) as -1 | 1);
        this.render();
        return;
      }

      const fmtBtn = target.closest<HTMLButtonElement>("[data-spar-room-format]");
      if (fmtBtn?.dataset.sparRoomFormat) {
        const res = this.state.setRoomFormat(Number(fmtBtn.dataset.sparRoomFormat) === 2 ? 2 : 4);
        if (!res.ok) this.setFeedback(res.error ?? "Cannot change format.", true);
        else {
          this.feedback = "";
          this.render();
        }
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

      if (target.closest("[data-spar-trigger-pose]")) {
        this.stage3d.playPlayerReadyPose();
        return;
      }

      if (target.closest("[data-spar-toggle-awaken]")) {
        this.stage3d.setPlayerAwakened(!this.stage3d.isPlayerAwakened());
        this.render();
        return;
      }

      const roomKillStep = target.closest<HTMLButtonElement>("[data-spar-room-kill-step]");
      if (roomKillStep?.dataset.sparRoomKillStep) {
        this.state.stepKillGoal(Number(roomKillStep.dataset.sparRoomKillStep) as -1 | 1);
        this.render();
        return;
      }

      const roomTimeStep = target.closest<HTMLButtonElement>("[data-spar-room-time-step]");
      if (roomTimeStep?.dataset.sparRoomTimeStep) {
        this.state.stepTimeLimit(Number(roomTimeStep.dataset.sparRoomTimeStep) as -1 | 1);
        this.render();
        return;
      }

      const botBtn = target.closest<HTMLButtonElement>("[data-spar-add-bot]");
      if (botBtn?.dataset.sparAddBot) {
        const res = this.state.addBotPartner(botBtn.dataset.sparAddBot);
        if (!res.ok) this.setFeedback(res.error ?? "Could not add partner.", true);
        else {
          this.feedback = "";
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

      if (target.closest("[data-spar-launch]")) {
        const room = this.state.getActiveRoom();
        if (room) void this.launchActiveRoom(room);
        return;
      }

      if (target.closest("[data-spar-toggle-chat]")) {
        this.chatOpen = !this.chatOpen;
        this.render();
        return;
      }

      if (target.closest("[data-spar-send-chat]")) {
        const inp = this.mount.querySelector<HTMLInputElement>("#spar-chat-inp");
        if (inp?.value.trim()) {
          this.state.postRoomChat(inp.value);
          inp.value = "";
          this.render();
        }
      }
    });

    this.mount.addEventListener("input", (e) => {
      const target = e.target as HTMLInputElement | null;
      if (target?.id === "spar-create-title") {
        this.draftTitle = target.value;
      }
    });

    this.mount.addEventListener("keydown", (e) => {
      const target = e.target as HTMLInputElement | null;
      if (e.key === "Enter" && target?.id === "spar-chat-inp" && target.value.trim()) {
        this.state.postRoomChat(target.value);
        target.value = "";
        this.render();
      }
    });

    // Interactive 360° 3D Avatar Turntable Drag + Tap-to-Pose on any occupied Sparring Card!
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
      this.mount.innerHTML = this.renderAuthentic4v4Room(active);
      this.syncStage3D();
      return;
    }
    this.stage3d.stop();
    this.mount.innerHTML = this.renderAuthenticSparringLobby();
  }

  /** SCREENSHOT #1: Authentic Full-Screen Camilla Dojo Sparring Area Channel Lobby */
  private renderAuthenticSparringLobby(): string {
    const dojoBg = this.uiUrl("dojo_bg", "sparring/ui/dojo_bg.png");
    const camillaImg = this.uiUrl("camilla_portrait", "sparring/ui/camilla_portrait.png");
    const lockImg = this.uiUrl("icon_lock", "sparring/ui/icon_lock.png");

    const filtered = this.state.getFilteredRooms(false);
    const totalPages = Math.max(1, Math.ceil(filtered.length / 12));
    const page = Math.min(this.state.page, totalPages);
    const pageRooms = filtered.slice((page - 1) * 12, page * 12);

    // Classic Elsword 2-column × 6-row table (always renders 12 crisp rows like Screenshot #1!)
    const renderColumn = (colRooms: SparringRoom[]) => {
      const rows: string[] = [];
      for (let i = 0; i < 6; i++) {
        const r = colRooms[i];
        if (!r) {
          rows.push(`<div class="els-room-row is-empty" aria-hidden="true"></div>`);
          continue;
        }
        const meta = SPARRING_MODE_META[r.mode];
        const openCap = this.state.getOpenCapacity(r);
        rows.push(`
          <button type="button" class="els-room-row is-occupied" data-spar-join="${r.id}">
            <span class="els-col-lock">${r.password ? `<img src="${lockImg}" alt="Locked" />` : ""}</span>
            <span class="els-col-status ${r.inProgress ? "is-play" : "is-wait"}">${r.inProgress ? "Play" : "Wait"}</span>
            <span class="els-col-game">${meta.shortLabel}</span>
            <span class="els-col-mode ${r.itemsEnabled ? "is-item" : "is-power"}">${r.itemsEnabled ? "Item" : "Power"}</span>
            <span class="els-col-players">${r.participants.length}/${openCap}</span>
            <span class="els-col-kills">${r.mode === "free_training" ? "∞" : r.killGoal}</span>
            <span class="els-col-name">${escapeHtml(r.title)}</span>
          </button>`);
      }
      return `
        <div class="els-room-col">
          <div class="els-room-thead">
            <span class="els-col-lock"><img src="${lockImg}" alt="" class="els-lock-muted" /></span>
            <span class="els-col-status">Status</span>
            <span class="els-col-game">Gameplay</span>
            <span class="els-col-mode">Mode</span>
            <span class="els-col-players">Player(s)</span>
            <span class="els-col-kills">Kills</span>
            <span class="els-col-name">Room name</span>
          </div>
          <div class="els-room-tbody">${rows.join("")}</div>
        </div>`;
    };

    const leftRooms = pageRooms.slice(0, 6);
    const rightRooms = pageRooms.slice(6, 12);

    const modeTabs: Array<{ id: "all" | SparringMode; label: string }> = [
      { id: "all", label: "All" },
      { id: "team_match", label: "Team Match" },
      { id: "team_death_match", label: "Team D. Match" },
      { id: "survival", label: "Survival" },
    ];

    const freeActive = this.state.activeChannelId === "PCC_FREE";
    const playActive = this.state.activeChannelId === "PCC_PLAY";
    const trainActive = this.state.activeChannelId === "PCC_RECRUIT";
    const compActive = this.state.activeChannelId === "PCC_TOURNAMENT";

    return `
      <div class="els-spar-screen els-spar-lobby" style="background-image:url('${dojoBg}')">
        <!-- TOP CLASSIC SILVER SPARRING AREA WINDOW -->
        <div class="els-lobby-window">
          <div class="els-lobby-titlebar">
            <span class="els-comic-title">Sparring Area</span>
            <div class="els-title-actions">
              <button type="button" class="els-sq-btn els-sq-help" data-spar-quick-training title="Enter Camilla's Free Training Room">?</button>
              <button type="button" class="els-sq-btn els-sq-close" data-spar-close-all title="Exit Sparring Area">✕</button>
            </div>
          </div>

          <div class="els-lobby-body">
            <!-- LEFT CHANNEL RAIL (Matching Screenshot #1) -->
            <div class="els-channel-rail">
              <div class="els-ch-group">
                <button type="button" class="els-ch-btn ${freeActive ? "is-active" : ""}" data-spar-channel="PCC_FREE" title="No rewards for winning or losing">
                  Free Channel
                </button>
                <div class="els-ch-tip">${freeActive ? "No rewards for winning or losing" : escapeHtml(this.state.getActiveChannel().badge)}</div>
                <button type="button" class="els-ch-btn ${playActive ? "is-active" : ""}" data-spar-channel="PCC_PLAY" title="Casual Item Mode & Intrude rooms">
                  Play Channel
                </button>
                <button type="button" class="els-ch-btn ${trainActive ? "is-active" : ""}" data-spar-channel="PCC_RECRUIT" title="Camilla's Free Training & Novice Practice">
                  Training Channel
                </button>
              </div>
              <div class="els-ch-bottom">
                <button type="button" class="els-ch-btn els-ch-comp ${compActive ? "is-active" : ""}" data-spar-channel="PCC_TOURNAMENT" title="Normalized Competitive Sparring">
                  Competition Channel
                </button>
              </div>
            </div>

            <!-- RIGHT 2-COLUMN ROOM BROWSER -->
            <div class="els-room-panel">
              <div class="els-room-topbar">
                <div class="els-mode-tabs">
                  ${modeTabs
                    .map(
                      (t) =>
                        `<button type="button" class="els-mode-tab ${this.state.filterMode === t.id ? "is-active" : ""}" data-spar-filter="${t.id}">${t.label}</button>`
                    )
                    .join("")}
                </div>
                <div class="els-qj-strip">
                  <button type="button" class="els-qj-btn" data-spar-qj-mode="team_match" data-spar-qj-items="1">
                    <span class="els-qj-arr">▶▶</span>
                    <span class="els-qj-txt"><b>Team-Match</b><i class="is-item">Item Mode</i></span>
                  </button>
                  <button type="button" class="els-qj-btn" data-spar-qj-mode="team_match" data-spar-qj-items="0">
                    <span class="els-qj-arr">▶▶</span>
                    <span class="els-qj-txt"><b>Team-Match</b><i class="is-power">Power Mode</i></span>
                  </button>
                  <button type="button" class="els-qj-btn" data-spar-qj-mode="team_death_match" data-spar-qj-items="1">
                    <span class="els-qj-arr">▶▶</span>
                    <span class="els-qj-txt"><b>Team Death Match</b><i class="is-item">Item Mode</i></span>
                  </button>
                  <button type="button" class="els-qj-btn" data-spar-qj-mode="team_death_match" data-spar-qj-items="0">
                    <span class="els-qj-arr">▶▶</span>
                    <span class="els-qj-txt"><b>Team Death Match</b><i class="is-power">Power Mode</i></span>
                  </button>
                  <button type="button" class="els-qj-btn" data-spar-qj-mode="survival" data-spar-qj-items="1">
                    <span class="els-qj-arr">▶▶</span>
                    <span class="els-qj-txt"><b>Survival</b><i class="is-item">Item Mode</i></span>
                  </button>
                </div>
              </div>

              <div class="els-room-columns">
                ${renderColumn(leftRooms)}
                ${renderColumn(rightRooms)}
              </div>

              <div class="els-room-footer">
                <button type="button" class="els-silver-btn els-btn-train" data-spar-quick-training>🍄 Free Training</button>
                <div class="els-pager">
                  <button type="button" class="els-pager-btn" data-spar-page-step="-1">◀</button>
                  <span class="els-pager-box">${page}/${totalPages}</span>
                  <button type="button" class="els-pager-btn" data-spar-page-step="1">▶</button>
                </div>
                <button type="button" class="els-silver-btn els-btn-create" data-spar-open-create>Create a room</button>
              </div>
            </div>
          </div>
        </div>

        <!-- BOTTOM-RIGHT AUTHENTIC CAMILLA 2D PORTRAIT + SPEECH BOX -->
        <img class="els-camilla-art" src="${camillaImg}" alt="Camilla — Sparring Master" />
        <div class="els-camilla-box">
          <div class="els-camilla-head">
            <span class="els-camilla-title">Sparring Area</span>
            <button type="button" class="els-sq-btn els-sq-close" data-spar-close-all aria-label="Close">✕</button>
          </div>
          <div class="els-camilla-copy ${this.feedbackErr ? "is-err" : ""}">${escapeHtml(this.camillaLine)}</div>
          <div class="els-camilla-foot">
            <button type="button" class="els-silver-btn" data-spar-close-all>Exit</button>
          </div>
        </div>

        ${this.createModalOpen ? this.renderCreateRoomModal() : ""}
      </div>
    `;
  }

  /** SCREENSHOT #2: Authentic Full-Screen 4v4 Card Sparring Room */
  private renderAuthentic4v4Room(room: SparringRoom): string {
    const isHost = this.state.isPlayerHost();
    const roomBg = this.uiUrl("room_bg", "sparring/ui/room_bg.png");
    const slotWait = this.uiUrl("slot_wait", "sparring/ui/slot_wait.png");
    const slotClose = this.uiUrl("slot_close", "sparring/ui/slot_close.png");
    const badgeLeader = this.uiUrl("badge_room_master", "sparring/ui/badge_room_master.png");
    const lockImg = this.uiUrl("icon_lock", "sparring/ui/icon_lock.png");

    const stage =
      room.stageSlug === "random"
        ? null
        : this.state.stages.find((s) => s.slug === room.stageSlug) ?? this.state.stages[0];
    const meta = SPARRING_MODE_META[room.mode];
    const me = room.participants.find((p) => p.isPlayer);
    const redCount = room.participants.filter((p) => p.team === "red").length;
    const blueCount = room.participants.filter((p) => p.team === "blue").length;
    const redCap = [0, 1].filter((i) => !room.slotLocked[i]).length;
    const blueCap = [2, 3].filter((i) => !room.slotLocked[i]).length;
    const stageIdx = stage ? this.state.stages.findIndex((s) => s.slug === stage.slug) + 1 : 0;

    const renderCard = (slotIdx: number) => {
      const occ = room.participants.find((p) => p.slotIndex === slotIdx);
      if (!occ) {
        const locked = Boolean(room.slotLocked[slotIdx]);
        return `
          <button type="button" class="els-pcard els-pcard-empty ${locked ? "is-closed" : "is-open"}"
            ${isHost ? `data-spar-slot-toggle="${slotIdx}"` : "disabled"}
            title="${isHost ? (locked ? "Click to Open Slot" : "Click to Close Slot") : ""}">
            <img class="els-pcard-bg" src="${locked ? slotClose : slotWait}" alt="${locked ? "Closed Slot" : "Wait Player"}" />
          </button>`;
      }
      const heroKey = (occ.heroId || "elsword").toLowerCase();
      const cardBg = this.uiUrl(`card_bg_${heroKey}`, "sparring/ui/card_bg_elsword.png");
      const alreadyLoaded = this.stage3d.isSlotLoaded(slotIdx);

      return `
        <div class="els-pcard els-pcard-filled ${occ.isPlayer ? "is-me" : ""}" data-slot-card="${slotIdx}">
          <img class="els-pcard-bg" src="${cardBg}" alt="" />
          <div class="els-pcard-3d-viewport${alreadyLoaded ? " is-3d-ready" : ""}" data-slot-idx="${slotIdx}" title="Drag horizontally to spin 360° · Click for Ready Pose">
            <span class="els-pcard-3d-loading" aria-hidden="true">Loading 3D…</span>
          </div>
          <div class="els-pcard-footer-stack">
            ${occ.isHost ? `<img class="els-pcard-leader" src="${badgeLeader}" alt="Room Leader" />` : ""}
            <div class="els-pcard-plate">
              <div class="els-pcard-name-row">
                <span class="els-pcard-nick">${escapeHtml(occ.nickname)}</span>
                <div class="els-pcard-plate-acts">
                  ${
                    occ.isPlayer
                      ? `<button type="button" class="els-pcard-wardrobe" data-spar-open-outfits title="Change Outfit / Equipment (I)">👗</button>`
                      : ""
                  }
                  <span class="els-pcard-rank">S</span>
                </div>
              </div>
              <div class="els-pcard-sub-row">
                <span class="els-pcard-cls">Lv.${occ.level} ${escapeHtml(occ.classTitle)}</span>
                ${isHost && !occ.isPlayer ? `<button type="button" class="els-pcard-kick" data-spar-kick="${occ.id}" title="Kick">✕</button>` : ""}
              </div>
            </div>
          </div>
        </div>`;
    };

    return `
      <div class="els-spar-screen els-spar-room">
        <img class="els-room-bg-art" src="${roomBg}" alt="" aria-hidden="true" />

        <!-- TOP HEADER STRIP (Mode Title + Black Halftone Room Name Pill) -->
        <div class="els-room-header">
          <span class="els-room-mode-title">${escapeHtml(meta.label)}</span>
          <div class="els-room-name-pill">
            <img src="${lockImg}" alt="" class="${room.password ? "" : "is-open-lock"}" />
            <span>#${room.roomNumber} · ${escapeHtml(room.title)}</span>
          </div>
          <div class="els-room-partner-pills">
            ${
              isHost
                ? SPARRING_BOT_PARTNERS.map(
                    (b) =>
                      `<button type="button" class="els-partner-chip" data-spar-add-bot="${b.id}" title="Add ${escapeHtml(b.nickname)}">+ ${escapeHtml(b.nickname)}</button>`
                  ).join("")
                : ""
            }
          </div>
        </div>

        <!-- MAIN SINGLE-ROW 2v2 SHOWDOWN GRID (True 226:337 Portrait Cards on Mobile & Desktop!) -->
        <div class="els-room-grid els-room-grid-2v2">
          <!-- LEFT: RED TEAM (2 TALL 226:337 PORTRAIT CARDS) -->
          <div class="els-team-box els-team-red">
            ${[0, 1].map(renderCard).join("")}
          </div>

          <!-- CENTER: UNIFIED 3-ZONE MATCH COMMAND DECK (Retina Glossy Comic Controls — Zero Distortion!) -->
          <div class="els-comic-card els-center-panel">
            <!-- ZONE 1: FRAMED STAGE SELECTOR CARD (Click to browse all 16 stages or quick-cycle ◀ ▶) -->
            <div class="els-stage-zone">
              <div class="els-map-preview">
                <button type="button" class="els-map-hit" data-spar-open-map-picker ${!isHost ? "disabled" : ""} title="${isHost ? "Browse all 16 Authentic Sparring Stages" : "Selected Stage"}">
                  <div class="els-map-head">
                    <span class="els-map-label">${room.stageSlug === "random" ? "Randomize All" : escapeHtml(stage?.name ?? room.stageSlug)}</span>
                    ${
                      stage?.is_hot
                        ? `<span class="els-map-badge is-hot">HOT</span>`
                        : stage?.is_new
                          ? `<span class="els-map-badge is-new">NEW</span>`
                          : `<span class="els-map-badge">${room.stageSlug === "random" ? "ALL" : `${Math.max(1, stageIdx)}/${Math.max(1, this.state.stages.length)}`}</span>`
                    }
                  </div>
                  ${
                    room.stageSlug === "random"
                      ? `<div class="els-all-random-art is-mini"><b>ALL</b><span>RANDOM</span></div>`
                      : `<img class="els-map-thumb" src="${this.assetBase}/${stage?.thumbnail_path ?? "pvp/ui/thumb_arena_default.png"}" alt="${escapeHtml(stage?.name ?? "")}" />`
                  }
                  ${
                    isHost
                      ? `<span class="els-map-picker-pill">🗺 Select Map ▾</span>`
                      : ""
                  }
                </button>
                ${
                  isHost
                    ? `
                  <button type="button" class="els-map-cycle is-prev" data-spar-stage-step="-1" aria-label="Previous Stage" title="Previous Stage">‹</button>
                  <button type="button" class="els-map-cycle is-next" data-spar-stage-step="1" aria-label="Next Stage" title="Next Stage">›</button>`
                    : ""
                }
              </div>
            </div>

            <!-- ZONE 2: STRUCTURED MATCH RULES CARD (Format + Mode + 2-Up Kills/Time + Rule Chips) -->
            <div class="els-rules-card">
              <div class="els-rules-head">
                <span class="els-bo-title">Match Rules</span>
                <div class="els-fmt-seg" role="group" aria-label="Match Format">
                  <button type="button" class="els-fmt-btn ${this.state.getOpenCapacity(room) <= 2 ? "is-active" : ""}" data-spar-room-format="2" ${!isHost ? "disabled" : ""}>1v1</button>
                  <button type="button" class="els-fmt-btn ${this.state.getOpenCapacity(room) > 2 ? "is-active" : ""}" data-spar-room-format="4" ${!isHost ? "disabled" : ""}>2v2</button>
                </div>
              </div>

              <!-- Full-Width Game Mode Stepper -->
              <div class="els-mode-stepper">
                <button type="button" class="els-step-btn" data-spar-room-mode-step="-1" ${!isHost ? "disabled" : ""} aria-label="Previous Game Mode">◀</button>
                <span class="els-mode-readout">${escapeHtml(meta.label)}</span>
                <button type="button" class="els-step-btn" data-spar-room-mode-step="1" ${!isHost ? "disabled" : ""} aria-label="Next Game Mode">▶</button>
              </div>

              <!-- Compact 2-Up Numeric Steppers (Kills | Playtime) -->
              <div class="els-metrics-grid">
                <div class="els-metric-box">
                  <span class="els-metric-lbl">Kills</span>
                  <div class="els-mini-step">
                    <button type="button" class="els-step-btn is-sm" data-spar-room-kill-step="-1" ${!isHost || room.mode === "free_training" ? "disabled" : ""} aria-label="Decrease Kills">◀</button>
                    <span class="els-metric-val">${room.mode === "free_training" ? "∞" : room.killGoal}</span>
                    <button type="button" class="els-step-btn is-sm" data-spar-room-kill-step="1" ${!isHost || room.mode === "free_training" ? "disabled" : ""} aria-label="Increase Kills">▶</button>
                  </div>
                </div>
                <div class="els-metric-box">
                  <span class="els-metric-lbl">Time</span>
                  <div class="els-mini-step">
                    <button type="button" class="els-step-btn is-sm" data-spar-room-time-step="-1" ${!isHost || room.mode === "free_training" ? "disabled" : ""} aria-label="Decrease Playtime">◀</button>
                    <span class="els-metric-val is-time">${room.mode === "free_training" ? "∞" : `${formatTimeSecs(room.timeLimitSecs)}s`}</span>
                    <button type="button" class="els-step-btn is-sm" data-spar-room-time-step="1" ${!isHost || room.mode === "free_training" ? "disabled" : ""} aria-label="Increase Playtime">▶</button>
                  </div>
                </div>
              </div>

              <!-- 3-Up Rule Toggle Chips (Power/Item | Norm | Intrude) -->
              <div class="els-rule-chips">
                <button type="button" class="els-rule-chip ${room.itemsEnabled ? "is-item" : "is-power"}" data-spar-toggle-items ${!isHost ? "disabled" : ""} title="Toggle Item Mode vs Power Mode">
                  ${room.itemsEnabled ? "🎁 Item" : "⚡ Power"}
                </button>
                <button type="button" class="els-rule-chip ${room.normalizedStats ? "is-on" : ""}" data-spar-toggle-norm ${!isHost ? "disabled" : ""} title="Toggle Normalized PvP Stats">
                  ${room.normalizedStats ? "✓" : "○"} Norm
                </button>
                <button type="button" class="els-rule-chip ${room.allowIntrude ? "is-on" : ""}" data-spar-toggle-intrude ${!isHost ? "disabled" : ""} title="Toggle Join-in-Progress (Intrude)">
                  ${room.allowIntrude ? "✓" : "○"} Intrude
                </button>
              </div>
            </div>

            <!-- ZONE 3: GLOSSY VECTOR ELSWORD TEAM SWITCH + START [F8] + EXIT -->
            <div class="els-action-dock">
              <div class="els-team-switch-row">
                <button type="button" class="els-team-btn is-red ${me?.team === "red" ? "is-selected" : ""}" data-spar-set-team="red" title="Join Red Team">
                  <b>RED</b>
                  <span>${redCount}/${redCap}</span>
                </button>
                <button type="button" class="els-team-btn is-blue ${me?.team === "blue" ? "is-selected" : ""}" data-spar-set-team="blue" title="Join Blue Team">
                  <b>BLUE</b>
                  <span>${blueCount}/${blueCap}</span>
                </button>
              </div>
              <button type="button" class="els-cta-start" data-spar-launch ${this.launching ? "disabled" : ""} title="Start Sparring Match (F8)">
                <span class="els-cta-start-txt">${this.launching ? escapeHtml(this.countdownLabel || "STARTING...") : "START"}</span>
                ${this.launching ? "" : `<kbd class="els-cta-keycap">F8</kbd>`}
              </button>
              <button type="button" class="els-cta-exit" data-spar-leave title="Exit to Sparring Area Lobby">
                ← Exit Room
              </button>
            </div>
          </div>

          <!-- RIGHT: BLUE TEAM (2 TALL 226:337 PORTRAIT CARDS) -->
          <div class="els-team-box els-team-blue">
            ${[2, 3].map(renderCard).join("")}
          </div>
        </div>

        <!-- BOTTOM-RIGHT AUTHENTIC ELSWORD ROOM UTILITY DOCK (Outfits, Stylist, Pose, Awaken, Chat) -->
        <div class="els-room-dock ${this.chatOpen ? "is-chat-open" : ""}">
          <span class="els-dock-hint">3D Preview · Drag card to spin 360°</span>
          <div class="els-dock-actions">
            <button type="button" class="els-dock-btn is-accent" data-spar-open-outfits title="Open Wardrobe & Item Bag (I) — Live 3D Outfit Swap">🎒 Outfits (I)</button>
            <button type="button" class="els-dock-btn is-shop" data-spar-open-shop title="Open Cash Shop & Fashion Stylist (M) — Live 3D Try-On">👗 Stylist (M)</button>
            <button type="button" class="els-dock-btn" data-spar-trigger-pose title="Play Heroic Ready Stance">✨ Pose</button>
            <button type="button" class="els-dock-btn ${this.stage3d.isPlayerAwakened() ? "is-active" : ""}" data-spar-toggle-awaken title="Toggle Awakening Hyper-Mesh Preview">🔥 Awaken</button>
            <button type="button" class="els-dock-btn ${this.chatOpen ? "is-active" : ""}" data-spar-toggle-chat title="Toggle Room Chat">💬 Chat (${room.chat.length})</button>
          </div>
          ${
            this.chatOpen
              ? `
            <div class="els-chat-pop">
              <div class="g-chat-feed spar-chat-feed">
                ${room.chat.map((m) => `<div class="g-chat-line"><b>${escapeHtml(m.sender)}:</b> ${escapeHtml(m.text)}</div>`).join("")}
              </div>
              <div class="g-inline-bar">
                <input id="spar-chat-inp" class="g-input" maxlength="140" placeholder="Type room message..." />
                <button type="button" class="wm-route-btn" data-spar-send-chat>Send</button>
              </div>
            </div>`
              : ""
          }
        </div>

        ${this.feedback ? `<div class="els-room-toast ${this.feedbackErr ? "is-err" : ""}">${escapeHtml(this.feedback)}</div>` : ""}
        ${this.mapPickerOpen ? this.renderSelectMapModal(room) : ""}
      </div>
    `;
  }

  /** Authentic `Create a room` Popup Modal over Camilla's Sparring Area Lobby (2v2 max) */
  private renderCreateRoomModal(): string {
    const modes: SparringMode[] = ["team_match", "team_death_match", "survival", "free_training"];
    const slotOptions: Array<{ max: 2 | 4; label: string }> = [
      { max: 2, label: "1v1" },
      { max: 4, label: "2v2" },
    ];
    return `
      <div class="els-modal-backdrop">
        <div class="els-modal-card">
          <div class="els-lobby-titlebar">
            <span class="els-comic-title">Create a room</span>
            <button type="button" class="els-sq-btn els-sq-close" data-spar-close-create>✕</button>
          </div>
          <div class="els-modal-body">
            <div class="g-inline-bar">
              <input id="spar-create-title" class="els-inp" maxlength="32" placeholder="Room Title" value="${escapeHtml(this.draftTitle)}" />
              <button type="button" class="els-silver-btn" data-spar-random-title title="Random Classic Title">🎲</button>
              <input id="spar-create-pass" class="els-inp spar-pass-inp" maxlength="12" placeholder="Password (Optional)" />
            </div>
            <div class="els-mode-tabs">
              ${modes
                .map(
                  (m) =>
                    `<button type="button" class="els-mode-tab ${this.draftMode === m ? "is-active" : ""}" data-spar-draft-mode="${m}">${SPARRING_MODE_META[m].label}</button>`
                )
                .join("")}
            </div>
            <div class="spar-rule-row">
              <span class="els-lbl">Slots:</span>
              ${slotOptions
                .map(
                  (o) =>
                    `<button type="button" class="els-silver-btn ${this.draftMaxPlayers === o.max ? "is-picked" : ""}" data-spar-draft-max="${o.max}">${o.label}</button>`
                )
                .join("")}
              ${
                this.draftMode !== "free_training"
                  ? `
                <span class="els-stepper">
                  Kills
                  <button type="button" class="els-pager-btn" data-spar-draft-kill-step="-1">◀</button>
                  <b>${this.draftKills}</b>
                  <button type="button" class="els-pager-btn" data-spar-draft-kill-step="1">▶</button>
                </span>
                <span class="els-stepper">
                  Time
                  <button type="button" class="els-pager-btn" data-spar-draft-time-step="-1">◀</button>
                  <b>${this.draftTimeSecs}s</b>
                  <button type="button" class="els-pager-btn" data-spar-draft-time-step="1">▶</button>
                </span>`
                  : `<span class="els-lbl">Unlimited · Wooden Mushroom Auto-Spawn</span>`
              }
            </div>
            <div class="spar-rule-row els-chk-row">
              <label><input id="spar-create-items" type="checkbox" ${this.draftItems ? "checked" : ""} /> Item Mode</label>
              <label><input id="spar-create-norm" type="checkbox" ${this.draftNormalized ? "checked" : ""} /> Normalized</label>
              <label><input id="spar-create-intrude" type="checkbox" ${this.draftIntrude ? "checked" : ""} /> Intrude</label>
              <label><input id="spar-create-observer" type="checkbox" ${this.draftObserver ? "checked" : ""} /> Observer</label>
            </div>
            <div class="els-modal-foot">
              <button type="button" class="els-silver-btn" data-spar-close-create>Cancel</button>
              <button type="button" class="els-silver-btn els-btn-create" data-spar-submit-create>Create a room</button>
            </div>
          </div>
        </div>
      </div>`;
  }

  /** Authentic 16-Stage `Select Map` Modal over the 4v4 Room */
  private renderSelectMapModal(room: SparringRoom): string {
    return `
      <div class="els-modal-backdrop">
        <div class="els-modal-card els-map-modal">
          <div class="els-lobby-titlebar">
            <span class="els-comic-title">Select Map (${this.state.stages.length} Authentic Stages)</span>
            <button type="button" class="els-sq-btn els-sq-close" data-spar-close-map-picker>✕</button>
          </div>
          <div class="els-modal-body">
            <div class="spar-stage-grid els-map-grid">
              <button type="button" class="spar-pick-stage spar-pick-random ${room.stageSlug === "random" ? "active" : ""}" data-spar-pick-room-stage="random">
                <div class="els-all-random-art is-mini"><b>ALL</b><span>RANDOM</span></div>
                <span>Randomize All</span>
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
                        ${st.is_hot ? `<span class="spar-ribbon is-hot">HOT</span>` : ""}
                        ${st.is_new ? `<span class="spar-ribbon is-new">NEW</span>` : ""}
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

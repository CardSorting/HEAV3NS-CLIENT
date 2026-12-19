/**
 * Authentic Elsword Sparring Channel, Room Creation & 8-Slot Staging Lobby UI (`sparringUi.ts`).
 *
 * Loads all 16 extracted 3D Sparring stages, 4 official KOG Channels (`RoomListData.lua`),
 * real Sander/Season-2 DDS thumbnails (`DLG_PVP_Map_List.lua`), authentic 3D Wooden Mushroom
 * training dummy (`WoodenMushroom.lua`), and Sparring SFX from `staging/assets/sparring_manifest.json`.
 */
import type { PvpManifest } from "../pvp/types";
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
  if (secs <= 0) return "Unlimited";
  const m = Math.floor(secs / 60);
  const r = secs % 60;
  return r === 0 ? `${m}m` : `${m}m ${r}s`;
}

export class SparringRoomController {
  public readonly state = new SparringRoomState();
  private readonly mount: HTMLElement;
  private readonly cb: SparringUiCallbacks;
  private readonly assetBase: string;
  private manifestPromise: Promise<SparringManifest | null> | null = null;
  private manifestLoaded = false;

  // Create form draft state (DLG_Create_PVP_Room)
  private draftTitle = KOG_DEFAULT_ROOM_TITLES[0]!;
  private draftMode: SparringMode = "team_match";
  private draftStageSlug = "garpai_rock";
  private draftMaxPlayers: 2 | 4 | 6 | 8 = 4;
  private draftKills = 3;
  private draftTimeSecs = 300;
  private draftItems = false;
  private draftNormalized = true;
  private draftIntrude = false;
  private draftObserver = false;
  private feedback = "";
  private feedbackErr = false;
  private launching = false;
  private countdownLabel = "";

  constructor(mount: HTMLElement, cb: SparringUiCallbacks, assetBase = "/staging/assets") {
    this.mount = mount;
    this.cb = cb;
    this.assetBase = assetBase;
    this.bindEvents();
    this.render();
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
            this.state.sfx = manifest.sfx ?? {};
            this.manifestLoaded = true;
            this.render();
            return manifest;
          }
          // Fallback cleanly to pvp_manifest.json if sparring_manifest.json has not been generated yet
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

  private async launchActiveRoom(room: SparringRoom): Promise<void> {
    if (this.launching) return;
    await this.ensureLoaded();
    const stage = this.state.getStageBySlug(room.stageSlug);
    if (!stage) {
      this.setFeedback("Sparring stage manifest still loading — please wait.", true);
      return;
    }
    this.launching = true;
    // Authentic short Elsword room countdown ("3 · 2 · 1 · FIGHT!") for non-training matches
    if (room.mode !== "free_training") {
      for (const step of ["3", "2", "1", "FIGHT!"]) {
        this.countdownLabel = step;
        this.render();
        await new Promise((r) => setTimeout(r, step === "FIGHT!" ? 160 : 210));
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
    this.mount.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const chBtn = target.closest<HTMLButtonElement>("[data-spar-channel]");
      if (chBtn?.dataset.sparChannel) {
        const cid = chBtn.dataset.sparChannel as SparringChannelId;
        this.state.setActiveChannel(cid);
        const ch = this.state.getActiveChannel();
        this.draftNormalized = ch.default_normalized;
        this.draftItems = ch.default_item_mode;
        this.feedback = "";
        this.render();
        return;
      }

      const filterBtn = target.closest<HTMLButtonElement>("[data-spar-filter]");
      if (filterBtn?.dataset.sparFilter) {
        this.state.filterMode = filterBtn.dataset.sparFilter as "all" | SparringMode;
        this.render();
        return;
      }

      if (target.closest("[data-spar-quick-join]")) {
        const res = this.state.quickJoin();
        if (!res.ok) this.setFeedback(res.error ?? "No open room found.", true);
        else {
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

      if (target.closest("[data-spar-open-create]")) {
        const ch = this.state.getActiveChannel();
        this.draftNormalized = ch.default_normalized;
        this.draftItems = ch.default_item_mode;
        if (ch.id === "PCC_RECRUIT") {
          this.draftMode = "free_training";
          this.draftStageSlug = "training_room";
        }
        this.state.view = "create";
        this.feedback = "";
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

      if (target.closest("[data-spar-back-browser]")) {
        this.state.view = "browser";
        this.feedback = "";
        this.render();
        return;
      }

      const modeBtn = target.closest<HTMLButtonElement>("[data-spar-draft-mode]");
      if (modeBtn?.dataset.sparDraftMode) {
        const mode = modeBtn.dataset.sparDraftMode as SparringMode;
        this.draftMode = mode;
        const meta = SPARRING_MODE_META[mode];
        this.draftKills = meta.defaultKills;
        this.draftTimeSecs = meta.defaultTimeSecs;
        if (mode === "free_training") {
          this.draftStageSlug = "training_room";
        } else if (this.draftStageSlug === "training_room") {
          this.draftStageSlug = "garpai_rock";
        }
        this.render();
        return;
      }

      const stageBtn = target.closest<HTMLButtonElement>("[data-spar-draft-stage]");
      if (stageBtn?.dataset.sparDraftStage) {
        this.draftStageSlug = stageBtn.dataset.sparDraftStage;
        this.render();
        return;
      }

      const maxBtn = target.closest<HTMLButtonElement>("[data-spar-draft-max]");
      if (maxBtn?.dataset.sparDraftMax) {
        this.draftMaxPlayers = Number(maxBtn.dataset.sparDraftMax) as 2 | 4 | 6 | 8;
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
          SPARRING_TIME_PRESETS[((cur < 0 ? 2 : cur) + d + SPARRING_TIME_PRESETS.length) % SPARRING_TIME_PRESETS.length]!;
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
          this.cb.onLog(`[SPARRING] Created Room #${res.room?.roomNumber}: ${res.room?.title}`);
          this.feedback = "";
          this.render();
        }
        return;
      }

      const joinBtn = target.closest<HTMLButtonElement>("[data-spar-join]");
      if (joinBtn?.dataset.sparJoin) {
        const rid = joinBtn.dataset.sparJoin;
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
        this.state.leaveActiveRoom();
        this.render();
        if (wasInStage) {
          void this.cb.onReturnToTown();
        }
        return;
      }

      if (target.closest("[data-spar-swap-team]")) {
        const res = this.state.togglePlayerTeam();
        if (!res.ok) this.setFeedback(res.error ?? "Could not switch team.", true);
        else {
          this.feedback = "";
          this.render();
        }
        return;
      }

      // Authentic KOG `DLG_PVP_Room_O` / `X`: click empty slot to lock/unlock it!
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

      if (target.closest("[data-spar-toggle-items]")) {
        this.state.toggleItemMode();
        this.render();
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
        if (!room) return;
        void this.launchActiveRoom(room);
        return;
      }

      if (target.closest("[data-spar-return-town]")) {
        void this.cb.onReturnToTown().then(() => {
          this.state.inActiveStage = false;
          this.cb.onClose();
          this.render();
        });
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
      if (target?.id === "spar-search") {
        this.state.searchQuery = target.value;
        this.render();
      } else if (target?.id === "spar-create-title") {
        this.draftTitle = target.value;
      }
    });

    this.mount.addEventListener("change", (e) => {
      const target = e.target as HTMLSelectElement | null;
      if (target?.id === "spar-room-stage-sel") {
        this.state.setRoomStage(target.value);
        this.render();
      } else if (target?.id === "spar-room-mode-sel") {
        this.state.setRoomMode(target.value as SparringMode);
        this.render();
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
  }

  public render(): void {
    const active = this.state.getActiveRoom();
    if (active && this.state.view !== "room") {
      this.state.view = "room";
    }
    const feedbackHtml = this.feedback
      ? `<div class="g-feedback ${this.feedbackErr ? "is-err" : "is-ok"}">${escapeHtml(this.feedback)}</div>`
      : "";

    if (this.state.view === "create") {
      this.mount.innerHTML = `<div class="spar-shell">${feedbackHtml}${this.renderCreateForm()}</div>`;
      return;
    }
    if (this.state.view === "room" && active) {
      this.mount.innerHTML = `<div class="spar-shell">${feedbackHtml}${this.renderActiveRoom(active)}</div>`;
      return;
    }
    this.mount.innerHTML = `<div class="spar-shell">${feedbackHtml}${this.renderBrowser()}</div>`;
  }

  private renderBrowser(): string {
    const activeCh = this.state.getActiveChannel();
    const rooms = this.state.getFilteredRooms(false);

    const channelTabs = this.state.channels
      .map((ch) => {
        const count = this.state.rooms.filter((r) => r.channelId === ch.id).length;
        const isActive = ch.id === this.state.activeChannelId;
        return `
          <button type="button" class="spar-ch-tab ${isActive ? "active" : ""}" data-spar-channel="${ch.id}">
            <span class="spar-ch-name">${escapeHtml(ch.name)}</span>
            <span class="spar-ch-badge">${escapeHtml(ch.badge)} · ${count}</span>
          </button>`;
      })
      .join("");

    const modeTabs: Array<{ id: "all" | SparringMode; label: string }> = [
      { id: "all", label: "All Modes" },
      { id: "team_match", label: "Team Match" },
      { id: "team_death_match", label: "Death Match" },
      { id: "survival", label: "Survival" },
      { id: "free_training", label: "Free Training" },
    ];

    const listHtml =
      rooms.length === 0
        ? `<div class="wm-empty">No open rooms in ${escapeHtml(activeCh.name)} match your filter — click <b>+ Create Room</b> or <b>Free Training</b>!</div>`
        : rooms
            .map((r) => {
              const stage =
                r.stageSlug === "random"
                  ? null
                  : this.state.stages.find((s) => s.slug === r.stageSlug);
              const meta = SPARRING_MODE_META[r.mode];
              const openCap = this.state.getOpenCapacity(r);
              const thumb = stage?.thumbnail_path
                ? `${this.assetBase}/${stage.thumbnail_path}`
                : `${this.assetBase}/pvp/ui/thumb_arena_default.png`;
              const mapLabel = r.stageSlug === "random" ? "Random Stage (?)" : (stage?.name ?? r.stageSlug);
              const ruleStr =
                r.mode === "free_training"
                  ? "Unlimited · Wooden Mushroom"
                  : `${r.killGoal} Kills · ${formatTimeSecs(r.timeLimitSecs)}`;
              return `
                <div class="spar-list-card">
                  <div class="spar-thumb-wrap">
                    <img class="spar-list-thumb" src="${thumb}" alt="${escapeHtml(mapLabel)}" />
                    ${stage?.is_hot ? `<span class="spar-ribbon is-hot">HOT</span>` : ""}
                    ${stage?.is_new ? `<span class="spar-ribbon is-new">NEW</span>` : ""}
                  </div>
                  <div class="spar-list-info">
                    <div class="spar-list-title">
                      <span class="spar-num">#${r.roomNumber}</span>
                      ${r.password ? `<span title="Private Password Room">🔒</span>` : ""}
                      <span>${escapeHtml(r.title)}</span>
                      <span class="g-pill">${meta.badge}</span>
                      <span class="spar-mode-tag ${r.itemsEnabled ? "is-item" : "is-power"}">${r.itemsEnabled ? "ITEM" : "POWER"}</span>
                      ${r.allowIntrude ? `<span class="spar-mode-tag is-intrude">INTRUDE</span>` : ""}
                    </div>
                    <div class="spar-list-meta">
                      ${escapeHtml(mapLabel)} · Host: ${escapeHtml(r.hostName)} · ${ruleStr} ·
                      <b>${r.participants.length}/${openCap}</b>
                      ${r.normalizedStats ? " · Normalized" : ""}
                    </div>
                  </div>
                  <button type="button" class="wm-travel-btn" data-spar-join="${r.id}">Join</button>
                </div>`;
            })
            .join("");

    return `
      <div class="spar-ch-strip" role="tablist" aria-label="Sparring Channels">${channelTabs}</div>
      <div class="spar-ch-desc">
        <span>${escapeHtml(activeCh.description)}</span>
        <span class="spar-stage-count">${this.state.stages.length || 16} Authentic Stages</span>
      </div>
      <div class="g-inline-bar spar-action-bar">
        <input id="spar-search" class="g-input" placeholder="Search room #, title, map or host..." value="${escapeHtml(this.state.searchQuery)}" />
        <button type="button" class="wm-route-btn" data-spar-quick-join>⚡ Quick Join</button>
        <button type="button" class="wm-route-btn spar-btn-train" data-spar-quick-training>🍄 Free Training</button>
        <button type="button" class="wm-travel-btn" data-spar-open-create>+ Create Room</button>
      </div>
      <div class="wm-tabs">
        ${modeTabs
          .map(
            (t) =>
              `<button type="button" class="wm-tab ${this.state.filterMode === t.id ? "active" : ""}" data-spar-filter="${t.id}">${t.label}</button>`
          )
          .join("")}
      </div>
      <div class="spar-room-list">${listHtml}</div>
    `;
  }

  private renderCreateForm(): string {
    const ch = this.state.getActiveChannel();
    const modes: SparringMode[] = ["team_match", "team_death_match", "survival", "free_training"];
    const slotOptions: Array<{ max: 2 | 4 | 6 | 8; label: string }> = [
      { max: 2, label: "1v1 (2)" },
      { max: 4, label: "2v2 (4)" },
      { max: 6, label: "3v3 (6)" },
      { max: 8, label: "4v4 (8)" },
    ];

    const stageCards = `
      <button type="button" class="spar-pick-stage spar-pick-random ${this.draftStageSlug === "random" ? "active" : ""}" data-spar-draft-stage="random">
        <div class="spar-rand-ico">?</div>
        <span>Random Map</span>
      </button>
      ${this.state.stages
        .map((st) => {
          const thumb = st.thumbnail_path
            ? `${this.assetBase}/${st.thumbnail_path}`
            : `${this.assetBase}/pvp/ui/thumb_arena_default.png`;
          return `
            <button type="button" class="spar-pick-stage ${this.draftStageSlug === st.slug ? "active" : ""}" data-spar-draft-stage="${st.slug}">
              <div class="spar-thumb-wrap">
                <img src="${thumb}" alt="${escapeHtml(st.name)}" loading="lazy" />
                ${st.is_hot ? `<span class="spar-ribbon is-hot">HOT</span>` : ""}
                ${st.is_new ? `<span class="spar-ribbon is-new">NEW</span>` : ""}
              </div>
              <span>${escapeHtml(st.name)}</span>
            </button>`;
        })
        .join("")}`;

    return `
      <div class="spar-create-form">
        <div class="g-inline-bar">
          <button type="button" class="wm-route-btn" data-spar-back-browser>← Back to ${escapeHtml(ch.name)}</button>
          <span class="g-pill">CREATE ROOM · ${escapeHtml(ch.name.toUpperCase())}</span>
        </div>

        <div class="g-inline-bar">
          <input id="spar-create-title" class="g-input" maxlength="32" placeholder="Room Title" value="${escapeHtml(this.draftTitle)}" />
          <button type="button" class="wm-route-btn" data-spar-random-title title="Pick Authentic Elsword Room Title">🎲</button>
          <input id="spar-create-pass" class="g-input spar-pass-inp" maxlength="12" placeholder="Password (Optional)" />
        </div>

        <div class="wm-tabs">
          ${modes
            .map(
              (m) =>
                `<button type="button" class="wm-tab ${this.draftMode === m ? "active" : ""}" data-spar-draft-mode="${m}">${SPARRING_MODE_META[m].label}</button>`
            )
            .join("")}
        </div>

        <div class="spar-rule-row">
          <span class="g-label">Slots:</span>
          ${slotOptions
            .map(
              (o) =>
                `<button type="button" class="wm-route-btn ${this.draftMaxPlayers === o.max ? "active" : ""}" data-spar-draft-max="${o.max}">${o.label}</button>`
            )
            .join("")}
          ${
            this.draftMode !== "free_training"
              ? `
            <div class="spar-stepper">
              <span class="g-label">Kills</span>
              <button type="button" class="wm-route-btn" data-spar-draft-kill-step="-1">◀</button>
              <b>${this.draftKills}</b>
              <button type="button" class="wm-route-btn" data-spar-draft-kill-step="1">▶</button>
            </div>
            <div class="spar-stepper">
              <span class="g-label">Time</span>
              <button type="button" class="wm-route-btn" data-spar-draft-time-step="-1">◀</button>
              <b>${formatTimeSecs(this.draftTimeSecs)}</b>
              <button type="button" class="wm-route-btn" data-spar-draft-time-step="1">▶</button>
            </div>`
              : `<span class="g-pill">Unlimited Practice · Wooden Mushroom Auto-Spawn</span>`
          }
        </div>

        <div class="spar-rule-row">
          <label class="spar-chk"><input id="spar-create-items" type="checkbox" ${this.draftItems ? "checked" : ""} /> Item Mode (unchecked = Power Mode)</label>
          <label class="spar-chk"><input id="spar-create-norm" type="checkbox" ${this.draftNormalized ? "checked" : ""} /> Normalized Stats</label>
          <label class="spar-chk"><input id="spar-create-intrude" type="checkbox" ${this.draftIntrude ? "checked" : ""} /> Intrude Allowed</label>
          <label class="spar-chk"><input id="spar-create-observer" type="checkbox" ${this.draftObserver ? "checked" : ""} /> Observer Slot</label>
        </div>

        <div class="g-label">Select Sparring Stage (${this.state.stages.length} authentic 3D arenas + Random):</div>
        <div class="spar-stage-grid">${stageCards}</div>

        <div class="g-inline-bar">
          <button type="button" class="wm-travel-btn" data-spar-submit-create>Create Sparring Room →</button>
        </div>
      </div>
    `;
  }

  private renderActiveRoom(room: SparringRoom): string {
    const isHost = this.state.isPlayerHost();
    const stage =
      room.stageSlug === "random"
        ? null
        : this.state.stages.find((s) => s.slug === room.stageSlug) ?? this.state.stages[0];
    const thumb = stage?.thumbnail_path
      ? `${this.assetBase}/${stage.thumbnail_path}`
      : `${this.assetBase}/pvp/ui/thumb_arena_default.png`;
    const meta = SPARRING_MODE_META[room.mode];
    const openCap = this.state.getOpenCapacity(room);

    const renderTeamSlots = (indices: readonly number[]) =>
      indices
        .map((slotIdx) => {
          const occupant = room.participants.find((p) => p.slotIndex === slotIdx);
          if (occupant) {
            return `
              <div class="spar-slot-card ${occupant.isPlayer ? "is-me" : ""}">
                <div>
                  <div class="spar-slot-name">
                    ${occupant.isHost ? "👑 " : ""}${occupant.botEpicId === "wooden_mushroom" ? "🍄 " : occupant.isBot ? "🤖 " : ""}${escapeHtml(occupant.nickname)}
                  </div>
                  <div class="spar-slot-sub">Lv.${occupant.level} ${escapeHtml(occupant.classTitle)}</div>
                </div>
                <div class="spar-slot-right">
                  <span class="spar-ready-pill ${occupant.ready ? "on" : ""}">${occupant.isHost ? "HOST" : occupant.ready ? "READY" : "WAIT"}</span>
                  ${isHost && !occupant.isPlayer ? `<button type="button" class="wm-route-btn g-btn-danger" data-spar-kick="${occupant.id}" title="Kick from Slot">✕</button>` : ""}
                </div>
              </div>`;
          }
          const locked = Boolean(room.slotLocked[slotIdx]);
          return `
            <button type="button" class="spar-slot-empty ${locked ? "is-closed" : "is-open"}" ${isHost ? `data-spar-slot-toggle="${slotIdx}"` : "disabled"} title="${isHost ? (locked ? "Click to Open Slot (O)" : "Click to Close Slot (X)") : ""}">
              <span class="spar-ox-badge">${locked ? "✕" : "○"}</span>
              <span>${locked ? "CLOSED SLOT" : "OPEN SLOT"}</span>
              ${isHost ? `<span class="spar-ox-hint">${locked ? "Unlock" : "Close"}</span>` : ""}
            </button>`;
        })
        .join("");

    const stageOptions = [
      `<option value="random" ${room.stageSlug === "random" ? "selected" : ""}>? Random Arena</option>`,
      ...this.state.stages.map(
        (s) =>
          `<option value="${s.slug}" ${s.slug === room.stageSlug ? "selected" : ""}>${escapeHtml(s.name)} (${escapeHtml(s.region)})${s.is_new ? " ★NEW" : s.is_hot ? " 🔥HOT" : ""}</option>`
      ),
    ].join("");

    const modeOptions = (["team_match", "team_death_match", "survival", "free_training"] as SparringMode[])
      .map(
        (m) =>
          `<option value="${m}" ${room.mode === m ? "selected" : ""}>${SPARRING_MODE_META[m].label}</option>`
      )
      .join("");

    return `
      <div class="spar-room-header">
        <div>
          <div class="spar-room-title">
            <span class="spar-num">#${room.roomNumber}</span>
            ${room.password ? "🔒 " : ""}${escapeHtml(room.title)}
            <span class="g-pill">${meta.badge}</span>
            <span class="spar-mode-tag ${room.itemsEnabled ? "is-item" : "is-power"}">${room.itemsEnabled ? "ITEM MODE" : "POWER MODE"}</span>
          </div>
          <div class="spar-room-meta">
            ${room.participants.length}/${openCap} Players ·
            ${room.mode === "free_training" ? "Unlimited Practice" : `${room.killGoal} Kills · ${formatTimeSecs(room.timeLimitSecs)}`} ·
            ${room.normalizedStats ? "Normalized Stats" : "Gear Stats"}
            ${room.allowIntrude ? " · Intrude ON" : ""}
            ${room.observerEnabled ? " · Observer Ready" : ""}
          </div>
        </div>
        <div class="g-inline-bar">
          <button type="button" class="wm-route-btn" data-spar-swap-team>⇄ Swap Team</button>
          ${this.state.inActiveStage ? `<button type="button" class="wm-route-btn" data-spar-return-town>← Return to Town</button>` : ""}
          <button type="button" class="wm-route-btn g-btn-danger" data-spar-leave>Leave Room</button>
        </div>
      </div>

      <div class="spar-stage-strip">
        <img class="spar-stage-thumb" src="${thumb}" alt="${escapeHtml(stage?.name ?? "Random Stage")}" />
        <div class="spar-stage-info">
          <div class="spar-stage-name">
            ${room.stageSlug === "random" ? "🎲 Random Arena (Picked on Launch)" : escapeHtml(stage?.name ?? room.stageSlug)}
          </div>
          ${
            isHost
              ? `<div class="spar-host-controls">
                  <select id="spar-room-stage-sel" class="g-input spar-mini-sel">${stageOptions}</select>
                  <select id="spar-room-mode-sel" class="g-input spar-mini-sel">${modeOptions}</select>
                  <button type="button" class="wm-route-btn" data-spar-toggle-items>${room.itemsEnabled ? "Item Mode" : "Power Mode"}</button>
                  <button type="button" class="wm-route-btn" data-spar-toggle-norm>${room.normalizedStats ? "Norm: ON" : "Norm: OFF"}</button>
                  ${
                    room.mode !== "free_training"
                      ? `
                    <span class="spar-stepper">
                      <button type="button" class="wm-route-btn" data-spar-room-kill-step="-1">◀</button>
                      <b>${room.killGoal}K</b>
                      <button type="button" class="wm-route-btn" data-spar-room-kill-step="1">▶</button>
                    </span>
                    <span class="spar-stepper">
                      <button type="button" class="wm-route-btn" data-spar-room-time-step="-1">◀</button>
                      <b>${formatTimeSecs(room.timeLimitSecs)}</b>
                      <button type="button" class="wm-route-btn" data-spar-room-time-step="1">▶</button>
                    </span>`
                      : ""
                  }
                </div>`
              : `<div class="spar-room-meta">${stage ? `${stage.metrics.width_m}m × ${stage.metrics.height_m}m · ${stage.metrics.layout_tag}` : ""}</div>`
          }
        </div>
        <button type="button" class="wm-travel-btn spar-launch-btn" data-spar-launch ${this.launching ? "disabled" : ""}>
          ${this.launching ? `⚔ ${this.countdownLabel || "STARTING..."}` : this.state.inActiveStage ? "↻ Reload Stage" : "⚔ Start Sparring"}
        </button>
      </div>

      <div class="spar-teams-grid">
        <div class="spar-team-col team-red">
          <div class="spar-team-head">RED TEAM (Slots 1–4)</div>
          ${renderTeamSlots([0, 1, 2, 3])}
        </div>
        <div class="spar-team-col team-blue">
          <div class="spar-team-head">BLUE TEAM (Slots 5–8)</div>
          ${renderTeamSlots([4, 5, 6, 7])}
        </div>
      </div>

      ${
        isHost
          ? `
        <div class="spar-bot-bar">
          <span class="g-label">Add Partner:</span>
          ${SPARRING_BOT_PARTNERS.map(
            (b) =>
              `<button type="button" class="wm-route-btn" data-spar-add-bot="${b.id}">+ ${escapeHtml(b.nickname)}</button>`
          ).join("")}
        </div>`
          : ""
      }

      <div class="g-chat-feed spar-chat-feed">
        ${room.chat
          .map(
            (m) => `<div class="g-chat-line"><b>${escapeHtml(m.sender)}:</b> ${escapeHtml(m.text)}</div>`
          )
          .join("")}
      </div>
      <div class="g-inline-bar">
        <input id="spar-chat-inp" class="g-input" maxlength="140" placeholder="Sparring room chat..." />
        <button type="button" class="wm-route-btn" data-spar-send-chat>Send</button>
      </div>
    `;
  }
}

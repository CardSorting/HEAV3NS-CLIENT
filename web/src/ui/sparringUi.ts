/**
 * Authentic Elsword Sparring Room Browser, Room Creation & Staging Lobby UI (`sparringUi.ts`).
 *
 * Loads all 13 extracted 3D stages from `staging/assets/pvp_manifest.json` and lets players:
 *   - Browse & join open/private Sparring Rooms
 *   - Create custom Sparring / Free Training rooms with full rules & stage thumbnails
 *   - Configure Red/Blue teams, add Official Epic NPC sparring partners, and launch live into 3D!
 */
import type { PvpManifest } from "../pvp/types";
import {
  SPARRING_BOT_PARTNERS,
  SPARRING_MODE_META,
  SparringRoomState,
} from "../sparring/sparringRoomState";
import type { SparringLaunchPayload, SparringMode } from "../sparring/types";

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

export class SparringRoomController {
  public readonly state = new SparringRoomState();
  private readonly mount: HTMLElement;
  private readonly cb: SparringUiCallbacks;
  private readonly assetBase: string;
  private manifestPromise: Promise<PvpManifest | null> | null = null;
  private manifestLoaded = false;

  // Create form draft state
  private draftMode: SparringMode = "free_training";
  private draftStageSlug = "training_room";
  private draftMaxPlayers: 2 | 4 | 6 | 8 = 4;
  private draftKills = 5;
  private draftTimeSecs = 300;
  private draftItems = false;
  private draftNormalized = true;
  private feedback = "";
  private feedbackErr = false;
  private launching = false;

  constructor(mount: HTMLElement, cb: SparringUiCallbacks, assetBase = "/staging/assets") {
    this.mount = mount;
    this.cb = cb;
    this.assetBase = assetBase;
    this.bindEvents();
    this.render();
  }

  public async ensureLoaded(): Promise<PvpManifest | null> {
    if (this.manifestLoaded) return null;
    if (!this.manifestPromise) {
      this.manifestPromise = (async () => {
        try {
          const resp = await fetch(`${this.assetBase}/pvp_manifest.json`);
          if (!resp.ok) {
            this.manifestPromise = null;
            return null;
          }
          const manifest = (await resp.json()) as PvpManifest;
          this.state.setStages(manifest.stages);
          this.manifestLoaded = true;
          this.render();
          return manifest;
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

  private bindEvents(): void {
    this.mount.addEventListener("click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const filterBtn = target.closest<HTMLButtonElement>("[data-spar-filter]");
      if (filterBtn?.dataset.sparFilter) {
        this.state.filterMode = filterBtn.dataset.sparFilter as "all" | SparringMode;
        this.render();
        return;
      }

      if (target.closest("[data-spar-open-create]")) {
        this.state.view = "create";
        this.feedback = "";
        this.render();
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
        this.draftMode = modeBtn.dataset.sparDraftMode as SparringMode;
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

      if (target.closest("[data-spar-submit-create]")) {
        const titleInp = this.mount.querySelector<HTMLInputElement>("#spar-create-title");
        const passInp = this.mount.querySelector<HTMLInputElement>("#spar-create-pass");
        const killsSel = this.mount.querySelector<HTMLSelectElement>("#spar-create-kills");
        const timeSel = this.mount.querySelector<HTMLSelectElement>("#spar-create-time");
        const itemsChk = this.mount.querySelector<HTMLInputElement>("#spar-create-items");
        const normChk = this.mount.querySelector<HTMLInputElement>("#spar-create-norm");

        this.draftKills = killsSel ? Number(killsSel.value) : this.draftKills;
        this.draftTimeSecs = timeSel ? Number(timeSel.value) : this.draftTimeSecs;
        this.draftItems = Boolean(itemsChk?.checked);
        this.draftNormalized = Boolean(normChk?.checked);

        const res = this.state.createRoom({
          title: titleInp?.value || `${this.state.getStageBySlug(this.draftStageSlug)?.name ?? "Sparring"} Room`,
          mode: this.draftMode,
          stageSlug: this.draftStageSlug,
          maxPlayers: this.draftMaxPlayers,
          killGoal: this.draftKills,
          timeLimitSecs: this.draftTimeSecs,
          password: passInp?.value ?? "",
          itemsEnabled: this.draftItems,
          normalizedStats: this.draftNormalized,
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
        this.state.togglePlayerTeam();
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
        if (!room || this.launching) return;
        const stage = this.state.getStageBySlug(room.stageSlug);
        if (!stage) {
          this.setFeedback("Stage manifest still loading — please wait a second.", true);
          return;
        }
        this.launching = true;
        this.render();
        void this.cb
          .onLaunchStage({ room, stage })
          .then(() => {
            this.state.inActiveStage = true;
            this.cb.onClose();
          })
          .catch((err) => {
            this.setFeedback(
              `Failed to launch stage: ${err instanceof Error ? err.message : String(err)}`,
              true
            );
          })
          .finally(() => {
            this.launching = false;
            this.render();
          });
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

      if (target.closest("[data-spar-chat-send]")) {
        this.sendRoomChat();
      }
    });

    this.mount.addEventListener("change", (e) => {
      const el = e.target as HTMLSelectElement | null;
      if (el?.id === "spar-room-stage-select") {
        this.state.setRoomStage(el.value);
        this.render();
      }
    });

    this.mount.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.target as HTMLElement)?.id === "spar-chat-input") {
        e.preventDefault();
        this.sendRoomChat();
      }
    });
  }

  private sendRoomChat(): void {
    const inp = this.mount.querySelector<HTMLInputElement>("#spar-chat-input");
    const res = this.state.postRoomChat(inp?.value ?? "");
    if (res.ok) {
      if (inp) inp.value = "";
      this.render();
    }
  }

  public render(): void {
    const feedbackHtml = this.feedback
      ? `<div class="g-feedback${this.feedbackErr ? " is-err" : ""}">${escapeHtml(this.feedback)}</div>`
      : "";

    const activeRoom = this.state.getActiveRoom();
    if (this.state.view === "room" && activeRoom) {
      const stage = this.state.getStageBySlug(activeRoom.stageSlug);
      const redSlots = activeRoom.participants.filter((p) => p.team === "red");
      const blueSlots = activeRoom.participants.filter((p) => p.team === "blue");
      const modeMeta = SPARRING_MODE_META[activeRoom.mode];

      const renderTeamList = (list: typeof redSlots, teamLabel: string, cls: string) => `
        <div class="spar-team-col ${cls}">
          <div class="spar-team-head">${teamLabel} (${list.length})</div>
          ${
            list.length === 0
              ? `<div class="spar-slot-empty">Open Slot</div>`
              : list
                  .map(
                    (p) => `<div class="spar-slot-card${p.isPlayer ? " is-me" : ""}">
                      <div>
                        <div class="spar-slot-name">${p.isHost ? "👑 " : ""}${escapeHtml(p.nickname)}</div>
                        <div class="spar-slot-sub">Lv.${p.level} ${escapeHtml(p.classTitle)}</div>
                      </div>
                      <div class="spar-slot-right">
                        <span class="spar-ready-pill${p.ready ? " on" : ""}">${p.isHost ? "HOST" : p.ready ? "READY" : "WAIT"}</span>
                        ${
                          this.state.isPlayerHost() && !p.isPlayer
                            ? `<button type="button" class="wm-route-btn g-btn-danger" data-spar-kick="${escapeHtml(p.id)}" title="Remove">✕</button>`
                            : ""
                        }
                      </div>
                    </div>`
                  )
                  .join("")
          }
        </div>
      `;

      const stageOptions = this.state.stages
        .map(
          (s) =>
            `<option value="${escapeHtml(s.slug)}"${s.slug === activeRoom.stageSlug ? " selected" : ""}>${escapeHtml(s.name)} (${escapeHtml(s.region)})</option>`
        )
        .join("");

      const botButtons = SPARRING_BOT_PARTNERS.map(
        (b) =>
          `<button type="button" class="wm-route-btn" data-spar-add-bot="${escapeHtml(b.id)}">+ ${escapeHtml(b.nickname)}</button>`
      ).join("");

      this.mount.innerHTML = `
        ${feedbackHtml}
        <div class="spar-room-header">
          <div>
            <div class="spar-room-title">#${activeRoom.roomNumber} ${escapeHtml(activeRoom.title)} ${activeRoom.password ? "🔒" : ""}</div>
            <div class="spar-room-meta">${modeMeta.label} · ${activeRoom.participants.length}/${activeRoom.maxPlayers} Players · ${activeRoom.killGoal ? `${activeRoom.killGoal} Kills` : "Unlimited"} · ${activeRoom.normalizedStats ? "Normalized" : "Free Gear"}</div>
          </div>
          <div class="g-btn-row">
            <button type="button" class="wm-route-btn" data-spar-swap-team="1">⇄ Switch Team</button>
            <button type="button" class="wm-route-btn g-btn-danger" data-spar-leave="1">Leave Room</button>
          </div>
        </div>

        <div class="spar-stage-strip">
          ${stage ? `<img class="spar-stage-thumb" src="${escapeHtml(`${this.assetBase}/${stage.thumbnail_path}`)}" alt="${escapeHtml(stage.name)}" />` : ""}
          <div class="spar-stage-info">
            <div class="g-sec-lbl">ACTIVE 3D SPARRING STAGE</div>
            ${
              this.state.isPlayerHost() && this.state.stages.length > 0
                ? `<select id="spar-room-stage-select" class="g-input">${stageOptions}</select>`
                : `<div class="spar-stage-name">${escapeHtml(stage?.name ?? activeRoom.stageSlug)}</div>`
            }
          </div>
          <div class="g-btn-row">
            ${
              this.state.inActiveStage
                ? `<button type="button" class="wm-route-btn" data-spar-return-town="1">← Return to Town</button>`
                : ""
            }
            <button type="button" class="wm-travel-btn g-btn" data-spar-launch="1" ${this.launching ? "disabled" : ""}>
              ${this.launching ? "Loading 3D Stage..." : "⚔ Enter 3D Sparring Room"}
            </button>
          </div>
        </div>

        <div class="spar-teams-grid">
          ${renderTeamList(redSlots, "RED TEAM", "team-red")}
          ${renderTeamList(blueSlots, "BLUE TEAM", "team-blue")}
        </div>

        ${
          this.state.isPlayerHost()
            ? `<div class="spar-bot-bar"><span class="g-sec-lbl">ADD SPARRING PARTNER:</span> ${botButtons}</div>`
            : ""
        }

        <div class="g-chat-feed spar-chat-feed">
          ${activeRoom.chat
            .map((c) => `<div class="g-chat-line"><b>${escapeHtml(c.sender)}:</b> ${escapeHtml(c.text)}</div>`)
            .join("")}
        </div>
        <div class="g-inline-bar">
          <input id="spar-chat-input" class="g-input" maxlength="140" placeholder="Room chat..." />
          <button type="button" class="wm-route-btn" data-spar-chat-send="1">Send</button>
        </div>
      `;
      return;
    }

    if (this.state.view === "create") {
      const modeBtns = (["free_training", "team_match", "survival"] as SparringMode[])
        .map(
          (m) =>
            `<button type="button" class="wm-tab${this.draftMode === m ? " active" : ""}" data-spar-draft-mode="${m}">${SPARRING_MODE_META[m].label}</button>`
        )
        .join("");

      const maxBtns = ([2, 4, 6, 8] as const)
        .map(
          (n) =>
            `<button type="button" class="wm-tab${this.draftMaxPlayers === n ? " active" : ""}" data-spar-draft-max="${n}">${n}P</button>`
        )
        .join("");

      const stageCards = this.state.stages
        .map(
          (s) => `<button type="button" class="spar-pick-stage${this.draftStageSlug === s.slug ? " active" : ""}" data-spar-draft-stage="${escapeHtml(s.slug)}">
            <img src="${escapeHtml(`${this.assetBase}/${s.thumbnail_path}`)}" alt="${escapeHtml(s.name)}" loading="lazy" />
            <span>${escapeHtml(s.name)}</span>
          </button>`
        )
        .join("");

      this.mount.innerHTML = `
        ${feedbackHtml}
        <div class="wm-toolbar">
          <div class="spar-room-title">Create Custom Sparring Room</div>
          <button type="button" class="wm-route-btn" data-spar-back-browser="1">← Back to Room List</button>
        </div>
        <div class="spar-create-form">
          <div class="g-inline-bar">
            <input id="spar-create-title" class="g-input" maxlength="28" placeholder="Room Title (e.g. Free Combo Practice / 1v1 Spar)" />
            <input id="spar-create-pass" class="g-input spar-pass-inp" maxlength="12" type="password" placeholder="Password (optional)" />
          </div>
          <div class="spar-rule-row">
            <span class="g-sec-lbl">MODE</span>
            <div class="wm-tabs">${modeBtns}</div>
          </div>
          <div class="spar-rule-row">
            <span class="g-sec-lbl">SLOTS</span>
            <div class="wm-tabs">${maxBtns}</div>
            ${
              this.draftMode !== "free_training"
                ? `<select id="spar-create-kills" class="g-input spar-mini-sel" aria-label="Kill Goal">
                    <option value="3"${this.draftKills === 3 ? " selected" : ""}>3 Kills</option>
                    <option value="5"${this.draftKills === 5 ? " selected" : ""}>5 Kills</option>
                    <option value="8"${this.draftKills === 8 ? " selected" : ""}>8 Kills</option>
                    <option value="12"${this.draftKills === 12 ? " selected" : ""}>12 Kills</option>
                  </select>
                  <select id="spar-create-time" class="g-input spar-mini-sel" aria-label="Time Limit">
                    <option value="180"${this.draftTimeSecs === 180 ? " selected" : ""}>3 Min</option>
                    <option value="300"${this.draftTimeSecs === 300 ? " selected" : ""}>5 Min</option>
                    <option value="420"${this.draftTimeSecs === 420 ? " selected" : ""}>7 Min</option>
                  </select>`
                : `<span class="wm-summary">Unlimited Time &amp; Practice</span>`
            }
          </div>
          <div class="spar-rule-row">
            <label class="spar-chk"><input id="spar-create-norm" type="checkbox" ${this.draftNormalized ? "checked" : ""} /> Normalized Stats</label>
            <label class="spar-chk"><input id="spar-create-items" type="checkbox" ${this.draftItems ? "checked" : ""} /> Arena Item Drops</label>
          </div>
          <div class="g-sec-lbl">SELECT 3D STAGE (${this.state.stages.length} STAGES)</div>
          <div class="spar-stage-grid">${stageCards || '<div class="wm-empty">Loading 13 authentic KOG stages...</div>'}</div>
          <div class="g-btn-row">
            <button type="button" class="wm-travel-btn g-btn" data-spar-submit-create="1">⚔ Create Room</button>
          </div>
        </div>
      `;
      return;
    }

    // Room Browser View
    const filters: Array<{ id: "all" | SparringMode; label: string }> = [
      { id: "all", label: "All Rooms" },
      { id: "free_training", label: "Free Training" },
      { id: "team_match", label: "Team Match" },
      { id: "survival", label: "Survival" },
    ];
    const filterHtml = filters
      .map(
        (f) =>
          `<button type="button" class="wm-tab${this.state.filterMode === f.id ? " active" : ""}" data-spar-filter="${f.id}">${f.label}</button>`
      )
      .join("");

    const rooms = this.state.getFilteredRooms();
    const roomsHtml = rooms
      .map((r) => {
        const st = this.state.getStageBySlug(r.stageSlug);
        const mm = SPARRING_MODE_META[r.mode];
        return `<div class="spar-list-card">
          ${st ? `<img class="spar-list-thumb" src="${escapeHtml(`${this.assetBase}/${st.thumbnail_path}`)}" alt="${escapeHtml(st.name)}" loading="lazy" />` : `<div class="spar-list-thumb"></div>`}
          <div class="spar-list-info">
            <div class="spar-list-title">
              <span class="spar-num">#${r.roomNumber}</span>
              ${escapeHtml(r.title)}
              ${r.password ? "🔒" : ""}
              <span class="g-lv-pill">${mm.badge}</span>
            </div>
            <div class="spar-list-meta">
              Stage: <b>${escapeHtml(st?.name ?? r.stageSlug)}</b> · Host: ${escapeHtml(r.hostName)} · ${r.participants.length}/${r.maxPlayers} Players
            </div>
          </div>
          <button type="button" class="wm-travel-btn g-btn" data-spar-join="${escapeHtml(r.id)}">Join</button>
        </div>`;
      })
      .join("");

    this.mount.innerHTML = `
      ${feedbackHtml}
      <div class="wm-toolbar">
        <div class="wm-tabs">${filterHtml}</div>
        <div class="g-btn-row">
          ${
            this.state.inActiveStage
              ? `<button type="button" class="wm-route-btn" data-spar-return-town="1">← Return to Town</button>`
              : ""
          }
          <button type="button" class="wm-travel-btn g-btn" data-spar-open-create="1">＋ Create Room</button>
        </div>
      </div>
      <div class="spar-room-list">${roomsHtml || '<div class="wm-empty">No matching sparring rooms. Click ＋ Create Room!</div>'}</div>
    `;
  }
}

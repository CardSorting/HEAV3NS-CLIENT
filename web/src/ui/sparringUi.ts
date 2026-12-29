/**
 * Mobile-First Interactive Roleplay & Story Rooms UI (`sparringUi.ts`).
 *
 * Full social storytelling & private 3D lounge experience (IMVU + VRChat + Tabletop Storyteller):
 *   1. **Story Rooms Browser (`rp-browser`)**:
 *      - Glassmorphic header (`✦ STORY ROOMS`, live search, `+ Host Story`, close)
 *      - Theme & `★ Saved` filter pills (`Fantasy & Lore`, `Chill & Hangout`, `Intrigue & Drama`, `Slice of Life`)
 *      - Responsive visual Story Cards with real 3D stage backdrops, Mood badge, `#EL-xxx` Room Code,
 *        Privacy badge, Bookmark star, Cast counter, and italic Scenario Hook
 *   2. **Interactive 3D Roleplay Room (`rp-room`)**:
 *      - Live 3D Atmosphere Mood Lighting (`🌅 Twilight`, `🌙 Midnight`, `🌧 Rainy`, `🔥 Hearthfire`, `✨ Arcane`)
 *        relighting all 3D avatars in real time via `SparringRoom3DStage.setAtmosphereMood()`
 *      - Chapter & Scenario Ribbon with **`✦ Act`** (Branching Story Choices + 1-Tap Quick RP Actions),
 *        **`🎲 d20`** tabletop fate rolls, **`📜 Log`** Story Chronicle, and **`📖 Direct`** Host Storyteller
 *      - Reactive In-Character Cast NPCs (`Low`, `Edan`, `Lime`, `Penensio`, `Wooden Mushroom`) with
 *        live 3D reactions, overhead card speech bubbles, and IMVU chat integration
 *      - 2+2 true `226:337` portrait 3D Cast Stage + `207:176` Center Scene Card + unified standard IMVU Chat
 */
import type { CharacterRuntimeProfile } from "../characters/types";
import type { EquipSlotId, InventoryItem } from "../inventory/types";
import { getClassDisplayName, sanitizeBrandText } from "../branding/brandIdentity";
import type { PvpManifest } from "../pvp/types";
import { downloadStoryInviteCardPng } from "../sparring/storyInviteCard";
import {
  generateCastNpcReaction,
  QUICK_RP_ACTIONS,
  ROLEPLAY_MOOD_LIST,
  ROLEPLAY_MOODS,
  STORY_TEMPLATES,
} from "../sparring/roleplayEngine";
import {
  computeSparringCardHeadAnchor,
  SparringRoom3DStage,
} from "../sparring/sparringRoom3DStage";
import {
  ROLEPLAY_THEME_LIST,
  ROLEPLAY_THEMES,
  SPARRING_BOT_PARTNERS,
  SparringRoomState,
  type OnlineRpRoomSnapshotInput,
} from "../sparring/sparringRoomState";
import type {
  RoleplayMoodId,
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
  onRefreshOnlineRooms?: () => Promise<readonly OnlineRpRoomSnapshotInput[]>;
  getSelfAccountId?: () => string | null;
  onGetOnlineRoom?: (roomId: string) => Promise<OnlineRpRoomSnapshotInput | null>;
  onCreateOnlineRoom?: (input: {
    host_nickname: string;
    host_hero_id: string;
    title: string;
    scenario: string;
    theme: string;
    mood: string;
    stage_slug: string;
    max_players: number;
    rp_room_only: true;
  }) => Promise<OnlineRpRoomSnapshotInput | null>;
  onJoinOnlineRoom?: (
    roomId: string,
    input: { nickname: string; hero_id: string; rp_room_only: true }
  ) => Promise<OnlineRpRoomSnapshotInput | null>;
  onLeaveOnlineRoom?: (roomId: string) => Promise<boolean>;
  onAppendOnlineChronicle?: (
    roomId: string,
    input: { sender: string; kind: string; text: string }
  ) => Promise<boolean>;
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

function formatRoleplayInline(s: string): string {
  return escapeHtml(s).replace(/\*([^*]+)\*/g, '<em class="rp-ital">$1</em>');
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
  private chronicleOpen = false;
  private actionsOpen = false;
  private castMenuOpen = false;

  // Active overhead speech bubbles per Cast NPC slot (slotIndex -> { text, timer })
  private readonly npcBubbles = new Map<number, { text: string; timer: ReturnType<typeof setTimeout> }>();
  private pendingNpcReplyTimer: ReturnType<typeof setTimeout> | null = null;
  private roomPresenceTimer: ReturnType<typeof setInterval> | null = null;
  private presencePollInFlight = false;
  private lastOnlineRoomsSig = "";
  private readonly seenRemoteChronicleIds = new Set<string>();

  // Host Story Creator draft state
  private draftTheme: RoleplayThemeId = "fantasy";
  private draftMood: RoleplayMoodId = "twilight";
  private draftTitle: string = STORY_TEMPLATES[0]!.title;
  private draftScenario: string = STORY_TEMPLATES[0]!.scenario;
  private draftChoices: string[] = [...STORY_TEMPLATES[0]!.choices];
  private draftStageSlug = STORY_TEMPLATES[0]!.stageSlug;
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
      this.stopRoomPresenceSync();
      this.stage3d.stop();
      return;
    }
    this.syncStage3D();
    this.startRoomPresenceSync();
    void this.pollLiveRoomPresence();
  }

  private startRoomPresenceSync(): void {
    if (this.roomPresenceTimer !== null) return;
    this.roomPresenceTimer = setInterval(() => {
      if (!this.windowVisible) return;
      if (typeof document !== "undefined" && document.hidden) return;
      void this.pollLiveRoomPresence();
    }, 3_000);
    const maybeUnref = this.roomPresenceTimer as unknown as { unref?: () => void };
    if (typeof maybeUnref.unref === "function") maybeUnref.unref();
  }

  private stopRoomPresenceSync(): void {
    if (this.roomPresenceTimer !== null) {
      clearInterval(this.roomPresenceTimer);
      this.roomPresenceTimer = null;
    }
  }

  private async pollLiveRoomPresence(): Promise<void> {
    if (this.presencePollInFlight) return;
    this.presencePollInFlight = true;
    try {
      const active = this.state.getActiveRoom();
      if (this.state.view === "room" && active?.isOnlineServerRoom && this.cb.onGetOnlineRoom) {
        const fresh = await this.cb.onGetOnlineRoom(active.id);
        if (fresh) {
          const selfId = this.cb.getSelfAccountId?.() ?? null;
          const res = this.state.syncSingleOnlineRoom(fresh, selfId);
          const selfNick =
            res.room.participants.find((p) => p.isPlayer)?.nickname.toLowerCase() ?? "";
          if (res.participantsChanged) {
            this.render();
          }
          for (const entry of res.newChronicles) {
            if (this.seenRemoteChronicleIds.has(entry.id)) continue;
            this.seenRemoteChronicleIds.add(entry.id);
            if (this.seenRemoteChronicleIds.size > 256) {
              const first = this.seenRemoteChronicleIds.values().next().value;
              if (first) this.seenRemoteChronicleIds.delete(first);
            }
            if (entry.speaker.toLowerCase() === selfNick) continue;
            const speakerSlot = res.room.participants.find(
              (p) => p.nickname.toLowerCase() === entry.speaker.toLowerCase()
            );
            if (speakerSlot) {
              this.stage3d.triggerSlotReaction(speakerSlot.slotIndex);
              this.showCastCardBubble(speakerSlot.slotIndex, entry.text);
            }
            this.cb.onStoryNarration?.(`[${entry.speaker}]: ${entry.text}`);
          }
        }
        return;
      }
      await this.refreshOnlineRpRooms();
    } catch {
      // Non-fatal transient poll error
    } finally {
      this.presencePollInFlight = false;
    }
  }

  public async refreshOnlineRpRooms(): Promise<number> {
    if (!this.cb.onRefreshOnlineRooms) return 0;
    try {
      const onlineRooms = await this.cb.onRefreshOnlineRooms();
      const selfId = this.cb.getSelfAccountId?.() ?? null;
      const sig = onlineRooms
        .map(
          (r) =>
            `${r.room_id}:${r.title}:${(r.slots ?? [])
              .filter((s) => Boolean(s.occupant_nickname))
              .map((s) => `${s.slot_index}:${s.occupant_nickname}`)
              .join(",")}`
        )
        .join(";");
      const count = this.state.syncOnlineRpRooms(onlineRooms, selfId);
      if (sig !== this.lastOnlineRoomsSig) {
        this.lastOnlineRoomsSig = sig;
        if (this.state.view === "browser") {
          this.render();
        }
      }
      return count;
    } catch {
      return 0;
    }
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

  /** Called by `main.ts` whenever the player sends a chat message inside an active Story Room! */
  public handlePlayerChatMessage(sender: string, text: string): void {
    const room = this.state.getActiveRoom();
    if (!room || this.state.view !== "room") return;
    this.state.recordChronicleDialogue(sender, text);
    if (room.isOnlineServerRoom && this.cb.onAppendOnlineChronicle) {
      void this.cb.onAppendOnlineChronicle(room.id, { sender, kind: "dialogue", text });
    }
    this.scheduleCastNpcReaction(text, "chat");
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

  private clearNpcBubbles(): void {
    if (this.pendingNpcReplyTimer) {
      clearTimeout(this.pendingNpcReplyTimer);
      this.pendingNpcReplyTimer = null;
    }
    for (const entry of this.npcBubbles.values()) {
      clearTimeout(entry.timer);
    }
    this.npcBubbles.clear();
  }

  /** Triggers a natural ~750ms in-character Cast NPC reply with 3D reaction + card overhead bubble + IMVU chat! */
  private scheduleCastNpcReaction(triggerText: string, kind: "chat" | "choice" | "dice"): void {
    const room = this.state.getActiveRoom();
    if (!room || this.state.view !== "room") return;
    const bots = room.participants.filter((p) => p.isBot && p.botEpicId);
    if (bots.length === 0) return;

    if (this.pendingNpcReplyTimer) {
      clearTimeout(this.pendingNpcReplyTimer);
      this.pendingNpcReplyTimer = null;
    }

    const bot = bots[Math.floor(Math.random() * bots.length)]!;
    const roomId = room.id;
    const theme = room.theme;
    const botSlot = bot.slotIndex;
    const botEpicId = bot.botEpicId!;

    this.pendingNpcReplyTimer = setTimeout(() => {
      this.pendingNpcReplyTimer = null;
      const curRoom = this.state.getActiveRoom();
      if (!curRoom || curRoom.id !== roomId || this.state.view !== "room") return;
      const reply = generateCastNpcReaction(botEpicId, theme, triggerText, kind, Date.now());
      if (!reply) return;

      this.state.recordChronicleDialogue(reply.speaker, reply.text);
      this.stage3d.triggerSlotReaction(botSlot);
      this.showCastCardBubble(botSlot, reply.text);
      this.cb.onStoryNarration?.(`[${reply.speaker}]: ${reply.text}`);
    }, 750);
  }

  private showCastCardBubble(slotIndex: number, text: string): void {
    const prev = this.npcBubbles.get(slotIndex);
    if (prev) clearTimeout(prev.timer);

    const timer = setTimeout(() => {
      this.npcBubbles.delete(slotIndex);
      const el = this.mount.querySelector<HTMLElement>(
        `.rp-cast-card[data-slot-card="${slotIndex}"] .rp-npc-bubble`
      );
      el?.remove();
    }, 5600);

    this.npcBubbles.set(slotIndex, { text, timer });

    // Patch the DOM node in-place (zero full innerHTML rebuild so 3D canvas & focus stay untouched!)
    const card = this.mount.querySelector<HTMLElement>(
      `.rp-cast-card[data-slot-card="${slotIndex}"]`
    );
    if (!card) return;
    let bubble = card.querySelector<HTMLElement>(".rp-npc-bubble");
    if (!bubble) {
      bubble = document.createElement("div");
      bubble.className = "rp-npc-bubble";
      card.appendChild(bubble);
    }
    bubble.innerHTML = formatRoleplayInline(text);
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
    this.stage3d.setAtmosphereMood(active.mood);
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
    if (
      room &&
      this.state.view === "room" &&
      !this.mapPickerOpen &&
      !this.scenarioModalOpen &&
      !this.chronicleOpen
    ) {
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
    this.chronicleOpen = false;
    this.actionsOpen = false;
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
        this.chronicleOpen = false;
        this.actionsOpen = false;
        this.castMenuOpen = false;
        this.cb.onClose();
        return;
      }

      // Bookmark / Favorite Story Room star button (stops card join propagation)
      const favBtn = target.closest<HTMLButtonElement>("[data-rp-fav]");
      if (favBtn?.dataset.rpFav) {
        e.stopPropagation();
        this.state.toggleFavoriteRoom(favBtn.dataset.rpFav);
        this.render();
        return;
      }

      if (target.closest("[data-rp-filter-favs]")) {
        this.state.filterFavoritesOnly = !this.state.filterFavoritesOnly;
        this.render();
        return;
      }

      const themeFilterBtn = target.closest<HTMLButtonElement>("[data-rp-theme-filter]");
      if (themeFilterBtn?.dataset.rpThemeFilter) {
        this.state.filterFavoritesOnly = false;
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

      const draftTplBtn = target.closest<HTMLButtonElement>("[data-rp-draft-tpl]");
      if (draftTplBtn?.dataset.rpDraftTpl) {
        const tpl = STORY_TEMPLATES.find((t) => t.id === draftTplBtn.dataset.rpDraftTpl);
        if (tpl) {
          this.draftTheme = tpl.theme;
          this.draftMood = tpl.mood;
          this.draftTitle = tpl.title;
          this.draftScenario = tpl.scenario;
          this.draftChoices = [...tpl.choices];
          this.draftStageSlug = tpl.stageSlug;
          this.render();
        }
        return;
      }

      const draftThemeBtn = target.closest<HTMLButtonElement>("[data-rp-draft-theme]");
      if (draftThemeBtn?.dataset.rpDraftTheme) {
        const nextTheme = draftThemeBtn.dataset.rpDraftTheme as RoleplayThemeId;
        this.draftTheme = nextTheme;
        const tpl = STORY_TEMPLATES.find((t) => t.theme === nextTheme);
        const spec = ROLEPLAY_THEMES[nextTheme];
        this.draftTitle = tpl?.title ?? spec.sampleTitles[0]!;
        this.draftScenario = tpl?.scenario ?? spec.defaultScenario;
        if (tpl) {
          this.draftMood = tpl.mood;
          this.draftStageSlug = tpl.stageSlug;
          this.draftChoices = [...tpl.choices];
        }
        this.render();
        return;
      }

      const draftMoodBtn = target.closest<HTMLButtonElement>("[data-rp-draft-mood]");
      if (draftMoodBtn?.dataset.rpDraftMood) {
        this.draftMood = draftMoodBtn.dataset.rpDraftMood as RoleplayMoodId;
        this.render();
        return;
      }

      if (target.closest("[data-spar-random-title]")) {
        const tpl = STORY_TEMPLATES[Math.floor(Math.random() * STORY_TEMPLATES.length)]!;
        this.draftTheme = tpl.theme;
        this.draftMood = tpl.mood;
        this.draftTitle = tpl.title;
        this.draftScenario = tpl.scenario;
        this.draftChoices = [...tpl.choices];
        this.draftStageSlug = tpl.stageSlug;
        this.render();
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
          mood: this.draftMood,
          scenario: this.draftScenario,
          choices: this.draftChoices,
        });
        if (!res.ok) {
          this.setFeedback(res.error ?? "Could not host story room.", true);
        } else {
          this.createModalOpen = false;
          this.clearNpcBubbles();
          this.feedback = "";
          const hostedLocal = res.room!;
          this.cb.onLog(`[STORY] Hosted Room ${hostedLocal.roomCode}: '${hostedLocal.title}'`);
          if (hostedLocal.scenario) {
            this.cb.onStoryNarration?.(`[Storyteller]: *${hostedLocal.scenario}*`);
          }
          this.render();
          if (this.cb.onCreateOnlineRoom) {
            const me = hostedLocal.participants.find((p) => p.isPlayer);
            void this.cb
              .onCreateOnlineRoom({
                host_nickname: me?.nickname ?? hostedLocal.hostName,
                host_hero_id: me?.heroId ?? "elsword",
                title: hostedLocal.title,
                scenario: hostedLocal.scenario,
                theme: hostedLocal.theme,
                mood: hostedLocal.mood,
                stage_slug: hostedLocal.stageSlug,
                max_players: hostedLocal.maxPlayers,
                rp_room_only: true,
              })
              .then((serverRec) => {
                if (!serverRec) return;
                const promoted = this.state.promoteLocalRoomToOnline(
                  hostedLocal.id,
                  serverRec,
                  this.cb.getSelfAccountId?.() ?? null
                );
                for (const c of promoted.chronicle) {
                  this.seenRemoteChronicleIds.add(c.id);
                }
                this.cb.onLog(
                  `[STORY] Online Room ${promoted.roomCode} is now LIVE for friends!`
                );
                if (this.state.activeRoomId === promoted.id) {
                  this.render();
                }
              });
          }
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
        const wasOnlineRoom = Boolean(room?.isOnlineServerRoom);
        const res = this.state.joinRoom(rid, pass);
        if (!res.ok) {
          this.setFeedback(res.error ?? "Could not join room.", true);
        } else {
          this.clearNpcBubbles();
          this.feedback = "";
          this.castMenuOpen = false;
          this.actionsOpen = false;
          this.scenarioModalOpen = false;
          this.chronicleOpen = false;
          if (res.room?.scenario) {
            this.cb.onStoryNarration?.(`[Storyteller]: *${res.room.scenario}*`);
          }
          if (wasOnlineRoom && res.room && this.cb.onJoinOnlineRoom) {
            for (const c of res.room.chronicle) {
              this.seenRemoteChronicleIds.add(c.id);
            }
            const me = res.room.participants.find((p) => p.isPlayer);
            void this.cb
              .onJoinOnlineRoom(rid, {
                nickname: me?.nickname ?? "Adventurer",
                hero_id: me?.heroId ?? "elsword",
                rp_room_only: true,
              })
              .then((serverRec) => {
                if (!serverRec) return;
                const synced = this.state.syncSingleOnlineRoom(
                  serverRec,
                  this.cb.getSelfAccountId?.() ?? null
                );
                for (const c of synced.room.chronicle) {
                  this.seenRemoteChronicleIds.add(c.id);
                }
                if (this.state.activeRoomId === rid) {
                  this.render();
                }
              });
          } else {
            this.scheduleCastNpcReaction("hello welcome", "chat");
          }
          this.render();
        }
        return;
      }

      if (target.closest("[data-spar-leave]")) {
        const prevRoom = this.state.getActiveRoom();
        const wasInStage = this.state.inActiveStage;
        this.clearNpcBubbles();
        this.mapPickerOpen = false;
        this.scenarioModalOpen = false;
        this.chronicleOpen = false;
        this.actionsOpen = false;
        this.castMenuOpen = false;
        this.state.leaveActiveRoom();
        if (prevRoom?.isOnlineServerRoom && this.cb.onLeaveOnlineRoom) {
          void this.cb.onLeaveOnlineRoom(prevRoom.id);
        }
        this.render();
        if (wasInStage) {
          void this.cb.onReturnToTown();
        }
        return;
      }

      // Copy shareable Room Invite Code (`EL-102`)
      if (target.closest("[data-rp-copy-code]")) {
        const room = this.state.getActiveRoom();
        if (room) {
          const inviteText = `Join my Story Room "${room.title}" (${room.roomCode})`;
          if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(inviteText).catch(() => {});
          }
          this.setFeedback(`Copied invite code ${room.roomCode}!`, false);
        }
        return;
      }

      // Export shareable PNG Story Room Invite Card
      if (target.closest("[data-rp-export-invite]")) {
        const room = this.state.getActiveRoom();
        if (room) {
          const theme = ROLEPLAY_THEMES[room.theme] ?? ROLEPLAY_THEMES.fantasy;
          const mood = ROLEPLAY_MOODS[room.mood] ?? ROLEPLAY_MOODS.twilight;
          const ok = downloadStoryInviteCardPng({
            title: room.title,
            roomCode: room.roomCode,
            themeLabel: theme.shortLabel,
            moodLabel: mood.label,
            stageName: this.state.getStageBySlug(room.stageSlug)?.name ?? room.stageSlug,
            castCount: room.participants.length,
            maxCast: Math.max(room.participants.length, 4),
          });
          this.setFeedback(
            ok ? `Saved PNG invite card for ${room.roomCode}!` : "Unable to export invite card.",
            !ok
          );
        }
        return;
      }

      if (target.closest("[data-rp-toggle-actions]")) {
        this.actionsOpen = !this.actionsOpen;
        this.castMenuOpen = false;
        this.render();
        return;
      }

      if (target.closest("[data-rp-roll-dice]")) {
        const res = this.state.rollFateDice(20);
        if (res.ok && res.outcome) {
          const activeRoom = this.state.getActiveRoom();
          const me = activeRoom?.participants.find((p) => p.isPlayer);
          const speaker = me?.nickname ?? "You";
          this.stage3d.playPlayerReadyPose();
          const line = `🎲 ${res.outcome.narration}`;
          this.cb.onStoryNarration?.(`[${speaker}]: ${line}`);
          if (activeRoom?.isOnlineServerRoom && this.cb.onAppendOnlineChronicle) {
            void this.cb.onAppendOnlineChronicle(activeRoom.id, {
              sender: speaker,
              kind: "dice",
              text: line,
            });
          }
          this.scheduleCastNpcReaction(res.outcome.label, "dice");
          this.actionsOpen = false;
          this.render();
        }
        return;
      }

      const choiceBtn = target.closest<HTMLButtonElement>("[data-rp-choice-idx]");
      if (choiceBtn?.dataset.rpChoiceIdx !== undefined) {
        const idx = Number(choiceBtn.dataset.rpChoiceIdx);
        const res = this.state.triggerStoryChoice(idx);
        if (res.ok && res.choiceText) {
          const activeRoom = this.state.getActiveRoom();
          const me = activeRoom?.participants.find((p) => p.isPlayer);
          const speaker = me?.nickname ?? "You";
          this.stage3d.playPlayerReadyPose();
          const line = `*Ch.${res.chapter} — ${res.choiceText}*`;
          this.cb.onStoryNarration?.(`[${speaker}]: ${line}`);
          if (activeRoom?.isOnlineServerRoom && this.cb.onAppendOnlineChronicle) {
            void this.cb.onAppendOnlineChronicle(activeRoom.id, {
              sender: speaker,
              kind: "choice",
              text: line,
            });
          }
          this.scheduleCastNpcReaction(res.choiceText, "choice");
          this.actionsOpen = false;
          this.render();
        }
        return;
      }

      const quickActBtn = target.closest<HTMLButtonElement>("[data-rp-quick-act]");
      if (quickActBtn?.dataset.rpQuickAct) {
        const txt = quickActBtn.dataset.rpQuickAct;
        const activeRoom = this.state.getActiveRoom();
        const me = activeRoom?.participants.find((p) => p.isPlayer);
        const speaker = me?.nickname ?? "You";
        this.state.recordChronicleDialogue(speaker, txt);
        this.stage3d.playPlayerReadyPose();
        this.cb.onStoryNarration?.(`[${speaker}]: ${txt}`);
        if (activeRoom?.isOnlineServerRoom && this.cb.onAppendOnlineChronicle) {
          void this.cb.onAppendOnlineChronicle(activeRoom.id, {
            sender: speaker,
            kind: "dialogue",
            text: txt,
          });
        }
        this.scheduleCastNpcReaction(txt, "chat");
        this.actionsOpen = false;
        this.render();
        return;
      }

      if (target.closest("[data-rp-toggle-chronicle]")) {
        this.chronicleOpen = !this.chronicleOpen;
        this.actionsOpen = false;
        this.castMenuOpen = false;
        this.render();
        return;
      }

      if (target.closest("[data-rp-close-chronicle]")) {
        this.chronicleOpen = false;
        this.render();
        return;
      }

      if (target.closest("[data-rp-toggle-cast]")) {
        this.castMenuOpen = !this.castMenuOpen;
        this.actionsOpen = false;
        this.render();
        return;
      }

      if (target.closest("[data-rp-open-scenario]")) {
        this.scenarioModalOpen = true;
        this.castMenuOpen = false;
        this.actionsOpen = false;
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

      const roomMoodBtn = target.closest<HTMLButtonElement>("[data-rp-room-mood]");
      if (roomMoodBtn?.dataset.rpRoomMood) {
        const mood = roomMoodBtn.dataset.rpRoomMood as RoleplayMoodId;
        this.state.setRoomMood(mood);
        this.stage3d.setAtmosphereMood(mood);
        this.render();
        return;
      }

      const applyTplBtn = target.closest<HTMLButtonElement>("[data-rp-apply-tpl]");
      if (applyTplBtn?.dataset.rpApplyTpl) {
        const res = this.state.applyStoryTemplate(applyTplBtn.dataset.rpApplyTpl);
        if (res.ok && res.room) {
          this.scenarioModalOpen = false;
          this.stage3d.setAtmosphereMood(res.room.mood);
          this.cb.onStoryNarration?.(`[Storyteller]: *Ch.${res.room.chapter} — ${res.room.scenario}*`);
          this.scheduleCastNpcReaction(res.room.scenario, "choice");
          this.render();
        }
        return;
      }

      if (target.closest("[data-rp-save-scenario]")) {
        const inp = this.mount.querySelector<HTMLTextAreaElement>("#rp-edit-scenario");
        const passInp = this.mount.querySelector<HTMLInputElement>("#rp-edit-pass");
        if (passInp) {
          this.state.setRoomPrivacy(passInp.value);
        }
        const txt = inp?.value ?? "";
        const res = this.state.pushStoryBeat(txt);
        if (!res.ok) {
          this.setFeedback(res.error ?? "Could not update scenario.", true);
        } else {
          this.scenarioModalOpen = false;
          this.feedback = "";
          this.cb.onStoryNarration?.(`[Storyteller]: *Ch.${res.room?.chapter} — ${res.room?.scenario}*`);
          this.scheduleCastNpcReaction(res.room?.scenario ?? "", "choice");
          this.render();
        }
        return;
      }

      if (target.closest("[data-spar-open-map-picker]")) {
        this.mapPickerOpen = true;
        this.castMenuOpen = false;
        this.actionsOpen = false;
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
          this.scheduleCastNpcReaction("hello welcome", "chat");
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

    // Interactive 360° 3D Avatar Turntable Drag + Tap-to-React on any occupied Cast Card!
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
    const favCount = this.state.favoriteRoomIds.size;

    const themePillsHtml = [
      `<button type="button" class="rp-theme-pill ${!this.state.filterFavoritesOnly && this.state.filterTheme === "all" ? "is-active" : ""}" data-rp-theme-filter="all">✨ All Stories <span>${totalRooms}</span></button>`,
      `<button type="button" class="rp-theme-pill ${this.state.filterFavoritesOnly ? "is-active" : ""}" style="--rp-accent:#facc15" data-rp-filter-favs>★ Saved <span>${favCount}</span></button>`,
      ...ROLEPLAY_THEME_LIST.map((t) => {
        const cnt = this.state.rooms.filter((r) => r.theme === t.id).length;
        return `<button type="button" class="rp-theme-pill ${!this.state.filterFavoritesOnly && this.state.filterTheme === t.id ? "is-active" : ""}" style="--rp-accent:${t.accent}" data-rp-theme-filter="${t.id}">${t.icon} ${escapeHtml(t.shortLabel)} <span>${cnt}</span></button>`;
      }),
    ].join("");

    const cardsHtml =
      rooms.length === 0
        ? `<div class="rp-empty-state">
            <div class="rp-empty-ico">🎭</div>
            <div class="rp-empty-title">No Matching Story Rooms</div>
            <div class="rp-empty-sub">Start a new interactive storyline with your own theme, mood lighting, backdrop, and cast!</div>
            <button type="button" class="rp-host-btn" data-spar-open-create>+ Host a Story</button>
          </div>`
        : rooms
            .map((r) => {
              const theme = ROLEPLAY_THEMES[r.theme] ?? ROLEPLAY_THEMES.fantasy;
              const mood = ROLEPLAY_MOODS[r.mood] ?? ROLEPLAY_MOODS.twilight;
              const openCap = this.state.getOpenCapacity(r);
              const isFav = this.state.favoriteRoomIds.has(r.id);
              const { name: sceneName, thumb } = this.resolveStageThumbnail(r.stageSlug);
              return `
                <article class="rp-story-card" style="--rp-accent:${theme.accent}" data-spar-join="${r.id}" role="button" tabindex="0">
                  <div class="rp-card-banner">
                    <img src="${thumb}" alt="${escapeHtml(sceneName)}" loading="lazy" />
                    <div class="rp-card-banner-top">
                      <span class="rp-badge-theme">${theme.icon} ${escapeHtml(theme.shortLabel)}</span>
                      <div class="rp-card-badges-right">
                        <span class="rp-badge-cast" title="${mood.label} Atmosphere">${mood.icon}</span>
                        <span class="rp-badge-privacy ${r.password ? "is-private" : ""}">${r.password ? "🔒 Private" : "🌐 Open"}</span>
                        <span class="rp-badge-cast">👥 ${r.participants.length}/${openCap}</span>
                      </div>
                    </div>
                    <span class="rp-badge-scene">📍 ${escapeHtml(sceneName)} · ${escapeHtml(r.roomCode)}</span>
                    <button type="button" class="rp-fav-star ${isFav ? "is-fav" : ""}" data-rp-fav="${r.id}" title="${isFav ? "Remove bookmark" : "Bookmark story"}" aria-label="Bookmark story">${isFav ? "★" : "☆"}</button>
                  </div>
                  <div class="rp-card-body">
                    <h3 class="rp-card-title">${escapeHtml(sanitizeBrandText(r.title))}</h3>
                    <p class="rp-card-scenario">“${escapeHtml(sanitizeBrandText(r.scenario))}”</p>
                    <div class="rp-card-foot">
                      <span class="rp-card-host">Hosted by <b>${escapeHtml(sanitizeBrandText(r.hostName))}</b> · Ch.${r.chapter}</span>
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
            <input id="rp-browser-search" class="rp-search-inp" type="search" placeholder="Search stories, themes, codes (H3-102)..." value="${escapeHtml(this.state.searchQuery)}" aria-label="Search Story Rooms" />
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
    const mood = ROLEPLAY_MOODS[room.mood] ?? ROLEPLAY_MOODS.twilight;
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
      const activeNpcBubble = !occ.isPlayer ? this.npcBubbles.get(slotIdx) : undefined;
      return `
        <div class="els-pcard els-pcard-filled rp-cast-card ${occ.isPlayer ? "is-me" : ""}" data-slot-card="${slotIdx}">
          <div class="rp-card-aura" aria-hidden="true"></div>
          ${occ.isHost ? `<span class="rp-host-crown">👑 Host</span>` : ""}
          ${activeNpcBubble ? `<div class="rp-npc-bubble">${formatRoleplayInline(activeNpcBubble.text)}</div>` : ""}
          <div class="els-pcard-3d-viewport${alreadyLoaded ? " is-3d-ready" : ""}" data-slot-idx="${slotIdx}" title="Drag to spin 360° · Tap to react">
            <span class="els-pcard-3d-loading" aria-hidden="true">Loading 3D…</span>
          </div>
          <div class="els-pcard-footer-stack">
            <div class="els-pcard-plate rp-cast-plate">
              <div class="els-pcard-name-row">
                <span class="els-pcard-nick">${escapeHtml(sanitizeBrandText(occ.nickname))}</span>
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
                <span class="els-pcard-cls">${escapeHtml(getClassDisplayName(occ.classTitle))}</span>
              </div>
            </div>
          </div>
        </div>`;
    };

    return `
      <div class="els-spar-screen els-spar-room rp-room-screen" style="--rp-accent:${mood.accentHex}">
        <!-- TOP STORY HEADER -->
        <header class="rp-room-header">
          <div class="rp-room-title-group">
            <button type="button" class="rp-hdr-ico-btn" data-spar-leave title="Back to Story Rooms" aria-label="Back to Story Rooms">←</button>
            <span class="rp-badge-theme" title="${escapeHtml(theme.shortLabel)}">${theme.icon} <span class="rp-theme-lbl">${escapeHtml(theme.shortLabel)}</span></span>
            <span class="rp-room-title" title="${escapeHtml(sanitizeBrandText(room.title))}">${escapeHtml(sanitizeBrandText(room.title))}</span>
            <span class="rp-room-cast-cnt" title="${escapeHtml(mood.label)} Mood · ${room.participants.length}/${openCap} Cast">${mood.icon} ${room.participants.length}/${openCap}</span>
          </div>
          <div class="rp-room-header-acts">
            <button type="button" class="rp-code-chip" data-rp-copy-code title="Copy shareable room code (${escapeHtml(room.roomCode)})">${room.password ? "🔒" : "🌐"} ${escapeHtml(room.roomCode)}<span class="rp-code-copy-ico"> 📋</span></button>
            <button type="button" class="rp-hdr-ico-btn" data-rp-export-invite title="Download PNG Story Room Invite Card" aria-label="Download Invite Card">📸</button>
            <button type="button" class="rp-hdr-pill" data-rp-toggle-chronicle title="Open Story Chronicle Transcript">📜 <span class="rp-hdr-lbl">Log</span> <em>${room.chronicle.length}</em></button>
            ${
              isHost
                ? `
              <button type="button" class="rp-hdr-pill" data-rp-open-scenario title="Direct Storyline, Mood Lighting & Templates">📖 <span class="rp-hdr-lbl">Direct</span></button>
              <div class="rp-cast-dropdown-wrap">
                <button type="button" class="rp-hdr-pill is-cast ${this.castMenuOpen ? "is-open" : ""}" data-rp-toggle-cast title="Invite NPC Cast Partner">+ <span class="rp-hdr-lbl">Cast</span> ▾</button>
                ${
                  this.castMenuOpen
                    ? `<div class="rp-cast-popover">
                        <div class="rp-cast-pop-head">Invite Scene Cast</div>
                        ${SPARRING_BOT_PARTNERS.map(
                          (b) =>
                            `<button type="button" class="rp-cast-opt" data-spar-add-bot="${b.id}">+ ${escapeHtml(b.nickname)} <span>${escapeHtml(getClassDisplayName(b.classTitle))}</span></button>`
                        ).join("")}
                      </div>`
                    : ""
                }
              </div>`
                : ""
            }
            <button type="button" class="rp-close-btn rp-room-close" data-spar-close-all aria-label="Close Story Rooms" title="Close Story Rooms">✕</button>
          </div>
        </header>

        <!-- LIVE INTERACTIVE SCENARIO RIBBON + BRANCHING CHOICES & D20 FATE ROLL -->
        <div class="rp-scenario-ribbon">
          <span class="rp-scenario-tag">Ch.${room.chapter}</span>
          <span class="rp-scenario-text">“${escapeHtml(room.scenario)}”</span>
          <div class="rp-ribbon-acts">
            <div class="rp-act-pop-wrap">
              <button type="button" class="rp-scenario-act-btn ${this.actionsOpen ? "is-open" : ""}" data-rp-toggle-actions title="Interactive Story Choices & Quick RP Actions">✦ Act ▾</button>
              ${
                this.actionsOpen
                  ? `<div class="rp-actions-popover">
                      <div class="rp-cast-pop-head">Interactive Story Choices</div>
                      ${room.choices
                        .map(
                          (ch, idx) =>
                            `<button type="button" class="rp-choice-btn" data-rp-choice-idx="${idx}">${escapeHtml(ch)}</button>`
                        )
                        .join("")}
                      <div class="rp-cast-pop-head">1-Tap Roleplay Actions</div>
                      <div class="rp-quick-acts-grid">
                        ${QUICK_RP_ACTIONS.map(
                          (a) =>
                            `<button type="button" class="rp-quick-act-chip" data-rp-quick-act="${escapeHtml(a.text)}">${escapeHtml(a.label)}</button>`
                        ).join("")}
                      </div>
                    </div>`
                  : ""
              }
            </div>
            <button type="button" class="rp-scenario-edit-btn" data-rp-roll-dice title="Roll d20 Fate Dice for dramatic story outcome">🎲 d20</button>
          </div>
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
                <button type="button" class="rp-ghost-btn" data-rp-switch-side title="Move to the other side of the stage">⇄ Switch Seat</button>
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
        ${this.chronicleOpen ? this.renderChronicleModal(room) : ""}
      </div>
    `;
  }

  /** SCREEN 3: Mobile-First `Host a Story` Modal with 8 Curated Templates & Live Mood Lighting */
  private renderHostStoryModal(): string {
    return `
      <div class="els-modal-backdrop">
        <div class="rp-modal-card">
          <div class="rp-modal-head">
            <span class="rp-modal-title">✦ Host a Story Room</span>
            <button type="button" class="rp-close-btn" data-spar-close-create aria-label="Close">✕</button>
          </div>
          <div class="rp-modal-body">
            <label class="rp-field-lbl">Quick Storyline Templates (1-Tap Fill)</label>
            <div class="rp-tpl-strip">
              ${STORY_TEMPLATES.map((tpl) => {
                const tm = ROLEPLAY_THEMES[tpl.theme];
                return `<button type="button" class="rp-tpl-chip ${this.draftTitle === tpl.title ? "is-active" : ""}" data-rp-draft-tpl="${tpl.id}">${tm.icon} ${escapeHtml(tpl.title)}</button>`;
              }).join("")}
            </div>

            <div class="rp-two-col">
              <div class="rp-col-field">
                <label class="rp-field-lbl">Story Theme</label>
                <div class="rp-modal-themes">
                  ${ROLEPLAY_THEME_LIST.map(
                    (t) =>
                      `<button type="button" class="rp-theme-pill is-compact ${this.draftTheme === t.id ? "is-active" : ""}" style="--rp-accent:${t.accent}" data-rp-draft-theme="${t.id}">${t.icon} ${escapeHtml(t.shortLabel)}</button>`
                  ).join("")}
                </div>
              </div>
              <div class="rp-col-field">
                <label class="rp-field-lbl">3D Lighting Mood</label>
                <div class="rp-modal-themes">
                  ${ROLEPLAY_MOOD_LIST.map(
                    (m) =>
                      `<button type="button" class="rp-theme-pill is-compact ${this.draftMood === m.id ? "is-active" : ""}" style="--rp-accent:${m.accentHex}" data-rp-draft-mood="${m.id}">${m.icon} ${escapeHtml(m.label)}</button>`
                  ).join("")}
                </div>
              </div>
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

  /** Host Live Storyteller Director Modal: Live 3D Mood Lighting, Templates, Privacy & Plot Twists */
  private renderEditScenarioModal(room: SparringRoom): string {
    return `
      <div class="els-modal-backdrop">
        <div class="rp-modal-card">
          <div class="rp-modal-head">
            <span class="rp-modal-title">📖 Live Storyteller Director · Ch.${room.chapter}</span>
            <button type="button" class="rp-close-btn" data-rp-close-scenario aria-label="Close">✕</button>
          </div>
          <div class="rp-modal-body">
            <label class="rp-field-lbl">Live 3D Stage Lighting &amp; Mood</label>
            <div class="rp-modal-themes">
              ${ROLEPLAY_MOOD_LIST.map(
                (m) =>
                  `<button type="button" class="rp-theme-pill is-compact ${room.mood === m.id ? "is-active" : ""}" style="--rp-accent:${m.accentHex}" data-rp-room-mood="${m.id}">${m.icon} ${escapeHtml(m.label)}</button>`
              ).join("")}
            </div>

            <label class="rp-field-lbl">Room Theme</label>
            <div class="rp-modal-themes">
              ${ROLEPLAY_THEME_LIST.map(
                (t) =>
                  `<button type="button" class="rp-theme-pill is-compact ${room.theme === t.id ? "is-active" : ""}" style="--rp-accent:${t.accent}" data-rp-room-theme="${t.id}">${t.icon} ${escapeHtml(t.shortLabel)}</button>`
              ).join("")}
            </div>

            <label class="rp-field-lbl">Switch Chapter to Preset Storyline</label>
            <div class="rp-tpl-strip">
              ${STORY_TEMPLATES.map(
                (tpl) =>
                  `<button type="button" class="rp-tpl-chip" data-rp-apply-tpl="${tpl.id}">${ROLEPLAY_THEMES[tpl.theme].icon} ${escapeHtml(tpl.title)}</button>`
              ).join("")}
            </div>

            <label class="rp-field-lbl" for="rp-edit-scenario">Push Next Plot Twist / Story Beat (broadcasts to Cast)</label>
            <textarea id="rp-edit-scenario" class="rp-textarea" rows="2" maxlength="180" placeholder="Describe what happens next in the story...">${escapeHtml(room.scenario)}</textarea>

            <label class="rp-field-lbl" for="rp-edit-pass">Room Privacy Passcode (clear for Open)</label>
            <input id="rp-edit-pass" class="rp-inp" maxlength="12" placeholder="Open Room (no passcode)" value="${escapeHtml(room.password ?? "")}" />

            <div class="rp-modal-foot">
              <button type="button" class="rp-ghost-btn" data-rp-close-scenario>Cancel</button>
              <button type="button" class="rp-host-btn" data-rp-save-scenario>✦ Advance Chapter &amp; Narrate</button>
            </div>
          </div>
        </div>
      </div>`;
  }

  /** Storybook Chronicle Modal: Clean session transcript of Chapters, Choices, Dice Rolls & Cast Lines */
  private renderChronicleModal(room: SparringRoom): string {
    return `
      <div class="els-modal-backdrop">
        <div class="rp-modal-card">
          <div class="rp-modal-head">
            <span class="rp-modal-title">📜 Story Chronicle · ${escapeHtml(sanitizeBrandText(room.title))}</span>
            <button type="button" class="rp-close-btn" data-rp-close-chronicle aria-label="Close">✕</button>
          </div>
          <div class="rp-modal-body rp-chronicle-body">
            ${
              room.chronicle.length === 0
                ? `<div class="rp-empty-sub">Your story chronicle starts here — chat, choose story beats, or roll d20!</div>`
                : room.chronicle
                    .map(
                      (entry) => `
                  <div class="rp-chr-row is-${entry.kind}">
                    <span class="rp-chr-ch">Ch.${entry.chapter}</span>
                    <div class="rp-chr-txt">
                      <b>${escapeHtml(sanitizeBrandText(entry.speaker))}</b>
                      <span>${formatRoleplayInline(sanitizeBrandText(entry.text))}</span>
                    </div>
                  </div>`
                    )
                    .join("")
            }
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

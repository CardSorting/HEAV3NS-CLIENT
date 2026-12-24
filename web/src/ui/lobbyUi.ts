/**
 * Character Creation Lobby & Character Select Screen Controller (`LobbyController`).
 *
 * Bridges `LobbyState` + `LobbyStage3D` + `renderLobbyChrome` with the main HEAV3NS
 * client lifecycle (hiding gameplay HUD while in Lobby, suspending Lobby WebGL loop
 * when entering Ruben Village or while portrait-locked, keyboard navigation, safe two-step
 * deletion, and live geometric 3D safe-rect framing across all landscape viewports).
 */
import { getClassDisplayName, sanitizeBrandText } from "../branding/brandIdentity";
import {
  buildStarterCostumeEquipped,
  describeHeroOutfitLabel,
} from "../inventory/starterCostumes";
import type { EquipSlotId, InventoryItem } from "../inventory/types";
import {
  generateAstralynNickname,
  renderLobbyChrome,
  type LobbyCreateMobileTab,
} from "../lobby/lobbyRenderer";
import { LobbyState } from "../lobby/lobbyState";
import { LobbyStage3D } from "../lobby/lobbyStage3d";
import type { LobbyManifest, LobbyScreenMode, SavedLobbyCharacter } from "../lobby/types";
import type { IdlePoseController } from "../poses/idlePoseController";
import type { GearManifest } from "../scene/equipmentVisuals";

const TRANSPARENT_PIXEL_URI =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

export interface LobbyCallbacks {
  onEnterWorld: (char: SavedLobbyCharacter) => void | Promise<void>;
  onBufferedEnterWorld?: (char: SavedLobbyCharacter, run: () => Promise<void>) => Promise<void>;
  onCharacterCreated?: (char: SavedLobbyCharacter) => void;
  onModeChanged?: (mode: LobbyScreenMode) => void;
  getHeroEquipped?: (heroId: string) => Partial<Record<EquipSlotId, InventoryItem>>;
  loadGearManifest?: () => Promise<GearManifest | null>;
  onLog: (msg: string) => void;
}

function createFallbackLobbyManifest(): LobbyManifest {
  const heroes: Array<{
    id: string;
    unitClass: number;
    unitClassKey: string;
    name: string;
    title: string;
    weaponLabel: string;
    accent: string;
    paths: string[];
  }> = [
    { id: "elsword", unitClass: 1, unitClassKey: "UC_ELSWORD_SWORDMAN", name: "Vael", title: "Radiant Vanguard", weaponLabel: "Solar Claymore", accent: "#ef4444", paths: ["Lord Knight", "Rune Slayer", "Infinity Sword"] },
    { id: "aisha", unitClass: 2, unitClassKey: "UC_ARME_VIOLET_MAGE", name: "Lyra", title: "Starweaver Mage", weaponLabel: "Astral Staff", accent: "#a855f7", paths: ["Elemental Master", "Void Princess", "Dimension Witch"] },
    { id: "rena", unitClass: 3, unitClassKey: "UC_LIRE_ELVEN_RANGER", name: "Sylva", title: "Windborne Ranger", weaponLabel: "Sylph Bow", accent: "#22c55e", paths: ["Wind Sneaker", "Grand Archer", "Night Watcher"] },
    { id: "raven", unitClass: 4, unitClassKey: "UC_RAVEN_FIGHTER", name: "Kael", title: "Eclipse Blade", weaponLabel: "Obsidian Katana", accent: "#64748b", paths: ["Blade Master", "Reckless Fist", "Veteran Commander"] },
    { id: "eve", unitClass: 5, unitClassKey: "UC_EVE_EXOTIC_GEAR", name: "Seraph", title: "Celestial Sovereign", weaponLabel: "Aether Drones", accent: "#38bdf8", paths: ["Code: Nemesis", "Code: Empress", "Code: Battle Seraph"] },
    { id: "chung", unitClass: 6, unitClassKey: "UC_CHUNG_IRON_CANNON", name: "Orin", title: "Aegis Guardian", weaponLabel: "Aether Cannon", accent: "#0ea5e9", paths: ["Iron Paladin", "Deadly Chaser", "Tactical Trooper"] },
    { id: "ara", unitClass: 7, unitClassKey: "UC_ARA_MARTIAL_ARTIST", name: "Hana", title: "Lotus Lancer", weaponLabel: "Spirit Spear", accent: "#f97316", paths: ["Sakra Devanam", "Yama Raja", "Asura"] },
    { id: "elesis", unitClass: 8, unitClassKey: "UC_ELESIS_KNIGHT", name: "Astrid", title: "Crimson Valkyrie", weaponLabel: "Flare Claymore", accent: "#dc2626", paths: ["Grand Master", "Blazing Heart", "Crimson Avenger"] },
  ];
  return {
    schema_version: 1,
    character_count: heroes.length,
    glb_count: 0,
    sharedBackgrounds: {},
    characters: heroes.map((h) => ({
      id: h.id,
      unitClass: h.unitClass,
      unitClassKey: h.unitClassKey,
      name: h.name,
      title: h.title,
      weaponLabel: h.weaponLabel,
      accent: h.accent,
      difficulty: 2,
      stats: { attack: 80, speed: 80, range: 75, defense: 75 },
      paths: h.paths,
      summary: `${h.name} — ${h.title} of Astralyn.`,
      playableInField: true,
      lobbyGlb: "",
      lobbyGlbBytes: 0,
      lobbyGlbSha256: "",
      fieldGlb: "",
      fieldGlbBytes: 0,
      cutinImage: "",
      bones: 0,
      waitClip: "Wait",
      readyClip: "Wait",
      bgImage: "",
      buttonImage: "",
      buttonOverImage: "",
    })),
  };
}

export class LobbyController {
  private readonly rootEl: HTMLElement;
  private readonly cb: LobbyCallbacks;
  private baseUrl = "/staging/assets";
  public state: LobbyState | null = null;
  private stage: LobbyStage3D | null = null;
  private poseController: IdlePoseController | null = null;
  private bgImgEl: HTMLImageElement | null = null;
  private chromeEl: HTMLElement | null = null;
  private serverStatus: "disconnected" | "connecting" | "online" = "disconnected";
  private enteringWorld = false;
  private portraitLocked = false;
  private createMobileTab: LobbyCreateMobileTab = "create";
  private outfitPreviewEnabled = true;
  private pendingDeleteUid: string | null = null;
  private pendingGearManifest: { manifest: GearManifest; baseUrl: string } | null = null;
  private initialStagePromise: Promise<void> = Promise.resolve();
  private modeSwitchTimer: ReturnType<typeof setTimeout> | null = null;
  private modeSwitchSeq = 0;
  private cleanupListeners: Array<() => void> = [];

  constructor(rootEl: HTMLElement, cb: LobbyCallbacks) {
    this.rootEl = rootEl;
    this.cb = cb;
  }

  public async load(baseUrl = "/staging/assets"): Promise<LobbyManifest> {
    this.teardownListeners();
    this.baseUrl = baseUrl;
    let manifest: LobbyManifest;
    try {
      const resp = await fetch(`${baseUrl}/lobby_manifest.json`);
      manifest = resp.ok ? ((await resp.json()) as LobbyManifest) : createFallbackLobbyManifest();
    } catch {
      manifest = createFallbackLobbyManifest();
    }
    this.state = new LobbyState(manifest, true);

    // Mount persistent backdrop (transparent 1x1 placeholder -> zero spurious '/' image fetch) + 3D stage + chrome
    this.rootEl.innerHTML = `
      <div class="lob-bg-wrap" aria-hidden="true">
        <img id="lobby-bg-img" class="lob-bg-img" src="${TRANSPARENT_PIXEL_URI}" alt="" />
        <div class="lob-bg-vignette"></div>
      </div>
      <div class="lob-canvas-layer">
        <canvas id="lobby-stage-canvas" class="lob-stage-canvas"></canvas>
      </div>
      <div id="lobby-chrome" class="lob-chrome"></div>
    `;

    this.bgImgEl = this.rootEl.querySelector<HTMLImageElement>("#lobby-bg-img");
    this.chromeEl = this.rootEl.querySelector<HTMLElement>("#lobby-chrome");
    const canvas = this.rootEl.querySelector<HTMLCanvasElement>("#lobby-stage-canvas");
    if (canvas) {
      this.stage?.dispose();
      this.stage = new LobbyStage3D(canvas, baseUrl);
      if (this.poseController) {
        this.stage.setPoseController(this.poseController);
      }
      if (this.cb.loadGearManifest) {
        this.stage.setGearManifestLoader(this.cb.loadGearManifest);
      }
      if (this.pendingGearManifest) {
        this.stage.setGearManifest(
          this.pendingGearManifest.manifest,
          this.pendingGearManifest.baseUrl
        );
      }
    }

    const onViewportResize = () => {
      if (this.state && this.state.screen !== "world" && !this.portraitLocked) {
        this.syncStageSafeRect();
      }
    };
    window.addEventListener("resize", onViewportResize);
    this.cleanupListeners.push(() => window.removeEventListener("resize", onViewportResize));

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener("resize", onViewportResize);
      this.cleanupListeners.push(() => vv.removeEventListener("resize", onViewportResize));
    }

    if (typeof ResizeObserver !== "undefined" && this.chromeEl) {
      const ro = new ResizeObserver(onViewportResize);
      ro.observe(this.chromeEl);
      this.cleanupListeners.push(() => ro.disconnect());
    }

    const onKeyDown = (e: KeyboardEvent) => this.handleLobbyKeyDown(e);
    window.addEventListener("keydown", onKeyDown);
    this.cleanupListeners.push(() => window.removeEventListener("keydown", onKeyDown));

    // Open in Character Select Screen by default (with 1-click Create Character Lobby)
    this.openScreen("select");
    return manifest;
  }

  private teardownListeners(): void {
    for (const fn of this.cleanupListeners) {
      fn();
    }
    this.cleanupListeners = [];
  }

  public setPortraitLocked(locked: boolean): void {
    if (this.portraitLocked === locked) return;
    this.portraitLocked = locked;
    if (!this.state || this.state.screen === "world") return;
    if (locked) {
      this.stage?.stop();
    } else {
      this.stage?.start();
      requestAnimationFrame(() => this.syncStageSafeRect());
    }
  }

  private handleLobbyKeyDown(e: KeyboardEvent): void {
    if (!this.state || this.state.screen === "world" || this.portraitLocked || this.enteringWorld) {
      return;
    }
    if (document.body.classList.contains("title-menu-active")) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    const activeEl = document.activeElement as HTMLElement | null;
    const isTyping =
      activeEl instanceof HTMLInputElement ||
      activeEl instanceof HTMLTextAreaElement ||
      activeEl instanceof HTMLSelectElement;

    if (e.key === "Escape") {
      if (this.pendingDeleteUid) {
        e.preventDefault();
        this.pendingDeleteUid = null;
        this.render();
        return;
      }
      if (this.state.screen === "create" && this.state.roster.length > 0) {
        e.preventDefault();
        this.switchLobbyMode("select");
      }
      return;
    }

    if (isTyping) return;

    if (e.code === "KeyR") {
      e.preventDefault();
      this.stage?.playReadyAction();
      return;
    }
    if (e.code === "KeyO") {
      e.preventDefault();
      this.toggleOutfitPreview();
      return;
    }

    if (this.state.screen === "select") {
      const roster = this.state.roster;
      if (roster.length === 0) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        const curIdx = Math.max(
          0,
          roster.findIndex((c) => c.uid === this.state?.selectedUid)
        );
        const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
        const nextIdx = (curIdx + delta + roster.length) % roster.length;
        this.selectRosterChar(roster[nextIdx].uid, true);
      } else if (e.key === "Enter" && !this.pendingDeleteUid) {
        // Only intercept Enter when focus isn't already on a distinct button (e.g. + New / Delete)
        if (!(activeEl instanceof HTMLButtonElement)) {
          e.preventDefault();
          void this.enterWorldWithSelected();
        }
      }
    } else if (this.state.screen === "create") {
      const chars = this.state.manifest.characters;
      if (chars.length === 0) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        const curIdx = Math.max(
          0,
          chars.findIndex((c) => c.id === this.state?.createTemplateId)
        );
        const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
        const nextIdx = (curIdx + delta + chars.length) % chars.length;
        this.selectCreateHero(chars[nextIdx].id, true);
      }
    }
  }

  private scrollActiveItemIntoView(): void {
    const active = this.chromeEl?.querySelector<HTMLElement>(
      ".lob-gacha-card.selected, .lob-char-pick.active"
    );
    active?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }

  private selectRosterChar(uid: string, scrollIntoView = false): void {
    const st = this.state;
    if (!st) return;
    if (this.pendingDeleteUid && this.pendingDeleteUid !== uid) {
      this.pendingDeleteUid = null;
    }
    const ch = st.selectCharacter(uid);
    const selSc = st.getSelectedSecondClass();
    if (selSc?.accent) this.stage?.setAccentColor(selSc.accent);
    this.render();
    if (scrollIntoView) {
      requestAnimationFrame(() => this.scrollActiveItemIntoView());
    }
    if (ch) {
      const nextTpl = st.getActivePreviewTemplate();
      void this.stage?.showCharacter(
        nextTpl,
        true,
        this.resolveStageEquipped(nextTpl.id, st.screen)
      );
    }
  }

  private selectCreateHero(charId: string, scrollIntoView = false): void {
    const st = this.state;
    if (!st) return;
    const tpl = st.selectCreateTemplate(charId);
    const sc = st.getActiveCreateSecondClass();
    if (sc?.accent) this.stage?.setAccentColor(sc.accent);
    this.render();
    if (scrollIntoView) {
      requestAnimationFrame(() => this.scrollActiveItemIntoView());
    }
    if (tpl) {
      void this.stage?.showCharacter(tpl, true, this.resolveStageEquipped(tpl.id, st.screen));
    }
  }

  private toggleOutfitPreview(): void {
    const st = this.state;
    if (!st) return;
    this.outfitPreviewEnabled = !this.outfitPreviewEnabled;
    this.render();
    const tpl = st.getActivePreviewTemplate();
    void this.stage?.showCharacter(tpl, false, this.resolveStageEquipped(tpl.id, st.screen));
  }

  public setPoseController(ctrl: IdlePoseController): void {
    this.poseController = ctrl;
    this.stage?.setPoseController(ctrl);
  }

  public setGearManifest(manifest: GearManifest, baseUrl = this.baseUrl): void {
    this.pendingGearManifest = { manifest, baseUrl };
    this.stage?.setGearManifest(manifest, baseUrl);
  }

  public getEquipmentDiagnostics() {
    return this.stage?.getEquipmentDiagnostics() ?? null;
  }

  private resolveHeroWardrobe(
    heroId: string,
    screen: LobbyScreenMode
  ): Partial<Record<EquipSlotId, InventoryItem>> {
    if (screen === "create") {
      return buildStarterCostumeEquipped(heroId);
    }
    return this.cb.getHeroEquipped
      ? this.cb.getHeroEquipped(heroId)
      : buildStarterCostumeEquipped(heroId);
  }

  private resolveStageEquipped(
    heroId: string,
    screen: LobbyScreenMode
  ): Partial<Record<EquipSlotId, InventoryItem>> {
    if (!this.outfitPreviewEnabled) return {};
    return this.resolveHeroWardrobe(heroId, screen);
  }

  public setServerStatus(status: "disconnected" | "connecting" | "online"): void {
    this.serverStatus = status;
    if (this.state && this.state.screen !== "world") {
      this.render();
    }
  }

  public waitForInitialStageReady(): Promise<void> {
    return this.initialStagePromise;
  }

  public getStageDiagnostics() {
    return this.stage?.getAnimationDiagnostics() ?? null;
  }

  private syncStageSafeRect(): void {
    if (!this.stage || !this.chromeEl) return;
    const vpEl = this.chromeEl.querySelector<HTMLElement>('[data-stage-viewport="1"]');
    if (!vpEl) {
      this.stage.setSafeRect(null);
      return;
    }
    const rect = vpEl.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 80) {
      this.stage.setSafeRect(null);
      return;
    }
    const idEl = vpEl.querySelector<HTMLElement>(".lob-hero-identity");
    const idRect = idEl ? idEl.getBoundingClientRect() : null;
    // Always reserve clean clearance for the bottom-left editorial nameplate so the 3D pedestal never collides with text
    const baseMargin = Math.max(12, Math.round(rect.height * 0.025));
    const reserveBottom = idRect
      ? Math.max(baseMargin, Math.min(rect.height * 0.28, idRect.height + 14))
      : baseMargin;
    this.stage.setSafeRect({
      x: rect.left + 8,
      y: rect.top + 6,
      width: Math.max(100, rect.width - 16),
      height: Math.max(110, rect.height - reserveBottom - 8),
    });
  }

  /** Smoothly crossfades between Lobby Character Select and Create screens. */
  public switchLobbyMode(mode: "select" | "create"): void {
    if (!this.state || this.state.screen === mode || this.enteringWorld) return;
    if (this.modeSwitchTimer !== null) {
      clearTimeout(this.modeSwitchTimer);
      this.modeSwitchTimer = null;
    }
    const seq = ++this.modeSwitchSeq;
    if (!this.chromeEl || this.state.screen === "world") {
      this.openScreen(mode);
      return;
    }
    this.chromeEl.classList.add("is-switching");
    this.modeSwitchTimer = setTimeout(() => {
      this.modeSwitchTimer = null;
      if (seq !== this.modeSwitchSeq) return;
      this.openScreen(mode);
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => {
          if (seq === this.modeSwitchSeq) {
            this.chromeEl?.classList.remove("is-switching");
          }
        });
      } else {
        this.chromeEl?.classList.remove("is-switching");
      }
    }, 200);
  }

  public openScreen(mode: LobbyScreenMode): void {
    if (!this.state) return;
    if (this.modeSwitchTimer !== null) {
      clearTimeout(this.modeSwitchTimer);
      this.modeSwitchTimer = null;
    }
    this.pendingDeleteUid = null;
    this.createMobileTab = "create";
    if (mode === "create") {
      this.state.openCreateLobby();
    } else if (mode === "select") {
      this.state.openSelectScreen();
    } else {
      this.state.screen = "world";
    }

    const inLobby = this.state.screen !== "world";
    this.rootEl.classList.toggle("open", inLobby);
    document.body.classList.toggle("lobby-mode", inLobby);
    this.cb.onModeChanged?.(this.state.screen);

    if (inLobby) {
      this.stage?.setFramingMode(this.state.screen === "create" ? "create" : "select");
      const activeSc =
        this.state.screen === "create"
          ? this.state.getActiveCreateSecondClass()
          : this.state.getSelectedSecondClass();
      if (activeSc?.accent) {
        this.stage?.setAccentColor(activeSc.accent);
      }
      this.render();
      if (!this.portraitLocked) {
        this.stage?.start();
      }
      const previewTpl = this.state.getActivePreviewTemplate();
      const showPromise =
        this.stage?.showCharacter(
          previewTpl,
          true,
          this.resolveStageEquipped(previewTpl.id, this.state.screen)
        ) ?? Promise.resolve();
      if (this.state.screen === "select") {
        this.initialStagePromise = showPromise.catch(() => undefined);
      }
    } else {
      this.stage?.stop();
    }
  }

  public async enterWorldWithSelected(): Promise<void> {
    if (!this.state || this.enteringWorld) return;
    const sel = this.state.getSelectedCharacter();
    if (!sel) return;
    await this.enterWorld(sel);
  }

  private async enterWorld(char: SavedLobbyCharacter): Promise<void> {
    if (this.enteringWorld) return;
    this.pendingDeleteUid = null;
    this.enteringWorld = true;
    this.render();
    try {
      const performSwap = async () => {
        // Strictly await full 3D character, skill, audio, and Cut-In swap BEFORE closing the lobby overlay!
        await this.cb.onEnterWorld(char);
        this.openScreen("world");
      };
      if (this.cb.onBufferedEnterWorld) {
        await this.cb.onBufferedEnterWorld(char, performSwap);
      } else {
        await performSwap();
      }
    } finally {
      this.enteringWorld = false;
      if (this.state && this.state.screen !== "world") {
        this.render();
      }
    }
  }

  public render(): void {
    if (!this.state || !this.chromeEl || !this.bgImgEl) return;
    const st = this.state;
    const activePreviewTpl = st.getActivePreviewTemplate();
    const activeWardrobe = this.resolveHeroWardrobe(activePreviewTpl.id, st.screen);
    const outfitLabel = describeHeroOutfitLabel(
      activePreviewTpl.id,
      activeWardrobe,
      this.outfitPreviewEnabled
    );
    renderLobbyChrome(
      this.chromeEl,
      this.bgImgEl,
      st,
      this.baseUrl,
      this.serverStatus,
      {
        onSelectCreateTemplate: (charId) => this.selectCreateHero(charId),
        onSelectSecondClass: (secondClassId) => {
          const sc = st.selectCreateSecondClass(secondClassId);
          if (sc) {
            this.stage?.setAccentColor(sc.accent);
            this.stage?.playReadyAction();
            this.render();
          }
        },
        onSelectCreateMobileTab: (tab) => {
          this.createMobileTab = tab;
          this.render();
        },
        onNicknameInput: (val) => {
          st.nicknameDraft = val;
          if (st.feedbackKind === "err") {
            st.feedbackMessage = "";
            const toast = this.chromeEl?.querySelector<HTMLElement>(".lob-feedback.err");
            toast?.remove();
          }
        },
        onRandomizeNickname: () => {
          const tpl = st.getActivePreviewTemplate();
          st.nicknameDraft = generateAstralynNickname(tpl.id, st.roster, Date.now() + st.roster.length * 7);
          if (st.feedbackKind === "err") st.feedbackMessage = "";
          this.render();
          const input = this.chromeEl?.querySelector<HTMLInputElement>("#lobby-nick-input");
          input?.focus();
        },
        onConfirmCreate: () => {
          const res = st.createCharacter(
            st.createTemplateId,
            st.nicknameDraft,
            st.createSecondClassId
          );
          if (res.ok && res.character) {
            this.cb.onCharacterCreated?.(res.character);
            this.cb.onLog(
              `[LOBBY] Created Lv.${res.character.level} '${sanitizeBrandText(res.character.nickname)}' (${getClassDisplayName(res.character.classTitle)}) — All Skills Unlocked`
            );
            this.cb.onModeChanged?.(st.screen);
            this.stage?.setFramingMode(st.screen === "create" ? "create" : "select");
            const selSc = st.getSelectedSecondClass();
            if (selSc?.accent) this.stage?.setAccentColor(selSc.accent);
            this.render();
            const createdTpl = st.getActivePreviewTemplate();
            void this.stage?.showCharacter(
              createdTpl,
              true,
              this.resolveStageEquipped(createdTpl.id, st.screen)
            );
          } else {
            this.render();
            this.chromeEl?.querySelector<HTMLInputElement>("#lobby-nick-input")?.focus();
          }
        },
        onOpenCreateLobby: () => {
          this.switchLobbyMode("create");
        },
        onOpenSelectScreen: () => {
          this.switchLobbyMode("select");
        },
        onSelectRosterChar: (uid) => this.selectRosterChar(uid),
        onRequestDeleteRosterChar: (uid) => {
          this.pendingDeleteUid = this.pendingDeleteUid === uid ? null : uid;
          this.render();
        },
        onCancelDeleteRosterChar: () => {
          this.pendingDeleteUid = null;
          this.render();
        },
        onDeleteRosterChar: (uid) => {
          this.pendingDeleteUid = null;
          st.deleteCharacter(uid);
          this.cb.onModeChanged?.(st.screen);
          this.stage?.setFramingMode(st.screen === "create" ? "create" : "select");
          this.render();
          const nextTpl = st.getActivePreviewTemplate();
          void this.stage?.showCharacter(
            nextTpl,
            false,
            this.resolveStageEquipped(nextTpl.id, st.screen)
          );
        },
        onPlayReadyPose: () => {
          this.stage?.playReadyAction();
        },
        onToggleOutfitPreview: () => this.toggleOutfitPreview(),
        onStartGame: (char) => {
          void this.enterWorld(char);
        },
      },
      this.enteringWorld,
      this.createMobileTab,
      {
        enabled: this.outfitPreviewEnabled,
        label: outfitLabel,
      },
      this.pendingDeleteUid
    );

    // Measure actual live `.lob-stage-viewport` after DOM paint so 3D hero is framed with 0px overlap
    requestAnimationFrame(() => this.syncStageSafeRect());
  }

  public dispose(): void {
    if (this.modeSwitchTimer !== null) {
      clearTimeout(this.modeSwitchTimer);
      this.modeSwitchTimer = null;
    }
    this.teardownListeners();
    this.stage?.dispose();
    this.stage = null;
  }
}

/**
 * Character Creation Lobby & Character Select Screen Controller (`LobbyController`).
 *
 * Bridges `LobbyState` + `LobbyStage3D` + `renderLobbyChrome` with the main HEAV3NS
 * client lifecycle (hiding gameplay HUD while in Lobby, suspending Lobby WebGL loop
 * when entering Ruben Village, and syncing selected/created characters cleanly).
 */
import { getClassDisplayName, sanitizeBrandText } from "../branding/brandIdentity";
import {
  buildStarterCostumeEquipped,
  describeHeroOutfitLabel,
} from "../inventory/starterCostumes";
import type { EquipSlotId, InventoryItem } from "../inventory/types";
import { renderLobbyChrome, type LobbyCreateMobileTab } from "../lobby/lobbyRenderer";
import { LobbyState } from "../lobby/lobbyState";
import { LobbyStage3D } from "../lobby/lobbyStage3d";
import type { LobbyManifest, LobbyScreenMode, SavedLobbyCharacter } from "../lobby/types";
import type { IdlePoseController } from "../poses/idlePoseController";
import type { GearManifest } from "../scene/equipmentVisuals";

export interface LobbyCallbacks {
  onEnterWorld: (char: SavedLobbyCharacter) => void | Promise<void>;
  onBufferedEnterWorld?: (char: SavedLobbyCharacter, run: () => Promise<void>) => Promise<void>;
  onCharacterCreated?: (char: SavedLobbyCharacter) => void;
  onModeChanged?: (mode: LobbyScreenMode) => void;
  getHeroEquipped?: (heroId: string) => Partial<Record<EquipSlotId, InventoryItem>>;
  loadGearManifest?: () => Promise<GearManifest | null>;
  onOpenServerModal: () => void;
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
  private createMobileTab: LobbyCreateMobileTab = "create";
  private outfitPreviewEnabled = true;
  private pendingGearManifest: { manifest: GearManifest; baseUrl: string } | null = null;
  private initialStagePromise: Promise<void> = Promise.resolve();
  private modeSwitchTimer: ReturnType<typeof setTimeout> | null = null;
  private modeSwitchSeq = 0;

  constructor(rootEl: HTMLElement, cb: LobbyCallbacks) {
    this.rootEl = rootEl;
    this.cb = cb;
  }

  public async load(baseUrl = "/staging/assets"): Promise<LobbyManifest> {
    this.baseUrl = baseUrl;
    let manifest: LobbyManifest;
    try {
      const resp = await fetch(`${baseUrl}/lobby_manifest.json`);
      manifest = resp.ok ? ((await resp.json()) as LobbyManifest) : createFallbackLobbyManifest();
    } catch {
      manifest = createFallbackLobbyManifest();
    }
    this.state = new LobbyState(manifest, true);

    // Mount persistent backdrop + 3D stage canvas + dynamic UI chrome container
    this.rootEl.innerHTML = `
      <div class="lob-bg-wrap" aria-hidden="true">
        <img id="lobby-bg-img" class="lob-bg-img" src="" alt="" />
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

    window.addEventListener("resize", () => {
      if (this.state && this.state.screen !== "world") {
        this.syncStageSafeRect();
      }
    });

    // Open in Character Select Screen by default (with 1-click Create Character Lobby)
    this.openScreen("select");
    return manifest;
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
    // Reserve the exact bottom band occupied by the editorial nameplate on compact screens so pedestal never overlaps text
    const compact = window.innerWidth < 960;
    const reserveBottom = compact && idRect ? Math.min(rect.height * 0.28, idRect.height + 10) : 12;
    this.stage.setSafeRect({
      x: rect.left + 8,
      y: rect.top + 6,
      width: Math.max(100, rect.width - 16),
      height: Math.max(110, rect.height - reserveBottom - 8),
    });
  }

  /** Smoothly crossfades between Lobby Character Select and Create screens. */
  public switchLobbyMode(mode: "select" | "create"): void {
    if (!this.state || this.state.screen === mode) return;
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
    }, 240);
  }

  public openScreen(mode: LobbyScreenMode): void {
    if (!this.state) return;
    if (this.modeSwitchTimer !== null) {
      clearTimeout(this.modeSwitchTimer);
      this.modeSwitchTimer = null;
    }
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
      this.stage?.start();
      const previewTpl = this.state.getActivePreviewTemplate();
      const showPromise =
        this.stage?.showCharacter(
          previewTpl,
          true,
          this.resolveStageEquipped(previewTpl.id, this.state.screen)
        ) ?? Promise.resolve();
      if (this.initialStagePromise === undefined || this.state.screen === "select") {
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
    renderLobbyChrome(this.chromeEl, this.bgImgEl, st, this.baseUrl, this.serverStatus, {
      onSelectCreateTemplate: (charId) => {
        const tpl = st.selectCreateTemplate(charId);
        const sc = st.getActiveCreateSecondClass();
        if (sc?.accent) this.stage?.setAccentColor(sc.accent);
        this.render();
        if (tpl) {
          void this.stage?.showCharacter(tpl, true, this.resolveStageEquipped(tpl.id, st.screen));
        }
      },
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
          this.render();
        }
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
        }
      },
      onOpenCreateLobby: () => {
        this.switchLobbyMode("create");
      },
      onOpenSelectScreen: () => {
        this.switchLobbyMode("select");
      },
      onSelectRosterChar: (uid) => {
        const ch = st.selectCharacter(uid);
        const selSc = st.getSelectedSecondClass();
        if (selSc?.accent) this.stage?.setAccentColor(selSc.accent);
        this.render();
        if (ch) {
          const nextTpl = st.getActivePreviewTemplate();
          void this.stage?.showCharacter(
            nextTpl,
            true,
            this.resolveStageEquipped(nextTpl.id, st.screen)
          );
        }
      },
      onDeleteRosterChar: (uid) => {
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
      onToggleOutfitPreview: () => {
        this.outfitPreviewEnabled = !this.outfitPreviewEnabled;
        this.render();
        const tpl = st.getActivePreviewTemplate();
        void this.stage?.showCharacter(
          tpl,
          false,
          this.resolveStageEquipped(tpl.id, st.screen)
        );
      },
      onStartGame: (char) => {
        void this.enterWorld(char);
      },
      onOpenServerModal: () => {
        this.cb.onOpenServerModal();
      },
    }, this.enteringWorld, this.createMobileTab, {
      enabled: this.outfitPreviewEnabled,
      label: outfitLabel,
    });

    // Measure actual live `.lob-stage-viewport` after DOM paint so 3D hero is framed with 0px overlap
    requestAnimationFrame(() => this.syncStageSafeRect());
  }
}

/**
 * Character Creation Lobby & AAA Panoramic Character Select Controller (`LobbyController`).
 *
 * Bridges `LobbyState` + `LobbyStage3D` + `renderLobbyChrome` with the main HEAV3NS
 * client lifecycle (hiding gameplay HUD while in Lobby, suspending Lobby WebGL loop
 * when entering Ruben Village or while portrait-locked, zero-scroll panoramic roster/hero
 * showcase switching, Full-Body ↔ Close-Up camera toggle, keyboard navigation, safe
 * two-step deletion, and live geometric 3D safe-rect framing across all landscape viewports).
 */
import { getClassDisplayName, sanitizeBrandText } from "../branding/brandIdentity";
import {
  buildStarterCostumeEquipped,
  describeHeroOutfitLabel,
} from "../inventory/starterCostumes";
import type { EquipSlotId, InventoryItem } from "../inventory/types";
import {
  ROSTER_PAGE_SIZE,
  generateAstralynNickname,
  renderLobbyChrome,
  type LobbyActiveSkillDemo,
  type LobbyCameraZoomMode,
  type LobbyCreateMobileTab,
  type LobbySelectDockTab,
} from "../lobby/lobbyRenderer";
import { UiSfxPlayer } from "../audio/uiSfx";
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl";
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
  uiSfx?: UiSfxPlayer;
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
  private readonly sfx: UiSfxPlayer;
  private readonly ownsSfx: boolean;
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
  private selectDockTab: LobbySelectDockTab = "roster";
  private rosterPage = 0;
  private previewHeroId: string | null = null;
  private cameraZoom: LobbyCameraZoomMode = "full";
  private transitionSeq = 0;
  private activeSkillDemo: LobbyActiveSkillDemo | null = null;
  private skillDemoTimer: ReturnType<typeof setTimeout> | null = null;
  private activeVoiceAudio: HTMLAudioElement | null = null;
  private quickRecruitHeroId: string | null = null;
  private stageLoading = false;
  private stageError: string | null = null;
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
    this.ownsSfx = !cb.uiSfx;
    this.sfx = cb.uiSfx ?? new UiSfxPlayer(true);
  }

  public async load(baseUrl = "/staging/assets"): Promise<LobbyManifest> {
    this.teardownListeners();
    this.baseUrl = baseUrl;
    let manifest: LobbyManifest | null = null;
    for (let attempt = 0; attempt < 2 && !manifest; attempt++) {
      try {
        const resp = await fetch(`${baseUrl}/lobby_manifest.json`);
        if (resp.ok) {
          manifest = (await resp.json()) as LobbyManifest;
          break;
        }
      } catch {
        // Retry once on transient network/cold-edge failure
      }
      if (attempt === 0) {
        await new Promise<void>((r) => setTimeout(r, 240));
      }
    }
    manifest = manifest ?? createFallbackLobbyManifest();
    this.state = new LobbyState(manifest, true);

    // Mount persistent backdrop (transparent 1x1 placeholder -> zero spurious '/' image fetch),
    // behind-hero studio bokeh spotlight & monumental watermark (z-index: 1, STRICTLY BEHIND 3D canvas z-index: 2!)
    this.rootEl.innerHTML = `
      <div class="lob-bg-wrap" aria-hidden="true">
        <img id="lobby-bg-img" class="lob-bg-img" src="${TRANSPARENT_PIXEL_URI}" alt="" />
        <div class="lob-bg-vignette"></div>
        <div id="lobby-bg-spotlight" class="lob-bg-spotlight"></div>
        <div id="lobby-stage-watermark" class="lob-stage-watermark"></div>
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
      this.stage.setLoadingStateHandler((loading, error) => {
        if (this.stageLoading === loading && this.stageError === error) return;
        this.stageLoading = loading;
        this.stageError = error;
        if (this.state && this.state.screen !== "world") {
          this.render();
        }
      });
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

    // Open in Character Select Screen by default (with 1-click All-8 Hero Showcase & Recruit)
    this.openScreen("select");
    this.stage?.prewarmHeroes(manifest.characters);
    return manifest;
  }

  private playHeroSkillVoice(voiceRelPath?: string): void {
    if (!voiceRelPath || this.sfx.isMuted() || typeof Audio === "undefined") return;
    try {
      if (this.activeVoiceAudio) {
        this.activeVoiceAudio.pause();
        this.activeVoiceAudio.currentTime = 0;
        this.activeVoiceAudio = null;
      }
      const url = resolveCdnAssetUrl(`${this.baseUrl}/${voiceRelPath}`);
      const audio = new Audio(url);
      audio.volume = Math.min(0.65, Math.max(0.25, this.sfx.getVolume() * 0.95));
      this.activeVoiceAudio = audio;
      void audio.play().catch(() => {
        // Ignore browser autoplay block prior to gesture
      });
    } catch {
      // Non-fatal in headless / restricted audio contexts
    }
  }

  private triggerSkillDemo(skillIdx: number): void {
    const st = this.state;
    if (!st) return;
    const tpl = this.getActiveSelectPreviewTemplate();
    const sc =
      st.screen === "create"
        ? st.getActiveCreateSecondClass()
        : this.selectDockTab === "heroes"
          ? st.getDefaultSecondClass(tpl.id)
          : st.getSelectedSecondClass();
    const kp = sc?.kitPreview?.[skillIdx] ?? sc?.kitPreview?.[0] ?? null;
    const matchingSkill =
      (kp ? tpl.skills?.find((s) => s.slot === kp.slot) : null) ??
      tpl.skills?.[skillIdx] ??
      tpl.skills?.[0] ??
      null;

    this.sfx.play("click");
    this.playHeroSkillVoice(matchingSkill?.voice);
    this.stage?.triggerShowcasePulse();

    if (kp && st.screen === "select") {
      if (this.skillDemoTimer !== null) {
        clearTimeout(this.skillDemoTimer);
      }
      this.activeSkillDemo = {
        name: kp.name,
        role: kp.role,
        zone: kp.zone,
        icon: kp.icon,
        seq: ++this.transitionSeq,
      };
      this.render();
      this.skillDemoTimer = setTimeout(() => {
        this.skillDemoTimer = null;
        this.activeSkillDemo = null;
        if (this.state && this.state.screen === "select") {
          this.render();
        }
      }, 2400);
    }
  }

  private clearSkillDemoState(): void {
    if (this.skillDemoTimer !== null) {
      clearTimeout(this.skillDemoTimer);
      this.skillDemoTimer = null;
    }
    this.activeSkillDemo = null;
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

  private stepShowcaseItem(delta: -1 | 1): void {
    const st = this.state;
    if (!st) return;
    if (st.screen === "create") {
      const chars = st.manifest.characters;
      if (chars.length <= 1) return;
      const curIdx = Math.max(
        0,
        chars.findIndex((c) => c.id === st.createTemplateId)
      );
      const nextIdx = (curIdx + delta + chars.length) % chars.length;
      this.selectCreateHero(chars[nextIdx].id);
      return;
    }
    if (this.selectDockTab === "heroes") {
      const chars = st.manifest.characters;
      if (chars.length <= 1) return;
      const curId = this.previewHeroId ?? st.getActivePreviewTemplate().id;
      const curIdx = Math.max(
        0,
        chars.findIndex((c) => c.id === curId)
      );
      const nextIdx = (curIdx + delta + chars.length) % chars.length;
      this.previewHeroInSelect(chars[nextIdx].id);
      return;
    }
    const roster = st.roster;
    if (roster.length <= 1) return;
    const curIdx = Math.max(
      0,
      roster.findIndex((c) => c.uid === st.selectedUid)
    );
    const nextIdx = (curIdx + delta + roster.length) % roster.length;
    this.rosterPage = Math.floor(nextIdx / ROSTER_PAGE_SIZE);
    this.selectRosterChar(roster[nextIdx].uid);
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
      if (this.quickRecruitHeroId) {
        e.preventDefault();
        this.quickRecruitHeroId = null;
        this.render();
        return;
      }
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
      this.triggerSkillDemo(0);
      return;
    }
    if (e.code === "KeyV") {
      e.preventDefault();
      this.toggleCameraZoom();
      return;
    }
    if (e.code === "KeyO") {
      e.preventDefault();
      this.toggleOutfitPreview();
      return;
    }

    if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      const delta: -1 | 1 = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
      this.stepShowcaseItem(delta);
      return;
    }

    if (this.state.screen === "select" && e.key === "Enter" && !this.pendingDeleteUid) {
      if (!(activeEl instanceof HTMLButtonElement)) {
        e.preventDefault();
        if (this.selectDockTab === "heroes" && this.previewHeroId) {
          const owned = this.state.roster.find((c) => c.characterId === this.previewHeroId);
          if (owned) {
            this.state.selectCharacter(owned.uid);
            void this.enterWorld(owned);
          } else {
            this.switchLobbyMode("create", this.previewHeroId);
          }
        } else {
          void this.enterWorldWithSelected();
        }
      }
    }
  }

  private getActiveSelectPreviewTemplate() {
    const st = this.state!;
    if (st.screen === "select" && this.selectDockTab === "heroes" && this.previewHeroId) {
      return st.getTemplate(this.previewHeroId) ?? st.getActivePreviewTemplate();
    }
    return st.getActivePreviewTemplate();
  }

  private selectRosterChar(uid: string): void {
    const st = this.state;
    if (!st) return;
    if (this.pendingDeleteUid && this.pendingDeleteUid !== uid) {
      this.pendingDeleteUid = null;
    }
    this.quickRecruitHeroId = null;
    this.clearSkillDemoState();
    this.sfx.play("click");
    const ch = st.selectCharacter(uid);
    const idx = st.roster.findIndex((c) => c.uid === uid);
    if (idx >= 0) {
      this.rosterPage = Math.floor(idx / ROSTER_PAGE_SIZE);
    }
    this.selectDockTab = "roster";
    this.transitionSeq += 1;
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
  }

  private previewHeroInSelect(heroId: string): void {
    const st = this.state;
    if (!st) return;
    const tpl = st.getTemplate(heroId);
    if (!tpl) return;
    this.pendingDeleteUid = null;
    this.quickRecruitHeroId = null;
    this.clearSkillDemoState();
    this.sfx.play("click");
    this.selectDockTab = "heroes";
    this.previewHeroId = tpl.id;
    this.transitionSeq += 1;
    const sc = st.getDefaultSecondClass(tpl.id);
    if (sc?.accent) this.stage?.setAccentColor(sc.accent);
    else this.stage?.setAccentColor(tpl.accent);
    this.render();
    void this.stage?.showCharacter(
      tpl,
      true,
      this.resolveStageEquipped(tpl.id, "select")
    );
  }

  private selectDockTabMode(tab: LobbySelectDockTab): void {
    const st = this.state;
    if (!st || this.selectDockTab === tab) return;
    this.pendingDeleteUid = null;
    this.quickRecruitHeroId = null;
    this.clearSkillDemoState();
    this.sfx.play("click");
    this.selectDockTab = tab;
    this.transitionSeq += 1;
    if (tab === "heroes") {
      const curTpl = st.getActivePreviewTemplate();
      this.previewHeroId = this.previewHeroId ?? curTpl.id;
      const tpl = st.getTemplate(this.previewHeroId) ?? curTpl;
      const sc = st.getDefaultSecondClass(tpl.id);
      if (sc?.accent) this.stage?.setAccentColor(sc.accent);
      this.render();
      void this.stage?.showCharacter(tpl, true, this.resolveStageEquipped(tpl.id, "select"));
    } else {
      const sel = st.getSelectedCharacter();
      if (sel) {
        const idx = st.roster.findIndex((c) => c.uid === sel.uid);
        if (idx >= 0) this.rosterPage = Math.floor(idx / ROSTER_PAGE_SIZE);
      }
      const selSc = st.getSelectedSecondClass();
      if (selSc?.accent) this.stage?.setAccentColor(selSc.accent);
      this.render();
      const tpl = st.getActivePreviewTemplate();
      void this.stage?.showCharacter(tpl, true, this.resolveStageEquipped(tpl.id, "select"));
    }
  }

  private selectCreateHero(charId: string): void {
    const st = this.state;
    if (!st) return;
    const tpl = st.selectCreateTemplate(charId);
    this.transitionSeq += 1;
    const sc = st.getActiveCreateSecondClass();
    if (sc?.accent) this.stage?.setAccentColor(sc.accent);
    this.render();
    if (tpl) {
      void this.stage?.showCharacter(tpl, true, this.resolveStageEquipped(tpl.id, st.screen));
    }
  }

  private toggleCameraZoom(): void {
    this.sfx.play("click");
    this.cameraZoom = this.cameraZoom === "full" ? "closeup" : "full";
    this.stage?.setCameraZoomMode(this.cameraZoom);
    this.render();
  }

  private toggleOutfitPreview(): void {
    const st = this.state;
    if (!st) return;
    this.sfx.play("equip");
    this.outfitPreviewEnabled = !this.outfitPreviewEnabled;
    this.render();
    const tpl = this.getActiveSelectPreviewTemplate();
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
    // Top-left editorial title lockup leaves the full vertical height of the stage free so the 3D hero dominates!
    // On tight horizontal stages, gently bias the hero center slightly right of the top-left lockup.
    const idEl = vpEl.querySelector<HTMLElement>(".lob-hero-identity");
    const idRect = idEl ? idEl.getBoundingClientRect() : null;
    const titleRatio = idRect ? idRect.width / Math.max(1, rect.width) : 0;
    const leftPad = titleRatio > 0.34 ? Math.min(rect.width * 0.24, Math.round(idRect!.width * 0.56)) : 16;
    const rightPad = 16;
    const safeX = rect.left + leftPad;
    const safeW = Math.max(120, rect.width - leftPad - rightPad);
    const safeY = rect.top + 4;
    const safeH = Math.max(120, rect.height - 8);

    this.stage.setSafeRect({
      x: safeX,
      y: safeY,
      width: safeW,
      height: safeH,
    });

    // Lock the behind-hero studio spotlight & monumental watermark onto the exact 3D hero center!
    const rootRect = this.rootEl.getBoundingClientRect();
    const heroCx = Math.round(safeX - rootRect.left + safeW * 0.5);
    const heroCy = Math.round(safeY - rootRect.top + safeH * 0.5);
    const stageBottomPx = Math.round(rect.bottom - rootRect.top + 6);
    this.rootEl.style.setProperty("--lob-hero-cx", `${heroCx}px`);
    this.rootEl.style.setProperty("--lob-hero-cy", `${heroCy}px`);
    this.rootEl.style.setProperty("--lob-stage-bottom", `${stageBottomPx}px`);
  }

  /** Smoothly crossfades between Lobby Character Select and Create screens. */
  public switchLobbyMode(mode: "select" | "create", defaultHeroId?: string): void {
    if (!this.state || this.enteringWorld) return;
    if (this.state.screen === mode && !defaultHeroId) return;
    if (this.modeSwitchTimer !== null) {
      clearTimeout(this.modeSwitchTimer);
      this.modeSwitchTimer = null;
    }
    const seq = ++this.modeSwitchSeq;
    if (!this.chromeEl || this.state.screen === "world") {
      this.openScreen(mode, defaultHeroId);
      return;
    }
    this.chromeEl.classList.add("is-switching");
    this.modeSwitchTimer = setTimeout(() => {
      this.modeSwitchTimer = null;
      if (seq !== this.modeSwitchSeq) return;
      this.openScreen(mode, defaultHeroId);
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => {
          if (seq === this.modeSwitchSeq) {
            this.chromeEl?.classList.remove("is-switching");
          }
        });
      } else {
        this.chromeEl?.classList.remove("is-switching");
      }
    }, 180);
  }

  public openScreen(mode: LobbyScreenMode, defaultHeroId?: string): void {
    if (!this.state) return;
    if (this.modeSwitchTimer !== null) {
      clearTimeout(this.modeSwitchTimer);
      this.modeSwitchTimer = null;
    }
    this.pendingDeleteUid = null;
    this.quickRecruitHeroId = null;
    this.clearSkillDemoState();
    this.createMobileTab = "create";
    this.cameraZoom = "full";
    this.stage?.setCameraZoomMode("full");

    if (mode === "create") {
      this.state.openCreateLobby(defaultHeroId);
    } else if (mode === "select") {
      this.state.openSelectScreen();
      // Showcase all 8 heroes immediately when a player has only their starter slot; show My Roster when they have alts
      this.selectDockTab = this.state.roster.length <= 1 ? "heroes" : "roster";
      const sel = this.state.getSelectedCharacter();
      if (sel) {
        const idx = this.state.roster.findIndex((c) => c.uid === sel.uid);
        this.rosterPage = idx >= 0 ? Math.floor(idx / ROSTER_PAGE_SIZE) : 0;
        this.previewHeroId = sel.characterId;
      }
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
      const previewTpl = this.getActiveSelectPreviewTemplate();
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
    const activePreviewTpl = this.getActiveSelectPreviewTemplate();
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
            this.stage?.triggerShowcasePulse();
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
          this.sfx.play("diceRoll");
          const tpl = this.getActiveSelectPreviewTemplate();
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
            this.sfx.play("unlock");
            this.cb.onCharacterCreated?.(res.character);
            this.cb.onLog(
              `[LOBBY] Created Lv.${res.character.level} '${sanitizeBrandText(res.character.nickname)}' (${getClassDisplayName(res.character.classTitle)}) — All Skills Unlocked`
            );
            this.selectDockTab = "roster";
            const idx = st.roster.findIndex((c) => c.uid === res.character?.uid);
            this.rosterPage = idx >= 0 ? Math.floor(idx / ROSTER_PAGE_SIZE) : 0;
            this.transitionSeq += 1;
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
        onOpenQuickRecruit: (heroId) => {
          this.sfx.play("open");
          this.quickRecruitHeroId = heroId;
          st.nicknameDraft = generateAstralynNickname(heroId, st.roster, Date.now() + st.roster.length * 13);
          st.feedbackMessage = "";
          this.render();
          const input = this.chromeEl?.querySelector<HTMLInputElement>("#lobby-nick-input");
          input?.focus();
          input?.select();
        },
        onCancelQuickRecruit: () => {
          this.sfx.play("close");
          this.quickRecruitHeroId = null;
          this.render();
        },
        onConfirmQuickRecruit: (heroId, nickname) => {
          const defaultSc = st.getDefaultSecondClass(heroId);
          const res = st.createCharacter(heroId, nickname, defaultSc?.id);
          if (res.ok && res.character) {
            this.sfx.play("unlock");
            this.quickRecruitHeroId = null;
            this.cb.onCharacterCreated?.(res.character);
            this.cb.onLog(
              `[LOBBY] Recruited Lv.${res.character.level} '${sanitizeBrandText(res.character.nickname)}' (${getClassDisplayName(res.character.classTitle)}) — All Skills Unlocked`
            );
            const idx = st.roster.findIndex((c) => c.uid === res.character?.uid);
            this.rosterPage = idx >= 0 ? Math.floor(idx / ROSTER_PAGE_SIZE) : 0;
            this.previewHeroId = res.character.characterId;
            this.transitionSeq += 1;
            this.render();
            void this.stage?.showCharacter(
              st.getActivePreviewTemplate(),
              true,
              this.resolveStageEquipped(res.character.characterId, "select")
            );
          } else {
            this.render();
            this.chromeEl?.querySelector<HTMLInputElement>("#lobby-nick-input")?.focus();
          }
        },
        onRetryStageLoad: () => {
          this.stageError = null;
          const tpl = this.getActiveSelectPreviewTemplate();
          void this.stage?.showCharacter(tpl, true, this.resolveStageEquipped(tpl.id, st.screen));
        },
        onOpenCreateLobby: (heroId) => {
          this.switchLobbyMode("create", heroId);
        },
        onOpenSelectScreen: () => {
          this.switchLobbyMode("select");
        },
        onSelectRosterChar: (uid) => this.selectRosterChar(uid),
        onPreviewHeroInSelect: (heroId) => this.previewHeroInSelect(heroId),
        onSelectDockTab: (tab) => this.selectDockTabMode(tab),
        onStepRosterPage: (delta) => {
          const totalPages = Math.max(1, Math.ceil(st.roster.length / ROSTER_PAGE_SIZE));
          this.rosterPage = Math.max(0, Math.min(totalPages - 1, this.rosterPage + delta));
          this.render();
        },
        onStepShowcaseItem: (delta) => this.stepShowcaseItem(delta),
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
          const totalPages = Math.max(1, Math.ceil(st.roster.length / ROSTER_PAGE_SIZE));
          this.rosterPage = Math.min(this.rosterPage, totalPages - 1);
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
          this.triggerSkillDemo(0);
        },
        onTriggerSkillDemo: (skillIdx) => {
          this.triggerSkillDemo(skillIdx);
        },
        onToggleCameraZoom: () => this.toggleCameraZoom(),
        onToggleOutfitPreview: () => this.toggleOutfitPreview(),
        onStartGame: (char) => {
          this.sfx.play("warp");
          void this.enterWorld(char);
        },
      },
      this.enteringWorld,
      this.createMobileTab,
      {
        enabled: this.outfitPreviewEnabled,
        label: outfitLabel,
      },
      this.pendingDeleteUid,
      {
        dockTab: this.selectDockTab,
        rosterPage: this.rosterPage,
        previewHeroId: this.previewHeroId,
        cameraZoom: this.cameraZoom,
        transitionSeq: this.transitionSeq,
        activeSkillDemo: this.activeSkillDemo,
        quickRecruitHeroId: this.quickRecruitHeroId,
        stageLoading: this.stageLoading,
        stageError: this.stageError,
      }
    );

    // Measure actual live `.lob-stage-viewport` after DOM paint so 3D hero is framed with 0px overlap
    requestAnimationFrame(() => this.syncStageSafeRect());
  }

  public dispose(): void {
    if (this.modeSwitchTimer !== null) {
      clearTimeout(this.modeSwitchTimer);
      this.modeSwitchTimer = null;
    }
    this.clearSkillDemoState();
    if (this.activeVoiceAudio) {
      this.activeVoiceAudio.pause();
      this.activeVoiceAudio = null;
    }
    this.teardownListeners();
    if (this.ownsSfx) this.sfx.dispose();
    this.stage?.dispose();
    this.stage = null;
  }
}

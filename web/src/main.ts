/**
 * HEAV3NS-CLIENT Entry Point:
 * Independent browser-native Elsword client — zero x2.exe, zero BROCWIN runtime.
 * Authentic Elsword PvP default controls (←/→/↑, Z/X, A/S/D/C + Q/W/E/R + Space swap + Ctrl Awaken),
 * Level 65 PvP start with all skills unlocked, 2nd-class creation lobby, Item Bag (I), Character (U),
 * Skill Tree (K), Cash Shop (M), and live production KNC/UDP networking.
 */
import { SkillAudioPlayer } from "./audio/skillAudio";
import { DungeonCombatAudioPlayer } from "./audio/dungeonAudio";
import { WorldBgmPlayer, WORLD_BGM_TRACKS, type BgmTrackId } from "./audio/worldBgm";
import { UiSfxPlayer, getFootstepSurfaceForZone } from "./audio/uiSfx";
import { BIOME_AMBIENCE_SPECS, BiomeAmbiencePlayer } from "./audio/biomeAmbience";
import {
  BRAND,
  WORLD_DISPLAY_IDENTITY,
  getHeroDisplayName,
  getWorldDisplayIdentity,
  getWorldDisplayName,
  sanitizeBrandText,
} from "./branding/brandIdentity";
import { getLoreForZone } from "./branding/astralLore";
import { getTimeOfDayGreeting } from "./branding/ambientPresence";
import { CommandPaletteController, type CommandPaletteItem } from "./ui/commandPalette";
import {
  ATMOSPHERE_CHOICES,
  ATMOSPHERE_PRESETS,
  WEATHER_CHOICES,
  WEATHER_SPECS,
  getPostcardForZone,
} from "./scene/atmosphereEngine";
import { PhotoModeController } from "./ui/photoModeUi";
import { NowPlayingToast } from "./ui/nowPlayingToast";
import { isAccessorySlot } from "./inventory/types";
import { EconomyLedger } from "./gacha/economyLedger";
import type { CrystalFillerManifest, DungeonEquipManifest } from "./gacha/types";
import { buildGearEntriesFromDungeonManifest } from "./scene/equipmentVisuals";
import { WishController } from "./ui/wishUi";
import { createDefaultCharacterFactory } from "./characters/characterFactory";
import { createDefaultClassFactory } from "./characters/classes/classFactory";
import {
  getCharacterPvpRestrictionReason,
  isCharacterCombatEnabled,
  isCharacterPvpEligible,
} from "./characters/heroes/index";
import type { CharacterRuntimeProfile } from "./characters/types";
import { InputController } from "./input/inputController";
import { MobileTouchControls } from "./input/touchControls";
import { OnlineServiceClient } from "./net/onlineServiceClient";
import { OnlineSyncBridge } from "./net/onlineSyncBridge";
import { installCdnAssetFetchInterceptor, resolveCdnAssetUrl, resolveStagingAssetBaseUrl } from "./net/cdnAssetUrl";
import {
  appendCacheBuster,
  buildReloadUrlForVersion,
  checkForNewerClientVersion,
  installLiveVersionGuard,
  purgeStaleBrowserCaches,
} from "./net/cacheBuster";
import {
  PlatformBillingBridge,
  bindNativeAppLifecycle,
  isNativeMobileShell,
  triggerNativeHaptic,
} from "./net/iapBridge";
import { WorldInstanceClient } from "./net/worldInstanceClient";
import { IdlePoseController } from "./poses/idlePoseController";
import {
  combatFrameData,
  enrichWasmSkillProfileWithFrameData,
} from "./pvp/combatFrameData";
import { CombatDamageOverlay } from "./pvp/damageNumbers";
import { EpicNpcBrain } from "./pvp/epicNpc/epicNpcBrain";
import type { EpicNpcEntry, EpicNpcManifest, EpicNpcPose } from "./pvp/epicNpc/types";
import {
  createFallbackRubenLineMap,
  fetchVerifiedArtifact,
  loadVerifiedManifest,
  sampleRootMotionX,
  type CombatMetaData,
  type LineMapData,
} from "./scene/assetLoader";
import type { GearManifest } from "./scene/equipmentVisuals";
import { LazyAssetManager } from "./scene/lazyAssetManager";
import {
  INITIAL_RELEASE_POLICY,
  resolveDungeonCombatEnabled,
  resolveEffectiveCombatEnabled,
  resolveEffectivePvpEligible,
  resolveEffectivePvpRestrictionReason,
  resolveSparringStageCombatEnabled,
} from "./releaseConfig";
import { ElswordRenderer } from "./scene/renderer";
import { createDefaultClassSkillFactory } from "./skills/classSkillFactory";
import { DynamicSkillRotator } from "./skills/dynamicSkillRotator";
import { CashShopController } from "./ui/cashShopUi";
import { expandEmojiShortcodes } from "./hud/emojiCatalog";
import { inferAvatarReactionFromChat } from "./hud/replikaChatFeatures";
import { ElswordHud } from "./ui/elswordHud";
import { InventoryController } from "./ui/inventoryUi";
import { LobbyController } from "./ui/lobbyUi";
import { PosePickerUi } from "./ui/posePickerUi";
import { PvpArenaController } from "./ui/pvpUi";
import { SkillTreeController, type EquippedSlotInfo } from "./ui/skillTreeUi";
import { PageTransitionController } from "./ui/pageTransitions";
import { TitleMenuController } from "./ui/titleMenu";
import { TitleAuthModalController } from "./ui/titleAuthModal";
import { TopUpModalController } from "./ui/topUpModal";
import { WorldMapController } from "./ui/worldMapUi";
import { DungeonController } from "./ui/dungeonUi";
import { DungeonRuntimeController } from "./dungeons/dungeonRuntime";
import {
  DungeonLazyAssetLoader,
  type DungeonPrefetchHooks,
} from "./dungeons/dungeonLazyLoader";
import { createDefaultDungeonFactory } from "./dungeons/factories/dungeonFactory";
import { GuildController } from "./ui/guildUi";
import { CompanionState } from "./companions/companionState";
import { CompanionController } from "./ui/companionUi";
import { PetEmotePopoverUi } from "./ui/petEmotePopoverUi";
import { MountPosePopoverUi } from "./ui/mountPosePopoverUi";
import { SparringRoomController } from "./ui/sparringUi";
import { resolveStoryRoomWorldSlug } from "./sparring/sparringRoomState";
import { NpcDialogController } from "./ui/npcDialogUi";
import type { PvpStageLineMap } from "./pvp/types";
import type { WorldLineMapData, WorldStageEntry } from "./worlds/types";
import {
  buildWorldPortals,
  evaluatePortalProximity,
  getAdjacentWorldSlugs,
  getOppositeSide,
  resolveWorldEntrySpawn,
  type PortalSide,
  type WorldPortalPoint,
} from "./worlds/worldGraph";
import { WasmCoreBridge, type PlayerPose } from "./wasm/coreBridge";

const bootStart = performance.now();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let titleMenuRef: TitleMenuController | null = null;
let titleAuthModalRef: TitleAuthModalController | null = null;
const pageTransitions = new PageTransitionController(
  document.getElementById("el-zone-transition")
);
const bootBadge = $<HTMLSpanElement>("boot-badge");
const netBadge = $<HTMLSpanElement>("net-badge");
const poseLine = $<HTMLSpanElement>("pose-line");
const perfLine = $<HTMLSpanElement>("perf-line");
const clipBar = $<HTMLDivElement>("clip-bar");
const inpChat = $<HTMLInputElement>("inp-chat");

async function bootstrap(): Promise<void> {
  // Hoist ALL cross-subsystem controller references & shared bootstrap state above EVERY
  // constructor so synchronous constructor callbacks (e.g. InventoryController.onEquipmentChanged)
  // can NEVER hit a JavaScript Temporal Dead Zone (TDZ) ReferenceError.
  let hudRef: ElswordHud | null = null;
  let posePickerRef: PosePickerUi | null = null;
  let inventoryRef: InventoryController | null = null;
  let skillTreeRef: SkillTreeController | null = null;
  let pvpArenaRef: PvpArenaController | null = null;
  let dungeonRef: DungeonController | null = null;
  let activeDungeonRuntime: DungeonRuntimeController | null = null;
  let dungeonTransitionInFlight = false;
  let dungeonWorldSwapInFlight = false;
  let lastDungeonHudSync = 0;
  let lastDungeonImpactFxAt = 0;
  const isDungeonLocked = (): boolean =>
    Boolean(activeDungeonRuntime) ||
    (typeof document !== "undefined" && document.body.classList.contains("dungeon-active"));
  const DEFAULT_HERO_NAMES = new Set([
    "elsword",
    "aisha",
    "rena",
    "raven",
    "eve",
    "chung",
    "ara",
    "elesis",
  ]);
  const resolveOnlineDisplayName = (charNickname?: string | null): string => {
    const acct = onlineServiceRef?.account?.username?.trim() || "";
    const raw = (charNickname ?? "").trim();
    if (!raw || DEFAULT_HERO_NAMES.has(raw.toLowerCase())) {
      return acct || raw || activeCharacterProfile?.name || "Adventurer";
    }
    return raw;
  };

  let worldMapRef: WorldMapController | null = null;
  let guildRef: GuildController | null = null;
  let companionRef: CompanionController | null = null;
  let petEmotePopoverRef: PetEmotePopoverUi | null = null;
  let mountPosePopoverRef: MountPosePopoverUi | null = null;
  let sparringRef: SparringRoomController | null = null;
  let npcDialogRef: NpcDialogController | null = null;
  let cashShopRef: CashShopController | null = null;
  let uiSfxRef: UiSfxPlayer | null = null;
  let photoModeRef: PhotoModeController | null = null;
  let wishCtrlRef: WishController | null = null;
  let topUpModalRef: TopUpModalController | null = null;
  let billingBridgeRef: PlatformBillingBridge | null = null;
  let worldClientRef: WorldInstanceClient | null = null;
  let buildWorldHelloRef: (() => import("./net/worldInstanceClient").WorldHelloOptions) | null = null;
  let activeOnlineWorldSlug = "ruben_village";
  let onlineSyncRef: OnlineSyncBridge | null = null;
  let onlineServiceRef: OnlineServiceClient | null = null;
  let hydratingCloudProfile = false;
  let cmdPaletteRef: CommandPaletteController | null = null;
  let coreRef: WasmCoreBridge | null = null;
  let initInitialWorldPortals: ((slug: string, lm: LineMapData) => Promise<void>) | null = null;
  let initialWorldPortalsSlug = "";
  let activeCombatMeta: CombatMetaData | null = null;
  let activeCharacterProfile: CharacterRuntimeProfile | null = null;
  let activeSecondClassId: string | undefined;

  const stagingAssetBase = resolveStagingAssetBaseUrl();
  installCdnAssetFetchInterceptor();
  installLiveVersionGuard();
  const input = new InputController();
  const touchControls = new MobileTouchControls(input);
  const viewportEl = $<HTMLCanvasElement>("viewport");
  const renderer = new ElswordRenderer(viewportEl, 0.01, stagingAssetBase);
  renderer.onContextLost = () => {
    hudRef?.appendChat("[RENDER] Graphics context paused by OS/GPU — restoring automatically...", "system");
  };
  renderer.onContextRestored = () => {
    hudRef?.appendChat("[RENDER] WebGL2 graphics context restored cleanly.", "system");
  };
  renderer.atmosphere.attachGradeElement(document.getElementById("el-atmo-grade"));
  const poseController = new IdlePoseController();
  const companionState = new CompanionState();
  const lazyAssets = new LazyAssetManager();
  renderer.attachPoseController(poseController);
  renderer.companions.attachState(companionState, (heroId, clips) => {
    renderer.registerExternalClips(heroId, clips);
  });

  let inLobby = true;
  let onTitleScreen = true;
  let modalBlocked = false;
  let lobbyRef: LobbyController | null = null;
  let portraitLocked = touchControls.isPortraitLocked();
  const syncCombatBlock = () => {
    input.setCombatBlocked(inLobby || modalBlocked || portraitLocked);
  };
  touchControls.setPortraitLockHandler((locked) => {
    portraitLocked = locked;
    if (locked) {
      posePickerRef?.close();
      mountPosePopoverRef?.close();
    }
    lobbyRef?.setPortraitLocked(locked);
    syncCombatBlock();
  });
  syncCombatBlock();

  let shopModalOpen = false;
  let bagCostumePreviewActive = false;
  const syncShowcaseCamera = () => {
    const showcaseActive = shopModalOpen || bagCostumePreviewActive;
    const sparringVisible = hudRef?.isWindowOpen("win-sparring") ?? false;
    const companionsVisible = hudRef?.isWindowOpen("win-companions") ?? false;
    renderer.setBoutiqueMode(showcaseActive);
    // Pause Sparring & Companions 3D rAF while full-screen Boutique Runway / Costume Preview is active (zero dual-GPU!)
    sparringRef?.setWindowVisible(sparringVisible && !showcaseActive);
    companionRef?.setWindowVisible(companionsVisible && !showcaseActive);
    document.body.classList.toggle("boutique-open", shopModalOpen);
    document.body.classList.toggle("bag-costume-preview", bagCostumePreviewActive);
  };

  const hud = new ElswordHud({
    onSkill: (hudSlot) => input.triggerHudSlot(hudSlot),
    onAwake: () => input.queueAwake(),
    onSwapSkillBar: () => input.swapSkillBar(),
    onRefillMp: () => input.queueRefillMp(),
    onMpDelta: (delta) => input.queueMpDelta(delta),
    onToggleRail: () => {
      const on = renderer.toggleLineMap();
      hud.appendChat(`[DEBUG] 2.5D LineMap rail overlay: ${on ? "ON" : "OFF"}`, "system");
    },
    onWindowChange: (openWinId) => {
      shopModalOpen = openWinId === "win-shop";
      const bagOpen = openWinId === "win-bag";
      const sparringVisible = hud.isWindowOpen("win-sparring");
      modalBlocked =
        sparringVisible ||
        openWinId === "win-hub" ||
        openWinId === "win-worlds" ||
        openWinId === "win-dungeons" ||
        openWinId === "win-sparring" ||
        openWinId === "win-guild" ||
        openWinId === "win-companions" ||
        openWinId === "win-pvp" ||
        openWinId === "win-skill" ||
        shopModalOpen ||
        bagOpen;
      if (shopModalOpen) {
        void lazyAssets.ensure("cash_shop");
        void lazyAssets.ensure("gear_manifest");
      } else {
        cashShopRef?.clearPreview3d();
        sparringRef?.setPlayerPreviewOverlay(null);
        posePickerRef?.close();
        poseController.clearStudioPreview();
      }
      if (openWinId) {
        npcDialogRef?.closeDialog(false);
        petEmotePopoverRef?.close();
        mountPosePopoverRef?.close();
      }
      if (bagOpen) {
        void lazyAssets.ensure("gear_manifest");
      } else if (openWinId === "win-worlds") {
        void lazyAssets.ensure("worlds_manifest").then(() => worldMapRef?.onOpen());
      } else if (openWinId === "win-dungeons") {
        dungeonRef?.onMapOpen();
      } else if (openWinId === "win-sparring") {
        void lazyAssets.ensure("sparring_stages").then(() => sparringRef?.render());
      } else if (openWinId === "win-guild") {
        guildRef?.render();
      } else if (openWinId === "win-companions") {
        void renderer.companions.ensureManifest().then(() => companionRef?.render());
      } else if (openWinId === "win-pvp") {
        void lazyAssets.ensure("pvp_arena");
      } else if (openWinId === "win-skill") {
        void lazyAssets.ensure("skill_tree");
      }
      if (openWinId !== "win-dungeons" && dungeonRef?.isMapOpen()) {
        dungeonRef.onMapClosed();
      }
      inventoryRef?.setWindowOpen(bagOpen);
      if (!bagOpen) {
        bagCostumePreviewActive = false;
      }
      uiSfxRef?.play(openWinId ? "open" : "close");
      syncShowcaseCamera();
      syncCombatBlock();
    },
  });
  hudRef = hud;

  // Modular Mobile-First + Desktop Item Bag & Live Equipment Controller (I)
  const inventory = new InventoryController($<HTMLDivElement>("inventory-mount"), {
    onStatsChanged(stats) {
      hud.applyCharacterStats(stats);
    },
    onEquipmentChanged(equipped) {
      if (lazyAssets.has("gear_manifest")) {
        void lazyAssets.ensure("gear_manifest").then(() => renderer.syncEquippedVisuals(equipped));
      } else {
        void renderer.syncEquippedVisuals(equipped);
      }
      sparringRef?.syncPlayerEquipped(equipped);
      uiSfxRef?.play("equip");
      if (!hydratingCloudProfile) {
        onlineSyncRef?.scheduleProfileSync();
      }
    },
    onInventoryChanged() {
      if (!hydratingCloudProfile) {
        onlineSyncRef?.scheduleProfileSync();
      }
    },
    onCostumePreviewModeChange(active) {
      bagCostumePreviewActive = active;
      syncShowcaseCamera();
    },
    onSpinPreview(deltaRad) {
      renderer.spinBoutiqueCharacter(deltaRad);
      if (hud.isWindowOpen("win-sparring")) sparringRef?.spinPlayerCard(deltaRad);
    },
    onPreviewZoom(zoom) {
      renderer.setBoutiqueZoom(zoom);
    },
    onPreviewAwaken(awakened) {
      renderer.setBoutiqueAwakened(awakened);
      if (hud.isWindowOpen("win-sparring")) sparringRef?.setPlayerAwakened(awakened);
    },
    onResetPreviewCamera() {
      renderer.resetBoutiqueCamera();
    },
    onItemConsumed(res) {
      hud.applyConsumableResult(res);
    },
    onLog(msg) {
      hud.appendChat(msg, "system");
    },
    onOpenShop() {
      hud.toggleWindow("win-shop");
    },
    onClose() {
      hud.closeTopWindow();
    },
  });
  inventoryRef = inventory;
  hud.attachInventory(inventory);

  touchControls.setWindowOpener((winId) => hud.toggleWindow(winId));

  let sparringStageActive = false;
  let lastSparringHitActionSeq = -1;
  let activeEquippedSlots: EquippedSlotInfo[] = [];
  const dynamicSkillRotator = new DynamicSkillRotator();
  const sparringBannerEl = document.getElementById("el-sparring-banner");
  const sparHudTitleEl = document.getElementById("el-spar-hud-title");
  const guildHallBannerEl = document.getElementById("el-guild-hall-banner");
  const guildHallTitleEl = document.getElementById("el-gh-hud-title");

  const isHeroCombatCapable = (profile: CharacterRuntimeProfile | null, secondClassId?: string): boolean => {
    if (!profile) return false;
    return profile.capabilities.combatEnabled && isCharacterCombatEnabled(profile.id, secondClassId);
  };

  const resolveCurrentEffectiveCombat = (): boolean => {
    const heroCapable = isHeroCombatCapable(activeCharacterProfile, activeSecondClassId);
    if (activeDungeonRuntime) {
      return resolveDungeonCombatEnabled(heroCapable);
    }
    if (sparringStageActive) {
      return resolveSparringStageCombatEnabled(heroCapable);
    }
    return resolveEffectiveCombatEnabled(heroCapable);
  };

  const triggerDynamicSkillLane = (laneIndex: 0 | 1 | 2): boolean => {
    if (!sparringStageActive && !activeEpicBrain && !activeDungeonRuntime) return false;
    if (!resolveCurrentEffectiveCombat()) {
      input.onCombatActionBlocked?.("skill");
      return true;
    }
    const trig = dynamicSkillRotator.resolveLaneTrigger(laneIndex);
    if (!trig) return false;
    input.queueSkill(trig.playableSlot);
    return true;
  };

  const syncActiveHeroCombatPolicy = (): void => {
    const effectiveCombat = resolveCurrentEffectiveCombat();
    input.setAttacksAndSkillsDisabled(!effectiveCombat);
    hud.setCombatActionsEnabled(
      effectiveCombat,
      activeCharacterProfile ? activeCharacterProfile.name : "Initial Release"
    );
    touchControls.setCombatActionsEnabled(effectiveCombat);
    if (activeEquippedSlots.length === 8) {
      dynamicSkillRotator.setDeck(activeEquippedSlots);
      input.setSlotBindings(
        effectiveCombat
          ? activeEquippedSlots.map((s, idx) => (s.recovered && s.recoveredClip ? idx + 1 : 0))
          : [0, 0, 0, 0, 0, 0, 0, 0]
      );
      if (sparringStageActive && pose) {
        dynamicSkillRotator.syncPose(pose, 0);
        touchControls.updateDynamicSkills(dynamicSkillRotator.getSnapshots());
      } else if (activeDungeonRuntime && pose) {
        dynamicSkillRotator.syncPose(pose, 0);
        touchControls.updateDynamicSkills(dynamicSkillRotator.getSnapshots());
      }
    } else if (!effectiveCombat) {
      input.setSlotBindings([0, 0, 0, 0, 0, 0, 0, 0]);
    }
  };

  const syncSparringStageMode = (active: boolean): void => {
    sparringStageActive = active;
    lastSparringHitActionSeq = -1;
    document.body.classList.toggle("sparring-stage-active", active);
    if (sparringBannerEl) {
      sparringBannerEl.hidden = !active;
    }
    if (sparringRef) {
      sparringRef.state.inActiveStage = active;
    }
    syncActiveHeroCombatPolicy();
    if (active && resolveCurrentEffectiveCombat() && activeCharacterProfile) {
      const heroId = activeCharacterProfile.id;
      void lazyAssets.ensure("fx_catalog").then(() => renderer.preloadHeroSkillEffects(heroId));
      void lazyAssets.ensure("skill_tree");
    }
    touchControls.syncLayoutMode();
  };

  touchControls.setDynamicSkillHandler((laneIndex) => {
    void triggerDynamicSkillLane(laneIndex);
  });
  input.onDynamicSkillLane = (laneIndex) => triggerDynamicSkillLane(laneIndex);

  // Initial-Release PvP & Combat Lock (ADR-0009): enforce at boot before any hero enters world
  if (!INITIAL_RELEASE_POLICY.combatActionsEnabled) {
    input.setAttacksAndSkillsDisabled(true);
    input.setSlotBindings([0, 0, 0, 0, 0, 0, 0, 0]);
    hud.setCombatActionsEnabled(false, "Initial Release");
    touchControls.setCombatActionsEnabled(false);
  }
  if (!INITIAL_RELEASE_POLICY.pvpQueueEnabled) {
    hud.setPvpAccessEnabled(false);
  }

  input.onSwapSkillBar = (bar) => {
    hud.syncSkillBarDisplay(bar);
    touchControls.syncActiveBar(bar);
    hud.appendChat(`[SKILL] Switched primary A·S·D·C keys to Skill Slot ${bar}`, "system");
  };
  let lastVisualBlockNoticeAt = 0;
  input.onCombatActionBlocked = () => {
    const now = performance.now();
    if (now - lastVisualBlockNoticeAt < 3000) return;
    lastVisualBlockNoticeAt = now;
    const label = activeCharacterProfile?.defaultClassTitle ?? "this character";
    hud.appendChat(
      `[VISUALS ONLY] Z/X attacks and skills are disabled for ${label}. Switch hero in Lobby for combat & PvP.`,
      "system"
    );
  };

  const characterFactory = createDefaultCharacterFactory();
  const classFactory = createDefaultClassFactory();
  const classSkillFactory = createDefaultClassSkillFactory();
  const skillAudio = new SkillAudioPlayer();
  const dungeonAudio = new DungeonCombatAudioPlayer(stagingAssetBase);
  const worldBgm = new WorldBgmPlayer();
  const uiSfx = new UiSfxPlayer();
  uiSfxRef = uiSfx;
  uiSfx.attachAutoUnlock();
  renderer.companions.audio.attachAutoUnlock();
  renderer.companions.audio.setMuted(uiSfx.isMuted());
  renderer.companions.audio.setVolume(uiSfx.getVolume());
  dungeonAudio.setMuted(uiSfx.isMuted());
  dungeonAudio.setVolume(uiSfx.getVolume());
  const biomeAmbience = new BiomeAmbiencePlayer();
  biomeAmbience.attachVisibilityHandler();
  const economyLedger = new EconomyLedger(true);
  const nowPlaying = new NowPlayingToast();
  const resolveDisplayTrackTitle = (trackId: BgmTrackId | null, fallback: string): string => {
    if (!trackId) return fallback || "Celestial Sanctuary";
    if (trackId === "lobby_sanctuary") return "Celestial Sanctuary";
    if (trackId === "title_theme") return "Daylight Over Astralyn";
    return getWorldDisplayName(trackId, WORLD_BGM_TRACKS[trackId]?.title ?? fallback);
  };
  let lastBgmTitle = "";

  // Bind UI Foley (SFX) & Per-Biome Ambience controls in Options (`#win-help`)
  const sfxOptMuteBtn = document.getElementById("btn-opt-sfx-mute") as HTMLButtonElement | null;
  const sfxOptVolEl = document.getElementById("inp-sfx-vol") as HTMLInputElement | null;
  const ambOptMuteBtn = document.getElementById("btn-opt-amb-mute") as HTMLButtonElement | null;
  const ambOptVolEl = document.getElementById("inp-amb-vol") as HTMLInputElement | null;
  const ambNowEl = document.getElementById("el-amb-now-playing");
  const syncSfxUi = () => {
    if (sfxOptMuteBtn) sfxOptMuteBtn.textContent = uiSfx.isMuted() ? "🔇 Muted" : "🔊 On";
    if (sfxOptVolEl) sfxOptVolEl.value = String(Math.round(uiSfx.getVolume() * 100));
  };
  const syncAmbUi = () => {
    if (ambOptMuteBtn) ambOptMuteBtn.textContent = biomeAmbience.isMuted() ? "🔇 Muted" : "🔊 On";
    if (ambOptVolEl) ambOptVolEl.value = String(Math.round(biomeAmbience.getVolume() * 100));
    if (ambNowEl) ambNowEl.textContent = BIOME_AMBIENCE_SPECS[biomeAmbience.getActiveBiome()].label;
  };
  const setAmbienceZone = (zoneKey: string) => {
    biomeAmbience.setZone(zoneKey);
    syncAmbUi();
  };
  window.addEventListener("pointerdown", () => { biomeAmbience.unlockAndStart(); dungeonAudio.unlock(); renderer.companions.audio.unlock(); }, { once: true });
  window.addEventListener("keydown", () => { biomeAmbience.unlockAndStart(); dungeonAudio.unlock(); renderer.companions.audio.unlock(); }, { once: true });
  syncSfxUi();
  syncAmbUi();
  sfxOptMuteBtn?.addEventListener("click", () => {
    uiSfx.toggleMute();
    dungeonAudio.setMuted(uiSfx.isMuted());
    renderer.companions.audio.setMuted(uiSfx.isMuted());
    syncSfxUi();
  });
  sfxOptVolEl?.addEventListener("input", () => {
    const v = Number(sfxOptVolEl.value) / 100;
    uiSfx.setVolume(v);
    dungeonAudio.setVolume(v);
    renderer.companions.audio.setVolume(v);
    syncSfxUi();
  });
  ambOptMuteBtn?.addEventListener("click", () => {
    biomeAmbience.toggleMute();
    syncAmbUi();
  });
  ambOptVolEl?.addEventListener("input", () => {
    biomeAmbience.setVolume(Number(ambOptVolEl.value) / 100);
    syncAmbUi();
  });

  // Bind unified top bar and Options modal BGM controls
  const bgmMobBtn = document.getElementById("mob-btn-bgm") as HTMLButtonElement | null;
  const bgmOptMuteBtn = document.getElementById("btn-opt-bgm-mute") as HTMLButtonElement | null;
  const bgmOptVolEl = document.getElementById("inp-bgm-vol") as HTMLInputElement | null;
  const bgmNowEl = document.getElementById("el-bgm-now-playing");

  worldBgm.subscribe((snap) => {
    const ico = snap.muted ? "🔇" : "🔊";
    const title = snap.muted
      ? `Music muted (${snap.trackTitle}) — Click to unmute`
      : `♫ ${snap.trackTitle} — Click to mute`;
    if (bgmMobBtn) {
      bgmMobBtn.textContent = ico;
      bgmMobBtn.title = title;
      bgmMobBtn.classList.toggle("is-muted", snap.muted);
      bgmMobBtn.setAttribute("aria-pressed", String(!snap.muted));
    }
    if (bgmOptMuteBtn) {
      bgmOptMuteBtn.textContent = snap.muted ? "🔇 Muted" : "🔊 On";
    }
    if (bgmOptVolEl) {
      bgmOptVolEl.value = String(Math.round(snap.volume * 100));
    }
    const displayTrack = resolveDisplayTrackTitle(snap.trackId, snap.trackTitle);
    if (bgmNowEl) {
      bgmNowEl.textContent = displayTrack;
    }
    if (displayTrack && displayTrack !== lastBgmTitle) {
      lastBgmTitle = displayTrack;
      if (!inLobby && !snap.muted) {
        nowPlaying.show(displayTrack, BIOME_AMBIENCE_SPECS[biomeAmbience.getActiveBiome()].label);
      }
    }
  });

  bgmMobBtn?.addEventListener("click", () => worldBgm.toggleMute());
  bgmOptMuteBtn?.addEventListener("click", () => worldBgm.toggleMute());
  bgmOptVolEl?.addEventListener("input", () => {
    worldBgm.setVolume(Number(bgmOptVolEl.value) / 100);
  });

  // Start bright Daylight Over Astralyn theme cleanly across Splash & Blue Archive Title Menu
  worldBgm.playForZone("title_menu");
  setAmbienceZone("lobby_sanctuary");
  const combatMetaCache = new Map<string, CombatMetaData | null>();

  async function loadHeroCombatMeta(profile: CharacterRuntimeProfile): Promise<CombatMetaData | null> {
    if (combatMetaCache.has(profile.id)) return combatMetaCache.get(profile.id) ?? null;
    if (!profile.meshes.combatMetaUrl) {
      combatMetaCache.set(profile.id, null);
      return null;
    }
    try {
      const resp = await fetch(profile.meshes.combatMetaUrl);
      if (!resp.ok) {
        combatMetaCache.set(profile.id, null);
        return null;
      }
      const data = (await resp.json()) as CombatMetaData;
      combatMetaCache.set(profile.id, data);
      return data;
    } catch {
      combatMetaCache.set(profile.id, null);
      return null;
    }
  }

  let rubenWorldMeshes = 0;
  let rubenLinemap: LineMapData | null = null;
  let activeClipNames: string[] = [];
  let loadedFxManifest: import("./scene/skillFxManager").FxManifest | null = null;
  let pose: PlayerPose | null = null;
  let activeStageLandHeight = -400;
  let activeStageSpawn: [number, number, number] = [0, 0, 0];
  let activeStageLineMap: LineMapData["segments"] = [];
  let activeStageWorldId = 0;

  document.getElementById("btn-mobile-chat")?.addEventListener("click", () => {
    hud.toggleChat();
  });

  hud.appendChat("[BOOT] Opening the gates to HEAV3NS...", "system");

  function resolveActiveClassProfile(heroId: string, secondClassId?: string) {
    if (secondClassId && classFactory.has(secondClassId)) {
      return classFactory.create(secondClassId);
    }
    const forHero = classFactory.getForHero(heroId);
    return forHero[0] ?? null;
  }

  function syncCoreHeroSkills(
    profile: CharacterRuntimeProfile,
    equippedOverrides?: EquippedSlotInfo[],
    secondClassId: string | undefined = activeSecondClassId
  ): void {
    if (!coreRef) return;
    const classProfile = resolveActiveClassProfile(profile.id, secondClassId);
    if (equippedOverrides && equippedOverrides.length === 8) {
      coreRef.setHeroSkills(
        enrichWasmSkillProfileWithFrameData(
          profile.id,
          classSkillFactory.buildWasmSkillProfile(profile, equippedOverrides, classProfile)
        )
      );
      return;
    }
    const isElsword = profile.id === "elsword";
    coreRef.setHeroSkills(
      enrichWasmSkillProfileWithFrameData(profile.id, {
        slots: profile.skills.slots.map((s) => {
          const skPhys = profile.skills.skillPhysics?.[s.canonClip];
          return {
            slot: s.slot,
            name: s.name,
            mp_cost: s.mpCost,
            cooldown: s.cooldown,
            duration: s.duration,
            clip_name: s.canonClip,
            recovered: true,
            anim_start: isElsword && s.canonClip === "SP1a_AssaultSlash" ? 0.2 : 0.0,
            anim_speed:
              skPhys?.animSpeed && Math.abs(skPhys.animSpeed - 1.0) > 0.01
                ? skPhys.animSpeed
                : isElsword && s.canonClip === "SP3a_ArmageddonBlade"
                  ? 1.3
                  : 1.0,
            apply_anim_move: skPhys ? skPhys.applyAnimMove : true,
            speed_events: skPhys ? skPhys.speedEvents : [],
          };
        }),
        awake_duration: profile.skills.awakeDuration,
        supports_armageddon_buff: profile.capabilities.supportsArmageddonBuff,
        combos: (classProfile?.combos ?? []).map((c) => ({
          slot: c.slot,
          clip_name: c.clipName,
          name: c.name,
          duration: c.duration,
          cancel_start: c.cancelStart,
          cancel_end: c.cancelEnd,
          next_z: c.nextZ ?? null,
          next_x: c.nextX ?? null,
          anim_speed: c.animSpeed ?? 1.0,
          apply_anim_move: c.applyAnimMove ?? true,
          speed_events: c.speedEvents ?? [],
        })),
        base_combo_physics: Object.entries(profile.skills.baseComboPhysics ?? {}).map(
          ([slot, phys]) => ({
            slot,
            anim_speed: phys.animSpeed ?? 1.0,
            apply_anim_move: phys.applyAnimMove,
            speed_events: phys.speedEvents ?? [],
          })
        ),
      })
    );
  }

  function applyLiveEquippedSlots(slots: EquippedSlotInfo[]): void {
    if (slots.length !== 8) return;
    activeEquippedSlots = [...slots];
    const combatEnabled = resolveCurrentEffectiveCombat();
    hud.applyEquippedSlots(slots);
    touchControls.applyEquippedSlots(slots);
    dynamicSkillRotator.setDeck(slots);
    if ((sparringStageActive || activeDungeonRuntime) && pose) {
      dynamicSkillRotator.syncPose(pose, 0);
      touchControls.updateDynamicSkills(dynamicSkillRotator.getSnapshots());
    }
    // Strict zero-fallback binding: disabled on initial release & visual-only heroes; playable heroes bind only recovered skills!
    input.setSlotBindings(
      combatEnabled
        ? slots.map((s, idx) => (s.recovered && s.recoveredClip ? idx + 1 : 0))
        : [0, 0, 0, 0, 0, 0, 0, 0]
    );
    if (activeCharacterProfile) {
      syncCoreHeroSkills(activeCharacterProfile, slots);
    }
  }

  function rebuildClipBar(clips: string[]): void {
    clipBar.innerHTML = "";
    clips
      .filter((n) => Boolean(n && n !== "null"))
      .slice(0, 7)
      .forEach((name) => {
        const btn = document.createElement("button");
        btn.className = "el-btn sec";
        btn.textContent = name;
        btn.onclick = () => {
          renderer.forceClipPreview(name);
          hud.appendChat(`[KAC] Previewing clip '${name}'`, "system");
        };
        clipBar.appendChild(btn);
      });
  }

  // Original Elsword Character Select & Create Character Lobby (opens first; 0 dual-GPU cost in world)
  const lobby = new LobbyController($<HTMLDivElement>("el-lobby-root"), {
    onModeChanged(mode) {
      inLobby = mode !== "world";
      const hideSocialEntities =
        inLobby ||
        document.body.classList.contains("boutique-open") ||
        document.body.classList.contains("pvp-active") ||
        isDungeonLocked();
      renderer.townNpcs.setVisible(!hideSocialEntities);
      renderer.remotePlayers.setVisible(!hideSocialEntities);
      if (inLobby) {
        npcDialogRef?.closeDialog(false);
        hud.closeWindows(true);
        dungeonRef?.onMapClosed();
        if (activeDungeonRuntime) {
          activeDungeonRuntime = null;
          dungeonTransitionInFlight = false;
          renderer.dungeonMobs.clearAll();
          dungeonRef?.clearLiveRunHud();
          document.body.classList.remove("dungeon-active");
          hud.setAllWindowsLocked(false);
          syncActiveHeroCombatPolicy();
        }
        // Preserve Daylight Over Astralyn while on the initial Splash / Title Menu!
        const zoneMusic = onTitleScreen ? "title_menu" : "lobby_sanctuary";
        worldBgm.playForZone(zoneMusic);
        setAmbienceZone("lobby_sanctuary");
      } else {
        onTitleScreen = false;
        nowPlaying.resetDedup();
      }
      syncCombatBlock();
    },
    async onBufferedEnterWorld(char, performSwap) {
      const targetZone = renderer.getActiveWorldKey() || "ruben_village";
      const displayNick = sanitizeBrandText(char.nickname);
      await pageTransitions.runBuffered(
        {
          kicker: "WELCOME BACK!",
          title: displayNick,
          postcardUrl: getPostcardForZone(targetZone),
          lore: getLoreForZone(targetZone),
        },
        async () => {
          await performSwap();
        }
      );
    },
    async onEnterWorld(char) {
      // Single source of truth: build full hero profile via CharacterFactory
      const profile = characterFactory.create(char.characterId);
      activeCharacterProfile = profile;
      activeSecondClassId = char.secondClassId;
      const combatEnabled = resolveCurrentEffectiveCombat();
      const pvpEligible = resolveEffectivePvpEligible(
        profile.capabilities.pvpEligible &&
          isCharacterPvpEligible(char.characterId, char.secondClassId)
      );
      const pvpRestrictionReason = resolveEffectivePvpRestrictionReason(
        profile.capabilities.pvpRestrictionReason ??
          getCharacterPvpRestrictionReason(char.characterId, char.secondClassId)
      );

      // Visual-only showcase lock: disable Z/X attacks, skills & awakening while preserving walk/dash/jump,
      // and completely hide the skill bar, skill menu, and PvP button on restricted characters!
      input.setAttacksAndSkillsDisabled(!combatEnabled);
      hud.setCombatActionsEnabled(combatEnabled, char.classTitle);
      hud.setPvpAccessEnabled(pvpEligible);
      touchControls.setCombatActionsEnabled(combatEnabled);

      // Anti-smuggling guard: if player was in a PvP Arena and switched to a Town-Only hero in Lobby,
      // forcibly evacuate back to Ruben Village before spawning the restricted character!
      if (!pvpEligible && pvpArenaRef?.getSnapshot()?.phase === "in_arena") {
        await pvpArenaRef.returnToVillage();
      }

      // Switch per-hero wardrobe, Cash Shop hero filter, and Hero/Class Idle Pose catalog before mounting the 3D rig
      const heroEquipped = inventory.setActiveHero(profile.id);
      cashShopRef?.setActiveHero(profile.id);
      wishCtrlRef?.setActiveHero(profile.id);
      poseController.setActiveHeroAndClass(profile.id, char.secondClassId);
      posePickerRef?.close();

      // Strictly await lazy Ruben world and selected hero's 3D field GLB BEFORE closing Lobby!
      const [worldData, heroClips, heroMeta] = await Promise.all([
        lazyAssets.ensure<{ worldMeshes: number; linemap: LineMapData }>("world_ruben"),
        renderer.switchPlayableCharacter(profile, char.secondClassId),
        loadHeroCombatMeta(profile),
        ...(combatEnabled
          ? [lazyAssets.ensure("fx_catalog"), lazyAssets.ensure("skill_tree")]
          : []),
      ]);
      activeCombatMeta = heroMeta;
      activeClipNames = heroClips;
      rebuildClipBar(heroClips);
      if (!pose && coreRef) {
        activeStageWorldId = worldData.linemap.world_id;
        activeStageLineMap = worldData.linemap.segments;
        activeStageSpawn = [...worldData.linemap.spawn];
        pose = coreRef.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
      }

      const enterZone = renderer.getActiveWorldKey() || "ruben_village";
      activeOnlineWorldSlug = enterZone;
      const inPvpArena = pvpArenaRef?.getSnapshot()?.phase === "in_arena";
      if (!inPvpArena && !isDungeonLocked() && !sparringStageActive) {
        // Always hydrate initial town NPCs & warp portals before lifting the welcome curtain,
        // even when idle-prefetched `world_ruben` already initialized `pose` during Lobby!
        const npcAndPortalTask =
          enterZone === "ruben_village" &&
          initInitialWorldPortals &&
          initialWorldPortalsSlug !== "ruben_village"
            ? initInitialWorldPortals("ruben_village", worldData.linemap)
            : renderer.ensureWorldTownNpcs(enterZone);
        await Promise.race([
          npcAndPortalTask.catch(() => 0),
          new Promise<void>((resolve) => setTimeout(resolve, 2500)),
        ]);
      }

      // Preload active hero's 3D skill FX & shared base FX when combat is enabled so first cast never drops FX
      if (combatEnabled) {
        await renderer.preloadHeroSkillEffects(profile.id);
      }
      if (profile.capabilities.supportsGearManifestSwap) {
        await lazyAssets.ensure("gear_manifest");
        await renderer.syncEquippedVisuals(heroEquipped);
      }

      skillAudio.setActiveCharacterProfile(profile);
      worldBgm.playForZone(enterZone);
      setAmbienceZone(enterZone);
      setStageHeaderLabels(getWorldDisplayName(enterZone), getWorldDisplayName(enterZone), enterZone);
      uiSfx.play("warp");
      const cutinOverride = char.cutinImage ? `${stagingAssetBase}/${char.cutinImage}` : undefined;
      hud.applyCharacterProfile(profile, char.nickname, char.classTitle, char.level, cutinOverride);
      pvpArenaRef?.setFighterIdentity(char.nickname, char.classTitle, {
        pvpEligible,
        restrictionReason: pvpRestrictionReason,
      });
      guildRef?.state.setPlayerIdentity(char.nickname, char.classTitle, char.level);
      sparringRef?.state.setPlayerIdentity(char.nickname, char.classTitle, char.level, char.characterId);
      sparringRef?.setPlayerProfile(profile, heroEquipped);
      sparringRef?.render();

      const deckSlots = skillTreeRef
        ? skillTreeRef.setActiveClass(char.characterId, char.secondClassId)
        : [];
      const slotsToApply = deckSlots.length === 8 ? deckSlots : profile.skills.equippedSlots;
      if (slotsToApply.length === 8) {
        applyLiveEquippedSlots(slotsToApply);
      } else {
        syncCoreHeroSkills(profile);
      }

      const displayEnterZone = getWorldDisplayName(enterZone);
      const displayHeroNick = sanitizeBrandText(char.nickname);

      // Connect to the live shared town ONLY once the player actually enters the world with a real hero & spawn pos
      // (prevents ghost peers spawning at [0,0,0] while still on the Title Screen or Character Select Lobby!).
      if (worldClientRef && onlineServiceRef?.isAuthenticated()) {
        if (!worldClientRef.connected && !worldClientRef.isConnecting() && buildWorldHelloRef) {
          worldClientRef.connect(enterZone, buildWorldHelloRef());
        } else if (worldClientRef.isConnecting() && worldClientRef.worldSlug !== enterZone) {
          worldClientRef.transferWorld(enterZone, pose?.pos);
        } else if (worldClientRef.connected) {
          renderer.remotePlayers.syncSnapshot(worldClientRef.getRemotePlayers());
          worldClientRef.sendAppearance({
            nickname: resolveOnlineDisplayName(char.nickname),
            hero_id: char.characterId,
            second_class_id: char.secondClassId,
            level: char.level,
            guild_name: guildRef?.state.guild?.name ?? null,
            guild_emblem: guildRef?.state.guild?.emblem ?? null,
            mount_id: companionState.getSelectedMount()?.id ?? null,
            pet_id: companionState.getActivePet()?.id ?? null,
          });
          if (pose) {
            worldClientRef.sendMovement(pose.pos, pose.vel, pose.is_right, "wait", null);
          }
          worldClientRef.requestSyncSnapshot();
        }
      }

      hud.appendChat(
        `[REALM] ${getTimeOfDayGreeting(new Date().getHours(), displayHeroNick, displayEnterZone)}`,
        "system"
      );
    },
    getHeroEquipped(heroId) {
      return inventory.state.getEquippedForHero(heroId);
    },
    loadGearManifest() {
      return lazyAssets.ensure<GearManifest | null>("gear_manifest");
    },
    uiSfx,
    onLog(msg) {
      hud.appendChat(msg, "system");
    },
  });
  lobbyRef = lobby;
  lobby.setPortraitLocked(portraitLocked);

  // Register shared 3D Gear & Costume Manifest BEFORE lobby.load so Lobby + Create + World share 1 fetch!
  lazyAssets.register(
    "gear_manifest",
    async () => {
      const gm = await renderer.loadGearManifest(stagingAssetBase);
      if (gm) lobby.setGearManifest(gm, stagingAssetBase);
      return gm;
    },
    "3D Gear & Costume Manifest"
  );

  const returnToLobbyBuffered = async (): Promise<void> => {
    if (inLobby || pageTransitions.isInFlight()) return;
    await pageTransitions.runBuffered(
      {
        kicker: "RETURNING TO",
        title: "Character Sanctuary",
        postcardUrl: getPostcardForZone("guild_hall"),
        fadeInMs: 480,
        minHoldMs: 220,
        postSettleMs: 160,
      },
      async () => {
        // Leave live town cleanly when returning to Character Select so no frozen ghost remains for other players
        if (worldClientRef?.connected) {
          worldClientRef.disconnect();
          renderer.remotePlayers.clearAll();
        }
        posePickerRef?.close();
        hud.closeWindows();
        lobby.openScreen("select");
        await lobby.waitForInitialStageReady();
      }
    );
  };

  document.getElementById("mob-btn-lobby")?.addEventListener("click", () => {
    if (isDungeonLocked()) return;
    void returnToLobbyBuffered();
  });

  // Open Blue Archive–inspired Initial Title Menu immediately on Frame 0 (zero broken splash overlay!)
  const titleMenu = new TitleMenuController(document.getElementById("el-title-menu"), {
    onStart: () => {
      onTitleScreen = false;
      uiSfx.play("open");
      worldBgm.playForZone("lobby_sanctuary", 2800);
      worldBgm.unlockPlayback();
      void lobby.waitForInitialStageReady();
    },
    onRequireAuth: () => {
      titleAuthModalRef?.open({ mode: "signin", enterOnSuccess: true });
    },
    onOpenAuth: () => {
      titleAuthModalRef?.open({ enterOnSuccess: false });
    },
    onOpenAccountSettings: () => {
      titleAuthModalRef?.openSettings();
    },
    isAuthModalOpen: () => Boolean(titleAuthModalRef?.isOpen()),
    onStartSfx: () => {
      uiSfx.unlock();
      uiSfx.play("unlock");
    },
    onClickSfx: () => uiSfx.play("click"),
    isMuted: () => worldBgm.isMuted(),
    isAwaitingGesture: () => worldBgm.getSnapshot().awaitingGesture,
    onUnlockAudio: () => {
      worldBgm.unlockPlayback();
    },
    onToggleMute: () => worldBgm.toggleMute(),
    onOpenHelp: () => hud.toggleWindow("win-help"),
  });
  titleMenuRef = titleMenu;
  titleMenu.setReady(false);
  titleMenu.open();
  worldBgm.subscribe(() => titleMenu.syncMuteButton());

  // Frame-0 Online Auth & Bootstrap: instantiate OnlineServiceClient + TitleAuthModal IMMEDIATELY
  // in parallel with WASM & 3D Lobby loading so players can view live online status, auto-restore
  // sessions, and sign in without waiting on (or being blocked by) 3D asset hydration!
  const onlineService = new OnlineServiceClient();
  onlineServiceRef = onlineService;
  const syncOnlineStatusUi = (state: "online" | "connecting" | "offline") => {
    if (netBadge) {
      netBadge.textContent = state === "online" ? "ONLINE" : state === "connecting" ? "SYNC" : "OFFLINE";
      netBadge.className =
        state === "online"
          ? "el-status-pill ok"
          : state === "connecting"
            ? "el-status-pill warn"
            : "el-status-pill";
    }
    touchControls.syncNetworkState(state);
    lobby.setServerStatus(state === "online" ? "online" : state === "connecting" ? "connecting" : "disconnected");
    titleMenu.setServerStatus(state === "online" ? "online" : state === "connecting" ? "connecting" : "local");
  };
  syncOnlineStatusUi("connecting");

  const runEarlyAuthProbe = async (): Promise<boolean> => {
    const boot = await onlineService.probeBootstrap();
    if (!boot) {
      titleAuthModal.setSessionState(null, null, false);
      syncOnlineStatusUi("offline");
      titleMenu.setAuthState("required", null);
      return false;
    }
    syncOnlineStatusUi("online");
    if (onlineService.getToken()) {
      const restored = await onlineService.restoreSession();
      if (restored.ok && onlineService.account) {
        titleAuthModal.setSessionState(
          onlineService.account,
          onlineService.profile?.revision ?? null,
          true
        );
        titleMenu.setAuthState("authenticated", onlineService.account.username);
        return true;
      }
    }
    titleAuthModal.setSessionState(null, null, true);
    titleMenu.setAuthState("required", null);
    return false;
  };

  const titleAuthModal = new TitleAuthModalController(
    document.getElementById("el-title-auth-modal"),
    {
      onSignIn: (username, password) =>
        onlineSyncRef
          ? onlineSyncRef.loginAccount(username, password)
          : onlineService.login(username, password),
      onSignUp: (username, password) =>
        onlineSyncRef
          ? onlineSyncRef.registerAccount(username, password)
          : onlineService.register(username, password),
      onSignOut: async (revokeAll) => {
        worldClientRef?.disconnect();
        renderer.remotePlayers.clearAll();
        hud.clearChat();
        if (onlineSyncRef) {
          await onlineSyncRef.logoutAndBroadcast(revokeAll);
        } else if (revokeAll) {
          await onlineService.revokeAllSessions();
        } else {
          await onlineService.logout();
        }
        titleMenu.setAuthState("required", null);
      },
      onRestorePurchases: async () => {
        if (!billingBridgeRef) {
          return { ok: false, message: "Store bridge is still initializing. Please try again in a moment." };
        }
        const res = await billingBridgeRef.restorePurchases();
        if (res.ok) {
          hydratingCloudProfile = true;
          try {
            if (typeof res.kching_balance === "number") cashShopRef?.setWalletBalance(res.kching_balance);
            if (typeof res.astrals === "number") economyLedger.setAstrals(res.astrals);
          } finally {
            hydratingCloudProfile = false;
          }
          return {
            ok: true,
            message:
              (res.restored_count ?? 0) > 0
                ? `Restored ${res.restored_count} purchase(s) cleanly.`
                : "All store purchases and entitlements are up to date.",
          };
        }
        return { ok: false, message: res.error ?? "Unable to restore purchases right now." };
      },
      onDeleteAccount: async (confirmUsername) => {
        const res = await onlineService.deleteAccount(confirmUsername, "user_requested_in_app");
        if (res.ok) {
          worldClientRef?.disconnect();
          onlineSyncRef?.stopLiveStreams();
          renderer.remotePlayers.clearAll();
          hud.clearChat();
          titleMenu.setAuthState("required", null);
        }
        return res;
      },
      onRetryConnection: async () => {
        const restored = onlineSyncRef
          ? await onlineSyncRef.initializeAutoConnect()
          : await runEarlyAuthProbe();
        if (restored && onlineService.account) {
          titleAuthModal.setSessionState(
            onlineService.account,
            onlineService.profile?.revision ?? null,
            true
          );
          syncOnlineStatusUi("online");
          titleMenu.setAuthState("authenticated", onlineService.account.username);
          if (
            !onTitleScreen &&
            !inLobby &&
            worldClientRef &&
            !worldClientRef.connected &&
            !worldClientRef.isConnecting() &&
            buildWorldHelloRef
          ) {
            worldClientRef.connect(activeOnlineWorldSlug, buildWorldHelloRef());
          }
          return true;
        }
        syncOnlineStatusUi(onlineService.serverReachable ? "online" : "offline");
        titleMenu.setAuthState("required", null);
        return onlineService.serverReachable;
      },
      onAuthenticatedProceed: (account, enterImmediately) => {
        // Fresh login/relog always begins with a clean chat feed (server persists logs for admin audit only)
        hud.clearChat();
        titleAuthModal.setSessionState(account, onlineService.profile?.revision ?? null, true);
        syncOnlineStatusUi("online");
        titleMenu.setAuthState("authenticated", account.username);
        if (
          !onTitleScreen &&
          !inLobby &&
          worldClientRef &&
          !worldClientRef.connected &&
          !worldClientRef.isConnecting() &&
          buildWorldHelloRef
        ) {
          worldClientRef.connect(activeOnlineWorldSlug, buildWorldHelloRef());
        }
        if (enterImmediately && titleMenu.isVisible()) {
          void titleMenu.triggerStart();
        }
      },
      onClickSfx: () => uiSfx.play("click"),
    },
    document.getElementById("el-account-settings-modal")
  );
  titleAuthModalRef = titleAuthModal;
  const earlyAuthProbePromise = runEarlyAuthProbe().catch(() => false);

  // Automatic Title Screen connectivity self-healing: if the player opened the game during a
  // brief Wi-Fi/cellular drop, automatically re-probe online status when connectivity or tab
  // visibility returns instead of staying stuck in OFFLINE mode.
  if (typeof window !== "undefined") {
    let titleReprobeInFlight = false;
    const maybeRecoverTitleConnectivity = () => {
      if (titleReprobeInFlight || !onTitleScreen || onlineService.serverReachable) return;
      titleReprobeInFlight = true;
      void runEarlyAuthProbe()
        .catch(() => false)
        .finally(() => {
          titleReprobeInFlight = false;
        });
    };
    window.addEventListener("online", maybeRecoverTitleConnectivity);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) maybeRecoverTitleConnectivity();
      });
    }
  }

  lobby.setPoseController(poseController);

  const wasmPromise = WasmCoreBridge.load(appendCacheBuster("/wasm/elsword_client_core.wasm"), {
    fallbackUrls: ["/v1/assets/public/wasm/elsword_client_core.wasm"],
  });
  const manifestsPromise = Promise.all([
    loadVerifiedManifest(stagingAssetBase),
    combatFrameData
      .loadFromUrl(`${stagingAssetBase}/combat_framedata_manifest.json`)
      .catch(() => null),
  ]).then(([m]) => m);
  const lobbyAndPosePromise = Promise.all([
    lobby.load(stagingAssetBase),
    poseController.loadManifest(stagingAssetBase).catch(() => null),
  ]).then(([lm, pm]) => [lm, pm] as const);

  const [core, manifest, [lobbyManifest, poseManifest]] = await Promise.all([
    wasmPromise,
    manifestsPromise,
    lobbyAndPosePromise,
  ]);
  coreRef = core;

  // Hydrate CharacterFactory with all 8 extracted KOM heroes
  let activeManifest = manifest;
  characterFactory.loadManifest(lobbyManifest, stagingAssetBase);
  for (const prof of characterFactory.createAll()) {
    if (prof.meshes.fieldGlbUrl) {
      renderer.remotePlayers.registerHeroGlbUrl(prof.id, prof.meshes.fieldGlbUrl);
    }
  }

  // Resolve initial selected roster hero via CharacterFactory (zero blind Elsword preload!)
  const initialSelected = lobby.state?.getSelectedCharacter();
  activeSecondClassId = initialSelected?.secondClassId;
  const initialProfile = characterFactory.create(
    initialSelected?.characterId ?? lobbyManifest.characters[0]?.id ?? "elsword"
  );
  activeCharacterProfile = initialProfile;

  titleMenu.setRosterCount(lobby.state?.roster.length ?? 0);
  await lobby.waitForInitialStageReady();

  inventory.setActiveHero(initialProfile.id);
  poseController.setActiveHeroAndClass(initialProfile.id, initialSelected?.secondClassId);
  const posePicker = new PosePickerUi($<HTMLDivElement>("pose-picker-mount"), poseController, {
    onLog(msg) {
      hud.appendChat(msg, "system");
    },
    getAnchor() {
      return renderer.getPlayerScreenAnchor();
    },
  });
  posePickerRef = posePicker;
  document.getElementById("mob-btn-pose")?.addEventListener("click", () => {
    if (isDungeonLocked() || pvpArenaRef?.getSnapshot()?.phase === "in_arena") return;
    if (hud.isWindowOpen("win-hub")) hud.closeWindows();
    const studioOpen = document.body.classList.contains("boutique-open");
    if (!studioOpen && companionState.isMounted()) {
      posePicker.close();
      petEmotePopoverRef?.close();
      mountPosePopoverRef?.toggle(renderer.getPlayerScreenAnchor());
      return;
    }
    const mode = studioOpen ? "studio" : "village";
    posePicker.toggle(mode, renderer.getPlayerScreenAnchor());
  });
  // Gesture-First Field-of-View Zoom (Zero Visible Buttons! Strictly Disabled & Locked in PvP!)
  const fovWhisperEl = document.getElementById("el-fov-whisper");
  let fovWhisperTimer: number | null = null;
  const isFieldZoomContextAllowed = (): boolean => {
    if (inLobby || modalBlocked || portraitLocked) return false;
    if (document.body.classList.contains("pvp-active")) return false;
    if (document.body.classList.contains("boutique-open")) return false;
    if (pvpArenaRef?.getSnapshot()?.phase === "in_arena") return false;
    return renderer.fieldZoom.isAllowed();
  };
  const syncFieldZoomWhisper = (showToast = false): void => {
    const snap = renderer.fieldZoom.getSnapshot();
    if (!fovWhisperEl) return;
    fovWhisperEl.dataset.fov = snap.fovDeg.toFixed(1);
    fovWhisperEl.dataset.zoom = snap.zoomFactor.toFixed(2);
    fovWhisperEl.dataset.allowed = snap.allowed ? "1" : "0";
    if (!snap.allowed) {
      fovWhisperEl.classList.remove("visible");
      if (fovWhisperTimer !== null) {
        window.clearTimeout(fovWhisperTimer);
        fovWhisperTimer = null;
      }
      return;
    }
    if (showToast) {
      fovWhisperEl.textContent = `${snap.zoomFactor.toFixed(2)}×`;
      fovWhisperEl.classList.add("visible");
      if (fovWhisperTimer !== null) window.clearTimeout(fovWhisperTimer);
      fovWhisperTimer = window.setTimeout(() => {
        fovWhisperEl.classList.remove("visible");
        fovWhisperTimer = null;
      }, 850);
    }
  };
  renderer.fieldZoom.onChange(() => syncFieldZoomWhisper(true));
  syncFieldZoomWhisper(false);

  // Desktop Mouse-Wheel + Laptop Trackpad Pinch (`ctrlKey`) FOV Zoom on 3D Canvas ONLY!
  // Never hijacks scrollable Chat, Item Bag, Skill Tree, or Boutique drawers.
  viewportEl.addEventListener(
    "wheel",
    (e) => {
      if (!isFieldZoomContextAllowed()) {
        if (
          e.ctrlKey &&
          (document.body.classList.contains("pvp-active") ||
            pvpArenaRef?.getSnapshot()?.phase === "in_arena")
        ) {
          e.preventDefault();
        }
        return;
      }
      e.preventDefault();
      renderer.fieldZoom.nudgeWheel(e.deltaY, e.deltaMode, e.ctrlKey);
    },
    { passive: false }
  );

  // Desktop Middle-Click on 3D Canvas smoothly resets Field of View to canonical 1.00×
  viewportEl.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button === 1 && isFieldZoomContextAllowed()) {
      e.preventDefault();
      renderer.fieldZoom.reset();
    }
  });

  // Mobile Two-Finger Pinch-to-Zoom on 3D Canvas ONLY (zero conflict with joystick, combat buttons, or hero tap!)
  const activePinchPointers = new Map<number, { x: number; y: number }>();
  let lastPinchDist: number | null = null;
  let suppressHeroTapUntil = 0;

  viewportEl.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    activePinchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePinchPointers.size === 2) {
      const pts = Array.from(activePinchPointers.values());
      lastPinchDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      charTapDown = null;
      suppressHeroTapUntil = performance.now() + 300;
    }
  });
  viewportEl.addEventListener("pointermove", (e) => {
    if (!activePinchPointers.has(e.pointerId)) return;
    activePinchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePinchPointers.size === 2 && isFieldZoomContextAllowed()) {
      const pts = Array.from(activePinchPointers.values());
      const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      if (lastPinchDist !== null && Math.abs(dist - lastPinchDist) > 1.5) {
        renderer.fieldZoom.applyPinch(lastPinchDist, dist);
        lastPinchDist = dist;
        suppressHeroTapUntil = performance.now() + 300;
      }
    }
  });
  const releasePinchPointer = (pointerId: number): void => {
    if (!activePinchPointers.delete(pointerId)) return;
    if (activePinchPointers.size < 2) {
      if (lastPinchDist !== null) {
        suppressHeroTapUntil = performance.now() + 260;
      }
      lastPinchDist = null;
    }
  };
  window.addEventListener("pointerup", (e) => releasePinchPointer(e.pointerId), true);
  window.addEventListener("pointercancel", (e) => releasePinchPointer(e.pointerId), true);

  window.addEventListener("keydown", (e) => {
    if (inLobby) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
      e.preventDefault();
      if (isDungeonLocked()) return;
      cmdPaletteRef?.toggle();
      return;
    }
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "Escape") {
      if (wishCtrlRef?.isOpen()) {
        wishCtrlRef.close();
        return;
      }
      if (photoModeRef?.isOpen()) {
        photoModeRef.close();
        return;
      }
      const atmoPop = document.getElementById("el-atmo-popover");
      if (atmoPop && !atmoPop.hidden) {
        atmoPop.hidden = true;
        return;
      }
    }
    if (e.code === "F9" || ((e.key === "c" || e.key === "C") && e.shiftKey && !e.ctrlKey && !e.metaKey)) {
      e.preventDefault();
      if (isDungeonLocked()) return;
      photoModeRef?.toggle();
      return;
    }
    if ((e.key === "w" || e.key === "W") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (isDungeonLocked()) return;
      const combatActive = resolveEffectiveCombatEnabled(
        activeCharacterProfile?.capabilities.combatEnabled ?? false
      );
      if (!combatActive || e.shiftKey) {
        e.preventDefault();
        uiSfx.play(wishCtrlRef?.isOpen() ? "close" : "open");
        void wishCtrlRef?.toggle();
        return;
      }
    }
    if ((e.key === "b" || e.key === "B") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (isDungeonLocked() || pvpArenaRef?.getSnapshot()?.phase === "in_arena") return;
      const studioOpen = document.body.classList.contains("boutique-open");
      if (!studioOpen && companionState.isMounted()) {
        posePicker.close();
        petEmotePopoverRef?.close();
        mountPosePopoverRef?.toggle(renderer.getPlayerScreenAnchor());
        economyLedger.recordCommissionActivity("pose_or_photo");
        return;
      }
      const mode = studioOpen ? "studio" : "village";
      posePicker.toggle(mode, renderer.getPlayerScreenAnchor());
      economyLedger.recordCommissionActivity("pose_or_photo");
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && isFieldZoomContextAllowed()) {
      if (e.key === "=" || e.key === "+" || e.code === "NumpadAdd") {
        e.preventDefault();
        renderer.fieldZoom.stepIn();
      } else if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") {
        e.preventDefault();
        renderer.fieldZoom.stepOut();
      } else if (e.key === "0" || e.code === "Numpad0") {
        e.preventDefault();
        renderer.fieldZoom.reset();
      }
    }
  });

  // Direct Click / Tap on the 3D Pet (Quick Emote Popover) or 3D Hero (Semicircular Pose Wheel) or 3D Town NPC!
  // Uses strict pointerdown->pointerup tap discrimination (<=10px travel, <=420ms) so 360° turntable spin drags never misfire.
  let charTapDown: { id: number; x: number; y: number; t: number } | null = null;
  let petTapDown: { id: number; x: number; y: number; t: number } | null = null;
  const isCharacterTapSurface = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    if (!el) return false;
    if (el === viewportEl || el.closest("#viewport")) return true;
    if (el.closest('[data-spin-pad="1"]')) return true;
    return false;
  };
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (inLobby || isDungeonLocked()) return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (pvpArenaRef?.getSnapshot()?.phase === "in_arena") return;
      if (activePinchPointers.size >= 2 || performance.now() < suppressHeroTapUntil) {
        charTapDown = null;
        petTapDown = null;
        return;
      }
      if (!isCharacterTapSurface(e.target)) {
        charTapDown = null;
        petTapDown = null;
        return;
      }
      // Priority 1: Direct 3D Pet Companion click/tap (opens floating Pet Quick Emote Popover!)
      if (!modalBlocked && !shopModalOpen && renderer.hitTestPetAtClientPoint(e.clientX, e.clientY)) {
        petTapDown = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
        charTapDown = null;
        return;
      }
      if (petEmotePopoverRef?.isOpen()) {
        petEmotePopoverRef.close();
      }
      petTapDown = null;
      const hitHeroOrMount =
        renderer.hitTestPlayerAtClientPoint(e.clientX, e.clientY) ||
        (!modalBlocked && !shopModalOpen && companionState.isMounted() && renderer.hitTestMountAtClientPoint(e.clientX, e.clientY));
      if (!hitHeroOrMount) {
        if (mountPosePopoverRef?.isOpen()) {
          mountPosePopoverRef.close();
        }
        // Also support direct click/tap on any 3D Town / Rest Area / Guild Hall NPC!
        if (!modalBlocked && npcDialogRef) {
          const hitNpc = renderer.hitTestTownNpcAtClientPoint(e.clientX, e.clientY);
          if (hitNpc) {
            npcDialogRef.openDialog(hitNpc);
          }
        }
        charTapDown = null;
        return;
      }
      charTapDown = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    },
    true
  );
  window.addEventListener(
    "pointerup",
    (e) => {
      if (petTapDown && petTapDown.id === e.pointerId) {
        const down = petTapDown;
        petTapDown = null;
        if (inLobby || modalBlocked || pvpArenaRef?.getSnapshot()?.phase === "in_arena") return;
        if (activePinchPointers.size >= 2 || performance.now() < suppressHeroTapUntil) return;
        const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        const elapsed = performance.now() - down.t;
        if (dist <= 10 && elapsed <= 420 && renderer.hitTestPetAtClientPoint(e.clientX, e.clientY)) {
          posePicker.close();
          mountPosePopoverRef?.close();
          npcDialogRef?.closeDialog(false);
          petEmotePopoverRef?.toggle(renderer.getPetScreenAnchor());
        }
        return;
      }
      const down = charTapDown;
      if (!down || down.id !== e.pointerId) return;
      charTapDown = null;
      if (inLobby || pvpArenaRef?.getSnapshot()?.phase === "in_arena") return;
      if (activePinchPointers.size >= 2 || performance.now() < suppressHeroTapUntil) return;
      const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const elapsed = performance.now() - down.t;
      if (dist > 10 || elapsed > 420) return;
      const studioOpen = document.body.classList.contains("boutique-open");
      const hitHeroOrMount =
        renderer.hitTestPlayerAtClientPoint(e.clientX, e.clientY) ||
        (!modalBlocked && !studioOpen && companionState.isMounted() && renderer.hitTestMountAtClientPoint(e.clientX, e.clientY));
      if (!hitHeroOrMount) return;
      if (!modalBlocked && !studioOpen && companionState.isMounted()) {
        posePicker.close();
        petEmotePopoverRef?.close();
        npcDialogRef?.closeDialog(false);
        mountPosePopoverRef?.toggle(renderer.getPlayerScreenAnchor());
        return;
      }
      mountPosePopoverRef?.close();
      const mode = studioOpen ? "studio" : "village";
      posePicker.toggle(mode, renderer.getPlayerScreenAnchor());
    },
    true
  );
  // Desktop right-click directly on the 3D Pet or 3D Mount triggers an instant flourish/emote!
  viewportEl.addEventListener("contextmenu", (e) => {
    if (inLobby || modalBlocked || shopModalOpen || pvpArenaRef?.getSnapshot()?.phase === "in_arena") return;
    if (renderer.hitTestPetAtClientPoint(e.clientX, e.clientY)) {
      e.preventDefault();
      petEmotePopoverRef?.triggerQuickEmote();
      return;
    }
    if (
      companionState.isMounted() &&
      (renderer.hitTestMountAtClientPoint(e.clientX, e.clientY) ||
        renderer.hitTestPlayerAtClientPoint(e.clientX, e.clientY))
    ) {
      e.preventDefault();
      mountPosePopoverRef?.triggerQuickFlourish();
    }
  });
  let lastPetHoverCheckMs = 0;
  viewportEl.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const nowMs = performance.now();
    if (nowMs - lastPetHoverCheckMs < 48) return;
    lastPetHoverCheckMs = nowMs;
    if (inLobby || modalBlocked || shopModalOpen) {
      viewportEl.classList.remove("pet-hover", "mount-hover");
      return;
    }
    const overPet =
      renderer.companions.hasVisiblePet() && renderer.hitTestPetAtClientPoint(e.clientX, e.clientY);
    const overMount =
      !overPet &&
      companionState.isMounted() &&
      renderer.companions.hasVisibleMount() &&
      (renderer.hitTestMountAtClientPoint(e.clientX, e.clientY) ||
        renderer.hitTestPlayerAtClientPoint(e.clientX, e.clientY));
    viewportEl.classList.toggle("pet-hover", overPet);
    viewportEl.classList.toggle("mount-hover", overMount);
  });
  window.addEventListener(
    "pointercancel",
    (e) => {
      if (charTapDown && charTapDown.id === e.pointerId) {
        charTapDown = null;
      }
      if (petTapDown && petTapDown.id === e.pointerId) {
        petTapDown = null;
      }
    },
    true
  );
  // Unified SP-Free Show-Don't-Tell PvP Skill Deck (Lazily loaded in idle or on entering world / opening K)
  const skillTree = new SkillTreeController($<HTMLDivElement>("skill-tree-mount"), {
    onEquipChanged(slots) {
      applyLiveEquippedSlots(slots);
    },
    onLog(msg) {
      hud.appendChat(msg, "system");
    },
    onClose() {
      hud.closeWindows();
    },
  });
  skillTreeRef = skillTree;

  // Helper: permanently unlocks & activates any Pet or Mount purchased/claimed in the Item Mall (M)
  const unlockDeliveredCompanions = (
    items: import("./cashshop/types").CashShopDeliveredBagItem[]
  ): { nonCompanionItems: import("./cashshop/types").CashShopDeliveredBagItem[]; unlockedCount: number } => {
    const compItems: import("./cashshop/types").CashShopDeliveredBagItem[] = [];
    const nonCompanionItems: import("./cashshop/types").CashShopDeliveredBagItem[] = [];
    for (const it of items) {
      if ((it.companionKind && it.companionId) || it.equipSlot === "companion") {
        compItems.push(it);
      } else {
        nonCompanionItems.push(it);
      }
    }
    if (compItems.length > 0) {
      const applyUnlocks = () => {
        for (const it of compItems) {
          const unlocked =
            it.companionKind && it.companionId
              ? companionState.unlockByCompanionSpec(it.companionKind, it.companionId, true)
              : companionState.activateByItemId(it.productId);
          if (unlocked) {
            hud.appendChat(
              `[ATELIER] Unlocked & Activated ${unlocked.kind === "mount" ? "Mount" : "Pet"}: ${unlocked.name}! (Press U to manage)`,
              "system"
            );
            uiSfx.play("unlock");
          }
        }
        if (cashShop.isLoaded()) cashShop.render();
      };
      if (companionState.getManifest()) {
        applyUnlocks();
      } else {
        void renderer.companions.ensureManifest().then(applyUnlocks);
      }
    }
    return { nonCompanionItems, unlockedCount: compItems.length };
  };

  // Modular Modern Gacha & 3D Dress-Up Boutique Cash Shop (M) — Strictly Lazy-Loaded on Open!
  const cashShop = new CashShopController($<HTMLDivElement>("cashshop-mount"), {
    async onSettlePurchaseOrder(req) {
      if (!onlineSyncRef) {
        return { ok: true, settledOnline: false };
      }
      return onlineSyncRef.settleOrQueueCashShopOrder(req);
    },
    async onSettleLockerClaim(req) {
      if (!onlineSyncRef) {
        return { ok: true, settledOnline: false };
      }
      return onlineSyncRef.settleOrQueueCashShopLockerClaim(req);
    },
    onProfileDirty(flushNow) {
      if (!onlineSyncRef) return;
      if (flushNow) {
        void onlineSyncRef.flushProfileSync();
      } else {
        onlineSyncRef.scheduleProfileSync();
      }
    },
    onDeliverToBag(items) {
      const { nonCompanionItems } = unlockDeliveredCompanions(items);
      if (nonCompanionItems.length > 0) {
        hud.addPurchasedBagItems(nonCompanionItems);
        uiSfx.play("purchase");
      }
    },
    onBuyAndEquip(items) {
      const { nonCompanionItems, unlockedCount } = unlockDeliveredCompanions(items);
      if (nonCompanionItems.length === 0) {
        return {
          addedCount: unlockedCount,
          equippedCount: unlockedCount,
          bagOnlyCount: 0,
          skippedReasons: [],
        };
      }
      const res = inventory.addAndEquipDeliveredItems(nonCompanionItems);
      uiSfx.play("purchase");
      return res;
    },
    isCompanionOwned(kind, id) {
      return companionState.isCompanionOwned(kind, id);
    },
    onOpenCompanions(tab) {
      hud.closeWindows();
      companionRef?.setTab(tab);
      hud.toggleWindow("win-companions");
    },
    onPreview3d(preview) {
      sparringRef?.setPlayerPreviewOverlay(preview);
      if (!preview) {
        void renderer.setEquipmentPreviewOverlay(null);
        return;
      }
      void lazyAssets.ensure("gear_manifest").then(() => renderer.setEquipmentPreviewOverlay(preview));
    },
    onSpinRunway(deltaRad) {
      renderer.spinBoutiqueCharacter(deltaRad);
      if (hud.isWindowOpen("win-sparring")) sparringRef?.spinPlayerCard(deltaRad);
    },
    onCameraZoom(zoom) {
      renderer.setBoutiqueZoom(zoom);
    },
    onAwakenPreview(awakened) {
      renderer.setBoutiqueAwakened(awakened);
      if (hud.isWindowOpen("win-sparring")) sparringRef?.setPlayerAwakened(awakened);
    },
    onPosePreview(mode) {
      renderer.forceClipPreview(mode === "action" ? "ComboZ1" : null);
      if (hud.isWindowOpen("win-sparring") && mode === "action") {
        sparringRef?.stage3d.playPlayerReadyPose();
      }
    },
    onOpenPosePicker() {
      posePicker.toggle("studio", renderer.getPlayerScreenAnchor());
    },
    onClosePosePicker() {
      posePicker.close();
      poseController.clearStudioPreview();
    },
    onResetCamera() {
      renderer.resetBoutiqueCamera();
    },
    onLog(msg) {
      hud.appendChat(msg, "system");
    },
    onOpenBag() {
      hud.toggleWindow("win-bag");
    },
    onClose() {
      hud.closeTopWindow();
    },
    onRequestTopUp() {
      if (topUpModalRef && (onlineServiceRef?.serverReachable || isNativeMobileShell())) {
        topUpModalRef.syncWallet({
          kchingBalance: cashShopRef?.getWalletBalance() ?? 0,
          astrals: economyLedger.getWallet().astrals,
        });
        void topUpModalRef.open("store");
        return true;
      }
      return false;
    },
  });
  cashShopRef = cashShop;
  cashShop.setActiveHero(initialProfile.id);

  // --- Phase 4: Sky Dome, Time-of-Day & Weather Popover ---
  const atmoPopover = document.getElementById("el-atmo-popover");
  const atmoTimesEl = document.getElementById("el-atmo-times");
  const atmoWeathersEl = document.getElementById("el-atmo-weathers");
  const renderAtmoPopover = () => {
    const prefs = renderer.atmosphere.getPrefs();
    if (atmoTimesEl) {
      atmoTimesEl.innerHTML = ATMOSPHERE_CHOICES.map((c) => {
        const active = prefs.timeChoice === c;
        const label = c === "auto" ? "✦ Auto" : `${ATMOSPHERE_PRESETS[c].icon} ${ATMOSPHERE_PRESETS[c].label}`;
        return `<button type="button" class="h3-atmo-chip${active ? " active" : ""}" data-atmo-time="${c}">${label}</button>`;
      }).join("");
      atmoTimesEl.querySelectorAll<HTMLButtonElement>("[data-atmo-time]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const val = btn.dataset.atmoTime as (typeof ATMOSPHERE_CHOICES)[number];
          renderer.atmosphere.setTimeChoice(val);
          uiSfx.play("click");
          renderAtmoPopover();
        });
      });
    }
    if (atmoWeathersEl) {
      atmoWeathersEl.innerHTML = WEATHER_CHOICES.map((w) => {
        const active = prefs.weatherChoice === w;
        const label = w === "auto" ? "✦ Auto" : `${WEATHER_SPECS[w].icon} ${WEATHER_SPECS[w].label}`;
        return `<button type="button" class="h3-atmo-chip${active ? " active" : ""}" data-atmo-weather="${w}">${label}</button>`;
      }).join("");
      atmoWeathersEl.querySelectorAll<HTMLButtonElement>("[data-atmo-weather]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const val = btn.dataset.atmoWeather as (typeof WEATHER_CHOICES)[number];
          renderer.atmosphere.setWeatherChoice(val);
          uiSfx.play("click");
          renderAtmoPopover();
        });
      });
    }
  };
  const toggleAtmoPopover = () => {
    if (!atmoPopover) return;
    const nextOpen = atmoPopover.hidden;
    atmoPopover.hidden = !nextOpen;
    if (nextOpen) renderAtmoPopover();
    uiSfx.play(nextOpen ? "open" : "close");
  };
  document.getElementById("mob-btn-atmo")?.addEventListener("click", () => {
    if (isDungeonLocked()) return;
    toggleAtmoPopover();
  });
  document.getElementById("btn-atmo-close")?.addEventListener("click", () => {
    if (atmoPopover) atmoPopover.hidden = true;
    uiSfx.play("close");
  });

  // --- Phase 6A: Celestial Camera Photo Mode (F9 / Shift+C) ---
  const photoMode = new PhotoModeController({
    getCanvas: () => viewportEl,
    getZoneDisplayName: () => getWorldDisplayName(renderer.getActiveWorldKey() || "ruben_village"),
    getHeroDisplayName: () =>
      sanitizeBrandText(
        lobby.state?.getSelectedCharacter()?.nickname ?? activeCharacterProfile?.name ?? "Traveler"
      ),
    getAtmosphereChoice: () => renderer.atmosphere.getPrefs().timeChoice,
    getWeatherChoice: () => renderer.atmosphere.getPrefs().weatherChoice,
    onSetAtmosphere: (choice) => {
      renderer.atmosphere.setTimeChoice(choice);
      renderAtmoPopover();
    },
    onSetWeather: (choice) => {
      renderer.atmosphere.setWeatherChoice(choice);
      renderAtmoPopover();
    },
    onApplyCameraPreset: (preset) => {
      if (preset === "hero_bust" || preset === "low_dramatic" || preset === "side_profile") {
        renderer.setBoutiqueZoom("closeup");
        renderer.fieldZoom.stepIn();
      } else if (preset === "wide_scenic") {
        renderer.setBoutiqueZoom("full");
        renderer.fieldZoom.stepOut();
      } else {
        renderer.setBoutiqueZoom("full");
        renderer.fieldZoom.reset();
      }
    },
      onCyclePose: () => {
      const heroId = activeCharacterProfile?.id ?? "elsword";
      const allPoses = poseController.factory.getPosesForHero(heroId, activeSecondClassId);
      if (allPoses.length === 0) return;
      const curId = poseController.getActiveDisplayPose("village")?.id;
      const idx = allPoses.findIndex((p) => p.id === curId);
      const next = allPoses[(idx + 1) % allPoses.length];
      if (next) void poseController.selectPose(next.id, "village");
    },
    onBeforeCapture: () => renderer.renderNow(),
    onShutterSfx: () => {
      uiSfx.play("shutter");
      economyLedger.recordCommissionActivity("pose_or_photo");
    },
    onClickSfx: () => uiSfx.play("click"),
    onOpenChange: (open) => {
      if (open) {
        if (atmoPopover) atmoPopover.hidden = true;
        wishCtrlRef?.close();
      }
      modalBlocked = open || (wishCtrlRef?.isOpen() ?? false);
      syncCombatBlock();
    },
  });
  photoModeRef = photoMode;
  document.getElementById("mob-btn-photo")?.addEventListener("click", () => {
    if (isDungeonLocked()) return;
    if (hud.isWindowOpen("win-hub")) hud.closeWindows();
    photoMode.toggle();
  });

  // --- Celestial Astral Wishes Banner Hall & Two-Act Summon Ritual (W) ---
  let cachedDungeonEquipManifest: DungeonEquipManifest | null = null;
  let cachedCrystalFillerManifest: CrystalFillerManifest | null = null;
  const wishCtrl = new WishController($<HTMLDivElement>("el-wish-root"), economyLedger, {
    async ensureCatalogSources() {
      const dungeonPromise = cachedDungeonEquipManifest
        ? Promise.resolve(cachedDungeonEquipManifest)
        : fetch(`${stagingAssetBase}/dungeon_equip_manifest.json`)
            .then((r) => (r.ok ? (r.json() as Promise<DungeonEquipManifest>) : null))
            .catch(() => null);
      const crystalPromise = cachedCrystalFillerManifest
        ? Promise.resolve(cachedCrystalFillerManifest)
        : fetch(`${stagingAssetBase}/crystal_fillers_manifest.json`)
            .then((r) => (r.ok ? (r.json() as Promise<CrystalFillerManifest>) : null))
            .catch(() => null);
      const [csManifest, gearManifest, compManifest, dungeonManifest, crystalManifest] = await Promise.all([
        lazyAssets.ensure("cash_shop").then(() => cashShop.getManifest()),
        lazyAssets.ensure<GearManifest | null>("gear_manifest"),
        renderer.companions.ensureManifest().then(() => companionState.getManifest()),
        dungeonPromise,
        crystalPromise,
      ]);
      if (!csManifest || !gearManifest || !compManifest || !dungeonManifest) return null;
      cachedDungeonEquipManifest = dungeonManifest;
      cachedCrystalFillerManifest = crystalManifest;
      // Ensure all 240 extracted JoySwordCloud Dungeon/NPC Equipment 3D GLBs (incl. heroPaths & dual weapons) are registered!
      renderer.mergeGearManifestEntries(buildGearEntriesFromDungeonManifest(dungeonManifest));
      return {
        cashShop: csManifest,
        remaster: cashShop.getRemasterManifest(),
        gear: gearManifest,
        companions: compManifest,
        dungeonEquip: dungeonManifest,
        crystalFillers: crystalManifest,
        baseUrl: stagingAssetBase,
      };
    },
    getActiveHeroId: () => activeCharacterProfile?.id ?? "elsword",
    onSettleWish: async ({ bannerId, count, idempotencyKey }) => {
      if (!onlineSyncRef) {
        return { ok: true, settledOnline: false };
      }
      return onlineSyncRef.settleGachaWishOrder(bannerId, count, idempotencyKey);
    },
    onProfileDirty: (flushNow) => {
      if (hydratingCloudProfile) return;
      if (flushNow) {
        void onlineSyncRef?.flushProfileSync();
      } else {
        onlineSyncRef?.scheduleProfileSync();
      }
    },
    onGrantPrize(prize, equipImmediately, options) {
      if (prize.kind === "crystal_filler") {
        return;
      }
      if (prize.companionKind && prize.companionId) {
        companionState.unlockByCompanionSpec(prize.companionKind, prize.companionId, equipImmediately);
        economyLedger.recordCommissionActivity("companion_or_story");
        if (equipImmediately) {
          hud.appendChat(`[WISH] Summoned ${prize.name}!`, "system");
        }
        return;
      }
      const deliverAndMaybeEquip = (
        delivered: import("./cashshop/types").CashShopDeliveredBagItem[]
      ) => {
        if (delivered.length === 0) return;
        if (equipImmediately) {
          const eqRes = options?.alreadyGranted
            ? inventory.equipDeliveredItemsOrAdd(delivered, { uncoverObscuringCostume: true })
            : inventory.addAndEquipDeliveredItems(delivered, { uncoverObscuringCostume: true });
          if (eqRes.equippedCount > 0) {
            const uncov =
              eqRes.uncoveredCostumeNames.length > 0
                ? ` (moved ${eqRes.uncoveredCostumeNames[0]} to Bag so it renders live!)`
                : "";
            hud.appendChat(`[WISH] Equipped ${prize.name}!${uncov}`, "system");
          } else {
            hud.appendChat(
              `[WISH] Stored ${prize.name} in Bag (${eqRes.skippedReasons[0] ?? "switch hero in Lobby to equip"}).`,
              "system"
            );
          }
        } else {
          inventory.addDeliveredItems(delivered);
        }
      };

      if (prize.kind === "dungeon_equipment" && prize.dungeonEquipItemId && prize.equipSlot) {
        deliverAndMaybeEquip([
          {
            id: `wish_deq_${prize.dungeonEquipItemId}`,
            productId: prize.dungeonEquipItemId,
            tab: "equip" as const,
            name: prize.name,
            icon: prize.icon,
            qty: 1,
            desc: prize.loreEpigraph ?? "Classic dungeon & town armorer equipment.",
            equipSlot: prize.equipSlot,
            isCashAvatar: false,
            heroId: prize.heroId,
          },
        ]);
        return;
      }

      if (prize.productNo) {
        let delivered = cashShop.buildDeliveredItemsForProduct(prize.productNo);
        // Zero-Drop Fallback: if CashShopState filtered out or had not yet indexed a valid
        // catalog productNo, synthesize the canonical Bag item directly from the Wish prize!
        if (delivered.length === 0 && prize.equipSlot) {
          const parsedPid = Number(prize.gearKey ?? prize.productNo);
          const isAcc = isAccessorySlot(prize.equipSlot);
          delivered = [
            {
              id: isAcc ? `cs_acc_${parsedPid || prize.productNo}` : `cs_costume_${parsedPid || prize.productNo}`,
              productId: Number.isFinite(parsedPid) && parsedPid > 0 ? parsedPid : prize.productNo,
              tab: "equip" as const,
              name: prize.name,
              icon: prize.icon,
              qty: 1,
              desc: `[Astral Wish · ${prize.slotTag ?? "Couture"}] ${prize.loreEpigraph ?? prize.subtitle}`,
              equipSlot: prize.equipSlot,
              isCashAvatar: !isAcc,
              categoryLabel: prize.slotTag,
              heroId: prize.heroId,
            },
          ];
        }
        deliverAndMaybeEquip(delivered);
      }
    },
    onTryOnPrize3d(prize) {
      if (prize.companionKind) {
        companionRef?.setTab(prize.companionKind === "mount" ? "mounts" : "pets");
        hud.toggleWindow("win-companions");
        return;
      }
      if (prize.productNo) {
        hud.toggleWindow("win-shop");
        void lazyAssets.ensure("cash_shop").then(() => {
          void lazyAssets.ensure("gear_manifest").then(() => {
            cashShop.previewProductInBoutique(prize.productNo!);
          });
        });
        return;
      }
      if (prize.kind === "dungeon_equipment" && prize.dungeonEquipItemId && prize.equipSlot) {
        const curHero = activeCharacterProfile?.id ?? "elsword";
        if (prize.heroId !== "all" && prize.heroId !== curHero) {
          hud.appendChat(
            `[WISH] ${prize.name} is tailored for ${getHeroDisplayName(prize.heroId, prize.heroId)} — switch heroes in Lobby to preview in 3D.`,
            "system"
          );
          return;
        }
        const previewSlot = prize.equipSlot;
        const previewItem = {
          id: `preview_deq_${prize.dungeonEquipItemId}`,
          productId: prize.dungeonEquipItemId,
          tab: "equip" as const,
          name: prize.name,
          icon: prize.icon,
          qty: 1,
          desc: prize.loreEpigraph ?? "Dungeon & NPC Equipment",
          equipSlot: previewSlot,
          isCashAvatar: false,
          heroId: prize.heroId,
        };
        const previewMap: Partial<Record<import("./inventory/types").EquipSlotId, typeof previewItem>> = {
          [previewSlot]: previewItem,
        };
        // Temporarily override any costume slot covering the previewed dungeon equipment so the 3D piece is immediately visible!
        const coverSlotMap: Partial<Record<import("./inventory/types").EquipSlotId, import("./inventory/types").EquipSlotId>> = {
          weapon: "costume_weapon",
          top: "costume_top",
          bottom: "costume_bottom",
          gloves: "costume_gloves",
          shoes: "costume_shoes",
        };
        const coverSlot = coverSlotMap[previewSlot];
        if (coverSlot) {
          previewMap[coverSlot] = previewItem;
        }
        void renderer.setEquipmentPreviewOverlay(previewMap);
        hud.appendChat(`[WISH] Previewing ${prize.name} live in 3D for 6s!`, "system");
        setTimeout(() => {
          void renderer.clearEquipmentPreviewOverlay();
        }, 6000);
      }
    },
    onOpenPhotoMode: () => photoMode.open(),
    onOpenTreasury: (tab) => {
      if (!topUpModalRef) return;
      topUpModalRef.syncWallet({
        kchingBalance: cashShopRef?.getWalletBalance() ?? 0,
        astrals: economyLedger.getWallet().astrals,
      });
      void topUpModalRef.open(tab);
    },
    onGoToActivity: (id) => {
      if (id === "visit_realm") hud.toggleWindow("win-worlds");
      else if (id === "pose_or_photo") photoMode.open();
      else if (id === "companion_or_story") hud.toggleWindow("win-companions");
    },
    onOpenChange: (open) => {
      if (open) {
        if (atmoPopover) atmoPopover.hidden = true;
        hud.closeWindows();
        posePickerRef?.close();
      }
      modalBlocked = open || (photoModeRef?.isOpen() ?? false);
      syncCombatBlock();
    },
    onClickSfx: () => uiSfx.play("click"),
    onLog: (msg) => hud.appendChat(msg, "system"),
  });
  wishCtrlRef = wishCtrl;
  document.getElementById("mob-btn-wish")?.addEventListener("click", () => {
    if (isDungeonLocked()) return;
    uiSfx.play(wishCtrl.isOpen() ? "close" : "open");
    void wishCtrl.toggle();
  });
  document.querySelector<HTMLButtonElement>('[data-hub-action="wish"]')?.addEventListener("click", () => {
    if (isDungeonLocked()) return;
    if (hud.isWindowOpen("win-hub")) hud.closeWindows();
    uiSfx.play("open");
    void wishCtrl.open();
  });

  // --- Wave 6: Celestial Quick Command Palette (Ctrl+K / Cmd+K) ---
  const buildCommandPaletteItems = (): CommandPaletteItem[] => {
    const items: CommandPaletteItem[] = [
      { id: "act-wish", group: "Actions", icon: "🌠", label: "Astral Wishes — Banner Hall", hint: "W", keywords: "gacha banner summon couture wings mounts pets diary", run: () => void wishCtrl.open() },
      { id: "act-photo", group: "Actions", icon: "📸", label: "Celestial Camera Photo Mode", hint: "F9 / Shift+C", keywords: "screenshot snapshot png", run: () => photoMode.open() },
      { id: "act-atelier", group: "Actions", icon: "🛍️", label: "Celestial Atelier", hint: "M", keywords: "boutique outfits shop fashion", run: () => hud.toggleWindow("win-shop") },
      { id: "act-bag", group: "Actions", icon: "🎒", label: "Wardrobe & Item Bag", hint: "I", keywords: "gear costume equip", run: () => hud.toggleWindow("win-bag") },
      { id: "act-rooms", group: "Actions", icon: "🎭", label: "Story & Roleplay Rooms", hint: "T", keywords: "social chat dice", run: () => hud.toggleWindow("win-sparring") },
      { id: "act-pets", group: "Actions", icon: "🐾", label: "Pets & Riding Mounts", hint: "U · V", keywords: "companions ride", run: () => hud.toggleWindow("win-companions") },
      { id: "act-map", group: "Actions", icon: "🗺️", label: "World Travel Atlas", hint: "N", keywords: "teleport warp", run: () => hud.toggleWindow("win-worlds") },
      { id: "act-dungeons", group: "Actions", icon: "⚔️", label: "Elrios Dungeons & Queue", hint: "F", keywords: "dungeon boss pve mob queue", run: () => hud.toggleWindow("win-dungeons") },
      { id: "act-guild", group: "Actions", icon: "🏰", label: "Celestial Vanguard Guild", hint: "G", keywords: "sanctuary hall", run: () => hud.toggleWindow("win-guild") },
    ];
    for (const [slug, info] of Object.entries(WORLD_DISPLAY_IDENTITY)) {
      items.push({
        id: `realm-${slug}`,
        group: "Realms",
        icon: "✦",
        label: info.displayName,
        hint: info.regionKicker,
        keywords: `${slug} ${info.tagline}`,
        run: () => {
          void lazyAssets.ensure("worlds_manifest").then(() => {
            const w = worldMapRef?.state.getWorldBySlug(slug);
            if (w) void travelToWorldEntry(w);
          });
        },
      });
    }
    for (const c of ATMOSPHERE_CHOICES) {
      const label = c === "auto" ? "Sky: Auto (Biome Default)" : `Sky: ${ATMOSPHERE_PRESETS[c].label}`;
      items.push({
        id: `sky-${c}`,
        group: "Atmosphere",
        icon: c === "auto" ? "✦" : ATMOSPHERE_PRESETS[c].icon,
        label,
        hint: "Time of Day",
        keywords: "lighting sky dome mood",
        run: () => {
          renderer.atmosphere.setTimeChoice(c);
          renderAtmoPopover();
        },
      });
    }
    for (const w of WEATHER_CHOICES) {
      const label = w === "auto" ? "Weather: Auto (Biome Default)" : `Weather: ${WEATHER_SPECS[w].label}`;
      items.push({
        id: `wx-${w}`,
        group: "Atmosphere",
        icon: w === "auto" ? "✦" : WEATHER_SPECS[w].icon,
        label,
        hint: "Particles",
        keywords: "rain snow blossom embers mist",
        run: () => {
          renderer.atmosphere.setWeatherChoice(w);
          renderAtmoPopover();
        },
      });
    }
    return items;
  };
  const cmdPalette = new CommandPaletteController(
    document.getElementById("el-cmd-palette"),
    buildCommandPaletteItems,
    () => uiSfx.play("click")
  );
  cmdPaletteRef = cmdPalette;
  document.getElementById("mob-btn-cmd")?.addEventListener("click", () => {
    if (isDungeonLocked()) return;
    uiSfx.play("open");
    cmdPalette.toggle();
  });
  input.onUnboundSkillKey = (idx) => {
    const keys = ["A", "S", "D", "C", "Q", "W", "E", "R"];
    hud.appendChat(
      `[SKILL] Slot [${keys[idx]}] has no recovered original-client skill — activation blocked (zero fallback).`,
      "system"
    );
  };

  let activeEpicBrain: EpicNpcBrain | null = null;
  let sparringEpicPose: EpicNpcPose | null = null;
  let playerHitstunSecs = 0;
  let arenaHitstopSecs = 0;
  let lastEpicHpUiSync = 0;
  const damageOverlay = new CombatDamageOverlay(0.01);
  const mmTitleEl = document.getElementById("el-mm-title-text");
  const mobMapNameEl = document.getElementById("mob-map-name");

  function syncPlayerArenaHpBar(hp: number, maxHp: number): void {
    hud.setPlayerHp(hp, maxHp);
  }

  function setStageHeaderLabels(fullName: string, shortName: string, zoneSlug?: string): void {
    const info = zoneSlug ? getWorldDisplayIdentity(zoneSlug) : undefined;
    const displayFull = info?.displayName ?? fullName;
    const mmRegionEl = document.getElementById("el-mm-region");
    if (mmRegionEl) mmRegionEl.textContent = info?.regionKicker ?? "ASTRALYN";
    if (mmTitleEl) mmTitleEl.textContent = displayFull;
    if (mobMapNameEl) mobMapNameEl.textContent = info?.displayName ?? shortName;
    const zbKicker = document.getElementById("el-zb-kicker");
    const zbTitle = document.getElementById("el-zb-title");
    const zbTagline = document.getElementById("el-zb-tagline");
    if (info && zbKicker) zbKicker.textContent = info.regionKicker;
    if (zbTitle) zbTitle.textContent = displayFull;
    if (info && zbTagline) zbTagline.textContent = info.tagline;
    if (zoneSlug) {
      const disc = economyLedger.recordRealmDiscovery(zoneSlug);
      economyLedger.recordCommissionActivity("visit_realm");
      if (disc.isNew) {
        hud.appendChat(
          `[ASTRALS] First visit to ${displayFull} — earned +${disc.astralsAwarded} ✦ Astrals!`,
          "system"
        );
      }
    }
  }

  // Register heavy world/FX/UI assets on LazyAssetManager (zero boot blocking!)
  lazyAssets.register(
    "world_ruben",
    async () => {
      // Self-heal if initial boot manifest hit a transient failure before Ruben Village was requested
      if (!activeManifest.artifacts.ruben_village.path || !activeManifest.artifacts.ruben_village_linemap.path) {
        const refreshed = await loadVerifiedManifest(stagingAssetBase);
        if (refreshed.artifacts.ruben_village.path && refreshed.artifacts.ruben_village_linemap.path) {
          activeManifest = refreshed;
        }
      }
      if (!activeManifest.artifacts.ruben_village.path || !activeManifest.artifacts.ruben_village_linemap.path) {
        const lm = createFallbackRubenLineMap();
        renderer.buildLineMapOverlay(lm.segments);
        rubenWorldMeshes = 0;
        rubenLinemap = lm;
        if (!pose) {
          activeStageWorldId = lm.world_id;
          activeStageLineMap = lm.segments;
          activeStageSpawn = [...lm.spawn];
          pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
        }
        return { worldMeshes: 0, linemap: lm };
      }
      const [worldBuf, linemapBuf] = await Promise.all([
        fetchVerifiedArtifact(activeManifest.artifacts.ruben_village, stagingAssetBase),
        fetchVerifiedArtifact(activeManifest.artifacts.ruben_village_linemap, stagingAssetBase),
      ]);
      const lm = JSON.parse(new TextDecoder().decode(linemapBuf)) as LineMapData;
      const worldMeshes = await renderer.loadWorldGlb(worldBuf);
      renderer.buildLineMapOverlay(lm.segments);
      rubenWorldMeshes = worldMeshes;
      rubenLinemap = lm;
      if (!pose) {
        activeStageWorldId = lm.world_id;
        activeStageLineMap = lm.segments;
        activeStageSpawn = [...lm.spawn];
        pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
      }
      return { worldMeshes, linemap: lm };
    },
    "Ruben Village 3D Stage"
  );

  lazyAssets.register(
    "fx_catalog",
    async () => {
      const fxm = await renderer.loadSkillEffects(stagingAssetBase, null);
      loadedFxManifest = fxm;
      return fxm;
    },
    "3D Skill FX Catalog"
  );

  lazyAssets.register(
    "skill_tree",
    async () => {
      const stManifest = await skillTree.load(
        stagingAssetBase,
        activeCharacterProfile?.id ?? initialProfile.id,
        activeSecondClassId
      );
      classFactory.loadManifests(stManifest, lobbyManifest, stagingAssetBase);
      applyLiveEquippedSlots(skillTree.getActiveEquipSnapshot());
      return stManifest;
    },
    "Skill Tree Manifest"
  );

  lazyAssets.register(
    "cash_shop",
    async () => cashShop.ensureLoaded(stagingAssetBase),
    "Cash Shop & Fashion Index"
  );

  lazyAssets.register(
    "town_npcs_manifest",
    async () => renderer.townNpcs.ensureManifest(),
    "3D Town NPCs & Greetings Manifest"
  );

  // Schedule lightweight world prerequisites in browser idle slices while user is in Lobby
  // (Heavy Cash Shop 5.5MB, Gear Manifest 1.67MB & PvP stay strictly on-demand; FX/Skills skipped while disabled!)
  if (INITIAL_RELEASE_POLICY.combatActionsEnabled) {
    lazyAssets.scheduleIdlePrefetch("fx_catalog", 10);
    lazyAssets.scheduleIdlePrefetch("skill_tree", 20);
  }
  lazyAssets.scheduleIdlePrefetch("town_npcs_manifest", 25);
  lazyAssets.scheduleIdlePrefetch("world_ruben", 30);

  const bootMs = Math.round(performance.now() - bootStart);

  bootBadge.textContent = "READY";
  bootBadge.className = "el-status-pill ok";
  hud.appendChat(`[BOOT] HEAV3NS ready in ${bootMs} ms`, "system");

  const onlineSync = new OnlineSyncBridge(onlineService, {
    collectPatch: () => {
      const csPrefs = cashShop.exportCloudPreferences();
      return {
        selected_unit_uid: onlineService.account?.user_uid,
        selected_client_uid: lobby.state?.selectedUid || undefined,
        inventory_json: inventory.state.exportCloudSnapshot() as unknown as Record<string, unknown>,
        ...(csPrefs ? { cashshop_json: csPrefs } : {}),
        economy_json: {
          ...economyLedger.exportCloudSnapshot(),
          gacha: wishCtrl.engine.exportCloudSnapshot(),
        },
        companions_json: companionState.exportCloudSnapshot(),
        worlds_favorites: [activeOnlineWorldSlug],
      };
    },
    onHydrateProfile: (profile) => {
      hydratingCloudProfile = true;
      try {
        cashShop.hydrateCloudProfile(profile.kching_balance, profile.cashshop_json);
        inventory.hydrateFromCloud(profile.inventory_json);
        companionState.hydrateFromCloudSnapshot(profile.companions_json);
        const ecoJson =
          profile.economy_json && typeof profile.economy_json === "object"
            ? (profile.economy_json as Record<string, unknown>)
            : null;
        if (ecoJson) {
          economyLedger.hydrateFromCloudSnapshot(ecoJson);
          const gachaSnap =
            ecoJson.gacha && typeof ecoJson.gacha === "object"
              ? (ecoJson.gacha as Record<string, unknown>)
              : null;
          if (gachaSnap) {
            wishCtrl.engine.hydrateFromCloudSnapshot(gachaSnap);
          }
        }
        wishCtrlRef?.render();
      } finally {
        hydratingCloudProfile = false;
      }
      hud.appendChat(
        `[CLOUD] Synced profile rev ${profile.revision} (K-Ching=${profile.kching_balance.toLocaleString()}, Roster=${profile.characters.length}/16).`,
        "system"
      );
    },
    onRemoteChat: (sender, message, worldSlug) => {
      if (!worldClient.connected) {
        const prefix = worldSlug && worldSlug !== activeOnlineWorldSlug ? `[${worldSlug}] ` : "";
        hud.appendChat(`${prefix}[${sender}]: ${message}`, "normal", { isSelf: false });
      }
    },
    onSessionInvalidated: (reason) => {
      worldClient.disconnect();
      renderer.remotePlayers.clearAll();
      hud.clearChat();
      syncOnlineStatusUi(onlineService.serverReachable ? "online" : "offline");
      titleAuthModalRef?.setSessionState(null, null, onlineService.serverReachable);
      titleAuthModalRef?.showSessionExpiredBanner(reason);
      titleMenu.setAuthState("required", null);
      hud.appendChat(`[SECURITY] Session ended (${reason}) — please sign in again.`, "system");
    },
    onStatusLog: (line) => hud.appendChat(line, "system"),
  });

  const buildWorldHello = () => {
    const sel = lobby.state?.getSelectedCharacter();
    const g = guildRef?.state.guild;
    return {
      token: onlineService.getToken() || undefined,
      nickname: resolveOnlineDisplayName(sel?.nickname),
      hero_id: sel?.characterId ?? activeCharacterProfile?.id ?? "elsword",
      second_class_id: sel?.secondClassId ?? "",
      unit_uid: onlineService.account?.user_uid ?? 0,
      level: sel?.level ?? 65,
      guild_name: g?.name ?? null,
      guild_emblem: g?.emblem ?? null,
      pos: (pose?.pos ? [...pose.pos] : [...activeStageSpawn]) as [number, number, number],
      is_right: pose?.is_right ?? true,
      mount_id: companionState.getSelectedMount()?.id ?? null,
      pet_id: companionState.getActivePet()?.id ?? null,
    };
  };
  buildWorldHelloRef = buildWorldHello;

  renderer.remotePlayers.setOnSelectPeer((avatar) => {
    hud.prefillWhisper(avatar.nickname);
  });

  const worldClient = new WorldInstanceClient({
    onSnapshot: ({ realmId, worldSlug, channelId, generationEpoch, onlineCount, remotePlayers }) => {
      renderer.remotePlayers.syncSnapshot(remotePlayers);
      const display = getWorldDisplayName(worldSlug, worldSlug);
      hud.appendChat(
        `[WORLD] Joined ${display} [${realmId}/${channelId} · ep.${generationEpoch}] — ${onlineCount} player${onlineCount === 1 ? "" : "s"} online.`,
        "system"
      );
    },
    onPlayerJoin: (avatar) => {
      renderer.remotePlayers.upsertPlayer(avatar);
      hud.appendChat(`[${avatar.nickname}]: ${avatar.nickname} joined`, "presence", {
        isSelf: false,
      });
    },
    onPlayerLeave: (peerId, nickname) => {
      renderer.remotePlayers.removePlayer(peerId);
      if (nickname) {
        hud.appendChat(`[${nickname}]: ${nickname} left`, "presence", { isSelf: false });
      }
    },
    onPlayerMove: (delta) => {
      if (!renderer.remotePlayers.hasPlayer(delta.peer_id)) {
        const known = worldClient.getRemotePlayers().find((p) => p.peer_id === delta.peer_id);
        if (known) {
          renderer.remotePlayers.upsertPlayer(known);
        }
      }
      renderer.remotePlayers.applyMovement(delta);
    },
    onPlayerAppearance: (avatar) => {
      renderer.remotePlayers.upsertPlayer(avatar);
    },
    onWorldChat: (msg) => {
      if (!msg.is_self) {
        renderer.remotePlayers.showChatBubble(msg.peer_id, msg.message);
        hud.appendChat(`[${msg.sender_nick}]: ${msg.message}`, "normal", {
          isSelf: false,
          replyTo: msg.sender_nick,
        });
      }
    },
    onWorldWhisper: (msg) => {
      if (msg.is_self) {
        const target = worldClient.getRemotePlayers().find((p) => p.peer_id === msg.to_peer_id);
        const targetLabel = target?.nickname ?? "player";
        hud.appendChat(`[To ${targetLabel}]: ${msg.message}`, "whisper", {
          isSelf: true,
          replyTo: targetLabel,
        });
      } else {
        hud.appendChat(`[From ${msg.from_nick}]: ${msg.message}`, "whisper", {
          isSelf: false,
          replyTo: msg.from_nick,
        });
      }
    },
    onStreamGap: (gap) => {
      hud.appendChat(`[SYNC] Resynchronized town stream (${gap.reason}).`, "system");
    },
    onConnectionChange: (isConnected) => {
      if (isConnected) {
        const hideSocialEntities =
          inLobby ||
          document.body.classList.contains("boutique-open") ||
          document.body.classList.contains("pvp-active") ||
          isDungeonLocked();
        renderer.remotePlayers.setVisible(!hideSocialEntities);
      }
    },
    onSessionTerminated: (reason) => {
      renderer.remotePlayers.clearAll();
      onlineService.handleExternalRevocation(reason);
      onlineSync.stopLiveStreams();
    },
  });
  worldClient.setHelloProvider(() => buildWorldHello());

  onlineServiceRef = onlineService;
  onlineSyncRef = onlineSync;
  worldClientRef = worldClient;

  // Dual-Store Native IAP Billing Bridge (StoreKit 2 + Google Play Billing v7) & Treasury Modal
  const billingBridge = new PlatformBillingBridge(onlineService);
  billingBridgeRef = billingBridge;
  const topUpModal = new TopUpModalController(
    document.getElementById("el-topup-modal"),
    onlineService,
    billingBridge,
    {
      onBalanceUpdated: ({ kchingBalance, astrals }) => {
        hydratingCloudProfile = true;
        try {
          if (typeof kchingBalance === "number") {
            cashShop.setWalletBalance(kchingBalance);
          }
          if (typeof astrals === "number") {
            economyLedger.setAstrals(astrals);
            wishCtrlRef?.render();
          }
        } finally {
          hydratingCloudProfile = false;
        }
        void triggerNativeHaptic("medium");
      },
      onRequireSignIn: () => {
        topUpModal.close();
        titleAuthModalRef?.open({ mode: "signin", enterOnSuccess: false });
      },
      onOpenWish: () => {
        if (wishCtrlRef && !wishCtrlRef.isOpen()) {
          void wishCtrlRef.toggle();
        }
      },
      onClickSfx: () => uiSfx.play("click"),
      onLog: (line) => hud.appendChat(line, "system"),
    }
  );
  topUpModalRef = topUpModal;

  void billingBridge.attachTransactionUpdatesListener((res) => {
    if (res.ok && typeof res.kching_balance === "number") {
      cashShop.setWalletBalance(res.kching_balance);
      void triggerNativeHaptic("medium");
      hud.appendChat(
        `[STORE] Reconciled pending store transaction (+${(res.total_kching_granted ?? 0).toLocaleString()} K-Ching).`,
        "system"
      );
    }
  });

  bindNativeAppLifecycle({
    onForeground: () => {
      if (worldClient.connected) {
        worldClient.requestSyncSnapshot();
      }
      if (onlineService.isAuthenticated()) {
        void onlineService.getIapCatalog().then((cat) => {
          if (cat) {
            hydratingCloudProfile = true;
            try {
              cashShop.setWalletBalance(cat.wallet.kching_balance);
              economyLedger.setAstrals(cat.wallet.astrals);
            } finally {
              hydratingCloudProfile = false;
            }
          }
        });
      }
    },
  });
  economyLedger.onChange(() => {
    if (!hydratingCloudProfile) {
      onlineSync.scheduleProfileSync();
    }
  });
  wishCtrl.engine.onChange(() => {
    if (!hydratingCloudProfile) {
      onlineSync.scheduleProfileSync();
    }
  });
  companionState.onChange(() => {
    if (!hydratingCloudProfile) {
      onlineSync.scheduleProfileSync();
    }
    if (worldClient.connected) {
      worldClient.sendAppearance({
        mount_id: companionState.getSelectedMount()?.id ?? null,
        pet_id: companionState.getActivePet()?.id ?? null,
      });
    }
  });
  void earlyAuthProbePromise.then(() => onlineSync.initializeAutoConnect()).then((restored) => {
    if (restored && onlineService.account) {
      titleAuthModal.setSessionState(
        onlineService.account,
        onlineService.profile?.revision ?? null,
        true
      );
      syncOnlineStatusUi("online");
      titleMenu.setAuthState("authenticated", onlineService.account.username);
      if (!onTitleScreen && !inLobby && !worldClient.connected && !worldClient.isConnecting()) {
        worldClient.connect(activeOnlineWorldSlug, buildWorldHello());
      }
    } else if (onlineService.serverReachable) {
      titleAuthModal.setSessionState(null, null, true);
      syncOnlineStatusUi("online");
      titleMenu.setAuthState("required", null);
    } else {
      titleAuthModal.setSessionState(null, null, false);
      syncOnlineStatusUi("offline");
      titleMenu.setAuthState("required", null);
    }
  });

  // Official Season 2 PvP Queue & 13-Stage Arena Controller (P)
  const pvpArena = new PvpArenaController(
    $<HTMLDivElement>("pvp-mount"),
    $<HTMLDivElement>("pvp-overlays"),
    {
      async onEnterArenaStage(stage, stageLineMap, match) {
        // Immediately lock PvP competitive FOV & hide non-PvP field zoom UI before loading stage
        syncSparringStageMode(false);
        document.body.classList.add("pvp-active");
        posePicker.close();
        renderer.setPvpCombatMode(true);
        companionState.setPvpLocked(true);
        petEmotePopoverRef?.close();
        const spawnMarkers = [
          ...stageLineMap.red_spawns.map((s) => ({ pos: s.pos, team: "red" as const })),
          ...stageLineMap.blue_spawns.map((s) => ({ pos: s.pos, team: "blue" as const })),
        ];
        await renderer.switchWorldStage(
          stage.slug,
          `${stagingAssetBase}/${stage.glb_path}`,
          stageLineMap.segments,
          {
            atmosphere: {
              skyColor: stage.atmosphere.sky_color,
              fogColor: stage.atmosphere.fog_color,
              fogNear: stage.atmosphere.fog_near,
              fogFar: stage.atmosphere.fog_far,
            },
            spawnMarkers,
          }
        );
        activeStageWorldId = stageLineMap.world_id;
        activeStageLineMap = stageLineMap.segments;
        activeStageSpawn = [...stageLineMap.spawn];
        activeStageLandHeight = stageLineMap.land_height;
        pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
        setStageHeaderLabels(stage.name, stage.name.split(" ")[0] ?? "Arena");

        // Spawn Official Epic PvP Hero NPC on Solo Queue / Arena Match at Blue Team spawn!
        posePicker.close();
        renderer.setPvpCombatMode(true);
        companionState.setPvpLocked(true);
        petEmotePopoverRef?.close();
        npcDialogRef?.closeDialog(false);
        activeEpicBrain = null;
        playerHitstunSecs = 0;
        arenaHitstopSecs = 0;
        core.resetHitReaction();
        renderer.setPlayerHitstun(null, -1);
        renderer.epicNpc.despawn();
        const stats = inventory.state.computeStats();
        syncPlayerArenaHpBar(stats.maxHp, stats.maxHp);

        if (match.epicNpc) {
          const blueSpawn = stageLineMap.blue_spawns[0]?.pos ?? [
            stageLineMap.spawn[0] + 650,
            stageLineMap.spawn[1],
            stageLineMap.spawn[2],
          ];
          const brain = new EpicNpcBrain({
            spec: match.epicNpc,
            segments: stageLineMap.segments,
            spawnPos: [blueSpawn[0], blueSpawn[1], blueSpawn[2]],
            landHeight: stageLineMap.land_height,
            winKills: match.winKills,
            playerMaxHp: stats.maxHp,
          });
          await renderer.epicNpc.spawn(match.epicNpc, stagingAssetBase);
          activeEpicBrain = brain;
          const initialNpcPose = brain.getPose();
          renderer.epicNpc.update(initialNpcPose, 0.016);
          pvpArena.syncEpicNpcClash(initialNpcPose, 0, 0, null);
          hud.appendChat(
            `[EPIC NPC] Lv.${match.epicNpc.level} ${match.epicNpc.name} (${match.epicNpc.title} · ${match.epicNpc.class_title} · Rank ${match.epicNpc.rank_code.toUpperCase()}) spawned on Blue Team!`,
            "combat"
          );
        }
      },
      async onReturnToVillage() {
        activeEpicBrain = null;
        playerHitstunSecs = 0;
        arenaHitstopSecs = 0;
        core.resetHitReaction();
        renderer.setPlayerHitstun(null, -1);
        renderer.epicNpc.despawn();
        renderer.updateCombatDebugBoxes(null);
        damageOverlay.clear();
        const stats = inventory.state.computeStats();
        syncPlayerArenaHpBar(stats.maxHp, stats.maxHp);
        const worldData =
          rubenLinemap !== null
            ? { linemap: rubenLinemap }
            : await lazyAssets.ensure<{ worldMeshes: number; linemap: LineMapData }>("world_ruben");
        const lm = worldData.linemap;
        await renderer.switchWorldStage(
          "ruben_village",
          `${stagingAssetBase}/${activeManifest.artifacts.ruben_village.path}`,
          lm.segments,
          {
            atmosphere: {
              skyColor: "#9be2e8",
              fogColor: "#c1f2e6",
              fogNear: 58.0,
              fogFar: 265.0,
            },
          }
        );
        document.body.classList.remove("pvp-active");
        renderer.setPvpCombatMode(false);
        companionState.setPvpLocked(false);
        activeStageWorldId = lm.world_id;
        activeStageLineMap = lm.segments;
        activeStageSpawn = [...lm.spawn];
        activeStageLandHeight = -400;
        pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
        setStageHeaderLabels("Sylphwood Haven", "Sylphwood", "ruben_village");
        hud.setMinimapWorld(488, 5644, `${stagingAssetBase}/ui/minimap_ruben.png`, "Sylphwood Haven");
        worldMapRef?.setActiveSlug("ruben_village");
        activeOnlineWorldSlug = "ruben_village";
        initialWorldPortalsSlug = "";
        worldBgm.playForZone("ruben_village");
        setAmbienceZone("ruben_village");
        if (worldClient.connected || worldClient.isConnecting()) {
          worldClient.transferWorld("ruben_village", activeStageSpawn);
        } else if (onlineService.isAuthenticated()) {
          worldClient.connect("ruben_village", {
            ...buildWorldHello(),
            pos: [...activeStageSpawn],
          });
        }
        void initInitialWorldPortals?.("ruben_village", lm);
      },
      onOpenLobby() {
        void returnToLobbyBuffered();
      },
      onOpenWindow() {
        if (!inLobby) hud.toggleWindow("win-pvp");
      },
      onCloseWindow() {
        hud.closeWindows();
      },
      onLog(msg) {
        hud.appendChat(msg, "system");
      },
      getOnlineSession() {
        if (!onlineService.account) return null;
        return { username: onlineService.account.username, unitUid: onlineService.account.user_uid };
      },
    },
    stagingAssetBase
  );
  pvpArenaRef = pvpArena;
  lazyAssets.register(
    "pvp_arena",
    async () => pvpArena.ensureLoaded(),
    "PvP Arena & Epic NPC Manifest"
  );

  // Restored Singular-Difficulty Elsword Dungeons: Factory Pattern, 3-Tier Lazy Loader,
  // Spatial World Map, Full Combat HUD + Auto-Rotating Skills & Anti-Targeting Readiness Gate (F)
  const dungeonFactory = createDefaultDungeonFactory();
  const dungeonLazyLoader = new DungeonLazyAssetLoader(stagingAssetBase);
  const getDungeonPrefetchHooks = (): DungeonPrefetchHooks => ({
    prefetchWorldGlb: (worldKey, glbUrl) => renderer.prefetchWorldGlb(worldKey, glbUrl),
    prefetchMobGlbs: (glbPaths) => renderer.dungeonMobs.prefetchMobGlbs(glbPaths),
  });

  const hydrateDungeonCombatDeck = async (): Promise<void> => {
    await Promise.all([
      lazyAssets.ensure("skill_tree"),
      lazyAssets.ensure("fx_catalog"),
    ]);
    if (activeCharacterProfile) {
      await renderer.preloadHeroSkillEffects(activeCharacterProfile.id);
      if (skillTree.isLoaded()) {
        // ALWAYS sync the currently active hero & 2nd-job class into SkillTree so dynamic skills
        // never stay stale from a previous character or town fallback!
        const freshSlots = skillTree.setActiveClass(activeCharacterProfile.id, activeSecondClassId);
        if (freshSlots.length === 8) {
          applyLiveEquippedSlots(freshSlots);
        }
      } else if (activeEquippedSlots.length === 8) {
        applyLiveEquippedSlots(activeEquippedSlots);
      }
    }
    syncActiveHeroCombatPolicy();
    touchControls.syncLayoutMode();
    if (pose && activeEquippedSlots.length === 8) {
      dynamicSkillRotator.syncPose(pose, 0);
      touchControls.updateDynamicSkills(dynamicSkillRotator.getSnapshots());
    }
  };

  const playDungeonStageBgm = (
    rt: DungeonRuntimeController,
    stageIdx: number,
    bgmRel?: string | null,
    isBossStage = false
  ): void => {
    const rel = bgmRel || rt.dungeon.bgm_tracks?.[0] || null;
    if (!rel) return;
    const title = isBossStage ? `${rt.dungeon.name} — Boss` : rt.dungeon.name;
    worldBgm.playCustomTrack(`${stagingAssetBase}/${rel}`, title, `dungeon:${rt.dungeon.slug}:${stageIdx}`, {
      gainTrim: isBossStage ? 0.96 : 0.88,
      fadeMs: 1100,
    });
  };

  const loadDungeonStageWorld = async (
    rt: DungeonRuntimeController,
    stageIdx: number,
    subStageIdx: number
  ): Promise<void> => {
    dungeonWorldSwapInFlight = true;
    rt.beginStageTransition();
    // Synchronously purge previous stage's mobs, curtains, portals, projectiles, and drops!
    renderer.dungeonMobs.clearAll();
    const hooks = getDungeonPrefetchHooks();
    const targetSt =
      rt.dungeon.stages.find((s) => s.stage_idx === stageIdx) ?? rt.dungeon.stages[0];
    const isBossStage = Boolean(
      targetSt?.sub_stages.some((sub) => sub.npcs.some((n) => n.boss_gauge || n.show_boss_name))
    );
    let stageBossNpcId: number | null = null;
    try {
      await pageTransitions.runBuffered(
        {
          kicker: rt.dungeon.name.toUpperCase(),
          title: `Stage ${stageIdx + 1} / ${rt.dungeon.stages.length}`,
          lore: isBossStage ? `Boss Chamber — ${rt.dungeon.boss_name}` : undefined,
          postcardUrl: getPostcardForZone("ruben_village"),
          fadeInMs: 180,
          minHoldMs: 200,
        },
        async () => {
          const [bundle] = await Promise.all([
            dungeonLazyLoader.loadStageBundle(rt.dungeon, stageIdx, hooks),
            dungeonAudio.ensureLoaded(),
          ]);
          const st = bundle.stage;
          if (!st?.world) return;
          playDungeonStageBgm(rt, stageIdx, st.world.bgm_path, isBossStage);
          // Download & parse World GLB + unique Stage Mob Prototypes IN PARALLEL for maximum speed!
          await Promise.all([
            renderer.switchWorldStage(
              `dungeon_w_${st.world_id}`,
              `${stagingAssetBase}/${st.world.glb_path}`,
              bundle.linemap.segments,
              {
                isArena: true,
                atmosphere: {
                  skyColor: st.world.atmosphere.sky_color,
                  fogColor: st.world.atmosphere.fog_color,
                  fogNear: st.world.atmosphere.fog_near,
                  fogFar: st.world.atmosphere.fog_far,
                },
              }
            ),
            renderer.dungeonMobs.prefetchMobGlbs(bundle.uniqueMobGlbPaths, true),
          ]);
          const entered = rt.enterStage(stageIdx, subStageIdx, bundle.linemap);
          stageBossNpcId =
            entered.mobs.find((m) => m.isBoss || m.isSubBoss)?.npcId ?? null;
          dungeonAudio.prewarmHitAndMobSfx(entered.mobs.map((m) => m.npcId));
          activeStageWorldId = bundle.linemap.world_id;
          activeStageLineMap = bundle.linemap.segments;
          activeStageSpawn = [...entered.spawnPos];
          activeStageLandHeight = bundle.linemap.land_height - 400;
          pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
          core.resetHitReaction();
          // Snap 2.5D camera cleanly to the new stage's exact spawn & rail normal on Frame 0!
          renderer.snapCameraToNextFrame();
          await renderer.dungeonMobs.syncSubStageMobs(entered.mobs, bundle.mobsManifest.mobs);
          syncPlayerArenaHpBar(rt.playerHp, rt.playerMaxHp);
          hud.update(pose, 0);
          if (activeEquippedSlots.length === 8) {
            dynamicSkillRotator.syncPose(pose, 0);
            touchControls.updateDynamicSkills(dynamicSkillRotator.getSnapshots());
          }
          setStageHeaderLabels(rt.dungeon.name, `Stage ${stageIdx + 1}/${rt.dungeon.stages.length}`);
        }
      );
    } finally {
      dungeonWorldSwapInFlight = false;
    }
    // ONLY unlock mob targeting after world + linemap + 3D mob rigs & curtain are 100% ready!
    if (activeDungeonRuntime === rt) {
      rt.markStageAssetsReady();
      if (stageBossNpcId !== null) {
        dungeonAudio.playMobIntro(stageBossNpcId);
      }
      void dungeonLazyLoader.prefetchNextStage(rt.dungeon, stageIdx, hooks);
    }
  };

  const dungeonCtrl = new DungeonController(
    $<HTMLDivElement>("dungeons-mount"),
    $<HTMLDivElement>("dungeon-overlays"),
    {
      async onEnterDungeon(entry) {
        const profile = dungeonFactory.resolveProfile(entry);
        const hooks = getDungeonPrefetchHooks();
        let createdRt: DungeonRuntimeController | null = null;
        let firstStageIdx = 0;
        let firstStageBossNpcId: number | null = null;

        try {
          await pageTransitions.runBuffered(
            {
              kicker: `${profile.entranceSubtitle.toUpperCase()} · LV.${entry.min_level}–${entry.max_level}`,
              title: entry.name,
              lore: `Boss: ${entry.boss_name} · ${entry.summary}`,
              postcardUrl: getPostcardForZone("ruben_village"),
              fadeInMs: 280,
              minHoldMs: 520,
            },
            async () => {
              syncSparringStageMode(false);
              activeEpicBrain = null;
              renderer.epicNpc.despawn();
              renderer.townNpcs.clear();
              renderer.setWorldPortals([]);
              activeWorldPortals = [];
              npcDialogRef?.closeDialog(false);
              posePicker.close();
              petEmotePopoverRef?.close();
              wishCtrlRef?.close();
              photoModeRef?.close();
              cmdPaletteRef?.close();
              const atmoPop = document.getElementById("el-atmo-popover");
              if (atmoPop) atmoPop.hidden = true;
              hud.setAllWindowsLocked(true);
              document.body.classList.add("dungeon-active");

              // Load dungeon def + mobs manifest + authentic SFX manifest + skill tree + FX catalog in parallel!
              const [def, mobsManifest] = await Promise.all([
                dungeonLazyLoader.ensureDungeonDef(entry),
                dungeonLazyLoader.ensureMobsManifest(),
                dungeonAudio.ensureLoaded(),
                lazyAssets.ensure("skill_tree"),
                lazyAssets.ensure("fx_catalog"),
              ]);

              const stats = inventory.state.computeStats();
              const built = dungeonFactory.createRuntime(def, mobsManifest.mobs, {
                playerMaxHp: stats.maxHp,
                playerAtk: Math.max(1200, stats.physAtk, stats.magAtk),
              });
              const rt = built.runtime;
              // Explicitly keep readiness = "loading_assets" while Stage 0 streams
              rt.beginAssetLoading();
              createdRt = rt;
              activeDungeonRuntime = rt;

              await hydrateDungeonCombatDeck();
              syncPlayerArenaHpBar(rt.playerHp, rt.playerMaxHp);

              const st0 = def.stages[0];
              firstStageIdx = st0?.stage_idx ?? 0;
              const firstSubIdx = st0?.sub_stages[0]?.sub_stage_idx ?? 0;
              const isStage0Boss = Boolean(
                st0?.sub_stages.some((sub) => sub.npcs.some((n) => n.boss_gauge || n.show_boss_name))
              );
              const bundle = await dungeonLazyLoader.loadStageBundle(def, firstStageIdx, hooks);
              playDungeonStageBgm(rt, firstStageIdx, bundle.stage?.world?.bgm_path, isStage0Boss);
              // Parallelize Stage 0 World GLB + all unique Stage 0 Mob GLB prototype parses!
              const stageTasks: Array<Promise<unknown>> = [
                renderer.dungeonMobs.prefetchMobGlbs(bundle.uniqueMobGlbPaths, true),
              ];
              if (bundle.stage?.world) {
                stageTasks.push(
                  renderer.switchWorldStage(
                    `dungeon_w_${bundle.stage.world_id}`,
                    `${stagingAssetBase}/${bundle.stage.world.glb_path}`,
                    bundle.linemap.segments,
                    {
                      isArena: true,
                      atmosphere: {
                        skyColor: bundle.stage.world.atmosphere.sky_color,
                        fogColor: bundle.stage.world.atmosphere.fog_color,
                        fogNear: bundle.stage.world.atmosphere.fog_near,
                        fogFar: bundle.stage.world.atmosphere.fog_far,
                      },
                    }
                  )
                );
              }
              await Promise.all(stageTasks);

              const entered = rt.enterStage(firstStageIdx, firstSubIdx, bundle.linemap);
              firstStageBossNpcId =
                entered.mobs.find((m) => m.isBoss || m.isSubBoss)?.npcId ?? null;
              dungeonAudio.prewarmHitAndMobSfx(entered.mobs.map((m) => m.npcId));
              renderer.dungeonMobs.clearAll();
              activeStageWorldId = bundle.linemap.world_id;
              activeStageLineMap = bundle.linemap.segments;
              activeStageSpawn = [...entered.spawnPos];
              activeStageLandHeight = bundle.linemap.land_height - 400;
              pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
              core.resetHitReaction();
              renderer.snapCameraToNextFrame();
              await renderer.dungeonMobs.syncSubStageMobs(entered.mobs, mobsManifest.mobs);
              hud.update(pose, 0);
              syncPlayerArenaHpBar(rt.playerHp, rt.playerMaxHp);
              if (activeEquippedSlots.length === 8) {
                dynamicSkillRotator.syncPose(pose, 0);
                touchControls.updateDynamicSkills(dynamicSkillRotator.getSnapshots());
              }
              const heroCanFight = resolveCurrentEffectiveCombat();
              dungeonCtrl.setShowcaseHeroWarning(
                heroCanFight
                  ? null
                  : `Showcase Hero (${activeCharacterProfile?.defaultClassTitle ?? "Hero"}) — Switch to Vael, Sylva, Kael, Hana, or Astrid in Lobby for Dungeon Combat & Skills`
              );
              setStageHeaderLabels(entry.name, `Stage 1/${def.stages.length}`);
              hud.appendChat(
                `[DUNGEON] Entered ${entry.name} (${built.plan.profile.handlerId} · Singular Difficulty · ${def.stages.length} Stages · Boss: ${entry.boss_name})`,
                "combat"
              );
            }
          );
        } catch (err) {
          activeDungeonRuntime = null;
          dungeonTransitionInFlight = false;
          dungeonWorldSwapInFlight = false;
          renderer.dungeonMobs.clearAll();
          document.body.classList.remove("dungeon-active");
          hud.setAllWindowsLocked(false);
          syncActiveHeroCombatPolicy();
          touchControls.syncLayoutMode();
          throw err;
        }

        // ONLY after buffered curtain finishes and every Stage 0 asset + skill deck is ready:
        // lift loading barrier -> brief spawn grace -> live combat, and pre-warm Stage 1!
        const liveRt = createdRt as DungeonRuntimeController | null;
        if (liveRt && activeDungeonRuntime === liveRt) {
          liveRt.markStageAssetsReady();
          if (firstStageBossNpcId !== null) {
            dungeonAudio.playMobIntro(firstStageBossNpcId);
          }
          void dungeonLazyLoader.prefetchNextStage(liveRt.dungeon, firstStageIdx, hooks);
        }
      },
      async onLeaveDungeon() {
        activeDungeonRuntime = null;
        dungeonTransitionInFlight = false;
        dungeonWorldSwapInFlight = false;
        renderer.dungeonMobs.clearAll();
        dungeonCtrl.clearLiveRunHud();
        document.body.classList.remove("dungeon-active");
        hud.setAllWindowsLocked(false);
        syncActiveHeroCombatPolicy();
        touchControls.syncLayoutMode();
        await lazyAssets.ensure("worlds_manifest");
        const ret =
          worldMapRef?.state.getWorldBySlug(lastTownSlugBeforeSpecial) ??
          worldMapRef?.state.getWorldBySlug("ruben_village");
        if (ret) {
          await travelToWorldEntry(ret);
        }
      },
      onSelectRewardChest(chestIndex) {
        const chest = activeDungeonRuntime?.selectRewardChest(chestIndex);
        if (chest) {
          uiSfx.play("open");
          hud.appendChat(`[REWARD] Opened Dungeon Cube #${chestIndex + 1}: ${chest.itemName} (+${chest.edBonus.toLocaleString()} ED)!`, "system");
        }
      },
      onToggleHitboxDebug() {
        const next = !renderer.dungeonMobs.isHitboxDebugVisible();
        renderer.dungeonMobs.setHitboxDebugVisible(next);
        return next;
      },
      onCloseWindow(immediate) {
        hud.closeWindows(Boolean(immediate));
      },
      onLog(msg) {
        hud.appendChat(msg, "system");
      },
      getOnlineSession() {
        if (!onlineService.account) return null;
        return { username: onlineService.account.username, unitUid: onlineService.account.user_uid };
      },
      getPrefetchHooks: getDungeonPrefetchHooks,
    },
    {
      assetBase: stagingAssetBase,
      lazyLoader: dungeonLazyLoader,
      factory: dungeonFactory,
    }
  );
  dungeonRef = dungeonCtrl;
  lazyAssets.register(
    "dungeons_manifest",
    async () => dungeonCtrl.ensureLoaded(),
    "49 Restored Singular-Difficulty Dungeons & Spatial World Map"
  );

  // Hotkey: Shift+H toggles 3D KSM Hitbox debug inside Dungeons (F handled cleanly via input.onInteractNpc)
  window.addEventListener("keydown", (e) => {
    if (inLobby) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.code === "KeyH" && e.shiftKey && activeDungeonRuntime && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const next = !renderer.dungeonMobs.isHitboxDebugVisible();
      renderer.dungeonMobs.setHitboxDebugVisible(next);
      hud.appendChat(`[HITBOX] 3D KSM Collision/Attack Spheres: ${next ? "ON" : "OFF"}`, "system");
    }
  });

  // Restored Elsword World Travel, Seamless Warp Portals & Neighbor Prefetching
  const worldLineMapCache = new Map<string, WorldLineMapData>();
  const zoneBannerEl = document.getElementById("el-zone-banner");
  const zbKickerEl = document.getElementById("el-zb-kicker");
  const zbTitleEl = document.getElementById("el-zb-title");
  const portalPromptEl = document.getElementById("el-portal-prompt") as HTMLButtonElement | null;
  const ppDirEl = document.getElementById("el-pp-dir");
  const ppDestEl = document.getElementById("el-pp-dest");
  const ppFillEl = document.getElementById("el-pp-fill");

  let activeWorldPortals: WorldPortalPoint[] = [];
  let activePromptPortal: WorldPortalPoint | null = null;
  let portalCooldownSecs = 0;
  let zoneTransitionSeq = 0;
  let zoneTransitionInFlight = false;
  let zoneBannerTimer: ReturnType<typeof setTimeout> | null = null;
  let zoneBannerDelayTimer: ReturnType<typeof setTimeout> | null = null;

  // Clicking the top-right Minimap canvas opens the World Travel Map (universal MMO shortcut)
  document.querySelector("#el-minimap .el-mm-canvas")?.addEventListener("click", () => {
    if (!inLobby && !activeEpicBrain) {
      hud.toggleWindow("win-worlds");
    }
  });

  const showZoneArrivalBanner = (world: WorldStageEntry, delayMs = 340) => {
    if (!zoneBannerEl) return;
    if (zoneBannerDelayTimer) {
      clearTimeout(zoneBannerDelayTimer);
      zoneBannerDelayTimer = null;
    }
    if (zoneBannerTimer) {
      clearTimeout(zoneBannerTimer);
      zoneBannerTimer = null;
    }
    zoneBannerEl.classList.remove("is-visible");
    const reveal = () => {
      zoneBannerDelayTimer = null;
      const info = getWorldDisplayIdentity(world.slug);
      if (zbKickerEl) zbKickerEl.textContent = info?.regionKicker ?? world.region.toUpperCase();
      if (zbTitleEl) zbTitleEl.textContent = info?.displayName ?? world.name;
      const zbTagEl = document.getElementById("el-zb-tagline");
      if (zbTagEl && info?.tagline) zbTagEl.textContent = info.tagline;
      zoneBannerEl.classList.add("is-visible");
      zoneBannerTimer = setTimeout(() => {
        zoneBannerEl.classList.remove("is-visible");
        zoneBannerTimer = null;
      }, 3100);
    };
    if (delayMs > 0) {
      zoneBannerDelayTimer = setTimeout(reveal, delayMs);
    } else {
      reveal();
    }
  };

  const fetchWorldLineMapCached = async (world: WorldStageEntry): Promise<WorldLineMapData> => {
    const cached = worldLineMapCache.get(world.slug);
    if (cached) return cached;
    const resp = await fetch(`${stagingAssetBase}/${world.linemap_path}`);
    if (!resp.ok) {
      throw new Error(`Failed to fetch LineMap ${world.linemap_path} (${resp.status})`);
    }
    const lm = (await resp.json()) as WorldLineMapData;
    worldLineMapCache.set(world.slug, lm);
    return lm;
  };

  const prefetchAdjacentWorlds = (slug: string) => {
    const manifest = worldMapRef?.getManifest();
    if (!manifest) return;
    const adj = getAdjacentWorldSlugs(slug);
    for (const nextSlug of [adj.west, adj.east]) {
      if (!nextSlug) continue;
      const target = worldMapRef?.state.getWorldBySlug(nextSlug);
      if (!target) continue;
      void fetchWorldLineMapCached(target).catch(() => {});
      void renderer.prefetchWorldGlb(target.slug, `${stagingAssetBase}/${target.glb_path}`);
    }
  };

  // Track last visited town so leaving Guild Hall or Sparring Room returns right where you came from
  let lastTownSlugBeforeSpecial = "ruben_village";

  const syncActiveWorldPortals = (
    slug: string,
    linemap: Pick<WorldLineMapData, "segments" | "spawn">
  ) => {
    if (slug === "guild_hall") {
      const retSlug = lastTownSlugBeforeSpecial || "ruben_village";
      const retName = worldMapRef?.state.getWorldBySlug(retSlug)?.name ?? "Ruben Village";
      activeWorldPortals = [
        {
          side: "west",
          targetSlug: retSlug,
          targetName: retName,
          pos: [180, 0, 0],
          inwardTangent: [1, 0],
          arrivalPos: [480, 0, 0],
          arrivalInsetCm: 300,
          arrivalFacingRight: true,
        },
      ];
    } else {
      activeWorldPortals = buildWorldPortals(
        slug,
        linemap,
        (targetSlug) => getWorldDisplayName(targetSlug, worldMapRef?.state.getWorldBySlug(targetSlug)?.name ?? targetSlug)
      );
    }
    renderer.setWorldPortals(activeWorldPortals);
    activePromptPortal = null;
    if (portalPromptEl) portalPromptEl.hidden = true;
    prefetchAdjacentWorlds(slug);
  };

  initInitialWorldPortals = async (slug: string, lm: LineMapData) => {
    // Launch 3D Town NPC loading immediately without blocking on worlds_manifest
    const npcPromise = renderer.ensureWorldTownNpcs(slug);
    void lazyAssets
      .ensure("worlds_manifest")
      .then(() => {
        if (renderer.getActiveWorldKey() === slug) {
          syncActiveWorldPortals(slug, lm);
          initialWorldPortalsSlug = slug;
        }
      })
      .catch(() => {});
    await npcPromise;
  };

  const travelToWorldEntry = async (
    world: WorldStageEntry,
    opts?: { entrySide?: PortalSide }
  ): Promise<void> => {
    const seq = ++zoneTransitionSeq;
    zoneTransitionInFlight = true;
    npcDialogRef?.closeDialog(false);
    renderer.setPortalApproachHighlight(null, 0);
    if (portalPromptEl) portalPromptEl.hidden = true;

    const entryKicker =
      opts?.entrySide === "west"
        ? "ENTERING FROM WEST GATE"
        : opts?.entrySide === "east"
          ? "ENTERING FROM EAST GATE"
          : "TRAVELING TO";

    try {
      const displayWorldName = getWorldDisplayName(world.slug, world.name);
      const completed = await pageTransitions.runBuffered(
        {
          kicker: entryKicker,
          title: displayWorldName,
          postcardUrl: getPostcardForZone(world.slug),
          lore: getLoreForZone(world.slug),
        },
        async (isCurrent) => {
          const lm = await fetchWorldLineMapCached(world);
          if (seq !== zoneTransitionSeq || !isCurrent()) return false;
          const { meshCount, fromCache } = await renderer.switchWorldStage(
            world.slug,
            `${stagingAssetBase}/${world.glb_path}`,
            lm.segments,
            {
              isArena: false,
              atmosphere: {
                skyColor: world.atmosphere.sky_color,
                fogColor: world.atmosphere.fog_color,
                fogNear: world.atmosphere.fog_near,
                fogFar: world.atmosphere.fog_far,
              },
            }
          );
          if (seq !== zoneTransitionSeq || !isCurrent()) return false;
          document.body.classList.remove("pvp-active");
          renderer.setPvpCombatMode(false);
          companionState.setPvpLocked(false);
          sparringEpicPose = null;
          renderer.epicNpc.despawn();
          activeStageWorldId = lm.world_id;
          activeStageLineMap = lm.segments;
          activeStageSpawn = resolveWorldEntrySpawn(lm, opts?.entrySide);
          const walkableYs = lm.segments
            .filter((s) => s.line_type === 0)
            .flatMap((s) => [s.start[1], s.end[1]]);
          const minWalkY = walkableYs.length > 0 ? Math.min(...walkableYs) : lm.land_height;
          activeStageLandHeight = Math.min(lm.land_height, minWalkY) - 400;
          pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
          // Orient hero inward into the newly entered zone (West arrival -> face East/+X; East arrival -> face West/-X)
          if (opts?.entrySide) {
            const inwardDir: -1 | 1 = opts.entrySide === "west" ? 1 : -1;
            const oriented = core.stepPlayer({
              move_x: inwardDir,
              sprint: false,
              jump: false,
              dt: 0.001,
            });
            if (oriented) pose = oriented;
          }
          portalCooldownSecs = 1.4;
          setStageHeaderLabels(world.name, world.short_name, world.slug);
          hud.setMinimapWorld(
            lm.metrics.min_x,
            lm.metrics.max_x,
            `${stagingAssetBase}/${world.minimap_path}`,
            getWorldDisplayName(world.slug, world.name)
          );
          worldMapRef?.setActiveSlug(world.slug);
          activeOnlineWorldSlug = world.slug;
          if (worldClient.connected || worldClient.isConnecting()) {
            worldClient.transferWorld(world.slug, activeStageSpawn);
          } else if (onlineService.isAuthenticated()) {
            worldClient.connect(world.slug, {
              ...buildWorldHello(),
              pos: [...activeStageSpawn],
            });
          }
          worldBgm.playForZone(world.slug);
          setAmbienceZone(world.slug);
          uiSfx.play("warp");
          if (world.slug !== "guild_hall") {
            lastTownSlugBeforeSpecial = world.slug;
          }
          if (guildRef) {
            guildRef.state.inGuildHall = world.slug === "guild_hall";
          }
          if (guildHallBannerEl) {
            guildHallBannerEl.hidden = world.slug !== "guild_hall";
          }
        if (guildHallTitleEl && world.slug === "guild_hall") {
            const g = guildRef?.state.guild;
            guildHallTitleEl.textContent = g
              ? `${g.emblem} ${g.name} · Astral Sanctuary (Lv.${g.level})`
              : "🏰 Astral Sanctuary";
          }
          syncSparringStageMode(false);
          syncActiveWorldPortals(world.slug, lm);
          initialWorldPortalsSlug = world.slug;
          await Promise.race([
            renderer.ensureWorldTownNpcs(world.slug).catch(() => 0),
            new Promise<void>((resolve) => setTimeout(resolve, 1800)),
          ]);
          hud.appendChat(
            `[WORLD] ${opts?.entrySide ? "Warped" : "Arrived"} at ${displayWorldName} (${getWorldDisplayIdentity(world.slug)?.regionKicker ?? world.region})${fromCache ? " · instant" : ""}`,
            "system"
          );
          return true;
        }
      );
      if (completed && seq === zoneTransitionSeq) {
        showZoneArrivalBanner(world);
      }
    } finally {
      if (seq === zoneTransitionSeq) {
        zoneTransitionInFlight = false;
      }
    }
  };

  const warpThroughPortal = async (portal: WorldPortalPoint): Promise<void> => {
    if (zoneTransitionInFlight) return;
    await lazyAssets.ensure("worlds_manifest");
    const target = worldMapRef?.state.getWorldBySlug(portal.targetSlug);
    if (!target) return;
    await travelToWorldEntry(target, { entrySide: getOppositeSide(portal.side) });
  };

  portalPromptEl?.addEventListener("click", () => {
    if (activePromptPortal) {
      void warpThroughPortal(activePromptPortal);
    }
  });

  const worldMap = new WorldMapController(
    $<HTMLDivElement>("worlds-mount"),
    {
      onTravel: (world) => travelToWorldEntry(world),
      onLog(msg) {
        hud.appendChat(msg, "system");
      },
      onClose() {
        hud.closeWindows();
      },
    },
    stagingAssetBase
  );
  worldMapRef = worldMap;
  lazyAssets.register(
    "worlds_manifest",
    async () => worldMap.ensureLoaded(),
    "Restored Towns, Rest Areas, Hamel Ship & Guild Hall Catalog"
  );

  // 1. Interactive 3D Town / Rest Area / Guild Hall NPC Dialog & Nameplates
  const npcDialog = new NpcDialogController(
    $<HTMLDivElement>("el-npc-plates"),
    $<HTMLButtonElement>("el-npc-prompt"),
    $<HTMLDivElement>("el-npc-dialog"),
    {
      onTalk(npc) {
        uiSfx.play("click");
        renderer.townNpcs.triggerInteract(npc.house_id, "talk");
      },
      onBye(npc) {
        uiSfx.play("click");
        renderer.townNpcs.triggerInteract(npc.house_id, "bye");
      },
      onOpenService(service, npc) {
        hud.appendChat(`[NPC] ${npc.name}: Opening ${service.replace("_", " ")}...`, "system");
        switch (service) {
          case "sparring":
            hud.toggleWindow("win-sparring");
            break;
          case "guild":
            hud.toggleWindow("win-guild");
            break;
          case "shop":
            hud.toggleWindow("win-shop");
            break;
          case "bag":
            hud.toggleWindow("win-bag");
            break;
          case "world_travel":
            hud.toggleWindow("win-worlds");
            break;
          default:
            break;
        }
      },
    }
  );
  npcDialogRef = npcDialog;

  // 2. Elrios Guild & 3D Guild Hall Controller (`G`)
  const guildCtrl = new GuildController($<HTMLDivElement>("guild-mount"), {
    async onEnterGuildHall() {
      await lazyAssets.ensure("worlds_manifest");
      const hall = worldMap.state.getWorldBySlug("guild_hall");
      if (!hall) throw new Error("Guild Hall world missing from worlds_manifest.json");
      await travelToWorldEntry(hall);
    },
    async onLeaveGuildHall() {
      await lazyAssets.ensure("worlds_manifest");
      const ret =
        worldMap.state.getWorldBySlug(lastTownSlugBeforeSpecial) ??
        worldMap.state.getWorldBySlug("ruben_village");
      if (ret) await travelToWorldEntry(ret);
    },
    onGuildChatMessage(sender, text) {
      hud.appendChat(`[GUILD] ${sender}: ${text}`, "guild");
      if (onlineService.isAuthenticated()) {
        void onlineService.sendOnlineChat({
          sender_nick: sender,
          message: text,
          world_slug: activeOnlineWorldSlug,
          channel: "guild",
        });
      }
    },
    onLog(msg) {
      hud.appendChat(msg, "system");
    },
    onClose() {
      hud.closeWindows();
    },
  });
  guildRef = guildCtrl;

  // 2b. Restored 3D Pets & Riding Mounts Controller (`U` / Quick Mount `V`) + Floating 3D Pet Emote Popover
  const companionCtrl = new CompanionController(
    $<HTMLDivElement>("companions-mount"),
    companionState,
    {
      onLog(msg) {
        hud.appendChat(msg, "system");
      },
      onClose() {
        hud.closeWindows();
      },
      onOpenItemMall(kind, companionId) {
        hud.closeWindows();
        hud.toggleWindow("win-shop");
        void lazyAssets.ensure("cash_shop").then(() => {
          cashShop.openToCompanion(kind, companionId);
        });
      },
    },
    stagingAssetBase,
    renderer.companions.audio
  );
  companionRef = companionCtrl;
  let prevCompanionMounted = companionState.isMounted();
  economyLedger.onChange(() => {
    if (!hydratingCloudProfile) {
      onlineSync.scheduleProfileSync();
    }
  });
  wishCtrl.engine.onChange(() => {
    if (!hydratingCloudProfile) {
      onlineSync.scheduleProfileSync();
    }
  });
  companionState.onChange(() => {
    const nowMounted = companionState.isMounted();
    if (!prevCompanionMounted && nowMounted) {
      if (hud.isWindowOpen("win-companions")) {
        hud.closeWindows();
      }
      petEmotePopoverRef?.close();
      posePickerRef?.close();
    }
    prevCompanionMounted = nowMounted;
    if (cashShop.isLoaded()) cashShop.render();
  });

  const petEmotePopover = new PetEmotePopoverUi(
    document.getElementById("el-pet-popover"),
    document.getElementById("el-pet-bubble"),
    companionState,
    {
      onOpenCompanions() {
        companionCtrl.setTab("pets");
        hud.toggleWindow("win-companions");
      },
      onLog(msg) {
        hud.appendChat(msg, "system");
      },
      getActiveHold() {
        return renderer.getActivePetHold();
      },
    }
  );
  petEmotePopoverRef = petEmotePopover;

  const mountPosePopover = new MountPosePopoverUi(
    document.getElementById("el-mount-popover"),
    companionState,
    {
      onOpenCompanions() {
        companionCtrl.setTab("mounts");
        hud.toggleWindow("win-companions");
      },
      onLog(msg) {
        hud.appendChat(msg, "system");
      },
      getActiveHold() {
        return renderer.getActiveMountHold();
      },
    }
  );
  mountPosePopoverRef = mountPosePopover;
  renderer.companions.setPetReactionHandler((pet, cmd) => {
    petEmotePopover.showReactionBubble(pet, cmd);
  });

  // 3. Sparring Channel, Custom Room Creation & 3D Stage Launcher (`T`)
  const sparPartnerSelEl = document.getElementById("spar-hud-partner-sel") as HTMLSelectElement | null;
  let sparringBlueSpawnPos: [number, number, number] = [0, 0, 0];

  const spawnSparringPartnerById = async (
    partnerId: string,
    blueSpawn: [number, number, number],
    expectedSeq: number
  ): Promise<void> => {
    sparringEpicPose = null;
    renderer.epicNpc.despawn();
    if (!partnerId || partnerId === "none") return;

    let spec: EpicNpcEntry | null = null;
    if (partnerId === "wooden_mushroom") {
      const dummy = sparringCtrl.state.trainingDummy;
      if (dummy) {
        spec = {
          id: "wooden_mushroom",
          npc_enum: "NUI_WOODEN_MUSHROOM",
          name: dummy.name,
          title: dummy.title,
          class_title: "Training Dummy",
          hero_archetype: "elsword",
          level: 65,
          rating: 1000,
          rank_code: "f",
          glb_path: dummy.glb_path,
          glb_bytes: dummy.glb_bytes,
          glb_sha256: dummy.glb_sha256,
          portrait_path: null,
          unit_scale: dummy.unit_scale,
          walk_speed: 250,
          run_speed: 450,
          jump_speed: 800,
          max_hp: 999999,
          clips: dummy.clips,
          signature_skills: [],
        };
      }
    } else {
      try {
        const epicResp = await fetch(`${stagingAssetBase}/pvp_epic_npcs_manifest.json`);
        if (epicResp.ok) {
          const epicManifest = (await epicResp.json()) as EpicNpcManifest;
          spec = epicManifest.epic_npcs.find((n) => n.id === partnerId) ?? null;
        }
      } catch {
        spec = null;
      }
    }

    if (!spec || expectedSeq !== zoneTransitionSeq) return;
    await renderer.epicNpc.spawn(spec, stagingAssetBase);
    if (expectedSeq !== zoneTransitionSeq) return;
    sparringEpicPose = {
      npcId: spec.id,
      name: spec.name,
      title: spec.title,
      classTitle: spec.class_title,
      level: spec.level,
      rankCode: spec.rank_code,
      rating: spec.rating,
      pos: [blueSpawn[0], blueSpawn[1], blueSpawn[2]],
      tangent: [1, 0, 0],
      isRight: false,
      onGround: true,
      lineIndex: 0,
      aiState: "idle",
      animClip: "Wait",
      animLoop: true,
      animTime: 0,
      actionSeq: 0,
      hp: spec.max_hp,
      maxHp: spec.max_hp,
      mp: 100,
      maxMp: 300,
      hitFlashSecs: 0,
      invulnerableSecs: 0,
      kdGauge: 0,
      juggleCount: 0,
      activeSkillName: "",
      activeSkillFxAction: null,
      skillCastSeq: 0,
    };
    renderer.epicNpc.update(sparringEpicPose, 0.016);
  };

  const sparringCtrl = new SparringRoomController($<HTMLDivElement>("sparring-mount"), {
    async onLaunchStage({ room, stage, startSfxPath }) {
      const seq = ++zoneTransitionSeq;
      zoneTransitionInFlight = true;
      npcDialog.closeDialog(false);
      renderer.townNpcs.clear();
      renderer.setWorldPortals([]);
      activeWorldPortals = [];
      if (portalPromptEl) portalPromptEl.hidden = true;

      try {
        await pageTransitions.runBuffered(
          {
            kicker: `STORY ROOM #${room.roomNumber}`,
            title: stage.name,
            postcardUrl: getPostcardForZone(stage.slug),
            lore: getLoreForZone(stage.slug, room.roomNumber),
          },
          async (isCurrent) => {
            const lmResp = await fetch(`${stagingAssetBase}/${stage.linemap_path}`);
            if (seq !== zoneTransitionSeq || !isCurrent()) return;
            if (!lmResp.ok) throw new Error(`Missing Sparring LineMap (${lmResp.status})`);
            const stageLm = (await lmResp.json()) as PvpStageLineMap;
            await renderer.switchWorldStage(
              `sparring_${stage.slug}`,
              `${stagingAssetBase}/${stage.glb_path}`,
              stageLm.segments,
              {
                isArena: false,
                atmosphere: {
                  skyColor: stage.atmosphere.sky_color,
                  fogColor: stage.atmosphere.fog_color,
                  fogNear: stage.atmosphere.fog_near,
                  fogFar: stage.atmosphere.fog_far,
                },
              }
            );
            if (seq !== zoneTransitionSeq || !isCurrent()) return;
            sparringEpicPose = null;
            renderer.epicNpc.despawn();
            activeStageWorldId = stageLm.world_id;
            activeStageLineMap = stageLm.segments;
            activeStageSpawn = [...(stageLm.red_spawns[0]?.pos ?? stageLm.spawn)];
            const blueSpawn = stageLm.blue_spawns[0]?.pos ?? [
              activeStageSpawn[0] + 550,
              activeStageSpawn[1],
              activeStageSpawn[2],
            ];
            sparringBlueSpawnPos = [blueSpawn[0], blueSpawn[1], blueSpawn[2]];
            const walkYs = stageLm.segments
              .filter((s) => s.line_type === 0)
              .flatMap((s) => [s.start[1], s.end[1]]);
            const minY = walkYs.length > 0 ? Math.min(...walkYs) : stageLm.land_height;
            activeStageLandHeight = Math.min(stageLm.land_height, minY) - 400;
            pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
            const xs = stageLm.segments.flatMap((s) => [s.start[0], s.end[0]]);
            const minX = xs.length > 0 ? Math.min(...xs) : -2000;
            const maxX = xs.length > 0 ? Math.max(...xs) : 2000;
            hud.setMinimapWorld(
              minX,
              maxX,
              stage.thumbnail_path ? `${stagingAssetBase}/${stage.thumbnail_path}` : `${stagingAssetBase}/pvp/ui/minimap_arena.png`,
              `Scene · ${stage.name}`
            );
            if (guildHallBannerEl) guildHallBannerEl.hidden = true;
            setStageHeaderLabels(`Scene · ${stage.name}`, stage.name.split(" ")[0] ?? "Scene");
            if (sparHudTitleEl) {
              sparHudTitleEl.textContent = `🎭 ${room.title} · ${stage.name}`;
            }
            syncSparringStageMode(true);
            // Connect/transfer into the Story Room's dedicated live 3D multiplayer instance so
            // friends inside the same room see each other's 3D characters, emotes, and chat bubbles!
            const roomWorldSlug = resolveStoryRoomWorldSlug(room);
            activeOnlineWorldSlug = roomWorldSlug;
            if (worldClient.connected || worldClient.isConnecting()) {
              worldClient.transferWorld(roomWorldSlug, activeStageSpawn);
            } else if (onlineService.isAuthenticated()) {
              worldClient.connect(roomWorldSlug, {
                ...buildWorldHello(),
                pos: [...activeStageSpawn],
              });
            }
            worldBgm.playForZone(`sparring_${stage.slug}`);
            setAmbienceZone(`sparring_${stage.slug}`);
            uiSfx.play("warp");

            // Spawn room's selected 3D sparring partner (Wooden Mushroom dummy OR Official Epic NPC)
            const botPartner = room.participants.find((p) => p.isBot && p.botEpicId);
            const partnerId =
              botPartner?.botEpicId ?? (room.mode === "free_training" ? "wooden_mushroom" : "none");
            if (sparPartnerSelEl) sparPartnerSelEl.value = partnerId;
            await spawnSparringPartnerById(partnerId, sparringBlueSpawnPos, seq);

            if (startSfxPath && typeof Audio !== "undefined") {
              try {
                const audio = new Audio(resolveCdnAssetUrl(`/staging/assets/${startSfxPath}`));
                audio.volume = 0.65;
                void audio.play().catch(() => {});
              } catch {
                // Non-fatal autoplay block
              }
            }
            hud.appendChat(
              `[SPARRING] Entered Room #${room.roomNumber} '${room.title}' on ${stage.name} (${room.itemsEnabled ? "Item Mode" : "Power Mode"}, ${stageLm.segments.length} rails)`,
              "system"
            );
          }
        );
      } finally {
        if (seq === zoneTransitionSeq) {
          zoneTransitionInFlight = false;
        }
      }
    },
    async onReturnToTown() {
      syncSparringStageMode(false);
      sparringEpicPose = null;
      renderer.epicNpc.despawn();
      await lazyAssets.ensure("worlds_manifest");
      const ret =
        worldMap.state.getWorldBySlug(lastTownSlugBeforeSpecial) ??
        worldMap.state.getWorldBySlug("ruben_village");
      if (ret) await travelToWorldEntry(ret);
    },
    onOpenOutfits() {
      hud.toggleWindow("win-bag");
    },
    onOpenShop() {
      hud.toggleWindow("win-shop");
    },
    onStoryNarration(line) {
      hud.appendChat(line, "normal");
    },
    async onRefreshOnlineRooms() {
      return onlineService.listSparringRooms();
    },
    getSelfAccountId() {
      return onlineService.account?.account_id ?? null;
    },
    async onGetOnlineRoom(roomId) {
      return onlineService.getSparringRoom(roomId);
    },
    async onCreateOnlineRoom(input) {
      return onlineService.createSparringRoom(input);
    },
    async onJoinOnlineRoom(roomId, input) {
      return onlineService.joinSparringRoom(roomId, input);
    },
    async onLeaveOnlineRoom(roomId) {
      return onlineService.leaveSparringRoom(roomId);
    },
    async onAppendOnlineChronicle(roomId, input) {
      return onlineService.appendSparringChronicle(roomId, input);
    },
    onLog(msg) {
      hud.appendChat(msg, "system");
    },
    onClose() {
      hud.closeWindows();
    },
  },
  stagingAssetBase);
  sparringRef = sparringCtrl;
  sparringCtrl.setPlayerProfile(initialProfile, inventory.state.getAllEquipped());
  lazyAssets.register(
    "sparring_stages",
    async () => sparringCtrl.ensureLoaded(),
    "Authentic 16-Stage Sparring Channel & Wooden Mushroom Catalog"
  );

  sparPartnerSelEl?.addEventListener("change", () => {
    if (!sparringCtrl.state.inActiveStage) return;
    void spawnSparringPartnerById(sparPartnerSelEl.value, sparringBlueSpawnPos, zoneTransitionSeq);
  });
  document.getElementById("btn-spar-hud-reset")?.addEventListener("click", () => {
    if (!sparringCtrl.state.inActiveStage) return;
    pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
    core.resetHitReaction();
    const refilled = core.stepPlayer({
      move_x: 0,
      sprint: false,
      jump: false,
      dt: 0.001,
      refill_mp: true,
    });
    if (refilled) pose = refilled;
    if (sparringEpicPose) {
      sparringEpicPose.pos = [...sparringBlueSpawnPos];
      renderer.epicNpc.update(sparringEpicPose, 0.016);
    }
    hud.appendChat("[FREE TRAINING] Reset positions, HP, and 300 MP!", "system");
  });

  document.getElementById("btn-spar-hud-lobby")?.addEventListener("click", () => {
    hud.toggleWindow("win-sparring");
  });
  document.getElementById("btn-spar-hud-leave")?.addEventListener("click", () => {
    const leavingRoom = sparringCtrl.state.getActiveRoom();
    sparringCtrl.state.leaveActiveRoom();
    if (leavingRoom?.isOnlineServerRoom) {
      void onlineService.leaveSparringRoom(leavingRoom.id);
    }
    syncSparringStageMode(false);
    sparringEpicPose = null;
    renderer.epicNpc.despawn();
    void lazyAssets.ensure("worlds_manifest").then(() => {
      const ret =
        worldMap.state.getWorldBySlug(lastTownSlugBeforeSpecial) ??
        worldMap.state.getWorldBySlug("ruben_village");
      if (ret) return travelToWorldEntry(ret);
    });
  });
  document.getElementById("btn-gh-hud-open")?.addEventListener("click", () => {
    hud.toggleWindow("win-guild");
  });
  document.getElementById("btn-gh-hud-leave")?.addEventListener("click", () => {
    if (guildHallBannerEl) guildHallBannerEl.hidden = true;
    void lazyAssets.ensure("worlds_manifest").then(() => {
      const ret =
        worldMap.state.getWorldBySlug(lastTownSlugBeforeSpecial) ??
        worldMap.state.getWorldBySlug("ruben_village");
      if (ret) return travelToWorldEntry(ret);
    });
  });
  if (initialSelected) {
    const initEligible = resolveEffectivePvpEligible(
      isCharacterPvpEligible(initialSelected.characterId, initialSelected.secondClassId)
    );
    pvpArena.setFighterIdentity(initialSelected.nickname, initialSelected.classTitle, {
      pvpEligible: initEligible,
      restrictionReason: resolveEffectivePvpRestrictionReason(
        getCharacterPvpRestrictionReason(
          initialSelected.characterId,
          initialSelected.secondClassId
        )
      ),
    });
  }
  document.getElementById("mob-btn-pvp")?.addEventListener("click", () => {
    if (inLobby || isDungeonLocked() || !INITIAL_RELEASE_POLICY.pvpQueueEnabled) return;
    if (activeCharacterProfile && !activeCharacterProfile.capabilities.pvpEligible) return;
    hud.toggleWindow("win-pvp");
  });

  input.onToggleLineMap = () => {
    const on = renderer.toggleLineMap();
    hud.appendChat(`[DEBUG] Ruben LineMap rail overlay: ${on ? "ON" : "OFF"}`, "system");
  };
  input.onFocusChat = () => {
    if (!inLobby && !hud.isWindowOpen("win-bag") && !hud.isWindowOpen("win-shop")) {
      hud.setChatOpen(true);
      inpChat.focus();
    }
  };
  input.onInteractNpc = () => {
    if (!inLobby && !modalBlocked) {
      if (isDungeonLocked()) return;
      if (hud.isWindowOpen("win-dungeons")) {
        hud.toggleWindow("win-dungeons");
        return;
      }
      if (npcDialog.isOpen()) {
        npcDialog.closeDialog();
        return;
      }
      npcDialog.openNearby();
      if (!npcDialog.isOpen() && !activeDungeonRuntime) {
        hud.toggleWindow("win-dungeons");
      }
    }
  };
  input.onToggleQuickMount = () => {
    if (inLobby || modalBlocked || portraitLocked || isDungeonLocked()) return;
    void renderer.companions.ensureManifest().then(() => {
      const res = companionState.toggleMount();
      if (res.reason) {
        hud.appendChat(`[MOUNT] ${res.reason}`, "system");
      } else if (res.mount) {
        hud.appendChat(
          res.mounted
            ? `[MOUNT] Mounted ${res.mount.name} (${res.mount.specialMoveLabel})!`
            : `[MOUNT] Dismounted ${res.mount.name}.`,
          "system"
        );
      }
    });
  };
  input.onToggleWindow = (winId) => {
    if (isDungeonLocked()) return;
    if (inLobby) return;
    if (
      winId === "win-skill" &&
      (!INITIAL_RELEASE_POLICY.combatActionsEnabled ||
        (activeCharacterProfile && !activeCharacterProfile.capabilities.combatEnabled))
    ) {
      return;
    }
    if (
      winId === "win-pvp" &&
      (!INITIAL_RELEASE_POLICY.pvpQueueEnabled ||
        (activeCharacterProfile && !activeCharacterProfile.capabilities.pvpEligible))
    ) {
      return;
    }
    hud.toggleWindow(winId);
  };
  input.onCloseWindows = () => {
    npcDialog.closeDialog();
    petEmotePopoverRef?.close();
    mountPosePopoverRef?.close();
    posePicker.close();
    inpChat.blur();
    hud.closeTopWindow();
  };

  const sendFriendlyChat = (rawText: string) => {
    const rawMsg = rawText.trim();
    if (!rawMsg) return;
    if (rawMsg.startsWith("/")) {
      const lowerCmd = rawMsg.toLowerCase();
      if (lowerCmd === "/pet" || lowerCmd === "/pets") {
        if (isDungeonLocked()) { inpChat.value = ""; return; }
        companionRef?.setTab("pets");
        hud.toggleWindow("win-companions");
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/mount" || lowerCmd === "/mounts") {
        if (isDungeonLocked()) { inpChat.value = ""; return; }
        companionRef?.setTab("mounts");
        hud.toggleWindow("win-companions");
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/ride") {
        if (isDungeonLocked()) { inpChat.value = ""; return; }
        void renderer.companions.ensureManifest().then(() => {
          const res = companionState.mountUp();
          hud.appendChat(
            res.ok && res.mount
              ? `[MOUNT] Mounted ${res.mount.name}!`
              : `[MOUNT] ${res.reason ?? "Unable to mount."}`,
            "system"
          );
        });
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/who") {
        const peers = worldClient.getRemotePlayers();
        const stats = worldClient.getSyncStats();
        const names = peers.map((p) => `${p.nickname} (${p.hero_id})`).join(", ");
        const rttTag = stats.rttMs !== null ? ` · ${stats.rttMs}ms` : "";
        hud.appendChat(
          worldClient.connected
            ? `[TOWN] ${getWorldDisplayName(worldClient.worldSlug, worldClient.worldSlug)} [${stats.realmId}/${worldClient.channelId} · seq=${stats.lastRoomSeq}${rttTag}] · ${worldClient.onlineCount} online${names ? `: ${names}` : " (only you here)"}`
            : "[TOWN] Shared-world town instance offline (local mode).",
          "system"
        );
        inpChat.value = "";
        return;
      }
      if (lowerCmd.startsWith("/w ") || lowerCmd.startsWith("/whisper ")) {
        const parts = rawMsg.trim().split(/\s+/);
        const targetNick = parts[1] ?? "";
        const whisperBody = parts.slice(2).join(" ");
        const target = worldClient
          .getRemotePlayers()
          .find((p) => p.nickname.toLowerCase() === targetNick.toLowerCase());
        if (!target || !whisperBody) {
          hud.appendChat("[WHISPER] Usage: /w <nickname> <message> (player must be in your town).", "system");
        } else {
          worldClient.sendWhisper(target.peer_id, whisperBody);
        }
        inpChat.value = "";
        return;
      }
      if (lowerCmd.startsWith("/realm ")) {
        const targetRealm = rawMsg.trim().slice("/realm ".length).trim();
        if (targetRealm) {
          worldClient.transferRealm(targetRealm);
          hud.appendChat(`[WORLD] Switching to realm "${targetRealm}"...`, "system");
        }
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/topup" || lowerCmd === "/store") {
        topUpModal.syncWallet({
          kchingBalance: cashShop.getWalletBalance(),
          astrals: economyLedger.getWallet().astrals,
        });
        void topUpModal.open("store");
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/convert") {
        topUpModal.syncWallet({
          kchingBalance: cashShop.getWalletBalance(),
          astrals: economyLedger.getWallet().astrals,
        });
        void topUpModal.open("convert");
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/promo" || lowerCmd === "/coupon") {
        topUpModal.syncWallet({
          kchingBalance: cashShop.getWalletBalance(),
          astrals: economyLedger.getWallet().astrals,
        });
        void topUpModal.open("promo");
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/rates" || lowerCmd === "/odds") {
        topUpModal.syncWallet({
          kchingBalance: cashShop.getWalletBalance(),
          astrals: economyLedger.getWallet().astrals,
        });
        void topUpModal.open("odds");
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/online") {
        const d = onlineSync.getDiagnostics();
        const ws = worldClient.getSyncStats();
        hud.appendChat(
          `[ONLINE] reachable=${d.serverReachable} auth=${d.authenticated} user=${d.username ?? "guest"} rev=${d.revision ?? 0} epoch=${d.authEpoch} outbox=${d.outboxLength} realm=${ws.realmId} world=${activeOnlineWorldSlug} seq=${ws.lastRoomSeq} batches=${ws.batchesReceived} gaps=${ws.gapsRecovered} rtt=${ws.rttMs ?? "-"}ms±${ws.jitterMs}ms`,
          "system"
        );
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/sync") {
        void onlineSync.drainOutbox().then(() => onlineSync.flushProfileSync()).then((p) => {
          hud.appendChat(
            p
              ? `[ONLINE] Cloud profile synced (rev ${p.revision}).`
              : "[ONLINE] Sync queued or offline mode active.",
            "system"
          );
        });
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/logout") {
        worldClient.disconnect();
        renderer.remotePlayers.clearAll();
        void onlineSync.logoutAndBroadcast(false).then(() => {
          hud.appendChat("[ONLINE] Logged out cleanly.", "system");
        });
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/revoke-all") {
        worldClient.disconnect();
        renderer.remotePlayers.clearAll();
        void onlineSync.logoutAndBroadcast(true).then(() => {
          hud.appendChat("[SECURITY] Revoked all active sessions across devices.", "system");
        });
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/dismount") {
        companionState.dismount();
        hud.appendChat("[MOUNT] Dismounted.", "system");
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/feed") {
        const res = companionState.feedPet(undefined, "special");
        hud.appendChat(
          res.ok
            ? `[PET] Fed ${res.petName} (Satiety ${res.satietyPct}% · Affinity ${res.intimacyPct}% · ${res.mood})`
            : `[PET] ${res.reason ?? "Summon a pet first (U)."}`,
          "system"
        );
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/sit" && companionState.isMounted()) {
        companionState.issueMountCommand("sit");
        hud.appendChat(`[MOUNT] ${companionState.getSelectedMount()?.name ?? "Mount"} is resting!`, "system");
        inpChat.value = "";
        return;
      }
      if (lowerCmd === "/cute" || lowerCmd === "/cheer") {
        const cmd = lowerCmd.slice(1) as "cute" | "cheer";
        if (companionState.issuePetCommand(cmd)) {
          hud.appendChat(`[PET] ${companionState.getActivePet()?.name ?? "Pet"} performed /${cmd}!`, "system");
          inpChat.value = "";
          return;
        }
      }
      void poseController.triggerSlashCommand(rawMsg, "village").then((matched) => {
        if (matched) {
          hud.appendChat(`[POSE] Performed ${rawMsg}`, "system");
          inpChat.value = "";
        } else {
          const speaker = resolveOnlineDisplayName(lobby.state?.getSelectedCharacter()?.nickname);
          hud.appendChat(`[${speaker}]: ${rawMsg}`, "normal", { isSelf: true });
          inpChat.value = "";
        }
      });
      return;
    }
    const expandedMsg = expandEmojiShortcodes(rawMsg);
    const activeSpeaker = resolveOnlineDisplayName(lobby.state?.getSelectedCharacter()?.nickname);
    if (sparringRef?.state.getActiveRoom()) {
      sparringRef.state.postRoomChat(expandedMsg);
      sparringRef.handlePlayerChatMessage(activeSpeaker, expandedMsg);
    }
    if (worldClient.connected) {
      worldClient.sendTownChat(expandedMsg);
      uiSfx.play("chatPop");
      hud.appendChat(`[${activeSpeaker}]: ${expandedMsg}`, "normal", { isSelf: true });
      inpChat.value = "";
    } else if (onlineService.isAuthenticated()) {
      uiSfx.play("chatPop");
      void onlineService.sendOnlineChat({
        sender_nick: activeSpeaker,
        message: expandedMsg,
        world_slug: activeOnlineWorldSlug,
      });
      hud.appendChat(`[${activeSpeaker}]: ${expandedMsg}`, "normal", { isSelf: true });
      inpChat.value = "";
    } else {
      uiSfx.play("chatPop");
      hud.appendChat(`[${activeSpeaker}]: ${expandedMsg}`, "normal", { isSelf: true });
      inpChat.value = "";
    }
    // Replika-style 3D Avatar Auto-Reaction: wave, laugh, dance, or sit in sync with natural chat cues!
    const { poseCmd } = inferAvatarReactionFromChat(expandedMsg);
    if (poseCmd) {
      if (hud.isWindowOpen("win-sparring") && sparringRef?.state.view === "room") {
        sparringRef.stage3d.playPlayerReadyPose();
      } else {
        void poseController.triggerSlashCommand(poseCmd, "village");
      }
    }
  };
  const submitChat = () => {
    hud.stopSpeechToText();
    sendFriendlyChat(inpChat.value);
  };
  $<HTMLButtonElement>("btn-chat").onclick = submitChat;
  hud.setChatQuickHandlers({
    onQuickSay: (text) => {
      hud.stopSpeechToText();
      sendFriendlyChat(text);
    },
    onQuickCmd: (cmd) => {
      void poseController.triggerSlashCommand(cmd, "village");
    },
  });
  inpChat.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      submitChat();
      inpChat.blur();
    }
  });

  // Diagnostic handle for automated verification & telemetry inspection
  (window as any).__HEAV3NS__ = {
    bootMs,
    wasmBytes: core.byteLength,
    onlineService,
    onlineSync,
    worldClient,
    get worldMeshes() {
      return rubenWorldMeshes;
    },
    get clipNames() {
      return activeClipNames;
    },
    get fxCount() {
      return loadedFxManifest?.fx_count ?? 0;
    },
    get sfxCount() {
      return loadedFxManifest?.sfx_count ?? 0;
    },
    get skillTreeCount() {
      return skillTree.getManifest()?.skill_count ?? 0;
    },
    get cashShopCount() {
      return cashShop.getManifest()?.product_count ?? 0;
    },
    get pvpStageCount() {
      return pvpArena.getManifest()?.stage_count ?? 0;
    },
    get worldCatalogCount() {
      return worldMap.getManifest()?.world_count ?? 0;
    },
    get townNpcCount() {
      return renderer.townNpcs.getActiveCount();
    },
    getTownNpcDiagnostics: () => renderer.townNpcs.getDiagnostics(),
    getRemotePlayerDiagnostics: () => renderer.remotePlayers.getDiagnostics(),
    travelToWorld: (slug: string) => worldMap.travelToSlug(slug),
    getWorldsManifest: () => worldMap.getManifest(),
    guild: guildCtrl,
    sparring: sparringCtrl,
    npcDialog,
    poseCount: poseManifest?.total_poses ?? 0,
    lobbyCharacterCount: lobbyManifest.character_count,
    getTitleMenuSnapshot: () => titleMenu.getSnapshot(),
    getLazyTelemetry: () => lazyAssets.getTelemetry(),
    releasePolicy: INITIAL_RELEASE_POLICY,
    getPose: () => pose,
    getPlayerHp: () => hud.getPlayerHp(),
    getPlayerHitstun: () => ({
      secs: playerHitstunSecs,
      inHitstun: Boolean(pose?.in_hitstun),
      phase: pose?.hit_reaction_phase ?? "none",
      kdGauge: pose?.kd_gauge ?? 0,
      juggleCount: pose?.juggle_count ?? 0,
      invulnerableSecs: pose?.invulnerable_secs ?? 0,
      hitstopSecs: arenaHitstopSecs,
      activeAnimClip: renderer.getAnimationDiagnostics().activeClip,
    }),
    applyPlayerHitReaction: (req: import("./wasm/coreBridge.ts").HitReactionInput) => {
      const next = core.applyHitReaction(req);
      if (next) pose = next;
      return next;
    },
    getEpicNpcPose: () => activeEpicBrain?.getPose() ?? null,
    getCombatFrameDataStats: () => ({
      loaded: combatFrameData.isLoaded(),
      totalClips: combatFrameData.getManifest()?.total_clips ?? 0,
      activeFxCount: renderer.skillFx.getActiveFxCount(),
    }),
    getActiveWorldKey: () => renderer.getActiveWorldKey(),
    getRenderTelemetry: () => renderer.getTelemetry(),
    setQualityTier: (tier?: "high" | "balanced" | "mobile-lite") => renderer.setQualityTier(tier),
    titleMenu,
    bgm: worldBgm,
    lazyAssets,
    hud,
    input,
    touchControls,
    renderer,
    skillAudio,
    skillTree,
    cashShop,
    pvpArena,
    dungeon: dungeonCtrl,
    dungeonFactory,
    dungeonLazyLoader,
    getActiveDungeonRuntime: () => activeDungeonRuntime,
    getDungeonManifest: () => dungeonCtrl.state?.manifest ?? null,
    getDungeonLazyTelemetry: () => dungeonLazyLoader.getTelemetry(),
    inventory,
    lobby,
    poseController,
    posePicker,
    characterFactory,
    classFactory,
    classSkillFactory,
  };

  // Mark Title Screen ready ONLY after every controller, worldClient, authModal, and portal initializer is wired!
  titleMenu.setReady(true);

  let lastT = performance.now();
  let frames = 0;
  let fps = 0;
  let fpsWindow = lastT;

  function frame(now: number): void {
    if (typeof document !== "undefined" && document.hidden) {
      lastT = now;
      requestAnimationFrame(frame);
      return;
    }
    const dt = Math.min((now - lastT) / 1000, 0.05);
    lastT = now;

    // Suspend 3D world loop while in Character Select / Create Lobby or mid-atomic Dungeon stage world swap
    if (inLobby || !pose || dungeonWorldSwapInFlight) {
      requestAnimationFrame(frame);
      return;
    }

    // Hitstop freeze frames: hold both fighters cleanly on contact so impacts feel weighty with zero sliding!
    const inHitstop = Boolean(activeEpicBrain && arenaHitstopSecs > 0);
    if (!inHitstop) {
      // Sample authentic per-frame Bip01.x forward root-motion delta along the 2.5D rail for the active hero
      const animDt = dt * (pose.anim_speed || 1.0);
      const rmDx =
        !pose.anim_loop && !pose.in_hitstun
          ? sampleRootMotionX(activeCombatMeta, pose.anim_clip, pose.anim_time + animDt) -
            sampleRootMotionX(activeCombatMeta, pose.anim_clip, pose.anim_time)
          : 0;

      const sampled = input.sample(dt, rmDx);
      // Enforce closed dungeon sub-stage curtain barriers so player cannot walk past into unspawned sub1!
      if (
        activeDungeonRuntime &&
        sampled.move_x !== 0 &&
        activeDungeonRuntime.isInputBlockedByClosedCurtain(pose, sampled.move_x)
      ) {
        sampled.move_x = 0;
        sampled.sprint = false;
        if ((sampled.root_motion_dx ?? 0) > 0) sampled.root_motion_dx = 0;
      }
      // Defense-in-depth WASM sanitizer: peaceful Town (ADR-0009) & visual-only showcase heroes can never dispatch combat actions.
      if (!resolveCurrentEffectiveCombat() && !activeEpicBrain) {
        sampled.attack_z = false;
        sampled.attack_x = false;
        sampled.skill_slot = 0;
        sampled.awake = false;
      }

      // Authoritative Rust WASM `stepPlayer` owns hitstun lockout, ballistic aerial launch, air-juggle,
      // single ground bounce, dead-stop knockdown, and wake-up standup!
      if (!pose.in_hitstun && activeEpicBrain) {
        // Elevation-aware anti-slide body pushbox: prevents grounded body overlap while allowing overhead launches & jump-overs!
        const npcP = activeEpicBrain.getPose();
        const npcDown =
          npcP.aiState === "ko" ||
          npcP.aiState === "down_landing" ||
          npcP.aiState === "down_ground" ||
          npcP.aiState === "standup";
        if (!npcDown && Math.abs(npcP.pos[1] - pose.pos[1]) < 95) {
          const dxToNpc = npcP.pos[0] - pose.pos[0];
          const absDx = Math.abs(dxToNpc);
          const npcDir = dxToNpc >= 0 ? 1 : -1;
          if (absDx <= 86) {
            if (sampled.move_x === npcDir) {
              sampled.move_x = 0;
              sampled.sprint = false;
            }
            if ((pose.is_right ? 1 : -1) === npcDir && (sampled.root_motion_dx ?? 0) > 0) {
              sampled.root_motion_dx = 0;
            }
          }
        }
      }

      if (
        !pose.in_hitstun &&
        (sampled.move_x !== 0 ||
          sampled.jump ||
          sampled.attack_z ||
          sampled.attack_x ||
          sampled.awake ||
          (sampled.skill_slot ?? 0) > 0)
      ) {
        renderer.forceClipPreview(null);
      }
      const nextPose = core.stepPlayer(sampled);
      if (nextPose) {
        pose = nextPose;
        if (pose.ground_slammed) {
          renderer.skillFx.spawnCombatImpactFx(pose.pos, "ground_slam", "HT_GROUND_HIT", pose.is_right);
          renderer.triggerImpactFeedback(0.14, false);
        }
        // Arena bungee/pit safety respawn when falling below stage SetLandHeight
        if (pose.pos[1] < activeStageLandHeight - 180) {
          pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
          core.resetHitReaction();
          hud.appendChat("[ARENA] Ring-out! Respawned at Red Team spawn.", "combat");
        }

        // Seamless West/East edge warp portal detection & auto-transition (non-arena worlds only)
        if (portalCooldownSecs > 0) {
          portalCooldownSecs = Math.max(0, portalCooldownSecs - dt);
        }
        if (!activeEpicBrain && !zoneTransitionInFlight && !modalBlocked && activeWorldPortals.length > 0) {
          const prox = evaluatePortalProximity(pose.pos, activeWorldPortals, {
            cooldownSecs: portalCooldownSecs,
            movingLeft: sampled.move_x < 0,
            movingRight: sampled.move_x > 0,
            interactPressed: Boolean(sampled.jump),
          });
          activePromptPortal = prox.nearby;
          renderer.setPortalApproachHighlight(prox.nearby?.side ?? null, prox.approachProgress);
          uiSfx.setPortalProximity(prox.nearby ? prox.approachProgress : 0);
          if (portalPromptEl) {
            if (prox.nearby) {
              portalPromptEl.hidden = false;
              portalPromptEl.classList.toggle("side-west", prox.nearby.side === "west");
              if (ppDirEl) ppDirEl.textContent = prox.nearby.side === "west" ? "◀" : "▶";
              if (ppDestEl) ppDestEl.textContent = prox.nearby.targetName;
              if (ppFillEl) ppFillEl.style.width = `${Math.round(prox.approachProgress * 100)}%`;
            } else {
              portalPromptEl.hidden = true;
            }
          }
          if (prox.shouldAutoWarp && prox.nearby) {
            void warpThroughPortal(prox.nearby);
          }
        } else {
          renderer.setPortalApproachHighlight(null, 0);
          uiSfx.setPortalProximity(0);
          if (portalPromptEl && !portalPromptEl.hidden) {
            portalPromptEl.hidden = true;
          }
        }

        // Gentle velocity-gated procedural surface footsteps in towns & sanctuaries
        if (
          !inLobby &&
          !modalBlocked &&
          !activeEpicBrain &&
          pose.on_ground &&
          Math.abs(pose.vel[0]) > 45 &&
          !companionState.isMounted()
        ) {
          const isRunning = Math.abs(pose.vel[0]) > 240;
          uiSfx.playFootstep(getFootstepSurfaceForZone(renderer.getActiveWorldKey() || "ruben_village"), isRunning);
        }
      }
    }

    // Step live Epic PvP Hero NPC AI & bidirectional 2.5D Hitbox/Hurtbox clash when in Arena!
    if (activeEpicBrain) {
      const clash = activeEpicBrain.step(
        dt,
        pose,
        activeCharacterProfile?.id,
        renderer.getPlayerWeaponTipWorldPosCm()
      );
      if (clash.playerHitReaction) {
        const hitPose = core.applyHitReaction(clash.playerHitReaction);
        if (hitPose) {
          pose = hitPose;
        }
      }
      if (clash.npcGroundSlammed) {
        renderer.skillFx.spawnCombatImpactFx(
          clash.npcPose.pos,
          "ground_slam",
          "HT_GROUND_HIT",
          clash.npcPose.isRight
        );
        renderer.triggerImpactFeedback(0.12, false);
      }
      playerHitstunSecs = pose.in_hitstun ? Math.max(0.05, clash.playerHitstunSecs) : 0;
      arenaHitstopSecs = clash.hitstopSecs;
      renderer.setPlayerHitstun(null, -1);
      renderer.epicNpc.update(clash.npcPose, inHitstop ? 0 : dt);
      renderer.updateCombatDebugBoxes(clash.debugBoxes);
      if (clash.npcTookDamage > 0) {
        const hitPos = clash.npcImpactPos ?? clash.npcPose.pos;
        const isBig = pose.is_special_active || clash.npcTookDamage >= 700;
        const impactKind =
          clash.npcReactionApplied === "launch"
            ? "launch"
            : clash.npcReactionApplied === "air_juggle"
              ? "air_juggle"
              : clash.npcReactionApplied === "knockdown" || clash.npcReactionApplied === "fly_knockdown"
                ? "knockdown"
                : clash.npcReactionApplied === "heavy"
                  ? "heavy"
                  : "hit";
        renderer.skillFx.spawnCombatImpactFx(
          hitPos,
          impactKind,
          clash.npcHitType ?? "HT_SWORD_SLASH",
          pose.is_right
        );
        damageOverlay.spawnAtWorld(
          hitPos,
          `${clash.npcTookDamage.toLocaleString()}${isBig ? "!" : ""}`,
          isBig ? "player-crit" : "player-hit",
          renderer.camera
        );
        if (clash.npcReactionCallout) {
          damageOverlay.spawnAtWorld(
            [hitPos[0], hitPos[1] + 58, hitPos[2]],
            clash.npcReactionCallout,
            "callout",
            renderer.camera
          );
        }
        renderer.triggerImpactFeedback(isBig ? 0.14 : 0.06, false);
        hud.appendChat(
          `[HIT] Dealt ${clash.npcTookDamage.toLocaleString()} DMG to ${clash.npcPose.name} (${clash.npcPose.hp.toLocaleString()}/${clash.npcPose.maxHp.toLocaleString()} HP)${clash.npcReactionCallout ? ` · ${clash.npcReactionCallout}` : ""}`,
          "combat"
        );
      }
      if (clash.playerTookDamage > 0) {
        syncPlayerArenaHpBar(clash.playerHp, clash.playerMaxHp);
        const hitPos = clash.playerImpactPos ?? pose.pos;
        const pKind =
          clash.playerHitReaction?.kind === "launch"
            ? "launch"
            : clash.playerHitReaction?.kind === "air_juggle"
              ? "air_juggle"
              : clash.playerHitReaction?.kind === "knockdown" ||
                  clash.playerHitReaction?.kind === "fly_knockdown"
                ? "knockdown"
                : clash.playerHitReaction?.kind === "heavy"
                  ? "heavy"
                  : "hit";
        renderer.skillFx.spawnCombatImpactFx(
          hitPos,
          pKind,
          clash.playerHitType ?? "HT_SWORD_SLASH",
          clash.npcPose.isRight
        );
        damageOverlay.spawnAtWorld(
          hitPos,
          `-${clash.playerTookDamage.toLocaleString()}`,
          "npc-hit",
          renderer.camera
        );
        if (clash.playerReactionCallout) {
          damageOverlay.spawnAtWorld(
            [hitPos[0], hitPos[1] + 58, hitPos[2]],
            clash.playerReactionCallout,
            "callout",
            renderer.camera
          );
        }
        damageOverlay.flashPlayerHit();
        renderer.triggerImpactFeedback(clash.playerTookDamage >= 600 ? 0.2 : 0.1, true);
        hud.appendChat(
          `[DAMAGE] ${clash.npcPose.name} hit you for ${clash.playerTookDamage.toLocaleString()} DMG! (${clash.playerHp.toLocaleString()}/${clash.playerMaxHp.toLocaleString()} HP)${clash.playerReactionCallout ? ` · ${clash.playerReactionCallout}` : ""}`,
          "combat"
        );
      }
      if (clash.npcCastSkillName) {
        if (clash.npcCastFxAction) {
          renderer.skillFx.spawnNpcSkillFx(
            clash.npcCastFxAction,
            clash.npcPose.pos,
            clash.npcPose.tangent,
            clash.npcPose.isRight
          );
        }
        hud.appendChat(
          `[EPIC NPC] ${clash.npcPose.name} activates ${clash.npcCastSkillName}!`,
          "combat"
        );
      }
      if (clash.npcKoTriggered) {
        damageOverlay.spawnAtWorld(clash.npcPose.pos, "KO!", "ko", renderer.camera);
        hud.appendChat(
          `[KO] You defeated ${clash.npcPose.name}! Score: RED ${activeEpicBrain.redScore} - ${activeEpicBrain.blueScore} BLUE`,
          "combat"
        );
      }
      if (clash.playerKoTriggered) {
        damageOverlay.spawnAtWorld(pose.pos, "K.O.!", "ko", renderer.camera);
        pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
        core.resetHitReaction();
        playerHitstunSecs = 0;
        arenaHitstopSecs = 0;
        renderer.setPlayerHitstun(null, -1);
        syncPlayerArenaHpBar(clash.playerMaxHp, clash.playerMaxHp);
        hud.appendChat(
          `[KO] ${clash.npcPose.name} scored a KO! Respawned at Red Team spawn (RED ${activeEpicBrain.redScore} - ${activeEpicBrain.blueScore} BLUE)`,
          "combat"
        );
      }
      if (clash.matchWinner || clash.npcTookDamage > 0 || clash.playerTookDamage > 0 || now - lastEpicHpUiSync >= 140) {
        lastEpicHpUiSync = now;
        pvpArena.syncEpicNpcClash(
          clash.npcPose,
          activeEpicBrain.redScore,
          activeEpicBrain.blueScore,
          clash.matchWinner
        );
      }
    } else if (sparringEpicPose && pose) {
      // Keep sparring partner facing the player, breathing smoothly, and reacting to live 3D Sparring hits!
      sparringEpicPose.isRight = pose.pos[0] >= sparringEpicPose.pos[0];
      sparringEpicPose.animTime += dt;
      if (sparringEpicPose.hitFlashSecs > 0) {
        sparringEpicPose.hitFlashSecs = Math.max(0, sparringEpicPose.hitFlashSecs - dt);
      }
      if (
        sparringStageActive &&
        resolveCurrentEffectiveCombat() &&
        pose.attack_active &&
        pose.hit_triggered &&
        pose.action_seq !== lastSparringHitActionSeq
      ) {
        const dx = sparringEpicPose.pos[0] - pose.pos[0];
        const dy = Math.abs(sparringEpicPose.pos[1] - pose.pos[1]);
        const facingTarget = pose.is_right ? dx >= -65 : dx <= 65;
        const reach = pose.is_special_active ? 320 : 210;
        if (facingTarget && Math.abs(dx) <= reach && dy <= 160) {
          lastSparringHitActionSeq = pose.action_seq;
          const isBig = Boolean(pose.is_special_active);
          const dmg = isBig ? 1480 : 420;
          sparringEpicPose.hitFlashSecs = 0.22;
          const hitPos: [number, number, number] = [
            sparringEpicPose.pos[0],
            sparringEpicPose.pos[1] + 92,
            sparringEpicPose.pos[2],
          ];
          renderer.skillFx.spawnCombatImpactFx(
            hitPos,
            isBig ? "heavy" : "hit",
            "HT_SWORD_SLASH",
            pose.is_right
          );
          damageOverlay.spawnAtWorld(
            hitPos,
            `${dmg.toLocaleString()}${isBig ? "!" : ""}`,
            isBig ? "player-crit" : "player-hit",
            renderer.camera
          );
          renderer.triggerImpactFeedback(isBig ? 0.12 : 0.05, false);
          if (!isBig) {
            input.queueMpDelta(14);
          }
        }
      }
      renderer.epicNpc.update(sparringEpicPose, dt);
    }

      if (sparringStageActive && pose && resolveCurrentEffectiveCombat()) {
      if (pose.mp < pose.max_mp && !pose.is_special_active) {
        input.queueMpDelta(16 * dt);
      }
      dynamicSkillRotator.syncPose(pose, dt);
      touchControls.updateDynamicSkills(dynamicSkillRotator.getSnapshots());
    }

    // Tick Singular-Difficulty Dungeon Queue & Live Dungeon Combat / Stage Progression!
    dungeonCtrl.tick(dt);
    if (activeDungeonRuntime && pose) {
      if (resolveCurrentEffectiveCombat()) {
        if (pose.mp < pose.max_mp && !pose.is_special_active) {
          input.queueMpDelta(14 * dt);
        }
        dynamicSkillRotator.syncPose(pose, dt);
        touchControls.updateDynamicSkills(dynamicSkillRotator.getSnapshots());
      }
      const mobBones = renderer.dungeonMobs.sampleLiveMobBoneHitboxes();
      const dgRes = activeDungeonRuntime.tick(dt, pose, {
        heroId: activeCharacterProfile?.id,
        weaponTipWorldPosCm: renderer.getPlayerWeaponTipWorldPosCm(),
        mobBoneOverrides: mobBones,
      });

      if (dgRes.playerHitReaction) {
        const hitPose = core.applyHitReaction(dgRes.playerHitReaction);
        if (hitPose) pose = hitPose;
      }
      if (dgRes.playerHitFlash) {
        syncPlayerArenaHpBar(dgRes.playerHp, dgRes.playerMaxHp);
        damageOverlay.flashPlayerHit();
        renderer.triggerImpactFeedback(0.12, true);
      }
      let impactFxSpawnedThisFrame = 0;
      let maxMobShakeAmp = 0;
      let mpGainThisFrame = 0;
      for (const imp of dgRes.impacts) {
        const hitType = imp.hitType ?? "HT_SWORD_SLASH";
        const defSurf = imp.defenderHittedType ?? "HTD_MEAT";
        // Authentic KOG DamageSound.lua surface hit SFX + mob hurt/die vocal cues
        dungeonAudio.playHitSound(hitType, defSurf, imp.isCrit);
        if (imp.target === "mob" && imp.mobNpcId !== undefined) {
          if (imp.killed) {
            dungeonAudio.playMobDie(imp.mobNpcId);
          } else {
            dungeonAudio.playMobHurt(imp.mobNpcId);
          }
        }
        // Budget cap: max 2 3D impact FX meshes per frame + 40ms burst throttle so multi-mob AoE hits stay 60+ FPS!
        if (impactFxSpawnedThisFrame < 2 && (now - lastDungeonImpactFxAt >= 40 || imp.isSpecial)) {
          renderer.skillFx.spawnCombatImpactFx(
            imp.pos,
            imp.isSpecial ? "heavy" : "hit",
            hitType,
            pose.is_right
          );
          impactFxSpawnedThisFrame += 1;
          lastDungeonImpactFxAt = now;
        }
        damageOverlay.spawnAtWorld(
          imp.pos,
          imp.target === "player"
            ? `-${imp.damage.toLocaleString()}`
            : `${imp.damage.toLocaleString()}${imp.isCrit ? "!" : ""}`,
          imp.target === "player" ? "npc-hit" : imp.isCrit ? "player-crit" : "player-hit",
          renderer.camera
        );
        if (imp.target === "mob") {
          maxMobShakeAmp = Math.max(maxMobShakeAmp, imp.isSpecial ? 0.12 : 0.045);
          if (!imp.isSpecial) mpGainThisFrame += 10;
        }
      }
      for (const cue of dgRes.mobSoundCues) {
        dungeonAudio.playMobCueFile(cue.filename);
      }
      if (maxMobShakeAmp > 0) {
        renderer.triggerImpactFeedback(maxMobShakeAmp, false);
      }
      if (mpGainThisFrame > 0) {
        input.queueMpDelta(mpGainThisFrame);
      }
      for (const drop of dgRes.pickedUpDrops) {
        damageOverlay.spawnAtWorld(drop.pos, drop.label, "callout", renderer.camera);
        if (drop.kind === "mp_orb") input.queueMpDelta(drop.amount);
        else if (drop.kind === "hp_orb") syncPlayerArenaHpBar(dgRes.playerHp, dgRes.playerMaxHp);
      }

      renderer.dungeonMobs.update({
        mobs: dgRes.mobs,
        projectiles: dgRes.projectiles,
        drops: dgRes.drops,
        activeCurtainLines: dgRes.activeCurtainLineIndices,
        segments: activeStageLineMap,
        exitPortalPos: dgRes.exitPortalPos,
        dt,
        camera: renderer.camera,
        onMobDissolve: (posCm, isBoss) => {
          renderer.skillFx.spawnCombatImpactFx(
            posCm,
            isBoss ? "knockdown" : "air_juggle",
            "HT_KICK_SLASH",
            true
          );
        },
      });

      if (
        now - lastDungeonHudSync >= 90 ||
        dgRes.subStageCleared ||
        Boolean(dgRes.stageNotice)
      ) {
        lastDungeonHudSync = now;
        dungeonCtrl.syncLiveRunHud({
          def: activeDungeonRuntime.dungeon,
          stageIdx: dgRes.stageIdx,
          subStageIdx: dgRes.subStageIdx,
          elapsedSecs: dgRes.elapsedSecs,
          clearedNodes: dgRes.clearedNodes,
          goDirection: dgRes.goDirection,
          bossMob: dgRes.bossMob,
          readiness: dgRes.readiness,
          spawnGraceRemainingSecs: dgRes.spawnGraceRemainingSecs,
          stageNotice: dgRes.stageNotice,
        });
      }

      if (dgRes.pendingTransition && !dungeonTransitionInFlight) {
        const tr = dgRes.pendingTransition;
        if (tr.kind === "sub_stage") {
          dungeonTransitionInFlight = true;
          const rtRef = activeDungeonRuntime;
          const next = rtRef.enterSubStageInSameWorld(tr.nextSubStageIdx);
          const subBossMob = next.mobs.find((m) => m.isBoss || m.isSubBoss) ?? null;
          const subBossNpcId = subBossMob?.npcId ?? null;
          dungeonAudio.prewarmHitAndMobSfx(next.mobs.map((m) => m.npcId));
          if (next.spawnPos && pose) {
            const dMove = Math.hypot(
              pose.pos[0] - next.spawnPos[0],
              pose.pos[1] - next.spawnPos[1],
              pose.pos[2] - next.spawnPos[2]
            );
            if (dMove > 1400) {
              activeStageSpawn = [...next.spawnPos];
              pose = core.loadLineMap(activeStageWorldId, activeStageLineMap, activeStageSpawn);
              core.resetHitReaction();
              renderer.snapCameraToNextFrame();
            }
          }
          const mobsManifest = dungeonLazyLoader.getCachedMobsManifest();
          const syncPromise = mobsManifest
            ? renderer.dungeonMobs.syncSubStageMobs(next.mobs, mobsManifest.mobs)
            : Promise.resolve();
          void syncPromise
            .then(() => {
              if (activeDungeonRuntime === rtRef) {
                rtRef.markStageAssetsReady();
                if (subBossNpcId !== null) {
                  dungeonAudio.playMobIntro(subBossNpcId);
                }
                dungeonCtrl.syncLiveRunHud({
                  def: rtRef.dungeon,
                  stageIdx: rtRef.stageIdx,
                  subStageIdx: rtRef.subStageIdx,
                  elapsedSecs: dgRes.elapsedSecs,
                  clearedNodes: dgRes.clearedNodes,
                  goDirection: "none",
                  bossMob: subBossMob,
                  readiness: rtRef.readiness,
                  spawnGraceRemainingSecs: 0,
                  stageNotice: subBossMob ? `⚠️ ${subBossMob.name} appeared!` : null,
                });
              }
            })
            .finally(() => {
              dungeonTransitionInFlight = false;
            });
          hud.appendChat(
            `[DUNGEON] Advanced to Stage ${dgRes.stageIdx + 1} · Room ${tr.nextSubStageIdx + 1}${subBossMob ? ` — ${subBossMob.name} appeared!` : ""}`,
            "combat"
          );
        } else if (tr.kind === "stage") {
          dungeonTransitionInFlight = true;
          const rtRef = activeDungeonRuntime;
          void loadDungeonStageWorld(rtRef, tr.nextStageIdx, tr.nextSubStageIdx)
            .catch((err) => hud.appendChat(`[DUNGEON] Stage transition error: ${err instanceof Error ? err.message : String(err)}`, "system"))
            .finally(() => {
              dungeonTransitionInFlight = false;
            });
        } else if (tr.kind === "dungeon_clear") {
          uiSfx.play("unlock");
          dungeonCtrl.showClearScorecard(tr.scorecard);
          hud.appendChat(
            `[DUNGEON CLEAR] ${tr.scorecard.dungeonName} — Rank ${tr.scorecard.overallGrade} (${tr.scorecard.clearTimeSecs}s · +${tr.scorecard.totalExp.toLocaleString()} EXP · +${tr.scorecard.totalEd.toLocaleString()} ED)!`,
            "combat"
          );
        }
      }
    }

    renderer.update(pose, dt, inHitstop);

    // Project 3D Town / Rest Area / Guild Hall NPC overhead nameplates AFTER renderer.update()
    // so camera matrices are current (zero 1-frame lag, O(1) house_id lookup)
    const suppressNpcUi =
      inLobby ||
      Boolean(activeEpicBrain) ||
      Boolean(activeDungeonRuntime) ||
      zoneTransitionInFlight ||
      modalBlocked ||
      Boolean(activePromptPortal) ||
      sparringCtrl.state.inActiveStage ||
      document.body.classList.contains("boutique-open") ||
      document.body.classList.contains("pvp-active");
    const vpSize = renderer.getViewportSize();
    const npcSample = renderer.townNpcs.sampleProximityAndPlates(
      pose.pos,
      renderer.camera,
      vpSize.width,
      vpSize.height
    );
    npcDialog.syncFrame(
      npcSample.nearestInRange,
      npcSample.plates,
      (hid) => renderer.townNpcs.getPlacementByHouseId(hid) ?? undefined,
      suppressNpcUi
    );

    if (posePicker.isVisible()) {
      const studioOpen = document.body.classList.contains("boutique-open");
      if (!studioOpen && (Math.abs(pose.vel[0]) > 15 || !pose.on_ground || !pose.anim_loop)) {
        posePicker.close();
      } else {
        posePicker.syncAnchor(renderer.getPlayerScreenAnchor());
      }
    }
    if (mountPosePopover.isOpen()) {
      const studioOpen = document.body.classList.contains("boutique-open");
      if (studioOpen || !companionState.isMounted() || Math.abs(pose.vel[0]) > 15 || !pose.on_ground) {
        mountPosePopover.close();
      } else {
        mountPosePopover.updateAnchor(renderer.getPlayerScreenAnchor());
      }
    }
    skillAudio.update(pose);
    hud.update(pose, dt);
    const headAnchor = hud.isWindowOpen("win-sparring")
      ? sparringCtrl.getPlayerHeadAnchor()
      : renderer.getPlayerScreenAnchor();
    hud.syncHeadBubble(headAnchor, dt);
    petEmotePopover.updateAnchor(renderer.getPetScreenAnchor(), dt);
    touchControls.update(pose);

    if (
      worldClient.connected &&
      pose &&
      !activeEpicBrain &&
      !activeDungeonRuntime
    ) {
      const animState = !pose.on_ground
        ? "jump"
        : Math.hypot(pose.vel[0], pose.vel[2]) > 15
          ? "run"
          : "wait";
      const curClip = renderer.getActiveClipName();
      const isLocomotionClip = !curClip || /^(wait2?|idle|walk|dash|jump|dashjump)/i.test(curClip);
      const syncedPoseClip = animState === "wait" && !isLocomotionClip ? curClip : null;
      worldClient.sendMovement(pose.pos, pose.vel, pose.is_right, animState, syncedPoseClip);
    }

    frames += 1;
    if (now - fpsWindow >= 500) {
      fps = Math.round((frames * 1000) / (now - fpsWindow));
      frames = 0;
      fpsWindow = now;
      poseLine.innerHTML = `Line <b>#${pose.line_index}</b> · <b>${pose.anim_clip}</b>`;
      perfLine.innerHTML = `<b>${fps}</b> FPS`;
    }

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

bootstrap().catch(async (err) => {
  bootBadge.textContent = "ERROR";
  bootBadge.className = "el-status-pill";
  console.error(err);
  // Stale-build self-healing: if a newer client build shipped while this tab held stale HTML/JS,
  // purge caches and reload once automatically instead of stranding the player on an error screen.
  try {
    const ver = await checkForNewerClientVersion();
    if (ver.stale && ver.latestBuildId && typeof window !== "undefined") {
      const guardKey = "heav3ns_boot_err_reloaded_build";
      if (window.sessionStorage?.getItem(guardKey) !== ver.latestBuildId) {
        window.sessionStorage?.setItem(guardKey, ver.latestBuildId);
        await purgeStaleBrowserCaches();
        window.location.replace(buildReloadUrlForVersion(window.location.href, ver.latestBuildId));
        return;
      }
    }
  } catch {
    // Fall through to visible retry banner
  }
  titleMenuRef?.setBootError("Unable to enter HEAV3NS right now. Please try again.");
});

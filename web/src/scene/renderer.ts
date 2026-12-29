/**
 * Three.js WebGL2 Presentation Renderer for HEAV3NS-CLIENT.
 * Renders real Ruben Village (.Y -> GLB), authentic 2.5D LineMap rail overlay,
 * 7-part modular Elsword Swordman (.X + 68-bone KSM + 31 real KAC field/combat/skill clips),
 * and 15 real original KOG 3D skill effect GLBs (zero placeholder primitive geometry).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CharacterRuntimeProfile } from "../characters/types";
import type { EquipSlotId, InventoryItem } from "../inventory/types";
import type { IdlePoseController } from "../poses/idlePoseController";
import type { LineSegmentInput, PlayerPose } from "../wasm/coreBridge";
import {
  applyElswordCharacterShader,
  createContactShadowMesh,
  disposeShadedObjectTree,
  type ElswordShaderGlobals,
} from "./characterShaders";
import { AnimeCharacterLifeRig } from "./animeFaceRig";
import { SecondarySpringPhysicsRig } from "./secondarySpringPhysics";
import { EquipmentVisualManager, type GearManifest } from "./equipmentVisuals";
import type { BoxVolume25D } from "../pvp/combatHitbox";
import { EpicNpcVisualController } from "../pvp/epicNpc/epicNpcRenderer";
import { DungeonMobVisualManager } from "./dungeonMobRenderer";
import { FieldZoomController, type FieldZoomSnapshot } from "./cameraZoom";
import { compute25DCharacterYaw } from "./orientation";
import { buildGraphicNovelEnvironment } from "./rendering/environmentBuilder";
import { AtmosphereEngine } from "./atmosphereEngine";
import {
  computeBoutiqueFallbackSafeRect,
  computeShowcaseCameraFraming,
  type ShowcaseSafeRect,
} from "./showcaseFraming";
import { GraphicNovelLightingRig } from "./rendering/lightingRig";
import {
  AdaptiveFrameGovernor,
  probeWebGLCapabilities,
  resolveRenderQualityProfile,
  type RenderQualityProfile,
  type RenderQualityTier,
  type WebGLDeviceCaps,
} from "./rendering/qualityProfile";
import { RenderTelemetryTracker, type RenderTelemetrySnapshot } from "./rendering/renderTelemetry";
import { WorldGroundConformer } from "./worldGroundConformer";
import { WorldPortalVisuals } from "./worldPortals";
import { WorldBannerReplacer } from "./worldEffects";
import { TownNpcManager } from "./townNpcManager";
import { RemotePlayerManager } from "./remotePlayerManager";
import { CompanionManager, type PetScreenAnchor } from "./companionManager";
import type { PortalSide, WorldPortalPoint } from "../worlds/worldGraph";
import { SkillFxManager, type FxManifest } from "./skillFxManager";

export interface WorldAtmosphereOptions {
  skyColor?: string;
  fogColor?: string;
  fogNear?: number;
  fogFar?: number;
}

export interface WorldSpawnMarker {
  pos: [number, number, number];
  team: "red" | "blue";
}

function disposeWorldTree(root: THREE.Object3D): void {
  const seenMats = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      if (!mat || seenMats.has(mat)) continue;
      seenMats.add(mat);
      const std = mat as THREE.MeshStandardMaterial;
      if (std.map && !seenTex.has(std.map)) {
        seenTex.add(std.map);
        // Never dispose shared cached textures owned by WorldBannerReplacer across zone transitions
        if (!std.map.userData?.sharedCachedTexture) {
          std.map.dispose();
        }
      }
      mat.dispose();
    }
  });
}

export class ElswordRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly skillFx: SkillFxManager;
  public readonly epicNpc: EpicNpcVisualController;
  public readonly dungeonMobs: DungeonMobVisualManager;
  public readonly townNpcs: TownNpcManager;
  public readonly remotePlayers: RemotePlayerManager;
  public readonly companions: CompanionManager;
  public readonly equipmentVisuals: EquipmentVisualManager;
  private readonly lifeRig = new AnimeCharacterLifeRig();
  private readonly springRig = new SecondarySpringPhysicsRig();
  public readonly lightingRig: GraphicNovelLightingRig;
  public readonly atmosphere = new AtmosphereEngine(true);
  public readonly shaderGlobals: ElswordShaderGlobals;
  public readonly telemetry = new RenderTelemetryTracker();
  public readonly adaptiveGovernor = new AdaptiveFrameGovernor();
  public readonly deviceCaps: WebGLDeviceCaps;
  public qualityProfile: RenderQualityProfile;
  private forcedQualityTier?: RenderQualityTier;
  private adaptiveFramesSinceEval = 0;
  private contextLost = false;
  private contextLostCount = 0;
  private readonly onResizeBound: () => void;
  private readonly onContextLostBound: (ev: Event) => void;
  private readonly onContextRestoredBound: () => void;
  private readonly onVisibilityChangeBound: () => void;
  private readonly loader = new GLTFLoader();
  private readonly worldScale: number;
  private readonly maxAnisotropy: number;

  private contactShadow: THREE.Mesh | null = null;
  private lastGroundY = 0.68;

  private worldRoot: THREE.Group | null = null;
  private readonly worldGlbCache = new Map<string, ArrayBuffer>();
  private readonly worldGlbPrefetchInFlight = new Map<string, Promise<void>>();
  private readonly pinnedWorldKeys = new Set<string>(["ruben_village"]);
  private readonly maxCachedWorldGlbs = 5;
  private activeWorldKey = "ruben_village";
  private activeWorldIsArena = false;
  private worldLoadSeq = 0;
  private readonly worldPortals: WorldPortalVisuals;
  private readonly worldBanners = new WorldBannerReplacer();
  private readonly groundConformer = new WorldGroundConformer();
  private visualFootOffsetY = 0;

  private playerRoot: THREE.Group | null = null;
  private activeProfile: CharacterRuntimeProfile | null = null;
  private activeCharacterId = "";
  private readonly characterGlbCache = new Map<string, ArrayBuffer>();
  private inFlightCharacter: { id: string; promise: Promise<string[]> } | null = null;
  private characterLoadSeq = 0;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  public clipNames: string[] = [];
  private activeClip = "";
  private activeActionSeq = -1;
  private overrideClip: string | null = null;
  private hitstunClip: string | null = null;
  private hitstunSeq = -1;
  private lastPlayedHitstunSeq = -1;
  private poseController: IdlePoseController | null = null;
  private lastPoseSeq = -1;
  private pvpCombatActive = false;
  public readonly fieldZoom = new FieldZoomController();
  private lastCameraDist = 9.5;
  private lineMapGroup: THREE.Group | null = null;

  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private prevCamNormal = { x: 0, z: 1 };
  private readonly tmpTargetCam = new THREE.Vector3();
  private readonly tmpTargetLook = new THREE.Vector3();
  private readonly tmpProjFoot = new THREE.Vector3();
  private readonly tmpProjChest = new THREE.Vector3();
  private readonly tmpProjHead = new THREE.Vector3();
  private camInit = false;
  private shakeAmp = 0;
  private shakeTimer = 0;
  private skillCamPulseSecs = 0;
  private skillCamPulsePeak = 0;
  private boutiqueActive = false;
  private boutiqueZoom: "full" | "closeup" = "full";
  private boutiqueYawOffset = 0.28;
  private boutiqueAwakened = false;
  private boutiqueViewOffsetApplied = false;
  private boutiqueLastRectPollMs = 0;
  private boutiqueCachedSafeRect: ShowcaseSafeRect | null = null;

  private auraObj: THREE.Object3D | null = null;
  private auraLight: THREE.PointLight | null = null;
  private playerHitFlashSecs = 0;
  private hitboxDebugGroup: THREE.Group | null = null;
  private hitboxWireMeshes: {
    playerHurt: THREE.LineSegments;
    npcHurt: THREE.LineSegments;
    playerHit: THREE.LineSegments;
    npcHit: THREE.LineSegments;
  } | null = null;

  public onActionStarted: ((clipName: string) => void) | null = null;
  public onContextLost: (() => void) | null = null;
  public onContextRestored: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement, worldScale = 0.01, stagingAssetBase = "/staging/assets") {
    this.worldScale = worldScale;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.telemetry.attachShaderDiagnostics(this.renderer);
    this.deviceCaps = probeWebGLCapabilities(this.renderer);
    this.qualityProfile = resolveRenderQualityProfile(this.deviceCaps);

    this.renderer.setPixelRatio(this.qualityProfile.effectiveDpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = this.qualityProfile.shadowType;
    this.maxAnisotropy = this.qualityProfile.maxAnisotropy;

    this.scene = new THREE.Scene();
    // Authentic Ruben Village sky/fog tint from ruben_village.lua SetFogWorld(0.757, 0.949, 0.902)
    this.scene.background = new THREE.Color(0x9be2e8);
    this.scene.fog = new THREE.Fog(0xc1f2e6, 58.0, 265.0);

    const isCompactViewport = window.innerWidth <= 1024 || window.innerHeight <= 540;
    this.camera = new THREE.PerspectiveCamera(
      isCompactViewport ? 48 : 45,
      window.innerWidth / window.innerHeight,
      0.2,
      500
    );

    // Centralized graphic-novel lighting rig with light-space texel-snapped directional shadow camera
    this.lightingRig = new GraphicNovelLightingRig(this.scene, this.qualityProfile);
    this.atmosphere.attachScene(this.scene, {
      hemi: this.lightingRig.hemiLight,
      dir: this.lightingRig.sunLight,
      rim: this.lightingRig.fillLight,
    });
    this.shaderGlobals = this.lightingRig.shaderGlobals;
    this.skillFx = new SkillFxManager(
      this.scene,
      undefined,
      this.shaderGlobals,
      this.maxAnisotropy
    );
    this.skillFx.setMaxActiveFx(this.qualityProfile.maxActiveFx);
    this.worldPortals = new WorldPortalVisuals(this.scene, this.worldScale);
    this.townNpcs = new TownNpcManager(
      this.scene,
      this.shaderGlobals,
      this.maxAnisotropy,
      this.worldScale,
      stagingAssetBase
    );
    this.remotePlayers = new RemotePlayerManager(
      this.scene,
      this.shaderGlobals,
      this.maxAnisotropy,
      this.worldScale,
      stagingAssetBase
    );
    this.companions = new CompanionManager(
      this.scene,
      this.shaderGlobals,
      this.maxAnisotropy,
      this.worldScale,
      stagingAssetBase
    );
    this.epicNpc = new EpicNpcVisualController(
      this.scene,
      this.shaderGlobals,
      this.maxAnisotropy,
      this.worldScale
    );
    this.dungeonMobs = new DungeonMobVisualManager(
      this.scene,
      this.shaderGlobals,
      this.maxAnisotropy,
      this.worldScale
    );
    this.equipmentVisuals = new EquipmentVisualManager(this.shaderGlobals, this.maxAnisotropy);

    this.onContextLostBound = (ev: Event) => {
      ev.preventDefault();
      this.contextLost = true;
      this.contextLostCount += 1;
      this.onContextLost?.();
    };
    this.onContextRestoredBound = () => {
      this.contextLost = false;
      this.adaptiveGovernor.reset();
      this.adaptiveFramesSinceEval = 0;
      this.applyQualityProfile(resolveRenderQualityProfile(this.deviceCaps, this.forcedQualityTier));
      this.renderer.shadowMap.needsUpdate = true;
      this.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.material) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (mat) mat.needsUpdate = true;
        }
      });
      this.snapCameraToNextFrame();
      this.onContextRestored?.();
    };
    this.onResizeBound = () => this.handleViewportResize();
    this.onVisibilityChangeBound = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        this.adaptiveFramesSinceEval = 0;
      }
    };

    canvas.addEventListener("webglcontextlost", this.onContextLostBound, false);
    canvas.addEventListener("webglcontextrestored", this.onContextRestoredBound, false);
    window.addEventListener("resize", this.onResizeBound);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisibilityChangeBound);
    }
  }

  public isContextLost(): boolean {
    return this.contextLost;
  }

  /** Releases all GPU buffers, textures, DOM overlays, and window/canvas listeners cleanly. */
  public dispose(): void {
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("webglcontextlost", this.onContextLostBound);
    canvas.removeEventListener("webglcontextrestored", this.onContextRestoredBound);
    window.removeEventListener("resize", this.onResizeBound);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.onVisibilityChangeBound);
    }
    this.remotePlayers.dispose();
    this.townNpcs.dispose();
    this.worldPortals.clear();
    this.worldBanners.dispose();
    if (this.worldRoot) {
      this.scene.remove(this.worldRoot);
      disposeWorldTree(this.worldRoot);
      this.worldRoot = null;
    }
    if (this.playerRoot) {
      this.springRig.detach();
      this.lifeRig.dispose();
      disposeShadedObjectTree(this.playerRoot);
      this.playerRoot = null;
    }
    if (this.contactShadow) {
      this.scene.remove(this.contactShadow);
      this.contactShadow.geometry.dispose();
      const mat = this.contactShadow.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
      this.contactShadow = null;
    }
    if (this.lineMapGroup) {
      this.scene.remove(this.lineMapGroup);
      disposeWorldTree(this.lineMapGroup);
      this.lineMapGroup = null;
    }
    this.renderer.dispose();
  }

  private cachedCanvasRect: { left: number; top: number; width: number; height: number } | null = null;

  private getCachedCanvasRect(): { left: number; top: number; width: number; height: number } {
    if (!this.cachedCanvasRect) {
      const r = this.renderer.domElement.getBoundingClientRect();
      this.cachedCanvasRect = {
        left: r.left,
        top: r.top,
        width: r.width > 0 ? r.width : window.innerWidth || 1280,
        height: r.height > 0 ? r.height : window.innerHeight || 720,
      };
    }
    return this.cachedCanvasRect;
  }

  /** Returns cached viewport dimensions (0 forced layout queries on the 60 FPS frame loop). */
  public getViewportSize(): { width: number; height: number } {
    const r = this.getCachedCanvasRect();
    return { width: r.width, height: r.height };
  }

  private async fetchArrayBufferWithRetry(url: string, label: string): Promise<ArrayBuffer> {
    let lastStatus = 0;
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const resp = await fetch(url);
        if (resp.ok) {
          return await resp.arrayBuffer();
        }
        lastStatus = resp.status;
        if (resp.status !== 408 && resp.status !== 429 && resp.status < 500) {
          break;
        }
      } catch (err) {
        lastErr = err;
      }
      if (attempt === 0) {
        await new Promise<void>((r) => setTimeout(r, 240));
      }
    }
    if (lastStatus > 0) {
      throw new Error(`Failed to fetch ${label}: ${url} (${lastStatus})`);
    }
    throw lastErr instanceof Error ? lastErr : new Error(`Failed to fetch ${label}: ${url}`);
  }

  private handleViewportResize(): void {
    this.cachedCanvasRect = null;
    this.deviceCaps.viewportWidth = window.innerWidth;
    this.deviceCaps.viewportHeight = window.innerHeight;
    this.deviceCaps.devicePixelRatio = window.devicePixelRatio || 1;
    this.adaptiveGovernor.reset();
    this.adaptiveFramesSinceEval = 0;
    this.applyQualityProfile(resolveRenderQualityProfile(this.deviceCaps, this.forcedQualityTier));
  }

  private applyQualityProfile(next: RenderQualityProfile): void {
    this.qualityProfile = next;
    this.renderer.setPixelRatio(next.effectiveDpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    if (this.renderer.shadowMap.type !== next.shadowType) {
      this.renderer.shadowMap.type = next.shadowType;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.lightingRig.applyQualityProfile(next);
    this.skillFx.setMaxActiveFx(next.maxActiveFx);

    const compact = window.innerWidth <= 1024 || window.innerHeight <= 540;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    const isArena = this.activeWorldKey !== "ruben_village";
    const rig = this.fieldZoom.tick(0, {
      compact,
      isPvp: isArena || this.pvpCombatActive,
      isBoutique: this.boutiqueActive,
    });
    this.camera.fov = this.boutiqueActive ? (compact ? 48 : 45) : rig.fovDeg;
    if (!this.boutiqueActive && this.boutiqueViewOffsetApplied) {
      this.camera.clearViewOffset();
      this.boutiqueViewOffsetApplied = false;
    }
    this.boutiqueCachedSafeRect = null;
    this.boutiqueLastRectPollMs = 0;
    this.cachedCanvasRect = {
      left: 0,
      top: 0,
      width: window.innerWidth || 1280,
      height: window.innerHeight || 720,
    };
    this.camera.updateProjectionMatrix();
  }

  /** Allows manual or automated QA switching across desktop/tablet/mobile quality tiers at runtime. */
  setQualityTier(tier?: RenderQualityTier): RenderQualityProfile {
    this.forcedQualityTier = tier;
    this.adaptiveGovernor.reset();
    this.adaptiveFramesSinceEval = 0;
    this.applyQualityProfile(resolveRenderQualityProfile(this.deviceCaps, tier));
    return this.qualityProfile;
  }

  getTelemetry(): RenderTelemetrySnapshot {
    const adaptiveEnabled = !this.forcedQualityTier && !this.boutiqueActive && !this.contextLost;
    return this.telemetry.getSnapshot(
      this.renderer,
      this.deviceCaps,
      this.qualityProfile,
      this.lightingRig.shadowTexelSize,
      this.skillFx.getActiveFxCount(),
      {
        adaptiveResolution: this.adaptiveGovernor.getSnapshot(adaptiveEnabled),
        contextLost: this.contextLost,
        contextLostCount: this.contextLostCount,
      }
    );
  }

  async loadSkillEffects(
    baseUrl = "/staging/assets",
    preloadHeroId?: string | null
  ): Promise<FxManifest> {
    const manifest = await this.skillFx.loadFromManifest(baseUrl, {
      preloadHeroId: preloadHeroId ?? null,
    });
    if (manifest.slash_trace) {
      this.epicNpc.configureSlashTrace(manifest.slash_trace, baseUrl);
    }
    // Attach real extracted DownEffect_ShockWave.X crimson aura mesh to playerRoot when ready
    if (this.playerRoot && !this.auraObj && this.skillFx.hasTemplate("shockwave")) {
      this.attachRealAwakeningAura();
    }
    return manifest;
  }

  async preloadHeroSkillEffects(heroId: string): Promise<void> {
    await this.skillFx.preloadHeroFx(heroId);
    if (this.playerRoot && !this.auraObj && this.skillFx.hasTemplate("shockwave")) {
      this.attachRealAwakeningAura();
    }
  }

  getPlayerWeaponTipWorldPosCm(): [number, number, number] | null {
    return this.skillFx.getWeaponTipWorldPosCm();
  }

  async loadGearManifest(baseUrl = "/staging/assets"): Promise<GearManifest | null> {
    return this.equipmentVisuals.loadManifest(baseUrl);
  }

  mergeGearManifestEntries(entries: Record<string, import("./equipmentVisuals").GearManifestEntry>): void {
    this.equipmentVisuals.mergeManifestEntries(entries);
  }

  async syncEquippedVisuals(equipped: Partial<Record<EquipSlotId, InventoryItem>>): Promise<void> {
    await this.equipmentVisuals.syncEquipped(equipped);
  }

  async setEquipmentPreviewOverlay(
    preview: Partial<Record<EquipSlotId, InventoryItem>> | null
  ): Promise<void> {
    await this.equipmentVisuals.setPreviewOverlay(preview);
  }

  async clearEquipmentPreviewOverlay(): Promise<void> {
    await this.equipmentVisuals.clearPreviewOverlay();
  }

  /** Enables or exits Live 3D Dress-Up Boutique camera framing & 360° turntable rotation. */
  public setBoutiqueMode(active: boolean): void {
    this.boutiqueActive = active;
    this.townNpcs.setVisible(!active);
    this.remotePlayers.setVisible(!active && !this.pvpCombatActive);
    this.fieldZoom.setBoutiqueLocked(active);
    this.boutiqueCachedSafeRect = null;
    this.boutiqueLastRectPollMs = 0;
    const compact = window.innerWidth <= 1024 || window.innerHeight <= 540;
    if (active) {
      this.boutiqueZoom = "full";
      this.boutiqueYawOffset = 0.24;
      this.boutiqueAwakened = false;
      const baseFov = compact ? 48 : 45;
      if (Math.abs(this.camera.fov - baseFov) > 0.01) {
        this.camera.fov = baseFov;
        this.camera.updateProjectionMatrix();
      }
    } else {
      this.boutiqueAwakened = false;
      this.forceClipPreview(null);
      if (this.boutiqueViewOffsetApplied) {
        this.camera.clearViewOffset();
        this.camera.updateProjectionMatrix();
        this.boutiqueViewOffsetApplied = false;
      }
    }
  }

  private resolveBoutiqueSafeRect(vw: number, vh: number): ShowcaseSafeRect {
    const now = performance.now();
    if (!this.boutiqueCachedSafeRect || now - this.boutiqueLastRectPollMs > 180) {
      this.boutiqueLastRectPollMs = now;
      if (typeof document !== "undefined") {
        const pad = document.querySelector<HTMLElement>('[data-spin-pad="1"]');
        if (pad) {
          const r = pad.getBoundingClientRect();
          if (r.width >= 90 && r.height >= 90) {
            this.boutiqueCachedSafeRect = {
              x: r.left,
              y: r.top,
              width: r.width,
              height: r.height,
            };
          }
        }
      }
    }
    return this.boutiqueCachedSafeRect ?? computeBoutiqueFallbackSafeRect(vw, vh);
  }

  public setBoutiqueZoom(zoom: "full" | "closeup"): void {
    this.boutiqueZoom = zoom;
  }

  public setBoutiqueAwakened(awakened: boolean): void {
    this.boutiqueAwakened = awakened;
  }

  public spinBoutiqueCharacter(deltaRad: number): void {
    if (!this.boutiqueActive) return;
    this.boutiqueYawOffset += deltaRad;
  }

  public resetBoutiqueCamera(): void {
    this.boutiqueZoom = "full";
    this.boutiqueYawOffset = 0.28;
  }

  public getBoutiqueCameraState(): {
    active: boolean;
    zoom: "full" | "closeup";
    yawOffset: number;
    awakened: boolean;
  } {
    return {
      active: this.boutiqueActive,
      zoom: this.boutiqueZoom,
      yawOffset: this.boutiqueYawOffset,
      awakened: this.boutiqueAwakened,
    };
  }

  private attachRealAwakeningAura(): void {
    if (!this.playerRoot) return;
    const built = this.skillFx.createMeshClone("shockwave", 0xff2a3c, 0.72);
    if (!built) return;
    // shockwave.glb's Plane02 rest scale at t=0 is 0.0009 (collapsed); sample its animation
    // at t=0.38s so the crimson shockwave ring is fully opened around the character's feet.
    if (built.tpl.animations.length > 0) {
      const m = new THREE.AnimationMixer(built.obj);
      const act = m.clipAction(built.tpl.animations[0]);
      act.play();
      m.setTime(Math.min(0.38, built.tpl.duration * 0.35));
      m.stopAllAction();
      m.uncacheRoot(built.obj);
    }
    built.obj.position.y = 0.08;
    built.obj.scale.set(0.85, 0.65, 0.85);
    built.obj.visible = false;
    this.playerRoot.add(built.obj);
    this.auraObj = built.obj;
  }

  public applyAtmosphere(atmosphere?: WorldAtmosphereOptions): void {
    if (this.activeWorldIsArena) {
      this.atmosphere.setEnabled(false);
      const sky = atmosphere?.skyColor ?? "#9be2e8";
      const fog = atmosphere?.fogColor ?? "#c1f2e6";
      const near = atmosphere?.fogNear ?? 58.0;
      const far = atmosphere?.fogFar ?? 265.0;
      this.scene.background = new THREE.Color(sky);
      this.scene.fog = new THREE.Fog(fog, near, far);
      return;
    }
    this.atmosphere.setEnabled(true);
    this.atmosphere.setZone(this.activeWorldKey || "ruben_village");
  }

  public getActiveWorldKey(): string {
    return this.activeWorldKey;
  }

  public getActiveClipName(): string {
    return this.activeClip;
  }

  public setWorldPortals(portals: readonly WorldPortalPoint[]): void {
    this.worldPortals.setPortals(portals);
    this.pinnedWorldKeys.clear();
    this.pinnedWorldKeys.add(this.activeWorldKey);
    for (const p of portals) {
      this.pinnedWorldKeys.add(p.targetSlug);
    }
    this.evictWorldGlbCache();
  }

  public setPortalApproachHighlight(side: PortalSide | null, progress = 0): void {
    this.worldPortals.setApproachHighlight(side, progress);
  }

  public async loadWorldTownNpcs(worldSlug: string): Promise<number> {
    return this.townNpcs.loadWorldNpcs(
      worldSlug,
      this.groundConformer,
      () => this.activeWorldKey === worldSlug && !this.activeWorldIsArena
    );
  }

  /** Idempotent self-healing town NPC loader safe to invoke on initial world entry & re-entry. */
  public async ensureWorldTownNpcs(worldSlug: string): Promise<number> {
    return this.townNpcs.ensureWorldNpcsLoaded(
      worldSlug,
      this.groundConformer,
      () => this.activeWorldKey === worldSlug && !this.activeWorldIsArena
    );
  }

  public hitTestTownNpcAtClientPoint(clientX: number, clientY: number) {
    return this.townNpcs.hitTestNpcAtClientPoint(
      clientX,
      clientY,
      this.camera,
      this.getCachedCanvasRect() as DOMRect
    );
  }

  public getCachedWorldGlbCount(): number {
    return this.worldGlbCache.size;
  }

  private putWorldGlbCache(worldKey: string, buf: ArrayBuffer): void {
    if (this.worldGlbCache.has(worldKey)) {
      this.worldGlbCache.delete(worldKey);
    }
    this.worldGlbCache.set(worldKey, buf);
    this.evictWorldGlbCache();
  }

  private evictWorldGlbCache(): void {
    if (this.worldGlbCache.size <= this.maxCachedWorldGlbs) return;
    for (const key of this.worldGlbCache.keys()) {
      if (this.worldGlbCache.size <= this.maxCachedWorldGlbs) break;
      if (this.pinnedWorldKeys.has(key)) continue;
      this.worldGlbCache.delete(key);
    }
  }

  /** Silently warms the LRU GLB buffer cache for an adjacent zone so walking through a warp gate is instant. */
  public prefetchWorldGlb(worldKey: string, glbUrl: string): Promise<void> {
    if (this.worldGlbCache.has(worldKey)) {
      // Refresh LRU recency
      const existingBuf = this.worldGlbCache.get(worldKey)!;
      this.worldGlbCache.delete(worldKey);
      this.worldGlbCache.set(worldKey, existingBuf);
      return Promise.resolve();
    }
    const existing = this.worldGlbPrefetchInFlight.get(worldKey);
    if (existing) return existing;
    const job = (async () => {
      try {
        const resp = await fetch(glbUrl);
        if (!resp.ok) return;
        const buf = await resp.arrayBuffer();
        if (!this.worldGlbCache.has(worldKey)) {
          this.putWorldGlbCache(worldKey, buf);
        }
      } catch {
        // Best-effort prefetch; on-demand switchWorldStage will retry if needed
      } finally {
        this.worldGlbPrefetchInFlight.delete(worldKey);
      }
    })();
    this.worldGlbPrefetchInFlight.set(worldKey, job);
    return job;
  }

  async loadWorldGlb(
    buffer: ArrayBuffer,
    worldKey = "ruben_village",
    atmosphere?: WorldAtmosphereOptions,
    expectedSeq?: number,
    isArenaOverride?: boolean
  ): Promise<number> {
    const seq = expectedSeq ?? ++this.worldLoadSeq;
    if (!this.worldGlbCache.has(worldKey)) {
      this.putWorldGlbCache(worldKey, buffer.slice(0));
    }
    const gltf = await this.loader.parseAsync(buffer, "");
    if (seq !== this.worldLoadSeq) return 0;

    if (this.worldRoot) {
      this.scene.remove(this.worldRoot);
      disposeWorldTree(this.worldRoot);
      this.worldRoot = null;
    }

    const { root, stats } = buildGraphicNovelEnvironment(
      gltf.scene,
      this.shaderGlobals,
      this.qualityProfile
    );
    root.name = `World_${worldKey}`;
    this.worldRoot = root;
    this.activeWorldKey = worldKey;
    const isArena = isArenaOverride ?? worldKey !== "ruben_village";
    this.activeWorldIsArena = isArena;
    this.fieldZoom.setPvpLocked(this.pvpCombatActive || isArena);
    if (isArena || this.pvpCombatActive) {
      const compact = window.innerWidth <= 1024 || window.innerHeight <= 540;
      const baseFov = compact ? 48 : 45;
      if (Math.abs(this.camera.fov - baseFov) > 0.01) {
        this.camera.fov = baseFov;
        this.camera.updateProjectionMatrix();
      }
    }
    this.applyAtmosphere(atmosphere);
    this.telemetry.recordWorldStats(stats);
    this.scene.add(root);
    this.worldBanners.applyToWorld(root, this.maxAnisotropy);
    this.groundConformer.buildFromWorldRoot(root);
    this.companions.resetWorldPosition();
    this.visualFootOffsetY = 0;
    this.camInit = false;
    this.prevCamNormal = { x: 0, z: 1 };
    return stats.finalMeshCount;
  }

  /** Resets 2.5D camera smoothing & normal continuity so the next rendered frame snaps cleanly to the active pose. */
  public snapCameraToNextFrame(): void {
    this.visualFootOffsetY = 0;
    this.camInit = false;
    this.prevCamNormal = { x: 0, z: 1 };
  }

  /** Hot-swaps the active 3D stage (Towns, Rest Areas, Hamel Ship, or PvP Arena) with full GPU disposal & caching. */
  async switchWorldStage(
    worldKey: string,
    glbUrl: string,
    segments: LineSegmentInput[],
    options?: {
      atmosphere?: WorldAtmosphereOptions;
      spawnMarkers?: WorldSpawnMarker[];
      isArena?: boolean;
    }
  ): Promise<{ meshCount: number; fromCache: boolean }> {
    const seq = ++this.worldLoadSeq;
    // Synchronously clear previous stage's Town NPCs & remote players so entities NEVER leak into arenas, ships, or new zones
    this.townNpcs.clear();
    if (options?.isArena) {
      this.remotePlayers.setVisible(false);
    } else {
      this.remotePlayers.clearAll();
      this.remotePlayers.setVisible(!this.boutiqueActive);
    }
    let buf = this.worldGlbCache.get(worldKey);
    if (!buf) {
      const inflight = this.worldGlbPrefetchInFlight.get(worldKey);
      if (inflight) {
        await inflight;
        buf = this.worldGlbCache.get(worldKey);
      }
    }
    const fromCache = Boolean(buf);
    if (!buf) {
      buf = await this.fetchArrayBufferWithRetry(glbUrl, `stage GLB '${worldKey}'`);
      this.putWorldGlbCache(worldKey, buf);
    }
    if (seq !== this.worldLoadSeq) {
      return { meshCount: 0, fromCache };
    }
    const meshCount = await this.loadWorldGlb(
      buf.slice(0),
      worldKey,
      options?.atmosphere,
      seq,
      options?.isArena
    );
    if (seq !== this.worldLoadSeq) {
      return { meshCount: 0, fromCache };
    }
    this.buildLineMapOverlay(segments, options?.spawnMarkers);
    return { meshCount, fromCache };
  }

  getActiveCharacterId(): string {
    return this.activeCharacterId;
  }

  getActiveCharacterProfile(): CharacterRuntimeProfile | null {
    return this.activeProfile;
  }

  /** Hot-swaps the active playable 3D hero in Ruben Village using a `CharacterFactory` profile & 2nd-job class. */
  async switchPlayableCharacter(
    profile: CharacterRuntimeProfile,
    secondClassId?: string
  ): Promise<string[]> {
    this.activeProfile = profile;
    this.skillFx.applyCharacterProfile(profile, secondClassId);
    this.equipmentVisuals.applyCharacterProfile(profile);

    if (this.activeCharacterId === profile.id && this.playerRoot) {
      return this.clipNames;
    }
    if (this.inFlightCharacter && this.inFlightCharacter.id === profile.id) {
      return this.inFlightCharacter.promise;
    }
    const seq = ++this.characterLoadSeq;
    const job = (async () => {
      let buf = this.characterGlbCache.get(profile.id);
      if (!buf) {
        buf = await this.fetchArrayBufferWithRetry(
          profile.meshes.fieldGlbUrl,
          `field GLB for '${profile.id}'`
        );
        this.characterGlbCache.set(profile.id, buf);
      }
      if (seq !== this.characterLoadSeq) return this.clipNames;
      return this.loadCharacterGlb(buf.slice(0), profile, seq, secondClassId);
    })().finally(() => {
      if (this.inFlightCharacter?.id === profile.id) {
        this.inFlightCharacter = null;
      }
    });
    this.inFlightCharacter = { id: profile.id, promise: job };
    return job;
  }

  async loadCharacterGlb(
    buffer: ArrayBuffer,
    profileOrId: CharacterRuntimeProfile | string = "elsword",
    expectedSeq?: number,
    secondClassId?: string
  ): Promise<string[]> {
    const profile = typeof profileOrId === "string" ? null : profileOrId;
    const characterId = typeof profileOrId === "string" ? profileOrId : profileOrId.id;
    const seq = expectedSeq ?? ++this.characterLoadSeq;
    if (!this.characterGlbCache.has(characterId)) {
      this.characterGlbCache.set(characterId, buffer.slice(0));
    }
    this.remotePlayers.primeHeroGlbBuffer(characterId, buffer);
    const gltf = await this.loader.parseAsync(buffer, "");
    if (seq !== this.characterLoadSeq) return this.clipNames;

    const prevPos = this.playerRoot ? this.playerRoot.position.clone() : null;
    const prevRotY = this.playerRoot ? this.playerRoot.rotation.y : 0;

    // Cleanly dispose previous hero rig, mixer, and aura mesh before mounting the newly selected hero
    this.springRig.preMixerRestore();
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.mixer.getRoot());
      this.mixer = null;
    }
    if (this.playerRoot) {
      this.springRig.detach();
      this.lifeRig.dispose();
      disposeShadedObjectTree(this.playerRoot);
      this.playerRoot = null;
    }
    this.auraObj = null;
    this.auraLight = null;
    this.activeClip = "";
    this.activeActionSeq = -1;
    this.overrideClip = null;

    this.activeCharacterId = characterId;
    if (profile) {
      this.activeProfile = profile;
      this.skillFx.applyCharacterProfile(profile, secondClassId);
    }
    const wrapper = new THREE.Group();
    wrapper.name = `Player_${characterId}`;
    if (prevPos) {
      wrapper.position.copy(prevPos);
      wrapper.rotation.y = prevRotY;
    }
    const meshesToUpgrade: (THREE.Mesh | THREE.SkinnedMesh)[] = [];
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh || (obj as THREE.Mesh).isMesh) {
        obj.frustumCulled = false;
        meshesToUpgrade.push(obj as THREE.Mesh | THREE.SkinnedMesh);
      }
    });
    for (const m of meshesToUpgrade) {
      applyElswordCharacterShader(m, this.shaderGlobals, m.name, this.maxAnisotropy);
    }
    wrapper.add(gltf.scene);

    if (!this.contactShadow) {
      this.contactShadow = createContactShadowMesh();
      this.scene.add(this.contactShadow);
    }

    const light = new THREE.PointLight(0xff3b2f, 0, 5.5);
    light.position.set(0, 1.1, 0.5);
    wrapper.add(light);
    this.auraLight = light;

    this.scene.add(wrapper);
    this.playerRoot = wrapper;
    this.lifeRig.attach(gltf.scene, characterId, this.maxAnisotropy);
    this.springRig.attach(gltf.scene, characterId);
    this.skillFx.attachCharacterRig(gltf.scene);
    this.equipmentVisuals.attachCharacterRig(gltf.scene, profile ?? undefined);
    if (this.skillFx.loadedCount > 0) {
      this.attachRealAwakeningAura();
    }

    this.mixer = new THREE.AnimationMixer(gltf.scene);
    this.actions.clear();
    this.clipNames = [];
    this.lastPoseSeq = -1;
    for (const clip of gltf.animations) {
      const act = this.mixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      this.actions.set(clip.name, act);
      this.clipNames.push(clip.name);
    }
    if (this.poseController) {
      const cachedPoseClips = this.poseController.getLoadedClipsForHero(this.activeCharacterId);
      if (cachedPoseClips.length > 0) {
        this.registerExternalClips(this.activeCharacterId, cachedPoseClips);
      }
    }
    this.companions.setActiveHero(this.activeCharacterId);
    const idleClip = this.actions.has("Wait") ? "Wait" : (this.actions.has("Wait2") ? "Wait2" : this.clipNames[0] ?? "");
    if (idleClip) {
      this.playClip(idleClip, true, true);
    }
    return this.clipNames;
  }

  buildLineMapOverlay(segments: LineSegmentInput[], spawnMarkers?: WorldSpawnMarker[]): void {
    const wasVisible = this.lineMapGroup?.visible ?? false;
    if (this.lineMapGroup) {
      this.scene.remove(this.lineMapGroup);
      disposeWorldTree(this.lineMapGroup);
      this.lineMapGroup = null;
    }
    const g = new THREE.Group();
    g.visible = wasVisible;
    const mat = new THREE.LineBasicMaterial({ color: 0x00ff88 });
    const pts: THREE.Vector3[] = [];
    for (const s of segments) {
      pts.push(
        new THREE.Vector3(s.start[0] * this.worldScale, s.start[1] * this.worldScale + 0.05, -s.start[2] * this.worldScale),
        new THREE.Vector3(s.end[0] * this.worldScale, s.end[1] * this.worldScale + 0.05, -s.end[2] * this.worldScale)
      );
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    g.add(new THREE.LineSegments(geo, mat));

    if (spawnMarkers && spawnMarkers.length > 0) {
      const ringGeo = new THREE.RingGeometry(0.28, 0.44, 20);
      ringGeo.rotateX(-Math.PI / 2);
      const redMat = new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide });
      const blueMat = new THREE.MeshBasicMaterial({ color: 0x3b82f6, side: THREE.DoubleSide });
      for (const sm of spawnMarkers) {
        const ring = new THREE.Mesh(ringGeo.clone(), sm.team === "red" ? redMat : blueMat);
        ring.position.set(sm.pos[0] * this.worldScale, sm.pos[1] * this.worldScale + 0.06, -sm.pos[2] * this.worldScale);
        g.add(ring);
      }
      ringGeo.dispose();
    }

    this.scene.add(g);
    this.lineMapGroup = g;
  }

  toggleLineMap(): boolean {
    if (!this.lineMapGroup) return false;
    this.lineMapGroup.visible = !this.lineMapGroup.visible;
    if (this.hitboxDebugGroup) {
      this.hitboxDebugGroup.visible = this.lineMapGroup.visible;
    }
    return this.lineMapGroup.visible;
  }

  public triggerImpactFeedback(shakeAmp: number, flashPlayerRed = false): void {
    this.shakeAmp = Math.max(this.shakeAmp, shakeAmp);
    this.shakeTimer = Math.max(this.shakeTimer, 0.2);
    if (flashPlayerRed) {
      this.playerHitFlashSecs = 0.24;
    }
  }

  private ensureHitboxDebugGroup(): void {
    if (this.hitboxDebugGroup && this.hitboxWireMeshes) return;
    const unitBox = new THREE.BoxGeometry(2, 2, 2);
    const edges = new THREE.EdgesGeometry(unitBox);
    unitBox.dispose();

    const makeWire = (hex: number) => {
      const m = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: hex }));
      m.visible = false;
      m.frustumCulled = false;
      return m;
    };
    const g = new THREE.Group();
    g.name = "CombatHitboxDebug";
    g.visible = this.lineMapGroup?.visible ?? false;
    const playerHurt = makeWire(0x22c55e);
    const npcHurt = makeWire(0x38bdf8);
    const playerHit = makeWire(0xfacc15);
    const npcHit = makeWire(0xef4444);
    g.add(playerHurt, npcHurt, playerHit, npcHit);
    this.scene.add(g);
    this.hitboxDebugGroup = g;
    this.hitboxWireMeshes = { playerHurt, npcHurt, playerHit, npcHit };
  }

  private applyBoxToWire(wire: THREE.LineSegments, box: BoxVolume25D | null): void {
    if (!box) {
      wire.visible = false;
      return;
    }
    wire.visible = true;
    wire.position.set(
      box.center[0] * this.worldScale,
      box.center[1] * this.worldScale,
      -box.center[2] * this.worldScale
    );
    wire.scale.set(
      box.halfLength * this.worldScale,
      box.halfHeight * this.worldScale,
      box.halfDepth * this.worldScale
    );
    wire.rotation.y = Math.atan2(box.axisXZ[1], box.axisXZ[0]);
  }

  public updateCombatDebugBoxes(
    boxes: {
      playerHurtbox: BoxVolume25D;
      npcHurtbox: BoxVolume25D;
      playerHitbox: BoxVolume25D | null;
      npcHitbox: BoxVolume25D | null;
    } | null
  ): void {
    if (!boxes) {
      if (this.hitboxDebugGroup) this.hitboxDebugGroup.visible = false;
      return;
    }
    this.ensureHitboxDebugGroup();
    if (!this.hitboxDebugGroup || !this.hitboxWireMeshes) return;
    this.hitboxDebugGroup.visible = this.lineMapGroup?.visible ?? false;
    this.applyBoxToWire(this.hitboxWireMeshes.playerHurt, boxes.playerHurtbox);
    this.applyBoxToWire(this.hitboxWireMeshes.npcHurt, boxes.npcHurtbox);
    this.applyBoxToWire(this.hitboxWireMeshes.playerHit, boxes.playerHitbox);
    this.applyBoxToWire(this.hitboxWireMeshes.npcHit, boxes.npcHitbox);
  }

  public attachPoseController(ctrl: IdlePoseController): void {
    this.poseController = ctrl;
    this.lastPoseSeq = -1;
    ctrl.onClipsReady((heroId, clips) => {
      this.registerExternalClips(heroId, clips);
    });
    const existing = ctrl.getLoadedClipsForHero(this.activeCharacterId);
    if (existing.length > 0) {
      this.registerExternalClips(this.activeCharacterId, existing);
    }
  }

  public registerExternalClips(heroId: string, clips: readonly THREE.AnimationClip[]): void {
    if (!this.mixer || heroId.trim().toLowerCase() !== this.activeCharacterId.trim().toLowerCase()) {
      return;
    }
    for (const clip of clips) {
      if (!clip.name || this.actions.has(clip.name)) continue;
      const act = this.mixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      this.actions.set(clip.name, act);
      this.clipNames.push(clip.name);
    }
  }

  public setPvpCombatMode(active: boolean): void {
    this.pvpCombatActive = active;
    this.remotePlayers.setVisible(!active && !this.boutiqueActive);
    const isArena = this.activeWorldIsArena;
    this.fieldZoom.setPvpLocked(active || isArena);
    if (active) {
      this.equipmentVisuals.setWeaponPoseHidden(false);
      // Immediately enforce canonical competitive PvP FOV with zero transition carryover
      const compact = window.innerWidth <= 1024 || window.innerHeight <= 540;
      const baseFov = compact ? 48 : 45;
      if (Math.abs(this.camera.fov - baseFov) > 0.01) {
        this.camera.fov = baseFov;
        this.camera.updateProjectionMatrix();
      }
    }
  }

  /** Diagnostic snapshot of live camera FOV & zoom state (for QA & HUD feedback). */
  public getCameraZoomDiagnostics(): FieldZoomSnapshot & {
    liveFovDeg: number;
    liveCamDist: number;
    isArena: boolean;
    pvpCombatActive: boolean;
  } {
    const snap = this.fieldZoom.getSnapshot();
    return {
      ...snap,
      liveFovDeg: this.camera.fov,
      liveCamDist: this.lastCameraDist,
      isArena: this.activeWorldIsArena,
      pvpCombatActive: this.pvpCombatActive,
    };
  }

  forceClipPreview(name: string | null): void {
    this.overrideClip = name;
    if (name) {
      this.playClip(name, true, true);
    }
  }

  /** Drives authentic KOG player hitstun/knockdown KAC clips (`DamageSmallFront`, `DamageBigFront`, `DamageAirDown`). */
  setPlayerHitstun(clip: string | null, seq: number): void {
    this.hitstunClip = clip;
    this.hitstunSeq = seq;
    if (!clip) {
      this.lastPlayedHitstunSeq = -1;
    }
  }

  /**
   * Projects the active 3D hero's foot/chest/head into exact viewport CSS pixels (automatically
   * accounting for Cash Shop Boutique `setViewOffset` camera framing and zoom).
   */
  public getPlayerScreenAnchor(): {
    x: number;
    y: number;
    headY: number;
    footY: number;
    charHeightPx: number;
    radiusPx: number;
    visible: boolean;
  } {
    if (!this.playerRoot) {
      return { x: 0, y: 0, headY: 0, footY: 0, charHeightPx: 0, radiusPx: 120, visible: false };
    }
    // Use cached viewport rect (updated on resize) — ZERO per-frame `getBoundingClientRect()` forced reflows!
    const rect = this.getCachedCanvasRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return { x: 0, y: 0, headY: 0, footY: 0, charHeightPx: 0, radiusPx: 120, visible: false };
    }
    const p = this.playerRoot.position;
    const isMounted = !this.boutiqueActive && this.companions.isMountActive();
    if (isMounted) {
      // In Ride_1, playerRoot.position is centered on Bip01/Saddle_Dummy01 (~1.6–1.9m above ground);
      // head crown sits ~0.95m above Bip01 and boots sit ~0.55m below Bip01.
      this.tmpProjFoot.set(p.x, p.y - 0.55, p.z).project(this.camera);
      this.tmpProjChest.set(p.x, p.y + 0.32, p.z).project(this.camera);
      this.tmpProjHead.set(p.x, p.y + 0.96, p.z).project(this.camera);
    } else {
      this.tmpProjFoot.set(p.x, p.y, p.z).project(this.camera);
      this.tmpProjChest.set(p.x, p.y + 0.92, p.z).project(this.camera);
      this.tmpProjHead.set(p.x, p.y + 1.68, p.z).project(this.camera);
    }

    const visible = this.tmpProjChest.z >= -1 && this.tmpProjChest.z <= 1;
    const x = rect.left + (this.tmpProjChest.x * 0.5 + 0.5) * rect.width;
    const y = rect.top + (-this.tmpProjChest.y * 0.5 + 0.5) * rect.height;
    const footY = rect.top + (-this.tmpProjFoot.y * 0.5 + 0.5) * rect.height;
    const headY = rect.top + (-this.tmpProjHead.y * 0.5 + 0.5) * rect.height;
    const charHeightPx = Math.max(84, Math.abs(footY - headY));
    const isCompact = rect.width <= 760 || rect.height <= 540;
    const minR = isCompact ? 86 : 114;
    const maxR = isCompact ? 132 : 168;
    const radiusPx = Math.max(minR, Math.min(maxR, charHeightPx * 0.58));

    return { x, y, headY, footY, charHeightPx, radiusPx, visible };
  }

  /** Accurate screen-space silhouette hit test for clicking/tapping directly on the 3D hero. */
  public hitTestPlayerAtClientPoint(clientX: number, clientY: number): boolean {
    const a = this.getPlayerScreenAnchor();
    if (!a.visible) return false;
    const halfW = Math.max(48, a.charHeightPx * 0.36);
    const topY = Math.min(a.headY, a.footY) - 24;
    const botY = Math.max(a.headY, a.footY) + 16;
    return clientX >= a.x - halfW && clientX <= a.x + halfW && clientY >= topY && clientY <= botY;
  }

  /** Returns the active pet's current looped stance hold ("sit" | "sleep" | null) for the Pet Radial Halo. */
  public getActivePetHold(): "sit" | "sleep" | null {
    return this.companions.getActivePetHold();
  }

  /** Returns the active mount's current looped stance hold ("sit" | null) for the Mount Radial Halo. */
  public getActiveMountHold(): "sit" | null {
    return this.companions.getActiveMountHold();
  }

  /** Direct 3D Raycaster + forgiving bounding-sphere hit test on the live 3D Riding Mount. */
  public hitTestMountAtClientPoint(clientX: number, clientY: number): boolean {
    const rect = this.getCachedCanvasRect() as DOMRect;
    return this.companions.hitTestMountAtClientPoint(clientX, clientY, this.camera, rect);
  }

  /** Projects the active 3D Pet Companion's head/body into viewport CSS pixels (zero per-frame reflows). */
  public getPetScreenAnchor(): PetScreenAnchor {
    const rect = this.getCachedCanvasRect() as DOMRect;
    return this.companions.getPetScreenAnchor(this.camera, rect);
  }

  /** Direct 3D Raycaster + forgiving bounding-sphere hit test on the live 3D Pet Companion. */
  public hitTestPetAtClientPoint(clientX: number, clientY: number): boolean {
    const rect = this.getCachedCanvasRect() as DOMRect;
    return this.companions.hitTestPetAtClientPoint(clientX, clientY, this.camera, rect);
  }

  /** Diagnostic snapshot of live skeletal playback for automated idle/motion verification. */
  getSecondaryPhysicsDiagnostics() {
    return this.springRig.getDiagnostics();
  }

  getAnimationDiagnostics(): {
    characterId: string;
    activeClip: string;
    duration: number;
    time: number;
    effectiveWeight: number;
    running: boolean;
    enabled: boolean;
    clipCount: number;
  } {
    const act = this.actions.get(this.activeClip);
    return {
      characterId: this.activeCharacterId,
      activeClip: this.activeClip,
      duration: act ? act.getClip().duration : 0,
      time: act ? act.time : 0,
      effectiveWeight: act ? act.getEffectiveWeight() : 0,
      running: act ? act.isRunning() : false,
      enabled: act ? act.enabled : false,
      clipCount: this.clipNames.length,
    };
  }

  private resolveClipName(desired: string, loop: boolean): string | null {
    if (desired && this.actions.has(desired)) return desired;
    if (desired) {
      const lower = desired.toLowerCase();
      for (const key of this.actions.keys()) {
        if (key.toLowerCase() === lower) return key;
      }
    }
    if (loop) {
      if (this.actions.has("Wait")) return "Wait";
      if (this.actions.has("Wait2")) return "Wait2";
    }
    return null;
  }

  playClip(
    name: string,
    loop = true,
    forceRestart = false,
    startTime = 0,
    timeScale = 1.0,
    customFade?: number
  ): void {
    const resolved = this.resolveClipName(name, loop);
    if (!resolved) return;
    if (!forceRestart && this.activeClip === resolved) {
      // Guard against stale paused/disabled weight on active looping idle
      const cur = this.actions.get(resolved);
      if (cur && loop && (!cur.enabled || !cur.isRunning())) {
        cur.enabled = true;
        cur.setEffectiveWeight(1.0);
        cur.play();
      }
      return;
    }
    const next = this.actions.get(resolved);
    if (!next) return;
    const prev = this.actions.get(this.activeClip);

    // Stop any 3rd-party fading actions so rapid transitions never leak ghost weights into idle
    for (const act of this.actions.values()) {
      if (act !== next && act !== prev && act.isRunning()) {
        act.stop();
      }
    }

    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1.0);
    next.timeScale = timeScale;
    if (loop) {
      next.setLoop(THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = false;
    } else {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
      if (startTime > 0) {
        next.time = Math.min(startTime, next.getClip().duration);
      }
    }
    const fade = customFade !== undefined ? customFade : loop ? 0.08 : 0.02;
    const isSkillAction =
      !loop &&
      (resolved.startsWith("SP") ||
        resolved.startsWith("SI_") ||
        resolved.startsWith("SK_") ||
        resolved === "BoostPower");
    if (prev && prev !== next) {
      if (isSkillAction || (!loop && prev.loop === THREE.LoopOnce)) {
        // Snap cleanly into skills and chained combat clips at full 1.0 weight with zero rubbery blend lag
        prev.stop();
        next.play();
      } else {
        prev.enabled = true;
        prev.fadeOut(fade);
        next.fadeIn(fade).play();
      }
    } else {
      next.play();
    }
    this.activeClip = resolved;
  }

  update(pose: PlayerPose, dt: number, hitstopActive = false): void {
    const wx = pose.pos[0] * this.worldScale;
    const wy = pose.pos[1] * this.worldScale;
    const wz = -pose.pos[2] * this.worldScale; // LH -> RH
    const yaw = compute25DCharacterYaw(pose.tangent, pose.is_right);

    // Resolve ground-conformed renderY upfront so skill FX, ground impacts & hero feet stay 100% coplanar on slopes/platforms
    const conform = this.groundConformer.resolveVisualFootY(
      wx,
      wy,
      wz,
      pose.on_ground,
      this.visualFootOffsetY,
      dt
    );
    this.visualFootOffsetY = conform.nextOffsetY;
    const renderY = conform.renderY;

    let poseHandledClip = false;
    let actionJustRestarted = false;
    const hasRiderClip = this.actions.has("Ride_1");
    const mountRideActive = this.companions.wantsMountActive(
      hasRiderClip,
      this.boutiqueActive,
      this.pvpCombatActive || this.activeWorldIsArena
    );

    if (mountRideActive) {
      this.equipmentVisuals.setWeaponPoseHidden(true);
      poseHandledClip = true;
      // Fast 0.02s snap into Ride_1 prevents standing-leg blend frames inside the mount saddle
      this.playClip("Ride_1", true, false, 0, 1.0, 0.02);
    } else if (this.hitstunClip) {
      this.equipmentVisuals.setWeaponPoseHidden(false);
      const resolvedHit = this.resolveClipName(this.hitstunClip, false) ?? this.resolveClipName("DamageSmallFront", false);
      if (resolvedHit) {
        const freshHit = this.hitstunSeq !== this.lastPlayedHitstunSeq || this.activeClip !== resolvedHit;
        if (freshHit) {
          this.lastPlayedHitstunSeq = this.hitstunSeq;
          this.playClip(resolvedHit, false, true, 0, 1.0);
        }
      }
    } else {
      // Swappable Hero & Class Idle Pose / Emote State Machine — strictly bypassed while any active attack/skill is running!
      if (this.poseController && !this.overrideClip && pose.anim_loop) {
        const isIdleWasm =
          pose.on_ground &&
          !pose.in_hitstun &&
          Math.abs(pose.vel[0]) < 5 &&
          (pose.anim_clip === "Wait" || pose.anim_clip === "Wait2" || pose.anim_clip === "Idle");
        const curAct = this.actions.get(this.activeClip);
        const activeFinished = Boolean(
          curAct &&
            curAct.loop === THREE.LoopOnce &&
            curAct.getClip().duration > 0 &&
            curAct.time >= curAct.getClip().duration - 0.02
        );
        const dir = this.poseController.tick(dt, {
          mode: this.pvpCombatActive ? "pvp" : this.boutiqueActive ? "studio" : "village",
          isPlayerIdleGrounded: isIdleWasm,
          activeClipFinished: activeFinished,
        });
        this.equipmentVisuals.setWeaponPoseHidden(dir.hideWeapon);
        if (dir.clipName && this.actions.has(dir.clipName)) {
          poseHandledClip = true;
          const poseChanged = dir.seq !== this.lastPoseSeq;
          const forceRestart = poseChanged || (!dir.loop && this.activeClip !== dir.clipName);
          this.lastPoseSeq = dir.seq;
          this.playClip(dir.clipName, dir.loop, forceRestart, 0, 1.0, dir.fadeSecs);
          if (poseChanged) {
            this.springRig.triggerImpulse(-2.1, 0.35, 0.45);
          }
        }
      } else {
        this.equipmentVisuals.setWeaponPoseHidden(false);
      }

      if (!poseHandledClip) {
        const rawDesired = this.overrideClip ?? pose.anim_clip;
        const desiredClip = this.resolveClipName(rawDesired, Boolean(this.overrideClip) || pose.anim_loop);
        if (this.overrideClip) {
          if (desiredClip) this.playClip(desiredClip, true, false);
        } else if (!pose.anim_loop) {
          const restarted = pose.action_seq !== this.activeActionSeq || (Boolean(desiredClip) && desiredClip !== this.activeClip);
          if (restarted) {
            this.activeActionSeq = pose.action_seq;
            actionJustRestarted = true;
            if (desiredClip) {
              this.playClip(desiredClip, false, true, pose.anim_time, pose.anim_speed || 1.0);
            }
            if (!pose.in_hitstun) {
              this.skillFx.onActionStart(pose, wx, renderY, wz, yaw);
              this.onActionStarted?.(desiredClip ?? pose.anim_clip);
              this.springRig.triggerImpulse(-2.4, 0.65, 0.75);
              if (pose.is_special_active) {
                this.skillCamPulseSecs = 0.36;
                this.skillCamPulsePeak = 3.6;
              }
            }
          }
        } else if (desiredClip) {
          this.playClip(desiredClip, true, false, 0, 1.0);
        }
      }
    }

    this.springRig.preMixerRestore();
    if (this.mixer) {
      this.mixer.update(hitstopActive || actionJustRestarted ? 0 : dt);
      // Keep one-shot combat/skill KAC clip tightly synchronized to Rust state machine clip-time (respecting ANIM_START_TIME & ANIM_SPEED)
      if (!hitstopActive && !this.hitstunClip && !this.overrideClip && !poseHandledClip && !pose.anim_loop && this.activeClip) {
        const act = this.actions.get(this.activeClip);
        if (act) {
          act.timeScale = pose.anim_speed || 1.0;
          const maxTime = Math.max(0, act.getClip().duration - 0.001);
          const targetTime = Math.min(pose.anim_time, maxTime);
          if (Math.abs(act.time - targetTime) > 0.045) {
            act.time = targetTime;
            this.mixer.update(0);
          }
        }
      }
    }

    // 2.5D side-scroller camera perpendicular to the LineMap rail tangent with smooth normal continuity
    const rx = pose.tangent[0];
    const rz = -pose.tangent[2];
    const rlen = Math.hypot(rx, rz) || 1;
    let nx = -rz / rlen;
    let nz = rx / rlen;
    if (!this.camInit) {
      if (nz < 0) {
        nx = -nx;
        nz = -nz;
      }
    } else if (nx * this.prevCamNormal.x + nz * this.prevCamNormal.z < 0) {
      nx = -nx;
      nz = -nz;
    }
    this.prevCamNormal.x = nx;
    this.prevCamNormal.z = nz;

    // Update 3D Pet Follower & Riding Mount in lockstep with player rail pose
    const rideState = this.companions.update(
      pose,
      wx,
      renderY,
      wz,
      yaw,
      nx,
      nz,
      dt,
      this.groundConformer,
      {
        boutiqueActive: this.boutiqueActive,
        pvpCombatActive: this.pvpCombatActive || this.activeWorldIsArena,
        hitstopActive,
        hasRiderClip,
      }
    );

    if (rideState.active && !this.boutiqueActive) {
      this.equipmentVisuals.setWeaponPoseHidden(true);
    }

    if (this.playerRoot) {
      if (rideState.active && !this.boutiqueActive) {
        // Apply exact Saddle_Dummy01 position + full 3D orthonormal orientation (yaw + pitch + roll)
        this.playerRoot.position.copy(rideState.riderPos);
        this.playerRoot.quaternion.copy(rideState.riderQuat);
      } else {
        this.playerRoot.position.set(wx, renderY, wz);
        // Explicitly zero pitch/roll on dismount or Boutique so mount tilt NEVER lingers on foot
        this.playerRoot.quaternion.identity();
        if (this.boutiqueActive) {
          // Face the hero toward the Fitting Room camera + user 360° turntable spin!
          this.playerRoot.rotation.set(0, Math.atan2(-nz, nx) + this.boutiqueYawOffset, 0);
        } else {
          // Orient hero's local +X forward axis strictly along the 2.5D LineMap rail tangent
          this.playerRoot.rotation.set(0, yaw, 0);
        }
      }
      this.playerRoot.updateMatrixWorld(true);
      const speedMps = Math.hypot(pose.vel[0] * this.worldScale, pose.vel[2] * this.worldScale);
      const velYMps = pose.vel[1] * this.worldScale;
      this.springRig.postMixerStep(hitstopActive ? 0 : dt, this.playerRoot, {
        speedMps: this.boutiqueActive ? 0 : speedMps,
        velYMps: this.boutiqueActive ? 0 : velYMps,
        onGround: this.boutiqueActive ? true : pose.on_ground,
        rootYawRad: rideState.active && !this.boutiqueActive ? rideState.riderYaw : this.playerRoot.rotation.y,
        clipName: this.activeClip,
      });
    }

    // Update centralized texel-snapped shadow camera & graphic-novel shader globals (0 allocations)
    this.lightingRig.update(wx, renderY, wz, dt, pose.awakened_secs, pose.armageddon_secs);

    // Update soft grounded contact shadow disc beneath character's feet (conformed to actual 3D floor surface)
    if (pose.on_ground) {
      this.lastGroundY = renderY;
    } else if (conform.floorY !== null && conform.floorY <= renderY + 0.05) {
      this.lastGroundY = conform.floorY;
    }
    if (this.contactShadow) {
      const airHeight = Math.max(0, renderY - this.lastGroundY);
      const mountScaleBoost = rideState.active ? 1.42 : 1.0;
      const scale = Math.max(0.42, 1.0 - airHeight * 0.16) * mountScaleBoost;
      this.contactShadow.position.set(wx, this.lastGroundY + 0.025, wz);
      this.contactShadow.scale.set(scale, 1, scale);
      const mat = this.contactShadow.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0.18, 0.92 - airHeight * 0.25);
    }

    this.playerHitFlashSecs = Math.max(0, this.playerHitFlashSecs - dt);
    const effectiveAwakened = pose.awakened_secs > 0 || (this.boutiqueActive && this.boutiqueAwakened);
    if (this.auraObj && this.auraLight) {
      const awake = effectiveAwakened;
      const arma = pose.armageddon_secs > 0;
      this.auraObj.visible = awake;
      if (this.playerHitFlashSecs > 0) {
        this.auraLight.color.setHex(0xff1e2d);
        this.auraLight.intensity = 3.8;
      } else if ((pose.invulnerable_secs ?? 0) > 0) {
        this.auraLight.color.setHex(0xfef08a);
        this.auraLight.intensity = 1.6 + 0.9 * Math.sin(performance.now() * 0.03);
      } else if (awake) {
        const pulse = 0.85 + 0.14 * Math.sin(performance.now() * 0.012);
        this.auraObj.scale.set(pulse, 0.65, pulse);
        this.auraObj.rotation.y += dt * 3.0;
        this.auraLight.color.setHex(0xff3b2f);
        this.auraLight.intensity = 2.4 + 0.6 * Math.sin(performance.now() * 0.015);
      } else if (arma) {
        this.auraLight.color.setHex(0xffb444);
        this.auraLight.intensity = 1.8 + 0.4 * Math.sin(performance.now() * 0.014);
      } else {
        this.auraLight.intensity = 0;
      }
    }

    if (pose.hit_triggered) {
      this.skillFx.onHitTriggered(pose, wx, renderY, wz, yaw);
    }
    if (pose.camera_shake > 0) {
      this.shakeAmp = Math.max(this.shakeAmp, pose.camera_shake * 0.24);
      this.shakeTimer = 0.22;
    }
    this.equipmentVisuals.update(dt, effectiveAwakened);
    const inHitstun = Boolean(this.hitstunClip);
    const isCalmIdleOrShowcase =
      this.boutiqueActive ||
      (!this.pvpCombatActive &&
        !pose.attack_active &&
        !inHitstun &&
        pose.on_ground &&
        Math.abs(pose.vel[0]) < 10);
    this.lifeRig.update(dt, {
      allowBlink: !inHitstun && !pose.attack_active,
      allowMicroLife: isCalmIdleOrShowcase,
    });
    this.skillFx.update(
      dt,
      pose,
      wx,
      renderY,
      wz,
      yaw,
      this.equipmentVisuals.getActiveSlashTraceColor()
    );
    this.worldPortals.update(dt);
    this.townNpcs.update(dt);
    this.remotePlayers.updateTransforms(dt, this.groundConformer);

    if (this.boutiqueActive) {
      // Exact Off-Center Frustum Boutique Framing: guarantees head-to-foot containment inside the unobstructed Runway!
      const vw = Math.max(120, window.innerWidth);
      const vh = Math.max(120, window.innerHeight);
      const close = this.boutiqueZoom === "closeup";
      const safeRect = this.resolveBoutiqueSafeRect(vw, vh);
      const framing = computeShowcaseCameraFraming({
        viewportW: vw,
        viewportH: vh,
        safeRect,
        fovDeg: this.camera.fov,
        worldHeight: close ? 1.08 : 2.08,
        worldWidth: close ? 0.95 : 1.55,
        heightFillRatio: close ? 0.84 : 0.82,
        widthFillRatio: 0.78,
        verticalCenterBias: close ? 0.52 : 0.51,
        minDist: close ? 2.1 : 3.2,
        maxDist: 10.5,
      });

      const lookY = close ? 1.24 : 0.92;
      const camY = lookY + (close ? 0.14 : 0.24);
      this.tmpTargetCam.set(
        wx + nx * framing.distance,
        renderY + camY,
        wz + nz * framing.distance
      );
      this.tmpTargetLook.set(wx, renderY + lookY, wz);
      this.camera.setViewOffset(vw, vh, framing.offsetX, framing.offsetY, vw, vh);
      this.camera.updateProjectionMatrix();
      this.boutiqueViewOffsetApplied = true;
    } else {
      if (this.boutiqueViewOffsetApplied) {
        this.camera.clearViewOffset();
        this.camera.updateProjectionMatrix();
        this.boutiqueViewOffsetApplied = false;
      }
      const isArena = this.activeWorldIsArena;
      const compact = window.innerWidth <= 1024 || window.innerHeight <= 540;
      const rig = this.fieldZoom.tick(dt, {
        compact,
        isPvp: isArena || this.pvpCombatActive,
        isBoutique: false,
      });
      if (this.skillCamPulseSecs > 0) {
        this.skillCamPulseSecs = Math.max(0, this.skillCamPulseSecs - dt);
      }
      const pulseRatio = this.skillCamPulseSecs > 0 ? this.skillCamPulseSecs / 0.36 : 0;
      const skillFovDip = this.skillCamPulsePeak * Math.sin(pulseRatio * Math.PI);
      const targetFov = Math.max(24, rig.fovDeg - skillFovDip);
      if (Math.abs(this.camera.fov - targetFov) > 0.01) {
        this.camera.fov = targetFov;
        this.camera.updateProjectionMatrix();
      }
      const mountCamDist = !isArena && !this.pvpCombatActive && rideState.active ? 1.1 : 0;
      const mountCamLift = !isArena && !this.pvpCombatActive && rideState.active ? 0.48 : 0;
      this.lastCameraDist = rig.camDist + mountCamDist;
      this.tmpTargetCam.set(
        wx + nx * (rig.camDist + mountCamDist),
        renderY + rig.camY + mountCamLift,
        wz + nz * (rig.camDist + mountCamDist)
      );
      this.tmpTargetLook.set(wx, renderY + rig.lookY + mountCamLift, wz);
    }

    if (!this.camInit) {
      this.camPos.copy(this.tmpTargetCam);
      this.camLook.copy(this.tmpTargetLook);
      this.camInit = true;
    } else {
      const lerpRate = this.boutiqueActive ? 14 : 7;
      const alpha = 1 - Math.exp(-lerpRate * dt);
      this.camPos.lerp(this.tmpTargetCam, alpha);
      this.camLook.lerp(this.tmpTargetLook, alpha);
    }

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = this.shakeTimer / 0.22;
      shakeX = (Math.random() - 0.5) * 2 * this.shakeAmp * decay;
      shakeY = (Math.random() - 0.5) * 2 * this.shakeAmp * decay;
      if (this.shakeTimer === 0) this.shakeAmp = 0;
    }

    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.lookAt(this.camLook.x + shakeX * 0.4, this.camLook.y + shakeY * 0.4, this.camLook.z);
    // Finalize camera matrices BEFORE projecting remote player overlays (0-frame lag & 0 layout reflow!)
    this.camera.updateMatrixWorld();
    this.remotePlayers.updateOverlays(this.camera, this.renderer.domElement, this.getCachedCanvasRect());
    this.atmosphere.update(dt, this.camera.position);

    if (!this.contextLost) {
      this.renderer.render(this.scene, this.camera);
      this.telemetry.recordFrameDeltaMs(dt * 1000);
      if (!this.forcedQualityTier && !this.boutiqueActive) {
        this.adaptiveFramesSinceEval += 1;
        if (this.adaptiveFramesSinceEval >= 120) {
          this.adaptiveFramesSinceEval = 0;
          const decision = this.adaptiveGovernor.evaluate(
            this.telemetry.getP95FrameMs(),
            this.telemetry.getSampleCount(),
            this.qualityProfile.effectiveDpr
          );
          if (decision.changed) {
            this.renderer.setPixelRatio(decision.effectiveDpr);
          }
        }
      }
    }
  }

  /** Synchronously renders the current WebGL2 frame (used by Photo Mode to guarantee non-blank PNG capture without `preserveDrawingBuffer` overhead). */
  public renderNow(): void {
    if (this.contextLost) return;
    const prevDpr = this.renderer.getPixelRatio();
    const targetDpr = this.qualityProfile.effectiveDpr;
    if (Math.abs(prevDpr - targetDpr) > 1e-3) {
      this.renderer.setPixelRatio(targetDpr);
    }
    this.renderer.render(this.scene, this.camera);
    if (Math.abs(prevDpr - targetDpr) > 1e-3) {
      this.renderer.setPixelRatio(prevDpr);
    }
  }
}

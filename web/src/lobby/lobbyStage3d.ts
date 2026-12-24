/**
 * Live 3D Graphic-Novel Lobby Character Stage (`lobbyStage3d.ts`).
 *
 * Renders all 8 real extracted KOM 3D animated Lobby GLBs (`lobby/char_<id>.glb`)
 * using HEAV3NS's Matte Graphic-Novel Cel Shader + KOG `VertSkinningBlackEdge` outlines,
 * interactive 360° pointer/touch turntable rotation, authentic KOG `LobbyReadyAction` ->
 * `LobbyWait1` animation playback, and automatic GPU loop suspension when entering Ruben Village.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { buildStarterCostumeEquipped } from "../inventory/starterCostumes.ts";
import type { EquipSlotId, InventoryItem } from "../inventory/types.ts";
import type { IdlePoseController } from "../poses/idlePoseController.ts";
import {
  applyElswordCharacterShader,
  createContactShadowMesh,
  createShaderGlobals,
  disposeShadedObjectTree,
  type ElswordShaderGlobals,
} from "../scene/characterShaders.ts";
import { AnimeCharacterLifeRig } from "../scene/animeFaceRig.ts";
import { EquipmentVisualManager, type GearManifest } from "../scene/equipmentVisuals.ts";
import { SecondarySpringPhysicsRig } from "../scene/secondarySpringPhysics.ts";
import {
  computeLobbySafeRect,
  computeShowcaseCameraFraming,
  type ShowcaseSafeRect,
} from "../scene/showcaseFraming.ts";
import type { LobbyCharacterTemplate } from "./types.ts";

const LOBBY_HERO_WEAPON_BONES: Readonly<Record<string, string>> = {
  elsword: "Dummy1_Rhand",
  aisha: "Dummy1_Rhand",
  rena: "Dummy2_Lhand",
  raven: "Dummy1_Rhand",
  eve: "Dummy1_Rhand",
  chung: "Dummy1_Rhand",
  ara: "Dummy3_Weapon",
  elesis: "Dummy3_Weapon",
};

/**
 * Computes the exact Y-axis rotation (radians) that aims a KOG Lobby GLB's skinned `Face`
 * directly toward the `+Z` showcase camera (with a subtle +0.08 rad heroic 3/4 turn).
 * Eliminates the legacy hardcoded `-Math.PI / 2` sideways/rear-facing bug across all 8 heroes.
 */
export function computeCanonicalFrontYaw(
  root: THREE.Object3D,
  waitClip?: THREE.AnimationClip | null,
  heroicOffsetRad = 0.08
): number {
  const prevRotY = root.rotation.y;
  root.rotation.y = 0;

  let tempMixer: THREE.AnimationMixer | null = null;
  if (waitClip) {
    tempMixer = new THREE.AnimationMixer(root);
    const act = tempMixer.clipAction(waitClip);
    act.reset().play();
    tempMixer.setTime(Math.min(0.5, Math.max(0.05, waitClip.duration * 0.25)));
  }
  root.updateMatrixWorld(true);

  let faceMesh: THREE.SkinnedMesh | null = null;
  root.traverse((obj) => {
    if (!faceMesh && (obj as THREE.SkinnedMesh).isSkinnedMesh && /face/i.test(obj.name)) {
      faceMesh = obj as THREE.SkinnedMesh;
    }
  });

  let yaw = -0.55;
  if (faceMesh) {
    const fm = faceMesh as THREE.SkinnedMesh;
    const pos = fm.geometry?.attributes?.position;
    const norm = fm.geometry?.attributes?.normal;
    if (pos && norm && pos.count > 0) {
      const avg = new THREE.Vector3();
      const v0 = new THREE.Vector3();
      const v1 = new THREE.Vector3();
      const n0 = new THREE.Vector3();
      const step = Math.max(1, Math.floor(pos.count / 90));
      for (let i = 0; i < pos.count; i += step) {
        v0.fromBufferAttribute(pos, i);
        v1.copy(v0);
        fm.applyBoneTransform(i, v1);
        n0.fromBufferAttribute(norm, i);
        const vTip = v0.clone().addScaledVector(n0, 0.01);
        fm.applyBoneTransform(i, vTip);
        vTip.sub(v1);
        if (vTip.lengthSq() > 1e-10) {
          avg.add(vTip.normalize());
        }
      }
      avg.y = 0;
      if (avg.lengthSq() > 1e-6) {
        avg.normalize();
        yaw = -Math.atan2(avg.x, avg.z) + heroicOffsetRad;
      }
    }
  }

  if (tempMixer) {
    tempMixer.stopAllAction();
    tempMixer.uncacheRoot(root);
  }
  root.rotation.y = prevRotY;
  return yaw;
}

/**
 * Measures the live skinned vertical height & midpoint of a lobby character rig in Wait pose
 * so shorter heroes (Elsword/Chung) and taller rigs (Raven/Elesis) fill the showcase equally.
 */
export function computeHeroVisualMetrics(
  root: THREE.Object3D,
  waitClip?: THREE.AnimationClip | null
): { worldHeight: number; centerY: number } {
  let tempMixer: THREE.AnimationMixer | null = null;
  if (waitClip) {
    tempMixer = new THREE.AnimationMixer(root);
    const act = tempMixer.clipAction(waitClip);
    act.reset().play();
    tempMixer.setTime(Math.min(0.5, Math.max(0.05, waitClip.duration * 0.25)));
  }
  root.updateMatrixWorld(true);

  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  root.traverse((obj) => {
    const sm = obj as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh && sm.geometry?.attributes?.position) {
      const pos = sm.geometry.attributes.position;
      const step = Math.max(1, Math.floor(pos.count / 120));
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i);
        sm.applyBoneTransform(i, v);
        v.applyMatrix4(sm.matrixWorld);
        box.expandByPoint(v);
      }
    }
  });

  if (tempMixer) {
    tempMixer.stopAllAction();
    tempMixer.uncacheRoot(root);
  }

  if (box.isEmpty()) {
    return { worldHeight: 1.96, centerY: 0.96 };
  }
  const rawH = box.max.y - box.min.y;
  const worldHeight = Math.max(1.82, Math.min(2.24, rawH + 0.1));
  const centerY = Math.max(0.86, Math.min(1.12, (box.min.y + box.max.y) * 0.5));
  return { worldHeight, centerY };
}

export class LobbyStage3D {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly loader = new GLTFLoader();
  private readonly shaderGlobals: ElswordShaderGlobals;
  private readonly glbCache = new Map<string, ArrayBuffer>();

  private readonly pedestalGroup = new THREE.Group();
  private readonly charHolder = new THREE.Group();
  private readonly contactShadow: THREE.Mesh;
  private readonly floorHaloMesh: THREE.Mesh;
  private readonly ringMesh: THREE.Mesh;
  private readonly shockwaveMesh: THREE.Mesh;
  private readonly energyPillarMesh: THREE.Mesh;
  private readonly accentRimLight: THREE.PointLight;
  private readonly currentAccentColor = new THREE.Color(0xfde047);
  private readonly targetAccentColor = new THREE.Color(0xfde047);
  private readonly outerAstrolabe = new THREE.Group();
  private readonly pedestalMotes: THREE.Points;
  private readonly inflightGlbFetches = new Map<string, Promise<ArrayBuffer | null>>();
  private onLoadingStateChange: ((loading: boolean, error: string | null) => void) | null = null;
  private prewarmStarted = false;
  private heroWorldHeight = 1.96;
  private heroCenterY = 0.96;
  private parallaxTargetX = 0;
  private parallaxTargetY = 0;
  private parallaxX = 0;
  private parallaxY = 0;

  private activeCharId = "";
  private activeGlbObj: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private waitAction: THREE.AnimationAction | null = null;
  private readyAction: THREE.AnimationAction | null = null;
  private readyTimer = 0;
  private readonly lifeRig = new AnimeCharacterLifeRig();
  private readonly springRig = new SecondarySpringPhysicsRig();
  private readonly equipmentVisuals: EquipmentVisualManager;
  private externalManifestLoader: (() => Promise<GearManifest | null>) | null = null;
  private poseController: IdlePoseController | null = null;

  private baseUrl = "/staging/assets";
  private framingMode: "create" | "select" = "select";
  private cameraZoomMode: "full" | "closeup" = "full";
  private zoomBlend = 0;
  private entrancePulse = 0;
  private baseCameraDist = 4.75;
  private baseLookY = 0.92;
  private baseCamY = 1.16;
  private customSafeRect: ShowcaseSafeRect | null = null;
  private running = false;
  private rafId = 0;
  private lastT = 0;
  private loadSeq = 0;
  private attachedRigSeq = 0;

  // Interactive 360° turntable rotation with multi-touch isolation & kinetic inertia
  private yaw = 0;
  private targetYaw = 0;
  private spinVelocity = 0;
  private activePointerId: number | null = null;
  private lastPointerX = 0;
  private lastPointerT = 0;
  private cleanupTurntable: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement, baseUrl = "/staging/assets") {
    this.canvas = canvas;
    this.baseUrl = baseUrl;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.2, 50);
    this.camera.position.set(0, 1.38, 4.75);
    this.camera.lookAt(0, 0.98, 0);

    this.shaderGlobals = createShaderGlobals();
    this.shaderGlobals.uPlayerFootY.value = 0;
    this.shaderGlobals.uSunDir.value.set(0.42, 0.65, 0.63).normalize();
    this.equipmentVisuals = new EquipmentVisualManager(this.shaderGlobals, 4);
    this.equipmentVisuals.setPreserveDefaultWeaponWhenEmpty(true);

    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x1e293b, 1.05);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff9ed, 1.38);
    key.position.set(2.4, 4.4, 4.6);
    this.scene.add(key);
    this.accentRimLight = new THREE.PointLight(0xfde047, 2.6, 8.2, 1.35);
    this.accentRimLight.position.set(-1.55, 1.85, -1.25);
    this.scene.add(this.accentRimLight);

    // Bespoke HEAV3NS Celestial Astrolabe Lobby Pedestal + Grounded Contact Shadow
    const baseGeo = new THREE.CylinderGeometry(0.95, 1.18, 0.14, 48);
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x101934,
      roughness: 0.72,
      metalness: 0.28,
      transparent: true,
      opacity: 0.92,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = -0.07;
    this.pedestalGroup.add(baseMesh);

    const lipGeo = new THREE.TorusGeometry(1.06, 0.018, 10, 64);
    lipGeo.rotateX(Math.PI / 2);
    const lipMat = new THREE.MeshBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const lipMesh = new THREE.Mesh(lipGeo, lipMat);
    lipMesh.position.y = 0.01;
    this.outerAstrolabe.add(lipMesh);

    const pipGeo = new THREE.OctahedronGeometry(0.042, 0);
    const pipMat = new THREE.MeshBasicMaterial({
      color: 0xfef9c3,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const pip = new THREE.Mesh(pipGeo, pipMat);
      pip.position.set(Math.cos(a) * 1.14, 0.02, Math.sin(a) * 1.14);
      pip.scale.set(0.7, 1.4, 0.7);
      this.outerAstrolabe.add(pip);
    }
    this.pedestalGroup.add(this.outerAstrolabe);

    const ringGeo = new THREE.RingGeometry(0.84, 0.98, 56);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      toneMapped: false,
      depthWrite: false,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, ringMat);
    this.ringMesh.position.y = 0.008;
    this.pedestalGroup.add(this.ringMesh);

    const shockGeo = new THREE.RingGeometry(0.78, 0.96, 64);
    shockGeo.rotateX(-Math.PI / 2);
    const shockMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      depthWrite: false,
    });
    this.shockwaveMesh = new THREE.Mesh(shockGeo, shockMat);
    this.shockwaveMesh.position.y = 0.014;
    this.shockwaveMesh.visible = false;
    this.pedestalGroup.add(this.shockwaveMesh);

    const pillarGeo = new THREE.CylinderGeometry(1.02, 0.94, 2.5, 40, 1, true);
    const pillarMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xfde047) },
        uOpacity: { value: 0.08 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          float vertFade = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.2) * smoothstep(0.0, 0.08, vUv.y);
          float edgeSoft = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.7);
          float alpha = vertFade * edgeSoft * uOpacity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.energyPillarMesh = new THREE.Mesh(pillarGeo, pillarMat);
    this.energyPillarMesh.position.y = 1.25;
    this.pedestalGroup.add(this.energyPillarMesh);

    const moteCount = 18;
    const motePositions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      const a = (i / moteCount) * Math.PI * 2;
      const r = 0.88 + (i % 3) * 0.14;
      motePositions[i * 3] = Math.cos(a) * r;
      motePositions[i * 3 + 1] = 0.08 + (i % 5) * 0.24;
      motePositions[i * 3 + 2] = Math.sin(a) * r;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute("position", new THREE.BufferAttribute(motePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      color: 0xfde68a,
      size: 0.048,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.pedestalMotes = new THREE.Points(moteGeo, moteMat);
    this.pedestalGroup.add(this.pedestalMotes);

    this.contactShadow = createContactShadowMesh();
    this.contactShadow.position.y = 0.005;
    this.pedestalGroup.add(this.contactShadow);

    // Soft additive studio floor halo grounding the astrolabe pedestal cleanly into the stage
    const haloGeo = new THREE.PlaneGeometry(3.5, 3.5);
    haloGeo.rotateX(-Math.PI / 2);
    const haloMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xfde047) },
        uOpacity: { value: 0.24 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float glow = exp(-d * d * 4.4) * smoothstep(1.0, 0.25, d);
          gl_FragColor = vec4(uColor, glow * uOpacity);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.floorHaloMesh = new THREE.Mesh(haloGeo, haloMat);
    this.floorHaloMesh.position.y = -0.11;
    this.pedestalGroup.add(this.floorHaloMesh);

    this.scene.add(this.pedestalGroup);
    this.scene.add(this.charHolder);

    this.bindPointerTurntable();
    this.resize();
  }

  public setPoseController(ctrl: IdlePoseController): void {
    this.poseController = ctrl;
  }

  public setGearManifest(manifest: GearManifest, baseUrl = this.baseUrl): void {
    this.equipmentVisuals.setManifest(manifest, baseUrl);
  }

  public setGearManifestLoader(loader: () => Promise<GearManifest | null>): void {
    this.externalManifestLoader = loader;
  }

  private async ensureGearManifest(): Promise<GearManifest | null> {
    const existing = this.equipmentVisuals.getManifest();
    if (existing) return existing;
    if (this.externalManifestLoader) {
      const loaded = await this.externalManifestLoader();
      if (loaded) {
        this.equipmentVisuals.setManifest(loaded, this.baseUrl);
        return loaded;
      }
    }
    return this.equipmentVisuals.loadManifest(this.baseUrl);
  }

  public setAccentColor(hex: string): void {
    if (!hex) return;
    this.targetAccentColor.set(hex);
  }

  public setLoadingStateHandler(
    fn: ((loading: boolean, error: string | null) => void) | null
  ): void {
    this.onLoadingStateChange = fn;
  }

  private fetchLobbyGlbBuffer(relPath: string): Promise<ArrayBuffer | null> {
    const cached = this.glbCache.get(relPath);
    if (cached) return Promise.resolve(cached);
    const inflight = this.inflightGlbFetches.get(relPath);
    if (inflight) return inflight;
    const job = (async (): Promise<ArrayBuffer | null> => {
      try {
        const resp = await fetch(`${this.baseUrl}/${relPath}`);
        if (!resp.ok) return null;
        const arr = await resp.arrayBuffer();
        this.glbCache.set(relPath, arr);
        return arr;
      } catch {
        return null;
      } finally {
        this.inflightGlbFetches.delete(relPath);
      }
    })();
    this.inflightGlbFetches.set(relPath, job);
    return job;
  }

  /**
   * Low-priority background speculative pre-warming of all 8 hero lobby GLBs so
   * clicking any LARGE portrait icon switches 3D heroes with near-zero latency.
   */
  public prewarmHeroes(templates: readonly LobbyCharacterTemplate[]): void {
    if (this.prewarmStarted) return;
    const navConn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (navConn?.saveData) return;
    this.prewarmStarted = true;
    const queue = templates.filter((t) => Boolean(t.lobbyGlb) && !this.glbCache.has(t.lobbyGlb));
    if (queue.length === 0) return;

    let cursor = 0;
    const pump = async () => {
      while (cursor < queue.length) {
        const batch = queue.slice(cursor, cursor + 2);
        cursor += batch.length;
        await Promise.all(batch.map((t) => this.fetchLobbyGlbBuffer(t.lobbyGlb)));
        await new Promise((r) => setTimeout(r, 120));
      }
    };
    setTimeout(() => {
      void pump();
    }, 650);
  }

  public setCameraZoomMode(mode: "full" | "closeup"): void {
    if (this.cameraZoomMode === mode) return;
    this.cameraZoomMode = mode;
    this.resize();
  }

  public getCameraZoomMode(): "full" | "closeup" {
    return this.cameraZoomMode;
  }

  public triggerShowcasePulse(): void {
    const reducedMotion =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    this.entrancePulse = reducedMotion ? 0 : 1.0;
    this.shockwaveMesh.visible = !reducedMotion;
    this.playReadyAction();
  }

  private bindPointerTurntable(): void {
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      if (this.activePointerId !== null) return;
      this.activePointerId = e.pointerId;
      this.lastPointerX = e.clientX;
      this.lastPointerT = performance.now();
      this.spinVelocity = 0;
      try {
        this.canvas.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore capture failure on synthetic events
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (this.activePointerId === null || e.pointerId !== this.activePointerId) return;
      const now = performance.now();
      const dtSec = Math.max(0.004, (now - this.lastPointerT) / 1000);
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      this.lastPointerT = now;
      const deltaRad = dx * 0.012;
      this.targetYaw += deltaRad;
      this.spinVelocity = this.spinVelocity * 0.45 + (deltaRad / dtSec) * 0.55;
    };
    const releaseDrag = (e?: PointerEvent) => {
      if (this.activePointerId === null) return;
      if (e && e.pointerId !== this.activePointerId) return;
      const pid = this.activePointerId;
      this.activePointerId = null;
      try {
        if (this.canvas.hasPointerCapture?.(pid)) {
          this.canvas.releasePointerCapture(pid);
        }
      } catch {
        // Ignore capture release errors
      }
      if (performance.now() - this.lastPointerT > 90) {
        this.spinVelocity = 0;
      } else {
        this.spinVelocity = Math.max(-7.5, Math.min(7.5, this.spinVelocity));
      }
    };
    const onWindowBlur = () => {
      this.activePointerId = null;
      this.spinVelocity = 0;
    };
    const onDblClick = () => {
      this.spinVelocity = 0;
      this.targetYaw = 0;
    };
    const onGlobalPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || this.activePointerId !== null) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      this.parallaxTargetX = Math.max(-1, Math.min(1, nx)) * 0.11;
      this.parallaxTargetY = Math.max(-1, Math.min(1, -ny)) * 0.04;
    };

    this.canvas.addEventListener("pointerdown", onPointerDown);
    this.canvas.addEventListener("pointermove", onPointerMove);
    this.canvas.addEventListener("pointerup", releaseDrag);
    this.canvas.addEventListener("pointercancel", releaseDrag);
    this.canvas.addEventListener("lostpointercapture", releaseDrag);
    this.canvas.addEventListener("dblclick", onDblClick);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("pointermove", onGlobalPointerMove, { passive: true });

    this.cleanupTurntable = () => {
      this.canvas.removeEventListener("pointerdown", onPointerDown);
      this.canvas.removeEventListener("pointermove", onPointerMove);
      this.canvas.removeEventListener("pointerup", releaseDrag);
      this.canvas.removeEventListener("pointercancel", releaseDrag);
      this.canvas.removeEventListener("lostpointercapture", releaseDrag);
      this.canvas.removeEventListener("dblclick", onDblClick);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("pointermove", onGlobalPointerMove);
    };
  }

  public setFramingMode(mode: "create" | "select"): void {
    if (this.framingMode === mode) return;
    this.framingMode = mode;
    this.customSafeRect = null;
    this.resize();
  }

  public setSafeRect(rect: ShowcaseSafeRect | null): void {
    this.customSafeRect = rect;
    this.resize();
  }

  private applyCameraFraming(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(120, parent.clientWidth);
    const h = Math.max(160, parent.clientHeight);
    const safeRect = this.customSafeRect ?? computeLobbySafeRect(w, h, this.framingMode);
    const zt = this.zoomBlend;
    // Include pedestal vertical overhang (~0.24m below feet in perspective) in Full-Body mode
    // so the entire celestial astrolabe ring & crystals rest cleanly above the bottom dock!
    const fullH = this.heroWorldHeight + 0.24;
    const closeH = Math.min(1.26, this.heroWorldHeight * 0.64);
    const worldHeight = fullH + (closeH - fullH) * zt;
    const worldWidth = 1.52 + (1.06 - 1.52) * zt;
    const framing = computeShowcaseCameraFraming({
      viewportW: w,
      viewportH: h,
      safeRect,
      fovDeg: this.camera.fov,
      worldHeight,
      worldWidth,
      heightFillRatio: 0.87 + 0.02 * zt,
      widthFillRatio: 0.86,
      verticalCenterBias: 0.5,
      minDist: 1.95 + (2.6 - 1.95) * (1 - zt),
      maxDist: 9.2,
    });

    const dollyOffset = this.entrancePulse * this.entrancePulse * (0.52 - 0.2 * zt);
    // Center Full-Body vertical midpoint across [-0.22m pedestal front lip .. heroWorldHeight head top]
    const fullLookY = this.heroCenterY - 0.1;
    const closeLookY = this.heroCenterY + this.heroWorldHeight * 0.16;
    this.baseLookY = fullLookY + (closeLookY - fullLookY) * zt;
    // Heroic eye-level cinema perspective (slight +0.08m elevation instead of looking down from above)
    this.baseCamY = this.baseLookY + 0.08 - 0.04 * zt;
    this.baseCameraDist = framing.distance;
    this.camera.position.set(
      this.parallaxX,
      this.baseCamY + this.parallaxY,
      this.baseCameraDist + dollyOffset
    );
    this.camera.lookAt(0, this.baseLookY, 0);
    this.camera.setViewOffset(w, h, framing.offsetX, framing.offsetY, w, h);
    this.camera.updateProjectionMatrix();
  }

  public resize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(120, parent.clientWidth);
    const h = Math.max(160, parent.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.camera.aspect = w / h;
    this.applyCameraFraming();
    this.renderer.setSize(w, h, false);
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.lastT = performance.now();
    this.resize();
    const tick = (now: number) => {
      if (!this.running) return;
      const dt = Math.min((now - this.lastT) / 1000, 0.05);
      this.lastT = now;
      this.update(dt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  public async showCharacter(
    tpl: LobbyCharacterTemplate,
    playReady = true,
    equipped?: Partial<Record<EquipSlotId, InventoryItem>>
  ): Promise<void> {
    // Accent palette smoothly transitions toward selected hero's signature hue
    this.targetAccentColor.set(tpl.accent);

    const desiredEquipped = equipped ?? buildStarterCostumeEquipped(tpl.id);
    const seq = ++this.loadSeq;

    // Fast path: same hero is already mounted on stage -> atomically sync updated outfit without reloading GLB
    if (this.activeCharId === tpl.id && this.activeGlbObj) {
      const manifest = await this.ensureGearManifest();
      if (seq !== this.loadSeq || this.activeCharId !== tpl.id || !this.activeGlbObj) return;
      if (manifest) {
        await this.equipmentVisuals.syncEquipped(desiredEquipped);
      }
      if (seq !== this.loadSeq) return;
      this.onLoadingStateChange?.(false, null);
      if (playReady) this.triggerShowcasePulse();
      return;
    }

    if (!tpl.lobbyGlb) return;
    const wasCached = this.glbCache.has(tpl.lobbyGlb);
    if (!wasCached) {
      this.onLoadingStateChange?.(true, null);
    }
    const glbPromise = this.fetchLobbyGlbBuffer(tpl.lobbyGlb);
    const manifestPromise = this.ensureGearManifest();

    const [buf, manifest] = await Promise.all([glbPromise, manifestPromise]);
    if (seq !== this.loadSeq) return;
    if (!buf) {
      this.onLoadingStateChange?.(false, `Unable to load 3D showcase for ${tpl.name}.`);
      return;
    }

    // Parse lobby GLB AND pre-warm all required costume GLBs off-scene while previous hero remains visible!
    const [gltf] = await Promise.all([
      this.loader.parseAsync(buf.slice(0), ""),
      manifest ? this.equipmentVisuals.preloadEquippedGlbs(desiredEquipped, tpl.id) : Promise.resolve(),
    ]);
    if (seq !== this.loadSeq) {
      disposeShadedObjectTree(gltf.scene);
      return;
    }

    // Apply cel shaders & prepare rig OFF-SCENE (not yet added to charHolder -> zero bare-armor frames!)
    const meshes: (THREE.Mesh | THREE.SkinnedMesh)[] = [];
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh || (obj as THREE.Mesh).isMesh) {
        obj.frustumCulled = false;
        meshes.push(obj as THREE.Mesh | THREE.SkinnedMesh);
      }
    });
    for (const m of meshes) {
      applyElswordCharacterShader(m, this.shaderGlobals, m.name, 4, {
        enableOutline: true,
        castShadow: false,
      });
    }

    this.clearCurrentCharacter();
    this.activeCharId = tpl.id;
    this.attachedRigSeq = seq;
    this.equipmentVisuals.attachCharacterRig(
      gltf.scene,
      {
        heroId: tpl.id,
        weaponAttachBone: LOBBY_HERO_WEAPON_BONES[tpl.id] ?? "Dummy1_Rhand",
        supportsGearManifestSwap: true,
      },
      { deferSync: true }
    );
    if (manifest) {
      await this.equipmentVisuals.syncEquipped(desiredEquipped);
    }
    if (seq !== this.loadSeq) {
      if (this.attachedRigSeq === seq) {
        this.equipmentVisuals.detachCharacterRig();
      }
      disposeShadedObjectTree(gltf.scene);
      if (this.activeCharId === tpl.id && !this.activeGlbObj) {
        this.activeCharId = "";
      }
      return;
    }

    this.lifeRig.attach(gltf.scene, tpl.id, 4);
    this.springRig.attach(gltf.scene, tpl.id);

    // Mathematically align hero's skinned Face normal directly toward the +Z showcase camera
    // AND measure actual skinned rig height so every hero fills the showcase equally!
    const waitClipForFacing =
      gltf.animations.find((clip) => clip.name === tpl.waitClip) ?? gltf.animations[0] ?? null;
    gltf.scene.rotation.y = computeCanonicalFrontYaw(gltf.scene, waitClipForFacing);
    const metrics = computeHeroVisualMetrics(gltf.scene, waitClipForFacing);
    this.heroWorldHeight = metrics.worldHeight;
    this.heroCenterY = metrics.centerY;
    this.applyCameraFraming();
    const reducedMotion =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    this.spinVelocity = 0;
    this.targetYaw = 0;
    this.yaw = playReady && !reducedMotion ? -0.32 : 0;
    if (playReady && !reducedMotion) {
      this.entrancePulse = 1.0;
      this.shockwaveMesh.visible = true;
    }

    this.mixer = new THREE.AnimationMixer(gltf.scene);
    this.waitAction = null;
    this.readyAction = null;
    for (const clip of gltf.animations) {
      const act = this.mixer.clipAction(clip);
      if (clip.name === tpl.waitClip) {
        act.setLoop(THREE.LoopRepeat, Infinity);
        this.waitAction = act;
      } else if (clip.name === tpl.readyClip) {
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
        this.readyAction = act;
      }
    }
    if (!this.waitAction && gltf.animations[0]) {
      this.waitAction = this.mixer.clipAction(gltf.animations[0]);
      this.waitAction.setLoop(THREE.LoopRepeat, Infinity);
    }

    if (playReady && this.readyAction) {
      this.playReadyAction();
    } else if (this.waitAction) {
      this.waitAction.reset().play();
    }
    // Evaluate keyframe 0 before mounting into charHolder so zero T-pose frames ever paint
    this.mixer.update(0);
    this.charHolder.add(gltf.scene);
    this.activeGlbObj = gltf.scene;
    this.onLoadingStateChange?.(false, null);

    // Lazily upgrade Lobby turntable wait pose to the player's saved custom idle or authentic class stance!
    if (this.poseController) {
      const activeClassId = tpl.secondClasses?.[0]?.id ?? undefined;
      const lobbyPose = this.poseController.getLobbyShowcasePose(tpl.id, activeClassId);
      if (lobbyPose && lobbyPose.pack !== "builtin") {
        void this.poseController.ensurePackLoaded(tpl.id, lobbyPose.pack).then((clips) => {
          if (seq !== this.loadSeq || !this.mixer) return;
          const hit = clips.find((c) => c.name === lobbyPose.clipName);
          if (!hit) return;
          const nextWait = this.mixer.clipAction(hit);
          nextWait.setLoop(THREE.LoopRepeat, Infinity);
          nextWait.clampWhenFinished = false;
          if (this.readyTimer <= 0 && this.waitAction && this.waitAction !== nextWait) {
            this.waitAction.fadeOut(0.2);
            nextWait.reset().setEffectiveWeight(1.0).fadeIn(0.2).play();
          }
          this.waitAction = nextWait;
        });
      }
    }
  }

  public playReadyAction(): void {
    if (!this.readyAction || this.readyAction === this.waitAction) return;
    if (this.waitAction) {
      this.waitAction.enabled = true;
      this.waitAction.fadeOut(0.12);
    }
    this.readyAction.reset();
    this.readyAction.enabled = true;
    this.readyAction.setEffectiveWeight(1.0);
    this.readyAction.fadeIn(0.12).play();
    this.readyTimer = Math.max(0.4, this.readyAction.getClip().duration);
    this.springRig.triggerImpulse(-2.2, 0.45, 0.5);
  }

  public getSecondaryPhysicsDiagnostics() {
    return this.springRig.getDiagnostics();
  }

  public getEquipmentDiagnostics() {
    return this.equipmentVisuals.getActiveVisualSummary();
  }

  public getActiveCharId(): string {
    return this.activeCharId;
  }

  public getAnimationDiagnostics(): {
    charId: string;
    waitClip: string;
    waitDuration: number;
    waitTime: number;
    waitRunning: boolean;
    readyTimer: number;
  } {
    return {
      charId: this.activeCharId,
      waitClip: this.waitAction ? this.waitAction.getClip().name : "",
      waitDuration: this.waitAction ? this.waitAction.getClip().duration : 0,
      waitTime: this.waitAction ? this.waitAction.time : 0,
      waitRunning: this.waitAction ? this.waitAction.isRunning() : false,
      readyTimer: this.readyTimer,
    };
  }

  private clearCurrentCharacter(): void {
    this.equipmentVisuals.detachCharacterRig();
    this.springRig.detach();
    this.lifeRig.dispose();
    this.springRig.preMixerRestore();
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.mixer.getRoot());
      this.mixer = null;
    }
    this.waitAction = null;
    this.readyAction = null;
    this.readyTimer = 0;
    if (this.activeGlbObj) {
      disposeShadedObjectTree(this.activeGlbObj);
      this.activeGlbObj = null;
    }
  }

  private update(dt: number): void {
    this.shaderGlobals.uTime.value += dt;
    this.springRig.preMixerRestore();
    if (this.mixer) {
      this.mixer.update(dt);
      if (this.readyTimer > 0) {
        this.readyTimer -= dt;
        if (this.readyTimer <= 0 && this.waitAction) {
          if (this.readyAction && this.readyAction !== this.waitAction) {
            this.readyAction.enabled = true;
            this.readyAction.fadeOut(0.22);
          }
          this.waitAction.reset();
          this.waitAction.enabled = true;
          this.waitAction.setEffectiveWeight(1.0);
          this.waitAction.fadeIn(0.22).play();
        }
      }
    }
    this.equipmentVisuals.update(dt, false);
    this.lifeRig.update(dt, { allowBlink: true, allowMicroLife: this.readyTimer <= 0 });

    if (this.activePointerId === null && Math.abs(this.spinVelocity) > 0.02) {
      this.targetYaw += this.spinVelocity * dt;
      this.spinVelocity *= Math.exp(-5.5 * dt);
      if (Math.abs(this.spinVelocity) <= 0.02) this.spinVelocity = 0;
    }
    this.yaw += (this.targetYaw - this.yaw) * Math.min(1, dt * 11);
    this.charHolder.rotation.y = this.yaw;
    this.springRig.postMixerStep(dt, this.charHolder, {
      onGround: true,
      speedMps: 0,
      velYMps: 0,
      rootYawRad: this.yaw,
      clipName: this.readyTimer > 0 ? "LobbyReadyAction" : "LobbyWait",
    });

    const targetZoom = this.cameraZoomMode === "closeup" ? 1 : 0;
    const zoomDelta = targetZoom - this.zoomBlend;
    let cameraDirty = false;
    if (Math.abs(zoomDelta) > 0.002) {
      this.zoomBlend += zoomDelta * Math.min(1, dt * 8.5);
      cameraDirty = true;
    } else if (this.zoomBlend !== targetZoom) {
      this.zoomBlend = targetZoom;
      cameraDirty = true;
    }
    if (this.entrancePulse > 0) {
      this.entrancePulse = Math.max(0, this.entrancePulse - dt * 1.85);
      cameraDirty = true;
      const t = 1 - this.entrancePulse;
      const scale = 0.85 + t * 1.38;
      this.shockwaveMesh.scale.set(scale, 1, scale);
      (this.shockwaveMesh.material as THREE.MeshBasicMaterial).opacity =
        this.entrancePulse * this.entrancePulse * 0.72;
      if (this.entrancePulse <= 0) {
        this.shockwaveMesh.visible = false;
      }
    }
    const reducedMotion =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    const pxGoal = reducedMotion ? 0 : this.parallaxTargetX;
    const pyGoal = reducedMotion ? 0 : this.parallaxTargetY;
    if (Math.abs(pxGoal - this.parallaxX) > 0.0008 || Math.abs(pyGoal - this.parallaxY) > 0.0008) {
      const k = Math.min(1, dt * 6);
      this.parallaxX += (pxGoal - this.parallaxX) * k;
      this.parallaxY += (pyGoal - this.parallaxY) * k;
      cameraDirty = true;
    }
    if (cameraDirty) {
      this.applyCameraFraming();
    }

    // Smoothly crossfade stage rim light, floor halo, pedestal ring, shockwave, volumetric aura, and motes
    this.currentAccentColor.lerp(this.targetAccentColor, Math.min(1, dt * 8));
    (this.ringMesh.material as THREE.MeshBasicMaterial).color.copy(this.currentAccentColor);
    (this.shockwaveMesh.material as THREE.MeshBasicMaterial).color.copy(this.currentAccentColor);
    const floorMat = this.floorHaloMesh.material as THREE.ShaderMaterial;
    (floorMat.uniforms.uColor.value as THREE.Color).copy(this.currentAccentColor);
    floorMat.uniforms.uOpacity.value = 0.24 + this.entrancePulse * 0.24;
    const pillarMat = this.energyPillarMesh.material as THREE.ShaderMaterial;
    (pillarMat.uniforms.uColor.value as THREE.Color).copy(this.currentAccentColor);
    pillarMat.uniforms.uOpacity.value = 0.09 + this.entrancePulse * this.entrancePulse * 0.34;
    (this.pedestalMotes.material as THREE.PointsMaterial).color.copy(this.currentAccentColor);
    this.accentRimLight.color.copy(this.currentAccentColor);
    this.accentRimLight.intensity = 2.0 + this.entrancePulse * 3.2;

    this.energyPillarMesh.rotation.y -= dt * (0.35 + this.entrancePulse * 1.4);

    const pulse = 0.55 + 0.2 * Math.sin(this.shaderGlobals.uTime.value * 2.5) + this.entrancePulse * 0.22;
    (this.ringMesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, pulse);
    this.outerAstrolabe.rotation.y += dt * (0.22 + this.entrancePulse * 1.45);
    this.pedestalMotes.rotation.y -= dt * (0.16 + this.entrancePulse * 1.1);
    this.pedestalMotes.position.y = Math.sin(this.shaderGlobals.uTime.value * 1.4) * 0.06 + this.entrancePulse * 0.14;

    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.stop();
    this.cleanupTurntable?.();
    this.cleanupTurntable = null;
    this.clearCurrentCharacter();
    this.renderer.dispose();
  }
}

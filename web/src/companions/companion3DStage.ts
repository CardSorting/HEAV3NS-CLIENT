/**
 * Interactive Live 3D Companion & Mount Showcase Stage (`companion3DStage.ts`).
 *
 * Renders the currently focused owned Pet or Riding Mount on a glowing celestial
 * turntable pedestal inside `#win-companions` using a single lazy WebGL2 context:
 *   - Full EC-ART-01 anime cel shading (`applyElswordCharacterShader`) + BlackEdge outlines
 *   - True posed skinned 3D bounding-box camera framing (`computeCompanionShowcaseFraming`)
 *     so all 82 Pets (ground & flying) and all 26 Riding Mounts frame cleanly without cropping
 *   - 360° pointer drag-to-spin turntable with smooth inertia + clamped wheel zoom
 *   - Tap-on-model to trigger signature greeting / flourish animation + authentic OGG SFX
 *   - Differential `(kind, id)` reconciliation so UI re-renders never reload or flash the model
 *   - Zero idle GPU cost: lazy WebGL creation, strict `stop()` on window close / tab hide,
 *     LRU GLB `ArrayBuffer` cache, full GPU resource disposal, and `webglcontextlost` recovery
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { MountSpec, PetCommandType, PetSpec } from "./types.ts";
import {
  applyElswordCharacterShader,
  createContactShadowMesh,
  createShaderGlobals,
  disposeShadedObjectTree,
  type ElswordShaderGlobals,
} from "../scene/characterShaders.ts";

export type ShowcaseCompanionKind = "pet" | "mount";
export type ShowcaseMountActionId = "habit" | "sit" | "dash" | "start";

export interface CompanionBounds3D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface CompanionCameraFraming {
  distance: number;
  camY: number;
  lookY: number;
  pedestalRadius: number;
}

export interface ShowcaseAnimationOption<T extends string = string> {
  id: T;
  icon: string;
  label: string;
  clipCandidates: readonly string[];
  hold?: boolean;
  sfxKeys?: readonly string[];
}

export const SHOWCASE_PET_ACTIONS: readonly ShowcaseAnimationOption<PetCommandType>[] = [
  { id: "hello", icon: "👋", label: "Hello", clipCandidates: ["hello", "cute1", "happy1", "cheer"], sfxKeys: ["hello", "cute"] },
  { id: "cute", icon: "✨", label: "Cute", clipCandidates: ["cute1", "cute2", "happy1", "hello"], sfxKeys: ["cute", "hello"] },
  { id: "cheer", icon: "📣", label: "Cheer", clipCandidates: ["cheer", "happy2", "cute2", "hello"], sfxKeys: ["cheer", "cute"] },
  { id: "happy", icon: "😄", label: "Joy", clipCandidates: ["happy1", "happy2", "cute1", "cheer"], sfxKeys: ["cute", "hello"] },
  { id: "sit", icon: "🪑", label: "Sit", clipCandidates: ["sitloop", "sit_loop", "sitwait", "sit", "sit_ready", "sitready"], hold: true },
  { id: "sleep", icon: "💤", label: "Sleep", clipCandidates: ["sleeploop", "sleep", "sleepstart"], hold: true },
];

export const SHOWCASE_MOUNT_ACTIONS: readonly ShowcaseAnimationOption<ShowcaseMountActionId>[] = [
  { id: "habit", icon: "✨", label: "Flourish", clipCandidates: ["waithabit", "start"], sfxKeys: ["habit", "start"] },
  { id: "sit", icon: "🪑", label: "Rest", clipCandidates: ["sitwait", "sitready", "sitdown"], hold: true },
  { id: "dash", icon: "💨", label: "Gallop", clipCandidates: ["dash", "walk"], sfxKeys: ["dash", "start"] },
  { id: "start", icon: "🌟", label: "Entrance", clipCandidates: ["start", "waithabit"], sfxKeys: ["start", "habit"] },
];

/** Default flattering 3/4 facing yaw in radians (KOG models face local +X; -PI/2 faces camera +Z). */
export function getDefaultShowcaseYaw(kind: ShowcaseCompanionKind): number {
  return kind === "mount" ? -Math.PI * 0.24 : -Math.PI * 0.37;
}

/**
 * Pure deterministic camera framing calculator for any 3D Pet or Mount.
 * Fits full 3D skinned extents cleanly within the showcase viewport across desktop & mobile ratios.
 */
export function computeCompanionShowcaseFraming(
  bounds: CompanionBounds3D,
  aspect: number,
  fovDeg = 32,
  zoomScale = 1.0,
  isFlying = false
): CompanionCameraFraming {
  const safeAspect = Math.max(0.55, Math.min(2.6, Number.isFinite(aspect) ? aspect : 1.35));
  const safeFov = Math.max(20, Math.min(55, Number.isFinite(fovDeg) ? fovDeg : 32));
  const safeZoom = Math.max(0.74, Math.min(1.38, Number.isFinite(zoomScale) ? zoomScale : 1.0));

  const minY = Number.isFinite(bounds.minY) ? bounds.minY : 0;
  const maxY = Number.isFinite(bounds.maxY) && bounds.maxY > minY + 0.15 ? bounds.maxY : minY + 1.1;
  const width = Math.max(0.45, Math.min(4.8, (bounds.maxX - bounds.minX) || 0.9));
  const height = Math.max(0.45, Math.min(3.8, maxY - minY));
  const depth = Math.max(0.45, Math.min(4.8, (bounds.maxZ - bounds.minZ) || 0.9));

  // Rotation-invariant horizontal span so 360° turntable spinning never clips snouts, tails, or wings
  const horizSpan = Math.hypot(width, depth) * 0.78;
  const halfFovRad = ((safeFov * Math.PI) / 180) * 0.5;
  const tanHalfV = Math.tan(halfFovRad);
  const tanHalfH = tanHalfV * safeAspect;

  const hoverPad = isFlying ? 0.24 : 0;
  const effectiveHeight = height + hoverPad;
  const distV = (effectiveHeight * 0.5) / (tanHalfV * 0.68);
  const distH = (horizSpan * 0.5) / (tanHalfH * 0.74);
  const baseDist = Math.max(1.85, Math.min(9.5, Math.max(distV, distH) + Math.max(width, depth) * 0.28));
  const distance = Math.max(1.45, Math.min(11.0, baseDist * safeZoom));

  const centerY = minY + height * 0.5 + (isFlying ? 0.16 : 0);
  const lookY = centerY - effectiveHeight * 0.03;
  const camY = lookY + Math.max(0.18, effectiveHeight * 0.16);
  const pedestalRadius = Math.max(0.55, Math.min(2.15, horizSpan * 0.48));

  return { distance, camY, lookY, pedestalRadius };
}

/** Resolves the best available KAC clip key (lowercase) from a candidate list. */
export function resolveShowcaseClip(
  availableClips: readonly string[],
  candidates: readonly string[]
): string | null {
  if (availableClips.length === 0) return null;
  const lowered = new Set(availableClips.map((c) => c.toLowerCase()));
  for (const cand of candidates) {
    const key = cand.toLowerCase();
    if (lowered.has(key)) return key;
  }
  return availableClips[0]?.toLowerCase() ?? null;
}

/** Filters Pet showcase emote actions to those backed by real clips on the given PetSpec. */
export function getAvailablePetShowcaseActions(
  pet: Pick<PetSpec, "clips"> | null
): ShowcaseAnimationOption<PetCommandType>[] {
  if (!pet) return [];
  const clips = pet.clips ?? [];
  if (clips.length === 0) return [...SHOWCASE_PET_ACTIONS];
  const lowered = new Set(clips.map((c) => c.toLowerCase()));
  const matched = SHOWCASE_PET_ACTIONS.filter((opt) =>
    opt.clipCandidates.some((c) => lowered.has(c.toLowerCase()))
  );
  return matched.length > 0 ? matched : SHOWCASE_PET_ACTIONS.slice(0, 4);
}

/** Filters Mount showcase actions to those backed by real clips on the given MountSpec. */
export function getAvailableMountShowcaseActions(
  mount: Pick<MountSpec, "clips"> | null
): ShowcaseAnimationOption<ShowcaseMountActionId>[] {
  if (!mount) return [];
  const clips = mount.clips ?? [];
  if (clips.length === 0) return [...SHOWCASE_MOUNT_ACTIONS];
  const lowered = new Set(clips.map((c) => c.toLowerCase()));
  const matched = SHOWCASE_MOUNT_ACTIONS.filter((opt) =>
    opt.clipCandidates.some((c) => lowered.has(c.toLowerCase()))
  );
  return matched.length > 0 ? matched : SHOWCASE_MOUNT_ACTIONS.slice(0, 2);
}

/** Evaluates posed skinned world-space 3D extents after `mixer.update(0)`. */
function measureSkinnedWorldBounds(root: THREE.Object3D): CompanionBounds3D {
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let found = false;

  root.traverse((obj) => {
    if (obj.userData?.isElswordOutline) return;
    const mesh = obj as THREE.Mesh | THREE.SkinnedMesh;
    if (!mesh.isMesh && !(mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    const pos = mesh.geometry?.attributes?.position;
    if (!pos) return;
    const isSkinned = Boolean((mesh as THREE.SkinnedMesh).isSkinnedMesh);
    const step = pos.count > 2400 ? 3 : 1;
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i);
      if (isSkinned) {
        (mesh as THREE.SkinnedMesh).applyBoneTransform(i, v);
      }
      v.applyMatrix4(mesh.matrixWorld);
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) continue;
      if (v.x < minX) minX = v.x;
      if (v.x > maxX) maxX = v.x;
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
      if (v.z < minZ) minZ = v.z;
      if (v.z > maxZ) maxZ = v.z;
      found = true;
    }
  });

  if (!found) {
    return { minX: -0.5, maxX: 0.5, minY: 0, maxY: 1.0, minZ: -0.5, maxZ: 0.5 };
  }
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

interface LoadedShowcaseRig {
  kind: ShowcaseCompanionKind;
  id: string;
  spec: PetSpec | MountSpec;
  root: THREE.Group;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  activeClip: string;
  bounds: CompanionBounds3D;
  isFlying: boolean;
  baseFootY: number;
}

export interface Companion3DStageCallbacks {
  onModelReady?: (kind: ShowcaseCompanionKind, id: string) => void;
  onModelTap?: (kind: ShowcaseCompanionKind, id: string) => void;
  onWebGlUnavailable?: () => void;
}

export class Companion3DStage {
  private readonly assetBase: string;
  private readonly loader = new GLTFLoader();
  private readonly glbCache = new Map<string, ArrayBuffer>();
  private readonly maxCachedGlbs = 10;
  private readonly cb: Companion3DStageCallbacks;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private shaderGlobals: ElswordShaderGlobals | null = null;
  private pedestalGroup: THREE.Group | null = null;
  private pedestalRing: THREE.Mesh | null = null;
  private shadowMesh: THREE.Mesh | null = null;
  private hostEl: HTMLElement | null = null;

  private rig: LoadedShowcaseRig | null = null;
  private desiredKey: string | null = null;
  private loadSeq = 0;
  private rafId = 0;
  private lastFrameMs = 0;
  private running = false;
  private webglFailed = false;

  // Interactive turntable state
  private yaw = -Math.PI * 0.37;
  private targetYaw = -Math.PI * 0.37;
  private yawVel = 0;
  private zoomScale = 1.0;
  private targetZoomScale = 1.0;
  private hoverPhase = 0;
  private idleSpinPausedUntil = 0;

  // One-shot / hold animation state
  private oneShotTimer = 0;
  private holdMode: string | null = null;
  private activeAudio: HTMLAudioElement | null = null;

  // Pointer drag tracking
  private readonly tmpSize = new THREE.Vector2();
  private activePointerId: number | null = null;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragPrevX = 0;
  private dragged = false;
  private boundCanvas: HTMLCanvasElement | null = null;
  private visibilityListenerBound = false;

  constructor(assetBase = "/staging/assets", cb: Companion3DStageCallbacks = {}) {
    this.assetBase = assetBase;
    this.cb = cb;
  }

  public isReadyFor(kind: ShowcaseCompanionKind, id: string): boolean {
    return Boolean(!this.webglFailed && this.rig && this.rig.kind === kind && this.rig.id === id);
  }

  public isRunning(): boolean {
    return this.running;
  }

  private ensureRenderer(): boolean {
    if (this.webglFailed) return false;
    if (this.renderer && this.scene && this.camera) return true;
    if (typeof window === "undefined" || typeof document === "undefined") {
      this.webglFailed = true;
      return false;
    }

    try {
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
        preserveDrawingBuffer: false,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.className = "cs-stage-canvas";
      renderer.domElement.setAttribute("aria-label", "Interactive 3D Companion Showcase");

      renderer.domElement.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        this.stop();
        this.webglFailed = true;
        this.cb.onWebGlUnavailable?.();
      });
      renderer.domElement.addEventListener("webglcontextrestored", () => {
        this.webglFailed = false;
        if (this.hostEl && this.rig) {
          this.start();
        }
      });

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(32, 1.35, 0.1, 80);

      // Soft studio lighting complementing EC-ART-01 cel shader
      const hemi = new THREE.HemisphereLight(0xfffbeb, 0x1e293b, 0.95);
      const key = new THREE.DirectionalLight(0xfff7ed, 1.25);
      key.position.set(3.2, 5.4, 4.2);
      const rim = new THREE.DirectionalLight(0x7dd3fc, 0.65);
      rim.position.set(-3.5, 2.8, -3.4);
      scene.add(hemi, key, rim);

      const shaderGlobals = createShaderGlobals();
      shaderGlobals.uSunDir.value.set(0.45, 0.72, 0.52).normalize();
      shaderGlobals.uPlayerFootY.value = 0.0;

      // Subtle glowing celestial turntable pedestal disc + outer halo ring
      const pedestalGroup = new THREE.Group();
      pedestalGroup.name = "ShowcasePedestal";
      const discGeo = new THREE.CircleGeometry(1.0, 48);
      discGeo.rotateX(-Math.PI / 2);
      const discMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.11,
        depthWrite: false,
      });
      const discMesh = new THREE.Mesh(discGeo, discMat);
      discMesh.position.y = 0.004;

      const ringGeo = new THREE.RingGeometry(0.94, 1.0, 64);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.position.y = 0.008;

      const innerRingGeo = new THREE.RingGeometry(0.68, 0.705, 48);
      innerRingGeo.rotateX(-Math.PI / 2);
      const innerRingMat = new THREE.MeshBasicMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const innerRingMesh = new THREE.Mesh(innerRingGeo, innerRingMat);
      innerRingMesh.position.y = 0.006;

      pedestalGroup.add(discMesh, ringMesh, innerRingMesh);
      scene.add(pedestalGroup);

      const shadowMesh = createContactShadowMesh();
      shadowMesh.position.y = 0.012;
      scene.add(shadowMesh);

      this.renderer = renderer;
      this.scene = scene;
      this.camera = camera;
      this.shaderGlobals = shaderGlobals;
      this.pedestalGroup = pedestalGroup;
      this.pedestalRing = ringMesh;
      this.shadowMesh = shadowMesh;
      this.bindCanvasInteraction(renderer.domElement);
      this.bindVisibilityListener();
      return true;
    } catch {
      this.webglFailed = true;
      this.cb.onWebGlUnavailable?.();
      return false;
    }
  }

  private bindVisibilityListener(): void {
    if (this.visibilityListenerBound || typeof document === "undefined") return;
    this.visibilityListenerBound = true;
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
  }

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === "undefined") return;
    if (document.hidden) {
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
    } else if (this.running && !this.rafId) {
      this.lastFrameMs = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  private bindCanvasInteraction(canvas: HTMLCanvasElement): void {
    if (this.boundCanvas === canvas) return;
    this.boundCanvas = canvas;

    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      this.activePointerId = e.pointerId;
      this.dragStartX = this.dragPrevX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragged = false;
      this.yawVel = 0;
      this.idleSpinPausedUntil = performance.now() + 4500;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
    });

    canvas.addEventListener("pointermove", (e) => {
      if (this.activePointerId !== e.pointerId) return;
      const dx = e.clientX - this.dragPrevX;
      const totalDist = Math.hypot(e.clientX - this.dragStartX, e.clientY - this.dragStartY);
      this.dragPrevX = e.clientX;
      if (totalDist > 6) {
        this.dragged = true;
      }
      if (this.dragged) {
        const deltaRad = dx * 0.011;
        this.targetYaw += deltaRad;
        this.yaw += deltaRad;
        this.yawVel = deltaRad * 0.45;
        this.idleSpinPausedUntil = performance.now() + 5000;
      }
    });

    const endDrag = (e: PointerEvent) => {
      if (this.activePointerId !== e.pointerId) return;
      const wasTap = !this.dragged;
      this.activePointerId = null;
      this.dragged = false;
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      if (wasTap && this.rig) {
        this.triggerSignatureReaction();
        this.cb.onModelTap?.(this.rig.kind, this.rig.id);
      }
    };

    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);

    canvas.addEventListener(
      "wheel",
      (e) => {
        if (!this.rig) return;
        e.preventDefault();
        const delta = Math.sign(e.deltaY) * 0.075;
        this.targetZoomScale = Math.max(0.76, Math.min(1.34, this.targetZoomScale + delta));
      },
      { passive: false }
    );
  }

  /** Attaches the shared WebGL2 canvas to `hostEl` (preserving live model if unchanged) and starts rendering. */
  public mountAndShow(
    hostEl: HTMLElement | null,
    kind: ShowcaseCompanionKind,
    spec: PetSpec | MountSpec,
    tier: "ssr" | "sr" | "r"
  ): void {
    this.hostEl = hostEl;
    if (!hostEl) {
      this.stop();
      return;
    }
    if (!this.ensureRenderer() || !this.renderer) return;

    const canvas = this.renderer.domElement;
    if (canvas.parentElement !== hostEl) {
      hostEl.appendChild(canvas);
    }

    this.applyPedestalTierAccent(tier);

    const key = `${kind}:${spec.id}`;
    if (this.desiredKey !== key) {
      this.desiredKey = key;
      void this.loadModel(kind, spec);
    } else if (this.rig && this.rig.kind === kind && this.rig.id === spec.id) {
      this.cb.onModelReady?.(kind, spec.id);
    }

    this.start();
  }

  private applyPedestalTierAccent(tier: "ssr" | "sr" | "r"): void {
    if (!this.pedestalRing) return;
    const mat = this.pedestalRing.material as THREE.MeshBasicMaterial;
    if (tier === "ssr") mat.color.setHex(0xfde047);
    else if (tier === "sr") mat.color.setHex(0xd8b4fe);
    else mat.color.setHex(0x7dd3fc);
  }

  public start(): void {
    if (this.webglFailed || !this.renderer || !this.hostEl) return;
    if (this.running) return;
    this.running = true;
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  public pauseAndDetach(): void {
    this.stop();
    if (this.renderer && this.renderer.domElement.parentElement) {
      this.renderer.domElement.remove();
    }
    this.hostEl = null;
  }

  public stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.stopAudio();
  }

  public resetView(): void {
    const kind = this.rig?.kind ?? "pet";
    this.targetYaw = getDefaultShowcaseYaw(kind);
    this.yawVel = 0;
    this.targetZoomScale = 1.0;
    this.idleSpinPausedUntil = performance.now() + 2200;
  }

  public playSfxForCurrent(): boolean {
    if (!this.rig) return false;
    const sfx = this.rig.spec.sfx as Record<string, string | undefined>;
    const pick =
      this.rig.kind === "pet"
        ? sfx.hello ?? sfx.cute ?? sfx.cheer
        : sfx.habit ?? sfx.start ?? sfx.dash;
    if (!pick) return false;
    this.playSfx(pick);
    return true;
  }

  public triggerSignatureReaction(): void {
    if (!this.rig) return;
    if (this.rig.kind === "pet") {
      this.playPetShowcaseAction("cute");
    } else {
      this.playMountShowcaseAction("habit");
    }
  }

  public playPetShowcaseAction(cmd: PetCommandType): boolean {
    if (!this.rig || this.rig.kind !== "pet") return false;
    const opt = SHOWCASE_PET_ACTIONS.find((a) => a.id === cmd);
    if (!opt) return false;
    if (opt.hold && this.holdMode === cmd) {
      this.holdMode = null;
      this.playIdleClip();
      return true;
    }
    const available = Array.from(this.rig.actions.keys());
    const clip = resolveShowcaseClip(available, opt.clipCandidates);
    if (!clip) return false;
    if (opt.hold) {
      this.holdMode = cmd;
      this.oneShotTimer = 0;
      this.playClip(clip, true, true);
    } else {
      this.holdMode = null;
      const act = this.rig.actions.get(clip);
      this.playClip(clip, false, true);
      this.oneShotTimer = Math.min(3.4, Math.max(0.85, act?.getClip().duration ?? 1.3));
    }
    const sfx = this.rig.spec.sfx as Record<string, string | undefined>;
    for (const k of opt.sfxKeys ?? []) {
      if (sfx[k]) {
        this.playSfx(sfx[k]!);
        break;
      }
    }
    return true;
  }

  public playMountShowcaseAction(actionId: ShowcaseMountActionId): boolean {
    if (!this.rig || this.rig.kind !== "mount") return false;
    const opt = SHOWCASE_MOUNT_ACTIONS.find((a) => a.id === actionId);
    if (!opt) return false;
    if (opt.hold && this.holdMode === actionId) {
      this.holdMode = null;
      this.playIdleClip();
      return true;
    }
    const available = Array.from(this.rig.actions.keys());
    const clip = resolveShowcaseClip(available, opt.clipCandidates);
    if (!clip) return false;
    if (opt.hold) {
      this.holdMode = actionId;
      this.oneShotTimer = 0;
      this.playClip(clip, true, true);
    } else if (actionId === "dash") {
      this.holdMode = null;
      this.playClip(clip, true, true);
      this.oneShotTimer = 2.2;
    } else {
      this.holdMode = null;
      const act = this.rig.actions.get(clip);
      this.playClip(clip, false, true);
      this.oneShotTimer = Math.min(2.8, Math.max(0.85, act?.getClip().duration ?? 1.2));
    }
    const sfx = this.rig.spec.sfx as Record<string, string | undefined>;
    for (const k of opt.sfxKeys ?? []) {
      if (sfx[k]) {
        this.playSfx(sfx[k]!);
        break;
      }
    }
    return true;
  }

  private playSfx(relPath: string): void {
    if (!relPath || typeof Audio === "undefined") return;
    try {
      this.stopAudio();
      const audio = new Audio(`${this.assetBase}/${relPath}`);
      audio.volume = 0.34;
      this.activeAudio = audio;
      void audio.play().catch(() => {});
    } catch {
      // Ignore autoplay / headless errors
    }
  }

  private stopAudio(): void {
    if (this.activeAudio) {
      try {
        this.activeAudio.pause();
      } catch {
        // ignore
      }
      this.activeAudio = null;
    }
  }

  private putGlbCache(key: string, buf: ArrayBuffer): void {
    if (this.glbCache.has(key)) this.glbCache.delete(key);
    this.glbCache.set(key, buf);
    while (this.glbCache.size > this.maxCachedGlbs) {
      const oldest = this.glbCache.keys().next().value;
      if (!oldest) break;
      this.glbCache.delete(oldest);
    }
  }

  private async fetchGlb(key: string, relPath: string): Promise<ArrayBuffer | null> {
    const cached = this.glbCache.get(key);
    if (cached) {
      this.glbCache.delete(key);
      this.glbCache.set(key, cached);
      return cached;
    }
    try {
      const resp = await fetch(`${this.assetBase}/${relPath}`);
      if (!resp.ok) return null;
      const buf = await resp.arrayBuffer();
      this.putGlbCache(key, buf);
      return buf;
    } catch {
      return null;
    }
  }

  private unloadRig(): void {
    if (!this.rig) return;
    this.rig.mixer.stopAllAction();
    this.rig.mixer.uncacheRoot(this.rig.model);
    this.scene?.remove(this.rig.root);
    disposeShadedObjectTree(this.rig.root);
    this.rig = null;
    this.oneShotTimer = 0;
    this.holdMode = null;
  }

  private async loadModel(kind: ShowcaseCompanionKind, spec: PetSpec | MountSpec): Promise<void> {
    const seq = ++this.loadSeq;
    const cacheKey = `${kind}:${spec.id}`;
    const buf = await this.fetchGlb(cacheKey, spec.glbPath);
    if (seq !== this.loadSeq) return;
    if (!buf || !this.scene || !this.shaderGlobals) {
      this.desiredKey = null;
      return;
    }

    try {
      const gltf = await this.loader.parseAsync(buf.slice(0), "");
      if (seq !== this.loadSeq || !this.scene || !this.shaderGlobals) return;

      this.unloadRig();

      const root = new THREE.Group();
      root.name = `Showcase_${kind}_${spec.id}`;
      const model = gltf.scene;
      model.scale.setScalar(spec.scale || 1.0);

      const maxAniso = Math.min(4, this.renderer?.capabilities.getMaxAnisotropy() ?? 4);
      const meshes: Array<THREE.Mesh | THREE.SkinnedMesh> = [];
      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.SkinnedMesh).isSkinnedMesh) {
          meshes.push(obj as THREE.Mesh | THREE.SkinnedMesh);
        }
      });
      for (const m of meshes) {
        m.frustumCulled = false;
        applyElswordCharacterShader(m, this.shaderGlobals, m.name, maxAniso);
      }

      root.add(model);

      const mixer = new THREE.AnimationMixer(model);
      const actions = new Map<string, THREE.AnimationAction>();
      for (const clip of gltf.animations) {
        if (!clip.name) continue;
        actions.set(clip.name.toLowerCase(), mixer.clipAction(clip));
      }

      const isFlying = kind === "pet" ? Boolean((spec as PetSpec).isFlying) : false;
      const availableKeys = Array.from(actions.keys());
      const idleClip = resolveShowcaseClip(
        availableKeys,
        isFlying ? ["fly_wait", "wait"] : ["wait", "fly_wait"]
      );
      if (idleClip) {
        const act = actions.get(idleClip)!;
        act.play();
        mixer.update(0);
      }

      // Measure true skinned bounds at idle pose to ground cleanly & center horizontally
      const rawBounds = measureSkinnedWorldBounds(model);
      const centerX = (rawBounds.minX + rawBounds.maxX) * 0.5;
      const centerZ = (rawBounds.minZ + rawBounds.maxZ) * 0.5;
      model.position.x = -centerX;
      model.position.z = -centerZ;

      const footOffsetY =
        kind === "mount"
          ? 0
          : Math.max(-0.35, Math.min(0.6, Number.isFinite(rawBounds.minY) ? -rawBounds.minY : 0));
      model.position.y = footOffsetY;

      const normalizedBounds: CompanionBounds3D = {
        minX: rawBounds.minX - centerX,
        maxX: rawBounds.maxX - centerX,
        minY: rawBounds.minY + footOffsetY,
        maxY: rawBounds.maxY + footOffsetY,
        minZ: rawBounds.minZ - centerZ,
        maxZ: rawBounds.maxZ - centerZ,
      };

      this.scene.add(root);

      this.rig = {
        kind,
        id: spec.id,
        spec,
        root,
        model,
        mixer,
        actions,
        activeClip: idleClip ?? "",
        bounds: normalizedBounds,
        isFlying,
        baseFootY: footOffsetY,
      };

      const defaultYaw = getDefaultShowcaseYaw(kind);
      this.yaw = defaultYaw;
      this.targetYaw = defaultYaw;
      this.yawVel = 0;
      this.zoomScale = 1.0;
      this.targetZoomScale = 1.0;
      this.hoverPhase = 0;
      this.idleSpinPausedUntil = performance.now() + 2600;
      this.holdMode = null;
      this.oneShotTimer = 0;

      // Play brief joyful greeting clip on arrival
      const introClip = resolveShowcaseClip(
        availableKeys,
        kind === "pet" ? ["hello", "cute1", "wait", "fly_wait"] : ["start", "waithabit", "wait"]
      );
      if (introClip && introClip !== idleClip) {
        const act = actions.get(introClip);
        this.playClip(introClip, false, true);
        this.oneShotTimer = Math.min(2.2, Math.max(0.75, act?.getClip().duration ?? 1.1));
      }

      this.cb.onModelReady?.(kind, spec.id);
    } catch {
      // Keep crisp 2D portrait medallion fallback visible on parse failure
    }
  }

  private playIdleClip(): void {
    if (!this.rig) return;
    const keys = Array.from(this.rig.actions.keys());
    const idleClip = resolveShowcaseClip(
      keys,
      this.rig.isFlying ? ["fly_wait", "wait"] : ["wait", "fly_wait"]
    );
    if (idleClip) {
      this.playClip(idleClip, true, false);
    }
  }

  private playClip(clipKey: string, loop: boolean, forceRestart = false): void {
    if (!this.rig) return;
    const next = this.rig.actions.get(clipKey);
    if (!next) return;
    if (!forceRestart && this.rig.activeClip === clipKey) return;

    const prev = this.rig.actions.get(this.rig.activeClip);
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1.0);
    if (loop) {
      next.setLoop(THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = false;
    } else {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    }
    if (prev && prev !== next) {
      prev.fadeOut(0.14);
      next.fadeIn(0.14).play();
    } else {
      next.play();
    }
    this.rig.activeClip = clipKey;
  }

  private readonly tick = (nowMs: number): void => {
    if (!this.running) {
      this.rafId = 0;
      return;
    }
    this.rafId = requestAnimationFrame(this.tick);
    if (!this.renderer || !this.scene || !this.camera || !this.hostEl) return;

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    const rect = this.hostEl.getBoundingClientRect();
    const w = Math.floor(rect.width);
    const h = Math.floor(rect.height);
    if (w < 16 || h < 16) return;

    const curSize = this.renderer.getSize(this.tmpSize);
    if (curSize.x !== w || curSize.y !== h) {
      this.renderer.setSize(w, h, false);
    }

    const aspect = w / Math.max(1, h);
    if (Math.abs(this.camera.aspect - aspect) > 0.002) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }

    // Smooth inertia + gentle living turntable drift when not dragging
    if (this.activePointerId === null) {
      if (Math.abs(this.yawVel) > 0.0005) {
        this.targetYaw += this.yawVel;
        this.yawVel *= Math.exp(-5.5 * dt);
      } else if (nowMs > this.idleSpinPausedUntil) {
        this.targetYaw += dt * 0.24;
      }
      this.yaw += (this.targetYaw - this.yaw) * Math.min(1, dt * 10);
    }

    this.zoomScale += (this.targetZoomScale - this.zoomScale) * Math.min(1, dt * 10);

    if (this.rig) {
      if (this.oneShotTimer > 0) {
        this.oneShotTimer = Math.max(0, this.oneShotTimer - dt);
        if (this.oneShotTimer <= 0 && !this.holdMode) {
          this.playIdleClip();
        }
      }

      this.rig.mixer.update(dt);
      this.rig.root.rotation.y = this.yaw;

      this.hoverPhase += dt * 2.5;
      const hoverY = this.rig.isFlying ? 0.28 + Math.sin(this.hoverPhase) * 0.07 : 0;
      this.rig.root.position.y = hoverY;

      const framing = computeCompanionShowcaseFraming(
        this.rig.bounds,
        aspect,
        this.camera.fov,
        this.zoomScale,
        this.rig.isFlying
      );

      this.camera.position.set(0, framing.camY, framing.distance);
      this.camera.lookAt(0, framing.lookY, 0);

      if (this.pedestalGroup) {
        this.pedestalGroup.scale.setScalar(framing.pedestalRadius);
        this.pedestalGroup.rotation.y += dt * 0.16;
      }
      if (this.shadowMesh) {
        const s = framing.pedestalRadius * (this.rig.isFlying ? 0.56 - Math.sin(this.hoverPhase) * 0.04 : 0.72);
        this.shadowMesh.scale.set(s, 1, s);
      }
    }

    if (this.shaderGlobals) {
      this.shaderGlobals.uTime.value = nowMs * 0.001;
    }

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.stop();
    this.unloadRig();
    this.glbCache.clear();
    if (this.visibilityListenerBound && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
      this.visibilityListenerBound = false;
    }
    if (this.pedestalGroup) {
      this.pedestalGroup.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
          else m.material.dispose();
        }
      });
      this.scene?.remove(this.pedestalGroup);
    }
    if (this.shadowMesh) {
      this.shadowMesh.geometry.dispose();
      (this.shadowMesh.material as THREE.Material).dispose();
      this.scene?.remove(this.shadowMesh);
    }
    if (this.renderer) {
      this.renderer.domElement.remove();
      this.renderer.dispose();
      this.renderer = null;
    }
    this.scene = null;
    this.camera = null;
    this.shaderGlobals = null;
    this.pedestalGroup = null;
    this.pedestalRing = null;
    this.shadowMesh = null;
    this.hostEl = null;
    this.desiredKey = null;
  }
}

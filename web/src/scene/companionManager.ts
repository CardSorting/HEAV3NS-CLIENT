/**
 * Live 3D Animated Pet Follower & Riding Mount Manager (`companionManager.ts`).
 *
 * Renders authentic KOG 3D Pet & Mount GLBs compiled from JoySwordCloud:
 *   - 3D Pet Follower: 2.5D rail-aware follow steering, ground conformance via
 *     `WorldGroundConformer`, hover bob for flying pets, EC-ART-01 cel shading,
 *     grounded contact shadow, real 3D Raycaster + forgiving tap hit-testing,
 *     live 3D head screen projection, authentic KAC locomotion & emote playback,
 *     and authentic OGG SFX.
 *   - 3D Mount Rider: full KAC locomotion (`Start`, `Wait`, `Walk`, `Dash`, `JumpUp`,
 *     `JumpDown`, `SitWait`, `Attack_Z`, `Attack_X`, `Skill_C`), atomic `Ride_1`
 *     co-loading (zero standing-in-mount frames), full 3D `Saddle_Dummy01` world
 *     quaternion alignment (Wait 26°–45° yaw + Jump/Start ±35° pitch), and exact
 *     measured seat clearance lift (`mount.seatTopY` vs hero `Ride_1` `seatBottomY`)
 *     guaranteeing zero mount-hero clipping across all 8 heroes × 5 mounts.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { CompanionAudioPlayer } from "../audio/companionAudio.ts";
import type { CompanionState } from "../companions/companionState";
import { computeMountSeatLiftY, computeMountedRiderPose } from "../companions/mountSeating";
import type {
  CompanionsManifest,
  MountCommandType,
  MountSpec,
  PetCommandType,
  PetSpec,
} from "../companions/types";
import type { PlayerPose } from "../wasm/coreBridge";
import {
  applyElswordCharacterShader,
  createContactShadowMesh,
  disposeShadedObjectTree,
  type ElswordShaderGlobals,
} from "./characterShaders";
import type { WorldGroundConformer } from "./worldGroundConformer";

export interface MountRideFrameResult {
  active: boolean;
  riderPos: THREE.Vector3;
  riderQuat: THREE.Quaternion;
  riderYaw: number;
  rideClipName: string;
}

export interface PetScreenAnchor {
  x: number;
  y: number;
  headY: number;
  footY: number;
  radiusPx: number;
  visible: boolean;
  petId: string;
  petName: string;
}

interface LoadedPetRig {
  spec: PetSpec;
  root: THREE.Group;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  activeClip: string;
  headHeightM: number;
  pickRadiusM: number;
  shadow: THREE.Mesh;
}

interface LoadedMountRig {
  spec: MountSpec;
  root: THREE.Group;
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  activeClip: string;
  saddleBone: THREE.Object3D | null;
  startTimer: number;
}

export class CompanionManager {
  public readonly audio: CompanionAudioPlayer;
  private readonly group = new THREE.Group();
  private readonly loader = new GLTFLoader();
  private readonly glbCache = new Map<string, ArrayBuffer>();
  private readonly maxCachedGlbs = 14;
  private readonly riderClipsCache = new Map<string, THREE.AnimationClip[]>();
  private readonly riderClipsInFlight = new Map<string, Promise<THREE.AnimationClip[]>>();

  private readonly shaderGlobals: ElswordShaderGlobals;
  private readonly maxAnisotropy: number;
  private readonly worldScale: number;
  private readonly assetBase: string;

  private state: CompanionState | null = null;
  private manifest: CompanionsManifest | null = null;
  private manifestPromise: Promise<CompanionsManifest | null> | null = null;
  private activeHeroId = "elsword";
  private onHeroRiderClipsReady: ((heroId: string, clips: THREE.AnimationClip[]) => void) | null =
    null;
  private onPetReaction: ((pet: PetSpec, cmd: PetCommandType) => void) | null = null;

  // Active 3D Pet state
  private petRig: LoadedPetRig | null = null;
  private loadingPetId: string | null = null;
  private petLoadSeq = 0;
  private petPos = new THREE.Vector3();
  private petYaw = 0;
  private petInitialized = false;
  private petLastGroundY = 0;
  private petHoverPhase = 0;
  private petHabitTimer = 11.0;
  private petCommandTimer = 0;
  private petCommandHold: "sit" | "sleep" | null = null;
  private lastHandledPetCmdSeq = 0;

  // Active 3D Mount state
  private mountRig: LoadedMountRig | null = null;
  private loadingMountId: string | null = null;
  private mountLoadSeq = 0;
  private mountCommandTimer = 0;
  private mountSitHold = false;
  private lastHandledMountCmdSeq = 0;
  private mountHidden = false;
  private petHidden = false;
  private mountPrevOnGround = true;
  private mountPrevDashing = false;
  private mountStrideTimer = 0;
  private lastAnnouncedMountId: string | null = null;

  // Scratch math objects (0 per-frame heap allocations)
  private readonly tmpSaddlePos = new THREE.Vector3();
  private readonly tmpSaddleQuat = new THREE.Quaternion();
  private readonly tmpTargetPos = new THREE.Vector3();
  private readonly tmpProjFoot = new THREE.Vector3();
  private readonly tmpProjMid = new THREE.Vector3();
  private readonly tmpProjHead = new THREE.Vector3();
  private readonly tmpSphereCenter = new THREE.Vector3();
  private readonly tmpSphere = new THREE.Sphere();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly tmpRideResult: MountRideFrameResult = {
    active: false,
    riderPos: new THREE.Vector3(),
    riderQuat: new THREE.Quaternion(),
    riderYaw: 0,
    rideClipName: "Ride_1",
  };

  constructor(
    scene: THREE.Scene,
    shaderGlobals: ElswordShaderGlobals,
    maxAnisotropy = 4,
    worldScale = 0.01,
    assetBase = "/staging/assets"
  ) {
    this.shaderGlobals = shaderGlobals;
    this.maxAnisotropy = maxAnisotropy;
    this.worldScale = worldScale;
    this.assetBase = assetBase;
    this.audio = new CompanionAudioPlayer(assetBase);
    this.group.name = "CompanionsGroup";
    scene.add(this.group);
  }

  public attachState(
    state: CompanionState,
    onHeroRiderClipsReady?: (heroId: string, clips: THREE.AnimationClip[]) => void,
    onPetReaction?: (pet: PetSpec, cmd: PetCommandType) => void
  ): void {
    this.state = state;
    this.onHeroRiderClipsReady = onHeroRiderClipsReady ?? null;
    this.onPetReaction = onPetReaction ?? null;
    this.lastHandledPetCmdSeq = state.getSnapshot().petCommandSeq;
    this.lastHandledMountCmdSeq = state.getSnapshot().mountCommandSeq;
    state.onChange(() => this.syncFromState());
    this.syncFromState();
  }

  public setPetReactionHandler(cb: ((pet: PetSpec, cmd: PetCommandType) => void) | null): void {
    this.onPetReaction = cb;
  }

  public setActiveHero(heroId: string): void {
    const key = heroId.trim().toLowerCase();
    if (!key) return;
    this.activeHeroId = key;
    void this.ensureHeroRiderClip(key);
  }

  public async ensureManifest(): Promise<CompanionsManifest | null> {
    if (this.manifest) return this.manifest;
    if (!this.manifestPromise) {
      this.manifestPromise = (async () => {
        try {
          const resp = await fetch(`${this.assetBase}/companions_manifest.json`);
          if (!resp.ok) {
            this.manifestPromise = null;
            return null;
          }
          const data = (await resp.json()) as CompanionsManifest;
          this.manifest = data;
          this.state?.loadManifest(data);
          return data;
        } catch {
          this.manifestPromise = null;
          return null;
        }
      })();
    }
    return this.manifestPromise;
  }

  public getManifest(): CompanionsManifest | null {
    return this.manifest;
  }

  /** Lazily fetches & caches the authentic KOG `Ride_1` animation clip for `heroId`. */
  public async ensureHeroRiderClip(heroId: string): Promise<THREE.AnimationClip[]> {
    const key = heroId.trim().toLowerCase();
    const cached = this.riderClipsCache.get(key);
    if (cached) {
      this.onHeroRiderClipsReady?.(key, cached);
      return cached;
    }
    const existing = this.riderClipsInFlight.get(key);
    if (existing) return existing;

    const p = (async () => {
      const m = await this.ensureManifest();
      const entry = m?.rider_clips?.[key];
      if (!entry) return [];
      try {
        const resp = await fetch(`${this.assetBase}/${entry.glb_path}`);
        if (!resp.ok) return [];
        const buf = await resp.arrayBuffer();
        const gltf = await this.loader.parseAsync(buf, "");
        const clips = gltf.animations ?? [];
        this.riderClipsCache.set(key, clips);
        if (clips.length > 0) {
          this.onHeroRiderClipsReady?.(key, clips);
        }
        return clips;
      } catch {
        return [];
      } finally {
        this.riderClipsInFlight.delete(key);
      }
    })();
    this.riderClipsInFlight.set(key, p);
    return p;
  }

  public resetWorldPosition(): void {
    this.petInitialized = false;
  }

  public isMountActive(): boolean {
    return Boolean(this.state?.isMounted() && this.mountRig && !this.mountHidden);
  }

  /**
   * Evaluates LIVE mount activation state directly (never reading previous-frame `mountHidden`),
   * eliminating any 1-frame standing-pose flash when closing Boutique or finishing `Ride_1` load.
   */
  public wantsMountActive(
    hasRiderClip: boolean,
    boutiqueActive: boolean,
    pvpCombatActive: boolean
  ): boolean {
    return Boolean(
      this.state?.isMounted() &&
        this.mountRig &&
        hasRiderClip &&
        !boutiqueActive &&
        !pvpCombatActive
    );
  }

  public getActivePetHold(): "sit" | "sleep" | null {
    return this.petCommandHold;
  }

  public getActiveMountHold(): "sit" | null {
    return this.mountSitHold ? "sit" : null;
  }

  public hasVisibleMount(): boolean {
    return Boolean(this.mountRig && this.mountRig.root.visible && !this.mountHidden);
  }

  /**
   * High-precision 3D Raycaster + forgiving bounding-sphere hit test on the live 3D Riding Mount.
   * Returns true if the click/tap landed directly on the mount's 3D silhouette.
   */
  public hitTestMountAtClientPoint(
    clientX: number,
    clientY: number,
    camera: THREE.Camera,
    rect: DOMRect
  ): boolean {
    const rig = this.mountRig;
    if (!rig || !rig.root.visible || this.mountHidden || rect.width <= 0 || rect.height <= 0) {
      return false;
    }

    this.pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1)
    );
    this.raycaster.setFromCamera(this.pointerNdc, camera);

    const meshHits = this.raycaster.intersectObject(rig.root, true);
    if (meshHits.length > 0) {
      return true;
    }

    // Forgiving bounding-sphere fallback around mount body center
    this.tmpSphereCenter.set(
      rig.root.position.x,
      rig.root.position.y + 0.95,
      rig.root.position.z
    );
    this.tmpSphere.set(this.tmpSphereCenter, 1.18);
    return this.raycaster.ray.intersectsSphere(this.tmpSphere);
  }

  public hasVisiblePet(): boolean {
    return Boolean(this.petRig && this.petRig.root.visible && !this.petHidden);
  }

  public getActivePetSpec(): PetSpec | null {
    return this.petRig?.spec ?? null;
  }

  public getActivePetWorldPosition(): THREE.Vector3 | null {
    if (!this.petRig || !this.petRig.root.visible) return null;
    return this.petPos;
  }

  /** Projects the active 3D pet's foot/body/head into viewport CSS pixels for floating popover & reaction bubbles. */
  public getPetScreenAnchor(camera: THREE.Camera, rect: DOMRect): PetScreenAnchor {
    const rig = this.petRig;
    if (!rig || !rig.root.visible || this.petHidden || rect.width <= 0 || rect.height <= 0) {
      return {
        x: 0,
        y: 0,
        headY: 0,
        footY: 0,
        radiusPx: 44,
        visible: false,
        petId: "",
        petName: "",
      };
    }

    const p = this.petPos;
    const midY = p.y + rig.headHeightM * 0.5;
    const topY = p.y + rig.headHeightM + 0.14;
    this.tmpProjFoot.set(p.x, p.y, p.z).project(camera);
    this.tmpProjMid.set(p.x, midY, p.z).project(camera);
    this.tmpProjHead.set(p.x, topY, p.z).project(camera);

    const visible =
      this.tmpProjMid.z >= -1 &&
      this.tmpProjMid.z <= 1 &&
      this.tmpProjMid.x >= -1.15 &&
      this.tmpProjMid.x <= 1.15 &&
      this.tmpProjMid.y >= -1.15 &&
      this.tmpProjMid.y <= 1.15;

    const x = rect.left + (this.tmpProjMid.x * 0.5 + 0.5) * rect.width;
    const y = rect.top + (-this.tmpProjMid.y * 0.5 + 0.5) * rect.height;
    const footY = rect.top + (-this.tmpProjFoot.y * 0.5 + 0.5) * rect.height;
    const headY = rect.top + (-this.tmpProjHead.y * 0.5 + 0.5) * rect.height;
    const pxH = Math.max(46, Math.abs(footY - headY));
    const radiusPx = Math.max(42, Math.min(92, pxH * 0.62));

    return {
      x,
      y,
      headY: Math.min(headY, footY),
      footY: Math.max(headY, footY),
      radiusPx,
      visible,
      petId: rig.spec.id,
      petName: this.state?.getPetProgress(rig.spec.id).nickname ?? rig.spec.name,
    };
  }

  /**
   * High-precision 3D Raycaster + forgiving mobile bounding-sphere hit test on the live 3D pet.
   * Returns true if the click/tap landed directly on the pet's 3D silhouette or tap halo.
   */
  public hitTestPetAtClientPoint(
    clientX: number,
    clientY: number,
    camera: THREE.Camera,
    rect: DOMRect
  ): boolean {
    const rig = this.petRig;
    if (!rig || !rig.root.visible || this.petHidden || rect.width <= 0 || rect.height <= 0) {
      return false;
    }

    this.pointerNdc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1)
    );
    this.raycaster.setFromCamera(this.pointerNdc, camera);

    // 1. Direct 3D mesh raycast (exact silhouette hit)
    const meshHits = this.raycaster.intersectObject(rig.root, true);
    if (meshHits.length > 0) {
      return true;
    }

    // 2. Forgiving 3D bounding-sphere ray intersection (handles small/flying/moving pets cleanly)
    this.tmpSphereCenter.set(this.petPos.x, this.petPos.y + rig.headHeightM * 0.52, this.petPos.z);
    this.tmpSphere.set(this.tmpSphereCenter, rig.pickRadiusM);
    if (this.raycaster.ray.intersectsSphere(this.tmpSphere)) {
      return true;
    }

    // 3. Screen-space thumb tap halo fallback (ensures >= 42px touch target on mobile)
    const anchor = this.getPetScreenAnchor(camera, rect);
    if (!anchor.visible) return false;
    const dx = clientX - anchor.x;
    const dy = clientY - anchor.y;
    return dx * dx + dy * dy <= anchor.radiusPx * anchor.radiusPx;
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

  private async fetchGlb(cacheKey: string, relPath: string): Promise<ArrayBuffer | null> {
    const cached = this.glbCache.get(cacheKey);
    if (cached) {
      this.glbCache.delete(cacheKey);
      this.glbCache.set(cacheKey, cached);
      return cached;
    }
    try {
      const resp = await fetch(`${this.assetBase}/${relPath}`);
      if (!resp.ok) return null;
      const buf = await resp.arrayBuffer();
      this.putGlbCache(cacheKey, buf);
      return buf;
    } catch {
      return null;
    }
  }

  private syncFromState(): void {
    if (!this.state) return;
    const snap = this.state.getSnapshot();

    // 1. Sync Pet
    const wantPet = snap.activePet;
    if (!wantPet) {
      this.unloadPet();
    } else if (this.petRig?.spec.id !== wantPet.id && this.loadingPetId !== wantPet.id) {
      this.audio.prewarmSpec(wantPet);
      void this.loadPet(wantPet);
    }

    if (snap.petCommandSeq !== this.lastHandledPetCmdSeq) {
      this.lastHandledPetCmdSeq = snap.petCommandSeq;
      if (snap.petCommand) {
        this.applyPetCommand(snap.petCommand);
      }
    }

    // 2. Sync Mount
    const wantMount = snap.mounted ? snap.selectedMount : null;
    if (!wantMount) {
      const prevMountSpec = this.mountRig?.spec ?? null;
      this.unloadMount();
      if (prevMountSpec && this.lastAnnouncedMountId === prevMountSpec.id) {
        this.audio.playMountEvent(prevMountSpec, "dismount");
      }
      this.lastAnnouncedMountId = null;
    } else {
      if (this.lastAnnouncedMountId !== wantMount.id) {
        this.lastAnnouncedMountId = wantMount.id;
        this.audio.prewarmSpec(wantMount);
        // Immediate mount-up SFX on state transition so even cold GLB loads have zero audio delay
        this.audio.playMountEvent(wantMount, "start");
      }
      if (this.mountRig?.spec.id !== wantMount.id && this.loadingMountId !== wantMount.id) {
        void this.loadMount(wantMount);
      }
    }

    if (snap.mountCommandSeq !== this.lastHandledMountCmdSeq) {
      this.lastHandledMountCmdSeq = snap.mountCommandSeq;
      if (snap.mountCommand) {
        this.applyMountCommand(snap.mountCommand);
      }
    }
  }

  private unloadPet(): void {
    this.petLoadSeq++;
    this.loadingPetId = null;
    this.petCommandTimer = 0;
    this.petCommandHold = null;
    if (this.petRig) {
      this.petRig.mixer.stopAllAction();
      this.group.remove(this.petRig.root);
      this.group.remove(this.petRig.shadow);
      disposeShadedObjectTree(this.petRig.root);
      this.petRig.shadow.geometry.dispose();
      (this.petRig.shadow.material as THREE.Material).dispose();
      this.petRig = null;
    }
  }

  private unloadMount(): void {
    this.mountLoadSeq++;
    this.loadingMountId = null;
    this.mountCommandTimer = 0;
    this.mountSitHold = false;
    if (this.mountRig) {
      this.mountRig.mixer.stopAllAction();
      this.group.remove(this.mountRig.root);
      disposeShadedObjectTree(this.mountRig.root);
      this.mountRig = null;
    }
  }

  private async loadPet(spec: PetSpec): Promise<void> {
    const seq = ++this.petLoadSeq;
    this.loadingPetId = spec.id;
    const buf = await this.fetchGlb(`pet:${spec.id}`, spec.glbPath);
    if (seq !== this.petLoadSeq || !buf) {
      if (seq === this.petLoadSeq) this.loadingPetId = null;
      return;
    }

    try {
      const gltf = await this.loader.parseAsync(buf.slice(0), "");
      if (seq !== this.petLoadSeq) return;

      this.unloadPet();
      this.petLoadSeq = seq;
      this.loadingPetId = null;

      const root = new THREE.Group();
      root.name = `PetCompanion_${spec.id}`;
      const model = gltf.scene;
      model.scale.setScalar(spec.scale || 1.0);

      // Collect meshes before cel shader appends outline siblings
      const meshes: Array<THREE.Mesh | THREE.SkinnedMesh> = [];
      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.SkinnedMesh).isSkinnedMesh) {
          meshes.push(obj as THREE.Mesh | THREE.SkinnedMesh);
        }
      });
      for (const m of meshes) {
        m.castShadow = true;
        m.receiveShadow = false;
        m.frustumCulled = false;
        applyElswordCharacterShader(m, this.shaderGlobals, m.name, this.maxAnisotropy);
      }

      root.add(model);

      const mixer = new THREE.AnimationMixer(model);
      const actions = new Map<string, THREE.AnimationAction>();
      for (const clip of gltf.animations) {
        if (!clip.name) continue;
        const act = mixer.clipAction(clip);
        actions.set(clip.name.toLowerCase(), act);
      }

      // Evaluate idle clip at t=0 before measuring Box3 so ground foot alignment & head height are exact
      const initIdleKey =
        (spec.isFlying && actions.has("fly_wait") ? "fly_wait" : null) ??
        (actions.has("wait") ? "wait" : null) ??
        actions.keys().next().value ??
        null;
      if (initIdleKey) {
        const initAct = actions.get(initIdleKey)!;
        initAct.play();
        mixer.update(0);
      }
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const footOffsetY = isFinite(box.min.y) ? -box.min.y : 0;
      model.position.y = Math.max(-0.35, Math.min(0.6, footOffsetY));
      const measuredHeight = isFinite(box.max.y) && isFinite(box.min.y) ? box.max.y - box.min.y : 0.9;
      const headHeightM = Math.max(0.62, Math.min(1.85, measuredHeight));
      const pickRadiusM = Math.max(0.48, Math.min(0.95, headHeightM * 0.62));

      const shadow = createContactShadowMesh();
      shadow.scale.set(0.55, 1, 0.55);
      shadow.name = `PetShadow_${spec.id}`;
      this.group.add(root);
      this.group.add(shadow);

      this.petRig = {
        spec,
        root,
        model,
        mixer,
        actions,
        activeClip: initIdleKey ?? "",
        headHeightM,
        pickRadiusM,
        shadow,
      };
      this.petInitialized = false;
      this.petCommandHold = null;
      this.petCommandTimer = 0;

      // Play authentic summon / hello greeting clip + OGG sound
      const greetClip = this.findPetClip(["summon", "start", "hello", "cute1", "wait", "fly_wait"]);
      if (greetClip) {
        const isOneShot = !greetClip.includes("wait");
        this.playPetClip(greetClip, !isOneShot, true);
        if (isOneShot) {
          const act = actions.get(greetClip);
          this.petCommandTimer = Math.min(2.6, Math.max(0.7, act?.getClip().duration ?? 1.2));
        }
      }
      this.audio.playPetEvent(spec, "summon");
      this.onPetReaction?.(spec, "hello");
    } catch {
      if (seq === this.petLoadSeq) this.loadingPetId = null;
    }
  }

  private async loadMount(spec: MountSpec): Promise<void> {
    const seq = ++this.mountLoadSeq;
    this.loadingMountId = spec.id;

    // Atomically co-load BOTH the mount GLB and the active hero's Ride_1 clip so a standing
    // hero NEVER renders for even a single frame inside the mount!
    const [buf] = await Promise.all([
      this.fetchGlb(`mount:${spec.id}`, spec.glbPath),
      this.ensureHeroRiderClip(this.activeHeroId),
    ]);
    if (seq !== this.mountLoadSeq || !buf) {
      if (seq === this.mountLoadSeq) this.loadingMountId = null;
      return;
    }

    try {
      const gltf = await this.loader.parseAsync(buf.slice(0), "");
      if (seq !== this.mountLoadSeq) return;

      this.unloadMount();
      this.mountLoadSeq = seq;
      this.loadingMountId = null;

      const root = new THREE.Group();
      root.name = `RidingMount_${spec.id}`;
      const model = gltf.scene;
      model.scale.setScalar(spec.scale || 1.0);
      // Authentic KOG mount skeletons author Bip01_Footsteps / soles cleanly at Y=0.000m;
      // never shift by Box3.min.y (which would misinterpret Ancient Phoru's -0.315m tail tip as feet!).
      model.position.y = 0;

      const meshes: Array<THREE.Mesh | THREE.SkinnedMesh> = [];
      let saddleBone: THREE.Object3D | null = null;
      const saddleLow = spec.saddleBone.toLowerCase();
      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.SkinnedMesh).isSkinnedMesh) {
          meshes.push(obj as THREE.Mesh | THREE.SkinnedMesh);
        }
        if (!saddleBone && obj.name && obj.name.toLowerCase() === saddleLow) {
          saddleBone = obj;
        }
      });
      for (const m of meshes) {
        m.castShadow = true;
        m.receiveShadow = false;
        m.frustumCulled = false;
        applyElswordCharacterShader(m, this.shaderGlobals, m.name, this.maxAnisotropy);
      }

      root.add(model);

      const mixer = new THREE.AnimationMixer(model);
      const actions = new Map<string, THREE.AnimationAction>();
      for (const clip of gltf.animations) {
        if (!clip.name) continue;
        actions.set(clip.name.toLowerCase(), mixer.clipAction(clip));
      }

      this.group.add(root);
      const startAct = actions.get("start");
      const startDur = startAct ? Math.min(1.4, Math.max(0.45, startAct.getClip().duration)) : 0;

      this.mountRig = {
        spec,
        root,
        model,
        mixer,
        actions,
        activeClip: "",
        saddleBone,
        startTimer: startDur,
      };
      this.mountSitHold = false;
      this.mountCommandTimer = 0;
      this.mountPrevOnGround = true;
      this.mountPrevDashing = false;
      this.mountStrideTimer = 0;

      if (startAct) {
        this.playMountClip("start", false, true);
      } else {
        this.playMountClip("wait", true, true);
      }
    } catch {
      if (seq === this.mountLoadSeq) this.loadingMountId = null;
    }
  }

  private findPetClip(candidates: string[]): string | null {
    if (!this.petRig) return null;
    for (const c of candidates) {
      const k = c.toLowerCase();
      if (this.petRig.actions.has(k)) return k;
    }
    return this.petRig.actions.keys().next().value ?? null;
  }

  private playPetClip(clipKey: string, loop: boolean, forceRestart = false): void {
    if (!this.petRig) return;
    const next = this.petRig.actions.get(clipKey);
    if (!next) return;
    if (!forceRestart && this.petRig.activeClip === clipKey) return;

    const prev = this.petRig.actions.get(this.petRig.activeClip);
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
      prev.fadeOut(0.12);
      next.fadeIn(0.12).play();
    } else {
      next.play();
    }
    this.petRig.activeClip = clipKey;
  }

  private findMountClip(candidates: string[]): string | null {
    if (!this.mountRig) return null;
    for (const c of candidates) {
      const k = c.toLowerCase();
      if (this.mountRig.actions.has(k)) return k;
    }
    return this.mountRig.actions.keys().next().value ?? null;
  }

  private playMountClip(clipKey: string, loop: boolean, forceRestart = false): void {
    if (!this.mountRig) return;
    const next = this.mountRig.actions.get(clipKey);
    if (!next) return;
    if (!forceRestart && this.mountRig.activeClip === clipKey) return;

    const prev = this.mountRig.actions.get(this.mountRig.activeClip);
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
      prev.fadeOut(0.08);
      next.fadeIn(0.08).play();
    } else {
      next.play();
    }
    this.mountRig.activeClip = clipKey;
  }

  private applyPetCommand(cmd: PetCommandType): void {
    if (!this.petRig) return;
    this.onPetReaction?.(this.petRig.spec, cmd);

    if (cmd === "stand") {
      this.petCommandHold = null;
      this.petCommandTimer = 0;
      const wakeClip = this.findPetClip(["standup", "sitend", "sit_end", "sleepend", "wait", "fly_wait"]);
      if (wakeClip) {
        const isIdle = wakeClip === "wait" || wakeClip === "fly_wait";
        this.playPetClip(wakeClip, isIdle, true);
        if (!isIdle) {
          const act = this.petRig.actions.get(wakeClip);
          this.petCommandTimer = Math.min(1.5, Math.max(0.45, act?.getClip().duration ?? 0.65));
        }
      }
      return;
    }

    if (cmd === "sit") {
      if (this.petCommandHold === "sit") {
        this.applyPetCommand("stand");
        return;
      }
      this.petCommandHold = null;
      const k = this.findPetClip(["sitloop", "sit_loop", "sitwait", "sit", "sit_ready", "sitready"]);
      if (k) {
        this.petCommandHold = "sit";
        this.petCommandTimer = 0;
        this.playPetClip(k, true, true);
      }
      return;
    }
    if (cmd === "sleep") {
      if (this.petCommandHold === "sleep") {
        this.applyPetCommand("stand");
        return;
      }
      this.petCommandHold = null;
      const k = this.findPetClip(["sleeploop", "sleep", "sleepstart"]);
      if (k) {
        this.petCommandHold = "sleep";
        this.petCommandTimer = 0;
        this.playPetClip(k, true, true);
      }
      return;
    }

    this.petCommandHold = null;
    const map: Record<Exclude<PetCommandType, "sit" | "sleep" | "stand">, string[]> = {
      hello: ["hello", "cute1", "happy1", "cheer"],
      cute: ["cute1", "cute2", "happy1", "hello"],
      cute2: ["cute2", "cute1", "happy2", "hello"],
      cheer: ["cheer", "happy2", "cute2", "hello"],
      happy: ["happy1", "happy2", "cute1", "cheer"],
      eat: ["eat", "stuffed", "happy1", "cute1"],
      afraid: ["afraid", "sad", "hungry", "waithabit"],
      sad: ["sad", "afraid", "hungry", "waithabit"],
      confused: ["donotknow", "waithabit", "cute2", "hello"],
      hungry: ["hungry", "sad", "afraid", "waithabit"],
      stuffed: ["stuffed", "happy2", "eat", "cute1"],
    };
    const clipKey = this.findPetClip(map[cmd]);
    if (clipKey) {
      const act = this.petRig.actions.get(clipKey);
      this.playPetClip(clipKey, false, true);
      this.petCommandTimer = Math.min(3.5, Math.max(0.8, act?.getClip().duration ?? 1.4));
    }

    this.audio.playPetEvent(this.petRig.spec, cmd);
  }

  private applyMountCommand(cmd: MountCommandType): void {
    if (!this.mountRig) return;

    if (cmd === "stand") {
      this.mountSitHold = false;
      this.mountCommandTimer = 0;
      const wakeClip = this.findMountClip(["standup", "wait"]);
      if (wakeClip) {
        const isIdle = wakeClip === "wait";
        this.playMountClip(wakeClip, isIdle, true);
        if (!isIdle) {
          const act = this.mountRig.actions.get(wakeClip);
          this.mountCommandTimer = Math.min(1.6, Math.max(0.5, act?.getClip().duration ?? 0.75));
        }
      }
      this.audio.playMountEvent(this.mountRig.spec, "stand");
      return;
    }

    if (cmd === "sit") {
      if (this.mountSitHold) {
        this.applyMountCommand("stand");
        return;
      }
      const k = this.findMountClip(["sitwait", "sitdown", "sitready"]);
      if (k) {
        this.mountSitHold = true;
        this.mountCommandTimer = 0;
        this.playMountClip(k, true, true);
      }
      this.audio.playMountEvent(this.mountRig.spec, "sit");
      return;
    }

    this.mountSitHold = false;
    if (cmd === "dash") {
      const k = this.findMountClip(["dash", "walk"]);
      if (k) {
        this.playMountClip(k, true, true);
        this.mountCommandTimer = 1.65;
      }
      this.audio.playMountEvent(this.mountRig.spec, "dash");
      return;
    }

    const map: Record<Exclude<MountCommandType, "sit" | "stand" | "dash">, string[]> = {
      habit: ["waithabit", "start"],
      start: ["start", "waithabit"],
      attack_z: ["attack_z", "attack_x", "skill_c"],
      attack_x: ["attack_x", "attack_z", "skill_c"],
      skill_c: ["skill_c", "attack_x", "attack_z"],
      jump: ["jumpup", "dashjump", "jumpdown"],
      air_dash: ["airdash", "dashjump", "dash"],
      double_jump: ["dublejump", "jumpup", "dashjump"],
      pass_dash: ["pass_dahs", "dash", "waithabit"],
    };
    const k = this.findMountClip(map[cmd]);
    if (k) {
      const act = this.mountRig.actions.get(k);
      this.playMountClip(k, false, true);
      this.mountCommandTimer = Math.min(3.0, Math.max(0.65, act?.getClip().duration ?? 1.1));
    }
    this.audio.playMountEvent(this.mountRig.spec, cmd);
  }

  /**
   * Advances both the 3D Riding Mount and 3D Pet Follower in lockstep with the hero's live `PlayerPose`.
   * Returns `MountRideFrameResult` containing the exact 3D saddle position + full 3D orthonormal
   * quaternion (`Saddle_Dummy01`) so `ElswordRenderer` seats the hero with zero clipping.
   */
  public update(
    pose: PlayerPose,
    wx: number,
    renderY: number,
    wz: number,
    yaw: number,
    camNormalX: number,
    camNormalZ: number,
    dt: number,
    groundConformer: WorldGroundConformer,
    options: {
      boutiqueActive: boolean;
      pvpCombatActive: boolean;
      hitstopActive: boolean;
      hasRiderClip: boolean;
    }
  ): MountRideFrameResult {
    const stepDt = options.hitstopActive ? 0 : Math.min(0.05, Math.max(0, dt));
    this.state?.tickStamina(stepDt, !options.pvpCombatActive);

    const hideCompanions = options.boutiqueActive;
    const hideMount = options.boutiqueActive || options.pvpCombatActive || !options.hasRiderClip;
    this.petHidden = hideCompanions;
    this.mountHidden = hideMount;

    // 1. Update 3D Pet Follower
    this.updatePet(
      pose,
      wx,
      renderY,
      wz,
      yaw,
      camNormalX,
      camNormalZ,
      stepDt,
      groundConformer,
      hideCompanions
    );

    // 2. Update 3D Riding Mount
    return this.updateMount(pose, wx, renderY, wz, yaw, stepDt, hideMount);
  }

  private updatePet(
    pose: PlayerPose,
    wx: number,
    renderY: number,
    wz: number,
    yaw: number,
    camNormalX: number,
    camNormalZ: number,
    dt: number,
    groundConformer: WorldGroundConformer,
    hidden: boolean
  ): void {
    const rig = this.petRig;
    if (!rig) return;
    rig.root.visible = !hidden;
    rig.shadow.visible = !hidden;
    if (hidden) return;

    // Rail forward direction along the player's facing tangent
    const tx = pose.tangent[0];
    const tz = -pose.tangent[2];
    const tlen = Math.hypot(tx, tz) || 1;
    const dirSign = pose.is_right ? 1 : -1;
    const fwdX = (tx / tlen) * dirSign;
    const fwdZ = (tz / tlen) * dirSign;

    // Trail slightly farther behind when mounted so the pet NEVER clips into the mount's tail!
    const mountedTrail = this.isMountActive() ? 1.85 : 1.18;
    const targetX = wx - fwdX * mountedTrail - camNormalX * 0.34;
    const targetZ = wz - fwdZ * mountedTrail - camNormalZ * 0.34;
    this.tmpTargetPos.set(targetX, renderY, targetZ);

    if (!this.petInitialized) {
      this.petPos.set(targetX, renderY, targetZ);
      this.petYaw = yaw;
      this.petLastGroundY = renderY;
      this.petInitialized = true;
    }

    const dx = targetX - this.petPos.x;
    const dz = targetZ - this.petPos.z;
    const horizDist = Math.hypot(dx, dz);

    // Break sit/sleep hold if the hero walks away
    if (this.petCommandHold && horizDist > 2.2) {
      this.petCommandHold = null;
    }

    let moveSpeed = 0;
    if (horizDist > 7.5) {
      // Snap cleanly beside hero across zone warps / large teleports
      this.petPos.set(targetX, renderY, targetZ);
      this.petYaw = yaw;
    } else if (horizDist > 0.22 && !this.petCommandHold) {
      const desiredSpeed = horizDist > 2.4 ? 8.2 : horizDist > 1.1 ? 4.6 : 2.8;
      const step = Math.min(horizDist, desiredSpeed * dt);
      this.petPos.x += (dx / horizDist) * step;
      this.petPos.z += (dz / horizDist) * step;
      moveSpeed = dt > 0 ? step / dt : 0;

      // Orient pet smoothly along movement direction (KOG local +X forward)
      const moveYaw = Math.atan2(-dz, dx);
      let dYaw = moveYaw - this.petYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.petYaw += dYaw * Math.min(1, dt * 12);
    } else {
      // Gently align with hero facing when idle
      let dYaw = yaw - this.petYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.petYaw += dYaw * Math.min(1, dt * 7);
    }

    // Ground conformance + flying pet graceful hover
    const conform = groundConformer.resolveVisualFootY(
      this.petPos.x,
      renderY,
      this.petPos.z,
      true,
      0,
      dt
    );
    const groundY =
      conform.floorY !== null && Math.abs(conform.floorY - renderY) < 2.4 ? conform.floorY : renderY;
    this.petLastGroundY = groundY;

    this.petHoverPhase += dt * 2.8;
    const hoverOffset = rig.spec.isFlying ? 0.56 + Math.sin(this.petHoverPhase) * 0.08 : 0;
    const desiredY = groundY + hoverOffset;
    this.petPos.y += (desiredY - this.petPos.y) * Math.min(1, dt * 10);

    // Choose pet KAC animation clip
    if (this.petCommandTimer > 0) {
      this.petCommandTimer = Math.max(0, this.petCommandTimer - dt);
    } else if (!this.petCommandHold) {
      if (moveSpeed > 4.8) {
        const dashClip = this.findPetClip(
          rig.spec.isFlying ? ["fly_front_up", "fly_front", "dash", "walk"] : ["dash", "walk", "fly_front"]
        );
        if (dashClip) this.playPetClip(dashClip, true);
      } else if (moveSpeed > 0.35) {
        const walkClip = this.findPetClip(
          rig.spec.isFlying ? ["fly_front", "walk", "dash"] : ["walk", "dash", "fly_front"]
        );
        if (walkClip) this.playPetClip(walkClip, true);
      } else {
        this.petHabitTimer -= dt;
        if (this.petHabitTimer <= 0) {
          this.petHabitTimer = 10 + Math.random() * 7;
          const habitClip = this.findPetClip(["waithabit", "cute1"]);
          if (habitClip && habitClip !== "wait" && habitClip !== "fly_wait") {
            const act = rig.actions.get(habitClip);
            this.playPetClip(habitClip, false, true);
            this.petCommandTimer = Math.min(2.6, Math.max(0.8, act?.getClip().duration ?? 1.2));
          }
        }
        if (this.petCommandTimer <= 0) {
          const idleClip = this.findPetClip(rig.spec.isFlying ? ["fly_wait", "wait"] : ["wait", "fly_wait"]);
          if (idleClip) this.playPetClip(idleClip, true);
        }
      }
    }

    rig.mixer.update(dt);
    rig.root.position.copy(this.petPos);
    rig.root.rotation.y = this.petYaw;

    const airH = Math.max(0, this.petPos.y - this.petLastGroundY);
    const shScale = Math.max(0.28, 0.55 - airH * 0.14);
    rig.shadow.position.set(this.petPos.x, this.petLastGroundY + 0.025, this.petPos.z);
    rig.shadow.scale.set(shScale, 1, shScale);
    (rig.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.18, 0.72 - airH * 0.22);
  }

  private updateMount(
    pose: PlayerPose,
    wx: number,
    renderY: number,
    wz: number,
    yaw: number,
    dt: number,
    hidden: boolean
  ): MountRideFrameResult {
    this.tmpRideResult.active = false;
    const rig = this.mountRig;
    if (!rig || !this.state?.isMounted() || hidden) {
      if (rig) rig.root.visible = false;
      return this.tmpRideResult;
    }

    rig.root.visible = true;
    const horizSpeed = Math.hypot(pose.vel[0] * this.worldScale, pose.vel[2] * this.worldScale);
    const velY = pose.vel[1] * this.worldScale;
    const isDashingNow = pose.on_ground && (horizSpeed > 4.8 || pose.anim_clip.toLowerCase().includes("dash"));

    // Live Mount Locomotion SFX: Jump Liftoff, Landing Thud, Dash Burst, and Rhythmic Moving Strides
    if (this.mountPrevOnGround && !pose.on_ground && velY > 0.3) {
      this.audio.playMountEvent(rig.spec, "jump");
    } else if (!this.mountPrevOnGround && pose.on_ground) {
      this.audio.playMountEvent(rig.spec, "land");
      this.mountStrideTimer = 0;
    }
    if (!this.mountPrevDashing && isDashingNow) {
      this.audio.playMountEvent(rig.spec, "dash");
      this.mountStrideTimer = 0;
    }
    if (pose.on_ground && horizSpeed > 0.45) {
      this.mountStrideTimer += dt;
      const strideInterval = isDashingNow ? 0.25 : 0.39;
      if (this.mountStrideTimer >= strideInterval) {
        this.mountStrideTimer = 0;
        this.audio.playMountEvent(rig.spec, isDashingNow ? "dash_step" : "walk_step");
      }
    } else {
      this.mountStrideTimer = 0.22;
    }
    this.mountPrevOnGround = pose.on_ground;
    this.mountPrevDashing = isDashingNow;

    if (horizSpeed > 0.35 || !pose.on_ground) {
      this.mountSitHold = false;
    }

    if (rig.startTimer > 0) {
      rig.startTimer = Math.max(0, rig.startTimer - dt);
    } else if (this.mountCommandTimer > 0) {
      this.mountCommandTimer = Math.max(0, this.mountCommandTimer - dt);
    } else if (!this.mountSitHold) {
      if (!pose.on_ground) {
        const airClip =
          velY > 0.4
            ? this.findMountClip(horizSpeed > 4.5 ? ["dashjump", "jumpup"] : ["jumpup", "dashjump"])
            : this.findMountClip(["jumpdown", "jumpdownlanding", "jumpdownlading"]);
        if (airClip) this.playMountClip(airClip, true);
      } else if (horizSpeed > 4.8 || pose.anim_clip.toLowerCase().includes("dash")) {
        const dashClip = this.findMountClip(["dash", "walk"]);
        if (dashClip) this.playMountClip(dashClip, true);
      } else if (horizSpeed > 0.35) {
        const walkClip = this.findMountClip(["walk", "dash"]);
        if (walkClip) this.playMountClip(walkClip, true);
      } else {
        const idleClip = this.findMountClip(["wait"]);
        if (idleClip) this.playMountClip(idleClip, true);
      }
    }

    rig.root.position.set(wx, renderY, wz);
    rig.root.rotation.y = yaw;
    rig.mixer.update(dt);
    rig.root.updateMatrixWorld(true);

    const mountSeatTopY = rig.spec.seatTopY ?? -0.04;
    const heroSeatBottomY = this.manifest?.rider_clips?.[this.activeHeroId]?.seat_bottom_y ?? -0.055;
    const seatLiftY = computeMountSeatLiftY(mountSeatTopY, heroSeatBottomY, rig.spec.seatOffsetY);
    const seatOffsetX = rig.spec.seatOffsetX ?? 0;

    if (rig.saddleBone) {
      rig.saddleBone.getWorldPosition(this.tmpSaddlePos);
      rig.saddleBone.getWorldQuaternion(this.tmpSaddleQuat);
      const posed = computeMountedRiderPose(
        this.tmpSaddlePos,
        this.tmpSaddleQuat,
        seatLiftY,
        seatOffsetX
      );
      this.tmpRideResult.riderPos.set(posed.pos.x, posed.pos.y, posed.pos.z);
      this.tmpRideResult.riderQuat.set(posed.quat.x, posed.quat.y, posed.quat.z, posed.quat.w);
      this.tmpRideResult.riderYaw = posed.yawRad;
    } else {
      this.tmpRideResult.riderPos.set(wx, renderY + 1.45 + seatLiftY, wz);
      this.tmpRideResult.riderQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      this.tmpRideResult.riderYaw = yaw;
    }

    this.tmpRideResult.active = true;
    this.tmpRideResult.rideClipName = rig.spec.rideMotion || "Ride_1";
    return this.tmpRideResult;
  }

  public dispose(): void {
    this.unloadPet();
    this.unloadMount();
    this.glbCache.clear();
    this.riderClipsCache.clear();
    this.audio.dispose();
  }
}

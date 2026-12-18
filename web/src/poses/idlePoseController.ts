/**
 * Swappable Hero & Class Idle Pose State Machine + Lazy GLB Pack Loader (`IdlePoseController`).
 *
 * Cleanly separates:
 *   1. Persistent Equipped Idle Pose (`equippedIdlePoseId` saved per `heroId:classId` in `localStorage`)
 *      used whenever the hero is grounded & idle in Ruben Village OR standing on the Lobby pedestal.
 *   2. Studio Preview Pose (`studioPoseId`) used in Cash Shop 3D Studio without mutating Village idle
 *      until the player taps "Set as My Idle".
 *   3. Transient Village Emotes & 3-Phase `/sit` State Machine (`SitReady` -> `SitWait` -> `StandUp`)
 *      that yield IMMEDIATELY on player movement, jump, attack, skill, or PvP combat!
 *   4. Deduplicated lazy loading of Animation-Only GLBs (`poses_<hero>.glb`, `poses_<hero>_dance.glb`)
 *      so initial page load pays ZERO extra bytes!
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createDefaultHeroPoseFactory, type HeroPoseFactory } from "./poseFactory.ts";
import type {
  HeroPoseSpec,
  PoseContextMode,
  PoseManifest,
  PosePackKind,
  PosePlaybackDirective,
} from "./types.ts";

const STORAGE_KEY = "heav3ns.idlePose.v1";
const ONESHOT_VILLAGE_HOLD_SECS = 1.15;

export interface PoseTickInput {
  mode: PoseContextMode;
  /** True when the player is idle & grounded in Village (`Wait`/`Wait2`, `on_ground`, `!in_hitstun`, `|vx| < 5`). */
  isPlayerIdleGrounded: boolean;
  /** Current active clip's playback progress (optional, used to detect one-shot completion). */
  activeClipFinished?: boolean;
}

export interface PoseStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

type ClipLoaderFn = (url: string) => Promise<THREE.AnimationClip[]>;

export class IdlePoseController {
  public readonly factory: HeroPoseFactory;
  private baseUrl = "/staging/assets";
  private readonly loader = new GLTFLoader();
  private readonly customClipLoader?: ClipLoaderFn;
  private readonly storage: PoseStorageLike | null;

  private activeHeroId = "elsword";
  private activeClassId = "lord_knight";

  /** Persisted equipped idle pose ID per `"heroId:classId"`. */
  private readonly equippedByHeroClass = new Map<string, string>();
  /** Loaded clip cache keyed by `"heroId:pack"`. */
  private readonly loadedClips = new Map<string, THREE.AnimationClip[]>();
  /** In-flight fetch deduplication map keyed by `"heroId:pack"`. */
  private readonly inflightLoads = new Map<string, Promise<THREE.AnimationClip[]>>();

  // Runtime state machine
  private studioPoseId: string | null = null;
  private transientPose: HeroPoseSpec | null = null;
  private phase: "none" | "intro" | "loop" | "exit" | "oneshot_hold" = "none";
  private phaseElapsed = 0;
  private seq = 0;
  private lastEmittedPoseId: string | null = null;
  private lastEmittedPhase = "none";

  private readonly onClipsReadyListeners = new Set<(heroId: string, clips: THREE.AnimationClip[]) => void>();
  private readonly onStateChangeListeners = new Set<() => void>();

  constructor(
    factory: HeroPoseFactory = createDefaultHeroPoseFactory(),
    options?: {
      baseUrl?: string;
      storage?: PoseStorageLike | null;
      clipLoader?: ClipLoaderFn;
    }
  ) {
    this.factory = factory;
    if (options?.baseUrl) this.baseUrl = options.baseUrl;
    this.customClipLoader = options?.clipLoader;
    this.storage =
      options?.storage !== undefined
        ? options.storage
        : typeof globalThis !== "undefined" && "localStorage" in globalThis
          ? (globalThis.localStorage as PoseStorageLike)
          : null;
    this.hydrateFromStorage();
  }

  public onClipsReady(cb: (heroId: string, clips: THREE.AnimationClip[]) => void): () => void {
    this.onClipsReadyListeners.add(cb);
    return () => this.onClipsReadyListeners.delete(cb);
  }

  public onChange(cb: () => void): () => void {
    this.onStateChangeListeners.add(cb);
    return () => this.onStateChangeListeners.delete(cb);
  }

  private emitChange(): void {
    for (const cb of this.onStateChangeListeners) cb();
  }

  private heroClassKey(heroId = this.activeHeroId, classId = this.activeClassId): string {
    return `${heroId.trim().toLowerCase()}:${(classId || "base").trim().toLowerCase()}`;
  }

  private hydrateFromStorage(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, string>;
      if (parsed && typeof parsed === "object") {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === "string" && v) this.equippedByHeroClass.set(k, v);
        }
      }
    } catch {
      // Ignore corrupt localStorage payloads safely
    }
  }

  private persistToStorage(): void {
    if (!this.storage) return;
    try {
      const obj: Record<string, string> = {};
      for (const [k, v] of this.equippedByHeroClass.entries()) {
        obj[k] = v;
      }
      this.storage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // Quota or private browsing mode — stay strictly in-memory
    }
  }

  public async loadManifest(baseUrl = this.baseUrl): Promise<PoseManifest | null> {
    this.baseUrl = baseUrl;
    try {
      const resp = await fetch(`${baseUrl.replace(/\/$/, "")}/poses/pose_manifest.json`);
      if (!resp.ok) return null;
      const manifest = (await resp.json()) as PoseManifest;
      this.factory.loadManifest(manifest);
      // If active hero already has a saved custom pose requiring a lazy pack, prefetch it!
      const saved = this.getEquippedIdlePose();
      if (saved && saved.pack !== "builtin") {
        void this.ensurePackLoaded(this.activeHeroId, saved.pack);
      }
      this.emitChange();
      return manifest;
    } catch {
      return null;
    }
  }

  public setManifestDirect(manifest: PoseManifest): void {
    this.factory.loadManifest(manifest);
    this.emitChange();
  }

  public setActiveHeroAndClass(heroId: string, classId?: string | null): void {
    const normHero = heroId.trim().toLowerCase() || "elsword";
    const entry = this.factory.getHeroEntry(normHero);
    const normClass = (classId || entry?.activeClassId || "base").trim().toLowerCase();
    const changed = normHero !== this.activeHeroId || normClass !== this.activeClassId;
    this.activeHeroId = normHero;
    this.activeClassId = normClass;
    if (changed) {
      this.studioPoseId = null;
      this.transientPose = null;
      this.phase = "none";
      this.phaseElapsed = 0;
      this.lastEmittedPoseId = null;
      this.lastEmittedPhase = "none";
      const saved = this.getEquippedIdlePose();
      if (saved && saved.pack !== "builtin") {
        void this.ensurePackLoaded(normHero, saved.pack);
      }
      this.emitChange();
    }
  }

  public getActiveHeroId(): string {
    return this.activeHeroId;
  }

  public getActiveClassId(): string {
    return this.activeClassId;
  }

  public isPackLoaded(heroId: string, pack: PosePackKind): boolean {
    if (pack === "builtin") return true;
    return this.loadedClips.has(`${heroId.trim().toLowerCase()}:${pack}`);
  }

  public getLoadedClipsForHero(heroId = this.activeHeroId): THREE.AnimationClip[] {
    const h = heroId.trim().toLowerCase();
    const out: THREE.AnimationClip[] = [];
    for (const pack of ["core", "dance"] as const) {
      const clips = this.loadedClips.get(`${h}:${pack}`);
      if (clips) out.push(...clips);
    }
    return out;
  }

  /** Lazily fetches and caches an Animation-Only GLB pack (`core` or `dance`) for `heroId`. */
  public async ensurePackLoaded(heroId: string, pack: PosePackKind): Promise<THREE.AnimationClip[]> {
    const h = heroId.trim().toLowerCase();
    if (pack === "builtin") return [];
    const cacheKey = `${h}:${pack}`;
    const existing = this.loadedClips.get(cacheKey);
    if (existing) return existing;
    const inflight = this.inflightLoads.get(cacheKey);
    if (inflight) return inflight;

    const url = this.factory.getPackUrl(h, pack, this.baseUrl);
    if (!url) return [];

    const promise = (async () => {
      try {
        let clips: THREE.AnimationClip[];
        if (this.customClipLoader) {
          clips = await this.customClipLoader(url);
        } else {
          const resp = await fetch(url);
          if (!resp.ok) return [];
          const buf = await resp.arrayBuffer();
          const gltf = await this.loader.parseAsync(buf, "");
          clips = gltf.animations ?? [];
        }
        this.loadedClips.set(cacheKey, clips);
        for (const cb of this.onClipsReadyListeners) {
          cb(h, clips);
        }
        this.emitChange();
        return clips;
      } catch (err) {
        console.warn(`[POSES] Failed to load lazy pose pack ${url}:`, err);
        return [];
      } finally {
        this.inflightLoads.delete(cacheKey);
      }
    })();

    this.inflightLoads.set(cacheKey, promise);
    return promise;
  }

  /** Returns the player's equipped persistent Idle Pose for the active `(heroId, classId)`. */
  public getEquippedIdlePose(heroId = this.activeHeroId, classId = this.activeClassId): HeroPoseSpec | null {
    const key = this.heroClassKey(heroId, classId);
    const savedId = this.equippedByHeroClass.get(key);
    if (savedId) {
      const hit = this.factory.getPoseById(savedId);
      if (hit && hit.heroId === heroId.trim().toLowerCase()) return hit;
    }
    // Default to Village Relaxed (`Wait2`) built-in until the user chooses a custom class/idle pose
    return (
      this.factory.getPoseById(`${heroId.trim().toLowerCase()}_builtin_wait2`) ??
      this.factory.getPoseById(`${heroId.trim().toLowerCase()}_builtin_wait`) ??
      null
    );
  }

  /** Returns the hero's Lobby showcase pose (saved custom idle if looping, else authentic active class stance!). */
  public getLobbyShowcasePose(heroId = this.activeHeroId, classId = this.activeClassId): HeroPoseSpec | null {
    const key = this.heroClassKey(heroId, classId);
    const savedId = this.equippedByHeroClass.get(key);
    if (savedId) {
      const hit = this.factory.getPoseById(savedId);
      if (hit && hit.heroId === heroId.trim().toLowerCase()) return hit;
    }
    return this.factory.getDefaultClassIdlePose(heroId, classId);
  }

  public getStudioPreviewPose(): HeroPoseSpec | null {
    if (!this.studioPoseId) return null;
    const hit = this.factory.getPoseById(this.studioPoseId);
    return hit && hit.heroId === this.activeHeroId ? hit : null;
  }

  public getActiveDisplayPose(mode: PoseContextMode): HeroPoseSpec | null {
    if (mode === "studio") {
      return this.getStudioPreviewPose() ?? this.getEquippedIdlePose();
    }
    if (mode === "lobby") {
      return this.getLobbyShowcasePose();
    }
    if (mode === "village") {
      return this.transientPose ?? this.getEquippedIdlePose();
    }
    return null;
  }

  /**
   * Equips a persistent Idle Pose for the active `(heroId, classId)`.
   * Looping stances & Sit persist as the character's Village & Lobby idle; one-shot Victory/Emote
   * poses play immediately as a Village emote (or hold in Studio) while preserving the underlying looping idle.
   */
  public async selectPose(
    poseId: string,
    mode: PoseContextMode,
    options?: { saveAsPersistentIdle?: boolean }
  ): Promise<HeroPoseSpec | null> {
    const spec = this.factory.getPoseById(poseId);
    if (!spec || spec.heroId !== this.activeHeroId) return null;

    if (spec.pack !== "builtin") {
      await this.ensurePackLoaded(spec.heroId, spec.pack);
    }

    const isLoopableIdle =
      spec.playbackMode === "seamless_loop" ||
      spec.playbackMode === "closed_loop" ||
      spec.playbackMode === "intro_loop_exit";

    if (mode === "studio") {
      this.studioPoseId = spec.id;
      this.startPosePhase(spec);
      if (options?.saveAsPersistentIdle && isLoopableIdle) {
        this.equippedByHeroClass.set(this.heroClassKey(), spec.id);
        this.persistToStorage();
      }
    } else if (mode === "village") {
      const shouldPersist = options?.saveAsPersistentIdle ?? (spec.category === "class_stance" || spec.category === "idle");
      if (shouldPersist && isLoopableIdle) {
        this.equippedByHeroClass.set(this.heroClassKey(), spec.id);
        this.persistToStorage();
        this.transientPose = null;
        this.startPosePhase(spec);
      } else {
        this.transientPose = spec;
        this.startPosePhase(spec);
      }
    } else if (mode === "lobby") {
      this.equippedByHeroClass.set(this.heroClassKey(), spec.id);
      this.persistToStorage();
      this.startPosePhase(spec);
    }

    this.emitChange();
    return spec;
  }

  /** Promotes the active Cash Shop Studio preview pose to the character's persistent Village & Lobby Idle! */
  public equipStudioPoseAsIdle(): boolean {
    const preview = this.getStudioPreviewPose();
    if (!preview) return false;
    this.equippedByHeroClass.set(this.heroClassKey(), preview.id);
    this.persistToStorage();
    this.transientPose = null;
    this.emitChange();
    return true;
  }

  public clearStudioPreview(): void {
    if (this.studioPoseId !== null) {
      this.studioPoseId = null;
      this.phase = "none";
      this.phaseElapsed = 0;
      this.lastEmittedPoseId = null;
      this.emitChange();
    }
  }

  /** Plays `/stand` exit clip if seated in a 3-phase `intro_loop_exit` pose, or cancels transient emote. */
  public requestStandUp(): void {
    const active = this.transientPose ?? this.getEquippedIdlePose();
    if (active && active.playbackMode === "intro_loop_exit" && active.exitClip && this.phase !== "exit") {
      this.transientPose = active;
      this.phase = "exit";
      this.phaseElapsed = 0;
      this.seq += 1;
      // If Sit was saved as persistent idle, revert persistent idle back to relaxed Wait2 on explicit Stand Up
      if (this.equippedByHeroClass.get(this.heroClassKey()) === active.id) {
        this.equippedByHeroClass.delete(this.heroClassKey());
        this.persistToStorage();
      }
      this.emitChange();
      return;
    }
    this.cancelTransient();
  }

  /** Executes a slash command (`/sit`, `/stand`, `/hello`, `/laugh`, `/dance`, etc.) cleanly. */
  public async triggerSlashCommand(rawCmd: string, mode: PoseContextMode = "village"): Promise<boolean> {
    const res = this.factory.resolveSlashCommand(this.activeHeroId, rawCmd);
    if (!res) return false;
    if (res === "stand") {
      this.requestStandUp();
      return true;
    }
    const mounted = await this.selectPose(res.id, mode, { saveAsPersistentIdle: false });
    return Boolean(mounted);
  }

  public cancelTransient(): void {
    if (this.transientPose !== null) {
      this.transientPose = null;
      this.phase = "none";
      this.phaseElapsed = 0;
      this.emitChange();
    }
  }

  private startPosePhase(spec: HeroPoseSpec): void {
    this.phaseElapsed = 0;
    this.seq += 1;
    if (spec.playbackMode === "intro_loop_exit" && spec.introClip) {
      this.phase = "intro";
    } else if (spec.playbackMode === "oneshot_hold") {
      this.phase = "oneshot_hold";
    } else {
      this.phase = "loop";
    }
  }

  /**
   * Advances the 4-mode pose state machine and returns the exact `PosePlaybackDirective`
   * for `ThreeWorldRenderer` / `LobbyStage3D`.
   */
  public tick(dt: number, input: PoseTickInput): PosePlaybackDirective {
    // 1. Active PvP Arena combat ALWAYS uses canonical combat animations (zero emote interference!)
    if (input.mode === "pvp") {
      if (this.transientPose) this.transientPose = null;
      this.phase = "none";
      return {
        clipName: null,
        loop: true,
        clampWhenFinished: false,
        hideWeapon: false,
        fadeSecs: 0.06,
        seq: this.seq,
        activePose: null,
        isPersistentIdle: false,
      };
    }

    // 2. Village movement / jump / attack / skill / hitstun IMMEDIATELY yields back to WASM locomotion!
    if (input.mode === "village" && !input.isPlayerIdleGrounded) {
      if (this.transientPose) {
        this.transientPose = null;
      }
      this.phase = "none";
      this.phaseElapsed = 0;
      this.lastEmittedPoseId = null;
      this.lastEmittedPhase = "none";
      return {
        clipName: null,
        loop: true,
        clampWhenFinished: false,
        hideWeapon: false,
        fadeSecs: 0.06,
        seq: this.seq,
        activePose: null,
        isPersistentIdle: false,
      };
    }

    // 3. Determine active target pose for Village / Studio / Lobby
    const target = this.getActiveDisplayPose(input.mode);
    if (!target) {
      return {
        clipName: null,
        loop: true,
        clampWhenFinished: false,
        hideWeapon: false,
        fadeSecs: 0.12,
        seq: this.seq,
        activePose: null,
        isPersistentIdle: false,
      };
    }

    // If lazy pack isn't loaded yet, trigger fetch and fall back gracefully to built-in Wait2
    if (!this.isPackLoaded(target.heroId, target.pack)) {
      void this.ensurePackLoaded(target.heroId, target.pack);
      return {
        clipName: null,
        loop: true,
        clampWhenFinished: false,
        hideWeapon: false,
        fadeSecs: 0.12,
        seq: this.seq,
        activePose: target,
        isPersistentIdle: true,
      };
    }

    // Initialize phase if entering idle cleanly or switching target pose
    if (this.phase === "none" || this.lastEmittedPoseId !== target.id) {
      this.startPosePhase(target);
      this.lastEmittedPoseId = target.id;
    }

    this.phaseElapsed += Math.max(0, dt);

    // Phase transitions
    if (this.phase === "intro") {
      const introDur = Math.max(0.25, Math.min(2.6, target.durationSec));
      if (input.activeClipFinished || this.phaseElapsed >= introDur + 0.05) {
        this.phase = "loop";
        this.phaseElapsed = 0;
        this.seq += 1;
      }
    } else if (this.phase === "exit") {
      if (input.activeClipFinished || this.phaseElapsed >= 1.8) {
        this.transientPose = null;
        this.phase = "none";
        this.phaseElapsed = 0;
        this.seq += 1;
        this.emitChange();
        return this.tick(0, input);
      }
    } else if (this.phase === "oneshot_hold" && input.mode === "village") {
      // In Village, hold dramatic emote/victory pose briefly then cross-fade smoothly back to equipped idle!
      if (this.phaseElapsed >= target.durationSec + ONESHOT_VILLAGE_HOLD_SECS) {
        if (this.transientPose) {
          this.transientPose = null;
          this.phase = "none";
          this.phaseElapsed = 0;
          this.seq += 1;
          this.emitChange();
          return this.tick(0, input);
        }
      }
    }

    if (this.lastEmittedPhase !== this.phase) {
      this.lastEmittedPhase = this.phase;
    }

    let clipName = target.clipName;
    let loop = target.playbackMode !== "oneshot_hold";
    let clampWhenFinished = target.playbackMode === "oneshot_hold";

    if (this.phase === "intro" && target.introClip) {
      clipName = target.introClip;
      loop = false;
      clampWhenFinished = true;
    } else if (this.phase === "exit" && target.exitClip) {
      clipName = target.exitClip;
      loop = false;
      clampWhenFinished = true;
    }

    return {
      clipName,
      loop,
      clampWhenFinished,
      hideWeapon: Boolean(target.hideWeapon),
      fadeSecs: this.phase === "intro" || this.phase === "exit" ? 0.14 : 0.2,
      seq: this.seq,
      activePose: target,
      isPersistentIdle: !this.transientPose && input.mode !== "studio",
    };
  }
}

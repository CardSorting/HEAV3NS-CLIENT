/**
 * Slim 3D Skill FX Orchestrator (`SkillFxManager`).
 *
 * Owns GLB template caching, `THREE.AnimationMixer` active pool, scheduled `EffectSet` cues,
 * and `SlashTraceRibbon`, while delegating 100% of per-skill logic to `SkillFactory`
 * (`web/src/skills/skillRegistry.ts`) and persistent weapon buffs to
 * `PersistentArmageddonBladeController` (`web/src/skills/persistentBuffs.ts`).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import type { CharacterRuntimeProfile } from "../characters/types.ts";
import type { PlayerPose } from "../wasm/coreBridge.ts";
import {
  applyElswordCharacterShader,
  disposeShadedObjectTree,
  type ElswordShaderGlobals,
} from "./characterShaders.ts";
import { evalColorTimeline, evalSizeTimeline, resolveKogTemplet } from "../skills/kogCurves.ts";
import { PersistentArmageddonBladeController } from "../skills/persistentBuffs.ts";
import { SkillFactory, type SkillHandlerRegistry } from "../skills/skillRegistry.ts";
import type {
  FxManifest,
  KogTempletSpec,
  SkillFrameContext,
  SkillFxRuntimeHost,
  SpawnRawOptions,
  SpawnTempletOptions,
} from "../skills/types.ts";
import { SlashTraceRibbon } from "./slashTrace.ts";

export type { FxManifest, KogSkillTimelineSpec } from "../skills/types.ts";

interface FxTemplate {
  root: THREE.Group;
  animations: THREE.AnimationClip[];
  duration: number;
  hasSkin: boolean;
}

interface ActiveFxInstance {
  obj: THREE.Group;
  materials: THREE.MeshBasicMaterial[];
  mixer: THREE.AnimationMixer | null;
  age: number;
  lifetime: number;
  templet: KogTempletSpec | null;
  baseScale: THREE.Vector3;
  startScale: THREE.Vector3 | null;
  endScale: THREE.Vector3 | null;
  vel: THREE.Vector3;
  spinY: number;
  tracePlayer: boolean;
  traceOffsetLocal: THREE.Vector3;
  baseColor: [number, number, number, number];
  fadeStartRatio: number;
  usesCharacterShader: boolean;
}

interface ScheduledCue {
  actionSeq: number;
  triggerTime: number;
  fired: boolean;
  fire: (ctx: SkillFrameContext) => void;
}

interface PooledImpactSlot {
  key: string;
  anchor: THREE.Group;
  materials: THREE.MeshBasicMaterial[];
  mixer: THREE.AnimationMixer | null;
  action: THREE.AnimationAction | null;
  active: boolean;
  age: number;
  lifetime: number;
  startScale: THREE.Vector3;
  endScale: THREE.Vector3;
  vel: THREE.Vector3;
  baseOpacity: number;
  fadeStartRatio: number;
}

const IMPACT_POOL_PER_KEY = 6;
const POOLED_IMPACT_KEYS = new Set<string>(["shockwave", "mega_slash_dust", "sword_wave"]);

function buildFrameContext(
  pose: PlayerPose,
  wx: number,
  wy: number,
  wz: number,
  yaw: number
): SkillFrameContext {
  const dir = pose.is_right ? 1 : -1;
  return {
    pose,
    wx,
    wy,
    wz,
    yaw,
    tx: pose.tangent[0] * dir,
    tz: -pose.tangent[2] * dir,
    awakened: pose.awakened_secs > 0,
  };
}

const CORE_COMBAT_FX_KEYS = [
  "shockwave",
  "mega_slash_dust",
  "sword_wave",
  "flame_geyser_land",
] as const;

const CROSS_HERO_FX_DEPS: Readonly<Record<string, readonly string[]>> = {
  elsword: [
    "elesis_sonic_blade_1",
    "elesis_sonic_blade_2",
    "elesis_spiral_blast_1",
    "elesis_spiral_blast_2",
    "rena_aero_tornado",
  ],
  elesis: ["aisha_fireball_big"],
};

export interface FxManifestLoadOptions {
  /** If provided, preloads only this hero's FX GLBs + universal combat FX. */
  preloadHeroId?: string | null;
  /** Set true to eagerly download all FX GLBs immediately (legacy mode). */
  eagerAll?: boolean;
}

export class SkillFxManager implements SkillFxRuntimeHost {
  private readonly loader = new GLTFLoader();
  private readonly templates = new Map<string, FxTemplate>();
  private readonly templateCatalog = new Map<
    string,
    { path: string; hero?: string; boneSpace?: boolean; version?: string }
  >();
  private readonly inflightTemplates = new Map<string, Promise<FxTemplate | null>>();
  private readonly active: ActiveFxInstance[] = [];
  private readonly scheduled: ScheduledCue[] = [];
  private readonly impactPools = new Map<string, { slots: PooledImpactSlot[]; cursor: number }>();
  private impactPoolHitCount = 0;
  private impactPoolAllocCount = 0;
  private readonly tmpImpactColor = new THREE.Color();
  private readonly scene: THREE.Scene;
  private readonly shaderGlobals: ElswordShaderGlobals | null;
  private readonly maxAnisotropy: number;
  private baseUrl = "/staging/assets";
  public readonly slashTrace: SlashTraceRibbon;
  public registry: SkillHandlerRegistry;
  private readonly armageddonBuff = new PersistentArmageddonBladeController();

  private rhandBone: THREE.Object3D | null = null;
  private readonly tmpWeaponTip = new THREE.Vector3();
  private activeHeroId = "elsword";
  private activeClassId: string | undefined;
  private readonly skillImpactTimes = new Map<string, number>();
  private fxMode: "elsword-kog-registry" | "kog-skill-registry" | "hero-accent-burst" =
    "elsword-kog-registry";
  private supportsArmageddonBuff = true;
  private supportsSlashTrace = true;
  private weaponAttachBone = "Dummy1_Rhand";
  private heroAccentRgb: [number, number, number] | null = null;
  public manifest: FxManifest | null = null;
  public loadedCount = 0;
  public totalCatalogCount = 0;
  private maxActiveFx = 48;

  constructor(
    scene: THREE.Scene,
    registry: SkillHandlerRegistry = SkillFactory.createElswordRegistry(),
    shaderGlobals: ElswordShaderGlobals | null = null,
    maxAnisotropy = 4
  ) {
    this.scene = scene;
    this.registry = registry;
    this.shaderGlobals = shaderGlobals;
    this.maxAnisotropy = maxAnisotropy;
    this.slashTrace = new SlashTraceRibbon(scene);
  }

  setMaxActiveFx(cap: number): void {
    this.maxActiveFx = Math.max(8, Math.floor(cap));
    while (this.active.length > this.maxActiveFx) {
      this.evictAt(0);
    }
  }

  getActiveFxCount(): number {
    let pooledActive = 0;
    for (const pool of this.impactPools.values()) {
      for (const s of pool.slots) {
        if (s.active) pooledActive += 1;
      }
    }
    return this.active.length + pooledActive;
  }

  getImpactPoolDiagnostics(): { poolKeys: number; totalSlots: number; recycledHits: number; allocations: number } {
    let totalSlots = 0;
    for (const pool of this.impactPools.values()) totalSlots += pool.slots.length;
    return {
      poolKeys: this.impactPools.size,
      totalSlots,
      recycledHits: this.impactPoolHitCount,
      allocations: this.impactPoolAllocCount,
    };
  }

  private ensureImpactPool(key: string): { slots: PooledImpactSlot[]; cursor: number } | null {
    const existing = this.impactPools.get(key);
    if (existing) return existing;
    if (!this.templates.has(key)) return null;
    const slots: PooledImpactSlot[] = [];
    for (let i = 0; i < IMPACT_POOL_PER_KEY; i++) {
      const built = this.createMeshClone(key, 0xffffff, 0.9, THREE.AdditiveBlending);
      if (!built) break;
      const anchor = new THREE.Group();
      anchor.name = `PooledImpact_${key}_${i}`;
      anchor.visible = false;
      anchor.add(built.obj);
      let mixer: THREE.AnimationMixer | null = null;
      let action: THREE.AnimationAction | null = null;
      if (built.tpl.animations.length > 0) {
        mixer = new THREE.AnimationMixer(built.obj);
        action = mixer.clipAction(built.tpl.animations[0]);
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      this.scene.add(anchor);
      this.impactPoolAllocCount += 1;
      slots.push({
        key,
        anchor,
        materials: built.mats,
        mixer,
        action,
        active: false,
        age: 0,
        lifetime: 0.25,
        startScale: new THREE.Vector3(1, 1, 1),
        endScale: new THREE.Vector3(1, 1, 1),
        vel: new THREE.Vector3(0, 0, 0),
        baseOpacity: 0.9,
        fadeStartRatio: 0.72,
      });
    }
    if (slots.length === 0) return null;
    const pool = { slots, cursor: 0 };
    this.impactPools.set(key, pool);
    return pool;
  }

  private spawnPooledImpact(
    key: string,
    opts: {
      x: number;
      y: number;
      z: number;
      rotX?: number;
      rotY: number;
      rotZ?: number;
      startScale: [number, number, number];
      endScale: [number, number, number];
      tint: number;
      opacity: number;
      lifetime: number;
      blending?: THREE.Blending;
      vel?: [number, number, number];
    }
  ): void {
    const pool = this.ensureImpactPool(key);
    if (!pool) return;
    const slot = pool.slots[pool.cursor];
    pool.cursor = (pool.cursor + 1) % pool.slots.length;
    this.impactPoolHitCount += 1;

    slot.active = true;
    slot.age = 0;
    slot.lifetime = opts.lifetime;
    slot.baseOpacity = opts.opacity;
    slot.anchor.visible = true;
    slot.anchor.position.set(opts.x, opts.y, opts.z);
    slot.anchor.rotation.set(opts.rotX ?? 0, opts.rotY, opts.rotZ ?? 0);
    slot.startScale.set(opts.startScale[0], opts.startScale[1], opts.startScale[2]);
    slot.endScale.set(opts.endScale[0], opts.endScale[1], opts.endScale[2]);
    slot.anchor.scale.copy(slot.startScale);
    if (opts.vel) {
      slot.vel.set(opts.vel[0], opts.vel[1], opts.vel[2]);
    } else {
      slot.vel.set(0, 0, 0);
    }

    this.tmpImpactColor.setHex(opts.tint);
    const blend = opts.blending ?? THREE.AdditiveBlending;
    for (let i = 0; i < slot.materials.length; i++) {
      const m = slot.materials[i];
      m.color.copy(this.tmpImpactColor);
      m.opacity = opts.opacity;
      if (m.blending !== blend) {
        m.blending = blend;
      }
    }
    if (slot.action && slot.mixer) {
      slot.action.reset().play();
      slot.mixer.update(0);
    }
  }

  getActiveProjectileCount(): number {
    return this.active.filter((fx) => fx.vel.lengthSq() > 1.0).length;
  }

  getActiveClassId(): string | undefined {
    return this.activeClassId;
  }

  private evictAt(index: number): void {
    const fx = this.active[index];
    if (!fx) return;
    if (fx.mixer) {
      fx.mixer.stopAllAction();
      fx.mixer.uncacheRoot(fx.mixer.getRoot());
    }
    if (fx.usesCharacterShader) {
      disposeShadedObjectTree(fx.obj);
    } else {
      this.scene.remove(fx.obj);
      for (const m of fx.materials) m.dispose();
    }
    this.active.splice(index, 1);
  }

  private enforcePoolCap(): void {
    while (this.active.length >= this.maxActiveFx) {
      this.evictAt(0);
    }
  }

  /** Lazily fetches, parses, and caches a single FX GLB template with concurrent deduplication. */
  public async ensureTemplate(key: string): Promise<FxTemplate | null> {
    const cached = this.templates.get(key);
    if (cached) return cached;
    const inflight = this.inflightTemplates.get(key);
    if (inflight) return inflight;
    const meta = this.templateCatalog.get(key);
    if (!meta) return null;

    const p = (async (): Promise<FxTemplate | null> => {
      try {
        const ver = meta.version ? `?v=${meta.version}` : "";
        const glbResp = await fetch(`${this.baseUrl}/${meta.path}${ver}`);
        if (!glbResp.ok) return null;
        const buf = await glbResp.arrayBuffer();
        const gltf = await this.loader.parseAsync(buf, "");
        const root = gltf.scene;
        let hasSkin = false;
        root.traverse((node) => {
          if ((node as THREE.SkinnedMesh).isSkinnedMesh) {
            hasSkin = true;
          }
          if ((node as THREE.Mesh).isMesh) {
            (node as THREE.Mesh).frustumCulled = false;
          }
        });
        const animations = gltf.animations ?? [];
        const primaryClip =
          animations.length > 1 && animations[0].name.toLowerCase() === "wait"
            ? animations.find((a) => a.name.toLowerCase() !== "wait") ?? animations[0]
            : animations[0];
        const duration = primaryClip ? Math.max(0.05, primaryClip.duration) : 0;
        const tpl: FxTemplate = { root, animations, duration, hasSkin };
        this.templates.set(key, tpl);
        this.loadedCount = this.templates.size;
        if (POOLED_IMPACT_KEYS.has(key)) {
          this.ensureImpactPool(key);
        }
        return tpl;
      } catch {
        return null;
      } finally {
        this.inflightTemplates.delete(key);
      }
    })();

    this.inflightTemplates.set(key, p);
    return p;
  }

  private async loadFxKeys(keys: Iterable<string>): Promise<void> {
    const jobs: Promise<FxTemplate | null>[] = [];
    for (const key of keys) {
      if (!this.templates.has(key) && this.templateCatalog.has(key)) {
        jobs.push(this.ensureTemplate(key));
      }
    }
    if (jobs.length > 0) {
      await Promise.all(jobs);
    }
  }

  /** Preloads universal combat impact & awakening shockwave FX GLBs (4 lightweight meshes). */
  public async preloadCoreCombatFx(): Promise<void> {
    await this.loadFxKeys(CORE_COMBAT_FX_KEYS);
  }

  /** Preloads all shared base FX GLBs plus the active hero's dedicated & cross-hero FX GLBs. */
  public async preloadHeroFx(heroId: string): Promise<void> {
    const normHero = heroId.trim().toLowerCase();
    const keys = new Set<string>(CORE_COMBAT_FX_KEYS);
    // Include all 15 base fx_manifest.json GLBs for Elsword & Elesis (who share swordman/flame skills)
    if ((normHero === "elsword" || normHero === "elesis") && this.manifest?.fx) {
      for (const baseKey of Object.keys(this.manifest.fx)) {
        keys.add(baseKey);
      }
    }
    for (const depKey of CROSS_HERO_FX_DEPS[normHero] ?? []) {
      keys.add(depKey);
    }
    for (const [key, meta] of this.templateCatalog.entries()) {
      if (meta.hero === normHero) {
        keys.add(key);
      }
    }
    await this.loadFxKeys(keys);
    if (this.rhandBone && this.supportsArmageddonBuff && this.templates.has("armageddon_blade")) {
      this.mountPersistentBuffs();
    }
  }

  async loadFromManifest(
    baseUrl = "/staging/assets",
    options: FxManifestLoadOptions = {}
  ): Promise<FxManifest> {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    const [resp, heroResp] = await Promise.all([
      fetch(`${this.baseUrl}/fx_manifest.json`),
      fetch(`${this.baseUrl}/hero_fx_manifest.json`).catch(() => null),
    ]);
    if (!resp.ok) {
      throw new Error(`Missing fx_manifest.json (${resp.status})`);
    }
    const manifest = (await resp.json()) as FxManifest;
    this.manifest = manifest;
    if (manifest.slash_trace) {
      this.slashTrace.configure(manifest.slash_trace, this.baseUrl);
    }

    for (const [key, meta] of Object.entries(manifest.fx)) {
      const m = meta as { path: string; bone_space?: boolean; sha256?: string };
      this.templateCatalog.set(key, {
        path: m.path,
        hero: "elsword",
        boneSpace: Boolean(m.bone_space),
        version: typeof m.sha256 === "string" ? m.sha256.slice(0, 10) : undefined,
      });
    }

    if (heroResp && heroResp.ok) {
      const heroManifest = (await heroResp.json()) as {
        fx?: Record<string, { path: string; hero?: string; bone_space?: boolean; sha256?: string }>;
        templets?: Record<string, KogTempletSpec>;
      };
      if (heroManifest.fx) {
        for (const [key, meta] of Object.entries(heroManifest.fx)) {
          const inferredHero = meta.hero ?? key.split("_")[0];
          this.templateCatalog.set(key, {
            path: meta.path,
            hero: inferredHero,
            boneSpace: Boolean(meta.bone_space),
            version: typeof meta.sha256 === "string" ? meta.sha256.slice(0, 10) : undefined,
          });
        }
      }
      if (heroManifest.templets) {
        manifest.templets = { ...(manifest.templets ?? {}), ...heroManifest.templets };
      }
    }

    this.totalCatalogCount = this.templateCatalog.size;

    if (options.eagerAll) {
      await this.loadFxKeys(this.templateCatalog.keys());
    } else if (options.preloadHeroId) {
      await this.preloadHeroFx(options.preloadHeroId);
    }

    this.loadedCount = this.templates.size;
    if (this.rhandBone && this.supportsArmageddonBuff && this.templates.has("armageddon_blade")) {
      this.mountPersistentBuffs();
    }
    return manifest;
  }

  applyCharacterProfile(profile: CharacterRuntimeProfile, secondClassId?: string): void {
    this.activeHeroId = profile.id;
    this.activeClassId = secondClassId;
    this.fxMode = profile.fx.mode;
    this.registry = SkillFactory.createRegistryForHero(profile.id, secondClassId);
    // Cleanly dispose any lingering FX/projectiles from the previous character so zero cross-hero bleed occurs
    while (this.active.length > 0) {
      this.evictAt(0);
    }
    this.skillImpactTimes.clear();
    for (const [clip, phys] of Object.entries(profile.skills.skillPhysics ?? {})) {
      if (typeof phys.impactTime === "number" && phys.impactTime >= 0.08) {
        this.skillImpactTimes.set(clip, Math.min(0.55, Math.max(0.14, phys.impactTime)));
      }
    }
    this.supportsArmageddonBuff = profile.fx.supportsArmageddonBuff;
    this.supportsSlashTrace = profile.fx.supportsSlashTrace;
    this.weaponAttachBone = profile.fx.weaponAttachBone || "Dummy1_Rhand";
    this.heroAccentRgb =
      profile.fx.mode === "elsword-kog-registry" ? null : [...profile.fx.accentRgb];
    this.scheduled.length = 0;
    if (!this.supportsSlashTrace) {
      this.slashTrace.attachBone(null);
    }
    if (!this.supportsArmageddonBuff) {
      this.armageddonBuff.dispose();
    } else if (this.rhandBone && this.templates.has("armageddon_blade")) {
      this.mountPersistentBuffs();
    }
    if (this.templateCatalog.size > 0) {
      void this.preloadHeroFx(profile.id);
    }
  }

  getActiveHeroId(): string {
    return this.activeHeroId;
  }

  hasTemplate(key: string): boolean {
    return this.templates.has(key);
  }

  hasCatalogEntry(key: string): boolean {
    return this.templateCatalog.has(key);
  }

  getCatalogKeysForHero(heroId: string): string[] {
    const normHero = heroId.trim().toLowerCase();
    const out: string[] = [];
    for (const [key, meta] of this.templateCatalog.entries()) {
      if (meta.hero === normHero) out.push(key);
    }
    return out;
  }

  /** Returns live animated 3D weapon-tip position in KOG cm `(x, y, z)` for bone-aligned hitboxes. */
  getWeaponTipWorldPosCm(): [number, number, number] | null {
    if (!this.rhandBone) return null;
    this.rhandBone.updateWorldMatrix(true, false);
    const tipLocal = this.manifest?.slash_trace?.normal_start ?? [0, 0, 1.2];
    this.tmpWeaponTip.set(tipLocal[0], tipLocal[1], tipLocal[2]);
    this.rhandBone.localToWorld(this.tmpWeaponTip);
    return [
      this.tmpWeaponTip.x * 100,
      this.tmpWeaponTip.y * 100,
      -this.tmpWeaponTip.z * 100,
    ];
  }

  /**
   * Spawns authentic KOG 3D combat impact meshes (`shockwave`, `mega_slash_dust`, `sword_wave`)
   * from a pre-allocated zero-allocation GPU ring pool (0 clones, 0 new Materials, 0 GC per hit!).
   */
  spawnCombatImpactFx(
    posCm: readonly [number, number, number],
    kind: "hit" | "heavy" | "launch" | "air_juggle" | "knockdown" | "ground_slam",
    hitType = "HT_SWORD_SLASH",
    facingRight = true
  ): void {
    const px = posCm[0] * 0.01;
    const py = posCm[1] * 0.01;
    const pz = -posCm[2] * 0.01;
    const yaw = facingRight ? 0 : Math.PI;
    const isFire = hitType.includes("FIRE");
    const isKick = hitType.includes("KICK") || hitType.includes("PUNCH");
    const baseTint = isFire ? 0xff6b2b : isKick ? 0x38bdf8 : 0xfef08a;

    if (kind === "ground_slam") {
      if (this.templates.has("mega_slash_dust")) {
        this.spawnPooledImpact("mega_slash_dust", {
          x: px,
          y: py + 0.06,
          z: pz,
          rotY: yaw,
          startScale: [0.45, 0.35, 0.45],
          endScale: [1.35, 0.72, 1.35],
          tint: 0xe2e8f0,
          opacity: 0.72,
          lifetime: 0.36,
          blending: THREE.NormalBlending,
        });
      }
      if (this.templates.has("shockwave")) {
        this.spawnPooledImpact("shockwave", {
          x: px,
          y: py + 0.06,
          z: pz,
          rotX: 0,
          rotY: yaw,
          startScale: [0.35, 0.18, 0.35],
          endScale: [1.45, 0.25, 1.45],
          tint: 0xfde047,
          opacity: 0.85,
          lifetime: 0.3,
        });
      }
      return;
    }

    if (kind === "launch") {
      if (this.templates.has("shockwave")) {
        this.spawnPooledImpact("shockwave", {
          x: px,
          y: py,
          z: pz,
          rotX: 0.15,
          rotY: yaw,
          startScale: [0.3, 0.25, 0.3],
          endScale: [1.35, 0.85, 1.35],
          tint: isFire ? 0xff5a1f : 0x38bdf8,
          opacity: 0.95,
          lifetime: 0.34,
          vel: [0, 1.4, 0],
        });
      }
      if (this.templates.has("sword_wave")) {
        this.spawnPooledImpact("sword_wave", {
          x: px,
          y: py - 0.15,
          z: pz,
          rotY: yaw,
          rotZ: facingRight ? 0.55 : -0.55,
          startScale: [0.5, 0.75, 0.5],
          endScale: [1.1, 1.45, 0.9],
          tint: baseTint,
          opacity: 0.9,
          lifetime: 0.3,
          vel: [0, 3.2, 0],
        });
      }
      return;
    }

    if (kind === "knockdown") {
      if (this.templates.has("shockwave")) {
        this.spawnPooledImpact("shockwave", {
          x: px,
          y: py,
          z: pz,
          rotX: Math.PI * 0.42,
          rotY: yaw,
          startScale: [0.38, 0.38, 0.38],
          endScale: [1.55, 1.55, 1.55],
          tint: 0xff4d2e,
          opacity: 0.95,
          lifetime: 0.32,
        });
      }
      if (this.templates.has("mega_slash_dust")) {
        this.spawnPooledImpact("mega_slash_dust", {
          x: px,
          y: py,
          z: pz,
          rotY: yaw,
          startScale: [0.4, 0.4, 0.4],
          endScale: [1.2, 1.0, 1.2],
          tint: 0xfef08a,
          opacity: 0.78,
          lifetime: 0.3,
        });
      }
      return;
    }

    if (this.templates.has("shockwave")) {
      const isAir = kind === "air_juggle";
      const isHeavy = kind === "heavy";
      this.spawnPooledImpact("shockwave", {
        x: px,
        y: py,
        z: pz,
        rotX: isAir ? 0.35 : Math.PI * 0.46,
        rotY: yaw,
        startScale: [0.22, 0.22, 0.22],
        endScale: isHeavy ? [1.15, 1.15, 1.15] : isAir ? [0.95, 0.95, 0.95] : [0.78, 0.78, 0.78],
        tint: isAir ? 0x67e8f9 : baseTint,
        opacity: 0.92,
        lifetime: isHeavy ? 0.26 : 0.2,
      });
    }
  }

  /** Spawns authentic KOG 3D skill FX meshes when an Official Epic PvP Hero NPC casts a signature skill. */
  spawnNpcSkillFx(
    fxAction: string,
    posCm: readonly [number, number, number],
    tangent: readonly [number, number, number],
    isRight: boolean
  ): void {
    const dir = isRight ? 1 : -1;
    const tx = tangent[0] * dir;
    const tz = -tangent[2] * dir;
    const yaw = Math.atan2(-tz, tx);
    const base = new THREE.Vector3(posCm[0] * 0.01, posCm[1] * 0.01, -posCm[2] * 0.01);
    const fwd = (distM: number, yM: number) =>
      new THREE.Vector3(base.x + tx * distM, base.y + yM, base.z + tz * distM);

    if (fxAction === "SP1a_MegaSlash" && this.templates.has("mega_slash")) {
      this.spawnRaw("mega_slash", {
        pos: fwd(1.4, 0.95),
        rotY: yaw,
        startScale: [0.9, 0.9, 0.9],
        endScale: [1.35, 1.35, 1.35],
        tint: 0x60a5fa,
        opacity: 0.95,
        lifetime: 0.55,
      });
    } else if (fxAction === "SP2a_RisingSlash" && this.templates.has("rising_slash_blades")) {
      for (const offset of [1.2, 2.5, 3.8]) {
        this.spawnRaw("rising_slash_blades", {
          pos: fwd(offset, 0.1),
          rotY: yaw,
          startScale: [0.85, 0.85, 0.85],
          endScale: [1.15, 1.2, 1.15],
          tint: 0x38bdf8,
          opacity: 0.92,
          lifetime: 0.65,
        });
      }
    } else if (fxAction === "SP2a_FlameGeyser" && this.templates.has("flame_geyser")) {
      this.spawnRaw("flame_geyser", {
        pos: fwd(1.6, 0.05),
        rotY: yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [1.35, 1.4, 1.35],
        tint: 0xfb7185,
        opacity: 0.95,
        lifetime: 0.72,
      });
    } else if (fxAction === "SP1a_AssaultSlash" && this.templates.has("assault_slash")) {
      this.spawnRaw("assault_slash", {
        pos: fwd(1.3, 0.95),
        rotY: yaw,
        startScale: [0.9, 0.9, 0.9],
        endScale: [1.3, 1.3, 1.3],
        tint: 0x60a5fa,
        opacity: 0.92,
        lifetime: 0.52,
        vel: [tx * 4.5, 0, tz * 4.5],
      });
    } else if (this.templates.has("shockwave")) {
      this.spawnRaw("shockwave", {
        pos: fwd(1.1, 0.95),
        rotY: yaw,
        startScale: [0.5, 0.5, 0.5],
        endScale: [1.8, 1.6, 1.8],
        tint: 0x38bdf8,
        opacity: 0.92,
        lifetime: 0.45,
      });
    }
  }

  attachCharacterRig(characterRoot: THREE.Object3D): void {
    const boneName =
      this.weaponAttachBone ||
      this.manifest?.effect_sets?.EffectSet_ARMAGEDON_BLADE?.effects?.[0]?.bone_name ||
      "Dummy1_Rhand";
    const found =
      characterRoot.getObjectByName(boneName) ?? characterRoot.getObjectByName("Dummy1_Rhand") ?? null;
    this.rhandBone = found;
    this.slashTrace.attachBone(this.supportsSlashTrace ? found : null);
    if (found && this.templates.size > 0 && this.supportsArmageddonBuff) {
      this.mountPersistentBuffs();
    } else {
      this.armageddonBuff.dispose();
    }
  }

  private mountPersistentBuffs(): void {
    if (!this.rhandBone) return;
    this.armageddonBuff.mount(this.rhandBone, (key) => {
      const built = this.createMeshClone(key, 0xffffff, 0.8, THREE.AdditiveBlending);
      return built ? { obj: built.obj, mats: built.mats, animations: built.tpl.animations } : null;
    });
  }

  getArmageddonState(): {
    attachedBone: string | null;
    visible: boolean;
    remainingSecs: number;
    worldTip: [number, number, number] | null;
  } {
    return this.armageddonBuff.getDiagnosticState(this.manifest);
  }

  createMeshClone(
    key: string,
    tint = 0xffffff,
    opacity = 0.9,
    blending: THREE.Blending = THREE.AdditiveBlending,
    zWrite = false
  ): {
    obj: THREE.Object3D;
    mats: THREE.MeshBasicMaterial[];
    tpl: FxTemplate;
    usesCharacterShader: boolean;
  } | null {
    const tpl = this.templates.get(key);
    if (!tpl) {
      if (this.templateCatalog.has(key)) {
        void this.ensureTemplate(key);
      }
      return null;
    }
    // Use SkeletonUtils.clone for SkinnedMesh summon rigs (Century/Blader/Guardian) so bone bindings stay valid!
    const clone = tpl.hasSkin ? SkeletonUtils.clone(tpl.root) : tpl.root.clone(true);
    const mats: THREE.MeshBasicMaterial[] = [];

    // Skinned 3D summons (e.g. Eve's Century/Blader/Guardian) get authentic graphic-novel cel shading + ink outlines!
    const useCharShader =
      tpl.hasSkin && Boolean(this.shaderGlobals) && zWrite && blending === THREE.NormalBlending;
    if (useCharShader && this.shaderGlobals) {
      const toUpgrade: (THREE.Mesh | THREE.SkinnedMesh)[] = [];
      clone.traverse((node) => {
        if ((node as THREE.SkinnedMesh).isSkinnedMesh || (node as THREE.Mesh).isMesh) {
          node.frustumCulled = false;
          toUpgrade.push(node as THREE.Mesh | THREE.SkinnedMesh);
        }
      });
      for (const m of toUpgrade) {
        applyElswordCharacterShader(m, this.shaderGlobals, m.name, this.maxAnisotropy);
      }
      return { obj: clone, mats, tpl, usesCharacterShader: true };
    }

    const baseTint = new THREE.Color(tint);
    clone.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) {
        const mesh = node as THREE.Mesh;
        const src = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as
          | THREE.MeshStandardMaterial
          | undefined;
        const map = src?.map ?? null;
        if (map) {
          map.colorSpace = THREE.SRGBColorSpace;
          // Preserve glTF sampler wrapping (ClampToEdge for single-quad FX, Repeat for tiling cylinders)
          // and force GPU texture parameter upload so edges never bleed across seams.
          map.needsUpdate = true;
        }
        const isAdditive = blending === THREE.AdditiveBlending;
        const matColor = src?.color ? src.color.clone().multiply(baseTint) : baseTint.clone();
        const mat = new THREE.MeshBasicMaterial({
          map,
          color: matColor,
          transparent: true,
          opacity,
          side: THREE.DoubleSide,
          blending,
          // glTF 2.0 FX textures are straight-alpha (un-premultiplied); preserve ACES tone-mapping on normal-blended solid FX
          premultipliedAlpha: false,
          toneMapped: !isAdditive,
          depthWrite: zWrite && !isAdditive,
          alphaTest: zWrite && !isAdditive ? (tpl.hasSkin ? 0.25 : 0.02) : 0,
        });
        mat.userData.baseColor = matColor.clone();
        mesh.material = mat;
        mesh.frustumCulled = false;
        mesh.renderOrder = isAdditive ? 4 : zWrite ? 2 : 3;
        mats.push(mat);
      }
    });
    return { obj: clone, mats, tpl, usesCharacterShader: false };
  }

  spawnTemplet(templetName: string, opts: SpawnTempletOptions): void {
    const tmpl = resolveKogTemplet(this.manifest, templetName, Boolean(opts.awakened), opts.hyperName);
    if (!tmpl) return;

    if (!this.templates.has(tmpl.fx_key) && this.templateCatalog.has(tmpl.fx_key)) {
      const requestedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      const clonedPos = opts.pos.clone();
      void this.ensureTemplate(tmpl.fx_key).then((loaded) => {
        if (!loaded) return;
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        if (now - requestedAt <= 450) {
          this.spawnTemplet(templetName, { ...opts, pos: clonedPos });
        }
      });
      return;
    }

    const blending = tmpl.blend === "normal" ? THREE.NormalBlending : THREE.AdditiveBlending;
    const passes = Math.max(1, Math.min(2, tmpl.draw_count));
    const initColor = tmpl.initial_color;
    // Bone-space templates (e.g. armageddon_blade exported at 1.0 cm scale for Dummy1_Rhand)
    // must be scaled by 0.01 when spawned directly in world-meter scene space!
    const worldUnitScale = this.templateCatalog.get(tmpl.fx_key)?.boneSpace ? 0.01 : 1.0;
    const rawScale = opts.scaleMult ?? [1, 1, 1];
    const baseScale = new THREE.Vector3(
      rawScale[0] * worldUnitScale,
      rawScale[1] * worldUnitScale,
      rawScale[2] * worldUnitScale
    );

    for (let pass = 0; pass < passes; pass++) {
      const built = this.createMeshClone(tmpl.fx_key, 0xffffff, initColor[3], blending, tmpl.z_write);
      if (!built) continue;
      const { obj, mats, tpl, usesCharacterShader } = built;

      const anchor = new THREE.Group();
      anchor.name = templetName;
      anchor.position.copy(opts.pos);
      anchor.rotation.set(opts.rotX ?? 0, opts.rotY, opts.rotZ ?? 0);
      anchor.add(obj);

      const timeScale = (opts.timeScale ?? 1.0) * (tmpl.ani_speed || 1.0);
      const playReps = tmpl.loop ? Infinity : Math.max(1, tmpl.play_count || 1);
      let mixer: THREE.AnimationMixer | null = null;
      if (tpl.animations.length > 0) {
        mixer = new THREE.AnimationMixer(obj);
        const primaryClip =
          tpl.animations.length > 1 && tpl.animations[0].name.toLowerCase() === "wait"
            ? tpl.animations.find((a) => a.name.toLowerCase() !== "wait") ?? tpl.animations[0]
            : tpl.animations[0];
        const action = mixer.clipAction(primaryClip);
        action.setLoop(
          tmpl.loop || playReps > 1 ? THREE.LoopRepeat : THREE.LoopOnce,
          playReps
        );
        action.clampWhenFinished = !tmpl.loop;
        action.timeScale = timeScale;
        action.play();
        mixer.update(0);
      }

      const maxColorT = tmpl.color_fades.reduce((mx, f) => Math.max(mx, f.to), 0);
      const animReps = tmpl.loop ? 1 : Math.min(4, Math.max(1, tmpl.play_count || 1));
      const animDur = tpl.duration > 0 ? (tpl.duration * animReps) / Math.max(0.1, timeScale) : 0.5;
      const isMovingProj =
        Boolean(opts.vel) &&
        Math.hypot(opts.vel![0], opts.vel![1], opts.vel![2]) > 1.0;
      const minFloor = isMovingProj ? 0.72 : 0.32;
      const lifetime = opts.lifetimeOverride ?? Math.max(animDur, maxColorT, minFloor) + 0.04;

      const c0 = evalColorTimeline(tmpl.initial_color, tmpl.color_fades, 0);
      const s0 = evalSizeTimeline(tmpl.initial_size, tmpl.size_fades, 0);
      anchor.scale.set(s0[0] * baseScale.x, s0[1] * baseScale.y, s0[2] * baseScale.z);
      for (const m of mats) {
        const bc = m.userData.baseColor as THREE.Color | undefined;
        if (bc) {
          m.color.setRGB(bc.r * c0[0], bc.g * c0[1], bc.b * c0[2]);
        } else {
          m.color.setRGB(c0[0], c0[1], c0[2]);
        }
        m.opacity = c0[3];
      }

      this.enforcePoolCap();
      this.scene.add(anchor);
      this.active.push({
        obj: anchor,
        materials: mats,
        mixer,
        age: 0,
        lifetime,
        templet: tmpl,
        baseScale: baseScale.clone(),
        startScale: null,
        endScale: null,
        vel: new THREE.Vector3(...(opts.vel ?? [0, 0, 0])),
        spinY: opts.spinY ?? 0,
        tracePlayer: Boolean(opts.tracePlayer),
        traceOffsetLocal: new THREE.Vector3(...(opts.traceOffsetLocal ?? [0, 0, 0])),
        baseColor: [...initColor],
        fadeStartRatio: 1.0,
        usesCharacterShader,
      });
    }
  }

  spawnRaw(key: string, opts: SpawnRawOptions): void {
    if (!this.templates.has(key) && this.templateCatalog.has(key)) {
      const requestedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      const clonedPos = opts.pos.clone();
      void this.ensureTemplate(key).then((loaded) => {
        if (!loaded) return;
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        if (now - requestedAt <= 450) {
          this.spawnRaw(key, { ...opts, pos: clonedPos });
        }
      });
      return;
    }
    const blending = opts.blending ?? THREE.AdditiveBlending;
    const built = this.createMeshClone(key, opts.tint ?? 0xffffff, opts.opacity ?? 0.9, blending);
    if (!built) return;
    const { obj, mats, tpl } = built;

    const anchor = new THREE.Group();
    anchor.position.copy(opts.pos);
    anchor.rotation.set(opts.rotX ?? 0, opts.rotY, opts.rotZ ?? 0);
    anchor.add(obj);

    const timeScale = opts.timeScale ?? 1.0;
    let mixer: THREE.AnimationMixer | null = null;
    if (tpl.animations.length > 0) {
      mixer = new THREE.AnimationMixer(obj);
      const act = mixer.clipAction(tpl.animations[0]);
      if (opts.loop) {
        act.setLoop(THREE.LoopRepeat, Infinity);
        act.clampWhenFinished = false;
      } else {
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
      }
      act.timeScale = timeScale;
      act.play();
      mixer.update(0);
    }

    const worldUnitScale = this.templateCatalog.get(key)?.boneSpace ? 0.01 : 1.0;
    const rawS0 = opts.startScale ?? opts.scale ?? [1, 1, 1];
    const s0 = new THREE.Vector3(
      rawS0[0] * worldUnitScale,
      rawS0[1] * worldUnitScale,
      rawS0[2] * worldUnitScale
    );
    const s1 = opts.endScale
      ? new THREE.Vector3(
          opts.endScale[0] * worldUnitScale,
          opts.endScale[1] * worldUnitScale,
          opts.endScale[2] * worldUnitScale
        )
      : null;
    anchor.scale.copy(s0);

    const lifetime =
      opts.lifetime ?? (tpl.duration > 0 ? tpl.duration / Math.max(0.1, timeScale) + 0.04 : 0.5);
    const col = new THREE.Color(opts.tint ?? 0xffffff);

    this.enforcePoolCap();
    this.scene.add(anchor);
    this.active.push({
      obj: anchor,
      materials: mats,
      mixer,
      age: 0,
      lifetime,
      templet: null,
      baseScale: s0.clone(),
      startScale: s1 ? s0 : null,
      endScale: s1,
      vel: new THREE.Vector3(...(opts.vel ?? [0, 0, 0])),
      spinY: opts.spinY ?? 0,
      tracePlayer: Boolean(opts.tracePlayer),
      traceOffsetLocal: new THREE.Vector3(...(opts.traceOffsetLocal ?? [0, 0, 0])),
      baseColor: [col.r, col.g, col.b, opts.opacity ?? 0.9],
      fadeStartRatio: 0.72,
      usesCharacterShader: false,
    });
  }

  scheduleAt(actionSeq: number, triggerTime: number, fire: (ctx: SkillFrameContext) => void): void {
    this.scheduled.push({ actionSeq, triggerTime, fired: false, fire });
  }

  onActionStart(pose: PlayerPose, wx: number, wy: number, wz: number, yaw: number): void {
    this.scheduled.length = 0;
    const handler = this.registry.resolve(pose.anim_clip);
    if (!handler?.onActionStart) return;
    const initCtx = buildFrameContext(pose, wx, wy, wz, yaw);

    // For recovered 2nd-job SK_* skills whose handlers emit immediate non-buff FX at t=0,
    // automatically defer those spawns to KOG Lua's exact ATTACK_TIME0 (re-evaluating live
    // character position after SPEED_TIME lunges!) while leaving tracePlayer buffs & explicit scheduleAt intact.
    if (pose.anim_clip.startsWith("SK_")) {
      const impactDelay = this.skillImpactTimes.get(pose.anim_clip) ?? 0.24;
      const deferred: Array<(liveCtx: SkillFrameContext) => void> = [];
      let usedExplicitSchedule = false;
      let proxyActive = true;
      const proxyHost: SkillFxRuntimeHost = {
        manifest: this.manifest,
        spawnTemplet: (templetName, opts) => {
          if (!proxyActive || opts.tracePlayer) {
            this.spawnTemplet(templetName, opts);
          } else {
            const relFwd =
              (opts.pos.x - initCtx.wx) * initCtx.tx + (opts.pos.z - initCtx.wz) * initCtx.tz;
            const relY = opts.pos.y - initCtx.wy;
            deferred.push((liveCtx) => {
              const livePos = opts.pos.clone();
              livePos.set(
                liveCtx.wx + liveCtx.tx * relFwd,
                liveCtx.wy + relY,
                liveCtx.wz + liveCtx.tz * relFwd
              );
              this.spawnTemplet(templetName, { ...opts, pos: livePos, rotY: liveCtx.yaw });
            });
          }
        },
        spawnRaw: (key, opts) => {
          if (!proxyActive || opts.tracePlayer) {
            this.spawnRaw(key, opts);
          } else {
            const relFwd =
              (opts.pos.x - initCtx.wx) * initCtx.tx + (opts.pos.z - initCtx.wz) * initCtx.tz;
            const relY = opts.pos.y - initCtx.wy;
            deferred.push((liveCtx) => {
              const livePos = opts.pos.clone();
              livePos.set(
                liveCtx.wx + liveCtx.tx * relFwd,
                liveCtx.wy + relY,
                liveCtx.wz + liveCtx.tz * relFwd
              );
              this.spawnRaw(key, { ...opts, pos: livePos, rotY: liveCtx.yaw });
            });
          }
        },
        scheduleAt: (actionSeq, triggerTime, fire) => {
          usedExplicitSchedule = true;
          this.scheduleAt(actionSeq, triggerTime, fire);
        },
      };
      handler.onActionStart(proxyHost, initCtx);
      proxyActive = false;
      if (deferred.length > 0) {
        if (usedExplicitSchedule || pose.anim_time >= impactDelay) {
          // Handler already owns its schedule or elapsed time already passed ATTACK_TIME0 — flush immediately
          for (const fn of deferred) fn(initCtx);
        } else {
          this.scheduleAt(pose.action_seq, impactDelay, (liveCtx) => {
            for (const fn of deferred) fn(liveCtx);
          });
        }
      }
      return;
    }

    handler.onActionStart(this, initCtx);
  }

  onHitTriggered(pose: PlayerPose, wx: number, wy: number, wz: number, yaw: number): void {
    const handler = this.registry.resolve(pose.anim_clip);
    handler?.onHitTriggered?.(this, buildFrameContext(pose, wx, wy, wz, yaw));
  }

  update(
    dt: number,
    pose: PlayerPose,
    wx: number,
    wy: number,
    wz: number,
    yaw: number,
    customWeaponTraceColor: [number, number, number] | null = null
  ): void {
    const ctx = buildFrameContext(pose, wx, wy, wz, yaw);

    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      const cue = this.scheduled[i];
      if (cue.actionSeq !== pose.action_seq || pose.anim_loop) {
        this.scheduled.splice(i, 1);
        continue;
      }
      if (!cue.fired && pose.anim_time >= cue.triggerTime) {
        cue.fired = true;
        cue.fire(ctx);
        this.scheduled.splice(i, 1);
      }
    }

    if (this.supportsArmageddonBuff) {
      this.armageddonBuff.update(dt, pose, this.manifest);
    }

    const timeline = this.manifest?.skill_timelines?.[pose.anim_clip];
    const traceStart = timeline?.slash_trace?.[0] ?? 0.1;
    const traceEnd = timeline?.slash_trace?.[1] ?? Number.POSITIVE_INFINITY;
    const inSkillTrace =
      !pose.anim_loop &&
      (this.fxMode === "elsword-kog-registry"
        ? (Boolean(timeline?.slash_trace) &&
            pose.anim_time >= traceStart &&
            pose.anim_time <= traceEnd) ||
          (pose.anim_clip.startsWith("SK_") && pose.anim_time >= 0.08 && pose.anim_time <= 0.85)
        : (pose.is_special_active ||
            pose.anim_clip.startsWith("SP") ||
            pose.anim_clip.startsWith("SI_") ||
            pose.anim_clip.startsWith("SK_")) &&
          pose.anim_time >= 0.08 &&
          pose.anim_time <= 0.95);
    const inComboTrace =
      !pose.anim_loop &&
      (pose.anim_clip.startsWith("Combo") ||
        pose.anim_clip.startsWith("DashCombo") ||
        pose.anim_clip.startsWith("DashAttack") ||
        pose.anim_clip.startsWith("JumpAttack") ||
        pose.anim_clip.startsWith("CLS_")) &&
      pose.anim_time >= 0.06;
    const effectiveTraceColor =
      this.fxMode === "elsword-kog-registry" ? customWeaponTraceColor : this.heroAccentRgb;
    this.slashTrace.update(
      dt,
      this.supportsSlashTrace && (inSkillTrace || inComboTrace),
      this.supportsArmageddonBuff && this.armageddonBuff.isActive,
      ctx.awakened,
      effectiveTraceColor
    );

    for (let i = this.active.length - 1; i >= 0; i--) {
      const fx = this.active[i];
      fx.age += dt;
      fx.mixer?.update(dt);

      if (fx.tracePlayer) {
        fx.obj.position.set(
          wx + ctx.tx * fx.traceOffsetLocal.x,
          wy + fx.traceOffsetLocal.y,
          wz + ctx.tz * fx.traceOffsetLocal.x
        );
        if (fx.spinY !== 0) {
          fx.obj.rotation.y += fx.spinY * dt;
        } else {
          fx.obj.rotation.y = yaw;
        }
      } else {
        fx.obj.position.addScaledVector(fx.vel, dt);
        if (fx.spinY !== 0) {
          fx.obj.rotation.y += fx.spinY * dt;
        }
      }

      const u = Math.min(fx.age / fx.lifetime, 1);
      if (fx.templet) {
        const c = evalColorTimeline(fx.templet.initial_color, fx.templet.color_fades, fx.age);
        const s = evalSizeTimeline(fx.templet.initial_size, fx.templet.size_fades, fx.age);
        // Smooth summon warp-out scale collapse on cel-shaded opaque summons during final 0.22s
        const warpScale =
          fx.usesCharacterShader && fx.lifetime - fx.age < 0.22
            ? Math.max(0.05, (fx.lifetime - fx.age) / 0.22)
            : 1.0;
        fx.obj.scale.set(
          s[0] * fx.baseScale.x * warpScale,
          s[1] * fx.baseScale.y,
          s[2] * fx.baseScale.z * warpScale
        );
        if (!fx.usesCharacterShader) {
          const tailFade =
            fx.templet.color_fades.length === 0 && u > 0.8 ? Math.max(0, 1 - (u - 0.8) / 0.2) : 1.0;
          for (const m of fx.materials) {
            const bc = m.userData.baseColor as THREE.Color | undefined;
            if (bc) {
              m.color.setRGB(bc.r * c[0], bc.g * c[1], bc.b * c[2]);
            } else {
              m.color.setRGB(c[0], c[1], c[2]);
            }
            m.opacity = c[3] * tailFade;
          }
        }
      } else {
        if (fx.startScale && fx.endScale) {
          const ease = 1 - Math.pow(1 - u, 2.5);
          fx.obj.scale.lerpVectors(fx.startScale, fx.endScale, ease);
        }
        const fade =
          u < fx.fadeStartRatio
            ? 1.0
            : Math.max(0, 1 - (u - fx.fadeStartRatio) / Math.max(0.05, 1 - fx.fadeStartRatio));
        for (const m of fx.materials) {
          m.opacity = fx.baseColor[3] * fade;
        }
      }

      if (fx.age >= fx.lifetime) {
        this.evictAt(i);
      }
    }

    // Advance zero-allocation pooled combat impact slots in-place
    for (const pool of this.impactPools.values()) {
      for (let i = 0; i < pool.slots.length; i++) {
        const slot = pool.slots[i];
        if (!slot.active) continue;
        slot.age += dt;
        if (slot.age >= slot.lifetime) {
          slot.active = false;
          slot.anchor.visible = false;
          continue;
        }
        slot.mixer?.update(dt);
        if (slot.vel.y !== 0 || slot.vel.x !== 0 || slot.vel.z !== 0) {
          slot.anchor.position.addScaledVector(slot.vel, dt);
        }
        const u = Math.min(slot.age / slot.lifetime, 1);
        const ease = 1 - Math.pow(1 - u, 2.5);
        slot.anchor.scale.lerpVectors(slot.startScale, slot.endScale, ease);
        const fade =
          u < slot.fadeStartRatio
            ? 1.0
            : Math.max(0, 1 - (u - slot.fadeStartRatio) / Math.max(0.05, 1 - slot.fadeStartRatio));
        const op = slot.baseOpacity * fade;
        for (let m = 0; m < slot.materials.length; m++) {
          slot.materials[m].opacity = op;
        }
      }
    }
  }
}

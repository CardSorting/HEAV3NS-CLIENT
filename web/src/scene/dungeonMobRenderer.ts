/**
 * Three.js WebGL2 High-Performance Live 3D Dungeon Mob, Boss, Curtain, Portal, Drop &
 * Bone-Hitbox Renderer (`dungeonMobRenderer.ts`).
 *
 * Extreme Optimization Guarantees (Zero-Stutter 60+ FPS Combat):
 *   1. **Zero Dynamic `THREE.PointLight`s**: Adding per-mob PointLights forces WebGL2 to
 *      recompile every PBR world shader (`NUM_POINT_LIGHTS`) and run N point-light loops per
 *      pixel. Hit flashes & Super Armor glow instead modulate each mob's own `ShaderMaterial`
 *      `uBaseColor` uniform directly (0 shader recompiles, 0 extra fragment lights!).
 *   2. **Pristine Raw Prototype Cache + `SkeletonUtils.clone()`**: Each unique mob GLB is
 *      fetched & parsed ONCE (LRU 36), cloned in <1 ms via `SkeletonUtils.clone()`, and
 *      cel-shaded directly on the instance while sharing prototype GPU geometries & textures.
 *   3. **Shared Static GPU Pools**: Overhead HP bars, contact shadows (1 shared texture),
 *      floor drops (`MeshBasicMaterial` — zero PBR compile on kill), projectiles, and curtains
 *      reuse shared static geometries & materials across every room and mob.
 *   4. **Zero-Allocation Bone Hitbox Sampler**: Reuses persistent `LiveMobBoneOverrides` buffers
 *      mutated in-place (skipping dead/invisible rigs) — zero per-frame GC churn!
 *   5. **Shadow-Map Budget Discipline**: Bosses/Mini-Bosses cast full directional shadows;
 *      regular trash mobs use their zero-cost shared contact shadow decal.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import type {
  DungeonFloorDrop,
  DungeonLineSegment,
  DungeonMobTemplate,
  DungeonProjectile,
  LiveDungeonMobPose,
  LiveMobBoneOverrides,
  WorldCapsuleVolume,
  WorldSphereVolume,
} from "../dungeons/types.ts";
import {
  applyElswordCharacterShader,
  createContactShadowMesh,
  disposeShadedObjectTree,
  type ElswordShaderGlobals,
} from "./characterShaders.ts";
import { compute25DCharacterYaw } from "./orientation.ts";

interface ParsedMobPrototype {
  glbPath: string;
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
}

interface TintedShaderRef {
  mat: THREE.ShaderMaterial;
  origR: number;
  origG: number;
  origB: number;
  origTransparent: boolean;
  origDepthWrite: boolean;
}

interface ClampedRootBone {
  bone: THREE.Object3D;
  restX: number;
  restY: number;
  restZ: number;
  maxXZ: number;
  minYOffset: number;
  maxYOffset: number;
}

const DEATH_HOLD_SECS = 0.42;
const DEATH_DISSOLVE_SECS = 0.78;
const DEATH_TOTAL_SECS = DEATH_HOLD_SECS + DEATH_DISSOLVE_SECS;

interface MountedMobRig {
  uid: number;
  npcId: number;
  glbPath: string;
  wrapper: THREE.Group;
  model: THREE.Object3D;
  baseScale: number;
  shadow: THREE.Mesh;
  shadowBaseScale: number;
  hpGroup: THREE.Group;
  hpBg: THREE.Mesh;
  hpFill: THREE.Mesh;
  tintedMaterials: TintedShaderRef[];
  outlineMaterials: THREE.ShaderMaterial[];
  clampedRootBones: ClampedRootBone[];
  lastTintMode: 0 | 1 | 2;
  lastOpacity: number;
  lastDissolveGlow: number;
  dissolveBurstFired: boolean;
  lastHpRatio: number;
  settledDead: boolean;
  mixer: THREE.AnimationMixer | null;
  actions: Map<string, THREE.AnimationAction>;
  clipNames: string[];
  activeClip: string;
  activeActionSeq: number;
  collisionBones: Array<{ bone: THREE.Object3D; tag: string; radius: number }>;
  attackBones: Array<{ bone: THREE.Object3D; tag: string; radius: number }>;
  attackLineBones: Array<{
    startBone: THREE.Object3D;
    endBone: THREE.Object3D;
    tag: string;
    radius: number;
  }>;
  boneOverrideBuf: LiveMobBoneOverrides;
}

export interface MountedMobRigDiagnostics {
  uid: number;
  visible: boolean;
  settledDead: boolean;
  opacity: number;
  dissolveGlow: number;
  shadowVisible: boolean;
  shadowScale: number;
  activeClip: string;
  rootBoneMaxDeltaXZ: number;
}

export interface DungeonMobRendererPerfStats {
  mountedMobCount: number;
  cachedPrototypeCount: number;
  cachedGlbCount: number;
  pointLightCount: number;
  activeProjectileMeshes: number;
  activeDropMeshes: number;
}

export class DungeonMobVisualManager {
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();
  private readonly fxGroup = new THREE.Group();
  private readonly debugGroup = new THREE.Group();
  private readonly shaderGlobals: ElswordShaderGlobals;
  private readonly maxAnisotropy: number;
  private readonly worldScale: number;
  private readonly assetBase: string;
  private readonly loader = new GLTFLoader();

  private readonly glbCache = new Map<string, ArrayBuffer>();
  private readonly glbInFlight = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly maxCachedGlbs = 64;

  private readonly prototypeCache = new Map<string, ParsedMobPrototype>();
  private readonly prototypeInFlight = new Map<string, Promise<ParsedMobPrototype | null>>();
  private readonly maxCachedPrototypes = 36;

  private readonly mounted = new Map<number, MountedMobRig>();
  private readonly projMeshes = new Map<number, THREE.Mesh>();
  private readonly dropMeshes = new Map<number, THREE.Mesh>();
  private readonly curtainMeshes: THREE.Mesh[] = [];
  private lastCurtainKey = "";
  private exitPortalMesh: THREE.Group | null = null;

  // Shared static GPU resources (allocated once, shared by ALL mobs/drops/projectiles!)
  private readonly sharedHpBgGeo = new THREE.PlaneGeometry(1.15, 0.11);
  private readonly sharedHpFillGeo = new THREE.PlaneGeometry(1.11, 0.075);
  private readonly sharedHpBgMat = new THREE.MeshBasicMaterial({
    color: 0x090d16,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
  });
  private readonly sharedHpFillNormalMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    side: THREE.DoubleSide,
  });
  private readonly sharedHpFillSubBossMat = new THREE.MeshBasicMaterial({
    color: 0xc084fc,
    side: THREE.DoubleSide,
  });
  private readonly sharedHpFillBossMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    side: THREE.DoubleSide,
  });
  private readonly sharedDropGeo = new THREE.OctahedronGeometry(0.24, 0);
  private readonly sharedDropMats: Record<DungeonFloorDrop["kind"], THREE.MeshBasicMaterial> = {
    ed: new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
    hp_orb: new THREE.MeshBasicMaterial({ color: 0xef4444 }),
    mp_orb: new THREE.MeshBasicMaterial({ color: 0x3b82f6 }),
    item: new THREE.MeshBasicMaterial({ color: 0xa855f7 }),
  };
  private readonly sharedProjGeo = new THREE.SphereGeometry(1, 10, 10);
  private readonly sharedProjMats = new Map<number, THREE.MeshBasicMaterial>();
  private readonly sharedCurtainGeo = new THREE.PlaneGeometry(0.45, 5.0);
  private readonly sharedCurtainMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private sharedShadowGeo: THREE.BufferGeometry | null = null;
  private sharedShadowMat: THREE.Material | null = null;

  // Zero-allocation reusable bone hitbox map returned each frame
  private readonly boneOverridesOut = new Map<number, LiveMobBoneOverrides>();

  private loadSeq = 0;
  private hitboxDebugVisible = false;
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    shaderGlobals: ElswordShaderGlobals,
    maxAnisotropy = 4,
    worldScale = 0.01,
    assetBase = "/staging/assets"
  ) {
    this.scene = scene;
    this.shaderGlobals = shaderGlobals;
    this.maxAnisotropy = maxAnisotropy;
    this.worldScale = worldScale;
    this.assetBase = assetBase.replace(/\/+$/, "");

    this.root.name = "DungeonMobGroup";
    this.fxGroup.name = "DungeonStageFxGroup";
    this.debugGroup.name = "DungeonHitboxDebugGroup";
    this.debugGroup.visible = false;

    this.scene.add(this.root);
    this.scene.add(this.fxGroup);
    this.scene.add(this.debugGroup);
  }

  public getPerformanceStats(): DungeonMobRendererPerfStats {
    let pointLightCount = 0;
    this.root.traverse((o) => {
      if ((o as THREE.PointLight).isPointLight) pointLightCount += 1;
    });
    return {
      mountedMobCount: this.mounted.size,
      cachedPrototypeCount: this.prototypeCache.size,
      cachedGlbCount: this.glbCache.size,
      pointLightCount,
      activeProjectileMeshes: this.projMeshes.size,
      activeDropMeshes: this.dropMeshes.size,
    };
  }

  /** Test/QA helper to inspect live rig dissolve opacity & Bip01 root-motion lock invariants. */
  public getMountedRigDiagnostics(uid: number): MountedMobRigDiagnostics | null {
    const rig = this.mounted.get(uid);
    if (!rig) return null;
    let maxDeltaXZ = 0;
    for (const rb of rig.clampedRootBones) {
      const d = Math.hypot(rb.bone.position.x - rb.restX, rb.bone.position.z - rb.restZ);
      if (d > maxDeltaXZ) maxDeltaXZ = d;
    }
    return {
      uid: rig.uid,
      visible: rig.wrapper.visible,
      settledDead: rig.settledDead,
      opacity: rig.lastOpacity,
      dissolveGlow: rig.lastDissolveGlow,
      shadowVisible: rig.shadow.visible,
      shadowScale: rig.shadow.scale.x,
      activeClip: rig.activeClip,
      rootBoneMaxDeltaXZ: maxDeltaXZ,
    };
  }

  /** Registers an in-memory prototype (used by automated Three.js unit tests without HTTP fetch). */
  public registerPrototypeForTests(
    glbPath: string,
    scene: THREE.Object3D,
    animations: THREE.AnimationClip[]
  ): void {
    this.putPrototypeCache(glbPath, { glbPath, scene, animations });
  }

  public setHitboxDebugVisible(visible: boolean): void {
    this.hitboxDebugVisible = visible;
    this.debugGroup.visible = visible;
    if (!visible) this.clearDebugMeshes();
  }

  public isHitboxDebugVisible(): boolean {
    return this.hitboxDebugVisible;
  }

  private createSharedContactShadow(): THREE.Mesh {
    if (!this.sharedShadowGeo || !this.sharedShadowMat) {
      const proto = createContactShadowMesh();
      this.sharedShadowGeo = proto.geometry;
      this.sharedShadowMat = proto.material as THREE.Material;
      return proto;
    }
    const mesh = new THREE.Mesh(this.sharedShadowGeo, this.sharedShadowMat);
    mesh.rotation.x = -Math.PI * 0.5;
    mesh.renderOrder = -2;
    return mesh;
  }

  private getProjMaterial(colorHex: number): THREE.MeshBasicMaterial {
    let mat = this.sharedProjMats.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.88,
      });
      this.sharedProjMats.set(colorHex, mat);
    }
    return mat;
  }

  private putGlbCache(path: string, buf: ArrayBuffer): void {
    if (this.glbCache.has(path)) this.glbCache.delete(path);
    this.glbCache.set(path, buf);
    while (this.glbCache.size > this.maxCachedGlbs) {
      const oldest = this.glbCache.keys().next().value;
      if (!oldest) break;
      this.glbCache.delete(oldest);
    }
  }

  private putPrototypeCache(path: string, proto: ParsedMobPrototype): void {
    if (this.prototypeCache.has(path)) this.prototypeCache.delete(path);
    this.prototypeCache.set(path, proto);
    while (this.prototypeCache.size > this.maxCachedPrototypes) {
      const oldestKey = this.prototypeCache.keys().next().value;
      if (!oldestKey) break;
      let inUse = false;
      for (const m of this.mounted.values()) {
        if (m.glbPath === oldestKey) {
          inUse = true;
          break;
        }
      }
      if (inUse) break;
      const evicted = this.prototypeCache.get(oldestKey);
      this.prototypeCache.delete(oldestKey);
      if (evicted) disposeShadedObjectTree(evicted.scene);
    }
  }

  private async fetchGlb(glbPath: string): Promise<ArrayBuffer | null> {
    const cached = this.glbCache.get(glbPath);
    if (cached) {
      this.glbCache.delete(glbPath);
      this.glbCache.set(glbPath, cached);
      return cached;
    }
    let pending = this.glbInFlight.get(glbPath);
    if (!pending) {
      pending = (async () => {
        try {
          const resp = await fetch(`${this.assetBase}/${glbPath}`);
          if (!resp.ok) return null;
          const buf = await resp.arrayBuffer();
          this.putGlbCache(glbPath, buf);
          return buf;
        } catch {
          return null;
        } finally {
          this.glbInFlight.delete(glbPath);
        }
      })();
      this.glbInFlight.set(glbPath, pending);
    }
    return pending;
  }

  /**
   * Parses a mob GLB **once** into a pristine, JSON-safe raw prototype so `SkeletonUtils.clone()`
   * runs in <1 ms and shares all GPU BufferGeometries & decoded Textures across every instance!
   */
  private async ensureMobPrototype(glbPath: string): Promise<ParsedMobPrototype | null> {
    const cached = this.prototypeCache.get(glbPath);
    if (cached) {
      this.prototypeCache.delete(glbPath);
      this.prototypeCache.set(glbPath, cached);
      return cached;
    }
    let pending = this.prototypeInFlight.get(glbPath);
    if (!pending) {
      pending = (async () => {
        try {
          const buf = await this.fetchGlb(glbPath);
          if (!buf) return null;
          const gltf = await this.loader.parseAsync(buf.slice(0), "");
          gltf.scene.traverse((obj) => {
            if ((obj as THREE.SkinnedMesh).isSkinnedMesh || (obj as THREE.Mesh).isMesh) {
              obj.frustumCulled = false;
            }
          });
          const proto: ParsedMobPrototype = {
            glbPath,
            scene: gltf.scene,
            animations: gltf.animations,
          };
          this.putPrototypeCache(glbPath, proto);
          return proto;
        } catch (err) {
          console.error(`[DUNGEON] Failed to parse mob prototype '${glbPath}':`, err);
          return null;
        } finally {
          this.prototypeInFlight.delete(glbPath);
        }
      })();
      this.prototypeInFlight.set(glbPath, pending);
    }
    return pending;
  }

  /** Pre-warms raw GLB bytes (or parsed prototypes when `prewarmPrototypes` is true) in parallel. */
  public async prefetchMobGlbs(
    glbPaths: readonly string[],
    prewarmPrototypes = false
  ): Promise<void> {
    const unique = Array.from(new Set(glbPaths.filter(Boolean)));
    if (unique.length === 0) return;
    if (prewarmPrototypes) {
      await Promise.all(unique.map((gp) => this.ensureMobPrototype(gp)));
    } else {
      await Promise.all(unique.map((gp) => this.fetchGlb(gp)));
    }
  }

  private disposeMountedRig(rig: MountedMobRig): void {
    if (rig.mixer) {
      rig.mixer.stopAllAction();
      rig.mixer.uncacheRoot(rig.mixer.getRoot());
      rig.mixer = null;
    }
    // Dispose ONLY per-instance ShaderMaterials & depth materials created by applyElswordCharacterShader
    // while keeping shared prototype BufferGeometries, decoded Textures, and static HUD pools intact!
    rig.model.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.userData?.elswordShaded || m.userData?.isElswordOutline) {
        if (Array.isArray(m.material)) {
          for (const mat of m.material) mat.dispose();
        } else if (m.material) {
          m.material.dispose();
        }
        if (m.customDepthMaterial) {
          m.customDepthMaterial.dispose();
        }
      }
    });
    this.root.remove(rig.wrapper);
    this.root.remove(rig.shadow);
    this.boneOverridesOut.delete(rig.uid);
  }

  private clearDebugMeshes(): void {
    while (this.debugGroup.children.length > 0) {
      const ch = this.debugGroup.children[0] as THREE.Mesh | THREE.LineSegments;
      this.debugGroup.remove(ch);
      ch.geometry?.dispose();
      const mat = ch.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    }
  }

  public clearAll(): void {
    this.loadSeq += 1;
    for (const rig of this.mounted.values()) {
      this.disposeMountedRig(rig);
    }
    this.mounted.clear();
    this.boneOverridesOut.clear();

    for (const pm of this.projMeshes.values()) {
      this.fxGroup.remove(pm);
    }
    this.projMeshes.clear();

    for (const dm of this.dropMeshes.values()) {
      this.fxGroup.remove(dm);
    }
    this.dropMeshes.clear();

    for (const cm of this.curtainMeshes) {
      this.fxGroup.remove(cm);
    }
    this.curtainMeshes.length = 0;
    this.lastCurtainKey = "";

    if (this.exitPortalMesh) {
      this.fxGroup.remove(this.exitPortalMesh);
      this.exitPortalMesh.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mat = m.material;
        if (Array.isArray(mat)) mat.forEach((mm) => mm.dispose());
        else mat?.dispose();
      });
      this.exitPortalMesh = null;
    }
    this.clearDebugMeshes();
  }

  /**
   * Spawns 3D rigs for all mobs in the current sub-stage:
   *   1. Parses unique mob prototypes in parallel ONCE per `glbPath`.
   *   2. Instantiates each mob via `SkeletonUtils.clone()` with shared static HUD/shadow pools
   *      and ZERO dynamic `THREE.PointLight`s!
   */
  public async syncSubStageMobs(
    poses: readonly LiveDungeonMobPose[],
    templates: Record<string, DungeonMobTemplate>
  ): Promise<void> {
    const seq = ++this.loadSeq;
    const wantedUids = new Set(poses.map((p) => p.uid));

    for (const [uid, rig] of Array.from(this.mounted.entries())) {
      if (!wantedUids.has(uid)) {
        this.disposeMountedRig(rig);
        this.mounted.delete(uid);
      }
    }

    const toSpawn = poses.filter((p) => !this.mounted.has(p.uid));
    if (toSpawn.length === 0) return;

    const uniquePaths = Array.from(new Set(toSpawn.map((p) => p.glbPath).filter(Boolean)));
    await Promise.all(uniquePaths.map((gp) => this.ensureMobPrototype(gp)));
    if (seq !== this.loadSeq) return;

    for (const pose of toSpawn) {
      if (seq !== this.loadSeq) return;
      const proto = pose.glbPath ? this.prototypeCache.get(pose.glbPath) : null;
      if (!proto) continue;

      const tpl = templates[String(pose.npcId)];
      const wrapper = new THREE.Group();
      wrapper.name = `DungeonMob_${pose.uid}_${pose.npcId}`;

      const clonedModel = SkeletonUtils.clone(proto.scene);
      const clonedMeshes: Array<THREE.Mesh | THREE.SkinnedMesh> = [];
      clonedModel.traverse((obj) => {
        if ((obj as THREE.SkinnedMesh).isSkinnedMesh || (obj as THREE.Mesh).isMesh) {
          obj.frustumCulled = false;
          clonedMeshes.push(obj as THREE.Mesh | THREE.SkinnedMesh);
        }
      });

      const tintedMaterials: TintedShaderRef[] = [];
      const outlineMaterials: THREE.ShaderMaterial[] = [];
      const isHeavyElite = pose.isBoss || pose.isSubBoss;
      // Bosses & Mini-Bosses keep full ink outlines & real-time directional shadows; regular trash mobs
      // render crisp cel shading without doubled outline SkinnedMeshes (halves GPU bone-skinning draw calls!).
      for (const m of clonedMeshes) {
        const mat = Array.isArray(m.material) ? m.material[0] : m.material;
        const outlineObj = applyElswordCharacterShader(
          m,
          this.shaderGlobals,
          `${m.name} ${mat?.name ?? ""}`,
          this.maxAnisotropy,
          { castShadow: isHeavyElite, enableOutline: isHeavyElite }
        );
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const sm of mats) {
          const sh = sm as THREE.ShaderMaterial;
          const uCol = sh?.uniforms?.uBaseColor?.value as THREE.Color | undefined;
          if (uCol) {
            tintedMaterials.push({
              mat: sh,
              origR: uCol.r,
              origG: uCol.g,
              origB: uCol.b,
              origTransparent: Boolean(sh.transparent),
              origDepthWrite: Boolean(sh.depthWrite),
            });
          }
        }
        if (outlineObj) {
          const omats = Array.isArray(outlineObj.material)
            ? outlineObj.material
            : [outlineObj.material];
          for (const om of omats) {
            if ((om as THREE.ShaderMaterial)?.uniforms?.uOpacity) {
              outlineMaterials.push(om as THREE.ShaderMaterial);
            }
          }
        }
      }

      // Locate Bip01 / Bip01_Root / Bip01_Footsteps so KAC root-motion jumps in Damage*/Dying clips
      // NEVER visually teleport mobs 1–22 meters away from their authoritative 2.5D rail position!
      const clampedRootBones: ClampedRootBone[] = [];
      clonedModel.traverse((obj) => {
        const low = obj.name.toLowerCase();
        if (low === "bip01" || low === "bip01_root" || low === "bone_root") {
          clampedRootBones.push({
            bone: obj,
            restX: obj.position.x,
            restY: obj.position.y,
            restZ: obj.position.z,
            maxXZ: 14,
            minYOffset: -68,
            maxYOffset: 95,
          });
        } else if (low.startsWith("bip01_footsteps")) {
          clampedRootBones.push({
            bone: obj,
            restX: obj.position.x,
            restY: obj.position.y,
            restZ: obj.position.z,
            maxXZ: 18,
            minYOffset: -55,
            maxYOffset: 75,
          });
        }
      });

      const scale = Math.max(0.4, pose.unitScale || 1.0);
      clonedModel.scale.setScalar(scale);
      wrapper.add(clonedModel);

      // Shared-geometry overhead HP bar group (single quaternion billboard copy per frame!)
      const hpGroup = new THREE.Group();
      const barY = Math.max(1.5, pose.unitHeight * this.worldScale * scale + 0.35);
      hpGroup.position.set(0, barY, 0);
      const hpBg = new THREE.Mesh(this.sharedHpBgGeo, this.sharedHpBgMat);
      const hpFillMat = pose.isBoss
        ? this.sharedHpFillBossMat
        : pose.isSubBoss
          ? this.sharedHpFillSubBossMat
          : this.sharedHpFillNormalMat;
      const hpFill = new THREE.Mesh(this.sharedHpFillGeo, hpFillMat);
      hpFill.position.set(0, 0, 0.005);
      hpGroup.add(hpBg, hpFill);
      hpGroup.visible = pose.showGage && !pose.isBoss;
      wrapper.add(hpGroup);

      const shadowBaseScale = Math.max(0.72, Math.min(2.6, pose.unitWidth * this.worldScale * scale * 1.15));
      const shadow = this.createSharedContactShadow();
      shadow.scale.setScalar(shadowBaseScale);
      this.root.add(shadow);
      this.root.add(wrapper);

      // Bind live KSM hitbox & hurtbox bones + pre-allocate reusable zero-GC output buffers!
      const collisionBones: MountedMobRig["collisionBones"] = [];
      const attackBones: MountedMobRig["attackBones"] = [];
      const attackLineBones: MountedMobRig["attackLineBones"] = [];

      if (tpl) {
        for (const cs of tpl.hitboxes.collision_spheres) {
          const b = clonedModel.getObjectByName(cs.bone);
          if (b) collisionBones.push({ bone: b, tag: cs.tag, radius: cs.radius * scale });
        }
        for (const as of tpl.hitboxes.attack_spheres) {
          const b = clonedModel.getObjectByName(as.bone);
          if (b) attackBones.push({ bone: b, tag: as.tag, radius: as.radius * scale });
        }
        for (const al of tpl.hitboxes.attack_lines) {
          const sb = clonedModel.getObjectByName(al.start_bone);
          const eb = clonedModel.getObjectByName(al.end_bone);
          if (sb && eb) {
            attackLineBones.push({
              startBone: sb,
              endBone: eb,
              tag: al.tag,
              radius: al.radius * scale,
            });
          }
        }
      }

      const boneOverrideBuf: LiveMobBoneOverrides = {
        collisionSpheres: collisionBones.map((cb) => ({
          tag: cb.tag,
          center: [0, 0, 0] as [number, number, number],
          radius: cb.radius,
        })),
        attackSpheres: attackBones.map((ab) => ({
          tag: ab.tag,
          center: [0, 0, 0] as [number, number, number],
          radius: ab.radius,
        })),
        attackLines: attackLineBones.map((al) => ({
          tag: al.tag,
          start: [0, 0, 0] as [number, number, number],
          end: [0, 0, 0] as [number, number, number],
          radius: al.radius,
        })),
      };

      const mixer = proto.animations.length > 0 ? new THREE.AnimationMixer(clonedModel) : null;
      const actions = new Map<string, THREE.AnimationAction>();
      const clipNames: string[] = [];
      if (mixer) {
        for (const clip of proto.animations) {
          actions.set(clip.name, mixer.clipAction(clip));
          clipNames.push(clip.name);
        }
      }

      const rig: MountedMobRig = {
        uid: pose.uid,
        npcId: pose.npcId,
        glbPath: pose.glbPath,
        wrapper,
        model: clonedModel,
        baseScale: scale,
        shadow,
        shadowBaseScale,
        hpGroup,
        hpBg,
        hpFill,
        tintedMaterials,
        outlineMaterials,
        clampedRootBones,
        lastTintMode: 0,
        lastOpacity: 1.0,
        lastDissolveGlow: 0.0,
        dissolveBurstFired: false,
        lastHpRatio: -1,
        settledDead: false,
        mixer,
        actions,
        clipNames,
        activeClip: "",
        activeActionSeq: -1,
        collisionBones,
        attackBones,
        attackLineBones,
        boneOverrideBuf,
      };
      this.mounted.set(pose.uid, rig);
      this.applyRigPose(rig, pose, 0.016);
      // Initial world matrix sync once on mount so Frame-0 bone hitboxes are immediately valid
      rig.wrapper.updateMatrixWorld(true);
    }
  }

  /**
   * Zero-allocation live KSM bone hitbox sampler: mutates pre-allocated `[x, y, z]` buffers
   * in-place and skips dead/hidden rigs (0 heap allocations per frame!).
   */
  public sampleLiveMobBoneHitboxes(): Map<number, LiveMobBoneOverrides> {
    this.boneOverridesOut.clear();
    const invScale = 1 / this.worldScale;
    for (const [uid, rig] of this.mounted) {
      if (!rig.wrapper.visible || rig.settledDead) continue;
      const cLen = rig.collisionBones.length;
      const aLen = rig.attackBones.length;
      const lLen = rig.attackLineBones.length;
      if (cLen === 0 && aLen === 0 && lLen === 0) continue;

      const buf = rig.boneOverrideBuf;
      const cOut = buf.collisionSpheres!;
      for (let i = 0; i < cLen; i++) {
        rig.collisionBones[i].bone.getWorldPosition(this.tmpVecA);
        const dst = cOut[i].center;
        dst[0] = this.tmpVecA.x * invScale;
        dst[1] = this.tmpVecA.y * invScale;
        dst[2] = -this.tmpVecA.z * invScale;
      }
      const aOut = buf.attackSpheres!;
      for (let i = 0; i < aLen; i++) {
        rig.attackBones[i].bone.getWorldPosition(this.tmpVecA);
        const dst = aOut[i].center;
        dst[0] = this.tmpVecA.x * invScale;
        dst[1] = this.tmpVecA.y * invScale;
        dst[2] = -this.tmpVecA.z * invScale;
      }
      const lOut = buf.attackLines!;
      for (let i = 0; i < lLen; i++) {
        const al = rig.attackLineBones[i];
        al.startBone.getWorldPosition(this.tmpVecA);
        al.endBone.getWorldPosition(this.tmpVecB);
        const sDst = lOut[i].start;
        sDst[0] = this.tmpVecA.x * invScale;
        sDst[1] = this.tmpVecA.y * invScale;
        sDst[2] = -this.tmpVecA.z * invScale;
        const eDst = lOut[i].end;
        eDst[0] = this.tmpVecB.x * invScale;
        eDst[1] = this.tmpVecB.y * invScale;
        eDst[2] = -this.tmpVecB.z * invScale;
      }
      this.boneOverridesOut.set(uid, buf);
    }
    return this.boneOverridesOut;
  }

  private playRigClip(
    rig: MountedMobRig,
    clipName: string,
    loop: boolean,
    forceRestart: boolean
  ): void {
    if (!rig.mixer || rig.actions.size === 0) return;
    let resolved = rig.actions.has(clipName) ? clipName : "";
    if (!resolved) {
      const low = clipName.toLowerCase();
      resolved =
        rig.clipNames.find((c) => c.toLowerCase() === low) ??
        rig.clipNames.find((c) => c.toLowerCase().startsWith("wait")) ??
        rig.clipNames[0] ??
        "";
    }
    if (!resolved) return;
    if (!forceRestart && rig.activeClip === resolved) return;
    const next = rig.actions.get(resolved);
    if (!next) return;
    // Non-looping combat/hitstun/death clips snap immediately with ZERO fading-out `Wait` fight!
    if (!loop) {
      for (const act of rig.actions.values()) {
        if (act !== next && act.isRunning()) act.stop();
      }
      next.reset();
      next.enabled = true;
      next.setEffectiveWeight(1.0);
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
      next.play();
      rig.activeClip = resolved;
      return;
    }
    const prev = rig.actions.get(rig.activeClip);
    for (const act of rig.actions.values()) {
      if (act !== next && act !== prev && act.isRunning()) act.stop();
    }
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1.0);
    next.setLoop(THREE.LoopRepeat, Infinity);
    next.clampWhenFinished = false;
    if (prev && prev !== next) {
      prev.fadeOut(0.08);
      next.fadeIn(0.08).play();
    } else {
      next.play();
    }
    rig.activeClip = resolved;
  }

  private clampRigRootMotion(rig: MountedMobRig): void {
    const bones = rig.clampedRootBones;
    for (let i = 0; i < bones.length; i++) {
      const rb = bones[i];
      const pos = rb.bone.position;
      const dx = pos.x - rb.restX;
      const dz = pos.z - rb.restZ;
      const xz = Math.hypot(dx, dz);
      if (xz > rb.maxXZ) {
        const k = rb.maxXZ / xz;
        pos.x = rb.restX + dx * k;
        pos.z = rb.restZ + dz * k;
      }
      const dy = pos.y - rb.restY;
      if (dy < rb.minYOffset) pos.y = rb.restY + rb.minYOffset;
      else if (dy > rb.maxYOffset) pos.y = rb.restY + rb.maxYOffset;
    }
  }

  private applyRigDissolve(rig: MountedMobRig, opacity: number, dissolveGlow: number): void {
    if (
      Math.abs(opacity - rig.lastOpacity) < 0.004 &&
      Math.abs(dissolveGlow - rig.lastDissolveGlow) < 0.004
    ) {
      return;
    }
    rig.lastOpacity = opacity;
    rig.lastDissolveGlow = dissolveGlow;
    const isFading = opacity < 0.995;

    for (let i = 0; i < rig.tintedMaterials.length; i++) {
      const ref = rig.tintedMaterials[i];
      const uOp = ref.mat.uniforms.uOpacity;
      if (uOp) uOp.value = opacity;
      const uGl = ref.mat.uniforms.uDissolveGlow;
      if (uGl) uGl.value = dissolveGlow;
      ref.mat.transparent = isFading ? true : ref.origTransparent;
      ref.mat.depthWrite = isFading ? false : ref.origDepthWrite;
    }
    for (let i = 0; i < rig.outlineMaterials.length; i++) {
      const om = rig.outlineMaterials[i];
      if (om.uniforms.uOpacity) om.uniforms.uOpacity.value = opacity;
      om.transparent = isFading;
      om.depthWrite = !isFading;
    }
  }

  private applyRigTint(rig: MountedMobRig, mode: 0 | 1 | 2): void {
    if (mode === rig.lastTintMode) return;
    rig.lastTintMode = mode;
    for (let i = 0; i < rig.tintedMaterials.length; i++) {
      const ref = rig.tintedMaterials[i];
      const col = ref.mat.uniforms.uBaseColor.value as THREE.Color;
      if (mode === 1) {
        // High-contrast anime crimson-white hit flash directly in cel shader (0 PointLights!)
        col.setRGB(
          Math.min(2.4, ref.origR * 1.65 + 0.75),
          ref.origG * 0.42 + 0.12,
          ref.origB * 0.42 + 0.12
        );
      } else if (mode === 2) {
        // Warm amber Super Armor glow directly in cel shader
        col.setRGB(
          Math.min(2.1, ref.origR * 1.4 + 0.35),
          Math.min(1.6, ref.origG * 1.1 + 0.15),
          ref.origB * 0.55
        );
      } else {
        col.setRGB(ref.origR, ref.origG, ref.origB);
      }
    }
  }

  private applyRigPose(
    rig: MountedMobRig,
    pose: LiveDungeonMobPose,
    dt: number,
    onMobDissolve?: (posCm: [number, number, number], isBoss: boolean) => void
  ): void {
    if (!pose.alive && pose.animTime >= DEATH_TOTAL_SECS) {
      if (!rig.settledDead) {
        rig.settledDead = true;
        this.applyRigDissolve(rig, 0, 0);
        rig.wrapper.visible = false;
        rig.shadow.visible = false;
        rig.hpGroup.visible = false;
        this.applyRigTint(rig, 0);
      }
      return;
    }
    rig.settledDead = false;

    const wx = pose.pos[0] * this.worldScale;
    const wy = pose.pos[1] * this.worldScale;
    const wz = -pose.pos[2] * this.worldScale;
    const yaw = compute25DCharacterYaw(pose.tangent, pose.isRight);

    const restarted = pose.actionSeq !== rig.activeActionSeq;
    if (restarted || pose.animClip !== rig.activeClip) {
      rig.activeActionSeq = pose.actionSeq;
      this.playRigClip(rig, pose.animClip, pose.animLoop, restarted);
    }
    if (rig.mixer) {
      rig.mixer.update(dt);
      this.clampRigRootMotion(rig);
    }

    // Smooth authentic death collapse + astral spirit dissolve (ZERO abrupt blink-out!)
    let opacity = 1.0;
    let dissolveGlow = 0.0;
    let spiritLiftM = 0;
    if (!pose.alive) {
      if (pose.animTime >= DEATH_HOLD_SECS) {
        const fadeT = Math.max(0, Math.min(1, (pose.animTime - DEATH_HOLD_SECS) / DEATH_DISSOLVE_SECS));
        opacity = Math.max(0, 1 - fadeT * fadeT);
        dissolveGlow = Math.sin(fadeT * Math.PI);
        spiritLiftM = fadeT * 0.14;
        const shrinkY = rig.baseScale * (1 - fadeT * 0.16);
        const shrinkXZ = rig.baseScale * (1 - fadeT * 0.08);
        rig.model.scale.set(shrinkXZ, shrinkY, shrinkXZ);
        if (!rig.dissolveBurstFired) {
          rig.dissolveBurstFired = true;
          onMobDissolve?.([pose.pos[0], pose.pos[1] + 55, pose.pos[2]], pose.isBoss || pose.isSubBoss);
        }
      } else {
        rig.model.scale.setScalar(rig.baseScale);
      }
    } else {
      rig.dissolveBurstFired = false;
      if (Math.abs(rig.model.scale.x - rig.baseScale) > 0.001) {
        rig.model.scale.setScalar(rig.baseScale);
      }
    }
    this.applyRigDissolve(rig, opacity, dissolveGlow);

    rig.wrapper.position.set(wx, wy + spiritLiftM, wz);
    rig.wrapper.rotation.y = yaw;
    rig.wrapper.visible = true;
    // Do NOT force `updateMatrixWorld(true)` per mob here — Three.js's single render pass updates
    // all bone world matrices once cleanly each frame (eliminating 2× bone recursion overhead!).

    const shadowOpacity = pose.alive ? 1.0 : opacity;
    rig.shadow.visible = shadowOpacity > 0.03;
    if (rig.shadow.visible) {
      rig.shadow.position.set(wx, wy + 0.025, wz);
      rig.shadow.scale.setScalar(Math.max(0.05, rig.shadowBaseScale * shadowOpacity));
    }

    const showBar = pose.alive && pose.showGage && !pose.isBoss;
    rig.hpGroup.visible = showBar;
    if (showBar) {
      const hpRatio = Math.max(0, Math.min(1, pose.hp / Math.max(1, pose.maxHp)));
      if (Math.abs(hpRatio - rig.lastHpRatio) > 0.002) {
        rig.lastHpRatio = hpRatio;
        rig.hpFill.visible = hpRatio > 0;
        rig.hpFill.scale.x = Math.max(0.001, hpRatio);
        rig.hpFill.position.x = -0.555 * (1 - hpRatio);
      }
    }

    const tintMode: 0 | 1 | 2 = pose.hitFlashSecs > 0 ? 1 : pose.superArmor ? 2 : 0;
    this.applyRigTint(rig, tintMode);
  }

  public update(opts: {
    mobs: readonly LiveDungeonMobPose[];
    projectiles: readonly DungeonProjectile[];
    drops: readonly DungeonFloorDrop[];
    activeCurtainLines: readonly number[];
    segments: readonly DungeonLineSegment[];
    exitPortalPos: [number, number, number] | null;
    dt: number;
    camera: THREE.Camera;
    onMobDissolve?: (posCm: [number, number, number], isBoss: boolean) => void;
  }): void {
    const { dt, camera } = opts;

    for (let i = 0; i < opts.mobs.length; i++) {
      const pose = opts.mobs[i];
      const rig = this.mounted.get(pose.uid);
      if (!rig) continue;
      this.applyRigPose(rig, pose, dt, opts.onMobDissolve);
      if (rig.hpGroup.visible) {
        rig.hpGroup.quaternion.copy(camera.quaternion);
      }
    }

    if (this.projMeshes.size > 0 || opts.projectiles.length > 0) {
      const liveProjIds = new Set(opts.projectiles.map((p) => p.id));
      for (const [id, mesh] of Array.from(this.projMeshes.entries())) {
        if (!liveProjIds.has(id)) {
          this.fxGroup.remove(mesh);
          this.projMeshes.delete(id);
        }
      }
      for (const p of opts.projectiles) {
        let mesh = this.projMeshes.get(p.id);
        if (!mesh) {
          mesh = new THREE.Mesh(this.sharedProjGeo, this.getProjMaterial(p.colorHex));
          mesh.scale.setScalar(Math.max(0.08, p.radius * this.worldScale));
          this.fxGroup.add(mesh);
          this.projMeshes.set(p.id, mesh);
        }
        mesh.position.set(
          p.pos[0] * this.worldScale,
          p.pos[1] * this.worldScale,
          -p.pos[2] * this.worldScale
        );
      }
    }

    if (this.dropMeshes.size > 0 || opts.drops.length > 0) {
      const liveDropIds = new Set(opts.drops.map((d) => d.id));
      for (const [id, mesh] of Array.from(this.dropMeshes.entries())) {
        if (!liveDropIds.has(id)) {
          this.fxGroup.remove(mesh);
          this.dropMeshes.delete(id);
        }
      }
      for (const d of opts.drops) {
        let mesh = this.dropMeshes.get(d.id);
        if (!mesh) {
          mesh = new THREE.Mesh(this.sharedDropGeo, this.sharedDropMats[d.kind]);
          this.fxGroup.add(mesh);
          this.dropMeshes.set(d.id, mesh);
        }
        mesh.position.set(
          d.pos[0] * this.worldScale,
          d.pos[1] * this.worldScale,
          -d.pos[2] * this.worldScale
        );
        mesh.rotation.y += dt * 3.0;
      }
    }

    const curtainKey = opts.activeCurtainLines.join(",");
    if (curtainKey !== this.lastCurtainKey) {
      this.lastCurtainKey = curtainKey;
      for (const cm of this.curtainMeshes) {
        this.fxGroup.remove(cm);
      }
      this.curtainMeshes.length = 0;
      for (const lineIdx of opts.activeCurtainLines) {
        const seg = opts.segments.find((s) => s.line_num === lineIdx);
        if (!seg) continue;
        const cx = (seg.start[0] + seg.end[0]) * 0.5 * this.worldScale;
        const cy = (seg.start[1] + seg.end[1]) * 0.5 * this.worldScale + 2.4;
        const cz = -((seg.start[2] + seg.end[2]) * 0.5) * this.worldScale;
        const wall = new THREE.Mesh(this.sharedCurtainGeo, this.sharedCurtainMat);
        wall.position.set(cx, cy, cz);
        this.fxGroup.add(wall);
        this.curtainMeshes.push(wall);
      }
    }

    if (opts.exitPortalPos) {
      if (!this.exitPortalMesh) {
        const grp = new THREE.Group();
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(1.15, 0.11, 12, 32),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 })
        );
        const core = new THREE.CircleGeometry(1.05, 24);
        const coreMesh = new THREE.Mesh(
          core,
          new THREE.MeshBasicMaterial({
            color: 0x7dd3fc,
            transparent: true,
            opacity: 0.28,
            side: THREE.DoubleSide,
          })
        );
        grp.add(ring, coreMesh);
        this.fxGroup.add(grp);
        this.exitPortalMesh = grp;
      }
      this.exitPortalMesh.visible = true;
      this.exitPortalMesh.position.set(
        opts.exitPortalPos[0] * this.worldScale,
        opts.exitPortalPos[1] * this.worldScale + 1.35,
        -opts.exitPortalPos[2] * this.worldScale
      );
      this.exitPortalMesh.rotation.z += dt * 1.6;
    } else if (this.exitPortalMesh) {
      this.exitPortalMesh.visible = false;
    }

    if (this.hitboxDebugVisible) {
      this.clearDebugMeshes();
      for (const m of opts.mobs) {
        if (!m.alive) continue;
        for (const hs of m.hurtSpheres) {
          const sp = new THREE.Mesh(
            new THREE.SphereGeometry(hs.radius * this.worldScale, 10, 8),
            new THREE.MeshBasicMaterial({ color: 0x22d3ee, wireframe: true })
          );
          sp.position.set(
            hs.center[0] * this.worldScale,
            hs.center[1] * this.worldScale,
            -hs.center[2] * this.worldScale
          );
          this.debugGroup.add(sp);
        }
        for (const as of m.activeAttackSpheres) {
          const sp = new THREE.Mesh(
            new THREE.SphereGeometry(as.radius * this.worldScale, 10, 8),
            new THREE.MeshBasicMaterial({ color: 0xf43f5e, wireframe: true })
          );
          sp.position.set(
            as.center[0] * this.worldScale,
            as.center[1] * this.worldScale,
            -as.center[2] * this.worldScale
          );
          this.debugGroup.add(sp);
        }
      }
    }
  }
}

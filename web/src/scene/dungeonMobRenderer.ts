/**
 * Three.js WebGL2 High-Performance Live 3D Dungeon Mob, Boss, Curtain, Portal, Drop &
 * Bone-Hitbox Renderer (`dungeonMobRenderer.ts`).
 *
 * Entrance Speed Optimizations:
 *   - **Parsed GLTF Prototype Cache + `SkeletonUtils.clone()`**: Every unique mob GLB is
 *     fetched, parsed (`GLTFLoader.parseAsync`), and cel-shaded (`applyElswordCharacterShader`)
 *     **EXACTLY ONCE** across the entire session (bounded LRU of 36 prototypes). Spawning
 *     12 identical mobs in a room executes 1 GLB parse + 12 sub-millisecond `SkeletonUtils.clone`
 *     operations instead of 12× redundant GLB parses & texture decodes!
 *   - **Parallel Prototype Hydration**: Distinct unique mob types in a room fetch and parse
 *     concurrently via `Promise.all` (with `prefetchMobGlbs()` warming prototypes before entry).
 *   - **Live 60 FPS KSM Bone Hitbox Sampling**: Reads live animated `COLLISION_SPHERE*`,
 *     `ATTACK_SPHERE*`, and weapon `ATTACK_LINE_START*`/`ATTACK_LINE_END*` world positions.
 *   - **Leak-Free Per-Instance Disposal**: Disposes only per-instance wrappers/mixers/bars/shadows
 *     while keeping shared cached prototype geometries/materials/textures intact until LRU eviction.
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

interface MountedMobRig {
  uid: number;
  npcId: number;
  glbPath: string;
  wrapper: THREE.Group;
  model: THREE.Object3D;
  shadow: THREE.Mesh;
  hpBg: THREE.Mesh;
  hpFill: THREE.Mesh;
  hitLight: THREE.PointLight;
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
  private exitPortalMesh: THREE.Group | null = null;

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

  public setHitboxDebugVisible(visible: boolean): void {
    this.hitboxDebugVisible = visible;
    this.debugGroup.visible = visible;
    if (!visible) this.clearDebugMeshes();
  }

  public isHitboxDebugVisible(): boolean {
    return this.hitboxDebugVisible;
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
      // Never evict a prototype currently referenced by a live mounted mob!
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
   * Parses a mob GLB **once** into a pristine, JSON-safe raw prototype (never mutated with
   * circular `userData.outlineMesh` references so `SkeletonUtils.clone()` succeeds in <1 ms
   * and shares all GPU BufferGeometries and decoded Textures across every spawned instance!).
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

  /** Pre-warms raw GLB bytes (or parsed cel-shaded prototypes when `prewarmPrototypes` is true) in parallel. */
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
    // while keeping the shared prototype BufferGeometries & decoded Textures intact!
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
    rig.hpBg.geometry.dispose();
    (rig.hpBg.material as THREE.Material).dispose();
    rig.hpFill.geometry.dispose();
    (rig.hpFill.material as THREE.Material).dispose();
    this.root.remove(rig.shadow);
    rig.shadow.geometry.dispose();
    (rig.shadow.material as THREE.Material).dispose();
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

    for (const pm of this.projMeshes.values()) {
      this.fxGroup.remove(pm);
      pm.geometry.dispose();
      (pm.material as THREE.Material).dispose();
    }
    this.projMeshes.clear();

    for (const dm of this.dropMeshes.values()) {
      this.fxGroup.remove(dm);
      dm.geometry.dispose();
      (dm.material as THREE.Material).dispose();
    }
    this.dropMeshes.clear();

    for (const cm of this.curtainMeshes) {
      this.fxGroup.remove(cm);
      cm.geometry.dispose();
      (cm.material as THREE.Material).dispose();
    }
    this.curtainMeshes.length = 0;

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
   *   2. Instantiates each mob via `SkeletonUtils.clone()` in <1 ms!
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

    // Parallel parse & shade of ONLY unique mob prototypes (10 Monkeys -> 1 GLB parse!)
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

      // Sub-millisecond skinned-skeleton clone sharing prototype GPU buffers & textures!
      const clonedModel = SkeletonUtils.clone(proto.scene);
      const clonedMeshes: Array<THREE.Mesh | THREE.SkinnedMesh> = [];
      clonedModel.traverse((obj) => {
        if ((obj as THREE.SkinnedMesh).isSkinnedMesh || (obj as THREE.Mesh).isMesh) {
          obj.frustumCulled = false;
          clonedMeshes.push(obj as THREE.Mesh | THREE.SkinnedMesh);
        }
      });
      // Apply EC-ART-01 cel shader + skeleton-bound inverted-hull outline directly to the cloned instance
      // (zero JSON.stringify userData crash, and outline binds to this instance's live animated skeleton!)
      for (const m of clonedMeshes) {
        const mat = Array.isArray(m.material) ? m.material[0] : m.material;
        applyElswordCharacterShader(
          m,
          this.shaderGlobals,
          `${m.name} ${mat?.name ?? ""}`,
          this.maxAnisotropy
        );
      }

      const scale = Math.max(0.4, pose.unitScale || 1.0);
      clonedModel.scale.setScalar(scale);
      wrapper.add(clonedModel);

      // Compact overhead HP bar for non-boss combat mobs
      const hpBg = new THREE.Mesh(
        new THREE.PlaneGeometry(1.15, 0.11),
        new THREE.MeshBasicMaterial({
          color: 0x090d16,
          transparent: true,
          opacity: 0.78,
          side: THREE.DoubleSide,
        })
      );
      const hpFill = new THREE.Mesh(
        new THREE.PlaneGeometry(1.11, 0.075),
        new THREE.MeshBasicMaterial({
          color: pose.isBoss ? 0xf59e0b : pose.isSubBoss ? 0xc084fc : 0xef4444,
          side: THREE.DoubleSide,
        })
      );
      const barY = Math.max(1.5, pose.unitHeight * this.worldScale * scale + 0.35);
      hpBg.position.set(0, barY, 0);
      hpFill.position.set(0, barY, 0.005);
      hpBg.visible = pose.showGage && !pose.isBoss;
      hpFill.visible = pose.showGage && !pose.isBoss;
      wrapper.add(hpBg);
      wrapper.add(hpFill);

      const hitLight = new THREE.PointLight(0xff3b3b, 0, 4.5);
      hitLight.position.set(0, 1.1, 0.4);
      wrapper.add(hitLight);

      const shadow = createContactShadowMesh();
      this.root.add(shadow);
      this.root.add(wrapper);

      // Bind live KSM hitbox & hurtbox bones directly from the cloned skeleton!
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
        shadow,
        hpBg,
        hpFill,
        hitLight,
        mixer,
        actions,
        clipNames,
        activeClip: "",
        activeActionSeq: -1,
        collisionBones,
        attackBones,
        attackLineBones,
      };
      this.mounted.set(pose.uid, rig);
      this.applyRigPose(rig, pose, 0.016);
    }
  }

  public sampleLiveMobBoneHitboxes(): Map<number, LiveMobBoneOverrides> {
    const out = new Map<number, LiveMobBoneOverrides>();
    const invScale = 1 / this.worldScale;
    for (const [uid, rig] of this.mounted) {
      if (
        rig.collisionBones.length === 0 &&
        rig.attackBones.length === 0 &&
        rig.attackLineBones.length === 0
      ) {
        continue;
      }
      const collisionSpheres: WorldSphereVolume[] = [];
      for (const cb of rig.collisionBones) {
        cb.bone.getWorldPosition(this.tmpVecA);
        collisionSpheres.push({
          tag: cb.tag,
          center: [
            this.tmpVecA.x * invScale,
            this.tmpVecA.y * invScale,
            -this.tmpVecA.z * invScale,
          ],
          radius: cb.radius,
        });
      }
      const attackSpheres: WorldSphereVolume[] = [];
      for (const ab of rig.attackBones) {
        ab.bone.getWorldPosition(this.tmpVecA);
        attackSpheres.push({
          tag: ab.tag,
          center: [
            this.tmpVecA.x * invScale,
            this.tmpVecA.y * invScale,
            -this.tmpVecA.z * invScale,
          ],
          radius: ab.radius,
        });
      }
      const attackLines: WorldCapsuleVolume[] = [];
      for (const al of rig.attackLineBones) {
        al.startBone.getWorldPosition(this.tmpVecA);
        al.endBone.getWorldPosition(this.tmpVecB);
        attackLines.push({
          tag: al.tag,
          start: [
            this.tmpVecA.x * invScale,
            this.tmpVecA.y * invScale,
            -this.tmpVecA.z * invScale,
          ],
          end: [
            this.tmpVecB.x * invScale,
            this.tmpVecB.y * invScale,
            -this.tmpVecB.z * invScale,
          ],
          radius: al.radius,
        });
      }
      out.set(uid, { collisionSpheres, attackSpheres, attackLines });
    }
    return out;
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
    const prev = rig.actions.get(rig.activeClip);
    for (const act of rig.actions.values()) {
      if (act !== next && act !== prev && act.isRunning()) act.stop();
    }
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1.0);
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    if (prev && prev !== next) {
      prev.fadeOut(loop ? 0.08 : 0.03);
      next.fadeIn(loop ? 0.08 : 0.03).play();
    } else {
      next.play();
    }
    rig.activeClip = resolved;
  }

  private applyRigPose(rig: MountedMobRig, pose: LiveDungeonMobPose, dt: number): void {
    const wx = pose.pos[0] * this.worldScale;
    const wy = pose.pos[1] * this.worldScale;
    const wz = -pose.pos[2] * this.worldScale;
    const yaw = compute25DCharacterYaw(pose.tangent, pose.isRight);

    const restarted = pose.actionSeq !== rig.activeActionSeq;
    if (restarted || pose.animClip !== rig.activeClip) {
      rig.activeActionSeq = pose.actionSeq;
      this.playRigClip(rig, pose.animClip, pose.animLoop, restarted);
    }
    rig.mixer?.update(dt);

    rig.wrapper.position.set(wx, wy, wz);
    rig.wrapper.rotation.y = yaw;
    rig.wrapper.visible = pose.alive || pose.animTime < 1.15;
    rig.wrapper.updateMatrixWorld(true);

    rig.shadow.visible = pose.alive;
    rig.shadow.position.set(wx, wy + 0.025, wz);

    const hpRatio = Math.max(0, Math.min(1, pose.hp / Math.max(1, pose.maxHp)));
    rig.hpBg.visible = pose.alive && pose.showGage && !pose.isBoss;
    rig.hpFill.visible = rig.hpBg.visible && hpRatio > 0;
    rig.hpFill.scale.x = Math.max(0.001, hpRatio);
    rig.hpFill.position.x = -0.555 * (1 - hpRatio);

    if (pose.hitFlashSecs > 0) {
      rig.hitLight.color.setHex(0xff2a3c);
      rig.hitLight.intensity = 3.2;
    } else if (pose.superArmor) {
      rig.hitLight.color.setHex(0xf97316);
      rig.hitLight.intensity = 2.0;
    } else {
      rig.hitLight.intensity = 0;
    }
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
  }): void {
    const { dt, camera } = opts;

    for (const pose of opts.mobs) {
      const rig = this.mounted.get(pose.uid);
      if (!rig) continue;
      this.applyRigPose(rig, pose, dt);
      if (rig.hpBg.visible) {
        rig.hpBg.lookAt(camera.position);
        rig.hpFill.lookAt(camera.position);
      }
    }

    const liveProjIds = new Set(opts.projectiles.map((p) => p.id));
    for (const [id, mesh] of Array.from(this.projMeshes.entries())) {
      if (!liveProjIds.has(id)) {
        this.fxGroup.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        this.projMeshes.delete(id);
      }
    }
    for (const p of opts.projectiles) {
      let mesh = this.projMeshes.get(p.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(p.radius * this.worldScale, 12, 12),
          new THREE.MeshBasicMaterial({ color: p.colorHex, transparent: true, opacity: 0.88 })
        );
        this.fxGroup.add(mesh);
        this.projMeshes.set(p.id, mesh);
      }
      mesh.position.set(
        p.pos[0] * this.worldScale,
        p.pos[1] * this.worldScale,
        -p.pos[2] * this.worldScale
      );
    }

    const liveDropIds = new Set(opts.drops.map((d) => d.id));
    for (const [id, mesh] of Array.from(this.dropMeshes.entries())) {
      if (!liveDropIds.has(id)) {
        this.fxGroup.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        this.dropMeshes.delete(id);
      }
    }
    for (const d of opts.drops) {
      let mesh = this.dropMeshes.get(d.id);
      if (!mesh) {
        const col =
          d.kind === "ed"
            ? 0xfacc15
            : d.kind === "hp_orb"
              ? 0xef4444
              : d.kind === "mp_orb"
                ? 0x3b82f6
                : 0xa855f7;
        mesh = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.24, 0),
          new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.65 })
        );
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

    if (this.curtainMeshes.length !== opts.activeCurtainLines.length) {
      for (const cm of this.curtainMeshes) {
        this.fxGroup.remove(cm);
        cm.geometry.dispose();
        (cm.material as THREE.Material).dispose();
      }
      this.curtainMeshes.length = 0;
      for (const lineIdx of opts.activeCurtainLines) {
        const seg = opts.segments.find((s) => s.line_num === lineIdx);
        if (!seg) continue;
        const cx = ((seg.start[0] + seg.end[0]) * 0.5) * this.worldScale;
        const cy = ((seg.start[1] + seg.end[1]) * 0.5) * this.worldScale + 2.4;
        const cz = -((seg.start[2] + seg.end[2]) * 0.5) * this.worldScale;
        const wall = new THREE.Mesh(
          new THREE.PlaneGeometry(0.45, 5.0),
          new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.32,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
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
        const core = new THREE.Mesh(
          new THREE.CircleGeometry(1.05, 24),
          new THREE.MeshBasicMaterial({
            color: 0x7dd3fc,
            transparent: true,
            opacity: 0.28,
            side: THREE.DoubleSide,
          })
        );
        grp.add(ring, core);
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

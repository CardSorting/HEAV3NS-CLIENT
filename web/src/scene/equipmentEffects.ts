/**
 * Real-Time KOG Equipment Visual Effects Runtime (`equipmentEffects.ts`).
 *
 * Powers authentic KOG Cash Shop & Ice Burner visual effects extracted directly from `Item.lua`
 * and `UIMajorParticle.txt`:
 *   1. `ATTACHED_MESH` additive/emissive glowing meshes (e.g. Nasod Lightsaber `effect1` plasma core
 *      + `effect2` outer plasma sheath) with live hum-flicker animation & zero dark cartoon outline.
 *   2. `ATTACHED_PARTICLE` pooled billboard sprite emitters (`PT_3D_PLANE` — Shadow Incubus Dark Wing,
 *      Diamond Yaksha's Hell Spirit, Dream Step Halloween Pumpkin) & glowing `PT_MESH` orbiting orbs.
 *   3. Zero per-frame heap allocations & deterministic GPU disposal on unequip.
 */
import * as THREE from "three";

export interface AttachedMeshSpec {
  path: string;
  bone: string;
  sourceMesh: string;
  blend: "additive" | "alpha" | "solid";
  layerIndex: number;
  hasAnimation?: boolean;
}

export interface AttachedParticleSpec {
  name: string;
  bone: string;
  particleType: "PT_3D_PLANE" | "PT_MESH" | string;
  additive: boolean;
  emitRate: number;
  lifetime: number;
  maxParticles: number;
  color: [number, number, number, number];
  rainbow: boolean;
  sizeStart: number;
  sizePeak: number;
  sizeEnd: number;
  gravity: [number, number, number];
  emitMin: [number, number, number];
  emitMax: [number, number, number];
  velMin: [number, number, number];
  velMax: [number, number, number];
  texturePath?: string;
  meshPath?: string;
}

export interface GlowingMeshHandle {
  group: THREE.Group;
  materials: THREE.MeshBasicMaterial[];
  baseOpacities: number[];
  layerIndex: number;
  phaseOffset: number;
}

/** Selects the canonical looping KOG equipment clip (`Normal` / `Wait` / first valid clip). */
export function selectGearAnimationClip(
  clips: readonly THREE.AnimationClip[]
): THREE.AnimationClip | null {
  if (!clips || clips.length === 0) return null;
  const preferred = clips.find((c) => /^(normal|nomal|wait|idle)$/i.test(c.name.trim()));
  if (preferred && preferred.tracks.length > 0) return preferred;
  const withTracks = clips.find((c) => c.tracks.length > 0);
  return withTracks ?? clips[0] ?? null;
}

/**
 * Converts an extracted KOG `ATTACHED_MESH` GLB (e.g. `Mesh_Elsword_Event_Weapon04_effect1_Sorted.X`
 * plasma core and `effect2_Sorted.X` outer plasma sheath) into an unlit glowing additive energy layer
 * with zero black ink outline and zero ACES color washout.
 */
export function buildGlowingAttachedMesh(
  gltfScene: THREE.Group,
  layerIndex: number,
  blend: "additive" | "alpha" = "additive"
): GlowingMeshHandle {
  const group = new THREE.Group();
  group.name = `GearGlowLayer_${layerIndex}`;
  const materials: THREE.MeshBasicMaterial[] = [];
  const baseOpacities: number[] = [];

  const isOuterHalo = layerIndex >= 1;
  const baseOpacity = isOuterHalo ? 0.74 : 0.96;

  gltfScene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const map = (src as THREE.MeshStandardMaterial | undefined)?.map ?? null;
    if (map) {
      map.colorSpace = THREE.SRGBColorSpace;
      map.needsUpdate = true;
    }

    const mat = new THREE.MeshBasicMaterial({
      map,
      // Core plasma layer burns hotter; outer sheath holds rich saturated crimson/energy halo
      color: isOuterHalo ? new THREE.Color(1.0, 0.92, 0.92) : new THREE.Color(1.25, 1.15, 1.15),
      transparent: true,
      opacity: baseOpacity,
      side: THREE.DoubleSide,
      blending: blend === "additive" ? THREE.AdditiveBlending : THREE.NormalBlending,
      premultipliedAlpha: false,
      toneMapped: false,
      depthWrite: false,
    });

    mesh.material = mat;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 5 + layerIndex;
    materials.push(mat);
    baseOpacities.push(baseOpacity);
  });

  group.add(gltfScene);
  return {
    group,
    materials,
    baseOpacities,
    layerIndex,
    phaseOffset: layerIndex * 1.9,
  };
}

/** Ticks subtle authentic lightsaber plasma hum & energy halo breathing (0 allocations). */
export function updateGlowingAttachedMesh(handle: GlowingMeshHandle, elapsedSec: number): void {
  const isOuter = handle.layerIndex >= 1;
  const hum = isOuter
    ? 0.90 + 0.10 * Math.sin(elapsedSec * 14.0 + handle.phaseOffset)
    : 0.96 + 0.04 * Math.sin(elapsedSec * 26.0 + handle.phaseOffset);

  for (let i = 0; i < handle.materials.length; i++) {
    handle.materials[i].opacity = Math.min(1.0, handle.baseOpacities[i] * hum);
  }
  if (isOuter) {
    const s = 1.0 + 0.035 * Math.sin(elapsedSec * 11.0 + handle.phaseOffset);
    handle.group.scale.set(s, s, 1.0);
  }
}

/** Resolves KOG sub-bone dummy local offsets (in cm) when a particle references a local accessory bone. */
export function resolveParticleAnchorOffsetCm(boneName: string): [number, number, number] {
  const b = boneName.toLowerCase();
  if (b === "dummy02") return [-28, 14, -18];
  if (b === "dummy03") return [28, 14, -18];
  if (b === "goblin01") return [-44, 148, -12];
  if (b === "goblin02") return [44, 148, -12];
  if (b === "dummy01") return [0, 12, 0];
  return [0, 0, 0];
}

interface PooledParticle {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  active: boolean;
  age: number;
  lifetime: number;
  vel: THREE.Vector3;
  color: THREE.Color;
}

/**
 * Pooled real-KOG `ATTACHED_PARTICLE` emitter (supports both `PT_3D_PLANE` billboard particles
 * with real extracted KOM textures AND `PT_MESH` orbiting energy meshes like Hell Spirit wisps).
 */
export class GearParticleEmitter {
  public readonly root = new THREE.Group();
  public readonly spec: AttachedParticleSpec;
  private readonly pool: PooledParticle[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly orbitMesh: THREE.Group | null = null;
  private readonly orbitMaterials: THREE.MeshBasicMaterial[] = [];
  private readonly baseOffsetCm: [number, number, number];
  private emitCarry = 0;
  private elapsed = 0;

  constructor(
    spec: AttachedParticleSpec,
    texture: THREE.Texture | null,
    meshScene: THREE.Group | null,
    attachedToExactBone = false
  ) {
    this.spec = spec;
    this.baseOffsetCm = attachedToExactBone ? [0, 0, 0] : resolveParticleAnchorOffsetCm(spec.bone);
    this.root.name = `GearParticle_${spec.name}_${spec.bone}`;
    this.root.position.set(this.baseOffsetCm[0], this.baseOffsetCm[1], this.baseOffsetCm[2]);

    if (spec.particleType === "PT_MESH" && meshScene) {
      const built = buildGlowingAttachedMesh(meshScene, 0, spec.additive ? "additive" : "alpha");
      const baseScale = Math.max(0.4, spec.sizeStart || 1.7);
      built.group.scale.set(baseScale, baseScale, baseScale);
      for (const m of built.materials) {
        m.color.setRGB(spec.color[0], spec.color[1], spec.color[2]);
      }
      this.orbitMesh = built.group;
      this.orbitMaterials = built.materials;
      this.root.add(built.group);
      return;
    }

    if (texture) {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.ClampToEdgeWrapping;
      texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.needsUpdate = true;
      this.ownedTextures.push(texture);
    }

    const maxCount = Math.max(2, Math.min(20, spec.maxParticles || 8));
    for (let i = 0; i < maxCount; i++) {
      const mat = new THREE.SpriteMaterial({
        map: texture,
        color: new THREE.Color(spec.color[0], spec.color[1], spec.color[2]),
        transparent: true,
        opacity: 0,
        blending: spec.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        premultipliedAlpha: false,
        toneMapped: !spec.additive,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.frustumCulled = false;
      sprite.renderOrder = spec.additive ? 6 : 5;
      this.root.add(sprite);
      this.pool.push({
        sprite,
        mat,
        active: false,
        age: 0,
        lifetime: spec.lifetime,
        vel: new THREE.Vector3(),
        color: new THREE.Color(spec.color[0], spec.color[1], spec.color[2]),
      });
    }
  }

  private randRange(lo: number, hi: number): number {
    return lo + Math.random() * (hi - lo);
  }

  private spawnOne(): void {
    const slot = this.pool.find((p) => !p.active);
    if (!slot) return;
    const s = this.spec;
    slot.active = true;
    slot.age = 0;
    slot.lifetime = Math.max(0.2, s.lifetime);
    slot.sprite.position.set(
      this.randRange(s.emitMin[0], s.emitMax[0]),
      this.randRange(s.emitMin[1], s.emitMax[1]),
      this.randRange(s.emitMin[2], s.emitMax[2])
    );
    slot.vel.set(
      this.randRange(s.velMin[0], s.velMax[0]),
      this.randRange(s.velMin[1], s.velMax[1]),
      this.randRange(s.velMin[2], s.velMax[2])
    );
    if (s.rainbow) {
      slot.color.setHSL(Math.random(), 0.92, 0.62);
    } else {
      slot.color.setRGB(s.color[0], s.color[1], s.color[2]);
    }
    slot.mat.color.copy(slot.color);
    slot.mat.opacity = 0;
    const sz = Math.max(4, s.sizeStart);
    slot.sprite.scale.set(sz, sz, 1);
    slot.sprite.visible = true;
  }

  update(dt: number): void {
    this.elapsed += dt;

    // Gentle floating bob on orbiting Hell Spirit wisps (`Goblin01` / `Goblin02`)
    if (this.spec.bone.toLowerCase().startsWith("goblin")) {
      const phase = this.spec.bone.toLowerCase().endsWith("2") ? Math.PI : 0;
      this.root.position.set(
        this.baseOffsetCm[0] + Math.sin(this.elapsed * 2.1 + phase) * 6,
        this.baseOffsetCm[1] + Math.sin(this.elapsed * 3.2 + phase) * 8,
        this.baseOffsetCm[2] + Math.cos(this.elapsed * 2.1 + phase) * 6
      );
    }

    if (this.orbitMesh) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 2.8);
      const s = this.spec.sizeStart + (this.spec.sizePeak - this.spec.sizeStart) * pulse;
      this.orbitMesh.scale.set(s, s, s);
      this.orbitMesh.rotation.y += dt * 1.4;
      for (const m of this.orbitMaterials) {
        m.opacity = 0.45 + 0.5 * pulse;
      }
      return;
    }

    const s = this.spec;
    this.emitCarry += dt * Math.min(20, Math.max(1, s.emitRate));
    while (this.emitCarry >= 1.0) {
      this.emitCarry -= 1.0;
      this.spawnOne();
    }

    const gx = s.gravity[0];
    const gy = s.gravity[1];
    const gz = s.gravity[2];

    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.lifetime) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const u = p.age / p.lifetime;
      p.vel.x += gx * dt;
      p.vel.y += gy * dt;
      p.vel.z += gz * dt;
      p.sprite.position.x += p.vel.x * dt;
      p.sprite.position.y += p.vel.y * dt;
      p.sprite.position.z += p.vel.z * dt;

      // Smooth fade-in -> peak -> fade-out envelope matching KOG particle keyframes
      const alphaEnv = u < 0.22 ? u / 0.22 : Math.max(0, 1 - (u - 0.22) / 0.78);
      p.mat.opacity = Math.min(1, s.color[3] * alphaEnv);

      const sz =
        u < 0.35
          ? s.sizeStart + (s.sizePeak - s.sizeStart) * (u / 0.35)
          : s.sizePeak + (s.sizeEnd - s.sizePeak) * ((u - 0.35) / 0.65);
      const clampedSz = Math.max(3, sz);
      p.sprite.scale.set(clampedSz, clampedSz, 1);
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const p of this.pool) {
      p.mat.dispose();
    }
    for (const m of this.orbitMaterials) {
      m.dispose();
    }
    if (this.orbitMesh) {
      this.orbitMesh.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
      });
    }
    for (const t of this.ownedTextures) {
      t.dispose();
    }
  }
}

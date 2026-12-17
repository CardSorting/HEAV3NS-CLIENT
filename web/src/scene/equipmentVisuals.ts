/**
 * Dynamic 3D Equipment, Costume, Accessory & Special FX Visual Manager (`EquipmentVisualManager`).
 *
 * Mounts real extracted KOM `.X`/`.Y` -> GLB meshes and authentic KOG equipment effects onto
 * Elsword's live 68-bone rig:
 *   - Skinned costumes (`UT_SKIN`): Rebinds `THREE.SkinnedMesh` directly to Elsword's animated bones
 *     with full `.XET` `AddChangeTexture` color-variant fidelity.
 *   - Bone-attached weapons & accessories (`UT_ATTACH_ANIM` / `UT_ATTACH_NORMAL`): Mounts onto exact
 *     KOG bones (`Dummy1_Rhand`, `Bip01_Spine1`, `Bip01_Head`, `Bip01_Footsteps`, etc.).
 *   - Real KOG `ATTACHED_MESH` additive glow layers (e.g. Nasod Lightsaber `effect1` plasma core +
 *     `effect2` outer glow sheath) with live hum animation & zero dark cartoon outline.
 *   - Real KOG `ATTACHED_PARTICLE` emitters (`PT_3D_PLANE` billboard sprites & `PT_MESH` orbiting wisps).
 *   - Real KOG `m_bCanHyperMode` Awakening mesh transformations (`Hyper_Mesh_*` swapped live on Awaken!).
 *   - Real KOG `SLASH_TRACE_COLOR` weapon trail tinting piped directly into `SlashTraceRibbon`.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CharacterRuntimeProfile } from "../characters/types";
import type { EquipSlotId, InventoryItem } from "../inventory/types";
import {
  applyElswordCharacterShader,
  disposeShadedObjectTree,
  syncLinkedOutlineVisibility,
  type ElswordShaderGlobals,
} from "./characterShaders";
import {
  buildGlowingAttachedMesh,
  GearParticleEmitter,
  updateGlowingAttachedMesh,
  type AttachedMeshSpec,
  type AttachedParticleSpec,
  type GlowingMeshHandle,
} from "./equipmentEffects";

export interface GearManifestEntry {
  path: string;
  mode: "skinned" | "attached";
  attachBone: string;
  sourceMesh: string;
  bytes: number;
  sha256: string;
  xet?: string;
  hyperPath?: string;
  attachedMeshes?: AttachedMeshSpec[];
  attachedParticles?: AttachedParticleSpec[];
  slashTraceColor?: [number, number, number];
  slashTraceTipColor?: [number, number, number];
}

export interface GearManifest {
  schema_version: number;
  gear_count: number;
  skinned_count: number;
  attached_count: number;
  xet_swapped_count?: number;
  hyper_mesh_count?: number;
  attached_mesh_fx_count?: number;
  attached_particle_fx_count?: number;
  items: Record<string, GearManifestEntry>;
}

interface MountedVisual {
  slotKey: string;
  itemName: string;
  gearKey: string;
  sourceMesh: string;
  mode: "skinned" | "attached";
  bone: string;
  verts: number;
  objects: THREE.Object3D[];
  normalGroup: THREE.Object3D | null;
  hyperGroup: THREE.Object3D | null;
  glowHandles: GlowingMeshHandle[];
  particleEmitters: GearParticleEmitter[];
  xetApplied: string | null;
  slashTraceColor: [number, number, number] | null;
}

export class EquipmentVisualManager {
  private readonly loader = new GLTFLoader();
  private readonly texLoader = new THREE.TextureLoader();
  private readonly shaderGlobals: ElswordShaderGlobals;
  private readonly maxAnisotropy: number;
  private baseUrl = "/staging/assets";
  private manifest: GearManifest | null = null;
  private readonly glbCache = new Map<string, ArrayBuffer>();

  private elswordRoot: THREE.Object3D | null = null;
  private supportsGearManifestSwap = true;
  private readonly bonesByName = new Map<string, THREE.Bone>();
  private readonly defaultParts = new Map<string, THREE.Object3D>();
  private readonly mounted = new Map<string, MountedVisual>();

  private lastEquipped: Partial<Record<EquipSlotId, InventoryItem>> = {};
  private syncSeq = 0;
  private isAwakened = false;
  private fxElapsed = 0;

  constructor(shaderGlobals: ElswordShaderGlobals, maxAnisotropy = 4) {
    this.shaderGlobals = shaderGlobals;
    this.maxAnisotropy = maxAnisotropy;
  }

  async loadManifest(baseUrl = "/staging/assets"): Promise<GearManifest | null> {
    this.baseUrl = baseUrl;
    try {
      const resp = await fetch(`${baseUrl}/gear_manifest.json`);
      if (!resp.ok) return null;
      this.manifest = (await resp.json()) as GearManifest;
      if (this.elswordRoot) {
        void this.syncEquipped(this.lastEquipped);
      }
      return this.manifest;
    } catch {
      return null;
    }
  }

  public applyCharacterProfile(profile: CharacterRuntimeProfile): void {
    this.supportsGearManifestSwap = profile.capabilities.supportsGearManifestSwap;
  }

  /** Attaches to the loaded character GLB scene graph (bones + default body/weapon parts). */
  attachCharacterRig(gltfScene: THREE.Object3D, profile?: CharacterRuntimeProfile): void {
    if (profile) {
      this.supportsGearManifestSwap = profile.capabilities.supportsGearManifestSwap;
    }
    this.clearAllMounted();
    this.bonesByName.clear();
    this.defaultParts.clear();

    const rootNode = gltfScene.getObjectByName("Elsword_Root") ?? gltfScene;
    this.elswordRoot = rootNode;

    const defaultNames = new Set(["Hair", "Face", "UpBody", "LowBody", "Hand", "Foot", "Weapon", "Weapon2"]);
    gltfScene.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        this.bonesByName.set(obj.name.toLowerCase(), obj as THREE.Bone);
      }
      if (defaultNames.has(obj.name) && !this.defaultParts.has(obj.name)) {
        this.defaultParts.set(obj.name, obj);
      }
    });

    if (this.manifest && this.supportsGearManifestSwap) {
      void this.syncEquipped(this.lastEquipped);
    }
  }

  private resolveGearKey(item: InventoryItem | undefined): { key: string; entry: GearManifestEntry } | null {
    if (!item || !this.manifest) return null;
    if (item.productId !== undefined) {
      const pidKey = String(item.productId);
      const hit = this.manifest.items[pidKey];
      if (hit) return { key: pidKey, entry: hit };
    }
    const idHit = this.manifest.items[item.id];
    if (idHit) return { key: item.id, entry: idHit };
    return null;
  }

  private async fetchGlb(relPath: string): Promise<ArrayBuffer | null> {
    if (!relPath) return null;
    const cached = this.glbCache.get(relPath);
    if (cached) return cached;
    try {
      const resp = await fetch(`${this.baseUrl}/${relPath}`);
      if (!resp.ok) return null;
      const buf = await resp.arrayBuffer();
      this.glbCache.set(relPath, buf);
      return buf;
    } catch {
      return null;
    }
  }

  private disposeObject(obj: THREE.Object3D): void {
    disposeShadedObjectTree(obj);
  }

  private disposeMountedVisual(mv: MountedVisual): void {
    for (const em of mv.particleEmitters) {
      em.dispose();
    }
    for (const gh of mv.glowHandles) {
      gh.group.removeFromParent();
      gh.group.traverse((child) => {
        const m = child as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      for (const mat of gh.materials) {
        mat.map?.dispose();
        mat.dispose();
      }
    }
    for (const obj of mv.objects) {
      this.disposeObject(obj);
    }
  }

  private clearAllMounted(): void {
    for (const mv of this.mounted.values()) {
      this.disposeMountedVisual(mv);
    }
    this.mounted.clear();
  }

  private unmountSlot(slotKey: string): void {
    const existing = this.mounted.get(slotKey);
    if (!existing) return;
    this.disposeMountedVisual(existing);
    this.mounted.delete(slotKey);
  }

  private setDefaultPartVisible(name: string, visible: boolean): void {
    const part = this.defaultParts.get(name);
    if (part) {
      part.visible = visible;
      syncLinkedOutlineVisibility(part);
    }
  }

  private resolveTargetBone(boneName: string, fallbackBone?: string): THREE.Object3D {
    if (boneName) {
      const hit = this.bonesByName.get(boneName.toLowerCase());
      if (hit) return hit;
    }
    if (fallbackBone) {
      const fb = this.bonesByName.get(fallbackBone.toLowerCase());
      if (fb) return fb;
    }
    return this.elswordRoot!;
  }

  /**
   * Synchronizes Elsword's live 3D character meshes, `.XET` textures, `ATTACHED_MESH` glows,
   * `ATTACHED_PARTICLE` emitters, and `Hyper_Mesh_*` Awakening forms with `equipped`.
   */
  async syncEquipped(equipped: Partial<Record<EquipSlotId, InventoryItem>>): Promise<void> {
    this.lastEquipped = { ...equipped };
    if (!this.elswordRoot) return;
    if (!this.supportsGearManifestSwap) {
      this.clearAllMounted();
      for (const name of this.defaultParts.keys()) {
        this.setDefaultPartVisible(name, true);
      }
      return;
    }
    const seq = ++this.syncSeq;

    interface DesiredMount {
      slotKey: string;
      item: InventoryItem;
      gearKey: string;
      entry: GearManifestEntry;
    }
    const desired = new Map<string, DesiredMount>();
    const hiddenDefaults = new Set<string>();

    // Weapon priority: Costume Weapon > Combat Weapon > Bare-handed
    const costumeWeapon = equipped.costume_weapon;
    const combatWeapon = equipped.weapon;
    const costumeWeaponGear = this.resolveGearKey(costumeWeapon);
    const combatWeaponGear = this.resolveGearKey(combatWeapon);

    if (costumeWeapon && costumeWeaponGear) {
      desired.set("weapon_visual", {
        slotKey: "weapon_visual",
        item: costumeWeapon,
        gearKey: costumeWeaponGear.key,
        entry: costumeWeaponGear.entry,
      });
      hiddenDefaults.add("Weapon");
    } else if (combatWeapon && combatWeaponGear) {
      desired.set("weapon_visual", {
        slotKey: "weapon_visual",
        item: combatWeapon,
        gearKey: combatWeaponGear.key,
        entry: combatWeaponGear.entry,
      });
      hiddenDefaults.add("Weapon");
    } else if (!costumeWeapon && !combatWeapon) {
      hiddenDefaults.add("Weapon");
    }

    // One-Piece Costume Suit overrides UpBody + LowBody + Hand + Foot
    const suitItem = equipped.costume_suit;
    const suitGear = this.resolveGearKey(suitItem);
    if (suitItem && suitGear) {
      desired.set("suit_visual", {
        slotKey: "suit_visual",
        item: suitItem,
        gearKey: suitGear.key,
        entry: suitGear.entry,
      });
      hiddenDefaults.add("UpBody");
      hiddenDefaults.add("LowBody");
      hiddenDefaults.add("Hand");
      hiddenDefaults.add("Foot");
    } else {
      const bodySlots: readonly [EquipSlotId, EquipSlotId | null, string][] = [
        ["costume_top", "top", "UpBody"],
        ["costume_bottom", "bottom", "LowBody"],
        ["costume_gloves", "gloves", "Hand"],
        ["costume_shoes", "shoes", "Foot"],
      ];
      for (const [cosSlot, eqSlot, defName] of bodySlots) {
        const cosItem = equipped[cosSlot];
        const eqItem = eqSlot ? equipped[eqSlot] : undefined;
        const cosGear = this.resolveGearKey(cosItem);
        const eqGear = this.resolveGearKey(eqItem);
        if (cosItem && cosGear) {
          desired.set(defName, {
            slotKey: defName,
            item: cosItem,
            gearKey: cosGear.key,
            entry: cosGear.entry,
          });
          hiddenDefaults.add(defName);
        } else if (eqItem && eqGear) {
          desired.set(defName, {
            slotKey: defName,
            item: eqItem,
            gearKey: eqGear.key,
            entry: eqGear.entry,
          });
          hiddenDefaults.add(defName);
        }
      }
    }

    // Hair (Costume Hair slot)
    const hairItem = equipped.costume_hair;
    const hairGear = this.resolveGearKey(hairItem);
    if (hairItem && hairGear) {
      desired.set("Hair", {
        slotKey: "Hair",
        item: hairItem,
        gearKey: hairGear.key,
        entry: hairGear.entry,
      });
      hiddenDefaults.add("Hair");
    }

    // Accessories (all equipped 3D accessories & particle-only accessories render simultaneously!)
    const accSlots: readonly EquipSlotId[] = ["head_acc", "back_acc", "arm_acc", "ring"];
    for (const accSlot of accSlots) {
      const accItem = equipped[accSlot];
      const accGear = this.resolveGearKey(accItem);
      if (accItem && accGear) {
        desired.set(accSlot, {
          slotKey: accSlot,
          item: accItem,
          gearKey: accGear.key,
          entry: accGear.entry,
        });
      }
    }

    // Unmount removed or changed slots cleanly
    for (const [slotKey, mv] of Array.from(this.mounted.entries())) {
      const want = desired.get(slotKey);
      if (!want || want.gearKey !== mv.gearKey) {
        this.unmountSlot(slotKey);
      }
    }

    // Load new gear GLBs + hyper GLBs + attached FX mesh GLBs in parallel
    const toLoad = Array.from(desired.values()).filter((d) => !this.mounted.has(d.slotKey));
    const loadedItems = await Promise.all(
      toLoad.map(async (d) => {
        const [mainBuf, hyperBuf, fxBufs, pMeshBufs] = await Promise.all([
          this.fetchGlb(d.entry.path),
          d.entry.hyperPath ? this.fetchGlb(d.entry.hyperPath) : Promise.resolve(null),
          Promise.all((d.entry.attachedMeshes ?? []).map((am) => this.fetchGlb(am.path))),
          Promise.all(
            (d.entry.attachedParticles ?? []).map((ap) =>
              ap.meshPath ? this.fetchGlb(ap.meshPath) : Promise.resolve(null)
            )
          ),
        ]);
        return { d, mainBuf, hyperBuf, fxBufs, pMeshBufs };
      })
    );

    if (seq !== this.syncSeq || !this.elswordRoot) return;

    for (const { d, mainBuf, hyperBuf, fxBufs, pMeshBufs } of loadedItems) {
      const hasAnyPayload =
        Boolean(mainBuf) ||
        fxBufs.some(Boolean) ||
        (d.entry.attachedParticles && d.entry.attachedParticles.length > 0);
      if (!hasAnyPayload) {
        hiddenDefaults.delete(d.slotKey === "weapon_visual" ? "Weapon" : d.slotKey);
        continue;
      }

      try {
        const mountedObjects: THREE.Object3D[] = [];
        const glowHandles: GlowingMeshHandle[] = [];
        const particleEmitters: GearParticleEmitter[] = [];
        let normalGroup: THREE.Object3D | null = null;
        let hyperGroup: THREE.Object3D | null = null;
        let totalVerts = 0;
        let targetBoneName = d.entry.attachBone || "Elsword_Root";

        // 1. Mount primary mesh (skinned costume or bone-attached weapon/accessory)
        if (mainBuf) {
          const gltf = await this.loader.parseAsync(mainBuf.slice(0), "");
          if (seq !== this.syncSeq || !this.elswordRoot) return;

          if (d.entry.mode === "skinned") {
            targetBoneName = "Elsword_Root";
            const skinnedMeshes: THREE.SkinnedMesh[] = [];
            gltf.scene.traverse((obj) => {
              if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
                skinnedMeshes.push(obj as THREE.SkinnedMesh);
              }
            });
            for (const sm of skinnedMeshes) {
              const mappedBones = sm.skeleton.bones.map(
                (b) => this.bonesByName.get(b.name.toLowerCase()) ?? b
              );
              const inverses = sm.skeleton.boneInverses.map((m) => m.clone());
              const rebound = new THREE.Skeleton(mappedBones, inverses);
              sm.removeFromParent();
              sm.position.set(0, 0, 0);
              sm.quaternion.identity();
              sm.scale.set(1, 1, 1);
              sm.bind(rebound, new THREE.Matrix4());
              sm.frustumCulled = false;
              totalVerts += sm.geometry.attributes.position?.count ?? 0;
              this.elswordRoot.add(sm);
              const outline = applyElswordCharacterShader(
                sm,
                this.shaderGlobals,
                `${d.slotKey} ${d.item.name}`,
                this.maxAnisotropy
              );
              mountedObjects.push(sm);
              if (outline) mountedObjects.push(outline);
            }
          } else {
            const targetBone = this.resolveTargetBone(d.entry.attachBone || "Dummy1_Rhand");
            targetBoneName = targetBone.name;
            const group = new THREE.Group();
            group.name = `Equipped_${d.slotKey}_${d.gearKey}`;
            const attachedMeshes: THREE.Mesh[] = [];
            gltf.scene.traverse((obj) => {
              const m = obj as THREE.Mesh;
              if (m.isMesh) {
                m.frustumCulled = false;
                totalVerts += m.geometry.attributes.position?.count ?? 0;
                attachedMeshes.push(m);
              }
            });
            for (const m of attachedMeshes) {
              applyElswordCharacterShader(
                m,
                this.shaderGlobals,
                `${d.slotKey} ${d.item.name}`,
                this.maxAnisotropy
              );
            }
            group.add(gltf.scene);
            targetBone.add(group);
            mountedObjects.push(group);
            normalGroup = group;
          }
        }

        // 2. Mount real KOG `m_bCanHyperMode` Awakening mesh (`Hyper_Mesh_*`)
        if (hyperBuf) {
          const hGltf = await this.loader.parseAsync(hyperBuf.slice(0), "");
          if (seq !== this.syncSeq || !this.elswordRoot) return;
          const targetBone = this.resolveTargetBone(d.entry.attachBone || "Bip01_Spine1");
          const hGroup = new THREE.Group();
          hGroup.name = `HyperEquipped_${d.slotKey}_${d.gearKey}`;
          const hMeshes: THREE.Mesh[] = [];
          hGltf.scene.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (m.isMesh) {
              m.frustumCulled = false;
              hMeshes.push(m);
            }
          });
          for (const m of hMeshes) {
            applyElswordCharacterShader(
              m,
              this.shaderGlobals,
              `${d.slotKey} ${d.item.name}`,
              this.maxAnisotropy
            );
          }
          hGroup.add(hGltf.scene);
          hGroup.visible = this.isAwakened;
          if (normalGroup) {
            normalGroup.visible = !this.isAwakened;
          }
          targetBone.add(hGroup);
          mountedObjects.push(hGroup);
          hyperGroup = hGroup;
        }

        // 3. Mount real KOG `ATTACHED_MESH` additive glowing layers (e.g. Nasod Lightsaber plasma blade!)
        const amSpecs = d.entry.attachedMeshes ?? [];
        for (let i = 0; i < amSpecs.length; i++) {
          const spec = amSpecs[i];
          const fbuf = fxBufs[i];
          if (!fbuf) continue;
          const fGltf = await this.loader.parseAsync(fbuf.slice(0), "");
          if (seq !== this.syncSeq || !this.elswordRoot) return;
          const fxBone = this.resolveTargetBone(spec.bone, d.entry.attachBone);
          const handle = buildGlowingAttachedMesh(fGltf.scene, spec.layerIndex, spec.blend);
          fxBone.add(handle.group);
          glowHandles.push(handle);
        }

        // 4. Mount real KOG `ATTACHED_PARTICLE` emitters (`PT_3D_PLANE` & `PT_MESH` wisps)
        const apSpecs = d.entry.attachedParticles ?? [];
        for (let i = 0; i < apSpecs.length; i++) {
          const spec = apSpecs[i];
          const pBone = this.resolveTargetBone(spec.bone, d.entry.attachBone || "Bip01_Spine1");
          const tex = spec.texturePath ? this.texLoader.load(`${this.baseUrl}/${spec.texturePath}`) : null;
          let pMeshScene: THREE.Group | null = null;
          if (pMeshBufs[i]) {
            const pGltf = await this.loader.parseAsync(pMeshBufs[i]!.slice(0), "");
            if (seq !== this.syncSeq || !this.elswordRoot) return;
            pMeshScene = pGltf.scene;
          }
          const emitter = new GearParticleEmitter(spec, tex, pMeshScene);
          pBone.add(emitter.root);
          particleEmitters.push(emitter);
        }

        if (mountedObjects.length > 0 || glowHandles.length > 0 || particleEmitters.length > 0) {
          this.mounted.set(d.slotKey, {
            slotKey: d.slotKey,
            itemName: d.item.name,
            gearKey: d.gearKey,
            sourceMesh: d.entry.sourceMesh,
            mode: d.entry.mode,
            bone: targetBoneName,
            verts: totalVerts,
            objects: mountedObjects,
            normalGroup,
            hyperGroup,
            glowHandles,
            particleEmitters,
            xetApplied: d.entry.xet ?? null,
            slashTraceColor: d.entry.slashTraceColor ?? null,
          });
        }
      } catch (err) {
        console.warn(`[GEAR] Failed to mount 3D gear ${d.entry.path}:`, err);
      }
    }

    for (const partName of ["Hair", "UpBody", "LowBody", "Hand", "Foot", "Weapon"]) {
      this.setDefaultPartVisible(partName, !hiddenDefaults.has(partName));
    }
    this.elswordRoot.updateMatrixWorld(true);
  }

  /**
   * Per-frame update ticking lightsaber plasma hum, attached particle emitters,
   * and live Awakening `Hyper_Mesh_*` swaps (zero per-frame heap allocations).
   */
  update(dt: number, awakened: boolean): void {
    this.fxElapsed += dt;
    const hyperChanged = awakened !== this.isAwakened;
    this.isAwakened = awakened;

    for (const mv of this.mounted.values()) {
      if (hyperChanged && mv.hyperGroup && mv.normalGroup) {
        mv.hyperGroup.visible = awakened;
        mv.normalGroup.visible = !awakened;
      }
      for (let i = 0; i < mv.glowHandles.length; i++) {
        updateGlowingAttachedMesh(mv.glowHandles[i], this.fxElapsed);
      }
      for (let i = 0; i < mv.particleEmitters.length; i++) {
        mv.particleEmitters[i].update(dt);
      }
    }
  }

  /** Returns the active weapon's KOG `SLASH_TRACE_COLOR` (e.g. Nasod Lightsaber `[1.0, 0.145, 0.188]`). */
  getActiveSlashTraceColor(): [number, number, number] | null {
    const wep = this.mounted.get("weapon_visual");
    return wep?.slashTraceColor ?? null;
  }

  /** Diagnostic snapshot for automated verification & telemetry inspection. */
  getActiveVisualSummary(): {
    manifestGearCount: number;
    awakenedHyperMode: boolean;
    activeSlashTraceColor: [number, number, number] | null;
    mountedSlots: Record<
      string,
      {
        itemName: string;
        sourceMesh: string;
        mode: string;
        bone: string;
        verts: number;
        xetApplied: string | null;
        glowLayers: number;
        particleEmitters: number;
        hasHyperMesh: boolean;
        hyperVisible: boolean;
      }
    >;
    hiddenDefaultParts: string[];
  } {
    const mountedSlots: Record<
      string,
      {
        itemName: string;
        sourceMesh: string;
        mode: string;
        bone: string;
        verts: number;
        xetApplied: string | null;
        glowLayers: number;
        particleEmitters: number;
        hasHyperMesh: boolean;
        hyperVisible: boolean;
      }
    > = {};
    for (const [k, v] of this.mounted.entries()) {
      mountedSlots[k] = {
        itemName: v.itemName,
        sourceMesh: v.sourceMesh,
        mode: v.mode,
        bone: v.bone,
        verts: v.verts,
        xetApplied: v.xetApplied,
        glowLayers: v.glowHandles.length,
        particleEmitters: v.particleEmitters.length,
        hasHyperMesh: Boolean(v.hyperGroup),
        hyperVisible: Boolean(v.hyperGroup?.visible),
      };
    }
    const hiddenDefaultParts: string[] = [];
    for (const [name, obj] of this.defaultParts.entries()) {
      if (!obj.visible) hiddenDefaultParts.push(name);
    }
    return {
      manifestGearCount: this.manifest?.gear_count ?? 0,
      awakenedHyperMode: this.isAwakened,
      activeSlashTraceColor: this.getActiveSlashTraceColor(),
      mountedSlots,
      hiddenDefaultParts,
    };
  }
}

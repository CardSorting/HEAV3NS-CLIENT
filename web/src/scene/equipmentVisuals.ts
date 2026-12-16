/**
 * Dynamic 3D Equipment, Costume & Accessory Visual Manager (`EquipmentVisualManager`).
 *
 * Mounts real extracted KOM `.X`/`.Y` -> GLB meshes directly onto Elsword's live 68-bone rig:
 *   - Skinned costumes (`UT_SKIN`): Rebinds `THREE.SkinnedMesh` directly to Elsword's live
 *     animated `THREE.Bone[]` array using each part's exact per-part `inverseBindMatrices`.
 *   - Bone-attached weapons & accessories (`UT_ATTACH_ANIM` / `UT_ATTACH_NORMAL`): Attaches
 *     directly onto exact KOG bones (`Dummy1_Rhand`, `Bip01_Spine1`, `Bip01_Head`, etc.).
 *   - Enforces authentic Elsword dual-layer visual priority (Costume overlays Combat Equipment;
 *     unequipping restores default base body meshes or bare hands cleanly).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { EquipSlotId, InventoryItem } from "../inventory/types";
import {
  applyElswordCharacterShader,
  disposeShadedObjectTree,
  syncLinkedOutlineVisibility,
  type ElswordShaderGlobals,
} from "./characterShaders";

export interface GearManifestEntry {
  path: string;
  mode: "skinned" | "attached";
  attachBone: string;
  sourceMesh: string;
  bytes: number;
  sha256: string;
}

export interface GearManifest {
  schema_version: number;
  gear_count: number;
  skinned_count: number;
  attached_count: number;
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
}

export class EquipmentVisualManager {
  private readonly loader = new GLTFLoader();
  private readonly shaderGlobals: ElswordShaderGlobals;
  private readonly maxAnisotropy: number;
  private baseUrl = "/staging/assets";
  private manifest: GearManifest | null = null;
  private readonly glbCache = new Map<string, ArrayBuffer>();

  private elswordRoot: THREE.Object3D | null = null;
  private readonly bonesByName = new Map<string, THREE.Bone>();
  private readonly defaultParts = new Map<string, THREE.Object3D>();
  private readonly mounted = new Map<string, MountedVisual>();

  private lastEquipped: Partial<Record<EquipSlotId, InventoryItem>> = {};
  private syncSeq = 0;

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

  /** Attaches to Elsword's loaded GLB scene graph (`Elsword_Root` + 68 bones + default body/weapon parts). */
  attachCharacterRig(gltfScene: THREE.Object3D): void {
    this.clearAllMounted();
    this.bonesByName.clear();
    this.defaultParts.clear();

    const rootNode = gltfScene.getObjectByName("Elsword_Root") ?? gltfScene;
    this.elswordRoot = rootNode;

    const defaultNames = new Set(["Hair", "Face", "UpBody", "LowBody", "Hand", "Foot", "Weapon"]);
    gltfScene.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        this.bonesByName.set(obj.name.toLowerCase(), obj as THREE.Bone);
      }
      if (defaultNames.has(obj.name) && !this.defaultParts.has(obj.name)) {
        this.defaultParts.set(obj.name, obj);
      }
    });

    if (this.manifest) {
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

  private clearAllMounted(): void {
    for (const mv of this.mounted.values()) {
      for (const obj of mv.objects) {
        this.disposeObject(obj);
      }
    }
    this.mounted.clear();
  }

  private unmountSlot(slotKey: string): void {
    const existing = this.mounted.get(slotKey);
    if (!existing) return;
    for (const obj of existing.objects) {
      this.disposeObject(obj);
    }
    this.mounted.delete(slotKey);
  }

  private setDefaultPartVisible(name: string, visible: boolean): void {
    const part = this.defaultParts.get(name);
    if (part) {
      part.visible = visible;
      syncLinkedOutlineVisibility(part);
    }
  }

  /**
   * Synchronizes Elsword's live 3D character meshes with the current dual-layer `equipped` map.
   * Safe against rapid consecutive Equip/Unequip clicks via monotonic `syncSeq`.
   */
  async syncEquipped(equipped: Partial<Record<EquipSlotId, InventoryItem>>): Promise<void> {
    this.lastEquipped = { ...equipped };
    if (!this.elswordRoot) return;
    const seq = ++this.syncSeq;

    // 1. Determine desired 3D visual plan respecting authentic Elsword Costume > Equipment priority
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
      // Both weapon slots explicitly unequipped -> hide starter sword!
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

    // Hair (always Costume Hair slot)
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

    // Accessories (all equipped 3D accessories render simultaneously on their KOG bones!)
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

    // 2. Immediately unmount any previously mounted slots that are no longer desired or changed gearKey
    for (const [slotKey, mv] of Array.from(this.mounted.entries())) {
      const want = desired.get(slotKey);
      if (!want || want.gearKey !== mv.gearKey) {
        this.unmountSlot(slotKey);
      }
    }

    // 3. Load and mount any new desired gear GLBs in parallel
    const toLoad = Array.from(desired.values()).filter((d) => !this.mounted.has(d.slotKey));
    const loadedBuffers = await Promise.all(
      toLoad.map(async (d) => ({ d, buf: await this.fetchGlb(d.entry.path) }))
    );

    if (seq !== this.syncSeq || !this.elswordRoot) return;

    for (const { d, buf } of loadedBuffers) {
      if (!buf) {
        // Keep default visible if mesh failed to load
        hiddenDefaults.delete(d.slotKey === "weapon_visual" ? "Weapon" : d.slotKey);
        continue;
      }
      try {
        const gltf = await this.loader.parseAsync(buf.slice(0), "");
        if (seq !== this.syncSeq || !this.elswordRoot) return;

        const mountedObjects: THREE.Object3D[] = [];
        let totalVerts = 0;
        let targetBoneName = "Elsword_Root";

        if (d.entry.mode === "skinned") {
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
          const boneName = d.entry.attachBone || "Dummy1_Rhand";
          const targetBone = this.bonesByName.get(boneName.toLowerCase()) ?? this.elswordRoot;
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
        }

        if (mountedObjects.length > 0) {
          this.mounted.set(d.slotKey, {
            slotKey: d.slotKey,
            itemName: d.item.name,
            gearKey: d.gearKey,
            sourceMesh: d.entry.sourceMesh,
            mode: d.entry.mode,
            bone: targetBoneName,
            verts: totalVerts,
            objects: mountedObjects,
          });
        }
      } catch (err) {
        console.warn(`[GEAR] Failed to mount 3D gear ${d.entry.path}:`, err);
      }
    }

    // 4. Update visibility of built-in default body/weapon parts
    for (const partName of ["Hair", "UpBody", "LowBody", "Hand", "Foot", "Weapon"]) {
      this.setDefaultPartVisible(partName, !hiddenDefaults.has(partName));
    }
    this.elswordRoot.updateMatrixWorld(true);
  }

  /** Diagnostic snapshot for automated verification & telemetry inspection. */
  getActiveVisualSummary(): {
    manifestGearCount: number;
    mountedSlots: Record<string, { itemName: string; sourceMesh: string; mode: string; bone: string; verts: number }>;
    hiddenDefaultParts: string[];
  } {
    const mountedSlots: Record<
      string,
      { itemName: string; sourceMesh: string; mode: string; bone: string; verts: number }
    > = {};
    for (const [k, v] of this.mounted.entries()) {
      mountedSlots[k] = {
        itemName: v.itemName,
        sourceMesh: v.sourceMesh,
        mode: v.mode,
        bone: v.bone,
        verts: v.verts,
      };
    }
    const hiddenDefaultParts: string[] = [];
    for (const [name, obj] of this.defaultParts.entries()) {
      if (!obj.visible) hiddenDefaultParts.push(name);
    }
    return {
      manifestGearCount: this.manifest?.gear_count ?? 0,
      mountedSlots,
      hiddenDefaultParts,
    };
  }
}

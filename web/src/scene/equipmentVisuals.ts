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
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CharacterRuntimeProfile } from "../characters/types.ts";
import { ACCESSORY_SLOT_IDS, type EquipSlotId, type InventoryItem } from "../inventory/types.ts";
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";
import {
  applyElswordCharacterShader,
  disposeShadedObjectTree,
  syncLinkedOutlineVisibility,
  type ElswordShaderGlobals,
} from "./characterShaders.ts";
import {
  buildGlowingAttachedMesh,
  GearParticleEmitter,
  selectGearAnimationClip,
  updateGlowingAttachedMesh,
  type AttachedMeshSpec,
  type AttachedParticleSpec,
  type GlowingMeshHandle,
} from "./equipmentEffects.ts";

export interface GearManifestEntry {
  path: string;
  mode: "skinned" | "attached";
  attachBone: string;
  sourceMesh: string;
  heroId?: string;
  unitType?: string;
  equipPos?: string;
  bytes: number;
  sha256: string;
  secondaryPath?: string;
  secondaryAttachBone?: string;
  secondarySourceMesh?: string;
  xet?: string;
  hyperPath?: string;
  secondaryHyperPath?: string;
  attachedMeshes?: AttachedMeshSpec[];
  attachedParticles?: AttachedParticleSpec[];
  slashTraceColor?: [number, number, number];
  slashTraceTipColor?: [number, number, number];
  /** Actual body zones covered by skinned submeshes (e.g. Bear Onepiece covers Hair+Hand+Foot only, NOT UpBody/LowBody!). */
  coveredParts?: string[];
  /** Per-hero KOG `m_FrameOffset<Hero>X/Y/Z` (cm in D3DX LH) for universal attached accessories. */
  frameOffsets?: Record<string, [number, number, number]>;
  /** Per-hero tailored GLBs (`ELSWORD_MODEL_NAME` .. `ELESIS_MODEL_NAME`, e.g. Modern Glasses, Leg Holster). */
  heroPaths?: Record<string, string>;
  /** Per-hero KOG `<HERO>_ITEM_SCALE_ROTATE` (`[sx, sy, sz, rxDeg, ryDeg, rzDeg]`) for universal accessories. */
  heroScaleRotates?: Record<string, [number, number, number, number, number, number]>;
  /** True when the extracted GLB(s) carry live KOG DirectX `.X` AnimationSet clips. */
  hasAnimation?: boolean;
  /** Exported glTF animation clip names on primary/secondary/hyper/FX GLBs. */
  animClips?: string[];
  /** True when an attached accessory/weapon uses its own internal self-skinned bone hierarchy (e.g. Jiggle_Bone wings/capes/tails). */
  selfSkinned?: boolean;
}

export interface GearManifest {
  schema_version: number;
  gear_count: number;
  unique_glb_files?: number;
  skinned_count: number;
  attached_count: number;
  animated_gear_count?: number;
  self_skinned_gear_count?: number;
  dual_model_count?: number;
  xet_swapped_count?: number;
  hyper_mesh_count?: number;
  attached_mesh_fx_count?: number;
  attached_particle_fx_count?: number;
  by_hero_counts?: Record<string, number>;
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
  secondaryNormalGroup: THREE.Object3D | null;
  secondaryHyperGroup: THREE.Object3D | null;
  glowHandles: GlowingMeshHandle[];
  particleEmitters: GearParticleEmitter[];
  mixers: THREE.AnimationMixer[];
  animClips: string[];
  isSelfSkinned: boolean;
  xetApplied: string | null;
  slashTraceColor: [number, number, number] | null;
  isDualModel: boolean;
}

const DEFAULT_PART_NAMES = new Set([
  "Hair",
  "Face",
  "UpBody",
  "LowBody",
  "Hand",
  "Foot",
  "Weapon",
  "Weapon2",
]);

const DEFAULT_PART_SUFFIX_RE = /^(Hair|Face|UpBody|LowBody|Hand|Foot|Weapon|Weapon2)_\d+$/;

/**
 * Resolves a character GLB scene node to its canonical default body/weapon part key.
 * Critically:
 *   - NEVER registers skeleton `Bone` nodes (Ara Han's `field_ara.glb` & `char_ara.glb` contain
 *     Bone #5 named `"Hair"` alongside SkinnedMesh #81 named `"Hair"`, which `THREE.GLTFLoader`
 *     deduplicates to `"Hair_1"`!).
 *   - NEVER registers inverted-hull outline sibling meshes (`userData.isElswordOutline`).
 *   - Matches BOTH exact names (`"Hair"`, `"UpBody"`) AND `GLTFLoader` deduplicated mesh names
 *     (`"Hair_1"`, `"UpBody_1"`, `"UpBody_2"`, etc.) on actual Mesh / mesh-bearing Group nodes.
 */
export function resolveDefaultBodyPartName(obj: THREE.Object3D): string | null {
  if ((obj as THREE.Bone).isBone) return null;
  if (obj.userData?.isElswordOutline) return null;
  const name = obj.name || "";
  let canonical: string | null = null;
  if (DEFAULT_PART_NAMES.has(name)) {
    canonical = name;
  } else {
    const m = DEFAULT_PART_SUFFIX_RE.exec(name);
    if (m) canonical = m[1];
  }
  if (!canonical) return null;

  if ((obj as THREE.Mesh).isMesh) {
    return canonical;
  }
  // Allow multi-primitive GLTF Groups (e.g. Raven's UpBody group) ONLY if they contain a real non-outline Mesh
  let hasRealMesh = false;
  obj.traverse((child) => {
    if (child !== obj && (child as THREE.Mesh).isMesh && !child.userData?.isElswordOutline) {
      hasRealMesh = true;
    }
  });
  return hasRealMesh ? canonical : null;
}

/** Converts extracted `dungeon_equip_manifest.json` items into canonical `GearManifestEntry` records (preserving `heroPaths` and dual-weapon `secondaryPath`). */
export function buildGearEntriesFromDungeonManifest(
  dungeonManifest: {
    readonly items: ReadonlyArray<{
      readonly itemId: number;
      readonly heroId: string;
      readonly equipPos: string;
      readonly glbPath: string | null;
      readonly heroPaths?: Record<string, string>;
      readonly secondaryPath?: string;
      readonly secondaryAttachBone?: string;
      readonly secondarySourceMesh?: string;
      readonly mode: "skinned" | "attached" | null;
      readonly attachBone: string;
      readonly sourceMesh: string | null;
      readonly bytes: number;
      readonly sha256: string | null;
    }>;
  }
): Record<string, GearManifestEntry> {
  const out: Record<string, GearManifestEntry> = {};
  for (const item of dungeonManifest.items) {
    if (!item.glbPath || !item.mode) continue;
    out[String(item.itemId)] = {
      path: item.glbPath,
      mode: item.mode,
      attachBone: item.attachBone,
      sourceMesh: item.sourceMesh ?? item.glbPath,
      heroId: item.heroId,
      equipPos: item.equipPos,
      bytes: item.bytes,
      sha256: item.sha256 ?? "",
      ...(item.heroPaths ? { heroPaths: item.heroPaths } : {}),
      ...(item.secondaryPath ? { secondaryPath: item.secondaryPath } : {}),
      ...(item.secondaryAttachBone ? { secondaryAttachBone: item.secondaryAttachBone } : {}),
      ...(item.secondarySourceMesh ? { secondarySourceMesh: item.secondarySourceMesh } : {}),
    };
  }
  return out;
}

export class EquipmentVisualManager {
  private readonly loader = new GLTFLoader();
  private readonly texLoader = new THREE.TextureLoader();
  private readonly shaderGlobals: ElswordShaderGlobals;
  private readonly maxAnisotropy: number;
  private baseUrl = "/staging/assets";
  private manifest: GearManifest | null = null;
  private readonly glbCache = new Map<string, ArrayBuffer>();
  private readonly inFlightFetches = new Map<string, Promise<ArrayBuffer | null>>();

  private elswordRoot: THREE.Object3D | null = null;
  private activeCharacterId = "elsword";
  private defaultWeaponBone = "Dummy1_Rhand";
  private supportsGearManifestSwap = true;
  private readonly bonesByName = new Map<string, THREE.Bone>();
  private readonly defaultParts = new Map<string, THREE.Object3D[]>();
  private readonly mounted = new Map<string, MountedVisual>();

  private lastEquipped: Partial<Record<EquipSlotId, InventoryItem>> = {};
  private previewOverlay: Partial<Record<EquipSlotId, InventoryItem>> | null = null;
  private syncSeq = 0;
  private isAwakened = false;
  private fxElapsed = 0;
  private weaponPoseHidden = false;
  private lastDefaultWeaponVisible = true;
  private lastDefaultWeapon2Visible = true;
  private preserveDefaultWeaponWhenEmpty = false;

  constructor(shaderGlobals: ElswordShaderGlobals, maxAnisotropy = 4) {
    this.shaderGlobals = shaderGlobals;
    this.maxAnisotropy = maxAnisotropy;
  }

  /**
   * When true (used by Lobby / Character Create turntable), keeps the character GLB's
   * built-in iconic `Weapon` / `Weapon2` visible whenever no 3D weapon replacement is equipped.
   */
  public setPreserveDefaultWeaponWhenEmpty(preserve: boolean): void {
    this.preserveDefaultWeaponWhenEmpty = preserve;
  }

  /**
   * Injects an already-fetched `GearManifest` (shared across Field + Lobby + Sparring stages)
   * to prevent duplicate 1.67 MB network fetches.
   */
  public setManifest(manifest: GearManifest, baseUrl = "/staging/assets"): void {
    this.baseUrl = baseUrl;
    this.manifest = manifest;
    this.manifestLoadPromise = Promise.resolve(manifest);
  }

  public getManifest(): GearManifest | null {
    return this.manifest;
  }

  /** Merges additional modular 3D GLB entries (e.g. extracted JoySwordCloud Dungeon/NPC Equipment) into the live manifest. */
  public mergeManifestEntries(entries: Record<string, GearManifestEntry>): void {
    if (!this.manifest) return;
    for (const [key, entry] of Object.entries(entries)) {
      this.manifest.items[key] = entry;
    }
  }

  private manifestLoadPromise: Promise<GearManifest | null> | null = null;

  async loadManifest(baseUrl = "/staging/assets"): Promise<GearManifest | null> {
    if (this.manifest) return this.manifest;
    if (this.manifestLoadPromise) return this.manifestLoadPromise;
    this.baseUrl = baseUrl;
    this.manifestLoadPromise = (async () => {
      try {
        const [gearResp, dungeonResp] = await Promise.all([
          fetch(`${baseUrl}/gear_manifest.json`),
          fetch(`${baseUrl}/dungeon_equip_manifest.json`).catch(() => null),
        ]);
        if (!gearResp.ok) {
          this.manifestLoadPromise = null;
          return null;
        }
        const loadedManifest = (await gearResp.json()) as GearManifest;
        if (dungeonResp?.ok) {
          try {
            const dm = await dungeonResp.json();
            if (dm && Array.isArray(dm.items)) {
              Object.assign(loadedManifest.items, buildGearEntriesFromDungeonManifest(dm));
            }
          } catch {
            /* ignore malformed optional dungeon manifest */
          }
        }
        // Publish merged manifest atomically ONLY after both gear_manifest & dungeon_equip_manifest are combined!
        this.manifest = loadedManifest;
        if (this.elswordRoot) {
          void this.syncEquipped(this.lastEquipped);
        }
        return this.manifest;
      } catch {
        this.manifestLoadPromise = null;
        return null;
      }
    })();
    return this.manifestLoadPromise;
  }

  public applyCharacterProfile(profile: CharacterRuntimeProfile): void {
    this.activeCharacterId = profile.id;
    this.defaultWeaponBone = profile.fx.weaponAttachBone || "Dummy1_Rhand";
    this.supportsGearManifestSwap = profile.capabilities.supportsGearManifestSwap;
    this.previewOverlay = null;
  }

  public setHeroContext(
    heroId: string,
    defaultWeaponBone = "Dummy1_Rhand",
    supportsGearManifestSwap = true
  ): void {
    this.activeCharacterId = heroId.trim().toLowerCase() || "elsword";
    this.defaultWeaponBone = defaultWeaponBone || "Dummy1_Rhand";
    this.supportsGearManifestSwap = supportsGearManifestSwap;
    this.previewOverlay = null;
  }

  /** Attaches to the loaded character GLB scene graph (bones + default body/weapon parts) for ANY of the 8 heroes. */
  attachCharacterRig(
    gltfScene: THREE.Object3D,
    profile?: CharacterRuntimeProfile | { heroId: string; weaponAttachBone?: string; supportsGearManifestSwap?: boolean },
    options?: { deferSync?: boolean }
  ): void {
    if (profile) {
      if ("fx" in profile) {
        this.activeCharacterId = profile.id;
        this.defaultWeaponBone = profile.fx.weaponAttachBone || "Dummy1_Rhand";
        this.supportsGearManifestSwap = profile.capabilities.supportsGearManifestSwap;
      } else {
        this.activeCharacterId = profile.heroId.trim().toLowerCase() || "elsword";
        this.defaultWeaponBone = profile.weaponAttachBone || "Dummy1_Rhand";
        this.supportsGearManifestSwap = profile.supportsGearManifestSwap ?? true;
      }
      this.previewOverlay = null;
    }
    this.clearAllMounted();
    this.bonesByName.clear();
    this.defaultParts.clear();

    const rootNode = gltfScene.getObjectByName("Elsword_Root") ?? gltfScene;
    this.elswordRoot = rootNode;

    gltfScene.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        this.bonesByName.set(obj.name.toLowerCase(), obj as THREE.Bone);
      }
      const partName = resolveDefaultBodyPartName(obj);
      if (partName) {
        const list = this.defaultParts.get(partName);
        if (list) list.push(obj);
        else this.defaultParts.set(partName, [obj]);
      }
    });

    if (!options?.deferSync && this.manifest && this.supportsGearManifestSwap) {
      void this.syncEquipped(this.lastEquipped);
    }
  }

  /**
   * Pre-warms all GLB `ArrayBuffer`s required for `equipped` on `heroId` into `this.glbCache`
   * off-scene (while a previous hero remains visible on stage), enabling zero-flicker atomic swaps.
   */
  public async preloadEquippedGlbs(
    equipped: Partial<Record<EquipSlotId, InventoryItem>>,
    heroId?: string
  ): Promise<void> {
    if (!this.manifest) return;
    const targetHero = (heroId ?? this.activeCharacterId).trim().toLowerCase() || "elsword";
    const paths = new Set<string>();
    const collectItem = (item: InventoryItem | undefined): void => {
      if (!item || !this.manifest) return;
      let entry: GearManifestEntry | undefined;
      if (item.productId !== undefined) {
        entry = this.manifest.items[String(item.productId)];
      }
      if (!entry) {
        entry = this.manifest.items[item.id];
      }
      if (!entry) return;
      if (entry.heroId && entry.heroId !== "all" && entry.heroId !== targetHero) return;
      const primary = entry.heroPaths?.[targetHero] ?? entry.path;
      if (primary) paths.add(primary);
      if (entry.secondaryPath) paths.add(entry.secondaryPath);
      if (entry.hyperPath) paths.add(entry.hyperPath);
      if (entry.secondaryHyperPath) paths.add(entry.secondaryHyperPath);
      for (const am of entry.attachedMeshes ?? []) {
        if (am.path) paths.add(am.path);
      }
      for (const ap of entry.attachedParticles ?? []) {
        if (ap.meshPath) paths.add(ap.meshPath);
      }
    };
    for (const item of Object.values(equipped)) {
      collectItem(item);
    }
    if (paths.size === 0) return;
    await Promise.all(Array.from(paths, (p) => this.fetchGlb(p)));
  }

  /** Temporarily overlays Cash Shop Try-On items onto the active hero without mutating Bag/Equipped state. */
  async setPreviewOverlay(preview: Partial<Record<EquipSlotId, InventoryItem>> | null): Promise<void> {
    this.previewOverlay = preview ? { ...preview } : null;
    await this.syncEquipped(this.lastEquipped);
  }

  async clearPreviewOverlay(): Promise<void> {
    if (!this.previewOverlay) return;
    this.previewOverlay = null;
    await this.syncEquipped(this.lastEquipped);
  }

  public isEntryCompatibleWithActiveHero(entry: GearManifestEntry): boolean {
    if (!entry.heroId || entry.heroId === "all") return true;
    return entry.heroId === this.activeCharacterId;
  }

  private resolveGearKey(item: InventoryItem | undefined): { key: string; entry: GearManifestEntry } | null {
    if (!item || !this.manifest) return null;
    if (item.productId !== undefined) {
      const pidKey = String(item.productId);
      const hit = this.manifest.items[pidKey];
      if (hit && this.isEntryCompatibleWithActiveHero(hit)) {
        return { key: pidKey, entry: hit };
      }
    }
    const idHit = this.manifest.items[item.id];
    if (idHit && this.isEntryCompatibleWithActiveHero(idHit)) {
      return { key: item.id, entry: idHit };
    }
    // Self-healing fallback for stale/legacy persisted `wish_deq_*` items (or combat `backup_sword`)
    // whose old itemId was superseded by 100% 3D-mesh-verified dungeon equipment:
    // deterministically resolve to a real hero-compatible 3D GLB for the exact same equipment slot!
    if (
      item.equipSlot &&
      (item.id.startsWith("wish_deq_") || item.id === "backup_sword") &&
      !item.id.startsWith("starter_")
    ) {
      const slotToEquipPos: Partial<Record<EquipSlotId, string>> = {
        weapon: "EP_WEAPON_HAND",
        top: "EP_DEFENCE_BODY",
        bottom: "EP_DEFENCE_LEG",
        gloves: "EP_DEFENCE_HAND",
        shoes: "EP_DEFENCE_FOOT",
      };
      const wantPos = slotToEquipPos[item.equipSlot];
      if (wantPos) {
        const candidates: Array<{ key: string; entry: GearManifestEntry }> = [];
        for (const [k, entry] of Object.entries(this.manifest.items)) {
          if (entry.equipPos !== wantPos) continue;
          if (!entry.path.startsWith("dungeon_equip/")) continue;
          if (!this.isEntryCompatibleWithActiveHero(entry)) continue;
          candidates.push({ key: k, entry });
        }
        if (candidates.length > 0) {
          const seed = Math.abs(item.productId ?? item.name.length);
          return candidates[seed % candidates.length];
        }
      }
    }
    return null;
  }

  private async fetchGlb(relPath: string): Promise<ArrayBuffer | null> {
    if (!relPath) return null;
    const cached = this.glbCache.get(relPath);
    if (cached) return cached;
    const existing = this.inFlightFetches.get(relPath);
    if (existing) return existing;
    const req = (async () => {
      try {
        const resp = await fetch(`${this.baseUrl}/${relPath}`);
        if (!resp.ok) return null;
        const buf = await resp.arrayBuffer();
        this.glbCache.set(relPath, buf);
        return buf;
      } catch {
        return null;
      } finally {
        this.inFlightFetches.delete(relPath);
      }
    })();
    this.inFlightFetches.set(relPath, req);
    return req;
  }

  private async parseGlbOffScene(buf: ArrayBuffer | null): Promise<GLTF | null> {
    if (!buf) return null;
    try {
      return await this.loader.parseAsync(buf.slice(0), "");
    } catch {
      return null;
    }
  }

  private disposeParsedGltf(gltf: GLTF | null): void {
    if (!gltf?.scene) return;
    disposeShadedObjectTree(gltf.scene);
  }

  private disposeObject(obj: THREE.Object3D): void {
    disposeShadedObjectTree(obj);
  }

  private disposeMountedVisual(mv: MountedVisual): void {
    for (const mixer of mv.mixers) {
      mixer.stopAllAction();
      mixer.uncacheRoot(mixer.getRoot());
    }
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

  /** Detaches from the current character rig & disposes mounted visuals while keeping manifest and GLB cache warm. */
  public detachCharacterRig(): void {
    this.syncSeq += 1;
    this.clearAllMounted();
    this.elswordRoot = null;
    this.bonesByName.clear();
    this.defaultParts.clear();
  }

  /** Cleanly unmounts all 3D gear meshes, mixers, glow handles, and particle emitters without discarding cached GLB buffers. */
  public dispose(): void {
    this.detachCharacterRig();
  }

  private unmountSlot(slotKey: string): void {
    const existing = this.mounted.get(slotKey);
    if (!existing) return;
    this.disposeMountedVisual(existing);
    this.mounted.delete(slotKey);
  }

  private setDefaultPartVisible(name: string, visible: boolean): void {
    const parts = this.defaultParts.get(name);
    if (!parts) return;
    for (const part of parts) {
      part.visible = visible;
      syncLinkedOutlineVisibility(part);
    }
  }

  private attachGearAnimationMixer(
    root: THREE.Object3D,
    clips: readonly THREE.AnimationClip[],
    mixers: THREE.AnimationMixer[],
    animClips: string[]
  ): void {
    const clip = selectGearAnimationClip(clips);
    if (!clip) return;
    const mixer = new THREE.AnimationMixer(root);
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.reset().play();
    // Snap to keyframe 0 immediately so newly equipped animated wings/capes/drones never flash rest pose
    mixer.update(0);
    mixers.push(mixer);
    const label = clip.name || "Normal";
    if (!animClips.includes(label)) {
      animClips.push(label);
    }
  }

  private applyHeroAttachmentTransform(group: THREE.Object3D, entry: GearManifestEntry): void {
    const heroOff = entry.frameOffsets?.[this.activeCharacterId];
    if (heroOff) {
      group.position.set(heroOff[0], heroOff[1], -heroOff[2]);
    }
    const sr = entry.heroScaleRotates?.[this.activeCharacterId];
    if (sr) {
      const [sx, sy, sz, rx, ry, rz] = sr;
      group.scale.set(
        Number.isFinite(sx) && Math.abs(sx) > 1e-3 ? sx : 1,
        Number.isFinite(sy) && Math.abs(sy) > 1e-3 ? sy : 1,
        Number.isFinite(sz) && Math.abs(sz) > 1e-3 ? sz : 1
      );
      const degToRad = Math.PI / 180;
      // Exact KOG X2Eqip.cpp D3DXMatrixRotationYawPitchRoll(ry, rx, rz) LH -> Three.js RH parity:
      // C * (Rz(rz) * Rx(rx) * Ry(ry))^T * C = Ry_RH(-ry) * Rx_RH(-rx) * Rz_RH(+rz) == Euler(-rx, -ry, +rz, "YXZ")
      group.rotation.set(-rx * degToRad, -ry * degToRad, rz * degToRad, "YXZ");
    }
  }

  /**
   * Resolves the exact parent node for KOG `ATTACHED_MESH` & `ATTACHED_PARTICLE` entries
   * matching `CX2Eqip::LoadAttached` / `CX2Eqip::AttachParticle`:
   *   - For `attached` gear (`UT_ATTACH_ANIM` / `UT_ATTACH_NORMAL`), search the gear's own internal
   *     frame hierarchy first (e.g. `Box01`, `Dummy01`, `Dummy02`, Eve `i=1` secondary drone) so FX
   *     inherit both internal gear animation AND `applyHeroAttachmentTransform`; fall back to a
   *     matching hero bone or `normalGroup` itself.
   *   - For `skinned` gear (`UT_SKIN`), resolve directly on the hero skeleton.
   */
  private resolveAttachedFxParent(
    boneName: string,
    mode: "skinned" | "attached",
    normalGroup: THREE.Object3D | null,
    secondaryNormalGroup: THREE.Object3D | null,
    layerIndex: number,
    fallbackHeroBone?: string
  ): THREE.Object3D {
    const findInSubtree = (root: THREE.Object3D | null, target: string): THREE.Object3D | null => {
      if (!root || !target) return null;
      const needle = target.toLowerCase();
      let found: THREE.Object3D | null = null;
      root.traverse((obj) => {
        if (!found && obj.name && obj.name.toLowerCase() === needle) {
          found = obj;
        }
      });
      return found;
    };

    if (mode === "attached") {
      if (this.activeCharacterId === "eve" && layerIndex === 1 && secondaryNormalGroup) {
        const hitSec = findInSubtree(secondaryNormalGroup, boneName);
        if (hitSec) return hitSec;
        return secondaryNormalGroup;
      }
      if (normalGroup) {
        const hitPrimary = findInSubtree(normalGroup, boneName);
        if (hitPrimary) return hitPrimary;
      }
      if (secondaryNormalGroup) {
        const hitSec = findInSubtree(secondaryNormalGroup, boneName);
        if (hitSec) return hitSec;
      }
      if (boneName) {
        const heroBone = this.bonesByName.get(boneName.toLowerCase());
        if (heroBone) return heroBone;
      }
      if (normalGroup) return normalGroup;
    }
    return this.resolveTargetBone(boneName, fallbackHeroBone);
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

    // Merge live Cash Shop Try-On Preview overlay on top of equipped wardrobe
    const effective: Partial<Record<EquipSlotId, InventoryItem>> = { ...equipped };
    if (this.previewOverlay) {
      const previewHasBodyPart = Boolean(
        this.previewOverlay.costume_top ||
          this.previewOverlay.costume_bottom ||
          this.previewOverlay.costume_gloves ||
          this.previewOverlay.costume_shoes
      );
      if (previewHasBodyPart && !this.previewOverlay.costume_suit) {
        delete effective.costume_suit;
      }
      Object.assign(effective, this.previewOverlay);
    }

    interface DesiredMount {
      slotKey: string;
      item: InventoryItem;
      gearKey: string;
      entry: GearManifestEntry;
    }
    const desired = new Map<string, DesiredMount>();
    const hiddenDefaults = new Set<string>();

    // Weapon priority: Costume Weapon > Combat Weapon > Bare-handed
    const costumeWeapon = effective.costume_weapon;
    const combatWeapon = effective.weapon;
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
      hiddenDefaults.add("Weapon2");
    } else if (combatWeapon && combatWeaponGear) {
      desired.set("weapon_visual", {
        slotKey: "weapon_visual",
        item: combatWeapon,
        gearKey: combatWeaponGear.key,
        entry: combatWeaponGear.entry,
      });
      hiddenDefaults.add("Weapon");
      hiddenDefaults.add("Weapon2");
    } else if (!costumeWeapon && !combatWeapon && !this.preserveDefaultWeaponWhenEmpty) {
      hiddenDefaults.add("Weapon");
      hiddenDefaults.add("Weapon2");
    }

    // One-Piece Costume Suit: honor exact geometry-derived `coveredParts` so partial suits
    // (e.g. Polar Bear hood+paws+feet) keep torso/legs visible while full hooded suits (e.g. Rudolph)
    // cleanly hide default Hair without clipping!
    const suitItem = effective.costume_suit;
    const suitGear = this.resolveGearKey(suitItem);
    const suitCovered = new Set<string>(
      suitItem && suitGear
        ? suitGear.entry.coveredParts && suitGear.entry.coveredParts.length > 0
          ? suitGear.entry.coveredParts
          : ["UpBody", "LowBody", "Hand", "Foot"]
        : []
    );
    if (suitItem && suitGear) {
      desired.set("suit_visual", {
        slotKey: "suit_visual",
        item: suitItem,
        gearKey: suitGear.key,
        entry: suitGear.entry,
      });
      for (const part of suitCovered) {
        hiddenDefaults.add(part);
      }
    }

    const bodySlots: readonly [EquipSlotId, EquipSlotId | null, string][] = [
      ["costume_top", "top", "UpBody"],
      ["costume_bottom", "bottom", "LowBody"],
      ["costume_gloves", "gloves", "Hand"],
      ["costume_shoes", "shoes", "Foot"],
    ];
    for (const [cosSlot, eqSlot, defName] of bodySlots) {
      // Skip if already covered by One-Piece Suit OR by a full-body EP_DEFENCE_BODY suit (e.g. Luto's Illusion)!
      if (suitCovered.has(defName) || hiddenDefaults.has(defName)) continue;
      const cosItem = effective[cosSlot];
      const eqItem = eqSlot ? effective[eqSlot] : undefined;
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
        if (cosGear.entry.coveredParts) {
          for (const extraPart of cosGear.entry.coveredParts) {
            hiddenDefaults.add(extraPart);
          }
        }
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

    // Hair (Costume Hair slot — skipped when a full-hooded Suit or full-body costume already covers Hair)
    const hairItem = effective.costume_hair;
    const hairGear = this.resolveGearKey(hairItem);
    if (hairItem && hairGear && !suitCovered.has("Hair") && !hiddenDefaults.has("Hair")) {
      desired.set("Hair", {
        slotKey: "Hair",
        item: hairItem,
        gearKey: hairGear.key,
        entry: hairGear.entry,
      });
      hiddenDefaults.add("Hair");
    }

    // Accessories (all 8 equipped 3D accessory slots & particle-only accessories render simultaneously!)
    for (const accSlot of ACCESSORY_SLOT_IDS) {
      const accItem = effective[accSlot];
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

    // ATOMIC DOUBLE-BUFFERED SWAP PROTOCOL (ZERO MISSING-ASSET FRAMES!):
    // Phase 1: Identify ONLY slots whose gearKey changed or is newly added.
    //          NEVER unmount existing worn pieces or hide/show default parts until ALL replacement
    //          GLBs are fetched AND parsed off-scene in parallel!
    const toLoad = Array.from(desired.values()).filter((d) => {
      const existing = this.mounted.get(d.slotKey);
      return !existing || existing.gearKey !== d.gearKey;
    });

    interface ParsedSwapBundle {
      d: DesiredMount;
      mainGltf: GLTF | null;
      secGltf: GLTF | null;
      hyperGltf: GLTF | null;
      secHyperGltf: GLTF | null;
      fxGltfs: (GLTF | null)[];
      pMeshGltfs: (GLTF | null)[];
    }

    let parsedItems: ParsedSwapBundle[] = [];
    if (toLoad.length > 0) {
      // Fetch AND parse every GLB off-scene in parallel so old pieces remain 100% visible until ready!
      parsedItems = await Promise.all(
        toLoad.map(async (d): Promise<ParsedSwapBundle> => {
          const primaryPath = d.entry.heroPaths?.[this.activeCharacterId] ?? d.entry.path;
          const [mainBuf, secBuf, hyperBuf, secHyperBuf, fxBufs, pMeshBufs] = await Promise.all([
            this.fetchGlb(primaryPath),
            d.entry.secondaryPath ? this.fetchGlb(d.entry.secondaryPath) : Promise.resolve(null),
            d.entry.hyperPath ? this.fetchGlb(d.entry.hyperPath) : Promise.resolve(null),
            d.entry.secondaryHyperPath ? this.fetchGlb(d.entry.secondaryHyperPath) : Promise.resolve(null),
            Promise.all((d.entry.attachedMeshes ?? []).map((am) => this.fetchGlb(am.path))),
            Promise.all(
              (d.entry.attachedParticles ?? []).map((ap) =>
                ap.meshPath ? this.fetchGlb(ap.meshPath) : Promise.resolve(null)
              )
            ),
          ]);
          const [mainGltf, secGltf, hyperGltf, secHyperGltf, fxGltfs, pMeshGltfs] = await Promise.all([
            this.parseGlbOffScene(mainBuf),
            this.parseGlbOffScene(secBuf),
            this.parseGlbOffScene(hyperBuf),
            this.parseGlbOffScene(secHyperBuf),
            Promise.all(fxBufs.map((b) => this.parseGlbOffScene(b))),
            Promise.all(pMeshBufs.map((b) => this.parseGlbOffScene(b))),
          ]);
          return { d, mainGltf, secGltf, hyperGltf, secHyperGltf, fxGltfs, pMeshGltfs };
        })
      );

      // If superseded by a newer click/swap, dispose unused off-scene parses cleanly without touching the live hero!
      if (seq !== this.syncSeq || !this.elswordRoot) {
        for (const item of parsedItems) {
          this.disposeParsedGltf(item.mainGltf);
          this.disposeParsedGltf(item.secGltf);
          this.disposeParsedGltf(item.hyperGltf);
          this.disposeParsedGltf(item.secHyperGltf);
          for (const g of item.fxGltfs) this.disposeParsedGltf(g);
          for (const g of item.pMeshGltfs) this.disposeParsedGltf(g);
        }
        return;
      }
    }

    // Phase 2: SYNCHRONOUS, ZERO-AWAIT SINGLE-FRAME ATOMIC COMMIT!
    // Unmount replaced/removed slots, mount all parsed replacements, and update default part visibility
    // in one uninterrupted synchronous block -> ZERO frames with bald heads, missing torsos, or gaps!
    for (const [slotKey, mv] of Array.from(this.mounted.entries())) {
      const want = desired.get(slotKey);
      if (!want || want.gearKey !== mv.gearKey) {
        this.unmountSlot(slotKey);
      }
    }

    const restoreHiddenForFailed = (d: DesiredMount): void => {
      if (d.slotKey === "weapon_visual") {
        hiddenDefaults.delete("Weapon");
        hiddenDefaults.delete("Weapon2");
      } else if (d.slotKey === "suit_visual") {
        for (const p of suitCovered) hiddenDefaults.delete(p);
      } else {
        hiddenDefaults.delete(d.slotKey);
        if (d.entry.coveredParts) {
          for (const extra of d.entry.coveredParts) hiddenDefaults.delete(extra);
        }
      }
    };

    for (const { d, mainGltf, secGltf, hyperGltf, secHyperGltf, fxGltfs, pMeshGltfs } of parsedItems) {
      const hasAnyPayload =
        Boolean(mainGltf) ||
        Boolean(secGltf) ||
        fxGltfs.some(Boolean) ||
        (d.entry.attachedParticles && d.entry.attachedParticles.length > 0);
      if (!hasAnyPayload) {
        restoreHiddenForFailed(d);
        continue;
      }

      try {
        const mountedObjects: THREE.Object3D[] = [];
        const glowHandles: GlowingMeshHandle[] = [];
        const particleEmitters: GearParticleEmitter[] = [];
        const mixers: THREE.AnimationMixer[] = [];
        const animClips: string[] = [];
        let isSelfSkinned = Boolean(d.entry.selfSkinned);
        let normalGroup: THREE.Object3D | null = null;
        let hyperGroup: THREE.Object3D | null = null;
        let secondaryNormalGroup: THREE.Object3D | null = null;
        let secondaryHyperGroup: THREE.Object3D | null = null;
        let totalVerts = 0;
        let targetBoneName = d.entry.attachBone || "Elsword_Root";

        // 1. Mount primary mesh (skinned costume bound to THIS hero's skeleton, or bone-attached weapon/accessory)
        if (mainGltf) {
          const gltf = mainGltf;

          if (d.entry.mode === "skinned") {
            targetBoneName = "Elsword_Root";
            const skinnedMeshes: THREE.SkinnedMesh[] = [];
            const fallbackRigidMeshes: THREE.Mesh[] = [];
            gltf.scene.traverse((obj) => {
              if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
                skinnedMeshes.push(obj as THREE.SkinnedMesh);
              } else if ((obj as THREE.Mesh).isMesh) {
                fallbackRigidMeshes.push(obj as THREE.Mesh);
              }
            });
            const fallbackBone =
              this.bonesByName.get("bip01_spine1") ??
              this.bonesByName.get("bip01_pelvis") ??
              (this.bonesByName.values().next().value as THREE.Bone | undefined);
            for (const sm of skinnedMeshes) {
              const mappedBones = sm.skeleton.bones.map(
                (b) => this.bonesByName.get(b.name.toLowerCase()) ?? fallbackBone ?? b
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
            if (skinnedMeshes.length === 0 && fallbackRigidMeshes.length > 0) {
              const attachB = this.resolveTargetBone(
                d.slotKey === "Hair" ? "Bip01_Head" : "Bip01_Spine1"
              );
              const rGroup = new THREE.Group();
              rGroup.name = `EquippedFallback_${d.slotKey}_${d.gearKey}`;
              for (const rm of fallbackRigidMeshes) {
                rm.frustumCulled = false;
                totalVerts += rm.geometry.attributes.position?.count ?? 0;
                applyElswordCharacterShader(
                  rm,
                  this.shaderGlobals,
                  `${d.slotKey} ${d.item.name}`,
                  this.maxAnisotropy
                );
              }
              rGroup.add(gltf.scene);
              attachB.add(rGroup);
              mountedObjects.push(rGroup);
            }
          } else {
            const targetBone = this.resolveTargetBone(d.entry.attachBone || this.defaultWeaponBone);
            targetBoneName = targetBone.name;
            const group = new THREE.Group();
            group.name = `Equipped_${d.slotKey}_${d.gearKey}`;
            this.applyHeroAttachmentTransform(group, d.entry);
            const attachedMeshes: THREE.Mesh[] = [];
            gltf.scene.traverse((obj) => {
              const m = obj as THREE.Mesh;
              if (m.isMesh) {
                m.frustumCulled = false;
                if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
                  isSelfSkinned = true;
                }
                totalVerts += m.geometry.attributes.position?.count ?? 0;
                attachedMeshes.push(m);
              }
            });
            group.add(gltf.scene);
            targetBone.add(group);
            group.updateMatrixWorld(true);
            for (const m of attachedMeshes) {
              applyElswordCharacterShader(
                m,
                this.shaderGlobals,
                `${d.slotKey} ${d.item.name}`,
                this.maxAnisotropy
              );
            }
            this.attachGearAnimationMixer(gltf.scene, gltf.animations, mixers, animClips);
            mountedObjects.push(group);
            normalGroup = group;
          }
        }

        // 1b. Mount dual-model secondary mesh (e.g. Eve Remy drone on Dummy2_Lhand, dual arm bracelets!)
        if (secGltf) {
          const sGltf = secGltf;
          const secBone = this.resolveTargetBone(d.entry.secondaryAttachBone || "Dummy2_Lhand");
          const sGroup = new THREE.Group();
          sGroup.name = `EquippedSec_${d.slotKey}_${d.gearKey}`;
          this.applyHeroAttachmentTransform(sGroup, d.entry);
          const secMeshes: THREE.Mesh[] = [];
          sGltf.scene.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (m.isMesh) {
              m.frustumCulled = false;
              if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
                isSelfSkinned = true;
              }
              totalVerts += m.geometry.attributes.position?.count ?? 0;
              secMeshes.push(m);
            }
          });
          sGroup.add(sGltf.scene);
          secBone.add(sGroup);
          sGroup.updateMatrixWorld(true);
          for (const m of secMeshes) {
            applyElswordCharacterShader(
              m,
              this.shaderGlobals,
              `${d.slotKey} ${d.item.name} Secondary`,
              this.maxAnisotropy
            );
          }
          this.attachGearAnimationMixer(sGltf.scene, sGltf.animations, mixers, animClips);
          mountedObjects.push(sGroup);
          secondaryNormalGroup = sGroup;
        }

        // 2. Mount real KOG `m_bCanHyperMode` Awakening mesh (`Hyper_Mesh_*`)
        if (hyperGltf) {
          const hGltf = hyperGltf;
          const targetBone = this.resolveTargetBone(d.entry.attachBone || this.defaultWeaponBone);
          const hGroup = new THREE.Group();
          hGroup.name = `HyperEquipped_${d.slotKey}_${d.gearKey}`;
          this.applyHeroAttachmentTransform(hGroup, d.entry);
          const hMeshes: THREE.Mesh[] = [];
          hGltf.scene.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (m.isMesh) {
              m.frustumCulled = false;
              if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
                isSelfSkinned = true;
              }
              hMeshes.push(m);
            }
          });
          hGroup.add(hGltf.scene);
          targetBone.add(hGroup);
          hGroup.updateMatrixWorld(true);
          for (const m of hMeshes) {
            applyElswordCharacterShader(
              m,
              this.shaderGlobals,
              `${d.slotKey} ${d.item.name}`,
              this.maxAnisotropy
            );
          }
          this.attachGearAnimationMixer(hGltf.scene, hGltf.animations, mixers, animClips);
          hGroup.visible = this.isAwakened;
          if (normalGroup) {
            normalGroup.visible = !this.isAwakened;
          }
          mountedObjects.push(hGroup);
          hyperGroup = hGroup;
        }

        if (secHyperGltf) {
          const shGltf = secHyperGltf;
          const secBone = this.resolveTargetBone(d.entry.secondaryAttachBone || "Dummy2_Lhand");
          const shGroup = new THREE.Group();
          shGroup.name = `HyperEquippedSec_${d.slotKey}_${d.gearKey}`;
          this.applyHeroAttachmentTransform(shGroup, d.entry);
          const shMeshes: THREE.Mesh[] = [];
          shGltf.scene.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (m.isMesh) {
              m.frustumCulled = false;
              if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
                isSelfSkinned = true;
              }
              shMeshes.push(m);
            }
          });
          shGroup.add(shGltf.scene);
          secBone.add(shGroup);
          shGroup.updateMatrixWorld(true);
          for (const m of shMeshes) {
            applyElswordCharacterShader(
              m,
              this.shaderGlobals,
              `${d.slotKey} ${d.item.name} Secondary`,
              this.maxAnisotropy
            );
          }
          this.attachGearAnimationMixer(shGltf.scene, shGltf.animations, mixers, animClips);
          shGroup.visible = this.isAwakened;
          if (secondaryNormalGroup) {
            secondaryNormalGroup.visible = !this.isAwakened;
          }
          mountedObjects.push(shGroup);
          secondaryHyperGroup = shGroup;
        }

        // 3. Mount real KOG `ATTACHED_MESH` / `m_AttachedMeshList` layers (glowing plasma blades + solid jiggle sub-equips!)
        const amSpecs = d.entry.attachedMeshes ?? [];
        for (let i = 0; i < amSpecs.length; i++) {
          const spec = amSpecs[i];
          const fGltf = fxGltfs[i];
          if (!fGltf) continue;
          const fxParent = this.resolveAttachedFxParent(
            spec.bone,
            d.entry.mode,
            normalGroup,
            secondaryNormalGroup,
            spec.layerIndex ?? i,
            d.entry.attachBone
          );
          if (spec.blend === "solid") {
            const subGroup = new THREE.Group();
            subGroup.name = `GearSolidSub_${spec.layerIndex ?? i}`;
            const subMeshes: THREE.Mesh[] = [];
            fGltf.scene.traverse((obj) => {
              const m = obj as THREE.Mesh;
              if (m.isMesh) {
                m.frustumCulled = false;
                if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
                  isSelfSkinned = true;
                }
                totalVerts += m.geometry.attributes.position?.count ?? 0;
                subMeshes.push(m);
              }
            });
            subGroup.add(fGltf.scene);
            fxParent.add(subGroup);
            subGroup.updateMatrixWorld(true);
            for (const m of subMeshes) {
              applyElswordCharacterShader(
                m,
                this.shaderGlobals,
                `${d.slotKey} ${d.item.name} SubEquip`,
                this.maxAnisotropy
              );
            }
            this.attachGearAnimationMixer(fGltf.scene, fGltf.animations, mixers, animClips);
            mountedObjects.push(subGroup);
          } else {
            const handle = buildGlowingAttachedMesh(
              fGltf.scene,
              spec.layerIndex,
              spec.blend === "alpha" ? "alpha" : "additive"
            );
            this.attachGearAnimationMixer(fGltf.scene, fGltf.animations, mixers, animClips);
            fxParent.add(handle.group);
            glowHandles.push(handle);
          }
        }

        // 4. Mount real KOG `ATTACHED_PARTICLE` emitters (`PT_3D_PLANE` & `PT_MESH` wisps)
        const apSpecs = d.entry.attachedParticles ?? [];
        this.texLoader.setCrossOrigin("anonymous");
        for (let i = 0; i < apSpecs.length; i++) {
          const spec = apSpecs[i];
          const pBone = this.resolveAttachedFxParent(
            spec.bone,
            d.entry.mode,
            normalGroup,
            secondaryNormalGroup,
            i,
            d.entry.attachBone || "Bip01_Spine1"
          );
          const tex = spec.texturePath
            ? this.texLoader.load(
                resolveCdnAssetUrl(`${this.baseUrl}/${spec.texturePath}`),
                (loaded) => {
                  loaded.needsUpdate = true;
                }
              )
            : null;
          let pMeshScene: THREE.Group | null = null;
          const pGltf = pMeshGltfs[i];
          if (pGltf) {
            pMeshScene = pGltf.scene;
            this.attachGearAnimationMixer(pGltf.scene, pGltf.animations, mixers, animClips);
          }
          const attachedToExactBone =
            Boolean(spec.bone) && pBone.name.toLowerCase() === spec.bone.toLowerCase();
          const emitter = new GearParticleEmitter(spec, tex, pMeshScene, attachedToExactBone);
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
            secondaryNormalGroup,
            secondaryHyperGroup,
            glowHandles,
            particleEmitters,
            mixers,
            animClips,
            isSelfSkinned,
            xetApplied: d.entry.xet ?? null,
            slashTraceColor: d.entry.slashTraceColor ?? null,
            isDualModel: Boolean(secondaryNormalGroup),
          });
        } else {
          restoreHiddenForFailed(d);
        }
      } catch (err) {
        restoreHiddenForFailed(d);
        console.warn(`[GEAR] Failed to mount 3D gear ${d.entry.path}:`, err);
      }
    }

    this.lastDefaultWeaponVisible = !hiddenDefaults.has("Weapon");
    this.lastDefaultWeapon2Visible = !hiddenDefaults.has("Weapon2");
    for (const partName of ["Hair", "UpBody", "LowBody", "Hand", "Foot", "Weapon", "Weapon2"]) {
      const wantVis =
        this.weaponPoseHidden && (partName === "Weapon" || partName === "Weapon2")
          ? false
          : !hiddenDefaults.has(partName);
      this.setDefaultPartVisible(partName, wantVis);
    }
    this.applyWeaponPoseVisibility();
    this.elswordRoot.updateMatrixWorld(true);
  }

  /** Temporarily hides equipped/default weapon meshes during seated/emote/dance poses without mutating Inventory. */
  public setWeaponPoseHidden(hidden: boolean): void {
    if (this.weaponPoseHidden === hidden) return;
    this.weaponPoseHidden = hidden;
    this.setDefaultPartVisible("Weapon", hidden ? false : this.lastDefaultWeaponVisible);
    this.setDefaultPartVisible("Weapon2", hidden ? false : this.lastDefaultWeapon2Visible);
    this.applyWeaponPoseVisibility();
  }

  private applyWeaponPoseVisibility(): void {
    const wep = this.mounted.get("weapon_visual");
    if (!wep) return;
    if (this.weaponPoseHidden) {
      for (const obj of wep.objects) obj.visible = false;
      for (const gh of wep.glowHandles) gh.group.visible = false;
      for (const em of wep.particleEmitters) em.root.visible = false;
    } else {
      for (const obj of wep.objects) {
        if (obj === wep.hyperGroup || obj === wep.secondaryHyperGroup) {
          obj.visible = this.isAwakened;
        } else if (obj === wep.normalGroup || obj === wep.secondaryNormalGroup) {
          obj.visible = !(this.isAwakened && (wep.hyperGroup || wep.secondaryHyperGroup));
        } else {
          obj.visible = true;
        }
      }
      for (const gh of wep.glowHandles) gh.group.visible = true;
      for (const em of wep.particleEmitters) em.root.visible = true;
    }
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
      if (hyperChanged) {
        const suppressWep = this.weaponPoseHidden && mv.slotKey === "weapon_visual";
        if (mv.hyperGroup && mv.normalGroup) {
          mv.hyperGroup.visible = suppressWep ? false : awakened;
          mv.normalGroup.visible = suppressWep ? false : !awakened;
        }
        if (mv.secondaryHyperGroup && mv.secondaryNormalGroup) {
          mv.secondaryHyperGroup.visible = suppressWep ? false : awakened;
          mv.secondaryNormalGroup.visible = suppressWep ? false : !awakened;
        }
      }
      for (let i = 0; i < mv.mixers.length; i++) {
        mv.mixers[i].update(dt);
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

  /** Deterministic fingerprint of live animated gear bone/node transforms to verify live motion over time. */
  private sampleMixerMotionFingerprint(mixers: THREE.AnimationMixer[]): number {
    let acc = 0;
    for (let i = 0; i < mixers.length; i++) {
      const root = mixers[i].getRoot() as THREE.Object3D | null;
      if (!root) continue;
      root.traverse((obj) => {
        acc +=
          obj.position.x * 1.13 +
          obj.position.y * 2.27 +
          obj.position.z * 3.41 +
          obj.quaternion.x * 17.3 +
          obj.quaternion.y * 29.7 +
          obj.quaternion.z * 43.1 +
          obj.scale.x * 5.1;
      });
    }
    return Math.round(acc * 10000) / 10000;
  }

  /** Diagnostic snapshot for automated verification & telemetry inspection. */
  getActiveVisualSummary(): {
    activeCharacterId: string;
    previewActive: boolean;
    manifestGearCount: number;
    awakenedHyperMode: boolean;
    activeSlashTraceColor: [number, number, number] | null;
    animatedSlots: number;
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
        animMixerCount: number;
        animClips: string[];
        selfSkinned: boolean;
        animMotionFingerprint: number;
        hasHyperMesh: boolean;
        hyperVisible: boolean;
        isDualModel: boolean;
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
        animMixerCount: number;
        animClips: string[];
        selfSkinned: boolean;
        animMotionFingerprint: number;
        hasHyperMesh: boolean;
        hyperVisible: boolean;
        isDualModel: boolean;
      }
    > = {};
    let animatedSlots = 0;
    for (const [k, v] of this.mounted.entries()) {
      if (v.mixers.length > 0) animatedSlots += 1;
      mountedSlots[k] = {
        itemName: v.itemName,
        sourceMesh: v.sourceMesh,
        mode: v.mode,
        bone: v.bone,
        verts: v.verts,
        xetApplied: v.xetApplied,
        glowLayers: v.glowHandles.length,
        particleEmitters: v.particleEmitters.length,
        animMixerCount: v.mixers.length,
        animClips: [...v.animClips],
        selfSkinned: v.isSelfSkinned,
        animMotionFingerprint: v.mixers.length > 0 ? this.sampleMixerMotionFingerprint(v.mixers) : 0,
        hasHyperMesh: Boolean(v.hyperGroup),
        hyperVisible: Boolean(v.hyperGroup?.visible),
        isDualModel: v.isDualModel,
      };
    }
    const hiddenDefaultParts: string[] = [];
    for (const [name, objs] of this.defaultParts.entries()) {
      if (objs.length > 0 && objs.every((o) => !o.visible)) hiddenDefaultParts.push(name);
    }
    return {
      activeCharacterId: this.activeCharacterId,
      previewActive: Boolean(this.previewOverlay),
      manifestGearCount: this.manifest?.gear_count ?? 0,
      awakenedHyperMode: this.isAwakened,
      activeSlashTraceColor: this.getActiveSlashTraceColor(),
      animatedSlots,
      mountedSlots,
      hiddenDefaultParts,
    };
  }
}

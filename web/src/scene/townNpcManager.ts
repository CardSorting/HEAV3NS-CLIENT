/**
 * Live 3D Animated Town, Rest Area & Guild Hall NPC Manager (`townNpcManager.ts`).
 *
 * Loads authentic KOG `Motion_NPC_*.glb` rigs on demand with a bounded LRU cache,
 * conforms every NPC's feet onto the real 3D ground surface via `WorldGroundConformer`
 * (zero floating or floor-clipping NPCs!), applies EC-ART-01 graphic-novel cel shading,
 * drives authentic `Wait01`/`Talk`/`Bye` KAC animations, plays KOG OGG voice greetings,
 * and projects 3D overhead nameplate anchors for nearby NPCs.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type {
  ProjectedNpcPlate,
  TownNpcPlacement,
  TownNpcsManifest,
} from "../npcs/types";
import {
  applyElswordCharacterShader,
  disposeShadedObjectTree,
  type ElswordShaderGlobals,
} from "./characterShaders";
import type { WorldGroundConformer } from "./worldGroundConformer";

interface ActiveTownNpc {
  placement: TownNpcPlacement;
  root: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  actions: Map<string, THREE.AnimationAction>;
  idleClip: string | null;
  talkTimer: number;
  worldPosM: THREE.Vector3;
  headHeightM: number;
}

export class TownNpcManager {
  private readonly root = new THREE.Group();
  private readonly loader = new GLTFLoader();
  private readonly glbCache = new Map<string, ArrayBuffer>();
  private readonly maxCachedGlbs = 20;
  private readonly activeNpcs: ActiveTownNpc[] = [];
  private readonly tmpProj = new THREE.Vector3();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly assetBase: string;
  private readonly scale: number;
  private readonly shaderGlobals: ElswordShaderGlobals;
  private readonly maxAnisotropy: number;

  private manifest: TownNpcsManifest | null = null;
  private manifestPromise: Promise<TownNpcsManifest | null> | null = null;
  private activeWorldSlug = "";
  private loadSeq = 0;
  private activeAudio: HTMLAudioElement | null = null;

  constructor(
    scene: THREE.Scene,
    shaderGlobals: ElswordShaderGlobals,
    maxAnisotropy = 4,
    scale = 0.01,
    assetBase = "/staging/assets"
  ) {
    this.shaderGlobals = shaderGlobals;
    this.maxAnisotropy = maxAnisotropy;
    this.scale = scale;
    this.assetBase = assetBase;
    this.root.name = "TownNpcGroup";
    scene.add(this.root);
  }

  public async ensureManifest(): Promise<TownNpcsManifest | null> {
    if (this.manifest) return this.manifest;
    if (!this.manifestPromise) {
      this.manifestPromise = (async () => {
        try {
          const resp = await fetch(`${this.assetBase}/town_npcs_manifest.json`);
          if (!resp.ok) {
            this.manifestPromise = null;
            return null;
          }
          this.manifest = (await resp.json()) as TownNpcsManifest;
          return this.manifest;
        } catch {
          this.manifestPromise = null;
          return null;
        }
      })();
    }
    return this.manifestPromise;
  }

  public getManifest(): TownNpcsManifest | null {
    return this.manifest;
  }

  public getActiveNpcs(): readonly TownNpcPlacement[] {
    return this.activeNpcs.map((n) => n.placement);
  }

  public getActiveCount(): number {
    return this.activeNpcs.length;
  }

  public setVisible(visible: boolean): void {
    this.root.visible = visible;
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

  private async fetchNpcGlb(npcKey: string, glbPath: string): Promise<ArrayBuffer | null> {
    const cached = this.glbCache.get(npcKey);
    if (cached) {
      this.glbCache.delete(npcKey);
      this.glbCache.set(npcKey, cached);
      return cached;
    }
    try {
      const resp = await fetch(`${this.assetBase}/${glbPath}`);
      if (!resp.ok) return null;
      const buf = await resp.arrayBuffer();
      this.putGlbCache(npcKey, buf);
      return buf;
    } catch {
      return null;
    }
  }

  public clear(): void {
    this.loadSeq++;
    this.activeWorldSlug = "";
    for (const npc of this.activeNpcs) {
      npc.mixer?.stopAllAction();
      this.root.remove(npc.root);
      disposeShadedObjectTree(npc.root);
    }
    this.activeNpcs.length = 0;
  }

  /** Spawns all authentic 3D NPCs for `worldSlug`, snapped cleanly onto their real 3D ground/platform. */
  public async loadWorldNpcs(
    worldSlug: string,
    groundConformer?: WorldGroundConformer,
    canMount?: () => boolean
  ): Promise<number> {
    const seq = ++this.loadSeq;
    // Clear previous world NPCs synchronously BEFORE any await so old NPCs never linger across transitions
    for (const npc of this.activeNpcs) {
      npc.mixer?.stopAllAction();
      this.root.remove(npc.root);
      disposeShadedObjectTree(npc.root);
    }
    this.activeNpcs.length = 0;
    this.activeWorldSlug = worldSlug;

    if (canMount && !canMount()) return 0;
    const manifest = await this.ensureManifest();
    if (seq !== this.loadSeq || (canMount && !canMount())) return 0;

    if (!manifest) return 0;
    const placements = manifest.worlds[worldSlug] ?? [];
    if (placements.length === 0) return 0;

    // Load all unique NPC GLBs for this world in parallel
    const loadedEntries = await Promise.all(
      placements.map(async (pl) => {
        const meta = manifest.models[pl.npc_key];
        if (!meta) return null;
        const buf = await this.fetchNpcGlb(pl.npc_key, meta.glb_path);
        if (!buf) return null;
        try {
          const gltf = await this.loader.parseAsync(buf.slice(0), "");
          return { pl, gltf };
        } catch {
          return null;
        }
      })
    );

    if (seq !== this.loadSeq || (canMount && !canMount())) return 0;

    const measureBox = new THREE.Box3();
    for (const item of loadedEntries) {
      if (!item) continue;
      const { pl, gltf } = item;
      const npcRoot = new THREE.Group();
      npcRoot.name = `TownNpc_${pl.house_id}`;

      const model = gltf.scene;
      // Collect meshes before shading because applyElswordCharacterShader appends outline siblings
      const meshes: Array<THREE.Mesh | THREE.SkinnedMesh> = [];
      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.SkinnedMesh).isSkinnedMesh) {
          meshes.push(obj as THREE.Mesh | THREE.SkinnedMesh);
        }
      });
      const enableOutline = pl.role !== "post" && pl.role !== "board";
      for (const mesh of meshes) {
        applyElswordCharacterShader(
          mesh,
          this.shaderGlobals,
          pl.role,
          this.maxAnisotropy,
          { enableOutline }
        );
      }
      npcRoot.add(model);

      // DirectX LH -> glTF RH position & Y-yaw conversion
      const wx = pl.pos[0] * this.scale;
      const rawY = pl.pos[1] * this.scale;
      const wz = -pl.pos[2] * this.scale;

      // Tight micro-conformance (+-0.12m): eliminates sole z-fighting on sloped cobblestone while
      // NEVER dropping NPCs through their authored elevated `NPC_Balpan` stands or snapping them onto counters!
      const snappedY =
        groundConformer?.sampleSurfaceY(wx, wz, rawY, {
          maxLiftAboveM: 0.12,
          maxDropBelowM: 0.12,
        }) ?? rawY;

      npcRoot.position.set(wx, snappedY, wz);
      const rotYDeg = pl.rot_deg[1] ?? 0;
      npcRoot.rotation.y = THREE.MathUtils.degToRad(-rotYDeg);
      const sx = pl.scale[0] ?? 1.0;
      const sy = pl.scale[1] ?? 1.0;
      const sz = pl.scale[2] ?? 1.0;
      npcRoot.scale.set(sx, sy, sz);

      let mixer: THREE.AnimationMixer | null = null;
      const actions = new Map<string, THREE.AnimationAction>();
      let idleClip: string | null = null;

      if (gltf.animations && gltf.animations.length > 0) {
        mixer = new THREE.AnimationMixer(model);
        for (const clip of gltf.animations) {
          const act = mixer.clipAction(clip);
          actions.set(clip.name.toLowerCase(), act);
        }
        idleClip =
          (actions.has("wait01") && "wait01") ||
          (actions.has("wait") && "wait") ||
          (actions.has("wait02") && "wait02") ||
          gltf.animations[0].name.toLowerCase();
        const idleAct = actions.get(idleClip);
        if (idleAct) {
          idleAct.setLoop(THREE.LoopRepeat, Infinity);
          idleAct.play();
          mixer.update(0.016);
        }
      }

      // Compute authentic head/top height from real mesh bounds (accurate for tall boards, postboxes & compact Nasods)
      model.updateMatrixWorld(true);
      measureBox.setFromObject(model);
      const measuredTopM =
        Number.isFinite(measureBox.max.y) && measureBox.max.y > 0.5
          ? measureBox.max.y
          : pl.role === "board"
            ? 5.2
            : pl.role === "post"
              ? 3.1
              : 2.05;
      const headHeightM = THREE.MathUtils.clamp(measuredTopM, 1.35, 6.2) * sy + 0.22;
      this.root.add(npcRoot);
      this.activeNpcs.push({
        placement: pl,
        root: npcRoot,
        mixer,
        actions,
        idleClip,
        talkTimer: 0,
        worldPosM: new THREE.Vector3(wx, snappedY, wz),
        headHeightM,
      });
    }

    return this.activeNpcs.length;
  }

  /** Plays the NPC's authentic `Talk` animation & KOG OGG voice greeting. */
  public triggerInteract(houseId: string, mode: "talk" | "bye" = "talk"): TownNpcPlacement | null {
    const entry = this.activeNpcs.find((n) => n.placement.house_id === houseId);
    if (!entry) return null;

    const clipKey = mode === "bye" ? "bye" : "talk";
    const act = entry.actions.get(clipKey);
    if (act && entry.mixer) {
      for (const [k, other] of entry.actions.entries()) {
        if (k !== clipKey) other.fadeOut(0.12);
      }
      act.reset();
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = false;
      act.fadeIn(0.1).play();
      entry.talkTimer = Math.max(0.8, act.getClip().duration);
    }

    const sfxRel = mode === "bye" ? entry.placement.bye_sfx : entry.placement.join_sfx;
    if (sfxRel && typeof Audio !== "undefined") {
      try {
        this.activeAudio?.pause();
        const audio = new Audio(`${this.assetBase}/${sfxRel}`);
        audio.volume = 0.72;
        this.activeAudio = audio;
        void audio.play().catch(() => {});
      } catch {
        // Autoplay or audio device blocked; non-fatal
      }
    }

    return entry.placement;
  }

  public update(dt: number): void {
    for (const npc of this.activeNpcs) {
      if (npc.mixer) {
        npc.mixer.update(dt);
      }
      if (npc.talkTimer > 0) {
        npc.talkTimer -= dt;
        if (npc.talkTimer <= 0 && npc.idleClip) {
          const idleAct = npc.actions.get(npc.idleClip);
          if (idleAct) {
            idleAct.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.18).play();
          }
        }
      }
    }
  }

  /**
   * Finds the nearest interactable NPC to `playerPosCm` and projects visible nearby
   * NPC nameplates into screen space for the HUD overlay.
   */
  public sampleProximityAndPlates(
    playerPosCm: readonly [number, number, number],
    camera: THREE.Camera,
    viewportW: number,
    viewportH: number
  ): { nearestInRange: TownNpcPlacement | null; plates: ProjectedNpcPlate[] } {
    if (!this.root.visible || this.activeNpcs.length === 0) {
      return { nearestInRange: null, plates: [] };
    }
    let nearest: TownNpcPlacement | null = null;
    let nearestDist = Infinity;
    const plates: ProjectedNpcPlate[] = [];

    for (const npc of this.activeNpcs) {
      const p = npc.placement;
      const dx = playerPosCm[0] - p.pos[0];
      const dy = (playerPosCm[1] - p.pos[1]) * 0.5;
      const dz = playerPosCm[2] - p.pos[2];
      const dist = Math.hypot(dx, dy, dz);
      const radius = Math.max(360, p.join_area || 450);
      const inRange = dist <= radius;

      if (inRange && dist < nearestDist) {
        nearestDist = dist;
        nearest = p;
      }

      // Project overhead nameplate if within 26m of player
      if (dist <= 2600) {
        this.tmpProj.set(
          npc.worldPosM.x,
          npc.worldPosM.y + npc.headHeightM,
          npc.worldPosM.z
        );
        this.tmpProj.project(camera);
        const visible =
          this.tmpProj.z >= -1 &&
          this.tmpProj.z <= 1 &&
          this.tmpProj.x >= -1.1 &&
          this.tmpProj.x <= 1.1 &&
          this.tmpProj.y >= -1.1 &&
          this.tmpProj.y <= 1.1;

        if (visible) {
          plates.push({
            houseId: p.house_id,
            name: p.name,
            title: p.title,
            role: p.role,
            screenX: (this.tmpProj.x * 0.5 + 0.5) * viewportW,
            screenY: (-this.tmpProj.y * 0.5 + 0.5) * viewportH,
            distanceCm: dist,
            inRange,
            visible: true,
          });
        }
      }
    }

    return { nearestInRange: nearest, plates };
  }

  public getActiveWorldSlug(): string {
    return this.activeWorldSlug;
  }

  public getPlacementByHouseId(houseId: string): TownNpcPlacement | null {
    return this.activeNpcs.find((n) => n.placement.house_id === houseId)?.placement ?? null;
  }

  /** Raycasts a pointer click/tap against active 3D Town NPC meshes. */
  public hitTestNpcAtClientPoint(
    clientX: number,
    clientY: number,
    camera: THREE.Camera,
    domRect: DOMRect
  ): TownNpcPlacement | null {
    if (!this.root.visible || this.activeNpcs.length === 0 || domRect.width <= 0 || domRect.height <= 0) {
      return null;
    }
    this.pointerNdc.set(
      ((clientX - domRect.left) / domRect.width) * 2 - 1,
      -((clientY - domRect.top) / domRect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(this.pointerNdc, camera);
    const hits = this.raycaster.intersectObjects(
      this.activeNpcs.map((n) => n.root),
      true
    );
    if (hits.length === 0) return null;
    const hitObj = hits[0]!.object;
    for (const npc of this.activeNpcs) {
      let cur: THREE.Object3D | null = hitObj;
      while (cur) {
        if (cur === npc.root) return npc.placement;
        cur = cur.parent;
      }
    }
    return null;
  }
}

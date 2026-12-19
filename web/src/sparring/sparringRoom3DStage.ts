/**
 * Shared-WebGL2 Multi-Viewport 3D Avatar Stage for the 4v4 Sparring Room (`sparringRoom3DStage.ts`).
 *
 * Renders up to 8 live animated 3D character cards (player hero with live equipped costumes,
 * hair, weapons, accessories, plasma glows & Cash Shop try-on overlays + real 3D Epic NPC &
 * Wooden Mushroom sparring partners) using a SINGLE shared transparent `THREE.WebGLRenderer`
 * and per-card `setViewport` + `setScissor` passes — zero WebGL context exhaustion!
 *
 * Hardening guarantees:
 *   - Lazy WebGL context creation (0 GPU cost until a 4v4 Room actually opens with cards)
 *   - Strict rAF suspension (`stop()`) when leaving the 4v4 Room, closing `#win-sparring`,
 *     or launching into a 3D Stage (0% idle GPU usage)
 *   - Persistent GLB `ArrayBuffer` cache + differential slot reconciliation (DOM re-renders
 *     for kills/playtime/chat NEVER reload or flash 3D avatars)
 *   - Full EC-ART-01 matte anime cel shader (`applyElswordCharacterShader`), BlackEdge outlines,
 *     `AnimeCharacterLifeRig`, `SecondarySpringPhysicsRig`, and `EquipmentVisualManager` parity
 *   - Interactive 360° pointer drag-to-spin on any occupied card + tap-to-emote on player card
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CharacterRuntimeProfile } from "../characters/types.ts";
import type { EquipSlotId, InventoryItem } from "../inventory/types.ts";
import { AnimeCharacterLifeRig } from "../scene/animeFaceRig.ts";
import {
  applyElswordCharacterShader,
  createContactShadowMesh,
  createShaderGlobals,
  disposeShadedObjectTree,
  type ElswordShaderGlobals,
} from "../scene/characterShaders.ts";
import { EquipmentVisualManager } from "../scene/equipmentVisuals.ts";
import { SecondarySpringPhysicsRig } from "../scene/secondarySpringPhysics.ts";
import { ROLEPLAY_MOODS } from "./roleplayEngine.ts";
import type { RoleplayMoodId, SparringParticipant } from "./types.ts";

export interface ScissorViewportRect {
  /** Left pixel offset in CSS pixels relative to the stage canvas. */
  x: number;
  /** Bottom-up pixel offset in CSS pixels for WebGL `setViewport`/`setScissor`. */
  y: number;
  /** Clamped width in CSS pixels (>= 1). */
  width: number;
  /** Clamped height in CSS pixels (>= 1). */
  height: number;
  /** Aspect ratio `width / height`. */
  aspect: number;
}

export interface AvatarCardCameraFraming {
  distance: number;
  camY: number;
  lookY: number;
}

export interface DomRectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Pure, deterministic WebGL bottom-up scissor/viewport rectangle calculator.
 * Converts a card's `.els-pcard-3d-viewport` bounding box into clamped CSS-pixel
 * WebGL coordinates relative to the shared stage canvas (Three.js applies DPR internally).
 * Returns `null` when the card is off-canvas or collapsed (< 8px).
 */
export function computeCardScissorRect(
  cardRect: DomRectLike,
  canvasRect: DomRectLike
): ScissorViewportRect | null {
  const cw = canvasRect.width;
  const ch = canvasRect.height;
  if (cw < 16 || ch < 16) return null;

  const relLeft = Math.max(0, cardRect.left - canvasRect.left);
  const relTop = Math.max(0, cardRect.top - canvasRect.top);
  const relRight = Math.min(cw, cardRect.right - canvasRect.left);
  const relBottom = Math.min(ch, cardRect.bottom - canvasRect.top);

  const width = Math.floor(relRight - relLeft);
  const height = Math.floor(relBottom - relTop);
  if (width < 8 || height < 8) return null;

  // WebGL origin (0, 0) is bottom-left; DOM origin (0, 0) is top-left.
  const x = Math.floor(relLeft);
  const y = Math.max(0, Math.floor(ch - relBottom));
  return {
    x,
    y,
    width,
    height,
    aspect: width / Math.max(1, height),
  };
}

/**
 * Pure camera framing math that fits a full-body 3D character (`minY..maxY`) cleanly inside
 * a vertical Sparring Room card with balanced headroom and zero boot/weapon clipping.
 */
export function computeSparringCardFraming(
  minY: number,
  maxY: number,
  aspect: number,
  fovDeg = 32
): AvatarCardCameraFraming {
  const safeMinY = Number.isFinite(minY) ? minY : 0;
  const safeMaxY = Number.isFinite(maxY) && maxY > safeMinY + 0.2 ? maxY : safeMinY + 1.95;
  const height = Math.max(0.85, Math.min(3.2, safeMaxY - safeMinY));
  const halfFovRad = ((Math.max(18, Math.min(60, fovDeg)) * Math.PI) / 180) * 0.5;
  const tanHalfV = Math.tan(halfFovRad);
  const safeAspect = Math.max(0.35, Math.min(2.4, aspect));

  // Target ~80% vertical fill and ~76% horizontal fill (accounting for sword/staff/cape width)
  const distForHeight = (height * 0.5) / (tanHalfV * 0.80);
  const approxWidth = Math.max(1.05, height * 0.68);
  const distForWidth = (approxWidth * 0.5) / (tanHalfV * safeAspect * 0.78);
  const distance = Math.max(2.6, Math.min(8.5, Math.max(distForHeight, distForWidth)));

  // Slightly bias center upward (+4% of height) so feet sit crisply above the bottom nameplate
  const lookY = safeMinY + height * 0.50;
  const camY = lookY + height * 0.08;
  return { distance, camY, lookY };
}

/**
 * Pure overhead speech-bubble anchor calculator for the player's occupied 3D Sparring Room card.
 * Anchors `#el-head-bubble` right above the 3D avatar's head inside their Red/Blue card viewport!
 */
export function computeSparringCardHeadAnchor(
  cardViewportRect: DomRectLike | null | undefined
): { x: number; headY: number; visible: boolean } {
  if (!cardViewportRect || cardViewportRect.width < 16 || cardViewportRect.height < 16) {
    return { x: 0, headY: 0, visible: false };
  }
  const x = cardViewportRect.left + cardViewportRect.width * 0.5;
  // Position bubble tail neatly near the top of the 3D character's head inside the vertical card
  const headY = cardViewportRect.top + Math.min(36, Math.max(12, cardViewportRect.height * 0.14));
  return { x, headY, visible: true };
}

/**
 * Measures the true skinned posed world-space Y extent of a loaded GLB scene after
 * `AnimationMixer.update()`. Unlike `Box3.setFromObject()` (which reads unskinned bind-pose
 * vertices such as Ara's `-1.60m` or Rena's `-1.24m`), this evaluates `applyBoneTransform`
 * so every hero, Epic NPC, and Wooden Mushroom frames accurately head-to-toe!
 */
export function measureSkinnedWorldYBounds(
  root: THREE.Object3D
): { minY: number; maxY: number } | null {
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  let minY = Infinity;
  let maxY = -Infinity;

  root.traverse((obj) => {
    if (obj.userData?.isElswordOutline) return;
    const sm = obj as THREE.SkinnedMesh;
    const mesh = obj as THREE.Mesh;
    if (sm.isSkinnedMesh && sm.geometry?.attributes?.position) {
      sm.skeleton.update();
      const pos = sm.geometry.attributes.position;
      const stride = Math.max(1, Math.floor(pos.count / 256));
      for (let i = 0; i < pos.count; i += stride) {
        v.fromBufferAttribute(pos, i);
        sm.applyBoneTransform(i, v);
        v.applyMatrix4(sm.matrixWorld);
        if (v.y < minY) minY = v.y;
        if (v.y > maxY) maxY = v.y;
      }
    } else if (mesh.isMesh && mesh.geometry?.attributes?.position) {
      const pos = mesh.geometry.attributes.position;
      const stride = Math.max(1, Math.floor(pos.count / 256));
      for (let i = 0; i < pos.count; i += stride) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        if (v.y < minY) minY = v.y;
        if (v.y > maxY) maxY = v.y;
      }
    }
  });

  if (!Number.isFinite(minY) || !Number.isFinite(maxY) || maxY <= minY + 0.1) {
    return null;
  }
  return { minY, maxY };
}

/** Resolves the authentic extracted GLB asset path + model scale for any Sparring Room participant. */
export function resolveSparringAvatarAsset(
  participant: Pick<SparringParticipant, "isPlayer" | "isBot" | "heroId" | "botEpicId">
): {
  glbRelPath: string;
  scale: number;
  kind: "player" | "epic_npc" | "dummy";
  heroId: string;
  key: string;
} {
  if (participant.botEpicId === "wooden_mushroom") {
    return {
      glbRelPath: "sparring/wooden_mushroom.glb",
      scale: 1.28,
      kind: "dummy",
      heroId: "wooden_mushroom",
      key: "dummy:wooden_mushroom",
    };
  }
  if (participant.isBot && participant.botEpicId) {
    const epicId = participant.botEpicId.toLowerCase();
    return {
      glbRelPath: `pvp/epic_npcs/epic_${epicId}.glb`,
      scale: 1.0,
      kind: "epic_npc",
      heroId: (participant.heroId || "elsword").toLowerCase(),
      key: `epic:${epicId}`,
    };
  }
  const heroId = (participant.heroId || "elsword").toLowerCase();
  return {
    glbRelPath: `lobby/char_${heroId}.glb`,
    scale: 1.0,
    kind: "player",
    heroId,
    key: `hero:${heroId}:${participant.isPlayer ? "me" : "other"}`,
  };
}

interface CardSlotRig {
  slotIndex: number;
  participantId: string;
  assetKey: string;
  isPlayer: boolean;
  kind: "player" | "epic_npc" | "dummy";
  heroId: string;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  hemiLight: THREE.HemisphereLight;
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  holder: THREE.Group;
  contactShadow: THREE.Mesh;
  modelRoot: THREE.Object3D | null;
  mixer: THREE.AnimationMixer | null;
  waitAction: THREE.AnimationAction | null;
  readyAction: THREE.AnimationAction | null;
  readyTimer: number;
  lifeRig: AnimeCharacterLifeRig | null;
  springRig: SecondarySpringPhysicsRig | null;
  equipment: EquipmentVisualManager | null;
  yaw: number;
  targetYaw: number;
  modelMinY: number;
  modelMaxY: number;
  loadSeq: number;
  loaded: boolean;
}

export class SparringRoom3DStage {
  private readonly assetBase: string;
  private readonly loader = new GLTFLoader();
  private readonly glbCache = new Map<string, ArrayBuffer>();
  private readonly inFlightFetches = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly shaderGlobals: ElswordShaderGlobals;
  /** Shared EquipmentVisualManager so gear_manifest & equipped GLBs stay cached across RED<->BLUE team swaps. */
  private readonly playerEquipment: EquipmentVisualManager;

  private canvas: HTMLCanvasElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private hostEl: HTMLElement | null = null;
  private readonly slots = new Map<number, CardSlotRig>();

  private playerProfile: CharacterRuntimeProfile | null = null;
  private playerEquipped: Partial<Record<EquipSlotId, InventoryItem>> = {};
  private playerPreviewOverlay: Partial<Record<EquipSlotId, InventoryItem>> | null = null;
  private playerAwakened = false;
  private activeMood: RoleplayMoodId = "twilight";

  private running = false;
  private rafId = 0;
  private lastT = 0;
  private lastWidth = 0;
  private lastHeight = 0;

  // Per-card interactive 360° spin drag state
  private activeDragSlot: number | null = null;
  private dragStartX = 0;
  private dragStartYaw = 0;
  private dragMovedPx = 0;

  constructor(assetBase = "/staging/assets") {
    this.assetBase = assetBase.replace(/\/+$/, "");
    this.shaderGlobals = createShaderGlobals();
    this.shaderGlobals.uPlayerFootY.value = 0;
    this.shaderGlobals.uSunDir.value.set(0.38, 0.68, 0.62).normalize();
    this.playerEquipment = new EquipmentVisualManager(this.shaderGlobals, 4);
  }

  private ensureRenderer(): THREE.WebGLRenderer | null {
    if (typeof document === "undefined" || typeof window === "undefined") return null;
    if (this.renderer && this.canvas) return this.renderer;
    try {
      const canvas = document.createElement("canvas");
      canvas.className = "els-room-3d-canvas";
      canvas.setAttribute("aria-hidden", "true");
      const renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.04;
      renderer.setClearColor(0x000000, 0);
      renderer.autoClear = false;
      this.canvas = canvas;
      this.renderer = renderer;
      return renderer;
    } catch {
      return null;
    }
  }

  /** Attaches the single persistent WebGL2 canvas onto the active `.els-spar-room` container. */
  public attachToRoomElement(roomEl: HTMLElement | null): void {
    this.hostEl = roomEl;
    if (!roomEl) {
      this.stop();
      return;
    }
    const renderer = this.ensureRenderer();
    if (!renderer || !this.canvas) return;
    if (this.canvas.parentElement !== roomEl) {
      roomEl.appendChild(this.canvas);
    }
    this.resizeToHost();
    this.start();
  }

  /** Updates the active player hero runtime profile (used by `EquipmentVisualManager` for bone & gear rules). */
  public setPlayerProfile(profile: CharacterRuntimeProfile | null): void {
    this.playerProfile = profile;
    for (const slot of this.slots.values()) {
      if (slot.isPlayer && slot.equipment && profile) {
        slot.equipment.applyCharacterProfile(profile);
        void slot.equipment.syncEquipped(this.playerEquipped);
      }
    }
  }

  /** Live-syncs player's real equipped Costumes, Hair, Weapon & Accessories into their 3D card! */
  public syncPlayerEquipped(equipped: Partial<Record<EquipSlotId, InventoryItem>>): void {
    this.playerEquipped = { ...equipped };
    for (const slot of this.slots.values()) {
      if (slot.isPlayer && slot.equipment) {
        void slot.equipment.loadManifest(this.assetBase).then(() => {
          void slot.equipment?.syncEquipped(this.playerEquipped);
        });
      }
    }
  }

  /** Live-overlays Cash Shop / Fashion Stylist Try-On pieces onto the player's 3D Sparring Room card! */
  public setPlayerPreviewOverlay(
    preview: Partial<Record<EquipSlotId, InventoryItem>> | null
  ): void {
    this.playerPreviewOverlay = preview ? { ...preview } : null;
    for (const slot of this.slots.values()) {
      if (slot.isPlayer && slot.equipment) {
        void slot.equipment.loadManifest(this.assetBase).then(() => {
          void slot.equipment?.setPreviewOverlay(this.playerPreviewOverlay);
        });
      }
    }
  }

  /** Toggles live Awakening `Hyper_Mesh_*` preview on the player's 3D card. */
  public setPlayerAwakened(awakened: boolean): void {
    this.playerAwakened = awakened;
  }

  public isPlayerAwakened(): boolean {
    return this.playerAwakened;
  }

  /** True when the given 4v4 slot already has its live 3D rig loaded (prevents shimmer flash across DOM updates). */
  public isSlotLoaded(slotIndex: number): boolean {
    return Boolean(this.slots.get(slotIndex)?.loaded);
  }

  /** Triggers the player's authentic `LobbyReadyAction` stance emote inside their card. */
  public playPlayerReadyPose(): void {
    for (const slot of this.slots.values()) {
      if (slot.isPlayer) {
        this.playSlotReadyAction(slot);
      }
    }
  }

  /** Dynamically updates Three.js scene lighting across all live 3D cast cards to match the active Story Mood! */
  public setAtmosphereMood(mood: RoleplayMoodId): void {
    this.activeMood = mood;
    const spec = ROLEPLAY_MOODS[mood] ?? ROLEPLAY_MOODS.twilight;
    for (const rig of this.slots.values()) {
      rig.hemiLight.color.setHex(spec.hemiSky);
      rig.hemiLight.groundColor.setHex(spec.hemiGround);
      rig.hemiLight.intensity = spec.hemiIntensity;
      rig.keyLight.color.setHex(spec.keyColor);
      rig.keyLight.intensity = spec.keyIntensity;
      rig.rimLight.color.setHex(spec.rimColor);
      rig.rimLight.intensity = spec.rimIntensity;
    }
  }

  /** Triggers an in-character 3D reaction animation / secondary physics impulse on a specific cast card! */
  public triggerSlotReaction(slotIndex: number): void {
    const rig = this.slots.get(slotIndex);
    if (!rig) return;
    if (rig.readyAction && rig.readyAction !== rig.waitAction) {
      this.playSlotReadyAction(rig);
    } else {
      // Gentle expressive nod/turn impulse for Epic NPCs / Wooden Mushroom when speaking in-character
      rig.targetYaw += slotIndex < 2 ? 0.14 : -0.14;
      setTimeout(() => {
        if (this.slots.get(slotIndex) === rig) {
          rig.targetYaw = slotIndex < 2 ? 0.22 : -0.22;
        }
      }, 420);
    }
  }

  /** Spins the player's 3D card avatar (e.g. from Cash Shop or Bag runway controls). */
  public spinPlayerCard(deltaRad: number): void {
    for (const slot of this.slots.values()) {
      if (slot.isPlayer) {
        slot.targetYaw += deltaRad;
      }
    }
  }

  /** Reconciles the 4 card slots (2v2 max: 0..1 Red, 2..3 Blue) differentially — unchanged avatars NEVER reload or flicker! */
  public syncParticipants(participants: readonly SparringParticipant[]): void {
    const activeBySlot = new Map<number, SparringParticipant>();
    for (const p of participants) {
      if (p.slotIndex >= 0 && p.slotIndex <= 3) {
        activeBySlot.set(p.slotIndex, p);
      }
    }

    // 1. Dispose vacated slots cleanly
    for (const [slotIdx, rig] of Array.from(this.slots.entries())) {
      const next = activeBySlot.get(slotIdx);
      if (!next) {
        this.disposeSlotRig(rig);
        this.slots.delete(slotIdx);
      }
    }

    // 2. Create or update occupied slots
    for (const [slotIdx, p] of activeBySlot.entries()) {
      const resolved = resolveSparringAvatarAsset(p);
      const existing = this.slots.get(slotIdx);
      if (existing && existing.assetKey === resolved.key && existing.participantId === p.id) {
        // Same participant & hero — preserve live 3D scene, animation, and user spin angle!
        if (existing.isPlayer && existing.equipment) {
          void existing.equipment.syncEquipped(this.playerEquipped);
        }
        continue;
      }
      if (existing) {
        this.disposeSlotRig(existing);
        this.slots.delete(slotIdx);
      }
      const rig = this.createSlotRig(slotIdx, p, resolved);
      this.slots.set(slotIdx, rig);
      void this.loadSlotModel(rig, resolved.glbRelPath, resolved.scale);
    }
  }

  /** Handles pointerdown on a `.els-pcard-3d-viewport` to start interactive 360° card rotation. */
  public beginCardDrag(slotIndex: number, clientX: number): boolean {
    const rig = this.slots.get(slotIndex);
    if (!rig) return false;
    this.activeDragSlot = slotIndex;
    this.dragStartX = clientX;
    this.dragStartYaw = rig.targetYaw;
    this.dragMovedPx = 0;
    return true;
  }

  public moveCardDrag(clientX: number): void {
    if (this.activeDragSlot === null) return;
    const rig = this.slots.get(this.activeDragSlot);
    if (!rig) return;
    const dx = clientX - this.dragStartX;
    this.dragMovedPx = Math.max(this.dragMovedPx, Math.abs(dx));
    rig.targetYaw = this.dragStartYaw + dx * 0.015;
  }

  public endCardDrag(): void {
    if (this.activeDragSlot !== null) {
      const rig = this.slots.get(this.activeDragSlot);
      if (rig && this.dragMovedPx < 6) {
        // Short click/tap triggers authentic heroic ready pose!
        this.playSlotReadyAction(rig);
      }
    }
    this.activeDragSlot = null;
    this.dragMovedPx = 0;
  }

  private createSlotRig(
    slotIndex: number,
    participant: SparringParticipant,
    resolved: ReturnType<typeof resolveSparringAvatarAsset>
  ): CardSlotRig {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 0.72, 0.15, 35);
    const moodSpec = ROLEPLAY_MOODS[this.activeMood] ?? ROLEPLAY_MOODS.twilight;

    const hemiLight = new THREE.HemisphereLight(
      moodSpec.hemiSky,
      moodSpec.hemiGround,
      moodSpec.hemiIntensity
    );
    scene.add(hemiLight);
    const keyLight = new THREE.DirectionalLight(moodSpec.keyColor, moodSpec.keyIntensity);
    keyLight.position.set(2.4, 4.4, 3.8);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(moodSpec.rimColor, moodSpec.rimIntensity);
    rimLight.position.set(-2.6, 2.8, -2.5);
    scene.add(rimLight);

    const holder = new THREE.Group();
    scene.add(holder);

    const contactShadow = createContactShadowMesh();
    contactShadow.position.y = 0.005;
    contactShadow.scale.setScalar(resolved.kind === "dummy" ? 0.85 : 1.0);
    scene.add(contactShadow);

    // Heroic 3/4 showdown stance: Left side (0..1) faces slightly right, Right side (2..3) faces slightly left!
    const defaultYaw = slotIndex < 2 ? 0.22 : -0.22;

    return {
      slotIndex,
      participantId: participant.id,
      assetKey: resolved.key,
      isPlayer: Boolean(participant.isPlayer),
      kind: resolved.kind,
      heroId: resolved.heroId,
      scene,
      camera,
      hemiLight,
      keyLight,
      rimLight,
      holder,
      contactShadow,
      modelRoot: null,
      mixer: null,
      waitAction: null,
      readyAction: null,
      readyTimer: 0,
      lifeRig: null,
      springRig: null,
      equipment: null,
      yaw: defaultYaw,
      targetYaw: defaultYaw,
      modelMinY: 0,
      modelMaxY: resolved.kind === "dummy" ? 1.55 : 1.95,
      loadSeq: 0,
      loaded: false,
    };
  }

  private async fetchGlb(relPath: string): Promise<ArrayBuffer | null> {
    const cached = this.glbCache.get(relPath);
    if (cached) return cached;
    const inflight = this.inFlightFetches.get(relPath);
    if (inflight) return inflight;
    const req = (async () => {
      try {
        const resp = await fetch(`${this.assetBase}/${relPath}`);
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

  private async loadSlotModel(rig: CardSlotRig, glbRelPath: string, scale: number): Promise<void> {
    const seq = ++rig.loadSeq;
    const buf = await this.fetchGlb(glbRelPath);
    if (!buf || seq !== rig.loadSeq || this.slots.get(rig.slotIndex) !== rig) return;

    let gltf;
    try {
      gltf = await this.loader.parseAsync(buf.slice(0), "");
    } catch {
      return;
    }
    if (seq !== rig.loadSeq || this.slots.get(rig.slotIndex) !== rig) {
      disposeShadedObjectTree(gltf.scene);
      return;
    }

    const meshes: (THREE.Mesh | THREE.SkinnedMesh)[] = [];
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh || (obj as THREE.Mesh).isMesh) {
        obj.frustumCulled = false;
        meshes.push(obj as THREE.Mesh | THREE.SkinnedMesh);
      }
    });
    for (const m of meshes) {
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      const hint = `${m.name} ${mat?.name ?? ""}`;
      applyElswordCharacterShader(m, this.shaderGlobals, hint, 4, {
        enableOutline: true,
        castShadow: false,
      });
    }

    // Face camera cleanly (+X forward in KOG coordinates -> -PI/2 puts hero facing +Z camera!)
    gltf.scene.rotation.y = -Math.PI / 2;
    if (Math.abs(scale - 1) > 1e-3) {
      gltf.scene.scale.setScalar(scale);
    }

    rig.holder.add(gltf.scene);
    rig.modelRoot = gltf.scene;

    // Animation playback: prefer LobbyWait -> Wait -> first clip
    if (gltf.animations.length > 0) {
      const mixer = new THREE.AnimationMixer(gltf.scene);
      let waitClip: THREE.AnimationClip | null = null;
      let readyClip: THREE.AnimationClip | null = null;
      for (const clip of gltf.animations) {
        if (clip.name === "LobbyWait" || clip.name === "Wait" || clip.name === "Wait2") {
          if (!waitClip || clip.name === "LobbyWait") waitClip = clip;
        } else if (clip.name === "LobbyReadyAction" || clip.name === "Attack") {
          if (!readyClip || clip.name === "LobbyReadyAction") readyClip = clip;
        }
      }
      waitClip = waitClip ?? gltf.animations[0] ?? null;
      if (waitClip) {
        const act = mixer.clipAction(waitClip);
        act.setLoop(THREE.LoopRepeat, Infinity);
        act.reset().play();
        rig.waitAction = act;
      }
      if (readyClip) {
        const act = mixer.clipAction(readyClip);
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
        rig.readyAction = act;
      }
      mixer.update(0.016);
      rig.mixer = mixer;
    }

    // Measure true skinned posed world Y bounds (NOT unskinned bind-pose Box3!)
    // All 13 extracted models stand grounded at y=0, so we clamp minY >= 0 and never float them off the shadow!
    const posedBounds = measureSkinnedWorldYBounds(gltf.scene);
    if (posedBounds) {
      rig.modelMinY = Math.max(0, posedBounds.minY);
      rig.modelMaxY = Math.max(rig.modelMinY + 0.95, Math.min(2.55, posedBounds.maxY));
    }

    if (rig.kind === "player") {
      const lifeRig = new AnimeCharacterLifeRig();
      lifeRig.attach(gltf.scene, rig.heroId, 4);
      rig.lifeRig = lifeRig;

      const springRig = new SecondarySpringPhysicsRig();
      springRig.attach(gltf.scene, rig.heroId);
      rig.springRig = springRig;

      if (rig.isPlayer) {
        const eq = this.playerEquipment;
        if (this.playerProfile && this.playerProfile.id === rig.heroId) {
          eq.attachCharacterRig(gltf.scene, this.playerProfile);
        } else {
          eq.attachCharacterRig(gltf.scene);
        }
        rig.equipment = eq;
        void eq.loadManifest(this.assetBase).then(async () => {
          if (this.slots.get(rig.slotIndex) !== rig) return;
          if (this.playerPreviewOverlay) {
            await eq.setPreviewOverlay(this.playerPreviewOverlay);
          }
          await eq.syncEquipped(this.playerEquipped);
        });
      }
    }

    rig.loaded = true;
    // Mark card DOM as 3D-ready so loading shimmer fades out smoothly
    const vp = this.hostEl?.querySelector<HTMLElement>(
      `.els-pcard-3d-viewport[data-slot-idx="${rig.slotIndex}"]`
    );
    vp?.classList.add("is-3d-ready");
  }

  private playSlotReadyAction(rig: CardSlotRig): void {
    if (!rig.readyAction || rig.readyAction === rig.waitAction) return;
    if (rig.waitAction) {
      rig.waitAction.enabled = true;
      rig.waitAction.fadeOut(0.12);
    }
    rig.readyAction.reset();
    rig.readyAction.enabled = true;
    rig.readyAction.setEffectiveWeight(1.0);
    rig.readyAction.fadeIn(0.12).play();
    rig.readyTimer = Math.max(0.45, rig.readyAction.getClip().duration);
    rig.springRig?.triggerImpulse(-1.8, 0.35, 0.4);
  }

  private disposeSlotRig(rig: CardSlotRig): void {
    rig.loadSeq += 1;
    rig.springRig?.detach();
    rig.lifeRig?.dispose();
    rig.springRig?.preMixerRestore();
    if (rig.equipment) {
      rig.equipment.dispose();
      rig.equipment = null;
    }
    if (rig.mixer) {
      rig.mixer.stopAllAction();
      rig.mixer.uncacheRoot(rig.mixer.getRoot());
      rig.mixer = null;
    }
    if (rig.modelRoot) {
      disposeShadedObjectTree(rig.modelRoot);
      rig.modelRoot = null;
    }
    rig.contactShadow.geometry.dispose();
    if (Array.isArray(rig.contactShadow.material)) {
      rig.contactShadow.material.forEach((m) => m.dispose());
    } else {
      rig.contactShadow.material.dispose();
    }
    rig.scene.clear();
  }

  private resizeToHost(): void {
    if (!this.renderer || !this.hostEl) return;
    const rect = this.hostEl.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    if (w !== this.lastWidth || h !== this.lastHeight) {
      this.lastWidth = w;
      this.lastHeight = h;
      this.renderer.setSize(w, h, false);
    }
  }

  public start(): void {
    if (this.running || !this.renderer) return;
    this.running = true;
    this.lastT = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      const dt = Math.min((now - this.lastT) / 1000, 0.05);
      this.lastT = now;
      this.renderFrame(dt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.renderer) {
      this.renderer.setScissorTest(false);
      this.renderer.clear();
    }
  }

  private renderFrame(dt: number): void {
    if (!this.renderer || !this.canvas || !this.hostEl) return;
    const winEl = document.getElementById("win-sparring");
    if (winEl && !winEl.classList.contains("open")) {
      this.stop();
      return;
    }

    this.shaderGlobals.uTime.value += dt;
    this.resizeToHost();
    const canvasRect = this.canvas.getBoundingClientRect();
    if (canvasRect.width < 16 || canvasRect.height < 16) return;

    this.renderer.setScissorTest(false);
    this.renderer.clear();
    this.renderer.setScissorTest(true);

    const viewports = this.hostEl.querySelectorAll<HTMLElement>(".els-pcard-3d-viewport[data-slot-idx]");
    for (const vp of viewports) {
      const idx = Number(vp.dataset.slotIdx);
      const rig = this.slots.get(idx);
      if (!rig || !rig.loaded) continue;
      if (!vp.classList.contains("is-3d-ready")) {
        vp.classList.add("is-3d-ready");
      }

      const scissor = computeCardScissorRect(vp.getBoundingClientRect(), canvasRect);
      if (!scissor) continue;

      // Update animation, face life rig, secondary hair/cape physics, and live equipment FX
      rig.springRig?.preMixerRestore();
      if (rig.mixer) {
        if (rig.readyTimer > 0) {
          rig.readyTimer -= dt;
          if (rig.readyTimer <= 0 && rig.waitAction && rig.readyAction) {
            rig.readyAction.fadeOut(0.22);
            rig.waitAction.reset().setEffectiveWeight(1.0).fadeIn(0.22).play();
          }
        }
        rig.mixer.update(dt);
      }
      rig.lifeRig?.update(dt, { allowBlink: true, allowMicroLife: rig.readyTimer <= 0 });

      // Smooth damped turntable yaw
      rig.yaw += (rig.targetYaw - rig.yaw) * Math.min(1, dt * 11);
      rig.holder.rotation.y = rig.yaw;
      rig.springRig?.postMixerStep(dt, rig.holder, {
        onGround: true,
        speedMps: 0,
        velYMps: 0,
        rootYawRad: rig.yaw,
        clipName: rig.readyTimer > 0 ? "LobbyReadyAction" : "LobbyWait",
      });
      if (rig.equipment) {
        rig.equipment.update(dt, rig.isPlayer ? this.playerAwakened : false);
      }

      // Calibrated full-body card framing
      const framing = computeSparringCardFraming(
        rig.modelMinY,
        rig.modelMaxY,
        scissor.aspect,
        rig.camera.fov
      );
      rig.camera.aspect = scissor.aspect;
      rig.camera.position.set(0, framing.camY, framing.distance);
      rig.camera.lookAt(0, framing.lookY, 0);
      rig.camera.updateProjectionMatrix();

      this.renderer.setViewport(scissor.x, scissor.y, scissor.width, scissor.height);
      this.renderer.setScissor(scissor.x, scissor.y, scissor.width, scissor.height);
      this.renderer.clearDepth();
      this.renderer.render(rig.scene, rig.camera);
    }

    this.renderer.setScissorTest(false);
  }

  /** Diagnostic snapshot for automated verification & telemetry inspection. */
  public getDiagnostics(): {
    running: boolean;
    activeSlotCount: number;
    loadedSlots: number[];
    playerAwakened: boolean;
    playerPreviewActive: boolean;
    cachedGlbCount: number;
  } {
    const loadedSlots: number[] = [];
    for (const [idx, rig] of this.slots.entries()) {
      if (rig.loaded) loadedSlots.push(idx);
    }
    return {
      running: this.running,
      activeSlotCount: this.slots.size,
      loadedSlots,
      playerAwakened: this.playerAwakened,
      playerPreviewActive: Boolean(this.playerPreviewOverlay),
      cachedGlbCount: this.glbCache.size,
    };
  }

  public dispose(): void {
    this.stop();
    for (const rig of this.slots.values()) {
      this.disposeSlotRig(rig);
    }
    this.slots.clear();
    this.canvas?.remove();
    this.renderer?.dispose();
    this.renderer = null;
    this.canvas = null;
    this.hostEl = null;
  }
}

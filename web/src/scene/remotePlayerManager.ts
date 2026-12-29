/**
 * Live 3D MMORPG Remote Player Visual Manager (`remotePlayerManager.ts`).
 *
 * Renders other online players sharing the same town/world instance using authentic
 * KOG 3D Hero GLBs (isolated per-peer `GLTFLoader.parseAsync` from a cached `ArrayBuffer`),
 * graphic-novel cel shading (`applyElswordCharacterShader`), contact shadows,
 * `WorldGroundConformer` foot-to-floor snapping, 60 FPS dead-reckoning + exponential
 * interpolation, authentic KAC `Wait`/`Run`/`Jump` animation clips, and zero-reflow
 * `translate3d` floating 3D Nameplates + Live Overhead Chat Bubbles!
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { hashSenderHue } from "../hud/chatBubbleEngine.ts";
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";
import type { RemoteWorldAvatar } from "../net/worldInstanceClient";
import {
  applyElswordCharacterShader,
  createContactShadowMesh,
  disposeShadedObjectTree,
  type ElswordShaderGlobals,
} from "./characterShaders.ts";
import { compute25DCharacterYaw } from "./orientation.ts";
import type { WorldGroundConformer } from "./worldGroundConformer";

interface RemotePlayerEntity {
  peerId: string;
  avatar: RemoteWorldAvatar;
  wrapper: THREE.Group;
  modelRoot: THREE.Object3D | null;
  shadow: THREE.Mesh | null;
  loadingRing: THREE.Mesh | null;
  mixer: THREE.AnimationMixer | null;
  actions: Map<string, THREE.AnimationAction>;
  activeClip: string;
  loadedHeroId: string;
  loadingRig: boolean;
  rigRetryCount: number;
  nextRigRetryAtMs: number;
  rigFailed: boolean;
  loadSeq: number;
  curPosCm: [number, number, number];
  prevPosCm: [number, number, number];
  prevSampleMs: number;
  targetPosCm: [number, number, number];
  targetSampleMs: number;
  velCm: [number, number, number];
  curYaw: number;
  targetYaw: number;
  lastUpdateMs: number;
  chatText: string | null;
  chatExpiresAtMs: number;
  plateEl: HTMLDivElement | null;
  bubbleEl: HTMLDivElement | null;
  lastPlateX: number;
  lastPlateY: number;
  lastPlateVisible: boolean;
}

export interface RemotePlayerDiagnostics {
  visible: boolean;
  peerCount: number;
  mountedRigCount: number;
  loadingRigCount: number;
  failedRigCount: number;
  cachedHeroGlbs: string[];
}

export const HERO_FIELD_GLB_PATHS: Record<string, string> = {
  elsword: "lobby/field_elsword.glb",
  aisha: "lobby/field_aisha.glb",
  rena: "lobby/field_rena.glb",
  raven: "lobby/field_raven.glb",
  eve: "lobby/field_eve.glb",
  chung: "lobby/field_chung.glb",
  ara: "lobby/field_ara.glb",
  elesis: "lobby/field_elesis.glb",
};

const HERO_FIELD_GLB_FALLBACKS: Readonly<Record<string, string>> = Object.freeze({
  elsword: "elsword_swordman.glb",
});

const HERO_ALIAS_TO_CANONICAL: Readonly<Record<string, string>> = Object.freeze({
  elsword: "elsword",
  vael: "elsword",
  aisha: "aisha",
  lyra: "aisha",
  rena: "rena",
  sylva: "rena",
  raven: "raven",
  kael: "raven",
  eve: "eve",
  seraph: "eve",
  chung: "chung",
  orin: "chung",
  ara: "ara",
  hana: "ara",
  elesis: "elesis",
  astrid: "elesis",
});

export function normalizeRemoteHeroId(heroId: string): string {
  const clean = (heroId || "elsword").trim().toLowerCase();
  return HERO_ALIAS_TO_CANONICAL[clean] ?? (HERO_FIELD_GLB_PATHS[clean] ? clean : "elsword");
}

export function resolveRemoteHeroGlbUrl(
  heroId: string,
  assetBase = "/staging/assets",
  explicitCdnBase?: string
): string {
  const key = normalizeRemoteHeroId(heroId);
  const relPath = HERO_FIELD_GLB_PATHS[key] ?? HERO_FIELD_GLB_PATHS.elsword;
  const cleanBase = assetBase.replace(/\/+$/, "");
  return resolveCdnAssetUrl(`${cleanBase}/${relPath}`, explicitCdnBase);
}

function computeRemoteYaw(velCm: readonly [number, number, number], isRight: boolean): number {
  const speed = Math.hypot(velCm[0], velCm[2]);
  if (speed > 20) {
    const dir = isRight ? 1 : -1;
    return compute25DCharacterYaw([velCm[0] * dir, 0, velCm[2] * dir], isRight);
  }
  return compute25DCharacterYaw([1, 0, 0], isRight);
}

const MAX_REMOTE_RENDERED = 48;
const TELEPORT_SNAP_CM_SQ = 450 * 450;
const INTERP_DELAY_MS = 55; // ~1.1x server 20 Hz batch interval (Valve/Overwatch snapshot interpolation)
const RIG_RETRY_BACKOFF_MS = [1_500, 3_000, 6_000, 12_000, 20_000] as const;

export class RemotePlayerManager {
  private readonly root = new THREE.Group();
  private readonly loader = new GLTFLoader();
  private readonly glbBufferCache = new Map<string, ArrayBuffer>();
  private readonly glbInFlight = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly manifestHeroGlbUrls = new Map<string, string>();
  private readonly entities = new Map<string, RemotePlayerEntity>();
  private readonly tmpProj = new THREE.Vector3();
  private readonly shaderGlobals: ElswordShaderGlobals;
  private readonly maxAnisotropy: number;
  private readonly worldScale: number;
  private readonly assetBase: string;
  private sharedShadowGeometry: THREE.BufferGeometry | null = null;
  private sharedShadowMaterial: THREE.MeshBasicMaterial | null = null;
  private sharedRingGeometry: THREE.RingGeometry | null = null;
  private overlayContainer: HTMLDivElement | null = null;
  private cachedRect: DOMRect | null = null;
  private cachedRectElement: HTMLCanvasElement | null = null;
  private readonly onResizeBound: () => void;
  private onSelectPeer: ((avatar: RemoteWorldAvatar) => void) | null = null;
  private visible = true;
  private ringAnimPhase = 0;

  constructor(
    scene: THREE.Scene,
    shaderGlobals: ElswordShaderGlobals,
    maxAnisotropy = 4,
    worldScale = 0.01,
    assetBase = "/staging/assets"
  ) {
    this.shaderGlobals = shaderGlobals;
    this.maxAnisotropy = maxAnisotropy;
    this.worldScale = worldScale;
    this.assetBase = assetBase;
    this.root.name = "RemotePlayersGroup";
    scene.add(this.root);
    this.ensureOverlayContainer();
    this.onResizeBound = () => {
      this.cachedRect = null;
    };
    if (typeof window !== "undefined") {
      window.addEventListener("resize", this.onResizeBound, { passive: true });
      window.addEventListener("orientationchange", this.onResizeBound, { passive: true });
      window.visualViewport?.addEventListener("resize", this.onResizeBound, { passive: true });
    }
  }

  public setOnSelectPeer(cb: ((avatar: RemoteWorldAvatar) => void) | null): void {
    this.onSelectPeer = cb;
  }

  public dispose(): void {
    this.clearAll();
    if (this.sharedShadowMaterial) {
      this.sharedShadowMaterial.map?.dispose();
      this.sharedShadowMaterial.dispose();
      this.sharedShadowMaterial = null;
    }
    if (this.sharedShadowGeometry) {
      this.sharedShadowGeometry.dispose();
      this.sharedShadowGeometry = null;
    }
    if (this.sharedRingGeometry) {
      this.sharedRingGeometry.dispose();
      this.sharedRingGeometry = null;
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this.onResizeBound);
      window.removeEventListener("orientationchange", this.onResizeBound);
      window.visualViewport?.removeEventListener("resize", this.onResizeBound);
    }
    this.overlayContainer?.remove();
    this.overlayContainer = null;
  }

  /**
   * Registers an authoritative manifest field GLB URL (e.g. from `CharacterFactory`) so
   * remote players stay 100% single-source-of-truth aligned with the local hero loader.
   */
  public registerHeroGlbUrl(heroId: string, url: string): void {
    const key = normalizeRemoteHeroId(heroId);
    const clean = (url || "").trim();
    if (!clean) return;
    this.manifestHeroGlbUrls.set(key, resolveCdnAssetUrl(clean));
  }

  /**
   * Shares an already-fetched local hero GLB buffer so friends playing the same hero
   * materialize instantaneously with zero duplicate network fetches.
   */
  public primeHeroGlbBuffer(heroId: string, buf: ArrayBuffer): void {
    const key = normalizeRemoteHeroId(heroId);
    if (!HERO_FIELD_GLB_PATHS[key] || !buf || buf.byteLength === 0) return;
    if (!this.glbBufferCache.has(key)) {
      this.glbBufferCache.set(key, buf.slice(0));
    }
  }

  public getDiagnostics(): RemotePlayerDiagnostics {
    let mountedRigCount = 0;
    let loadingRigCount = 0;
    let failedRigCount = 0;
    for (const ent of this.entities.values()) {
      if (ent.modelRoot) mountedRigCount += 1;
      else if (ent.loadingRig || ent.nextRigRetryAtMs > 0) loadingRigCount += 1;
      else if (ent.rigFailed) failedRigCount += 1;
    }
    return {
      visible: this.visible,
      peerCount: this.entities.size,
      mountedRigCount,
      loadingRigCount,
      failedRigCount,
      cachedHeroGlbs: Array.from(this.glbBufferCache.keys()).sort(),
    };
  }

  private createSharedContactShadow(): THREE.Mesh | null {
    if (typeof document === "undefined") return null;
    if (!this.sharedShadowGeometry || !this.sharedShadowMaterial) {
      const template = createContactShadowMesh();
      this.sharedShadowGeometry = template.geometry;
      this.sharedShadowMaterial = template.material as THREE.MeshBasicMaterial;
    }
    const mesh = new THREE.Mesh(this.sharedShadowGeometry, this.sharedShadowMaterial);
    mesh.name = "Remote_ContactShadow";
    mesh.renderOrder = 1;
    return mesh;
  }

  private createPresenceRing(nickname: string): THREE.Mesh {
    if (!this.sharedRingGeometry) {
      this.sharedRingGeometry = new THREE.RingGeometry(0.32, 0.44, 24);
      this.sharedRingGeometry.rotateX(-Math.PI / 2);
    }
    const hue = hashSenderHue(nickname);
    const color = new THREE.Color().setHSL(hue / 360, 0.85, 0.66);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.sharedRingGeometry, mat);
    ring.name = "Remote_LoadingPresenceRing";
    ring.position.y = 0.04;
    ring.renderOrder = 2;
    return ring;
  }

  private removePresenceRing(ent: RemotePlayerEntity): void {
    if (!ent.loadingRing) return;
    ent.wrapper.remove(ent.loadingRing);
    (ent.loadingRing.material as THREE.Material).dispose();
    ent.loadingRing = null;
  }

  private ensureOverlayContainer(): void {
    if (typeof document === "undefined" || this.overlayContainer) return;
    const el = document.createElement("div");
    el.id = "el-remote-players-overlay";
    el.style.cssText =
      "position:fixed;inset:0;pointer-events:none;z-index:18;overflow:hidden;contain:layout style;";
    document.body.appendChild(el);
    this.overlayContainer = el;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.visible = visible;
    if (!visible) {
      for (const ent of this.entities.values()) {
        if (ent.plateEl && ent.lastPlateVisible) {
          ent.plateEl.style.transform = "translate3d(-9999px, -9999px, 0)";
        }
        ent.lastPlateVisible = false;
      }
    }
    if (this.overlayContainer) {
      this.overlayContainer.style.display = visible ? "" : "none";
    }
  }

  public getRemoteCount(): number {
    return this.entities.size;
  }

  public hasPlayer(peerId: string): boolean {
    return this.entities.has(peerId);
  }

  public clearAll(): void {
    for (const ent of this.entities.values()) {
      this.disposeEntity(ent);
    }
    this.entities.clear();
  }

  public syncSnapshot(remotes: RemoteWorldAvatar[]): void {
    const incomingIds = new Set(remotes.map((r) => r.peer_id));
    for (const [pid, ent] of this.entities.entries()) {
      if (!incomingIds.has(pid)) {
        this.disposeEntity(ent);
        this.entities.delete(pid);
      }
    }
    for (const av of remotes.slice(0, MAX_REMOTE_RENDERED)) {
      this.upsertPlayer(av);
    }
  }

  public upsertPlayer(avatar: RemoteWorldAvatar): void {
    const normalizedHeroId = normalizeRemoteHeroId(avatar.hero_id);
    const existing = this.entities.get(avatar.peer_id);
    if (existing) {
      const now = Date.now();
      const heroChanged = existing.loadedHeroId !== normalizedHeroId;
      existing.avatar = { ...avatar, hero_id: normalizedHeroId };
      const dx = avatar.pos[0] - existing.curPosCm[0];
      const dy = avatar.pos[1] - existing.curPosCm[1];
      const dz = avatar.pos[2] - existing.curPosCm[2];
      if (dx * dx + dy * dy + dz * dz > TELEPORT_SNAP_CM_SQ) {
        existing.curPosCm = [...avatar.pos];
        existing.prevPosCm = [...avatar.pos];
        existing.prevSampleMs = now;
      } else {
        existing.prevPosCm = [...existing.targetPosCm];
        existing.prevSampleMs = existing.targetSampleMs;
      }
      existing.targetPosCm = [...avatar.pos];
      existing.targetSampleMs = now;
      existing.velCm = [...avatar.vel];
      existing.targetYaw = computeRemoteYaw(avatar.vel, avatar.is_right);
      existing.lastUpdateMs = now;
      this.refreshPlateLabel(existing);
      if (heroChanged) {
        existing.rigRetryCount = 0;
        existing.nextRigRetryAtMs = 0;
        existing.rigFailed = false;
        void this.mountHeroRig(existing, normalizedHeroId);
      } else if (!existing.modelRoot && !existing.loadingRig) {
        existing.nextRigRetryAtMs = 0;
        existing.rigFailed = false;
        void this.mountHeroRig(existing, normalizedHeroId);
      }
      return;
    }

    if (this.entities.size >= MAX_REMOTE_RENDERED) return;

    const wrapper = new THREE.Group();
    wrapper.name = `RemotePlayer_${avatar.peer_id}`;
    const shadow = this.createSharedContactShadow();
    if (shadow) {
      // Micro-stagger Y per peer so contact shadows never z-fight when friends stand side-by-side at spawn
      shadow.position.y = 0.02 + (hashSenderHue(avatar.peer_id) % 7) * 0.001;
      wrapper.add(shadow);
    }
    const loadingRing = this.createPresenceRing(avatar.nickname);
    wrapper.add(loadingRing);
    this.root.add(wrapper);

    const yaw = computeRemoteYaw(avatar.vel, avatar.is_right);
    wrapper.position.set(
      avatar.pos[0] * this.worldScale,
      avatar.pos[1] * this.worldScale,
      -avatar.pos[2] * this.worldScale
    );
    wrapper.rotation.y = yaw;

    const now = Date.now();
    const { plateEl, bubbleEl } = this.createPlateDom(avatar);
    const ent: RemotePlayerEntity = {
      peerId: avatar.peer_id,
      avatar: { ...avatar, hero_id: normalizedHeroId },
      wrapper,
      modelRoot: null,
      shadow,
      loadingRing,
      mixer: null,
      actions: new Map(),
      activeClip: "",
      loadedHeroId: "",
      loadingRig: false,
      rigRetryCount: 0,
      nextRigRetryAtMs: 0,
      rigFailed: false,
      loadSeq: 0,
      curPosCm: [...avatar.pos],
      prevPosCm: [...avatar.pos],
      prevSampleMs: now,
      targetPosCm: [...avatar.pos],
      targetSampleMs: now,
      velCm: [...avatar.vel],
      curYaw: yaw,
      targetYaw: yaw,
      lastUpdateMs: now,
      chatText: null,
      chatExpiresAtMs: 0,
      plateEl,
      bubbleEl,
      lastPlateX: -9999,
      lastPlateY: -9999,
      lastPlateVisible: false,
    };
    this.entities.set(avatar.peer_id, ent);
    void this.mountHeroRig(ent, normalizedHeroId);
  }

  public applyMovement(delta: {
    peer_id: string;
    pos: [number, number, number];
    vel: [number, number, number];
    is_right: boolean;
    anim_state: string;
    pose_id: string | null;
    updated_at_ms: number;
  }): void {
    const ent = this.entities.get(delta.peer_id);
    if (!ent) return;
    const now = Date.now();
    const dx = delta.pos[0] - ent.curPosCm[0];
    const dy = delta.pos[1] - ent.curPosCm[1];
    const dz = delta.pos[2] - ent.curPosCm[2];
    if (dx * dx + dy * dy + dz * dz > TELEPORT_SNAP_CM_SQ) {
      ent.curPosCm = [...delta.pos];
      ent.prevPosCm = [...delta.pos];
      ent.prevSampleMs = now;
    } else {
      ent.prevPosCm = [...ent.targetPosCm];
      ent.prevSampleMs = ent.targetSampleMs;
    }
    ent.targetPosCm = [...delta.pos];
    ent.targetSampleMs = now;
    ent.velCm = [...delta.vel];
    ent.avatar.pos = [...delta.pos];
    ent.avatar.vel = [...delta.vel];
    ent.avatar.is_right = delta.is_right;
    ent.avatar.anim_state = delta.anim_state;
    ent.avatar.pose_id = delta.pose_id;
    ent.targetYaw = computeRemoteYaw(delta.vel, delta.is_right);
    ent.lastUpdateMs = now;
  }

  public removePlayer(peerId: string): void {
    const ent = this.entities.get(peerId);
    if (!ent) return;
    this.disposeEntity(ent);
    this.entities.delete(peerId);
  }

  public showChatBubble(peerId: string, text: string): void {
    const ent = this.entities.get(peerId);
    if (!ent || !ent.bubbleEl) return;
    const trimmed = text.trim().slice(0, 140);
    if (!trimmed) return;
    ent.chatText = trimmed;
    ent.chatExpiresAtMs = Date.now() + 5_500;
    ent.bubbleEl.textContent = trimmed;
    ent.bubbleEl.style.display = "block";
  }

  private createPlateDom(avatar: RemoteWorldAvatar): {
    plateEl: HTMLDivElement | null;
    bubbleEl: HTMLDivElement | null;
  } {
    this.ensureOverlayContainer();
    if (!this.overlayContainer || typeof document === "undefined") {
      return { plateEl: null, bubbleEl: null };
    }
    const plateEl = document.createElement("div");
    plateEl.style.cssText =
      "position:absolute;left:0;top:0;transform:translate3d(-9999px,-9999px,0);will-change:transform;display:flex;flex-direction:column;align-items:center;gap:4px;pointer-events:none;";

    const bubbleEl = document.createElement("div");
    bubbleEl.style.cssText =
      "display:none;position:relative;max-width:230px;padding:7px 11px;border-radius:14px;background:rgba(12,18,34,0.92);border:1.5px solid rgba(114,225,255,0.55);color:#f8fafc;font:600 12.5px/1.32 system-ui,sans-serif;text-align:center;box-shadow:0 8px 20px rgba(0,0,0,0.45);backdrop-filter:blur(8px);word-break:break-word;";
    plateEl.appendChild(bubbleEl);

    const tagEl = document.createElement("button");
    tagEl.type = "button";
    tagEl.dataset.role = "tag";
    tagEl.title = `Tap to whisper ${avatar.nickname}`;
    tagEl.style.cssText =
      "pointer-events:auto;cursor:pointer;display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;background:rgba(10,16,30,0.84);border:1px solid rgba(114,225,255,0.48);color:#f1f9ff;font:700 11px/1.25 system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap;text-shadow:0 1px 2px #000;box-shadow:0 3px 10px rgba(0,0,0,0.38);";
    tagEl.addEventListener("click", (e) => {
      e.stopPropagation();
      const liveEnt = this.entities.get(avatar.peer_id);
      if (liveEnt) {
        this.onSelectPeer?.(liveEnt.avatar);
      }
    });
    plateEl.appendChild(tagEl);

    this.overlayContainer.appendChild(plateEl);
    this.setTagText(tagEl, bubbleEl, avatar);
    return { plateEl, bubbleEl };
  }

  private setTagText(tagEl: HTMLElement, bubbleEl: HTMLElement | null, avatar: RemoteWorldAvatar): void {
    const hue = hashSenderHue(avatar.nickname);
    tagEl.style.borderColor = `hsla(${hue}, 82%, 68%, 0.65)`;
    if (bubbleEl) {
      bubbleEl.style.borderColor = `hsla(${hue}, 82%, 68%, 0.72)`;
    }
    tagEl.title = `Tap to whisper ${avatar.nickname}`;
    tagEl.replaceChildren();

    const dot = document.createElement("span");
    dot.style.cssText = `width:7px;height:7px;border-radius:50%;flex-shrink:0;background:hsl(${hue},88%,66%);box-shadow:0 0 6px hsla(${hue},88%,66%,0.75);`;

    if (avatar.guild_name && avatar.guild_name.trim()) {
      const guildSpan = document.createElement("span");
      const emblem = avatar.guild_emblem?.trim() ? `${avatar.guild_emblem.trim()} ` : "";
      guildSpan.textContent = `[${emblem}${avatar.guild_name.trim()}]`;
      guildSpan.style.cssText = "color:#fde68a;font-size:10px;opacity:0.92;";
      tagEl.append(dot, guildSpan);
    } else {
      tagEl.append(dot);
    }

    const nameSpan = document.createElement("span");
    nameSpan.textContent = avatar.nickname;
    nameSpan.style.color = `hsl(${hue}, 92%, 84%)`;

    tagEl.append(nameSpan);
  }

  private refreshPlateLabel(ent: RemotePlayerEntity): void {
    const tagEl = ent.plateEl?.querySelector<HTMLElement>('[data-role="tag"]');
    if (tagEl) this.setTagText(tagEl, ent.bubbleEl, ent.avatar);
  }

  private async ensureHeroGlbBuffer(heroId: string): Promise<ArrayBuffer | null> {
    const key = normalizeRemoteHeroId(heroId);
    const cached = this.glbBufferCache.get(key);
    if (cached) return cached;
    const inflight = this.glbInFlight.get(key);
    if (inflight) return inflight;

    const promise = (async (): Promise<ArrayBuffer | null> => {
      const candidates: string[] = [];
      const manifestUrl = this.manifestHeroGlbUrls.get(key);
      if (manifestUrl) candidates.push(manifestUrl);
      const canonicalUrl = resolveRemoteHeroGlbUrl(key, this.assetBase);
      if (!candidates.includes(canonicalUrl)) candidates.push(canonicalUrl);
      const fallbackRel = HERO_FIELD_GLB_FALLBACKS[key];
      if (fallbackRel) {
        const fbUrl = resolveCdnAssetUrl(`${this.assetBase.replace(/\/+$/, "")}/${fallbackRel}`);
        if (!candidates.includes(fbUrl)) candidates.push(fbUrl);
      }

      try {
        for (const url of candidates) {
          const resp = await fetch(url);
          if (resp.ok) {
            const buf = await resp.arrayBuffer();
            if (buf.byteLength > 0) {
              this.glbBufferCache.set(key, buf);
              return buf;
            }
          } else {
            console.warn(`[RemotePlayerManager] Failed to fetch hero GLB '${key}' (${resp.status}): ${url}`);
          }
        }
        return null;
      } catch (err) {
        console.warn(`[RemotePlayerManager] Error fetching hero GLB '${key}':`, err);
        return null;
      } finally {
        this.glbInFlight.delete(key);
      }
    })();
    this.glbInFlight.set(key, promise);
    return promise;
  }

  private scheduleRigRetry(ent: RemotePlayerEntity): void {
    if (!this.entities.has(ent.peerId) || ent.modelRoot) return;
    if (ent.rigRetryCount < RIG_RETRY_BACKOFF_MS.length) {
      const delayMs = RIG_RETRY_BACKOFF_MS[ent.rigRetryCount];
      ent.rigRetryCount += 1;
      ent.nextRigRetryAtMs = Date.now() + delayMs;
      ent.rigFailed = false;
    } else {
      ent.nextRigRetryAtMs = 0;
      ent.rigFailed = true;
    }
  }

  private async mountHeroRig(ent: RemotePlayerEntity, heroId: string): Promise<void> {
    const seq = ++ent.loadSeq;
    ent.loadingRig = true;
    ent.nextRigRetryAtMs = 0;
    try {
      const buf = await this.ensureHeroGlbBuffer(heroId);
      if (!this.entities.has(ent.peerId) || ent.loadSeq !== seq) return;
      if (!buf) {
        this.scheduleRigRetry(ent);
        return;
      }

      // Parse an isolated copy per peer (identical to renderer.ts:760) so disposing a leaving
      // peer's BufferGeometry never corrupts another peer sharing the same hero!
      const gltf = await this.loader.parseAsync(buf.slice(0), "");
      if (!this.entities.has(ent.peerId) || ent.loadSeq !== seq) {
        disposeShadedObjectTree(gltf.scene);
        return;
      }

      if (ent.modelRoot) {
        ent.mixer?.stopAllAction();
        ent.wrapper.remove(ent.modelRoot);
        disposeShadedObjectTree(ent.modelRoot);
        ent.modelRoot = null;
        ent.mixer = null;
        ent.actions.clear();
        ent.activeClip = "";
      }

      // Hero field GLBs are already exported in meters (~1.7m tall); do NOT multiply by worldScale (0.01)!
      // Mount onto wrapper & update world matrices BEFORE applying shader so mirrored determinants are exact.
      ent.wrapper.add(gltf.scene);
      ent.wrapper.updateMatrixWorld(true);

      const meshes: Array<THREE.Mesh | THREE.SkinnedMesh> = [];
      gltf.scene.traverse((obj) => {
        if ((obj as THREE.SkinnedMesh).isSkinnedMesh || (obj as THREE.Mesh).isMesh) {
          // Animated KAC skinned rigs have static bind-pose bounds; prevent false frustum culling.
          obj.frustumCulled = false;
          meshes.push(obj as THREE.Mesh | THREE.SkinnedMesh);
        }
      });
      for (const mesh of meshes) {
        applyElswordCharacterShader(mesh, this.shaderGlobals, mesh.name, this.maxAnisotropy, {
          enableOutline: true,
        });
      }
      ent.modelRoot = gltf.scene;
      ent.loadedHeroId = heroId;
      ent.rigRetryCount = 0;
      ent.nextRigRetryAtMs = 0;
      ent.rigFailed = false;
      this.removePresenceRing(ent);

      const clips = gltf.animations ?? [];
      if (clips.length > 0) {
        const mixer = new THREE.AnimationMixer(gltf.scene);
        ent.mixer = mixer;
        for (const clip of clips) {
          ent.actions.set(clip.name, mixer.clipAction(clip));
        }
        this.selectClip(ent, ent.avatar.anim_state || "wait", ent.avatar.pose_id);
        mixer.update(0);
      }
    } catch (err) {
      console.warn(`[RemotePlayerManager] Failed to mount hero rig '${heroId}':`, err);
      if (ent.loadSeq === seq) {
        this.scheduleRigRetry(ent);
      }
    } finally {
      if (ent.loadSeq === seq) {
        ent.loadingRig = false;
      }
    }
  }

  private selectClip(ent: RemotePlayerEntity, animState: string, poseId?: string | null): void {
    if (!ent.mixer || ent.actions.size === 0) return;
    const keys = Array.from(ent.actions.keys());
    let desired = "";

    // 1. Honor explicit synced emote/pose clip when stationary (e.g., /dance, /sit, /wave, Pose Picker)
    if (poseId && poseId.trim()) {
      const target = poseId.trim();
      const targetLower = target.toLowerCase();
      desired =
        (ent.actions.has(target) ? target : "") ||
        keys.find((k) => k.toLowerCase() === targetLower) ||
        keys.find((k) => k.toLowerCase().includes(targetLower)) ||
        "";
    }

    // 2. Otherwise fall back to locomotion state (run / walk / jump / idle)
    if (!desired) {
      const lower = animState.toLowerCase();
      if (lower.includes("run") || lower.includes("walk") || lower.includes("dash")) {
        desired =
          keys.find((k) => /dash|run/i.test(k)) ??
          keys.find((k) => /walk/i.test(k)) ??
          keys[0];
      } else if (lower.includes("jump") || lower.includes("fall")) {
        desired = keys.find((k) => /jump/i.test(k)) ?? keys[0];
      } else {
        desired = keys.find((k) => /^wait$/i.test(k)) ?? keys.find((k) => /wait|idle/i.test(k)) ?? keys[0];
      }
    }

    if (!desired || desired === ent.activeClip) return;
    const prev = ent.actions.get(ent.activeClip);
    const next = ent.actions.get(desired);
    if (!next) return;
    next.reset().setLoop(THREE.LoopRepeat, Infinity).play();
    if (prev && prev !== next) {
      prev.crossFadeTo(next, 0.14, false);
    }
    ent.activeClip = desired;
  }

  /**
   * Advances 3D positions, ground conformation, animations, loading rings, and bounded GLB retries.
   * Split from `updateOverlays()` so `ElswordRenderer` can project overlays AFTER `camera.lookAt()`.
   */
  public updateTransforms(dt: number, groundConformer: WorldGroundConformer): void {
    if (!this.visible || this.entities.size === 0) return;
    const clampedDt = Math.min(Math.max(dt, 0.001), 0.1);
    const blendAlpha = 1 - Math.exp(-22 * clampedDt);
    const yawAlpha = 1 - Math.exp(-18 * clampedDt);
    const now = Date.now();
    const renderTime = now - INTERP_DELAY_MS;
    this.ringAnimPhase += clampedDt * 3.2;

    for (const ent of this.entities.values()) {
      // Bounded automatic retry on failed hero GLB fetch so transient errors never leave friends invisible
      if (!ent.modelRoot && !ent.loadingRig && ent.nextRigRetryAtMs > 0 && now >= ent.nextRigRetryAtMs) {
        ent.nextRigRetryAtMs = 0;
        void this.mountHeroRig(ent, ent.avatar.hero_id);
      }
      if (ent.loadingRing) {
        const pulse = 0.92 + 0.12 * Math.sin(this.ringAnimPhase);
        ent.loadingRing.scale.set(pulse, 1, pulse);
        ent.loadingRing.rotation.y += clampedDt * 1.4;
      }

      // Industry-standard 2-point timestamped snapshot interpolation + damped 120ms dead-reckoning
      let desiredX: number;
      let desiredY: number;
      let desiredZ: number;
      const spanMs = ent.targetSampleMs - ent.prevSampleMs;
      if (spanMs > 1 && renderTime <= ent.targetSampleMs) {
        const t = Math.min(1, Math.max(0, (renderTime - ent.prevSampleMs) / spanMs));
        desiredX = ent.prevPosCm[0] + (ent.targetPosCm[0] - ent.prevPosCm[0]) * t;
        desiredY = ent.prevPosCm[1] + (ent.targetPosCm[1] - ent.prevPosCm[1]) * t;
        desiredZ = ent.prevPosCm[2] + (ent.targetPosCm[2] - ent.prevPosCm[2]) * t;
      } else {
        const overshootSecs = Math.min(0.12, Math.max(0, (renderTime - ent.targetSampleMs) / 1000));
        // Exponential velocity decay prevents overshooting through walls during packet jitter
        const damp = overshootSecs > 0 ? (1 - Math.exp(-6 * overshootSecs)) / 6 : 0;
        desiredX = ent.targetPosCm[0] + ent.velCm[0] * damp;
        desiredY = ent.targetPosCm[1] + ent.velCm[1] * damp;
        desiredZ = ent.targetPosCm[2] + ent.velCm[2] * damp;
      }

      ent.curPosCm[0] += (desiredX - ent.curPosCm[0]) * blendAlpha;
      ent.curPosCm[1] += (desiredY - ent.curPosCm[1]) * blendAlpha;
      ent.curPosCm[2] += (desiredZ - ent.curPosCm[2]) * blendAlpha;

      // Shortest-angle yaw interpolation
      let dyaw = ent.targetYaw - ent.curYaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      ent.curYaw += dyaw * yawAlpha;

      const wx = ent.curPosCm[0] * this.worldScale;
      const rawWy = ent.curPosCm[1] * this.worldScale;
      const wz = -ent.curPosCm[2] * this.worldScale;
      const wy =
        groundConformer.sampleSurfaceY(wx, wz, rawWy, {
          maxLiftAboveM: 0.55,
          maxDropBelowM: 0.55,
        }) ?? rawWy;

      ent.wrapper.position.set(wx, wy, wz);
      ent.wrapper.rotation.y = ent.curYaw;

      const horizSpeed = Math.hypot(ent.velCm[0], ent.velCm[2]);
      const inferredAnim =
        ent.avatar.anim_state && ent.avatar.anim_state !== "wait"
          ? ent.avatar.anim_state
          : horizSpeed > 15
            ? "run"
            : "wait";
      const activePose = horizSpeed <= 15 && inferredAnim === "wait" ? ent.avatar.pose_id : null;
      this.selectClip(ent, inferredAnim, activePose);
      ent.mixer?.update(clampedDt);

      // Chat bubble expiry
      if (ent.chatText && now >= ent.chatExpiresAtMs && ent.bubbleEl) {
        ent.chatText = null;
        ent.bubbleEl.style.display = "none";
      }
    }
  }

  /**
   * Projects floating 3D nameplates & overhead chat bubbles AFTER camera matrices are finalized
   * (zero 1-frame camera lag, zero forced layout reflows when `rectOverride` is provided).
   */
  public updateOverlays(
    camera: THREE.PerspectiveCamera,
    domElement: HTMLCanvasElement,
    rectOverride?: { left: number; top: number; width: number; height: number }
  ): void {
    if (!this.visible || this.entities.size === 0) return;
    let rect: { left: number; top: number; width: number; height: number };
    if (rectOverride) {
      rect = rectOverride;
    } else {
      if (!this.cachedRect || this.cachedRectElement !== domElement) {
        this.cachedRect = domElement.getBoundingClientRect();
        this.cachedRectElement = domElement;
      }
      rect = this.cachedRect;
    }

    for (const ent of this.entities.values()) {
      if (!ent.plateEl) continue;
      const pos = ent.wrapper.position;
      this.tmpProj.set(pos.x, pos.y + 2.05, pos.z).project(camera);
      const onScreen =
        this.tmpProj.z > -1 &&
        this.tmpProj.z < 1 &&
        this.tmpProj.x >= -1.05 &&
        this.tmpProj.x <= 1.05 &&
        this.tmpProj.y >= -1.05 &&
        this.tmpProj.y <= 1.05;
      if (onScreen) {
        const sx = Math.round(rect.left + (this.tmpProj.x * 0.5 + 0.5) * rect.width);
        const sy = Math.round(rect.top + (-this.tmpProj.y * 0.5 + 0.5) * rect.height);
        if (
          !ent.lastPlateVisible ||
          Math.abs(sx - ent.lastPlateX) >= 1 ||
          Math.abs(sy - ent.lastPlateY) >= 1
        ) {
          ent.plateEl.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -100%)`;
          ent.lastPlateX = sx;
          ent.lastPlateY = sy;
          ent.lastPlateVisible = true;
        }
      } else if (ent.lastPlateVisible) {
        ent.plateEl.style.transform = "translate3d(-9999px, -9999px, 0)";
        ent.lastPlateVisible = false;
      }
    }
  }

  public update(
    dt: number,
    groundConformer: WorldGroundConformer,
    camera: THREE.PerspectiveCamera,
    domElement: HTMLCanvasElement
  ): void {
    this.updateTransforms(dt, groundConformer);
    this.updateOverlays(camera, domElement);
  }

  private disposeEntity(ent: RemotePlayerEntity): void {
    ent.loadSeq += 1;
    ent.mixer?.stopAllAction();
    if (ent.modelRoot) {
      disposeShadedObjectTree(ent.modelRoot);
    }
    this.removePresenceRing(ent);
    this.root.remove(ent.wrapper);
    ent.plateEl?.remove();
  }
}

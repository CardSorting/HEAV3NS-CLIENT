/**
 * Three.js WebGL2 Presentation Renderer for HEAV3NS-CLIENT.
 * Renders real Ruben Village (.Y -> GLB), authentic 2.5D LineMap rail overlay,
 * 7-part modular Elsword Swordman (.X + 68-bone KSM + 31 real KAC field/combat/skill clips),
 * and 15 real original KOG 3D skill effect GLBs (zero placeholder primitive geometry).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { CharacterRuntimeProfile } from "../characters/types";
import type { EquipSlotId, InventoryItem } from "../inventory/types";
import type { LineSegmentInput, PlayerPose } from "../wasm/coreBridge";
import {
  applyElswordCharacterShader,
  createContactShadowMesh,
  disposeShadedObjectTree,
  type ElswordShaderGlobals,
} from "./characterShaders";
import { EquipmentVisualManager, type GearManifest } from "./equipmentVisuals";
import { compute25DCharacterYaw } from "./orientation";
import { buildGraphicNovelEnvironment } from "./rendering/environmentBuilder";
import { GraphicNovelLightingRig } from "./rendering/lightingRig";
import {
  probeWebGLCapabilities,
  resolveRenderQualityProfile,
  type RenderQualityProfile,
  type RenderQualityTier,
  type WebGLDeviceCaps,
} from "./rendering/qualityProfile";
import { RenderTelemetryTracker, type RenderTelemetrySnapshot } from "./rendering/renderTelemetry";
import { SkillFxManager, type FxManifest } from "./skillFxManager";

export class ElswordRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly skillFx: SkillFxManager;
  public readonly equipmentVisuals: EquipmentVisualManager;
  public readonly lightingRig: GraphicNovelLightingRig;
  public readonly shaderGlobals: ElswordShaderGlobals;
  public readonly telemetry = new RenderTelemetryTracker();
  public readonly deviceCaps: WebGLDeviceCaps;
  public qualityProfile: RenderQualityProfile;
  private forcedQualityTier?: RenderQualityTier;
  private readonly loader = new GLTFLoader();
  private readonly worldScale: number;
  private readonly maxAnisotropy: number;

  private contactShadow: THREE.Mesh | null = null;
  private lastGroundY = 0.68;

  private playerRoot: THREE.Group | null = null;
  private activeProfile: CharacterRuntimeProfile | null = null;
  private activeCharacterId = "";
  private readonly characterGlbCache = new Map<string, ArrayBuffer>();
  private inFlightCharacter: { id: string; promise: Promise<string[]> } | null = null;
  private characterLoadSeq = 0;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  public clipNames: string[] = [];
  private activeClip = "";
  private activeActionSeq = -1;
  private overrideClip: string | null = null;
  private lineMapGroup: THREE.Group | null = null;

  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private readonly tmpTargetCam = new THREE.Vector3();
  private readonly tmpTargetLook = new THREE.Vector3();
  private camInit = false;
  private shakeAmp = 0;
  private shakeTimer = 0;

  private auraObj: THREE.Object3D | null = null;
  private auraLight: THREE.PointLight | null = null;

  public onActionStarted: ((clipName: string) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, worldScale = 0.01) {
    this.worldScale = worldScale;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.telemetry.attachShaderDiagnostics(this.renderer);
    this.deviceCaps = probeWebGLCapabilities(this.renderer);
    this.qualityProfile = resolveRenderQualityProfile(this.deviceCaps);

    this.renderer.setPixelRatio(this.qualityProfile.effectiveDpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = this.qualityProfile.shadowType;
    this.maxAnisotropy = this.qualityProfile.maxAnisotropy;

    this.scene = new THREE.Scene();
    // Authentic Ruben Village sky/fog tint from ruben_village.lua SetFogWorld(0.757, 0.949, 0.902)
    this.scene.background = new THREE.Color(0x9be2e8);
    this.scene.fog = new THREE.Fog(0xc1f2e6, 58.0, 265.0);

    const isCompactViewport = window.innerWidth <= 1024 || window.innerHeight <= 540;
    this.camera = new THREE.PerspectiveCamera(
      isCompactViewport ? 48 : 45,
      window.innerWidth / window.innerHeight,
      0.2,
      500
    );

    // Centralized graphic-novel lighting rig with light-space texel-snapped directional shadow camera
    this.lightingRig = new GraphicNovelLightingRig(this.scene, this.qualityProfile);
    this.shaderGlobals = this.lightingRig.shaderGlobals;
    this.skillFx = new SkillFxManager(
      this.scene,
      undefined,
      this.shaderGlobals,
      this.maxAnisotropy
    );
    this.skillFx.setMaxActiveFx(this.qualityProfile.maxActiveFx);
    this.equipmentVisuals = new EquipmentVisualManager(this.shaderGlobals, this.maxAnisotropy);

    window.addEventListener("resize", () => this.handleViewportResize());
  }

  private handleViewportResize(): void {
    this.deviceCaps.viewportWidth = window.innerWidth;
    this.deviceCaps.viewportHeight = window.innerHeight;
    this.deviceCaps.devicePixelRatio = window.devicePixelRatio || 1;
    this.applyQualityProfile(resolveRenderQualityProfile(this.deviceCaps, this.forcedQualityTier));
  }

  private applyQualityProfile(next: RenderQualityProfile): void {
    this.qualityProfile = next;
    this.renderer.setPixelRatio(next.effectiveDpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    if (this.renderer.shadowMap.type !== next.shadowType) {
      this.renderer.shadowMap.type = next.shadowType;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.lightingRig.applyQualityProfile(next);
    this.skillFx.setMaxActiveFx(next.maxActiveFx);

    const compact = window.innerWidth <= 1024 || window.innerHeight <= 540;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.fov = compact ? 48 : 45;
    this.camera.updateProjectionMatrix();
  }

  /** Allows manual or automated QA switching across desktop/tablet/mobile quality tiers at runtime. */
  setQualityTier(tier?: RenderQualityTier): RenderQualityProfile {
    this.forcedQualityTier = tier;
    this.applyQualityProfile(resolveRenderQualityProfile(this.deviceCaps, tier));
    return this.qualityProfile;
  }

  getTelemetry(): RenderTelemetrySnapshot {
    return this.telemetry.getSnapshot(
      this.renderer,
      this.deviceCaps,
      this.qualityProfile,
      this.lightingRig.shadowTexelSize,
      this.skillFx.getActiveFxCount()
    );
  }

  async loadSkillEffects(baseUrl = "/staging/assets"): Promise<FxManifest> {
    const manifest = await this.skillFx.loadFromManifest(baseUrl);
    // Attach real extracted DownEffect_ShockWave.X crimson aura mesh to playerRoot when ready
    if (this.playerRoot && !this.auraObj) {
      this.attachRealAwakeningAura();
    }
    return manifest;
  }

  async loadGearManifest(baseUrl = "/staging/assets"): Promise<GearManifest | null> {
    return this.equipmentVisuals.loadManifest(baseUrl);
  }

  async syncEquippedVisuals(equipped: Partial<Record<EquipSlotId, InventoryItem>>): Promise<void> {
    await this.equipmentVisuals.syncEquipped(equipped);
  }

  private attachRealAwakeningAura(): void {
    if (!this.playerRoot) return;
    const built = this.skillFx.createMeshClone("shockwave", 0xff2a3c, 0.72);
    if (!built) return;
    built.obj.position.y = 0.08;
    built.obj.scale.set(0.85, 0.65, 0.85);
    built.obj.visible = false;
    this.playerRoot.add(built.obj);
    this.auraObj = built.obj;
  }

  async loadWorldGlb(buffer: ArrayBuffer): Promise<number> {
    const gltf = await this.loader.parseAsync(buffer, "");
    const { root, stats } = buildGraphicNovelEnvironment(
      gltf.scene,
      this.shaderGlobals,
      this.qualityProfile
    );
    this.telemetry.recordWorldStats(stats);
    this.scene.add(root);
    return stats.finalMeshCount;
  }

  getActiveCharacterId(): string {
    return this.activeCharacterId;
  }

  getActiveCharacterProfile(): CharacterRuntimeProfile | null {
    return this.activeProfile;
  }

  /** Hot-swaps the active playable 3D hero in Ruben Village using a `CharacterFactory` profile & 2nd-job class. */
  async switchPlayableCharacter(
    profile: CharacterRuntimeProfile,
    secondClassId?: string
  ): Promise<string[]> {
    this.activeProfile = profile;
    this.skillFx.applyCharacterProfile(profile, secondClassId);
    this.equipmentVisuals.applyCharacterProfile(profile);

    if (this.activeCharacterId === profile.id && this.playerRoot) {
      return this.clipNames;
    }
    if (this.inFlightCharacter && this.inFlightCharacter.id === profile.id) {
      return this.inFlightCharacter.promise;
    }
    const seq = ++this.characterLoadSeq;
    const job = (async () => {
      let buf = this.characterGlbCache.get(profile.id);
      if (!buf) {
        const resp = await fetch(profile.meshes.fieldGlbUrl);
        if (!resp.ok) {
          throw new Error(
            `Failed to fetch field GLB for '${profile.id}': ${profile.meshes.fieldGlbUrl} (${resp.status})`
          );
        }
        buf = await resp.arrayBuffer();
        this.characterGlbCache.set(profile.id, buf);
      }
      if (seq !== this.characterLoadSeq) return this.clipNames;
      return this.loadCharacterGlb(buf.slice(0), profile, seq, secondClassId);
    })().finally(() => {
      if (this.inFlightCharacter?.id === profile.id) {
        this.inFlightCharacter = null;
      }
    });
    this.inFlightCharacter = { id: profile.id, promise: job };
    return job;
  }

  async loadCharacterGlb(
    buffer: ArrayBuffer,
    profileOrId: CharacterRuntimeProfile | string = "elsword",
    expectedSeq?: number,
    secondClassId?: string
  ): Promise<string[]> {
    const profile = typeof profileOrId === "string" ? null : profileOrId;
    const characterId = typeof profileOrId === "string" ? profileOrId : profileOrId.id;
    const seq = expectedSeq ?? ++this.characterLoadSeq;
    if (!this.characterGlbCache.has(characterId)) {
      this.characterGlbCache.set(characterId, buffer.slice(0));
    }
    const gltf = await this.loader.parseAsync(buffer, "");
    if (seq !== this.characterLoadSeq) return this.clipNames;

    const prevPos = this.playerRoot ? this.playerRoot.position.clone() : null;
    const prevRotY = this.playerRoot ? this.playerRoot.rotation.y : 0;

    // Cleanly dispose previous hero rig, mixer, and aura mesh before mounting the newly selected hero
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.mixer.getRoot());
      this.mixer = null;
    }
    if (this.playerRoot) {
      disposeShadedObjectTree(this.playerRoot);
      this.playerRoot = null;
    }
    this.auraObj = null;
    this.auraLight = null;
    this.activeClip = "";
    this.activeActionSeq = -1;
    this.overrideClip = null;

    this.activeCharacterId = characterId;
    if (profile) {
      this.activeProfile = profile;
      this.skillFx.applyCharacterProfile(profile, secondClassId);
    }
    const wrapper = new THREE.Group();
    wrapper.name = `Player_${characterId}`;
    if (prevPos) {
      wrapper.position.copy(prevPos);
      wrapper.rotation.y = prevRotY;
    }
    const meshesToUpgrade: (THREE.Mesh | THREE.SkinnedMesh)[] = [];
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh || (obj as THREE.Mesh).isMesh) {
        obj.frustumCulled = false;
        meshesToUpgrade.push(obj as THREE.Mesh | THREE.SkinnedMesh);
      }
    });
    for (const m of meshesToUpgrade) {
      applyElswordCharacterShader(m, this.shaderGlobals, m.name, this.maxAnisotropy);
    }
    wrapper.add(gltf.scene);

    if (!this.contactShadow) {
      this.contactShadow = createContactShadowMesh();
      this.scene.add(this.contactShadow);
    }

    const light = new THREE.PointLight(0xff3b2f, 0, 5.5);
    light.position.set(0, 1.1, 0.5);
    wrapper.add(light);
    this.auraLight = light;

    this.scene.add(wrapper);
    this.playerRoot = wrapper;
    this.skillFx.attachCharacterRig(gltf.scene);
    this.equipmentVisuals.attachCharacterRig(gltf.scene, profile ?? undefined);
    if (this.skillFx.loadedCount > 0) {
      this.attachRealAwakeningAura();
    }

    this.mixer = new THREE.AnimationMixer(gltf.scene);
    this.actions.clear();
    this.clipNames = [];
    for (const clip of gltf.animations) {
      const act = this.mixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      this.actions.set(clip.name, act);
      this.clipNames.push(clip.name);
    }
    const idleClip = this.actions.has("Wait") ? "Wait" : (this.actions.has("Wait2") ? "Wait2" : this.clipNames[0] ?? "");
    if (idleClip) {
      this.playClip(idleClip, true, true);
    }
    return this.clipNames;
  }

  buildLineMapOverlay(segments: LineSegmentInput[]): void {
    const g = new THREE.Group();
    g.visible = false;
    const mat = new THREE.LineBasicMaterial({ color: 0x00ff88 });
    const pts: THREE.Vector3[] = [];
    for (const s of segments) {
      pts.push(
        new THREE.Vector3(s.start[0] * this.worldScale, s.start[1] * this.worldScale + 0.05, -s.start[2] * this.worldScale),
        new THREE.Vector3(s.end[0] * this.worldScale, s.end[1] * this.worldScale + 0.05, -s.end[2] * this.worldScale)
      );
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    g.add(new THREE.LineSegments(geo, mat));
    this.scene.add(g);
    this.lineMapGroup = g;
  }

  toggleLineMap(): boolean {
    if (!this.lineMapGroup) return false;
    this.lineMapGroup.visible = !this.lineMapGroup.visible;
    return this.lineMapGroup.visible;
  }

  forceClipPreview(name: string | null): void {
    this.overrideClip = name;
    if (name) {
      this.playClip(name, true, true);
    }
  }

  /** Diagnostic snapshot of live skeletal playback for automated idle/motion verification. */
  getAnimationDiagnostics(): {
    characterId: string;
    activeClip: string;
    duration: number;
    time: number;
    effectiveWeight: number;
    running: boolean;
    enabled: boolean;
    clipCount: number;
  } {
    const act = this.actions.get(this.activeClip);
    return {
      characterId: this.activeCharacterId,
      activeClip: this.activeClip,
      duration: act ? act.getClip().duration : 0,
      time: act ? act.time : 0,
      effectiveWeight: act ? act.getEffectiveWeight() : 0,
      running: act ? act.isRunning() : false,
      enabled: act ? act.enabled : false,
      clipCount: this.clipNames.length,
    };
  }

  private resolveClipName(desired: string, loop: boolean): string | null {
    if (desired && this.actions.has(desired)) return desired;
    if (loop) {
      if (this.actions.has("Wait")) return "Wait";
      if (this.actions.has("Wait2")) return "Wait2";
    }
    return null;
  }

  playClip(name: string, loop = true, forceRestart = false, startTime = 0, timeScale = 1.0): void {
    const resolved = this.resolveClipName(name, loop);
    if (!resolved) return;
    if (!forceRestart && this.activeClip === resolved) {
      // Guard against stale paused/disabled weight on active looping idle
      const cur = this.actions.get(resolved);
      if (cur && loop && (!cur.enabled || !cur.isRunning())) {
        cur.enabled = true;
        cur.setEffectiveWeight(1.0);
        cur.play();
      }
      return;
    }
    const next = this.actions.get(resolved);
    if (!next) return;
    const prev = this.actions.get(this.activeClip);

    // Stop any 3rd-party fading actions so rapid transitions never leak ghost weights into idle
    for (const act of this.actions.values()) {
      if (act !== next && act !== prev && act.isRunning()) {
        act.stop();
      }
    }

    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1.0);
    next.timeScale = timeScale;
    if (loop) {
      next.setLoop(THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = false;
    } else {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
      if (startTime > 0) {
        next.time = Math.min(startTime, next.getClip().duration);
      }
    }
    const fade = loop ? 0.08 : 0.025;
    if (prev && prev !== next) {
      if (!loop && prev.loop === THREE.LoopOnce) {
        // Snap cleanly from one combat/skill clip to the next at full 1.0 weight with zero blend lag
        prev.stop();
        next.play();
      } else {
        prev.enabled = true;
        prev.fadeOut(fade);
        next.fadeIn(fade).play();
      }
    } else {
      next.play();
    }
    this.activeClip = resolved;
  }

  update(pose: PlayerPose, dt: number): void {
    const wx = pose.pos[0] * this.worldScale;
    const wy = pose.pos[1] * this.worldScale;
    const wz = -pose.pos[2] * this.worldScale; // LH -> RH
    const yaw = compute25DCharacterYaw(pose.tangent, pose.is_right);

    const rawDesired = this.overrideClip ?? pose.anim_clip;
    const desiredClip = this.resolveClipName(rawDesired, Boolean(this.overrideClip) || pose.anim_loop);
    if (desiredClip) {
      if (this.overrideClip) {
        this.playClip(desiredClip, true, false);
      } else if (!pose.anim_loop) {
        const restarted = pose.action_seq !== this.activeActionSeq || desiredClip !== this.activeClip;
        if (restarted) {
          this.activeActionSeq = pose.action_seq;
          this.playClip(desiredClip, false, true, pose.anim_time, pose.anim_speed || 1.0);
          this.skillFx.onActionStart(pose, wx, wy, wz, yaw);
          this.onActionStarted?.(desiredClip);
        }
      } else {
        this.playClip(desiredClip, true, false, 0, 1.0);
      }
    }

    if (this.mixer) {
      this.mixer.update(dt);
      // Keep one-shot combat/skill KAC clip tightly synchronized to Rust state machine clip-time (respecting ANIM_START_TIME & ANIM_SPEED)
      if (!this.overrideClip && !pose.anim_loop && this.activeClip === desiredClip) {
        const act = this.actions.get(desiredClip);
        if (act) {
          act.timeScale = pose.anim_speed || 1.0;
          if (Math.abs(act.time - pose.anim_time) > 0.03) {
            act.time = Math.min(pose.anim_time, act.getClip().duration);
          }
        }
      }
    }

    if (this.playerRoot) {
      this.playerRoot.position.set(wx, wy, wz);
      // Orient Elsword's local +X forward axis strictly along the 2.5D LineMap rail tangent
      this.playerRoot.rotation.y = yaw;
      this.playerRoot.updateMatrixWorld(true);
    }

    // Update centralized texel-snapped shadow camera & graphic-novel shader globals (0 allocations)
    this.lightingRig.update(wx, wy, wz, dt, pose.awakened_secs, pose.armageddon_secs);

    // Update soft grounded contact shadow disc beneath Elsword's feet
    if (pose.on_ground) {
      this.lastGroundY = wy;
    }
    if (this.contactShadow) {
      const airHeight = Math.max(0, wy - this.lastGroundY);
      const scale = Math.max(0.42, 1.0 - airHeight * 0.16);
      this.contactShadow.position.set(wx, this.lastGroundY + 0.025, wz);
      this.contactShadow.scale.set(scale, 1, scale);
      const mat = this.contactShadow.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0.18, 0.92 - airHeight * 0.25);
    }

    if (this.auraObj && this.auraLight) {
      const awake = pose.awakened_secs > 0;
      const arma = pose.armageddon_secs > 0;
      this.auraObj.visible = awake;
      if (awake) {
        const pulse = 0.85 + 0.14 * Math.sin(performance.now() * 0.012);
        this.auraObj.scale.set(pulse, 0.65, pulse);
        this.auraObj.rotation.y += dt * 3.0;
        this.auraLight.color.setHex(0xff3b2f);
        this.auraLight.intensity = 2.4 + 0.6 * Math.sin(performance.now() * 0.015);
      } else if (arma) {
        this.auraLight.color.setHex(0xffb444);
        this.auraLight.intensity = 1.8 + 0.4 * Math.sin(performance.now() * 0.014);
      } else {
        this.auraLight.intensity = 0;
      }
    }

    if (pose.hit_triggered) {
      this.skillFx.onHitTriggered(pose, wx, wy, wz, yaw);
    }
    if (pose.camera_shake > 0) {
      this.shakeAmp = Math.max(this.shakeAmp, pose.camera_shake * 0.24);
      this.shakeTimer = 0.22;
    }
    this.equipmentVisuals.update(dt, pose.awakened_secs > 0);
    this.skillFx.update(
      dt,
      pose,
      wx,
      wy,
      wz,
      yaw,
      this.equipmentVisuals.getActiveSlashTraceColor()
    );

    // 2.5D side-scroller camera perpendicular to the LineMap rail tangent
    const rx = pose.tangent[0];
    const rz = -pose.tangent[2];
    const rlen = Math.hypot(rx, rz) || 1;
    const nx = -rz / rlen;
    const nz = rx / rlen;
    // 2.5D side-scroller camera perpendicular to the LineMap rail tangent;
    // slightly pull back & raise look target on compact mobile landscape so Elsword frames cleanly above thumb zones.
    const compact = window.innerWidth <= 1024 || window.innerHeight <= 540;
    const camDist = compact ? 10.6 : 9.5;
    const camY = compact ? 2.55 : 2.6;
    const lookY = compact ? 0.95 : 1.25;
    this.tmpTargetCam.set(wx + nx * camDist, wy + camY, wz + nz * camDist);
    this.tmpTargetLook.set(wx, wy + lookY, wz);

    if (!this.camInit) {
      this.camPos.copy(this.tmpTargetCam);
      this.camLook.copy(this.tmpTargetLook);
      this.camInit = true;
    } else {
      const alpha = 1 - Math.exp(-7 * dt);
      this.camPos.lerp(this.tmpTargetCam, alpha);
      this.camLook.lerp(this.tmpTargetLook, alpha);
    }

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = this.shakeTimer / 0.22;
      shakeX = (Math.random() - 0.5) * 2 * this.shakeAmp * decay;
      shakeY = (Math.random() - 0.5) * 2 * this.shakeAmp * decay;
      if (this.shakeTimer === 0) this.shakeAmp = 0;
    }

    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.lookAt(this.camLook.x + shakeX * 0.4, this.camLook.y + shakeY * 0.4, this.camLook.z);
    this.renderer.render(this.scene, this.camera);
    this.telemetry.recordFrameDeltaMs(dt * 1000);
  }
}

/**
 * Three.js WebGL2 Presentation Renderer for HEAV3NS-CLIENT.
 * Renders real Ruben Village (.Y -> GLB), authentic 2.5D LineMap rail overlay,
 * 7-part modular Elsword Swordman (.X + 68-bone KSM + 31 real KAC field/combat/skill clips),
 * and 15 real original KOG 3D skill effect GLBs (zero placeholder primitive geometry).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { EquipSlotId, InventoryItem } from "../inventory/types";
import type { LineSegmentInput, PlayerPose } from "../wasm/coreBridge";
import { EquipmentVisualManager, type GearManifest } from "./equipmentVisuals";
import { compute25DCharacterYaw } from "./orientation";
import { SkillFxManager, type FxManifest } from "./skillFxManager";

export class ElswordRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly skillFx: SkillFxManager;
  public readonly equipmentVisuals: EquipmentVisualManager;
  private readonly loader = new GLTFLoader();
  private readonly worldScale: number;

  private playerRoot: THREE.Group | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  public clipNames: string[] = [];
  private activeClip = "";
  private activeActionSeq = -1;
  private overrideClip: string | null = null;
  private lineMapGroup: THREE.Group | null = null;

  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camInit = false;
  private shakeAmp = 0;
  private shakeTimer = 0;

  private auraObj: THREE.Object3D | null = null;
  private auraLight: THREE.PointLight | null = null;

  public onActionStarted: ((clipName: string) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, worldScale = 0.01) {
    this.worldScale = worldScale;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    const isCompactViewport = window.innerWidth <= 1024 || window.innerHeight <= 540;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, isCompactViewport ? 1.75 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene = new THREE.Scene();
    // Authentic Ruben Village sky/fog tint from ruben_village.lua SetFogWorld(0.757, 0.949, 0.902)
    this.scene.background = new THREE.Color(0x9be2e8);
    this.scene.fog = new THREE.Fog(0xc1f2e6, 62.0, 284.0);

    this.camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.2, 500);
    this.skillFx = new SkillFxManager(this.scene);
    this.equipmentVisuals = new EquipmentVisualManager();

    // Authentic Ruben Village directional sun from ruben_village.lua SetLightPos(50000, 50000, -100000)
    const hemi = new THREE.HemisphereLight(0xeefaff, 0x6b7f5e, 1.15);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff7e6, 1.35);
    sun.position.set(50, 50, 100); // LH -Z -> RH +Z
    this.scene.add(sun);

    window.addEventListener("resize", () => {
      const compact = window.innerWidth <= 1024 || window.innerHeight <= 540;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, compact ? 1.75 : 2));
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.fov = compact ? 48 : 45;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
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
    let meshCount = 0;
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        meshCount += 1;
        const m = obj as THREE.Mesh;
        m.frustumCulled = false;
      }
    });
    this.scene.add(gltf.scene);
    return meshCount;
  }

  async loadCharacterGlb(buffer: ArrayBuffer): Promise<string[]> {
    const gltf = await this.loader.parseAsync(buffer, "");
    const wrapper = new THREE.Group();
    wrapper.name = "Elsword_Player";
    gltf.scene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh || (obj as THREE.Mesh).isMesh) {
        obj.frustumCulled = false;
      }
    });
    wrapper.add(gltf.scene);

    const light = new THREE.PointLight(0xff3b2f, 0, 5.5);
    light.position.set(0, 1.1, 0.5);
    wrapper.add(light);
    this.auraLight = light;

    this.scene.add(wrapper);
    this.playerRoot = wrapper;
    this.skillFx.attachCharacterRig(gltf.scene);
    this.equipmentVisuals.attachCharacterRig(gltf.scene);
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
    this.playClip("Wait", true, true);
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

  playClip(name: string, loop = true, forceRestart = false, startTime = 0, timeScale = 1.0): void {
    if (!forceRestart && this.activeClip === name) return;
    const next = this.actions.get(name);
    if (!next) return;
    const prev = this.actions.get(this.activeClip);
    next.reset();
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
    const fade = loop ? 0.1 : 0.04;
    next.fadeIn(fade).play();
    if (prev && prev !== next) {
      prev.fadeOut(fade);
    }
    this.activeClip = name;
  }

  update(pose: PlayerPose, dt: number): void {
    const wx = pose.pos[0] * this.worldScale;
    const wy = pose.pos[1] * this.worldScale;
    const wz = -pose.pos[2] * this.worldScale; // LH -> RH
    const yaw = compute25DCharacterYaw(pose.tangent, pose.is_right);

    const desiredClip = this.overrideClip ?? pose.anim_clip;
    if (desiredClip && this.actions.has(desiredClip)) {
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
    this.skillFx.update(dt, pose, wx, wy, wz, yaw);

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
    const targetCam = new THREE.Vector3(wx + nx * camDist, wy + camY, wz + nz * camDist);
    const targetLook = new THREE.Vector3(wx, wy + lookY, wz);

    if (!this.camInit) {
      this.camPos.copy(targetCam);
      this.camLook.copy(targetLook);
      this.camInit = true;
    } else {
      const alpha = 1 - Math.exp(-7 * dt);
      this.camPos.lerp(targetCam, alpha);
      this.camLook.lerp(targetLook, alpha);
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
  }
}

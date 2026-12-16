/**
 * Three.js WebGL2 Presentation Renderer for HEAV3NS-CLIENT.
 * Renders real Ruben Village (.Y -> GLB), authentic 2.5D LineMap rail overlay,
 * 7-part modular Elsword Swordman (.X + 68-bone KSM + 28 real KAC field/combat/skill clips),
 * and lightweight 3D combat slash/skill VFX + authentic camera crash shake.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { LineSegmentInput, PlayerPose } from "../wasm/coreBridge";
import { compute25DCharacterYaw } from "./orientation";

interface ActiveVfx {
  mesh: THREE.Object3D;
  age: number;
  lifetime: number;
  kind: "slash" | "pillar" | "burst";
  baseScale: number;
}

export class ElswordRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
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

  private vfxList: ActiveVfx[] = [];
  private auraMesh: THREE.Mesh | null = null;
  private auraLight: THREE.PointLight | null = null;

  constructor(canvas: HTMLCanvasElement, worldScale = 0.01) {
    this.worldScale = worldScale;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene = new THREE.Scene();
    // Authentic Ruben Village sky/fog tint from ruben_village.lua SetFogWorld(0.757, 0.949, 0.902)
    this.scene.background = new THREE.Color(0x9be2e8);
    this.scene.fog = new THREE.Fog(0xc1f2e6, 62.0, 284.0);

    this.camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.2, 500);

    // Authentic Ruben Village directional sun from ruben_village.lua SetLightPos(50000, 50000, -100000)
    const hemi = new THREE.HemisphereLight(0xeefaff, 0x6b7f5e, 1.15);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff7e6, 1.35);
    sun.position.set(50, 50, 100); // LH -Z -> RH +Z
    this.scene.add(sun);

    window.addEventListener("resize", () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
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

    // Subtle Awakening crimson ring aura attached to player root
    const auraGeo = new THREE.RingGeometry(0.55, 0.92, 32);
    auraGeo.rotateX(-Math.PI / 2);
    const auraMat = new THREE.MeshBasicMaterial({
      color: 0xff2a3c,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const aura = new THREE.Mesh(auraGeo, auraMat);
    aura.position.y = 0.08;
    aura.visible = false;
    wrapper.add(aura);
    this.auraMesh = aura;

    const light = new THREE.PointLight(0xff3b2f, 0, 5.5);
    light.position.set(0, 1.1, 0.5);
    wrapper.add(light);
    this.auraLight = light;

    this.scene.add(wrapper);
    this.playerRoot = wrapper;

    this.mixer = new THREE.AnimationMixer(gltf.scene);
    this.actions.clear();
    this.clipNames = [];
    for (const clip of gltf.animations) {
      const act = this.mixer.clipAction(clip);
      act.setLoop(THREE.LoopRepeat, Infinity);
      this.actions.set(clip.name, act);
      this.clipNames.push(clip.name);
    }
    this.playClip("Wait2", true, true);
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

  playClip(name: string, loop = true, forceRestart = false): void {
    if (!forceRestart && this.activeClip === name) return;
    const next = this.actions.get(name);
    if (!next) return;
    const prev = this.actions.get(this.activeClip);
    next.reset();
    if (loop) {
      next.setLoop(THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = false;
    } else {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    }
    const fade = loop ? 0.1 : 0.04;
    next.fadeIn(fade).play();
    if (prev && prev !== next) {
      prev.fadeOut(fade);
    }
    this.activeClip = name;
  }

  private spawnHitVfx(pose: PlayerPose, wx: number, wy: number, wz: number, yaw: number): void {
    const dir = pose.is_right ? 1 : -1;
    const tx = pose.tangent[0] * dir;
    const tz = -pose.tangent[2] * dir;
    const clip = pose.anim_clip;

    if (clip === "SP2a_FlameGeyser") {
      // Spawn 3 erupting Flame Geyser pillars forward along the 2.5D LineMap rail
      for (let i = 0; i < 3; i++) {
        const dist = 1.1 + i * 1.15;
        const geo = new THREE.CylinderGeometry(0.28 + i * 0.06, 0.52, 2.8 + i * 0.45, 16, 1, true);
        const mat = new THREE.MeshBasicMaterial({
          color: i === 1 ? 0xffaa22 : 0xff3b18,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(wx + tx * dist, wy + 1.35, wz + tz * dist);
        this.scene.add(mesh);
        this.vfxList.push({ mesh, age: 0, lifetime: 0.55 + i * 0.08, kind: "pillar", baseScale: 1.0 });
      }
      return;
    }

    if (clip === "BoostPower") {
      // Expanding crimson Awakening shockwave ring
      const geo = new THREE.TorusGeometry(0.85, 0.14, 12, 32);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff2233,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(wx, wy + 1.0, wz);
      mesh.rotation.y = yaw;
      this.scene.add(mesh);
      this.vfxList.push({ mesh, age: 0, lifetime: 0.5, kind: "burst", baseScale: 1.0 });
      return;
    }

    // Crescent sword slash arc aligned cleanly in the 2.5D vertical attack plane
    const isSpecial = pose.is_special_active;
    const innerR = isSpecial ? 0.85 : 0.52;
    const outerR = isSpecial ? 1.85 : 1.18;
    const arcLen = isSpecial ? Math.PI * 1.15 : Math.PI * 0.82;
    const geo = new THREE.RingGeometry(innerR, outerR, 24, 1, -arcLen * 0.5, arcLen);
    const color =
      clip === "SP3a_UnlimitedBlade" || clip === "SP3a_ArmageddonBlade"
        ? 0xff381e
        : clip === "SP1a_MegaSlash" || clip === "SP2a_FatalFury"
          ? 0xff6b1a
          : clip === "SP2a_RisingSlash"
            ? 0xf43f5e
            : clip === "SP1a_AssaultSlash"
              ? 0x38bdf8
              : clip === "SI_A_ES_KICK"
                ? 0xfef08a
                : 0xffd166;
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(wx + tx * (isSpecial ? 0.95 : 0.65), wy + 1.05, wz + tz * (isSpecial ? 0.95 : 0.65));
    // Align ring plane along Elsword's 2.5D facing vector so the arc sweeps visibly across the screen
    mesh.rotation.y = yaw;
    mesh.rotation.z = (pose.hit_count % 2 === 0 ? 0.25 : -0.35);
    this.scene.add(mesh);
    this.vfxList.push({ mesh, age: 0, lifetime: isSpecial ? 0.34 : 0.2, kind: "slash", baseScale: 1.0 });
  }

  private updateVfx(dt: number): void {
    for (let i = this.vfxList.length - 1; i >= 0; i--) {
      const fx = this.vfxList[i];
      fx.age += dt;
      const u = Math.min(fx.age / fx.lifetime, 1);
      const mesh = fx.mesh as THREE.Mesh;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      if (fx.kind === "slash") {
        const s = fx.baseScale * (0.85 + u * 0.55);
        mesh.scale.set(s, s, s);
        mat.opacity = 0.88 * (1 - u);
      } else if (fx.kind === "pillar") {
        const sy = Math.sin(u * Math.PI) * 1.25 + 0.15;
        mesh.scale.set(1 + u * 0.35, sy, 1 + u * 0.35);
        mesh.rotation.y += dt * 7.5;
        mat.opacity = 0.85 * (1 - u);
      } else {
        const s = 0.6 + u * 2.8;
        mesh.scale.set(s, s, s);
        mat.opacity = 0.9 * (1 - u);
      }
      if (fx.age >= fx.lifetime) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        mat.dispose();
        this.vfxList.splice(i, 1);
      }
    }
  }

  update(pose: PlayerPose, dt: number): void {
    const desiredClip = this.overrideClip ?? pose.anim_clip;
    if (desiredClip && this.actions.has(desiredClip)) {
      if (this.overrideClip) {
        this.playClip(desiredClip, true, false);
      } else if (!pose.anim_loop) {
        const restarted = pose.action_seq !== this.activeActionSeq || desiredClip !== this.activeClip;
        if (restarted) {
          this.activeActionSeq = pose.action_seq;
          this.playClip(desiredClip, false, true);
        }
      } else {
        this.playClip(desiredClip, true, false);
      }
    }

    if (this.mixer) {
      this.mixer.update(dt);
      // Keep one-shot combat/skill clip tightly synchronized to Rust state machine time
      if (!this.overrideClip && !pose.anim_loop && this.activeClip === desiredClip) {
        const act = this.actions.get(desiredClip);
        if (act && Math.abs(act.time - pose.anim_time) > 0.04) {
          act.time = Math.min(pose.anim_time, act.getClip().duration);
        }
      }
    }

    const wx = pose.pos[0] * this.worldScale;
    const wy = pose.pos[1] * this.worldScale;
    const wz = -pose.pos[2] * this.worldScale; // LH -> RH
    const yaw = compute25DCharacterYaw(pose.tangent, pose.is_right);

    if (this.playerRoot) {
      this.playerRoot.position.set(wx, wy, wz);
      // Orient Elsword's local +X forward axis strictly along the 2.5D LineMap rail tangent
      this.playerRoot.rotation.y = yaw;
    }

    if (this.auraMesh && this.auraLight) {
      const awake = pose.awakened_secs > 0;
      this.auraMesh.visible = awake;
      if (awake) {
        const pulse = 1.0 + 0.14 * Math.sin(performance.now() * 0.012);
        this.auraMesh.scale.set(pulse, pulse, pulse);
        this.auraMesh.rotation.z += dt * 2.4;
        this.auraLight.intensity = 2.4 + 0.6 * Math.sin(performance.now() * 0.015);
      } else {
        this.auraLight.intensity = 0;
      }
    }

    if (pose.hit_triggered) {
      this.spawnHitVfx(pose, wx, wy, wz, yaw);
    }
    if (pose.camera_shake > 0) {
      this.shakeAmp = Math.max(this.shakeAmp, pose.camera_shake * 0.24);
      this.shakeTimer = 0.22;
    }
    this.updateVfx(dt);

    // 2.5D side-scroller camera perpendicular to the LineMap rail tangent
    const rx = pose.tangent[0];
    const rz = -pose.tangent[2];
    const rlen = Math.hypot(rx, rz) || 1;
    // Perpendicular horizontal vector pointing toward viewer (+Z side in Ruben Village)
    const nx = -rz / rlen;
    const nz = rx / rlen;
    const targetCam = new THREE.Vector3(wx + nx * 9.5, wy + 2.6, wz + nz * 9.5);
    const targetLook = new THREE.Vector3(wx, wy + 1.25, wz);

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

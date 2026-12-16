/**
 * Three.js WebGL2 Presentation Renderer for HEAV3NS-CLIENT Phase 1 Proof.
 * Renders real Ruben Village (.Y -> GLB), authentic LineMap rail overlay, and
 * 7-part modular Elsword Swordman (.X + 68-bone KSM + 7 real KAC animations).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { LineSegmentInput, PlayerPose } from "../wasm/coreBridge";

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
  private overrideClip: string | null = null;
  private lineMapGroup: THREE.Group | null = null;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camInit = false;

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
    this.playClip("Wait2");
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
      this.playClip(name);
    }
  }

  playClip(name: string): void {
    if (this.activeClip === name) return;
    const next = this.actions.get(name);
    if (!next) return;
    const prev = this.actions.get(this.activeClip);
    next.reset().fadeIn(0.12).play();
    if (prev) {
      prev.fadeOut(0.12);
    }
    this.activeClip = name;
  }

  update(pose: PlayerPose, dt: number): void {
    if (this.mixer) {
      this.mixer.update(dt);
    }
    const desiredClip = this.overrideClip ?? pose.anim_clip;
    if (desiredClip && this.actions.has(desiredClip)) {
      this.playClip(desiredClip);
    }

    const wx = pose.pos[0] * this.worldScale;
    const wy = pose.pos[1] * this.worldScale;
    const wz = -pose.pos[2] * this.worldScale; // LH -> RH

    if (this.playerRoot) {
      this.playerRoot.position.set(wx, wy, wz);
      // Orient Elsword along the 2.5D LineMap tangent (LH tangent -> RH tangent)
      const tx = pose.tangent[0] * (pose.is_right ? 1 : -1);
      const tz = -pose.tangent[2] * (pose.is_right ? 1 : -1);
      // Character forward is +Z in glTF after LH->RH conversion (or +X facing right along rail)
      const yaw = Math.atan2(tx, tz);
      this.playerRoot.rotation.y = yaw;
    }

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
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.renderer.render(this.scene, this.camera);
  }
}

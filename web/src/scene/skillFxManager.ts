/**
 * Real 3D Elsword Skill Effect GLB Manager — ZERO placeholder primitive geometry!
 *
 * Preloads all 15 original KOG DirectX .X -> animated glTF 2.0 GLB skill effect meshes
 * extracted from `client/data/*.kom` (with `ATTACK_LINE*` hitbox dummy cubes stripped,
 * native UVs & premultiplied-alpha textures preserved, and authentic DirectX `AnimationSet`
 * keyframes exported as glTF 2.0 `AnimationClip`s) and drives them via `THREE.AnimationMixer`.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { PlayerPose } from "../wasm/coreBridge";

export interface FxManifestEntry {
  path: string;
  bytes: number;
  sha256: string;
  source_mesh: string;
  submeshes?: number;
  anim_clips?: number;
}

export interface FxManifest {
  fx_count: number;
  sfx_count: number;
  fx: Record<string, FxManifestEntry>;
  sfx: Record<string, { path: string; source_audio: string }>;
}

interface FxTemplate {
  root: THREE.Group;
  animations: THREE.AnimationClip[];
  duration: number;
}

interface ActiveFxInstance {
  obj: THREE.Object3D;
  materials: THREE.MeshBasicMaterial[];
  mixer: THREE.AnimationMixer | null;
  age: number;
  lifetime: number;
  startScale: THREE.Vector3;
  endScale: THREE.Vector3;
  animateRootScale: boolean;
  vel: THREE.Vector3;
  spinY: number;
  spinZ: number;
  baseOpacity: number;
  fadeStartRatio: number;
}

export class SkillFxManager {
  private readonly loader = new GLTFLoader();
  private readonly templates = new Map<string, FxTemplate>();
  private readonly active: ActiveFxInstance[] = [];
  private readonly scene: THREE.Scene;
  public loadedCount = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  async loadFromManifest(baseUrl = "/staging/assets"): Promise<FxManifest> {
    const resp = await fetch(`${baseUrl}/fx_manifest.json`);
    if (!resp.ok) {
      throw new Error(`Missing fx_manifest.json (${resp.status})`);
    }
    const manifest = (await resp.json()) as FxManifest;
    const entries = Object.entries(manifest.fx);
    await Promise.all(
      entries.map(async ([key, meta]) => {
        const glbResp = await fetch(`${baseUrl}/${meta.path}`);
        if (!glbResp.ok) return;
        const buf = await glbResp.arrayBuffer();
        const gltf = await this.loader.parseAsync(buf, "");
        const root = gltf.scene;
        root.traverse((node) => {
          if ((node as THREE.Mesh).isMesh) {
            const m = node as THREE.Mesh;
            m.frustumCulled = false;
          }
        });
        const animations = gltf.animations ?? [];
        const duration = animations.length > 0 ? Math.max(0.05, animations[0].duration) : 0;
        this.templates.set(key, { root, animations, duration });
      })
    );
    this.loadedCount = this.templates.size;
    return manifest;
  }

  /** Clones a preloaded animated 3D skill effect GLB with independent unlit additive materials. */
  createMeshClone(
    key: string,
    tint = 0xffffff,
    opacity = 0.9,
    blending: THREE.Blending = THREE.AdditiveBlending
  ): { obj: THREE.Object3D; mats: THREE.MeshBasicMaterial[]; tpl: FxTemplate } | null {
    const tpl = this.templates.get(key);
    if (!tpl) return null;
    const clone = tpl.root.clone(true);
    const mats: THREE.MeshBasicMaterial[] = [];
    clone.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) {
        const mesh = node as THREE.Mesh;
        const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        const map = (src as THREE.MeshStandardMaterial | undefined)?.map ?? null;
        if (map) {
          map.colorSpace = THREE.SRGBColorSpace;
        }
        const mat = new THREE.MeshBasicMaterial({
          map,
          color: tint,
          transparent: true,
          opacity,
          side: THREE.DoubleSide,
          blending,
          depthWrite: false,
        });
        mesh.material = mat;
        mesh.frustumCulled = false;
        mats.push(mat);
      }
    });
    return { obj: clone, mats, tpl };
  }

  private spawn(
    key: string,
    opts: {
      pos: THREE.Vector3;
      rotY?: number;
      rotX?: number;
      rotZ?: number;
      scale?: [number, number, number];
      startScale?: [number, number, number];
      endScale?: [number, number, number];
      vel?: [number, number, number];
      spinY?: number;
      spinZ?: number;
      tint?: number;
      opacity?: number;
      blending?: THREE.Blending;
      timeScale?: number;
      lifetime?: number;
      fadeStartRatio?: number;
    }
  ): void {
    const built = this.createMeshClone(
      key,
      opts.tint ?? 0xffffff,
      opts.opacity ?? 0.9,
      opts.blending ?? THREE.AdditiveBlending
    );
    if (!built) return;
    const { obj, mats, tpl } = built;

    // Wrap clone in an anchor group so world placement/rotation/scale never collides with root anim tracks
    const anchor = new THREE.Group();
    anchor.position.copy(opts.pos);
    anchor.rotation.set(opts.rotX ?? 0, opts.rotY ?? 0, opts.rotZ ?? 0);
    anchor.add(obj);

    const hasAnim = tpl.animations.length > 0;
    const timeScale = opts.timeScale ?? 1.0;
    let mixer: THREE.AnimationMixer | null = null;
    if (hasAnim) {
      mixer = new THREE.AnimationMixer(obj);
      const action = mixer.clipAction(tpl.animations[0]);
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.timeScale = timeScale;
      action.play();
      // Immediately evaluate t=0 keyframes so zero-scale/rest poses never flash on frame 1
      mixer.update(0);
    }

    const animateRootScale = Boolean(opts.startScale && opts.endScale);
    const s0 = new THREE.Vector3(...(opts.startScale ?? opts.scale ?? [1, 1, 1]));
    const s1 = new THREE.Vector3(...(opts.endScale ?? opts.scale ?? [1, 1, 1]));
    anchor.scale.copy(s0);

    const defaultLifetime = hasAnim ? Math.max(0.25, tpl.duration / Math.max(0.1, timeScale) + 0.04) : 0.5;
    const lifetime = opts.lifetime ?? defaultLifetime;

    this.scene.add(anchor);
    this.active.push({
      obj: anchor,
      materials: mats,
      mixer,
      age: 0,
      lifetime,
      startScale: s0,
      endScale: s1,
      animateRootScale,
      vel: new THREE.Vector3(...(opts.vel ?? [0, 0, 0])),
      spinY: opts.spinY ?? 0,
      spinZ: opts.spinZ ?? 0,
      baseOpacity: opts.opacity ?? 0.9,
      fadeStartRatio: opts.fadeStartRatio ?? (hasAnim ? 0.8 : 0.65),
    });
  }

  /** Spawns authentic animated 3D KOG skill effect meshes on skill cast start. */
  onActionStart(pose: PlayerPose, wx: number, wy: number, wz: number, yaw: number): void {
    const dir = pose.is_right ? 1 : -1;
    const tx = pose.tangent[0] * dir;
    const tz = -pose.tangent[2] * dir;
    const clip = pose.anim_clip;

    if (clip === "SP2a_RisingSlash") {
      // KOG's authentic 1.70s RisingSlash_MagicSquare01.X & RisingSlash_Blade01.X ALREADY position
      // all 4 magic circles and all 4 erupting energy swords at X = -4.2m, -1.7m, +1.7m, +4.2m
      // along Elsword's +X forward axis and animate their exact bloom/eruption/retraction!
      this.spawn("rising_slash_square", {
        pos: new THREE.Vector3(wx, wy + 0.05, wz),
        rotY: yaw,
        scale: [1, 1, 1],
        tint: 0xffc8b0,
        opacity: 0.88,
        lifetime: 1.74,
        fadeStartRatio: 0.84,
      });
      this.spawn("rising_slash_blades", {
        pos: new THREE.Vector3(wx, wy, wz),
        rotY: yaw,
        scale: [1, 1, 1],
        tint: 0xffd0b5,
        opacity: 0.92,
        lifetime: 1.74,
        fadeStartRatio: 0.85,
      });
    } else if (clip === "SP3a_ArmageddonBlade") {
      // Real ArmageddonBlade.X (Blade01 364-vert 3D energy sword, hitbox cubes stripped):
      // Blade01's native AnimationSet rotates length +Y -> +Z and width along X; Rz(+pi/2)
      // stands the broad blade face upright and Ry(yaw + pi/2) aims it straight forward (+X).
      this.spawn("armageddon_blade", {
        pos: new THREE.Vector3(wx + tx * 0.65, wy + 1.05, wz + tz * 0.65),
        rotY: yaw + Math.PI / 2,
        rotZ: Math.PI / 2,
        startScale: [0.35, 0.35, 0.25],
        endScale: [0.78, 0.78, 0.85],
        tint: 0xffb36b,
        opacity: 0.92,
        lifetime: 1.85,
        fadeStartRatio: 0.78,
      });
    } else if (clip === "BoostPower") {
      // Real animated DownEffect_ShockWave.X + Effect_ElSword_MagnumBladeFire.X crimson Awakening burst
      this.spawn("shockwave", {
        pos: new THREE.Vector3(wx, wy + 0.08, wz),
        rotY: yaw,
        scale: [1.35, 1.0, 1.35],
        tint: 0xff3b47,
        opacity: 0.88,
        timeScale: 1.8,
        lifetime: 0.82,
      });
      this.spawn("magnum_blade_fire", {
        pos: new THREE.Vector3(wx, wy + 0.02, wz),
        rotY: yaw,
        scale: [0.95, 0.95, 0.95],
        tint: 0xff5238,
        opacity: 0.85,
        timeScale: 1.15,
        lifetime: 0.88,
      });
    }
  }

  /** Spawns authentic animated 3D KOG skill effect meshes right on each `ATTACK_TIME` hit trigger. */
  onHitTriggered(pose: PlayerPose, wx: number, wy: number, wz: number, yaw: number): void {
    const dir = pose.is_right ? 1 : -1;
    const tx = pose.tangent[0] * dir;
    const tz = -pose.tangent[2] * dir;
    const clip = pose.anim_clip;

    if (clip === "SP1a_MegaSlash") {
      // Real animated Effect_ElSword_MegaSlash.X (0.50s) + BackDust.X (0.87s)
      this.spawn("mega_slash", {
        pos: new THREE.Vector3(wx + tx * 0.95, wy + 0.12, wz + tz * 0.95),
        rotY: yaw,
        scale: [1.05, 1.05, 1.05],
        tint: 0xffe099,
        opacity: 0.92,
        lifetime: 0.56,
      });
      this.spawn("mega_slash_dust", {
        pos: new THREE.Vector3(wx + tx * 0.35, wy + 0.1, wz + tz * 0.35),
        rotY: yaw,
        scale: [0.85, 0.85, 0.85],
        tint: 0xffb355,
        opacity: 0.78,
        lifetime: 0.88,
      });
      return;
    }

    if (clip === "SP1a_AssaultSlash") {
      // Real AssaultSlash02.X (static 3D energy cone) streaking forward + animated shockwave
      this.spawn("assault_slash", {
        pos: new THREE.Vector3(wx + tx * 1.15, wy + 0.75, wz + tz * 1.15),
        rotY: yaw,
        startScale: [0.95, 0.95, 0.95],
        endScale: [1.55, 1.25, 1.35],
        vel: [tx * 4.2, 0, tz * 4.2],
        tint: 0xa8e4ff,
        opacity: 0.92,
        lifetime: 0.5,
      });
      this.spawn("shockwave", {
        pos: new THREE.Vector3(wx + tx * 0.65, wy + 0.1, wz + tz * 0.65),
        rotY: yaw,
        scale: [0.95, 0.85, 0.95],
        tint: 0x6ecbff,
        opacity: 0.82,
        timeScale: 2.8,
        lifetime: 0.48,
      });
      return;
    }

    if (clip === "SP2a_FlameGeyser") {
      // Real animated Effect_ElSword_FlameGager.X (0.63s, 5 flame cylinders, hitbox stripped)
      // + Effect_ElSword_FlameGagerLand.X (0.57s, 8 ground flame shards)
      for (let i = 0; i < 2; i++) {
        const dist = 1.45 + i * 1.45;
        const p = new THREE.Vector3(wx + tx * dist, wy + 0.02, wz + tz * dist);
        this.spawn("flame_geyser", {
          pos: p,
          rotY: yaw + i * 0.9,
          scale: [0.85 + i * 0.1, 0.82 + i * 0.12, 0.85 + i * 0.1],
          tint: 0xffd2a0,
          opacity: 0.9,
          timeScale: 0.92,
          lifetime: 0.74 + i * 0.08,
        });
        this.spawn("flame_geyser_land", {
          pos: p,
          rotY: yaw + i * 1.2,
          scale: [0.95, 0.95, 0.95],
          tint: 0xff9e66,
          opacity: 0.88,
          timeScale: 0.95,
          lifetime: 0.66 + i * 0.08,
        });
      }
      return;
    }

    if (clip === "SP3a_UnlimitedBlade") {
      // Real animated MagnumBlade.X (0.30s), Double_Slash_Mesh01.X (0.67s), MagnumBladeFire.X (0.97s)
      const odd = pose.hit_count % 2 === 1;
      this.spawn(odd ? "double_slash" : "magnum_blade", {
        pos: new THREE.Vector3(wx + tx * 0.85, wy + 0.75, wz + tz * 0.85),
        rotY: yaw,
        rotX: odd ? 0.28 : -0.28,
        scale: [0.85, 0.85, 0.85],
        tint: 0xffb370,
        opacity: 0.9,
        timeScale: odd ? 1.5 : 1.0,
        lifetime: 0.45,
      });
      if (pose.hit_count % 3 === 0) {
        this.spawn("magnum_blade_fire", {
          pos: new THREE.Vector3(wx + tx * 1.25, wy + 0.02, wz + tz * 1.25),
          rotY: yaw,
          scale: [0.88, 0.88, 0.88],
          tint: 0xff8a50,
          opacity: 0.86,
          timeScale: 1.3,
          lifetime: 0.76,
        });
      }
      return;
    }

    if (clip === "SP2a_FatalFury") {
      // Real animated FatalFury01.X (0.67s)
      const flip = pose.hit_count % 2 === 0 ? 1 : -1;
      this.spawn("fatal_fury", {
        pos: new THREE.Vector3(wx + tx * 0.9, wy + 0.75, wz + tz * 0.9),
        rotY: yaw,
        rotX: 0.22 * flip,
        scale: [0.88, 0.88, 0.88],
        tint: 0xffd090,
        opacity: 0.9,
        timeScale: 1.4,
        lifetime: 0.5,
      });
      return;
    }

    if (clip === "SP3a_ArmageddonBlade") {
      // Real animated Gigantic_slash_ArmagedonBlade.X + DownEffect_ShockWave.X
      this.spawn("armageddon_slash", {
        pos: new THREE.Vector3(wx + tx * 1.9, wy + 0.35, wz + tz * 1.9),
        rotY: yaw,
        rotZ: -0.65,
        scale: [0.9, 0.9, 0.9],
        tint: 0xffe0a0,
        opacity: 0.92,
        timeScale: 5.5,
        lifetime: 0.72,
      });
      this.spawn("shockwave", {
        pos: new THREE.Vector3(wx + tx * 1.6, wy + 0.08, wz + tz * 1.6),
        rotY: yaw,
        scale: [1.45, 1.0, 1.45],
        tint: 0xff7b38,
        opacity: 0.85,
        timeScale: 2.2,
        lifetime: 0.65,
      });
      return;
    }

    if (clip === "SP2a_RisingSlash") {
      // All 4 animated blades + 4 magic circles are already running from onActionStart (1.70s KOG clip)!
      // Only add a crisp ground shockwave pulse on the first hit tick.
      if (pose.hit_count === 1) {
        this.spawn("shockwave", {
          pos: new THREE.Vector3(wx, wy + 0.06, wz),
          rotY: yaw,
          scale: [1.2, 0.8, 1.2],
          tint: 0xff6b38,
          opacity: 0.72,
          timeScale: 2.2,
          lifetime: 0.62,
        });
      }
      return;
    }

    if (clip === "SI_A_ES_KICK") {
      this.spawn("shockwave", {
        pos: new THREE.Vector3(wx + tx * 0.85, wy + 0.75, wz + tz * 0.85),
        rotY: yaw,
        rotZ: Math.PI / 2,
        scale: [0.8, 0.8, 0.8],
        tint: 0xfff0a8,
        opacity: 0.88,
        timeScale: 3.0,
        lifetime: 0.45,
      });
      return;
    }

    if (clip === "BoostPower") {
      return;
    }

    // Basic Z/X Sword Combos: real animated Double_Slash_Mesh01.X & Sword_Wave_Slash.X
    const isHeavy = clip.includes("X") || clip.includes("4");
    this.spawn(isHeavy ? "double_slash" : "sword_wave", {
      pos: new THREE.Vector3(wx + tx * 0.75, wy + 0.9, wz + tz * 0.75),
      rotY: yaw,
      rotZ: pose.hit_count % 2 === 0 ? 0.3 : -0.3,
      scale: isHeavy ? [0.72, 0.72, 0.72] : [0.65, 0.65, 0.65],
      tint: isHeavy ? 0xffc878 : 0xfff0b8,
      opacity: 0.88,
      timeScale: isHeavy ? 1.85 : 2.4,
      lifetime: isHeavy ? 0.38 : 0.32,
    });
  }

  update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const fx = this.active[i];
      fx.age += dt;
      if (fx.mixer) {
        fx.mixer.update(dt);
      }
      const u = Math.min(fx.age / fx.lifetime, 1);
      if (fx.animateRootScale) {
        const ease = 1 - Math.pow(1 - u, 2.5);
        fx.obj.scale.lerpVectors(fx.startScale, fx.endScale, ease);
      }
      fx.obj.position.addScaledVector(fx.vel, dt);
      fx.obj.rotation.y += fx.spinY * dt;
      fx.obj.rotation.z += fx.spinZ * dt;

      const fade =
        u < fx.fadeStartRatio
          ? 1.0
          : Math.max(0, 1 - (u - fx.fadeStartRatio) / Math.max(0.05, 1 - fx.fadeStartRatio));
      for (const m of fx.materials) {
        m.opacity = fx.baseOpacity * fade;
      }

      if (fx.age >= fx.lifetime) {
        if (fx.mixer) {
          fx.mixer.stopAllAction();
          fx.mixer.uncacheRoot(fx.mixer.getRoot());
        }
        this.scene.remove(fx.obj);
        for (const m of fx.materials) m.dispose();
        this.active.splice(i, 1);
      }
    }
  }
}

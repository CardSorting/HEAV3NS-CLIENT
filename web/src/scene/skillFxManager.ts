/**
 * Real 3D Elsword Skill Effect GLB Manager — ZERO placeholder primitive geometry!
 *
 * Preloads all 15 original KOG DirectX .X -> GLB 3D skill effect meshes extracted from
 * `client/data/*.kom` (`Effect_ElSword_MegaSlash.X`, `Effect_ElSword_FlameGager.X`,
 * `ArmageddonBlade.X`, `RisingSlash_Blade01.X`, `RisingSlash_MagicSquare01.X`,
 * `AssaultSlash02.X`, `FatalFury01.X`, `Effect_ElSword_MagnumBladeFire.X`,
 * `Elsword_Double_Slash_Mesh01.X`, `DownEffect_ShockWave.X`, etc.) and animates
 * them in authentic additive D3D9 glow space synchronized to each skill's hit windows.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { PlayerPose } from "../wasm/coreBridge";

export interface FxManifestEntry {
  path: string;
  bytes: number;
  sha256: string;
  source_mesh: string;
}

export interface FxManifest {
  fx_count: number;
  sfx_count: number;
  fx: Record<string, FxManifestEntry>;
  sfx: Record<string, { path: string; source_audio: string }>;
}

interface ActiveFxInstance {
  obj: THREE.Object3D;
  materials: THREE.MeshBasicMaterial[];
  age: number;
  lifetime: number;
  startScale: THREE.Vector3;
  endScale: THREE.Vector3;
  vel: THREE.Vector3;
  spinY: number;
  spinZ: number;
  baseOpacity: number;
}

export class SkillFxManager {
  private readonly loader = new GLTFLoader();
  private readonly templates = new Map<string, THREE.Group>();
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
        this.templates.set(key, root);
      })
    );
    this.loadedCount = this.templates.size;
    return manifest;
  }

  /** Clones a preloaded real 3D skill effect GLB with independent additive unlit materials. */
  createMeshClone(key: string, tint = 0xffffff, opacity = 0.95): { obj: THREE.Object3D; mats: THREE.MeshBasicMaterial[] } | null {
    const tpl = this.templates.get(key);
    if (!tpl) return null;
    const clone = tpl.clone(true);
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
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        mesh.material = mat;
        mesh.frustumCulled = false;
        mats.push(mat);
      }
    });
    return { obj: clone, mats };
  }

  private spawn(
    key: string,
    opts: {
      pos: THREE.Vector3;
      rotY?: number;
      rotX?: number;
      rotZ?: number;
      startScale?: [number, number, number];
      endScale?: [number, number, number];
      vel?: [number, number, number];
      spinY?: number;
      spinZ?: number;
      tint?: number;
      opacity?: number;
      lifetime: number;
    }
  ): void {
    const built = this.createMeshClone(key, opts.tint ?? 0xffffff, opts.opacity ?? 0.95);
    if (!built) return;
    const { obj, mats } = built;
    obj.position.copy(opts.pos);
    obj.rotation.set(opts.rotX ?? 0, opts.rotY ?? 0, opts.rotZ ?? 0);
    const s0 = new THREE.Vector3(...(opts.startScale ?? [1, 1, 1]));
    const s1 = new THREE.Vector3(...(opts.endScale ?? [1.15, 1.15, 1.15]));
    obj.scale.copy(s0);
    this.scene.add(obj);
    this.active.push({
      obj,
      materials: mats,
      age: 0,
      lifetime: opts.lifetime,
      startScale: s0,
      endScale: s1,
      vel: new THREE.Vector3(...(opts.vel ?? [0, 0, 0])),
      spinY: opts.spinY ?? 0,
      spinZ: opts.spinZ ?? 0,
      baseOpacity: opts.opacity ?? 0.95,
    });
  }

  /** Spawns authentic 3D KOG skill effect meshes on skill cast start (ground runes, blade manifest, etc.). */
  onActionStart(pose: PlayerPose, wx: number, wy: number, wz: number, yaw: number): void {
    const dir = pose.is_right ? 1 : -1;
    const tx = pose.tangent[0] * dir;
    const tz = -pose.tangent[2] * dir;
    const clip = pose.anim_clip;

    if (clip === "SP2a_RisingSlash") {
      // Real RisingSlash_MagicSquare01.X red rune circle on the ground beneath & ahead of Elsword
      this.spawn("rising_slash_square", {
        pos: new THREE.Vector3(wx + tx * 1.4, wy + 0.12, wz + tz * 1.4),
        rotY: yaw,
        startScale: [0.38, 0.08, 0.38],
        endScale: [1.15, 0.12, 1.15],
        spinY: 2.2,
        tint: 0xff5a36,
        opacity: 0.62,
        lifetime: 1.55,
      });
    } else if (clip === "SP3a_ArmageddonBlade") {
      // Real ArmageddonBlade.X colossal glowing aura blade projecting straight forward along the 2.5D rail
      this.spawn("armageddon_blade", {
        pos: new THREE.Vector3(wx + tx * 0.75, wy + 1.05, wz + tz * 0.75),
        rotY: yaw,
        rotZ: -Math.PI / 2,
        startScale: [0.22, 0.15, 0.22],
        endScale: [0.85, 0.92, 0.85],
        tint: 0xff9b42,
        opacity: 0.8,
        lifetime: 1.85,
      });
    } else if (clip === "BoostPower") {
      // Real DownEffect_ShockWave.X + Effect_ElSword_MagnumBladeFire.X crimson Awakening eruption
      this.spawn("shockwave", {
        pos: new THREE.Vector3(wx, wy + 0.12, wz),
        rotY: yaw,
        startScale: [0.6, 0.6, 0.6],
        endScale: [3.2, 1.4, 3.2],
        spinY: 4.5,
        tint: 0xff2b3a,
        lifetime: 0.7,
      });
      this.spawn("magnum_blade_fire", {
        pos: new THREE.Vector3(wx, wy + 0.05, wz),
        rotY: yaw,
        startScale: [0.65, 0.5, 0.65],
        endScale: [1.35, 1.45, 1.35],
        spinY: 6.0,
        tint: 0xff3b30,
        lifetime: 0.85,
      });
    }
  }

  /** Spawns authentic 3D KOG skill effect meshes right on each `ATTACK_TIME` hit trigger. */
  onHitTriggered(pose: PlayerPose, wx: number, wy: number, wz: number, yaw: number): void {
    const dir = pose.is_right ? 1 : -1;
    const tx = pose.tangent[0] * dir;
    const tz = -pose.tangent[2] * dir;
    const clip = pose.anim_clip;

    if (clip === "SP1a_MegaSlash") {
      // Real Effect_ElSword_MegaSlash.X + BackDust.X + Double_Slash_Mesh01.X
      this.spawn("mega_slash", {
        pos: new THREE.Vector3(wx + tx * 1.1, wy + 0.55, wz + tz * 1.1),
        rotY: yaw,
        startScale: [0.8, 0.85, 0.8],
        endScale: [1.55, 1.45, 1.55],
        vel: [tx * 1.8, 0, tz * 1.8],
        tint: 0xffcf70,
        lifetime: 0.58,
      });
      this.spawn("mega_slash_dust", {
        pos: new THREE.Vector3(wx + tx * 0.4, wy + 0.15, wz + tz * 0.4),
        rotY: yaw,
        startScale: [0.55, 0.55, 0.55],
        endScale: [1.25, 1.0, 1.25],
        tint: 0xffaa44,
        lifetime: 0.52,
      });
      this.spawn("double_slash", {
        pos: new THREE.Vector3(wx + tx * 0.9, wy + 0.95, wz + tz * 0.9),
        rotY: yaw,
        rotZ: -0.25,
        startScale: [0.85, 0.85, 0.85],
        endScale: [1.4, 1.4, 1.4],
        spinY: -4.2,
        tint: 0xff7722,
        lifetime: 0.42,
      });
      return;
    }

    if (clip === "SP1a_AssaultSlash") {
      // Real AssaultSlash02.X piercing energy cone streaking forward along the 2.5D rail
      this.spawn("assault_slash", {
        pos: new THREE.Vector3(wx + tx * 1.35, wy + 0.7, wz + tz * 1.35),
        rotY: yaw,
        startScale: [1.1, 1.1, 1.1],
        endScale: [1.95, 1.45, 1.65],
        vel: [tx * 4.5, 0, tz * 4.5],
        tint: 0x93dcff,
        lifetime: 0.52,
      });
      this.spawn("shockwave", {
        pos: new THREE.Vector3(wx + tx * 0.6, wy + 0.15, wz + tz * 0.6),
        rotY: yaw,
        startScale: [0.5, 0.5, 0.5],
        endScale: [1.8, 0.9, 1.8],
        tint: 0x60c5ff,
        lifetime: 0.36,
      });
      return;
    }

    if (clip === "SP2a_FlameGeyser") {
      // Real Effect_ElSword_FlameGager.X + Effect_ElSword_FlameGagerLand.X erupting in 3 real flame spires!
      for (let i = 0; i < 3; i++) {
        const dist = 1.05 + i * 1.25;
        const p = new THREE.Vector3(wx + tx * dist, wy + 0.02, wz + tz * dist);
        this.spawn("flame_geyser", {
          pos: p,
          rotY: yaw + i * 0.7,
          startScale: [0.55 + i * 0.08, 0.3, 0.55 + i * 0.08],
          endScale: [0.95 + i * 0.1, 2.05 + i * 0.25, 0.95 + i * 0.1],
          spinY: 4.5 * (i % 2 === 0 ? 1 : -1),
          tint: 0xff8c38,
          opacity: 0.68,
          lifetime: 0.72 + i * 0.1,
        });
        this.spawn("flame_geyser_land", {
          pos: p,
          rotY: yaw + i * 1.1,
          startScale: [0.65, 0.65, 0.65],
          endScale: [1.25, 1.05, 1.25],
          tint: 0xff5a22,
          opacity: 0.72,
          lifetime: 0.78 + i * 0.1,
        });
      }
      return;
    }

    if (clip === "SP3a_UnlimitedBlade") {
      // Real MagnumBladeFire.X + Double_Slash_Mesh01.X + Sword_Wave_Slash.X multi-slash storm
      const odd = pose.hit_count % 2 === 1;
      this.spawn(odd ? "double_slash" : "magnum_blade", {
        pos: new THREE.Vector3(wx + tx * 0.9, wy + 0.85, wz + tz * 0.9),
        rotY: yaw,
        rotX: odd ? 0.35 : -0.35,
        rotZ: odd ? 0.45 : -0.45,
        startScale: [0.75, 0.75, 0.75],
        endScale: [1.4, 1.4, 1.4],
        spinY: odd ? 6.5 : -6.5,
        tint: 0xff8a3d,
        lifetime: 0.42,
      });
      if (pose.hit_count % 3 === 0) {
        this.spawn("magnum_blade_fire", {
          pos: new THREE.Vector3(wx + tx * 1.25, wy + 0.05, wz + tz * 1.25),
          rotY: yaw,
          startScale: [0.7, 0.4, 0.7],
          endScale: [1.3, 1.25, 1.3],
          spinY: 5.5,
          tint: 0xff6229,
          lifetime: 0.62,
        });
      }
      return;
    }

    if (clip === "SP2a_FatalFury") {
      // Real FatalFury01.X + Double_Slash_Mesh01.X high-speed slash barrage
      const flip = pose.hit_count % 2 === 0 ? 1 : -1;
      this.spawn("fatal_fury", {
        pos: new THREE.Vector3(wx + tx * 0.95, wy + 0.85, wz + tz * 0.95),
        rotY: yaw,
        rotX: 0.25 * flip,
        startScale: [0.72, 0.72, 0.72],
        endScale: [1.35, 1.35, 1.35],
        spinY: 7.5 * flip,
        tint: 0xffb86c,
        lifetime: 0.44,
      });
      return;
    }

    if (clip === "SP3a_ArmageddonBlade") {
      // Real Gigantic_slash_ArmagedonBlade.X + ShockWave.X giant horizontal cleave
      this.spawn("armageddon_slash", {
        pos: new THREE.Vector3(wx + tx * 2.2, wy + 0.3, wz + tz * 2.2),
        rotY: yaw,
        rotZ: -0.75,
        startScale: [0.9, 0.85, 0.9],
        endScale: [1.45, 1.35, 1.45],
        vel: [tx * 3.0, 0, tz * 3.0],
        tint: 0xffd082,
        lifetime: 0.72,
      });
      this.spawn("shockwave", {
        pos: new THREE.Vector3(wx + tx * 1.8, wy + 0.12, wz + tz * 1.8),
        rotY: yaw,
        startScale: [0.9, 0.8, 0.9],
        endScale: [3.2, 1.2, 3.2],
        tint: 0xff6b2b,
        lifetime: 0.6,
      });
      return;
    }

    if (clip === "SP2a_RisingSlash") {
      // Real RisingSlash_Blade01.X (12 erupting energy swords!) shooting up along the 2.5D rail
      for (let i = 0; i < 2; i++) {
        const dist = 1.2 + i * 1.5;
        this.spawn("rising_slash_blades", {
          pos: new THREE.Vector3(wx + tx * dist, wy - 0.15, wz + tz * dist),
          rotY: yaw + i * 0.8,
          startScale: [0.48, 0.15, 0.48],
          endScale: [0.72, 0.85, 0.72],
          vel: [0, 1.15, 0],
          tint: 0xff7b4d,
          opacity: 0.76,
          lifetime: 0.75,
        });
      }
      return;
    }

    if (clip === "SI_A_ES_KICK") {
      // Real DownEffect_ShockWave.X impact burst for Kick
      this.spawn("shockwave", {
        pos: new THREE.Vector3(wx + tx * 0.85, wy + 0.75, wz + tz * 0.85),
        rotY: yaw,
        rotZ: Math.PI / 2,
        startScale: [0.45, 0.45, 0.45],
        endScale: [1.35, 1.15, 1.35],
        tint: 0xfff0a0,
        lifetime: 0.34,
      });
      return;
    }

    if (clip === "BoostPower") {
      return;
    }

    // Basic Z/X Sword Combos: Real Elsword_Double_Slash_Mesh01.X + Elsword_Sword_Wave_Slash.X!
    const isHeavy = clip.includes("X") || clip.includes("4");
    this.spawn(isHeavy ? "double_slash" : "sword_wave", {
      pos: new THREE.Vector3(wx + tx * 0.8, wy + 0.95, wz + tz * 0.8),
      rotY: yaw,
      rotZ: pose.hit_count % 2 === 0 ? 0.35 : -0.35,
      startScale: isHeavy ? [0.65, 0.65, 0.65] : [0.55, 0.55, 0.55],
      endScale: isHeavy ? [1.1, 1.1, 1.1] : [0.95, 0.95, 0.95],
      spinY: isHeavy ? 5.5 : 0,
      tint: isHeavy ? 0xffb35c : 0xffe49e,
      lifetime: isHeavy ? 0.32 : 0.24,
    });
  }

  update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const fx = this.active[i];
      fx.age += dt;
      const u = Math.min(fx.age / fx.lifetime, 1);
      // Fast ease-out expand, crisp hold, smooth fade-out
      const ease = 1 - Math.pow(1 - u, 2.5);
      fx.obj.scale.lerpVectors(fx.startScale, fx.endScale, ease);
      fx.obj.position.addScaledVector(fx.vel, dt);
      fx.obj.rotation.y += fx.spinY * dt;
      fx.obj.rotation.z += fx.spinZ * dt;

      const fade = u < 0.65 ? 1.0 : Math.max(0, 1 - (u - 0.65) / 0.35);
      for (const m of fx.materials) {
        m.opacity = fx.baseOpacity * fade;
      }

      if (fx.age >= fx.lifetime) {
        this.scene.remove(fx.obj);
        for (const m of fx.materials) m.dispose();
        this.active.splice(i, 1);
      }
    }
  }
}

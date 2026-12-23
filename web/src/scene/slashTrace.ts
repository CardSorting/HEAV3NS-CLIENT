/**
 * Authentic KOG 3D Weapon SlashTrace Ribbon (`SLASH_TRACE` from `Elsword_SwordMan.lua`).
 *
 * Samples `Dummy1_Rhand`'s exact animated world-space `TRACE_START` and `TRACE_END`
 * bone coordinates (`Mesh_Elsword_Basic_Weapon.X` for normal blade: 1.6m; `ArmageddonBlade.X`
 * when Armageddon Blade buff is active: 6.33m!) and extrudes a zero-allocation dynamic
 * additive ribbon mesh textured with KOG's real `elsword_slashtrace_texture*.dds` sprites.
 */
import * as THREE from "three";
import { resolveCdnAssetUrl } from "../net/cdnAssetUrl.ts";

export interface SlashTraceSpec {
  bone_name: string;
  normal_start: [number, number, number];
  normal_end: [number, number, number];
  armageddon_start: [number, number, number];
  armageddon_end: [number, number, number];
  textures: {
    normal?: string;
    fire?: string;
  };
}

interface TraceSample {
  tip: THREE.Vector3;
  hilt: THREE.Vector3;
  age: number;
}

const MAX_SAMPLES = 22;
const SAMPLE_TTL = 0.22;

export class SlashTraceRibbon {
  private readonly mesh: THREE.Mesh;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly positions: Float32Array;
  private readonly uvs: Float32Array;
  private readonly colors: Float32Array;

  // Pre-allocated sample pool (zero per-frame Vector3 heap allocations during combos/skills!)
  private readonly samplePool: TraceSample[] = Array.from({ length: MAX_SAMPLES }, () => ({
    tip: new THREE.Vector3(),
    hilt: new THREE.Vector3(),
    age: 0,
  }));
  private readonly samples: TraceSample[] = [];
  private readonly tmpTip = new THREE.Vector3();
  private readonly tmpHilt = new THREE.Vector3();

  private bone: THREE.Object3D | null = null;
  private spec: SlashTraceSpec | null = null;
  private texNormal: THREE.Texture | null = null;
  private texFire: THREE.Texture | null = null;
  private usingFire = false;

  constructor(scene: THREE.Scene) {
    const vertCount = MAX_SAMPLES * 2;
    this.positions = new Float32Array(vertCount * 3);
    this.uvs = new Float32Array(vertCount * 2);
    this.colors = new Float32Array(vertCount * 4);

    const indices: number[] = [];
    for (let i = 0; i < MAX_SAMPLES - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute("uv", new THREE.BufferAttribute(this.uvs, 2));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.colors, 4));
    this.geo.setIndex(indices);
    this.geo.setDrawRange(0, 0);

    this.mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      transparent: true,
      opacity: 0.90,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: false,
      toneMapped: false,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = "Elsword_SlashTrace";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  configure(spec: SlashTraceSpec, baseUrl = "/staging/assets"): void {
    this.spec = spec;
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin("anonymous");
    if (spec.textures.normal) {
      const url = resolveCdnAssetUrl(`${cleanBase}/${spec.textures.normal}?v=fx2`);
      const t = loader.load(url, (loaded) => {
        loaded.needsUpdate = true;
      });
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.ClampToEdgeWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      t.needsUpdate = true;
      this.texNormal = t;
      this.mat.map = t;
      this.mat.needsUpdate = true;
    }
    if (spec.textures.fire) {
      const url = resolveCdnAssetUrl(`${cleanBase}/${spec.textures.fire}?v=fx2`);
      const t = loader.load(url, (loaded) => {
        loaded.needsUpdate = true;
      });
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.ClampToEdgeWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      t.needsUpdate = true;
      this.texFire = t;
    }
  }

  attachBone(bone: THREE.Object3D | null): void {
    this.bone = bone;
    while (this.samples.length > 0) {
      const s = this.samples.pop()!;
      this.samplePool.push(s);
    }
  }

  update(
    dt: number,
    emitActive: boolean,
    armageddonActive: boolean,
    awakened: boolean,
    customWeaponColor: [number, number, number] | null = null
  ): void {
    if (!this.bone || !this.spec) {
      this.mesh.visible = false;
      return;
    }

    // Age & recycle expired samples back into the pre-allocated pool (0 GC pressure)
    for (let i = this.samples.length - 1; i >= 0; i--) {
      this.samples[i].age += dt;
      if (this.samples[i].age >= SAMPLE_TTL) {
        const expired = this.samples.splice(i, 1)[0];
        this.samplePool.push(expired);
      }
    }

    const wantFire = armageddonActive || awakened || Boolean(customWeaponColor);
    if (wantFire !== this.usingFire) {
      this.usingFire = wantFire;
      const nextMap = wantFire ? (this.texFire ?? this.texNormal) : this.texNormal;
      if (nextMap && this.mat.map !== nextMap) {
        this.mat.map = nextMap;
        this.mat.needsUpdate = true;
      }
    }

    if (emitActive) {
      this.bone.updateWorldMatrix(true, false);
      const sPt = armageddonActive ? this.spec.armageddon_start : this.spec.normal_start;
      const ePt = armageddonActive ? this.spec.armageddon_end : this.spec.normal_end;
      this.tmpTip.set(sPt[0], sPt[1], sPt[2]);
      this.tmpHilt.set(ePt[0], ePt[1], ePt[2]);
      this.bone.localToWorld(this.tmpTip);
      this.bone.localToWorld(this.tmpHilt);

      const head = this.samples[0];
      if (!head || head.tip.distanceToSquared(this.tmpTip) > 0.0025) {
        const slot =
          this.samples.length >= MAX_SAMPLES
            ? this.samples.pop()!
            : this.samplePool.pop() ?? { tip: new THREE.Vector3(), hilt: new THREE.Vector3(), age: 0 };
        slot.tip.copy(this.tmpTip);
        slot.hilt.copy(this.tmpHilt);
        slot.age = 0;
        this.samples.unshift(slot);
      }
    }

    const count = this.samples.length;
    if (count < 2) {
      this.mesh.visible = false;
      this.geo.setDrawRange(0, 0);
      return;
    }

    // Color tint: custom weapon SLASH_TRACE_COLOR (e.g. Nasod Lightsaber crimson laser) > Armageddon/Awakened > default SwordMan
    const cr = customWeaponColor && !armageddonActive ? customWeaponColor[0] : 1.0;
    const cg =
      customWeaponColor && !armageddonActive
        ? customWeaponColor[1]
        : armageddonActive
          ? awakened
            ? 0.35
            : 0.72
          : awakened
            ? 0.45
            : 0.92;
    const cb =
      customWeaponColor && !armageddonActive
        ? customWeaponColor[2]
        : armageddonActive
          ? awakened
            ? 0.25
            : 0.32
          : awakened
            ? 0.35
            : 0.75;

    for (let i = 0; i < count; i++) {
      const s = this.samples[i];
      const u = i / (count - 1);
      const ageFade = Math.max(0, 1 - s.age / SAMPLE_TTL);
      const tailFade = Math.pow(Math.max(0, 1 - u), 1.45);
      // Soft lead-in at i===0 avoids a sharp straight cutoff edge on the leading blade segment
      const leadFade = i === 0 && count > 2 ? 0.65 : 1.0;
      const fade = ageFade * tailFade * leadFade;

      const v0 = i * 2;
      const v1 = v0 + 1;
      this.positions[v0 * 3] = s.hilt.x;
      this.positions[v0 * 3 + 1] = s.hilt.y;
      this.positions[v0 * 3 + 2] = s.hilt.z;
      this.positions[v1 * 3] = s.tip.x;
      this.positions[v1 * 3 + 1] = s.tip.y;
      this.positions[v1 * 3 + 2] = s.tip.z;

      this.uvs[v0 * 2] = u;
      this.uvs[v0 * 2 + 1] = 0;
      this.uvs[v1 * 2] = u;
      this.uvs[v1 * 2 + 1] = 1;

      // RGBA vertex colors: hilt fades smoothly toward 0 alpha so ribbon hugs the blade arc without box edges
      this.colors[v0 * 4] = cr * fade * 0.25;
      this.colors[v0 * 4 + 1] = cg * fade * 0.25;
      this.colors[v0 * 4 + 2] = cb * fade * 0.25;
      this.colors[v0 * 4 + 3] = fade * 0.08;
      this.colors[v1 * 4] = cr * fade;
      this.colors[v1 * 4 + 1] = cg * fade;
      this.colors[v1 * 4 + 2] = cb * fade;
      this.colors[v1 * 4 + 3] = fade;
    }

    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.uv as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    this.geo.setDrawRange(0, (count - 1) * 6);
    this.mesh.visible = true;
  }
}

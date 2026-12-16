/**
 * Centralized Graphic-Novel Lighting Rig & Light-Space Texel-Snapped Shadow Camera (`lightingRig.ts`).
 *
 * Guarantees photometric consistency across Ruben Village (PBR `1/PI`), NPCs, Elsword, and dynamic
 * equipment while eliminating orthographic shadow-map crawl/shimmer during character movement by
 * snapping the directional shadow frustum center to exact integer texel increments in light space.
 */
import * as THREE from "three";
import {
  createShaderGlobals,
  DEFAULT_SUN_DIR,
  type ElswordShaderGlobals,
} from "../characterShaders.ts";
import type { RenderQualityProfile } from "./qualityProfile";

export interface LightBasis {
  sunDir: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
}

export function buildLightBasis(sunDirTuple: readonly [number, number, number] = DEFAULT_SUN_DIR): LightBasis {
  const sunDir = new THREE.Vector3(...sunDirTuple).normalize();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(worldUp, sunDir).normalize();
  const up = new THREE.Vector3().crossVectors(sunDir, right).normalize();
  return { sunDir, right, up };
}

/**
 * Pure, zero-allocation light-space shadow texel snapping.
 * Rounds the shadow camera target's `(right, up)` projection to exact multiples of
 * `texelSize = (2 * frustumHalf) / shadowMapSize`, preventing sub-texel shadow edge shimmer.
 */
export function snapShadowTargetToTexelGrid(
  desiredX: number,
  desiredY: number,
  desiredZ: number,
  basis: LightBasis,
  texelSize: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const u = desiredX * basis.right.x + desiredY * basis.right.y + desiredZ * basis.right.z;
  const v = desiredX * basis.up.x + desiredY * basis.up.y + desiredZ * basis.up.z;
  const d = desiredX * basis.sunDir.x + desiredY * basis.sunDir.y + desiredZ * basis.sunDir.z;

  const uSnap = Math.round(u / texelSize) * texelSize;
  const vSnap = Math.round(v / texelSize) * texelSize;

  out.set(
    basis.right.x * uSnap + basis.up.x * vSnap + basis.sunDir.x * d,
    basis.right.y * uSnap + basis.up.y * vSnap + basis.sunDir.y * d,
    basis.right.z * uSnap + basis.up.z * vSnap + basis.sunDir.z * d
  );
  return out;
}

export class GraphicNovelLightingRig {
  public readonly shaderGlobals: ElswordShaderGlobals;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly sunTarget: THREE.Object3D;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fillLight: THREE.DirectionalLight;
  public readonly basis: LightBasis;

  private shadowMapSize: number;
  private frustumHalf: number;
  private readonly sunDistance = 22;
  private readonly snappedTarget = new THREE.Vector3();

  constructor(scene: THREE.Scene, profile: RenderQualityProfile) {
    this.basis = buildLightBasis(DEFAULT_SUN_DIR);
    this.shaderGlobals = createShaderGlobals();
    this.shadowMapSize = profile.shadowMapSize;
    this.frustumHalf = profile.shadowFrustumHalf;

    // Authentic Ruben Village daylight + cool sky/moss hemisphere bounce
    this.hemiLight = new THREE.HemisphereLight(0xdff6ff, 0x5c6f52, 0.90);
    scene.add(this.hemiLight);

    // Primary 3/4 sun casting crisp texel-snapped character shadows onto Ruben bridge & ground
    this.sunLight = new THREE.DirectionalLight(0xfff6e5, 1.28);
    this.sunLight.position.copy(this.basis.sunDir).multiplyScalar(this.sunDistance);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 52;
    this.sunLight.shadow.camera.left = -this.frustumHalf;
    this.sunLight.shadow.camera.right = this.frustumHalf;
    this.sunLight.shadow.camera.top = this.frustumHalf;
    this.sunLight.shadow.camera.bottom = -this.frustumHalf;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.02;

    this.sunTarget = new THREE.Object3D();
    scene.add(this.sunTarget);
    this.sunLight.target = this.sunTarget;
    scene.add(this.sunLight);

    // Restrained cool atmospheric back-fill separating village buildings & foliage silhouettes
    this.fillLight = new THREE.DirectionalLight(0x88baff, 0.22);
    this.fillLight.position.set(-20, 12, -24);
    scene.add(this.fillLight);
  }

  get shadowTexelSize(): number {
    return (this.frustumHalf * 2) / Math.max(1, this.shadowMapSize);
  }

  applyQualityProfile(profile: RenderQualityProfile): void {
    if (
      this.shadowMapSize === profile.shadowMapSize &&
      this.frustumHalf === profile.shadowFrustumHalf
    ) {
      return;
    }
    this.shadowMapSize = profile.shadowMapSize;
    this.frustumHalf = profile.shadowFrustumHalf;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sunLight.shadow.camera.left = -this.frustumHalf;
    this.sunLight.shadow.camera.right = this.frustumHalf;
    this.sunLight.shadow.camera.top = this.frustumHalf;
    this.sunLight.shadow.camera.bottom = -this.frustumHalf;
    this.sunLight.shadow.camera.updateProjectionMatrix();
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  /** Updates texel-snapped directional shadow camera and reactive graphic-novel shader globals (0 allocations). */
  update(wx: number, wy: number, wz: number, dt: number, awakenedSecs: number, armageddonSecs: number): void {
    snapShadowTargetToTexelGrid(
      wx,
      wy + 0.6,
      wz,
      this.basis,
      this.shadowTexelSize,
      this.snappedTarget
    );
    this.sunTarget.position.copy(this.snappedTarget);
    this.sunTarget.updateMatrixWorld();
    this.sunLight.position
      .copy(this.snappedTarget)
      .addScaledVector(this.basis.sunDir, this.sunDistance);

    this.shaderGlobals.uTime.value += dt;
    this.shaderGlobals.uPlayerFootY.value = wy;

    if (awakenedSecs > 0) {
      this.shaderGlobals.uRimColor.value.setHex(0xff4c2e);
      this.shaderGlobals.uRimBoost.value = 7.2;
      this.shaderGlobals.uOutlineColor.value.setHex(0x4a0c18);
    } else if (armageddonSecs > 0) {
      this.shaderGlobals.uRimColor.value.setHex(0xffbe3d);
      this.shaderGlobals.uRimBoost.value = 5.0;
      this.shaderGlobals.uOutlineColor.value.setHex(0x28180a);
    } else {
      this.shaderGlobals.uRimColor.value.setHex(0xdbeeff);
      this.shaderGlobals.uRimBoost.value = 1.0;
      this.shaderGlobals.uOutlineColor.value.setHex(0x161120);
    }
  }
}

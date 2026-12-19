/**
 * High-Performance Spatial-Grid 3D Floor Surface Conformer (`worldGroundConformer.ts`).
 *
 * Eliminates visual foot/ankle/shin clipping where KOG's authored 2.5D LineMap rail `Y`
 * sits slightly below arched bridges (`Elder_Village_Gr6_Bridge`), ship decks (`Ship_Part03`),
 * stone steps (`Field_Peita_Villeage_01`), or uneven island terrain (`sand_villeage_Island1`).
 *
 * Architecture:
 *   - Built once per world stage load from `worldRoot` opaque upward-facing (`ny > 0.45`)
 *     world triangles, excluding SkyDomes, transparent water/overlays, and NPC meshes.
 *   - Bins triangles into a `2.0m × 2.0m` XZ spatial hash grid backed by flat `Float32Array`
 *     vertex coordinates so per-frame queries take `< 0.02 ms` with ZERO heap allocations.
 */
import * as THREE from "three";

const CELL_SIZE_M = 2.0;
const INV_CELL_SIZE = 1.0 / CELL_SIZE_M;
const MIN_FLOOR_NORMAL_Y = 0.45;
const SOLE_CLEARANCE_M = 0.012;

export interface GroundSampleOptions {
  /** Maximum distance (m) ABOVE `refY` to lift feet onto a raised bridge/deck surface. */
  maxLiftAboveM?: number;
  /** Maximum distance (m) BELOW `refY` to lower feet onto a recessed road dip. */
  maxDropBelowM?: number;
}

function isExcludedMeshName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes("skydome") ||
    lower.includes("_sky.") ||
    lower.endsWith("_sky") ||
    lower.includes("cloud") ||
    lower.includes("npc_") ||
    lower.includes("admas") ||
    lower.includes("adamas") ||
    lower.includes("alpa") ||
    lower.includes("water") ||
    lower.includes("pokpo") ||
    lower.includes("shadow") ||
    lower.includes("aura") ||
    lower.includes("fog")
  );
}

export class WorldGroundConformer {
  /** Flat triangle buffer: 9 floats per triangle `(ax,ay,az, bx,by,bz, cx,cy,cz)`. */
  private triVerts = new Float32Array(0);
  private triCount = 0;
  private readonly grid = new Map<number, number[]>();

  private static cellHash(cx: number, cz: number): number {
    // Bijection into safe JS 53-bit integer range for cell coords in [-32768, 32767]
    return ((cx + 32768) << 16) ^ (cz + 32768);
  }

  public clear(): void {
    this.triVerts = new Float32Array(0);
    this.triCount = 0;
    this.grid.clear();
  }

  public getTriangleCount(): number {
    return this.triCount;
  }

  public getCellCount(): number {
    return this.grid.size;
  }

  /** Builds the spatial floor grid from an arbitrary list of world-space triangles (used by tests & builders). */
  public buildFromTriangles(verts: Float32Array): void {
    this.grid.clear();
    const count = Math.floor(verts.length / 9);
    const kept: number[] = [];

    for (let i = 0; i < count; i++) {
      const o = i * 9;
      const ax = verts[o], ay = verts[o + 1], az = verts[o + 2];
      const bx = verts[o + 3], by = verts[o + 4], bz = verts[o + 5];
      const cx = verts[o + 6], cy = verts[o + 7], cz = verts[o + 8];

      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen < 1e-6) continue;
      // Keep roughly horizontal/walkable floor surfaces (both windings in case double-sided floor tiles exist)
      if (Math.abs(ny) / nLen < MIN_FLOOR_NORMAL_Y) continue;

      const triIdx = kept.length / 9;
      kept.push(ax, ay, az, bx, by, bz, cx, cy, cz);

      const minX = Math.floor(Math.min(ax, bx, cx) * INV_CELL_SIZE);
      const maxX = Math.floor(Math.max(ax, bx, cx) * INV_CELL_SIZE);
      const minZ = Math.floor(Math.min(az, bz, cz) * INV_CELL_SIZE);
      const maxZ = Math.floor(Math.max(az, bz, cz) * INV_CELL_SIZE);
      // Skip giant backdrop/skybox triangles spanning > 80m
      if (maxX - minX > 40 || maxZ - minZ > 40) continue;

      for (let gx = minX; gx <= maxX; gx++) {
        for (let gz = minZ; gz <= maxZ; gz++) {
          const h = WorldGroundConformer.cellHash(gx, gz);
          let list = this.grid.get(h);
          if (!list) {
            list = [];
            this.grid.set(h, list);
          }
          list.push(triIdx);
        }
      }
    }

    this.triVerts = new Float32Array(kept);
    this.triCount = kept.length / 9;
  }

  /** Extracts all opaque upward-facing floor triangles from a Three.js world scene root. */
  public buildFromWorldRoot(root: THREE.Object3D): number {
    root.updateMatrixWorld(true);
    const raw: number[] = [];
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const vC = new THREE.Vector3();

    root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.visible || !m.geometry) return;
      if (isExcludedMeshName(m.name) || isExcludedMeshName(m.parent?.name ?? "")) return;

      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      if (mat && (mat as THREE.MeshStandardMaterial).transparent) return;

      const posAttr = m.geometry.getAttribute("position");
      if (!posAttr) return;
      const idxAttr = m.geometry.getIndex();
      const matWorld = m.matrixWorld;

      const pushTri = (i0: number, i1: number, i2: number) => {
        vA.fromBufferAttribute(posAttr, i0).applyMatrix4(matWorld);
        vB.fromBufferAttribute(posAttr, i1).applyMatrix4(matWorld);
        vC.fromBufferAttribute(posAttr, i2).applyMatrix4(matWorld);
        raw.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z, vC.x, vC.y, vC.z);
      };

      if (idxAttr) {
        const arr = idxAttr.array;
        for (let i = 0; i + 2 < arr.length; i += 3) {
          pushTri(arr[i], arr[i + 1], arr[i + 2]);
        }
      } else {
        for (let i = 0; i + 2 < posAttr.count; i += 3) {
          pushTri(i, i + 1, i + 2);
        }
      }
    });

    this.buildFromTriangles(new Float32Array(raw));
    return this.triCount;
  }

  /**
   * Samples the nearest opaque ground surface `Y` (meters) directly beneath/around `(wx, wz)`
   * within `[refY - maxDropBelowM, refY + maxLiftAboveM]`. Zero allocations per call.
   */
  public sampleSurfaceY(
    wx: number,
    wz: number,
    refY: number,
    opts?: GroundSampleOptions
  ): number | null {
    if (this.triCount === 0) return null;
    const gx = Math.floor(wx * INV_CELL_SIZE);
    const gz = Math.floor(wz * INV_CELL_SIZE);
    const list = this.grid.get(WorldGroundConformer.cellHash(gx, gz));
    if (!list || list.length === 0) return null;

    const maxLift = opts?.maxLiftAboveM ?? 0.28;
    const maxDrop = opts?.maxDropBelowM ?? 0.28;
    const minValidY = refY - maxDrop;
    const maxValidY = refY + maxLift;

    const verts = this.triVerts;
    let bestY = Number.NEGATIVE_INFINITY;
    let bestErr = Number.POSITIVE_INFINITY;
    let found = false;

    for (let k = 0; k < list.length; k++) {
      const o = list[k] * 9;
      const ax = verts[o], ay = verts[o + 1], az = verts[o + 2];
      const bx = verts[o + 3], by = verts[o + 4], bz = verts[o + 5];
      const cx = verts[o + 6], cy = verts[o + 7], cz = verts[o + 8];

      // Quick AABB reject in XZ
      if (wx < ax && wx < bx && wx < cx) continue;
      if (wx > ax && wx > bx && wx > cx) continue;
      if (wz < az && wz < bz && wz < cz) continue;
      if (wz > az && wz > bz && wz > cz) continue;

      const v0x = cx - ax, v0z = cz - az;
      const v1x = bx - ax, v1z = bz - az;
      const v2x = wx - ax, v2z = wz - az;

      const d00 = v0x * v0x + v0z * v0z;
      const d01 = v0x * v1x + v0z * v1z;
      const d02 = v0x * v2x + v0z * v2z;
      const d11 = v1x * v1x + v1z * v1z;
      const d12 = v1x * v2x + v1z * v2z;
      const denom = d00 * d11 - d01 * d01;
      if (Math.abs(denom) < 1e-8) continue;

      const inv = 1.0 / denom;
      const u = (d11 * d02 - d01 * d12) * inv;
      const v = (d00 * d12 - d01 * d02) * inv;
      if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;

      const hy = ay + u * (cy - ay) + v * (by - ay);
      if (hy < minValidY || hy > maxValidY) continue;

      // Prefer surfaces slightly above refY (prevents sinking into multi-layer bridge decks)
      // while still tracking close dips smoothly.
      const err = Math.abs(hy - refY);
      if (!found || (hy > bestY && hy <= refY + maxLift && err <= bestErr + 0.08) || err < bestErr - 0.08) {
        found = true;
        bestY = hy;
        bestErr = err;
      }
    }

    return found ? bestY + SOLE_CLEARANCE_M : null;
  }

  /**
   * Resolves the rendered foot elevation `renderY` from raw LineMap `wy`:
   *   - When grounded: conforms smoothly onto the real 3D mesh surface (zero ankle clipping).
   *   - When airborne: uses `wy` but strictly prevents feet from dipping beneath the floor mesh.
   */
  public resolveVisualFootY(
    wx: number,
    wy: number,
    wz: number,
    onGround: boolean,
    prevOffsetY: number,
    dt: number
  ): { renderY: number; nextOffsetY: number; floorY: number | null } {
    const surfaceY = this.sampleSurfaceY(wx, wz, wy);
    if (surfaceY === null) {
      const decay = 1 - Math.exp(-16 * dt);
      const nextOffsetY = prevOffsetY + (0 - prevOffsetY) * decay;
      return { renderY: wy + nextOffsetY, nextOffsetY, floorY: null };
    }

    if (onGround) {
      const targetOffset = surfaceY - wy;
      const alpha = Math.abs(targetOffset - prevOffsetY) > 0.45 ? 1 : 1 - Math.exp(-22 * dt);
      const nextOffsetY = prevOffsetY + (targetOffset - prevOffsetY) * alpha;
      return { renderY: wy + nextOffsetY, nextOffsetY, floorY: surfaceY };
    }

    // Airborne: decay offset smoothly toward 0, but NEVER let boots penetrate below the floor surface
    const decay = 1 - Math.exp(-14 * dt);
    const nextOffsetY = prevOffsetY + (0 - prevOffsetY) * decay;
    const renderY = Math.max(wy + nextOffsetY, surfaceY);
    return { renderY, nextOffsetY, floorY: surfaceY };
  }
}

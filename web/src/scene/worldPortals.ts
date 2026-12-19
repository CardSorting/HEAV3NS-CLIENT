/**
 * 3D In-World Elrios Warp Gate Beacons (`worldPortals.ts`).
 *
 * Places animated glowing portal rings and vertical energy veils at each world's
 * active West/East LineMap exit gates so players can visually spot town/rest-area
 * warps as they run along the 2.5D rail.
 */
import * as THREE from "three";
import type { WorldPortalPoint } from "../worlds/worldGraph";

interface PortalVisualEntry {
  group: THREE.Group;
  ring: THREE.Mesh;
  innerRing: THREE.Mesh;
  veil: THREE.Mesh;
  halo: THREE.Mesh;
  phase: number;
}

export class WorldPortalVisuals {
  private readonly root = new THREE.Group();
  private readonly entries: PortalVisualEntry[] = [];
  private readonly scale: number;
  private elapsed = 0;

  constructor(scene: THREE.Scene, scale = 0.01) {
    this.scale = scale;
    this.root.name = "WorldWarpPortals";
    scene.add(this.root);
  }

  public setPortals(portals: readonly WorldPortalPoint[]): void {
    this.clear();
    for (let i = 0; i < portals.length; i++) {
      const p = portals[i];
      const color = p.side === "east" ? 0x38bdf8 : 0xfacc15;
      const accent = p.side === "east" ? 0xbae6fd : 0xfef08a;

      const group = new THREE.Group();
      group.name = `WarpPortal_${p.side}_${p.targetSlug}`;
      group.position.set(
        p.pos[0] * this.scale,
        p.pos[1] * this.scale + 1.35,
        p.pos[2] * this.scale
      );

      const ringGeo = new THREE.TorusGeometry(0.92, 0.065, 12, 36);
      const ringMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.y = Math.PI * 0.5;
      group.add(ring);

      const innerGeo = new THREE.TorusGeometry(0.68, 0.032, 10, 28);
      const innerMat = new THREE.MeshBasicMaterial({
        color: accent,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const innerRing = new THREE.Mesh(innerGeo, innerMat);
      innerRing.rotation.y = Math.PI * 0.5;
      group.add(innerRing);

      const veilGeo = new THREE.CylinderGeometry(0.74, 0.74, 2.5, 20, 1, true);
      const veilMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const veil = new THREE.Mesh(veilGeo, veilMat);
      veil.position.y = -0.05;
      group.add(veil);

      const haloGeo = new THREE.RingGeometry(0.5, 1.18, 28);
      const haloMat = new THREE.MeshBasicMaterial({
        color: accent,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.rotation.x = -Math.PI * 0.5;
      halo.position.y = -1.28;
      group.add(halo);

      this.root.add(group);
      this.entries.push({
        group,
        ring,
        innerRing,
        veil,
        halo,
        phase: i * 1.7,
      });
    }
  }

  public update(dt: number): void {
    if (this.entries.length === 0) return;
    this.elapsed += dt;
    for (const e of this.entries) {
      const t = this.elapsed + e.phase;
      e.ring.rotation.z = t * 0.9;
      e.innerRing.rotation.z = -t * 1.45;
      const pulse = 0.94 + Math.sin(t * 2.8) * 0.07;
      e.ring.scale.setScalar(pulse);
      e.halo.scale.setScalar(0.92 + Math.sin(t * 2.2) * 0.1);
      (e.veil.material as THREE.MeshBasicMaterial).opacity =
        0.13 + Math.sin(t * 3.1) * 0.05;
    }
  }

  public clear(): void {
    for (const e of this.entries) {
      e.group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material.dispose();
          }
        }
      });
      this.root.remove(e.group);
    }
    this.entries.length = 0;
  }
}

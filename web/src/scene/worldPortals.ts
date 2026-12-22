/**
 * 3D Celestial Astrolabe Warp Gate Beacons (`worldPortals.ts`).
 *
 * Places bespoke multi-ring **HEAV3NS Astrolabe Gates** (outer gilded bezel,
 * counter-rotating astral rune hoop, tilted meridian gyroscope ring, 4 cardinal
 * diamond finials, rising light-ribbon veil, star core, and ground sigil halo)
 * at each world's active West/East LineMap exit gates, oriented perpendicular
 * to the exact 2.5D rail tangent (`inwardTangent`) and brightening smoothly on
 * player approach.
 */
import * as THREE from "three";
import type { PortalSide, WorldPortalPoint } from "../worlds/worldGraph";

interface PortalVisualEntry {
  side: PortalSide;
  group: THREE.Group;
  ring: THREE.Mesh;
  innerRing: THREE.Mesh;
  meridian: THREE.Mesh;
  finials: THREE.Group;
  core: THREE.Mesh;
  veil: THREE.Mesh;
  halo: THREE.Mesh;
  phase: number;
  baseY: number;
}

export class WorldPortalVisuals {
  private readonly root = new THREE.Group();
  private readonly entries: PortalVisualEntry[] = [];
  private readonly scale: number;
  private elapsed = 0;
  private highlightedSide: PortalSide | null = null;
  private highlightProgress = 0;

  constructor(scene: THREE.Scene, scale = 0.01) {
    this.scale = scale;
    this.root.name = "WorldWarpPortals";
    scene.add(this.root);
  }

  public setPortals(portals: readonly WorldPortalPoint[]): void {
    this.clear();
    for (let i = 0; i < portals.length; i++) {
      const p = portals[i];
      const isEast = p.side === "east";
      const color = isEast ? 0x38bdf8 : 0xfbbf24;
      const gilded = isEast ? 0xe0f2fe : 0xfde68a;
      const haloTint = isEast ? 0x7dd3fc : 0xf59e0b;

      const group = new THREE.Group();
      group.name = `WarpPortal_${p.side}_${p.targetSlug}`;
      const baseY = p.pos[1] * this.scale + 1.38;
      // DirectX LH -> glTF RH coordinate conversion requires negating Z (`-p.pos[2]`)
      group.position.set(p.pos[0] * this.scale, baseY, -p.pos[2] * this.scale);

      // Align portal face perpendicular to the actual 2.5D rail tangent in glTF RH space `(tx, -tz)`
      const [tx, tz] = p.inwardTangent;
      const railYaw = Math.atan2(tx, -tz);

      const archPivot = new THREE.Group();
      archPivot.rotation.y = railYaw;
      group.add(archPivot);

      // Outer gilded astrolabe bezel ring
      const ringGeo = new THREE.TorusGeometry(1.02, 0.056, 12, 48);
      const ringMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      archPivot.add(ring);

      // Counter-rotating inner astral hoop
      const innerGeo = new THREE.TorusGeometry(0.76, 0.028, 10, 36);
      const innerMat = new THREE.MeshBasicMaterial({
        color: gilded,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const innerRing = new THREE.Mesh(innerGeo, innerMat);
      archPivot.add(innerRing);

      // Tilted meridian gyroscope arc (signature HEAV3NS astrolabe silhouette)
      const meridianGeo = new THREE.TorusGeometry(0.88, 0.02, 8, 36);
      const meridianMat = new THREE.MeshBasicMaterial({
        color: haloTint,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const meridian = new THREE.Mesh(meridianGeo, meridianMat);
      meridian.rotation.x = Math.PI * 0.36;
      archPivot.add(meridian);

      // 4 cardinal diamond finials mounted around the outer ring
      const finials = new THREE.Group();
      const finialGeo = new THREE.OctahedronGeometry(0.11, 0);
      const finialMat = new THREE.MeshBasicMaterial({
        color: gilded,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const rFin = 1.12;
      for (const [fx, fy] of [
        [0, rFin],
        [rFin, 0],
        [0, -rFin],
        [-rFin, 0],
      ]) {
        const gem = new THREE.Mesh(finialGeo, finialMat);
        gem.position.set(fx, fy, 0);
        gem.scale.set(0.78, 1.32, 0.78);
        finials.add(gem);
      }
      archPivot.add(finials);

      // Luminous center star core
      const coreGeo = new THREE.OctahedronGeometry(0.22, 0);
      const coreMat = new THREE.MeshBasicMaterial({
        color: gilded,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const core = new THREE.Mesh(coreGeo, coreMat);
      archPivot.add(core);

      // Tapered vertical celestial light-ribbon veil
      const veilGeo = new THREE.CylinderGeometry(0.62, 0.92, 2.75, 24, 1, true);
      const veilMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const veil = new THREE.Mesh(veilGeo, veilMat);
      veil.position.y = -0.02;
      group.add(veil);

      // Ground sigil halo disc
      const haloGeo = new THREE.RingGeometry(0.42, 1.34, 36);
      const haloMat = new THREE.MeshBasicMaterial({
        color: haloTint,
        transparent: true,
        opacity: 0.44,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.rotation.x = -Math.PI * 0.5;
      halo.position.y = -1.3;
      group.add(halo);

      this.root.add(group);
      this.entries.push({
        side: p.side,
        group,
        ring,
        innerRing,
        meridian,
        finials,
        core,
        veil,
        halo,
        phase: i * 1.7,
        baseY,
      });
    }
  }

  /** Intensifies the approached portal's spin and glow as `progress` rises from 0 to 1. */
  public setApproachHighlight(side: PortalSide | null, progress = 0): void {
    this.highlightedSide = side;
    this.highlightProgress = Math.max(0, Math.min(1, progress));
  }

  public update(dt: number): void {
    if (this.entries.length === 0) return;
    this.elapsed += dt;
    for (const e of this.entries) {
      const boost = e.side === this.highlightedSide ? this.highlightProgress : 0;
      const t = this.elapsed + e.phase;
      const spinMul = 1 + boost * 2.2;
      e.ring.rotation.z += dt * 0.65 * spinMul;
      e.innerRing.rotation.z -= dt * 1.25 * spinMul;
      e.finials.rotation.z += dt * 0.35 * spinMul;
      e.meridian.rotation.y += dt * 0.95 * spinMul;
      e.meridian.rotation.z += dt * 0.35 * spinMul;
      e.core.rotation.y += dt * (2.0 + boost * 3.6);
      e.core.position.y = Math.sin(t * 2.6) * 0.12;
      const pulse = 0.95 + Math.sin(t * 2.8) * 0.05 + boost * 0.14;
      e.ring.scale.setScalar(pulse);
      e.halo.scale.setScalar(0.92 + Math.sin(t * 2.2) * 0.09 + boost * 0.22);
      (e.veil.material as THREE.MeshBasicMaterial).opacity =
        0.12 + Math.sin(t * 3.1) * 0.04 + boost * 0.16;
      (e.core.material as THREE.MeshBasicMaterial).opacity = 0.8 + boost * 0.2;
    }
  }

  public clear(): void {
    this.highlightedSide = null;
    this.highlightProgress = 0;
    for (const e of this.entries) {
      const seenGeos = new Set<THREE.BufferGeometry>();
      const seenMats = new Set<THREE.Material>();
      e.group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          if (!seenGeos.has(m.geometry)) {
            seenGeos.add(m.geometry);
            m.geometry.dispose();
          }
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mat of mats) {
            if (!seenMats.has(mat)) {
              seenMats.add(mat);
              mat.dispose();
            }
          }
        }
      });
      this.root.remove(e.group);
    }
    this.entries.length = 0;
  }
}

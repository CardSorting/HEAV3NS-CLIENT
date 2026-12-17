/**
 * 3D-Projected Floating Combat Damage Numbers & Screen Hit-Vignette Overlay (`damageNumbers.ts`).
 *
 * Projects KOG cm world-space impact coordinates `(x, y, z)` through the active Three.js
 * PerspectiveCamera into crisp arcade/graphic-novel damage popups (`-360`, `1,296!`, `KO!`).
 */
import * as THREE from "three";

export type DamagePopupKind = "player-hit" | "player-crit" | "npc-hit" | "callout" | "ko";

const tmpVec = new THREE.Vector3();

export class CombatDamageOverlay {
  private readonly layer: HTMLDivElement;
  private readonly vignette: HTMLDivElement;
  private readonly worldScale: number;
  private vignetteTimer: number | null = null;

  constructor(worldScale = 0.01) {
    this.worldScale = worldScale;

    this.layer = document.createElement("div");
    this.layer.id = "pvp-damage-layer";
    this.layer.className = "pvp-damage-layer";
    document.body.appendChild(this.layer);

    this.vignette = document.createElement("div");
    this.vignette.id = "pvp-hit-vignette";
    this.vignette.className = "pvp-hit-vignette";
    document.body.appendChild(this.vignette);
  }

  public spawnAtWorld(
    posCm: readonly [number, number, number],
    text: string,
    kind: DamagePopupKind,
    camera: THREE.Camera
  ): void {
    tmpVec.set(
      posCm[0] * this.worldScale,
      posCm[1] * this.worldScale + 0.35,
      -posCm[2] * this.worldScale
    );
    tmpVec.project(camera);
    if (tmpVec.z > 1.0) return;

    const sx = (tmpVec.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 34;
    const sy = (-tmpVec.y * 0.5 + 0.5) * window.innerHeight + (Math.random() - 0.5) * 18;

    const el = document.createElement("div");
    el.className = `pvp-dmg-pop ${kind}`;
    el.textContent = text;
    el.style.left = `${Math.round(Math.max(40, Math.min(window.innerWidth - 40, sx)))}px`;
    el.style.top = `${Math.round(Math.max(60, Math.min(window.innerHeight - 80, sy)))}px`;
    this.layer.appendChild(el);

    window.setTimeout(() => {
      el.remove();
    }, 820);
  }

  public flashPlayerHit(): void {
    this.vignette.classList.add("active");
    if (this.vignetteTimer !== null) {
      window.clearTimeout(this.vignetteTimer);
    }
    this.vignetteTimer = window.setTimeout(() => {
      this.vignette.classList.remove("active");
      this.vignetteTimer = null;
    }, 220);
  }

  public clear(): void {
    this.layer.innerHTML = "";
    this.vignette.classList.remove("active");
  }
}

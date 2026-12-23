/**
 * Zero-Reflow Pooled 3D-Projected Floating Combat Damage Numbers & Hit-Vignette (`damageNumbers.ts`).
 *
 * Pre-allocates a fixed ring pool (`24` reusable `<div>`s) animated on the GPU compositor thread
 * via Web Animations API (`translate3d` + `opacity`) so rapid multi-hit AoE dungeon combos incur:
 *   - ZERO `document.createElement` / `remove()` DOM churn
 *   - ZERO `offsetWidth` forced synchronous layout reflows
 *   - ZERO `left`/`top` per-hit layout invalidations
 */
import * as THREE from "three";

export type DamagePopupKind = "player-hit" | "player-crit" | "npc-hit" | "callout" | "ko";

const tmpVec = new THREE.Vector3();
const POPUP_POOL_SIZE = 24;
const POPUP_LIFETIME_MS = 820;

interface PooledPopup {
  el: HTMLDivElement;
  anim: Animation | null;
  hideTimer: number | null;
}

export class CombatDamageOverlay {
  private readonly layer: HTMLDivElement;
  private readonly vignette: HTMLDivElement;
  private readonly worldScale: number;
  private readonly pool: PooledPopup[] = [];
  private poolCursor = 0;
  private vignetteTimer: number | null = null;
  private viewportW = typeof window !== "undefined" ? window.innerWidth : 1280;
  private viewportH = typeof window !== "undefined" ? window.innerHeight : 720;
  private readonly onResizeBound: () => void;

  constructor(worldScale = 0.01) {
    this.worldScale = worldScale;

    this.onResizeBound = () => {
      this.viewportW = window.innerWidth || 1280;
      this.viewportH = window.innerHeight || 720;
    };
    if (typeof window !== "undefined") {
      window.addEventListener("resize", this.onResizeBound, { passive: true });
    }

    this.layer = document.createElement("div");
    this.layer.id = "pvp-damage-layer";
    this.layer.className = "pvp-damage-layer";
    document.body.appendChild(this.layer);

    this.vignette = document.createElement("div");
    this.vignette.id = "pvp-hit-vignette";
    this.vignette.className = "pvp-hit-vignette";
    document.body.appendChild(this.vignette);

    for (let i = 0; i < POPUP_POOL_SIZE; i++) {
      const el = document.createElement("div");
      el.className = "pvp-dmg-pop";
      el.style.display = "block";
      el.style.visibility = "hidden";
      el.style.opacity = "0";
      el.style.pointerEvents = "none";
      el.style.left = "0px";
      el.style.top = "0px";
      el.style.animation = "none";
      el.style.willChange = "transform, opacity";
      this.layer.appendChild(el);
      this.pool.push({ el, anim: null, hideTimer: null });
    }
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

    const vw = this.viewportW;
    const vh = this.viewportH;
    const sx = Math.round(
      Math.max(40, Math.min(vw - 40, (tmpVec.x * 0.5 + 0.5) * vw + (Math.random() - 0.5) * 34))
    );
    const sy = Math.round(
      Math.max(60, Math.min(vh - 80, (-tmpVec.y * 0.5 + 0.5) * vh + (Math.random() - 0.5) * 18))
    );

    const slot = this.pool[this.poolCursor];
    this.poolCursor = (this.poolCursor + 1) % POPUP_POOL_SIZE;
    if (slot.hideTimer !== null) {
      window.clearTimeout(slot.hideTimer);
      slot.hideTimer = null;
    }
    if (slot.anim) {
      slot.anim.cancel();
      slot.anim = null;
    }

    const el = slot.el;
    el.className = `pvp-dmg-pop ${kind}`;
    el.textContent = text;
    el.style.visibility = "visible";

    if (typeof el.animate === "function") {
      slot.anim = el.animate(
        [
          {
            opacity: 0,
            transform: `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -25%) scale(0.65)`,
          },
          {
            opacity: 1,
            transform: `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -58%) scale(1.18)`,
            offset: 0.18,
          },
          {
            opacity: 1,
            transform: `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -92%) scale(1.0)`,
            offset: 0.65,
          },
          {
            opacity: 0,
            transform: `translate3d(${sx}px, ${sy - 32}px, 0) translate(-50%, -120%) scale(0.92)`,
          },
        ],
        {
          duration: POPUP_LIFETIME_MS,
          easing: "cubic-bezier(0.16, 0.88, 0.32, 1)",
          fill: "forwards",
        }
      );
    } else {
      el.style.opacity = "1";
      el.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -65%)`;
    }

    slot.hideTimer = window.setTimeout(() => {
      el.style.visibility = "hidden";
      el.style.opacity = "0";
      slot.hideTimer = null;
    }, POPUP_LIFETIME_MS);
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
    for (const slot of this.pool) {
      if (slot.hideTimer !== null) {
        window.clearTimeout(slot.hideTimer);
        slot.hideTimer = null;
      }
      if (slot.anim) {
        slot.anim.cancel();
        slot.anim = null;
      }
      slot.el.style.visibility = "hidden";
      slot.el.style.opacity = "0";
    }
    this.vignette.classList.remove("active");
  }
}

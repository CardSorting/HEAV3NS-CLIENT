/**
 * Optical Field-of-View & Critically-Damped Spring Zoom Controller (`cameraZoom.ts`).
 *
 * Gesture-first, zero-button cinematographic camera zoom for non-PvP town/village play
 * (mouse wheel, laptop trackpad pinch, mobile two-finger pinch, `+`/`-`/`0`, middle-click reset)
 * coupled with a **strict competitive PvP fairness hard-lock** (`isPvp === true` or non-village
 * arena) guaranteeing zero FOV or camera-distance advantage in PvP.
 *
 * Optical & Dynamic Rig Design:
 * - Perceptually uniform logarithmic magnification (`exp` on both `camDist` and `tan(FOV/2)`):
 *   every wheel notch or pinch millimeter multiplies apparent character size by the same ratio!
 *     * `t = -1.0`: Wide Scenic Vista (`0.58×`, `62°`/`64°` FOV, `15.6m`/`16.8m`, `camY 3.75m`)
 *     * `t =  0.0`: Canonical Default (`1.00×`, `45°`/`48°` FOV, `9.5m`/`10.6m`, `camY 2.60m`)
 *     * `t = +1.0`: Dramatic Close-Up (`2.15×`, `28°`/`30°` FOV, `3.85m`/`4.25m`, `camY 1.48m`)
 * - Critically-damped 2nd-order spring (`ω = 15 rad/s`, `ζ = 1.0`) delivers silky acceleration,
 *   zero overshoot, frame-rate independence, and instant velocity zeroing upon entering PvP.
 */

export interface FieldZoomStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface CameraRigContext {
  compact: boolean;
  isPvp: boolean;
  isBoutique: boolean;
}

export interface EvaluatedCameraRig {
  fovDeg: number;
  camDist: number;
  camY: number;
  lookY: number;
  zoomNormalized: number;
  zoomFactor: number;
  zoomAllowed: boolean;
}

export interface FieldZoomSnapshot {
  targetNormalized: number;
  currentNormalized: number;
  zoomFactor: number;
  fovDeg: number;
  allowed: boolean;
  lockedReason: "pvp" | "boutique" | null;
}

export const FIELD_ZOOM_STORAGE_KEY = "heav3ns_village_zoom_v1";
export const FIELD_ZOOM_MIN = -1;
export const FIELD_ZOOM_MAX = 1;
export const FIELD_ZOOM_STEP = 0.2;

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Exponential (perceptually uniform) interpolation between positive optical scalars. */
function expLerp(a: number, b: number, t: number): number {
  return a * Math.pow(b / a, t);
}

/** Interpolates optical FOV uniformly in `tan(FOV / 2)` (true focal-length zoom linearity). */
function focalLerpDeg(baseDeg: number, targetDeg: number, t: number): number {
  const tan0 = Math.tan(baseDeg * 0.5 * DEG_TO_RAD);
  const tan1 = Math.tan(targetDeg * 0.5 * DEG_TO_RAD);
  const tanCur = expLerp(tan0, tan1, t);
  return 2 * Math.atan(tanCur) * RAD_TO_DEG;
}

/**
 * Maps normalized zoom `t ∈ [-1, +1]` to an intuitive perceptual magnification factor
 * (`0.58×` wide scenic vista .. `1.00×` default .. `2.15×` portrait close-up).
 */
export function normalizedZoomToFactor(t: number): number {
  const n = clamp(t, FIELD_ZOOM_MIN, FIELD_ZOOM_MAX);
  return n >= 0 ? expLerp(1.0, 2.15, n) : expLerp(1.0, 0.58, -n);
}

/**
 * Pure optical camera rig evaluator (Node-testable, zero DOM/Three.js dependencies).
 * Enforces strict PvP competitive parity: whenever `ctx.isPvp` is true, returns EXACT canonical
 * PvP Arena FOV & distance regardless of the user's Village zoom state.
 */
export function evaluateFieldCameraRig(
  currentNormalized: number,
  ctx: CameraRigContext
): EvaluatedCameraRig {
  const baseFov = ctx.compact ? 48 : 45;

  // HARD PvP COMPETITIVE PARITY INVARIANT — ZERO FOV OR DISTANCE ADVANTAGE IN PVP!
  if (ctx.isPvp) {
    return {
      fovDeg: baseFov,
      camDist: ctx.compact ? 12.2 : 11.4,
      camY: ctx.compact ? 2.85 : 2.95,
      lookY: ctx.compact ? 0.95 : 1.25,
      zoomNormalized: 0,
      zoomFactor: 1.0,
      zoomAllowed: false,
    };
  }

  // Boutique Showcase uses its own exact off-center frustum solver (`computeShowcaseCameraFraming`)
  if (ctx.isBoutique) {
    return {
      fovDeg: baseFov,
      camDist: ctx.compact ? 10.6 : 9.5,
      camY: ctx.compact ? 2.55 : 2.6,
      lookY: ctx.compact ? 0.95 : 1.25,
      zoomNormalized: 0,
      zoomFactor: 1.0,
      zoomAllowed: false,
    };
  }

  const t = clamp(currentNormalized, FIELD_ZOOM_MIN, FIELD_ZOOM_MAX);
  const baseDist = ctx.compact ? 10.6 : 9.5;
  const baseCamY = ctx.compact ? 2.55 : 2.6;
  const baseLookY = ctx.compact ? 0.95 : 1.25;

  if (t >= 0) {
    // Zoom IN (t: 0 -> +1): perceptually linear optical dolly + focal length into eye-level portrait
    const closeFov = ctx.compact ? 30 : 28;
    const closeDist = ctx.compact ? 4.25 : 3.85;
    const closeCamY = ctx.compact ? 1.44 : 1.48;
    const closeLookY = ctx.compact ? 1.16 : 1.22;
    // Ease pitch slightly faster as we approach hero eye level
    const pitchT = Math.pow(t, 0.85);
    return {
      fovDeg: focalLerpDeg(baseFov, closeFov, t),
      camDist: expLerp(baseDist, closeDist, t),
      camY: lerp(baseCamY, closeCamY, pitchT),
      lookY: lerp(baseLookY, closeLookY, pitchT),
      zoomNormalized: t,
      zoomFactor: normalizedZoomToFactor(t),
      zoomAllowed: true,
    };
  }

  // Zoom OUT (t: 0 -> -1): wide scenic Ruben Village vista with zero barrel distortion
  const u = -t;
  const wideFov = ctx.compact ? 64 : 62;
  const wideDist = ctx.compact ? 16.8 : 15.6;
  const wideCamY = ctx.compact ? 3.7 : 3.75;
  const wideLookY = ctx.compact ? 0.86 : 1.0;
  return {
    fovDeg: focalLerpDeg(baseFov, wideFov, u),
    camDist: expLerp(baseDist, wideDist, u),
    camY: lerp(baseCamY, wideCamY, u),
    lookY: lerp(baseLookY, wideLookY, u),
    zoomNormalized: t,
    zoomFactor: normalizedZoomToFactor(t),
    zoomAllowed: true,
  };
}

/**
 * Normalizes a browser WheelEvent (`deltaY`, `deltaMode`, `ctrlKey` trackpad pinch) into a
 * bounded perceptual zoom delta.
 * - Scroll UP / Trackpad spread (`deltaY < 0`) zooms IN (`+delta`).
 * - Scroll DOWN / Trackpad pinch (`deltaY > 0`) zooms OUT (`-delta`).
 */
export function wheelDeltaToZoomStep(
  deltaY: number,
  deltaMode = 0,
  isTrackpadPinch = false
): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  const px =
    deltaMode === 1
      ? deltaY * 28
      : deltaMode === 2
        ? deltaY * 260
        : deltaY;
  // Precision trackpads fire small fractional deltas when ctrlKey pinch is active
  const gain = isTrackpadPinch ? 0.011 : 0.00155;
  return clamp(-px * gain, -0.36, 0.36);
}

/**
 * Converts a two-finger touch pinch distance ratio (`nextDist / prevDist`) into a smooth zoom delta.
 * Spreading fingers apart (`ratio > 1`) zooms IN (`+delta`); pinching together (`ratio < 1`) zooms OUT.
 */
export function pinchRatioToZoomStep(prevDist: number, nextDist: number): number {
  if (!Number.isFinite(prevDist) || !Number.isFinite(nextDist) || prevDist < 12 || nextDist < 12) {
    return 0;
  }
  const ratio = nextDist / prevDist;
  if (!Number.isFinite(ratio) || ratio <= 0) return 0;
  return clamp(Math.log(ratio) * 1.5, -0.42, 0.42);
}

/**
 * Analytical critically-damped 2nd-order spring step (`ζ = 1.0`, zero overshoot, unconditionally stable).
 */
export function stepCriticallyDampedSpring(
  current: number,
  velocity: number,
  target: number,
  dt: number,
  omega = 15.0
): { value: number; velocity: number } {
  const safeDt = Math.max(0, Math.min(0.08, Number.isFinite(dt) ? dt : 0.016));
  if (safeDt === 0) return { value: current, velocity };
  const x0 = current - target;
  const v0 = velocity;
  const e = Math.exp(-omega * safeDt);
  const nextX = (x0 + (v0 + omega * x0) * safeDt) * e;
  const nextV = (v0 - (v0 + omega * x0) * omega * safeDt) * e;
  if (Math.abs(nextX) < 0.0004 && Math.abs(nextV) < 0.001) {
    return { value: target, velocity: 0 };
  }
  return { value: target + nextX, velocity: nextV };
}

export class FieldZoomController {
  private targetT = 0;
  private currentT = 0;
  private velocityT = 0;
  private pvpLocked = false;
  private boutiqueLocked = false;
  private readonly storage: FieldZoomStorageLike | null;
  private readonly listeners = new Set<(snap: FieldZoomSnapshot) => void>();
  private lastCompact = false;

  constructor(storage?: FieldZoomStorageLike | null) {
    if (storage !== undefined) {
      this.storage = storage;
    } else if (typeof window !== "undefined" && window.localStorage) {
      this.storage = window.localStorage;
    } else {
      this.storage = null;
    }
    this.restoreSavedZoom();
  }

  private restoreSavedZoom(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(FIELD_ZOOM_STORAGE_KEY);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
          this.targetT = clamp(parsed, FIELD_ZOOM_MIN, FIELD_ZOOM_MAX);
          this.currentT = this.targetT;
          this.velocityT = 0;
        }
      }
    } catch {
      // Ignore restricted storage environments
    }
  }

  private persistZoom(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(FIELD_ZOOM_STORAGE_KEY, this.targetT.toFixed(3));
    } catch {
      // Ignore quota/storage errors
    }
  }

  public onChange(fn: (snap: FieldZoomSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  public isAllowed(): boolean {
    return !this.pvpLocked && !this.boutiqueLocked;
  }

  public setPvpLocked(locked: boolean): void {
    const next = Boolean(locked);
    if (next === this.pvpLocked) return;
    this.pvpLocked = next;
    // Immediately kill residual spring velocity so ZERO zoom motion bleeds into or out of PvP
    this.velocityT = 0;
    if (!next) {
      this.currentT = 0;
    }
    this.emit();
  }

  public setBoutiqueLocked(locked: boolean): void {
    const next = Boolean(locked);
    if (next === this.boutiqueLocked) return;
    this.boutiqueLocked = next;
    this.velocityT = 0;
    this.emit();
  }

  public setTargetNormalized(nextT: number): boolean {
    if (!this.isAllowed()) return false;
    if (!Number.isFinite(nextT)) return false;
    const clamped = clamp(nextT, FIELD_ZOOM_MIN, FIELD_ZOOM_MAX);
    // Gentle magnetic detent at exact canonical 1.00× default when crossing very close to zero
    const snapped = Math.abs(clamped) < 0.032 ? 0 : clamped;
    if (Math.abs(snapped - this.targetT) < 1e-4) return false;
    this.targetT = snapped;
    this.persistZoom();
    this.emit();
    return true;
  }

  public nudgeByDelta(delta: number): boolean {
    if (!this.isAllowed()) return false;
    if (!Number.isFinite(delta) || delta === 0) return false;
    return this.setTargetNormalized(this.targetT + delta);
  }

  public nudgeWheel(deltaY: number, deltaMode = 0, isTrackpadPinch = false): boolean {
    if (!this.isAllowed()) return false;
    return this.nudgeByDelta(wheelDeltaToZoomStep(deltaY, deltaMode, isTrackpadPinch));
  }

  public applyPinch(prevDist: number, nextDist: number): boolean {
    if (!this.isAllowed()) return false;
    return this.nudgeByDelta(pinchRatioToZoomStep(prevDist, nextDist));
  }

  public stepIn(): boolean {
    return this.nudgeByDelta(FIELD_ZOOM_STEP);
  }

  public stepOut(): boolean {
    return this.nudgeByDelta(-FIELD_ZOOM_STEP);
  }

  public reset(): boolean {
    if (!this.isAllowed()) return false;
    if (Math.abs(this.targetT) < 1e-4) return false;
    this.targetT = 0;
    this.persistZoom();
    this.emit();
    return true;
  }

  /**
   * Advances the critically-damped optical zoom spring and evaluates the live 3D camera rig.
   * When `isPvp` is true, guarantees exact canonical PvP framing regardless of `targetT`.
   */
  public tick(dt: number, ctx: CameraRigContext): EvaluatedCameraRig {
    this.lastCompact = ctx.compact;
    const effectivePvp = ctx.isPvp || this.pvpLocked;
    const effectiveBoutique = ctx.isBoutique || this.boutiqueLocked;

    if (effectivePvp || effectiveBoutique) {
      this.velocityT = 0;
    } else {
      const stepped = stepCriticallyDampedSpring(this.currentT, this.velocityT, this.targetT, dt, 15.0);
      this.currentT = stepped.value;
      this.velocityT = stepped.velocity;
    }

    return evaluateFieldCameraRig(this.currentT, {
      compact: ctx.compact,
      isPvp: effectivePvp,
      isBoutique: effectiveBoutique,
    });
  }

  public getSnapshot(): FieldZoomSnapshot {
    const evalRig = evaluateFieldCameraRig(this.targetT, {
      compact: this.lastCompact,
      isPvp: this.pvpLocked,
      isBoutique: this.boutiqueLocked,
    });
    return {
      targetNormalized: this.pvpLocked ? 0 : this.targetT,
      currentNormalized: this.pvpLocked ? 0 : this.currentT,
      zoomFactor: evalRig.zoomFactor,
      fovDeg: evalRig.fovDeg,
      allowed: this.isAllowed(),
      lockedReason: this.pvpLocked ? "pvp" : this.boutiqueLocked ? "boutique" : null,
    };
  }
}

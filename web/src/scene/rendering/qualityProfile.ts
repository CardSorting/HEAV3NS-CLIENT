/**
 * Adaptive Mobile-First Rendering Quality Profiles & WebGL2 Capability Probing (`qualityProfile.ts`).
 *
 * Preserves HEAV3NS's core graphic-novel identity (matte cel shading, KOG BlackEdge outlines,
 * grounded foot contact shadow, and real-time directional character shadow) across EVERY tier,
 * while scaling DPR, shadow-map resolution, anisotropy, and active FX pool caps deterministically
 * from measured browser & GPU capabilities.
 */
import * as THREE from "three";

export type RenderQualityTier = "high" | "balanced" | "mobile-lite";

export interface WebGLDeviceCaps {
  isWebGL2: boolean;
  version: string;
  unmaskedRenderer: string;
  maxTextureSize: number;
  maxAnisotropy: number;
  precision: string;
  hardwareConcurrency: number;
  devicePixelRatio: number;
  viewportWidth: number;
  viewportHeight: number;
  isTouchDevice: boolean;
}

export interface RenderQualityProfile {
  tier: RenderQualityTier;
  dprCap: number;
  effectiveDpr: number;
  shadowMapSize: number;
  shadowType: THREE.ShadowMapType;
  shadowFrustumHalf: number;
  maxAnisotropy: number;
  maxActiveFx: number;
  enableWorldTonalCohesion: boolean;
  enableNpcOutlines: boolean;
  enableWorldBatching: boolean;
}

export function probeWebGLCapabilities(renderer: THREE.WebGLRenderer): WebGLDeviceCaps {
  const gl = renderer.getContext();
  let unmaskedRenderer = "unknown";
  let version = "WebGL";
  let maxTextureSize = 4096;

  try {
    version = String(gl.getParameter(gl.VERSION) ?? "WebGL");
    maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) ?? 4096);
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    if (dbg) {
      unmaskedRenderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? "unknown");
    } else {
      unmaskedRenderer = String(gl.getParameter(gl.RENDERER) ?? "unknown");
    }
  } catch {
    // Graceful fallback under restricted privacy/headless contexts
  }

  const isTouchDevice =
    typeof window !== "undefined" &&
    ("ontouchstart" in window || (navigator.maxTouchPoints ?? 0) > 0);

  return {
    isWebGL2: renderer.capabilities.isWebGL2,
    version,
    unmaskedRenderer,
    maxTextureSize,
    maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
    precision: renderer.capabilities.precision,
    hardwareConcurrency: typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4,
    devicePixelRatio: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
    viewportWidth: typeof window !== "undefined" ? window.innerWidth : 1280,
    viewportHeight: typeof window !== "undefined" ? window.innerHeight : 720,
    isTouchDevice,
  };
}

/**
 * Pure deterministic tier resolver — independently unit-tested across desktop, tablet, and phone profiles.
 * Never strips core HEAV3NS graphic-novel character shading or KOG ink outlines on mobile.
 */
export function resolveRenderQualityProfile(
  caps: WebGLDeviceCaps,
  forcedTier?: RenderQualityTier
): RenderQualityProfile {
  const minDim = Math.min(caps.viewportWidth, caps.viewportHeight);
  const maxDim = Math.max(caps.viewportWidth, caps.viewportHeight);
  const isCompactViewport = maxDim <= 1024 || minDim <= 540;
  const isPhoneViewport = minDim <= 430 && maxDim <= 932;
  const isLowCapGpu =
    caps.maxTextureSize <= 4096 ||
    caps.hardwareConcurrency <= 2 ||
    /swiftshader|llvmpipe|mali-4|adreno \(tm\) 3|adreno \(tm\) 4/i.test(caps.unmaskedRenderer);

  let tier: RenderQualityTier;
  if (forcedTier) {
    tier = forcedTier;
  } else if (isLowCapGpu || (isPhoneViewport && caps.isTouchDevice)) {
    tier = "mobile-lite";
  } else if (isCompactViewport || caps.isTouchDevice) {
    tier = "balanced";
  } else {
    tier = "high";
  }

  if (tier === "mobile-lite") {
    const dprCap = 1.25;
    return {
      tier,
      dprCap,
      effectiveDpr: Math.min(caps.devicePixelRatio, dprCap),
      shadowMapSize: Math.min(512, caps.maxTextureSize),
      shadowType: THREE.PCFShadowMap,
      shadowFrustumHalf: 7.0,
      maxAnisotropy: Math.min(2, Math.max(1, caps.maxAnisotropy)),
      maxActiveFx: 20,
      enableWorldTonalCohesion: true,
      enableNpcOutlines: true,
      enableWorldBatching: true,
    };
  }

  if (tier === "balanced") {
    const dprCap = 1.5;
    return {
      tier,
      dprCap,
      effectiveDpr: Math.min(caps.devicePixelRatio, dprCap),
      shadowMapSize: Math.min(1024, caps.maxTextureSize),
      shadowType: THREE.PCFSoftShadowMap,
      shadowFrustumHalf: 7.5,
      maxAnisotropy: Math.min(4, Math.max(1, caps.maxAnisotropy)),
      maxActiveFx: 32,
      enableWorldTonalCohesion: true,
      enableNpcOutlines: true,
      enableWorldBatching: true,
    };
  }

  const dprCap = 2.0;
  return {
    tier: "high",
    dprCap,
    effectiveDpr: Math.min(caps.devicePixelRatio, dprCap),
    shadowMapSize: Math.min(2048, caps.maxTextureSize),
    shadowType: THREE.PCFSoftShadowMap,
    shadowFrustumHalf: 7.5,
    maxAnisotropy: Math.min(8, Math.max(1, caps.maxAnisotropy)),
    maxActiveFx: 48,
    enableWorldTonalCohesion: true,
    enableNpcOutlines: true,
    enableWorldBatching: true,
  };
}

export interface AdaptiveResolutionSnapshot {
  enabled: boolean;
  dprScale: number;
  scaleIndex: number;
  scaleStepsDown: number;
  scaleStepsUp: number;
}

/**
 * Hysteresis-stabilized dynamic resolution governor (`AdaptiveFrameGovernor`).
 *
 * Monitors rolling 120-frame p95 frame time and smoothly steps `WebGLRenderer` pixel ratio
 * down under sustained crowd/particle GPU load (>24.5ms p95 for 2 consecutive windows) and
 * recovers cleanly once headroom returns (<17.5ms p95 for 4 consecutive windows), preserving
 * a 0.75 physical DPR floor and zero ping-pong oscillation.
 */
export class AdaptiveFrameGovernor {
  public static readonly SCALE_LADDER = [1.0, 0.88, 0.76, 0.66] as const;
  public static readonly MIN_PHYSICAL_DPR = 0.75;
  public static readonly HIGH_P95_MS = 24.5;
  public static readonly LOW_P95_MS = 17.5;
  public static readonly CONSECUTIVE_HIGH_TO_STEP_DOWN = 2;
  public static readonly CONSECUTIVE_LOW_TO_STEP_UP = 4;
  public static readonly MIN_SAMPLES = 60;

  private scaleIndex = 0;
  private highStreak = 0;
  private lowStreak = 0;
  private scaleStepsDown = 0;
  private scaleStepsUp = 0;

  public getScale(): number {
    return AdaptiveFrameGovernor.SCALE_LADDER[this.scaleIndex];
  }

  public computeEffectiveDpr(baseDpr: number, index = this.scaleIndex): number {
    const clampedBase = Math.max(0.5, Number.isFinite(baseDpr) ? baseDpr : 1);
    const scale = AdaptiveFrameGovernor.SCALE_LADDER[index] ?? 1.0;
    const target = Math.min(
      clampedBase,
      Math.max(AdaptiveFrameGovernor.MIN_PHYSICAL_DPR, clampedBase * scale)
    );
    return Number(target.toFixed(3));
  }

  public reset(): void {
    this.scaleIndex = 0;
    this.highStreak = 0;
    this.lowStreak = 0;
  }

  public evaluate(
    p95Ms: number,
    sampleCount: number,
    baseDpr: number
  ): { changed: boolean; effectiveDpr: number; dprScale: number } {
    const prevDpr = this.computeEffectiveDpr(baseDpr, this.scaleIndex);
    if (!Number.isFinite(p95Ms) || p95Ms <= 0 || sampleCount < AdaptiveFrameGovernor.MIN_SAMPLES) {
      return { changed: false, effectiveDpr: prevDpr, dprScale: this.getScale() };
    }

    if (p95Ms > AdaptiveFrameGovernor.HIGH_P95_MS) {
      this.lowStreak = 0;
      this.highStreak += 1;
      if (
        this.highStreak >= AdaptiveFrameGovernor.CONSECUTIVE_HIGH_TO_STEP_DOWN &&
        this.scaleIndex < AdaptiveFrameGovernor.SCALE_LADDER.length - 1
      ) {
        const nextDpr = this.computeEffectiveDpr(baseDpr, this.scaleIndex + 1);
        this.highStreak = 0;
        if (nextDpr < prevDpr - 1e-4) {
          this.scaleIndex += 1;
          this.scaleStepsDown += 1;
          return { changed: true, effectiveDpr: nextDpr, dprScale: this.getScale() };
        }
      }
      return { changed: false, effectiveDpr: prevDpr, dprScale: this.getScale() };
    }

    if (p95Ms < AdaptiveFrameGovernor.LOW_P95_MS) {
      this.highStreak = 0;
      this.lowStreak += 1;
      if (
        this.lowStreak >= AdaptiveFrameGovernor.CONSECUTIVE_LOW_TO_STEP_UP &&
        this.scaleIndex > 0
      ) {
        this.scaleIndex -= 1;
        this.lowStreak = 0;
        this.scaleStepsUp += 1;
        return {
          changed: true,
          effectiveDpr: this.computeEffectiveDpr(baseDpr, this.scaleIndex),
          dprScale: this.getScale(),
        };
      }
      return { changed: false, effectiveDpr: prevDpr, dprScale: this.getScale() };
    }

    // Deadband between LOW_P95_MS and HIGH_P95_MS: hold steady with zero oscillation
    this.highStreak = 0;
    this.lowStreak = 0;
    return { changed: false, effectiveDpr: prevDpr, dprScale: this.getScale() };
  }

  public getSnapshot(enabled = true): AdaptiveResolutionSnapshot {
    return {
      enabled,
      dprScale: this.getScale(),
      scaleIndex: this.scaleIndex,
      scaleStepsDown: this.scaleStepsDown,
      scaleStepsUp: this.scaleStepsUp,
    };
  }
}

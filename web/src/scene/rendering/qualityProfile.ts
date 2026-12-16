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

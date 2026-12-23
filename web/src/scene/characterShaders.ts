/**
 * Authentic Matte Anime Cel Shader & KOG `VertSkinningBlackEdge` Outline System (`characterShaders.ts`).
 *
 * Grounded directly in KOG's original `XRenderer.fx` (`VertSkinningCartoon`, `VertSkinningBlackEdge`)
 * and `CartoonNormal.bmp` (`RGB(211,201,198)` shadow / `RGB(253,249,245)` lit, zero plastic specular),
 * elevated with strict energy-conserving modern anime depth:
 *   - Pure matte diffuse cel shading on face, skin, and cloth (0.0 Blinn-Phong plastic specular!)
 *   - 3-tier sculpted cel value hierarchy (deep fold crevice -> cool hue-shifted cel shadow -> clean lit tone)
 *   - Strictly energy-conserving lighting (lit multiplier <= 1.0, zero chalky ACES washout)
 *   - World-space foot-grounded height micro-AO (`uPlayerFootY`) consistent across all 160+ dynamic gear GLBs
 *   - Subtle flat cel-stepped albedo-tinted hair sheen & crisp brushed-steel weapon glint only (no blurry gloss)
 *   - Razor-thin matte silhouette separation (reactive to Awakening & Armageddon Blade energy states)
 *   - Safe-normalized, distance-compensated, albedo-harmonized KOG inverted-hull ink outlines
 *   - Alpha-aware `MeshDepthMaterial` for real-time WebGL2 directional shadow casting & full disposal safety
 */
import * as THREE from "three";
import { applyAnimeFaceNormalTransfer, ensureWeldedSmoothNormals } from "./animeFaceRig.ts";

export type CharacterShaderRole = "face" | "hair" | "body" | "weapon" | "accessory";

export interface CharacterShaderPreset {
  /** Linear-space primary shadow floor (never washed out; calibrated to sRGB^2.2). */
  shadowFloor: number;
  /** Linear-space cool/warm shadow tint multiplied into shaded regions. */
  shadowTint: [number, number, number];
  /** Additional deep-crevice shadow multiplier for back-facing folds (`rawNdl < -0.35`). */
  deepShadowBoost: number;
  /** Half-Lambert cel boundary threshold (0..1). */
  celThreshold: number;
  /** Tightness of the cel step edge (lower = crisper 2D anime cel transition). */
  celSoftness: number;
  /** Subtle warm terminator subsurface scatter strictly modulated by albedo. */
  subsurfaceStrength: number;
  /** Crisp flat-cel highlight exponent (0 specular on matte face/body!). */
  specPower: number;
  /** Hard cel cutoff for stylized hair band / weapon steel glint. */
  specThreshold: number;
  /** Strictly bounded highlight intensity (0.0 on face & body so clothes/skin stay 100% matte). */
  specStrength: number;
  /** Tightness of Fresnel silhouette edge (high exponent = razor-thin rim, never rubber sheen). */
  rimPower: number;
  /** Base silhouette rim strength in normal gameplay (boosted cleanly during Awakening/Armageddon). */
  rimStrength: number;
  /** Base world-space KOG BlackEdge outline thickness in meters. */
  outlineWidth: number;
}

/**
 * Calibrated in LINEAR color space (`sRGB^2.2`) to match Ruben Village's PBR (`1/PI`) daylight
 * exposure — eliminating self-lit/glossy washout while carving deep, flat 2D anime cel planes:
 *   - `face` and `body` have `specStrength === 0` (100% pure matte anime illustration finish).
 *   - `hair`, `weapon`, and `accessory` use tightly stepped, ultra-subtle flat cel accents only.
 *   - KOG BlackEdge outline widths are screen-space calibrated to ~0.8px (face) – 1.45px (body/weapon)
 *     at the 9.5m gameplay camera (`0.01093 m/px` at 720p, FOV 45°).
 */
export const CHARACTER_SHADER_PRESETS: Record<CharacterShaderRole, CharacterShaderPreset> = {
  face: {
    shadowFloor: 0.54, // ~0.76 sRGB — luminous, warm, flattering modern anime portrait shading
    shadowTint: [0.84, 0.62, 0.62], // warm coral-peach anime skin shadow (eliminates muddy gray pallor)
    deepShadowBoost: 0.04,
    celThreshold: 0.36,
    celSoftness: 0.14,
    subsurfaceStrength: 0.11,
    specPower: 64,
    specThreshold: 0.99,
    specStrength: 0.0, // 100% pure matte — ZERO plastic shine on face/skin
    rimPower: 6.0,
    rimStrength: 0.0, // ZERO normal-state rim on face
    outlineWidth: 0.0072, // ~0.66px delicate warm-sepia anime facial contour
  },
  hair: {
    shadowFloor: 0.34, // ~0.62 sRGB — clean vibrant hair lock separation
    shadowTint: [0.46, 0.38, 0.54], // cool-plum anime shadow preserves saturation
    deepShadowBoost: 0.14,
    celThreshold: 0.46,
    celSoftness: 0.05,
    subsurfaceStrength: 0.06,
    specPower: 64,
    specThreshold: 0.78,
    specStrength: 0.045, // ultra-subtle flat matte cel hair band (strictly albedo-tinted)
    rimPower: 5.8,
    rimStrength: 0.03,
    outlineWidth: 0.0118, // ~1.08px refined anime hair linework
  },
  body: {
    shadowFloor: 0.32, // ~0.60 sRGB — refined matte fabric & skin depth
    shadowTint: [0.44, 0.44, 0.58], // cool indigo-slate anime shadow
    deepShadowBoost: 0.16,
    celThreshold: 0.47,
    celSoftness: 0.048,
    subsurfaceStrength: 0.05,
    specPower: 64,
    specThreshold: 0.99,
    specStrength: 0.0, // 100% pure matte — ZERO gloss on clothes, tunics, pants, boots, gloves
    rimPower: 6.0,
    rimStrength: 0.025,
    outlineWidth: 0.0124, // ~1.14px refined studio anime linework
  },
  weapon: {
    shadowFloor: 0.28, // ~0.56 sRGB — punchy blade plane contrast
    shadowTint: [0.38, 0.44, 0.58], // cool steel shadow
    deepShadowBoost: 0.18,
    celThreshold: 0.47,
    celSoftness: 0.038,
    subsurfaceStrength: 0.0,
    specPower: 84,
    specThreshold: 0.76,
    specStrength: 0.12, // crisp hard-edged flat 2D anime steel glint (zero plastic gloss)
    rimPower: 5.4,
    rimStrength: 0.05,
    outlineWidth: 0.0138, // ~1.26px crisp weapon silhouette ink
  },
  accessory: {
    shadowFloor: 0.33,
    shadowTint: [0.44, 0.45, 0.58],
    deepShadowBoost: 0.14,
    celThreshold: 0.47,
    celSoftness: 0.05,
    subsurfaceStrength: 0.05,
    specPower: 72,
    specThreshold: 0.80,
    specStrength: 0.05, // ultra-subtle flat matte-satin accent on wings/crowns
    rimPower: 5.6,
    rimStrength: 0.04,
    outlineWidth: 0.0108, // ~0.99px crisp accessory ink
  },
};

export function getCharacterShaderRole(
  meshName = "",
  slotHint = ""
): CharacterShaderRole {
  const combined = `${meshName} ${slotHint}`.toLowerCase();
  if (combined.includes("face")) return "face";
  if (combined.includes("hair")) return "hair";
  if (combined.includes("accessory_")) return "accessory";
  if (combined.includes("weapon") || combined.includes("sword") || combined.includes("blade")) {
    return "weapon";
  }
  if (
    combined.includes("acc") ||
    combined.includes("wing") ||
    combined.includes("horn") ||
    combined.includes("ring") ||
    combined.includes("back") ||
    combined.includes("crown") ||
    combined.includes("halo")
  ) {
    return "accessory";
  }
  return "body";
}

export interface ElswordShaderGlobals {
  uSunDir: { value: THREE.Vector3 };
  uRimColor: { value: THREE.Color };
  uRimBoost: { value: number };
  uOutlineColor: { value: THREE.Color };
  uPlayerFootY: { value: number };
  uTime: { value: number };
}

/**
 * 3/4 upper-side-front key light (`0.58, 0.70, 0.42` normalized):
 * Carves clean, unmistakable anime cel shadow planes across the character while matching
 * the real-time directional sun shadow cast onto Ruben Village's bridge.
 */
export const DEFAULT_SUN_DIR: readonly [number, number, number] = [0.58, 0.70, 0.42];

export function createShaderGlobals(): ElswordShaderGlobals {
  const sunDir = new THREE.Vector3(...DEFAULT_SUN_DIR).normalize();
  return {
    uSunDir: { value: sunDir },
    uRimColor: { value: new THREE.Color(0xdbeeff) },
    uRimBoost: { value: 1.0 },
    uOutlineColor: { value: new THREE.Color(0x1b1524) },
    uPlayerFootY: { value: 0.68 },
    uTime: { value: 0 },
  };
}

let cachedWhiteTex: THREE.DataTexture | null = null;
export function getWhiteFallbackTexture(): THREE.DataTexture {
  if (!cachedWhiteTex) {
    const data = new Uint8Array([255, 255, 255, 255]);
    cachedWhiteTex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    cachedWhiteTex.colorSpace = THREE.SRGBColorSpace;
    cachedWhiteTex.needsUpdate = true;
  }
  return cachedWhiteTex;
}

const CHARACTER_VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>

attribute float aFaceFront;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vMirrorSign;
varying float vFaceFront;

vec3 safeNormalize(vec3 v) {
  return v * inversesqrt(max(dot(v, v), 1e-8));
}

mat3 cofactor3(mat3 m) {
  return mat3(
    cross(m[1], m[2]),
    cross(m[2], m[0]),
    cross(m[0], m[1])
  );
}

void main() {
  vUv = uv;
  vFaceFront = aFaceFront;
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>

  vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
  vWorldPos = worldPosition.xyz;
  mat3 m3 = mat3(modelMatrix);
  float detSign = determinant(m3) < 0.0 ? -1.0 : 1.0;
  vMirrorSign = detSign;
  vWorldNormal = safeNormalize(cofactor3(m3) * objectNormal * detSign);

  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const CHARACTER_FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>

uniform sampler2D uMap;
uniform vec3 uBaseColor;
uniform float uAlphaTest;
uniform vec3 uSunDir;
uniform vec3 uRimColor;
uniform float uRimBoost;
uniform float uPlayerFootY;
uniform float uTime;

uniform float uShadowFloor;
uniform vec3 uShadowTint;
uniform float uDeepShadowBoost;
uniform float uCelThreshold;
uniform float uCelSoftness;
uniform float uSubsurfaceStrength;
uniform float uSpecPower;
uniform float uSpecThreshold;
uniform float uSpecStrength;
uniform float uRimPower;
uniform float uRimStrength;
uniform float uEnableHeightAo;
uniform float uIsFace;
uniform vec4 uFaceEyeBounds;
uniform float uOpacity;
uniform float uDissolveGlow;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vMirrorSign;
varying float vFaceFront;

vec3 safeNormalize(vec3 v) {
  return v * inversesqrt(max(dot(v, v), 1e-8));
}

void main() {
  vec4 texel = texture2D(uMap, vUv);
  if (texel.a < uAlphaTest) discard;

  vec3 albedo = texel.rgb * uBaseColor;
  vec3 N = safeNormalize(vWorldNormal);
  bool isFront = vMirrorSign > 0.0 ? gl_FrontFacing : !gl_FrontFacing;
  if (!isFront) N = -N;
  vec3 L = safeNormalize(uSunDir);
  vec3 V = safeNormalize(cameraPosition - vWorldPos);

  // 1. Matte 3-tier anime cel value hierarchy photometrically matched to Ruben Village PBR (1/PI) daylight!
  float rawNdl = dot(N, L);
  float halfNdl = rawNdl * 0.5 + 0.5;
  float celPrimary = smoothstep(uCelThreshold - uCelSoftness, uCelThreshold + uCelSoftness, halfNdl);
  float deepShadowMask = smoothstep(-0.14, -0.52, rawNdl);

  // Hue-shifted shadow preserves rich anime saturation instead of turning muddy gray
  vec3 baseShadow = mix(vec3(uShadowFloor), uShadowTint * (uShadowFloor + 0.18), 0.80);
  vec3 deepShadow = baseShadow * (1.0 - uDeepShadowBoost);
  vec3 shadowColor = mix(baseShadow, deepShadow, deepShadowMask);

  // Photometrically matched warm golden-peach portrait lit tone on anime Face (healthy warm skin, bright clear eyes!)
  vec3 litColor = mix(vec3(0.775, 0.760, 0.740), vec3(0.848, 0.816, 0.796), uIsFace);
  vec3 celLight = mix(shadowColor, litColor, celPrimary);

  // Subtle live view-dependent jewel shimmer strictly inside front-facing anime eye ovals (0.0 gloss on skin!)
  vec3 eyeLifeGlow = vec3(0.0);
  if (uIsFace > 0.5 && vFaceFront > 0.25 && uFaceEyeBounds.w > 0.01) {
    vec2 fUv = fract(vUv);
    float dL = length((fUv - vec2(uFaceEyeBounds.x, uFaceEyeBounds.z)) / vec2(uFaceEyeBounds.w * 0.72, uFaceEyeBounds.w * 0.62));
    float dR = length((fUv - vec2(uFaceEyeBounds.y, uFaceEyeBounds.z)) / vec2(uFaceEyeBounds.w * 0.72, uFaceEyeBounds.w * 0.62));
    float eyeMask = (1.0 - smoothstep(0.62, 1.0, min(dL, dR))) * smoothstep(0.25, 0.65, vFaceFront);
    celLight = mix(celLight, max(celLight, vec3(0.84, 0.825, 0.815)), eyeMask * 0.55);
    float irisParallax = clamp(dot(N, V), 0.0, 1.0);
    float lowerBand = smoothstep(uFaceEyeBounds.z - 0.02, uFaceEyeBounds.z + uFaceEyeBounds.w * 0.55, fUv.y);
    float eyeMean = dot(albedo, vec3(0.333));
    float jewelMask = eyeMask * lowerBand * (1.0 - smoothstep(0.55, 0.85, eyeMean)) * smoothstep(0.05, 0.18, eyeMean);
    eyeLifeGlow = (albedo * 0.42 + vec3(0.05, 0.045, 0.04)) * jewelMask * (0.35 + 0.65 * pow(irisParallax, 2.0)) * 0.36;
  }

  // Anti-crush graphic-novel dark-costume detail lift
  float albedoLuma = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
  float darkCrushMask = (1.0 - smoothstep(0.015, 0.11, albedoLuma)) * (1.0 - celPrimary * 0.65);
  vec3 darkDetailLift = vec3(0.016, 0.015, 0.024) * darkCrushMask;

  // 2. Subtle warm terminator subsurface band strictly proportional to albedo
  float termBand = exp(-pow((halfNdl - uCelThreshold) * 12.0, 2.0));
  vec3 sss = vec3(0.20, 0.07, 0.03) * termBand * uSubsurfaceStrength * albedo;

  // 3. Subtle energy-conserving hemisphere sky/ground shaping + world-space foot grounding AO
  float hemiT = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 hemiShade = mix(vec3(0.89, 0.88, 0.92), vec3(1.00, 1.00, 1.00), hemiT);
  float relHeightM = max(0.0, vWorldPos.y - uPlayerFootY);
  float heightAo = mix(1.0, mix(0.84, 1.0, smoothstep(0.0, 0.65, relHeightM)), uEnableHeightAo);

  // 4. Flat cel-stepped accent highlight ONLY on hair/weapon/accessory (0.0 on face & matte body!)
  vec3 specular = vec3(0.0);
  if (uSpecStrength > 0.001) {
    vec3 H = safeNormalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    float specRaw = pow(ndh, uSpecPower);
    float specStep = smoothstep(uSpecThreshold, uSpecThreshold + 0.035, specRaw);
    vec3 specTint = mix(albedo * 1.12 + vec3(0.06), vec3(0.82, 0.81, 0.78), 0.25);
    specular = specTint * specStep * uSpecStrength * celPrimary;
  }

  // 5. Razor-thin silhouette separation (near-zero matte edge in normal mode; reactive in Awakening!)
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - ndv, uRimPower);
  float sharpEdge = smoothstep(0.38, 0.76, fresnel);
  float isBoosted = step(1.15, uRimBoost);
  float rimGate = mix(
    smoothstep(0.18, 0.68, rawNdl) * (0.35 + 0.65 * hemiT),
    0.58 + 0.42 * hemiT,
    isBoosted
  );
  float awakePulse = isBoosted > 0.5 ? (0.90 + 0.10 * sin(uTime * 8.0)) : 1.0;
  float effectiveRimStrength = mix(uRimStrength, max(uRimStrength, 0.032), isBoosted);
  vec3 effectiveRimColor = mix(mix(albedo * 0.72 + vec3(0.22), uRimColor, 0.35), uRimColor, isBoosted);
  vec3 rim = effectiveRimColor * sharpEdge * rimGate * effectiveRimStrength * uRimBoost * awakePulse;

  vec3 finalColor = albedo * celLight * hemiShade * heightAo + darkDetailLift + sss + eyeLifeGlow + specular + rim;
  if (uDissolveGlow > 0.001) {
    finalColor = mix(finalColor, finalColor * 0.42 + vec3(0.58, 0.88, 1.0), uDissolveGlow * 0.72);
  }

  gl_FragColor = vec4(finalColor, texel.a * uOpacity);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const OUTLINE_VERT = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
#include <fog_pars_vertex>

attribute vec3 aSmoothNormal;
uniform float uOutlineWidth;
varying vec2 vUv;

vec3 safeNormalize(vec3 v) {
  return v * inversesqrt(max(dot(v, v), 1e-8));
}

mat3 cofactor3(mat3 m) {
  return mat3(
    cross(m[1], m[2]),
    cross(m[2], m[0]),
    cross(m[0], m[1])
  );
}

void main() {
  vUv = uv;
  // Extrude along position-welded smooth normals so jawlines, chins & limbs NEVER crack open at UV seams!
  vec3 objectNormal = dot(aSmoothNormal, aSmoothNormal) > 0.01 ? aSmoothNormal : vec3(normal);
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>

  vec4 worldPosition = modelMatrix * vec4(transformed, 1.0);
  mat3 m3 = mat3(modelMatrix);
  float detSign = determinant(m3) < 0.0 ? -1.0 : 1.0;
  vec3 worldNormal = safeNormalize(cofactor3(m3) * objectNormal * detSign);
  vec3 toCam = cameraPosition - worldPosition.xyz;
  float camDist = length(toCam);
  vec3 viewDir = safeNormalize(toCam);

  // Distance-compensated KOG BlackEdge width calibrated to 1.0x at standard 9.5m gameplay camera
  float adaptiveWidth = uOutlineWidth * clamp(camDist / 9.5, 0.58, 1.28);
  worldPosition.xyz += worldNormal * adaptiveWidth - viewDir * (adaptiveWidth * 0.35);

  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const OUTLINE_FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>

uniform sampler2D uMap;
uniform float uAlphaTest;
uniform vec3 uOutlineColor;
uniform float uIsFaceOutline;
uniform float uOpacity;

varying vec2 vUv;

void main() {
  vec4 texel = texture2D(uMap, vUv);
  if (texel.a < uAlphaTest) discard;
  // Refined studio anime ink: warm sepia-chestnut contour on Face; rich albedo-harmonized ink on Body/Hair
  vec3 bodyInk = mix(uOutlineColor, texel.rgb * 0.28, 0.44);
  vec3 faceInk = mix(uOutlineColor * 0.8 + vec3(0.08, 0.03, 0.02), texel.rgb * 0.44 + vec3(0.05, 0.015, 0.01), 0.68);
  vec3 ink = mix(bodyInk, faceInk, uIsFaceOutline);
  gl_FragColor = vec4(ink, uOpacity);
  #include <fog_fragment>
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function createSingleToonMaterial(
  srcMat: THREE.Material,
  role: CharacterShaderRole,
  globals: ElswordShaderGlobals,
  maxAnisotropy: number,
  enableHeightAo: boolean,
  isMirroredWorld = false
): {
  toonMat: THREE.ShaderMaterial;
  outlineMat: THREE.ShaderMaterial | null;
  depthMat: THREE.MeshDepthMaterial | null;
} {
  const std = srcMat as THREE.MeshStandardMaterial;
  const map = std.map ?? getWhiteFallbackTexture();
  if (std.map) {
    // Explicitly guarantee RepeatWrapping so all 569+ KOG meshes with UVs outside [0,1] wrap cleanly!
    std.map.wrapS = THREE.RepeatWrapping;
    std.map.wrapT = THREE.RepeatWrapping;
    std.map.anisotropy = Math.min(8, maxAnisotropy);
    std.map.needsUpdate = true;
  }
  const baseColor = std.color ? std.color.clone() : new THREE.Color(0xffffff);
  const isTranslucentBlend = Boolean(std.transparent) && !(std.alphaTest > 0);
  const alphaTest = isTranslucentBlend ? 0.02 : std.alphaTest > 0 ? std.alphaTest : 0.25;
  const preset = CHARACTER_SHADER_PRESETS[role];

  const toonUniforms: Record<string, THREE.IUniform> = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    uMap: { value: map },
    uBaseColor: { value: baseColor },
    uAlphaTest: { value: alphaTest },
    // Direct shared uniform references for O(1) frame updates across character + all mounted gear
    uSunDir: globals.uSunDir,
    uRimColor: globals.uRimColor,
    uRimBoost: globals.uRimBoost,
    uPlayerFootY: globals.uPlayerFootY,
    uTime: globals.uTime,
    uShadowFloor: { value: preset.shadowFloor },
    uShadowTint: { value: new THREE.Color(...preset.shadowTint) },
    uDeepShadowBoost: { value: preset.deepShadowBoost },
    uCelThreshold: { value: preset.celThreshold },
    uCelSoftness: { value: preset.celSoftness },
    uSubsurfaceStrength: { value: preset.subsurfaceStrength },
    uSpecPower: { value: preset.specPower },
    uSpecThreshold: { value: preset.specThreshold },
    uSpecStrength: { value: preset.specStrength },
    uRimPower: { value: preset.rimPower },
    uRimStrength: { value: preset.rimStrength },
    uEnableHeightAo: { value: enableHeightAo ? 1.0 : 0.0 },
    uIsFace: { value: role === "face" ? 1.0 : 0.0 },
    uFaceEyeBounds: { value: new THREE.Vector4(0.30, 0.70, 0.56, 0.12) },
    uOpacity: { value: 1.0 },
    uDissolveGlow: { value: 0.0 },
  };

  const toonMat = new THREE.ShaderMaterial({
    name: `${srcMat.name || role}_ElswordMatteCel`,
    vertexShader: CHARACTER_VERT,
    fragmentShader: CHARACTER_FRAG,
    side: std.side ?? THREE.FrontSide,
    transparent: Boolean(std.transparent),
    depthWrite: !isTranslucentBlend,
    fog: true,
    uniforms: toonUniforms,
  });
  // Deterministic program cache key eliminates redundant WebGL shader recompilations on gear equip!
  toonMat.customProgramCacheKey = () => "heav3ns_matte_cel_v5";
  toonMat.userData.elswordToonRole = role;
  toonMat.userData.ownsTexture = Boolean(std.map);

  // Skip inverted-hull ink outlines and solid shadow casting on purely translucent energy/glass parts
  if (isTranslucentBlend) {
    return { toonMat, outlineMat: null, depthMat: null };
  }

  const outlineUniforms: Record<string, THREE.IUniform> = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    uMap: { value: map },
    uAlphaTest: { value: alphaTest },
    uOutlineWidth: { value: preset.outlineWidth },
    uOutlineColor: globals.uOutlineColor,
    uIsFaceOutline: { value: role === "face" ? 1.0 : 0.0 },
    uOpacity: { value: 1.0 },
  };

  const outlineMat = new THREE.ShaderMaterial({
    name: `${srcMat.name || role}_ElswordOutline`,
    vertexShader: OUTLINE_VERT,
    fragmentShader: OUTLINE_FRAG,
    // Mirrored frames (negative determinant) invert WebGL winding; flip outline culling so it stays behind!
    side: isMirroredWorld ? THREE.FrontSide : THREE.BackSide,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 1.5,
    fog: true,
    uniforms: outlineUniforms,
  });
  outlineMat.customProgramCacheKey = () => "heav3ns_black_edge_v5";

  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: std.map ?? null,
    alphaTest,
  });

  return { toonMat, outlineMat, depthMat };
}

export interface ApplyCharacterShaderOptions {
  enableOutline?: boolean;
  castShadow?: boolean;
}

/**
 * Upgrades a character, NPC, or dynamic gear `THREE.Mesh` / `THREE.SkinnedMesh` to the matte
 * Elsword Cel shader, enables real-time directional shadow casting, and attaches a
 * matching KOG `VertSkinningBlackEdge` inverted-hull outline sibling (skipped automatically
 * for purely translucent energy meshes).
 */
export function applyElswordCharacterShader(
  mesh: THREE.Mesh | THREE.SkinnedMesh,
  globals: ElswordShaderGlobals,
  slotHint = "",
  maxAnisotropy = 4,
  options?: ApplyCharacterShaderOptions
): THREE.Mesh | THREE.SkinnedMesh | null {
  if (mesh.userData.isElswordOutline || mesh.userData.elswordShaded) return null;

  const enableOutline = options?.enableOutline ?? true;
  const allowCastShadow = options?.castShadow ?? true;
  const role = getCharacterShaderRole(mesh.name, slotHint);
  const enableHeightAo = (role === "body" || role === "accessory") && Boolean((mesh as THREE.SkinnedMesh).isSkinnedMesh);

  if (!mesh.geometry.attributes.normal) {
    mesh.geometry.computeVertexNormals();
  }
  // Pre-weld smooth normals across UV seams (crack-free jawline/limb outlines!) & apply
  // Ellipsoidal Anime Face Normal Transfer on Face meshes (Guilty Gear / Genshin portrait shading!)
  if (role === "face") {
    applyAnimeFaceNormalTransfer(mesh);
  } else {
    ensureWeldedSmoothNormals(mesh.geometry);
  }

  let outlineMatResult: THREE.Material | THREE.Material[] | null = null;
  let castsRealShadow = false;

  mesh.updateWorldMatrix(true, false);
  const isMirroredWorld = mesh.matrixWorld.determinant() < -1e-6;

  if (Array.isArray(mesh.material)) {
    const newMats: THREE.ShaderMaterial[] = [];
    const outMats: THREE.ShaderMaterial[] = [];
    let firstDepth: THREE.MeshDepthMaterial | null = null;
    for (const m of mesh.material) {
      const built = createSingleToonMaterial(m, role, globals, maxAnisotropy, enableHeightAo, isMirroredWorld);
      newMats.push(built.toonMat);
      if (built.outlineMat) outMats.push(built.outlineMat);
      if (!firstDepth && built.depthMat) firstDepth = built.depthMat;
    }
    mesh.material = newMats;
    if (outMats.length === newMats.length) {
      outlineMatResult = outMats;
    }
    if (firstDepth && allowCastShadow) {
      mesh.customDepthMaterial = firstDepth;
      castsRealShadow = true;
    }
  } else if (mesh.material) {
    const built = createSingleToonMaterial(mesh.material, role, globals, maxAnisotropy, enableHeightAo, isMirroredWorld);
    mesh.material = built.toonMat;
    outlineMatResult = built.outlineMat;
    if (built.depthMat && allowCastShadow) {
      mesh.customDepthMaterial = built.depthMat;
      castsRealShadow = true;
    }
  } else {
    return null;
  }

  mesh.castShadow = castsRealShadow;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.userData.elswordShaded = true;
  mesh.userData.elswordRole = role;

  if (!enableOutline || !outlineMatResult) {
    return null;
  }

  let outlineMesh: THREE.Mesh | THREE.SkinnedMesh;
  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
    const sm = mesh as THREE.SkinnedMesh;
    const outSm = new THREE.SkinnedMesh(sm.geometry, outlineMatResult);
    outSm.bind(sm.skeleton, sm.bindMatrix);
    outlineMesh = outSm;
  } else {
    outlineMesh = new THREE.Mesh(mesh.geometry, outlineMatResult);
  }
  outlineMesh.name = `${mesh.name || "Part"}_Outline`;
  outlineMesh.castShadow = false;
  outlineMesh.receiveShadow = false;
  outlineMesh.frustumCulled = false;
  outlineMesh.renderOrder = -1;
  outlineMesh.userData.isElswordOutline = true;

  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
    mesh.parent?.add(outlineMesh);
    outlineMesh.position.copy(mesh.position);
    outlineMesh.quaternion.copy(mesh.quaternion);
    outlineMesh.scale.copy(mesh.scale);
    outlineMesh.userData.linkedTarget = mesh;
  } else {
    mesh.add(outlineMesh);
  }
  mesh.userData.outlineMesh = outlineMesh;
  return outlineMesh;
}

/** Synchronizes visibility of sibling skinned outline meshes (including multi-primitive child meshes) whenever base parts toggle. */
export function syncLinkedOutlineVisibility(part: THREE.Object3D): void {
  part.traverse((child) => {
    const out = child.userData?.outlineMesh as THREE.Object3D | undefined;
    if (out) {
      out.visible = part.visible;
    }
  });
}

/** Safely disposes a shaded mesh, its customDepthMaterial, and owned textures (preserving shared fallback). */
export function disposeShadedObjectTree(obj: THREE.Object3D): void {
  obj.removeFromParent();
  const disposedTextures = new Set<THREE.Texture>();
  const fallbackTex = cachedWhiteTex;

  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.customDepthMaterial) {
      mesh.customDepthMaterial.dispose();
      mesh.customDepthMaterial = undefined;
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of mats) {
      const sm = m as THREE.ShaderMaterial;
      if (sm.uniforms?.uMap?.value && sm.userData?.ownsTexture) {
        const tex = sm.uniforms.uMap.value as THREE.Texture;
        if (tex !== fallbackTex && !disposedTextures.has(tex)) {
          disposedTextures.add(tex);
          tex.dispose();
        }
      }
      m.dispose();
    }
  });
}

/** Creates a crisp soft radial grounded contact-shadow disc beneath Elsword's feet. */
export function createContactShadowMesh(): THREE.Mesh {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, "rgba(12, 15, 28, 0.54)");
    grad.addColorStop(0.55, "rgba(12, 15, 28, 0.25)");
    grad.addColorStop(1.0, "rgba(12, 15, 28, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(1.5, 1.12);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const disc = new THREE.Mesh(geo, mat);
  disc.name = "Elsword_ContactShadow";
  disc.renderOrder = 1;
  return disc;
}

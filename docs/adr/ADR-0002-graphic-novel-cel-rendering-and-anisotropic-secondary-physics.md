<!-- [LAYER: UI] -->
# ADR-0002: EC-ART-01 Graphic-Novel Matte Cel Rendering, `AnimeFaceRig` & Shape-Consistent Anisotropic Secondary Physics v3

- **Status**: Accepted
- **Date**: 2026-12-18
- **Deciders**: HEAV3NS-CLIENT Engineering
- **Related work**: [`KB-03`](../knowledgebase/03-rendering-physics-and-character-pipeline.md) · [`PM-001`](../post-mortems/PM-001-kom-idle-stubs-and-mesh-winding-alpha-defects.md)

## Status

Accepted and implemented across commits `92eca86`, `6611047`, `dd39b37`, and `bae665b`.

## Context

Default Three.js PBR materials (`MeshStandardMaterial`) produce plastic specular sheen, harsh nose/cheek self-shadowing on low-poly anime heads, shimmering shadows during 2.5D rail movement, and shader compilation stutters when swapping costume pieces. Additionally, legacy KOG secondary-motion bones exhibited raw `38 deg` animation jitter, framerate-dependent spring divergence, and cross-axis shear when naive Euler offsets were applied without respecting `inverseBindMatrices`.

## Decision

1. **EC-ART-01 Matte Anime Cel Shader & KOG `BlackEdge` Outlines (`characterShaders.ts`, `rendering/`):**
   - Replace plastic PBR character shading with photometrically calibrated matte cel presets (`face`, `hair`, `body`, `weapon`, `accessory`) and inverted-hull `BlackEdge` outlines.
   - Share deterministic `customProgramCacheKey` across gear meshes to prevent WebGL program churn.
   - Lock shadow camera targets to integer light-space texel coordinates (`snapShadowTargetToTexelGrid`), batch static environment geometry, filter `mesh_m1` dummies, and adapt rendering budgets across `desktop`, `tablet`, and `mobile-lite` profiles (`qualityProfile.ts`).
2. **Seam-Welded `AnimeFaceRig` (`animeFaceRig.ts`):**
   - Apply seam-welded smooth vertex normals and ellipsoidal face normal transfer with per-hero profiles across all 8 heroes plus an organic eye-blink state machine.
3. **Shape-Consistent Anisotropic Secondary Physics v3 (`secondarySpringPhysics.ts`):**
   - Implement `SpringOscillator3D` with anisotropic directional stiffness, `100G` acceleration saturation, and exact `inverseBindMatrices` decomposition preserving `det(S) === 1.0` and `0.000 cm` cross-axis roll.
   - Use sub-stepped framerate-independent integration so `30 FPS`, `60 FPS`, and `120 FPS` match within `< 0.25 deg`, stabilizing KOG's `38 deg` jitter while guaranteeing bit-exact zero drift across `1,000` frames on unkeyframed bones.

### Options considered

- **Keep Three.js default PBR materials with high roughness:** Rejected; still breaks authentic Elsword graphic-novel cel silhouette and produces muddy face shadows.
- **Unconstrained per-frame Euler spring offsets:** Rejected; diverges across 30/60/120 FPS displays, shears skinned geometry on rotated bind matrices, and accumulates drift on idle bones.

## Consequences

### Positive

- Authentic anime graphic-novel aesthetic across desktop and mobile quality tiers with zero shadow shimmer and stable shader cache keys.
- Physically coherent, framerate-invariant secondary motion across Walk, Run, Jump, Apex, Landing, Turn, Idle, and teleport events.

### Negative / trade-offs

- Requires maintaining per-hero `AnimeFaceRig` calibration profiles and explicit `inverseBindMatrices` verification whenever new hero rigs are onboarded.

## Verification

- `web/tests/character-shaders.test.mjs`: `4/4` tests pass (role classification, matte cel invariants, shared uniforms, `AnimeFaceRig` normals & blink state machine).
- `web/tests/rendering-system.test.mjs`: `5/5` tests pass (quality profiles, texel-snapped shadows, environment batching, `customProgramCacheKey`, bounded `SlashTraceRibbon`).
- `web/tests/secondary-spring-physics.test.mjs`: `5/5` tests pass (`det(S) === 1.0`, `0.000 cm` roll on Rena `Bone13` & Ara `Bone09`, `< 0.25 deg` 30/60/120 FPS convergence, zero drift over `1,000` frames).

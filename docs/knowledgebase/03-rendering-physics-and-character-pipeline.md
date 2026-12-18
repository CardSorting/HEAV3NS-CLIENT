<!-- [LAYER: UI] -->
# KB-03: Rendering, Shaders, Secondary Physics & 3D Equipment Pipeline

Deep reference for the Three.js WebGL2 visual pipeline in `web/src/scene/` and `web/src/lobby/lobbyStage3d.ts`.

## 1. EC-ART-01 Graphic-Novel Rendering Architecture

- **Modules:** `web/src/scene/renderer.ts`, `characterShaders.ts`, `rendering/{environmentBuilder,lightingRig,qualityProfile,renderTelemetry}.ts` (commits `92eca86`, `6611047`, `dd39b37`).
- **Matte Anime Cel Shader (`characterShaders.ts`):**
  - Photometrically calibrated matte cel shading with role-specific presets (`face`, `hair`, `body`, `weapon`, `accessory`) enforcing anti-gloss bounds and shared uniform bindings.
  - Deterministic `customProgramCacheKey` shared across gear parts to prevent WebGL shader recompilation stalls during live swaps.
  - KOG `BlackEdge` inverted-hull outlines with strict winding/scale sanitization (`8ab8fb8`).
- **Environment & Shadow Stability (`rendering/`):**
  - `snapShadowTargetToTexelGrid` locks shadow camera targets to integer light-space texel coordinates, eliminating shadow shimmer during 2.5D camera tracking.
  - `environmentBuilder.ts` filters `mesh_m1` dummy placeholders, upgrades NPCs, layers animated water, and batches static environment meshes.
  - `qualityProfile.ts` adapts rendering budgets across `desktop`, `tablet`, and `mobile-lite` tiers while preserving graphic-novel identity.

## 2. AnimeFaceRig (`web/src/scene/animeFaceRig.ts`)

- Introduced in `dd39b37`:
  - Seam-welded smooth vertex normals with ellipsoidal face normal transfer for crisp anime cel-shading across nose/cheek contours.
  - Per-hero calibration profiles for all 8 heroes and an organic eye-blink state machine.

## 3. Anisotropic Soft-Tissue Secondary Motion v3 (`web/src/scene/secondarySpringPhysics.ts`)

- Evolved through `dd39b37` and `bae665b`:
  - `SpringOscillator3D` delivers C1-smooth anisotropic multi-bounce physics with strict `100G` acceleration saturation.
  - Uses exact `inverseBindMatrices` symmetry so directional bones (e.g., Rena `Bone13`, Ara `Bone09`) oscillate purely along intended axes with `0.000 cm` cross-axis roll and `det(S) === 1.0`.
  - Framerate-independent integration: `30 FPS`, `60 FPS`, and `120 FPS` trajectories converge within `< 0.25 deg` at identical timestamps, stabilizing KOG's raw `38 deg` keyframe jitter.
  - Bit-exact zero drift across `1,000` frames on unkeyframed bones and clean teleport damping.

## 4. Atomic Double-Buffered 8-Slot Equipment Visuals (`equipmentVisuals.ts`, `equipmentEffects.ts`)

- **Atomic Zero-Gap Swaps (`579bbb1`):** Next-state costume, weapon, and 8-slot accessory meshes are asynchronously resolved and rigged off-scene, then swapped atomically in a single frame with synchronous disposal of superseded meshes—eliminating naked-frame flashes during rapid equip/unequip or Stylist clicks.
- **KOG Gear FX (`55b6948`, `c1c7b85`):** Supports embedded `.X` gear animations (`THREE.AnimationMixer`), self-skinned bone rigs, dual-model Eve drones (`Moby`/`Remy`), `58` `.xet` texture swaps, Hyper Awakening meshes, additive unlit `ATTACHED_MESH` glows, and `PT_3D_PLANE` / `PT_MESH` particle emitters.
- **Regression Guard:** `resolveDefaultBodyPartName` explicitly ignores skeleton `Bone` nodes (such as Ara's `Hair` bone) to resolve the true `SkinnedMesh` (`Hair_1`) and linked outline.

## 5. Camera, Framing & 2.5D Orientation

- `orientation.ts`: Aligns local `+X` forward strictly along flat and curved 2.5D LineMap rail tangents (`7f07775`).
- `cameraZoom.ts`: Gesture-first optical FOV zoom with critically damped spring (zero overshoot) and **strict PvP competitive parity lock** (`e1d331a`).
- `showcaseFraming.ts`: Exact 3D frustum safe-rect containment for Lobby (Select & Create) and Cash Shop Boutique across 5 responsive viewports (`33c88e8`, `2b59214`).
- `skillFxManager.ts` & `slashTrace.ts`: Data-driven `EffectSet` / `XMeshPlayer` runtime and bounded, pre-allocated `SlashTraceRibbon` buffer.

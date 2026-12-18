<!-- [LAYER: UI] -->
# ADR-0008: 2.5D Rail Forward Orientation, Gesture-First Optical FOV Zoom & 5-Viewport 3D Frustum Containment

- **Status**: Accepted
- **Date**: 2026-12-17
- **Deciders**: HEAV3NS-CLIENT Engineering
- **Related work**: [`KB-03`](../knowledgebase/03-rendering-physics-and-character-pipeline.md) · [`PVP_COMBAT_AND_PHYSICS_SPEC.md`](../PVP_COMBAT_AND_PHYSICS_SPEC.md) · [`REGRESSION_GUARD_MATRIX.md`](../REGRESSION_GUARD_MATRIX.md)

## Status

Accepted and implemented across commits `7f07775`, `33c88e8`, `2b59214`, and `e1d331a`.

## Context

In a 2.5D side-scrolling client rendered in full 3D WebGL2, camera and character orientation defects break spatial clarity immediately: (1) early character rigs drifted off the curved Ruben Village LineMap tangent instead of aligning local `+X` along the rail, (2) Lobby and Cash Shop 3D showcases clipped hero heads/feet or overlapped mobile drawers across aspect ratios, and (3) adding field camera zoom risked introducing visible HUD clutter or unfair off-screen vision advantages inside competitive PvP matches.

## Decision

1. **Strict 2.5D Rail `+X` Forward Alignment (`7f07775`, `orientation.ts`):**
   - Compute deterministic yaw (`compute25DCharacterYaw`) aligning local `+X` strictly along flat and curved LineMap segment tangents for both left and right facing directions (`RG-027`).
2. **Gesture-First Optical FOV Zoom With Strict PvP Lock (`e1d331a`, `cameraZoom.ts`):**
   - Provide perceptually uniform optical magnification via wheel, trackpad, and pinch gestures smoothed by a critically damped spring (`stepCriticallyDampedSpring`, zero overshoot) with **zero visible zoom buttons**.
   - Hard-lock canonical FOV and camera distance inside PvP arenas, rejecting all zoom mutations (`RG-015`).
3. **5-Viewport 3D Frustum Safe-Rect Containment (`33c88e8`, `2b59214`, `showcaseFraming.ts`):**
   - Fit Lobby (Select & Create) and Cash Shop Boutique 3D cameras mathematically inside UI `safeRect` margins across all `5` tested desktop and mobile viewports, eliminating head, foot, and drawer overlap (`RG-019`).

### Options considered

- **Add on-screen `+`/`-` zoom buttons to the HUD:** Rejected; adds permanent mobile HUD clutter when wheel/pinch gestures already work natively.
- **Allow optical zoom inside PvP arenas:** Rejected; breaks competitive parity by letting zoomed-out players see further down the arena rail.

## Consequences

### Positive

- Crisp, predictable 2.5D rail facing on curved maps, zero-overshoot village camera zoom, and guaranteed 3D character framing across desktop and mobile viewports.
- Zero competitive camera exploits in PvP arenas.

### Negative / trade-offs

- Any future HUD drawer or bottom-sheet geometry change in Lobby or Cash Shop must update `safeRect` margins in `showcaseFraming.ts`.

## Verification

- `web/tests/orientation-25d.test.mjs`: Proves local `+X` rail alignment on flat and curved Ruben Village segments.
- `web/tests/camera-zoom.test.mjs`: Proves critically damped convergence, zero visible zoom buttons, and strict PvP FOV/distance lock.
- `web/tests/showcase-framing.test.mjs`: Proves 5-viewport Lobby & Cash Shop safe-rect frustum containment.

<!-- [LAYER: UI] -->
# PM-001: KOM `0.033s` Idle Bind Stubs, Inside-Out Mesh Winding, Mirrored Outlines & UV/Alpha Corruption

- **Date**: 2026-12-17 (UTC)
- **Severity**: SEV-2
- **Status**: Resolved
- **Affected zones**: ASSET-PIPELINE | WEB-RENDER | WEB-UI
- **Related ADR / playbook**: [`ADR-0001`](../adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) · [`ADR-0002`](../adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) · [`ADR-0004`](../adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md)

## Summary

During the 8-hero lobby and 3D Cash Shop expansion (`2026-12-16` to `2026-12-17`), two systemic asset-compilation defect classes degraded visual fidelity: (1) hero field/lobby GLBs exported KOG's `0.033s`/`0.1s` `Wait2` bind-pose stubs as idle animations instead of loop-closed `Common Wait`/`LobbyWait` clips, and (2) DirectX `.x` costume/weapon exports exhibited inside-out triangle winding, mirrored negative-scale `BlackEdge` outlines, missing per-submesh `inverseBindMatrices`, broken TGA alpha/UV wrapping, and missing per-hero `MODEL_NAME` / `SCALE_ROTATE` transforms. All defects were root-cause resolved in the offline compiler and locked with automated audit and unit-test guards (`0b9a488`, `e456350`, `23150d3`, `c1c7b85`, `8ab8fb8`).

## Timeline

| Date / Commit | Event | Evidence |
|---|---|---|
| 2026-12-16 (`0b9a488`) | Identified SwordMan idle frozen on `0.033s` `Wait2` bind stub; switched to full `1.000s` animated `Wait` clip | `git show 0b9a488` |
| 2026-12-16 (`e456350`) | Audited all 8 heroes and replaced every `0.033s`/`0.1s` KOM idle stub with loop-closed `Common Wait`/`LobbyWait` clips | `web/tests/idle-animation-invariants.test.mjs` |
| 2026-12-17 (`23150d3`) | Fixed per-submesh skinning `inverseBindMatrices`, TGA alpha/UV repair, and `coveredParts` occlusion in Cash Shop gear | `tools/asset-pipeline/gear_mesh_extractor.py` |
| 2026-12-17 (`c1c7b85`) | Restored embedded `.X` gear animations, self-skinned bone rigs, and per-material UV/alpha sanitization | `web/tests/equipment-effects.test.mjs` |
| 2026-12-17 (`8ab8fb8`) | Root-cause fixed inside-out winding, mirrored negative-scale outlines, UV wrapping, per-hero `MODEL_NAME`/`SCALE_ROTATE`, and 100%-3D Cash Shop integrity | `tools/asset-pipeline/audit_cashshop_meshes.py` |

## Root cause

1. **Bind-Stub Clip Selection:** `KSM` field archives frequently list a 1-frame (`0.033s`) `Wait2` bind stub ahead of the full animated `Wait`/`LobbyWait` clip; naive first-match clip selection froze characters in T-pose/bind-pose.
2. **Left-Handed DirectX to Right-Handed glTF Winding & Negative Scale:** DirectX `.x` meshes with mirrored submesh transforms (`det < 0`) flipped face winding and inverted `BlackEdge` outline normals when exported without explicit winding normalization and scale-sign handling.
3. **Submesh IBM & TGA Alpha/UV Leakage:** Shared single-mesh `inverseBindMatrices` distorted multi-submesh skinned outfits, while legacy TGA alpha channels and non-clamped UVs produced black fringes and cutout holes in WebGL2.

## Action items

| Action | Owner | Status | Verification |
|---|---|---|---|
| Enforce loop-closed `Wait`/`LobbyWait` clips across all 8 heroes in `lobby_extractor.py` | Engineering | Done | `web/tests/idle-animation-invariants.test.mjs` |
| Normalize winding, negative-scale outlines, UV wrapping, and per-submesh IBMs in `glb_writer.py` / `gear_mesh_extractor.py` | Engineering | Done | `tools/asset-pipeline/audit_cashshop_meshes.py` |
| Guard `resolveDefaultBodyPartName` against skeleton `Bone` vs `SkinnedMesh` collisions (Ara `Hair_1`) | Engineering | Done | `web/tests/equipment-effects.test.mjs` |

## Lessons learned

- Never patch individual hero animations or single costume meshes in isolation; encode geometric invariants (minimum idle duration, positive winding, valid IBMs, 100%-3D coverage) as offline pipeline auditors and automated unit tests.
- Coordinate-system conversions between DirectX 9 (left-handed) and glTF 2.0 (right-handed) must explicitly inspect transform determinant signs (`det < 0`) for both primary meshes and inverted-hull outlines.

## Verification

- `npm --prefix web test`: `idle-animation-invariants.test.mjs`, `equipment-effects.test.mjs`, and `character-shaders.test.mjs` all pass (`102/102` total).
- `tools/asset-pipeline/audit_cashshop_meshes.py` enforces zero-defect 3D Cash Shop mesh integrity offline.

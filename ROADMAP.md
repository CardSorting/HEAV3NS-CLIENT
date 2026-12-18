<!-- [LAYER: UI] -->
# Roadmap (`HEAV3NS-CLIENT`)

Authoritative, autorolled engineering roadmap synchronized from [`docs/roadmap/`](docs/roadmap/README.md) via `node bin/docs-roll.mjs`.

<!-- AUTOROLL:START -->
## Now ([`docs/roadmap/now.md`](docs/roadmap/now.md))

- **Align `test_pipeline.py` Staged Manifest Path Count (`F-002`)**: Update `tools/asset-pipeline/test_pipeline.py` (`test_staged_glbs_have_valid_glb_header_and_kac_clips`) from the legacy Phase 1 `3`-path assertion to the current `8`-hero staged skill-tree manifest so all 5 Python pipeline tests pass cleanly.
- **Live `elsword-rust` WebSocket Tunnel & PvP Queue Integration Hardening**: Continuously validate `web/tests/live-server-proof.mjs` and `PvpQueueClient` against live `elsword-rust` `/v1/tcp-tunnel/:port`, `/v1/udp-tunnel/:port`, and `/v1/pvp/arena/*` endpoints.

## Next ([`docs/roadmap/next.md`](docs/roadmap/next.md))

- **Shared Protocol Crate Extraction (`elsword-protocol-core`)**: Per [`PROVENANCE.md`](docs/PROVENANCE.md), extract the 8 mirrored pure-Rust wire and 2.5D LineMap modules from `joyswordcloud` and `HEAV3NS-CLIENT` into a single canonical shared crate to eliminate manual sync drift.
- **Town-Only Hero Combat Promotion Evaluation (`Aisha`, `Chung`, `Eve`)**: Evaluate promoting `Elemental Master`, `Iron Paladin`, and `Code: Nemesis` from town-only showcase heroes to active PvP fighters once full framedata, bone-tracked hitboxes, and 9-clip hitstun parity are verified.
- **Vite Production Bundle Chunk Splitting (`P-001`)**: Split `three@0.172.0` vendor and lazy-loaded Cash Shop Stylist / PvP Arena chunks out of `dist/assets/index-*.js` (`1,217.03 kB` raw / `325.63 kB` gzip) to resolve Rollup's `> 500 kB` chunking advisory ([`AUDIT-002`](docs/reports/AUDIT-002-codebase-footprint-bundle-and-performance-baseline.md)).

## Later ([`docs/roadmap/later.md`](docs/roadmap/later.md))

- **`KME` v0x0200 Static Mesh Decoder Support (`EV-006`)**: Implement `KME ` v0x0200 decoding for the remaining `237` `.y` static mesh files (`0.96%` of corpus) when multi-zone Phase 2 expands into maps that depend on `KME`.
- **Content-Addressed CDN Asset Delivery**: Serve SHA-256 content-addressed browser GLB/manifest bundles from immutable edge storage (aligned with `JoySwordCloud` R2 delivery) for zero-local-staging browser onboarding.

## Discovery ([`docs/roadmap/discovery.md`](docs/roadmap/discovery.md))

- **`test_pipeline.py` Staged Path-Count Drift (`F-002`)**: Investigate whether `test_staged_glbs_have_valid_glb_header_and_kac_clips` should assert `len(st_manifest["paths"]) == 8` or validate dynamically against the hero registry (`AUDIT-001` Finding `F-002`).

## Completed Milestones ([`docs/roadmap/archive.md`](docs/roadmap/archive.md))

- **EC-CLIENT-01 Phase 0 Binary Proof & Phase 1 Browser-Native WASM Client (`1d516ed`..`1247ca4`)**: Verified `145/145` KOMs and `998/998` KAC files (`0` errors), mirrored `joyswordcloud @ 7402646` Rust codecs to `wasm32`, and proved live browser 2.5D LineMap rendering with zero `x2.exe`/BROCWIN dependencies.
- **EC-ART-01 Graphic-Novel Rendering, `AnimeFaceRig` & Anisotropic Secondary Physics v3 (`92eca86`..`bae665b`)**: Delivered matte anime cel shaders, KOG `BlackEdge` outlines, texel-snapped shadows, 8-hero `AnimeFaceRig`, and framerate-invariant `det(S) === 1.0` secondary motion v3.
- **5-Fighter Season 2 PvP, 13 Arenas & Official Epic NPCs (`4f8729a`..`e1d331a`)**: Delivered 5 active PvP fighters + 3 town-only showcase heroes, 80 curated zero-fallback skills, 13 zero-teleport PvP arenas, 4 Epic NPCs, authentic aerial juggle/KD physics, and strict PvP FOV lock.
- **Atomic Double-Buffered 8-Slot Equipment Swaps & Zenith v6 OKLab Fashion Stylist (`63bcce1`..`579bbb1`)**: Delivered zero-gap atomic 3D gear swaps, Combat/Avatar paperdoll separation, mobile-first Gacha Boutique, and the Zenith v6 8-lane OKLab Fashion Stylist achieving `>= 78%` harmony across all 8 heroes.
- **Deterministic Documentation Governance (`2026-12-18`)**: Implemented `bin/docs-check.mjs`, `bin/docs-roll.mjs`, `docs/` portal, `KB-01`–`KB-04`, `ADR-0001`–`ADR-0005`, `PB-001`–`PB-002`, `PM-001`–`PM-002`, `AUDIT-001`, and 100% `CODE_TO_DOC_MAP.md` / `TEST_MATRIX.md` coverage.
<!-- AUTOROLL:END -->

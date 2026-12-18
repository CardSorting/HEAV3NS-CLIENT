<!-- [LAYER: UI] -->
# Engineering Glossary (`HEAV3NS-CLIENT`)

Authoritative terminology for KOG binary formats, wire protocols, rendering architecture, physics, and gameplay systems in **HEAV3NS-CLIENT**.

| Term | Definition |
|---|---|
| **EC-CLIENT-01** | Executive Commission authorizing the independently implemented, browser-native Elsword presentation client with zero `x2.exe` or Win32/BROCWIN dependencies. |
| **EC-ART-01** | Graphic-novel rendering architecture combining photometrically calibrated matte anime cel shading, KOG `BlackEdge` inverted-hull outlines, texel-snapped shadows, world batching, and adaptive quality profiles. |
| **KOM (`V.0.3`)** | KOG Massfile Archive (`KOG GC TEAM MASSFILE V.0.3.`) storing zlib-compressed game assets (`145` archives, `88,829` entries verified in [`EVIDENCE_LEDGER.md`](EVIDENCE_LEDGER.md)). |
| **KSM (`v0x0200`)** | KOG Skinned Mesh container embedding bone hierarchies, local transform matrices, FVF vertex buffers, and an optional embedded `KAC` animation block. |
| **KAC (`v0x0100`)** | KOG Animation Container storing stateful bitmask-delta SRT keyframes at `4800.0` ticks/s ([`KAC_SPECIFICATION.md`](KAC_SPECIFICATION.md)). |
| **KME (`v0x0200`)** | KOG static mesh format (`237` `.y` files, `0.96%` of corpus); identified in Phase 0 and deferred until a zone requiring it is targeted. |
| **XET / TET** | Unencrypted UTF-8 BOM Lua descriptor files specifying texture swaps (`.xet`) and effect/particle overrides (`.tet`). |
| **LineMap** | KOG's 2.5D piecewise-linear/curved spatial rail graph defining walkable segments, elevation tiers, and stage wall bounds for villages and PvP arenas. |
| **KNC / SA0** | KOG Network Core encrypted TCP framing (DES-CBC + HMAC-MD5 with `SA0` initial security association) tunneled over WebSocket `/v1/tcp-tunnel/:port`. |
| **CKTDNUDP (`0x16` / `0x1a`)** | KOG UDP combat/position synchronization packets (delta-encoded half-float pose & combat state) tunneled over WebSocket `/v1/udp-tunnel/:port`. |
| **Epic NPC** | Official Season 2 solo-queue PvP challenger bots (`Low`, `Edan`, `Lime`, `Penensio`) driven by `EpicNpcBrain` on real arena LineMaps. |
| **Town-Only Showcase Hero** | Heroes (`Aisha / Elemental Master`, `Chung / Iron Paladin`, `Eve / Code: Nemesis`) playable for 3D exploration, poses, and Cash Shop dress-up in town with strict Z/X, skill, and PvP queue locks. |
| **Atomic Double-Buffered Swap** | Equipment visual loading pattern in `equipmentVisuals.ts` that resolves and constructs the next 3D mesh/rig off-scene before swapping out the previous mesh in a single frame, guaranteeing zero missing-asset frames. |
| **Zenith v6 Fashion Stylist** | OKLab perceptual color-space beam-search outfit generator (`fashionStylistFactory.ts`) enforcing 60-30-10 discipline, 7x7 silhouette register quarantine, real-GLB skin exposure indexing, and 8 curated Spicy Allure lanes. |
| **AnimeFaceRig** | Seam-welded ellipsoidal face normal transfer and organic eye-blink state machine (`animeFaceRig.ts`) calibrated across all 8 heroes. |
| **Anisotropic Secondary Physics v3** | Shape-consistent `SpringOscillator3D` secondary motion rig (`secondarySpringPhysics.ts`) preserving `det(S) === 1.0`, zero cross-axis roll, 30/60/120 FPS convergence, and zero unkeyframed bone drift. |

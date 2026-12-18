<!-- [LAYER: UI] -->
# Engineering Knowledgebase (`docs/knowledgebase/`)

Deep subsystem reference manuals (`KB-01`–`KB-04`) documenting the live implementation across `core/`, `tools/asset-pipeline/`, and `web/src/`.

## Knowledgebase Index

| ID | Document | Subsystem Coverage |
|---|---|---|
| **KB-01** | [`01-rust-wasm-core-and-wire-protocol.md`](01-rust-wasm-core-and-wire-protocol.md) | `core/src/`, `web/src/wasm/coreBridge.ts`, `web/src/net/wsTransport.ts` — KNC/UDP wire codecs, `ClientSession`, 2.5D LineMap rail physics, and Rust combat/aerial-juggle engine |
| **KB-02** | [`02-offline-asset-pipeline-and-formats.md`](02-offline-asset-pipeline-and-formats.md) | `tools/asset-pipeline/` — KOM V.0.3, DirectX `.x`/`.y`, KSM/KAC, GLB export, SHA-256 manifests, skill/arena/NPC/gear/pose/fashion extractors |
| **KB-03** | [`03-rendering-physics-and-character-pipeline.md`](03-rendering-physics-and-character-pipeline.md) | `web/src/scene/`, `web/src/lobby/lobbyStage3d.ts` — EC-ART-01 cel shader, KOG BlackEdge, `AnimeFaceRig`, anisotropic secondary spring physics v3, atomic double-buffered 8-slot swaps |
| **KB-04** | [`04-combat-pvp-cashshop-and-mobile-ux.md`](04-combat-pvp-cashshop-and-mobile-ux.md) | `web/src/{characters,skills,pvp,cashshop,inventory,lobby,poses,hud,input,ui,audio}/` — 8-hero roster, 80 curated skills, 13 PvP arenas, Epic NPCs, Zenith v6 Fashion Stylist, mobile-first landscape HUD |

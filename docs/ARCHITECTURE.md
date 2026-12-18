<!-- [LAYER: UI] -->
# System Architecture (`HEAV3NS-CLIENT`)

**HEAV3NS-CLIENT** is an independently implemented, browser-native Elsword presentation client built under **EC-CLIENT-01**. It eliminates `x2.exe`, Wine/BROCWIN, and Win32 runtime dependencies by combining three decoupled subsystems: a pure-Rust WebAssembly protocol/physics core, a deterministic Python offline asset compiler, and a TypeScript + Three.js WebGL2 presentation client.

## 1. High-Level Topology

```mermaid
flowchart LR
    subgraph Offline["Offline Asset Compiler (tools/asset-pipeline/)"]
        KOM["Local KOM V.0.3 + Lua + DirectX .x/.y"] --> PIPE["Deterministic Python Extractors"]
        PIPE --> STAGE["staging/assets/ (GLB + JSON + SHA-256 manifest.json)"]
    end

    subgraph Browser["Browser Runtime (web/ + core/)"]
        UI["Three.js WebGL2 + Mobile-First HUD (web/src/)"] <--> BRIDGE["coreBridge.ts"]
        BRIDGE <--> WASM["elsword_client_core.wasm (core/src/)"]
        STAGE --> LOADER["assetLoader.ts (SHA-256 verified)"]
        LOADER --> UI
        UI <--> WS["wsTransport.ts (WebSocket)"]
    end

    subgraph Server["Production Server (joyswordcloud / elsword-rust)"]
        WS <--> TCP["/v1/tcp-tunnel/:port (KNC SA0/DES)"]
        WS <--> UDP["/v1/udp-tunnel/:port (CKTDNUDP 0x16/0x1a)"]
        UI <--> HTTP["/v1/pvp/arena/* (PvP Queue HTTP)"]
    end
```

## 2. Subsystem Responsibilities

| Subsystem | Language / Runtime | Core Responsibilities | Primary Documentation |
|---|---|---|---|
| **Protocol & Physics Core (`core/`)** | Rust (`rlib` + `cdylib` -> `wasm32-unknown-unknown`) | Mirrored `knc_security` (DES-CBC/HMAC-MD5), `udp_relay` (`0x16`/`0x1a` combat sync), `companion_nav` & `companion_physics`, `rail_physics` zero-teleport 2.5D LineMap containment, `ClientSession` state machine, and authoritative combat/combo/aerial-juggle simulation. | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) · [`PROVENANCE.md`](PROVENANCE.md) |
| **Offline Asset Pipeline (`tools/asset-pipeline/`)** | Python 3 (stdlib + deterministic decoders) | Extracts `KOM` V.0.3, `DirectX .x/.y`, `KSM` v0x0200, `KAC` v0x0100, `LineMap` Lua, KOG skill trees, 8-hero FX, 13 PvP arenas, 4 Epic NPCs, Cash Shop 3D gear, idle poses, and Zenith v6 OKLab fashion style index into gitignored `staging/assets/`. | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) · [`KAC_SPECIFICATION.md`](KAC_SPECIFICATION.md) · [`EVIDENCE_LEDGER.md`](EVIDENCE_LEDGER.md) |
| **WebGL2 Presentation Client (`web/`)** | TypeScript 5.7 + Vite 6 + Three.js 0.172 | EC-ART-01 graphic-novel cel shader & KOG `BlackEdge` outlines, `AnimeFaceRig`, anisotropic soft-tissue secondary spring physics v3, atomic double-buffered 8-slot equipment swaps, 8-hero modular `CharacterFactory`, 80-skill `SkillPackageFactory`, 13-arena PvP + Epic NPCs, Zenith v6 Fashion Stylist boutique, and mobile-first landscape-locked HUD. | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) · [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) |
| **Docs & Governance Tooling (`bin/`)** | Node.js ESM (`docs-check.mjs`, `docs-roll.mjs`) | Enforces `<!-- [LAYER: UI] -->` headers, relative link integrity, section contracts, 100% Code-to-Doc ownership, and autorolled changelog/roadmap synchronization. | [`DOCS_GUIDE.md`](DOCS_GUIDE.md) · [`PB-002`](playbooks/PB-002-verification-gates-and-docs-governance.md) |

## 3. Core Architectural Invariants

1. **Zero Proprietary Binary Assets in Git:** Compiled GLBs, decoded OGG audio, UI sprites, and manifests remain strictly in gitignored `staging/assets/` and are verified via SHA-256 manifests at load time.
2. **Protocol & Physics Single Source of Truth:** Pure-Rust wire codecs (`knc_security`, `udp_relay`) and 2.5D LineMap physics (`companion_nav`, `companion_physics`) are mirrored verbatim from `joyswordcloud @ 7402646` with only three documented `wasm32` divergences ([`PROVENANCE.md`](PROVENANCE.md)).
3. **Zero-Fallback Asset & Combat Parity:** Every active playable hero (`Elsword`, `Rena`, `Raven`, `Ara`, `Elesis`) and town-only showcase hero (`Aisha`, `Chung`, `Eve`) uses authentic KOG `KAC` clips, `SOUND_PLAY` audio timelines, and curated 10-skill packages (80 unique skills total) with strict zero-fallback runtime guards.
4. **Competitive PvP Isolation:** PvP arenas enforce canonical camera FOV/distance locks (`cameraZoom.ts`), strict stage wall containment with zero vertical/Z rail teleportation (`rail_physics.rs`), and hard PvP queue locks on visual-only showcase heroes (`pvpState.ts`, `inputController.ts`).
5. **Modular Factory Extensibility:** Characters (`CharacterFactory`), skills (`ClassSkillFactory` / `SkillPackageFactory`), HUD widgets (`HudWidgetFactory`), Cash Shop items (`CashShopItemFactory`), fashion stylists (`FashionStylistFactory`), and idle poses (`PoseFactory`) follow open/closed factory registration.

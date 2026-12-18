<!-- [LAYER: UI] -->
# Local Operations & Runtime Diagnostics (`HEAV3NS-CLIENT`)

Operational reference for local dev server ports, WebSocket tunnel connectivity to `elsword-rust`, offline fallback modes, and runtime diagnostics.

## 1. Local Service Endpoints & Ports

| Service | Default Endpoint | Protocol | Role |
|---|---|---|---|
| **Vite Dev Server (`web/`)** | `http://127.0.0.1:5178/` | HTTP / HMR | Serves TypeScript client, `elsword_client_core.wasm`, and local `staging/assets/` |
| **Local `elsword-rust` TCP Tunnel** | `ws://127.0.0.1:8080/v1/tcp-tunnel/:port` (`9100..9500`) | WebSocket (binary KNC) | Bridges encrypted KNC TCP frames from `ClientSession` (`wsTransport.ts`) |
| **Local `elsword-rust` UDP Tunnel** | `ws://127.0.0.1:8080/v1/udp-tunnel/:port` (`9101..9501`) | WebSocket (binary UDP) | Bridges `CKTDNUDP` `0x16`/`0x1a` combat sync frames |
| **Local `elsword-rust` PvP Queue API** | `http://127.0.0.1:8080/v1/pvp/arena/*` | HTTP JSON | Matchmaking queue and arena state (`pvpQueueClient.ts`) |

## 2. Offline & Solo-Queue Fallback Behavior

- When `elsword-rust` is unreachable on `127.0.0.1:8080`, `PvpQueueClient` (`web/src/pvp/pvpQueueClient.ts`) falls back cleanly to local solo-queue PvP against the 4 official Season 2 Epic NPC challengers (`Low`, `Edan`, `Lime`, `Penensio`) across all 13 staged PvP arenas.
- Village exploration, 8-hero lobby creation/selection, idle poses, inventory equip/unequip, and Cash Shop / Zenith v6 Fashion Stylist all operate fully locally against staged `staging/assets/`.

## 3. Runtime Telemetry & Diagnostics

- **Render Telemetry (`web/src/scene/rendering/renderTelemetry.ts`):** Tracks WebGL2 draw calls, triangle counts, frame timing, and active quality tier (`desktop`, `tablet`, `mobile-lite`).
- **Live Server Integration Proof:** Run `node web/tests/live-server-proof.mjs` while `elsword-rust` is active on `127.0.0.1:8080` to verify live WebSocket tunnel handshakes end-to-end.
- **Asset Staging Audits:** Run `python tools/asset-pipeline/audit_cashshop_meshes.py` and `python tools/asset-pipeline/audit_poses.py` whenever local KOG assets are re-extracted.

See [`PB-001`](playbooks/PB-001-local-build-wasm-and-asset-staging.md) for recovery procedures.

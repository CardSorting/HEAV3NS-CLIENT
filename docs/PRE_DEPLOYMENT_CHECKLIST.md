<!-- [LAYER: UI] -->
# Pre-Deployment & Release Checklist (`HEAV3NS-CLIENT`)

Mandatory verification gate before cutting a release tag, deploying `web/dist/` + `elsword_client_core.wasm`, or promoting a staged asset manifest.

## 1. Local Code, WASM & Documentation Gates

Run sequentially from repository root:

- [ ] `cargo test --manifest-path core/Cargo.toml` exits `0` (`9/9` native parity tests passing).
- [ ] `cargo build --manifest-path core/Cargo.toml --target wasm32-unknown-unknown --release` exits `0`.
- [ ] `npm --prefix web run typecheck` exits `0` (`tsc --noEmit` zero errors).
- [ ] `npm --prefix web test` exits `0` (`102/102` tests passing across all `22` `*.test.mjs` suites).
- [ ] `npm --prefix web run build` exits `0` (`vite build` completes cleanly).
- [ ] `node bin/docs-roll.mjs --check` exits `0` (zero stale autorolled changelog/roadmap files).
- [ ] `node bin/docs-check.mjs .` exits `0` (`0` missing headers, `0` broken links, `0` unmapped modules, `80/80` commit parity verified).

## 2. Asset Staging & Git Hygiene Preflight

- [ ] `git status --short` shows zero tracked files under `staging/assets/`, `web/dist/`, or `core/target/`.
- [ ] Offline asset audits pass when KOG assets were re-extracted:
  ```powershell
  python tools/asset-pipeline/audit_cashshop_meshes.py
  python tools/asset-pipeline/audit_poses.py
  ```
- [ ] `staging/assets/` SHA-256 `manifest.json` matches deployed staged GLBs and JSON descriptors.

## 3. Live Tunnel & Runtime Smoke Verification (When Connected to `elsword-rust`)

- [ ] Local or edge `elsword-rust` responds on `/v1/tcp-tunnel/:port`, `/v1/udp-tunnel/:port`, and `/v1/pvp/arena/*`.
- [ ] `node web/tests/live-server-proof.mjs` confirms clean KNC/UDP WebSocket tunnel handshake.
- [ ] Verify in browser (`http://127.0.0.1:5178/`): zero-FOUC boot splash, 8-hero lobby framing, HoYoverse Item Bag & full-width Equipped Costume 3D preview, atomic Cash Shop try-on swaps, strict mobile landscape lock, and **Initial-Release PvP/Combat Lock ([`ADR-0009`](adr/ADR-0009-initial-release-pvp-and-combat-disabled.md))** confirming Z/X attacks, skill activation, awakening, and PvP queue are disabled across all heroes.

See [`CI_INTEGRATION.md`](CI_INTEGRATION.md), [`RELEASING.md`](RELEASING.md), and [`OPERATIONS.md`](OPERATIONS.md) for detailed procedures.

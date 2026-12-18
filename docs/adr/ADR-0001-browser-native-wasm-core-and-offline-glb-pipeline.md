<!-- [LAYER: UI] -->
# ADR-0001: Browser-Native Pure-Rust WASM Core, Mirrored `joyswordcloud` Codecs & Gitignored SHA-256 Offline GLB Staging

- **Status**: Accepted
- **Date**: 2026-12-16
- **Deciders**: HEAV3NS-CLIENT Engineering (EC-CLIENT-01)
- **Related work**: [`PROVENANCE.md`](../PROVENANCE.md) · [`KAC_SPECIFICATION.md`](../KAC_SPECIFICATION.md) · [`EVIDENCE_LEDGER.md`](../EVIDENCE_LEDGER.md) · [`KB-01`](../knowledgebase/01-rust-wasm-core-and-wire-protocol.md) · [`KB-02`](../knowledgebase/02-offline-asset-pipeline-and-formats.md)

## Status

Accepted and implemented across commits `1d516ed`, `7f07775`, `aa9cb71`, and `1247ca4`.

## Context

Running legacy Elsword (`x2.exe`) in a browser or cross-platform environment via Wine/BROCWIN emulation introduces heavy binary coupling, non-portable DirectX 9 dependencies, and legal/distribution friction if proprietary client archives are committed to source control. Meanwhile, production `joyswordcloud` (`elsword-rust`) already exposes standard WebSocket TCP/UDP tunnels (`/v1/tcp-tunnel/:port`, `/v1/udp-tunnel/:port`) and pure-Rust wire/physics modules.

## Decision

1. **Zero `x2.exe` / Win32 Runtime Dependency:** Implement a clean-room TypeScript + Vite 6 + Three.js WebGL2 client (`web/`) paired with a pure-Rust core crate (`core/`, `elsword-client-core`) compiled to `wasm32-unknown-unknown` (`cdylib`) and native (`rlib`).
2. **Verbatim Protocol & Physics Mirroring (Decision 03):** Mirror `knc_security.rs`, `udp_relay/{protocol,combat_sync_decoder,combat_sync_encoder}.rs`, and `domain/{companion_nav,companion_nav_builder,companion_physics,companion_physics_step}.rs` from `joyswordcloud @ 7402646` with only three documented `wasm32` divergences ([`PROVENANCE.md`](../PROVENANCE.md)), keeping `joyswordcloud` untouched until shared-crate extraction is earned.
3. **Stateless-Transport Rust Session Core:** Implement `ClientSession` (`core/src/client_session.rs`) decoupled from OS sockets so browser `WebSocket` (`web/src/net/wsTransport.ts`) feeds raw frames into WASM while browser `crypto.getRandomValues()` supplies CSPRNG IVs.
4. **Deterministic Offline Asset Pipeline & Gitignored Staging:** Decode `KOM` V.0.3, DirectX `.x`/`.y`, `KSM` v0x0200, and `KAC` v0x0100 offline via `tools/asset-pipeline/` into glTF 2.0 / GLB + JSON + SHA-256 `manifest.json` under gitignored `staging/assets/`, verified at load time by `web/src/scene/assetLoader.ts`.

### Options considered

- **Wrap `x2.exe` in Wine/WebAssembly emulation:** Rejected; unacceptable payload size, fragile DirectX 9 translation, and defeats clean-room portability.
- **Re-implement KNC DES/HMAC and 2.5D LineMap physics in TypeScript:** Rejected; high risk of wire-codec and floating-point physics drift versus `elsword-rust`.
- **Commit extracted GLBs directly to Git:** Rejected; bloats repository history and violates strict separation of proprietary game assets from clean-room client code.

## Consequences

### Positive

- Byte-exact KNC and `CKTDNUDP` `0x16`/`0x1a` parity with production `elsword-rust` verified in both native Rust and compiled WASM.
- Clean Git repository with zero proprietary binary blobs and deterministic SHA-256 integrity checks at browser load time.
- Full-corpus `KAC` v0x0100 decoding verified across `998/998` files (`35,912,497` keyframes, `0` errors).

### Negative / trade-offs

- Requires a local offline asset staging pass (`tools/asset-pipeline/`) against local KOG client data before running the full 3D browser client.
- Upstream protocol changes in `joyswordcloud` require following the manual sync procedure in [`PROVENANCE.md`](../PROVENANCE.md) until a shared workspace crate is extracted.

## Verification

- `cargo test --manifest-path core/Cargo.toml`: `9/9` passed (`2` unit + `7` parity tests in `core/tests/parity_suite.rs`).
- `npm --prefix web test`: `wasm-core.test.mjs` and `orientation-25d.test.mjs` pass against compiled `elsword_client_core.wasm`.
- Full-corpus Phase 0 binary audit documented in [`EVIDENCE_LEDGER.md`](../EVIDENCE_LEDGER.md) (`EV-001`–`EV-008`).

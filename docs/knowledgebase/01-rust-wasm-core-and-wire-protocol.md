<!-- [LAYER: UI] -->
# KB-01: Rust WASM Core, Wire Protocol & 2.5D Rail Physics

Deep reference for the pure-Rust `elsword-client-core` crate (`core/src/`), its WebAssembly browser bridge ([`coreBridge.ts`](../../web/src/wasm/coreBridge.ts)), and its WebSocket tunnel transport ([`wsTransport.ts`](../../web/src/net/wsTransport.ts)).

## 1. Dual-Target Compilation & Provenance

- **Crate:** `elsword-client-core` (`core/Cargo.toml`), compiled as `rlib` for native `cargo test` and `cdylib` (`wasm32-unknown-unknown`, `opt-level = "s"`, `lto = true`, `panic = "abort"`) for the browser runtime.
- **Upstream Mirror:** Eight core files are mirrored verbatim from `joyswordcloud @ 7402646` (`knc_security.rs`, `udp_relay/{protocol,combat_sync_decoder,combat_sync_encoder}.rs`, and `domain/{companion_nav,companion_nav_builder,companion_physics,companion_physics_step}.rs`) with only three documented `wasm32` divergences ([`PROVENANCE.md`](../PROVENANCE.md)).

## 2. Stateless-Transport KNC & UDP Wire Stack

- **KNC Security (`core/src/knc_security.rs`):** Implements DES-CBC + HMAC-MD5 frame encryption/decryption (`SA0` initial association and post-accept session keys). On `wasm32`, browser `crypto.getRandomValues()` supplies CSPRNG 8-byte IVs directly into `try_encrypt_frame`.
- **Client Session State Machine (`core/src/client_session.rs`):** Introduced in `aa9cb71` / `1247ca4` as a stateless-transport session core driving KNC TCP handshakes and UDP relay framing over browser WebSockets (`/v1/tcp-tunnel/:port` and `/v1/udp-tunnel/:port`).
- **UDP Combat Sync (`core/src/udp_relay/`):** Byte-exact `CKTDNUDP` `0x16`/`0x1a` half-float (`f32_to_f16_bits`) delta-encoded pose and combat synchronization batches.

## 3. Zero-Teleport 2.5D LineMap Rail Physics

- **Core Modules:** `core/src/domain/companion_nav.rs`, `companion_nav_builder.rs`, `companion_physics.rs`, `companion_physics_step.rs`, and `rail_physics.rs` (`2a8861e`).
- **Guarantees:**
  - Strictly follows curved and multi-tier 2.5D LineMap rail topology across Ruben Village and all 13 PvP arena stages.
  - Enforces hard stage wall containment and zero vertical/Z teleportation across segment transitions and multi-tier platform sweeps.
  - Validated in both native Rust (`parity_zero_teleport_and_stage_wall_containment`) and compiled WASM (`web/tests/wasm-core.test.mjs`, `web/tests/epic-npc-bot.test.mjs`).

## 4. Authoritative Combat, Combos & Aerial Juggle Engine

- **Core Modules:** `core/src/combat/{mod,combos,skills,hit_reaction,types}.rs`.
- **Capabilities (commits `0224bd4`, `1a519d9`, `8b45b7d`, `c6cd644`):**
  - Hero-aware combo chains (`Z`/`X` trees) and 2nd-job class-specific combo progressions (`Lord Knight`, `Wind Sneaker`, `Blade Master`, `Sakra Devanam`, `Blazing Heart`).
  - KOG Lua `SPEED_TIME` + `ANIM_SPEED` + `Bip01` locomotion along the 2.5D rail (zero standing-in-place attacks).
  - Authentic `RT_UP` / `RT_DOWN` / `RT_FLY` aerial launch, mid-air juggle (`DamageAirSmall`), single-bounce knockdown (`DamageAirDownLanding -> DamageDownFront -> DamageStandUpFront`), and tuned KD frequency.
  - Dynamic `SK_<id>` clip resolution with strict zero-fallback recovery guard.

## 5. Verification Anchors

- `cargo test --manifest-path core/Cargo.toml`: `9/9` passed (`2` unit + `7` parity tests).
- `npm --prefix web test`: `wasm-core.test.mjs` proves compiled `elsword_client_core.wasm` physics, UDP `0x16`/`0x1a` round-trips, 2nd-job combos, and `SPEED_TIME`/`ANIM_SPEED` locomotion.

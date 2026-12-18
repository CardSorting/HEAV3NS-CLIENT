<!-- [LAYER: UI] -->
# Shared Rust Core Provenance & Sync Procedure (Decision 03)

Per **EC-CLIENT-01 Decision 03**, `HEAV3NS-CLIENT` mirrors selected pure-Rust protocol and 2.5D physics modules from `joyswordcloud` (`elsword-rust`) for Phase 1 so `joyswordcloud` remains untouched until shared-crate extraction is earned.

## Source Provenance

- **Source Repository:** `git@github.com:CardSorting/JoySwordCloud.git`
- **Source Branch / Commit:** `main` @ `740264664ae4a1f138b168e4c08998906bb47ff5`
- **Mirror Date:** `2026-12-16`

| Source File (`elsword-rust/src/...`) | Mirrored Path (`core/src/...`) | Source SHA-256 | Divergence Status |
|---|---|---|---|
| `ui/knc_security.rs` | `knc_security.rs` | `5e970f5add4652c1a68d1bea300dfd243ecdb7ecc7335264486019df634fa16b` | **Divergence #1** (2 `#[cfg(not(target_arch = "wasm32"))]` attributes on `random_iv`/`random_ascii_key`) |
| `core/pvp/udp_relay/protocol.rs` | `udp_relay/protocol.rs` | `7144dc85d1b0b1fcdcd4dfbb938102a23a69add4899f6b83b3cd986ea5d9f596` | **Byte-for-byte identical** |
| `core/pvp/udp_relay/combat_sync_decoder.rs` | `udp_relay/combat_sync_decoder.rs` | `37b2e7a96844120cd6b61dc7faa26b91d9062417adcb29ab5570366c023ca541` | **Divergence #3** (server-only 12-line `validate_combat_sync_for_cheats` wrapper lines 913..924 omitted; all `0x16`/`0x1a` decoders verbatim) |
| `core/pvp/udp_relay/combat_sync_encoder.rs` | `udp_relay/combat_sync_encoder.rs` | `a5d878a79b2e6d1ae3e9cf0d991a74dcde63187dd378e388871b768cf9f7aa61` | **Divergence #2** (server-only `use super::router` & `impl UdpRelayEngine` lines 243..415 omitted; pure `0x16`/`0x1a` codecs verbatim) |
| `domain/companion_nav.rs` | `domain/companion_nav.rs` | `e81e79d6dddeea79ed530c25812ed502efd75dfc5ff4c046defd338b4f218496` | **Byte-for-byte identical** |
| `domain/companion_nav_builder.rs` | `domain/companion_nav_builder.rs` | `ec24a81c80357ecb58687f8164766a567feed28159143d3e3bd096d8b590ce9c` | **Byte-for-byte identical** |
| `domain/companion_physics.rs` | `domain/companion_physics.rs` | `2dc4780f6c5cb475c5a037350b3a3f3c80a4958b887eed27fd7d11d3150bdf2a` | **Byte-for-byte identical** |
| `domain/companion_physics_step.rs` | `domain/companion_physics_step.rs` | `b5988ffc8563201815d9184df9e31fb5a72f94147cfacc62517f1c607f0f0e6d` | **Byte-for-byte identical** |

## Documented `wasm32` Divergences

1. **Divergence #1 (`knc_security.rs`):** `random_iv()` and `random_ascii_key()` call `uuid::Uuid::new_v4()` (OS CSPRNG). Both helpers are gated with `#[cfg(not(target_arch = "wasm32"))]`; on `wasm32`, the browser host supplies CSPRNG 8-byte IVs via `crypto.getRandomValues()` directly to the verbatim `try_encrypt_frame(sa, iv, plaintext)` function.
2. **Divergence #2 (`udp_relay/combat_sync_encoder.rs`):** `impl UdpRelayEngine` (lines `243..415` of upstream) depends on server-only `router.rs` fanout state and is omitted. Lines `1..242` (`f32_to_f16_bits`, `UserSyncDeltaEncoder`, `encode_combat_sync_batch`) are preserved verbatim.

## Synchronization & Drift Guard Procedure

1. Never edit the mirrored algorithms independently in `HEAV3NS-CLIENT`. Protocol or physics fixes originate in `joyswordcloud`, then are re-mirrored by re-copying the files, re-applying only Divergences #1–#2, updating the commit + SHA-256 table above, and running `cargo test --test parity_suite`.
2. Automated parity suite (`core/tests/parity_suite.rs`) validates byte-exact KNC frame encryption/decryption, `KSerBuffer` BE/UTF-16LE encoding, `CKTDNUDP` `0x16`/`0x1a` round-trips, and `WorldLineMapGraph` + `CompanionKinematics` physics determinism.
3. Once Phase 1 succeeds and multi-zone Phase 2 begins, propose extracting these modules into a canonical shared workspace crate (`elsword-protocol-core`).

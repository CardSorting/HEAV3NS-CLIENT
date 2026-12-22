<!-- [LAYER: UI] -->
# Test Matrix & Verification Ledger (`HEAV3NS-CLIENT`)

Complete inventory of automated verification suites across Rust (`core/`), Python (`tools/asset-pipeline/`), and TypeScript/Node (`web/tests/`), with **Observed** baseline results recorded on `2026-12-18` against commit `579bbb1`.

## 1. Summary Baseline (Observed `2026-12-18`)

| Layer | Command | Observed Result | Notes |
|---|---|---|---|
| **Rust Core (`core/`)** | `cargo test --manifest-path core/Cargo.toml` | **9/9 passed** (`2` unit + `7` parity integration) | Zero failures; validates KNC SA0/DES, `KSerBuffer`, UDP `0x16`/`0x1a`, Ruben LineMap, combos, aerial juggle, and zero-teleport rail walls. |
| **Web Typecheck (`web/`)** | `npm --prefix web run typecheck` | **Passed (`tsc --noEmit` exit 0)** | Zero TypeScript errors across all `web/src/` modules. |
| **Web Unit & WASM Suites (`web/`)** | `npm --prefix web test` | **102/102 passed** (`4.88 s`) | Covers all 22 `*.test.mjs` suites including live compiled `elsword_client_core.wasm` integration tests. |
| **Python Asset Pipeline (`tools/asset-pipeline/`)** | `python -m unittest discover -s tools/asset-pipeline -p "test_*.py" -v` | **4/5 passed, 1 known drift** (`1.35 s`) | **Observed Discrepancy:** `test_staged_glbs_have_valid_glb_header_and_kac_clips` asserts `len(st_manifest["paths"]) == 3` (Phase 1 Elsword 3-path expectation), while staged assets now contain `8` hero paths (tracked in [`AUDIT-001`](reports/AUDIT-001-git-history-baseline-and-verification-ledger.md) & [`discovery.md`](roadmap/discovery.md)). |
| **Docs Governance (`bin/`)** | `node bin/docs-roll.mjs --check; node bin/docs-check.mjs .` | **Passed** | Verifies layer tags, link integrity, section contracts, indexes, and 100% Code-to-Doc ownership. |

## 2. Rust & Python Suites

| Suite File | Type | Verification Coverage |
|---|---|---|
| `core/tests/parity_suite.rs` | Rust Integration (`7` tests) | KNC SA0 handshake & roundtrip, `KSerBuffer` BE/UTF-16LE, UDP `0x16`/`0x1a` combat sync, Ruben Village 2.5D LineMap movement/jump, SwordMan combos/skills, aerial launch/juggle/knockdown physics, and zero-teleport stage wall containment. |
| `tools/asset-pipeline/test_pipeline.py` | Python `unittest` (`5` tests) | D3DX quaternion handedness/norm preservation, real DirectX MSZIP/TXT equipment parsing, real `Motion_Elsword_Field.x` KSM+KAC decode, synthetic KAC bitmask decoding, and staged GLB/manifest header validation. |

## 3. Web & WASM Test Suites (`web/tests/`)

| Suite File | Subsystem Under Test | Key Verified Invariants |
|---|---|---|
| `web/tests/camera-zoom.test.mjs` | Camera & PvP Lock | Optical FOV magnification bounds, critically damped spring convergence (zero overshoot), strict PvP FOV/distance lock, and zero visible zoom buttons. |
| `web/tests/cashshop-factory.test.mjs` | Cash Shop & Boutique | 6 archetypes across 23 KOG categories, K-Ching checkout/gifting/locker, 8-hero filtering, and mobile-first gacha boutique fitting room. |
| `web/tests/character-factory.test.mjs` | Character Modules & Audio | 8-hero registration (`5` PvP + `3` town-only), open/closed 9th-hero extensibility, zero cross-hero voice leakage, and exact Lua `SOUND_PLAY` cue timestamps. |
| `web/tests/character-shaders.test.mjs` | EC-ART-01 & Face Rig | Mesh role classification, matte anti-gloss cel invariants, shared shader uniforms, and `AnimeFaceRig` seam-welded normals + 8-hero blink state machine. |
| `web/tests/chat-bubbles.test.mjs` | IMVU Chat Bubbles | Message sanitization (160 code-point UTF-16 surrogate-safe cap), duplicate coalescing & burst rate guard, dynamic reading durations, bounded feed (`<=6`) & overhead stack (`<=3`), single-shot fade transitions, idle dimming, critically-damped 3D head tracking, teleport snap, sub-pixel dirty check, and edge-clamped `--tail-x` math. |
| `web/tests/speech-emoji.test.mjs` | Speech, Emoji & Replika Chat | Web Speech API interim/final transcript streaming, 160-code-point transcript merging, friendly error mapping & teardown, `:shortcode:` expansion, jumbo emoji-only detection, cursor-safe insertion, MRU recents, Replika `*roleplay*` formatting, 3D avatar reaction inference, contextual suggestion chips, and inline bubble reactions. |
| `web/tests/epic-npc-bot.test.mjs` | PvP Epic NPCs & Combat | 4 official Epic PvP NPCs (`Low`, `Edan`, `Lime`, `Penensio`), `EpicNpcBrain` LineMap pursuit/KO, 2.5D hitbox intersection, KOG hitstun/juggle/KD physics, and 13-arena zero-teleport wall containment. |
| `web/tests/equipment-effects.test.mjs` | 3D Gear & Atomic Swaps | `gear_manifest` v4 8-hero coverage, animated `.X` gear clips, additive glow meshes, particle emitters, Ara `Hair_1` regression guard, and atomic double-buffered zero-gap swaps. |
| `web/tests/fashion-stylist.test.mjs` | Zenith v6 Fashion Stylist | K-Means OKLab palettes, real GLB skin%, hair-hat guard, 7x7 silhouette register quarantine, >=78% harmony across 8 heroes x 5 strategies, pinning, Look History, and 8-lane Spicy Allure engine. |
| `web/tests/hero-skills-fx.test.mjs` | 8-Hero Skill FX Parity | 100% KOG icon/clip/voice parity, untextured FX rejection, Eve dual Moby/Remy drones & KSM 3D summons, and pure-melee Blazing Heart guard. |
| `web/tests/hud-factory.test.mjs` | 9-Widget HUD Factory | Modular widget instantiation, `HudEventBus` pub/sub synchronization, and HUD state parity. |
| `web/tests/idle-animation-invariants.test.mjs` | Idle Loop Integrity | Enforces loop-closed KOG Wait/LobbyWait clips across all 8 heroes (prevents `0.033s`/`0.1s` bind-stub regressions). |
| `web/tests/idle-poses.test.mjs` | Swappable Idle Poses | 8-hero pose factory registration, radial pose halo selection, and clean pose switching. |
| `web/tests/inventory-equip.test.mjs` | Inventory & Paperdoll | Combat Equipment vs Avatar Costume layer separation, 8-slot accessory resolution, and desktop/mobile equip/unequip flows. |
| `web/tests/lobby-state.test.mjs` | Character Lobby | Lv.65 2nd-class creation, select/delete lifecycle, and 16-slot character cap across all 8 iconic heroes. |
| `web/tests/mobile-controls.test.mjs` | Mobile & Input Locks | Circular clear-glass joystick math, virtual D-pad dash/jump parity, Skill Page combat input block, and Aisha/Chung/Eve visual-only combat lock. |
| `web/tests/mobile-skill-tree.test.mjs` | Mobile Skill Deck | Slot-first PvP Skill Deck filtering, `targetSlotIndex` binding, and 7-shape SVG 2.5D action diagrams. |
| `web/tests/orientation-25d.test.mjs` | 2.5D Rail Orientation | Exact local `+X` forward axis alignment along flat and curved Ruben Village LineMap segments. |
| `web/tests/pvp-arena.test.mjs` | PvP Arenas & Queue | 12 Season 2 arenas + Training Room GLB/LineMap integrity, 3-map veto cap, `/v1/pvp/arena/*` client + offline fallback, and strict showcase-hero PvP queue block. |
| `web/tests/release-policy.test.mjs` | Initial-Release PvP Lock | Enforces `ADR-0009` (`INITIAL_RELEASE_POLICY`): disables Z/X attacks, skill activation, awakening, and PvP queue across all 8 heroes while preserving walk/dash/jump locomotion. |
| `web/tests/rendering-system.test.mjs` | EC-ART-01 Rendering | Adaptive desktop/tablet/mobile-lite quality profiles, texel-snapped shadows, `mesh_m1` filtering, world batching, deterministic shader cache keys, and bounded `SlashTraceRibbon`. |
| `web/tests/secondary-spring-physics.test.mjs` | Anisotropic Physics v3 | C1-smooth anisotropic multi-bounce, 100G saturation, exact `inverseBindMatrices` zero cross-axis roll (`det(S) === 1.0`), 30/60/120 FPS convergence (<0.25 deg), and zero drift over 1,000 frames. |
| `web/tests/showcase-framing.test.mjs` | Responsive Framing & Lock | 5-viewport Lobby & Cash Shop 3D frustum safe-rect containment, kinetic touch drag-to-scroll inertia, and strict mobile landscape-only lock. |
| `web/tests/skill-factory.test.mjs` | Curated 80-Skill Factory | KOG `XMeshPlayer` timeline interpolation, 10-skill packages across all 8 iconic heroes (80 unique skills, zero 300MP wipes or clones), and binary GLB + FX handler zero-fallback check. |
| `web/tests/splash-lazy-loading.test.mjs` | Boot Splash & Lazy Assets | Zero-FOUC `#el-splash` shell & monotonic weighted stages, error recovery, `LazyAssetManager` deduplication/retry/idle-priority scheduling, lazy HUD images, and per-hero lazy `SkillFxManager` GLB loading. |
| `web/tests/wasm-core.test.mjs` | Compiled WASM Integration | Compiled `elsword_client_core.wasm` LineMap physics, UDP `0x16`/`0x1a` codec, 2nd-job combo chains, `SK_<id>` zero-fallback guard, and KOG `SPEED_TIME` + `ANIM_SPEED` locomotion. |
| `web/tests/worlds-catalog.test.mjs` | Restored Worlds Catalog | Validates `staging/assets/worlds_manifest.json` (8 Towns, 7 Rest Areas, Velder Ship to Hamel, 3D Guild Hall; zero skipped meshes, valid GLB/LineMap/minimap files), 16-world bidirectional warp graph & strict inset/tangent invariants, `WorldGroundConformer`, and compiled-WASM zero fall-through across all 17 worlds. |
| `web/tests/world-bgm.test.mjs` | Town & Zone BGM Engine | Validates all 11 original Lyria 4 MP3 tracks on disk (`ID3`/MPEG headers), zone-to-track resolution across all 17 worlds + Lobby + Story Rooms, seamless playback across paired town/rest gates, smooth dual-deck crossfades, mute/volume controls, and leak-free teardown. |
| `web/tests/world-effects.test.mjs` | HEAV3NS Lore Town Banners & Signpost Filter | Validates all 11 bespoke `/banners/*.webp` HEAV3NS lore billboards, pennants, emblems, posters, and vault signs across 14 legacy material overrides, safe `WorldBannerReplacer` matching/disposal, and surgical `isVillageSignpostMesh()` omission of obsolete village directional signposts without affecting buildings, fences, or lore billboards. |
| `web/tests/heav3ns-identity.test.mjs` | HEAV3NS Brand Identity, Audio, Sky, Portraits & Social Suite | Validates `brandIdentity.ts` (all 16 worlds, 8 heroes, 3 NPCs, `sanitizeBrandText`), on-disk WebP presence (`4` sky domes, `5` zone postcards, `11` painted bust portraits), `UiSfxPlayer` (13 cues) & `BiomeAmbiencePlayer` (9 biomes), `AtmosphereEngine` presets/weather, `PhotoModeState` clamping, `H3LOOK1.*` Lookbook codec tamper rejection, and Astral Card (`J`) / Jukebox removal guards. |
| `web/tests/title-menu.test.mjs` | Blue Archive–Inspired Title Menu | Validates `#el-title-menu` shell ordering (between Splash and Lobby), bespoke daylight sky WebP assets on disk, `TitleMenuController` open/scene-switch/roster/server/start lifecycle, and zero legacy brand leaks. |
| `web/tests/town-npcs-guild-sparring.test.mjs` | Town NPCs, Guild & Sparring | Validates `town_npcs_manifest.json` (38 animated 3D NPCs, 98 placements, 72 OGG voices, zero untextured fallbacks), `GuildState` (`GuildData.lua` Honor EXP curve, 6-tier KNC ranks, Guild Skills, Guild Board & Chat), and `SparringRoomState` (custom room creation, passwords, teams, Epic NPC partners, 13 stages). |
| `web/tests/companions.test.mjs` | Restored Pets & Mounts | Validates `companions_manifest.json` (5 animated 3D Riding Mounts with `Saddle_Dummy01` + raycast saddle cushion `seatTopY` + zero-hover `seatOffsetY = 0` + fore/aft `seatOffsetX`, 54 animated 3D Pets across KSM + DirectX `xof` + `.xet` variants, 8 hero `Ride_1` KAC packs + true pelvis-underside `seat_bottom_y`, 59 crisp `128×128` crystal-free anime portrait PNGs & 56 OGG SFX, zero fallbacks, zero companion skill FX overlays), **strict Item Mall ownership gating (`0` unlocked at start, permanent unlock on Item Mall purchase/claim)**, **all-40-pair (8 heroes × 5 mounts) live Three.js zero-hover (`[-2.5cm, +2.8cm]`) & zero-torso-clipping proof**, Weightless Pet Radial Emote Halo parity, **Anime Gacha Large-Icon Companions Gallery locked/owned zero-stats & `.comp-window` CSS hidden-default guard**, and competitive PvP mount lock. |
| `web/tests/live-server-proof.mjs` | Live Server E2E Proof | Standalone integration proof script validating live WebSocket tunnel connectivity against local `elsword-rust` on `127.0.0.1:8080`. |

<!-- [LAYER: UI] -->
# Code-to-Doc Ownership Map (`HEAV3NS-CLIENT`)

Deterministic module-to-documentation ownership matrix enforced by [`bin/docs-check.mjs`](../bin/docs-check.mjs). Every source module under `core/src/`, `tools/asset-pipeline/`, `web/src/`, and `bin/` MUST appear in this ledger.

## 1. Rust WASM & Protocol Core (`core/src/`)

| Module | Primary Documentation | Related ADRs / Specs |
|---|---|---|
| `core/src/lib.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `core/src/client_session.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `core/src/knc_security.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`PROVENANCE.md`](PROVENANCE.md) |
| `core/src/udp_relay/mod.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`PROVENANCE.md`](PROVENANCE.md) |
| `core/src/udp_relay/protocol.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`PROVENANCE.md`](PROVENANCE.md) |
| `core/src/udp_relay/combat_sync_decoder.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`PROVENANCE.md`](PROVENANCE.md) |
| `core/src/udp_relay/combat_sync_encoder.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`PROVENANCE.md`](PROVENANCE.md) |
| `core/src/domain/mod.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`PROVENANCE.md`](PROVENANCE.md) |
| `core/src/domain/companion_nav.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`PROVENANCE.md`](PROVENANCE.md) |
| `core/src/domain/companion_nav_builder.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`PROVENANCE.md`](PROVENANCE.md) |
| `core/src/domain/companion_physics.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`PROVENANCE.md`](PROVENANCE.md) |
| `core/src/domain/companion_physics_step.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`PROVENANCE.md`](PROVENANCE.md) |
| `core/src/domain/rail_physics.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) · [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `core/src/combat/mod.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `core/src/combat/combos.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `core/src/combat/skills.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `core/src/combat/hit_reaction.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `core/src/combat/types.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `core/src/dungeon/mod.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `core/src/dungeon/types.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `core/src/dungeon/hitbox.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `core/src/dungeon/queue.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `core/src/dungeon/progression.rs` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |

## 2. Offline Asset Pipeline (`tools/asset-pipeline/`)

| Module | Primary Documentation | Related ADRs / Specs |
|---|---|---|
| `tools/asset-pipeline/kom.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`EVIDENCE_LEDGER.md`](EVIDENCE_LEDGER.md) |
| `tools/asset-pipeline/directx_x.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`EVIDENCE_LEDGER.md`](EVIDENCE_LEDGER.md) · [`PM-001`](post-mortems/PM-001-kom-idle-stubs-and-mesh-winding-alpha-defects.md) |
| `tools/asset-pipeline/ksm.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`EVIDENCE_LEDGER.md`](EVIDENCE_LEDGER.md) |
| `tools/asset-pipeline/kac.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`KAC_SPECIFICATION.md`](KAC_SPECIFICATION.md) |
| `tools/asset-pipeline/glb_writer.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) · [`PM-001`](post-mortems/PM-001-kom-idle-stubs-and-mesh-winding-alpha-defects.md) |
| `tools/asset-pipeline/kog_fx_parser.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `tools/asset-pipeline/build_phase1_assets.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`PB-001`](playbooks/PB-001-local-build-wasm-and-asset-staging.md) |
| `tools/asset-pipeline/lobby_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`PM-001`](post-mortems/PM-001-kom-idle-stubs-and-mesh-winding-alpha-defects.md) |
| `tools/asset-pipeline/ui_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `tools/asset-pipeline/skill_tree_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `tools/asset-pipeline/skill_fx_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `tools/asset-pipeline/hero_fx_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `tools/asset-pipeline/combat_framedata_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `tools/asset-pipeline/pvp_arena_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `tools/asset-pipeline/sparring_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `tools/asset-pipeline/world_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `tools/asset-pipeline/town_npc_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `tools/asset-pipeline/pet_mount_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `tools/asset-pipeline/epic_npc_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `tools/asset-pipeline/gear_mesh_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) · [`PM-001`](post-mortems/PM-001-kom-idle-stubs-and-mesh-winding-alpha-defects.md) |
| `tools/asset-pipeline/dungeon_equip_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `tools/asset-pipeline/dungeon_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `tools/asset-pipeline/test_dungeon_pipeline.py` | [`TEST_MATRIX.md`](TEST_MATRIX.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `tools/asset-pipeline/crystal_filler_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `tools/asset-pipeline/cashshop_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `tools/asset-pipeline/cashshop_icon_batches.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `tools/asset-pipeline/fashion_style_indexer.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `tools/asset-pipeline/pose_extractor.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `tools/asset-pipeline/class_combos_registry.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `tools/asset-pipeline/pvp_skill_curation.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `tools/asset-pipeline/recovered_skills_registry.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `tools/asset-pipeline/audit_cashshop_meshes.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`PM-001`](post-mortems/PM-001-kom-idle-stubs-and-mesh-winding-alpha-defects.md) |
| `tools/asset-pipeline/audit_poses.py` | [`KB-02`](knowledgebase/02-offline-asset-pipeline-and-formats.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |

## 3. Web Client Core, Scene, Rendering & Physics (`web/src/`)

| Module | Primary Documentation | Related ADRs / Post-Mortems |
|---|---|---|
| `web/src/main.ts` | [`ARCHITECTURE.md`](ARCHITECTURE.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) · [`ADR-0009`](adr/ADR-0009-initial-release-pvp-and-combat-disabled.md) |
| `web/src/releaseConfig.ts` | [`PVP_COMBAT_AND_PHYSICS_SPEC.md`](PVP_COMBAT_AND_PHYSICS_SPEC.md) | [`ADR-0009`](adr/ADR-0009-initial-release-pvp-and-combat-disabled.md) |
| `web/src/wasm/coreBridge.ts` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/net/wsTransport.ts` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/net/onlineServiceClient.ts` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/net/worldInstanceClient.ts` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/net/onlineSyncBridge.ts` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/net/authErrors.ts` | [`KB-01`](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/net/iapBridge.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/net/cdnAssetUrl.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/net/cacheBuster.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/vite-env.d.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/audio/skillAudio.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/audio/dungeonAudio.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/audio/worldBgm.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) · [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/audio/uiSfx.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/audio/wishAudioSynth.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/audio/biomeAmbience.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/audio/companionAudio.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/branding/brandIdentity.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/branding/astralLore.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/branding/ambientPresence.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/icons/celestialStarterIcons.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/icons/npcRoleEmblems.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/scene/atmosphereEngine.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/scene/renderer.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/scene/assetLoader.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/scene/lazyAssetManager.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/scene/characterShaders.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/scene/animeFaceRig.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/scene/secondarySpringPhysics.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/scene/equipmentVisuals.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) · [`PM-001`](post-mortems/PM-001-kom-idle-stubs-and-mesh-winding-alpha-defects.md) |
| `web/src/scene/equipmentEffects.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/scene/skillFxManager.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/scene/slashTrace.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/scene/worldGroundConformer.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/scene/companionManager.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) · [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/scene/worldPortals.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/scene/worldEffects.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/scene/townNpcManager.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/scene/remotePlayerManager.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/scene/dungeonMobRenderer.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/scene/cameraZoom.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/scene/showcaseFraming.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/scene/orientation.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/scene/rendering/environmentBuilder.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/scene/rendering/lightingRig.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/scene/rendering/qualityProfile.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/scene/rendering/renderTelemetry.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |

## 4. Characters, Skills, PvP & Epic NPCs (`web/src/{characters,skills,pvp}/`)

| Module | Primary Documentation | Related ADRs / Post-Mortems |
|---|---|---|
| `web/src/characters/baseCharacter.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/characters/characterFactory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/characters/characterModules.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/characters/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/characters/classes/classFactory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/characters/classes/index.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/characters/classes/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/characters/heroes/aishaHero.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/characters/heroes/araHero.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/characters/heroes/chungHero.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/characters/heroes/elesisHero.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/characters/heroes/elswordHero.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/characters/heroes/eveHero.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/characters/heroes/index.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/characters/heroes/ravenHero.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/characters/heroes/renaHero.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/skills/classSkillFactory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/skills/dynamicSkillRotator.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/skills/kogCurves.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/skills/persistentBuffs.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/skills/skillRegistry.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/skills/skillTreeState.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/skills/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/skills/unifiedSkillDeckRenderer.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/skills/packages/curatedPvpPackages.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/skills/packages/skillPackageFactory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/skills/handlers/aishaHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/skills/handlers/araHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/skills/handlers/baseHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/skills/handlers/chungHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/skills/handlers/classComboFxFactory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/skills/handlers/elesisHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/skills/handlers/eveHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/skills/handlers/heroFxCommon.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/skills/handlers/knightHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/skills/handlers/ravenHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/skills/handlers/recoveredSecondJobHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/skills/handlers/renaHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/skills/handlers/swordmanHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/pvp/combatFrameData.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/pvp/combatHitbox.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/pvp/damageNumbers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/pvp/pvpQueueClient.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/pvp/pvpQueueRenderer.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/pvp/pvpState.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/pvp/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/pvp/epicNpc/epicNpcBrain.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/pvp/epicNpc/epicNpcRenderer.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/pvp/epicNpc/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/dungeons/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/dungeons/dungeonHitbox.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/dungeons/dungeonMobBrain.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/dungeons/dungeonRuntime.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/dungeons/dungeonQueueState.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/dungeons/dungeonQueueClient.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/dungeons/dungeonLazyLoader.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/dungeons/dungeonWorldMapLayout.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/dungeons/factories/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/dungeons/factories/baseDungeonHandler.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/dungeons/factories/regionDungeonHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/dungeons/factories/dungeonFactory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |

## 5. Cash Shop, Inventory, Lobby, Poses, HUD & Input (`web/src/{cashshop,inventory,lobby,poses,hud,input,ui}/`)

| Module | Primary Documentation | Related ADRs / Post-Mortems |
|---|---|---|
| `web/src/cashshop/cashShopFactory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/cashshop/cashShopRenderer.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/cashshop/cashShopState.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/cashshop/lookbookCodes.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/cashshop/itemHandlers.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/cashshop/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/cashshop/styling/beamOptimizer.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/cashshop/styling/colorTheory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/cashshop/styling/fashionStylistFactory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/cashshop/styling/profileCatalog.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/cashshop/styling/strategies.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/cashshop/styling/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/inventory/inventoryRenderer.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/inventory/inventoryState.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/inventory/starterCostumes.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/inventory/mobileInventoryRenderer.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/inventory/slotResolver.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/inventory/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/lobby/lobbyRenderer.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/lobby/lobbyStage3d.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/lobby/lobbyState.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/lobby/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/poses/idlePoseController.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/poses/index.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/poses/poseFactory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/poses/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/hud/chatBubbleEngine.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/hud/emojiCatalog.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/hud/replikaChatFeatures.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/hud/speechToText.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/hud/hudEventBus.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/hud/hudWidgetFactory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/hud/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/hud/widgets/combatOverlayWidgets.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/hud/widgets/hotbarWidgets.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) · [`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md) |
| `web/src/hud/widgets/statusPlateWidget.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/hud/widgets/utilityWidgets.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/input/inputController.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/input/touchControls.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/cashShopUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/ui/elswordHud.css` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/elswordHud.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/inventoryUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/ui/lobbyUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/pageTransitions.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/posePickerUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/pvpUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/ui/skillTreeUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/splashScreen.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/titleMenu.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/titleAuthModal.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/topUpModal.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/touchDragScroll.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/worldMapUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/ui/dungeonUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0010`](adr/ADR-0010-singular-difficulty-dungeons-mobs-and-hitbox-parity.md) |
| `web/src/ui/npcDialogUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/guildUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/companionUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/petEmotePopoverUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/mountPosePopoverUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/photo/photoModeState.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/photoModeUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/wishUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/gacha/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/gacha/gachaMath.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/gacha/economyLedger.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/gacha/bannerCatalog.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/gacha/factories/tierClassifierFactory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/gacha/factories/bannerPoolFactory.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/gacha/gachaEngine.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/gacha/wishRitualCanvas.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/gacha/wishAtmosphereCanvas.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/gacha/wishRenderer.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0004`](adr/ADR-0004-atomic-equipment-swaps-and-zenith-v6-fashion-stylist.md) |
| `web/src/ui/nowPlayingToast.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/ui/commandPalette.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/companions/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/companions/companionState.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/companions/companion3DStage.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) · [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) · [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/companions/mountSeating.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/ui/sparringUi.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/npcs/types.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/guild/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/guild/guildState.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/sparring/types.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/sparring/sparringRoomState.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0003`](adr/ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) |
| `web/src/sparring/sparringRoom3DStage.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0002`](adr/ADR-0002-graphic-novel-cel-rendering-and-anisotropic-secondary-physics.md) |
| `web/src/sparring/roleplayEngine.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/sparring/storyInviteCard.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/worlds/types.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/worlds/worldAtlasLayout.ts` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) | [`ADR-0005`](adr/ADR-0005-mobile-first-landscape-hud-and-modular-factories.md) |
| `web/src/worlds/worldCatalogState.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |
| `web/src/worlds/worldGraph.ts` | [`KB-03`](knowledgebase/03-rendering-physics-and-character-pipeline.md) | [`ADR-0001`](adr/ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) |

## 6. Governance & Documentation Tooling (`bin/`)

| Script | Primary Documentation | Purpose |
|---|---|---|
| `bin/docs-check.mjs` | [`DOCS_GUIDE.md`](DOCS_GUIDE.md) · [`PB-002`](playbooks/PB-002-verification-gates-and-docs-governance.md) | Enforces `<!-- [LAYER: UI] -->` headers, relative link integrity, section contracts, index completeness, and 100% Code-to-Doc ownership |
| `bin/docs-roll.mjs` | [`DOCS_GUIDE.md`](DOCS_GUIDE.md) · [`PB-002`](playbooks/PB-002-verification-gates-and-docs-governance.md) | Deterministically synchronizes `<!-- AUTOROLL:START/END -->` blocks in `CHANGELOG.md`, `ROADMAP.md`, and slice/horizon indexes |
| `bin/mobile-package.mjs` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) · [`PB-002`](playbooks/PB-002-verification-gates-and-docs-governance.md) | Validates Capacitor 7 mobile packaging, `<180 MB` embedded `web/dist` cap, cross-repo 7-SKU parity, iOS StoreKit 2/`PrivacyInfo.xcprivacy`, and Android Play Billing v7 (`targetSdk 35`) compliance |
| `bin/sync-r2-assets.mjs` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) · [`PB-002`](playbooks/PB-002-verification-gates-and-docs-governance.md) | Concurrent SHA-256-cached Cloudflare R2 asset uploader offloading heavy `web/public/` media (`audio/`, `gacha/`, `dungeons/`, `postcards/`, `cashshop/`, `banners/`, `portraits/`, `sky/`, `worlds/`) into `heav3ns-r2-public` |
| `bin/deploy-client.mjs` | [`KB-04`](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) · [`PB-002`](playbooks/PB-002-verification-gates-and-docs-governance.md) | Non-interactive production build, mobile compliance check, and unified single-origin Cloudflare Workers deploy (`https://play.onjoysword.top`) |

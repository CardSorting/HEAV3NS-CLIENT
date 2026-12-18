<!-- [LAYER: UI] -->
# Regression Guard Matrix (`HEAV3NS-CLIENT`)

Authoritative anti-regression contract cataloging every hard invariant established across the **80-commit** git history (`1d516ed`..`579bbb1`). Before modifying any subsystem, engineers and coding agents MUST verify that none of these `28` guards (`RG-001`–`RG-028`) are weakened.

## 1. Asset Compilation, Meshes & Equipment Guards (`RG-001`–`RG-006`)

| ID | Hard Invariant (Never Regress) | Origin Commit(s) | Owning Code | Automated Test Guard |
|---|---|---|---|---|
| **RG-001** | All 8 heroes use loop-closed KOG `Common Wait`/`LobbyWait` idle clips (`>= 0.5s`), never `0.033s`/`0.1s` `Wait2` bind stubs | `0b9a488`, `e456350` | `tools/asset-pipeline/lobby_extractor.py` | `web/tests/idle-animation-invariants.test.mjs` |
| **RG-002** | DirectX `.x` -> GLB export normalizes inside-out winding, negative-scale `BlackEdge` outlines, UV wrapping & per-hero `MODEL_NAME`/`SCALE_ROTATE` | `8ab8fb8` | `tools/asset-pipeline/glb_writer.py`, `gear_mesh_extractor.py` | `tools/asset-pipeline/audit_cashshop_meshes.py` |
| **RG-003** | Multi-submesh outfits carry per-submesh `inverseBindMatrices`, sanitized TGA alpha/UVs, `coveredParts`, and embedded `.X` gear animations | `23150d3`, `c1c7b85` | `tools/asset-pipeline/gear_mesh_extractor.py`, `web/src/scene/equipmentVisuals.ts` | `web/tests/equipment-effects.test.mjs` |
| **RG-004** | `resolveDefaultBodyPartName` ignores skeleton `Bone` nodes (e.g., Ara `Hair` bone) to resolve true `SkinnedMesh` (`Hair_1`) and linked outline | `579bbb1` | `web/src/scene/equipmentVisuals.ts` | `web/tests/equipment-effects.test.mjs` |
| **RG-005** | Atomic double-buffered equipment swaps guarantee ZERO missing-asset frames during equip, rapid re-equip, and synchronous unequip | `579bbb1` | `web/src/scene/equipmentVisuals.ts` | `web/tests/equipment-effects.test.mjs` |
| **RG-006** | Combat Equipment and Avatar Costume paperdoll layers remain strictly separated across 8-slot accessory resolution | `63bcce1`, `579bbb1` | `web/src/inventory/inventoryState.ts`, `slotResolver.ts` | `web/tests/inventory-equip.test.mjs` |

## 2. Skill FX, Summons, Audio & Roster Guards (`RG-007`–`RG-012`)

| ID | Hard Invariant (Never Regress) | Origin Commit(s) | Owning Code | Automated Test Guard |
|---|---|---|---|---|
| **RG-007** | Blank untextured skill FX meshes and baked DirectX hitbox cubes are strictly rejected at export and runtime | `b1acd5b`, `64097b4` | `tools/asset-pipeline/hero_fx_extractor.py`, `web/src/scene/skillFxManager.ts` | `web/tests/hero-skills-fx.test.mjs` |
| **RG-008** | Elsword weapon `SlashTrace` ribbons are disabled on non-blade heroes (`Eve`, `Chung`, `Aisha`, `Rena`) | `f884fa1` | `web/src/scene/skillFxManager.ts`, `web/src/characters/characterModules.ts` | `web/tests/hero-skills-fx.test.mjs` |
| **RG-009** | Eve renders dual `Moby`/`Remy` drones and decoded `KSM` 3D animated `Century`, `Blader`, `Guardian` summons with cel shading | `f884fa1`, `cec4049`, `d24418e` | `tools/asset-pipeline/ksm.py`, `web/src/skills/handlers/eveHandlers.ts` | `web/tests/hero-skills-fx.test.mjs` |
| **RG-010** | Blazing Heart `X`/`XX`/`XXX`/`XZ`/`XZZZ`/`DashZ` combos remain pure melee per `ELESIS_KNIGHT.lua` | `71721ad` | `web/src/skills/handlers/classComboFxFactory.ts` | `web/tests/hero-skills-fx.test.mjs` |
| **RG-011** | `SkillAudioPlayer` fires exact KOG Lua `SOUND_PLAY` cues ONCE per timestamp with ZERO skill voicelines on Z/X attacks and ZERO cross-hero voice leakage | `f0860f4` | `web/src/audio/skillAudio.ts`, `tools/asset-pipeline/lobby_extractor.py` | `web/tests/character-factory.test.mjs` |
| **RG-012** | All 8 iconic heroes enforce curated 10-skill packages (`80/80` unique skills verified in binary GLBs + FX handlers, ZERO 300MP wipes/clones/bloat, ZERO fallback) | `4f8729a`, `830571c` | `web/src/skills/packages/curatedPvpPackages.ts`, `skillPackageFactory.ts` | `web/tests/skill-factory.test.mjs` · `wasm-core.test.mjs` |

## 3. PvP Combat, 2.5D LineMap Physics & Competitive Isolation Guards (`RG-013`–`RG-016`)

| ID | Hard Invariant (Never Regress) | Origin Commit(s) | Owning Code | Automated Test Guard |
|---|---|---|---|---|
| **RG-013** | All 13 PvP arena stages enforce ZERO vertical/Z rail teleportation and strict hard stage wall containment in BOTH compiled WASM and `EpicNpcBrain` | `2a8861e` | `core/src/domain/rail_physics.rs`, `web/src/pvp/epicNpc/epicNpcBrain.ts` | `core/tests/parity_suite.rs` · `web/tests/epic-npc-bot.test.mjs` |
| **RG-014** | Authentic KOG hitstun (`Damage*`), hitstop, anti-slide pushbox, `RT_UP`/`RT_FLY` aerial juggle (`DamageAirSmall`), single-bounce knockdown & tuned grounded KD frequency hold in WASM + Epic NPCs | `c70578c`, `8b45b7d`, `3522c44`, `c6cd644` | `core/src/combat/hit_reaction.rs`, `web/src/pvp/combatFrameData.ts`, `epicNpcBrain.ts` | `core/tests/parity_suite.rs` · `web/tests/epic-npc-bot.test.mjs` |
| **RG-015** | PvP hard-locks canonical camera FOV & distance and rejects all wheel/trackpad/pinch zoom mutations with zero visible zoom buttons | `e1d331a` | `web/src/scene/cameraZoom.ts` | `web/tests/camera-zoom.test.mjs` |
| **RG-016** | `Aisha (EM)`, `Chung (IP)`, and `Eve (CN)` remain town-only showcase heroes with strict Z/X, skill, awakening, and PvP queue/smuggling locks | `830571c` | `web/src/pvp/pvpState.ts`, `web/src/input/inputController.ts` | `web/tests/pvp-arena.test.mjs` · `web/tests/mobile-controls.test.mjs` |

## 4. Mobile UX, Input Isolation & Frustum Framing Guards (`RG-017`–`RG-019`, `RG-028`)

| ID | Hard Invariant (Never Regress) | Origin Commit(s) | Owning Code | Automated Test Guard |
|---|---|---|---|---|
| **RG-017** | Opening the Skill Page strictly blocks skills, attacks, awakening, and movement inputs (`InputController`) | `595cc68` | `web/src/input/inputController.ts`, `web/src/ui/skillTreeUi.ts` | `web/tests/mobile-controls.test.mjs` |
| **RG-018** | Mobile HUD renders zero duplicate bottom skill bars and enforces strict mobile landscape-only orientation lock with zero bypasses | `6b47816`, `e0d0b97` | `web/src/ui/elswordHud.css`, `web/src/hud/widgets/hotbarWidgets.ts` | `web/tests/showcase-framing.test.mjs` · `web/tests/mobile-skill-tree.test.mjs` |
| **RG-019** | Lobby (Select & Create) and Cash Shop Boutique 3D frustums keep full hero strictly inside `safeRect` across all 5 viewports with zero head/foot/drawer overlap | `33c88e8`, `2b59214` | `web/src/scene/showcaseFraming.ts`, `web/src/lobby/lobbyStage3d.ts` | `web/tests/showcase-framing.test.mjs` |
| **RG-028** | Character Status (`U`) menu and hotkey remain removed to keep HUD uncluttered | `075d8b9` | `web/src/hud/widgets/statusPlateWidget.ts`, `web/src/input/inputController.ts` | `web/tests/hud-factory.test.mjs` |

## 5. EC-ART-01 Rendering, Secondary Physics, Stylist & Protocol Guards (`RG-020`–`RG-027`)

| ID | Hard Invariant (Never Regress) | Origin Commit(s) | Owning Code | Automated Test Guard |
|---|---|---|---|---|
| **RG-020** | Matte anime cel presets (`face`/`hair`/`body`/`weapon`/`accessory`) enforce anti-gloss bounds and share deterministic `customProgramCacheKey` | `92eca86`, `6611047` | `web/src/scene/characterShaders.ts` | `web/tests/character-shaders.test.mjs` · `web/tests/rendering-system.test.mjs` |
| **RG-021** | Shadow targets snap to exact light-space integer texels, `mesh_m1` dummies are filtered, and static world meshes batch cleanly | `6611047` | `web/src/scene/rendering/lightingRig.ts`, `environmentBuilder.ts` | `web/tests/rendering-system.test.mjs` |
| **RG-022** | `SlashTraceRibbon` recycles pre-allocated samples across sustained combat ticks without unbounded memory growth | `5414d34`, `6611047` | `web/src/scene/slashTrace.ts` | `web/tests/rendering-system.test.mjs` |
| **RG-023** | `AnimeFaceRig` applies seam-welded ellipsoidal face normals across all 8 hero profiles with organic blink state machine | `dd39b37` | `web/src/scene/animeFaceRig.ts` | `web/tests/character-shaders.test.mjs` |
| **RG-024** | Anisotropic Secondary Physics v3 preserves `det(S) === 1.0`, `0.000 cm` cross-axis roll (`Rena Bone13`, `Ara Bone09`), `100G` saturation, `< 0.25 deg` convergence across `30/60/120 FPS`, and bit-exact zero drift over `1,000` frames | `bae665b` | `web/src/scene/secondarySpringPhysics.ts` | `web/tests/secondary-spring-physics.test.mjs` |
| **RG-025** | Zenith v6 Fashion Stylist enforces zero index drift, `>= 78%` harmony across 8 heroes x 5 strategies, zero novelty leaks, zero slot collisions, hair-hat guard, Paperdoll pinning & Look History | `21ebdd3`, `63ebf3d`, `e311dee` | `web/src/cashshop/styling/`, `tools/asset-pipeline/fashion_style_indexer.py` | `web/tests/fashion-stylist.test.mjs` |
| **RG-026** | Mirrored KNC SA0/DES-CBC/HMAC-MD5 and `CKTDNUDP` `0x16`/`0x1a` wire codecs stay byte-exact with `joyswordcloud @ 7402646` | `1d516ed`, `aa9cb71` | `core/src/knc_security.rs`, `core/src/udp_relay/` | `core/tests/parity_suite.rs` · `web/tests/wasm-core.test.mjs` |
| **RG-027** | 2.5D character yaw aligns local `+X` forward strictly along flat and curved LineMap rail tangents | `7f07775` | `web/src/scene/orientation.ts` | `web/tests/orientation-25d.test.mjs` |

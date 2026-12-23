<!-- [LAYER: UI] -->
# ADR-0010: Singular-Difficulty Dungeons, KSM Binary Hitboxes & Dungeon Queue Parity

- **Status**: Accepted
- **Date**: 2026-12-22
- **Deciders**: Product Owner & HEAV3NS-CLIENT Engineering
- **Related work**: [`ADR-0001`](ADR-0001-browser-native-wasm-core-and-offline-glb-pipeline.md) · [`ADR-0003`](ADR-0003-five-fighter-pvp-roster-and-zero-teleport-25d-combat.md) · [`ADR-0009`](ADR-0009-initial-release-pvp-and-combat-disabled.md) · `tools/asset-pipeline/dungeon_extractor.py` · `core/src/dungeon/` · `web/src/dungeons/`

## Status

Accepted — authoritative architecture for restored browser-native Elsword PvE Dungeons in **HEAV3NS-CLIENT**.

## Context

`JoySwordCloud` contains `227` legacy dungeon script rows split across `Normal`, `Hard`, `Expert` (Very Hard), `Common`, and `Hell` difficulty tiers across 8 Elrios continents plus Secret Dungeons, Henir's Time and Space, and Gate of Darkness. Maintaining separate Normal/Hard/Very Hard queues fragments matchmaking and duplicates stage graphs, while earlier TSV-based parsers missed Sander's multi-variant `NPC_GROUP0..N` tables and ignored binary KSM bone-attached `COLLISION_SPHERE*`, `ATTACK_SPHERE*`, and weapon `ATTACK_LINE_START*`/`ATTACK_LINE_END*` hitbox geometry.

## Decision

1. **Singular Canonical Difficulty (`49` Restored Dungeons):** Collapse all legacy Normal/Hard/Expert and Common/Hell variants into **one singular canonical difficulty per dungeon** (`difficulty = "singular"`, `SINGULAR_DIFFICULTY = 0`), selecting the richest full stage graph (`Expert` for 3-tier region dungeons, `Hell` for the 4 Secret Dungeons, `Normal` for Ruben's Tree of El, plus `Henir's Time and Space` and `Gate of Darkness`).
2. **Direct Raw KOG Lua & Binary KSM Extraction (`tools/asset-pipeline/dungeon_extractor.py`, `tools/asset-pipeline/ksm.py`):**
   - Parse raw `Dungeon_*.lua` scripts directly with brace-aware table parsing (recovering all Sander `NPC_GROUP0..N` spawns and nested `LINKED_LINE = { ... }` LineMaps such as `world_316`).
   - Extract all `263` unique dungeon stage worlds (`.glb` + `.linemap.json` with `LINE_SET` curtain metadata + `53` authentic BGM `.ogg` tracks covering `317/317` stages) and `592` dungeon NPC/mob templates (`484` deduplicated 3D GLB rigs) strictly into gitignored `staging/assets/dungeons/`.
   - Extract authentic KOG `DamageSound.lua` (`39` `HT_* × HTD_*` surface tables -> `49` hit SFX) and per-mob `SOUND_PLAY0..N` (`981` `.ogg`/`.wav` vocal/weapon/break cues) into `staging/assets/dungeons/sfx/` (`dungeon_sfx_manifest.json`), wired into `DungeonCombatAudioPlayer` (`web/src/audio/dungeonAudio.ts`) and `WorldBgmPlayer.playCustomTrack()` (`web/src/audio/worldBgm.ts`).
   - Extract binary KSM `COLLISION_SPHERE*` hurtboxes, `ATTACK_SPHERE*` melee spheres, and weapon `ATTACK_LINE_START* -> ATTACK_LINE_END*` swept capsules (`524` KSM hitbox rigs + `72` weapon blade capsules), paired with per-state `DISABLE_ATTACK_BOX` masks and `ATTACK_TIME*` windows from `ClientScript/Npc/*.lua`.
3. **Pure-Rust Core + Open/Closed Factory + 3-Tier Lazy Streaming + Spatial World Map (`core/src/dungeon/`, `web/src/dungeons/`, `web/src/dungeons/factories/`, `web/src/scene/dungeonMobRenderer.ts`, `web/src/ui/dungeonUi.ts`):**
   - Implement exact 2.5D OBB-vs-Sphere, OBB-vs-Weapon-Capsule, `DISABLE_ATTACK_BOX` filtering, PvE damage/super-armor/KD-gauge (`>= 100`), singular queue matchmaking (Solo Instant + Auto-Party Ready Check), strict clear-condition evaluation (`CC_KILL_NPC_TYPE` / `CC_KILL_KEYCODE_NPC` require `>= 1` spawned target and NEVER auto-clear from unspawned Secret Dungeon `593` or legacy script typos), a hard Boss-Alive guard forbidding `CT_GAME` while any boss lives, authentic `LineMap.spawn` Stage-0 entry and Gate-anchored exit portals, and Elsword `SS..F` Rank + 4-Chest Reward settlement in both Pure Rust and TypeScript.
   - Partition all `49` singular dungeons across `11` Open/Closed `IDungeonHandler` strategies (`Ruben`, `Elder`, `Bethma`, `Altera`, `Feita`, `Velder`, `Hamel`, `Sander`, `Secret`, `Henir` with rest-stage HP recovery, `Defence`) in `DungeonFactory`, with custom handler and slug-override extensibility.
   - Eliminate slow entrance stalls via 3-tier `DungeonLazyAssetLoader` (Tier 1 `dungeons_manifest.json` ~38 KB only on map open, Tier 2 hover/select speculative prefetch, Tier 3 Stage `N+1` lookahead) paired with Three.js `SkeletonUtils.clone()` parsed-prototype instancing (LRU `36`) in `DungeonMobVisualManager`.
   - Enforce a hard `DungeonReadinessPhase` (`LoadingAssets` -> `SpawningGrace` -> `CombatLive` -> `Transitioning` -> `Cleared`) anti-targeting barrier across both Rust and TypeScript so mobs cannot target, chase, attack, or damage the player while stage worlds, mob GLBs, or skill assets are still loading.
   - Present a Spatial Continental & Region-Trail Dungeon World Map (`dungeonWorldMapLayout.ts`) where the Queue Drawer is strictly gated to dungeon node selection on the open map and closes synchronously on entrance before buffered stage streaming, activating full combat HUD (`#el-status`, `.mob-right-cluster`, `DynamicSkillRotator`) under `body.dungeon-active`.
4. **Policy Isolation Preserved:** `resolveDungeonCombatEnabled(heroCombatEnabled)` enables PvE combat inside Dungeon instances while leaving peaceful Town `ADR-0009` locks and `Aisha`/`Chung`/`Eve` PvP isolation untouched.

### Options considered

- **Option A — Keep Normal / Hard / Very Hard tiers:** Rejected per product direction; fragments matchmaking and adds redundant UI selection steps.
- **Option B — Approximate all mob hitboxes with static bounding cubes:** Rejected because raw KSM binaries already contain authentic per-bone `COLLISION_SPHERE*`, `ATTACK_SPHERE*`, and weapon `ATTACK_LINE_*` volumes matched by Lua `DISABLE_ATTACK_BOX`.

## Consequences

### Positive

- Unifies all 49 dungeons onto a single queue pool per dungeon with zero legacy difficulty clutter.
- Delivers frame-accurate binary KSM limb/blade collision volumes and recovers 100% of Sander's `NPC_GROUP0..N` dungeon populations and nested-brace LineMaps.
- Keeps all proprietary binary assets strictly inside gitignored `staging/assets/dungeons/`.

### Negative / trade-offs

- Offline staging of 263 world GLBs and 484 mob GLBs takes ~6–8 minutes on a cold cache (subsequent runs reuse cached GLBs in ~60s).

## Verification

- `cargo test --manifest-path core/Cargo.toml` — passes `core/tests/dungeon_suite.rs` alongside all parity tests.
- `python -m unittest discover -s tools/asset-pipeline -p "test_dungeon_pipeline.py" -v` — verifies all 49 singular dungeons, 263 worlds/linemaps, Sander `NPC_GROUP0` spawns, visible mob GLBs, and Banthus KSM hitboxes/`DISABLE_ATTACK_BOX`.
- `npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build` — verifies `web/tests/dungeons.test.mjs` and production bundle cleanly.

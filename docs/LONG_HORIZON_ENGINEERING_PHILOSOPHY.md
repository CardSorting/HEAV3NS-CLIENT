<!-- [LAYER: UI] -->
# Long-Horizon Human + Agent Engineering Philosophy (`HEAV3NS-CLIENT`)

Companion doctrine to [`CONSTITUTION.md`](CONSTITUTION.md), [`CODEBASE_STANDARDS.md`](CODEBASE_STANDARDS.md), and [`PERFORMANCE_BENCHMARKS.md`](PERFORMANCE_BENCHMARKS.md), adapted directly from the `JoySwordCloud` fixed-floor, fast-verification engineering methodology.

## 1. First Principle: Entropy Is Default; Invariants Must Be Cheap to Verify

In a `77,981`-line polyglot browser client spanning Rust/WASM (`core/`), Python offline binary compilers (`tools/asset-pipeline/`), and TypeScript/Three.js (`web/src/`), visual, physics, and parity regressions accumulate silently whenever verification relies on manual visual spot-checks instead of sub-5-second deterministic proofs.

**Core Philosophical Axiom:**
> *A browser-native game client stays authentic over a multi-year horizon not because engineers remember every KOG quirk, but because every discovered quirk is immediately encoded into a fast, non-drifting automated invariant (`RG-001`–`RG-028`) verified identically by humans and coding agents.*

## 2. Why Fixed-Floor Invariants Beat Visual Eyeballing

Every major subsystem in **HEAV3NS-CLIENT** converges to explicit mathematical or structural floors rather than subjective "looks good" reviews:

- **Binary & Animation Floors:** `0` KAC decode errors across `998/998` files; `0` `0.033s`/`0.1s` idle stubs; `0` blank untextured FX meshes; `0` cross-hero voice leaks.
- **Physics & Spatial Floors:** `0` vertical/Z rail teleports across `13/13` PvP arenas; `det(S) === 1.0` and `0.000 cm` cross-axis roll on secondary spring bones; `< 0.25 deg` trajectory delta across `30/60/120 FPS`; bit-exact `0` drift over `1,000` frames.
- **Fashion & UX Floors:** `>= 78%` OKLab harmony across all `8` heroes x `5` concrete strategies; `0` novelty leaks; `0` slot collisions; `0` missing-asset frames on equipment swaps; `0` head/foot/drawer overlaps across `5` tested viewports.
- **Documentation Floors:** `0` missing `<!-- [LAYER: UI] -->` tags, `0` broken relative links, `0` unmapped source files in [`CODE_TO_DOC_MAP.md`](CODE_TO_DOC_MAP.md), and `80/80` commit parity in [`GIT_HISTORY_PARITY_LEDGER.md`](GIT_HISTORY_PARITY_LEDGER.md).

## 3. Three Empirical Case Studies from `HEAV3NS-CLIENT` Git History

### Case Study A — The `0.033s` KOM Idle Stub & Negative-Determinant Winding (`0b9a488`, `e456350`, `8ab8fb8`)
- **What happened:** Early character exports froze on 1-frame `Wait2` bind stubs and rendered mirrored costume submeshes inside-out with inverted `BlackEdge` outlines.
- **Why local patches failed:** Fixing SwordMan alone (`0b9a488`) left the other 7 heroes vulnerable; fixing one outfit left dozens of Cash Shop meshes inverted.
- **Permanent fix:** Encoded loop-closed idle duration invariants across all 8 heroes (`idle-animation-invariants.test.mjs`) and automated winding/UV/alpha/100%-3D audits (`audit_cashshop_meshes.py`), permanently closing both defect classes ([`PM-001`](post-mortems/PM-001-kom-idle-stubs-and-mesh-winding-alpha-defects.md)).

### Case Study B — Multi-Tier PvP Rail Teleportation (`2a8861e`)
- **What happened:** Nearest-segment 2.5D LineMap projection worked on flat Ruben Village but snapped fighters vertically across overlapping upper/lower platforms on multi-tier PvP arenas.
- **Permanent fix:** Extracted `core/src/domain/rail_physics.rs` with continuous rail topology and hard stage wall containment, then tested **all 13 PvP arenas exhaustively** in both compiled Rust WASM (`parity_suite.rs`) and `EpicNpcBrain` (`epic-npc-bot.test.mjs`) ([`PM-002`](post-mortems/PM-002-skill-fx-parity-pvp-rail-teleport-and-mobile-dup-bars.md)).

### Case Study C — Ara `Hair` Bone Shadowing & Naked-Frame Swaps (`579bbb1`)
- **What happened:** `getObjectByName("Hair")` matched Ara's skeleton `Bone` node instead of her `Hair_1` `SkinnedMesh`, and remove-then-load swaps flashed missing geometry during rapid clicks.
- **Permanent fix:** Upgraded `equipmentVisuals.ts` to double-buffered atomic single-frame swaps with synchronous disposal and explicit `SkinnedMesh` resolution, locked permanently by `equipment-effects.test.mjs` ([`PM-004`](post-mortems/PM-004-inventory-layers-skill-page-input-leak-and-ara-hair-bone-collision.md)).

## 4. Honest Boundary Conditions: When *NOT* to Over-Engineer

1. **Never Speculate Beyond Observed Assets:** `KME` v0x0200 (`237` `.y` files, `0.96%` of corpus) is explicitly deferred until a target zone needs it rather than building an untested decoder.
2. **Never Force Incomplete Heroes Into PvP:** `Aisha`, `Chung`, and `Eve` remain town-only showcase heroes with strict PvP locks until full framedata and 9-clip hitstun parity are verified.
3. **Never Mask Test Drift:** Finding `F-002` (`test_pipeline.py` expecting `3` paths vs. `8` staged hero paths) and `P-001` (`index-*.js` `> 500 kB` chunking advisory) are recorded transparently in [`AUDIT-001`](reports/AUDIT-001-git-history-baseline-and-verification-ledger.md) and [`AUDIT-002`](reports/AUDIT-002-codebase-footprint-bundle-and-performance-baseline.md).

## 5. Fast Feedback Economics

- **Tier 0 (`< 1.0 s`):** `node bin/docs-roll.mjs --check; node bin/docs-check.mjs .`
- **Tier 1 (`~4.9 s`):** `npm --prefix web run typecheck; npm --prefix web test` (`102/102` tests)
- **Tier 2 (`~6.0 s`):** `cargo test --manifest-path core/Cargo.toml` (`9/9` parity tests)
- **Tier 3 (`~3.0 s`):** `npm --prefix web run build` (`vite v6.4.6` production verification)

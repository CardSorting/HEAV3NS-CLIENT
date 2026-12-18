<!-- [LAYER: UI] -->
# The Sovereign Constitution of `HEAV3NS-CLIENT`

Binding architectural, rendering, protocol, and governance laws governing every Rust module, Python offline extractor, TypeScript/WebGL2 subsystem, test suite, and document in **HEAV3NS-CLIENT**.

## I. The Law of Browser-Native Sovereignty

- **Zero `x2.exe` & Zero Win32 Emulation:** The client executes exclusively in standard browser WebGL2, WebAssembly (`wasm32-unknown-unknown`), and WebSockets. No Win32 shims, BROCWIN/Wine layers, or native OS binaries are permitted at runtime.
- **Clean-Room Asset Isolation:** Compiled browser assets (`staging/assets/`) remain strictly outside Git and are verified via SHA-256 manifests at load time.

## II. The Law of Single-Source Protocol & Physics Parity

- **Verbatim Wire & Rail Mirroring:** The 8 pure-Rust protocol and 2.5D LineMap modules in `core/src/` mirror `joyswordcloud @ 7402646` with only the 3 documented `wasm32` divergences in [`PROVENANCE.md`](PROVENANCE.md).
- **Zero-Teleport Spatial Truth:** Both compiled WASM (`rail_physics.rs`) and `EpicNpcBrain` MUST enforce strict stage wall containment and zero vertical/Z teleportation across Ruben Village and all 13 PvP arena stages.

## III. The Law of Zero-Fallback Authentic Presentation & Combat

- **Authentic KOG Assets Only:** Every hero uses loop-closed KOG `Wait`/`LobbyWait` clips (never `0.033s`/`0.1s` bind stubs), exact Lua `SOUND_PLAY` OGG timelines (zero cross-hero voice leakage), and zero blank untextured FX meshes.
- **Curated Competitive Purity:** Active PvP is restricted to the 5 verified 2nd-job fighters (`Lord Knight`, `Wind Sneaker`, `Blade Master`, `Sakra Devanam`, `Blazing Heart`) with curated 10-skill packages (zero `300 MP` screen wipes, A/B clones, or aura/stall bloat) and hard-locked canonical camera FOV/distance.

## IV. The Law of Bounded, Framerate-Invariant Visual & Physics Determinism

- **Atomic Zero-Gap Transitions:** Equipment swaps (`equipmentVisuals.ts`) resolve and skin incoming meshes off-scene before atomic single-frame replacement and synchronous disposal.
- **Mathematical Stability:** Secondary motion (`secondarySpringPhysics.ts`) preserves `det(S) === 1.0`, `0.000 cm` cross-axis roll, `100G` saturation, `< 0.25 deg` convergence across `30/60/120 FPS`, and bit-exact zero drift over `1,000` frames; `SlashTraceRibbon` recycles fixed pre-allocated buffers without unbounded growth.

## V. The Law of Auditable Discrepancy & Zero Drift

- **Honest Evidence Only:** Every number in `docs/` distinguishes `Observed`, `Analytical`, `Statistical`, and `Discrepancy / Unresolved` without fabrication ([`DOCS_GUIDE.md`](DOCS_GUIDE.md)). Known discrepancies (such as `AUDIT-001` Finding `F-002` in `test_pipeline.py`) are logged openly.
- **Machine-Checked Documentation:** All Markdown headers, relative links, section schemas, indexes, and 100% Code-to-Doc ownership are enforced deterministically by [`bin/docs-check.mjs`](../bin/docs-check.mjs) and [`bin/docs-roll.mjs`](../bin/docs-roll.mjs).

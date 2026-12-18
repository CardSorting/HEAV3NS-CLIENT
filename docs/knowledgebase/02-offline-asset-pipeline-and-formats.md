<!-- [LAYER: UI] -->
# KB-02: Offline Asset Pipeline & KOG Binary Formats

Deep reference for the deterministic Python offline asset compiler under `tools/asset-pipeline/` that transforms local KOG game archives into SHA-256 content-addressed glTF 2.0 / GLB + JSON manifests under gitignored `staging/assets/`.

## 1. Core Binary Format Decoders

| Module | Format | Verified Scope & Behavior |
|---|---|---|
| `kom.py` | `KOM` V.0.3 | Decodes `KOG GC TEAM MASSFILE V.0.3.` inline XML headers, zlib (`Algorithm="0"`) entries, and 12-byte repeating XOR Lua/txt payloads (`145/145` KOMs verified in [`EVIDENCE_LEDGER.md`](../EVIDENCE_LEDGER.md)). |
| `directx_x.py` | DirectX `.x`/`.y` | Parses `xof 0303bzip0032` (MSZIP `CK` blocks), `txt`, and `bin` meshes, frames, `SkinWeights`, materials, textures, and embedded `.X` gear animations. |
| `ksm.py` | `KSM` v0x0200 | Extracts bone tables (`84 B/bone`), FVF `0x112`/`0x12` skinned meshes, and embedded summon meshes (including Eve's `Century`, `Blader`, `Guardian` in `cec4049`). |
| `kac.py` | `KAC` v0x0100 | Stateful bitmask-delta SRT keyframe decoder (`4800.0` ticks/s), verified across `998/998` files / `35,912,497` keyframes with `0` errors ([`KAC_SPECIFICATION.md`](../KAC_SPECIFICATION.md)). |
| `glb_writer.py` | glTF 2.0 / GLB | Deterministic right-handed GLB exporter with winding-order normalization, per-submesh `inverseBindMatrices` (`23150d3`), and UV/alpha sanitization (`8ab8fb8`). |
| `kog_fx_parser.py` | KOG `EffectSet` / `XMeshPlayer` | Parses KOG Lua FX templets, color/size keyframe curves, and `ATTACHED_PARTICLE` descriptors (`5311665`). |

## 2. Domain Extractors & Registries

| Module | Output Manifest / Role | Key Commits |
|---|---|---|
| `build_phase1_assets.py` | Master Phase 1 staging orchestrator + SHA-256 `manifest.json` | `1d516ed` |
| `lobby_extractor.py` | 8-hero field/lobby GLBs, loop-closed `Wait`/`LobbyWait` clips (`e456350`), exact Lua `SOUND_PLAY` voices (`f0860f4`), and per-hero `MODEL_NAME`/`SCALE_ROTATE` (`8ab8fb8`) | `9785953`, `e456350`, `8ab8fb8` |
| `ui_extractor.py` | Authentic KOM HUD sprites, cut-ins, icons, minimap, and PvP arena UI overlays | `19194c1` |
| `skill_tree_extractor.py` & `pvp_skill_curation.py` | Deterministic skill tree extraction and curated 10-skill packages across all 8 heroes (`80` unique skills) | `0134537`, `786bb63`, `4f8729a` |
| `skill_fx_extractor.py` & `hero_fx_extractor.py` | 3D animated DirectX `.X` skill effect GLBs (without hitbox cubes) and 8-hero KOG FX parity with blank-untextured rejection | `6ff6a52`, `029b7c7`, `5311665`, `64097b4` |
| `combat_framedata_extractor.py` & `class_combos_registry.py` & `recovered_skills_registry.py` | Authoritative KOG Lua combat framedata, bone-tracked hitboxes, `SPEED_TIME` locomotion, and 2nd-job combo/skill registries | `1a519d9`, `3522c44` |
| `pvp_arena_extractor.py` & `epic_npc_extractor.py` | 12 official Season 2 PvP arenas + Training Room GLBs/LineMaps (`pvp_manifest.json`) and 4 Epic PvP NPCs (`Low`, `Edan`, `Lime`, `Penensio`) | `647b00e` |
| `gear_mesh_extractor.py` & `cashshop_extractor.py` | `gear_manifest` v4 across all 8 heroes + universal accessories, 58 `.xet` texture swaps, Hyper Awakening meshes, `ATTACHED_MESH` glows, and Cash Shop catalog | `196343f`, `55b6948`, `afffa15`, `c1c7b85` |
| `fashion_style_indexer.py` | `fashion_style_index.json` v6: K-Means OKLab palettes, real-GLB skin exposure %, hair-hat collision guard, 7 Named Spicy lanes + 8-lane Scorching couture metadata | `7d61b21`, `63ebf3d`, `0b76ee2`, `e311dee` |
| `pose_extractor.py` | 8-hero swappable idle pose clips | `ed48cc0` |
| `audit_cashshop_meshes.py` & `audit_poses.py` | Zero-defect offline mesh winding, UV, alpha, and pose integrity auditors | `5893b05`, `afffa15`, `8ab8fb8`, `ed48cc0` |

## 3. Staging & Verification Boundary

- Compiled assets are NEVER committed to Git (`.gitignore` excludes `staging/assets/`).
- Every browser load verifies integrity against the generated SHA-256 manifest in `web/src/scene/assetLoader.ts`.
- Known test discrepancy: `tools/asset-pipeline/test_pipeline.py` (`test_staged_glbs_have_valid_glb_header_and_kac_clips`) still asserts `len(st_manifest["paths"]) == 3` against the expanded 8-hero staging output (`AUDIT-001`).

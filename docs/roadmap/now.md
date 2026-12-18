<!-- [LAYER: UI] -->
# Roadmap — Now

Immediate active engineering and verification priorities.

### Align `test_pipeline.py` Staged Manifest Path Count (`F-002`)
- **Goal**: Update `tools/asset-pipeline/test_pipeline.py` (`test_staged_glbs_have_valid_glb_header_and_kac_clips`) from the legacy Phase 1 `3`-path assertion to the current `8`-hero staged skill-tree manifest so all 5 Python pipeline tests pass cleanly.
- **Status**: Active

### Live `elsword-rust` WebSocket Tunnel & PvP Queue Integration Hardening
- **Goal**: Continuously validate `web/tests/live-server-proof.mjs` and `PvpQueueClient` against live `elsword-rust` `/v1/tcp-tunnel/:port`, `/v1/udp-tunnel/:port`, and `/v1/pvp/arena/*` endpoints.
- **Status**: Active

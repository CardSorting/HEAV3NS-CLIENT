<!-- [LAYER: UI] -->
# Roadmap — Discovery

Open technical investigations and observed discrepancies.

### `test_pipeline.py` Staged Path-Count Drift (`F-002`)
- **Goal**: Investigate whether `test_staged_glbs_have_valid_glb_header_and_kac_clips` should assert `len(st_manifest["paths"]) == 8` or validate dynamically against the hero registry (`AUDIT-001` Finding `F-002`).
- **Status**: Open

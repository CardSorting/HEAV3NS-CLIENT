<!-- [LAYER: UI] -->
# Roadmap — Next

Upcoming queued work ready for promotion once `Now` items close.

### Shared Protocol Crate Extraction (`elsword-protocol-core`)
- **Goal**: Per [`PROVENANCE.md`](../PROVENANCE.md), extract the 8 mirrored pure-Rust wire and 2.5D LineMap modules from `joyswordcloud` and `HEAV3NS-CLIENT` into a single canonical shared crate to eliminate manual sync drift.
- **Status**: Queued

### Town-Only Hero Combat Promotion Evaluation (`Aisha`, `Chung`, `Eve`)
- **Goal**: Evaluate promoting `Elemental Master`, `Iron Paladin`, and `Code: Nemesis` from town-only showcase heroes to active PvP fighters once full framedata, bone-tracked hitboxes, and 9-clip hitstun parity are verified.
- **Status**: Queued

### Vite Production Bundle Chunk Splitting (`P-001`)
- **Goal**: Split `three@0.172.0` vendor and lazy-loaded Cash Shop Stylist / PvP Arena chunks out of `dist/assets/index-*.js` (`1,217.03 kB` raw / `325.63 kB` gzip) to resolve Rollup's `> 500 kB` chunking advisory ([`AUDIT-002`](../reports/AUDIT-002-codebase-footprint-bundle-and-performance-baseline.md)).
- **Status**: Queued

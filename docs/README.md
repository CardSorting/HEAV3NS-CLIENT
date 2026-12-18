<!-- [LAYER: UI] -->
# HEAV3NS-CLIENT Documentation Hub (`docs/`)

Authoritative engineering documentation, binary format specifications, architecture decision records, operational playbooks, post-mortems, and code-to-doc governance for **HEAV3NS-CLIENT** — an independently implemented, browser-native Elsword presentation client built under **EC-CLIENT-01**.

## 1. Quick Query: Find What You Need Fast

| Question / Task | Go Directly To |
|---|---|
| *What rules govern documentation, evidence classification, and `docs:check`?* | [Documentation Guide](DOCS_GUIDE.md) · [`bin/docs-check.mjs`](../bin/docs-check.mjs) · [`bin/docs-roll.mjs`](../bin/docs-roll.mjs) |
| *How do the Rust WASM core, Python asset pipeline, and Three.js web client fit together?* | [Architecture](ARCHITECTURE.md) · [Project Map](PROJECT_MAP.md) · [Glossary](GLOSSARY.md) |
| *Which doc must be updated when editing a Rust, Python, or TypeScript module?* | [Code-to-Doc Map](CODE_TO_DOC_MAP.md) · [Test Matrix](TEST_MATRIX.md) |
| *How do I build WASM, stage offline assets, run tests, and start local dev?* | [Getting Started](GETTING_STARTED.md) · [`PB-001`](playbooks/PB-001-local-build-wasm-and-asset-staging.md) · [`PB-002`](playbooks/PB-002-verification-gates-and-docs-governance.md) |
| *Where are KOG binary formats (`KOM`, `KSM`, `KAC`) and mirrored Rust provenance specified?* | [KAC Specification](KAC_SPECIFICATION.md) · [Evidence Ledger](EVIDENCE_LEDGER.md) · [Provenance](PROVENANCE.md) |
| *Where are deep subsystem internals documented?* | [`KB-01` Rust WASM & Wire](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) · [`KB-02` Asset Pipeline](knowledgebase/02-offline-asset-pipeline-and-formats.md) · [`KB-03` Rendering & Physics](knowledgebase/03-rendering-physics-and-character-pipeline.md) · [`KB-04` PvP, Cash Shop & Mobile UX](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) |
| *What architectural decisions and root-cause fixes shaped the client?* | [ADRs (`ADR-0001`–`ADR-0005`)](adr/README.md) · [Post-Mortems (`PM-001`–`PM-002`)](post-mortems/README.md) · [Audit Reports](reports/README.md) |

## 2. Core Governance, Specifications & Reference Surfaces

| Document | Scope |
|---|---|
| [`DOCS_GUIDE.md`](DOCS_GUIDE.md) | Documentation principles, evidence taxonomy, section contracts, and `docs-check` / `docs-roll` enforcement |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | End-to-end system topology (`core/` WASM, `tools/asset-pipeline/`, `web/` WebGL2, and `elsword-rust` WebSocket tunnels) |
| [`GETTING_STARTED.md`](GETTING_STARTED.md) | Toolchain prerequisites, Rust/WASM build, offline staging, and local `127.0.0.1:5178` dev workflow |
| [`PROJECT_MAP.md`](PROJECT_MAP.md) | Repository directory taxonomy across `core/`, `tools/asset-pipeline/`, `web/`, `staging/`, `bin/`, and `docs/` |
| [`CODE_TO_DOC_MAP.md`](CODE_TO_DOC_MAP.md) | Complete deterministic ownership mapping for all Rust, Python, TypeScript, CSS, and script modules |
| [`TEST_MATRIX.md`](TEST_MATRIX.md) | Complete inventory of Rust, Python, and Web test suites with live-observed pass/fail baselines |
| [`GLOSSARY.md`](GLOSSARY.md) | Canonical definitions for KOG binary formats, KNC/UDP wire codecs, EC-ART-01 rendering, and PvP mechanics |
| [`KAC_SPECIFICATION.md`](KAC_SPECIFICATION.md) | Verified binary decoding specification for `KAC ` v0x0100 embedded animations (`998/998` files, `0` errors) |
| [`EVIDENCE_LEDGER.md`](EVIDENCE_LEDGER.md) | Phase 0 empirical binary format verification ledger (`EV-001`–`EV-008`) |
| [`PROVENANCE.md`](PROVENANCE.md) | Mirrored pure-Rust module provenance (`joyswordcloud @ 7402646`), `wasm32` divergences, and sync procedure |

## 3. Maintained Governance Collections

| Collection | Purpose | Index |
|---|---|---|
| **Knowledgebase (`KB-01`–`KB-04`)** | Deep subsystem references for WASM/wire, asset pipeline, rendering/physics, and PvP/Cash Shop/Mobile UX | [`knowledgebase/README.md`](knowledgebase/README.md) |
| **Architecture Decision Records (`adr/`)** | Durable technical decisions (`ADR-0001`–`ADR-0005`), rejected alternatives, and verification proofs | [`adr/README.md`](adr/README.md) |
| **Operational Playbooks (`playbooks/`)** | Trigger-based SOPs (`PB-001`–`PB-002`) for builds, staging, verification gates, and docs governance | [`playbooks/README.md`](playbooks/README.md) |
| **Post-Mortems (`post-mortems/`)** | Blameless root-cause records (`PM-001`–`PM-002`) and permanent regression guards from real defects | [`post-mortems/README.md`](post-mortems/README.md) |
| **Audit Reports (`reports/`)** | Empirical baseline audits (`AUDIT-001`) with findings registers and explicit discrepancy tracking | [`reports/README.md`](reports/README.md) |
| **Changelog Slices (`changelog/`)** | Autorolling change records driving root [`CHANGELOG.md`](../CHANGELOG.md) | [`changelog/README.md`](changelog/README.md) |
| **Roadmap Horizons (`roadmap/`)** | `now`, `next`, `later`, `discovery`, and `archive` driving root [`ROADMAP.md`](../ROADMAP.md) | [`roadmap/README.md`](roadmap/README.md) |

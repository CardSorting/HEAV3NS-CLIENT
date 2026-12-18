<!-- [LAYER: UI] -->
# HEAV3NS-CLIENT Documentation Hub (`docs/`)

Authoritative engineering documentation, binary format specifications, architecture decision records, operational playbooks, post-mortems, and code-to-doc governance for **HEAV3NS-CLIENT** — an independently implemented, browser-native Elsword presentation client built under **EC-CLIENT-01**.

## 1. Quick Query: Find What You Need Fast

| Question / Task | Go Directly To |
|---|---|
| *What rules govern architecture, standards, security, and documentation?* | [Constitution](CONSTITUTION.md) · [Codebase Standards](CODEBASE_STANDARDS.md) · [Long-Horizon Philosophy](LONG_HORIZON_ENGINEERING_PHILOSOPHY.md) · [Documentation Guide](DOCS_GUIDE.md) · [`AGENTS.md`](../AGENTS.md) |
| *How do I prevent regressions across the 80-commit history?* | [Regression Guard Matrix (`RG-001`–`RG-028`)](REGRESSION_GUARD_MATRIX.md) · [Git History Parity Ledger (`80/80`)](GIT_HISTORY_PARITY_LEDGER.md) |
| *How do the Rust WASM core, Python asset pipeline, and Three.js web client fit together?* | [Architecture](ARCHITECTURE.md) · [Project Map](PROJECT_MAP.md) · [Glossary](GLOSSARY.md) |
| *Which doc must be updated when editing a Rust, Python, or TypeScript module?* | [Code-to-Doc Map](CODE_TO_DOC_MAP.md) · [Test Matrix](TEST_MATRIX.md) |
| *How do I build WASM, stage offline assets, run CI gates, maintain, and release?* | [Getting Started](GETTING_STARTED.md) · [CI Integration](CI_INTEGRATION.md) · [Pre-Deployment Checklist](PRE_DEPLOYMENT_CHECKLIST.md) · [Operations](OPERATIONS.md) · [Maintainer](MAINTAINER.md) · [Releasing](RELEASING.md) |
| *Where are PvP physics, Zenith v6 Fashion Stylist, KOG binary formats, and benchmarks specified?* | [PvP Combat & Physics Spec](PVP_COMBAT_AND_PHYSICS_SPEC.md) · [Zenith Fashion Stylist Spec](ZENITH_FASHION_STYLIST_SPEC.md) · [KAC Specification](KAC_SPECIFICATION.md) · [Evidence Ledger](EVIDENCE_LEDGER.md) · [Provenance](PROVENANCE.md) · [Performance Benchmarks](PERFORMANCE_BENCHMARKS.md) · [Security Best Practices](SECURITY_BEST_PRACTICES.md) |
| *Where are deep subsystem internals documented?* | [`KB-01` Rust WASM & Wire](knowledgebase/01-rust-wasm-core-and-wire-protocol.md) · [`KB-02` Asset Pipeline](knowledgebase/02-offline-asset-pipeline-and-formats.md) · [`KB-03` Rendering & Physics](knowledgebase/03-rendering-physics-and-character-pipeline.md) · [`KB-04` PvP, Cash Shop & Mobile UX](knowledgebase/04-combat-pvp-cashshop-and-mobile-ux.md) |
| *What architectural decisions, runbooks, and root-cause fixes shaped the client?* | [ADRs (`ADR-0001`–`ADR-0008`)](adr/README.md) · [Playbooks (`PB-001`–`PB-003`)](playbooks/README.md) · [Post-Mortems (`PM-001`–`PM-004`)](post-mortems/README.md) · [Audit Reports (`AUDIT-001`–`AUDIT-002`)](reports/README.md) |

## 2. Core Governance, Specifications & Reference Surfaces

| Document | Scope |
|---|---|
| [`CONSTITUTION.md`](CONSTITUTION.md) | Five binding laws of browser-native sovereignty, wire parity, zero-fallback authenticity, bounded determinism, and zero drift |
| [`CODEBASE_STANDARDS.md`](CODEBASE_STANDARDS.md) | Engineering standards across Rust (`core/`), Python (`tools/asset-pipeline/`), TypeScript/Three.js (`web/`), `bin/`, and `docs/` |
| [`LONG_HORIZON_ENGINEERING_PHILOSOPHY.md`](LONG_HORIZON_ENGINEERING_PHILOSOPHY.md) | Fixed-floor invariants, empirical git-history case studies, honest boundary conditions, and Tier 0–3 feedback economics |
| [`REGRESSION_GUARD_MATRIX.md`](REGRESSION_GUARD_MATRIX.md) | Complete anti-regression catalog (`RG-001`–`RG-028`) mapping hard invariants to origin commits, code, and automated test guards |
| [`GIT_HISTORY_PARITY_LEDGER.md`](GIT_HISTORY_PARITY_LEDGER.md) | Machine-verified **80/80** chronological commit parity ledger (`1d516ed`..`579bbb1`) |
| [`DOCS_GUIDE.md`](DOCS_GUIDE.md) | Documentation principles, evidence taxonomy, section contracts, and `docs-check` / `docs-roll` enforcement |
| [`SECURITY_BEST_PRACTICES.md`](SECURITY_BEST_PRACTICES.md) | Browser CSPRNG IV injection, SHA-256 staged asset verification, PvP lock integrity, and bounded memory safety |
| [`CI_INTEGRATION.md`](CI_INTEGRATION.md) | Mandatory 8-gate verification sequence and fast inner-loop feedback tiers (`< 1 s` to full build) |
| [`PRE_DEPLOYMENT_CHECKLIST.md`](PRE_DEPLOYMENT_CHECKLIST.md) | Mandatory pre-release & pre-deploy checklist across Rust/WASM, Vite bundle, asset staging, and zero-drift docs |
| [`OPERATIONS.md`](OPERATIONS.md) | Local dev endpoints (`5178` / `8080`), WebSocket tunnel diagnostics, and offline Epic NPC fallback behavior |
| [`MAINTAINER.md`](MAINTAINER.md) | PR review checklist, regression-guard enforcement, provenance sync, and `--release` changelog slicing |
| [`RELEASING.md`](RELEASING.md) | SemVer release checklist, `docs-roll --release`, WASM/Vite build verification, and stateless rollback SOP |
| [`PERFORMANCE_BENCHMARKS.md`](PERFORMANCE_BENCHMARKS.md) | Observed codebase LOC (`77,981`), WASM (`541.19 KiB`) & Vite bundle sizes, test timings, and physics/stylist bounds |
| [`PVP_COMBAT_AND_PHYSICS_SPEC.md`](PVP_COMBAT_AND_PHYSICS_SPEC.md) | Authoritative spec for 5-fighter PvP, 13 arenas, 4 Epic NPCs, aerial juggle/KD state machine, LineMap rails & secondary physics v3 |
| [`ZENITH_FASHION_STYLIST_SPEC.md`](ZENITH_FASHION_STYLIST_SPEC.md) | Authoritative spec for Zenith v1–v6 OKLab beam-search Fashion Stylist, 8-lane Spicy Allure couture, 2-pillar Gacha Boutique & atomic swaps |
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

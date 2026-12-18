<!-- [LAYER: UI] -->
# Documentation Guide (`HEAV3NS-CLIENT`)

This guide defines the mandatory deterministic documentation, audit trail, changelog, and verification system for `HEAV3NS-CLIENT`, aligned directly with `JoySwordCloud` engineering governance.

## Principles

1. **Documentation follows implementation.** Every behavioral, binary-format, rendering, physics, or protocol claim links directly to its owning code, test suite, git commit, or reproducible command output.
2. **Evidence is never fabricated or conflated.** Explicitly distinguish:
   - **Observed**: direct file contents, disassembly addresses, git history, or test command outputs run after the latest edit.
   - **Analytical**: closed-form mathematical invariants (e.g., OKLab perceptual bounds, spring convergence, quaternion unit norms).
   - **Statistical**: multi-hero / multi-viewport matrix tests with exact sample counts and pass/fail bounds.
   - **Discrepancy / Unresolved**: test drift, deferred binary formats (e.g., `KME` v0x0200), or open investigations flagged openly without inventing numbers.
3. **Repository-relative links only.** Never commit `file:///...` or machine-specific absolute filesystem paths in Markdown links (`bin/docs-check.mjs` fails on them). External sibling directories or local asset paths are referenced only in plain code spans.
4. **Complete indexes & code-to-doc ownership.** Every maintained folder indexes all of its `.md` files in `README.md`, and every source module under `core/src/`, `tools/asset-pipeline/`, `web/src/`, and `bin/` is mapped in [`CODE_TO_DOC_MAP.md`](CODE_TO_DOC_MAP.md) (with tests mapped in [`TEST_MATRIX.md`](TEST_MATRIX.md)).
5. **Documentation is a required change surface.** Code changes affecting protocol codecs, asset formats, rendering, physics, combat, Cash Shop, or HUD behavior update owned docs, [`changelog/unreleased.md`](changelog/unreleased.md), and indexes in the same commit.

## Document Taxonomy

| Need | Location | Enforced Sections (`bin/docs-check.mjs`) |
|---|---|---|
| Architecture decision | [`adr/`](adr/README.md) (`ADR-XXXX-*.md`) | `Status`, `Context`, `Decision`, `Consequences`, `Verification` |
| Operational SOP / runbook | [`playbooks/`](playbooks/README.md) (`PB-XXX-*.md`) | `Triage at a glance`, `Safety invariant`, `Remediation steps`, `Verification` |
| Incident post-mortem | [`post-mortems/`](post-mortems/README.md) (`PM-XXX-*.md`) | `Summary`, `Timeline`, `Root cause`, `Action items`, `Lessons learned`, `Verification` |
| Engineering audit report | [`reports/`](reports/README.md) (`AUDIT-*.md`, `REPORT-*.md`) | `Scope & Method`, `Findings Register`, `Verification`, `Limitations & Discrepancies` |
| Changelog slice | [`changelog/`](changelog/README.md) | `<!-- AUTOROLL:START -->` / `<!-- AUTOROLL:END -->` synchronization |
| Roadmap horizon | [`roadmap/`](roadmap/README.md) | `### <Title>` with `- **Goal**:` / `- **Status**:` metadata |

## Required Formatting & Layer Headers

- Every `.md` file in `HEAV3NS-CLIENT` MUST begin with `<!-- [LAYER: UI] -->` and contain one top-level `# Title` (enforced by [`bin/docs-check.mjs`](../bin/docs-check.mjs)).
- Use sentence-case section headings, fenced code blocks with explicit languages (`powershell`, `bash`, `rust`, `typescript`, `text`), and concise Markdown tables for invariants, findings, and matrices.
- No unclosed placeholders (`TODO`, `TBD`, `FIXME`, `YYYY-MM-DD`, `[Decision title]`, `[Incident title]`) may exist outside templates and this guide.

## Change & Verification Workflow

1. Identify affected documentation in [`CODE_TO_DOC_MAP.md`](CODE_TO_DOC_MAP.md).
2. Update implementation, tests, ADRs/playbooks/post-mortems, and [`changelog/unreleased.md`](changelog/unreleased.md).
3. Synchronize autorolled changelog & roadmap indexes:
   ```powershell
   node bin/docs-roll.mjs
   ```
4. Run deterministic zero-drift documentation gates:
   ```powershell
   node bin/docs-check.mjs .
   node bin/docs-roll.mjs --check
   ```

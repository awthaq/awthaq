---
phase: 13-one-declared-order-per-records-listing
plan: 11
subsystem: spec-and-docs
tags: [spec, adr, changeset, keyset, records-contract, collation]

requires:
  - phase: 13-one-declared-order-per-records-listing
    provides: "13-10: the read-ban, Keyset.chronological removed, the census end state, pins deleted"
provides:
  - "BEH-EA-036 revision 1.16: the declared order of every listing, canonical vs collation text keys, COLLATE fallback withdrawn"
  - "BEH-EA-336 (BEH-25 rev 1.20) and ADR-EA-041 rev 1.10: the list verdict and the read-ban"
  - "overview rev 1.22 and traceability rev 1.102 name the shipped Keyset names and the five new test files"
  - "docs/plugin-authoring.md and packages/test/README.md show the declaration and the list verdict"
  - ".changeset/declared-listing-order.md with three Migration lines"
  - "the v1.0 kid follow-up closed as accepted"
affects: [13-12 phase close]

actuals:
  tokens: 15000
  tasks: 2
  commits: 2
plan_head_before: aba6d7010619039df95c4cb594065f27d3eb3682
plan_head_after: b1f2984ad8fa1378789e6a532ca9cb0ced2517ac

tech-stack:
  added: []
  patterns: ["one declared order per listing, documented where plugin authors read it"]

key-files:
  created: [".changeset/declared-listing-order.md"]
  modified:
    - spec/behaviors/05-persistence-stratum.md
    - spec/behaviors/25-testing-harness.md
    - spec/decisions/041-domain-store-ports.md
    - spec/overview.md
    - spec/traceability.md
    - docs/plugin-authoring.md
    - packages/test/README.md
    - .planning/milestones/v1.0-FOLLOWUP.md

key-decisions:
  - "BEH-EA-036 lists each adopted order in a table from the census and states Membership offset and SCIM startIndex stay as plugin offset listings outside the core-port rule"
  - "The kid follow-up is closed as accepted (self-consistent) citing 13-08's observed SQLite and Postgres orders; COLLATE C is documented as not used"

requirements-completed: [ORD-05, ORD-04, ORD-01, ORD-02, ORD-03]

duration: 25min
completed: 2026-12-03
status: complete
---

# Phase 13 Plan 11: Spec, docs, changeset and the kid follow-up Summary

**BEH-EA-036 rev 1.16, BEH-EA-336 rev 1.20 and ADR-EA-041 rev 1.10 describe one declared order per listing, canonical vs collation-defined keys, the `list` verdict and the read-ban; the authoring guide, test README and a changeset with three Migration lines follow, and the v1.0 `kid` follow-up is closed as accepted.**

## Performance

- **Duration:** about 25 min
- **Tasks:** 2
- **Files modified:** 9 (one created)

## Accomplishments
- BEH-EA-036 gains a "declared order" paragraph with a table of every adopted order (from the census), the canonical/collation statement, and a rewritten "Collation and precision" paragraph with the `COLLATE "C"` fallback withdrawn (SQLite rejects it).
- BEH-EA-336 and ADR-EA-041 (decisions 6 and 9, revision note 1.10) name `list` and state that an operation returning rows cannot take `read`.
- Overview `Keyset` row lists `Order`, `Declaration`, `key` with `text`, `sorted`, `reverse`, `window` and `KeysetSql.orderBy`; traceability maps the five new test files and drops the removed describe (no `RecordOrderPins` row existed to remove).
- Authoring guide and `packages/test/README.md` show the declaration and verdict, pointing at `noteOrder`.
- Changeset bumps `@awthaq/ports`, `sql`, `test` and nine plugin packages (`minor`) with Migration lines for `Keyset.chronological`, the `text` requirement and `read` to `list`.
- `.planning/milestones/v1.0-FOLLOWUP.md`: the `kid` item closed as accepted, original text kept.

## Task Commits

1. **Task 1: spec revisions** - `31e63a7a` (docs)
2. **Task 2: authoring guide, README, changeset, follow-up** - `b1f2984a` (docs)

**Plan metadata:** the docs(13-11) commit following this file.

## Verification
- `pnpm spec:verify:strict`: `PASS: 32   FAIL: 0   SKIP: 0 (strict: skips count as failures)` (13-BASELINE.md: 32 PASS).
- `pnpm check:readmes` green; `pnpm exec changeset status` lists the new changeset without error.
- Acceptance: BEH-05 Revision 1.16 (1), ADR-041 Revision 1.10 (1), `Revision note (1.10)` (1), `RecordsContract.list` in traceability (3), `chronological` only in each file's Change History line, `^Migration:` count 3, `list: {` in the authoring guide 1, `closed as accepted` 1.
- `git diff --quiet aba6d701 -- packages/*/src packages/*/test` exits 0.
- No `awthaq-test-pg-*` container; no Postgres run in this plan.

## Files Created/Modified
See key-files above.

## Decisions Made
None beyond the plan; the adopted-order table in BEH-EA-036 is taken from the census and the declarations in `src`.

## Deviations from Plan

None - plan executed exactly as written. (`pnpm format` rejects spec, docs and changeset paths as outside its targets, so it formatted nothing; the files were written in the surrounding style.)

## Issues Encountered
None.

## Known Stubs
None.

## Next Phase Readiness
13-12 runs the phase-close gates, the full Postgres run and fills 13-VALIDATION.md. ORD-01..ORD-05 are not marked complete here; they close in 13-12.

## Self-Check: PASSED

- `.changeset/declared-listing-order.md` found; commits `31e63a7a` and `b1f2984a` are ancestors of HEAD.

---
phase: 12-tenancy-catalogue
plan: 04
subsystem: docs
tags: [tenancy, spec, adr, traceability, phase-close, postgres]

requires:
  - phase: 12-tenancy-catalogue (plans 01-03)
    provides: the pins, TenancyCatalogue and the TenantScope export removal this plan documents and closes on
provides:
  - "ADR-EA-018 1.8: decision 10 names TenancyCatalogue and states why core's tenancy vocabulary stays separate, with the deferred Derived-parent unification"
  - "BEH-28 1.18: BEH-EA-233 re-pointed to CoreTables and TenancyCatalogue.coverage, BEH-EA-328 carries the violations order and the vocabulary note"
  - "overview 1.21, traceability 1.101 (four new test rows) and the sql README sentence follow the move; no dropped TenantScope name survives outside CHANGELOG history"
  - "Phase close record: every gate once on the final tree and one full no-file pnpm test:pg, compared with 12-BASELINE.md"
affects: [verify-work, phase-13]

actuals:
  tokens: 23700
  tasks: 3
  commits: 2

tech-stack:
  added: []
  patterns:
    - "spec revision bump: Revision, Effective Date and a new last Change History entry in one edit per file (check 14)"

key-files:
  created:
    - .planning/phases/12-tenancy-catalogue/12-04-SUMMARY.md
  modified:
    - spec/decisions/018-tenancy-is-an-organization.md
    - spec/behaviors/28-tenancy.md
    - spec/overview.md
    - spec/traceability.md
    - packages/sql/README.md
    - .planning/phases/12-tenancy-catalogue/12-VALIDATION.md

key-decisions:
  - "TEN-04: core's CoreTables.Tenancy (partitioned, directory, none) stays separate from the four plugin kinds; the rationale is now written in ADR-EA-018 decision 10 and BEH-EA-328 (existing rationale only, no decision change)"
  - "The two Derived-parent rules (validation: declaring plugin, direct dependsOn and stamped core tables; coverage: by name over what the call covers) are kept on purpose and pinned; unification deferred"

patterns-established:
  - "A phase closes on one full no-file pnpm test:pg so the features/ Postgres leg runs, with every figure compared line by line to the phase baseline"

requirements-completed: [TEN-04, TEN-01, TEN-03]

coverage:
  - id: D1
    description: "ADR-EA-018 1.8 decision 10 and BEH-EA-328 carry the vocabulary rationale and name TenancyCatalogue as the home of declared, violations and coverage; Revision, Effective Date and Change History agree"
    requirement: TEN-04
    verification:
      - kind: other
        ref: "pnpm spec:verify:strict: PASS: 32 FAIL: 0 SKIP: 0"
        status: pass
    human_judgment: true
    rationale: "Whether the note states the existing rationale faithfully is a reading of spec text; recorded below as checked against CoreTables.ts and the v1.0 Phase 5 verdict, for a reviewer to confirm"
  - id: D2
    description: "No reference to a dropped TenantScope name remains under packages, features, examples, docs or spec outside CHANGELOG history; overview, traceability and the sql README name TenancyCatalogue"
    requirement: TEN-03
    verification:
      - kind: other
        ref: "git grep -nE \"TenantScope\\.(partitionedTables|directoryTables|TENANT_SETTING|coverage|DeclaredTable|Coverage|RlsOptions)\" -- packages features examples docs spec ':!*CHANGELOG.md' prints nothing; pnpm check:readmes; pnpm spec:verify:strict"
        status: pass
    human_judgment: false
  - id: D3
    description: "Phase close: every gate matches 12-BASELINE.md plus this phase's added cases, and one full no-file pnpm test:pg (vitest leg and the features/ Postgres leg) is green"
    requirement: TEN-01
    verification:
      - kind: integration
        ref: "env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg: 450 files 6992 passed | 2 expected fail | 1 skipped; BDD leg 41 files 1588 passed | 44 skipped"
        status: pass
    human_judgment: false

duration: 13min
completed: 2026-12-02
status: complete
plan_head_before: a3831216e7b79107985ac2f440466c4ce4e3d42a
plan_head_after: b5d2460ab33899f8b29a90a0b6cd8cdfae3c3447
commits: 2
---

# Phase 12 Plan 04: Spec notes, documents and phase close Summary

**ADR-EA-018 decision 10 and BEH-EA-328 now say where tenancy derivation lives (`TenancyCatalogue`) and why core keeps its own `partitioned | directory | none` vocabulary, the overview, traceability and sql README follow the move with no dropped `TenantScope` name left, and the phase closes on every gate plus one full Postgres run (features leg included) with only this phase's added cases differing from the baseline.**

## Performance

- **Duration:** 13 min
- **Started:** 2026-12-02T22:30:00Z (approximate)
- **Completed:** 2026-12-02T22:46:00Z (approximate)
- **Tasks:** 3
- **Files modified:** 6 (plus this SUMMARY); no `src`, test, pin, `knip.json` or baseline file

## Accomplishments

- ADR-EA-018 Revision 1.8 (decision 10: `Auth.make` validates through `TenancyCatalogue`, the vocabulary paragraph with the two-rule observation, the Implemented line, a `Revision note (phase 12)`). BEH-28 Revision 1.18 (BEH-EA-233 prose re-pointed; BEH-EA-328 names the three-pass `violations`, the vocabulary note and the deferred unification). REQUIREMENT blocks untouched.
- `spec/overview.md` 1.21, `spec/traceability.md` 1.101 (sources row, two re-worded rows, four new rows for `TenancyMatrixPins.test.ts`, `TenancyCatalogue.test.ts`, `TenancyCatalogue.postgres.test.ts` and `tenancy-composition.steps.test.ts`), and the `packages/sql/README.md` sentence.
- The two spec lines 12-03 flagged are fixed: `spec/behaviors/28-tenancy.md` BEH-EA-233 and the `TenantScoped.test.ts` traceability row.
- Phase close recorded below; `12-VALIDATION.md` statuses all green, Wave 0 boxes ticked, `wave_0_complete: true`, `status: draft` left for validate-phase.

## Task Commits

1. **Task 1: ADR-EA-018 1.8 and BEH-28 1.18** - `73d54a50` (docs)
2. **Task 2: overview, traceability and sql README** - `b5d2460a` (docs)
3. **Task 3: phase close** - the `docs(12-04): close phase 12 gates` commit carrying this file and `12-VALIDATION.md` (its own hash cannot be in a file it contains; `git log --oneline -1 -- .planning/phases/12-tenancy-catalogue/12-04-SUMMARY.md` names it)

**Plan metadata:** the `docs(12-04)` STATE, ROADMAP and REQUIREMENTS commit.

## Verification lines

- **TEN-04 check:** TEN-04 note checked against CoreTables.ts header and the v1.0 Phase 5 shape-C verdict. The `CoreTables.ts` header says it "is a classification, not a schema (ADR-EA-004)" and its `Tenancy` doc defines `partitioned`, `directory` (a membership stamp resolved across tenants) and `none`; the Phase 5 research rejected folding `directory` into `TenantScoped.Tenancy` ("widens a public union for a core-only distinction"). Both notes restate that and nothing else; no decision changed and no REQUIREMENT block was edited.
- **Stale-name grep:** `git grep -nE "TenantScope\.(partitionedTables|directoryTables|TENANT_SETTING|coverage|DeclaredTable|Coverage|RlsOptions)" -- packages features examples docs spec ':!*CHANGELOG.md'` prints nothing (exit 1). The P1 describe title in `CoreTablePins.test.ts` ("the two TenantScope lists") names no export and was left, as no pin file changes outside a `Pin change:` commit.
- **Acceptance greps (Tasks 1 and 2):** ADR `| Revision | 1.8 |` 1, `TenancyCatalogue` on 4 lines, `CoreTables.Tenancy` 1, `Revision note (phase 12)` 1; BEH-28 `| Revision | 1.18 |` 1, `CoreTables.Tenancy` 1, `TenantScope.partitionedTables` 0; overview `| Revision | 1.21 |` 1 and `TenancyCatalogue` on 2 lines; traceability `| Revision | 1.101 |` 1 and the four new test paths on 4 rows; README `TenantScope's lists` 0.
- **Close-commit guard:** `git log --format=%h 343210da.. -- knip.json` prints nothing; no pin, baseline or gate file is in this plan's commits, and the close commit carries only this file and `12-VALIDATION.md`.
- **Postgres hygiene:** Docker reachable and port 55435 free before the run; no `awthaq-test-pg-*` container left after it; the `dawa-*` containers (55432, 55433, 5000, 59000) were not touched.

## Phase close: baseline against close

Run once each on the final tree (HEAD `b5d2460a`), SQLite gates with `AWTHAQ_POSTGRES_URL` unset.

| Gate | Baseline (12-BASELINE.md, HEAD 841a195a) | Close | Difference explained |
|------|------------------------------------------|-------|----------------------|
| `npx tsc -b tsconfig.json` | 0 `error TS` | 0 `error TS` | none |
| `npx tsc -p tsconfig.test.json` | 0 `error TS`, 2 `warning TS377149` | 0 `error TS`, 2 `warning TS` | none |
| `pnpm test` files | 437 passed, 10 skipped (447) | 439 passed, 11 skipped (450) | +3 files: `TenancyMatrixPins`, `TenancyCatalogue`, `TenancyCatalogue.postgres` (skipped on SQLite) |
| `pnpm test` tests | 6858 passed, 2 expected fail, 52 skipped (6912) | 6918 passed, 2 expected fail, 54 skipped (6974) | +60 passed = 46 matrix pin + 13 catalogue + 1 `TenantScope` key-set case; +2 skipped = the two Postgres-only stub-table tests |
| `pnpm test:bdd` | 40 files; 1581 passed, 44 skipped (1625) | 41 files; 1587 passed, 45 skipped (1632) | +1 file and +6 passed (`tenancy-composition`, SQLite) and +1 skipped (its Postgres describe) |
| `pnpm circular` | clean | clean | none |
| `pnpm check:error-tags` | 165 / 137 | 165 internal and 137 wire | none |
| `pnpm check:contract-tests` | 21 plugin classes | all 21 plugin classes | none |
| `pnpm check:transactions` | clean | clean | none |
| `pnpm check:readmes` | clean | clean | none |
| `pnpm spec:verify:strict` | PASS 32 FAIL 0 SKIP 0 | `PASS: 32   FAIL: 0   SKIP: 0` | none |
| `pnpm knip` | exit 1, `Unused files (165)` | exit 1, `Unused files (165)`; all 165 rows under `.claude/`, `.codex/`, `.reports/`; the `^(packages\|features\|spec\|examples\|scripts)/` filter prints nothing (0 rows) | none |
| `pnpm test:pg`, vitest leg | 447 files, 6930 passed, 2 expected fail, 1 skipped (6933) | 450 files, 6992 passed, 2 expected fail, 1 skipped (6995) | +3 files; +62 passed = the 60 above + the 2 Postgres stub-table tests that run here; skipped equal |
| `pnpm test:pg`, BDD leg | 40 files; 1581 passed, 44 skipped (1625) | 41 files; 1588 passed, 44 skipped (1632) | +1 file, +7 passed (`tenancy-composition` SQLite 6 plus its Postgres describe 1); skipped equal |

The two expected fails are the same two as the baseline. Every difference equals a case this phase added; none is unexplained.

**CI confirmation open (no git remote); local full `pnpm test:pg` on Debian `postgres:16`: vitest leg `Test Files  450 passed (450)`, `Tests  6992 passed | 2 expected fail | 1 skipped (6995)`; BDD leg `Test Files  41 passed (41)`, `Tests  1588 passed | 44 skipped (1632)`; exit 0.**

- **Leg 1 verdict (from 12-01):** confirmed: the real 17-plugin composition migrates on one Postgres schema, so the features pin keeps its Postgres describe.
- **Features Postgres leg in this full run:** it ran. The BDD leg gained 7 passed tests over the baseline with the skipped count unchanged at 44, and the SQLite-only `pnpm test:bdd` skips exactly one more (45), so `tenancy-composition.steps.test.ts`'s Postgres describe executed and passed against `enableRls` over the real composition's `auth.tenancy`.
- **Known intermittents:** none appeared (no StoreContract timeout, no `TenantMiddleware` 404 under the full Postgres run); no re-run was needed.

## Follow-ups (pre-existing, not fixed in phase 12)

Both hazards existed before this phase, are pinned by it as they behave today, and were left unfixed on purpose (the phase's rule is byte-for-byte behavior).

1. **`TenantScope.enableRls` is not atomic.** A non-plain identifier in a plugin declaration fails with a plain `Error` after the core tables already received their policy. Pinned in `packages/sql/test/TenancyCatalogue.postgres.test.ts` (`enableRls refuses a non-plain identifier with a plain Error after covering the core tables`). A fix would validate every identifier before the first statement or run the DDL in one transaction.
2. **A plugin table that shares a core table's name replaces the core table's policy** (matrix case 39): the table is covered twice and the second `CREATE POLICY`/`ALTER` wins. Pinned in `packages/core/test/TenancyMatrixPins.test.ts`. A fix would refuse the collision in `TenancyCatalogue.violations` (a new `Auth/TenancyDeclarationInvalid` cause, so a behavior change and a new pin).
3. **Unifying the two Derived-parent rules stays deferred** (CONTEXT). Validation resolves a parent by the declaring plugin, its direct `dependsOn` and the stamped core tables; coverage resolves by name over what the call covers. The matrix pin (cases 17-23, 27, 38, 39) is the guard for any later unification.

## Decisions Made

- The TEN-04 notes restate the existing rationale only (directory and none have no plugin-kind counterpart; folding them in would make the catalogue carry schema facts, ADR-EA-004). They add no decision and change no REQUIREMENT block.
- The ADR-EA-004 link in decision 10 points at `004-database-neutral-models.md`, the file that exists under that number, the same ADR `CoreTables.ts` cites.

## Deviations from Plan

None - plan executed exactly as written. The two spec lines 12-03 left (BEH-EA-233 and the `TenantScoped.test.ts` traceability row) were part of this plan's edits as the plan and its instructions specify.

## Issues Encountered

- The first multi-gate shell block exceeded the 120 s tool timeout in the knip step and moved to the background; it completed normally and its logs are the figures above. No gate failed.
- `export -n` is not valid in the shell used; harmless (the gates ran with `AWTHAQ_POSTGRES_URL` unset by `unset`/`env -u`).

## Authentication Gates

None.

## Known Stubs

None.

## Threat Flags

None. Documentation only; no endpoint, auth path or schema changed. T-12-14 (notes only, REQUIREMENT blocks untouched, strict spec check green), T-12-15 (one full no-file Postgres run, no intermittent, numbers against the baseline) and T-12-17 (no `knip.json`, pin, baseline or gate edit; knip filter prints nothing) are met; T-12-16 is recorded under Follow-ups.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Phase 12 is complete: TEN-01 (real composition pinned and confirmed on Postgres), TEN-02 (catalogue), TEN-03 (one predicate, dropped names gone, changeset) and TEN-04 (vocabulary note) all have their evidence. CI confirmation stays open until a remote exists.
- `gsd/phase-12` is stacked on the unmerged `gsd/phase-11`; the user merges.

## Self-Check: PASSED

- Files found: the six modified files and this SUMMARY.
- Commits found on `gsd/phase-12`: 73d54a50, b5d2460a (`git rev-list --count a3831216..b5d2460a` is 2).
- Acceptance greps, the stale-name grep and `pnpm spec:verify:strict` re-run and passing after the last spec edit.

---
*Phase: 12-tenancy-catalogue*
*Completed: 2026-12-02*

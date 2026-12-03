---
phase: 12-tenancy-catalogue
plan: 03
subsystem: database
tags: [tenancy, rls, catalogue, pins, changeset, sql, test-kit]

requires:
  - phase: 12-tenancy-catalogue (plan 02)
    provides: TenancyCatalogue and the delegating aliases on TenantScope this plan removes
provides:
  - "TenantConformance and the plugin contract runner derive declared tables from TenancyCatalogue.declared"
  - "One Pin change commit: five pin and coverage test files name TenancyCatalogue and CoreTables, proven name-only by 12-pin-neutral.sh"
  - "TenantScope exports only enableRls, disableRls and withTenant"
  - ".changeset/tenancy-catalogue.md with one Migration: paragraph per dropped name"
affects: [12-04]

actuals:
  tokens: 9000
  tasks: 3
  commits: 3

tech-stack:
  added: []
  patterns:
    - "a pin changes in its own commit with a Pin change: paragraph carrying the neutrality script's output"
    - "one home per name: TenantScoped owns TENANT_SETTING, CoreTables the core lists, TenancyCatalogue the declared types and coverage"

key-files:
  created:
    - .planning/phases/12-tenancy-catalogue/12-pin-neutral.sh
    - .changeset/tenancy-catalogue.md
  modified:
    - packages/test/src/TenantConformance.ts
    - packages/test/src/internal/contractRunner.ts
    - packages/core/test/TenancyMatrixPins.test.ts
    - features/features/_guard/tenancy-composition.steps.test.ts
    - packages/sql/test/CoreTablePins.test.ts
    - packages/sql/test/TenantScope.postgres.test.ts
    - packages/sql/test/TenantScoped.test.ts
    - packages/sql/src/TenantScope.ts
    - packages/sql/src/CoreTables.ts
    - packages/sql/src/TenantScoped.ts
    - packages/sql/test/TenancyCatalogue.test.ts

key-decisions:
  - "12-pin-neutral.sh also drops a trailing comma before a closing bracket: oxfmt wrapped one CoreTablePins call (the longer name passes the line width) and added a comma, which is formatter output, not a content edit"

patterns-established:
  - "Neutrality script normalizes imports, the moved reference names, whitespace and formatter trailing commas; anything else showing CHANGED is a real edit"

requirements-completed: []  # TEN-03 closes in 12-04 (Postgres confirmation and phase-close gates); deliberately not marked here

coverage:
  - id: D1
    description: "TenantConformance and the contract runner take declared tables from TenancyCatalogue.declared; no src file builds { plugin, table, tenancy } from a tenancy record; the four contract-runner messages are untouched"
    requirement: TEN-03
    verification:
      - kind: unit
        ref: "TenantConformance, runPluginContractTests and the 6 plugin Contract tests: 8 files, 1048 passed on SQLite; TenantConformance and TeamRecords on Postgres 8 passed; check:contract-tests 21 plugin classes"
        status: pass
    human_judgment: false
  - id: D2
    description: "One Pin change: commit re-points the five pin and coverage files name-only; 12-pin-neutral.sh prints unchanged for each"
    requirement: TEN-03
    verification:
      - kind: unit
        ref: "12-pin-neutral.sh HEAD over the five files: five unchanged lines; pins pass on SQLite (67) and the Postgres pin files (32)"
        status: pass
    human_judgment: false
  - id: D3
    description: "TenantScope keeps exactly disableRls, enableRls and withTenant; no dropped-name reference remains under packages, features, examples or docs; enableRls keeps its call shape and coverage"
    requirement: TEN-03
    verification:
      - kind: unit
        ref: "packages/sql/test/TenancyCatalogue.test.ts 'TenantScope keeps only enableRls, disableRls and withTenant'; git grep over packages features examples docs prints nothing"
        status: pass
      - kind: integration
        ref: "env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg TenancyCatalogue.postgres, TenantScope.postgres, CoreTablePins, TenantConformance: 4 files, 29 passed; the four listed pin files again before this SUMMARY: 4 files, 68 passed"
        status: pass
    human_judgment: false

duration: 14min
completed: 2026-12-02
status: complete
plan_head_before: 28fe10f4b7427d2e13aed01e2234b20bb7a51cb5
plan_head_after: 21b6459a91abfb105bb6fa38c58c0db1db02ee9a
commits: 3
---

# Phase 12 Plan 03: Consumers, pin re-point and TenantScope export removal Summary

**The two test-kit rebuilders read `TenancyCatalogue.declared`, five pin files moved to the new names in one `Pin change:` commit proven name-only, and `TenantScope` dropped `partitionedTables`, `directoryTables`, `TENANT_SETTING`, `coverage`, `DeclaredTable`, `Coverage` and `RlsOptions`, with a changeset carrying one `Migration:` paragraph per name.**

## Performance

- **Duration:** 14 min
- **Tasks:** 3
- **Files:** 2 created, 11 modified (13 files, +106/-66 lines)

## Accomplishments

- `TenantConformance` lost its `declaredTables` helper (both callers use `TenancyCatalogue.declared([config.plugin])`); `declarationProblems` loops the same call. Eight `problems.push` calls and the four messages are unchanged.
- The `Pin change:` commit `4d0c9729` re-points `TenancyMatrixPins`, `tenancy-composition.steps`, `CoreTablePins`, `TenantScope.postgres` and `TenantScoped.test` while both names still resolved; `12-pin-neutral.sh HEAD` prints `unchanged` for all five (output is in the commit body).
- `TenantScope` is down to `enableRls`, `disableRls`, `withTenant`; `enableRls` takes `TenancyCatalogue.CoverageOptions`; the policies and `withTenant` read `TenantScoped.TENANT_SETTING`. A key-set test pins the surface.
- `.changeset/tenancy-catalogue.md`: `@awthaq/sql` minor, `@awthaq/test` and `@awthaq/core` patch, a paragraph describing `TenancyCatalogue`, seven `Migration:` paragraphs, a closing paragraph on the surviving three Effects.

## Task Commits

1. **Task 1: conformance and contract runner read TenancyCatalogue.declared** - `53e8d1aa` (refactor)
2. **Task 2: re-point tenancy pins (Pin change:)** - `4d0c9729` (test)
3. **Task 3: TenantScope drops the seven names, changeset** - `21b6459a` (refactor)

**Plan metadata:** the `docs(12-03)` close commit carrying this file, STATE.md and ROADMAP.md.

## Verification lines

- **Pin change script:** `unchanged` x5 (TenancyMatrixPins, tenancy-composition.steps, CoreTablePins, TenantScope.postgres, TenantScoped.test). Commit counts: `CoreTablePins` 2, `TenantScope.postgres` 8, `TenantScoped.test` 6, `TenancyMatrixPins` 2, `tenancy-composition.steps` 2, `TenancyCatalogue.postgres.test.ts` 1 (not touched).
- **Stale grep:** `git grep -nE "TenantScope\.(partitionedTables|directoryTables|TENANT_SETTING|coverage|DeclaredTable|Coverage|RlsOptions)" -- packages features examples docs ':!*CHANGELOG.md'` prints nothing (exit 1).
- **`pnpm test` vs baseline:** `Test Files  439 passed | 11 skipped (450)`, `Tests  6918 passed | 2 expected fail | 54 skipped (6974)`. 12-02 closed at 6917 passed; the one more is the new key-set case. No failure, no known intermittent seen.
- **`pnpm test:bdd`:** `Test Files  41 passed (41)`, `Tests  1587 passed | 45 skipped (1632)` on SQLite.
- **Other gates:** `pnpm circular` clean; `pnpm check:error-tags` `165 internal and 137 wire`; `pnpm check:contract-tests` all 21 plugin classes; `pnpm check:transactions` clean; `pnpm knip` prints only `Unused files (165)` and nothing under `packages|features|spec|examples|scripts`; `npx tsc -b` and `npx tsc -p tsconfig.test.json` 0 `error TS`; `features/_guard` on SQLite `3 passed`, 8 tests passed, 1 skipped.
- **Postgres run lines:** Task 1: `pnpm test:pg packages/test/test/TenantConformance.test.ts packages/organization/test/TeamRecords.test.ts` 2 files, 8 passed. Task 2: `TenantScope.postgres`, `CoreTablePins`, `TenantScoped` 3 files, 32 passed. Task 3: `TenancyCatalogue.postgres`, `TenantScope.postgres`, `CoreTablePins`, `TenantConformance` 4 files, 29 passed. Before this SUMMARY: `TenancyCatalogue.postgres`, `TenantScope.postgres`, `CoreTablePins`, `TenancyMatrixPins` 4 files, 68 passed. No `awthaq-test-pg-*` container left after any run; the `dawa-*` containers were not touched. The `features/` Postgres leg stays for 12-04's no-file `pnpm test:pg`.

## Decisions Made

- `12-pin-neutral.sh` normalizes a trailing comma before a closing bracket. After the re-point, `oxfmt` wrapped one `CoreTablePins` `TenancyCatalogue.coverage({ includeDirectory, plugins, includeKeyed })` call over several lines and added a trailing comma, which the first version of the script reported as `CHANGED`. The wrap is forced by the longer name, so it is formatter output. The script was refined in the same (unpushed) commit and the commit amended; the diff of that file was reviewed by eye and the only non-name change is that wrap.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Neutrality script rejected an oxfmt call wrap**
- **Found during:** Task 2, running `12-pin-neutral.sh HEAD` on the new commit
- **Issue:** the plan names only a re-wrapped import as an allowed `CHANGED`; here a call expression wrapped and gained a trailing comma, so the script printed `CHANGED` for `CoreTablePins.test.ts`.
- **Fix:** read the diff (only the one wrap plus name changes), then taught the script to ignore a trailing comma before a closing bracket; amended the Task 2 commit (script plus message with the five `unchanged` lines). No pin literal, assertion or case changed.
- **Files modified:** `.planning/phases/12-tenancy-catalogue/12-pin-neutral.sh`
- **Commit:** `4d0c9729`

**Total deviations:** 1 auto-fixed. **Impact:** none on behavior; the commit message states the reason.

## Issues Encountered

- `npx oxfmt` with several file arguments printed "Expected at least one target file" and formatted nothing; running it per file worked.
- The P1 title in `CoreTablePins.test.ts` still reads "the two TenantScope lists and their order": left as is (the script does not normalize it and the plan's grep is for `TenantScope.<name>` references). Cosmetic; 12-04 or a later touch may reword it.

## Authentication Gates

None.

## Known Stubs

None.

## Threat Flags

None. No new endpoint, auth path or file access; T-12-11 (name-only pin commit, script output in the body, commit-count gates, Postgres leg-2 file untouched), T-12-12 (same `TENANT_SETTING` constant, Postgres pins pass) and T-12-13 (same declared list, conformance on SQLite and Postgres) are met.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- 12-04 owns TEN-04 (spec notes) and TEN-03's close. Two spec lines still name dropped names and are 12-04's to update: `spec/behaviors/28-tenancy.md:74` (`TenantScope.partitionedTables is that view`) and `spec/traceability.md:250` (`TenantScope.coverage per tenancy kind`, the `TenantScoped.test.ts` row). They are outside this plan's stale-grep scope (`packages features examples docs`).
- CI confirmation stays open (no git remote), as in Phases 8-11.

## Self-Check: PASSED

- Files found: `12-pin-neutral.sh`, `.changeset/tenancy-catalogue.md`, the eleven modified files.
- Commits found on `gsd/phase-12`: 53e8d1aa, 4d0c9729, 21b6459a (`git rev-list --count 28fe10f4..HEAD` is 3).
- Acceptance greps re-run and passing (TenantScope exports 0, `TenantScoped.TENANT_SETTING` x4, `^Migration:` x7, `"@awthaq/sql": minor` x1).

---
*Phase: 12-tenancy-catalogue*
*Completed: 2026-12-02*

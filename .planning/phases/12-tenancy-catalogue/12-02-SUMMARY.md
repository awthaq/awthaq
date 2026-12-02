---
phase: 12-tenancy-catalogue
plan: 02
subsystem: database
tags: [tenancy, rls, catalogue, identifier, sql, auth-link]

requires:
  - phase: 12-tenancy-catalogue (plan 01)
    provides: the matrix, real-composition and Postgres pins this move had to keep green unedited
provides:
  - "@awthaq/sql TenancyCatalogue namespace: declared, violations, coverage and the types DeclaredTable, CoverageOptions, Coverage, Violation"
  - "packages/sql/src/internal/Identifier.ts isPlain, the one identifier predicate"
  - "Auth.make holding no tenancy derivation: it maps the first violation and sets auth.tenancy from the catalogue"
affects: [12-03, 12-04]

actuals:
  tokens: 6018
  tasks: 3
  commits: 4

tech-stack:
  added: []
  patterns:
    - "catalogue module in @awthaq/sql imports only CoreTables and a type; TenantScope depends on it, never the reverse"
    - "delegating aliases keep the old TenantScope names alive for one plan so consumers and pins move separately"

key-files:
  created:
    - packages/sql/src/TenancyCatalogue.ts
    - packages/sql/src/internal/Identifier.ts
    - packages/sql/test/TenancyCatalogue.test.ts
  modified:
    - packages/sql/src/TenantScope.ts
    - packages/sql/src/SealedColumn.ts
    - packages/sql/src/index.ts
    - packages/core/src/Auth.ts

key-decisions:
  - "declared and violations take a module-private structural parameter type (Declaring) instead of two more exported names; the public runtime and type surface stays the list in the plan"
  - "violations computes all three passes and returns every refusal; Auth.make takes the first, which is the one the old throwing passes reached first"

patterns-established:
  - "Each identifier caller keeps its own failure shape on top of the shared isPlain: SealedColumn/InvalidDeclaration with field, a plain Error in TenantScope, cause Identifier in the catalogue"

requirements-completed: [TEN-02]  # TEN-03 is shared with 12-03/12-04 and is deliberately not marked here

coverage:
  - id: D1
    description: "TenancyCatalogue.coverage is TenantScope.coverage's body moved byte for byte; TenantScope delegates; every 12-01 pin and the existing coverage pins pass unedited on SQLite and Postgres"
    requirement: TEN-02
    verification:
      - kind: unit
        ref: "packages/core/test/TenancyMatrixPins.test.ts, packages/sql/test/CoreTablePins.test.ts, features/features/_guard/tenancy-composition.steps.test.ts"
        status: pass
      - kind: integration
        ref: "env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg (no file): vitest leg 450 files / 6991 passed, BDD leg 41 files / 1588 passed"
        status: pass
    human_judgment: false
  - id: D2
    description: "TenancyCatalogue.declared and violations reproduce Auth.ts's derivation as data: three whole passes in order, original detail texts, Global skipped in the identifier pass, stamped core parents accepted, cycle lookup by name across plugins"
    requirement: TEN-02
    verification:
      - kind: unit
        ref: "packages/sql/test/TenancyCatalogue.test.ts (13 tests)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Auth.make only calls the catalogue: same TenancyDeclarationInvalid tag, fields, messages and check order, auth.tenancy in link order"
    requirement: TEN-02
    verification:
      - kind: unit
        ref: "packages/core/test/TenancyMatrixPins.test.ts (46), AuthTenancy.test.ts, LinkErrors.test.ts"
        status: pass
    human_judgment: false
  - id: D4
    description: "One identifier predicate: the regex lives only in internal/Identifier.ts; SealedColumn and TenantScope keep their failure shapes"
    requirement: TEN-03
    verification:
      - kind: unit
        ref: "packages/sql/test/SealedColumn.test.ts, packages/sql/test/TenancyCatalogue.postgres.test.ts#enableRls refuses a non-plain identifier with a plain Error after covering the core tables"
        status: pass
    human_judgment: false

duration: 8min
completed: 2026-12-02
status: complete
plan_head_before: 569f4876706a34867f99529bfecb97b3061a2a91
plan_head_after: 6e00ceed0dc97d9d736e3cc2258ffd62d7391265
commits: 4
---

# Phase 12 Plan 02: Tenancy catalogue Summary

**One `TenancyCatalogue` in `@awthaq/sql` now owns tenancy declaration validation (`violations`), the `auth.tenancy` list (`declared`) and RLS coverage (`coverage`); `Auth.make` only calls it, and a single `isPlain` predicate replaces the identifier regex copies, with every 12-01 pin passing unedited on SQLite and Postgres.**

## Performance

- **Duration:** 8 min
- **Started:** 2026-12-02T22:14:00Z (approximate)
- **Completed:** 2026-12-02T22:22:53Z
- **Tasks:** 3
- **Files modified:** 3 created, 4 modified

## Accomplishments

- Tracer: `coverage` moved into `TenancyCatalogue.ts` byte for byte (only the options type renamed `CoverageOptions`), `TenantScope.coverage` is now `TenancyCatalogue.coverage`, `enableRls` calls it, the root exports `TenancyCatalogue`. Pins green on SQLite and on Postgres before anything else moved.
- `declared` and `violations` written test first (RED `c3bbc4ac`, GREEN `24383fb6`): 13 cases covering order, detail texts, case 27 (cycle lookup by name across plugins), the bounded walk, stamped core parents, empty inputs and the export key set.
- `internal/Identifier.ts` holds the only copy of the regex among the three callers; `SealedColumn` still throws `SealedColumn/InvalidDeclaration` with `field`, `TenantScope` still throws its plain `Error` text, the catalogue reports `cause: "Identifier"`.
- `Auth.ts` lost its regex, `declaredTenancy` and the body of `checkTenancy` (85 lines out, 12 in); it no longer imports `CoreTables` or `TenantScope`.

## Task Commits

1. **Task 1 (tracer): move coverage behind TenantScope, export from the root** - `a6fdae4d` (refactor)
2. **Task 2 RED: specify declared and violations** - `c3bbc4ac` (test)
3. **Task 2 GREEN: declared, violations, one identifier predicate** - `24383fb6` (feat)
4. **Task 3: Auth.make calls the catalogue** - `6e00ceed` (refactor)

**Plan metadata:** the `docs(12-02)` close commit carrying this file, STATE.md, ROADMAP.md and REQUIREMENTS.md.

## Verification lines

- **Tracer gate:** end-of-phase mode, `<verify>` automated only: it was run end to end after the Task 1 commit and passed (SQLite pins, `features/_guard`, `tsc -b`, `tsc -p tsconfig.test.json`, `pnpm circular`, Postgres pin files), so expansion proceeded.
- **`pnpm test` vs baseline:** `Test Files  439 passed | 11 skipped (450)`, `Tests  6917 passed | 2 expected fail | 54 skipped (6973)`. Baseline 6858 passed / 52 skipped; the difference is the 46-case matrix pin plus 13 new catalogue tests (+59 passed) and the two skipped Postgres-only stub-table tests (+2 skipped). No failure, no known intermittent seen.
- **Error tags:** `error-tags: 165 internal and 137 wire error tags, none shared`.
- **Other gates:** `pnpm circular` clean, `pnpm check:transactions` clean, `pnpm knip 2>&1 | grep -E '^(packages|features|spec|examples|scripts)/'` printed nothing, `npx tsc -b` and `npx tsc -p tsconfig.test.json` show 0 `error TS`.
- **Postgres run lines:** `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/sql/test/TenancyCatalogue.postgres.test.ts packages/sql/test/TenantScope.postgres.test.ts packages/sql/test/CoreTablePins.test.ts packages/core/test/TenancyMatrixPins.test.ts packages/core/test/AuthTenancy.test.ts` gave `Test Files  5 passed (5)`, `Tests  77 passed (77)`. The no-file `pnpm test:pg` exited 0: vitest leg `Test Files  450 passed (450)`, `Tests  6991 passed | 2 expected fail | 1 skipped (6994)` (12-01's 6976 plus the 2 stub-table Postgres tests plus 13 catalogue tests); BDD leg `Test Files  41 passed (41)`, `Tests  1588 passed | 44 skipped (1632)`, including `[leak-guard] features/_guard/tenancy-composition.steps.test.ts apps=0 sqlClients=0`, so the real-composition Postgres leg ran. No `awthaq-test-pg-*` container left; the `dawa-*` containers were not touched.
- **Pins untouched:** `git diff --quiet 569f4876 -- packages/core/test packages/sql/test/CoreTablePins.test.ts packages/sql/test/TenantScope.postgres.test.ts packages/sql/test/TenantScoped.test.ts packages/sql/test/TenancyCatalogue.postgres.test.ts features/features` exits 0. Commit counts: `CoreTablePins.test.ts` 1, `TenancyMatrixPins.test.ts` 1, `AuthTenancy.test.ts` 3, `TenancyCatalogue.test.ts` 2 (RED then GREEN).
- **Acceptance greps:** all pass (moved skipped text 1 in the catalogue and 0 in `TenantScope`; catalogue has 2 imports and none from `TenantScope`; regex copies 0 / 0 / 1; `isPlain` count 2 / 2; plain-Error text 1 in `TenantScope`; no `Identifier` in `index.ts`; `Auth.ts` has 0 `declaredTenancy|identifiersOf|IDENTIFIER`, 0 `CoreTables`, 0 code-line `TenantScope`, 2 `TenancyCatalogue.(violations|declared)(order)`, 1 `plugin.tenancy`, 2 `Auth/TenancyDeclarationInvalid`).

## Files Created/Modified

- `packages/sql/src/TenancyCatalogue.ts` - `declared`, `violations`, `coverage` and their types; imports only `CoreTables`, a type from `TenantScoped` and `isPlain`
- `packages/sql/src/internal/Identifier.ts` - `isPlain`, private to the package
- `packages/sql/test/TenancyCatalogue.test.ts` - behavior cases for `declared`, `violations`, `coverage(undefined)` and the export key set
- `packages/sql/src/TenantScope.ts` - delegating aliases (`DeclaredTable`, `RlsOptions`, `Coverage`, `coverage`), `enableRls` calls the catalogue, `identifier` tests with `isPlain`
- `packages/sql/src/SealedColumn.ts` - tests with `isPlain`
- `packages/sql/src/index.ts` - `export * as TenancyCatalogue` and a header sentence
- `packages/core/src/Auth.ts` - `checkTenancy` and `tenancy:` call the catalogue

## Decisions Made

- `declared` and `violations` take a module-private structural `Declaring` type rather than the plan's inline literals: identical public surface (no extra exported name), written once instead of twice.
- `violations` returns every refusal and `Auth.make` throws the first; since the three passes run in the old order and each old pass threw its first hit, the first element is the same refusal the old code threw.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Test fixture literal widened `kind` to `string`**
- **Found during:** Task 2 (GREEN verify, `npx tsc -p tsconfig.test.json`)
- **Issue:** the `coverage(undefined)` expectation in the new test built entries with `kind: "column"` through `.map`, which typed as `string` and did not satisfy `Coverage`.
- **Fix:** `kind: "column" as const`.
- **Files modified:** `packages/sql/test/TenancyCatalogue.test.ts`
- **Verification:** `tsc -p tsconfig.test.json` 0 errors, 13 tests pass.
- **Committed in:** `24383fb6` (the GREEN commit, which is what makes the test file's commit count 2)

---

**Total deviations:** 1 auto-fixed (1 test typing bug in this plan's own new file), plus the `Declaring` type choice noted under Decisions.
**Impact on plan:** none; no pin touched, no behavior change.

## Issues Encountered

None. `oxfmt` reflowed the `.map` callbacks in `coverage` (formatting only; the logic, order and texts are the moved ones).

## Authentication Gates

None.

## Known Stubs

None.

## Threat Flags

None. No new endpoint, auth path or file access; the move keeps the T-12-06..T-12-10 mitigations (byte-for-byte `coverage`, one regex, three whole passes, no schema facts in the catalogue, no import cycle).

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- 12-03 can move the consumers (`auth.tenancy`-reading code, the two `coverageOf` lines in the 12-01 pins) onto `TenancyCatalogue` and drop `TenantScope`'s seven pass-through names with the `Pin change:` commit and the `Migration:` changeset; the delegating aliases and `TenantScope.coverage` are what it removes.
- TEN-03 stays open: the code half (one predicate) is done here, the export removal and changeset are 12-03, the spec notes 12-04.
- CI confirmation stays open (no git remote), as in Phases 8-11.

## Self-Check: PASSED

- Files found: `TenancyCatalogue.ts`, `internal/Identifier.ts`, `TenancyCatalogue.test.ts`.
- Commits found on `gsd/phase-12`: a6fdae4d, c3bbc4ac, 24383fb6, 6e00ceed (`git rev-list --count 569f4876..HEAD` is 4).
- Acceptance greps and the pin-untouched diff guard re-run and passing.

---
*Phase: 12-tenancy-catalogue*
*Completed: 2026-12-02*

---
phase: 13-one-declared-order-per-records-listing
plan: 12
subsystem: testing
tags: [phase-close, gates, postgres, validation, knip, collation]

requires:
  - phase: 13-one-declared-order-per-records-listing
    provides: "13-01 to 13-11: baseline, declaration API, adoption of every listing, read-ban, pins deleted, spec and docs"
provides:
  - "every phase gate measured once against 13-BASELINE.md, each difference explained"
  - "one full no-file pnpm test:pg on the Debian postgres:16 image, both legs green"
  - "13-VALIDATION.md filled: per-requirement statuses, Wave 0 ticked, wave_0_complete true"
  - "CI confirmation recorded as open (no git remote)"
affects: [verify-work phase 13, milestone close]

actuals:
  tokens: 9000
  tasks: 2
  commits: 1

tech-stack:
  added: []
  patterns: ["knip check that sees unused-export rows: grep for ^Unused plus tracked source directories anywhere in the line"]

key-files:
  created: []
  modified:
    - .planning/phases/13-one-declared-order-per-records-listing/13-VALIDATION.md
    - packages/test/test/support/Listings.ts

key-decisions:
  - "A knip finding the plan's own filter could not see was reported, fixed outside this plan by the orchestrator (42673bfb) and then the gates were re-run in full"
  - "The formatting slip that fix left behind was corrected in a separate whitespace-only commit (1af30cb4) rather than waving format:check through"

requirements-completed: [ORD-05, ORD-01, ORD-02, ORD-03, ORD-04]

coverage:
  - id: D1
    description: "Every phase gate matches 13-BASELINE.md plus this phase's added cases minus the 22 deleted pin runs"
    requirement: "ORD-03"
    verification:
      - kind: other
        ref: "tsc -b, tsc -p tsconfig.test.json, pnpm test, pnpm test:bdd, pnpm circular, pnpm check:error-tags, check:contract-tests, check:transactions, check:readmes, pnpm spec:verify:strict, pnpm format:check, pnpm knip (filtered), 13-order-census-check.sh --end"
        status: pass
    human_judgment: false
  - id: D2
    description: "Full no-file pnpm test:pg (vitest and BDD legs) green on the Debian postgres:16 image"
    requirement: "ORD-05"
    verification:
      - kind: integration
        ref: "env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg (7068 passed, 1588 passed)"
        status: pass
    human_judgment: false
  - id: D3
    description: "CI confirmation on the Debian postgres:16 image is not obtainable (no git remote)"
    requirement: "ORD-05"
    verification: []
    human_judgment: true
    rationale: "Hosted CI is unavailable; recorded as open, as Phases 8-12 did"

plan_head_before: 42673bfbcb24fba0151f39003b2c292427b76898
plan_head_after: 1af30cb4afc810e46f0aa3e121a07787a78f869d

duration: 35min
completed: 2026-12-03
status: complete
---

# Phase 13 Plan 12: Phase Close Summary

**Every Phase 13 gate re-measured at `1af30cb4` against the baseline (unit +77 tests, Postgres +76 passed and +1 skipped, all else equal), one full Debian `postgres:16` run green on both legs, the validation map filled, CI confirmation open.**

CI confirmation open (no git remote); local full `pnpm test:pg` on Debian `postgres:16`: vitest leg `Test Files  451 passed (451)`, `Tests  7068 passed | 2 expected fail | 2 skipped (7072)`; BDD leg `Test Files  41 passed (41)`, `Tests  1588 passed | 44 skipped (1632)`; exit 0; no `awthaq-test-pg-*` container left; the `dawa-*` containers were not touched.

## Performance

- **Duration:** about 35 min (gate re-run started 2026-12-03T03:14:06Z, finished about 03:35Z; a first pass earlier in the session stopped on the knip finding below)
- **Tasks:** 2
- **Files modified:** 2 (`13-VALIDATION.md`, and the formatting fix `packages/test/test/support/Listings.ts`)

## Baseline vs close

Measured at `1af30cb4` (source identical to `42673bfb` apart from whitespace in one test fixture). Outputs saved under `scratchpad/13-close2/`.

| Gate | Baseline | Close | Difference explained by |
|------|----------|-------|-------------------------|
| `npx tsc -b tsconfig.json` | exit 0, no output | exit 0, no output | equal |
| `npx tsc -p tsconfig.test.json` | 0 `error TS`; 2 `warning TS377149` in `TestingHarnessSteps.ts` | 0 `error TS`; the same 2 warnings | equal |
| `pnpm test` (unit) | `439 passed \| 11 skipped (450)` files; `6918 passed \| 2 expected fail \| 54 skipped (6974)` | `440 passed \| 11 skipped (451)` files; `6995 passed \| 2 expected fail \| 54 skipped (7051)` | +99 added cases (13-02 +3, 13-03 +25, 13-04 +16, 13-05 +15, 13-06 +12, 13-07 +8, 13-08 +10, 13-09 +10) minus the 22 deleted pin runs (11 pins x 2 modes) = +77; files +5 new test files (`KeysetOrder`, `KeysetOrder.types`, `KeysetSqlOrder`, `RecordsContract.list`, `RecordsContract.list.types`) minus 4 deleted `RecordOrderPins` files = +1; expected fail and skipped unchanged |
| `pnpm test:bdd` | `41 passed (41)`; `1587 passed \| 45 skipped (1632)` | the same | equal |
| `pnpm circular` | no findings | no findings | equal |
| `pnpm check:error-tags` | 165 internal and 137 wire, none shared | the same | equal |
| `pnpm check:contract-tests` | all 21 plugin classes | the same | equal |
| `pnpm check:transactions` | no bare `sql.withTransaction` | the same | equal |
| `pnpm check:readmes` | every README matches | the same | equal |
| `pnpm spec:verify:strict` | `PASS: 32   FAIL: 0   SKIP: 0` | `PASS: 32   FAIL: 0   SKIP: 0` | equal |
| `pnpm lint` | exit 1: 2 errors (`Saml.ts:401:29`, `OrganizationMigrations.ts:564:29`), 7 `require-yield` warnings (`RequestContextSteps.ts`) in tracked code; 144 warnings under untracked `.claude/` | exit 1: the same 2 errors and 7 warnings at the same lines; only untracked-tool-directory warnings besides | equal |
| `pnpm format:check` | not recorded in the baseline (clean at 13-11) | `All matched files use the correct format` after `1af30cb4` | `42673bfb` left `Listings.ts` unformatted; fixed below |
| `pnpm knip` (exit code, headings, filter) | exit 1; `Unused files (165)` only, all under untracked `.claude/`, `.codex/`, `.reports/`; old filter prints nothing | exit 1; `Unused files (165)` only; `grep -E '^Unused\|packages/\|features/\|spec/\|examples/\|scripts/' \| grep -v '^\.(claude\|codex\|reports)/'` prints only that heading; old filter prints nothing | equal after `42673bfb`; see deviation 1 |
| `13-order-census-check.sh --end` | n/a (script created by 13-01) | `end: chronological=0 localeCompare=0 handwritten=12 cited=12 offenders=0`, exit 0 | as designed |
| `pnpm test:pg` vitest leg | `450 passed (450)` files; `6992 passed \| 2 expected fail \| 1 skipped (6995)` | `451 passed (451)` files; `7068 passed \| 2 expected fail \| 2 skipped (7072)` | +76 passed and +1 skipped = +77 tests as in the unit leg (the one skip is the SQLite-only probe in `RecordsContract.list.test.ts`, which Postgres skips); files +1 as above |
| `pnpm test:pg` BDD leg | `41 passed (41)`; `1588 passed \| 44 skipped (1632)` | the same | equal |

The two expected fails are the baseline's (`packages/test/test/PluginMigrations.test.ts`, `packages/web/test/Session.test.ts`). No known intermittent (StoreContract `:memory:` case, `TenantMiddleware` 404) appeared in either full run. Manual item of 13-VALIDATION.md: the orchestrator read BEH-EA-036's collation paragraph (`spec/behaviors/05-persistence-stratum.md:144`) against the criteria and found it faithful (canonical keys exact, collation keys self-consistent, `COLLATE "C"` not used); recorded here as done by the orchestrator.

## Accomplishments

- Every gate of 13-BASELINE.md measured again on the finished phase; every count difference is accounted for by the phase's added and deleted cases.
- ORD-05: one full no-file `pnpm test:pg` (vitest and BDD legs) passed on the Debian `postgres:16` image the script starts on port 55435.
- `13-VALIDATION.md`: each requirement row carries the commands the plans ran and a green status, the Wave 0 boxes are ticked (read-ban negatives noted as living in `packages/test/test/RecordsContract.list.types.test.ts`), `wave_0_complete: true`, `status: draft` left.
- ORD-04's unclassified edge probe was reviewed by hand rather than by a script: the offset walks of 13-04 (Membership `sortDirection` and offset) and 13-06 (SCIM `startIndex`), the SCIM wire tests and the admin cursor goldens (`git diff --quiet 29778433 -- packages/admin/test` exit 0) all pass unedited.

## Task Commits

1. **Task 1: every gate once and one full Postgres run** - no commit by design (the SUMMARY is written, committed with Task 2); a whitespace-only fix `1af30cb4` (style) was needed for the `format:check` gate.
2. **Task 2: validation map filled and the close commit** - `docs(13-12): close phase 13 gates` (`13-VALIDATION.md` and this SUMMARY only), hash in the final message.

**Plan metadata:** the state, roadmap and requirements commit follows the close commit.

## Files Created/Modified

- `.planning/phases/13-one-declared-order-per-records-listing/13-VALIDATION.md` - filled map, Wave 0 ticked, `wave_0_complete: true`
- `.planning/phases/13-one-declared-order-per-records-listing/13-12-SUMMARY.md` - this record
- `packages/test/test/support/Listings.ts` - whitespace only (`1af30cb4`), see deviation 2

## Decisions Made

- The plan's knip filter was widened rather than the finding waved through (deviation 1).
- The `format:check` failure was fixed with a one-file whitespace commit, kept out of the close commit so the close commit carries only the two planned files.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] A knip finding the plan's filter could not see**
- **Found during:** Task 1 (first pass at `2c7d899c`)
- **Issue:** `pnpm knip` printed a second heading, `Unused exports (1)`: `entryId  packages/test/test/support/Listings.ts:244:14`, an `export` added in 13-03 (`e0886fb6`) and used only inside the file. The plan's filter `^(packages|features|spec|examples|scripts)/` prints nothing for it because unused-export rows put the name before the path.
- **Fix:** the orchestrator dropped the `export` in commit `42673bfb` ("fix(13): keep the Listings fixture's entryId private") and I resumed at that HEAD, re-ran every gate, and used a filter that also matches `^Unused` and a path anywhere in the line, excluding the untracked tool directories. It prints only `Unused files (165)`.
- **Files modified:** `packages/test/test/support/Listings.ts` (outside this plan, by the orchestrator)
- **Verification:** `pnpm knip` heading list is `Unused files (165)` only; `RecordsContract.list.test.ts` 11 passed; `tsc -p tsconfig.test.json` 0 errors.
- **Committed in:** `42673bfb`

**2. [Rule 1 - Bug] `pnpm format:check` failed after that fix**
- **Found during:** Task 1 (gate re-run at `42673bfb`)
- **Issue:** with `export` gone the `entryId` declaration fits on one line; `42673bfb` kept it on two, so `oxfmt --check` reported `packages/test/test/support/Listings.ts`.
- **Fix:** `npx oxfmt packages/test/test/support/Listings.ts` and a separate commit; 1 insertion, 2 deletions, whitespace only. The plan says to change no test file, so this is the one exception, taken because the gate was red on a file this phase touched and the fix is mechanical.
- **Files modified:** `packages/test/test/support/Listings.ts`
- **Verification:** `pnpm format:check` clean; `tsc -p tsconfig.test.json` 0 errors; `RecordsContract.list.test.ts` 11 passed. The unit, BDD, spec, lint and knip outputs predate this whitespace change and cannot differ; the Postgres run came after it.
- **Committed in:** `1af30cb4`

**Total deviations:** 2 auto-fixed (both Rule 1). **Impact:** none on behavior; both fixes are about the `entryId` fixture export.

### Phase-level deviations flagged by the planner (recorded here as the plan asked)

- 12 plans instead of the nine-plan shape, split for context cost.
- `list.unordered` (a non-empty reason enforced) instead of `exempt` for six operations.
- `listed` is an `Effect` and carries `pages`; `order: Keyset.Order<never>`.
- New test files instead of edits to the Keyset pins (`KeysetOrder.test.ts`, `KeysetOrder.types.test.ts`, `KeysetSqlOrder.test.ts`, `RecordsContract.list.test.ts`, `RecordsContract.list.types.test.ts`).

## Issues Encountered

A `rm -f` of a gate-output directory was refused by the safety check (unset-variable removal); the re-run wrote to a fresh directory `13-close2` instead.

## Known Stubs

None.

## Next Phase Readiness

Phase 13 is complete locally: all five ORD requirements pass their acceptance. Open item: CI confirmation of ORD-05 on the Debian `postgres:16` image (no git remote), carried as in Phases 8-12. `13-pin-map-check.sh` static mode fails by design now that the pin files are deleted; it must not be used as a gate.

## Self-Check: PASSED

- `13-VALIDATION.md` contains `wave_0_complete: true` once and `RecordsContract.list.types.test.ts` twice; this file contains `CI confirmation open`.
- `git status --short --untracked-files=no -- packages examples features spec docs .changeset knip.json` prints nothing; `git log 29778433.. -- knip.json` prints nothing.
- Commits `42673bfb` and `1af30cb4` are ancestors of HEAD; no `awthaq-test-pg-*` container remains.

---
*Phase: 13-one-declared-order-per-records-listing*
*Completed: 2026-12-03*

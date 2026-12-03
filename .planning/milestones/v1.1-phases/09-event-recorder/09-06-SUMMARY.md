---
phase: 09-event-recorder
plan: 06
subsystem: testing
tags: [guard, authevents, recorder, spec, adr, traceability, phase-close]

requires:
  - phase: 09-event-recorder
    provides: "TestEvents.record (09-01) and the adopted capture sites of 09-02..09-05"
provides:
  - "packages/test/test/TestEvents.guard.test.ts: EXEMPT (nine files at exact counts), CAPTURE, captureLines, scan, offenders"
  - "ADR-EA-054 rev 1.1, BEH-EA-354 in 25-testing-harness.md rev 1.17, traceability.md rev 1.97 naming the recorder and the guard"
  - "phase-close gate table against the Phase 8 close column, AdminWorld x3, no-src proof"
affects: [phase 10 onward (tests capture AuthEvents only through TestEvents.record), verify-work for phase 9]

actuals:
  tokens: 17700
  tasks: 3
  commits: 4
plan_head_before: 07834a972231a4f1c70cf096c8ee18f8c1b451df
plan_head_after: 81e90cf083df639a1c939043067bfbb2581a658a

tech-stack:
  added: []
  patterns:
    - "a repository guard walks the test trees and compares per-file counts of a line rule against an exact-count exempt map; stale entries are offenders"
    - "guard sample lines are built from joined fragments so the guard has no hit under its own rule"

key-files:
  created:
    - packages/test/test/TestEvents.guard.test.ts
  modified:
    - spec/decisions/054-test-observation-off-the-ports.md
    - spec/behaviors/25-testing-harness.md
    - spec/traceability.md
    - packages/admin/test/support/events.ts

key-decisions:
  - "EXEMPT counts were measured on the adopted tree with the plan's M1 rule before writing the guard: nine files, 23 lines, equal to the plan's list"
  - "The traceability Change History entry says 'the TestEvents recorder and guard tests' instead of naming both files, so `grep -c TestEvents.guard.test.ts spec/traceability.md` is 2 as the acceptance criterion requires"
  - "AdminTestEvent (a type no admin test imports any more) removed to bring knip back to the baseline rows"

requirements-completed: [EVT-03, EVT-04]

coverage:
  - id: D1
    description: "The guard passes on the adopted tree and fails on an unlisted capture, a raised or lowered count and a stale entry"
    requirement: EVT-03
    verification:
      - kind: unit
        ref: "packages/test/test/TestEvents.guard.test.ts (5 passed); three recorded mutations red"
        status: pass
    human_judgment: false
  - id: D2
    description: "ADR-EA-054 rev 1.1 and BEH-EA-354 name TestEvents; traceability lists both test files; spec check passes"
    requirement: EVT-04
    verification:
      - kind: other
        ref: "pnpm spec:verify:strict: PASS 32 FAIL 0 SKIP 0"
        status: pass
    human_judgment: false
  - id: D3
    description: "The five AdminWorld scenarios pass three runs in a row on the recorder, steps and feature file unedited"
    requirement: EVT-04
    verification:
      - kind: e2e
        ref: "pnpm --filter @awthaq/features exec vitest run features/09-admin-and-impersonation/27-admin-impersonation.steps.test.ts (x3, 37 passed each, apps=0 sqlClients=0)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Every phase gate matches the Phase 8 close column except the expected new tests; no production src outside packages/test/src changed"
    verification:
      - kind: other
        ref: "gate table below; git diff --exit-code --name-only dc9fd718 HEAD -- 'packages/*/src' ':(exclude)packages/test/src' exit 0"
        status: pass
    human_judgment: false

duration: 25min
completed: 2026-12-02
status: complete
---

# Phase 9 Plan 06: Capture guard, spec revisions and phase close Summary

**A guard test keeps hand-written `AuthEvents` captures out of every test tree (nine exempt files at exact counts, red under three recorded mutations), ADR-EA-054 rev 1.1 and BEH-EA-354 name the `TestEvents` recorder, the AdminWorld feature passes three runs in a row unedited, and every gate matches the Phase 8 close.**

## Performance

- **Duration:** about 25 min
- **Completed:** 2026-12-02
- **Tasks:** 3
- **Files modified:** 5 (1 created, 4 modified)

## Accomplishments

- `TestEvents.guard.test.ts` counts non-comment lines with a dot followed by the word `stream` or `subscribe` under `packages/*/test`, `features` and `examples`, and fails on an unlisted file, a count off by one in either direction, or a stale entry. On the adopted tree the offender list is `[]`. The guard has zero hits of its own (`grep -cE '[.](stream|subscribe)\b'` prints 0).
- `EXEMPT` has the nine files, each with its BASE-05 reason in a comment: core `AuthEvents.test.ts` 9, `AuthEvents.types.test.ts` 2, `AuthEventsUnitOfWork.test.ts` 2; features `EventsSteps.ts` 4, `EventsWorld.ts` 2, `ReactSteps.ts` 1, `_guard/world-table.steps.test.ts` 1; `examples/plugin-template/test/Template.test.ts` 1; `packages/test/test/TestEvents.test.ts` 1 (23 lines). An independent `grep | awk` count of the tree before writing the guard gave exactly these nine files and counts.
- ADR-EA-054 is at 1.1 (decisions 2 and 4 and the consequences name the recorder and the guard), `25-testing-harness.md` at 1.17 (BEH-EA-354 gains the recorder requirement block and the two new test paths), `traceability.md` at 1.97 (ADR row extended, two new rows after the `TestMailbox.test.ts` row). No new behaviour id.
- AdminWorld: three consecutive runs, 37 passed each, leak guard `apps=0 sqlClients=0`; `AdminSteps.ts` and `27-admin-impersonation.feature` are byte-identical to `dc9fd718`.

## Task Commits

1. **Task 1: capture guard, edge cases, recorded mutations (tracer)** - `bdc8ca52` (test)
2. **Task 2: ADR-EA-054 1.1, BEH-EA-354, traceability 1.97** - `311f24a6` (docs)
3. **Task 3: phase close** - no planned source edit; the gate run found one regression of this phase, fixed in `81e90cf0` (fix, see Deviations)

**Plan metadata:** the `docs(09-06)` commit that carries this file, STATE.md, ROADMAP.md and REQUIREMENTS.md.

The tracer gate: the Task 1 `<verify>` was re-run after the commit (5 passed, probe file absent), logged `Tracer verified end-to-end - expanding`.

## Recorded mutations

The original guard was saved with `cp` to `$TMPDIR/awthaq-p9/guard.orig` before the first mutation and restored with `cp` after (b) and (c); `cmp` against the saved copy reports identical, `test ! -e packages/test/test/zzGuardProbe.ts` exits 0, nothing was staged while a mutation was applied.

| Mutation | Edit | Exit | Offender line | Result |
|----------|------|------|---------------|--------|
| (a) planted probe | new `packages/test/test/zzGuardProbe.ts`: `export const probe = (events: { stream: unknown }) => events` followed by the dot-stream member access | 1 | `packages/test/test/zzGuardProbe.ts: 1 capture line(s), not in EXEMPT` | red (1 failed, 4 passed); probe deleted |
| (b) raised count | `TestEvents.test.ts` entry 1 to 2 | 1 | `packages/test/test/TestEvents.test.ts: 1 capture line(s), EXEMPT says 2` | red; restored from the saved copy |
| (c) removed entry | the `ReactSteps.ts` entry deleted | 1 | `features/step-definitions/ReactSteps.ts: 1 capture line(s), not in EXEMPT` | red; restored from the saved copy |

## Findings: dangling BEH-EA-359 citations in `@awthaq/test` (reported, not fixed)

`git grep -n "BEH-EA-359" -- packages/test`; the id has no definition in `spec/` (`git grep -q BEH-EA-359 -- spec` exits 1). The mailbox is specified as BEH-EA-354, so these four citations should read BEH-EA-354 in a later cleanup:

- `packages/test/src/TestMailbox.ts:1`
- `packages/test/test/TestAuthApp.test.ts:21`
- `packages/test/test/TestMailbox.test.ts:1`
- `packages/test/test/TestMailbox.test.ts:28`

## Phase-close gates (SQLite leg)

Run once each at HEAD `81e90cf0` (the gates before the knip fix ran at `311f24a6`; the fix touches one test-support file, after which `tsc -b` 0 errors, test typecheck 0 errors with the same two warnings, `pnpm lint` 151 warnings, `pnpm test:bdd`, knip and the admin package tests (262 passed) were re-run). Logs in `$TMPDIR/awthaq-p9/g-*.log`. Env: `env -u AWTHAQ_POSTGRES_URL`.

| Gate | Exit | Summary line | Phase 8 close | Verdict |
|------|------|--------------|---------------|---------|
| `tsc -b tsconfig.json` | 0 | 0 `error TS`; one `TS377000` (`EventCapture.types.ts(28,6)`) | exit 0; one TS377000 at (30,6) | matches (same warning, line moved 30 to 28 by the retarget in 09-02) |
| `tsc -p tsconfig.test.json` | 0 | 0 `error TS`; two `TS377149` in `TestingHarnessSteps.ts` (851, 853) | exit 0; same two | matches |
| `pnpm circular` | 0 | no findings | exit 0 | matches |
| `pnpm check:error-tags` | 0 | 164 internal and 137 wire, none shared | same | matches |
| `pnpm check:transactions` | 0 | no bare `sql.withTransaction` | same | matches |
| `pnpm check:contract-tests` | 0 | all 21 plugin classes | 21 | matches |
| `pnpm lint` | 0 | 151 warning lines: 87 `.claude/`, 53 `.codex/`, 4 `.reports/`, 7 `RequestContextSteps.ts` `require-yield` | 151, same split | matches |
| `pnpm format:check` | 1 | `Format issues found in above 26 files`, all 26 rows `.codex/`; `Finished on 1310 files` | exit 1, 26 `.codex/` rows; 1307 files | matches (exit 1 accepted; files +3: +4 new tracked test/src files, -1 deleted `EventCapture.ts`) |
| `pnpm check:readmes` | 0 | every package README matches | exit 0 | matches |
| `pnpm workspace:check` | 0 | 29 packages and 3 examples | same | matches |
| `pnpm test:bdd` | 0 | Test Files 40 passed (40); Tests 1581 passed, 44 skipped (1625) | 40 / 1581 / 44 | matches |
| `pnpm test` | 0 | Test Files 431 passed, 9 skipped (440); Tests 6772 passed, 2 expected fail, 29 skipped (6803) | 429 + 9 skipped; 6755 passed, 2 expected fail, 27 skipped (6784) | matches plus expected additions: files +2 (`TestEvents.test.ts`, `TestEvents.guard.test.ts`), passed +17 (12 + 5 cases), expected fail unchanged; skipped +2 is the finding below |
| `pnpm coverage` | 0 | Statements 91.81, Branches 85.32, Functions 87.14, Lines 92.33; same 431 / 9 / 6772 / 2 / 29 as `unit` | 91.80 / 85.31 / 87.12 / 92.32 (floors 89 / 83 / 84 / 90) | matches (every axis at or above the baseline, +0.01 to +0.02) |
| `pnpm spec:verify:strict` | 0 | PASS 32, FAIL 0, SKIP 0 | PASS 32 | matches |
| `pnpm knip` | 1 | filtered form `$ knip`, `Unused files (165)`, `[ELIFECYCLE]`; `git diff --quiet ac07af3c HEAD -- knip.json` exit 0 | exit 1; Unused files (165) | matches after the fix below (first run also printed `Unused exported types (1)`) |
| `pnpm package:smoke` | 0 | 30 `package:smoke: PASS`, 0 other | 30 PASS | matches |

Postgres leg: not run (optional per CONTEXT; this phase changes no SQL-specific code, and the only production-tree change is test tooling).

### Skipped +2 explained

The Phase 8 close column records 27 skipped; this run and the orchestrator's wave-2 gate record 29. The two extra skipped cases are the two unheld hook-reach controls added to `packages/organization/test/OrganizationLiveGate.sql.test.ts` by commit `e7f62714` (WR-01, after the Phase 8 close record; `08-VERIFICATION.md` line 52 and `08-REVIEW-DISPOSITION.md` record it). `git merge-base --is-ancestor ac07af3c e7f62714` is true. The skipped list (`vitest --reporter=json`) shows that file at 4 skipped, 29 in total; no `.skip`, `skipIf`, `todo` or `runIf` line was added by phases 9's plans (`git diff ac07af3c HEAD -- packages features examples` has none). Passed +17 and skipped +2 sum to the total moving from 6784 to 6803 (+19).

### AdminWorld x3 (EVT-04)

| Run | Command | Exit | Test Files | Tests | Leak guard |
|-----|---------|------|-----------|-------|------------|
| 1 | `pnpm --filter @awthaq/features exec vitest run features/09-admin-and-impersonation/27-admin-impersonation.steps.test.ts` | 0 | 1 passed | 37 passed (37) | `apps=0 sqlClients=0` |
| 2 | same | 0 | 1 passed | 37 passed (37) | `apps=0 sqlClients=0` |
| 3 | same | 0 | 1 passed | 37 passed (37) | `apps=0 sqlClients=0` |

The negative step (no `impersonationStarted` after a refused impersonate) is among the 37 and passed in each run. `git diff --exit-code dc9fd718 -- features/step-definitions/AdminSteps.ts features/features/09-admin-and-impersonation/27-admin-impersonation.feature` exit 0. Plan 09-02 recorded run 1 earlier; these three runs are the "three in a row".

### No production code outside `packages/test/src`

`git diff --exit-code --name-only dc9fd718 HEAD -- 'packages/*/src' ':(exclude)packages/test/src'` exit 0, no output. The phase's `src` changes are the four files under `packages/test/src` (`TestEvents.ts`, `TestMailbox.ts`, `index.ts`, `internal/recording.ts`).

## Files Created/Modified

- `packages/test/test/TestEvents.guard.test.ts` - the guard: `EXEMPT`, `CAPTURE`, `captureLines`, `scan`, `offenders` and five cases
- `spec/decisions/054-test-observation-off-the-ports.md` - rev 1.1
- `spec/behaviors/25-testing-harness.md` - rev 1.17, BEH-EA-354 recorder requirement and implementation paths
- `spec/traceability.md` - rev 1.97
- `packages/admin/test/support/events.ts` - `AdminTestEvent` type removed

## Decisions Made

- The guard walks the file system rather than `git ls-files`, so an untracked directory under `examples/` is scanned too (today `examples/prototype-devtools/`, zero hits).
- `EXEMPT` is a `Map` and compared by equality, never at-most; a listed file at zero or missing is reported as `EXEMPT says N`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] knip reported `AdminTestEvent` as a new unused exported type**
- **Found during:** Task 3 (gate run)
- **Issue:** `packages/admin/test/support/events.ts` exported `AdminTestEvent`; its last importers were the admin tests that plan 09-04 moved onto `TestEvents.record`, so knip printed `Unused exported types (1)`, a row outside the baseline's `Unused files (165)`.
- **Fix:** removed the type and updated the header comment; `adminTestEvents` (still used by three tests) stays.
- **Files modified:** `packages/admin/test/support/events.ts`
- **Verification:** `pnpm knip` filtered output is exactly `$ knip`, `Unused files (165)`; `tsc -b` and `tsc -p tsconfig.test.json` 0 errors; `npx vitest run packages/admin/test` 262 passed.
- **Committed in:** `81e90cf0`

**2. [Plan inconsistency] traceability Change History wording**
- **Found during:** Task 2
- **Issue:** the plan's prescribed entry names `TestEvents.guard.test.ts`, which makes `grep -c "TestEvents.guard.test.ts" spec/traceability.md` print 3 (ADR row, history, new row) while the acceptance criterion requires 2.
- **Fix:** the entry reads `rows for the TestEvents recorder and guard tests`; the grep prints 2.
- **Files modified:** `spec/traceability.md`
- **Committed in:** `311f24a6`

---

**Total deviations:** 2 (1 Rule 1 bug, 1 plan wording)
**Impact on plan:** none on scope; both keep an acceptance criterion or a gate true.

## Issues Encountered

- `pnpm lint`, `pnpm format:check` and `pnpm knip` carry the untracked `.claude/`, `.codex/`, `.reports/` rows as in the baseline; they are environment, not regressions.
- `EventCapture.types.ts` still carries one `TS377000` warning, at line 28 instead of 30 after the 09-02 retarget (same warning, same file).

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- EVT-03 and EVT-04 are met; phase 9 is ready for `/gsd-verify-work` and the phase-close review.
- Later plans and phases capture `AuthEvents` through `TestEvents.record`; a new hand-written capture fails the guard unless a BASE-05-style reason adds an `EXEMPT` entry.
- Follow-up outside this plan: the four dangling `BEH-EA-359` citations above.

## Self-Check: PASSED

- `packages/test/test/TestEvents.guard.test.ts` exists; the three spec files carry the new revisions (1.1, 1.17, 1.97).
- Commits `bdc8ca52`, `311f24a6`, `81e90cf0` are ancestors of HEAD.
- `npx vitest run packages/test/test/TestEvents.guard.test.ts`: 5 passed; `test ! -e packages/test/test/zzGuardProbe.ts` exit 0; `pnpm spec:verify:strict` FAIL 0; `git grep -q BEH-EA-359 -- spec` exit 1.

---
*Phase: 09-event-recorder*
*Completed: 2026-12-02*

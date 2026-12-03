---
phase: 09-event-recorder
plan: 04
subsystem: testing
tags: [effect, authevents, recorder, admin, refute, testclock]

requires:
  - phase: 09-event-recorder
    provides: "09-01 TestEvents.record (Recording with events, waitFor, refute)"
provides:
  - "EVT-admin-1..9 (Admin, AdminAccounts, AdminGate, AdminUsers tests) record through TestEvents.record"
affects: [09-05 password and others, 09-06 guard and spec]

actuals:
  tokens: 1500
  tasks: 2
  commits: 2
plan_head_before: e8dc035de1999fe08f1cdb6c2603b078142e2f8b
plan_head_after: 9e55c73ba54737db5b33d545b8e7c343add4c637

tech-stack:
  added: []
  patterns:
    - "a collecting helper returns the recording's read (an Effect) and callers `yield* seen`"
    - "absence check = TestClock.adjust then recording.refute (clock turn plus a real-time window)"

key-files:
  created: []
  modified:
    - packages/admin/test/Admin.test.ts
    - packages/admin/test/AdminAccounts.test.ts
    - packages/admin/test/AdminGate.test.ts
    - packages/admin/test/AdminUsers.test.ts

key-decisions:
  - "Keep TestClock.adjust(10 ms) before both refutes (deviation from RESEARCH), so a publish scheduled on the test clock still lands inside the check"

requirements-completed: [EVT-02]

coverage:
  - id: D1
    description: "All nine admin capture rows (EVT-admin-1..9) record through TestEvents.record; no .stream/.subscribe line in the four files"
    requirement: EVT-02
    verification:
      - kind: unit
        ref: "npx vitest run packages/admin/test/{Admin,AdminAccounts,AdminGate,AdminUsers}.test.ts (56 passed)"
        status: pass
    human_judgment: false
  - id: D2
    description: "The two no-event cases keep their clock turn and assert absence with refute; snapshot reads, projections and orderings unchanged, no test removed"
    requirement: EVT-02
    verification:
      - kind: other
        ref: "per-file test counts equal before and after (18, 17, 15, 6); grep TestClock.adjust: Admin 6, AdminGate 4, none removed in the diff"
        status: pass
    human_judgment: false

duration: 12min
completed: 2026-12-02
status: complete
---

# Phase 9 Plan 04: Admin adoption of the event recorder Summary

**All nine admin capture rows (EVT-admin-1..9) now record through `TestEvents.record`; the two "no event published" cases keep their `TestClock.adjust` and assert absence with `recording.refute`, every snapshot read and projection is unchanged, and all four files pass at their previous counts.**

## Performance

- **Tasks:** 2 (1 tracer, 1 auto)
- **Files:** 4 modified (58 insertions, 135 deletions)

## Test counts (before and after, per file)

| File | Before | After |
|------|--------|-------|
| `Admin.test.ts` | 18 | 18 |
| `AdminAccounts.test.ts` | 17 | 17 |
| `AdminGate.test.ts` | 15 | 15 |
| `AdminUsers.test.ts` | 6 | 6 |

## Accomplishments

- `Admin.test.ts` (EVT-admin-1..3): both absence cases use `TestEvents.record(...)` then `yield* TestClock.adjust(Duration.millis(10))` then `yield* recording.refute(...)` (admin-1 by tag, admin-2 `() => true` over the impersonation-prefix filter); `collectStopped` returns `Effect.map(recording.events, ...)` projecting the four fields (IDS-006 comment kept), callers `yield* seen`.
- `AdminAccounts.test.ts` and `AdminUsers.test.ts` (EVT-admin-4, -9): `collectEvents` is `Effect.map(TestEvents.record(AuthEvents.is(adminTestEvents)), (recording) => recording.events)`; the `Ref.get(seen)` reads became `yield* seen`, filters and comparisons unchanged.
- `AdminGate.test.ts` (EVT-admin-5..8): `scenario` records the two denial tags and maps action-or-operation on the read after the clock turn (publish order kept); the three tests read `(yield* recording.events).flatMap(...)`.
- Unused `Fiber`, `Ref`, `Stream` imports and the `AdminTestEvent` type import removed.

## Task Commits

1. Task 1 (tracer): `7fec68f5` feat(09-04): Admin.test records through TestEvents; the two absence checks keep their clock turn and refute
2. Task 2: `9e55c73b` feat(09-04): AdminAccounts, AdminGate and AdminUsers record through TestEvents

## BASE-05 corrections (from RESEARCH, applied)

1. EVT-admin-1 is a refute (the BASE-05 table says it joins): it asserts that `auth.admin.impersonationDenied` is never published on self-impersonation.
2. EVT-admin-2 has the same shape: a nonexistent target publishes no `auth.admin.impersonation*` event.

## Deviations from Plan

**Kept-adjust deviation from RESEARCH (planned, recorded).** RESEARCH proposed dropping the `TestClock.adjust` before the two refutes; the plan keeps it and adds `refute` after it, so a publish scheduled on the test clock lands inside the check. Grep gate: `TestClock.adjust` is 6 in `Admin.test.ts` (same as HEAD) and 4 in `AdminGate.test.ts`.

**Execution deviations:** none. Every test was already `Effect.scoped`, so no scoping change was needed beyond adding `Effect.scoped` to the two refute cases in `Admin.test.ts` (they were not scoped before); this is the same adaptation 09-03 recorded.

**Total deviations:** 0 auto-fixed. **Impact:** none.

## Verification

- `npx tsc -b tsconfig.json`: 0 `error TS`. `npx tsc -p tsconfig.test.json`: 0 `error TS`.
- `npx vitest run` on the four files together: 4 files, 56 passed (18 + 17 + 15 + 6).
- Acceptance greps: `.stream|.subscribe` is 0 in all four files; `pollUnsafe` 0; `recording.refute(` 2; `TestClock.adjust` Admin 6, AdminGate 4 (AdminAccounts 4, AdminUsers 4 unchanged; no `TestClock.adjust` line removed in the diff); `Ref.get(seen)` across the three helper files 0.
- `oxfmt --check` on `packages/admin/test/*.test.ts` clean; `pnpm lint` has no row under `packages/admin/test/`.

## Known Stubs

None.

## Threat Flags

None. No network, auth or storage surface added. T-09-09 (vacuous absence check): clock turn kept before each refute, refute adds the real-time window, and positive-event cases on the same layers (EVT-admin-3) exist in the same file. T-09-17: per-file counts equal, reads/projections/adjusts kept. T-09-18: explicit-path staging only.

## Next Phase Readiness

Ready for 09-05. EVT-02 is shared with 09-05 and is released by `requirements.ready-ids` only after this SUMMARY commit.

## Self-Check: PASSED

- `7fec68f5` and `9e55c73b` are ancestors of HEAD.
- The four modified test files exist and pass at their recorded counts.

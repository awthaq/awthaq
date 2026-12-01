---
phase: 09-event-recorder
plan: 03
subsystem: testing
tags: [effect, authevents, recorder, adoption, core-tests]

requires:
  - phase: 09-event-recorder
    provides: "TestEvents.record / Recording (plan 09-01)"
provides:
  - "16 core/test adopt rows (EVT-core-1, -2, -16 to -29) record through TestEvents.record by relative import"
  - "Sessions.test.ts without any yield loop; both collecting helpers scoped"
affects: [09-04 admin, 09-05 other packages, 09-06 guard and spec]

actuals:
  tokens: 7450
  tasks: 3
  commits: 3
plan_head_before: 199d7658421067b615c89a4d522b11f2a705cd83
plan_head_after: 69c90bc63e5ae99adbda82c3e3293776bc30bca6

tech-stack:
  added: []
  patterns:
    - "core test reaches the recorder by ../../test/src/TestEvents.ts (tsc -b first), the src and lib AuthEvents meet by service key"
    - "case wrapped in Effect.scoped before Effect.provide to supply the recorder's Scope"
    - "narrowing inside a plain predicate through AuthEvents.is(...) guards (PublishedAny is not discriminated by _tag)"

key-files:
  created: []
  modified:
    - packages/core/test/AuditLog.test.ts
    - packages/core/test/AccountErasure.test.ts
    - packages/core/test/MailDispatch.test.ts
    - packages/core/test/RateLimitBudget.test.ts
    - packages/core/test/Verification.test.ts
    - packages/core/test/Sessions.test.ts

key-decisions:
  - "Both collecting helpers in Sessions.test.ts delete the yield loop instead of replacing it (RESEARCH Open Question 2); the contingency was not needed"
  - "Ordering of EVT-core-19 is asserted on recording.events payload tags, an exact list, stronger than the old take(2)"

requirements-completed: []

coverage:
  - id: D1
    description: "Every core adopt row records through TestEvents.record at its previous test count"
    requirement: EVT-02
    verification:
      - kind: unit
        ref: "npx vitest run on the six files: 210 passed (35+15+6+33+50+71), identical to before"
        status: pass
    human_judgment: false

duration: 15min
completed: 2026-12-02
status: complete
---

# Phase 9 Plan 03: Core adoption of the event recorder Summary

**Sixteen `core/test` capture sites now record through `TestEvents.record` via the relative import; Sessions lost all six 20-turn yield loops and the `collectReplays` helper is gone, at identical per-file test counts.**

## Task Commits

1. Task 1 (tracer, EVT-core-2): `37bf0c96` AuditLog bestEffort case through the relative import
2. Task 2 (EVT-core-1, -16, -17, -18, -26..29): `715779d8` AccountErasure, MailDispatch, RateLimitBudget, Verification
3. Task 3 (EVT-core-19..25): `69c90bc6` Sessions, loops gone

## Per-file test counts (before, after)

| File | Before | After |
| --- | --- | --- |
| AuditLog.test.ts | 35 | 35 |
| AccountErasure.test.ts | 15 | 15 |
| MailDispatch.test.ts | 6 | 6 |
| RateLimitBudget.test.ts | 33 | 33 |
| Verification.test.ts | 50 | 50 |
| Sessions.test.ts (memory and SQL suites) | 71 | 71 |

Total 210 before and after. No assertion edited to fit a result; no test deleted.

## How each row landed

- EVT-core-1: `record()` where the subscription was; `waitFor(() => true)` is the first event recorded and must be the `auth.token.replay` sentinel, so a leaked rollback event still fails.
- EVT-core-2: tracer, `waitFor("auth.user.created")`; metric assertion unchanged.
- EVT-core-16: `withDispatcher` keeps its collector shape, now `recording.events` mapped through `payloadOf`; `settle` kept.
- EVT-core-17, -18: `waitFor(() => true)` replaces the fiber join; assertions on the event unchanged.
- EVT-core-26: `waitFor(() => true, { nth: 2 })` then `events.length === 2` (adjacency).
- EVT-core-27, -28, -29: `waitFor` then `events.length === 1`; -28 deleted `collectReplays`; -29 keeps the `identifier` assertion. The exact counts held on first run, so no finding.
- EVT-core-19: one composed predicate; `waitFor(() => true, { nth: 2 })`; ordering asserted as `["auth.session.reuse", "auth.session.revoked"]` from the recording.
- EVT-core-20: `waitFor("auth.session.reuse")`, `waitFor(isFamilyRevoke)`, both `length === 1` counts kept from `recording.events`.
- EVT-core-21: `refute("auth.session.superseded")` is the zero-count assertion.
- EVT-core-22, -24: both `collecting` helpers are `Effect.scoped` around `record`; loop deleted; all twelve callers unchanged. No contingency caller was needed (all pass).
- EVT-core-23, -25: `waitFor` replaces the loop; list and count assertions read the mapped `recording.events`.

## Deviations from Plan

**1. [Rule 3 - Blocking] `payloadOf` passed point-free does not type-check.**
- **Issue:** `.map(AuthEvents.payloadOf)` raises TS2345 because `Array.map` hands the index as the `ParseOptions` argument.
- **Fix:** `.map((event) => AuthEvents.payloadOf(event))` in MailDispatch and Sessions (as the old code did).

**2. [Rule 3 - Blocking] `PublishedAny` is not discriminated by `_tag`.**
- **Issue:** plain predicates and post-reads in EVT-core-19 and -20 that read `event.reason`, `event.scope` and payload fields on `PublishedAny` raised TS2339.
- **Fix:** `AuthEvents.is("auth.session.reuse")` and `AuthEvents.is("auth.session.revoked")` guards inside the predicate (as 09-01 noted), and the EVT-core-19 asserts read the `payloadOf` mapped events, whose fields are unchanged.

**3. Minor.** Wrapping non-scoped cases needed `Effect.scoped` before `Effect.provide` (RateLimitBudget two cases, Verification four cases, Sessions five cases); the plan's "`Effect.scoped` supplies the scope" covers it. Unused `Stream`, `Fiber`, `Ref` imports removed per file.

## Verification

- `npx tsc -b tsconfig.json`: 0 `error TS`; `npx tsc -p tsconfig.test.json`: 0 `error TS`.
- `npx vitest run` on the six files: `Test Files 6 passed`, `Tests 210 passed`.
- `oxlint` clean on the six files; `pnpm lint` shows no row under `packages/core/test/`; `pnpm circular` ok.
- `git diff --exit-code dc9fd718` on `AuthEvents.test.ts`, `AuthEvents.types.test.ts`, `AuthEventsUnitOfWork.test.ts`: exit 0.
- Acceptance greps: `.stream|.subscribe` is 0 in all six files; `yieldNow` 0 in Sessions; `collectReplays` 0; `nth: 2` 1 in Verification; the reuse/revoked ordering line 1; `recording.refute(` 1.

## Known Stubs

None.

## Threat Flags

None. Test-only edits; no new surface. T-09-07 (assertion strength) mitigated by the equal per-file counts and the kept count and ordering assertions; T-09-08 by `tsc -b` before every vitest run; T-09-16 by explicit-path staging.

## Self-Check: PASSED

- All six modified files exist; commits `37bf0c96`, `715779d8`, `69c90bc6` are ancestors of HEAD.

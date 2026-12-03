---
phase: 09-event-recorder
plan: 02
subsystem: testing
tags: [features, worlds, testevents, recorder, bdd, scaffold-removal]

requires:
  - phase: 09-event-recorder
    provides: "TestEvents.record, Recording (events, waitFor, refute) from plan 09-01"
provides:
  - "Four Worlds (Admin, Password, Domain, Organization) record through TestEvents.record behind a local read cell"
  - "EventCapture.ts scaffold deleted; EventCapture.types.ts and the world-table guard retargeted to the recorder"
  - "Roles step (EVT-features-2) and webhooks denial step (EVT-features-6) on the recorder"
  - "EVT-04 first run: the five v1.0-breaking AdminWorld scenarios pass with AdminSteps.ts and the feature file unedited"
affects: [09-03 core, 09-04 admin, 09-05 password and others, 09-06 guard and spec]

actuals:
  tokens: 9000
  tasks: 3
  commits: 3
plan_head_before: 2e0f9a0eda822950f6f83e237b2cc362c2b426fc
plan_head_after: b9629164495d807dcc680cd3402b49691dc56bac

key-files:
  created: []
  modified:
    - features/step-definitions/AdminWorld.ts
    - features/step-definitions/PasswordWorld.ts
    - features/step-definitions/DomainWorld.ts
    - features/step-definitions/OrganizationWorld.ts
    - features/step-definitions/VerificationSteps.ts
    - features/step-definitions/UserFieldsSteps.ts
    - features/step-definitions/shared/EventCapture.types.ts
    - features/features/_guard/world-table.steps.test.ts
    - features/step-definitions/EventsSteps.ts
    - features/step-definitions/WebhooksSteps.ts
  deleted:
    - features/step-definitions/shared/EventCapture.ts

key-decisions:
  - "Each World holds a local Ref cell of the recording's read (Effect.succeed([]) until the layer builds) and passes Layer.effectDiscard(TestEvents.record(keep) ... Ref.set(cell, recording.events)) where the scaffold was; no shared TestEvents.tap helper (RESEARCH Open Question 1)"
  - "DomainWorld Probes gains `recorded` (the cell) and `events` becomes the read Effect, so Verification/UserFields steps use `yield* probes.events`"

requirements-completed: []

duration: 12min
completed: 2026-12-02
status: complete
---

# Phase 9 Plan 02: Features adoption of the recorder Summary

**The four BDD Worlds record through `TestEvents.record` behind a per-World read cell, the `captureEvents` scaffold is deleted, its type pin and World guard retarget the recorder, and the five AdminWorld scenarios that broke under a plain-fork recorder in v1.0 pass with their steps and feature file untouched.**

## Accomplishments

- AdminWorld: `taps: Layer.effectDiscard(TestEvents.record(AuthEvents.is(worldEvents)) ... Ref.set(events, recording.events))`; `AppHandle.events` is an `Effect`; `publishedEvents` reads it with no polling.
- PasswordWorld, OrganizationWorld, DomainWorld: same cell pattern with an unfiltered `TestEvents.record()`; DomainWorld's `Probes` gets `recorded` plus a read-only `events`.
- Scaffold `EventCapture.ts` removed with `git rm`; `EventCapture.types.ts` keeps its path and both claims (complete composition stays closed; missing breach `HttpClient` still does not serve) against `Layer.effectDiscard(TestEvents.record())`.
- World-table guard: `scaffolded` now means calls `TestEvents.record(` and imports `TestEvents` from `@awthaq/test`; only scaffolded Worlds may import it. The inline-subscription check and its message are byte-identical.
- EVT-features-2: the roles step awaits the assignment with `recording.waitFor(() => true)` and asserts the recorded count is 1. EVT-features-6: the denial recording lives in `world.scope` (`Scope.provide`), `denialActions` is the recording's publish order.

## Task Commits

1. Task 1 (tracer): `837ca74f` feat(09-02): AdminWorld records through TestEvents.record behind a read cell
2. Task 2: `075fb738` feat(09-02): Password, Domain and Organization Worlds record through TestEvents.record
3. Task 3: `b9629164` feat(09-02): delete the capture scaffold; roles and webhooks steps record through TestEvents

## Verification

- Admin feature: `Tests 37 passed (37)`, `[leak-guard] ... 27-admin-impersonation.steps.test.ts apps=0 sqlClients=0`; the verbose grep for the five v1.0-breaking scenarios prints 5; `git diff --exit-code dc9fd718 -- features/step-definitions/AdminSteps.ts features/features/09-admin-and-impersonation/27-admin-impersonation.feature` exit 0 (re-run after Task 3).
- Task 2 five feature files (password 15, persistence-stratum 05, verification-tokens 08, users-accounts 06, organization 35): before the edit `Test Files 5 passed (5)`, `Tests 224 passed (224)`; after the edit identical (5 files, 224 passed, 0 skipped); all leak-guards `apps=0 sqlClients=0`.
- Task 3 four files (world-table guard, 13-events, 34-webhooks, 27-admin): `Test Files 4 passed (4)`, `Tests 186 passed | 3 skipped (189)`.
- `pnpm test:bdd`: `Test Files 40 passed (40)`, `Tests 1581 passed | 44 skipped (1625)`, equal to 08-BASELINE and the orchestrator's figures; no leak-guard line with a non-zero count.
- `npx tsc -b tsconfig.json`: 0 `error TS`, the single baseline TS377000 warning (now at `EventCapture.types.ts(28,6)`, line moved by the shorter header). `npx tsc -p tsconfig.test.json`: 0 `error TS`, the two baseline TS377149 warnings in `TestingHarnessSteps.ts`.
- Greps: `git grep captureEvents -- features` and `git grep -F EventCapture.ts -- features` both exit 1; `.stream|.subscribe` count is 4 in `EventsSteps.ts` and 0 in `WebhooksSteps.ts`; `Ref.get(probes.events)` 0 in both step files; `TestEvents` appears 6 times in the guard; `git diff dc9fd718 -- packages/test/src/TestAuth.ts packages/core/src/Auth.ts` empty.
- `pnpm lint`: no output under `features/` other than the baseline `RequestContextSteps.ts` rows (none surfaced in the filtered view).

## Deviations from Plan

**1. [Rule 3 - Blocking] Explicit generic on the DomainWorld cell.**
- **Found during:** Task 2 (`tsc -b`)
- **Issue:** `Ref.makeUnsafe(Effect.succeed([]))` inferred `never[]`, not assignable to the `Probes.recorded` cell type.
- **Fix:** `Ref.makeUnsafe<Effect.Effect<ReadonlyArray<AuthEvents.PublishedAny>>>(Effect.succeed([]))`.
- **Files modified:** `features/step-definitions/DomainWorld.ts`
- **Commit:** `075fb738`

**2. [Rule 3 - Blocking] `Ref` import left unused in WebhooksSteps.ts.**
- **Issue:** `tsc` TS6133 once the `seen` Ref went; the plan allowed removing `Ref`/`Stream` imports only if unused, and both were. `Fiber` and `Stream` stay in `EventsSteps.ts` (other scenarios use them).
- **Commit:** `b9629164`

**Total deviations:** 2 auto-fixed (Rule 3). **Impact:** none on the plan's contract.

## Findings

- The expected red world-table guard between Task 1 and Task 3 was never run in between (the plan said not to); it is green at plan end.
- No dropped-events failure surfaced in any scenario (RESEARCH Pitfall 2 accepted risk did not materialise); every leak guard printed `apps=0 sqlClients=0`.
- EVT-04 is a first run only; the three-run check remains plan 09-06. EVT-02 is shared with 09-03/04/05 and EVT-04 with 09-06, so no requirement is marked complete here.

## Known Stubs

None.

## Threat Flags

None. Mitigations T-09-05 (recorder tap at the scaffold's position in the same memo map, positive event steps remain), T-09-06 (empty diff vs dc9fd718 on both admin files) and T-09-15 (explicit-path staging, `git rm` for the deletion) applied.

## Self-Check: PASSED

- `features/step-definitions/shared/EventCapture.ts` absent; the ten modified files present.
- Commits `837ca74f`, `075fb738`, `b9629164` are ancestors of HEAD.

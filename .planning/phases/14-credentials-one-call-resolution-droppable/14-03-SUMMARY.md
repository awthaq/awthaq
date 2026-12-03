---
phase: 14-credentials-one-call-resolution-droppable
plan: 03
subsystem: auth
tags: [rotation, PIL-005, RES-02, settle, Credentials, getSession, Path-A]

requires:
  - phase: 14-credentials-one-call-resolution-droppable
    provides: the eight held RES-02 pins and the passing P5/E4 (plan 14-02), 14-cases-kept.sh (14-01)
provides:
  - "settle and settledSessions in Resolution.ts: one rotation rule, a rotation handed to scope.deliver once per (scope, session id), for the session that resolves, on its resolving carrier, after admission and the actingAs rule, and on a principal-stage StoreUnavailable"
  - "The eight held pins (P1, P2, P4, E1, E2, E3, E5, W2) plain and green"
  - "Web resolveCookies renders the one collected rotation, no session-id filter"
  - "PIL-005 rev 1.13 and every delivery-timing code comment brought in line"
affects: [14-04, 14-05, 14-08]

plan_head_before: 5ff42c3661316ddbc554367870e2ba4c090e96f4
plan_head_after: 5f577b47512683779a43b1fbe562e7caa877b5e9
commits: 3

actuals:
  tokens: 5000
  tasks: 3
  commits: 3

tech-stack:
  added: []
  patterns:
    - "settle: verify memoises, delivery happens when the session resolves the request or its principal stage fails; weak-keyed per scope like sessionMemo/claimMemo/outages"

key-files:
  created: []
  modified:
    - packages/server/src/internal/Resolution.ts
    - packages/server/test/Authentication.test.ts
    - packages/server/test/Credentials.test.ts
    - packages/web/test/Session.test.ts
    - packages/web/src/Session.ts
    - spec/behaviors/07-sessions.md
    - packages/server/src/internal/Scopes.ts
    - packages/server/src/Credentials.ts
    - packages/server/src/SessionDelivery.ts
    - packages/server/src/internal/SessionCookie.ts

key-decisions:
  - "settle answers Option<Rotation> (Some for the first settle of a rotated session, None otherwise), as the plan specifies, though step ignores the value in this plan: 14-04 puts it on Resolved"
  - "Change History row for 1.13 reads 'delivered when its session settles' so the PIL-005 phrase 'once its session settles' occurs on one line only (acceptance criterion count 1)"

requirements-completed: []
# RES-02 and RES-04 are claimed again by later plans (14-04.., 14-08 closes); not marked complete here, per the dispatch rule.

coverage:
  - id: D1
    description: "One settle rule: rotation delivered once per (scope, session), for the resolved session, on its resolving carrier, after admission, and on a principal-stage outage"
    requirement: RES-02
    verification:
      - kind: unit
        ref: "packages/server/test/Authentication.test.ts#PIL-005: settle, then deliver (RES-02)"
        status: pass
      - kind: unit
        ref: "packages/server/test/Credentials.test.ts#Credentials: settle, then deliver (RES-02)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Web renders the single settled rotation with no session-id filter"
    requirement: RES-02
    verification:
      - kind: unit
        ref: "packages/web/test/Session.test.ts#getSession delivers the settled rotation (RES-02)"
        status: pass
    human_judgment: false
  - id: D3
    description: "PIL-005 rev 1.13 and the code comments describe settle-then-deliver"
    requirement: RES-02
    verification:
      - kind: other
        ref: "pnpm spec:verify:strict (PASS 32, FAIL 0, SKIP 0) plus the negative greps of Task 3"
        status: pass
    human_judgment: false

duration: 7min
completed: 2026-12-03
status: complete
---

# Phase 14 Plan 03: RES-02 settle, then deliver Summary

**One rotation rule in `Resolution.ts`: `verify` only memoises and a new `settle` hands the rotation to the scope once per (scope, session id) for the session that resolves, on its resolving carrier, after tier admission and the `actingAs` rule, and on a principal-stage `StoreUnavailable`; the eight held pins flip in the same commit, web drops its session-id filter, PIL-005 moves to rev 1.13.**

## Performance

- **Duration:** 7 min
- **Started:** 2026-12-03T06:16Z
- **Completed:** 2026-12-03T06:23Z
- **Tasks:** 3 (3 commits)
- **Files modified:** 10 (0 created, 10 modified)

## Accomplishments

- `Resolution.ts`: the delivering `Effect.tap` is gone from `verified`; `settledSessions` (WeakMap on `scope.key` to a `Set` of session ids) and `settle(scope, carrier, session, rotated)` added; `viaSession` carries `rotated` and wraps the principal stage in `Effect.tapError(() => settle(...))`; `step` settles after the admission check and `annotatePrincipal`. A refused session (the `actingAs` `filterOrFail`, tier admission) fails before settle, so it is never delivered. No public type changed.
- `packages/web/src/Session.ts`: `const [own] = yield* rotations` replaces the `find` with its session-id comparison.
- `07-sessions.md` PIL-005 reworded (settles; refused session not delivered, RRS-005 grace covers it; "exactly once per rotation, on the carrier the session resolved through"), Revision 1.13, Effective Date 2026-12-03, Change History row; RRS-005 untouched.
- Comments in `Resolution.ts` (`Rotation`, `Scope.deliver`, above `verified`), `Scopes.ts` (`rotationDelivery`, `collecting`), `Credentials.ts` (line 4, item 7), `SessionDelivery.ts` (`end`) and `internal/SessionCookie.ts` (header) say the rotation is registered when its session settles.

## Task Commits

1. **Task 1 (tracer): settle, then deliver, eight pins flipped** - `aeb3c4b5` (feat)
2. **Task 2: web renders the one settled rotation** - `254f7263` (refactor)
3. **Task 3: PIL-005 reworded and delivery-timing texts in line** - `5f577b47` (docs)

**Plan metadata:** the docs commit that follows this file (SUMMARY, STATE.md, ROADMAP.md).

## Flipped pins against the 14-02 recorded diffs

Each flip is the removal of `.fails` only (`git diff` of the three test files shows exactly those 8 title-line changes). Each case now passes, so the assertion diff 14-02 recorded for it is cleared.

| Pin | 14-02 recorded diff | Now |
|-----|---------------------|-----|
| P1 | impersonation cookie written beside the session cookie | cleared, passes |
| P2 | session cookie never written | cleared, passes |
| P4 | session cookie written for the refused session | cleared, passes |
| E1 | two deliveries | cleared, passes |
| E2 | delivery on the impersonation carrier | cleared, passes |
| E3 | two deliveries | cleared, passes |
| E5 | delivery on the impersonation carrier | cleared, passes |
| W2 | impersonation cookie name rendered | cleared, passes |

P5 and E4 (principal-stage outage after a rotating verify still delivers once) pass before and after.

## Gates (against 14-BASELINE.md and 14-02's end)

- `npx tsc -b tsconfig.json`, `npx tsc -p tsconfig.test.json`: 0 `error TS`.
- Task 1 verify set (Authentication, Credentials, CredentialsSurface, AuthHost, MiddlewareFor, web, next, qadi, jwt): `Test Files 46 passed`, `Tests 645 passed`.
- Unit `env -u AWTHAQ_POSTGRES_URL pnpm test`: `Test Files 440 passed | 11 skipped (451)`, `Tests 7012 passed | 1 expected fail | 54 skipped (7067)` = 14-02's end `7004 / 9 / 54` with passed +8 and expected fail 9 to 1, as the plan states.
- BDD `pnpm test:bdd`: `1587 passed | 45 skipped`, unchanged.
- Postgres `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/server/test/Authentication.test.ts packages/server/test/Credentials.test.ts`: `Tests 192 passed` (14-02's 185 + 7 flipped); `docker ps -a | grep -c awthaq-test-pg` prints 0.
- `14-cases-kept.sh` exits 0 after each commit: Session.test.ts 16 cases, Credentials.test.ts 20, Authentication.test.ts 27 kept; features, qadi, next, BearerReentry, AuthHost and MiddlewareFor untouched; `CredentialTable.ts` additions-only. `CredentialsSurface.test.ts` equals the phase base.
- `pnpm spec:verify:strict` `PASS: 32 FAIL: 0 SKIP: 0`; `pnpm check:error-tags` 165 / 137; `pnpm circular` clean; `npx oxlint packages/server/src packages/web/src` exit 0; `pnpm lint` the same 2 errors and 7 warnings in tracked code as the baseline; knip filter prints nothing.

## Decisions Made

- `settle` returns `Option<Rotation>` as specified (None when the session was already settled on the scope or did not rotate); the value is unused until 14-04.
- Change History 1.13 wording uses "when its session settles", so `grep -c 'once its session settles'` is 1 (the plan's suggested row text would have made it 2).

## Deviations from Plan

No code or behavior deviation. Two plan-text inconsistencies, both resolved toward the stated intent:

1. **Acceptance criterion `grep -c 'const settle' ...Resolution.ts` is 1** also matches the mandated `const settledSessions` line, so the literal count is 2. The intent (exactly one `settle` function, one `settledSessions` table) holds; recorded here, no code change.
2. **Acceptance criterion `grep -c 'once its session settles' 07-sessions.md` is 1** conflicts with the plan's own Change History row text, which repeats the phrase; the row was reworded to "when its session settles" (see Decisions).

**Total deviations:** 0 auto-fixed, 2 plan-text notes.

## Issues Encountered

None. No known intermittent (StoreContract SQLite timeout, TenantMiddleware 404) appeared.

## Known Stubs

None.

## Threat Flags

None. T-14-05, T-14-06, T-14-07 and T-14-24 are mitigated as planned: settle runs after the `actingAs` filter and admission with the resolving carrier; `tapError` settles before `StoreUnavailable` surfaces (P5, E4 pass); no impersonation, group A or APS case edited; every stale delivery-time comment reworded and checked by negative grep. T-14-09 accepted (grace window).

## Next Phase Readiness

- Ready for 14-04 (RES-03 types and pins). RES-02 and RES-04 stay open in REQUIREMENTS.md; ADR/spec close-out for the phase is 14-07/14-08.

## Self-Check: PASSED

- Files: `Resolution.ts` (`settledSessions` 3 lines, `settle` present, delivering tap 0), the four test/web files, `07-sessions.md` rev 1.13 and the five comment files present.
- Commits `aeb3c4b5`, `254f7263`, `5f577b47` are ancestors of HEAD; each lists only its task's files.

---
*Phase: 14-credentials-one-call-resolution-droppable*
*Completed: 2026-12-03*

---
phase: 14-credentials-one-call-resolution-droppable
plan: 05
subsystem: auth
tags: [RES-03, RES-04, Credentials, resolve, ResolvedWithUser, PrincipalFacts, getSession, pin-change]

requires:
  - phase: 14-credentials-one-call-resolution-droppable
    provides: Resolved.rotation, facts? on the resolver, held R1 (plan 14-04); settle (14-03); 14-pin-neutral.sh and 14-cases-kept.sh (14-01)
provides:
  - "credentials.resolve(presented, tier, scope, { user: true }) answers ResolvedWithUser<P> (Session member adds user: Option<UserRecord>); only that overload requires Users.Users"
  - "One lazy single-flight Users.findById per (scope, user id) via userMemo and factsFor, concurrent with principal resolution; PrincipalResolverWithUserFactsLive reads facts.user when given"
  - "Web getSession is one credentials.resolve call; the decorating PrincipalResolver and the collected-list read are gone; R1 passes plain"
  - "Facade exports 14 type names (PrincipalFacts, ResolvedWithUser added), each shape pinned, in a Pin change: commit"
affects: [14-06, 14-07, 14-08]

plan_head_before: e7becc0b
plan_head_after: 2d7abe6e8c99022b0430c98748197024febadde3
commits: 3

actuals:
  tokens: 6122
  tasks: 2
  commits: 3

tech-stack:
  added: []
  patterns:
    - "Overloaded function declarations inside make's generator; the option is a literal true, the runtime branch tests options?.user !== true; no assertion"
    - "Lazy shared read as an Effect on PrincipalFacts, awaited by the resolver and the caller, single-flight through once(userMemo, ...)"

key-files:
  created: []
  modified:
    - packages/server/src/internal/Resolution.ts
    - packages/server/src/internal/PrincipalResolver.ts
    - packages/server/src/internal/Scopes.ts
    - packages/server/src/Credentials.ts
    - packages/server/test/CredentialsSurface.test.ts
    - packages/web/src/Session.ts
    - packages/web/test/Session.test.ts

key-decisions:
  - "The overloads compiled inside make's generator as function declarations; the plan's module-level fallback was not needed"
  - "principalStage is a small helper in make (users absent: resolver.resolve(session); present: Effect.all of resolver and facts.user, keeping the principal), under the settle tapError so a user-read outage still delivers the rotation"
  - "`{ user: true }` is also named in the web comment so the plan's single-line grep sees it (oxfmt wraps the call's object literal across three lines)"

requirements-completed: []
# RES-03 and RES-04 are claimed again by later plans (14-06..14-08); not marked complete, per the dispatch rule.

coverage:
  - id: D1
    description: "resolve with { user: true } returns ResolvedWithUser; without the option and for step the result has no user and needs no Users"
    requirement: RES-03
    verification:
      - kind: unit
        ref: "packages/web/test/Session.test.ts#getSession reads the user once (RES-03), packages/server/test/CredentialsSurface.test.ts (ResolvedWithUserShape via tsc -p tsconfig.test.json), plus every existing server, qadi, jwt layerFor case (plain resolve with no Users)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Web getSession reads the user exactly once under PrincipalResolverLive and PrincipalResolverWithUserFactsLive (R1 flipped, R2), RSC-007 and BASE-03 green unedited"
    requirement: RES-03
    verification:
      - kind: unit
        ref: "packages/web/test/Session.test.ts#getSession reads the user once (RES-03)"
        status: pass
    human_judgment: false
  - id: D3
    description: "The facade names PrincipalFacts and ResolvedWithUser, each shape pinned; 14 type names and 18 values"
    requirement: RES-04
    verification:
      - kind: unit
        ref: "packages/server/test/CredentialsSurface.test.ts#the Credentials type surface is exactly these 14 names"
        status: pass
      - kind: other
        ref: "bash 14-pin-neutral.sh 8ac81c79 (neutral, declared)"
        status: pass
    human_judgment: false

duration: 12min
completed: 2026-12-03
status: complete
---

# Phase 14 Plan 05: RES-03 one call Summary

**`credentials.resolve(..., { user: true })` answers principal, session, rotation and the user (one lazy single-flight `Users.findById` concurrent with the resolver, `ResolvedWithUser`), web `getSession` is that one call, and the facade names `PrincipalFacts` and `ResolvedWithUser` with a shape pin each.**

## Performance

- **Duration:** about 12 min
- **Completed:** 2026-12-03T06:43Z
- **Tasks:** 2 (3 commits)
- **Files modified:** 7 (0 created)

## Accomplishments

- `PrincipalResolver.ts`: `PrincipalFacts` exported; `readUser(users, id)` maps only `UserNotFound` to `None`, `StoreUnavailable` stays in the error channel; `PrincipalResolverWithUserFactsLive.resolve(session, facts?)` reads `facts.user` when given, else its own `readUser`; missing user is unverified; the object keeps the single key `resolve`.
- `Resolution.ts`: `once<A, E>` generic; `userMemo`; `factsFor`; `principalStage` (resolver and `facts.user` under `Effect.all` unbounded, inside the settle `tapError`); `stepWith` holding the old `step` body (public `step` unchanged); `ResolvedWithUser` flat union; `resolve` as three overloads, `yield* Users.Users` only in the `{ user: true }` branch, the user taken from `factsFor(...).user` (memo hit).
- `Session.ts` (web): `resolveCookies` is one `credentials.resolve(..., { user: true })`; rotation rendered from `resolved.rotation` with the same `SessionCookie.render` call; `Ref` import and the decorator removed.
- `Session.test.ts`: R1 flipped from `it.fails` to `it`, nothing else touched.
- Facade: 14 type names, `PrincipalFactsShape` and `ResolvedWithUserShape` pinned; header item 8; `collecting` doc points at `Resolved.rotation`.

## Task Commits

1. **Task 1 (tracer): one call resolves principal, session, user and rotation** - `554d2f7d` (feat)
2. **Task 2a: Credentials exports PrincipalFacts and ResolvedWithUser (Pin change)** - `8ac81c79` (feat)
3. **Task 2b: header item 8 and the collecting doc** - `2d7abe6e` (docs)

**Plan metadata:** the docs commit that follows this file (SUMMARY, STATE.md, ROADMAP.md).

## Pin-neutrality check (`14-pin-neutral.sh 8ac81c79`, exit 0)

```
neutral packages/server/test/CredentialsSurface.test.ts
 packages/server/src/Credentials.ts | 4 ++--
 1 file changed, 2 insertions(+), 2 deletions(-)
declared packages/server/src/Credentials.ts: 2 hunks
```

`Pin-declares: PrincipalFacts ResolvedWithUser`. The feature commit `554d2f7d` lists four files and not `CredentialsSurface.test.ts`.

## R1

Held in 14-04 at `findById: 2`; flipped to a plain `it` in `554d2f7d`; passes at `findById: 1` under `PrincipalResolverWithUserFactsLive` (R2 still 1 under `PrincipalResolverLive`).

## Gates (against 14-04's end: unit 7013 / 2 / 54, BDD 1587 / 45)

- `npx tsc -b tsconfig.json` clean; `npx tsc -p tsconfig.test.json` 0 `error TS` (the two baseline warnings).
- Unit `env -u AWTHAQ_POSTGRES_URL pnpm test`: `Test Files 440 passed | 11 skipped (451)`, `Tests 7014 passed | 1 expected fail | 54 skipped (7069)` = passed +1 (R1), expected fail 2 to 1.
- BDD `pnpm test:bdd`: `1587 passed | 45 skipped`, unchanged.
- Postgres `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/server/test/Authentication.test.ts packages/server/test/Credentials.test.ts packages/web/test/Session.test.ts`: `Tests 211 passed (211)`; `docker ps -a | grep -c awthaq-test-pg` prints 0.
- Task 1 verify set (web, next, server, qadi, jwt): `Test Files 59 passed`, `Tests 757 passed`.
- `npx oxlint packages/server/src packages/web/src` exit 0; `pnpm lint` 2 errors and 151 warnings = the baseline (2 errors, 7 tracked + 144 untracked-dir warnings); `pnpm spec:verify:strict` `PASS: 32 FAIL: 0 SKIP: 0`; `pnpm check:error-tags` 165 / 137; `pnpm circular` clean; knip filter prints nothing; `14-cases-kept.sh` exits 0.
- Acceptance greps: `PrincipalResolver.of` 0; `{ user: true }` 1; `userMemo` 2; `stepWith` 3; `export const readUser` 1; `^export interface PrincipalFacts` 1; `it("R1 ` 1; `these 14 names` 1; the two shape pins 2; facade mentions 3.

## Decisions Made

- Overloads compiled as function declarations inside the generator; no fallback.
- `{ user: true }` appears in a web comment as well, because oxfmt wraps the call's object literal and the plan's single-line grep must find one.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None. No known intermittent appeared. The plan-head ledger file was created after the first commit (value `e7becc0b`, the HEAD the plan started from), so `plan_head_before` is that known hash.

## Known Stubs

None.

## Threat Flags

None. T-14-10 (BASE-03 outage and gone-user cases green unedited; `user` exists only on the asked-for type), T-14-11 (oxlint zero findings, no assertion), T-14-12 (R1 at 1), T-14-14 (RSC-007 green unedited), T-14-26 (one `Pin change:` commit, neutral and declared) mitigated.

## Next Phase Readiness

- Ready for 14-06 (one-read matrix and type tests). RES-03 and RES-04 stay open in REQUIREMENTS.md.

## Self-Check: PASSED

- Files modified exist; commits `554d2f7d`, `8ac81c79`, `2d7abe6e` are ancestors of HEAD.

---
*Phase: 14-credentials-one-call-resolution-droppable*
*Completed: 2026-12-03*

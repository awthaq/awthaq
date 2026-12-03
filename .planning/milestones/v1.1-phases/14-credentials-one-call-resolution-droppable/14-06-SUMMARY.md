---
phase: 14-credentials-one-call-resolution-droppable
plan: 06
subsystem: testing
tags: [RES-03, RES-02, RES-04, Credentials, resolve, one-user-read, type-tests, mutation]

requires:
  - phase: 14-credentials-one-call-resolution-droppable
    provides: resolve overloads with { user: true }, userMemo, factsFor, principalStage, the settle tap (plans 14-03, 14-05); 14-cases-kept.sh (14-01)
provides:
  - "Variant.users and layerWithUsers (CredentialTable.ts, additions only): a counting or failing Users layer reaches the engine and the test body as one instance"
  - "Cases U1 to U11 (Credentials.test.ts): one user read in every resolver, ask and outage combination, concurrent with principal resolution, rotation delivered before a user-read outage"
  - "Credentials.types.test.ts: the compiler holds the option (plain needs nothing and has no user, asked needs Users and answers ResolvedWithUser, { user: boolean } and { user: false } refused, one-argument resolver still fits, step keeps four parameters) plus one runtime case"
affects: [14-07, 14-08]

plan_head_before: 10dc640e5b8f3bd359815c4e522fb5f22e67ba54
plan_head_after: 19bf06ca74d4933ad9bca512b0ccf8e1d3feb73d
commits: 5

actuals:
  tokens: 5645
  tasks: 2
  commits: 5

tech-stack:
  added: []
  patterns:
    - "A real-timer deadlock detector (Effect.callback + setTimeout, Effect.raceFirst) when the case runs under the TestClock and the sessions must verify on it"
    - "A closed counting Users layer (usersDeps provided) shared by reference between Variant.users and a resolver layer, so one build gives one instance"
    - "Refused calls under @ts-expect-error inside never-called exported functions; a refused overload recovered into a typed helper so the Effect context stays honest"

key-files:
  created:
    - packages/server/test/Credentials.types.test.ts
  modified:
    - packages/server/test/support/CredentialTable.ts
    - packages/server/test/Credentials.test.ts

key-decisions:
  - "layerWithUsers merges the users layer by name, because layerFor's inferred output cannot carry Users (Layer<in ROut> reduces the `variant.users ?? Layer.empty` union to Layer<never>)"
  - "U7 races the resolve against a real setTimeout instead of Effect.timeout under TestClock.withLive: under the live clock the session (issued at TestClock 1970) is expired and verify answers Unauthenticated"
  - "No src file changed; both mutations and the extra concurrency mutation were restored with git checkout -- and the tree rebuilt"

requirements-completed: []
# RES-03, RES-02 and RES-04 are claimed again by later plans (14-07, 14-08); not marked complete, per the dispatch rule.

coverage:
  - id: D1
    description: "One user read in every combination at engine level: default and WithUserFacts resolvers asked and not asked, Users outage, missing user, claimed credential, two asks on one scope (U1 to U6, U8, U10, U11), every count exact"
    requirement: RES-03
    verification:
      - kind: unit
        ref: "packages/server/test/Credentials.test.ts#U1 to U6, U8, U10, U11"
        status: pass
    human_judgment: false
  - id: D2
    description: "The user read and principal resolution run concurrently when asked (U7), shown red at concurrency 1 (deadlock)"
    requirement: RES-03
    verification:
      - kind: unit
        ref: "packages/server/test/Credentials.test.ts#U7 asked: the user read and the resolver run concurrently"
        status: pass
    human_judgment: false
  - id: D3
    description: "A user-read StoreUnavailable after a rotating verify still delivers that session's rotation exactly once before the failure (U9), shown red when the settle tap is narrowed to the resolver call"
    requirement: RES-02
    verification:
      - kind: unit
        ref: "packages/server/test/Credentials.test.ts#U9 asked, rotating session, Users down: delivered once, then fails"
        status: pass
    human_judgment: false
  - id: D4
    description: "The option's public types hold under tsc -p tsconfig.test.json, each refused form shown to fail when its directive is removed; a non-true option takes the plain path with no Users in context"
    requirement: RES-03
    verification:
      - kind: unit
        ref: "packages/server/test/Credentials.types.test.ts (tsc -p tsconfig.test.json) and its runtime case"
        status: pass
    human_judgment: false

duration: 15min
completed: 2026-12-03
status: complete
---

# Phase 14 Plan 06: the one-read matrix and the option's types Summary

**Eleven engine-level cases (U1 to U11) pin `credentials.resolve(..., { user: true })` to exactly one `Users.findById` in every resolver, ask and outage combination, concurrent with principal resolution and still delivering a rotation when the user read fails; a types file makes the compiler refuse a widened option; two mutations (and a third for concurrency) show the cases go red.**

## Performance

- **Duration:** about 15 min
- **Completed:** 2026-12-03
- **Tasks:** 2 (5 commits)
- **Files modified:** 3 (1 created)

## Accomplishments

- `CredentialTable.ts`: `Variant.users` merged into `layerFor` (10 added lines in the file, 0 deleted against `48b284ba`), and `layerWithUsers(users, variant)`.
- `Credentials.test.ts`: helpers `usersDeps`, `countingUsers`, `usersDown`; describe "Credentials: the one user read (RES-03)" with U1 to U11. Every count is `assert.strictEqual`.
- `Credentials.types.test.ts`: four `Expect` rows on the calls, `OneArgumentResolverFits`, `StepKeepsFourParameters`, `refused` (three `@ts-expect-error`), and the runtime case.
- No `src` file differs from HEAD at the end (`git diff --quiet HEAD -- packages/server/src` exits 0).

## Task Commits

1. **Task 1: Variant.users** - `7c33af99` (test)
2. **Task 1: layerWithUsers (output type)** - `e01ea315` (test)
3. **Task 1: U1 to U11** - `42cddfc8` (test)
4. **Task 2: types of the one-call option** - `6457694e` (test)
5. **U titles on one line** - `19bf06ca` (test)

**Plan metadata:** the docs commit that follows this file (SUMMARY, STATE.md, ROADMAP.md).

## Mutation runs (never committed; each restored with `git checkout -- <file>`, then `npx tsc -b tsconfig.json`; `git diff --quiet HEAD -- packages/server/src` exits 0 after each)

1. **WithUserFacts ignores `facts`** (`PrincipalResolver.ts`: the `facts === undefined ? readUser(...) : facts.user` expression replaced by `readUser(users, session.userId)`). One failure of 104:
   ```
   × U3 WithUserFacts, asked: one read, emailVerified from the record
   AssertionError: expected 2 to equal 1
   ```
   U4, U5 and U6 stayed green (U6 still counts 1: the failing own read interrupts the engine's, Pitfall 7).
2. **Settle tap narrowed to the resolver call** (`Resolution.ts`: the `tapError(settle)` removed from `viaSession` and applied inside `principalStage` to `resolver.resolve` only). One failure of 104, E4 (resolver outage delivers) green:
   ```
   × U9 asked, rotating session, Users down: delivered once, then fails
   AssertionError: expected +0 to equal 1   (delivered.length)
   ```
3. **Extra, not in the plan: `Effect.all` concurrency `"unbounded"` replaced by `1`** in `principalStage`. One failure of 104:
   ```
   × U7 asked: the user read and the resolver run concurrently
   AssertionError: expected 'deadlock' to deeply equal { _id: 'Option', _tag: 'Some', ... }
   ```

## Type self-check (never committed)

Each `@ts-expect-error` removed in turn from a scratch-restored copy of `Credentials.types.test.ts`; `npx tsc -p tsconfig.test.json` reported an error on the next line every time:

- `{ user: runtimeBoolean }`: `(56,64): error TS2322: Type 'boolean' is not assignable to type 'true'.`
- `{ user: false }`: `(58,62): error TS2322: Type 'false' is not assignable to type 'true'.`
- `plainResult.user`: `(61,24): error TS2339: Property 'user' does not exist on type '{ readonly _tag: "Session"; ...`
- `{ user: 1 }`: `error TS2345: Argument of type '{ readonly user: number; }' is not assignable to parameter of type '{ readonly user: true; }'`

The file was restored from the copy; `npx tsc -p tsconfig.test.json` then reports 0 `error TS`.

## Gates (against 14-05's end: unit 7014 / 1 / 54, BDD 1587 / 45)

- `npx tsc -b tsconfig.json` clean; `npx tsc -p tsconfig.test.json` 0 `error TS` (the two baseline warnings).
- Unit `env -u AWTHAQ_POSTGRES_URL pnpm test`: `Test Files 441 passed | 11 skipped (452)`, `Tests 7026 passed | 1 expected fail | 54 skipped (7081)` = passed +12 (11 U cases and the types file's runtime case), expected fail 1. **Record for 14-08: unit passed 7026.**
- BDD `pnpm test:bdd`: `Tests 1587 passed | 45 skipped (1632)`, unchanged.
- Postgres `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/server/test/Credentials.test.ts packages/server/test/Credentials.types.test.ts`: `Test Files 2 passed`, `Tests 105 passed (105)`; `docker ps -a | grep -c awthaq-test-pg` prints 0.
- `pnpm spec:verify:strict` `PASS: 32 FAIL: 0 SKIP: 0`; `pnpm check:error-tags` 165 / 137; `pnpm circular` clean; `pnpm lint` 9 findings in tracked code (2 errors and 7 warnings, the 14-BASELINE.md set; the rest are the untracked tool directories); knip filter prints nothing; `14-cases-kept.sh` exits 0 (Session 16, Credentials 20, Authentication 27 cases kept; CredentialTable.ts additions-only).
- Acceptance greps: `it.effect("U1..U11 ` 11; `readonly users?: Layer.Layer<Users.Users>` 1; `git diff --numstat 48b284ba` on CredentialTable.ts `10 0`; `@ts-expect-error` count 5 in the types file (4 directives and the header mention); `Credentials.types.test.ts` present; `CredentialsSurface.test.ts` has no diff against 14-05's HEAD (`10dc640e`).

## Decisions Made

- `layerWithUsers` over a changed `layerFor`: the plan allows only additions to `CredentialTable.ts`, and the inferred output of `layerFor` drops `Users` (contravariant `ROut`), so the helper names it.
- U7 uses a real timer, as `Session.test.ts` RSC-007 does with `Promise.race`; the case still fails in about 500 ms on a sequential implementation (shown by mutation 3).
- The refused `{ user: 1 }` call sits in a helper typed as the plain call, because TypeScript recovers from the refused overload with the asked one (which needs `Users`), and `@effect-diagnostics-next-line missingEffectContext:off` (the house form, `AuthHost.types.test.ts`) covers the plugin's own diagnostic on that line.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `layerFor`'s output type does not carry `Users`**
- **Found during:** Task 1 (U cases would not typecheck: `Users` missing from the expected context)
- **Issue:** `variant.users ?? Layer.empty` is a union of `Layer<Users>` and `Layer<never>`; `Layer<in ROut>` is contravariant, so the union reduces to `Layer<never>` and `Users` is not in the output type.
- **Fix:** an added helper `layerWithUsers(users, variant)` = `Layer.merge(layerFor({ ...variant, users }), users)` (same layer value, one build), used by U1 to U11. `Variant.users` is merged as the plan says.
- **Files modified:** `packages/server/test/support/CredentialTable.ts` (additions only)
- **Verification:** `14-cases-kept.sh` additions-only; numstat `10 0`.
- **Committed in:** `e01ea315`

**2. [Rule 1 - Bug] U7's `Effect.timeout` under `TestClock.withLive` made the session expire**
- **Found during:** Task 1
- **Issue:** the plan's "500 ms `Effect.timeout`" needs the live clock (the TestClock never advances), but wrapping the resolve in `TestClock.withLive` made `Sessions.verify` read real time against a session issued at TestClock 1970: `Unauthenticated`.
- **Fix:** a real `setTimeout` raced with the resolve (`Effect.callback` + `Effect.raceFirst`); the verify stays on the TestClock.
- **Files modified:** `packages/server/test/Credentials.test.ts`
- **Verification:** U7 passes; mutation 3 turns it red with `'deadlock'`.
- **Committed in:** `42cddfc8`

**3. [Rule 3 - Blocking] Long titles wrapped by oxfmt broke the plan's acceptance grep**
- **Found during:** final acceptance run (`grep -cE '^\s*it\.effect\("U...'` printed 6, not 11)
- **Fix:** five titles shortened (U3, U6, U7, U8, U9) so each opener fits one line.
- **Files modified:** `packages/server/test/Credentials.test.ts`
- **Committed in:** `19bf06ca`

---

**Total deviations:** 3 auto-fixed (1 bug in the plan's test method, 2 blocking)
**Impact on plan:** test-only; no `src` change, no loosened case, no edited pin.

## Issues Encountered

None. No known intermittent appeared. During mutation 1 `npx tsc -b` reported an unused-parameter error (`facts`) for the mutated file; vitest runs the sources, and the restored file builds clean.

## Known Stubs

None.

## Threat Flags

None. T-14-15 (exact counts; mutation 1 turns U3 red at 2 against 1), T-14-16 (U9 asserts one delivery before `StoreUnavailable`; mutation 2 turns it red), T-14-17 (`{ user: boolean }` and `{ user: false }` refused; the runtime `{ user: 1 }` case takes the plain path) mitigated.

## Next Phase Readiness

- Ready for 14-07 (Path A structural guard, spec and docs). RES-02, RES-03 and RES-04 stay open in REQUIREMENTS.md.
- For 14-08: unit passed 7026 (7027 expected by 14-BASELINE.md's cumulative figure only after the 14-07 guard's +1: 7026 + 1).

## Self-Check: PASSED

- `packages/server/test/Credentials.types.test.ts`, `packages/server/test/support/CredentialTable.ts`, `packages/server/test/Credentials.test.ts` exist; commits `7c33af99`, `e01ea315`, `42cddfc8`, `6457694e`, `19bf06ca` are ancestors of HEAD.

---
*Phase: 14-credentials-one-call-resolution-droppable*
*Completed: 2026-12-03*

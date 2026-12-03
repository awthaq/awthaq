---
phase: 08-baseline-and-go-no-go-measurements
plan: 03
subsystem: testing
tags: [go-no-go, session, users-outage, getSession, vitest, RES-01]
requires:
  - phase: 08-02
    provides: the BASE-03 rule in 08-GO-NO-GO.md, committed before this test existed
provides:
  - BASE-03 outcome (red) appended under the unedited rule in 08-GO-NO-GO.md
  - packages/web/test/Session.test.ts describe "getSession under a Users outage (BASE-03, go/no-go for RES-01)" with the held outage case, the missing-user companion and the resolver pin
affects: [phase 14 RES-01]
status: complete
commits: 3
plan_head_before: 92654397241b96e38a90f25c2077b561000d8f49
plan_head_after: 0297e88b1b45a0a31dd2a6515259e79d7d34e0ee
actuals:
  tokens: 4500
  tasks: 2
  commits: 3
tech-stack:
  added: []
  patterns: ["composite { resolved } / { rejected } answer via answerOf so a wrong-reason failure shows a different diff", "Layer.mock(Users.Users) curried partial mock for a whole-store outage", "measure unwrapped, then hold with plain vitest it.fails and a RES-01 comment"]
key-files:
  created: []
  modified:
    - packages/web/test/Session.test.ts
    - .planning/phases/08-baseline-and-go-no-go-measurements/08-GO-NO-GO.md
key-decisions:
  - "BASE-03 is red: getSession resolves undefined under the default PrincipalResolverLive when every Users read fails StoreUnavailable, so RES-01 lands in Phase 14"
requirements-completed: [BASE-03]
duration: 8 min
completed: 2026-12-01
---

# Phase 8 Plan 03: BASE-03 Go/No-Go Summary

**`getSession` is red under a `Users` outage: with every `Users.findById` failing `StoreUnavailable` and the session still resolving, it answers `{ resolved: undefined }` instead of rejecting, because `Session.ts:110` swallows both `UserNotFound` and `StoreUnavailable` with `Effect.option`; RES-01 lands in Phase 14.**

## Accomplishments

- Outage case measured unwrapped (log `awthaq-p8/base03-unwrapped.log`, copy `Session.unwrapped.ts` under `$TMPDIR`): `deepStrictEqual` diff `{ rejected: "StoreUnavailable" }` against `{ resolved: undefined }`, a real result and not a broken instrument. Held with plain `it.fails` and a comment naming RES-01; suite shows `15 passed | 1 expected fail (16)`.
- Companion pin ("a valid session for a user that does not exist still answers undefined") passes with real memory `Users`.
- Resolver pin shows `PrincipalResolverWithUserFactsLive` already rejects `StoreUnavailable` under the same outage.
- `### BASE-03 outcome` appended under `## Outcomes` in `08-GO-NO-GO.md` with the verbatim diff, classification, consequence, code pointer, resolver note, companion result and the spike-prediction disclosure; 0 lines removed against the rules commit.

## Task Commits

1. Task 1 (tracer), outage case measured and held: `219933f9`
2. Task 2a, companion and resolver pins: `e88ddaf3`
3. Task 2b, BASE-03 outcome recorded: `0297e88b`

## Deviations from Plan

**1. [Rule 3 - Blocking] `outageLayer` users parameter typed generically**
- **Found during:** Task 2
- **Issue:** `Users.layer.pipe(Layer.provide(Persistence.memory))` still requires `SecureRandom` (and provides `UserRemoval`), so `Layer.Layer<Users.Users>` did not typecheck for the companion case (`TS2379`, `TS377034`).
- **Fix:** `outageLayer = <RU>(users: Layer.Layer<Users.Users, never, RU>, ...)`; `NodeCrypto.layer` in the composition satisfies it, as in `TestLayer`.
- **Files modified:** `packages/web/test/Session.test.ts`
- **Commit:** `e88ddaf3`
- **Note:** the measured copy of the outage case differs from the committed one by the `it.fails` modifier, its comment, and this helper type parameter only; the case body is unchanged. Recorded in the outcome section.

**Total deviations:** 1 auto-fixed (Rule 3). **Impact:** none on the measurement.

## Verification

- `npx vitest run packages/web/test/Session.test.ts`: `Tests 15 passed | 1 expected fail (16)`.
- `npx tsc -p tsconfig.test.json`: 0 `error TS`. `pnpm lint` exits 0. `pnpm format:check` lists only untracked `.codex/`/`.claude/` rows, no `packages/` row (baseline-normal).
- Rules commit is an ancestor of the first `Session.test.ts` commit of the phase; `git diff --quiet 28324954 -- 'packages/*/src'` exits 0.

## Known Stubs

None.

## Threat Flags

None.

## Self-Check: PASSED

- FOUND: packages/web/test/Session.test.ts, 08-GO-NO-GO.md `### BASE-03 outcome`
- FOUND commits: 219933f9, e88ddaf3, 0297e88b

---
phase: 14-credentials-one-call-resolution-droppable
plan: 01
subsystem: auth
tags: [getSession, StoreUnavailable, Users, RES-01, baseline, kept-cases, pin-neutral, changeset, spec]

requires:
  - phase: 08-baseline-and-go-no-go-measurements
    provides: the held BASE-03 `it.fails` case and its two companions in packages/web/test/Session.test.ts
  - phase: 13-one-declared-order-per-records-listing
    provides: the Phase 13 close figures and the 13-cases-kept.sh / 13-pin-neutral.sh models
provides:
  - "RES-01: `getSession` rejects with `StoreUnavailable` on a `Users` outage; a missing user still answers `undefined`"
  - "14-BASELINE.md: every phase gate at the phase base 48b284ba and the expected movement per plan"
  - "14-cases-kept.sh and 14-pin-neutral.sh, the two checks every later plan runs"
affects: [14-02, 14-03, 14-04, 14-05, 14-06, 14-07, 14-08]

plan_head_before: e858392d430f5da19d6058706cf6ad5d3b0a1492
plan_head_after: e5aa3c5c
commits: 4

actuals:
  tokens: 6600
  tasks: 3
  commits: 4

tech-stack:
  added: []
  patterns:
    - "catch exactly one tag (`UserNotFound`) to `Option.none()` so the other error (`StoreUnavailable`) stays in the channel and rejects"
    - "kept-cases oracle: per-case blocks compared byte for byte against the phase base, one allowed change"
    - "pin-neutral oracle: old pin must be a character subsequence of the new one; pinned-src hunks must name a declared word"

key-files:
  created:
    - .planning/phases/14-credentials-one-call-resolution-droppable/14-BASELINE.md
    - .planning/phases/14-credentials-one-call-resolution-droppable/14-cases-kept.sh
    - .planning/phases/14-credentials-one-call-resolution-droppable/14-pin-neutral.sh
    - .changeset/get-session-users-outage.md
  modified:
    - packages/web/src/Session.ts
    - packages/web/test/Session.test.ts
    - spec/behaviors/24-nextjs-ssr.md

key-decisions:
  - "The Users read beside the principal catches only `UserNotFound` (to none); `StoreUnavailable` propagates, as the module's own doc comments already promised"
  - "The held BASE-03 case was flipped to a plain `it` in the same commit as the fix; the two companions stayed unedited and green"

requirements-completed: []
# RES-01 and RES-04 are both claimed again by later plans (14-08 closes all four); not marked complete here.
# RES-01's code, test, changeset and spec note are done by this plan.

coverage:
  - id: D1
    description: "getSession rejects with StoreUnavailable when every Users read fails while the session resolves; a missing user still answers undefined"
    requirement: RES-01
    verification:
      - kind: unit
        ref: "packages/web/test/Session.test.ts#rejects with StoreUnavailable when every Users read fails while the session still resolves (default PrincipalResolverLive)"
        status: pass
      - kind: unit
        ref: "packages/web/test/Session.test.ts#a valid session for a user that does not exist still answers undefined"
        status: pass
      - kind: unit
        ref: "packages/web/test/Session.test.ts#under PrincipalResolverWithUserFactsLive the same outage already rejects (its base resolver reads Users)"
        status: pass
    human_judgment: false
  - id: D2
    description: "14-BASELINE.md records every gate at the phase base with the expected movement per plan"
    requirement: RES-04
    verification: []
    human_judgment: true
    rationale: "A record of measured numbers; its correctness is compared by 14-08 against later runs, no test asserts it"
  - id: D3
    description: "14-cases-kept.sh and 14-pin-neutral.sh catch the mutations they exist for"
    requirement: RES-04
    verification:
      - kind: other
        ref: "bash 14-cases-kept.sh (exit 0 on the tree); CASES_FILE_ROOT mutation runs b and c exit 1; 14-pin-neutral.sh runs d, f, h exit 1 and e, g exit 0"
        status: pass
    human_judgment: false

duration: 20min
completed: 2026-12-03
status: complete
---

# Phase 14 Plan 01: RES-01 and the phase gates Summary

**`getSession` now rejects with `StoreUnavailable` when the `Users` read fails (only `UserNotFound` maps to no user), landed on its own commits with a `@awthaq/web` patch changeset and a BEH-EA-185 note, after a measured gate baseline and with the two oracle scripts every later plan runs.**

## Performance

- **Duration:** 20 min
- **Started:** 2026-12-03T05:47Z
- **Completed:** 2026-12-03T06:07Z
- **Tasks:** 3 (4 commits)
- **Files modified:** 7 (4 created, 3 modified)

## Accomplishments

- RES-01: in `resolveCookies` (`packages/web/src/Session.ts`) the user read that runs beside the principal is now `users.findById(...)` mapped to `Option.some` with `Effect.catchTag("UserNotFound", () => Effect.succeed(Option.none()))`; the old `Effect.option` that turned a store outage into "no user" is gone. The held BASE-03 case runs as a plain `it` and passes; its two companions (a valid session for a missing user answers `undefined`; the `PrincipalResolverWithUserFactsLive` outage still rejects) passed unedited.
- `14-BASELINE.md` records every gate at `48b284ba` (including the full no-file Postgres run with its BDD leg and the lint findings) and names the expected movement per plan. Every figure equals the Phase 13 close figures; no difference is unexplained.
- `14-cases-kept.sh` (untouched paths, additions-only `CredentialTable.ts`, byte-identical kept cases in the three test files with the RES-01 case as the one allowed change) and `14-pin-neutral.sh` (commit, `--files` and `--src` modes, `Pin-declares:` names), each shown to fail on its mutations.

## Task Commits

1. **Task 1: Gate baseline at the phase base** - `377b0204` (docs)
2. **Task 2: Tracer, RES-01 end to end** - `b0eed0cc` (fix: Session.ts and the flipped test) and `eb1a5aba` (docs: changeset and BEH-EA-185 revision 1.4)
3. **Task 3: Kept-cases and pin-neutral checks** - `e5aa3c5c` (docs)

**Plan metadata:** the docs commit that follows this file (SUMMARY, STATE.md, ROADMAP.md).

## Files Created/Modified

- `packages/web/src/Session.ts` - the `UserNotFound`-only catch in the concurrent user read
- `packages/web/test/Session.test.ts` - the BASE-03 outage case flipped from `it.fails` to `it`, with its flip comment removed
- `.changeset/get-session-users-outage.md` - `@awthaq/web` patch
- `spec/behaviors/24-nextjs-ssr.md` - BEH-EA-185 "Store outage (RES-01)" paragraph, Revision 1.4, Effective Date 2026-12-03 and the Change History row together
- `.planning/phases/14-credentials-one-call-resolution-droppable/14-BASELINE.md`, `14-cases-kept.sh`, `14-pin-neutral.sh`

## Decisions Made

- Inlined the new read at the original expression (no helper), keeping the fix one expression as planned; `oxfmt` rewrapped it over several lines.
- `14-pin-neutral.sh` prints every file verdict before reporting that the commit does not change the pin file, so `f672b050` prints the `CHANGED packages/sql/test/KeysetSql.test.ts (outside the pin and its declarations)` line the plan expects.

## The eight check runs (Task 3 step 3)

Base files from `git show 48b284ba:<path>` and mutated copies in the session scratch directory; nothing mutated in the repo.

| Run | What | Result |
|-----|------|--------|
| (a) | `14-cases-kept.sh` on the tree after Task 2 | exit 0: `untouched` x6, `additions-only CredentialTable.ts`, `kept` Session.test.ts 16 cases, Credentials.test.ts 20, Authentication.test.ts 27 |
| (b) | `CASES_FILE_ROOT` scratch copy, RSC-007 `500` changed to `600` | exit 1: `CHANGED packages/web/test/Session.test.ts: "RSC-007: the user and principal lookups run concurrently"` |
| (c) | scratch copy with an indented helper line between the M1 and M2 cases | exit 1: `CHANGED packages/server/test/Credentials.test.ts: "M1 PCS-006: two concurrent steps for one scope and credential call verify exactly once"` |
| (d) | `14-pin-neutral.sh f672b050` | exit 1: `CHANGED packages/sql/test/KeysetSql.test.ts (outside the pin and its declarations)` |
| (e) | `--files` base vs copy with `readonly rotation: Option.Option<Rotation>;` added to `ResolvedShape` | `neutral`, exit 0 |
| (f) | `--files` base vs copy with `Api.StoreUnavailable` deleted from `PrincipalResolverShapeShape` | `CHANGED`, exit 1 |
| (g) | `--src` base `Resolution.ts` vs copy with `rotation` added to the Session member, name `rotation` | `declared ...: 1 hunks`, exit 0 |
| (h) | `--src` as (g) plus the admission negation removed in `step` | `UNDECLARED ...: @@ -214 +215 @@` naming the admission line, exit 1 |

Beyond the plan, the commit mode's declaration side was exercised on a throwaway git repository in the scratch directory: a commit with `Pin-declares: rotation` printed `neutral` and `declared ...: 1 hunks` (exit 0), a commit whose pinned-src hunk names no declared word printed `UNDECLARED`, and a commit changing a pinned-src file with no `Pin-declares:` line printed `NO-DECLARES` (exit 1).

## Gates after this plan (against 14-BASELINE.md)

- `npx tsc -b` and `npx tsc -p tsconfig.test.json`: 0 `error TS`; `CredentialsSurface` pins green.
- Unit: `Test Files  440 passed | 11 skipped (451)`, `Tests  7002 passed | 1 expected fail | 54 skipped (7057)` = baseline 7001 / 2 / 54 with passed +1 and expected fail 2 to 1, as named in Expected movement.
- BDD `1587 passed | 45 skipped`, unchanged. `pnpm circular` clean; `check:error-tags` 165 / 137; `check:contract-tests` 21; `check:readmes` and `check:transactions` clean; `pnpm spec:verify:strict` `PASS: 32   FAIL: 0   SKIP: 0`; `pnpm lint` 2 errors and 7 warnings in tracked code (unchanged); knip filter prints nothing; `npx oxlint packages/server/src packages/web/src` exit 0.
- `vitest run packages/web/test packages/next/test packages/server/test/CredentialsSurface.test.ts`: 12 files, 83 passed. `git diff --quiet 48b284ba -- packages/server packages/qadi packages/core features` exits 0.
- The full Postgres run was not repeated here (14-08 runs it once); `docker ps -a | grep -c awthaq-test-pg` prints 0.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None. No known intermittent (StoreContract SQLite timeout, TenantMiddleware 404) appeared.

## Known Stubs

None.

## Threat Flags

None. The change narrows an error conversion; no new endpoint, auth path or schema.

## Next Phase Readiness

- Ready for 14-02 (the held RES-02 pins). RES-01 stands alone on `b0eed0cc` and `eb1a5aba`. RES-01 and RES-04 are claimed again by later plans and stay open in REQUIREMENTS.md until 14-08.

## Self-Check: PASSED

- Files: 14-BASELINE.md, 14-cases-kept.sh, 14-pin-neutral.sh, `.changeset/get-session-users-outage.md`, Session.ts, Session.test.ts, 24-nextjs-ssr.md all present.
- Commits `377b0204`, `b0eed0cc`, `eb1a5aba`, `e5aa3c5c` are ancestors of HEAD.

---
*Phase: 14-credentials-one-call-resolution-droppable*
*Completed: 2026-12-03*

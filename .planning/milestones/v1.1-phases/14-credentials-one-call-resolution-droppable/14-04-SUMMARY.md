---
phase: 14-credentials-one-call-resolution-droppable
plan: 04
subsystem: auth
tags: [RES-03, Credentials, PrincipalResolver, Resolved, pin-change, getSession]

requires:
  - phase: 14-credentials-one-call-resolution-droppable
    provides: settle and settledSessions in Resolution.ts, the one rotation rule (plan 14-03); 14-pin-neutral.sh and 14-cases-kept.sh (14-01)
provides:
  - "Resolved's Session member carries rotation: Option<Rotation>, the value settle answered for this resolution (None when nothing rotated or the session was already settled on the scope)"
  - "PrincipalResolverShape.resolve(session, facts?: PrincipalFacts) with the module-local PrincipalFacts; every one-argument resolver still compiles"
  - "Web describe 'getSession reads the user once (RES-03)': R1 held (it.fails) under WithUserFacts, R2 passing under the default resolver, with a counting Users helper"
affects: [14-05, 14-06, 14-07, 14-08]

plan_head_before: 39a0f829859c3b3a72c4e7514a2c8327d29492e3
plan_head_after: 0dc5d730cdc06fadf52dc6e16ecea45c42f0be5f
commits: 3

actuals:
  tokens: 2145
  tasks: 3
  commits: 3

tech-stack:
  added: []
  patterns:
    - "Types and pins first: each public type change in its own Pin change: commit, checked by 14-pin-neutral.sh, behaviour later (14-05)"
    - "A held acceptance pin (it.fails) committed red for a measured reason before the change that flips it"

key-files:
  created: []
  modified:
    - packages/server/src/internal/Resolution.ts
    - packages/server/src/internal/PrincipalResolver.ts
    - packages/server/test/CredentialsSurface.test.ts
    - packages/web/test/Session.test.ts

key-decisions:
  - "Pin-declares of the Resolved commit is 'rotation Claimed': step's returned literals were restructured (Session branch returns rotation inside the if, the Claimed branch became its own return), and the Claimed return line is a hunk that names no word 'rotation'; message-only amend, no content change"
  - "PrincipalFacts stays module-local and un-exported (the shape names it; knip flags an unimported export); 14-05 exports it"

requirements-completed: []
# RES-03 and RES-04 are claimed again by later plans (14-05..14-08); not marked complete here, per the dispatch rule.

coverage:
  - id: D1
    description: "Resolved's Session member carries the settled rotation, pinned by one added line in ResolvedShape"
    requirement: RES-03
    verification:
      - kind: unit
        ref: "packages/server/test/CredentialsSurface.test.ts (ResolvedShape, checked by tsc -p tsconfig.test.json) plus the Authentication, Credentials and web suites"
        status: pass
    human_judgment: false
  - id: D2
    description: "PrincipalResolverShape.resolve accepts an optional facts argument; both live resolvers and every one-argument resolver stay assignable"
    requirement: RES-03
    verification:
      - kind: unit
        ref: "packages/server/test/CredentialsSurface.test.ts (PrincipalResolverShapeShape, checked by tsc -p tsconfig.test.json)"
        status: pass
    human_judgment: false
  - id: D3
    description: "The web one-read acceptance pin: R1 held at two reads under WithUserFacts, R2 one read under the default resolver"
    requirement: RES-03
    verification:
      - kind: unit
        ref: "packages/web/test/Session.test.ts#getSession reads the user once (RES-03)"
        status: pass
    human_judgment: false

duration: 10min
completed: 2026-12-03
status: complete
---

# Phase 14 Plan 04: RES-03 types and pins Summary

**`Resolved`'s `Session` member now carries `rotation: Option<Rotation>` and `PrincipalResolverShape.resolve` takes an optional `facts?: PrincipalFacts`, each in its own `Pin change:` commit the neutrality check reports `neutral` and `declared`; the web one-read pin is committed with R1 held at today's two `findById` reads and R2 passing.**

## Performance

- **Duration:** 10 min
- **Started:** 2026-12-03T06:24:13Z
- **Completed:** 2026-12-03T06:34:39Z
- **Tasks:** 3 (3 commits)
- **Files modified:** 4 (0 created, 4 modified)

## Accomplishments

- `Resolution.ts`: `Resolved`'s `Session` member gains `readonly rotation: Option.Option<Rotation>`; `step` binds what `settle` answered and returns it. Doc updated.
- `PrincipalResolver.ts`: module-local `interface PrincipalFacts { readonly user: Effect<Option<UserRecord>, StoreUnavailable> }` and `resolve(session, facts?: PrincipalFacts)`. No implementation change; both live resolvers and the AuthHost, AuthHttp, `@awthaq/test` and BDD `AuthenticationWorld` one-argument resolvers compile unchanged.
- `CredentialsSurface.test.ts`: the two pins gain only characters (`rotation` line; `facts?: { readonly user: ... }` inline with `Users` added to the type import).
- `Session.test.ts`: `countingUsers()` (memory `Users` decorated to count `findById`, one shared counter), `oneUsersLayer` (one `Users` layer value feeding runtime and resolver), describe "getSession reads the user once (RES-03)".

## Task Commits

1. **Task 1: Resolved carries the settled rotation (Pin change)** - `98f82f53` (feat)
2. **Task 2: PrincipalResolver.resolve takes optional facts (Pin change)** - `69bb0ff4` (feat)
3. **Task 3: held one-read pin for getSession** - `0dc5d730` (test)

**Plan metadata:** the docs commit that follows this file (SUMMARY, STATE.md, ROADMAP.md).

## Pin-neutrality checks (`14-pin-neutral.sh <commit>`, exit 0 each)

Task 1, `98f82f53`:

```
neutral packages/server/test/CredentialsSurface.test.ts
 packages/server/src/internal/Resolution.ts | 24 ++++++++++++++----------
 1 file changed, 14 insertions(+), 10 deletions(-)
declared packages/server/src/internal/Resolution.ts: 4 hunks
```

Task 2, `69bb0ff4`:

```
neutral packages/server/test/CredentialsSurface.test.ts
 packages/server/src/internal/PrincipalResolver.ts | 13 ++++++++++++-
 1 file changed, 12 insertions(+), 1 deletion(-)
declared packages/server/src/internal/PrincipalResolver.ts: 3 hunks
```

Pin-declares lines: `rotation Claimed` and `PrincipalFacts facts`. Each commit lists exactly its src file and `CredentialsSurface.test.ts`.

## Held pin R1

Run once as plain `it` before wrapping, against `PrincipalResolverWithUserFactsLive` with the counting `Users`, the case resolving the user it created (`resolvedUser: true`, one `Users` instance):

```
AssertionError: expected { resolvedUser: true, findById: 2 } to deeply equal { resolvedUser: true, findById: 1 }
-   "findById": 1,
+   "findById": 2,
```

That is `2` against `1`, the stated reason (the resolver's own read plus the one beside it). R2 (`PrincipalResolverLive`) passes at exactly 1. R1 was then wrapped in `it.fails` and committed; it flips in 14-05.

## Gates (against 14-BASELINE.md and 14-03's end `7012 / 1 / 54`, BDD `1587 / 45`)

- `npx tsc -b tsconfig.json`: clean; `npx tsc -p tsconfig.test.json`: 0 `error TS` (the two baseline warnings only).
- Unit `env -u AWTHAQ_POSTGRES_URL pnpm test`: `Test Files 440 passed | 11 skipped (451)`, `Tests 7013 passed | 2 expected fail | 54 skipped (7069)` = 14-03's end with passed +1 (R2) and expected fail 1 to 2 (R1 held).
- BDD `pnpm test:bdd`: `1587 passed | 45 skipped`, unchanged.
- Postgres `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/server/test/CredentialsSurface.test.ts packages/web/test/Session.test.ts`: `Tests 20 passed | 1 expected fail (21)`; `docker ps -a | grep -c awthaq-test-pg` prints 0.
- Per-task verify sets green: task 1 set `Tests 259 passed`; task 2 set (server, web, qadi) `Test Files 38 passed`, `Tests 506 passed`; task 3 set (web, next) `Tests 83 passed | 1 expected fail`.
- `14-cases-kept.sh` exits 0 after each commit (Session.test.ts 16 cases, Credentials.test.ts 20, Authentication.test.ts 27 kept; `CredentialTable.ts` additions-only).
- `pnpm spec:verify:strict` `PASS: 32 FAIL: 0 SKIP: 0`; `pnpm check:error-tags` 165 / 137; `pnpm circular` clean; `npx oxlint packages/server/src packages/web/src` exit 0; `pnpm lint` the same 2 errors and 7 warnings in tracked code as the baseline; knip filter prints nothing.
- `git log --grep='(14-04)' -- packages/web/src` prints nothing: no web `src` change.

## Decisions Made

- `Pin-declares: rotation Claimed` on the Resolved commit (see Deviations).
- `PrincipalFacts` stays un-exported; the pin keeps an inline structural facts type so 14-05's named `PrincipalFactsShape` can be added without deleting pin characters.

## Deviations from Plan

### Auto-fixed Issues

**1. [Pin-declares message correction] Resolved commit's `Pin-declares:` line**
- **Found during:** Task 1
- **Issue:** `14-pin-neutral.sh` first printed `UNDECLARED packages/server/src/internal/Resolution.ts: @@ -249,8 +260 @@` for the hunk that replaces `step`'s ternary return with `return { _tag: "Claimed", ... } as const` (a consequence of returning `rotation` from the `Session` branch). That hunk is part of the stated declaration but names no `rotation` word; it names `Claimed`.
- **Fix:** `git commit --amend` with the message only (no content change), `Pin-declares: rotation Claimed`, while the commit was still HEAD and unpushed; the check then printed `declared ...: 4 hunks`.
- **Files modified:** none (message only)
- **Commit:** `98f82f53`

**Total deviations:** 1 message-only amend (allowed by the plan's execution rules). **Impact:** none on content.

## Issues Encountered

None. No known intermittent (StoreContract SQLite timeout, TenantMiddleware 404) appeared.

## Known Stubs

None. R1's `it.fails` is an intentional held pin that flips in 14-05, not a stub.

## Threat Flags

None. T-14-13 mitigated (two `Pin change:` commits checked by the neutrality script, output quoted above); T-14-25 mitigated (R1's unwrapped diff is exactly `2` against `1` with `resolvedUser: true`, R2 passing proves the counter sees the web read).

## Next Phase Readiness

- Ready for 14-05 (RES-03 one call): `Resolved.rotation` and `facts?` exist; R1 flips when `resolveCookies` becomes one call. RES-03 and RES-04 stay open in REQUIREMENTS.md.

## Self-Check: PASSED

- Files: `Resolution.ts` (`readonly rotation: Option.Option<Rotation>` 1), `PrincipalResolver.ts` (`facts?: PrincipalFacts` 1, `^interface PrincipalFacts` 1), `CredentialsSurface.test.ts` (`facts?:` 1, rotation pin line 1), `Session.test.ts` (describe 1, `it.fails("R1 ` 1, `it("R2 ` 1) present.
- Commits `98f82f53`, `69bb0ff4`, `0dc5d730` are ancestors of HEAD; each lists only its task's files.

---
*Phase: 14-credentials-one-call-resolution-droppable*
*Completed: 2026-12-03*

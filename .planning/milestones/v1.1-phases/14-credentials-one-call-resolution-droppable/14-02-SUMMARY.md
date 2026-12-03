---
phase: 14-credentials-one-call-resolution-droppable
plan: 02
subsystem: auth
tags: [rotation, PIL-005, RES-02, held-pins, it.fails, Credentials, getSession, Path-A]

requires:
  - phase: 14-credentials-one-call-resolution-droppable
    provides: 14-BASELINE.md gate figures, 14-cases-kept.sh (plan 14-01)
provides:
  - "Held acceptance pins P1, P2, P4 (HTTP), E1, E2, E3, E5 (engine), W2 (web) for settle-then-deliver, each run unwrapped once and shown red for the pinned reason"
  - "Passing pins P5 (HTTP) and E4 (engine): a principal-stage StoreUnavailable after a rotating verify still delivers that session's rotation"
affects: [14-03]

plan_head_before: 0c4a54c72d2de53b9531fdc9c9dcb67db8e1320e
plan_head_after: aa1587e7ccab8f1b332f59beb0edc8234b887163
commits: 2

actuals:
  tokens: 3700
  tasks: 2
  commits: 2

tech-stack:
  added: []
  patterns:
    - "held pin: run unwrapped once, record the assertion diff, then commit as it.effect.fails / it.fails (flipped by the commit that moves the code)"
    - "recording scope: Credentials.httpScope spread with deliver pushing into a local array (M5's pattern)"

key-files:
  created: []
  modified:
    - packages/server/test/Authentication.test.ts
    - packages/server/test/Credentials.test.ts
    - packages/web/test/Session.test.ts

key-decisions:
  - "Pin titles kept short enough that oxfmt leaves `it.effect(.fails)?(\"<id> ` on one line, so the plan's grep-count acceptance criteria hold"
  - "B is declared locally in the new Credentials describe: CredentialTable.ts keeps B unexported and must stay additions-only"

requirements-completed: []
# RES-02 and RES-04 are claimed again by later plans (14-03 settles, 14-08 closes); not marked complete here.

coverage:
  - id: D1
    description: "HTTP pins P1, P2, P4 held and red for the pinned reason; P5 passing"
    requirement: RES-02
    verification:
      - kind: unit
        ref: "packages/server/test/Authentication.test.ts#PIL-005: settle, then deliver (RES-02)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Engine pins E1, E2, E3, E5 held and red for the pinned reason; E4 passing"
    requirement: RES-02
    verification:
      - kind: unit
        ref: "packages/server/test/Credentials.test.ts#Credentials: settle, then deliver (RES-02)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Web pin W2 held and red for the pinned reason"
    requirement: RES-02
    verification:
      - kind: unit
        ref: "packages/web/test/Session.test.ts#getSession delivers the settled rotation (RES-02)"
        status: pass
    human_judgment: false

duration: 12min
completed: 2026-12-03
status: complete
---

# Phase 14 Plan 02: RES-02 pins first Summary

**Eight held acceptance pins (HTTP P1/P2/P4, engine E1/E2/E3/E5, web W2) for settle-then-deliver, each shown red for the reason it pins before being committed `it.fails`, plus the two passing pins (P5, E4) of the resolver-outage delivery that must survive 14-03; tests only, no `src` change.**

## Performance

- **Duration:** 12 min
- **Started:** 2026-12-03T06:03Z
- **Completed:** 2026-12-03T06:15Z
- **Tasks:** 2 (2 commits)
- **Files modified:** 3 (0 created, 3 modified)

## Accomplishments

- Describe "PIL-005: settle, then deliver (RES-02)" in `Authentication.test.ts` with helper `rotationLayerResolvedBy` (the PIL-005 router stack over a chosen resolver), `otherUserId`, and the resolvers `ServiceForOwnUser` (maps the own user to a service principal) and `ResolverDown`.
- Describe "Credentials: settle, then deliver (RES-02)" in `Credentials.test.ts` over a recording scope, with E1 to E5.
- Describe "getSession delivers the settled rotation (RES-02)" in `Session.test.ts` with W2.

## Task Commits

1. **Task 1: held HTTP pins P1, P2, P4 and the passing P5** - `4dbdb6c1` (test)
2. **Task 2: held engine pins E1, E2, E3, E5, the passing E4 and the held web pin W2** - `aa1587e7` (test)

**Plan metadata:** the docs commit that follows this file (SUMMARY, STATE.md, ROADMAP.md).

## Unwrapped red runs (before wrapping, from the tree)

Run once as plain `it.effect` / `it`, against today's code. All eight diffs equal the plan's expected diff.

| Pin | Run | Assertion diff |
|-----|-----|----------------|
| P1 | `vitest run packages/server/test/Authentication.test.ts -t "settle, then deliver"` | `expected [ '__Host-impersonation', …(1) ] to deeply equal [ '__Host-session' ]`: the impersonation cookie is written beside the session cookie |
| P2 | same run | `expected [ '__Host-impersonation' ] to deeply equal [ '__Host-session' ]`: the session cookie is never written |
| P4 | same run | `expected [ '__Host-session' ] to deeply equal []`: a session cookie is written for the refused session |
| P5 | same run | passes (503 and the session cookie present) |
| E1 | `vitest run packages/server/test/Credentials.test.ts -t "settle, then deliver"` | `expected 2 to equal 1`: two deliveries |
| E2 | same run | `expected 'impersonation' to equal 'cookie'`: one delivery on the wrong carrier |
| E3 | same run | `expected 2 to equal 1`: two deliveries |
| E4 | same run | passes (StoreUnavailable and one delivery, carrier cookie) |
| E5 | same run | `expected 'impersonation' to equal 'cookie'`: `step("cookie")` resolved on carrier cookie (asserted first), exactly one delivery, but on the impersonation carrier |
| W2 | `vitest run packages/web/test/Session.test.ts -t "W2 "` | `expected '__Host-impersonation' to equal '__Host-session'` |

Pin titles were shortened after these runs (oxfmt otherwise breaks the title onto its own line); titles are the only difference between the run and the committed code.

## Gates after this plan (against 14-BASELINE.md and 14-01's end)

- `npx tsc -b tsconfig.json` and `npx tsc -p tsconfig.test.json`: 0 `error TS` (the two baseline `warning TS377149` lines remain).
- Unit `env -u AWTHAQ_POSTGRES_URL pnpm test`: `Test Files  440 passed | 11 skipped (451)`, `Tests  7004 passed | 9 expected fail | 54 skipped (7067)` = 14-01's end `7002 / 1 / 54` with passed +2 (P5, E4) and expected fail 1 to 9, as stated.
- BDD `pnpm test:bdd`: `1587 passed | 45 skipped`, unchanged.
- Postgres, `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/server/test/Authentication.test.ts packages/server/test/Credentials.test.ts`: `Tests  185 passed | 7 expected fail (192)` (3 + 4 held pins); `docker ps -a | grep -c awthaq-test-pg` prints 0.
- `vitest run` on Credentials, CredentialsSurface, Authentication, `packages/web/test`, `packages/next/test`: 14 files, `268 passed | 8 expected fail`. `CredentialsSurface.test.ts` equals the phase base (`git diff --quiet 48b284ba -- ...` exit 0).
- `pnpm circular` clean; `check:error-tags` 165 / 137; `check:contract-tests` 21; `pnpm spec:verify:strict` `PASS: 32   FAIL: 0   SKIP: 0`; `pnpm lint` the same 2 errors and 7 warnings in tracked code as the baseline (2 errors in `packages/saml` and `packages/organization`, 7 warnings in `RequestContextSteps.ts`); the knip filter prints nothing.
- `14-cases-kept.sh` exit 0 after each commit: Session.test.ts 16 cases, Credentials.test.ts 20, Authentication.test.ts 27 kept; `CredentialTable.ts` additions-only.

## Decisions Made

- The plan's acceptance command `git diff --name-only 48b284ba -- 'packages/*/src'` prints nothing in this git (the directory-level glob matches no file); the file-level form `-- 'packages/*/src/*'` prints exactly `packages/web/src/Session.ts`, which is 14-01's RES-01 read. The intent (no `src` change in this plan) is confirmed by `git diff --name-only 0c4a54c7 HEAD` listing only the three test files.
- E3's and P4's resolver is a fresh `Layer.effect` that reads the live resolver and answers a fixed service principal for one user.

## Deviations from Plan

None - plan executed exactly as written. (The unrunnable literal pathspec above is a note on the acceptance command, not a change to the work.)

## Issues Encountered

None. No known intermittent (StoreContract SQLite timeout, TenantMiddleware 404) appeared.

## Known Stubs

None.

## Threat Flags

None. Tests only; no endpoint, auth path or schema change.

## Next Phase Readiness

- Ready for 14-03: it moves delivery from verify to settle and flips the eight held pins (expected fail 9 to 1, passed +8) in the same commit. RES-02 and RES-04 stay open in REQUIREMENTS.md.

## Self-Check: PASSED

- Files: the three test files and this SUMMARY present; the grep counts hold (Authentication 4 pins, 3 `it.effect.fails`, 5 `rotationLayerResolvedBy`; Credentials 5 pins, 4 `it.effect.fails`; Session 1 `it.fails("W2 `).
- Commits `4dbdb6c1` and `aa1587e7` are ancestors of HEAD; each lists only its own test files.

---
*Phase: 14-credentials-one-call-resolution-droppable*
*Completed: 2026-12-03*

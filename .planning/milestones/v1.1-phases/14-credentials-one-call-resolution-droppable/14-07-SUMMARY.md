---
phase: 14-credentials-one-call-resolution-droppable
plan: 07
subsystem: auth
tags: [RES-04, RES-02, RES-03, Credentials, Path-A-guard, ADR-EA-042, specs, changeset]

requires:
  - phase: 14-credentials-one-call-resolution-droppable
    provides: settle rule (14-03), resolve overloads with { user: true }, PrincipalFacts, ResolvedWithUser (14-05), U1 to U11 and Credentials.types.test.ts (14-06), 14-cases-kept.sh (14-01)
provides:
  - "Path A structural guard (Authentication.test.ts): exactly one credentials.step( inside tierHandlers, exactly one credentials.resolve( inside OptionalAuthenticationLive, the four-scheme handler record"
  - "ADR-EA-042 revision 1.3: decision 10, alternatives (f) to (i), a Revision 1.3 consequences paragraph; decisions 1 to 9 untouched"
  - "BEH-EA-069 (09-authentication-middleware.md rev 1.8) with facts?: PrincipalFacts and the StoreUnavailable error channel; BEH-EA-185 (24-nextjs-ssr.md rev 1.5) One call paragraph"
  - "Traceability rev 1.103: RES rows on the Session, Authentication and Credentials test rows, new rows for CredentialsSurface.test.ts and Credentials.types.test.ts, ADR-EA-042 row names decision 10"
  - ".changeset/credentials-one-call-resolution.md (@awthaq/server minor, @awthaq/web patch) and the server and web README rows"
affects: [14-08]

plan_head_before: 01f1ef335c905ad8d67de6a6688a467f50cbe956
plan_head_after: 5a4be8d335086a006f403bcf9d7b03c546fdc6f1
commits: 6

actuals:
  tokens: 16237
  tasks: 3
  commits: 6

tech-stack:
  added: []
  patterns:
    - "A source-as-text structural guard with comment stripping and region bounds by index, the CredentialsSurface facade-test pattern applied to Authentication.ts"
    - "ADR revised additively: only the three Document Control rows change; the new decision, alternatives and consequences are insertions (checked by a diff against the phase base)"

key-files:
  created:
    - .changeset/credentials-one-call-resolution.md
  modified:
    - packages/server/test/Authentication.test.ts
    - spec/decisions/042-credential-resolution-module.md
    - spec/behaviors/09-authentication-middleware.md
    - spec/behaviors/24-nextjs-ssr.md
    - spec/traceability.md
    - packages/server/README.md
    - packages/web/README.md

key-decisions:
  - "No follow-up item is opened: the HTTP user-read limit (a resolver that needs the user reads once per resolver call, and a request whose Path A steps each reach the resolver may read more than once) is recorded in ADR-EA-042 decision 10(d), as CONTEXT decided"
  - "spec/overview.md is left unchanged: it has no Credentials, getSession or ADR-EA-042 entry (plan's flagged assumption)"

requirements-completed: []
# RES-02, RES-03 and RES-04 are claimed again by 14-08 (phase close); not marked complete, per the dispatch rule.

coverage:
  - id: D1
    description: "Path A keeps one step per declared scheme: a structural test fails on a second step, on step in place of resolve in the optional tier, or on a resolve outside OptionalAuthenticationLive"
    requirement: RES-04
    verification:
      - kind: unit
        ref: "packages/server/test/Authentication.test.ts#Authentication.ts calls step once in tierHandlers and resolve once in OptionalAuthenticationLive"
        status: pass
    human_judgment: false
  - id: D2
    description: "ADR-EA-042 revised additively to 1.3 (decision 10, alternatives (f) to (i), Revision 1.3 consequences); the diff against 48b284ba deletes only the three Document Control rows"
    requirement: RES-04
    verification:
      - kind: other
        ref: "git diff -U0 48b284ba -- spec/decisions/042-credential-resolution-module.md; pnpm spec:verify:strict"
        status: pass
    human_judgment: true
    rationale: "The text states what shipped; whether the prose says it clearly is a reading judgment no test makes"
  - id: D3
    description: "BEH-EA-069, BEH-EA-185 and traceability describe the shipped signatures and name every new case and file; changeset and READMEs carry the levels and behaviour notes"
    requirement: RES-03
    verification:
      - kind: other
        ref: "pnpm spec:verify:strict (PASS 32, FAIL 0, SKIP 0); pnpm check:readmes"
        status: pass
    human_judgment: true
    rationale: "Documentation accuracy against the code is read, not asserted by a test"

duration: 11min
completed: 2026-12-03
status: complete
---

# Phase 14 Plan 07: Path A guard, ADR-EA-042 revision 1.3 and the phase's documentation Summary

**A structural test pins Path A to one `credentials.step` per declared scheme and one `resolve` in the optional tier (two mutations turn it red), and ADR-EA-042 is revised additively to 1.3 (decision 10: settle then deliver, the `{ user: true }` option, `PrincipalFacts`, the HTTP known limit) with BEH-EA-069, BEH-EA-185, traceability, the phase changeset and both README rows telling what shipped.**

## Performance

- **Duration:** about 11 min
- **Started:** 2026-12-03T07:06:32Z
- **Completed:** 2026-12-03T07:17:54Z (the gate run follows)
- **Tasks:** 3 (6 commits)
- **Files modified:** 8 (1 created)

## Accomplishments

- `Authentication.test.ts`: `import { readFileSync } from "node:fs"` and describe "Path A: one step per declared scheme (RES-04)" with one case. It strips comments, finds exactly one `credentials.step(` (after `const tierHandlers`, before `export const AuthenticationLive`) and exactly one `credentials.resolve(` (after `export const OptionalAuthenticationLive`), and checks the whitespace-free source for `impersonation:handler("impersonation")`, `cookie:handler("cookie")`, `apiKey:handler("apiKey")` and `bearer,` in the `tierHandlers` region. The `shortcut:` comment sits above the case.
- ADR-EA-042: Revision 1.3, Effective Date 2026-12-03, Change History row; decision 10 (a to e), alternatives (f) to (i), a Revision 1.3 consequences paragraph.
- `09-authentication-middleware.md` Revision 1.8 (BEH-EA-069 snippet with `facts?: PrincipalFacts`, `PrincipalFacts`, `StoreUnavailable`, one sentence); `24-nextjs-ssr.md` Revision 1.5 (BEH-EA-185 "One call (RES-02, RES-03)" paragraph).
- `traceability.md` Revision 1.103: RES-01 to RES-04 in the Session, Authentication and Credentials test rows, two new rows (`CredentialsSurface.test.ts`, `Credentials.types.test.ts`), the ADR-EA-042 row names decision 10 and its pins.
- `.changeset/credentials-one-call-resolution.md`, `packages/server/README.md` (the `principalResolver` row names `facts`), `packages/web/README.md` (the `getSession` row names the outage and the one read).

## Task Commits

1. **Task 1: Path A guard** - `b9971c8f` (test)
2. **Task 2a: ADR-EA-042 revision 1.3** - `b2f5a8b4` (docs)
3. **Task 2b: BEH-EA-069** - `8fd655bd` (docs)
4. **Task 2c: BEH-EA-185** - `fff0edfa` (docs)
5. **Task 2d: traceability** - `a3c82659` (docs)
6. **Task 3: changeset and README rows** - `5a4be8d3` (docs)

**Plan metadata:** the docs commit that follows this file (SUMMARY, STATE.md, ROADMAP.md).

## Mutation runs of the guard (never committed; each restored with `git checkout -- packages/server/src/Authentication.ts`, then `npx tsc -b tsconfig.json` clean; `git diff --quiet HEAD -- packages/server/src` exits 0 after each)

1. **`OptionalAuthenticationLive` calls `.step("cookie", presented, Credentials.optionalTier, ...)` in place of `.resolve(...)`.**
   ```
   × Authentication.ts calls step once in tierHandlers and resolve once in OptionalAuthenticationLive
   AssertionError: expected 2 to equal 1        (the step matches: tierHandlers plus the optional tier)
   Tests  1 failed | 99 skipped (100)
   ```
   (the served cases fail too, for example `expected 'A@cookie' to equal 'B~A@impersonation'`: the optional tier no longer ran the chain).
2. **A second `credentials.step(carrier, presented, tier, ...)` inside the `tierHandlers` handler.**
   ```
   × Authentication.ts calls step once in tierHandlers and resolve once in OptionalAuthenticationLive
   AssertionError: expected 2 to equal 1
   Tests  1 failed | 99 skipped (100)
   ```

Unmutated: `Tests 100 passed (100)` for the file (99 before plus the guard).

## ADR additivity output

```
$ git diff -U0 48b284ba -- spec/decisions/042-credential-resolution-module.md | grep -E '^-[^-]' | cut -c1-40
-> | Revision | 1.2 |
-> | Effective Date | 2026-10-18 |
-> | Change History | 1.0 (2026-10-18): 
$ ... | grep -cvE '^-> \| (Revision|Effective Date|Change History) \|'
0
```

Only the three Document Control rows are removed from the ADR since the phase base.

## Gates (against 14-06's end: unit 7026 / 1 / 54, BDD 1587 / 45)

- `npx tsc -b tsconfig.json` 0 `error TS`; `npx tsc -p tsconfig.test.json` 0 `error TS`.
- Unit `env -u AWTHAQ_POSTGRES_URL pnpm test`: `Test Files 441 passed | 11 skipped (452)`, `Tests 7027 passed | 1 expected fail | 54 skipped (7082)` = passed +1 (the guard), expected fail 1. This is the cumulative figure 14-BASELINE.md predicted (7027). **Record for 14-08: unit passed 7027.**
- BDD `pnpm test:bdd`: `Test Files 41 passed (41)`, `Tests 1587 passed | 45 skipped (1632)`, unchanged.
- `pnpm spec:verify:strict` `PASS: 32 FAIL: 0 SKIP: 0` (after each spec commit and at the end); `pnpm check:readmes` passes; `pnpm check:error-tags` 165 / 137; `pnpm circular` clean; `pnpm lint` tracked-code findings are the 9 of 14-BASELINE.md (2 errors in `packages/saml/src/Saml.ts:401` and `packages/organization/src/OrganizationMigrations.ts:564`, 7 warnings in `features/step-definitions/RequestContextSteps.ts`); knip filter prints nothing; `14-cases-kept.sh` exits 0 (Session 16, Credentials 20, Authentication 27 cases kept; CredentialTable.ts additions-only).
- No Postgres run (the plan changes no behaviour and runs none); `docker ps -a | grep -c awthaq-test-pg` prints 0.
- Acceptance greps: `one step per declared scheme (RES-04)` 1; unchanged `credentials.step(` count in `Authentication.ts` (comments stripped) 1; `^\*\*10\. ` 1; `| Revision | 1.3 |` 1 (ADR); `facts?: PrincipalFacts` 1; `One call (RES-02, RES-03)` 1; `| Revision | 1.103 |` 1; `Credentials.types.test.ts` in traceability 3; the Authentication and Credentials rows naming RES-0: 2; `StoreUnavailable` in the web README 1; `shared user read` in the server README 1.

## Decisions Made

- No follow-up item is opened. The HTTP user-read limit (a resolver that needs the user reads once per resolver call; a request whose Path A steps each reach the resolver may read more than once) is recorded in ADR-EA-042 decision 10(d), as CONTEXT [HTTP user read] decided.
- The changeset's `Migration:` line is the one the plan gave (none required; a one-argument resolver keeps compiling; a client relying on a rotation for a non-resolving session no longer receives it).

## Deviations from Plan

None - plan executed exactly as written. (The mutation-1 evidence differs in detail from the plan's wording "zero `resolve`": the guard fails first on the step count, `expected 2 to equal 1`; the resolve assertion is not reached. It still fails on the first assertion, as the plan requires.)

## Issues Encountered

None. No known intermittent appeared. One `pnpm spec:verify:strict` run chained after two commits exceeded the 120 s tool window and was finished in the background; the check was then re-run alone and passed (`PASS: 32 FAIL: 0 SKIP: 0`).

## Known Stubs

None.

## Threat Flags

None. T-14-18 (the guard, two recorded mutations red), T-14-19 (additivity output above), T-14-20 (the changeset names the refused cases, the same-token fix, the outage behaviour and the grace-window consequence) mitigated.

## Next Phase Readiness

- Ready for 14-08 (phase close: `14-VALIDATION.md` filled, every gate against `14-BASELINE.md`, one full `pnpm test:pg`, requirement map). RES-02, RES-03 and RES-04 stay open in REQUIREMENTS.md until 14-08.
- For 14-08: unit passed 7027 / expected fail 1 / skipped 54; BDD 1587 / 45; spec PASS 32; `spec/overview.md` unchanged by design.

## Self-Check: PASSED

- `.changeset/credentials-one-call-resolution.md` and the seven modified files exist; commits `b9971c8f`, `b2f5a8b4`, `8fd655bd`, `fff0edfa`, `a3c82659`, `5a4be8d3` are ancestors of HEAD; `git rev-list --count 01f1ef33..HEAD` before this file's commit prints 6.

---
*Phase: 14-credentials-one-call-resolution-droppable*
*Completed: 2026-12-03*

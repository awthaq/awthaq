---
phase: 14-credentials-one-call-resolution-droppable
plan: 08
subsystem: testing
tags: [phase-close, gates, postgres, validation, RES-01, RES-02, RES-03, RES-04]
requires:
  - phase: 14-credentials-one-call-resolution-droppable
    provides: 14-01 to 14-07 (RES-01 fix, settle rule, one-call resolution, one-read matrix, Path A guard, specs and docs), 14-BASELINE.md, 14-cases-kept.sh, 14-pin-neutral.sh
provides:
  - "every phase gate measured once at the head and compared row by row with 14-BASELINE.md, each difference named in Expected movement"
  - "one full no-file pnpm test:pg on the Debian postgres:16 image, both legs green, vitest leg moved by exactly the unit delta"
  - "the phase invariants shown at the head: kept cases, neutral Pin change commits, no dependency, migration or schema change"
  - "14-VALIDATION.md per-task statuses measured, wave_0_complete true"
  - "CI confirmation recorded as open (no git remote)"
affects: [verify-work phase 14, milestone close]
plan_head_before: c9eceac81e0180a44a381546942e060e949f3862
plan_head_after: 24b81512d4fad0cc24f8837ff630a9ac7afa0920
commits: 1
actuals:
  tokens: 9000
  tasks: 2
  commits: 1
tech-stack:
  added: []
  patterns: []
key-files:
  created:
    - .planning/phases/14-credentials-one-call-resolution-droppable/14-08-SUMMARY.md
  modified:
    - .planning/phases/14-credentials-one-call-resolution-droppable/14-VALIDATION.md
key-decisions:
  - "No gate, baseline, check script, test or spec was edited during the close; every difference from the baseline is one Expected movement named"
requirements-completed: [RES-01, RES-02, RES-03, RES-04]
status: complete
coverage:
  - id: D1
    description: "Every phase gate at the head equals 14-BASELINE.md plus the named movement; one full pnpm test:pg green on both legs"
    requirement: RES-04
    verification:
      - kind: command
        ref: "env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg"
        status: pass
    human_judgment: false
  - id: D2
    description: "Phase invariants: kept cases, neutral and declared Pin change commits, no dependency, migration, schema or wire change"
    requirement: RES-04
    verification:
      - kind: command
        ref: ".planning/phases/14-credentials-one-call-resolution-droppable/14-cases-kept.sh and 14-pin-neutral.sh"
        status: pass
    human_judgment: false
---

# Phase 14 Plan 08: Phase close Summary

**Phase 14 closes: every gate at the head equals the Phase 14 baseline plus exactly the movement each plan named (unit 7027 / 1 / 54, BDD 1587 / 45, Postgres 7100 / 1 / 2 and 1588 / 44), the kept-cases and Pin change checks hold, and the four requirements map to their commits and tests. CI confirmation open (no git remote).**

## Gate run

Head `c9eceac81e0180a44a381546942e060e949f3862` on `gsd/phase-14` (43 commits since the phase base `48b284ba`). Each gate run on its own, SQLite gates with `AWTHAQ_POSTGRES_URL` unset; output saved outside the repo. Toolchain as in 14-BASELINE.md.

Movement named by 14-BASELINE.md `## Expected movement`: 14-01 +1 / expected fail 2 to 1; 14-02 +2 / 1 to 9; 14-03 +8 / 9 to 1; 14-04 +1 / 1 to 2; 14-05 +1 / 2 to 1; 14-06 +12 (recorded by 14-06 as 11 U cases and the type-test file's runtime case, 7026) ; 14-07 +1. Total +26: `7001 + 26 = 7027`; `7074 + 26 = 7100`.

| Gate | Baseline line (14-BASELINE.md) | Head line | Delta | Explained by |
|------|------------------------|-----------|-------|--------------|
| `npx tsc -b tsconfig.json` | exit 0, 0 `error TS` | exit 0, 0 `error TS` | none | n/a |
| `npx tsc -p tsconfig.test.json` | exit 0, 0 `error TS`, 2 `warning TS377149` (`TestingHarnessSteps.ts` 851, 853) | exit 0, 0 `error TS`, the same 2 warnings (851, 853) | none | n/a |
| unit `env -u AWTHAQ_POSTGRES_URL pnpm test` | `Test Files 440 passed \| 11 skipped (451)`; `Tests 7001 passed \| 2 expected fail \| 54 skipped (7057)` | `Test Files 441 passed \| 11 skipped (452)`; `Tests 7027 passed \| 1 expected fail \| 54 skipped (7082)` | passed +26, expected fail 2 to 1, skipped 0, files +1 | 14-01 +1 (BASE-03 flips), 14-02 +2 (P5, E4), 14-03 +8 (eight pins flip), 14-04 +1 (R2), 14-05 +1 (R1 flips), 14-06 +12 (U1 to U11 and the types file's runtime case; one new file), 14-07 +1 (Path A guard); the one remaining expected fail is `PluginMigrations.test.ts` |
| BDD `pnpm test:bdd` | `Test Files 41 passed (41)`; `Tests 1587 passed \| 45 skipped (1632)` | `Test Files 41 passed (41)`; `Tests 1587 passed \| 45 skipped (1632)` | none | n/a (expected unchanged) |
| `pnpm circular` | exit 0, no findings | exit 0, no findings | none | n/a |
| `pnpm check:error-tags` | `165 internal and 137 wire error tags, none shared` | `165 internal and 137 wire error tags, none shared` | none | no new tagged error |
| `pnpm check:contract-tests` | `all 21 plugin classes run the contract suite` | `all 21 plugin classes run the contract suite` | none | n/a |
| `pnpm check:transactions` | `no bare sql.withTransaction in packages/*/src` | `no bare sql.withTransaction in packages/*/src` | none | n/a |
| `pnpm check:readmes` | `every package README matches its package's shipped state` | `every package README matches its package's shipped state` | none | 14-07 README rows keep the gate green |
| `pnpm spec:verify:strict` | `PASS: 32   FAIL: 0   SKIP: 0` | `PASS: 32   FAIL: 0   SKIP: 0` | none | n/a |
| `pnpm knip` | exit 1; only heading `Unused files (165)`, every row under untracked `.claude/`, `.codex/`, `.reports/`; tracked-directory filter prints nothing | exit 1; only heading `Unused files (165)`; `grep -E '^(packages\|features\|spec\|examples\|scripts)/'` prints nothing, and the looser `(packages\|features\|spec\|examples\|scripts)/` anywhere in a line, minus the three untracked directories, also counts 0 | none | n/a |
| `pnpm lint` | exit 1; 2 errors and 7 warnings in tracked code (`Saml.ts:401:29`, `OrganizationMigrations.ts:564:29`; `RequestContextSteps.ts` 92, 102, 125, 165, 176, 180, 184), plus 87 / 53 / 4 under untracked `.claude/`, `.codex/`, `.reports/` | exit 1; the same 2 errors and the same 7 warnings at the same lines in tracked code, plus 87 / 53 / 4 under the untracked directories | none | no tracked-code finding is new |
| `npx oxlint packages/server/src packages/web/src` | exit 0, no finding | exit 0, no finding | none | n/a |
| Postgres, vitest leg | `Test Files 451 passed (451)`; `Tests 7074 passed \| 2 expected fail \| 2 skipped (7078)` | `Test Files 452 passed (452)`; `Tests 7100 passed \| 1 expected fail \| 2 skipped (7103)` | passed +26 (equal to the unit delta), expected fail 2 to 1, files +1 | the same plans as the unit row (research assumption A3 confirmed) |
| Postgres, BDD leg | `Test Files 41 passed (41)`; `Tests 1588 passed \| 44 skipped (1632)` | `Test Files 41 passed (41)`; `Tests 1588 passed \| 44 skipped (1632)` | none | n/a |
| leftover containers `docker ps -a \| grep -c awthaq-test-pg` | 0 | 0 | none | the `dawa-*` containers were not touched |

Full Postgres run, summary lines verbatim (`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg`, no file, exit 0):

```
 Test Files  452 passed (452)
      Tests  7100 passed | 1 expected fail | 2 skipped (7103)
 Test Files  41 passed (41)
      Tests  1588 passed | 44 skipped (1632)
```

`docker ps -a | grep -c awthaq-test-pg` printed `0` afterwards. Nothing unexplained: every difference is one `## Expected movement` names.

## Phase checks

Head facts:

- `git diff --name-only 48b284ba HEAD -- 'packages/*/src/*'` lists exactly seven files: `packages/server/src/Credentials.ts`, `packages/server/src/SessionDelivery.ts`, `packages/server/src/internal/PrincipalResolver.ts`, `packages/server/src/internal/Resolution.ts`, `packages/server/src/internal/Scopes.ts`, `packages/server/src/internal/SessionCookie.ts`, `packages/web/src/Session.ts`. `git diff` of `SessionDelivery.ts` and `internal/SessionCookie.ts` against the base, with comment lines removed, prints nothing: comment-only.
- `git diff --quiet 48b284ba HEAD -- pnpm-lock.yaml package.json 'packages/*/package.json'` exits 0: no dependency change.
- `git diff --name-only 48b284ba HEAD | grep -i migration` prints nothing: no migration file or `*Migrations.ts` touched. The non-planning files that differ are the seven `src` files, the server and web READMEs, seven test files (`Authentication`, `Credentials`, `Credentials.types`, `CredentialsSurface`, `support/CredentialTable.ts`, web `Session`), three `spec/behaviors` files, `spec/decisions/042-credential-resolution-module.md`, `spec/traceability.md` and two `.changeset` files; no schema, wire field, cookie name or migration.
- `14-cases-kept.sh` exits 0: `untouched` features, `packages/qadi`, `packages/next`, `BearerReentry.test.ts`, `AuthHost.test.ts`, `MiddlewareFor.test.ts`; `additions-only` `CredentialTable.ts`; `kept` web Session 16 cases, Credentials 20 cases, Authentication 27 cases.
- Pin change commits since `48b284ba` (`git log --format=%h --grep='^Pin change:' 48b284ba..HEAD`): three, each `14-pin-neutral.sh <hash>` exit 0 with `neutral packages/server/test/CredentialsSurface.test.ts` and `declared <pinned src file>`:

| Commit | Subject | Pin side | Pinned-src side |
|--------|---------|----------|-----------------|
| `98f82f53` | feat(14-04): Resolved carries the settled rotation (RES-03) | neutral | declared `Resolution.ts`: 4 hunks |
| `69bb0ff4` | feat(14-04): PrincipalResolver.resolve takes optional facts (RES-03) | neutral | declared `PrincipalResolver.ts`: 3 hunks |
| `8ac81c79` | feat(14-05): Credentials exports PrincipalFacts and ResolvedWithUser (RES-03) | neutral | declared `Credentials.ts`: 2 hunks |

- `CredentialsSurface.test.ts` is green under both tsc configs (both exit 0 above) and in the unit run (441 files passed, 0 failed).

Substitution recorded (found by 14-02): the plan's literal `git diff --name-only <rev> -- 'packages/*/src'` prints nothing in this git; the file-level pathspec `'packages/*/src/*'` is used above and gives the expected seven files (the literal form's `wc -l` printed 0).

Research assumptions: A3 (the Postgres vitest leg moves by the unit delta) confirmed, +26 on both. A6 (overloads inside `make`'s generator) confirmed by 14-05, which compiled them there with no assertion. A1 (ADR-EA-045 sign-out still wins over a settled rotation) found no contrary evidence: the impersonation, sign-out and group A cases are byte-identical to the phase base (`14-cases-kept.sh`) and green in unit, BDD and Postgres. A2 (the interrupt window between verify and settle, accepted on the grace window) is a design acceptance recorded in ADR-EA-042 decision 10 and the changeset; no run exercises it, so it is neither confirmed nor refuted by a test.

## Intermittents

None seen. The `packages/test` StoreContract ("sql mode over :memory: SQLite...") timeout and the `TenantMiddleware` ephemeral-port 404 did not occur in any gate, including the full Postgres run; no re-run was needed.

## Requirements

| Requirement | Delivered by | Tests and checks |
|-------------|--------------|------------------|
| RES-01 getSession propagates a Users outage | 14-01: `b0eed0cc` fix(14-01) (the Users read beside the principal catches only `UserNotFound` to none, `StoreUnavailable` rejects), `eb1a5aba` changeset `.changeset/get-session-users-outage.md` and BEH-EA-185 rev 1.4 "Store outage (RES-01)" | the held BASE-03 case flipped to a plain `it` in `packages/web/test/Session.test.ts` ("rejects with StoreUnavailable when every Users read fails while the session still resolves (default PrincipalResolverLive)"), the two companion cases unedited and green |
| RES-02 one rotation rule, delivered once, for the resolved session | 14-02 held-pin commits `4dbdb6c1`, `aa1587e7`; 14-03 settle commits `aeb3c4b5` (settle and settledSessions in `Resolution.ts`), `254f7263` (web renders the one settled rotation, no id filter), `5f577b47` (PIL-005 rev 1.13); delivery-timing docs in `Resolution.ts`, `Scopes.ts`, `Credentials.ts`, `SessionDelivery.ts`, `internal/SessionCookie.ts` | HTTP pins P1, P2, P4 and P5 (`Authentication.test.ts`), engine pins E1 to E5 (`Credentials.test.ts`), web W2 (`Session.test.ts`), flipped plain in 14-03; M5 unedited; U11 (rotation delivered before a user-read outage, 14-06); PIL-005 in `07-sessions.md` rev 1.13 |
| RES-03 one call resolves principal, session, user and rotation | 14-04 `98f82f53`, `69bb0ff4` (Resolved carries `rotation`; `PrincipalResolverShape.resolve(session, facts?)`), `0dc5d730` (held R1, passing R2); 14-05 `554d2f7d` (`{ user: true }` overload, `userMemo`, `factsFor`, web `resolveCookies` as one call), `8ac81c79` (`PrincipalFacts` and `ResolvedWithUser` exported), `2d7abe6e` (header and doc); 14-06 `7c33af99`, `e01ea315`, `42cddfc8`, `6457694e`, `19bf06ca` (the matrix); 14-07 `fff0edfa` (BEH-EA-185 rev 1.5), `8fd655bd` (BEH-EA-069 rev 1.8), `5a4be8d3` (changeset and README rows) | web describe "getSession reads the user once (RES-03)" R1 and R2; U1 to U11 in `Credentials.test.ts`; `packages/server/test/Credentials.types.test.ts`; `grep -c "PrincipalResolver.of" packages/web/src/Session.ts` is 0 |
| RES-04 the facade stays pinned, Path A keeps one step per scheme, the ADR is revised additively | the three `Pin change:` commits `98f82f53`, `69bb0ff4`, `8ac81c79` (neutral and declared, shown above); 14-07 `b9971c8f` (Path A guard), `b2f5a8b4` (ADR-EA-042 rev 1.3, decision 10 and alternatives (f) to (i)), `a3c82659` (traceability rev 1.103) | `CredentialsSurface.test.ts` green under both tsc configs in every plan and at the head; the Path A guard in `Authentication.test.ts` (two recorded mutations red in 14-07); `pnpm spec:verify:strict` `PASS: 32` |

## Deviations

- Eight plans instead of the four first planned, split for context cost: the RES-02 and RES-03 plans were each split into a pins-first plan (14-02, 14-04) and a change plan (14-03, 14-05) after the plan check's budget warnings; the pins-first shape also let each held pin be shown red for its pinned reason before the commit that flips it.
- `PrincipalResolverShapeShape` keeps an inline facts type (the shape pin does not import the module-local `PrincipalFacts`), and `PrincipalFacts` stayed module-local until 14-05 exported it (14-04 key decision).
- `spec/overview.md` is unchanged because it has no Credentials, getSession or ADR-EA-042 entry.
- Plan-recorded notes, none changing code or behavior: 14-03 two plan-text acceptance counts (`const settle` also matches `const settledSessions`; the PIL-005 phrase count conflicted with the plan's own Change History text, reworded); 14-04 one message-only amend of the Resolved commit's `Pin-declares:` line; 14-06 three Rule 1 / 3 fixes inside tests and test support (`layerFor`'s output type does not carry `Users`, U7's `Effect.timeout` under `TestClock.withLive` expired the session, oxfmt wrapped long case titles).
- This plan: none. No gate, baseline, check script, test or spec was edited; the literal `'packages/*/src'` pathspec was replaced by the file-level `'packages/*/src/*'` (recorded above).

**Total deviations:** 0 in this plan. **Impact:** none.

## Follow-ups

None opened. The HTTP read-per-resolver-call limit (a resolver that needs the user reads once per resolver call, and a request whose Path A steps each reach the resolver may read more than once) lives in ADR-EA-042 decision 10.

## CI

CI confirmation open: no git remote; local full pnpm test:pg on the Debian postgres:16 image recorded above.

## Known Stubs

None.

## Threat Flags

None. T-14-21 (no gate, baseline, check or test edited during the close; both phase scripts run at the head; every delta tied to `## Expected movement`) and T-14-22 (only `pnpm test:pg` on 55435 with `env -u AWTHAQ_POSTGRES_URL`; container count 0 after; `dawa-*` untouched) mitigated. T-14-SC: no package installed, lockfile unchanged.

## Self-Check: PASSED

- `14-cases-kept.sh` exits 0; `14-pin-neutral.sh` neutral and declared for all three `Pin change:` commits.
- The src diff is exactly the seven expected files, no dependency or migration file changed.
- Every gate row above equals the baseline plus named movement.
- Commit hashes named in the requirement map exist in `git log 48b284ba..HEAD`.

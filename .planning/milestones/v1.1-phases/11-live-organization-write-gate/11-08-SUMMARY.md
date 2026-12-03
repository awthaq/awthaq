---
phase: 11-live-organization-write-gate
plan: 08
subsystem: testing
tags: [phase-close, postgres, advisory-locks, validation, live-gate]
status: complete

requires:
  - phase: 11-live-organization-write-gate
    provides: "the gate, every gated site, the census and the spec revisions (11-01..11-07)"
provides:
  - "every close gate recorded once on the final tree"
  - "three consecutive full-parallel Postgres runs, all green, with the four race files' results"
  - "LIVE-05 record (shrink not taken) and the closed 11-VALIDATION.md map"
affects: [verify-work for phase 11]

actuals:
  tokens: 9000
  tasks: 3
  commits: 1
plan_head_before: efbb892a46d596ac01ee598d5e1231f12719c924
plan_head_after: 3f366dca8010a0298e2482399c5dec61bbf6c9f6

key-files:
  created: []
  modified:
    - .planning/phases/11-live-organization-write-gate/11-VALIDATION.md

key-decisions:
  - "An uncounted first attempt at Task 2 (one TenantMiddleware ephemeral-port failure) was ruled an infrastructure flake by the orchestrator; the three counted runs were restarted from scratch and all passed"

requirements-completed: [LIVE-03, LIVE-05]

duration: n/a (two sessions; the three counted runs took 170 s, 326 s and 124 s wall)
completed: 2026-12-02
---

# Phase 11 Plan 08: Phase close Summary

**Every close gate passes once on the final tree (HEAD `efbb892a`, source unchanged since), three consecutive full-parallel `pnpm test:pg` runs are green (447 files, 6928 passed, 2 expected fail, 1 skipped; BDD 1581 passed, 44 skipped; zero `StoreUnavailable`), LIVE-05 is recorded as "shrink not taken", and CI confirmation is open (no git remote).**

## Close gates

Run once each at HEAD `efbb892a` (this plan edits only `11-VALIDATION.md`). Logs in the session scratchpad.

| Gate | Exit | Result |
|------|------|--------|
| `npx tsc -b tsconfig.json` | 0 | 0 errors |
| `pnpm test` | 0 | 437 files; 6857 passed, 2 expected fail (`PluginMigrations`, `Session`), 51 skipped. The first run had one failure, `packages/test/test/StoreContract.test.ts` "sql mode over :memory: SQLite..." (5000 ms timeout, the known flake); that file alone then passed (9 passed), and the full re-run was green. Both recorded. |
| `pnpm test:bdd` | 0 | 40 files; 1581 passed, 44 skipped (baseline 1581 / 44, delta 0) |
| `pnpm circular` | 0 | no findings |
| `pnpm spec:verify:strict` | 0 | PASS 32, FAIL 0 |
| `pnpm check:error-tags` | 0 | 165 internal, 137 wire, none shared |
| `pnpm check:transactions` | 0 | no bare `sql.withTransaction` |
| `pnpm check:contract-tests` | 0 | all 21 plugin classes |
| `bash 11-census-check.sh` | 0 | sites=33 gated=13 missing=0 |
| `pnpm knip` | 1 | the only heading is `Unused files (165)`: 39 under `.claude/`, 25 under `.codex/`, 101 under `.reports/`, none tracked; matches the baseline, `knip.json` unedited |

Expected-fail count is 2, equal to the VALIDATION unit baseline. The file-count change against the baseline (the 11-01..11-07 SUMMARYs list the new files and cases) is explained by the phase's own tests; the Postgres legs below carry 447 files against the Phase 8 baseline of 444.

## Postgres runs

`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` (no file; a throwaway Debian `postgres:16` each time), three consecutive runs, no edit between them, all exit 0. Expected fail is 2 (baseline 4 minus the two flipped BASE-02 cases). `StoreUnavailable|storeUnavailable` count in each log: 0.

| Run | Wall | Vitest Test Files | Vitest Tests | BDD Test Files | BDD Tests |
|-----|------|-------------------|--------------|----------------|-----------|
| 1 | 170 s | 447 passed (447) | 6928 passed, 2 expected fail, 1 skipped (6931) | 40 passed (40) | 1581 passed, 44 skipped (1625) |
| 2 | 326 s | 447 passed (447) | 6928 passed, 2 expected fail, 1 skipped (6931) | 40 passed (40) | 1581 passed, 44 skipped (1625) |
| 3 | 124 s | 447 passed (447) | 6928 passed, 2 expected fail, 1 skipped (6931) | 40 passed (40) | 1581 passed, 44 skipped (1625) |

The default reporter prints no per-file lines on a green run. The four race files' per-file results come from a separate verbose Postgres run of just those files (also exit 0, not counted toward the three), and every full run above passed them with the rest of the suite:

| Race file | Passed | Failed / timeout / `StoreUnavailable` |
|-----------|--------|----------------------------------------|
| `packages/organization/test/OrganizationLiveGate.sql.test.ts` | 23 | 0 |
| `packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts` | 5 | 0 |
| `packages/scim/test/ScimConnectionGate.sql.test.ts` | 2 | 0 |
| `packages/scim/test/ScimLiveGate.sql.test.ts` | 2 | 0 |

### Uncounted first attempt (orchestrator ruling)

A first attempt's run 1 failed in `packages/organization/test/TenantMiddleware.test.ts` > "a suspended organization still resolves (the plugin's own gate refuses it)": 404 on `GET /whoami` with a plain-text body `not found`. The orchestrator ruled it an infrastructure flake, not a Phase 11 finding, and it was not counted. Evidence: `TenantMiddleware.ts:55` refuses an unknown organization with a JSON body `{ _tag: "OrganizationNotFound", message: "awthaq: no such organization" }`, so a non-JSON plain-text `not found` did not come from the middleware or any organization code: the request reached a server with no `/whoami` route (an ephemeral loopback port from `NodeHttpServer.layerTest` reached by another server under full-parallel load). The test's records are `OrganizationRecords.layerMemory`, so the gate is not on its path, and neither the test nor `TenantMiddleware.ts`/`TenantResolver.ts` changed in Phase 11 (`git diff 930b684f..HEAD` empty). The file alone on Postgres passed 3/3 (7/7 in a later re-run) and on SQLite 6 passed, 1 skipped. The three counted runs were then restarted from scratch and none of them hit it, nor the StoreContract flake.

**CI confirmation open (no git remote).** The three local runs are the evidence the races hold, as in Phases 8 and 10.

## LIVE-05

Shrink not taken. BASE-02 went red on both cases (`.planning/phases/08-baseline-and-go-no-go-measurements/08-GO-NO-GO.md`: member create and team create), so the phase kept its full scope instead of shrinking to the SCIM tidy-up. LIVE-01 (the gate on every organization child write) and LIVE-03 (per-kind races with exact counts and zero `StoreUnavailable`, plus the three runs above) were delivered; LIVE-02 (SCIM takes the gate directly) and LIVE-04 (census) were delivered in 11-04 and 11-07. Evidence: `08-GO-NO-GO.md`, the 11-01 pre-gate outcome table (`11-01-SUMMARY.md`: every kind orphaning before the gate), `11-CENSUS.md` (sections 1, 8, 9, 10) and the three runs.

Recorded behavior changes (race-window only; census section 8): team-create roster hook timing (the initial-roster veto runs before the team exists, A4); SCIM group change order per 11-06 (the rename veto runs before the first write, A5); a connection update racing an organization deletion answers the protocol's refusal instead of `ConnectionRecordNotFound` (A1); an empty roster apply refuses when the organization went away after the early check (A3).

Open items: CI confirmation (no git remote); census findings F1-F7 (child-ish tables written outside the gate, the `removeTeam`, `moveTeam` and account-erasure deadlock or residue candidates F2, F3 and F5 reasoned and not reproduced, F6 roster-apply defect for non-deletion races, F7 the stale Phase 8 draft) are recorded, not changed.

## Task Commits

1. **Task 1 (tracer): every close gate once** - no commit (records only, above). The tracer gate (verify-only) passed.
2. **Task 2: three full-parallel Postgres runs** - no commit (records only, above).
3. **Task 3: LIVE-05 record and validation map** - `3f366dca` (docs): every requirement row green, Wave 0 ticked, `wave_0_complete: true`, manual rows filled. `status`, `nyquist_compliant` and the sign-off are left for `/gsd-validate-phase`.

**Plan metadata:** the `docs(11-08)` commit that carries this file, STATE.md, ROADMAP.md and REQUIREMENTS.md.

## Deviations from Plan

None - plan executed exactly as written. Notes (not deviations):

- Task 2 ran twice: the first attempt was an uncounted failure on an infrastructure flake, ruled by the orchestrator (above); the counted runs are the second attempt's three consecutive passes.
- The `dawa-*` containers were running before and after and were not touched; no `awthaq-test-pg-*` container is left over.

## Issues Encountered

None beyond the ruled flake above.

## Known Stubs

None.

## Threat Flags

None. T-11-20 (three consecutive full passes, per-file race results, flake handling written down, CI confirmation open) and T-11-21 (no `knip.json`, pin or test edited; knip compared with its exact baseline) held.

## Next Phase Readiness

Phase 11 is ready for `/gsd-verify-work` and `/gsd-validate-phase` (which sets `status`, `nyquist_compliant` and the sign-off).

## Self-Check: PASSED

- `11-VALIDATION.md`: `wave_0_complete: true` once, `⬜ pending` once (the legend); commit `3f366dca` is an ancestor of HEAD.
- This file contains `shrink not taken` and `CI confirmation open`.

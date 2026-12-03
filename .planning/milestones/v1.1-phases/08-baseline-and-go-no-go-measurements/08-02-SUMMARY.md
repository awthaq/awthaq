---
phase: 08-baseline-and-go-no-go-measurements
plan: 02
subsystem: testing
tags: [go-no-go, postgres, race, organization, rendezvous, vitest]
requires:
  - phase: 08-01
    provides: container awthaq-p8-pg (Debian postgres:16, port 55434) and the baseline comparison rule
provides:
  - 08-GO-NO-GO.md with the BASE-02 and BASE-03 rules (committed first) and the BASE-02 outcome
  - packages/organization/test/OrganizationLiveGate.sql.test.ts (Postgres-only, two cases held with it.effect.fails until LIVE-03)
affects: [08-03, phase 11, phase 14]
status: complete
commits: 4
plan_head_before: 100f475c63ff466bfb3f90463cfbb454c2485009
plan_head_after: 2a861d9f60d3091c54e789483b02cfbd052c477e
actuals:
  tokens: 4200
  tasks: 3
  commits: 4
tech-stack:
  added: []
  patterns: ["hook-gap race: park the create in its veto hook with two Rendezvous.make(2) meetings, delete commits in the gap, one composite assertion { create, deleted, childRows, orgRows }", "measure unwrapped, then hold with it.effect.fails; committed file equals measured file modulo the modifier"]
key-files:
  created:
    - .planning/phases/08-baseline-and-go-no-go-measurements/08-GO-NO-GO.md
    - packages/organization/test/OrganizationLiveGate.sql.test.ts
  modified: []
key-decisions:
  - "BASE-02 is red on both cases: LIVE-01/03 start for every child kind LIVE-01 lists; Phase 11 does not shrink to LIVE-02"
  - "A distinct per-case suite schema (organization_LiveGate_member, organization_LiveGate_team) so two cases never share a schema"
requirements-completed: [BASE-02]
duration: 10 min
completed: 2026-12-01
---

# Phase 8 Plan 02: BASE-02 Go/No-Go Summary

**The organization-delete race is red on Debian postgres:16: a member-create and a team-create parked past their liveness check both succeed and leave one child row for an organization that deletion removed (`{ create: "ok", deleted: "ok", childRows: 1, orgRows: 0 }`), so LIVE-01/03 start.**

## Accomplishments

- `08-GO-NO-GO.md` carries both go/no-go rules in a commit (`cf9bd967`) that touches only that file and is an ancestor of the commit that adds the test; the outcome commit removes zero lines of it (`git diff --numstat` shows `87 0`).
- `OrganizationLiveGate.sql.test.ts` races member-create (`BeforeAddMember`) and team-create (`BeforeCreateTeam`) against `OrganizationDirectory.delete` with two `Rendezvous.make(2)` meetings each, asserting one composite object per case and never timing; `{ timeout: 30_000 }` per case; skipped without `AWTHAQ_POSTGRES_URL`.
- Each case was run unwrapped once; both failed with the composite `deepStrictEqual` diff (not a timeout, not an error before the hook). The verbatim diffs, the two consecutive held runs (`2 expected fail` both times), the red classification and the Phase 11 hand-off are in `08-GO-NO-GO.md` under `### BASE-02 outcome`, along with the statement that a pre-phase spike predicted red.
- The committed file equals the measured file once `it.effect.fails(` is read as `it.effect(`.

## Task Commits

1. Task 1, rules (own commit): `cf9bd967`
2. Task 1, member case measured and held: `43a6ace7`
3. Task 2, team case measured and held, two runs: `35242db6`
4. Task 3, outcome recorded beside the unedited rule: `2a861d9f`

## Deviations from Plan

None - plan executed exactly as written. The unwrapped logs sit outside the repo in `$TMPDIR/awthaq-p8/` (`base02-member-unwrapped.log`, `base02-team-unwrapped.log`, `base02-both-unwrapped.log`, `base02-run1.log`, `base02-run2.log`, `OrganizationLiveGate.unwrapped.ts`); the team log is a copy of the both-cases run, whose output contains both diffs.

### Process note

The pre-commit protected-branch guard reports `main` as protected (`git.allow_default_branch_commits` is not set). The orchestrator dispatched this plan sequentially on the main working tree (`use_worktrees: false`, every prior phase-08 commit is on `main`), so the four commits were made on `main`, as in 08-01. No config was changed and no ref was rewritten.

## Gates run on the committed test

- `npx tsc -b tsconfig.json`: no `error TS` (one pre-existing `@effect-diagnostics` warning in `features/`).
- `npx tsc -p tsconfig.test.json`: 0 `error TS`.
- `pnpm lint`: exit 0, no row for the new file. `pnpm format:check`: exit 1 with only the untracked `.codex/` rows (baseline-normal), none for the new file.
- With the URL: `Tests 2 expected fail (2)`; without: `Test Files 1 skipped (1)`.
- `git diff --quiet 28324954 -- 'packages/*/src'` exits 0.

## Known Stubs

None.

## Threat Flags

None. Mitigations held: every Postgres run targeted only `awthaq-p8-pg` (T-08-15, `docker port` checked before each run, `dawa-*` containers untouched); rules committed alone and first, outcome commit removes 0 lines (T-08-04); the unwrapped diffs are recorded and the committed file equals the measured one modulo the modifier (T-08-05); each commit staged one named file (T-08-16). T-08-06 (the orphan itself) is the measured product defect, owned by Phase 11.

## Next

Ready for 08-03 (BASE-03, getSession outage). Container `awthaq-p8-pg` is left running for 08-06 and 08-07.

## Self-Check: PASSED

- `08-GO-NO-GO.md` and `OrganizationLiveGate.sql.test.ts` exist; commits `cf9bd967`, `43a6ace7`, `35242db6`, `2a861d9f` are ancestors of HEAD.

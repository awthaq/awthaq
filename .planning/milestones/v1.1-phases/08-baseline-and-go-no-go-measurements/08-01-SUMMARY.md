---
phase: 08-baseline-and-go-no-go-measurements
plan: 01
subsystem: testing
tags: [baseline, gates, postgres, vitest, coverage, knip]
requires:
  - phase: 07
    provides: the tree at 28324954 that every v1.1 gate is compared against
provides:
  - 08-BASELINE.md (BASE-01 gate baseline, Postgres leg on Debian postgres:16, test-pg.sh decision, expected additions, phase-close comparison rule and path allowlist)
  - running container awthaq-p8-pg (Debian postgres:16, --shm-size=1g, port 55434) for plans 08-02, 08-06, 08-07
affects: [08-02, 08-03, 08-06, 08-07, phase 11, phase 14]
status: complete
commits: 3
plan_head_before: dc0dfc4d3a4036ecfcd8c6061ed0c1f2000b11c2
plan_head_after: ff056e9a808de2249e48819df81a87160a17438f
actuals:
  tokens: 3594
  tasks: 3
  commits: 3
tech-stack:
  added: []
  patterns: ["one gate per row: command, exit, printed summary line, wall time", "dedicated throwaway Postgres container, URL passed explicitly, docker port checked first"]
key-files:
  created: [.planning/phases/08-baseline-and-go-no-go-measurements/08-BASELINE.md]
  modified: []
key-decisions:
  - "scripts/test-pg.sh will default to Debian postgres:16 with --shm-size=1g (implemented by plan 08-07 in its own commit)"
  - "knip baseline is recorded, never fixed by adding @awthaq/core to @awthaq/sql (a cycle)"
  - "Phase-close rule accepts pnpm format:check exit 1 only for the 26 untracked .codex/hooks rows, alongside pnpm knip exit 1"
requirements-completed: [BASE-01]
---

# Phase 8 Plan 01: Baseline Summary

**Recorded gate baseline of 16 SQLite-leg gates plus a green `pnpm test:pg` run on Debian postgres:16, taken on a tree identical to 28324954 before the first gate and after the last.**

## Accomplishments

- `08-BASELINE.md` carries the 16 gate rows (command, exit, summary line, wall time): unit 429 files + 8 skipped, 6753 passed / 1 expected fail / 25 skipped; bdd 40 files, 1581 passed / 44 skipped; coverage 91.80 / 85.31 / 87.12 / 92.32 against floors 89 / 83 / 84 / 90; spec PASS 32 / FAIL 0 / SKIP 0; error tags 164 / 137; 21 contract-test plugin classes; 30 package smoke PASS.
- Postgres leg on container `awthaq-p8-pg` (PostgreSQL 16.16 Debian, `en_US.utf8`, port 55434, `--shm-size=1g`): `pnpm test:pg` exit 0, 437 files / 6798 passed / 1 expected fail / 1 skipped, bdd leg 1581 passed; empty failing list, 0 crash-symptom matches.
- The test-pg.sh default-image decision, the exact expected additions of the phase's two new test files, the numbered phase-close comparison rule and the path allowlist are written down.
- Precondition `git diff --quiet 28324954 -- packages spec features examples docs .changeset knip.json scripts` exited 0 before the first gate and after the last; `git status --short` on those paths printed only `?? examples/prototype-devtools/` both times.

## Task Commits

1. Task 1 (tracer: header, container, `tsc -b`, one Postgres-only file): `35306bb8`
2. Task 2 (15 remaining SQLite gates, knip raw and filtered, coverage floors): `cf3445a5`
3. Task 3 (Postgres leg, decision, expected additions, comparison rule): `ff056e9a`

## Deviations from Plan

### Auto-fixed Issues

None. Findings recorded in the baseline rather than fixed (out of scope, pre-existing):

- `pnpm format:check` exits 1 on this tree: oxfmt scans the untracked `.codex/hooks/` directory (26 files). The plan expected all gates 0 except knip; the comparison rule in `08-BASELINE.md` was written to accept this exact failure (rows only under `.codex/`). No file under `packages/`, `spec/`, `features/`, `examples/`, `docs/`, `scripts/` is involved.
- `pnpm check:error-tags` prints 164 internal tags (v1.0 baseline said 163); recorded as the comparison value.
- `tsc -b` wall time of 4 s is an up-to-date incremental build, as in v1.0.

### Process note

The pre-commit protected-branch guard reports `main` as protected (`git.allow_default_branch_commits` is not set). The orchestrator dispatched this plan sequentially on the main working tree (`use_worktrees: false`, all prior phase-08 planning commits are on `main`, and the plan's own acceptance criteria inspect `git log` here), so the three task commits were made on `main`. No config was changed and no ref was rewritten.

## Known Stubs

None.

## Threat Flags

None. Mitigations held: Postgres suites targeted only `awthaq-p8-pg` (T-08-01, `docker port` checked before each Postgres command, `dawa-*` containers on 55432/55433 untouched); each commit staged only `08-BASELINE.md` (T-08-02); precondition recorded before and after (T-08-03).

## Self-Check: PASSED

- `.planning/phases/08-baseline-and-go-no-go-measurements/08-BASELINE.md` exists; commits `35306bb8`, `cf3445a5`, `ff056e9a` are ancestors of HEAD.
- Container `awthaq-p8-pg` prints `postgres:16 true` and `0.0.0.0:55434`; it is left running for plans 08-02, 08-06 and 08-07.

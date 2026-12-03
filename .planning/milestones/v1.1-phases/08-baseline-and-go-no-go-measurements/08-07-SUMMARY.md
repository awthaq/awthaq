---
phase: 08-baseline-and-go-no-go-measurements
plan: 07
subsystem: testing
tags: [test-pg, postgres, phase-close, baseline, docker]
requires:
  - phase: 08-01
    provides: 08-BASELINE.md (gate table, expected additions, phase-close comparison rule, path allowlist) and the container awthaq-p8-pg
  - phase: 08-02
    provides: the BASE-02 outcome (red) that fixes the Postgres-leg expected additions
  - phase: 08-03
    provides: the BASE-03 outcome (red) that fixes the SQLite-leg expected additions
provides:
  - scripts/test-pg.sh on the CI image (Debian postgres:16, --shm-size=1g), proven end to end on one file
  - "## Phase close" in 08-BASELINE.md with the 16-gate comparison, the Postgres leg, the no-src and allowlist proofs and the requirement status
  - phase container awthaq-p8-pg removed by exact name, unrelated dawa-* containers untouched
affects: [phase 11 (Postgres runs now use the CI image locally), phase 14 (RES-01 acceptance test held), every later phase comparing against the baseline]
status: complete
commits: 2
plan_head_before: 3aac17d2e5dc0bee5eb712bb4e85b15f29fff016
plan_head_after: cf7cf7e64a0e20db640ba809009fa269a6c3aa11
actuals:
  tokens: 9000
  tasks: 3
  commits: 2
tech-stack:
  added: []
  patterns: ["close-by-comparison: re-run every gate under the recorded rule, write one verdict per gate, never re-run a difference away"]
key-files:
  created: []
  modified:
    - scripts/test-pg.sh
    - .planning/phases/08-baseline-and-go-no-go-measurements/08-BASELINE.md
key-decisions:
  - "scripts/test-pg.sh defaults to Debian postgres:16 with --shm-size=1g (CI parity, glibc en_US.utf8 collation visible locally); default port 55432 unchanged, script still names no test file"
requirements-completed: [BASE-01, BASE-02, BASE-03, BASE-04, BASE-05, BASE-06, BASE-07]
duration: 25 min
completed: 2026-12-01
---

# Phase 8 Plan 07: test-pg.sh switch and phase close Summary

**scripts/test-pg.sh now runs the CI image (Debian postgres:16, 1 GB /dev/shm) and the phase closes with all 16 SQLite gates and the Postgres leg matching the baseline plus the recorded additions, no production src change, and the phase container removed by exact name.**

## Accomplishments

- `scripts/test-pg.sh`: image `postgres:16-alpine` to `postgres:16`, `--shm-size=1g` added, header comment says it is the CI Debian image. Own commit `ac07af3c`, touching only that file, after the last baseline capture commit. Proof run with no URL on `AWTHAQ_TEST_PG_PORT=55435`: it started its own container, ran `OrganizationLiveGate.sql.test.ts` (`Test Files 1 passed`, `Tests 2 expected fail`), and its trap removed it (`docker ps -a --filter name=awthaq-test-pg-` empty). `pnpm check:contract-tests` still exits 0.
- SQLite leg at close, every gate once, no intermittent: exits equal the baseline (format and knip exit 1 for the untracked `.codex/`/`.claude/`/`.reports/` rows only). `pnpm test`: 429 passed + 9 skipped files, 6755 passed / 2 expected fail / 27 skipped, which is baseline plus the recorded additions exactly. Coverage 91.8 / 85.31 / 87.12 / 92.32 (equal to the baseline, floors 89 / 83 / 84 / 90). tsc and tests typecheck 0 `error TS` with the same warnings; error tags 164 / 137; contract tests 21; spec PASS 32 FAIL 0 SKIP 0; knip filtered form identical, `knip.json` unchanged; format matched 1307 files (baseline 1306 + 1); package smoke 30 PASS.
- Postgres leg at close (container recreated empty, `docker port` checked): `pnpm test:pg` exit 0, vitest leg 438 passed files, 6800 passed / 4 expected fail / 1 skipped (baseline 437 / 6798 / 1 expected fail / 1 skipped: files +1, passed +2, expected fail +3 as expected), bdd leg unchanged, failing list empty, 0 crash-symptom matches.
- Proofs: `git diff --name-only 28324954 HEAD -- 'packages/*/src' 'packages/*/package.json' features/package.json 'examples/*/package.json' pnpm-lock.yaml` prints nothing; the whole phase diff outside `.planning/` is exactly the race test, `packages/web/test/Session.test.ts` and `scripts/test-pg.sh`; `### Requirement status` records BASE-01 to BASE-07 with their documents and tests and the BASE-02 and BASE-03 red classifications.
- Cleanup: `docker rm -f awthaq-p8-pg` by exact name; the running list before (awthaq-p8-pg plus five `dawa-*`) and after (the five `dawa-*`) differs only by `awthaq-p8-pg`.

## Task Commits

1. Task 1 (tracer): test-pg.sh switch and end-to-end run: `ac07af3c`
2. Task 2 (SQLite-leg comparison) and Task 3 (Postgres leg, proofs, cleanup): one close commit as the plan directs, `cf7cf7e6` (`## Phase close` in 08-BASELINE.md)

## Deviations from Plan

None - plan executed exactly as written.

Notes (not deviations): the port-55435 precondition held (no listener), so no fallback port was needed. `git diff --quiet 28324954 -- packages spec features examples docs .changeset knip.json scripts` no longer exits 0 by design (the three allowlisted files differ); `git status --short` over those paths prints only `?? examples/prototype-devtools/`. CI confirmation of the Postgres leg stays open (no git remote), recorded as such in 08-BASELINE.md. The tracer gate re-check was the proof run itself (passed), so expansion went ahead.

## Known Stubs

None.

## Issues Encountered

None.

## Threat Flags

None.

## Self-Check: PASSED

- `scripts/test-pg.sh` and `08-BASELINE.md` exist; `ac07af3c` and `cf7cf7e6` are ancestors of HEAD; `git show --name-only` of each commit lists only its one file.
- `awthaq-p8-pg` and `awthaq-test-pg-*` absent from `docker ps -a`; the five `dawa-*` containers still running.

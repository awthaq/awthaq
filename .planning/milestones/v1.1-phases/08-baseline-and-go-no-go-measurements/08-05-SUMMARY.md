---
phase: 08-baseline-and-go-no-go-measurements
plan: 05
subsystem: testing
tags: [events, capture-sites, recorder, core-test-probe, shell-check]
requires:
  - phase: 08-01
    provides: 08-BASELINE.md, the gate numbers the core/test probe is compared against
provides:
  - 08-CAPTURE-SITES.md, the BASE-05 table (59 sites, 42 adopt and 17 exempt, 13 excluded hits), the 47/58/59 reconciliation and the core/test decision
  - 08-capture-sites-check.sh, the completeness cross-check of the table against the three counting methods
affects: [phase 9 (EVT-02 adoption of every adopt site, EVT-03 guard of the exempt list)]
status: complete
commits: 3
plan_head_before: ff8be2e8267584f2341251cbf8c4729264668082
plan_head_after: 791fdacf
actuals:
  tokens: 26000
  tasks: 3
  commits: 3
tech-stack:
  added: []
  patterns: ["table-plus-script: a markdown table is the record, a shell script proves it covers every grep hit, a recorded mutation run proves the script goes red"]
key-files:
  created:
    - .planning/phases/08-baseline-and-go-no-go-measurements/08-CAPTURE-SITES.md
    - .planning/phases/08-baseline-and-go-no-go-measurements/08-capture-sites-check.sh
  modified: []
key-decisions:
  - "core/test may use the recorder from @awthaq/test through the ../../test/src/ relative-path precedent: the post-baseline probe kept tsc -b, tsc -p tsconfig.test.json, pnpm circular, pnpm workspace:check and knip at baseline and the core probe test passed"
  - "The site count is 59 (42 adopt, 17 exempt); 47, 58 and 59 are three different greps and none is a site count, so later phases say 'every site marked adopt in the BASE-05 table'"
  - "Research hypothesis A3 (47 = M2 60 minus the 13 bus-oracle lines) holds arithmetically but is a coincidence (46 non-oracle sites plus the one non-site helper named subscribe)"
requirements-completed: [BASE-05]
duration: 40 min
completed: 2026-12-01
---

# Phase 8 Plan 05: BASE-05 event-capture site table Summary

**A 59-site table of every hand-written AuthEvents capture in tests (42 adopt, 17 exempt, 13 further hits excluded with a reason), a shell cross-check that accounts for all 122 hit locations of the three counting methods and goes red when a row is deleted, and the core/test decision: the recorder may be used from `@awthaq/test` through the relative path.**

## Accomplishments

- `08-capture-sites-check.sh`: collects the M1 (64 lines, 27 files), M2 (60, 25) and M3 (58, 23) non-comment hits, requires each `file:line` as a whole token in the table, and with no prefix also checks that `**Site count:**` equals the number of `| EVT-` rows and that every `packages/core/test/AuthEvents.test.ts:` row is `exempt`. Last line `M1=64 M2=60 M3=58 sites=59 missing=0`. The numbers equal the plan's figures at 914ab1b0, so plan 08-02's new test file added no count difference.
- `08-CAPTURE-SITES.md`: 59 site rows by area (features 6, core 29, admin 9, password 9, two-factor 2, passkey 1, saml 1, webhooks 1, examples 1) with mechanism, what each asserts (ordering marked where a row reads events by position or compares tag lists) and adopt or exempt with a reason; 13 excluded hits (assertion strings on `"ev.stream"`, a helper named `subscribe`, an atom-registry `subscribe`, a message template, and eight non-event `startImmediately` forks).
- core/test probe (throwaway, deleted, never staged) run after the baseline: `tsc -b` exit 0 with the same one warning, `tsc -p tsconfig.test.json` exit 0 with the same two warnings and both probe files in the program, probe test 1 passed, `pnpm circular` exit 0, `pnpm workspace:check` the same line, `pnpm knip` exit 1 with `Unused files (165)` and nothing under `packages/`. Three caveats for Phase 9 are recorded (the recorder reads `@awthaq/core` from built `lib/`; class-identity checks can differ across the `src` and `lib` copies; the probe used `subscribe`, not `stream`).
- Mutation run recorded: deleting row `EVT-core-1` from a copy exits 1 and prints `missing packages/core/test/AccountErasure.test.ts:470` for M1 and M2, plus the site-count mismatch.

## Findings for Phase 9

- **47, 58 and 59 are settled by method, not equated.** 58 reproduces exactly as M3 (58 non-comment lines in 23 files) but is 59 sites minus 9 sites without a `startImmediately` line plus 8 non-event lines. 59 (FEATURES, 22 files) does not reproduce (64 lines with comments, 23 files). 47 is not reproducible as a site count; the SUMMARY.md line 170 hypothesis (59 - 11 - 1) gives 48 today because `AuthEvents.test.ts` has 9 M3 lines, not 11.
- Nine sites have no `startImmediately` line (pulled inline or yielded once). `Password.test.ts:253` forks the stream with a single `Effect.yieldNow` and no `startImmediately`, so the recorder must register before the first publish by construction. `Sessions.test.ts` has two separate `collecting` helpers (eleven callers and one caller), each one site row.
- `features/step-definitions/shared/EventCapture.ts` has four callers (AdminWorld, PasswordWorld, DomainWorld, OrganizationWorld); its `stream` plus `startImmediately` timing is load-bearing for AdminWorld's un-polled Ref reads (recorded in its own header comment), so the recorder keeps that registration timing.
- Exempt: the 13 `core/test` bus rows (9 oracle rows in `AuthEvents.test.ts`, 2 type-level rows that never subscribe at runtime, 2 unit-of-work rows), 3 `features/` bus-behaviour rows (BEH-EA-102 raw stream, stalled subscriber) and the plugin-template row (it teaches the typed-subscriber idiom).

## Task Commits

1. Task 1 (tracer): cross-check script, table skeleton, features/ rows: `19dfedd6`
2. Task 2: core/test probe against the baseline and the core/test rows: `9d97b848`
3. Task 3: remaining packages and examples, exclusions, 47/58/59 reconciliation, mutation check: `791fdacf`

## Deviations from Plan

None - plan executed exactly as written.

Notes (not deviations): the acceptance line `git diff --quiet 28324954 -- packages` exits 1 at this HEAD because plan 08-02 added `packages/organization/test/OrganizationLiveGate.sql.test.ts`, the one path the phase allowlist permits under `packages/`; `git diff --name-only 28324954 -- packages` prints exactly that file, no `src` path, and `git status --short -- packages` prints nothing.

## Issues Encountered

None.

## Known Stubs

None. The only placeholders (`(filled in Task 2)` and similar) were replaced in their tasks.

## Threat Flags

None: documentation and a read-only shell script; the probe files were never staged and are gone (`find packages/test/lib -name 'zzProbe*'` prints nothing).

## Next Phase Readiness

Phase 9 can adopt "every site marked adopt" (42 rows) and guard the 17 exempt rows. Plan 08-07's path allowlist is unaffected: this plan changed only `.planning/` files.

## Self-Check: PASSED

- `08-CAPTURE-SITES.md` and `08-capture-sites-check.sh` exist; `bash 08-capture-sites-check.sh` exits 0 with `M1=64 M2=60 M3=58 sites=59 missing=0`.
- Commits `19dfedd6`, `9d97b848`, `791fdacf` are on `main`; `git rev-list --count ff8be2e8..HEAD` was 3 before this SUMMARY.
- `git status --short -- packages` prints nothing; both probe files and `packages/test/lib/zzProbe.*` are gone.

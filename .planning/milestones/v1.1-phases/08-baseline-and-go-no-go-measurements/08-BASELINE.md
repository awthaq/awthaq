# Phase 8 Gate Baseline

**HEAD at capture:** `dc0dfc4d3a4036ecfcd8c6061ed0c1f2000b11c2` (branch `main`; phase base commit `28324954`, only `.planning/` changed since)
**Captured:** 2026-12-01. Precondition before the first gate: `git diff --quiet 28324954 -- packages spec features examples docs .changeset knip.json scripts` exit code 0; `git status --short -- packages spec features examples docs .changeset knip.json scripts` printed exactly `?? examples/prototype-devtools/` (untracked before this phase, so invisible to the diff). The same two commands are re-run after the last gate (see the Postgres section).
**Toolchain:** node v26.13.0, pnpm 11.20.0, `npx tsc -v` = `Version 7.0.2+effect-tsgo.0.67.4`
**Method:** each gate run on its own from the repo root in the order below; SQLite leg with `env -u AWTHAQ_POSTGRES_URL`, Postgres leg with `AWTHAQ_POSTGRES_URL=postgres://postgres:pw@localhost:55434/awthaq` prefixed on the command; exit code taken from the command, wall time measured with `date +%s` around the command (whole seconds); output of every gate saved outside the repo (`$TMPDIR/awthaq-p8/`). `tsc -b` ran first because `test:bdd` and `package:smoke` read the built `lib/` (its short wall time is an up-to-date incremental build). Wall times are not a signal (machine load varies).

## Environment

- Container `awthaq-p8-pg`, image Debian `postgres:16`, created for this phase with `docker run -d --name awthaq-p8-pg --shm-size=1g -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=awthaq -p 55434:5432 postgres:16`.
- Version line: `PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1) on aarch64-unknown-linux-gnu, compiled by gcc (Debian 14.2.0-19) 14.2.0, 64-bit`; `pg_isready`: `/var/run/postgresql:5432 - accepting connections`.
- `SELECT datname, datcollate FROM pg_database ORDER BY datname`: `awthaq|en_US.utf8`, `postgres|en_US.utf8`, `template0|en_US.utf8`, `template1|en_US.utf8` (`SHOW lc_collate` errors on PG16 and is not used).
- Port 55434, `--shm-size=1g`. URL: `postgres://postgres:pw@localhost:55434/awthaq` (a throwaway local credential), passed explicitly on each Postgres command; `docker port awthaq-p8-pg 5432` printed `0.0.0.0:55434` before each Postgres command.
- Port note: 55432 and 55433 are held on this machine by unrelated `dawa-dev-postgres-1` and `dawa-testdb-postgres-1` containers (Postgres 18.6); they are never an `AWTHAQ_POSTGRES_URL` target and are never stopped or removed. The older `awthaq-p3-pg` container no longer exists.
- run locally on the CI image (Debian postgres:16), CI confirmation open (no git remote)

## Corrections to CONTEXT

Research and the capture machine win over the CONTEXT facts:

1. `waitForAdvisoryWaiter` is file-local, not exported by `@awthaq/test`.
2. `pnpm knip` now prints only `Unused files (165)` under the untracked `.reports/`, `.claude/` and `.codex/` directories and no `Unlisted dependencies` section (the CONTEXT "three unlisted deps" line is stale).
3. `examples/prototype-devtools/` is untracked.
4. Container `awthaq-p3-pg` no longer exists.
5. Ports 55432 and 55433 are held by unrelated `dawa-*` Postgres 18.6 containers, so this phase's container uses port 55434.

## Gate results

| Gate | Command | Exit | Summary line printed | Wall time |
|------|---------|------|----------------------|-----------|
| tsc -b | `env -u AWTHAQ_POSTGRES_URL npx tsc -b tsconfig.json` | 0 | 0 `error TS`; 1 `warning TS377000` in `features/step-definitions/shared/EventCapture.types.ts(30,6)` ("@effect-diagnostics directive has no effect"), printed twice | 4 s |

| tests typecheck | `npx tsc -p tsconfig.test.json` | 0 | 0 `error TS`; 2 pre-existing `warning TS377149` in `features/step-definitions/TestingHarnessSteps.ts` (lines 851, 853: `AnonymousPrincipal`, `PrincipalRef` object literals) | 31 s |
| circular | `pnpm circular` | 0 | `$ node scripts/circular.mjs` (no findings) | 14 s |
| error tags | `pnpm check:error-tags` | 0 | `error-tags: 164 internal and 137 wire error tags, none shared` | 2 s |
| transactions | `pnpm check:transactions` | 0 | `check-transactions: no bare sql.withTransaction in packages/*/src` | 1 s |
| contract tests | `pnpm check:contract-tests` | 0 | `contract-tests: all 21 plugin classes run the contract suite; @awthaq/test stays dev-only` | 2 s |
| lint | `pnpm lint` | 0 | oxlint prints no summary line: 151 warning lines, no errors, none under `packages/`: 87 under untracked `.claude/`, 53 under untracked `.codex/`, 4 under untracked `.reports/`, 7 in `features/step-definitions/RequestContextSteps.ts` (`require-yield`) | 2 s |
| format | `pnpm format:check` | **1 (pre-existing, from untracked `.codex/`)** | `Format issues found in above 26 files` (all 26 are `.codex/hooks/*` and `.codex/hooks/package.json`, untracked; none under `packages/`, `spec/`, `features/`, `examples/`, `docs/`, `scripts/`); `Finished in 67ms on 1306 files` | 1 s |
| readmes | `pnpm check:readmes` | 0 | `readme-status: every package README matches its package's shipped state` | 2 s |
| workspace | `pnpm workspace:check` | 0 | `sync-workspace: 29 packages and 3 examples match every roster` | 1 s |
| bdd | `pnpm test:bdd` | 0 | Test Files 40 passed (40); Tests 1581 passed, 44 skipped (1625) | 18 s |
| unit | `pnpm test` | 0 | Test Files 429 passed, 8 skipped (437); Tests 6753 passed, 1 expected fail, 25 skipped (6779) | 114 s |
| coverage | `pnpm coverage` | 0 | Statements 91.80, Branches 85.31, Functions 87.12, Lines 92.32 (floors 89 / 83 / 84 / 90); same 429 + 8 skipped files, 6753 passed / 1 expected fail / 25 skipped tests | 151 s |
| spec | `pnpm spec:verify:strict` | 0 | `PASS: 32   FAIL: 0   SKIP: 0 (strict: skips count as failures)` | 66 s |
| knip | `pnpm knip` | **1 (pre-existing)** | `Unused files (165)` (101 under `.reports/`, 39 under `.claude/`, 25 under `.codex/`, all untracked); no `Unlisted dependencies` section | 80 s |
| package smoke | `pnpm package:smoke` | 0 | `package:smoke: PASS <pkg>` for each of 30 packages (30 PASS, 0 other) | 57 s |

Coverage floors (`vitest.config.ts` global thresholds): statements 89, branches 83, functions 84, lines 90 (89 / 83 / 84 / 90). Measured 91.80 / 85.31 / 87.12 / 92.32, margins 2.80 / 2.31 / 3.12 / 2.32. The per-package floors (`packages/core/src/**`, `packages/password/src/**`, ...) passed as part of the same exit 0.

The `unit` and `coverage` runs execute the same 429 files and 6753 tests; the 8 skipped files and 25 skipped tests are the Postgres-only suites that skip without `AWTHAQ_POSTGRES_URL`. SQLite versus the v1.0 Phase 6 capture (423 + 6 skipped files, 6699 passed, 1 expected fail, 23 skipped; bdd 39 files, 1580 passed): v1.0 Phase 7 added files and tests since, so counts differ by design; the phase-close rule below compares against this capture, not that one.

Two findings of this capture (both pre-existing and caused by untracked tool directories, not by the tree under test):

1. `pnpm format:check` exits 1 because oxfmt scans the untracked `.codex/hooks/` directory (26 files). The v1.0 capture predates `.codex/`. This is recorded, not fixed, and the phase-close rule accepts exactly this failure.
2. `pnpm knip` is dirty for the untracked `.reports/`, `.claude/`, `.codex/` rows only; see the next section.

Research A7: `examples/prototype-devtools/` enters no gate. `grep -c prototype-devtools` over the saved lint, format, workspace and package smoke logs prints 0, 0, 0, 0.

## knip (raw)

Full `pnpm knip` output (trailing whitespace trimmed), exit code 1: 165 `Unused files` rows, all under untracked tool directories (101 under `.reports/`, 39 under `.claude/`, 25 under `.codex/`; summarized as one line per directory, as 06-BASELINE.md did), no `Unlisted dependencies` section:

```text
$ knip
Unused files (165)
.reports/... (101 rows, all under .reports/)
.claude/... (39 rows, all under .claude/)
.codex/... (25 rows, all under .codex/)
[ELIFECYCLE] Command failed with exit code 1.
```

Filtered form, `pnpm knip 2>&1 | grep -v '^\.claude/' | grep -v '^\.reports/' | grep -v '^\.codex/'`:

```text
$ knip
Unused files (165)
[ELIFECYCLE] Command failed with exit code 1.
```

No unused exports, no unused dependencies, nothing under `packages/`, `spec/`, `features/`, `examples/` or `scripts/`. The CONTEXT "three unlisted deps" line is stale: `knip.json` carries an `ignoreIssues` entry for `packages/sql/test/fixtures/readme-quickstart.ts` (commit `2f16075c`). The knip baseline is recorded, never fixed by adding `@awthaq/core` to `@awthaq/sql` (that is a dependency cycle).

## Known intermittents

None fired in the SQLite leg: every gate ran once and passed first time (the two known intermittents are `packages/passkey/test/Contract.test.ts` "consume [atomic]: false for any other value, a tampered one included" and `packages/organization/test/TenantMiddleware.test.ts` suspended-organization case). Rule for later plans: a command whose only failures are one of these two cases is re-run at most twice and every run is recorded; any other failure is a real regression.

## Postgres

Tracer: the first Postgres-only file, to prove the URL reaches the container and that Postgres-only files run rather than skip.

| Run | Command | Exit | Summary line printed | Failing tests | Wall time |
|-----|---------|------|----------------------|---------------|-----------|
| tracer | `AWTHAQ_POSTGRES_URL=postgres://postgres:pw@localhost:55434/awthaq npx vitest run packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts` | 0 | Test Files 1 passed (1); Tests 3 passed (3) (0 skipped) | none | 16 s |
| `pnpm test:pg`, vitest leg | `AWTHAQ_POSTGRES_URL=postgres://postgres:pw@localhost:55434/awthaq pnpm test:pg` (runs `pnpm exec vitest run --testTimeout=60000`, then `pnpm test:bdd`) | 0 | Test Files 437 passed (437); Tests 6798 passed, 1 expected fail, 1 skipped (6800) | none | 137 s (both legs together) |
| `pnpm test:pg`, bdd leg | (second command of the same run) | 0 | Test Files 40 passed (40); Tests 1581 passed, 44 skipped (1625) | none | (in the 137 s above) |

The unit leg on Postgres is 437 files (the 8 Postgres-only files stop skipping) and 6798 passed against 6753 on SQLite, with 1 skipped instead of 25. This is `pnpm test:pg` on Debian `postgres:16`, `AWTHAQ_POSTGRES_URL` passed explicitly, container created with `--shm-size=1g`. Verbatim failing-test list: empty. Crash symptoms: 0 matches for `server closed|segfault|terminated unexpectedly|shared memory` in `$OUT/test-pg.log`. No intermittent fired; the run was made once.

run locally on the CI image (Debian postgres:16), CI confirmation open (no git remote)

Re-run after the last gate: `git diff --quiet 28324954 -- packages spec features examples docs .changeset knip.json scripts` exit code 0; `git status --short -- packages spec features examples docs .changeset knip.json scripts` printed exactly `?? examples/prototype-devtools/`. The precondition held before the first gate and after the last.

## test-pg.sh default decision

Decided: `scripts/test-pg.sh` starts Debian `postgres:16` (the CI service image in `.github/workflows/check.yml`) instead of `postgres:16-alpine`, and passes `--shm-size=1g` to `docker run`. Reasons: CI parity; the glibc `en_US.utf8` collation is visible locally (BASE-06; the alpine image uses musl); and `--shm-size=1g` is the container every recorded Phase 8 Postgres run used (v1.0 saw timeouts on the default 64 MB `/dev/shm`, research A6, not re-measured here). Implemented in plan 08-07 as its own commit after this capture; the script keeps naming no test file (`pnpm check:contract-tests`). Machine note: port 55432, the script default, is held here by an unrelated container, so a local `pnpm test:pg` without a URL needs `AWTHAQ_TEST_PG_PORT`; the default port is not changed.

## Expected additions

What the phase's two new test files add; anything else that moves is a finding. If both measurements are red as the pre-phase spikes predict:

- `pnpm test` and `pnpm coverage` without a URL: Test Files skipped +1 (`packages/organization/test/OrganizationLiveGate.sql.test.ts`), passed files unchanged; Tests passed +2, expected fail +1, skipped +2 (the race file's two cases skip; `packages/web/test/Session.test.ts` gains one held outage case and two passing pins).
- The vitest leg of `pnpm test:pg`: Test Files passed +1; Tests passed +2, expected fail +3.
- `pnpm format:check`: matched files +1.
- `pnpm test:bdd`, `pnpm knip`, `pnpm circular`, `pnpm spec:verify:strict`, error tags, contract tests, readmes, transactions, workspace, package smoke: unchanged.

A green measurement keeps that case as a plain passing test, moving one count from expected fail to passed; record it beside the outcome.

## Phase-close comparison rule

The comparison is made on a tree where `git diff --stat 28324954 HEAD -- knip.json` is empty.

1. Every gate exits as here: all 0 except `pnpm knip` (exit 1, the untracked-directory rows only) and `pnpm format:check` (exit 1, the 26 untracked `.codex/hooks/` rows only, none outside `.codex/`).
2. Test Files counts and the expected-fail count equal this capture plus the expected additions; any other difference in passed or skipped tests is recorded with the files that account for it; coverage stays at or above 89 / 83 / 84 / 90 and no axis falls more than 0.02 below this capture (91.80 / 85.31 / 87.12 / 92.32).
3. `pnpm check:error-tags` and `pnpm check:contract-tests` print the same numbers as here (164 / 137, 21 plugin classes), `pnpm check:readmes`, `pnpm circular`, `pnpm check:transactions` exit 0, both tsc runs print 0 `error TS` with the same warnings.
4. knip's filtered output gains nothing (no row outside `.reports/`, `.claude/`, `.codex/`) and `git diff --stat 28324954 HEAD -- knip.json` is empty.
5. `pnpm spec:verify:strict` keeps FAIL 0, SKIP 0 and PASS at or above 32.
6. The Postgres failing list does not grow (empty here); the two known intermittents each allow up to two recorded re-runs.
7. No production or dependency change: `git diff --name-only 28324954 HEAD -- 'packages/*/src' 'packages/*/package.json' features/package.json 'examples/*/package.json' pnpm-lock.yaml` prints nothing.

### Path allowlist

Every line of `git diff --name-only 28324954 HEAD` matches the extended regex:

```text
^(\.planning/|packages/organization/test/OrganizationLiveGate\.sql\.test\.ts$|packages/web/test/Session\.test\.ts$|scripts/test-pg\.sh$)
```

## Phase close

**HEAD at the gate runs:** `ac07af3c7b6d706dd194211ac4e1f0b2712a7248` (branch `main`; the `scripts/test-pg.sh` switch commit, itself after every baseline capture commit). **Closed:** 2026-12-01. **Method:** the 16 SQLite-leg gates re-run exactly as in the capture (same commands, same order, `env -u AWTHAQ_POSTGRES_URL`, `npx tsc -b tsconfig.json` first, `date +%s` wall times, logs in `$TMPDIR/awthaq-p8/close-<gate>.log`). Every gate ran once and passed first time: no intermittent fired, no re-run. `git diff --quiet 28324954 HEAD -- knip.json` exit code 0 (the comparison tree is valid). The BASE-02 and BASE-03 outcomes behind the expected additions are in `08-GO-NO-GO.md` (both red).

Expected additions, adjusted to the recorded outcomes (both red, so both held cases are `expected fail`, none became `passed`): SQLite `pnpm test`/`pnpm coverage`: Test Files skipped +1, passed +0; Tests passed +2 (the two BASE-03 pins), expected fail +1 (the BASE-03 outage case), skipped +2 (the race file's two cases); `pnpm format:check` matched files +1.

### Gate comparison (SQLite leg)

| Gate | Baseline summary | Close summary | Verdict |
|------|------------------|---------------|---------|
| tsc -b | exit 0; 0 `error TS`; 1 `warning TS377000` (`EventCapture.types.ts(30,6)`) | exit 0; 0 `error TS`; the same single `TS377000` warning (1 s, up-to-date incremental build) | matches |
| tests typecheck | exit 0; 0 `error TS`; 2 `TS377149` in `TestingHarnessSteps.ts` (851, 853) | exit 0; 0 `error TS`; the same 2 `TS377149` warnings, same lines (12 s) | matches |
| circular | exit 0, no findings | exit 0, no findings (10 s) | matches |
| error tags | exit 0; 164 internal and 137 wire, none shared | exit 0; `error-tags: 164 internal and 137 wire error tags, none shared` | matches |
| transactions | exit 0; no bare `sql.withTransaction` | exit 0; same line | matches |
| contract tests | exit 0; all 21 plugin classes | exit 0; `contract-tests: all 21 plugin classes run the contract suite; @awthaq/test stays dev-only` (also after the script switch, which still names no test file) | matches |
| lint | exit 0; 151 warning lines, none under `packages/` (87 `.claude/`, 53 `.codex/`, 4 `.reports/`, 7 `RequestContextSteps.ts` `require-yield`) | exit 0; 151 warning lines, the same split 87 / 53 / 4 / 7 | matches |
| format | exit 1 (pre-existing); 26 untracked `.codex/` files; `Finished ... on 1306 files` | exit 1; `Format issues found in above 26 files`, every row under `.codex/` (0 rows elsewhere); `Finished in 92ms on 1307 files` (1306 + 1: `OrganizationLiveGate.sql.test.ts`) | matches (exit 1 accepted, rule 1) |
| readmes | exit 0 | exit 0; `readme-status: every package README matches its package's shipped state` | matches |
| workspace | exit 0; 29 packages and 3 examples | exit 0; `sync-workspace: 29 packages and 3 examples match every roster` | matches |
| bdd | exit 0; Test Files 40 passed; Tests 1581 passed, 44 skipped (1625) | exit 0; Test Files 40 passed (40); Tests 1581 passed, 44 skipped (1625) | matches |
| unit | exit 0; Test Files 429 passed, 8 skipped (437); Tests 6753 passed, 1 expected fail, 25 skipped (6779) | exit 0; Test Files 429 passed, 9 skipped (438); Tests 6755 passed, 2 expected fail, 27 skipped (6784) | matches baseline plus the expected additions: skipped files +1 (`OrganizationLiveGate.sql.test.ts`), passed +2, expected fail +1 (`it.fails` in `Session.test.ts`), skipped +2 (the race file's two cases); no other difference |
| coverage | exit 0; 91.80 / 85.31 / 87.12 / 92.32 (floors 89 / 83 / 84 / 90) | exit 0; Statements 91.8, Branches 85.31, Functions 87.12, Lines 92.32; same 429 + 9 skipped files and 6755 / 2 expected fail / 27 skipped as `unit` | matches (all four axes equal to the baseline, margins unchanged) |
| spec | exit 0; PASS 32, FAIL 0, SKIP 0 | exit 0; `PASS: 32   FAIL: 0   SKIP: 0 (strict: skips count as failures)` | matches |
| knip | exit 1 (pre-existing); `Unused files (165)` under untracked dirs only | exit 1; `Unused files (165)`: 101 `.reports/`, 39 `.claude/`, 25 `.codex/`; filtered form (`grep -v` the three directories) is exactly `$ knip`, `Unused files (165)`, `[ELIFECYCLE] Command failed with exit code 1.`, identical to the baseline; no `Unlisted dependencies` section; `git diff --quiet 28324954 HEAD -- knip.json` exit 0 | matches (exit 1 accepted, rule 1) |
| package smoke | exit 0; 30 `package:smoke: PASS`, 0 other | exit 0; 30 `package:smoke: PASS`, 0 other | matches |

16 rows, 16 verdicts, no finding. Wall times (not a signal): tsc 1 s, tests typecheck 12 s, circular 10 s, error tags 1 s, transactions 1 s, contract tests 1 s, lint 3 s, format 1 s, readmes 1 s, workspace 1 s, bdd 25 s, unit 113 s, coverage 89 s, spec 66 s, knip 96 s, package smoke 56 s. `examples/prototype-devtools/` is still untracked and still enters no gate (`grep -c prototype-devtools` over the close lint, format, workspace and package smoke logs: 0, 0, 0, 0).

Working-tree check: `git status --short -- packages spec features examples docs .changeset knip.json scripts` prints exactly `?? examples/prototype-devtools/`. The capture-time precondition `git diff --quiet 28324954 -- packages spec features examples docs .changeset knip.json scripts` no longer exits 0 by design: the tracked diff in those paths is exactly the three allowlisted files below.

### Postgres leg at close

Running containers recorded before the task (`docker ps --format '{{.Names}}'`): `awthaq-p8-pg`, `dawa-dev-api-1`, `dawa-dev-minio-1`, `dawa-dev-postgres-1`, `dawa-dev-print-agent-1`, `dawa-testdb-postgres-1`. `docker inspect -f '{{.Config.Image}}' awthaq-p8-pg` printed `postgres:16`. The phase container was recreated empty by exact name only: `docker rm -f awthaq-p8-pg`, then `docker run -d --name awthaq-p8-pg --shm-size=1g -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=awthaq -p 55434:5432 postgres:16`; `pg_isready` accepting connections; `docker port awthaq-p8-pg 5432` printed `0.0.0.0:55434`; `PostgreSQL 16.16 (Debian 16.16-1.pgdg13+1) on aarch64-unknown-linux-gnu`; every database `en_US.utf8`.

| Run | Command | Exit | Test Files | Tests | Failing tests | Verdict |
|-----|---------|------|------------|-------|---------------|---------|
| `pnpm test:pg`, vitest leg | `AWTHAQ_POSTGRES_URL=postgres://postgres:pw@localhost:55434/awthaq pnpm test:pg` | 0 | 438 passed (438) | 6800 passed, 4 expected fail, 1 skipped (6805) | none | matches baseline plus the expected additions (baseline 437 files, 6798 passed, 1 expected fail, 1 skipped): files +1, passed +2, expected fail +3 (the two `OrganizationLiveGate` cases and the BASE-03 outage case, now running instead of skipping), skipped +0 |
| `pnpm test:pg`, bdd leg | (second command of the same run) | 0 | 40 passed (40) | 1581 passed, 44 skipped (1625) | none | matches (unchanged) |

Wall time 158 s for both legs together (baseline 137 s; not a signal). The failing list is empty, so it did not grow (rule 6). Crash symptoms: 0 matches for `server closed|segfault|terminated unexpectedly|shared memory` in `$TMPDIR/awthaq-p8/close-test-pg.log`. No intermittent fired; the run was made once.

run locally on the CI image (Debian postgres:16), CI confirmation open (no git remote)

### scripts/test-pg.sh switch, end to end

Commit `ac07af3c` changes only `scripts/test-pg.sh`: image `postgres:16-alpine` to `postgres:16`, `--shm-size=1g` added to `docker run`, header comment extended; the default port stays 55432 and the script names no test file. Proof run with no URL, because 55432 is held here by an unrelated container: `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/organization/test/OrganizationLiveGate.sql.test.ts` started its own Debian `postgres:16` container, ran only that file (`Test Files 1 passed (1)`, `Tests 2 expected fail (2)`, exit 0) and its `trap` removed the container: `docker ps -a --filter name=awthaq-test-pg- --format '{{.Names}}'` prints nothing. `pnpm check:contract-tests` exits 0 afterwards. `grep -c 'postgres:16-alpine' scripts/test-pg.sh` prints 0.

### No production change, path allowlist (rule 7)

```text
$ git diff --name-only 28324954 HEAD -- 'packages/*/src' 'packages/*/package.json' features/package.json 'examples/*/package.json' pnpm-lock.yaml
(no output)

$ git diff --name-only 28324954 HEAD | grep -vE '^(\.planning/|packages/organization/test/OrganizationLiveGate\.sql\.test\.ts$|packages/web/test/Session\.test\.ts$|scripts/test-pg\.sh$)'
(no output)

$ git diff --name-only 28324954 HEAD | grep -v '^\.planning/'
packages/organization/test/OrganizationLiveGate.sql.test.ts
packages/web/test/Session.test.ts
scripts/test-pg.sh
```

The phase diff outside `.planning/` is exactly the race test, the BASE-03 describe in `Session.test.ts` and the script. (The final close commit adds only this file under `.planning/`, which the allowlist covers.)

### Requirement status

- BASE-01: this document, captured on the untouched tree and compared above (16 SQLite gates, `pnpm test:pg`, knip filtered form, expected additions).
- BASE-02: `packages/organization/test/OrganizationLiveGate.sql.test.ts` and `08-GO-NO-GO.md` (`### BASE-02 outcome`): **red on both cases** (an orphan member row and an orphan team row for a deleted organization). Starts LIVE-01/03 for every child kind LIVE-01 lists; Phase 11 keeps its main scope and does not shrink to LIVE-02. The two cases are held with `it.effect.fails` until LIVE-03 flips them.
- BASE-03: `packages/web/test/Session.test.ts` (BASE-03 describe, three tests) and `08-GO-NO-GO.md` (`### BASE-03 outcome`): **red**: `getSession` resolves `undefined` under a `Users` outage with the default resolver (`Session.ts:110`). RES-01 lands in Phase 14; the held `it.fails` case is its acceptance test and the companion pin stays green.
- BASE-04: `08-ORDER-CENSUS.md` with `08-order-census-check.sh`.
- BASE-05: `08-CAPTURE-SITES.md` with `08-capture-sites-check.sh`.
- BASE-06: `08-COLLATION.md` with `08-collation-probe.sql` and `08-collation-probe.sh` (measured on Debian `postgres:16`).
- BASE-07: `08-ADR-EA-041-DRAFT.md` with `08-lock-sites-check.sh`.

The close outcomes are recorded in `08-GO-NO-GO.md`.

### Cleanup and later phases

`docker rm -f awthaq-p8-pg` (exact name; no prune, no filter-based removal). `docker ps -a --filter name=awthaq-p8-pg --format '{{.Names}}'` then printed nothing, and `docker ps -a --filter name=awthaq-test-pg- --format '{{.Names}}'` printed nothing. Every other container of the recorded list is still running: `dawa-dev-api-1`, `dawa-dev-minio-1`, `dawa-dev-postgres-1`, `dawa-dev-print-agent-1`, `dawa-testdb-postgres-1`; none was touched.

Later phases recreate the environment either way: `pnpm test:pg` now starts Debian `postgres:16` with `--shm-size=1g` on its own (on this machine pass `AWTHAQ_TEST_PG_PORT=<free port>`, for example 55435, because 55432 is held by `dawa-dev-postgres-1`; the container name is `awthaq-test-pg-<pid>` and the script removes it on exit), or recreate the phase container with the recorded command `docker run -d --name awthaq-p8-pg --shm-size=1g -e POSTGRES_PASSWORD=pw -e POSTGRES_DB=awthaq -p 55434:5432 postgres:16` and pass `AWTHAQ_POSTGRES_URL=postgres://postgres:pw@localhost:55434/awthaq`.

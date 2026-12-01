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

<!-- gsd:write-continue -->

## Postgres

Tracer: the first Postgres-only file, to prove the URL reaches the container and that Postgres-only files run rather than skip.

| Run | Command | Exit | Summary line printed | Failing tests | Wall time |
|-----|---------|------|----------------------|---------------|-----------|
| tracer | `AWTHAQ_POSTGRES_URL=postgres://postgres:pw@localhost:55434/awthaq npx vitest run packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts` | 0 | Test Files 1 passed (1); Tests 3 passed (3) (0 skipped) | none | 16 s |

# Phase 13 Gate Baseline

**HEAD at capture:** `1aebd9868a79d4bca59b256b5cf435da890421e4` (branch `gsd/phase-13`, stacked on the unmerged `gsd/phase-12`; phase source base `29778433`, only `.planning/` changed since)
**Captured:** 2026-12-03 (00:29Z start), before any change by this phase. Precondition: `git diff --quiet 29778433 -- packages examples features spec docs .changeset` exit code 0; `git status --short -- packages spec features examples docs .changeset knip.json scripts` printed exactly `?? examples/prototype-devtools/` (untracked before this phase); `docker info` exit 0 and port 55435 free.
**Toolchain:** node v26.13.0, pnpm 11.20.0, `npx tsc -v` = `Version 7.0.2+effect-tsgo.0.67.4`
**Method:** each gate run on its own from the repo root, in the order below, one after the other; SQLite gates with `AWTHAQ_POSTGRES_URL` unset (`env -u AWTHAQ_POSTGRES_URL`), the Postgres run as `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` (no file: vitest leg, then BDD leg; the script starts and removes its own Debian `postgres:16`). Exit code taken from the command; output of every gate saved outside the repo. `docker ps -a | grep -c awthaq-test-pg` printed 0 afterwards; the `dawa-*` containers were not touched.

## Gate results

| Gate | Command | Exit | Summary line printed |
|------|---------|------|----------------------|
| tsc -b | `npx tsc -b tsconfig.json` | 0 | no output (0 `error TS`) |
| tests typecheck | `npx tsc -p tsconfig.test.json` | 0 | 0 `error TS`; 2 pre-existing `warning TS377149` in `features/step-definitions/TestingHarnessSteps.ts` (lines 851, 853: `AnonymousPrincipal`, `PrincipalRef` object literals) |
| unit | `env -u AWTHAQ_POSTGRES_URL pnpm test` | 0 | `Test Files  439 passed \| 11 skipped (450)`; `Tests  6918 passed \| 2 expected fail \| 54 skipped (6974)` |
| BDD | `env -u AWTHAQ_POSTGRES_URL pnpm test:bdd` | 0 | `Test Files  41 passed (41)`; `Tests  1587 passed \| 45 skipped (1632)` |
| circular | `pnpm circular` | 0 | `$ node scripts/circular.mjs` (no findings) |
| error tags | `pnpm check:error-tags` | 0 | `error-tags: 165 internal and 137 wire error tags, none shared` |
| contract tests | `pnpm check:contract-tests` | 0 | `contract-tests: all 21 plugin classes run the contract suite; @awthaq/test stays dev-only` |
| transactions | `pnpm check:transactions` | 0 | `check-transactions: no bare sql.withTransaction in packages/*/src` |
| readmes | `pnpm check:readmes` | 0 | `readme-status: every package README matches its package's shipped state` |
| spec | `pnpm spec:verify:strict` | 0 | `PASS: 32   FAIL: 0   SKIP: 0 (strict: skips count as failures)` |
| knip | `pnpm knip` | 1 | `Unused files (165)` is the only heading; every row is under the untracked `.claude/` (39), `.codex/` (25) and `.reports/` (101) directories; `pnpm knip 2>&1 \| grep -E '^(packages\|features\|spec\|examples\|scripts)/'` prints nothing |
| lint | `pnpm lint` | 1 | 2 errors and 7 warnings in tracked code, plus 144 warnings under the untracked `.claude/` hooks (see below) |
| Postgres, vitest leg | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` | 0 | `Test Files  450 passed (450)`; `Tests  6992 passed \| 2 expected fail \| 1 skipped (6995)` |
| Postgres, BDD leg | (same command, second half) | 0 | `Test Files  41 passed (41)`; `Tests  1588 passed \| 44 skipped (1632)` |

The two expected fails are `packages/test/test/PluginMigrations.test.ts` and `packages/web/test/Session.test.ts` (one each; re-run alone: `Tests  15 passed | 2 expected fail (17)`).

**Lint findings in tracked code (the baseline to compare against, not exit 0):**

| File:line | Severity | Rule |
|-----------|----------|------|
| `packages/saml/src/Saml.ts:401:29` | error | `typescript(consistent-type-assertions)` |
| `packages/organization/src/OrganizationMigrations.ts:564:29` | error | `typescript(consistent-type-assertions)` |
| `features/step-definitions/RequestContextSteps.ts:92:5` | warning | `eslint(require-yield)` |
| `features/step-definitions/RequestContextSteps.ts:102:5` | warning | `eslint(require-yield)` |
| `features/step-definitions/RequestContextSteps.ts:125:60` | warning | `eslint(require-yield)` |
| `features/step-definitions/RequestContextSteps.ts:165:5` | warning | `eslint(require-yield)` |
| `features/step-definitions/RequestContextSteps.ts:176:60` | warning | `eslint(require-yield)` |
| `features/step-definitions/RequestContextSteps.ts:180:64` | warning | `eslint(require-yield)` |
| `features/step-definitions/RequestContextSteps.ts:184:44` | warning | `eslint(require-yield)` |

The other 144 `pnpm lint` warnings are `eslint(no-unused-vars)` catch-parameter warnings in the untracked tool directory `.claude/hooks/`.

## Comparison with 13-VALIDATION.md "Phase 12 close figures"

| Figure | Phase 12 close | Measured now | Explained |
|--------|----------------|--------------|-----------|
| unit | 6918 passed, 2 expected fail, 54 skipped | 6918 passed, 2 expected fail, 54 skipped | equal |
| BDD | 1587 passed, 45 skipped | 1587 passed, 45 skipped | equal |
| full Postgres, vitest leg | 6992 passed, 2 expected fail, 1 skipped | 6992 passed, 2 expected fail, 1 skipped | equal |
| full Postgres, BDD leg | 1588 passed, 44 skipped | 1588 passed, 44 skipped | equal |
| `check:error-tags` | 165 / 137 | 165 / 137 | equal |
| `check:contract-tests` | 21 plugin classes | 21 plugin classes | equal |
| spec | 32 PASS | 32 PASS, 0 FAIL, 0 SKIP | equal |
| knip | only the untracked-directory rows | `Unused files (165)`, none under tracked directories | equal to the Phase 12 baseline |
| lint | 2 errors, 7 warnings (planning-time reading) | the same 2 errors and 7 warnings | equal |

No difference is unexplained.

## Known intermittents seen

None. The `packages/test` StoreContract ("sql mode over :memory: SQLite...") timeout and the `packages/organization` `TenantMiddleware` ephemeral-port 404 did not occur in this capture.

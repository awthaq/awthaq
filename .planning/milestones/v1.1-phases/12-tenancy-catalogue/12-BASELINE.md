# Phase 12 Gate Baseline

**HEAD at capture:** `841a195a9cc1be3fe6b4a039d9417fa4b89a5d80` (branch `gsd/phase-12`, stacked on the unmerged `gsd/phase-11`; phase source base `343210da`, only `.planning/` changed since)
**Captured:** 2026-12-02, before any change by this phase. Precondition: `git diff --quiet 343210da -- packages/core/src packages/sql/src packages/test/src features/step-definitions` exit code 0; `git status --short -- packages spec features examples docs .changeset knip.json scripts` printed exactly `?? examples/prototype-devtools/` (untracked before this phase).
**Toolchain:** node v26.13.0, pnpm 11.20.0, `npx tsc -v` = `Version 7.0.2+effect-tsgo.0.67.4`
**Method:** each gate run on its own from the repo root, in the order below, one after the other; SQLite gates with `AWTHAQ_POSTGRES_URL` unset, the Postgres run as `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` (no file: vitest leg, then BDD leg; the script starts and removes its own Debian `postgres:16`). Exit code taken from the command; output of every gate saved outside the repo. No `awthaq-test-pg-*` container remained afterwards; the `dawa-*` containers were not touched.

## Gate results

| Gate | Command | Exit | Summary line printed |
|------|---------|------|----------------------|
| tsc -b | `npx tsc -b tsconfig.json` | 0 | no output (0 `error TS`) |
| tests typecheck | `npx tsc -p tsconfig.test.json` | 0 | 0 `error TS`; 2 pre-existing `warning TS377149` in `features/step-definitions/TestingHarnessSteps.ts` (lines 851, 853: `AnonymousPrincipal`, `PrincipalRef` object literals) |
| unit | `pnpm test` | 0 | `Test Files  437 passed \| 10 skipped (447)`; `Tests  6858 passed \| 2 expected fail \| 52 skipped (6912)` |
| BDD | `pnpm test:bdd` | 0 | `Test Files  40 passed (40)`; `Tests  1581 passed \| 44 skipped (1625)` |
| circular | `pnpm circular` | 0 | `$ node scripts/circular.mjs` (no findings) |
| error tags | `pnpm check:error-tags` | 0 | `error-tags: 165 internal and 137 wire error tags, none shared` |
| contract tests | `pnpm check:contract-tests` | 0 | `contract-tests: all 21 plugin classes run the contract suite; @awthaq/test stays dev-only` |
| transactions | `pnpm check:transactions` | 0 | `check-transactions: no bare sql.withTransaction in packages/*/src` |
| readmes | `pnpm check:readmes` | 0 | `readme-status: every package README matches its package's shipped state` |
| spec | `pnpm spec:verify:strict` | 0 | `PASS: 32   FAIL: 0   SKIP: 0 (strict: skips count as failures)` |
| knip | `pnpm knip` | 1 | `Unused files (165)` is the only heading; every row is under the untracked `.claude/` (39), `.codex/` (25) and `.reports/` (101) directories; `pnpm knip 2>&1 \| grep -E '^(packages\|features\|spec\|examples\|scripts)/'` prints nothing |
| Postgres, vitest leg | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` | 0 | `Test Files  447 passed (447)`; `Tests  6930 passed \| 2 expected fail \| 1 skipped (6933)` |
| Postgres, BDD leg | (same command, second half) | 0 | `Test Files  40 passed (40)`; `Tests  1581 passed \| 44 skipped (1625)` |

The two expected fails are `packages/test/test/PluginMigrations.test.ts` and `packages/web/test/Session.test.ts`.

## Comparison with 12-VALIDATION.md "Full suite command" baselines (Phase 11 close)

| Figure | Phase 11 close | Measured now | Explained |
|--------|----------------|--------------|-----------|
| unit | 6857 passed, 2 expected fail, 51-52 skipped | 6858 passed, 2 expected fail, 52 skipped | Within the recorded 51-52 skipped band; one more passed test is a count the Phase 11 SUMMARY could not rule out (its figure was taken at a different commit); no gate failed |
| BDD | 1581 passed, 44 skipped | 1581 passed, 44 skipped | equal |
| full Postgres | 6928-6930 passed, 2 expected fail, 1 skipped | 6930 passed, 2 expected fail, 1 skipped | equal to the top of the recorded band |
| `check:error-tags` | 165 / 137 | 165 / 137 | equal |
| `check:contract-tests` | 21 plugin classes | 21 plugin classes | equal |
| spec | 32 PASS | 32 PASS, 0 FAIL, 0 SKIP | equal |
| knip | only the 165 untracked-directory rows | `Unused files (165)`, none under tracked directories | equal |

No difference is unexplained.

## Known intermittents seen

None. The `packages/test` StoreContract ("sql mode over :memory: SQLite...") timeout and the `packages/organization` `TenantMiddleware` ephemeral-port 404 did not occur in this capture.

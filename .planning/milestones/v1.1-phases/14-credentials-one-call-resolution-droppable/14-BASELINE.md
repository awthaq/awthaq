# Phase 14 Gate Baseline

**HEAD at capture:** `e858392d430f5da19d6058706cf6ad5d3b0a1492` (branch `gsd/phase-14`, stacked on the unmerged `gsd/phase-13`; phase source base `48b284ba`, only `.planning/` changed since)
**Captured:** 2026-12-03 (05:48Z start, 05:54Z end), before any change by this phase. Precondition: `git diff --quiet 48b284ba HEAD -- packages examples features spec docs .changeset scripts` exit code 0; `git status --short -- packages spec features examples docs .changeset knip.json scripts` printed exactly `?? examples/prototype-devtools/` (untracked before this phase); `docker info` exit 0, port 55435 free, no `awthaq-test-pg-*` container.
**Toolchain:** node v26.13.0, pnpm 11.20.0, `npx tsc -v` = `Version 7.0.2+effect-tsgo.0.67.4`
**Method:** each gate run on its own from the repo root, in the order below, one after the other; SQLite gates with `AWTHAQ_POSTGRES_URL` unset (`env -u AWTHAQ_POSTGRES_URL`), the Postgres run as `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` (no file: vitest leg, then BDD leg; the script starts and removes its own Debian `postgres:16`). Exit code taken from the command; output of every gate saved outside the repo. `docker ps -a | grep -c awthaq-test-pg` printed 0 afterwards; the `dawa-*` containers were not touched.

## Gate results

| Gate | Command | Exit | Summary line printed |
|------|---------|------|----------------------|
| tsc -b | `npx tsc -b tsconfig.json` | 0 | no output (0 `error TS`) |
| tests typecheck | `npx tsc -p tsconfig.test.json` | 0 | 0 `error TS`; 2 pre-existing `warning TS377149` in `features/step-definitions/TestingHarnessSteps.ts` (lines 851, 853: `AnonymousPrincipal`, `PrincipalRef` object literals) |
| unit | `env -u AWTHAQ_POSTGRES_URL pnpm test` | 0 | `Test Files  440 passed \| 11 skipped (451)`; `Tests  7001 passed \| 2 expected fail \| 54 skipped (7057)` |
| BDD | `env -u AWTHAQ_POSTGRES_URL pnpm test:bdd` | 0 | `Test Files  41 passed (41)`; `Tests  1587 passed \| 45 skipped (1632)` |
| circular | `pnpm circular` | 0 | `$ node scripts/circular.mjs` (no findings) |
| error tags | `pnpm check:error-tags` | 0 | `error-tags: 165 internal and 137 wire error tags, none shared` |
| contract tests | `pnpm check:contract-tests` | 0 | `contract-tests: all 21 plugin classes run the contract suite; @awthaq/test stays dev-only` |
| transactions | `pnpm check:transactions` | 0 | `check-transactions: no bare sql.withTransaction in packages/*/src` |
| readmes | `pnpm check:readmes` | 0 | `readme-status: every package README matches its package's shipped state` |
| spec | `pnpm spec:verify:strict` | 0 | `PASS: 32   FAIL: 0   SKIP: 0 (strict: skips count as failures)` |
| knip | `pnpm knip` | 1 | `Unused files (165)` is the only heading; every row is under the untracked `.claude/`, `.codex/` and `.reports/` directories; `pnpm knip 2>&1 \| grep -E '^(packages\|features\|spec\|examples\|scripts)/'` prints nothing |
| lint | `pnpm lint` | 1 | 2 errors and 7 warnings in tracked code, plus 144 warnings under the untracked `.claude/` (87), `.codex/` (53) and `.reports/` (4) directories (see below) |
| oxlint, server and web src | `npx oxlint packages/server/src packages/web/src` | 0 | no finding |
| Postgres, vitest leg | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` | 0 | `Test Files  451 passed (451)`; `Tests  7074 passed \| 2 expected fail \| 2 skipped (7078)` |
| Postgres, BDD leg | (same command, second half) | 0 | `Test Files  41 passed (41)`; `Tests  1588 passed \| 44 skipped (1632)` |

The two expected fails are `packages/test/test/PluginMigrations.test.ts` and `packages/web/test/Session.test.ts` (one each; the held BASE-03 case `rejects with StoreUnavailable when every Users read fails while the session still resolves (default PrincipalResolverLive)` is the web one; re-run alone: `Tests  15 passed | 2 expected fail (17)`).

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

The other 144 `pnpm lint` warnings are in the untracked tool directories (`.claude/` 87 `no-unused-vars`, `.codex/` 53, `.reports/assets/dashboard.js` 4 `no-unused-expressions`); none is in tracked code.

## Comparison with 14-VALIDATION.md "Phase 13 close figures"

| Figure | Phase 13 close | Measured now | Explained |
|--------|----------------|--------------|-----------|
| unit | 7001 passed, 2 expected fail, 54 skipped | 7001 passed, 2 expected fail, 54 skipped | equal |
| BDD | 1587 passed, 45 skipped | 1587 passed, 45 skipped | equal |
| full Postgres, vitest leg | 7074 passed, 2 expected fail, 2 skipped | 7074 passed, 2 expected fail, 2 skipped | equal |
| full Postgres, BDD leg | 1588 passed, 44 skipped | 1588 passed, 44 skipped | equal |
| `check:error-tags` | 165 / 137 | 165 / 137 | equal |
| `check:contract-tests` | 21 plugin classes | 21 plugin classes | equal |
| spec | 32 PASS | 32 PASS, 0 FAIL, 0 SKIP | equal |
| knip | only `Unused files (165)` | `Unused files (165)`, none under tracked directories | equal |
| lint | 2 errors, 7 warnings in tracked code (planning-time reading) | the same 2 errors and 7 warnings | equal |

No difference is unexplained.

## Known intermittents seen

None. The `packages/test` StoreContract ("sql mode over :memory: SQLite...") timeout and the `packages/organization` `TenantMiddleware` ephemeral-port 404 did not occur in this capture.

## Expected movement

What each plan may change against the numbers above (unit and the Postgres vitest leg alike; the BDD run, error tags, contract classes, skipped counts and the spec PASS count stay as measured throughout, and the lint findings and the knip filter stay unchanged):

| Plan | Movement |
|------|----------|
| 14-01 | the BASE-03 case flips from expected fail to a plain `it`: passed +1, expected fail 2 to 1 |
| 14-02 | eight held RES-02 pins (`it.fails`) and two passing ones: passed +2, expected fail 1 to 9 |
| 14-03 | the eight pins flip: passed +8, expected fail 9 to 1 |
| 14-04 | the web one-read cases, R1 held: passed +1, expected fail 1 to 2 |
| 14-05 | R1 flips: passed +1, expected fail 2 to 1 |
| 14-06 | the engine one-read cases and the type-test file's runtime case: passed +12 (the exact number is recorded by 14-06) |
| 14-07 | the Path A guard: passed +1 |

The one expected fail that remains throughout is `packages/test/test/PluginMigrations.test.ts`. Cumulative unit figure at the phase close, if every plan moves as named: `7001 + 1 + 2 + 8 + 1 + 1 + 12 + 1 = 7027 passed | 1 expected fail | 54 skipped`; the Postgres vitest leg the same +26 over `7074`.

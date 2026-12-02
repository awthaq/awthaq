---
phase: "12"
slug: "tenancy-catalogue"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-02"
---

# Phase 12 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5 projects with `@effect/vitest`; `features/` adds `@effect-cucumber/vitest` (`features/vitest.config.ts`, `include: features/**/*.steps.test.ts`) |
| **Config file** | root `vitest.config.ts` (projects `packages/*`, `examples/*`), per-package `vitest.config.ts`, `features/vitest.config.ts` |
| **Quick run command** | `npx tsc -b tsconfig.json && env -u AWTHAQ_POSTGRES_URL pnpm exec vitest run packages/core/test/TenancyMatrixPins.test.ts packages/core/test/AuthTenancy.test.ts packages/sql/test/TenancyCatalogue.test.ts packages/sql/test/CoreTablePins.test.ts packages/sql/test/TenantScoped.test.ts packages/sql/test/CoreTables.test.ts packages/sql/test/SealedColumn.test.ts packages/test/test/TenantConformance.test.ts` (files that do not exist yet are created by Wave 0 or the catalogue plan) |
| **Features quick run** | `env -u AWTHAQ_POSTGRES_URL pnpm --filter @awthaq/features test features/_guard` |
| **Postgres command** | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <file>` for files under `packages/` (starts and removes its own Debian `postgres:16`; never touch the `dawa-*` containers). A `features/` file runs on Postgres only inside the full `pnpm test:pg` (no file). |
| **Full suite command** | `npx tsc -b tsconfig.json && npx tsc -p tsconfig.test.json && pnpm test && pnpm test:bdd && pnpm circular && pnpm check:error-tags && pnpm check:contract-tests && pnpm check:transactions && pnpm check:readmes && pnpm spec:verify:strict && pnpm knip`, plus `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` with no file (baseline at Phase 11 close: unit 6857 passed, 2 expected fail, 51-52 skipped; BDD 1581 passed, 44 skipped; full Postgres 6928-6930 passed, 2 expected fail, 1 skipped; `check:error-tags` 165 / 137; `check:contract-tests` 21 plugin classes; spec 32 PASS; knip only the 165 untracked-directory rows — re-measure at Wave 0) |
| **Estimated runtime** | ~15 s quick, ~90 s unit, ~30 s BDD, ~10-60 s per Postgres file run, ~150 s per full Postgres run |

---

## Sampling Rate

- **After every task commit:** the task's own file(s) with `npx tsc -b tsconfig.json` first, or the quick command
- **After every plan wave:** `pnpm test`, `pnpm test:bdd`, `pnpm circular`, `pnpm check:error-tags`, and the Postgres command on `packages/sql/test/TenantScope.postgres.test.ts`, `packages/sql/test/CoreTablePins.test.ts` and the new Postgres pin files
- **Before `/gsd-verify-work`:** full suite green, `pnpm spec:verify:strict` green, a full `pnpm test:pg` (no file) green so the `features/` Postgres leg ran (CI confirmation open: no git remote)
- **Max feedback latency:** 120 seconds

---

## Per-Task Verification Map

Per task (from the PLAN files' `<verify>` blocks; `PG` = `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg`, `VT` = `env -u AWTHAQ_POSTGRES_URL pnpm exec vitest run`, `FG` = `env -u AWTHAQ_POSTGRES_URL pnpm --filter @awthaq/features test features/_guard`; every row starts with `npx tsc -b tsconfig.json` unless it is spec-only):

| Task ID | Plan | Wave | Requirement | Threat Ref | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------|-------------------|-------------|--------|
| 12-01-T1 | 01 | 1 | TEN-01 | T-12-01, T-12-02 | baseline + unit pin | `VT packages/core/test/TenancyMatrixPins.test.ts packages/core/test/AuthTenancy.test.ts && npx tsc -p tsconfig.test.json` (baseline: every full-suite command once, recorded in `12-BASELINE.md`) | ❌ W0 | ⬜ pending |
| 12-01-T2 | 01 | 1 | TEN-01 | T-12-01, T-12-02, T-12-05 | features pin + full Postgres spike | `npx tsc -p tsconfig.test.json && FG`; then `PG` with no file (leg 1 decided here) | ❌ W0 | ⬜ pending |
| 12-01-T3 | 01 | 1 | TEN-01, TEN-03 | T-12-01, T-12-03 | Postgres pin | `npx tsc -p tsconfig.test.json && PG packages/sql/test/TenancyCatalogue.postgres.test.ts packages/sql/test/TenantScope.postgres.test.ts packages/sql/test/CoreTablePins.test.ts` | ❌ W0 | ⬜ pending |
| 12-02-T1 | 02 | 2 | TEN-02, TEN-03 | T-12-06, T-12-10 | tracer: pins unedited | `VT packages/core/test/TenancyMatrixPins.test.ts packages/core/test/AuthTenancy.test.ts packages/sql/test/CoreTablePins.test.ts packages/sql/test/TenantScoped.test.ts && FG && npx tsc -p tsconfig.test.json && pnpm circular && PG packages/sql/test/TenancyCatalogue.postgres.test.ts packages/sql/test/TenantScope.postgres.test.ts packages/sql/test/CoreTablePins.test.ts` | ✅ (pins from W0) | ⬜ pending |
| 12-02-T2 | 02 | 2 | TEN-02, TEN-03 | T-12-07, T-12-08 | unit (TDD) + Postgres | `VT packages/sql/test/TenancyCatalogue.test.ts packages/sql/test/SealedColumn.test.ts packages/test/test/CoreSealedColumns.test.ts packages/sql/test/CoreTablePins.test.ts packages/core/test/TenancyMatrixPins.test.ts packages/core/test/LinkErrors.test.ts && npx tsc -p tsconfig.test.json && pnpm circular && PG packages/sql/test/TenancyCatalogue.postgres.test.ts packages/sql/test/SealedColumn.test.ts` | ❌ (created in this task) | ⬜ pending |
| 12-02-T3 | 02 | 2 | TEN-02 | T-12-06, T-12-08 | unit + gates | `VT packages/core/test/TenancyMatrixPins.test.ts packages/core/test/AuthTenancy.test.ts packages/core/test/LinkErrors.test.ts packages/cli/test/ConfigLoader.test.ts packages/sql/test/TenancyCatalogue.test.ts && FG && npx tsc -p tsconfig.test.json && pnpm circular && pnpm check:error-tags` | ✅ | ⬜ pending |
| 12-03-T1 | 03 | 3 | TEN-03 | T-12-13 | unit + contract + Postgres | `VT packages/test/test/TenantConformance.test.ts packages/test/test/runPluginContractTests.test.ts packages/organization/test/Contract.test.ts packages/organization/test/TeamRecords.test.ts packages/scim/test/Contract.test.ts packages/saml/test/Contract.test.ts packages/webhooks/test/Contract.test.ts examples/plugin-template/test/Contract.test.ts && npx tsc -p tsconfig.test.json && pnpm check:contract-tests && PG packages/test/test/TenantConformance.test.ts packages/organization/test/TeamRecords.test.ts` | ✅ | ⬜ pending |
| 12-03-T2 | 03 | 3 | TEN-03 (TEN-01 pins) | T-12-11 | `Pin change` neutrality + pins | `bash .planning/phases/12-tenancy-catalogue/12-pin-neutral.sh HEAD <five files> && npx tsc -p tsconfig.test.json && VT packages/core/test/TenancyMatrixPins.test.ts packages/sql/test/CoreTablePins.test.ts packages/sql/test/TenantScoped.test.ts && FG && PG packages/sql/test/TenantScope.postgres.test.ts packages/sql/test/CoreTablePins.test.ts packages/sql/test/TenantScoped.test.ts` | ❌ (script created in this task) | ⬜ pending |
| 12-03-T3 | 03 | 3 | TEN-03 | T-12-12 | gates + stale grep + Postgres | `npx tsc -p tsconfig.test.json && VT packages/sql/test packages/core/test/TenancyMatrixPins.test.ts packages/core/test/AuthTenancy.test.ts packages/test/test/TenantConformance.test.ts && FG && pnpm circular && pnpm check:error-tags && ! git grep -nE "TenantScope\.(partitionedTables\|directoryTables\|TENANT_SETTING\|coverage\|DeclaredTable\|Coverage\|RlsOptions)" -- packages features examples docs ':!*CHANGELOG.md' && PG packages/sql/test/TenancyCatalogue.postgres.test.ts packages/sql/test/TenantScope.postgres.test.ts packages/sql/test/CoreTablePins.test.ts packages/test/test/TenantConformance.test.ts` | ✅ | ⬜ pending |
| 12-04-T1 | 04 | 4 | TEN-04 | T-12-14 | spec | `pnpm spec:verify:strict` (PASS 32) | ✅ | ⬜ pending |
| 12-04-T2 | 04 | 4 | TEN-03, TEN-04 | T-12-14 | spec + stale grep | `pnpm spec:verify:strict && ! git grep -nE "<same pattern>" -- packages features examples docs spec ':!*CHANGELOG.md' && pnpm check:readmes` | ✅ | ⬜ pending |
| 12-04-T3 | 04 | 4 | TEN-01, TEN-03 | T-12-15, T-12-17 | phase close | full suite command above, then `PG` with no file; knip filter `pnpm knip 2>&1 \| grep -E '^(packages\|features\|spec\|examples\|scripts)/'` prints nothing | ✅ | ⬜ pending |

Requirement-level map from 12-RESEARCH.md:

| Requirement | Behavior | Test Type | Automated Command | File Exists | Status |
|-------------|----------|-----------|-------------------|-------------|--------|
| TEN-01 | 40-case declaration matrix: `Auth.make` outcome and four coverage combos (`includeKeyed` x `includeDirectory`) as one committed literal from a real pre-move run | unit pin | `pnpm exec vitest run packages/core/test/TenancyMatrixPins.test.ts` | ❌ W0 | ⬜ pending |
| TEN-01 | Real composition: `auth.tenancy` (33 entries, link order) and the four coverage literals | unit pin (features guard) | `pnpm --filter @awthaq/features test features/_guard` | ❌ W0 | ⬜ pending |
| TEN-01/03 | Postgres: `enableRls` over the real `auth.tenancy` leaves exactly the covered table set with the `awthaq_tenant` policy; `disableRls` leaves none | Postgres | full `pnpm test:pg` (features leg) and the stub-table leg via the Postgres command on `packages/sql/test/TenancyCatalogue.postgres.test.ts` | ❌ W0 | ⬜ pending |
| TEN-02 | `declared` equals `auth.tenancy` in link order (case 40) | unit | matrix pin + `pnpm exec vitest run packages/sql/test/TenancyCatalogue.test.ts` | ❌ (catalogue plan) | ⬜ pending |
| TEN-02 | `violations` in the three-pass order with today's detail texts; Global skipped; stamped-core acceptance; unscoped cycle lookup (case 27) | unit | `pnpm exec vitest run packages/sql/test/TenancyCatalogue.test.ts` | ❌ (catalogue plan) | ⬜ pending |
| TEN-02 | `Auth.make` refusal tested through `Auth.make`: same tag, four causes, messages | unit | `pnpm exec vitest run packages/core/test/AuthTenancy.test.ts` | ✅ (unchanged) | ⬜ pending |
| TEN-02 | Catalogue is not a schema, does not import `TenantScope`, no cycle | gate | export key-set case in `TenancyCatalogue.test.ts`; `pnpm circular`; `npx tsc -b tsconfig.json` | ❌ (key-set) / ✅ (gates) | ⬜ pending |
| TEN-03 | One identifier predicate; three failure shapes unchanged (`SealedColumn/InvalidDeclaration` with `field`; `TenantScope` plain `Error` text; `Identifier` violation) | unit + Postgres | `pnpm exec vitest run packages/sql/test/SealedColumn.test.ts packages/core/test/AuthTenancy.test.ts`; Postgres command on the new `enableRls` identifier pin | ❌ W0 (`enableRls` shape) | ⬜ pending |
| TEN-03 | `CoreTablePins` P1/P2 and `TenantScope.postgres.test.ts` reproduce with unchanged expected values after the re-point | pin | `pnpm exec vitest run packages/sql/test/CoreTablePins.test.ts` and the Postgres command on both files | ✅ (`Pin change` commit) | ⬜ pending |
| TEN-03 | Dropped exports gone; no stale reference outside history | gate | `! grep -rnE "TenantScope\.(partitionedTables\|directoryTables\|TENANT_SETTING\|coverage\|DeclaredTable\|Coverage\|RlsOptions)" packages features examples docs spec --include='*.ts' --include='*.md' \| grep -v CHANGELOG`; `npx tsc -b tsconfig.json`; `npx tsc -p tsconfig.test.json` | gate | ⬜ pending |
| TEN-03 | Changeset with a `Migration:` line per dropped name | gate | `grep -c "Migration:" .changeset/<new>.md` | ❌ (export plan) | ⬜ pending |
| TEN-04 | ADR-EA-018 decision 10 and BEH-EA-328 carry the vocabulary note; Revision equals newest Change History | spec | `pnpm spec:verify:strict` | ❌ (spec plan) | ⬜ pending |
| all | error tags, transactions, contract tests, readmes | gate | `pnpm check:error-tags` (165 / 137), `pnpm check:transactions`, `pnpm check:contract-tests`, `pnpm check:readmes` | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `packages/core/test/TenancyMatrixPins.test.ts` — the 40-case matrix literal from a real pre-move run (TEN-01)
- [ ] `features/features/_guard/tenancy-composition.steps.test.ts` — real-composition literals, the SQLite created-tables check and the Postgres leg (TEN-01)
- [ ] `packages/sql/test/TenancyCatalogue.postgres.test.ts` — stub-table Postgres leg, runnable by file (TEN-01/03)
- [ ] Postgres pin for `enableRls`'s identifier failure (`awthaq: bad"t is not a plain SQL identifier`) — untested today (TEN-03)
- [ ] Baseline gate numbers recorded at HEAD before the first `src` change

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| CI confirmation on the Debian `postgres:16` image | TEN-01/03 | No git remote; hosted CI unavailable | Record "CI confirmation open" with the local full `pnpm test:pg` summary, as Phases 8-11 did |
| The TEN-04 note states the existing rationale | TEN-04 | Judgement over spec text | Read the ADR-EA-018 decision 10 and BEH-EA-328 notes against `CoreTables.ts`'s header and the v1.0 Phase 5 decision before the spec commit |

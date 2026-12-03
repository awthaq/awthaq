---
phase: "10"
slug: "domainclaims-as-the-only-email-domain-index"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-02"
---

# Phase 10 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5 projects with `@effect/vitest`; `RecordsContract` suites run memory, SQLite and Postgres; BDD in `features/` |
| **Config file** | root `vitest.config.ts` (workspace projects per package) |
| **Quick run command** | `npx tsc -b tsconfig.json && pnpm exec vitest run packages/organization packages/saml packages/scim` (baseline: 74 files, 1627 tests, ~26 s) |
| **Postgres command** | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <file>` (starts and removes its own Debian `postgres:16`; never touch the `dawa-*` containers) |
| **Full suite command** | `npx tsc -b tsconfig.json && pnpm test && pnpm test:bdd && pnpm circular && pnpm spec:verify:strict && pnpm check:error-tags && pnpm check:transactions && pnpm knip` (baseline at the Phase 9 close: unit 6781 passed, 2 expected fail, 29 skipped; bdd 40 files, 1581 passed, 44 skipped; spec 32 PASS) |
| **Estimated runtime** | ~30 s quick, ~90 s unit, ~15 s BDD, ~60-120 s per Postgres file run |

---

## Sampling Rate

- **After every task commit:** the task's own file(s) with `npx tsc -b tsconfig.json` first, or the quick command
- **After every plan wave:** the quick command plus the Postgres command on the claims contract, lifecycle and migration files; `pnpm test` and `pnpm test:bdd` at the wave that touches records or snapshots
- **Before `/gsd-verify-work`:** full suite green, `pnpm spec:verify:strict` green, a local Debian `postgres:16` run recorded (CI confirmation open: no git remote)
- **Max feedback latency:** 120 seconds

---

## Per-Task Verification Map

Filled by the planner per task; requirement-level map from 10-RESEARCH.md:

| Requirement | Behavior | Test Type | Automated Command | File Exists | Status |
|-------------|----------|-----------|-------------------|-------------|--------|
| DOM-01 | Same-organization same-protocol duplicate refused on memory, SQLite and Postgres; different protocol allowed; a connection re-claiming its own set allowed; one winner under `RecordsContract.CONCURRENCY` | contract (`RecordsContract`) | `pnpm exec vitest run packages/organization/test/DomainClaims*.test.ts` plus the Postgres command | ✅ red first in `70739570`, green `36452144` | ✅ green |
| DOM-01 | `UNIQUE(domain, protocol)` pre-check names domain, protocol and connection ids and rolls back; index present afterwards | migration test, both dialects | organization-ledger twin of `packages/saml/test/SamlDomainClaimMigration.test.ts` | ✅ `packages/organization/test/OrganizationDomainClaimMigration.test.ts` | ✅ green |
| DOM-02 | `routes` (at most one per protocol), `domainsOf` ascending, `previous` gone, compensation reads in the unit | lifecycle suite, memory/SQLite/Postgres | `pnpm exec vitest run packages/organization/test/OrganizationConnectionLifecycle.test.ts` | ✅ (+ `domain races`, read-side cases) | ✅ green |
| DOM-02 | `Sso` maps `oauth` to `oidc`, `preferred`/`discoverAll`, uniform `SsoNotFound`; `Sso.ts` imports no `DomainClaims` or records | unit + boundary | `pnpm exec vitest run packages/saml/test/Sso.test.ts packages/organization/test/RecordsBoundary.test.ts` | ✅ (one assertion added) | ✅ green |
| DOM-02 | Multi-`@` email parse pinned before unifying on the last `@` | unit pin | `pnpm exec vitest run packages/saml/test/Sso.test.ts` (or the discover suites) | ✅ `packages/saml/test/SsoDiscoveryPins.test.ts`, `packages/organization/test/EmailDomain.test.ts` | ✅ green |
| DOM-03 | Re-backfill idempotent; verification fails the migration on a missing route; both tables gone; records carry no domains | migration test, both dialects | `packages/saml/test/SamlDomainClaimMigration.test.ts` (extended) and the organization twin, plus the Postgres command | ✅ both ledgers (drop cases in both migration tests) | ✅ green |
| DOM-04 | Caller-visible answers byte-identical (two recorded exceptions: the race test's `domainRows` key; the multi-`@` parse) | existing pins, unedited | `pnpm exec vitest run packages/organization/test/ConnectionLifecyclePins.test.ts packages/saml/test/SamlLifecyclePins.test.ts packages/saml/test/SamlDomainClaims.test.ts` and the `RecordOrderPins` files; `OrganizationConnectionLifecycle.sql.test.ts` on Postgres | ✅ | ✅ green |
| DOM-05 | `schema.sqlite.json` snapshots, tenancy coverage, composition, spec revisions | schema lock, tenancy, spec | `pnpm exec vitest run packages/organization/test/Schema.lock.test.ts packages/saml/test/Schema.lock.test.ts packages/organization/test/AuthComposition.test.ts`; `pnpm spec:verify:strict` | ✅ (snapshots updated and reviewed) | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] red duplicate case in `packages/organization/test/contract/DomainClaims.ts` (memory, SQLite, Postgres) committed before any `src` change — DOM-01
- [x] pre-check and re-backfill/verify/drop migration tests (organization-ledger twin of `SamlDomainClaimMigration.test.ts`), including the verification failure path and an idempotent re-run — DOM-01, DOM-03
- [x] pins of today's multi-`@` email parse on both discovery paths — DOM-02, DOM-04
- [x] `Sso` boundary assertion naming `packages/saml/src/Sso.ts` in `RecordsBoundary.test.ts` — DOM-02
- [x] `TenantConformance` classification entries for `routes`/`domainsOf` — DOM-02

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| CI confirmation on the Debian `postgres:16` image | DOM-05 | No git remote; hosted CI unavailable | Record "CI confirmation open" with the local `pnpm test:pg` runs, as Phase 8 did |
| Snapshot diffs show only the new index and the two dropped tables | DOM-05 | Judgement on a regenerated fixture | Read the `schema.sqlite.json` diffs before committing them |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 120s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated 2026-12-02 (orchestrator audit: 16 mapped files 698 passed / 1 skipped at `7ff66b72`; full local Postgres 6853 passed in 10-08; CI confirmation open, no git remote)

## Validation Audit 2026-12-02

| Metric | Count |
|---|---|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |

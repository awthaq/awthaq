---
phase: 10-domainclaims-as-the-only-email-domain-index
verified: 2026-12-03T12:40:00Z
status: passed
score: 5/5 must-haves verified
covered_files:
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-01-PLAN.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-01-SUMMARY.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-02-PLAN.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-02-SUMMARY.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-03-PLAN.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-03-SUMMARY.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-04-PLAN.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-04-SUMMARY.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-05-PLAN.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-05-SUMMARY.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-06-PLAN.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-06-SUMMARY.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-07-PLAN.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-07-SUMMARY.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-08-PLAN.md"
  - ".planning/phases/10-domainclaims-as-the-only-email-domain-index/10-08-SUMMARY.md"
  - "packages/organization/src/ConnectionRecords.ts"
  - "packages/organization/src/DomainClaims.ts"
  - "packages/organization/src/OrganizationConnectionLifecycle.ts"
  - "packages/organization/src/OrganizationConnections.ts"
  - "packages/organization/src/OrganizationMigrations.ts"
  - "packages/organization/test/RecordsBoundary.test.ts"
  - "packages/saml/src/Saml.ts"
  - "packages/saml/src/SamlConnections.ts"
  - "packages/saml/src/SamlRecords.ts"
  - "packages/saml/src/Sso.ts"
covered_digest: "v4:sha256:9a3e3e936c62cc7de91f9b810514ecd6278396e9ad1698c396f4591c8c0eaff0"
behavior_unverified: 0
overrides_applied: 0
re_verification:
  previous_status: passed
  previous_score: 5/5
  gaps_closed: []
  gaps_remaining: []
  regressions: []
---

# Phase 10: DomainClaims as the only email-domain index Verification Report

**Phase Goal:** One table answers "which connection owns this email domain": `Sso` routes through a read side on the connection lifecycle, the OIDC and SAML connection records stop storing domains, and no caller-visible answer changes.
**Verified:** 2026-12-03
**Status:** passed
**Re-verification:** Yes. The earlier report (2026-12-02, code at `03f91c31`) went stale because Phase 11, Phase 13 and Phase 14.1 changed five covered files. Every Phase 10 guarantee was re-checked against the current code.

## What changed since the last verification

`git diff 03f91c31..HEAD` on the phase's files:

| File | Later phase | Touches a Phase 10 guarantee? |
|------|-------------|-------------------------------|
| `OrganizationConnectionLifecycle.ts` | 11 (create and domain-claiming update run under `OrganizationLiveGate.child`), 14.1 (`PreparedUpdate.gated`, a gated no-domain update path) | No. `routes`, `domainsOf`, claim, release, `reclaim` and `taken` mapping are unchanged. The gate is taken before the claim lock, and a gone or suspended organization still maps to `protocol.refuse(GONE)`. |
| `ConnectionRecords.ts`, `SamlRecords.ts` | 13 (`connectionOrder`, `spKeyOrder`, `sessionOrder`; SQL `ORDER BY` derived from them) | No. The same `(createdAt, id)` ascending order, now declared once. The records still store no domains. |
| `SamlConnections.ts` | 14.1 (`ensureSigningKey` moved inside the gated write; `gated` set when `authnRequestsSigned`) | No. Domain claiming, `emailDomains.toSorted()` and the `domainsOf`-composed view are untouched. |
| `Saml.ts` | 14.1 (the `saml_session` write goes through `liveGate.child`, skipped on `OrganizationLiveGate/Gone`) | No. The `create_saml_connection_domain` / `claim_saml_connection_domains` / `drop_saml_connection_domain` migrations are unchanged. |
| `DomainClaims.ts`, `OrganizationMigrations.ts`, `Sso.ts`, `OrganizationConnections.ts`, all `schema.sqlite.json` | none | Zero diff since `03f91c31`. |

## Goal Achievement

### Observable Truths (ROADMAP success criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | A second connection of one organization over the same domain and protocol is refused on memory, SQLite and Postgres; red test committed before the `UNIQUE(domain, protocol)` migration | VERIFIED | `DomainClaims.ts` and migration `organization_domain_claim_unique_domain_protocol` are unchanged since the last run. The migration is still listed in `packages/organization/test/schema.sqlite.json:24`. Git order holds: red `70739570` precedes `36452144`; red migration test `2f3e3f3f` precedes `61b901bc`. The `DomainClaims` contract, migration and lifecycle tests pass on memory and SQLite (this run). The Postgres leg is covered by the three Phase 14.1 full-parallel `pnpm test:pg` runs (7140 passed each, `14.1-08-SUMMARY.md`); I did not start Postgres. |
| 2 | `Sso` routes through the `OrganizationConnectionLifecycle` read side and no longer imports `DomainClaims`; a boundary test keeps it so | VERIFIED | `Sso.ts` calls `lifecycle.routes(domain.value)` (`:231`) and has no `DomainClaims` import (grep on `packages/saml/src` for `DomainClaims`: no file). `routes` and `domainsOf` are still on the lifecycle shape (`OrganizationConnectionLifecycle.ts:151-158`, `:220-224`, `:421-422`). `RecordsBoundary.test.ts` passes. |
| 3 | OIDC and SAML records no longer store domains; both domain tables are dropped by later migrations in their own ledgers, each after an idempotent re-backfill and a verification that fails instead of losing a route | VERIFIED | The only `domain` fields left in `ConnectionRecords.ts:135` and `SamlRecords.ts:150` are the `ConnectionDomainTaken` / `SamlDomainTaken` error classes. A `src` grep finds the dropped table names only in the create, backfill, verify and drop migrations (`Saml.ts:241-373`, `OrganizationMigrations.ts:441-575`). The OIDC drop still does `INSERT ... ON CONFLICT DO NOTHING`, checks the tuples both ways, fails with a message naming the offenders, then `DROP TABLE` (`:530-575`). The SAML drop is the same shape (`Saml.ts:368`). `schema.sqlite.json` for saml and organization still list both drop migrations. `OrganizationDomainClaimMigration` and `SamlDomainClaimMigration` pass. |
| 4 | Caller-visible answers unchanged: `ConnectionDomainTaken`/`SamlDomainTaken`, first foreign domain in input order, `emailDomains` ascending, uniform `SsoNotFound`, `preferred` wins; v1.0 race tests unedited | VERIFIED | `Sso.test.ts`, `SamlLifecyclePins.test.ts`, `SamlDomainClaims.test.ts` and `ConnectionLifecyclePins.test.ts` have no diff since `fb0a2c39`; all pass, along with `SsoDiscoveryPins` and `SsoDanglingClaim`. The create, update and remove paths in the lifecycle keep the `protocol.taken(error.domain)` mapping and the foreign-loop-first order. Views still call `.toSorted()` on the domains. The gate refusal maps to the same `protocol.refuse(GONE)` the early check used. The update-vs-remove and opposite-order Postgres race assertions are untouched. `OrganizationConnectionLifecycle.sql.test.ts` was edited by Phase 11 (`11a12fc4`, `7e17e14d`): its latch harness moved to `Rendezvous`, and the create-vs-delete race now waits on the `organization_live:org:<id>` gate instead of the claim lock. Its outcome assertions are unchanged, and two green-only gate cases were added. This is a deliberate Phase 11 change (LIVE-01), and it leaves DOM-04 intact. |
| 5 | Tenancy declarations, `schema.sqlite.json` snapshots and composition tests reflect the dropped tables; BEH-EA-317/318 and ADR-EA-023/040 revised; confirmed on Debian `postgres:16` | VERIFIED | The snapshots have no diff since the last run. No `src` file declares the dropped tables for tenancy. `packages/organization`, `packages/saml` and `packages/scim` suites (which hold the `Schema.lock` and composition tests): 79 files passed, 4 skipped; 1749 tests passed, 48 skipped. `pnpm spec:verify:strict`: PASS 32, FAIL 0. Postgres: the earlier accepted local Debian `postgres:16` run (6858 passed), plus the three Phase 14.1 runs at HEAD, 7140 passed each. |

**Score:** 5/5 truths verified. No behavior-dependent truth lacks a passing behavioral test.

### Required Artifacts

| Artifact | Status | Details |
|----------|--------|---------|
| `packages/organization/src/DomainClaims.ts` | VERIFIED | Unchanged; `routes` and `domainsOf` in the memory and SQL adapters. |
| `packages/organization/src/OrganizationConnectionLifecycle.ts` | VERIFIED | `routes`, `domainsOf`, `emailDomainOf` and the claim/release/reclaim protocol are intact under the Phase 11 and 14.1 gate. |
| `packages/organization/src/OrganizationMigrations.ts` | VERIFIED | The unique-index migration and the OIDC drop are unchanged. |
| `packages/saml/src/Saml.ts` | VERIFIED | The SAML re-backfill, verify and drop are unchanged. The `saml_session` gate is orthogonal to routing. |
| `packages/saml/src/Sso.ts` | VERIFIED | Routes through the lifecycle only. |
| `ConnectionRecords.ts`, `SamlRecords.ts`, `SamlConnections.ts` | VERIFIED | No domain storage. Only ordering (Phase 13) and gating (Phase 14.1) changed. |
| `packages/{organization,saml,scim}/test/schema.sqlite.json` | VERIFIED | Unchanged and locked by passing tests. |

### Key Link Verification

| From | To | Via | Status |
|------|----|-----|--------|
| `Sso.discoverAll` | claims | `lifecycle.routes` to `DomainClaims.routes` | WIRED |
| Both connection stores' views | claims | `lifecycle.domainsOf` | WIRED |
| `lifecycle.update/remove` | previous domains | `domainsOf` read before the write (`:359`, `:396`) | WIRED |
| `Saml.signIn` email trust | claims | `lifecycle.domainsOf` | WIRED |
| `lifecycle.create/update` | live gate | `liveGate.child(organizationId)` before the claim lock | WIRED (Phase 11 and 14.1, orthogonal to routing) |

### Data-Flow Trace (Level 4)

Routes and domain lists come from `organization_domain_claim` queries (SQL) or the memory `Ref` twin. They are not static. FLOWING.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Build | `npx tsc -b tsconfig.json` | exit 0, no output | PASS |
| Phase 10 targeted suites | `vitest run` on 13 files (DomainClaims, lifecycle, pins, boundary, both migrations, OrganizationConnections, Sso, SsoDiscoveryPins, SsoDanglingClaim, SAML pins and claims, the Postgres lifecycle file) | 11 files passed, 2 skipped (Postgres); 150 tests passed, 9 skipped | PASS |
| Whole organization, saml and scim packages | `vitest run packages/organization packages/saml packages/scim` | 79 files passed, 4 skipped; 1749 tests passed, 48 skipped | PASS |
| Spec | `pnpm spec:verify:strict` | PASS 32, FAIL 0 | PASS |
| Full tree (orchestrator-reported, not re-run) | `pnpm test` at HEAD | 443 files, 7051 passed, 1 expected fail | reported |
| Postgres (not run by me, per the instruction) | Phase 14.1 `pnpm test:pg`, three full-parallel runs | 454 files, 7140 passed, 1 expected fail, 4 skipped, each run | reported |

No probe scripts are declared for this phase.

### Requirements Coverage

| Requirement | Plans | Status | Evidence |
|-------------|-------|--------|----------|
| DOM-01 | 10-01 (and the 10-02 races) | SATISFIED | Truth 1 |
| DOM-02 | 10-02, 10-03 | SATISFIED | Truth 2 |
| DOM-03 | 10-04, 10-05, 10-06, 10-07 | SATISFIED | Truth 3 |
| DOM-04 | 10-01..10-07 | SATISFIED | Truth 4 |
| DOM-05 | 10-06, 10-07, 10-08 | SATISFIED | Truth 5 |

REQUIREMENTS.md lists DOM-01..05 as Phase 10 and checked off, and every ID is claimed by a plan. No orphaned requirements.

### Anti-Patterns Found

No `TBD`, `FIXME` or `XXX` markers in the covered source files, and no stubs. Code review (`10-REVIEW*.md`) is closed (`10-REVIEW-DISPOSITION.md`); IN-02 and IN-03 stay deferred and IN-04 skipped, none blocking.

Notes (not gaps):
- Commit `720bd813` added a protocol argument to the DomainClaims contract's opposite-order cases (a DOM-01 consequence; assertions byte-identical). This was noted in the earlier report and still holds.
- The Phase 11 edits to `OrganizationConnectionLifecycle.sql.test.ts` are a harness migration, not a change of the v1.0 outcome assertions.

### Human Verification

None open. The one earlier item, CI confirmation on the Debian `postgres:16` image, was accepted by the user on 2026-12-02 as satisfied by the local Debian `postgres:16` run, as in Phase 8. That acceptance stands: the repo still has no git remote, and the local Debian `postgres:16` runs at the Phase 14.1 close (three, 7140 passed each) post-date every change listed above.

### Gaps Summary

No gaps. Phases 11, 13 and 14.1 changed ordering, gating and signing-key placement around the Phase 10 surface. None of them reintroduced domain storage on the records, re-pointed `Sso` away from the lifecycle, touched the drop migrations or their two-way verification, or changed a caller-visible refusal or ordering.

---

_Verified: 2026-12-03_
_Verifier: Claude (gsd-verifier)_

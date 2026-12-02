---
phase: 10-domainclaims-as-the-only-email-domain-index
verified: 2026-12-02T17:45:00Z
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
covered_digest: "v4:sha256:bcb7134964ce6ccb3ac24556c225cc5ae94e78d884d4f50ae77611f63660c77f"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Run the Phase 10 Postgres suites on the Debian postgres:16 CI image (no git remote is configured, so CI confirmation is open)"
    expected: "OrganizationConnectionLifecycle.sql.test.ts (opposite-order and update-vs-remove races), the DomainClaims contract on Postgres, and both drop-migration tests pass"
    why_human: "ROADMAP SC5 names the CI image. The local Debian postgres:16 run (orchestrator-reported) is the stand-in. I did not re-run Postgres, and this repo has no remote to run CI on."
---

# Phase 10: DomainClaims as the only email-domain index Verification Report

**Phase Goal:** One table answers "which connection owns this email domain": `Sso` routes through a read side on the connection lifecycle, the OIDC and SAML connection records stop storing domains, and no caller-visible answer changes.
**Verified:** 2026-12-02
**Status:** human_needed (all automated checks pass; the only open item is CI confirmation)
**Re-verification:** No, initial verification

## Goal Achievement

### Observable Truths (ROADMAP success criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | A second connection of one organization over the same domain and protocol is refused on memory, SQLite and Postgres; red test committed before the `UNIQUE(domain, protocol)` migration | VERIFIED | Memory `claim` rejects a same-org, same-protocol duplicate from a different connection (`DomainClaims.ts:142-151`). The SQL `claim` runs the same check under the org lock (`:246-251`). The unique index is the backstop, and a unique violation maps to `DomainClaimTaken` (`:257`). Migration `organization_domain_claim_unique_domain_protocol` pre-checks, fails with `organization.domainClaimDuplicate` naming domain, protocol and ids, deletes nothing, then creates the index (`OrganizationMigrations.ts:493-523`). Git order: red `70739570` (touches only `test/contract/DomainClaims.ts`) precedes `36452144` (first src change). Red migration test `2f3e3f3f` precedes `61b901bc`. Memory/SQLite suites pass in my run. Postgres leg was not run by me. |
| 2 | `Sso` routes through the `OrganizationConnectionLifecycle` read side and no longer imports `DomainClaims`; a boundary test keeps it so | VERIFIED | `Sso.ts` imports `OrganizationConnectionLifecycle` and calls `lifecycle.routes(domain.value)` (`:227-232`). It has no `DomainClaims` or records import. `RecordsBoundary.test.ts:77-85` asserts this, and the red commit `450fc4d6` precedes the green `1a8e8654`. `routes` and `domainsOf` are exposed on the lifecycle (`OrganizationConnectionLifecycle.ts:141-148, 369-370`) and implemented in memory and SQL (`DomainClaims.ts:180-197, 301-320`). |
| 3 | OIDC and SAML records no longer store domains; the two domain tables are dropped by later migrations in their own ledgers, each after an idempotent re-backfill and a verification that fails instead of losing a route | VERIFIED | `ConnectionRecords.ts` and `SamlRecords.ts` have no domain storage; their headers say domains are claims. `drop_organization_oauth_connection_domain` (`OrganizationMigrations.ts:530-576`) and `drop_saml_connection_domain` (`Saml.ts:367-412`) each do `INSERT ... SELECT ... ON CONFLICT DO NOTHING`, then compare exact tuples both ways. Both fail with `oauthDomainRouteMismatch` / `saml.domainRouteMismatch` and then `DROP TABLE`. The only `src` references to the dropped tables are the create, backfill, verify and drop migrations. The migration tests (`OrganizationDomainClaimMigration`, `SamlDomainClaimMigration`) pass on SQLite. Git shows red-first: `154d1fa8` before `253b7c1b`, `e8c89a5b` before `f45de794`. |
| 4 | Caller-visible answers unchanged: `ConnectionDomainTaken`/`SamlDomainTaken`, first foreign domain in input order, `emailDomains` ascending, uniform `SsoNotFound`, `preferred` wins; v1.0 race tests unedited | VERIFIED (with the two recorded exceptions) | `git diff fb0a2c39..HEAD` is empty for `Sso.test.ts`, `SamlLifecyclePins.test.ts`, `SamlDomainClaims.test.ts`, `ConnectionLifecyclePins.test.ts` and `features/`. `OrganizationConnectionLifecycle.sql.test.ts` differs only by the 5 deleted `domainRows` lines (commit `970b76ca`, the recorded exception). All of these pass. `SsoDiscoveryPins` (new) pins the pre-change answers. Domains are sorted with a JS `toSorted()`, never SQL `ORDER BY`. Refusal naming the foreign domain first is kept: the duplicate check runs after the foreign loop. Exception 2 (multi-`@` routes by the last `@` on SAML/Sso) is carried by `emailDomainOf` and a `Migration:` changeset line. SAML `signIn` email trust reads `lifecycle.domainsOf` (`Saml.ts:1152`), so trust is unchanged. |
| 5 | Tenancy declarations, `schema.sqlite.json` snapshots and composition tests reflect the dropped tables; BEH-EA-317/318 and ADR-EA-023/040 revised; confirmed on Debian `postgres:16` CI image | VERIFIED except the CI image (see human item) | Neither dropped table is declared in `Organization.ts` or `Saml.ts`. Organization, saml and scim snapshots list no domain tables and carry the unique index. `SamlHttp.test.ts` composition assertion no longer lists `saml_connection_domain`. Spec changes: `29-saml-sp.md` rev 1.16, ADR-023 1.6, ADR-040 1.4, `09-sso.md`, `10-saml.md` and `traceability.md`, each bumped with its Change History. `pnpm spec:verify:strict` gives PASS 32, FAIL 0 (my run). The CI image confirmation is open; the orchestrator's local Debian `postgres:16` run is the stand-in. |

**Score:** 5/5 truths verified. No truth is behavior-unverified, since each behavioral invariant has a passing test.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `packages/organization/src/DomainClaims.ts` | Unique-aware claim, `routes`, `domainsOf` | VERIFIED | Substantive, wired through the lifecycle |
| `packages/organization/src/OrganizationConnectionLifecycle.ts` | `routes`, `domainsOf`, `emailDomainOf`, no `previous` | VERIFIED | Exported and exposed; callers updated |
| `packages/organization/src/OrganizationMigrations.ts` | Unique-index migration and OIDC drop | VERIFIED | Both run in SQLite tests |
| `packages/saml/src/Saml.ts` | SAML re-backfill, verify and drop | VERIFIED | Tested on SQLite |
| `packages/saml/src/Sso.ts` | Routes through the lifecycle only | VERIFIED | Boundary test green |
| `packages/*/test/schema.sqlite.json` (organization, saml, scim) | Reflect the index and the drops | VERIFIED | Locked by the `Schema.lock` tests, which pass |
| `.changeset/*` (read side, discovery, 3 records/drop, claim one-per-protocol) | `Migration:` lines | VERIFIED | Present for `previous` removal and the multi-`@` change |

### Key Link Verification

| From | To | Via | Status |
|------|----|-----|--------|
| `Sso.discoverAll` | claims | `lifecycle.routes` to `DomainClaims.routes` | WIRED |
| Both connection stores' views | claims | `lifecycle.domainsOf`, composed in the store | WIRED (tests assert ascending order and empty arrays) |
| `lifecycle.update/remove` | previous domains | `domainsOf` read before the write (review fix WR-02, `52e6eb7c`) | WIRED |
| `Saml.signIn` email trust | claims | `lifecycle.domainsOf` | WIRED |

### Data-Flow Trace (Level 4)

Routes and domain lists come from `organization_domain_claim` queries (SQL) or the memory `Ref` twin. They are not static or hardcoded. FLOWING.

### Behavioral Spot-Checks and Probes

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Build | `npx tsc -b tsconfig.json` | clean | PASS |
| Lifecycle, claims, Sso, pins, migrations (SQLite/memory) | `vitest run` on 9 targeted files | 8 passed, 1 skipped (the Postgres file); 115 passed, 4 skipped | PASS |
| Whole organization, saml, scim-lock and auth packages | `vitest run packages/organization packages/saml ...` | 65 files passed, 3 skipped; 1472 tests passed, 12 skipped | PASS |
| Spec | `pnpm spec:verify:strict` | PASS 32, FAIL 0 | PASS |
| Pin files unedited | `git diff fb0a2c39..HEAD` on the pin files | empty (the sql race test has 5 deletions only) | PASS |
| Full Postgres run (orchestrator-reported, not re-run by me) | `pnpm test:pg` on local Debian `postgres:16` | 444 files, 6858 passed, 4 expected fail, 1 skipped; BDD 40 files, 1581 passed | reported |

No explicit probe scripts are declared for this phase.

### Requirements Coverage

| Requirement | Plans | Status | Evidence |
|-------------|-------|--------|----------|
| DOM-01 | 10-01 (and the 10-02 races) | SATISFIED | Truth 1 |
| DOM-02 | 10-02, 10-03 | SATISFIED | Truth 2 |
| DOM-03 | 10-04, 10-05, 10-06, 10-07 | SATISFIED | Truth 3 |
| DOM-04 | 10-01..10-07 | SATISFIED | Truth 4 |
| DOM-05 | 10-06, 10-07, 10-08 | SATISFIED | Truth 5 |

All five IDs in REQUIREMENTS.md map to Phase 10 and are checked off. No orphaned requirements.

### Anti-Patterns Found

No TBD/FIXME/XXX debt markers were found in the phase's source files, and no stubs. Code review (`10-REVIEW*.md`) closed WR-01..03 as fixed. IN-01 and IN-05 are fixed, IN-02 and IN-03 are deferred (a public-export removal; a per-connection `domainsOf` read in `list`, performance only), and IN-04 is skipped. None blocks the goal. The disposition records open: 0.

Notes (not gaps):
- Commit `720bd813` changed the DomainClaims contract's opposite-order cases by adding a protocol argument. This edit is not in the CONTEXT exceptions list. It is a DOM-01 consequence, since one protocol now routes a domain to one connection per organization. Assertions and case names are byte-identical, and the commit message states the reason. It is not one of the Postgres lifecycle race files that DOM-04 requires unedited.
- Several `ConnectionRecords` and `SamlRecords` contract cases were removed, because records no longer store domains. The replacement assertions in `OrganizationConnections.test.ts`, `SamlOrganizationDeletion.test.ts` and the lifecycle suite route through `lifecycle.routes`.
- The orchestrator reports `pnpm knip` exit 1 with 165 untracked tool directories (the accepted Phase 9 baseline). I did not re-run it.

### Human Verification Required

1. **CI confirmation on the Debian `postgres:16` image.** No git remote exists, so CI cannot run. The orchestrator's local run (above) covers the Postgres legs of the race tests, the DomainClaims contract and the drop migrations. I did not re-run Postgres myself. This is the open leg of ROADMAP SC5.

### Gaps Summary

No gaps. Every must-have is implemented, wired and tested in the code. The recorded DOM-04 exceptions are the `domainRows` key removal and the multi-`@` last-`@` reading, each with a commit message or changeset line. Status is `human_needed` only because the CI image confirmation cannot be produced without a remote.

---

_Verified: 2026-12-02_
_Verifier: Claude (gsd-verifier)_

## Human Validation

2026-12-02: the user accepted the local Debian `postgres:16` run as the validation for the one human item (CI confirmation), as Phase 8 did. Full local run at `03f91c31`'s code (HEAD after the review fixes): vitest 444 files, 6858 passed, 4 expected fail, 1 skipped; BDD 40 files, 1581 passed, 44 skipped. CI confirmation remains open: the repository has no git remote.

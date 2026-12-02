---
phase: 10-domainclaims-as-the-only-email-domain-index
plan: 06
subsystem: auth
tags: [organization, oidc, migration, domain-claims, sqlite, postgres]

requires:
  - phase: 10-01
    provides: UNIQUE (domain, protocol) migration and the migration-test pattern
  - phase: 10-04
    provides: OIDC records and views that no longer read organization_oauth_connection_domain
provides:
  - "migration drop_organization_oauth_connection_domain: idempotent re-backfill, two-way exact-tuple verification (organization.oauthDomainRouteMismatch), DROP TABLE"
  - "Organization no longer declares organization_oauth_connection_domain; three snapshots, composition test and records comment follow"
  - "changeset drop-organization-oauth-connection-domain with a Migration line"
affects: [10-07, 10-08]

actuals:
  tokens: 14000
  tasks: 2
  commits: 4
plan_head_before: 765cbc0289b2e7d22b7b5e6268943fd49d104a18
plan_head_after: bf59b3a63e5dc90337aeac7f8ff78623dc352ed8

key-files:
  created:
    - .changeset/drop-organization-oauth-connection-domain.md
  modified:
    - packages/organization/src/OrganizationMigrations.ts
    - packages/organization/src/Organization.ts
    - packages/organization/src/records.ts
    - packages/organization/test/OrganizationDomainClaimMigration.test.ts
    - packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts
    - packages/organization/test/AuthComposition.test.ts
    - packages/saml/test/SamlDomainClaimMigration.test.ts
    - packages/{organization,saml,scim}/test/schema.sqlite.json

key-decisions:
  - "Verification is two-way: also fails on an oauth claim no stored domain backs (plan discretion); orphan domain rows (no connection row) are dropped unverified"

requirements-completed: []
status: complete
---

# Phase 10 Plan 06: Drop the OIDC domain table Summary

**The organization ledger drops `organization_oauth_connection_domain` only after re-claiming every stored OIDC domain and proving the claims answer exactly those routes; any difference fails the migration (`organization.oauthDomainRouteMismatch`) naming each domain and connection, and nothing is inserted or dropped.**

DOM-03 is half done (OIDC here, SAML in 10-07), DOM-04 is shared by 10-01..10-08 and DOM-05 completes with 10-07/10-08, so `requirements-completed` is empty on purpose and `requirements mark-complete` was not run.

## Commits

| Commit | What |
| ------ | ---- |
| `970b76ca` (A) | `OrganizationConnectionLifecycle.sql.test.ts`: only the `domainRows` key removed. `git show --stat`: that file only, 0 insertions, 5 deletions (4 actual lines + `domainRows: 0,`). Postgres run before commit: 3 passed. |
| `154d1fa8` (B, red) | eight drop-migration cases; existing cases now start from `beforeOf(...)` |
| `253b7c1b` (C, green) | migration, `Organization.ts` table removed, saml backfill test excludes the drop |
| `bf59b3a6` | three snapshots, `AuthComposition.test.ts`, `records.ts` comment, changeset |

Commit order check: A (`970b76ca`) precedes the commit adding the drop (`253b7c1b`) in the history of `OrganizationConnectionLifecycle.sql.test.ts`/`OrganizationMigrations.ts`.

## Red run

Commit B: `npx vitest run packages/organization/test/OrganizationDomainClaimMigration.test.ts` failed at load with `no migration drop_organization_oauth_connection_domain` (module-load red, as for plan 10-01's Task 2). After the migration: 8 new cases green on SQLite and Postgres.

## Cases (each on its own TestSql layer, SQLite and Postgres)

consistent store unchanged and table gone (this is the idempotent re-run: claims and owners identical) | missing claim and owner re-claimed | foreign owner fails naming `acme.example -> c1 (no claim)` and `BEH-EA-317`, table readable, claims as before, then migrates after the foreign rows are deleted | oauth claim without a stored domain fails naming `ghost.example -> c-ghost` | orphan domain row (no connection row) dropped, claims nothing | empty table | offenders sorted `alpha` before `zeta` despite insertion order | one lost route among three: nothing inserted (rollback) and table kept.

## Snapshot diffs

Read before committing: organization snapshot gains the migration name and loses `organization_oauth_connection_domain` and `organization_oauth_connection_domain_connection_id`; saml and scim snapshots lose exactly the same table and index and nothing else.

## Verification

- `npx tsc -b tsconfig.json` clean; `npx tsc -p tsconfig.test.json`: 0 errors (the two pre-existing `TS377149` warnings in `TestingHarnessSteps.ts` remain).
- Task 1 verify: migration tests (both files), Contract, OrganizationConnectionLifecycle: 4 files, 630 passed, 1 skipped before the last test tweak; migration + saml migration tests 14 passed after.
- Postgres (`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg`) on both migration test files, `OrganizationConnectionLifecycle.sql.test.ts`, `Contract.test.ts`: 4 files, 582 passed.
- Task 2 verify: 3 Schema.lock + AuthComposition + Contract: 5 files, 569 passed.
- `pnpm test`: 434 files passed, 9 skipped; 6797 passed, 2 expected fail, 29 skipped. Delta against the 10-05 close (6789): +8, the eight new migration cases. `pnpm test:bdd`: 40 files, 1581 passed, 44 skipped (delta 0). `pnpm check:transactions` clean.
- Acceptance greps re-measured at HEAD: `domainRows` 0; `drop_organization_oauth_connection_domain` 1 in `OrganizationMigrations.ts`, 1 in the saml test, 1 in the organization snapshot; `organization.oauthDomainRouteMismatch` 1; `DROP TABLE organization_oauth_connection_domain` 1; `organization_oauth_connection_domain` 0 in `Organization.ts`, `AuthComposition.test.ts` and the three snapshots as a table key; changeset `^Migration:` 1. `git grep` outside CHANGELOGs lists only `OrganizationMigrations.ts` (old create migration, the new drop), the two migration tests, `DomainClaims.ts` (header, plan 10-07) and the snapshot's migration name.

## Deviations from Plan

None - plan executed exactly as written. Notes (not deviations):
- Commit trailer is `Claude Sonnet 5.5`, per the runtime's attribution reminder (as in plans 10-01..10-05).
- My first draft of the clash test also asserted the `organization.oauthDomainRouteMismatch` code in the rendered failure; `Defects.invariantViolation` does not render the code into `String(exit)`, so that assertion was dropped (the code is in source, grep-verified). The message content (domains, connection ids, `BEH-EA-317`) is asserted.
- Baselines `[HEAD=x @af1617ee]` predate 10-01..10-05; measured at HEAD 765cbc02 as above.

## Known Stubs

None.

## Threat Flags

None. T-10-14 (lost route) and T-10-15 (invented route) mitigated by the two-way verification inside the migration's transaction (rollback proven by the adjacency and clash cases on both dialects); T-10-16 held (commit A touches 5 deletions only); T-10-26 held (explicit-path staging, no stash).

## Flagged for the verifier

- The "extra" half of the verification can fail on a development database whose OIDC claims were backfilled from domain rows whose connection was later removed; the changeset gives the remedy.
- Plan 10-07 should rewrite the `DomainClaims.ts` header comment that still names the table.

## Next

Ready for 10-07 (drop `saml_connection_domain`).

## Self-Check: PASSED

Created and modified files exist; commits 970b76ca, 154d1fa8, 253b7c1b, bf59b3a6 are on `gsd/phase-10`.

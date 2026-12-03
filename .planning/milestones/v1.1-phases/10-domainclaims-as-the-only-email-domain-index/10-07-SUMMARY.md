---
phase: 10-domainclaims-as-the-only-email-domain-index
plan: 07
subsystem: auth
tags: [saml, migration, domain-claims, sqlite, postgres]

requires:
  - phase: 10-05
    provides: SAML records and views that no longer read saml_connection_domain
  - phase: 10-06
    provides: drop_organization_oauth_connection_domain, the migration shape mirrored here
provides:
  - "migration drop_saml_connection_domain: idempotent re-backfill, two-way exact-tuple verification (saml.domainRouteMismatch), DROP TABLE"
  - "Saml no longer declares saml_connection_domain; snapshot and manifest test follow"
  - "DomainClaims header states the end state: one claim index"
  - "changeset drop-saml-connection-domain with a Migration line"
affects: [10-08]

actuals:
  tokens: 9000
  tasks: 2
  commits: 3
plan_head_before: 8c3db8212b11cb61c52f2072640141b7767db887
plan_head_after: 7bf3efbd8f25351bb26c9f8be9f9d18c0ce6e76b

key-files:
  created:
    - .changeset/drop-saml-connection-domain.md
  modified:
    - packages/saml/src/Saml.ts
    - packages/saml/test/SamlDomainClaimMigration.test.ts
    - packages/saml/test/schema.sqlite.json
    - packages/saml/test/SamlHttp.test.ts
    - packages/organization/src/DomainClaims.ts

key-decisions:
  - "Same two-way verification as 10-06 (plan discretion): also fails on a saml claim no stored domain backs; orphan domain rows (no connection row) are dropped unverified"

requirements-completed: [DOM-03]
status: complete
---

# Phase 10 Plan 07: Drop the SAML domain table Summary

**The saml ledger drops `saml_connection_domain` only after re-claiming every stored SAML domain and proving the claims answer exactly those routes; any difference fails the migration (`saml.domainRouteMismatch`) naming each domain and connection, and nothing is inserted or dropped. The `DomainClaims` header now states that `organization_domain_claim` is the one index.**

DOM-03 completes with this plan. DOM-04 is shared by 10-01..10-08 and DOM-05 completes with 10-08, so neither was marked complete.

## Commits

| Commit | What |
| ------ | ---- |
| `e8c89a5b` (red) | nine drop-migration cases in `SamlDomainClaimMigration.test.ts` (eight on a TestSql layer each, one synchronous drop-order case) |
| `f45de794` (green) | migration, `Saml.ts` table undeclared, snapshot, manifest test |
| `7bf3efbd` | `DomainClaims.ts` header, changeset |

## Red run

`npx vitest run packages/saml/test/SamlDomainClaimMigration.test.ts` failed at load with `no migration drop_saml_connection_domain` (module-load red, as 10-06). After the migration: all nine green on SQLite and Postgres.

## Cases

consistent store unchanged and table gone (the idempotent re-run) | missing claim and owner re-claimed | foreign owner fails naming `acme.example -> s1 (no claim)` and `BEH-EA-317`, table readable, claims as before, then migrates after the foreign rows are deleted | saml claim without a stored domain fails naming `ghost.example -> s-ghost` | orphan domain row dropped, claims nothing | empty table | offenders sorted `alpha` before `zeta` despite insertion order | one lost route among three: nothing inserted, table kept | `drop_organization_oauth_connection_domain` precedes `drop_saml_connection_domain` in `Auth.make([Organization, Saml]).migrations`.

The foreign-owner fixtures use protocol `oauth` for org-2's claim so the claim is not also an "extra" `saml` claim.

## Snapshot diff

`packages/saml/test/schema.sqlite.json`: migration name appended; table `saml_connection_domain` and index `saml_connection_domain_connection_id` removed; nothing else. No other snapshot named the table (grep).

## Source grep for the dropped tables

`git grep` over `packages/*/src` (after the header rewrite): hits only in `packages/organization/src/OrganizationMigrations.ts` (create, backfill, drop) and `packages/saml/src/Saml.ts` (create, `claim_saml_connection_domains`, drop). Zero hits in `DomainClaims.ts`, `ConnectionRecords.ts`, `SamlRecords.ts`, `Organization.ts`. `defence in depth`: 0 in `DomainClaims.ts`.

## Verification

- `npx tsc -b tsconfig.json` clean; `npx tsc -p tsconfig.test.json`: 0 errors (the pre-existing `TS377149` warnings in `TestingHarnessSteps.ts` remain).
- Task 1 verify (SQLite): migration test, Schema.lock, SamlHttp, Contract, SamlDomainClaims: 5 files, 122 passed.
- Postgres (`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg`): migration test, Contract, SamlDomainClaims: 3 files, 115 passed.
- `pnpm test`: 434 files passed, 9 skipped; 6806 passed, 2 expected fail, 29 skipped. Delta against the 10-06 close (6797): +9, the nine new cases. `pnpm test:bdd`: 40 files, 1581 passed, 44 skipped (delta 0). `pnpm check:transactions` clean.
- `pnpm knip` exits 1 with "Unused files (165)" only for untracked tooling directories (`.reports/`, `.claude/`, `.codex/`, `.agents/`, `examples/prototype-devtools/`); no hit under `packages/`, `features/` or any source, and no unused exports. Not caused by this plan.
- Acceptance greps re-measured at HEAD: `drop_saml_connection_domain` 1 in `Saml.ts` (2 in the migration test); `saml.domainRouteMismatch` 1; `DROP TABLE saml_connection_domain` 1; `saml_connection_domain: AuthPlugin` 0; `"saml_connection_domain"` in snapshot 0; in `SamlHttp.test.ts` 0; changeset `^Migration:` 1.
- `Defects.invariantViolation` does not render the code into the failure text: tests assert the offender text and `BEH-EA-317`; the code `saml.domainRouteMismatch` is grep-verified in source.

## Deviations from Plan

None - plan executed exactly as written. Notes (not deviations):
- Commit trailer is `Claude Sonnet 5.5`, per the runtime's attribution reminder.
- `git grep ... -- 'packages/*/src'` printed nothing (the quoted pathspec matches no file); the hits above come from `'packages/*/src/*'`.
- Baselines `[HEAD=x @af1617ee]` predate 10-01..10-06; measured at HEAD 8c3db821.

## Known Stubs

None.

## Threat Flags

None. T-10-17 (lost route) mitigated by the two-way verification in one transaction (rollback proven by the adjacency and clash cases on both dialects); T-10-18 held (drop-order case asserts the organization drop precedes the saml drop); T-10-27 held (explicit-path staging, no stash).

## Flagged for the verifier

- The "extra" half of the verification can fail on a development database whose SAML claims were backfilled from domain rows whose connection was later removed; the changeset gives the remedy.
- A pre-existing `git stash` entry (`stash@{0}`, from another branch) exists in the repo; it was not touched.

## Next

Ready for 10-08 (BEH-EA-317/318, ADRs, models, traceability, phase-close gates and Postgres run).

## Self-Check: PASSED

Created and modified files exist; commits e8c89a5b, f45de794, 7bf3efbd are on `gsd/phase-10`.

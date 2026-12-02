---
phase: 10-domainclaims-as-the-only-email-domain-index
plan: 01
subsystem: auth
tags: [organization, domain-claims, unique-index, migration, sqlite, postgres]

requires:
  - phase: 09-event-recorder
    provides: closed phase 9 baseline (unit 6781, BDD 1581)
provides:
  - "DomainClaims.claim refuses a second connection of one organization over the same protocol (memory and SQL twins)"
  - "migration organization_domain_claim_unique_domain_protocol (UNIQUE (domain, protocol)) behind a naming, non-deleting pre-check"
  - "unique-violation backstop on the claim insert mapped to DomainClaimTaken"
affects: [10-02, 10-03, 10-04, 10-05, 10-06, 10-07, 10-08]

actuals:
  tokens: 7000
  tasks: 2
  commits: 5
plan_head_before: fb0a2c39f66fb92edcf477517ca3a59af02d3adf
plan_head_after: 61b901bc6293687369fecfe60fe1a261b04ae835

tech-stack:
  added: []
  patterns:
    - "claim check ordering: foreign owner loop, then same-organization same-protocol duplicate, then replace own rows"
    - "plain-predicate Effect.catchIf(isUniqueViolation) backstop, as ConnectionRecords"
    - "migration pre-check groups and sorts in JS (BASE-06), fails invariantViolation, deletes nothing"

key-files:
  created:
    - packages/organization/test/OrganizationDomainClaimMigration.test.ts
    - .changeset/domain-claim-one-connection-per-protocol.md
  modified:
    - packages/organization/src/DomainClaims.ts
    - packages/organization/src/OrganizationMigrations.ts
    - packages/organization/test/contract/DomainClaims.ts
    - packages/saml/test/SamlDomainClaimMigration.test.ts
    - packages/organization/test/schema.sqlite.json
    - packages/saml/test/schema.sqlite.json
    - packages/scim/test/schema.sqlite.json

key-decisions:
  - "The duplicate check runs after the foreign-owner loop so a foreign domain is still named first (DOM-04)"
  - "The migration fails and names duplicates rather than deleting or choosing (CONTEXT decision 2)"

requirements-completed: [DOM-01, DOM-04]

duration: 7min
completed: 2026-12-02
status: complete
---

# Phase 10 Plan 01: One connection per protocol per domain Summary

**DomainClaims.claim now refuses a second connection of one organization over the same protocol on memory, SQLite and Postgres, backed by a UNIQUE (domain, protocol) index created by a migration that names duplicates and deletes nothing.**

## Performance

- **Duration:** about 7 min
- **Started:** 2026-12-02T13:50Z
- **Completed:** 2026-12-02T13:57Z
- **Tasks:** 2
- **Files modified:** 9 (2 created)

## Accomplishments
- Duplicate refusal in both `DomainClaims` twins (`DomainClaimTaken` naming the first duplicate in the order given; the first foreign domain still wins; own-set re-claim and both-protocol routing still allowed).
- `UNIQUE INDEX organization_domain_claim_domain_protocol` via migration `organization_domain_claim_unique_domain_protocol`; with duplicates it fails `organization.domainClaimDuplicate` naming each domain, protocol and sorted connection ids, leaving rows and schema untouched.
- Unique-violation on the claim insert maps to `DomainClaimTaken`; a non-unique constraint stays `StoreUnavailable` (`DomainClaims.claim`).

## Red run

Commit `70739570` (before the first `DomainClaims.ts` src change), `npx tsc -b tsconfig.json && npx vitest run packages/organization/test/Contract.test.ts`: 6 failed, 539 passed, and only these, each on memory and SQLite:
- `claim [atomic]: a second connection of one organization cannot claim a domain over the same protocol, and nothing changes` (duplicate accepted: `Effect.flip` on a success)
- `claim [atomic]: a refusal names the first foreign domain before any duplicate, and the first duplicate in the order given` (foreign half passed, duplicate half failed)
- `claim [race]: 8 connections of one organization racing for one domain over one protocol: exactly one holds it` (`expected 8 to equal 1`)

Migration test red (`2f3e3f3f`): the file failed at load with `no migration organization_domain_claim_unique_domain_protocol` (the plan's stated red; the migration did not exist, so zero tests were discovered rather than an assertion failing).

## Task Commits

1. **Task 1: refuse the same-protocol duplicate, red first** (tracer)
   - `720bd813` test: opposite-order cases get a protocol each (oracle edit, green)
   - `70739570` test: the three red duplicate cases
   - `36452144` feat: duplicate check in both twins, unique-violation backstop, SQL non-unique-constraint case
2. **Task 2: migration, tests, snapshots, changeset**
   - `2f3e3f3f` test: four migration cases (red)
   - `61b901bc` feat: migration, saml backfill test exclusion, three snapshots, changeset

**Plan metadata:** the docs commit following this summary.

## Files Created/Modified
- `packages/organization/src/DomainClaims.ts` - duplicate check, backstop, header sentence
- `packages/organization/src/OrganizationMigrations.ts` - the new migration with its pre-check
- `packages/organization/test/contract/DomainClaims.ts` - two edited and three new cases, one SQL-only case
- `packages/organization/test/OrganizationDomainClaimMigration.test.ts` - migration tests (new)
- `packages/saml/test/SamlDomainClaimMigration.test.ts` - `before` excludes the new migration
- `packages/{organization,saml,scim}/test/schema.sqlite.json` - snapshots: appended migration name (organization) and the new index entry only
- `.changeset/domain-claim-one-connection-per-protocol.md` - minor changeset with `Migration:` paragraph

## Decisions Made
None beyond the plan's discretion notes (check order, backstop pattern).

## Deviations from Plan

None - plan executed exactly as written. Notes (not deviations):
- Commit trailer: the harness attribution reminder specifies `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`, used on every commit instead of the plan's `Claude Opus 5.5` line.
- The module header edit rewrote the existing "owner may route it over both protocols, and over several connections" bullet to add the one-per-protocol qualification, instead of adding a separate sentence.
- The plan-head ledger file was recorded right after the first commit (from `HEAD~1`, equal to `fb0a2c39`); the measured count is unaffected.
- The plan text names `af1617ee` as baseline; HEAD at start was `fb0a2c39` (only docs commits later). Acceptance diffs were taken against `fb0a2c39`.

## Issues Encountered
None. `npx tsc -p tsconfig.test.json` prints two pre-existing `TS377149` warnings in `features/step-definitions/TestingHarnessSteps.ts` (not touched).

## Verification
- Task 1 verify: Contract, lifecycle, `ConnectionLifecyclePins`, `DomainClaims`, `SamlLifecyclePins`, `SamlDomainClaims`, `Sso` all pass (623 passed, 4 skipped); `tsc -p tsconfig.test.json` clean of errors.
- Postgres (`AWTHAQ_TEST_PG_PORT=55435`): Contract, DomainClaims, OrganizationConnectionLifecycle and `.sql` files: 598 passed, 1 skipped; both migration test files: 6 passed.
- Task 2 verify: 7 files, 557 passed; all acceptance greps pass; the three snapshot diffs contain only the new index entry (and the migration name in organization's list).
- `npx vitest run packages/organization packages/saml packages/scim`: 75 files passed (4 skipped), 1638 passed (13 skipped); baseline 74 files, 1627 tests, so +1 file, +11 tests (3 cases on 2 adapters, 1 SQL-only case, 4 migration cases).
- `pnpm test`: 432 files passed (9 skipped), 6792 passed, 2 expected fail, 29 skipped; Phase 9 close was 431 files, 6781: +1 file, +11 tests.
- `pnpm test:bdd`: 40 files, 1581 passed, 44 skipped; unchanged from Phase 9 close.
- Pins `OrganizationConnectionLifecycle.sql.test.ts`, `ConnectionLifecyclePins`, `SamlLifecyclePins`, `SamlDomainClaims`, `Sso.test.ts`: `git diff fb0a2c39` empty; lock key line unchanged.

## Known Stubs
None.

## Threat Flags
None. T-10-01 and T-10-02 mitigated as planned; T-10-03 held (explicit-path staging, no stash).

## Next Phase Readiness
Plan 10-02 (read side: `routes`/`domainsOf`) can build on a claim table that now guarantees one connection per (domain, protocol).

## TDD Gate Compliance
Task 1 and Task 2 each have a `test(10-01)` commit preceding its `feat(10-01)` commit. The Task 2 red was a module-load failure (migration absent), not an assertion failure, per the plan's own "red (no such migration)".

## Self-Check: PASSED
All created files exist and all five commit hashes (720bd813, 70739570, 36452144, 2f3e3f3f, 61b901bc) are ancestors of HEAD.

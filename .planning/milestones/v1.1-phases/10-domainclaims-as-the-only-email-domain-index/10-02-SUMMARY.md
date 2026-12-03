---
phase: 10-domainclaims-as-the-only-email-domain-index
plan: 02
subsystem: auth
tags: [organization, domain-claims, connection-lifecycle, read-side, cross-tenant]

requires:
  - phase: 10-01
    provides: UNIQUE(domain, protocol) claim index, so a domain has at most one route per protocol
provides:
  - "DomainClaims.routes(grant, domain) and domainsOf(grant, connectionId) in both twins, cross-tenant witnessed, JS code-unit order"
  - "OrganizationConnectionLifecycle.routes/domainsOf and the DomainRoute type"
  - "PreparedUpdate.previous and remove's previous parameter removed; the lifecycle reads the domains itself"
  - "the three domain-taken races proven on the lifecycle (memory, SQLite, Postgres)"
affects: [10-03, 10-04, 10-05, 10-06, 10-07, 10-08]

actuals:
  tokens: 40000
  tasks: 3
  commits: 3
plan_head_before: 742d5a56
plan_head_after: 6d3a656dd27cdc4c5364a6bbd2f86dd6fe9728fb

tech-stack:
  added: []
  patterns:
    - "records read takes a TenantScoped.CrossTenant witness; the exposed lifecycle mints its own, so callers need none"
    - "answer order is a JS sort (protocol, then domain), never SQL ORDER BY (BASE-06)"
    - "compensation restores what the lifecycle read through domainsOf just before the unit"

key-files:
  created:
    - .changeset/connection-lifecycle-read-side.md
  modified:
    - packages/organization/src/DomainClaims.ts
    - packages/organization/src/OrganizationConnectionLifecycle.ts
    - packages/organization/src/OrganizationConnections.ts
    - packages/saml/src/SamlConnections.ts
    - packages/organization/test/contract/DomainClaims.ts
    - packages/organization/test/OrganizationConnectionLifecycle.test.ts

key-decisions:
  - "Reads live on DomainClaims with an explicit witness; the lifecycle mints two witnesses with stated reasons (T-10-04)"
  - "The log message of a failed compensation now reads 'restoring the claims failed' (no 'previous' left in code)"

requirements-completed: []
status: complete
---

# Phase 10 Plan 02: Connection lifecycle read side Summary

**`routes(domain)` and `domainsOf(connectionId)` on the exposed connection lifecycle over two new cross-tenant `DomainClaims` reads, with the caller-supplied `previous` removed and the domain-taken races proven on the lifecycle.**

DOM-02 is not marked complete (it completes in plan 10-03); DOM-04 is shared by plans 10-01..10-08 and stays open.

## Commits

| Task | Commit | What |
| ---- | ------ | ---- |
| 1 | 2181f95c | `DomainClaims.routes`/`domainsOf` (both twins), lifecycle reads, `DomainRoute`, contract verdicts and `crossTenant` probes, lifecycle `read side` case |
| 2 | f635ca4e | `previous` removed from `PreparedUpdate` and `remove`; both stores stop passing it; changeset with `Migration:` line |
| 3 | 6d3a656d | `domain races` describe: 8 creates one organization, 8 creates 8 organizations, 8 updates onto one domain |

## Accomplishments

- Both reads are one SELECT (or one `Ref.get` on the memory twin), no lock; `routes` sorts by protocol and `domainsOf` by `.toSorted()` in JS, so `acme-corp.example` precedes `acme2.example` on Postgres too.
- `update` (when it names domains) and `remove` read the connection's domains through `domainsOf` right before their unit and restore that set if the write fails; `create` is unchanged.
- Every pre-existing lifecycle assertion holds with only the `previous:` fields (8) and the domain-list arguments of `remove` (5 calls) deleted; no case disagreed with the real claims. oxfmt collapsed three multi-line `remove(...)` calls to one line.

## Recorded mutation

Adding `ORDER BY domain` to the SQL `domainsOf` query and removing its `.toSorted()` turned exactly one Postgres case red: `domainsOf [read]: a connection's domains, ascending in code-unit order on every adapter` (sql leg): `expected [ 'acme2.example', …(2) ] to deeply equal [ 'acme-corp.example', …(2) ]`. Reverted from a saved copy and rebuilt with `tsc -b`; never staged or committed.

## Verification

- `npx tsc -b tsconfig.json` clean; `npx tsc -p tsconfig.test.json` only the pre-existing TS377149 warnings in `features/step-definitions/TestingHarnessSteps.ts`.
- Task 1: Contract + lifecycle tests 627 passed / 1 skipped (memory and SQLite); Postgres 628 passed / 1 skipped.
- Task 2: seven store and lifecycle files 94 passed / 1 skipped; Postgres lifecycle and `.sql` race file 50 passed / 1 skipped.
- Task 3: lifecycle file 53 passed / 1 skipped on SQLite and on Postgres.
- Whole `packages/organization packages/saml packages/scim`: 75 files passed, 4 skipped; 1680 tests passed, 13 skipped. `pnpm circular` and `pnpm check:transactions` clean.
- Acceptance counts re-measured at the current HEAD (baselines `@af1617ee` predate 10-01): `previous` in non-comment code is 0 in the lifecycle and both stores; `^\s*previous:` in the lifecycle test is 0; `^Migration:` in the changeset is 1; `domain races` 1, `.routes(`/`.domainsOf(` 9, `contested.example` 6; `git diff 742d5a56` of `OrganizationConnectionLifecycle.sql.test.ts`, `ConnectionLifecyclePins.test.ts`, `SamlLifecyclePins.test.ts` is empty.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Reworded the compensation log message**
- **Found during:** Task 2 acceptance
- **Issue:** the plan allowed the log string "restoring the previous claims failed" to stay, but its own acceptance grep (non-comment `previous` count 0) counts that line.
- **Fix:** message is now "restoring the claims failed"; no test or other code matches the old text.
- **Files modified:** packages/organization/src/OrganizationConnectionLifecycle.ts
- **Commit:** f635ca4e

**2. Branch.** Execution resumed on `gsd/phase-10` (cut from `main` at 742d5a56) because the previous executor stopped before its first commit with HEAD on the protected `main`; the user chose that branch.

Otherwise the plan executed as written. Commit trailers use `Co-Authored-By: Claude Sonnet 5.5` per the session's attribution instruction, not the plan's Opus line.

## Known Stubs

None.

## Threat Flags

None. The new reads are the planned T-10-04 surface: witness-gated, ids/protocol/domain names only.

## Self-Check: PASSED

- Commits 2181f95c, f635ca4e, 6d3a656d are ancestors of HEAD.
- `.changeset/connection-lifecycle-read-side.md` and all modified files exist.

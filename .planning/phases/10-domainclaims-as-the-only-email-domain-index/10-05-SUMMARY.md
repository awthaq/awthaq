---
phase: 10-domainclaims-as-the-only-email-domain-index
plan: 05
subsystem: auth
tags: [saml, connection-records, domain-claims, views, email-trust]

requires:
  - phase: 10-02
    provides: OrganizationConnectionLifecycle.domainsOf and routes (the read side the view and the trust read compose from)
  - phase: 10-03
    provides: Sso and the SAML store's discover through lifecycle.routes, so nothing reads the records for a domain any more
provides:
  - "SamlRecords without emailDomains, findByDomain or any statement over saml_connection_domain"
  - "SamlConnections.SamlConnectionView: SamlConnectionStore answers record plus emailDomains from the claims"
  - "Saml.signIn email trust read through lifecycle.domainsOf, failing closed"
  - "changeset saml-connection-records-without-domains with a Migration line"
affects: [10-06, 10-07, 10-08]

actuals:
  tokens: 40000
  tasks: 3
  commits: 3
plan_head_before: 8e07e50b4b4d405d66a5ad6b8e027729debc8f71
plan_head_after: f580f01829ae445229e93ae8b9cc4d5ebb0b3f10

tech-stack:
  added: []
  patterns:
    - "a store view is composed from two reads: the row from the records, the domains from the claims"
    - "email trust is a per-sign-in read of the claims, never a cached or record-held list"

key-files:
  created:
    - .changeset/saml-connection-records-without-domains.md
  modified:
    - packages/saml/src/SamlConnections.ts
    - packages/saml/src/SamlAdmin.ts
    - packages/saml/src/Saml.ts
    - packages/saml/src/SamlRecords.ts
    - packages/saml/test/contract/SamlRecords.ts
    - packages/saml/test/SamlOrganizationDeletion.test.ts
    - packages/saml/test/RecordOrderPins.test.ts

key-decisions:
  - "SamlConnectionStore keeps an internal recordOf (row only) for update, refreshMetadata and remove, and composes the view only in get: the write paths already hold or receive the domains, so no extra domainsOf read per write"
  - "The lifecycle write maps the record to { record, emailDomains } (the 10-04 shape), so create and a domain-naming update answer the claimed set, sorted with the default code-unit sort"
  - "SamlRecords.refresh stays in the Shape (public) though it is now the same row write as update; RefreshPatch is now an alias of ConnectionPatch"
  - "A trusted-domain read failure fails the sign-in with StoreUnavailable; nothing between domainsOf and signIn's caller catches it"

requirements-completed: []
status: complete
---

# Phase 10 Plan 05: SAML records without domains Summary

**The SAML connection records no longer store or read email domains; `SamlConnectionStore` answers `SamlConnectionView` with `emailDomains` composed from the lifecycle's claims, and a SAML sign-in through a connection that trusts email reads the trusted domains from `lifecycle.domainsOf` (fail closed).**

DOM-03 is half done on the SAML side here (OIDC in 10-04, completion with the table drop in 10-07), so it is not marked complete. DOM-04 is shared by plans 10-01..10-08 and stays open. `requirements-completed` is empty on purpose.

## Commits

| Commit | Task | What |
| ------ | ---- | ---- |
| 95f28f84 | 1 (tracer) | `SamlConnectionView`, `viewOf`; create/update/get/list/refreshMetadata answer the view; `SamlAdmin.toDto` takes the view; `signIn` reads `lifecycle.domainsOf` when `trustsEmail`. Records still carried domains: every answer identical. |
| 191515a6 | 2 | records without domains; contract trimmed (deleted properties named in the message); `SamlOrganizationDeletion` asserts through `lifecycle.routes`; changeset |
| f580f018 | 3 | `RecordOrderPins.test.ts` (saml): the `emailDomains: [],` line only. `git show --stat` touches that file only, one deleted line |

The plan text says commits end with `Claude Opus 5.5`; the runtime's attribution reminder (Sonnet 5.5) takes precedence, as in plans 10-03 and 10-04.

Tracer gate (auto, verify-only): the Task 1 verify set (Saml, SamlConnections, SamlAdmin, SamlLifecyclePins, SamlDomainClaims, Sso, SsoDiscoveryPins: 7 files, 90 tests) plus the test-program type-check and `pnpm test:bdd` (1581 passed) ran green before Task 2.

## Deleted records-contract properties and what proves each now

| Deleted from the SAML records contract | Now proven by |
| --- | --- |
| "BEH-EA-241: a domain cannot be claimed twice, and a refused create leaves no half-made connection" | DomainClaims contract "another organization cannot claim a domain, over any protocol, and nothing changes"; lifecycle compensation cases; `SamlLifecyclePins` (unedited) pins the `SamlDomainTaken` tag |
| "8 creates claiming one domain store exactly one connection; the losers leave nothing behind" and "8 connections moving onto one domain: exactly one holds it" | DomainClaims "8 organizations racing to claim one domain: exactly one owns it", "8 connections of one organization racing for one domain over one protocol: exactly one holds it"; lifecycle `domain races` |
| "a domain routes to exactly one connection, across organizations" (`findByDomain`) and its isolation entry | DomainClaims routes cases ("an unclaimed domain routes nowhere", one route per protocol whatever the ambient tenant); `SamlDomainClaims` |
| update: domains replaced (ascending), a clash keeps the old set | DomainClaims "claiming a smaller set releases the domains dropped, and only those", "a refusal names the first foreign domain before any duplicate" |
| create/read: `emailDomains` ascending (plan 24 R5) | DomainClaims "a connection's domains, ascending in code-unit order on every adapter"; view order is the JS default sort |
| removal frees the domains; updates racing the removal never bring a domain back | DomainClaims "a domain is released only when its last claiming connection lets go"; lifecycle remove and compensation cases; `SamlOrganizationDeletion` now asserts through `lifecycle.routes` |
| the two `sql` cases over `saml_connection_domain` (non-unique constraint failure on create, failure replacing domains on update) | DomainClaims non-unique-constraint `sql` case; lifecycle compensation cases |
| `saml_connection_domain` tenancy case | dropped from `covers` (the table stays declared until 10-07) |

The remaining cases were renamed so they promise no domains. `create` was re-classified from `atomic` to `write` (its only race case was the domain race); `update` keeps its racing-removal case and stays `atomic`.

## Verification

- `npx tsc -b tsconfig.json` clean. `npx tsc -p tsconfig.test.json`: red only for `RecordOrderPins.test.ts` between commits 191515a6 and f580f018 (as flagged), then only the pre-existing `schemaClassObjectLiteral` warnings.
- Task 2 verify set (Contract, SamlOrganizationDeletion, SamlConnections, SamlAdmin, Saml, SamlSlo, SamlLifecyclePins, SamlDomainClaims, Sso, RecordOrderPins): 10 files, 205 tests passed. Postgres (`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg`) on Contract + SamlOrganizationDeletion + SamlDomainClaims: 3 files, 105 passed; `RecordOrderPins.test.ts`: 4 passed.
- `pnpm test`: 434 files passed, 9 skipped; 6789 tests passed, 2 expected fail, 29 skipped. Delta against the 10-04 close (6828 passed): -39, the SAML contract cases deleted or merged times the adapters that run it (memory, SQLite, libSQL where it runs); no failure. `pnpm test:bdd`: 40 files, 1581 passed, 44 skipped (identical to the 10-04 close, so BDD delta 0). `pnpm circular` exit 0.
- `pnpm knip` exits 1 only on 165 "unused files" that are all untracked tool directories (`.claude/`, `.reports/`, `.codex/`, `.agents/`, `examples/prototype-devtools/`); no finding in tracked source. Pre-existing and not caused by this plan.
- Acceptance greps re-measured at HEAD (non-comment lines): `SamlConnectionView` 7 in `SamlConnections.ts` (>=6); `lifecycle.domainsOf` 4 in `SamlConnections.ts` (>=2) and 1 in `Saml.ts`; `emailDomains` 0 in `Saml.ts`; `SamlConnectionView` 2 in `SamlAdmin.ts`; `saml_connection_domain`, `findByDomain`, `emailDomains` 0 in `SamlRecords.ts`; `findByDomain` and `saml_connection_domain` 0 in the contract; `findByDomain` 0 in `SamlOrganizationDeletion.test.ts`; `emailDomains` 0 in `RecordOrderPins.test.ts`; changeset `^Migration:` 1. `git diff 8e07e50b` (used in place of af1617ee, because plans 10-01..10-04 landed) is empty for `Saml.test.ts`, `SamlAdmin.test.ts`, `SamlConnections.test.ts`, `SamlLifecyclePins.test.ts`, `SamlDomainClaims.test.ts`, `Sso.test.ts`, `SsoDiscoveryPins.test.ts` and for `features/`.

## Deviations from Plan

**1. [Rule 3 - Blocking] The lifecycle write returns record and domains** (same as 10-04)
- **Found during:** Task 1
- **Issue:** the view is built after `lifecycle.create`/`update` returns, but the normalised domains are computed in the `prepare` effect
- **Fix:** the write maps the record to `{ record, emailDomains }`
- **Commit:** 95f28f84

**2. [Rule 1 - Simplification, consequence of the strip] records writes lost their transactions**
- **Found during:** Task 2
- **Issue:** `create`, `update` and `refresh` were transactions only to keep the row and its domain rows together; with one statement each they are dead code. `remove` stays a transaction (row, SP keys, sessions)
- **Fix:** single statements with `unavailable(...)` labelling; the memory twin's `create` no longer goes through `Result`
- **Commit:** 191515a6

**3. Internal `recordOf` in the store (small addition).** `get` now composes the view, so `update`, `refreshMetadata` and `remove`, which only need the row, use a row-only `recordOf` instead of paying a `domainsOf` read each. No behaviour change.

**Total deviations:** 2 auto-fixed (Rule 3, Rule 1), 1 note. **Impact:** none on behaviour; every view answer, the DTO and every pin is unchanged.

## Known Stubs

None.

## Threat Flags

None. T-10-12 (email trust reads `lifecycle.domainsOf(connection.id)` only when `trustsEmail`; the BEH-EA-245 account-linking cases and the BDD trust scenario pass unedited; a failed read propagates as `StoreUnavailable`), T-10-13 (domains read only for an id the store or `signIn` already resolved; DTO fields unchanged) and T-10-25 (uniqueness proven by the DomainClaims contract and lifecycle `domain races`; `SamlLifecyclePins` and `SamlDomainClaims` unedited) are mitigated as planned.

## Flagged for the verifier

- The fail-closed behaviour of the trust read on an outage is a judgment check, as the plan flagged (no fault-injection case): `domainsOf` fails with `StoreUnavailable`, `signIn` does not catch it, and the ACS chain only catches `AssertionInvalid`.
- `list` reads `domainsOf` once per connection (N+1 reads, sequential); a batch read on `DomainClaims` is the upgrade if a listing grows.
- Postgres view order for domains differing only in punctuation or non-ASCII letters can change (JS code-unit sort replaces the SQL `ORDER BY`); stated in the changeset (BASE-06).
- `SamlRecords.refresh` and `update` are now the same write; kept as two Shape members because `refresh` is public API.

## Next

Ready for 10-06 (OIDC domain table drop) and 10-07 (SAML `drop_saml_connection_domain`, DOM-03 completion).

## Self-Check: PASSED

Created and modified files exist; commits 95f28f84, 191515a6, f580f018 are on `gsd/phase-10`.

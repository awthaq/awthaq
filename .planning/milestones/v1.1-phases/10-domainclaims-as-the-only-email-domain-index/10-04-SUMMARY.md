---
phase: 10-domainclaims-as-the-only-email-domain-index
plan: 04
subsystem: auth
tags: [organization, oidc, connection-records, domain-claims, views]

requires:
  - phase: 10-02
    provides: OrganizationConnectionLifecycle.domainsOf and routes (the read side the views compose from)
  - phase: 10-03
    provides: discovery through lifecycle.routes, so nothing reads the records for a domain any more
provides:
  - "OIDC ConnectionRecords without emailDomains, findByEmailDomain or any statement over organization_oauth_connection_domain"
  - "OrganizationConnectionStore views whose emailDomains come from the claims (write paths from the set just claimed, read paths from lifecycle.domainsOf)"
  - "libSQL running the DomainClaims suite beside ConnectionRecords"
  - "changeset oidc-connection-records-without-domains with a Migration line"
affects: [10-05, 10-06, 10-07, 10-08]

actuals:
  tokens: 40000
  tasks: 2
  commits: 4
plan_head_before: 90a245065112a7b5568856ecd91738c7a2abed95
plan_head_after: 2ac21cb298d195fea8bd44c6d09b42b52a298644

tech-stack:
  added: []
  patterns:
    - "a store view is composed from two reads: the row from the records, the domains from the claims"
    - "a records layer with one statement per write needs no transaction"

key-files:
  created:
    - .changeset/oidc-connection-records-without-domains.md
  modified:
    - packages/organization/src/ConnectionRecords.ts
    - packages/organization/src/OrganizationConnections.ts
    - packages/organization/test/contract/ConnectionRecords.ts
    - packages/organization/test/ConnectionRecords.test.ts
    - packages/organization/test/OrganizationConnections.test.ts
    - packages/organization/test/RecordOrderPins.test.ts
    - packages/organization/test/Contract.test.ts

key-decisions:
  - "The lifecycle's write returns the record together with the domains the prepare step normalised, so create and a domain-naming update answer the claimed set without a second read"
  - "With the domain table gone, the records' create, update and removal are single statements: their transactions and catchTag(SqlError) wrappers went, errors go through the same unavailable(...) labelling as the reads"
  - "ConnectionDomainTaken stays declared in ConnectionRecords.ts (public import path, built by the OIDC descriptor's taken); only the records' error unions lose it"

requirements-completed: []
status: complete
---

# Phase 10 Plan 04: OIDC records without domains Summary

**The OIDC connection records no longer store or read email domains; `OrganizationConnectionStore` composes each view's `emailDomains` from the lifecycle's claims (the claimed set on create and on a domain-naming update, `domainsOf` on `list` and a domain-less update), sorted in JS code-unit order.**

DOM-03 is half done (OIDC; SAML in 10-05, completion in 10-07), so it is not marked complete here. DOM-04 is shared by plans 10-01..10-08 and stays open. `requirements-completed` is empty on purpose.

## Commits

| Commit | Task | What |
| ------ | ---- | ---- |
| 78313c6b | 1A | `toView(record, emailDomains)`; create/update/list compose from the claims; one new view-order case (green, records unchanged) |
| e9be71aa | 1B | records without domains; contract and store tests updated; deleted properties named in the message |
| 599f487c | 2A | `RecordOrderPins.test.ts`: helper loses the `domain` parameter only (the pin commit); `git show --stat` touches that file only and no changed line contains `assert` |
| 2ac21cb2 | 2B | libSQL runs `DomainClaims` + `ConnectionRecords`; changeset |

The plan text says commits end with `Claude Opus 5.5`; the runtime's attribution reminder (Sonnet 5.5) takes precedence, as in plan 10-03.

## Deleted records-contract properties and what proves each now

| Deleted from the OIDC records contract | Now proven by |
| --- | --- |
| "8 connections racing for one domain: exactly one holds it" | DomainClaims contract "8 organizations racing to claim one domain: exactly one owns it" and "8 connections of one organization racing for one domain over one protocol: exactly one holds it"; lifecycle `domain races` (10-02) |
| "emailDomains is answered sorted on create and every read (plan 24 R4)" | DomainClaims "a connection's domains, ascending in code-unit order on every adapter"; the new `OrganizationConnections` case "a view answers its claimed domains in code-unit order on create, list and an update naming none" |
| "an email domain routes to exactly one connection across organizations" (incl. the failed create leaves nothing behind) | DomainClaims "another organization cannot claim a domain, over any protocol, and nothing changes" and "a domain routed over both protocols answers one route per protocol, oauth before saml, whatever the ambient tenant"; `ConnectionLifecyclePins` (unedited) pins `ConnectionDomainTaken` |
| list/remove: a removed connection frees its domain | DomainClaims "a domain is released only when its last claiming connection lets go"; `OrganizationConnections` deletion case (below) |
| update: domains replaced atomically, a clash keeps the old set | DomainClaims "claiming a smaller set releases the domains dropped, and only those", "a refusal names the first foreign domain before any duplicate, ..." |
| removeAllForOrganization frees domains | DomainClaims "releasing an organization frees every domain it owned, and no other's" |
| `findByEmailDomain` verdict, isolation entry; `organization_oauth_connection_domain` tenancy case | operation removed; `DomainClaims` routes cases ("an unclaimed domain routes nowhere", ...) and its own tenancy |

The remaining records cases were renamed so they no longer promise domains, and `create` was re-classified from `atomic` to `write` (its only race case was the domain race; `update` keeps its C6 race and stays `atomic`).

## Verification

- `npx tsc -b tsconfig.json` clean. `npx tsc -p tsconfig.test.json`: only the pre-existing `schemaClassObjectLiteral` warnings (it was red for `RecordOrderPins` between commits 1B and 2A, as the plan flagged).
- Task 1 verify set (Contract, ConnectionRecords, OrganizationConnections, ConnectionLifecyclePins, OrganizationConnectionLifecycle, RecordOrderPins, Sso, SsoDiscoveryPins): 8 files, 653 tests passed, 1 skipped.
- `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` on `Contract.test.ts` + `OrganizationConnectionLifecycle.test.ts`: 2 files, 600 passed, 1 skipped; on `RecordOrderPins.test.ts`: 6 passed.
- libSQL runs 18 `DomainClaims` cases (verbose reporter) as well as `ConnectionRecords`.
- `pnpm test`: 434 files passed, 9 skipped; 6828 tests passed, 2 expected fail, 29 skipped. `pnpm test:bdd`: 40 files, 1581 passed, 44 skipped (identical to the 10-03 close, so BDD delta from this plan is 0). No Phase 9 close figure for the unit suite was available to diff against; no failure.
- `pnpm circular` exit 0.
- Acceptance greps, re-measured at HEAD (non-comment lines): `organization_oauth_connection_domain` 0, `findByEmailDomain` 0, `emailDomains` 0 in `ConnectionRecords.ts`; `lifecycle.domainsOf` 2 in `OrganizationConnections.ts`; `findByEmailDomain` 0 in the contract and in `OrganizationConnections.test.ts`; `emailDomains` 0 in `RecordOrderPins.test.ts`; `awthaq/organization/records/DomainClaims` 2 in `Contract.test.ts`; changeset `^Migration:` 1; `ConnectionDomainTaken` still declared and exported. `git diff 90a24506` (used in place of af1617ee, because plans 10-01..10-03 landed) is empty for `ConnectionLifecyclePins.test.ts`, `Sso.test.ts`, `SsoDiscoveryPins.test.ts`.

## Deviations from Plan

**1. [Rule 3 - Blocking] The lifecycle write returns record and domains**
- **Found during:** Task 1 commit A
- **Issue:** the normalised patch domains are computed inside the `prepare` effect, but the view is built after `lifecycle.create`/`update` returns the write's value
- **Fix:** the `write` maps the record to `{ record, emailDomains }`, so no extra read and no outer re-normalisation (the plan's "write paths compose from the set the lifecycle just claimed")
- **Commit:** 78313c6b

**2. [Rule 1 - Simplification, consequence of the strip] records writes lost their transactions**
- **Found during:** Task 1 commit B
- **Issue:** `write`, `rewrite`, `remove` and `removeAllForOrganization` were transactions only to keep the row and its domain rows together; with one statement each the transaction is dead code, and `SqlTransaction`/`TenantScoped` became unused imports
- **Fix:** single statements with `unavailable(...)` labelling; the memory twin's `create` no longer goes through `Result`
- **Commit:** e9be71aa

**3. Remove case gained one assertion.** In "removes the connection; a second remove is ConnectionRecordNotFound" the deleted `findByEmailDomain` assertion was replaced by `findById` being `None`, so the case still proves the removal.

**Total deviations:** 2 auto-fixed (Rule 3, Rule 1), 1 test note. **Impact:** none on behaviour; every view answer and every pin is unchanged.

## Known Stubs

None.

## Threat Flags

None. T-10-10 (views call `domainsOf` only with the id of a record the store has just read under its own scope: `list` iterates `listByOrganization` rows, update/create use the id the store itself holds) and T-10-11 (uniqueness proven by the DomainClaims contract and lifecycle `domain races` on memory, SQLite and Postgres, now also libSQL; `ConnectionLifecyclePins` unedited) are mitigated as planned.

## Flagged for the verifier

- `list` reads `domainsOf` once per connection (N+1 reads), sequentially; a batch read on `DomainClaims` is the upgrade if a listing grows (plan's flagged assumption).
- Postgres view order for domains differing only in punctuation or non-ASCII letters can change (JS code-unit sort replaces the SQL `ORDER BY`); stated in the changeset (BASE-06).

## Next

Ready for 10-05 (SAML records without domains, `SamlConnectionView`, email trust through `domainsOf`), which shares no file with this plan.

## Self-Check: PASSED

Created and modified files exist; commits 78313c6b, e9be71aa, 599f487c, 2ac21cb2 are on `gsd/phase-10`.

---
phase: 13-one-declared-order-per-records-listing
plan: 09
subsystem: database
tags: [ordering, keyset, records-contract, passkey, plugin-template, collation, sql, postgres]

requires:
  - phase: 13-02
    provides: Keyset.Order/sorted, KeysetSql.orderBy, the list verdict and its generated tied-rows case
  - phase: 13-03
    provides: the collation branch and the unordered form of the list verdict
  - phase: 13-08
    provides: the adoption pattern (collation-defined ids, BASE-06 arrangement)
provides:
  - "PasskeyCredentials.credentialOrder (createdAt asc, id asc collation): listByUser derived on both adapters"
  - "Template.noteOrder (created asc, id asc canonical): the plugin template's listByOwner derived on both adapters, tenant predicate kept"
  - "six operations outside the census (DomainClaims.routes/domainsOf, RoleAssignments.roleNames/holders/outside, TwoFactorRecoveryCodes.listUnused) on the unordered list form: nine cases kept, six exemption notes"
affects: [13-10, 13-11, 13-12]

tech-stack:
  added: []
  patterns:
    - "an operation that promises no order takes { list: { unordered: <reason>, cases } } so its cases are kept and the reason is shown as an exemption note"

key-files:
  created: []
  modified:
    - packages/passkey/src/PasskeyCredentials.ts
    - packages/passkey/test/contract/PasskeyCredentials.ts
    - examples/plugin-template/src/Template.ts
    - examples/plugin-template/test/contract/NoteRecords.ts
    - packages/organization/test/contract/DomainClaims.ts
    - packages/roles/test/contract/RoleAssignments.ts
    - packages/two-factor/test/contract/TwoFactorRecoveryCodes.ts

key-decisions:
  - "authenticator credential ids are not canonical, so credentialOrder declares id text: collation and is proven by self-consistency on every backend; no COLLATE"
  - "the template note ids are minted uuidV7, so noteOrder declares id text: canonical; its arrangement reads the minted ids back from create"
  - "the six unordered operations use the census reasons verbatim; no consumer depends on their order, so no wording was adjusted"

patterns-established:
  - "the plugin template shows plugin authors the declared order, both adapters derived from it, and a list verdict with an arrangement"

requirements-completed: []
requirements-groundwork: [ORD-02, ORD-03, ORD-04]

duration: about 25 min
completed: 2026-12-03
status: complete

actuals:
  tokens: 9000
  tasks: 3
  commits: 3
plan_head_before: 6b104f724a0be434d0c12f9b00d844514d430776
plan_head_after: 1fa53dd2851c445e79e1a8387a372ffd1fd63894

coverage:
  - id: D1
    description: "PasskeyCredentials.listByUser in (createdAt asc, id asc) with collation-defined ids, BASE-06 strings, another user's credential excluded, on memory and SQL"
    requirement: ORD-02
    verification:
      - kind: integration
        ref: "packages/passkey/test/Contract.test.ts (memory, SQLite, and pnpm test:pg on Postgres)"
        status: pass
    human_judgment: false
  - id: D2
    description: "The plugin template's NoteRecords.listByOwner declares noteOrder; the tenant predicate stays in the derived statement; the suite shows the list verdict"
    requirement: ORD-04
    verification:
      - kind: integration
        ref: "examples/plugin-template/test (Contract, Template, Schema.lock unedited) and pnpm test:pg examples/plugin-template/test/Contract.test.ts"
        status: pass
    human_judgment: false
  - id: D3
    description: "Six unordered operations keep their nine cases and each shows an exemption note with its reason; all consumers read, none order-dependent"
    requirement: ORD-03
    verification:
      - kind: integration
        ref: "13-cases-kept.sh on the three suites (kept); packages/roles/test/Contract.test.ts verbose shows three 'is exempt: declares no order: set read' notes"
        status: pass
    human_judgment: false
---

# Phase 13 Plan 09: Passkey, plugin template and unordered operations Summary

**`PasskeyCredentials.listByUser` and the plugin template's `listByOwner` each declare one order that both adapters derive from (`credentialOrder` with a collation-defined id, `noteOrder` with canonical uuidV7 ids and the tenant predicate kept), and six outside-census operations keep their nine cases under the `unordered` list form with recorded reasons.**

## Accomplishments

- **Passkey (`3527196b`):** `credentialOrder` over `PasskeyCredentialRecord`, `createdAt` asc then `id` asc `text: "collation"`. Memory `listByUser` returns `Keyset.sorted(credentialOrder, <the user's credentials>)`; SQL keeps `WHERE "userId" = ...` and writes `ORDER BY ${KeysetSql.orderBy(credentialOrder)(sql)}`. The suite takes `list`: five BASE-06 ids at one instant, `key2` a millisecond later (TestClock), another user's credential that must not be listed; the existing case moved into `cases`.
- **Plugin template (`6345ae9b`):** `noteOrder` (column `created` asc, `id` asc canonical) with a doc comment for plugin authors; memory sorts after the owner and tenant filter, SQL keeps `owner = ... AND TenantScoped.predicate(sql, "tenantId", seen)` and derives the `ORDER BY`. The suite arranges two tied notes (ids read back from `create`, sorted by the runner), one later note and another owner's note. The file's suite comment now mentions the `list` verdict. `Template.test.ts` and `Schema.lock.test.ts` pass unedited.
- **Unordered operations (`1fa53dd2`, tests only):** `DomainClaims.routes` and `domainsOf` (reason: sorted in code on both adapters, Phase 10, BASE-06), `RoleAssignments.roleNames`, `holders`, `outside` (reason: set read), `TwoFactorRecoveryCodes.listUnused` (reason: order unobservable). No src file of the three stores changed (`git diff --quiet 29778433` on them exits 0).

## Generated cases and exemption notes seen passing (`vitest --reporter=verbose`)

| Operation | Title | memory | sql |
|-----------|-------|--------|-----|
| `PasskeyCredentials.listByUser` | `listByUser [list]: the declared order (createdAt asc, id asc) on tied rows` | pass | pass |
| `NoteRecords.listByOwner` | `listByOwner [list]: the declared order (created asc, id asc) on tied rows` | pass | pass |
| `RoleAssignments.roleNames`, `holders`, `outside` | `<op> is exempt: declares no order: set read: consumers use the answer as a set` | pass | n/a (note) |

Both new generated cases also pass on Postgres. Existing cases of every operation ran under `[list]` unchanged; `13-cases-kept.sh` printed `kept` for all five suites before each commit.

## Consumers read (task 3 step 1; none depends on the order)

| Consumer (file:line) | Operation | Use |
|---|---|---|
| `OrganizationConnectionLifecycle.ts:216` | `routes` | pass-through to callers, which look a route up by field (below) |
| `OrganizationConnectionLifecycle.ts:219` | `domainsOf` | pass-through |
| `OrganizationConnectionLifecycle.ts:336` and `:374` | `domainsOf` (`before`) | the set re-claimed by `reclaim` (`:261`) on compensation: set |
| `OrganizationConnections.ts:536` | `domainsOf` | the domains of an update that names none, shown in the view: display |
| `OrganizationConnections.ts:566` | `viewDomains.toSorted()` | the view sorts the domains itself: display |
| `OrganizationConnections.ts:597` (`list`) | `domainsOf` per connection | display |
| `OrganizationConnections.ts:611` | `routes` | `.find` by `protocol`: lookup by field |
| `Sso.ts:231-232` | `routes` | `.find` by `protocol === "saml"`: lookup by field |
| `SamlConnections.ts:519-520` | `routes` | `.find` by `protocol`: lookup by field |
| `SamlConnections.ts:409`, `:444`, `:468`, `:491`, `:539` | `domainsOf` | display (the connection view; `:468` sorts the view's domains itself) |
| `Saml.ts:1152` | `domainsOf` | handed to `FederatedIdentity.trusted(domains)`, a trusted-domain list: membership |
| `Roles.ts:180-182` | `roleNames`, `holders`, `outside` | pass-through (`listRoleNames`, `holders`, `listUnknownAssignments`; no other src caller of `listUnknownAssignments`) |
| `Roles.ts:212` | `roleNames` | mapped over each name to its catalog role: set |
| `Roles.ts:245` | `roleNames` | data export list: display |
| `Roles.ts:255-257` | `roleNames` | revokes every name in turn: set |
| `RolesAdmin.ts:100` | `roleNames` | DTO of role names: display |
| `cli/src/Seed.ts:103-104` | `holders` | `holders.length > 0`: count |
| `SecondFactor.ts:394-399` | `listUnused` | verifies every unused hash with no early exit (`matched` is kept, loop never breaks): order unobservable |

Passkey callers of `listByUser` (task 1): `Passkey.ts:602` (data export: display), `:858` (`excludeCredentials` map: set), `:1030` (`allowCredentials` map and an `owned.length > 0` test: set/count), `:1108` (`listCredentials`: display), `:1118` (`signals`: map), `:1176` (`requestOptions` allow list: set). None takes a first element.

## Postgres and gate results

| Check | Result |
|-------|--------|
| `npx tsc -b tsconfig.json` | clean after every task |
| `vitest run packages/passkey/test` | `Tests 316 passed (316)` |
| `vitest run examples/plugin-template` | `Tests 57 passed (57)` |
| `vitest run packages/organization/test/Contract.test.ts packages/roles/test packages/two-factor/test` | `Test Files 15 passed (15)`, `Tests 794 passed (794)` |
| `env -u AWTHAQ_POSTGRES_URL pnpm test` (before the last commit) | `Test Files 443 passed \| 11 skipped (454)`, `Tests 7017 passed \| 2 expected fail \| 54 skipped (7073)`; no intermittent seen |
| `env -u AWTHAQ_POSTGRES_URL pnpm test:bdd` | `Test Files 41 passed (41)`, `Tests 1587 passed \| 45 skipped (1632)` |
| `pnpm test:pg` on passkey, plugin-template, organization, roles, two-factor Contract files | `Test Files 5 passed (5)`, `Tests 857 passed (857)` |
| `pnpm test:pg` passkey alone / plugin-template alone (task gates) | `Tests 110 passed (110)` / `Tests 32 passed (32)` |
| `13-cases-kept.sh` | `kept` for all five suites before each commit |
| `docker ps -a \| grep -c awthaq-test-pg` | 0 after every run; no `dawa-*` container touched |
| `pnpm check:error-tags` | `165 internal and 137 wire error tags` (baseline) |
| `pnpm circular` | no findings |
| `npx oxlint` on `examples/plugin-template` and `packages/passkey/src` | clean |

Acceptance greps (final): `KeysetSql.orderBy(credentialOrder)` 1; `text: "collation"` in `PasskeyCredentials.ts` 1; `order: PasskeyCredentials.credentialOrder` 1; `ORDER BY created ASC` in `Template.ts` 0; `KeysetSql.orderBy(noteOrder)` 1; the tenant predicate and derived order in one statement 1 (matches with `grep -F`; the plan's BRE pattern contains `${`/`)}` and returns 0 as a regex though the text is present); `unordered:` counts 2, 3, 1.

## Task Commits

1. Task 1: `3527196b` (feat, passkey credentials list in credentialOrder)
2. Task 2: `6345ae9b` (feat, the plugin template declares noteOrder)
3. Task 3: `1fa53dd2` (test, unordered operations keep their cases and state why)

**Plan metadata:** the `docs(13-09)` commit that follows this file.

## Deviations from Plan

None - plan executed exactly as written. (Task 1 and Task 2 land order, suite flip and adapters in one commit each, as the plan's execution rules require for listings that are unordered today.)

## Known Stubs

None.

## Threat Flags

None. T-13-27 mitigated (`WHERE "userId"` kept; the arrangement holds another user's credential). T-13-28 mitigated (the `TenantScoped.predicate` stays in the statement with the derived `ORDER BY`; the template tenancy suite ran on Postgres with RLS). T-13-29 mitigated (cases kept by name; every consumer read and recorded above, none order-dependent).

## Issues Encountered

None. No known intermittent (StoreContract `:memory:` case, TenantMiddleware 404) appeared. ORD-02, ORD-03 and ORD-04 are shared with later plans and are not marked complete.

## Next Phase Readiness

Ready for 13-10. `13-ORDER-CENSUS.md` default mode may report moved base `file:line` tokens for `PasskeyCredentials.ts` and `Template.ts` (13-10 owns it, not rerun here).

## Self-Check: PASSED

- All three task commits are ancestors of HEAD (`git rev-list --count 6b104f72..HEAD` is 3, measured from the ledger).
- Modified files exist and carry their exports: `credentialOrder`, `noteOrder`; the three unordered suites carry `unordered:`.
- Acceptance criteria and plan-level verification re-run as listed above.

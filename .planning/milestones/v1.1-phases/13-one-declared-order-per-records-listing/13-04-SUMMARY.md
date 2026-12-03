---
phase: 13-one-declared-order-per-records-listing
plan: 04
subsystem: database
tags: [ordering, keyset, organization, membership, invitation, org-role, records-contract, sql, postgres]

requires:
  - phase: 13-02
    provides: Keyset.Order/sorted, KeysetSql.orderBy, the list verdict and its generated tied-rows case
  - phase: 13-03
    provides: Keyset.reverse, ListArrangement.pages, the collation branch and the unordered form
provides:
  - "OrganizationRecords.pageOrder exported; listByIds answers in pageOrder, each organization once"
  - "MembershipRecords.membershipOrder; listByOrganization (offset, desc via Keyset.reverse) and listByUser derived from it on both adapters"
  - "InvitationRecords.invitationOrder for listByOrganization, listByEmail, listByInviter"
  - "OrgRoleRecords.orgRoleOrder for listByOrganization"
  - "eight organization listings on the list verdict, each with a generated case on memory, SQLite and Postgres"
affects: [13-05, 13-10, 13-11, 13-12]

tech-stack:
  added: []
  patterns:
    - "an offset-paged listing derives ORDER BY from its declaration before LIMIT/OFFSET: KeysetSql.orderBy(r.descending ? Keyset.reverse(order) : order)"
    - "a listing arrangement for a store that mints its own ids creates tied rows at one TestClock instant and a later row after TestClock.adjust, and names the ids the store returned"

key-files:
  created: []
  modified:
    - packages/organization/src/OrganizationRecords.ts
    - packages/organization/test/contract/OrganizationRecords.ts
    - packages/organization/src/MembershipRecords.ts
    - packages/organization/test/contract/MembershipRecords.ts
    - packages/organization/src/InvitationRecords.ts
    - packages/organization/test/contract/InvitationRecords.ts
    - packages/organization/src/OrgRoleRecords.ts
    - packages/organization/test/contract/OrgRoleRecords.ts

key-decisions:
  - "listByIds keeps no argument order: memory filters stored rows by a Set and sorts with Keyset.sorted(pageOrder), SQL appends the derived ORDER BY after IN; the empty-array guard stays"
  - "Membership offset paging orders before it windows: one statement ORDER BY ... LIMIT ... OFFSET with the descending order built once at module level as Keyset.reverse(membershipOrder)"
  - "the memory applySort helper and its Keyset.chronological call are deleted; applyPage is unchanged"

patterns-established:
  - "Already-ordered listing: commit 1 exports the order and flips the suite to list over today's adapters, commit 2 derives the adapters; unordered listing: order, suite and adapters in one commit"

requirements-completed: []
requirements-groundwork: [ORD-02, ORD-03, ORD-04]

duration: about 18 min
completed: 2026-12-03
status: complete

actuals:
  tokens: 12650
  tasks: 3
  commits: 6
plan_head_before: 620d153892786eaab02faabb1a113f8a7378ebcb
plan_head_after: 34a843caeb4f39b993fd04c91d941806c648b48b

coverage:
  - id: D1
    description: "OrganizationRecords.listPage on the list verdict with a pages walk, and listByIds chronological, each organization once, unknown ids ignored, [] for no ids"
    requirement: ORD-02
    verification:
      - kind: integration
        ref: "packages/organization/test/Contract.test.ts (memory, SQLite, and pnpm test:pg on Postgres)"
        status: pass
    human_judgment: false
  - id: D2
    description: "MembershipRecords.listByOrganization with a derived ORDER BY before LIMIT/OFFSET, desc by Keyset.reverse, offset walk at every page size across a tie group; listByUser in (createdAt, id) ascending"
    requirement: ORD-04
    verification:
      - kind: integration
        ref: "packages/organization/test/Contract.test.ts (memory, SQLite, Postgres) and pnpm test:bdd"
        status: pass
    human_judgment: false
  - id: D3
    description: "Invitation x3 and OrgRole listings in (createdAt, id) ascending"
    requirement: ORD-02
    verification:
      - kind: integration
        ref: "packages/organization/test/Contract.test.ts (memory, SQLite, Postgres)"
        status: pass
    human_judgment: false
---

# Phase 13 Plan 04: Organization, Membership, Invitation and OrgRole orders Summary

**Eight organization listings (`OrganizationRecords.listPage`/`listByIds`, `MembershipRecords.listByOrganization`/`listByUser`, three `InvitationRecords` listings, `OrgRoleRecords.listByOrganization`) declare one `Keyset.Order` each, both adapters derive from it (Membership keeps `offset` with `ORDER BY` before `LIMIT`/`OFFSET`, `desc` by `Keyset.reverse`), and each takes the `list` verdict with a generated case passing on memory, SQLite and Postgres.**

## Accomplishments

- **Organization (`463f9d58`, `47ac2568`):** `pageOrder` is exported and `listPage` takes `list` over it (tied pair plus a later row, a `pages` walk that follows `nextCursor`, the four existing read cases kept by name); no adapter change, they already derived. `listByIds` then answers in `pageOrder`: memory filters by a `Set` and `Keyset.sorted`, SQL appends `ORDER BY ${KeysetSql.orderBy(pageOrder)(sql)}` after `IN` and keeps the empty guard. Its arrangement asks for `[later, tiedSecond, later, "does-not-exist", tiedFirst]`, so argument order, the repeat and the unknown id are all exercised.
- **Membership (`9ac19247`, `638c1f8b`):** `membershipOrder` exported; `listByOrganization` takes `list` (three members at one instant, one later, one in another organization; `pages(limit)` walks `offset` 0, `limit`, `2*limit`, ... to an empty page). Then both adapters derive: memory `Keyset.sorted(desc ? descendingMembership : membershipOrder)` then the unchanged `applyPage`; SQL is one statement `WHERE ... ORDER BY <derived> LIMIT ... OFFSET ...`; the `applySort` helper and both hand-written `ORDER BY "createdAt" ...` lines are gone. `listByUser` (unordered before) sorts in memory and in SQL; `TenantScoped.liftOn` and the owned-count read of `listByUserQuery` are untouched.
- **Invitation (`17cc3192`):** `invitationOrder` drives `listByOrganization`, `listByEmail`, `listByInviter`; each `WHERE` is kept and the `ORDER BY` appended. One shared arrangement helper (`arrangeInvitations`) builds two tied invitations, a later one and a non-matching one per listing.
- **OrgRole (`34a843ca`):** `orgRoleOrder` drives `listByOrganization`; the count that reads it is order-free.

## Generated cases seen passing (verbose, `13-cases-kept.sh` kept on all four suites)

All named `<operation> [list]: the declared order (createdAt asc, id asc) on tied rows`, seen under both `(memory)` and `(sql)` in `Contract.test.ts` (SQLite), and again in the Postgres run:

| Operation | memory | sql |
|-----------|--------|-----|
| `OrganizationRecords.listPage` | pass | pass |
| `OrganizationRecords.listByIds` | pass | pass |
| `MembershipRecords.listByOrganization` | pass | pass |
| `MembershipRecords.listByUser` | pass | pass |
| `InvitationRecords.listByOrganization` | pass | pass |
| `InvitationRecords.listByEmail` | pass | pass |
| `InvitationRecords.listByInviter` | pass | pass |
| `OrgRoleRecords.listByOrganization` | pass | pass |

Postgres (`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/organization/test/Contract.test.ts`, run after each commit; last, after the OrgRole commit's code): `Test Files 1 passed (1)`, `Tests 591 passed (591)`. After the Membership derive commit: `583 passed`; after Invitation: `589 passed`. `docker ps -a | grep -c awthaq-test-pg` is 0 after every run; no `dawa-*` container touched.

## Gate results

| Check | Result |
|-------|--------|
| `npx tsc -b tsconfig.json` | clean after every commit |
| `env -u AWTHAQ_POSTGRES_URL pnpm test` (after the last commit) | `Test Files 443 passed \| 11 skipped (454)`, `Tests 6962 passed \| 2 expected fail \| 54 skipped (7018)`; 13-03's 6946 plus this plan's 16 generated cases (8 operations x memory, SQLite); expected-fail and skipped unchanged; no known intermittent appeared |
| `env -u AWTHAQ_POSTGRES_URL pnpm test:bdd` | `Test Files 41 passed (41)`, `Tests 1587 passed \| 45 skipped (1632)` after the Membership commit and again after the OrgRole commit; no order assertion failed |
| `packages/organization/test/RecordOrderPins.test.ts` (not edited) | passes with the Contract tests after Task 1 |
| `13-cases-kept.sh` on the four suites | `kept` for each |
| `pnpm check:error-tags` | `165 internal and 137 wire error tags` (baseline) |
| `pnpm circular` | no findings |
| `npx oxlint packages/organization/src` | one finding, the baseline `consistent-type-assertions` at `OrganizationMigrations.ts:564`, not touched by this plan |

Acceptance greps: `export const pageOrder` 1, `KeysetSql.orderBy(pageOrder)` 1, `order: OrganizationRecords.pageOrder` 2; Membership: non-comment `Keyset.chronological` 0, `ORDER BY "createdAt" (ASC|DESC)` 0, `KeysetSql.orderBy(` 2; Invitation: `KeysetSql.orderBy(invitationOrder)` 3, `Keyset.sorted(invitationOrder` 3; OrgRole: `KeysetSql.orderBy(orgRoleOrder)` 1.

## Task Commits

1. Task 1: `463f9d58` (test, listPage on `list`), `47ac2568` (feat, listByIds in `pageOrder`)
2. Task 2: `9ac19247` (test, listByOrganization on `list`), `638c1f8b` (feat, Membership adapters derived, listByUser)
3. Task 3: `17cc3192` (feat, InvitationRecords), `34a843ca` (feat, OrgRoleRecords)

**Plan metadata:** the `docs(13-04)` commits that follow this file.

## Deviations from Plan

**1. [Process] Invitation commit amended once (own, unpushed).** After `a73584d5` the plan's acceptance `grep -c 'Keyset.sorted(invitationOrder'` was 0, because the formatter wrapped `Keyset.sorted(` and its first argument over two lines. The three memory listings were restructured to `Effect.map((rows) => Keyset.sorted(invitationOrder, rows))` after the filter, tsc and the organization contract re-run, then amended into `17cc3192`. No behavior change.

**2. [Rule 3 - small] An arrangement helper (`arrangeInvitations`) in the Invitation suite.** Three suites share the same tied-rows shape, so one local helper builds them; it adds no export and changes no existing case.

**Total deviations:** 1 process note, 1 test-structure choice. **Impact:** none on scope or behavior.

## Known Stubs

None.

## Threat Flags

None. T-13-11 mitigated (every `ORDER BY` is appended after the unchanged `WHERE`/`liftOn`; each arrangement includes a non-matching row, which a wrong filter would surface as a non-permutation; the tenancy cases of the four stores still pass on SQLite and Postgres RLS). T-13-12 mitigated (the `listByIds` arrangement repeats an id and the answer holds each organization once on memory, SQLite and Postgres). T-13-13 mitigated (one `ORDER BY` derived before `LIMIT`/`OFFSET`; the Membership `pages` walk at sizes 1 to 4 across the three-row tie group returns every member once on all three backends).

## Issues Encountered

None. No order-asserting BDD scenario or contract case failed; no existing case needed editing. ORD-02, ORD-03 and ORD-04 are shared with later plans and are not marked complete.

## Next Phase Readiness

Ready for 13-05 (Team and Connection records in the same package). `OrganizationRecords.pageOrder` is exported for any later reuse; `13-ORDER-CENSUS.md` default mode may report moved base `file:line` tokens for these modules (13-10 owns it, not rerun here).

## Self-Check: PASSED

- All six task commits are ancestors of HEAD (`git rev-list --count 620d1538..HEAD` is 6, measured from the ledger).
- Modified files exist and carry their exports: `membershipOrder`, `invitationOrder`, `orgRoleOrder`, `pageOrder` (grep confirmed).
- Acceptance criteria re-run as listed above.

---
phase: 13-one-declared-order-per-records-listing
plan: 05
subsystem: database
tags: [ordering, keyset, organization, team, closure-table, connection, records-contract, sql, postgres]

requires:
  - phase: 13-02
    provides: Keyset.Order/sorted, KeysetSql.orderBy, the list verdict and its generated tied-rows case
  - phase: 13-03
    provides: ListArrangement, the collation branch and the unordered form
  - phase: 13-04
    provides: the first half of @awthaq/organization adopted (the pattern followed here)
provides:
  - "TeamRecords.teamOrder: listTeamsByOrganization and listTeamsByUser derived on both adapters"
  - "TeamRecords.teamMemberOrder: listTeamMembers derived on both adapters"
  - "TeamRecords.Positioned, ancestorOrder, descendantOrder: getAncestors, getDescendants, getSubtree derived over the closure join"
  - "ConnectionRecords.connectionOrder: listByOrganization derived on both adapters"
  - "seven organization listings on the list verdict, each with a generated case on memory, SQLite and Postgres"
affects: [13-10, 13-11, 13-12]

tech-stack:
  added: []
  patterns:
    - "a depth-ordered closure read declares an Order over exported { team, depth } rows with qualified columns (c.depth, t.createdAt, t.id); memory computes depths from parent pointers and sorts with Keyset.sorted, SQL appends the same order after the joins"
    - "a single-table statement that shares a qualified order aliases its table (FROM organization_team t) so the same declaration renders for it and for the join"

key-files:
  created: []
  modified:
    - packages/organization/src/TeamRecords.ts
    - packages/organization/test/contract/TeamRecords.ts
    - packages/organization/src/ConnectionRecords.ts
    - packages/organization/test/contract/ConnectionRecords.ts

key-decisions:
  - "teamOrder is qualified (t.createdAt, t.id) so listTeamsByOrganization (aliased single table) and listTeamsByUser (join with organization_team_membership, which also has id and createdAt) read the same columns"
  - "ancestorOrder is one key (c.depth): a chain has one ancestor per depth, so it is total, and the generated case would fail on a non-singleton group"
  - "the forest arrangement creates the grandchild at the tied instant, before the later child, so depth (not creation time) is what puts it last"
  - "connectionOrder is declared over the exported ConnectionRecord and memory sorts after toRecord (declaration emit refuses a private stored type)"

patterns-established:
  - "Already-ordered listing: commit 1 exports the order and flips the suite to list over today's adapters, commit 2 derives the adapters; unordered listing (listTeamMembers, listTeamsByUser): order, suite and adapters in one commit"

requirements-completed: []
requirements-groundwork: [ORD-02, ORD-03]

duration: about 20 min
completed: 2026-12-03
status: complete

actuals:
  tokens: 14100
  tasks: 3
  commits: 6
plan_head_before: 20b8a8353064b47fedd1911037cdf9830330e224
plan_head_after: f74d1eec11de5f291e81b3b941a9248c2c81f7c3

coverage:
  - id: D1
    description: "TeamRecords.listTeamsByOrganization, listTeamsByUser and listTeamMembers in (createdAt, id) ascending, tied rows by id, other organization/team excluded, on memory and SQL"
    requirement: ORD-02
    verification:
      - kind: integration
        ref: "packages/organization/test/Contract.test.ts (memory, SQLite, and pnpm test:pg on Postgres)"
        status: pass
    human_judgment: false
  - id: D2
    description: "TeamRecords.getAncestors (c.depth), getDescendants and getSubtree (c.depth, t.createdAt, t.id) over Positioned rows, derived from the closure join; the two Team pins still pass unedited"
    requirement: ORD-03
    verification:
      - kind: integration
        ref: "packages/organization/test/Contract.test.ts and RecordOrderPins.test.ts (memory, SQLite, Postgres), pnpm test:bdd"
        status: pass
    human_judgment: false
  - id: D3
    description: "ConnectionRecords.listByOrganization in (createdAt, id) ascending, ids inserted in descending order, another organization's connection excluded"
    requirement: ORD-02
    verification:
      - kind: integration
        ref: "packages/organization/test/Contract.test.ts (memory, SQLite, libSQL, Postgres)"
        status: pass
    human_judgment: false
---

# Phase 13 Plan 05: Team and Connection orders Summary

**The six `TeamRecords` listings (three flat, three depth-ordered over the closure table via `Positioned` rows with qualified `c.depth`/`t.createdAt`/`t.id` columns) and `ConnectionRecords.listByOrganization` each declare one `Keyset.Order`, both adapters derive from it, and each takes the `list` verdict with a generated case passing on memory, SQLite and Postgres.**

## Accomplishments

- **Team flat listings (`5d1618c1`, `d06de78f`):** `teamOrder` (`t.createdAt` asc, `t.id` asc canonical) is exported and `listTeamsByOrganization` takes `list` over it, then all three flat listings derive: memory `Keyset.sorted`, SQL `ORDER BY ${KeysetSql.orderBy(teamOrder)(sql)}` (the single-table statement is now `FROM organization_team t WHERE t."organizationId" = ...`; `listTeamsByUser` appends it after its join and its `WHERE`). `teamMemberOrder` (`createdAt`, `id`; `organization_team_membership` has both columns, minted on insert by `addTeamMember` with `uuidV7`/`DateTime.now`, confirmed on reading) orders `listTeamMembers`. Both previously unordered listings (`listTeamMembers`, `listTeamsByUser`) now answer in `(createdAt, id)` ascending (CONTEXT Orders callers see, bullet 1).
- **Team depth reads (`d2d5e36a`, `2fcd6d1a`):** `Positioned { team, depth }`, `ancestorOrder` (`c.depth`) and `descendantOrder` (`c.depth`, `t.createdAt`, `t.id`) are exported. `getAncestors`, `getDescendants`, `getSubtree` take `list`. Memory: `ancestorsIn` and `descendantsIn` return `Positioned` rows (depth 1 for a parent or child, increasing; the breadth-first walk keeps its level termination and no longer sorts); the three reads call `Keyset.sorted` and map to `team`; `getSubtree` prepends `{ team, depth: 0 }`; the `moveTeam` cycle check maps `p.team.id`. SQL: `closureRelatives` replaced both literal `ORDER BY`s with `ORDER BY ${KeysetSql.orderBy(direction === "ancestors" ? ancestorOrder : descendantOrder)(sql)}`, joins, `c.depth >= ${minDepth}` and `t."organizationId"` untouched (written as the two branches' own `orderBy(ancestorOrder)` / `orderBy(descendantOrder)` calls).
- **Connection (`5fcf029e`, `f74d1eec`):** `connectionOrder` over the exported `ConnectionRecord`; memory maps filtered rows with `toRecord` then `Keyset.sorted`; SQL keeps its `WHERE` and derives the `ORDER BY` (was `ORDER BY "createdAt", id`). The arrangement inserts ids `...02`, `...01` (descending) at one instant, `...03` a millisecond later and `...04` in another organization.

## Generated cases seen passing (verbose, `13-cases-kept.sh` kept on both suites)

Titles follow 13-PIN-MAP's `<operation> [list]: the declared order (<keys>) on tied rows`; each seen under `(memory)` and `(sql)` in `Contract.test.ts` on SQLite (`ConnectionRecords` also under `(libSQL)`), and in the Postgres run:

| Operation | Key text in the title | memory | sql |
|-----------|-----------------------|--------|-----|
| `TeamRecords.listTeamsByOrganization` | `t.createdAt asc, t.id asc` | pass | pass |
| `TeamRecords.listTeamsByUser` | `t.createdAt asc, t.id asc` | pass | pass |
| `TeamRecords.listTeamMembers` | `createdAt asc, id asc` | pass | pass |
| `TeamRecords.getAncestors` | `c.depth asc` | pass | pass |
| `TeamRecords.getDescendants` | `c.depth asc, t.createdAt asc, t.id asc` | pass | pass |
| `TeamRecords.getSubtree` | `c.depth asc, t.createdAt asc, t.id asc` | pass | pass |
| `ConnectionRecords.listByOrganization` | `createdAt asc, id asc` | pass | pass |

Each operation's existing cases ran under `[list]` unchanged. Postgres (`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/organization/test/Contract.test.ts packages/organization/test/RecordOrderPins.test.ts`, after the last commit's code): `Test Files 2 passed (2)`, `Tests 612 passed (612)`; after the Team flat commit (Contract only): `597 passed`; after the Team depth commit (Contract plus pins): `609 passed`. `docker ps -a | grep -c awthaq-test-pg` is 0 after every run; no `dawa-*` container touched.

The rendered closure `ORDER BY` (compiled through `sql.csv`, which writes no space after the comma, as 13-03 deviation 1 recorded) is `"c"."depth" ASC` for ancestors and `"c"."depth" ASC,"t"."createdAt" ASC,"t"."id" ASC` for descendants and subtree; `KeysetSqlOrder.test.ts` (13-03) asserts the qualified `"c"."depth"` form, and the Team generated cases on SQLite and Postgres prove the statements run and order.

## Gate results

| Check | Result |
|-------|--------|
| `npx tsc -b tsconfig.json` | clean after every commit |
| `vitest run packages/organization/test` (after each commit) | pass; last: `Test Files 40 passed \| 2 skipped (42)`, `Tests 1195 passed \| 27 skipped (1222)` (SQLite, libSQL, memory) |
| `env -u AWTHAQ_POSTGRES_URL pnpm test` (after the last commit) | `Test Files 443 passed \| 11 skipped (454)`, `Tests 6977 passed \| 2 expected fail \| 54 skipped (7033)`; 13-04's 6962 plus this plan's 15 generated cases (7 operations x memory, SQLite, plus libSQL for Connection); expected-fail and skipped unchanged; no known intermittent appeared |
| `env -u AWTHAQ_POSTGRES_URL pnpm test:bdd` (after the Team depth commit) | `Test Files 41 passed (41)`, `Tests 1587 passed \| 45 skipped (1632)`; no order assertion failed; rerun after the last commit inside `pnpm test:bdd`: same counts |
| `13-cases-kept.sh` | `kept` for `TeamRecords.ts` and `ConnectionRecords.ts` suites (run before each commit) |
| `RecordOrderPins.test.ts` | not edited (`git diff --quiet 29778433 -- ...` exits 0); its Team and Connection pins pass on SQLite and Postgres next to the generated cases |
| `pnpm check:error-tags` | `165 internal and 137 wire error tags` (baseline) |
| `pnpm circular` | no findings |
| `npx oxlint packages/organization/src` | one finding, the baseline `consistent-type-assertions` at `OrganizationMigrations.ts:564`, not touched by this plan |

Acceptance greps: `KeysetSql.orderBy(teamOrder)` 2, `KeysetSql.orderBy(teamMemberOrder)` 1, `order: TeamRecords.teamOrder` 2; non-comment `Keyset.chronological` in `TeamRecords.ts` 0 and in `ConnectionRecords.ts` 0; `ORDER BY c.depth` 0; `export interface Positioned` 1; `KeysetSql.orderBy(connectionOrder)` 1.

## Task Commits

1. Task 1: `5d1618c1` (test, listTeamsByOrganization on `list`), `d06de78f` (feat, three flat listings derived)
2. Task 2: `d2d5e36a` (test, depth reads on `list`), `2fcd6d1a` (feat, depth reads derived)
3. Task 3: `5fcf029e` (test, Connection on `list`), `f74d1eec` (feat, Connection derived)

**Plan metadata:** the `docs(13-05)` commit that follows this file.

## Deviations from Plan

**1. [Process] `acceptance` row 3 of Task 3 asks the SUMMARY to list the seven generated case names.** Done above; the table lists them with their keys text.

**2. [Rule 2 - small] A test-structure choice in the Team forest arrangement.** The plan placed the grandchild under the first child; it is created at the tied instant (before the later child) rather than after, so the case proves depth, not creation time, puts it last. The plan's groups are unchanged.

**Total deviations:** 1 clarification, 1 test-structure choice. **Impact:** none on scope or behavior.

## Known Stubs

None.

## Threat Flags

None. T-13-14 mitigated (every `ORDER BY` follows the unchanged `WHERE`/join, `c.depth >= ${minDepth}` and `t."organizationId"` stay; the arrangements include another organization's team, another team's member and another organization's connection; the tenancy cases of both suites pass on SQLite and Postgres RLS). T-13-15 mitigated (qualified columns are declaration literals through `sql(...)`; no caller input reaches them). T-13-16 mitigated (`descendantsIn` keeps its level termination; `moveTeam` cycle cases pass on memory).

## Issues Encountered

None. No order-asserting BDD scenario or contract case failed; no existing case needed editing. ORD-02 and ORD-03 are shared with later plans and are not marked complete.

## Next Phase Readiness

Ready for 13-06 (SAML and SCIM). `13-ORDER-CENSUS.md` default mode may report moved base `file:line` tokens for `TeamRecords.ts` and `ConnectionRecords.ts` (13-10 owns it, not rerun here).

## Self-Check: PASSED

- All six task commits are ancestors of HEAD (`git rev-list --count 20b8a835..HEAD` is 6, measured from the ledger).
- Modified files exist and carry their exports: `teamOrder`, `teamMemberOrder`, `ancestorOrder`, `descendantOrder`, `Positioned`, `connectionOrder` (grep confirmed).
- Acceptance criteria re-run as listed above.

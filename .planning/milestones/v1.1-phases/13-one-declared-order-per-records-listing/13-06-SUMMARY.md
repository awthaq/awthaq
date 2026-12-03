---
phase: 13-one-declared-order-per-records-listing
plan: 06
subsystem: database
tags: [ordering, keyset, saml, scim, records-contract, sql, postgres, offset-paging]

requires:
  - phase: 13-02
    provides: Keyset.Order/sorted, KeysetSql.orderBy, the list verdict and its generated tied-rows case
  - phase: 13-03
    provides: ListArrangement.pages, the collation branch and the unordered form
  - phase: 13-05
    provides: the adoption pattern (commit 1 flips the suite, commit 2 derives the adapters)
provides:
  - "SamlRecords.connectionOrder, spKeyOrder, sessionOrder: listByOrganization, listSpKeys and findSessions derived on both adapters"
  - "ScimRecords.connectionOrder, linkOrder, resourceLinkOrder: listConnections, list (offset kept) and linksOfResource derived on both adapters"
  - "six SAML and SCIM listings on the list verdict, each with a generated case on memory, SQLite and Postgres"
affects: [13-10, 13-11, 13-12]

tech-stack:
  added: []
  patterns:
    - "an offset listing keeps its slice and total: memory sorts with Keyset.sorted then slices, SQL writes ORDER BY from the order before LIMIT and OFFSET; the arrangement's pages walk proves no row is skipped or repeated across a tie group"
    - "a key whose column name differs from the record field (scimConnectionId / connectionId) states the column for SQL and reads the field in row"

key-files:
  created: []
  modified:
    - packages/saml/src/SamlRecords.ts
    - packages/saml/test/contract/SamlRecords.ts
    - packages/scim/src/ScimRecords.ts
    - packages/scim/test/contract/ScimRecords.ts

key-decisions:
  - "sessionOrder's sessionId key is text canonical: the session id is a UUIDv7 minted by core Sessions (SessionId(yield* random.uuidV7())), lowercase hex, so code-unit and database order agree and the generated case asserts the exact order"
  - "memory listSpKeys maps the stored keys to SpKeyRecord first and sorts those, because spKeyOrder is declared over the exported SpKeyRecord (the stored type is private)"
  - "linkOrder and resourceLinkOrder use canonical id keys: resource ids are awthaq user and team ids and connection ids are minted as UUIDv7 text"

patterns-established:
  - "Offset-paged listing arrangement: pages(limit) walks offset 0, limit, 2*limit, ... until an empty page and concatenates the ids"

requirements-completed: []
requirements-groundwork: [ORD-02, ORD-03, ORD-04]

duration: about 15 min
completed: 2026-12-03
status: complete

actuals:
  tokens: 11500
  tasks: 2
  commits: 4
plan_head_before: 46c2c60ec4dca9a84bc86ba0b66f2e4d38d549d8
plan_head_after: 1e5a6a99a20205cb3d42248e934f1a4961fdd3cf

coverage:
  - id: D1
    description: "SamlRecords.listByOrganization (createdAt asc, id asc), listSpKeys (createdAt desc, id desc) and findSessions (createdAt asc, sessionId asc), tied rows by id, other organization/connection/name id excluded, on memory and SQL"
    requirement: ORD-02
    verification:
      - kind: integration
        ref: "packages/saml/test/Contract.test.ts (memory, SQLite, and pnpm test:pg on Postgres), packages/saml/test/RecordOrderPins.test.ts unedited, pnpm test:bdd"
        status: pass
    human_judgment: false
  - id: D2
    description: "ScimRecords.listConnections, list and linksOfResource in (createdAt, id|resourceId|connectionId) ascending on memory and SQL; list keeps offset/limit and total, walked at every page size across a tie group"
    requirement: ORD-04
    verification:
      - kind: integration
        ref: "packages/scim/test/Contract.test.ts (memory, SQLite, Postgres), packages/scim/test/RecordOrderPins.test.ts unedited, ScimHttp/ScimGroupsListing wire tests and pnpm test:bdd"
        status: pass
    human_judgment: false
---

# Phase 13 Plan 06: SAML and SCIM orders Summary

**Six SAML and SCIM listings each declare one `Keyset.Order`, both adapters derive from it (SCIM `list` keeps its offset slice and `total`, with `ORDER BY` written before `LIMIT`/`OFFSET`), and each takes the `list` verdict with a generated case passing on memory, SQLite and Postgres.**

## Accomplishments

- **SAML connections and SP keys (`e50ea737`, `9041c808`):** `connectionOrder` (`createdAt` asc, `id` asc canonical) and `spKeyOrder` (`createdAt` desc, `id` desc canonical) are exported; `listByOrganization` and `listSpKeys` take `list` (suite first, green on the old adapters), then memory uses `Keyset.sorted` and SQL writes `ORDER BY ${KeysetSql.orderBy(...)(sql)}` after the unchanged `WHERE`. The two local sort helpers (`byCreation`, `newestFirst`) are deleted.
- **SAML sessions (`9041c808`):** `findSessions`, unordered before, now answers in `sessionOrder` (`createdAt` asc, `sessionId` asc canonical, CONTEXT Orders callers see bullet 1). Memory sorts the filtered sessions; `sessionsOf` appends the `ORDER BY` after the optional `sessionIndex` predicate. `SamlSlo.ts` revokes every session found, so the order changes no outcome (`SamlSlo.ts` not edited).
- **SCIM (`6354b76d`, `1e5a6a99`):** `connectionOrder` (`createdAt`, `id`), `linkOrder` (`createdAt`, `resourceId`) and `resourceLinkOrder` (`createdAt`, column `scimConnectionId` with `row: (record) => record.connectionId`) are exported; the three listings take `list`, then derive. `list` memory sorts then applies the unchanged `slice(offset, offset + limit)` and `total`; SQL keeps `LIMIT ... OFFSET ...` after the derived `ORDER BY`. The `byCreation` helper is deleted. The arrangement of `list` supplies `pages(limit)`, so the generated case walks `offset` by every page size 1..N and compares with the single read.

## Generated cases seen passing (`vitest --reporter=verbose` on `Contract.test.ts` per package)

Titles are `<operation> [list]: the declared order (<keys>) on tied rows`, each seen under `(memory)` and `(sql)` (SQLite), and in the Postgres runs:

| Operation | Key text in the title | memory | sql |
|-----------|-----------------------|--------|-----|
| `SamlRecords.listByOrganization` | `createdAt asc, id asc` | pass | pass |
| `SamlRecords.listSpKeys` | `createdAt desc, id desc` | pass | pass |
| `SamlRecords.findSessions` | `createdAt asc, sessionId asc` | pass | pass |
| `ScimRecords.listConnections` | `createdAt asc, id asc` | pass | pass |
| `ScimRecords.list` | `createdAt asc, resourceId asc` | pass | pass |
| `ScimRecords.linksOfResource` | `createdAt asc, scimConnectionId asc` | pass | pass |

Every operation's existing cases ran under `[list]` unchanged (`13-cases-kept.sh` printed `kept` for both suites before each commit).

Postgres (`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <Contract.test.ts> <RecordOrderPins.test.ts>`): SAML after commit 1 `Test Files 2 passed (2)`, `Tests 107 passed (107)`; SAML after commit 2 `109 passed (109)`; SCIM after commit 1 `99 passed (99)`; SCIM after commit 2 `99 passed (99)`. `docker ps -a | grep -c awthaq-test-pg` is 0 after every run; no `dawa-*` container touched.

## The `sessionId` text decision

`canonical`. Core mints the session id with `SessionId(yield* random.uuidV7())` (`packages/core/src/Sessions.ts`), and `Saml.ts` stores `context.sessionId` as received. A UUIDv7 is lowercase hex, so its JavaScript code-unit order and the database order agree; the generated case asserts the exact order with ids built as UUIDs. The older cases use `s1`, `s2` and still pass (they assert membership, not order).

## Gate results

| Check | Result |
|-------|--------|
| `npx tsc -b tsconfig.json` | clean after every commit |
| `vitest run packages/saml/test` | last: `Test Files 26 passed (26)`, `Tests 353 passed (353)` |
| `vitest run packages/scim/test` | last: `Test Files 14 passed \| 2 skipped (16)`, `Tests 192 passed \| 4 skipped (196)` |
| `env -u AWTHAQ_POSTGRES_URL pnpm test` (after the last commit) | `Test Files 443 passed \| 11 skipped (454)`, `Tests 6989 passed \| 2 expected fail \| 54 skipped (7045)`; 13-05's 6977 plus 12 generated cases (6 operations x memory, SQLite); no known intermittent appeared |
| `env -u AWTHAQ_POSTGRES_URL pnpm test:bdd` | after SAML commit 2 and after SCIM commit 2: `Test Files 41 passed (41)`, `Tests 1587 passed \| 45 skipped (1632)`; no order assertion failed, the SCIM `startIndex` scenario included |
| `13-cases-kept.sh` | `kept` for both suites, run before each commit |
| `RecordOrderPins.test.ts` (saml, scim) | not edited (`git diff --quiet 29778433 -- ...` exits 0 for both); both SAML and all three SCIM pins pass next to the generated cases on SQLite and Postgres |
| `pnpm check:error-tags` | `165 internal and 137 wire error tags` (baseline) |
| `pnpm circular` | no findings |
| `npx oxlint packages/saml/src packages/scim/src` | one finding, `consistent-type-assertions` at `Saml.ts:401`, a line this plan did not touch |

Acceptance greps: SAML non-comment `Keyset.chronological` 0, `ORDER BY "createdAt"` 0, `KeysetSql.orderBy(` 3; SCIM non-comment `Keyset.chronological` 0, `ORDER BY "createdAt"` 0, `KeysetSql.orderBy(linkOrder)` 1.

## Task Commits

1. Task 1: `e50ea737` (test, connection and SP key listings on `list`), `9041c808` (feat, three SAML listings derived, `findSessions` ordered)
2. Task 2: `6354b76d` (test, three SCIM listings on `list`), `1e5a6a99` (feat, three SCIM listings derived)

**Plan metadata:** the `docs(13-06)` commit that follows this file.

## Deviations from Plan

None - plan executed exactly as written. (A test-only helper `uuid(n)` was added in each suite to build the UUID-shaped ids the canonical keys require.)

## Known Stubs

None.

## Threat Flags

None. T-13-17 mitigated (`findSessions` keeps its `connectionId`, `nameId` and optional `sessionIndex` predicates verbatim; the arrangement holds another name id's session). T-13-18 mitigated (`"scimConnectionId"`/`kind` predicates stay, `ORDER BY` precedes `LIMIT`/`OFFSET`, the `pages` walk proves no skipped or repeated link). T-13-19 mitigated (`resourceLinkOrder`'s `column` is `scimConnectionId`, `row` reads `connectionId`; memory and SQL agree in the generated case).

## Issues Encountered

None. No order-asserting BDD scenario or contract case failed; no existing case needed editing. ORD-02, ORD-03 and ORD-04 are shared with later plans and are not marked complete.

## Next Phase Readiness

Ready for 13-07 (webhooks). `13-ORDER-CENSUS.md` default mode may report moved base `file:line` tokens for `SamlRecords.ts` and `ScimRecords.ts` (13-10 owns it, not rerun here).

## Self-Check: PASSED

- All four task commits are ancestors of HEAD (`git rev-list --count 46c2c60e..HEAD` is 4, measured from the ledger).
- Modified files exist and carry their exports: `connectionOrder`, `spKeyOrder`, `sessionOrder` (SAML), `connectionOrder`, `linkOrder`, `resourceLinkOrder` (SCIM).
- Acceptance criteria re-run as listed above.

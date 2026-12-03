---
phase: 13-one-declared-order-per-records-listing
plan: 08
subsystem: database
tags: [ordering, keyset, records-contract, collation, api-key, device-authorization, jwt, admin, sql, postgres]

requires:
  - phase: 13-02
    provides: Keyset.Order/sorted, KeysetSql.orderBy, the list verdict and its generated tied-rows case
  - phase: 13-03
    provides: the collation branch (self-consistency against the backend's own <), ListArrangement.pages
  - phase: 13-07
    provides: the adoption pattern (commit 1 flips the suite, commit 2 derives the adapters)
provides:
  - "ApiKeyClientRecords.apiKeyClientOrder (createdAt desc, clientId desc collation) and DeviceClientRecords.deviceClientOrder (createdAt asc, clientId asc collation): listByOwner and list derived on both adapters"
  - "DeviceGrantRecords.deviceGrantOrder (createdAt asc, id asc canonical): listByUser derived on both adapters"
  - "ImpersonationRecords.pageOrder exported; list takes the list verdict with pages, code and cursor wire unchanged"
  - "SigningKeyRecords.signingKeyOrder (createdAt desc, kid desc collation): listVerifiable and findCurrent derived from it on both adapters"
  - "five listings on the list verdict, each with a generated case on memory, SQLite and Postgres"
  - "the observed BASE-06 kid order on SQLite and Postgres, the evidence 13-11 cites to close the v1.0 kid follow-up as accepted"
affects: [13-10, 13-11, 13-12]

tech-stack:
  added: []
  patterns:
    - "a collation-defined text key is declared with text: collation and proven by self-consistency on every backend; no COLLATE is written"
    - "an already-exported paged Declaration is reused as the list verdict's order; the arrangement supplies pages() over the existing cursor walk"

key-files:
  created: []
  modified:
    - packages/api-key/src/ApiKeyClientRecords.ts
    - packages/api-key/test/contract/ApiKeyClientRecords.ts
    - packages/device-authorization/src/DeviceClientRecords.ts
    - packages/device-authorization/test/contract/DeviceClientRecords.ts
    - packages/device-authorization/src/DeviceGrantRecords.ts
    - packages/device-authorization/test/contract/DeviceGrantRecords.ts
    - packages/admin/src/ImpersonationRecords.ts
    - packages/admin/test/contract/ImpersonationRecords.ts
    - packages/jwt/src/SigningKeyRecords.ts
    - packages/jwt/test/contract/SigningKeyRecords.ts

key-decisions:
  - "client ids and kids are declared text: collation (caller-supplied, not canonical); the generated case asserts contiguous tie groups ordered by the backend's own <, and COLLATE stays unused"
  - "SigningKeyRecords.findCurrent derives from signingKeyOrder: memory filters the unrotated rows, maps them with toRecord and takes the head of Keyset.sorted; SQL writes WHERE rotatedAt IS NULL ORDER BY <derived> LIMIT 1"
  - "the impersonation list verdict reuses the exported pageOrder and walks list({ cursor, limit }) at every page size; adapters unchanged"
  - "the signing-key arrangement keeps every key rotated (the store allows one current key) and adds one retired key that must stay out of the listing"

patterns-established:
  - "BASE-06 arrangement for collation keys: five strings at one instant, key2 one millisecond later (two groups), one foreign row that must not be listed"

requirements-completed: []
requirements-groundwork: [ORD-02, ORD-03, ORD-04, ORD-05]

duration: about 35 min
completed: 2026-12-03
status: complete

actuals:
  tokens: 14000
  tasks: 3
  commits: 6
plan_head_before: b9981a87371ff0ea627b23936dd7da7c755e998d
plan_head_after: 94f08117ba79d5552d10b4b7f396dc6aa5a1e9f5

coverage:
  - id: D1
    description: "ApiKeyClientRecords.listByOwner and DeviceClientRecords.list in their declared orders with collation-defined client ids, BASE-06 strings, another owner's client excluded, on memory and SQL"
    requirement: ORD-05
    verification:
      - kind: integration
        ref: "packages/api-key/test/Contract.test.ts and packages/device-authorization/test/Contract.test.ts (memory, SQLite, and pnpm test:pg on Postgres)"
        status: pass
    human_judgment: false
  - id: D2
    description: "DeviceGrantRecords.listByUser in (createdAt asc, id asc), tied rows by id, another user's grant excluded; ImpersonationRecords.list on the list verdict walked by cursor at every page size, admin goldens unedited"
    requirement: ORD-02
    verification:
      - kind: integration
        ref: "packages/device-authorization/test/Contract.test.ts, packages/admin/test/Contract.test.ts, packages/admin/test/KeysetPins.test.ts (memory, SQLite, Postgres); KeysetCursors, KeysetPins and KeysetHttp tests unedited"
        status: pass
    human_judgment: false
  - id: D3
    description: "SigningKeyRecords.listVerifiable and findCurrent from one collation-defined order, the BASE-06 kids contiguous and stable on each backend, retired key excluded, no COLLATE"
    requirement: ORD-05
    verification:
      - kind: integration
        ref: "packages/jwt/test/Contract.test.ts (memory, SQLite, Postgres), pnpm test, pnpm test:bdd"
        status: pass
    human_judgment: false
---

# Phase 13 Plan 08: Client, grant, impersonation and signing-key orders Summary

**Five listings each declare one order that both adapters derive from (the two client ids and the signing-key `kid` are `text: "collation"`, proven by self-consistency on SQLite and Postgres with no `COLLATE`; `findCurrent` takes the head of the `listVerifiable` order), the impersonation page reuses its exported `pageOrder`, and the admin cursor goldens pass unedited.**

## Accomplishments

- **Client listings (`892bd9ef`, `b89101cf`):** `apiKeyClientOrder` (over `ApiKeyClientRecord`, `createdAt` desc, `clientId` desc collation) and `deviceClientOrder` (over `DeviceClientRecord`, `createdAt` asc, `clientId` asc collation). `listByOwner` and `list` took `list` first (green on the old adapters), then memory sorts with `Keyset.sorted` and SQL writes `ORDER BY ${KeysetSql.orderBy(<order>)(sql)}` after the unchanged `WHERE "ownerId"`; the two local sort helpers are deleted. The arrangements insert `key-1`, `Key-1`, `key_1`, `KEY1`, `key10` at one instant and `key2` a millisecond later (ApiKeyClient adds a client of another owner).
- **Device grants and impersonation (`a3aa0297`, `81a5a277`):** `deviceGrantOrder` (`createdAt` asc, `id` asc canonical; ids are minted with `uuidV7` in `DeviceAuthorization.ts:846`). `listByUser` memory sorts with `Keyset.sorted`, SQL keeps `WHERE "userId"` and derives `ORDER BY`. `ImpersonationRecords.pageOrder` is now exported; `list` takes the `list` verdict over it with `pages(limit)` walking `list({ cursor, limit })` through the existing `walk` helper (two episodes at one instant, one a millisecond later). The impersonation adapters are unchanged (they already derive from `pageOrder`).
- **Signing keys (`d407c8ba`, `94f08117`):** `signingKeyOrder` (`createdAt` desc, `kid` desc collation). `listVerifiable` takes `list` (BASE-06 kids rotated at one instant, `key2` later, one retired key that must not be listed); `findCurrent` keeps its verdict and cases. Memory `findCurrent` filters the stored rows with no `rotatedAt`, maps with `toRecord` and returns the head of `Keyset.sorted(signingKeyOrder, ...)` (the public record carries `rotatedAt`, so sort-after-map was possible; the filter runs on the stored rows first); memory `listVerifiable` filters with `isVerifiable`, maps, sorts. SQL `findCurrentQuery` is `WHERE "rotatedAt" IS NULL ORDER BY <derived> LIMIT 1`; `listVerifiableQuery` keeps its `retiresAt` predicate. The local `newestFirst` helper (the last `Keyset.chronological` caller in the module) is deleted; the JWK canonical key sort is untouched.

## Generated cases seen passing (`vitest --reporter=verbose`)

| Operation | Title | memory | sql |
|-----------|-------|--------|-----|
| `ApiKeyClientRecords.listByOwner` | `listByOwner [list]: the declared order (createdAt desc, clientId desc) on tied rows` | pass | pass |
| `DeviceClientRecords.list` | `list [list]: the declared order (createdAt asc, clientId asc) on tied rows` | pass | pass |
| `DeviceGrantRecords.listByUser` | `listByUser [list]: the declared order (createdAt asc, id asc) on tied rows` | pass | pass |
| `ImpersonationRecords.list` | `list [list]: the declared order (startedAt desc, id desc) on tied rows` | pass | pass |
| `SigningKeyRecords.listVerifiable` | `listVerifiable [list]: the declared order (createdAt desc, kid desc) on tied rows` | pass | pass |

Every operation's existing cases ran under `[list]` unchanged (`13-cases-kept.sh` printed `kept` for all five suites before each commit). The impersonation arrangement supplies `pages(limit)`, walked at sizes 1..3.

Postgres (`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg`): api-key and device-authorization Contract (after each Task 1 commit) `Test Files 2 passed (2)`, `Tests 152 passed (152)`; device-authorization, admin Contract and `KeysetPins` (both Task 2 commits) `Test Files 3 passed (3)`, `Tests 221 passed (221)`; jwt Contract (both Task 3 commits) `Test Files 1 passed (1)`, `Tests 66 passed (66)`; all four Contract files together at the end `Test Files 4 passed (4)`, `Tests 348 passed (348)`. `docker ps -a | grep -c awthaq-test-pg` is 0 after every run; no `dawa-*` container touched.

## Observed BASE-06 kid order (evidence for 13-11)

Six kids `key-1`, `Key-1`, `key_1`, `KEY1`, `key10`, `key2` in a scratch `TEXT PRIMARY KEY` table, default collation, `ORDER BY kid` with no collation clause, observed through the `TestSql` layer (a temporary probe file, deleted, never committed):

| Backend | ORDER BY kid ASC | ORDER BY kid DESC |
|---------|------------------|-------------------|
| SQLite (BINARY, code unit; memory adapters compare the same way) | KEY1, Key-1, key-1, key10, key2, key_1 | key_1, key2, key10, key-1, Key-1, KEY1 |
| Postgres 16 (`en_US.utf8`) | key-1, key_1, Key-1, KEY1, key10, key2 | key2, key10, KEY1, Key-1, key_1, key-1 |

So the five tied kids of the `listVerifiable` arrangement (all at one instant, `kid` desc) come back as `key_1, key10, key-1, Key-1, KEY1` on SQLite and memory, and `key10, KEY1, Key-1, key_1, key-1` on Postgres: contiguous, the same way twice, each adjacent pair ordered by the backend's own `<`, which the generated case asserts; no `COLLATE` was added. This closes the v1.0 `kid` follow-up as accepted (13-11 edits the follow-up file; this plan does not).

## Gate results

| Check | Result |
|-------|--------|
| `npx tsc -b tsconfig.json` | clean after every commit |
| `vitest run packages/api-key/test packages/device-authorization/test` | `Test Files 12 passed (12)`, `Tests 370 passed (370)` (after each Task 1 commit) |
| `vitest run packages/device-authorization/test packages/admin/test` | `Test Files 24 passed (24)`, `Tests 439 passed (439)` |
| `vitest run packages/jwt/test` | `Test Files 16 passed (16)`, `Tests 232 passed (232)` |
| `env -u AWTHAQ_POSTGRES_URL pnpm test` (after the last commit) | `Test Files 443 passed \| 11 skipped (454)`, `Tests 7007 passed \| 2 expected fail \| 54 skipped (7063)`; no intermittent seen |
| `env -u AWTHAQ_POSTGRES_URL pnpm test:bdd` | `Test Files 41 passed (41)`, `Tests 1587 passed \| 45 skipped (1632)` |
| `13-cases-kept.sh` on the five suites | `kept`, run before each commit |
| admin goldens `git diff --quiet 29778433 -- packages/admin/test/KeysetCursors.test.ts KeysetPins.test.ts KeysetHttp.test.ts` | exit 0 |
| `pnpm check:error-tags` | `165 internal and 137 wire error tags` (baseline) |
| `pnpm circular` | no findings |
| `npx oxlint` on the four packages' `src` | clean |

Acceptance greps (final): non-comment `Keyset.chronological` in the two client modules 0 and in `SigningKeyRecords.ts` 0; `text: "collation"` 1 + 1 in the client modules; `"clientId" DESC|ASC` 0; `export const pageOrder` 1; `KeysetSql.orderBy(deviceGrantOrder)` 1; `order: ImpersonationRecords.pageOrder` 1; `newestFirst` in `SigningKeyRecords.ts` 0; `KeysetSql.orderBy(signingKeyOrder)` 2; `COLLATE` in `packages/jwt|api-key|device-authorization/src` none.

## Task Commits

1. Task 1: `892bd9ef` (test, client listings on `list`), `b89101cf` (feat, client listings derived)
2. Task 2: `a3aa0297` (test, device grant and impersonation on `list`), `81a5a277` (feat, `listByUser` derived)
3. Task 3: `d407c8ba` (test, `listVerifiable` on `list`), `94f08117` (feat, `listVerifiable` and `findCurrent` derived)

**Plan metadata:** the `docs(13-08)` commit that follows this file.

## Deviations from Plan

None - plan executed exactly as written. (Test helpers added to the suites: `tied` BASE-06 id lists in three suites and `uuid(n)` in the grant suite, to build the arranged rows. No `RecordOrderPins` file exists for these modules.)

## Known Stubs

None.

## Threat Flags

None. T-13-23 accepted (a tied unrotated pair could be chosen differently by memory and Postgres; both stay in the JWKS, and the store allows only one current key, so the case is unreachable through `create`). T-13-24 mitigated (`ownerId` and `userId` predicates kept; the arrangements hold another owner's client and another user's grant). T-13-25 mitigated (`pageOrder`, the seek and the cursor wire untouched; goldens exit 0). T-13-26 mitigated (`listVerifiable` keeps its `retiresAt` predicate and the arrangement holds a retired key; BDD green).

## Issues Encountered

None. No known intermittent (StoreContract `:memory:` case, TenantMiddleware 404) appeared. ORD-02, ORD-03, ORD-04 and ORD-05 are shared with later plans and are not marked complete.

## Next Phase Readiness

Ready for 13-09. `13-ORDER-CENSUS.md` default mode may report moved base `file:line` tokens for the five modules (13-10 owns it, not rerun here).

## Self-Check: PASSED

- All six task commits are ancestors of HEAD (`git rev-list --count b9981a87..HEAD` is 6, measured from the ledger).
- Modified files exist and carry their exports: `apiKeyClientOrder`, `deviceClientOrder`, `deviceGrantOrder`, `signingKeyOrder`, `pageOrder`.
- Acceptance criteria re-run as listed above.

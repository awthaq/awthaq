---
phase: 13-one-declared-order-per-records-listing
plan: 07
subsystem: database
tags: [ordering, keyset, webhooks, records-contract, sql, postgres, localecompare]

requires:
  - phase: 13-02
    provides: Keyset.Order/sorted, KeysetSql.orderBy, the list verdict and its generated tied-rows case
  - phase: 13-03
    provides: ListArrangement.pages, the collation branch and the unordered form
  - phase: 13-06
    provides: the adoption pattern (commit 1 flips the suite, commit 2 derives the adapters)
provides:
  - "WebhookRecords.endpointOrder, subjectDeliveryOrder: listEndpoints, listEnabledEndpoints and listBySubject derived on both adapters"
  - "WebhookRecords.deliveryOrder, a Keyset.Declaration on id desc with cursor { id }: listDeliveries reads through Keyset.window on memory and KeysetSql.make(deliveryOrder) on SQL"
  - "four webhook listings on the list verdict, each with a generated case on memory, SQLite and Postgres; listDeliveries walked by before at every page size"
  - "no localeCompare left in WebhookRecords.ts; claimDue's memory queue orders by nextAttemptAt then id by code unit"
affects: [13-10, 13-11, 13-12]

tech-stack:
  added: []
  patterns:
    - "a before-cursor listing declares a Keyset.Declaration with no Keyset.paginate: memory windows, SQL seeks, and limit keeps its meaning (no clamp)"
    - "a queue claim stays exempt from declared orders and keeps a small module-level Ord for its memory twin"

key-files:
  created: []
  modified:
    - packages/webhooks/src/WebhookRecords.ts
    - packages/webhooks/test/contract/WebhookRecords.ts

key-decisions:
  - "listDeliveries adopts a Declaration on id desc (canonical, cursor { id }) and skips Keyset.paginate, so the wire's limit and before semantics are untouched; the before filter and the sort now share one comparator"
  - "claimDue keeps its atomic+race verdict and its SQL dueIds untouched; only the memory tiebreak changes from locale to code unit, equal for minted uuidv7 ids"
  - "memory endpoint listings sort the mapped EndpointRecords (orders are declared over the exported record types)"

patterns-established:
  - "Keyset.window over a pre-filtered row set replaces a hand-written before filter plus sort plus slice"

requirements-completed: []
requirements-groundwork: [ORD-02, ORD-03]

duration: about 12 min
completed: 2026-12-03
status: complete

actuals:
  tokens: 9500
  tasks: 2
  commits: 4
plan_head_before: 29f1103027edd506d29ff0f7c79f256a57b4dac1
plan_head_after: 29cd03f1bf1346749b8a150853ff565ee7c79ce3

coverage:
  - id: D1
    description: "WebhookRecords.listEndpoints, listEnabledEndpoints and listBySubject in (createdAt asc, id asc), tied rows by id, a disabled endpoint, another subject and another tenant's endpoint handled, on memory and SQL"
    requirement: ORD-02
    verification:
      - kind: integration
        ref: "packages/webhooks/test/Contract.test.ts (memory, SQLite, and pnpm test:pg on Postgres), packages/webhooks/test/RecordOrderPins.test.ts unedited"
        status: pass
    human_judgment: false
  - id: D2
    description: "WebhookRecords.listDeliveries as a keyset declaration (id desc, cursor { id }), walked with before at every page size 1..N; claimDue's memory queue without locale comparison"
    requirement: ORD-03
    verification:
      - kind: integration
        ref: "packages/webhooks/test/Contract.test.ts (memory, SQLite, Postgres), claimDue atomic and race cases unchanged, pnpm test and pnpm test:bdd"
        status: pass
    human_judgment: false
---

# Phase 13 Plan 07: Webhook orders Summary

**Four webhook listings each declare one order that both adapters derive from (`listDeliveries` as a `Keyset.Declaration` on `id` desc whose `before` filter and sort are one comparator), each takes the `list` verdict with a generated case on memory, SQLite and Postgres, and `localeCompare` is gone from `WebhookRecords.ts`.**

## Accomplishments

- **Endpoint and subject listings (`81d942fc`, `4a468d4d`):** `endpointOrder` (over `EndpointRecord`) and `subjectDeliveryOrder` (over `DeliveryRecord`) are `(createdAt, id)` ascending with `id` canonical (ids minted with `uuidV7`). `listEndpoints`, `listEnabledEndpoints` and `listBySubject` took `list` first (suite green on the old adapters), then memory sorts with `Keyset.sorted` over the mapped records and SQL writes `ORDER BY ${KeysetSql.orderBy(<order>)(sql)}` after the unchanged `WHERE` (`endpointScope()` kept). The local `byCreation` helper, the last `Keyset.chronological` caller in this module, is deleted.
- **`listDeliveries` (`5ed4ae11`, `29cd03f1`):** `deliveryOrder: Keyset.Declaration<DeliveryRecord, { readonly id: string }>`, one key `id` desc canonical. Memory keeps its endpoint, visibility and status filters and returns `Keyset.window(deliveryOrder, rows, { after: before as { id }, take: limit })`; SQL keeps `deliveryScope` and the status predicate, replaces `AND id < ${before}` with `deliverySeek.after(sql, { id: r.before })` and writes `ORDER BY ${deliverySeek.orderBy(sql)}` before `LIMIT`. No `Keyset.paginate`, so `limit` is not clamped.
- **Queue (`29cd03f1`):** `claimDue`'s memory queue sorts with a module-level `dueOrder` (`Ord.combine` of `nextAttemptAt` millis and `Ord.String` on id); the two stale `shortcut:` comments are deleted. `dueIds` SQL, the lease statement and the `atomic`/`race` cases are untouched.

## Generated cases seen passing (`vitest --reporter=verbose` on `Contract.test.ts`)

| Operation | Title | memory | sql |
|-----------|-------|--------|-----|
| `WebhookRecords.listEndpoints` | `listEndpoints [list]: the declared order (createdAt asc, id asc) on tied rows` | pass | pass |
| `WebhookRecords.listEnabledEndpoints` | `listEnabledEndpoints [list]: the declared order (createdAt asc, id asc) on tied rows` | pass | pass |
| `WebhookRecords.listDeliveries` | `listDeliveries [list]: the declared order (id desc) on tied rows` | pass | pass |
| `WebhookRecords.listBySubject` | `listBySubject [list]: the declared order (createdAt asc, id asc) on tied rows` | pass | pass |

Every operation's existing cases ran under `[list]` unchanged (`13-cases-kept.sh` printed `kept` before each commit). The `listDeliveries` arrangement supplies `pages(limit)`: the runner walks `before` from the last id of each page at every size 1..3 and compares with the single read.

Postgres (`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/webhooks/test/Contract.test.ts packages/webhooks/test/RecordOrderPins.test.ts`): after commit 1 `Test Files 2 passed (2)`, `Tests 231 passed (231)`; after commit 2 `231 passed (231)`; after commit 3 `233 passed (233)`; after commit 4 `Test Files 2 passed (2)`, `Tests 233 passed (233)`. `docker ps -a | grep -c awthaq-test-pg` is 0 after every run; no `dawa-*` container touched.

## Gate results

| Check | Result |
|-------|--------|
| `npx tsc -b tsconfig.json` | clean after every commit |
| `vitest run packages/webhooks/test` | last: `Test Files 14 passed (14)`, `Tests 347 passed (347)` |
| `env -u AWTHAQ_POSTGRES_URL pnpm test` (after the last commit) | `Test Files 1 failed \| 442 passed \| 11 skipped (454)`, `Tests 1 failed \| 6996 passed`; the one failure is the known intermittent `packages/test` StoreContract case "sql mode over :memory: SQLite also runs the suites' sql cases"; re-run alone: `Test Files 1 passed (1)`, `Tests 9 passed (9)` |
| `env -u AWTHAQ_POSTGRES_URL pnpm test:bdd` | `Test Files 41 passed (41)`, `Tests 1587 passed \| 45 skipped (1632)` |
| `13-cases-kept.sh packages/webhooks/test/contract/WebhookRecords.ts` | `kept`, run before each commit |
| `RecordOrderPins.test.ts` (webhooks) | not edited (`git diff --quiet 29778433 -- ...` exits 0); all three pins pass next to the generated cases on SQLite and Postgres |
| `pnpm check:error-tags` | `165 internal and 137 wire error tags` (baseline) |
| `pnpm circular` | no findings |
| `npx oxlint packages/webhooks/src` | clean |

Acceptance greps (final): non-comment `Keyset.chronological` 0; `byCreation` 0; `KeysetSql.orderBy(endpointOrder)` 2; `localeCompare` 0; `KeysetSql.make(deliveryOrder)` 1; `AND id < ` 0. (After Task 1 alone `byCreation` still showed one hit, inside the `claimDue` `shortcut:` comment that the plan has Task 2 delete.)

## Task Commits

1. Task 1: `81d942fc` (test, three listings on `list`), `4a468d4d` (feat, three listings derived)
2. Task 2: `5ed4ae11` (test, `listDeliveries` on `list` with `deliveryOrder`), `29cd03f1` (feat, `listDeliveries` through the declaration, queue by code unit)

**Plan metadata:** the `docs(13-07)` commit that follows this file.

## Deviations from Plan

None - plan executed exactly as written. (A test-only helper `uuid(n)` was added to the suite to build the UUID-shaped ids the canonical keys require. The first commit's root-pin guard call used a wrong relative path and ran after the commit; the guard passed when re-run at once and before every later commit, and the commit was on `gsd/phase-13` in the pinned root.)

## Known Stubs

None.

## Threat Flags

None. T-13-20 mitigated (`deliveryScope` and the `endpointId` predicate kept; `before` is a bound parameter through `Seek.after`; the arrangement holds another endpoint's delivery). T-13-21 mitigated (one declaration drives the memory window and the SQL seek; the `pages` walk proves no delivery skipped or repeated). T-13-22 mitigated (only the memory tiebreak changed, `claimDue` race cases and the SQL lease statement unchanged).

## Issues Encountered

None beyond the known StoreContract intermittent above. No order-asserting BDD scenario or contract case failed. ORD-02 and ORD-03 are shared with later plans and are not marked complete.

## Next Phase Readiness

Ready for 13-08. `13-ORDER-CENSUS.md` default mode may report moved base `file:line` tokens for `WebhookRecords.ts` (13-10 owns it, not rerun here).

## Self-Check: PASSED

- All four task commits are ancestors of HEAD (`git rev-list --count 29f11030..HEAD` is 4, measured from the ledger).
- Modified files exist and carry their exports: `endpointOrder`, `subjectDeliveryOrder`, `deliveryOrder`.
- Acceptance criteria re-run as listed above.

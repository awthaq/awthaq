---
phase: 13-one-declared-order-per-records-listing
plan: 03
subsystem: testing
tags: [ordering, keyset, records-contract, collation, pages, unordered, sql, postgres]

requires:
  - phase: 13-02
    provides: Keyset.Order/sorted, KeysetSql.orderBy, the list verdict and orderCase, the Pin-change discipline
provides:
  - "Keyset.reverse(order): every key's direction and comparator flipped, keys only"
  - "direct tests of Keyset.sorted, Keyset.reverse and KeysetSql.orderBy, with SQL agreement on SQLite and Postgres"
  - "the list verdict's collation branch: contiguous tie groups, each adjacent pair ordered by the backend's own <"
  - "ListArrangement.pages: a walk at every page size 1..N against the first read"
  - "the unordered form { list: { unordered, cases } } registering 'declares no order: <reason>'"
  - "support/Listings.ts (EntryRecords, Listings, BrokenListings, listingsSuite) and RecordsContract.list.test.ts"
affects: [13-04, 13-05, 13-06, 13-07, 13-08, 13-09, 13-10, 13-11]

tech-stack:
  added: []
  patterns:
    - "a collation-defined last key is verified against the backend's own `<` (CAST(? AS TEXT) < CAST(? AS TEXT)) through Effect.serviceOption(SqlClient), code unit when no client is in context"
    - "a paged listing's arrangement supplies `pages(limit)`; the runner walks every size"
    - "an out-of-census listing keeps its cases with { unordered: <reason>, cases }; the reason is shown as an exemption note"

key-files:
  created:
    - packages/ports/test/KeysetOrder.test.ts
    - packages/sql/test/KeysetSqlOrder.test.ts
    - packages/test/test/support/Listings.ts
    - packages/test/test/RecordsContract.list.test.ts
  modified:
    - packages/ports/src/Keyset.ts
    - packages/test/src/internal/contract.ts

key-decisions:
  - "the collation branch refuses a collation key that is not last, requires every tie group contiguous and in its place, and checks each adjacent pair with the SQL client's `<` (default collation, no collation clause), so it passes on Postgres en_US.utf8 by self-consistency, not by matching memory"
  - "the page fixture's cursor and the BIGINT createdAt are plain numbers, so the SQL adapter reads rows with Number(row.createdAt) (the pg driver returns BIGINT as text)"
  - "orderCase keeps refusing through assert.fail in Effect.sync (13-02 deviation 1), not Effect.fail(new Error), because of the Effect language service rule TS377023"

patterns-established:
  - "a fixture store with a correct and a wrong plugin proves a generated case: the wrong memory adapter must fail exactly its generated cases in (memory) and none in (sql)"

requirements-completed: []
requirements-groundwork: [ORD-01, ORD-03]

duration: about 35 min
completed: 2026-12-03
status: complete

actuals:
  tokens: 11400
  tasks: 3
  commits: 6
plan_head_before: 2329ecdf1fa36f3de934c5ab5fb02b19806e4853
plan_head_after: 5218a33dad058d8f608d6f70fda9f1b78e63b23c

coverage:
  - id: D1
    description: "Keyset.reverse and the direct tests of sorted, reverse and orderBy (ties, empty, single, BASE-06 code-unit order, chronological literals, qualified and hostile columns, mixed directions)"
    requirement: ORD-01
    verification:
      - kind: unit
        ref: "packages/ports/test/KeysetOrder.test.ts"
        status: pass
      - kind: integration
        ref: "packages/sql/test/KeysetSqlOrder.test.ts (SQLite, and pnpm test:pg on Postgres)"
        status: pass
    human_judgment: false
  - id: D2
    description: "The generated case's collation branch and pages walk, proven on a fixture store that passes when correct and fails exactly its three memory cases when wrong"
    requirement: ORD-03
    verification:
      - kind: integration
        ref: "packages/test/test/RecordsContract.list.test.ts (SQLite, and pnpm test:pg on Postgres)"
        status: pass
    human_judgment: false
  - id: D3
    description: "The unordered form of the list verdict: cases kept, no generated case, a shown reason, a blank reason refused when the suite is built"
    requirement: ORD-03
    verification:
      - kind: unit
        ref: "packages/test/test/RecordsContract.list.test.ts#an unordered list"
        status: pass
    human_judgment: false
---

# Phase 13 Plan 03: Keyset.reverse, the collation branch, pages and the unordered list form Summary

**`Keyset.reverse`, direct SQLite and Postgres tests of `sorted`, `reverse` and `KeysetSql.orderBy`, and the `list` verdict's collation self-consistency check (against the backend's own `<`), `pages` walk at every size and `unordered` form, each proven on a `Listings` fixture whose wrong memory adapter fails exactly its three generated cases.**

## Performance

- **Duration:** about 35 min
- **Completed:** 2026-12-03
- **Tasks:** 3 (each RED then GREEN)
- **Files:** 6 (4 new, 2 modified; no existing test file touched)

## Accomplishments

- **`Keyset.reverse` (`4096b605`):** builds fresh `OrderKey`s with the opposite direction and `Ord.flip(rows)`, keys only (a `Declaration`'s `cursorOf` and `against` are dropped). `KeysetOrder.test.ts` (9 tests) proves ties separated and merged never, the input untouched, `[]` and one row, the BASE-06 strings in code-unit order for canonical and collation keys (`KEY1, Key-1, key-1, key10, key2, key_1`), the `Keyset.test.ts` chronological literals reproduced with `sorted` and `reverse` as their exact reverse, `reverse(reverse(o))` sorting like `o`. `KeysetSqlOrder.test.ts` (5 tests) proves `"c"."depth" ASC` and `"t"."createdAt" DESC` compile, a `we"ird` column escapes, `make` still refuses mixed directions, and ids come back in `Keyset.sorted`'s order for ascending, descending and both mixed orders, with plain and alias-qualified (`p.at`) columns.
- **Collation branch and `pages` (`c5609571`):** `orderCase` refuses a collation-defined key that is not last; for a collation last key each tie group must come back contiguous and in place, each adjacent pair ordered by `SELECT CASE WHEN CAST(a AS TEXT) < CAST(b AS TEXT) ...` when a `SqlClient` is in context (code unit otherwise), and two reads equal. With `pages`, every limit from 1 to the arranged count must concatenate to the first read. No collation clause anywhere.
- **`unordered` (`5218a33d`):** `{ list: { unordered: <reason>, cases } }` registers `<op> [list]: <case>` (memory and SQL) and one passing note `<key>.<op> is exempt: declares no order: <reason>`; `classify` throws naming the operation when the reason is blank (`trim() === ""`). No runner change (`git diff 29778433 -- RecordsContract.ts StoreContract.ts` is empty).
- **Fixture (`e0886fb6`, `f38ede75`):** `EntryRecords` over `listings_entry` with `byOwner` (createdAt, id canonical), `byName` (createdAt, name collation, the six BASE-06 strings), `page` (the paged twin) and `search` (unordered), plugins `Listings` and `BrokenListings`, run through the recording framework of `RecordsContract.test.ts`.

## RED outputs

Task 1 (`npx tsc -p tsconfig.test.json`, before `reverse` existed, `4889c8f1`): only `TS2339: Property 'reverse' does not exist on type 'typeof Keyset'` (6 sites) plus the dependent `TS7006` on `k`.

Task 2 (`e0886fb6`): tsc `TS2353: 'pages' does not exist in type 'ListArrangement<EntryRecords>'`; vitest `Tests 3 failed | 6 passed (9)`:

```
byName [list]: the last key is collation-defined, which only the collation branch checks;
  expected [key-1, Key-1, key_1, KEY1, key10, key2], listed []        (memory and sql)
no failure for page [list]: the declared order (createdAt asc, id asc) on tied rows   (page-seek fault unseen)
orderCase refuses "a collation-defined key that is not last": message lacked the refusal
```

Task 3 (`f38ede75`): tsc `TS2353: 'unordered' does not exist in type '{ readonly order: Order<never>; ... }'`; vitest `TypeError: Cannot read properties of undefined (reading 'keys')` (the suite module failed to load).

## BrokenListings: the three `(memory)` failures

`Tests` for the broken plugin: exactly 3 failures, all in `listings/records/EntryRecords (memory)`, none in `(sql)` (verified on SQLite and on Postgres):

```
byOwner [list]: the declared order (createdAt asc, id asc) on tied rows
  byOwner [list]: the listing is not in the declared order;
  expected [..01, ..02, ..03, ..04], listed [..03, ..02, ..01, ..04]          (ties id descending)
byName [list]: the declared order (createdAt asc, name asc) on tied rows
  byName [list]: the backend does not order "key_1" before "key-1";
  expected [key-1, Key-1, key_1, KEY1, key10], listed [key_1, key-1, Key-1, KEY1, key10]   (locale comparison)
page [list]: the declared order (createdAt asc, id asc) on tied rows
  page [list]: pages of 1 do not add up to the listing;
  expected [..01, ..02, ..03, ..04], listed [..01, ..04]                       (seek on createdAt alone drops 02 and 03)
```

(`..0N` abbreviates `019a8f00-0000-7000-8000-00000000000N`.)

## Gate results

| Check | Result |
|-------|--------|
| `npx tsc -b tsconfig.json`, `npx tsc -p tsconfig.test.json` | clean (only the 2 pre-existing `TS377149`) |
| `pnpm test` (unit) | `Test Files 443 passed \| 11 skipped (454)`, `Tests 6946 passed \| 2 expected fail \| 54 skipped (7002)`; 13-02's 6921 plus this plan's 25 new tests (9 + 5 + 11); expected-fail and skipped unchanged |
| `RecordsContract.test.ts` | still `4 * 2 + 2` passed for Counters |
| Postgres `pnpm test:pg packages/sql/test/KeysetSqlOrder.test.ts` (port 55435) | `Test Files 1 passed (1)`, `Tests 5 passed (5)` |
| Postgres `pnpm test:pg packages/sql/test/KeysetSqlOrder.test.ts packages/test/test/RecordsContract.list.test.ts` | `Test Files 2 passed (2)`, `Tests 15 passed \| 1 skipped (16)` (the skip is the SQLite-only probe); the correct `byName` case passes on `en_US.utf8`; `docker ps -a \| grep -c awthaq-test-pg` is 0; `dawa-*` untouched |
| `pnpm check:error-tags` | `165 internal and 137 wire error tags` (baseline) |
| `pnpm circular` | no findings |
| `pnpm lint` | exits 1 on the baseline findings only (2 errors, 7 warnings, none in `packages/ports`, `sql`, `test`); `npx oxlint packages/ports/src packages/sql/src packages/test/src` exits 0 |
| `grep -c COLLATE` on `contract.ts` and `Listings.ts` | 0 and 0 |
| `git diff --quiet 29778433 -- packages/test/src/RecordsContract.ts packages/test/src/StoreContract.ts` | exit 0 (no runner change) |
| `git diff --name-only --diff-filter=MD 2329ecdf..HEAD -- packages examples features \| grep -E '/test/\|\.test\.'` | prints nothing (only new test files); `packages/admin/test` unchanged |
| `13-order-census-check.sh` default mode | not rerun or edited (13-10 owns it; this plan changed no base `file:line` token) |

## Task Commits

1. Task 1 RED `4889c8f1` (test), GREEN `4096b605` (feat): `Keyset.reverse`
2. Task 2 RED `e0886fb6` (test), GREEN `c5609571` (feat): collation branch and `pages`
3. Task 3 RED `f38ede75` (test), GREEN `5218a33d` (feat): the `unordered` form

**Plan metadata:** the `docs(13-03)` commit that follows this file.

## Deviations from Plan

**1. [Rule 1 - small] The compiled ORDER BY has no space after the comma.** The plan's behavior line says `"c"."depth" ASC, "t"."createdAt" DESC`; the client's `sql.csv` compiles `ASC,"t"`. The assertion matches `ASC\s*,\s*"t"` (as `KeysetSql.test.ts` does) and a second assertion checks the literal `"c"."depth" ASC`. Found during Task 1 GREEN; fixed in `4096b605`.

**2. [Process] RED tests adjusted in the GREEN commit.** The two Task 1 test files were corrected in the GREEN commit (the compile-text regex above and a `reduce`-free flipped-comparator check for `noUncheckedIndexedAccess`); `effect/Order` was imported as `Ord` in them to follow the "files that name `Keyset.Order`" rule, an amend of my own unpushed GREEN commit (the first amend carried a broken `sed` on macOS, noticed at the next test run and fixed by a second amend before any later commit).

**3. [Rule 3 - Blocking] Failures stay `assert.fail`, not `Effect.fail(new Error(...))`.** Same cause as 13-02 deviation 1 (language service TS377023); every new refusal in `orderCase` goes through the existing `refuse`.

**4. [Rule 3 - Blocking] Fixture layers are built inside the class body.** `Layer.effect(EntryRecords, ...)` called from a module-level function referenced the class binding before its declaration (`TS2449`, then a TDZ `ReferenceError`); the adapters are plain `Effect<EntryRecordsShape>` values and the class's static fields wrap them, as `Counters.ts` does.

**5. [Rule 2 - small] `createdAt` is a BIGINT of epoch milliseconds in the fixture, read with `Number(...)`.** The plan said "the column type Counters-style fixtures use for DateTime"; `Counters` has none, and a number keeps the fixture free of dialect codecs. The pg driver returns BIGINT as text, hence the `Number()` in the SQL adapter.

**Total deviations:** 1 small test fix, 1 process note, 2 blocking fixes, 1 fixture choice. **Impact:** none on scope; no `src` behavior differs from the plan.

## Known Stubs

None.

## Threat Flags

None. T-13-08 mitigated (the probe binds `${a}` and `${b}` as parameters inside fixed SQL; never interpolated). T-13-09 mitigated (guards for fewer than two names, duplicate names, a single group, no tie group, a non-last collation key and mixed grouping directions each have a direct failing test; a blank `unordered` reason throws when the suite is built, tested for `""` and whitespace). T-13-10 mitigated (qualified-column and hostile-column compile tests in `KeysetSqlOrder.test.ts`).

## Issues Encountered

None beyond the deviations. No known intermittent (StoreContract `:memory:` case, TenantMiddleware 404) appeared. ORD-01 and ORD-03 are shared with later plans and are not marked complete.

## Next Phase Readiness

Ready for 13-04 (organization adoption): `Keyset.reverse` exists for the Membership `offset` descending read; a plugin suite can now declare `list` with a collation last key, `pages`, or `unordered`.

## Self-Check: PASSED

- Created files exist: `packages/ports/test/KeysetOrder.test.ts`, `packages/sql/test/KeysetSqlOrder.test.ts`, `packages/test/test/support/Listings.ts`, `packages/test/test/RecordsContract.list.test.ts` (FOUND).
- All six task commits are ancestors of HEAD (`git rev-list --count 2329ecdf..HEAD` is 6, measured from the ledger).
- Acceptance criteria re-run: `export const reverse` 1, `KEY1` in `KeysetOrder.test.ts` 2, `"c"."depth"` in `KeysetSqlOrder.test.ts` 1, `serviceOption(SqlClient.SqlClient)` 1, `declares no order: ` 2, `unordered:` in `Listings.ts` 1, `trim() === ""` 1, `COLLATE` 0, existing Keyset and KeysetSql test files unchanged.

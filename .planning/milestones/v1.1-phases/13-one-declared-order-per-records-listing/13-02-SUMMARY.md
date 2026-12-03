---
phase: 13-one-declared-order-per-records-listing
plan: 02
subsystem: testing
tags: [ordering, keyset, records-contract, declared-order, sql, tracer, types]

requires:
  - phase: 13-01
    provides: the census, the pin map with the generated case title format, 13-cases-kept.sh
provides:
  - "Keyset.Order, OrderKey, Text, TextOf, sorted and the two-kind overloaded Keyset.key; Declaration extends Order"
  - "KeysetSql.orderBy(order) (each key in its own direction, no COLLATE); make reuses it"
  - "RecordsContract list verdict { order, arrange, cases? }, ListArrangement, orderCase and the classify branch"
  - "ApiKeyRecords.apiKeyOrder, both adapters of listByOwner derived from it, the helper deleted"
  - "text required by the type on string keys; text: canonical on the three src page orders"
  - "13-pin-neutral.sh and KeysetOrder.types.test.ts"
affects: [13-03, 13-04, 13-05, 13-06, 13-07, 13-08, 13-09, 13-10, 13-11]

tech-stack:
  added: []
  patterns:
    - "an unpaged listing declares a Keyset.Order once; memory is Keyset.sorted(order, rows), SQL is ORDER BY ${KeysetSql.orderBy(order)(sql)}"
    - "a list verdict generates its tied-rows case from the declaration and arranged groups, never from an adapter's comparator"
    - "a Pin change commit carries the 13-pin-neutral.sh output in its body"

key-files:
  created:
    - packages/ports/test/KeysetOrder.types.test.ts
    - .planning/phases/13-one-declared-order-per-records-listing/13-pin-neutral.sh
  modified:
    - packages/ports/src/Keyset.ts
    - packages/sql/src/KeysetSql.ts
    - packages/test/src/internal/contract.ts
    - packages/api-key/src/ApiKeyRecords.ts
    - packages/api-key/test/contract/ApiKeyRecords.ts
    - packages/ports/src/UserStore.ts
    - packages/admin/src/ImpersonationRecords.ts
    - packages/organization/src/OrganizationRecords.ts
    - packages/ports/test/Keyset.test.ts
    - packages/ports/test/Keyset.types.test.ts
    - packages/sql/test/KeysetSql.test.ts

key-decisions:
  - "list verdict is { order: Keyset.Order<never>, arrange: Effect<ListArrangement>, cases? }; ListArrangement.listed is an Effect so the case can read the listing twice; Order<Row> is assignable to Order<never> (the flagged assumption held, tsc accepted it)"
  - "orderCase refuses through assert.fail inside Effect.sync (node:assert/strict, as storeContract does), not Effect.fail(new Error), because the Effect language service rejects a global Error in a failure channel (TS377023)"
  - "text is optional in the first commit and required by TextOf in the last, so every commit builds; the missing-text @ts-expect-error sits on the call line because the overload error is reported there"

patterns-established:
  - "Pin change commits use a subject starting `Pin change:` and carry `13-pin-neutral.sh HEAD:` output in the body"

requirements-completed: []
requirements-groundwork: [ORD-01, ORD-02, ORD-03]

duration: about 25 min
completed: 2026-12-03
status: complete

actuals:
  tokens: 7850
  tasks: 3
  commits: 9
plan_head_before: 5d1c04b520cb4c6354a2439dbe513c7e49b9b6b8
plan_head_after: be0549f5a4814158f7fae3022aacdf88437bc454
---

# Phase 13 Plan 02: Declared orders, the list verdict and the ApiKey tracer Summary

**The declaration API (`Keyset.Order`/`OrderKey`/`Text`/`sorted`, a two-kind `Keyset.key` whose `text` the type requires on string keys), `KeysetSql.orderBy` and the `RecordsContract` `list` verdict with its generated tied-rows case, proven end to end on `ApiKeyRecords.listByOwner` across memory, SQLite and Postgres, with the generated case shown failing on a wrong tie order.**

## Accomplishments

- **Declaration API (`f0ab92ec`):** `Keyset.ts` renames `effect/Order` to `Ord`, adds `Text`, `OrderKey`, `Order`, `sorted`; `Key` extends `OrderKey`, `Declaration` extends `Order`, `key` is overloaded (cursor makes a `Key`, none an `OrderKey`); `window` now sorts through `sorted`. `chronological` is untouched here (13-10 removes it).
- **`KeysetSql.orderBy(order)`** lifts the ORDER BY into a function that takes each key's own direction (mixed allowed); `make` keeps its mixed-direction refusal and reuses it, so every existing seek's ORDER BY text is unchanged (existing `KeysetSql.test.ts` pins pass with only `text` added). No `COLLATE`.
- **`list` verdict:** `ListArrangement`, the `Verdict` member, `Entry["verdict"]` gains `"list"`, `classify` registers `<operation> [list]: the declared order (<column> <direction>, ...) on tied rows` (exactly the 13-PIN-MAP `Generated title` format) plus each extra case under `[list]`. The collation branch (last key `text: "collation"`) refuses with a message naming the missing branch (13-03 owns it).
- **Tracer (`1fe4c75c`, `5f10b932`):** `ApiKeyRecords.apiKeyOrder` (createdAt desc, id desc canonical) exported; the suite takes `list` with two tied ids inserted ascending and another owner's key at the same instant; the old read case is kept by name; both adapters then derive from `apiKeyOrder`, `newestFirst` and the `Keyset.chronological` call deleted, the `WHERE "ownerId"` filter kept in the same statement.
- **text rule (`27ddf5f4` RED, `be0549f5` GREEN):** `TextOf<V>` requires `text` on string values and refuses it otherwise; `UserStore.pageOrder`, `OrganizationRecords.pageOrder`, `ImpersonationRecords.pageOrder` state `text: "canonical"`; `ApiKeyRecords.apiKeyOrder` and the three existing Keyset test files state theirs.
- **Pin changes (`76bd5133`, `42873491`, `f672b050`):** one commit per Keyset test file, `text` lines only, each body carrying the `13-pin-neutral.sh` output (`neutral <file>`).

## Gate results

| Check | Result |
|-------|--------|
| `npx tsc -b tsconfig.json`, `npx tsc -p tsconfig.test.json` | clean (only the 2 pre-existing `TS377149` warnings) |
| `pnpm test` (unit) | `Test Files 440 passed \| 11 skipped (451)`, `Tests 6921 passed \| 2 expected fail \| 54 skipped (6977)`; baseline 6918 plus this plan's 3 new tests (generated ApiKey case on memory and SQLite, one type test); expected-fail and skipped unchanged |
| Postgres (`pnpm test:pg packages/api-key/test/Contract.test.ts`, port 55435) | `Tests 77 passed (77)`; `listByOwner [list]: the declared order (createdAt desc, id desc) on tied rows` and the kept read case pass in `(sql)` on Postgres; no `awthaq-test-pg-*` container left; no `dawa-*` container touched |
| vitest `api-key/test/Contract.test.ts packages/ports/test packages/sql/test packages/test/test` verbose | the generated ApiKey case reported twice (memory, sql); rc 0 |
| `pnpm lint` | same 2 `consistent-type-assertions` errors (`Saml.ts:401`, `OrganizationMigrations.ts:564`) and 7 `require-yield` warnings as the baseline; no row in `packages/ports`, `sql`, `test`, `api-key`, `admin` |
| `npx oxlint packages/ports/src packages/sql/src packages/test/src packages/api-key/src` | exits 0, no finding |
| `pnpm check:error-tags` | `165 internal and 137 wire error tags` (baseline) |
| `pnpm circular` | no findings |
| `13-cases-kept.sh packages/api-key/test/contract/ApiKeyRecords.ts` | `kept`, exit 0 |
| `git diff --quiet 29778433 -- packages/admin/test` | exit 0 (admin cursor goldens passed unedited in the full run after `ImpersonationRecords.pageOrder` gained `text`) |
| `13-pin-neutral.sh` on the three Pin change commits | `neutral` for each; run on `1fe4c75c` it prints `CHANGED` for src and a non-text test change and exits 1 |
| `13-order-census-check.sh` (default mode, not edited here) | exit 1: `A=44 B=32 C=5 rows=65 listings=28 operations=39 missing=9`. The 9 missing tokens are base `file:line` citations that moved (`ApiKeyRecords.ts:168`, `:265`, `OrganizationRecords.ts:69`, `:461`, five `ImpersonationRecords.ts` lines) after `text` lines were added; B fell from 33 to 32 as the `chronological` sort lines left. 13-10 owns the census end state |
| `13-pin-map-check.sh` static | still prints `ok <title>` for the 11 rows |

## The tie mutation (recorded, then restored)

Memory `newestFirst` was replaced by a comparator that sorts createdAt descending but ties by id ascending, then `git checkout -- packages/api-key/src/ApiKeyRecords.ts` restored it (see Deviations 3 for the one slip this caused). `vitest run packages/api-key/test/Contract.test.ts` then exited 1, `Tests 2 failed | 74 passed (76)`, both in `(memory)`:

```
listByOwner [list]: the declared order (createdAt desc, id desc) on tied rows:
AssertionError: listByOwner [list]: the listing is not in the declared order;
expected [019a8f00-0000-7000-8000-000000000003, 019a8f00-0000-7000-8000-000000000002, 019a8f00-0000-7000-8000-000000000001],
listed   [019a8f00-0000-7000-8000-000000000002, 019a8f00-0000-7000-8000-000000000003, 019a8f00-0000-7000-8000-000000000001]
```

The kept read case failed too (`expected [ 'b', 'c', 'a' ] to deeply equal [ 'c', 'b', 'a' ]`). The generated case proves the tie order, not only membership.

Lint guard mutation (acceptance): an `as Key<Row, Cursor>` cast in the `key` implementation made `oxlint packages/ports/src` report `consistent-type-assertions` (exit 1); restored.

## Task 3 step 1: RED output

`npx tsc -p tsconfig.test.json` with `KeysetOrder.types.test.ts` added and `text` still optional (commit `27ddf5f4`):

```
packages/ports/test/KeysetOrder.types.test.ts(46,3): error TS2578: Unused '@ts-expect-error' directive.
packages/ports/test/KeysetOrder.types.test.ts(54,3): error TS2578: Unused '@ts-expect-error' directive.
```

Line 46 is the missing-text refusal, line 54 the text-on-`DateTime` refusal; the `text: "other"` and mismatched-value-type refusals already held. After GREEN the same command reports nothing.

## Task Commits

1. `f0ab92ec` feat: declared orders, KeysetSql.orderBy and the list verdict
2. `1fe4c75c` test: ApiKeyRecords.listByOwner takes the list verdict
3. `5f10b932` refactor: ApiKeyRecords.listByOwner derives from apiKeyOrder
4. `3bef1523` docs: pin-neutral check for text-only pin changes
5. `76bd5133`, `42873491`, `f672b050` Pin change commits (Keyset.test.ts, Keyset.types.test.ts, KeysetSql.test.ts)
6. `27ddf5f4` test: the text rule of Keyset.key, failing (RED)
7. `be0549f5` feat: Keyset.key requires text on string keys (GREEN)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] orderCase refuses through `assert.fail`, not `Effect.fail(new Error(...))`**
- **Found during:** Task 1, `npx tsc -b`
- **Issue:** the Effect language service reports `TS377023` (global `Error` loses type safety in the failure channel) as an error on `Effect.fail(new Error(...))`.
- **Fix:** `Effect.sync(() => assert.fail(message))` with `node:assert/strict`, the same assertion `packages/test/src/internal/storeContract` already uses; the message still names the operation and the expected and listed names, and the runner's `Cause.pretty` shows it (see the mutation output above).
- **Files modified:** `packages/test/src/internal/contract.ts`; **Commit:** `f0ab92ec`

**2. [Process] Pin change subject.** The executor instruction asks for a subject starting `Pin change:`; the plan's example put it in the body. The three commits use the subject `Pin change: text added to the string keys of <file>` (the plan's `git log --grep='^Pin change: text added'` verify matches either way) and carry the script output in the body (written by amending the commit once, since the output needs the commit to exist).

**3. [Process slip, fixed] Commit 2 first landed without `apiKeyOrder`.** After the tie mutation I restored `ApiKeyRecords.ts` with `git checkout --`, which also discarded the not-yet-committed `apiKeyOrder` addition; commit `de8e030c` therefore held a test importing a missing export. I noticed at the next edit (tsc error on `apiKeyOrder`), re-added the export and amended my own unpushed commit (now `1fe4c75c`) so every commit builds. No other ref or branch was touched.

**4. [Rule 1 - small] the missing-text `@ts-expect-error` moved to the call line** in `KeysetOrder.types.test.ts` (the overload error is reported at the call, not at the `row` property); done in the GREEN commit. Likewise the `notADeclaration` directive sits above its `keys:` line.

**Total deviations:** 1 auto-fixed blocker, 1 process note, 1 self-corrected slip, 1 test-placement fix. **Impact:** none on scope or behavior.

## Known Stubs

None.

## Threat Flags

None. T-13-04 mitigated (`KeysetSql.orderBy` columns only from declaration literals through `sql(column)`, direction one of two keywords, no value interpolated; the existing `we"ird` pin passes with `text` added); T-13-05 mitigated (`WHERE "ownerId"` kept in the same statement as the derived ORDER BY; the arrangement's other-owner row and the kept read case pass on memory, SQLite and Postgres); T-13-06 mitigated (`13-cases-kept.sh` kept, three neutral Pin change commits, tie mutation recorded failing); T-13-07 mitigated (no `any`, `as` or non-null in src, oxlint clean and the cast mutation shown failing, `@ts-expect-error` cases prove the text rule).

## Issues Encountered

None beyond the deviations. No known intermittent (StoreContract `:memory:` case, TenantMiddleware 404) appeared in the full unit run. ORD-01, ORD-02 and ORD-03 are shared with later plans and are not marked complete.

## Next Phase Readiness

Ready for 13-03 (`Keyset.reverse`, the collation branch, `ListArrangement.pages`, the `unordered` form). `Keyset.key`'s `text` rule is enforced now, so every new declaration compiles against it. Adoption plans must re-point the census rows their moved lines affect (the default census run currently reports 9 moved tokens, listed above).

## Self-Check: PASSED

- Created files exist: `packages/ports/test/KeysetOrder.types.test.ts`, `.planning/phases/13-one-declared-order-per-records-listing/13-pin-neutral.sh` (FOUND).
- All nine task commits are ancestors of HEAD (`git rev-list --count 5d1c04b5..HEAD` is 9, measured from the ledger).
- Acceptance criteria re-run: `Keyset.chronological` outside comments in `ApiKeyRecords.ts` 0, `newestFirst` 0, `KeysetSql.orderBy(apiKeyOrder)` 1, `export const orderBy` 1, `export interface Order<` 1, `export type TextOf` 1, `text: "canonical"` on the three src declarations 3, `@ts-expect-error` in `KeysetOrder.types.test.ts` 6, three `Pin change: text added` commits, `13-pin-neutral.sh` executable.

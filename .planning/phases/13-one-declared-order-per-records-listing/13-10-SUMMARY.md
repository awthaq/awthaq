---
phase: 13-one-declared-order-per-records-listing
plan: 10
subsystem: testing
tags: [ordering, keyset, records-contract, type-level, census, pins, postgres]

requires:
  - phase: 13-02
    provides: Keyset.Order/sorted, KeysetSql.orderBy, the list verdict and its generated tied-rows case
  - phase: 13-03
    provides: the Listings fixture, the collation branch and the unordered form
  - phase: 13-04
    provides: organization adoption (13-04..13-09 moved every listing to list)
provides:
  - "RecordsContract.suite refuses read for an operation whose success type is an array, a Keyset.Page or an { items } set (SuccessOf, IsListing, VerdictFor, private)"
  - "RecordsContract.list.types.test.ts: four refusals, each beside the same suite under list, plus the verdicts that stay open"
  - "Keyset.chronological removed from @awthaq/ports (no caller remained)"
  - "13-ORDER-CENSUS.md ## Adopted order sites and ## End state; --end and default mode exit 0"
  - "the four RecordOrderPins.test.ts files deleted in one proving commit with the --run output and a five-mutation log"
affects: [13-11, 13-12]

actuals:
  tokens: 21000
  tasks: 3
  commits: 6
plan_head_before: ffd77e2591e15b94b44f2613a82245d32f74eca1
plan_head_after: 19952b370cf3ba658adc0190b1376c4486307837

tech-stack:
  added: []
  patterns:
    - "a verdict ban is a mapped type over the store's operations: VerdictFor excludes the read member when the operation's success type is rows"
    - "a pin file is deleted only in a commit whose body carries the pin-map --run output and the mutation log that shows the generated cases catch each order shape"

key-files:
  created:
    - packages/test/test/RecordsContract.list.types.test.ts
  modified:
    - packages/test/src/RecordsContract.ts
    - packages/test/test/support/Listings.ts
    - packages/ports/src/Keyset.ts
    - packages/ports/test/Keyset.test.ts
    - .planning/phases/13-one-declared-order-per-records-listing/13-ORDER-CENSUS.md
  deleted:
    - packages/organization/test/RecordOrderPins.test.ts
    - packages/saml/test/RecordOrderPins.test.ts
    - packages/scim/test/RecordOrderPins.test.ts
    - packages/webhooks/test/RecordOrderPins.test.ts

key-decisions:
  - "The census operation rows keep the base file:line record; moved lines are cited by a new ## Adopted order sites table (65 rows) and the 12 left-over hand-written lines by ## End state, instead of rewriting 39 rows"
  - "listingOperations in the Listings fixture is checked with satisfies, not annotated, so each operation keeps its own verdict type under the ban"

patterns-established:
  - "Compile-time refusal tests come in pairs: the refusing suite with @ts-expect-error and the identical suite under the accepted verdict with no directive"

requirements-completed: []
requirements-groundwork: [ORD-01, ORD-02, ORD-03]

coverage:
  - id: D1
    description: "A listing cannot take read: array, Keyset.Page, { items, total } and Effect-valued array each fail to compile; read on an Option, write, atomic+race, exempt and both list forms still compile"
    requirement: "ORD-03"
    verification:
      - kind: unit
        ref: "packages/test/test/RecordsContract.list.types.test.ts (npx tsc -p tsconfig.test.json, 0 errors; RED had 4 TS2578)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Keyset.chronological is gone and its literals live on in KeysetOrder.test.ts with Keyset.sorted"
    requirement: "ORD-01"
    verification:
      - kind: unit
        ref: "packages/ports/test/KeysetOrder.test.ts#reproduces the chronological literals of Keyset.test.ts, and reverse is their exact reverse"
        status: pass
    human_judgment: false
  - id: D3
    description: "Census end state: no chronological helper, no locale comparison, every hand-written order line cited with a reason"
    requirement: "ORD-02"
    verification:
      - kind: other
        ref: "bash 13-order-census-check.sh --end (offenders=0) and default mode (missing=0)"
        status: pass
    human_judgment: false
  - id: D4
    description: "The 11 pins are replaced by generated cases proven by --run and five mutations"
    requirement: "ORD-03"
    verification:
      - kind: other
        ref: "bash 13-pin-map-check.sh --run (ok 1..ok 11) before deletion; mutation log in commit 19952b37"
        status: pass
      - kind: integration
        ref: "pnpm test:pg organization, saml, scim, webhooks, jwt Contract.test.ts (1099 passed)"
        status: pass
    human_judgment: false

duration: 11min
completed: 2026-12-03
status: complete
---

# Phase 13 Plan 10: Read-ban, chronological removal, census end state and pin deletion Summary

**RecordsContract refuses `read` for any operation that returns rows (array, Keyset.Page, `{ items }`), Keyset.chronological is removed, the census end-state check passes, and the four RecordOrderPins files are replaced by generated cases proven with the pin-map run and five order mutations.**

## Performance

- **Duration:** 11 min
- **Started:** 2026-12-03T02:40:26Z
- **Completed:** 2026-12-03T02:51:44Z
- **Tasks:** 3
- **Files modified:** 10 (1 created, 5 modified, 4 deleted)

## Accomplishments

- **Read-ban (Task 1).** `SuccessOf`, `IsListing` and `VerdictFor` (private to `RecordsContract.ts`) type `suite`'s operations; a listing under `read` is a type error. `tsc -b` and `tsc -p tsconfig.test.json` are clean over the whole repository, so all 39 operations were already on `list`. `StoreContract.ts` is unedited (`git diff --quiet 29778433` exits 0).
- **Type test.** RED (`6d8979a5`): 4 x `TS2578 Unused '@ts-expect-error'` at lines 25, 39, 53, 67 of `RecordsContract.list.types.test.ts`. GREEN (`a22b74ba`): 0 errors. Each refusal has its positive control (same suite under `list`), and `read` on `findById`, `write`/`atomic`+`race`/`exempt` on a listing and the four list forms compile.
- **`Keyset.chronological` removed (Task 2).** Only comments and a test title mention the word now. The describe went in `be32540c` (`Pin change:` line names the `KeysetOrder.test.ts` test); the helper and its `effect/DateTime` import in `03db5fc9`.
- **Census end state.** `--end`: `end: chronological=0 localeCompare=0 handwritten=12 cited=12 offenders=0`. Default: `A=53 B=35 C=5 rows=65 listings=28 operations=39 missing=0`. A mutated copy without the `TwoFactorStore.ts:517` row gives `offenders=1`.
- **Proving commit (Task 3, `19952b37`).** `--run` exited 0 (`ok 1` ... `ok 11`). Five mutations, each restored with `git checkout -- <file>`:

| Mutation | File | Failing tests |
|----------|------|---------------|
| (a) asc: ties by id descending | `ConnectionRecords.ts` listByOrganization | generated case in `(sql)` and `(libSQL)`; pin in `(sql)` |
| (b) desc: ties ascending | `SamlRecords.ts` listSpKeys | generated case in `(sql)`; pin in `(sql)` |
| (c) offset: ties by resourceId descending | `ScimRecords.ts` list | generated case in `(sql)`; pin in `(sql)` |
| (d) CTE: `t.id` descending | `TeamRecords.ts` descendants statement | generated `getDescendants` and `getSubtree` in `(sql)`; both pins in `(sql)` |
| (e) collation, no pin: memory kid reversed | `SigningKeyRecords.ts` listVerifiable | generated case and one kept case in `(memory)` |

## Task Commits

1. **Task 1 RED:** `6d8979a5` (test) - a listing cannot take read, failing
2. **Task 1 GREEN:** `a22b74ba` (feat) - RecordsContract refuses read for a listing
3. **Task 2:** `be32540c` (test, Pin change), `03db5fc9` (feat) - chronological removed
4. **Task 2 census:** `0e1e1ba6` (docs) - census end state
5. **Task 3:** `19952b37` (test) - the four pin files deleted with proof

## Test counts

| Run | Result |
|-----|--------|
| Four pin files before deletion | 4 files, 22 tests (11 pins, memory and sql) |
| `pnpm test` at the orchestrator's `ffd77e25` | 7017 passed |
| `pnpm test` after this plan | 440 files passed, 6995 passed, 2 expected fail, 54 skipped: exactly -22 (the pin runs); the new type test adds one token test and the removed `chronological` describe one |
| `pnpm test:pg` organization, saml, scim, webhooks, jwt `Contract.test.ts` | 5 files, 1099 passed |

`packages/test/test` once failed one test in its first run and passed in the next two (the known intermittent class; the failing name was not captured).

## Deviations from Plan

**1. [Rule 3 - Blocking] Census default mode needed 71 re-pointed citations.** Adoption plans left the base `file:line` tokens of the 39 operation rows unmoved, so default mode reported `missing=71` and the plan's "default mode exits 0" could not hold. Instead of rewriting the operation rows (which the plan says not to do) I added `## Adopted order sites` (65 rows, each tied to its operation row and declaration) and cited the other 6 through `## End state`. No existing row was edited. Committed in `0e1e1ba6`.

**2. [Rule 3 - Blocking] `listingOperations` annotation replaced by `satisfies`.** Under the ban, the fixture's `{ [K]: Verdict<EntryRecords> }` annotation no longer fits `VerdictFor`, and the type test needs the per-operation types. Fixture only; committed in `6d8979a5`.

**3. [Process] Mutations ran on the working tree, not a scratch copy,** as Task 3 step 2 says (`git checkout -- <file>` after each; `git status --short -- packages` empty before the deletion).

**Total deviations:** 2 blocking fixes, 1 process note. **Impact:** none on scope or behavior.

## Known Stubs

None.

## Threat Flags

None. T-13-30 mitigated (pins deleted only after `--run` and five mutations, outputs in the commit body). T-13-32 mitigated (positive-control pairs; whole-repo `tsc` with the ban).

## Issues Encountered

`13-pin-map-check.sh` static mode now fails by design: the pin files it reads are deleted. 13-12 should not call it. ORD-01, ORD-02 and ORD-03 are shared with later plans and are not marked complete.

## Next Phase Readiness

Ready for 13-11 (BEH-EA-036 rev 1.16, ADR-EA-041, overview, traceability, docs and `.changeset/declared-listing-order.md`, whose `Migration:` line names `Keyset.chronological`).

---
*Phase: 13-one-declared-order-per-records-listing*
*Completed: 2026-12-03*

---
phase: 12-tenancy-catalogue
reviewed: 2026-12-02T00:00:00Z
depth: standard
files_reviewed: 17
files_reviewed_list:
  - features/features/_guard/tenancy-composition.steps.test.ts
  - packages/core/src/Auth.ts
  - packages/core/test/TenancyMatrixPins.test.ts
  - packages/sql/src/CoreTables.ts
  - packages/sql/src/SealedColumn.ts
  - packages/sql/src/TenancyCatalogue.ts
  - packages/sql/src/TenantScope.ts
  - packages/sql/src/TenantScoped.ts
  - packages/sql/src/index.ts
  - packages/sql/src/internal/Identifier.ts
  - packages/sql/test/CoreTablePins.test.ts
  - packages/sql/test/TenancyCatalogue.postgres.test.ts
  - packages/sql/test/TenancyCatalogue.test.ts
  - packages/sql/test/TenantScope.postgres.test.ts
  - packages/sql/test/TenantScoped.test.ts
  - packages/test/src/TenantConformance.ts
  - packages/test/src/internal/contractRunner.ts
findings:
  critical: 0
  warning: 0
  info: 4
  total: 4
  necessity: 1
status: issues_found
---

# Phase 12: Code Review Report

**Reviewed:** 2026-12-02
**Depth:** standard
**Files Reviewed:** 17
**Status:** issues_found

## Summary

I diffed the move against `841a195a` and found no defects. `necessity-review.md` was not read, so IN-04 (necessity) is an Info finding resting on repo evidence, not on that guide. I did not run the tests or the typechecker; the checks below were done by reading and diffing.

- **`coverage` is byte-identical.** The body of `TenancyCatalogue.coverage` matches the removed `TenantScope.coverage` line for line. The only difference is formatting, plus the `partitionedTables` and `directoryTables` references now going to `CoreTables` directly. `enableRls` still issues DDL in the same order. `usingExpression` and `identifier` are unchanged apart from the `TENANT_SETTING` source (`TenantScoped`) and the shared `isPlain` predicate.
- **`violations` keeps the throw order.** It runs three passes, in this order: identifiers over all entries, then Derived parents, then cycles. `Auth.checkTenancy` throws `violations(order)[0]`, so the first refusal is the same one the old code threw. I confirmed that:
  - The "continue on stamped core table" short-circuit and the `else if GlobalParent` branch in `violations` preserve the old per-entry semantics.
  - `checkTenancy` is still called at the same point in `Auth.make`, so the pre-tenancy throw-order probes (O1 and O2) are unaffected.
  - The `TenancyDeclarationInvalid` message format is unchanged.
- **One identifier predicate.** `Identifier.ts` holds the only copy of the regex; a repo grep finds no other. The three callers keep their own failure shapes (catalogue `Identifier` violation, plain `Error` text in `identifier()`, `SealedColumn/InvalidDeclaration`). JS `$` without the `m` flag does not match before a trailing newline, so `"a\n"` is rejected as before.
- **No stale references to the removed `TenantScope` exports** remain in source, tests or docs outside `.planning` and `.scratch`.
- **Pin files.** The pin files hold up as tests. The matrix pin asserts the full outcome and covers all four option combinations, the shape and prefix checks, and four throw-order probes. The features pin and the Postgres pin both read back `pg_policy` and `pg_policies`, and both end with `disableRls`. The one limit is the `skipIf` on Postgres noted in the pin's own header; that is documented, not hidden.

Remaining items are all Info and none changes behavior.

## Info

### IN-01: `coverage` shadows the module's own `declared` export

**File:** `packages/sql/src/TenancyCatalogue.ts:162`
**Issue:** Inside `coverage`, `const declared = options?.plugins ?? [];` shadows the exported `declared` function declared at line 59. It is harmless today because `coverage` never calls `declared`. The same file now exports a function of that name, so a later edit that calls `declared(...)` inside `coverage` would silently hit the local array.
**Fix:** Rename the local, for example `const entries = options?.plugins ?? [];`, and update the three uses (`for (const entry of entries)`, `entries.filter(...)`). This is a pure rename with no output change.

### IN-02: The `cause` union is written twice

**File:** `packages/sql/src/TenancyCatalogue.ts:49` and `packages/core/src/Auth.ts:113`
**Issue:** `"Identifier" | "UnknownParent" | "GlobalParent" | "Cycle"` is spelled out in `Violation.cause` and again in `TenancyDeclarationInvalid.cause`. The first is assigned into the second in `checkTenancy`, so a new cause added to one must be added to the other to compile. That is a compile-time guard, not a bug. It does mean the catalogue and the error class can drift in the "wrong" direction: a cause removed from the catalogue still compiles in core.
**Fix:** In core, declare `readonly cause: TenancyCatalogue.Violation["cause"];`, so the catalogue is the single owner. `TenancyCatalogue` is already imported there.

### IN-03: The Postgres stub pin has no link to the features pin it copies

**File:** `packages/sql/test/TenancyCatalogue.postgres.test.ts:28-126` (against `features/features/_guard/tenancy-composition.steps.test.ts:55-89`)
**Issue:** The header says `DECLARED` is "that file's `TENANCY` literal rebuilt with the `TenantScoped` constructors". No test asserts the two agree. If the first-party composition's declarations change and only the features pin is updated, the Postgres stub keeps passing against a stale list. It would then no longer represent the real composition, which defeats its stated purpose. This is a test-correctness note, not about the literal values.
**Fix:** If a `Pin change:` commit ever touches one literal, touch the other in the same commit. Alternatively, add a render of `DECLARED` (the `render` function from the features pin) and assert it equals `TENANCY` in a location that can import both. The `packages/sql` test cannot import `@awthaq/core`, so the features file is the only place for that check.

### IN-04: `plugin?.dependsOn ?? []` guards a state that cannot occur

**File:** `packages/sql/src/TenancyCatalogue.ts:105-109`
**Category:** necessity
**Issue:** `entries` is built by `declared(plugins)`, so every `entry.plugin` is the `id` of some element of `plugins`. `plugins.find((candidate) => candidate.id === entry.plugin)` therefore always returns an element, and the `?.` and `?? []` never take their fallback branch. The only path to `undefined` is two plugins sharing an `id`, and then `find` returns the first, not `undefined`. The code inherited this from `checkTenancy`, and it is harmless defensive typing. It reads as if an unknown plugin were possible, which it is not.
**Evidence:** `declared` (lines 59-66) maps each plugin to entries with `plugin: plugin.id`; `plugins` is the same array passed to `find`.
**Fix:** Optional. Resolve the plugin while building the entries (iterate `plugins` and carry `dependsOn`) rather than looking it up again. This changes the shape of the code, not the behavior.

---

_Reviewed: 2026-12-02_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_

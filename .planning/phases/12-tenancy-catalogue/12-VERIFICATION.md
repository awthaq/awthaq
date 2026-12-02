---
phase: 12-tenancy-catalogue
verified: 2026-12-02T23:58:00Z
status: passed
score: 4/4 must-haves verified
covered_files:
  - ".changeset/tenancy-catalogue.md"
  - ".planning/phases/12-tenancy-catalogue/12-01-PLAN.md"
  - ".planning/phases/12-tenancy-catalogue/12-01-SUMMARY.md"
  - ".planning/phases/12-tenancy-catalogue/12-02-PLAN.md"
  - ".planning/phases/12-tenancy-catalogue/12-02-SUMMARY.md"
  - ".planning/phases/12-tenancy-catalogue/12-03-PLAN.md"
  - ".planning/phases/12-tenancy-catalogue/12-03-SUMMARY.md"
  - ".planning/phases/12-tenancy-catalogue/12-04-PLAN.md"
  - ".planning/phases/12-tenancy-catalogue/12-04-SUMMARY.md"
  - "features/features/_guard/tenancy-composition.steps.test.ts"
  - "packages/core/src/Auth.ts"
  - "packages/core/test/TenancyMatrixPins.test.ts"
  - "packages/sql/src/SealedColumn.ts"
  - "packages/sql/src/TenancyCatalogue.ts"
  - "packages/sql/src/TenantScope.ts"
  - "packages/sql/src/index.ts"
  - "packages/sql/src/internal/Identifier.ts"
  - "packages/sql/test/TenancyCatalogue.postgres.test.ts"
  - "packages/sql/test/TenancyCatalogue.test.ts"
  - "packages/test/src/TenantConformance.ts"
  - "packages/test/src/internal/contractRunner.ts"
  - "spec/behaviors/28-tenancy.md"
  - "spec/decisions/018-tenancy-is-an-organization.md"
covered_digest: "v4:sha256:bbac8eb5b1616c5f843d25787fcfd60392fe19fc99021c314c9d5b186d7879e9"
behavior_unverified: 0
overrides_applied: 0
---

# Phase 12: Tenancy catalogue Verification Report

**Phase Goal:** One tenancy catalogue in `@awthaq/sql` owns declaration validation and coverage derivation, and `Auth.make` only calls it, with row-level-security coverage byte-for-byte unchanged.
**Verified:** 2026-12-02
**Status:** passed
**Re-verification:** No, initial verification

## Goal Achievement

### Observable Truths (ROADMAP success criteria are the contract)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | A generated tenancy declaration matrix and a literal of the real composition's RLS-covered table list are committed before any move and reproduce byte for byte afterwards, including on Postgres | VERIFIED | Pins added in 64591dc6 (matrix, "the matrix has 40 cases" present), 3baae8b3 (real 17-plugin composition), 47f0600d (Postgres), all before the first `src` move a6fdae4d. The only later edit to the five pin files is 4d0c9729 (carries a `Pin change:` paragraph). I re-ran `12-pin-neutral.sh 4d0c9729` over the five files: all `unchanged`; I also read the diff, and it is import lines, `coverage`/`DeclaredTable`/`partitionedTables` reference names and describe titles only. `TenancyMatrixPins`, `CoreTablePins`, `TenantScoped`, `TenancyCatalogue`, `AuthTenancy`, `SealedColumn` tests: 6 files, 111 passed. features `tenancy-composition.steps.test.ts`: 6 passed, 1 skipped (the Postgres describe, which needs the full `pnpm test:pg`; the SUMMARY records it ran on the full run and the BDD pass count rose by exactly 7). `TenancyCatalogue.postgres.test.ts` on Postgres: 2 passed (my own run). CI confirmation is open (no git remote), recorded, not a gap. |
| 2 | A single catalogue validates declarations (Derived parents, Global parents, cycles, stamped core tables) and derives coverage; `Auth.make` only maps its violations to `TenancyDeclarationInvalid`, which stays in core with the same tag, four causes and messages | VERIFIED | `packages/sql/src/TenancyCatalogue.ts` exports `declared`, `violations`, `coverage` and the types. `violations` body compared with the pre-phase `checkTenancy` at 343210da: same three passes, same detail texts, same `CoreTables.isStamped` accept, same by-name cycle walk. `coverage` diffed against the pre-phase `TenantScope.coverage` (343210da): only the type names and `CoreTables.` prefixes differ (plus formatter wrapping). `Auth.ts` `checkTenancy` is `TenancyCatalogue.violations(order)[0]` mapped to `new TenancyDeclarationInvalid({pluginId, table, cause, message: "awthaq: plugin ... table ...: <detail>"})`; `build` sets `tenancy: TenancyCatalogue.declared(order)`. `TenancyDeclarationInvalid` stays in `Auth.ts` with tag `Auth/TenancyDeclarationInvalid` and the four causes `Identifier | UnknownParent | GlobalParent | Cycle`. `TenancyCatalogue.ts` imports only `CoreTables`, `internal/Identifier` and a type-only `TenantScoped`; `pnpm circular` clean; error tags 165 internal / 137 wire. |
| 3 | One `IDENTIFIER` rule replaces the three copies, and the `TenantScope` pass-through exports are dropped with a changeset carrying a `Migration:` line | VERIFIED | `grep` for the regex over `packages/*/src` finds exactly one, `internal/Identifier.ts` (`isPlain`). `SealedColumn.ts` and `TenantScope.ts` (`identifier()`) call `isPlain` and keep their own error shapes (`SealedColumn/InvalidDeclaration`; plain `Error` text pinned on Postgres). `TenantScope.ts` runtime exports are exactly `enableRls`, `disableRls`, `withTenant`. A grep for `TenantScope.(TENANT_SETTING\|partitionedTables\|directoryTables\|DeclaredTable\|RlsOptions\|Coverage\|coverage)` across `packages`, `features`, `examples`, `docs`, `spec` (CHANGELOG excluded) returns nothing. `.changeset/tenancy-catalogue.md`: `@awthaq/sql` minor, `@awthaq/test` and `@awthaq/core` patch, seven `Migration:` paragraphs, one per dropped name. `TenantConformance` and `contractRunner` now call `TenancyCatalogue.declared`; no other `src` file rebuilds the declared list (`packages/cli/src/Plugin.ts` only renders descriptions). |
| 4 | The rationale of ADR-EA-018 decision 10 and BEH-EA-328 for core's separate tenancy vocabulary is checked and either kept with a note or revised | VERIFIED | ADR-EA-018 Revision 1.8 decision 10 carries the note: `CoreTables.Tenancy` (`partitioned`/`directory`/`none`) stays separate from the four plugin kinds, with the reason (public union would widen, catalogue would carry schema facts against ADR-EA-004), and the two Derived-parent rules recorded as kept, unification deferred. BEH-28 Revision 1.18 BEH-EA-328 carries the matching paragraph. Both have matching newest Change History entries. `pnpm spec:verify:strict`: PASS 32, FAIL 0, SKIP 0 (my run). |

**Score:** 4/4 truths verified (0 present, behavior-unverified)

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `packages/sql/src/TenancyCatalogue.ts` | `declared`, `violations`, `coverage` | VERIFIED | 201 lines, real logic, wired from `Auth.ts`, `TenantScope.ts`, `TenantConformance.ts`, `contractRunner.ts`, exported in `index.ts` |
| `packages/sql/src/internal/Identifier.ts` | the one `isPlain` | VERIFIED | used by `SealedColumn`, `TenantScope`, `TenancyCatalogue` |
| `packages/sql/test/TenancyCatalogue.test.ts` | violations order and detail, empties, key set | VERIFIED | passes |
| `packages/core/test/TenancyMatrixPins.test.ts` | 40-case matrix | VERIFIED | passes |
| `features/features/_guard/tenancy-composition.steps.test.ts` | real-composition literals | VERIFIED | passes (Postgres describe skipped off the full pg run) |
| `packages/sql/test/TenancyCatalogue.postgres.test.ts` | stub-table policy read-back, identifier refusal | VERIFIED | 2 passed on Postgres |
| `.changeset/tenancy-catalogue.md` | `Migration:` per dropped name | VERIFIED | 7 paragraphs for 7 names |
| `.planning/phases/12-tenancy-catalogue/12-pin-neutral.sh` | name-only proof | VERIFIED | reruns clean |

### Key Link Verification

| From | To | Status | Details |
|------|----|--------|---------|
| `Auth.ts` | `TenancyCatalogue` | WIRED | `violations(order)[0]` at `checkTenancy`; `declared(order)` at `tenancy:` |
| `TenantScope.ts` | `TenancyCatalogue.coverage` | WIRED | `enableRls` plan |
| `SealedColumn.ts` | `isPlain` | WIRED | `validated()` |
| `index.ts` | `TenancyCatalogue` | WIRED | `export * as TenancyCatalogue` |
| `TenantConformance.ts`, `contractRunner.ts` | `TenancyCatalogue.declared` | WIRED | both call it with a one-plugin list |

### Data-Flow Trace (Level 4)

Pure derivation code, no rendered data. `auth.tenancy` flows from plugin declarations through `declared` into `enableRls`; the real-composition pin asserts the 33 rendered entries and the four covered lists. FLOWING.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Build | `npx tsc -b tsconfig.json` | exit 0, no output | PASS |
| Pins and catalogue | `npx vitest run` on the 6 sql/core test files | 111 passed | PASS |
| Features pin | `cd features && npx vitest run features/_guard/tenancy-composition.steps.test.ts` | 6 passed, 1 skipped | PASS |
| Conformance and TenantScope tests | `npx vitest run packages/test packages/sql/test/TenantScope` | 701 passed, 1 expected fail | PASS |
| Postgres policy pin | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/sql/test/TenancyCatalogue.postgres.test.ts` | 2 passed | PASS |
| circular, error tags, spec | `pnpm circular`; `pnpm check:error-tags`; `pnpm spec:verify:strict` | clean; 165/137; 32/0/0 | PASS |

I did not re-run the full no-file `pnpm test:pg`, `pnpm test`, `pnpm test:bdd` or knip; those rest on the orchestrator's evidence and the 12-04 SUMMARY (full Postgres run: vitest 6992 passed, BDD 1588 passed).

### Probe Execution

No probes declared by the phase. SKIPPED.

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| TEN-01 | 12-01, 12-04 | matrix and real-composition literal pinned before any move | SATISFIED | truth 1 |
| TEN-02 | 12-02 | one catalogue validates and derives; `Auth.make` only maps violations | SATISFIED | truth 2 |
| TEN-03 | 12-01, 12-02, 12-03, 12-04 | one IDENTIFIER rule, pass-through exports dropped with `Migration:` changeset, pins reproduce | SATISFIED | truth 3 |
| TEN-04 | 12-04 | ADR-EA-018 decision 10 / BEH-EA-328 rationale checked | SATISFIED | truth 4 |

All four IDs appear in PLAN frontmatter (12-01: TEN-01, TEN-03; 12-02: TEN-02, TEN-03; 12-03: TEN-03; 12-04: TEN-04, TEN-01, TEN-03) and in REQUIREMENTS.md (all marked Complete, Phase 12). No orphaned requirements.

### Anti-Patterns Found

No `TBD`, `FIXME`, `XXX` or stub patterns in the new catalogue and identifier files. No `knip.json` change since 343210da. No blockers.

### Human Verification Required

None. CI confirmation is open because no git remote is configured (Phases 8-11 same); recorded, not a gap.

### Gaps Summary

None. Two pre-existing hazards are recorded as follow-ups in 12-04-SUMMARY and deliberately not fixed, as planned: `enableRls` is not atomic on a bad identifier, and a plugin table named like a core table replaces the core table's policy (case 39).

---

_Verified: 2026-12-02_
_Verifier: Claude (gsd-verifier)_

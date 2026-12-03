---
phase: 11-live-organization-write-gate
plan: 02
subsystem: organization
tags: [postgres, advisory-locks, live-gate, sql-store, effect]
status: complete

requires:
  - phase: 11-live-organization-write-gate
    provides: "Rendezvous.holdsAdvisoryLock and the held (expected-fail) race cases"
provides:
  - "SqlStore.atomicallyShared(sql, key): shared twin of atomically"
  - "OrganizationRecords.withGateShared / withGateExclusive on both twins (key organization_live:org:<id>)"
  - "OrganizationLiveGate (child, deletion), OrganizationGone (tag OrganizationLiveGate/Gone), the tenth exposed system module"
  - "OrganizationDirectory.delete runs its cascade through the exclusive gate"
affects: [11-03, 11-04, 11-05, 11-06, 11-07, 11-08]

actuals:
  tokens: 36000
  tasks: 3
  commits: 4
plan_head_before: 0677c68c3e9db0331a433e9c98e1a5b9e9f76d79
plan_head_after: 559713dd9146fa21446ec07c2f6da6297680ac2b

tech-stack:
  added: []
  patterns:
    - "gate = shared lock then in-lock liveness read; the unit IS the gate's transaction"
    - "records twins own SqlClient and the lock key; the gate module depends on OrganizationRecords only"

key-files:
  created:
    - packages/organization/src/OrganizationLiveGate.ts
    - packages/organization/test/OrganizationLiveGate.test.ts
    - .changeset/sql-atomically-shared.md
    - .changeset/organization-live-gate.md
  modified:
    - packages/sql/src/SqlStore.ts
    - packages/sql/test/SqlStore.test.ts
    - packages/organization/src/OrganizationRecords.ts
    - packages/organization/test/contract/OrganizationRecords.ts
    - packages/organization/src/OrganizationSystem.ts
    - packages/organization/src/index.ts
    - packages/organization/src/OrganizationDirectory.ts
    - packages/organization/test/AuthComposition.test.ts
    - features/step-definitions/OrganizationWorld.ts
    - features/step-definitions/QadiOrganizationFixture.ts
    - examples/memory-server/app.ts
    - examples/sql-server/app.ts

key-decisions:
  - "The lock key organization_live:org:<id> is built only in OrganizationRecords (file-local liveGateKey); the gate module never sees SqlClient"
  - "Gone and suspended produce one OrganizationGone with the same fields (MTI-009); the liveness read's outage stays the records' StoreUnavailable and a lock/transaction SqlError passes through unchanged"
  - "Records pair gets the read verdict plus a derived tenancy reason; its Postgres lock behaviour is proven in SqlStore.test.ts and OrganizationLiveGate.test.ts, not in the contract"

requirements-completed: []
# LIVE-01 is shared with plans 11-03..11-06 and is not marked complete here.

duration: 13 min
completed: 2026-12-02
---

# Phase 11 Plan 02: OrganizationLiveGate over a shared advisory-lock twin

**`OrganizationLiveGate.child` (shared per-organization lock, then an in-lock liveness re-check that refuses a missing and a suspended organization alike) and `deletion` (exclusive lock), built on the new `SqlStore.atomicallyShared`, exposed as the tenth system module, with organization deletion already running through the exclusive gate. No child write is gated yet.**

## Accomplishments

- `SqlStore.atomicallyShared` is `atomically` with `pg_advisory_xact_lock_shared`; same unit-of-work lanes, a plain transaction on SQLite.
- `OrganizationRecords.withGateShared` / `withGateExclusive` (lock-only, no row read or written) on the memory and SQL twins, with contract cases (runs once and returns the value; failure passes through; row untouched) and a `derived` tenancy verdict.
- `OrganizationLiveGate.child(id)(effect)`: `withGateShared(id)` around `findById`, `OrganizationGone` when none or `suspendedAt` is set, else `effect`. `deletion(id)` is `withGateExclusive(id)`. No `OrganizationDirectory` in the module (no layer cycle; `pnpm circular` clean).
- `OrganizationDirectory.delete` runs its cascade in `liveGate.deletion(organizationId)`; `create` keeps its transaction; the `OrganizationNotFound` mapping and `SqlError` defect answer are unchanged.
- Exposure: `OrganizationSystem.services` has ten entries and provides the gate last (beneath the directory), `index.ts` exports the namespace, the AuthComposition pin reads ten.

## Task Commits

1. Task 1 (tracer), gate end to end: `2af61b81`
2. Task 2, shared twin's lock properties and `@awthaq/sql` changeset: `01a156a7`
3. Task 3a, exposure with the pin change (and the four composition type unions): `db5e6a98`
4. Task 3b, deletion through the gate and `@awthaq/organization` changeset: `559713dd`

Tracer gate: the Task 1 `<verify>` chain (build, unit run, `tsconfig.test.json`, Postgres run, `check:transactions`, `check:error-tags`) passed before expansion.

## Postgres results (`postgres:16`, port 55435, `AWTHAQ_POSTGRES_URL` unset for the runner)

| File | Result |
|---|---|
| `OrganizationLiveGate.test.ts` + `Contract.test.ts` | 2 files, 585 passed; the lock-probe case (`the shared gate lock is held inside child and deletion's exclusive one inside deletion (Postgres)`) passed, not skipped |
| `SqlStore.test.ts` | 16 passed; the six `atomicallyShared` cases passed (shared overlap asserted `true` on Postgres, `false` on SQLite; nested grant, including behind a queued excluder, without hanging) |
| `OrganizationLiveGate.sql.test.ts` (held cases) | `2 passed | 17 expected fail`, unchanged from 11-01; every held case still fails as expected and settles without a timeout |
| `OrganizationLiveGate.sql.test.ts` + `OrganizationConnectionLifecycle.sql.test.ts` + `ScimConnectionGate.sql.test.ts` + `AuthComposition.test.ts` | 4 files, `8 passed | 17 expected fail` |

SQLite/memory quick run (`vitest run packages/organization packages/saml packages/scim packages/sql`): 102 files passed, 7 skipped; 1850 passed, 8 expected fail (6 hook-gap twins and 2 roster-timing cases, as in 11-01), 36 skipped. `packages/test` and `packages/core`: 105 files passed, 1522 passed, 1 expected fail (the pre-existing `PluginMigrations` one). The `StoreContract` SQLite timeout flake did not appear. `pnpm circular`, `pnpm check:transactions`, `pnpm check:error-tags` clean; `tsc -b` and `tsc -p tsconfig.test.json` (apart from the existing `features/` Schema-class warnings) clean.

## Baselines measured at HEAD 559713dd (plan baselines were @e3f5148b / pre-11-01)

- `export const atomicallyShared` in `SqlStore.ts` = 1
- non-comment `withGate(Shared|Exclusive)` in `OrganizationRecords.ts` = 6; `organization_live:org:` = 1 (records file only)
- `OrganizationLiveGate/Gone` in the gate = 1; `OrganizationDirectory` in the gate = 0
- `describe("SqlStore.atomicallyShared"` = 1; `git diff --numstat e3f5148b -- SqlStore.test.ts` = `155 0` (nothing removed)
- `OrganizationLiveGate` in `OrganizationSystem.ts` >= 2 (import, services entry, provide); `export * as OrganizationLiveGate` in `index.ts` = 1
- non-comment `withTransaction` in `OrganizationDirectory.ts` = 1 (create); non-comment `liveGate.deletion` = 1
- last commit touching `AuthComposition.test.ts` carries `Pin change:`

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Four composition type unions had to name the new exposed service**
- **Found during:** Task 3, exposure commit
- **Issue:** adding the gate to the exposed services made `tsc -b` fail with TS2883 (declaration emit cannot name `OrganizationLiveGate`) in `features/step-definitions/OrganizationWorld.ts`, `features/step-definitions/QadiOrganizationFixture.ts`, `examples/memory-server/app.ts` and `examples/sql-server/app.ts`, which hand-list the exposed services for declaration emit.
- **Fix:** imported the `OrganizationLiveGate` namespace and added `OrganizationLiveGate.OrganizationLiveGate` to each union (one import line and one union member per file). These files were not in the plan's `files_modified`; no assertion or behaviour changed. The changeset's migration paragraph tells downstream hosts the same.
- **Files modified:** the four files above
- **Commit:** `db5e6a98`

### Form-only

**2. `OrganizationDirectory.delete` binds `const inGate = liveGate.deletion(organizationId)` and then calls it**, so the literal `liveGate.deletion` grep reads 1 (the formatter otherwise splits the chain over two lines). Same behaviour.

**3. TDD order.** Task 1 was written test-and-implementation together in one commit (new module); the "fail to compile first" step was not kept as a separate observation. The behaviour list is fully covered by the committed cases.

**Total deviations:** 1 auto-fixed (blocking), 2 form-only. **Impact:** none on behaviour.

## Known Stubs

None.

## Threat Flags

None beyond the plan's register: T-11-04 (liveness read after the lock) is covered by `child`'s structure and the cases above; T-11-05 by the single `OrganizationGone` and `check:error-tags`; T-11-06 by deletion reading nothing under its lock and the nested-grant cases.

## Issues Encountered

None.

## Next Phase Readiness

Ready for 11-03. `OrganizationLiveGate.child` is exposed and provided by `OrganizationSystem.layer`; fixtures that stub the directory without building the system layer need a gate stub `OrganizationLiveGate.of({ child: () => (e) => e, deletion: () => (e) => e })` when a gated site first requires it (RESEARCH Pitfall 6). The held cases are untouched and flip one kind per gate commit.

## Self-Check: PASSED

Created files exist (`OrganizationLiveGate.ts`, `OrganizationLiveGate.test.ts`, both changesets); commits `2af61b81`, `01a156a7`, `db5e6a98`, `559713dd` are ancestors of HEAD.

---
phase: 11-live-organization-write-gate
reviewed: 2026-12-02T00:00:00Z
depth: standard
files_reviewed: 34
files_reviewed_list:
  - examples/memory-server/app.ts
  - examples/sql-server/app.ts
  - features/step-definitions/OrganizationWorld.ts
  - features/step-definitions/QadiOrganizationFixture.ts
  - features/step-definitions/TenancyWorld.ts
  - packages/organization/src/OrganizationConnectionLifecycle.ts
  - packages/organization/src/OrganizationDirectory.ts
  - packages/organization/src/OrganizationHooks.ts
  - packages/organization/src/OrganizationInvitations.ts
  - packages/organization/src/OrganizationLiveGate.ts
  - packages/organization/src/OrganizationMembers.ts
  - packages/organization/src/OrganizationRecords.ts
  - packages/organization/src/OrganizationRoles.ts
  - packages/organization/src/OrganizationSystem.ts
  - packages/organization/src/OrganizationTeams.ts
  - packages/organization/src/TeamRecords.ts
  - packages/organization/src/index.ts
  - packages/organization/test/AuthComposition.test.ts
  - packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts
  - packages/organization/test/OrganizationConnectionLifecycle.test.ts
  - packages/organization/test/OrganizationConnections.test.ts
  - packages/organization/test/OrganizationLiveGate.sql.test.ts
  - packages/organization/test/OrganizationLiveGate.test.ts
  - packages/organization/test/OrganizationTeams.test.ts
  - packages/organization/test/contract/OrganizationRecords.ts
  - packages/organization/test/contract/TeamRecords.ts
  - packages/scim/src/Scim.ts
  - packages/scim/src/ScimConnections.ts
  - packages/scim/test/ScimConnectionGate.sql.test.ts
  - packages/scim/test/ScimLiveGate.sql.test.ts
  - packages/sql/src/SqlStore.ts
  - packages/sql/test/SqlStore.test.ts
  - packages/test/src/Rendezvous.ts
  - packages/test/test/Rendezvous.test.ts
findings:
  critical: 0
  warning: 3
  info: 5
  total: 8
  necessity: 0
status: issues_found
---

# Phase 11: Code Review Report

**Reviewed:** 2026-12-02
**Depth:** standard
**Files Reviewed:** 34
**Status:** issues_found

## Summary

The gate itself is sound. I traced every gated surface (member add, team create, team-member add, roster apply,
invitation create and accept, role create, connection create and domain-claiming update, SCIM connection create)
and each one takes the gate at the outermost point of its unit, re-reads the organization under the shared lock,
and maps `OrganizationGone` to the answer its early check already gives. Deletion takes the exclusive lock first.
I found no unit that shares and then upgrades, no veto hook inside a `child` call, and no gated surface left over
among the organization child writers (the ungated ones are the recorded F1 set, plus removals and updates, which
are not inserts). The `SqlError` mappings keep what each unit had before. The organization package tests for the
gate, teams, lifecycle and connections pass locally (130 passed, 1 skipped). The Postgres-only race tests were not
run (no `AWTHAQ_POSTGRES_URL`).

There are no blockers. The warnings are about a documented lock guarantee that is stronger than Postgres gives, and
about test helpers that bring back the elapsed-time or hang risk the harness was written to remove. The three items
you flagged are assessed under Info (IN-02, IN-03, IN-04): none needs changing here.

## Warnings

### WR-01: "Held until the outermost transaction ends" is not true when the nested unit rolls back

**File:** `packages/sql/src/SqlStore.ts:81-87` (also `packages/organization/src/OrganizationLiveGate.ts:16-17`)
**Issue:** `atomicallyShared` and the gate module state that the lock is held until the outermost transaction ends,
and that a savepoint release keeps it. That holds only for a nested unit that succeeds. Postgres releases a lock
acquired after a savepoint when the savepoint is rolled back to (the explicit-locking rule: "if a lock is acquired
after establishing a savepoint, the lock is released immediately if the savepoint is rolled back to"; the
lock manager applies it to advisory transaction locks too). So when a `child(...)` unit nested in a caller's
transaction fails (a domain error such as a member limit, or `OrganizationGone` itself) and the caller catches that
error and carries on writing children in the same outer transaction, those later writes are no longer under the
gate. No current caller does this (SCIM `createUser` and group PATCH/PUT propagate the failure), so this is a latent
hole in a documented guarantee, not a live race. `SqlStore.test.ts` pins "held until the outermost transaction
ends" only for the success path.
**Fix:** Say it in the docs ("held until the outermost transaction ends, unless the nested unit holding it is
rolled back; a caller must not continue writing children after catching a failed `child`") and add the failure case
to `SqlStore.test.ts` (outer transaction, nested `atomicallyShared` that fails and is caught, then assert a
concurrent excluder is no longer blocked on Postgres). If a stronger guarantee is wanted, take the gate in the
outer transaction rather than in the savepoint.

### WR-02: `Rendezvous.test.ts` and `SqlStore.test.ts` use sleeps as the synchronisation, against the harness's stated rule

**File:** `packages/test/test/Rendezvous.test.ts:36,50,64` and `packages/sql/test/SqlStore.test.ts` (the "nested shared request ... excluder is already queued" case, about line 345-361)
**Issue:** `Rendezvous.ts` and the race tests state that interleavings are forced by what each session waits on, not
by elapsed time. These helpers' own tests do the opposite: `session(exclusive)` forks the holder and the test then
`Effect.sleep("100 millis")` and assumes the holder owns the lock before starting the waiter. On a loaded CI box the
waiter can win the lock; then `waitForAdvisoryWaiter` waits 10 seconds for a waiter that never appears, or the
"reads ShareLock, not ExclusiveLock" assertion is made about the wrong session. The SqlStore "nested shared request
granted although an excluder is queued" case has the same shape (100 ms holder sleep, 20 ms excluder offset) and
never asserts the excluder was actually queued, so on SQLite (no lock at all) and on a slow Postgres run it passes
without exercising the property it names.
**Fix:** Have `session` resolve a `held` deferred right after the lock statement returns and `await` it for holder
sessions, instead of sleeping. For the queued-excluder case on Postgres, start the excluder, `await
Rendezvous.waitForAdvisoryWaiter("probe:a", { mode: "exclusive" })`, then let the holder make its nested request.

### WR-03: `holdAdvisoryLatch` hangs if the holder fails before it takes the lock

**File:** `packages/test/src/Rendezvous.ts:154-170`
**Issue:** The holder is forked with `Effect.orDie`, then the caller does `yield* Deferred.await(held)`. If the
transaction fails to open or the lock statement fails, the fiber dies, `held` is never completed, and the caller
waits forever. Under `it.effect` the `TestClock` means no effect timeout fires, so the test sits until the Vitest
timeout and reports a timeout rather than the real error.
**Fix:** Race the wait against the holder's failure:
```ts
yield* Effect.raceFirst(Deferred.await(held), Fiber.join(holder));
```
(`Fiber.join` of a holder that is still running only completes on failure, since it is waiting on `released`; if it
finishes cleanly it did so after `held`.) Alternatively `Effect.forkScoped` the holder and fail the helper with the
holder's cause.

## Info

### IN-01: Stale header comment in the Postgres race test

**File:** `packages/organization/test/OrganizationLiveGate.sql.test.ts:6-7`
**Issue:** "Held with `it.effect.fails` until LIVE-03 (flipped across plans 11-02..11-05)". No `.fails` remains in the
file; every case now asserts the gated outcome. The comment misleads the next reader into thinking some cases are
expected failures.
**Fix:** Delete the sentence, or reword to say the cases assert the post-gate outcomes. (`ScimConnectionGate.test.ts:2`
likewise still says "the exposed `OrganizationConnectionLifecycle`" for a store that now calls the gate directly.)

### IN-02: Assessment of the flagged `OrganizationConnections.test.ts` stub gate (keep it, minor duplication)

**File:** `packages/organization/test/OrganizationConnections.test.ts:86-99`, `features/step-definitions/TenancyWorld.ts:298-305`
**Issue:** The stub delegates to `SqlTransaction.withTransaction`, which is a reasonable stand-in: it keeps the
"sealed before the unit's transaction opens" pin observing a real unit boundary, and the real gate's liveness and
`Gone` paths are covered by `OrganizationConnectionLifecycle.test.ts` and `OrganizationLiveGate.test.ts`. The cost
is that this file never exercises `OrganizationGone` mapping. There are now two near-identical pass-through gates
(this one and `TenancyWorld`'s, which is a plain `effect => effect`) that must follow any change to the gate shape.
**Fix:** No change needed for correctness. If a third stub appears, export a `layerPassThrough` next to
`OrganizationLiveGate.layer` and use it in both places.

### IN-03: Assessment of the `Scim` alias rename `ConnectionLifecycle` to `ConnectionLiveGate` (acceptable)

**File:** `packages/scim/src/Scim.ts:643-644`
**Issue:** It is a type-only alias that exists to satisfy TS2883 declaration emit, so a consumer importing it is
unlikely. It is recorded as a migration note in `.changeset/scim-connection-live-gate.md` (minor bump for
`@awthaq/scim` and `@awthaq/organization`). No remaining reference to the old name in the repo.
**Fix:** None. If the packages are past 1.0, bump `@awthaq/scim` to major for the removed export, or keep the old
alias as a deprecated re-export for one release.

### IN-04: Assessment of the four hand-listed exposed-services unions (acceptable, brittle)

**File:** `examples/memory-server/app.ts:186-192`, `examples/sql-server/app.ts:135-141`, `features/step-definitions/OrganizationWorld.ts:94-100`, `features/step-definitions/QadiOrganizationFixture.ts:92-98`
**Issue:** Each list is a subset of `OrganizationSystem.services` (it already omits `ActiveContext`, `Authority`
and `ConnectionLifecycle`), added because the inferred layer requirement now includes `OrganizationLiveGate`. Four
copies mean the next exposed service will again need four edits, and a missed one fails only at type-check in an
example or a step file.
**Fix:** Optional: export one union from the organization package derived from `services`
(`Context.Service.Identifier<(typeof services)[number]>`) and use it in all four.

### IN-05: Small duplications

**File:** `packages/sql/src/SqlStore.ts:66-101`; `packages/scim/src/ScimConnections.ts:49-50` vs `packages/organization/src/OrganizationConnectionLifecycle.ts:100`
**Issue:** `atomicallyShared` repeats the whole body of `atomically` with only the lock function name changed, so a
future change to the unit (for example a lock timeout) has to be made twice. The refusal text "the organization does
not exist" is defined in two packages and has to stay equal for the two surfaces to answer alike.
**Fix:** Extract `const lockedUnit = (fn: "pg_advisory_xact_lock" | "pg_advisory_xact_lock_shared") => ...` in
`SqlStore.ts` and define both exports from it. Leave the SCIM constant as is, or import the lifecycle's text.

---

_Reviewed: 2026-12-02_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_

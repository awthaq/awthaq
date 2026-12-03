---
phase: 11-live-organization-write-gate
reviewed: 2026-12-02T22:00:00Z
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
  warning: 0
  info: 2
  total: 2
  necessity: 0
status: issues_found
---

# Phase 11: Code Review Report

**Reviewed:** 2026-12-02T22:00:00Z
**Depth:** standard
**Files Reviewed:** 34
**Status:** issues_found

## Summary

Iteration 3 (final). Scope of this pass: verify commit e066873d (iteration-2 WR-01, the unconditional "a nested unit keeps its lock until the outermost transaction ends" claim) and sweep the listed files and the docs they cite for any remaining unconditional statement.

WR-01 (iteration 2) is resolved. All four sites now qualify the claim the same way (held to the outermost end when the unit succeeds; a failed nested unit releases the lock it took at its savepoint; the caller must take it again) and agree with the code and with the pinning test:

- `packages/sql/src/SqlStore.ts:51-57` (`atomically` header) and `:84-91` (`atomicallyShared` header, already qualified).
- `spec/decisions/041-domain-store-ports.md` (Order paragraph of decision 10, revision 1.9 in the change history).
- `spec/behaviors/05-persistence-stratum.md:91` (BEH-EA-035, revision 1.15) and `docs/plugin-authoring.md:192`.
- `packages/organization/src/OrganizationLiveGate.ts:16-22` was already qualified and is consistent.
- `packages/sql/test/SqlStore.test.ts:317-343` pins the behaviour (nested failed shared unit does not hold the lock afterwards, a succeeded one does, asserted via `Rendezvous.holdsAdvisoryLock`), and `spec/traceability.md:418` describes the tests accurately ("held to the outermost end and released on failure").

The phase's spec edits to `28-tenancy.md`, `30-scim.md`, `35-organization.md` and ADR-EA-040 do not restate the unconditional claim. The remaining unconditional statements are the test-name and comment wording about the success path (`SqlStore.test.ts:224`, `:295`), which is accurate as written, and one pre-existing comment in a file outside the phase scope (IN-01 below). The earlier conclusions stand: iteration-1 WR-01/02/03 fixed, documentation-only handling of the savepoint release is sufficient (no caller catches a failed gated unit and keeps writing organization children), structural lock-hoist not warranted. Findings F1-F7 and answer changes A1-A5 are recorded and not re-raised.

No critical issues, no warnings.

## Info

### IN-01: `MembershipRecords.lockedForOrganization` comment still states the unconditional lock lifetime

**File:** `packages/organization/src/MembershipRecords.ts:671-674`
**Issue:** The comment says that inside a caller's transaction the lock "is held until that transaction ends". This is the same unconditional wording iteration 2 corrected elsewhere. It is pre-existing, outside the phase's changed-file list, and harmless today: the only caller that nests it (`OrganizationMembers.remove`'s cascade) does not catch a failure and keep writing, so the lost-lock case cannot occur. It is cited by ADR-EA-041 decision 9 / BEH-EA-285 as the owner-invariant lock.
**Fix:** Optional one-clause edit so the documentation set is uniform: "...it is held until that transaction ends when the unit succeeds (a failed nested unit releases it with its savepoint, see `SqlStore.atomically`)."

### IN-02: Residual timing offsets in `SqlStore.test.ts` (carried forward from iteration 1)

**File:** `packages/sql/test/SqlStore.test.ts:120, 192, 197, 240, 274, 283, 304, 308`
**Issue:** The overlap and exclusion cases still use `Effect.sleep("10 millis")` / `("50 millis")` offsets to order a competitor against a holder (for example the 10 ms excluder start at `:308` against a 50 ms holder at `:304`). These are bounded by assertions on the lock's observable effect, not on the sleep alone, and the lock-probe cases that matter (`WR-02` of iteration 1) now use `Rendezvous` signals, so a slow runner is unlikely to flip a verdict falsely green; it can only make an overlap case less discriminating. Still present, not a correctness defect.
**Fix:** Where a case needs "B is waiting while A holds", replace the sleep with `Rendezvous.waitForAdvisoryWaiter(key, ...)` on Postgres (as the organization race tests do) and keep the sleeps only for the SQLite serial-order cases.

---

_Reviewed: 2026-12-02T22:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_

---
phase: 11-live-organization-write-gate
verified: 2026-12-02T21:40:00Z
status: passed
score: 10/10 must-haves verified
covered_files:
  - ".planning/phases/11-live-organization-write-gate/11-01-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-01-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-02-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-02-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-03-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-03-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-04-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-04-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-05-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-05-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-06-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-06-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-07-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-07-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-08-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-08-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-CENSUS.md"
  - ".planning/phases/11-live-organization-write-gate/11-census-check.sh"
  - "packages/organization/src/OrganizationConnectionLifecycle.ts"
  - "packages/organization/src/OrganizationDirectory.ts"
  - "packages/organization/src/OrganizationInvitations.ts"
  - "packages/organization/src/OrganizationLiveGate.ts"
  - "packages/organization/src/OrganizationMembers.ts"
  - "packages/organization/src/OrganizationRecords.ts"
  - "packages/organization/src/OrganizationRoles.ts"
  - "packages/organization/src/OrganizationTeams.ts"
  - "packages/scim/src/Scim.ts"
  - "packages/scim/src/ScimConnections.ts"
  - "packages/sql/src/SqlStore.ts"
  - "packages/test/src/Rendezvous.ts"
covered_digest: "v4:sha256:b37e5486b23f07a19fe7d44339ff3d0d95dc7bb339c5d75c063b98faa2aa5d5b"
behavior_unverified: 0
re_verification:
  previous_status: gaps_found
  previous_score: 9/10
  gaps_closed:
    - "Census cross-check: `11-census-check.sh` printed `missing=3` after the review fixes shifted three lock sites; b3cdb7d8 re-pointed the cites and it prints `sites=33 gated=13 missing=0`"
  gaps_remaining: []
  regressions: []
---

# Phase 11: Live-organization write gate Verification Report

**Phase Goal:** A child row cannot be written into an organization that is gone or suspended, on Postgres, through one gate shared by the connection lifecycle, SCIM and every organization child write.
**Verified:** 2026-12-02T21:10:00Z
**Status:** passed
**Re-verification:** Yes, after gap closure (b3cdb7d8)

The gate is in the code and wired to every site, the census cross-check is green again (`missing=0`) after b3cdb7d8, and Postgres race behavior is confirmed on the post-review tree.

## Goal Achievement

### Observable Truths

| #  | Truth (source) | Status | Evidence |
|----|----------------|--------|----------|
| 1  | SC1: member, team, invitation, role, SCIM connection and connection create writes take a shared advisory lock on a per-organization key, re-check liveness inside it; deletion takes the key exclusively; SQLite keeps the re-check without the lock; no IO or veto hook under the lock | VERIFIED (code) | `OrganizationLiveGate.child` = `withGateShared` then `findById` filtered on present and not suspended, else `OrganizationGone` (`OrganizationLiveGate.ts:70-83`). Records twins: `SqlStore.atomicallyShared(sql, 'organization_live:org:<id>')` and `SqlStore.atomically` for exclusive (`OrganizationRecords.ts:492-494`); `atomicallyShared` runs `pg_advisory_xact_lock_shared` only on pg via `onDialectOrElse`, `Effect.void` elsewhere (`SqlStore.ts:99-110`). Eleven `liveGate.child` sites (members:236, roles:169, invitations:444 and :559, teams:409, :615, :743, lifecycle:308 and :337, ScimConnections:117) and one `liveGate.deletion` (Directory:356). In each gated unit, vetoes sit before `inGate` (members.ts:224-228, roles.ts:164-166, teams create :391-408, applyRoster :725-740); only record writes and `attach` run inside. Behavior on Postgres: truth 9 |
| 2  | SC2 / LIVE-02: SCIM takes the gate directly, no fake domain-claim protocol descriptor | VERIFIED | `ScimConnections.ts` requires `OrganizationLiveGate` and calls `liveGate.child` (:117); grep for `protocol`, `descriptor`, `ConnectionLifecycle` in the file returns nothing. Token and hash are made before `inGate` (:112-116); the early `findActive` refusal precedes any token (:110-111); only `records.createConnection` is inside |
| 3  | Refusal answers per surface unchanged: in-lock refusal equals the early check's answer, no new tag reaches a surface (SC4) | VERIFIED | Gone maps to `OrganizationNotFound` at members, roles, invitation create, teams create/addMember/applyRoster; `protocol.refuse(GONE)` at lifecycle create and update; `invalid(GONE)` at SCIM create. `OrganizationGone` never leaves the surfaces. `check:error-tags` exits 0. Existing pins pass unedited: `vitest run packages/organization packages/scim packages/sql packages/saml` gave 102 files passed, 7 skipped, 1871 passed, 44 skipped |
| 4  | Early check before veto hooks (BEH-EA-287) preserved | VERIFIED | Code order at members.ts:215-236 (early check, veto, gate), roles.ts, teams addMember :595-616, `applyRoster` vetoes before gate. Pins in `OrganizationMembers/Invitations/Roles/Teams` tests pass unedited |
| 5  | Exempt operations (cascade deletes, erasure, connection remove, refresh, reads, update without domains) stay ungated; `remove` and `refresh` unchanged | VERIFIED | Lifecycle `refresh` and `remove` keep `requireActive`/`transaction.withTransaction`; `update` with `domains === undefined` returns `write` before the gate (`OrganizationConnectionLifecycle.ts:325-328`) |
| 6  | LIVE-04: census records each operation gated (G1-G13) or exempt (X1-X24), lock order, findings | VERIFIED (re-verified at b3cdb7d8) | `11-CENSUS.md` has sections 1-10 with G1-G13, X1-X24, lock inventory, lock order `G < C < K_inv < K_mem/K_own < K_role < K_team`, findings F1-F7, LIVE-05. The cross-check script, run again at b3cdb7d8, prints `sites=33 gated=13 missing=0` (exit 0, identical output on two runs). Cites checked by hand: `SqlStore.ts:74` is `pg_advisory_xact_lock(`, `:101` is `pg_advisory_xact_lock_shared(`, `Rendezvous.ts:182` is the trigger's `pg_advisory_xact_lock(`; census lines 66, 67, 98 and the P10 row (126) updated, and b3cdb7d8 changes only those four census lines |
| 7  | LIVE-04: ADR-EA-041 revised with Decision 10, lock order and a per-backend guarantee table (memory sequential only) | VERIFIED | `spec/decisions/041-domain-store-ports.md` at Revision 1.9 (1.8 Decision 10, 1.9 nested-gate wording); Decision 10 at :54, per-backend table at :66 (Postgres, SQLite, memory), Change History updated in the same edit. `pnpm spec:verify:strict`: PASS 32, FAIL 0 |
| 8  | LIVE-05: if BASE-02 did not go red the phase shrinks; recorded | VERIFIED | BASE-02 went red on both cases (`08-GO-NO-GO.md`); census section 10 and 11-08 record "shrink not taken", full scope delivered. Requirement row satisfied by the recorded finding |
| 9  | SC3 / LIVE-03: race tests pass on Postgres for every gated child kind, exact counts, zero `StoreUnavailable`, three consecutive full-parallel runs | VERIFIED | All `.fails` holds flipped (none left). 11-08 records three green full runs at efbb892a. Post-review tree (HEAD a1fa1ee1): orchestrator's full run exit 0 (447 files, 6930 passed, 2 expected fail, BDD 1581 passed, 0 `StoreUnavailable`), and the verifier's own Postgres run of the four race files plus `SqlStore.test.ts` and `Rendezvous.test.ts` passed 6 files, 54 tests |
| 10 | LIVE-04 / 11-06: no veto hook runs while a unit holds the gate on SCIM paths (option A, rename folded into `applyRoster(name)`) | VERIFIED (code), behavior in truth 9 | `Scim.ts:1472-1520`: when the roster changes, `applyRoster` receives `name` and `BeforeUpdateTeam` runs before `liveGate.child` (`OrganizationTeams.ts:735-741`); rename-only path uses `renameGroup` with no gate held. The structural recording tests (`holdsAdvisoryLock` taps) are in `OrganizationLiveGate.sql.test.ts:801-818` and `ScimLiveGate.sql.test.ts:113`, Postgres-only |

**Score:** 10/10 truths verified; behavior-unverified: 0

### Deferred Items

None. No later phase covers the census drift.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `packages/sql/src/SqlStore.ts` `atomicallyShared` | shared twin, pg_advisory_xact_lock_shared | VERIFIED | :99-110, wired from `OrganizationRecords.ts:493` |
| `packages/organization/src/OrganizationRecords.ts` `withGateShared/Exclusive` | both twins, key `organization_live:org:` | VERIFIED | memory no-op (:287-288), SQL (:492-494); key built in one place |
| `packages/organization/src/OrganizationLiveGate.ts` | gate service, `OrganizationGone` | VERIFIED | depends on `OrganizationRecords` only, exported, tenth system module |
| `packages/test/src/Rendezvous.ts` helpers | waiter, holds, latch, trigger | VERIFIED | `holdAdvisoryLatch` (:151) and `withLatchTrigger` (:182) present |
| `11-CENSUS.md` and `11-census-check.sh` | census plus passing cross-check | VERIFIED | script exits 0, `missing=0` at b3cdb7d8 |
| `spec/decisions/041-domain-store-ports.md` | Rev 1.8 Decision 10, table | VERIFIED | now Rev 1.9 |
| `.changeset/*` files from plans | present | not checked individually (changesets not in the must-have verdict) | |

### Key Link Verification

| From | To | Via | Status |
|------|----|-----|--------|
| each organization child write | `OrganizationLiveGate` | `liveGate.child(orgId)(...)` | WIRED (11 sites) |
| `OrganizationDirectory.delete` | gate | `liveGate.deletion(orgId)` | WIRED |
| `ScimConnections.create` | gate | `liveGate.child`, no protocol | WIRED |
| `Scim.applyGroupChanges` | `OrganizationTeams.applyRoster` | rename folded in | WIRED |
| `11-census-check.sh` | `11-CENSUS.md` | every lock site is a cited `file:line` | WIRED |
| ADR-EA-041 Decision 10 | census | cites `11-CENSUS` | WIRED |

### Data-Flow Trace (Level 4)

Not applicable: no rendered dynamic data. The liveness read is a real `orgs.findById` records query, not a static value.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Typecheck | `npx tsc -b tsconfig.json` | exit 0 | PASS |
| Organization, SCIM, SQL, SAML suites (memory and SQLite; Postgres cases skipped) | `npx vitest run packages/organization packages/scim packages/sql packages/saml` | 102 files passed, 7 skipped; 1871 passed, 44 skipped; 0 failed | PASS |
| Lint-style gates | `pnpm circular`, `check:error-tags`, `check:transactions`, `check:contract-tests` | all exit 0 | PASS |
| Spec gate | `pnpm spec:verify:strict` | PASS 32, FAIL 0 | PASS |
| Census cross-check (b3cdb7d8) | `bash 11-census-check.sh` | `sites=33 gated=13 missing=0`, exit 0 (first run at a1fa1ee1 was `missing=3`, exit 1; closed) | PASS |
| Postgres race and lock cases (post-review tree) | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` on the 4 race files, `SqlStore.test.ts`, `Rendezvous.test.ts` | 6 files passed, 54 tests passed | PASS |

### Probe Execution

No declared probe scripts in the plans; step skipped.

### Requirements Coverage

All five IDs appear in PLAN frontmatter (11-01: LIVE-03, 04; 11-02: LIVE-01; 11-03: 01, 03, 04; 11-04: 01, 02, 03; 11-05: 01, 03, 04; 11-06: 01, 04; 11-07: 04, 05; 11-08: 03, 05). `REQUIREMENTS.md` marks all five Complete and maps each to Phase 11. No orphaned requirement.

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| LIVE-01 | 11-02..11-06 | one gate on all child writes, shared lock, in-lock re-check, exclusive deletion, SQLite re-check without lock | SATISFIED | truth 1 |
| LIVE-02 | 11-04 | SCIM gate directly, no fake descriptor | SATISFIED | truth 2 |
| LIVE-03 | 11-01, 03, 04, 05, 08 | BASE-02 and race tests green on Postgres, exact counts, 3 runs, 0 StoreUnavailable | SATISFIED | truth 9 |
| LIVE-04 | 11-01, 03, 05, 06, 07 | census, answers unchanged, ADR revised | SATISFIED | truths 3, 4, 6, 7 |
| LIVE-05 | 11-07, 11-08 | shrink only if BASE-02 stayed green; finding recorded | SATISFIED | truth 8 |

### Anti-Patterns Found

None. No `TBD`/`FIXME`/`XXX` added in `packages/` or `features/` since the phase base (64501330). Final review (`11-REVIEW.md`): 0 critical, 0 warning, 2 info (IN-01 fixed 3e974c39, IN-02 sleep offsets in `SqlStore.test.ts` deferred as test hardening; not a goal gap).

### Human Verification Required

None. CI confirmation stays open (no git remote), as recorded in 11-08.

### Gaps Summary

No open gaps. The one gap from the first pass (census cites stale after the review fixes, `missing=3`) is closed by b3cdb7d8, which edits only `11-CENSUS.md` (4 lines). The 11-08 summary's `missing=0` claim held at efbb892a, was false at a1fa1ee1, and holds again at b3cdb7d8. The gate, its 11 child sites plus deletion, SCIM on the gate directly, option A for SCIM groups, ADR-EA-041 Revision 1.9 and the Postgres race evidence (orchestrator's full post-review run and the verifier's own run of the six lock and race files: 54 passed) are unchanged since the first pass. CI confirmation stays open (no git remote).

---

_Verified: 2026-12-02T21:10:00Z_
_Verifier: Claude (gsd-verifier)_

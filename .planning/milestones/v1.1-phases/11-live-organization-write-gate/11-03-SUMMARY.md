---
phase: 11-live-organization-write-gate
plan: 03
subsystem: organization
tags: [postgres, advisory-locks, live-gate, members, invitations, roles, scim, effect]
status: complete

requires:
  - phase: 11-live-organization-write-gate
    provides: "OrganizationLiveGate.child and OrganizationGone (11-02); the held hook-gap and interleaving cases (11-01)"
provides:
  - "Member add (G1, reached by setRoles ifAbsent add, SAML role mapping and SCIM provisioning) writes through liveGate.child"
  - "Invitation create (G4) writes through liveGate.child; invitation accept (G2) runs its unit through liveGate.child in place of its transaction"
  - "Role create (G5) writes through liveGate.child"
  - "Two green-only Postgres accept interleavings"
affects: [11-04, 11-05, 11-06, 11-07, 11-08]

actuals:
  tokens: 7700
  tasks: 3
  commits: 3
plan_head_before: 60921c7a2bb9383b33ab585126d610fe1c0d3e81
plan_head_after: fbd868f2771c814cd1ef2bb288193b6aaa8542e3

tech-stack:
  added: []
  patterns:
    - "bind the gate then call it (`const inGate = liveGate.child(id)`; `inGate(write).pipe(catchTags({ ... Gone, SqlError }))`): the formatter cannot split the literal `liveGate.child`"
    - "the gate wraps only the record write (G1, G4, G5) or the existing transaction block (G2); vetoes, limits, token minting, events and mail stay outside"

key-files:
  created: []
  modified:
    - packages/organization/src/OrganizationMembers.ts
    - packages/organization/src/OrganizationInvitations.ts
    - packages/organization/src/OrganizationRoles.ts
    - packages/organization/test/OrganizationLiveGate.sql.test.ts
    - packages/scim/test/ScimLiveGate.sql.test.ts

key-decisions:
  - "Each gated site maps OrganizationLiveGate/Gone to its early check's answer: OrganizationNotFound at G1, G4, G5; InvitationNotFound at G2 (BEH-EA-237)"
  - "G1, G4, G5 answer a lock SqlError with StoreFailure.storeUnavailable(<operation>); G2 keeps its SqlError defect (orchestrator resolution 4)"
  - "OrganizationInvitations no longer yields SqlTransaction (accept was its only user); the gate's records twin owns the transaction"

requirements-completed: []
# Plan requirements are [LIVE-01, LIVE-03, LIVE-04]; all three are shared with later plans and are not marked complete here.

duration: 8 min
completed: 2026-12-02
---

# Phase 11 Plan 03: Member, invitation and role writes through the live gate

**Member add, invitation create and accept, and role create now take the shared per-organization gate lock and re-read the organization live inside it, answering a gone or suspended organization with each site's early-check refusal; their hook-gap cases and Postgres interleavings are flipped green with exact zero-child-row counts, and SCIM provisioning rolls back cleanly through the nested member add.**

## Accomplishments

- G1 `OrganizationMembers.add`: only the `members.create` call sits under `liveGate.child(organizationId)`. `setRoles` (`ifAbsent: "add"`) is gated because it calls `add`; `setRoles`'s update path and `remove` are untouched.
- G4 `OrganizationInvitations.create`: only `invitations.create` (after `mintToken`) is gated; the resend path (an update) is unchanged.
- G2 `OrganizationInvitations.accept`: `sqlTransaction.withTransaction(` replaced by `liveGate.child(record.organizationId)(`; the block body, the `layerNoop` undo and the trailing `SqlError` defect are unchanged. `BeforeAcceptInvitation` still runs first.
- G5 `OrganizationRoles.create`: only `orgRoles.create` is gated; `BeforeCreateRole` and the count stay before, the event after. `update`/`remove` exempt.
- Added two green-only Postgres cases (deletion holds / accept holds), each carrying the "Green-only" comment.

## Task Commits

1. Task 1 (tracer), member add through the gate, flips: `3e79da9a`
2. Task 2, invitation create and accept, flips and the two accept cases: `8bf540a3`
3. Task 3, role create, flips: `fbd868f2`

Tracer gate: the Task 1 `<verify>` chain (build, SQLite run of the member/SCIM/SAML files, `tsconfig.test.json`, Postgres run) passed end to end before expansion.

## Results per kind (SQLite = `pnpm exec vitest run`; Postgres = `pnpm test:pg`, `postgres:16`, port 55435, `AWTHAQ_POSTGRES_URL` unset for the runner)

| Kind | Flipped cases | SQLite | Postgres |
|---|---|---|---|
| member | BASE-02 member case, hook-gap twin, deletion-holds, create-holds, SCIM provisioning | twin green (member, SCIM and SAML run: 558 passed, 5 expected fail) | all 5 green; file `31 passed | 13 expected fail` (3 files: LiveGate.sql, ScimLiveGate.sql, OrganizationMembers) |
| invitation | hook-gap twin, deletion-holds, create-holds; new accept deletion-holds, accept accept-holds | twin green | `37 passed | 10 expected fail` (LiveGate.sql + Invitations); both accept cases ran (not skipped) and passed |
| role | hook-gap twin, deletion-holds, create-holds | twin green | six files (LiveGate.sql, ScimLiveGate.sql, Roles, Invitations, Members, Contract): `646 passed | 7 expected fail` |

Held-case counts now (re-measured at HEAD `fbd868f2`): `OrganizationLiveGate.sql.test.ts` non-comment `it.effect.fails(` = 4, `it.live.fails(` = 3 (the team, team-member and roster kinds; team create and team-member create-holds; team-create deletion-holds). Postgres reads `7 expected fail` across the six files, all in that file. SQLite organization-package expected fails: 5 = 3 hook-gap twins (team, team-member, roster) + 2 roster-timing (`OrganizationTeams.test.ts`); the baseline of 8 at the plan start fell by the member, invitation and role twins.

Full quick run at HEAD (`pnpm exec vitest run packages/organization packages/saml packages/scim packages/sql`): 102 files passed, 7 skipped; 1853 passed, 5 expected fail, 38 skipped. `pnpm check:transactions`, `pnpm check:error-tags` (165 internal, 137 wire, none shared) and `pnpm circular` clean. `tsc -b` clean; `tsc -p tsconfig.test.json` clean apart from the existing `features/` warnings. The `StoreContract` SQLite timeout flake did not appear.

## SCIM provisioning rollback evidence

`ScimLiveGate.sql.test.ts` (provisioning parked in `BeforeAddMember` while the organization is deleted) is flipped and passes on Postgres: `{ create: "ScimForbidden", deleted: "ok", users: 0, memberships: 0, links: 0 }`. The in-lock `OrganizationNotFound` from G1 rolls back `SignUp.createWith`'s transaction (research assumption A8 measured): no user, membership or mapping remains, and `Scim.membershipAdded`'s existing mapping to `ScimForbidden` is unchanged.

## Acceptance criteria (re-measured, comment lines excluded)

- Task 1: `liveGate.child` in `OrganizationMembers.ts` = 1; `it.effect.fails(` = 6; `it.live.fails(` = 7; `.fails(` in `ScimLiveGate.sql.test.ts` = 0; no numstat on the member/SAML/SCIM pin files since `e3f5148b`.
- Task 2: `liveGate.child` in `OrganizationInvitations.ts` = 2; `withTransaction` = 0; `it.effect.fails(` = 5; `it.live.fails(` = 5; `Green-only` = 2.
- Task 3: `liveGate.child` in `OrganizationRoles.ts` = 1; `it.effect.fails(` = 4; `it.live.fails(` = 3; the quick run shows the held cases and no other failure.
- No pin edited: `git diff --numstat e3f5148b` over `OrganizationMembers.test.ts`, `OrganizationInvitations.test.ts`, `OrganizationRoles.test.ts`, `packages/saml`, `ScimAtomicity.test.ts`, `ScimConnectionGate.test.ts` prints nothing.

## Deviations from Plan

### Form-only

**1. The gate is bound before it is called (`const inGate = liveGate.child(organizationId)`)** at G1, G4, G2 and G5, because the formatter otherwise splits `liveGate\n.child(` and the literal-grep acceptance criteria read 0 (same form as 11-02's `inGate`). Same behaviour.

**2. Task 3 SQLite expected-fail count.** The acceptance note "4 + 3 expected failures in that file plus the roster timing pair" is a Postgres-run figure: on SQLite the two original BASE-02 cases and the nine interleavings are `skipIf`, so the SQLite run reads 5 (3 hook-gap twins + 2 roster timing). Both numbers hold at their backends.

**3. `OrganizationInvitations` no longer yields `SqlTransaction`** (plan allowed this: accept was its only use). The layer's requirement set narrows; nothing needed adapting.

No behaviour deviation, no auto-fix, no auth gate, no checkpoint.

**Total deviations:** 0 behavioural, 3 form-only. **Impact:** none.

## Known Stubs

None. The remaining `.fails` cases (team create, team-member add, roster apply, roster timing) are intentional held tests that flip in 11-05.

## Threat Flags

None beyond the plan's register: T-11-07 (orphans) mitigated by G1, G2, G4, G5 through the gate with zero child rows on Postgres; T-11-08 by mapping to each site's early-check answer with the pins unedited; T-11-09 by the gate wrapping only the record write or the existing transaction block.

## Issues Encountered

None. The two accept cases were written green-only as planned and not mutation-checked against an ungated accept (the plan records that a red-first run cannot settle).

## Next Phase Readiness

Ready for 11-04 (lifecycle create/update and SCIM connection create). Remaining held after this plan: team create, team-member add and roster apply (hook gap on SQLite and Postgres, and their Postgres interleavings), plus the roster-veto timing pair; all flip in 11-05.

## Self-Check: PASSED

Commits `3e79da9a`, `8bf540a3`, `fbd868f2` are ancestors of HEAD; the three modified `src` files and both test files exist; `git rev-list --count 60921c7a..HEAD` = 3 matches `commits: 3`.

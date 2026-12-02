---
phase: 11-live-organization-write-gate
plan: 05
subsystem: organization
tags: [postgres, advisory-locks, live-gate, teams, roster, hooks, effect]
status: complete

requires:
  - phase: 11-live-organization-write-gate
    provides: "OrganizationLiveGate.child (11-02); held team cases, roster-timing cases and Rendezvous.holdsAdvisoryLock (11-01); the gated-site mapping of OrganizationGone and SqlError (11-03)"
provides:
  - "TeamRecords.createTeam takes an optional id (memory and SQL), with a contract case"
  - "Team create (G6) generates the team id after BeforeCreateTeam, runs every initial-roster BeforeAddTeamMember veto with it before the unit, then writes under liveGate.child"
  - "Team-member add (G7) and roster apply (G8) write through liveGate.child"
  - "Postgres structural test: no organization veto hook runs while its unit holds the gate"
  - "BeforeAddTeamMember timing documented; changeset with a Migration paragraph"
affects: [11-06, 11-07, 11-08]

actuals:
  tokens: 6100
  tasks: 3
  commits: 4
plan_head_before: e6fc844698ec1fab2a7d02cb73f5f9379b802cdc
plan_head_after: 8ec959232c2993fee6a16d36590552adb8995f7a

tech-stack:
  added: []
  patterns:
    - "ids the vetoes must see are generated before the unit and passed to the records (`createTeam({ id })`), so a veto runs with the final id and before the gate is taken"
    - "a probe tap reads Rendezvous.holdsAdvisoryLock inside the veto hook; a tap that runs under the gate records true"

key-files:
  created:
    - .changeset/team-roster-veto-before-create.md
  modified:
    - packages/organization/src/TeamRecords.ts
    - packages/organization/test/contract/TeamRecords.ts
    - packages/organization/src/OrganizationTeams.ts
    - packages/organization/src/OrganizationHooks.ts
    - packages/organization/test/OrganizationTeams.test.ts
    - packages/organization/test/OrganizationLiveGate.sql.test.ts

key-decisions:
  - "Team create's roster vetoes run before the gated unit with the team's final id (CONTEXT [Team-create roster veto]); the payload is unchanged, only the timing moves"
  - "Team-member add answers a lock SqlError with StoreFailure.storeUnavailable(OrganizationTeams.addMember); team create and roster apply keep their SqlError defect"
  - "Roster apply always runs under the gate, an empty roster included (orchestrator resolution 3)"

requirements-completed: []
# Plan requirements are [LIVE-01, LIVE-03, LIVE-04]; all three are shared with later plans (11-06, 11-07, 11-08) and are not marked complete here.

duration: 15 min
completed: 2026-12-02
---

# Phase 11 Plan 05: Team create, team-member add and roster apply through the live gate

**Team create now runs its initial-roster `BeforeAddTeamMember` vetoes with the final team id before anything is written and before the gate is taken, then writes under `liveGate.child`; team-member add and roster apply write through the same gate; every held case in `OrganizationLiveGate.sql.test.ts` is flipped, and a Postgres test proves no organization veto hook runs while its unit holds the gate.**

## Accomplishments

- **Records** (`1f2edfd6`): `TeamRecordsShape.createTeam` input gains `id?`; memory and SQL use it when present (`input.id ?? (yield* random.uuidV7())`) and generate it as before otherwise. Contract case "a team created with a given id is stored under it" runs on memory and SQL (`Contract.test.ts`: 574 passed).
- **Team create G6** (`54e8a2eb`): `OrganizationTeams.create` yields `SecureRandom` and `OrganizationLiveGate`; after `BeforeCreateTeam` it generates `teamId`, runs each initial user's `BeforeAddTeamMember` (same payload, same order), then `liveGate.child(organizationId)` replaces `sqlTransaction.withTransaction` around `createTeam({ id: teamId, ... })`, the roster adds, the re-read and `attach`. The `onError` compensation is kept. `OrganizationLiveGate/Gone` answers `OrganizationNotFound`; `SqlError` stays a defect. Flipped: the BASE-02 team case, the team hook-gap twin, both team interleavings and both roster-timing cases (`OrganizationTeams.test.ts`, memory and SQL).
- **Team-member add G7, roster apply G8** (`4a9761e8`): `addMember` wraps only `teams.addTeamMember` in the gate (veto, membership read, events and `afterAddTeamMember` stay outside); `applyRoster` replaces its transaction with the gate. Flipped: the team-member and roster hook-gap twins and the team-member create-holds case. Added a green-only team-member deletion-holds case (comment: before the gate this add blocks on the deleted team's row lock and no gate waiter appears).
- **No veto under the gate** (`8ec95923`): one Postgres `it.live` case, `no veto hook runs while its unit holds the gate`, taps all eight veto hooks (`BeforeAddMember`, `BeforeCreateInvitation`, `BeforeAcceptInvitation`, `BeforeCreateRole`, `BeforeCreateTeam`, `BeforeUpdateTeam`, `BeforeAddTeamMember`, `BeforeRemoveTeamMember`), drives member add, invitation create and accept, role create, team create with two initial members, team-member add, roster apply (one add, one remove) and team rename once, and asserts `{ held: [], missing: [] }`. `BeforeAddTeamMember`'s JSDoc states its team-create timing; the changeset (`@awthaq/organization` minor) carries the `Migration:` paragraph.

## Guard mutation (measured)

With team create's roster veto loop moved back inside the gated unit (temporary edit, reverted from a saved copy before the commit), the structural case failed on Postgres: `held: [ 'BeforeAddTeamMember', 'BeforeAddTeamMember' ]` (the two initial members) against the expected `[]`. Restored, it passes (23 passed in the file).

## Results

| Run | Result |
|---|---|
| Task 1 SQLite (`OrganizationTeams`, `OrganizationLiveGate.sql`, `Contract`, `packages/scim`) | 17 files passed, 2 skipped; 804 passed, 2 expected fail (the team-member and roster twins, flipped in Task 2) |
| Task 1 Postgres (`OrganizationTeams`, `OrganizationLiveGate.sql`, `Contract`) | 633 passed, 3 expected fail (team-member twin, roster twin, team-member create-holds) |
| Task 2 SQLite (`pnpm exec vitest run packages/organization packages/saml packages/scim packages/sql`) | 102 files passed, 7 skipped; 1866 passed, 0 expected fail, 42 skipped |
| Task 2 Postgres (`OrganizationLiveGate.sql`, `OrganizationTeams`, `ScimAtomicity`) | 76 passed, 0 expected fail; the new deletion-holds case ran and passed |
| Task 3 Postgres (`OrganizationLiveGate.sql`) | 23 passed (22 + the structural case); SQLite 6 passed, 17 skipped (Postgres-only describes) |
| Full unit suite at HEAD `8ec95923` (`pnpm test`) | 437 files passed, 10 skipped; 6853 passed, 2 expected fail, 50 skipped |
| `pnpm check:transactions`, `pnpm check:error-tags` (165 internal, 137 wire, none shared), `tsc -b`, `tsc -p tsconfig.test.json` | clean (test config shows only the existing `features/` warnings) |

The two remaining full-suite expected fails are not in this plan: `packages/test/test/PluginMigrations.test.ts` and `packages/web/test/Session.test.ts`. The plan-start figure of 7 (3 team twins, 2 roster-timing, 2 others) is now 2: the five team-side cases flipped here. The `StoreContract` SQLite timeout flake did not appear.

## Acceptance criteria (re-measured at HEAD, comment lines excluded)

- Task 1: `it.effect.fails(` in `OrganizationTeams.test.ts` = 0; `random.uuidV7()` in `OrganizationTeams.ts` = 1; `liveGate.child` there = 1 at that commit; `it.effect.fails(` in `OrganizationLiveGate.sql.test.ts` = 2 and `it.live.fails(` = 1 at that commit (team-member and roster twins; team-member create-holds), as expected. `git diff -U0 e3f5148b -- OrganizationTeams.test.ts` hunk headers: `@@ -273,0 +274,22 @@` (the `rosterVetoSees` helper), `@@ -360,0 +383,13 @@` and `@@ -890,0 +926,22 @@` (the two timing cases), all 11-01 additions; this plan's own diff there is only the `.fails` flip and the deleted "Held until" comment lines on those two cases, expected objects unchanged.
- Task 2: `liveGate.child` = 3; `withTransaction` = 1 (team remove, exempt); `it.(effect|live).fails(` in `OrganizationLiveGate.sql.test.ts` = 0.
- Task 3: `holdsAdvisoryLock` in the test file = 2 (>= 1); `no veto hook runs while its unit holds the gate` = 1; `before anything is written` in `OrganizationHooks.ts` = 1; the changeset exists with `"@awthaq/organization": minor` and a `Migration:` paragraph.

## Empty-roster edge (for 11-CENSUS.md, plan 11-07)

A roster apply with nothing to add or remove used to be a no-op success after its early check (`requireActive`, `requireTeam`): the transaction body ran empty. It now always takes the gate (orchestrator resolution 3), so it refuses with `OrganizationNotFound` when the organization went away (deleted or suspended) after that early check. Nothing else changes for it: no write, no event, no hook, `{ added: [], removed: [] }` when the organization is live. No existing test pinned the empty no-op against a vanished organization; all roster and SCIM atomicity pins pass unedited.

## Deviations from Plan

### Form-only

**1. The gate is bound before it is called (`const inGate = liveGate.child(organizationId)`)** at G6, G7 and G8, as 11-03 did, so the literal `liveGate.child` grep counts one per site (the formatter splits `liveGate\n.child(`). Same behaviour.

**2. The team-member deletion-holds case reuses the shared `deletionHoldsGate` helper**, so its asserted object uses the helper's key `create` where the plan text names `add`: `{ delete: "ok", create: "OrganizationNotFound", childRows: 0, orgRows: 0 }`. Same outcome class and counts; the key is the label the helper gives every kind's write.

**3. The structural case's `held` assertion also fails when a hook name was never recorded** (`missing: []`), and it reuses `world(team + role config, taps)` for the arrangement rather than a bespoke layer. As the plan requires ("each of the eight hook names recorded at least once").

No behavioural deviation, no auto-fix, no auth gate, no checkpoint. **Total deviations:** 0 behavioural, 3 form-only. **Impact:** none.

## Known Stubs

None.

## Threat Flags

None beyond the plan's register: T-11-13 (orphaned team rows) mitigated by G6, G7, G8 through the gate with zero child rows on Postgres for the hook-gap and interleaving cases; T-11-14 (hook under the gate) mitigated by the moved roster veto and the structural Postgres test, mutation-checked; T-11-15 (changed hook timing) mitigated by the JSDoc, the changeset's `Migration:` paragraph and the unchanged payload.

## Issues Encountered

None. SCIM's group PATCH still runs `BeforeUpdateTeam` inside SCIM's outer unit after roster apply takes the gate (RESEARCH Pitfall 5, as the plan flagged); the structural test drives the organization surface only. Plan 11-06 owns that order.

## Next Phase Readiness

Ready for 11-06 (SCIM group change order). No held case remains in `OrganizationLiveGate.sql.test.ts` (non-comment `it.effect.fails(` and `it.live.fails(` = 0 each).

## Self-Check: PASSED

Commits `1f2edfd6`, `54e8a2eb`, `4a9761e8`, `8ec95923` are ancestors of HEAD; `.changeset/team-roster-veto-before-create.md` and the six modified files exist; `git rev-list --count e6fc8446..HEAD` = 4 matches `commits: 4`.

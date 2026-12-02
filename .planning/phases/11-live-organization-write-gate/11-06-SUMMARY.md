---
phase: 11-live-organization-write-gate
plan: 06
subsystem: scim
tags: [scim, postgres, advisory-locks, live-gate, teams, roster, hooks, effect]
status: complete

requires:
  - phase: 11-live-organization-write-gate
    provides: "team writes through liveGate.child and the roster vetoes before the gate (11-05); the gated-site mapping of OrganizationGone and SqlError (11-03); Rendezvous.holdsAdvisoryLock (11-01)"
provides:
  - "Postgres structural test: no veto hook runs while a SCIM unit holds the organization gate (user provisioning, group create, group PATCH, group PUT)"
  - "OrganizationTeams.applyRoster input gains optional name: the rename veto runs before the gate and the roster and name are written in one gated unit"
  - "SCIM applyGroupChanges passes the displayName to applyRoster when the roster changes, so BeforeUpdateTeam never runs under the gate"
  - ".changeset/scim-group-change-order.md (@awthaq/scim patch, @awthaq/organization minor)"
affects: [11-07, 11-08]

actuals:
  tokens: 21000
  tasks: 3
  commits: 3
plan_head_before: 3c103c1d17a640ad1de4965c6bb384a4cfef872f
plan_head_after: 57f215845492ba897e1f4e844b4671f9b1c2c0c3

tech-stack:
  added: []
  patterns:
    - "a veto that must see state the unit changes runs before the gate inside the same interface call (applyRoster takes the rename) instead of a nested unit exception"

key-files:
  created:
    - .changeset/scim-group-change-order.md
  modified:
    - packages/scim/test/ScimLiveGate.sql.test.ts
    - packages/scim/src/Scim.ts
    - packages/organization/src/OrganizationTeams.ts
    - packages/organization/test/OrganizationTeams.test.ts

key-decisions:
  - "Human decision at the Task 2 checkpoint: option-a, fold the rename into roster apply (the plan's recommended option)"
  - "applyRoster re-reads nothing itself: SCIM re-reads the team after a roster+rename apply to build the response"

requirements-completed: [LIVE-01]
# LIVE-04 stays open: it is shared with 11-07 (census, ADR-EA-041 1.8 and the spec revisions).

duration: 25 min
completed: 2026-12-02
---

# Phase 11 Plan 06: SCIM group changes run no veto hook under the gate

**SCIM group PATCH and PUT now run `BeforeUpdateTeam` before the organization gate: when a change alters both the roster and the displayName, the rename rides in `OrganizationTeams.applyRoster` (new optional `name`), so the roster vetoes and then the rename veto run first and the roster and the name are written in one gated unit. A Postgres test proves no veto hook runs under the gate on any SCIM path.**

## Task 1: the held test and its red evidence (`010cb32e`)

One Postgres `it.live.fails` case, `no veto hook runs while a SCIM unit holds the organization gate`, taps `BeforeAddMember`, `BeforeCreateTeam`, `BeforeAddTeamMember`, `BeforeRemoveTeamMember` and `BeforeUpdateTeam` with `Rendezvous.holdsAdvisoryLock(organization_live:org:<id>)`, drives user provisioning (two users), group create with one member, group PATCH (member add, member remove, displayName replace) and group PUT (different members and name).

Red evidence (`.fails` removed, Postgres): `actual: { held: ['BeforeUpdateTeam', 'BeforeUpdateTeam'], missing: [] }` against expected `{ held: [], missing: [] }`, once for the PATCH and once for the PUT. `BeforeUpdateTeam` is the only hook recorded with the gate held; `BeforeAddMember`, `BeforeCreateTeam`, `BeforeAddTeamMember` and `BeforeRemoveTeamMember` were recorded outside it. `SignUp.createWith` runs `BeforeSignUp` outside its transaction with no organization id in reach (noted in the test comment), confirming the flagged assumption.

## Task 2: the decision (blocking-human checkpoint)

The user chose **option-a: fold the rename into roster apply**. Recorded exactly as the plan states it:

- Veto order is unchanged: the roster vetoes (add, remove), then the rename veto.
- The roster and the rename are written in one gated unit.
- On memory a rename veto now leaves nothing written (before, the roster change written ahead of it stayed).
- Answers differ only when a write-time roster refusal (a concurrent member-limit race) and a rename veto would both refuse: the rename veto now answers.
- `OrganizationTeams.applyRoster` input gains optional `name` (an exposed interface addition, `@awthaq/organization` minor, with its own note in the changeset).
- BEH-EA-348's memory note is rewritten (wording below, for plan 11-07 which owns the spec edits; `spec/` is not edited here).

### BEH-EA-348 memory-note wording for 11-07

Replace the note at `spec/behaviors/30-scim.md:227` ("On the in-memory backend ... a rename veto after a roster change leaves the earlier write; ...") with:

> On the in-memory backend (`SqlTransaction.layerNoop`, development and tests only, DRS-006) a refusal that can only be decided by a write after another write (a write-time roster refusal after an earlier roster write) leaves the earlier write; every refusal decided before the first write leaves nothing, a rename veto included: a group change that alters the roster and the name runs the roster vetoes and then the rename veto before the first write, and writes both in one unit. RFC 7644 §3.5.2 treats a patch request as atomic whatever the number of operations (wording not re-checked against the RFC text in plan 32 ticket 05).

## Task 3: the reorder (`0f5d3808`, `57f21584`)

- **Commit 1, organization (`0f5d3808`)**: `applyRoster` input gains `readonly name?: string`. When it differs from the team's name, `BeforeUpdateTeam` runs after the add and remove vetoes and before the gate (same payload as `rename`); the name is written with `teams.updateTeam` inside the gated unit after the removes and adds (same `TeamRecordNotFound` catch as `rename`); after the unit the `OrganizationTeamUpdatedEvent` and `AfterUpdateTeam` follow the roster's events. Without `name` nothing changes. Tests `OrganizationTeams.test.ts`, "applyRoster with name", on memory and SQLite (and Postgres under `test:pg`): both written and the rename observed once; a `BeforeUpdateTeam` veto leaves roster and name unchanged with the veto order `add, remove, update`.
- **Commit 2, SCIM (`57f21584`)**: `applyGroupChanges` passes the displayName as `name` to the SCIM `applyRoster` wrapper when the roster changes and re-reads the team for the response; with no roster change it keeps `renameGroup` (no gate is held then). The held case is flipped to `it.live` with its comment removed. The changeset states the order and the caller-visible difference.

## Verification

- `npx tsc -b tsconfig.json`, `npx tsc -p tsconfig.test.json --noEmit`: clean (existing schemaClassObjectLiteral warnings in `features/` only).
- `vitest run packages/organization packages/saml packages/scim packages/sql`: 102 files passed, 7 skipped; 1870 tests passed.
- Full unit suite: 437 files passed, 10 skipped; 6857 tests passed, 2 expected fails (the two outside this phase: `packages/test/test/PluginMigrations.test.ts`, `packages/web/test/Session.test.ts`). No StoreContract timeout appeared.
- Postgres (`env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg`): `ScimLiveGate.sql`, `ScimAtomicity`, `OrganizationTeams`, `OrganizationLiveGate.sql` 83 passed; all of `packages/scim` 191 passed (includes `ScimConnectionGate.sql`).
- `git diff --numstat e3f5148b -- packages/scim/test/ScimAtomicity.test.ts` prints nothing: A1-A8 and every other pin are unedited and green under option-a, as the plan claimed.
- `grep -vE '^\s*(//|\*|/\*)' ScimLiveGate.sql.test.ts | grep -c "\.fails("` is 0.

## Deviations from Plan

None - plan executed exactly as written.

## Known Stubs

None.

## Threat Flags

None. T-11-16 mitigated (the Postgres test shows no SCIM veto holds the gate); T-11-17 mitigated (human decision, changeset states the difference, pins unedited, BEH-EA-348 wording handed to 11-07).

## Self-Check: PASSED

- FOUND: `.changeset/scim-group-change-order.md`, `packages/scim/src/Scim.ts`, `packages/organization/src/OrganizationTeams.ts`, `packages/organization/test/OrganizationTeams.test.ts`, `packages/scim/test/ScimLiveGate.sql.test.ts`
- FOUND commits: `010cb32e`, `0f5d3808`, `57f21584`

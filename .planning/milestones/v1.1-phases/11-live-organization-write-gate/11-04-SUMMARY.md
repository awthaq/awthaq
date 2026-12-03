---
phase: 11-live-organization-write-gate
plan: 04
subsystem: organization
tags: [postgres, advisory-locks, live-gate, connections, scim, effect]
status: complete

requires:
  - phase: 11-live-organization-write-gate
    provides: "OrganizationLiveGate.child and OrganizationGone (11-02); Rendezvous advisory helpers (11-01); the gated-site pattern (11-03)"
provides:
  - "Connection create (G9) and domain-claiming update (G10) run claim plus write through liveGate.child, before the claim lock"
  - "SCIM connection create (G11) takes the gate directly; scimProtocol and SCIM's lifecycle use are gone (LIVE-02)"
  - "Pass-through gate in the two fixtures that stub the directory"
  - "Green-only Postgres cases: lifecycle create-holds, deletion-holding update, SCIM create-holds"
affects: [11-05, 11-06, 11-07, 11-08]

actuals:
  tokens: 25000
  tasks: 2
  commits: 3
plan_head_before: 2b36059327c1359cd1499a0b5d0fa8a7290b2844
plan_head_after: edba4eb5008dce938f05ce2799f44d2861d05697

tech-stack:
  added: []
  patterns:
    - "split the lifecycle's `unit` into `compensated` (body plus its compensation) and a caller-chosen transaction: the gate for create and update, `SqlTransaction.withTransaction` for remove"
    - "bind the gate then call it (`const inGate = liveGate.child(id)`), `catchTag` for Gone and SqlError (generic E makes `catchTags` fail to type)"

key-files:
  created:
    - .changeset/scim-connection-live-gate.md
  modified:
    - packages/organization/src/OrganizationConnectionLifecycle.ts
    - packages/organization/test/OrganizationConnectionLifecycle.test.ts
    - packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts
    - packages/organization/test/OrganizationConnections.test.ts
    - features/step-definitions/TenancyWorld.ts
    - packages/scim/src/ScimConnections.ts
    - packages/scim/src/Scim.ts
    - packages/scim/test/ScimConnectionGate.sql.test.ts

key-decisions:
  - "Gone maps to protocol.refuse(GONE) for create and update; the lock SqlError maps to StoreFailure.storeUnavailable(<label>) as before"
  - "update with domains undefined, refresh and remove stay ungated (BEH-EA-237: a suspended organization's connection can still be removed)"
  - "SCIM keeps one file-local GONE reason text for both its early refusal and the gate's Gone"

requirements-completed: [LIVE-02]
# LIVE-01 and LIVE-03 are shared with 11-05 and 11-06 and are not marked complete here.

duration: 10 min
completed: 2026-12-02
---

# Phase 11 Plan 04: Connection create/update and SCIM connection create through the live gate

**The connection lifecycle's create and domain-claiming update run their claim-and-write unit under `OrganizationLiveGate.child` (gate before the claim lock, the in-lock re-read replaced by the gate's own), and SCIM connection create stops borrowing the lifecycle: it refuses before a token exists, prepares the token and hash outside the lock, and runs only the insert under the gate.**

## Accomplishments

- G9/G10 `OrganizationConnectionLifecycle`: `unit` is split into `compensated` (body with the existing compensation, unchanged) and the transaction the caller picks. `create` and `update` (domains defined) wrap it in `liveGate.child(organizationId)` with `OrganizationLiveGate/Gone` mapped to `protocol.refuse(GONE)` and `SqlError` to `storeUnavailable(label)`; `remove` keeps `transaction.withTransaction`; `refresh` and `update` with `domains: undefined` are untouched. The post-claim liveness re-read in `create` is deleted; both early checks stay (3 `requireActive(protocol, organizationId)` calls remain: create, update, refresh). Header and shape comments updated; the layer now documents `OrganizationLiveGate` among its requirements.
- G11 `ScimConnections.layerStore`: yields `OrganizationDirectory` and `OrganizationLiveGate`; `create` runs `findActive` (refusal `InvalidScimConnection`), then id, token and `SecretHash.digest`, then only `records.createConnection` under `liveGate.child`. The fake `scimProtocol` descriptor and every lifecycle reference are gone from `ScimConnections.ts`.
- `.changeset/scim-connection-live-gate.md`: `@awthaq/scim` minor, `@awthaq/organization` minor, with the migration paragraph.

## Task Commits

1. Task 1, tests first (red evidence below): `2014487d`
2. Task 1, gate (lifecycle create/update, fixtures, two flips, re-pointed pin, two green-only Postgres cases): `7e17e14d`
3. Task 2, SCIM through the gate, re-pointed pin, create-holding case, changeset: `edba4eb5`

Tracer gate: Task 1's `<verify>` chain (build, quick run, BDD, `tsconfig.test.json`, Postgres run) passed before Task 2.

## Red-first evidence (update cases)

Commit `2014487d` holds the three new `prepare`-time cases: create with the organization deleted in `prepare` (green: the old in-lock re-read refuses it, `{ refusal: Refused(GONE), canClaim: true, wrote: false }`), and update with it deleted and suspended in `prepare` (each `it.effect.fails`). Run with `.fails` removed in a scratch copy (deleted afterwards), the four update cases (two on memory, two on SQLite) failed with `Unknown Error: undefined`: `Effect.flip` of a successful update, that is, the update was not refused, claimed `new.example` and ran the write. Hence red for the right reason. They flipped in `7e17e14d` with unchanged expected objects.

## Results (SQLite = `pnpm exec vitest run`; Postgres = `pnpm test:pg`, `postgres:16`, port 55435, `AWTHAQ_POSTGRES_URL` unset for the runner)

| Run | Result |
|---|---|
| Task 1 quick run: `OrganizationConnectionLifecycle`, `OrganizationConnections`, `ConnectionLifecyclePins`, `packages/saml` | 29 files, 435 passed, 1 skipped |
| `pnpm test:bdd` (tenancy scenarios included) | 40 files, 1581 passed, 44 skipped |
| Postgres: `OrganizationConnectionLifecycle.sql.test.ts` | 5 passed (3 existing, 2 new), none skipped |
| Postgres: Task 1 chain (+ `OrganizationConnectionLifecycle.test.ts`, `SamlLifecyclePins.test.ts`) | 3 files, 69 passed, 1 skipped |
| Postgres: Task 2 chain (`ScimConnectionGate.sql`, `ScimConnectionGate`, lifecycle sql, `OrganizationLiveGate.sql`) | 4 files, 27 passed, 7 expected fail (the team, team-member and roster held cases that flip in 11-05) |
| Final quick run `packages/organization packages/saml packages/scim packages/sql` | 102 files passed, 7 skipped; 1859 passed, 5 expected fail, 41 skipped (was 1853 before this plan: +6 = 3 lifecycle cases twice; the 5 expected fails are the same 3 hook-gap twins and 2 roster-timing cases) |
| `tsc -b`, `tsc -p tsconfig.test.json` (outside the existing `features/` warnings), `pnpm circular`, `pnpm check:transactions`, `pnpm check:error-tags` | clean |

The `StoreContract` SQLite timeout flake did not appear.

## Re-pointed pins (Pin change (harness only))

Both commit messages carry the paragraph. Only the waiter line (and the comment above it) changed:

- `OrganizationConnectionLifecycle.sql.test.ts`, deletion-versus-create: `organization_domain_claim:org:<id>` to `organization_live:org:<id>`, mode `shared`. Assertion object `{ delete: "ok", create: "InvalidConnection", connectionRows: 0, claimRows: 0, ownerRows: 0 }` byte-identical (`git diff` removed lines: three comment lines and the waiter line only).
- `ScimConnectionGate.sql.test.ts`: same key move, mode `shared`; `{ delete: "ok", create: "InvalidScimConnection", connectionRows: 0 }` unchanged. Both passed on Postgres without a waiter timeout. The existing "update racing a remove" and "opposite-order claims" pins pass unedited.

## Update-versus-deletion answer change (race window only)

An update that races an organization deletion used to wait on the claim lock the deleter held, then run the write and answer the write's not-found (`ConnectionRecordNotFound`). It now waits at the gate (shared), re-reads the organization after the deletion commits and answers the protocol's refusal (`InvalidConnection` for OIDC), with zero claim and owner rows. Only this race window changes; an update of a live organization, and the unraced gone/suspended case (early check), are unchanged. Pinned by the new case `a domain-claiming update racing a held deletion is refused and leaves no claim or owner row`.

## Baselines re-measured at HEAD `edba4eb5` (plan baselines were `@e3f5148b`)

- `liveGate.child` non-comment in the lifecycle = 2 (was 0); `requireActive(protocol, organizationId)` = 3 (was 4); `organization_domain_claim:org:` in the lifecycle sql test = 0 (was 1); `organization_live:org:` there = 3 (was 0); non-comment `.fails(` in `OrganizationConnectionLifecycle.test.ts` = 0 (the commit-1 tree has 2).
- `scimProtocol|OrganizationConnectionLifecycle` in `ScimConnections.ts` = 0 (was 5); `OrganizationLiveGate` there = 4; `organization_domain_claim:org:` in `ScimConnectionGate.sql.test.ts` = 0 (was 1); `git diff --numstat` of `ScimConnectionGate.test.ts` against both `e3f5148b` and `2b360593` prints nothing; in `ScimConnections.ts` `SecretHash.digest` (line 116) precedes `liveGate.child` (line 117).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `OrganizationConnections.test.ts` pass-through gate runs the write in `SqlTransaction.withTransaction`**
- **Found during:** Task 1, first quick run
- **Issue:** the plan's plain pass-through (`child: () => (effect) => effect`) broke the pin "the client secret is sealed before the unit's transaction opens": it spies on `SqlTransaction.withTransaction` as the unit boundary and expected `["seal","transaction"]`, got `["seal"]`.
- **Fix:** in that fixture only, the stub gate is `Layer.effect` over `SqlTransaction`, with `child` and `deletion` delegating to `transaction.withTransaction(effect)`, placed before the `transaction` layer in `connectionsLive`. The pin is unedited and keeps its meaning (the real gate is the unit's transaction). The `TenancyWorld.ts` stub is the plain pass-through the plan describes (its stack already used `layerNoop`).
- **Files modified:** `packages/organization/test/OrganizationConnections.test.ts`
- **Commit:** `7e17e14d`

**2. [Rule 3 - Blocking] `Scim.ts` type alias `ConnectionLifecycle` renamed `ConnectionLiveGate`**
- **Found during:** Task 2, `tsc -b` (TS2883: the inferred `Scim.layer` type could not name `OrganizationLiveGate`)
- **Fix:** the exported alias that exists only to put the lifecycle namespace in scope now names the gate (`type OrganizationLiveGate` import replaces `type OrganizationConnectionLifecycle`). `Scim.ts` was not in `files_modified`; the changeset's migration paragraph names the rename.
- **Files modified:** `packages/scim/src/Scim.ts`
- **Commit:** `edba4eb5`

### Form-only

**3.** The write flag in the new tests is a `let wrote` (the file's existing convention) rather than a `Ref`. **4.** `unit` is split into `compensated` plus a per-caller transaction (the plan allowed "or split it"), and Gone and SqlError are mapped with two `catchTag` calls instead of `catchTags`, which does not type over the generic error channel. **5.** The "refusal comes before any token" and "token outside the lock" properties are carried by the unedited `ScimConnectionGate.test.ts` pins and by the source order checked above; no separate token spy case was added.

**Total deviations:** 2 auto-fixed (blocking), 3 form-only. **Impact:** none on behaviour.

## Known Stubs

None. The `PassThroughGate` fixtures are test doubles for a stubbed directory (RESEARCH Pitfall 6), not production stubs.

## Threat Flags

None beyond the plan's register: T-11-10 (update racing deletion) by the gated update plus the deletion-holding case (zero claim rows on Postgres); T-11-11 (token for a gone organization) by the early refusal before token generation, token and hash prepared outside the lock, only the insert under the gate, unknown and suspended refused alike with the pins unedited; T-11-12 (lock order) by the gate-first order and the create-holding cases in both orders settling without timeout.

## Issues Encountered

None. LIVE-04's adjacency record (an update naming exactly the domains it holds is gated; only `domains: undefined` is exempt) is for `11-CENSUS.md` in 11-07 (verification: backstop); the code boundary is `domains === undefined` returning `write` before the gate.

## Next Phase Readiness

Ready for 11-05 (team and roster writes). Remaining held after this plan: team create, team-member add, roster apply and the roster-timing pair; all flip in 11-05. SCIM group change order is 11-06.

## Self-Check: PASSED

Created and modified files exist (`.changeset/scim-connection-live-gate.md` and the eight modified files); commits `2014487d`, `7e17e14d`, `edba4eb5` are ancestors of HEAD; `git rev-list --count 2b360593..HEAD` = 3 matches `commits: 3`; all acceptance criteria re-run above.

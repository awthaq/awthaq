# Phase 11: Live-organization write gate - Research

**Researched:** 2026-12-02
**Domain:** Postgres advisory-lock write gate in an Effect v4 TypeScript auth monorepo (memory + SQLite + Postgres adapters), organization child writes vs organization deletion
**Confidence:** HIGH for in-repo facts (read this session, branch `gsd/phase-11`, HEAD `930b684f`); MEDIUM for PostgreSQL semantics (official docs and the PG 16 source, no live `pg_locks` probe); LOW where tagged `[ASSUMED]` (reasoned deadlock and orphan candidates, unmeasured)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Phase boundary.** A child row cannot be written into an organization that is gone or suspended, on Postgres, through one gate shared by the connection lifecycle, SCIM and every organization child write (LIVE-01..05). BASE-02 went red on both cases (`08-GO-NO-GO.md`), so the phase keeps its main scope: LIVE-01/03 run, and LIVE-05 records that the shrink path was not taken. The gate lands on the lifecycle as Phase 10 rewrote it (branch `gsd/phase-11`, stacked on the unmerged `gsd/phase-10`).

Already decided and not reopened: shared advisory lock for child writers and exclusive for deletion; SQLite keeps the re-check without a lock; memory stays sequential (ADR-EA-041 decision 9); suspension takes no gate lock (a write already past the in-lock re-check may complete, documented); key `organization_live:org:<id>` and the lock order (gate, then `organization_domain_claim:org:<id>`, then per-store keys ascending) from `.planning/phases/08-baseline-and-go-no-go-measurements/08-ADR-EA-041-DRAFT.md`; no IO or veto hook under any lock; refusal answers per surface and the early check before veto hooks (BEH-EA-287) unchanged; no foreign keys, `SERIALIZABLE` or `FOR UPDATE`.

**Gate module.** One `OrganizationLiveGate` service in `@awthaq/organization`, exposed through `Organization` beside `OrganizationConnectionLifecycle` (ADR-EA-040): `child(organizationId)(effect)` runs `effect` in one transaction holding the gate shared and re-checking liveness inside it; `deletion(organizationId)(effect)` holds the gate exclusively; memory and SQLite twins re-check only. The organization stores' insert paths, the connection lifecycle and SCIM call it; the liveness knowledge lives in this one module. Reversibility: costly.

**Gated operations.** Every write that inserts an organization-owned row takes the gate: member add (including invitation accept and SCIM provisioning), team create and team-member add, invitation create, role create, connection create, connection update when it claims domains (it inserts claim rows), SCIM connection create. Updates and removes of existing rows, cascade deletes, erasure, connection remove and reads are exempt, each listed in the census with its reason (the cascade deletes what they touch, so they cannot orphan). Reversibility: costly (fixes the census and the per-backend guarantee table in ADR-EA-041 Revision 1.8).

**Team-create roster veto.** `BeforeAddTeamMember` for the initial roster moves before team create's transaction: the team id is generated ahead and handed to `createTeam`, the hook payload shape is unchanged, and a hook that reads the team no longer finds it (documented, with a changeset). The rule "no veto hook under any lock" holds without exception; `options.attach` stays inside the unit (it writes rows, no IO). Reversibility: costly.

**Decided autonomously.**
- [Gate] Shared lock primitive: a shared twin of `SqlStore.atomically` in `@awthaq/sql` (`pg_advisory_xact_lock_shared`), no-op on SQLite.
- [Gate] Refusal: one internal tagged failure from the gate, mapped at each surface to the answer it gives today.
- [SCIM] SCIM connection create calls the gate directly; the `scimProtocol` descriptor and SCIM's `lifecycle.create` use are deleted.
- [SCIM] `scim_resource` mapping rows are gated only as part of a gated unit (`attach`), never on their own.
- [Tests] One Postgres race per gated kind in both interleavings (create holding the gate, delete holding it), exact outcome and row counts, zero `StoreUnavailable`; the two held `it.effect.fails` cases flip in the gate commit; a SQLite twin per kind; three consecutive full-parallel `pnpm test:pg` runs recorded.
- [Tests] One `waitForAdvisoryWaiter` in `@awthaq/test` beside `Rendezvous`, replacing the file-local copies.
- [Spec] ADR-EA-041 Revision 1.8 applied once from the Phase 8 draft, plus the census and a per-backend guarantee table; the census is a markdown table in the phase directory with `file:line` and a cross-check script, as Phase 8 did.

### Claude's Discretion
None beyond the autonomous decisions above.

### Deferred Ideas (OUT OF SCOPE)
- Gating `saml_sp_key`, `saml_session`, `ActiveContextRecords` and standalone SCIM `scim_resource` writes (REQUIREMENTS future; LIVE-04 records them as findings).
- A one-off audit of orphan rows left before the gate existed.
- Hiding suspended organizations from `Sso` discovery.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| LIVE-01 | Child writes (member, team, invitation, role, SCIM connection, connection create) under one gate: shared advisory lock on a per-organization key plus in-lock liveness re-check; deletion takes it exclusively; SQLite keeps the re-check | Unit inventory and gate placement (section "Gated unit inventory"), primitive shape (`SqlStore.atomicallyShared`), module shape, PG semantics table |
| LIVE-02 | SCIM gets the gate directly, no fake domain-claim descriptor | "SCIM" section: `ScimConnections.ts:54-62,118`, replacement shape, pins that must be re-pointed |
| LIVE-03 | BASE-02 race tests pass on Postgres for every gated kind, exact outcome counts, zero `StoreUnavailable`, three consecutive full-parallel PG runs | Race harness section, per-kind matrix, commands, baseline numbers |
| LIVE-04 | Census (gated or exempt), refusal answers and early check unchanged, ADR-EA-041 revised with lock order and per-backend table | Census seed table, refusal-answer table, spec section |
| LIVE-05 | If BASE-02 not red, shrink; finding recorded | BASE-02 red on both cases (`08-GO-NO-GO.md`, "BASE-02 outcome"): LIVE-05 resolves as "shrink not taken, full scope". Do not plan the shrink path |
</phase_requirements>

## Project Constraints (from AGENTS.md)

No `CLAUDE.md` exists. `AGENTS.md` directives that bind the plan: issues and specs are local markdown under `.scratch/`; plugin conventions are in `docs/plugin-authoring.md` (the atomic-primitive rule at `:243`) with `examples/plugin-template/` as the working template; domain docs live in `spec/` (`spec/overview.md`, `spec/decisions/`, `spec/behaviors/`, `spec/traceability.md`), not a new `CONTEXT.md`/`docs/adr/`. Milestone discipline (REQUIREMENTS.md): pins and red tests commit before any `src` change; oracles stay unedited (a pin changes only in its own commit with its own reason); each spec change bumps Revision and Change History together; each breaking export ships a changeset with a `Migration:` line; gates are `tsc -b`, `pnpm test`, `pnpm test:bdd`, `pnpm circular`, `pnpm spec:verify:strict`, `pnpm knip`, `pnpm check:error-tags`, `pnpm check:transactions`, plus `pnpm test:pg`. User memory: phase work commits on `gsd/phase-NN`, the user merges to main.

## Summary

The gate is small; the hard part is placement. The existing primitive `SqlStore.atomically` (`packages/sql/src/SqlStore.ts:65-76`) already is "transaction + advisory lock + no-op on SQLite"; the shared twin is the same body with `pg_advisory_xact_lock_shared`. Nested units are savepoints (`effect@4.1.2` `dist/sql/SqlClient.js:290`) so a lock taken in a nested gate lives until the outermost commit. The gate must be the first lock of every unit that can wait on organization deletion, so it is acquired at the outermost point of each unit, not inside the `*Records` insert methods (which sit beneath locks the unit already holds, for example team create's `organization_team:org:<id>`).

Research found eleven facts that differ from, or are missing in, CONTEXT and the Phase 8 draft; the planner must act on them:

1. SCIM's local `atomically` (`packages/scim/src/Scim.ts:781`) does not wrap `members.add`. It wraps `applyActive` (`:867`), `replaceUser` (`:1128`), `patchUser` (`:1140`) and `applyGroupChanges` (`:1480`). SCIM's member add happens inside `SignUp.createWith`'s transaction (`:1010`, `packages/core/src/SignUp.ts:164-167`) through `memberSystem.add` (`OrganizationMembers`); SCIM never calls `setRoles` (only SAML does, `packages/saml/src/Saml.ts:1094`).
2. The ADR draft's lock inventory is stale: `DomainClaims` sites moved to `:228`, `:267`, `:280`. `bash .planning/phases/08-baseline-and-go-no-go-measurements/08-lock-sites-check.sh` now ends `sites=17 missing=3` (run this session).
3. Two existing Postgres pins wait on `organization_domain_claim:org:<id>` and will hang until their 10 s timeout once the gate precedes the claim: `packages/scim/test/ScimConnectionGate.sql.test.ts:146` and `packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts:344`. They must be re-pointed to the gate key in the gate commit (pin change, own reason).
4. `packages/organization/test/AuthComposition.test.ts:48-64` pins "nine system modules"; the gate makes ten (key `awthaq/plugin/organization/LiveGate`).
5. Two fixtures build the lifecycle over a stubbed `OrganizationDirectory` whose `findActive` answers "active" for any id: `features/step-definitions/TenancyWorld.ts:267-300` and `packages/organization/test/OrganizationConnections.test.ts:67`, plus the direct layer build at `OrganizationConnectionLifecycle.test.ts:449`. Their organizations are never created, so a gate that reads `OrganizationRecords` would refuse them; they need a gate stub or layer.
6. "Exempt" must be examined for deadlock, not only orphans. Two exempt operations take row locks in the opposite order to the deletion cascade (`TeamRecords.removeTeam`, account erasure); both are pre-existing, neither is fixed by the gate (`[ASSUMED]`, reasoned, section "Exempt operations that can deadlock").
7. Units nested in a caller's transaction keep the gate to the caller's commit, so SCIM's group patch/replace runs the `BeforeUpdateTeam` veto (rename) and observe hooks while holding the shared gate, and SCIM user provisioning runs `AfterAddMember` under it. "No veto hook under the lock" is structural only for units the gate opens outermost; the rest needs a recorded exception or a reorder (Open Question 3).
8. `@awthaq/organization/records` cannot be imported by another plugin (`RecordsBoundary.test.ts`), so SCIM can only consume the gate as a root-exported, exposed system service.
9. Naming clash is two helpers, not one: `const gate` at `OrganizationTeams.ts:295` and `OrganizationRoles.ts:123` (requireActive + feature flag). Name the new binding `liveGate` and leave those two alone.
10. Team-member add vs deletion is an orphan, not a deadlock (candidate A4 re-read, `[ASSUMED]`): `TeamRecords.addTeamMember` (`:1230`) succeeds silently when the team row is gone. The gate fixes it because add is gated.
11. A `Gone` raised inside a nested gate in a caller's outer unit fails the whole outer unit (SCIM user create rolls the user back), the same effect an early `requireActive` failure already has there.

**Primary recommendation:** Add `SqlStore.atomicallyShared` (decided), one `OrganizationRecords` primitive pair (`withLive(id)` shared + re-check, `withDeletion(id)` exclusive) as the only `SqlClient` user, and a root-exported system service `OrganizationLiveGate` (`child`, `deletion`) built over it; take the gate at the outermost point of each unit in the inventory below; keep each call site's existing `SqlError` mapping and refusal answer; make the Postgres race matrix (hook-gap and gate-held interleavings, `it.live` for the latter) the acceptance test.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Advisory lock primitive (shared and exclusive) | Database / Storage adapter (`@awthaq/sql` `SqlStore`) | — | Only the SQL adapter knows the dialect (`onDialectOrElse`); no-op on SQLite |
| Liveness re-check (exists and not suspended) inside the lock | Database / Storage (`OrganizationRecords`, the primitive that owns `organization_org`) | — | ADR-EA-041 decision 9: a "still live" condition is enforced by the primitive; READ COMMITTED needs the read after the lock |
| Gate policy (`child`, `deletion`, refusal tag) | API / Backend system module (`OrganizationLiveGate`, exposed) | — | ADR-EA-040: cross-plugin policy is an exposed system service; SCIM cannot reach records |
| Early check before veto hooks (BEH-EA-287) | API / Backend system modules (existing `requireActive`/`findActive` calls) | — | Unchanged; only orders errors |
| Surface refusal answers | Each surface (members, teams, invitations, roles, lifecycle protocol, SCIM) | — | Gate fails with one internal tag; each caller maps to today's answer |
| Organization deletion | `OrganizationDirectory.delete` | Gate `deletion` | Takes the key exclusively first, then runs the cascade and contributions |
| Race and interleaving proof | Test harness (`@awthaq/test` `Rendezvous` + `waitForAdvisoryWaiter`) | Postgres (`pg_locks`) | Deterministic by lock waiters, not timing |

## Standard Stack

No new packages, no version change (REQUIREMENTS "Out of Scope": no new dependencies or `effect` bump). Everything is in-repo.

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `effect` | 4.1.2 `[VERIFIED: node_modules/.pnpm/effect@4.1.2/node_modules/effect/package.json "version"]` | `SqlClient.withTransaction` savepoint semantics, `Effect`, `Context.Service` | Already the substrate |
| `@awthaq/sql` `SqlStore` | in-repo | `atomically` (exclusive) + new `atomicallyShared` | The one place advisory locks are taken (`SqlStore.ts:65-76`) |
| `@awthaq/ports` `SqlTransaction` | in-repo | `transactional(sql)` (savepoint nesting, unit-of-work lanes) | `check:transactions` forbids bare `sql.withTransaction` |
| `@awthaq/test` `Rendezvous`, `TestAuth`, `TestSql` | in-repo | Race harness; `records: "sql"` is SQLite `:memory:` or Postgres when `AWTHAQ_POSTGRES_URL` is set (`TestSql.ts` header) | Existing pattern (Phase 4, Phase 8) |
| vitest 5.0.2 + `@effect/vitest` | `[VERIFIED: pnpm exec vitest run output "RUN v5.0.2"]` | Test runner | Existing |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Records-level primitive + exposed service | Gate only in system modules, reading `SqlClient` via `Effect.serviceOption` | Implicit memory/SQL switching defeats ADR-EA-041 decision 4 (matched bundles); rejected |
| Records-level primitive | A ninth `*Records` store in the bundle | Needs a new `RecordsContract` suite and tenancy classification for a lock wrapper; heavier for no gain |
| Gate inside each `*Records.create` | — | Wrong: the unit may already hold a per-store lock (team create holds `organization_team:org:<id>` before `addTeamMember`); gate would not be first |

**Installation:** none. **Package Legitimacy Audit:** no external package is installed or added; the `package-legitimacy` seam was not run because there is nothing to check. `[VERIFIED: no package.json change is needed by any recommendation]`.

## Architecture Patterns

### System Architecture Diagram

```
HTTP / SCIM / SAML / app code
        |  (early check: directory.requireActive / findActive -> surface's own refusal; veto hooks run here, no lock)
        v
System module unit (outermost point)
   OrganizationMembers.add -> child(org)( members.create )
   OrganizationInvitations.create -> child(org)( invitations.create )
   OrganizationInvitations.accept -> child(org)( tx{ members.create ; transition ; addTeamMember } )
   OrganizationRoles.create -> child(org)( orgRoles.create )
   OrganizationTeams.create -> [BeforeAddTeamMember x roster, id pre-generated] -> child(org)( tx{ createTeam(id) ; addTeamMember* ; attach } )
   OrganizationTeams.addMember / applyRoster -> child(org)( ... )
   Lifecycle.create / update(with domains) -> child(org)( claim ; write )
   ScimConnections.create -> prepare (id, token hash) -> child(org)( records.createConnection )
        |
        v
OrganizationLiveGate.child(org)(effect)  -- tag OrganizationLiveGate/Gone -> mapped per surface
        |
        v
OrganizationRecords.withLive(org)(effect)
   SQL:    BEGIN/SAVEPOINT -> SELECT pg_advisory_xact_lock_shared(hashtextextended('organization_live:org:<id>',0))
           -> SELECT organization_org row (exists and suspendedAt null?) -> effect -> COMMIT (lock released)
   SQLite: transaction, no lock, same re-check      Memory: re-check only (sequential)
        |
        v   effect takes, in order: claim lock organization_domain_claim:org:<id>, then per-store keys ascending
            (invitation, membership, role, team), then row locks

OrganizationDirectory.delete
   early requireActive -> disableOrganizationDeletion -> BeforeDeleteOrganization veto -> contributions read
   -> OrganizationLiveGate.deletion(org)( tx{ 5-table cascade ; contributions (claim release order -1, connections...) ; orgs.delete } )
   SQL: pg_advisory_xact_lock(hashtextextended(<same key>,0)) first, no re-check needed (orgs.delete fails NotFound)
   -> events and afterCommit after the outermost commit
```

### Recommended Project Structure
```
packages/sql/src/SqlStore.ts                 # + atomicallyShared (decided)
packages/organization/src/OrganizationRecords.ts   # + withLive / withDeletion (memory: re-check only; SQL: lock + re-check)
packages/organization/src/OrganizationLiveGate.ts  # NEW system module: tag, Gone error, layer
packages/organization/src/OrganizationSystem.ts    # + LiveGate in `services` and `layer` (beneath Directory)
packages/organization/src/index.ts                 # + export * as OrganizationLiveGate
packages/test/src/Rendezvous.ts                    # + waitForAdvisoryWaiter (moved, with a mode option)
.planning/phases/11-live-organization-write-gate/11-CENSUS.md and 11-census-check.sh
```

### Q1. Gate module: how `Organization` exposes services, what "live" means

- `Organization` declares `exposes: { services: OrganizationSystem.services, layer: OrganizationSystem.layer }` at `packages/organization/src/Organization.ts:136`. `OrganizationSystem.services` (`OrganizationSystem.ts:23-33`) lists nine tags; `layer` (`:36-48`) is `Layer.mergeAll(Teams, Members, Invitations, Roles, ActiveContext, ConnectionLifecycle, claimsOnOrganizationDelete)` then `provideMerge(Authority)`, `provideMerge(Directory)`, `provideMerge(Deletion)`. The gate layer must be provided beneath `Directory` (Directory's delete uses `deletion`), so add `Layer.provideMerge(OrganizationLiveGate.layer)` last in that chain. `AuthPlugin.layer` enforces `awthaq/plugin/organization/<name>` keys and that `services` equals what the layer provides (`packages/core/src/AuthPlugin.ts:650-690`).
- `OrganizationConnectionLifecycle` is `Context.Service` keyed `"awthaq/plugin/organization/ConnectionLifecycle"` (verbatim, `OrganizationConnectionLifecycle.ts`), built by `Layer.effect` over `DomainClaims`, `OrganizationDirectory`, `SqlTransaction` (`:190-205`); SCIM and SAML get it through `Organization`'s exposes.
- "Live" today is `Option.filter(findById(id), record => Option.isNone(record.suspendedAt))` (`OrganizationDirectory.ts:183-186`): unknown and suspended are one case (MTI-009). Every early check is a wrapper of that:

| Surface | Helper (file:line) | Gone and suspended both answer |
|---------|--------------------|--------------------------------|
| Directory update/delete | `requireActive` `OrganizationDirectory.ts:188-196` | `OrganizationNotFound` |
| Members add/setRoles/remove/list | `requireActive` `OrganizationMembers.ts:157-158` | `OrganizationNotFound` |
| Teams (all ops) | local `gate` `OrganizationTeams.ts:295-296` = `requireActive` then `requireEnabled` | `OrganizationNotFound`, then `TeamsDisabled` |
| Roles | local `gate` `OrganizationRoles.ts:123-124` | `OrganizationNotFound`, then `DynamicAccessControlDisabled` |
| Invitation create | `directory.requireActive` `OrganizationInvitations.ts:327` | `OrganizationNotFound` |
| Invitation accept | `directory.findActive` inside `requirePendingInvitation` `:240-257` | `InvitationNotFound` (BEH-EA-237: "the answer an unknown invitation gets") |
| Lifecycle create/update/refresh | `requireActive` `OrganizationConnectionLifecycle.ts:211-222`, `GONE = "the organization does not exist"` (`:95`) | `protocol.refuse(GONE)`: `InvalidConnection` (OIDC, `OrganizationConnections.ts:338`), `InvalidSamlConnection` (`SamlConnections.ts:61`), `InvalidScimConnection` (`ScimConnections.ts:47,59`) |
| SCIM bearer auth | `findActive` `ScimConnections.ts:183-184` | generic 401 |
| SCIM provisioning | `OrganizationNotFound` caught `Scim.ts:1011-1012` and `gateRefusals` `:1187-1194` | `forbidden("The organization is not available")` |

These answers stay byte-identical because every call site keeps its early check and maps the gate's single internal failure to the same error it already raises for the early check. Recommended tag: `"OrganizationLiveGate/Gone"` (internal `Data.TaggedError`; `check:error-tags` requires internal tags to be service-prefixed and not share a `_tag` with a wire `Schema.TaggedError`, `scripts/check-error-tags.mjs` header; precedent `"MembershipRecords/LimitReached"`, `OrganizationMembers.ts:238`).

**Recommended shape** (proposed names):
```ts
// OrganizationLiveGate.ts
export class OrganizationGone extends Data.TaggedError("OrganizationLiveGate/Gone")<{ readonly organizationId: string }> {}
export interface OrganizationLiveGateShape {
  readonly child: (organizationId: string) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E | OrganizationGone | SqlError, R>;
  readonly deletion: (organizationId: string) =>
    <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E | SqlError, R>;
}
```
Keep `SqlError` in the channel exactly as `SqlTransaction.withTransaction` documents (`packages/ports/src/SqlTransaction.ts` shape comment: "`SqlError` joins the error channel unconditionally"). Each call site then keeps today's mapping: `Effect.catchTag("SqlError", Effect.die)` at Teams create (`:443`), accept (`:617`), Directory delete (`:372`), applyRoster (`:736`); `StoreFailure.storeUnavailable(label)` at the lifecycle `unit` (`:286`) and SCIM; single-statement sites (member add, invitation create, role create) add `StoreFailure.storeUnavailable("<Module>.<op>")`. This preserves outage answers per surface (Open Question 6 records the alternative).

Primitive placement (recommendation): `OrganizationRecords` gains two methods (memory twin: no lock, re-check only; SQL twin: `SqlStore.atomicallyShared` / `SqlStore.atomically` on key `organization_live:org:${id}`). `withLive` re-reads `organization_org` after the lock and fails `OrganizationRecordNotLive` for none or suspended; `withDeletion` takes the exclusive lock and runs `effect` (no re-check; `orgs.delete` already fails `OrganizationRecordNotFound`, `OrganizationDirectory.ts:364-369`). Cost: one `RecordsContract` verdict (`exempt` with a reason, or `atomic` with a race case) and one `TenantConformance` classification (`keyed`, probe `withLive(id)` as owner true, other id false) in `packages/organization/test/contract/OrganizationRecords.ts` (every method needs one, `TenantConformance.ts:61-62`). `OrganizationLiveGate` is then a thin mapping layer requiring only `OrganizationRecords`, so it has no dependency on `OrganizationDirectory` (no layer cycle with Directory's `deletion` use).

### Q2. Lock primitive and nesting

- `SqlStore.atomically(sql, key)` (`SqlStore.ts:65-76`): `SqlTransaction.transactional(sql)(Effect.andThen(sql.onDialectOrElse({ pg: () => Effect.asVoid(sql\`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))\`), orElse: () => Effect.void }), effect))`.
- `SqlTransaction.transactional` (`ports/src/SqlTransaction.ts:89`) calls `sql.withTransaction`; in `effect@4.1.2` a top-level call is `BEGIN` and a nested one is `SAVEPOINT` (`dist/sql/SqlClient.js:290`: `id === 0 ? control("BEGIN", …) : control("SAVEPOINT", …)`); on failure `ROLLBACK TO SAVEPOINT` (`:308`), on success a nested level just completes (`:311` only releases when the client defines `releaseSavepoint`); only `id === 0` issues `COMMIT` (`:296-299`). So a nested gate keeps its lock until the outermost `COMMIT`/`ROLLBACK` (ADR draft: "a nested `SqlStore.atomically` keeps its lock until the outermost transaction ends"; `SqlStore.test.ts:183` pins it). A nested unit that fails and rolls back to its savepoint releases locks it took inside it: documented for table locks (PostgreSQL 16 §13.3.1 "if a lock is acquired after establishing a savepoint, the lock is released immediately if the savepoint is rolled back to", `[CITED: postgresql.org/docs/16/explicit-locking.html]`), `[ASSUMED]` to apply to advisory xact locks (section 13.3.5 is silent).
- `sql.onDialectOrElse` `orElse` also covers libSQL (sqlite dialect), so the shared twin is a no-op there too.
- **Shared twin** (decided): `atomicallyShared(sql, key)` identical to `atomically` with `pg_advisory_xact_lock_shared`. Do not hand-roll a second transaction wrapper; factor the common body if desired (`check:transactions` forbids bare `sql.withTransaction`).
- READ COMMITTED: no code in `packages/*/src` sets an isolation level `[VERIFIED: grep -niE "isolation|BeginTransaction|SERIALIZABLE|REPEATABLE" packages/*/src returned only unrelated comments]`. The statement after a granted lock takes a fresh snapshot, so the re-check sees a deletion that committed before the lock was granted.
- The re-check read must run inside the transaction (a plain `sql` statement inside `transactional` uses the transaction connection).

### Q3. Inventory of writes that insert an organization-owned row

Sources: tenancy declarations (`Organization.ts:119-130`, `Saml.ts:826-828`, `Scim.ts:650-651`) plus `grep "INSERT INTO" packages/*/src` (non-migration). Admin, jwt, api-key, webhooks, device-authorization inserts are not organization-owned; `packages/admin` impersonation is user-scoped.

#### Gated unit inventory (gate placement = outermost point of the unit)

| # | Kind | Entry (file:line) | Locks taken today | Gate goes | In-lock refusal maps to |
|---|------|-------------------|-------------------|-----------|-------------------------|
| G1 | member add | `OrganizationMembers.ts:232-243` `members.create(…{ within })` | `organization_membership:org:<id>` `MembershipRecords.ts:575` (and `:594` owner key only for org creation) | `liveGate.child(org)(members.create(...))`: hooks `BeforeAddMember` (`:222`) stay before | `OrganizationNotFound` |
| G2 | member via invitation accept | `OrganizationInvitations.ts:549-617` tx: `members.create`, `transition`, `addTeamMember` | membership key, then rows (invitation, team) | wrap the whole `withTransaction` block | `InvitationNotFound` |
| G3 | SCIM user provision / SAML role map | `Scim.ts:1010` `memberSystem.add` inside `SignUp.createWith` tx (`core/SignUp.ts:164-167`); SAML `Saml.ts:1094` `setRoles` -> `add` | via G1 | nothing extra: G1's gate nests in the caller's tx. Do not wrap `createWith` (would put `BeforeAddMember` under the gate) | `OrganizationNotFound` -> SCIM `forbidden(...)` |
| G4 | invitation create | `OrganizationInvitations.ts:441-458` `invitations.create(…{ pendingWithin })` | `organization_invitation:inviter:<userId>` `InvitationRecords.ts:527` (cross-organization key) | wrap that call; mail send and events stay after | `OrganizationNotFound` |
| G5 | role create | `OrganizationRoles.ts:161-` `orgRoles.create(…{ within })` | `organization_role:org:<id>` `OrgRoleRecords.ts:339` | wrap that call | `OrganizationNotFound` |
| G6 | team create | `OrganizationTeams.ts:384-443` tx: `createTeam`, roster `addTeamMember`, `attach` | `organization_team:org:<id>` `TeamRecords.ts:1018` (via `forest`) then rows | wrap the tx block (after the roster veto moves out, see Q5) | `OrganizationNotFound` |
| G7 | team-member add | `OrganizationTeams.ts:595-604` `teams.addTeamMember(…{ within })` | none advisory (rows: team_membership insert, team `UPDATE memberCount`, `TeamRecords.ts:1230`) | wrap that call | `OrganizationNotFound` |
| G8 | roster apply (SCIM groups) | `OrganizationTeams.ts:711-736` tx: removes then adds | none advisory | wrap the tx block (recommend always, it is one transaction) | `OrganizationNotFound` |
| G9 | OIDC / SAML connection create | `OrganizationConnectionLifecycle.ts:292` `create` -> `unit` `:261` | claim lock `DomainClaims.ts:228` | `unit` for create becomes `liveGate.child(org)(body…)`; the post-claim `requireActive` at `:308` goes (gate precedes claim); early `requireActive` at `:298` stays | `protocol.refuse(GONE)` |
| G10 | connection update that names domains | `lifecycle.update` `:315` | claim lock | same gate around the unit; no domains: write only, exempt (`:321` early check stays) | `protocol.refuse(GONE)` |
| G11 | SCIM connection create | `ScimConnections.ts:118-143` (`lifecycle.create(scimProtocol,…)`) | claim lock with `domains: []` | `prepare` (id, token, hash) stays before; `liveGate.child(org)(records.createConnection(...))`; delete `scimProtocol` (`:54-62`) and the lifecycle import (`:20`) | `InvalidScimConnection` with `GONE` text |
| G12 | SCIM group create | `Scim.ts:1376-1407` `teams.create(…attach)` | = G6 | via G6 | `forbidden("The organization is not available")` |
| G13 | SCIM group patch/replace | `Scim.ts:1480` `atomically` -> `applyRoster` | = G8 nested | via G8 (gate held to SCIM's commit, see Pitfall 5) | same |

Organization creation takes no gate: `OrganizationDirectory.ts:239-280` (org insert plus owner membership with `ownedWithin`, keys `organization_membership:owner:<userId>` then `…:org:<new id>`).

Ungated by decision (findings, not scope): `saml_sp_key` (`SamlRecords.ts:667`, written after `lifecycle.create` returns, `SamlConnections.ts` `ensureSigningKey`), `saml_session` (`:806`), `organization_active_context` (`ActiveContextRecords.ts:274,286`), standalone `scim_resource` link (`ScimRecords.ts:572`; `scim_resource` is also written inside G3/G12 units, where it rolls back with the unit).

#### Exempt operations (census seed; `file:line` are the SQL twins)
| Operation | Site | Why exempt |
|-----------|------|-----------|
| member `updateRole`, `remove` | `MembershipRecords.ts:681`, `:704` (key `:679`) | update/delete of an existing row; remove cascade touches existing rows only |
| `setRoles` on an existing member | `OrganizationMembers.ts:297` | update |
| team `rename`, `move`, `remove`, `setMemberRole`, `removeMember` | `OrganizationTeams.ts:477`, `:496`, `:528`, `:616`, `:646`; records `TeamRecords.ts:1071`, `:1186`, `:1288` | updates/removes; see findings F2/F3 for `move` and `remove` |
| invitation transitions, resend token | `InvitationRecords.ts:613`; `OrganizationInvitations.ts:418` | single-row update |
| role `update`, `remove` | `OrganizationRoles.ts:185`, `:208` | update/remove |
| connection `remove`, `refresh`, update without domains | `OrganizationConnectionLifecycle.ts:346`, `:335`, `:321` | remove frees domains on a suspended org (BEH-EA-237); no insert |
| cascade deletes | `OrganizationDirectory.ts:352-372`; `MembershipRecords.ts:721`; `TeamRecords.ts:1212`; `InvitationRecords.ts:632`; `ActiveContextRecords.ts:346`; `OrgRoleRecords.ts` `removeAllForOrganization` | delete; D holds the exclusive gate |
| claim release | `DomainClaims.ts:267`, `:280` | delete |
| erasure and retention | `OrganizationPersonalData.ts:44-52`, `:120` | cross-organization delete; finding F5 |
| organization update, suspend, reinstate | `OrganizationDirectory.ts:310`, `:397`, `:425` | row update; suspension takes no gate (decision) |
| reads | all `find*`, `list*`, `count*` | no write |

### Q4. Lock hierarchy proof

Resources: G(o) gate; C(o) `organization_domain_claim:org:<o>`; K_inv(u) `organization_invitation:inviter:<u>`; K_mem(o) `organization_membership:org:<o>`; K_own(u) `organization_membership:owner:<u>`; K_role(o); K_team(o); R row locks. Advisory order: G < C < K_inv < K_mem/K_own < K_role < K_team.

1. Every gated unit (G1-G13) requests advisory locks in nondecreasing order with G(S) first: G1/G2 G,K_mem; G4 G,K_inv; G5 G,K_role; G6 G,K_team; G7/G8 G only; G9/G10 G,C. Nothing in a gated unit ever requests K_own (only org creation takes it, on a brand-new organization id with no gate).
2. Org creation: K_own(u) then K_mem(new o). It never requests G or K_inv; no gated unit requests K_own. No cycle; the cross-organization keys K_inv(u) and K_own(u) are leaves with respect to G.
3. Deletion D requests G(o) exclusively first, then only row locks (cascade) and C(o) via the order -1 contribution (`OrganizationConnectionLifecycle.ts:` `claimsOnOrganizationDelete`, runs after the five-table cascade, `OrganizationDirectory.ts:361-363`). D never requests a per-store key.
4. D cannot hold G(X) while any gated unit holds G(S), so G-holders are never waiting on D's row locks: a unit that started first holds G(S), D waits at G (holding nothing), the unit commits. Units that start after D wait at G holding nothing.
5. Re-request in one session is granted at once "even if other sessions are awaiting the lock" `[CITED: postgresql.org/docs/16/explicit-locking.html §13.3.5]`, so a nested gate inside a unit that already holds G(S) cannot deadlock against a queued D.
6. No unit upgrades shared to exclusive: D takes G(X) first; no gated unit calls `directory.delete`.
7. D takes C(o) after row locks. A cycle needs a unit holding C(o) and waiting for a row D holds. Holders of C(o): G9/G10 (cannot coexist with D, point 4), `lifecycle.remove` and `releaseAllForOrganization`/`release` (ungated). `lifecycle.remove` holds C(o) then touches only its own connection row, which D has not locked when D waits for C(o) (contributions run after the cascade). No cycle `[ASSUMED, reasoned from code order]`.
8. Exempt multi-table operations vs D: member remove (M -> active context -> team membership -> team) starts on the same first table as D (membership), so the two serialize on the membership row lock before any later table; no cycle. `moveTeam` (closure then team row) vs D (team_membership, closure, team): D never holds a lock `moveTeam` requests before it requests one `moveTeam` holds. Findings F2 (removeTeam) and F5 (erasure) are the exceptions.
9. Candidate A4 (team-member add vs delete): add inserts a membership row (invisible to D's snapshot) then `UPDATE organization_team … WHERE id = :team`; D deletes memberships, closures, then team rows. Add waits on D's team-row delete or D waits on add's row lock; neither waits on the other's earlier lock, so no cycle. Outcome without the gate: when the team row is gone the UPDATE returns no row, the follow-up existence read finds none, and `addTeamMember` returns success (`TeamRecords.ts:1230-1260`: only `exists.length > 0` fails), leaving an orphan `organization_team_membership` row `[ASSUMED]`. It is an orphan, not a deadlock; the gate removes it because add is gated (G7).
10. Hash collisions: keys are 64-bit `hashtextextended(text, 0)`; a collision only merges two keys (`SqlStore.ts` doc: "A hash collision only adds serialisation"); a spurious cross-key cycle has probability about 2^-64 per pair `[ASSUMED]`.

### Q5. Team-create roster veto move

- Ids: `createTeam` generates its own id in both twins (`TeamRecords.ts:299-303` memory, `:1020-1022` SQL: `const id = yield* random.uuidV7()`); `TeamRecordsShape.createTeam` input is `{ organizationId, name, parentId? }` (`:123-129`). Change: input gains optional `id?: string`; when present use it. `OrganizationTeams` needs an id source: `OrganizationInvitations.ts:192` already yields `SecureRandom.SecureRandom` in a system layer, so no new requirement type.
- New order in `OrganizationTeams.create` (`:363-443`): existing early checks and `BeforeCreateTeam` (`:381`); then `const teamId = yield* random.uuidV7()`; then for each `initial` user `HookPoint.aborted(BeforeAddTeamMember)(beforeAddTeamMember.run({ actor, organizationId, teamId, userId, role: DEFAULT_TEAM_ROLE }))` (payload shape unchanged, `OrganizationHooks.ts:336-339`); then `liveGate.child(organizationId)(tx{ createTeam({ id: teamId, … }), addTeamMember*, findTeamById, attach })`. The memory compensation `Effect.onError(() => teams.removeTeam(...))` stays.
- Observable change: a roster `BeforeAddTeamMember` tap that reads the team by `teamId` no longer finds it; a veto aborts before anything is written (previously the transaction rolled back). Existing tests: `OrganizationTeams.test.ts:222-270` (initialMembers, refusals write nothing) and `:655-690` (roster veto order) must stay green unedited.
- Documentation: no `spec/` or `docs/` file names `BeforeAddTeamMember` or `organization.team.member.add.before` `[VERIFIED: grep over spec, docs, README, features/features returned nothing]`; record the timing in the hook's JSDoc (`OrganizationHooks.ts:336`), the changeset and ADR/BEH text.
- Changeset precedent (`.changeset/scim-connection-gate.md`, `connection-lifecycle-read-side.md`): front matter lists packages with `minor`/`patch`, one prose paragraph, final paragraph begins `Migration:`. Needed: `@awthaq/organization` minor (new exposed `OrganizationLiveGate`, roster hook timing, optional `createTeam` `id`), `@awthaq/scim` minor (`ScimConnections.layerStore` requires `OrganizationLiveGate` instead of the lifecycle; the existing `scim-connection-gate.md` says it "additionally requires `OrganizationConnectionLifecycle`"), `@awthaq/sql` minor (`SqlStore.atomicallyShared`), `@awthaq/test` minor (`Rendezvous.waitForAdvisoryWaiter`).

### Q6. SCIM (LIVE-02)

- Today: `scimProtocol` (`ScimConnections.ts:54-62`: `protocol: "scim"`, `refuse: invalid`, `taken: (domain) => invalid(\`"${domain}" is taken\`)`, `isGone: () => false`) and `lifecycle.create(scimProtocol, input.organizationId, prepare)` (`:118-143`) where `prepare` returns `{ connectionId: id, domains: [], write: records.createConnection(...) }`. The claim lock is taken with zero domains just to get the lock.
- After: `layerStore` requires `OrganizationLiveGate.OrganizationLiveGate` (root import, `@awthaq/organization`) instead of the lifecycle. Flow: early check (`directory`-free: keep the refusal before token generation, as the existing changeset promises "before a token is generated") then `prepare` pieces (`random.uuidV7`, `SecretHash.digest`: no IO), then `liveGate.child(org)(records.createConnection(...))`, mapping `OrganizationLiveGate/Gone` to `invalid("the organization does not exist")` (keep the text `GONE`; `ConnectionLifecyclePins.test.ts:89` and `SamlLifecyclePins.test.ts:105,113` pin it for OIDC/SAML, and `ScimConnectionGate.test.ts` asserts `InvalidScimConnection`). The early check needs an active-organization read: use `OrganizationDirectory.findActive` (already imported in this file for authentication, `:20,163`), or add `isLive` to the gate.
- Pins covering SCIM connection create vs deletion: `ScimConnectionGate.test.ts` (memory and SQL, unknown and suspended refused alike, nothing stored: keep unedited) and `ScimConnectionGate.sql.test.ts` (Postgres race, F-04-01; its waiter at `:146` waits on `organization_domain_claim:org:<id>` and must be re-pointed to `organization_live:org:<id>`, shared mode, in its own commit with its reason: "the create now meets the gate before the claim lock; the assertion is unchanged"). The same applies to `OrganizationConnectionLifecycle.sql.test.ts:344`.
- SCIM consumes the gate through `Organization`'s exposes like the lifecycle (`dependsOn: [Organization]` already). Also SCIM's other units need no code change for the gate except G12/G13 (through `OrganizationTeams`) and G3 (through `OrganizationMembers`).

### Q7. Race harness

- `Rendezvous` (`packages/test/src/Rendezvous.ts`): `make(parties)` returns `{ arrive }` (first `parties-1` arrivals wait, later pass), `held(n)`, `anchorReadsMeet`. Exported from `@awthaq/test` (`index.ts`: `export * as Rendezvous`).
- File-local `waitForAdvisoryWaiter` copies: exactly two: `packages/scim/test/ScimConnectionGate.sql.test.ts:96` and `packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts:179` (`grep -rln waitForAdvisoryWaiter packages features scripts docs spec` plus `.planning/research`). Existing body: `pg_locks` where `locktype = 'advisory' AND objsubid = 1 AND NOT granted AND classid::bigint = ((k.h >> 32) & 4294967295) AND objid::bigint = (k.h & 4294967295)`, `k.h` = `hashtextextended(key, 0)` for a string key or `${key}::bigint` for a number; repeat every 20 ms until count >= 1, `Effect.timeout("10 seconds")`.
- `pg_locks` facts `[CITED: postgresql.org/docs/16/view-pg-locks.html]`: a `bigint` key shows its high half in `classid`, low half in `objid`, `objsubid = 1`; `granted` false means awaited. Mode names `[CITED: PostgreSQL REL_16_STABLE src/backend/utils/adt/lockfuncs.c]`: `pg_advisory_xact_lock(int8)` calls `LockAcquire(&tag, ExclusiveLock, …)` (`:734`) and `pg_advisory_xact_lock_shared_int8` calls `LockAcquire(&tag, ShareLock, …)` (`:767`). So a waiting shared gate request is `mode = 'ShareLock'`, a waiting exclusive one `'ExclusiveLock'`; no live `pg_locks` probe was run (Assumption A5).
- Shared helper shape: `waitForAdvisoryWaiter(key, options?: { mode?: "shared" | "exclusive"; waiters?: number })` adding `AND mode = 'ShareLock'|'ExclusiveLock'` and `n >= waiters`. Polling uses `Schedule.spaced` on the clock: under `it.effect` (TestClock) it would never advance, so waiter-based cases must be `it.live` (as the two existing copies' cases are); hook-gap cases use `Rendezvous` and run under `it.effect` (as `OrganizationLiveGate.sql.test.ts`).
- Existing held file `packages/organization/test/OrganizationLiveGate.sql.test.ts`: `describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)`, two `it.effect.fails` cases ("LIVE-03 turns this green: flip it.effect.fails to it.effect in the same commit as the gate") parking `BeforeAddMember` and `BeforeCreateTeam` with two `Rendezvous.make(2)`, suites `organization_LiveGate_member`/`_team`, plus two controls. Result record `{ create, deleted, childRows, orgRows }` with `outcome()` classes. Post-gate expected value for both: `{ create: "OrganizationNotFound", deleted: "ok", childRows: 0, orgRows: 0 }` (already the file's expectation).
- Interleaving A, hook-gap (create parked past its early check, delete commits, create resumes and meets the gate): available for kinds with a veto hook between check and write: member add `BeforeAddMember`, team create `BeforeCreateTeam`, team-member add `BeforeAddTeamMember`, invitation create `BeforeCreateInvitation`, role create `BeforeCreateRole`. Red today for all of them. Not available for invitation accept (`BeforeAcceptInvitation` runs before the early check, `OrganizationInvitations.ts:483-487`), connection create and SCIM connection create (no hook between check and write).
- Interleaving B, gate-held (deletion parked inside its transaction holding the gate exclusively, create issued, create waits at the gate, deletion released): needs a way to park D. Two portable techniques: (1) the F-04-01 latch (`LATCH_KEY` held in a side transaction plus a statement trigger on `organization_org` DELETE, `ScimConnectionGate.sql.test.ts:63-90`): Postgres only, parks D at its last statement; (2) a test `OrganizationDeletion.contribute({ id, order, make })` (`OrganizationDeletion.ts` `contribute`) whose `inTransaction` awaits a `Deferred`: works on memory, SQLite and Postgres, parks D after the cascade; contributions are read at first delete and must be provided in the layer beneath the first delete (the lifecycle suite does this with `Layer.provideMerge`). On Postgres the create then shows one `ShareLock` waiter on `organization_live:org:<id>`; release; assert refusal, zero child rows.
- Red-first feasibility for B before the gate: member/team/invitation/role creates do not conflict with D's uncommitted deletes, so they complete and orphan (red, no waiter wanted: wait with `Effect.race(waiter, Fiber.await(creating))`). Team-member add blocks on D's team row lock instead (no advisory waiter); invitation accept cannot be made red with technique (2) because its invitation `UPDATE` blocks on D's already-deleted invitation row and rolls back; use hook-gap where available and accept green-only coverage for accept and connection kinds (the connection kinds are already serialized by the claim lock today and are green pre-gate; their pins just move to the gate key).
- SQLite twin: `TestAuth.layer(..., { records: "sql" })` is `:memory:` SQLite without `AWTHAQ_POSTGRES_URL` and Postgres with it (`TestSql.ts` header), so hook-gap cases written without `describe.skipIf` run on SQLite in `pnpm test` and Postgres in `pnpm test:pg`. SQLite serializes through the client's one-permit transaction semaphore (`SqlStore.ts:58-62` doc comment), so after D commits the create's in-transaction re-check sees the delete. Gate-held cases through the contribution latch also run on SQLite (the create blocks on the semaphore); no `pg_locks` there. Memory is sequential only: a hook-gap case passes on memory (the early check runs after the delete); concurrent memory interleavings are not guaranteed (ADR-EA-041 decision 9).

### Q8. PostgreSQL semantics (PG 16)

| Claim | Source | Tag |
|-------|--------|-----|
| "a shared lock does not conflict with other shared locks on the same resource, only with exclusive locks"; xact-level locks "held until the current transaction ends; there is no provision for manual release"; one `bigint` or two `int` key, "these two key spaces do not overlap" | postgresql.org/docs/16/functions-admin.html (advisory lock functions) | [CITED] |
| `pg_advisory_xact_lock` = exclusive xact-level; `pg_advisory_xact_lock_shared` = shared xact-level | same table | [CITED] |
| "If a session already holds a given advisory lock, additional requests by it will always succeed, even if other sessions are awaiting the lock; … regardless of whether … session level or transaction level"; "Transaction-level lock requests … are automatically released at the end of the transaction" | postgresql.org/docs/16/explicit-locking.html §13.3.5 | [CITED] |
| Assumption A2 (a queued exclusive request makes later shared requests wait): "A lock request is granted immediately if it does not conflict with any existing or waiting lock request, or if the process already holds an instance of the same lock type. Otherwise the process joins the lock's wait queue"; "Rule (b) ensures that conflicting requests are granted in order of arrival" | PostgreSQL REL_16_STABLE `src/backend/storage/lmgr/README` | [CITED] (general lock manager; the advisory path is `LockAcquire`, `lockfuncs.c`) |
| Deadlocks detected and one transaction aborted; waits otherwise indefinite | docs §13.3.4 | [CITED] |
| Savepoint rollback releases locks taken after it | §13.3.1 (table locks) | [CITED] for table locks; [ASSUMED] for advisory |
| `hashtextextended(text, bigint)` collision behavior; function is internal and not documented in the PG 16 function reference | in-repo use `SqlStore.ts:71`; doc comment "A hash collision only adds serialisation" | [ASSUMED] beyond the in-repo comment |

The shared lock must not be taken outside a transaction: `pg_advisory_xact_lock*` outside an explicit transaction releases at the end of the statement. That is why the primitive wraps its own `transactional` (`SqlStore.ts` doc: "The lock is only reachable through this wrapper, so it cannot be taken outside the transaction it guards").

### Q9. Spec

- ADR-EA-041 is at Revision 1.7, effective 2026-11-14, `Document Control` table with a single `Change History` cell of `<br>`-separated `X.Y (date): text` entries (`spec/decisions/041-domain-store-ports.md:8-13`). Add `1.8 (2026-12-02 or the commit date): Decision 10, one live-organization gate (…)` using the draft line (`08-ADR-EA-041-DRAFT.md` "Change History line", replacing date and plan number) and bump Revision in the same edit. Decision text goes in the draft's "Decision 10 (paste-ready)"; add the census reference and a per-backend guarantee table (memory: sequential only, no lock, re-check only; SQLite: serialized by the client, re-check in transaction; Postgres: shared/exclusive advisory gate plus re-check). The decision list is numbered 1-7, 9, 8 in the file (order quirk), so insert 10 after 8 or leave a note; `spec:verify:strict` does not check decision order. Refresh the draft's lock inventory lines (`DomainClaims` 228, 267, 280; re-run `08-lock-sites-check.sh`, which then needs its inventory doc updated or a Phase 11 copy of the script).
- Other documents to revise (each bump Revision and Change History together; `Document Control revision is current` is a strict check):
  - `spec/decisions/040-plugin-exposes-domain-services.md` (Revision 1.4; precedent revision notes 1.3 and 1.4 at `:54-56`): add note 1.5 for `OrganizationLiveGate` (`awthaq/plugin/organization/LiveGate`).
  - `spec/behaviors/28-tenancy.md` (Revision 1.16): BEH-EA-237 says suspended connection writes are refused "through the one gate in `OrganizationConnectionLifecycle`"; add the in-lock gate and "a write already past it may complete" (suspension takes no gate lock).
  - `spec/behaviors/35-organization.md` (Revision 1.12): BEH-EA-287 "As shipped" paragraph (`:133`) and BEH-EA-285 (deletion) get the gate sentence; the roster-veto timing if recorded in a behavior.
  - `spec/behaviors/30-scim.md` (Revision 1.8): `:38` "`ScimConnectionStore.create` runs through `OrganizationConnectionLifecycle` (a protocol that claims no email domain)" becomes "through `OrganizationLiveGate`".
  - `spec/traceability.md` (Revision 1.99, effective 2026-12-02): rows for the new test files (`OrganizationLiveGate.test.ts`, `OrganizationLiveGate.sql.test.ts`, `SqlStore.test.ts` additions, SCIM pins); the existing row for `packages/sql/test/SqlStore.test.ts` is at `:414`; the BEH-EA-287 concurrency row at `:420`.
  - `docs/plugin-authoring.md` (atomic-primitive paragraph at `:243`) and `packages/organization/README.md` (system module list): one sentence each.
- `pnpm spec:verify:strict` baseline this session: `PASS: 32 FAIL: 0 SKIP: 0`. It checks index/disk parity, traceability of ADRs and BEHs, anchor integrity, "enforcement cells vs tree" (cited paths exist), Document Control revision currency, and README coverage (`spec/scripts/verify-traceability.sh`, `check-drift.mjs`).

### Q10. Commands

- Postgres, one file or more: `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <files>` (`scripts/test-pg.sh`: starts `postgres:16` container `awthaq-test-pg-$$`, exports `AWTHAQ_POSTGRES_URL`, runs `pnpm exec vitest run --testTimeout=60000 "$@"`, removes the container on exit).
- `pnpm test:pg` with no file: `pnpm exec vitest run --testTimeout=60000` (every project, all files in parallel workers against the one database) and then `pnpm test:bdd`. That is the "full-parallel Postgres run". Run three times in a row; each starts its own container. Baseline measured this session (HEAD `930b684f`, before any change): vitest `Test Files 444 passed (444)`, `Tests 6858 passed | 4 expected fail | 1 skipped (6863)`, 114 s; bdd `Test Files 40 passed (40)`, `Tests 1581 passed | 44 skipped (1625)`, 30 s; wall about 2 min 29 s. The flip of the two LiveGate cases lowers "expected fail" from 4 to 2.
- Three held/pin Postgres files, this session: `OrganizationLiveGate.sql.test.ts`, `ScimConnectionGate.sql.test.ts`, `OrganizationConnectionLifecycle.sql.test.ts`: `Test Files 3 passed (3)`, `Tests 6 passed | 2 expected fail (8)`, about 7 s.
- Quick: `npx tsc -b tsconfig.json && pnpm exec vitest run packages/organization packages/saml packages/scim packages/sql` (this session: `Test Files 100 passed | 7 skipped (107)`, `Tests 1824 passed | 26 skipped (1850)`, about 15 s). Full: `npx tsc -b tsconfig.json && pnpm test && pnpm test:bdd && pnpm circular && pnpm spec:verify:strict && pnpm check:error-tags && pnpm check:transactions && pnpm knip` (format as `10-VALIDATION.md`). `tsc -b` first (consumers resolve built `lib/`; it ran clean this session).

### Q11. Security-relevant risks (see Security Domain for the threat table)

Deadlock (availability) is the main one; findings F2 and F5 are existing exposure not caused by the gate. Starvation: a queued exclusive D blocks later shared requests (fair queue), so a stream of writers cannot starve D, and writers wait only for D's own transaction. A slow gated unit delays D and, behind D, that organization's new writers; units contain no IO and no veto hook except the nested SCIM cases (Pitfall 5). Gate bypass: an insert path left ungated; mitigated by the census cross-check script plus per-kind race tests. Suspension: the in-lock re-check refuses a suspended organization; a write already past it may complete (documented). Uniform refusal: the in-lock refusal must be the same answer as the early check so gone and suspended stay indistinguishable (MTI-009).

### Anti-Patterns to Avoid
- **Gate inside `*Records.create`:** it would sit beneath `organization_team:org:<id>` (team create) or inside an outer SCIM/SignUp transaction; the gate must be the unit's first lock.
- **Wrapping `SignUp.createWith` or a whole SCIM unit in the gate:** puts `BeforeAddMember` and every later hook under the lock.
- **Taking the gate exclusively and then calling gated code, or a child write followed by deletion in one unit:** shared-to-exclusive upgrade deadlocks.
- **A second transaction wrapper:** use `SqlStore` primitives and `SqlTransaction.transactional`; `check:transactions` rejects a bare `sql.withTransaction`.
- **Reading liveness through `OrganizationDirectory` from the gate:** layer cycle (Directory uses `deletion`).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Transaction + advisory lock + SQLite no-op | A new `pg_advisory_*` wrapper | `SqlStore.atomically` / new `SqlStore.atomicallyShared` | One place for the dialect branch and unit-of-work lanes |
| Lock-waiter detection in tests | Per-file copies | One `waitForAdvisoryWaiter` in `@awthaq/test` | Two divergent copies already exist |
| Forcing an interleaving | `pg_sleep` margins or timers | `Rendezvous` (hook gap) and advisory-waiter polling (gate held) | Deterministic by what each session waits on |
| Holding the deleter in its transaction | A new trigger helper per file | `OrganizationDeletion.contribute` latch (all backends) or the F-04-01 latch trigger (Postgres) | Existing, tested patterns |
| Refusal answers | A new public error | One internal `OrganizationLiveGate/Gone` mapped per surface | Keeps wire answers byte-identical |
| Deadlock avoidance | `SERIALIZABLE`, `FOR UPDATE`, FKs | Lock order, gate first | Out of scope by ADR-EA-004/041 |

**Key insight:** the invariant is cross-row and cross-table, so only an ordering discipline (one outermost lock) plus a post-lock re-check closes it under READ COMMITTED; none of the shortcuts the ADR rejects work.

## Common Pitfalls

### Pitfall 1: Gate not outermost
**What goes wrong:** a unit takes a per-store lock or a row lock, then requests the gate; D (holding the gate exclusively) waits on the unit's row and the unit waits on the gate: 40P01 deadlock, surfacing as `StoreUnavailable`.
**How to avoid:** acquire at the unit's outermost point (inventory G1-G13); the census script asserts each gated site calls `liveGate.child`.
**Warning signs:** `StoreUnavailable` in a race, a deadlock log line.

### Pitfall 2: Outage answers shift
**What goes wrong:** gate maps `SqlError` to `StoreUnavailable` where the site used to `die` (Teams, accept, Directory delete, applyRoster).
**How to avoid:** leave `SqlError` in the gate's channel and keep each site's existing `catchTag("SqlError", …)` (Q1).

### Pitfall 3: Pins that wait on the old lock
**What goes wrong:** `ScimConnectionGate.sql.test.ts:146` and `OrganizationConnectionLifecycle.sql.test.ts:344` wait 10 s for a waiter on the claim key that never appears (the create now blocks on the gate first) and die with a timeout.
**How to avoid:** re-point both waiters to `organization_live:org:<id>` (ShareLock) in the gate commit, as a recorded pin change.

### Pitfall 4: Wrapping too much
**What goes wrong:** `memberSystem.add`'s `BeforeAddMember`, mail sending, or `limitsOf` reads end up under the lock.
**How to avoid:** gate only the record write (G1, G4, G5, G7) or the existing transaction block (G2, G6, G8, G9, G10); mail and events stay after.

### Pitfall 5: Nested units hold the gate to the outermost commit
**What goes wrong:** SCIM `applyGroupChanges` (`Scim.ts:1480`) runs `applyRoster` (gate taken) then `renameGroup` (`BeforeUpdateTeam` veto, `OrganizationTeams.ts:477-494`) and observe hooks in the same outer transaction; SCIM user create runs `AfterAddMember` (`OrganizationMembers.ts:250`) inside `createWith`. These hooks run under G(S) (today the group case holds no advisory key, the member case holds `organization_membership:org:<id>`).
**How to avoid:** either reorder `applyGroupChanges` so veto hooks run before the first gated write, or record the exception in the ADR (Open Question 3). Do not claim "no hook under any lock" for nested units.

### Pitfall 6: Test fixtures that never create the organization
**What goes wrong:** `TenancyWorld.ts:282` and `OrganizationConnections.test.ts:67` stub `findActive` as "active for any id"; a real gate refuses ids that are not rows.
**How to avoid:** give those fixtures a gate stub (`OrganizationLiveGate.of({ child: () => (e) => e, deletion: () => (e) => e })`), as they already stub Directory.

### Pitfall 7: `it.effect` with waiter polling
**What goes wrong:** `it.effect` runs under `TestClock`; `Schedule.spaced` and `Effect.timeout` never fire (`OrganizationLiveGate.sql.test.ts` comment). Waiter-based cases need `it.live` and a Vitest `timeout` option.

### Pitfall 8: Stale lock inventory
`08-lock-sites-check.sh` reports `missing=3` now; the ADR commit must refresh line numbers or the strict spec check's "enforcement cells vs tree" may cite wrong paths.

## Findings for the census (LIVE-04 "findings", not in scope unless the planner says so)

- **F1 ungated child-ish writes:** `saml_sp_key`, `saml_session`, `organization_active_context`, standalone `scim_resource` (deferred by decision). `saml_sp_key` is written right after `lifecycle.create` returns (`SamlConnections.ts` `ensureSigningKey`) so it can orphan against a deletion landing in between.
- **F2 `removeTeam` vs deletion deadlock (`[ASSUMED]`):** `TeamRecords.removeTeam` (`:1186-1210`) deletes the team row, then its memberships, then closures; `removeAllTeamsForOrganization` (`:1212-1228`) deletes memberships, closures, then teams. With at least one member, the remove holds the team row and waits for membership rows D deleted; D waits for the team row: cycle. Pre-existing; exempt operations "cannot orphan" is not "cannot deadlock". Options: record only, reorder `removeTeam` to memberships, closure, team, or gate it shared. Recommend record (plus reorder if the planner wants zero exposure).
- **F3 team `move` writes closure rows** (`TeamRecords.ts:1071`): a derived-table insert racing D's closure delete can leave closure rows; decision needed (gate `move` or record). Recommend record unless gating is judged cheap.
- **F4 team-member add vs deletion is an orphan, not a deadlock** (A4): fixed by G7.
- **F5 account erasure vs deletion deadlock (`[ASSUMED]`):** erasure runs sequentially `removeUserFromAllTeams` (team_membership then team row), `deleteAllByUser` (membership), active context, invitations (`OrganizationPersonalData.ts:44-52`); D deletes membership first. Opposite order on team_membership vs membership rows. Also opposite to `OrganizationMembers.remove` (membership first). Pre-existing, cross-organization (cannot take per-organization gates); a reorder (membership first) would align all three.
- **F6 applyRoster remove-only** and `setRoles` paths surface a defect `vanished(...)` (`OrganizationTeams.ts:719-728`) if D wins; exempt, answer unchanged.
- **F7** the stale draft facts listed in the Summary (SCIM `atomically`, inventory lines).

## Code Examples

### Shared twin (decided shape; follows the verbatim `atomically` at `packages/sql/src/SqlStore.ts:65-76`)
```ts
export const atomicallyShared =
  (sql: SqlClient.SqlClient, key: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    SqlTransaction.transactional(sql)(
      Effect.andThen(
        sql.onDialectOrElse({
          pg: () => Effect.asVoid(sql`SELECT pg_advisory_xact_lock_shared(hashtextextended(${key}, 0))`),
          orElse: () => Effect.void,
        }),
        effect,
      ),
    );
```
(Draft decision 10, verbatim key text: `organization_live:org:<id>`, "hashed the same way for both modes".)

### Records primitive (proposed)
```ts
const liveKey = (id: string) => `organization_live:org:${id}`;
const withLive = (id: string) => <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  SqlStore.atomicallyShared(sql, liveKey(id))(
    findByIdQuery(id).pipe(
      Effect.flatMap(Option.match({
        onNone: () => Effect.fail(new OrganizationRecordNotLive({ id })),
        onSome: (row) => row.suspendedAt == null ? effect : Effect.fail(new OrganizationRecordNotLive({ id })),
      })),
    ),
  );
const withDeletion = (id: string) => SqlStore.atomically(sql, liveKey(id));
```

### Team create after the move (proposed)
```ts
const teamId = yield* random.uuidV7();
for (const userId of initial) {
  yield* HookPoint.aborted(OrganizationHooks.BeforeAddTeamMember)(
    beforeAddTeamMember.run({ actor, organizationId, teamId, userId, role: DEFAULT_TEAM_ROLE }),
  );
}
const { team, attached } = yield* liveGate.child(organizationId)(
  Effect.gen(function* () { /* createTeam({ id: teamId, … }), addTeamMember*, findTeamById, attach */ }),
).pipe(
  Effect.catchTag("OrganizationLiveGate/Gone", () => Effect.fail(new OrganizationErrors.OrganizationNotFound())),
  Effect.catchTag("SqlError", Effect.die),
);
```

### Race case skeleton, gate held (Postgres, `it.live`)
```ts
const key = `organization_live:org:${org.id}`;
const deleting = yield* Effect.forkChild(Effect.exit(directory.delete(actor, { organizationId: org.id })));
yield* waitForAdvisoryWaiter(LATCH_KEY);                  // D parked (latch trigger) or its contribution awaiting
const creating = yield* Effect.forkChild(Effect.exit(members.add(/* … */)));
yield* waitForAdvisoryWaiter(key, { mode: "shared" });    // create blocked at the gate
yield* latch.release;
assert.deepStrictEqual({ delete: outcome(yield* Fiber.join(deleting)), create: outcome(yield* Fiber.join(creating)), childRows, orgRows },
  { delete: "ok", create: "OrganizationNotFound", childRows: 0, orgRows: 0 });
```

## State of the Art

| Old Approach | Current Approach | Impact |
|--------------|------------------|--------|
| Lifecycle-only in-lock re-check under the claim lock (`:308`) | One gate first, then claim lock, then per-store keys | One re-check for all child kinds; the lifecycle loses its post-claim `requireActive` |
| SCIM borrowing the lifecycle with `domains: []` | SCIM calls the gate directly | No fake protocol, no claim lock for SCIM |

**Deprecated/outdated:** the ADR draft's "SCIM provisioning units: plain `withTransaction` around `members.add`/`setRoles`"; its `DomainClaims` line numbers.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `removeTeam` vs organization deletion can deadlock (reasoned from statement order, `TeamRecords.ts:1186-1228`) | Findings F2 | If wrong, no exposure; if right, a race test touching team remove could see `StoreUnavailable` |
| A2 | Account erasure vs deletion can deadlock (statement order) | F5 | Same |
| A3 | Team-member add vs deletion orphans silently rather than deadlocking | Q4 point 9, F4 | A red test may show a deadlock instead; the gate fixes either |
| A4 | `moveTeam` can leave closure rows against a racing delete | F3 | Census wording only |
| A5 | `pg_locks.mode` of a waiting shared advisory request is `ShareLock` (from PG source, no live probe) | Q7 | Waiter helper mode filter; verify in the helper's own test |
| A6 | A rolled-back savepoint releases advisory xact locks taken inside it | Q2 | Only affects nested failure paths; table-lock doc is explicit, advisory doc silent |
| A7 | Hash collision on `hashtextextended` is negligible (about 2^-64) and only adds serialization | Q4 point 10 | Spurious blocking |
| A8 | An outer SignUp/SCIM transaction holds no lock D waits on, so nested G3 cannot deadlock | Q4 | If wrong, a deadlock in SCIM provisioning race |
| A9 | The advisory path honors the lock-manager FIFO rule cited from the lmgr README (A2 in the draft) | Q8 | Starvation properties; the race test will confirm |
| A10 | Lifecycle `remove` holds only C(o) and its own connection row (no cycle with D) | Q4 point 7 | Deadlock between remove and delete |

## Open Questions

1. **Exempt operations that can deadlock with D (F2, F5).** Known: reasoned only. Unclear: whether to fix. Recommendation: record in the census as findings; optionally reorder `removeTeam`'s statements (smallest change). Needs a planner/user call because CONTEXT's exempt list is locked.
2. **Team `move` closure rows (F3).** Recommendation: record; gating it is a one-line change if wanted.
3. **SCIM group patch/replace and user create run hooks under the gate (Pitfall 5).** Options: reorder `applyGroupChanges` (rename veto before roster write; spec 30-scim.md `:227` describes the old memory-only order) or record a nested-unit exception in ADR text. Recommendation: record the exception and reorder only if the planner wants the stricter claim.
4. **Primitive placement (records method vs ninth store).** Recommendation: two methods on `OrganizationRecords` (Q1). Alternative costs a new contract suite.
5. **`applyRoster` with only removes:** gate the whole unit (recommended, one transaction) or only when `toAdd` is non-empty.
6. **`SqlError` mapping at the gate:** recommended pass-through (no behavior change). Alternative: map to `StoreUnavailable` inside the gate (matches ADR-EA-028 "a failed COMMIT is a 503" but changes four defect sites).
7. **In-lock refusal on connection update** answers `protocol.refuse(GONE)` (same as the early check); today a race there ends as the connection write failing NotFound with claims released. Recommendation: `refuse(GONE)`.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Docker | `pnpm test:pg` | yes | 29.1.3 | none (CI Postgres confirmation is open: no git remote) |
| `postgres:16` image (Debian) | LIVE-03 | yes (ran this session; PG 16.16 per Phase 8) | 16 | — |
| Node / pnpm | all | yes | v26.13.0 / 11.20.0 | — |
| Free port 55435 | test-pg script | yes (ran) | — | other `AWTHAQ_TEST_PG_PORT`; never use 55432/55433/5000/59000 (`dawa-*`) |
| `gsd-tools` seams (`research-plan`, `package-legitimacy`) | research tooling | not run | — | official docs fetched directly; no packages involved |

**Missing dependencies with no fallback:** none for planning. Hosted CI confirmation remains open as in Phases 8 and 10.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.0.2 + `@effect/vitest`; `RecordsContract` suites on memory, SQLite, Postgres; BDD in `features/` |
| Config file | root `vitest.config.ts` |
| Quick run command | `npx tsc -b tsconfig.json && pnpm exec vitest run packages/organization packages/saml packages/scim packages/sql` (baseline: 107 files, 1824 passed, 26 skipped, about 15 s) |
| Postgres command | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <file>` |
| Full suite command | `npx tsc -b tsconfig.json && pnpm test && pnpm test:bdd && pnpm circular && pnpm spec:verify:strict && pnpm check:error-tags && pnpm check:transactions && pnpm knip`, plus `pnpm test:pg` x3 |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| LIVE-01 | `atomicallyShared`: two shared holders do not wait; shared blocks exclusive and the reverse; held to outermost end; failure releases; no-op on SQLite | integration (SQLite + PG) | `pnpm exec vitest run packages/sql/test/SqlStore.test.ts` and the PG command on it | add to existing `SqlStore.test.ts` (`:101+` atomically suite) Wave 0 |
| LIVE-01 | `OrganizationLiveGate.child` refuses gone and suspended with `OrganizationLiveGate/Gone`, runs effect when live; `deletion` runs effect | unit (memory, SQLite) | `pnpm exec vitest run packages/organization/test/OrganizationLiveGate.test.ts` | no, Wave 0 |
| LIVE-01 | Each gated kind refuses in-lock with its surface's answer, same as the early check (G1-G13) | hook-gap cases, memory/SQLite/PG | `pnpm exec vitest run packages/organization/test/OrganizationLiveGate.sql.test.ts` (un-skipped for SQLite) and PG command | extend existing file, Wave 0 |
| LIVE-01 | `OrganizationRecords.withLive/withDeletion` contract verdict and tenancy classification | contract | `pnpm exec vitest run packages/organization/test/Contract.test.ts` | edit `contract/OrganizationRecords.ts` |
| LIVE-01 | Ten exposed system modules | unit | `pnpm exec vitest run packages/organization/test/AuthComposition.test.ts` | edit `:48-64` (own commit, reason) |
| LIVE-02 | SCIM create refuses unknown/suspended alike, stores nothing, token authenticates | unit memory + SQL | `pnpm exec vitest run packages/scim/test/ScimConnectionGate.test.ts` | yes, unedited |
| LIVE-02 | `scimProtocol` and lifecycle import gone from `ScimConnections.ts` | static check | `! grep -nE "scimProtocol\|OrganizationConnectionLifecycle" packages/scim/src/ScimConnections.ts` | command only |
| LIVE-02/03 | SCIM create vs deletion (gate-held), shared waiter | PG `it.live` | PG command on `packages/scim/test/ScimConnectionGate.sql.test.ts` | yes; waiter re-pointed (pin change) |
| LIVE-03 | Per-kind races, both interleavings, exact counts, zero `StoreUnavailable`, no deadlock | PG | PG command on `OrganizationLiveGate.sql.test.ts`, `OrganizationConnectionLifecycle.sql.test.ts`, `ScimConnectionGate.sql.test.ts` | extend, Wave 0 |
| LIVE-03 | Three consecutive full-parallel runs | PG full | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` x3 | record each summary in the phase verification |
| LIVE-03 | Shared helper detects shared vs exclusive waiters | PG | PG command on a new `packages/test/test/Rendezvous.waitForAdvisoryWaiter.test.ts` (or in `SqlStore.test.ts`) | no, Wave 0 |
| LIVE-04 | Census complete: each `INSERT INTO organization_*|saml_connection|scim_connection|scim_resource|saml_sp_key|saml_session` site and each exempt operation listed; each gated site calls `liveGate.child` | script | `bash .planning/phases/11-live-organization-write-gate/11-census-check.sh` | no, Wave 0 |
| LIVE-04 | Refusal answers and early check unchanged | existing pins unedited | `pnpm exec vitest run packages/organization/test/OrganizationMembers.test.ts packages/organization/test/OrganizationTeams.test.ts packages/organization/test/OrganizationInvitations.test.ts packages/organization/test/OrganizationRoles.test.ts packages/organization/test/ConnectionLifecyclePins.test.ts packages/saml/test/SamlLifecyclePins.test.ts packages/scim` | yes |
| LIVE-04 | ADR-EA-041 1.8, ADR-EA-040 1.5, BEH-EA-237/287/246 revisions, traceability | spec | `pnpm spec:verify:strict` (baseline 32 PASS) | edits |
| LIVE-04 | Roster veto precedes the transaction; a tap cannot read the team | unit | `pnpm exec vitest run packages/organization/test/OrganizationTeams.test.ts` | add one case |
| LIVE-05 | Finding recorded: shrink not taken, BASE-02 red on both cases | doc check | `grep -n "shrink" .planning/phases/11-live-organization-write-gate/*-SUMMARY.md .planning/REQUIREMENTS.md` | at phase close |

### Sampling Rate
- **Per task commit:** the task's file(s) with `npx tsc -b tsconfig.json` first, or the quick command.
- **Per wave merge:** quick command plus the PG command on `SqlStore.test.ts`, the three race files and `Contract.test.ts`; `pnpm test` and `pnpm test:bdd` at the wave that touches system modules and fixtures.
- **Phase gate:** full suite green, spec strict green, three consecutive `pnpm test:pg` summaries recorded ("CI confirmation open": no git remote).
- **Max feedback latency:** about 120 s.

### Wave 0 Gaps
- [ ] `waitForAdvisoryWaiter` (with `mode`, `waiters`) in `packages/test/src/Rendezvous.ts`, its own PG test, replacing the two file-local copies (re-point in the same pin-change commits).
- [ ] Red/held race cases for every kind in G1-G8 (hook-gap where a hook exists) committed before any `src` change, `it.effect.fails` with the LIVE-03 comment; accept and connection kinds as gate-held, green-only where red-first is not feasible.
- [ ] `SqlStore.atomicallyShared` cases in `SqlStore.test.ts`.
- [ ] `11-census-check.sh` and `11-CENSUS.md` skeleton (exempt list above seeded).
- [ ] Fixture adaptations (`TenancyWorld.ts`, `OrganizationConnections.test.ts`, `OrganizationConnectionLifecycle.test.ts:449`) once the lifecycle requires the gate (commit with the lifecycle change, not before).
- [ ] Re-run/refresh `08-lock-sites-check.sh` inventory for the ADR commit.

## Security Domain

`security_enforcement` is not set to false in `.planning/config.json` (file has only `workflow` keys), so it is enabled.

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|------------------|
| V2 Authentication | no (SCIM bearer auth unchanged: `findActive` -> generic 401) | existing |
| V3 Session Management | no | — |
| V4 Access Control | yes: tenant liveness; a suspended or deleted organization must accept no child write | gate re-check; uniform refusal (MTI-009) |
| V5 Input Validation | no new input; ids are service-generated | existing schemas |
| V6 Cryptography | no (SCIM token hashing stays in `prepare`, outside the lock) | existing `SecretHash` |
| V11 Business Logic (race conditions) | yes | advisory gate plus post-lock re-check under READ COMMITTED |

### Known Threat Patterns
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Orphan child rows in a deleted organization (data integrity, later tenant reuse of ids is unlikely but orphans keep PII) | Tampering | Gate G1-G13; census script for bypass |
| Lock-order deadlock surfacing as `StoreUnavailable` (availability) | DoS | Gate first, ascending keys, no upgrade; proof in Q4; F2/F5 recorded |
| Starvation of deletion by writers, or of writers behind a queued deletion | DoS | FIFO lock queue (lmgr README); units hold the gate only for the write |
| A slow unit (or nested SCIM hook) holding the shared gate | DoS | No IO or veto hook in gate-opened units; SCIM nested exception recorded (Pitfall 5) |
| Gate bypass: an insert path left ungated, or a future plugin writing org rows | Tampering | Census + `11-census-check.sh`; docs/plugin-authoring.md sentence; `OrganizationLiveGate` exposed for plugins |
| Distinguishing a gone from a suspended organization through a different in-lock answer | Information disclosure | In-lock refusal maps to the surface's early-check answer; pins unedited; gate tag internal (never on the wire) |
| `hashtextextended` key collision between organizations | DoS (spurious serialization) | Negligible; collision only adds waiting |
| Suspension race: a write already past the re-check completes | Tampering (accepted) | Documented decision: orphan fix only, no suspension lock |
| Secrets or tokens under the lock | Information disclosure | SCIM token generation/hash stays in `prepare`, before the gate |

## Sources

### Primary (HIGH confidence)
- In-repo files read this session (paths and lines cited inline): `SqlStore.ts`, `SqlTransaction.ts`, `OrganizationConnectionLifecycle.ts`, `OrganizationDirectory.ts`, `OrganizationMembers.ts`, `OrganizationInvitations.ts`, `OrganizationTeams.ts`, `OrganizationRoles.ts`, `OrganizationSystem.ts`, `Organization.ts`, `TeamRecords.ts`, `MembershipRecords.ts`, `InvitationRecords.ts`, `OrgRoleRecords.ts`, `DomainClaims.ts`, `OrganizationRecords.ts`, `OrganizationDeletion.ts`, `OrganizationPersonalData.ts`, `ScimConnections.ts`, `Scim.ts`, `SignUp.ts`, `OrganizationLiveGate.sql.test.ts`, `ScimConnectionGate.sql.test.ts`, `OrganizationConnectionLifecycle.sql.test.ts`, `Rendezvous.ts`, `test-pg.sh`, spec documents, Phase 8 draft and go/no-go.
- `effect@4.1.2` `dist/sql/SqlClient.js:268-316` (savepoint nesting).
- PostgreSQL 16 docs: https://www.postgresql.org/docs/16/functions-admin.html, https://www.postgresql.org/docs/16/explicit-locking.html (§13.3.4, §13.3.5), https://www.postgresql.org/docs/16/view-pg-locks.html.

### Secondary (MEDIUM confidence)
- PostgreSQL REL_16_STABLE sources on GitHub: `src/backend/storage/lmgr/README` (grant and queue rules), `src/backend/utils/adt/lockfuncs.c` (lines 734, 767: Exclusive/Share modes).

### Tertiary (LOW confidence)
- Reasoned deadlock and orphan candidates (A1-A4, A8, A10), no live reproduction.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH (no new packages; primitives read in source)
- Architecture and placement: HIGH for inventory and orders (read), MEDIUM for the records-primitive placement (design recommendation)
- PostgreSQL semantics: MEDIUM (docs and source; no live probe)
- Pitfalls and findings: MEDIUM (F2, F5, A4 reasoned, not measured)

**Research date:** 2026-12-02
**Valid until:** 2026-12-30 (code on `gsd/phase-11` moves with Phase 10 merge; re-check line numbers before editing)

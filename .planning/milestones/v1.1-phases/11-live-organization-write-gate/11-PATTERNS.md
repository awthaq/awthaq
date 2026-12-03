# Phase 11: Live-organization write gate - Pattern Map

**Mapped:** 2026-12-02
**Files analyzed:** 16 (new/modified)
**Analogs found:** 15 / 16 (all analog paths are git-tracked `packages/*/src|test`, no mirror paths)

Line numbers for gated-unit call sites are the ones in 11-RESEARCH.md Q3 (verified against HEAD this session where excerpted below). Where an excerpt exists here, it was read this session.

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `packages/sql/src/SqlStore.ts` (+`atomicallyShared`) | utility (lock primitive) | transform / transaction | same file `atomically` `:65-76` | exact |
| `packages/organization/src/OrganizationRecords.ts` (+`withLive`, `withDeletion`) | model/records (memory + SQL twins) | CRUD + lock | same file `layerSql` `:303-470`, `MembershipRecords.ts:570-596` (`SqlStore.atomically` use) | exact |
| `packages/organization/src/OrganizationLiveGate.ts` (NEW) | service (exposed system module) | request-response | `packages/organization/src/OrganizationConnectionLifecycle.ts:187-205` (Context.Service + Layer.effect) | role-match |
| `packages/organization/src/OrganizationSystem.ts` | config (services/layer lists) | - | itself `:23-48` | exact |
| `packages/organization/src/index.ts` | config (barrel) | - | existing `export * as Organization...` lines | exact |
| `packages/organization/src/OrganizationConnectionLifecycle.ts` | service | request-response / tx | itself `unit` `:261-290`, `create` `:292-313`, `update` `:315-333` | exact |
| `packages/organization/src/OrganizationDirectory.ts` (delete) | service | tx | itself `:338-372` | exact |
| `packages/organization/src/OrganizationTeams.ts` (create, addMember, applyRoster) | service | tx | itself `:362-443` | exact |
| `packages/organization/src/OrganizationMembers.ts`, `OrganizationInvitations.ts`, `OrganizationRoles.ts` | service | CRUD | themselves (G1, G2, G4, G5 in RESEARCH Q3) | exact |
| `packages/organization/src/TeamRecords.ts` (`createTeam` optional `id`) | records | CRUD | itself `:299-303` (memory), `:1020-1022` (SQL) id generation | exact |
| `packages/scim/src/ScimConnections.ts` (drop `scimProtocol`, call gate) | service | request-response | itself `:40-62`, `:110-143` | exact |
| `packages/test/src/Rendezvous.ts` (+`waitForAdvisoryWaiter`) | test utility | polling | `packages/scim/test/ScimConnectionGate.sql.test.ts:96-117` (file-local copy being moved) | exact |
| `packages/organization/test/OrganizationLiveGate.sql.test.ts` (flip + extend), new `OrganizationLiveGate.test.ts` | test | race / event-driven | itself (held `it.effect.fails`), `OrganizationConnectionLifecycle.sql.test.ts` | exact |
| `packages/scim/test/ScimConnectionGate.sql.test.ts`, `OrganizationConnectionLifecycle.sql.test.ts:344` (re-point waiter) | test (pin change) | race | themselves | exact |
| `packages/sql/test/SqlStore.test.ts` (+shared twin cases) | test | transaction | itself `:183` (nested lock pin) | exact |
| `.planning/phases/11-*/11-CENSUS.md`, `11-census-check.sh` | doc + script | batch | `.planning/phases/08-baseline-and-go-no-go-measurements/08-lock-sites-check.sh`, `08-ADR-EA-041-DRAFT.md` | role-match |

Spec/changeset/doc files (ADR-EA-041 Rev 1.8, ADR-EA-040 note 1.5, BEH docs, traceability, `.changeset/*.md`) follow the precedents named in RESEARCH Q9 and Q5 (`.changeset/scim-connection-gate.md`); no code excerpts needed.

## Pattern Assignments

### `packages/sql/src/SqlStore.ts` (utility, transaction)

**Analog:** same file, `atomically` (lines 65-76). Copy verbatim, change only the SQL function name and the doc comment.

```typescript
export const atomically =
  (sql: SqlClient.SqlClient, key: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    SqlTransaction.transactional(sql)(
      Effect.andThen(
        sql.onDialectOrElse({
          pg: () => Effect.asVoid(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`),
          orElse: () => Effect.void,
        }),
        effect,
      ),
    );
```
New `atomicallyShared`: `pg_advisory_xact_lock_shared(hashtextextended(${key}, 0))`. No second transaction wrapper (`check:transactions`). Doc comment style: "Plan N (ADR-EA-041 decision 10) ...", note SQLite no-op.

---

### `packages/organization/src/OrganizationRecords.ts` (records, lock + re-check)

**Analog:** `MembershipRecords.ts:570-596` for the `SqlStore.atomically(sql, key)(Effect.gen(...))` shape; own `layerSql` for the query and error style.

**SQL twin conventions** (`OrganizationRecords.ts:303-330`): `const sql = yield* SqlClient.SqlClient;`, `unavailable = StoreFailure.labelled("OrganizationRecords")`, `findByIdQuery` already exists (`:331`), return object list at `:459-468` gets `withLive`, `withDeletion`.

**Core pattern** (RESEARCH "Records primitive (proposed)"):
```typescript
const liveKey = (id: string) => `organization_live:org:${id}`;
const withLive = (id: string) => <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  SqlStore.atomicallyShared(sql, liveKey(id))(
    findByIdQuery(id).pipe(Effect.flatMap(Option.match({
      onNone: () => Effect.fail(new OrganizationRecordNotLive({ id })),
      onSome: (row) => row.suspendedAt == null ? effect : Effect.fail(new OrganizationRecordNotLive({ id })),
    }))),
  );
const withDeletion = (id: string) => SqlStore.atomically(sql, liveKey(id));
```
Careful: the proposed snippet runs `effect` only as the `onSome` value inside the match; make sure the effect (not just the check) is what `atomicallyShared` wraps, and that `SqlError` is mapped consistently (`unavailable(...)` for the lookup).

**Error class pattern** (`:75-82`): `export class OrganizationRecordNotLive extends Data.TaggedError("OrganizationRecordNotLive")<{ readonly id: string }> {}` beside `OrganizationRecordNotFound`; add to `OrganizationRecordsShape` (`:83`). Memory twin (`layerMemory` `:157`, `findById` `:191`): re-check only via `Ref` state read, no lock.

Side cost: one `RecordsContract` verdict and one `TenantConformance` classification in `packages/organization/test/contract/OrganizationRecords.ts` (RESEARCH Q1).

---

### `packages/organization/src/OrganizationLiveGate.ts` (NEW, exposed service)

**Analog:** `OrganizationConnectionLifecycle.ts:187-205`:
```typescript
export class OrganizationConnectionLifecycle extends Context.Service<
  OrganizationConnectionLifecycle,
  OrganizationConnectionLifecycleShape
>()("awthaq/plugin/organization/ConnectionLifecycle") {
  static readonly layer = Layer.effect(
    OrganizationConnectionLifecycle,
    Effect.gen(function* () {
      const claims = yield* DomainClaims.DomainClaims;
      ...
```
Use key `"awthaq/plugin/organization/LiveGate"`; `Layer.effect` over `OrganizationRecords` only (no Directory dependency: cycle). Internal tag `Data.TaggedError("OrganizationLiveGate/Gone")` (service-prefixed per `check:error-tags`, precedent `"MembershipRecords/LimitReached"`). Shape and mapping in RESEARCH Q1 ("Recommended shape"); map `OrganizationRecordNotLive` to `OrganizationGone`, leave `SqlError` in the channel.

---

### `packages/organization/src/OrganizationSystem.ts` (config)

**Analog:** itself, lines 23-48. Add `OrganizationLiveGate.OrganizationLiveGate` to `services` (`:23-33`) and `Layer.provideMerge(OrganizationLiveGate.OrganizationLiveGate.layer)` last in the chain (`:45-47`, beneath Directory):
```typescript
).pipe(
  Layer.provideMerge(OrganizationAuthority.OrganizationAuthority.layer),
  Layer.provideMerge(OrganizationDirectory.OrganizationDirectory.layer),
  Layer.provideMerge(OrganizationDeletion.OrganizationDeletion.layer),
);
```
Update `packages/organization/test/AuthComposition.test.ts:48-64` ("nine" to ten, key `awthaq/plugin/organization/LiveGate`). Export from `index.ts`.

---

### `OrganizationConnectionLifecycle.ts` (G9, G10)

**Analog:** itself. Current `unit` (`:261-290`) uses `transaction.withTransaction(...).pipe(Effect.catchTag("SqlError", StoreFailure.storeUnavailable(label)))`; `create` (`:292-313`) has early `requireActive` at `:298` (keep) and the in-lock one at `:308` (delete, gate precedes claim):
```typescript
Effect.gen(function* () {
  yield* claim(protocol, organizationId, connectionId, domains);
  // Under the organization lock the claim took: a deletion that committed meanwhile is seen here.
  yield* requireActive(protocol, organizationId);
  return yield* write;
}),
```
Replace `transaction.withTransaction(body...)` by `liveGate.child(organizationId)(body...)` for create and for update-with-domains, and map `OrganizationLiveGate/Gone` to `protocol.refuse(GONE)` (`GONE` at `:95`). Keep the `onError` compensation and the `SqlError` -> `storeUnavailable(label)` mapping. Update-without-domains (`:323`) stays ungated. Fixtures that stub Directory need a gate stub: `TenancyWorld.ts:267-300`, `OrganizationConnections.test.ts:67`, `OrganizationConnectionLifecycle.test.ts:449`.

---

### `OrganizationDirectory.ts` delete (deletion gate)

**Analog:** itself, lines 338-372. Wrap the `sqlTransaction.withTransaction(Effect.gen(...))` in `liveGate.deletion(organizationId)(...)` (exclusive, first lock); keep early `requireActive`, `BeforeDeleteOrganization` veto and `contributions` read before it, events after. Keep `.pipe(Effect.catchTag("SqlError", Effect.die))` and the `OrganizationRecordNotFound` -> `OrganizationNotFound` catch on `orgs.delete`.

---

### `OrganizationTeams.ts` create (G6, roster veto move)

**Analog:** itself, `:362-443`. Today: `gate(organizationId)` (local helper; do not rename), early checks, `BeforeCreateTeam`, then `sqlTransaction.withTransaction` containing `createTeam`, per-member `BeforeAddTeamMember` + `addTeamMember`, `findTeamById`, `options.attach`, `Effect.onError(() => Effect.ignore(teams.removeTeam(...)))`, then `.pipe(Effect.catchTag("SqlError", Effect.die))`. Target (RESEARCH Q5 "Team create after the move"):
```typescript
const teamId = yield* random.uuidV7();
for (const userId of initial) {
  yield* HookPoint.aborted(OrganizationHooks.BeforeAddTeamMember)(
    beforeAddTeamMember.run({ actor, organizationId, teamId, userId, role: DEFAULT_TEAM_ROLE }),
  );
}
const { team, attached } = yield* liveGate.child(organizationId)(Effect.gen(function* () { /* createTeam({ id: teamId, ... }), addTeamMember*, findTeamById, attach */ }))
  .pipe(
    Effect.catchTag("OrganizationLiveGate/Gone", () => Effect.fail(new OrganizationErrors.OrganizationNotFound())),
    Effect.catchTag("SqlError", Effect.die),
  );
```
Id source: `random = yield* SecureRandom.SecureRandom` as at `OrganizationInvitations.ts:192`. Keep the `catchTags` inside for `TeamRecordNotFound`, `"TeamRecords/LimitReached"`, `TeamMembershipRecordAlreadyExists`, `"TeamRecords/MemberLimitReached"`. Tests `OrganizationTeams.test.ts:222-270` and `:655-690` must stay green unedited. G7 (`:595-604`) and G8 (`:711-736`) wrap similarly; G8 keeps its existing `catchTag("SqlError", Effect.die)` at `:736`.

### `TeamRecords.ts` `createTeam`
Add optional `id?: string` to the input (`:123-129`); memory `:299-303` and SQL `:1020-1022` use `input.id ?? (yield* random.uuidV7())`.

---

### `OrganizationMembers.ts` G1, `OrganizationInvitations.ts` G2/G4, `OrganizationRoles.ts` G5

**Analog:** themselves, call sites per RESEARCH Q3 (`OrganizationMembers.ts:232-243`, `OrganizationInvitations.ts:441-458`, `:549-617`, `OrganizationRoles.ts:161`). Wrap only the record write (or the existing transaction block) with `liveGate.child(org)(...)`; single-statement sites add `Effect.catchTag("OrganizationLiveGate/Gone", ...)` to the surface's early-check error (`OrganizationNotFound`; accept: `InvitationNotFound`) and `StoreFailure.storeUnavailable("<Module>.<op>")` for `SqlError`. Hooks, mail, events stay outside. Do not touch the local `gate` helpers (`OrganizationTeams.ts:295`, `OrganizationRoles.ts:123`); name the binding `liveGate`.

---

### `packages/scim/src/ScimConnections.ts` (G11)

**Analog:** itself. Delete `scimProtocol` (`:54-62`) and the lifecycle import/yield (`:20`, `:114`). Current create shape:
```typescript
lifecycle.create(scimProtocol, input.organizationId, Effect.gen(function* () {
  const id = yield* random.uuidV7();
  const token = `${TOKEN_PREFIX}${Hmac.toHex(yield* random.randomBytes(32))}`;
  const tokenHash = yield* SecretHash.digest(hasher, token);
  return { connectionId: id, domains: [], write: records.createConnection({...}).pipe(Effect.map(...)) };
}))
```
Target: early active check (`directory.findActive`, already used `:163,183`) failing `invalid("the organization does not exist")`, then the same id/token/hash pieces, then `liveGate.child(org)(records.createConnection(...))` mapping `OrganizationLiveGate/Gone` to `invalid(GONE text)` and `SqlError` to `StoreFailure.storeUnavailable("ScimConnectionStore.create")`. Import the gate from `@awthaq/organization` root only (records boundary test forbids `/records`). `layerStore` requirement changes: needs a changeset line.

---

### `packages/test/src/Rendezvous.ts` + `waitForAdvisoryWaiter`

**Analog:** the file-local copy `packages/scim/test/ScimConnectionGate.sql.test.ts:96-117` (the other is `OrganizationConnectionLifecycle.sql.test.ts:179`). Move it, add options per RESEARCH Q7: `waitForAdvisoryWaiter(key, { mode?: "shared" | "exclusive"; waiters?: number })` adding `AND mode = 'ShareLock'|'ExclusiveLock'` and `n >= waiters`:
```typescript
const hash = typeof key === "string" ? sql`hashtextextended(${key}, 0)` : sql`${key}::bigint`;
... WHERE locktype = 'advisory' AND objsubid = 1 AND NOT granted
      AND classid::bigint = ((k.h >> 32) & 4294967295) AND objid::bigint = (k.h & 4294967295)
Effect.repeat({ until: (w) => w >= 1, schedule: Schedule.spaced("20 millis") }), Effect.timeout("10 seconds"), Effect.orDie
```
Needs `@effect/sql` imports in `@awthaq/test` (check its deps before moving; `SqlClient` is already used by `TestSql`). Cases that call it must be `it.live`. Verify mode names `ShareLock` (assumption A5) in the helper's own test.

---

### Race tests

**Analog:** `OrganizationLiveGate.sql.test.ts` (`describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)`, two `Rendezvous.make(2)` hook-gap cases under `it.effect.fails` to flip to `it.effect`), and for gate-held interleaving the `ScimConnectionGate.sql.test.ts` `it.live` shape plus RESEARCH Q7 "Race case skeleton". Write the SQLite twin without `skipIf` (runs on `:memory:` SQLite). Expected record: `{ create: "OrganizationNotFound", deleted: "ok", childRows: 0, orgRows: 0 }`.

---

## Shared Patterns

### Gate placement and error mapping
**Source:** RESEARCH Q1/Q3/Q4; applies to every gated call site. Gate is the unit's outermost lock; early check stays before veto hooks; map `"OrganizationLiveGate/Gone"` to the surface's existing early-check error; keep each site's existing `SqlError` handling (die at Teams/accept/Directory/applyRoster, `storeUnavailable(label)` at lifecycle/SCIM/single statements).

### Transactions
**Source:** `SqlTransaction.transactional` via `SqlStore` primitives only. Bare `sql.withTransaction` fails `pnpm check:transactions`. Nested units are savepoints; the lock lives to the outermost commit.

### Internal error tags
**Source:** `OrganizationMembers.ts:238` precedent `"MembershipRecords/LimitReached"`; `scripts/check-error-tags.mjs`.

### Test fixtures that never create the organization
`TenancyWorld.ts:267-300`, `OrganizationConnections.test.ts:67`: add stub `OrganizationLiveGate.of({ child: () => (e) => e, deletion: () => (e) => e })` (RESEARCH Pitfall 6).

## No Analog Found

| File | Role | Reason |
|---|---|---|
| `11-CENSUS.md` content (gated/exempt table with `file:line`) | doc | Phase 8 `08-ADR-EA-041-DRAFT.md` is the format analog only; the exempt seed table is in RESEARCH Q3. `11-census-check.sh` copies `08-lock-sites-check.sh` (currently `sites=17 missing=3`, stale lines) |

## Metadata

**Analog search scope:** `packages/sql/src`, `packages/organization/src`, `packages/scim/src|test`, `packages/test/src`, RESEARCH inventory.
**Not re-verified by this pass:** line numbers in RESEARCH Q3 for Members/Invitations/Roles/Teams addMember/applyRoster (taken from RESEARCH); excerpts for SqlStore, Lifecycle, Directory delete, Teams create, ScimConnections, waiter, Records were read this session.
**Pattern extraction date:** 2026-12-02

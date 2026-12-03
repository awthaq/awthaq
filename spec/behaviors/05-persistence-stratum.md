# The Persistence Stratum

> **Document Control**
>
> | Property | Value |
> |---|---|
> | Document ID | EFAUTH-BEH-05 |
> | Revision | 1.16 |
> | Effective Date | 2026-12-03 |
> | Status | Effective |
> | Author | awthaq Engineering |
> | Classification | Functional Specification |
> | Change History | 1.0 (2026-09-12): Initial release (CCR-EA-001) <br> 1.1 (2026-09-29): Replaced the pre-implementation banner with implementation pointers (DTWS-001, CCR-EA-006) <br> 1.2 (2026-10-13): the OHS-002 note names `SqlTransaction.transactional` (ADR-EA-037, plan 10 item 5) <br> 1.3 (2026-10-13): BEH-EA-324 (sealed columns) and BEH-EA-325 (plugin records fail with StoreUnavailable) (plan 05) <br> 1.4 (2026-10-13): BEH-EA-325: every first-party plugin records module is converted (plan 05 phase 11) <br> 1.5 (2026-10-14): BEH-EA-324: the legacy-AAD read is removed (ADR-EA-019 revision 1.2); an envelope under a retired key still re-seals, one under an old AAD spelling is `Unreadable` <br> 1.6 (2026-10-18): BEH-EA-034 names the canonical AADs and `Persistence.sql({ encryptPii })`; BEH-EA-324 covers core's six columns and the third treatment (a typed domain failure); BEH-EA-339 (a composition's sealed columns are swept as one list) (ADR-EA-019 revision 1.3, plan 17) <br> 1.7 (2026-10-18): BEH-EA-035 retitled: a core store adapter owns its statements over the ambient `SqlClient` and a multi-statement primitive opens one unit (no repository layer beneath the store ports); BEH-EA-036 retitled: no store port accepts an offset, `UserStore.listPage` is the keyset subject; BEH-EA-033/034/325 name the store adapters (ADR-EA-041 revision 1.3, plan 16) <br> 1.8 (2026-11-08): BEH-EA-039: the key-level ledger check is core's `Migrations.status`, shared by `awthaq migration apply` and the host composition's SQL mode; snapshot diffing and checksums stay a deferred CLI feature (plan 15) <br> 1.9 (2026-11-08): BEH-EA-341, a SQL host composition never serves a schema that is behind it (ADR-EA-044, plan 15) <br> 1.10 (2026-11-08): BEH-EA-034: the store contract runs on the sealed bundle (architecture plan 28) <br> 1.11 (2026-11-08): BEH-EA-325: a constraint failure is a domain conflict only through `StoreFailure.isUniqueViolation` (architecture plan 28) <br> 1.12 (2026-11-08): BEH-EA-035: a records operation that guards an invariant over several rows takes its scope's lock (`SqlStore.atomically`); a transaction alone is not atomicity under READ COMMITTED, and every record operation's verdict is stated in its `RecordsContract` suite (architecture plan 25) <br> 1.13 (2026-11-10): BEH-EA-036: every keyset listing normalises an in-process `limit` like `Users.list`; memory adapters compare ids by code unit (architecture plan 40) <br> 1.14 (2026-11-14): BEH-EA-036: one keyset module (`Keyset` in `@awthaq/ports`, `KeysetSql` in `@awthaq/sql`) owns the limit rule, the extra row and the next cursor for users, organizations and impersonation history; the requirement covers core store ports (organization membership offset paging is a deferred follow-up); id order is collation-stable for canonical ids; instants are whole milliseconds (architecture deepening batch 3, phase 3) <br> 1.15 (2026-12-02): BEH-EA-035: a record operation's lock is held to the outermost end only when its unit succeeds; a failed nested unit releases the lock it took at its savepoint (phase 11, review WR-01) <br> 1.16 (2026-12-03): BEH-EA-036: every Records listing declares its order once (`Keyset.Order` or `Keyset.Declaration`) and both adapters derive from it; a string key states `canonical` or `collation`; the verdict sentence names `list`; the `COLLATE "C"` fallback is withdrawn for listings and collation-defined keys are accepted as self-consistent (phase 13, ORD-01..ORD-05) |

---

> Implemented in `@awthaq/sql` (`Models.ts`, the store adapters `UserStoreSql`, `AccountStoreSql`, `SessionStoreSql`, `VerificationStoreSql`, `AuditLogStoreSql` and `CoreStoresSql.ts`, `CoreMigrations.ts`; tests `packages/sql/test` and `@awthaq/test`'s `StoreContract`, run against SQLite, libSQL and Postgres); the tests behind each behavior are mapped in [`spec/traceability.md`](../traceability.md) §5, and a behavior whose text differs from the shipped code carries an *Implementation* or *Deviation* note. The design was drawn from `archive/PRD.md` §12 and `research/10-schema-migrations.md`.

## BEH-EA-033: Every entity is a `Model.Class` with `Model.UuidV7Insert` ids

> **See:** [ADR-EA-004](../decisions/004-database-neutral-models.md)

```ts
class User extends Model.Class<User>("User")({
  id: Model.UuidV7Insert,
  email: Schema.String,
  emailVerified: Schema.Boolean,
  createdAt: Model.DateTimeInsert,
  updatedAt: Model.DateTimeUpdate
}) {}
```

```text
REQUIREMENT: `User`, `Account`, `Session`, and `VerificationToken` MUST each
             be declared as a `Model.Class`, with a `Model.UuidV7Insert` id
             assigned by the supplier, never accepted as client input on
             the ordinary creation path.
```

One declaration per field stays the rule, with one deliberate exception (TS-001, wayfinder ticket 29): the per-dialect *wire codec* of the boolean and DateTime columns. `node:sqlite` binds and returns booleans as `0 | 1` and timestamps as ISO strings, while `@effect/sql-pg` returns a JS `boolean`/`Date`, so `Models.makeModels(dialect)` builds the entities with `Schema.BooleanFromBit`/`DateTimeUtcFromString` (sqlite) or `Schema.Boolean`/`DateTimeUtcFromDate` (pg) in the database variants of exactly those columns. Every JSON variant is byte-identical across dialects. Each store adapter resolves the dialect once from the ambient `SqlClient` and builds its own `models`; the pg client's own codecs are never overridden, because that client is shared with the host application's tables. Record stores outside this package (admin, jwt, organization, passkey, migrate-better-auth) take the same codecs from `Models.dialectFields(dialect)`.

`archive/PRD.md` §12 fixes `Model.Class` as the one entity-definition mechanism, from which validation schemas, JSON variants, and repository helpers are all derived, rather than declared three separate times. `better-auth/01-core-domain/01-entities-and-invariants.md` §1 documents the same base-contract shape (an opaque, supplier-assigned `id`) as the invariant every one of better-auth's four core entities shares; awthaq's plan is to make that shared base a property of `Model.Class` itself rather than a convention each entity's author must repeat.

## BEH-EA-034: `Model.Sensitive` fields never appear in any JSON variant of an entity

```ts
class Account extends Model.Class<Account>("Account")({
  id: Model.UuidV7Insert,
  passwordHash: Model.Sensitive(Schema.String),
  accessToken: Model.Sensitive(Schema.NullOr(Schema.String))
}) {}
```

```text
REQUIREMENT: A field declared `Model.Sensitive` MUST be excluded from every
             derived JSON-encoding variant of its entity, so that no
             handler can accidentally serialize it into an HTTP response
             merely by returning the entity value.
```

The shipped `Account` model types its token columns as plain nullable strings, not `Schema.Redacted`: `Schema.Redacted`'s *encoded* form is itself a wrapped value and cannot be bound as a SQL parameter, so the store adapters cannot carry it. The boundary is deliberate (SMS-007): an adapter row holds the plaintext token in memory only transiently, the database holds AES-GCM ciphertext bound to the row and column through additional authenticated data (`ports/Encryption`; for a provider token the AAD is `accounts:<id>:<field>`, ADR-EA-019 decision 6), `Redacted` appears at the `Encryption` seam and again from core's domain records upward (`ProviderTokenSet.accessToken` is `Redacted<string>`), and JSON exclusion is guaranteed by `Model.Sensitive` regardless of the value's wrapper type.

The non-secret personal-data columns — `sessions.ipAddress`, `sessions.userAgent`, `users.metadata` — are plaintext by default and encrypted through the same `Encryption` port, with row-and-column AAD (`sessions:<id>:<field>`, `users:<id>:metadata`), when the composition chooses `Persistence.sql({ encryptPii: true })` (`UserStoreSql.layerSealedPii` and `SessionStoreSql.layerSealedPii`; CSG-006, option B). The choice is the layer, so the added `Encryption` requirement is a compile-time fact; `users.email` stays plaintext because it is the lookup and uniqueness key. These six columns are declared `SealedColumn`s (`CoreSealedColumns`) and follow BEH-EA-324. The store contract's `users` and `sessions` cases run on that sealed bundle as well as the plain one (`packages/test/test/StoreContract.sealed.test.ts`, SQLite and Postgres).

`archive/PRD.md` §12 and §18 both require this: "`Model.Sensitive` for hashes and secrets so they never appear in JSON variants," and separately, "contract tests assert no `Redacted` value reaches spans or events." `better-auth/01-core-domain/01-entities-and-invariants.md` §6.1 documents the analogous rule in better-auth's schema (`returned:false` on `password`, `accessToken`, `refreshToken`, `idToken`) as a per-field attribute a schema author must set correctly; awthaq's plan folds the same guarantee into `Model.Sensitive` so the exclusion is a type-level fact about the field, not an attribute that could be omitted.

## BEH-EA-035: A core store adapter owns its statements over the ambient `SqlClient`; a multi-statement primitive opens one unit, never the caller's boundary

```ts
const crud = yield* SqlModel.makeRepository(models.Session, { tableName: "sessions", spanPrefix: "Sessions", idColumn: "id" })
```

```text
REQUIREMENT: A core SQL store adapter MUST build its statements
             (`SqlModel.makeRepository` CRUD and `SqlSchema` queries) inside
             its own layer, over the ambient `SqlClient`, with no intermediate
             public service. A primitive that is one statement MUST NOT open a
             transaction; a primitive that is several statements MUST run
             them in one `SqlTransaction.transactional(sql)` unit, which is a
             savepoint inside a caller's transaction and so never moves the
             caller's boundary. Composing two primitives is the domain
             service's job.
```

`research/10-schema-migrations.md` Q72 documents why: `SqlClient.withTransaction`'s nested calls become savepoints rather than independent transactions, so an adapter that opened a transaction around a single statement, or a transaction of its own where the caller holds one, would silently change the atomicity boundary any caller composing two store calls expects. The domain service (`Password.confirmReset`, for instance, consuming a token and rotating a session in one transaction — see [BEH-EA-058](08-verification-tokens.md#beh-ea-058-a-verification-tokens-consumption-and-the-state-change-it-authorizes-commit-in-one-transaction)) holds the boundary. A domain-service transaction spanning several core tables (OAuth's just-in-time create-and-link, `confirmReset`) is only atomic if those tables share one transaction domain — see [INV-EA-017](../invariants.md#inv-ea-017-the-core-identity-tables-share-one-transaction-domain-and-any-partitioning-scheme-co-locates-a-user-with-its-accounts): any sharding or partitioning scheme must co-locate a user with its accounts.

Since plan 02 the store port is the seam, and since plan 16 there is no second one beneath it: each adapter (`UserStoreSql`, `AccountStoreSql`, `SessionStoreSql`, `VerificationStoreSql`, `AuditLogStoreSql`, `RelayCursorStoreSql`) holds its statements, its sealing hook, its tenant stamp, its dialect branches and its read routing, and `CoreStoresSql.layer({ encryptPii? })` bundles them (`Persistence.sql` is that function). The multi-statement primitives are `AccountStore.deleteUnlessLast`, `SessionStore.flagReuse`/`reauthenticate`/`insert` with a supersede or a cap, `UserStore.casIdentity` (a savepoint, so a unique violation is `Taken` and does not abort the caller's transaction), `AuditLogStore.rewriteReferencing` and `VerificationStore.transaction` (ADR-EA-041 decision 2); every other primitive is one statement.

**The same rule for plugin records (OHS-002).** A plugin's own records service (`@awthaq/organization`'s `TeamRecords`, hand-written over `SqlSchema`) whose *single* operation is inherently several statements — delete a team and its membership rows, insert a membership and bump the team's `memberCount` — wraps that one operation in `SqlTransaction.transactional(sql)` (ADR-EA-037) so it is atomic even when called directly. This does not move the caller's boundary: inside a domain service's own transaction the wrapper is a savepoint, and the outer commit/rollback still decides the outcome. Composing two records calls remains the domain service's job (`Organization.delete` holds the cascade's transaction via the `SqlTransaction` port).

**A record store's read-modify-write is one atomic primitive, and its verdict is stated (plan 25, ADR-EA-041 decision 9).** A transaction alone does not make an invariant over several rows atomic on Postgres: under READ COMMITTED two transactions each read the other's rows unchanged (two owners each count two owners and each remove one). A records operation the domain relies on to keep such an invariant (the last owner, the last team, a quota, the team forest) runs in `SqlStore.atomically(sql, key)`: the same `SqlTransaction.transactional` unit, which first takes `pg_advisory_xact_lock(hashtextextended(key, 0))`, held until the outermost transaction ends when the unit succeeds (a nested unit that fails rolls back its savepoint and releases the lock it took there, so a caller that catches that failure and keeps writing must take the lock again; SQLite takes no lock: a client runs one transaction at a time). A single-row condition is one conditional statement instead (`UPDATE … WHERE "memberCount" < $limit RETURNING`, `… AND status = 'pending'`). The memory adapter decides inside one `Ref.modify`. The system module keeps its earlier check only to order errors before its veto hook; the primitive's answer decides. Every operation's verdict (`read`, `write`, `list` with its declared order and a generated equal-`createdAt` case or `unordered` with a reason, `atomic` with a race case, `exempt`) is written in the store's `RecordsContract` suite ([BEH-EA-336](25-testing-harness.md#beh-ea-336-every-shipped-plugin-runs-the-contract-suite-which-checks-its-records)).

**Read replicas (RRC-001, [ADR-EA-024](../decisions/024-read-replica-routing.md)).** Everything above assumes one primary: a read issued after a committed write sees it. Replica routing is opt-in (`ReadRouting.replica(layer)`, provided above the bundle) and never changes that for anything that decides liveness or authorization: every write, `UserStore`/`AccountStore` read, `SessionStore` point read and CAS, and all `VerificationStore` primitives are primary-pinned, and carry write results back with `RETURNING` rather than re-reading. Only display/history listings may ask for `consistency: "eventual"` (`SessionStore.listLive`, `AuditLogStore.select`/`pageAfter`), and an eventual read on a fiber that has written (`ReadRouting.captureToken`, wired by the session adapter's writes) goes to the replica only once it has replayed past that write, else to the primary.

Every hand-written statement (anything `SqlModel.makeRepository` does not generate) is wrapped in a span named `<spanPrefix>.<method>` — `Users.findByEmail`, `Sessions.touch`, `VerificationTokens.tryConsume` — matching the convention `SqlModel` uses for its own CRUD methods, so a trace reads `Users.findByEmail > sql.execute` (EOTS-008). Span attributes are ids only (a user, session or account id); never an email, identifier, hash, token, provider subject or payload (BEH-EA-199).

## BEH-EA-036: Pagination is keyset-only; no store port accepts an offset

```ts
type UserCursor = { readonly createdAt: DateTime.Utc; readonly id: string }
listPage: (request: Keyset.Request<UserCursor>) => Effect<Keyset.Page<StoredUser, UserCursor>, StoreUnavailable>
// Keyset.Page: { items: ReadonlyArray<StoredUser>; nextCursor: Option<UserCursor> }
```

```text
REQUIREMENT: No core store port's public interface MAY accept an offset
             parameter; every paginated primitive MUST accept an opaque cursor
             derived from `(createdAt, id)` and return the next cursor
             alongside the page.
```

`research/10-schema-migrations.md` Q72 and Q79 cite the reason directly: offset pagination forces the database to walk and discard every skipped row, a cost that grows linearly with the offset (Winand, "No Offset"; Slack's own migration off offset pagination is cited as the production case study). The user and session tables are append-mostly with a monotonic `(createdAt, id)`, which is exactly the shape a keyset cursor needs — a tiebreaker on `id` is required because timestamps alone can collide within the same millisecond. `UserStore.listPage` is the one port that pages by cursor; the type gate `keyset-only-no-offset` refuses an offset on it. A plugin's own record store (the organization membership listing) still pages by offset and is outside this requirement; converting it is a deferred follow-up.

**As shipped (one keyset module):** users, organizations and impersonation history page through `Keyset.paginate` in `@awthaq/ports`, which normalises `limit` (truncated, 1..200, 50 when absent or non-finite; the wire refuses anything outside 1..200 first), reads exactly one row beyond it (the only place that happens: an adapter supplies a fetch of `take` rows and a caller never adds or trims), and answers `nextCursor` only when more rows exist, so an exactly-full final page has none. Memory adapters window with the listing's declared order (`Keyset.window`); SQL adapters seek with `KeysetSql` in `@awthaq/sql` (one row-value comparison and one `ORDER BY` from the same declaration, uniform direction only; a mixed-direction declaration is refused when the seek is made). A gate that filters rows after the page (impersonation history) stays in the caller and may answer fewer than `limit` rows with a cursor. Each listing's wire cursor is unchanged.

**Every Records listing declares its order once (phase 13).** An unpaged or offset listing declares a `Keyset.Order` (keys only) and a keyset page a `Keyset.Declaration` (an `Order` plus `cursorOf`), both built with `Keyset.key`. A memory adapter derives its comparison from it (`Keyset.sorted`, `Keyset.reverse` for the opposite direction, `Keyset.window` for a page) and a SQL adapter its `ORDER BY` (`KeysetSql.orderBy(order)`, or `KeysetSql.make(declaration)` for a page); neither writes a second order of its own for that listing. `RecordsContract` carries the declaration: an operation that returns rows takes a `list` verdict naming its order, and the runner generates one case from it that writes rows at one `TestClock` instant and asserts the order on memory, SQLite and Postgres; a listing that promises no order takes `list` with `unordered` and a reason. The listings that declare an order:

| Store and operation | Declared order |
|---|---|
| `OrganizationRecords.listPage`, `listByIds` | `createdAt`, `id` ascending (`listByIds` is chronological, not the order of its argument) |
| `MembershipRecords.listByOrganization` | `createdAt`, `id`, ascending or descending by `sortDirection` (`Keyset.reverse`) |
| `MembershipRecords.listByUser`, `InvitationRecords.listByOrganization`/`listByEmail`/`listByInviter`, `OrgRoleRecords.listByOrganization` | `createdAt`, `id` ascending |
| `TeamRecords.listTeamsByOrganization`/`listTeamsByUser`, `listTeamMembers` | `createdAt`, `id` ascending |
| `TeamRecords.getAncestors` | `depth` ascending (nearest first) |
| `TeamRecords.getDescendants`/`getSubtree` | `depth`, `createdAt`, `id` ascending |
| `ConnectionRecords.listByOrganization`, `SamlRecords.listByOrganization`, `ScimRecords.listConnections` | `createdAt`, `id` ascending |
| `SamlRecords.listSpKeys` | `createdAt`, `id` descending |
| `SamlRecords.findSessions` | `createdAt`, `sessionId` ascending |
| `ScimRecords.list` | `createdAt`, `resourceId` ascending |
| `ScimRecords.linksOfResource` | `createdAt`, `scimConnectionId` ascending |
| `WebhookRecords.listEndpoints`/`listEnabledEndpoints` | `createdAt`, `id` ascending |
| `WebhookRecords.listBySubject` | `createdAt`, `id` ascending |
| `WebhookRecords.listDeliveries` | `id` descending (a keyset declaration; ids compare by code unit on every adapter) |
| `ImpersonationRecords.list` | `startedAt`, `id` descending |
| `ApiKeyRecords.listByOwner` | `createdAt`, `id` descending |
| `ApiKeyClientRecords.listByOwner` | `createdAt`, `clientId` descending (`clientId` collation-defined) |
| `DeviceClientRecords.list` | `createdAt`, `clientId` ascending (`clientId` collation-defined) |
| `DeviceGrantRecords.listByUser` | `createdAt`, `id` ascending |
| `SigningKeyRecords.listVerifiable`, `findCurrent` | `createdAt`, `kid` descending (`kid` collation-defined; `findCurrent` is the head of the same order) |
| `PasskeyCredentials.listByUser` | `createdAt`, `id` ascending (`id` collation-defined) |

`DomainClaims.routes`/`domainsOf` (sorted in code on both adapters), `RoleAssignments`' three set reads and `TwoFactorRecoveryCodes.listUnused` (order unobservable) declare `unordered` with those reasons; `WebhookRecords.claimDue` (a queue claim), the impersonation ledger reads (the hash chain) and the lock orders are not listings. Membership `listByOrganization` (`offset`, `sortDirection`) and SCIM `list` (`startIndex`) are plugin record listings that keep offset paging, outside the core-port rule of the requirement above, with an `ORDER BY` derived from their declared order.

**Collation and precision.** Each string key of a declared order states which kind it is. A `canonical` key holds minted lowercase uuidV7 ids, which order the same by code unit and under any database collation, so every backend's generated case asserts their exact order. A `collation` key (`kid`, `clientId`, an authenticator credential id) holds text the application does not mint in one shape; the backend's collation decides how its values compare, and the generated case asserts only that rows tied on the earlier keys are contiguous, that the order is the same on every read and that each adjacent pair agrees with the backend's own comparison. Such a key pages completely, without duplicates and resumably on every backend, though its exact order may differ between memory, SQLite (code unit) and Postgres (the database collation). That is accepted as self-consistent: `COLLATE "C"` is not used for a listing (SQLite rejects it). The core audit log's existing byte-order read of its cursor id (`AuditLogStoreSql`) is a separate, deliberate byte comparison and is unchanged. Instants are whole milliseconds: application writers produce whole milliseconds and the Postgres driver decodes to whole milliseconds; a row written by an outside writer with a sub-millisecond instant is unsupported, and the stores' contract tests the premise.

Two refinements bind the session listing specifically. **Index-aligned (PPS-002):** the cursor is a row-value comparison `("createdAt", id) > (?, ?)` served by the partial composite index `sessions_user_created_live ON sessions("userId", "createdAt", id) WHERE "supersededAt" IS NULL` (migration 19), so filter and order need no sort node. **Bounded by construction (ESR-010):** `SessionStore.listLive` drains the page statement at a fixed page size of 200, the adapter's own constant, and the request schema enforces the same bound, so no caller-supplied limit can produce a `SqlError` or an unbounded page; the statement also takes the caller's clock and lists only live (unexpired, non-tombstoned) rows (SMS-002, [BEH-EA-054](07-sessions.md#beh-ea-054-sessions-expose-a-device-list-per-device-revocation-and-revoke-others)).

## BEH-EA-037: A plugin's migrations are v4 `Migrator` records, exported statically per plugin

```ts
readonly migrations?: Migrations   // Record<string, Effect.Effect<void, unknown, SqlClient>>
```

```text
REQUIREMENT: A plugin's `migrations` MUST be a static value on the plugin
             class (BEH-EA-006), expressed as `@effect/sql` `Migrator`
             records keyed by name, resolvable without evaluating the
             plugin's `make` Layer or providing any configuration.
```

`archive/design/plugins-as-layers.md` §2.1 places `migrations` alongside `contract` and `tables` as one of the plugin's frozen static members. `research/10-schema-migrations.md`'s TL;DR is explicit that `@effect/sql`'s stock `Migrator` (single-transaction, ids-only, no checksums, no drift detection) is a fine runtime *applier* but not, by itself, the migration-authoring surface awthaq plugins are meant to target directly — the plan is for a plugin's migrations to be data the linker (BEH-EA-038) and, eventually, a CLI diff planner (BEH-EA-039) can read and re-key, not opaque imperative steps a plugin runs unaudited.

## BEH-EA-038: The linker orders and re-keys every plugin's migrations into one deterministic sequence

```
0001_core_users
0002_core_sessions
0003_password_account
0004_oauth_account
```

```text
REQUIREMENT: The composed migration set MUST run core's migrations first,
             then each plugin's migrations in `dependsOn` topological order,
             re-keyed `NNNN_<plugin>_<name>`, so that the same installed
             plugin set always produces the same ordered, re-keyed
             sequence.
```

Core and plugin migrations are two id spaces and keep two ledgers (N11): `@awthaq/sql`'s `coreMigrations` (ids 1–17) records into the migrator's default `effect_sql_migrations`, while the linker's re-keyed plugin list (`Migrations.run`, ids from 1 in dependency order) records into `awthaq_plugin_migrations`. Effect's `Migrator` skips any id at or below the newest one already recorded, so sharing one table would silently skip every plugin migration numbered ≤ 17. A runner applies core first, then plugins. Because plugin ids are positions in the ordered list, a plugin added *before* an already-applied one shifts later ids; on a migrated database the plugin set should be pinned or extended at the end.

`archive/design/plugins-as-layers.md` §7 assigns this ordering to the linker's one remaining runtime responsibility, alongside cycle detection: migration order is derived from `dependsOn`, the same graph that orders hook taps and registry contributions (BEH-EA-022, BEH-EA-024), so a table with a foreign key into another plugin's table is guaranteed to migrate after its target exists. `research/10-schema-migrations.md`'s recommended defaults add the determinism requirement explicitly: "same installed plugin set → byte-identical SQL," hash-stamped so the eventual CLI can detect when the plugin set itself has changed since the last apply.

## BEH-EA-039: Schema diffing, snapshot comparison, and destructive-change guardrails are a deferred CLI feature, not a v1 runtime requirement

```text
REQUIREMENT: The runtime (`Auth.make`, `auth.layer`, `auth.migrations`) MUST
             NOT depend on a snapshot-diff planner or a checksum ledger. The
             key-level ledger check (an applied id the linker does not
             produce, a pending id that sorts before an applied one) is
             core's `Migrations.status`, shared by `awthaq migration apply`
             and a host composition's SQL mode; snapshot diffing and
             checksums remain a deferred CLI feature, consuming the same
             `auth.migrations` value the runtime already produces.
```

`archive/PRD.md` §12 states this scoping decision directly: "Snapshot-diff planning with a checksum ledger and destructive-change guardrails (research 10) is a CLI feature layered on top, not a v1 runtime requirement." `research/10-schema-migrations.md`'s own recommended defaults describe the eventual shape (Drizzle-kit-style snapshot diff, Atlas-style destructive-change lint and plan files, Prisma-style drift detection) precisely as tooling built *on* `@effect/sql`, never as something `Auth.make` itself must compute before an application can boot.

**First CLI guardrails (ECS-009).** The ordered-plan preview and the key-level drift refusal of [BEH-EA-204](26-cli.md#beh-ea-204-migration-status-and-apply-read-and-advance-the-ledger) are the first, minimum part of this CLI feature: `migration apply` prints the pending set, refuses on an applied id the linker does not know or a pending id that sorts before an applied one, and `migration status` fails with the drift exit code. Checksums and snapshot diffing remain deferred.

*As shipped (plan 15).* The key-level check is not CLI-only any more: it is core's `Migrations.status` (read-only, never creates a ledger table), and the runner is `Migrations.apply` (refuses drift with `Migrations/LedgerDrift`, then applies core's pending batch and the plugins', calling no `Migrator` when nothing is pending) and `Migrations.verify` (applies nothing; refuses drift, and refuses a pending migration with `Migrations/Pending`). `awthaq migration apply` writes through `Migrations.apply`; a boot-time run that called `Migrator` and `Migrations.run` directly had no drift guard and silently skipped a plugin inserted before an applied one. `Auth.make` itself still calls none of them.

## BEH-EA-040: A plugin migration may only alter tables under its own prefix; shared tables are altered only through a declared extension point

> **Invariant:** [INV-EA-016](../invariants.md#inv-ea-016-a-plugin-cannot-alter-a-shared-table-outside-its-declared-extension-points)

```text
REQUIREMENT: A plugin's migrations MUST create or alter only tables named
             `<plugin-id>_<table>` (BEH-EA-005); a core-owned shared table
             (`users`, `sessions`, `accounts`) MUST NOT be altered by any
             plugin's migration directly — only through a declared
             extension point (a hook point contributing derived data, or a
             registry such as session claims).
```

`research/09-plugin-architecture.md` Q25 documents better-auth's opposite choice — plugins may add fields directly to the shared `user`/`session` tables via `additionalFields`, with a documentation-only warning against storing sensitive data there — as the failure mode this rule is designed to close: two plugins altering the same shared table in incompatible ways, or a plugin quietly widening a table core does not know about. `research/10-schema-migrations.md` Q78 states the awthaq-specific line precisely: primitive, nullable/defaulted scalar extensions are the only thing a shared table may accept, and even those go through a declared extension mechanism, never an unmediated `ALTER TABLE` from plugin migration code.

**As shipped (SEA-001/SSMS-002, ADR-EA-033):** the schema is deliberately foreign-key-less. No table declares a `FOREIGN KEY` into `users` (or into any other plugin's table), so there is no database-level `ON DELETE CASCADE` to rely on and none is intended: a cascade would be invisible to the audit trail and to a plugin's own transaction, and would tie table ownership together. A user's data is removed by `Erasure.AccountErasure`, which runs every plugin's registered erasure contribution, the core deletes and the audit pseudonymization in one transaction (BEH-EA-095), so referential cleanup is application-level and atomic. A plugin that adds a table keyed by user id MUST contribute an erasure for it (`AuthPlugin.layer(Self, { contributes: Erasure.contribute(...) })`).

**As shipped (SAM-004, ADR-EA-035): the declared extension point is `userFields`.** A plugin declares typed scalar fields on `users` in its `AuthPlugin.Service` options; it writes no DDL. `Auth.make` generates one `ALTER TABLE users ADD COLUMN "<plugin id>_<field>"` migration per field (nullable, unbackfilled, dialect-neutral, named `NNNN_<plugin>_add_user_field_<field>` and appended after every plugin's own migrations), and refuses a declaration whose schema does not encode to one scalar, a name that is not a plain identifier, a column name over 63 characters, and two declarations that would share a column. `Session` and `Account` have no such extension point.


## BEH-EA-341: A SQL host composition never serves a schema that is behind it

> **See:** [ADR-EA-044](../decisions/044-host-composition.md)

```ts
AuthHost.layer(auth, { persistence: { records: "sql", client: SqlLive, migrations: "apply" }, csrf })
// "verify": a host whose deploy step is `awthaq migration apply`
```

```text
REQUIREMENT: With `records: "sql"`, `migrations` MUST be required. `"apply"`
             MUST run core's pending migrations and then the composition's
             (user-field columns included) before any service is built over
             the client, and MUST NOT call the migrator when nothing is
             pending. `"verify"` MUST apply nothing and MUST refuse the build
             with `Migrations/Pending`, naming every pending migration. Both
             MUST refuse a ledger that disagrees with the linker
             (`Migrations/LedgerDrift`), by the same check `awthaq migration
             apply` uses.
```

The migrations are the one part of a composition the compiler cannot guard: they are an effect someone must run, not a service anything requires. A host that ran only core's migrations type-checked with nothing left in `RIn` and answered `503 StoreUnavailable` (`no such table`) for every request to a table-owning plugin; a host that ran `Migrator` and then `Migrations.run` at boot had no drift guard, so a plugin inserted before an already-applied one was silently skipped. `AuthHost`'s SQL mode reaches the client only through a layer that first runs `Migrations.onBuild(mode, built.migrations)` ([BEH-EA-039](#beh-ea-039-schema-diffing-snapshot-comparison-and-destructive-change-guardrails-are-a-deferred-cli-feature-not-a-v1-runtime-requirement)), so nothing is built over a schema behind the composition. Which process migrates is the host's decision, so there is no default: two replicas booting with `"apply"` are serialized by the migrator's own ledger lock, and `"verify"` is for a separate deploy step.

*Implementation* (`packages/core/src/Migrations.ts` `apply`/`verify`/`onBuild`; `packages/server/src/AuthHost.ts`; `packages/server/test/AuthHost.test.ts` "AuthHost.layer migrations (sql)", and `packages/core/test/Migrations.test.ts` on SQLite and, under `pnpm test:pg`, Postgres).

_Previous: [BEH-EA-032](04-contract-stratum.md#beh-ea-032-authapi-merges-contracts-and-refuses-a-duplicate-group-id)_
_Next: [BEH-EA-041](06-domain-users-accounts.md#beh-ea-041-a-user-is-identified-by-a-case-insensitively-unique-email)_

## BEH-EA-324: A sealed column is declared once, opens lazily and re-seals on read

```text
REQUIREMENT: A table column stored as an `Encryption` envelope MUST be declared
             once (`SealedColumn.column`) with the canonical AAD
             `<table>:<rowKey>:<column>`. Reading it MUST yield a `Sealed<A>`
             whose `open` is the only place the plaintext appears; an envelope
             under a retired key MUST open and MUST be re-sealed under the
             current key by compare-and-swap, without ever failing the read;
             an envelope sealed under any other AAD spelling MUST NOT open. A value that
             does not open MUST be the typed `SealedColumn/Unreadable`, never
             `null` and never a defect, and a call site MUST handle it with
             `SealedColumn.orDie`, `SealedColumn.option` (or
             `Sealed.optional`), or by mapping it to its own typed domain failure.
```

A ciphertext copied to another row or column fails authentication, because the AAD binds the table, the row key and the column ([ADR-EA-019](../decisions/019-encryption-key-rotation.md) decision 6). A lost or failed compare-and-swap is logged with ids only; `SealedColumnConfig.resealOnRead: false` turns the write off. `SealedColumn.sweep` re-seals every stale or legacy value of a column and reports `{ scanned, resealed, unreadable }`; it is an operator's job, never run by a request. Core's columns (`users.metadata`, `sessions.ipAddress`/`userAgent` when `encryptPii` is on; `accounts.accessToken`/`refreshToken`/`idToken` always) are declared the same way. The core store ports carry them as `Sealed` values (`@awthaq/ports` `Sealed`); `Users` and `Sessions` degrade an unreadable value to absent, `Accounts.findProviderTokens` fails `ProviderTokensUnreadable`. `Persistence.sql(options)` provides `SealedColumn.Deployed`, the columns that composition seals, and `SealedColumn.sweepDeployed` sweeps them (BEH-EA-339). The mechanism is proven once (`packages/sql/test/SealedColumn.test.ts`); each plugin's wiring is proven by `TestAuth.runSealedColumnTests`.

## BEH-EA-325: A plugin records module fails with StoreUnavailable, never a defect, when its store is down

```text
REQUIREMENT: A plugin records module MUST map a `SqlError` to the typed
             `StoreUnavailable` naming `<Records>.<method>` (via
             `StoreFailure`), exactly as a core store adapter does
             (BEH-EA-035); a `SchemaError`, and a statement the database
             refused as malformed or unauthorised, MUST remain defects. A
             credential-resolver contribution MAY fail with
             `StoreUnavailable`, and the request then answers 503.
```

`StoreFailure` is defined once in `@awthaq/sql`; `@awthaq/core`'s `Errors` re-exports it ([ADR-EA-028](../decisions/028-infrastructure-error-policy.md) revision 1.3). A `SqlSyntaxError` or `AuthorizationError` (a missing GRANT, or a row-level-security refusal of a forgotten tenant filter) dies as `Defects/InvariantViolation` `store.statementRefused`, because a retry cannot fix it and a 503 would misreport it. Every first-party plugin records module follows it (`api-key`, `device-authorization`, `passkey`, `roles` and the `qadi` claims store included); each records suite has one outage case that makes a write fail through `TestSql.injectFailure` and asserts the typed error. A constraint failure is a domain conflict (a taken domain, say) only when `StoreFailure.isUniqueViolation` says so, whatever the driver called it (`UniqueViolation` on Postgres, a `ConstraintError` saying "UNIQUE constraint failed" on SQLite and libSQL); any other constraint failure is a store failure like the rest.

## BEH-EA-339: A composition's sealed columns are swept as one list

```text
REQUIREMENT: `Persistence.sql(options)` MUST provide `SealedColumn.Deployed`,
             the exact list of sealed columns that composition writes, derived
             from the same options that choose its store layers; a column it
             stores in plaintext MUST NOT be listed. `SealedColumn.sweepDeployed`
             MUST sweep that list plus the columns the caller adds, each once,
             and report `{ scanned, resealed, unreadable }` per column.
```

The list is a service built from the one `options` value and not a function an operator calls with options of their own, because a list that disagreed with the composition would sweep a plaintext column and seal it behind a plaintext adapter (the runbook corruption of [ADR-EA-019](../decisions/019-encryption-key-rotation.md) revision 1.3). It is three columns with `encryptPii` off (the provider tokens) and six with it on. `Persistence.memory` provides none: nothing there is sealed, so sweeping a memory composition does not compile. After a rotation the operator runs `sweepDeployed({ also: auth.sealedColumns })` (every plugin declares its own, `AuthPlugin.Service` `sealedColumns`, checked by `Auth.make`) until every report says `resealed: 0`, then drops the old key, and every user, session and linked-account token still opens (`packages/test/test/CoreSealedColumns.test.ts`).

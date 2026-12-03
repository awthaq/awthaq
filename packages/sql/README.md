# @awthaq/sql

The persistence stratum: the entities, the SQL store adapters and the migrations behind `@awthaq/core`'s SQL-backed services, plus the operations notes for running them. It sits below `@awthaq/core` (which re-exports its id brands) and above nothing but `@awthaq/ports` (`Encryption`). See [`spec/overview.md`](../../spec/overview.md) for the package map and [`spec/behaviors/05-persistence-stratum.md`](../../spec/behaviors/05-persistence-stratum.md) (BEH-EA-033–040) and [ADR-EA-004](../../spec/decisions/004-database-neutral-models.md) for the contract.

## What ships

| Export                | What it is                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Models`              | `makeModels(dialect)` — the `User`, `Account`, `Session`, `VerificationToken`, `VerificationReservation` `Model.Class` entities with the boolean/DateTime wire codec of the given dialect (`"pg"` or `"sqlite"`); `dialectFields(dialect)` / `resolveDialect(sql)` for record stores that declare their own `SqlSchema` structs; the id brands `UserId`, `AccountId`, `SessionId`, `VerificationTokenId` |
| `UserStoreSql`, `AccountStoreSql` (requires `Encryption`), `SessionStoreSql`, `VerificationStoreSql` (tokens and the reservation claim), `AuditLogStoreSql`, `RelayCursorStoreSql` | the SQL adapters of the core store ports (`@awthaq/ports`), built over the ambient `SqlClient`. `Persistence.sql()` composes them; provide a `SqlClient` and `Encryption` |
| `CoreStoresSql` | `CoreStoresSql.layer({ encryptPii? })`: every core store adapter, `SqlTransaction.layerSql` over the same client and the `SealedColumn.Deployed` list, in one layer; `Persistence.sql` in `@awthaq/core` is that function. Requires `SqlClient` and `Encryption`. Each adapter's own layer stays public (`UserStoreSql.layer`/`layerSealedPii`, `SessionStoreSql.layer`/`layerSealedPii`, …), so a deployment that swaps one store (a KV session store, ADR-EA-014) composes the others itself |
| `CoreMigrations`      | `coreMigrations` — 29 forward-only migrations for the tables above, with one `pg` and one `sqlite` branch each                                                                                                                                                                                                                                                                                           |
| `RateLimiterStoreSql` | an opt-in SQL store for `@awthaq/core`'s rate limiter, with its own migration and tracking table                                                                                                                                                                                                                                                                                                         |

Each store adapter resolves the dialect once, at layer construction, from the client it is given (`sql.onDialectOrElse`; anything but `pg`/`sqlite` dies). `Persistence.sql()` composes the core store adapters, so wiring is providing a `SqlClient` and `Encryption`:

```ts
const PersistenceLive = Persistence.sql().pipe(
  Layer.provideMerge(SqlLive),
  Layer.provide(EncryptionLive),
);
```

## Runtimes & drivers

The package depends only on `effect`'s `SqlClient`; no driver is a runtime dependency (they are dev dependencies used by the test suites). Whatever client you provide decides where the code can run.

| Driver                                                    | Dialect  | Runs on               | Status here                                                                                                                                                                                                                                                            |
| --------------------------------------------------------- | -------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@effect/sql-pg`                                          | `pg`     | Node, Bun, Deno (TCP) | supported; the real-Postgres suite runs (`pnpm run test:pg`)                                                                                                                                                                                                           |
| `@effect/sql-sqlite-node`                                 | `sqlite` | Node (`node:sqlite`)  | supported; the default test target (`:memory:` and a WAL file)                                                                                                                                                                                                         |
| `@effect/sql-libsql` (libSQL / Turso, HTTP or `file:`)    | `sqlite` | edge, workers, Node   | supported; the whole `StoreContract` and `coreMigrations` pass over a `file:` database (`@awthaq/test`'s `StoreContract.libsql.test.ts`), including `Migrator`'s `withTransaction`. Remote `libsql:`/`https:` URLs use the same client, but only the `file:` path is exercised here |
| `@effect/sql-d1` (Cloudflare D1), `@effect/sql-sqlite-do` | `sqlite` | workers               | **not exercised.** The `sqlite` branches use only portable SQL, but `Migrator` wraps the whole pending batch in `sql.withTransaction` and D1 has no interactive transactions, so run migrations from Node against the same database instead                            |
| `@effect/sql-pglite`                                      | `pg`     | WASM, in-process      | untested; same `pg` branches                                                                                                                                                                                                                                           |
| MySQL, MSSQL, ClickHouse                                  | —        | —                     | unsupported: `CoreMigrations` and `resolveDialect` die on them                                                                                                                                                                                                         |

The deployment split that follows from this: **edge runtimes** (Workers, Vercel Edge) do stateless work — verifying a signed JWT with `@awthaq/jwt`, presence checks — and never need a database; **origin** (Node) owns everything backed by a `SqlClient`: sessions, users, credentials, verification tokens, migrations. An edge function that must read sessions directly needs an HTTP-capable sqlite-dialect driver (libSQL/D1) and accepts the caveats in the table.

## Postgres client configuration

The store adapters share the client you give them with the rest of your application, and they never override its codecs. Configure the pool for your environment; the defaults are not an operations posture.

```ts
import * as PgClient from "@effect/sql-pg/PgClient";
import * as Config from "effect/Config";

// `layerConfig` accepts a plain value or a `Config` for every field.
const PgLive = PgClient.layerConfig({
  url: Config.Redacted("DATABASE_URL"),
  maxConnections: 10, // see sizing below
  minConnections: 2,
  idleTimeout: "30 seconds",
  connectionTTL: "30 minutes", // recycle connections behind a rotating proxy / load balancer
  applicationName: "my-app-auth",
  // prepare: false,   // required behind pgbouncer in transaction-pooling mode
});
```

- **Sizing.** `maxConnections ≈ (server max_connections − headroom for admin/migrations) ÷ app instances`. Every sign-in holds a connection for the credential lookup and again for the session insert; sign-in throttling and the constant-time credential check bound how many can be in flight, so a small pool is normally enough.
- **pgbouncer (transaction mode).** Set `prepare: false` (named prepared statements do not survive between queries on a pooled server connection) and do not rely on session state. Nothing in this package does: tenant/`set_config` style settings, where used, are transaction-local.
- **Re-running migrations (`regclass`).** `Migrator`'s Postgres branch checks for its ledger with `select 'name'::regclass`. `@effect/sql-pg` 4.0.0-rc.116 has no codec for OID 2205 (`regclass`), so once the ledger table exists that row fails to decode ("Invalid UTF-8 in text value") **and the connection is left unusable**: a second migrator run against an already-migrated database (any redeploy) fails. Register a client-scoped codec (never a global override) on the client that runs migrations:

  ```ts
  import * as PgTypes from "@effect/sql-pg/PgTypes";
  import * as Result from "effect/Result";

  const types = PgTypes.makeRegistry();
  types.register(2205, {
    encode: (value: string) => Result.succeed(new TextEncoder().encode(value)),
    decode: (bytes: Uint8Array) =>
      Result.succeed(
        String(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0)),
      ),
  });
  // PgClient.layerConfig({ url, types })
  ```

  `test/CoreMigrations.postgres.test.ts` proves a re-run applies nothing with it; the plugin store suites use the same codec (`TestSql` in `@awthaq/test`, `packages/test/src/TestSql.ts`).

- **Timeouts.** Set `statement_timeout` at the role level (`ALTER ROLE app SET statement_timeout = '5s'`), which works regardless of pooler. Pool exhaustion surfaces as the driver's own error; distinguishing it is an upstream `@effect/sql-pg` concern.

## Embedded SQLite in production

`@effect/sql-sqlite-node` opens the file in **WAL mode** with a **5 second busy timeout** by default. What that means for operating a file-backed `auth.db`:

- **Sidecar files.** WAL mode keeps recent writes in `auth.db-wal`, with shared-memory index `auth.db-shm`. They are part of the database: never copy `auth.db` alone while the app runs, and never delete a `-wal` file next to a database that was not cleanly closed — that discards committed transactions.
- **Live backup.** Use the client's `backup`, which copies a consistent snapshot without stopping writers (it is the SQLite online-backup API, not a file copy):

  ```ts
  import { SqliteClient } from "@effect/sql-sqlite-node";
  const backup = Effect.gen(function* () {
    const client = yield* SqliteClient.SqliteClient;
    yield* client.backup(`/backups/auth-${Date.now()}.db`);
  });
  ```

- **Checkpointing.** SQLite checkpoints the WAL into the main file automatically (every ~1000 pages). A long-lived reader can keep it from truncating; if `auth.db-wal` grows without bound, run `yield* sql\`PRAGMA wal_checkpoint(TRUNCATE)\`` from a scheduled job at a quiet moment. A clean shutdown checkpoints on its own.
- **Busy timeout.** With a single process there is no contention. If a second process (a backup tool, a migration run, `sqlite3` shell) writes concurrently, writers wait up to `busyTimeout` (`SqliteClient.layer({ filename, busyTimeout: "10 seconds" })`) and then fail with a `SqlError`. `node:sqlite` is synchronous, so a long wait blocks the event loop.
- **One writer, one instance.** SQLite serializes writers, and the WAL index lives in shared memory of one host. Run **one app instance per database file**, on a local disk (not NFS/SMB). Horizontal scale needs Postgres.

The suite proves the compare-and-swap primitives (`SessionStore.rotate`, `VerificationStore.reserve`) across two connections on one WAL file (`test/SqliteWal.test.ts`).

## Running migrations

`CoreMigrations.coreMigrations` is a standard `Migrator` loader, forward-only, applied in one transaction:

```ts
import { CoreMigrations } from "@awthaq/sql";
import * as Migrator from "effect/sql/Migrator";

yield * Migrator.make({})({ loader: CoreMigrations.coreMigrations });
```

**Two ledgers, on purpose.** `Migrator` records only a numeric id and skips any id at or below the newest one recorded. Core's ids (1–25) live in the default `effect_sql_migrations` table. The plugin list (`auth.migrations`, run with `@awthaq/core`'s `Migrations.run`) numbers from 1 as well, so it uses its own table, `awthaq_plugin_migrations`; the SQL rate limiter's migration uses `awthaq_rate_limiter_migrations`. Never run two id spaces against one table. Order: core first, then plugins: `AuthHost` (`@awthaq/server`, `migrations: "apply"`) and `awthaq migration apply` run them in this order through `@awthaq/core`'s `Migrations.apply`, refusing a drifted ledger. Plugin ids are positions in the dependency-ordered list, so on a database that has already been migrated, add new plugins at the end of the composition rather than in the middle: a plugin inserted earlier is refused as drift, not skipped.

### Migrating a populated database

The migrator cannot run `CREATE INDEX CONCURRENTLY` (it holds one transaction for the whole batch). The convention that makes online index builds possible: **every index migration is `CREATE [UNIQUE] INDEX IF NOT EXISTS <name>`**, and new ones must follow it. On a large Postgres table:

1. Build the index out of band, on the primary, with the same name and definition: `CREATE INDEX CONCURRENTLY IF NOT EXISTS sessions_user_id ON sessions ("userId");`
2. Deploy. The migration is recorded and its `IF NOT EXISTS` statement is a no-op (proven by `test/CoreMigrations.test.ts`).
3. For a new `NOT NULL` column: expand (add it nullable, backfill in batches), deploy code that writes it, then contract (add the constraint) in a later release.

**Identity migrations (21–23).** Migration 21 makes `users.email` nullable: `ALTER COLUMN … DROP NOT NULL` on Postgres, but SQLite has no such statement, so it rebuilds the `users` table (create, copy, drop, rename, re-create `users_email_unique`) inside the migrator's transaction — proven against pre-existing rows by `test/CoreMigrations.test.ts`. The rebuild runs _before_ the identity columns are added (22: `phone`, `phoneVerified`, `status`, `statusReason`, `suspendedUntil`, `image`, all with defaults so existing rows read as active, phone-less and image-less) so any later users column is a plain `ADD COLUMN`. Migration 23 adds the partial unique index `users_phone_unique … WHERE phone IS NOT NULL`. `users_email_unique` needs no rewrite: NULL emails are distinct in both engines, so any number of email-less (phone/anonymous) users coexist.

**Tenant columns (24–25).** Migration 24 adds a nullable `"tenantId" TEXT` to `users`, `accounts`, `sessions`, `verification_tokens`, `verification_reservations` and `auth_audit_log` (the catalogue's stamped tables, `CoreTables.stamped`); migration 25 indexes it (`("tenantId", "userId")` on sessions and verification tokens, `"tenantId"` alone on the rest). Both are plain `ADD COLUMN` / `CREATE INDEX IF NOT EXISTS` with no backfill: `NULL` is "no tenant", which is every existing row. See "Multi-tenancy" below.

**Core tables.** `CoreTables` is the one declared list of the tables core owns: name, owner, tenancy, whether a test replica mirrors it, and its sealed columns as a view over `CoreSealedColumns`. It carries no column types or DDL (ADR-EA-004). `TenancyCatalogue` (the RLS coverage and `Auth.make`'s Derived-parent check) and `@awthaq/test`'s `LaggingReplica` read it. `auth_relay_cursor` (one row per relay, deployment-wide, read from the primary only) and `rate_limit_buckets` (opt-in, created by `RateLimiterStoreSql.migrate` under its own ledger) carry no tenant column and are never mirrored. A test runs the core migrations and the rate limiter's and fails when they create a table the catalogue does not classify, so adding a core table is a migration plus one catalogue row. It covers those two migrators only (a future opt-in store with its own migrator must be added to the test) and cannot tell `partitioned` from `directory`, which the schema does not distinguish; that split is defended by the inline pins in `test/CoreTablePins.test.ts`.

A new _unique_ index over existing data fails if the data already violates it (for example `users_email_unique` on a database with case-insensitive duplicate emails); de-duplicate first.

## Schema conventions

- **Identifiers are quoted.** The Postgres DDL declares camelCase columns with preserved case, so every query quotes them (`"userId"`); SQLite is case-insensitive either way.
- **Timestamps.** Postgres columns are `timestamptz` (driver `Date`); SQLite columns are `TEXT` holding fixed-width UTC ISO-8601 with milliseconds (`2026-01-02T03:04:05.006Z`). That fixed width is what makes string comparison and keyset ordering correct on SQLite, and is pinned by tests; `STRICT` tables would not enforce the format, so they are not used.
- **Booleans.** `BOOLEAN` on Postgres, `0 | 1` on SQLite. `Models.makeModels(dialect)` is the only place that difference exists; every JSON variant is identical across dialects.
- **Opaque JSON is `TEXT` on every dialect** (`verification_tokens.payload`, `auth_audit_log.payload`, `users.metadata`), encoded with `Schema.fromJsonString`. A Postgres-only `JSONB` branch is added when a feature must query payload contents server-side; until then the absence is deliberate (ADR-EA-004, revision 1.1).
- **Email.** Compared by JavaScript `toLowerCase()` at the domain boundary; the unique index is `lower(email)` (BEH-EA-041).
- **Spans.** Every hand-written statement of a store adapter is wrapped in a `<Prefix>.<method>` span (`Users.findByEmail`) with id-only attributes; nothing secret or personal is ever an attribute.

## Multi-tenancy

Off by default and zero-cost (ADR-EA-018). A tenant is an `Organization` row; core only carries an opaque `"tenantId"` string on the six tables above, stamped at insert from the ambient `TenantContext` (`@awthaq/core`'s `Tenant`, defined in `@awthaq/ports`). Nothing provides the context in a single-tenant deployment, so every row stores `NULL` and behavior is unchanged. Provide it per request with `Organization.tenantMiddleware`, or per job with `Tenant.withTenant("acme")`; an explicit `tenantId` on an insert input wins over the ambient one.

**Users and accounts are the global identity directory.** `lower(email)`, `phone` and `(providerId, subject, issuer)` stay unique across tenants and the sign-in lookups take no tenant predicate: one person can belong to many organizations, and sign-in resolves an identity before any tenant is known. Tenant routing applies to sessions, verification tokens/reservations and the audit log. Under sharding the directory stays unsharded (or is replicated read-only); the tenant-stamped tables are what partition.

**Optional row-level security (Postgres).** The column is attribution, not enforcement, until you turn RLS on:

```ts
import { TenantScope } from "@awthaq/sql";

yield * TenantScope.enableRls(); // idempotent; sessions, verification_tokens/reservations, auth_audit_log
// `enableRls({ includeDirectory: true })` also covers users and accounts (every read must then run in withTenant)

// Confine one unit of work to a tenant: provides TenantContext and, on Postgres, runs in a
// transaction whose first statement is set_config('awthaq.tenant_id', 'acme', true).
yield * handler.pipe(TenantScope.withTenant("acme"));
```

Inside `withTenant`, a forgotten application filter, a cross-tenant `UPDATE` and a forged cross-tenant `INSERT` all fail closed at the database (proven by `test/TenantScope.postgres.test.ts`). The policy is deliberately fail-open when no tenant is set, so a single-tenant deployment, a migration and a maintenance script keep working with RLS on. `enableRls`/`disableRls` are idempotent functions, not numbered migrations: RLS is an operator's reversible choice, not a step every deployment must apply in order. The tenant transaction is a unit of work (`SqlTransaction.transactional`, ADR-EA-037): an event published inside it reaches live subscribers only when the request's transaction commits, and an attempt event is recorded after it ends, on its own connection (the policy admits an unset tenant, and the row is stamped with the event's tenant). SQLite has no RLS; there `withTenant` only provides the ambient tenant, with no transaction and so no deferral. Rows written before you adopted tenancy have `NULL` and are invisible inside a tenant scope, so backfill before enabling.

**Plugin tables (plan 05).** Every plugin declares each table it owns as Partitioned (a nullable `"tenantId"`, stamped at insert), Keyed (the organization id is the row's own key), Derived (scoped through a parent table) or Global (deliberately tenant-blind, with a reason), and `Auth.make` exposes the declarations as `auth.tenancy`. RLS covers them when you hand them over:

```ts
yield *
  TenantScope.enableRls({
    plugins: auth.tenancy, // Partitioned tables by their column; Derived tables through their parent's policy
    includeKeyed: true, // also the organization-keyed tables (organization, saml, scim): opt in, see below
  });
```

Global tables are never covered. Keyed tables are opt-in (`includeKeyed`) because their rows carry no ambient tenant: a request under tenant `acme` is confined to organizations whose id is `acme`, which only fits a deployment where a tenant is one organization. `disableRls` drops the `awthaq_tenant` policy from every table that has one, whatever `enableRls` was called with, and `enableRls()` with no argument still covers only the core tables. A records method that must see more than the ambient tenant (an erasure sweep, the platform listing, a protocol message that names its connection before any tenant is known) takes a `TenantScoped.CrossTenant` witness and runs its statement under `TenantScoped.lift`, which clears the setting for that one statement inside the request's transaction and restores it afterwards, on success and on failure: without it, `Tenant.withoutTenant` clears the fiber's tenant but not the transaction-local setting the policies read, and a cross-tenant maintenance read would be silently confined to the request's tenant. Backfill `NULL` `"tenantId"` rows first if they must stay visible inside tenant scopes.

**Run as a non-owner role.** RLS is bypassed by superusers, roles with `BYPASSRLS`, and (unless `FORCE` is set, which `enableRls` does) the table owner. Run migrations as the owner role and the application as a separate role with only the DML grants it needs (`SELECT, INSERT, UPDATE, DELETE` on the core tables); the guarantee then holds even without `FORCE`, and ad-hoc scripts using the application role are scoped too.

**Migrating from Supabase: RLS and qadi.** Supabase apps lean on Postgres RLS for authorization. Keep your existing RLS active through the qadi rollout, driving both from one policy catalog: qadi answers "may this subject do this" at the call site, RLS remains the database backstop. Exit criteria for retiring app-table RLS: qadi call-site coverage of every data path, plus a review of the audit log (`auth_audit_log`) showing no path relied on RLS alone. Then disable RLS on your application tables and, optionally, keep awthaq's own `enableRls()` on the auth tables. RLS here is defence in depth, never the primary control (ADR-EA-009).

## Data location & residency

awthaq stores data in whatever database your `SqlClient` points at; it has no region or subprocessor concept of its own, and nothing here pins a row to a place. To answer "where does my users' data live and how do I pin it to a region":

- **One region, one database:** point the `SqlClient` at a database in that region. The encryption boundary (what is ciphertext, what is plaintext at rest, what the deployer must encrypt) is the table under "Encryption at rest".
- **Several regions:** provide the `SqlClient` per region and select it from the ambient tenant. The seams are the injected `SqlClient`, the `"tenantId"` column above, and ADR-EA-005's `LayerMap.Service` (a `LayerMap` keyed by region or tenant that yields a `SqlClient` layer, chosen from `TenantContext`). An organization's region is data: `OrganizationConfig.regions` is the vocabulary and `Organization.homeRegionOf(record)` the pure helper your router calls. No per-table logic is built.
- **The directory:** `users`/`accounts` are the global identity directory (above). A residency policy that must keep a user's row in one region should route the whole directory to a home region and partition the tenant-stamped tables, or run separate deployments.
- **Erasure and retention:** deleting a user runs the `BeforeUserDelete` hook cascade (the erasure entry point, `research/00-questions.md` Q50's deletion-cascade question); a retention sweep for audit data is separate compliance work. Both act on whichever database the routed `SqlClient` selected, so they need no per-region logic.

## Encryption at rest

What this package encrypts, and what it does not:

| Data                                                                            | At rest                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accounts.accessToken`, `accounts.refreshToken`, `accounts.idToken`             | **Encrypted by the application**: AES-256-GCM through `@awthaq/ports`' `Encryption`, key-id envelope, AAD `accounts:<id>:<field>` (a ciphertext cannot be moved between rows or columns, including a user's other accounts). Retired keys stay readable and are re-sealed lazily when the token is opened; an unreadable token is `SealedColumn/Unreadable`, which core turns into `ProviderTokensUnreadable` (re-consent) on the strict read |
| `accounts.passwordHash`, `sessions.secretHash`, `verification_tokens.valueHash` | Hash only (argon2id/scrypt for passwords, SHA-256 for session and token secrets); no reversible secret is stored                                                                                                                                                                                                                                                                        |
| `sessions.ipAddress`, `sessions.userAgent`, `users.metadata`                    | Plaintext by default; **opt-in encryption** with `Persistence.sql({ encryptPii: true })`, below                                                                                                                                                                                                                                                                                         |
| `users.email`, `users.name`, audit payloads                                     | Plaintext. Email must stay plaintext to be looked up and to enforce uniqueness (`lower(email)`); a blind-index scheme is deliberately not built (it would change the uniqueness semantics, and there is no customer for it yet)                                                                                                                                                         |
| `users.phone`, `users.image`, `users.statusReason`                              | Plaintext. `phone` is a lookup and uniqueness key (`users_phone_unique`) exactly like `email`; `statusReason` is an operator note that no HTTP response returns to the affected user                                                                                                                                                                                                    |

For SOC 2 / GDPR posture, **full-disk or database-level encryption and TLS to the database are deployer responsibilities** and are assumed for every plaintext column above.

**Opt in to PII column encryption** with `Persistence.sql({ encryptPii: true })` (`@awthaq/core`). It chooses the sealing store layers, which puts `Encryption` in their requirements (so forgetting to provide it is a compile error), and provides `SealedColumn.Deployed` listing exactly the columns it seals:

```ts
SessionStoreSql.layerSealedPii; // sessions.ipAddress / userAgent, AAD `sessions:<id>:<field>`
UserStoreSql.layerSealedPii; // users.metadata, AAD `users:<id>:metadata`
```

All six core sealed columns are declared `SealedColumn`s (`CoreSealedColumns`) and follow the same rules as a plugin's: the store ports hand them to the domain sealed, and the domain decides what an unreadable one means (`Users` and `Sessions` degrade `metadata`, `ipAddress` and `userAgent` to absent with a warning; `Accounts.findProviderTokens` fails `ProviderTokensUnreadable`). Rows written earlier as plaintext keep working and are sealed on their next read (or immediately on write); `SealedColumnConfig.resealOnRead: false` turns the read-time sealing off. A value that has the envelope shape but fails authentication (moved to another row, tampered) is `SealedColumn/Unreadable` and is logged by its ids, never read as plaintext. After a key rotation run `SealedColumn.sweepDeployed` (the runbook in `docs/plugin-authoring.md`). Turning `encryptPii` off after it was on is unsupported: a plaintext adapter would hand back the envelope text as the value. Encrypted columns cannot be filtered or indexed on, which none of these are.

## Read replicas

Off by default, and additive: with nothing configured every read uses the primary. To route display/history listings to a Postgres streaming replica, provide the replica's client once, at the top of the application (so both the store adapters and the effects that capture tokens see it):

```ts
import { ReadRouting } from "@awthaq/sql";

const AppLive = Layer.mergeAll(/* … */).pipe(
  Layer.provide(ReadRouting.replica(PgReplicaLive)), // PgReplicaLive: a Layer<SqlClient> for the replica
);
```

What may read the replica is decided per read, and the default is the primary: writes, the `UserStore` and `AccountStore` reads, `SessionStore` point reads and CAS, and everything in `VerificationStore` are always primary — a revoked or rotated session is authoritative on the very next read (ADR-EA-014). Only `SessionStore.listLive({ …, consistency: "eventual" })` (a device list; never a liveness check) and `AuditLogStore.select`/`pageAfter` (the caller passes the consistency; `"authoritative"` forces the primary) may use it. Read-your-writes: the session adapter's writes capture the causal token themselves (`SessionStore.insert`, `rotate`, `remove`, `removeForUser`, `flagReuse`; a service of your own that writes elsewhere wraps its write in `ReadRouting.captureToken`); eventual reads on that fiber then use the replica only after it has replayed past the write (Postgres: `pg_last_wal_replay_lsn()`), else the primary. The token does not cross requests yet (ADR-EA-024, decision 4). Replication lag is otherwise the replica's own; monitor it, and treat an eventual listing as up to that stale.

## Testing

```
pnpm --filter @awthaq/sql test    # :memory: SQLite, a temp-file WAL database, and the no-server Postgres decode cases
pnpm run test:pg                  # + the real-Postgres suites, against a throwaway postgres:16 container
```

`@awthaq/test`'s `StoreContract` holds one suite per port, `RateLimiterStore` included (every operation carries a verdict), and runs them on the `Ref` adapters, `:memory:` SQLite, a WAL file, libSQL and Postgres, so a case added there runs on every adapter and dialect; what only SQL can show (ciphertext at rest, query plans, statement spans, timestamps on disk, two-connection locking) is tested once beside its adapter, with `test/support/FaultySql.ts` failing a statement at the SQL client for the failure-mapping and retry cases. `AWTHAQ_POSTGRES_URL` points the Postgres suites at an existing server instead; they drop and recreate the core tables, so use a scratch database. Without it the `*.postgres.test.ts` files skip.

The plugin record-store suites (admin, jwt, organization, passkey, roles, qadi claims, migrate-better-auth) build their database through `TestSql` (`import { TestSql } from "@awthaq/test"`, `packages/test/src/TestSql.ts`): `:memory:` SQLite normally, but under `AWTHAQ_POSTGRES_URL` the _same tests_ run on Postgres, each suite in its own schema, which is what `pnpm run test:pg` does. `TestSql.injectFailure` makes an atomicity test fail a statement for real on either dialect.

## Migrating from another auth system

- Auth.js / NextAuth: [`docs/migrations/authjs.md`](../../docs/migrations/authjs.md) (users, OAuth accounts, bcrypt Credentials hashes, and bridging database-strategy sessions with no forced re-login).
- Better Auth: `@awthaq/migrate-better-auth`. Auth0: `@awthaq/migrate-auth0`.

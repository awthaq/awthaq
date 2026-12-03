# Technology Stack

**Project:** awthaq, milestone v1.1 Architecture Deepening (batch 4)
**Researched:** 2026-12-01
**Overall confidence:** HIGH for what is installed and already used in the repo (read from `node_modules/.pnpm/effect@4.1.2` and the repo); MEDIUM for Postgres collation behaviour (reasoned from Postgres semantics plus the repo's own Phase 3 measurement on `postgres:16`; not re-measured here)

## Verdict

**Add no new dependencies. Change no versions.** All six deepenings are restructurings on primitives that already exist in the installed `effect@4.1.2`, in `@awthaq/sql`, and in `@awthaq/test`. Every capability asked about is already in the tree:

| Need | Already present | Where |
|------|-----------------|-------|
| One declaration -> memory `Order` and SQL `ORDER BY`/seek | `Keyset.Declaration`, `Keyset.window`, `KeysetSql.make` (`Seek.after`, `Seek.orderBy`) | `packages/ports/src/Keyset.ts`, `packages/sql/src/KeysetSql.ts` |
| Postgres advisory lock + in-lock re-check, SQLite no-op | `SqlStore.atomically(sql, key)` (`pg_advisory_xact_lock(hashtextextended(key, 0))`, savepoint when nested) | `packages/sql/src/SqlStore.ts` |
| Subscribe-before-publish | `AuthEvents.subscribe` (scoped `PubSub.subscribe`, registered synchronously) | `packages/core/src/AuthEvents.ts:371` |
| Awaitable recording with deadlines under `TestClock` | `TestMailbox` (`SubscriptionRef` + `PubSub`, real-clock deadlines) | `packages/test/src/TestMailbox.ts` |

### Version baseline (verified, not assumed)

- `pnpm-workspace.yaml` catalog: `effect ^4.1.2`, every `@effect/*` `^4.1.2`, `vitest 5.0.2`, `typescript 7.0.2`, `@effect/tsgo 0.67.4`. Peer catalog `^4.1.0`.
- `node_modules/.pnpm` still holds stale `effect@4.0.0-rc.116` beside `effect@4.1.2`. Nothing in the lockfile importers points at rc.116. **Read `effect@4.1.2/node_modules/effect/src`**, never the rc.116 directory.
- Import paths have no `unstable/` segment: `effect/sql/SqlClient`, `effect/sql/Statement`. `sql/*` is `@stability unstable` in 4.1 (catalog comment already records this): a later 4.x minor can change `Statement.Fragment`/`sql.csv`/`onDialectOrElse`, which is exactly the surface `KeysetSql` and `SqlStore` depend on. Keep these calls inside those two modules so a minor bump has one place to fix.
- Context7 (`/effect-ts/effect-smol`, migration guide) confirms v4 `forkChild`/`forkDetach`/`forkScoped`/`forkIn` all take `{ startImmediately, uninterruptible }`; matches `Effect.ts` 4.1.2.

## Recommended Stack (unchanged)

### Core Framework
| Technology | Version (installed) | Purpose | Why |
|------------|---------------------|---------|-----|
| effect | 4.1.2 | `Order`, `PubSub`, `Stream`, `SubscriptionRef`, `SqlClient`/`Statement` | Every primitive the six candidates need exists in it |
| @effect/vitest | 4.1.2 | `it.effect`, `TestClock` | Unchanged; recorder must be written to work under `TestClock` |

### Database
| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| @effect/sql-pg | 4.1.2 | Postgres driver; CI image `postgres:16` (Debian, `en_US.utf8`), local `test:pg` image `postgres:16-alpine` | Advisory locks and collation behaviour are tested here; no change |
| @effect/sql-sqlite-node | 4.1.2 | SQLite driver | Single transaction at a time (one-permit semaphore), so no lock needed |
| @effect/sql-libsql | 4.1.2 | libsql driver | Present in the repo; **not verified** to share the sqlite-node one-permit transaction acquirer. Check before claiming the "SQLite takes no lock" rule covers it |

### Infrastructure
None added.

### Supporting Libraries
None added. `hash-wasm`, `@qadi/*`, `@effect-cucumber/*` unchanged and unrelated.

## Findings per question

### (a) One declaration -> `Order` and SQL fragment

**Use what exists; extend it, do not replace it.**

- `Keyset.key({ column, direction, order, row, cursor })` already builds one `Key` holding both the in-memory `Order<Row>` (`Order.mapInput`, `Order.flip` for `desc`) and the SQL `column`/`direction`. `Keyset.window` sorts with `Order.combineAll(keys.map(k => k.rows))`. `KeysetSql.make` reads `column`/`direction` and emits `sql.csv([...sql\`${sql(col)} ASC\`])` plus the row-value `(c1, c2) > (?, ?)`.
- Effect API facts (read from `Order.ts`, `Statement.ts` 4.1.2): `Order.make` wraps the comparator with `self === that ? 0 : compare(...)`; `Order.String` is `self < that ? -1 : 1`, i.e. **JS UTF-16 code-unit order**, the same as `<` on strings. `sql(identifier)` escapes through the dialect compiler; `sql.csv` joins fragments; `sql.onDialectOrElse` branches per dialect. These are all that is needed.
- **Unpaged lists (candidate 1):** `Seek.orderBy(sql)` already stands alone; an unpaged listing needs `ORDER BY ${seek.orderBy(sql)}` with no `after` and no `LIMIT`. Add a memory twin `Keyset.sorted(declaration, rows)` (the `.sort(byKeys)` half of `window`, factored out so `window` calls it). No new library, about ten lines.
- **Mixed-direction declarations** are refused by `KeysetSql.make` (no row-value form). Keep refusing; the unpaged `ORDER BY` could allow them (an `ORDER BY a ASC, b DESC` is valid SQL) but only add that if a real listing needs it. Do not widen speculatively.
- **"Undeclared order fails the RecordsContract":** this is a contract-suite assertion in `packages/test/src/internal/storeContract`, not a library concern. The mechanism that fits the existing code: each listing method is registered with its `Declaration`; the contract inserts rows in shuffled order and asserts the result equals `Keyset.sorted(declaration, rows)`. Precedent: `users.ts:65` already writes expected code-unit order independently of the declaration under test; keep that independence.
- **WebhookRecords.listDeliveries:** it sorts with `localeCompare` and filters with `<`. `localeCompare` is ICU/host-locale dependent in JS (not code-unit), so it disagrees with the filter and varies across hosts. Replace with a declared `Keyset` using `Order.String` (via `Keyset.chronological`); do not call `localeCompare` anywhere on ids.
- **OFFSET paging (Membership/Scim):** replace with `Keyset.paginate` + `KeysetSql.after`. OFFSET also needs the `LIMIT 9007199254740991` workaround at `MembershipRecords.ts:642`; keyset removes it.

### (b) Advisory locks: Postgres and SQLite

**`SqlStore.atomically(sql, key)` is already the gate primitive; the live-organization gate is a thin module on top of it, not new SQL.**

- Postgres: `pg_advisory_xact_lock(hashtextextended(key, 0))` is transaction-scoped (released at commit/rollback, safe under transaction-mode pgbouncer, no manual unlock path). 64-bit hash; a collision only adds serialisation. Never use session-level `pg_advisory_lock`: a leaked lock on a pooled connection outlives the request.
- It is **re-entrant within one session**: taking the same key again inside the same transaction succeeds (locks stack and release together at transaction end). So a child write that gates on the org inside a lifecycle that already holds the org lock does not self-deadlock. The deadlock risks are cross-key ordering, which Phase 4 already hit (update-vs-remove, opposite-order two-organization). **Rule: the gate's org key is always taken first**, before `DomainClaims`' `organization_domain_claim:org:<id>` and before any child-table key. Document the order in one comment at the gate and add the red Postgres race test with two concurrent transactions.
- **In-lock re-check:** a Postgres statement at the default READ COMMITTED isolation takes a fresh snapshot per statement, so after the lock is granted a `SELECT ... FROM organization WHERE id = ?` sees every row committed by the previous lock holder. This is why advisory-lock-then-recheck is correct. It would **not** hold under REPEATABLE READ/SERIALIZABLE (snapshot fixed at first statement). Confirm no code path opens the transaction at a stronger level before relying on it (the `SqlTransaction`/`withTransaction` wrapper uses the default today; grep before the phase).
- SQLite: no lock, by construction. A `sql-sqlite-node` client runs one transaction at a time (transaction acquirer holds a one-permit semaphore); a second writer process gets `SQLITE_BUSY` (transient `StoreUnavailable`), never a skewed read. `SqlStore.atomically` already encodes this with `onDialectOrElse({ pg, orElse: Effect.void })`. The gate keeps the **same re-check** on SQLite (cheap, and keeps one code path), only the lock is dialect-skipped.
- **Nesting:** `atomically` uses `SqlTransaction.transactional`, which is a savepoint inside a caller's transaction. The gate must not open a second top-level transaction around an already-open one; routing every call through `atomically` guarantees this.
- **Considered and not chosen:** `SELECT ... FOR SHARE` on the organization row for child writers and `FOR UPDATE` for suspend/remove. It is the more Postgres-native parent/child guard and lets child writers run concurrently, but SQLite has no `FOR SHARE` (needs an `onDialect` branch), and an advisory key is what `OrganizationConnectionLifecycle`, `DomainClaims` and `SqlStore` already speak. One mechanism beats two. Revisit only if per-org child-write throughput becomes a measured problem (it will not for an auth runtime).
- No new library: nothing in `@effect/sql` wraps advisory locks, and nothing should (a wrapper library would hide the lock key, which the gate must expose for ordering).

### (c) PubSub / Stream subscribe-before-publish (test event recorder)

**Subscribe in the layer build, drain in a scoped fork. Use `AuthEvents.subscribe`, not `AuthEvents.stream`.**

- `PubSub.subscribe(pubsub)` is `Effect.uninterruptible` and registers the subscription synchronously, adding an unsubscribe finalizer to the caller's `Scope`. It returns `Effect<Subscription, never, Scope>`.
- `Stream.fromPubSub(pubsub)` is **lazy**: `Channel.fromPubSubArray` is `unwrap(PubSub.subscribe(...))`, so the subscription is made only when the stream is *run*. If the run is forked and the fork is merely scheduled, a publish can beat it. That is the reproduced bug in `EventCapture.ts` and the reason `startImmediately: true` is on the fork today: it runs the fiber synchronously to its first suspension, which is past `subscribe`.
- `AuthEvents.subscribe` (`PubSub.subscribe(pubsub).pipe(Effect.map(Stream.fromSubscription))`) performs the registration **when the effect runs**, so after `yield* events.subscribe` returns, no later publish can be missed regardless of how the drain fiber is scheduled. This removes the timing hazard at its source. The existing unit test in `packages/core/test/AuthEvents.test.ts` states the same ("`subscribe`, below, has no such window").
- **But keep `startImmediately: true` on the drain fork.** `EventCapture.ts` records that rebuilding on `subscribe` with a plain fork failed five AdminWorld scenarios, because steps read the Ref without polling; `startImmediately` parks the drain fiber on the queue so a publish wakes it earlier. Subscription registration (correctness) and drain wake-up timing (what steps observe) are two separate properties; the recorder needs both: `const stream = yield* events.subscribe; yield* stream.pipe(filter, Stream.runForEach(record), Effect.forkScoped({ startImmediately: true }))`.
- **Do not make the 58 steps depend on timing.** Back the recorder with `SubscriptionRef<ReadonlyArray<Published>>` (as `TestMailbox` does) and expose `events` (current snapshot), `waitFor(match, { nth, timeout })` that wakes on change, and `refute(match, { window })`. Steps that read without polling migrate to `waitFor`, which is deterministic.
- **Deadlines must be real-clock.** Suites run under `TestClock`, so `Effect.timeout`/`sleep` never fire. `TestMailbox` uses `setTimeout`; copy that exactly.
- **Bus is lossy by design:** `AuthEvents` is `PubSub.dropping(CAPACITY = 1024)` (at-most-once; overflow dropped and counted). The recorder's drain is a `Ref` update, so it keeps up; but a recorder that parks (e.g. `waitFor` inside the drain) would drop. Keep the drain free of effects that can suspend. Recording is not replay: for audit evidence use `AuditLog.replay`.
- **Typing:** accept an optional type predicate (as `captureEvents` does) or an `AuthEvents.is(...)`/`Auth.EventsOf<P>` guard so a World's narrower event type needs no cast.
- Placement: `@awthaq/test` beside `TestMailbox`, exported from `index.ts`. `features/.../EventCapture.ts` becomes a re-export or is deleted once the 58 sites move. Mind the `pnpm circular` rule (`internal/` modules never import the facade) and `knip` (delete the old helper when the last caller moves).

### (d) ORDER BY collation on text ids: Postgres vs SQLite vs JS

| Engine | Text comparison | Consequence |
|--------|-----------------|-------------|
| JS (`Order.String`, `<`) | UTF-16 code units | The memory twin |
| SQLite (default `BINARY`) | `memcmp` of UTF-8 bytes | Equals code-unit order except where astral characters (surrogate pairs, > U+FFFF) are compared with U+E000-U+FFFF; irrelevant for ASCII ids |
| Postgres `en_US.utf8` (CI `postgres:16` Debian image; glibc or ICU linguistic) | Locale collation: case-insensitive first pass, punctuation ignored at first level | `a < B` (JS: `B < a`); `"a-b" ` vs `"ab"` order differs from bytes |
| Postgres `postgres:16-alpine` (local `test:pg`; musl) | Effectively byte order | **Hides drift that Debian CI shows** (already recorded in Key Decisions, Phase 3) |
| Postgres `COLLATE "C"` | Byte order of UTF-8 (equals SQLite `BINARY`) | Matches SQLite; matches JS for BMP |

What this means for the six deepenings:

- **Canonical ids (uuid v7 text) are safe unchanged:** fixed-width lowercase hex with hyphens at fixed positions sorts identically in all four. This is why Phase 3 decided *no `COLLATE "C"`* and asserted self-consistency for mixed-case, exact order for canonical ids. Keep that decision for id tie-breaks.
- **Human-readable text keys are not safe.** `DomainClaims` orders by `domain` (`ConnectionRecords.ts:593`, `SamlRecords.ts:710` today: `ORDER BY domain`). Domains contain `.` and `-`, which glibc `en_US` ignores at the first comparison level, so Postgres order differs from the memory twin. The declared order for domain-keyed listings must be byte order on every engine.
- **Mechanism, no dependency:** precedent exists in-repo (`AuditLogStoreSql.ts:132`, `RelayCursorStoreSql.ts:47`): `COLLATE "C"` on Postgres, plain on SQLite, via `onDialectOrElse`. Note `COLLATE "C"` is **invalid SQLite** (it would need `BINARY`), hence the branch. If the declared order needs this, give `Keyset.key` an optional `collation: "binary"` and have `KeysetSql` emit the pg-only `COLLATE "C"` for that key in both `orderBy` and `after`. Default stays "no collation" so uuid listings keep their index use. **MEDIUM confidence:** that `(a, b COLLATE "C") > (?, ?)` plans as expected on Postgres 16 must be confirmed in the red contract test, not assumed.
- **Index cost:** an `ORDER BY "createdAt", id COLLATE "C"` cannot be satisfied by a default-collation `(createdAt, id)` index beyond the `createdAt` prefix (an incremental sort on top). Acceptable for the small per-organization lists here. The alternative (declaring the column `COLLATE "C"` in a new migration) rewrites indexes; not worth it for this milestone.
- **Timestamps are not a collation issue:** `createdAt` is `TIMESTAMPTZ` on Postgres and ISO `TEXT` on SQLite (`SqlDdl` dialect tokens). Both sort chronologically; compare in JS through `DateTime.Order`, never as strings.
- **Postgres 17+ option (do not adopt now):** the `builtin` collation provider with `C.UTF-8` gives byte-ish ordering without glibc dependence. Out of scope; CI and local images are 16.
- **Operational note:** glibc/ICU collation version changes can silently corrupt text indexes on a base-image upgrade. Another reason not to make correctness depend on locale collation for any key whose order is part of a contract.

## Candidates 2, 5, 6: stack impact

None beyond what is above. For completeness:

- **DomainClaims as sole index (2):** drop two tables via the plugin migration system already in use (`OrganizationMigrations.ts`, SAML migrations). SQLite dropping a table with dependents needs the usual care; no library. Domain ordering: see (d).
- **Tenancy catalogue (5):** `CoreTables` already exists (Phase 5). This is a code merge of `Auth.ts` `checkTenancy` and `TenantScope.coverage`; the existing drift guard (SQLite and Postgres) is the safety net. Pure TypeScript.
- **Credentials (6):** resolving a request in one call is `Effect.gen` composition inside `packages/server/src/Credentials.ts` + `internal/`; `@awthaq/web` stops decorating `PrincipalResolver` (a `Layer` change, compile-checked by the plugin typing). No library.

## Alternatives Considered

| Category | Recommended | Alternative | Why Not |
|----------|-------------|-------------|---------|
| Order+SQL | Extend `Keyset.Declaration`/`KeysetSql` | A query builder (Kysely/Drizzle) for typed ORDER BY | New dependency to solve a solved problem; breaks the dialect-neutral `Statement.Fragment` model |
| Org write gate | Advisory lock via `SqlStore.atomically` | `SELECT ... FOR SHARE/UPDATE` on org row | Not portable to SQLite without a branch; second mechanism beside the one Phase 4 uses |
| Org write gate | `xact` advisory lock | Session `pg_advisory_lock` | Leaks across pooled connections; manual unlock |
| Event recorder | `AuthEvents.subscribe` + `SubscriptionRef` | `AuthEvents.stream` + `startImmediately` alone | Correct only through fork scheduling; steps keep depending on timing |
| Event recorder | In-house, beside `TestMailbox` | `Effect.Stream` helpers from a test lib | No dependency needed; `TestMailbox` is the proven shape |
| Id ordering | Keep default collation for uuid ids; opt-in `COLLATE "C"` for human text keys | `COLLATE "C"` everywhere / column-level collation migration | Loses index use, rewrites indexes, contradicts Phase 3 decision without need |
| Text compare in JS | `Order.String` | `localeCompare` | Host-locale dependent; the WebhookRecords bug |

## Installation

```bash
# Nothing to install. No dependency or version changes.
# Verify the baseline before starting a phase:
pnpm install --frozen-lockfile
pnpm test:pg   # advisory-lock and collation work is only proven on Postgres
```

## What NOT to add

- No query builder, ORM, locking library or event-bus testing library.
- No `effect` or `@effect/*` bump during this milestone: `sql/*` is `@stability unstable`, and the three modules touched (`KeysetSql`, `SqlStore`, `Statement` use) are exactly its surface. A bump would confound behaviour-preserving refactors.
- No `COLLATE "C"` on id tie-breaks; no `localeCompare` on stored values; no session-level advisory locks.

## Sources

- `/Users/mohammadalmechkor/Projects/Perso/awthaq/node_modules/.pnpm/effect@4.1.2/node_modules/effect/src` (`Order.ts`, `PubSub.ts` `subscribe`, `Channel.ts` `fromPubSubArray`, `Stream.ts` `fromPubSub`/`fromSubscription`, `Effect.ts` `forkScoped`, `sql/Statement.ts`, `sql/SqlClient.ts`): HIGH (installed source)
- Repo: `packages/ports/src/Keyset.ts`, `packages/sql/src/KeysetSql.ts`, `packages/sql/src/SqlStore.ts`, `packages/core/src/AuthEvents.ts`, `packages/core/test/AuthEvents.test.ts`, `features/step-definitions/shared/EventCapture.ts`, `packages/test/src/TestMailbox.ts`, `packages/sql/src/AuditLogStoreSql.ts`, `.planning/PROJECT.md` Key Decisions (Phases 3-4): HIGH
- Context7 `/effect-ts/effect-smol` migration/forking.md (fork options in v4): HIGH
- Postgres semantics for advisory locks, READ COMMITTED per-statement snapshots, locale collation: MEDIUM (general knowledge; not re-fetched this session, the Phase 3 `postgres:16` Debian measurement is the in-repo evidence)
- The `research-plan`/`research-store` cache seam was not used: every question was answerable from installed source and the repo, so no provider fetch was warranted.

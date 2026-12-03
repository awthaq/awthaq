// @awthaq/test — Rendezvous
//
// A two-party (or n-party) meeting point for tests that force an interleaving. Plan 14: two federated sign-ins for
// one new identity must both read the account anchor before either writes, so the loser of the race is exercised
// deterministically instead of by luck. `anchorReadsMeet(2)` wraps `Accounts` so that the first two anchor reads
// finish only once both have happened; no write can slip between them.

import { Accounts } from "@awthaq/core";
import { SqlTransaction } from "@awthaq/ports";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as SqlClient from "effect/sql/SqlClient";

/** A one-shot meeting point: the first `parties - 1` arrivals wait for the last; later arrivals pass straight through. */
export const make = (parties: number) =>
  Effect.gen(function* () {
    const arrived = yield* Ref.make(0);
    const open = yield* Deferred.make<void>();
    const arrive = Effect.flatMap(
      Ref.updateAndGet(arrived, (n) => n + 1),
      (n) =>
        n >= parties ? Effect.asVoid(Deferred.succeed(open, undefined)) : Deferred.await(open),
    );
    return { arrive };
  });

/** `Accounts` whose anchor read meets `parties` callers before any of them goes on. */
export const anchorReadsMeet = (parties: number) =>
  Layer.effect(
    Accounts.Accounts,
    Effect.gen(function* () {
      const inner = yield* Accounts.Accounts;
      const meeting = yield* make(parties);
      return Accounts.Accounts.of({
        ...inner,
        findByProviderSubject: (providerId, subject, issuer) =>
          Effect.tap(
            inner.findByProviderSubject(providerId, subject, issuer),
            () => meeting.arrive,
          ),
      });
    }),
  );

/**
 * Plan 25: a veto-tap handler that holds every caller until `parties` of them have arrived, then lets them all
 * through, so each caller's early check has run before any of them writes. A deterministic interleaving, not a
 * timing race: the domain regression tests use it to prove that a system module relies on the store primitive
 * (the authority), not on its own pre-check. `Rendezvous.held(8)` passed to `Point.tap(...)`.
 */
export const held = (parties: number) => {
  const arrived = Ref.makeUnsafe(0);
  const open = Deferred.makeUnsafe<void>();
  return <A>(input: A) =>
    Effect.as(
      Effect.flatMap(
        Ref.updateAndGet(arrived, (n) => n + 1),
        (n) =>
          n >= parties ? Effect.asVoid(Deferred.succeed(open, undefined)) : Deferred.await(open),
      ),
      input,
    );
};

// ---- Postgres advisory-lock probes (ADR-EA-041, phase 11) ------------------------------------------------------
//
// Race tests force an interleaving by what each session waits on, not by elapsed time. These helpers read
// `pg_locks` for that, and park a write on a latch lock. Postgres only; a number is the raw lock key, a string is
// hashed as `SqlStore.atomically` does (`hashtextextended(key, 0)`).

const keyHash = (sql: SqlClient.SqlClient, key: number | string) =>
  typeof key === "string" ? sql`hashtextextended(${key}, 0)` : sql`${key}::bigint`;

const modeFilter = (sql: SqlClient.SqlClient, mode: "shared" | "exclusive" | undefined) =>
  mode === "shared"
    ? sql`AND mode = 'ShareLock'`
    : mode === "exclusive"
      ? sql`AND mode = 'ExclusiveLock'`
      : sql`AND TRUE`;

/**
 * Resolves once at least `waiters` (default 1) sessions wait on the advisory lock `key`, ignoring other test files'
 * waiters in the shared database. `mode` tells a waiting shared request (`ShareLock`) from a waiting exclusive one
 * (`ExclusiveLock`); absent, either counts. Run it under `it.live`: its schedule never fires on `TestClock`.
 */
export const waitForAdvisoryWaiter = (
  key: number | string,
  options?: { readonly mode?: "shared" | "exclusive"; readonly waiters?: number },
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<{ readonly n: number }>`
      WITH k AS (SELECT ${keyHash(sql, key)} AS h)
      SELECT count(*)::int AS n FROM pg_locks, k
      WHERE locktype = 'advisory' AND objsubid = 1 AND NOT granted ${modeFilter(sql, options?.mode)}
        AND classid::bigint = ((k.h >> 32) & 4294967295) AND objid::bigint = (k.h & 4294967295)`.pipe(
      Effect.orDie,
    );
    return rows[0]?.n ?? 0;
  }).pipe(
    Effect.repeat({
      until: (waiting) => waiting >= (options?.waiters ?? 1),
      schedule: Schedule.spaced("20 millis"),
    }),
    Effect.timeout("10 seconds"),
    Effect.orDie,
    Effect.asVoid,
  );

/**
 * Resolves once at least `waiters` (default 1) sessions wait on a row lock (a `transactionid` or `tuple` wait) of
 * `table`. The advisory probe cannot see this: a blocked `UPDATE` or `DELETE` waits on another transaction, not on an
 * advisory key. `to_regclass` resolves `table` through the connection's `search_path`, so only the caller's schema
 * counts and other test files' waiters in the shared database are ignored. Run it under `it.live`: its schedule
 * never fires on `TestClock`.
 */
export const waitForRowLockWaiter = (table: string, options?: { readonly waiters?: number }) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rows = yield* sql<{ readonly n: number }>`
      SELECT count(*)::int AS n FROM pg_locks l
      WHERE l.locktype = 'relation' AND l.granted AND l.relation = to_regclass(${table})::oid
        AND l.pid IN (
          SELECT pid FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND wait_event IN ('transactionid', 'tuple'))`.pipe(
      Effect.orDie,
    );
    return rows[0]?.n ?? 0;
  }).pipe(
    Effect.repeat({
      until: (waiting) => waiting >= (options?.waiters ?? 1),
      schedule: Schedule.spaced("20 millis"),
    }),
    Effect.timeout("10 seconds"),
    Effect.orDie,
    Effect.asVoid,
  );

/**
 * Whether the connection running this holds the advisory lock `key` (granted, in `mode` when given). Needs no
 * requirement: a veto tap's handler has none, so it reads the client with `serviceOption` and answers `false`
 * without one or off Postgres. Run it inside the unit being probed: the query uses that unit's connection.
 */
export const holdsAdvisoryLock = (
  key: number | string,
  options?: { readonly mode?: "shared" | "exclusive" },
): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    const found = yield* Effect.serviceOption(SqlClient.SqlClient);
    if (Option.isNone(found)) return false;
    const sql = found.value;
    return yield* sql.onDialectOrElse({
      pg: () =>
        sql<{ readonly n: number }>`
          WITH k AS (SELECT ${keyHash(sql, key)} AS h)
          SELECT count(*)::int AS n FROM pg_locks, k
          WHERE locktype = 'advisory' AND objsubid = 1 AND granted AND pid = pg_backend_pid()
            ${modeFilter(sql, options?.mode)}
            AND classid::bigint = ((k.h >> 32) & 4294967295) AND objid::bigint = (k.h & 4294967295)`.pipe(
          Effect.map((rows) => (rows[0]?.n ?? 0) > 0),
        ),
      orElse: () => Effect.succeed(false),
    });
  }).pipe(Effect.orDie);

/** A transaction that holds the latch lock `key` until `release`, so a latch trigger blocks until the test lets it go. */
export const holdAdvisoryLatch = (key: number) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const held = yield* Deferred.make<void>();
    const released = yield* Deferred.make<void>();
    const holder = yield* Effect.forkChild(
      SqlTransaction.transactional(sql)(
        Effect.gen(function* () {
          yield* sql`SELECT pg_advisory_xact_lock(${key})`;
          yield* Deferred.succeed(held, undefined);
          yield* Deferred.await(released);
        }),
      ).pipe(Effect.orDie),
    );
    // A holder that fails before it holds the lock never completes `held`: surface its failure instead of waiting.
    yield* Effect.raceFirst(Deferred.await(held), Fiber.join(holder));
    return {
      release: Deferred.succeed(released, undefined).pipe(Effect.andThen(Fiber.join(holder))),
    };
  });

/**
 * Runs `effect` with a statement-level `BEFORE <event>` trigger (`INSERT`, `DELETE` or `UPDATE`) on `table` that takes the latch lock `key` before the
 * write (a statement trigger's return value is ignored, so the write still lands once the latch opens), dropped
 * afterwards whatever happens. Pair it with `holdAdvisoryLatch(key)`.
 */
export const withLatchTrigger =
  (options: {
    readonly name: string;
    readonly table: string;
    readonly event: "INSERT" | "DELETE" | "UPDATE";
    readonly key: number;
  }) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql
        .unsafe(
          `CREATE OR REPLACE FUNCTION ${options.name}() RETURNS trigger LANGUAGE plpgsql AS $$
           BEGIN PERFORM pg_advisory_xact_lock(${options.key}); RETURN NULL; END $$`,
        )
        .pipe(Effect.orDie);
      yield* sql
        .unsafe(
          `CREATE TRIGGER ${options.name} BEFORE ${options.event} ON ${options.table}
           FOR EACH STATEMENT EXECUTE FUNCTION ${options.name}()`,
        )
        .pipe(Effect.orDie);
      return yield* effect.pipe(
        Effect.ensuring(
          sql
            .unsafe(`DROP TRIGGER IF EXISTS ${options.name} ON ${options.table}`)
            .pipe(
              Effect.andThen(sql.unsafe(`DROP FUNCTION IF EXISTS ${options.name}()`)),
              Effect.orDie,
            ),
        ),
      );
    });

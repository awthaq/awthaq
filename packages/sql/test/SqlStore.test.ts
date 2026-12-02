// Plan 02, phase 1: `SqlStore`, the wrapper every SQL store adapter runs a primitive through.
// A transient failure is retried at the top level only: inside a caller's transaction the retry
// belongs to the caller (a Postgres deadlock aborts the whole transaction, so retrying one
// savepoint would be wrong). The retrying cases run on the real clock (`it.live`): the backoff is
// the production schedule.
import { SqlTransaction } from "@awthaq/ports";
import * as SqliteClient from "@effect/sql-sqlite-node/SqliteClient";
import { assert, describe, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Ref from "effect/Ref";
import * as SqlClient from "effect/sql/SqlClient";
import { ConnectionError, SqlError } from "effect/sql/SqlError";
import * as Rendezvous from "../../test/src/Rendezvous.ts";
import * as TestSql from "../../test/src/TestSql.ts";
import * as SqlStore from "../src/SqlStore.ts";

const SqlLive = SqliteClient.layer({ filename: ":memory:" });

const transient = () => new SqlError({ reason: new ConnectionError({ cause: new Error("down") }) });

/** Fails `failures` times with a retryable error, then succeeds; `calls` says how often it ran. */
const flaky = (failures: number) => {
  const state = { calls: 0 };
  const effect = Effect.suspend(() => {
    state.calls += 1;
    return state.calls <= failures ? Effect.fail(transient()) : Effect.succeed("ok");
  });
  return { state, effect };
};

describe("SqlStore.make(sql).write", () => {
  it.live("retries a transient failure at the top level, then succeeds", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const probe = flaky(2);
      const result = yield* probe.effect.pipe(SqlStore.make(sql).write("Probe.write"));
      assert.strictEqual(result, "ok");
      assert.strictEqual(probe.state.calls, 3);
    }).pipe(Effect.provide(SqlLive)),
  );

  it.live("gives up as StoreUnavailable naming the operation once the retries are spent", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const probe = flaky(100);
      const failure = yield* probe.effect.pipe(
        SqlStore.make(sql).write("Probe.write"),
        Effect.flip,
      );
      assert.strictEqual(failure._tag, "StoreUnavailable");
      assert.strictEqual(failure.operation, "Probe.write");
      assert.strictEqual(probe.state.calls, 4);
    }).pipe(Effect.provide(SqlLive)),
  );

  it.live("does not retry inside a caller's transaction", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const probe = flaky(100);
      const failure = yield* sql
        .withTransaction(probe.effect.pipe(SqlStore.make(sql).write("Probe.write")))
        .pipe(Effect.flip);
      assert.strictEqual(failure._tag, "StoreUnavailable");
      assert.strictEqual(probe.state.calls, 1);
    }).pipe(Effect.provide(SqlLive)),
  );
});

describe("SqlStore.make(sql).read", () => {
  it.effect("never retries", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const probe = flaky(100);
      const failure = yield* probe.effect.pipe(SqlStore.make(sql).read("Probe.read"), Effect.flip);
      assert.strictEqual(failure._tag, "StoreUnavailable");
      assert.strictEqual(probe.state.calls, 1);
    }).pipe(Effect.provide(SqlLive)),
  );
});

describe("SqlStore.drainBatches", () => {
  it.effect("runs bounded steps until one comes back short and totals them", () =>
    Effect.gen(function* () {
      const remaining = { rows: 2500 };
      const total = yield* SqlStore.drainBatches((limit) =>
        Effect.sync(() => {
          const deleted = Math.min(limit, remaining.rows);
          remaining.rows -= deleted;
          return deleted;
        }),
      );
      assert.strictEqual(total, 2500);
      assert.strictEqual(remaining.rows, 0);
    }),
  );
});

// Plan 25 ticket 06 (ADR-EA-041 decision 9): `SqlStore.atomically(sql, key)` is one transaction
// that first takes an exclusive lock named `key`. Two writers naming the same key never interleave
// their read-modify-write; on SQLite the client already runs one transaction at a time. Runs on
// SQLite `:memory:` and, under `pnpm test:pg`, on Postgres (where the lock is what does the work).
describe("SqlStore.atomically", () => {
  const Live = TestSql.layer("sql_SqlStore_atomically");

  const setup = Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql.unsafe(`DROP TABLE IF EXISTS atomically_counter`);
    yield* sql.unsafe(`CREATE TABLE atomically_counter (k TEXT PRIMARY KEY, n INTEGER NOT NULL)`);
    yield* sql`INSERT INTO atomically_counter (k, n) VALUES ('a', 0), ('b', 0)`;
    const log = yield* Ref.make<ReadonlyArray<string>>([]);
    const note = (entry: string) => Ref.update(log, (entries) => [...entries, entry]);
    /** Read the counter, wait, write it back plus one: a lost update unless it is atomic. */
    const bump = (row: string, label: string) =>
      Effect.gen(function* () {
        const [found] = yield* sql<{
          readonly n: number;
        }>`SELECT n FROM atomically_counter WHERE k = ${row}`;
        yield* note(`${label}:read`);
        yield* Effect.sleep("50 millis");
        yield* sql`UPDATE atomically_counter SET n = ${Number(found?.n ?? 0) + 1} WHERE k = ${row}`;
        yield* note(`${label}:write`);
      });
    const count = (row: string) =>
      Effect.map(
        sql<{ readonly n: number }>`SELECT n FROM atomically_counter WHERE k = ${row}`,
        ([found]) => Number(found?.n ?? -1),
      );
    return { sql, log, bump, count };
  });

  const adjacent = (log: ReadonlyArray<string>, label: string) =>
    log.indexOf(`${label}:write`) === log.indexOf(`${label}:read`) + 1;

  it.live("serialises two read-modify-writes that name the same key", () =>
    Effect.gen(function* () {
      const t = yield* setup;
      yield* Effect.all(
        [
          SqlStore.atomically(t.sql, "probe:a")(t.bump("a", "first")),
          SqlStore.atomically(t.sql, "probe:a")(t.bump("a", "second")),
        ],
        { concurrency: "unbounded" },
      );
      const log = yield* Ref.get(t.log);
      assert.isTrue(adjacent(log, "first") && adjacent(log, "second"), log.join(","));
      assert.strictEqual(yield* t.count("a"), 2);
    }).pipe(Effect.provide(Live)),
  );

  it.live("8 writers of one key lose no update", () =>
    Effect.gen(function* () {
      const t = yield* setup;
      yield* Effect.all(
        Array.from({ length: 8 }, (_, n) =>
          SqlStore.atomically(t.sql, "probe:a")(t.bump("a", `w${n}`)),
        ),
        { concurrency: "unbounded" },
      );
      assert.strictEqual(yield* t.count("a"), 8);
    }).pipe(Effect.provide(Live)),
  );

  it.live("writers of distinct keys do not wait for each other on Postgres", () =>
    Effect.gen(function* () {
      const t = yield* setup;
      yield* Effect.all(
        [
          SqlStore.atomically(t.sql, "probe:a")(t.bump("a", "a")),
          SqlStore.atomically(t.sql, "probe:b")(t.bump("b", "b")),
        ],
        { concurrency: "unbounded" },
      );
      const log = yield* Ref.get(t.log);
      const interleaved = !adjacent(log, "a") || !adjacent(log, "b");
      // Postgres runs both transactions at once; SQLite's client runs one transaction at a time.
      const expected = yield* t.sql.onDialectOrElse({
        pg: () => Effect.succeed(true),
        orElse: () => Effect.succeed(false),
      });
      assert.strictEqual(interleaved, expected, log.join(","));
    }).pipe(Effect.provide(Live)),
  );

  it.live("inside a caller's transaction the lock is held until the outer transaction ends", () =>
    Effect.gen(function* () {
      const t = yield* setup;
      const outer = SqlTransaction.transactional(t.sql)(
        Effect.gen(function* () {
          yield* SqlStore.atomically(t.sql, "probe:a")(t.bump("a", "inner"));
          // The savepoint is released, the lock is not: the competitor still waits.
          yield* Effect.sleep("50 millis");
          yield* Ref.update(t.log, (entries) => [...entries, "outer:end"]);
        }),
      );
      const competitor = Effect.andThen(
        Effect.sleep("10 millis"),
        SqlStore.atomically(t.sql, "probe:a")(t.bump("a", "competitor")),
      );
      yield* Effect.all([outer, competitor], { concurrency: "unbounded" });
      const log = yield* Ref.get(t.log);
      assert.isTrue(log.indexOf("competitor:read") > log.indexOf("outer:end"), log.join(","));
      assert.strictEqual(yield* t.count("a"), 2);
    }).pipe(Effect.provide(Live)),
  );

  it.live("a failure rolls the unit back and releases the lock", () =>
    Effect.gen(function* () {
      const t = yield* setup;
      const failed = yield* SqlStore.atomically(
        t.sql,
        "probe:a",
      )(Effect.andThen(t.bump("a", "doomed"), Effect.fail("refused"))).pipe(Effect.flip);
      assert.strictEqual(failed, "refused");
      assert.strictEqual(yield* t.count("a"), 0);
      yield* SqlStore.atomically(t.sql, "probe:a")(t.bump("a", "next"));
      assert.strictEqual(yield* t.count("a"), 1);
    }).pipe(Effect.provide(Live)),
  );
});

// Phase 11 (LIVE-01): `SqlStore.atomicallyShared(sql, key)` is `atomically`'s shared twin. Shared holders of one
// key coexist, an exclusive holder and a shared one exclude each other either way, and the lock is held until the
// outermost transaction ends. On SQLite the client runs one transaction at a time, so every pair serialises and
// the overlap cases expect that; the lock itself is what does the work on Postgres (`pnpm test:pg`).
describe("SqlStore.atomicallyShared", () => {
  const Live = TestSql.layer("sql_SqlStore_atomicallyShared");

  const setup = Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const onPg = yield* sql.onDialectOrElse({
      pg: () => Effect.succeed(true),
      orElse: () => Effect.succeed(false),
    });
    const log = yield* Ref.make<ReadonlyArray<string>>([]);
    const note = (entry: string) => Ref.update(log, (entries) => [...entries, entry]);
    /** `start:<label>`, a 50 ms hold, `end:<label>`. */
    const work = (label: string) =>
      note(`start:${label}`).pipe(
        Effect.andThen(Effect.sleep("50 millis")),
        Effect.andThen(note(`end:${label}`)),
      );
    return { sql, onPg, log, note, work };
  });

  /** Every `start` is followed at once by its own `end`: nothing ran inside another's hold. */
  const serial = (log: ReadonlyArray<string>) =>
    log.every((entry, i) => !entry.startsWith("start:") || log[i + 1] === `end:${entry.slice(6)}`);

  it.live("two shared holders of one key run at the same time on Postgres", () =>
    Effect.gen(function* () {
      const t = yield* setup;
      yield* Effect.all(
        [
          SqlStore.atomicallyShared(t.sql, "probe:a")(t.work("a")),
          SqlStore.atomicallyShared(t.sql, "probe:a")(t.work("b")),
        ],
        { concurrency: "unbounded" },
      );
      const log = yield* Ref.get(t.log);
      // Postgres runs both at once (both start before either ends); SQLite's client runs one transaction at a time.
      assert.strictEqual(!serial(log), t.onPg, log.join(","));
    }).pipe(Effect.provide(Live)),
  );

  it.live(
    "an exclusive holder and a shared request on one key never overlap, in either order",
    () =>
      Effect.gen(function* () {
        const t = yield* setup;
        yield* Effect.all(
          [
            SqlStore.atomically(t.sql, "probe:a")(t.work("exclusive-first")),
            Effect.sleep("10 millis").pipe(
              Effect.andThen(SqlStore.atomicallyShared(t.sql, "probe:a")(t.work("shared-second"))),
            ),
          ],
          { concurrency: "unbounded" },
        );
        yield* Effect.all(
          [
            SqlStore.atomicallyShared(t.sql, "probe:a")(t.work("shared-first")),
            Effect.sleep("10 millis").pipe(
              Effect.andThen(SqlStore.atomically(t.sql, "probe:a")(t.work("exclusive-second"))),
            ),
          ],
          { concurrency: "unbounded" },
        );
        const log = yield* Ref.get(t.log);
        assert.strictEqual(log.length, 8, log.join(","));
        assert.isTrue(serial(log), log.join(","));
      }).pipe(Effect.provide(Live)),
  );

  it.live("the shared lock is held until the outermost transaction ends", () =>
    Effect.gen(function* () {
      const t = yield* setup;
      const outer = SqlTransaction.transactional(t.sql)(
        SqlStore.atomicallyShared(
          t.sql,
          "probe:a",
        )(Effect.void).pipe(
          // The savepoint is released, the lock is not: the excluder still waits.
          Effect.andThen(Effect.sleep("50 millis")),
          Effect.andThen(t.note("outer:end")),
        ),
      );
      const excluder = Effect.sleep("10 millis").pipe(
        Effect.andThen(SqlStore.atomically(t.sql, "probe:a")(t.note("excluder:in"))),
      );
      yield* Effect.all([outer, excluder], { concurrency: "unbounded" });
      const log = yield* Ref.get(t.log);
      assert.deepStrictEqual(log, ["outer:end", "excluder:in"]);
    }).pipe(Effect.provide(Live)),
  );

  // Postgres releases a lock taken after a savepoint when that savepoint is rolled back, so a nested unit that
  // fails and is caught leaves the outer transaction without the lock; one that succeeds keeps it. This is why
  // every gated write runs through its own `child(...)`: a write under a rolled-back savepoint goes with it.
  it.live(
    "a nested shared unit that fails releases the lock with its savepoint; one that succeeds keeps it",
    () =>
      Effect.gen(function* () {
        const t = yield* setup;
        const held = Rendezvous.holdsAdvisoryLock("probe:a", { mode: "shared" });
        const seen = yield* SqlTransaction.transactional(t.sql)(
          Effect.gen(function* () {
            const failed = yield* SqlStore.atomicallyShared(
              t.sql,
              "probe:a",
            )(Effect.flatMap(held, Effect.fail)).pipe(Effect.flip); // fails with whether it held the lock
            const afterFailed = yield* held;
            yield* SqlStore.atomicallyShared(t.sql, "probe:a")(Effect.void);
            const afterSucceeded = yield* held;
            return { failed, afterFailed, afterSucceeded };
          }),
        );
        assert.deepStrictEqual(seen, {
          failed: t.onPg,
          afterFailed: false,
          afterSucceeded: t.onPg,
        });
      }).pipe(Effect.provide(Live)),
  );

  it.live("a failing shared unit releases the lock and the next exclusive holder runs", () =>
    Effect.gen(function* () {
      const t = yield* setup;
      const failed = yield* SqlStore.atomicallyShared(
        t.sql,
        "probe:a",
      )(Effect.andThen(t.note("doomed"), Effect.fail("refused"))).pipe(Effect.flip);
      assert.strictEqual(failed, "refused");
      yield* SqlStore.atomically(
        t.sql,
        "probe:a",
      )(t.note("next")).pipe(Effect.timeout("5 seconds"));
      assert.deepStrictEqual(yield* Ref.get(t.log), ["doomed", "next"]);
    }).pipe(Effect.provide(Live)),
  );

  it.live("a shared request nested in a unit holding the same key is granted at once", () =>
    Effect.gen(function* () {
      const t = yield* setup;
      // Exclusive then shared (the deletion unit that reads), and shared then shared.
      yield* SqlStore.atomically(
        t.sql,
        "probe:a",
      )(SqlStore.atomicallyShared(t.sql, "probe:a")(t.note("in-exclusive"))).pipe(
        Effect.timeout("5 seconds"),
      );
      yield* SqlStore.atomicallyShared(
        t.sql,
        "probe:a",
      )(SqlStore.atomicallyShared(t.sql, "probe:a")(t.note("in-shared"))).pipe(
        Effect.timeout("5 seconds"),
      );
      assert.deepStrictEqual(yield* Ref.get(t.log), ["in-exclusive", "in-shared"]);
    }).pipe(Effect.provide(Live)),
  );

  it.live(
    "a nested shared request is granted although an excluder is already queued behind the holder",
    () =>
      Effect.gen(function* () {
        const t = yield* setup;
        const holding = yield* Deferred.make<void>();
        const queued = yield* Deferred.make<void>();
        const holder = SqlStore.atomicallyShared(
          t.sql,
          "probe:a",
        )(
          Deferred.succeed(holding, undefined).pipe(
            Effect.andThen(Deferred.await(queued)),
            Effect.andThen(SqlStore.atomicallyShared(t.sql, "probe:a")(t.note("holder:nested"))),
          ),
        );
        const excluder = Deferred.await(holding).pipe(
          Effect.andThen(SqlStore.atomically(t.sql, "probe:a")(t.note("excluder:in"))),
        );
        // On Postgres the nested request waits until the excluder really is queued (a failure here means it was
        // not); SQLite has no lock to queue on, its excluder just waits for the client.
        const excluderQueued = Deferred.await(holding).pipe(
          Effect.andThen(
            t.onPg
              ? Rendezvous.waitForAdvisoryWaiter("probe:a", { mode: "exclusive" })
              : Effect.void,
          ),
          Effect.andThen(Deferred.succeed(queued, undefined)),
        );
        yield* Effect.all([holder, excluder, excluderQueued], { concurrency: "unbounded" }).pipe(
          Effect.timeout("5 seconds"),
        );
        assert.deepStrictEqual(yield* Ref.get(t.log), ["holder:nested", "excluder:in"]);
      }).pipe(Effect.provide(Live)),
  );
});

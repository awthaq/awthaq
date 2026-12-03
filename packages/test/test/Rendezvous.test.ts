// The advisory-lock probes of `Rendezvous` against a real Postgres (skipped without AWTHAQ_POSTGRES_URL): a waiting
// shared request reads `ShareLock` and a waiting exclusive one `ExclusiveLock`, so a race test can tell the two
// apart (research assumption A5, phase 11), `holdsAdvisoryLock` sees the lock from inside its own unit, and (phase
// 14.1) `waitForRowLockWaiter` sees a session waiting on a row while an `UPDATE` latch parks a statement.
import { randomInt } from "node:crypto";
import { SqlTransaction } from "@awthaq/ports";
import { assert, describe, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as SqlClient from "effect/sql/SqlClient";
import * as Rendezvous from "../src/Rendezvous.ts";
import * as TestSql from "../src/TestSql.ts";

const KEY = "probe:rv";
const exclusive = "SELECT pg_advisory_xact_lock(hashtextextended('probe:rv', 0))";
const shared = "SELECT pg_advisory_xact_lock_shared(hashtextextended('probe:rv', 0))";

/**
 * A transaction that takes `statement` and holds until `release`. `held` resolves once the statement returned (the
 * lock is granted), so a test waits on it instead of on elapsed time; a requester that queues behind a holder never
 * resolves it before the holder lets go, so a test waits for that one with `waitForAdvisoryWaiter`.
 */
const session = (statement: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const held = yield* Deferred.make<void>();
    const release = yield* Deferred.make<void>();
    const fiber = yield* Effect.forkChild(
      SqlTransaction.transactional(sql)(
        sql
          .unsafe(statement)
          .pipe(
            Effect.andThen(Deferred.succeed(held, undefined)),
            Effect.andThen(Deferred.await(release)),
          ),
      ).pipe(Effect.orDie),
    );
    return {
      held: Effect.raceFirst(Deferred.await(held), Fiber.join(fiber)),
      release: Deferred.succeed(release, undefined).pipe(Effect.andThen(Fiber.join(fiber))),
    };
  });

describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)(
  "Rendezvous advisory-lock helpers (real Postgres)",
  () => {
    it.live(
      "a waiting shared request behind an exclusive holder reads ShareLock, not ExclusiveLock",
      () =>
        Effect.gen(function* () {
          const holder = yield* session(exclusive);
          yield* holder.held;
          const waiter = yield* session(shared);
          yield* Rendezvous.waitForAdvisoryWaiter(KEY, { mode: "shared" });
          const asExclusive = yield* Rendezvous.waitForAdvisoryWaiter(KEY, {
            mode: "exclusive",
          }).pipe(Effect.timeout("300 millis"), Effect.exit);
          assert.isTrue(Exit.isFailure(asExclusive));
          yield* holder.release;
          yield* waiter.release;
        }).pipe(Effect.provide(TestSql.layer("test_Rendezvous_advisory"))),
      { timeout: 30_000 },
    );

    it.live(
      "a waiting exclusive request behind a shared holder reads ExclusiveLock",
      () =>
        Effect.gen(function* () {
          const holder = yield* session(shared);
          yield* holder.held;
          const waiter = yield* session(exclusive);
          yield* Rendezvous.waitForAdvisoryWaiter(KEY, { mode: "exclusive" });
          const asShared = yield* Rendezvous.waitForAdvisoryWaiter(KEY, { mode: "shared" }).pipe(
            Effect.timeout("300 millis"),
            Effect.exit,
          );
          assert.isTrue(Exit.isFailure(asShared));
          yield* holder.release;
          yield* waiter.release;
        }).pipe(Effect.provide(TestSql.layer("test_Rendezvous_advisory"))),
      { timeout: 30_000 },
    );

    it.live(
      "waiters: 2 resolves once two shared requests wait behind one exclusive holder",
      () =>
        Effect.gen(function* () {
          const holder = yield* session(exclusive);
          yield* holder.held;
          const first = yield* session(shared);
          yield* Rendezvous.waitForAdvisoryWaiter(KEY, { mode: "shared" });
          const second = yield* session(shared);
          yield* Rendezvous.waitForAdvisoryWaiter(KEY, { mode: "shared", waiters: 2 });
          yield* holder.release;
          yield* first.release;
          yield* second.release;
        }).pipe(Effect.provide(TestSql.layer("test_Rendezvous_advisory"))),
      { timeout: 30_000 },
    );

    it.live(
      "waitForRowLockWaiter resolves once another session waits on a row of the table, and an UPDATE latch parks the statement",
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const value = sql<{ readonly v: number }>`SELECT v FROM rv_rowlock WHERE id = 1`.pipe(
            Effect.map((rows) => rows[0]?.v),
            Effect.orDie,
          );
          yield* sql
            .unsafe("CREATE TABLE rv_rowlock (id int PRIMARY KEY, v int NOT NULL)")
            .pipe(Effect.andThen(sql.unsafe("INSERT INTO rv_rowlock VALUES (1, 0)")), Effect.orDie);
          // An UPDATE latch parks the statement before it writes: the row still reads 0 while it waits.
          const key = randomInt(1, 2 ** 31);
          const latch = yield* Rendezvous.holdAdvisoryLatch(key);
          const parkedValue = yield* Rendezvous.withLatchTrigger({
            name: "rv_rowlock_update_latch",
            table: "rv_rowlock",
            event: "UPDATE",
            key,
          })(
            Effect.gen(function* () {
              const parked = yield* Effect.forkChild(
                sql`UPDATE rv_rowlock SET v = 1 WHERE id = 1`.pipe(Effect.orDie),
              );
              yield* Rendezvous.waitForAdvisoryWaiter(key);
              const during = yield* value;
              yield* latch.release;
              yield* Fiber.join(parked);
              return during;
            }).pipe(Effect.ensuring(latch.release)),
          );
          // One session holds the row, a second one waits on it: that wait is what the probe sees.
          const holding = yield* Deferred.make<void>();
          const letGo = yield* Deferred.make<void>();
          const holder = yield* Effect.forkChild(
            SqlTransaction.transactional(sql)(
              sql`UPDATE rv_rowlock SET v = 2 WHERE id = 1`.pipe(
                Effect.andThen(Deferred.succeed(holding, undefined)),
                Effect.andThen(Deferred.await(letGo)),
              ),
            ).pipe(Effect.orDie),
          );
          yield* Deferred.await(holding);
          const beforeWaiter = yield* Rendezvous.waitForRowLockWaiter("rv_rowlock").pipe(
            Effect.timeout("300 millis"),
            Effect.exit,
          );
          const waiter = yield* Effect.forkChild(
            sql`UPDATE rv_rowlock SET v = v + 1 WHERE id = 1`.pipe(Effect.orDie),
          );
          yield* Rendezvous.waitForRowLockWaiter("rv_rowlock");
          yield* Deferred.succeed(letGo, undefined);
          yield* Fiber.join(holder);
          yield* Fiber.join(waiter);
          assert.deepStrictEqual(
            {
              parkedValue,
              probeSeesNoWaiterYet: Exit.isFailure(beforeWaiter),
              final: yield* value,
            },
            { parkedValue: 0, probeSeesNoWaiterYet: true, final: 3 },
          );
        }).pipe(Effect.provide(TestSql.layer("test_Rendezvous_rowlock"))),
      { timeout: 30_000 },
    );

    it.live(
      "holdAdvisoryLatch surfaces a holder that fails before it takes the lock instead of hanging",
      () =>
        Effect.gen(function* () {
          // 1e21 does not fit the lock statement's bigint, so the holder dies before `held` completes.
          const exit = yield* Rendezvous.holdAdvisoryLatch(1e21).pipe(
            Effect.timeout("5 seconds"),
            Effect.exit,
          );
          assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause), String(exit));
        }).pipe(Effect.provide(TestSql.layer("test_Rendezvous_advisory"))),
      { timeout: 30_000 },
    );

    it.live(
      "holdsAdvisoryLock is true inside the transaction that took the lock, false after it and false inside one that took nothing",
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const inside = yield* SqlTransaction.transactional(sql)(
            Effect.andThen(
              sql.unsafe(shared),
              Effect.all({
                shared: Rendezvous.holdsAdvisoryLock(KEY, { mode: "shared" }),
                exclusive: Rendezvous.holdsAdvisoryLock(KEY, { mode: "exclusive" }),
                any: Rendezvous.holdsAdvisoryLock(KEY),
              }),
            ),
          ).pipe(Effect.orDie);
          const after = yield* Rendezvous.holdsAdvisoryLock(KEY, { mode: "shared" });
          const nothing = yield* SqlTransaction.transactional(sql)(
            Rendezvous.holdsAdvisoryLock(KEY),
          ).pipe(Effect.orDie);
          assert.deepStrictEqual(
            { inside, after, nothing },
            { inside: { shared: true, exclusive: false, any: true }, after: false, nothing: false },
          );
        }).pipe(Effect.provide(TestSql.layer("test_Rendezvous_advisory"))),
      { timeout: 30_000 },
    );
  },
);

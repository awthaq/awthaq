// BEH-EA-354 (ADR-EA-054): the AuthEvents recorder subscribes before it returns and drains from a fiber started
// immediately. Race tests A and B pin that timing: an event published right after `record` returns is recorded, and
// a read straight after a publish already holds it. The rest pin the reads, the payload-free failure texts, the
// typed filter and the dropped-events check. Assertions are outcomes and counts, never elapsed time.
import { AuditLog, AuthEvents, Persistence } from "@awthaq/core";
import { assert, describe, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as TestEvents from "../src/TestEvents.ts";

const Live = AuthEvents.layer.pipe(
  Layer.provideMerge(AuditLog.layer.pipe(Layer.provide(Persistence.memory))),
);

const replay = (identifier: string) => ({ _tag: "auth.token.replay" as const, identifier });

/** A distinctive payload value: no failure text may carry it ("identifier-must-not-leak"). */
const LEAK = "identifier-must-not-leak";

/** Publishes after `ms` of real time on a detached fiber: the shape of a plugin's background work. */
const publishLater = (identifier: string, ms: number) =>
  Effect.gen(function* () {
    const bus = yield* AuthEvents.AuthEvents;
    yield* Effect.forkDetach(
      Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, ms))).pipe(
        Effect.andThen(bus.publish(replay(identifier))),
      ),
    );
  });

/** How many events past the bus's capacity the dropped-events test publishes, and so how many the bus drops. */
const OVERFLOW = 76;

/** A `keep` that throws a payload-bearing error: neither the error nor `LEAK` may reach a failure text. */
const throwingKeep = (): boolean => {
  throw new Error(LEAK);
};

/**
 * Runs `body` over a recording whose `keep` throws and checks what it returns (a failure text) and the failure of the
 * scope's close: both must name the keep predicate and carry no payload.
 */
const withThrowingKeep = (
  body: (recording: TestEvents.Recording) => Effect.Effect<string, never, AuthEvents.AuthEvents>,
) =>
  Effect.gen(function* () {
    let text = "";
    const exit = yield* Effect.exit(
      Effect.scoped(
        Effect.gen(function* () {
          text = yield* body(yield* TestEvents.record(throwingKeep));
        }),
      ),
    );
    for (const seen of [text, failureText(exit)]) {
      assert.include(seen, "TestEvents");
      assert.include(seen, "the keep predicate threw while recording");
      assert.notInclude(seen, LEAK);
    }
  });

/** The squashed defect text of a failed exit. */
const failureText = (exit: Exit.Exit<unknown>) => {
  assert.isTrue(Exit.isFailure(exit));
  return Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "";
};

describe("TestEvents (BEH-EA-354)", () => {
  it.effect("an event published right after record returns is recorded", () =>
    Effect.gen(function* () {
      const bus = yield* AuthEvents.AuthEvents;
      const recording = yield* TestEvents.record();
      yield* bus.publish(replay("a"));
      yield* recording.waitFor("auth.token.replay", { timeout: "300 millis" });
    }).pipe(Effect.provide(Live)),
  );

  it.effect("a read straight after a publish already holds the event", () =>
    Effect.gen(function* () {
      const bus = yield* AuthEvents.AuthEvents;
      const recording = yield* TestEvents.record();
      yield* bus.publish(replay("b"));
      assert.strictEqual((yield* recording.events).length, 1);
    }).pipe(Effect.provide(Live)),
  );

  it.effect("waitFor counts nth over equal events", () =>
    Effect.gen(function* () {
      const bus = yield* AuthEvents.AuthEvents;
      const recording = yield* TestEvents.record();
      yield* bus.publish(replay("1"));
      yield* bus.publish(replay("2"));
      const second = yield* recording.waitFor(AuthEvents.is("auth.token.replay"), { nth: 2 });
      assert.strictEqual(second.identifier, "2");
    }).pipe(Effect.provide(Live)),
  );

  it.effect("a fresh recording is empty and events read back in publish order", () =>
    Effect.gen(function* () {
      const bus = yield* AuthEvents.AuthEvents;
      const recording = yield* TestEvents.record(AuthEvents.is("auth.token.replay"));
      assert.deepStrictEqual(yield* recording.events, []);
      yield* bus.publish(replay("1"));
      yield* bus.publish(replay("2"));
      yield* bus.publish(replay("3"));
      assert.deepStrictEqual(
        (yield* recording.events).map((event) => event.identifier),
        ["1", "2", "3"],
      );
    }).pipe(Effect.provide(Live)),
  );

  it.effect(
    "a type-guard filter keeps what it accepts and narrows events; a boolean predicate keeps the same",
    () =>
      Effect.gen(function* () {
        const bus = yield* AuthEvents.AuthEvents;
        const guarded = yield* TestEvents.record(AuthEvents.is("auth.token.replay"));
        const plain = yield* TestEvents.record((event) => event._tag === "auth.token.replay");
        yield* bus.publish({
          _tag: "auth.rateLimit.exceeded",
          group: "g",
          endpoint: "e",
          rule: "r",
          dimension: "ip",
          retryAfterMillis: 1,
        });
        yield* bus.publish(replay("kept"));
        const events = yield* guarded.events;
        assert.strictEqual(events.length, 1);
        assert.strictEqual(events[0]?.identifier, "kept");
        assert.deepStrictEqual(
          (yield* plain.events).map((event) => event._tag),
          ["auth.token.replay"],
        );
      }).pipe(Effect.provide(Live)),
  );

  it.effect("waitFor resolves on a tag list and on a predicate", () =>
    Effect.gen(function* () {
      const bus = yield* AuthEvents.AuthEvents;
      const recording = yield* TestEvents.record();
      yield* bus.publish(replay("x"));
      const byList = yield* recording.waitFor(["auth.user.created", "auth.token.replay"]);
      assert.strictEqual(byList._tag, "auth.token.replay");
      const byPredicate = yield* recording.waitFor((event) => event._tag === "auth.token.replay");
      assert.strictEqual(byPredicate._tag, "auth.token.replay");
    }).pipe(Effect.provide(Live)),
  );

  it.effect(
    "waitFor dies at its deadline naming the tag, the position and the count, never a payload",
    () =>
      Effect.gen(function* () {
        const bus = yield* AuthEvents.AuthEvents;
        const recording = yield* TestEvents.record();
        yield* bus.publish(replay(LEAK));
        const text = failureText(
          yield* Effect.exit(recording.waitFor("auth.user.created", { timeout: "40 millis" })),
        );
        assert.include(
          text,
          "no event matching tag auth.user.created (#1) arrived in time; 1 recorded",
        );
        assert.notInclude(text, LEAK);
        const predicate = failureText(
          yield* Effect.exit(recording.waitFor(() => false, { nth: 2, timeout: "40 millis" })),
        );
        assert.include(predicate, "no event matching a predicate (#2) arrived in time; 1 recorded");
        assert.notInclude(predicate, LEAK);
      }).pipe(Effect.provide(Live)),
  );

  it.effect(
    "refute passes on an empty recording and dies on an event, naming the count, never a payload",
    () =>
      Effect.gen(function* () {
        const bus = yield* AuthEvents.AuthEvents;
        const recording = yield* TestEvents.record();
        yield* recording.refute("auth.token.replay", { window: "30 millis" });
        yield* bus.publish(replay(LEAK));
        const text = failureText(yield* Effect.exit(recording.refute("auth.token.replay")));
        assert.include(
          text,
          "more than 0 event matching tag auth.token.replay was recorded (1 in all)",
        );
        assert.notInclude(text, LEAK);
      }).pipe(Effect.provide(Live)),
  );

  it.effect("refute with beyond tolerates exactly that many and dies on one more", () =>
    Effect.gen(function* () {
      const bus = yield* AuthEvents.AuthEvents;
      const recording = yield* TestEvents.record();
      yield* bus.publish(replay("1"));
      yield* recording.refute("auth.token.replay", { beyond: 1, window: "30 millis" });
      yield* bus.publish(replay("2"));
      assert.isTrue(
        Exit.isFailure(
          yield* Effect.exit(
            recording.refute("auth.token.replay", { beyond: 1, window: "30 millis" }),
          ),
        ),
      );
    }).pipe(Effect.provide(Live)),
  );

  it.effect("refute dies on an event published inside its window", () =>
    Effect.gen(function* () {
      const recording = yield* TestEvents.record();
      yield* publishLater("late", 20);
      assert.isTrue(
        Exit.isFailure(
          yield* Effect.exit(recording.refute("auth.token.replay", { window: "300 millis" })),
        ),
      );
    }).pipe(Effect.provide(Live)),
  );

  it.effect(
    "a recording during which the bus dropped events fails its scope naming the count",
    () =>
      Effect.gen(function* () {
        const exit = yield* Effect.exit(
          Effect.scoped(
            Effect.gen(function* () {
              const bus = yield* AuthEvents.AuthEvents;
              // A subscriber nothing pulls: its queue fills and the bus starts dropping at its capacity.
              yield* Effect.asVoid(bus.subscribe);
              yield* TestEvents.record();
              for (let i = 0; i < AuthEvents.CAPACITY + OVERFLOW; i++) {
                yield* bus.publish(replay(String(i)));
              }
            }),
          ),
        );
        assert.include(failureText(exit), `the bus dropped ${OVERFLOW} event(s) while recording`);
      }).pipe(Effect.provide(Live)),
  );

  it.effect(
    "a keep that throws is a defect naming the recorder at the next wait, never a deadline",
    () =>
      withThrowingKeep((recording) =>
        Effect.gen(function* () {
          const bus = yield* AuthEvents.AuthEvents;
          yield* bus.publish(replay("a"));
          // The wait would otherwise run to its 5 s deadline and report "0 recorded".
          const text = failureText(
            yield* Effect.exit(recording.waitFor("auth.user.created", { timeout: "5 seconds" })),
          );
          assert.notInclude(text, "arrived in time");
          return text;
        }),
      ).pipe(Effect.provide(Live)),
  );

  it.effect("a keep that throws while a wait is pending ends that wait with the defect", () =>
    withThrowingKeep((recording) =>
      Effect.gen(function* () {
        yield* publishLater("late", 20);
        return failureText(
          yield* Effect.exit(recording.waitFor("auth.user.created", { timeout: "5 seconds" })),
        );
      }),
    ).pipe(Effect.provide(Live)),
  );

  it.effect("a keep that throws fails a plain read and a refute, never a quiet bus", () =>
    withThrowingKeep((recording) =>
      Effect.gen(function* () {
        const bus = yield* AuthEvents.AuthEvents;
        yield* bus.publish(replay("a"));
        const read = failureText(yield* Effect.exit(recording.events));
        const refuted = failureText(yield* Effect.exit(recording.refute(() => true)));
        return `${read}\n${refuted}`;
      }),
    ).pipe(Effect.provide(Live)),
  );

  it.effect("a keep that threw leaves no dead subscription filling: the bus drops nothing", () =>
    Effect.gen(function* () {
      const bus = yield* AuthEvents.AuthEvents;
      const exit = yield* Effect.exit(
        Effect.scoped(
          Effect.gen(function* () {
            yield* TestEvents.record(throwingKeep);
            // Past the capacity: an unread subscription would make the bus drop for everyone.
            for (let i = 0; i < AuthEvents.CAPACITY + OVERFLOW; i++) {
              yield* bus.publish(replay(String(i)));
            }
          }),
        ),
      );
      assert.strictEqual(yield* bus.droppedCount, 0);
      // The close reports the keep defect alone, with no payload.
      const text = failureText(exit);
      assert.include(text, "the keep predicate threw while recording");
      assert.notInclude(text, "dropped");
      assert.notInclude(text, LEAK);
    }).pipe(Effect.provide(Live)),
  );

  it.effect("waitFor rejects an nth that is not a positive integer without waiting", () =>
    Effect.gen(function* () {
      const recording = yield* TestEvents.record();
      for (const nth of [0, -1, 1.5, Number.NaN]) {
        const text = failureText(
          yield* Effect.exit(recording.waitFor(() => true, { nth, timeout: "5 seconds" })),
        );
        assert.include(text, `waitFor needs nth to be a positive integer, got ${nth}`);
        assert.notInclude(text, "arrived in time");
      }
    }).pipe(Effect.scoped, Effect.provide(Live)),
  );

  it.effect("a recording that lost nothing closes its scope with a success", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(
        Effect.scoped(
          Effect.gen(function* () {
            const bus = yield* AuthEvents.AuthEvents;
            yield* TestEvents.record();
            for (let i = 0; i < 10; i++) yield* bus.publish(replay(String(i)));
          }),
        ),
      );
      assert.isTrue(Exit.isSuccess(exit));
    }).pipe(Effect.provide(Live)),
  );
});

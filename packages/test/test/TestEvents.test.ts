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
              // A subscriber nothing pulls: its queue fills and the bus starts dropping at its capacity (1024).
              yield* Effect.asVoid(bus.subscribe);
              yield* TestEvents.record();
              for (let i = 0; i < 1100; i++) yield* bus.publish(replay(String(i)));
            }),
          ),
        );
        assert.include(failureText(exit), "the bus dropped 76 event(s) while recording");
      }).pipe(Effect.provide(Live)),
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

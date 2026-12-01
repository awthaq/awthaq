// BEH-EA-354 (ADR-EA-054): the AuthEvents recorder subscribes before it returns and drains from a fiber started
// immediately. Race tests A and B pin that timing: an event published right after `record` returns is recorded, and
// a read straight after a publish already holds it. Assertions are outcomes and counts, never elapsed time.
import { AuditLog, AuthEvents, Persistence } from "@awthaq/core";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestEvents from "../src/TestEvents.ts";

const Live = AuthEvents.layer.pipe(
  Layer.provideMerge(AuditLog.layer.pipe(Layer.provide(Persistence.memory))),
);

describe("TestEvents (BEH-EA-354)", () => {
  it.effect("an event published right after record returns is recorded", () =>
    Effect.gen(function* () {
      const bus = yield* AuthEvents.AuthEvents;
      const recording = yield* TestEvents.record();
      yield* bus.publish({ _tag: "auth.token.replay", identifier: "a" });
      yield* recording.waitFor("auth.token.replay", { timeout: "300 millis" });
    }).pipe(Effect.provide(Live)),
  );

  it.effect("a read straight after a publish already holds the event", () =>
    Effect.gen(function* () {
      const bus = yield* AuthEvents.AuthEvents;
      const recording = yield* TestEvents.record();
      yield* bus.publish({ _tag: "auth.token.replay", identifier: "b" });
      assert.strictEqual((yield* recording.events).length, 1);
    }).pipe(Effect.provide(Live)),
  );

  it.effect("waitFor counts nth over equal events", () =>
    Effect.gen(function* () {
      const bus = yield* AuthEvents.AuthEvents;
      const recording = yield* TestEvents.record();
      yield* bus.publish({ _tag: "auth.token.replay", identifier: "1" });
      yield* bus.publish({ _tag: "auth.token.replay", identifier: "2" });
      const second = yield* recording.waitFor(AuthEvents.is("auth.token.replay"), { nth: 2 });
      assert.strictEqual(second.identifier, "2");
    }).pipe(Effect.provide(Live)),
  );
});

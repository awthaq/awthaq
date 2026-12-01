// BEH-EA-354 / ADR-EA-054: the one `AuthEvents` recorder for tests, beside `TestMailbox`. The subscribe-timing
// guarantee lives here once: the subscription is taken before `record` returns and the drain fiber starts
// immediately, so an event published right after `record` is recorded, and a read straight after a publish already
// holds it.
//
// Suites run under `TestClock`, so every deadline is a real timer (`setTimeout`), never `Clock`, `sleep` or
// `timeout`. A failure text names the tags or "a predicate", the position and the count; never an event payload
// (events carry pii-declared fields). Tags compare as strings: the recorder reads `@awthaq/core` from built `lib/`
// while core tests use `src`, so an event definition is never compared by identity.
import { AuthEvents } from "@awthaq/core";
import { Defects } from "@awthaq/ports";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { reads } from "./internal/recording.ts";

type WaitOptions = { readonly nth?: number; readonly timeout?: Duration.Input };

/** Which recorded events a wait or a refutation is about: a tag, a list of tags, or a predicate. */
export type Match<E extends AuthEvents.PublishedAny = AuthEvents.PublishedAny> =
  | string
  | ReadonlyArray<string>
  | ((event: E) => boolean);

export interface Recording<E extends AuthEvents.PublishedAny = AuthEvents.PublishedAny> {
  /** Every event recorded so far, in publish order. */
  readonly events: Effect.Effect<ReadonlyArray<E>>;
  /**
   * The nth (1-based, default 1) event matching `match`, as soon as it is recorded. Dies at a real-clock deadline
   * (default 4 s, below vitest's 5 s `testTimeout`, so the recorder's text and not vitest's timeout reports a miss)
   * naming the match and the count, never a payload. A type-guard `match` narrows the event returned.
   */
  readonly waitFor: {
    <F extends E>(
      match: (event: E) => event is F,
      options?: { readonly nth?: number; readonly timeout?: Duration.Input },
    ): Effect.Effect<F>;
    (
      match: Match<E>,
      options?: { readonly nth?: number; readonly timeout?: Duration.Input },
    ): Effect.Effect<E>;
  };
  /**
   * Dies if more than `beyond` (default 0) matching events are recorded already or within `window` real time
   * (default 50 ms). `refute(m)` is "none"; `refute(m, { beyond: 1 })` is "exactly the one I awaited".
   */
  readonly refute: (
    match: Match<E>,
    options?: { readonly beyond?: number; readonly window?: Duration.Input },
  ) => Effect.Effect<void>;
}

const matches = (match: Match) => (event: AuthEvents.PublishedAny) =>
  typeof match === "function"
    ? match(event)
    : typeof match === "string"
      ? event._tag === match
      : match.includes(event._tag);

/** What a failure may say about a match: its tags, or that it was a predicate. */
const describe = (match: Match) =>
  typeof match === "function"
    ? "a predicate"
    : `tag ${typeof match === "string" ? match : match.join(",")}`;

/**
 * Records the events `keep` accepts (default all) from now on, in the caller's `Scope`. Fails the scope's close,
 * naming the count, if the bus dropped events while it recorded.
 */
export function record(): Effect.Effect<Recording, never, AuthEvents.AuthEvents | Scope.Scope>;
export function record<E extends AuthEvents.PublishedAny>(
  keep: (event: AuthEvents.PublishedAny) => event is E,
): Effect.Effect<Recording<E>, never, AuthEvents.AuthEvents | Scope.Scope>;
export function record(
  keep: (event: AuthEvents.PublishedAny) => boolean,
): Effect.Effect<Recording, never, AuthEvents.AuthEvents | Scope.Scope>;
export function record(keep: (event: AuthEvents.PublishedAny) => boolean = () => true) {
  return Effect.gen(function* () {
    const bus = yield* AuthEvents.AuthEvents;
    const before = yield* bus.droppedCount;
    const ref = yield* SubscriptionRef.make<ReadonlyArray<AuthEvents.PublishedAny>>([]);
    // Registration at call time is correctness: an event published after `record` returns must be seen.
    const stream = yield* bus.subscribe;
    // Started immediately, the drain has run up to its subscription by the time `record` returns; its wake-up on
    // each publish is what un-polled reads observe.
    yield* stream.pipe(
      Stream.filter(keep),
      Stream.runForEach((event) => SubscriptionRef.update(ref, (all) => [...all, event])),
      Effect.forkScoped({ startImmediately: true }),
    );
    yield* Effect.addFinalizer(() =>
      Effect.flatMap(bus.droppedCount, (after) =>
        after > before
          ? Defects.invariantViolation(
              "TestEvents",
              `the bus dropped ${after - before} event(s) while recording`,
            )
          : Effect.void,
      ),
    );
    const read = reads(ref, {
      owner: "TestEvents",
      noun: "event",
      timeout: "4 seconds",
      matches,
      describe,
    });
    // The type-guard signature is a declaration over the one implementation: the event returned is the one matched.
    function waitFor<F extends AuthEvents.PublishedAny>(
      match: (event: AuthEvents.PublishedAny) => event is F,
      options?: WaitOptions,
    ): Effect.Effect<F>;
    function waitFor(match: Match, options?: WaitOptions): Effect.Effect<AuthEvents.PublishedAny>;
    function waitFor(match: Match, options?: WaitOptions) {
      return read.waitFor(match, options);
    }
    return { events: SubscriptionRef.get(ref), waitFor, refute: read.refute };
  });
}

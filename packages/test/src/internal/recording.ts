// A recording and its two awaited reads, shared by `TestMailbox` and `TestEvents`: `waitFor` the nth item that
// matches, `refute` that more than `beyond` do. Suites run under `TestClock`, so every deadline here is a real timer
// (`setTimeout`), never `Clock`, `sleep` or `timeout`.
import { Defects } from "@awthaq/ports";
import type * as Duration from "effect/Duration";
import * as DurationModule from "effect/Duration";
import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import * as SubscriptionRef from "effect/SubscriptionRef";

/** A real-clock timer that runs `onFire` after `duration`; interruption clears it. */
const realTimer = <A>(duration: Duration.Input, onFire: () => Effect.Effect<A>) =>
  Effect.callback<A>((resume) => {
    const handle = setTimeout(() => resume(onFire()), DurationModule.toMillis(duration));
    return Effect.sync(() => clearTimeout(handle));
  });

/**
 * Each snapshot of the recording, starting with the current one: subscribe first, then read, so an append between
 * the two shows up in both rather than in neither.
 */
const untilSnapshot = <T, A>(
  ref: SubscriptionRef.SubscriptionRef<ReadonlyArray<T>>,
  decide: (snapshot: ReadonlyArray<T>) => A | undefined,
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const subscription = yield* PubSub.subscribe(ref.pubsub);
      let snapshot = yield* SubscriptionRef.get(ref);
      let decided = decide(snapshot);
      while (decided === undefined) {
        snapshot = yield* PubSub.take(subscription);
        decided = decide(snapshot);
      }
      return decided;
    }),
  );

/**
 * `waitFor` and `refute` over a recording. A failure text names the owner, the match (`describe`, never a payload),
 * the position and the counts.
 */
export const reads = <T, M>(
  ref: SubscriptionRef.SubscriptionRef<ReadonlyArray<T>>,
  spec: {
    readonly owner: string;
    readonly noun: string;
    readonly timeout: Duration.Input;
    readonly matches: (match: M) => (item: T) => boolean;
    readonly describe: (match: M) => string;
  },
) => ({
  waitFor: (
    match: M,
    options: { readonly nth?: number; readonly timeout?: Duration.Input } = {},
  ): Effect.Effect<T> => {
    const nth = options.nth ?? 1;
    // A position below 1 or a fraction matches nothing, so it would wait out the whole deadline; reject it now.
    if (!Number.isInteger(nth) || nth < 1) {
      return Defects.invariantViolation(
        spec.owner,
        `waitFor needs nth to be a positive integer, got ${nth}`,
      );
    }
    const found = untilSnapshot(ref, (snapshot) => snapshot.filter(spec.matches(match))[nth - 1]);
    const deadline = realTimer(options.timeout ?? spec.timeout, () =>
      Effect.flatMap(SubscriptionRef.get(ref), (recorded) =>
        Defects.invariantViolation(
          spec.owner,
          `no ${spec.noun} matching ${spec.describe(match)} (#${nth}) arrived in time; ${recorded.length} recorded`,
        ),
      ),
    );
    return Effect.raceFirst(found, deadline);
  },
  refute: (
    match: M,
    options: { readonly beyond?: number; readonly window?: Duration.Input } = {},
  ): Effect.Effect<void> => {
    const beyond = options.beyond ?? 0;
    const tooMany = untilSnapshot(ref, (snapshot) =>
      snapshot.filter(spec.matches(match)).length > beyond ? snapshot.length : undefined,
    ).pipe(
      Effect.flatMap((recorded) =>
        Defects.invariantViolation(
          spec.owner,
          `more than ${beyond} ${spec.noun} matching ${spec.describe(match)} was recorded (${recorded} in all)`,
        ),
      ),
    );
    return Effect.raceFirst(
      tooMany,
      realTimer(options.window ?? "50 millis", () => Effect.void),
    );
  },
});

// @awthaq/test — the verdict machinery `StoreContract` and `RecordsContract` share
//
// Plan 37 (ADR-EA-041 decisions 6 and 9): the core bar and the plugin bar are one bar. A case is data
// (a name and an `Effect` over the store); an operation of a store's interface carries a verdict next
// to its cases (`read`, `write`, `list`, `atomic` with at least one `race` case, or `exempt` with a reason);
// `classify` turns a suite's verdicts into the registered entries. Neither contract owns a copy.
import type { Keyset } from "@awthaq/ports";
import assert from "node:assert/strict";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Ord from "effect/Order";
import * as SqlClient from "effect/sql/SqlClient";

/** One named property of a store. `R` is the store (and whatever the case needs besides). */
export interface Case<R> {
  readonly name: string;
  readonly run: Effect.Effect<void, unknown, R>;
}

/** How many callers a "concurrent" case races. */
export const CONCURRENCY = 8;

/** Races `CONCURRENCY` copies of `effect` and returns every outcome, in completion-independent order. */
export const race = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.all(
    Array.from({ length: CONCURRENCY }, () => effect),
    { concurrency: "unbounded" },
  );

type NonEmpty<A> = readonly [A, ...Array<A>];

/**
 * What a `list` verdict's `arrange` leaves behind: the rows' names grouped by equal leading keys, groups in
 * ascending order of those keys (a row's name is the value of the order's last key when that is a string,
 * else any unique string), and an `Effect` that reads the listing and maps each row to its name. A paged
 * listing adds `pages`, which walks every page of `limit` rows and concatenates the names.
 */
export interface ListArrangement<R> {
  readonly groups: readonly [NonEmpty<string>, ...Array<NonEmpty<string>>];
  readonly listed: Effect.Effect<ReadonlyArray<string>, unknown, R>;
  readonly pages?: (limit: number) => Effect.Effect<ReadonlyArray<string>, unknown, R>;
}

/** The audit's verdict on one operation, written where its cases are (ADR-EA-041 decision 9). */
export type Verdict<R> =
  /** Reads; no write. */
  | { readonly read: NonEmpty<Case<R>> }
  /**
   * A listing: its declared order, an arrangement of tied rows and any further cases. The runner reads only
   * each key's column, direction and text, so an order over a wider row (a `{ team, depth }` pair) fits too.
   */
  | {
      readonly list: {
        readonly order: Keyset.Order<never>;
        readonly arrange: Effect.Effect<ListArrangement<R>, unknown, R>;
        readonly cases?: ReadonlyArray<Case<R>>;
      };
    }
  /**
   * An operation that returns rows but promises no order: its reason is shown as an exemption
   * (`declares no order: <reason>`), no order case is generated, and its cases still run. A blank reason is
   * refused when the suite is built.
   */
  | {
      readonly list: {
        readonly unordered: string;
        readonly cases: NonEmpty<Case<R>>;
      };
    }
  /** One row, one statement or one `Ref.update`, no condition anyone relies on (last writer wins). */
  | { readonly write: NonEmpty<Case<R>> }
  /** A read-modify-write the domain relies on: atomic by contract, and at least one `race` case proves it. */
  | { readonly atomic: NonEmpty<Case<R>>; readonly race: NonEmpty<Case<R>> }
  /** Not driven here, and why (a test seam, a method only a cascade calls and another suite covers). */
  | { readonly exempt: string };

/**
 * The operations of a store interface: its functions and its `Effect`-valued members
 * (`WebhookRecords.listEndpoints`), not its data (`ChallengeStore.guarantees`).
 */
export type Operations<Shape> = {
  readonly [
    K in keyof Shape as Shape[K] extends
      | ((...args: never) => unknown)
      | Effect.Effect<unknown, unknown, unknown>
      ? K
      : never
  ]: Shape[K];
};

/** One registered case: which operation it proves, under which verdict. */
export interface Entry {
  readonly operation: string;
  readonly verdict: "read" | "write" | "list" | "atomic" | "race";
  readonly case: Case<unknown>;
}

const describe = (order: Keyset.Order<never>) =>
  order.keys.map((k) => `${k.column} ${k.direction}`).join(", ");

/**
 * `a < b` as the listing's ORDER BY would see it: the SQL client in context asks the backend (its default
 * collation, no collation clause), otherwise two strings compare by code unit as every memory adapter's do.
 */
const backendBefore = Effect.gen(function* () {
  const client = yield* Effect.serviceOption(SqlClient.SqlClient);
  if (Option.isNone(client))
    return (a: string, b: string): Effect.Effect<boolean, unknown> => Effect.succeed(a < b);
  const sql = client.value;
  return (a: string, b: string): Effect.Effect<boolean, unknown> =>
    sql<{
      readonly lt: number | string;
    }>`SELECT CASE WHEN CAST(${a} AS TEXT) < CAST(${b} AS TEXT) THEN 1 ELSE 0 END AS lt`.pipe(
      Effect.map((rows) => Number(rows[0]?.lt) === 1),
    );
});

/**
 * How long one `pages(limit)` walk may take before the case fails: a cursor that never advances loops for ever.
 * A walk is a handful of rows, so 3 s is far above a real one; it stays under vitest's default 5 s `testTimeout`
 * (memory and SQLite runs), which would otherwise end the case first with a generic timeout and no named refusal.
 */
const PAGES_BOUND: Duration.Input = "3 seconds";

/** A real-clock timer (cases run under `TestClock`, so `Effect.timeout` would never fire); interruption clears it. */
const realTimer = (duration: Duration.Input) =>
  Effect.callback<void>((resume) => {
    const handle = setTimeout(() => resume(Effect.void), Duration.toMillis(duration));
    return Effect.sync(() => clearTimeout(handle));
  });

/**
 * The case every `list` verdict generates: arranges tied rows, derives the order the declaration predicts
 * from the arranged groups (not from any adapter's comparator), and reads the listing twice. A collation-defined
 * last key is checked for self-consistency instead (contiguous tie groups, each pair ordered by the backend), and
 * `pages` walks every page size against the first read.
 */
export const orderCase = <R>(
  operation: string,
  order: Keyset.Order<never>,
  arrange: Effect.Effect<ListArrangement<R>, unknown, R>,
  pagesBound: Duration.Input = PAGES_BOUND,
): Case<R> => ({
  name: `the declared order (${describe(order)}) on tied rows`,
  run: Effect.gen(function* () {
    const refuse = (why: string, expected: ReadonlyArray<string>, listed: ReadonlyArray<string>) =>
      Effect.sync(() =>
        assert.fail(
          `${operation} [list]: ${why}; expected [${expected.join(", ")}], listed [${listed.join(", ")}]`,
        ),
      );
    const { groups, listed, pages } = yield* arrange;
    const names = groups.flat();
    if (names.length < 2 || new Set(names).size !== names.length)
      return yield* refuse("the arrangement needs at least two unique names", names, []);
    const [first, ...rest] = order.keys;
    const last = rest.at(-1) ?? first;
    const text = last.text !== undefined;
    const grouping = text ? order.keys.slice(0, -1) : order.keys;
    if (grouping.some((k) => k.text === "collation"))
      return yield* refuse("a collation-defined key must be the last key", names, []);
    if (!text && groups.some((group) => group.length !== 1))
      return yield* refuse("every group of a non-text last key holds one name", names, []);
    if (text && grouping.length === 0 && groups.length !== 1)
      return yield* refuse("a one-key order arranges one group", names, []);
    if (text && grouping.length > 0 && (groups.length < 2 || groups.every((g) => g.length < 2)))
      return yield* refuse("the arrangement needs two groups, one of them tied", names, []);
    if (!text && groups.length < 2)
      return yield* refuse("the arrangement needs at least two groups", names, []);
    const direction = grouping[0]?.direction;
    if (grouping.some((k) => k.direction !== direction))
      return yield* refuse("the grouping keys do not share one direction", names, []);
    const ascending = groups.map((group) => [...group].sort(Ord.String));
    const expected = (direction === "desc" ? ascending.reverse() : ascending).flatMap((group) =>
      last.direction === "desc" ? group.reverse() : group,
    );
    // An adapter that orders by the id alone must not pass: the groups' order has to differ from the names' order.
    if (last.text === "canonical" && groups.length > 1) {
      const idOnly = [...names].sort(last.direction === "desc" ? Ord.flip(Ord.String) : Ord.String);
      if (idOnly.join("\n") === expected.join("\n"))
        return yield* refuse(
          "the arrangement cannot tell the leading keys from the id order (some name of an earlier group must sort after a later group's)",
          expected,
          [],
        );
    }
    const once = yield* listed;
    if (last.text === "collation") {
      // The backend's collation decides inside a tie group: each group must come back contiguous, in its
      // place, and every adjacent pair must be ordered by the backend's own `<`.
      const before = yield* backendBefore;
      // An adapter that orders by the collation key alone must not pass: in the listing's group order, some name
      // of an earlier group has to be passed by a later group's name under that same key order.
      const listing = direction === "desc" ? [...groups].reverse() : groups;
      let inverted = false;
      for (const [index, earlier] of listing.entries()) {
        for (const later of listing.slice(index + 1).flat()) {
          for (const name of earlier) {
            inverted ||= yield* last.direction === "desc"
              ? before(name, later)
              : before(later, name);
          }
        }
      }
      if (groups.length > 1 && !inverted)
        return yield* refuse(
          "the arrangement cannot tell the leading keys from the collation order (some name of an earlier group in the listing must sort after a later group's)",
          expected,
          [],
        );
      if (once.length !== names.length)
        return yield* refuse("the listing does not hold exactly the arranged rows", names, once);
      let offset = 0;
      for (const group of direction === "desc" ? [...groups].reverse() : groups) {
        const slice = once.slice(offset, offset + group.length);
        offset += group.length;
        if ([...slice].sort(Ord.String).join("\n") !== [...group].sort(Ord.String).join("\n"))
          return yield* refuse("a tie group is not contiguous in its place", group, slice);
        for (let at = 1; at < slice.length; at++) {
          const previous = slice[at - 1] ?? "";
          const next = slice[at] ?? "";
          const ordered =
            last.direction === "desc"
              ? yield* before(next, previous)
              : yield* before(previous, next);
          if (!ordered)
            return yield* refuse(
              `the backend does not order "${previous}" before "${next}"`,
              group,
              slice,
            );
        }
      }
    } else {
      if (once.join("\n") !== expected.join("\n"))
        return yield* refuse("the listing is not in the declared order", expected, once);
    }
    const twice = yield* listed;
    if (twice.join("\n") !== once.join("\n"))
      return yield* refuse("two reads of the listing differ", once, twice);
    if (pages !== undefined) {
      for (let limit = 1; limit <= names.length; limit++) {
        const walked = yield* Effect.raceFirst(
          pages(limit),
          Effect.andThen(realTimer(pagesBound), () =>
            refuse(
              `pages of ${limit} did not terminate within ${Duration.toMillis(pagesBound)} ms`,
              once,
              [],
            ),
          ),
        );
        if (walked.join("\n") !== once.join("\n"))
          return yield* refuse(`pages of ${limit} do not add up to the listing`, once, walked);
      }
    }
  }),
});

/** Every case of every operation as a named entry (`<operation> [<verdict>]: <case>`), plus the exemptions. */
export const classify = <R>(operations: Readonly<Record<string, Verdict<R>>>) => {
  const entries: Array<Entry> = [];
  const exempt: Array<{ readonly operation: string; readonly reason: string }> = [];
  const add = (operation: string, verdict: Entry["verdict"], cases: ReadonlyArray<Case<R>>) => {
    for (const contractCase of cases) {
      entries.push({
        operation,
        verdict,
        case: {
          name: `${operation} [${verdict}]: ${contractCase.name}`,
          run: contractCase.run,
        },
      });
    }
  };
  for (const [operation, verdict] of Object.entries<Verdict<R>>(operations)) {
    if ("exempt" in verdict) exempt.push({ operation, reason: verdict.exempt });
    else if ("atomic" in verdict) {
      add(operation, "atomic", verdict.atomic);
      add(operation, "race", verdict.race);
    } else if ("list" in verdict) {
      const list = verdict.list;
      if ("unordered" in list) {
        if (list.unordered.trim() === "")
          throw new Error(
            `${operation}: an unordered list says why it declares no order, so its reason is required`,
          );
        add(operation, "list", list.cases);
        exempt.push({ operation, reason: `declares no order: ${list.unordered}` });
      } else {
        add(operation, "list", [
          orderCase(operation, list.order, list.arrange),
          ...(list.cases ?? []),
        ]);
      }
    } else if ("read" in verdict) add(operation, "read", verdict.read);
    else add(operation, "write", verdict.write);
  }
  return { entries, exempt };
};

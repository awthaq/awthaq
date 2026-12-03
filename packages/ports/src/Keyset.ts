// KEY-01, BEH-EA-036: the one keyset page contract every listing shares.
//
// A listing declares its order once. An unpaged listing declares an `Order` (the keys, each with a column,
// a direction, a value order and, for a string, its `text` statement); a paged one declares a `Declaration`,
// an `Order` plus how a row becomes a cursor. Everything else derives from it: `sorted` is the memory
// comparator of an `Order`, `KeysetSql.orderBy` its ORDER BY; `paginate` owns the
// limit clamp, the single place a page limit gains one (`take = limit + 1`), the trim and the next
// cursor; `window` is the in-memory twin of the SQL predicate (sort, strictly after the cursor, take).
// `@awthaq/sql`'s `KeysetSql` reads the same `column` and `direction` to build the row-value predicate.

import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Ord from "effect/Order";
import type * as Ordering from "effect/Ordering";

/** The fewest rows a page may ask for. */
export const MIN_LIMIT = 1;
/** The most rows a page may ask for. */
export const MAX_LIMIT = 200;
/** The page size when a caller names none. */
export const DEFAULT_LIMIT = 50;

/** One rule for every listing: truncated, clamped to `MIN_LIMIT..MAX_LIMIT`, `DEFAULT_LIMIT` when absent or non-finite. */
export const limit = (requested: number | undefined): number =>
  requested === undefined || !Number.isFinite(requested)
    ? DEFAULT_LIMIT
    : Math.min(Math.max(Math.trunc(requested), MIN_LIMIT), MAX_LIMIT);

/** A page of items; `nextCursor` is `None` on the last page, an exactly-full final page does not invent one. */
export interface Page<Item, Cursor> {
  readonly items: ReadonlyArray<Item>;
  readonly nextCursor: Option.Option<Cursor>;
}

/** What a caller asks of a listing: where to resume, and how many rows (clamped by `limit`). */
export interface Request<Cursor> {
  readonly after: Option.Option<Cursor>;
  readonly limit?: number | undefined;
}

/** What `paginate` asks the store for: rows strictly after `after`, at most `take` of them. */
export interface Fetch<Cursor> {
  readonly after: Option.Option<Cursor>;
  readonly take: number;
}

/** The sort direction of one key; a closed union, never caller input. */
export type Direction = "asc" | "desc";

/**
 * What a string key's value order is claimed to be. `canonical`: the values' code-unit order is the order
 * on every backend, so the exact order is asserted. `collation`: the backend's collation decides, so only
 * self-consistency is asserted.
 */
export type Text = "canonical" | "collation";

/**
 * One ordered key, without a cursor. The value type is hidden in the closure so keys of different value
 * types share one tuple with no `any`; `rows` already applies the direction.
 */
export interface OrderKey<Row> {
  /** The SQL column, a fixed literal from the declaration. */
  readonly column: string;
  readonly direction: Direction;
  /** Stated for a string value, `undefined` otherwise. */
  readonly text: Text | undefined;
  /** Orders two rows by this key, direction applied. */
  readonly rows: Ord.Order<Row>;
}

/** An `OrderKey` that can also be compared with a cursor, for a paged listing. */
export interface Key<Row, Cursor> extends OrderKey<Row> {
  /** Where `row` sits against `cursor` on this key, direction applied (1 = after the cursor). */
  readonly against: (row: Row, cursor: Cursor) => Ordering.Ordering;
}

/** `text` is required exactly when the value type is a string, and refused otherwise. */
export type TextOf<V> = [V] extends [string] ? { readonly text: Text } : { readonly text?: never };

interface Spec<Row, V> {
  readonly column: string;
  readonly direction: Direction;
  readonly order: Ord.Order<V>;
  readonly row: (row: Row) => V;
}

/**
 * Builds a key; `order`, `row` and `cursor` are tied to one value type `V`, so a mismatched accessor does
 * not compile. With `cursor` it is a `Key` (paged), without it an `OrderKey` (unpaged).
 */
export function key<Row, Cursor, V>(
  spec: Spec<Row, V> & { readonly cursor: (cursor: Cursor) => V } & TextOf<V>,
): Key<Row, Cursor>;
export function key<Row, V>(
  spec: Spec<Row, V> & { readonly cursor?: undefined } & TextOf<V>,
): OrderKey<Row>;
export function key<Row, Cursor, V>(
  spec: Spec<Row, V> & {
    readonly cursor?: ((cursor: Cursor) => V) | undefined;
    readonly text?: Text | undefined;
  },
): OrderKey<Row> | Key<Row, Cursor> {
  const order = spec.direction === "desc" ? Ord.flip(spec.order) : spec.order;
  const base = {
    column: spec.column,
    direction: spec.direction,
    text: spec.text,
    rows: Ord.mapInput(order, spec.row),
  };
  const cursor = spec.cursor;
  return cursor === undefined
    ? base
    : { ...base, against: (row, at) => order(spec.row(row), cursor(at)) };
}

/** A listing's declared order, keys only: what an unpaged listing declares. */
export interface Order<Row> {
  readonly keys: readonly [OrderKey<Row>, ...Array<OrderKey<Row>>];
}

/** A paged listing's declaration: its order, and how a row becomes the cursor of the next page. */
export interface Declaration<Row, Cursor> extends Order<Row> {
  readonly keys: readonly [Key<Row, Cursor>, ...Array<Key<Row, Cursor>>];
  readonly cursorOf: (row: Row) => Cursor;
}

/** The memory twin of an unpaged listing's ORDER BY: a copy of `rows` sorted by the declared keys. */
export const sorted = <Row>(order: Order<Row>, rows: Iterable<Row>): ReadonlyArray<Row> =>
  Array.from(rows).sort(Ord.combineAll(order.keys.map((k) => k.rows)));

const flipped = <Row>(k: OrderKey<Row>): OrderKey<Row> => ({
  column: k.column,
  direction: k.direction === "asc" ? "desc" : "asc",
  text: k.text,
  rows: Ord.flip(k.rows),
});

/** The same order read the other way: every key's direction and comparator flipped, keys only (a `Declaration`'s cursor side is dropped). */
export const reverse = <Row>(order: Order<Row>): Order<Row> => {
  const [first, ...rest] = order.keys;
  return { keys: [flipped(first), ...rest.map(flipped)] };
};

/** The memory twin of the SQL page: sorts by the declared keys, keeps rows strictly after `fetch.after`, slices to `fetch.take`. */
export const window = <Row, Cursor>(
  declaration: Declaration<Row, Cursor>,
  rows: Iterable<Row>,
  fetch: Fetch<Cursor>,
): ReadonlyArray<Row> => {
  const after = fetch.after;
  const follows = (row: Row, cursor: Cursor): boolean => {
    for (const k of declaration.keys) {
      const at = k.against(row, cursor);
      if (at !== 0) return at === 1;
    }
    return false;
  };
  return sorted(declaration, rows)
    .filter((row) => Option.isNone(after) || follows(row, after.value))
    .slice(0, fetch.take);
};

/** Clamps the limit, reads `limit + 1` rows through `fetch` once, trims to `limit` and derives `nextCursor` only when more came back. */
export const paginate = <Row, Cursor, E, R>(
  declaration: Declaration<Row, Cursor>,
  request: Request<Cursor>,
  fetch: (fetch: Fetch<Cursor>) => Effect.Effect<ReadonlyArray<Row>, E, R>,
): Effect.Effect<Page<Row, Cursor>, E, R> => {
  const size = limit(request.limit);
  return Effect.map(fetch({ after: request.after, take: size + 1 }), (rows) => {
    const items = rows.slice(0, size);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > size && last !== undefined
          ? Option.some(declaration.cursorOf(last))
          : Option.none(),
    };
  });
};

/** The `(createdAt, id)` order of a record listing, ids by code unit; `desc` is its flip. */
export const chronological = <Row>(spec: {
  readonly createdAt: (row: Row) => DateTime.Utc;
  readonly id: (row: Row) => string;
  readonly direction: Direction;
}): Ord.Order<Row> => {
  const asc = Ord.combine(
    Ord.mapInput(DateTime.Order, spec.createdAt),
    Ord.mapInput(Ord.String, spec.id),
  );
  return spec.direction === "desc" ? Ord.flip(asc) : asc;
};

// ORD-01: `Keyset.key` builds both kinds (a `Key` with `cursor`, an `OrderKey` without) and requires `text`
// exactly when the value is a string. `tsc -p tsconfig.test.json` is the assertion: an unused
// `@ts-expect-error` fails it, so each refusal below keeps its one reason.
import { describe, expectTypeOf, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Ord from "effect/Order";
import * as Keyset from "../src/Keyset.ts";

interface Row {
  readonly id: string;
  readonly at: DateTime.Utc;
}
interface Cursor {
  readonly id: string;
  readonly at: DateTime.Utc;
}

// A string key states its text, with and without a cursor, and the cursor decides the kind.
export const pagedId = Keyset.key({
  column: "id",
  direction: "asc",
  text: "canonical",
  order: Ord.String,
  row: (row: Row) => row.id,
  cursor: (cursor: Cursor) => cursor.id,
});
export const unpagedId = Keyset.key({
  column: "id",
  direction: "asc",
  text: "collation",
  order: Ord.String,
  row: (row: Row) => row.id,
});
export const unpagedAt = Keyset.key({
  column: "at",
  direction: "desc",
  order: DateTime.Order,
  row: (row: Row) => row.at,
});

// A string key without `text` is refused.
export const missingText = Keyset.key({
  column: "id",
  direction: "asc",
  order: Ord.String,
  // @ts-expect-error a string key must state its text
  row: (row: Row) => row.id,
});

// A key whose value is not a string refuses `text`.
export const textOnDate = Keyset.key({
  column: "at",
  direction: "asc",
  // @ts-expect-error a DateTime key takes no text
  text: "canonical",
  order: DateTime.Order,
  row: (row: Row) => row.at,
});

// `text` is one of two words.
export const otherText = Keyset.key({
  column: "id",
  direction: "asc",
  // @ts-expect-error "other" is neither canonical nor collation
  text: "other",
  order: Ord.String,
  row: (row: Row) => row.id,
});

// `order`, `row` and `cursor` share one value type (the existing rule, kept).
export const mismatched = Keyset.key({
  column: "id",
  direction: "asc",
  text: "canonical",
  order: Ord.String,
  // @ts-expect-error a DateTime.Utc is not the string the order compares
  row: (row: Row) => row.at,
});

const declaration: Keyset.Declaration<Row, Cursor> = {
  keys: [pagedId],
  cursorOf: (row) => ({ id: row.id, at: row.at }),
};
const order: Keyset.Order<Row> = { keys: [unpagedId, unpagedAt] };

// An order built from keys without a cursor is not a declaration.
export const notADeclaration: Keyset.Declaration<Row, Cursor> = {
  // @ts-expect-error an OrderKey has no `against`, so these keys are not a Declaration's
  keys: [unpagedId],
  cursorOf: (row) => ({ id: row.id, at: row.at }),
};

describe("Keyset.key kinds", () => {
  it("a cursor makes a Key, none makes an OrderKey", () => {
    expectTypeOf(pagedId).toEqualTypeOf<Keyset.Key<Row, Cursor>>();
    expectTypeOf(unpagedId).toEqualTypeOf<Keyset.OrderKey<Row>>();
    expectTypeOf(unpagedId).not.toExtend<Keyset.Key<Row, Cursor>>();
    expectTypeOf(declaration).toExtend<Keyset.Order<Row>>();
    expectTypeOf(order).not.toExtend<Keyset.Declaration<Row, Cursor>>();
  });
});

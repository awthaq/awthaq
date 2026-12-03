// ORD-01: `Keyset.sorted` and `Keyset.reverse` over an order-only declaration (no cursor).
import { assert, describe, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Ord from "effect/Order";
import * as Keyset from "../src/Keyset.ts";

interface Row {
  readonly id: string;
  readonly at: DateTime.Utc;
}

const atKey = (direction: Keyset.Direction) =>
  Keyset.key({ column: "at", direction, order: DateTime.Order, row: (row: Row) => row.at });
const idKey = (direction: Keyset.Direction, text: Keyset.Text = "canonical") =>
  Keyset.key({ column: "id", direction, text, order: Ord.String, row: (row: Row) => row.id });

const order = (
  direction: Keyset.Direction,
  idDirection: Keyset.Direction = direction,
): Keyset.Order<Row> => ({ keys: [atKey(direction), idKey(idDirection)] });

const row = (id: string, millis: number): Row => ({ id, at: DateTime.makeUnsafe(millis) });
const ids = (rows: ReadonlyArray<Row>): ReadonlyArray<string> => rows.map((item) => item.id);

// The rows of Keyset.test.ts's chronological describe: ties on `at`, mixed-case ids.
const rows: ReadonlyArray<Row> = [
  row("B1", 1000),
  row("a1", 1000),
  row("_x", 1000),
  row("A2", 2000),
  row("b0", 2000),
  row("a0", 2000),
  row("Z9", 3000),
  row("b1", 1000),
  row("A1", 3000),
];

describe("Keyset.sorted", () => {
  it("separates rows tied on the first key by the next key, each row once", () => {
    const tied = [row("c", 1000), row("a", 1000), row("b", 1000), row("z", 2000)];
    assert.deepStrictEqual(ids(Keyset.sorted(order("asc"), tied)), ["a", "b", "c", "z"]);
    assert.deepStrictEqual(ids(Keyset.sorted(order("desc"), tied)), ["z", "c", "b", "a"]);
    assert.deepStrictEqual(ids(Keyset.sorted(order("asc", "desc"), tied)), ["c", "b", "a", "z"]);
  });

  it("returns a new array and leaves its input as it was", () => {
    const input = [row("b", 1000), row("a", 1000)];
    const out = Keyset.sorted(order("asc"), input);
    assert.deepStrictEqual(ids(input), ["b", "a"]);
    assert.notStrictEqual(out, input);
  });

  it("answers [] for no rows and the row itself for one", () => {
    assert.deepStrictEqual(Keyset.sorted(order("asc"), []), []);
    const only = row("a", 1000);
    assert.deepStrictEqual(Keyset.sorted(order("asc"), [only]), [only]);
  });

  it("orders text by code unit, not by locale, for a canonical and a collation key", () => {
    const names = ["key-1", "Key-1", "key_1", "KEY1", "key10", "key2"];
    const expected = ["KEY1", "Key-1", "key-1", "key10", "key2", "key_1"];
    for (const text of ["canonical", "collation"] as const) {
      const byName: Keyset.Order<{ readonly name: string }> = {
        keys: [
          Keyset.key({
            column: "name",
            direction: "asc",
            text,
            order: Ord.String,
            row: (item: { readonly name: string }) => item.name,
          }),
        ],
      };
      assert.deepStrictEqual(
        Keyset.sorted(
          byName,
          names.map((name) => ({ name })),
        ).map((item) => item.name),
        expected,
      );
    }
  });

  it("reproduces the chronological literals of Keyset.test.ts, and reverse is their exact reverse", () => {
    const ascending = ["B1", "_x", "a1", "b1", "A2", "a0", "b0", "A1", "Z9"];
    assert.deepStrictEqual(ids(Keyset.sorted(order("asc"), rows)), ascending);
    assert.deepStrictEqual(ids(Keyset.sorted(order("desc"), rows)), [...ascending].reverse());
    assert.deepStrictEqual(
      ids(Keyset.sorted(Keyset.reverse(order("asc")), rows)),
      [...ascending].reverse(),
    );
  });
});

describe("Keyset.reverse", () => {
  it("flips each key's direction and comparator", () => {
    const flipped = Keyset.reverse(order("asc", "desc"));
    assert.deepStrictEqual(
      flipped.keys.map((k) => [k.column, k.direction, k.text]),
      [
        ["at", "desc", undefined],
        ["id", "asc", "canonical"],
      ],
    );
    // `a` against `b`: the flipped `at` key puts the earlier row after, the flipped `id` key (now asc) before.
    assert.deepStrictEqual(
      flipped.keys.map((k) => k.rows(row("a", 1), row("b", 2))),
      [1, -1],
    );
  });

  it("is an involution: reverse(reverse(o)) sorts like o", () => {
    const o = order("asc", "desc");
    assert.deepStrictEqual(
      ids(Keyset.sorted(Keyset.reverse(Keyset.reverse(o)), rows)),
      ids(Keyset.sorted(o, rows)),
    );
  });

  it("sorts rows with unique keys as the exact reverse of the original", () => {
    const o = order("asc", "desc");
    assert.deepStrictEqual(
      ids(Keyset.sorted(Keyset.reverse(o), rows)),
      [...ids(Keyset.sorted(o, rows))].reverse(),
    );
  });

  it("makes an Order of a Declaration: keys only, no cursor and no comparison against one", () => {
    const declaration: Keyset.Declaration<Row, { readonly at: DateTime.Utc; readonly id: string }> =
      {
        keys: [
          Keyset.key({
            column: "at",
            direction: "asc",
            order: DateTime.Order,
            row: (r: Row) => r.at,
            cursor: (c: { readonly at: DateTime.Utc }) => c.at,
          }),
          Keyset.key({
            column: "id",
            direction: "asc",
            text: "canonical",
            order: Ord.String,
            row: (r: Row) => r.id,
            cursor: (c: { readonly id: string }) => c.id,
          }),
        ],
        cursorOf: (r) => ({ at: r.at, id: r.id }),
      };
    const reversed = Keyset.reverse(declaration);
    assert.notProperty(reversed, "cursorOf");
    assert.isTrue(reversed.keys.every((k) => !("against" in k)));
    assert.deepStrictEqual(
      ids(Keyset.sorted(reversed, rows)),
      [...ids(Keyset.sorted(declaration, rows))].reverse(),
    );
  });
});

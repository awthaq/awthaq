// ORD-01: `KeysetSql.orderBy` renders an order-only declaration, and its rows come back in the order
// `Keyset.sorted` gives them, on in-memory SQLite locally and on Postgres in CI (both through `TestSql`).
import { Defects, Keyset } from "@awthaq/ports";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Ord from "effect/Order";
import * as SqlClient from "effect/sql/SqlClient";
import * as KeysetSql from "../src/KeysetSql.ts";
import * as TestSql from "../../test/src/TestSql.ts";

interface Probe {
  readonly at: number;
  readonly id: string;
}

// Canonical lowercase uuid-shaped ids order identically by code unit and under a glibc collation.
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Ties on `at`, inserted out of order.
const rows: ReadonlyArray<Probe> = [3, 1, 3, 2, 1, 3, 2, 1, 3].map((at, index) => ({
  at,
  id: uuid(9 - index),
}));

const atKey = (column: string, direction: Keyset.Direction) =>
  Keyset.key({ column, direction, order: Ord.Number, row: (row: Probe) => row.at });
const idKey = (column: string, direction: Keyset.Direction) =>
  Keyset.key({
    column,
    direction,
    text: "canonical",
    order: Ord.String,
    row: (row: Probe) => row.id,
  });

const compiled = (suite: string, order: Keyset.Order<Probe>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    return sql`SELECT 1 ORDER BY ${KeysetSql.orderBy(order)(sql)}`.compile();
  }).pipe(Effect.provide(TestSql.layer(suite)));

describe("KeysetSql.orderBy", () => {
  it.effect("renders a qualified column as quoted parts, each key in its own direction", () =>
    Effect.gen(function* () {
      const [text, params] = yield* compiled("keyset_sql_order_text", {
        keys: [atKey("c.depth", "asc"), idKey("t.createdAt", "desc")],
      });
      assert.match(text, /ORDER BY "c"\."depth" ASC\s*,\s*"t"\."createdAt" DESC$/);
      assert.include(text, '"c"."depth" ASC');
      assert.deepStrictEqual(params, []);
    }),
  );

  it.effect("escapes a hostile column as one identifier", () =>
    Effect.gen(function* () {
      const [text, params] = yield* compiled("keyset_sql_order_escaped", {
        keys: [idKey('we"ird; DROP TABLE x', "asc")],
      });
      assert.include(text, '"we""ird; DROP TABLE x" ASC');
      assert.deepStrictEqual(params, []);
    }),
  );

  it("make still refuses mixed directions, which orderBy allows", () => {
    const thrown = (() => {
      try {
        KeysetSql.make({
          keys: [
            Keyset.key({
              column: "at",
              direction: "asc",
              order: Ord.Number,
              row: (row: Probe) => row.at,
              cursor: (cursor: Probe) => cursor.at,
            }),
            Keyset.key({
              column: "id",
              direction: "desc",
              text: "canonical",
              order: Ord.String,
              row: (row: Probe) => row.id,
              cursor: (cursor: Probe) => cursor.id,
            }),
          ],
          cursorOf: (row) => row,
        });
      } catch (error) {
        return error;
      }
      return undefined;
    })();
    assert.isTrue(thrown instanceof Defects.InvalidConfiguration);
  });

  const agrees = (suite: string, qualified: boolean) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`CREATE TABLE keyset_order_probe ("at" BIGINT NOT NULL, id TEXT NOT NULL)`;
      for (const row of rows) {
        yield* sql`INSERT INTO keyset_order_probe ("at", id) VALUES (${row.at}, ${row.id})`;
      }
      const prefix = qualified ? "p." : "";
      const orders: ReadonlyArray<readonly [string, Keyset.Order<Probe>]> = [
        ["asc", { keys: [atKey(`${prefix}at`, "asc"), idKey(`${prefix}id`, "asc")] }],
        ["desc", { keys: [atKey(`${prefix}at`, "desc"), idKey(`${prefix}id`, "desc")] }],
        ["mixed", { keys: [atKey(`${prefix}at`, "asc"), idKey(`${prefix}id`, "desc")] }],
        [
          "mixed the other way",
          { keys: [atKey(`${prefix}at`, "desc"), idKey(`${prefix}id`, "asc")] },
        ],
      ];
      for (const [name, order] of orders) {
        const viaSql = yield* sql<{ readonly id: string }>`
          SELECT p.id AS id FROM keyset_order_probe p ORDER BY ${KeysetSql.orderBy(order)(sql)}`;
        assert.deepStrictEqual(
          viaSql.map((row) => row.id),
          Keyset.sorted(order, rows).map((row) => row.id),
          `${suite}: ${name}`,
        );
      }
    }).pipe(Effect.provide(TestSql.layer(suite)));

  it.effect("returns tied rows in the order Keyset.sorted gives (unqualified columns)", () =>
    agrees("keyset_sql_order_plain", false),
  );

  it.effect("returns tied rows in the order Keyset.sorted gives (qualified columns)", () =>
    agrees("keyset_sql_order_qualified", true),
  );
});

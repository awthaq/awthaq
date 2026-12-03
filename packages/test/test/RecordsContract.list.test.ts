// Phase 13 plan 03 (ORD-03): the `list` verdict's generated case, driven through a recording `TestFramework`
// like `RecordsContract.test.ts`. A correct `Listings` passes its three generated cases on memory and SQL
// (SQLite here, a Postgres schema under `pnpm test:pg`); `BrokenListings`, whose memory adapter has one fault per
// listing, fails exactly those three cases, on memory only; `orderCase` refuses each weak arrangement, naming the
// operation; and the SQLite probe checks that its `<` agrees with code-unit order for the BASE-06 strings.
import { Keyset } from "@awthaq/ports";
import { assert, describe, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Ord from "effect/Order";
import * as SqlClient from "effect/sql/SqlClient";
import { type ListArrangement, orderCase } from "../src/internal/contract.ts";
import * as RecordsContract from "../src/RecordsContract.ts";
import * as TestAuth from "../src/TestAuth.ts";
import * as TestSql from "../src/TestSql.ts";
import {
  BrokenListings,
  EntryRecords,
  entryRecords,
  Listings,
  listingOperations,
  searchCase,
} from "./support/Listings.ts";

class Recorder {
  readonly passed: Array<string> = [];
  readonly failed: Array<string> = [];
  readonly pending: Array<Promise<void>> = [];
  settled() {
    return Promise.all(this.pending).then(() => undefined);
  }
}

const recordingFramework = (sink: Recorder): TestAuth.TestFramework => ({
  describe: (_name, body) => body(),
  it: (name, body) => {
    sink.pending.push(
      Promise.resolve()
        .then(body)
        .then(
          () => {
            sink.passed.push(name);
          },
          (error: unknown) => {
            sink.failed.push(
              `${name} :: ${error instanceof Error ? error.message : String(error)}`,
            );
          },
        ),
    );
  },
  fail: (message) => {
    throw new Error(message);
  },
});

const suites = { "listings/records/EntryRecords": entryRecords };

const generated = [
  "byOwner [list]: the declared order (createdAt asc, id asc) on tied rows",
  "byName [list]: the declared order (createdAt asc, name asc) on tied rows",
  "page [list]: the declared order (createdAt asc, id asc) on tied rows",
];

describe("the generated list case", () => {
  it("a correct plugin passes every case on memory and on SQL, each on a fresh adapter", async () => {
    const sink = new Recorder();
    RecordsContract.run(recordingFramework(sink), Listings, [], {
      suite: "records_list_ok",
      suites,
    });
    await sink.settled();
    assert.deepStrictEqual(sink.failed, []);
    // 6 cases (add, findById, the three generated and search's own) on two modes, plus the coverage check and
    // search's exemption note. byOwner, page and search arrange rows with the same ids, which a shared adapter
    // would refuse as a duplicate id.
    assert.strictEqual(sink.passed.length, 6 * 2 + 2);
    for (const title of generated) {
      assert.strictEqual(sink.passed.filter((name) => name === title).length, 2, title);
    }
  });

  it("a wrong memory adapter fails exactly its three generated cases, in memory and not in SQL", async () => {
    const sink = new Recorder();
    RecordsContract.run(recordingFramework(sink), BrokenListings, [], {
      suite: "records_list_broken",
      suites,
    });
    await sink.settled();
    assert.strictEqual(sink.failed.length, 3, sink.failed.join("\n"));
    for (const title of generated) {
      const failure = sink.failed.find((line) => line.startsWith(`${title} ::`));
      assert.isDefined(failure, `no failure for ${title}`);
      assert.include(failure, "listings/records/EntryRecords (memory)");
    }
    assert.isFalse(sink.failed.some((line) => line.includes("(sql)")));
    // The failures say what was wrong: the order, the collation, the page walk.
    const byTitle = (title: string) =>
      sink.failed.find((line) => line.startsWith(`${title} ::`)) ?? "";
    assert.include(byTitle(generated[0] ?? ""), "the listing is not in the declared order");
    assert.include(byTitle(generated[1] ?? ""), "the backend does not order");
    assert.include(byTitle(generated[2] ?? ""), "pages of 1 do not add up to the listing");
  });
});

describe("an unordered list", () => {
  const reason = "the answer is a set and a count";

  it("keeps its cases, registers no generated order case, and shows its reason as an exemption", async () => {
    const sink = new Recorder();
    RecordsContract.run(recordingFramework(sink), Listings, [], {
      suite: "records_list_unordered",
      suites,
    });
    await sink.settled();
    assert.deepStrictEqual(sink.failed, []);
    const search = "search [list]: the owner's entries and their count";
    assert.strictEqual(sink.passed.filter((name) => name === search).length, 2);
    assert.isFalse(
      sink.passed.some((name) => name.startsWith("search [list]: the declared order")),
    );
    assert.include(
      sink.passed,
      `listings/records/EntryRecords.search is exempt: declares no order: ${reason}`,
    );
  });

  it("refuses an empty or blank reason when the suite is built, naming the operation", () => {
    for (const blank of ["", "   "]) {
      const build = () =>
        RecordsContract.suite(EntryRecords, {
          operations: {
            ...listingOperations,
            search: { list: { unordered: blank, cases: [searchCase] } },
          },
        });
      assert.throws(build, /search.*reason/);
    }
  });
});

// ---- orderCase guards --------------------------------------------------------------------------------

interface Probe {
  readonly at: number;
  readonly bt: number;
  readonly id: string;
  readonly name: string;
}

const numberKey = (column: "at" | "bt", direction: Keyset.Direction) =>
  Keyset.key({ column, direction, order: Ord.Number, row: (row: Probe) => row[column] });
const idKey = Keyset.key({
  column: "id",
  direction: "asc",
  text: "canonical",
  order: Ord.String,
  row: (row: Probe) => row.id,
});
const idKeyDesc = Keyset.key({
  column: "id",
  direction: "desc",
  text: "canonical",
  order: Ord.String,
  row: (row: Probe) => row.id,
});
const nameKey = (direction: Keyset.Direction) =>
  Keyset.key({
    column: "name",
    direction,
    text: "collation",
    order: Ord.String,
    row: (row: Probe) => row.name,
  });

const arrangement = (...groups: ListArrangement<never>["groups"]): ListArrangement<never> => ({
  groups,
  listed: Effect.succeed([]),
});

const refusal = async (
  order: Keyset.Order<Probe>,
  arranged: ListArrangement<never>,
  pagesBound?: Duration.Input,
) => {
  const exit = await Effect.runPromise(
    Effect.exit(orderCase("probe", order, Effect.succeed(arranged), pagesBound).run),
  );
  return Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "";
};

describe("orderCase refuses a weak arrangement, naming the operation", () => {
  const timeThenId: Keyset.Order<Probe> = { keys: [numberKey("at", "asc"), idKey] };

  it("one name", async () => {
    const message = await refusal(timeThenId, arrangement(["a"]));
    assert.include(message, "probe [list]");
    assert.include(message, "at least two unique names");
  });

  it("a duplicate name", async () => {
    const message = await refusal(timeThenId, arrangement(["a"], ["a"]));
    assert.include(message, "probe [list]");
    assert.include(message, "at least two unique names");
  });

  it("a two-key order with a single group", async () => {
    const message = await refusal(timeThenId, arrangement(["a", "b"]));
    assert.include(message, "probe [list]");
    assert.include(message, "two groups, one of them tied");
  });

  it("a two-key order with no group of two", async () => {
    const message = await refusal(timeThenId, arrangement(["a"], ["b"]));
    assert.include(message, "probe [list]");
    assert.include(message, "two groups, one of them tied");
  });

  it("a collation-defined key that is not last", async () => {
    const message = await refusal(
      { keys: [nameKey("asc"), idKey] },
      arrangement(["a", "b"], ["c"]),
    );
    assert.include(message, "probe [list]");
    assert.include(message, "collation-defined key must be the last key");
  });

  it("grouping keys of mixed direction", async () => {
    const message = await refusal(
      { keys: [numberKey("at", "asc"), numberKey("bt", "desc"), idKey] },
      arrangement(["a", "b"], ["c"]),
    );
    assert.include(message, "probe [list]");
    assert.include(message, "do not share one direction");
  });

  it("groups whose order is the names' order, so an id-only order would pass", async () => {
    const message = await refusal(timeThenId, arrangement(["a", "b"], ["c"]));
    assert.include(message, "probe [list]");
    assert.include(message, "cannot tell the leading keys from the id order");
  });

  it("the same, for a descending order", async () => {
    const message = await refusal(
      { keys: [numberKey("at", "desc"), idKeyDesc] },
      arrangement(["a"], ["b", "c"]),
    );
    assert.include(message, "probe [list]");
    assert.include(message, "cannot tell the leading keys from the id order");
  });

  it("groups with one inversion pass the guard (the listing is read next)", async () => {
    const message = await refusal(timeThenId, arrangement(["b", "c"], ["a"]));
    assert.include(message, "the listing is not in the declared order");
    const mirrored = await refusal(
      { keys: [numberKey("at", "desc"), idKeyDesc] },
      arrangement(["b", "c"], ["a"]),
    );
    assert.include(mirrored, "the listing is not in the declared order");
  });

  it("collation names whose order is the groups' order, so a name-only order would pass", async () => {
    const message = await refusal(
      { keys: [numberKey("at", "asc"), nameKey("asc")] },
      arrangement(["a", "b"], ["c"]),
    );
    assert.include(message, "probe [list]");
    assert.include(message, "cannot tell the leading keys from the collation order");
    const descending = await refusal(
      { keys: [numberKey("at", "desc"), nameKey("desc")] },
      arrangement(["a"], ["b", "c"]),
    );
    assert.include(descending, "cannot tell the leading keys from the collation order");
  });

  it("collation names with one inversion pass the guard (the listing is read next)", async () => {
    const message = await refusal(
      { keys: [numberKey("at", "asc"), nameKey("asc")] },
      arrangement(["b", "c"], ["a"]),
    );
    assert.include(message, "does not hold exactly the arranged rows");
    const descending = await refusal(
      { keys: [numberKey("at", "desc"), nameKey("desc")] },
      arrangement(["b"], ["a", "c"]),
    );
    assert.include(descending, "does not hold exactly the arranged rows");
  });

  it("a pages walk that never terminates fails the case instead of hanging it", async () => {
    const message = await refusal(
      timeThenId,
      {
        groups: [["b", "c"], ["a"]],
        listed: Effect.succeed(["b", "c", "a"]),
        pages: () => Effect.forever(Effect.yieldNow),
      },
      "20 millis",
    );
    assert.include(message, "probe [list]");
    assert.include(message, "pages of 1 did not terminate within 20 ms");
  });
});

// ---- the backend's `<` -------------------------------------------------------------------------------

describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] !== undefined)(
  "SQLite's default collation (research A3)",
  () => {
    it.effect(
      "orders the BASE-06 strings by code unit, pair by pair, as the generated case assumes",
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          const codeUnit = ["KEY1", "Key-1", "key-1", "key10", "key2", "key_1"];
          assert.deepStrictEqual(
            ["key-1", "Key-1", "key_1", "KEY1", "key10", "key2"].sort(Ord.String),
            codeUnit,
          );
          for (const [a, b] of codeUnit.slice(1).map((next, index) => [codeUnit[index], next])) {
            const rows = yield* sql<{
              readonly lt: number;
            }>`SELECT CASE WHEN CAST(${a ?? ""} AS TEXT) < CAST(${b ?? ""} AS TEXT) THEN 1 ELSE 0 END AS lt`;
            assert.strictEqual(Number(rows[0]?.lt), 1, `${a} < ${b}`);
          }
        }).pipe(Effect.provide(TestSql.layer("records_list_probe"))),
    );
  },
);

// Phase 13 plan 03: the `list` verdict fixture. `Listings` owns one record store, `EntryRecords`, over the
// table `listings_entry`, with three listings that each declare an order: `byOwner` (createdAt, id: both
// canonical), `byName` (createdAt, name: the name is collation-defined) and `page` (the paged form of the
// first). `BrokenListings` keeps the SQL adapter and gives the memory one three faults, one per listing: ties
// in the wrong direction, a locale comparison on the collation key, and a page seek on `createdAt` alone.
// Each fault is caught by exactly its generated case, on memory only.
import { AuthPlugin } from "@awthaq/core";
import { Keyset } from "@awthaq/ports";
import { KeysetSql } from "@awthaq/sql";
import { assert } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ord from "effect/Order";
import * as Ref from "effect/Ref";
import * as HttpApi from "effect/http-api/HttpApi";
import * as SqlClient from "effect/sql/SqlClient";
import type { ListArrangement } from "../../src/internal/contract.ts";
import * as RecordsContract from "../../src/RecordsContract.ts";

export interface EntryRecord {
  readonly id: string;
  readonly owner: string;
  readonly name: string;
  /** Epoch milliseconds, a BIGINT column. */
  readonly createdAt: number;
}

export type EntryCursor = {
  readonly createdAt: number;
  readonly id: string;
};

const createdAtKey = Keyset.key({
  column: "createdAt",
  direction: "asc",
  order: Ord.Number,
  row: (entry: EntryRecord) => entry.createdAt,
});
const idKey = Keyset.key({
  column: "id",
  direction: "asc",
  text: "canonical",
  order: Ord.String,
  row: (entry: EntryRecord) => entry.id,
});

/** `byOwner`: oldest first, ties by id (canonical). */
export const entryOrder: Keyset.Order<EntryRecord> = { keys: [createdAtKey, idKey] };

/** `byName`: oldest first, ties by name, whose order the backend's collation decides. */
export const nameOrder: Keyset.Order<EntryRecord> = {
  keys: [
    createdAtKey,
    Keyset.key({
      column: "name",
      direction: "asc",
      text: "collation",
      order: Ord.String,
      row: (entry: EntryRecord) => entry.name,
    }),
  ],
};

/** `page`: the paged twin of `entryOrder`. */
export const entryPage: Keyset.Declaration<EntryRecord, EntryCursor> = {
  keys: [
    Keyset.key({
      column: "createdAt",
      direction: "asc",
      order: Ord.Number,
      row: (entry: EntryRecord) => entry.createdAt,
      cursor: (cursor: EntryCursor) => cursor.createdAt,
    }),
    Keyset.key({
      column: "id",
      direction: "asc",
      text: "canonical",
      order: Ord.String,
      row: (entry: EntryRecord) => entry.id,
      cursor: (cursor: EntryCursor) => cursor.id,
    }),
  ],
  cursorOf: (entry) => ({ createdAt: entry.createdAt, id: entry.id }),
};

export interface EntryRecordsShape {
  readonly add: (entry: EntryRecord) => Effect.Effect<void>;
  readonly findById: (id: string) => Effect.Effect<Option.Option<EntryRecord>>;
  readonly byOwner: (owner: string) => Effect.Effect<ReadonlyArray<EntryRecord>>;
  readonly byName: Effect.Effect<ReadonlyArray<EntryRecord>>;
  readonly page: (
    request: Keyset.Request<EntryCursor>,
  ) => Effect.Effect<Keyset.Page<EntryRecord, EntryCursor>>;
  /** A set and a count: the owner's entries in no promised order, and how many there are. */
  readonly search: (owner: string) => Effect.Effect<{
    readonly items: ReadonlyArray<EntryRecord>;
    readonly total: number;
  }>;
}

/** The faults of `BrokenListings`' memory adapter. */
const wrongTies = (a: EntryRecord, b: EntryRecord): number =>
  a.createdAt - b.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
const localeNames = (a: EntryRecord, b: EntryRecord): number =>
  a.createdAt - b.createdAt || a.name.localeCompare(b.name);

const memory = (broken: boolean): Effect.Effect<EntryRecordsShape> =>
  Effect.gen(function* () {
    const state = yield* Ref.make(HashMap.empty<string, EntryRecord>());
    const all = Effect.map(Ref.get(state), (s) => Array.from(HashMap.values(s)));
    return {
      add: (entry) => Ref.update(state, HashMap.set(entry.id, entry)),
      findById: (id) => Effect.map(Ref.get(state), HashMap.get(id)),
      byOwner: (owner) =>
        Effect.map(all, (entries) => {
          const owned = entries.filter((entry) => entry.owner === owner);
          return broken ? owned.sort(wrongTies) : Keyset.sorted(entryOrder, owned);
        }),
      byName: Effect.map(all, (entries) =>
        broken ? entries.sort(localeNames) : Keyset.sorted(nameOrder, entries),
      ),
      search: (owner) =>
        Effect.map(all, (entries) => {
          const items = entries.filter((entry) => entry.owner === owner);
          return { items, total: items.length };
        }),
      page: (request) =>
        Keyset.paginate(entryPage, request, (fetch) =>
          Effect.map(all, (entries) => {
            if (!broken) return Keyset.window(entryPage, entries, fetch);
            const after = fetch.after;
            return Keyset.sorted(entryPage, entries)
              .filter((entry) => Option.isNone(after) || entry.createdAt > after.value.createdAt)
              .slice(0, fetch.take);
          }),
        ),
    };
  });

interface EntryRow {
  readonly id: string;
  readonly owner: string;
  readonly name: string;
  readonly createdAt: number | string | bigint;
}

const toRecord = (row: EntryRow): EntryRecord => ({
  id: row.id,
  owner: row.owner,
  name: row.name,
  createdAt: Number(row.createdAt),
});

const sqlAdapter: Effect.Effect<EntryRecordsShape, never, SqlClient.SqlClient> = Effect.gen(
  function* () {
    const sql = yield* SqlClient.SqlClient;
    const seek = KeysetSql.make(entryPage);
    return {
      add: (entry) =>
        sql`INSERT INTO listings_entry (id, owner, name, "createdAt")
          VALUES (${entry.id}, ${entry.owner}, ${entry.name}, ${entry.createdAt})`.pipe(
          Effect.orDie,
          Effect.asVoid,
        ),
      findById: (id) =>
        sql<EntryRow>`SELECT * FROM listings_entry WHERE id = ${id}`.pipe(
          Effect.map((rows) => Option.map(Option.fromNullishOr(rows[0]), toRecord)),
          Effect.orDie,
        ),
      byOwner: (owner) =>
        sql<EntryRow>`SELECT * FROM listings_entry WHERE owner = ${owner}
          ORDER BY ${KeysetSql.orderBy(entryOrder)(sql)}`.pipe(
          Effect.map((rows) => rows.map(toRecord)),
          Effect.orDie,
        ),
      byName:
        sql<EntryRow>`SELECT * FROM listings_entry ORDER BY ${KeysetSql.orderBy(nameOrder)(sql)}`.pipe(
          Effect.map((rows) => rows.map(toRecord)),
          Effect.orDie,
        ),
      search: (owner) =>
        sql<EntryRow>`SELECT * FROM listings_entry WHERE owner = ${owner}`.pipe(
          Effect.map((rows) => ({ items: rows.map(toRecord), total: rows.length })),
          Effect.orDie,
        ),
      page: (request) =>
        Keyset.paginate(entryPage, request, (fetch) =>
          sql<EntryRow>`SELECT * FROM listings_entry
            WHERE ${sql.and(Option.isNone(fetch.after) ? [] : [seek.after(sql, fetch.after.value)])}
            ORDER BY ${seek.orderBy(sql)} LIMIT ${fetch.take}`.pipe(
            Effect.map((rows) => rows.map(toRecord)),
            Effect.orDie,
          ),
        ),
    };
  },
);

export class EntryRecords extends Context.Service<EntryRecords, EntryRecordsShape>()(
  "listings/records/EntryRecords",
) {
  static readonly layerMemory = Layer.effect(EntryRecords, memory(false));
  static readonly layerMemoryBroken = Layer.effect(EntryRecords, memory(true));
  static readonly layerSql = Layer.effect(EntryRecords, sqlAdapter);
}

const migrations = [
  {
    name: "create_listings_tables",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`CREATE TABLE listings_entry (
        id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, "createdAt" BIGINT NOT NULL)`;
    }),
  },
];

const tables = { listings_entry: AuthPlugin.Table.global("a test fixture's table") };

export class Listings extends AuthPlugin.Service<Listings, {}>()("listings", {
  apiVersion: 1,
  contract: HttpApi.make("auth"),
  tables,
  migrations,
  records: { memory: EntryRecords.layerMemory, sql: EntryRecords.layerSql },
}) {
  static readonly layer = AuthPlugin.layer(Listings, { make: Effect.succeed({}) });
}

export class BrokenListings extends AuthPlugin.Service<BrokenListings, {}>()("listings", {
  apiVersion: 1,
  contract: HttpApi.make("auth"),
  tables,
  migrations,
  records: { memory: EntryRecords.layerMemoryBroken, sql: EntryRecords.layerSql },
}) {
  static readonly layer = AuthPlugin.layer(BrokenListings, { make: Effect.succeed({}) });
}

/** `019a8f00-0000-7000-8000-00000000000N`: canonical ids, so the code-unit order is the numeric one. */
const entryId = (n: number): string => `019a8f00-0000-7000-8000-${String(n).padStart(12, "0")}`;

const entry = (n: number, createdAt: number, owner = "o", name = `entry-${n}`): EntryRecord => ({
  id: entryId(n),
  owner,
  name,
  createdAt,
});

const ids = (entries: ReadonlyArray<EntryRecord>) => entries.map((item) => item.id);

/**
 * Ids 2-4 tied at 1000, id 1 later: the later row holds the smallest id, so an order by id alone cannot pass, and
 * the rows go in neither in the declared order nor in id order, so storage order cannot either. `other` is a second
 * owner's row at the same instant.
 */
const arrangeTied = (records: EntryRecordsShape, withOther: boolean) =>
  Effect.gen(function* () {
    yield* records.add(entry(4, 1000));
    yield* records.add(entry(1, 2000));
    yield* records.add(entry(3, 1000));
    yield* records.add(entry(2, 1000));
    if (withOther) yield* records.add(entry(5, 1000, "other"));
  });

const byOwnerArrangement = Effect.gen(function* () {
  const records = yield* EntryRecords;
  yield* arrangeTied(records, true);
  const arranged: ListArrangement<EntryRecords> = {
    groups: [[entryId(2), entryId(3), entryId(4)], [entryId(1)]],
    listed: Effect.map(records.byOwner("o"), ids),
  };
  return arranged;
});

/** The six BASE-06 strings: five tied at one instant (in a scrambled insert order), `A-later` a millisecond later (it sorts below every tied name). */
const byNameArrangement = Effect.gen(function* () {
  const records = yield* EntryRecords;
  yield* records.add(entry(2, 1000, "o", "key_1"));
  yield* records.add(entry(6, 1001, "o", "A-later"));
  yield* records.add(entry(1, 1000, "o", "key-1"));
  yield* records.add(entry(5, 1000, "o", "key10"));
  yield* records.add(entry(3, 1000, "o", "KEY1"));
  yield* records.add(entry(4, 1000, "o", "Key-1"));
  const arranged: ListArrangement<EntryRecords> = {
    groups: [["key-1", "Key-1", "key_1", "KEY1", "key10"], ["A-later"]],
    listed: Effect.map(records.byName, (entries) => entries.map((item) => item.name)),
  };
  return arranged;
});

const walk = (limit: number) =>
  Effect.gen(function* () {
    const records = yield* EntryRecords;
    const seen: Array<string> = [];
    let after: Option.Option<EntryCursor> = Option.none();
    // Bounded by the fixture's four rows, so a faulty cursor cannot loop for ever.
    for (let step = 0; step < 10; step++) {
      const page = yield* records.page({ after, limit });
      seen.push(...ids(page.items));
      if (Option.isNone(page.nextCursor)) break;
      after = page.nextCursor;
    }
    return seen;
  });

const pageArrangement = Effect.gen(function* () {
  const records = yield* EntryRecords;
  yield* arrangeTied(records, false);
  const arranged: ListArrangement<EntryRecords> = {
    groups: [[entryId(2), entryId(3), entryId(4)], [entryId(1)]],
    listed: walk(Keyset.MAX_LIMIT),
    pages: walk,
  };
  return arranged;
});

export const searchCase: RecordsContract.Case<EntryRecords> = {
  name: "the owner's entries and their count",
  run: Effect.gen(function* () {
    const records = yield* EntryRecords;
    yield* arrangeTied(records, true);
    const found = yield* records.search("o");
    assert.deepStrictEqual(ids(found.items).sort(), [1, 2, 3, 4].map(entryId));
    assert.strictEqual(found.total, 4);
  }),
};

/** Every operation's verdict, so a test can swap one (`search`'s reason) and build the suite again. */
export const listingOperations = {
  add: {
    write: [
      {
        name: "an entry added is found by id",
        run: Effect.gen(function* () {
          const records = yield* EntryRecords;
          yield* records.add(entry(1, 1000));
          assert.deepStrictEqual(yield* records.findById(entryId(1)), Option.some(entry(1, 1000)));
        }),
      },
    ],
  },
  findById: {
    read: [
      {
        name: "an unknown id is absent",
        run: Effect.gen(function* () {
          const records = yield* EntryRecords;
          assert.isTrue(Option.isNone(yield* records.findById(entryId(9))));
        }),
      },
    ],
  },
  byOwner: { list: { order: entryOrder, arrange: byOwnerArrangement } },
  byName: { list: { order: nameOrder, arrange: byNameArrangement } },
  page: { list: { order: entryPage, arrange: pageArrangement } },
  search: { list: { unordered: "the answer is a set and a count", cases: [searchCase] } },
} satisfies {
  readonly [
    K in keyof RecordsContract.Operations<EntryRecordsShape>
  ]: RecordsContract.Verdict<EntryRecords>;
};

export const entryRecords = RecordsContract.suite(EntryRecords, { operations: listingOperations });

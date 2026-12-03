// Phase 13 plan 10 (ORD-03): the compile-time half of the `list` verdict. `tsc -p tsconfig.test.json` is the
// assertion; the token runtime test makes the file a suite.
//
// An operation whose success type is rows (an array, a `Keyset.Page`, an `{ items }` set, in a function or an
// `Effect`-valued member) cannot take `read`: it takes `list`, so a listing with no declared order does not
// compile. Each refusal sits beside the identical suite with that operation under `list` and no directive, so
// the directive can only be firing for the ban. `write`, `atomic` + `race`, `exempt` and `list` stay open to every
// operation. Each builder is never called: it only has to type-check or fail to.
import { it } from "@effect/vitest";
import * as RecordsContract from "../src/RecordsContract.ts";
import {
  EntryRecords,
  entryOrder,
  entryPage,
  listingOperations,
  nameOrder,
  searchCase,
} from "./support/Listings.ts";

// A function returning an array.
export const arrayUnderRead = () =>
  RecordsContract.suite(EntryRecords, {
    operations: {
      ...listingOperations,
      // @ts-expect-error - byOwner returns rows: it takes list
      byOwner: { read: [searchCase] },
    },
  });
export const arrayUnderList = () =>
  RecordsContract.suite(EntryRecords, {
    operations: { ...listingOperations, byOwner: listingOperations.byOwner },
  });

// A function returning a `Keyset.Page`.
export const pageUnderRead = () =>
  RecordsContract.suite(EntryRecords, {
    operations: {
      ...listingOperations,
      // @ts-expect-error - page returns rows: it takes list
      page: { read: [searchCase] },
    },
  });
export const pageUnderList = () =>
  RecordsContract.suite(EntryRecords, {
    operations: { ...listingOperations, page: listingOperations.page },
  });

// A function returning `{ items, total }`.
export const setUnderRead = () =>
  RecordsContract.suite(EntryRecords, {
    operations: {
      ...listingOperations,
      // @ts-expect-error - search returns rows: it takes list
      search: { read: [searchCase] },
    },
  });
export const setUnderList = () =>
  RecordsContract.suite(EntryRecords, {
    operations: { ...listingOperations, search: listingOperations.search },
  });

// An `Effect`-valued member returning an array.
export const effectArrayUnderRead = () =>
  RecordsContract.suite(EntryRecords, {
    operations: {
      ...listingOperations,
      // @ts-expect-error - byName returns rows: it takes list
      byName: { read: [searchCase] },
    },
  });
export const effectArrayUnderList = () =>
  RecordsContract.suite(EntryRecords, {
    operations: { ...listingOperations, byName: listingOperations.byName },
  });

// What stays open: `read` on a single row (an `Option`), `write`, `atomic` + `race` and `exempt` on a listing, and
// both `list` forms (the fixture's own suite builds with them).
export const optionUnderRead = () =>
  RecordsContract.suite(EntryRecords, {
    operations: { ...listingOperations, findById: { read: [searchCase] } },
  });
export const listingUnderWrite = () =>
  RecordsContract.suite(EntryRecords, {
    operations: { ...listingOperations, byOwner: { write: [searchCase] } },
  });
export const listingUnderAtomic = () =>
  RecordsContract.suite(EntryRecords, {
    operations: {
      ...listingOperations,
      byOwner: { atomic: [searchCase], race: [searchCase] },
    },
  });
export const listingUnderExempt = () =>
  RecordsContract.suite(EntryRecords, {
    operations: { ...listingOperations, byOwner: { exempt: "not driven here" } },
  });
export const orderedAndUnorderedLists = () =>
  RecordsContract.suite(EntryRecords, {
    operations: {
      ...listingOperations,
      byOwner: { list: { order: entryOrder, arrange: listingOperations.byOwner.list.arrange } },
      byName: { list: { order: nameOrder, arrange: listingOperations.byName.list.arrange } },
      page: { list: { order: entryPage, arrange: listingOperations.page.list.arrange } },
      search: { list: { unordered: "a set and a count", cases: [searchCase] } },
    },
  });

it("is a type-only file", () => {});

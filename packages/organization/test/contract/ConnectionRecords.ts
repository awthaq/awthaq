// Plan 25 ticket 14 (ADR-EA-041 decision 9): `ConnectionRecords`' contract, run on memory and SQL (Postgres under
// `pnpm test:pg`; libSQL too, as an extra adapter in `Contract.test.ts`). The records hold a connection's rows only;
// an update never brings a removed connection back (plan 24 C6). A connection's email domains are claims, proven
// by the DomainClaims contract (one owner per domain, one connection per protocol, routes, `domainsOf` order) and
// the lifecycle's `domain races`, not here.
import { SealedColumn } from "@awthaq/sql";
import { RecordsContract, type TestAuth } from "@awthaq/test";
import { assert } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as TestClock from "effect/testing/TestClock";
import * as ConnectionRecords from "../../src/ConnectionRecords.ts";
import { ambientOrganization } from "../support.ts";

// The records layers need `Encryption` (the sealed `clientSecret` column); the sealed suite below

/** What a sealed secret holds, opened through the substrate. */
const openSecret = (sealed: SealedColumn.Sealed<string>) =>
  Effect.map(SealedColumn.orDie(sealed.open), Redacted.value);

const input = (
  id: string,
  organizationId: string,
  overrides: Partial<ConnectionRecords.ConnectionInput> = {},
): ConnectionRecords.ConnectionInput => ({
  id,
  organizationId,
  kind: "oidc",
  name: "Acme SSO",
  issuer: "https://idp.acme.example",
  discoveryUrl: "https://idp.acme.example/.well-known/openid-configuration",
  clientId: "client-1",
  clientSecret: Redacted.make("provider-secret"),
  scopes: ["openid", "email"],
  ...overrides,
});

let isolationCounter = 0;
interface Row {
  readonly id: string;
  readonly organizationId: string;
}
const orgOf = (row: Row, as: "owner" | "other") =>
  as === "owner" ? row.organizationId : "another-organization";
const using = <A, E, R>(
  use: (records: ConnectionRecords.ConnectionRecordsShape) => Effect.Effect<A, E, R>,
) => Effect.flatMap(ConnectionRecords.ConnectionRecords, use);
const present = (row: Row) =>
  using((records) => Effect.map(records.findById(row.organizationId, row.id), Option.isSome));

const isolationMethods: {
  readonly [K in keyof ConnectionRecords.ConnectionRecordsShape]: TestAuth.MethodClass<
    Row,
    ConnectionRecords.ConnectionRecords
  >;
} = {
  create: { insert: true },
  sealSecret: {
    derived: "seals a value under the connection's AAD; reads and writes no table",
  },
  findById: {
    keyed: {
      run: (row, as) =>
        using((records) => Effect.map(records.findById(orgOf(row, as), row.id), Option.isSome)),
    },
  },
  listByOrganization: {
    keyed: {
      run: (row, as) =>
        using((records) =>
          Effect.map(records.listByOrganization(orgOf(row, as)), (rows) =>
            rows.some((found) => found.id === row.id),
          ),
        ),
    },
  },
  update: {
    keyed: {
      run: (row, as) =>
        using((records) =>
          records.update(orgOf(row, as), row.id, { name: "Renamed" }).pipe(
            Effect.as(true),
            Effect.catchTag("ConnectionRecordNotFound", () => Effect.succeed(false)),
          ),
        ),
    },
  },
  remove: {
    keyed: {
      run: (row, as) =>
        using((records) =>
          records.remove(orgOf(row, as), row.id).pipe(
            Effect.as(true),
            Effect.catchTag("ConnectionRecordNotFound", () => Effect.succeed(false)),
          ),
        ),
    },
  },
  removeAllForOrganization: {
    keyed: {
      run: (row, as) =>
        using((records) =>
          Effect.gen(function* () {
            const before = yield* present(row);
            yield* records.removeAllForOrganization(orgOf(row, as));
            return before && !(yield* present(row));
          }),
        ),
    },
  },
};

const insertRow = Effect.gen(function* () {
  const records = yield* ConnectionRecords.ConnectionRecords;
  isolationCounter += 1;
  const organizationId = yield* ambientOrganization;
  const created = yield* records.create(input(`isolation-${isolationCounter}`, organizationId));
  return { id: created.id, organizationId };
});

export const connectionRecords = RecordsContract.suite(ConnectionRecords.ConnectionRecords, {
  operations: {
    create: {
      write: [
        {
          name: "create then findById round-trips every field, scoped to its organization",
          run: Effect.gen(function* () {
            const records = yield* ConnectionRecords.ConnectionRecords;
            const created = yield* records.create(input("c1", "org-1"));
            const found = yield* records.findById("org-1", "c1");
            assert.isTrue(Option.isSome(found));
            if (Option.isSome(found)) {
              assert.strictEqual(found.value.name, "Acme SSO");
              assert.strictEqual(found.value.kind, "oidc");
              assert.deepStrictEqual(found.value.issuer, Option.some("https://idp.acme.example"));
              assert.isTrue(Option.isSome(found.value.clientSecret));
              if (Option.isSome(found.value.clientSecret)) {
                assert.strictEqual(
                  yield* openSecret(found.value.clientSecret.value),
                  "provider-secret",
                );
              }
              assert.deepStrictEqual(found.value.scopes, ["openid", "email"]);
              assert.isTrue(Option.isNone(found.value.userinfoEndpoint));
              assert.strictEqual(
                DateTime.toEpochMillis(found.value.createdAt),
                DateTime.toEpochMillis(created.createdAt),
              );
            }
            // Another organization cannot read it by id.
            assert.isTrue(Option.isNone(yield* records.findById("org-2", "c1")));
          }),
        },
      ],
    },
    findById: {
      read: [
        {
          name: "finds a connection only in its own organization",
          run: Effect.gen(function* () {
            const records = yield* ConnectionRecords.ConnectionRecords;
            yield* records.create(input("c-find", "org-1"));
            assert.isTrue(Option.isSome(yield* records.findById("org-1", "c-find")));
            assert.isTrue(Option.isNone(yield* records.findById("org-2", "c-find")));
          }),
        },
      ],
    },
    listByOrganization: {
      list: {
        order: ConnectionRecords.connectionOrder,
        arrange: Effect.gen(function* () {
          const records = yield* ConnectionRecords.ConnectionRecords;
          const id = (n: number) => `019a8f00-0000-7000-8000-00000000000${n}`;
          // The tied pair goes in by descending id, so insertion order cannot pass for id order, and the later row
          // holds the smallest id, so an order by id alone cannot pass.
          const tiedSecond = yield* records.create(input(id(3), "org-1"));
          const tiedFirst = yield* records.create(input(id(2), "org-1"));
          yield* records.create(input(id(4), "org-2"));
          yield* TestClock.adjust("1 millis");
          const later = yield* records.create(input(id(1), "org-1"));
          return {
            groups: [[tiedFirst.id, tiedSecond.id], [later.id]],
            listed: Effect.map(records.listByOrganization("org-1"), (rows) =>
              rows.map((row) => row.id),
            ),
          };
        }),
        cases: [
          {
            name: "list is per organization and a missing connection is ConnectionRecordNotFound",
            run: Effect.gen(function* () {
              const records = yield* ConnectionRecords.ConnectionRecords;
              yield* records.create(input("c1", "org-1"));
              yield* records.create(input("c2", "org-1"));
              yield* records.create(input("c3", "org-2"));
              assert.sameMembers(
                (yield* records.listByOrganization("org-1")).map((row) => row.id),
                ["c1", "c2"],
              );
              yield* records.remove("org-1", "c1");
              const missing = yield* records.remove("org-2", "c1").pipe(Effect.flip);
              assert.strictEqual(missing._tag, "ConnectionRecordNotFound");
            }),
          },
        ],
      },
    },
    update: {
      atomic: [
        {
          name: "update patches fields, null clears one, and a missing connection is ConnectionRecordNotFound",
          run: Effect.gen(function* () {
            const records = yield* ConnectionRecords.ConnectionRecords;
            yield* records.create(input("c1", "org-1"));
            const patched = yield* records.update("org-1", "c1", {
              name: "Renamed",
              clientSecret: null,
              userinfoEndpoint: "https://idp.acme.example/userinfo",
            });
            assert.strictEqual(patched.name, "Renamed");
            assert.isTrue(Option.isNone(patched.clientSecret));
            assert.deepStrictEqual(
              patched.userinfoEndpoint,
              Option.some("https://idp.acme.example/userinfo"),
            );
            assert.isTrue(
              DateTime.toEpochMillis(patched.updatedAt) >=
                DateTime.toEpochMillis(patched.createdAt),
            );
            const missing = yield* records.update("org-2", "c1", { name: "x" }).pipe(Effect.flip);
            assert.strictEqual(missing._tag, "ConnectionRecordNotFound");
          }),
        },
      ],
      race: [
        {
          name: "an update racing a removal never brings the connection back (plan 24 C6)",
          run: Effect.gen(function* () {
            const records = yield* ConnectionRecords.ConnectionRecords;
            for (let round = 0; round < RecordsContract.CONCURRENCY; round++) {
              const id = `c6-${round}`;
              yield* records.create(input(id, "org-1"));
              const [removed] = yield* Effect.all(
                [
                  Effect.exit(records.remove("org-1", id)),
                  Effect.exit(records.update("org-1", id, { name: "Renamed" })),
                ],
                { concurrency: "unbounded" },
              );
              assert.strictEqual(removed?._tag, "Success");
              assert.isTrue(
                Option.isNone(yield* records.findById("org-1", id)),
                `round ${round}: resurrected`,
              );
            }
          }),
        },
      ],
    },
    remove: {
      write: [
        {
          name: "removes the connection; a second remove is ConnectionRecordNotFound",
          run: Effect.gen(function* () {
            const records = yield* ConnectionRecords.ConnectionRecords;
            yield* records.create(input("c-rm", "org-1"));
            yield* records.remove("org-1", "c-rm");
            assert.isTrue(Option.isNone(yield* records.findById("org-1", "c-rm")));
            const again = yield* Effect.flip(records.remove("org-1", "c-rm"));
            assert.strictEqual(again._tag, "ConnectionRecordNotFound");
          }),
        },
      ],
    },
    sealSecret: {
      write: [
        {
          name: "a secret sealed ahead is stored as sealed, opens to its plaintext, and is refused for another connection",
          run: Effect.gen(function* () {
            const records = yield* ConnectionRecords.ConnectionRecords;
            const sealed = yield* records.sealSecret("c-prep", Redacted.make("prepared-secret"));
            yield* records.create(input("c-prep", "org-1", { clientSecret: sealed }));
            const stored = Option.getOrThrow(yield* records.findById("org-1", "c-prep"));
            assert.strictEqual(
              yield* openSecret(Option.getOrThrow(stored.clientSecret)),
              "prepared-secret",
            );
            const rotated = yield* records.sealSecret("c-prep", Redacted.make("rotated-secret"));
            const updated = yield* records.update("org-1", "c-prep", { clientSecret: rotated });
            assert.strictEqual(
              yield* openSecret(Option.getOrThrow(updated.clientSecret)),
              "rotated-secret",
            );
            // The envelope is bound to its connection: another id cannot take it (a defect, no row written).
            const stolen = yield* Effect.exit(
              records.create(input("c-other", "org-1", { clientSecret: sealed })),
            );
            assert.isTrue(Exit.isFailure(stolen) && Cause.hasDies(stolen.cause));
            assert.isTrue(Option.isNone(yield* records.findById("org-1", "c-other")));
          }),
        },
      ],
    },
    removeAllForOrganization: {
      write: [
        {
          name: "removeAllForOrganization sweeps only that organization's connections",
          run: Effect.gen(function* () {
            const records = yield* ConnectionRecords.ConnectionRecords;
            yield* records.create(input("c1", "org-1"));
            yield* records.create(input("c2", "org-2"));
            yield* records.removeAllForOrganization("org-1");
            assert.strictEqual((yield* records.listByOrganization("org-1")).length, 0);
            assert.strictEqual((yield* records.listByOrganization("org-2")).length, 1);
          }),
        },
      ],
    },
  },
  tenancy: {
    covers: ["organization_oauth_connection"],
    cases: [
      { table: "organization_oauth_connection", insert: insertRow, methods: isolationMethods },
    ],
  },
});

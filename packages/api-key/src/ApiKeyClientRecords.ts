// @awthaq/api-key — ApiKeyClientRecords
//
// MAPS-003/OCM-001/OCM-005. Persistence for `apikey_client`: the `client_credentials`
// clients that mint short-lived service tokens. Like `ApiKeyRecords`, only SHA-256
// hashes are stored. A client holds at most two valid secret hashes (ADR-EA-022): the
// current one and, for a bounded grace window after `rotateSecret`, the previous one,
// so a rotation never needs a hard cut-over.

import { Users } from "@awthaq/core";
import { Defects, Keyset } from "@awthaq/ports";
import { Models as SqlModels, StoreFailure } from "@awthaq/sql";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ord from "effect/Order";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

export interface ApiKeyClientRecord {
  readonly clientId: string;
  readonly ownerId: Users.UserId;
  readonly name: string;
  readonly scopes: ReadonlyArray<string>;
  readonly secretHash: string;
  /** The hash `rotateSecret` replaced; valid only until `previousExpiresAt`. */
  readonly previousSecretHash: Option.Option<string>;
  readonly previousExpiresAt: Option.Option<DateTime.Utc>;
  readonly createdAt: DateTime.Utc;
  readonly revokedAt: Option.Option<DateTime.Utc>;
}

export interface ApiKeyClientRecordsShape {
  /** A record whose client id already exists is a defect (ids are fresh UUIDv7s), on every adapter. */
  readonly insert: (
    record: ApiKeyClientRecord,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
  readonly findById: (
    clientId: string,
  ) => Effect.Effect<Option.Option<ApiKeyClientRecord>, StoreFailure.StoreUnavailable>;
  /** Newest first. */
  readonly listByOwner: (
    ownerId: Users.UserId,
  ) => Effect.Effect<ReadonlyArray<ApiKeyClientRecord>, StoreFailure.StoreUnavailable>;
  /**
   * Sets `revokedAt` once; a client already revoked keeps its first revocation time. `true` only for
   * the call that revoked it, so of any number of concurrent revocations exactly one answers `true`.
   */
  readonly revoke: (
    clientId: string,
    at: DateTime.Utc,
  ) => Effect.Effect<boolean, StoreFailure.StoreUnavailable>;
  /** The current hash becomes the previous one (valid until `previousExpiresAt`); `secretHash` becomes current. */
  readonly rotateSecret: (input: {
    readonly clientId: string;
    readonly secretHash: string;
    readonly previousExpiresAt: DateTime.Utc;
  }) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
  /** Erasure: every client the user owns, revoked or not. Idempotent. */
  readonly deleteByOwner: (
    ownerId: Users.UserId,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
}

export class ApiKeyClientRecords extends Context.Service<
  ApiKeyClientRecords,
  ApiKeyClientRecordsShape
>()("awthaq/api-key/records/ApiKeyClientRecords") {}

/**
 * The one order both adapters answer `listByOwner` in: newest first, equal times by client id descending. A
 * client id is caller-supplied text, so equal-time ties follow each backend's own comparison of it.
 */
export const apiKeyClientOrder: Keyset.Order<ApiKeyClientRecord> = {
  keys: [
    Keyset.key({
      column: "createdAt",
      direction: "desc",
      order: DateTime.Order,
      row: (record: ApiKeyClientRecord) => record.createdAt,
    }),
    Keyset.key({
      column: "clientId",
      direction: "desc",
      text: "collation",
      order: Ord.String,
      row: (record: ApiKeyClientRecord) => record.clientId,
    }),
  ],
};

// ---- layerMemory ------------------------------------------------------------

const newestFirst = (
  records: ReadonlyArray<ApiKeyClientRecord>,
): ReadonlyArray<ApiKeyClientRecord> =>
  [...records].sort(
    Keyset.chronological({
      createdAt: (record: ApiKeyClientRecord) => record.createdAt,
      id: (record) => record.clientId,
      direction: "desc",
    }),
  );

type Clients = HashMap.HashMap<string, ApiKeyClientRecord>;

/** The memory twin of SQL's primary-key violation: a caller-minted id is never reused. */
const duplicateId = (clientId: string) =>
  Defects.invariantViolation(
    "ApiKeyClientRecords.duplicateId",
    `awthaq: ApiKeyClientRecords already holds a client with id ${clientId}`,
  );

export const layerMemory = Layer.effect(
  ApiKeyClientRecords,
  Effect.gen(function* () {
    const state = yield* Ref.make(HashMap.empty<string, ApiKeyClientRecord>());
    const update = (clientId: string, change: (record: ApiKeyClientRecord) => ApiKeyClientRecord) =>
      Ref.update(state, (records) =>
        Option.match(HashMap.get(records, clientId), {
          onNone: () => records,
          onSome: (record) => HashMap.set(records, clientId, change(record)),
        }),
      );
    return ApiKeyClientRecords.of({
      insert: (record) =>
        Effect.flatMap(
          Ref.modify(state, (records): [boolean, Clients] =>
            HashMap.has(records, record.clientId)
              ? [false, records]
              : [true, HashMap.set(records, record.clientId, record)],
          ),
          (stored) => (stored ? Effect.void : duplicateId(record.clientId)),
        ),
      findById: (clientId) => Ref.get(state).pipe(Effect.map(HashMap.get(clientId))),
      listByOwner: (ownerId) =>
        Ref.get(state).pipe(
          Effect.map((records) =>
            newestFirst(HashMap.toValues(records).filter((record) => record.ownerId === ownerId)),
          ),
        ),
      revoke: (clientId, at) =>
        Ref.modify(state, (records): [boolean, Clients] => {
          const found = HashMap.get(records, clientId);
          return Option.isNone(found) || Option.isSome(found.value.revokedAt)
            ? [false, records]
            : [
                true,
                HashMap.set(records, clientId, { ...found.value, revokedAt: Option.some(at) }),
              ];
        }),
      rotateSecret: ({ clientId, secretHash, previousExpiresAt }) =>
        update(clientId, (record) => ({
          ...record,
          secretHash,
          previousSecretHash: Option.some(record.secretHash),
          previousExpiresAt: Option.some(previousExpiresAt),
        })),
      deleteByOwner: (ownerId) =>
        Ref.update(state, (records) =>
          HashMap.filter(records, (record) => record.ownerId !== ownerId),
        ),
    });
  }),
);

// ---- layerSql ---------------------------------------------------------------

const makeRow = (wire: SqlModels.DialectWire) =>
  Schema.Struct({
    clientId: Schema.String,
    ownerId: Schema.String,
    name: Schema.String,
    scopes: Schema.fromJsonString(Schema.Array(Schema.String)),
    secretHash: Schema.String,
    previousSecretHash: Schema.NullOr(Schema.String),
    previousExpiresAt: wire.nullableDateTime,
    createdAt: wire.dateTime,
    revokedAt: wire.nullableDateTime,
  });

export const layerSql = Layer.effect(
  ApiKeyClientRecords,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const unavailable = StoreFailure.labelled("ApiKeyClientRecords");
    const wire = SqlModels.dialectFields(yield* SqlModels.resolveDialect(sql));
    const Row = makeRow(wire);

    const toRecord = (row: typeof Row.Type): ApiKeyClientRecord => ({
      clientId: row.clientId,
      ownerId: Users.UserId(row.ownerId),
      name: row.name,
      scopes: row.scopes,
      secretHash: row.secretHash,
      previousSecretHash: Option.fromNullishOr(row.previousSecretHash),
      previousExpiresAt: Option.fromNullishOr(row.previousExpiresAt),
      createdAt: row.createdAt,
      revokedAt: Option.fromNullishOr(row.revokedAt),
    });

    const insertQuery = SqlSchema.void({
      Request: Row,
      execute: (r) => sql`
        INSERT INTO apikey_client
          ("clientId", "ownerId", name, scopes, "secretHash", "previousSecretHash", "previousExpiresAt", "createdAt", "revokedAt")
        VALUES
          (${r.clientId}, ${r.ownerId}, ${r.name}, ${r.scopes}, ${r.secretHash}, ${r.previousSecretHash}, ${r.previousExpiresAt}, ${r.createdAt}, ${r.revokedAt})
      `,
    });

    const findByIdQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: Row,
      execute: (clientId) => sql`SELECT * FROM apikey_client WHERE "clientId" = ${clientId}`,
    });

    const listByOwnerQuery = SqlSchema.findAll({
      Request: Schema.String,
      Result: Row,
      execute: (ownerId) => sql`
        SELECT * FROM apikey_client WHERE "ownerId" = ${ownerId}
        ORDER BY "createdAt" DESC, "clientId" DESC
      `,
    });

    // `revokedAt IS NULL` keeps the first revocation time; the returned row says this call revoked it.
    const revokeQuery = SqlSchema.findAll({
      Request: Schema.Struct({ clientId: Schema.String, at: wire.dateTime }),
      Result: Schema.Struct({ clientId: Schema.String }),
      execute: (r) => sql`
        UPDATE apikey_client SET "revokedAt" = ${r.at}
        WHERE "clientId" = ${r.clientId} AND "revokedAt" IS NULL
        RETURNING "clientId"
      `,
    });

    // One statement, so the swap (current -> previous, new -> current) is atomic:
    // the right-hand `"secretHash"` in SET is the value before this UPDATE.
    const rotateQuery = SqlSchema.void({
      Request: Schema.Struct({
        clientId: Schema.String,
        secretHash: Schema.String,
        previousExpiresAt: wire.dateTime,
      }),
      execute: (r) => sql`
        UPDATE apikey_client
        SET "previousSecretHash" = "secretHash",
            "previousExpiresAt" = ${r.previousExpiresAt},
            "secretHash" = ${r.secretHash}
        WHERE "clientId" = ${r.clientId}
      `,
    });

    const deleteByOwnerQuery = SqlSchema.void({
      Request: Schema.String,
      execute: (ownerId) => sql`DELETE FROM apikey_client WHERE "ownerId" = ${ownerId}`,
    });

    return ApiKeyClientRecords.of({
      insert: (record) =>
        insertQuery({
          clientId: record.clientId,
          ownerId: record.ownerId,
          name: record.name,
          scopes: record.scopes,
          secretHash: record.secretHash,
          previousSecretHash: Option.getOrNull(record.previousSecretHash),
          previousExpiresAt: Option.getOrNull(record.previousExpiresAt),
          createdAt: record.createdAt,
          revokedAt: Option.getOrNull(record.revokedAt),
        }).pipe(
          // A reused id is a bug in the caller, not an outage: a defect, like the memory layer's.
          Effect.catchIf(StoreFailure.isUniqueViolation, (error) => Effect.die(error)),
          unavailable("insert"),
        ),
      findById: (clientId) =>
        findByIdQuery(clientId).pipe(Effect.map(Option.map(toRecord)), unavailable("findById")),
      listByOwner: (ownerId) =>
        listByOwnerQuery(ownerId).pipe(
          Effect.map((rows) => rows.map(toRecord)),
          unavailable("listByOwner"),
        ),
      revoke: (clientId, at) =>
        revokeQuery({ clientId, at }).pipe(
          Effect.map((rows) => rows.length > 0),
          unavailable("revoke"),
        ),
      rotateSecret: (input) => rotateQuery(input).pipe(unavailable("rotateSecret")),
      deleteByOwner: (ownerId) => deleteByOwnerQuery(ownerId).pipe(unavailable("deleteByOwner")),
    });
  }),
);

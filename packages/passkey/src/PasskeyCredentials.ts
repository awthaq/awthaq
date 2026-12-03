// @awthaq/passkey — PasskeyCredentials
//
// spec/behaviors/17-passkey.md, BEH-EA-130/134. This plugin's own
// persistence for the `passkey_credential` table (ticket 06) — a real
// `Model.Class` built directly against `effect/schema`'s `Model`
// and `effect/sql`'s `SqlSchema`, the same primitives
// `@awthaq/sql`'s own `Models.ts` and store adapters are built from, not
// imported from that package: this table belongs to the plugin, not the
// shared persistence stratum.
//
// A credential's own WebAuthn credential id (base64url, globally unique by
// construction — WebAuthn ceremony ids are already random) is this table's
// primary key directly; no separate internal row id exists to keep in sync
// with it.
//
// Two `Layer`s over the same `PasskeyCredentialsShape` — `layerMemory` and
// `layerSql` — the same pattern every other domain concept in this
// codebase (`Users`, `Accounts`, `Sessions`, `Verification`) already
// follows, so this plugin's own `AuthComposition.test.ts`/`Passkey.test.ts`
// can compose entirely in memory the same way `@awthaq/password`'s do.

import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ord from "effect/Order";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import { Users } from "@awthaq/core";
import { Keyset } from "@awthaq/ports";
import { KeysetSql, Models as SqlModels, StoreFailure } from "@awthaq/sql";

type UserId = Users.UserId;

export interface PasskeyCredentialRecord {
  readonly id: string;
  readonly userId: UserId;
  readonly webauthnUserId: string;
  readonly publicKey: Uint8Array;
  readonly counter: number;
  readonly deviceType: "singleDevice" | "multiDevice";
  readonly backedUp: boolean;
  readonly transports: ReadonlyArray<string>;
  readonly aaguid: string;
  readonly name: string;
  readonly createdAt: DateTime.Utc;
  readonly lastUsedAt: DateTime.Utc;
  /** WPS-006: when a signature-counter regression (a possibly cloned authenticator) was last observed on this credential; `None` if never. */
  readonly counterAnomalyAt: Option.Option<DateTime.Utc>;
  readonly counterAnomalyCount: number;
}

export class PasskeyCredentialNotFound extends Data.TaggedError("PasskeyCredentials/NotFound")<{
  readonly message: string;
}> {}

/** WPS-010: a credential id is globally unique (it is the table's primary key) — both layers refuse a second `create` for it identically instead of one overwriting and the other dying. */
export class PasskeyCredentialAlreadyExists extends Data.TaggedError(
  "PasskeyCredentialAlreadyExists",
)<{
  readonly message: string;
}> {}

/** What `recordUsage` decided: the assertion's counter advanced the stored one, or it did not (CB-004). */
export type UsageVerdict = "advanced" | "regressed";

/** BEH-EA-131: a counter advances when it is above the stored one, or when both are 0 (no counter at all). */
const advances = (stored: number, presented: number) =>
  presented > stored || (presented === 0 && stored === 0);

export interface PasskeyCredentialsShape {
  readonly create: (input: {
    readonly id: string;
    readonly userId: UserId;
    readonly webauthnUserId: string;
    readonly publicKey: Uint8Array;
    readonly counter: number;
    readonly deviceType: "singleDevice" | "multiDevice";
    readonly backedUp: boolean;
    readonly transports: ReadonlyArray<string>;
    readonly aaguid: string;
    readonly name: string;
  }) => Effect.Effect<
    PasskeyCredentialRecord,
    PasskeyCredentialAlreadyExists | StoreFailure.StoreUnavailable
  >;
  readonly findById: (
    id: string,
  ) => Effect.Effect<Option.Option<PasskeyCredentialRecord>, StoreFailure.StoreUnavailable>;
  readonly listByUser: (
    userId: UserId,
  ) => Effect.Effect<ReadonlyArray<PasskeyCredentialRecord>, StoreFailure.StoreUnavailable>;
  /**
   * BEH-EA-131/CB-004 (plan 25 F8): the counter verdict, decided at the write. `"advanced"` when
   * `counter` is above the stored one, or both are 0 (an authenticator that never counts): the counter,
   * backup state and last-used time are stored in that same step. `"regressed"` otherwise, and nothing
   * is written, so the stored counter never moves backwards and of any number of concurrent assertions
   * carrying one counter exactly one advances. `NotFound` when the credential is gone.
   */
  readonly recordUsage: (
    id: string,
    counter: number,
    backedUp: boolean,
  ) => Effect.Effect<UsageVerdict, PasskeyCredentialNotFound | StoreFailure.StoreUnavailable>;
  /** Enumeration-safe by construction: fails identically for an unknown id and for one belonging to another user. */
  readonly rename: (
    id: string,
    userId: UserId,
    name: string,
  ) => Effect.Effect<
    PasskeyCredentialRecord,
    PasskeyCredentialNotFound | StoreFailure.StoreUnavailable
  >;
  /** Enumeration-safe by construction: fails identically for an unknown id and for one belonging to another user. */
  readonly delete: (
    id: string,
    userId: UserId,
  ) => Effect.Effect<void, PasskeyCredentialNotFound | StoreFailure.StoreUnavailable>;
  /** WPS-006: records a counter regression on the credential — stamps `counterAnomalyAt` and bumps `counterAnomalyCount`. */
  readonly flagCounterAnomaly: (
    id: string,
  ) => Effect.Effect<void, PasskeyCredentialNotFound | StoreFailure.StoreUnavailable>;
  /** CSG-001/DRS-002 (.issues/high): sweeps every credential owned by `userId` in one bulk statement — the erasure cascade's own `Hooks.BeforeUserDelete` tap needs (`Passkey.ts`'s own `layer`), unlike `delete`'s single-id, enumeration-safe shape. */
  readonly deleteAllByUser: (userId: UserId) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
}

export class PasskeyCredentials extends Context.Service<
  PasskeyCredentials,
  PasskeyCredentialsShape
>()("awthaq/passkey/records/PasskeyCredentials") {}

/**
 * The one order both adapters answer `listByUser` in: oldest first, equal times by credential id. An
 * authenticator's credential id is not canonical text, so equal-time ties follow each backend's own comparison.
 */
export const credentialOrder: Keyset.Order<PasskeyCredentialRecord> = {
  keys: [
    Keyset.key({
      column: "createdAt",
      direction: "asc",
      order: DateTime.Order,
      row: (record: PasskeyCredentialRecord) => record.createdAt,
    }),
    Keyset.key({
      column: "id",
      direction: "asc",
      text: "collation",
      order: Ord.String,
      row: (record: PasskeyCredentialRecord) => record.id,
    }),
  ],
};

// ---- layerMemory ----------------------------------------------------------

type CredentialsState = HashMap.HashMap<string, PasskeyCredentialRecord>;

export const layerMemory: Layer.Layer<PasskeyCredentials> = Layer.effect(
  PasskeyCredentials,
  Effect.gen(function* () {
    const state = yield* Ref.make<CredentialsState>(HashMap.empty());

    const alreadyExists = (): PasskeyCredentialAlreadyExists =>
      new PasskeyCredentialAlreadyExists({ message: "awthaq: passkey credential already exists" });

    const create: PasskeyCredentialsShape["create"] = Effect.fnUntraced(function* (input) {
      const now = yield* DateTime.now;
      const record: PasskeyCredentialRecord = {
        ...input,
        createdAt: now,
        lastUsedAt: now,
        counterAnomalyAt: Option.none(),
        counterAnomalyCount: 0,
      };
      const outcome = yield* Ref.modify(
        state,
        (
          s,
        ): readonly [
          Result.Result<PasskeyCredentialRecord, PasskeyCredentialAlreadyExists>,
          CredentialsState,
        ] =>
          HashMap.has(s, record.id)
            ? ([Result.fail(alreadyExists()), s] as const)
            : ([Result.succeed(record), HashMap.set(s, record.id, record)] as const),
      );
      return yield* Effect.fromResult(outcome);
    });

    const findById: PasskeyCredentialsShape["findById"] = (id) =>
      Ref.get(state).pipe(Effect.map((s) => HashMap.get(s, id)));

    const listByUser: PasskeyCredentialsShape["listByUser"] = (userId) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Keyset.sorted(
            credentialOrder,
            Array.from(HashMap.values(s)).filter((row) => row.userId === userId),
          ),
        ),
      );

    const notFound = (): PasskeyCredentialNotFound =>
      new PasskeyCredentialNotFound({ message: "awthaq: no such passkey credential" });

    const recordUsage: PasskeyCredentialsShape["recordUsage"] = Effect.fnUntraced(
      function* (id, counter, backedUp) {
        const now = yield* DateTime.now;
        // Plan 25 F8: compare and set in one step; a concurrent equal counter sees this one's write.
        const outcome = yield* Ref.modify(
          state,
          (
            s,
          ): readonly [
            Result.Result<UsageVerdict, PasskeyCredentialNotFound>,
            CredentialsState,
          ] => {
            const existing = HashMap.get(s, id);
            if (Option.isNone(existing)) return [Result.fail(notFound()), s];
            if (!advances(existing.value.counter, counter)) {
              return [Result.succeed("regressed"), s];
            }
            const updated: PasskeyCredentialRecord = {
              ...existing.value,
              counter,
              backedUp,
              lastUsedAt: now,
            };
            return [Result.succeed("advanced"), HashMap.set(s, id, updated)];
          },
        );
        return yield* Effect.fromResult(outcome);
      },
    );

    const flagCounterAnomaly: PasskeyCredentialsShape["flagCounterAnomaly"] = (id) =>
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        const outcome = yield* Ref.modify(
          state,
          (s): readonly [Result.Result<void, PasskeyCredentialNotFound>, CredentialsState] => {
            const existing = HashMap.get(s, id);
            if (Option.isNone(existing)) return [Result.fail(notFound()), s] as const;
            const updated: PasskeyCredentialRecord = {
              ...existing.value,
              counterAnomalyAt: Option.some(now),
              counterAnomalyCount: existing.value.counterAnomalyCount + 1,
            };
            return [Result.succeed(undefined), HashMap.set(s, id, updated)] as const;
          },
        );
        return yield* Effect.fromResult(outcome);
      });

    const rename: PasskeyCredentialsShape["rename"] = (id, userId, name) =>
      Ref.modify(
        state,
        (
          s,
        ): readonly [
          Result.Result<PasskeyCredentialRecord, PasskeyCredentialNotFound>,
          CredentialsState,
        ] => {
          const existing = HashMap.get(s, id);
          if (Option.isNone(existing) || existing.value.userId !== userId) {
            return [Result.fail(notFound()), s] as const;
          }
          const updated: PasskeyCredentialRecord = { ...existing.value, name };
          return [Result.succeed(updated), HashMap.set(s, id, updated)] as const;
        },
      ).pipe(Effect.flatMap(Effect.fromResult));

    const del: PasskeyCredentialsShape["delete"] = (id, userId) =>
      Ref.modify(
        state,
        (s): readonly [Result.Result<void, PasskeyCredentialNotFound>, CredentialsState] => {
          const existing = HashMap.get(s, id);
          if (Option.isNone(existing) || existing.value.userId !== userId) {
            return [Result.fail(notFound()), s] as const;
          }
          return [Result.succeed(undefined), HashMap.remove(s, id)] as const;
        },
      ).pipe(Effect.flatMap(Effect.fromResult));

    const deleteAllByUser: PasskeyCredentialsShape["deleteAllByUser"] = (userId) =>
      Ref.update(state, (s) =>
        Array.from(HashMap.entries(s)).reduce(
          (acc, [id, row]) => (row.userId === userId ? HashMap.remove(acc, id) : acc),
          s,
        ),
      );

    return {
      create,
      findById,
      listByUser,
      recordUsage,
      flagCounterAnomaly,
      rename,
      delete: del,
      deleteAllByUser,
    };
  }),
);

// ---- layerSql ---------------------------------------------------------------

const makePasskeyCredentialRow = (wire: SqlModels.DialectWire) =>
  Schema.Struct({
    id: Schema.String,
    userId: Schema.String,
    webauthnUserId: Schema.String,
    publicKey: Schema.String,
    counter: wire.int64,
    deviceType: Schema.Literals(["singleDevice", "multiDevice"]),
    backedUp: wire.boolean,
    transports: Schema.fromJsonString(Schema.Array(Schema.String)),
    aaguid: Schema.String,
    name: Schema.String,
    createdAt: wire.dateTime,
    lastUsedAt: wire.dateTime,
    counterAnomalyAt: Schema.OptionFromNullOr(wire.dateTime),
    counterAnomalyCount: Schema.Int,
  });

type PasskeyCredentialRow = ReturnType<typeof makePasskeyCredentialRow>["Type"];

const bytesToBase64Url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

const base64UrlToBytes = (value: string): Uint8Array => {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.codePointAt(i) ?? 0;
  return bytes;
};

const toRecord = (row: PasskeyCredentialRow): PasskeyCredentialRecord => ({
  id: row.id,
  userId: Users.UserId(row.userId),
  webauthnUserId: row.webauthnUserId,
  publicKey: base64UrlToBytes(row.publicKey),
  counter: row.counter,
  deviceType: row.deviceType,
  backedUp: row.backedUp,
  transports: row.transports,
  aaguid: row.aaguid,
  name: row.name,
  createdAt: row.createdAt,
  lastUsedAt: row.lastUsedAt,
  counterAnomalyAt: row.counterAnomalyAt,
  counterAnomalyCount: row.counterAnomalyCount,
});

export const layerSql: Layer.Layer<PasskeyCredentials, never, SqlClient.SqlClient> = Layer.effect(
  PasskeyCredentials,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const unavailable = (operation: string) =>
      StoreFailure.orStoreUnavailable(`PasskeyCredentials.${operation}`);
    // TS-001: the row codecs follow the ambient client's dialect (Date on pg, ISO string on SQLite).
    const wire = SqlModels.dialectFields(yield* SqlModels.resolveDialect(sql));
    const PasskeyCredentialRow = makePasskeyCredentialRow(wire);

    const insert = SqlSchema.findOneOption({
      Request: Schema.Struct({
        id: Schema.String,
        userId: Schema.String,
        webauthnUserId: Schema.String,
        publicKey: Schema.String,
        counter: wire.int64,
        deviceType: Schema.Literals(["singleDevice", "multiDevice"]),
        backedUp: wire.boolean,
        transports: Schema.fromJsonString(Schema.Array(Schema.String)),
        aaguid: Schema.String,
        name: Schema.String,
        createdAt: wire.dateTime,
        lastUsedAt: wire.dateTime,
      }),
      Result: PasskeyCredentialRow,
      execute: (r) => sql`
        INSERT INTO passkey_credential
          (id, "userId", "webauthnUserId", "publicKey", counter, "deviceType", "backedUp", transports, aaguid, name, "createdAt", "lastUsedAt")
        VALUES
          (${r.id}, ${r.userId}, ${r.webauthnUserId}, ${r.publicKey}, ${r.counter}, ${r.deviceType}, ${r.backedUp}, ${r.transports}, ${r.aaguid}, ${r.name}, ${r.createdAt}, ${r.lastUsedAt})
        ON CONFLICT(id) DO NOTHING
        RETURNING *
      `,
    });

    const findByIdQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: PasskeyCredentialRow,
      execute: (id) => sql`SELECT * FROM passkey_credential WHERE id = ${id}`,
    });

    const listByUserQuery = SqlSchema.findAll({
      Request: Schema.String,
      Result: PasskeyCredentialRow,
      execute: (userId) => sql`
        SELECT * FROM passkey_credential WHERE "userId" = ${userId}
        ORDER BY ${KeysetSql.orderBy(credentialOrder)(sql)}
      `,
    });

    /**
     * Plan 25 F8: the verdict is the statement's own condition, so two concurrent assertions with one
     * counter cannot both advance it. `counter = 0 AND counter = $n` is `$n = 0` with the parameter
     * compared against the column (on Postgres a bare `$n = 0` would type it int4 and refuse a uint32).
     */
    const advanceQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({
        id: Schema.String,
        counter: wire.int64,
        backedUp: wire.boolean,
        lastUsedAt: wire.dateTime,
      }),
      Result: Schema.Struct({ id: Schema.String }),
      execute: (r) => sql`
        UPDATE passkey_credential
        SET counter = ${r.counter}, "backedUp" = ${r.backedUp}, "lastUsedAt" = ${r.lastUsedAt}
        WHERE id = ${r.id} AND (counter < ${r.counter} OR (counter = 0 AND counter = ${r.counter}))
        RETURNING id
      `,
    });

    const existsQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: Schema.Struct({ id: Schema.String }),
      execute: (id) => sql`SELECT id FROM passkey_credential WHERE id = ${id}`,
    });

    const flagCounterAnomalyQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ id: Schema.String, at: wire.dateTime }),
      Result: PasskeyCredentialRow,
      execute: (r) => sql`
        UPDATE passkey_credential
        SET "counterAnomalyAt" = ${r.at}, "counterAnomalyCount" = "counterAnomalyCount" + 1
        WHERE id = ${r.id}
        RETURNING *
      `,
    });

    const renameQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ id: Schema.String, userId: Schema.String, name: Schema.String }),
      Result: PasskeyCredentialRow,
      execute: (r) => sql`
        UPDATE passkey_credential SET name = ${r.name}
        WHERE id = ${r.id} AND "userId" = ${r.userId}
        RETURNING *
      `,
    });

    const deleteQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ id: Schema.String, userId: Schema.String }),
      Result: PasskeyCredentialRow,
      execute: (r) => sql`
        DELETE FROM passkey_credential WHERE id = ${r.id} AND "userId" = ${r.userId}
        RETURNING *
      `,
    });

    const notFound = (): PasskeyCredentialNotFound =>
      new PasskeyCredentialNotFound({ message: "awthaq: no such passkey credential" });

    const create: PasskeyCredentialsShape["create"] = Effect.fnUntraced(function* (input) {
      const now = yield* DateTime.now;
      const inserted = yield* insert({
        id: input.id,
        userId: input.userId,
        webauthnUserId: input.webauthnUserId,
        publicKey: bytesToBase64Url(input.publicKey),
        counter: input.counter,
        deviceType: input.deviceType,
        backedUp: input.backedUp,
        transports: [...input.transports],
        aaguid: input.aaguid,
        name: input.name,
        createdAt: now,
        lastUsedAt: now,
      }).pipe(unavailable("name"));
      if (Option.isNone(inserted)) {
        return yield* Effect.fail(
          new PasskeyCredentialAlreadyExists({
            message: "awthaq: passkey credential already exists",
          }),
        );
      }
      return toRecord(inserted.value);
    });

    const findById: PasskeyCredentialsShape["findById"] = (id) =>
      findByIdQuery(id).pipe(Effect.map(Option.map(toRecord)), unavailable("findById"));

    const listByUser: PasskeyCredentialsShape["listByUser"] = (userId) =>
      listByUserQuery(userId).pipe(
        Effect.map((rows) => rows.map(toRecord)),
        unavailable("listByUser"),
      );

    const recordUsage: PasskeyCredentialsShape["recordUsage"] = Effect.fnUntraced(
      function* (id, counter, backedUp) {
        const now = yield* DateTime.now;
        const advanced = yield* advanceQuery({ id, counter, backedUp, lastUsedAt: now }).pipe(
          unavailable("recordUsage"),
        );
        if (Option.isSome(advanced)) return "advanced";
        // No row moved: the counter did not advance, or the credential is gone.
        const present = yield* existsQuery(id).pipe(unavailable("recordUsage"));
        if (Option.isNone(present)) return yield* Effect.fail(notFound());
        return "regressed";
      },
    );

    const flagCounterAnomaly: PasskeyCredentialsShape["flagCounterAnomaly"] = (id) =>
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        const updated = yield* flagCounterAnomalyQuery({ id, at: now }).pipe(
          unavailable("flagCounterAnomaly"),
        );
        if (Option.isNone(updated)) return yield* Effect.fail(notFound());
      });

    const rename: PasskeyCredentialsShape["rename"] = (id, userId, name) =>
      renameQuery({ id, userId, name }).pipe(
        unavailable("rename"),
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(notFound()),
            onSome: (row) => Effect.succeed(toRecord(row)),
          }),
        ),
      );

    const del: PasskeyCredentialsShape["delete"] = (id, userId) =>
      deleteQuery({ id, userId }).pipe(
        unavailable("rename"),
        Effect.flatMap(
          Option.match({ onNone: () => Effect.fail(notFound()), onSome: () => Effect.void }),
        ),
      );

    const deleteAllByUser: PasskeyCredentialsShape["deleteAllByUser"] = (userId) =>
      sql`DELETE FROM passkey_credential WHERE "userId" = ${userId}`.pipe(
        unavailable("deleteAllByUser"),
        Effect.asVoid,
      );

    return {
      create,
      findById,
      listByUser,
      recordUsage,
      flagCounterAnomaly,
      rename,
      delete: del,
      deleteAllByUser,
    };
  }),
);

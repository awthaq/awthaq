// @awthaq/organization — OrgRoleRecords
//
// spec.md's "Dynamic access control": persistence for the
// `organization_role` table (opt-in via `OrganizationConfig.dynamicAccessControl.enabled`),
// mirroring `MembershipRecords.ts`'s own shape. `permission` is a
// `PermissionEngine.Statements` value, JSON-serialized `TEXT` under
// `layerSql` — the same resource→actions map shape as the plugin's static
// default statements, so `Organization.ts` can merge a dynamic role's
// permission directly into `PermissionEngine.statementsByRoleFrom`'s
// `dynamicStatements` argument with no reshaping.

import { Keyset } from "@awthaq/ports";
import { KeysetSql, Models as SqlModels, SqlStore, StoreFailure } from "@awthaq/sql";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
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
import type * as PermissionEngine from "./PermissionEngine.ts";

export interface OrgRoleRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly role: string;
  readonly permission: PermissionEngine.Statements;
  readonly createdAt: DateTime.Utc;
  readonly updatedAt: DateTime.Utc;
}

/** The one order a role listing answers in on both adapters: `(createdAt, id)` ascending, `id` by code unit. */
export const orgRoleOrder: Keyset.Order<OrgRoleRecord> = {
  keys: [
    Keyset.key({
      column: "createdAt",
      direction: "asc",
      order: DateTime.Order,
      row: (record) => record.createdAt,
    }),
    Keyset.key({
      column: "id",
      direction: "asc",
      text: "canonical",
      order: Ord.String,
      row: (record) => record.id,
    }),
  ],
};

export class OrgRoleRecordNameTaken extends Data.TaggedError("OrgRoleRecordNameTaken")<{
  readonly organizationId: string;
  readonly role: string;
}> {}

export class OrgRoleRecordNotFound extends Data.TaggedError("OrgRoleRecordNotFound")<{
  readonly id: string;
}> {}

/** `create`'s `within`: the organization already has that many custom roles (`maximumRolesPerOrganization`). */
export class OrgRoleRecordLimitReached extends Data.TaggedError("OrgRoleRecords/LimitReached")<{
  readonly organizationId: string;
  readonly limit: number;
}> {}

export interface OrgRoleRecordsShape {
  /**
   * Atomic (plan 25): with `within`, refuses with `OrgRoleRecordLimitReached` when the organization already has
   * that many roles; the count and the insert are one step (SQL: under the organization's role lock).
   */
  readonly create: (
    input: {
      readonly organizationId: string;
      readonly role: string;
      readonly permission: PermissionEngine.Statements;
    },
    options?: { readonly within?: number | undefined },
  ) => Effect.Effect<
    OrgRoleRecord,
    OrgRoleRecordNameTaken | OrgRoleRecordLimitReached | StoreFailure.StoreUnavailable
  >;
  /** RRC-003 (BEH-EA-162): a decision read — always the primary, never `ReadRouting`-eligible, so a removal is visible on the very next decision. */
  readonly findById: (
    organizationId: string,
    id: string,
  ) => Effect.Effect<Option.Option<OrgRoleRecord>, StoreFailure.StoreUnavailable>;
  /** RRC-003 (BEH-EA-162): a decision read — always the primary, never `ReadRouting`-eligible, so a removal is visible on the very next decision. */
  readonly listByOrganization: (
    organizationId: string,
  ) => Effect.Effect<ReadonlyArray<OrgRoleRecord>, StoreFailure.StoreUnavailable>;
  readonly countByOrganization: (
    organizationId: string,
  ) => Effect.Effect<number, StoreFailure.StoreUnavailable>;
  readonly update: (
    organizationId: string,
    id: string,
    permission: PermissionEngine.Statements,
  ) => Effect.Effect<OrgRoleRecord, OrgRoleRecordNotFound | StoreFailure.StoreUnavailable>;
  readonly remove: (
    organizationId: string,
    id: string,
  ) => Effect.Effect<void, OrgRoleRecordNotFound | StoreFailure.StoreUnavailable>;
  readonly removeAllForOrganization: (
    organizationId: string,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
}

export class OrgRoleRecords extends Context.Service<OrgRoleRecords, OrgRoleRecordsShape>()(
  "awthaq/organization/records/OrgRoleRecords",
) {}

const notFound = (id: string): OrgRoleRecordNotFound => new OrgRoleRecordNotFound({ id });
const nameTaken = (organizationId: string, role: string): OrgRoleRecordNameTaken =>
  new OrgRoleRecordNameTaken({ organizationId, role });

// ---- layerMemory ------------------------------------------------------------

type State = HashMap.HashMap<string, OrgRoleRecord>;

export const layerMemory = Layer.effect(
  OrgRoleRecords,
  Effect.gen(function* () {
    const state = yield* Ref.make<State>(HashMap.empty());
    const random = yield* SecureRandom.SecureRandom;

    const nameCollision = (s: State, organizationId: string, role: string): boolean =>
      Array.from(HashMap.values(s)).some(
        (row) => row.organizationId === organizationId && row.role === role,
      );

    const create: OrgRoleRecordsShape["create"] = Effect.fnUntraced(function* (input, options) {
      const within = options?.within;
      const id = yield* random.uuidV7();
      const now = yield* DateTime.now;
      const outcome = yield* Ref.modify(
        state,
        (
          s,
        ): readonly [
          Result.Result<OrgRoleRecord, OrgRoleRecordNameTaken | OrgRoleRecordLimitReached>,
          State,
        ] => {
          if (nameCollision(s, input.organizationId, input.role)) {
            return [Result.fail(nameTaken(input.organizationId, input.role)), s];
          }
          if (
            within !== undefined &&
            Array.from(HashMap.values(s)).filter(
              (row) => row.organizationId === input.organizationId,
            ).length >= within
          ) {
            return [
              Result.fail(
                new OrgRoleRecordLimitReached({
                  organizationId: input.organizationId,
                  limit: within,
                }),
              ),
              s,
            ];
          }
          const record: OrgRoleRecord = {
            id,
            organizationId: input.organizationId,
            role: input.role,
            permission: input.permission,
            createdAt: now,
            updatedAt: now,
          };
          return [Result.succeed(record), HashMap.set(s, id, record)];
        },
      );
      return yield* Effect.fromResult(outcome);
    });

    const findById: OrgRoleRecordsShape["findById"] = (organizationId, id) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          HashMap.get(s, id).pipe(Option.filter((row) => row.organizationId === organizationId)),
        ),
      );

    const listByOrganization: OrgRoleRecordsShape["listByOrganization"] = (organizationId) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Array.from(HashMap.values(s)).filter((row) => row.organizationId === organizationId),
        ),
        Effect.map((rows) => Keyset.sorted(orgRoleOrder, rows)),
      );

    const countByOrganization: OrgRoleRecordsShape["countByOrganization"] = (organizationId) =>
      listByOrganization(organizationId).pipe(Effect.map((rows) => rows.length));

    const update: OrgRoleRecordsShape["update"] = (organizationId, id, permission) =>
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        return yield* Ref.modify(
          state,
          (s): readonly [Result.Result<OrgRoleRecord, OrgRoleRecordNotFound>, State] => {
            const existing = HashMap.get(s, id);
            if (Option.isNone(existing) || existing.value.organizationId !== organizationId) {
              return [Result.fail(notFound(id)), s] as const;
            }
            const updated: OrgRoleRecord = { ...existing.value, permission, updatedAt: now };
            return [Result.succeed(updated), HashMap.set(s, id, updated)] as const;
          },
        ).pipe(Effect.flatMap(Effect.fromResult));
      });

    const remove: OrgRoleRecordsShape["remove"] = (organizationId, id) =>
      Ref.modify(state, (s): readonly [Result.Result<void, OrgRoleRecordNotFound>, State] => {
        const existing = HashMap.get(s, id);
        if (Option.isNone(existing) || existing.value.organizationId !== organizationId) {
          return [Result.fail(notFound(id)), s] as const;
        }
        return [Result.succeed(undefined), HashMap.remove(s, id)] as const;
      }).pipe(Effect.flatMap(Effect.fromResult));

    const removeAllForOrganization: OrgRoleRecordsShape["removeAllForOrganization"] = (
      organizationId,
    ) =>
      Ref.update(state, (s) =>
        Array.from(HashMap.entries(s)).reduce(
          (acc, [key, row]) =>
            row.organizationId === organizationId ? HashMap.remove(acc, key) : acc,
          s,
        ),
      );

    return {
      create,
      findById,
      listByOrganization,
      countByOrganization,
      update,
      remove,
      removeAllForOrganization,
    };
  }),
);

// ---- layerSql -----------------------------------------------------------------

const makeOrgRoleRow = (wire: SqlModels.DialectWire) =>
  Schema.Struct({
    id: Schema.String,
    organizationId: Schema.String,
    role: Schema.String,
    permission: Schema.String,
    createdAt: wire.dateTime,
    updatedAt: wire.dateTime,
  });

type OrgRoleRow = ReturnType<typeof makeOrgRoleRow>["Type"];

const parsePermission = (json: string): PermissionEngine.Statements => JSON.parse(json);

const toRecord = (row: OrgRoleRow): OrgRoleRecord => ({
  id: row.id,
  organizationId: row.organizationId,
  role: row.role,
  permission: parsePermission(row.permission),
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

export const layerSql = Layer.effect(
  OrgRoleRecords,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const unavailable = StoreFailure.labelled("OrgRoleRecords");
    // TS-001: the row codecs follow the ambient client's dialect (Date on pg, ISO string on SQLite).
    const wire = SqlModels.dialectFields(yield* SqlModels.resolveDialect(sql));
    const OrgRoleRow = makeOrgRoleRow(wire);
    const random = yield* SecureRandom.SecureRandom;

    const insert = SqlSchema.findOne({
      Request: Schema.Struct({
        id: Schema.String,
        organizationId: Schema.String,
        role: Schema.String,
        permission: Schema.String,
        createdAt: wire.dateTime,
        updatedAt: wire.dateTime,
      }),
      Result: OrgRoleRow,
      execute: (r) => sql`
          INSERT INTO organization_role (id, "organizationId", role, permission, "createdAt", "updatedAt")
          VALUES (${r.id}, ${r.organizationId}, ${r.role}, ${r.permission}, ${r.createdAt}, ${r.updatedAt})
          RETURNING *
        `,
    });

    const findByIdQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ organizationId: Schema.String, id: Schema.String }),
      Result: OrgRoleRow,
      execute: (r) =>
        sql`SELECT * FROM organization_role WHERE id = ${r.id} AND "organizationId" = ${r.organizationId}`,
    });

    const listByOrganizationQuery = SqlSchema.findAll({
      Request: Schema.String,
      Result: OrgRoleRow,
      execute: (organizationId) =>
        sql`SELECT * FROM organization_role WHERE "organizationId" = ${organizationId}
              ORDER BY ${KeysetSql.orderBy(orgRoleOrder)(sql)}`,
    });

    // MTI-005: a COUNT(*), never a full-row materialization.
    const countByOrganizationQuery = SqlSchema.findOne({
      Request: Schema.String,
      Result: Schema.Struct({ count: Schema.Number }),
      execute: (organizationId) =>
        sql`SELECT CAST(COUNT(*) AS INTEGER) AS count FROM organization_role WHERE "organizationId" = ${organizationId}`,
    });

    const updateQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({
        organizationId: Schema.String,
        id: Schema.String,
        permission: Schema.String,
        updatedAt: wire.dateTime,
      }),
      Result: OrgRoleRow,
      execute: (r) => sql`
          UPDATE organization_role SET permission = ${r.permission}, "updatedAt" = ${r.updatedAt}
          WHERE id = ${r.id} AND "organizationId" = ${r.organizationId}
          RETURNING *
        `,
    });

    const removeQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ organizationId: Schema.String, id: Schema.String }),
      Result: OrgRoleRow,
      execute: (r) =>
        sql`DELETE FROM organization_role WHERE id = ${r.id} AND "organizationId" = ${r.organizationId} RETURNING *`,
    });

    const create: OrgRoleRecordsShape["create"] = Effect.fnUntraced(function* (input, options) {
      const within = options?.within;
      const id = yield* random.uuidV7();
      const now = yield* DateTime.now;
      const write = insert({
        id,
        organizationId: input.organizationId,
        role: input.role,
        permission: JSON.stringify(input.permission),
        createdAt: now,
        updatedAt: now,
      });
      // Plan 25: the organization's role count under its lock, in the transaction that inserts.
      const guarded =
        within === undefined
          ? write
          : SqlStore.atomically(
              sql,
              `organization_role:org:${input.organizationId}`,
            )(
              Effect.gen(function* () {
                if ((yield* countByOrganizationQuery(input.organizationId)).count >= within) {
                  return yield* Effect.fail(
                    new OrgRoleRecordLimitReached({
                      organizationId: input.organizationId,
                      limit: within,
                    }),
                  );
                }
                return yield* write;
              }),
            );
      const row = yield* guarded.pipe(
        StoreFailure.orConflict("OrgRoleRecords.create", () =>
          nameTaken(input.organizationId, input.role),
        ),
      );
      return toRecord(row);
    });

    const findById: OrgRoleRecordsShape["findById"] = (organizationId, id) =>
      findByIdQuery({ organizationId, id }).pipe(
        Effect.map(Option.map(toRecord)),
        unavailable("findById"),
      );

    const listByOrganization: OrgRoleRecordsShape["listByOrganization"] = (organizationId) =>
      listByOrganizationQuery(organizationId).pipe(
        Effect.map((rows) => rows.map(toRecord)),
        unavailable("listByOrganization"),
      );

    const countByOrganization: OrgRoleRecordsShape["countByOrganization"] = (organizationId) =>
      countByOrganizationQuery(organizationId).pipe(
        Effect.map((row) => row.count),
        unavailable("countByOrganization"),
      );

    const update: OrgRoleRecordsShape["update"] = Effect.fnUntraced(
      function* (organizationId, id, permission) {
        const now = yield* DateTime.now;
        const row = yield* updateQuery({
          organizationId,
          id,
          permission: JSON.stringify(permission),
          updatedAt: now,
        }).pipe(unavailable("update"));
        if (Option.isNone(row)) return yield* Effect.fail(notFound(id));
        return toRecord(row.value);
      },
    );

    const remove: OrgRoleRecordsShape["remove"] = Effect.fnUntraced(function* (organizationId, id) {
      const row = yield* removeQuery({ organizationId, id }).pipe(unavailable("remove"));
      if (Option.isNone(row)) return yield* Effect.fail(notFound(id));
    });

    const removeAllForOrganization: OrgRoleRecordsShape["removeAllForOrganization"] = (
      organizationId,
    ) =>
      sql`DELETE FROM organization_role WHERE "organizationId" = ${organizationId}`.pipe(
        unavailable("removeAllForOrganization"),
        Effect.asVoid,
      );

    return {
      create,
      findById,
      listByOrganization,
      countByOrganization,
      update,
      remove,
      removeAllForOrganization,
    };
  }),
);

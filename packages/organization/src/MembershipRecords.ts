// @awthaq/organization — MembershipRecords
//
// spec.md's "Membership": persistence for the `organization_membership`
// table, mirroring `OrganizationRecords.ts`'s own shape. `role` is stored as
// an array (multi-role, spec.md's richer-than-a-single-value decision) — a
// JSON-serialized `TEXT` column under `layerSql`, a plain array in memory.

import { Defects, Users } from "@awthaq/core";
import { Keyset } from "@awthaq/ports";
import { Models as SqlModels, SqlStore, StoreFailure, TenantScoped } from "@awthaq/sql";
import * as Brand from "effect/Brand";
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

interface MembershipFields {
  readonly id: string;
  readonly userId: Users.UserId;
  readonly organizationId: string;
  readonly role: ReadonlyArray<string>;
  readonly createdAt: DateTime.Utc;
}

/**
 * MTI-001: branded, and the constructor below is module-private, so the only
 * way to hold a `MembershipRecord` is to have read it from (or created it in)
 * this records layer. `ActiveContextRecords.setOrganization` takes one as its
 * witness that the caller really is a member — an active-organization write
 * for a non-member is unrepresentable, not merely unchecked.
 */
export type MembershipRecord = Brand.Branded<MembershipFields, "MembershipRecord">;
const brandMembership = Brand.nominal<MembershipRecord>();

export class MembershipRecordNotFound extends Data.TaggedError("MembershipRecordNotFound")<{
  readonly userId: string;
  readonly organizationId: string;
}> {}

/** MTI-003: `(userId, organizationId)` is unique — a second `create` for the same pair is refused, never an overwrite. */
export class MembershipRecordAlreadyExists extends Data.TaggedError(
  "MembershipRecordAlreadyExists",
)<{
  readonly userId: string;
  readonly organizationId: string;
}> {}

/**
 * BEH-EA-285: the write would leave the organization with no member holding `owner` (removing its only owner,
 * or taking `owner` from that owner's roles).
 */
export class MembershipRecordLastOwner extends Data.TaggedError("MembershipRecords/LastOwner")<{
  readonly organizationId: string;
}> {}

/** BEH-EA-287: the organization already has `limit` members (`create`'s `within`). */
export class MembershipRecordLimitReached extends Data.TaggedError(
  "MembershipRecords/LimitReached",
)<{
  readonly organizationId: string;
  readonly limit: number;
}> {}

/** BEH-EA-283: the user already holds the role in `limit` organizations (`create`'s `ownedWithin`). */
export class MembershipRecordOwnedLimitReached extends Data.TaggedError(
  "MembershipRecords/OwnedLimitReached",
)<{
  readonly userId: string;
  readonly limit: number;
}> {}

/**
 * Plan 25 (ADR-EA-041 decision 9): the bounds `create` decides atomically, with the insert. A system module
 * keeps its earlier check only to order errors (before the veto); these are the authority.
 */
export interface CreateMembershipOptions {
  /** BEH-EA-287: refuse with `MembershipRecordLimitReached` when the organization already has this many members. */
  readonly within?: number | undefined;
  /**
   * BEH-EA-283 (`organizationLimit`): refuse with `MembershipRecordOwnedLimitReached` when the user already holds
   * `role` in `limit` organizations, counted across tenants (hence the witness).
   */
  readonly ownedWithin?:
    | {
        readonly role: string;
        readonly limit: number;
        readonly grant: TenantScoped.CrossTenant;
      }
    | undefined;
}

export interface ListMembersInput {
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
  readonly sortBy?: "createdAt" | undefined;
  readonly sortDirection?: "asc" | "desc" | undefined;
}

export interface MembershipRecordsShape {
  /** Atomic (plan 25): the bounds in `options` are counted and the row inserted as one step on every adapter. */
  readonly create: (
    input: {
      readonly userId: Users.UserId;
      readonly organizationId: string;
      readonly role: ReadonlyArray<string>;
    },
    options?: CreateMembershipOptions,
  ) => Effect.Effect<
    MembershipRecord,
    | MembershipRecordAlreadyExists
    | MembershipRecordLimitReached
    | MembershipRecordOwnedLimitReached
    | StoreFailure.StoreUnavailable
  >;
  /** RRC-003 (BEH-EA-162): a decision read — always the primary, never `ReadRouting`-eligible, so a removal is visible on the very next decision. */
  readonly findByUserAndOrg: (
    userId: Users.UserId,
    organizationId: string,
  ) => Effect.Effect<Option.Option<MembershipRecord>, StoreFailure.StoreUnavailable>;
  /** Ordered by `(createdAt, id)` in `sortDirection` (default ascending), then paged (plan 24 R1/R2). */
  readonly listByOrganization: (
    organizationId: string,
    input?: ListMembersInput,
  ) => Effect.Effect<ReadonlyArray<MembershipRecord>, StoreFailure.StoreUnavailable>;
  readonly listByUser: (
    grant: TenantScoped.CrossTenant,

    userId: Users.UserId,
  ) => Effect.Effect<ReadonlyArray<MembershipRecord>, StoreFailure.StoreUnavailable>;
  readonly countByOrganization: (
    organizationId: string,
  ) => Effect.Effect<number, StoreFailure.StoreUnavailable>;
  readonly countOwners: (
    organizationId: string,
  ) => Effect.Effect<number, StoreFailure.StoreUnavailable>;
  /**
   * Atomic (BEH-EA-285): refuses with `MembershipRecordLastOwner` when `role` drops `owner` from the
   * organization's only owner. The owner count and the write are one step on every adapter (memory: one
   * `Ref.modify`; SQL: one transaction that takes the organization's membership lock on Postgres first).
   */
  readonly updateRole: (
    userId: Users.UserId,
    organizationId: string,
    role: ReadonlyArray<string>,
  ) => Effect.Effect<
    MembershipRecord,
    MembershipRecordNotFound | MembershipRecordLastOwner | StoreFailure.StoreUnavailable
  >;
  /** Atomic (BEH-EA-285): refuses with `MembershipRecordLastOwner` to remove the organization's only owner. */
  readonly remove: (
    userId: Users.UserId,
    organizationId: string,
  ) => Effect.Effect<
    void,
    MembershipRecordNotFound | MembershipRecordLastOwner | StoreFailure.StoreUnavailable
  >;
  /**
   * Deletes every membership row for an organization — used by `Organization.delete`'s cascade. Unguarded by
   * design: the organization itself is going (BEH-EA-285).
   */
  readonly removeAllForOrganization: (
    organizationId: string,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
  /**
   * CSG-001/DRS-002 (.issues/high): deletes every membership row for a user across every organization — the
   * erasure cascade's own `Hooks.BeforeUserDelete` tap needs (`Organization.ts`'s own `layer`). Unguarded by
   * design: erasure completes even for a sole owner, whose organization is left ownerless (BEH-EA-285).
   */
  readonly deleteAllByUser: (
    grant: TenantScoped.CrossTenant,

    userId: Users.UserId,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
}

export class MembershipRecords extends Context.Service<MembershipRecords, MembershipRecordsShape>()(
  "awthaq/organization/records/MembershipRecords",
) {}

const notFound = (userId: Users.UserId, organizationId: string): MembershipRecordNotFound =>
  new MembershipRecordNotFound({ userId, organizationId });

/** The one order a membership listing answers in on every adapter: `(createdAt, id)` ascending, `id` by code unit. */
export const membershipOrder: Keyset.Order<MembershipRecord> = {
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

/** `(createdAt, id)` ascending, flipped for `desc`: the SQL adapter's `ORDER BY` (plan 24 R1/R2). */
const applySort = (
  records: ReadonlyArray<MembershipRecord>,
  input?: ListMembersInput,
): ReadonlyArray<MembershipRecord> => {
  const direction = input?.sortDirection ?? "asc";
  return [...records].sort(
    Keyset.chronological({
      createdAt: (record: MembershipRecord) => record.createdAt,
      id: (record) => record.id,
      direction,
    }),
  );
};

const applyPage = (
  records: ReadonlyArray<MembershipRecord>,
  input?: ListMembersInput,
): ReadonlyArray<MembershipRecord> => {
  const offset = input?.offset ?? 0;
  const limit = input?.limit;
  const sliced = records.slice(offset);
  return limit === undefined ? sliced : sliced.slice(0, limit);
};

// ---- layerMemory ------------------------------------------------------------

type State = HashMap.HashMap<string, MembershipRecord>;

const keyOf = (userId: string, organizationId: string): string => `${organizationId}:${userId}`;

const holdsOwner = (role: ReadonlyArray<string>): boolean => role.includes("owner");

const ownersIn = (s: State, organizationId: string): number =>
  Array.from(HashMap.values(s)).filter(
    (row) => row.organizationId === organizationId && holdsOwner(row.role),
  ).length;

/** BEH-EA-285: the write takes `owner` from the organization's last owner. */
const takesLastOwner = (
  current: ReadonlyArray<string>,
  next: ReadonlyArray<string>,
  owners: number,
): boolean => holdsOwner(current) && !holdsOwner(next) && owners <= 1;

export const layerMemory = Layer.effect(
  MembershipRecords,
  Effect.gen(function* () {
    const state = yield* Ref.make<State>(HashMap.empty());
    const random = yield* SecureRandom.SecureRandom;

    const create: MembershipRecordsShape["create"] = Effect.fnUntraced(function* (input, options) {
      const id = yield* random.uuidV7();
      const now = yield* DateTime.now;
      const record = brandMembership({
        id,
        userId: input.userId,
        organizationId: input.organizationId,
        role: input.role,
        createdAt: now,
      });
      const key = keyOf(input.userId, input.organizationId);
      const within = options?.within;
      const ownedWithin = options?.ownedWithin;
      // Plan 25: the bounds are counted inside the one `Ref.modify` that inserts.
      return yield* Ref.modify(
        state,
        (
          s,
        ): readonly [
          Result.Result<
            MembershipRecord,
            | MembershipRecordAlreadyExists
            | MembershipRecordLimitReached
            | MembershipRecordOwnedLimitReached
          >,
          State,
        ] => {
          if (HashMap.has(s, key)) {
            return [
              Result.fail(
                new MembershipRecordAlreadyExists({
                  userId: input.userId,
                  organizationId: input.organizationId,
                }),
              ),
              s,
            ];
          }
          const rows = Array.from(HashMap.values(s));
          if (
            within !== undefined &&
            rows.filter((row) => row.organizationId === input.organizationId).length >= within
          ) {
            return [
              Result.fail(
                new MembershipRecordLimitReached({
                  organizationId: input.organizationId,
                  limit: within,
                }),
              ),
              s,
            ];
          }
          if (
            ownedWithin !== undefined &&
            rows.filter((row) => row.userId === input.userId && row.role.includes(ownedWithin.role))
              .length >= ownedWithin.limit
          ) {
            return [
              Result.fail(
                new MembershipRecordOwnedLimitReached({
                  userId: input.userId,
                  limit: ownedWithin.limit,
                }),
              ),
              s,
            ];
          }
          return [Result.succeed(record), HashMap.set(s, key, record)];
        },
      ).pipe(Effect.flatMap(Effect.fromResult));
    });

    const findByUserAndOrg: MembershipRecordsShape["findByUserAndOrg"] = (userId, organizationId) =>
      Ref.get(state).pipe(Effect.map((s) => HashMap.get(s, keyOf(userId, organizationId))));

    const listByOrganization: MembershipRecordsShape["listByOrganization"] = (
      organizationId,
      input,
    ) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Array.from(HashMap.values(s)).filter((row) => row.organizationId === organizationId),
        ),
        Effect.map((rows) => applyPage(applySort(rows, input), input)),
      );

    const listByUser: MembershipRecordsShape["listByUser"] = (_grant, userId) =>
      Ref.get(state).pipe(
        Effect.map((s) => Array.from(HashMap.values(s)).filter((row) => row.userId === userId)),
      );

    const countByOrganization: MembershipRecordsShape["countByOrganization"] = (organizationId) =>
      Ref.get(state).pipe(
        Effect.map(
          (s) =>
            Array.from(HashMap.values(s)).filter((row) => row.organizationId === organizationId)
              .length,
        ),
      );

    const countOwners: MembershipRecordsShape["countOwners"] = (organizationId) =>
      Ref.get(state).pipe(Effect.map((s) => ownersIn(s, organizationId)));

    // BEH-EA-285: the owner count and the write are decided inside one `Ref.modify`.
    const updateRole: MembershipRecordsShape["updateRole"] = (userId, organizationId, role) =>
      Ref.modify(
        state,
        (
          s,
        ): readonly [
          Result.Result<MembershipRecord, MembershipRecordNotFound | MembershipRecordLastOwner>,
          State,
        ] => {
          const key = keyOf(userId, organizationId);
          const existing = HashMap.get(s, key);
          if (Option.isNone(existing)) {
            return [Result.fail(notFound(userId, organizationId)), s];
          }
          if (takesLastOwner(existing.value.role, role, ownersIn(s, organizationId))) {
            return [Result.fail(new MembershipRecordLastOwner({ organizationId })), s];
          }
          const updated: MembershipRecord = { ...existing.value, role };
          return [Result.succeed(updated), HashMap.set(s, key, updated)];
        },
      ).pipe(Effect.flatMap(Effect.fromResult));

    const remove: MembershipRecordsShape["remove"] = (userId, organizationId) =>
      Ref.modify(
        state,
        (
          s,
        ): readonly [
          Result.Result<void, MembershipRecordNotFound | MembershipRecordLastOwner>,
          State,
        ] => {
          const key = keyOf(userId, organizationId);
          const existing = HashMap.get(s, key);
          if (Option.isNone(existing)) {
            return [Result.fail(notFound(userId, organizationId)), s];
          }
          if (takesLastOwner(existing.value.role, [], ownersIn(s, organizationId))) {
            return [Result.fail(new MembershipRecordLastOwner({ organizationId })), s];
          }
          return [Result.succeed(undefined), HashMap.remove(s, key)];
        },
      ).pipe(Effect.flatMap(Effect.fromResult));

    const removeAllForOrganization: MembershipRecordsShape["removeAllForOrganization"] = (
      organizationId,
    ) =>
      Ref.update(state, (s) =>
        Array.from(HashMap.entries(s)).reduce(
          (acc, [key, row]) =>
            row.organizationId === organizationId ? HashMap.remove(acc, key) : acc,
          s,
        ),
      );

    const deleteAllByUser: MembershipRecordsShape["deleteAllByUser"] = (_grant, userId) =>
      Ref.update(state, (s) =>
        Array.from(HashMap.entries(s)).reduce(
          (acc, [key, row]) => (row.userId === userId ? HashMap.remove(acc, key) : acc),
          s,
        ),
      );

    return {
      create,
      findByUserAndOrg,
      listByOrganization,
      listByUser,
      countByOrganization,
      countOwners,
      updateRole,
      remove,
      removeAllForOrganization,
      deleteAllByUser,
    };
  }),
);

// ---- layerSql -----------------------------------------------------------------

const makeMembershipRow = (wire: SqlModels.DialectWire) =>
  Schema.Struct({
    id: Schema.String,
    userId: Schema.String,
    organizationId: Schema.String,
    role: Schema.String,
    createdAt: wire.dateTime,
  });

type MembershipRow = ReturnType<typeof makeMembershipRow>["Type"];

const parseRoleArray = (json: string): ReadonlyArray<string> => JSON.parse(json);

const toRecord = (row: MembershipRow): MembershipRecord =>
  brandMembership({
    id: row.id,
    userId: Users.UserId(row.userId),
    organizationId: row.organizationId,
    role: parseRoleArray(row.role),
    createdAt: row.createdAt,
  });

export const layerSql = Layer.effect(
  MembershipRecords,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const unavailable = StoreFailure.labelled("MembershipRecords");
    // TS-001: the row codecs follow the ambient client's dialect (Date on pg, ISO string on SQLite).
    const wire = SqlModels.dialectFields(yield* SqlModels.resolveDialect(sql));
    const MembershipRow = makeMembershipRow(wire);
    const random = yield* SecureRandom.SecureRandom;

    const insert = SqlSchema.findOne({
      Request: Schema.Struct({
        id: Schema.String,
        userId: Schema.String,
        organizationId: Schema.String,
        role: Schema.String,
        createdAt: wire.dateTime,
      }),
      Result: MembershipRow,
      execute: (r) => sql`
          INSERT INTO organization_membership (id, "userId", "organizationId", role, "createdAt")
          VALUES (${r.id}, ${r.userId}, ${r.organizationId}, ${r.role}, ${r.createdAt})
          RETURNING *
        `,
    });

    const findByUserAndOrgQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
      Result: MembershipRow,
      execute: (r) =>
        sql`SELECT * FROM organization_membership WHERE "userId" = ${r.userId} AND "organizationId" = ${r.organizationId}`,
    });

    // Plan 24 R1/R2: ordered and paged in SQL, by `("createdAt", id)` in the requested direction.
    const listByOrganizationQuery = SqlSchema.findAll({
      Request: Schema.Struct({
        organizationId: Schema.String,
        descending: Schema.Boolean,
        limit: Schema.Number,
        offset: Schema.Number,
      }),
      Result: MembershipRow,
      execute: (r) =>
        r.descending
          ? sql`SELECT * FROM organization_membership WHERE "organizationId" = ${r.organizationId}
              ORDER BY "createdAt" DESC, id DESC LIMIT ${r.limit} OFFSET ${r.offset}`
          : sql`SELECT * FROM organization_membership WHERE "organizationId" = ${r.organizationId}
              ORDER BY "createdAt" ASC, id ASC LIMIT ${r.limit} OFFSET ${r.offset}`,
    });

    const listByUserQuery = SqlSchema.findAll({
      Request: Schema.String,
      Result: MembershipRow,
      execute: (userId) => sql`SELECT * FROM organization_membership WHERE "userId" = ${userId}`,
    });

    const updateRoleQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({
        userId: Schema.String,
        organizationId: Schema.String,
        role: Schema.String,
      }),
      Result: MembershipRow,
      execute: (r) => sql`
          UPDATE organization_membership SET role = ${r.role}
          WHERE "userId" = ${r.userId} AND "organizationId" = ${r.organizationId}
          RETURNING *
        `,
    });

    // MTI-005: counts are COUNT(*) — never a full-row materialization. CAST keeps
    // pg from returning a bigint string.
    const CountRow = Schema.Struct({ count: Schema.Number });

    const countByOrganizationQuery = SqlSchema.findOne({
      Request: Schema.String,
      Result: CountRow,
      execute: (organizationId) =>
        sql`SELECT CAST(COUNT(*) AS INTEGER) AS count FROM organization_membership WHERE "organizationId" = ${organizationId}`,
    });

    // `role` is a JSON array in a TEXT column; "contains the element owner" is
    // dialect-specific JSON, so the query is branched like the migrations are.
    const countOwnersQuery = SqlSchema.findOne({
      Request: Schema.String,
      Result: CountRow,
      execute: (organizationId) =>
        sql.onDialectOrElse({
          sqlite: () => sql`
            SELECT CAST(COUNT(*) AS INTEGER) AS count FROM organization_membership
            WHERE "organizationId" = ${organizationId}
              AND EXISTS (SELECT 1 FROM json_each(organization_membership.role) WHERE value = 'owner')`,
          pg: () => sql`
            SELECT CAST(COUNT(*) AS INTEGER) AS count FROM organization_membership
            WHERE "organizationId" = ${organizationId} AND role::jsonb @> '"owner"'::jsonb`,
          orElse: () => Defects.unsupportedDialect("countOwners"),
        }),
    });

    const removeQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
      Result: MembershipRow,
      execute: (r) =>
        sql`DELETE FROM organization_membership WHERE "userId" = ${r.userId} AND "organizationId" = ${r.organizationId} RETURNING *`,
    });

    /**
     * Plan 25 (ADR-EA-041 decision 9): each bound is counted under its scope's lock, in the transaction that
     * inserts (a savepoint inside a caller's): the user's lock first, then the organization's, always in that
     * order. Without a bound the insert is one statement and the unique index decides.
     */
    const create: MembershipRecordsShape["create"] = Effect.fnUntraced(function* (input, options) {
      const id = yield* random.uuidV7();
      const now = yield* DateTime.now;
      const within = options?.within;
      const ownedWithin = options?.ownedWithin;
      const write = insert({
        id,
        userId: input.userId,
        organizationId: input.organizationId,
        role: JSON.stringify(input.role),
        createdAt: now,
      });
      const withinOrganization =
        within === undefined
          ? write
          : SqlStore.atomically(
              sql,
              `organization_membership:org:${input.organizationId}`,
            )(
              Effect.gen(function* () {
                if ((yield* countByOrganizationQuery(input.organizationId)).count >= within) {
                  return yield* Effect.fail(
                    new MembershipRecordLimitReached({
                      organizationId: input.organizationId,
                      limit: within,
                    }),
                  );
                }
                return yield* write;
              }),
            );
      const guarded =
        ownedWithin === undefined
          ? withinOrganization
          : SqlStore.atomically(
              sql,
              `organization_membership:owner:${input.userId}`,
            )(
              Effect.gen(function* () {
                const held = yield* listByUserQuery(input.userId).pipe(
                  TenantScoped.liftOn(sql, ownedWithin.grant),
                );
                const owned = held.filter((row) =>
                  parseRoleArray(row.role).includes(ownedWithin.role),
                ).length;
                if (owned >= ownedWithin.limit) {
                  return yield* Effect.fail(
                    new MembershipRecordOwnedLimitReached({
                      userId: input.userId,
                      limit: ownedWithin.limit,
                    }),
                  );
                }
                return yield* withinOrganization;
              }),
            );
      const row = yield* guarded.pipe(
        StoreFailure.orConflict(
          "MembershipRecords.create",
          () =>
            new MembershipRecordAlreadyExists({
              userId: input.userId,
              organizationId: input.organizationId,
            }),
        ),
      );
      return toRecord(row);
    });

    const findByUserAndOrg: MembershipRecordsShape["findByUserAndOrg"] = (userId, organizationId) =>
      findByUserAndOrgQuery({ userId, organizationId }).pipe(
        Effect.map(Option.map(toRecord)),
        unavailable("findByUserAndOrg"),
      );

    const listByOrganization: MembershipRecordsShape["listByOrganization"] = (
      organizationId,
      input,
    ) =>
      listByOrganizationQuery({
        organizationId,
        descending: input?.sortDirection === "desc",
        // SQLite takes an OFFSET only after a LIMIT, so "no limit" is the largest safe integer on both dialects.
        limit: input?.limit ?? Number.MAX_SAFE_INTEGER,
        offset: input?.offset ?? 0,
      }).pipe(
        Effect.map((rows) => rows.map(toRecord)),
        unavailable("listByOrganization"),
      );

    const listByUser: MembershipRecordsShape["listByUser"] = (grant, userId) =>
      listByUserQuery(userId).pipe(
        Effect.map((rows) => rows.map(toRecord)),
        TenantScoped.liftOn(sql, grant),
        unavailable("listByUser"),
      );

    const countByOrganization: MembershipRecordsShape["countByOrganization"] = (organizationId) =>
      countByOrganizationQuery(organizationId).pipe(
        Effect.map((row) => row.count),
        unavailable("countByOrganization"),
      );

    const countOwners: MembershipRecordsShape["countOwners"] = (organizationId) =>
      countOwnersQuery(organizationId).pipe(
        Effect.map((row) => row.count),
        unavailable("countOwners"),
      );

    /**
     * BEH-EA-285: one transaction that first takes the organization's membership lock, then reads the target,
     * counts the owners and writes. On Postgres the lock is what makes it atomic: under READ COMMITTED two
     * transactions would each count two owners and each remove one. It is transaction-scoped, so inside a caller's
     * transaction (`OrganizationMembers.remove`'s cascade) it is held until that transaction ends when this unit
     * succeeds; a failed unit rolls back its savepoint and releases the lock. SQLite already serializes writers.
     */
    const lockedForOrganization = <A, E, R>(
      organizationId: string,
      effect: Effect.Effect<A, E, R>,
    ) => SqlStore.atomically(sql, `organization_membership:org:${organizationId}`)(effect);

    const updateRole: MembershipRecordsShape["updateRole"] = (userId, organizationId, role) =>
      lockedForOrganization(
        organizationId,
        Effect.gen(function* () {
          const target = yield* findByUserAndOrgQuery({ userId, organizationId });
          if (Option.isNone(target)) return yield* Effect.fail(notFound(userId, organizationId));
          if (
            holdsOwner(toRecord(target.value).role) &&
            !holdsOwner(role) &&
            (yield* countOwnersQuery(organizationId)).count <= 1
          ) {
            return yield* Effect.fail(new MembershipRecordLastOwner({ organizationId }));
          }
          const row = yield* updateRoleQuery({
            userId,
            organizationId,
            role: JSON.stringify(role),
          });
          if (Option.isNone(row)) return yield* Effect.fail(notFound(userId, organizationId));
          return toRecord(row.value);
        }),
      ).pipe(unavailable("updateRole"));

    const remove: MembershipRecordsShape["remove"] = (userId, organizationId) =>
      lockedForOrganization(
        organizationId,
        Effect.gen(function* () {
          const target = yield* findByUserAndOrgQuery({ userId, organizationId });
          if (Option.isNone(target)) return yield* Effect.fail(notFound(userId, organizationId));
          if (
            holdsOwner(toRecord(target.value).role) &&
            (yield* countOwnersQuery(organizationId)).count <= 1
          ) {
            return yield* Effect.fail(new MembershipRecordLastOwner({ organizationId }));
          }
          const row = yield* removeQuery({ userId, organizationId });
          if (Option.isNone(row)) return yield* Effect.fail(notFound(userId, organizationId));
        }),
      ).pipe(unavailable("remove"));

    const removeAllForOrganization: MembershipRecordsShape["removeAllForOrganization"] = (
      organizationId,
    ) =>
      sql`DELETE FROM organization_membership WHERE "organizationId" = ${organizationId}`.pipe(
        unavailable("removeAllForOrganization"),
        Effect.asVoid,
      );

    const deleteAllByUser: MembershipRecordsShape["deleteAllByUser"] = (grant, userId) =>
      sql`DELETE FROM organization_membership WHERE "userId" = ${userId}`.pipe(
        TenantScoped.liftOn(sql, grant),
        unavailable("deleteAllByUser"),
        Effect.asVoid,
      );

    return {
      create,
      findByUserAndOrg,
      listByOrganization,
      listByUser,
      countByOrganization,
      countOwners,
      updateRole,
      remove,
      removeAllForOrganization,
      deleteAllByUser,
    };
  }),
);

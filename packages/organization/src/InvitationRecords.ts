// @awthaq/organization — InvitationRecords
//
// spec.md's "Invitations": persistence for the `organization_invitation`
// table, mirroring `MembershipRecords.ts`'s own shape. `role` is stored as
// an array (same JSON-serialized-`TEXT` convention under `layerSql`);
// `status` is a plain closed string union, never derived at read time — a
// caller (`Organization.ts`) transitions it explicitly via `transition` (a compare-and-set from `pending`).

import { Users } from "@awthaq/core";
import { Keyset } from "@awthaq/ports";
import { KeysetSql, Models as SqlModels, SqlStore, StoreFailure, TenantScoped } from "@awthaq/sql";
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

export type InvitationStatus = "pending" | "accepted" | "rejected" | "canceled" | "expired";

export interface InvitationRecord {
  readonly id: string;
  readonly email: string;
  readonly inviterId: Users.UserId;
  readonly organizationId: string;
  readonly teamId: Option.Option<string>;
  readonly role: ReadonlyArray<string>;
  readonly status: InvitationStatus;
  readonly createdAt: DateTime.Utc;
  readonly expiresAt: DateTime.Utc;
  /**
   * MTI-010: hex SHA-256 of the random capability token mailed to the invitee
   * — the invitation's own `id` (visible in REST paths) is not the secret.
   * `none` only for a row that predates the column; such an invitation can no
   * longer be accepted or rejected (fail closed) and must be re-issued.
   */
  readonly tokenHash: Option.Option<string>;
}

/** The one order every invitation listing answers in on both adapters: `(createdAt, id)` ascending, `id` by code unit. */
export const invitationOrder: Keyset.Order<InvitationRecord> = {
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

export class InvitationRecordNotFound extends Data.TaggedError("InvitationRecordNotFound")<{
  readonly id: string;
}> {}

/** `create`'s `pendingWithin`: the inviter already has that many pending invitations (`invitationLimit`). */
export class InvitationRecordLimitReached extends Data.TaggedError(
  "InvitationRecords/LimitReached",
)<{
  readonly inviterId: string;
  readonly limit: number;
}> {}

export interface InvitationRecordsShape {
  /**
   * Atomic (plan 25, BEH-EA-287): with `pendingWithin`, refuses with `InvitationRecordLimitReached` when the
   * inviter already has `limit` pending invitations, counted across organizations (the witness); the count and the
   * insert are one step (SQL: under the inviter's lock).
   */
  readonly create: (
    input: {
      readonly email: string;
      readonly inviterId: Users.UserId;
      readonly organizationId: string;
      readonly teamId?: string | undefined;
      readonly role: ReadonlyArray<string>;
      readonly expiresAt: DateTime.Utc;
      readonly tokenHash: string;
    },
    options?: {
      readonly pendingWithin?:
        | { readonly limit: number; readonly grant: TenantScoped.CrossTenant }
        | undefined;
    },
  ) => Effect.Effect<
    InvitationRecord,
    InvitationRecordLimitReached | StoreFailure.StoreUnavailable
  >;
  readonly findById: (
    grant: TenantScoped.CrossTenant,

    id: string,
  ) => Effect.Effect<Option.Option<InvitationRecord>, StoreFailure.StoreUnavailable>;
  /** MTI-010: resolves an invitation from the hash of its emailed token (the landing-page lookup). */
  readonly findByTokenHash: (
    grant: TenantScoped.CrossTenant,

    tokenHash: string,
  ) => Effect.Effect<Option.Option<InvitationRecord>, StoreFailure.StoreUnavailable>;
  /** MTI-010: replaces the stored token hash — a resend mints a new token, so the old emailed one stops working. */
  readonly setTokenHash: (
    organizationId: string,
    id: string,
    tokenHash: string,
  ) => Effect.Effect<InvitationRecord, InvitationRecordNotFound | StoreFailure.StoreUnavailable>;
  readonly findPendingByEmailAndOrg: (
    email: string,
    organizationId: string,
  ) => Effect.Effect<Option.Option<InvitationRecord>, StoreFailure.StoreUnavailable>;
  readonly listByOrganization: (
    organizationId: string,
  ) => Effect.Effect<ReadonlyArray<InvitationRecord>, StoreFailure.StoreUnavailable>;
  readonly listByEmail: (
    grant: TenantScoped.CrossTenant,

    email: string,
  ) => Effect.Effect<ReadonlyArray<InvitationRecord>, StoreFailure.StoreUnavailable>;
  /** CSG-005: every invitation the user sent, any status — the data-subject export's "invitations sent". */
  readonly listByInviter: (
    grant: TenantScoped.CrossTenant,

    inviterId: Users.UserId,
  ) => Effect.Effect<ReadonlyArray<InvitationRecord>, StoreFailure.StoreUnavailable>;
  readonly countPendingByInviter: (
    grant: TenantScoped.CrossTenant,

    inviterId: Users.UserId,
  ) => Effect.Effect<number, StoreFailure.StoreUnavailable>;
  /**
   * Atomic (plan 25, BEH-EA-286): a compare-and-set from `pending` to `to`. Answers `true` when this call made the
   * transition, `false` when the invitation is no longer pending (a concurrent accept, reject, cancel or expiry
   * won), and `InvitationRecordNotFound` when there is no such invitation in the organization.
   */
  readonly transition: (
    organizationId: string,
    id: string,
    change: { readonly from: "pending"; readonly to: Exclude<InvitationStatus, "pending"> },
  ) => Effect.Effect<boolean, InvitationRecordNotFound | StoreFailure.StoreUnavailable>;
  /**
   * Retention (plan 10 item 6): deletes every invitation, whatever its status, whose `expiresAt` is
   * before `before` (an expired pending one is dead, a terminal one is history); returns how many.
   * A maintenance sweep over every organization, so it presents a witness.
   */
  readonly purgeExpired: (
    grant: TenantScoped.CrossTenant,
    before: DateTime.Utc,
  ) => Effect.Effect<number, StoreFailure.StoreUnavailable>;
  /** Deletes every invitation row for an organization — used by `Organization.delete`'s cascade. */
  readonly removeAllForOrganization: (
    organizationId: string,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
  /**
   * CSG-001: deletes every invitation that names an erased user — one they sent
   * (`inviterId`) or one addressed to their email (compared case-insensitively;
   * the row holds the invitee's address in plaintext). Idempotent.
   */
  readonly removeAllForUser: (
    grant: TenantScoped.CrossTenant,

    userId: Users.UserId,
    email: string | undefined,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
}

export class InvitationRecords extends Context.Service<InvitationRecords, InvitationRecordsShape>()(
  "awthaq/organization/records/InvitationRecords",
) {}

const notFound = (id: string): InvitationRecordNotFound => new InvitationRecordNotFound({ id });

// ---- layerMemory ------------------------------------------------------------

type State = HashMap.HashMap<string, InvitationRecord>;

export const layerMemory = Layer.effect(
  InvitationRecords,
  Effect.gen(function* () {
    const state = yield* Ref.make<State>(HashMap.empty());
    const random = yield* SecureRandom.SecureRandom;

    const create: InvitationRecordsShape["create"] = Effect.fnUntraced(function* (input, options) {
      const pendingWithin = options?.pendingWithin;
      const id = yield* random.uuidV7();
      const now = yield* DateTime.now;
      const record: InvitationRecord = {
        id,
        email: input.email.toLowerCase(),
        inviterId: input.inviterId,
        organizationId: input.organizationId,
        teamId: Option.fromNullishOr(input.teamId),
        role: input.role,
        status: "pending",
        createdAt: now,
        expiresAt: input.expiresAt,
        tokenHash: Option.some(input.tokenHash),
      };
      // Plan 25: the inviter's pending count and the insert in one `Ref.modify`.
      const stored = yield* Ref.modify(state, (s): readonly [boolean, State] =>
        pendingWithin !== undefined &&
        Array.from(HashMap.values(s)).filter(
          (row) => row.inviterId === input.inviterId && row.status === "pending",
        ).length >= pendingWithin.limit
          ? [false, s]
          : [true, HashMap.set(s, id, record)],
      );
      if (!stored && pendingWithin !== undefined) {
        return yield* Effect.fail(
          new InvitationRecordLimitReached({
            inviterId: input.inviterId,
            limit: pendingWithin.limit,
          }),
        );
      }
      return record;
    });

    const findById: InvitationRecordsShape["findById"] = (_grant, id) =>
      Ref.get(state).pipe(Effect.map((s) => HashMap.get(s, id)));

    const findByTokenHash: InvitationRecordsShape["findByTokenHash"] = (_grant, tokenHash) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Option.fromNullishOr(
            Array.from(HashMap.values(s)).find((row) =>
              Option.exists(row.tokenHash, (hash) => hash === tokenHash),
            ),
          ),
        ),
      );

    const setTokenHash: InvitationRecordsShape["setTokenHash"] = (organizationId, id, tokenHash) =>
      Ref.modify(
        state,
        (s): readonly [Result.Result<InvitationRecord, InvitationRecordNotFound>, State] => {
          const existing = HashMap.get(s, id);
          if (Option.isNone(existing) || existing.value.organizationId !== organizationId)
            return [Result.fail(notFound(id)), s] as const;
          const updated: InvitationRecord = {
            ...existing.value,
            tokenHash: Option.some(tokenHash),
          };
          return [Result.succeed(updated), HashMap.set(s, id, updated)] as const;
        },
      ).pipe(Effect.flatMap(Effect.fromResult));

    const findPendingByEmailAndOrg: InvitationRecordsShape["findPendingByEmailAndOrg"] = (
      email,
      organizationId,
    ) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Option.fromNullishOr(
            Array.from(HashMap.values(s)).find(
              (row) =>
                row.email === email.toLowerCase() &&
                row.organizationId === organizationId &&
                row.status === "pending",
            ),
          ),
        ),
      );

    const listByOrganization: InvitationRecordsShape["listByOrganization"] = (organizationId) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Array.from(HashMap.values(s)).filter((row) => row.organizationId === organizationId),
        ),
        Effect.map((rows) => Keyset.sorted(invitationOrder, rows)),
      );

    const listByEmail: InvitationRecordsShape["listByEmail"] = (_grant, email) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Array.from(HashMap.values(s)).filter((row) => row.email === email.toLowerCase()),
        ),
        Effect.map((rows) => Keyset.sorted(invitationOrder, rows)),
      );

    const listByInviter: InvitationRecordsShape["listByInviter"] = (_grant, inviterId) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Array.from(HashMap.values(s)).filter((row) => row.inviterId === inviterId),
        ),
        Effect.map((rows) => Keyset.sorted(invitationOrder, rows)),
      );

    const countPendingByInviter: InvitationRecordsShape["countPendingByInviter"] = (
      _grant,
      inviterId,
    ) =>
      Ref.get(state).pipe(
        Effect.map(
          (s) =>
            Array.from(HashMap.values(s)).filter(
              (row) => row.inviterId === inviterId && row.status === "pending",
            ).length,
        ),
      );

    const transition: InvitationRecordsShape["transition"] = (organizationId, id, change) =>
      Ref.modify(state, (s): readonly [Result.Result<boolean, InvitationRecordNotFound>, State] => {
        const existing = HashMap.get(s, id);
        if (Option.isNone(existing) || existing.value.organizationId !== organizationId) {
          return [Result.fail(notFound(id)), s];
        }
        if (existing.value.status !== change.from) return [Result.succeed(false), s];
        const updated: InvitationRecord = { ...existing.value, status: change.to };
        return [Result.succeed(true), HashMap.set(s, id, updated)];
      }).pipe(Effect.flatMap(Effect.fromResult));

    const removeAllForOrganization: InvitationRecordsShape["removeAllForOrganization"] = (
      organizationId,
    ) =>
      Ref.update(state, (s) =>
        Array.from(HashMap.entries(s)).reduce(
          (acc, [key, row]) =>
            row.organizationId === organizationId ? HashMap.remove(acc, key) : acc,
          s,
        ),
      );

    const purgeExpired: InvitationRecordsShape["purgeExpired"] = (_grant, before) =>
      Ref.modify(state, (s) => {
        const kept = HashMap.filter(
          s,
          (row) => DateTime.toEpochMillis(row.expiresAt) >= DateTime.toEpochMillis(before),
        );
        return [HashMap.size(s) - HashMap.size(kept), kept] as const;
      });

    const removeAllForUser: InvitationRecordsShape["removeAllForUser"] = (_grant, userId, email) =>
      Ref.update(state, (s) =>
        Array.from(HashMap.entries(s)).reduce(
          (acc, [key, row]) =>
            row.inviterId === userId ||
            (email !== undefined && row.email.toLowerCase() === email.toLowerCase())
              ? HashMap.remove(acc, key)
              : acc,
          s,
        ),
      );

    return {
      create,
      findById,
      findByTokenHash,
      setTokenHash,
      findPendingByEmailAndOrg,
      listByOrganization,
      listByEmail,
      listByInviter,
      countPendingByInviter,
      transition,
      purgeExpired,
      removeAllForOrganization,
      removeAllForUser,
    };
  }),
);

// ---- layerSql -----------------------------------------------------------------

const makeInvitationRow = (wire: SqlModels.DialectWire) =>
  Schema.Struct({
    id: Schema.String,
    email: Schema.String,
    inviterId: Schema.String,
    organizationId: Schema.String,
    teamId: Schema.NullOr(Schema.String),
    role: Schema.String,
    status: Schema.Literals(["pending", "accepted", "rejected", "canceled", "expired"]),
    createdAt: wire.dateTime,
    expiresAt: wire.dateTime,
    tokenHash: Schema.NullOr(Schema.String),
  });

type InvitationRow = ReturnType<typeof makeInvitationRow>["Type"];

const parseRoleArray = (json: string): ReadonlyArray<string> => JSON.parse(json);

const toRecord = (row: InvitationRow): InvitationRecord => ({
  id: row.id,
  email: row.email,
  inviterId: Users.UserId(row.inviterId),
  organizationId: row.organizationId,
  teamId: Option.fromNullishOr(row.teamId),
  role: parseRoleArray(row.role),
  status: row.status,
  createdAt: row.createdAt,
  expiresAt: row.expiresAt,
  tokenHash: Option.fromNullishOr(row.tokenHash),
});

export const layerSql = Layer.effect(
  InvitationRecords,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const unavailable = StoreFailure.labelled("InvitationRecords");
    // TS-001: the row codecs follow the ambient client's dialect (Date on pg, ISO string on SQLite).
    const wire = SqlModels.dialectFields(yield* SqlModels.resolveDialect(sql));
    const InvitationRow = makeInvitationRow(wire);
    const random = yield* SecureRandom.SecureRandom;

    const insert = SqlSchema.findOne({
      Request: Schema.Struct({
        id: Schema.String,
        email: Schema.String,
        inviterId: Schema.String,
        organizationId: Schema.String,
        teamId: Schema.NullOr(Schema.String),
        role: Schema.String,
        status: Schema.String,
        createdAt: wire.dateTime,
        expiresAt: wire.dateTime,
        tokenHash: Schema.String,
      }),
      Result: InvitationRow,
      execute: (r) => sql`
          INSERT INTO organization_invitation (id, email, "inviterId", "organizationId", "teamId", role, status, "createdAt", "expiresAt", "tokenHash")
          VALUES (${r.id}, ${r.email}, ${r.inviterId}, ${r.organizationId}, ${r.teamId}, ${r.role}, ${r.status}, ${r.createdAt}, ${r.expiresAt}, ${r.tokenHash})
          RETURNING *
        `,
    });

    const findByIdQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: InvitationRow,
      execute: (id) => sql`SELECT * FROM organization_invitation WHERE id = ${id}`,
    });

    const findByTokenHashQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: InvitationRow,
      execute: (tokenHash) =>
        sql`SELECT * FROM organization_invitation WHERE "tokenHash" = ${tokenHash}`,
    });

    const setTokenHashQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({
        organizationId: Schema.String,
        id: Schema.String,
        tokenHash: Schema.String,
      }),
      Result: InvitationRow,
      execute: (r) => sql`
          UPDATE organization_invitation SET "tokenHash" = ${r.tokenHash}
          WHERE id = ${r.id} AND "organizationId" = ${r.organizationId}
          RETURNING *
        `,
    });

    const findPendingByEmailAndOrgQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ email: Schema.String, organizationId: Schema.String }),
      Result: InvitationRow,
      execute: (r) =>
        sql`SELECT * FROM organization_invitation WHERE email = ${r.email} AND "organizationId" = ${r.organizationId} AND status = 'pending'`,
    });

    const listByOrganizationQuery = SqlSchema.findAll({
      Request: Schema.String,
      Result: InvitationRow,
      execute: (organizationId) =>
        sql`SELECT * FROM organization_invitation WHERE "organizationId" = ${organizationId}
              ORDER BY ${KeysetSql.orderBy(invitationOrder)(sql)}`,
    });

    const listByEmailQuery = SqlSchema.findAll({
      Request: Schema.String,
      Result: InvitationRow,
      execute: (email) =>
        sql`SELECT * FROM organization_invitation WHERE email = ${email}
              ORDER BY ${KeysetSql.orderBy(invitationOrder)(sql)}`,
    });

    const listByInviterQuery = SqlSchema.findAll({
      Request: Schema.String,
      Result: InvitationRow,
      execute: (inviterId) =>
        sql`SELECT * FROM organization_invitation WHERE "inviterId" = ${inviterId}
              ORDER BY ${KeysetSql.orderBy(invitationOrder)(sql)}`,
    });

    // MTI-005: a COUNT(*), never a full-row materialization.
    const countPendingByInviterQuery = SqlSchema.findOne({
      Request: Schema.String,
      Result: Schema.Struct({ count: Schema.Number }),
      execute: (inviterId) =>
        sql`SELECT CAST(COUNT(*) AS INTEGER) AS count FROM organization_invitation WHERE "inviterId" = ${inviterId} AND status = 'pending'`,
    });

    const purgeExpiredQuery = SqlSchema.findAll({
      Request: wire.dateTime,
      Result: Schema.Struct({ id: Schema.String }),
      execute: (before) =>
        sql`DELETE FROM organization_invitation WHERE "expiresAt" < ${before} RETURNING id`,
    });

    // Plan 25 (BEH-EA-286): one conditional statement; the row lock makes the compare-and-set race-free.
    const transitionQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({
        organizationId: Schema.String,
        id: Schema.String,
        from: Schema.String,
        to: Schema.String,
      }),
      Result: Schema.Struct({ id: Schema.String }),
      execute: (r) => sql`
          UPDATE organization_invitation SET status = ${r.to}
          WHERE id = ${r.id} AND "organizationId" = ${r.organizationId} AND status = ${r.from}
          RETURNING id
        `,
    });
    const existsQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ organizationId: Schema.String, id: Schema.String }),
      Result: Schema.Struct({ id: Schema.String }),
      execute: (r) =>
        sql`SELECT id FROM organization_invitation WHERE id = ${r.id} AND "organizationId" = ${r.organizationId}`,
    });

    const create: InvitationRecordsShape["create"] = Effect.fnUntraced(function* (input, options) {
      const pendingWithin = options?.pendingWithin;
      const id = yield* random.uuidV7();
      const now = yield* DateTime.now;
      const write = insert({
        id,
        email: input.email.toLowerCase(),
        inviterId: input.inviterId,
        organizationId: input.organizationId,
        teamId: input.teamId ?? null,
        role: JSON.stringify(input.role),
        status: "pending",
        createdAt: now,
        expiresAt: input.expiresAt,
        tokenHash: input.tokenHash,
      });
      // Plan 25: the inviter's pending count under the inviter's lock, in the transaction that inserts.
      const guarded =
        pendingWithin === undefined
          ? write
          : SqlStore.atomically(
              sql,
              `organization_invitation:inviter:${input.inviterId}`,
            )(
              Effect.gen(function* () {
                const pending = yield* countPendingByInviterQuery(input.inviterId).pipe(
                  TenantScoped.liftOn(sql, pendingWithin.grant),
                );
                if (pending.count >= pendingWithin.limit) {
                  return yield* Effect.fail(
                    new InvitationRecordLimitReached({
                      inviterId: input.inviterId,
                      limit: pendingWithin.limit,
                    }),
                  );
                }
                return yield* write;
              }),
            );
      const row = yield* guarded.pipe(unavailable("create"));
      return toRecord(row);
    });

    const findById: InvitationRecordsShape["findById"] = (grant, id) =>
      findByIdQuery(id).pipe(
        Effect.map(Option.map(toRecord)),
        TenantScoped.liftOn(sql, grant),
        unavailable("findById"),
      );

    const findByTokenHash: InvitationRecordsShape["findByTokenHash"] = (grant, tokenHash) =>
      findByTokenHashQuery(tokenHash).pipe(
        Effect.map(Option.map(toRecord)),
        TenantScoped.liftOn(sql, grant),
        unavailable("findByTokenHash"),
      );

    const setTokenHash: InvitationRecordsShape["setTokenHash"] = Effect.fnUntraced(
      function* (organizationId, id, tokenHash) {
        const row = yield* setTokenHashQuery({ organizationId, id, tokenHash }).pipe(
          unavailable("setTokenHash"),
        );
        if (Option.isNone(row)) return yield* Effect.fail(notFound(id));
        return toRecord(row.value);
      },
    );

    const findPendingByEmailAndOrg: InvitationRecordsShape["findPendingByEmailAndOrg"] = (
      email,
      organizationId,
    ) =>
      findPendingByEmailAndOrgQuery({ email: email.toLowerCase(), organizationId }).pipe(
        Effect.map(Option.map(toRecord)),
        unavailable("findPendingByEmailAndOrg"),
      );

    const listByOrganization: InvitationRecordsShape["listByOrganization"] = (organizationId) =>
      listByOrganizationQuery(organizationId).pipe(
        Effect.map((rows) => rows.map(toRecord)),
        unavailable("listByOrganization"),
      );

    const listByEmail: InvitationRecordsShape["listByEmail"] = (grant, email) =>
      listByEmailQuery(email.toLowerCase()).pipe(
        Effect.map((rows) => rows.map(toRecord)),
        TenantScoped.liftOn(sql, grant),
        unavailable("listByEmail"),
      );

    const listByInviter: InvitationRecordsShape["listByInviter"] = (grant, inviterId) =>
      listByInviterQuery(inviterId).pipe(
        Effect.map((rows) => rows.map(toRecord)),
        TenantScoped.liftOn(sql, grant),
        unavailable("listByInviter"),
      );

    const countPendingByInviter: InvitationRecordsShape["countPendingByInviter"] = (
      grant,
      inviterId,
    ) =>
      countPendingByInviterQuery(inviterId).pipe(
        Effect.map((row) => row.count),
        TenantScoped.liftOn(sql, grant),
        unavailable("countPendingByInviter"),
      );

    const transition: InvitationRecordsShape["transition"] = Effect.fnUntraced(
      function* (organizationId, id, change) {
        const moved = yield* transitionQuery({ organizationId, id, ...change }).pipe(
          unavailable("transition"),
        );
        if (Option.isSome(moved)) return true;
        const exists = yield* existsQuery({ organizationId, id }).pipe(unavailable("transition"));
        if (Option.isNone(exists)) return yield* Effect.fail(notFound(id));
        return false;
      },
    );

    const purgeExpired: InvitationRecordsShape["purgeExpired"] = (grant, before) =>
      purgeExpiredQuery(before).pipe(
        Effect.map((rows) => rows.length),
        TenantScoped.liftOn(sql, grant),
        unavailable("purgeExpired"),
      );

    const removeAllForOrganization: InvitationRecordsShape["removeAllForOrganization"] = (
      organizationId,
    ) =>
      sql`DELETE FROM organization_invitation WHERE "organizationId" = ${organizationId}`.pipe(
        unavailable("removeAllForOrganization"),
        Effect.asVoid,
      );

    const removeAllForUser: InvitationRecordsShape["removeAllForUser"] = (grant, userId, email) =>
      (email === undefined
        ? sql`DELETE FROM organization_invitation WHERE "inviterId" = ${userId}`
        : sql`DELETE FROM organization_invitation WHERE "inviterId" = ${userId} OR lower("email") = lower(${email})`
      ).pipe(TenantScoped.liftOn(sql, grant), unavailable("removeAllForUser"), Effect.asVoid);

    return {
      create,
      findById,
      findByTokenHash,
      setTokenHash,
      findPendingByEmailAndOrg,
      listByOrganization,
      listByEmail,
      listByInviter,
      countPendingByInviter,
      transition,
      purgeExpired,
      removeAllForOrganization,
      removeAllForUser,
    };
  }),
);

// @awthaq/organization — OrganizationRecords
//
// spec.md's "Organization entity & CRUD": persistence for the
// `organization` table, built the same way `@awthaq/admin`'s own
// `ImpersonationRecords.ts` builds `admin_impersonation` — directly against
// `effect/sql`'s `SqlSchema`, owned by this plugin rather than the
// shared persistence stratum.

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
import * as Order from "effect/Order";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import type * as SqlError from "effect/sql/SqlError";
import * as SqlSchema from "effect/sql/SqlSchema";

export interface OrganizationRecord {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly logo: Option.Option<string>;
  readonly metadata: Option.Option<string>;
  /**
   * DRS-007: the organization's residency region, drawn from the configured
   * `OrganizationConfig.regions` vocabulary. `None` until set. Application
   * routing (which shard or database serves this tenant) reads it through
   * `homeRegionOf`; nothing here interprets it.
   */
  readonly homeRegion: Option.Option<string>;
  /**
   * EP-003: `Some` while the organization is suspended by a platform
   * administrator (ADR-EA-018). Reversible — a suspended organization keeps
   * every row and is refused access until reinstated.
   */
  readonly suspendedAt: Option.Option<DateTime.Utc>;
  readonly createdAt: DateTime.Utc;
}

/** Where an organization page resumes: the last row's position in `pageOrder`. */
export interface OrganizationCursor {
  readonly createdAt: DateTime.Utc;
  readonly id: string;
}

/** The one order `listPage` answers in on every adapter: `(createdAt, id)` ascending, `id` by code unit. */
export const pageOrder: Keyset.Declaration<OrganizationRecord, OrganizationCursor> = {
  keys: [
    Keyset.key({
      column: "createdAt",
      direction: "asc",
      order: DateTime.Order,
      row: (organization) => organization.createdAt,
      cursor: (cursor) => cursor.createdAt,
    }),
    Keyset.key({
      column: "id",
      direction: "asc",
      text: "canonical",
      order: Order.String,
      row: (organization) => organization.id,
      cursor: (cursor) => cursor.id,
    }),
  ],
  cursorOf: (organization) => ({ createdAt: organization.createdAt, id: organization.id }),
};

export class OrganizationRecordSlugTaken extends Data.TaggedError("OrganizationRecordSlugTaken")<{
  readonly slug: string;
}> {}

export class OrganizationRecordNotFound extends Data.TaggedError("OrganizationRecordNotFound")<{
  readonly id: string;
}> {}

export interface OrganizationRecordsShape {
  readonly create: (input: {
    readonly name: string;
    readonly slug: string;
    readonly logo?: string | undefined;
    readonly metadata?: string | undefined;
    readonly homeRegion?: string | undefined;
  }) => Effect.Effect<
    OrganizationRecord,
    OrganizationRecordSlugTaken | StoreFailure.StoreUnavailable
  >;
  readonly findById: (
    id: string,
  ) => Effect.Effect<Option.Option<OrganizationRecord>, StoreFailure.StoreUnavailable>;
  readonly findBySlug: (
    slug: string,
  ) => Effect.Effect<Option.Option<OrganizationRecord>, StoreFailure.StoreUnavailable>;
  readonly update: (
    id: string,
    input: {
      readonly name?: string | undefined;
      readonly slug?: string | undefined;
      readonly logo?: string | null | undefined;
      readonly metadata?: string | null | undefined;
      readonly homeRegion?: string | null | undefined;
    },
  ) => Effect.Effect<
    OrganizationRecord,
    OrganizationRecordNotFound | OrganizationRecordSlugTaken | StoreFailure.StoreUnavailable
  >;
  /** EP-003: suspends (`Some(at)`) or reinstates (`None`) the organization. Platform state: the caller presents a witness. */
  readonly setSuspended: (
    grant: TenantScoped.CrossTenant,
    id: string,
    at: Option.Option<DateTime.Utc>,
  ) => Effect.Effect<
    OrganizationRecord,
    OrganizationRecordNotFound | StoreFailure.StoreUnavailable
  >;
  /**
   * EP-003: every organization, `(createdAt, id)` ascending — the platform administrator's listing,
   * never a tenant-scoped read. `limit` is normalised and one extra row read by `Keyset.paginate`;
   * `nextCursor` is present only when more follow.
   */
  readonly listPage: (
    grant: TenantScoped.CrossTenant,
    request: Keyset.Request<OrganizationCursor>,
  ) => Effect.Effect<
    Keyset.Page<OrganizationRecord, OrganizationCursor>,
    StoreFailure.StoreUnavailable
  >;
  readonly delete: (
    id: string,
  ) => Effect.Effect<void, OrganizationRecordNotFound | StoreFailure.StoreUnavailable>;
  /** The organizations of a caller's own memberships: ids resolved across organizations, so a witness. */
  readonly listByIds: (
    grant: TenantScoped.CrossTenant,
    ids: ReadonlyArray<string>,
  ) => Effect.Effect<ReadonlyArray<OrganizationRecord>, StoreFailure.StoreUnavailable>;
  /**
   * LIVE-01: runs `effect` in one unit of work (a savepoint inside a caller's) under the SHARED lock of
   * the organization's live gate. Children of one organization hold it together; deletion
   * (`withGateExclusive`) excludes them. It names a lock and reads or writes no row: the liveness
   * re-check belongs to `OrganizationLiveGate`. A lock or transaction failure is a `SqlError`.
   * Memory records have no concurrency, so they run `effect` unchanged.
   */
  readonly withGateShared: (
    organizationId: string,
  ) => <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E | SqlError.SqlError, R>;
  /** LIVE-01: as `withGateShared`, under the EXCLUSIVE lock of the same gate; organization deletion takes it. */
  readonly withGateExclusive: (
    organizationId: string,
  ) => <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E | SqlError.SqlError, R>;
}

export class OrganizationRecords extends Context.Service<
  OrganizationRecords,
  OrganizationRecordsShape
>()("awthaq/organization/records/OrganizationRecords") {}

/** LIVE-01: the one lock every write under an organization takes shared and its deletion takes exclusive. */
const liveGateKey = (organizationId: string): string => `organization_live:org:${organizationId}`;

const notFound = (id: string): OrganizationRecordNotFound => new OrganizationRecordNotFound({ id });
const slugTaken = (slug: string): OrganizationRecordSlugTaken =>
  new OrganizationRecordSlugTaken({ slug });

// ---- layerMemory ------------------------------------------------------------

type State = HashMap.HashMap<string, OrganizationRecord>;

export const layerMemory = Layer.effect(
  OrganizationRecords,
  Effect.gen(function* () {
    const state = yield* Ref.make<State>(HashMap.empty());
    const random = yield* SecureRandom.SecureRandom;

    const findBySlugSync = (records: State, slug: string): Option.Option<OrganizationRecord> =>
      Option.fromNullishOr(Array.from(HashMap.values(records)).find((row) => row.slug === slug));

    const create: OrganizationRecordsShape["create"] = Effect.fnUntraced(function* (input) {
      const id = yield* random.uuidV7();
      const now = yield* DateTime.now;
      const outcome = yield* Ref.modify(
        state,
        (s): readonly [Result.Result<OrganizationRecord, OrganizationRecordSlugTaken>, State] => {
          if (Option.isSome(findBySlugSync(s, input.slug))) {
            return [Result.fail(slugTaken(input.slug)), s] as const;
          }
          const record: OrganizationRecord = {
            id,
            name: input.name,
            slug: input.slug,
            logo: Option.fromNullishOr(input.logo),
            metadata: Option.fromNullishOr(input.metadata),
            homeRegion: Option.fromNullishOr(input.homeRegion),
            suspendedAt: Option.none(),
            createdAt: now,
          };
          return [Result.succeed(record), HashMap.set(s, id, record)] as const;
        },
      );
      return yield* Effect.fromResult(outcome);
    });

    const findById: OrganizationRecordsShape["findById"] = (id) =>
      Ref.get(state).pipe(Effect.map((s) => HashMap.get(s, id)));

    const findBySlug: OrganizationRecordsShape["findBySlug"] = (slug) =>
      Ref.get(state).pipe(Effect.map((s) => findBySlugSync(s, slug)));

    const update: OrganizationRecordsShape["update"] = (id, input) =>
      Ref.modify(
        state,
        (
          s,
        ): readonly [
          Result.Result<
            OrganizationRecord,
            OrganizationRecordNotFound | OrganizationRecordSlugTaken
          >,
          State,
        ] => {
          const existing = HashMap.get(s, id);
          if (Option.isNone(existing)) return [Result.fail(notFound(id)), s] as const;
          if (input.slug !== undefined && input.slug !== existing.value.slug) {
            const collision = findBySlugSync(s, input.slug);
            if (Option.isSome(collision)) {
              return [Result.fail(slugTaken(input.slug)), s] as const;
            }
          }
          const updated: OrganizationRecord = {
            ...existing.value,
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.slug !== undefined ? { slug: input.slug } : {}),
            ...(input.logo !== undefined ? { logo: Option.fromNullishOr(input.logo) } : {}),
            ...(input.metadata !== undefined
              ? { metadata: Option.fromNullishOr(input.metadata) }
              : {}),
            ...(input.homeRegion !== undefined
              ? { homeRegion: Option.fromNullishOr(input.homeRegion) }
              : {}),
          };
          return [Result.succeed(updated), HashMap.set(s, id, updated)] as const;
        },
      ).pipe(Effect.flatMap(Effect.fromResult));

    const setSuspended: OrganizationRecordsShape["setSuspended"] = (_grant, id, at) =>
      Ref.modify(
        state,
        (s): readonly [Result.Result<OrganizationRecord, OrganizationRecordNotFound>, State] => {
          const existing = HashMap.get(s, id);
          if (Option.isNone(existing)) return [Result.fail(notFound(id)), s] as const;
          const updated: OrganizationRecord = { ...existing.value, suspendedAt: at };
          return [Result.succeed(updated), HashMap.set(s, id, updated)] as const;
        },
      ).pipe(Effect.flatMap(Effect.fromResult));

    const listPage: OrganizationRecordsShape["listPage"] = (_grant, request) =>
      Keyset.paginate(pageOrder, request, (fetch) =>
        Effect.map(Ref.get(state), (s) => Keyset.window(pageOrder, HashMap.values(s), fetch)),
      );

    const delete_: OrganizationRecordsShape["delete"] = (id) =>
      Ref.modify(state, (s): readonly [Result.Result<void, OrganizationRecordNotFound>, State] => {
        if (!HashMap.has(s, id)) return [Result.fail(notFound(id)), s] as const;
        return [Result.succeed(undefined), HashMap.remove(s, id)] as const;
      }).pipe(Effect.flatMap(Effect.fromResult));

    const listByIds: OrganizationRecordsShape["listByIds"] = (_grant, ids) =>
      Ref.get(state).pipe(
        Effect.map((s) => {
          const wanted = new Set(ids);
          return Keyset.sorted(
            pageOrder,
            Array.from(HashMap.values(s)).filter((row) => wanted.has(row.id)),
          );
        }),
      );

    return {
      create,
      findById,
      findBySlug,
      update,
      setSuspended,
      listPage,
      delete: delete_,
      listByIds,
      withGateShared: () => (effect) => effect,
      withGateExclusive: () => (effect) => effect,
    };
  }),
);

// ---- layerSql -----------------------------------------------------------------

const makeOrganizationRow = (wire: SqlModels.DialectWire) =>
  Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    slug: Schema.String,
    logo: Schema.NullOr(Schema.String),
    metadata: Schema.NullOr(Schema.String),
    homeRegion: Schema.NullOr(Schema.String),
    suspendedAt: wire.nullableDateTime,
    createdAt: wire.dateTime,
  });

type OrganizationRow = ReturnType<typeof makeOrganizationRow>["Type"];

const toRecord = (row: OrganizationRow): OrganizationRecord => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  logo: Option.fromNullishOr(row.logo),
  metadata: Option.fromNullishOr(row.metadata),
  homeRegion: Option.fromNullishOr(row.homeRegion),
  suspendedAt: Option.fromNullishOr(row.suspendedAt),
  createdAt: row.createdAt,
});

/** The row-value seek and ORDER BY of the page, derived from `pageOrder`. */
const seek = KeysetSql.make(pageOrder);

export const layerSql = Layer.effect(
  OrganizationRecords,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    // TS-001: the row codecs follow the ambient client's dialect (Date on pg, ISO string on SQLite).
    const wire = SqlModels.dialectFields(yield* SqlModels.resolveDialect(sql));
    const OrganizationRow = makeOrganizationRow(wire);
    const random = yield* SecureRandom.SecureRandom;
    const unavailable = StoreFailure.labelled("OrganizationRecords");

    const insert = SqlSchema.findOne({
      Request: Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        slug: Schema.String,
        logo: Schema.NullOr(Schema.String),
        metadata: Schema.NullOr(Schema.String),
        homeRegion: Schema.NullOr(Schema.String),
        createdAt: wire.dateTime,
      }),
      Result: OrganizationRow,
      execute: (r) => sql`
          INSERT INTO organization_org (id, name, slug, logo, metadata, "homeRegion", "createdAt")
          VALUES (${r.id}, ${r.name}, ${r.slug}, ${r.logo}, ${r.metadata}, ${r.homeRegion}, ${r.createdAt})
          RETURNING *
        `,
    });

    const findByIdQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: OrganizationRow,
      execute: (id) => sql`SELECT * FROM organization_org WHERE id = ${id}`,
    });

    const findBySlugQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: OrganizationRow,
      execute: (slug) => sql`SELECT * FROM organization_org WHERE slug = ${slug}`,
    });

    const deleteQuery = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: OrganizationRow,
      execute: (id) => sql`DELETE FROM organization_org WHERE id = ${id} RETURNING *`,
    });

    const listByIdsBase = SqlSchema.findAll({
      Request: Schema.Array(Schema.String),
      Result: OrganizationRow,
      execute: (r) =>
        sql`SELECT * FROM organization_org WHERE id IN ${sql.in(r)} ORDER BY ${KeysetSql.orderBy(pageOrder)(sql)}`,
    });

    const listByIdsQuery = (ids: ReadonlyArray<string>) =>
      Effect.gen(function* () {
        const empty: ReadonlyArray<OrganizationRow> = [];
        if (ids.length === 0) return empty;
        return yield* listByIdsBase(ids);
      });

    const create: OrganizationRecordsShape["create"] = Effect.fnUntraced(function* (input) {
      const id = yield* random.uuidV7();
      const now = yield* DateTime.now;
      const row = yield* insert({
        id,
        name: input.name,
        slug: input.slug,
        logo: input.logo ?? null,
        metadata: input.metadata ?? null,
        homeRegion: input.homeRegion ?? null,
        createdAt: now,
      }).pipe(StoreFailure.orConflict("OrganizationRecords.create", () => slugTaken(input.slug)));
      return toRecord(row);
    });

    const findById: OrganizationRecordsShape["findById"] = (id) =>
      findByIdQuery(id).pipe(Effect.map(Option.map(toRecord)), unavailable("findById"));

    const findBySlug: OrganizationRecordsShape["findBySlug"] = (slug) =>
      findBySlugQuery(slug).pipe(Effect.map(Option.map(toRecord)), unavailable("findBySlug"));

    const decodeOrganizations = Schema.decodeUnknownEffect(Schema.Array(OrganizationRow));

    /**
     * Plan 24 C4 (plan 25): one `UPDATE` of only the patched columns, `RETURNING *`. No read-before-write, so two
     * administrators patching different fields both keep their change.
     */
    const update: OrganizationRecordsShape["update"] = Effect.fnUntraced(function* (id, input) {
      const patch: Record<string, string | null> = {};
      if (input.name !== undefined) patch["name"] = input.name;
      if (input.slug !== undefined) patch["slug"] = input.slug;
      if (input.logo !== undefined) patch["logo"] = input.logo;
      if (input.metadata !== undefined) patch["metadata"] = input.metadata;
      if (input.homeRegion !== undefined) patch["homeRegion"] = input.homeRegion;
      if (Object.keys(patch).length === 0) {
        const existing = yield* findByIdQuery(id).pipe(unavailable("update"));
        if (Option.isNone(existing)) return yield* Effect.fail(notFound(id));
        return toRecord(existing.value);
      }
      const rows =
        yield* sql`UPDATE organization_org SET ${sql.update(patch)} WHERE id = ${id} RETURNING *`.pipe(
          Effect.flatMap(decodeOrganizations),
          StoreFailure.orConflict("OrganizationRecords.update", () => slugTaken(input.slug ?? "")),
        );
      const [row] = rows;
      if (row === undefined) return yield* Effect.fail(notFound(id));
      return toRecord(row);
    });

    const setSuspendedQuery = SqlSchema.findOneOption({
      Request: Schema.Struct({ id: Schema.String, suspendedAt: wire.nullableDateTime }),
      Result: OrganizationRow,
      execute: (r) => sql`
          UPDATE organization_org SET "suspendedAt" = ${r.suspendedAt} WHERE id = ${r.id} RETURNING *
        `,
    });

    const setSuspended: OrganizationRecordsShape["setSuspended"] = Effect.fnUntraced(
      function* (grant, id, at) {
        const row = yield* setSuspendedQuery({ id, suspendedAt: Option.getOrNull(at) }).pipe(
          TenantScoped.liftOn(sql, grant),
          unavailable("setSuspended"),
        );
        if (Option.isNone(row)) return yield* Effect.fail(notFound(id));
        return toRecord(row.value);
      },
    );

    // `Keyset.paginate` sets `take` one above the page, so an exactly-full final page has no cursor.
    const listPageQuery = SqlSchema.findAll({
      Request: Schema.Struct({
        cursor: Schema.NullOr(Schema.Struct({ createdAt: wire.dateTime, id: Schema.String })),
        take: Schema.Int,
      }),
      Result: OrganizationRow,
      execute: (r) =>
        sql`SELECT * FROM organization_org
              WHERE ${sql.and(r.cursor === null ? [] : [seek.after(sql, r.cursor)])}
              ORDER BY ${seek.orderBy(sql)} LIMIT ${r.take}`,
    });

    const listPage: OrganizationRecordsShape["listPage"] = (grant, request) =>
      Keyset.paginate(pageOrder, request, ({ after, take }) =>
        listPageQuery({ cursor: Option.getOrNull(after), take }).pipe(
          TenantScoped.liftOn(sql, grant),
          Effect.map((rows) => rows.map(toRecord)),
        ),
      ).pipe(unavailable("listPage"));

    const delete_: OrganizationRecordsShape["delete"] = Effect.fnUntraced(function* (id) {
      const row = yield* deleteQuery(id).pipe(unavailable("delete"));
      if (Option.isNone(row)) return yield* Effect.fail(notFound(id));
    });

    const listByIds: OrganizationRecordsShape["listByIds"] = (grant, ids) =>
      listByIdsQuery(ids).pipe(
        TenantScoped.liftOn(sql, grant),
        Effect.map((rows) => rows.map(toRecord)),
        unavailable("listByIds"),
      );

    return {
      create,
      findById,
      findBySlug,
      update,
      setSuspended,
      listPage,
      delete: delete_,
      listByIds,
      withGateShared: (organizationId) =>
        SqlStore.atomicallyShared(sql, liveGateKey(organizationId)),
      withGateExclusive: (organizationId) => SqlStore.atomically(sql, liveGateKey(organizationId)),
    };
  }),
);

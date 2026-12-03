// @awthaq/scim — ScimRecords
//
// spec/behaviors/30-scim.md, BEH-EA-246/242. This plugin's own persistence, owned
// here rather than in `@awthaq/core` so no SCIM concept leaks into the core
// schema (wayfinder ticket 08), built the way every plugin's `*Records.ts` is:
// directly against `SqlSchema`, one `layerMemory` and one `layerSql`.
//
// Two tables:
//
// - `scim_connection` — one row per directory-sync connection of one organization.
//   Only `SHA-256(token)` is stored (the token itself is shown once, at creation);
//   `revokedAt` retires it without losing the audit history of what it provisioned.
// - `scim_resource` — the *ownership and external-id mapping* of what a connection
//   provisioned: one row per (connection, kind, resource). It is what lets a repeat
//   `POST` with the same `externalId` converge, and what confines a connection to
//   the users and groups it created — a connection has no way to name, read,
//   change or deactivate a resource that has no row for it. `name` carries the
//   directory's `userName` for a user (unique per connection); `externalId` is the
//   directory's own key (unique per connection and kind, when present).

import { Keyset, SqlTransaction } from "@awthaq/ports";
import { Models as SqlModels, StoreFailure, TenantScoped } from "@awthaq/sql";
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

export type ResourceKind = "User" | "Group";

export interface ConnectionRecord {
  readonly id: string;
  readonly organizationId: string;
  readonly name: string;
  /** Hex SHA-256 of the bearer token — never the token. */
  readonly tokenHash: string;
  readonly createdAt: DateTime.Utc;
  /** `Some` once revoked: the token no longer authenticates. */
  readonly revokedAt: Option.Option<DateTime.Utc>;
}

export interface ResourceLink {
  readonly connectionId: string;
  readonly kind: ResourceKind;
  /** The awthaq id: a `UserId` for a user, a team id for a group. */
  readonly resourceId: string;
  /** The directory's `userName` (users only). */
  readonly name: Option.Option<string>;
  readonly externalId: Option.Option<string>;
  readonly createdAt: DateTime.Utc;
  readonly updatedAt: DateTime.Utc;
}

export class ScimRecordNotFound extends Data.TaggedError("ScimRecordNotFound")<{
  readonly id: string;
}> {}

/**
 * `name` or `externalId` is already held by another resource of this connection. A resource that is already
 * linked (the same connection, kind and resource id) is refused as `name`, the field Postgres names for the
 * primary key's index (plan 24's SCIM link item: every adapter refuses it).
 */
export class ScimLinkConflict extends Data.TaggedError("ScimLinkConflict")<{
  readonly field: "name" | "externalId";
}> {}

export interface ResourcePage {
  readonly items: ReadonlyArray<ResourceLink>;
  /** Every link of that kind the connection has, for `totalResults`. */
  readonly total: number;
}

export interface ScimRecordsShape {
  // ---- connections
  readonly createConnection: (input: {
    readonly id: string;
    readonly organizationId: string;
    readonly name: string;
    readonly tokenHash: string;
  }) => Effect.Effect<ConnectionRecord, StoreFailure.StoreUnavailable>;
  readonly findConnectionByTokenHash: (
    grant: TenantScoped.CrossTenant,

    tokenHash: string,
  ) => Effect.Effect<Option.Option<ConnectionRecord>, StoreFailure.StoreUnavailable>;
  readonly listConnections: (
    organizationId: string,
  ) => Effect.Effect<ReadonlyArray<ConnectionRecord>, StoreFailure.StoreUnavailable>;
  readonly revokeConnection: (
    organizationId: string,
    id: string,
  ) => Effect.Effect<ConnectionRecord, ScimRecordNotFound | StoreFailure.StoreUnavailable>;
  /**
   * Plan 04 (F7): removes every connection of an organization with the mappings of those connections, for
   * `OrganizationDirectory.delete`'s transaction. Keyed by the organization, so no witness. Idempotent.
   */
  readonly removeAllForOrganization: (
    organizationId: string,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
  // ---- resource links
  readonly link: (input: {
    readonly connectionId: string;
    readonly kind: ResourceKind;
    readonly resourceId: string;
    readonly name?: string | undefined;
    readonly externalId?: string | undefined;
  }) => Effect.Effect<ResourceLink, ScimLinkConflict | StoreFailure.StoreUnavailable>;
  readonly find: (
    connectionId: string,
    kind: ResourceKind,
    resourceId: string,
  ) => Effect.Effect<Option.Option<ResourceLink>, StoreFailure.StoreUnavailable>;
  readonly findByName: (
    connectionId: string,
    kind: ResourceKind,
    name: string,
  ) => Effect.Effect<Option.Option<ResourceLink>, StoreFailure.StoreUnavailable>;
  readonly findByExternalId: (
    connectionId: string,
    kind: ResourceKind,
    externalId: string,
  ) => Effect.Effect<Option.Option<ResourceLink>, StoreFailure.StoreUnavailable>;
  /** Oldest first, offset-paged (`startIndex` is an offset in SCIM; the set is bounded by what one directory provisions). */
  readonly list: (
    connectionId: string,
    kind: ResourceKind,
    page: { readonly offset: number; readonly limit: number },
  ) => Effect.Effect<ResourcePage, StoreFailure.StoreUnavailable>;
  /** `externalId: null` clears it. */
  readonly setExternalId: (
    connectionId: string,
    kind: ResourceKind,
    resourceId: string,
    externalId: string | null,
  ) => Effect.Effect<
    ResourceLink,
    ScimRecordNotFound | ScimLinkConflict | StoreFailure.StoreUnavailable
  >;
  readonly unlink: (
    connectionId: string,
    kind: ResourceKind,
    resourceId: string,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
  /** ADR-EA-031: every link to `resourceId` of `kind`, across all connections (erasure and export). */
  readonly linksOfResource: (
    grant: TenantScoped.CrossTenant,

    kind: ResourceKind,
    resourceId: string,
  ) => Effect.Effect<ReadonlyArray<ResourceLink>, StoreFailure.StoreUnavailable>;
  /** ADR-EA-031: drops every link to `resourceId` of `kind`, across all connections. Idempotent. */
  readonly unlinkResource: (
    grant: TenantScoped.CrossTenant,
    kind: ResourceKind,
    resourceId: string,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
}

export class ScimRecords extends Context.Service<ScimRecords, ScimRecordsShape>()(
  "awthaq/scim/records/ScimRecords",
) {}

const notFound = (id: string): ScimRecordNotFound => new ScimRecordNotFound({ id });
const conflict = (field: "name" | "externalId"): ScimLinkConflict =>
  new ScimLinkConflict({ field });

/** The one order `listConnections` answers in on every adapter: `(createdAt, id)` ascending, `id` by code unit. */
export const connectionOrder: Keyset.Order<ConnectionRecord> = {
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

/** The one order `list` answers in on every adapter, offset paging included: `(createdAt, resourceId)` ascending; the resource ids are awthaq user and team ids, UUIDv7 text, compared by code unit. */
export const linkOrder: Keyset.Order<ResourceLink> = {
  keys: [
    Keyset.key({
      column: "createdAt",
      direction: "asc",
      order: DateTime.Order,
      row: (record) => record.createdAt,
    }),
    Keyset.key({
      column: "resourceId",
      direction: "asc",
      text: "canonical",
      order: Ord.String,
      row: (record) => record.resourceId,
    }),
  ],
};

/** The one order `linksOfResource` answers in on every adapter: `(createdAt, connectionId)` ascending, the connection id read from the `scimConnectionId` column; a connection id is a UUIDv7. */
export const resourceLinkOrder: Keyset.Order<ResourceLink> = {
  keys: [
    Keyset.key({
      column: "createdAt",
      direction: "asc",
      order: DateTime.Order,
      row: (record) => record.createdAt,
    }),
    Keyset.key({
      column: "scimConnectionId",
      direction: "asc",
      text: "canonical",
      order: Ord.String,
      row: (record) => record.connectionId,
    }),
  ],
};

const byCreation = <A extends { readonly createdAt: DateTime.Utc }>(
  rows: ReadonlyArray<A>,
  tieBreak: (row: A) => string,
): ReadonlyArray<A> =>
  [...rows].sort(
    Keyset.chronological({
      createdAt: (row: A) => row.createdAt,
      id: tieBreak,
      direction: "asc",
    }),
  );

// ---- layerMemory ------------------------------------------------------------------------

interface State {
  readonly connections: HashMap.HashMap<string, ConnectionRecord>;
  readonly links: ReadonlyArray<ResourceLink>;
}

export const layerMemory = Layer.effect(
  ScimRecords,
  Effect.gen(function* () {
    const state = yield* Ref.make<State>({ connections: HashMap.empty(), links: [] });

    const createConnection: ScimRecordsShape["createConnection"] = (input) =>
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        const record: ConnectionRecord = {
          id: input.id,
          organizationId: input.organizationId,
          name: input.name,
          tokenHash: input.tokenHash,
          createdAt: now,
          revokedAt: Option.none(),
        };
        yield* Ref.update(state, (s) => ({
          ...s,
          connections: HashMap.set(s.connections, record.id, record),
        }));
        return record;
      });

    const findConnectionByTokenHash: ScimRecordsShape["findConnectionByTokenHash"] = (
      _grant,
      tokenHash,
    ) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Option.fromNullishOr(
            Array.from(HashMap.values(s.connections)).find((row) => row.tokenHash === tokenHash),
          ),
        ),
      );

    const listConnections: ScimRecordsShape["listConnections"] = (organizationId) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          byCreation(
            Array.from(HashMap.values(s.connections)).filter(
              (row) => row.organizationId === organizationId,
            ),
            (row) => row.id,
          ),
        ),
      );

    const revokeConnection: ScimRecordsShape["revokeConnection"] = (organizationId, id) =>
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        const outcome = yield* Ref.modify(
          state,
          (s): readonly [Result.Result<ConnectionRecord, ScimRecordNotFound>, State] => {
            const existing = Option.filter(
              HashMap.get(s.connections, id),
              (row) => row.organizationId === organizationId,
            );
            if (Option.isNone(existing)) return [Result.fail(notFound(id)), s] as const;
            const revoked: ConnectionRecord = {
              ...existing.value,
              revokedAt: Option.isSome(existing.value.revokedAt)
                ? existing.value.revokedAt
                : Option.some(now),
            };
            return [
              Result.succeed(revoked),
              { ...s, connections: HashMap.set(s.connections, id, revoked) },
            ] as const;
          },
        );
        return yield* Effect.fromResult(outcome);
      });

    const removeAllForOrganization: ScimRecordsShape["removeAllForOrganization"] = (
      organizationId,
    ) =>
      Ref.update(state, (s) => {
        const doomed = new Set(
          Array.from(HashMap.values(s.connections))
            .filter((row) => row.organizationId === organizationId)
            .map((row) => row.id),
        );
        return {
          connections: HashMap.filter(
            s.connections,
            (row) => row.organizationId !== organizationId,
          ),
          links: s.links.filter((row) => !doomed.has(row.connectionId)),
        };
      });

    const sameResource = (
      row: ResourceLink,
      connectionId: string,
      kind: ResourceKind,
      resourceId: string,
    ) => row.connectionId === connectionId && row.kind === kind && row.resourceId === resourceId;

    /** The first uniqueness rule `candidate` would break among `links` (ignoring the row being written). */
    const clash = (
      links: ReadonlyArray<ResourceLink>,
      candidate: ResourceLink,
    ): Option.Option<"name" | "externalId"> => {
      const others = links.filter(
        (row) =>
          row.connectionId === candidate.connectionId &&
          row.kind === candidate.kind &&
          row.resourceId !== candidate.resourceId,
      );
      if (
        Option.isSome(candidate.name) &&
        others.some((row) => Option.getOrNull(row.name) === candidate.name.pipe(Option.getOrNull))
      ) {
        return Option.some("name");
      }
      if (
        Option.isSome(candidate.externalId) &&
        others.some(
          (row) => Option.getOrNull(row.externalId) === Option.getOrNull(candidate.externalId),
        )
      ) {
        return Option.some("externalId");
      }
      return Option.none();
    };

    const link: ScimRecordsShape["link"] = (input) =>
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        const record: ResourceLink = {
          connectionId: input.connectionId,
          kind: input.kind,
          resourceId: input.resourceId,
          name: Option.fromNullishOr(input.name),
          externalId: Option.fromNullishOr(input.externalId),
          createdAt: now,
          updatedAt: now,
        };
        // Plan 24 (SCIM link): the full key is checked too, so a resource linked twice is refused here as it
        // is by SQL's primary key, instead of a second row.
        const outcome = yield* Ref.modify(
          state,
          (s): [Result.Result<ResourceLink, ScimLinkConflict>, State] => {
            const linked = s.links.some((row) =>
              sameResource(row, record.connectionId, record.kind, record.resourceId),
            );
            const taken = linked
              ? Option.some<"name" | "externalId">("name")
              : clash(s.links, record);
            if (Option.isSome(taken)) return [Result.fail(conflict(taken.value)), s];
            return [Result.succeed(record), { ...s, links: [...s.links, record] }];
          },
        );
        return yield* Effect.fromResult(outcome);
      });

    const find: ScimRecordsShape["find"] = (connectionId, kind, resourceId) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Option.fromNullishOr(
            s.links.find((row) => sameResource(row, connectionId, kind, resourceId)),
          ),
        ),
      );

    const findByName: ScimRecordsShape["findByName"] = (connectionId, kind, name) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Option.fromNullishOr(
            s.links.find(
              (row) =>
                row.connectionId === connectionId &&
                row.kind === kind &&
                Option.getOrNull(row.name) === name,
            ),
          ),
        ),
      );

    const findByExternalId: ScimRecordsShape["findByExternalId"] = (
      connectionId,
      kind,
      externalId,
    ) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          Option.fromNullishOr(
            s.links.find(
              (row) =>
                row.connectionId === connectionId &&
                row.kind === kind &&
                Option.getOrNull(row.externalId) === externalId,
            ),
          ),
        ),
      );

    const list: ScimRecordsShape["list"] = (connectionId, kind, page) =>
      Ref.get(state).pipe(
        Effect.map((s) => {
          const all = byCreation(
            s.links.filter((row) => row.connectionId === connectionId && row.kind === kind),
            (row) => row.resourceId,
          );
          return { items: all.slice(page.offset, page.offset + page.limit), total: all.length };
        }),
      );

    const setExternalId: ScimRecordsShape["setExternalId"] = (
      connectionId,
      kind,
      resourceId,
      externalId,
    ) =>
      Effect.gen(function* () {
        const now = yield* DateTime.now;
        const outcome = yield* Ref.modify(
          state,
          (
            s,
          ): readonly [
            Result.Result<ResourceLink, ScimRecordNotFound | ScimLinkConflict>,
            State,
          ] => {
            const existing = s.links.find((row) =>
              sameResource(row, connectionId, kind, resourceId),
            );
            if (existing === undefined) return [Result.fail(notFound(resourceId)), s] as const;
            const updated: ResourceLink = {
              ...existing,
              externalId: Option.fromNullOr(externalId),
              updatedAt: now,
            };
            const taken = clash(s.links, updated);
            if (Option.isSome(taken)) return [Result.fail(conflict(taken.value)), s] as const;
            return [
              Result.succeed(updated),
              {
                ...s,
                links: s.links.map((row) =>
                  sameResource(row, connectionId, kind, resourceId) ? updated : row,
                ),
              },
            ] as const;
          },
        );
        return yield* Effect.fromResult(outcome);
      });

    const unlink: ScimRecordsShape["unlink"] = (connectionId, kind, resourceId) =>
      Ref.update(state, (s) => ({
        ...s,
        links: s.links.filter((row) => !sameResource(row, connectionId, kind, resourceId)),
      }));

    const linksOfResource: ScimRecordsShape["linksOfResource"] = (_grant, kind, resourceId) =>
      Ref.get(state).pipe(
        Effect.map((s) =>
          byCreation(
            s.links.filter((row) => row.kind === kind && row.resourceId === resourceId),
            (row) => row.connectionId,
          ),
        ),
      );

    const unlinkResource: ScimRecordsShape["unlinkResource"] = (_grant, kind, resourceId) =>
      Ref.update(state, (s) => ({
        ...s,
        links: s.links.filter((row) => !(row.kind === kind && row.resourceId === resourceId)),
      }));

    return {
      createConnection,
      findConnectionByTokenHash,
      listConnections,
      revokeConnection,
      removeAllForOrganization,
      link,
      find,
      findByName,
      findByExternalId,
      list,
      setExternalId,
      unlink,
      linksOfResource,
      unlinkResource,
    };
  }),
);

// ---- layerSql -----------------------------------------------------------------------------

const makeConnectionRow = (wire: SqlModels.DialectWire) =>
  Schema.Struct({
    id: Schema.String,
    organizationId: Schema.String,
    name: Schema.String,
    tokenHash: Schema.String,
    createdAt: wire.dateTime,
    revokedAt: wire.nullableDateTime,
  });

const makeResourceRow = (wire: SqlModels.DialectWire) =>
  Schema.Struct({
    scimConnectionId: Schema.String,
    kind: Schema.Literals(["User", "Group"]),
    resourceId: Schema.String,
    name: Schema.NullOr(Schema.String),
    externalId: Schema.NullOr(Schema.String),
    createdAt: wire.dateTime,
    updatedAt: wire.dateTime,
  });

export const layerSql = Layer.effect(
  ScimRecords,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const unavailable = StoreFailure.labelled("ScimRecords");
    // TS-001: the row codecs follow the ambient client's dialect (Date on pg, ISO string on SQLite).
    const wire = SqlModels.dialectFields(yield* SqlModels.resolveDialect(sql));
    const ConnectionRow = makeConnectionRow(wire);
    const ResourceRow = makeResourceRow(wire);

    const toConnection = (row: typeof ConnectionRow.Type): ConnectionRecord => ({
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      tokenHash: row.tokenHash,
      createdAt: row.createdAt,
      revokedAt: Option.fromNullOr(row.revokedAt),
    });
    const toLink = (row: typeof ResourceRow.Type): ResourceLink => ({
      connectionId: row.scimConnectionId,
      kind: row.kind,
      resourceId: row.resourceId,
      name: Option.fromNullOr(row.name),
      externalId: Option.fromNullOr(row.externalId),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });

    const insertConnection = SqlSchema.findOne({
      Request: ConnectionRow,
      Result: ConnectionRow,
      execute: (r) => sql`
          INSERT INTO scim_connection (id, "organizationId", name, "tokenHash", "createdAt", "revokedAt")
          VALUES (${r.id}, ${r.organizationId}, ${r.name}, ${r.tokenHash}, ${r.createdAt}, NULL)
          RETURNING *
        `,
    });
    const connectionByHash = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: ConnectionRow,
      execute: (tokenHash) => sql`SELECT * FROM scim_connection WHERE "tokenHash" = ${tokenHash}`,
    });
    const connectionsOf = SqlSchema.findAll({
      Request: Schema.String,
      Result: ConnectionRow,
      execute: (organizationId) =>
        sql`SELECT * FROM scim_connection WHERE "organizationId" = ${organizationId} ORDER BY "createdAt", id`,
    });
    const revoke = SqlSchema.findOneOption({
      Request: Schema.Struct({
        organizationId: Schema.String,
        id: Schema.String,
        revokedAt: wire.dateTime,
      }),
      Result: ConnectionRow,
      execute: (r) => sql`
          UPDATE scim_connection SET "revokedAt" = COALESCE("revokedAt", ${r.revokedAt})
          WHERE id = ${r.id} AND "organizationId" = ${r.organizationId}
          RETURNING *
        `,
    });

    const insertLink = SqlSchema.findOne({
      Request: ResourceRow,
      Result: ResourceRow,
      execute: (r) => sql`
          INSERT INTO scim_resource ("scimConnectionId", kind, "resourceId", name, "externalId", "createdAt", "updatedAt")
          VALUES (${r.scimConnectionId}, ${r.kind}, ${r.resourceId}, ${r.name}, ${r.externalId}, ${r.createdAt}, ${r.updatedAt})
          RETURNING *
        `,
    });
    const linkKey = Schema.Struct({
      connectionId: Schema.String,
      kind: Schema.Literals(["User", "Group"]),
      value: Schema.String,
    });
    const findLink = SqlSchema.findOneOption({
      Request: linkKey,
      Result: ResourceRow,
      execute: (r) =>
        sql`SELECT * FROM scim_resource WHERE "scimConnectionId" = ${r.connectionId} AND kind = ${r.kind} AND "resourceId" = ${r.value}`,
    });
    const findLinkByName = SqlSchema.findOneOption({
      Request: linkKey,
      Result: ResourceRow,
      execute: (r) =>
        sql`SELECT * FROM scim_resource WHERE "scimConnectionId" = ${r.connectionId} AND kind = ${r.kind} AND name = ${r.value}`,
    });
    const findLinkByExternalId = SqlSchema.findOneOption({
      Request: linkKey,
      Result: ResourceRow,
      execute: (r) =>
        sql`SELECT * FROM scim_resource WHERE "scimConnectionId" = ${r.connectionId} AND kind = ${r.kind} AND "externalId" = ${r.value}`,
    });
    const listLinks = SqlSchema.findAll({
      Request: Schema.Struct({
        connectionId: Schema.String,
        kind: Schema.Literals(["User", "Group"]),
        offset: Schema.Int,
        limit: Schema.Int,
      }),
      Result: ResourceRow,
      execute: (r) => sql`
          SELECT * FROM scim_resource WHERE "scimConnectionId" = ${r.connectionId} AND kind = ${r.kind}
          ORDER BY "createdAt", "resourceId" LIMIT ${r.limit} OFFSET ${r.offset}
        `,
    });
    const linksOfResourceQuery = SqlSchema.findAll({
      Request: Schema.Struct({
        kind: Schema.Literals(["User", "Group"]),
        resourceId: Schema.String,
      }),
      Result: ResourceRow,
      execute: (r) =>
        sql`SELECT * FROM scim_resource WHERE kind = ${r.kind} AND "resourceId" = ${r.resourceId} ORDER BY "createdAt", "scimConnectionId"`,
    });
    const countLinks = SqlSchema.findOne({
      Request: Schema.Struct({
        connectionId: Schema.String,
        kind: Schema.Literals(["User", "Group"]),
      }),
      Result: Schema.Struct({ count: Schema.Number }),
      execute: (r) =>
        sql`SELECT CAST(COUNT(*) AS INTEGER) AS count FROM scim_resource WHERE "scimConnectionId" = ${r.connectionId} AND kind = ${r.kind}`,
    });
    const updateExternalId = SqlSchema.findOneOption({
      Request: Schema.Struct({
        connectionId: Schema.String,
        kind: Schema.Literals(["User", "Group"]),
        resourceId: Schema.String,
        externalId: Schema.NullOr(Schema.String),
        updatedAt: wire.dateTime,
      }),
      Result: ResourceRow,
      execute: (r) => sql`
          UPDATE scim_resource SET "externalId" = ${r.externalId}, "updatedAt" = ${r.updatedAt}
          WHERE "scimConnectionId" = ${r.connectionId} AND kind = ${r.kind} AND "resourceId" = ${r.resourceId}
          RETURNING *
        `,
    });

    /**
     * Which uniqueness rule a failed write broke. Postgres names the violated index
     * (`scim_resource_external_id_unique`); SQLite lists the columns (`... .externalId`) —
     * either way the text says `external` for the external id and nothing of the sort for `name`.
     */
    const conflictField = (reason: {
      readonly message: string;
      readonly cause?: unknown;
      readonly constraint?: string | undefined;
    }): "name" | "externalId" =>
      `${reason.constraint ?? ""} ${reason.message} ${String(reason.cause)}`
        .toLowerCase()
        .includes("external")
        ? "externalId"
        : "name";

    const createConnection: ScimRecordsShape["createConnection"] = (input) =>
      DateTime.now.pipe(
        Effect.flatMap((now) =>
          insertConnection({
            id: input.id,
            organizationId: input.organizationId,
            name: input.name,
            tokenHash: input.tokenHash,
            createdAt: now,
            revokedAt: null,
          }),
        ),
        Effect.map(toConnection),
        unavailable("createConnection"),
      );

    const findConnectionByTokenHash: ScimRecordsShape["findConnectionByTokenHash"] = (
      grant,
      tokenHash,
    ) =>
      connectionByHash(tokenHash).pipe(
        Effect.map(Option.map(toConnection)),
        TenantScoped.liftOn(sql, grant),
        unavailable("findConnectionByTokenHash"),
      );

    const listConnections: ScimRecordsShape["listConnections"] = (organizationId) =>
      connectionsOf(organizationId).pipe(
        Effect.map((rows) => rows.map(toConnection)),
        unavailable("listConnections"),
      );

    const revokeConnection: ScimRecordsShape["revokeConnection"] = Effect.fnUntraced(
      function* (organizationId, id) {
        const now = yield* DateTime.now;
        const row = yield* revoke({ organizationId, id, revokedAt: now }).pipe(
          unavailable("revokeConnection"),
        );
        if (Option.isNone(row)) return yield* Effect.fail(notFound(id));
        return toConnection(row.value);
      },
    );

    const link: ScimRecordsShape["link"] = (input) =>
      DateTime.now.pipe(
        Effect.flatMap((now) =>
          insertLink({
            scimConnectionId: input.connectionId,
            kind: input.kind,
            resourceId: input.resourceId,
            name: input.name ?? null,
            externalId: input.externalId ?? null,
            createdAt: now,
            updatedAt: now,
          }),
        ),
        Effect.map(toLink),
        StoreFailure.orConflict("ScimRecords.link", (error) =>
          conflict(conflictField(error.reason)),
        ),
      );

    const find: ScimRecordsShape["find"] = (connectionId, kind, resourceId) =>
      findLink({ connectionId, kind, value: resourceId }).pipe(
        Effect.map(Option.map(toLink)),
        unavailable("find"),
      );

    const findByName: ScimRecordsShape["findByName"] = (connectionId, kind, name) =>
      findLinkByName({ connectionId, kind, value: name }).pipe(
        Effect.map(Option.map(toLink)),
        unavailable("findByName"),
      );

    const findByExternalId: ScimRecordsShape["findByExternalId"] = (
      connectionId,
      kind,
      externalId,
    ) =>
      findLinkByExternalId({ connectionId, kind, value: externalId }).pipe(
        Effect.map(Option.map(toLink)),
        unavailable("findByExternalId"),
      );

    const list: ScimRecordsShape["list"] = (connectionId, kind, page) =>
      Effect.all({
        rows: listLinks({ connectionId, kind, offset: page.offset, limit: page.limit }),
        total: countLinks({ connectionId, kind }),
      }).pipe(
        Effect.map(({ rows, total }) => ({ items: rows.map(toLink), total: total.count })),
        unavailable("list"),
      );

    const setExternalId: ScimRecordsShape["setExternalId"] = Effect.fnUntraced(
      function* (connectionId, kind, resourceId, externalId) {
        const now = yield* DateTime.now;
        const row = yield* updateExternalId({
          connectionId,
          kind,
          resourceId,
          externalId,
          updatedAt: now,
        }).pipe(StoreFailure.orConflict("ScimRecords.setExternalId", () => conflict("externalId")));
        if (Option.isNone(row)) return yield* Effect.fail(notFound(resourceId));
        return toLink(row.value);
      },
    );

    const removeAllForOrganization: ScimRecordsShape["removeAllForOrganization"] = (
      organizationId,
    ) =>
      // One transaction (a savepoint inside `OrganizationDirectory.delete`'s): the mappings never outlive
      // their connections, nor the reverse, if the second statement fails.
      sql`DELETE FROM scim_resource WHERE "scimConnectionId" IN (SELECT id FROM scim_connection WHERE "organizationId" = ${organizationId})`.pipe(
        Effect.andThen(sql`DELETE FROM scim_connection WHERE "organizationId" = ${organizationId}`),
        SqlTransaction.transactional(sql),
        unavailable("removeAllForOrganization"),
        Effect.asVoid,
      );

    const unlink: ScimRecordsShape["unlink"] = (connectionId, kind, resourceId) =>
      sql`DELETE FROM scim_resource WHERE "scimConnectionId" = ${connectionId} AND kind = ${kind} AND "resourceId" = ${resourceId}`.pipe(
        unavailable("unlink"),
        Effect.asVoid,
      );

    const linksOfResource: ScimRecordsShape["linksOfResource"] = (grant, kind, resourceId) =>
      linksOfResourceQuery({ kind, resourceId }).pipe(
        Effect.map((rows) => rows.map(toLink)),
        TenantScoped.liftOn(sql, grant),
        unavailable("linksOfResource"),
      );

    const unlinkResource: ScimRecordsShape["unlinkResource"] = (grant, kind, resourceId) =>
      sql`DELETE FROM scim_resource WHERE kind = ${kind} AND "resourceId" = ${resourceId}`.pipe(
        TenantScoped.liftOn(sql, grant),
        unavailable("unlinkResource"),
        Effect.asVoid,
      );

    return {
      createConnection,
      findConnectionByTokenHash,
      listConnections,
      revokeConnection,
      removeAllForOrganization,
      link,
      find,
      findByName,
      findByExternalId,
      list,
      setExternalId,
      unlink,
      linksOfResource,
      unlinkResource,
    };
  }),
);

/** Plan 08 (BEH-EA-T4): the plugin's record store as two matched layers, `Scim.records`. */
export const records = { memory: layerMemory, sql: layerSql };

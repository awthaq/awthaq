// @awthaq/scim — Scim
//
// spec/behaviors/30-scim.md, BEH-EA-246 through 253; spec/models/12-scim.md;
// ADR-EA-023. `Auth.make([Organization, Scim])` composes: `Scim` `dependsOn:
// [Organization]` — a SCIM connection belongs to one organization, a provisioned
// user becomes a member of it, and a SCIM Group is one of its teams.
//
// The safety design, in one place (every rule has a test):
//
// - A connection acts ONLY on resources it provisioned. `scim_resource` is the
//   ownership map; a user or group with no row for the calling connection is a
//   plain 404, however it came to exist. `POST /Users` never adopts an existing
//   account by email (that would let one organization's directory claim, then
//   suspend, someone else's global identity — ADR-EA-018 Decision 4): an existing
//   email is `409 uniqueness`.
// - `userName` is immutable after creation (an IdP-driven email change would be an
//   account-takeover path); asking to change it is `400 mutability`.
// - `active: false` is suspension, never deletion: `Users.setStatus("suspended")`
//   then `Sessions.revokeAll`, so already-issued sessions die at once and
//   `Users.assertCanSignIn` (the one shared sign-in gate) refuses new ones.
//   `active: true` reactivates only a suspension this connection itself made
//   (its `statusReason` marker), so an administrator's ban is never lifted by a
//   directory sync.
// - `DELETE` is configurable: `deactivate` (default) or `erase` (`AccountErasure.eraseAccount`
//   with a `Directory` initiator, the ADR-EA-031 cascade; a `BeforeUserDelete` veto is `403` and
//   touches nothing).
// - Group changes only ever touch the users this connection provisioned: a
//   `PUT /Groups` member list replaces *those*; other members of the team stay.
//
// `ScimConfig` is a `Context.Reference` with defaults (ADR-EA-011), read at layer
// build like every plugin's config.

import {
  AuthEvents,
  AuthPlugin,
  ConfigDescriptor,
  DataExport,
  Erasure,
  Errors,
  Migrations,
  Sessions,
  SignUp,
  Users,
} from "@awthaq/core";
import {
  Organization,
  OrganizationActor,
  OrganizationDeletion,
  OrganizationDirectory,
  type OrganizationLiveGate,
  OrganizationMembers,
  OrganizationTeams,
} from "@awthaq/organization";
import type { Api } from "@awthaq/api";
import { Defects, SqlTransaction, Tenant } from "@awthaq/ports";
import { TenantScoped } from "@awthaq/sql";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as SqlClient from "effect/sql/SqlClient";
import * as ScimApi from "./ScimApi.ts";
import * as ScimConnections from "./ScimConnections.ts";
import * as ScimEvents from "./ScimEvents.ts";
import * as ScimRecords from "./ScimRecords.ts";

/** ADR-EA-047: the request-context middleware the group declares; named so the inferred layer types can be emitted (TS2883). */
export type ScimRequestContext = Api.RequestContext;

// ---- config ---------------------------------------------------------------------------------

export interface ScimConfigShape {
  /** Prefixed onto `meta.location`; unset gives a root-relative location (`/scim/v2/Users/<id>`). */
  readonly baseUrl: Option.Option<string>;
  /** What `DELETE /Users/:id` does: suspend (default, reversible) or erase the user. */
  readonly deleteBehavior: "deactivate" | "erase";
  /** The organization role a provisioned user is added with. */
  readonly memberRole: string;
  /** Largest `count` a list request may take. */
  readonly maxResults: number;
}

const defaultScimConfig: ScimConfigShape = {
  baseUrl: Option.none(),
  deleteBehavior: "deactivate",
  memberRole: "member",
  maxResults: 200,
};

export const ScimConfig: Context.Reference<ScimConfigShape> = Context.Reference(
  "awthaq/scim/Config",
  { defaultValue: () => defaultScimConfig },
);

export const ScimConfigScoped = Tenant.perDeployment(ScimConfig);

export const config = (partial: Partial<ScimConfigShape>) =>
  ScimConfigScoped.layer({ ...defaultScimConfig, ...partial });

// ---- shape -----------------------------------------------------------------------------------

type Connection = ScimApi.ScimConnectionIdentity;

/** ADR-EA-028: a core service's infrastructure failure, the one typed error every handler maps to a SCIM 503. */
type StoreUnavailable = Errors.StoreUnavailable;
type Team = OrganizationTeams.Team;

/**
 * RFC 7644 §3.12: an outage is a `503` with the SCIM error body, never the internal error and
 * never its cause (which `Errors.storeUnavailable` already logged where it happened).
 */
const outage = () => Effect.fail(ScimApi.unavailable());

export interface ScimShape {
  readonly listUsers: (
    connection: Connection,
    query: ScimApi.ListQuery,
  ) => Effect.Effect<ScimApi.UserListResponse, ScimApi.ScimBadRequest | StoreUnavailable>;
  readonly createUser: (
    connection: Connection,
    input: ScimApi.UserInput,
  ) => Effect.Effect<
    ScimApi.UserResource,
    ScimApi.ScimBadRequest | ScimApi.ScimConflict | ScimApi.ScimForbidden | StoreUnavailable
  >;
  readonly getUser: (
    connection: Connection,
    id: string,
  ) => Effect.Effect<ScimApi.UserResource, ScimApi.ScimNotFound | StoreUnavailable>;
  readonly replaceUser: (
    connection: Connection,
    id: string,
    input: ScimApi.UserInput,
  ) => Effect.Effect<
    ScimApi.UserResource,
    ScimApi.ScimBadRequest | ScimApi.ScimNotFound | ScimApi.ScimConflict | StoreUnavailable
  >;
  readonly patchUser: (
    connection: Connection,
    id: string,
    patch: ScimApi.PatchRequest,
  ) => Effect.Effect<
    ScimApi.UserResource,
    ScimApi.ScimBadRequest | ScimApi.ScimNotFound | ScimApi.ScimConflict | StoreUnavailable
  >;
  readonly deleteUser: (
    connection: Connection,
    id: string,
  ) => Effect.Effect<void, ScimApi.ScimNotFound | ScimApi.ScimForbidden | StoreUnavailable>;
  readonly listGroups: (
    connection: Connection,
    query: ScimApi.ListQuery,
  ) => Effect.Effect<ScimApi.GroupListResponse, ScimApi.ScimBadRequest | StoreUnavailable>;
  readonly createGroup: (
    connection: Connection,
    input: ScimApi.GroupInput,
  ) => Effect.Effect<
    ScimApi.GroupResource,
    ScimApi.ScimBadRequest | ScimApi.ScimConflict | ScimApi.ScimForbidden | StoreUnavailable
  >;
  readonly getGroup: (
    connection: Connection,
    id: string,
  ) => Effect.Effect<ScimApi.GroupResource, ScimApi.ScimNotFound | StoreUnavailable>;
  readonly replaceGroup: (
    connection: Connection,
    id: string,
    input: ScimApi.GroupInput,
  ) => Effect.Effect<
    ScimApi.GroupResource,
    | ScimApi.ScimBadRequest
    | ScimApi.ScimNotFound
    | ScimApi.ScimConflict
    | ScimApi.ScimForbidden
    | StoreUnavailable
  >;
  readonly patchGroup: (
    connection: Connection,
    id: string,
    patch: ScimApi.PatchRequest,
  ) => Effect.Effect<
    ScimApi.GroupResource,
    | ScimApi.ScimBadRequest
    | ScimApi.ScimNotFound
    | ScimApi.ScimConflict
    | ScimApi.ScimForbidden
    | StoreUnavailable
  >;
  readonly deleteGroup: (
    connection: Connection,
    id: string,
  ) => Effect.Effect<
    void,
    ScimApi.ScimNotFound | ScimApi.ScimConflict | ScimApi.ScimForbidden | StoreUnavailable
  >;
}

// ---- pure helpers ----------------------------------------------------------------------------

/** The `statusReason` a SCIM deactivation is stamped with, so only that connection lifts it. */
const suspensionMarker = (connectionId: string): string => `scim:${connectionId}`;

/** A boolean as IdPs send it: a JSON boolean, or Entra's `"True"`/`"False"` strings. */
const coerceBoolean = (value: unknown): Option.Option<boolean> => {
  if (typeof value === "boolean") return Option.some(value);
  if (typeof value === "string") {
    const lowered = value.trim().toLowerCase();
    if (lowered === "true") return Option.some(true);
    if (lowered === "false") return Option.some(false);
  }
  return Option.none();
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stringOf = (value: unknown): Option.Option<string> =>
  typeof value === "string" && value.trim() !== "" ? Option.some(value.trim()) : Option.none();

/** `attr eq "value"` — the only filter shape a directory uses to find its own resource. */
const parseEqFilter = (
  filter: string | undefined,
  attributes: ReadonlyArray<string>,
): Effect.Effect<
  Option.Option<{ readonly attribute: string; readonly value: string }>,
  ScimApi.ScimBadRequest
> => {
  if (filter === undefined || filter.trim() === "") return Effect.succeed(Option.none());
  const match = /^\s*([A-Za-z][A-Za-z0-9.]*)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$/i.exec(filter);
  const attribute = attributes.find((name) => name.toLowerCase() === match?.[1]?.toLowerCase());
  const raw = match?.[2];
  return attribute === undefined || raw === undefined
    ? Effect.fail(
        ScimApi.badRequest(
          `Unsupported filter: only ${attributes.map((name) => `${name} eq "..."`).join(" or ")} are supported`,
          "invalidFilter",
        ),
      )
    : Effect.succeed(Option.some({ attribute, value: raw.replace(/\\(.)/g, "$1") }));
};

/** RFC 7644 §3.4.2.4: `startIndex` is 1-based (values below 1 are 1); `count` is bounded and may be 0. */
const paging = (query: ScimApi.ListQuery, maxResults: number) => {
  const startIndex = Math.max(1, Math.floor(query.startIndex ?? 1));
  const count = Math.min(maxResults, Math.max(0, Math.floor(query.count ?? maxResults)));
  return { startIndex, count, offset: startIndex - 1 };
};

const splitName = (name: string): { readonly given: string; readonly family: string } => {
  const at = name.indexOf(" ");
  return at < 0
    ? { given: name, family: "" }
    : { given: name.slice(0, at), family: name.slice(at + 1) };
};

const joinName = (given: string, family: string): string =>
  [given, family].filter((part) => part !== "").join(" ");

/** The user's display name from a resource body: `displayName`, else `name.formatted`, else given + family, else `userName`. */
const nameFromInput = (input: ScimApi.UserInput): string =>
  Option.getOrElse(
    Option.orElse(stringOf(input.displayName), () =>
      Option.orElse(stringOf(input.name?.formatted), () => {
        const joined = joinName(
          input.name?.givenName?.trim() ?? "",
          input.name?.familyName?.trim() ?? "",
        );
        return joined === "" ? Option.none() : Option.some(joined);
      }),
    ),
    () => input.userName.trim(),
  );

/** The email a user resource carries: the primary (else first) `emails[]` value, else a `userName` that is an address. */
const emailFromInput = (input: ScimApi.UserInput): Option.Option<string> => {
  const emails = input.emails ?? [];
  const primary = emails.find((email) => email.primary === true) ?? emails[0];
  const candidate = Option.orElse(stringOf(primary?.value), () =>
    input.userName.includes("@") ? stringOf(input.userName) : Option.none(),
  );
  return Option.map(candidate, (email) => email.toLowerCase());
};

// ---- PATCH interpretation -------------------------------------------------------------------------

/** What a PATCH body asks to change on a user, after normalization. */
interface UserChanges {
  readonly active: Option.Option<boolean>;
  readonly userName: Option.Option<string>;
  readonly displayName: Option.Option<string>;
  readonly givenName: Option.Option<string>;
  readonly familyName: Option.Option<string>;
  /** `Some(None)` clears it. */
  readonly externalId: Option.Option<Option.Option<string>>;
}

const noChanges: UserChanges = {
  active: Option.none(),
  userName: Option.none(),
  displayName: Option.none(),
  givenName: Option.none(),
  familyName: Option.none(),
  externalId: Option.none(),
};

/** Folds one `{ attribute: value }` assignment into `changes`. Attributes this plugin does not manage are ignored (IdPs send many). */
const assign = (changes: UserChanges, attribute: string, value: unknown): UserChanges => {
  switch (attribute.toLowerCase()) {
    case "active":
      return { ...changes, active: Option.orElse(coerceBoolean(value), () => changes.active) };
    case "username":
      return { ...changes, userName: stringOf(value) };
    case "displayname":
      return { ...changes, displayName: stringOf(value) };
    case "name.givenname":
      return { ...changes, givenName: stringOf(value) };
    case "name.familyname":
      return { ...changes, familyName: stringOf(value) };
    case "name.formatted":
      return { ...changes, displayName: stringOf(value) };
    case "name":
      return isRecord(value)
        ? assign(
            assign(
              assign(changes, "name.givenName", value["givenName"]),
              "name.familyName",
              value["familyName"],
            ),
            "name.formatted",
            value["formatted"],
          )
        : changes;
    case "externalid":
      return { ...changes, externalId: Option.some(stringOf(value)) };
    default:
      return changes;
  }
};

const interpretUserPatch = (
  patch: ScimApi.PatchRequest,
): Effect.Effect<UserChanges, ScimApi.ScimBadRequest> =>
  Effect.gen(function* () {
    let changes = noChanges;
    for (const operation of patch.Operations) {
      const op = operation.op.trim().toLowerCase();
      if (op !== "add" && op !== "replace" && op !== "remove") {
        return yield* ScimApi.badRequest(`Unknown patch op "${operation.op}"`, "invalidSyntax");
      }
      if (operation.path === undefined || operation.path.trim() === "") {
        // No path: `value` is an object of attributes (Okta's `{ "active": false }` form).
        if (op !== "remove" && isRecord(operation.value)) {
          for (const [attribute, value] of Object.entries(operation.value)) {
            changes = assign(changes, attribute, value);
          }
        }
        continue;
      }
      if (op === "remove") {
        // The only removable attribute this plugin manages is the external id.
        if (operation.path.trim().toLowerCase() === "externalid") {
          changes = { ...changes, externalId: Option.some(Option.none()) };
        }
        continue;
      }
      changes = assign(changes, operation.path.trim(), operation.value);
    }
    return changes;
  });

// ---- Group PATCH/PUT interpretation (pure; BEH-EA-251) ---------------------------------------------

/** The longest group name accepted (create, PUT and PATCH alike). */
const MAX_GROUP_NAME = 255;

/** One roster operation of a request, in order; `settleRoster` folds them over the members provisioned now. */
type RosterStep = Data.TaggedEnum<{
  Replace: { readonly ids: ReadonlyArray<string> };
  Add: { readonly ids: ReadonlyArray<string> };
  Remove: { readonly ids: ReadonlyArray<string> };
  Clear: {};
}>;
const RosterStep = Data.taggedEnum<RosterStep>();

/** What a PATCH or PUT body asks to change on a group, after normalization and validation. */
interface GroupChanges {
  readonly displayName: Option.Option<string>;
  /** `Some(None)` clears it. */
  readonly externalId: Option.Option<Option.Option<string>>;
  readonly roster: ReadonlyArray<RosterStep>;
}

const invalidGroupName = () =>
  ScimApi.badRequest(`displayName is required (at most ${MAX_GROUP_NAME} characters)`);

/** Member ids named by an operation's `value` (`[{ value }]`, `{ value }`) or by a `members[value eq "id"]` path. */
const memberIdsOf = (operation: {
  readonly path?: string | undefined;
  readonly value?: unknown;
}): ReadonlyArray<string> => {
  const fromPath = /members\[\s*value\s+eq\s+"([^"]+)"\s*\]/i.exec(operation.path ?? "")?.[1];
  if (fromPath !== undefined) return [fromPath];
  const values = Array.isArray(operation.value) ? operation.value : [operation.value];
  return values.flatMap((entry) =>
    isRecord(entry) && typeof entry["value"] === "string" ? [entry["value"]] : [],
  );
};

const interpretGroupPatch = (
  patch: ScimApi.PatchRequest,
): Effect.Effect<GroupChanges, ScimApi.ScimBadRequest> =>
  Effect.gen(function* () {
    let displayName = Option.none<string>();
    let externalId = Option.none<Option.Option<string>>();
    const roster: Array<RosterStep> = [];
    const apply = Effect.fnUntraced(function* (op: string, path: string, value: unknown) {
      const attribute = path.toLowerCase();
      if (attribute === "displayname") {
        const name = stringOf(value);
        if (Option.isNone(name) || op === "remove") {
          return yield* ScimApi.badRequest("displayName cannot be empty");
        }
        if (name.value.length > MAX_GROUP_NAME) return yield* invalidGroupName();
        displayName = name;
      } else if (attribute === "externalid") {
        externalId = Option.some(op === "remove" ? Option.none() : stringOf(value));
      } else if (attribute.startsWith("members")) {
        const ids = memberIdsOf({ path, value });
        const filtered = /members\[/i.test(path);
        if (op === "replace" && !filtered) roster.push(RosterStep.Replace({ ids }));
        else if (op === "add") roster.push(RosterStep.Add({ ids }));
        else if (op === "remove") {
          roster.push(
            ids.length === 0 && !filtered ? RosterStep.Clear() : RosterStep.Remove({ ids }),
          );
        }
      }
    });
    for (const operation of patch.Operations) {
      const op = operation.op.trim().toLowerCase();
      if (op !== "add" && op !== "replace" && op !== "remove") {
        return yield* ScimApi.badRequest(`Unknown patch op "${operation.op}"`, "invalidSyntax");
      }
      const path = (operation.path ?? "").trim();
      if (path !== "") {
        yield* apply(op, path, operation.value);
      } else if (isRecord(operation.value)) {
        // No path: `value` is an object of attributes (each is applied as if it were a path). A pathless
        // `remove` can only mean the roster.
        for (const [attribute, value] of Object.entries(operation.value)) {
          if (op === "remove" && attribute.toLowerCase() !== "members") continue;
          yield* apply(op, attribute, value);
        }
      }
    }
    return { displayName, externalId, roster } satisfies GroupChanges;
  });

/** PUT: the name and the roster are replaced; an absent `externalId` clears it. */
const groupReplacement = (
  input: ScimApi.GroupInput,
): Effect.Effect<GroupChanges, ScimApi.ScimBadRequest> => {
  const displayName = input.displayName.trim();
  if (displayName === "" || displayName.length > MAX_GROUP_NAME) return invalidGroupName();
  return Effect.succeed({
    displayName: Option.some(displayName),
    externalId: Option.some(stringOf(input.externalId)),
    roster: [RosterStep.Replace({ ids: (input.members ?? []).map((member) => member.value) })],
  });
};

/** Every id an Add or Replace step names: each must be provisioned and a member before any write. */
const namedMembers = (changes: GroupChanges): ReadonlyArray<string> => [
  ...new Set(
    changes.roster.flatMap((step) =>
      step._tag === "Replace" || step._tag === "Add" ? step.ids : [],
    ),
  ),
];

/** Folds the steps over the members provisioned now: the net change, so one roster call. */
const settleRoster = (steps: ReadonlyArray<RosterStep>, current: ReadonlyArray<string>) => {
  let final = new Set(current);
  for (const step of steps) {
    switch (step._tag) {
      case "Replace":
        final = new Set(step.ids);
        break;
      case "Add":
        step.ids.forEach((id) => final.add(id));
        break;
      case "Remove":
        step.ids.forEach((id) => final.delete(id));
        break;
      case "Clear":
        final = new Set();
        break;
    }
  }
  return {
    add: [...final].filter((id) => !current.includes(id)),
    remove: current.filter((id) => !final.has(id)),
  };
};

// ---- the plugin ------------------------------------------------------------------------------------

const scimMigrations: Migrations.Migrations = [
  {
    name: "create_scim_connection",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE scim_connection (
            id TEXT PRIMARY KEY,
            "organizationId" TEXT NOT NULL,
            name TEXT NOT NULL,
            "tokenHash" TEXT NOT NULL UNIQUE,
            "createdAt" TIMESTAMPTZ NOT NULL,
            "revokedAt" TIMESTAMPTZ
          )`,
        sqlite: () => sql`
          CREATE TABLE scim_connection (
            id TEXT PRIMARY KEY,
            "organizationId" TEXT NOT NULL,
            name TEXT NOT NULL,
            "tokenHash" TEXT NOT NULL UNIQUE,
            "createdAt" TEXT NOT NULL,
            "revokedAt" TEXT
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
      yield* sql`CREATE INDEX scim_connection_organization_id ON scim_connection("organizationId")`;
    }),
  },
  {
    // `name` (a user's directory `userName`) and `externalId` are each unique per connection and
    // kind; both are nullable, and a NULL never collides. Named unique indexes, so a violation
    // says which rule it broke.
    name: "create_scim_resource",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE scim_resource (
            "scimConnectionId" TEXT NOT NULL,
            kind TEXT NOT NULL,
            "resourceId" TEXT NOT NULL,
            name TEXT,
            "externalId" TEXT,
            "createdAt" TIMESTAMPTZ NOT NULL,
            "updatedAt" TIMESTAMPTZ NOT NULL,
            PRIMARY KEY ("scimConnectionId", kind, "resourceId")
          )`,
        sqlite: () => sql`
          CREATE TABLE scim_resource (
            "scimConnectionId" TEXT NOT NULL,
            kind TEXT NOT NULL,
            "resourceId" TEXT NOT NULL,
            name TEXT,
            "externalId" TEXT,
            "createdAt" TEXT NOT NULL,
            "updatedAt" TEXT NOT NULL,
            PRIMARY KEY ("scimConnectionId", kind, "resourceId")
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
      yield* sql`CREATE UNIQUE INDEX scim_resource_name_unique ON scim_resource("scimConnectionId", kind, name)`;
      yield* sql`CREATE UNIQUE INDEX scim_resource_external_id_unique ON scim_resource("scimConnectionId", kind, "externalId")`;
    }),
  },
  {
    // ADR-EA-031: erasure and export look a user up across every connection.
    name: "index_scim_resource_by_resource",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`CREATE INDEX scim_resource_by_resource ON scim_resource(kind, "resourceId")`;
    }),
  },
];

/** The erasure cascade drops a user's link from every directory connection, in every organization. */
const erasureGrant = TenantScoped.crossTenant(
  "scim erasure (ADR-EA-031): deleting a user drops their link from every connection",
);
/** The data-subject export lists every connection that provisioned the person. */
const exportGrant = TenantScoped.crossTenant(
  "scim export (ADR-EA-031): the connections that provisioned the person, across organizations",
);

/**
 * ADR-EA-031/CSG-001: this plugin's part of `AccountErasure.eraseAccount`. A `scim_resource` user
 * row holds the directory's `userName` (usually the email) and `externalId`; it goes with the user,
 * whoever started the erasure, inside the erasure's transaction.
 */
export const scimErasure = Erasure.contribute({
  id: "scim",
  make: Effect.gen(function* () {
    const records = yield* ScimRecords.ScimRecords;
    return (subject: Erasure.ErasureSubject) =>
      records.unlinkResource(erasureGrant, "User", subject.userId);
  }),
});

/**
 * Plan 04 (F7): an organization's deletion removes its directory connections and their mappings, in the
 * deletion's own transaction. Without it, `scim_connection` and `scim_resource` rows outlived the organization.
 */
export const scimOrganizationDeletion = OrganizationDeletion.contribute({
  id: "scim",
  make: Effect.gen(function* () {
    const records = yield* ScimRecords.ScimRecords;
    return { inTransaction: records.removeAllForOrganization };
  }),
});

/** CSG-005: which directory connections provisioned the person, under which userName/externalId. */
export const scimExport = DataExport.contribute({
  id: "scim",
  make: Effect.gen(function* () {
    const records = yield* ScimRecords.ScimRecords;
    return (subject: DataExport.DataExportSubject) =>
      records.linksOfResource(exportGrant, "User", subject.userId).pipe(
        Effect.map((links) => ({
          provisionedBy: links.map((link) => ({
            connectionId: link.connectionId,
            userName: Option.getOrNull(link.name),
            externalId: Option.getOrNull(link.externalId),
            createdAt: DateTime.formatIso(link.createdAt),
          })),
        })),
      );
  }),
});

/** Named so the class's inferred `layer` type can be emitted (TS2883 needs the namespace of the absorbed connection store's requirement in scope). */
export type ConnectionStoreRequirement = OrganizationDirectory.OrganizationDirectory;

/** Named so the plugin layer's inferred type can be emitted (TS2883 needs the `OrganizationLiveGate` namespace in scope). */
export type ConnectionLiveGate = OrganizationLiveGate.OrganizationLiveGate;

export class Scim extends AuthPlugin.Service<Scim, ScimShape>()("scim", {
  apiVersion: 1,
  contract: ScimApi.ScimApi,
  tables: {
    scim_connection: AuthPlugin.Table.keyed("organizationId"),
    scim_resource: AuthPlugin.Table.derived("scim_connection", "scimConnectionId"),
  },
  migrations: scimMigrations,
  // ADR-EA-049: the events this plugin publishes, defined in `ScimEvents.ts`.
  events: ScimEvents.events,
  // Plan 08 (BEH-EA-T4): the connection and resource-link store, memory and SQL, matched.
  records: ScimRecords.records,
  config: [ConfigDescriptor.make(ScimConfigScoped)],
}) {
  static readonly layer = AuthPlugin.layer(Scim, {
    ports: [SqlTransaction.SqlTransaction],
    dependsOn: [Organization.Organization],
    contributes: Layer.mergeAll(scimErasure, scimExport, scimOrganizationDeletion),
    handlers: HttpApiBuilder.group(
      ScimApi.ScimApi,
      "scim",
      Effect.fnUntraced(function* (handlers) {
        const scim = yield* Scim;
        const settings = yield* yield* Tenant.inForce(ScimConfigScoped);
        return handlers.handleAll({
          // P20a: the page-size ceiling the document advertises is the one the list handlers enforce.
          serviceProviderConfig: () =>
            Effect.succeed({
              ...serviceProviderConfig,
              filter: { ...serviceProviderConfig.filter, maxResults: settings.maxResults },
            }),
          resourceTypes: () => Effect.succeed(resourceTypes),
          schemas: () => Effect.succeed(schemaDescriptions),
          listUsers: Effect.fnUntraced(function* ({ query }: { query: ScimApi.ListQuery }) {
            return yield* scim
              .listUsers(yield* ScimApi.CurrentScimConnection, query)
              .pipe(Effect.catchTag("StoreUnavailable", outage));
          }),
          createUser: Effect.fnUntraced(function* ({ payload }: { payload: ScimApi.UserInput }) {
            return yield* scim
              .createUser(yield* ScimApi.CurrentScimConnection, payload)
              .pipe(Effect.catchTag("StoreUnavailable", outage));
          }),
          getUser: Effect.fnUntraced(function* ({ params }: { params: ScimApi.IdParams }) {
            return yield* scim
              .getUser(yield* ScimApi.CurrentScimConnection, params.id)
              .pipe(Effect.catchTag("StoreUnavailable", outage));
          }),
          replaceUser: Effect.fnUntraced(function* ({
            params,
            payload,
          }: {
            params: ScimApi.IdParams;
            payload: ScimApi.UserInput;
          }) {
            return yield* scim
              .replaceUser(yield* ScimApi.CurrentScimConnection, params.id, payload)
              .pipe(Effect.catchTag("StoreUnavailable", outage));
          }),
          patchUser: Effect.fnUntraced(function* ({
            params,
            payload,
          }: {
            params: ScimApi.IdParams;
            payload: ScimApi.PatchRequest;
          }) {
            return yield* scim
              .patchUser(yield* ScimApi.CurrentScimConnection, params.id, payload)
              .pipe(Effect.catchTag("StoreUnavailable", outage));
          }),
          deleteUser: Effect.fnUntraced(function* ({ params }: { params: ScimApi.IdParams }) {
            yield* scim
              .deleteUser(yield* ScimApi.CurrentScimConnection, params.id)
              .pipe(Effect.catchTag("StoreUnavailable", outage));
          }),
          listGroups: Effect.fnUntraced(function* ({ query }: { query: ScimApi.ListQuery }) {
            return yield* scim
              .listGroups(yield* ScimApi.CurrentScimConnection, query)
              .pipe(Effect.catchTag("StoreUnavailable", outage));
          }),
          createGroup: Effect.fnUntraced(function* ({ payload }: { payload: ScimApi.GroupInput }) {
            return yield* scim
              .createGroup(yield* ScimApi.CurrentScimConnection, payload)
              .pipe(Effect.catchTag("StoreUnavailable", outage));
          }),
          getGroup: Effect.fnUntraced(function* ({ params }: { params: ScimApi.IdParams }) {
            return yield* scim
              .getGroup(yield* ScimApi.CurrentScimConnection, params.id)
              .pipe(Effect.catchTag("StoreUnavailable", outage));
          }),
          replaceGroup: Effect.fnUntraced(function* ({
            params,
            payload,
          }: {
            params: ScimApi.IdParams;
            payload: ScimApi.GroupInput;
          }) {
            return yield* scim
              .replaceGroup(yield* ScimApi.CurrentScimConnection, params.id, payload)
              .pipe(Effect.catchTag("StoreUnavailable", outage));
          }),
          patchGroup: Effect.fnUntraced(function* ({
            params,
            payload,
          }: {
            params: ScimApi.IdParams;
            payload: ScimApi.PatchRequest;
          }) {
            return yield* scim
              .patchGroup(yield* ScimApi.CurrentScimConnection, params.id, payload)
              .pipe(Effect.catchTag("StoreUnavailable", outage));
          }),
          deleteGroup: Effect.fnUntraced(function* ({ params }: { params: ScimApi.IdParams }) {
            yield* scim
              .deleteGroup(yield* ScimApi.CurrentScimConnection, params.id)
              .pipe(Effect.catchTag("StoreUnavailable", outage));
          }),
        });
      }),
    ),
    make: Effect.gen(function* () {
      const events = yield* AuthEvents.AuthEvents;
      const users = yield* Users.Users;
      const creation = yield* SignUp.make;
      const sessions = yield* Sessions.Sessions;
      const erasure = yield* Erasure.AccountErasure;
      const memberSystem = yield* OrganizationMembers.OrganizationMembers;
      const records = yield* ScimRecords.ScimRecords;
      // ADR-EA-040: Groups are organization teams, reached through the exposed system module.
      const teams = yield* OrganizationTeams.OrganizationTeams;
      const cfg = yield* yield* Tenant.inForce(ScimConfigScoped);
      // Yielded here, not in an operation: a dependency yielded per call would leak into the HTTP builder's requirements.
      const sqlTransaction = yield* SqlTransaction.SqlTransaction;

      /** One unit of work: a failure rolls every write back (SQL); a failed COMMIT is a 503 (ADR-EA-028). */
      const atomically = <A, E, R>(operation: string, effect: Effect.Effect<A, E, R>) =>
        sqlTransaction
          .withTransaction(effect)
          .pipe(Effect.catchTag("SqlError", Errors.storeUnavailable(`Scim.${operation}`)));

      const locate = (kind: "Users" | "Groups", id: string): string =>
        `${Option.getOrElse(cfg.baseUrl, () => "")}/scim/v2/${kind}/${id}`;

      // ---- resources --------------------------------------------------------------------------

      const userResource = (
        user: Users.UserRecord,
        link: ScimRecords.ResourceLink,
      ): ScimApi.UserResource => {
        const email = Users.emailOf(user);
        return {
          schemas: [ScimApi.USER_SCHEMA],
          id: user.id,
          ...Option.match(link.externalId, {
            onNone: () => ({}),
            onSome: (externalId) => ({ externalId }),
          }),
          userName: Option.getOrElse(link.name, () => Option.getOrElse(email, () => user.id)),
          name: { formatted: user.name },
          displayName: user.name,
          ...Option.match(email, {
            onNone: () => ({}),
            onSome: (value) => ({ emails: [{ value, primary: true }] }),
          }),
          active: user.status === "active",
          meta: {
            resourceType: "User",
            created: DateTime.formatIso(user.createdAt),
            lastModified: DateTime.formatIso(user.updatedAt),
            location: locate("Users", user.id),
          },
        };
      };

      /** The link and the user it names, for a connection's own user `id`; anything else is `404`. */
      const ownedUser = Effect.fnUntraced(function* (connection: Connection, id: string) {
        const link = yield* records.find(connection.id, "User", id);
        if (Option.isNone(link)) return yield* ScimApi.notFound(`User ${id} not found`);
        const user = yield* users.findById(Users.UserId(id)).pipe(
          Effect.catchTag("UserNotFound", () =>
            // The user was erased elsewhere: the mapping is stale, so drop it and report not found.
            records
              .unlink(connection.id, "User", id)
              .pipe(Effect.andThen(Effect.fail(ScimApi.notFound(`User ${id} not found`)))),
          ),
        );
        return { link: link.value, user };
      });

      /** The directory connection that acts on organization state (it reaches every hook input). */
      const actorOf = (connection: Connection) => OrganizationActor.directory(connection.id);

      const membershipAdded = (connection: Connection, userId: Users.UserId) =>
        memberSystem
          .add(actorOf(connection), {
            organizationId: connection.organizationId,
            userId,
            role: [cfg.memberRole],
            // The deployment configured this directory's member role: nothing bounds it.
            bound: OrganizationActor.Bound.Unbounded(),
          })
          .pipe(
            // Already a member (a re-provision): fine, the goal state holds.
            Effect.catchTag("AlreadyMember", () => Effect.void),
            Effect.asVoid,
          );

      // ---- lifecycle ---------------------------------------------------------------------------

      /** A user this code just read or wrote is gone: nothing a directory can cause, so a defect rather than a 404. */
      const userVanished = () =>
        Defects.invariantViolation(
          "scim.userVanished",
          "awthaq: a provisioned user vanished mid-request",
        );

      /**
       * BEH-EA-250: `active` is suspension. Deactivating suspends and ends every session; reactivating
       * lifts only a suspension this connection made. Returns the user as it stands afterwards.
       */
      const applyActive = (connection: Connection, user: Users.UserRecord, active: boolean) =>
        atomically(
          "applyActive",
          Effect.gen(function* () {
            const marker = suspensionMarker(connection.id);
            if (!active && user.status === "active") {
              const suspended = yield* users
                .setStatus(user.id, "suspended", { reason: marker })
                .pipe(Effect.catchTag("UserNotFound", userVanished));
              yield* sessions.revokeAll(user.id, "suspended");
              yield* events.emit(ScimEvents.ScimUserDeactivatedEvent, {
                connectionId: connection.id,
                organizationId: connection.organizationId,
                userId: user.id,
              });
              return suspended;
            }
            if (
              active &&
              user.status === "suspended" &&
              Option.getOrNull(user.statusReason) === marker
            ) {
              const reactivated = yield* users
                .setStatus(user.id, "active")
                .pipe(Effect.catchTag("UserNotFound", userVanished));
              yield* events.emit(ScimEvents.ScimUserReactivatedEvent, {
                connectionId: connection.id,
                organizationId: connection.organizationId,
                userId: user.id,
              });
              return reactivated;
            }
            return user;
          }),
        );

      // ---- Users ------------------------------------------------------------------------------------

      const listUsers: ScimShape["listUsers"] = Effect.fnUntraced(function* (connection, query) {
        const filter = yield* parseEqFilter(query.filter, ["userName", "externalId"]);
        const { startIndex, count, offset } = paging(query, cfg.maxResults);
        const { items, total } = yield* Option.match(filter, {
          onNone: () => records.list(connection.id, "User", { offset, limit: count }),
          onSome: ({ attribute, value }) =>
            (attribute === "userName"
              ? records.findByName(connection.id, "User", value)
              : records.findByExternalId(connection.id, "User", value)
            ).pipe(
              Effect.map((found) => {
                const all = Option.toArray(found);
                return { items: all.slice(offset, offset + count), total: all.length };
              }),
            ),
        });
        const resources = yield* Effect.forEach(items, (link) =>
          users.findById(Users.UserId(link.resourceId)).pipe(
            Effect.map((user) => Option.some(userResource(user, link))),
            Effect.catchTag("UserNotFound", () => Effect.succeedNone),
          ),
        );
        return {
          schemas: [ScimApi.LIST_SCHEMA],
          totalResults: total,
          startIndex,
          itemsPerPage: items.length,
          Resources: resources.flatMap((resource) => Option.toArray(resource)),
        };
      });

      const createUser: ScimShape["createUser"] = Effect.fnUntraced(function* (connection, input) {
        const userName = input.userName.trim();
        if (userName === "" || userName.length > 320) {
          return yield* ScimApi.badRequest("userName is required (at most 320 characters)");
        }
        const wantActive = input.active ?? true;

        // A repeat POST converges: the same externalId (or userName) already provisioned by this
        // connection is returned, reactivated if the directory now wants it active.
        const existingByExternal =
          input.externalId === undefined || input.externalId.trim() === ""
            ? Option.none<ScimRecords.ResourceLink>()
            : yield* records.findByExternalId(connection.id, "User", input.externalId.trim());
        if (Option.isSome(existingByExternal)) {
          const owned = yield* ownedUser(connection, existingByExternal.value.resourceId).pipe(
            Effect.catchTag("ScimNotFound", () =>
              Effect.fail(
                ScimApi.conflict(`externalId ${input.externalId ?? ""} is already provisioned`),
              ),
            ),
          );
          const settled = yield* applyActive(connection, owned.user, wantActive);
          return userResource(settled, owned.link);
        }
        if (Option.isSome(yield* records.findByName(connection.id, "User", userName))) {
          return yield* ScimApi.conflict(`userName ${userName} is already provisioned`);
        }

        const email = emailFromInput(input);
        // ADR-EA-023 Decision 5: never adopt an existing account.
        if (Option.isSome(email) && Option.isSome(yield* users.findByEmail(email.value))) {
          return yield* ScimApi.conflict(`An account for ${email.value} already exists`);
        }
        // ADR-EA-038: the directory's creation is a sign-up like any other, so `BeforeSignUp` can veto it
        // (a directory sync answers 403 with the tap's message) before anything is written, and
        // `auth.user.created`/`AfterSignUp` run after the unit commits. `createWith` abandons the user
        // (invitations untouched) if the mapping or the membership fails, so a failed POST leaves nothing
        // behind (REQ-EA-926) without the delete a legal-hold tap could veto.
        const vetted = yield* creation
          .vet({
            identity: Option.match(email, {
              onNone: () => ({ _tag: "Anonymous" as const }),
              onSome: (value) => ({ _tag: "Email" as const, email: value }),
            }),
            name: nameFromInput(input),
            strategy: `scim:${connection.organizationId}:${connection.id}`,
          })
          .pipe(
            Effect.catchTag("HookAborted", (aborted) =>
              Effect.fail(ScimApi.forbidden(aborted.message)),
            ),
          );
        const { user: created, value: link } = yield* creation
          .createWith(vetted, {}, (user) =>
            Effect.gen(function* () {
              const link = yield* records
                .link({
                  connectionId: connection.id,
                  kind: "User",
                  resourceId: user.id,
                  name: userName,
                  externalId:
                    input.externalId?.trim() === "" ? undefined : input.externalId?.trim(),
                })
                .pipe(
                  Effect.catchTag("ScimLinkConflict", (error) =>
                    Effect.fail(
                      ScimApi.conflict(
                        error.field === "externalId"
                          ? `externalId ${input.externalId ?? ""} is already provisioned`
                          : `userName ${userName} is already provisioned`,
                      ),
                    ),
                  ),
                );
              yield* membershipAdded(connection, user.id).pipe(
                // The link was written above; abandoning the user must not leave the mapping behind.
                Effect.onError(() =>
                  records.unlink(connection.id, "User", user.id).pipe(
                    // Cleanup on an already failing path: an outage here is logged, never allowed to mask that failure.
                    Effect.catch((error) =>
                      Effect.logWarning("awthaq/scim: could not unlink an abandoned user", error),
                    ),
                  ),
                ),
                Effect.catchTags({
                  MembershipLimitReached: () =>
                    Effect.fail(
                      ScimApi.forbidden("The organization's membership limit is reached"),
                    ),
                  HookAborted: (aborted) => Effect.fail(ScimApi.forbidden(aborted.message)),
                  OrganizationNotFound: () =>
                    Effect.fail(ScimApi.forbidden("The organization is not available")),
                  UnknownOrgRole: () =>
                    Effect.fail(ScimApi.forbidden("The configured member role is unknown")),
                  // `Unbounded` has no ceiling to exceed.
                  RolePermissionEscalation: Effect.die,
                }),
              );
              return link;
            }),
          )
          .pipe(
            Effect.catchTag("SignUp/IdentityTaken", (taken) =>
              taken.kind === "Email"
                ? Effect.fail(
                    ScimApi.conflict(
                      `An account for ${Option.getOrElse(email, () => userName)} already exists`,
                    ),
                  )
                : // An `Email` or `Anonymous` identity never carries a phone, and a fresh user links no account.
                  Defects.invariantViolation("scim.signUpConflict", taken.message),
            ),
          );
        const settled = wantActive ? created : yield* applyActive(connection, created, false);
        yield* events.emit(ScimEvents.ScimUserProvisionedEvent, {
          connectionId: connection.id,
          organizationId: connection.organizationId,
          userId: created.id,
        });
        return userResource(settled, link);
      });

      const getUser: ScimShape["getUser"] = (connection, id) =>
        ownedUser(connection, id).pipe(Effect.map(({ user, link }) => userResource(user, link)));

      /** Applies `changes` to an owned user, in the order that leaves a consistent state if a step fails. */
      const applyUserChanges = Effect.fnUntraced(function* (
        connection: Connection,
        owned: { readonly link: ScimRecords.ResourceLink; readonly user: Users.UserRecord },
        changes: UserChanges,
      ) {
        // Immutable identity: the directory may re-send its own userName, never change it.
        if (
          Option.isSome(changes.userName) &&
          changes.userName.value.toLowerCase() !==
            Option.getOrElse(owned.link.name, () => "").toLowerCase()
        ) {
          return yield* ScimApi.badRequest(
            "userName cannot be changed after creation",
            "mutability",
          );
        }
        let link = owned.link;
        if (Option.isSome(changes.externalId)) {
          link = yield* records
            .setExternalId(
              connection.id,
              "User",
              owned.user.id,
              Option.getOrNull(changes.externalId.value),
            )
            .pipe(
              Effect.catchTags({
                ScimLinkConflict: () =>
                  Effect.fail(ScimApi.conflict("externalId is already provisioned")),
                ScimRecordNotFound: () => Effect.fail(ScimApi.notFound()),
              }),
            );
        }
        let user = owned.user;
        const parts = splitName(user.name);
        const nextName = Option.isSome(changes.displayName)
          ? changes.displayName.value
          : Option.isSome(changes.givenName) || Option.isSome(changes.familyName)
            ? joinName(
                Option.getOrElse(changes.givenName, () => parts.given),
                Option.getOrElse(changes.familyName, () => parts.family),
              )
            : user.name;
        if (nextName !== user.name && nextName !== "") {
          user = yield* users
            .updateProfile(user.id, { name: nextName })
            .pipe(Effect.catchTag("UserNotFound", () => Effect.fail(ScimApi.notFound())));
        }
        if (Option.isSome(changes.active)) {
          user = yield* applyActive(connection, user, changes.active.value);
        }
        return { user, link };
      });

      const replaceUser: ScimShape["replaceUser"] = Effect.fnUntraced(
        function* (connection, id, input) {
          const owned = yield* ownedUser(connection, id);
          // PUT replaces the writable attributes: an absent `externalId` clears it.
          const externalId = stringOf(input.externalId);
          const changes: UserChanges = {
            ...noChanges,
            userName: Option.some(input.userName),
            displayName: Option.some(nameFromInput(input)),
            externalId: Option.some(externalId),
            active: Option.fromNullishOr(input.active),
          };
          const { user, link } = yield* atomically(
            "replaceUser",
            applyUserChanges(connection, owned, changes),
          );
          return userResource(user, link);
        },
      );

      const patchUser: ScimShape["patchUser"] = Effect.fnUntraced(
        function* (connection, id, patch) {
          const owned = yield* ownedUser(connection, id);
          const changes = yield* interpretUserPatch(patch);
          const { user, link } = yield* atomically(
            "patchUser",
            applyUserChanges(connection, owned, changes),
          );
          return userResource(user, link);
        },
      );

      const deleteUser: ScimShape["deleteUser"] = Effect.fnUntraced(function* (connection, id) {
        const owned = yield* ownedUser(connection, id);
        if (cfg.deleteBehavior === "erase") {
          // BEH-EA-250 (P20a): the veto is consulted inside `eraseAccount` before anything is touched,
          // so a refused erasure (a legal hold) leaves the sessions, the mapping and the memberships
          // in place. The erasure also removes the mapping (`scimErasure`) and revokes the sessions.
          yield* erasure
            .eraseAccount(
              owned.user.id,
              Erasure.ErasureInitiator.Directory({
                connectionId: connection.id,
                organizationId: connection.organizationId,
              }),
            )
            .pipe(
              Effect.catchTags({
                // Erased by someone else since `ownedUser` read it; their erasure dropped the mapping too.
                UserNotFound: () => Effect.fail(ScimApi.notFound(`User ${id} not found`)),
                // A veto hook (ADR-EA-005 `beforeDelete`) refused the erasure: the directory may not do this.
                HookAborted: (aborted) => Effect.fail(ScimApi.forbidden(aborted.message)),
              }),
            );
          yield* events.emit(ScimEvents.ScimUserDeletedEvent, {
            connectionId: connection.id,
            organizationId: connection.organizationId,
            userId: owned.user.id,
          });
          return;
        }
        yield* applyActive(connection, owned.user, false);
      });

      // ---- Groups (organization teams) --------------------------------------------------------------

      /**
       * What a team operation's refusal means to a directory (BEH-EA-251): a policy refusal (teams off, a quota, a
       * veto, an unavailable organization) is `403`, the last team or a team with children `409`, a missing team
       * `404`, a member who is not the organization's `400`.
       */
      const gateRefusals = {
        TeamsDisabled: () =>
          Effect.fail(ScimApi.forbidden("Teams are not enabled for this organization")),
        OrganizationNotFound: () =>
          Effect.fail(ScimApi.forbidden("The organization is not available")),
        HookAborted: (aborted: { readonly message: string }) =>
          Effect.fail(ScimApi.forbidden(aborted.message)),
      };
      const notAMember = () =>
        Effect.fail(ScimApi.badRequest("Member is not an organization member", "invalidValue"));

      /** A group's team, or `404` (and a stale mapping dropped) when the team was removed elsewhere. */
      const ownedGroup = Effect.fnUntraced(function* (connection: Connection, id: string) {
        const link = yield* records.find(connection.id, "Group", id);
        if (Option.isNone(link)) return yield* ScimApi.notFound(`Group ${id} not found`);
        const team = yield* teams.find(connection.organizationId, id);
        if (Option.isNone(team)) {
          yield* records.unlink(connection.id, "Group", id);
          return yield* ScimApi.notFound(`Group ${id} not found`);
        }
        return { link: link.value, team: team.value };
      });

      /** The team members this connection provisioned — the only ones a directory can see or change. */
      const provisionedMembers = Effect.fnUntraced(function* (
        connection: Connection,
        teamId: string,
      ) {
        // A team removed meanwhile has no members; the caller's own check answers 404.
        const rows = yield* teams
          .members(connection.organizationId, teamId)
          .pipe(Effect.catchTag("TeamNotFound", () => Effect.succeed([])));
        const owned = yield* Effect.filter(rows, (row) =>
          Effect.map(records.find(connection.id, "User", row.userId), Option.isSome),
        );
        return owned.map((row): string => row.userId);
      });

      const groupResource = Effect.fnUntraced(function* (
        connection: Connection,
        owned: { readonly link: ScimRecords.ResourceLink; readonly team: Team },
      ) {
        const memberIds = yield* provisionedMembers(connection, owned.team.id);
        return {
          schemas: [ScimApi.GROUP_SCHEMA],
          id: owned.team.id,
          ...Option.match(owned.link.externalId, {
            onNone: () => ({}),
            onSome: (externalId) => ({ externalId }),
          }),
          displayName: owned.team.name,
          members: memberIds.map((value) => ({ value })),
          meta: {
            resourceType: "Group",
            created: DateTime.formatIso(owned.team.createdAt),
            lastModified: DateTime.formatIso(owned.link.updatedAt),
            location: locate("Groups", owned.team.id),
          },
        } satisfies ScimApi.GroupResource;
      });

      /** Every requested member must be a user this connection provisioned and an organization member. */
      const requireMembers = Effect.fnUntraced(function* (
        connection: Connection,
        userIds: ReadonlyArray<string>,
      ) {
        for (const userId of userIds) {
          const link = yield* records.find(connection.id, "User", userId);
          const membership = Option.isSome(link)
            ? yield* memberSystem.find(connection.organizationId, Users.UserId(userId))
            : Option.none();
          if (Option.isNone(link) || Option.isNone(membership)) {
            return yield* ScimApi.badRequest(
              `Member ${userId} is not a user this connection provisioned`,
              "invalidValue",
            );
          }
        }
      });

      /**
       * One roster change through `OrganizationTeams.applyRoster`: every veto first, the limits against the final
       * count, one transaction, one event and one observe point per user actually changed. Idempotent per user.
       */
      const applyRoster = (
        connection: Connection,
        teamId: string,
        change: {
          readonly add: ReadonlyArray<string>;
          readonly remove: ReadonlyArray<string>;
          readonly name?: string | undefined;
        },
      ) =>
        teams
          .applyRoster(actorOf(connection), {
            organizationId: connection.organizationId,
            teamId,
            add: change.add.map(Users.UserId),
            remove: change.remove.map(Users.UserId),
            name: change.name,
            // The deployment configured this directory: the roster role is not bounded by a caller.
            bound: OrganizationActor.Bound.Unbounded(),
          })
          .pipe(
            Effect.catchTags({
              ...gateRefusals,
              TeamNotFound: () => Effect.fail(ScimApi.notFound()),
              MembershipNotFound: notAMember,
              TeamMemberLimitReached: () =>
                Effect.fail(ScimApi.forbidden("The team's member limit is reached")),
              UnknownTeamRole: Effect.die,
              RolePermissionEscalation: Effect.die,
            }),
            Effect.asVoid,
          );

      /** The team a mapping names, with the mapping; none when the team is gone (skipped, as `listUsers` skips a vanished user). */
      const withTeam = (connection: Connection, link: ScimRecords.ResourceLink) =>
        teams
          .find(connection.organizationId, link.resourceId)
          .pipe(Effect.map(Option.map((team) => ({ link, team }))));

      const listGroups: ScimShape["listGroups"] = Effect.fnUntraced(function* (connection, query) {
        const filter = yield* parseEqFilter(query.filter, ["displayName", "externalId"]);
        const { startIndex, count, offset } = paging(query, cfg.maxResults);
        const { rows, total } = yield* Option.match(filter, {
          onNone: () =>
            records
              .list(connection.id, "Group", { offset, limit: count })
              .pipe(
                Effect.flatMap(({ items, total }) =>
                  Effect.forEach(items, (link) => withTeam(connection, link)).pipe(
                    Effect.map((found) => ({ rows: found.flatMap(Option.toArray), total })),
                  ),
                ),
              ),
          onSome: ({ attribute, value }) =>
            Effect.gen(function* () {
              // Only groups this connection mapped: a same-named team of an administrator or of another connection never appears.
              const links =
                attribute === "externalId"
                  ? Option.toArray(yield* records.findByExternalId(connection.id, "Group", value))
                  : (yield* Effect.forEach(
                      (yield* teams.list(connection.organizationId)).filter(
                        (team) => team.name === value,
                      ),
                      (team) => records.find(connection.id, "Group", team.id),
                    )).flatMap(Option.toArray);
              const found = (yield* Effect.forEach(links, (link) =>
                withTeam(connection, link),
              )).flatMap(Option.toArray);
              return { rows: found.slice(offset, offset + count), total: found.length };
            }),
        });
        const resources = yield* Effect.forEach(rows, (row) => groupResource(connection, row));
        return {
          schemas: [ScimApi.LIST_SCHEMA],
          totalResults: total,
          startIndex,
          itemsPerPage: resources.length,
          Resources: resources,
        };
      });

      const createGroup: ScimShape["createGroup"] = Effect.fnUntraced(
        function* (connection, input) {
          const displayName = input.displayName.trim();
          if (displayName === "" || displayName.length > MAX_GROUP_NAME) {
            return yield* ScimApi.badRequest("displayName is required (at most 255 characters)");
          }
          const externalId = stringOf(input.externalId);
          if (Option.isSome(externalId)) {
            const existing = yield* records.findByExternalId(
              connection.id,
              "Group",
              externalId.value,
            );
            if (Option.isSome(existing)) {
              // A repeat POST converges on the group it already made.
              const owned = yield* ownedGroup(connection, existing.value.resourceId).pipe(
                Effect.catchTag("ScimNotFound", () =>
                  Effect.fail(
                    ScimApi.conflict(`externalId ${externalId.value} is already provisioned`),
                  ),
                ),
              );
              return yield* groupResource(connection, owned);
            }
          }
          const memberIds = (input.members ?? []).map((member) => member.value);
          yield* requireMembers(connection, memberIds);
          // The team, its initial roster and the mapping are one unit (`attach` runs inside the
          // team's transaction), so a link race leaves no team behind, on SQL and in memory.
          const created = yield* teams
            .create(
              actorOf(connection),
              {
                organizationId: connection.organizationId,
                name: displayName,
                initialMembers: memberIds.map(Users.UserId),
              },
              {
                attach: (made) =>
                  records.link({
                    connectionId: connection.id,
                    kind: "Group",
                    resourceId: made.id,
                    externalId: Option.getOrUndefined(externalId),
                  }),
              },
            )
            .pipe(
              Effect.catchTags({
                ...gateRefusals,
                TeamNotFound: Effect.die,
                MembershipNotFound: notAMember,
                TeamLimitReached: () =>
                  Effect.fail(ScimApi.forbidden("The organization's team limit is reached")),
                TeamMemberLimitReached: () =>
                  Effect.fail(ScimApi.forbidden("The team's member limit is reached")),
                ScimLinkConflict: () =>
                  Effect.fail(ScimApi.conflict("externalId is already provisioned")),
              }),
            );
          const team = created.team;
          const link = created.attached;
          if (link === undefined) {
            return yield* Defects.invariantViolation(
              "MissingLink",
              "awthaq: a SCIM group was created without its mapping",
            );
          }
          yield* events.emit(ScimEvents.ScimGroupChangedEvent, {
            connectionId: connection.id,
            organizationId: connection.organizationId,
            teamId: team.id,
            change: "created",
          });
          const fresh = yield* teams.find(connection.organizationId, team.id);
          return yield* groupResource(connection, {
            link,
            team: Option.getOrElse(fresh, () => team),
          });
        },
      );

      const getGroup: ScimShape["getGroup"] = (connection, id) =>
        ownedGroup(connection, id).pipe(
          Effect.flatMap((owned) => groupResource(connection, owned)),
        );

      const groupChanged = (
        connection: Connection,
        teamId: string,
        change: "updated" | "deleted",
      ) =>
        events.emit(ScimEvents.ScimGroupChangedEvent, {
          connectionId: connection.id,
          organizationId: connection.organizationId,
          teamId,
          change,
        });

      const renameGroup = (connection: Connection, team: Team, displayName: string) =>
        displayName === team.name
          ? Effect.succeed(team)
          : teams
              .rename(actorOf(connection), {
                organizationId: connection.organizationId,
                teamId: team.id,
                name: displayName,
              })
              .pipe(
                Effect.catchTags({
                  ...gateRefusals,
                  TeamNotFound: () => Effect.fail(ScimApi.notFound()),
                }),
              );

      /**
       * PUT and PATCH share one vet-then-apply sequence. Every refusal that needs no write comes first (a memory
       * backend cannot roll back); then, in one unit: the roster (its refusals are the likeliest, and
       * `applyRoster` vets before it writes), the name, the mapping (its only refusal is pre-read here). When the roster
       * changes, the rename rides in `applyRoster` so its veto runs before the gate and no veto runs under it (LIVE-04).
       */
      const applyGroupChanges = Effect.fnUntraced(function* (
        operation: string,
        connection: Connection,
        owned: { readonly team: Team; readonly link: ScimRecords.ResourceLink },
        changes: GroupChanges,
      ) {
        yield* requireMembers(connection, namedMembers(changes));
        const wanted = Option.flatten(changes.externalId);
        if (Option.isSome(wanted)) {
          const holder = yield* records.findByExternalId(connection.id, "Group", wanted.value);
          if (Option.isSome(holder) && holder.value.resourceId !== owned.team.id) {
            return yield* Effect.fail(ScimApi.conflict("externalId is already provisioned"));
          }
        }
        return yield* atomically(
          operation,
          Effect.gen(function* () {
            const id = owned.team.id;
            const roster = settleRoster(changes.roster, yield* provisionedMembers(connection, id));
            const renameTo = Option.filter(changes.displayName, (name) => name !== owned.team.name);
            const team =
              roster.add.length > 0 || roster.remove.length > 0
                ? yield* applyRoster(connection, id, {
                    ...roster,
                    name: Option.getOrUndefined(renameTo),
                  }).pipe(
                    Effect.flatMap(() =>
                      Option.isNone(renameTo)
                        ? Effect.succeed(owned.team)
                        : teams.find(connection.organizationId, id).pipe(
                            Effect.flatMap(
                              Option.match({
                                onNone: () => Effect.fail(ScimApi.notFound()),
                                onSome: Effect.succeed,
                              }),
                            ),
                          ),
                    ),
                  )
                : yield* Option.match(renameTo, {
                    onNone: () => Effect.succeed(owned.team),
                    onSome: (name) => renameGroup(connection, owned.team, name),
                  });
            const link = yield* Option.match(changes.externalId, {
              onNone: () => Effect.succeed(owned.link),
              onSome: (externalId) =>
                records
                  .setExternalId(connection.id, "Group", id, Option.getOrNull(externalId))
                  .pipe(
                    Effect.catchTags({
                      ScimLinkConflict: () =>
                        Effect.fail(ScimApi.conflict("externalId is already provisioned")),
                      ScimRecordNotFound: () => Effect.fail(ScimApi.notFound()),
                    }),
                  ),
            });
            yield* groupChanged(connection, id, "updated");
            return { link, team };
          }),
        );
      });

      const replaceGroup: ScimShape["replaceGroup"] = Effect.fnUntraced(
        function* (connection, id, input) {
          const owned = yield* ownedGroup(connection, id);
          const changes = yield* groupReplacement(input);
          return yield* groupResource(
            connection,
            yield* applyGroupChanges("replaceGroup", connection, owned, changes),
          );
        },
      );

      const patchGroup: ScimShape["patchGroup"] = Effect.fnUntraced(
        function* (connection, id, patch) {
          const owned = yield* ownedGroup(connection, id);
          const changes = yield* interpretGroupPatch(patch);
          return yield* groupResource(
            connection,
            yield* applyGroupChanges("patchGroup", connection, owned, changes),
          );
        },
      );

      const deleteGroup: ScimShape["deleteGroup"] = Effect.fnUntraced(function* (connection, id) {
        yield* ownedGroup(connection, id);
        // The last-team rule, the veto, the transaction (team, memberships, every session's active
        // team) and the events are `OrganizationTeams`'; the mapping goes in the same transaction.
        yield* teams
          .remove(
            actorOf(connection),
            { organizationId: connection.organizationId, teamId: id },
            { attach: () => records.unlink(connection.id, "Group", id) },
          )
          .pipe(
            Effect.catchTags({
              ...gateRefusals,
              // Removed elsewhere meanwhile: the delete converges.
              TeamNotFound: () => records.unlink(connection.id, "Group", id),
              LastTeamCannotBeRemoved: () =>
                Effect.fail(ScimApi.conflict("The organization's last team cannot be removed")),
              TeamHasChildren: () =>
                Effect.fail(
                  ScimApi.conflict("The group still has child teams; remove or move them first"),
                ),
            }),
          );
        yield* groupChanged(connection, id, "deleted");
      });

      return Scim.of({
        listUsers,
        createUser,
        getUser,
        replaceUser,
        patchUser,
        deleteUser,
        listGroups,
        createGroup,
        getGroup,
        replaceGroup,
        patchGroup,
        deleteGroup,
      });
    }),
  }).pipe(
    // Plan 08 (Q1): the bearer authentication the plugin's group declares (`ScimAuthentication`, plugin-owned
    // middleware) and the connection store it reads are always required and built over `ScimRecords`, so they
    // ship with the plugin instead of in every host's graph. Both stay in the output.
    Layer.provideMerge(
      ScimConnections.ScimAuthenticationLive.pipe(Layer.provideMerge(ScimConnections.layerStore)),
    ),
  );
}

// ---- discovery documents -----------------------------------------------------------------------

const serviceProviderConfig: typeof ScimApi.ServiceProviderConfig.Type = {
  schemas: [ScimApi.SERVICE_PROVIDER_CONFIG_SCHEMA],
  patch: { supported: true },
  bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
  filter: { supported: true, maxResults: 200 },
  changePassword: { supported: false },
  sort: { supported: false },
  etag: { supported: false },
  authenticationSchemes: [
    {
      type: "oauthbearertoken",
      name: "Bearer token",
      description: "A long-lived bearer token issued for this connection.",
      primary: true,
    },
  ],
};

const resourceTypes: ReadonlyArray<typeof ScimApi.ResourceTypeDescription.Type> = [
  {
    schemas: [ScimApi.RESOURCE_TYPE_SCHEMA],
    id: "User",
    name: "User",
    endpoint: "/Users",
    schema: ScimApi.USER_SCHEMA,
  },
  {
    schemas: [ScimApi.RESOURCE_TYPE_SCHEMA],
    id: "Group",
    name: "Group",
    endpoint: "/Groups",
    schema: ScimApi.GROUP_SCHEMA,
  },
];

const schemaDescriptions: ReadonlyArray<typeof ScimApi.SchemaDescription.Type> = [
  {
    schemas: [ScimApi.SCHEMA_SCHEMA],
    id: ScimApi.USER_SCHEMA,
    name: "User",
    description:
      "A user this connection provisioned: userName (immutable), name, displayName, emails, active, externalId.",
  },
  {
    schemas: [ScimApi.SCHEMA_SCHEMA],
    id: ScimApi.GROUP_SCHEMA,
    name: "Group",
    description:
      "An organization team: displayName, members (the users this connection provisioned), externalId.",
  },
];

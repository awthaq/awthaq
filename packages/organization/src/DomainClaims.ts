// @awthaq/organization — DomainClaims
//
// Plan 10 item 7 (BEH-EA-317): one email domain belongs to one organization, whatever protocol routes it.
// Before phase 10 each protocol's own domain table was unique only within itself, so organization B could claim
// `acme.com` over SAML while the real Acme routes it over OIDC, and `Sso.discover` (default `preferred: "saml"`)
// would send every `@acme.com` sign-in to B's IdP. Since then `organization_domain_claim`, keyed (domain, protocol),
// is the one index of email routes: one owner organization per domain, one connection per protocol, read through
// `OrganizationConnectionLifecycle` (`routes`, `domainsOf`). This store is the one place a connection's domains are
// claimed. The rule:
//
//   - a domain has at most one *owner organization*; another organization claiming it is `DomainClaimTaken`;
//   - the owner may route it over both protocols, and over several connections (`Sso.preferred` picks), but one
//     protocol routes it to one connection within the organization (DOM-01): a second is `DomainClaimTaken`;
//   - a claim lives and dies with its connection (`release`), and with its organization.
//
// Domains are still asserted, not verified (no DNS proof); this is the place a `verifiedAt` column would go.
//
// Two tables: `organization_domain_claim` (one row per connection and domain, so a release knows what is
// left) and `organization_domain_owner` (one row per domain). The owner table's primary key is what makes a
// first claim atomic on every database: two organizations racing for the same unclaimed domain cannot both
// insert its owner row.
//
// Every statement reads across organizations by nature (that is the rule), so the module presents one
// `CrossTenant` witness for the claim read; the writes are keyed by the claiming organization.
// The claim unit is owned by `OrganizationConnectionLifecycle`, which runs the claim and the connection write
// in one `SqlTransaction` (a refused claim rolls the write back) and compensates on the memory twin, which is
// atomic per `Ref` but has no transaction. This store only claims, releases and releases-all.
//
// Claim, release and release-all are serialised per organization by an advisory lock (`SqlStore.atomically`,
// key `organization_domain_claim:org:<organizationId>`, Postgres only; SQLite has one writer). With claims-first
// ordering in the connection lifecycle that removes the update-versus-remove deadlock and the orphan; owner rows
// are inserted in sorted order, so two organizations claiming the same domains in opposite order never wait on
// each other's owner rows either.

import { SqlStore, StoreFailure, TenantScoped } from "@awthaq/sql";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

/** Another organization already owns this email domain. */
export class DomainClaimTaken extends Data.TaggedError("DomainClaimTaken")<{
  readonly domain: string;
}> {}

export interface DomainClaim {
  readonly organizationId: string;
  /** Which protocol routes the domain: `"oauth"` (OIDC and OAuth2 connections) or `"saml"`. A plugin adding another names its own. */
  readonly protocol: string;
  readonly connectionId: string;
  /** Normalised (lower-case) domains; the connection's whole set. */
  readonly domains: ReadonlyArray<string>;
}

/** One protocol that routes a domain: at most one per protocol (DOM-01). `protocol` is the stored value, mapped nowhere. */
export interface DomainRoute {
  readonly connectionId: string;
  readonly organizationId: string;
  readonly protocol: string;
}

export interface DomainClaimsShape {
  /**
   * Sets the domains `connectionId` claims for its organization (the whole set: a domain it no longer names is
   * released). Fails with `DomainClaimTaken` for the first domain another organization owns; nothing changes then.
   */
  readonly claim: (
    input: DomainClaim,
  ) => Effect.Effect<void, DomainClaimTaken | StoreFailure.StoreUnavailable>;
  /** Releases everything one connection claimed (its deletion). Idempotent. */
  readonly release: (
    organizationId: string,
    connectionId: string,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
  /** Releases everything an organization claimed (its deletion). Idempotent. */
  readonly releaseAllForOrganization: (
    organizationId: string,
  ) => Effect.Effect<void, StoreFailure.StoreUnavailable>;
  /**
   * The routes of one already normalised domain, across organizations: at most one per protocol, `protocol`
   * ascending. Takes no lock: one read.
   */
  readonly routes: (
    grant: TenantScoped.CrossTenant,
    domain: string,
  ) => Effect.Effect<ReadonlyArray<DomainRoute>, StoreFailure.StoreUnavailable>;
  /**
   * The domains one connection claims, ascending in JS code-unit order, across organizations (a connection id is
   * unique). Takes no lock: one read.
   */
  readonly domainsOf: (
    grant: TenantScoped.CrossTenant,
    connectionId: string,
  ) => Effect.Effect<ReadonlyArray<string>, StoreFailure.StoreUnavailable>;
}

export class DomainClaims extends Context.Service<DomainClaims, DomainClaimsShape>()(
  "awthaq/organization/records/DomainClaims",
) {}

const taken = (domain: string): DomainClaimTaken => new DomainClaimTaken({ domain });

/** Code-unit order, never the database collation (BASE-06). */
const byProtocol = (a: DomainRoute, b: DomainRoute): number =>
  a.protocol < b.protocol ? -1 : a.protocol > b.protocol ? 1 : 0;

/** The cross-organization read of the claim check (the owner row of the domain being claimed); `routes` and `domainsOf` take their witness from the caller. */
const claimGrant = TenantScoped.crossTenant(
  "domain claims: a domain has one owner organization, so the claim check reads every organization's owner row",
);

// ---- layerMemory ------------------------------------------------------------

interface StoredClaim {
  readonly organizationId: string;
  readonly protocol: string;
  readonly connectionId: string;
  readonly domain: string;
}

export const layerMemory = Layer.effect(
  DomainClaims,
  Effect.gen(function* () {
    const state = yield* Ref.make<ReadonlyArray<StoredClaim>>([]);

    const claim: DomainClaimsShape["claim"] = (input) =>
      Ref.modify(
        state,
        (rows): readonly [Result.Result<void, DomainClaimTaken>, ReadonlyArray<StoredClaim>] => {
          const foreign = input.domains.find((domain) =>
            rows.some(
              (row) => row.domain === domain && row.organizationId !== input.organizationId,
            ),
          );
          if (foreign !== undefined) return [Result.fail(taken(foreign)), rows] as const;
          const duplicate = input.domains.find((domain) =>
            rows.some(
              (row) =>
                row.domain === domain &&
                row.protocol === input.protocol &&
                row.organizationId === input.organizationId &&
                row.connectionId !== input.connectionId,
            ),
          );
          if (duplicate !== undefined) return [Result.fail(taken(duplicate)), rows] as const;
          const kept = rows.filter(
            (row) =>
              !(
                row.connectionId === input.connectionId &&
                row.organizationId === input.organizationId
              ),
          );
          const added = input.domains.map((domain): StoredClaim => ({
            organizationId: input.organizationId,
            protocol: input.protocol,
            connectionId: input.connectionId,
            domain,
          }));
          return [Result.succeed(undefined), [...kept, ...added]] as const;
        },
      ).pipe(Effect.flatMap(Effect.fromResult));

    const release: DomainClaimsShape["release"] = (organizationId, connectionId) =>
      Ref.update(state, (rows) =>
        rows.filter(
          (row) => !(row.connectionId === connectionId && row.organizationId === organizationId),
        ),
      );

    const releaseAllForOrganization: DomainClaimsShape["releaseAllForOrganization"] = (
      organizationId,
    ) => Ref.update(state, (rows) => rows.filter((row) => row.organizationId !== organizationId));

    const routes: DomainClaimsShape["routes"] = (_grant, domain) =>
      Effect.map(Ref.get(state), (rows) =>
        rows
          .filter((row) => row.domain === domain)
          .map(({ connectionId, organizationId, protocol }): DomainRoute => ({
            connectionId,
            organizationId,
            protocol,
          }))
          .toSorted(byProtocol),
      );

    const domainsOf: DomainClaimsShape["domainsOf"] = (_grant, connectionId) =>
      Effect.map(Ref.get(state), (rows) =>
        rows
          .filter((row) => row.connectionId === connectionId)
          .map((row) => row.domain)
          .toSorted(),
      );

    return { claim, release, releaseAllForOrganization, routes, domainsOf };
  }),
);

// ---- layerSql -----------------------------------------------------------------

export const layerSql = Layer.effect(
  DomainClaims,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const unavailable = (operation: string) =>
      StoreFailure.orStoreUnavailable(`DomainClaims.${operation}`);

    const ownerOf = SqlSchema.findOneOption({
      Request: Schema.String,
      Result: Schema.Struct({ organizationId: Schema.String }),
      execute: (domain) =>
        sql`SELECT "organizationId" FROM organization_domain_owner WHERE domain = ${domain}`,
    });

    /** ADR-EA-041 decision 9 key convention: `<table>:<scope>:<id>`. */
    const lockKey = (organizationId: string) => `organization_domain_claim:org:${organizationId}`;

    /** An organization's owner rows that no claim backs any more. */
    const dropOrphanOwners = (organizationId: string) =>
      sql`DELETE FROM organization_domain_owner WHERE "organizationId" = ${organizationId} AND NOT EXISTS (SELECT 1 FROM organization_domain_claim c WHERE c.domain = organization_domain_owner.domain)`;

    const claim: DomainClaimsShape["claim"] = (input) =>
      SqlStore.atomically(
        sql,
        lockKey(input.organizationId),
      )(
        Effect.gen(function* () {
          // The primary key still decides a race: the loser's insert is skipped and the read names the winner.
          // One sorted insert order for every caller removes the opposite-order deadlock; reading in the
          // caller's order keeps the refused domain the first foreign one the claim lists.
          for (const domain of input.domains.toSorted()) {
            yield* sql`INSERT INTO organization_domain_owner (domain, "organizationId") VALUES (${domain}, ${input.organizationId}) ON CONFLICT (domain) DO NOTHING`;
          }
          for (const domain of input.domains) {
            // Only this read crosses organizations; the writes stay confined by the row-level policy.
            const owner = yield* ownerOf(domain).pipe(TenantScoped.liftOn(sql, claimGrant));
            if (Option.isNone(owner) || owner.value.organizationId !== input.organizationId) {
              return yield* Effect.fail(taken(domain));
            }
          }
          // One protocol routes a domain to one connection; checked after the foreign loop so a foreign domain is still named first.
          for (const domain of input.domains) {
            const duplicate =
              yield* sql`SELECT 1 FROM organization_domain_claim WHERE domain = ${domain} AND protocol = ${input.protocol} AND "organizationId" = ${input.organizationId} AND "connectionId" <> ${input.connectionId} LIMIT 1`;
            if (duplicate.length > 0) return yield* Effect.fail(taken(domain));
          }
          yield* sql`DELETE FROM organization_domain_claim WHERE "connectionId" = ${input.connectionId} AND "organizationId" = ${input.organizationId}`;
          for (const domain of input.domains) {
            yield* sql`INSERT INTO organization_domain_claim (domain, "connectionId", protocol, "organizationId") VALUES (${domain}, ${input.connectionId}, ${input.protocol}, ${input.organizationId})`.pipe(
              // The `UNIQUE (domain, protocol)` index is the backstop; a plain predicate keeps the other `SqlError`s in the channel.
              Effect.catchIf(
                (error) => StoreFailure.isUniqueViolation(error),
                () => Effect.fail(taken(domain)),
              ),
            );
          }
          yield* dropOrphanOwners(input.organizationId);
        }),
      ).pipe(unavailable("claim"));

    const release: DomainClaimsShape["release"] = (organizationId, connectionId) =>
      SqlStore.atomically(
        sql,
        lockKey(organizationId),
      )(
        Effect.gen(function* () {
          yield* sql`DELETE FROM organization_domain_claim WHERE "connectionId" = ${connectionId} AND "organizationId" = ${organizationId}`;
          yield* dropOrphanOwners(organizationId);
        }),
      ).pipe(unavailable("release"));

    const releaseAllForOrganization: DomainClaimsShape["releaseAllForOrganization"] = (
      organizationId,
    ) =>
      SqlStore.atomically(
        sql,
        lockKey(organizationId),
      )(
        Effect.gen(function* () {
          yield* sql`DELETE FROM organization_domain_claim WHERE "organizationId" = ${organizationId}`;
          yield* sql`DELETE FROM organization_domain_owner WHERE "organizationId" = ${organizationId}`;
        }),
      ).pipe(unavailable("releaseAllForOrganization"));

    const routesOf = SqlSchema.findAll({
      Request: Schema.String,
      Result: Schema.Struct({
        connectionId: Schema.String,
        organizationId: Schema.String,
        protocol: Schema.String,
      }),
      execute: (domain) =>
        sql`SELECT "connectionId", "organizationId", protocol FROM organization_domain_claim WHERE domain = ${domain}`,
    });

    const routes: DomainClaimsShape["routes"] = (grant, domain) =>
      routesOf(domain).pipe(
        TenantScoped.liftOn(sql, grant),
        Effect.map((rows) => rows.toSorted(byProtocol)),
        unavailable("routes"),
      );

    const domainsOfConnection = SqlSchema.findAll({
      Request: Schema.String,
      Result: Schema.Struct({ domain: Schema.String }),
      execute: (connectionId) =>
        sql`SELECT domain FROM organization_domain_claim WHERE "connectionId" = ${connectionId}`,
    });

    const domainsOf: DomainClaimsShape["domainsOf"] = (grant, connectionId) =>
      domainsOfConnection(connectionId).pipe(
        TenantScoped.liftOn(sql, grant),
        // Never SQL ORDER BY for an answer: Postgres collation is not code-unit order (BASE-06).
        Effect.map((rows) => rows.map((row) => row.domain).toSorted()),
        unavailable("domainsOf"),
      );

    return { claim, release, releaseAllForOrganization, routes, domainsOf };
  }),
);

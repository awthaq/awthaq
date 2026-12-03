// @awthaq/organization — OrganizationMigrations
//
// The plugin's append-only migration ledger. Names and order are unchanged by the module split.

import { Migrations } from "@awthaq/core";
import { Defects } from "@awthaq/ports";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// ---- migrations -------------------------------------------------------------------

/**
 * BAM-002 (.issues/high): no plugin populated `migrations` before AOMS-006's
 * cluster resolution added `@awthaq/jwt`'s own — this plugin's 7 tables are
 * the largest remaining gap the finding named. Ported verbatim from each
 * `*Records.test.ts`'s own inline `CREATE TABLE` (every table's canonical,
 * already-working shape — `OrganizationRecords.test.ts`,
 * `MembershipRecords.test.ts`, `InvitationRecords.test.ts`,
 * `TeamRecords.test.ts`, `ActiveContextRecords.test.ts`,
 * `OrgRoleRecords.test.ts`), dialect-branched via `sql.onDialectOrElse`
 * like `@awthaq/sql`'s own `CoreMigrations.ts`. Columns left unquoted under
 * `pg` (unlike `CoreMigrations.ts`'s own `users`/`sessions` tables, like
 * `@awthaq/jwt`'s own `jwtMigrations`): every one of this plugin's own
 * queries already references every column unquoted, so Postgres's
 * automatic lowercase-folding is what keeps migration and query consistent
 * here. `organization_role`'s `UNIQUE(organizationId, role)` and
 * `organization_org.slug UNIQUE` are ported as-is from their own test
 * fixtures. The first eleven migrations are exactly that DDL parity
 * (BAM-002's own ask, not a fresh constraint audit); everything after them
 * is an incremental, never-edited-after-shipping change — MTI-003/OHS-003's
 * `(userId, organizationId)` and `(teamId, userId)` UNIQUE indexes (each
 * collapsing pre-existing duplicates first) and the later column additions.
 * `organizationId`/`userId`/`teamId`/`email`/`inviterId` indexes mirror
 * `CoreMigrations.ts`'s own `accounts_user_id`/`sessions_user_id`
 * precedent: added only where a column is a real, independent filter key
 * in this plugin's own queries (grep for `WHERE <col> =` across
 * `*Records.ts`) and not already covered by a composite UNIQUE's leftmost
 * column (`organization_role`'s own `UNIQUE(organizationId, role)` already
 * serves `WHERE organizationId = ...` lookups, so it gets no separate
 * index; `organization_active_context`'s own `sessionId` primary key
 * likewise needs none).
 */
export const organizationMigrations: Migrations.Migrations = [
  {
    name: "create_organization_org",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE organization_org (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            slug TEXT NOT NULL UNIQUE,
            logo TEXT,
            metadata TEXT,
            "createdAt" TIMESTAMPTZ NOT NULL
          )`,
        sqlite: () => sql`
          CREATE TABLE organization_org (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            slug TEXT NOT NULL UNIQUE,
            logo TEXT,
            metadata TEXT,
            "createdAt" TEXT NOT NULL
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  {
    name: "create_organization_membership",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE organization_membership (
            id TEXT PRIMARY KEY,
            "userId" TEXT NOT NULL,
            "organizationId" TEXT NOT NULL,
            role TEXT NOT NULL,
            "createdAt" TIMESTAMPTZ NOT NULL
          )`,
        sqlite: () => sql`
          CREATE TABLE organization_membership (
            id TEXT PRIMARY KEY,
            "userId" TEXT NOT NULL,
            "organizationId" TEXT NOT NULL,
            role TEXT NOT NULL,
            "createdAt" TEXT NOT NULL
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  {
    name: "create_organization_membership_indexes",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () =>
          sql`CREATE INDEX organization_membership_organization_id ON organization_membership("organizationId")`.pipe(
            Effect.andThen(
              sql`CREATE INDEX organization_membership_user_id ON organization_membership("userId")`,
            ),
          ),
        sqlite: () =>
          sql`CREATE INDEX organization_membership_organization_id ON organization_membership("organizationId")`.pipe(
            Effect.andThen(
              sql`CREATE INDEX organization_membership_user_id ON organization_membership("userId")`,
            ),
          ),
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  {
    name: "create_organization_invitation",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE organization_invitation (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL,
            "inviterId" TEXT NOT NULL,
            "organizationId" TEXT NOT NULL,
            "teamId" TEXT,
            role TEXT NOT NULL,
            status TEXT NOT NULL,
            "createdAt" TIMESTAMPTZ NOT NULL,
            "expiresAt" TIMESTAMPTZ NOT NULL
          )`,
        sqlite: () => sql`
          CREATE TABLE organization_invitation (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL,
            "inviterId" TEXT NOT NULL,
            "organizationId" TEXT NOT NULL,
            "teamId" TEXT,
            role TEXT NOT NULL,
            status TEXT NOT NULL,
            "createdAt" TEXT NOT NULL,
            "expiresAt" TEXT NOT NULL
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  {
    name: "create_organization_invitation_indexes",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () =>
          sql`CREATE INDEX organization_invitation_organization_id ON organization_invitation("organizationId")`.pipe(
            Effect.andThen(
              sql`CREATE INDEX organization_invitation_email ON organization_invitation(email)`,
            ),
            Effect.andThen(
              sql`CREATE INDEX organization_invitation_inviter_id ON organization_invitation("inviterId")`,
            ),
          ),
        sqlite: () =>
          sql`CREATE INDEX organization_invitation_organization_id ON organization_invitation("organizationId")`.pipe(
            Effect.andThen(
              sql`CREATE INDEX organization_invitation_email ON organization_invitation(email)`,
            ),
            Effect.andThen(
              sql`CREATE INDEX organization_invitation_inviter_id ON organization_invitation("inviterId")`,
            ),
          ),
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  {
    name: "create_organization_team",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE organization_team (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            "organizationId" TEXT NOT NULL,
            "memberCount" INTEGER NOT NULL,
            "createdAt" TIMESTAMPTZ NOT NULL,
            "updatedAt" TIMESTAMPTZ NOT NULL
          )`,
        sqlite: () => sql`
          CREATE TABLE organization_team (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            "organizationId" TEXT NOT NULL,
            "memberCount" INTEGER NOT NULL,
            "createdAt" TEXT NOT NULL,
            "updatedAt" TEXT NOT NULL
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  {
    name: "create_organization_team_organization_id_index",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () =>
          sql`CREATE INDEX organization_team_organization_id ON organization_team("organizationId")`,
        sqlite: () =>
          sql`CREATE INDEX organization_team_organization_id ON organization_team("organizationId")`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  {
    name: "create_organization_team_membership",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE organization_team_membership (
            id TEXT PRIMARY KEY,
            "teamId" TEXT NOT NULL,
            "userId" TEXT NOT NULL,
            "createdAt" TIMESTAMPTZ NOT NULL
          )`,
        sqlite: () => sql`
          CREATE TABLE organization_team_membership (
            id TEXT PRIMARY KEY,
            "teamId" TEXT NOT NULL,
            "userId" TEXT NOT NULL,
            "createdAt" TEXT NOT NULL
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  {
    name: "create_organization_team_membership_team_id_index",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () =>
          sql`CREATE INDEX organization_team_membership_team_id ON organization_team_membership("teamId")`,
        sqlite: () =>
          sql`CREATE INDEX organization_team_membership_team_id ON organization_team_membership("teamId")`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  {
    name: "create_organization_role",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE organization_role (
            id TEXT PRIMARY KEY,
            "organizationId" TEXT NOT NULL,
            role TEXT NOT NULL,
            permission TEXT NOT NULL,
            "createdAt" TIMESTAMPTZ NOT NULL,
            "updatedAt" TIMESTAMPTZ NOT NULL,
            UNIQUE("organizationId", role)
          )`,
        sqlite: () => sql`
          CREATE TABLE organization_role (
            id TEXT PRIMARY KEY,
            "organizationId" TEXT NOT NULL,
            role TEXT NOT NULL,
            permission TEXT NOT NULL,
            "createdAt" TEXT NOT NULL,
            "updatedAt" TEXT NOT NULL,
            UNIQUE("organizationId", role)
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  {
    name: "create_organization_active_context",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE organization_active_context (
            "sessionId" TEXT PRIMARY KEY,
            "activeOrganizationId" TEXT,
            "activeTeamId" TEXT,
            "updatedAt" TIMESTAMPTZ NOT NULL
          )`,
        sqlite: () => sql`
          CREATE TABLE organization_active_context (
            "sessionId" TEXT PRIMARY KEY,
            "activeOrganizationId" TEXT,
            "activeTeamId" TEXT,
            "updatedAt" TEXT NOT NULL
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  // MTI-003: one membership per (user, organization). The statements are plain
  // SQL both dialects share, so no `onDialectOrElse`. Duplicates that already
  // exist are collapsed first (keeping the earliest row — uuidv7 ids sort by
  // creation time) so the index can be created on live data.
  {
    name: "organization_membership_unique_user_org",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`DELETE FROM organization_membership WHERE id NOT IN (SELECT MIN(id) FROM organization_membership GROUP BY "userId", "organizationId")`;
      yield* sql`CREATE UNIQUE INDEX organization_membership_user_org ON organization_membership("userId", "organizationId")`;
    }),
  },
  // DRS-008: the active-context row is keyed by session but must be findable by
  // user (erasure, membership revocation). Nullable: rows that predate it stay
  // valid and are re-validated on read.
  {
    name: "organization_active_context_user_id",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`ALTER TABLE organization_active_context ADD COLUMN "userId" TEXT`;
      yield* sql`CREATE INDEX organization_active_context_user_id ON organization_active_context("userId")`;
    }),
  },
  // MTI-010: the emailed invitation capability is a random token, stored only as
  // its SHA-256; the invitation's own id is no longer the secret. Nullable so
  // rows written before this column stay readable (they cannot be accepted).
  {
    name: "organization_invitation_token_hash",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`ALTER TABLE organization_invitation ADD COLUMN "tokenHash" TEXT`;
      yield* sql`CREATE UNIQUE INDEX organization_invitation_token_hash ON organization_invitation("tokenHash")`;
    }),
  },
  // OHS-003: one membership per (team, user), and `memberCount` recomputed from
  // the surviving rows so a previously over-counted team is repaired.
  {
    name: "organization_team_membership_unique_team_user",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`DELETE FROM organization_team_membership WHERE id NOT IN (SELECT MIN(id) FROM organization_team_membership GROUP BY "teamId", "userId")`;
      yield* sql`UPDATE organization_team SET "memberCount" = (SELECT COUNT(*) FROM organization_team_membership WHERE organization_team_membership."teamId" = organization_team.id)`;
      yield* sql`CREATE UNIQUE INDEX organization_team_membership_team_user ON organization_team_membership("teamId", "userId")`;
    }),
  },
  // OHS-004: a team membership carries team-scoped role names (JSON array, like
  // `organization_membership.role`); every existing row is a plain `member`.
  {
    name: "organization_team_membership_role",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`ALTER TABLE organization_team_membership ADD COLUMN role TEXT NOT NULL DEFAULT '["member"]'`;
    }),
  },
  // OHS-001 (wayfinder ticket 34): a team may sit under one parent. `parentId` is
  // the write-side adjacency; `organization_team_closure` is the read model — one
  // row per (ancestor, descendant) pair, self rows at depth 0 — so ancestors and
  // descendants are single indexed lookups on both dialects with no recursive CTE.
  // No foreign keys, like every other table here: TeamRecords maintains both in
  // one transaction. Every existing team gets its self row.
  {
    name: "organization_team_hierarchy",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`ALTER TABLE organization_team ADD COLUMN "parentId" TEXT`;
      yield* sql`CREATE INDEX organization_team_parent_id ON organization_team("parentId")`;
      yield* sql`
        CREATE TABLE organization_team_closure (
          "ancestorId" TEXT NOT NULL,
          "descendantId" TEXT NOT NULL,
          depth INTEGER NOT NULL,
          PRIMARY KEY ("ancestorId", "descendantId")
        )`;
      yield* sql`CREATE INDEX organization_team_closure_descendant_id ON organization_team_closure("descendantId")`;
      yield* sql`INSERT INTO organization_team_closure ("ancestorId", "descendantId", depth) SELECT id, id, 0 FROM organization_team`;
    }),
  },
  // DRS-007: the residency region, from `OrganizationConfig.regions`. Nullable
  // — every existing organization simply has none.
  {
    name: "organization_org_home_region",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`ALTER TABLE organization_org ADD COLUMN "homeRegion" TEXT`;
    }),
  },
  // EP-004 (ADR-EA-018): an organization's own OIDC/OAuth2 identity provider. No
  // foreign keys, like every table here; the client secret is an `Encryption`
  // envelope. Email domains get their own table so a domain routes to exactly one
  // connection across all organizations (`domain` is `UNIQUE`, not the primary key:
  // SQLite reports a primary-key clash as a generic constraint error, not a unique violation).
  {
    name: "organization_oauth_connection",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`
          CREATE TABLE organization_oauth_connection (
            id TEXT PRIMARY KEY,
            "organizationId" TEXT NOT NULL,
            kind TEXT NOT NULL,
            name TEXT NOT NULL,
            issuer TEXT,
            "discoveryUrl" TEXT,
            "authorizationEndpoint" TEXT,
            "tokenEndpoint" TEXT,
            "jwksUri" TEXT,
            "userinfoEndpoint" TEXT,
            "clientId" TEXT NOT NULL,
            "clientSecret" TEXT,
            scopes TEXT NOT NULL,
            "createdAt" TIMESTAMPTZ NOT NULL,
            "updatedAt" TIMESTAMPTZ NOT NULL
          )`,
        sqlite: () => sql`
          CREATE TABLE organization_oauth_connection (
            id TEXT PRIMARY KEY,
            "organizationId" TEXT NOT NULL,
            kind TEXT NOT NULL,
            name TEXT NOT NULL,
            issuer TEXT,
            "discoveryUrl" TEXT,
            "authorizationEndpoint" TEXT,
            "tokenEndpoint" TEXT,
            "jwksUri" TEXT,
            "userinfoEndpoint" TEXT,
            "clientId" TEXT NOT NULL,
            "clientSecret" TEXT,
            scopes TEXT NOT NULL,
            "createdAt" TEXT NOT NULL,
            "updatedAt" TEXT NOT NULL
          )`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
      yield* sql`CREATE INDEX organization_oauth_connection_organization_id ON organization_oauth_connection("organizationId")`;
      yield* sql`
        CREATE TABLE organization_oauth_connection_domain (
          domain TEXT NOT NULL UNIQUE,
          "connectionId" TEXT NOT NULL,
          "organizationId" TEXT NOT NULL
        )`;
      yield* sql`CREATE INDEX organization_oauth_connection_domain_connection_id ON organization_oauth_connection_domain("connectionId")`;
    }),
  },
  // EP-003: platform suspension. `NULL` = active; a timestamp = suspended since.
  {
    name: "organization_org_suspended_at",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql.onDialectOrElse({
        pg: () => sql`ALTER TABLE organization_org ADD COLUMN "suspendedAt" TIMESTAMPTZ`,
        sqlite: () => sql`ALTER TABLE organization_org ADD COLUMN "suspendedAt" TEXT`,
        orElse: () => Defects.unsupportedDialect("migrations"),
      });
    }),
  },
  // Plan 10 item 7 (BEH-EA-317): one organization per email domain across protocols. `organization_domain_owner`'s
  // primary key makes a first claim atomic; `organization_domain_claim` says which connections still claim a
  // domain. The OIDC/OAuth2 domains already stored are backfilled (each is unique, so they cannot clash with each
  // other); `@awthaq/saml`'s own migration backfills its domains after this one and refuses a cross-organization clash.
  {
    name: "create_organization_domain_claim",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        CREATE TABLE organization_domain_owner (
          domain TEXT PRIMARY KEY,
          "organizationId" TEXT NOT NULL
        )`;
      yield* sql`CREATE INDEX organization_domain_owner_organization_id ON organization_domain_owner("organizationId")`;
      yield* sql`
        CREATE TABLE organization_domain_claim (
          domain TEXT NOT NULL,
          "connectionId" TEXT NOT NULL,
          protocol TEXT NOT NULL,
          "organizationId" TEXT NOT NULL,
          PRIMARY KEY (domain, "connectionId")
        )`;
      yield* sql`CREATE INDEX organization_domain_claim_connection_id ON organization_domain_claim("connectionId")`;
      yield* sql`CREATE INDEX organization_domain_claim_organization_id ON organization_domain_claim("organizationId")`;
      yield* sql`INSERT INTO organization_domain_claim (domain, "connectionId", protocol, "organizationId") SELECT domain, "connectionId", 'oauth', "organizationId" FROM organization_oauth_connection_domain`;
      yield* sql`INSERT INTO organization_domain_owner (domain, "organizationId") SELECT DISTINCT domain, "organizationId" FROM organization_domain_claim`;
    }),
  },
  // DOM-01 (BEH-EA-317): one protocol routes a domain to one connection of an organization. The stored claims
  // cannot hold such a duplicate through the stores, so this expects to pass; when one exists it FAILS naming it
  // rather than choose, because which connection keeps the route is the operator's decision. Nothing is deleted.
  {
    name: "organization_domain_claim_unique_domain_protocol",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const rows = yield* sql<{
        readonly domain: string;
        readonly protocol: string;
        readonly connectionId: string;
      }>`SELECT c.domain, c.protocol, c."connectionId" FROM organization_domain_claim c JOIN (SELECT domain, protocol FROM organization_domain_claim GROUP BY domain, protocol HAVING COUNT(*) > 1) d ON d.domain = c.domain AND d.protocol = c.protocol`;
      // Grouped and sorted here, by code unit, never by SQL `ORDER BY` (BASE-06: collation differs per database).
      const groups = new Map<string, { domain: string; protocol: string; ids: Array<string> }>();
      for (const row of rows) {
        const key = JSON.stringify([row.domain, row.protocol]);
        const group = groups.get(key) ?? { domain: row.domain, protocol: row.protocol, ids: [] };
        group.ids.push(row.connectionId);
        groups.set(key, group);
      }
      if (groups.size > 0) {
        const named = [...groups.values()]
          .toSorted((a, b) =>
            a.domain + "\0" + a.protocol < b.domain + "\0" + b.protocol ? -1 : 1,
          )
          .map(
            (group) => `${group.domain} (${group.protocol}): ${group.ids.toSorted().join(", ")}`,
          );
        return yield* Defects.invariantViolation(
          "organization.domainClaimDuplicate",
          `awthaq/organization: these email domains are claimed twice over one protocol (BEH-EA-317): ${named.join("; ")}. Keep one connection per domain and protocol, remove the domain from the others, then migrate again`,
        );
      }
      yield* sql`CREATE UNIQUE INDEX organization_domain_claim_domain_protocol ON organization_domain_claim (domain, protocol)`;
    }),
  },
  // DOM-03 (BEH-EA-317): the claims become the only index of OIDC email domains. Re-claim every stored domain (an
  // idempotent re-backfill), then compare exact tuples both ways: this FAILS rather than lose or invent a route, and
  // the operator decides which side is right (CONTEXT). Only then is the table dropped. One transaction: a failure
  // leaves the table and inserts nothing.
  {
    name: "drop_organization_oauth_connection_domain",
    up: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      // SQLite needs `WHERE true` before `ON CONFLICT` in an `INSERT ... SELECT`; a target-less `DO NOTHING` also
      // skips a clash, which the verification below catches.
      yield* sql`INSERT INTO organization_domain_claim (domain, "connectionId", protocol, "organizationId") SELECT d.domain, d."connectionId", 'oauth', c."organizationId" FROM organization_oauth_connection_domain d JOIN organization_oauth_connection c ON c.id = d."connectionId" WHERE true ON CONFLICT DO NOTHING`;
      yield* sql`INSERT INTO organization_domain_owner (domain, "organizationId") SELECT DISTINCT d.domain, c."organizationId" FROM organization_oauth_connection_domain d JOIN organization_oauth_connection c ON c.id = d."connectionId" WHERE true ON CONFLICT DO NOTHING`;
      const missing = yield* sql<{
        readonly domain: string;
        readonly connectionId: string;
      }>`SELECT d.domain AS domain, d."connectionId" AS "connectionId" FROM organization_oauth_connection_domain d JOIN organization_oauth_connection c ON c.id = d."connectionId" WHERE NOT EXISTS (SELECT 1 FROM organization_domain_claim x WHERE x.domain = d.domain AND x."connectionId" = d."connectionId" AND x.protocol = 'oauth' AND x."organizationId" = c."organizationId") OR NOT EXISTS (SELECT 1 FROM organization_domain_owner o WHERE o.domain = d.domain AND o."organizationId" = c."organizationId")`;
      const extra = yield* sql<{
        readonly domain: string;
        readonly connectionId: string;
        readonly live: string | null;
      }>`SELECT x.domain AS domain, x."connectionId" AS "connectionId", k.id AS live FROM organization_domain_claim x LEFT JOIN organization_oauth_connection k ON k.id = x."connectionId" WHERE x.protocol = 'oauth' AND NOT EXISTS (SELECT 1 FROM organization_oauth_connection_domain d JOIN organization_oauth_connection c ON c.id = d."connectionId" WHERE d.domain = x.domain AND d."connectionId" = x."connectionId" AND c."organizationId" = x."organizationId")`;
      if (missing.length > 0 || extra.length > 0) {
        // Sorted here by code unit, never by SQL `ORDER BY` (BASE-06: collation differs per database).
        const offenders = [
          ...missing.map((row) => ({ ...row, what: "no claim" })),
          ...extra.map((row) => ({
            domain: row.domain,
            connectionId: row.connectionId,
            // An orphan claim (its connection row is gone) routes nowhere, so dropping the table changes no route for it.
            what:
              row.live === null
                ? "claim whose connection is gone"
                : "claim without a stored domain",
          })),
        ]
          .toSorted((a, b) => {
            const left = [a.domain, a.connectionId, a.what];
            const right = [b.domain, b.connectionId, b.what];
            for (const [i, part] of left.entries()) {
              const other = right[i];
              if (other !== undefined && part !== other) return part < other ? -1 : 1;
            }
            return 0;
          })
          .map((row) => `${row.domain} -> ${row.connectionId} (${row.what})`);
        return yield* Defects.invariantViolation(
          "organization.oauthDomainRouteMismatch",
          `awthaq/organization: organization_oauth_connection_domain and the claims disagree (BEH-EA-317): ${offenders.join("; ")}. "no claim" and "claim without a stored domain" would change an OIDC email route if the table were dropped; "claim whose connection is gone" routes nowhere. Nothing was changed. Fix the claims or the connection's domains so both agree, then migrate again (delete a claim whose connection is gone, and its organization_domain_owner row once no claim is left for the domain). Run this migration before the new code serves writes`,
        );
      }
      yield* sql`DROP TABLE organization_oauth_connection_domain`;
    }),
  },
];

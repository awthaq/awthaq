// BEH-EA-317 (DOM-01 and DOM-03, phase 10): upgrading a database whose claim table may hold the same domain twice over one
// protocol in one organization. The `UNIQUE (domain, protocol)` migration names every such duplicate and changes
// nothing (which connection keeps the route is the operator's call); on a clean table it creates the index.
import { Auth, Migrations } from "@awthaq/core";
import { TestSql } from "@awthaq/test";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as SqlClient from "effect/sql/SqlClient";
import * as Organization from "../src/Organization.ts";

const all = Auth.make([Organization.Organization]).migrations;

const named = (suffix: string) => {
  const found = all.find((migration) => migration.name.endsWith(suffix));
  if (found === undefined) throw new Error(`no migration ${suffix}`);
  return found;
};
const uniquePerProtocol = named("organization_domain_claim_unique_domain_protocol");

/** The migrations that precede `migration` in the ledger: the database as it was before it. */
const beforeOf = (migration: (typeof all)[number]) => all.slice(0, all.indexOf(migration));
const before = beforeOf(uniquePerProtocol);

const insertClaim = (
  domain: string,
  connectionId: string,
  protocol: string,
  organizationId = "org-1",
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`INSERT INTO organization_domain_claim (domain, "connectionId", protocol, "organizationId") VALUES (${domain}, ${connectionId}, ${protocol}, ${organizationId})`;
    yield* sql`INSERT INTO organization_domain_owner (domain, "organizationId") VALUES (${domain}, ${organizationId}) ON CONFLICT DO NOTHING`;
  });

const upgrade = Migrations.run([uniquePerProtocol], { table: "upgrade_organization" });
const dropOauthDomains = named("drop_organization_oauth_connection_domain");

const claimCount = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{
    readonly n: number | string;
  }>`SELECT COUNT(*) AS n FROM organization_domain_claim`;
  return Number(rows[0]?.n);
});

describe("the UNIQUE(domain, protocol) migration", () => {
  it.effect(
    "fails naming the domain, protocol and sorted connection ids, and changes nothing",
    () =>
      Effect.gen(function* () {
        yield* Migrations.run(before);
        yield* insertClaim("acme.example", "c2", "oauth");
        yield* insertClaim("acme.example", "c1", "oauth");
        const outcome = yield* Effect.exit(upgrade);
        assert.isTrue(Exit.isFailure(outcome));
        assert.include(String(outcome), "acme.example (oauth): c1, c2");
        assert.include(String(outcome), "BEH-EA-317");
        // Nothing was deleted and no index was left behind: a third duplicate still inserts.
        assert.strictEqual(yield* claimCount, 2);
        yield* insertClaim("acme.example", "c3", "oauth");
        assert.strictEqual(yield* claimCount, 3);
      }).pipe(Effect.provide(TestSql.layer("organization_DomainClaimUniqueDuplicates"))),
  );

  it.effect("names every duplicate group, sorted by domain", () =>
    Effect.gen(function* () {
      yield* Migrations.run(before);
      yield* insertClaim("zeta.example", "c1", "saml");
      yield* insertClaim("zeta.example", "c2", "saml");
      yield* insertClaim("acme.example", "c3", "oauth");
      yield* insertClaim("acme.example", "c4", "oauth");
      const outcome = String(yield* Effect.exit(upgrade));
      assert.include(outcome, "acme.example (oauth): c3, c4");
      assert.include(outcome, "zeta.example (saml): c1, c2");
      assert.isBelow(outcome.indexOf("acme.example"), outcome.indexOf("zeta.example"));
    }).pipe(Effect.provide(TestSql.layer("organization_DomainClaimUniqueOrdering"))),
  );

  it.effect(
    "creates the index on a clean table: one domain over two protocols, never twice over one",
    () =>
      Effect.gen(function* () {
        yield* Migrations.run(before);
        yield* insertClaim("acme.example", "c1", "oauth");
        yield* insertClaim("acme.example", "c2", "saml");
        yield* upgrade;
        yield* insertClaim("other.example", "c1", "oauth");
        const duplicate = yield* Effect.exit(insertClaim("acme.example", "c3", "oauth"));
        assert.isTrue(Exit.isFailure(duplicate));
      }).pipe(Effect.provide(TestSql.layer("organization_DomainClaimUniqueClean"))),
  );

  it.effect("migrates an empty claim table", () =>
    Effect.gen(function* () {
      yield* Migrations.run(before);
      yield* upgrade;
      yield* insertClaim("acme.example", "c1", "oauth");
      assert.strictEqual(yield* claimCount, 1);
    }).pipe(Effect.provide(TestSql.layer("organization_DomainClaimUniqueEmpty"))),
  );
});

// DOM-03: the OIDC domain table is dropped only once the claims answer exactly the routes it stored.
const dropUpgrade = Migrations.run([dropOauthDomains], { table: "upgrade_organization" });

const insertConnection = (id: string, organizationId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const at = "2026-01-01T00:00:00.000Z";
    yield* sql`INSERT INTO organization_oauth_connection (id, "organizationId", kind, name, "clientId", scopes, "createdAt", "updatedAt") VALUES (${id}, ${organizationId}, 'oidc', 'x', 'client', 'openid', ${at}, ${at})`;
  });

const insertDomainRow = (domain: string, connectionId: string, organizationId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`INSERT INTO organization_oauth_connection_domain (domain, "connectionId", "organizationId") VALUES (${domain}, ${connectionId}, ${organizationId})`;
  });

const claimsOf = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{
    readonly domain: string;
    readonly connectionId: string;
    readonly protocol: string;
    readonly organizationId: string;
  }>`SELECT domain, "connectionId", protocol, "organizationId" FROM organization_domain_claim`;
  return rows
    .map((row) => `${row.domain}|${row.connectionId}|${row.protocol}|${row.organizationId}`)
    .toSorted();
});

const ownersOf = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{
    readonly domain: string;
    readonly organizationId: string;
  }>`SELECT domain, "organizationId" FROM organization_domain_owner`;
  return rows.map((row) => `${row.domain}|${row.organizationId}`).toSorted();
});

const domainTableExists = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  return Exit.isSuccess(
    yield* Effect.exit(sql`SELECT 1 FROM organization_oauth_connection_domain`),
  );
});

describe("dropping organization_oauth_connection_domain", () => {
  it.effect("keeps a consistent store as it is, and the table is gone", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropOauthDomains));
      yield* insertConnection("c1", "org-1");
      yield* insertDomainRow("b.example", "c1", "org-1");
      yield* insertDomainRow("a.example", "c1", "org-1");
      yield* insertClaim("b.example", "c1", "oauth");
      yield* insertClaim("a.example", "c1", "oauth");
      yield* dropUpgrade;
      assert.deepStrictEqual(yield* claimsOf, [
        "a.example|c1|oauth|org-1",
        "b.example|c1|oauth|org-1",
      ]);
      assert.deepStrictEqual(yield* ownersOf, ["a.example|org-1", "b.example|org-1"]);
      assert.isFalse(yield* domainTableExists);
    }).pipe(Effect.provide(TestSql.layer("organization_DropOauthDomainsConsistent"))),
  );

  it.effect("re-claims a stored domain whose claim and owner are missing", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropOauthDomains));
      yield* insertConnection("c1", "org-1");
      yield* insertDomainRow("acme.example", "c1", "org-1");
      yield* dropUpgrade;
      assert.deepStrictEqual(yield* claimsOf, ["acme.example|c1|oauth|org-1"]);
      assert.deepStrictEqual(yield* ownersOf, ["acme.example|org-1"]);
      assert.isFalse(yield* domainTableExists);
    }).pipe(Effect.provide(TestSql.layer("organization_DropOauthDomainsBackfilled"))),
  );

  it.effect(
    "fails naming the domain and connection when another organization owns the domain, drops nothing, and migrates once it is released",
    () =>
      Effect.gen(function* () {
        yield* Migrations.run(beforeOf(dropOauthDomains));
        yield* insertConnection("c1", "org-1");
        yield* insertDomainRow("acme.example", "c1", "org-1");
        yield* insertClaim("acme.example", "c9", "saml", "org-2");
        const outcome = String(yield* Effect.exit(dropUpgrade));
        assert.include(outcome, "acme.example -> c1 (no claim)");
        assert.include(outcome, "BEH-EA-317");
        assert.isTrue(yield* domainTableExists);
        assert.deepStrictEqual(yield* claimsOf, ["acme.example|c9|saml|org-2"]);
        assert.deepStrictEqual(yield* ownersOf, ["acme.example|org-2"]);
        const sql = yield* SqlClient.SqlClient;
        yield* sql`DELETE FROM organization_domain_claim WHERE "connectionId" = 'c9'`;
        yield* sql`DELETE FROM organization_domain_owner WHERE "organizationId" = 'org-2'`;
        yield* dropUpgrade;
        assert.deepStrictEqual(yield* claimsOf, ["acme.example|c1|oauth|org-1"]);
        assert.isFalse(yield* domainTableExists);
      }).pipe(Effect.provide(TestSql.layer("organization_DropOauthDomainsClash"))),
  );

  it.effect("fails naming an oauth claim that no stored domain backs", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropOauthDomains));
      yield* insertClaim("ghost.example", "c-ghost", "oauth");
      const outcome = String(yield* Effect.exit(dropUpgrade));
      assert.include(outcome, "ghost.example -> c-ghost (claim whose connection is gone)");
      assert.isTrue(yield* domainTableExists);
    }).pipe(Effect.provide(TestSql.layer("organization_DropOauthDomainsExtraClaim"))),
  );

  it.effect(
    "names the remedy for an orphan claim and the claim of a live connection without a stored domain",
    () =>
      Effect.gen(function* () {
        yield* Migrations.run(beforeOf(dropOauthDomains));
        yield* insertConnection("c1", "org-1");
        yield* insertClaim("live.example", "c1", "oauth");
        yield* insertClaim("ghost.example", "c-ghost", "oauth");
        const outcome = String(yield* Effect.exit(dropUpgrade));
        assert.include(outcome, "live.example -> c1 (claim without a stored domain)");
        assert.include(outcome, "ghost.example -> c-ghost (claim whose connection is gone)");
        assert.include(outcome, "delete a claim whose connection is gone");
        assert.include(outcome, "Run this migration before the new code serves writes");
        assert.isTrue(yield* domainTableExists);
      }).pipe(Effect.provide(TestSql.layer("organization_DropOauthDomainsExtraLive"))),
  );

  // The shipped `create_organization_domain_claim` backfill copies every domain row with no JOIN to the connection, so
  // a real upgrade gives an orphan row a claim before the drop runs; the drop's "extra" half then refuses it. The SAML
  // backfill JOINs the connection instead, so a SAML orphan never gets a claim and is dropped silently.
  it.effect(
    "fails an upgrade through the claim backfill when a stored domain's connection row was already gone",
    () =>
      Effect.gen(function* () {
        const createClaims = named("create_organization_domain_claim");
        yield* Migrations.run(beforeOf(createClaims));
        yield* insertDomainRow("orphan.example", "c-gone", "org-1");
        yield* Migrations.run(beforeOf(dropOauthDomains));
        assert.deepStrictEqual(yield* claimsOf, ["orphan.example|c-gone|oauth|org-1"]);
        const outcome = String(yield* Effect.exit(dropUpgrade));
        assert.include(outcome, "orphan.example -> c-gone (claim whose connection is gone)");
        assert.isTrue(yield* domainTableExists);
      }).pipe(Effect.provide(TestSql.layer("organization_DropOauthDomainsOrphanUpgrade"))),
  );

  it.effect(
    "drops a stored domain whose connection row went after the claim backfill, claiming nothing for it",
    () =>
      Effect.gen(function* () {
        yield* Migrations.run(beforeOf(dropOauthDomains));
        yield* insertDomainRow("orphan.example", "c-gone", "org-1");
        yield* dropUpgrade;
        assert.deepStrictEqual(yield* claimsOf, []);
        assert.deepStrictEqual(yield* ownersOf, []);
        assert.isFalse(yield* domainTableExists);
      }).pipe(Effect.provide(TestSql.layer("organization_DropOauthDomainsOrphanRow"))),
  );

  it.effect("migrates an empty domain table", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropOauthDomains));
      yield* dropUpgrade;
      assert.isFalse(yield* domainTableExists);
    }).pipe(Effect.provide(TestSql.layer("organization_DropOauthDomainsEmpty"))),
  );

  it.effect("names the offenders sorted by domain, whatever the insertion order", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropOauthDomains));
      yield* insertConnection("c1", "org-1");
      yield* insertDomainRow("zeta.example", "c1", "org-1");
      yield* insertDomainRow("alpha.example", "c1", "org-1");
      yield* insertClaim("zeta.example", "c8", "saml", "org-2");
      yield* insertClaim("alpha.example", "c9", "saml", "org-2");
      const outcome = String(yield* Effect.exit(dropUpgrade));
      assert.include(outcome, "alpha.example -> c1");
      assert.include(outcome, "zeta.example -> c1");
      assert.isBelow(outcome.indexOf("alpha.example"), outcome.indexOf("zeta.example"));
    }).pipe(Effect.provide(TestSql.layer("organization_DropOauthDomainsOrdering"))),
  );

  it.effect("one lost route among several fails the whole migration and inserts nothing", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropOauthDomains));
      yield* insertConnection("c1", "org-1");
      yield* insertDomainRow("a.example", "c1", "org-1");
      yield* insertDomainRow("b.example", "c1", "org-1");
      yield* insertDomainRow("c.example", "c1", "org-1");
      yield* insertClaim("b.example", "c9", "saml", "org-2");
      const outcome = String(yield* Effect.exit(dropUpgrade));
      assert.include(outcome, "b.example -> c1");
      assert.deepStrictEqual(yield* claimsOf, ["b.example|c9|saml|org-2"]);
      assert.deepStrictEqual(yield* ownersOf, ["b.example|org-2"]);
      assert.isTrue(yield* domainTableExists);
    }).pipe(Effect.provide(TestSql.layer("organization_DropOauthDomainsAdjacency"))),
  );
});

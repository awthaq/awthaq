// BEH-EA-317 (plan 10 item 7): upgrading a database that already holds domain claims. The organization migration
// backfills the OIDC domains into `organization_domain_claim`; Saml's own backfills its domains after it, and
// REFUSES (naming the domains) when one organization holds a domain over OIDC that another holds over SAML:
// which side keeps it is the operator's call.
import { Auth, Migrations } from "@awthaq/core";
import { Organization } from "@awthaq/organization";
import { TestSql } from "@awthaq/test";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as SqlClient from "effect/sql/SqlClient";
import * as Saml from "../src/Saml.ts";

const all = Auth.make([Organization.Organization, Saml.Saml]).migrations;

const named = (suffix: string) => {
  const found = all.find((migration) => migration.name.endsWith(suffix));
  if (found === undefined) throw new Error(`no migration ${suffix}`);
  return found;
};
const organizationClaims = named("create_organization_domain_claim");
const samlBackfill = named("claim_saml_connection_domains");
const uniquePerProtocol = named("organization_domain_claim_unique_domain_protocol");
const dropOauthDomains = named("drop_organization_oauth_connection_domain");
const dropSamlDomains = named("drop_saml_connection_domain");

/** Every migration but the two this release adds (and the unique index over the claim table they create): the database as it was before it. */
const before = all.filter(
  (migration) =>
    migration !== organizationClaims &&
    migration !== samlBackfill &&
    migration !== uniquePerProtocol &&
    migration !== dropOauthDomains &&
    migration !== dropSamlDomains,
);

/** The migrations that precede `migration` in the ledger: the database as it was before it. */
const beforeOf = (migration: (typeof all)[number]) => all.slice(0, all.indexOf(migration));

const seed = (rows: {
  readonly oauth: ReadonlyArray<readonly [domain: string, org: string]>;
  readonly saml: ReadonlyArray<readonly [domain: string, org: string]>;
}) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* Migrations.run(before);
    for (const [index, [domain, org]] of rows.oauth.entries()) {
      yield* sql`INSERT INTO organization_oauth_connection_domain (domain, "connectionId", "organizationId") VALUES (${domain}, ${`oidc-${index}`}, ${org})`;
    }
    for (const [index, [domain, org]] of rows.saml.entries()) {
      yield* sql`INSERT INTO saml_connection (id, "organizationId", name, "idpEntityId", "ssoUrl", "idpCertificates", "createdAt", "updatedAt") VALUES (${`saml-${index}`}, ${org}, 'x', 'e', 'https://idp.example.com', '[]', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`;
      yield* sql`INSERT INTO saml_connection_domain (domain, "connectionId") VALUES (${domain}, ${`saml-${index}`})`;
    }
  });

const claims = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{
    readonly domain: string;
    readonly protocol: string;
    readonly organizationId: string;
  }>`SELECT domain, protocol, "organizationId" FROM organization_domain_claim ORDER BY domain, protocol`;
  const owners = yield* sql<{
    readonly domain: string;
  }>`SELECT domain FROM organization_domain_owner ORDER BY domain`;
  return { rows, owners: owners.map((row) => row.domain) };
});

describe("the domain-claim backfill", () => {
  it.effect("claims every stored OIDC and SAML domain for its organization", () =>
    Effect.gen(function* () {
      yield* seed({
        oauth: [["acme.example", "org-1"]],
        saml: [
          ["acme.example", "org-1"],
          ["other.example", "org-2"],
        ],
      });
      yield* Migrations.run([organizationClaims], { table: "upgrade_organization" });
      yield* Migrations.run([samlBackfill], { table: "upgrade_saml" });
      const { rows, owners } = yield* claims;
      assert.deepStrictEqual(
        rows.map((row) => [row.domain, row.protocol, row.organizationId]),
        [
          ["acme.example", "oauth", "org-1"],
          ["acme.example", "saml", "org-1"],
          ["other.example", "saml", "org-2"],
        ],
      );
      assert.deepStrictEqual(owners, ["acme.example", "other.example"]);
    }).pipe(Effect.provide(TestSql.layer("saml_DomainClaimBackfill"))),
  );

  it.effect(
    "fails, naming the domain, when two organizations hold it over different protocols",
    () =>
      Effect.gen(function* () {
        yield* seed({
          oauth: [["acme.example", "org-1"]],
          saml: [["acme.example", "org-2"]],
        });
        yield* Migrations.run([organizationClaims], { table: "upgrade_organization" });
        const outcome = yield* Effect.exit(
          Migrations.run([samlBackfill], { table: "upgrade_saml" }),
        );
        assert.isTrue(Exit.isFailure(outcome));
        assert.include(String(outcome), "acme.example");
        assert.include(String(outcome), "BEH-EA-317");
        // Nothing was claimed: the failed migration rolled back.
        assert.deepStrictEqual(
          (yield* claims).rows.map((row) => row.protocol),
          ["oauth"],
        );
      }).pipe(Effect.provide(TestSql.layer("saml_DomainClaimClash"))),
  );
});

// DOM-03: the SAML domain table is dropped only once the claims answer exactly the routes it stored.
const dropUpgrade = Migrations.run([dropSamlDomains], { table: "upgrade_saml" });

const insertSamlConnection = (id: string, organizationId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`INSERT INTO saml_connection (id, "organizationId", name, "idpEntityId", "ssoUrl", "idpCertificates", "createdAt", "updatedAt") VALUES (${id}, ${organizationId}, 'x', 'e', 'https://idp.example.com', '[]', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`;
  });

const insertSamlDomain = (domain: string, connectionId: string) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`INSERT INTO saml_connection_domain (domain, "connectionId") VALUES (${domain}, ${connectionId})`;
  });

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
  return Exit.isSuccess(yield* Effect.exit(sql`SELECT 1 FROM saml_connection_domain`));
});

describe("dropping saml_connection_domain", () => {
  it("runs after the organization ledger drops its own table", () => {
    const names = all.map((migration) => migration.name);
    assert.isBelow(
      names.findIndex((name) => name.endsWith("drop_organization_oauth_connection_domain")),
      names.findIndex((name) => name.endsWith("drop_saml_connection_domain")),
    );
  });

  it.effect("keeps a consistent store as it is, and the table is gone", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropSamlDomains));
      yield* insertSamlConnection("s1", "org-1");
      yield* insertSamlDomain("b.example", "s1");
      yield* insertSamlDomain("a.example", "s1");
      yield* insertClaim("b.example", "s1", "saml");
      yield* insertClaim("a.example", "s1", "saml");
      yield* dropUpgrade;
      assert.deepStrictEqual(yield* claimsOf, [
        "a.example|s1|saml|org-1",
        "b.example|s1|saml|org-1",
      ]);
      assert.deepStrictEqual(yield* ownersOf, ["a.example|org-1", "b.example|org-1"]);
      assert.isFalse(yield* domainTableExists);
    }).pipe(Effect.provide(TestSql.layer("saml_DropSamlDomainsConsistent"))),
  );

  it.effect("re-claims a stored domain whose claim and owner are missing", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropSamlDomains));
      yield* insertSamlConnection("s1", "org-1");
      yield* insertSamlDomain("acme.example", "s1");
      yield* dropUpgrade;
      assert.deepStrictEqual(yield* claimsOf, ["acme.example|s1|saml|org-1"]);
      assert.deepStrictEqual(yield* ownersOf, ["acme.example|org-1"]);
      assert.isFalse(yield* domainTableExists);
    }).pipe(Effect.provide(TestSql.layer("saml_DropSamlDomainsBackfilled"))),
  );

  it.effect(
    "fails naming the domain and connection when another organization owns the domain, drops nothing, and migrates once it is released",
    () =>
      Effect.gen(function* () {
        yield* Migrations.run(beforeOf(dropSamlDomains));
        yield* insertSamlConnection("s1", "org-1");
        yield* insertSamlDomain("acme.example", "s1");
        yield* insertClaim("acme.example", "c9", "oauth", "org-2");
        const outcome = String(yield* Effect.exit(dropUpgrade));
        assert.include(outcome, "acme.example -> s1 (no claim)");
        assert.include(outcome, "BEH-EA-317");
        assert.isTrue(yield* domainTableExists);
        assert.deepStrictEqual(yield* claimsOf, ["acme.example|c9|oauth|org-2"]);
        assert.deepStrictEqual(yield* ownersOf, ["acme.example|org-2"]);
        const sql = yield* SqlClient.SqlClient;
        yield* sql`DELETE FROM organization_domain_claim WHERE "connectionId" = 'c9'`;
        yield* sql`DELETE FROM organization_domain_owner WHERE "organizationId" = 'org-2'`;
        yield* dropUpgrade;
        assert.deepStrictEqual(yield* claimsOf, ["acme.example|s1|saml|org-1"]);
        assert.isFalse(yield* domainTableExists);
      }).pipe(Effect.provide(TestSql.layer("saml_DropSamlDomainsClash"))),
  );

  it.effect("fails naming a saml claim that no stored domain backs", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropSamlDomains));
      yield* insertClaim("ghost.example", "s-ghost", "saml");
      const outcome = String(yield* Effect.exit(dropUpgrade));
      assert.include(outcome, "ghost.example -> s-ghost (claim whose connection is gone)");
      assert.isTrue(yield* domainTableExists);
    }).pipe(Effect.provide(TestSql.layer("saml_DropSamlDomainsExtraClaim"))),
  );

  it.effect(
    "names the remedy for an orphan claim and the claim of a live connection without a stored domain",
    () =>
      Effect.gen(function* () {
        yield* Migrations.run(beforeOf(dropSamlDomains));
        yield* insertSamlConnection("s1", "org-1");
        yield* insertClaim("live.example", "s1", "saml");
        yield* insertClaim("ghost.example", "s-ghost", "saml");
        const outcome = String(yield* Effect.exit(dropUpgrade));
        assert.include(outcome, "live.example -> s1 (claim without a stored domain)");
        assert.include(outcome, "ghost.example -> s-ghost (claim whose connection is gone)");
        assert.include(outcome, "delete a claim whose connection is gone");
        assert.include(outcome, "Run this migration before the new code serves writes");
        assert.isTrue(yield* domainTableExists);
      }).pipe(Effect.provide(TestSql.layer("saml_DropSamlDomainsExtraLive"))),
  );

  it.effect("drops a stored domain whose connection row is gone, claiming nothing for it", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropSamlDomains));
      yield* insertSamlDomain("orphan.example", "s-gone");
      yield* dropUpgrade;
      assert.deepStrictEqual(yield* claimsOf, []);
      assert.deepStrictEqual(yield* ownersOf, []);
      assert.isFalse(yield* domainTableExists);
    }).pipe(Effect.provide(TestSql.layer("saml_DropSamlDomainsOrphanRow"))),
  );

  it.effect("migrates an empty domain table", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropSamlDomains));
      yield* dropUpgrade;
      assert.isFalse(yield* domainTableExists);
    }).pipe(Effect.provide(TestSql.layer("saml_DropSamlDomainsEmpty"))),
  );

  it.effect("names the offenders sorted by domain, whatever the insertion order", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropSamlDomains));
      yield* insertSamlConnection("s1", "org-1");
      yield* insertSamlDomain("zeta.example", "s1");
      yield* insertSamlDomain("alpha.example", "s1");
      yield* insertClaim("zeta.example", "c8", "oauth", "org-2");
      yield* insertClaim("alpha.example", "c9", "oauth", "org-2");
      const outcome = String(yield* Effect.exit(dropUpgrade));
      assert.include(outcome, "alpha.example -> s1");
      assert.include(outcome, "zeta.example -> s1");
      assert.isBelow(outcome.indexOf("alpha.example"), outcome.indexOf("zeta.example"));
    }).pipe(Effect.provide(TestSql.layer("saml_DropSamlDomainsOrdering"))),
  );

  it.effect("one lost route among several fails the whole migration and inserts nothing", () =>
    Effect.gen(function* () {
      yield* Migrations.run(beforeOf(dropSamlDomains));
      yield* insertSamlConnection("s1", "org-1");
      yield* insertSamlDomain("a.example", "s1");
      yield* insertSamlDomain("b.example", "s1");
      yield* insertSamlDomain("c.example", "s1");
      yield* insertClaim("b.example", "c9", "oauth", "org-2");
      const outcome = String(yield* Effect.exit(dropUpgrade));
      assert.include(outcome, "b.example -> s1");
      assert.deepStrictEqual(yield* claimsOf, ["b.example|c9|oauth|org-2"]);
      assert.deepStrictEqual(yield* ownersOf, ["b.example|org-2"]);
      assert.isTrue(yield* domainTableExists);
    }).pipe(Effect.provide(TestSql.layer("saml_DropSamlDomainsAdjacency"))),
  );
});

// BEH-EA-317 (DOM-01, phase 10): upgrading a database whose claim table may hold the same domain twice over one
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

/** Every migration but the one this release adds: the database as it was before it. */
const before = all.filter((migration) => migration !== uniquePerProtocol);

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

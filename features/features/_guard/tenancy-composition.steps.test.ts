// TEN-01 pin (phase 12 Wave 0): the real composition's tenancy and RLS coverage, frozen before the
// catalogue move. Not a Gherkin feature: a repository guard that lives beside the suite (the
// `*.steps.test.ts` name is what the runner and both tsconfigs already pick up, as `world-table.steps.test.ts`).
//
// `features/` is the one place that can import all 17 first-party plugins without a new package edge, so the
// composition's declarations live here: `auth.tenancy` as 33 rendered entries in link order, and the full
// `{ covered, skipped }` of `coverage` for `includeKeyed` x `includeDirectory` (K0D0, K0D1, K1D0, K1D1).
// The literals are generated from a run of the tree at commit 841a195a9cc1be3fe6b4a039d9417fa4b89a5d80 (12-BASELINE.md), never by
// hand, never a snapshot. This file is never edited after its add commit, except by a `Pin change:` commit
// that changes the coverage import and the one `coverageOf` line below, nothing else.
// The SQLite case proves every covered table and column exists after migrating the whole composition. The
// Postgres describe runs only when `AWTHAQ_POSTGRES_URL` is set, which for this directory means the full
// no-file `pnpm test:pg` (a `features/` file is not reachable through `pnpm test:pg <file>`).
import { Migrations } from "@awthaq/core";
import { TenancyCatalogue, TenantScope } from "@awthaq/sql";
import { TestSql } from "@awthaq/test";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import { everyFirstPartyPlugin } from "../../step-definitions/shared/FirstPartyComposition.ts";

const coverageOf = TenancyCatalogue.coverage;

const auth = everyFirstPartyPlugin();

const SKIP = "its parent table is not covered by this call";

const column = (table: string, on: string) => ({ table, kind: "column" as const, column: on });
const tenant = (table: string) => column(table, "tenantId");
const derived = (table: string, parent: string, via: string) => ({
  table,
  kind: "parent" as const,
  parent,
  via,
  parentKey: "id",
});

type Entry = (typeof auth.tenancy)[number];

const render = (entry: Entry): string => {
  const tenancy = entry.tenancy;
  const head = `${entry.plugin}:${entry.table}`;
  switch (tenancy._tag) {
    case "Partitioned":
      return `${head}:Partitioned(${tenancy.column})`;
    case "Keyed":
      return `${head}:Keyed(${tenancy.column})`;
    case "Derived":
      return `${head}:Derived(${tenancy.parent}.${tenancy.parentKey} via ${tenancy.via})`;
    case "Global":
      return `${head}:Global`;
  }
};

const TENANCY: ReadonlyArray<string> = [
  "jwt:jwt_signing_key:Global",
  "jwt:jwt_token_revocation:Global",
  "admin:admin_impersonation:Partitioned(tenantId)",
  "admin:admin_impersonation_chain:Global",
  "device_authorization:device_authorization_grant:Global",
  "device_authorization:device_authorization_client:Global",
  "claims:claims_user:Global",
  "roles:roles_assignments:Global",
  "organization:organization_org:Keyed(id)",
  "organization:organization_membership:Keyed(organizationId)",
  "organization:organization_invitation:Keyed(organizationId)",
  "organization:organization_team:Keyed(organizationId)",
  "organization:organization_team_membership:Derived(organization_team.id via teamId)",
  "organization:organization_team_closure:Derived(organization_team.id via descendantId)",
  "organization:organization_role:Keyed(organizationId)",
  "organization:organization_active_context:Derived(sessions.id via sessionId)",
  "organization:organization_oauth_connection:Keyed(organizationId)",
  "organization:organization_domain_owner:Keyed(organizationId)",
  "organization:organization_domain_claim:Keyed(organizationId)",
  "two_factor:two_factor_secret:Global",
  "two_factor:two_factor_recovery_code:Global",
  "webhooks:webhooks_endpoint:Partitioned(tenantId)",
  "webhooks:webhooks_delivery:Derived(webhooks_endpoint.id via endpointId)",
  "passkey:passkey_credential:Global",
  "passkey:passkey_challenge:Global",
  "passkey:passkey_user_handle:Global",
  "apikey:apikey_key:Global",
  "apikey:apikey_client:Global",
  "scim:scim_connection:Keyed(organizationId)",
  "scim:scim_resource:Derived(scim_connection.id via scimConnectionId)",
  "saml:saml_connection:Keyed(organizationId)",
  "saml:saml_sp_key:Derived(saml_connection.id via connectionId)",
  "saml:saml_session:Derived(saml_connection.id via connectionId)",
];

const K0D0 = {
  covered: [
    tenant("sessions"),
    tenant("verification_tokens"),
    tenant("verification_reservations"),
    tenant("auth_audit_log"),
    tenant("admin_impersonation"),
    tenant("webhooks_endpoint"),
    derived("organization_active_context", "sessions", "sessionId"),
    derived("webhooks_delivery", "webhooks_endpoint", "endpointId"),
  ],
  skipped: [
    { table: "organization_team_membership", reason: SKIP },
    { table: "organization_team_closure", reason: SKIP },
    { table: "scim_resource", reason: SKIP },
    { table: "saml_sp_key", reason: SKIP },
    { table: "saml_session", reason: SKIP },
  ],
};

const K0D1 = {
  covered: [
    tenant("sessions"),
    tenant("verification_tokens"),
    tenant("verification_reservations"),
    tenant("auth_audit_log"),
    tenant("users"),
    tenant("accounts"),
    tenant("admin_impersonation"),
    tenant("webhooks_endpoint"),
    derived("organization_active_context", "sessions", "sessionId"),
    derived("webhooks_delivery", "webhooks_endpoint", "endpointId"),
  ],
  skipped: [
    { table: "organization_team_membership", reason: SKIP },
    { table: "organization_team_closure", reason: SKIP },
    { table: "scim_resource", reason: SKIP },
    { table: "saml_sp_key", reason: SKIP },
    { table: "saml_session", reason: SKIP },
  ],
};

const K1D0 = {
  covered: [
    tenant("sessions"),
    tenant("verification_tokens"),
    tenant("verification_reservations"),
    tenant("auth_audit_log"),
    tenant("admin_impersonation"),
    column("organization_org", "id"),
    column("organization_membership", "organizationId"),
    column("organization_invitation", "organizationId"),
    column("organization_team", "organizationId"),
    column("organization_role", "organizationId"),
    column("organization_oauth_connection", "organizationId"),
    column("organization_domain_owner", "organizationId"),
    column("organization_domain_claim", "organizationId"),
    tenant("webhooks_endpoint"),
    column("scim_connection", "organizationId"),
    column("saml_connection", "organizationId"),
    derived("organization_team_membership", "organization_team", "teamId"),
    derived("organization_team_closure", "organization_team", "descendantId"),
    derived("organization_active_context", "sessions", "sessionId"),
    derived("webhooks_delivery", "webhooks_endpoint", "endpointId"),
    derived("scim_resource", "scim_connection", "scimConnectionId"),
    derived("saml_sp_key", "saml_connection", "connectionId"),
    derived("saml_session", "saml_connection", "connectionId"),
  ],
  skipped: [],
};

const K1D1 = {
  covered: [
    tenant("sessions"),
    tenant("verification_tokens"),
    tenant("verification_reservations"),
    tenant("auth_audit_log"),
    tenant("users"),
    tenant("accounts"),
    tenant("admin_impersonation"),
    column("organization_org", "id"),
    column("organization_membership", "organizationId"),
    column("organization_invitation", "organizationId"),
    column("organization_team", "organizationId"),
    column("organization_role", "organizationId"),
    column("organization_oauth_connection", "organizationId"),
    column("organization_domain_owner", "organizationId"),
    column("organization_domain_claim", "organizationId"),
    tenant("webhooks_endpoint"),
    column("scim_connection", "organizationId"),
    column("saml_connection", "organizationId"),
    derived("organization_team_membership", "organization_team", "teamId"),
    derived("organization_team_closure", "organization_team", "descendantId"),
    derived("organization_active_context", "sessions", "sessionId"),
    derived("webhooks_delivery", "webhooks_endpoint", "endpointId"),
    derived("scim_resource", "scim_connection", "scimConnectionId"),
    derived("saml_sp_key", "saml_connection", "connectionId"),
    derived("saml_session", "saml_connection", "connectionId"),
  ],
  skipped: [],
};

const names = (combination: { readonly covered: ReadonlyArray<{ readonly table: string }> }) =>
  combination.covered.map((cover) => cover.table).sort();

describe("the real composition's tenancy (TEN-01)", () => {
  it("auth.tenancy: 33 entries in link order", () => {
    assert.deepStrictEqual(auth.tenancy.map(render), TENANCY);
  });

  it("K0D0: the default operator call covers 8 tables and skips 5", () => {
    assert.deepStrictEqual(
      coverageOf({ plugins: auth.tenancy, includeKeyed: false, includeDirectory: false }),
      K0D0,
    );
  });

  it("K0D1: includeDirectory covers 10 tables and skips 5", () => {
    assert.deepStrictEqual(
      coverageOf({ plugins: auth.tenancy, includeKeyed: false, includeDirectory: true }),
      K0D1,
    );
  });

  it("K1D0: includeKeyed covers 23 tables and skips none", () => {
    assert.deepStrictEqual(
      coverageOf({ plugins: auth.tenancy, includeKeyed: true, includeDirectory: false }),
      K1D0,
    );
  });

  it("K1D1: both options cover 25 tables and skip none", () => {
    assert.deepStrictEqual(
      coverageOf({ plugins: auth.tenancy, includeKeyed: true, includeDirectory: true }),
      K1D1,
    );
  });

  it.effect(
    "every covered table and column exists after migrating the whole composition",
    () =>
      Effect.gen(function* () {
        yield* Migrations.apply(auth.migrations);
        const shape = yield* TestSql.schemaOf;
        const columnsOf = (table: string) =>
          (shape.tables[table] ?? []).map((existing) => existing.name);
        const missing: Array<string> = [];
        for (const entry of auth.tenancy) {
          if (shape.tables[entry.table] === undefined) missing.push(entry.table);
        }
        for (const cover of K1D1.covered) {
          if (shape.tables[cover.table] === undefined) {
            missing.push(cover.table);
          } else if (cover.kind === "column") {
            if (!columnsOf(cover.table).includes(cover.column)) {
              missing.push(`${cover.table}.${cover.column}`);
            }
          } else {
            if (!columnsOf(cover.table).includes(cover.via)) {
              missing.push(`${cover.table}.${cover.via}`);
            }
            if (!columnsOf(cover.parent).includes(cover.parentKey)) {
              missing.push(`${cover.parent}.${cover.parentKey}`);
            }
          }
        }
        assert.deepStrictEqual(missing, []);
      }).pipe(Effect.provide(TestSql.layer("features_tenancy_composition"))),
    { timeout: 120_000 },
  );
});

describe.skipIf(process.env["AWTHAQ_POSTGRES_URL"] === undefined)(
  "Postgres: enableRls over the real composition",
  () => {
    it.effect(
      "leaves exactly the covered tables with the awthaq_tenant policy, RLS enabled and forced",
      () =>
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          // `pg_policy` row order is not a contract (research A2): the table names are compared as a set.
          const withPolicy = sql<{
            readonly relname: string;
            readonly relrowsecurity: boolean;
            readonly relforcerowsecurity: boolean;
          }>`
            SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
            FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
            WHERE p.polname = 'awthaq_tenant' AND c.relnamespace = current_schema()::regnamespace`;
          const anyRls = sql<{ readonly relname: string }>`
            SELECT relname FROM pg_class
            WHERE relnamespace = current_schema()::regnamespace AND relkind = 'r'
              AND (relrowsecurity OR relforcerowsecurity)`;
          const policyNames = Effect.map(withPolicy, (rows) =>
            rows.map((row) => row.relname).sort(),
          );

          yield* Migrations.apply(auth.migrations);
          yield* TenantScope.enableRls({
            plugins: auth.tenancy,
            includeKeyed: true,
            includeDirectory: true,
          });
          const enabled = yield* withPolicy;
          assert.deepStrictEqual(enabled.map((row) => row.relname).sort(), names(K1D1));
          assert.isTrue(enabled.every((row) => row.relrowsecurity && row.relforcerowsecurity));

          yield* TenantScope.disableRls;
          assert.deepStrictEqual(yield* policyNames, []);
          assert.deepStrictEqual(yield* anyRls, []);

          yield* TenantScope.enableRls({ plugins: auth.tenancy });
          assert.deepStrictEqual(yield* policyNames, names(K0D0));
          yield* TenantScope.disableRls;
        }).pipe(Effect.provide(TestSql.layer("features_tenancy_composition_rls"))),
      { timeout: 120_000 },
    );
  },
);

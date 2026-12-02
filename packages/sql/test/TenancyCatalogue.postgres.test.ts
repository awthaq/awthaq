// TEN-01/TEN-03 pin (phase 12 Wave 0), real Postgres only: skips without `AWTHAQ_POSTGRES_URL`, and runs by file
// with `pnpm test:pg packages/sql/test/TenancyCatalogue.postgres.test.ts`.
//
// Stub tables stand in for the real composition's 33 declarations (the features pin
// `features/features/_guard/tenancy-composition.steps.test.ts` proves the composition itself): `DECLARED` is
// that file's `TENANCY` literal rebuilt with the `TenantScoped` constructors. Case A runs `enableRls` over them
// and reads back, from `pg_policy`, `pg_class` and `pg_policies`, which tables carry the `awthaq_tenant` policy,
// that RLS is enabled and forced on each, and the policy text of each. Case B pins the one plain-`Error`
// identifier refusal in the tree (`TenantScope.enableRls`), and records that `enableRls` is not atomic: the
// four partitioned core tables already hold their policy when the bad table throws (pre-existing, out of scope).
// The literals are generated from a run of the tree at commit 841a195a9cc1be3fe6b4a039d9417fa4b89a5d80 (12-BASELINE.md), never by
// hand, and this file is never edited after its add commit. It names no `TenantScope` type and no `coverage`,
// so the catalogue move never has to touch it.
import { assert, describe, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";
import * as CoreMigrations from "../src/CoreMigrations.ts";
import * as TenantScope from "../src/TenantScope.ts";
import * as TenantScoped from "../src/TenantScoped.ts";
import * as TestSql from "../../test/src/TestSql.ts";

const skip = process.env["AWTHAQ_POSTGRES_URL"] === undefined;

// The 33 declarations of the 17 first-party plugins, in link order (the features pin's `TENANCY`).
const DECLARED = [
  { plugin: "jwt", table: "jwt_signing_key", tenancy: TenantScoped.global("stub") },
  { plugin: "jwt", table: "jwt_token_revocation", tenancy: TenantScoped.global("stub") },
  { plugin: "admin", table: "admin_impersonation", tenancy: TenantScoped.partitioned() },
  { plugin: "admin", table: "admin_impersonation_chain", tenancy: TenantScoped.global("stub") },
  {
    plugin: "device_authorization",
    table: "device_authorization_grant",
    tenancy: TenantScoped.global("stub"),
  },
  {
    plugin: "device_authorization",
    table: "device_authorization_client",
    tenancy: TenantScoped.global("stub"),
  },
  { plugin: "claims", table: "claims_user", tenancy: TenantScoped.global("stub") },
  { plugin: "roles", table: "roles_assignments", tenancy: TenantScoped.global("stub") },
  { plugin: "organization", table: "organization_org", tenancy: TenantScoped.keyed("id") },
  {
    plugin: "organization",
    table: "organization_membership",
    tenancy: TenantScoped.keyed("organizationId"),
  },
  {
    plugin: "organization",
    table: "organization_invitation",
    tenancy: TenantScoped.keyed("organizationId"),
  },
  {
    plugin: "organization",
    table: "organization_team",
    tenancy: TenantScoped.keyed("organizationId"),
  },
  {
    plugin: "organization",
    table: "organization_team_membership",
    tenancy: TenantScoped.derived("organization_team", "teamId"),
  },
  {
    plugin: "organization",
    table: "organization_team_closure",
    tenancy: TenantScoped.derived("organization_team", "descendantId"),
  },
  {
    plugin: "organization",
    table: "organization_role",
    tenancy: TenantScoped.keyed("organizationId"),
  },
  {
    plugin: "organization",
    table: "organization_active_context",
    tenancy: TenantScoped.derived("sessions", "sessionId"),
  },
  {
    plugin: "organization",
    table: "organization_oauth_connection",
    tenancy: TenantScoped.keyed("organizationId"),
  },
  {
    plugin: "organization",
    table: "organization_domain_owner",
    tenancy: TenantScoped.keyed("organizationId"),
  },
  {
    plugin: "organization",
    table: "organization_domain_claim",
    tenancy: TenantScoped.keyed("organizationId"),
  },
  { plugin: "two_factor", table: "two_factor_secret", tenancy: TenantScoped.global("stub") },
  { plugin: "two_factor", table: "two_factor_recovery_code", tenancy: TenantScoped.global("stub") },
  { plugin: "webhooks", table: "webhooks_endpoint", tenancy: TenantScoped.partitioned() },
  {
    plugin: "webhooks",
    table: "webhooks_delivery",
    tenancy: TenantScoped.derived("webhooks_endpoint", "endpointId"),
  },
  { plugin: "passkey", table: "passkey_credential", tenancy: TenantScoped.global("stub") },
  { plugin: "passkey", table: "passkey_challenge", tenancy: TenantScoped.global("stub") },
  { plugin: "passkey", table: "passkey_user_handle", tenancy: TenantScoped.global("stub") },
  { plugin: "apikey", table: "apikey_key", tenancy: TenantScoped.global("stub") },
  { plugin: "apikey", table: "apikey_client", tenancy: TenantScoped.global("stub") },
  { plugin: "scim", table: "scim_connection", tenancy: TenantScoped.keyed("organizationId") },
  {
    plugin: "scim",
    table: "scim_resource",
    tenancy: TenantScoped.derived("scim_connection", "scimConnectionId"),
  },
  { plugin: "saml", table: "saml_connection", tenancy: TenantScoped.keyed("organizationId") },
  {
    plugin: "saml",
    table: "saml_sp_key",
    tenancy: TenantScoped.derived("saml_connection", "connectionId"),
  },
  {
    plugin: "saml",
    table: "saml_session",
    tenancy: TenantScoped.derived("saml_connection", "connectionId"),
  },
];

// The tables the composition covers by default (K0D0) and with both options (K1D1), sorted: a set, since
// `pg_policy` row order is not a contract.
const K0D0_TABLES = [
  "admin_impersonation",
  "auth_audit_log",
  "organization_active_context",
  "sessions",
  "verification_reservations",
  "verification_tokens",
  "webhooks_delivery",
  "webhooks_endpoint",
];

const K1D1_TABLES = [
  "accounts",
  "admin_impersonation",
  "auth_audit_log",
  "organization_active_context",
  "organization_domain_claim",
  "organization_domain_owner",
  "organization_invitation",
  "organization_membership",
  "organization_oauth_connection",
  "organization_org",
  "organization_role",
  "organization_team",
  "organization_team_closure",
  "organization_team_membership",
  "saml_connection",
  "saml_session",
  "saml_sp_key",
  "scim_connection",
  "scim_resource",
  "sessions",
  "users",
  "verification_reservations",
  "verification_tokens",
  "webhooks_delivery",
  "webhooks_endpoint",
];

// `pg_policies.qual` of each K1D1 table after `enableRls`, on Debian `postgres:16`.
const POLICY_TEXT = [
  {
    tablename: "accounts",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"tenantId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "admin_impersonation",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"tenantId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "auth_audit_log",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"tenantId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "organization_active_context",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (EXISTS ( SELECT 1\n   FROM sessions p\n  WHERE (p.id = organization_active_context.\"sessionId\"))))",
  },
  {
    tablename: "organization_domain_claim",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"organizationId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "organization_domain_owner",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"organizationId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "organization_invitation",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"organizationId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "organization_membership",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"organizationId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "organization_oauth_connection",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"organizationId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "organization_org",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (id = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "organization_role",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"organizationId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "organization_team",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"organizationId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "organization_team_closure",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (EXISTS ( SELECT 1\n   FROM organization_team p\n  WHERE (p.id = organization_team_closure.\"descendantId\"))))",
  },
  {
    tablename: "organization_team_membership",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (EXISTS ( SELECT 1\n   FROM organization_team p\n  WHERE (p.id = organization_team_membership.\"teamId\"))))",
  },
  {
    tablename: "saml_connection",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"organizationId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "saml_session",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (EXISTS ( SELECT 1\n   FROM saml_connection p\n  WHERE (p.id = saml_session.\"connectionId\"))))",
  },
  {
    tablename: "saml_sp_key",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (EXISTS ( SELECT 1\n   FROM saml_connection p\n  WHERE (p.id = saml_sp_key.\"connectionId\"))))",
  },
  {
    tablename: "scim_connection",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"organizationId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "scim_resource",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (EXISTS ( SELECT 1\n   FROM scim_connection p\n  WHERE (p.id = scim_resource.\"scimConnectionId\"))))",
  },
  {
    tablename: "sessions",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"tenantId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "users",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"tenantId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "verification_reservations",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"tenantId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "verification_tokens",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"tenantId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
  {
    tablename: "webhooks_delivery",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (EXISTS ( SELECT 1\n   FROM webhooks_endpoint p\n  WHERE (p.id = webhooks_delivery.\"endpointId\"))))",
  },
  {
    tablename: "webhooks_endpoint",
    qual: "((NULLIF(current_setting('awthaq.tenant_id'::text, true), ''::text) IS NULL) OR (\"tenantId\" = current_setting('awthaq.tenant_id'::text, true)))",
  },
];

describe.skipIf(skip)("Postgres: RLS coverage DDL (TEN-01)", () => {
  // Core tables from the core migrations, one stub table per non-Global declaration: `id` plus the one column
  // its policy reads (a Partitioned or Keyed column, or a Derived `via`).
  const createStubs = Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* Migrator.make({})({ loader: CoreMigrations.coreMigrations });
    for (const entry of DECLARED) {
      const tenancy = entry.tenancy;
      if (tenancy._tag === "Global") continue;
      const own = tenancy._tag === "Derived" ? tenancy.via : tenancy.column;
      yield* sql.unsafe(
        own === "id"
          ? `CREATE TABLE "${entry.table}" (id TEXT PRIMARY KEY)`
          : `CREATE TABLE "${entry.table}" (id TEXT PRIMARY KEY, "${own}" TEXT)`,
      );
    }
  });

  it.effect(
    "enableRls over the composition's declarations covers exactly the pinned tables",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const withPolicy = sql<{
          readonly relname: string;
          readonly relrowsecurity: boolean;
          readonly relforcerowsecurity: boolean;
        }>`
          SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
          FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
          WHERE p.polname = 'awthaq_tenant' AND c.relnamespace = current_schema()::regnamespace`;
        const policyNames = Effect.map(withPolicy, (rows) => rows.map((row) => row.relname).sort());
        const anyRls = sql<{ readonly relname: string }>`
          SELECT relname FROM pg_class
          WHERE relnamespace = current_schema()::regnamespace AND relkind = 'r'
            AND (relrowsecurity OR relforcerowsecurity)`;
        const policyText = sql<{ readonly tablename: string; readonly qual: string }>`
          SELECT tablename, qual FROM pg_policies
          WHERE policyname = 'awthaq_tenant' AND schemaname = current_schema()
          ORDER BY tablename`;

        yield* createStubs;
        yield* TenantScope.enableRls({
          plugins: DECLARED,
          includeKeyed: true,
          includeDirectory: true,
        });
        const enabled = yield* withPolicy;
        assert.deepStrictEqual(enabled.map((row) => row.relname).sort(), K1D1_TABLES);
        assert.isTrue(enabled.every((row) => row.relrowsecurity && row.relforcerowsecurity));
        assert.deepStrictEqual(yield* policyText, POLICY_TEXT);

        yield* TenantScope.disableRls;
        assert.deepStrictEqual(yield* policyNames, []);
        assert.deepStrictEqual(yield* anyRls, []);

        yield* TenantScope.enableRls({ plugins: DECLARED });
        assert.deepStrictEqual(yield* policyNames, K0D0_TABLES);
        yield* TenantScope.disableRls;
      }).pipe(Effect.provide(TestSql.layer("sql_tenancy_catalogue_pg_cover"))),
    { timeout: 60_000 },
  );

  it.effect(
    "enableRls refuses a non-plain identifier with a plain Error after covering the core tables",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* Migrator.make({})({ loader: CoreMigrations.coreMigrations });
        const exit = yield* TenantScope.enableRls({
          plugins: [{ plugin: "p", table: 'bad"t', tenancy: TenantScoped.partitioned() }],
        }).pipe(Effect.exit);
        assert.isTrue(Exit.isFailure(exit));
        if (!Exit.isFailure(exit)) return;
        const defect = Cause.squash(exit.cause);
        assert.instanceOf(defect, Error);
        if (!(defect instanceof Error)) return;
        assert.isFalse("_tag" in defect);
        assert.strictEqual(defect.message, 'awthaq: bad"t is not a plain SQL identifier');
        // Not atomic: the four partitioned core tables were covered before the bad table threw.
        const covered = yield* sql<{ readonly relname: string }>`
          SELECT c.relname FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
          WHERE p.polname = 'awthaq_tenant' AND c.relnamespace = current_schema()::regnamespace`;
        assert.deepStrictEqual(covered.map((row) => row.relname).sort(), [
          "auth_audit_log",
          "sessions",
          "verification_reservations",
          "verification_tokens",
        ]);
        yield* TenantScope.disableRls;
      }).pipe(Effect.provide(TestSql.layer("sql_tenancy_catalogue_pg_ident"))),
    { timeout: 60_000 },
  );
});

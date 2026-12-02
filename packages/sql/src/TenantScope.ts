// @awthaq/sql — TenantScope
//
// DRS-001/SAM-006 (wayfinder ticket 18, ADR-EA-018): the opt-in, database-level
// backstop under the `"tenantId"` column. Application code that forgets a tenant
// filter fails closed here instead of leaking another tenant's rows.
//
// Postgres only. Row-level security policies compare each row's `"tenantId"` to
// the transaction-local setting `awthaq.tenant_id`, which `withTenant` sets with
// `set_config(..., true)` (transaction-local, so pool-safe: a pooled connection
// never carries one request's tenant into the next). SQLite has no RLS; there
// `withTenant` only provides the ambient `TenantContext` and WHERE-discipline is
// the whole story (a SQLite deployment is typically embedded and single-tenant).
//
// Deliberately fail-open when *no* tenant is set (`awthaq.tenant_id` unset or
// empty): a single-tenant deployment, a migration and a maintenance script all
// run without a tenant and must keep working with RLS enabled. Isolation is
// enforced for exactly the work that runs inside `withTenant`.
//
// Plugin tables (plan 05, ADR-EA-018 decision 10): a plugin declares each table's tenancy and
// `Auth.make` exposes the declarations as `auth.tenancy`; `enableRls({ plugins: auth.tenancy })`
// covers declared Partitioned tables, and Derived tables through their parent's policy. Keyed
// (organization-id) tables are covered on request (`includeKeyed`). A witnessed cross-tenant
// statement lifts the policies for itself (`TenantScoped.lift`).
//
// Which tables: the *partitioned* tables (sessions, verification tokens and
// reservations, the audit log). `users` and `accounts` are the global identity
// directory (DRS-005, ADR-EA-018): sign-in resolves an email or a provider
// subject before any tenant is known, and one person may belong to several
// tenants, so RLS on them is opt-in through `includeDirectory`.
//
// Deployment notes (README "Data location & residency"): RLS is bypassed by
// superusers and by roles with `BYPASSRLS`, and — unless `FORCE` is set, which
// `enableRls` does — by the table owner. Run the application as a plain
// non-owner role for the guarantee to hold without depending on `FORCE`.

import { SqlTransaction, Tenant } from "@awthaq/ports";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as CoreTables from "./CoreTables.ts";
import * as TenancyCatalogue from "./TenancyCatalogue.ts";
import * as TenantScoped from "./TenantScoped.ts";

/** The setting the policies read; `withTenant` writes it. */
export const TENANT_SETTING = TenantScoped.TENANT_SETTING;

/** Per-user, per-request tables that partition by tenant: the catalogue's partitioned tables (`CoreTables`). */
export const partitionedTables: typeof CoreTables.partitionedTables = CoreTables.partitionedTables;

/** The global identity directory (DRS-005): unique across tenants, RLS only on request; the catalogue's directory tables (`CoreTables`). */
export const directoryTables: typeof CoreTables.directoryTables = CoreTables.directoryTables;

/** One plugin table and how it relates to the tenant: what `auth.tenancy` lists (the catalogue's). */
export type DeclaredTable = TenancyCatalogue.DeclaredTable;

/** What `enableRls` takes (the catalogue's `CoverageOptions`). */
export type RlsOptions = TenancyCatalogue.CoverageOptions;

const POLICY = "awthaq_tenant";

/** What one covered table's policy compares (the catalogue's). */
export type Coverage = TenancyCatalogue.Coverage;

const UNSET = `NULLIF(current_setting('${TENANT_SETTING}', true), '') IS NULL`;

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Identifiers reach DDL text, so every one is validated here (`Auth.make` validated them already). */
const identifier = (name: string) => {
  if (!IDENTIFIER.test(name)) throw new Error(`awthaq: ${name} is not a plain SQL identifier`);
  return `"${name}"`;
};

const usingExpression = (cover: TenancyCatalogue.Coverage) =>
  cover.kind === "column"
    ? `${UNSET} OR ${identifier(cover.column)} = current_setting('${TENANT_SETTING}', true)`
    : `${UNSET} OR EXISTS (SELECT 1 FROM ${identifier(cover.parent)} p WHERE p.${identifier(cover.parentKey)} = ${identifier(cover.table)}.${identifier(cover.via)})`;

/** Pure: the tables `enableRls(options)` covers (the catalogue's `coverage`). */
export const coverage = TenancyCatalogue.coverage;

/**
 * Enables (and forces) tenant RLS. Idempotent — safe to run on every deploy — and
 * a no-op off Postgres. Not a numbered migration on purpose: `CoreMigrations`
 * ids are a forward-only ledger every deployment must apply, while this is an
 * operator's choice that can be enabled and disabled again.
 */
export const enableRls = (options?: TenancyCatalogue.CoverageOptions) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const plan = TenancyCatalogue.coverage(options);
    yield* sql.onDialectOrElse({
      pg: () =>
        Effect.gen(function* () {
          for (const skipped of plan.skipped) {
            yield* Effect.logInfo("awthaq: RLS skipped a derived table").pipe(
              Effect.annotateLogs({ table: skipped.table, reason: skipped.reason }),
            );
          }
          yield* Effect.forEach(
            plan.covered,
            (cover) =>
              Effect.gen(function* () {
                const table = identifier(cover.table);
                yield* sql.unsafe(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
                yield* sql.unsafe(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
                yield* sql.unsafe(`DROP POLICY IF EXISTS ${POLICY} ON ${table}`);
                yield* sql.unsafe(
                  `CREATE POLICY ${POLICY} ON ${table} USING (${usingExpression(cover)})`,
                );
              }),
            { discard: true },
          );
        }),
      orElse: () => Effect.void,
    });
  });

/**
 * Removes what `enableRls` installed: the `awthaq_tenant` policy from **every** table that has
 * one (whatever was enabled earlier, plugin tables included), then `NO FORCE` / `DISABLE`.
 * Idempotent, no-op off Postgres.
 */
export const disableRls = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql.onDialectOrElse({
    pg: () =>
      Effect.gen(function* () {
        const policies = yield* sql<{
          readonly schemaname: string;
          readonly tablename: string;
        }>`SELECT schemaname, tablename FROM pg_policies
           WHERE policyname = ${POLICY} AND schemaname = current_schema()`;
        yield* Effect.forEach(
          policies,
          ({ tablename }) =>
            Effect.gen(function* () {
              const table = identifier(tablename);
              yield* sql.unsafe(`DROP POLICY IF EXISTS ${POLICY} ON ${table}`);
              yield* sql.unsafe(`ALTER TABLE ${table} NO FORCE ROW LEVEL SECURITY`);
              yield* sql.unsafe(`ALTER TABLE ${table} DISABLE ROW LEVEL SECURITY`);
            }),
          { discard: true },
        );
      }),
    orElse: () => Effect.void,
  });
});

/**
 * Runs `effect` as `tenantId`: provides the ambient `TenantContext` (so every
 * insert inside is stamped) and, on Postgres, runs it in one transaction whose
 * first statement sets `awthaq.tenant_id`, so RLS confines every read and write
 * inside to that tenant (`TenantScoped.InRlsScope` is true inside, so a witnessed
 * cross-tenant statement knows to lift it). Nests inside an outer transaction (savepoint).
 *
 * The transaction is the cost of the guarantee: `set_config(..., true)` is
 * transaction-local. Wrap the work that touches tenant data, not a whole process.
 */
export const withTenant =
  (tenantId: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const scoped = Tenant.withTenant(tenantId)(effect);
      return yield* sql.onDialectOrElse({
        pg: () =>
          SqlTransaction.transactional(sql)(
            Effect.andThen(
              sql`SELECT set_config(${TENANT_SETTING}, ${tenantId}, true)`,
              Effect.provideService(scoped, TenantScoped.InRlsScope, true),
            ),
          ),
        orElse: () => scoped,
      });
    });

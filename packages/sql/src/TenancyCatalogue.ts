// @awthaq/sql — TenancyCatalogue
//
// TEN-01..03 (phase 12, ADR-EA-018 decision 10): the one place that derives what a plugin's
// tenancy declarations mean. `declared` is the list `auth.tenancy` returns, `violations` is
// BEH-EA-328 (what `Auth.make` refuses at link time), `coverage` is BEH-EA-233 (the tables
// `TenantScope.enableRls` covers).
//
// It is a classification over declaration identifiers, not a schema (ADR-EA-004): no column
// lists, types or DDL live here. Validation and coverage resolve a Derived parent by two
// different rules on purpose: validation looks in the declaring plugin and its direct
// `dependsOn` (plus the stamped core tables), coverage looks by name over what this call
// already covers. `TenancyMatrixPins.test.ts` pins both.

import * as CoreTables from "./CoreTables.ts";
import { isPlain } from "./internal/Identifier.ts";
import type * as TenantScoped from "./TenantScoped.ts";

/** One plugin table and how it relates to the tenant: what `auth.tenancy` lists. */
export interface DeclaredTable {
  readonly plugin: string;
  readonly table: string;
  readonly tenancy: TenantScoped.Tenancy;
}

export interface CoverageOptions {
  /** Also cover `users` and `accounts`; only sensible when every read runs inside `withTenant`. */
  readonly includeDirectory?: boolean;
  /** `auth.tenancy`: the plugin tables to cover (Partitioned always; Derived through a covered parent). */
  readonly plugins?: ReadonlyArray<DeclaredTable>;
  /** Also cover Keyed tables (organization-id keyed), and Derived tables beneath them. Default false. */
  readonly includeKeyed?: boolean;
}

/** What one covered table's policy compares. */
export type Coverage =
  | { readonly table: string; readonly kind: "column"; readonly column: string }
  | {
      readonly table: string;
      readonly kind: "parent";
      readonly parent: string;
      readonly via: string;
      readonly parentKey: string;
    };

/** One refused declaration: which table, why (the `Auth/TenancyDeclarationInvalid` cause) and the detail text. */
export interface Violation {
  readonly plugin: string;
  readonly table: string;
  readonly cause: "Identifier" | "UnknownParent" | "GlobalParent" | "Cycle";
  readonly detail: string;
}

type Declaring = {
  readonly id: string;
  readonly tenancy?: Readonly<Record<string, TenantScoped.TableDeclaration>> | undefined;
};

/** Plan 05: every plugin table's declaration, in plugin order. */
export const declared = (plugins: ReadonlyArray<Declaring>): ReadonlyArray<DeclaredTable> =>
  plugins.flatMap((plugin) =>
    Object.entries(plugin.tenancy ?? {}).map(([table, declaration]) => ({
      plugin: plugin.id,
      table,
      tenancy: declaration.tenancy,
    })),
  );

const identifiersOf = (entry: DeclaredTable): ReadonlyArray<string> => {
  const tenancy = entry.tenancy;
  switch (tenancy._tag) {
    case "Partitioned":
    case "Keyed":
      return [entry.table, tenancy.column];
    case "Derived":
      return [entry.table, tenancy.parent, tenancy.via, tenancy.parentKey];
    case "Global":
      // Never reaches DDL (RLS skips Global tables), so a plugin id with a dot is not refused.
      return [];
  }
};

/**
 * BEH-EA-328: every refusal of a malformed declaration set, in the order `Auth.make` throws the
 * first: identifiers over every entry, then Derived parents, then Derived cycles. A Derived parent
 * is looked up in the declaring plugin and its direct `dependsOn`, then among the tenant-stamped
 * core tables; a cycle walk looks the next table up by name across every plugin.
 */
export const violations = (
  plugins: ReadonlyArray<
    Declaring & { readonly dependsOn: ReadonlyArray<{ readonly id: string }> }
  >,
): ReadonlyArray<Violation> => {
  const entries = declared(plugins);
  const found: Array<Violation> = [];
  const refuse = (entry: DeclaredTable, cause: Violation["cause"], detail: string) => {
    found.push({ plugin: entry.plugin, table: entry.table, cause, detail });
  };
  for (const entry of entries) {
    const bad = identifiersOf(entry).find((name) => !isPlain(name));
    if (bad !== undefined) refuse(entry, "Identifier", `"${bad}" is not a plain SQL identifier`);
  }
  for (const entry of entries) {
    const tenancy = entry.tenancy;
    if (tenancy._tag !== "Derived") continue;
    const plugin = plugins.find((candidate) => candidate.id === entry.plugin);
    const visible = new Set<string>([
      entry.plugin,
      ...(plugin?.dependsOn ?? []).map((dep) => dep.id),
    ]);
    const parent = entries.find(
      (candidate) => candidate.table === tenancy.parent && visible.has(candidate.plugin),
    );
    if (parent === undefined) {
      if (CoreTables.isStamped(tenancy.parent)) continue;
      refuse(
        entry,
        "UnknownParent",
        `its parent "${tenancy.parent}" is not a table of this plugin, of a plugin in its dependsOn, or a tenant-stamped core table`,
      );
    } else if (parent.tenancy._tag === "Global") {
      refuse(entry, "GlobalParent", `its parent "${tenancy.parent}" is declared Global`);
    }
  }
  for (const entry of entries) {
    const seen = new Set<string>([entry.table]);
    let current = entry.tenancy;
    while (current._tag === "Derived") {
      const parentName = current.parent;
      if (seen.has(parentName)) {
        refuse(entry, "Cycle", `its Derived chain loops back through "${parentName}"`);
        break;
      }
      seen.add(parentName);
      const next = entries.find((candidate) => candidate.table === parentName);
      if (next === undefined) break;
      current = next.tenancy;
    }
  }
  return found;
};

/**
 * Pure: the tables `enableRls(options)` covers, in the order it covers them, and the declared
 * tables it skipped (a Derived table whose parent is not covered, with the reason).
 */
export const coverage = (options: CoverageOptions | undefined) => {
  const covered: Array<Coverage> = [
    ...CoreTables.partitionedTables.map((table): Coverage => ({
      table,
      kind: "column",
      column: "tenantId",
    })),
    ...(options?.includeDirectory === true
      ? CoreTables.directoryTables.map((table): Coverage => ({
          table,
          kind: "column",
          column: "tenantId",
        }))
      : []),
  ];
  const skipped: Array<{ readonly table: string; readonly reason: string }> = [];
  const declared = options?.plugins ?? [];
  for (const entry of declared) {
    if (entry.tenancy._tag === "Partitioned") {
      covered.push({ table: entry.table, kind: "column", column: entry.tenancy.column });
    } else if (entry.tenancy._tag === "Keyed" && options?.includeKeyed === true) {
      covered.push({ table: entry.table, kind: "column", column: entry.tenancy.column });
    }
  }
  // Derived tables, repeatedly: a child can sit beneath another derived table.
  const pending = declared.filter((entry) => entry.tenancy._tag === "Derived");
  let progressed = true;
  const done = new Set<string>();
  while (progressed) {
    progressed = false;
    for (const entry of pending) {
      const tenancy = entry.tenancy;
      if (tenancy._tag !== "Derived" || done.has(entry.table)) continue;
      if (covered.some((cover) => cover.table === tenancy.parent)) {
        covered.push({
          table: entry.table,
          kind: "parent",
          parent: tenancy.parent,
          via: tenancy.via,
          parentKey: tenancy.parentKey,
        });
        done.add(entry.table);
        progressed = true;
      }
    }
  }
  for (const entry of pending) {
    if (!done.has(entry.table)) {
      skipped.push({
        table: entry.table,
        reason: "its parent table is not covered by this call",
      });
    }
  }
  return { covered, skipped };
};

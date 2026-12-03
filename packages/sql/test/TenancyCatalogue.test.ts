// Phase 12 (TEN-02): the tenancy catalogue's `declared`, `violations` and `coverage` as data. The
// 40-case matrix in `packages/core/test/TenancyMatrixPins.test.ts` pins the same rules through
// `Auth.make`; this file pins the catalogue's own order, details and empty inputs.
import { assert, describe, it } from "@effect/vitest";
import * as TenancyCatalogue from "../src/TenancyCatalogue.ts";
import * as TenantScope from "../src/TenantScope.ts";
import * as TenantScoped from "../src/TenantScoped.ts";

type Tables = Readonly<Record<string, TenantScoped.TableDeclaration>>;

const plugin = (
  id: string,
  tables: Tables,
  dependsOn: ReadonlyArray<{ readonly id: string }> = [],
) => ({
  id,
  tenancy: tables,
  dependsOn,
});

const partitioned = (): TenantScoped.TableDeclaration => ({ tenancy: TenantScoped.partitioned() });
const keyed = (column: string): TenantScoped.TableDeclaration => ({
  tenancy: TenantScoped.keyed(column),
});
const derived = (parent: string, via: string): TenantScoped.TableDeclaration => ({
  tenancy: TenantScoped.derived(parent, via),
});
const global = (reason: string): TenantScoped.TableDeclaration => ({
  tenancy: TenantScoped.global(reason),
});

describe("TenancyCatalogue.declared", () => {
  it("lists each plugin's tables in plugin order, then Object.entries order", () => {
    const list = TenancyCatalogue.declared([
      { id: "a", tenancy: { a_2: partitioned(), a_1: global("g") } },
      { id: "b" },
      { id: "c", tenancy: { c_1: keyed("organizationId") } },
    ]);
    assert.deepStrictEqual(
      list.map((entry) => `${entry.plugin}:${entry.table}:${entry.tenancy._tag}`),
      ["a:a_2:Partitioned", "a:a_1:Global", "c:c_1:Keyed"],
    );
  });

  it("is empty for no plugins", () => {
    assert.deepStrictEqual(TenancyCatalogue.declared([]), []);
  });
});

describe("TenancyCatalogue.violations", () => {
  it("is empty for no plugins and for a plugin without tenancy", () => {
    assert.deepStrictEqual(TenancyCatalogue.violations([]), []);
    assert.deepStrictEqual(TenancyCatalogue.violations([{ id: "a", dependsOn: [] }]), []);
  });

  it("runs the identifier pass over every entry before the parent pass (case 34)", () => {
    assert.deepStrictEqual(
      TenancyCatalogue.violations([
        plugin("a", { a_t: derived("nope", "x") }),
        plugin("b", { "b.t": partitioned() }),
      ]),
      [
        {
          plugin: "b",
          table: "b.t",
          cause: "Identifier",
          detail: '"b.t" is not a plain SQL identifier',
        },
        {
          plugin: "a",
          table: "a_t",
          cause: "UnknownParent",
          detail:
            'its parent "nope" is not a table of this plugin, of a plugin in its dependsOn, or a tenant-stamped core table',
        },
      ],
    );
  });

  it("runs the parent pass before the cycle pass, and one Cycle per entry (case 35)", () => {
    assert.deepStrictEqual(
      TenancyCatalogue.violations([
        plugin("p", {
          p_a: derived("p_b", "x"),
          p_b: derived("p_a", "x"),
          p_g: global("g"),
          p_c: derived("p_g", "x"),
        }),
      ]),
      [
        {
          plugin: "p",
          table: "p_c",
          cause: "GlobalParent",
          detail: 'its parent "p_g" is declared Global',
        },
        {
          plugin: "p",
          table: "p_a",
          cause: "Cycle",
          detail: 'its Derived chain loops back through "p_a"',
        },
        {
          plugin: "p",
          table: "p_b",
          cause: "Cycle",
          detail: 'its Derived chain loops back through "p_b"',
        },
      ],
    );
  });

  it("skips a Global entry in the identifier pass (case 33)", () => {
    assert.deepStrictEqual(
      TenancyCatalogue.violations([plugin("p", { "p.g": global("deployment-wide") })]),
      [],
    );
  });

  it("accepts a stamped core table as a Derived parent", () => {
    for (const parent of ["sessions", "users", "verification_tokens"]) {
      assert.deepStrictEqual(
        TenancyCatalogue.violations([plugin("p", { p_a: derived(parent, "x") })]),
        [],
        parent,
      );
    }
  });

  it("refuses a Derived parent that is a core table without a tenant stamp", () => {
    assert.deepStrictEqual(
      TenancyCatalogue.violations([plugin("p", { p_a: derived("auth_relay_cursor", "x") })]),
      [
        {
          plugin: "p",
          table: "p_a",
          cause: "UnknownParent",
          detail:
            'its parent "auth_relay_cursor" is not a table of this plugin, of a plugin in its dependsOn, or a tenant-stamped core table',
        },
      ],
    );
  });

  it("finds a plugin's own Global table before the core table of the same name (case 38)", () => {
    assert.deepStrictEqual(
      TenancyCatalogue.violations([
        plugin("p", { sessions: global("g"), p_c: derived("sessions", "sessionId") }),
      ]),
      [
        {
          plugin: "p",
          table: "p_c",
          cause: "GlobalParent",
          detail: 'its parent "sessions" is declared Global',
        },
      ],
    );
  });

  it("looks a cycle parent up by name across every plugin (case 27)", () => {
    const a = plugin("a", { a_t: derived("b", "bId"), b: partitioned() });
    assert.deepStrictEqual(
      TenancyCatalogue.violations([a, plugin("c", { b: derived("a_t", "aId") }, [a])]),
      [
        {
          plugin: "c",
          table: "b",
          cause: "Cycle",
          detail: 'its Derived chain loops back through "b"',
        },
      ],
    );
  });

  it("terminates on a chain that leads into a loop without being part of it", () => {
    assert.deepStrictEqual(
      TenancyCatalogue.violations([
        plugin("p", {
          p_a: derived("p_b", "x"),
          p_b: derived("p_a", "x"),
          p_x: derived("p_a", "x"),
        }),
      ]).map((entry) => [entry.table, entry.cause, entry.detail]),
      [
        ["p_a", "Cycle", 'its Derived chain loops back through "p_a"'],
        ["p_b", "Cycle", 'its Derived chain loops back through "p_b"'],
        ["p_x", "Cycle", 'its Derived chain loops back through "p_a"'],
      ],
    );
  });
});

describe("TenancyCatalogue.coverage", () => {
  it("is the four core partitioned tables with nothing skipped when called without options", () => {
    assert.deepStrictEqual(TenancyCatalogue.coverage(undefined), {
      covered: [
        "sessions",
        "verification_tokens",
        "verification_reservations",
        "auth_audit_log",
      ].map((table) => ({ table, kind: "column" as const, column: "tenantId" })),
      skipped: [],
    });
  });
});

describe("TenancyCatalogue exports", () => {
  it("has exactly declared, violations and coverage at runtime", () => {
    assert.deepStrictEqual(Object.keys(TenancyCatalogue).sort(), [
      "coverage",
      "declared",
      "violations",
    ]);
  });

  it("TenantScope keeps only enableRls, disableRls and withTenant", () => {
    assert.deepStrictEqual(Object.keys(TenantScope).sort(), [
      "disableRls",
      "enableRls",
      "withTenant",
    ]);
  });
});

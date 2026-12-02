# Phase 12: Tenancy catalogue - Research

**Researched:** 2026-12-02
**Domain:** `@awthaq/sql` tenancy classification (declaration validation + RLS coverage), `@awthaq/core` `Auth.make` link checks, Postgres row-level security, repo pin/spec/changeset conventions
**Confidence:** HIGH (every behaviour below was read in the tree on branch `gsd/phase-12` and the divergence table was produced by running today's built code; Postgres confirmation of the real composition is design only, see Open Questions)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Export surface**
- One home per name: `TenancyCatalogue` is a public module of `@awthaq/sql` (exported from the package root like `CoreTables`) and owns `DeclaredTable`, `Coverage`, the coverage options type and `coverage`; `TenantScope` keeps only the RLS actions (`enableRls`, `disableRls`, `withTenant`, taking the catalogue's options type) and drops `partitionedTables`, `directoryTables`, `TENANT_SETTING`, `coverage`, `DeclaredTable` and `Coverage`, with one changeset carrying a `Migration:` line per dropped name (each name's new home: `CoreTables.partitionedTables`, `CoreTables.directoryTables`, `TenantScoped.TENANT_SETTING`, `TenancyCatalogue.*`) — **Reversibility:** costly — public exports of `@awthaq/sql` read by `core/Auth.ts`, `test/TenantConformance.ts`, `sql/test/TenantScope.postgres.test.ts`, `sql/test/TenantScoped.test.ts` and the pin file `sql/test/CoreTablePins.test.ts`; the package is unpublished, so no external caller breaks. Pin files that name a dropped export are re-pointed in their own commit with a `Pin change` reason and unchanged expected values.

**Core tenancy vocabulary (TEN-04)**
- Keep core's separate vocabulary (`CoreTables.Tenancy`: `partitioned`, `directory`, `none`) beside the plugin kinds (Partitioned, Keyed, Derived, Global), and add a note to ADR-EA-018 decision 10 and BEH-EA-328 saying why: `directory` (tenant-stamped, RLS only on request) and `none` (no tenant column) have no plugin-kind equivalent, and folding them in would make the catalogue carry schema facts (ADR-EA-004, research Pitfall 31). Revision and Change History bump together; `pnpm spec:verify:strict` — **Reversibility:** costly — a spec decision; the alternative rewrites `CoreTables` and its v1.0 pins.

**Locked by the roadmap (not discussed)**
- Derived-parent resolution keeps its two rules, because success criterion 1 requires byte-for-byte reproduction: validation resolves a parent among the plugin's own tables, its direct `dependsOn` plugins' tables and tenant-stamped core tables (`CoreTables.isStamped`), refuses a Global parent, and detects cycles with an unscoped by-name lookup; coverage resolves a parent by table name among tables already covered, in a fixed-point loop, and reports the rest as `skipped` with the reason "its parent table is not covered by this call". The catalogue hosts both and the pin matrix records where they differ (same table name in two plugins, transitive `dependsOn`, a Derived table under a Keyed parent without `includeKeyed` or under a directory table without `includeDirectory`). Unifying them would change RLS coverage and is a separate, user-approved change, not this phase.
- `coverage()` order is DDL order and a contract (`CoreTables.ts` header): partitioned core tables, directory tables when requested, declared Partitioned, Keyed when `includeKeyed`, then Derived in fixed-point order.

**Decided autonomously (treated as locked)**
- [Pins] A pin test generates declarations x options (partitioned, keyed, Derived chains of depth 1-3, Derived on a stamped core table, on a directory table, on a Global parent, orphan parent, cross-plugin parent with and without dependsOn, transitive dependsOn, same table name in two plugins, cycles of length 2 and 3; x includeKeyed and includeDirectory) and records today's coverage() output (covered in order, skipped with reasons) and the TenancyDeclarationInvalid cause and message as one committed literal, never edited after its add commit — test-only, deletable without touching src.
- [Pins] Auth.make over every first-party plugin, its covered table list (includeKeyed false and true) committed as a literal, and confirmed on Postgres through enableRls and the policies it creates; CI confirmation recorded open (no git remote), as Phases 8-11 did — test-only.
- [Pins] Pins commit before any src move; a pin changes only in its own commit with its own reason — process, as Phases 8-11.
- [Catalogue] Structural input `ReadonlyArray<{ id, dependsOn: ReadonlyArray<{ id }>, tenancy? }>` (AuthPlugin.Any satisfies it); returns declared (what auth.tenancy is, plugin order), violations as plain data (plugin, table, cause, detail) in today's check order (identifiers, then parents, then cycles), and coverage(options); Auth.make throws the first violation as the same TenancyDeclarationInvalid — internal shape behind one call.
- [Catalogue] The catalogue may not import TenantScope: TenantScope imports the catalogue; pnpm circular (counts type-only imports) and tsc -b gate it.
- [IDENTIFIER] One regex and predicate in an internal @awthaq/sql module, not exported from the package root; the catalogue, TenantScope and SealedColumn use it and keep their own failure shapes (typed violation, plain Error, SealedColumn failure); Auth.ts loses its copy — internal module.
- [Consumers] test/TenantConformance.ts and test/internal/contractRunner.ts consume the catalogue's declared; cli/Plugin.ts describeTenancy is a formatter and stays — internal call sites.

### Claude's Discretion
- Plan split and wave order, provided the pins plan lands first and the export removal plus its changeset is one plan.
- Whether `core/test/AuthTenancy.test.ts` and the `TenantScope.coverage` cases in `sql/test/TenantScoped.test.ts` merge into one catalogue suite sharing one fixture set, or are re-pointed in place; either way `Auth.make`'s refusal stays tested through `Auth.make`.
- The coverage options type's name in the catalogue (today `TenantScope.RlsOptions`).

### Deferred Ideas (OUT OF SCOPE)
- Unifying the two Derived-parent resolution rules (validation scope vs coverage by name): a coverage-changing decision for a later phase, with its own pins.

Out of scope (domain section): `CoreTables` content and its v1.0 pins (CAT-01..04), the store-level filter `TenantScoped`, `enableRls`/`disableRls`/`withTenant` behaviour, `cli/Plugin.ts` `describeTenancy` (a display formatter), `Built.tenancy`'s array type (what `enableRls({ plugins: auth.tenancy })` takes). No migration, no new package edge.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| TEN-01 | A generated tenancy declaration matrix and a literal of the real composition's RLS-covered table list are pinned before any move | Divergence table (section "Divergence table") seeds the 40-case matrix; real-composition literals (K0D0/K0D1/K1D0/K1D1) are in "The real composition"; test locations and the `core` / `features` split are in "Where the pins live" |
| TEN-02 | One tenancy catalogue in `@awthaq/sql` validates declarations and derives coverage; `Auth.make` only maps violations to `TenancyDeclarationInvalid` (stays in core) | "Today's two halves" lists every behaviour a merged module must keep; "Architecture Patterns" gives the module API and the import graph (no cycle); check order and message templates are pinned in the divergence table |
| TEN-03 | One `IDENTIFIER` rule replaces the three copies; `TenantScope` pass-through exports dropped with a `Migration:` changeset; TEN-01 pins reproduce byte for byte, including Postgres | "IDENTIFIER copies" (three byte-identical regexes, three failure shapes); "Call-site census" (every user of each dropped name); "Changesets" (format, bump level, draft `Migration:` text); Postgres design in "Postgres confirmation" |
| TEN-04 | Rationale of ADR-EA-018 decision 10 and BEH-EA-328 for core's separate vocabulary checked and kept with a note or revised | "Spec and docs": the rationale is NOT in decision 10 or BEH-EA-328 today; it lives in the v1.0 Phase 5 research (row C). Draft note substance included |
</phase_requirements>

## Summary

Today the tenancy declarations are walked twice by two modules that must not drift. `Auth.ts` (`packages/core/src/Auth.ts:777-906`) builds `declaredTenancy` and runs `checkTenancy` (three passes: identifiers over every entry, then Derived parents, then cycles). `TenantScope.coverage` (`packages/sql/src/TenantScope.ts:99-146`) re-walks the same list with its own fixed-point loop. I ran today's built code over a 40-case matrix (every case in the Pitfall-19 list plus check-order, name-collision and link-order cases) crossed with `includeKeyed` x `includeDirectory`. The two Derived-parent rules disagree in 11 of the 40 cases: validation refuses while coverage would cover (17, 18, 21, 22, 27, 38), validation accepts while coverage skips (07, 08, 10, 11, 39; 07, 08, 10, 11 by `includeKeyed` / `includeDirectory` design), and three more accepted cases (19, 20, 23) resolve or duplicate by table name across plugins. Because `Auth.make` refuses the first group, the only inputs where the rules disagree in a way an operator can reach through `auth.tenancy` are the second group (accepted declarations whose coverage depends on the options) and the same-name cases 19, 20, 23, 39. The catalogue must reproduce all of it unchanged.

The real composition (17 first-party plugins) exposes 33 declared tables: 14 Global, 2 Partitioned, 10 Keyed, 7 Derived. Today's coverage is 8 tables by default (5 Derived tables skipped because their Keyed parents are not covered), 10 with `includeDirectory`, 23 with `includeKeyed`, 25 with both. I verified on SQLite that migrating the whole composition creates all 25 covered tables with the columns the policies reference. Only `features/` can import every first-party plugin without a new package edge (it already depends on all of them and already hosts `everyFirstPartyPlugin`), so the real-composition pin lives there as a plain `*.steps.test.ts` guard file (precedent: `features/features/_guard/`).

The work is mostly mechanical once the pins exist: one new internal `Identifier` module, one new public `TenancyCatalogue` module, `Auth.make` calling it, `TenantScope` delegating then dropping its pass-throughs, two `@awthaq/test` call sites consuming `declared`, one changeset, one spec note (TEN-04). The two traps are (1) merging the two Derived rules, which would silently change RLS coverage, and (2) editing a pin to make it pass.

**Primary recommendation:** Land the pins first as new files only (core matrix pin generated from case builders and compared with a committed literal; features real-composition pin; Postgres confirmation), then build `TenancyCatalogue` additively with `TenantScope.coverage` delegating while the old exports still exist, re-point the pins in their own `Pin change` commit while both names resolve, and only then delete the old exports with the changeset.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Declaration validation (identifiers, Derived parents, Global parent, cycles) | `@awthaq/sql` (stratum 3) `TenancyCatalogue` | `@awthaq/core` `Auth.make` (maps to the typed error) | Plain-data violations cross the seam; the tagged error class stays in core (`pnpm check:error-tags`) |
| RLS coverage derivation (`coverage`) | `@awthaq/sql` `TenancyCatalogue` | `TenantScope.enableRls` (consumes the plan) | Pure function of declarations + options; `enableRls` only turns the plan into DDL |
| Identifier rule | `@awthaq/sql` internal module | `SealedColumn`, `TenantScope`, `TenancyCatalogue` (callers keep own failure shape) | One predicate, three promised failure shapes |
| RLS DDL (`enableRls`/`disableRls`/`withTenant`) | `@awthaq/sql` `TenantScope` | — | Unchanged this phase |
| Core-table classification (`partitioned`/`directory`/`none`) | `@awthaq/sql` `CoreTables` | — | v1.0 catalogue, out of scope; the catalogue reads it |
| `TenancyDeclarationInvalid` (tag, fields, four causes, messages) | `@awthaq/core` `Auth` | — | Core error stays in core |
| `auth.tenancy` exposure | `@awthaq/core` `Auth.make` | — | Same array type (`enableRls({ plugins: auth.tenancy })` input) |
| Conformance / contract rebuilders of the declared list | `@awthaq/test` | — | Consume `declared`; no new edge (`packages/test` already imports `@awthaq/sql`) |
| `awthaq plugin list` tenancy text | `@awthaq/cli` `describeTenancy` | — | Formatter over the manifest; untouched |

## Standard Stack

No external package is installed or upgraded. Everything is in-repo.

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@awthaq/sql` | workspace (0.2.0) | Hosts the new `TenancyCatalogue` and internal `Identifier` modules | `CoreTables` is the precedent for a classification module with no DDL and a drift guard `[VERIFIED: packages/sql/src/CoreTables.ts:1-9]` |
| `effect` | catalog | Only `TenantScope` (existing) uses it; the catalogue is pure TypeScript | Catalogue needs no Effect (pure functions) |
| vitest + `@effect/vitest` | vitest 5.0.2 (observed: `RUN v5.0.2`) | Test runner for all pin and unit tests | Existing runner `[VERIFIED: run output this session]` |
| `@effect-cucumber/vitest` | `^0.10.1` | `features/` BDD runner (the real-composition pin is a plain vitest guard file there, not a Gherkin feature) | `[VERIFIED: features/package.json]` |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `TestSql` (`@awthaq/test`) | workspace | `TestSql.layer(suite)` gives SQLite `:memory:` or a per-suite Postgres schema; `TestSql.prepareRlsProbe` | Postgres confirmation of the real composition `[VERIFIED: packages/test/src/TestSql.ts:135,160]` |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Real-composition pin in `features/` | A package test | No package can import every first-party plugin without a new `package.json` edge `[VERIFIED: package.json devDependency lists of examples/sql-server, examples/memory-server, packages/cli, packages/test, packages/server]` |
| Re-exporting `DeclaredTable`/`Coverage` from `TenantScope` | Dropping them (locked) | Re-export would keep the catalogue import direction safe but keeps two homes; CONTEXT locks the drop |

**Installation:** none.

## Package Legitimacy Audit

This phase installs no external package. `gsd_run query package-legitimacy check` was not run because there is nothing to check.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| (none) | — | — | — | — | — | — |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Architecture Patterns

### System Architecture Diagram

```
plugins (AuthPlugin.Any[], input order)
        |
        v
Auth.make -> linkPlugins(plugins) -> `order` (Kahn: roots first, dependents as unlocked)
        |   throws CircularPluginDependency
        v
checkTableDependencies(order)  -- throws UndeclaredTableDependency
        |
        v
TenancyCatalogue.violations(order)  [pure, plain data, 3 passes in order:
        |                             1 identifiers over ALL entries (Global skipped)
        |                             2 Derived parents over ALL entries (visible = own + direct dependsOn;
        |                               stamped core table accepted; Global parent refused)
        |                             3 cycles over ALL entries (unscoped by-name lookup)]
        |-- first violation -> Auth.make builds TenancyDeclarationInvalid { pluginId, table, cause, message }
        v
checkSealedColumns(order) -> checkMigrationNames(order)   (these two still run AFTER tenancy)
        |
        v
Built.tenancy = TenancyCatalogue.declared(order)   [array of { plugin, table, tenancy }, plugin order]
        |
        v  (operator, Postgres only)
TenantScope.enableRls({ plugins: auth.tenancy, includeKeyed, includeDirectory })
        |
        v
TenancyCatalogue.coverage(options)   [pure: core partitioned, core directory?, declared Partitioned,
        |                              Keyed?, Derived fixed point; skipped with reason]
        v
for each covered table: ENABLE / FORCE RLS, DROP POLICY IF EXISTS awthaq_tenant, CREATE POLICY ... USING (...)
        (every identifier re-validated by Identifier predicate inside TenantScope; plain Error on failure)
```

Import graph (no cycle; `pnpm circular` counts `import type`): `TenancyCatalogue -> CoreTables, TenantScoped (types), internal/Identifier`; `TenantScope -> TenancyCatalogue, TenantScoped, internal/Identifier`; `SealedColumn -> internal/Identifier`; `CoreTables -> CoreSealedColumns -> SealedColumn -> internal/Identifier`. `TenancyCatalogue` must not import `TenantScope`. `internal/Identifier.ts` must import nothing. `TenantScoped.ts` imports none of the three `[VERIFIED: packages/sql/src/TenantScoped.ts:12-19, packages/sql/src/CoreTables.ts:11-12, packages/sql/src/CoreSealedColumns.ts:11]`.

### Recommended Project Structure

```
packages/sql/src/
├── TenancyCatalogue.ts      # NEW public: DeclaredTable, Coverage, CoverageOptions, declared, violations, coverage
├── TenantScope.ts           # MODIFIED: enableRls/disableRls/withTenant only; delegates, then drops exports
├── SealedColumn.ts          # MODIFIED: uses internal/Identifier (keeps SealedColumn/InvalidDeclaration)
├── index.ts                 # MODIFIED: + export * as TenancyCatalogue (before TenantScope) + header line
└── internal/Identifier.ts   # NEW internal (precedent: internal/Cells.ts, internal/traced.ts)
packages/core/src/Auth.ts    # MODIFIED: delete IDENTIFIER/declaredTenancy/checkTenancy; map first violation
packages/test/src/TenantConformance.ts, internal/contractRunner.ts   # MODIFIED: consume declared
packages/sql/test/TenancyCatalogue.test.ts        # NEW unit suite (violations, declared, coverage, export key-set guard)
packages/core/test/TenancyMatrixPins.test.ts      # NEW pin (Wave 1), never edited after add except the one Pin change
features/features/_guard/tenancy-composition.steps.test.ts   # NEW real-composition pin (+ Postgres leg)
```

Internal-module precedent: `packages/sql/src/internal/{Cells,traced}.ts`, imported as `./internal/traced.ts`; only the root `.` is in the package `exports` map, so an `internal/` file is unreachable from other packages by construction `[VERIFIED: packages/sql/package.json:18-25, packages/sql/src/UserStoreSql.ts:49-50]`. `internal/Cells.ts` header says "(private to the package)".

### Pattern 1: Catalogue module API (recommended shape)

```typescript
// packages/sql/src/TenancyCatalogue.ts  (sketch; names beyond CONTEXT are discretion)
import * as CoreTables from "./CoreTables.ts";
import { isPlain } from "./internal/Identifier.ts";
import type * as TenantScoped from "./TenantScoped.ts";

/** What `declared` needs: TenantConformance's `{ id, tenancy? }` already satisfies this. */
export interface Declaring {
  readonly id: string;
  readonly tenancy?: Readonly<Record<string, TenantScoped.TableDeclaration>> | undefined;
}
/** What `violations` needs: AuthPlugin.Any satisfies this. */
export interface Linked extends Declaring {
  readonly dependsOn: ReadonlyArray<{ readonly id: string }>;
}
export interface DeclaredTable { readonly plugin: string; readonly table: string; readonly tenancy: TenantScoped.Tenancy }
export interface Violation { readonly plugin: string; readonly table: string; readonly cause: "Identifier" | "UnknownParent" | "GlobalParent" | "Cycle"; readonly detail: string }
export const declared = (plugins: ReadonlyArray<Declaring>): ReadonlyArray<DeclaredTable> => /* Object.entries, plugin order */;
export const violations = (plugins: ReadonlyArray<Linked>): ReadonlyArray<Violation> => /* 3 passes in today's order */;
export const coverage = (options: CoverageOptions | undefined) => /* today's TenantScope.coverage body, verbatim */;
```

Auth.make then does `const [first] = TenancyCatalogue.violations(order); if (first) throw new TenancyDeclarationInvalid({ pluginId: first.plugin, table: first.table, cause: first.cause, message: \`awthaq: plugin "${first.plugin}" table "${first.table}": ${first.detail}\` })`. `declared` takes the narrower `Declaring` so `TenantConformance` (whose `plugin` type has no `dependsOn`, `TenantConformance.ts:~66`) needs no widening.

### Anti-Patterns to Avoid
- **One resolver for Derived parents:** merging validation scope and coverage by-name changes RLS coverage (Pitfall 19). Host both; pin where they differ.
- **Feeding the catalogue the input array instead of `order`:** `auth.tenancy` is in link order, not input order (case 40: input `[b, a]`, `b` dependsOn `a`, gives `a_t, b_t`). `checkTenancy` and `tenancy:` both receive `order` today (`Auth.ts:1297-1299,1312`).
- **Per-entry validation instead of three passes:** identifiers over all entries, then parents over all, then cycles over all (cases 34, 35). A per-entry order would change which violation is first.
- **Collecting all violations with an unbounded cycle walk:** today's loop throws on the first repeated name; a collecting version must `break` after recording a Cycle for that entry or it loops forever.
- **Dropping `Object.entries` for another iteration:** `declared` order is `Object.entries(plugin.tenancy ?? {})` insertion order (integer-like keys would sort first, an existing quirk); keep the call.
- **Catalogue carrying schema facts** (column lists, types): ADR-EA-004 / Pitfall 31. The catalogue only holds identifiers taken from declarations.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Core table lists | A second list in the catalogue | `CoreTables.partitionedTables`, `directoryTables`, `isStamped` | v1.0 single list, frozen, drift-guarded |
| Pin expected values | A snapshot file or `vitest -u` | Inline literals generated once from the real function output | Pin header: "a file snapshot can be regenerated by `vitest -u`, an inline literal cannot" `[VERIFIED: packages/sql/test/CoreTablePins.test.ts:4-5]` |
| Plugin fixtures for the matrix | New plugin classes | The plain-object `plugin(id, tables, dependsOn)` helper from `AuthTenancy.test.ts` | Already satisfies `AuthPlugin.Any` structurally |
| All-plugin composition | A second plugin list | `everyFirstPartyPlugin()` in `features/step-definitions/shared/FirstPartyComposition.ts` | Already the repo's single list (17 plugins) |
| Postgres lifecycle | Own container handling | `pnpm test:pg` / `TestSql.layer` | Starts and removes Debian `postgres:16`; per-suite schema |

**Key insight:** the risk in this phase is not writing the module, it is changing observable behaviour while moving it; every shortcut that "cleans up" a rule (unscoped lookup, by-name match, Global-table identifier skip) is a behaviour change.

## Today's two halves (question 1)

All citations read this session on branch `gsd/phase-12` (HEAD `d625729a`).

**`Auth.ts`**

- `IDENTIFIER` `[VERIFIED: packages/core/src/Auth.ts:777]`: `const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;`
- `declaredTenancy` `[VERIFIED: Auth.ts:779-789]`: `order.flatMap((plugin) => Object.entries(plugin.tenancy ?? {}).map(([table, declaration]) => ({ plugin: plugin.id, table, tenancy: declaration.tenancy })))`.
- `checkTenancy` `[VERIFIED: Auth.ts:836-906]` (docstring `/** BEH-EA-328: refuses a malformed tenancy declaration. */`):
  - Violation constructor: `new TenancyDeclarationInvalid({ pluginId: entry.plugin, table: entry.table, cause, message: \`awthaq: plugin "${entry.plugin}" table "${entry.table}": ${detail}\` })`.
  - Pass 1 (identifiers, every entry in declared order): `identifiersOf` returns `[entry.table, tenancy.column]` for Partitioned and Keyed, `[entry.table, tenancy.parent, tenancy.via, tenancy.parentKey]` for Derived, and `[]` for Global (comment: "Never reaches DDL (RLS skips Global tables), so a plugin id with a dot is not refused."). First bad name in that order, detail `"${bad}" is not a plain SQL identifier`.
  - Pass 2 (Derived parents, every Derived entry in declared order): `visible = new Set([entry.plugin, ...(plugin?.dependsOn ?? []).map((dep) => dep.id)])` where `plugin = order.find((candidate) => candidate.id === entry.plugin)`; `parent = declared.find((candidate) => candidate.table === tenancy.parent && visible.has(candidate.plugin))` (first match in declared order). If none: `if (CoreTables.isStamped(tenancy.parent)) continue;` else `UnknownParent` with detail `its parent "${tenancy.parent}" is not a table of this plugin, of a plugin in its dependsOn, or a tenant-stamped core table`. If found and `parent.tenancy._tag === "Global"`: `GlobalParent`, detail `its parent "${tenancy.parent}" is declared Global`.
  - Pass 3 (cycles, every entry): `seen = new Set([entry.table])`; `while (current._tag === "Derived")`: if `seen.has(parentName)` throw `Cycle`, detail `its Derived chain loops back through "${parentName}"`; else add; `next = declared.find((candidate) => candidate.table === parentName)` (UNSCOPED); `if (next === undefined) break; current = next.tenancy`.
- Call site `[VERIFIED: Auth.ts:1297-1301]`:
  ```
  const order = linkPlugins(plugins);
  checkTableDependencies(order);
  checkTenancy(order);
  checkSealedColumns(order);
  checkMigrationNames(order);
  ```
  Throw order I ran: a plugin cycle beats everything (`CircularPluginDependency`); `UndeclaredTableDependency` beats a tenancy violation; a tenancy violation beats a bad sealed column and a duplicate migration name (probe script `order.mjs`, outputs recorded in the scratchpad).
- Exposure `[VERIFIED: Auth.ts:1312]`: `tenancy: declaredTenancy(order),`. Type `[VERIFIED: Auth.ts:663-667]`: `readonly tenancy: ReadonlyArray<TenantScope.DeclaredTable>;` (the only `TenantScope.` references left in `Auth.ts` are this type at :667, :782, :840, :850 and doc text at :665; `TenantScope` is imported at :22 only for them, so the import can be replaced by `TenancyCatalogue`).
- Error class `[VERIFIED: Auth.ts:110-115]`: `class TenancyDeclarationInvalid extends Data.TaggedError("Auth/TenancyDeclarationInvalid")<{ readonly pluginId: string; readonly table: string; readonly cause: "Identifier" | "UnknownParent" | "GlobalParent" | "Cycle"; readonly message: string; }>`. It is also in the union at :189 and the tag map at :207. The `cause` union must stay a literal union in core; the catalogue's `Violation["cause"]` must be assignable to it.

**`TenantScope.ts`** (all read this session)
- Pass-throughs `[VERIFIED: TenantScope.ts:42-49]`: `export const TENANT_SETTING = TenantScoped.TENANT_SETTING;`, `export const partitionedTables: typeof CoreTables.partitionedTables = CoreTables.partitionedTables;`, `export const directoryTables: typeof CoreTables.directoryTables = CoreTables.directoryTables;`.
- `DeclaredTable` `[:51-56]`: `{ readonly plugin: string; readonly table: string; readonly tenancy: TenantScoped.Tenancy }`. `RlsOptions` `[:58-65]`: `includeDirectory?`, `plugins?: ReadonlyArray<DeclaredTable>`, `includeKeyed?` (all `readonly`, optional). `POLICY = "awthaq_tenant"` `[:67]`. `Coverage` `[:70-78]`: `{ table; kind: "column"; column } | { table; kind: "parent"; parent; via; parentKey }`.
- `IDENTIFIER` and `identifier` `[:82-88]`: same regex; `if (!IDENTIFIER.test(name)) throw new Error(\`awthaq: ${name} is not a plain SQL identifier\`); return \`"${name}"\`;`.
- `coverage` `[:99-146]`, behaviour to keep: `covered` starts with `partitionedTables` (each `{ table, kind: "column", column: "tenantId" }`), then `directoryTables` only when `options?.includeDirectory === true`; declared Partitioned (always, `entry.tenancy.column`) and Keyed (only `includeKeyed === true`) pushed in declared order in one pass; Derived `pending` resolved in repeated passes: an entry is covered when `covered.some((cover) => cover.table === tenancy.parent)` (parent = ANY covered table with that name, including core tables and other plugins'), pushed as `{ table, kind: "parent", parent, via, parentKey }`, with `done` keyed by TABLE NAME (a second Derived table of the same name in another plugin is never covered once the first is `done`); the rest `skipped` as `{ table, reason: "its parent table is not covered by this call" }`. Global entries are ignored. Returns `{ covered, skipped }` with mutable arrays.
- `enableRls` `[:154-183]` consumes `coverage(options)` and calls `identifier()` per table inside the `pg` branch only (SQLite: `orElse: () => Effect.void`), so an identifier failure on a bad plugin table happens AFTER the earlier tables' DDL ran (not atomic; pre-existing, see Security).

**Behaviours a merged module must keep** (each is exercised by a matrix row below): check order identifiers -> parents -> cycles; message templates above; Global entries skipped by identifier validation (case 33: Global table named `p.g` is accepted); `CoreTables.isStamped` acceptance only when no visible plugin table has that name (cases 38, 39); unscoped cycle lookup (case 27); first-match-in-declared-order parent lookup (cases 21-23); `done` keyed by table name (case 19-20); `declared` in link order (case 40); `coverage` output shape and order.

## Divergence table (question 2): seeds the pin matrix

**How produced:** I ran today's code, not just read it: `npx tsc -b tsconfig.json` (up to date), then a scratch script importing `packages/core/lib` and `packages/sql/lib` built output (`/private/tmp/claude-502/-Users-mohammadalmechkor-Projects-Perso-awthaq/b70c75c0-4eaa-475e-b4e5-0128d7f5c9a2/scratchpad/12-research/matrix2.mjs`, result `matrix2.json`). For each case: `Auth.make(plugins)` outcome; coverage computed with `TenantScope.coverage({ plugins: declared, includeKeyed, includeDirectory })` over `auth.tenancy` when accepted, or over the declarations in input order when refused (every refused case lists dependencies first, so input order equals link order; the accepted cases were checked equal to `auth.tenancy`). [VERIFIED: run this session]

**Reading the table.** Coverage cells list only the entries the PLUGIN tables add; the core prefix is constant: `K?D0` starts with `sessions, verification_tokens, verification_reservations, auth_audit_log` (all `[tenantId]`), `K?D1` inserts `users, accounts` after them. Notation: `t[col]` = `{ table: t, kind: "column", column: col }`; `t[via -> parent.key]` = `{ table: t, kind: "parent", parent, via, parentKey }`; `Kx/Dy` = the option combinations that share a value (K = `includeKeyed`, D = `includeDirectory`, 0/1); when nothing is written for combos, all four are equal. "skipped" entries always carry reason `its parent table is not covered by this call`. Messages are `awthaq: plugin "<plugin>" table "<table>": <detail>` with the detail templates from the previous section; the table shows `cause` plus the detail where it names something specific.

Case plugin shapes (helper `plugin(id, tables, dependsOn)`; `T` = `AuthPlugin.Table`): single plugin `p` with tables `p_a`, `p_b`, ... unless stated; `a`/`b`/`c` are separate plugins.

| # | Case | `Auth.make` outcome | Coverage (plugin-added entries) | Rules disagree? |
|---|------|---------------------|---------------------------------|-----------------|
| 01 | Partitioned | accepted | `p_a[tenantId]` | no |
| 02 | Keyed | accepted | K0/*: none; K1/*: `p_a[organizationId]` | no |
| 03 | Derived d1 on Partitioned | accepted | `p_a[tenantId]`, `p_b[aId -> p_a.id]` | no |
| 04 | Derived d2 | accepted | `p_a`, `p_b[aId -> p_a.id]`, `p_c[bId -> p_b.id]` | no |
| 05 | Derived d3 | accepted | `p_a`, `p_b`, `p_c`, `p_d[cId -> p_c.id]` | no |
| 06 | Derived d3, declared child-first (`p_d, p_c, p_b, p_a`) | accepted | covered order `p_a, p_b, p_c, p_d` (fixed point reorders; `declared` stays `p_d, p_c, p_b, p_a`) | no |
| 07 | Derived d1 on Keyed | accepted | K0/*: none, skipped `p_b`; K1/*: `p_a[organizationId]`, `p_b[aId -> p_a.id]` | YES: V accepts, C skips unless `includeKeyed` (by design) |
| 08 | Derived d2 on Keyed | accepted | K0/*: none, skipped `p_b, p_c`; K1/*: `p_a[organizationId]`, `p_b`, `p_c[bId -> p_b.id]` | YES (same) |
| 09 | Derived on stamped core table `sessions` | accepted | `p_a[sessionId -> sessions.id]` (all combos) | no |
| 10 | Derived on directory core table `users` | accepted | K?D0: none, skipped `p_a`; K?D1: `p_a[userId -> users.id]` | YES: V accepts, C skips unless `includeDirectory` (silent gap, log line only) |
| 11 | Derived chain `users <- p_a <- p_b` | accepted | K?D0: none, skipped `p_a, p_b`; K?D1: `p_a[userId -> users.id]`, `p_b[aId -> p_a.id]` | YES (same as 10) |
| 12 | Derived on `auth_relay_cursor` (no tenant column) | `UnknownParent` (parent `"auth_relay_cursor"`) | none, skipped `p_a` | no (both refuse/skip) |
| 13 | Derived on `rate_limit_buckets` | `UnknownParent` (parent `"rate_limit_buckets"`) | none, skipped `p_a` | no |
| 14 | Derived on Global parent (`p_a` Global, `p_b` derives it) | `GlobalParent`, table `p_b`, parent `"p_a"` | none, skipped `p_b` | no |
| 15 | Orphan parent (`nope`) | `UnknownParent`, table `p_b`, parent `"nope"` | none, skipped `p_b` | no |
| 16 | Cross-plugin parent WITH `dependsOn` (`b` dependsOn `a`) | accepted | `a_t[tenantId]`, `b_t[aId -> a_t.id]` | no |
| 17 | Cross-plugin parent WITHOUT `dependsOn` | `UnknownParent`, plugin `b`, table `b_t`, parent `"a_t"` | `a_t[tenantId]`, `b_t[aId -> a_t.id]` (covered) | YES: V refuses, C covers by name (unreachable through `auth.tenancy`, reachable by a hand-built `plugins`) |
| 18 | Transitive `dependsOn` (`a` -> `b` -> `c`; `a_t` derives `c_t`) | `UnknownParent`, plugin `a`, table `a_t`, parent `"c_t"` | `c_t[tenantId]`, `b_t[tenantId]`, `a_t[cId -> c_t.id]` (covered) | YES (same as 17; visibility is direct `dependsOn` only) |
| 19 | Same name `shared` in two plugins, both Partitioned | accepted | `shared[tenantId]`, `shared[tenantId]` (two entries) | by-name duplicate: `enableRls` runs the DDL twice for one table |
| 20 | `a.shared` Global; `b.shared` Partitioned + `b_c` derives `shared`; `b` does NOT dependsOn `a` | accepted | `shared[tenantId]` (b's), `b_c[sId -> shared.id]` | no (V resolves b's own; C by name finds b's covered `shared`) |
| 21 | Same as 20 but `b` dependsOn `a` | `GlobalParent`, plugin `b`, table `b_c`, parent `"shared"` | `shared[tenantId]`, `b_c[sId -> shared.id]` (covered) | YES: V picks `a`'s Global `shared` (first visible match in declared order) although `b`'s own is Partitioned; C covers |
| 22 | `a.shared` Partitioned; `b.shared` Global + `b_c` derives `shared`; no `dependsOn` | `GlobalParent`, plugin `b`, table `b_c` | `shared[tenantId]` (a's), `b_c[sId -> shared.id]` (covered) | YES: V resolves b's own Global (refuses); C covers `b_c` under a's covered `shared` (by-name crosses plugins) |
| 23 | `a.shared` Keyed; `b.shared` Partitioned + `b_c` derives `shared`; `b` dependsOn `a` | accepted | K0/*: `shared[tenantId]`, `b_c[sId -> shared.id]`; K1/*: `shared[organizationId]`, `shared[tenantId]`, `b_c[sId -> shared.id]` | by-name: under `includeKeyed` the table name `shared` is covered twice (the later `CREATE POLICY` wins on Postgres) |
| 24 | Cycle length 2 (`p_a <-> p_b`) | `Cycle`, table `p_a`, `loops back through "p_a"` | none, skipped `p_a, p_b` | no |
| 25 | Cycle length 3 (`p_a -> p_b -> p_c -> p_a`) | `Cycle`, table `p_a`, `loops back through "p_a"` | none, skipped `p_a, p_b, p_c` | no |
| 26 | Self-parent (length 1) | `Cycle`, table `p_a`, `loops back through "p_a"` | none, skipped `p_a` | no |
| 27 | Name collision: `a` has `a_t` derives `"b"` and `b` Partitioned; `c` (dependsOn `a`) has `b` derives `"a_t"` | `Cycle`, plugin `c`, table `b`, `loops back through "b"` | `b[tenantId]` (a's), `a_t[bId -> b.id]`, `b[aId -> a_t.id]` (c's, covered) | YES: unscoped cycle lookup reports a loop that does not exist (c.b -> a.a_t -> a.b, which is Partitioned); C covers all three. A false-positive refusal to preserve |
| 28 | Identifier: Partitioned column `tenant"; DROP` | `Identifier`, table `p_a`, `"tenant"; DROP" is not a plain SQL identifier` | `p_a[tenant"; DROP]` (pure `coverage` does not validate) | V refuses; C is pure |
| 29 | Identifier: table `p.a` (Partitioned) | `Identifier`, plugin `p`, table `p.a`, `"p.a" is not ...` | `p.a[tenantId]` | same |
| 30 | Identifier: Derived `via` `a-id` | `Identifier`, table `p_b`, `"a-id" is not ...` | `p_a[tenantId]`, `p_b[a-id -> p_a.id]` | same |
| 31 | Identifier: Derived `parentKey` `id; x` | `Identifier`, table `p_b`, `"id; x" is not ...` | `p_a[tenantId]`, `p_b[aId -> p_a.id; x]` | same |
| 32 | Identifier: Derived parent `a b` | `Identifier` (not `UnknownParent`: pass 1 first), `"a b" is not ...` | none, skipped `p_b` | no |
| 33 | Global with non-identifier table name `p.g` | accepted (Global skipped by pass 1) | none | no |
| 34 | Check order: `a` has `UnknownParent`, later plugin `b` has bad identifier `b.t` | `Identifier` (plugin `b`, table `b.t`): pass 1 over ALL entries precedes pass 2 | `b.t[tenantId]`, skipped `a_t` | order pin |
| 35 | Check order: `p_a <-> p_b` cycle declared before `p_g` Global + `p_c` derives it | `GlobalParent` (table `p_c`): pass 2 over all entries precedes pass 3 | none, skipped `p_a, p_b, p_c` | order pin |
| 36 | Check order: `p_o` derives `nope` declared before `p_g` Global + `p_c` | `UnknownParent` (table `p_o`): declared order inside pass 2 | none, skipped `p_o, p_c` | order pin |
| 37 | Derived on `verification_tokens` + child `p_b` | accepted | `p_a[t -> verification_tokens.id]`, `p_b[aId -> p_a.id]` | no |
| 38 | Plugin table named like a core table: `sessions` Global + `p_c` derives `sessions` | `GlobalParent`, table `p_c`, parent `"sessions"` (the plugin table shadows core's) | `p_c[sessionId -> sessions.id]` (covered via core `sessions`) | YES (V shadowed by visible plugin table; C by name) |
| 39 | Plugin table named like a core table: `users` Keyed + `p_c` derives `users` | accepted (visible plugin table found, not Global) | K0D0: none, skipped `p_c`; K0D1: `p_c[userId -> users.id]`; K1/*: `users[organizationId]`, `p_c[userId -> users.id]` | YES: with `includeKeyed` the plugin's keyed `users` entry lands after core's directory entry, so `CREATE POLICY awthaq_tenant ON "users"` is issued twice and the keyed one wins (pre-existing hazard; unreachable with real plugins, whose table names must start `<id>_`) |
| 40 | Link order: input `[b, a]`, `b` dependsOn `a` (`a_t` Partitioned, `b_t` derives `a_t`) | accepted; `auth.tenancy` is `a:a_t, b:b_t` (link order, not input order) | `a_t[tenantId]`, `b_t[aId -> a_t.id]` | order pin (catalogue must be fed `order`) |

Case 40 and the three extra order probes (tenancy vs `readsTables`, sealed column, duplicate migration) were run in `linkorder.mjs` / `order.mjs` in the scratchpad; the other 39 are in `matrix2.mjs`. `[VERIFIED: run this session]`

**What the pin must assert per case:** (a) `Auth.make` outcome: `accepted` or `{ _tag: "Auth/TenancyDeclarationInvalid", pluginId, table, cause, message }` (compare the whole message string); (b) for each of the four option combos: `coverage({ plugins, includeKeyed, includeDirectory })` as literal `{ covered, skipped }` (full entries, in order). Build inputs at test time from case builders (the helper below); keep the expected side as one inline literal rendered in the compact notation or as full objects.

**Divergence summary (the rows that carry the byte-for-byte risk):**
1. Accepted but coverage depends on options: 07, 08, 10, 11, 39. By design; this is today's silent skip behaviour (an `Effect.logInfo("awthaq: RLS skipped a derived table")` line only).
2. Refused by validation yet coverable by name: 17, 18, 21, 22, 27, 38. Unreachable through `Auth.make`, reachable by a caller who hands `enableRls` a hand-built `plugins` list.
3. By-name crossing plugins or duplicating a table: 19, 20, 21, 22, 23, 27, 38, 39.

### Where the pins live and how they generate plugins

- Existing builder `[VERIFIED: packages/core/test/AuthTenancy.test.ts:7-19]`:
  ```ts
  const plugin = (id: string, tables: Readonly<Record<string, ReturnType<typeof AuthPlugin.Table.global>>>,
    dependsOn: ReadonlyArray<AuthPlugin.Any> = []): AuthPlugin.Any => ({
    id, apiVersion: 1, contract: { identifier: "auth", groups: {} }, tables: Object.keys(tables),
    tenancy: tables, migrations: [], dependsOn, layer: Layer.empty,
  });
  ```
  and `refusal(plugins)` calls `Auth.make(plugins as never)` and returns the error only when `error instanceof Auth.TenancyDeclarationInvalid` `[VERIFIED: AuthTenancy.test.ts:21-28]`. `AuthPlugin.Any.tenancy` is optional ("a hand-built plugin value (a test fixture) need not declare any; an absent entry reads as Global") `[VERIFIED: packages/core/src/AuthPlugin.ts:353-354]`.
- Matrix pin location: `packages/core/test/` (core already depends on `@awthaq/sql` and its tests import it, e.g. `AuthEventsUnitOfWork.test.ts` imports `{ CoreMigrations, TenantScope } from "@awthaq/sql"`). It calls `Auth.make` and `TenantScope.coverage`. To keep the later Pin change to one line, route the coverage call through one local helper (`const coverageOf = (o) => TenantScope.coverage(o)`), so the re-point touches the import and that helper only.

## The real composition (question 3)

- Single list: `everyFirstPartyPlugin` `[VERIFIED: features/step-definitions/shared/FirstPartyComposition.ts:21-39]`: `Auth.make([Password.Password, Jwt.Jwt, Admin.Admin, AdminAccounts.AdminAccounts, ApiKey.ApiKey, DeviceAuthorization.DeviceAuthorization, UserClaims.UserClaims, Roles.Roles, Organization.Organization, Scim.Scim, Saml.Saml, TwoFactor.TwoFactor, Webhooks.Webhooks, MagicLink.MagicLink, EmailOtp.EmailOtp, OAuth.OAuth, Passkey.Passkey])`. Other composition sites are partial: `packages/organization/test/AuthComposition.test.ts` (Organization alone), `examples/sql-server/app.ts` (organization + password).
- Which test location can import all: only `features/` (private package `@awthaq/features`, devDependencies list every first-party plugin `[VERIFIED: features/package.json]`). Candidates checked (package.json `@awthaq/*` deps): `examples/sql-server` (core, organization, password, ports, server, sql, test), `examples/memory-server` (api, core, organization, password, ports, qadi, roles, server, test), `packages/cli` (api, client, core, device-authorization, migrate-*, password, ports, roles, server, sql, test), `packages/test` (api, core, ports, server, sql, web, password), `packages/server` (api, core, ports, sql): none has all 17. `pnpm check:contract-tests` only enforces plugin-class contract suites, that `@awthaq/test` is dev-only, and that `scripts/test-pg.sh` names no test file `[VERIFIED: scripts/check-contract-tests.mjs:1-60]`; it does not restrict where tests live.
- Runner: features' vitest `include` is `["features/**/*.steps.test.ts"]` `[VERIFIED: features/vitest.config.ts]`, and plain (non-Gherkin) guard files already exist there as `features/features/_guard/{step-patterns,world-table}.steps.test.ts` ("the `*.steps.test.ts` name is what the runner and both tsconfigs already pick up"). `features/tsconfig.test.json` includes `features/**/*.steps.test.ts` and maps `@awthaq/*` to `src`. A leak guard (`LeakGuard.ts`) reports open SQL clients/apps per file; a Postgres leg must close its clients (use `Effect.scoped`).
- Plugin link order (manifest ids) `[VERIFIED: run this session]`: `password, jwt, admin, device_authorization, claims, roles, organization, two_factor, webhooks, magicLink, emailOtp, oauth, passkey, admin.accounts, apikey, scim, saml`.
- `auth.tenancy` (33 entries, plugin order inside each plugin = `Object.entries` order). After Phase 10 `organization_oauth_connection_domain` and `saml_connection_domain` are gone `[VERIFIED: absent from the run output]`. By kind:
  - **Global (14):** `jwt_signing_key`, `jwt_token_revocation`, `admin_impersonation_chain`, `device_authorization_grant`, `device_authorization_client`, `claims_user`, `roles_assignments`, `two_factor_secret`, `two_factor_recovery_code`, `passkey_credential`, `passkey_challenge`, `passkey_user_handle`, `apikey_key`, `apikey_client`.
  - **Partitioned (2):** `admin_impersonation`, `webhooks_endpoint` (both column `tenantId`).
  - **Keyed (10):** `organization_org` (`id`), `organization_membership`, `organization_invitation`, `organization_team`, `organization_role`, `organization_oauth_connection`, `organization_domain_owner`, `organization_domain_claim`, `scim_connection`, `saml_connection` (all `organizationId`).
  - **Derived (7):** `organization_team_membership` (`teamId` -> `organization_team.id`), `organization_team_closure` (`descendantId` -> `organization_team.id`), `organization_active_context` (`sessionId` -> `sessions.id`), `webhooks_delivery` (`endpointId` -> `webhooks_endpoint.id`), `scim_resource` (`scimConnectionId` -> `scim_connection.id`), `saml_sp_key` (`connectionId` -> `saml_connection.id`), `saml_session` (`connectionId` -> `saml_connection.id`).
  - Plugins declaring no table: `password`, `magicLink`, `emailOtp`, `oauth`, `admin.accounts`.
- **Today's `TenantScope.coverage({ plugins: auth.tenancy, includeKeyed, includeDirectory })` literal** (run this session; this is the literal the pin commits). Notation as above; `reason` for every skipped entry is `its parent table is not covered by this call`:

  - **K0D0** (8 covered; the default operator call): `sessions[tenantId]`, `verification_tokens[tenantId]`, `verification_reservations[tenantId]`, `auth_audit_log[tenantId]`, `admin_impersonation[tenantId]`, `webhooks_endpoint[tenantId]`, `organization_active_context[sessionId -> sessions.id]`, `webhooks_delivery[endpointId -> webhooks_endpoint.id]`. skipped (5, in order): `organization_team_membership`, `organization_team_closure`, `scim_resource`, `saml_sp_key`, `saml_session`.
  - **K0D1** (10): `sessions`, `verification_tokens`, `verification_reservations`, `auth_audit_log`, `users[tenantId]`, `accounts[tenantId]`, `admin_impersonation`, `webhooks_endpoint`, `organization_active_context[...]`, `webhooks_delivery[...]`; same 5 skipped.
  - **K1D0** (23, skipped none): `sessions`, `verification_tokens`, `verification_reservations`, `auth_audit_log`, `admin_impersonation[tenantId]`, `organization_org[id]`, `organization_membership[organizationId]`, `organization_invitation[organizationId]`, `organization_team[organizationId]`, `organization_role[organizationId]`, `organization_oauth_connection[organizationId]`, `organization_domain_owner[organizationId]`, `organization_domain_claim[organizationId]`, `webhooks_endpoint[tenantId]`, `scim_connection[organizationId]`, `saml_connection[organizationId]`, then Derived in fixed-point order: `organization_team_membership[teamId -> organization_team.id]`, `organization_team_closure[descendantId -> organization_team.id]`, `organization_active_context[sessionId -> sessions.id]`, `webhooks_delivery[endpointId -> webhooks_endpoint.id]`, `scim_resource[scimConnectionId -> scim_connection.id]`, `saml_sp_key[connectionId -> saml_connection.id]`, `saml_session[connectionId -> saml_connection.id]`.
  - **K1D1** (25, skipped none): K1D0 with `users[tenantId]`, `accounts[tenantId]` inserted after `auth_audit_log`.
  - The pin commits the full `{ covered, skipped }` objects (the compact lines above are the rendering of the same data); the generator is `real.mjs` in the scratchpad.
- Cross-check I ran: migrating the whole composition on SQLite (`Migrations.apply(auth.migrations)`) creates every one of the 25 K1D1 tables and every referenced column (`covered 25 missing []`, all 33 declared tables exist). Postgres is not yet confirmed for the whole composition (see Postgres confirmation). `[VERIFIED: real-sqlite.mjs run this session]`

## Postgres confirmation (question 4)

- How the existing Postgres RLS suite applies and inspects `[VERIFIED: packages/sql/test/TenantScope.postgres.test.ts:176-226]`: it runs `TenantScope.enableRls(...)` over `CoreStoresSql.layer()` on a fresh schema (core migrations only), then reads `pg_class` for `relrowsecurity` and, for "pin P8", lists `SELECT relname FROM pg_class WHERE relnamespace = current_schema()::regnamespace AND relkind = 'r' AND relrowsecurity` sorted: `["auth_audit_log", "sessions", "verification_reservations", "verification_tokens"]` (plus `accounts`, `users` with `includeDirectory`) and `disableRls` leaves `[]`. It also exercises plugin kinds on scratch tables (`:239-300`) typed as `TenantScope.DeclaredTable` at `:239`. It `describe.skipIf(skip)` without `AWTHAQ_POSTGRES_URL`.
- Baseline run (this session): `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/sql/test/TenantScope.postgres.test.ts packages/sql/test/CoreTablePins.test.ts packages/sql/test/TenantScoped.test.ts packages/sql/test/CoreTables.test.ts packages/core/test/AuthTenancy.test.ts` -> `Test Files 5 passed (5)`, `Tests 51 passed (51)`, 1.9 s; container started and removed by the script (no `awthaq-test-pg-*` left). `[VERIFIED: run this session]`
- A file under `features/` cannot be run through `pnpm test:pg <file>`: that form calls `pnpm exec vitest run <file>` at the repo root, whose `projects` list is `packages/*`, `examples/*` only, and the run found no files (`include: test/**/*.test.ts`). The BDD leg runs only in `pnpm test:pg` with no arguments (`vitest run` then `pnpm test:bdd`), measured at 124-326 s in Phase 11. `[VERIFIED: scripts/test-pg.sh:34-41; vitest.config.ts; probe this session]`
- No existing harness migrates every first-party plugin on Postgres. Per-plugin contract runs use `TestSql`; the CLI test applies `passwordAndRoles` on Postgres (`packages/cli/test/Migration.postgres.test.ts`); the organization middleware test runs `enableRls` over Organization's declarations on Postgres (`TenantMiddleware.test.ts:240-250`, hand-built `DeclaredTable`s).
- **Recommended confirmation (two legs):**
  1. Real composition (`features/features/_guard/tenancy-composition.steps.test.ts`, Postgres branch when `AWTHAQ_POSTGRES_URL` is set, otherwise the pure assertions only): `TestSql.layer("tenancy_composition")`, `TestSql.prepareRlsProbe(role)` (core migrations + role + grants), `Migrations.apply(auth.migrations)` for the plugin ledger, `TenantScope.enableRls({ plugins: auth.tenancy, includeKeyed: true, includeDirectory: true })`, then read back the tables that carry the policy: `SELECT c.relname FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid WHERE p.polname = 'awthaq_tenant' AND c.relnamespace = current_schema()::regnamespace ORDER BY p.oid` and assert equality with the K1D1 literal's table list, plus `relrowsecurity` and `relforcerowsecurity` per table. `ORDER BY p.oid` reflects creation order only in practice (OID allocation is monotonic until wraparound); treat it as MEDIUM and keep the DDL-order contract pinned by the pure `coverage` literal. Repeat with the K0D0 set after `disableRls`. Also pin, once, the per-table policy text (`pg_policies.qual`) as a pre-move literal so a reworded `usingExpression` fails (the "byte for byte on Postgres" part).
  2. Fallback / file-runnable leg: `packages/sql/test/TenancyCatalogue.postgres.test.ts` (runnable with `pnpm test:pg <file>`): create stub tables for the K1D1 literal's tables (column `tenantId` / the keyed column / the `via` and parent key columns), run `enableRls` over a `declared` literal, assert the same read-back. Needs a second copy of the 33-entry declared literal; the features pin proves that literal equals `auth.tenancy`.
- **Unknown (flag for Wave 0 spike):** whether all 17 plugins' migrations apply together on one Postgres schema through `Migrations.apply`/`TestSql`. They apply on SQLite (verified); `Migrations.apply` on Postgres needs the regclass codec which `TestSql.layer` registers (`regclassTypes`). If the spike fails, use leg 2 only and record it.
- CI Postgres confirmation stays open (no git remote), recorded as in Phases 8-11.

## Call-site census (question 5)

Searched `packages/*/src`, `packages/*/test`, `features/`, `examples/`, `docs/`, every `README.md`, `spec/`, `.changeset/`, `scripts/`, excluding `lib`, `node_modules`, `.planning`, `.scratch`, `.plan`. Per name:

| Name | Users (file:line) | Action |
|------|-------------------|--------|
| `TenantScope.TENANT_SETTING` | none outside `TenantScope.ts` (uses `TENANT_SETTING` at :80, :92, :236); `TenantScoped.TENANT_SETTING` is the original (`TenantScoped.ts:22`) | In `TenantScope.ts` replace the local alias use with `TenantScoped.TENANT_SETTING`; drop the export |
| `TenantScope.partitionedTables` / `directoryTables` | `TenantScope.ts:46,49,101,103`; `sql/test/CoreTablePins.test.ts:69,75` (P1); `sql/test/TenantScoped.test.ts:167,169,170`; docs: `spec/behaviors/28-tenancy.md:74` ("`TenantScope.partitionedTables` is that view"); `.changeset/core-table-catalogue.md:9` (historical, do not edit); `CoreTables.ts:6` (comment) | `coverage` reads `CoreTables.*`; re-point the two tests; fix spec line and comment |
| `TenantScope.coverage` | `sql/test/CoreTablePins.test.ts:80,87,94,111,127` (P2); `sql/test/TenantScoped.test.ts:164,195,203`; `TenantScope.ts:157` (enableRls) | Move to `TenancyCatalogue.coverage`; re-point tests |
| `TenantScope.DeclaredTable` | `core/src/Auth.ts:667,782,840,850`; `test/src/TenantConformance.ts:95`; `sql/test/TenantScope.postgres.test.ts:239` | Re-point to `TenancyCatalogue.DeclaredTable`; Auth/TenantConformance are src edits, the postgres test is a pin-file edit |
| `TenantScope.Coverage` | `TenantScope.ts:70,90,100-101,103,...` only | Moves with `coverage` |
| `TenantScope.RlsOptions` | `sql/test/TenantScoped.test.ts:163` only | Re-point to the new options type |
| `TenantScope.enableRls/disableRls/withTenant` | unchanged names; callers: `features/step-definitions/TenancySteps.ts:743-744,772`, `packages/organization/src/TenantMiddleware.ts:133,186` and `test/TenantMiddleware.test.ts:240`, `packages/test/src/TenantConformance.ts:294,313,326,334`, `packages/admin/test/contract/ImpersonationRecords.ts:895,909,912`, `packages/core/test/AuthEventsUnitOfWork.test.ts:229`, `sql/test/TenantScope.postgres.test.ts` | None (they build `plugins` structurally: `{ plugin, table, tenancy }` stays assignable) |
| Docs naming `enableRls({ plugins: auth.tenancy })` only | `docs/plugin-authoring.md:162`, `packages/sql/README.md:150-170`, ADR-EA-018 decision 5 amended | No change needed (call shape unchanged) |
| README line naming the lists | `packages/sql/README.md:128` ("`TenantScope`'s lists, `Auth.make`'s Derived-parent check and `@awthaq/test`'s `LaggingReplica` read it") and its tail ("defended by the inline pins in `test/CoreTablePins.test.ts`") | Update the sentence: the lists are `CoreTables`'; coverage and the Derived-parent check are `TenancyCatalogue` |
| Spec traceability rows | `spec/traceability.md:250,252` (rows for `TenantScoped.test.ts` "`TenantScope.coverage` per tenancy kind" and `CoreTablePins.test.ts` "the `TenantScope` lists and the full `coverage` output"), `:54` sources list | Update wording and add rows for new tests |

Historical CHANGELOG.md lines and old changesets mention `TenantScope` generally; they are history and must not be edited.

**Pins with "never edited after their add commit":** `packages/sql/test/CoreTablePins.test.ts` header: "The expected side of every assertion is inline text on purpose ... This file is never edited after its add commit." `[VERIFIED: CoreTablePins.test.ts:1-8]`; it names `TenantScope.partitionedTables/directoryTables` (P1, :68-76) and `TenantScope.coverage` (P2, :78-130), so it MUST be re-pointed (the decided "Pin change"). `packages/sql/test/TenantScope.postgres.test.ts` carries "Phase 5 Wave 0 pin P8" inside it (:204-226) and names `TenantScope.DeclaredTable` at :239: its edit is also a Pin change (type name only). `TenantScoped.test.ts` is not a pin file but its `coverage` describe is the source CoreTablePins copied "verbatim" (CoreTablePins.test.ts:32); re-point it in place or merge into the catalogue suite (discretion).

**Pin-change convention (Phases 8-11)** `[VERIFIED: commit bodies of 7e17e14d, edba4eb5; .planning/phases/11-.../11-04-SUMMARY.md "Re-pointed pins"]`: each commit that changes a pin carries a paragraph in the commit message, verbatim shape:

> Pin change (harness only): packages/scim/test/ScimConnectionGate.sql.test.ts, the deletion-versus-create case. Its waiter moves from the claim key organization_domain_claim:org:<id> to organization_live:org:<id> in shared mode, because the create now waits at the gate before it reaches the claim lock (it takes none). The assertion object ({ delete: "ok", create: "InvalidScimConnection", connectionRows: 0 }) is unchanged.

and the SUMMARY has a `## Re-pointed pins (Pin change (harness only))` section with the `git diff` evidence that only the reference line changed; a later check reads "last commit touching `<pin file>` carries `Pin change:`". Phase 12 wording: `Pin change: packages/sql/test/CoreTablePins.test.ts (P1, P2): TenantScope.partitionedTables/directoryTables/coverage -> CoreTables.partitionedTables/directoryTables and TenancyCatalogue.coverage; every expected literal is byte-identical.`

## The other rebuilders (question 6)

- `packages/test/src/TenantConformance.ts:93-100` `[VERIFIED]`:
  ```ts
  const declaredTables = (config: { readonly plugin: TenantIsolationConfig<never, never, never>["plugin"] }): ReadonlyArray<TenantScope.DeclaredTable> =>
    Object.entries(config.plugin.tenancy ?? {}).map(([table, declaration]) => ({ plugin: config.plugin.id, table, tenancy: declaration.tenancy }));
  ```
  Used at `:142` (`declaredTables(config).filter(...)` for `covers`) and `:295` (`TenantScope.enableRls({ plugins: declaredTables(config), includeKeyed: true })`). Its `plugin` type is `{ id; tenancy? | undefined }` (no `dependsOn`, `:66-70`), so it can take `TenancyCatalogue.declared([config.plugin])` ONLY if `declared`'s parameter type is the narrow `{ id, tenancy? }` (the recommended `Declaring` type). `packages/test` already depends on `@awthaq/sql` (`package.json:36`) and already imports `{ TenantScope, TenantScoped }` (`TenantConformance.ts:21`): no new edge.
- `packages/test/src/internal/contractRunner.ts:236-266` `[VERIFIED]` `declarationProblems(plugin, shape)` iterates `Object.entries(plugin.tenancy ?? {})` (`:243`) to check that each declared table exists and that every named column (`column`; `via`; the parent's `parentKey`) exists in the migrated shape. It can iterate `TenancyCatalogue.declared([plugin])` instead (same data, `{ plugin, table, tenancy }`). It already imports `{ CoreMigrations } from "@awthaq/sql"` (`:4`): no new edge. Messages must stay byte-identical (`table "..." is declared but no migration creates it`, ...).
- `packages/cli/src/Plugin.ts:57-69` `[VERIFIED]`: `describeTenancy(declaration: TenantScoped.TableDeclaration)` is a four-case `switch` returning display strings (`partitioned "<col>"`, `keyed "<col>"`, `derived via "<via>" of <parent>`, `global: <reason>`); `graph` applies it to `auth.manifest.plugins[i].tenancy` (`:88-90`). It imports only `type { TenantScoped }`. It re-derives nothing: it is a formatter over the manifest record and stays (as CONTEXT says).

## IDENTIFIER copies (question 7)

| Copy | Regex | Caller failure shape | Message |
|------|-------|----------------------|---------|
| `Auth.ts:777` | `/^[A-Za-z_][A-Za-z0-9_]*$/` | typed, link time: `Auth/TenancyDeclarationInvalid` (`cause: "Identifier"`) | `awthaq: plugin "<p>" table "<t>": "<bad>" is not a plain SQL identifier` |
| `TenantScope.ts:82` | same | plain `throw new Error(...)` inside the `enableRls`/`disableRls` Effect generators (surfaces as a defect), DDL time | `awthaq: <name> is not a plain SQL identifier` |
| `SealedColumn.ts:38` | same | thrown at definition time: `new InvalidDeclaration({ field, message })`, `Data.TaggedError("SealedColumn/InvalidDeclaration")` with `field: string` (NOT `Defects.InvalidConfiguration`) | `awthaq: a sealed column's <field> must be a plain SQL identifier` for `field` in `table`, `column`, `key` |

All three regexes are byte-identical `[VERIFIED: Auth.ts:777, TenantScope.ts:82, SealedColumn.ts:38; grep over packages/*/src and examples found no other identifier regex (`saml/SafeXml.ts:47` is an XML pattern)]`. In JS the `$` anchor without the `m` flag matches only the end of input, so a trailing newline is rejected; keep the regex exactly, do not "improve" it.

Existing tests of the three shapes: `AuthTenancy.test.ts:77-80` (Identifier cause only, no message), `sql/test/SealedColumn.test.ts:86` (`assert.throws(..., "plain SQL identifier")`), `core/test/LinkErrors.test.ts:123` and `cli/test/ConfigLoader.test.ts:101-107` (the `SealedColumn/InvalidDeclaration` code reaches the CLI). **There is no test of the `TenantScope` plain-Error shape** (grep finds none): add a Postgres pin before the move (Wave 0 gap G3).

Internal-module precedent for `@awthaq/sql`: `src/internal/Cells.ts` and `src/internal/traced.ts`, imported by relative path from sibling modules; `internal/Cells.ts` itself imports `../SealedColumn.ts`. `src/index.ts` exports only the top-level namespaces, and `package.json` `exports` has only `"."`, so nothing under `internal/` is importable from another package. knip: `knip.json` has no `packages/sql` workspace entry, so knip's default entry is the package's `src/index.ts`; an internal file imported by a module reachable from it is "used". An unused export from a file reachable only via the barrel's namespace (`export * as ...`) is how every module here is exposed; exporting only `isPlain` (and maybe `quote`) from the internal file and using each export keeps knip clean.

## Package and gate facts (question 8)

- `core -> sql` is allowed: ADR-EA-041 decision 3 (cited in CONTEXT); `packages/core/package.json:34` lists `"@awthaq/sql": "workspace:*"`. `Auth.ts:22` already imports `{ CoreTables, type SealedColumn, TenantScope, type TenantScoped } from "@awthaq/sql"` `[VERIFIED]`.
- `pnpm circular` (`scripts/circular.mjs`): two passes over `packages/*/src/**/*.{ts,tsx}`; pass 1 skips type imports, pass 2 counts every import including `import type`; any cycle in pass 2 fails. Current tree: clean (no output). So `TenancyCatalogue` importing `TenantScope` even as `import type` would fail. `[VERIFIED: scripts/circular.mjs:1-60; run this session]`
- `pnpm check:error-tags`: scans `class X extends Data.TaggedError("Tag")` declarations in `packages/*/src` for internal/wire tag collisions and forbids `Effect.die(new Error(`. Current: `error-tags: 165 internal and 137 wire error tags, none shared` (Phase 8 baseline was 164; one added since). The catalogue declares no tagged error (plain data) so the count must stay 165 / 137; `Auth/TenancyDeclarationInvalid` stays declared in `Auth.ts:110`. `[VERIFIED: run this session]`
- `pnpm check:contract-tests`: `all 21 plugin classes run the contract suite; @awthaq/test stays dev-only` (unchanged); `pnpm check:transactions`: clean. `[VERIFIED: run this session]`
- `packages/sql/src/index.ts` style `[VERIFIED: full file read]`: a long header comment with one description per module, then alphabetical `export * as X from "./X.ts";` lines. `TenancyCatalogue` sorts after `StoreFailure` and before `TenantScope`. Add a header sentence like the `CoreTables.ts` one ("CoreTables.ts: the core-table catalogue ...").
- knip baseline: Phase 8 recorded `Unused files (165)`, all untracked tool dirs (`.reports/` 101, `.claude/` 39, `.codex/` 25), exit 1; compare against it, filtered form `pnpm knip 2>&1 | grep -v '^\.claude/' | grep -v '^\.reports/' | grep -v '^\.codex/'`, and require no row under `packages/`, `features/`, `spec/`, `examples/`, `scripts/` (`.planning/phases/08-baseline-and-go-no-go-measurements/08-BASELINE.md`). `pnpm format:check` is also dirty on untracked `.codex/hooks` (26 files). Do not add `@awthaq/core` to sql's dependencies (cycle; STATE note).
- `tsc -b tsconfig.json` is up to date at HEAD (ran in 0.4 s). Cross-package vitest imports `lib/` output, so re-run `npx tsc -b tsconfig.json` after each src change in `sql` before running `core` / `test` / `features` tests.

## Spec and docs (question 9)

- **ADR-EA-018** `spec/decisions/018-tenancy-is-an-organization.md`: Revision `1.7`, effective 2026-11-10 `[VERIFIED: Document Control table]`. Decision 10 (plugin tables declare tenancy) says `Auth.make` "validates the declarations and exposes them as `auth.tenancy`" and that `@awthaq/sql`'s `TenantScoped` is the store-level filter; "Decision 5, amended." says `TenantScope.enableRls({ plugins: auth.tenancy, includeKeyed })` covers plugin tables. It says nothing about core's `partitioned | directory | none` vocabulary and nothing about where validation lives.
- **BEH-EA-328** (`spec/behaviors/28-tenancy.md`, doc revision `1.17`, effective 2026-12-02): the REQUIREMENT block names the four refusals and `auth.tenancy`; the prose says "A core parent is one of the catalogue's stamped tables (`CoreTables.isStamped`), so `auth_relay_cursor` and `rate_limit_buckets` are refused as `UnknownParent`". BEH-EA-233 (:74 in that file) says "The partitioned tables are `CoreTables.partitionedTables`: `TenantScope.partitionedTables` is that view, and `includeDirectory` adds `CoreTables.directoryTables`" (needs the edit). BEH-EA-231/232 were not re-read in full (only 233 and 328 contain dropped-name text). `spec/behaviors/01-plugin-contract.md:104-108`: the `<id>_` key rule and "its value MUST be the table's tenancy declaration (BEH-EA-328)"; no change needed.
- **Where core's separate vocabulary is justified today** (TEN-04 evidence):
  1. `packages/sql/src/CoreTables.ts:11-17`: the type doc: "`partitioned`: a `"tenantId"` column the row-level-security policy filters on. `directory`: a `"tenantId"` column that is a membership stamp, resolved across tenants (users, accounts). `none`: no `"tenantId"` column at all." and the header: "It is a classification, not a schema (ADR-EA-004): no column names, types, defaults, indexes or DDL live here."
  2. v1.0 Phase 5 research `.planning/milestones/v1.0-phases/05-core-table-list-cleanup/05-RESEARCH.md` "Catalogue design" table, shape C, verdict **Reject**: "`directory` has no counterpart in `TenantScoped.Tenancy`; adding a variant changes the plugin-facing union and the exhaustive `switch` in `Auth.ts:857-866` and cli `describeTenancy`" and "Reject (widens a public union for a core-only distinction)".
  3. `.planning/research/PITFALLS.md` Pitfall 31: "a catalogue that starts holding column lists or types drifts from migrations".
  4. `.planning/research/FEATURES.md` Candidate 5 open question: "ADR-EA-018 decision 10 and BEH-EA-328 rationale for core's separate vocabulary (the review asks this explicitly)".
  So the answer to TEN-04's "check the rationale": the rationale exists in planning records but is NOT written in decision 10 or BEH-EA-328; the check result is "kept, and now written down".
- **Draft note (substance).** For ADR-EA-018 decision 10 (append a paragraph) and BEH-EA-328 (append to the prose after the core-parent sentence): "Core's own tenancy vocabulary (`CoreTables.Tenancy`: `partitioned`, `directory`, `none`) stays separate from the four plugin kinds. `partitioned` is the core-side view of what a plugin declares as Partitioned (a `"tenantId"` column the policy filters on; `TenancyCatalogue.coverage` emits the same `{ kind: "column", column: "tenantId" }` for both), but `directory` (a tenant-stamped membership column resolved across tenants; covered only on request, `includeDirectory`) and `none` (no tenant column at all) have no plugin-kind counterpart: a plugin table that carries no tenant is declared Global, a deliberate statement with a printed reason that makes no claim about columns, and no plugin declares a directory table. Folding the core words into the plugin union would widen a public union (`TenantScoped.Tenancy`, the exhaustive switches in `Auth`, `describeTenancy` and `TenantConformance`) for core-only facts, and would make `TenancyCatalogue` carry schema facts (which table has a tenant column), which ADR-EA-004 keeps out of the catalogue. The two vocabularies meet in one place: a Derived parent that names a core table must satisfy `CoreTables.isStamped`, and `coverage` begins from `CoreTables.partitionedTables` and `directoryTables`." Also record, as a non-decision observation, that validation and coverage resolve a Derived parent by two different rules (BEH-EA-328 vs BEH-EA-233), pinned by the matrix, with unification deferred.
- **Revision mechanics:** edit both Document Control tables: ADR-EA-018 `1.7 -> 1.8` and BEH-28 `1.17 -> 1.18`, update `Effective Date`, and append a `1.8 (2026-12-xx): ...` / `1.18 (...)` entry to Change History in the existing `<br>`-separated format; check 14 in `spec/scripts/check-drift.mjs` fails when `Revision` is not the newest version in Change History `[VERIFIED: check-drift.mjs:203-225]`. Also: BEH-EA-233 prose line (dropped export text); `spec/overview.md:48` (the `@awthaq/sql` module list names `CoreTables`; add `TenancyCatalogue`); `spec/traceability.md:54` (sources) and rows `:248-253` (re-word `TenantScoped.test.ts` and `CoreTablePins.test.ts`; add rows for each new test file; check 10 verifies enforcement cells name real test files). `pnpm spec:verify:strict` baseline: `PASS: 32 FAIL: 0 SKIP: 0`.
- **sql README** `packages/sql/README.md:128` needs the sentence fix noted in the census; the "Optional row-level security" section (:148-170) needs no change (call shape unchanged).

## Changesets (question 10)

- Format `[VERIFIED: .changeset/core-table-catalogue.md, connection-lifecycle-read-side.md, scim-connection-live-gate.md, drop-saml-connection-domain.md]`: front matter `---` / `"@awthaq/<pkg>": minor|patch` per line / `---`, then one paragraph of what changed, a blank line, then a paragraph starting `Migration:`. All packages are in one `fixed` group in `.changeset/config.json`, so bumps move together at version time.
- Bump level for a pre-1.0 public export removal: `minor` for the package that loses the export (`@awthaq/sql` is `0.2.0`). Precedents: Phase 11 `scim-connection-live-gate.md` (`@awthaq/scim: minor`, `@awthaq/organization: minor`, `Migration:` for a renamed type alias), Phase 10 `connection-lifecycle-read-side.md` (`@awthaq/organization: minor`, `@awthaq/saml: patch`), v1.0 `core-table-catalogue.md` (`@awthaq/sql: minor`, `@awthaq/test: patch`, `@awthaq/core: patch`). Recommended: `@awthaq/sql: minor`, `@awthaq/test: patch`, `@awthaq/core: patch`.
- `Migration:` examples (verbatim starts): "Migration: `TenantScope.partitionedTables` and `TenantScope.directoryTables` are now typed `ReadonlyArray` of their table-name literals ... values and order are unchanged. ... No data or schema migration." (core-table-catalogue); "Migration: `PreparedUpdate.previous` and the `previous` parameter of `OrganizationConnectionLifecycle.remove` are removed. A protocol now returns `{ connectionId, domains, write }` ..." (connection-lifecycle-read-side); "Migration: `ScimConnections.layerStore` now requires the exposed `OrganizationDirectory` and `OrganizationLiveGate` instead of the connection lifecycle ... and `Scim`'s exported type alias `ConnectionLifecycle` is now `ConnectionLiveGate`." (scim-connection-live-gate).
- **Draft for this phase (one paragraph per dropped name, as CONTEXT requires):** "Migration: `TenantScope.partitionedTables` and `TenantScope.directoryTables` are removed; read `CoreTables.partitionedTables` and `CoreTables.directoryTables` (same values, same order). `TenantScope.TENANT_SETTING` is removed; read `TenantScoped.TENANT_SETTING`. `TenantScope.coverage`, `TenantScope.DeclaredTable`, `TenantScope.Coverage` and `TenantScope.RlsOptions` are removed; use `TenancyCatalogue.coverage`, `TenancyCatalogue.DeclaredTable`, `TenancyCatalogue.Coverage` and `TenancyCatalogue.CoverageOptions` (same shapes). `TenantScope.enableRls`, `disableRls` and `withTenant` are unchanged, and `enableRls({ plugins: auth.tenancy })` still takes what `auth.tenancy` returns. `Auth.make`'s `TenancyDeclarationInvalid` keeps its tag, fields, four causes and messages. No data or schema migration." Describe the added public module `TenancyCatalogue` (declared, violations, coverage) in the first paragraph.

## Common Pitfalls

### Pitfall 1: Merging the two Derived-parent rules
**What goes wrong:** One resolver accepts or refuses a different declaration set (transitive `dependsOn`, same name in two plugins) or changes which tables are covered (Derived under Keyed or directory parents), silently dropping a table's policy.
**Why it happens:** "validates and derives coverage" reads as one walk; the two rules look redundant.
**How to avoid:** Keep both bodies verbatim in one file; run the matrix pin unchanged (cases 17-23, 27, 38, 39 are the guards).
**Warning signs:** A matrix row's `skipped` count changes; the pin file shows in a diff; the real-composition `skipped` list is no longer the 5 tables above.

### Pitfall 2: A silent RLS coverage regression
**What goes wrong:** A table loses its policy; nothing fails on SQLite because `enableRls` is a no-op off Postgres.
**How to avoid:** the real-composition literal (K0D0, K0D1, K1D0, K1D1) plus the Postgres policy read-back; the literal must come from the pre-move run.
**Warning signs:** the covered count differs from 8/10/23/25.

### Pitfall 3: Editing a pin to pass
**What goes wrong:** Expected literals are regenerated (`vitest -u`) to match new output.
**How to avoid:** The only allowed pin edits are call-site names in their own `Pin change` commit; verify with `git diff` that only import and call lines changed. Re-point the pin while both old and new names resolve so the commit is demonstrably neutral.

### Pitfall 4: Catalogue importing TenantScope, or a type-only cycle
**What goes wrong:** `pnpm circular` pass 2 and `tsc -b` fail.
**How to avoid:** direction `TenantScope -> TenancyCatalogue`; `Coverage`/`DeclaredTable`/options live in the catalogue; `internal/Identifier.ts` imports nothing.

### Pitfall 5: Check order and first-violation identity
**What goes wrong:** Collecting violations per entry (or sorting) changes which `TenancyDeclarationInvalid` an operator sees, and its message.
**How to avoid:** three whole passes in order; `Auth.make` throws `violations[0]`; cases 34-36 pin it. Keep `checkTenancy` between `checkTableDependencies` and `checkSealedColumns`.

### Pitfall 6: `declared` from the wrong array
**What goes wrong:** `auth.tenancy` follows input order instead of link order.
**How to avoid:** pass `order` (from `linkPlugins`) to the catalogue; case 40.

### Pitfall 7: Infinite loop in a collecting cycle walk
**How to avoid:** stop the walk for an entry on its first repeated name (as today's `throw` does) and keep the unscoped `declared.find`.

### Pitfall 8: Changing the identifier rule's strictness or failure shapes
**What goes wrong:** Global tables newly validated (case 33 would start failing for a table like `p.g`), `TenantScope`'s plain `Error` becoming a typed error, or `SealedColumn`'s `field` message changing.
**How to avoid:** one regex/predicate, each caller keeps its own throw and message; Global entries still skipped in `violations` pass 1.

### Pitfall 9: Declaration-emit naming (TS2883)
**What goes wrong:** Phase 11 hit "declaration emit cannot name X" when adding an exposed service. Here `Built.tenancy`'s element type moves to `TenancyCatalogue.DeclaredTable`; it is reachable through the root namespace export, so naming works, but compositions that hand-list types should be checked by `tsc -b` and `npx tsc -p tsconfig.test.json`.

### Pitfall 10: Real-composition pin placed where it cannot see all plugins, or run only on SQLite
**How to avoid:** `features/` guard file; the Postgres leg only runs in the full `pnpm test:pg` (or with a user-provided `AWTHAQ_POSTGRES_URL` and `pnpm --filter @awthaq/features test`).

## Code Examples

### Matrix pin generation (core test; names illustrative)

```ts
// Source: packages/core/test/AuthTenancy.test.ts:7-28 (builder + refusal), TenantScope.coverage today
const T = AuthPlugin.Table;
const cases: ReadonlyArray<{ readonly id: string; readonly plugins: () => ReadonlyArray<AuthPlugin.Any> }> = [
  { id: "21", plugins: () => { const a = plugin("a", { shared: T.global("g") });
      return [a, plugin("b", { shared: T.partitioned(), b_c: T.derived("shared", "sId") }, [a])]; } },
  // ... the other 39 rows of the divergence table
];
const outcome = (plugins: ReadonlyArray<AuthPlugin.Any>) => {
  try { return { ok: true, tenancy: Auth.make(plugins as never).tenancy } as const; }
  catch (e) { return e instanceof Auth.TenancyDeclarationInvalid
      ? ({ ok: false, pluginId: e.pluginId, table: e.table, cause: e.cause, message: e.message } as const) : (() => { throw e; })(); }
};
// For each case x { includeKeyed } x { includeDirectory }: compare outcome and coverageOf({ plugins: declared, ... }) with the committed literal.
// `declared` is auth.tenancy when accepted, else the entries in input order (every refused case lists dependencies first).
```

### The catalogue's `coverage` is today's `TenantScope.coverage` body, moved verbatim

```ts
// Source: packages/sql/src/TenantScope.ts:99-146 (move unchanged; it reads CoreTables.partitionedTables / directoryTables directly)
export const coverage = (options: CoverageOptions | undefined) => { /* identical body */ };
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Core lists duplicated in `Auth.ts`, `TenantScope`, `LaggingReplica`, `TenancySteps` | One `CoreTables` catalogue | v1.0 Phase 5 | This phase builds on it; do not reopen CAT-01..04 |
| Validation in `Auth.ts`, coverage in `TenantScope` | `TenancyCatalogue` hosts both | This phase | `Auth.make` becomes a caller |
| Three `IDENTIFIER` copies | One internal predicate | This phase | Failure shapes stay per caller |

**Deprecated/outdated:** `TenantScope.partitionedTables`, `directoryTables`, `TENANT_SETTING`, `coverage`, `DeclaredTable`, `Coverage`, `RlsOptions` (removed this phase).

## Runtime State Inventory

Not a rename/migration phase in the data sense (no stored string changes, no migration). Explicit answers anyway:

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | None: no table, column, policy name (`awthaq_tenant`) or setting (`awthaq.tenant_id`) changes; `TENANT_SETTING`'s value is untouched (the alias is dropped, `TenantScoped.TENANT_SETTING` stays) | none |
| Live service config | None — verified by reading: no external service stores export names | none |
| OS-registered state | None | none |
| Secrets/env vars | None; `AWTHAQ_POSTGRES_URL` only gates tests | none |
| Build artifacts | `packages/*/lib` are stale after any `src` change; cross-package tests import `lib` | run `npx tsc -b tsconfig.json` before cross-package vitest and before any script importing `lib/` |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | All 17 first-party plugins' migrations apply together on one Postgres schema through `Migrations.apply` + `TestSql` (verified on SQLite only) | Postgres confirmation | Leg 1 of the Postgres pin cannot be written as designed; fallback is leg 2 (stub tables in `packages/sql`) |
| A2 | `pg_policy.oid` order equals policy creation order on a fresh container | Postgres confirmation | Order read-back would be flaky; keep order pinned only by the pure `coverage` literal and compare the policy table SET on Postgres |
| A3 | `pg_policies.qual` text is stable across the move (same `usingExpression` string) | Postgres confirmation | A pre-move `qual` literal is only worth pinning if the executor captures it from a real run in Wave 1; the plan should treat it as optional |
| A4 | The recommended option-type name `CoverageOptions` and function names `declared` / `violations` / `coverage` | Architecture Patterns | Discretion per CONTEXT; renaming only touches the changeset text and tests |
| A5 | The planned plan split (4 plans) is workable | Validation Architecture | Discretion; the only hard rule is pins first and export removal + changeset in one plan |
| A6 | `check-drift.mjs` check 10 requires every traceability-row test path to exist but does not require every test file to have a row | Spec and docs | If wrong, a missing row fails `spec:verify:strict`; the plan adds rows anyway |

## Open Questions

1. **Does the whole composition migrate on Postgres?**
   - Known: it migrates on SQLite and creates all 25 covered tables/columns; per-plugin Postgres contract suites exist.
   - Unclear: the 17-plugin set on one Postgres schema.
   - Recommendation: Wave 0 spike inside the pins plan; if it fails, ship leg 2 only and record "real composition on Postgres: not confirmed, stub tables confirm the DDL list".
2. **Pin the per-table policy text (`qual`) on Postgres?**
   - Known: `enableRls`'s DDL text is built by `usingExpression`; no test pins it.
   - Recommendation: yes if cheap (one query per table, literal captured from a real pre-move run); otherwise rely on the existing behavioural cases.
3. **Does `TenantScope` keep any option-type alias after the drop?**
   - CONTEXT: `enableRls` takes the catalogue's options type directly; do not leave `TenantScope.RlsOptions`.
4. **Pre-existing hazards to record, not fix:** `enableRls` is not atomic on a bad plugin identifier (earlier tables already got DDL); a plugin table named like a core table overwrites core's policy (case 39). Both are out of scope ("byte for byte unchanged"); note them in the SUMMARY.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| node | everything | ✓ | v26.13.0 (engines `>=22.12.0`) | — |
| pnpm | scripts | ✓ | 11.20.0 | — |
| docker | `pnpm test:pg` (Debian `postgres:16`) | ✓ | 29.1.3 (daemon up) | no Postgres confirmation; record open |
| tsc -b | cross-package vitest | ✓ | up to date at HEAD | — |
| Postgres via `pnpm test:pg` | TEN-01/03 Postgres leg | ✓ | started on port 55435 and removed by the script (5-file baseline passed in 5.5 s) | — |
| git remote / CI | CI confirmation | ✗ | no remote configured | record "CI confirmation open" as Phases 8-11 did |

**Never touch:** `dawa-*` containers (ports 55432, 55433, 5000, 59000) are running on this machine; use only `AWTHAQ_TEST_PG_PORT=55435` with `env -u AWTHAQ_POSTGRES_URL`.

## Validation Architecture

(`workflow.nyquist_validation` is absent from `.planning/config.json` (only `workflow.use_worktrees`, `workflow._auto_chain_active` are set), so this section is included.)

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.0.2 + `@effect/vitest`; `features/` adds `@effect-cucumber/vitest` |
| Config files | root `vitest.config.ts` (`projects`: `packages/*`, `examples/*`), per-package `vitest.config.ts`, `features/vitest.config.ts` (`include: features/**/*.steps.test.ts`) |
| Quick run (SQLite) | `env -u AWTHAQ_POSTGRES_URL pnpm exec vitest run packages/core/test/TenancyMatrixPins.test.ts packages/core/test/AuthTenancy.test.ts packages/sql/test/TenancyCatalogue.test.ts packages/sql/test/CoreTablePins.test.ts packages/sql/test/TenantScoped.test.ts packages/sql/test/CoreTables.test.ts packages/sql/test/SealedColumn.test.ts packages/test/test/TenantConformance.test.ts` (run `npx tsc -b tsconfig.json` first) |
| Features quick run | `env -u AWTHAQ_POSTGRES_URL pnpm --filter @awthaq/features test features/_guard` |
| Postgres (files in packages) | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg packages/sql/test/TenantScope.postgres.test.ts packages/sql/test/CoreTablePins.test.ts packages/sql/test/TenancyCatalogue.postgres.test.ts packages/core/test/TenancyMatrixPins.test.ts` |
| Full suite | `pnpm test` (SQLite), `pnpm test:bdd`, and `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` with no file (vitest leg then BDD leg; includes the features Postgres leg) |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| TEN-01 | 40-case matrix: `Auth.make` outcome + 4 coverage combos as one committed literal, before any move | unit pin | `pnpm exec vitest run packages/core/test/TenancyMatrixPins.test.ts` | ❌ Wave 0 |
| TEN-01 | Real composition: `auth.tenancy` (33 entries) and `coverage` K0D0/K0D1/K1D0/K1D1 literals | unit pin (features guard) | `pnpm --filter @awthaq/features test features/_guard/tenancy-composition` | ❌ Wave 0 |
| TEN-01/03 | Postgres: `enableRls` over real `auth.tenancy` leaves the K1D1 policy table set; `disableRls` leaves none | Postgres | full `pnpm test:pg` (features leg) and stub-table leg `pnpm test:pg packages/sql/test/TenancyCatalogue.postgres.test.ts` | ❌ Wave 0 |
| TEN-02 | `declared` equals `auth.tenancy` in link order (case 40) | unit | matrix pin + `packages/sql/test/TenancyCatalogue.test.ts` | ❌ Wave 0 |
| TEN-02 | `violations` three-pass order and detail templates; Global skipped; stamped-core acceptance; unscoped cycle | unit | `pnpm exec vitest run packages/sql/test/TenancyCatalogue.test.ts` | ❌ Wave 0 |
| TEN-02 | `Auth.make` refusal stays tested through `Auth.make`, same tag, four causes, messages | unit | `pnpm exec vitest run packages/core/test/AuthTenancy.test.ts` | ✅ (unchanged) |
| TEN-02 | `coverage` shapes per tenancy kind | unit | `packages/sql/test/TenantScoped.test.ts` (re-pointed) or the merged catalogue suite | ✅ (Pin-neutral re-point) |
| TEN-02 | Catalogue is not a schema, no import of `TenantScope`, no cycle | gate | export key-set assertion in `TenancyCatalogue.test.ts`; `pnpm circular`; `npx tsc -b tsconfig.json` | ❌ Wave 0 (key-set) / ✅ gates |
| TEN-03 | One predicate; three failure shapes unchanged (`SealedColumn/InvalidDeclaration` + `field`; `TenantScope` plain `Error`; `Identifier` violation) | unit | `SealedColumn.test.ts:86` (existing), `AuthTenancy.test.ts:77` (existing, cause only), NEW pin for `enableRls` plain-Error message on Postgres | ❌ Wave 0 (enableRls shape) |
| TEN-03 | CoreTablePins P1/P2 reproduce with unchanged literals after re-point | pin | `pnpm exec vitest run packages/sql/test/CoreTablePins.test.ts` (SQLite and `pnpm test:pg` same file) | ✅ (Pin change commit) |
| TEN-03 | Dropped exports are gone; no stale reference | gate | `grep -rnE "TenantScope\.(partitionedTables|directoryTables|TENANT_SETTING|coverage|DeclaredTable|Coverage|RlsOptions)" packages features examples docs spec --include='*.ts' --include='*.md'` prints nothing except history (`CHANGELOG.md`, old changesets); `npx tsc -b tsconfig.json`; `npx tsc -p tsconfig.test.json` | gate |
| TEN-03 | Changeset exists with `Migration:` per dropped name | gate | `git diff --name-only` contains the new `.changeset/*.md`; `grep -c "^Migration:" <file>` >= 1 | ❌ Wave 3 |
| TEN-04 | ADR-EA-018 decision 10 and BEH-EA-328 carry the note; Revision == newest Change History | gate | `pnpm spec:verify:strict` (PASS >= 32, FAIL 0, SKIP 0) | ❌ Wave 4 |
| all | error tags, transactions, contract tests, readmes | gate | `pnpm check:error-tags` (165 / 137), `pnpm check:transactions`, `pnpm check:contract-tests` (21 plugin classes), `pnpm check:readmes` | ✅ |

### Sampling Rate
- **Per task commit:** the quick SQLite run above (after `npx tsc -b tsconfig.json`).
- **Per wave merge:** `pnpm test`, `pnpm test:bdd`, `pnpm circular`, `pnpm check:error-tags`, the `test:pg` file run.
- **Phase gate:** `npx tsc -b tsconfig.json`, `npx tsc -p tsconfig.test.json` (0 `error TS`; two known `warning TS377149` in `features/step-definitions/TestingHarnessSteps.ts`), `pnpm circular`, `pnpm check:error-tags` (165 / 137), `pnpm check:contract-tests`, `pnpm check:transactions`, `pnpm check:readmes`, `pnpm spec:verify:strict`, `pnpm knip` (filtered form; only the 165 untracked-dir rows), `pnpm test`, `pnpm test:bdd`, full `pnpm test:pg`.
- **Latest suite baselines (Phase 11 close, HEAD `efbb892a`):** unit 437 files, 6857 passed, 2 expected fail (`packages/test/test/PluginMigrations.test.ts`, `packages/web/test/Session.test.ts`), 51 skipped; BDD 40 files, 1581 passed, 44 skipped; full Postgres 447 files, 6928 passed, 2 expected fail, 1 skipped (CONTEXT/STATE quote 6930/2/1; the Phase 11 SUMMARY records 6928, use the SUMMARY figure and re-measure at Wave 0). Known intermittents: `StoreContract` SQLite timeout; `TenantMiddleware` ephemeral-port failure on Postgres. Phase 12 adds files, so expected deltas are "baseline plus new tests".

### Wave 0 Gaps
- [ ] G1 `packages/core/test/TenancyMatrixPins.test.ts` — TEN-01 matrix (40 cases x 4 combos, literal generated from a real pre-move run); sample generator in the scratchpad (`matrix2.mjs`).
- [ ] G2 `features/features/_guard/tenancy-composition.steps.test.ts` — TEN-01 real-composition literals (+ SQLite-created-tables check, + Postgres leg).
- [ ] G3 Postgres pin for the `TenantScope` identifier shape: `enableRls({ plugins: [ { plugin: "p", table: 'bad"t', tenancy: partitioned() } ] })` dies with `awthaq: bad"t is not a plain SQL identifier` (the only message of that shape; today untested). Place beside G4 or in a new `packages/sql/test/TenantScopeIdentifier.postgres.test.ts`.
- [ ] G4 `packages/sql/test/TenancyCatalogue.postgres.test.ts` — stub-table Postgres leg (fallback to G2's Postgres leg).
- [ ] G5 `packages/sql/test/TenancyCatalogue.test.ts` — created in the catalogue plan (not a pin): `violations`/`declared`/`coverage` unit cases, key-set guard for the module's exports (no `columns`/`types`/DDL), the merged fixture set (discretion).
- [ ] G6 Record `12-BASELINE`-style numbers (the gates above at HEAD) before the first src change, as Phases 8-11 did.
- Framework install: none needed.

### Suggested plan split (discretion)
1. Pins (new files only): G1, G2 (+ Postgres leg), G3/G4, baseline numbers. No `src` change.
2. Catalogue: `internal/Identifier.ts`, `TenancyCatalogue.ts`, `SealedColumn` + `TenantScope` use the predicate, `TenantScope.coverage` delegating, `Auth.make` mapping the first violation, `Built.tenancy` type; pins unedited and green.
3. Consumers and export removal: `TenantConformance`/`contractRunner` consume `declared`; own `Pin change` commit re-pointing `CoreTablePins` (and `TenantScope.postgres.test.ts` type name) while both names resolve; then delete `TenantScope` exports; `index.ts`; changeset with `Migration:` lines — one plan, as locked.
4. Spec and docs (TEN-04), README sentence, traceability rows, `spec/overview.md`; phase-close gates and three consecutive full `pnpm test:pg` runs.

## Security Domain

`security_enforcement` is absent from config (treated as enabled).

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | — |
| V3 Session Management | no | — |
| V4 Access Control | yes | Postgres RLS coverage is the tenant isolation backstop (ADR-EA-018 decision 5): the covered-table list is the control; pinned by TEN-01 |
| V5 Input Validation | yes | `IDENTIFIER` predicate: identifiers from plugin declarations reach DDL text (`ALTER TABLE "x"`, `CREATE POLICY ... USING (...)`) |
| V6 Cryptography | no | — (`SealedColumn` is only a caller of the identifier rule) |

### Known Threat Patterns

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Silent RLS coverage regression: a table loses its `awthaq_tenant` policy during the move; SQLite no-ops `enableRls`, nothing fails | Information disclosure / Elevation of privilege | Pins before the move: 40-case matrix + real-composition literals (8 / 10 / 23 / 25 covered, 5 skipped by default) + Postgres policy read-back; pins re-pointed only in a `Pin change` commit with unchanged literals |
| Identifier validation weakened by the merge (e.g. Global tables now validated, regex loosened, or `TenantScope`'s DDL-time check removed because `Auth.make` "already validated") | Tampering (SQL injection through DDL text) | One byte-identical regex; keep `TenantScope`'s own check (public `coverage`/`enableRls` accept hand-built `plugins` that never passed `Auth.make`); pin cases 28-33 and the `enableRls` plain-Error shape (G3) |
| Export removal breaks an operator's `enableRls({ plugins: auth.tenancy })` | Denial of service of the isolation setup (a deploy script fails or, worse, falls back to no RLS) | `enableRls` name and the `auth.tenancy` array type are unchanged; the `plugins` option stays structurally `{ plugin, table, tenancy }`; changeset `Migration:` names every dropped export and its new home; `tsc -p tsconfig.test.json` over `features/` and `examples/` |
| Pins edited to pass | Repudiation (the control that proves nothing changed is the thing changed) | `git diff` check that the pin commit touches only import/call-site lines; "last commit touching the pin carries `Pin change:`" check as in Phase 11 |
| Catalogue drifts into a schema (column lists/types) | Integrity (a second source of truth drifting from migrations) | ADR-EA-004; export key-set guard; the catalogue only holds identifiers copied from declarations |
| Pre-existing: `enableRls` is not atomic on a bad plugin identifier; a plugin table named like a core table overwrites core's policy (case 39) | Integrity | Out of scope (byte-for-byte); record in the SUMMARY; unreachable through `Auth.make`-validated real plugins (names must start `<id>_`) |
| Secrets/PII in new tests or logs | Information disclosure | The matrix and composition pins carry only table/column names; no tenant ids, emails or keys; keep it so |

## Sources

### Primary (HIGH confidence, files read this session)
- `packages/core/src/Auth.ts` :105-120, :655-675, :740-919, :1280-1320
- `packages/sql/src/TenantScope.ts` (full), `packages/sql/src/CoreTables.ts` :1-150, `packages/sql/src/TenantScoped.ts` :1-60 (+ import lines), `packages/sql/src/SealedColumn.ts` :25-80, `packages/sql/src/index.ts` (full), `packages/sql/package.json`
- `packages/core/test/AuthTenancy.test.ts` (full), `packages/sql/test/CoreTablePins.test.ts` :1-140, `packages/sql/test/TenantScoped.test.ts` :130-214, `packages/sql/test/TenantScope.postgres.test.ts` :1-300
- `packages/test/src/TenantConformance.ts` :20-125, :285-300, `packages/test/src/internal/contractRunner.ts` :225-275, `packages/cli/src/Plugin.ts` :40-95, `packages/test/src/TestSql.ts` :130-175
- `features/step-definitions/shared/FirstPartyComposition.ts`, `features/vitest.config.ts`, `features/package.json`, `features/tsconfig.test.json`, `features/features/_guard/*.steps.test.ts`
- `scripts/circular.mjs`, `scripts/check-error-tags.mjs` (head), `scripts/check-contract-tests.mjs` (head), `scripts/test-pg.sh`, `knip.json`, `.changeset/{core-table-catalogue,connection-lifecycle-read-side,scim-connection-live-gate,drop-saml-connection-domain}.md`, `.changeset/config.json`
- `spec/decisions/018-tenancy-is-an-organization.md`, `spec/behaviors/28-tenancy.md` (:1-16, :60-80, :205-232), `spec/behaviors/01-plugin-contract.md` :100-108, `spec/traceability.md` rows 54, 163, 248-253, `spec/overview.md` :44-50, `spec/scripts/check-drift.mjs` (header, check 14), `packages/sql/README.md` :125-175
- Planning: CONTEXT, REQUIREMENTS (TEN-01..04), STATE, `.planning/research/{ARCHITECTURE,FEATURES,PITFALLS}.md` (Candidate 5; Pitfalls 19, 31), `.planning/milestones/v1.0-phases/05-core-table-list-cleanup/05-RESEARCH.md`, Phase 8 `08-BASELINE.md`, Phase 11 `11-02/04/08-SUMMARY.md`, commit bodies `7e17e14d`, `edba4eb5`
- Runs: `npx tsc -b`, scratch scripts under the scratchpad (`matrix.mjs`, `matrix2.mjs`, `real.mjs`, `real-sqlite.mjs`, `order.mjs`, `linkorder.mjs`, results `*.json`), `pnpm circular`, `pnpm check:error-tags`, `pnpm check:contract-tests`, `pnpm check:transactions`, `pnpm test:pg` (5 files, 51 passed), `pnpm --filter @awthaq/features test features/_guard`

Scratchpad: `/private/tmp/claude-502/-Users-mohammadalmechkor-Projects-Perso-awthaq/b70c75c0-4eaa-475e-b4e5-0128d7f5c9a2/scratchpad/12-research/` (ephemeral; the divergence table and real-composition literals above are the durable copy).

### Secondary / Tertiary
- None. No web research was needed; no external library behaviour is involved.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — no new dependency; in-repo files read.
- Architecture: HIGH — import graph checked against the files; API sketch is a recommendation (discretion items flagged A4/A5).
- Divergence table and real-composition literal: HIGH — produced by running built code; refused-case coverage uses input order (equal to link order in every such case).
- Postgres confirmation: MEDIUM — baseline files run green on Postgres; the whole-composition Postgres migration is unverified (A1, A2).
- Pitfalls/Security: HIGH.

**Research date:** 2026-12-02
**Valid until:** 2026-12-16 (repo-internal facts; re-run the matrix and `git diff d625729a -- packages/core/src/Auth.ts packages/sql/src` if the tree moves before planning)

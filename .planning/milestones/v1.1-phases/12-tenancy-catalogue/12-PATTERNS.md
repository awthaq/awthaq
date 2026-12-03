# Phase 12: Tenancy catalogue - Pattern Map

**Mapped:** 2026-12-02
**Files analyzed:** 17 new/modified (src, test, spec/docs)
**Analogs found:** 17 / 17 (all analog paths verified git-tracked)

The bodies to move are the analogs for themselves: `Auth.ts:777-906` (validation) and `TenantScope.ts:99-146` (coverage). Move verbatim; do not clean up. RESEARCH.md has the 40-case divergence table and the real-composition literals (K0D0/K0D1/K1D0/K1D1) to seed the pins.

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `packages/sql/src/internal/Identifier.ts` (new) | utility | transform | `packages/sql/src/internal/traced.ts` (header and internal shape), regex from `SealedColumn.ts:38` | role-match |
| `packages/sql/src/TenancyCatalogue.ts` (new) | service (pure) | transform | `packages/sql/src/CoreTables.ts` (classification module); bodies from `Auth.ts:777-906` + `TenantScope.ts:51-146` | exact (moved code) |
| `packages/sql/src/TenantScope.ts` (mod) | service | request-response (DDL) | itself, lines 36-183 | exact |
| `packages/sql/src/SealedColumn.ts` (mod) | model | transform | itself, line 38 | exact |
| `packages/sql/src/index.ts` (mod) | config (barrel) | n/a | itself (`CoreTables` header sentence + export line) | exact |
| `packages/core/src/Auth.ts` (mod) | service | request-response | itself, `checkSealedColumns` `:797-817` (throw-typed-error pattern) | exact |
| `packages/test/src/TenantConformance.ts` (mod) | utility | transform | itself `:93-100` | exact |
| `packages/test/src/internal/contractRunner.ts` (mod) | utility | transform | itself `:236-266` | exact |
| `packages/core/test/TenancyMatrixPins.test.ts` (new) | test (pin) | transform | `packages/core/test/AuthTenancy.test.ts:1-28` + `packages/sql/test/CoreTablePins.test.ts:1-40` | role-match |
| `features/features/_guard/tenancy-composition.steps.test.ts` (new) | test (pin) | batch | `features/features/_guard/world-table.steps.test.ts`; plugin list `features/step-definitions/shared/FirstPartyComposition.ts:21-39` | role-match |
| `packages/sql/test/TenancyCatalogue.test.ts` (new) | test | transform | `packages/sql/test/TenantScoped.test.ts` (`coverage` describe), `packages/core/test/AuthTenancy.test.ts` | role-match |
| `packages/sql/test/TenancyCatalogue.postgres.test.ts` (new, fallback leg) | test | CRUD (DDL) | `packages/sql/test/TenantScope.postgres.test.ts:176-300` | exact |
| `packages/sql/test/CoreTablePins.test.ts`, `TenantScope.postgres.test.ts` (Pin change) | test (pin) | n/a | themselves | exact |
| `.changeset/<name>.md` (new) | config | n/a | `.changeset/core-table-catalogue.md` | exact |
| `spec/decisions/018-...md`, `spec/behaviors/28-tenancy.md`, `spec/overview.md:48`, `spec/traceability.md:54,248-253` | spec | n/a | existing Change History entries in the same files | exact |
| `packages/sql/README.md:128` | docs | n/a | itself | exact |
| `CoreTables.ts:6` comment | comment | n/a | itself | exact |

## Pattern Assignments

### `packages/sql/src/internal/Identifier.ts` (utility, transform)

**Analog:** `packages/sql/src/internal/traced.ts:1` header style: `// @awthaq/sql — <what> (private to the package).` Imports nothing (import graph rule; `pnpm circular` counts type imports).

**Regex to copy byte for byte** (`SealedColumn.ts:38`, identical at `Auth.ts:777`, `TenantScope.ts:82`):
```typescript
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const isPlain = (name: string): boolean => IDENTIFIER.test(name);
```
Export only what callers use (knip). Each caller keeps its failure shape: `Auth` (via catalogue violation) typed `Identifier`; `TenantScope` plain `Error(\`awthaq: ${name} is not a plain SQL identifier\`)` (`TenantScope.ts:85-88`); `SealedColumn` `new InvalidDeclaration({ field, message })`. Do not add the `m` flag.

---

### `packages/sql/src/TenancyCatalogue.ts` (service, transform)

**Analog:** `packages/sql/src/CoreTables.ts` for module style (classification module, no DDL, no schema facts, ADR-EA-004). Imports: `./CoreTables.ts`, `./internal/Identifier.ts`, `import type * as TenantScoped from "./TenantScoped.ts"`. Must NOT import `TenantScope` or core.

**Types to move from `TenantScope.ts:51-78`** (rename `RlsOptions` to e.g. `CoverageOptions`):
```typescript
export interface DeclaredTable { readonly plugin: string; readonly table: string; readonly tenancy: TenantScoped.Tenancy }
export interface RlsOptions { readonly includeDirectory?: boolean; readonly plugins?: ReadonlyArray<DeclaredTable>; readonly includeKeyed?: boolean }
export type Coverage =
  | { readonly table: string; readonly kind: "column"; readonly column: string }
  | { readonly table: string; readonly kind: "parent"; readonly parent: string; readonly via: string; readonly parentKey: string };
```

**`coverage` body: move `TenantScope.ts:99-146` unchanged**, except `partitionedTables`/`directoryTables` become `CoreTables.partitionedTables`/`CoreTables.directoryTables`. Key traits to keep: parent resolved by `covered.some((cover) => cover.table === tenancy.parent)`, `done` keyed by table name, skipped reason `"its parent table is not covered by this call"`, one pass for Partitioned+Keyed then Derived fixed point.

**`declared`**: move `Auth.ts:779-789` body with a narrow parameter `{ id; tenancy? }` (so `TenantConformance` can pass `[config.plugin]`). Keep `Object.entries(plugin.tenancy ?? {})`.

**`violations`**: move `Auth.ts:850-905` verbatim as plain data. Three whole passes in order (identifiers over all entries, Derived parents over all, cycles over all). Core excerpt to keep:
```typescript
const identifiersOf = (entry) => { switch (entry.tenancy._tag) {
  case "Partitioned": case "Keyed": return [entry.table, tenancy.column];
  case "Derived": return [entry.table, tenancy.parent, tenancy.via, tenancy.parentKey];
  case "Global": return []; } };            // Global skipped on purpose (case 33)
const visible = new Set<string>([entry.plugin, ...(plugin?.dependsOn ?? []).map((dep) => dep.id)]);
const parent = declared.find((c) => c.table === tenancy.parent && visible.has(c.plugin));
if (parent === undefined) { if (CoreTables.isStamped(tenancy.parent)) continue; /* UnknownParent */ }
if (parent.tenancy._tag === "Global") /* GlobalParent */
// cycle: seen = new Set([entry.table]); declared.find((c) => c.table === parentName)  // UNSCOPED (case 27)
```
Violation = `{ plugin, table, cause, detail }`, detail strings exactly as `Auth.ts:866,885,889,898`. Collecting version must `break` after recording a Cycle (today's `throw` ended the walk; otherwise infinite loop). No tagged error here (`pnpm check:error-tags` count stays 165/137). `cause` literal union must stay assignable to core's `TenancyDeclarationInvalid["cause"]`.

---

### `packages/core/src/Auth.ts` (service, request-response)

**Analog:** itself. Delete `IDENTIFIER` (`:777`), `declaredTenancy` (`:779-789`), `checkTenancy` (`:836-906`). Keep class `TenancyDeclarationInvalid` (`:110-115`), tag map `:189`/`:207`. Replace import `TenantScope` (`:22`) with `TenancyCatalogue`; `Built.tenancy` type (`:667`) becomes `ReadonlyArray<TenancyCatalogue.DeclaredTable>`.

**Throw-typed-error pattern to copy** (existing `invalid` constructor, `Auth.ts:844-849`):
```typescript
new TenancyDeclarationInvalid({ pluginId: entry.plugin, table: entry.table, cause,
  message: `awthaq: plugin "${entry.plugin}" table "${entry.table}": ${detail}` });
```
New call site (keep position between `checkTableDependencies` and `checkSealedColumns`, `:1297-1301`; feed `order`, not the input array):
```typescript
const [first] = TenancyCatalogue.violations(order);
if (first) throw new TenancyDeclarationInvalid({ pluginId: first.plugin, table: first.table, cause: first.cause,
  message: `awthaq: plugin "${first.plugin}" table "${first.table}": ${first.detail}` });
// ... and at :1312  tenancy: TenancyCatalogue.declared(order),
```

---

### `packages/sql/src/TenantScope.ts` (service, DDL)

**Analog:** itself. Keep `enableRls` (`:154-183`), `disableRls`, `withTenant`, `POLICY`, `UNSET`, `usingExpression`. Drop exports `TENANT_SETTING` (`:43`; use `TenantScoped.TENANT_SETTING` at `:80,92,236`), `partitionedTables`, `directoryTables`, `DeclaredTable`, `RlsOptions`, `Coverage`, `coverage`. Import `* as TenancyCatalogue` and call `TenancyCatalogue.coverage(options)` at `:157`; type `options?: TenancyCatalogue.CoverageOptions`. `identifier()` (`:85-88`) keeps its plain `Error`, switching the test to `isPlain`. Order of work (RESEARCH): delegate first with old exports still present, re-point pins, then delete exports plus changeset in one plan.

---

### `packages/sql/src/index.ts` (barrel)

**Analog:** itself. Add a header sentence in the style of `// CoreTables.ts: the core-table catalogue (...)` and `export * as TenancyCatalogue from "./TenancyCatalogue.ts";` between `StoreFailure` and `TenantScope` (alphabetical). Do not export `internal/Identifier`.

---

### `packages/test/src/TenantConformance.ts` and `internal/contractRunner.ts` (utility, transform)

**Analog:** themselves. `TenantConformance.ts:93-100` `declaredTables` becomes `TenancyCatalogue.declared([config.plugin])` (used at `:142`, `:295`); `contractRunner.ts:243` `Object.entries(plugin.tenancy ?? {})` iterates `TenancyCatalogue.declared([plugin])`. Messages byte-identical. No new package edge (both already import `@awthaq/sql`).

---

### `packages/core/test/TenancyMatrixPins.test.ts` (pin test, transform)

**Analog:** `packages/core/test/AuthTenancy.test.ts:7-28`.
```typescript
import { assert, describe, it } from "@effect/vitest";
import * as Layer from "effect/Layer";
import * as Auth from "../src/Auth.ts";
import * as AuthPlugin from "../src/AuthPlugin.ts";
const plugin = (id, tables, dependsOn = []): AuthPlugin.Any => ({ id, apiVersion: 1,
  contract: { identifier: "auth", groups: {} }, tables: Object.keys(tables), tenancy: tables,
  migrations: [], dependsOn, layer: Layer.empty });
const refusal = (plugins) => { try { Auth.make(plugins as never); } catch (error) {
  return error instanceof Auth.TenancyDeclarationInvalid ? error : undefined; } return undefined; };
```
**Pin conventions** from `packages/sql/test/CoreTablePins.test.ts:1-8`: header states the expected side is inline text (not a snapshot, no `vitest -u`) and the file is never edited after its add commit. Route the coverage call through one local helper (`const coverageOf = (o) => TenantScope.coverage(o)`) so the Pin change touches only import + helper. Cases: the 40 rows of RESEARCH "Divergence table" x 4 option combos; compare whole message strings.

---

### `features/features/_guard/tenancy-composition.steps.test.ts` (pin test, batch)

**Analog:** `features/features/_guard/world-table.steps.test.ts` (plain vitest guard file named `*.steps.test.ts`; `import { describe, expect, it } from "vitest"`; picked up by `features/vitest.config.ts` include). Plugin list from `everyFirstPartyPlugin` in `features/step-definitions/shared/FirstPartyComposition.ts:21-39` (17 plugins). Commit K0D0/K0D1/K1D0/K1D1 literals (8/10/23/25 covered, 5 skipped for K0) from RESEARCH. Postgres leg: `TestSql.layer` + `TestSql.prepareRlsProbe` + `Migrations.apply(auth.migrations)`, only when `AWTHAQ_POSTGRES_URL` is set; close clients (`Effect.scoped`, LeakGuard). Cannot run via `pnpm test:pg <file>`.

---

### `packages/sql/test/TenancyCatalogue.postgres.test.ts` (test, DDL)

**Analog:** `packages/sql/test/TenantScope.postgres.test.ts:176-300` (`describe.skipIf(skip)` without `AWTHAQ_POSTGRES_URL`; `enableRls` over `CoreStoresSql.layer()`, read `pg_class.relrowsecurity` and policy tables; scratch-table declared case at `:239`). Run: `AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <file>` (baseline from RESEARCH). Optional A3 `pg_policies.qual` pin.

---

### `packages/sql/test/TenancyCatalogue.test.ts` (test)

**Analog:** `packages/sql/test/TenantScoped.test.ts` `coverage` describe (`:163-203`, source of the CoreTablePins "verbatim" copy) plus `AuthTenancy.test.ts` for violations. Include an export key-set guard for `TenantScope` (dropped names) and an Identifier Postgres plain-Error pin (gap G3, no test today).

---

### Pin Change commits

`packages/sql/test/CoreTablePins.test.ts` (P1 `:69,75`; P2 `:80,87,94,111,127`) and `TenantScope.postgres.test.ts:239` (type name). Own commit, body paragraph in the Phase 8-11 shape:
`Pin change: packages/sql/test/CoreTablePins.test.ts (P1, P2): TenantScope.partitionedTables/directoryTables/coverage -> CoreTables.partitionedTables/directoryTables and TenancyCatalogue.coverage; every expected literal is byte-identical.`
Do it while old and new names both resolve; verify with `git diff` that only import/call lines changed.

---

### `.changeset/<name>.md`

**Analog:** `.changeset/core-table-catalogue.md` (front matter `"@awthaq/sql": minor`, `"@awthaq/test": patch`, `"@awthaq/core": patch`; one paragraph of what changed; blank line; paragraph starting `Migration:`). Draft Migration text is in RESEARCH "Changesets" (one clause per dropped name: `partitionedTables`, `directoryTables`, `TENANT_SETTING`, `coverage`, `DeclaredTable`, `Coverage`, `RlsOptions`). Do not edit historical changesets.

---

### Spec and docs (TEN-04)

**Analog:** existing Change History format in each file (`<br>`-separated). ADR-EA-018 Revision `1.7 -> 1.8` (append paragraph to decision 10); BEH-28 `1.17 -> 1.18` (append to prose after the core-parent sentence; also fix BEH-EA-233 line 74 text "`TenantScope.partitionedTables` is that view"). Draft note substance in RESEARCH "Spec and docs". Check 14 in `spec/scripts/check-drift.mjs` requires Revision == newest Change History entry. Also `spec/overview.md:48`, `spec/traceability.md:54,248-253`, `packages/sql/README.md:128`, `CoreTables.ts:6`. Gate: `pnpm spec:verify:strict` (baseline PASS 32).

## Shared Patterns

### Pins before moves; pin edits only in own commit
**Source:** `packages/sql/test/CoreTablePins.test.ts:1-8`, Phase 11 `Pin change` convention.
**Apply to:** all pin files.

### Plain data across the seam, typed error in core
**Source:** `Auth.ts:110-115` (class), `:844-849` (constructor).
**Apply to:** catalogue `violations`, `Auth.make`. Gate: `pnpm check:error-tags` stays 165/137.

### Import-direction rule
`TenantScope -> TenancyCatalogue -> CoreTables, TenantScoped (type), internal/Identifier`; `SealedColumn -> internal/Identifier`. Gate: `pnpm circular`, `npx tsc -b tsconfig.json` (re-run after every sql src change before cross-package vitest).

### Barrel and internal-module convention
**Source:** `packages/sql/src/index.ts` header + alphabetical `export * as`; `internal/` imported by relative `./internal/x.ts`; only `.` in `package.json` exports.

## No Analog Found

| File | Role | Reason |
|---|---|---|
| (none) | | Pg whole-composition migration of all 17 plugins is untried (RESEARCH A1); fall back to the stub-table leg. |

## Metadata

**Analog search scope:** `packages/sql/{src,test}`, `packages/core/{src,test}`, `packages/test/src`, `features/`, `.changeset/`, RESEARCH call-site census.
**Tracked-source gate:** `git ls-files` confirmed for `TenantScope.ts`, `CoreTables.ts`, `internal/*`, `AuthTenancy.test.ts`, `CoreTablePins.test.ts`, `features/features/_guard/*`, `FirstPartyComposition.ts`, `.changeset/core-table-catalogue.md`, `TenantConformance.ts`, `contractRunner.ts`; `Auth.ts`, `SealedColumn.ts` are plain tracked src (not checked mirrors).
**Pattern extraction date:** 2026-12-02

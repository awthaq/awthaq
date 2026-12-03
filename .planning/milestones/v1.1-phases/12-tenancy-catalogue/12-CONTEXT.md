# Phase 12: Tenancy catalogue - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning

<domain>
## Phase Boundary

One module, `TenancyCatalogue` in `@awthaq/sql`, takes the composed plugins' tenancy declarations and owns both halves that are written twice today: declaration validation (`Auth.ts` `declaredTenancy`/`checkTenancy`, the four causes `Identifier`, `UnknownParent`, `GlobalParent`, `Cycle`) and RLS coverage derivation (`TenantScope.coverage`). `Auth.make` only calls it and maps its first violation to `TenancyDeclarationInvalid`, which stays in core with the same tag, fields, four causes and messages. One `IDENTIFIER` rule replaces the three copies (`Auth.ts:777`, `TenantScope.ts:82`, `SealedColumn.ts:38`). Row-level-security coverage is byte for byte unchanged: a generated declaration matrix and the real composition's covered-table literal are pinned before any move and reproduce afterwards, on Postgres too. TEN-04 checks the rationale for core's separate tenancy vocabulary. No migration, no new package edge (`core -> sql` exists; the catalogue imports neither core nor `TenantScope`).

Out of scope: `CoreTables` content and its v1.0 pins (CAT-01..04), the store-level filter `TenantScoped`, `enableRls`/`disableRls`/`withTenant` behaviour, `cli/Plugin.ts` `describeTenancy` (a display formatter), `Built.tenancy`'s array type (what `enableRls({ plugins: auth.tenancy })` takes).

</domain>

<decisions>
## Implementation Decisions

### Export surface
- One home per name: `TenancyCatalogue` is a public module of `@awthaq/sql` (exported from the package root like `CoreTables`) and owns `DeclaredTable`, `Coverage`, the coverage options type and `coverage`; `TenantScope` keeps only the RLS actions (`enableRls`, `disableRls`, `withTenant`, taking the catalogue's options type) and drops `partitionedTables`, `directoryTables`, `TENANT_SETTING`, `coverage`, `DeclaredTable` and `Coverage`, with one changeset carrying a `Migration:` line per dropped name (each name's new home: `CoreTables.partitionedTables`, `CoreTables.directoryTables`, `TenantScoped.TENANT_SETTING`, `TenancyCatalogue.*`) — **Reversibility:** costly — public exports of `@awthaq/sql` read by `core/Auth.ts`, `test/TenantConformance.ts`, `sql/test/TenantScope.postgres.test.ts`, `sql/test/TenantScoped.test.ts` and the pin file `sql/test/CoreTablePins.test.ts`; the package is unpublished, so no external caller breaks. Pin files that name a dropped export are re-pointed in their own commit with a `Pin change` reason and unchanged expected values.

### Core tenancy vocabulary (TEN-04)
- Keep core's separate vocabulary (`CoreTables.Tenancy`: `partitioned`, `directory`, `none`) beside the plugin kinds (Partitioned, Keyed, Derived, Global), and add a note to ADR-EA-018 decision 10 and BEH-EA-328 saying why: `directory` (tenant-stamped, RLS only on request) and `none` (no tenant column) have no plugin-kind equivalent, and folding them in would make the catalogue carry schema facts (ADR-EA-004, research Pitfall 31). Revision and Change History bump together; `pnpm spec:verify:strict` — **Reversibility:** costly — a spec decision; the alternative rewrites `CoreTables` and its v1.0 pins.

### Locked by the roadmap (not discussed)
- Derived-parent resolution keeps its two rules, because success criterion 1 requires byte-for-byte reproduction: validation resolves a parent among the plugin's own tables, its direct `dependsOn` plugins' tables and tenant-stamped core tables (`CoreTables.isStamped`), refuses a Global parent, and detects cycles with an unscoped by-name lookup; coverage resolves a parent by table name among tables already covered, in a fixed-point loop, and reports the rest as `skipped` with the reason "its parent table is not covered by this call". The catalogue hosts both and the pin matrix records where they differ (same table name in two plugins, transitive `dependsOn`, a Derived table under a Keyed parent without `includeKeyed` or under a directory table without `includeDirectory`). Unifying them would change RLS coverage and is a separate, user-approved change, not this phase.
- `coverage()` order is DDL order and a contract (`CoreTables.ts` header): partitioned core tables, directory tables when requested, declared Partitioned, Keyed when `includeKeyed`, then Derived in fixed-point order.

### Decided autonomously
- [Pins] Q: "How is the TEN-01 declaration matrix built?" → Selected: "A pin test generates declarations x options (partitioned, keyed, Derived chains of depth 1-3, Derived on a stamped core table, on a directory table, on a Global parent, orphan parent, cross-plugin parent with and without dependsOn, transitive dependsOn, same table name in two plugins, cycles of length 2 and 3; x includeKeyed and includeDirectory) and records today's coverage() output (covered in order, skipped with reasons) and the TenancyDeclarationInvalid cause and message as one committed literal, never edited after its add commit" — test-only, deletable without touching src
- [Pins] Q: "How is the real composition's covered list pinned?" → Selected: "Auth.make over every first-party plugin, its covered table list (includeKeyed false and true) committed as a literal, and confirmed on Postgres through enableRls and the policies it creates; CI confirmation recorded open (no git remote), as Phases 8-11 did" — test-only
- [Pins] Q: "In what order do pins and moves land?" → Selected: "Pins commit before any src move; a pin changes only in its own commit with its own reason" — process, as Phases 8-11
- [Catalogue] Q: "What does the catalogue take and return?" → Selected: "Structural input ReadonlyArray<{ id, dependsOn: ReadonlyArray<{ id }>, tenancy? }> (AuthPlugin.Any satisfies it); returns declared (what auth.tenancy is, plugin order), violations as plain data (plugin, table, cause, detail) in today's check order (identifiers, then parents, then cycles), and coverage(options); Auth.make throws the first violation as the same TenancyDeclarationInvalid" — internal shape behind one call
- [Catalogue] Q: "May the catalogue import TenantScope?" → Selected: "No: TenantScope imports the catalogue; pnpm circular (counts type-only imports) and tsc -b gate it" — direction already fixed by the roadmap
- [IDENTIFIER] Q: "Where does the one IDENTIFIER rule live?" → Selected: "One regex and predicate in an internal @awthaq/sql module, not exported from the package root; the catalogue, TenantScope and SealedColumn use it and keep their own failure shapes (typed violation, plain Error, Defects.InvalidConfiguration); Auth.ts loses its copy" — internal module
- [Consumers] Q: "Which other rebuilders of the declared list move?" → Selected: "test/TenantConformance.ts and test/internal/contractRunner.ts consume the catalogue's declared; cli/Plugin.ts describeTenancy is a formatter and stays" — internal call sites

### Claude's Discretion
- Plan split and wave order, provided the pins plan lands first and the export removal plus its changeset is one plan.
- Whether `core/test/AuthTenancy.test.ts` and the `TenantScope.coverage` cases in `sql/test/TenantScoped.test.ts` merge into one catalogue suite sharing one fixture set, or are re-pointed in place; either way `Auth.make`'s refusal stays tested through `Auth.make`.
- The coverage options type's name in the catalogue (today `TenantScope.RlsOptions`).

</decisions>

<code_context>
## Existing Code Insights

### Reusable Assets
- `packages/sql/src/CoreTables.ts`: the v1.0 core-table catalogue (`partitionedTables`, `directoryTables`, `isStamped`), the precedent for a classification module with no DDL and a drift guard (`test/CoreTables.test.ts`, SQLite and Postgres).
- `packages/sql/test/CoreTablePins.test.ts`: P2 freezes `TenantScope.coverage` output from a real run; P1 pins `TenantScope.partitionedTables`/`directoryTables`.
- `packages/core/test/AuthTenancy.test.ts`: the `Auth.make` refusal cases (four causes).
- `packages/sql/test/TenantScope.postgres.test.ts`: real Postgres RLS cases, including a declared-plugins case (`:239`).
- `features/step-definitions/shared`: `everyFirstPartyPlugin` builds the full first-party plugin list.

### Established Patterns
- Pins and red tests commit before `src` changes; a pin changes only in its own commit with its own reason; spec Revision and Change History bump together (Phases 8-11).
- Breaking export removal ships with a changeset carrying a `Migration:` line (GATE-03; Phase 10 `previous` removal, Phase 11 `Scim` alias).
- `core -> sql` is the only allowed edge (ADR-EA-041 decision 3); core errors stay in core and plain data crosses the seam (`pnpm check:error-tags`).

### Integration Points
- `packages/core/src/Auth.ts:777-908` (`IDENTIFIER`, `declaredTenancy`, `checkTenancy`), `:1299` (`checkTenancy(order)`), `:1312` (`tenancy: declaredTenancy(order)`), `:667` (`Built.tenancy` type).
- `packages/sql/src/TenantScope.ts:43-152` (pass-throughs, `DeclaredTable`, `RlsOptions`, `Coverage`, `IDENTIFIER`, `coverage`), `packages/sql/src/SealedColumn.ts:38`.
- `packages/test/src/TenantConformance.ts:95`, `packages/test/src/internal/contractRunner.ts:243`.
- `packages/sql/src/index.ts` (module list and header comment).
- Spec: ADR-EA-018 decision 10, BEH-EA-328 and BEH-EA-233 (`spec/behaviors/28-tenancy.md`), `packages/sql/README.md` (RLS rollout).

</code_context>

<specifics>
## Specific Ideas

- Research: `.planning/research/ARCHITECTURE.md` "Candidate 5", `FEATURES.md` "Candidate 5", `PITFALLS.md` Pitfalls 19 and 31. Pitfall 19's warning signs apply as review checks: a catalogue test built on its own tiny plugin list instead of the real one; changing skipped counts; `Auth.make` still looping over declarations.
- Phase 10 dropped tables, so the real-composition literal is written once, now.

</specifics>

<deferred>
## Deferred Ideas

- Unifying the two Derived-parent resolution rules (validation scope vs coverage by name): a coverage-changing decision for a later phase, with its own pins.

</deferred>

# Phase 12: Tenancy catalogue - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-02
**Phase:** 12-tenancy-catalogue
**Areas discussed:** Export surface, Core tenancy vocabulary (TEN-04)

---

## Export surface

| Option | Description | Selected |
|--------|-------------|----------|
| One home per name | TenancyCatalogue owns DeclaredTable, Coverage, the coverage options and coverage(); TenantScope keeps only enableRls/disableRls/withTenant and drops partitionedTables, directoryTables, TENANT_SETTING, coverage, DeclaredTable and Coverage, each with a Migration: line | ✓ |
| Roadmap minimum | Drop only partitionedTables and directoryTables; coverage and DeclaredTable stay on TenantScope and delegate to the catalogue | |
| Discuss deeper | Walk the export surface question by question | |

**User's choice:** One home per name (Recommended)
**Notes:** Costly (public exports of `@awthaq/sql`); the package is unpublished.

---

## Core tenancy vocabulary (TEN-04)

| Option | Description | Selected |
|--------|-------------|----------|
| Keep, with a note | ADR-EA-018 decision 10 and BEH-EA-328 note why core's partitioned/directory/none stays separate from the plugin kinds | ✓ |
| Revise: one vocabulary | Express core tables in the plugin kinds (Partitioned plus a directory flag, Global for none); CoreTables, its pins and the spec change | |
| Discuss deeper | Read the ADR and BEH text together first | |

**User's choice:** Keep, with a note (Recommended)
**Notes:** —

---

## Claude's Discretion

- Plan split and wave order (pins first; the export removal and its changeset in one plan).
- Merge or re-point `AuthTenancy.test.ts` and the `TenantScope.coverage` cases.
- The coverage options type's name in the catalogue.

## Deferred Ideas

- Unifying the two Derived-parent resolution rules (a coverage-changing decision for a later phase).

## Decided autonomously

[auto] [Pins] — Q: "How is the TEN-01 declaration matrix built?" → Selected: "A generated declarations x options pin test recording today's coverage() output and TenancyDeclarationInvalid causes and messages as one committed literal, never edited after its add commit" (reversible technical — decided autonomously: test-only)
[auto] [Pins] — Q: "How is the real composition's covered list pinned?" → Selected: "Auth.make over every first-party plugin, covered list literal (includeKeyed false and true), confirmed on Postgres through enableRls; CI confirmation open" (reversible technical — decided autonomously: test-only)
[auto] [Pins] — Q: "In what order do pins and moves land?" → Selected: "Pins before any src move; a pin changes only in its own commit with its own reason" (reversible technical — decided autonomously: process)
[auto] [Catalogue] — Q: "What does the catalogue take and return?" → Selected: "Structural plugin input; declared, plain-data violations in today's check order, coverage(options); Auth.make throws the first as TenancyDeclarationInvalid" (reversible technical — decided autonomously: internal shape behind one call)
[auto] [Catalogue] — Q: "May the catalogue import TenantScope?" → Selected: "No; TenantScope imports the catalogue" (reversible technical — decided autonomously: direction fixed by the roadmap)
[auto] [IDENTIFIER] — Q: "Where does the one IDENTIFIER rule live?" → Selected: "An internal @awthaq/sql module; each caller keeps its failure shape; Auth.ts loses its copy" (reversible technical — decided autonomously: internal module)
[auto] [Consumers] — Q: "Which other rebuilders of the declared list move?" → Selected: "TenantConformance.ts and contractRunner.ts consume declared; cli describeTenancy stays" (reversible technical — decided autonomously: internal call sites)

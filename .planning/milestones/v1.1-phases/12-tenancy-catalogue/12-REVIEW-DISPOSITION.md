---
phase: 12
review: 12-REVIEW.md
titles: json
findings:
  - id: IN-01
    severity: info
    disposition: deferred
    title: "`coverage` shadows the module's own `declared` export"
  - id: IN-02
    severity: info
    disposition: deferred
    title: "The `cause` union is written twice"
  - id: IN-03
    severity: info
    disposition: skipped
    title: "The Postgres stub pin has no link to the features pin it copies"
  - id: IN-04
    severity: info
    disposition: skipped
    title: "`plugin?.dependsOn ?? []` guards a state that cannot occur"
open: 0
total: 4
recorded: 2026-12-02T22:47:46.878Z
---

# Phase 12: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| IN-01 | info | deferred | Info, outside the critical/warning fix scope; behavior-neutral rename of the local `declared` inside `coverage`, which was moved verbatim from `TenantScope.coverage`. Follow-up with the next edit of `TenancyCatalogue.ts`. |
| IN-02 | info | deferred | Info, outside the fix scope; deriving `TenancyDeclarationInvalid.cause` from `TenancyCatalogue.Violation["cause"]` is a type-only tidy-up (the core -> sql edge exists). `TenancyMatrixPins` and `AuthTenancy.test.ts` pin the four causes either way. Follow-up. |
| IN-03 | info | skipped | 12-01 compared the stub `DECLARED` with the features `TENANCY` literal by script (33/33, 12-01-SUMMARY); a test in `packages/sql` cannot import `features/`, and both literals are pins that change only by a `Pin change:` commit, which must touch both. |
| IN-04 | info | skipped | The guard was moved byte for byte from `checkTenancy` by the phase contract (no behavior or shape change in the move); removing it is a separate cleanup with no observable effect. |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.

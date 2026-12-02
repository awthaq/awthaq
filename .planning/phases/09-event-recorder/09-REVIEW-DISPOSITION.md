---
phase: 09
review: 09-REVIEW.md
titles: json
findings:
  - id: IN-01
    severity: info
    disposition: open
    title: "Limits paragraph overstates the \"handed-in bus\" limit"
  - id: IN-02
    severity: info
    disposition: open
    title: "The walk's skip list is hand-mirrored from `.gitignore`, and only one direction is checked"
  - id: IN-03
    severity: info
    disposition: open
    title: "Traceability rows do not name the new BEH-EA-354 cases"
  - id: WR-01
    severity: warning
    disposition: fixed
    title: "The guard misses capture shapes that bypass `.stream` / `.subscribe`"
  - id: WR-02
    severity: warning
    disposition: fixed
    title: "The exact-count rule is per line, per file, and counts strings"
open: 3
total: 5
recorded: 2026-12-02T01:32:56.025Z
---

# Phase 09: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| IN-01 | info | open | - |
| IN-02 | info | open | - |
| IN-03 | info | open | - |
| WR-01 | warning | fixed | 09-REVIEW-FIX.iter2.md (not in the current review) |
| WR-02 | warning | fixed | 09-REVIEW-FIX.iter2.md (not in the current review) |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.

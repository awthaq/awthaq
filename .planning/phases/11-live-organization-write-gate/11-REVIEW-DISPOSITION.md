---
phase: 11
review: 11-REVIEW.md
titles: json
findings:
  - id: IN-01
    severity: info
    disposition: open
    title: "`MembershipRecords.lockedForOrganization` comment still states the unconditional lock lifetime"
  - id: IN-02
    severity: info
    disposition: open
    title: "Residual timing offsets in `SqlStore.test.ts` (carried forward from iteration 1)"
  - id: WR-01
    severity: warning
    disposition: fixed
    title: "Unconditional \"a nested unit keeps its lock until the outermost transaction ends\" wording in four documents"
  - id: WR-02
    severity: warning
    disposition: fixed
    title: "`Rendezvous.test.ts` and `SqlStore.test.ts` use sleeps as the synchronisation"
  - id: WR-03
    severity: warning
    disposition: fixed
    title: "`holdAdvisoryLatch` hangs if the holder fails before it takes the lock"
open: 2
total: 5
recorded: 2026-12-02T20:50:19.359Z
---

# Phase 11: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| IN-01 | info | open | - |
| IN-02 | info | open | - |
| WR-01 | warning | fixed | 11-REVIEW-FIX.md (not in the current review) |
| WR-02 | warning | fixed | 11-REVIEW-FIX.iter2.md (not in the current review) |
| WR-03 | warning | fixed | 11-REVIEW-FIX.iter2.md (not in the current review) |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.
Re-running the gate keeps every row it can. A row the current review no longer reports is kept and its Source cell flagged, so a finding does not leave this record silently. ONE exception: when a finding id is REUSED by a different finding, the earlier decision cannot keep a row — the id is taken — and it is dropped. A RECORDED decision (anything but `open`) is named on the console when that happens; a row still at `open` is replaced silently, because `open` records no decision to lose.

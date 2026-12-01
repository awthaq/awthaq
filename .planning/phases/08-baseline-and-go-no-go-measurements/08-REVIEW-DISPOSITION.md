---
phase: 08
review: 08-REVIEW.md
titles: json
findings:
  - id: WR-01
    severity: warning
    disposition: fixed
    title: "A hang before the veto hook makes a held SQL case pass for the wrong reason"
  - id: IN-01
    severity: info
    disposition: fixed
    title: "test-pg.sh header implies CI uses a 1 GB /dev/shm"
  - id: IN-02
    severity: info
    disposition: skipped
    title: "Repeated ghost-user getSession boilerplate in the BASE-03 cases"
open: 0
total: 3
recorded: 2026-12-01T23:55:00.000Z
---

# Phase 08: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| WR-01 | warning | fixed | e7f62714: unheld hook-reach controls `organization_LiveGate_member_control` / `organization_LiveGate_team_control` assert `{ reached: true, create: "ok", childRows: 1 }`; held cases unchanged. Postgres leg now `2 passed \| 2 expected fail` for this file (the phase-close count in 08-BASELINE.md predates these two passing controls: +2 passed, not drift) |
| IN-01 | info | fixed | a6512aa1: comment-only; image and collation match CI, `--shm-size=1g` is local |
| IN-02 | info | skipped | Refactoring the BASE-03 cases would break the recorded equality between the committed and measured copies (08-GO-NO-GO.md); style only |

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.
Set `deferred` by hand and put the reason in the Source cell; both are preserved. A `|` in the reason is kept as prose and escaped on the next run.

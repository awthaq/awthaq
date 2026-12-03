---
phase: 14
review: 14-REVIEW.md
titles: json
findings:
  - id: IN-01
    severity: info
    disposition: deferred
    title: "`Credentials.collecting`'s `rotations` and its `Ref` are no longer read in production"
open: 0
total: 1
recorded: 2026-12-03T07:42:55.000Z
---

# Phase 14: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| IN-01 | info | deferred | Info (necessity), outside the critical/warning fix scope. `@awthaq/web` now takes only `{ scope }` from `collecting` and reads the rotation from `Resolved.rotation`; the only `.rotations` reader is `packages/server/test/Credentials.test.ts`. `collecting` is a pinned public name (`CredentialsSurface.test.ts`), so dropping the `Ref`/`rotations` needs a `Pin change:` commit and a changeset: follow-up for the next Credentials surface revision. |

Earlier iterations: the first review's WR-01 (no case for a resolver failing `StoreUnavailable` while the `{ user: true }` read is in flight) was fixed in 88439dcc by case W1; its mutation runs (settle skipped in the principal-stage `tapError`; outage not recorded) are in 14-REVIEW-FIX.md's git history. The third mutation (`once` not completing its Deferred) is unobservable on this path: the only waiter is the interrupted sibling, and the recorded outage keeps `userMemo` from being read again. The second review found no critical or warning finding.

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.

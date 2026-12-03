---
phase: 13
review: 13-REVIEW.md
titles: json
findings:
  - id: IN-01
    severity: info
    disposition: deferred
    title: "The \"a collation key must be last\" invariant is enforced only by the test runner"
  - id: IN-02
    severity: info
    disposition: deferred
    title: "`describe` in `contract.ts` reads like the test-framework function"
  - id: IN-03
    severity: info
    disposition: deferred
    title: "The collation guard runs after the first `listed` read, and its refusal prints a meaningless expected/listed pair"
open: 0
total: 3
recorded: 2026-12-03T04:16:19.000Z
---

# Phase 13: Code Review Disposition

| Finding | Severity | Disposition | Source |
|---------|----------|-------------|--------|
| IN-01 | info | deferred | Info, outside the critical/warning fix scope. No declaration today puts a collation key anywhere but last; `orderCase` refuses one in every suite. Moving the rule into `Keyset.key`/`KeysetSql.make` (a type-level or construction-time check) is a follow-up. |
| IN-02 | info | deferred | Info, outside the fix scope; a behavior-neutral rename of an internal helper (`describe` -> `describeOrder`). Follow-up with the next edit of `packages/test/src/internal/contract.ts`. |
| IN-03 | info | deferred | Info, cosmetic: the refusal still fails the case with the right reason; only its message carries an empty listed pair. Follow-up: move the first `listed` read below the collation guard. |

Earlier iterations: the first review's WR-01 (minted-id arrangements could not detect a missing ORDER BY), WR-02 (leading key indistinguishable from id order) and WR-03 (unbounded `pages` walks) were fixed in 1ce0bbae, d5f5928e and 4363453c; the second review's WR-01 (pages bound above vitest's 5 s timeout) and WR-02 (guard skipped collation keys) were fixed in 23c9f66c and 49bb9c5a. Mutation proofs are in 13-REVIEW-FIX.md (iteration 2) and its git history. Accepted limit: with minted uuidV7 ids, a within-tie id inversion is impossible on ascending listings, so an adapter that dropped only the id tie-break there would still pass (a missing ORDER BY or an id-only order is caught).

Dispositions: `open` (recorded, not yet triaged), `fixed`, `skipped`, `deferred`.

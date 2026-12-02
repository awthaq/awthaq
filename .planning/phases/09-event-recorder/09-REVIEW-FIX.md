---
phase: 09-event-recorder
fixed_at: 2026-12-02T00:00:00Z
review_path: .planning/phases/09-event-recorder/09-REVIEW.md
iteration: 2
findings_in_scope: 0
fixed: 0
skipped: 0
status: all_fixed
---

# Phase 9: Code Review Fix Report

**Fixed at:** 2026-12-02
**Source review:** .planning/phases/09-event-recorder/09-REVIEW.md
**Iteration:** 2

**Summary:**
- Findings in scope: 0
- Fixed: 0
- Skipped: 0

The iteration 2 review has no Critical or Warning finding (`critical: 0`, `warning: 0`, `info: 9`). Under `fix_scope: critical_warning`, nothing was applied and no commit was made. No worktree was created.

## Fixed Issues

None this iteration. See the iteration 1 history below.

## Out of scope (remain in REVIEW.md)

IN-01 to IN-09 are Info findings and were not attempted. IN-09 is a wrong figure in the iteration 1 report: the EXEMPT map has 15 entries, so "9 entries became 17" should read "9 entries became 15". The history section below keeps the original wording of the iteration 1 rows except for that figure, which is corrected to 15.

## History: iteration 1 (fixed in `bdeb5ce1`)

Iteration 1 report: `09-REVIEW-FIX.iter2.md`. Both findings were fixed in one commit, because both rewrite the same rule and the same EXEMPT list.

### WR-01: The guard misses capture shapes that bypass `.stream` / `.subscribe`

**Files modified:** `packages/test/test/TestEvents.guard.test.ts`
**Commit:** bdeb5ce1
**Status:** fixed: requires human verification (detection logic). The iteration 2 review confirmed it resolved.
**Applied fix:** the line regex became a small token scan. A capture is now:
- a `.` or `?.` member access named `stream`, `subscribe`, `on`, `onBatch` or `fromPubSub`;
- a bracket access with one of those names as a literal key;
- a bare `fromPubSub`;
- a destructuring declaration that takes one of the names as a key.

A line that starts with a comment marker but carries code is now seen. The scan covers the three test trees plus `packages/test/src`, and the extensions `.ts .tsx .mts .cts .js .jsx .mjs .cjs`.

### WR-02: The exact-count rule is per line, per file, and counts strings

**Files modified:** `packages/test/test/TestEvents.guard.test.ts`
**Commit:** bdeb5ce1
**Status:** fixed: requires human verification. The iteration 2 review confirmed it resolved, apart from the stated swap hole (a swap inside an EXEMPT file that leaves its count unchanged).
**Applied fix:** the count is per capture, not per line. Comments, string literals and template text are ignored, and code inside `${}` still counts. The unit cases pin each shape and each look-alike. 9 EXEMPT entries became 15.

---

_Fixed: 2026-12-02_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 2_

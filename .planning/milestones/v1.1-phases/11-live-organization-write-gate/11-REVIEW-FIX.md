---
phase: 11
fixed_at: 2026-12-02T22:00:00+01:00
review_path: .planning/phases/11-live-organization-write-gate/11-REVIEW.md
iteration: 2
findings_in_scope: 1
fixed: 1
skipped: 0
status: all_fixed
---

# Phase 11: Code Review Fix Report

**Fixed at:** 2026-12-02
**Source review:** .planning/phases/11-live-organization-write-gate/11-REVIEW.md
**Iteration:** 2

**Summary:**
- Findings in scope: 1
- Fixed: 1
- Skipped: 0

## Fixed Issues

### WR-01: Unconditional "a nested unit keeps its lock until the outermost transaction ends" wording in four documents

**Files modified:** `spec/decisions/041-domain-store-ports.md`, `packages/sql/src/SqlStore.ts`, `docs/plugin-authoring.md`, `spec/behaviors/05-persistence-stratum.md`
**Commit:** e066873d
**Applied fix:** Each now says the lock is held to the outermost end only when the nested unit succeeds; a nested unit that fails rolls back its savepoint and releases the lock it took there, so a caller that catches that failure and keeps writing must take the gate again (consistent with `atomicallyShared` from f0c326fd). ADR-EA-041 revision 1.8 to 1.9 and BEH-05 revision 1.14 to 1.15 (effective date 2026-12-02), each with a Change History row. No code behaviour changed. `spec/traceability.md` carries no such wording, so it was not touched.

## Verification

Ran in the main checkout (`use_worktrees` not used; edits on `gsd/phase-11`).
- `npx oxfmt packages/sql/src/SqlStore.ts`: ok (it leaves one comment line slightly over the wrap width).
- `npx tsc -b tsconfig.json`: no errors.
- `pnpm spec:verify:strict`: PASS 32, FAIL 0, SKIP 0.
- `pnpm exec vitest run packages/sql`: ran; only the tail of the output was captured, so the pass count is not recorded here.

Out of scope and untouched: IN-01 (info).

---

_Fixed: 2026-12-02_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 2_

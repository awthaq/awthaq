---
phase: 14-credentials-one-call-resolution-droppable
reviewed: 2026-12-03T00:00:00Z
depth: standard
files_reviewed: 22
files_reviewed_list:
  - .changeset/credentials-one-call-resolution.md
  - .changeset/get-session-users-outage.md
  - packages/server/README.md
  - packages/server/src/Credentials.ts
  - packages/server/src/internal/PrincipalResolver.ts
  - packages/server/src/internal/Resolution.ts
  - packages/server/src/internal/Scopes.ts
  - packages/server/src/internal/SessionCookie.ts
  - packages/server/src/SessionDelivery.ts
  - packages/server/test/Authentication.test.ts
  - packages/server/test/Credentials.test.ts
  - packages/server/test/Credentials.types.test.ts
  - packages/server/test/CredentialsSurface.test.ts
  - packages/server/test/support/CredentialTable.ts
  - packages/web/README.md
  - packages/web/src/Session.ts
  - packages/web/test/Session.test.ts
  - spec/behaviors/07-sessions.md
  - spec/behaviors/09-authentication-middleware.md
  - spec/behaviors/24-nextjs-ssr.md
  - spec/decisions/042-credential-resolution-module.md
  - spec/traceability.md
findings:
  critical: 0
  warning: 0
  info: 1
  total: 1
  necessity: 1
status: issues_found
---

# Phase 14: Code Review Report

**Reviewed:** 2026-12-03
**Depth:** standard
**Files Reviewed:** 22
**Status:** issues_found

## Summary

This is iteration 2. Since the previous review (`ca1c8fbc`) exactly one commit touched the scope, `88439dcc`. It adds 80 lines to `packages/server/test/Credentials.test.ts` and changes no `src`, spec, README or changeset file. `git diff ca1c8fbc HEAD -- packages spec .changeset` confirms that. All seven `src` files were re-read in full, so the earlier no-defect conclusions on the production logic stand.

**WR-01 is resolved by case W1.** I traced W1 against `Resolution.ts` (lines 101-123, 232-238, 285-295):

- **Setup:** the resolver waits on `readStarted`, which `findById` signals before it hangs on `Effect.never`. The resolver then fails with `StoreUnavailable`, so `Effect.all` interrupts the fiber that owns the shared read mid-flight.
- **Interrupt path:** `Deferred.into` completes the Deferred with the interrupt exit, and `onInterrupt` drops the slot.
- **Delivery:** `tapError` in `viaSession` runs `settle`, so the rotation reaches `deliver` once, on the cookie carrier. W1 asserts `delivered.length === 1` and `carrier === "cookie"`.
- **Recorded outage:** `stepWith` records the outage. The second `resolve` fails at the first `stepWith` with the recorded `StoreUnavailable`, and `Effect.catchTag("Unauthenticated")` does not catch it.
- **Counters:** the resolver ran once (`counter.resolves === 1`) and the read ran once (`counter.reads === 1`).
- **Hang guard:** both calls are raced against a real `setTimeout` timer. The timer is real because `TestClock` never advances here. A hang would therefore show as `"deadlock"` instead of a stuck suite.
- **Mutation runs:** the fix report's first two mutations, dropping `settle` in the principal-stage `tapError` and not recording the outage, are caught by the `delivered.length` and `counter.resolves` assertions respectively. I did not re-run them, to keep the tree read-only. The traced logic agrees with the reported results. The third mutation, never completing the Deferred, is honestly reported as unobservable. The only waiter is the resolver's sibling, which the same failure interrupts. The outage record then blocks every later `userMemo` access. The pinned contract is the observable one: fail fast, one delivery, one read, one resolve.
- **Test run:** `vitest run packages/server/test/Credentials.test.ts packages/server/test/CredentialsSurface.test.ts packages/web` passes (8 files, 174 tests).
- **Test hygiene:** the new case's imports (`Deferred`, `Duration`, `Layer`, `TestClock`, `Redacted`) are all present. `layerWithUsers` accepts `{ resolver, sessionConfig }`. The case uses `Effect.suspend` for mutable counters, as the neighbouring cases do. Its describe-local `rotatingConfig` shadows nothing, because the other one is scoped to a different describe at line 791.

Nothing new in the rest of scope. The production logic, the specs, the ADR, the READMEs and the changesets are unchanged since the last review and were re-checked for consistency (settle-then-deliver, `R = Sessions | PrincipalResolver`, `Resolved.rotation` as the web channel). I found nothing to add.

IN-01 still holds and is the only remaining finding.

## Info

### IN-01: `Credentials.collecting`'s `rotations` and the `Ref` behind it are vestigial in production

**File:** `packages/server/src/internal/Scopes.ts:105-113`
**Issue:** **Category:** necessity. `collecting` builds a `Ref`, appends every delivered rotation to it in `deliver`, and returns `rotations: Ref.get(seen)`. The only production consumer, `@awthaq/web`'s `getSession`, destructures just `{ scope }` (`packages/web/src/Session.ts:103`) and reads the rotation from `Resolved.rotation`. A repo-wide search finds `.rotations` read at exactly one place, `packages/server/test/Credentials.test.ts:504`. Nothing shipped reads it, and the doc comment at `:101-104` ("the collected list stays for callers that read it") names no such caller. `collecting` is a pinned public name (`CredentialsSurface.test.ts:209`), so removal needs a `Pin change:` commit. That is why it stays deferred, as in iteration 1.
**Fix:** Either keep it and name the intended external consumer in the doc comment. Or, in a follow-up under a `Pin change:` commit, drop the `Ref` and `rotations` and make `deliver` `() => Effect.void`, since `Resolved.rotation` is the only channel.

---

_Reviewed: 2026-12-03_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_

---
phase: 09-event-recorder
reviewed: 2026-12-02T00:00:00Z
depth: standard
files_reviewed: 34
files_reviewed_list:
  - packages/test/src/TestEvents.ts
  - packages/test/src/internal/recording.ts
  - packages/test/src/TestMailbox.ts
  - packages/test/src/index.ts
  - packages/test/test/TestEvents.test.ts
  - packages/test/test/TestEvents.guard.test.ts
  - features/features/_guard/world-table.steps.test.ts
  - features/step-definitions/AdminWorld.ts
  - features/step-definitions/DomainWorld.ts
  - features/step-definitions/EventsSteps.ts
  - features/step-definitions/OrganizationWorld.ts
  - features/step-definitions/PasswordWorld.ts
  - features/step-definitions/UserFieldsSteps.ts
  - features/step-definitions/VerificationSteps.ts
  - features/step-definitions/WebhooksSteps.ts
  - features/step-definitions/shared/EventCapture.types.ts
  - packages/admin/test/Admin.test.ts
  - packages/admin/test/AdminAccounts.test.ts
  - packages/admin/test/AdminGate.test.ts
  - packages/admin/test/AdminUsers.test.ts
  - packages/admin/test/support/events.ts
  - packages/core/test/AccountErasure.test.ts
  - packages/core/test/AuditLog.test.ts
  - packages/core/test/MailDispatch.test.ts
  - packages/core/test/RateLimitBudget.test.ts
  - packages/core/test/Sessions.test.ts
  - packages/core/test/Verification.test.ts
  - packages/passkey/test/PasskeyCeremony.test.ts
  - packages/password/test/Password.test.ts
  - packages/password/test/PasswordChangeEmail.test.ts
  - packages/password/test/PasswordMail.test.ts
  - packages/saml/test/Saml.test.ts
  - packages/two-factor/test/TwoFactor.test.ts
  - packages/webhooks/test/WebhooksAdmin.test.ts
findings:
  critical: 0
  warning: 0
  info: 3
  total: 3
  necessity: 0
status: issues_found
---

# Phase 9: Code Review Report

**Reviewed:** 2026-12-02
**Depth:** standard (iteration 4 re-review of the fixes in `639a3de9`, `efbcb995`, `a637087c`, `0792dce4`, `4ab650ab`)
**Files Reviewed:** 34 (phase scope)
**Status:** issues_found

**Re-reviewed this pass (7 files, `git diff 7ddea492 HEAD`):** `features/step-definitions/UserFieldsSteps.ts`, `packages/test/src/TestEvents.ts`, `packages/test/src/TestMailbox.ts`, `packages/test/test/TestEvents.guard.test.ts`, `packages/test/test/TestEvents.test.ts`, `packages/test/test/TestMailbox.test.ts`, `spec/behaviors/25-testing-harness.md` (BEH-EA-354 rev 1.19).

## Summary

`npx vitest run packages/test/test/TestEvents.guard.test.ts packages/test/test/TestEvents.test.ts packages/test/test/TestMailbox.test.ts` passes (33 tests); `TestEvents.test.ts` plus `TestMailbox.test.ts` ran 15 more times with the same result (25/25 each run). `oxfmt --check` and `oxlint` are clean on the touched files. `git ls-files | grep -E '/(lib|dist|coverage|node_modules)/' | grep -E '\.(test|steps)\.|step-definitions|/test/'` returns nothing, so no tracked test source sits in a directory the walk now skips. There are no Critical or Warning findings. All five fixes hold; three Info items remain.

### Verdict per fix

1. **WR-01 `exportEvents` (holds).** `waitFor` then `refute(dataExported, { beyond: 1 })` fails when a second export is recorded already or within the 50 ms window, because `refute` checks the current snapshot first and then each new one for `count > 1`. The return value is unchanged (`probes.events` filtered), and the only caller (`UserFieldsSteps.ts:473`) is not affected. The `refute(dataExported)` at line 146 is the unrelated "none" step.
2. **IN-01 drain after a `keep` throw (holds).**
   - The drain is one fiber, so the `Deferred.isDone(broken)` check and the `keep` call cannot interleave. After the throw it consumes without recording, so `droppedCount` stays 0.
   - Mutation check: I put the old drain back (end on throw), and the new "no dead subscription filling" test failed; I restored the file, and `git status` shows it clean. The test therefore does discriminate.
   - The close finalizer is registered after the fork, so it runs before the drain fiber is interrupted. `intact` runs first and dies with the constant keep message, so the close is deterministic. A probe with one publish and an immediate scope close, and no read, still failed the close; I deleted the probe afterwards.
   - Failure texts carry only the owner, the constant keep message, tags or "a predicate", and counts. The thrown value is dropped (`Effect.catch(() => ...)`), and the tests assert `LEAK` is absent.
   - When the keep defect wins at close, a drop count from before the throw is not reported. This is stated in the spec and in the `record` doc, and the close still fails, so it is a documented trade-off and not a defect.
3. **IN-02 BEH-EA-354 rev 1.19 (holds).**
   - Every statement has a test. A throw failing the next read, wait, refute and close is covered by the three `withThrowingKeep` tests, which also check the close exit. "Close reports that defect alone" and "still drained" are covered by the new `droppedCount 0` test, which asserts `notInclude(text, "dropped")`. "Next read" without `yieldNow` is covered by the read-and-refute test, which is stable over 16 runs. `nth` rejection is covered by the new `TestMailbox` test and the existing `TestEvents` test.
   - The Revision and the Change History are both at 1.19. The events paragraph delegates `nth` to the mailbox rules ("`waitFor` and `refute` MUST follow the mailbox rules above"), so removing the sentence there loses nothing.
4. **IN-03 walk (holds).** `lib`, `dist`, `coverage` and `node_modules` are the only skipped names. Every `.gitignore` entry for them is a bare `name/` pattern with no slash prefix, negation or glob, so "at any depth" is correct. The repo has no nested `.gitignore`. The walk test uses `mkdtemp` and removes the directory in `finally`, so it is hermetic. It covers `build/`, `x/out/` and dot-directories and files being scanned, and `lib`, `x/dist`, `node_modules` and `coverage` being skipped. The walk does not read `.gitignore` at run time; the test only asserts that the hard-coded list is a subset of it (IN-02 below).
5. **IN-04 string and computed-key destructuring (holds).**
   - The `str` key branch counts `{ "stream": s }` and `{ ["on"]: h }`, including nested patterns. A default value's keys stay hidden because the default skip runs after the key check, and the tests pin the count at 1 for `{ a = { 'stream': 1 }, 'subscribe': sub }`.
   - The negative cases (`{ a: 'stream' }`, object literals) count 0.
   - The Limits paragraph is accurate except for one clause (IN-01 below).

## Info

### IN-01: Limits paragraph overstates the "handed-in bus" limit

**File:** `packages/test/test/TestEvents.guard.test.ts:17-19`
**Issue:** The paragraph says a consumer that "calls `typed.on(...)` or takes a bus it was handed" counts 0. That is true for `on` and `onBatch`, which count only in a file that names `AuthEvents`. It is false for `stream`, `subscribe`, `fromPubSub` and their bracket and destructuring forms, which count in any file; the sample `req.on('data', f); req.stream; req.subscribe;` counts 2. A consumer that takes a handed bus and calls `bus.stream` is caught. Anyone relying on the paragraph would think that bypass works.
**Fix:** Say "`on(...)` or `onBatch(...)` on a bus it was handed (`stream` and `subscribe` count in any file)".

### IN-02: The walk's skip list is hand-mirrored from `.gitignore`, and only one direction is checked

**File:** `packages/test/test/TestEvents.guard.test.ts:243, 407`
**Issue:** The test asserts that each name in `IGNORED_DIRECTORIES` appears in `.gitignore`. It does not catch the reverse: a new ignored build directory such as `out/` or `.turbo/` would be scanned, which brings back the "fails on one machine only" case the skip list exists to prevent. The comment's "git cannot track source there" is also not strictly true, because a force-added file under an ignored name stays tracked and would be hidden. Today `git ls-files` shows none. Nothing enforces that.
**Fix:** Either derive the list from the bare `name/` lines of `.gitignore` at run time, or add to the test `git ls-files -- '*/lib/*' ...` with an assertion that it is empty. Otherwise soften the comment to "git ignores these".

### IN-03: Traceability rows do not name the new BEH-EA-354 cases

**File:** `spec/traceability.md:285-287`
**Issue:** The `TestMailbox.test.ts` row does not mention the `nth` rejection. The `TestEvents.test.ts` row mentions neither the throwing-`keep` cases, the `nth` rejection nor the no-drop-after-throw case. The behavior file says "the tests behind each behavior are mapped in traceability §5", so the map lags rev 1.19.
**Fix:** Add "`nth` that is not a positive integer rejected without waiting" to the mailbox row. Add "a throwing `keep` fails the next read, wait, refute and close with a payload-free defect, and the drain keeps consuming" to the events row. Bump the traceability revision with a Change History line.

---

_Reviewed: 2026-12-02_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_

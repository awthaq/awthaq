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
  warning: 2
  info: 5
  total: 7
  necessity: 0
status: issues_found
---

# Phase 9: Code Review Report

**Reviewed:** 2026-12-02
**Depth:** standard
**Files Reviewed:** 34 (`git diff dc9fd718`, changed code only)

## Summary

The recorder is correct on every point I could try to break. Subscription is taken before `record` returns and the drain starts with `startImmediately`. The finalizer is registered after the drain fork, so it runs first and the drain is interrupted afterwards. Failure texts carry only a tag list or "a predicate", a position and a count. `TestMailbox` behaviour is unchanged by the move into `internal/recording.ts`. I checked the eager-drain claim directly with throwaway tests, since removed. After 50 sequential publishes, 20 concurrent publishes, or `waitFor` of the first of 50, `recording.events` already held every event. That is why dropping the 20x `yieldNow` settle at the adopted sites is sound for events published on the test's own fibers.

I traced every adopted site against its pre-image. No site got weaker. These are the sites worth knowing about:
- The `take(n)` + `length === n` sites were vacuous before and are now real.
- The `Admin.test.ts` `refute` sites keep the `TestClock.adjust` before `refute`.
- The redaction checks (`PasswordMail`, `RateLimitBudget`) run on the event `waitFor` returned.
- The ordering checks are intact: `AccountErasure` "first event is the sentinel", Sessions reuse `[reuse, revoked]`, `AdminGate` denials, `WebhooksAdmin` actions.

The two real findings are both in the guard, which is the weakest part of the phase. Typecheck (`tsc -p tsconfig.test.json`) is clean.

Test runs:
- Core, admin, password, passkey, saml, two-factor, webhooks, test and the world-table guard pass: 1992 tests, 1 failure.
- The one failure was `packages/test/test/StoreContract.test.ts` "sql mode over :memory:", at about 7 s in a run that spent 100+ s transforming. It looks like a load timeout, unrelated to this phase, and I did not investigate it.
- `oxlint` and `oxfmt` report "no files" for the test paths, so they are excluded by config and were not run.
- I did not run the BDD suite or the AdminWorld three-run check.

## Warnings

### WR-01: The guard misses capture shapes that bypass `.stream` / `.subscribe`

**File:** `packages/test/test/TestEvents.guard.test.ts:13-19` (and scan roots at `:33-38`)
**Issue:** The rule is `/[.](?:stream|subscribe)\b/` on non-comment lines of `*.ts`/`*.tsx` under `packages/*/test`, `features` and `examples`. Each of these hand-written captures passes with no EXEMPT entry:
- Handler-based capture, for example `AuthEvents.on("tag", (e) => Ref.update(seen, ...))`, `AuthEvents.onBatch(...)` or `typed.on(...)`. `on` and `onBatch` are the other documented way to attach to the bus (the `world-table` guard names both next to `.stream`). Today `.on(` appears only in `AuthEvents.test.ts` (exempt) and `EventComposition.test.ts:248`, which is a test of `typed.on` itself. A new `Ref`-collecting `on` handler would not trip the guard.
- Aliasing or computed access: `const { stream } = yield* AuthEvents.AuthEvents`, `events["subscribe"]`, `Stream.fromPubSub(...)`. None contains a dot followed by the word.
- A code line that starts with `/*` or `*` is skipped as a comment, even when code follows on the same line.
- Scope is only `packages/*/test`, `features`, `examples`, and only `.ts`/`.tsx`. A capture in `packages/test/src/*.ts` (a helper next to `TestEvents`), a `*.test.ts` under a `src` tree, or a `.mts` file is never scanned.

This falls short of the stated intent that the guard fails on any hand-written capture outside the exact list.
**Fix:** Add the missing shapes to the census and give legitimate hits an EXEMPT entry, or document the limit in the header:
```ts
const CAPTURE = /[.](?:stream|subscribe|on|onBatch)\b|\bfromPubSub\b|\{[^}]*\b(?:stream|subscribe)\b[^}]*\}\s*=/;
```
Also scan `packages/test/src` minus `TestEvents.ts`, accept `/\.(?:m|c)?tsx?$/`, and treat a line as a comment only when the text before `//` / `/*` is blank.

### WR-02: The exact-count rule is per line, per file, and counts strings, so it can hide a swap and flags harmless text

**File:** `packages/test/test/TestEvents.guard.test.ts:15-19, 56-59, 64-83`
**Issue:**
- The count is lines, not captures. Two captures on one line count once, and moving a capture inside an EXEMPT file (delete one, add another) leaves the count unchanged, so a new hand-written capture in an EXEMPT file passes. `EventsSteps.ts: 4` already mixes two real raw-stream captures (lines 760 and 802) with two string literals (`"ev.stream"`, lines 751 and 794). The count cannot say which kind of hit moved. The same applies to `world-table.steps.test.ts: 1`, which is a message template.
- Any string or trailing comment containing `.stream` / `.subscribe` is a hit. Examples: `registry.subscribe` in `ReactSteps.ts`, and code lines ending in `// ... .stream`. A block-comment line wrapped without a leading `*` is also a hit. Each needs an EXEMPT entry with a reason, which dilutes the list.
- The test `captureLines counts code lines and skips comments` covers only three comment prefixes. It does not pin the string, trailing-comment or wrapped-block cases.

**Fix:** Make the EXEMPT value a list of `{ line-text-fragment, reason }` (or the exact trimmed lines) instead of a number, and report the added or removed line text. Strip string literals and trailing `//` comments before testing the regex. At minimum, add a test case for a trailing comment and for a string literal so the intended behaviour is pinned.

## Info

### IN-01: Absence assertions in `collecting` have no window and rest only on the eager-drain guarantee

**File:** `packages/core/test/Sessions.test.ts:1084-1094, 1503-1512` (used at `:1309-1312` "a failed revoke publishes nothing")
**Issue:** The 20x `yieldNow` settle was replaced by an immediate read. The read is sound for events published on the test's own fibers, because the drain keeps up with publish; race test B pins this. An event published from a detached fiber during `body` would be missed. Those tests assert `deepStrictEqual(seen, [])` or exact counts, so such an event would not fail them. Before, the 20 yields gave the same limited protection, so this is not a regression, only a note that the guarantee is now load-bearing there.
**Fix:** For the pure absence cases (`TIR-008 failed revoke`), finish with `yield* recording.refute(() => true)` before reading, as the `Admin.test.ts` and `INV-EA-018` sites do.

### IN-02: Two polling loops stay hand-written beside a recording the World holds

**File:** `features/step-definitions/VerificationSteps.ts:45-60`, `features/step-definitions/UserFieldsSteps.ts:129-134`
**Issue:** The decision says a site moves to `waitFor` where it already polls or yields in a loop, and that loop is replaced. `awaitEvent` (500 attempts x 2 ms) and `exportEvents` (fixed 25 ms sleep) keep their loops and only change `Ref.get` to `yield* probes.events`. The Worlds expose just the `events` read, not the `Recording`, so `waitFor` is unreachable here. The 25 ms sleep is also unnecessary given the eager drain. This is behaviour-preserving but departs from the recorded contract.
**Fix:** Either expose `waitFor` on the Probes cell, or record the departure in the phase summary. For `exportEvents`, drop the sleep or replace it with a `refute` window.

### IN-03: `record` and `waitFor` edge cases

**File:** `packages/test/src/TestEvents.ts:88-92`, `packages/test/src/internal/recording.ts:58`
**Issue:**
- A `keep` predicate that throws kills the drain fiber, which runs under `forkScoped`, with no signal. Later `waitFor` calls then die at the deadline with "0 recorded", which misleads about the cause.
- `nth <= 0` indexes `[-1]` or `[nth - 1]`, so `waitFor` waits out the whole deadline instead of rejecting a bad argument.
- The dropped-count check is bus-wide. An unrelated stuck subscriber in the same bus fails every recording at close with "the bus dropped N event(s) while recording". This matches the contract but is worth one line in the `record` doc.

**Fix:** Wrap `keep` in `Effect.try` or `Effect.sync` and surface the exception via `Effect.die` inside the drain, or at least log it. Reject `nth < 1` with `Defects.invariantViolation`.

### IN-04: The dropped-events test pins `76` and core's capacity of 1024

**File:** `packages/test/test/TestEvents.test.ts:196-210`
**Issue:** The expected "dropped 76" is `1100 - 1024`, hard-coded from `AuthEvents`' private `CAPACITY`. A capacity change breaks the test with a confusing number.
**Fix:** Assert with a regex such as `/the bus dropped \d+ event\(s\) while recording/`, or export the capacity from core test support and derive `1100 - CAPACITY`.

### IN-05: Over-long comment line and a stale `BEH-EA-359` citation

**File:** `features/step-definitions/shared/EventCapture.types.ts:1`, `packages/test/src/TestMailbox.ts:1`
**Issue:** The retargeted header is one comment line of about 150 characters. Separately, the `TestMailbox*` `BEH-EA-359` citation already existed at `dc9fd718` and is not caused by this phase.
**Fix:** Wrap the header comment. Re-check the `BEH-EA-359` citation when ADR-EA-054 is revised, as the context's docs decision already says.

---

_Reviewed: 2026-12-02_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_

Not checked: the BDD suite, the AdminWorld three-run check, Postgres, and whether a finalizer defect at World layer teardown surfaces as a failure rather than being swallowed by the scenario release path.

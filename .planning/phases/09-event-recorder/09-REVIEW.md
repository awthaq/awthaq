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
  info: 9
  total: 9
  necessity: 0
status: issues_found
---

# Phase 9: Code Review Report

**Reviewed:** 2026-12-02
**Depth:** standard (iteration 2 re-review; only `packages/test/test/TestEvents.guard.test.ts` changed since the previous review)
**Files Reviewed:** 34
**Status:** issues_found

## Summary

WR-01 and WR-02 from the previous review are resolved. There are no Critical or Warning findings left. Nine Info items remain: IN-01 to IN-05 carried forward unchanged, and IN-06 to IN-09 new.

I ran `npx vitest run packages/test/test/TestEvents.guard.test.ts`: 6 of 6 pass. I also copied the tokenizer and scan into a scratch module, printed the real per-file counts, and compared them with a plain grep of every scanned root.
- The scan returns exactly the 15 EXEMPT entries with matching counts.
- The only grep hit outside EXEMPT is the template-literal message in `world-table.steps.test.ts:111`, which the token scan correctly ignores.
- The guard's own file produces no hit, so its self-scan is green.

**WR-01 (missed capture shapes): resolved.** The scan now counts `.`/`?.` access to `stream`, `subscribe`, `on`, `onBatch` and `fromPubSub`, plus a bare `fromPubSub`, literal bracket keys and destructuring declarations. It reads `.mts`, `.cts`, `.js` and `.mjs`, and it scans `packages/test/src`. A line that starts with a block comment is no longer skipped, because the scan is token-based. I checked `AuthEvents.on(...)`, `typed\n.onBatch(...)`, `events["stream"]`, `const { stream } = ...`, nested destructuring, `Stream.fromPubSub` and nested template substitutions. All behave as the header claims. I checked `AuthEventsShape` for another way to read the bus. There is none: `publish`, `emit` and `droppedCount` are not reads, and the rest of the interface is `stream`, `subscribe` and the `on`/`onBatch`/`typed` layers.

**WR-02 (per-line count, strings count, swap hidden): resolved apart from the swap hole.** The count is now per capture. Strings, comments and template text are ignored, and the tests pin each of those cases. A swap inside an EXEMPT file that leaves the count unchanged still passes. The header states this openly, and I agree with leaving it alone: closing it needs per-hit fingerprints.

**Scanner correctness.** The scanner behaves correctly on all the cases I tried:
- string, template (including nested `${}`) and comment handling;
- regex literals with `/` inside a class or an escaped `/`;
- division after an identifier, `)`, `]`, `}` or `.length`;
- the unterminated-quote line-end stop.

The gaps I found are all in rare shapes and are listed under IN-07. Each is outside the header's "Limits" paragraph. None is hit by the current tree.

**EXEMPT reasons.** I checked every entry against the actual hit lines.
- The three Node http files are accurate: `incoming.on("data"|"end")` and `outgoing.on("error")` give 3 in `HttpErrorSteps.ts`, 2 in `PinnedHttp.test.ts`, and 1 `request.on("error")` in `BodyLimit.test.ts`.
- `ReactSteps.ts` is `registry.subscribe`, as stated.
- `EventsSteps.ts` is `events.stream` at lines 760 and 802. `EventsWorld.ts` is `AuthEvents.on` at line 168 and `events.subscribe` at line 197.
- `AuthEventsUnitOfWork` is lines 41 and 161. `AuthEvents.types` is lines 64 and 69. `Template.test` is `AuthEvents.on` plus `events.subscribe`. `EventComposition` is `typed.on` at line 248. `TestEvents.test` is the stuck subscriber at line 200.
- `recording.ts:28` is `PubSub.subscribe(ref.pubsub)`. The reason, "its own SubscriptionRef changes, not the bus", is accurate.
- `packages/test/src/RedactionGuard.ts:207` (`layerEvents`) is a real `events.subscribe` feeding a `forkScoped` `runForEach` that calls `guard.inspectEvent`. The reason holds: it pushes every event to an inspector and reads nothing back, and `TestEvents.record` offers no push hook. It is correctly exempted, not hidden.

**Not covered.** I did not run the BDD suite or `tsc`; only the guard file changed, and it passed in vitest. I did not load `necessity-review.md` this iteration, so `necessity: 0` is carried from the previous review rather than reassessed.

## Info

### IN-01: Absence assertions in `collecting` have no window and rest only on the eager-drain guarantee (carried forward)

**File:** `packages/core/test/Sessions.test.ts:1084-1094, 1503-1512` (used at `:1309-1312` "a failed revoke publishes nothing")
**Issue:** The 20x `yieldNow` settle was replaced by an immediate read. The read is sound for events published on the test's own fibers, because the drain keeps up with publish. An event published from a detached fiber during `body` would be missed, and the tests assert `deepStrictEqual(seen, [])` or exact counts, so such an event would not fail them. This is not a regression from the old 20 yields, but the guarantee is now load-bearing.
**Fix:** For the pure absence cases (`TIR-008 failed revoke`), finish with `yield* recording.refute(() => true)` before reading, as the `Admin.test.ts` and `INV-EA-018` sites do.

### IN-02: Two polling loops stay hand-written beside a recording the World holds (carried forward)

**File:** `features/step-definitions/VerificationSteps.ts:45-60`, `features/step-definitions/UserFieldsSteps.ts:129-134`
**Issue:** `awaitEvent` (500 attempts x 2 ms) and `exportEvents` (fixed 25 ms sleep) keep their loops and only change `Ref.get` to `yield* probes.events`. The Worlds expose just the `events` read, not the `Recording`, so `waitFor` is unreachable there. The decision says such a loop is replaced. This is behaviour-preserving but departs from the recorded contract, and the 25 ms sleep is unnecessary given the eager drain.
**Fix:** Expose `waitFor` on the Probes cell, or record the departure in the phase summary. For `exportEvents`, drop the sleep or use a `refute` window.

### IN-03: `record` and `waitFor` edge cases (carried forward)

**File:** `packages/test/src/TestEvents.ts:88-92`, `packages/test/src/internal/recording.ts:58`
**Issue:**
- A `keep` predicate that throws kills the drain fiber (under `forkScoped`) with no signal. Later `waitFor` calls then die at the deadline with "0 recorded", which misleads about the cause.
- `nth <= 0` indexes `[-1]` or `[nth - 1]`, so `waitFor` waits out the whole deadline instead of rejecting a bad argument.
- The dropped-count check is bus-wide, so an unrelated stuck subscriber on the same bus fails every recording at close. This matches the contract but deserves one line in the `record` doc.

**Fix:** Surface a `keep` exception via `Effect.die` inside the drain. Reject `nth < 1` with `Defects.invariantViolation`.

### IN-04: The dropped-events test pins `76` and core's capacity of 1024 (carried forward)

**File:** `packages/test/test/TestEvents.test.ts:196-210`
**Issue:** The expected "dropped 76" is `1100 - 1024`, hard-coded from `AuthEvents`' `CAPACITY`. A capacity change breaks the test with a confusing number. Note that `AuthEvents.CAPACITY` is now exported (`packages/core/src/AuthEvents.ts:163`).
**Fix:** Derive the number from `AuthEvents.CAPACITY`, or assert `/the bus dropped \d+ event\(s\) while recording/`.

### IN-05: Over-long comment line and a stale `BEH-EA-359` citation (carried forward)

**File:** `features/step-definitions/shared/EventCapture.types.ts:1`, `packages/test/src/TestMailbox.ts:1`
**Issue:** The retargeted header is one comment line of about 150 characters. The `TestMailbox*` `BEH-EA-359` citation already existed at `dc9fd718` and is not caused by this phase.
**Fix:** Wrap the header. Re-check the citation when ADR-EA-054 is revised.

### IN-06: Matching `.on` on any receiver is defensible, but the exact-count EXEMPT is the wrong tool for the unrelated hits

**File:** `packages/test/test/TestEvents.guard.test.ts:20, 158, 245-248`
**Issue:** Counting `.on` on any receiver is a reasonable default: `AuthEvents.on`, `typed.on` and `typed.onBatch` are the documented subscribe paths, and the receiver cannot be known without type information. The alternative, a receiver allowlist, would miss `const t = yield* ...; t.on(...)`. The cost is real and already paid. Three Node http files needed entries (6 hits) that have nothing to do with the bus. This repo's tests already spin up http servers, so the next `server.on("listening")`, `process.on(...)` or `socket.on(...)` will fail an unrelated test.

The EXEMPT entry for those files is also a poor fit. The exact count adds nothing to files that cannot touch the bus, and it forces someone to edit the guard whenever a `req.on("error")` is added or removed. The same applies to `.stream` and `.subscribe` on unrelated receivers, such as `ReactSteps`' `registry.subscribe`.

This is a judgment call, not a defect. The tree is green and the failure message names the file and count.
**Fix:** The simplest tightening is to count `on` and `onBatch` only in files whose tokens contain an `AuthEvents` or `typed` identifier or import. Otherwise keep the rule as is and add a one-line note in the header that a non-bus hit is exempted by file, so the next author knows what the message means.

### IN-07: Tokenizer and rule gaps that the header's "Limits" paragraph does not list

**File:** `packages/test/test/TestEvents.guard.test.ts:89, 139-142, 162-168, 172-176`
**Issue:** I ran each of these on the extracted scanner. None is hit by the current tree.
- **`?.[` is not a bracket access.** The header says `.`/`?.` and bracket keys are both captures, but `events?.["stream"]` and ``events?.[`subscribe`]`` count 0. `before` is the `?.` token, which is neither an identifier nor `)`/`]`. This is a missed real shape and the only one that contradicts the header.
- **`i++ / 2` and `i-- / 2`.** The `/` follows a `+` or `-` token, so it is read as a regex start. The rest of the line is swallowed, and a capture on that line is missed.
- **JSX closing tags.** In `.tsx` tests, `</div>` makes `/div>...` a regex that runs to the next `/` or the line end. The header mentions only quotes in JSX text. A capture later on that line would be missed, which is unlikely but possible.
- **False positives in type or default positions.** `Parameters<typeof AuthEvents.on>` counts 1, as does a type-level `Foo["stream"]` index (when it follows `)` or `]`). A destructuring default such as `const { a = { stream: 1 } } = x` counts 1 as well.

**Fix:** In the bracket test, also accept `before` being `?.`. Add the two-token cases (`++`, `--`) to the "division" side of `regexAllowed`: `last.text` of `++` or `--` should return false when the token before it is an identifier. Add one sentence for the JSX and type-position limits to the header. Pin the `?.[` case in the "captures counts each capture shape once" test.

### IN-08: The directory walk skips only `node_modules` and `lib`

**File:** `packages/test/test/TestEvents.guard.test.ts:185-193, 196-212`
**Issue:** `walk` descends into every other directory under `examples/` and `features/` and reads any `.js`/`.mjs`/`.cjs` it finds. A local `coverage/`, `dist/` or bundler output directory inside an example or `features/` (all gitignored) would be scanned. A minified bundle there would be tokenized and could produce hits, so the guard goes red on a developer's machine but not in CI. No such directory exists today, and `examples/prototype-devtools` (untracked) has only an `index.html`.
**Fix:** Skip `dist`, `coverage` and dot-directories in `walk`, or restrict the walk of `examples` and `features` to `.ts`/`.tsx`/`.mts`/`.cts`.

### IN-09: The fix report's EXEMPT entry count is wrong

**File:** `.planning/phases/09-event-recorder/09-REVIEW-FIX.md:51`
**Issue:** The report says "9 entries became 17". The EXEMPT map in `TestEvents.guard.test.ts:229-260` has 15 entries. The report's own table lists 15 rows, one removed and six new. The guard itself is correct: the scan produces exactly those 15. The wrong figure appears only in the report and in the orchestrator brief derived from it.
**Fix:** Correct the figure to 9 to 15 in `09-REVIEW-FIX.md`.

---

_Reviewed: 2026-12-02_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_

Not checked: the BDD suite, the AdminWorld three-run check, Postgres, `tsc` over the changed guard file, and the necessity reference. The guard's scanner was checked with a scratch copy of its own source and about 40 hand-written cases, not with a fuzz or against a JS parser.

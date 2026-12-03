---
phase: 09-event-recorder
fixed_at: 2026-12-02T00:00:00Z
review_path: .planning/phases/09-event-recorder/09-REVIEW.md
iteration: 5
findings_in_scope: 3
fixed: 2
skipped: 1
status: partial
---

# Phase 9: Code Review Fix Report

**Fixed at:** 2026-12-02
**Source review:** .planning/phases/09-event-recorder/09-REVIEW.md
**Iteration:** 4 (the fourth pass over this phase's review; this one fixes the iteration 3 re-review: WR-01 and IN-01 to IN-04)

**Summary:**
- Findings in scope: 5 (WR-01, IN-01 to IN-04, `fix_scope: all`)
- Fixed: 5
- Skipped: 0

`workflow.use_worktrees` is `false`, so every edit, commit and check ran in the main checkout (no worktree, no recovery sentinel). All verification below ran there. No `src` change outside `packages/test/src`.

## Pass 5: final re-review IN-01 to IN-03 (orchestrator)

The final re-review of `639a3de9..4ab650ab` found 0 critical, 0 warning, 3 info; the three-iteration cap was reached, so the orchestrator settled them inline.

| Finding | Disposition | Detail |
|---|---|---|
| IN-01: the Limits paragraph says a handed bus counts 0 for every shape | fixed (`bb33494f`) | The paragraph now says only `.on`/`.onBatch` on a handed bus count 0; `stream`, `subscribe` and `fromPubSub` count in every file. Guard 8/8 green. |
| IN-02: `IGNORED_DIRECTORIES` is hand-mirrored from `.gitignore` in one direction | skipped | The enforced direction is the one that can hide source (every skipped name must be gitignored). The other direction fails loud: a newly ignored build directory is scanned, so a stray capture there turns the guard red rather than hiding anything. No force-added file sits under a skipped name (`git ls-files` check, empty). |
| IN-03: `spec/traceability.md` §5 rows do not name the review cases | fixed (`bb33494f`) | TestMailbox, TestEvents and guard rows name the `nth` rejection, the throwing `keep`, the drain after a throw and the scan rules; Revision 1.98 with Change History; `spec:verify:strict` PASS 32. |

## Pass 4: WR-01 and IN-01 to IN-04

### WR-01: The "published exactly once" export assertion lost its settle window

**Files modified:** `features/step-definitions/UserFieldsSteps.ts`
**Commit:** 639a3de9
**Applied fix:** `exportEvents` now does `recording.waitFor(dataExported)` and then `recording.refute(dataExported, { beyond: 1 })` (the recorder's 50 ms window) before it reads the events, so a second export event, published but not yet drained, dies instead of being missed. The step's `assert.equal(events.length, 1)` is unchanged.
**Proof (mutation on a saved copy):** after the `waitFor` the step published a second `auth.user.dataExported` itself. The feature file `06-users-accounts.steps.test.ts` failed (`1 failed | 36 passed`) with `Defects/InvariantViolation: more than 1 event matching a predicate was recorded (8 in all)`. Restored with `cp` from the saved copy, `git diff` shows only the fix, and the feature passes again (37 passed).

### IN-01: After a `keep` throw, the dead subscription keeps filling

**Files modified:** `packages/test/src/TestEvents.ts`, `packages/test/test/TestEvents.test.ts`
**Commit:** efbcb995
**Status:** fixed: requires human verification (error-handling logic in the drain).
**Applied fix:** the drain now keeps consuming after a `keep` throw. Each event first checks `Deferred.isDone(broken)`; once broken it records nothing and does not call `keep` again, but it still reads the subscription, so the unread queue never becomes the slowest subscriber and the dropping bus never drops for others. The throw is caught per event (the thrown value is dropped, so no failure text carries a payload). The close still checks `intact` first, so it reports the keep defect alone, never a dropped count; the `record` doc comment and BEH-EA-354 now say so.
**Test added (1):** `a keep that threw leaves no dead subscription filling: the bus drops nothing` publishes `CAPACITY + OVERFLOW` events after the throw, asserts `bus.droppedCount` is 0, and that the close failure names the keep predicate, carries no `dropped` text and no payload. With the previous `TestEvents.ts` restored it fails with `expected 75 to equal +0`; with the fix it passes (three runs in a row).

### IN-02: BEH-EA-354 revision 1.18 is accurate but incomplete

**Files modified:** `spec/behaviors/25-testing-harness.md`, `packages/test/src/TestMailbox.ts`, `packages/test/test/TestMailbox.test.ts`
**Commit:** a637087c
**Applied fix:**
- The keep-throw clause now reads "next read, wait, refute and close", plus the close-reports-that-defect-alone and still-drained statements from IN-01. "Next read" is now proven: the plain-read test in `TestEvents.test.ts` no longer yields (`Effect.yieldNow` removed, made in the IN-01 commit) and still passes.
- The `nth` rule moved to the shared mailbox paragraph ("`waitFor` MUST reject an `nth` that is not a positive integer, without waiting"), where `TestEvents` inherits it ("`waitFor` and `refute` MUST follow the mailbox rules above"). The `TestMailbox` doc says the same.
- Revision 1.18 to 1.19 and the Change History entry bumped together. No new behaviour id. `pnpm spec:verify:strict`: PASS 32, FAIL 0, SKIP 0.
**Test added (1):** `TestMailbox.test.ts`: `waitFor rejects an nth that is not a positive integer without waiting` (0, -1, 1.5, NaN; the text carries no "arrived in time").

### IN-03: The guard's build-output skip applied to any directory with those names

**Files modified:** `packages/test/test/TestEvents.guard.test.ts`
**Commit:** 0792dce4
**Applied fix:** the rule is now exactly what git ignores. `.gitignore` lists `node_modules/`, `lib/`, `dist/` and `coverage/` (matched at any depth, so git cannot track source in them). `walk` skips only a directory with one of those four names. `build`, `out`, dot-directories and hidden files are scanned again (none exists under a scanned root today; a `.turbo` or `.vite` cache sits outside them). The header states the rule.
**Test added (1):** `walk skips only the directories .gitignore names, at any depth`: asserts the four names are in `.gitignore`, then walks a temp tree and expects `build/`, `x/out/`, `.hidden/` and `.e.ts` found and `lib/`, `x/dist/`, `node_modules/`, `coverage/` skipped.
**Proof (one mutation):** `packages/server/test/build/ZzProbe.test.ts` containing `const s = events.stream;`. New rule: `-t "no test outside"` FAIL `ZzProbe.test.ts: 1 capture(s), not in EXEMPT`. The old rule (the `HEAD~` file restored from `git show`) PASS, which is the hole. The probe directory was deleted after (`test ! -e` clean).

### IN-04: The Limits paragraph understated how `on` and `onBatch` can escape

**Files modified:** `packages/test/test/TestEvents.guard.test.ts`
**Commit:** 4ab650ab
**Status:** fixed: requires human verification (detection logic).
**Applied fix:**
- The token scan now counts a string key (`{ "stream": s }`) and a computed literal key (`{ ["on"]: h }`) in a destructuring pattern, plain or nested, with a default value still hiding its keys. The bracket-access branch does not double count it.
- The Limits paragraph says exactly what escapes: a helper (in any file) that builds the handler API without a capture shape, as in `export const typed = AuthEvents.typed(registry)`, whose consumer never names `AuthEvents` (that file counts 0); an aliased import still names `AuthEvents`, so `AE.on(...)` counts.
- Test cases (rows in existing tests, so no new test): the two string-key shapes and the default, the aliased import, and the typed helper at 0 in "captures counts each capture shape once"; quiet look-alikes (`{ a: 'stream' }`, `{ 'stream': 1 }` as an object literal) and `{ 'on': h, ['onBatch']: b } = server` in the emitters test.
**Proof:** probe `packages/server/test/ZzProbe.test.ts` with `const { "stream": s } = events;` FAIL `1 capture(s), not in EXEMPT`; deleted after.

## Verification

All run in the main checkout, after the last commit.

- `pnpm run build`: exit 0.
- `pnpm test`: `Test Files 431 passed | 9 skipped`, `Tests 6781 passed | 2 expected fail | 29 skipped` (was 6778 passed). The +3 are all new tests: one in `TestEvents.test.ts` (IN-01), one in `TestMailbox.test.ts` (IN-02), one in `TestEvents.guard.test.ts` (IN-03 walk). IN-04 added rows to existing tests. No test removed.
- `pnpm test:bdd`: `Test Files 40 passed`, `Tests 1581 passed | 44 skipped` (unchanged).
- `pnpm spec:verify:strict`: PASS 32, FAIL 0, SKIP 0.
- `pnpm knip`: `Unused files (165)`, every row under untracked `.reports/`, `.claude/` or `.codex/` (the baseline); no other row.
- `git diff dc9fd718 -- features/step-definitions/AdminSteps.ts features/features/09-admin-and-impersonation/27-admin-impersonation.feature`: empty.
- Hooks ran on every commit. No `.planning`, `.claude`, `.scratch`, `.reports` file or `*.iter*.md` was staged.

## Commits

| Finding | Commit |
|---|---|
| WR-01 | 639a3de9 |
| IN-01 | efbcb995 |
| IN-02 | a637087c |
| IN-03 | 0792dce4 |
| IN-04 | 4ab650ab |

## History: iteration 3 (fixed in `2b78c709`, `08e0d6eb`, `9adf2d3c`, `52552423`, `7ddea492`)

IN-03 and IN-04 share one commit because both edit `packages/test/test/TestEvents.test.ts`; IN-06, IN-07 and IN-08 share one because all three rewrite the same scanner and EXEMPT list.

#### IN-01: Absence assertion in `collecting` had no window

**Files modified:** `packages/core/test/Sessions.test.ts`
**Commit:** 2b78c709
**Applied fix:** "TIR-008: a failed revoke (unknown id) publishes nothing" was the only Sessions `collecting` caller asserting an absence (the grace suite's callers assert counts and filters). It now records with the same `auth.session.` filter and ends in `recording.refute(() => true)` (the default 50 ms window) instead of `deepStrictEqual(seen, [])`. The other callers are unchanged, so every count is identical.

#### IN-02: Two hand-written loops beside a recording the World holds

**Files modified:** `features/step-definitions/DomainWorld.ts`, `features/step-definitions/VerificationSteps.ts`, `features/step-definitions/UserFieldsSteps.ts`
**Commit:** 9adf2d3c
**Applied fix:** the DomainWorld `Probes` cell now holds the `TestEvents.Recording` (or `undefined` until the app's layer builds) and exposes `recording` (the Recording, a defect if the app was never built) beside `events` (still `[]` before the build, so existing readers are unchanged).
- `VerificationSteps.awaitEvent`: the 500 x 2 ms loop became one `recording.waitFor(predicate)`.
- `UserFieldsSteps.exportEvents`: the fixed 25 ms sleep became `waitFor(dataExported)` before the read. The absence step ("no document is produced and no export is recorded") used the same sleeping read to assert `[]`, so it now uses a new `noExportEvents` that is `recording.refute(dataExported)`.

`AdminWorld.ts`, `AdminSteps.ts` and `27-admin-impersonation.feature` are untouched; `git diff --exit-code dc9fd718 -- AdminSteps.ts 27-admin-impersonation.feature` is clean. The AdminWorld feature (`27-admin-impersonation.steps.test.ts`) passed three runs in a row (37 passed each).
**Behaviour notes:** a missed event now fails after the recorder's 4 s default deadline with the recorder's text ("no event matching a predicate (#1) arrived in time; N recorded") instead of the old 1 s loop's `no "<tag>" event was published`. No scenario asserts that text.

#### IN-03: `record` and `waitFor` edge cases

**Files modified:** `packages/test/src/TestEvents.ts`, `packages/test/src/internal/recording.ts`, `packages/test/test/TestEvents.test.ts`, `spec/behaviors/25-testing-harness.md`
**Commit:** 52552423
**Status:** fixed: requires human verification (error-handling logic in the drain).
**Applied fix:**
- A `keep` that throws no longer kills the drain fiber silently. `keep` runs inside `Effect.try`; its throw (the thrown value is dropped, it may hold event data) completes a `Deferred`. After that, `events`, `waitFor`, `refute` and the scope's close die with `InvariantViolation("TestEvents", "the keep predicate threw while recording; the recording stopped")`. A `waitFor`/`refute` already pending when `keep` throws ends at once with the defect (`raceFirst` against the Deferred) instead of waiting out the deadline.
- `waitFor` (in the shared `internal/recording.ts`, so `TestMailbox` too) rejects an `nth` that is not a positive integer with `waitFor needs nth to be a positive integer, got <nth>`, without waiting.
- The `record` doc now says the dropped count is bus-global (an unrelated stalled subscriber on the same bus fails every open recording), and describes both behaviours above. The `Recording.waitFor` doc says `nth` is a positive integer.
- BEH-EA-354 states recorder behaviour that changed, so its REQUIREMENT gained the keep-throw and `nth` clauses and the bus-global note. Revision 1.17 to 1.18 and the Change History entry were bumped together; no new behaviour id. `pnpm spec:verify:strict`: PASS 32, FAIL 0, SKIP 0.

**Tests added (4, all in `TestEvents.test.ts`; each fails 5 s / on text with the old source, checked by restoring the old `src`):**
1. a throwing `keep` is a defect naming the recorder at the next wait, never a deadline;
2. a throwing `keep` while a wait is pending ends that wait with the defect;
3. a throwing `keep` fails a plain read and a refute;
4. `waitFor` rejects `nth` of 0, -1, 1.5 and NaN without waiting.

Tests 1 to 3 run through `withThrowingKeep`, which also asserts that the scope's close fails with the same text. All failure texts are checked to carry neither the thrown error nor the published payload.

#### IN-04: The dropped-events test pinned `76` and the capacity

**Files modified:** `packages/test/test/TestEvents.test.ts`
**Commit:** 52552423
**Applied fix:** `AuthEvents.CAPACITY` is reachable from the public `@awthaq/core` export (no production change). The test publishes `AuthEvents.CAPACITY + OVERFLOW` events (`OVERFLOW = 76`) and expects `the bus dropped ${OVERFLOW} event(s)`, so a capacity change no longer breaks it.

#### IN-05: Over-long comment line and wrong `BEH-EA-359` citations

**Files modified:** `features/step-definitions/shared/EventCapture.types.ts`, `packages/test/src/TestMailbox.ts`, `packages/test/test/TestAuthApp.test.ts`, `packages/test/test/TestMailbox.test.ts`
**Commit:** 08e0d6eb
**Applied fix:** the header is wrapped to three comment lines. The TestMailbox behaviour is BEH-EA-354 (`spec/behaviors/25-testing-harness.md`: "`TestAuth`'s base records mail and SMS in a mailbox a test awaits"; its Implementation line lists `TestMailbox.ts`, `TestMailbox.test.ts` and `TestAuthApp.test.ts`), so the four `BEH-EA-359` citations (one each in `TestMailbox.ts` and `TestAuthApp.test.ts`, two in `TestMailbox.test.ts`) now say BEH-EA-354. `grep BEH-EA-359` finds nothing left.

#### IN-06: `.on` on any receiver

**Files modified:** `packages/test/test/TestEvents.guard.test.ts`
**Commit:** 7ddea492
**Status:** fixed: requires human verification (detection logic).
**Applied fix:** `on` and `onBatch` count only in a file whose tokens name `AuthEvents` (the typed bus is reached through it); `stream`, `subscribe` and `fromPubSub` still count everywhere. The three Node http EXEMPT entries no longer hit and were dropped (`HttpErrorSteps.ts` 3, `PinnedHttp.test.ts` 2, `BodyLimit.test.ts` 1). EXEMPT went from 15 entries to 12; the scan reproduces all 12 counts unchanged, and every reason is kept. The header states the rule and its limit (a bus handed in from a file that never names `AuthEvents`).

#### IN-07: Tokenizer and rule gaps

**Files modified:** `packages/test/test/TestEvents.guard.test.ts`
**Commit:** 7ddea492
**Status:** fixed: requires human verification (detection logic).
**Applied fix:**
- `?.[` bracket access is now an access (`events?.["stream"]`, ``events?.[`subscribe`]``).
- `++` and `--` are single tokens and a `/` after them divides (`i++ / 2; events.stream;` now counts the capture).
- A `/` right after `<` is a JSX closing tag, not a regex (`<div>x</div>; events.stream;`).
- A `typeof` access chain (`Parameters<typeof AuthEvents.on>`) is a type query and does not count.
- A destructuring default is skipped up to the `,` or `}` that ends it, so `{ a = { stream: 1 } }` no longer counts, and a name after the default still does.
- Documented, not chased: a type-level index (`Bus["stream"]`) reads like the value form and counts; JSX text is still lexed as code (a quote there ends at the line end); a `/` after `)`, `]` or `}` is read as a division. The header's Limits paragraph was rewritten to list exactly these plus the earlier limits.

**Test added (1):** `captures leaves on and onBatch of a file that never names AuthEvents alone`. The new shapes were added as rows to the existing "captures counts each capture shape once" test and the look-alikes to "captures ignores ..." (which now also runs each quiet source behind an `AuthEvents` line), so those two tests grew cases, not test count.

#### IN-08: The walk scanned build output

**Files modified:** `packages/test/test/TestEvents.guard.test.ts`
**Commit:** 7ddea492
**Applied fix:** `walk` skips `node_modules`, `lib`, `dist`, `build`, `out`, `coverage` and every dot-directory (`.turbo`, `.vite`, `.cache`, ...). I did not use `git ls-files` because a new, not yet committed test file must still be checked. The header states the rule.

#### IN-09: The report's EXEMPT count

**Files modified:** this report only
**Applied fix:** the history section below says "9 entries became 15" (the iteration 2 pass already carried the correction forward). After IN-06 the map has 12 entries.

### Iteration 3 guard proof (mutation runs)

Each mutation was applied to a saved copy (`cp` back for the guard file) or to a probe file deleted right after. Command: `npx vitest run packages/test/test/TestEvents.guard.test.ts -t "no test outside"`; nothing was staged during any run (`staged: []` before, `final staged: []` after; `git diff --exit-code` on the guard clean after each restore; `test ! -e` on every probe). Raw output: `/private/tmp/claude-502/-Users-mohammadalmechkor-Projects-Perso-awthaq/b70c75c0-4eaa-475e-b4e5-0128d7f5c9a2/scratchpad/prove.out`.

| Mutation | Result |
|---|---|
| baseline | `Tests 1 passed` |
| planted probe `const s = events.stream;` in `packages/server/test/ZzProbe.test.ts` | FAIL `ZzProbe.test.ts: 1 capture(s), not in EXEMPT` |
| raised count (AuthEvents.test 18 to 19) | FAIL `AuthEvents.test.ts: 18 capture(s), EXEMPT says 19` |
| removed entry (RedactionGuard) | FAIL `RedactionGuard.ts: 1 capture(s), not in EXEMPT` |
| stale entry (`PinnedHttp.test.ts` 2) | FAIL `PinnedHttp.test.ts: 0 capture(s), EXEMPT says 2` |
| new shape `events?.["stream"]` | FAIL `ZzProbe.test.ts: 1 capture(s), not in EXEMPT` |
| new shape `i++ / 2; events.stream;` | FAIL, 1 capture |
| new shape JSX `<div>x</div>; events.stream;` in a `.tsx` | FAIL, 1 capture |
| new shape `t.on(...)` in a file naming `AuthEvents` | FAIL, 1 capture |
| `server.on(...)` / `process.on(...)` in a file without `AuthEvents` | PASS (stays green) |
| `typeof AuthEvents.on` plus a destructuring default | PASS (stays green) |
| `events.stream` in `features/dist/ZzProbe.js` | PASS (build output ignored) |
| `events.stream` in `examples/.turbo/ZzProbe.js` | PASS (dot-directory ignored) |

After the run `git status` shows no probe, no `features/dist`, no `examples/.turbo`.

### Iteration 3 verification

All run in the main checkout, after the last commit.

- `npx tsc -b tsconfig.json`: 0 `error TS`; `npx tsc -p tsconfig.test.json`: 0 `error TS`.
- `pnpm test`: `Tests 6778 passed | 2 expected fail | 29 skipped` (was 6773 passed). The +5 are all new tests: 4 in `packages/test/test/TestEvents.test.ts` (three throwing-`keep` behaviours, one `nth` rejection) and 1 in `packages/test/test/TestEvents.guard.test.ts` (`on`/`onBatch` outside an `AuthEvents` file). No test was removed; IN-01 rewrote one in place.
- `pnpm test:bdd`: `Test Files 40 passed`, `Tests 1581 passed | 44 skipped`.
- AdminWorld feature (`27-admin-impersonation.steps.test.ts`): 37 passed, three runs in a row.
- `pnpm spec:verify:strict`: PASS 32, FAIL 0, SKIP 0.
- `pnpm knip`: "Unused files (165)", every row under untracked `.reports/`, `.claude/` or `.codex/` (the baseline); no other row.
- `oxfmt --check` and `oxlint` on `packages/test`: clean (commit hooks also passed).

### Iteration 3 commits

| Finding | Commit |
|---|---|
| IN-01 | 2b78c709 |
| IN-05 | 08e0d6eb |
| IN-02 | 9adf2d3c |
| IN-03, IN-04 | 52552423 |
| IN-06, IN-07, IN-08 | 7ddea492 |
| IN-09 | none (report text) |

## History: iteration 1 (fixed in `bdeb5ce1`)

Iteration 1 report: `09-REVIEW-FIX.iter2.md`. Both findings were fixed in one commit, because both rewrite the same rule and the same EXEMPT list. Pass 2 (the re-review) had no Critical or Warning finding, so nothing was applied there.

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
**Applied fix:** the count is per capture, not per line. Comments, string literals and template text are ignored, and code inside `${}` still counts. The unit cases pin each shape and each look-alike. 9 EXEMPT entries became 15 (the first report said 17; corrected under IN-09 of the iteration 2 review).

---

_Fixed: 2026-12-02_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 4_

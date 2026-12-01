# Phase 9: Event recorder - Context

**Gathered:** 2026-12-01
**Status:** Ready for planning

<domain>
## Phase Boundary

Test authors capture `AuthEvents` through one recorder in `@awthaq/test`, exported beside `TestMailbox`, so the subscribe-timing guarantee lives once. The recorder subscribes before it returns, takes a typed filter, offers awaited `waitFor` and `refute` reads on real-clock deadlines and fails when events were dropped. Every site marked "adopt" in the BASE-05 table (`.planning/phases/08-baseline-and-go-no-go-measurements/08-CAPTURE-SITES.md`, 42 of 59) moves onto it; the 17 exempt sites stay hand-written; a guard fails on a new hand-written capture outside the exempt list; ADR-EA-054 names the recorder.

Test-only phase: no production `src` change outside `packages/test/src`, no Postgres confirmation required beyond the AdminWorld three-run check. Requirements: EVT-01, EVT-02, EVT-03, EVT-04.

</domain>

<decisions>
## Implementation Decisions

### Recorder contract
- Shape and name: `TestEvents.record(keep?)` is a scoped Effect (needs `AuthEvents.AuthEvents` and `Scope`) that registers its subscription before it returns and yields a `Recording` with `events` (the snapshot recorded so far, in publish order), `waitFor(match, { nth, timeout })` and `refute(match, { beyond, window })`, mirroring `TestMailbox.Outbox`; a World wraps it in a layer passed through `taps` or `services`; exported from `@awthaq/test` as `TestEvents` beside `TestMailbox` — **Reversibility:** costly — 42 adopting sites, the guard's exempt list and ADR-EA-054 name it; renaming or reshaping later touches every one
- Read semantics: continuous drain — `AuthEvents.subscribe` at call time (registration is correctness) plus a drain fork started immediately (`Effect.forkScoped({ startImmediately: true })`, wake-up timing is what un-polled reads observe) appending to a `SubscriptionRef`; the drain never suspends on anything but the subscription. Adoption swaps only how a capture is built: a site's reads stay as they are, and a site moves to `waitFor` only where it already polls or runs a yield loop (that loop is replaced). The AdminWorld steps that read without polling keep reading the snapshot — **Reversibility:** costly — this is the contract ADR-EA-054 records and the five AdminWorld scenarios depend on; v1.0 broke them once by changing read timing
- Zero dropped events: automatic — the recording reads `droppedCount` when it starts and, in its scope finalizer, dies (naming the count) if the bus dropped events while it recorded; no per-site call — **Reversibility:** costly — moving to an explicit call later means adding it at every adopting site

### Decided autonomously
- [Recorder] Q: "What form does the typed filter take?" → Selected: "A type-guard predicate over `PublishedAny` (for example `AuthEvents.is([...tags])`), default all events; it compares `_tag` strings, never object identity, because the recorder reads `@awthaq/core` from built `lib/` while core tests use `src` (Phase 8 caveat)" — one parameter
- [Recorder] Q: "What do failure texts say?" → Selected: "As `TestMailbox`: the match description (tags or 'a predicate'), the position and the count recorded, never a payload (pii-declared fields must not appear)" — message strings
- [Adoption] Q: "What happens to `features/step-definitions/shared/EventCapture.ts`?" → Selected: "Removed; the four Worlds (Admin, Password, Domain, Organization) build the recorder directly; `EventCapture.types.ts` keeps its 'complete composition stays closed, missing service still does not serve' pin, retargeted to the recorder layer" — test files only
- [Adoption] Q: "How does `core/test` reach the recorder?" → Selected: "By relative path `../../test/src/TestEvents.ts`, the precedent Phase 8's probe proved; `tsc -b` before any core test that uses it" — import paths
- [Adoption] Q: "In what order is the work done?" → Selected: "Recorder and its race tests first (red under a recorded mutation), then adoption area by area (features, core, admin, password, other packages, example), then the guard" — plan ordering
- [Guard] Q: "How does EVT-03's guard work?" → Selected: "A census test over `packages/*/test`, `features` and `examples` that finds `AuthEvents` `.stream`/`.subscribe` and `PubSub.subscribe` captures outside `packages/test/src/TestEvents.ts`; the exempt list lives in code as file to expected hit count with the BASE-05 reason, and an unlisted file or a higher count fails" — one test file
- [Guard] Q: "How is the subscribe-timing guarantee pinned?" → Selected: "Two race tests on the recorder: a publish right after `record` returns with the drain held up, and a snapshot read right after a publish; both recorded red under a mutation (a plain fork of `stream` without `startImmediately`), green on the real recorder" — test only
- [Docs] Q: "How is ADR-EA-054 revised?" → Selected: "Revision 1.1 with a Change History line together; decision 2 names `TestEvents` beside `TestMailbox` and the read contract; BEH-EA-354/359 checked and revised if they name the mailbox alone" — spec text

### Claude's Discretion
All other choices (plan split, file names, helper internals) under the standing rule: the cleanest end state, complexity accepted. Constraints already fixed:
- Exempt sites stay exactly as BASE-05 lists them (17: 13 `core/test` bus-oracle and bus-behaviour rows, 3 `features/` bus-behaviour rows, the plugin-template row); a row's status changes only with a recorded reason.
- Rows marked `ordering` keep publish order through the recorder.
- `TestAuth.layer` and `Auth.make` types are untouched; the missing-service compile error stays in each World.
- The AdminWorld scenarios pass unedited three consecutive runs (SQLite; Postgres too if the Postgres leg is run, with `scripts/test-pg.sh`).
- Never stage `.reports/`, `.claude/`, `.scratch/`, `.codex/`, `.agents/`.

</decisions>

<code_context>
## Existing Code Insights

### Reusable Assets
- `packages/test/src/TestMailbox.ts`: `Outbox` (`messages`, `waitFor`, `refute`), `SubscriptionRef` recording, `untilSnapshot` (subscribe, then read), `realTimer` (`setTimeout`, never `TestClock`), `Defects.invariantViolation` failures. The template for `TestEvents`.
- `packages/core/src/AuthEvents.ts`: `subscribe: Effect<Stream<PublishedAny>, never, Scope>` registers at call time; `stream` is lazy; `droppedCount: Effect<number>`; `PubSub.dropping(CAPACITY = 1024)`; `AuthEvents.is([...])` and `AuthEvents.payloadOf`.
- `features/step-definitions/shared/EventCapture.ts`: today's scaffold (`stream` + `startImmediately` into a `Ref`, optional type guard); its header records the five-AdminWorld failure.
- BASE-05 table: `.planning/phases/08-baseline-and-go-no-go-measurements/08-CAPTURE-SITES.md` (site ids, `file:line`, mechanism, asserts kind, adopt/exempt with reason) and its check script `08-capture-sites-check.sh`.

### Established Patterns
- Typical core site: `Effect.forkChild(events.stream.pipe(Stream.filter(...), Stream.runForEach(Ref.update...)), { startImmediately: true })`, then the action, then a `for (i < 20) yield* Effect.yieldNow` loop, then `Ref.get` (for example `packages/core/test/Sessions.test.ts` `collecting`).
- World site: `taps: captureEvents(events, AuthEvents.is(worldEvents))`, read by `publishedEvents()` (`Ref.get`) in `AdminSteps.ts` without polling.
- Census tests that scan source text with an exempt list exist from earlier phases; the guard follows them.

### Integration Points
- `packages/test/src/index.ts` (`export * as TestMailbox`), the new `TestEvents` export beside it.
- Worlds: `AdminWorld.ts`, `PasswordWorld.ts`, `DomainWorld.ts`, `OrganizationWorld.ts`; `EventCapture.types.ts`.
- `spec/decisions/054-test-observation-off-the-ports.md` (Revision 1.0), BEH-EA-354/359.

</code_context>

<specifics>
## Specific Ideas

- The recorder's two race tests are the oracle for EVT-03's mutation check; record the mutated run's output in the plan summary.
- Adoption keeps each test's assertions byte-identical where possible; only the capture construction and an existing yield/poll loop change.

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

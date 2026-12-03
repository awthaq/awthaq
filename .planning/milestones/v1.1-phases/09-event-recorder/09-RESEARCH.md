# Phase 9: Event recorder - Research

**Researched:** 2026-12-01
**Domain:** test-only tooling in `@awthaq/test` over Effect 4.1.2 (`PubSub`, `SubscriptionRef`, scoped fibers, finalizers), plus adoption of 42 hand-written `AuthEvents` captures, a source-text guard and a spec revision
**Confidence:** HIGH (every behavioural claim about the recorder, the race, the finalizer and the five AdminWorld scenarios was reproduced by a probe run this session; probes were deleted and the tree is clean)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### Recorder contract
- Shape and name: `TestEvents.record(keep?)` is a scoped Effect (needs `AuthEvents.AuthEvents` and `Scope`) that registers its subscription before it returns and yields a `Recording` with `events` (the snapshot recorded so far, in publish order), `waitFor(match, { nth, timeout })` and `refute(match, { beyond, window })`, mirroring `TestMailbox.Outbox`; a World wraps it in a layer passed through `taps` or `services`; exported from `@awthaq/test` as `TestEvents` beside `TestMailbox` — **Reversibility:** costly — 42 adopting sites, the guard's exempt list and ADR-EA-054 name it; renaming or reshaping later touches every one
- Read semantics: continuous drain — `AuthEvents.subscribe` at call time (registration is correctness) plus a drain fork started immediately (`Effect.forkScoped({ startImmediately: true })`, wake-up timing is what un-polled reads observe) appending to a `SubscriptionRef`; the drain never suspends on anything but the subscription. Adoption swaps only how a capture is built: a site's reads stay as they are, and a site moves to `waitFor` only where it already polls or runs a yield loop (that loop is replaced). The AdminWorld steps that read without polling keep reading the snapshot — **Reversibility:** costly — this is the contract ADR-EA-054 records and the five AdminWorld scenarios depend on; v1.0 broke them once by changing read timing
- Zero dropped events: automatic — the recording reads `droppedCount` when it starts and, in its scope finalizer, dies (naming the count) if the bus dropped events while it recorded; no per-site call — **Reversibility:** costly — moving to an explicit call later means adding it at every adopting site

#### Decided autonomously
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

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| EVT-01 | Test author can record `AuthEvents` through one recorder in `@awthaq/test` beside `TestMailbox`, subscribed before it returns, with a typed filter, awaited `waitFor` and `refute` reads on real-clock deadlines, and a zero dropped-event check | Recorder skeleton (Code Examples), the Effect 4.1.2 facts (Standard Stack), finalizer surfacing (Pitfall 2), the TestMailbox template (read this session) |
| EVT-02 | Every site marked "adopt" in the BASE-05 table uses the recorder; `EventCapture.ts` removed or re-exports it; exempt sites stay hand-written | Per-site map of all 42 rows (Architecture Patterns), adoption batches, the four-World cell design (Open Question 1) |
| EVT-03 | A guard fails when a new hand-written capture appears outside the exempt list, and the subscribe-timing guarantee is pinned by a test red under a recorded mutation | Guard design with exact exempt counts (Architecture Patterns), race tests A and B with measured red/green matrix (Code Examples) |
| EVT-04 | The AdminWorld scenarios that broke under a plain-fork recorder pass unedited three runs in a row; ADR-EA-054 is revised to name the recorder | The five scenarios named and reproduced, run command, ADR/spec revision points with the check-14 and BEH-id constraints (Spec section) |
</phase_requirements>

## Summary

The recorder is small and the template already exists: `TestMailbox.makeOutbox` (a `SubscriptionRef` of recorded items, `untilSnapshot`, `realTimer`, `Defects.invariantViolation`). `TestEvents.record(keep?)` is that outbox fed by `AuthEvents.subscribe` (registered at call time) plus a drain fork started with `startImmediately`, and a scope finalizer that compares `droppedCount` before and after. I built that prototype this session and measured it: the drain is effectively synchronous per publish when started this way (a snapshot read straight after `publish` already sees the event), which is exactly the property the AdminWorld steps rely on. Under the CONTEXT mutation (plain fork of `stream`) an event published right after `record` returns is lost for good; under the intermediate mutation (`subscribe` plus plain fork, the one that broke v1.0) the event arrives only after the next yield, so race test B (immediate snapshot read) is the one that catches it, and test A (registration) catches only the CONTEXT mutation. Record both mutants.

The adoption is 42 sites in three read shapes, not one: 20 "snapshot after a wait" sites (construction swap only), 20 "take(n) then `Fiber.join` / pulled stream" sites (these cannot keep their read: there is no fiber to join, so they move to `waitFor`, a non-mechanical change of one line each), and 2 refute sites (`pollUnsafe`). Several rows in the BASE-05 table describe their read inaccurately (EVT-admin-1 is a refute, not a join; EVT-password-2 joins once, not twice); the per-site map below is read from the source. The four Worlds are the hardest part: today each creates a `Ref` outside the layer graph and the scaffold appends to it, whereas a recorder is created inside the layer build, so each World needs a small cell handoff (design in Open Question 1).

Two surprises for the planner. First, a recorder finalizer defect is loud in a World but noisy: I injected one into the shared helper and all 37 AdminWorld scenarios failed and the leak guard reported `apps=37` (the app's `release()` rejects before `openAppCount--`). That is acceptable for a real dropped-event failure, but the plan must not assume it surfaces as one clean failure. Second, `BEH-EA-359` does not exist in `spec/behaviors/` (it is a dangling id in `TestMailbox.ts` and two test headers); the behaviour that names the mailbox is BEH-EA-354, and the spec checks (contiguous ids, Revision equals newest Change History row, cited paths exist) constrain how it can be revised.

**Primary recommendation:** Build `packages/test/src/TestEvents.ts` from the `TestMailbox` outbox (extract `realTimer`/`untilSnapshot` into one internal module both use), prove it with race tests A and B plus a dropped-events test, record both mutants red, then adopt in the order features, core, admin, password and the rest, with the guard and the spec revision last.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Recording `AuthEvents` for assertions | Test tooling (`@awthaq/test` src) | — | Dev-only package; ADR-EA-054 decision 2 puts test observation here. No production `src` changes. |
| Subscribe-timing guarantee | Test tooling (recorder) | — | Lives once in `TestEvents.record`; adopters never touch registration. |
| Dropped-event detection | Test tooling (recorder finalizer) | Core bus (`droppedCount`, unchanged) | The bus owns the counter; the recorder compares start versus end. |
| World wiring (taps/services layer, cell handoff) | BDD step definitions (`features/`) | Test tooling | `Auth.make`/`TestAuth.layer` types stay untouched; each World keeps its missing-service compile error. |
| Guard against new hand-written captures | Test tooling tests (`packages/test/test`) | — | Reads source text of `packages/*/test`, `features`, `examples`; no runtime coupling. |
| Spec of the recorder | `spec/` (ADR-EA-054, BEH-EA-354, traceability) | — | Docs only; checked by `pnpm spec:verify:strict`. |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `effect` | 4.1.2 (resolved by pnpm; `catalog: effect ^4.1.2`) | `PubSub`, `SubscriptionRef`, `Effect.forkScoped`, `Effect.addFinalizer`, `Stream` | Already the repo's runtime; the recorder uses nothing outside it. `[VERIFIED: packages/test/node_modules/effect/package.json "version": "4.1.2"]` |
| `@awthaq/core` (workspace) | built `lib/` at runtime | `AuthEvents.AuthEvents` tag, `subscribe`, `droppedCount`, `is`, `PublishedAny` | The only bus. `[VERIFIED: packages/core/src/AuthEvents.ts:102,109]` |
| `@awthaq/ports` (workspace) | built `lib/` | `Defects.invariantViolation` for failures | Same failure channel as `TestMailbox`. `[VERIFIED: packages/ports/src/Defects.ts:50]` |
| `@effect/vitest` / `vitest` | 4.1.2 / 5.0.2 | `it.effect`, `layer`, assertions | Existing test stack. `[VERIFIED: npx vitest --version]` |

### Supporting
No new package. No external package is installed by this phase.

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Continuous drain (locked) | Drain-on-read (`PubSub.takeAll`) | Rejected by CONTEXT; PITFALLS Pitfall 15 offered it, but un-polled reads would then need a wait at every site. |
| `SubscriptionRef.changes` for waiting | `PubSub.subscribe(ref.pubsub)` as `TestMailbox.untilSnapshot` does | Same mechanism; copy `untilSnapshot` (subscribe first, then read, so an append between the two shows in both). `[VERIFIED: packages/test/src/TestMailbox.ts:72-91]` |

**Installation:** none.

**Version verification:** `effect` 4.1.2 read from `packages/test/node_modules/effect/package.json`; `SubscriptionRef.make` is `PubSub.unbounded({ replay: 1 })` and exposes `readonly pubsub` `[VERIFIED: node_modules/.pnpm/effect@4.1.2/node_modules/effect/src/SubscriptionRef.ts:42,116-122]`.

## Package Legitimacy Audit

No external packages are installed by this phase; the audit gate does not apply. `Packages removed due to [SLOP] verdict:` none. `Packages flagged as suspicious [SUS]:` none.

## Architecture Patterns

### System Architecture Diagram

```
test body / World layer
        |  yield* TestEvents.record(keep?)           (needs AuthEvents + Scope)
        v
 +------------------------ record ------------------------+
 | before = bus.droppedCount                               |
 | ref    = SubscriptionRef.make([])                       |
 | stream = yield* bus.subscribe      <- registered NOW    |
 | fork drain (startImmediately):                          |
 |   stream |> filter(keep) |> forEach(append to ref)      |
 | addFinalizer: droppedCount > before ? die(count)        |
 | return Recording { events, waitFor, refute }            |
 +----------------------------------------------------------+
        ^                                   |
 publish|(AuthEvents.publish/emit)          | reads
        |                                   v
   AuthEvents bus (PubSub.dropping 1024) --> ref snapshots
                                              events    = SubscriptionRef.get
                                              waitFor   = untilSnapshot(ref) race realTimer(deadline)
                                              refute    = untilSnapshot(ref) race realTimer(window)
 scope close -> interrupt drain -> unsubscribe -> dropped check (die => test or release fails)
```

### Recommended Project Structure
```
packages/test/src/
├── TestEvents.ts            # new: record, Recording, Match   (index.ts: export * as TestEvents)
├── TestMailbox.ts           # now imports the shared wait helpers
└── internal/recording.ts    # new (discretion): realTimer, untilSnapshot, one waitFor/refute builder
packages/test/test/
├── TestEvents.test.ts       # recorder oracle + race tests A/B + dropped + failure texts
└── TestEvents.guard.test.ts # census guard (EVT-03)
```

### Per-site map: the 42 "adopt" rows

Legend. Reads today: **S** snapshot `Ref.get` (possibly after a wait), **J** `Stream.take(n)`/`runCollect` on a forked fiber then `Fiber.join` (or a pulled subscription), **R** `pollUnsafe` refute. Wait idiom: yield loop is `for (i<20) yield* Effect.yieldNow`; `adjust` is `TestClock.adjust(Duration.millis(10))`. "Mechanical" means only the capture construction changes and the read keeps its text (with `Ref.get(seen)` becoming `rec.events`, mapped where the old Ref held a projection). Line numbers are the subscription line from the table, reads from this session's source reading.

All 42 sites sit in `it.effect` bodies or helpers called from them, so `Scope` is ambient; none uses `it.layer`. Exceptions are called out.

#### Batch F: features (3 rows plus the four Worlds), files in `features/step-definitions`

| Id | Site | Read today | Filter / order | Recorder mapping | Mechanical? |
|----|------|-----------|----------------|------------------|-------------|
| EVT-features-1 | `shared/EventCapture.ts:40,43`, used by `AdminWorld.ts:105` (`taps`), `PasswordWorld.ts:172` (`services`), `DomainWorld.ts:217` (`services`), `OrganizationWorld.ts:119` | S, unpolled. Admin: `AdminWorld.ts:268` `Ref.get(events)`, steps `AdminSteps.ts:683,706,719,728,1123,1137`. Organization: `OrganizationSteps.ts:937,946,959` after `letForkedFibersRun`. Password: `PasswordWorld.ts:207,401`, `settle` at `:412` polls both snapshots through `awaitStable` (keep as is: it also waits on mail). Domain: `Ref.get(probes.events)` at `UserFieldsSteps.ts:133`, `VerificationSteps.ts:51,65,526`. | Admin keeps `AuthEvents.is(worldEvents)` (typed `WorldEvent`); the other three keep all events. Password step `PasswordSteps.ts:906` slices by length, so publish order matters. | World cell plus layer calling `record(keep)` (Open Question 1). Reads stay snapshots of `rec.events`. | NO: the `Ref` the World builds outside the layer graph no longer exists; `Probes.events` (`DomainWorld.ts:62,178`) and the `events` fields of the four `AppHandle`s change type. The recording appears only when the app's layer is first built (lazy in Admin/Domain), so the read must return `[]` before that, as today. |
| EVT-features-2 | `EventsSteps.ts:539` | J: `subscribe`, `filter(is(RolesAssignedEvent))`, `take(1)`, `runCollect`, `forkScoped({startImmediately})`; `Fiber.join(seen)` at `:548`; asserts `length 1`, `delivered[0].userId`. | one definition, one event | `rec = record(AuthEvents.is(RolesEvents.RolesAssignedEvent))`; `delivered = yield* rec.waitFor(() => true)`; adapt the two assertions to a single event. Surrounding `Effect.scoped` supplies Scope. | NO (join becomes waitFor) |
| EVT-features-6 | `WebhooksSteps.ts:1069` | S after `advance(10ms)`: `Ref.get(seen)` at `:1096` stored as `denialActions` | `is("auth.admin.actionDenied")`, maps `event.action` | `run(TestEvents.record(AuthEvents.is("auth.admin.actionDenied")).pipe(Scope.provide(world.scope)))` returns the recording; read `(yield* rec.events).map((e) => e.action)` | NO: forks into `world.scope` (`Effect.forkIn(world.scope, …)`), and `run` takes `R ⊆ AppServices`, so `Scope` must be provided explicitly and the recording returned out of `run`. |

#### Batch C1: core, small files

| Id | Site | Read today | Recorder mapping | Mechanical? |
|----|------|-----------|------------------|-------------|
| EVT-core-1 | `AccountErasure.test.ts:470` | J: `subscribe` before a failing erasure; sentinel `auth.token.replay` published; first thing pulled (`Stream.take(1)` `runCollect`, `:484`) must be the sentinel. | `rec = record()` (all events) at the same point; after the sentinel publish `first = yield* rec.waitFor(() => true)`; assert `first._tag === "auth.token.replay"`. Optionally also assert `rec.events` holds exactly the sentinel. | NO (rollback/sentinel check; "first event" is `waitFor` with default `nth: 1` over every event) |
| EVT-core-2 | `AuditLog.test.ts:887` | J: `subscribe` then `Stream.runHead(subscription)` (`:893`) after one publish | `rec = record()`; `delivered = yield* rec.waitFor("auth.user.created")`; assertion on `_tag` stays. | NO (pull becomes waitFor) |
| EVT-core-16 | `MailDispatch.test.ts:40,46` (helper `withDispatcher`) | S: helper passes `Ref.get(seen)` of `AuthEvents.payloadOf(event)` to the body; reads after `settle` (`:54`, 20 yields, shared with dispatcher timing, not event-only) at `:88,110,133` | `rec = record(AuthEvents.is("auth.mail.failed"))`; pass `Effect.map(rec.events, (all) => all.map(AuthEvents.payloadOf))`. Keep `settle` (it waits on retries and other fibers, not only the drain). Test at `:88` is a none-assertion (`[]`): may become `rec.refute("auth.mail.failed")`, optional. | Yes, except the `payloadOf` projection moves to the read |
| EVT-core-17 | `RateLimitBudget.test.ts:414,419` | J: `forkChild` take(1), `[event] = yield* Fiber.join(collected)` at `:428` | `rec = record(AuthEvents.is("auth.rateLimit.exceeded"))`; `event = yield* rec.waitFor(() => true)` | NO (join to waitFor) |
| EVT-core-18 | `RateLimitBudget.test.ts:494,499` | J as above, join at `:506` | same | NO |

#### Batch C2: core, Verification

| Id | Site | Read today | Recorder mapping | Mechanical? |
|----|------|-----------|------------------|-------------|
| EVT-core-26 | `Verification.test.ts:153,158` | J take(2), `Fiber.join(replayed)` `:171`, `length 2` | `waitFor("auth.token.replay", { nth: 2 })` then `rec.events` length 2 | NO |
| EVT-core-27 | `Verification.test.ts:244,249` | J take(1), join `:260`, `length 1` after two concurrent consumes | `waitFor(...)`; to keep the "exactly one" meaning add `rec.refute("auth.token.replay", { beyond: 1 })` (the old `take(1)` made `length 1` vacuous) | NO |
| EVT-core-28 | `Verification.test.ts:520,525` (helper `collectReplays(take)`, one caller `:664`, join `:678`) | J through a helper returning a fiber | helper returns the recording; caller does `waitFor` | NO (helper return type changes) |
| EVT-core-29 | `Verification.test.ts:690,695` | J take(1), join `:703`, asserts `identifier` of the one replay (a rollback publishes none before it) | `waitFor("auth.token.replay")` then identifier assertion; also assert `rec.events` length 1 to keep "none before" meaning | NO |

#### Batch C3: core, Sessions (largest file, two suites each run on memory and SQL)

| Id | Site | Read today | Recorder mapping | Mechanical? |
|----|------|-----------|------------------|-------------|
| EVT-core-19 | `Sessions.test.ts:927,937` | J take(2) with **two stacked `Stream.filter`s** (tag guard, then a `reason === "reuseDetected"` predicate), join `:963`, asserts tag order `["auth.session.reuse","auth.session.revoked"]` (ordering) | one composed `keep` (`(e) => is([...])(e) && (…reason…)`; a plain boolean predicate overload is needed, or a guard written inline); `waitFor(any, { nth: 2 })` then `(yield* rec.events).map(e => e._tag)` deepEqual | NO |
| EVT-core-20 | `Sessions.test.ts:1021,1030` | S after a yield loop (`:1042`); counts tags `auth.session.reuse` and family `revoked` | `keep` = the same two-tag/`scope === "family"` projection; replace the loop with `waitFor("auth.session.reuse")` and `waitFor(revoked)`; the two `length === 1` assertions stay on `rec.events`; optionally `refute(..., { beyond: 1 })` for exactness | NO (loop replaced) |
| EVT-core-21 | `Sessions.test.ts:1062,1066` | S after a yield loop (`:1075`); asserts the counter is `0` | none-assertion: replace the loop with `rec.refute("auth.session.superseded")` | NO (loop replaced by refute) |
| EVT-core-22 | `Sessions.test.ts:1114,1120` (helper `collecting`, eleven callers `:1132…1393`) | S after a yield loop (`:1123`); every `auth.session.*` payload, compared as whole lists in some callers (ordering) | helper becomes `Effect.scoped(gen)` so the recorder lives only for the body and the dropped check fires when `collecting` returns; `keep = (e) => e._tag.startsWith("auth.session.")`; return `rec.events` mapped through `payloadOf`. The yield loop has **no knowable N**; see Open Question 2. | NO (shared helper, unknown N) |
| EVT-core-23 | `Sessions.test.ts:1439,1445` | S after a yield loop (`:1466`), list compared with `deepStrictEqual` | `is("auth.session.revoked")`; replace the loop with `waitFor("auth.session.revoked")` (the test expects exactly one eviction event) | NO (loop replaced) |
| EVT-core-24 | `Sessions.test.ts:1553,1559` (second `collecting`, one caller `:1580`) | same as core-22 | same as core-22 (single caller: it asserts `rotated` with `viaGrace`, so a `waitFor("auth.session.rotated")` inside the helper is possible but still not general) | NO |
| EVT-core-25 | `Sessions.test.ts:1794,1800` | S after a yield loop (`:1804`), `published.length === 1` with kind `idle` | `is("auth.session.expired")`; replace the loop with `waitFor(...)` | NO (loop replaced) |

#### Batch A: admin (`packages/admin/test`)

| Id | Site | Read today | Recorder mapping | Mechanical? |
|----|------|-----------|------------------|-------------|
| EVT-admin-1 | `Admin.test.ts:110,115` | **R, not J** (the table row says "joins it"): `take(1)` fiber, `adjust(10ms)` at `:126`, `assert.isUndefined(seen.pollUnsafe())` `:127`, `Fiber.interrupt` | `rec = record(AuthEvents.is("auth.admin.impersonationDenied"))`; `yield* rec.refute("auth.admin.impersonationDenied")` (real 50 ms window); drop the `adjust` and the interrupt | NO |
| EVT-admin-2 | `Admin.test.ts:289,294` | R: same shape, `pollUnsafe` `:306`, filter `_tag.startsWith("auth.admin.impersonation")` | `record((e) => e._tag.startsWith("auth.admin.impersonation"))` + `refute(() => true)` | NO |
| EVT-admin-3 | `Admin.test.ts:322,336` (helper `collectStopped`, callers `:347`, `:386`) | S after `adjust(10ms)` (`:369`, `:402`), projection `{sessionId,endedBy,adminUserId,targetUserId}` compared as a list | `is(AdminEvents.AdminImpersonationStoppedEvent)`; helper returns `rec.events` mapped to the projection. Reads and `adjust` stay. | Mostly (projection moves to the read) |
| EVT-admin-4 | `AdminAccounts.test.ts:136,139` (helper `collectEvents`, five callers `:152…365`, reads after `adjust`) | S | `is(adminTestEvents)` (from `./support/events.ts`); helper returns `rec.events`; callers `Ref.get(seen)` becomes `seen` (the Effect) | Yes (helper return type: `Ref` to `Effect`) |
| EVT-admin-5 | `AdminGate.test.ts:314,322` (`scenario`) | S after `adjust` (`:366`), `Ref<string[]>` of `action` or `operation` | `is(["auth.admin.actionDenied","auth.admin.impersonationDenied"])`; read maps to `action`/`operation` | Yes (projection moves to read) |
| EVT-admin-6 | `AdminGate.test.ts:395,398` | S after `adjust` | `is(adminTestEvents)` | Yes |
| EVT-admin-7 | `AdminGate.test.ts:448,451` | S after `adjust` (`:466`), filtered by `_tag` in the read | same | Yes |
| EVT-admin-8 | `AdminGate.test.ts:486,489` | S after `adjust` (`:506`) | same | Yes |
| EVT-admin-9 | `AdminUsers.test.ts:61,64` (helper `collectEvents`, three callers `:99,136,254`, reads after `adjust` `:119,182,290`) | S | same as admin-4 | Yes |

Decision recommended for the `adjust(10ms)` lines: they are a TestClock turn-giving idiom, not a poll or a yield loop, and under the synchronous drain they are harmless; leave them and the snapshot reads byte-identical (CONTEXT: "a site's reads stay as they are"). Only the two `pollUnsafe` refutes change.

#### Batch P: password, passkey, saml, two-factor, webhooks

| Id | Site | Read today | Recorder mapping | Mechanical? |
|----|------|-----------|------------------|-------------|
| EVT-password-1 | `Password.test.ts:253` | J take(2), **no `startImmediately`**, one `Effect.yieldNow` (`:262`), join `:274`; asserts reasons `["suspended","invalidCredentials"]` (ordering) | `rec = record(AuthEvents.is("auth.user.signInFailed"))` before the action; drop the `yieldNow`; `waitFor(any, { nth: 2 })`; reasons from `rec.events` in order | NO |
| EVT-password-2 | `Password.test.ts:310,315` | J take(1), join `:322` (**once**, the table row says twice) | `waitFor("auth.user.signInFailed")` | NO |
| EVT-password-3 | `Password.test.ts:345,350` | J take(1), join `:355` | same | NO |
| EVT-password-4 | `Password.test.ts:505,510` | J take(2), join `:522`, reads by position (`fromSignUp`, `fromSignIn`) (ordering) | `waitFor(any, { nth: 2 })` then `rec.events` destructured by position | NO |
| EVT-password-5 | `Password.test.ts:688,695` | J take(2) over `[PasswordResetCompletedEvent, "auth.session.revoked"]`, join `:701`, finds by `_tag` (no order) | `waitFor(any, { nth: 2 })` then `find` over `rec.events` | NO |
| EVT-password-6 | `Password.test.ts:806,817` | J take(3), join `:827`, finds by `_tag` | `waitFor(any, { nth: 3 })` | NO |
| EVT-password-7 | `PasswordChangeEmail.test.ts:113,118` | S: `subscribe` + `forkScoped({startImmediately})` into `Ref<string[]>` of tags, read `assert.include(yield* Ref.get(seen), "auth.user.emailChanged")` after mailbox waits | `record()`; read `(yield* rec.events).map((e) => e._tag)`; inside `Effect.scoped` | Yes |
| EVT-password-8 | `PasswordChangeEmail.test.ts:149,155` | S, filter `is(AuthEvents.eventTags)`, read filters revocations | `record(AuthEvents.is(AuthEvents.eventTags))` | Yes |
| EVT-password-9 | `PasswordMail.test.ts:144,149` | J take(1), join `:152`, `JSON.stringify(collected)` is checked for redaction | `waitFor("auth.mail.failed")`; serialize `[event]` to keep the string assertions | NO |
| EVT-passkey-1 | `PasskeyCeremony.test.ts:840,845` (inside a `for (kind of ASSERTIONS)` loop, one row, run per kind) | J take(1), `(yield* Fiber.join(seen)).length` `:848` | `waitFor("auth.passkey.counterAnomaly")`; `length 1` becomes `rec.events` length 1 | NO |
| EVT-saml-1 | `Saml.test.ts:539,544` | S after `adjust` (`:556`, `:562`), `Ref<string[]>` of `strategy|reason` | `is("auth.user.signInFailed")`; read maps `${strategy}|${reason}` | Yes |
| EVT-two-factor-1 | `TwoFactor.test.ts:608,613` | J take(1), join `:621` | `waitFor("auth.rateLimit.exceeded")`; keeps `JSON.stringify(event)` assertions | NO |
| EVT-two-factor-2 | `TwoFactor.test.ts:707` | J pulled inline (no fork): `subscribe` before `confirmReset`, then `take(1)` `runCollect` on the test fiber (`:716`) | `rec = record(AuthEvents.is(TwoFactorEvents.TwoFactorChallengeFailedEvent))` at the same point; `yield* rec.waitFor(() => true)` replaces the pull | NO |
| EVT-webhooks-1 | `WebhooksAdmin.test.ts:83,86` | S after `adjust` (`:100`), ordered list of eight `action` strings (ordering) | `is("auth.admin.actionDenied")`; read maps `.action` | Yes |

**Non-mechanical count:** 30 of the 42 are marked NO (EVT-features-1, -2, -6; EVT-core-1, 2, 17 to 29; EVT-admin-1, -2; EVT-password-1 to -6 and -9; EVT-passkey-1; EVT-two-factor-1, -2). The 12 mechanical-or-mostly rows are EVT-core-16, EVT-admin-3 to -9, EVT-password-7, -8, EVT-saml-1 and EVT-webhooks-1. Treat every "NO" row as a reviewed edit, not a search-and-replace.

#### Suggested batches (plans)

1. **P1 recorder and tests** (new `TestEvents.ts`, `internal/recording.ts`, `index.ts` export, `TestEvents.test.ts`, changeset).
2. **P2 features** (`EventCapture.ts` removed, `EventCapture.types.ts` retargeted, four Worlds, `world-table.steps.test.ts` retargeted, EVT-features-2 and -6).
3. **P3 core** (three sub-batches C1, C2, C3 may be one plan each or one plan with three tasks; Sessions is the risk).
4. **P4 admin** (nine rows, four test files).
5. **P5 password, passkey, saml, two-factor, webhooks**.
6. **P6 spec** (ADR-EA-054 1.1, BEH-EA-354, traceability, README/docs; no code dependency, can run beside adoption).
7. **P7 guard** (last: its exempt counts are exact and only hold once every adopt row is gone) and the closing three-run AdminWorld check plus full gates.

### Pattern 1: Recorder skeleton (from the probe that ran green)
**What:** `record(keep?)` per the locked contract; one `Match` form shared by `waitFor`/`refute`.
**When to use:** every adopting site.
**Example:** see Code Examples.

### Pattern 2: World cell handoff (recommended)
**What:** the recording is created inside the layer build; a World needs to read it from step code and before first build.
**Example (shape only, names are discretion):**
```ts
const cell = Ref.makeUnsafe<Option.Option<TestEvents.Recording<WorldEvent>>>(Option.none());
const tap = Layer.effectDiscard(
  Effect.flatMap(TestEvents.record(AuthEvents.is(worldEvents)), (rec) =>
    Ref.set(cell, Option.some(rec)),
  ),
);
const publishedEvents = Effect.flatMap(Ref.get(cell), Option.match({
  onNone: () => Effect.succeed<ReadonlyArray<WorldEvent>>([]),
  onSome: (rec) => rec.events,
}));
```
`tap` has type `Layer<never, never, AuthEvents>` exactly like today's `captureEvents(...)`, so `EventCapture.types.ts` claims 1 and 2 (stays closed, missing service still does not serve) transfer unchanged. If the same cell shape is needed by all four Worlds, one small exported helper in `@awthaq/test` (for example `TestEvents.tap(keep?)` returning `{ layer, events }`) is a smaller end state than four copies; CONTEXT says the Worlds "build the recorder directly", so either is defensible. `[ASSUMED]` that the user accepts the helper; see Open Question 1.

### Anti-Patterns to Avoid
- **Plain fork of the drain, or `stream` instead of `subscribe`.** Loses events or delays them; v1.0 broke five scenarios this way (reproduced below).
- **Reading time-based waits from `TestClock`.** Suites run under `TestClock`; deadlines and refute windows must be `setTimeout` (copy `realTimer`).
- **Naming a payload in a failure text.** Match description, position, count only (pii-declared fields).
- **Comparing event identity.** `_tag` strings only; the recorder reads `@awthaq/core` from `lib/`, core tests from `src`.
- **A `refute` as the only assertion on a fresh recorder.** A recorder on the wrong bus is silently empty (PITFALLS Pitfall 16); keep a positive canary in each World and test file.

## Guard design (EVT-03)

**Where:** `packages/test/test/TestEvents.guard.test.ts` (runs in the `test` vitest project, root `pnpm test`, no bdd run needed). Model: `packages/core/test/ConfigScope.guard.test.ts` (fs walk, exempt array, `assert.deepStrictEqual(offenders, [])`) and `features/features/_guard/world-table.steps.test.ts` (its `stripComments`, with its documented shortcut).

**Scan:** every `*.ts` and `*.tsx` under `packages/*/test`, `features`, `examples` (skip `node_modules`, `lib`), comment lines dropped, pattern M1 `\.(stream|subscribe)\b|PubSub\.subscribe` (the broad superset the Phase 8 table counted; M2 is a subset and M3 `startImmediately` is a fork detail, not a capture). `.tsx` currently has zero hits. `[VERIFIED: grep this session]`.

**Exempt map (file to expected M1 hit count after adoption), counted this session from the current sources by removing the adopt rows:**

| File | Expected hits | Reason (BASE-05) |
|------|--------------:|------------------|
| `packages/core/test/AuthEvents.test.ts` | 9 | EVT-core-3..11, the recorder's own oracle (lines 44, 69, 100, 107, 367, 418, 455, 499, 523) |
| `packages/core/test/AuthEvents.types.test.ts` | 2 | EVT-core-12, 13, type-level (64, 69) |
| `packages/core/test/AuthEventsUnitOfWork.test.ts` | 2 | EVT-core-14, 15 (41, 161) |
| `features/step-definitions/EventsSteps.ts` | 4 | EVT-features-3, -4 (763, 805) plus two Gherkin-parameter string compares (754, 797) that are not captures |
| `features/step-definitions/EventsWorld.ts` | 2 | EVT-features-5 (197) plus the helper definition named `subscribe` (157), not a capture |
| `features/step-definitions/ReactSteps.ts` | 1 | `registry.subscribe` of the atom registry (329), not `AuthEvents` |
| `features/features/_guard/world-table.steps.test.ts` | 1 now | the message template naming `.stream`/`.subscribe` (111); recount after P2 edits that file |
| `examples/plugin-template/test/Template.test.ts` | 1 | EVT-examples-1 (346) |
| `packages/test/test/TestEvents.test.ts` | n | the recorder's own oracle (stuck subscriber for the drop test, mutants if kept in-file); count when written |

Keying and checks: equality, not "at most": a file whose real count differs from its entry fails in either direction, so a stale exemption cannot linger (CONTEXT requires only "unlisted or higher"; equality satisfies it and is stricter). The guard file itself must not trip itself: build its regexes from strings (`"\\.(stream|subscribe)"`) or skip its own path. The three mutations to record in the plan summary: add a scratch `packages/foo/test/zz.test.ts` containing `events.stream` (red: unlisted file), bump one exempt count (red), delete one (red). `[ASSUMED]` that `AuthEvents.on`/`onBatch` handlers (used in exempt oracle tests and in the template) stay out of scope, as in BASE-05.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Wait for a recorded item without scheduler-turn counts | a second poll loop | `untilSnapshot` over `ref.pubsub` (subscribe, then read) | An append between the subscribe and the read shows in both; already proven in `TestMailbox` |
| Real-clock deadline under `TestClock` | `Effect.sleep`/`Effect.timeout` | `realTimer` (`setTimeout`) | `TestClock` freezes both; the suite would hang instead of failing |
| Failure channel | custom error classes | `Defects.invariantViolation(name, message)` | One defect type tests already assert on |
| Source-text census | a bespoke tokenizer | `ConfigScope.guard.test.ts` shape plus `stripComments` from `world-table.steps.test.ts` | Existing, with a documented limit and a self-check |
| Registration race | per-site `forkChild({startImmediately})` | `TestEvents.record` | Phase goal: the guarantee lives once |

**Key insight:** the only logic that is new is "feed an outbox from the bus and compare `droppedCount`"; everything else is a copy of `TestMailbox` and should be shared, not duplicated.

## Runtime State Inventory

Not a rename or migration phase; omitted. (Test-only additions; nothing is stored, registered or built outside the repo. Generated `packages/test/lib/` output is git-ignored and refreshed by `tsc -b`.)

## Common Pitfalls

### Pitfall 1: the two mutants fail different tests
**What goes wrong:** only mutating to `bus.stream` plus plain fork is recorded, and a later "improvement" to `subscribe` plus plain fork passes test A and looks safe. That variant is exactly what failed 5 AdminWorld scenarios in v1.0.
**Why:** `subscribe` registers at call time (A passes), but the plain-forked drain has not run when a publish returns (B fails).
**How to avoid:** record both. Measured this session on the prototype (`[VERIFIED: probe run]`):

| Recorder | length right after `publish` | after 1 to 4 yields | Test A (publish right after record, `waitFor`) | Test B (immediate snapshot) |
|----------|-----------------------------:|--------------------|------------------------------------------------|-----------------------------|
| real: `subscribe` + `forkScoped({ startImmediately: true })` | 1 | 1,1,1,1 | green (16 ms) | green |
| mutant M2: `subscribe` + plain `forkScoped` | 0 | 1,1,1,1 | green | **red** |
| mutant M1: `bus.stream` + plain `forkScoped` (the CONTEXT mutation) | 0 | 0,0,0,0 (event lost) | **red** (`waitFor` dies at its 300 ms timeout) | **red** |

"Hold the drain up" is deterministic without a gate: put no suspension point between `record` returning and `publish`, so the drain fiber has had no scheduler turn. Use a short explicit `timeout` (for example `"300 millis"`) so a red run fails fast.
**Warning signs:** test B written with a `yieldNow` before the read (then M2 passes).

### Pitfall 2: a finalizer defect is loud but cascades in a World
**What goes wrong:** the dropped-event check dies inside the scope finalizer. In `it.effect` and inside an `it.layer` test body the test fails with the `InvariantViolation` text `[VERIFIED: probe: both failed, message "dropped 76"]`. In a World the app is released by `TestAuth.release()` (`appHarness.ts:243-248`: `await web.dispose(); await runtime.dispose(); await Effect.runPromise(Scope.close(scope, Exit.void)); openAppCount--`), so a rejecting close skips `openAppCount--`. Injecting a die into the shared helper (`Effect.addFinalizer(() => Effect.die(...))`, run and reverted) made all 37 AdminWorld scenarios fail and the leak guard print `apps=37` plus a 10 s hook timeout. `[VERIFIED: probe run, log read, tree restored byte-identical]`
**Why:** the layer's finalizer runs at app release, outside the scenario that dropped.
**How to avoid:** accept it (a real drop should be loud), say so in the plan, and make sure the recorder's own tests pin the count text. Do not wrap the check in `Effect.ignore`.
**Warning signs:** `apps=N` leak lines after a recorder failure are a symptom, not a second bug.

### Pitfall 3: a recording on the wrong bus is silently empty
**What goes wrong:** Worlds build the app layer possibly twice (memo map, `ManagedRuntime`, `built()`); `refute` on an empty recording passes vacuously (PITFALLS 16).
**How to avoid:** the recorder layer needs only `AuthEvents` and is merged where `taps`/`services` go (today's position, same memo map). Keep a positive assertion beside every `refute`; in the Worlds the existing steps already do (for example `AdminSteps.ts:683`).

### Pitfall 4: shared helpers with an unknown event count
**What goes wrong:** `collecting` (core-22, core-24) and the admin `collect*` helpers read "everything published while the body ran". `waitFor` needs a count.
**How to avoid:** see Open Question 2. Do not invent a sentinel publish: it adds an audit row and breaks tests that read the audit log afterwards.

### Pitfall 5: `waitFor` default equals the vitest timeout
**What goes wrong:** the packages' `testTimeout` is 5 000 ms (`packages/test/vitest.config.ts`, `features/vitest.config.ts`), the same as `TestMailbox`'s 5 s default; a never-matching wait shows vitest's timeout instead of the recorder's message.
**How to avoid:** pass explicit short timeouts in the recorder's own tests; consider a default below 5 s (for example 4 s) `[ASSUMED]`.

### Pitfall 6: stale `lib/` gives a stale recorder in core tests
**What goes wrong:** `packages/core/test` imports `../../test/src/TestEvents.ts`, which imports `@awthaq/core` and `@awthaq/ports` from built `lib/`. **How to avoid:** `npx tsc -b tsconfig.json` before any cross-package vitest run (probe and baseline both did). Service identity is a string key (`"awthaq/core/AuthEvents"`), so the `src` bus and the `lib` tag resolve to each other `[VERIFIED: probe: a core test with src AuthEvents.layer and src is() read through the lib recorder passed; tsc -p tsconfig.test.json clean for that file]`.

### Pitfall 7: finalizer order and layer teardown inside `Effect.provide(layer)` ... `Effect.scoped`
`Effect.provide(layer)` outside `Effect.scoped` tears the AuthEvents layer down before the test scope's finalizers run. The dropped check reads `Ref.get(dropped)` (a closure over a `Ref`), which still works. Scope strategy is sequential, reverse order (`makeScope` default `"sequential"`, `scopeCloseFinalizers`). `[VERIFIED: effect@4.1.2 src/internal/effect.ts:4149-4153, 4050-4066]`

### Pitfall 8: known flake candidates
PITFALLS and STATE: new race and recorder tests are flake candidates; assert counts, never timing. The two known intermittents are `packages/passkey/test/Contract.test.ts` "consume [atomic]: false for any other value, a tampered one included" and `packages/organization/test/TenantMiddleware.test.ts` suspended-organization case (08-BASELINE).

## Code Examples

### Recorder skeleton (behaviour verified by probe; final names are discretion)
```ts
// packages/test/src/TestEvents.ts   [VERIFIED behaviours: probe this session; overload typing ASSUMED]
import { AuthEvents } from "@awthaq/core";
import { Defects } from "@awthaq/ports";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
// realTimer / untilSnapshot: the TestMailbox helpers, moved to ./internal/recording.ts

export type Match<E> = string | ReadonlyArray<string> | ((event: E) => boolean);

export function record(): Effect.Effect<Recording, never, AuthEvents.AuthEvents | Scope>;
export function record<E extends AuthEvents.PublishedAny>(
  keep: (event: AuthEvents.PublishedAny) => event is E,
): Effect.Effect<Recording<E>, never, AuthEvents.AuthEvents | Scope>;
export function record(keep = (_: AuthEvents.PublishedAny) => true) {
  return Effect.gen(function* () {
    const bus = yield* AuthEvents.AuthEvents;
    const before = yield* bus.droppedCount;
    const ref = yield* SubscriptionRef.make<ReadonlyArray<AuthEvents.PublishedAny>>([]);
    const stream = yield* bus.subscribe;                    // registration is correctness
    yield* stream.pipe(
      Stream.filter(keep),
      Stream.runForEach((e) => SubscriptionRef.update(ref, (all) => [...all, e])),
      Effect.forkScoped({ startImmediately: true }),        // wake-up timing is what un-polled reads see
    );
    yield* Effect.addFinalizer(() =>
      Effect.flatMap(bus.droppedCount, (after) =>
        after > before
          ? Defects.invariantViolation("TestEvents", `the bus dropped ${after - before} event(s) while recording`)
          : Effect.void),
    );
    return { events: SubscriptionRef.get(ref) /* waitFor, refute as in TestMailbox.makeOutbox */ };
  });
}
```
`waitFor`/`refute` are `TestMailbox.makeOutbox` verbatim with `describe(match)` returning `"a predicate"` or `tag a,b` and the texts `no event matching ${describe} (#${nth}) arrived in time; ${n} recorded` and `more than ${beyond} event matching ${describe} was recorded (${n} in all)`; the probe produced exactly these two first lines (`Defects/InvariantViolation: ...`) and no payload. Add a type-guard overload on `waitFor` so `waitFor((e): e is X => ...)` narrows (Sessions and Admin sites narrow by `_tag` afterwards).

### Race tests (shape that was green on real, red on both mutants)
```ts
it.effect("A: an event published right after record returns is recorded", () =>
  Effect.gen(function* () {
    const bus = yield* AuthEvents.AuthEvents;
    const rec = yield* TestEvents.record();
    yield* bus.publish({ _tag: "auth.token.replay", identifier: "a" });   // no suspension point between
    yield* rec.waitFor("auth.token.replay", { timeout: "300 millis" });
  }).pipe(Effect.provide(Live)));
it.effect("B: a snapshot read right after publish sees it", () =>
  Effect.gen(function* () {
    const bus = yield* AuthEvents.AuthEvents;
    const rec = yield* TestEvents.record();
    yield* bus.publish({ _tag: "auth.token.replay", identifier: "b" });
    assert.strictEqual((yield* rec.events).length, 1);                     // no yieldNow before the read
  }).pipe(Effect.provide(Live)));
// Live = AuthEvents.layer over AuditLog.layer over Persistence.memory (as MailDispatch.test.ts builds EventsLive)
```
`[CITED: this session's probe]` Rapid publishes also drain inline: five publishes then an immediate read gave 5; eight concurrent publishes gave 13 total.

Dropped-events test: take a second, never-drained `bus.subscribe`, `record()`, publish 1 100 events, expect `Effect.exit(Effect.scoped(...))` to be a failure whose text names the count (measured: `dropped 76` = 1 100 - 1 024, `CAPACITY = 1024`). Also publish below capacity with a draining recorder and expect success. `[VERIFIED: probe]`

### Making the mutation runnable without committing it
Keep the mutation as a one-shot patch in the plan, applied to the real file and reverted:
1. Save a copy of `TestEvents.ts`; replace `yield* bus.subscribe` with `bus.stream` and `Effect.forkScoped({ startImmediately: true })` with `Effect.forkScoped` (M1), run `npx vitest run packages/test/test/TestEvents.test.ts`, record the two red tests and their messages; then replace only the fork (M2) and record test B red, test A green; restore the copy and confirm `git diff --stat` is empty for the file. I ran the equivalent against the features scaffold (below) and restored byte-identical with `cp`.
2. Optional permanent complement (discretion): the same race functions parameterised over a recorder factory, run against an in-test plain-fork mutant and asserted to fail. It cannot rot, but it tests a model of the recorder, so it supplements and does not replace the recorded manual mutation CONTEXT asks for.

## EVT-04: the five AdminWorld scenarios

Reproduced this session (EventCapture temporarily rebuilt on `subscribe` plus plain `forkScoped`, then restored; `git status` clean). The five failures, all in `features/features/09-admin-and-impersonation/27-admin-impersonation.steps.test.ts`:

1. `A successful impersonate publishes auth.admin.impersonationStarted` ("expected an impersonationStarted event")
2. `Either stop path publishes auth.admin.impersonationStopped`
3. `A denied gate publishes auth.admin.impersonationDenied`
4. `A refused user-administration call publishes an actionDenied event naming the caller`
5. `Revoking a user's session publishes a sessionRevoked event`

Their steps are `AdminSteps.ts:683, 706, 719, 1123, 1137` (read `publishedEvents()` with no wait; `:728` is the sixth read, the negative impersonationDenied step). "Unedited" therefore means `AdminSteps.ts` and `27-admin-impersonation.feature` have an empty `git diff`; `AdminWorld.ts` changes (it builds the recorder).

**Run (from repo root, after `npx tsc -b tsconfig.json`), three times:**
```bash
cd features && for i in 1 2 3; do npx vitest run features/09-admin-and-impersonation/27-admin-impersonation.steps.test.ts || break; done
git diff --exit-code -- features/step-definitions/AdminSteps.ts features/features/09-admin-and-impersonation/27-admin-impersonation.feature
```
Baseline now: 1 file, 37 tests passed, about 5 s, one line `[leak-guard] ... apps=0 sqlClients=0`. Equivalent: `pnpm --filter @awthaq/features exec vitest run <same path>`.
`pnpm test:bdd` (`pnpm --filter @awthaq/features test` = `vitest run` in `features/`) covers these on **SQLite by default**; the AdminWorld composition has no `records:` option, so it runs over memory records on both legs and the Postgres leg adds nothing for Admin. DomainWorld (`records: "sql"`) and PasswordWorld's sqlite storage are what the Postgres leg exercises. Baseline for the whole bdd suite (08-BASELINE): 40 files, 1581 passed, 44 skipped (SQLite and Postgres). Note: `scripts/test-pg.sh` defaults to port 55432, which an unrelated `dawa-dev-postgres-1` container already holds here; Phase 8 passed `AWTHAQ_POSTGRES_URL=postgres://postgres:pw@localhost:55434/awthaq` explicitly. Do not start or stop containers from a plan task without that being the orchestrator's call.

## Spec and docs revision points

- `spec/decisions/054-test-observation-off-the-ports.md`: Document Control `Revision | 1.0` to `1.1`, append to `Change History` ` <br> 1.1 (2026-12-01): decision 2 names TestEvents beside TestMailbox and the read contract; … (Phase 9)`. The check `Document Control revision is current` (`spec/scripts/check-drift.mjs:213-221`) fails if `Revision` and the newest history row disagree, so both change together. Edit decision 2 (add `TestEvents`), decision 4 (waiting by subscription extends to `AuthEvents`), Consequences (a "nothing was published" assertion is also a real-time window), Related. `spec/decisions/index.yaml` needs no change (title and status unchanged; check "ADR index status matches" compares status only).
- **BEH-EA-359 does not exist in `spec/behaviors/`.** It is cited only in `packages/test/src/TestMailbox.ts:1`, `packages/test/test/TestMailbox.test.ts:1`, `packages/test/test/TestAuthApp.test.ts` (grep `[VERIFIED]`); the highest id is BEH-EA-357 and the verifier enforces `contiguous 001-357`. The behaviour naming the mailbox is **BEH-EA-354** (`spec/behaviors/25-testing-harness.md:376`, requirement text names only `TestMailbox`). Minimal compliant revision: add a paragraph to BEH-EA-354 and a second `*Implementation*` clause citing `packages/test/src/TestEvents.ts` and `packages/test/test/TestEvents.test.ts`, without renaming the heading (the anchor is linked, check 5b). Bump `25-testing-harness.md` Revision 1.16 to 1.17 with a Change History row. A new BEH-EA-358 would also need the README catalog range (`BEH-EA-001–357`) updated; recommended only if the user wants the recorder to be its own behaviour (Open Question 3). Do not introduce the id 359.
- `spec/traceability.md` (Revision 1.96): update the ADR-EA-054 row (line 191) to list `packages/test/test/TestEvents.test.ts` and the guard; add a row beside the `TestMailbox.test.ts` row (line 285) for `TestEvents.test.ts` and `TestEvents.guard.test.ts`; row 51 already cites 351-354. Bump to 1.97 with a Change History row. Check "enforcement cells vs tree" requires every cited path to exist, so write these rows after the files exist.
- Optional: `packages/test/README.md:5` names the mailbox read API; add `TestEvents`. `docs/plugin-authoring.md` and the template stay as they are (EVT-examples-1 is exempt "revisit only if Phase 9 documents the recorder in the template").
- `.changeset/<name>.md` with `"@awthaq/test": minor` or `patch` (model: `.changeset/test-sql-schema-release.md`): `TestEvents` is a new public export of a published package `[ASSUMED]` that a changeset is expected; `ls .changeset` shows one per recent change.
- Gates to run at the end: `pnpm spec:verify:strict` (baseline 32 PASS, 0 FAIL), `pnpm check:readmes`, `pnpm check:contract-tests`, `pnpm knip` (baseline: only the untracked `.reports/`, `.claude/`, `.codex/` rows), `pnpm circular`, `pnpm lint`, `pnpm format:check`, `npx tsc -b tsconfig.json && npx tsc -p tsconfig.test.json` (one pre-existing `warning TS377000` in `EventCapture.types.ts(30,6)` and two `TS377149` in `TestingHarnessSteps.ts`, per 08-CAPTURE-SITES).

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Per-site `forkChild`/`forkScoped` + `startImmediately` + `Ref` | One scoped recorder with `events`/`waitFor`/`refute` | this phase | the registration guarantee lives once; 42 copies go |
| `EventCapture.ts` scaffold (`stream` + `startImmediately`) | `TestEvents.record` over `subscribe` + `startImmediately` | this phase | `subscribe` is the documented race-free attach (ALF-007); the scaffold's `stream` form only worked because of `startImmediately` |
| `TestMailbox.sent` read on the port | `TestMailbox.Mailbox` outbox | ADR-EA-054 | the same move for events |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | A World-side cell handoff (or one `TestEvents.tap` helper) is acceptable under "the Worlds build the recorder directly" | Pattern 2, Open Question 1 | The four Worlds' `AppHandle`/`Probes` types would need another design |
| A2 | `waitFor` default timeout below the 5 s vitest `testTimeout` is acceptable | Pitfall 5 | None beyond message clarity; keep 5 s to mirror `TestMailbox` |
| A3 | A changeset (`@awthaq/test`) is expected for the new export | Spec section | A missing changeset fails release tooling, not tests |
| A4 | `AuthEvents.on`/`onBatch` subscriptions stay outside the guard (BASE-05 defines a site by `subscribe`/`stream`) | Guard design | A new `on`-based capture would not be caught |
| A5 | The type-guard overload shapes in the skeleton compile as written | Code Examples | A tsc iteration during P1; the vitest run does not typecheck |
| A6 | Equality (not "at most") for guard counts is wanted | Guard design | None; stricter than CONTEXT |

## Open Questions

1. **How do the four Worlds expose the recording?**
   - What we know: each World creates a `Ref` outside the layer graph (Domain `makeProbes()`, Organization `buildApp`, Admin `buildApp`, Password `appHandle`) and steps read it before and after the lazy build; a recorder is born inside the layer.
   - What's unclear: four local cells versus one `TestEvents.tap(keep?)` helper in `@awthaq/test`.
   - Recommendation: one helper returning `{ layer, events }` (events is `[]` until the layer builds), so `captureEvents`' exact behaviour is preserved and each World changes about three lines. If the user insists on "directly", copy Pattern 2 into each World.
2. **What replaces a yield loop whose event count is unknown (EVT-core-22, EVT-core-24)?**
   - What we know: the drain is synchronous per publish, so the loop is now redundant for the drain; `waitFor` needs a count.
   - What's unclear: CONTEXT says the loop is replaced. For a "collect everything" helper there is no target.
   - Recommendation: delete the loop in those two helpers (the synchronous drain makes it unnecessary) and add a positive `waitFor` or a `refute` at callers that know their count; record this as a deliberate reading of CONTEXT ("replaced" = no longer needed), not an omission. Plan checker should expect it.
3. **BEH-EA-358 or a paragraph in BEH-EA-354?** Recommendation: paragraph in 354, because BEH ids must stay contiguous and the README catalog must change with a new one; revisit if the user wants a separate requirement.
4. **Should `TestMailbox` be refactored onto the shared wait helpers in this phase?** Recommendation: yes (`internal/recording.ts`), pinned by the existing `TestMailbox.test.ts`; the failure texts must stay byte-identical.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| node | everything | yes | v26.13.0 (engines `>=22.12.0`) | — |
| pnpm | scripts | yes | 11.20.0 | — |
| vitest | tests | yes | 5.0.2 | — |
| TypeScript (tsgo/`tsc`) | `tsc -b` | yes | 7.0.2 per `packages/test/node_modules` | — |
| docker | Postgres leg only | present, **not used** | — | `AWTHAQ_POSTGRES_URL` to an existing scratch Postgres; port 55432/55433 belong to unrelated `dawa-*` containers |

**Missing dependencies with no fallback:** none. The Postgres leg is optional (CONTEXT).

## Validation Architecture

Skipping is not allowed here: `.planning/config.json` has no `workflow.nyquist_validation` key (only `use_worktrees`, `_auto_chain_active`), so it is treated as enabled.

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5.0.2 with `@effect/vitest` 4.1.2 (`it.effect`); root `vitest.config.ts` uses `projects` (`packages/*`, three examples); `features/` is its own project |
| Config file | `/Users/mohammadalmechkor/Projects/Perso/awthaq/vitest.config.ts`, `packages/test/vitest.config.ts` (`include: ["test/**/*.test.ts"]`, `testTimeout` 5 000 or 60 000 under Postgres), `features/vitest.config.ts` (`include: ["features/**/*.steps.test.ts"]`, LeakGuard `setupFiles`) |
| Quick run command | `npx tsc -b tsconfig.json && npx vitest run packages/test/test/TestEvents.test.ts packages/test/test/TestEvents.guard.test.ts` |
| Full suite command | `npx tsc -b tsconfig.json && pnpm test && pnpm test:bdd` (baseline: unit 429 files + 8 skipped, 6753 passed, 1 expected fail, 25 skipped; bdd 40 files, 1581 passed, 44 skipped) |

Baseline of the files this phase edits (run this session): `npx vitest run` over the 14 test files holding the adopt rows (core: AccountErasure, AuditLog, MailDispatch, RateLimitBudget, Sessions, Verification; admin dir; passkey PasskeyCeremony; password Password, PasswordChangeEmail, PasswordMail; saml; two-factor; webhooks WebhooksAdmin) is **31 files, 727 tests passed, 22.5 s**.

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| EVT-01 | registered before return; typed filter narrows; `waitFor` nth/predicate/deadline text without payload; `refute` window and `beyond`; dropped count dies naming the count; publish order kept | unit | `npx vitest run packages/test/test/TestEvents.test.ts` | Wave 0 |
| EVT-01 | `TestMailbox` unchanged after helper extraction | unit | `npx vitest run packages/test/test/TestMailbox.test.ts packages/test/test/TestAuthApp.test.ts` | exists |
| EVT-02 | each adopted file still passes with its assertions intact | unit | per batch: `npx vitest run packages/core/test/Sessions.test.ts packages/core/test/Verification.test.ts packages/core/test/RateLimitBudget.test.ts packages/core/test/AccountErasure.test.ts packages/core/test/AuditLog.test.ts packages/core/test/MailDispatch.test.ts`; `npx vitest run packages/admin/test`; `npx vitest run packages/password/test/Password.test.ts packages/password/test/PasswordChangeEmail.test.ts packages/password/test/PasswordMail.test.ts packages/passkey/test/PasskeyCeremony.test.ts packages/saml/test/Saml.test.ts packages/two-factor/test/TwoFactor.test.ts packages/webhooks/test/WebhooksAdmin.test.ts` | exists |
| EVT-02 | Worlds and steps | bdd | `cd features && npx vitest run features/09-admin-and-impersonation features/05-authentication-methods/15-password.steps.test.ts features/02-domain features/*organization* features/*events* features/*webhooks*` (locate exact files with `grep -rln` for the World names) then `pnpm test:bdd` | exists |
| EVT-02 | `EventCapture.ts` gone, no import left | shell | `test ! -e features/step-definitions/shared/EventCapture.ts && ! grep -rn "shared/EventCapture" features` | Wave 0 |
| EVT-02 | World pin still closed / missing service still does not serve | typecheck | `npx tsc -b tsconfig.json` (the `features` project carries `EventCapture.types.ts`) | retarget in P2 |
| EVT-02 | World classification guard | bdd | `cd features && npx vitest run features/_guard/world-table.steps.test.ts` | retarget in P2 |
| EVT-03 | guard fails on unlisted file, higher or lower count | unit + recorded mutations | `npx vitest run packages/test/test/TestEvents.guard.test.ts` | Wave 0 |
| EVT-03 | race tests A and B green on real, red on M1 and M2 | unit + recorded mutation | `npx vitest run packages/test/test/TestEvents.test.ts` (and the patched runs) | Wave 0 |
| EVT-04 | five AdminWorld scenarios x3 unedited | bdd | the three-run loop above plus `git diff --exit-code` on `AdminSteps.ts` and the feature | exists |
| EVT-04 | ADR revision, spec integrity | spec | `pnpm spec:verify:strict` | exists (edit) |

### Sampling Rate
- **Per task commit:** `npx tsc -b tsconfig.json` then the file(s) the task edits (quick commands above).
- **Per wave merge:** `npx tsc -p tsconfig.test.json`, the adopt-file baseline command (727 tests), and the affected bdd files.
- **Phase gate:** full unit suite, `pnpm test:bdd`, the AdminWorld loop x3, `pnpm lint`, `pnpm format:check`, `pnpm knip` (filtered), `pnpm circular`, `pnpm check:contract-tests`, `pnpm check:readmes`, `pnpm spec:verify:strict` green before `/gsd-verify-work`.

### Wave 0 Gaps
- [ ] `packages/test/test/TestEvents.test.ts` covers EVT-01 and the two race tests (EVT-03)
- [ ] `packages/test/test/TestEvents.guard.test.ts` covers EVT-03 (last wave)
- [ ] `packages/test/src/internal/recording.ts` (shared helpers) if the refactor is taken
- No framework install; no shared fixture needed (`Live` is two lines).

## Security Domain

`security_enforcement` is not set in `.planning/config.json` (treated as enabled). The phase adds test tooling only; no production surface, credentials or network.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | — |
| V3 Session Management | no | — |
| V4 Access Control | no | — |
| V5 Input Validation | no (match arguments are test-author code) | — |
| V6 Cryptography | no | — |
| V7 Logging / error handling | yes | Failure texts name match, position and count only; never an event payload (events can carry pii-declared fields and tokens) |

### Known Threat Patterns for test tooling over a payload-bearing bus

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Payload (email, token, pii field) copied into a test failure message and CI logs | Information disclosure | Recorder messages built from tags and counts only; a test asserts the text excludes a published identifier (as `TestMailbox.test.ts` does for the recipient) |
| Recorder silently on a different bus makes a security "no event was published" check vacuous | Repudiation / spoofing of assurance | Positive canary beside every `refute` (Pitfall 3) |
| Exempt list drift hiding new unsafe captures | Tampering | Guard with exact counts (equality) |

## Sources

### Primary (HIGH confidence)
- In-repo, read this session: `packages/test/src/TestMailbox.ts`, `packages/core/src/AuthEvents.ts` (lines 94-109, 163, 251, 296-308, 372, 409, 676), `packages/test/src/internal/composition.ts:101-111`, `packages/test/src/internal/appHarness.ts:243-249`, `features/step-definitions/shared/EventCapture.ts` and `.types.ts`, the four Worlds and their steps, the 42 adopt files at the cited lines, `spec/decisions/054-…md`, `spec/behaviors/25-testing-harness.md:376-398`, `spec/scripts/check-drift.mjs:204-224`.
- `effect@4.1.2` source in `node_modules/.pnpm/effect@4.1.2/node_modules/effect/src` (`internal/effect.ts` scope close and `forkUnsafe`, `SubscriptionRef.ts`, `Effect.ts` `addFinalizer`/`forkScoped`) and `@effect/vitest@4.1.2` `internal/internal.ts` (it.effect scoped, it.layer `closeScope`).
- Probes run and reverted this session: recorder prototype timing matrix, finalizer surfacing in `it.effect`/`it.layer`/World, core-to-recorder relative import, AdminWorld five-scenario reproduction.

### Secondary (MEDIUM confidence)
- `.planning/research/PITFALLS.md` Pitfalls 15, 16; `.planning/milestones/v1.0-phases/07-…/07-REVIEW-FIX.md` IN-02 (the v1.0 experiment, consistent with the reproduction).

### Tertiary (LOW confidence)
- none.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH, no new package; versions read from disk.
- Architecture (recorder, race, finalizer): HIGH, each claim reproduced by a probe this session.
- Per-site map: HIGH for the read shapes (read from source), MEDIUM for line numbers of reads (a few from grep output; the executor should re-open each file).
- Pitfalls: HIGH for 1, 2, 6, 7; MEDIUM for 4, 5 (judgement).

**Research date:** 2026-12-01
**Valid until:** 30 days, or until `effect` is upgraded (race test B pins an Effect 4.1.2 scheduling property: publish resumes the waiting drain inline).

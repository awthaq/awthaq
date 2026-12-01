# Phase 8 event-capture site table (BASE-05)

**Phase base commit:** `28324954`. **HEAD at capture:** `ff8be2e8267584f2341251cbf8c4729264668082` (branch `main`; only `.planning/` and, from plan 08-02, `packages/organization/test/OrganizationLiveGate.sql.test.ts` changed since the base, and that file contains no event capture).
**Captured:** 2026-12-01.

**Site definition (CONTEXT, "What counts as one event-capture site?"):** one subscription to `AuthEvents` in test code that collects events for a later assertion. Non-event `startImmediately` uses (forks of something that is not an `AuthEvents` subscription) are excluded hits, not sites.

**Counting methods** (each over `packages/*/test features examples`, `*.ts`, `node_modules` and `lib` excluded, comment lines dropped), numbers at this HEAD:

```text
M1  grep -rnE "\.(stream|subscribe)\b|PubSub\.subscribe"           64 lines in 27 files
M2  grep -rnE "\b(events|authEvents)\.(stream|subscribe)\b"        60 lines in 25 files
M3  grep -rn  "startImmediately"                                   58 lines in 23 files
```

The union of M1, M2 and M3 is 122 distinct `file:line` locations in 32 files; every one of them is a site row or an excluded-hit row below. Cross-check: `bash .planning/phases/08-baseline-and-go-no-go-measurements/08-capture-sites-check.sh` (optional first argument: a path prefix; `SITES_DOC=<file>` points it at another copy of this table).

**Table conventions.** Id is `EVT-<area>-<n>` (area = package name, `features` or `examples`). The first column of the location cell is the subscription line; a capture whose subscribe/stream line and `startImmediately` line are separate grep hits is one row listing both `file:line` values. Mechanism is `subscribe`, `stream`, `scaffold:captureEvents` or `PubSub`. Asserts is `collect-then-assert`, `refute`, `count`, `ordering` or `bus behaviour` (stall, overflow, drop, stream-versus-subscribe semantics, type-level checks of the bus); `ordering` marks a row whose assertions rely on publish order, which Phase 9's recorder must keep. Status is `adopt` (Phase 9 moves it onto the recorder, EVT-02) or `exempt` (stays hand-written; Phase 9's guard, EVT-03, lists it).

**Site count:** 0

## Sites

| Id | file:line (related hit lines) | Mechanism | Asserts | Status | Reason |
|----|-------------------------------|-----------|---------|--------|--------|
| EVT-features-1 | `features/step-definitions/shared/EventCapture.ts:40`, `features/step-definitions/shared/EventCapture.ts:43` | scaffold:captureEvents | collect-then-assert | adopt | The scaffold itself: Phase 9 makes `captureEvents` re-export the recorder (EVT-02). Four Worlds call it today: AdminWorld, PasswordWorld, DomainWorld and OrganizationWorld (`grep -rln "captureEvents(" features/step-definitions`; `EventCapture.types.ts` only types it). The scaffold keeps `stream` plus `startImmediately`, which its header comment records as load-bearing for AdminWorld's un-polled Ref reads. |
| EVT-features-2 | `features/step-definitions/EventsSteps.ts:539`, `features/step-definitions/EventsSteps.ts:544` | subscribe | collect-then-assert | adopt | BEH-EA-097 roles step: takes one `RolesAssignedEvent` off `events.subscribe` and joins the fiber; collects for a later assertion, the bus is not the subject. |
| EVT-features-3 | `features/step-definitions/EventsSteps.ts:763`, `features/step-definitions/EventsSteps.ts:770` | stream | ordering | exempt | BEH-EA-102 "a consumer accesses `ev.stream` directly": the scenario's subject is the raw `stream` access (lazy until first pulled, hence `startImmediately`), and it asserts the order `auth.token.replay`, `auth.user.created`. Bus behaviour, not a capture a recorder should hide. |
| EVT-features-4 | `features/step-definitions/EventsSteps.ts:805`, `features/step-definitions/EventsSteps.ts:810` | stream | bus behaviour | exempt | BEH-EA-102 custom predicate over the raw stream on a forked, scoped fiber: the scenario demonstrates the raw `stream` API itself. |
| EVT-features-5 | `features/step-definitions/EventsWorld.ts:197`, `features/step-definitions/EventsWorld.ts:200` | subscribe | bus behaviour | exempt | `subscribeStalled`: a deliberately stalled subscriber over raw `subscribe` (takes one event and never catches up) to exercise the bus's overflow and drop handling. A recorder that drains would defeat it. |
| EVT-features-6 | `features/step-definitions/WebhooksSteps.ts:1069`, `features/step-definitions/WebhooksSteps.ts:1072` | stream | collect-then-assert | adopt | Collects the `action` of every `auth.admin.actionDenied` into a Ref for the "every webhooks operation is denied" assertion; the bus is not the subject. |
| EVT-core-1 | `packages/core/test/AccountErasure.test.ts:470` | subscribe | refute | adopt | Late-failure rollback: subscribes before a failing erasure, then publishes a sentinel and checks the first thing the subscriber is handed is the sentinel, so nothing leaked from the rolled-back transaction. The bus is the observer, not the subject. |
| EVT-core-2 | `packages/core/test/AuditLog.test.ts:887` | subscribe | collect-then-assert | adopt | bestEffort audit policy: reads the delivered `auth.user.created` back with `Stream.runHead` while the audit store is down; the subject is the audit policy, the subscription only collects. |
| EVT-core-3 | `packages/core/test/AuthEvents.test.ts:44`, `packages/core/test/AuthEvents.test.ts:45` | stream | ordering | exempt | Oracle: the recorder's own reference tests, exempt whatever the probe decides. BEH-EA-098/102 stream sees every published event, in publish order (`take(2)`). |
| EVT-core-4 | `packages/core/test/AuthEvents.test.ts:69`, `packages/core/test/AuthEvents.test.ts:70` | stream | bus behaviour | exempt | Oracle: the recorder's own reference tests, exempt whatever the probe decides. ALF-002 stuck subscriber (`runForEach(Effect.never)`): overflow is dropped and counted; needs an un-drained subscription. |
| EVT-core-5 | `packages/core/test/AuthEvents.test.ts:100`, `packages/core/test/AuthEvents.test.ts:104` | stream | bus behaviour | exempt | Oracle: the recorder's own reference tests, exempt whatever the probe decides. BEH-EA-099/104 the failing subscriber side: a failing subscriber must not affect another or the publisher. |
| EVT-core-6 | `packages/core/test/AuthEvents.test.ts:107`, `packages/core/test/AuthEvents.test.ts:112` | stream | bus behaviour | exempt | Oracle: the recorder's own reference tests, exempt whatever the probe decides. BEH-EA-099/104 the healthy subscriber side of the same test. |
| EVT-core-7 | `packages/core/test/AuthEvents.test.ts:367`, `packages/core/test/AuthEvents.test.ts:370` | subscribe | collect-then-assert | exempt | Oracle: the recorder's own reference tests, exempt whatever the probe decides. ESA-002 delivered event carries `eventId` and `occurredAt` equal to its AuditLog row. |
| EVT-core-8 | `packages/core/test/AuthEvents.test.ts:418`, `packages/core/test/AuthEvents.test.ts:421` | subscribe | collect-then-assert | exempt | Oracle: the recorder's own reference tests, exempt whatever the probe decides. correlation id carried on delivered events, in and outside a request. |
| EVT-core-9 | `packages/core/test/AuthEvents.test.ts:455`, `packages/core/test/AuthEvents.test.ts:458` | subscribe | ordering | exempt | Oracle: the recorder's own reference tests, exempt whatever the probe decides. correlation id on two delivered events, read by position (`delivered[0]`, `delivered[1]`). |
| EVT-core-10 | `packages/core/test/AuthEvents.test.ts:499`, `packages/core/test/AuthEvents.test.ts:502` | subscribe | ordering | exempt | Oracle: the recorder's own reference tests, exempt whatever the probe decides. tenant id on two delivered events, read by position. |
| EVT-core-11 | `packages/core/test/AuthEvents.test.ts:523`, `packages/core/test/AuthEvents.test.ts:526` | subscribe | ordering | exempt | Oracle: the recorder's own reference tests, exempt whatever the probe decides. trace id on two delivered events, read by position. |
| EVT-core-12 | `packages/core/test/AuthEvents.types.test.ts:64` | stream | bus behaviour | exempt | Type-level test that the raw `stream` is open (a field read needs a guard, `@ts-expect-error`); never subscribed at runtime (`void unguarded`). About the bus type surface, not a capture. |
| EVT-core-13 | `packages/core/test/AuthEvents.types.test.ts:69` | stream | bus behaviour | exempt | Type-level test, the guarded counterpart of the previous row (`AuthEvents.is` narrows the open stream); never subscribed at runtime. |
| EVT-core-14 | `packages/core/test/AuthEventsUnitOfWork.test.ts:41` | subscribe | bus behaviour | exempt | `observe` helper of the unit-of-work tests: which events the bus hands out after a failing body, ended with a sentinel. The subject is the transactional release of bus events, so the subscription is the bus under test. |
| EVT-core-15 | `packages/core/test/AuthEventsUnitOfWork.test.ts:161` | subscribe | bus behaviour | exempt | Bus copy is not released until the transaction commits (`droppedCount` 0, audit row inside the transaction, then `take(1)`); subject is the bus unit of work. |
| EVT-core-16 | `packages/core/test/MailDispatch.test.ts:40`, `packages/core/test/MailDispatch.test.ts:46` | stream | collect-then-assert | adopt | Collects `auth.mail.failed` payloads into a Ref for the failure-event assertion; the bus is not the subject. |
| EVT-core-17 | `packages/core/test/RateLimitBudget.test.ts:414`, `packages/core/test/RateLimitBudget.test.ts:419` | stream | collect-then-assert | adopt | Collects the first `auth.rateLimit.exceeded` (`take(1)`) and joins it. |
| EVT-core-18 | `packages/core/test/RateLimitBudget.test.ts:494`, `packages/core/test/RateLimitBudget.test.ts:499` | stream | collect-then-assert | adopt | Collects the first `auth.rateLimit.exceeded` (`take(1)`) for the revoke endpoint and joins it. |
| EVT-core-19 | `packages/core/test/Sessions.test.ts:927`, `packages/core/test/Sessions.test.ts:937` | stream | ordering | adopt | TIR-008: takes two events (`auth.session.reuse` then the family `auth.session.revoked`) and asserts their tags in that order; Phase 9's recorder must keep publish order here. |
| EVT-core-20 | `packages/core/test/Sessions.test.ts:1021`, `packages/core/test/Sessions.test.ts:1030` | stream | count | adopt | Concurrent replays of one tombstoned token: counts `auth.session.reuse` and family `auth.session.revoked` tags (exactly one each). |
| EVT-core-21 | `packages/core/test/Sessions.test.ts:1062`, `packages/core/test/Sessions.test.ts:1066` | stream | count | adopt | Counts `auth.session.superseded` events with a Ref counter. |
| EVT-core-22 | `packages/core/test/Sessions.test.ts:1114`, `packages/core/test/Sessions.test.ts:1120` | stream | collect-then-assert | adopt | `collecting` helper of the first describe block: every `auth.session.*` payload while a body runs; one subscription shared by eleven `collecting(...)` callers (the site is the helper, one row). Some callers compare whole event lists, so the recorder keeps publish order. |
| EVT-core-23 | `packages/core/test/Sessions.test.ts:1439`, `packages/core/test/Sessions.test.ts:1445` | stream | collect-then-assert | adopt | Collects `auth.session.revoked` payloads for the eviction assertion (compared as a list). |
| EVT-core-24 | `packages/core/test/Sessions.test.ts:1553`, `packages/core/test/Sessions.test.ts:1559` | stream | collect-then-assert | adopt | Second, separate `collecting` helper (RRS tests, `auth.session.*` payloads, one caller at line 1580); same shape as the previous helper row. |
| EVT-core-25 | `packages/core/test/Sessions.test.ts:1794`, `packages/core/test/Sessions.test.ts:1800` | stream | count | adopt | Collects `auth.session.expired` payloads and asserts exactly one with kind `idle`. |
| EVT-core-26 | `packages/core/test/Verification.test.ts:153`, `packages/core/test/Verification.test.ts:158` | stream | count | adopt | Collects two `auth.token.replay` events (`take(2)`) and asserts the count. |
| EVT-core-27 | `packages/core/test/Verification.test.ts:244`, `packages/core/test/Verification.test.ts:249` | stream | count | adopt | Concurrent redemption: collects one `auth.token.replay` (`take(1)`) and asserts the count. |
| EVT-core-28 | `packages/core/test/Verification.test.ts:520`, `packages/core/test/Verification.test.ts:525` | stream | count | adopt | `collectReplays(take)` helper (one caller, `collectReplays(1)` at line 664): `auth.token.replay` events for the redeem test, asserts the count. |
| EVT-core-29 | `packages/core/test/Verification.test.ts:690`, `packages/core/test/Verification.test.ts:695` | stream | collect-then-assert | adopt | Collects one `auth.token.replay` and asserts its `identifier`. |

## Excluded hits (not capture sites)

| file:line | Method | Why not a site |
|-----------|--------|----------------|
| `features/step-definitions/EventsSteps.ts:226` | M3 | `startImmediately` on the fork of a publisher fiber (the step publishes `CAPACITY + 10` events); a publisher, not a subscription. |
| `features/step-definitions/EventsSteps.ts:754` | M1 | `assert.equal(access, "ev.stream")`: a Gherkin parameter compared with a string; no `AuthEvents` access. |
| `features/step-definitions/EventsSteps.ts:797` | M1 | `assert.equal(stream, "ev.stream")`: same, a step parameter. |
| `features/step-definitions/EventsWorld.ts:157` | M1, M2 | The definition of a helper named `subscribe` (`Effect.fn("features.events.subscribe")`), which registers an `AuthEvents.on` layer; its capture happens through `handle`, and the file's stalled raw subscriber is EVT-features-5. |
| `features/step-definitions/ReactSteps.ts:329` | M1 | `registry.subscribe(AuthClientAtom.subjectAtom, ...)`: an atom-registry subscription, not `AuthEvents`. |
| `features/features/_guard/world-table.steps.test.ts:111` | M1 | A message template literal that mentions `.stream` and `.subscribe`; the guard test is itself the thing that flags inline subscriptions. |
| `packages/core/test/MailDispatch.test.ts:185` | M3 | `startImmediately` on the fork of `Scope.close(scope, Exit.void)` (the shutdown-drain test); not an `AuthEvents` subscription. |

## Reconciling 47, 58 and 59

(filled in Task 3)

## core/test and @awthaq/test

**Decision: `core/test` may use the recorder from `@awthaq/test`, through the relative-path precedent (`../../test/src/...`, as `packages/core/test/Verification.test.ts` already does for `TestEncryption.ts` and `TestSql.ts`). Every check held against 08-BASELINE.md.** `packages/core/test/AuthEvents.test.ts` stays exempt either way: it is the recorder's own oracle (rows EVT-core-3 to EVT-core-11).

**Probe shape (throwaway, never staged, deleted in the same task; run after the baseline so the comparison is against recorded numbers).**
- `packages/test/src/zzProbe.ts`: imports `AuthEvents` from `@awthaq/core`, exports an Effect that takes `AuthEvents.AuthEvents`, calls `events.subscribe`, forks `Stream.runForEach` into a Ref of event tags with `Effect.forkScoped(..., { startImmediately: true })`, returns the Ref.
- `packages/core/test/zzProbe.test.ts`: imports it by `../../test/src/zzProbe.ts`, builds `AuthEvents.layer` from `../src/AuthEvents.ts` (the source copy) over `AuditLog.layer` and `Persistence.memory`, publishes one `auth.user.created`, yields 20 times and asserts the Ref holds `["auth.user.created"]`. The probe module reads `@awthaq/core` from built `lib/`, so this also proves the string-keyed service `awthaq/core/AuthEvents` resolves across the `src` and `lib` copies.

**Results (logs under `$TMPDIR/awthaq-p8/probe-*.log`):**

| Check | Command | Exit | Probe result | Baseline (08-BASELINE.md) | Verdict |
|-------|---------|------|--------------|---------------------------|---------|
| tsc -b | `npx tsc -b tsconfig.json` | 0 | 0 `error TS`; the same single `warning TS377000` in `EventCapture.types.ts(30,6)`; `packages/test/lib/zzProbe.*` emitted (git-ignored build output) | 0 `error TS`, same warning | held |
| tests typecheck | `npx tsc -p tsconfig.test.json` | 0 | 0 `error TS`; the same two `warning TS377149` in `TestingHarnessSteps.ts` (851, 853); `--listFilesOnly` confirms both probe files are in the program | 0 `error TS`, same 2 warnings | held |
| probe test | `npx vitest run packages/core/test/zzProbe.test.ts` | 0 | Test Files 1 passed (1); Tests 1 passed (1) | n/a | passes |
| circular | `pnpm circular` | 0 | no findings | exit 0, no findings | held |
| workspace | `pnpm workspace:check` | 0 | `sync-workspace: 29 packages and 3 examples match every roster` | same line | held |
| knip | `pnpm knip` | 1 | `Unused files (165)`; filtered through `grep -v '^\.claude/' \| grep -v '^\.reports/' \| grep -v '^\.codex/'` prints only `$ knip`, `Unused files (165)` and the ELIFECYCLE line; 0 lines mention `packages/` or `zzProbe` | exit 1, `Unused files (165)`, nothing under `packages/` | held (the same untracked-directory rows only) |

No probe-only issue arose, so nothing had to be fixed in the probe. Clean-up: both probe files deleted, `npx tsc -b tsconfig.json` re-run (exit 0), `packages/test/lib/zzProbe.*` deleted, `find packages/test/lib -name 'zzProbe*'` prints nothing and `git status --short -- packages` prints nothing.

**Caveats for Phase 9 (recorder in `packages/test`):**
1. The recorder reads `@awthaq/core` from built `lib/` (the `@awthaq/test` package imports it through its package export, `./lib/index.js`), so `tsc -b` must have run before any core test that uses it; a stale `lib/` gives a stale recorder.
2. Anything keyed by class identity can differ between the `src` copy the core test builds and the `lib` copy the recorder imports: `instanceof` on a tagged error or Schema class, `===` on an event definition object. The recorder's typed filter therefore compares `_tag` or definition-name strings, never object identity. The service key is a string (`"awthaq/core/AuthEvents"`), which is why the probe resolved it.
3. The probe subscribed through `subscribe`, not `stream`; the lazy raw `stream` (needs `startImmediately`, see EVT-features-3) was not exercised through the `src`/`lib` split.

## Cross-check

(filled in Task 3)

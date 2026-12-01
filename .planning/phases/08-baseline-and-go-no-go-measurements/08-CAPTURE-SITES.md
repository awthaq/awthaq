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

## Excluded hits (not capture sites)

| file:line | Method | Why not a site |
|-----------|--------|----------------|
| `features/step-definitions/EventsSteps.ts:226` | M3 | `startImmediately` on the fork of a publisher fiber (the step publishes `CAPACITY + 10` events); a publisher, not a subscription. |
| `features/step-definitions/EventsSteps.ts:754` | M1 | `assert.equal(access, "ev.stream")`: a Gherkin parameter compared with a string; no `AuthEvents` access. |
| `features/step-definitions/EventsSteps.ts:797` | M1 | `assert.equal(stream, "ev.stream")`: same, a step parameter. |
| `features/step-definitions/EventsWorld.ts:157` | M1, M2 | The definition of a helper named `subscribe` (`Effect.fn("features.events.subscribe")`), which registers an `AuthEvents.on` layer; its capture happens through `handle`, and the file's stalled raw subscriber is EVT-features-5. |
| `features/step-definitions/ReactSteps.ts:329` | M1 | `registry.subscribe(AuthClientAtom.subjectAtom, ...)`: an atom-registry subscription, not `AuthEvents`. |
| `features/features/_guard/world-table.steps.test.ts:111` | M1 | A message template literal that mentions `.stream` and `.subscribe`; the guard test is itself the thing that flags inline subscriptions. |

## Reconciling 47, 58 and 59

(filled in Task 3)

## core/test and @awthaq/test

(filled in Task 2)

## Cross-check

(filled in Task 3)

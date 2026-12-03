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

**Site count:** 59 (42 adopt, 17 exempt). Exempt: 13 `core/test` bus-oracle and bus-behaviour rows (9 in `AuthEvents.test.ts`, 2 in `AuthEvents.types.test.ts`, 2 in `AuthEventsUnitOfWork.test.ts`), 3 `features/` bus-behaviour rows and the plugin-template row. 13 further hits are excluded hits, not sites (below).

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
| EVT-admin-1 | `packages/admin/test/Admin.test.ts:110`, `packages/admin/test/Admin.test.ts:115` | stream | collect-then-assert | adopt | Collects the first `auth.admin.impersonationDenied` (`take(1)`) and joins it. |
| EVT-admin-2 | `packages/admin/test/Admin.test.ts:289`, `packages/admin/test/Admin.test.ts:294` | stream | refute | adopt | Takes the first `auth.admin.impersonation*` event for a ghost target and asserts the fiber is still unresolved (`seen.pollUnsafe()` undefined) after the clock advances: no impersonation event was published. |
| EVT-admin-3 | `packages/admin/test/Admin.test.ts:322`, `packages/admin/test/Admin.test.ts:336` | stream | collect-then-assert | adopt | `collectStopped`: every `impersonationStopped` event from now on (session, `endedBy`, both parties) into a Ref, compared as a list. |
| EVT-admin-4 | `packages/admin/test/AdminAccounts.test.ts:136`, `packages/admin/test/AdminAccounts.test.ts:139` | stream | collect-then-assert | adopt | Helper that collects the admin test events (`adminTestEvents`) into a Ref returned to the caller. |
| EVT-admin-5 | `packages/admin/test/AdminGate.test.ts:314`, `packages/admin/test/AdminGate.test.ts:322` | stream | collect-then-assert | adopt | Collects `actionDenied` and `impersonationDenied` (action or operation names) into a Ref for the gate scenario. |
| EVT-admin-6 | `packages/admin/test/AdminGate.test.ts:395`, `packages/admin/test/AdminGate.test.ts:398` | stream | collect-then-assert | adopt | Collects `adminTestEvents` into a Ref for the gate matrix. |
| EVT-admin-7 | `packages/admin/test/AdminGate.test.ts:448`, `packages/admin/test/AdminGate.test.ts:451` | stream | collect-then-assert | adopt | Collects `adminTestEvents` into a Ref around a denied admin call. |
| EVT-admin-8 | `packages/admin/test/AdminGate.test.ts:486`, `packages/admin/test/AdminGate.test.ts:489` | stream | collect-then-assert | adopt | Collects `adminTestEvents` into a Ref around a session-issuing admin call. |
| EVT-admin-9 | `packages/admin/test/AdminUsers.test.ts:61`, `packages/admin/test/AdminUsers.test.ts:64` | stream | collect-then-assert | adopt | Helper that collects the admin test events into a Ref returned to the caller. |
| EVT-passkey-1 | `packages/passkey/test/PasskeyCeremony.test.ts:840`, `packages/passkey/test/PasskeyCeremony.test.ts:845` | stream | count | adopt | Collects the first `auth.passkey.counterAnomaly` (`take(1)`) and asserts one was published. |
| EVT-password-1 | `packages/password/test/Password.test.ts:253` | stream | ordering | adopt | Takes two `auth.user.signInFailed` events and asserts their reasons in order (`suspended`, `invalidCredentials`). The only fork in the M1/M2 sets with no `startImmediately` (it yields once with `Effect.yieldNow` instead), so the recorder must register before the first publish by construction. |
| EVT-password-2 | `packages/password/test/Password.test.ts:310`, `packages/password/test/Password.test.ts:315` | stream | collect-then-assert | adopt | Collects one `auth.user.signInFailed` (`take(1)`); the test joins it twice, once per sign-in attempt. |
| EVT-password-3 | `packages/password/test/Password.test.ts:345`, `packages/password/test/Password.test.ts:350` | stream | collect-then-assert | adopt | Collects one `auth.user.signInFailed` (`take(1)`) and inspects its payload. |
| EVT-password-4 | `packages/password/test/Password.test.ts:505`, `packages/password/test/Password.test.ts:510` | stream | ordering | adopt | Takes two `auth.session.issued` events and reads them by position (`fromSignUp`, `fromSignIn`). |
| EVT-password-5 | `packages/password/test/Password.test.ts:688`, `packages/password/test/Password.test.ts:695` | stream | collect-then-assert | adopt | Collects two events (`resetCompleted`, `session.revoked`) and finds each by `_tag`; order is not asserted. |
| EVT-password-6 | `packages/password/test/Password.test.ts:806`, `packages/password/test/Password.test.ts:817` | stream | collect-then-assert | adopt | Collects three events (`password.changed`, `session.revoked`, `session.issued`) and finds each by `_tag`; order is not asserted. |
| EVT-password-7 | `packages/password/test/PasswordChangeEmail.test.ts:113`, `packages/password/test/PasswordChangeEmail.test.ts:118` | subscribe | collect-then-assert | adopt | Collects every event tag into a Ref and asserts `auth.user.emailChanged` is among them (`assert.include`). |
| EVT-password-8 | `packages/password/test/PasswordChangeEmail.test.ts:149`, `packages/password/test/PasswordChangeEmail.test.ts:155` | subscribe | collect-then-assert | adopt | Collects every `AuthEvents.eventTags` event into a Ref and filters the revocations for the assertion. |
| EVT-password-9 | `packages/password/test/PasswordMail.test.ts:144`, `packages/password/test/PasswordMail.test.ts:149` | stream | collect-then-assert | adopt | Collects the first `auth.mail.failed` (`take(1)`) and serializes it to prove the payload is redacted. |
| EVT-saml-1 | `packages/saml/test/Saml.test.ts:539`, `packages/saml/test/Saml.test.ts:544` | stream | collect-then-assert | adopt | Collects `strategy|reason` of every `auth.user.signInFailed` into a Ref. |
| EVT-two-factor-1 | `packages/two-factor/test/TwoFactor.test.ts:608`, `packages/two-factor/test/TwoFactor.test.ts:613` | stream | collect-then-assert | adopt | Collects the first `auth.rateLimit.exceeded` (`take(1)`) after twenty confirm attempts and joins it. |
| EVT-two-factor-2 | `packages/two-factor/test/TwoFactor.test.ts:707` | subscribe | count | adopt | Subscribes inline (no fork), then pulls one `TwoFactorChallengeFailedEvent` with `take(1)` and asserts one was delivered; there is no `startImmediately` line because the subscription is pulled by the test fiber. |
| EVT-webhooks-1 | `packages/webhooks/test/WebhooksAdmin.test.ts:83`, `packages/webhooks/test/WebhooksAdmin.test.ts:86` | stream | collect-then-assert | adopt | Collects the `action` of every `auth.admin.actionDenied` into a Ref (the package-level twin of EVT-features-6). |
| EVT-examples-1 | `examples/plugin-template/test/Template.test.ts:346` | subscribe | collect-then-assert | exempt | The plugin template teaches the typed-subscriber idiom: `events.subscribe` narrowed by `typed.is` (the composition guard) is what the test demonstrates to plugin authors, so it stays a visible raw subscription rather than a recorder call. Revisit only if Phase 9 documents the recorder in the template. |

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
| `packages/password/test/PasswordCredential.test.ts:258` | M3 | `heldTo100ms` forks `Effect.exit(effect)` to prove a verify is still pending at +60 ms; a timing helper, no `AuthEvents`. |
| `packages/password/test/PasswordCredential.test.ts:323` | M3 | Forks `credential.verify(...)` for the constant-time (dummy hash) check; no `AuthEvents`. |
| `packages/password/test/PasswordCredential.test.ts:531` | M3 | Forks `hintsFor(...)` against a never-responding breach check to test its timeout; no `AuthEvents`. |
| `packages/password/test/PasswordCredential.test.ts:547` | M3 | Forks `hintsFor(...)` with `onUnavailable: "reject"` to test failing closed; no `AuthEvents`. |
| `packages/ports/test/PasswordHasherConcurrency.test.ts:50` | M3 | Forks `hasher.verify(...)` three times to measure hasher concurrency; non-event `startImmediately`. |
| `packages/webhooks/test/WebhookDelivery.test.ts:331` | M3 | Forks `WebhookDelivery.drainDue` to step the clock through a delivery attempt; the subject is delivery, not event capture. |

## Reconciling 47, 58 and 59

Numbers at HEAD `ff8be2e8`, all from the three methods above (non-comment lines only, over `packages/*/test features examples`). Every one of the 122 distinct hit locations is either one of the 109 `file:line` values inside the 59 site rows or one of the 13 excluded hits (109 + 13 = 122). A site is a subscription, not a grep line: 50 sites carry a second `startImmediately` line, 9 sites have none (they pull the stream inline or yield once instead), so the site count is neither M1 nor M3.

| Hit set | Lines | Files | In site rows | Excluded hits |
|---------|-------|-------|--------------|---------------|
| M1 `.stream` / `.subscribe` / `PubSub.subscribe` | 64 | 27 | 59, each the first line of one site | 5: `EventsSteps.ts:754`, `EventsSteps.ts:797`, `EventsWorld.ts:157`, `ReactSteps.ts:329`, `world-table.steps.test.ts:111` |
| M2 `events`/`authEvents` `.stream` / `.subscribe` | 60 | 25 | 59, the same 59 first lines | 1: `EventsWorld.ts:157` |
| M3 `startImmediately` | 58 | 23 | 50, each the second line of a site (never a first line) | 8: `EventsSteps.ts:226`, `MailDispatch.test.ts:185`, `PasswordCredential.test.ts` 258, 323, 531, 547, `PasswordHasherConcurrency.test.ts:50`, `WebhookDelivery.test.ts:331` |

**58 (the review: sites in 23 files).** Method: `startImmediately` lines. M3 today is 58 non-comment lines in 23 files, so the number and the file count reproduce exactly (64 lines in 23 files if comment lines are kept). But it is not a count of sites: 58 = 59 sites, minus the 9 sites with no `startImmediately` line, plus the 8 non-event `startImmediately` lines (publisher and timing forks in `EventsSteps.ts`, `MailDispatch.test.ts`, `PasswordCredential.test.ts`, `PasswordHasherConcurrency.test.ts`, `WebhookDelivery.test.ts`).

**59 (FEATURES: about 59 `startImmediately` occurrences in 22 files).** Method: `startImmediately` occurrences. Not reproduced: M3 is 58 lines in 23 files (64 lines with comments), so the review-era tree or the scope differed (tree growth, v1.0 Phase 7 added test files, and which comment lines were counted). The site count of this table is also 59, but that equality is a coincidence of two different quantities (subscriptions versus a grep line count) and is not a reconciliation: the two 59s share no composition. Neither is used as a requirement number.

**47 (ARCHITECTURE: `.stream`/`.subscribe` occurrences in tests, about 29 in 10 `core/test` files).** Method: `.stream`/`.subscribe` occurrences, nearest M1 (64 lines, 27 files) or M2 (60 lines, 25 files); `core/test` alone is M1 = 29 lines in 9 files today (the "about 29" reproduces, the 10 files do not). Of M1, 59 lines are sites and 5 are not (assertion strings on `"ev.stream"`, a function named `subscribe`, an atom-registry `registry.subscribe`, and a message template). Why 47 differs from today's counts: method (a different pattern and file filter), scope, and tree growth. 47 is not a site count: ARCHITECTURE's own figure includes the roughly 29 `core/test` lines, oracle files among them, while a site count is 59.

**Research hypotheses tested.**
- **A3** (47 = M2 60 minus the three bus-oracle core files): the arithmetic holds today, 60 minus 13 (9 + 2 + 2 lines in `AuthEvents.test.ts`, `AuthEventsUnitOfWork.test.ts`, `AuthEvents.types.test.ts`) is 47. It is a coincidence, not the method behind 47: by composition the 47 is 46 non-oracle site first lines plus 1 non-site (`EventsWorld.ts:157`, the helper named `subscribe`), and ARCHITECTURE's 47 includes the `core/test` lines this subtraction removes. The identity does not survive reclassifying either the definition line or an oracle row.
- **SUMMARY.md line 170** (59 `startImmediately` sites minus 11 in `AuthEvents.test.ts` and 1 in `ports/test/PasswordHasherConcurrency.test.ts` is 47): does not match today's counts. `AuthEvents.test.ts` holds 9 M3 lines (not 11) and M3 is 58, so 58 - 9 - 1 = 48.
- **PITFALLS, 63 files touching `.stream`/`.subscribe`/`PubSub`:** not reproduced; the pattern over the same test trees touches 28 files (32 with `packages/*/src`), so the old scope was wider.

**Settled number.** The site count is **59** (42 adopt, 17 exempt), defined by the CONTEXT rule and checked by `08-capture-sites-check.sh`. 47, 58 and 59 are the results of three different greps with three different scopes and none of them is a count of sites. Later phases say "every site marked adopt in the BASE-05 table" (EVT-02) and "every site marked exempt" (EVT-03), never a number.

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

`bash .planning/phases/08-baseline-and-go-no-go-measurements/08-capture-sites-check.sh` exits 0; its last line, verbatim:

```text
M1=64 M2=60 M3=58 sites=59 missing=0
```

It checks that every M1/M2/M3 `file:line` appears in this document as a whole token, that `**Site count:**` equals the number of `| EVT-` rows (59), and that every row naming `packages/core/test/AuthEvents.test.ts:` has status `exempt`. M1, M2 and M3 equal the plan's figures at 914ab1b0 (64 / 60 / 58): plan 08-02's one new test file (`OrganizationLiveGate.sql.test.ts`) contains no event capture, so no count difference arose.

**Mutation run.** A copy of this table with one hit-bearing row deleted, `grep -v '^| EVT-core-1 |' 08-CAPTURE-SITES.md > $TMPDIR/awthaq-p8/sites-mutant.md` (the row is `packages/core/test/AccountErasure.test.ts:470`), run as `SITES_DOC=$TMPDIR/awthaq-p8/sites-mutant.md bash .planning/phases/08-baseline-and-go-no-go-measurements/08-capture-sites-check.sh`:

```text
missing packages/core/test/AccountErasure.test.ts:470 (M1)
missing packages/core/test/AccountErasure.test.ts:470 (M2)
site count mismatch: declared '59' vs 58 '| EVT-' rows
M1=64 M2=60 M3=58 sites=58 missing=3
```

Exit code 1. The script names the unlisted hit and the count check fires as well; the real table still exits 0.

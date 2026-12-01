---
phase: 09-event-recorder
plan: 05
subsystem: testing
tags: [effect, authevents, recorder, password, passkey, saml, two-factor, webhooks]

requires:
  - phase: 09-event-recorder
    provides: "TestEvents.record (09-01): subscribe before return, immediate drain, waitFor/refute"
provides:
  - "EVT-password-1..9, EVT-passkey-1, EVT-saml-1, EVT-two-factor-1 and -2, EVT-webhooks-1 record through TestEvents.record"
  - "seven package test files with no .stream/.subscribe capture line and no yieldNow"
affects: [09-06 guard, spec revisions, phase close]

actuals:
  tokens: 7300
  tasks: 3
  commits: 3
plan_head_before: 6a7c6780dd8f89c9ab33884892edc74af0f2d9c0
plan_head_after: 1fdca10b58af3108170297aed13fd16300ce5c9e

tech-stack:
  added: []
  patterns:
    - "record(AuthEvents.is(tag)) at the old fork point; waitFor(tag) returns the narrowed event, so field reads need no _tag guard"
    - "join of take(n) becomes waitFor(() => true, { nth: n }) then a whole-recording read"

key-files:
  created: []
  modified:
    - packages/password/test/PasswordMail.test.ts
    - packages/password/test/Password.test.ts
    - packages/password/test/PasswordChangeEmail.test.ts
    - packages/passkey/test/PasskeyCeremony.test.ts
    - packages/saml/test/Saml.test.ts
    - packages/two-factor/test/TwoFactor.test.ts
    - packages/webhooks/test/WebhooksAdmin.test.ts

key-decisions:
  - "Cases that read a typed recording (EVT-password-2, -3, EVT-two-factor-1) assert fields straight off the narrowed event; the old `if (event?._tag === ...)` guards are dropped, so a wrong tag now fails instead of skipping its field checks"

requirements-completed: [EVT-02]

coverage:
  - id: D1
    description: "14 package rows (EVT-password-1..9, EVT-passkey-1, EVT-saml-1, EVT-two-factor-1, -2, EVT-webhooks-1) record through TestEvents.record"
    requirement: EVT-02
    verification:
      - kind: unit
        ref: "npx tsc -b tsconfig.json && npx vitest run <the seven files> (255 passed, same per-file counts as before)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Orderings, counts and redaction checks keep a non-empty subject read from the recording"
    requirement: EVT-02
    verification:
      - kind: other
        ref: "grep gates: [\"suspended\", \"invalidCredentials\"] 1, verify-email include 1, nth: 3 1, yieldNow 0, .stream/.subscribe 0 in all seven files"
        status: pass
    human_judgment: false

duration: 3min
completed: 2026-12-02
status: complete
---

# Phase 9 Plan 05: Package adoption of the event recorder Summary

**The password, passkey, saml, two-factor and webhooks tests record `AuthEvents` through `TestEvents.record`: all 14 BASE-05 package rows moved, every test kept, per-file counts identical before and after.**

## Accomplishments

- Tracer (EVT-password-9): `PasswordMail.test.ts` records `auth.mail.failed` before `signUp`, `waitFor` returns the event, and the redaction check still serializes `[failed]` and finds `verify-email` before asserting the email is absent.
- EVT-password-1..8: forks, Refs and `take(n)` joins replaced; `nth: 2`/`3` where the old `take(n)` waited; counts read from the whole recording; the single `Effect.yieldNow` of EVT-password-1 deleted; the `["suspended", "invalidCredentials"]` publish-order assertion and the positional `[fromSignUp, fromSignIn]` reads kept.
- EVT-passkey-1, EVT-saml-1, EVT-two-factor-1 and -2, EVT-webhooks-1: same treatment; the eight webhook actions are still compared in call order and both Saml `TestClock.adjust` turns are kept; the `auth.rateLimit.exceeded` event is still serialized from the event `waitFor` returned.
- `Fiber`, `Stream`, `Ref` imports removed only where nothing else used them (`Ref` stays in `TwoFactor.test.ts` for `sessionOutage`).

## Per-file test counts (before = after)

| File | Tests |
| --- | --- |
| password/PasswordMail | 5 |
| password/Password | 42 |
| password/PasswordChangeEmail | 12 |
| passkey/PasskeyCeremony | 116 |
| saml/Saml | 38 |
| two-factor/TwoFactor | 26 |
| webhooks/WebhooksAdmin | 16 |
| **Total** | **255** (combined run, 7 files) |

## Task Commits

1. Task 1 (tracer): `964a9b57` test(09-05): PasswordMail records auth.mail.failed through TestEvents
2. Task 2: `78278c1e` test(09-05): Password and PasswordChangeEmail record through TestEvents
3. Task 3: `1fdca10b` test(09-05): passkey, saml, two-factor and webhooks record through TestEvents

## BASE-05 correction

EVT-password-2 joins once (a `take(1)` fork and one `Fiber.join`), not twice as the BASE-05 table says; EVT-password-3 is the same shape.

## Findings

- No "exactly n" count assertion found an (n+1)th event: EVT-password-2, -3, -4, -5, -6 and EVT-passkey-1 pass with their length assertions over the whole recording, so nothing was sliced.
- No Postgres was used; every run is in-memory.

## Deviations from Plan

**1. Minor, no behavior impact.**
- EVT-saml-1 reads through a local `seen = Effect.map(recording.events, ...)` that both read points call, instead of repeating the map inline. The two `deepStrictEqual`/`include` assertions and both `TestClock.adjust` turns are unchanged.
- EVT-password-2, -3 and EVT-two-factor-1 read fields directly off the narrowed event (see key decisions); the assertions are the same or stronger.

**Total deviations:** 0 auto-fixed, 2 minor adaptations. **Impact:** none.

## Verification

- `npx tsc -b tsconfig.json`: 0 `error TS` (only the baseline `TS377000` warning); `npx tsc -p tsconfig.test.json`: 0 `error TS`.
- Combined vitest run over the seven files: 7 files, 255 passed.
- `pnpm lint`: no row under the seven packages' `test/` directories.
- Task acceptance greps: `.stream|.subscribe` 0 in all seven files; `TestEvents.record` in PasswordMail 1; `assert.include(serialized, "verify-email")` 1; `yieldNow` in Password.test.ts 0; `["suspended", "invalidCredentials"]` 1; `nth: 3` 1; `TestClock.adjust` 2 in each of Saml and WebhooksAdmin.

## Known Stubs

None.

## Threat Flags

None. Test-only changes; T-09-10 (redaction subjects are the events `waitFor` returned), T-09-19 (counts before/after, `nth` equals the old `take(n)`), T-09-20 (`tsc -b` before every vitest) and T-09-21 (explicit-path staging) mitigated as planned.

## Self-Check: PASSED

- All seven files present and modified; commits `964a9b57`, `78278c1e`, `1fdca10b` are ancestors of HEAD.

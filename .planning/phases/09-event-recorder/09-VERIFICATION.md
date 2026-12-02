---
phase: 09-event-recorder
verified: 2026-12-02T02:45:00Z
status: passed
score: 11/11 must-haves verified
covered_files:
  - ".planning/phases/09-event-recorder/09-01-PLAN.md"
  - ".planning/phases/09-event-recorder/09-01-SUMMARY.md"
  - ".planning/phases/09-event-recorder/09-02-PLAN.md"
  - ".planning/phases/09-event-recorder/09-02-SUMMARY.md"
  - ".planning/phases/09-event-recorder/09-03-PLAN.md"
  - ".planning/phases/09-event-recorder/09-03-SUMMARY.md"
  - ".planning/phases/09-event-recorder/09-04-PLAN.md"
  - ".planning/phases/09-event-recorder/09-04-SUMMARY.md"
  - ".planning/phases/09-event-recorder/09-05-PLAN.md"
  - ".planning/phases/09-event-recorder/09-05-SUMMARY.md"
  - ".planning/phases/09-event-recorder/09-06-PLAN.md"
  - ".planning/phases/09-event-recorder/09-06-SUMMARY.md"
  - "features/step-definitions/AdminWorld.ts"
  - "packages/test/src/TestEvents.ts"
  - "packages/test/src/index.ts"
  - "packages/test/src/internal/recording.ts"
  - "packages/test/test/TestEvents.guard.test.ts"
  - "packages/test/test/TestEvents.test.ts"
covered_digest: "v4:sha256:ab9aaabcba343aad5d26055d6747aaa4209ec111a48033e1452ba46cea4abd6b"
behavior_unverified: 0
overrides_applied: 0
re_verification: false
advisory:
  - finding: "EXEMPT holds entries with no BASE-05 row: EventComposition.test.ts (1), RedactionGuard.ts (1), and the recorder's own TestEvents.ts (1) and internal/recording.ts (1); counts for AuthEvents.test.ts (18), EventsSteps.ts (2), Template.test.ts (2) differ from the plan's nine-entry list"
    category: other
    reason: "The guard was widened by review fixes WR-01/WR-02 (token scan, `.on`/`.onBatch`, packages/test/src in scope), which BASE-05's grep never censused. Each added entry carries a reason comment and is pinned by exact count; none is a read-back capture a recorder could replace"
    evidence_status: "reasons in the EXEMPT comments; 09-REVIEW-DISPOSITION.md 0 open"
---

# Phase 9: Event recorder Verification Report

**Phase Goal:** Test authors capture `AuthEvents` through one recorder in `@awthaq/test`, so the subscribe-timing guarantee lives once and every hand-written capture that can adopt it does.
**Verified:** 2026-12-02
**Status:** passed
**Re-verification:** No, initial verification (against HEAD after the code review and its fixes, not the SUMMARYs)

## Goal Achievement

### Observable Truths (ROADMAP success criteria, then plan truths)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | SC1: one recorder beside `TestMailbox`, subscribed before it returns, typed filter, awaited `waitFor`/`refute` on real-clock deadlines, zero-dropped-events check | VERIFIED | `packages/test/src/TestEvents.ts`: `yield* bus.subscribe` before return, drain `forkScoped({ startImmediately: true })`, three `record` overloads (type-guard filter narrows `Recording<E>`), `reads` from `internal/recording.ts` using `setTimeout` timers (4 s default, 50 ms refute window), finalizer compares `bus.droppedCount` and dies naming the count. `index.ts:15` exports `TestEvents` beside `TestMailbox`. Changeset `@awthaq/test: minor`, README bullet present. `TestEvents.test.ts` 17 pass |
| 2 | SC2: every BASE-05 "adopt" site uses the recorder; `EventCapture.ts` removed or re-exports; exempt sites stay hand-written | VERIFIED | `features/step-definitions/shared/EventCapture.ts` is gone and nothing under `packages`/`features`/`examples` references `EventCapture` or `captureEvents`. All adopt files import/use `TestEvents` (4 Worlds, `EventsSteps`/`WebhooksSteps`, 6 core, 4 admin, 3 password, passkey, saml, two-factor, webhooks). `rg` for `.stream`/`.subscribe`/`fromPubSub` across test trees leaves only exempt files (AuthEvents*.test.ts, EventsSteps/EventsWorld, Template.test.ts, TestEvents.test.ts, recorder internals, RedactionGuard). `AuthEvents.test.ts`, `.types.test.ts`, `AuthEventsUnitOfWork.test.ts` unchanged vs `dc9fd718` |
| 3 | SC3: guard fails on a new hand-written capture outside the exempt list; a test pins subscribe-timing and goes red under a recorded mutation | VERIFIED | `TestEvents.guard.test.ts` passes (token scan, exact-count `EXEMPT`, stale-entry check, synthetic edge cases). Re-ran mutations myself, restored with `git diff --exit-code` clean: M1 (`bus.stream` + plain `forkScoped`) turns race test A "an event published right after record returns is recorded" red plus nine others; M2 (plain `forkScoped` only) turns "a read straight after a publish already holds the event" red. A `bus.stream`-only mutant leaves `startImmediately` and stays green, as the plan's M1/M2 definition predicts |
| 4 | SC4: AdminWorld scenarios pass unedited three runs in a row; ADR-EA-054 revised to name the recorder | VERIFIED | Ran `27-admin-impersonation.steps.test.ts` three times: 37 passed each, `apps=0 sqlClients=0`. `git diff --exit-code dc9fd718 -- AdminSteps.ts 27-admin-impersonation.feature` exit 0. ADR-EA-054 Revision 1.1, Change History 1.1 entry, decisions 2 and 4 name `TestEvents` |
| 5 | 09-01: nth, deadline texts, `refute` beyond, dropped-events finalizer, typed narrowing, `TestMailbox` on shared `reads` | VERIFIED | Covered by `TestEvents.test.ts` (17) and `TestMailbox.test.ts`, 33 passed across the three recorder test files. `TestMailbox` builds on `reads` (`internal/recording.ts`) |
| 6 | 09-01: failure texts never carry a payload; dropped-events check not skippable; no mutant left in the tree | VERIFIED | `describe` names tags or "a predicate"; finalizer has no catch/ignore; `git diff -- packages/test/src/TestEvents.ts` clean after my mutation runs |
| 7 | 09-02: four Worlds record via `TestEvents.record` in `Layer.effectDiscard`; type pin and world-table guard retargeted | VERIFIED | `AdminWorld`/`PasswordWorld`/`DomainWorld`/`OrganizationWorld` and `EventCapture.types.ts`, `world-table.steps.test.ts` all reference `TestEvents`; bdd 40 files/1581 passed per orchestrator gate |
| 8 | 09-03/04/05: adopted core, admin, password, passkey, saml, two-factor, webhooks sites keep counts/orderings/refutes; test counts unchanged | VERIFIED | Re-ran Sessions, Verification, `packages/admin/test`, Password, two-factor, WebhooksAdmin, Saml, PasskeyCeremony: 32 files, 705 passed. Admin absence checks keep `TestClock.adjust` then `recording.refute` (`Admin.test.ts:115-116`, `287-288`). No 20-turn yield loops remain in `Sessions.test.ts` |
| 9 | 09-06: guard exact counts, stale entries, ordering, sorted offenders | VERIFIED | Guard test passes. The count list is the post-review twelve entries (superseding the plan's nine), each with a reason comment; see Advisory |
| 10 | 09-06: no BEH-EA-359 invented; spec revisions consistent; strict spec verify passes | VERIFIED | `rg BEH-EA-359 spec/` finds nothing; recorder specified under BEH-EA-354 (`25-testing-harness.md` Revision history through 1.19). `bash spec/scripts/verify-traceability.sh --strict`: PASS 32, FAIL 0 |
| 11 | 09-06: no production `src` change outside `packages/test/src`; gates match baseline | VERIFIED | `git diff --name-only dc9fd718 HEAD -- 'packages/*/src' ':(exclude)packages/test/src'` is empty. Orchestrator gates: build 0, unit 6781 passed / 2 expected fail / 29 skipped, bdd 1581 passed / 44 skipped, spec strict PASS |

**Score:** 11/11 truths verified (0 present, behavior-unverified). The behavior-dependent truths (subscribe-timing, drop check, throwing `keep`) each have a passing behavioral test, and the two timing tests were shown red under their mutants in this verification.

### Required Artifacts

| Artifact | Status | Details |
|----------|--------|---------|
| `packages/test/src/TestEvents.ts` | VERIFIED | Substantive, exported, used by 25+ test files |
| `packages/test/src/internal/recording.ts` | VERIFIED | `reads` shared with `TestMailbox` |
| `packages/test/test/TestEvents.test.ts` | VERIFIED | race tests, reads, texts, finalizer |
| `packages/test/test/TestEvents.guard.test.ts` | VERIFIED | EXEMPT, scan, synthetic cases |
| `.changeset/test-events-recorder.md` | VERIFIED | `"@awthaq/test": minor` |
| `spec/decisions/054-...md`, `spec/behaviors/25-testing-harness.md`, `spec/traceability.md` | VERIFIED | revised, strict verify passes |

### Key Link Verification

| From | To | Status |
|------|----|--------|
| `index.ts` -> `TestEvents.ts` (`export * as TestEvents`) | WIRED |
| Worlds -> `TestEvents.record(` (`AdminWorld` keeps `AuthEvents.is(worldEvents)`) | WIRED |
| `Sessions`/`Verification`/other core tests -> relative `../../test/src/TestEvents.ts` | WIRED |
| Guard `EXEMPT` -> exact-count files | WIRED (passes at HEAD) |

### Requirements Coverage

| Requirement | Source Plans | Status | Evidence |
|-------------|--------------|--------|----------|
| EVT-01 | 09-01 | SATISFIED | Truth 1, 5, 6 |
| EVT-02 | 09-02, 03, 04, 05 | SATISFIED | Truth 2, 7, 8 |
| EVT-03 | 09-01, 09-06 | SATISFIED | Truth 3, 9 |
| EVT-04 | 09-02, 09-06 | SATISFIED | Truth 4, 10 |

All four IDs appear in the plans' `requirements` frontmatter and in REQUIREMENTS.md (checked, traceability rows Phase 9 / Complete). No orphaned requirement maps to Phase 9.

### Anti-Patterns Found

None blocking. No TBD/FIXME/XXX in the recorder or guard. The only `.subscribe` left outside a test oracle is `RedactionGuard.ts:249`, judged below.

### Advisory (not blocking, no human item raised)

1. **RedactionGuard.layerEvents stays hand-written, EXEMPT with a reason.** It subscribes and forks a drain that pushes each event into the redaction inspector and reads nothing back. The recorder is a read-back API with no push hook, and the site was never in the BASE-05 table (the census covered test trees only). I judge that consistent with "every hand-written capture that can adopt it does": there is no `events`/`waitFor`/`refute` read to move onto the recorder. Residual note: its drain uses plain `forkScoped` (not `startImmediately`), so a read of the inspector straight after a publish has the lag the recorder was built to remove. That is pre-existing, outside this phase's table, and `recording.events` could replace it only by changing when inspection happens. A follow-up could add a recorder tap if that lag ever bites.
2. **EXEMPT grew beyond the plan's nine** (now twelve): `EventComposition.test.ts` (C6 tests the `typed(...).on` sugar itself), `RedactionGuard.ts`, and the recorder's own two source files; counts for three files moved because the review widened the scan. None has a BASE-05 row, so strictly the 09-06 prohibition ("no file added without a BASE-05 row or excluded-hit reason") is bent. I accept it: each entry has a reason, is count-pinned, none hides an adoptable capture, and `09-REVIEW-DISPOSITION.md` shows 0 open.
3. **Plan/summary drift from review fixes:** `TestMailbox.test.ts` and `TestAuthApp.test.ts` were edited after the plan (BEH-EA-359 comments re-cited to 354, one new `nth` test), though 09-01 said they would not be edited. The edit is benign (no id invented, no behavior weakened). 09-06-SUMMARY's nine-entry line rule is superseded by the token scan.

### Human Verification Required

None.

### Gaps Summary

No gaps. The recorder exists, is wired, is behaviorally pinned (mutations M1 and M2 red as recorded, re-run here), every adopt site moved, the guard enforces it, and the AdminWorld scenarios pass unedited three times.

---

_Verified: 2026-12-02_
_Verifier: Claude (gsd-verifier)_

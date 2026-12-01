# Phase 9: Event recorder - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-01
**Phase:** 9-Event recorder
**Areas discussed:** Recorder contract

---

## Recorder contract

| Option | Description | Selected |
|--------|-------------|----------|
| Accept all | Q1 `TestEvents.record(keep?)` scoped Effect returning a `Recording` (`events`, `waitFor`, `refute`); Q2 continuous `subscribe` + `startImmediately` drain, adoption swaps construction only, AdminWorld reads unchanged; Q3 automatic dropped-events check at scope close | ✓ |
| Change Q1 | Provided by `TestAuth.layer` like the mailbox, or a layer-only `Recorder` service | |
| Change Q2 | Migrate every immediate read to `waitFor` now, or drain on read (needs a `src` change) | |
| Change Q3 | An explicit `assertNoDrops` call per site | |

**User's choice:** Accept all
**Notes:** None.

---

## Decided autonomously

[auto] [Recorder] — Q: "What form does the typed filter take?" → Selected: "A type-guard predicate (for example `AuthEvents.is([...tags])`), default all; `_tag` strings, never object identity" (reversible technical — decided autonomously: one parameter)
[auto] [Recorder] — Q: "What do failure texts say?" → Selected: "As `TestMailbox`: match description and counts, never a payload" (reversible technical — decided autonomously: message strings)
[auto] [Adoption] — Q: "What happens to `EventCapture.ts`?" → Selected: "Removed; Worlds build the recorder directly; `EventCapture.types.ts` pin retargeted" (reversible technical — decided autonomously: test files only)
[auto] [Adoption] — Q: "How does `core/test` reach the recorder?" → Selected: "Relative path `../../test/src/TestEvents.ts`" (reversible technical — decided autonomously: import paths)
[auto] [Adoption] — Q: "In what order is the work done?" → Selected: "Recorder and race tests, then adoption by area, then the guard" (reversible technical — decided autonomously: plan ordering)
[auto] [Guard] — Q: "How does EVT-03's guard work?" → Selected: "A census test with an in-code exempt list (file to expected hit count, BASE-05 reason)" (reversible technical — decided autonomously: one test file)
[auto] [Guard] — Q: "How is the subscribe-timing guarantee pinned?" → Selected: "Two race tests, recorded red under a plain-fork mutation" (reversible technical — decided autonomously: test only)
[auto] [Docs] — Q: "How is ADR-EA-054 revised?" → Selected: "Revision 1.1 plus Change History; decision 2 names `TestEvents`; BEH-EA-354/359 checked" (reversible technical — decided autonomously: spec text)

## Claude's Discretion

All other implementation choices (plan split, file names, helper internals) under the standing rule: the cleanest end state, complexity accepted.

## Deferred Ideas

None.

# Phase 14: Credentials one-call resolution (droppable) - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-03
**Phase:** 14-credentials-one-call-resolution-droppable
**Areas discussed:** Scope, One-call user read (RES-03)

---

## Scope

| Option | Description | Selected |
|--------|-------------|----------|
| All of RES-01..04 (Recommended) | Matches the standing "cleanest solution, complexity accepted" rule; RES-01 lands first with its own changeset and spec note; cut order RES-02..04 first | ✓ |
| RES-01 only | Fixes the outage-as-signed-out bug alone; RES-02..04 move to the follow-up list | |

**User's choice:** All of RES-01..04 (Recommended)
**Notes:** None.

## One-call user read (RES-03)

| Option | Description | Selected |
|--------|-------------|----------|
| Per-call flag, resolver gets facts (Recommended) | `credentials.resolve(...)` option asks for the user; one concurrent `findById`; `PrincipalResolver.resolve(session, facts?)` additive; `PrincipalResolverWithUserFactsLive` reads facts | ✓ |
| Credentials always reads the user | Result always carries the user; adds a read to every HTTP request | |
| Separate resolveWithUser method | `resolve` untouched; a second entry point to keep in step | |

**User's choice:** Per-call flag, resolver gets facts (Recommended)
**Notes:** None.

## Decided autonomously

[auto] [RES-01] — Q: "How does getSession tell a missing user from an outage?" → Selected: "UserNotFound catch to Option.none(); StoreUnavailable propagates; flip the held it.fails in the fix commit" (reversible technical — decided autonomously: one expression in web plus its existing acceptance test)
[auto] [RES-01] — Q: "Changeset and spec note?" → Selected: "patch changeset for @awthaq/web and a BEH-EA-185 note" (reversible technical — decided autonomously: doc and changeset text)
[auto] [RES-02] — Q: "Where does the one rotation rule live?" → Selected: "the shared resolution engine, Resolution.ts; verify-time delivery kept for the session that resolves" (reversible technical — decided autonomously: internal module behind Credentials.ts)
[auto] [RES-02] — Q: "How is it pinned?" → Selected: "one test per path (HTTP, web) plus a verify-time delivery case" (reversible technical — decided autonomously: test layout)
[auto] [RES-04] — Q: "Changeset levels?" → Selected: "minor for @awthaq/server, patch for @awthaq/web" (reversible technical — decided autonomously: changeset text)
[auto] [All] — Q: "Branch?" → Selected: "gsd/phase-14 stacked on gsd/phase-13" (reversible technical — decided autonomously: standing branch policy)

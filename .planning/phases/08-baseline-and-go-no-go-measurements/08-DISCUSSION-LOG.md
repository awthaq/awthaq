# Phase 8: Baseline and go/no-go measurements - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-01
**Phase:** 8-Baseline and go/no-go measurements
**Areas discussed:** Go/no-go rule for the organization-delete race (BASE-02), Lock order for the live-organization gate (BASE-07)

---

## Go/no-go rule for the organization-delete race (BASE-02)

| Option | Description | Selected |
|--------|-------------|----------|
| Accept recommended | Red = an orphan member or team row (or a create that succeeded for a deleted organization), OR a deadlock or StoreUnavailable during the race, since LIVE-03 requires zero of those. Either kind red means the gate covers every child kind. | ✓ |
| Orphans only | Only an orphan row counts as red. A deadlock or StoreUnavailable is recorded as a separate finding and does not by itself start LIVE-01/03. | |
| Discuss deeper | Go through this rule question by question. | |

**User's choice:** Accept recommended
**Notes:** None.

---

## Lock order for the live-organization gate (BASE-07)

| Option | Description | Selected |
|--------|-------------|----------|
| Accept recommended | Gate first (shared for child writes, exclusive for delete), then the claim lock, then the per-store locks, all in one transaction. Delete and every write meet at the gate first, and delete never needs to know a store's key. | ✓ |
| Gate last | Per-store and claim locks first, gate just before the insert. Shorter exclusive hold, but delete must take every child store's lock first, and the order reverses the v1.0 claim sequence. | |
| Discuss deeper | Go through the lock-order design question by question. | |

**User's choice:** Accept recommended
**Notes:** None.

---

## Decided autonomously

[auto] [Red tests] — Q: "How is a red measurement test held until its fix lands?" → Selected: "As an expected failure (`it.effect.fails`) naming LIVE-03 or RES-01, following `PluginMigrations.test.ts`; a green outcome stays as a plain regression pin" (reversible technical — decided autonomously: one test modifier, flipped in its own commit by the fixing phase)
[auto] [Red tests] — Q: "When are the go/no-go rules written?" → Selected: "In their own commit before the measurement tests run; outcomes in a later commit" (reversible technical — decided autonomously: ordering of documents only)
[auto] [Red tests] — Q: "Which child kinds does BASE-02 race?" → Selected: "Member-create and team-create, as BASE-02 states; Phase 11 extends to every gated kind" (reversible technical — decided autonomously: adding race cases later is additive)
[auto] [Red tests] — Q: "What does the BASE-03 test model?" → Selected: "A whole-store `Users` outage; rejection is green, `undefined` is red; a companion case pins a missing user as `undefined`" (reversible technical — decided autonomously: test-only)
[auto] [Baseline] — Q: "Should `scripts/test-pg.sh` default to Debian `postgres:16`?" → Selected: "Yes, in its own commit after the baseline is captured on the untouched tree" (reversible technical — decided autonomously: one word in one script)
[auto] [Baseline] — Q: "What does the baseline record?" → Selected: "The v1.0 `06-BASELINE.md` table plus test counts, coverage floors and `pnpm test:pg` on Debian `postgres:16`" (reversible technical — decided autonomously: a document)
[auto] [Censuses] — Q: "Where do the BASE-04 census and BASE-05 site table live?" → Selected: "Markdown tables in the phase directory with a stable id and `file:line` per row" (reversible technical — decided autonomously: documents, converted later)
[auto] [Censuses] — Q: "What counts as one event-capture site?" → Selected: "One subscription to `AuthEvents` in test code that collects events for a later assertion; the 47/58/59 methods are reconciled against it" (reversible technical — decided autonomously: a census rule)
[auto] [Censuses] — Q: "May `core/test` use the recorder from `@awthaq/test`?" → Selected: "Yes through the relative-path precedent if a probe keeps the gates at baseline; otherwise exempt; `AuthEvents.test.ts` exempt either way" (reversible technical — decided autonomously: row classifications before Phase 9 acts)
[auto] [Collation] — Q: "What form does the BASE-06 measurement take?" → Selected: "A one-off SQL file in the phase directory, output recorded beside JS code-unit order; no permanent pin" (reversible technical — decided autonomously: a script and a document)
[auto] [Lock order] — Q: "Where does the ADR-EA-041 draft live?" → Selected: "In the phase directory; Phase 11 applies it once" (reversible technical — decided autonomously: a draft file)
[auto] [Lock order] — Q: "What is the gate's lock key?" → Selected: "A per-organization key in the `<scope>:org:<id>` convention, distinct from every existing key; exact string chosen in the draft" (reversible technical — decided autonomously: an internal constant, pre-1.0)

## Claude's Discretion

All other implementation choices (plan split, file names, harness details) under the standing rule: the cleanest end state, complexity accepted.

## Deferred Ideas

- The C5 tenancy pin matrix stays in Phase 12 (TEN-01).

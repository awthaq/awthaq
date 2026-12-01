---
gsd_state_version: "1.0"
milestone: v1.1
milestone_name: Architecture Deepening, batch 4
current_phase: 08
current_phase_name: Baseline and go/no-go measurements
status: verifying
stopped_at: Completed 08-07-PLAN.md
last_updated: "2026-12-01T22:17:39.897Z"
last_activity: 2026-12-01
last_activity_desc: Phase 08 execution started
state_head: f7447fee08de40c1d1f99609cfbc9473d0e8bbe0
progress:
  total_phases: 7
  completed_phases: 0
  total_plans: 7
  completed_plans: 7
  percent: 0
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-01)

**Core value:** Composition is checked by the compiler: a missing plugin, port or duplicate slot is a compile error, not a runtime surprise.
**Current focus:** Phase 08 — Baseline and go/no-go measurements

## Current Position

Phase: 08 (Baseline and go/no-go measurements) — EXECUTING
Plan: 7 of 7
Status: Phase complete — ready for verification
Last activity: 2026-12-01 — Phase 08 execution started

Progress: [░░░░░░░░░░] 0%

## Performance Metrics

**Velocity:**
- Total plans completed: 0 (v1.1); v1.0 closed at 52 plans over 7 phases
- Average duration: -
- Total execution time: 0.0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**
- Last 5 plans: -
- Trend: -

*Updated after each plan completion*
**Per-Plan Metrics:**

| Plan | Duration | Tasks | Files |
|------|----------|-------|-------|
| Phase 08 P01 | 25min | 3 tasks | 1 files |
| Phase 08 P02 | 10 min | 3 tasks | 2 files |
| Phase 08 P04 | 28 min | 3 tasks | 2 files |
| Phase 08 P05 | 40 min | 3 tasks | 2 files |
| Phase 08 P06 | 20 min | 2 tasks | 5 files |
| Phase 08 P03 | 8 min | 2 tasks | 2 files |
| Phase 08 P07 | 25 min | 3 tasks | 2 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table; the six taken on 2026-12-01 are in REQUIREMENTS.md "Decisions taken".
Recent decisions affecting current work:

- [Roadmap]: Seven phases in the SUMMARY.md reconciled order: baseline (8), event recorder (9), DomainClaims (10), live-org gate (11), tenancy catalogue (12), declared order (13), Credentials (14, droppable)
- [Roadmap]: Phase 8 fixes every go/no-go rule before measuring: BASE-02 gates Phase 11 (LIVE-05 shrink), BASE-03 gates RES-01, BASE-04/05 settle the listing and capture-site counts
- [Roadmap]: RES-01 lands even if RES-02..04 are dropped; cut order if scope shrinks is RES-02..04 first
- [Roadmap]: Phases run sequentially in one checkout (`workflow.use_worktrees=false`); Phases 10, 11, 13 share files; each SQL phase (10, 11, 12, 13) is its own PR with a CI Postgres confirmation
- [Decided 2026-12-01]: claim table keeps `UNIQUE(domain, protocol)`; gate lock shared for writers and exclusive for delete; suspension takes no gate lock; `COLLATE "C"` stays locked out; web propagates `StoreUnavailable`; web's rotation rule everywhere
- [Phase 08]: scripts/test-pg.sh will default to Debian postgres:16 with --shm-size=1g (plan 08-07)
- [Phase 08]: BASE-02 red on both cases (member-create and team-create orphan after organization delete): LIVE-01/03 start, Phase 11 keeps main scope
- [Phase 08]: 08-04: BASE-04 listing count is 30 (21 ordered, 9 with no order); ORD-02 covers all nine unordered listings, not the four named
- [Phase 08]: 08-04: census cross-check counts a hit only inside a table row so recorded output cannot satisfy it
- [Phase 08]: 08-05: core/test may use the @awthaq/test recorder through ../../test/src/ (post-baseline probe held every gate); BASE-05 site count is 59 (42 adopt, 17 exempt), 47/58/59 are different greps and not site counts
- [Phase 08]: Gate key organization_live:org:<id> (shared for child writes, exclusive for deletion) taken before the domain-claim lock and per-store keys; no upgrade, no IO or veto hook under any lock (draft in 08-ADR-EA-041-DRAFT.md)
- [Phase 08]: Collation: PG en_US.utf8 differs from JS code-unit order, COLLATE C equals it, keyset seek self-consistent; DOM-04 and ORD-01/05 assert self-consistency
- [Phase 08]: BASE-03 is red: getSession resolves undefined under default PrincipalResolverLive on a Users StoreUnavailable outage (Session.ts:110 Effect.option); RES-01 lands in Phase 14
- [Phase 08]: scripts/test-pg.sh defaults to Debian postgres:16 with --shm-size=1g (CI parity); default port unchanged

### Pending Todos

None yet.

### Blockers/Concerns

- [Phase 8]: Local `test:pg` uses `postgres:16-alpine` (no `en_US.utf8`) while CI is Debian `postgres:16`; collation drift is invisible locally. BASE-01 decides the default; until then pass the Debian image explicitly (v1.0: container `awthaq-p3-pg`, port 55433, `AWTHAQ_POSTGRES_URL`, `--shm-size=1g` for full-suite runs)
- [Phase 8]: Nothing Postgres was executed during research (Docker was not running); the C3 orphan race and the C6 outage swallow are code-reading findings until BASE-02 and BASE-03 run
- [Phase 8]: knip baseline is already dirty (untracked `.claude/`, `.reports/`, unlisted deps in the sql fixture); record it, do not "fix" it by adding `@awthaq/core` to sql (cycle)
- [Phase 10-13]: Hosted CI may be unavailable (no git remote in AGENTS.md); record "CI confirmation open" with the local Debian run as v1.0 did
- [Phase 11]: LIVE-01/03 are contingent on BASE-02 going red; otherwise only LIVE-02 (SCIM tidy-up) proceeds
- [Known open from v1.0]: worker-keyed schema collisions when two vitest processes share a database, and load-induced timing flakes; new race and recorder tests are flake candidates, assert counts never timing

## Deferred Items

Items acknowledged and deferred at milestone close, most recent first:

| Category | Item | Status | Deferred At | Milestone |
|----------|------|--------|-------------|-----------|
| *(none)* | | | | |

## Session Continuity

Last session: 2026-12-01T22:17:39.872Z
Stopped at: Completed 08-07-PLAN.md
Resume file: None

## Operator Next Steps

- Plan the first phase with /gsd-plan-phase 8 (or /gsd-discuss-phase 8 first)

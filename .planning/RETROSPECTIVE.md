# Retrospective

## Milestone: v1.0 Architecture Deepening, batch 3

**Shipped:** 2026-11-15
**Phases:** 7 | **Plans:** 52

### What Was Built

Eight deepening candidates from the architecture review: one CLI views module and `ConfigList` removal; `TestAuth` split behind an identical facade; one keyset page module; one connection-lifecycle service for SAML and OIDC; one `CoreTables` catalogue; two record-store helpers (`StoreFailure.labelled`, `Keyset.chronological`) chosen by a per-helper go/no-go spike; a small World event-capture scaffold; and `Credentials.ts` split into `internal/` modules behind a 30-name facade.

### What Worked

- Pinning the old behaviour first (golden cursor bytes, surface snapshots, order pins, byte pins) and keeping those oracles unedited through every adoption.
- A mechanical go/no-go rule fixed before measuring (Phase 6) kept three helpers out rather than padding the milestone.
- Each phase's review, security, validation and verifier passes caught real defects (a red `tsc -b` after a review fix, an overstated reason in a table, a stale oracle claim).

### What Was Inefficient

- Roadmap premises were partly wrong twice (Phase 5's lists, Phase 7's "shared tail"); research found it each time, but the requirement wording needed rewording afterwards.
- The throwaway Postgres container leaks one schema per test layer, so full runs needed a fresh container and produced recurring 5 s timing intermittents.
- No git remote, so every Postgres result is a local run with CI confirmation open.

### Patterns Established

- Verbatim-move proofs (sorted line multiset plus probe diff) for pure file splits; facades of explicit named re-exports.
- Recorded mutation checks restored from byte copies for every new pin.
- Orchestrator-only requirement and phase bookkeeping; executors stage explicit paths.

### Key Lessons

- Measure the repeated code before promising a scaffold; deletion test first.
- A type-level pin must be checked by the project that actually compiles it, and Effect language-service diagnostics need their own suppression.
- Keep review fixes under the same gates as plans (the one regression this milestone came from a review fix).

### Cost Observations

- Model mix: planner on opus, everything else on sonnet.
- Notable: Postgres full-suite legs dominated wall time.

## Milestone: v1.1 Architecture Deepening, batch 4

**Shipped:** 2026-12-03
**Phases:** 8 (8-14 plus inserted 14.1) | **Plans:** 61

### What Was Built

The six candidates from the 2026-12-01 architecture review:
- one `TestEvents` recorder in `@awthaq/test`;
- `organization_domain_claim` as the only email-domain index, with the OIDC and SAML domain tables dropped under a two-way verification;
- a live-organization write gate (`OrganizationLiveGate`) over every organization child write and SCIM;
- one `TenancyCatalogue` in `@awthaq/sql`;
- one declared `Keyset.Order` per Records listing, with the contract generating the order case;
- one-call Credentials resolution, with `getSession` no longer hiding a `Users` outage.

Inserted Phase 14.1 closed the live-gate census findings F1-F8 in code (SAML key, SAML session, active pointer, deletion/erasure/team-removal ordering, roster convergence).

### What Worked

- A measurement phase first (Phase 8) with go/no-go rules committed before any race. Two code-reading premises were confirmed red on Postgres before being fixed, and none was assumed.
- Red-then-green race tests on Postgres through the shared `Rendezvous` harness. The 14.1 verifier's mutation check (17 cases red with the fix reverted) showed the cases discriminate.
- Checkpoints on real choices: the 11-06 SCIM rename and the 14.1-06 removal order were each decided by the user on measured evidence.
- Per-phase branches (`gsd/phase-NN`), fast-forwarded into `main` only on request.

### What Was Inefficient

- Census-follow-up debt from Phase 11 needed a whole inserted phase (14.1). Recording findings as "reasoned, not reproduced" deferred work rather than removing it.
- Line-anchored check scripts (Phase 8 censuses, `11-census-check.sh`) went red or needed re-pointing after later edits; they are point-in-time instruments, not gates.
- Later phases staled earlier verification reports (8, 10, 11), so the milestone close needed three re-verifications and a re-audit.
- Executors reached for prettier instead of oxfmt twice, costing a revert.

### Patterns Established

- Go/no-go rules (R1-R20) committed before measurement; corrections only under `## Outcomes`.
- `Pin change:` commits with neutrality proofs; generated contract cases replacing hand-written pins only after `--run` and mutations match.
- No veto hook under a lock; refusals mapped to each surface's existing early-check answer.

### Key Lessons

- Fix a recorded concurrency finding in the milestone that finds it, or budget a phase for it up front.
- Re-run `verification.status` for every phase before a milestone close; a later phase's intended edit still stales the report.
- Hold-time costs accepted under a lock (RSA keygen, WR-02) should be measured when accepted.

### Cost Observations

- Model mix: executors, verifiers, reviewers and checkers on sonnet; orchestration on opus.
- Notable: the three full-parallel Postgres runs per SQL phase close dominated wall time; parallel verifiers had to skip Postgres to avoid port collisions.

## Cross-Milestone Trends

| Milestone | Phases | Plans | Notes |
|-----------|--------|-------|-------|
| v1.0 | 7 | 52 | First GSD milestone in this repo |
| v1.1 | 8 | 61 | Measurement phase first; one inserted phase (14.1) for census debt; local Postgres only (no remote) |

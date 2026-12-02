---
phase: "11"
slug: "live-organization-write-gate"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-02"
---

# Phase 11 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5 projects with `@effect/vitest`; `RecordsContract` suites run memory, SQLite and Postgres; BDD in `features/` |
| **Config file** | root `vitest.config.ts` (workspace projects per package) |
| **Quick run command** | `npx tsc -b tsconfig.json && pnpm exec vitest run packages/organization packages/saml packages/scim packages/sql` (baseline: 107 files, 1824 passed, 26 skipped, ~15 s) |
| **Postgres command** | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <file>` (starts and removes its own Debian `postgres:16`; never touch the `dawa-*` containers) |
| **Full suite command** | `npx tsc -b tsconfig.json && pnpm test && pnpm test:bdd && pnpm circular && pnpm spec:verify:strict && pnpm check:error-tags && pnpm check:transactions && pnpm knip`, plus `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` three consecutive times (baseline at `930b684f`: unit 6811 passed, 2 expected fail, 29 skipped; bdd 1581 passed, 44 skipped; full Postgres 6858 passed, 4 expected fail, 1 skipped; spec 32 PASS; knip matches the 165-file baseline) |
| **Estimated runtime** | ~15 s quick, ~90 s unit, ~30 s BDD, ~60-120 s per Postgres file run, ~150 s per full Postgres run |

---

## Sampling Rate

- **After every task commit:** the task's own file(s) with `npx tsc -b tsconfig.json` first, or the quick command
- **After every plan wave:** the quick command plus the Postgres command on `packages/sql/test/SqlStore.test.ts`, the three race files (`OrganizationLiveGate.sql.test.ts`, `OrganizationConnectionLifecycle.sql.test.ts`, `ScimConnectionGate.sql.test.ts`) and `packages/organization/test/Contract.test.ts`; `pnpm test` and `pnpm test:bdd` at the wave that touches system modules and fixtures
- **Before `/gsd-verify-work`:** full suite green, `pnpm spec:verify:strict` green, three consecutive full-parallel `pnpm test:pg` summaries recorded (CI confirmation open: no git remote)
- **Max feedback latency:** 120 seconds

---

## Per-Task Verification Map

Filled by the planner per task; requirement-level map from 11-RESEARCH.md:

| Requirement | Behavior | Test Type | Automated Command | File Exists | Status |
|-------------|----------|-----------|-------------------|-------------|--------|
| LIVE-01 | `SqlStore.atomicallyShared`: shared holders coexist; shared blocks exclusive and the reverse; held to the outermost end; failure releases; no-op on SQLite | integration (SQLite + Postgres) | `pnpm exec vitest run packages/sql/test/SqlStore.test.ts` plus the Postgres command | ✅ W0 done (extend existing) | ✅ green |
| LIVE-01 | `OrganizationLiveGate.child` refuses a gone and a suspended organization, runs the effect when live; `deletion` runs the effect | unit (memory, SQLite) | `pnpm exec vitest run packages/organization/test/OrganizationLiveGate.test.ts` | ✅ W0 done | ✅ green |
| LIVE-01 | Each gated kind refuses in-lock with its surface's existing answer | hook-gap cases, memory/SQLite/Postgres | `pnpm exec vitest run packages/organization/test/OrganizationLiveGate.sql.test.ts` plus the Postgres command | ✅ W0 done (extend existing) | ✅ green |
| LIVE-01 | Records primitive contract and tenancy classification | contract | `pnpm exec vitest run packages/organization/test/Contract.test.ts` | ✅ (edit) | ✅ green |
| LIVE-01 | Exposed system module count (nine to ten) | unit | `pnpm exec vitest run packages/organization/test/AuthComposition.test.ts` | ✅ (pin change, own commit) | ✅ green |
| LIVE-02 | SCIM connection create refuses unknown and suspended alike, stores nothing; no `scimProtocol` or lifecycle use left | unit + static | `pnpm exec vitest run packages/scim/test/ScimConnectionGate.test.ts`; `! grep -nE "scimProtocol\|OrganizationConnectionLifecycle" packages/scim/src/ScimConnections.ts` | ✅ | ✅ green |
| LIVE-03 | Per-kind races in both interleavings, exact counts, zero `StoreUnavailable`, no deadlock; the two held cases flip | Postgres | Postgres command on the three race files | ✅ W0 done (extend existing) | ✅ green |
| LIVE-03 | `waitForAdvisoryWaiter` in `@awthaq/test` tells shared from exclusive waiters | Postgres | Postgres command on its test file | ✅ W0 done | ✅ green |
| LIVE-03 | Three consecutive full-parallel Postgres runs | Postgres full | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` ×3 | n/a (record summaries) | ✅ green |
| LIVE-04 | Census complete: every insert site gated or exempt with a reason; each gated site calls the gate | script | `bash .planning/phases/11-live-organization-write-gate/11-census-check.sh` | ✅ W0 done | ✅ green |
| LIVE-04 | Refusal answers and the early check unchanged | existing pins, unedited | `pnpm exec vitest run packages/organization/test/OrganizationMembers.test.ts packages/organization/test/OrganizationTeams.test.ts packages/organization/test/OrganizationInvitations.test.ts packages/organization/test/OrganizationRoles.test.ts packages/organization/test/ConnectionLifecyclePins.test.ts packages/saml/test/SamlLifecyclePins.test.ts packages/scim` | ✅ | ✅ green |
| LIVE-04 | Roster veto runs before the transaction; a hook cannot read the team | unit | `pnpm exec vitest run packages/organization/test/OrganizationTeams.test.ts` | ✅ W0 done (one case) | ✅ green |
| LIVE-04 | ADR-EA-041 Revision 1.8 and behavior revisions | spec | `pnpm spec:verify:strict` | ✅ (edits) | ✅ green |
| LIVE-05 | Finding recorded: shrink not taken, BASE-02 red on both cases | doc check | `grep -n "shrink" .planning/phases/11-live-organization-write-gate/*-SUMMARY.md` | 11-08-SUMMARY.md `## LIVE-05` | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

### Per-task map (planner)

| Task | Wave | Requirement | What it proves | Automated command (see the plan for the full chain) |
|------|------|-------------|----------------|------------------------------------------------------|
| 11-01-T1 | 1 | LIVE-03 | advisory helpers, ShareLock vs ExclusiveLock; two race files moved, assertions unchanged | `pnpm test:pg packages/test/test/Rendezvous.test.ts` + the two race files |
| 11-01-T2 | 1 | LIVE-03, LIVE-04 | held hook-gap twins (6 kinds), SCIM provisioning, roster timing | vitest + `pnpm test:pg` on `OrganizationLiveGate.sql.test.ts`, `ScimLiveGate.sql.test.ts` |
| 11-01-T3 | 1 | LIVE-03 | held Postgres interleavings (9) | `pnpm test:pg packages/organization/test/OrganizationLiveGate.sql.test.ts` |
| 11-02-T1 | 2 | LIVE-01 | gate on memory, SQLite, Postgres; records pair contract | vitest + `pnpm test:pg` on `OrganizationLiveGate.test.ts`, `Contract.test.ts` |
| 11-02-T2 | 2 | LIVE-01 | shared twin lock properties | `pnpm test:pg packages/sql/test/SqlStore.test.ts` |
| 11-02-T3 | 2 | LIVE-01 | exposure (pin change), deletion through `deletion` | quick run + `pnpm test:pg` on the race files and `AuthComposition.test.ts` |
| 11-03-T1 | 3 | LIVE-01, LIVE-03 | member add gated; member and SCIM provisioning cases flipped | vitest + `pnpm test:pg` on `OrganizationLiveGate.sql.test.ts`, `ScimLiveGate.sql.test.ts` |
| 11-03-T2 | 3 | LIVE-01, LIVE-03 | invitation create/accept gated; accept interleavings | vitest + `pnpm test:pg` on the race file, `OrganizationInvitations.test.ts` |
| 11-03-T3 | 3 | LIVE-01, LIVE-04 | role create gated; pins unedited | quick run + `pnpm test:pg` |
| 11-04-T1 | 3 | LIVE-01, LIVE-03 | lifecycle create/update gated; update held cases flipped; pin re-pointed | vitest + `pnpm test:bdd` + `pnpm test:pg` on the lifecycle files |
| 11-04-T2 | 3 | LIVE-02 | SCIM connection on the gate; static absence check | quick run + `pnpm test:pg` on the SCIM gate files |
| 11-05-T1 | 4 | LIVE-01, LIVE-03, LIVE-04 | roster veto moved; team create gated; timing cases flipped | vitest + `pnpm test:pg` on `OrganizationTeams.test.ts`, the race file, `Contract.test.ts` |
| 11-05-T2 | 4 | LIVE-01, LIVE-03 | team-member add and roster apply gated; all held cases green | quick run + `pnpm test:pg` |
| 11-05-T3 | 4 | LIVE-04 | no organization veto hook holds the gate | `pnpm test:pg packages/organization/test/OrganizationLiveGate.sql.test.ts` |
| 11-06-T1 | 5 | LIVE-04 | SCIM no-veto-under-gate test held red | `pnpm test:pg packages/scim/test/ScimLiveGate.sql.test.ts` |
| 11-06-T2 | 5 | LIVE-04 | human decision (checkpoint) | n/a |
| 11-06-T3 | 5 | LIVE-01, LIVE-04 | SCIM order changed; SCIM test flipped; pins unedited | quick run + `pnpm test:pg` on SCIM and team files |
| 11-07-T1 | 6 | LIVE-04, LIVE-05 | census complete, script read-only and repeatable | `bash .planning/phases/11-live-organization-write-gate/11-census-check.sh` (twice) |
| 11-07-T2 | 6 | LIVE-04 | ADR-EA-041 1.8, ADR-EA-040 1.5, traceability | `pnpm spec:verify:strict` |
| 11-07-T3 | 6 | LIVE-04 | behaviors, docs, README | `pnpm spec:verify:strict` + census check |
| 11-08-T1 | 7 | LIVE-03 | every close gate once | `pnpm test && pnpm test:bdd && ...` (plan 11-08) |
| 11-08-T2 | 7 | LIVE-03 | three full-parallel Postgres runs | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` ×3 |
| 11-08-T3 | 7 | LIVE-05 | LIVE-05 recorded, statuses set | grep of the SUMMARY and this file |

---

## Wave 0 Requirements

- [x] `waitForAdvisoryWaiter` (with a `mode` option) in `packages/test/src/Rendezvous.ts` with its own Postgres test, replacing the file-local copies — LIVE-03
- [x] Held race cases for every gated kind (hook-gap where a hook exists) committed before any `src` change, `it.effect.fails` with a LIVE-03 comment; gate-held kinds green-only where red-first is not feasible — LIVE-03
- [x] `SqlStore.atomicallyShared` cases in `packages/sql/test/SqlStore.test.ts` — LIVE-01
- [x] `11-census-check.sh` and the `11-CENSUS.md` skeleton — LIVE-04
- [x] Roster-veto timing case in `OrganizationTeams.test.ts` — LIVE-04

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| CI confirmation on the Debian `postgres:16` image | LIVE-03 | No git remote; hosted CI unavailable | Record "CI confirmation open" with the three local `pnpm test:pg` summaries, as Phases 8 and 10 did. **Result: CI confirmation open (no git remote); the three local full-parallel runs (447 files, 6928 passed, 2 expected fail, 1 skipped; BDD 1581 passed, 44 skipped) are in `11-08-SUMMARY.md`.** |
| Lock-order proof matches the code | LIVE-04 | Judgement over the census and ADR text | Read the ADR-EA-041 Revision 1.8 lock order against `11-CENSUS.md` before the spec commit. **Result: done in 11-07 (lock order `G < C < K_inv < K_mem/K_own < K_role < K_team` read against the census lock order and its ten Q4 points).** |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 120s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated 2026-12-02 (orchestrator audit at `fa4d2862`: 13 mapped files 791 passed / 22 skipped (Postgres-only, run by 11-08), census `sites=33 gated=13 missing=0`, no `scimProtocol` left; three counted full-parallel Postgres runs 6928 passed / 0 `StoreUnavailable` in 11-08; CI confirmation open, no git remote)

## Validation Audit 2026-12-02

| Metric | Count |
|---|---|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |

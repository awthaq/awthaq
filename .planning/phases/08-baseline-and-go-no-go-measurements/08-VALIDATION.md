---
phase: "8"
slug: "baseline-and-go-no-go-measurements"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-01"
---

# Phase 8 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.0.2 with `@effect/vitest`; BDD in `features/` |
| **Config file** | `vitest.config.ts` (root), `packages/organization/vitest.config.ts`, `packages/web/vitest.config.ts` |
| **Quick run command** | `npx tsc -b tsconfig.json && npx vitest run packages/web/test/Session.test.ts` (web); `AWTHAQ_POSTGRES_URL=postgres://postgres:pw@localhost:55433/awthaq npx vitest run packages/organization/test/OrganizationLiveGate.sql.test.ts` (race) |
| **Full suite command** | `pnpm test && pnpm test:bdd && pnpm coverage`; Postgres leg: `AWTHAQ_POSTGRES_URL=… pnpm test` and `pnpm test:bdd` |
| **Estimated runtime** | ~75 s unit, ~12 s BDD, ~110 s coverage (v1.0 baseline) |

---

## Sampling Rate

- **After every task commit:** the single new test file or the document's cross-check script (`npx tsc -b tsconfig.json` first for anything cross-package)
- **After every plan wave:** `pnpm test` and `pnpm test:bdd`; the Postgres leg for waves touching BASE-02
- **Before `/gsd-verify-work`:** the full BASE-01 gate table re-run and compared against `08-BASELINE.md` (baseline plus the recorded additions)
- **Max feedback latency:** 120 seconds

---

## Per-Task Verification Map

Filled by the planner per task; requirement-level map:

| Requirement | Test Type | Automated Command | File Exists | Status |
|-------------|-----------|-------------------|-------------|--------|
| BASE-01 | gate capture | the BASE-01 gate list; `git diff --quiet 28324954 -- packages spec features examples docs .changeset knip.json scripts` plus `git status --short -- <same paths>` | ❌ W0 (`08-BASELINE.md`) | ⬜ pending |
| BASE-02 | integration (Postgres-only) | `AWTHAQ_POSTGRES_URL=… npx vitest run packages/organization/test/OrganizationLiveGate.sql.test.ts` (one unwrapped red run recorded first) | ❌ W0 | ⬜ pending |
| BASE-03 | unit | `npx vitest run packages/web/test/Session.test.ts` (or sibling) | ❌ W0 | ⬜ pending |
| BASE-04 | document + cross-check script | phase-dir script fails if an `ORDER BY`/sort `file:line` is missing from the census | ❌ W0 | ⬜ pending |
| BASE-05 | document + cross-check script | phase-dir script over the three grep methods; core/test probe recorded | ❌ W0 | ⬜ pending |
| BASE-06 | one-off measurement | `docker exec -i <container> psql … -f - < 08-collation-probe.sql` plus a node JS-order script | ❌ W0 | ⬜ pending |
| BASE-07 | document + cross-check | every `atomically`/`pg_advisory` site in `packages/*/src` appears in the draft's lock table | ❌ W0 | ⬜ pending |
| (phase) | git + gates | `git diff --name-only 28324954 HEAD -- 'packages/*/src' 'packages/*/package.json'` prints nothing | n/a | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `packages/organization/test/OrganizationLiveGate.sql.test.ts` — BASE-02
- [ ] BASE-03 cases in `packages/web/test/Session.test.ts` (or a sibling) — BASE-03
- [ ] cross-check scripts for BASE-04, BASE-05, BASE-07 (phase directory; count-based, no timing)
- [ ] `08-collation-probe.sql` and its JS-order script — BASE-06
- [ ] Debian `postgres:16` container on port 55433 with `--shm-size=1g` (Docker Desktop must be running)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Census and site-table classifications (adopt/exempt reasons) are sound | BASE-04, BASE-05 | Judgement on each exemption reason; scripts only prove completeness | Read the tables; each exempt row names a reason |
| Lock-order draft is internally consistent | BASE-07 | Design review | Read the draft against the lock inventory |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 120s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending

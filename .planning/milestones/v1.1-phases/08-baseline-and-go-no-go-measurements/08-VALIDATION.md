---
phase: "8"
slug: "baseline-and-go-no-go-measurements"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: validated
nyquist_compliant: true
wave_0_complete: true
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
| **Quick run command** | `npx tsc -b tsconfig.json && npx vitest run packages/web/test/Session.test.ts` (web); `pnpm test:pg packages/organization/test/OrganizationLiveGate.sql.test.ts` (race; the script starts its own Debian `postgres:16`) |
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
| BASE-01 | gate capture | the BASE-01 gate list; `git diff --quiet 28324954 -- packages spec features examples docs .changeset knip.json scripts` plus `git status --short -- <same paths>` | ✅ `08-BASELINE.md` (baseline + `## Phase close`) | ✅ green |
| BASE-02 | integration (Postgres-only) | `AWTHAQ_POSTGRES_URL=… npx vitest run packages/organization/test/OrganizationLiveGate.sql.test.ts` (one unwrapped red run recorded first) | ✅ `OrganizationLiveGate.sql.test.ts` | ✅ green (2 cases held `it.effect.fails`, red by design until LIVE-03) |
| BASE-03 | unit | `npx vitest run packages/web/test/Session.test.ts` (or sibling) | ✅ `Session.test.ts` | ✅ green (15 passed, 1 held `it.fails` until RES-01) |
| BASE-04 | document + cross-check script | phase-dir script fails if an `ORDER BY`/sort `file:line` is missing from the census | ✅ `08-order-census-check.sh` | ✅ green (`missing=0`) |
| BASE-05 | document + cross-check script | phase-dir script over the three grep methods; core/test probe recorded | ✅ `08-capture-sites-check.sh` | ✅ green (`sites=59 missing=0`) |
| BASE-06 | one-off measurement | `docker exec -i <container> psql … -f - < 08-collation-probe.sql` plus a node JS-order script | ✅ `08-collation-probe.sql`/`.sh`, `08-COLLATION.md` | ✅ green (one-off, recorded) |
| BASE-07 | document + cross-check | every `atomically`/`pg_advisory` site in `packages/*/src` appears in the draft's lock table | ✅ `08-lock-sites-check.sh` | ✅ green (`sites=17 missing=0`) |
| (phase) | git + gates | `git diff --name-only 28324954 HEAD -- 'packages/*/src' 'packages/*/package.json'` prints nothing | n/a | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `packages/organization/test/OrganizationLiveGate.sql.test.ts` — BASE-02
- [x] BASE-03 cases in `packages/web/test/Session.test.ts` (or a sibling) — BASE-03
- [x] cross-check scripts for BASE-04, BASE-05, BASE-07 (phase directory; count-based, no timing)
- [x] `08-collation-probe.sql` and its JS-order script — BASE-06
- [x] Debian `postgres:16` container with `--shm-size=1g` (used `awthaq-p8-pg` on 55434, since 55433 belongs to an unrelated container; removed at phase close)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Census and site-table classifications (adopt/exempt reasons) are sound | BASE-04, BASE-05 | Judgement on each exemption reason; scripts only prove completeness | Read the tables; each exempt row names a reason |
| Lock-order draft is internally consistent | BASE-07 | Design review | Read the draft against the lock inventory |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 120s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated 2026-12-01 (validate-phase audit, no gaps)

## Validation Audit 2026-12-01

| Metric | Count |
|---|---|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |

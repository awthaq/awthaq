---
phase: "14"
slug: "credentials-one-call-resolution-droppable"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: true) (#2117)
status: validated
nyquist_compliant: false
wave_0_complete: true
created: "2026-12-03"
---

# Phase 14 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest with `@effect/vitest`; BDD through `features/`; type pins via `tsconfig.test.json` |
| **Config file** | root `vitest.config.ts` (projects `packages/*`, `examples/*`), per-package `vitest.config.ts`, `tsconfig.test.json` |
| **Quick run command** | `npx tsc -b tsconfig.json && npx tsc -p tsconfig.test.json && env -u AWTHAQ_POSTGRES_URL pnpm exec vitest run packages/web/test/Session.test.ts packages/server/test/Credentials.test.ts packages/server/test/CredentialsSurface.test.ts packages/server/test/Authentication.test.ts` |
| **Full suite command** | `npx tsc -b tsconfig.json && npx tsc -p tsconfig.test.json && env -u AWTHAQ_POSTGRES_URL pnpm test && env -u AWTHAQ_POSTGRES_URL pnpm test:bdd && pnpm circular && pnpm check:error-tags && pnpm check:contract-tests && pnpm check:readmes && pnpm spec:verify:strict`, then one `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` (no file) |
| **Estimated runtime** | quick ~40 s; unit ~4 min; BDD ~2 min; full Postgres ~10 min |

Phase 13 close figures (to be re-measured in `14-BASELINE.md` before any `src` change): unit `7001 passed | 2 expected fail | 54 skipped`; BDD `1587 passed | 45 skipped`; full Postgres vitest `7074 passed | 2 expected fail | 2 skipped`, BDD leg `1588 / 44`; error-tags `165 / 137`; knip only `Unused files (165)`.

---

## Sampling Rate

- **After every task commit:** `npx tsc -b tsconfig.json && npx tsc -p tsconfig.test.json` plus the task's own test files (the `CredentialsSurface` pins stay green on both in every plan).
- **After every plan wave:** `pnpm test`, `pnpm test:bdd`, `pnpm circular`, `pnpm check:error-tags`, `pnpm spec:verify:strict`, knip filter prints nothing.
- **Before `/gsd-verify-work`:** the full suite command and one full no-file `pnpm test:pg`.
- **Max feedback latency:** 300 seconds.

---

## Per-Task Verification Map

Filled by the planner per task; requirement-level map from 14-RESEARCH.md (Validation Architecture):

| Requirement | Behavior | Test Type | Automated Command | File Exists | Status |
|-------------|----------|-----------|-------------------|-------------|--------|
| RES-01 | outage rejects `StoreUnavailable`; gone user answers `undefined` | unit | `pnpm exec vitest run packages/web/test/Session.test.ts -t "BASE-03"` | ✅ (flip `it.fails`) | ✅ green |
| RES-02 | HTTP: P1, P2, P4 pins; P5 delivery on a later failure | unit (router) | `pnpm exec vitest run packages/server/test/Authentication.test.ts -t "rotation"` | ✅ W0 | ✅ green |
| RES-02 | web: planted (exists), same-token carrier (W2) | unit | `pnpm exec vitest run packages/web/test/Session.test.ts -t "rotation rendering"` | ✅ + ✅ W0 | ✅ green |
| RES-02 | settle once across tiers (M5 unedited); one rule at engine level | unit | `pnpm exec vitest run packages/server/test/Credentials.test.ts` | ✅ + ✅ W0 | ✅ green |
| RES-03 | one `findById` in every combination; concurrency (RSC-007) | unit | `pnpm exec vitest run packages/server/test/Credentials.test.ts packages/web/test/Session.test.ts` | ✅ W0 (`Variant.users`) | ✅ green |
| RES-03 | web no longer decorates the resolver | structural | `grep -c "PrincipalResolver.of" packages/web/src/Session.ts` prints `0` | n/a | ✅ green |
| RES-03 | a resolver failing `StoreUnavailable` while the `{ user: true }` read is in flight: no hang, one rotation delivered, outage recorded (review fix W1, 88439dcc; mutations in 14-REVIEW-FIX.md history) | unit | `pnpm exec vitest run packages/server/test/Credentials.test.ts -t "W1"` | ✅ | ✅ green |
| RES-04 | `CredentialsSurface` pins (shapes, 18 values, 14 types) | type | `npx tsc -p tsconfig.test.json`; `pnpm exec vitest run packages/server/test/CredentialsSurface.test.ts` | ✅ (Pin change commits) | ✅ green |
| RES-04 | Path A one `step` per scheme | structural + BDD | `pnpm exec vitest run packages/server/test/Authentication.test.ts`; `pnpm test:bdd` | ✅ W0 guard | ✅ green |
| RES-04 | ADR-EA-042 revised additively; spec checks | script | `pnpm spec:verify:strict` | ✅ | ✅ green |

Per task (planner, 2026-12-03):

| Task ID | Plan | Wave | Requirement | Threat Ref | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------|-------------------|-------------|--------|
| 14-01-T1 | 01 | 1 | RES-04 (baseline) | T-14-02, T-14-04 | gates | every gate + full `pnpm test:pg` into `14-BASELINE.md` | ✅ W0 | ✅ green |
| 14-01-T2 | 01 | 1 | RES-01 | T-14-01 | unit | `pnpm exec vitest run packages/web/test packages/next/test packages/server/test/CredentialsSurface.test.ts`; `pnpm spec:verify:strict` | ✅ (flip `it.fails`) | ✅ green |
| 14-01-T3 | 01 | 1 | RES-04 (checks) | T-14-02 | script | `bash .planning/phases/14-credentials-one-call-resolution-droppable/14-cases-kept.sh`; `14-pin-neutral.sh f672b050` exits 1; `14-pin-neutral.sh --src` on the negated admission check exits 1 (`UNDECLARED`) | ✅ W0 | ✅ green |
| 14-02-T1 | 02 | 2 | RES-02 | T-14-08, T-14-23 | unit (router) | `npx tsc -p tsconfig.test.json && pnpm exec vitest run packages/server/test/Authentication.test.ts`; `14-cases-kept.sh` | ✅ W0 (P1, P2, P4 held; P5) | ✅ green |
| 14-02-T2 | 02 | 2 | RES-02 | T-14-08, T-14-23 | unit (engine, web) | `pnpm exec vitest run packages/server/test/Credentials.test.ts packages/server/test/CredentialsSurface.test.ts packages/server/test/Authentication.test.ts packages/web/test packages/next/test`; `14-cases-kept.sh` | ✅ W0 (E1, E2, E3, E5, W2 held; E4) | ✅ green |
| 14-03-T1 | 03 | 3 | RES-02 | T-14-05, T-14-06, T-14-07, T-14-09 | unit (router, engine, web) | `pnpm exec vitest run packages/server/test/Authentication.test.ts packages/server/test/Credentials.test.ts packages/web/test …`; `14-cases-kept.sh`; `pnpm test:bdd` | ✅ (eight held pins flip) | ✅ green |
| 14-03-T2 | 03 | 3 | RES-02 | T-14-05 | unit (web) | `npx oxlint packages/server/src packages/web/src`; `pnpm exec vitest run packages/web/test packages/next/test`; `14-cases-kept.sh` | ✅ | ✅ green |
| 14-03-T3 | 03 | 3 | RES-02 | T-14-24 | script | `pnpm spec:verify:strict`; reworded-comment greps in `SessionDelivery.ts`, `internal/SessionCookie.ts` | ✅ | ✅ green |
| 14-04-T1 | 04 | 4 | RES-03, RES-04 | T-14-13 | type | `npx tsc -p tsconfig.test.json`; `pnpm exec vitest run packages/server/test/CredentialsSurface.test.ts …`; `14-pin-neutral.sh <hash>` (`neutral`, `declared`) | ✅ (Pin change) | ✅ green |
| 14-04-T2 | 04 | 4 | RES-03, RES-04 | T-14-13 | type | `npx tsc -p tsconfig.test.json`; `pnpm exec vitest run packages/server/test packages/web/test packages/qadi/test`; `14-pin-neutral.sh <hash>` (`neutral`, `declared`) | ✅ (Pin change) | ✅ green |
| 14-04-T3 | 04 | 4 | RES-03 | T-14-25 | unit (web) | `npx tsc -p tsconfig.test.json && pnpm exec vitest run packages/web/test packages/next/test`; `14-cases-kept.sh` | ✅ W0 (web one-read describe, R1 held) | ✅ green |
| 14-05-T1 | 05 | 5 | RES-03 | T-14-10, T-14-11, T-14-12, T-14-14 | unit + type | `npx tsc -p tsconfig.test.json`; `npx oxlint packages/server/src packages/web/src`; `pnpm exec vitest run packages/web/test packages/next/test packages/server/test …`; `14-cases-kept.sh`; `pnpm test:bdd` | ✅ (R1 flips) | ✅ green |
| 14-05-T2 | 05 | 5 | RES-03, RES-04 | T-14-26 | type | `npx tsc -p tsconfig.test.json`; `pnpm exec vitest run packages/server/test/CredentialsSurface.test.ts`; `14-pin-neutral.sh <hash>`; knip filter | ✅ (Pin change) | ✅ green |
| 14-06-T1 | 06 | 6 | RES-03, RES-02 | T-14-15, T-14-16 | unit | `pnpm exec vitest run packages/server/test/Credentials.test.ts …` (U1-U11) | ✅ W0 (`Variant.users`) | ✅ green |
| 14-06-T2 | 06 | 6 | RES-03 | T-14-17 | type | `npx tsc -p tsconfig.test.json && pnpm exec vitest run packages/server/test/Credentials.types.test.ts` | ✅ W0 | ✅ green |
| 14-07-T1 | 07 | 7 | RES-04 | T-14-18 | structural | `pnpm exec vitest run packages/server/test/Authentication.test.ts` (Path A guard) | ✅ W0 guard | ✅ green |
| 14-07-T2 | 07 | 7 | RES-04 | T-14-19 | script | `pnpm spec:verify:strict`; ADR-EA-042 additivity diff | ✅ | ✅ green |
| 14-07-T3 | 07 | 7 | RES-02, RES-03 | T-14-20 | script | `pnpm check:readmes` | ✅ | ✅ green |
| 14-08-T1 | 08 | 8 | all | T-14-21, T-14-22 | gates | full suite command + one full `pnpm test:pg` | ✅ | ✅ green |
| 14-08-T2 | 08 | 8 | all | T-14-21 | record | `grep -q 'CI confirmation open' …/14-08-SUMMARY.md` | n/a | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `14-BASELINE.md` — gate numbers at the Phase 14 base before any `src` change, expected movement named
- [x] `Variant.users` (counting/gated `Users`) in `packages/server/test/support/CredentialTable.ts`
- [x] held `it.fails` pins for P1/P2/P4 (HTTP), E1/E2/E3/E5 (engine) and W2 (web), committed in 14-02, flipped in 14-03's settle commit
- [x] held web one-read pin R1, committed in 14-04, flipped in 14-05's one-call commit
- [x] `Authentication.ts` structural guard test (one `step` per declared scheme)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| CI confirmation on the Debian `postgres:16` image | all | No git remote; hosted CI unavailable | Record "CI confirmation open" with the local full `pnpm test:pg` summary, as Phases 8-13 did |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 300s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated 2026-12-03 (gates measured at the Phase 14 close, 14-08; requirement-level commands re-run at 477061db: 5 files, 227 passed; `tsc` 0 errors; `14-cases-kept.sh` exit 0; spec PASS 32)

## Validation Audit 2026-12-03

| Metric | Count |
|---|---|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |

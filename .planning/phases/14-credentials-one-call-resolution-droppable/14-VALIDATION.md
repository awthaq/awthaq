---
phase: "14"
slug: "credentials-one-call-resolution-droppable"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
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
| RES-01 | outage rejects `StoreUnavailable`; gone user answers `undefined` | unit | `pnpm exec vitest run packages/web/test/Session.test.ts -t "BASE-03"` | ✅ (flip `it.fails`) | ⬜ pending |
| RES-02 | HTTP: P1, P2, P4 pins; P5 delivery on a later failure | unit (router) | `pnpm exec vitest run packages/server/test/Authentication.test.ts -t "rotation"` | ❌ W0 | ⬜ pending |
| RES-02 | web: planted (exists), same-token carrier (W2) | unit | `pnpm exec vitest run packages/web/test/Session.test.ts -t "rotation rendering"` | ✅ + ❌ W0 | ⬜ pending |
| RES-02 | settle once across tiers (M5 unedited); one rule at engine level | unit | `pnpm exec vitest run packages/server/test/Credentials.test.ts` | ✅ + ❌ W0 | ⬜ pending |
| RES-03 | one `findById` in every combination; concurrency (RSC-007) | unit | `pnpm exec vitest run packages/server/test/Credentials.test.ts packages/web/test/Session.test.ts` | ❌ W0 (`Variant.users`) | ⬜ pending |
| RES-03 | web no longer decorates the resolver | structural | `grep -c "PrincipalResolver.of" packages/web/src/Session.ts` prints `0` | n/a | ⬜ pending |
| RES-04 | `CredentialsSurface` pins (shapes, 18 values, 14 types) | type | `npx tsc -p tsconfig.test.json`; `pnpm exec vitest run packages/server/test/CredentialsSurface.test.ts` | ✅ (Pin change commits) | ⬜ pending |
| RES-04 | Path A one `step` per scheme | structural + BDD | `pnpm exec vitest run packages/server/test/Authentication.test.ts`; `pnpm test:bdd` | ❌ W0 guard | ⬜ pending |
| RES-04 | ADR-EA-042 revised additively; spec checks | script | `pnpm spec:verify:strict` | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `14-BASELINE.md` — gate numbers at the Phase 14 base before any `src` change, expected movement named
- [ ] `Variant.users` (counting/gated `Users`) in `packages/server/test/support/CredentialTable.ts`
- [ ] held `it.fails` pins for P1/P2/P4 (HTTP) and W2 (web), flipped in the settle commit
- [ ] `Authentication.ts` structural guard test (one `step` per declared scheme)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| CI confirmation on the Debian `postgres:16` image | all | No git remote; hosted CI unavailable | Record "CI confirmation open" with the local full `pnpm test:pg` summary, as Phases 8-13 did |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 300s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending

---
phase: "9"
slug: "event-recorder"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-01"
---

# Phase 9 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 5.0.2 with `@effect/vitest` 4.1.2 (`it.effect`); BDD in `features/` (own vitest project, LeakGuard setup) |
| **Config file** | `vitest.config.ts` (root, `projects`), `packages/test/vitest.config.ts`, `features/vitest.config.ts` |
| **Quick run command** | `npx tsc -b tsconfig.json && npx vitest run packages/test/test/TestEvents.test.ts` (plus the file the task edits) |
| **Full suite command** | `npx tsc -b tsconfig.json && pnpm test && pnpm test:bdd` (baseline at the Phase 8 close incl. the WR-01 controls: unit 6755 passed, 2 expected fail, 29 skipped; bdd 40 files, 1581 passed, 44 skipped. Phase close: unit 6772 passed, 2 expected fail, 29 skipped, i.e. +12 TestEvents and +5 guard; after the code review fixes: unit 6781 passed, 2 expected fail, 29 skipped (+5 TestEvents, +1 TestMailbox, +3 guard), bdd unchanged) |
| **Estimated runtime** | ~75 s unit, ~45 s BDD; adopt-site files alone 31 files, 727 tests, ~23 s |

---

## Sampling Rate

- **After every task commit:** `npx tsc -b tsconfig.json`, then the test file(s) the task edits
- **After every plan wave:** `npx tsc -p tsconfig.test.json`, the adopt-file batch for the wave, the affected BDD files
- **Before `/gsd-verify-work`:** full unit suite, `pnpm test:bdd`, the AdminWorld loop x3, `pnpm lint`, `pnpm format:check` and `pnpm knip` (compared against the Phase 8 baseline), `pnpm circular`, `pnpm check:contract-tests`, `pnpm check:readmes`, `pnpm spec:verify:strict`
- **Max feedback latency:** 60 seconds

---

## Per-Task Verification Map

Per task (every verify runs `npx tsc -b tsconfig.json` first where a test reads `@awthaq/test` or `lib`):

| Task ID | Plan | Wave | Requirement | Automated Command | Status |
|---------|------|------|-------------|-------------------|--------|
| 09-01-T1 | 01 | 1 | EVT-01, EVT-03 | `npx tsc -b tsconfig.json && npx vitest run packages/test/test/TestEvents.test.ts` | ✅ green |
| 09-01-T2 | 01 | 1 | EVT-01 | `npx tsc -b tsconfig.json && npx tsc -p tsconfig.test.json && npx vitest run packages/test/test/TestEvents.test.ts packages/test/test/TestMailbox.test.ts packages/test/test/TestAuthApp.test.ts` | ✅ green |
| 09-01-T3 | 01 | 1 | EVT-03 | mutants M1/M2 recorded, then `git diff --exit-code -- packages/test/src/TestEvents.ts && npx vitest run packages/test/test/TestEvents.test.ts && pnpm check:readmes` | ✅ green |
| 09-02-T1 | 02 | 2 | EVT-02, EVT-04 | `npx tsc -b tsconfig.json && pnpm --filter @awthaq/features exec vitest run features/09-admin-and-impersonation/27-admin-impersonation.steps.test.ts` | ✅ green |
| 09-02-T2 | 02 | 2 | EVT-02 | the password, persistence, verification-tokens, users-accounts and organization feature files (`pnpm --filter @awthaq/features exec vitest run ...`) | ✅ green |
| 09-02-T3 | 02 | 2 | EVT-02 | `npx tsc -b tsconfig.json && npx tsc -p tsconfig.test.json && test ! -e features/step-definitions/shared/EventCapture.ts && pnpm test:bdd` | ✅ green |
| 09-03-T1 | 03 | 2 | EVT-02 | `npx tsc -b tsconfig.json && npx vitest run packages/core/test/AuditLog.test.ts` | ✅ green |
| 09-03-T2 | 03 | 2 | EVT-02 | `npx vitest run packages/core/test/AccountErasure.test.ts packages/core/test/MailDispatch.test.ts packages/core/test/RateLimitBudget.test.ts packages/core/test/Verification.test.ts` | ✅ green |
| 09-03-T3 | 03 | 2 | EVT-02 | `npx vitest run packages/core/test/Sessions.test.ts` | ✅ green |
| 09-04-T1 | 04 | 2 | EVT-02 | `npx vitest run packages/admin/test/Admin.test.ts` | ✅ green |
| 09-04-T2 | 04 | 2 | EVT-02 | `npx vitest run packages/admin/test/AdminAccounts.test.ts packages/admin/test/AdminGate.test.ts packages/admin/test/AdminUsers.test.ts` | ✅ green |
| 09-05-T1 | 05 | 2 | EVT-02 | `npx vitest run packages/password/test/PasswordMail.test.ts` | ✅ green |
| 09-05-T2 | 05 | 2 | EVT-02 | `npx vitest run packages/password/test/Password.test.ts packages/password/test/PasswordChangeEmail.test.ts` | ✅ green |
| 09-05-T3 | 05 | 2 | EVT-02 | `npx vitest run packages/passkey/test/PasskeyCeremony.test.ts packages/saml/test/Saml.test.ts packages/two-factor/test/TwoFactor.test.ts packages/webhooks/test/WebhooksAdmin.test.ts` | ✅ green |
| 09-06-T1 | 06 | 3 | EVT-03 | `npx vitest run packages/test/test/TestEvents.guard.test.ts` (plus three recorded guard mutations) | ✅ green |
| 09-06-T2 | 06 | 3 | EVT-04 | `pnpm spec:verify:strict` | ✅ green |
| 09-06-T3 | 06 | 3 | EVT-03, EVT-04 | AdminWorld feature x3, `git diff --exit-code dc9fd718` on its steps and feature, no-src diff, every gate against the Phase 8 close | ✅ green |

Requirement-level map:

| Requirement | Behavior | Test Type | Automated Command | File Exists | Status |
|-------------|----------|-----------|-------------------|-------------|--------|
| EVT-01 | registered before return; typed filter narrows; `waitFor` nth/deadline text without payload; `refute` window and `beyond`; dropped count dies naming the count; publish order kept | unit | `npx vitest run packages/test/test/TestEvents.test.ts` | ✅ | ✅ green |
| EVT-01 | `TestMailbox` unchanged if shared wait helpers are extracted | unit | `npx vitest run packages/test/test/TestMailbox.test.ts packages/test/test/TestAuthApp.test.ts` | ✅ | ✅ green |
| EVT-02 | each adopted file passes with its assertions intact | unit | per batch (core, admin, password/passkey/saml/two-factor/webhooks) `npx vitest run <files>` | ✅ | ✅ green |
| EVT-02 | Worlds and steps on the recorder | bdd | the World feature files, then `pnpm test:bdd` | ✅ | ✅ green |
| EVT-02 | `EventCapture.ts` gone, no import left | shell | `test ! -e features/step-definitions/shared/EventCapture.ts && ! git grep -n "shared/EventCapture\.ts" -- features` (tracked sources only; untracked `features/lib/.tsbuildinfo` is build output) | ✅ | ✅ green |
| EVT-02 | World pin closed / missing service does not serve; world-table guard | typecheck + bdd | `npx tsc -b tsconfig.json`; `cd features && npx vitest run features/_guard/world-table.steps.test.ts` | ✅ (retarget) | ✅ green |
| EVT-03 | guard fails on unlisted file, higher or lower count | unit + recorded mutation | `npx vitest run packages/test/test/TestEvents.guard.test.ts` | ✅ | ✅ green |
| EVT-03 | race tests green on the recorder, red on both recorded mutants (`stream` + plain fork; `subscribe` + plain fork) | unit + recorded mutation | `npx vitest run packages/test/test/TestEvents.test.ts` and the patched runs | ✅ | ✅ green |
| EVT-04 | the five AdminWorld scenarios pass unedited x3 | bdd | `cd features && for i in 1 2 3; do npx vitest run features/09-admin-and-impersonation/27-admin-impersonation.steps.test.ts || exit 1; done` plus `git diff --exit-code` on the feature file | ✅ | ✅ green |
| EVT-04 | ADR-EA-054 revision, spec integrity | spec | `pnpm spec:verify:strict` | ✅ | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `packages/test/test/TestEvents.test.ts` — EVT-01 and the two race tests (EVT-03)
- [x] `packages/test/test/TestEvents.guard.test.ts` — EVT-03 guard (last wave)
- No framework install, no shared fixture

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Each adopted site keeps its assertions (only capture construction and an existing yield/poll loop change) | EVT-02 | Judgement on the diff per site | Read the per-site diff against the research read-pattern map |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 60s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated 2026-12-02 (validate-phase audit, no gaps; mutants M1/M2 in 09-01-SUMMARY, guard mutations in 09-06-SUMMARY and 09-REVIEW-FIX.md)

## Validation Audit 2026-12-02

| Metric | Count |
|---|---|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |

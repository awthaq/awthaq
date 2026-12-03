---
phase: "09"
slug: "event-recorder"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-02"
---

# Phase 09 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

The phase changes test code, one test-support package (`packages/test/src`: `TestEvents.ts`, `internal/recording.ts`, `TestMailbox.ts`, `index.ts`) and spec documents. No other production `src` changes (`git diff --name-only dc9fd718 HEAD -- 'packages/*/src' ':(exclude)packages/test/src'` prints nothing), and no dependency changes. The threats concern assurance: whether the recorder and the adopted tests still prove what they proved before, and what gets staged.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Recorder → test failure text | `TestEvents` failure messages surface in CI logs | Event tags, counts, positions; never payloads |
| Adopted test → `AuthEvents` bus | Each adopted site now observes the bus through the recorder instead of its own subscription | Test events only |
| Working tree → git history | Commits from a tree holding untracked tool directories (`.reports/`, `.claude/`, `.scratch/`, `.codex/`, `.agents/`) | Tests, test-support source, spec, planning documents |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-09-01 | Information disclosure | recorder failure texts | medium | mitigate | `LEAK` (`identifier-must-not-leak`) in `packages/test/test/TestEvents.test.ts:20` is asserted absent from the deadline, refute and throwing-`keep` texts (`:60,167,172,189,302`); the thrown `keep` value is dropped (review IN-03, `52552423`) | closed |
| T-09-02 | Repudiation (false assurance) | dropped-events finalizer | medium | mitigate | `TestEvents.test.ts:222-240` proves the scope dies with `the bus dropped ${OVERFLOW} event(s)` after `AuthEvents.CAPACITY + OVERFLOW` publishes; `:291-297` proves a dead recording drops nothing; no `Effect.ignore` in `TestEvents.ts` | closed |
| T-09-03 | Tampering | mutants M1/M2 of `TestEvents.ts` | medium | mitigate | Only `3adb634a`/`ab86a49f` touch the file; race tests A/B green at HEAD; restore by `cp` + `git diff --exit-code` recorded in 09-01-SUMMARY | closed |
| T-09-04 | Information disclosure | git staging (09-01) | medium | mitigate | `git diff --name-only dc9fd718 HEAD` has no `.reports/`, `.claude/`, `.scratch/`, `.codex/`, `.agents/`, `.planning/config.json`/`state.json`, `scheduled_tasks.lock` or `prototype-devtools` path | closed |
| T-09-05 | Spoofing (of assurance) | World recording layers | medium | mitigate | Recorder tap at the scaffold's position; AdminWorld positive event steps unchanged; admin feature 37 passed x3 | closed |
| T-09-06 | Tampering | `AdminSteps.ts`, `27-admin-impersonation.feature` (09-02) | medium | mitigate | `git diff --exit-code dc9fd718` on both files exits 0 | closed |
| T-09-07 | Repudiation (weakened assurance) | 16 core sites | medium | mitigate | Per-file counts equal before/after (210 tests, 09-03-SUMMARY); count and ordering assertions kept | closed |
| T-09-08 | Tampering (stale code under test) | `packages/test/lib` read by core tests (09-03) | low | mitigate | `tsc -b` before every vitest run (09-03-SUMMARY); orchestrator gates ran `pnpm run build` first | closed |
| T-09-09 | Repudiation (vacuous absence check) | EVT-admin-1/2 | medium | mitigate | `Admin.test.ts`: 6 `TestClock.adjust`, 2 `recording.refute(`; clock turn kept before each refute | closed |
| T-09-10 | Information disclosure (vacuous redaction check) | EVT-password-9, EVT-two-factor-1 | medium | mitigate | `PasswordMail.test.ts:145` asserts `verify-email` present before the email exclusion; redaction subjects are `waitFor` results | closed |
| T-09-11 | Tampering (guard drift) | `EXEMPT` in `TestEvents.guard.test.ts` | medium | mitigate | Token scan (comments and strings ignored) with exact-count equality and not-in-EXEMPT/stale offenders (`TestEvents.guard.test.ts:275`, cases `:431-459`); 12 EXEMPT entries re-derived; mutations red in 09-06-SUMMARY and in 09-REVIEW-FIX.md (passes 1, 3, 4) | closed |
| T-09-12 | Repudiation (spec drift) | ADR-EA-054, `25-testing-harness.md`, `traceability.md` | low | mitigate | ADR-EA-054 Revision 1.1; `pnpm spec:verify:strict` PASS 32 FAIL 0; no `BEH-EA-359` under `spec/` | closed |
| T-09-13 | Elevation of privilege (scope) | production `src` | medium | mitigate | No-src diff above prints nothing outside `packages/test/src` | closed |
| T-09-14 | Tampering | guard mutations (probe, count, entry) | medium | mitigate | No probe file under `packages`, `features` or `examples` (`find -name 'zz*Probe*' -o -name 'ZzProbe*'` empty); guard file restored after every mutation run (`cmp` / `git diff --exit-code`, 09-06-SUMMARY and 09-REVIEW-FIX.md) and green | closed |
| T-09-15 | Information disclosure | git staging (09-02) | medium | mitigate | As T-09-04; deletion staged with `git rm` | closed |
| T-09-16 | Information disclosure | git staging (09-03) | medium | mitigate | As T-09-04 | closed |
| T-09-17 | Repudiation (weakened assurance) | EVT-admin-3..9 | medium | mitigate | Per-file counts equal (56 tests, 09-04-SUMMARY); no `TestClock.adjust` removed | closed |
| T-09-18 | Information disclosure | git staging (09-04) | medium | mitigate | As T-09-04 | closed |
| T-09-19 | Repudiation (weakened assurance) | 14 package sites | medium | mitigate | Per-file counts equal (255 tests, 09-05-SUMMARY); `nth` equals old `take(n)`; ordering kept | closed |
| T-09-20 | Tampering (stale code under test) | `@awthaq/test` from `lib` (09-05) | low | mitigate | As T-09-08 | closed |
| T-09-21 | Information disclosure | git staging (09-05) | medium | mitigate | As T-09-04 | closed |
| T-09-22 | Tampering | `AdminSteps.ts`, `27-admin-impersonation.feature` (09-06 close) | medium | mitigate | As T-09-06, re-checked at phase close | closed |
| T-09-23 | Information disclosure | git staging (09-06) | medium | mitigate | As T-09-04 | closed |
| T-09-SC | Tampering | npm/pip/cargo installs | low | accept | No `package.json` or `pnpm-lock.yaml` change in `dc9fd718..HEAD` | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-09-01 | T-09-SC | No dependency changes in a test-only phase | plan-time register (all plans) | 2026-12-02 |

*Accepted risks do not resurface in future audit runs.*

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-02 | 24 | 24 | 0 | secure-phase (L1 short-circuit, orchestrator) |
| 2026-12-02 | 24 | 24 | 0 | orchestrator, evidence refreshed after code review fixes (`bdeb5ce1`..`bb33494f`) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-02

---
phase: 14-credentials-one-call-resolution-droppable
verified: 2026-12-03T08:00:00Z
status: passed
score: 8/8 must-haves verified
covered_files:
  - ".changeset/credentials-one-call-resolution.md"
  - ".changeset/get-session-users-outage.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-01-PLAN.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-01-SUMMARY.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-02-PLAN.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-02-SUMMARY.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-03-PLAN.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-03-SUMMARY.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-04-PLAN.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-04-SUMMARY.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-05-PLAN.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-05-SUMMARY.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-06-PLAN.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-06-SUMMARY.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-07-PLAN.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-07-SUMMARY.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-08-PLAN.md"
  - ".planning/phases/14-credentials-one-call-resolution-droppable/14-08-SUMMARY.md"
  - "packages/server/src/Credentials.ts"
  - "packages/server/src/SessionDelivery.ts"
  - "packages/server/src/internal/PrincipalResolver.ts"
  - "packages/server/src/internal/Resolution.ts"
  - "packages/server/src/internal/Scopes.ts"
  - "packages/server/src/internal/SessionCookie.ts"
  - "packages/server/test/Authentication.test.ts"
  - "packages/server/test/Credentials.test.ts"
  - "packages/server/test/Credentials.types.test.ts"
  - "packages/server/test/CredentialsSurface.test.ts"
  - "packages/server/test/support/CredentialTable.ts"
  - "packages/web/src/Session.ts"
  - "packages/web/test/Session.test.ts"
  - "spec/behaviors/07-sessions.md"
  - "spec/behaviors/09-authentication-middleware.md"
  - "spec/behaviors/24-nextjs-ssr.md"
  - "spec/decisions/042-credential-resolution-module.md"
  - "spec/traceability.md"
covered_digest: "v4:sha256:a44e93b55edb302bdcfb11b7c662a70739fe2419c5ddafd4600d6782dd3f6bfe"
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "Confirm CI on the phase branch once a remote exists"
    expected: "The full gate (pnpm test, pnpm test:bdd, pnpm test:pg, tsc -b, knip, circular, coverage floors) is green on Debian postgres:16 in CI"
    why_human: "No git remote is configured, so no CI run exists; the local gate results are recorded but CI confirmation is open (same disposition as Phases 8-13)"
---

# Phase 14: Credentials one-call resolution (droppable) Verification Report

**Phase Goal:** A `Users` outage is no longer reported as signed out by `@awthaq/web`, and, if the phase proceeds, Credentials resolves a whole request in one call with one rotation rule.
**Verified:** 2026-12-03
**Status:** human_needed (only the open CI confirmation; no gaps)
**Re-verification:** No, initial verification

## Goal Achievement

### Observable Truths (ROADMAP success criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | RES-01: web `getSession` propagates a `Users` `StoreUnavailable`; a missing user still answers signed out; lands alone with changeset and spec note | VERIFIED | `packages/web/src/Session.ts` no longer uses `Effect.option`; the user read is `readUser` in `PrincipalResolver.ts` (`UserNotFound` -> `Option.none`, `StoreUnavailable` stays in the error channel). No `it.fails` remains in `packages/server/test` or `packages/web/test`; the BASE-03 describe (Session.test.ts:510) is now plain `it`. `.changeset/get-session-users-outage.md` (`@awthaq/web` patch) and BEH-EA-185 note exist. Fix commits b0eed0cc / eb1a5aba are separate from RES-02..04 commits, so RES-01 stands alone. |
| 2 | RES-02: only the resolved session's rotation is delivered, one rule in shared code (`Resolution.ts` `settle`), both HTTP path and web, pinned per path; rotations still delivered when a later step fails | VERIFIED (intent honoured, see judgement below) | `settle` (Resolution.ts:158) delivers once per (scope, session id) after admission and the `actingAs` filter, and from `tapError` on the principal stage. `verified` hands nothing to the scope. Pins: HTTP P1/P2/P4/P5 (`Authentication.test.ts`, "PIL-005: settle, then deliver"), engine E1-E5 (`Credentials.test.ts:551+`), web W2 (`Session.test.ts:574`). Web renders `resolved.rotation`, with the id filter removed. 5 test files, 227 tests pass. |
| 3 | RES-03: one call returns principal, session, optional user facts and the rotation; one user read concurrent with principal resolution; web no longer decorates `PrincipalResolver` | VERIFIED | `resolve(..., { user: true })` overloads return `ResolvedWithUser` (Resolution.ts:342-378); `principalStage` runs `Effect.all([resolver.resolve(session, facts), facts.user], { concurrency: "unbounded" })`; the read is single-flight in `userMemo`. `web/src/Session.ts` has no `PrincipalResolver` decoration or `Ref` import; it makes one `credentials.resolve(..., { user: true })` call. Pins: U1-U11 matrix (concurrency U7, outage with rotation U9, W1 for a resolver failing while the read is in flight), web one-read describe (Session.test.ts:661), `Credentials.types.test.ts`. |
| 4 | RES-04: Path A keeps one `step` per declared scheme; `CredentialsSurface` pins pass under `tsc -b` and the test tsconfig; ADR-EA-042 revised additively | VERIFIED | `npx tsc -b tsconfig.json` clean; `npx tsc -b tsconfig.test.json` has only pre-existing schema-literal warnings (TS377149) in an untouched BDD file, no errors. `CredentialsSurface.test.ts` pins 14 type names and the new `PrincipalFacts` / `ResolvedWithUser` / `rotation` / `facts?` shapes. Structural test "Path A: one step per declared scheme (RES-04)" in `Authentication.test.ts`. ADR-EA-042 rev 1.3 adds decision 10 and alternatives (f)-(i) only; decisions 1-9 are untouched. `pnpm spec:verify:strict`: 32 PASS, 0 FAIL. |

**Score:** 8/8 (4 roadmap criteria plus the 4 plan-level truths for the changeset/spec notes, the held-pin flips, the kept `make` requirements and the traceability rows), 0 behavior-unverified.

### Judgement: ROADMAP criterion 2, "rotations still delivered at verify time when a later step fails"

The realisation (ADR-EA-042 decision 10: delivered by settle before a principal-stage `StoreUnavailable` surfaces) honours the criterion's intent. The intent, from PIL-005 and upstream-hardening ticket 01, is that a failure after the credential is accepted must not lose the new secret. That holds:

- A resolver outage or user-read outage after a successful verify still delivers (E4, P5 via a real 503 carrying the new cookie, U9, W1).
- A typed-error handler response still carries it, because delivery is a pre-response handler registered at settle time.

What changes is the timing and the scope: delivery moves from "any verify that rotated" to "the session that settled", so a planted or tier-refused session is no longer delivered. That is the point of RES-02 ("only the rotation of the resolved session"). The literal wording "at verify time" is no longer true, and the spec says so (PIL-005 rev 1.13, ADR decision 10). The cost is recorded in the ADR: a refused session rotates in the store while the client keeps its old secret until `rotationGrace` ends (with `Duration.zero` that window is zero).

Residual edge, not a gap: a defect or interrupt inside the resolver (a `die`, not a typed `StoreUnavailable`) does not pass through `tapError`, so it would not deliver, where a verify-time delivery would have. The principal stage's only declared failure is `StoreUnavailable`, so this is outside the criterion's wording.

### Required Artifacts

| Artifact | Status | Details |
|----------|--------|---------|
| `packages/server/src/internal/Resolution.ts` | VERIFIED | Substantive (`settle`, `principalStage`, `factsFor`, `userMemo`, overloaded `resolve`); wired through `Credentials.ts` and used by Path A, Path B and web. |
| `packages/server/src/internal/PrincipalResolver.ts` | VERIFIED | `PrincipalFacts`, `readUser`, `resolve(session, facts?)`; `WithUserFactsLive` uses the facts and falls back to its own read. |
| `packages/server/src/internal/Scopes.ts` | VERIFIED | `httpScope` / `collecting` keep the `deliver` seam; comments updated. |
| `packages/server/src/Credentials.ts` | VERIFIED | Exports `PrincipalFacts` and `ResolvedWithUser` (14 type names). |
| `packages/web/src/Session.ts` | VERIFIED | One call, no decoration, reads `resolved.rotation`. |
| Changesets (2) | VERIFIED | `@awthaq/web` patch (RES-01) and `@awthaq/server` minor + `@awthaq/web` patch (RES-02/03). |
| Spec: PIL-005 1.13, BEH-EA-069/185, ADR-EA-042 1.3, traceability | VERIFIED | Present; `spec:verify:strict` passes. |

### Key Link Verification

| From | To | Status | Details |
|------|----|--------|---------|
| `web/Session.ts` | `Credentials.make` / `resolve({user:true})` | WIRED | Plain `Credentials.make`, no provideService override. |
| `Resolution.principalStage` | `PrincipalResolver.resolve(session, facts)` | WIRED | Facts passed only when asked; HTTP path passes none. |
| `viaSession` principal-stage `tapError` | `settle` -> `scope.deliver` | WIRED | Outage rotation delivered before failure surfaces. |
| `stepWith` after admission | `settle` | WIRED | Rotation returned on `Resolved.rotation`. |

### Data-Flow Trace (Level 4)

| Artifact | Data | Source | Real data | Status |
|----------|------|--------|-----------|--------|
| `getSession` user | `resolved.user` | `Users.findById` through `readUser`, memoised per (scope, user id) | Yes (counted-read tests U1-U11) | FLOWING |
| `getSession` rotated | `resolved.rotation` | `Sessions.verify` rotated token via `settle` | Yes (W2, E1-E5) | FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Phase test files | `env -u AWTHAQ_POSTGRES_URL pnpm exec vitest run` on Credentials, Credentials.types, CredentialsSurface, Authentication, web Session | 5 files, 227 passed | PASS |
| Type pins | `npx tsc -b tsconfig.json`; `npx tsc -b tsconfig.test.json` | no errors (pre-existing warnings only) | PASS |
| Spec | `pnpm spec:verify:strict` | 32 PASS / 0 FAIL / 0 SKIP | PASS |
| Full regression gate (recorded by the orchestrator, not re-run here) | `pnpm test`, `pnpm test:bdd`, 14-08 `pnpm test:pg` | 7028 / 1587 / 7100+1588, exit 0 | Accepted as recorded |

### Probe Execution

No phase-declared probes (`probe-*.sh`). Step 7c: SKIPPED. The checks `14-cases-kept.sh` and `14-pin-neutral.sh` are phase scripts run in plans 14-01 / 14-08, not probes.

### Requirements Coverage

| Requirement | Source Plans | Status | Evidence |
|-------------|-------------|--------|----------|
| RES-01 | 14-01, 14-08 | SATISFIED | Truth 1 |
| RES-02 | 14-02, 14-03, 14-06, 14-07, 14-08 | SATISFIED | Truth 2 |
| RES-03 | 14-04, 14-05, 14-06, 14-07, 14-08 | SATISFIED | Truth 3 |
| RES-04 | 14-01 to 14-07 | SATISFIED | Truth 4 |

All four IDs appear in plan frontmatter and in REQUIREMENTS.md (marked Complete in the traceability table). No orphaned requirements: REQUIREMENTS.md maps only RES-01..04 to Phase 14.

### Anti-Patterns Found

None blocking. No `TBD`/`FIXME`/`XXX` introduced in the covered source files. The two `shortcut:` comments (structural test reads module text with regexes) name their limits. IN-01 (review): `collecting`'s `rotations` `Ref` is no longer read by production code, only by one test; it is a pinned public name, so removing it needs a `Pin change:` commit. Recorded as deferred in 14-REVIEW-DISPOSITION.md. Info only.

### Deferred Items

None. IN-01 is a code-cleanliness follow-up, not a roadmap truth.

### Human Verification Required

### 1. CI confirmation

**Test:** Run the full gate in CI on Debian `postgres:16` once a remote exists.
**Expected:** Green, matching the recorded local baseline.
**Why human:** No git remote is configured, so no CI run can exist. Open as in Phases 8-13.

### Gaps Summary

No gaps. All four ROADMAP success criteria and RES-01..RES-04 are satisfied in code and pinned by tests that I ran. The one open item is CI confirmation, which cannot exist without a remote.

---

_Verified: 2026-12-03_
_Verifier: Claude (gsd-verifier)_

## Human Validation

2026-12-03: the user chose "All good — continue". CI confirmation stays open (no git remote), recorded as in Phases 8-13; the local full `pnpm test:pg` at 14-08 is green.

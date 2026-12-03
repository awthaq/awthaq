---
phase: 11-live-organization-write-gate
verified: 2026-12-03T12:40:00Z
status: passed
score: 10/10 must-haves verified
covered_files:
  - ".planning/phases/11-live-organization-write-gate/11-01-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-01-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-02-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-02-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-03-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-03-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-04-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-04-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-05-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-05-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-06-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-06-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-07-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-07-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-08-PLAN.md"
  - ".planning/phases/11-live-organization-write-gate/11-08-SUMMARY.md"
  - ".planning/phases/11-live-organization-write-gate/11-CENSUS.md"
  - ".planning/phases/11-live-organization-write-gate/11-census-check.sh"
  - "packages/organization/src/OrganizationActiveContext.ts"
  - "packages/organization/src/OrganizationConnectionLifecycle.ts"
  - "packages/organization/src/OrganizationDirectory.ts"
  - "packages/organization/src/OrganizationInvitations.ts"
  - "packages/organization/src/OrganizationLiveGate.ts"
  - "packages/organization/src/OrganizationMembers.ts"
  - "packages/organization/src/OrganizationRecords.ts"
  - "packages/organization/src/OrganizationRoles.ts"
  - "packages/organization/src/OrganizationTeams.ts"
  - "packages/saml/src/Saml.ts"
  - "packages/saml/src/SamlConnections.ts"
  - "packages/scim/src/Scim.ts"
  - "packages/scim/src/ScimConnections.ts"
  - "packages/sql/src/SqlStore.ts"
  - "packages/test/src/Rendezvous.ts"
  - "spec/decisions/041-domain-store-ports.md"
covered_digest: "v4:sha256:fcd023cb27ca323049432f12eed193d75b767dc43ec6fb25956b83e80a83df56"
behavior_unverified: 0
overrides_applied: 1
overrides:
  - must_have: "No IO or veto hook runs under the lock (ROADMAP SC1, last clause), as it applies to the SAML signing-key generation"
    reason: "Phase 14.1 decision D-01 (14.1-CONTEXT.md) put RSA-2048 key generation, a CPU-bound computation, plus its sealed record write inside the gated SAML connection create/update unit; recorded in ADR-EA-041 revision note 1.11 as an accepted cost, not measured. No veto hook and no network/external IO runs there."
    accepted_by: "Phase 14.1 CONTEXT D-01 (maintainer decision recorded in the phase; not re-confirmed by this verification)"
    accepted_at: "2026-12-03"
re_verification:
  previous_status: passed
  previous_score: 10/10
  gaps_closed: []
  gaps_remaining: []
  regressions: []
---

# Phase 11: Live-organization write gate Verification Report

**Phase Goal:** A child row cannot be written into an organization that is gone or suspended, on Postgres, through one gate shared by the connection lifecycle, SCIM and every organization child write.
**Verified:** 2026-12-03T12:40:00Z
**Status:** passed
**Re-verification:** Yes. The previous report (2026-12-02, HEAD b3cdb7d8) was stale: Phase 13 (declared orders) and Phase 14.1 (census F1-F8) changed covered files on purpose. Every guarantee was re-checked against the current tree (HEAD 32b28644).

One gate, one key, every census child insert gated, no veto hook under the gate, census check exits 0 at `sites=35 gated=16 missing=0`. The one tension found is the SAML signing-key generation under the gate (Phase 14.1 WR-02, D-01); it is judged below and recorded as an accepted, documented deviation from the "no IO" clause of ROADMAP SC1. It does not contradict LIVE-04 as written in REQUIREMENTS.md.

## Goal Achievement

### Observable Truths

| #  | Truth (source) | Status | Evidence |
|----|----------------|--------|----------|
| 1  | SC1: child writes take a shared advisory lock on a per-organization key, re-check liveness inside it; deletion takes the key exclusively; SQLite keeps the re-check without the lock | VERIFIED | `OrganizationLiveGate.child` = `orgs.withGateShared(id)(findById` filtered on present and not suspended, else `OrganizationGone`, `.andThen(effect))`; `deletion` = `orgs.withGateExclusive` (`OrganizationLiveGate.ts:70-83`). The key text `organization_live:org:<id>` is built once (`OrganizationRecords.ts:166`) and taken at :500 (shared, `SqlStore.atomicallyShared`) and :502 (exclusive, `SqlStore.atomically`); memory twin no-ops (:294-295). `grep organization_live:org` over non-test sources finds the text only in `OrganizationRecords.ts` (plus doc comments). `SqlStore.atomicallyShared` uses the `pg` branch only (previous report, `SqlStore.ts` unchanged in meaning) |
| 2  | SC1 / LIVE-01: every organization child insert in the census is behind `liveGate.child`, deletion behind `liveGate.deletion` | VERIFIED | Source grep shows 12 `liveGate.child` sites: Members:236, Roles:169, Invitations:444 and :559, Teams:409/:619/:758, ConnectionLifecycle:318 and :346, ActiveContext:161 (14.1 F1c), `packages/saml/src/Saml.ts:1135` (14.1 F1b), `ScimConnections.ts:117`; one `liveGate.deletion` (`OrganizationDirectory.ts:356`). Census G1-G16 map to these lines; the census script exits 0 (`sites=35 gated=16 missing=0`), which checks every lock and gate site against cited `file:line`, that gated ids are one row each, and that the key text is built outside `OrganizationRecords.ts` nowhere. Exempt rows (X1-X24) unchanged in kind. More gated sites than at the first pass (13 -> 16) is the intended 14.1 evolution |
| 3  | SC2 / LIVE-02: SCIM takes the gate directly, no fake domain-claim protocol descriptor | VERIFIED | `ScimConnections.ts:117` `liveGate.child(input.organizationId)`; token and hash prepared before the gate (:110-116); only `records.createConnection` inside; no `protocol`/descriptor in the file. SCIM user and group units reach G1/G6/G8 through the same gate (census G3, G12, G13) |
| 4  | Refusal answers per surface unchanged; no new tag on a wire (SC4) | VERIFIED | Each site maps `OrganizationLiveGate/Gone` to its early check's answer: `OrganizationNotFound` (members/roles/teams/invitation create), `InvitationNotFound` (accept), `protocol.refuse(GONE)` (lifecycle create/update), `invalid(GONE)` (SCIM create), `MembershipNotFound` (active pointer), skip-the-record (SAML session, D-13). `check:error-tags` exits 0. `vitest run packages/organization packages/scim packages/saml packages/sql`: 1942 passed, 63 skipped, 0 failed |
| 5  | Early check before veto hooks (BEH-EA-287) preserved | VERIFIED | Members: count/limit, then `BeforeAddMember`, then `inGate` (`OrganizationMembers.ts:218-236`). Teams addMember: limit check, `BeforeAddTeamMember`, then `inGate` (:600-619). Lifecycle `requireActive` precedes `prepare` and the gate (`OrganizationConnectionLifecycle.ts:306-318`). Pins pass unedited in the suites above |
| 6  | LIVE-04 (no veto hook under the gate): no veto hook runs while a unit holds the gate | VERIFIED | Vetoes sit before `inGate` at every gated unit read (members, roles, invitations, team create/addMember/applyRoster, active pointer's early check). SCIM group rename folded into `applyRoster(name)` so `BeforeUpdateTeam` runs before the gate. Postgres structural cases (`holdsAdvisoryLock` taps) at `OrganizationLiveGate.sql.test.ts` and `ScimLiveGate.sql.test.ts` (Postgres-only, run in the 14.1 full runs) |
| 7  | LIVE-04 / SC1 "no IO under the lock": SAML signing-key generation now runs under the gate (Phase 14.1 WR-02, D-01) | PASSED (override) | See "WR-02 judgment" below. `SamlConnections.ensureSigningKey` (:318-326) runs inside the `write` that `lifecycle.create` (:393) and `lifecycle.update` (:468) run under `liveGate.child`; `SamlSpKeys.generate` does `SamlKeys.generateSigningKey` (RSA, CPU) plus `store` (sealed record write on the same transaction) |
| 8  | LIVE-04: census records every operation gated or exempt, lock inventory, order, findings; ADR-EA-041 revised with lock order and per-backend table | VERIFIED | `11-CENSUS.md` sections 1-10 present (G1-G16, X1-X24, lock inventory, lock order, nested units, answer changes, findings with 14.1 outcomes in section 9, LIVE-05). Census check script exits 0. ADR-EA-041 is at Revision 1.11 with Decision 10, order paragraph, per-backend table (Postgres, SQLite, memory), Change History 1.8-1.11 kept. `pnpm spec:verify:strict`: PASS 32, FAIL 0 |
| 9  | LIVE-05: shrink only if BASE-02 stayed green; recorded | VERIFIED | BASE-02 went red; census section 10 and 11-08 record "shrink not taken"; unchanged by 14.1 |
| 10 | SC3 / LIVE-03: race tests pass on Postgres for every gated child kind, exact counts, zero `StoreUnavailable`, three consecutive full-parallel runs | VERIFIED (by recorded runs; not re-run here) | Not re-run (constraint: no Docker/Postgres). Evidence: Phase 11 close recorded three green full-parallel runs (11-08-SUMMARY) and a verifier-run Postgres pass of the race files on the post-review tree; Phase 14.1 close ran three full-parallel `pnpm test:pg` runs of 7140 passed each (`14.1-08-SUMMARY.md`), which include the Phase 11 race suites and add R1-R20 for the 14.1 findings. The race test files are present (`OrganizationLiveGate.sql.test.ts`, `SamlLiveGate.sql.test.ts`, `ScimLiveGate.sql.test.ts`, `ScimConnectionGate.sql.test.ts`). `pnpm test` at HEAD (orchestrator): 443 files, 7051 passed, 1 expected fail |

**Score:** 10/10 truths verified (one by recorded override); behavior-unverified: 0

### WR-02 judgment: RSA key generation under the gate versus LIVE-04

LIVE-04 as written in REQUIREMENTS.md is: a census of gated and exempt operations; refusal answers per surface and the early check before veto hooks (BEH-EA-287) unchanged; ADR-EA-041 revised with the lock order and a per-backend guarantee table. It says nothing about IO under the gate, and key generation breaks none of its three parts (census updated, answers and early-check order unchanged, ADR revised to 1.11). **No conflict with LIVE-04 as written.**

The "no IO or veto hook runs under the lock" clause lives in ROADMAP SC1 (Phase 11) and in the `OrganizationLiveGate.ts` header and ADR Consequences paragraph. Against that wording:

- Veto hooks: none run under the gate. Intact.
- IO: the added work is RSA-2048 key generation and certificate assembly (CPU-bound, no external service) plus a sealed insert on the gate's own connection. It is a literal departure from "no IO", and the cost it creates is exactly the one the clause guards: a deletion queued behind a signing create waits for the key generation, and that organization's later writers wait behind the deletion. It is bounded to human-rate admin writes of signing SAML connections, and the hold time is not measured (ADR 1.11 says so).
- It was an explicit, recorded decision (14.1 CONTEXT D-01, ADR-EA-041 1.11 revision note), made because gating the key write is what CEN-01 requires, and the alternative (generate before the gate, insert under it) trades wasted keys on refusal.

Verdict: accepted deviation, recorded as an override, not a gap. **Residual documentation drift (WARNING, no gap):** the `OrganizationLiveGate.ts` header ("run no veto hook and no IO inside it") and the ADR Consequences paragraph for Decision 10 ("which is why no IO or veto hook runs under the gate") are now untrue as unqualified statements, and `14.1-REVIEW-DISPOSITION.md` still lists WR-02 as `open`. Recommended follow-up (either): pre-generate the key in `prepare` and keep only `saveSpKey` under the gate, or amend those two sentences to name the signing-connection exception. The override above stands on D-01 as the recorded acceptance; it was not re-confirmed with the maintainer by this verification, so confirm it if the roadmap wording is to stay as is.

### Deferred Items

None.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `packages/sql/src/SqlStore.ts` `atomicallyShared` | shared twin of `atomically` | VERIFIED | wired from `OrganizationRecords.ts:500` |
| `packages/organization/src/OrganizationRecords.ts` `withGateShared/Exclusive` | both twins, key built once | VERIFIED | key :166, SQL :500-502, memory :294-295 |
| `packages/organization/src/OrganizationLiveGate.ts` | gate service, `OrganizationGone` | VERIFIED | depends on `OrganizationRecords` only; consumed by 13 call sites across organization, scim, saml |
| `packages/test/src/Rendezvous.ts` | waiter, hold, latch helpers | VERIFIED | in use by the four race suites |
| `11-CENSUS.md`, `11-census-check.sh` | census and passing cross-check | VERIFIED | script exit 0, `sites=35 gated=16 missing=0` |
| `spec/decisions/041-domain-store-ports.md` | Decision 10, order, table | VERIFIED | Rev 1.11 |

### Key Link Verification

| From | To | Via | Status |
|------|----|-----|--------|
| each organization child write (G1-G16) | `OrganizationLiveGate` | `liveGate.child(orgId)` | WIRED (12 sites) |
| `OrganizationDirectory.delete` | gate | `liveGate.deletion` (:356) | WIRED |
| `ScimConnections.create` | gate | `liveGate.child` (:117), no protocol | WIRED |
| SCIM group/user units | gate | via `OrganizationTeams.applyRoster`/`create`, `OrganizationMembers.add` | WIRED |
| `OrganizationLiveGate` | key text | `OrganizationRecords.withGateShared/Exclusive` only | WIRED |
| `11-census-check.sh` | `11-CENSUS.md` | every lock/gate site is a cited `file:line` | WIRED |
| ADR-EA-041 Decision 10 | census | cites `11-CENSUS.md` | WIRED |

### Data-Flow Trace (Level 4)

Not applicable. The liveness read is a real `orgs.findById` records query.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Typecheck | `npx tsc -b tsconfig.json` | exit 0 | PASS |
| Organization, SCIM, SAML, SQL suites (memory and SQLite; Postgres cases skipped) | `npx vitest run packages/organization packages/scim packages/saml packages/sql` | 1942 passed, 63 skipped, 0 failed | PASS |
| Census cross-check | `bash 11-census-check.sh` | `sites=35 gated=16 missing=0`, exit 0 | PASS |
| Error-tag gate | `pnpm check:error-tags` | exit 0 | PASS |
| Spec gate | `pnpm spec:verify:strict` | PASS 32, FAIL 0 | PASS |
| Postgres race suites | not run here (no Docker/Postgres per constraint) | recorded: 14.1 close, 3 full-parallel runs, 7140 passed each | PASS (recorded) |

### Probe Execution

No declared probe scripts; skipped.

### Requirements Coverage

All five IDs are declared in PLAN frontmatter (11-01: LIVE-03, 04; 11-02: LIVE-01; 11-03: 01, 03, 04; 11-04: 01, 02, 03; 11-05: 01, 03, 04; 11-06: 01, 04; 11-07: 04, 05; 11-08: 03, 05). REQUIREMENTS.md lists LIVE-01..05 as `[x]` and maps each to Phase 11 / Complete. No orphaned requirement.

| Requirement | Source Plan | Status | Evidence |
|-------------|-------------|--------|----------|
| LIVE-01 | 11-02..11-06 | SATISFIED | truths 1, 2 |
| LIVE-02 | 11-04 | SATISFIED | truth 3 |
| LIVE-03 | 11-01, 03, 04, 05, 08 | SATISFIED | truth 10 (recorded runs; not re-run here) |
| LIVE-04 | 11-01, 03, 05, 06, 07 | SATISFIED | truths 4, 5, 6, 7, 8; the SC1 "no IO" tension is truth 7 |
| LIVE-05 | 11-07, 11-08 | SATISFIED | truth 9 |

### Anti-Patterns Found

None blocking. No new `TBD`/`FIXME`/`XXX` in the gate files. Open review items from Phase 11 are unchanged (IN-02 sleep offsets, test hardening). Open Phase 14.1 review WR-02 (above) is a documentation and design-cost warning, not a gap.

### Human Verification Required

None required for the verdict. Optional: confirm the D-01 acceptance of RSA generation under the gate against ROADMAP SC1 wording (see WR-02 judgment). CI confirmation stays open (no git remote).

### Gaps Summary

No open gaps. Everything Phase 11 guaranteed still holds in the current code: one gate service over one lock key built in one place, shared for child writes and exclusive for deletion, SQLite and memory re-check without a lock, surface answers unchanged, vetoes before the gate, SCIM on the gate directly, census check green at 35 sites and 16 gated, ADR-EA-041 at 1.11. The growth since the first pass (active-organization pointer, SAML session, SAML signing key, `gated` no-domain lifecycle update) is Phase 14.1 closing census findings F1-F8, and the census documents it.

---

_Verified: 2026-12-03T12:40:00Z_
_Verifier: Claude (gsd-verifier)_

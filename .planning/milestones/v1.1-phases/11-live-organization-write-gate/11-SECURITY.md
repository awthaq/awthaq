---
phase: "11"
slug: "live-organization-write-gate"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-02"
---

# Phase 11 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

The phase changes production code in three plugins (`packages/organization/src`, `packages/scim/src`, `packages/sql/src`) and the test harness (`packages/test/src/Rendezvous.ts`), adds no schema migration and no dependency, and revises spec documents. The threats concern tenant integrity: whether a child row can be written into an organization that is gone or suspended, whether the gate leaks or stalls, and whether the documented guarantees match the code.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Organization child writes → organization liveness | Every insert of an organization-owned row runs under `OrganizationLiveGate.child` (shared lock plus in-lock re-check); deletion takes the gate exclusively | Organization id, liveness (gone / suspended) |
| Veto hooks (plugin and application code) → the gate | No veto hook runs while the gate is held, so a slow or hostile hook cannot stall a deletion | Hook payloads, team id |
| SCIM bearer → SCIM connection create | Token minted only for a live organization; token and hash prepared outside the lock | SCIM token hash, organization id |
| organization plugin → saml/scim plugins | The gate is the tenth exposed system module (ADR-EA-040); other plugins never read organization records | Organization id, `OrganizationGone` (internal, never on the wire) |
| Working tree → git history | Commits from a tree holding untracked tool directories | Source, tests, spec, planning documents |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-11-01 | Tampering | held race cases and moved race files | high | mitigate | Held cases committed before any `src` change (`3bb63936`..`f446abd6`, 11-01 pre-gate outcome table); moved files' assertion hunks unchanged (11-01-SUMMARY diff list); each kind flipped in its gate commit with unchanged expected objects (11-03..11-06) | closed |
| T-11-02 | Denial of service | waiter and latch in a shared database | low | mitigate | `packages/test/src/Rendezvous.ts` per-run latch keys, per-suite triggers dropped in `Effect.ensuring`; `Rendezvous.test.ts` 4/4 on Postgres | closed |
| T-11-03 | Information disclosure | git staging (all plans) | medium | mitigate | `git diff --name-only 64501330 HEAD` has no `.reports/`, `.claude/`, `.scratch/`, `.codex/`, `.agents/`, `examples/prototype-devtools/`, `.planning/config.json`/`state.json` or `*.iter*.md` path; stash list unchanged | closed |
| T-11-04 | Tampering | `OrganizationLiveGate.child` | high | mitigate | `OrganizationLiveGate.ts:68-75` reads `findById` inside `orgs.withGateShared(organizationId)` and fails `OrganizationGone` before the effect; `OrganizationLiveGate.test.ts` (memory/SQLite) and the Postgres lock probe | closed |
| T-11-05 | Information disclosure | `OrganizationGone` | medium | mitigate | One failure for gone and suspended (`OrganizationLiveGate.ts:10,38`); mapped per surface (`OrganizationMembers.ts:250`, `OrganizationInvitations.ts:462,627`); tag absent from `packages/api/src`; `pnpm check:error-tags` none shared | closed |
| T-11-06 | Denial of service | exclusive deletion lock | medium | mitigate | Deletion through `liveGate.deletion` first (11-02); nested shared grant case `SqlStore.test.ts:331`; held-to-outermost case `:293` | closed |
| T-11-07 | Elevation of privilege | membership or invitation row orphaned into a deleted organization | high | mitigate | G1/G2/G4 through `liveGate.child` (11-03); hook-gap and both interleavings green on Postgres with zero child rows (`OrganizationLiveGate.sql.test.ts`); three counted full runs in 11-08 | closed |
| T-11-08 | Information disclosure | refusal answers | medium | mitigate | In-lock refusal mapped to each early-check answer; `OrganizationMembers`/`Invitations`/`Roles` test files unedited since `e3f5148b` (11-03-SUMMARY numstat) | closed |
| T-11-09 | Denial of service | IO or hooks under the shared lock | medium | mitigate | Gate wraps only the record write or existing unit (11-03); structural test `OrganizationLiveGate.sql.test.ts:805-808` | closed |
| T-11-10 | Spoofing | domain claims left by an update racing deletion | high | mitigate | `OrganizationConnectionLifecycle.ts:308,337` gate before the claim lock (`DomainClaims.ts:221`); deletion-holding update case asserts zero claim rows (11-04) | closed |
| T-11-11 | Information disclosure | SCIM token minted for a gone organization | high | mitigate | `ScimConnections.ts:116-117`: `SecretHash.digest` before `liveGate.child`; early refusal kept; `ScimConnectionGate.test.ts` unedited; no `scimProtocol` left (grep count 0) | closed |
| T-11-12 | Denial of service | lock order gate vs claim lock | medium | mitigate | Gate key (`OrganizationRecords.ts:165`) taken before `organization_domain_claim:org:` (`DomainClaims.ts:221`); Postgres cases in both orders settle without timeout (11-04, 11-08) | closed |
| T-11-13 | Tampering | team and team-membership rows orphaned into a deleted organization | high | mitigate | G6/G7/G8 through `liveGate.child` (11-05); every held team case flipped with zero child rows; `it.effect.fails`/`it.live.fails` count 0 | closed |
| T-11-14 | Denial of service | slow or hostile veto hook holding the gate | high | mitigate | Roster veto before the unit (11-05); structural test `OrganizationLiveGate.sql.test.ts:805-808`, mutation-checked red when the veto moved back | closed |
| T-11-15 | Repudiation | hook consumers relying on the old timing | low | mitigate | `.changeset/team-roster-veto-before-create.md` with a `Migration:` paragraph; `BeforeAddTeamMember` JSDoc (11-05) | closed |
| T-11-16 | Denial of service | `BeforeUpdateTeam` under the gate (SCIM) | high | mitigate | User decision option A (11-06): rename folded into `applyRoster`; `ScimLiveGate.sql.test.ts:100-101` green on Postgres (was red: `held: ['BeforeUpdateTeam','BeforeUpdateTeam']`) | closed |
| T-11-17 | Tampering | refusal precedence or memory leftovers changing silently | medium | mitigate | Human checkpoint; `.changeset/scim-group-change-order.md` states the difference; `ScimAtomicity.test.ts` unedited since `e3f5148b`; BEH-EA-348 rewritten (30-scim 1.9) | closed |
| T-11-18 | Tampering | a future insert path added without the gate | high | mitigate | `11-census-check.sh` prints `sites=33 gated=13 missing=0`, fails on an uncited site (three scratch mutations exited 1); ADR-EA-041 Decision 10; plugin-authoring rule | closed |
| T-11-19 | Repudiation | documented guarantees overstating the code | medium | mitigate | ADR-EA-041 1.8 per-backend table (memory sequential only); F2/F5 recorded as deadlock candidates, reasoned not reproduced; `pnpm spec:verify:strict` PASS 32 | closed |
| T-11-20 | Repudiation | race guarantees claimed from flaky evidence | medium | mitigate | Three consecutive counted full-parallel Postgres runs (6928 passed, 0 `StoreUnavailable` each); the uncounted first attempt and its flake ruling recorded verbatim in 11-08-SUMMARY; CI confirmation recorded open | closed |
| T-11-21 | Tampering | gates passed by editing config or pins | medium | mitigate | `knip.json` unchanged; knip baseline `Unused files (165)` untracked only; pins edited only harness-side with `Pin change` paragraphs (11-02, 11-04) | closed |
| T-11-SC | Tampering | npm/pip/cargo installs | low | accept | No `package.json` or `pnpm-lock.yaml` change in `64501330..HEAD` | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-11-01 | T-11-SC | No dependency changes in this phase | plan-time register (all plans) | 2026-12-02 |

*Accepted risks do not resurface in future audit runs.*

Noted, not threats closed here: findings F1 (`saml_sp_key`, `saml_session`, `organization_active_context` ungated by decision), F2/F5 (deadlock candidates) and F3 (`moveTeam` closure race) are recorded in `11-CENSUS.md` as follow-ups; the race guarantees are confirmed on local Debian `postgres:16` only (no git remote).

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-02 | 22 | 22 | 0 | secure-phase (L1 short-circuit, orchestrator) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-02

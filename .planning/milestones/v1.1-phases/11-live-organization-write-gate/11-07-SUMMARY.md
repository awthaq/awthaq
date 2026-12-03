---
phase: 11-live-organization-write-gate
plan: 07
subsystem: spec
tags: [census, adr-ea-041, lock-order, postgres, advisory-locks, spec, live-gate]
status: complete

requires:
  - phase: 11-live-organization-write-gate
    provides: "the gate and every gated site (11-02..11-06), the 11-01 pre-gate outcome table, the 11-06 option-a decision and BEH-EA-348 wording"
provides:
  - "11-CENSUS.md: G1-G13 gated, X1-X24 exempt, 33-site lock inventory, lock order with the Q4 points re-checked, nested units, answer changes, findings F1-F7, LIVE-05 record"
  - "11-census-check.sh: read-only cross-check of the census against packages/*/src"
  - "ADR-EA-041 Revision 1.8 (Decision 10, per-backend guarantee table), ADR-EA-040 Revision 1.5, traceability Revision 1.100"
  - "28-tenancy 1.17, 35-organization 1.13, 30-scim 1.9, docs/plugin-authoring.md and the organization README say what shipped"
affects: [11-08]

actuals:
  tokens: 45900
  tasks: 3
  commits: 3
plan_head_before: c10b5dd22fbb04a49eab393d36c5566713b77615
plan_head_after: 156f2039659b74e60a642982ac195f9046a353f2

tech-stack:
  added: []
  patterns:
    - "census cross-check: every lock and gate site in packages/*/src is a file:line in a markdown table; the script fails on a missing site, a missing or repeated row, or the gate key text built outside OrganizationRecords"
    - "the ADR names file paths without line numbers and points at the census for the per-site inventory, so it does not go stale"

key-files:
  created:
    - .planning/phases/11-live-organization-write-gate/11-CENSUS.md
    - .planning/phases/11-live-organization-write-gate/11-census-check.sh
  modified:
    - spec/decisions/041-domain-store-ports.md
    - spec/decisions/040-plugin-exposes-domain-services.md
    - spec/traceability.md
    - spec/behaviors/28-tenancy.md
    - spec/behaviors/35-organization.md
    - spec/behaviors/30-scim.md
    - docs/plugin-authoring.md
    - packages/organization/README.md

key-decisions:
  - "ADR-EA-041 Decision 10 describes the records pair as shipped (withGateShared, withGateExclusive, not the plan's withLive/withDeletion) and is inserted after decision 8 in the file's existing 7, 9, 8 order"
  - "Exempt rows carry ids X1-X24 and a unique operation name; the roster apply empty edge is recorded under the gated G8 (it is gated since 11-05), not as an exempt row"
  - "F2, F3 and F5 stay findings with their evidence, labelled reasoned and not reproduced; the census never claims an exempt operation cannot deadlock"

requirements-completed: [LIVE-04]
# LIVE-05 is shared with 11-08 and is not marked complete here (its finding is recorded in 11-CENSUS.md section 10).

duration: 35 min
completed: 2026-12-02
---

# Phase 11 Plan 07: Census, ADR-EA-041 Revision 1.8 and the behavior revisions

**A markdown census of every organization child write (13 gated, 24 exempt, each with `file:line`, refusal and outage answers, tests and reasons), a read-only script that fails when any lock or gate site in `packages/*/src` is missing from it, and ADR-EA-041 Revision 1.8 with Decision 10 (key `organization_live:org:<id>`, lock order `G < C < K_inv < K_mem/K_own < K_role < K_team`, per-backend guarantee table), with the behavior, traceability, docs and README revisions that say what shipped.**

## Accomplishments

- **Census (`ded7b791`)**: sections for gated operations (G1-G13: gate call site or the gated call a nested id reaches plus its caller line, refusal answer, outage answer, red-first or green-only, test names, flip commit), exempt operations (X1-X24, each with a reason), the 33-site lock inventory, the lock order with the ten Q4 proof points re-checked against the final code (each with its line and whether it is measured or reasoned), nested units (G3, G12, G13 per 11-06's option-a), the team-create roster veto timing, five race-window answer changes (A1-A5), findings F1-F7 plus the two deferred ideas, and the LIVE-05 record ("shrink not taken").
- **Script (`ded7b791`)**: checks (a) every non-comment `SqlStore.atomically(`, `SqlStore.atomicallyShared(`, `pg_advisory` and `liveGate.child(`/`liveGate.deletion(` site is a census `file:line`, (b) each of G1-G13 is exactly one row, (c) no exempt id or operation name repeats, (d) `organization_live:` appears outside comments only in `OrganizationRecords.ts`, (e) the needles `pg_advisory_xact_lock_shared`, `organization_live:org:` and the lock-order string are present. It honours a `CENSUS_DOC` override for the mutation check.
- **ADR and traceability (`da5f3db0`)**: ADR-EA-041 1.7 to 1.8 (Decision 10 with shape, order, no IO or veto hook under the gate, the per-backend table, a Consequences paragraph, a revision note keeping the draft's "Unmeasured" caveat with the re-request half now measured), ADR-EA-040 1.4 to 1.5 (note), traceability 1.99 to 1.100 (rows for `OrganizationLiveGate.test.ts`, `OrganizationLiveGate.sql.test.ts`, `ScimLiveGate.sql.test.ts`, `Rendezvous.test.ts`; the `SqlStore.test.ts` row, the BEH-EA-287 concurrency row and the ADR-EA-041 row extended).
- **Behaviors, docs, README (`156f2039`)**: 28-tenancy 1.16 to 1.17 (BEH-EA-237), 35-organization 1.12 to 1.13 (BEH-EA-285, BEH-EA-287, roster timing), 30-scim 1.8 to 1.9 (connection create takes the gate directly; BEH-EA-348 memory note with 11-06's wording), a sentence in `docs/plugin-authoring.md`, "nine" to "ten" system modules and the lifecycle requirement list in the organization README.

## Verification

Census check, run twice (outputs compared with `cmp`, identical): `sites=33 gated=13 missing=0`, exit 0. Task 1's `<verify>` chain (both runs, `cmp`, `grep -q "missing=0"`) printed `VERIFY_OK`.

Scratch-copy mutations (copies in the session scratchpad, not committed), each pointed at with `CENSUS_DOC`, each exits 1:

| Mutation | Output |
|---|---|
| delete the G5 row | `gated id G5 is 0 rows, expected 1`, `sites=33 gated=12 missing=1` |
| duplicate the X2 operation name under a new id | `duplicate exempt operation: member \`remove\` (and leave)` |
| change the cited `TeamRecords.ts:1020` to `:1` | `missing packages/organization/src/TeamRecords.ts:1020`, `sites=33 gated=13 missing=1` |

`pnpm spec:verify:strict` after each of tasks 2 and 3: `PASS: 32   FAIL: 0   SKIP: 0 (strict: skips count as failures)`; "Document Control revision is current: 117 document(s) checked", "enforcement cells vs tree: 485 cited path(s) agree with the tree".

## Acceptance criteria (re-measured)

- Task 1: gated rows `grep -cE "^\| *G(1[0-3]|[1-9]) *\|"` = 13; `G < C < K_inv` lines = 1; `shrink not taken` lines = 1; the mutation check above.
- Task 2: `| Revision | 1.8 |` in ADR-EA-041 = 1; `organization_live:org:` = 3; `Decision 10` = 3; `| Revision | 1.5 |` in ADR-EA-040 = 1; `OrganizationLiveGate.sql.test.ts` in traceability = 3; `| Revision | 1.100 |` = 1; strict check `FAIL: 0`, PASS 32 (the baseline).
- Task 3: `| Revision | 1.17 |` = 1, `| Revision | 1.13 |` = 1, `| Revision | 1.9 |` = 1; `OrganizationLiveGate` in 30-scim = 2 and in `docs/plugin-authoring.md` = 1; `exposes nine *system* modules` in the README = 0.

## Baselines re-measured at HEAD (plan baselines were `@e3f5148b`, before 11-01 to 11-06)

- Revisions at HEAD before my edits matched the plan's expectation, so each file took exactly the planned next number: ADR-EA-041 1.7, ADR-EA-040 1.4, 28-tenancy 1.16, 35-organization 1.12, 30-scim 1.8, traceability 1.99. No file carried a different number.
- Lock and gate sites in `packages/*/src` at HEAD `c10b5dd2` (comment lines excluded): 33 = 11 `liveGate.child`/`deletion` call sites + 2 records-pair sites + 2 `SqlStore` primitive lines + 9 organization-scope `SqlStore.atomically` sites (claims 3, invitation 1, membership 3, role 1, team 1) + 7 other plugins' sites (admin 1, sessions 2, qadi 1, two-factor 2, webhooks 1) + 2 `Rendezvous.ts` test-harness lines. The gate key text outside `OrganizationRecords.ts`: 0 lines.
- `bash .planning/phases/08-baseline-and-go-no-go-measurements/08-lock-sites-check.sh` now prints `sites=21 missing=9` and fails on `gate key already used`: the Phase 8 draft predates the gate; it is a closed Phase 8 artifact and the census replaces its inventory (F7). Not edited.

## Findings carried (all recorded in `11-CENSUS.md`, none changed)

- **No gated/exempt mismatch with the code**: every `INSERT INTO` of an organization-owned table is reached only from a gated site or is an exempt creation of a brand-new id (organization create); a scan for other callers of the records' `create`, `createTeam` and `addTeamMember` found none outside the gated modules.
- **F2** (`removeTeam` against deletion) and **F5** (account erasure against deletion): deadlock candidates, statement order cited, reasoned and not reproduced; no reorder (orchestrator resolution 2). **F3** (`moveTeam` closure rows): residual orphan possible in one interleaving, reasoned, recorded. **F1**: `saml_sp_key`, `saml_session`, `organization_active_context` ungated (deferred); `scim_resource` has no standalone write path at HEAD (both callers sit inside gated units).
- The plan's flagged exempt "empty edge" is resolved the other way: roster apply is gated even when empty (11-05), so it is recorded as an edge under G8 and as answer change A3, not as an exempt row.
- Test coverage honesty: P7 (connection remove against deletion) is reasoned only; G12 has no dedicated race case (covered through G6 and the structural case); the identical-domains update boundary (G10 versus X15) has no dedicated test (verification: backstop).

## Deviations from Plan

### Form-only

**1. Records pair names.** The plan text says `withLive`/`withDeletion`; the code and ADR use the shipped `withGateShared`/`withGateExclusive`. The ADR and census describe the code.

**2. Exempt rows use ids X1-X24 with a unique name column** so the script can check "every exempt operation exactly once"; the plan did not fix an id scheme.

**3. Python was used for the multi-line, one-line-table spec edits** (the Change History cells are single very long lines); every replacement is asserted to match exactly once before writing.

No behavioural deviation, no auto-fix, no auth gate, no checkpoint. **Total deviations:** 0 behavioural, 3 form-only. **Impact:** none.

## Known Stubs

None.

## Threat Flags

None. T-11-18 (an insert path added without the gate) is mitigated by `11-census-check.sh`, ADR Decision 10 and the plugin-authoring sentence; T-11-19 (guarantees overstating the code) by the per-backend table (memory: sequential only), F2, F3 and F5 recorded as reasoned candidates with their evidence, and the strict spec check.

## Issues Encountered

`pnpm spec:verify:strict` exceeded the foreground timeout once (task 3, run in a chain with the census script) and completed in the background with the same result; nothing was re-run needed.

## Next Phase Readiness

Ready for 11-08 (phase close: close gates, three consecutive full-parallel `pnpm test:pg` runs, `11-VALIDATION.md`, LIVE-03 and LIVE-05). `11-census-check.sh` is one of 11-08's close gates; run it from anywhere inside the repo. LIVE-04 is complete with this plan.

## Self-Check: PASSED

Created files exist (`11-CENSUS.md`, `11-census-check.sh`); modified spec, docs and README files exist; commits `ded7b791`, `da5f3db0`, `156f2039` are ancestors of HEAD; `git rev-list --count c10b5dd2..156f2039` = 3 matches `commits: 3`; the census check and the strict spec check re-ran clean after the last commit.

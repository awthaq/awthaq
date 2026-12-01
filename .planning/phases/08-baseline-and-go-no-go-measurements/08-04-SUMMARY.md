---
phase: 08-baseline-and-go-no-go-measurements
plan: 04
subsystem: testing
tags: [order-by, census, keyset, collation, records, shell-check]
requires:
  - phase: 08-01
    provides: baseline gate rule and the phase base commit 28324954 against which packages/*/src is unchanged
provides:
  - 08-ORDER-CENSUS.md, the BASE-04 census (42 rows, listing count 30), exempt criteria, memory-only divergences and the outside-scope table
  - 08-order-census-check.sh, the completeness cross-check of the census against both grep hit sets
affects: [phase 13 (ORD-01..05), 08-06 (collation measurement reads ORD-Connection-2 and ORD-Saml-2)]
status: complete
commits: 3
plan_head_before: eb3760adf523fd4dd8a741723c140f2241b68d89
plan_head_after: c00cad0fe3d2ecf586051d3ee72aaa687c2fcade
actuals:
  tokens: 21000
  tasks: 3
  commits: 3
tech-stack:
  added: []
  patterns: ["census-plus-script: a markdown table is the record, a shell script proves it covers every grep hit, and a recorded mutation run proves the script goes red"]
key-files:
  created:
    - .planning/phases/08-baseline-and-go-no-go-measurements/08-ORDER-CENSUS.md
    - .planning/phases/08-baseline-and-go-no-go-measurements/08-order-census-check.sh
  modified: []
key-decisions:
  - "Listing count is 30 (21 ordered, 9 with no order at all); later phases say 'every listing in the census', never a number"
  - "The cross-check counts a hit only inside a table row, so prose and the recorded script output cannot satisfy it"
requirements-completed: [BASE-04]
duration: 28 min
completed: 2026-12-01
---

# Phase 8 Plan 04: BASE-04 ORDER BY census Summary

**A 42-row ORDER BY and memory-sort census over the 16 Records modules, with a shell cross-check that matches all 45 SQL and 35 memory-sort hit lines and goes red when a row is deleted; the listing count is 30, of which 9 have no order at all.**

## Accomplishments

- `08-order-census-check.sh`: greps both hit sets (A=45 `ORDER BY` lines, B=35 memory-sort lines, comments dropped), requires every `file:line` as a whole token in a census table row, and with no prefix also checks the 16 module names, the four named unordered listings and that the stated `**Listing count:**` equals the number of `listing` rows. Last line `A=45 B=35 rows=42 listings=30 missing=0`.
- `08-ORDER-CENSUS.md`: scope, column definitions, seven exempt criteria with their examples, 42 rows (30 `listing`, 3 `cte`, 2 `ledger`, 1 `queue`, 1 `latest-one`, 5 `internal`), the memory-only divergences, and a 17-row `Outside the Records modules` table with a reason per hit-set A line.
- Mutation run recorded: deleting row `ORD-ApiKey-1` from a copy made the script exit 1 and print `missing ApiKeyRecords.ts:248`, `:99` and `:100`.

## Findings for Phase 13

- **Nine unordered listings, not four.** Besides `InvitationRecords.listByOrganization`, `listByEmail`, `listByInviter` and `OrgRoleRecords.listByOrganization`, reading each store interface found five more with no `ORDER BY` and no memory sort: `OrganizationRecords.listByIds` (ORD-Organization-2), `MembershipRecords.listByUser` (ORD-Membership-2), `TeamRecords.listTeamMembers` (ORD-Team-5), `TeamRecords.listTeamsByUser` (ORD-Team-6) and `SamlRecords.findSessions` (ORD-Saml-4). ORD-02 covers all nine.
- Memory answers `HashMap.values` order (hash-trie order, not insertion order) for the unordered listings; SQL answers heap order. They agree only by accident.
- Webhook memory sorts use `localeCompare` (`WebhookRecords.ts:560`, `:800`) while the shared helper compares ids by code unit and SQL by database collation: three id orders for the same ties.
- `SigningKeyRecords.findCurrent` (latest-one, exempt) breaks a same-millisecond tie on `kid`, which is collation-defined on Postgres and code-unit in memory, so which key is current can differ then. Flagged for ORD-05.
- `SigningKeyRecords.ts:195` is a JWK key canonicalisation for an equality test, not a row order (the plan called it a "code-unit entry sort"); recorded as an `internal` exempt row so it is not mistaken for a listing.
- The census counts match the plan's measurement at `914ab1b0` exactly (A=45, B=35); `git diff --quiet 28324954 -- 'packages/*/src'` exits 0.

## Task Commits

1. Task 1 (tracer): cross-check script, census skeleton, OrganizationRecords rows: `06151988`
2. Task 2: the other organization Records modules: `c0c38979`
3. Task 3: remaining modules, outside-scope table, listing count, mutation check: `c00cad0f`

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] The cross-check could be satisfied by prose**
- **Found during:** Task 3
- **Issue:** the script matched a `file:line` anywhere in the document, so the exempt-criteria examples (`WebhookRecords.ts:1088`, `SigningKeyRecords.ts:470`) and, worse, the recorded mutation output under `## Cross-check` would keep a deleted row's lines "present", making the recorded mutation run unreproducible from the committed census.
- **Fix:** the script now matches only inside table rows (lines starting with `|`), which is what the plan's truth states ("in a census row or in the Outside table"). The script change was committed with the Task 3 census commit instead of census-only.
- **Files modified:** `08-order-census-check.sh`
- **Commit:** `c00cad0f`

**Total deviations:** 1 auto-fixed (Rule 1). **Impact:** none on scope; the check is stricter than the plan's wording.

## Known Stubs

None.

## Threat Flags

None. T-08-09 is mitigated (script, completeness checks, mutation run); T-08-19: each commit staged named phase-directory files only and `git diff --cached --name-only` was checked first.

## Self-Check: PASSED

- `08-ORDER-CENSUS.md` and `08-order-census-check.sh` exist; commits `06151988`, `c0c38979`, `c00cad0f` are ancestors of HEAD.
- Full check exits 0 with `A=45 B=35 rows=42 listings=30 missing=0`; prefix run for `packages/organization/src/` exits 0.
- Acceptance criteria re-run: `Listing count` line is 30, `WebhookRecords.ts:560` and `census-mutant` present, `git diff --quiet 28324954 -- 'packages/*/src'` exits 0, every row has a non-empty Tie-break cell.
- The wider `git diff 28324954 -- packages spec ...` is non-empty only because of plan 08-02's `packages/organization/test/OrganizationLiveGate.sql.test.ts`; this plan's three commits touch only the phase directory.

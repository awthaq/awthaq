---
phase: 08-baseline-and-go-no-go-measurements
plan: 06
subsystem: testing
tags: [collation, postgres, advisory-locks, adr-draft, shell-check]
requires:
  - phase: 08-01
    provides: the Debian postgres:16 container awthaq-p8-pg and the baseline the diff guards compare against
provides:
  - 08-collation-probe.sql and 08-collation-probe.sh, the BASE-06 measurement run on Debian postgres:16 16.16 (en_US.utf8)
  - 08-COLLATION.md, the verbatim output beside JS code-unit order with every differing pair and the DOM-04 and ORD-01/05 consequences
  - 08-ADR-EA-041-DRAFT.md, the paste-ready Decision 10 (gate, then domain claim, then per-store keys), Revision 1.8 Change History line and a 17-site lock inventory
  - 08-lock-sites-check.sh, the completeness check of the inventory against the source
affects: [phase 10 (DOM-04 emailDomains order), phase 11 (gate and race proofs build on the draft order), phase 13 (ORD-01/05 self-consistency assertions)]
status: complete
commits: 2
plan_head_before: c2ebd5bdc9154b50b801e9c6417fa082412b869a
plan_head_after: e207585e133f2e507e1ffc23ff3af06d6bc306c9
actuals:
  tokens: 14000
  tasks: 2
  commits: 2
tech-stack:
  added: []
  patterns: ["table-plus-script: a markdown inventory is the record, a shell script proves it covers every grep hit and goes red against an empty draft"]
key-files:
  created:
    - .planning/phases/08-baseline-and-go-no-go-measurements/08-collation-probe.sql
    - .planning/phases/08-baseline-and-go-no-go-measurements/08-collation-probe.sh
    - .planning/phases/08-baseline-and-go-no-go-measurements/08-COLLATION.md
    - .planning/phases/08-baseline-and-go-no-go-measurements/08-ADR-EA-041-DRAFT.md
    - .planning/phases/08-baseline-and-go-no-go-measurements/08-lock-sites-check.sh
  modified: []
key-decisions:
  - "Gate key is organization_live:org:<id>, hashed with hashtextextended(key, 0) for both the shared (child writes) and exclusive (deletion) modes; taken first, then organization_domain_claim:org:<id>, then per-store keys ascending by key; no unit upgrades shared to exclusive; no IO or veto hook under any lock"
  - "Organization creation takes no gate and suspension takes no gate lock (the in-lock re-check refuses a suspended organization)"
  - "The memory twin and SQL disagree on domain and kid order on en_US.utf8 (9 of 36 and 14 of 45 pairs); COLLATE C equals JS code-unit order; keyset seek is self-consistent under the database collation, so DOM-04 and ORD-01/05 assert self-consistency, not JS order"
requirements-completed: [BASE-06, BASE-07]
duration: 20 min
completed: 2026-12-01
---

# Phase 8 Plan 06: BASE-06 collation measurement and BASE-07 lock-order draft Summary

**On Debian postgres:16 (16.16, en_US.utf8) domain-shaped and kid strings order differently from JS code-unit order (9 of 36 and 14 of 45 pairs; `COLLATE "C"` matches JS), keyset seek stays self-consistent, and a paste-ready ADR-EA-041 Decision 10 fixes the lock order gate, then domain claim, then per-store keys, backed by a 17-site checked inventory.**

## Accomplishments

- `08-collation-probe.sql` and `.sh`: TEMP tables only; prints `VERSION|`, `COLLATE|awthaq|en_US.utf8`, `PG|` and `PGC|` orders for 9 domain and 10 kid strings, `SEEK|` consistency lines (ties included), then the JS code-unit order (`JS|`) and `DIFF|` lines. Result: `DIFF|domain|pg-vs-js=differs`, `DIFF|kid|pg-vs-js=differs`, both `pgc-vs-js=same`, both `SEEK|...|consistent=t`.
- `08-COLLATION.md`: verbatim output, side-by-side tables, the differing pairs listed, why a TEMP text column stands for the real columns (no `COLLATE` clause in any migration; only `AuditLogStoreSql.ts:132` and `RelayCursorStoreSql.ts:47` compare bytes), consequences for DOM-04 (memory `.sort()` at `ConnectionRecords.ts:186` and `SamlRecords.ts:263` against SQL `ORDER BY domain` at `:593` and `:710`) and ORD-01/05, and assumption A5 (floating CI tag). Includes the `kid` tie-break shape for `packages/jwt/src/SigningKeyRecords.ts:470`, `:480` (SQL, collation-defined) against `:171` (memory, code-unit). Recorded, not fixed.
- `08-ADR-EA-041-DRAFT.md` and `08-lock-sites-check.sh`: Decision 10, 17-row lock inventory (the SQL primitive, the membership, domain-claim, role, team and invitation keys, and the keys outside organization scope), six present-code facts with `file:line`, the Revision 1.8 Change History line, a Consequences note, and the unmeasured A2 caveat. The script's last line is `sites=17 missing=0`; run against an empty draft it reports 17 missing and the absent key strings and exits non-zero.

## Task Commits

1. Task 1 (tracer): collation probe, runner and record: `2b7fff48`
2. Task 2: lock-order draft and lock inventory check: `e207585e`

## Deviations from Plan

None - plan executed exactly as written.

Notes (not deviations): `git diff --quiet 28324954 -- packages` exits 1 at this HEAD because plan 08-02 added `packages/organization/test/OrganizationLiveGate.sql.test.ts`; this plan added nothing under `packages/` and `git status --short -- packages spec` is empty. `git diff --quiet 28324954 -- spec features examples docs .changeset knip.json scripts` exits 0. The probe output also carries psql's `Output format is unaligned.` and command-tag lines; they are recorded verbatim.

## Known Stubs

None.

## Issues Encountered

None.

## Next Phase Readiness

Ready for 08-03 and 08-07 (the remaining plans of the phase). Phase 11 applies the draft once to `spec/decisions/041-domain-store-ports.md`; Phase 10 reads 08-COLLATION.md for DOM-04.

## Self-Check: PASSED

Created files exist (five under the phase directory), commits `2b7fff48` and `e207585e` are on `main`, `08-collation-probe.sh` prints 7 `COLLATE|DIFF|SEEK|` result lines, `08-lock-sites-check.sh` exits 0 with `sites=17 missing=0`.

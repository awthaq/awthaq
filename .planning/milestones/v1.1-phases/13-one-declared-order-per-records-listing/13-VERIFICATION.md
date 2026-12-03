---
phase: 13-one-declared-order-per-records-listing
verified: 2026-12-03T04:25:00Z
status: passed
score: 5/5 must-haves verified
covered_files:
  - .planning/phases/13-one-declared-order-per-records-listing/13-01-PLAN.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-01-SUMMARY.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-02-PLAN.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-02-SUMMARY.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-03-PLAN.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-03-SUMMARY.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-04-PLAN.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-04-SUMMARY.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-05-PLAN.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-05-SUMMARY.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-06-PLAN.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-06-SUMMARY.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-07-PLAN.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-07-SUMMARY.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-08-PLAN.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-08-SUMMARY.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-09-PLAN.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-09-SUMMARY.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-10-PLAN.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-10-SUMMARY.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-11-PLAN.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-11-SUMMARY.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-12-PLAN.md
  - .planning/phases/13-one-declared-order-per-records-listing/13-12-SUMMARY.md
  - packages/ports/src/Keyset.ts
  - packages/sql/src/KeysetSql.ts
  - packages/test/src/RecordsContract.ts
  - packages/test/src/internal/contract.ts
covered_digest: "v4:sha256:d88f4fb04348a5221753e3a4f20f5454bad61efbb6af617782f266f5a93ee181"
behavior_unverified: 0
overrides_applied: 0
---

# Phase 13: One declared order per Records listing Verification Report

**Phase Goal:** Every Records listing declares its order once, and both the memory comparator and the SQL `ORDER BY` derive from that declaration, with the records contract refusing a listing that declares none.
**Verified:** 2026-12-03T04:25:00Z
**Status:** passed (all five truths verified in the code; hosted CI confirmation is open because no git remote exists, recorded as in Phases 8-12, not a gap)
**Re-verification:** No, initial verification

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria, the contract)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | A listing declares its order once (order-only `Keyset` declaration for unpaged lists); memory sort and SQL `ORDER BY` derive from it; each string key states canonical vs collation; `COLLATE "C"` still unused | VERIFIED | `packages/ports/src/Keyset.ts`: `Order<Row>` (keys only), `Declaration extends Order` with `cursorOf`, `Text = "canonical" \| "collation"`, `TextOf<V>` makes `text` required for a string key and refused otherwise (compile-time; `KeysetOrder.types.test.ts`), `sorted`, `reverse`, `window`. `packages/sql/src/KeysetSql.ts`: `orderBy(order)` renders each key in its own direction through the client's identifier escaping, and `make` reuses it. Adopters use `Keyset.sorted(<x>Order, rows)` in memory and `ORDER BY ${KeysetSql.orderBy(<x>Order)(sql)}` in SQL (37 `sorted`/`window`/`reverse` call sites; Invitation, OrgRole, Team, Membership, Saml, Scim, Webhook, ApiKey, Device, SigningKey, Passkey and the plugin template all grep to this pair). `grep COLLATE packages/*/src examples/plugin-template/src` finds only the pre-existing AuditLog and RelayCursor byte-order reads (out of scope, named in the spec); `KeysetSql` writes none. |
| 2 | Every census listing adopts a declaration or is exempt with a recorded reason; the four unordered Invitation/OrgRole listings are deterministic; `WebhookRecords` has no `localeCompare` and its paging agrees with itself | VERIFIED | `13-order-census-check.sh` run now: `rows=65 listings=28 operations=39 missing=0`, exit 0. `--end` run now: `chronological=0 localeCompare=0 handwritten=12 cited=12 offenders=0`, exit 0 (the 12 left-over hand-written lines are queue claim, ledger, internal sort, sorted-in-code and `listUnused`, each cited with a reason in 13-ORDER-CENSUS.md `## End state`). `invitationOrder` (3 listings: `InvitationRecords.ts:283,291,299` memory, `:479,487,495` SQL) and `orgRoleOrder` (`OrgRoleRecords.ts:195`, `:313`) derive both sides. `grep localeCompare packages/*/src` hits only `cli/src/Import.ts` (not a Records listing). `WebhookRecords.deliveryOrder` is a `Keyset.Declaration` driving `listDeliveries` on both adapters; `dueOrder` compares ids by code unit. |
| 3 | `RecordsContract` fails a list operation with no declared order and runs one generated equal-`createdAt` case per declared listing on memory, SQLite and Postgres; `RecordOrderPins` deleted only in the commit that proves the generated cases assert the same orders | VERIFIED | `RecordsContract.ts` `VerdictFor` removes `read` from any operation whose success is an array, a `Page` or `{ items }`, so a listing without `list` (declared order, or `unordered` with a reason) does not compile; `internal/contract.ts` `classify` throws when an `unordered` reason is blank and registers `<op> [list]: the declared order (...) on tied rows` for every declared order; `RecordsContract.list.types.test.ts` holds the refusal/acceptance pairs. 48 `list:` verdicts across the contract suites, 6 `unordered` with reasons. The runner registers each case in `memory` and `sql` modes (and Postgres through `test:pg`). Pin deletion: commit `19952b37` deletes the four `RecordOrderPins.test.ts` files (412 deletions) and its body carries the `13-pin-map-check.sh --run` output (11 `ok`) plus a five-mutation log showing generated cases and pins both fail. Run now: targeted vitest over RecordsContract.list, KeysetOrder, KeysetSqlOrder, webhooks/organization contracts and scim: 19 files passed, 1051 tests passed. `13-cases-kept.sh` over all 19 modified contract suites: no case name lost. |
| 4 | Membership `offset` and SCIM `startIndex` stay on the wire with `ORDER BY` derived from the declaration; cursor wire goldens unedited; plugin template and `docs/plugin-authoring.md` show the declaration | VERIFIED | `MembershipRecords.ts:514`: `ORDER BY ${KeysetSql.orderBy(r.descending ? descendingMembership : membershipOrder)(sql)} LIMIT ... OFFSET ...`, with `descendingMembership = Keyset.reverse(membershipOrder)`; `ScimRecords.ts:656`: `ORDER BY ${KeysetSql.orderBy(linkOrder)(sql)} LIMIT ${r.limit} OFFSET ${r.offset}`. Only one admin test file differs from the phase base (`packages/admin/test/contract/ImpersonationRecords.ts`, a contract suite re-arranged by the review fixes, no case name lost); no golden or wire test file changed, and the pre-existing `Keyset.types.test.ts` and `KeysetSql.test.ts` are text-line-neutral against the base. `examples/plugin-template/src/Template.ts:120` declares `noteOrder`, used at `:203` and `:254`; `docs/plugin-authoring.md:282` documents `Keyset.key`, `text`, `sorted`, `orderBy`, and the `list` verdict. |
| 5 | BEH-EA-036 reconciles the `COLLATE "C"` sentence with the lock-out; v1.0 open `kid` item closed as accepted; confirmed on the Debian `postgres:16` CI image | VERIFIED | `spec/behaviors/05-persistence-stratum.md:144` "Collation and precision" states canonical keys are asserted exactly, collation keys self-consistent, `COLLATE "C"` not used (SQLite rejects it), the audit log byte-order read separate; `.planning/milestones/v1.0-FOLLOWUP.md:31` closes the `kid` item "as accepted (self-consistent), Phase 13 (ORD-05)" with the original text kept. Debian `postgres:16` evidence: local full `pnpm test:pg` recorded green in 13-12-SUMMARY; the fresh full run at HEAD c1031347 is green (7074 and 1588 passed, see Postgres confirmation); hosted CI confirmation is unobtainable (no git remote). |

**Score:** 5/5 truths verified (0 present, behavior-unverified)

### Plan must-haves spot-checks

| Plan claim | Result |
|------------|--------|
| 13-02: `Keyset.key` requires `text` for string values; `KeysetSql.orderBy` exists and `make` reuses it; generated case per listing | Confirmed in `Keyset.ts` (`TextOf`, overloads) and `KeysetSql.ts` |
| 13-03: unordered form with a required reason; refusal of vacuous arrangements; collation branch; `pages` walk | `contract.ts` lines 147-255 refuse each vacuous arrangement by name; `list.unordered.trim() === ""` throws |
| 13-10: `Keyset.chronological` removed | 0 occurrences in `packages/*/src` and `examples/plugin-template/src` |
| 13-01/13-10: the pin map `--run` proof preceded deletion | In the `19952b37` message; `13-pin-map-check.sh` static mode now exits 1 as expected, since the pin files it reads are deleted by design (SURPLUS rows = the 11 pins) |
| Accepted limit (orchestrator): ascending listings with minted uuidV7 ids cannot show a within-tie id inversion | Not re-opened; recorded in 13-REVIEW-DISPOSITION.md |

### Required Artifacts

| Artifact | Status | Details |
|----------|--------|---------|
| `packages/ports/src/Keyset.ts` | VERIFIED | substantive and wired (37 call sites) |
| `packages/sql/src/KeysetSql.ts` | VERIFIED | `orderBy` used by every SQL adopter |
| `packages/test/src/RecordsContract.ts`, `internal/contract.ts` | VERIFIED | `list` verdict, `VerdictFor` ban, classify branch |
| `13-ORDER-CENSUS.md`, `13-order-census-check.sh` | VERIFIED | both modes exit 0 now |
| `13-PIN-MAP.md`, `13-pin-map-check.sh`, `13-cases-kept.sh`, `13-pin-neutral.sh` | VERIFIED | cases-kept passes on 19 suites; pin map is a deletion-time proof |
| `examples/plugin-template` `noteOrder`; `docs/plugin-authoring.md` | VERIFIED | see truth 4 |
| `.changeset/declared-listing-order.md` | VERIFIED | present, minors for the touched packages |

### Key Link Verification

| From | To | Status |
|------|----|--------|
| Records adapters (memory) | `Keyset.sorted` / `window` with the exported `<x>Order` | WIRED |
| Records adapters (SQL) | `KeysetSql.orderBy(<x>Order)` / `KeysetSql.make` | WIRED |
| contract suites | the same exported `<x>Order` constants (`order: ApiKeyRecords.apiKeyOrder` pattern) | WIRED |
| `RecordsContract.suite` | `classify` -> generated entries per mode | WIRED |

### Data-Flow Trace (Level 4)

Not applicable beyond the above: the order is a declaration consumed by both adapters; the generated case reads the real adapter's `listed` effect and compares it with the order predicted from the declaration. Mutation logs (13-02, 13-03, 13-10) show the case fails when either adapter departs.

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Generated list cases, order-only and SQL `orderBy`, refusals | `env -u AWTHAQ_POSTGRES_URL npx vitest run` over `RecordsContract.list`, `RecordsContract.list.types`, `KeysetOrder`, `KeysetSqlOrder`, webhooks and organization `Contract.test.ts`, `packages/scim/test` | 19 files passed, 2 skipped; 1051 passed, 4 skipped | PASS |
| Census cross-check | `bash 13-order-census-check.sh` and `--end` | missing=0; offenders=0 | PASS |
| No case lost in converted suites | `13-cases-kept.sh` over 19 modified contract suites | no LOST | PASS |
| Regression gate (orchestrator, HEAD c1031347) | `tsc -b`; `pnpm test` | clean; 440 files passed / 7001 passed, 2 expected fail, 54 skipped | PASS (reported) |
| Close gates (13-12-SUMMARY) | BDD 1587, error-tags 165/137, spec verify PASS 32, knip `Unused files (165)` only | as recorded | PASS (reported, not re-run) |

### Probe Execution

No `probe-*.sh` declared by the phase plans. SKIPPED.

### Requirements Coverage

Every requirement ID from the PLAN frontmatter (ORD-01..ORD-05, across all 12 plans) is accounted for, and REQUIREMENTS.md maps no other ID to Phase 13 (no orphans).

| Requirement | Source Plans | Status | Evidence |
|-------------|--------------|--------|----------|
| ORD-01 | 13-02, 13-03, 13-10, 13-11, 13-12 | SATISFIED | truth 1 |
| ORD-02 | 13-01, 13-02, 13-04..13-09, 13-10, 13-11, 13-12 | SATISFIED | truth 2 (28 listings, 39 operations, census scripts exit 0) |
| ORD-03 | 13-01..13-12 | SATISFIED | truth 3 |
| ORD-04 | 13-04, 13-06, 13-08, 13-09, 13-11, 13-12 | SATISFIED | truth 4 |
| ORD-05 | 13-08, 13-11, 13-12 | SATISFIED in code and spec; local Debian `postgres:16` run green at HEAD, hosted CI open (no remote) | truth 5 |

### Anti-Patterns Found

None blocking. No `TBD`/`FIXME`/`XXX` introduced in the phase's `src` files was surfaced by targeted greps of the touched order code; 12 hand-written `ORDER BY`/sort lines remain in scope files, each cited and justified in 13-ORDER-CENSUS.md `## End state` (queue claim, hash-chain ledger, internal sort, sorted-in-code, `listUnused` whose order is unobservable). Code review closed with 0 critical and 0 warning after 3 iterations (13-REVIEW.md, 13-REVIEW-FIX.md, 13-REVIEW-DISPOSITION.md); validation is `nyquist_compliant: true`; security register 35 threats, 0 open.

### Postgres confirmation (Debian `postgres:16`)

Final no-file `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` at HEAD c1031347 (orchestrator run, after the code-review fixes), exit 0:
- vitest leg: `Test Files 451 passed (451)`, `Tests 7074 passed | 2 expected fail | 2 skipped (7078)` (13-12's 7068 plus the 6 cases the review fixes added);
- BDD leg: `Test Files 41 passed (41)`, `Tests 1588 passed | 44 skipped (1632)`;
- no `awthaq-test-pg-*` container left.

Hosted CI confirmation is open because no git remote is configured (Phases 8-12 same); recorded, not a gap.

### Gaps Summary

No gaps. Every roadmap success criterion is realised in the codebase and wired end to end; the one open item is the external CI confirmation, which is an environmental limit (no git remote), not a code defect, and matches how Phases 8-12 closed.

---

_Verified: 2026-12-03T04:25:00Z_
_Verifier: Claude (gsd-verifier)_

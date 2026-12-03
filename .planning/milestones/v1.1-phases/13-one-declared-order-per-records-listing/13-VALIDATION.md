---
phase: "13"
slug: "one-declared-order-per-records-listing"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-03"
---

# Phase 13 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest with `@effect/vitest`; BDD through `features/` (`@effect-cucumber/vitest`); type tests compiled by `tsconfig.test.json` |
| **Config file** | root `vitest.config.ts` (projects `packages/*`, `examples/*`), per-package `vitest.config.ts`, `tsconfig.test.json` |
| **Quick run command** | `npx tsc -b tsconfig.json && env -u AWTHAQ_POSTGRES_URL pnpm exec vitest run packages/ports/test/Keyset.test.ts packages/ports/test/Keyset.types.test.ts packages/sql/test/KeysetSql.test.ts packages/test/test/RecordsContract.test.ts` |
| **Full suite command** | `npx tsc -b tsconfig.json && npx tsc -p tsconfig.test.json && env -u AWTHAQ_POSTGRES_URL pnpm test && env -u AWTHAQ_POSTGRES_URL pnpm test:bdd && pnpm circular && pnpm check:error-tags && pnpm check:contract-tests && pnpm check:readmes && pnpm spec:verify:strict && bash .planning/phases/13-one-declared-order-per-records-listing/13-order-census-check.sh`, then a closing `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg` (no file) |
| **Postgres per file** | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <file under packages/>` |
| **knip** | `pnpm knip 2>&1 \| grep -E '^(packages\|features\|spec\|examples\|scripts)/'` prints nothing (the repo baseline exits 1 only on untracked tool directories) |
| **Estimated runtime** | quick ~30 s; unit ~4 min; BDD ~2 min; full Postgres ~10 min |

Phase 12 close figures (to be re-measured in `13-BASELINE.md` at the Phase 13 base before any `src` change): unit `6918 passed | 2 expected fail | 54 skipped`; BDD `1587 passed | 45 skipped`; full Postgres `6992 passed | 2 expected fail | 1 skipped` (BDD leg `1588 / 44`); error-tags `165 / 137`; contract-tests 21 classes; spec `PASS: 32`.

---

## Sampling Rate

- **After every task commit:** `npx tsc -b tsconfig.json` and the task's own test files.
- **After every plan wave:** `npx tsc -p tsconfig.test.json`, `pnpm test`, `pnpm test:bdd`, `pnpm circular`, the census check, and the touched packages' records tests on Postgres by file.
- **Before `/gsd-verify-work`:** the full suite command and one full no-file `pnpm test:pg`.
- **Max feedback latency:** 300 seconds.

---

## Per-Task Verification Map

Filled by the planner per task; requirement-level map from 13-RESEARCH.md:

| Requirement | Behavior | Test Type | Automated Command | File Exists | Status |
|-------------|----------|-----------|-------------------|-------------|--------|
| ORD-01 | `Keyset.key` text rule (required exactly for string values), `Order`/`Declaration` assignability, `sorted`/`reverse` | type + unit | `pnpm exec vitest run packages/ports/test/KeysetOrder.test.ts packages/ports/test/Keyset.test.ts`; `npx tsc -p tsconfig.test.json` (type tests `packages/ports/test/KeysetOrder.types.test.ts`, `Keyset.types.test.ts`) | ✅ (new `KeysetOrder.test.ts`, `KeysetOrder.types.test.ts`) | ✅ green |
| ORD-01 | `KeysetSql.orderBy` equals the memory order; qualified unquoted columns (`c.depth` → `"c"."depth"`) | unit (SQLite, Postgres) | `pnpm exec vitest run packages/sql/test/KeysetSql.test.ts packages/sql/test/KeysetSqlOrder.test.ts`; Postgres command on `KeysetSqlOrder.test.ts` (5 passed) | ✅ (extended; new `KeysetSqlOrder.test.ts`) | ✅ green |
| ORD-02 | every census listing adopts a declaration or is exempt with a reason; no `localeCompare`, no hand-written listing `ORDER BY` or `Keyset.chronological` left | script | `bash .planning/phases/13-one-declared-order-per-records-listing/13-order-census-check.sh` (and its `--end` mode: `chronological=0 localeCompare=0 handwritten=12 cited=12 offenders=0`, exit 0) | ✅ | ✅ green |
| ORD-02 | webhook `listDeliveries` memory and SQL agree and its `before` paging agrees with its sort; `claimDue` without `localeCompare` | contract | `pnpm exec vitest run packages/webhooks/test` (records suite); Postgres by file (`pnpm test:pg packages/webhooks/test/Contract.test.ts`, 13-07) | ✅ | ✅ green |
| ORD-02 | nine unordered listings plus `PasskeyCredentials.listByUser` return `(createdAt, id)` ascending | contract (generated) | each package's records contract test on memory, SQLite and Postgres (the generated `list` cases of 13-04 to 13-09; full `pnpm test:pg`) | ✅ | ✅ green |
| ORD-03 | `read` refused on array and `Keyset.Page` operations; `list` verdict registers its generated case | type + unit | `npx tsc -p tsconfig.test.json` (`packages/test/test/RecordsContract.types.test.ts`); `pnpm exec vitest run packages/test/test/RecordsContract.test.ts`; the read-ban negatives live in the new `packages/test/test/RecordsContract.list.types.test.ts`, not in `RecordsContract.types.test.ts` | ✅ (new `RecordsContract.list.types.test.ts`) | ✅ green |
| ORD-03 | the generated equal-`createdAt` case fails a store with a wrong tie-break (mutation fixture); the review-fix guards refuse an arrangement an id-only or name-only order would pass (canonical and collation, both directions) and bound each `pages` walk (3 s) | unit | `pnpm exec vitest run packages/test/test/RecordsContract.list.test.ts` (17 passed; mutation proofs in `13-REVIEW-FIX.md` and its history) | ✅ | ✅ green |
| ORD-03 | `RecordOrderPins` deleted only in the commit whose generated cases assert the same 11 orders | script | `13-pin-map-check.sh --run` and its five-mutation log, both in the 13-10 deletion commit `19952b37` body; the pin files are deleted since, so the script's static mode now fails by design and is not a gate | ✅ | ✅ green |
| ORD-04 | Membership `sortDirection`/offset and SCIM `startIndex` unchanged on the wire | contract + wire + BDD | Membership records contract, `packages/scim/test/ScimHttp.test.ts`, SCIM listing tests, `pnpm test:bdd` (`1587 passed \| 45 skipped`) | ✅ | ✅ green |
| ORD-04 | cursor wire goldens pass unedited | wire | `pnpm exec vitest run packages/admin/test/KeysetCursors.test.ts packages/admin/test/KeysetHttp.test.ts packages/admin/test/KeysetPins.test.ts`; `git diff --quiet 29778433 -- <those files>` (exit 0, 13-02 and 13-10) | ✅ | ✅ green |
| ORD-04 | plugin template and `docs/plugin-authoring.md` show the declaration | contract + docs | `pnpm exec vitest run examples/plugin-template`; `pnpm check:readmes` | ✅ | ✅ green |
| ORD-05 | BEH-EA-036 revision reconciles the `COLLATE "C"` sentence; ADR-EA-041 decision 9 names `list`; traceability rows | spec | `pnpm spec:verify:strict` (`PASS: 32   FAIL: 0   SKIP: 0`) | ✅ | ✅ green |
| ORD-05 | Debian `postgres:16` confirmation | full | one full no-file `pnpm test:pg` (vitest leg `451 files, 7068 passed \| 2 expected fail \| 2 skipped`; BDD leg `1588 passed \| 44 skipped`; exit 0) | ✅ | ✅ green |
| all | error tags, transactions, contract tests, readmes, cycles | gate | `pnpm check:error-tags` (165 / 137), `pnpm check:transactions`, `pnpm check:contract-tests`, `pnpm check:readmes`, `pnpm circular` | ✅ | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [x] `13-BASELINE.md` — gate numbers at the Phase 13 base before any `src` change
- [x] `13-ORDER-CENSUS.md` and `13-order-census-check.sh` (with a mutation run) — the 28 listings plus the out-of-census operations the read-ban reaches, each with its status
- [x] `13-PIN-MAP.md` and `13-pin-map-check.sh` — the 11 `RecordOrderPins` cases mapped to their generated cases
- [x] `packages/test/test/RecordsContract.list.test.ts` — generated-case behaviour with a wrong-tie-break mutation fixture
- [x] Read-ban negatives (array-, page- and `items`-valued members) in `packages/test/test/RecordsContract.list.types.test.ts` (delivered by 13-10; not in `RecordsContract.types.test.ts`)
- [x] BASE-06 `kid` strings as the collation-defined fixtures for the signing-key `arrange`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| CI confirmation on the Debian `postgres:16` image | ORD-05 | No git remote; hosted CI unavailable | Record "CI confirmation open" with the local full `pnpm test:pg` summary, as Phases 8-12 did. **Done in 13-12: CI confirmation open.** |
| The BEH-EA-036 revision states the collation policy faithfully (canonical keys exact; collation-defined keys self-consistent; `COLLATE "C"` unused) | ORD-05 | Judgement over spec text | Read the revised text against `08-COLLATION.md` and the `Keyset.Text` doc comment before the spec commit. **Done by the orchestrator after 13-11:** BEH-EA-036's collation paragraph (`spec/behaviors/05-persistence-stratum.md:144`) read faithful: canonical keys exact, collation keys self-consistent, `COLLATE "C"` not used. |

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [x] Feedback latency < 300s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** validated 2026-12-03

## Validation Audit 2026-12-03

| Metric | Count |
|---|---|
| Gaps found | 0 |
| Resolved | 0 |
| Escalated | 0 |

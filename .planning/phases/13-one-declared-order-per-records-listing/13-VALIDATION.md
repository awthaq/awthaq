---
phase: "13"
slug: "one-declared-order-per-records-listing"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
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
| ORD-01 | `Keyset.key` text rule (required exactly for string values), `Order`/`Declaration` assignability, `sorted`/`reverse` | type + unit | `pnpm exec vitest run packages/ports/test/Keyset.types.test.ts packages/ports/test/Keyset.test.ts`; `npx tsc -p tsconfig.test.json` | ✅ (extended) | ⬜ pending |
| ORD-01 | `KeysetSql.orderBy` equals the memory order; qualified unquoted columns (`c.depth` → `"c"."depth"`) | unit (SQLite, Postgres) | `pnpm exec vitest run packages/sql/test/KeysetSql.test.ts`; Postgres command on the same file | ✅ (extended) | ⬜ pending |
| ORD-02 | every census listing adopts a declaration or is exempt with a reason; no `localeCompare`, no hand-written listing `ORDER BY` or `Keyset.chronological` left | script | `bash .planning/phases/13-one-declared-order-per-records-listing/13-order-census-check.sh` (and its `--end` mode) | ❌ W0 | ⬜ pending |
| ORD-02 | webhook `listDeliveries` memory and SQL agree and its `before` paging agrees with its sort; `claimDue` without `localeCompare` | contract | `pnpm exec vitest run packages/webhooks/test` (records suite); Postgres by file | ✅ | ⬜ pending |
| ORD-02 | nine unordered listings plus `PasskeyCredentials.listByUser` return `(createdAt, id)` ascending | contract (generated) | each package's records contract test on memory, SQLite and Postgres | ❌ (adoption plans) | ⬜ pending |
| ORD-03 | `read` refused on array and `Keyset.Page` operations; `list` verdict registers its generated case | type + unit | `npx tsc -p tsconfig.test.json` (`packages/test/test/RecordsContract.types.test.ts`); `pnpm exec vitest run packages/test/test/RecordsContract.test.ts` | ✅ (extended) | ⬜ pending |
| ORD-03 | the generated equal-`createdAt` case fails a store with a wrong tie-break (mutation fixture) | unit | `pnpm exec vitest run packages/test/test/RecordsContract.list.test.ts` | ❌ W0 | ⬜ pending |
| ORD-03 | `RecordOrderPins` deleted only in the commit whose generated cases assert the same 11 orders | script | `13-pin-map-check.sh` plus its mutation log | ❌ W0 | ⬜ pending |
| ORD-04 | Membership `sortDirection`/offset and SCIM `startIndex` unchanged on the wire | contract + wire + BDD | Membership records contract, `packages/scim/test/ScimHttp.test.ts`, SCIM listing tests, `pnpm test:bdd` | ✅ | ⬜ pending |
| ORD-04 | cursor wire goldens pass unedited | wire | `pnpm exec vitest run packages/admin/test/KeysetCursors.test.ts packages/admin/test/KeysetHttp.test.ts packages/admin/test/KeysetPins.test.ts`; `git diff --quiet <base> -- <those files>` | ✅ | ⬜ pending |
| ORD-04 | plugin template and `docs/plugin-authoring.md` show the declaration | contract + docs | `pnpm exec vitest run examples/plugin-template`; `pnpm check:readmes` | ✅ | ⬜ pending |
| ORD-05 | BEH-EA-036 revision reconciles the `COLLATE "C"` sentence; ADR-EA-041 decision 9 names `list`; traceability rows | spec | `pnpm spec:verify:strict` | ✅ | ⬜ pending |
| ORD-05 | Debian `postgres:16` confirmation | full | one full no-file `pnpm test:pg` | ✅ | ⬜ pending |
| all | error tags, transactions, contract tests, readmes, cycles | gate | `pnpm check:error-tags` (165 / 137), `pnpm check:transactions`, `pnpm check:contract-tests`, `pnpm check:readmes`, `pnpm circular` | ✅ | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `13-BASELINE.md` — gate numbers at the Phase 13 base before any `src` change
- [ ] `13-ORDER-CENSUS.md` and `13-order-census-check.sh` (with a mutation run) — the 28 listings plus the out-of-census operations the read-ban reaches, each with its status
- [ ] `13-PIN-MAP.md` and `13-pin-map-check.sh` — the 11 `RecordOrderPins` cases mapped to their generated cases
- [ ] `packages/test/test/RecordsContract.list.test.ts` — generated-case behaviour with a wrong-tie-break mutation fixture
- [ ] Read-ban negatives in `packages/test/test/RecordsContract.types.test.ts` (array-, page- and `items`-valued members)
- [ ] BASE-06 `kid` strings as the collation-defined fixtures for the signing-key `arrange`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| CI confirmation on the Debian `postgres:16` image | ORD-05 | No git remote; hosted CI unavailable | Record "CI confirmation open" with the local full `pnpm test:pg` summary, as Phases 8-12 did |
| The BEH-EA-036 revision states the collation policy faithfully (canonical keys exact; collation-defined keys self-consistent; `COLLATE "C"` unused) | ORD-05 | Judgement over spec text | Read the revised text against `08-COLLATION.md` and the `Keyset.Text` doc comment before the spec commit |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 300s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending

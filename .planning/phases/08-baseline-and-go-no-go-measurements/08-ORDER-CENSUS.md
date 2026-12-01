# Phase 8 ORDER BY and memory-sort census (BASE-04)

**Phase base:** `28324954`
**HEAD at capture:** `eb3760adf523fd4dd8a741723c140f2241b68d89` (branch `main`; `git diff --quiet 28324954 -- 'packages/*/src'` exits 0, so only tests and `.planning/` changed since the phase base)
**Captured:** 2026-12-01

**Hit set A (SQL):** `grep -rn "ORDER BY" packages/*/src --include='*.ts'`, comment lines dropped (45 statement lines at capture; 52 raw lines).
**Hit set B (memory sorts):** `grep -rnE "chronological|\.sort\(|toSorted\(|localeCompare|Order\.(mapInput|combine|String|Number)" packages/*/src --include='*Records.ts'`, comment lines dropped (35 lines at capture).
**Cross-check:** `bash .planning/phases/08-baseline-and-go-no-go-measurements/08-order-census-check.sh` (optional first argument: a path prefix; `CENSUS_DOC=<path>` swaps the document).

## Scope

In scope are the 16 `*Records.ts` modules: `ImpersonationRecords`, `ApiKeyClientRecords`, `ApiKeyRecords`, `DeviceClientRecords`, `DeviceGrantRecords`, `SigningKeyRecords`, `ActiveContextRecords`, `ConnectionRecords`, `InvitationRecords`, `MembershipRecords`, `OrganizationRecords`, `OrgRoleRecords`, `TeamRecords`, `SamlRecords`, `ScimRecords`, `WebhookRecords`. Every other `ORDER BY` under `packages/*/src` is listed in `## Outside the Records modules` with its reason. A row is one operation that returns many rows (read, or a statement with `RETURNING` that hands several rows back), plus one row per remaining hit-set line that is not itself such an operation (a CTE read, an internal sort, a queue claim).

Columns, in table order: `Id` is `ORD-<module without Records>-<n>`; `Kind` is `listing`, `queue`, `latest-one`, `ledger`, `cte`, `internal` or `byte-cursor`; `Operation` is `<Module>.<operation>`; `SQL file:line` is the `ORDER BY` line, or the `SELECT` line when the statement has none; `Direction` is `asc`, `desc`, `none` (no `ORDER BY`, no sort) or a named order; `Tie-break` is a column name or `none`; `Memory twin` is the in-memory adapter's `file:line` with its comparator; `Key type` lists the type of each ordering key in order: `canonical id` (store-minted uuid), `timestamp`, `collation-defined text` (database collation on Postgres against code-unit order in memory), `byte-defined text` (compared as bytes by design); `Paged` is `keyset`, `limit/offset` or `unpaged`; `Proposed status` is `adopt (<declaration kind>)` or `exempt: <reason>`.

## Exempt criteria

A row is proposed `exempt` when its order is not a listing order a caller sees from a page or a list. Each criterion carries its example from this census.

1. **Queue claims.** Which due row a worker takes next; the claim is a lease, not a listing. Example: `WebhookRecords.ts:1088` (`ORDER BY d."nextAttemptAt", d.id`, next due delivery).
2. **"Latest one" reads.** `LIMIT 1` of a newest-first order; one row, so there is no listing to keep stable. Example: `SigningKeyRecords.ts:470` (`ORDER BY "createdAt" DESC, kid DESC LIMIT 1`).
3. **Hash-chain ledger reads.** The order is the chain: `seq` is the position and verification depends on it. Example: `ImpersonationRecords.ts:569` (`ORDER BY seq ASC`) and `:548` (`ORDER BY seq DESC LIMIT 1`).
4. **CTE and closure-depth reads.** The order is the depth in the hierarchy, defined by the closure table, not a column a declaration can name. Example: `TeamRecords.ts:845` and `TeamRecords.ts:851` (`ORDER BY c.depth ASC ...`).
5. **Statement-internal ordering.** An order the statement needs for itself (`FOR UPDATE` lock order, insert order, a batch cursor, a result consumed as a set or a map). Example: `AuditLogStoreSql.ts:156` (`ORDER BY id FOR UPDATE`).
6. **Byte-defined cursor replay.** An id compared as bytes by design (`COLLATE "C"`), so a locale never reorders a replay. Example: `AuditLogStoreSql.ts:132` (`id COLLATE "C"`) and `RelayCursorStoreSql.ts:47` (`lastEventId COLLATE "C"`); both are outside the Records modules and marked byte-defined, exempt.
7. **Counts and aggregates.** No row order exists to declare; these have no `ORDER BY` and are not rows.

## Listings and order sites

| Id | Kind | Operation | SQL file:line | Direction | Tie-break | Memory twin file:line (comparator) | Key type | Paged | Proposed status |
|----|------|-----------|---------------|-----------|-----------|-------------------------------------|----------|-------|-----------------|
| ORD-Organization-1 | listing | OrganizationRecords.listPage | OrganizationRecords.ts:440 (`ORDER BY ${seek.orderBy(sql)}`) | asc | id | OrganizationRecords.ts:67 (`Keyset.window` over `pageOrder`: `createdAt` by `DateTime.Order`, `id` by `Order.String`) | timestamp; canonical id | keyset | adopt (Keyset.Declaration, `pageOrder` already declared at `:55-67`) |
| ORD-Organization-2 | listing | OrganizationRecords.listByIds | OrganizationRecords.ts:352 (`WHERE id IN`, no `ORDER BY`) | none | none | OrganizationRecords.ts:255 (none; the order of the `ids` argument, no sort) | canonical id | unpaged | adopt (chronological; ORD-02 gives it a deterministic order; a fifth unordered listing beyond the four named in the plan) |

(Remaining modules are filled in Tasks 2 and 3.)

## Memory-only divergences

(Filled in Task 3.)

## Outside the Records modules

| file:line | Store | Why out of scope |
|-----------|-------|------------------|

(Filled in Task 3.)

## Cross-check

(Recorded in Task 3.)

**Listing count:** 0

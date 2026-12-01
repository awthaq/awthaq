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
| ORD-Membership-1 | listing | MembershipRecords.listByOrganization | MembershipRecords.ts:494 (desc branch), MembershipRecords.ts:496 (asc branch) | asc or desc per `sortDirection` (default asc) | id | MembershipRecords.ts:198 and MembershipRecords.ts:199 (`applySort`: `Keyset.chronological` over `(createdAt, id)`, flipped for desc; `applyPage` slices the offset and limit) | timestamp; canonical id | limit/offset | adopt (chronological; paging stays limit/offset, a keyset move is not proposed here) |
| ORD-Membership-2 | listing | MembershipRecords.listByUser | MembershipRecords.ts:502 (`WHERE "userId"`, no `ORDER BY`) | none | none | MembershipRecords.ts:330 (none; `HashMap.values` filtered, no sort) | timestamp; canonical id (proposed) | unpaged | adopt (chronological; ORD-02 gives it a deterministic order). The same statement feeds the owned-organization count inside `create` (`:599`), where the order is irrelevant. |
| ORD-Invitation-1 | listing | InvitationRecords.listByOrganization | InvitationRecords.ts:454 (`WHERE "organizationId"`, no `ORDER BY`) | none | none | InvitationRecords.ts:257 (none; `HashMap.values` filtered, no sort) | timestamp; canonical id (proposed) | unpaged | adopt (chronological; ORD-02) |
| ORD-Invitation-2 | listing | InvitationRecords.listByEmail | InvitationRecords.ts:460 (`WHERE email`, no `ORDER BY`) | none | none | InvitationRecords.ts:264 (none; `HashMap.values` filtered, no sort) | timestamp; canonical id (proposed) | unpaged | adopt (chronological; ORD-02) |
| ORD-Invitation-3 | listing | InvitationRecords.listByInviter | InvitationRecords.ts:467 (`WHERE "inviterId"`, no `ORDER BY`) | none | none | InvitationRecords.ts:271 (none; `HashMap.values` filtered, no sort) | timestamp; canonical id (proposed) | unpaged | adopt (chronological; ORD-02) |
| ORD-OrgRole-1 | listing | OrgRoleRecords.listByOrganization | OrgRoleRecords.ts:290 (`WHERE "organizationId"`, no `ORDER BY`) | none | none | OrgRoleRecords.ts:169 (none; `HashMap.values` filtered, no sort; `countByOrganization` reads it at `:177` for a length only) | timestamp; canonical id (proposed) | unpaged | adopt (chronological; ORD-02) |
| ORD-Team-1 | listing | TeamRecords.listTeamsByOrganization | TeamRecords.ts:911 (`ORDER BY "createdAt" ASC, id ASC`) | asc | id | TeamRecords.ts:472 and TeamRecords.ts:473 (`Keyset.chronological` asc, after `.filter` on organization) | timestamp; canonical id | unpaged | adopt (chronological) |
| ORD-Team-2 | cte | TeamRecords.getAncestors | TeamRecords.ts:845 (`ORDER BY c.depth ASC`) | asc by closure depth (nearest first) | none (one ancestor per depth) | TeamRecords.ts:385 (`ancestorsIn`: walks `parentId` pointers, nearest first; no sort call) | n/a (closure depth) | unpaged | exempt: CTE/closure-depth read, the order is the hierarchy |
| ORD-Team-3 | cte | TeamRecords.getDescendants | TeamRecords.ts:851 (`ORDER BY c.depth ASC, t."createdAt" ASC, t.id ASC`) | asc by closure depth, nearest first | createdAt, id | TeamRecords.ts:395 via `descendantsIn` (TeamRecords.ts:365 and TeamRecords.ts:366: all teams sorted `Keyset.chronological` asc, then taken level by level) | n/a (closure depth); timestamp; canonical id | unpaged | exempt: CTE/closure-depth read; within a depth both adapters break ties on `(createdAt, id)` |
| ORD-Team-4 | cte | TeamRecords.getSubtree | TeamRecords.ts:851 (the same statement with `depth >= 0`) | asc by closure depth, the team first | createdAt, id | TeamRecords.ts:405 (`[team, ...descendantsIn]`, same sort as ORD-Team-3 via TeamRecords.ts:365 and TeamRecords.ts:366) | n/a (closure depth); timestamp; canonical id | unpaged | exempt: CTE/closure-depth read |
| ORD-Team-5 | listing | TeamRecords.listTeamMembers | TeamRecords.ts:973 (`WHERE "teamId"`, no `ORDER BY`) | none | none | TeamRecords.ts:708 (none; `HashMap.values` filtered, no sort) | timestamp; canonical id (proposed) | unpaged | adopt (chronological; ORD-02) |
| ORD-Team-6 | listing | TeamRecords.listTeamsByUser | TeamRecords.ts:987 (join on `organization_team_membership`, no `ORDER BY`) | none | none | TeamRecords.ts:715 (none; `HashMap.values` filtered, no sort) | timestamp; canonical id (proposed) | unpaged | adopt (chronological; ORD-02) |
| ORD-Team-7 | internal | TeamRecords (organization team ids of a user, a set read) | TeamRecords.ts:997 (no `ORDER BY`) | none | none | none (no memory twin; the SQL adapter only, read at `:1310`) | canonical id | unpaged | exempt: statement-internal id set consumed as a set, never returned in order |
| ORD-Team-8 | internal | TeamRecords (all team ids of a user, a set read) | TeamRecords.ts:1007 (no `ORDER BY`) | none | none | none (no memory twin; the SQL adapter only, read at `:1328`) | canonical id | unpaged | exempt: statement-internal id set consumed as a set, never returned in order |
| ORD-Connection-1 | listing | ConnectionRecords.listByOrganization | ConnectionRecords.ts:583 (`ORDER BY "createdAt", id`) | asc | id | ConnectionRecords.ts:339 and ConnectionRecords.ts:340 (`Keyset.chronological` asc) | timestamp; canonical id | unpaged | adopt (chronological) |
| ORD-Connection-2 | listing | ConnectionRecords (a connection's `emailDomains`, read by `domainsOf`) | ConnectionRecords.ts:593 (`ORDER BY domain`, database collation) | asc | none | ConnectionRecords.ts:186 (`sortedDomains`: `[...domains].sort()`, JS default, UTF-16 code-unit order, applied when the record is written) | collation-defined text | unpaged | adopt (text order declared once; the collation question is ORD-05 / BASE-06) |

`ActiveContextRecords.ts` has no many-row operation: its store interface is `setOrganization`, `unsetOrganization`, `setTeam`, `unsetTeam`, `findBySessionId` (one row), `clearOrganization`, `clearOrganizationForUser`, `clearTeam` and `deleteAllByUser`, and its only `SELECT` (`ActiveContextRecords.ts:257`) reads one session's row, so it contributes no row.

(The modules from `ImpersonationRecords` to `WebhookRecords` are filled in Task 3.)

## Memory-only divergences

Places where the in-memory adapter orders differently from the SQL adapter, or only one backend has the order at all. ORD-02 removes the memory-only ones; ORD-05 and BASE-06 settle the collation-defined ones.

- `ConnectionRecords.ts:186` (ORD-Connection-2): `[...domains].sort()` is UTF-16 code-unit order, applied once when the record is written; the SQL adapter answers `ORDER BY domain` (`ConnectionRecords.ts:593`) in the database collation (`en_US.utf8` on the CI image). The two differ for domains such as `a-b.example`, `Acme.example`, `acme.example`; BASE-06 measures exactly this on Debian `postgres:16` (`08-COLLATION.md`).

(The Webhook, SigningKey and SAML entries are added in Task 3.)

## Outside the Records modules

| file:line | Store | Why out of scope |
|-----------|-------|------------------|

(Filled in Task 3.)

## Cross-check

(Recorded in Task 3.)

**Listing count:** 0

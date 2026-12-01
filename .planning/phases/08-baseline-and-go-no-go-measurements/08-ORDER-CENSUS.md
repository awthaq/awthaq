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
| ORD-Impersonation-1 | listing | ImpersonationRecords.list | ImpersonationRecords.ts:683 (`ORDER BY ${seek.orderBy(sql)}`) | desc | id | ImpersonationRecords.ts:195 (`Keyset.window` over `pageOrder`: `startedAt` desc by `DateTime.Order`, `id` desc by `Order.String`; `window` call at `:452`) | timestamp; canonical id | keyset | adopt (Keyset.Declaration, `pageOrder` already declared at `:183`) |
| ORD-Impersonation-2 | ledger | ImpersonationRecords (`ledgerAll`, read by `verifyChain`) | ImpersonationRecords.ts:569 (`ORDER BY seq ASC`) | asc | none (`seq` is unique) | ImpersonationRecords.ts:460 (none; the `ledger` array is append-ordered, `seq = entries.length + 1` at `:341`) | n/a (ledger sequence) | unpaged | exempt: hash-chain ledger read, the order is the chain |
| ORD-Impersonation-3 | ledger | ImpersonationRecords (`ledgerTail`, the last link) | ImpersonationRecords.ts:548 (`ORDER BY seq DESC LIMIT 1`) | desc | none (`seq` is unique) | ImpersonationRecords.ts:337 (`entries.at(-1)`, the last appended link) | n/a (ledger sequence) | unpaged | exempt: hash-chain ledger read, also a latest-one read |
| ORD-Impersonation-4 | internal | ImpersonationRecords (`rowsAll`, read by `verifyChain`) | ImpersonationRecords.ts:575 (`SELECT * FROM admin_impersonation`, no `ORDER BY`) | none | none | ImpersonationRecords.ts:461 (none; `HashMap.values`, no sort) | canonical id | unpaged | exempt: statement-internal, consumed as an id map by `verifyLedger` (`byId`) and a set scan, never returned in order |
| ORD-Impersonation-5 | internal | ImpersonationRecords.closeExpired | ImpersonationRecords.ts:662 (`UPDATE ... RETURNING *`, no `ORDER BY`; sorted in code at `:742`) | asc by `endedAt` (the row's own `expiresAt`) | id | ImpersonationRecords.ts:249 (`closeOrder`: `endedAt` millis then `id` by code unit, a hand-written comparator; called at `:421` on memory and `:742` on SQL) | timestamp; canonical id | unpaged | exempt: both adapters apply the one in-code `closeOrder`, so the order of the "ended" ledger links is identical by construction |
| ORD-ApiKeyClient-1 | listing | ApiKeyClientRecords.listByOwner | ApiKeyClientRecords.ts:204 (`ORDER BY "createdAt" DESC, "clientId" DESC`) | desc | clientId | ApiKeyClientRecords.ts:78 and ApiKeyClientRecords.ts:79 (`newestFirst`: `Keyset.chronological` desc on `clientId`; called at `:120`) | timestamp; collation-defined text | unpaged | adopt (chronological) |
| ORD-ApiKey-1 | listing | ApiKeyRecords.listByOwner | ApiKeyRecords.ts:248 (`ORDER BY "createdAt" DESC, id DESC`) | desc | id | ApiKeyRecords.ts:99 and ApiKeyRecords.ts:100 (`newestFirst`: `Keyset.chronological` desc; called at `:154`) | timestamp; canonical id | unpaged | adopt (chronological) |
| ORD-DeviceClient-1 | listing | DeviceClientRecords.list | DeviceClientRecords.ts:142 (`ORDER BY "createdAt" ASC, "clientId" ASC`) | asc | clientId | DeviceClientRecords.ts:57 and DeviceClientRecords.ts:58 (`oldestFirst`: `toSorted` with `Keyset.chronological` asc on `clientId`; called at `:77`) | timestamp; collation-defined text | unpaged | adopt (chronological) |
| ORD-DeviceGrant-1 | listing | DeviceGrantRecords.listByUser | DeviceGrantRecords.ts:376 (`ORDER BY "createdAt" ASC, id ASC`) | asc | id | DeviceGrantRecords.ts:216 and DeviceGrantRecords.ts:217 (`toSorted` with `Keyset.chronological` asc, after `.filter` on the owner) | timestamp; canonical id | unpaged | adopt (chronological) |
| ORD-SigningKey-1 | listing | SigningKeyRecords.listVerifiable | SigningKeyRecords.ts:480 (`ORDER BY "createdAt" DESC, kid DESC`) | desc | kid | SigningKeyRecords.ts:171 and SigningKeyRecords.ts:172 (`newestFirst`: `Keyset.chronological` desc on `kid`; called at `:321`) | timestamp; collation-defined text | unpaged | adopt (chronological) |
| ORD-SigningKey-2 | latest-one | SigningKeyRecords.findCurrent | SigningKeyRecords.ts:470 (`ORDER BY "createdAt" DESC, kid DESC LIMIT 1`) | desc | kid | SigningKeyRecords.ts:313 (`newestFirst(...).find` on `rotatedAt` none, through the shared helper at `:171`) | timestamp; collation-defined text | unpaged | exempt: latest-one read. Note for ORD-05: two keys created in one millisecond are broken by `kid`, which is collation-defined on Postgres and code-unit in memory, so which one is "current" can differ then. |
| ORD-SigningKey-3 | internal | SigningKeyRecords (`canonical`, the JWK key sort used by `isSameKey`) | none (no SQL twin) | asc | none | SigningKeyRecords.ts:195 (`Object.entries(value).sort(([a], [b]) => a < b ? -1 : ...)`, code-unit order of JSON object keys) | byte-defined text | unpaged | exempt: statement-internal in-code canonicalisation of a JWK for an equality test, not a row order |
| ORD-Saml-1 | listing | SamlRecords.listByOrganization | SamlRecords.ts:696 (`ORDER BY "createdAt", id`) | asc | id | SamlRecords.ts:266 and SamlRecords.ts:267 (`byCreation`: `Keyset.chronological` asc; called at `:462`) | timestamp; canonical id | unpaged | adopt (chronological) |
| ORD-Saml-2 | listing | SamlRecords (a connection's email domains, read by `domainsOf`) | SamlRecords.ts:710 (`ORDER BY domain`, database collation) | asc | none | SamlRecords.ts:263 (`sortedDomains`: `[...domains].sort()`, UTF-16 code-unit order, applied when the record is written at `:380` and `:295`) | collation-defined text | unpaged | adopt (text order declared once; the collation question is ORD-05 / BASE-06) |
| ORD-Saml-3 | listing | SamlRecords.listSpKeys | SamlRecords.ts:749 (`ORDER BY "createdAt" DESC, id DESC`) | desc | id | SamlRecords.ts:277 and SamlRecords.ts:278 (`newestFirst`: `Keyset.chronological` desc; called at `:500`) | timestamp; canonical id | unpaged | adopt (chronological) |
| ORD-Saml-4 | listing | SamlRecords.findSessions | SamlRecords.ts:759 (`WHERE "connectionId" AND "nameId" [AND "sessionIndex"]`, no `ORDER BY`) | none | none | SamlRecords.ts:527 (none; `filter` over the append-ordered `sessions` array, no sort) | timestamp; canonical id (proposed, on `createdAt` and `sessionId`) | unpaged | adopt (chronological; ORD-02). Memory answers in insertion order, SQL in heap order, so the two backends already differ here. |
| ORD-Scim-1 | listing | ScimRecords.listConnections | ScimRecords.ts:552 (`ORDER BY "createdAt", id`) | asc | id | ScimRecords.ts:231 (`byCreation` with tie-break `row.id`; helper at ScimRecords.ts:178 and ScimRecords.ts:179) | timestamp; canonical id | unpaged | adopt (chronological) |
| ORD-Scim-2 | listing | ScimRecords.list | ScimRecords.ts:610 (`ORDER BY "createdAt", "resourceId" LIMIT OFFSET`) | asc | resourceId | ScimRecords.ts:393 (`byCreation` with tie-break `resourceId`, then slices offset and limit; helper at ScimRecords.ts:178 and ScimRecords.ts:179) | timestamp; canonical id | limit/offset | adopt (chronological; paging stays limit/offset because SCIM `startIndex` is an offset) |
| ORD-Scim-3 | listing | ScimRecords.linksOfResource | ScimRecords.ts:620 (`ORDER BY "createdAt", "scimConnectionId"`) | asc | scimConnectionId | ScimRecords.ts:451 (`byCreation` with tie-break `connectionId`; helper at ScimRecords.ts:178 and ScimRecords.ts:179) | timestamp; canonical id | unpaged | adopt (chronological) |
| ORD-Webhook-1 | listing | WebhookRecords.listEndpoints | WebhookRecords.ts:1025 (`ORDER BY "createdAt", id`) | asc | id | WebhookRecords.ts:591 (`byCreation`: `Keyset.chronological` asc; helper at WebhookRecords.ts:317 and WebhookRecords.ts:318) | timestamp; canonical id | unpaged | adopt (chronological) |
| ORD-Webhook-2 | listing | WebhookRecords.listEnabledEndpoints | WebhookRecords.ts:1032 (`ORDER BY "createdAt", id`) | asc | id | WebhookRecords.ts:598 (`byCreation`, same helper as ORD-Webhook-1) | timestamp; canonical id | unpaged | adopt (chronological) |
| ORD-Webhook-3 | queue | WebhookRecords.claimDue | WebhookRecords.ts:1088 (`ORDER BY d."nextAttemptAt", d.id LIMIT`) | asc | id | WebhookRecords.ts:558 and WebhookRecords.ts:560 (`.sort` on `millis(nextAttemptAt)` then `a.id.localeCompare(b.id)`) | timestamp; collation-defined text | unpaged (limit) | exempt: queue claim, a lease on the next due rows. The memory `localeCompare` is a memory-only divergence ORD-02 removes (see below). |
| ORD-Webhook-4 | listing | WebhookRecords.listDeliveries | WebhookRecords.ts:1117 (`ORDER BY id DESC LIMIT`) | desc | none (`id` is the key) | WebhookRecords.ts:800 (`b.id.localeCompare(a.id)`, then `slice(0, limit)`) | canonical id | keyset (hand-rolled: `id < before` and `LIMIT`) | adopt (Keyset.Declaration on `id` desc; ORD-02 removes the memory `localeCompare`) |
| ORD-Webhook-5 | listing | WebhookRecords.listBySubject | WebhookRecords.ts:1125 (`ORDER BY "createdAt", id`) | asc | id | WebhookRecords.ts:831 (`byCreation`, same helper as ORD-Webhook-1) | timestamp; canonical id | unpaged | adopt (chronological) |

`ActiveContextRecords.ts` has no many-row operation: its store interface is `setOrganization`, `unsetOrganization`, `setTeam`, `unsetTeam`, `findBySessionId` (one row), `clearOrganization`, `clearOrganizationForUser`, `clearTeam` and `deleteAllByUser`, and its only `SELECT` (`ActiveContextRecords.ts:257`) reads one session's row, so it contributes no row.

**Listing count:** 30

Later phases refer to "every listing in this census" (the rows of kind `listing`), never to a number; the cross-check script verifies that the count stated here equals the number of `listing` rows. Of the 30, 21 carry an order in SQL and 9 have none: the four named in the plan plus five found by reading each store interface (ORD-Organization-2, ORD-Membership-2, ORD-Team-5, ORD-Team-6 and ORD-Saml-4). The remaining rows are `cte` (3), `ledger` (2), `queue` (1), `latest-one` (1) and `internal` (5).

## Memory-only divergences

Places where the in-memory adapter orders differently from the SQL adapter, or only one backend has the order at all. ORD-02 removes the memory-only ones; ORD-05 and BASE-06 settle the collation-defined ones.

- `ConnectionRecords.ts:186` (ORD-Connection-2): `[...domains].sort()` is UTF-16 code-unit order, applied once when the record is written; the SQL adapter answers `ORDER BY domain` (`ConnectionRecords.ts:593`) in the database collation (`en_US.utf8` on the CI image). The two differ for domains such as `a-b.example`, `Acme.example`, `acme.example`; BASE-06 measures exactly this on Debian `postgres:16` (`08-COLLATION.md`).

- `WebhookRecords.ts:560` (ORD-Webhook-3): the memory `claimDue` sorts due deliveries by `millis(nextAttemptAt)` then `a.id.localeCompare(b.id)` (a locale-defined compare). The SQL queue claim orders `d.id` in the database collation (`WebhookRecords.ts:1088`) and the shared `byCreation` helper compares ids by code unit (`WebhookRecords.ts:317`). Three different id orders for the same ties; the in-code comment at `:557` calls it a shortcut that holds for lowercase uuidv7 ids. ORD-02 removes the memory `localeCompare`.
- `WebhookRecords.ts:800` (ORD-Webhook-4): memory `listDeliveries` sorts `b.id.localeCompare(a.id)` while its own `before` filter compares `row.id < before` by code unit, and SQL orders `id DESC` in the database collation (`WebhookRecords.ts:1117`). Same shortcut comment, same removal by ORD-02.
- `SamlRecords.ts:263` (ORD-Saml-2): `[...domains].sort()` is code-unit order applied on write; the SQL adapter answers `ORDER BY domain` (`SamlRecords.ts:710`) in the database collation. The same drift as `ConnectionRecords.ts:186`, measured by BASE-06.
- `SigningKeyRecords.ts:195` (ORD-SigningKey-3): a code-unit sort of JSON object keys. This is not a row order and has no SQL twin (it canonicalises a JWK for the equality test in `isSameKey`), so it is not a divergence between backends; it is listed because it is a memory sort in a Records module and a later phase must not mistake it for a listing.
- Unordered listings: memory answers `HashMap.values` iteration order (hash-trie order, not insertion order) or an append-ordered array, SQL answers heap order. They agree only by accident, so ORD-02 covers every `none` row in the table, not only the four named ones (`InvitationRecords.listByOrganization`, `InvitationRecords.listByEmail`, `InvitationRecords.listByInviter`, `OrgRoleRecords.listByOrganization`). Reading each store interface found more with direction `none`: ORD-Organization-2, ORD-Membership-2, ORD-Team-5, ORD-Team-6 and ORD-Saml-4.

## Outside the Records modules

| file:line | Store | Why out of scope |
|-----------|-------|------------------|
| Migrations.ts:175 | `packages/core/src/Migrations.ts`, the applied-migrations read | The migration runner's own ledger read (`ORDER BY migration_id ASC`); statement-internal, not a store listing. |
| BetterAuthSource.ts:263 | `packages/migrate-better-auth/src/BetterAuthSource.ts`, user batch | One-off migration source reading a foreign Better Auth database; `id > cursor ORDER BY id LIMIT` is a batch cursor, statement-internal. |
| BetterAuthSource.ts:272 | `packages/migrate-better-auth/src/BetterAuthSource.ts`, account batch | The same one-off migration source; `ORDER BY id` over an `IN (ids)` batch, statement-internal. |
| SealedColumn.ts:297 | `packages/sql/src/SealedColumn.ts`, the re-seal sweep | `key > last ORDER BY key LIMIT batch` is a batch cursor over a key column, statement-internal. |
| UserStoreSql.ts:202 | `packages/sql/src/UserStoreSql.ts`, `UserStore` page | Core store, already a declared keyset page (`seek.orderBy`, `UserStore.ts:197`), outside the Records modules; nothing to adopt. |
| AccountStoreSql.ts:149 | `packages/sql/src/AccountStoreSql.ts`, a user's accounts | Core store with its own declared `(createdAt, id)` order (BEH-EA-036). |
| SessionStoreSql.ts:204 | `packages/sql/src/SessionStoreSql.ts`, live-session page, first page | Core store; `(createdAt, id)` ascending with a row-value seek on the next page. |
| SessionStoreSql.ts:210 | `packages/sql/src/SessionStoreSql.ts`, live-session page, later pages | The same core store; the `("createdAt", id) > (...)` seek branch of the same page. |
| SessionStoreSql.ts:302 | `packages/sql/src/SessionStoreSql.ts`, `liveIdsQuery` | Core store; `lastActiveAt, id` order picks which live sessions to evict, statement-internal. |
| AuditLogStoreSql.ts:114 | `packages/sql/src/AuditLogStoreSql.ts`, the audit listing | Core store with its own declared order (`occurredAt DESC, id DESC`, ESA-002). |
| AuditLogStoreSql.ts:137 | `packages/sql/src/AuditLogStoreSql.ts`, `AuditLog.replay` page | Byte-defined cursor replay: `id COLLATE "C"` on Postgres (ESA-003), so a locale never reorders a replay. Exempt. |
| AuditLogStoreSql.ts:156 | `packages/sql/src/AuditLogStoreSql.ts`, the erasure read | `ORDER BY id FOR UPDATE` fixes the lock order of the rows an erasure rewrites; statement-internal. |
| TwoFactorStore.ts:517 | `packages/two-factor/src/TwoFactorStore.ts`, unused recovery codes | Not a Records module. The one consumer (`SecondFactor.ts:394`) verifies every unused hash with no early exit, so the order is not observable; Phase 13 may leave it as is. |
| TestSql.ts:263 | `packages/test/src/TestSql.ts`, SQLite index introspection | Test harness schema introspection, no store contract. |
| TestSql.ts:303 | `packages/test/src/TestSql.ts`, column introspection | Test harness schema introspection, no store contract. |
| TestSql.ts:329 | `packages/test/src/TestSql.ts`, unique-key introspection | Test harness schema introspection, no store contract. |
| contractRunner.ts:190 | `packages/test/src/internal/contractRunner.ts`, `sqlite_master` read | Test harness schema snapshot, no store contract. |

`RelayCursorStoreSql.ts:47` (`lastEventId COLLATE "C"`, no `ORDER BY` on that line) is the second byte-defined cursor use named in the exempt criteria; it is not in hit set A.

## Cross-check

Full run, `bash .planning/phases/08-baseline-and-go-no-go-measurements/08-order-census-check.sh` at HEAD `eb3760ad` plus this census, exit 0, last line verbatim (45 and 35 are the counts the plan measured at `914ab1b0`, unchanged, so no `packages/*/src` change and no count difference to report):

```text
A=45 B=35 rows=42 listings=30 missing=0
```

The script counts a hit only inside a table row (a line starting with `|`), so the prose in this document, this section included, cannot satisfy it.

Mutation run (boundary edge): a copy of this census with the row `ORD-ApiKey-1` deleted, `CENSUS_DOC="${TMPDIR:-/tmp}/awthaq-p8/census-mutant.md" bash .planning/phases/08-baseline-and-go-no-go-measurements/08-order-census-check.sh`, exit 1:

```text
missing ApiKeyRecords.ts:100
missing ApiKeyRecords.ts:248
missing ApiKeyRecords.ts:99
missing module ApiKeyRecords.ts
listing count mismatch: stated=30 rows=29
A=45 B=35 rows=41 listings=29 missing=5
```

The deleted row held the only mention of `ApiKeyRecords.ts:248` (SQL) and `ApiKeyRecords.ts:99` and `ApiKeyRecords.ts:100` (memory twin), and the only mention of the module, so the script named all three lines, the module and the stale listing count.


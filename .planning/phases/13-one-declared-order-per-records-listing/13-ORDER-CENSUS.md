# Phase 13 order census (ORD-02)

**Phase base:** `29778433` (`git diff --quiet 29778433 -- packages examples features spec docs .changeset` exits 0, so only `.planning/` changed since)
**HEAD at capture:** `c49f6fd0d2352b02f0e6534289749a9e4723b779` (branch `gsd/phase-13`)
**Captured:** 2026-12-03

**Hit set A (SQL):** `grep -rn "ORDER BY" packages/*/src examples/plugin-template/src --include='*.ts'`, comment lines dropped.
**Hit set B (memory sorts):** `grep -rnE "chronological|\.sort\(|toSorted\(|localeCompare|Order\.(mapInput|combine|String|Number)|Keyset\.sorted|Keyset\.reverse" packages/*/src --include='*Records.ts'`, comment lines dropped.
**Hit set C (sorts in the five store files outside the Records modules):** `grep -nE "\.sort\(|toSorted\(|localeCompare"` over the five files named in Scope, comment lines dropped.
**Cross-check:** `bash .planning/phases/13-one-declared-order-per-records-listing/13-order-census-check.sh` (default mode; `--end` is the end-state mode run by 13-10; `CENSUS_DOC=<path>` swaps the document).

## Scope

In scope are the 16 `*Records.ts` modules (`ImpersonationRecords`, `ApiKeyClientRecords`, `ApiKeyRecords`, `DeviceClientRecords`, `DeviceGrantRecords`, `SigningKeyRecords`, `ActiveContextRecords`, `ConnectionRecords`, `InvitationRecords`, `MembershipRecords`, `OrganizationRecords`, `OrgRoleRecords`, `TeamRecords`, `SamlRecords`, `ScimRecords`, `WebhookRecords`) plus the five store files outside them whose `RecordsContract` suites the read-ban reaches: `packages/organization/src/DomainClaims.ts`, `packages/passkey/src/PasskeyCredentials.ts`, `packages/two-factor/src/TwoFactorStore.ts`, `packages/roles/src/RoleAssignments.ts` and `examples/plugin-template/src/Template.ts`. `ActiveContextRecords.ts` has no many-row operation (its `findBySessionId` reads one row), so it contributes no row.

The census lists the 28 listings of the BASE-04 census as it stands at the Phase 13 base (Phase 10 removed the two domain listings, `ORD-Connection-2` and `ORD-Saml-2`), plus 11 operations outside that census that the read-ban reaches: the three Team closure reads, the two `DomainClaims` reads, `PasskeyCredentials.listByUser`, the three `RoleAssignments` reads, `TwoFactorRecoveryCodes.listUnused` and the plugin template's `NoteRecords.listByOwner`. Every `ORDER BY` and sort line not already cited by an operation row is in `## Order sites` or `## Outside the Records modules`.

**Listing count:** 28
**Operation count:** 39

Of the 39 operations, 33 adopt a declaration and 6 are exempt (`DomainClaims.routes` and `domainsOf`, `RoleAssignments.roleNames`, `holders` and `outside`, `TwoFactorRecoveryCodes.listUnused`).

Columns of `## Operations`, in table order: `Id` is `ORD13-<n>`; `Kind` is `listing` (the 28 census listings) or `outside` (the 11 others); `Operation` is `<Store>.<operation>`; `SQL file:line` and `Memory file:line` cite every line the order lives on (basename and line at the HEAD above; a statement with no `ORDER BY` cites its `SELECT` line); `Order today` is what each adapter answers now; `Keys and text` names each key with `canonical` (a store-minted uuidv7), `collation` (text whose database order is not code-unit order) or its value type; `Paged` is `keyset`, `limit/offset`, `before cursor` or `unpaged`; `Verdict today` is the verdict family the operation's `RecordsContract` suite uses today; `Phase 13 status` is `adopt (<declaration>)` or `exempt: <reason>`.

## Exempt criteria

A row is `exempt` when its order is not a listing order a caller sees from a page or a list. Each criterion carries its example from this census.

1. **Queue claims.** Which due row a worker takes next; the claim is a lease, not a listing. Example: `WebhookRecords.ts:1088` (`ORDER BY d."nextAttemptAt", d.id`).
2. **"Latest one" reads.** `LIMIT 1` of a newest-first order; one row, so there is no listing to keep stable. Phase 13 still derives the one order from the listing's declaration. Example: `SigningKeyRecords.ts:470` (adopts `signingKeyOrder`, see ORD13-S2).
3. **Hash-chain ledger reads.** The order is the chain. Example: `ImpersonationRecords.ts:569` (`ORDER BY seq ASC`) and `:548`.
4. **Sorted in code on both adapters.** A read that both adapters sort in code on purpose because Postgres collation is not code-unit order (BASE-06). Example: `DomainClaims.ts:304` and `:319`.
5. **Statement-internal ordering and set reads.** An order the statement needs for itself (a lock order, a batch cursor) or a result consumed as a set. Example: `AuditLogStoreSql.ts:156` (`ORDER BY id FOR UPDATE`), `RoleAssignments.holders`.
6. **Unobservable order.** The consumer verifies every row with no early exit. Example: `TwoFactorRecoveryCodes.listUnused` (`SecondFactor.ts:394`).
7. **Byte-defined cursor replay.** An id compared as bytes by design (`COLLATE "C"`). Example: `AuditLogStoreSql.ts:137`.

## Operations

| Id | Kind | Operation | SQL file:line | Memory file:line | Order today | Keys and text | Paged | Verdict today | Phase 13 status |
|----|------|-----------|---------------|------------------|-------------|---------------|-------|---------------|-----------------|
| ORD13-1 | listing | OrganizationRecords.listPage | OrganizationRecords.ts:460 (`ORDER BY ${seek.orderBy(sql)}`) | OrganizationRecords.ts:264 (`Keyset.window` over `pageOrder`, declared at `:56`) | `(createdAt, id)` asc | `createdAt` DateTime; `id` canonical | keyset | crossTenant | adopt (pageOrder) |
| ORD13-2 | listing | OrganizationRecords.listByIds | OrganizationRecords.ts:372 (`WHERE id IN`, no `ORDER BY`) | OrganizationRecords.ts:273 and OrganizationRecords.ts:275 (the order of the `ids` argument, duplicates duplicated, no sort) | none (memory: argument order; SQL: heap order) | `createdAt` DateTime; `id` canonical | unpaged | crossTenant | adopt (pageOrder) |
| ORD13-3 | listing | MembershipRecords.listByOrganization | MembershipRecords.ts:494 (desc branch) and MembershipRecords.ts:496 (asc branch) | MembershipRecords.ts:198 and MembershipRecords.ts:199 (`applySort`: `Keyset.chronological`, flipped for desc), MembershipRecords.ts:207 (`applyPage`) | `(createdAt, id)` asc or desc per `sortDirection` | `createdAt` DateTime; `id` canonical | limit/offset | keyed | adopt (membershipOrder, Keyset.reverse; offset kept) |
| ORD13-4 | listing | MembershipRecords.listByUser | MembershipRecords.ts:502 (`WHERE "userId"`, no `ORDER BY`) | MembershipRecords.ts:330 and MembershipRecords.ts:332 (`HashMap.values` filtered, no sort) | none | `createdAt` DateTime; `id` canonical | unpaged | crossTenant | adopt (membershipOrder) |
| ORD13-5 | listing | InvitationRecords.listByOrganization | InvitationRecords.ts:454 (`WHERE "organizationId"`, no `ORDER BY`) | InvitationRecords.ts:257 (`HashMap.values` filtered, no sort) | none | `createdAt` DateTime; `id` canonical | unpaged | keyed | adopt (invitationOrder) |
| ORD13-6 | listing | InvitationRecords.listByEmail | InvitationRecords.ts:460 (`WHERE email`, no `ORDER BY`) | InvitationRecords.ts:264 (`HashMap.values` filtered, no sort) | none | `createdAt` DateTime; `id` canonical | unpaged | crossTenant | adopt (invitationOrder) |
| ORD13-7 | listing | InvitationRecords.listByInviter | InvitationRecords.ts:467 (`WHERE "inviterId"`, no `ORDER BY`) | InvitationRecords.ts:271 (`HashMap.values` filtered, no sort) | none | `createdAt` DateTime; `id` canonical | unpaged | crossTenant | adopt (invitationOrder) |
| ORD13-8 | listing | OrgRoleRecords.listByOrganization | OrgRoleRecords.ts:290 (`WHERE "organizationId"`, no `ORDER BY`) | OrgRoleRecords.ts:169 (`HashMap.values` filtered, no sort; `countByOrganization` reads it at `:177` for a length only) | none | `createdAt` DateTime; `id` canonical | unpaged | keyed | adopt (orgRoleOrder) |
| ORD13-9 | listing | TeamRecords.listTeamsByOrganization | TeamRecords.ts:913 (`ORDER BY "createdAt" ASC, id ASC`) | TeamRecords.ts:474 and TeamRecords.ts:475 (`Keyset.chronological` asc, after `.filter` on the organization) | `(createdAt, id)` asc | `createdAt` DateTime; `id` canonical | unpaged | keyed | adopt (teamOrder) |
| ORD13-10 | listing | TeamRecords.listTeamMembers | TeamRecords.ts:975 (`WHERE "teamId"`, no `ORDER BY`) | TeamRecords.ts:710 and TeamRecords.ts:713 (`HashMap.values` filtered, no sort) | none | `createdAt` DateTime; `id` canonical | unpaged | derived | adopt (teamMemberOrder) |
| ORD13-11 | listing | TeamRecords.listTeamsByUser | TeamRecords.ts:988 (join on `organization_team_membership`, no `ORDER BY`; `id` exists on both tables, so the declared columns are qualified `t.createdAt`, `t.id`) | TeamRecords.ts:717 and TeamRecords.ts:722 (`HashMap.values` filtered, no sort) | none | `createdAt` DateTime; `id` canonical | unpaged | keyed | adopt (teamOrder) |
| ORD13-12 | listing | ConnectionRecords.listByOrganization | ConnectionRecords.ts:510 (`ORDER BY "createdAt", id`) | ConnectionRecords.ts:285 and ConnectionRecords.ts:286 (`Keyset.chronological` asc) | `(createdAt, id)` asc | `createdAt` DateTime; `id` canonical | unpaged | keyed | adopt (connectionOrder) |
| ORD13-13 | listing | ImpersonationRecords.list | ImpersonationRecords.ts:683 (`ORDER BY ${seek.orderBy(sql)}`) | ImpersonationRecords.ts:452 (`Keyset.window` over `pageOrder`, declared at `:183`) | `(startedAt, id)` desc | `startedAt` DateTime; `id` canonical | keyset | scoped | adopt (pageOrder) |
| ORD13-14 | listing | ApiKeyClientRecords.listByOwner | ApiKeyClientRecords.ts:204 (`ORDER BY "createdAt" DESC, "clientId" DESC`) | ApiKeyClientRecords.ts:78 and ApiKeyClientRecords.ts:79 (`newestFirst`: `Keyset.chronological` desc on `clientId`; called at `:120`) | `(createdAt, clientId)` desc | `createdAt` DateTime; `clientId` collation | unpaged | read | adopt (apiKeyClientOrder, clientId collation) |
| ORD13-15 | listing | ApiKeyRecords.listByOwner | ApiKeyRecords.ts:248 (`ORDER BY "createdAt" DESC, id DESC`) | ApiKeyRecords.ts:99 and ApiKeyRecords.ts:100 (`newestFirst`: `Keyset.chronological` desc; called at `:154`) | `(createdAt, id)` desc | `createdAt` DateTime; `id` canonical | unpaged | read | adopt (apiKeyOrder) |
| ORD13-16 | listing | DeviceClientRecords.list | DeviceClientRecords.ts:142 (`ORDER BY "createdAt" ASC, "clientId" ASC`) | DeviceClientRecords.ts:57 and DeviceClientRecords.ts:58 (`oldestFirst`: `toSorted` with `Keyset.chronological` asc on `clientId`; called at `:77`) | `(createdAt, clientId)` asc | `createdAt` DateTime; `clientId` collation (supplied or `dc_<uuidv7>`) | unpaged | read | adopt (deviceClientOrder, clientId collation) |
| ORD13-17 | listing | DeviceGrantRecords.listByUser | DeviceGrantRecords.ts:376 (`ORDER BY "createdAt" ASC, id ASC`) | DeviceGrantRecords.ts:216 and DeviceGrantRecords.ts:217 (`toSorted` with `Keyset.chronological` asc, after `.filter` on the owner) | `(createdAt, id)` asc | `createdAt` DateTime; `id` canonical | unpaged | read | adopt (deviceGrantOrder) |
| ORD13-18 | listing | SigningKeyRecords.listVerifiable | SigningKeyRecords.ts:480 (`ORDER BY "createdAt" DESC, kid DESC`) | SigningKeyRecords.ts:171 and SigningKeyRecords.ts:172 (`newestFirst`: `Keyset.chronological` desc on `kid`; called at `:321`) | `(createdAt, kid)` desc | `createdAt` DateTime; `kid` collation | unpaged | read | adopt (signingKeyOrder, kid collation; findCurrent derives) |
| ORD13-19 | listing | SamlRecords.listByOrganization | SamlRecords.ts:636 (`ORDER BY "createdAt", id`) | SamlRecords.ts:248 and SamlRecords.ts:249 (`byCreation`: `Keyset.chronological` asc; called at `:413`) | `(createdAt, id)` asc | `createdAt` DateTime; `id` canonical | unpaged | keyed | adopt (connectionOrder) |
| ORD13-20 | listing | SamlRecords.listSpKeys | SamlRecords.ts:675 (`ORDER BY "createdAt" DESC, id DESC`) | SamlRecords.ts:259 and SamlRecords.ts:260 (`newestFirst`: `Keyset.chronological` desc; called at `:445`) | `(createdAt, id)` desc | `createdAt` DateTime; `id` canonical | unpaged | derived | adopt (spKeyOrder) |
| ORD13-21 | listing | SamlRecords.findSessions | SamlRecords.ts:677 (`sessionsOf`: `WHERE "connectionId" AND "nameId"`, no `ORDER BY`) | SamlRecords.ts:469 and SamlRecords.ts:472 (`filter` over the append-ordered `sessions` array, no sort) | none (memory: insertion order; SQL: heap order) | `createdAt` DateTime; `sessionId` canonical (core session id) | unpaged | derived | adopt (sessionOrder) |
| ORD13-22 | listing | ScimRecords.listConnections | ScimRecords.ts:552 (`ORDER BY "createdAt", id`) | ScimRecords.ts:231 (`byCreation`; helper at ScimRecords.ts:178 and ScimRecords.ts:179) | `(createdAt, id)` asc | `createdAt` DateTime; `id` canonical | unpaged | keyed | adopt (connectionOrder) |
| ORD13-23 | listing | ScimRecords.list | ScimRecords.ts:610 (`ORDER BY "createdAt", "resourceId" LIMIT OFFSET`) | ScimRecords.ts:393 (`byCreation`, then the offset and limit slice) | `(createdAt, resourceId)` asc | `createdAt` DateTime; `resourceId` canonical | limit/offset | read | adopt (linkOrder; offset kept) |
| ORD13-24 | listing | ScimRecords.linksOfResource | ScimRecords.ts:620 (`ORDER BY "createdAt", "scimConnectionId"`) | ScimRecords.ts:451 (`byCreation`) | `(createdAt, scimConnectionId)` asc | `createdAt` DateTime; `scimConnectionId` canonical | unpaged | crossTenant | adopt (resourceLinkOrder) |
| ORD13-25 | listing | WebhookRecords.listEndpoints | WebhookRecords.ts:1025 (`ORDER BY "createdAt", id`) | WebhookRecords.ts:591 (`byCreation`; helper at WebhookRecords.ts:317 and WebhookRecords.ts:318: `Keyset.chronological` asc) | `(createdAt, id)` asc | `createdAt` DateTime; `id` canonical | unpaged | scoped | adopt (endpointOrder) |
| ORD13-26 | listing | WebhookRecords.listEnabledEndpoints | WebhookRecords.ts:1032 (`ORDER BY "createdAt", id`) | WebhookRecords.ts:598 (`byCreation`, the helper of ORD13-25) | `(createdAt, id)` asc | `createdAt` DateTime; `id` canonical | unpaged | crossTenant | adopt (endpointOrder) |
| ORD13-27 | listing | WebhookRecords.listDeliveries | WebhookRecords.ts:1117 (`ORDER BY id DESC LIMIT`) | WebhookRecords.ts:800 (`b.id.localeCompare(a.id)`, then `slice(0, limit)`; its own `before` filter at `:798` compares by code unit) | `id` desc | `id` canonical | before cursor (hand-rolled `id <` and `LIMIT`) | scoped | adopt (deliveryOrder, a Declaration) |
| ORD13-28 | listing | WebhookRecords.listBySubject | WebhookRecords.ts:1125 (`ORDER BY "createdAt", id`) | WebhookRecords.ts:831 (`byCreation`, the helper of ORD13-25) | `(createdAt, id)` asc | `createdAt` DateTime; `id` canonical | unpaged | crossTenant | adopt (subjectDeliveryOrder) |
| ORD13-29 | outside | TeamRecords.getAncestors | TeamRecords.ts:847 (`ORDER BY c.depth ASC`) | TeamRecords.ts:352 and TeamRecords.ts:387 (`ancestorsIn` walks `parentId` pointers, nearest first, no sort call) | closure depth asc, nearest first | `c.depth` number (no text; one ancestor per depth) | unpaged | keyed | adopt (ancestorOrder) |
| ORD13-30 | outside | TeamRecords.getDescendants | TeamRecords.ts:853 (`ORDER BY c.depth ASC, t."createdAt" ASC, t.id ASC`) | TeamRecords.ts:366, TeamRecords.ts:367 and TeamRecords.ts:368 (`descendantsIn`: all teams sorted by `Keyset.chronological`, then taken level by level), TeamRecords.ts:397 | depth asc, then `(createdAt, id)` asc within a level | `c.depth` number; `t.createdAt` DateTime; `t.id` canonical | unpaged | keyed | adopt (descendantOrder) |
| ORD13-31 | outside | TeamRecords.getSubtree | TeamRecords.ts:853 (the same statement with `depth >= 0`) | TeamRecords.ts:407 and TeamRecords.ts:412 (`[team, ...descendantsIn]`, the sort of ORD13-30) | the team, then its descendants in the order of ORD13-30 | as ORD13-30 | unpaged | keyed | adopt (descendantOrder) |
| ORD13-32 | outside | DomainClaims.routes | DomainClaims.ts:304 (`rows.toSorted(byProtocol)`, no `ORDER BY`) | DomainClaims.ts:189 (`toSorted(byProtocol)`) | sorted in code on both adapters (Phase 10) | protocol then domain; no `createdAt` | unpaged | keyed | exempt: sorted in code on both adapters (Phase 10), never by SQL ORDER BY, because Postgres collation is not code-unit order (BASE-06); no createdAt |
| ORD13-33 | outside | DomainClaims.domainsOf | DomainClaims.ts:319 (`toSorted()`, no `ORDER BY`) | DomainClaims.ts:197 (`toSorted()`) | domain by code unit on both adapters (Phase 10) | domain collation-defined text; no `createdAt` | unpaged | keyed | exempt: sorted in code on both adapters (Phase 10), never by SQL ORDER BY, because Postgres collation is not code-unit order (BASE-06); no createdAt |
| ORD13-34 | outside | PasskeyCredentials.listByUser | PasskeyCredentials.ts:381 (`WHERE "userId"`, no `ORDER BY`) | PasskeyCredentials.ts:177 (`HashMap.values` filtered, no sort) | none | `createdAt` DateTime; `id` collation (an authenticator credential id, not uuid-shaped) | unpaged | derived | adopt (credentialOrder, id collation) |
| ORD13-35 | outside | RoleAssignments.roleNames | RoleAssignments.ts:155 (`SELECT role`, no `ORDER BY`) | RoleAssignments.ts:83 (`namesOf`, no sort) | none | role names, read as a set | unpaged | read | exempt: set read, consumers use the answer as a set (confirmed in 13-09) |
| ORD13-36 | outside | RoleAssignments.holders | RoleAssignments.ts:149 (`SELECT "userId"`, no `ORDER BY`) | RoleAssignments.ts:84 (`HashMap.entries` filtered, no sort) | none | user ids, read as a set | unpaged | read | exempt: set read, consumers use the answer as a set (confirmed in 13-09) |
| ORD13-37 | outside | RoleAssignments.outside | RoleAssignments.ts:142 and RoleAssignments.ts:143 (`SELECT "userId", role`, no `ORDER BY`) | RoleAssignments.ts:92 (`HashMap.entries` flat-mapped, no sort) | none | (userId, role) pairs, read as a set | unpaged | read | exempt: set read, consumers use the answer as a set (confirmed in 13-09) |
| ORD13-38 | outside | TwoFactorRecoveryCodes.listUnused | TwoFactorStore.ts:517 (`ORDER BY id`) | TwoFactorStore.ts:302 and TwoFactorStore.ts:306 (insertion order, filtered on `usedAt`) | SQL `id` (database collation); memory insertion order | `id` canonical | unpaged | read | exempt: order unobservable, SecondFactor.ts:394 verifies every hash with no early exit |
| ORD13-39 | outside | NoteRecords.listByOwner | Template.ts:225 (`ORDER BY created ASC`, no tie-break; the plugin template, `NoteRecords`) | Template.ts:175 and Template.ts:178 (insertion order, filtered on owner and tenant) | SQL `created` asc; memory insertion order | `created` DateTime; `id` canonical | unpaged | read | adopt (noteOrder) |

## Order sites

Every remaining hit line in the scope files that no operation row cites as its SQL or memory cell. `Kind` is `queue`, `latest-one`, `ledger` or `internal`.

| Id | Kind | Operation | SQL file:line | Memory file:line | Order today | Keys and text | Paged | Verdict today | Phase 13 status |
|----|------|-----------|---------------|------------------|-------------|---------------|-------|---------------|-----------------|
| ORD13-S1 | queue | WebhookRecords.claimDue | WebhookRecords.ts:1088 (`ORDER BY d."nextAttemptAt", d.id LIMIT`) | WebhookRecords.ts:558 and WebhookRecords.ts:560 (`.sort` on `millis(nextAttemptAt)`, then `a.id.localeCompare(b.id)`) | `(nextAttemptAt, id)` asc | `nextAttemptAt` DateTime; `id` canonical | unpaged (limit) | atomic and race | exempt: queue claim; memory drops locale comparison for code unit in 13-07 |
| ORD13-S2 | latest-one | SigningKeyRecords.findCurrent | SigningKeyRecords.ts:470 (`ORDER BY "createdAt" DESC, kid DESC LIMIT 1`) | SigningKeyRecords.ts:313 (`newestFirst(...).find` on `rotatedAt` none) | `(createdAt, kid)` desc, first row | `createdAt` DateTime; `kid` collation | unpaged (one row) | read | adopt (signingKeyOrder) |
| ORD13-S3 | internal | SigningKeyRecords (the JWK key sort used by `isSameKey`) | none (no SQL twin) | SigningKeyRecords.ts:195 (`Object.entries(value).sort(...)`, code-unit order of JSON object keys) | asc | byte-defined text | unpaged | n/a | exempt: internal, not a row order |
| ORD13-S4 | ledger | ImpersonationRecords (`ledgerTail`, the last link) | ImpersonationRecords.ts:548 (`ORDER BY seq DESC LIMIT 1`) | ImpersonationRecords.ts:460 (the append-ordered `ledger` array) | `seq` desc, first row | `seq` ledger sequence | unpaged (one row) | n/a | exempt: hash chain |
| ORD13-S5 | ledger | ImpersonationRecords (`ledgerAll`, read by `verifyChain`) | ImpersonationRecords.ts:569 (`ORDER BY seq ASC`) | ImpersonationRecords.ts:460 (the append-ordered `ledger` array) | `seq` asc | `seq` ledger sequence | unpaged | n/a | exempt: hash chain |
| ORD13-S6 | internal | ImpersonationRecords.closeExpired (`closeOrder`) | ImpersonationRecords.ts:662 (`UPDATE ... RETURNING *`, no `ORDER BY`; sorted in code at `:742`) | ImpersonationRecords.ts:249 (`closeOrder`: `endedAt` millis then `id` by code unit; called at `:421`) | `(endedAt, id)` asc, in code on both adapters | `endedAt` DateTime; `id` canonical | unpaged | atomic and race | exempt: closeExpired is atomic, its order is internal |
| ORD13-S7 | internal | DomainClaims (claim lock) | none (no `ORDER BY`) | DomainClaims.ts:236 (`input.domains.toSorted()`, the order the claim locks the domains in) | asc by code unit | domain text | unpaged | n/a | exempt: lock order, not a row order |
| ORD13-S8 | internal | TwoFactorRecoveryCodes.listUnused (the SQL statement of ORD13-38) | TwoFactorStore.ts:517 (`ORDER BY id`) | none | `id` asc | `id` canonical | unpaged | read | exempt: order unobservable, cited by ORD13-38 |
| ORD13-S9 | internal | OrganizationRecords (the `pageOrder` declaration) | none | OrganizationRecords.ts:68 (`order: Order.String` of the `id` key; the id key gains `text` in 13-04) | `(createdAt, id)` asc | `id` canonical | keyset | n/a | exempt: declaration line of `pageOrder`, cited by ORD13-1; not an order site of its own |
| ORD13-S10 | internal | ImpersonationRecords (the `pageOrder` declaration) | none | ImpersonationRecords.ts:195 (`order: Order.String` of the `id` key; the id key gains `text` in 13-08) | `(startedAt, id)` desc | `id` canonical | keyset | n/a | exempt: declaration line of `pageOrder`, cited by ORD13-13; not an order site of its own |

## Outside the Records modules

Every other hit-set-A line, with Phase 8's reasons, re-pointed to the HEAD lines above.

| Id | file:line | Store | Phase 13 status |
|----|-----------|-------|-----------------|
| ORD13-O1 | Migrations.ts:175 | `packages/core/src/Migrations.ts`, the applied-migrations read (`ORDER BY migration_id ASC`) | exempt: the migration runner's own ledger read, statement-internal, not a store listing |
| ORD13-O2 | BetterAuthSource.ts:263 | `packages/migrate-better-auth/src/BetterAuthSource.ts`, user batch | exempt: one-off migration source, `id > cursor ORDER BY id LIMIT` is a batch cursor, statement-internal |
| ORD13-O3 | BetterAuthSource.ts:272 | `packages/migrate-better-auth/src/BetterAuthSource.ts`, account batch | exempt: the same one-off migration source, `ORDER BY id` over an `IN (ids)` batch, statement-internal |
| ORD13-O4 | SealedColumn.ts:296 | `packages/sql/src/SealedColumn.ts`, the re-seal sweep | exempt: `key > last ORDER BY key LIMIT batch` is a batch cursor over a key column, statement-internal |
| ORD13-O5 | UserStoreSql.ts:202 | `packages/sql/src/UserStoreSql.ts`, `UserStore` page | exempt: core store, already a declared keyset page (`seek.orderBy`), outside the Records modules |
| ORD13-O6 | AccountStoreSql.ts:149 | `packages/sql/src/AccountStoreSql.ts`, a user's accounts | exempt: core store with its own declared `(createdAt, id)` order (BEH-EA-036) |
| ORD13-O7 | SessionStoreSql.ts:204 | `packages/sql/src/SessionStoreSql.ts`, live-session page, first page | exempt: core store, `(createdAt, id)` ascending |
| ORD13-O8 | SessionStoreSql.ts:210 | `packages/sql/src/SessionStoreSql.ts`, live-session page, later pages | exempt: the same core store, the row-value seek branch of the same page |
| ORD13-O9 | SessionStoreSql.ts:302 | `packages/sql/src/SessionStoreSql.ts`, `liveIdsQuery` | exempt: core store, `lastActiveAt, id` order picks which live sessions to evict, statement-internal |
| ORD13-O10 | AuditLogStoreSql.ts:114 | `packages/sql/src/AuditLogStoreSql.ts`, the audit listing | exempt: core store with its own declared order (`occurredAt DESC, id DESC`, ESA-002) |
| ORD13-O11 | AuditLogStoreSql.ts:137 | `packages/sql/src/AuditLogStoreSql.ts`, `AuditLog.replay` page | exempt: byte-defined cursor replay, `id COLLATE "C"` on Postgres (ESA-003) |
| ORD13-O12 | AuditLogStoreSql.ts:156 | `packages/sql/src/AuditLogStoreSql.ts`, the erasure read | exempt: `ORDER BY id FOR UPDATE` fixes the lock order of the rows an erasure rewrites, statement-internal |
| ORD13-O13 | TestSql.ts:263 | `packages/test/src/TestSql.ts`, SQLite index introspection | exempt: test harness schema introspection, no store contract |
| ORD13-O14 | TestSql.ts:303 | `packages/test/src/TestSql.ts`, column introspection | exempt: test harness schema introspection, no store contract |
| ORD13-O15 | TestSql.ts:329 | `packages/test/src/TestSql.ts`, unique-key introspection | exempt: test harness schema introspection, no store contract |
| ORD13-O16 | contractRunner.ts:190 | `packages/test/src/internal/contractRunner.ts`, `sqlite_master` read | exempt: test harness schema snapshot, no store contract |

## Adopted order sites

The rows above cite the lines at the Phase 13 base. Adoption moved them: each adopted listing now writes its memory order as `Keyset.sorted(<declaration>, rows)` and its SQL as `ORDER BY ${KeysetSql.orderBy(<declaration>)(sql)}` (or `seek.orderBy`, `deliverySeek.orderBy` for a paged one). This table cites each of those lines at the end-state HEAD, with the operation row it belongs to; the operation rows keep the base record.

| Id | file:line | Operation | Row | Derived from | Phase 13 status |
|----|-----------|-----------|-----|--------------|-----------------|
| E1 | ApiKeyClientRecords.ts:132 | ApiKeyClientRecords.listByOwner | ORD13-14 | memory: `apiKeyClientOrder` | adopt (apiKeyClientOrder) |
| E2 | ApiKeyClientRecords.ts:219 | ApiKeyClientRecords.listByOwner | ORD13-14 | SQL: `apiKeyClientOrder` | adopt (apiKeyClientOrder) |
| E3 | ApiKeyRecords.ts:168 | ApiKeyRecords.listByOwner | ORD13-15 | memory: `apiKeyOrder` | adopt (apiKeyOrder) |
| E4 | ApiKeyRecords.ts:265 | ApiKeyRecords.listByOwner | ORD13-15 | SQL: `apiKeyOrder` | adopt (apiKeyOrder) |
| E5 | ConnectionRecords.ts:303 | ConnectionRecords.listByOrganization | ORD13-12 | memory: `connectionOrder` | adopt (connectionOrder) |
| E6 | ConnectionRecords.ts:526 | ConnectionRecords.listByOrganization | ORD13-12 | SQL: `connectionOrder` | adopt (connectionOrder) |
| E7 | DeviceClientRecords.ts:158 | DeviceClientRecords.list | ORD13-16 | SQL: `deviceClientOrder` | adopt (deviceClientOrder) |
| E8 | DeviceClientRecords.ts:92 | DeviceClientRecords.list | ORD13-16 | memory: `deviceClientOrder` | adopt (deviceClientOrder) |
| E9 | DeviceGrantRecords.ts:237 | DeviceGrantRecords.listByUser | ORD13-17 | memory: `deviceGrantOrder` | adopt (deviceGrantOrder) |
| E10 | DeviceGrantRecords.ts:396 | DeviceGrantRecords.listByUser | ORD13-17 | SQL: `deviceGrantOrder` | adopt (deviceGrantOrder) |
| E11 | ImpersonationRecords.ts:196 | ImpersonationRecords (the pageOrder declaration) | S10 | memory: `pageOrder` | adopt (pageOrder) |
| E12 | ImpersonationRecords.ts:684 | ImpersonationRecords.list | ORD13-13 | SQL: `pageOrder` | adopt (pageOrder) |
| E13 | InvitationRecords.ts:283 | InvitationRecords.listByOrganization | ORD13-5 | memory: `invitationOrder` | adopt (invitationOrder) |
| E14 | InvitationRecords.ts:291 | InvitationRecords.listByEmail | ORD13-6 | memory: `invitationOrder` | adopt (invitationOrder) |
| E15 | InvitationRecords.ts:299 | InvitationRecords.listByInviter | ORD13-7 | memory: `invitationOrder` | adopt (invitationOrder) |
| E16 | InvitationRecords.ts:479 | InvitationRecords.listByOrganization | ORD13-5 | SQL: `invitationOrder` | adopt (invitationOrder) |
| E17 | InvitationRecords.ts:487 | InvitationRecords.listByEmail | ORD13-6 | SQL: `invitationOrder` | adopt (invitationOrder) |
| E18 | InvitationRecords.ts:495 | InvitationRecords.listByInviter | ORD13-7 | SQL: `invitationOrder` | adopt (invitationOrder) |
| E19 | MembershipRecords.ts:213 | MembershipRecords.listByOrganization | ORD13-3 | memory: `membershipOrder, Keyset.reverse` | adopt (membershipOrder, Keyset.reverse) |
| E20 | MembershipRecords.ts:337 | MembershipRecords.listByOrganization | ORD13-3 | memory: `membershipOrder, Keyset.reverse` | adopt (membershipOrder, Keyset.reverse) |
| E21 | MembershipRecords.ts:349 | MembershipRecords.listByUser | ORD13-4 | memory: `membershipOrder` | adopt (membershipOrder) |
| E22 | MembershipRecords.ts:514 | MembershipRecords.listByOrganization | ORD13-3 | SQL: `membershipOrder, Keyset.reverse` | adopt (membershipOrder, Keyset.reverse) |
| E23 | MembershipRecords.ts:523 | MembershipRecords.listByUser | ORD13-4 | SQL: `membershipOrder` | adopt (membershipOrder) |
| E24 | OrgRoleRecords.ts:195 | OrgRoleRecords.listByOrganization | ORD13-8 | memory: `orgRoleOrder` | adopt (orgRoleOrder) |
| E25 | OrgRoleRecords.ts:313 | OrgRoleRecords.listByOrganization | ORD13-8 | SQL: `orgRoleOrder` | adopt (orgRoleOrder) |
| E26 | OrganizationRecords.ts:278 | OrganizationRecords.listByIds | ORD13-2 | memory: `pageOrder` | adopt (pageOrder) |
| E27 | OrganizationRecords.ts:380 | OrganizationRecords.listByIds | ORD13-2 | SQL: `pageOrder` | adopt (pageOrder) |
| E28 | OrganizationRecords.ts:468 | OrganizationRecords.listPage | ORD13-1 | SQL: `pageOrder` | adopt (pageOrder) |
| E29 | OrganizationRecords.ts:69 | OrganizationRecords (the pageOrder declaration) | S9 | memory: `pageOrder` | adopt (pageOrder) |
| E30 | PasskeyCredentials.ts:412 | PasskeyCredentials.listByUser | ORD13-34 | SQL: `credentialOrder` | adopt (credentialOrder) |
| E31 | SamlRecords.ts:460 | SamlRecords.listByOrganization | ORD13-19 | memory: `connectionOrder` | adopt (connectionOrder) |
| E32 | SamlRecords.ts:495 | SamlRecords.listSpKeys | ORD13-20 | memory: `spKeyOrder` | adopt (spKeyOrder) |
| E33 | SamlRecords.ts:523 | SamlRecords.findSessions | ORD13-21 | memory: `sessionOrder` | adopt (sessionOrder) |
| E34 | SamlRecords.ts:690 | SamlRecords.listByOrganization | ORD13-19 | SQL: `connectionOrder` | adopt (connectionOrder) |
| E35 | SamlRecords.ts:729 | SamlRecords.listSpKeys | ORD13-20 | SQL: `spKeyOrder` | adopt (spKeyOrder) |
| E36 | SamlRecords.ts:741 | SamlRecords.findSessions | ORD13-21 | SQL: `sessionOrder` | adopt (sessionOrder) |
| E37 | ScimRecords.ts:277 | ScimRecords.listConnections | ORD13-22 | memory: `connectionOrder` | adopt (connectionOrder) |
| E38 | ScimRecords.ts:439 | ScimRecords.list | ORD13-23 | memory: `linkOrder` | adopt (linkOrder) |
| E39 | ScimRecords.ts:497 | ScimRecords.linksOfResource | ORD13-24 | memory: `resourceLinkOrder` | adopt (resourceLinkOrder) |
| E40 | ScimRecords.ts:598 | ScimRecords.listConnections | ORD13-22 | SQL: `connectionOrder` | adopt (connectionOrder) |
| E41 | ScimRecords.ts:656 | ScimRecords.list | ORD13-23 | SQL: `linkOrder` | adopt (linkOrder) |
| E42 | ScimRecords.ts:666 | ScimRecords.linksOfResource | ORD13-24 | SQL: `resourceLinkOrder` | adopt (resourceLinkOrder) |
| E43 | SigningKeyRecords.ts:327 | SigningKeyRecords.findCurrent | S2 | memory: `signingKeyOrder` | adopt (signingKeyOrder) |
| E44 | SigningKeyRecords.ts:340 | SigningKeyRecords.listVerifiable | ORD13-18 | memory: `signingKeyOrder` | adopt (signingKeyOrder) |
| E45 | SigningKeyRecords.ts:492 | SigningKeyRecords.findCurrent | S2 | SQL: `signingKeyOrder` | adopt (signingKeyOrder) |
| E46 | SigningKeyRecords.ts:502 | SigningKeyRecords.listVerifiable | ORD13-18 | SQL: `signingKeyOrder` | adopt (signingKeyOrder) |
| E47 | TeamRecords.ts:1000 | TeamRecords.listTeamsByOrganization | ORD13-9 | SQL: `teamOrder` | adopt (teamOrder) |
| E48 | TeamRecords.ts:1062 | TeamRecords.listTeamMembers | ORD13-10 | SQL: `teamMemberOrder` | adopt (teamMemberOrder) |
| E49 | TeamRecords.ts:1079 | TeamRecords.listTeamsByUser | ORD13-11 | SQL: `teamOrder` | adopt (teamOrder) |
| E50 | TeamRecords.ts:471 | TeamRecords.getAncestors | ORD13-29 | memory: `ancestorOrder` | adopt (ancestorOrder) |
| E51 | TeamRecords.ts:481 | TeamRecords.getDescendants | ORD13-30 | memory: `descendantOrder` | adopt (descendantOrder) |
| E52 | TeamRecords.ts:493 | TeamRecords.getSubtree | ORD13-31 | memory: `descendantOrder` | adopt (descendantOrder) |
| E53 | TeamRecords.ts:556 | TeamRecords.listTeamsByOrganization | ORD13-9 | memory: `teamOrder` | adopt (teamOrder) |
| E54 | TeamRecords.ts:794 | TeamRecords.listTeamMembers | ORD13-10 | memory: `teamMemberOrder` | adopt (teamMemberOrder) |
| E55 | TeamRecords.ts:809 | TeamRecords.listTeamsByUser | ORD13-11 | memory: `teamOrder` | adopt (teamOrder) |
| E56 | TeamRecords.ts:934 | TeamRecords.getAncestors | ORD13-29 | SQL: `ancestorOrder` | adopt (ancestorOrder) |
| E57 | TeamRecords.ts:940 | TeamRecords.getDescendants and TeamRecords.getSubtree (ORD13-31), one statement | ORD13-30 | SQL: `descendantOrder` | adopt (descendantOrder) |
| E58 | Template.ts:254 | NoteRecords.listByOwner | ORD13-39 | SQL: `noteOrder` | adopt (noteOrder) |
| E59 | WebhookRecords.ts:1084 | WebhookRecords.listEndpoints | ORD13-25 | SQL: `endpointOrder` | adopt (endpointOrder) |
| E60 | WebhookRecords.ts:1091 | WebhookRecords.listEnabledEndpoints | ORD13-26 | SQL: `endpointOrder` | adopt (endpointOrder) |
| E61 | WebhookRecords.ts:1176 | WebhookRecords.listDeliveries | ORD13-27 | SQL: `deliveryOrder` | adopt (deliveryOrder) |
| E62 | WebhookRecords.ts:1184 | WebhookRecords.listBySubject | ORD13-28 | SQL: `subjectDeliveryOrder` | adopt (subjectDeliveryOrder) |
| E63 | WebhookRecords.ts:643 | WebhookRecords.listEndpoints | ORD13-25 | memory: `endpointOrder` | adopt (endpointOrder) |
| E64 | WebhookRecords.ts:653 | WebhookRecords.listEnabledEndpoints | ORD13-26 | memory: `endpointOrder` | adopt (endpointOrder) |
| E65 | WebhookRecords.ts:888 | WebhookRecords.listBySubject | ORD13-28 | memory: `subjectDeliveryOrder` | adopt (subjectDeliveryOrder) |

## End state

Every hand-written order line left in the scope files after Phase 13, checked by `13-order-census-check.sh --end`: no row here is a listing's order; each is a queue claim, a ledger read, an internal sort or an order sorted in code on purpose (the exempt criteria above). A row is stale when it cites no line the script still finds.

| Site | file:line | Kind | Phase 13 status |
|------|-----------|------|-----------------|
| DomainClaims.routes, memory (ORD13-32) | DomainClaims.ts:189 | internal | exempt: sorted in code on both adapters (Phase 10), never by SQL ORDER BY, because Postgres collation is not code-unit order (BASE-06); no createdAt |
| DomainClaims.domainsOf, memory (ORD13-33) | DomainClaims.ts:197 | internal | exempt: sorted in code on both adapters (Phase 10), never by SQL ORDER BY, because Postgres collation is not code-unit order (BASE-06); no createdAt |
| DomainClaims claim lock (ORD13-S7) | DomainClaims.ts:236 | internal | exempt: lock order of the domains an organization claims, not a row order |
| DomainClaims.routes, SQL adapter (ORD13-32) | DomainClaims.ts:304 | internal | exempt: sorted in code on both adapters (Phase 10), never by SQL ORDER BY, because Postgres collation is not code-unit order (BASE-06); no createdAt |
| DomainClaims.domainsOf, SQL adapter (ORD13-33) | DomainClaims.ts:319 | internal | exempt: sorted in code on both adapters (Phase 10), never by SQL ORDER BY, because Postgres collation is not code-unit order (BASE-06); no createdAt |
| ImpersonationRecords.closeExpired (`closeOrder`, ORD13-S6) | ImpersonationRecords.ts:250 | internal | exempt: closeExpired is atomic, its order is internal: sorted in code on both adapters by `(endedAt, id)` |
| ImpersonationRecords `ledgerTail` (ORD13-S4) | ImpersonationRecords.ts:549 | ledger | exempt: hash chain, `seq` desc LIMIT 1 is the last link |
| ImpersonationRecords `ledgerAll` (ORD13-S5) | ImpersonationRecords.ts:570 | ledger | exempt: hash chain, `seq` asc is the chain read by `verifyChain` |
| SigningKeyRecords JWK key sort (`isSameKey`, ORD13-S3) | SigningKeyRecords.ts:208 | internal | exempt: internal, code-unit order of JSON object keys, not a row order |
| TwoFactorRecoveryCodes.listUnused (ORD13-38, ORD13-S8) | TwoFactorStore.ts:517 | listing | exempt: order unobservable, SecondFactor.ts:394 verifies every hash with no early exit |
| WebhookRecords.claimDue, SQL (ORD13-S1) | WebhookRecords.ts:1147 | queue | exempt: queue claim, `(nextAttemptAt, id)` picks which due delivery a worker leases; not a listing |
| WebhookRecords.claimDue, memory (ORD13-S1) | WebhookRecords.ts:613 | queue | exempt: queue claim, `dueOrder` keeps a module-level comparator by `(nextAttemptAt, id)` code unit; 13-07 dropped the locale comparison |

## Check runs

All runs at HEAD `c49f6fd0` plus this census. The hit sets measured A=44, B=33, C=5, the planning-time expectation. Mutated copies were written under `${TMPDIR:-/tmp}/awthaq-p13-mut/`, never inside the repo. Output lines below are verbatim.

**(a) Default mode, exit 0:** `bash .planning/phases/13-one-declared-order-per-records-listing/13-order-census-check.sh`

```text
A=44 B=33 C=5 rows=65 listings=28 operations=39 missing=0
```

The 65 rows are the 39 operation rows, 10 order-site rows and 16 outside-the-Records rows.

**(b) `--end` mode, exit 1** (the end state is refused at the base: 13 `Keyset.chronological` callers, 2 `localeCompare` lines in `WebhookRecords.ts`, 48 hand-written order lines with no `## End state` table yet; the 48 `uncited <file>:<line>` lines are omitted here): `bash .planning/phases/13-one-declared-order-per-records-listing/13-order-census-check.sh --end`

```text
end: chronological=13 localeCompare=2 handwritten=48 cited=0 offenders=48
```

**(c) Mutation, one row deleted, exit 1:** `CENSUS_DOC=<copy without the ORD13-6 row, InvitationRecords.listByEmail> bash .../13-order-census-check.sh`

```text
listing count mismatch: stated=28 rows=27
operation count mismatch: stated=39 rows=38
missing operation InvitationRecords.listByEmail
A=44 B=33 C=5 rows=64 listings=27 operations=38 missing=3
```

`InvitationRecords.listByEmail` has no `ORDER BY` and no sort at the base, so no hit-set line is cited only by its row; the script names the stale counts and the missing operation instead. Run (c2) is the same mutation on a row that does carry hit lines.

**(c2) Mutation, a row with hit lines deleted, exit 1:** `CENSUS_DOC=<copy without the ORD13-15 row, ApiKeyRecords.listByOwner> bash .../13-order-census-check.sh`

```text
missing ApiKeyRecords.ts:100
missing ApiKeyRecords.ts:248
missing ApiKeyRecords.ts:99
missing module ApiKeyRecords.ts
listing count mismatch: stated=28 rows=27
operation count mismatch: stated=39 rows=38
missing operation ApiKeyRecords.listByOwner
A=44 B=33 C=5 rows=64 listings=27 operations=38 missing=7
```

**(d) Mutation, a status without a declaration, exit 1:** `CENSUS_DOC=<copy whose ORD13-1 status is `adopt` instead of `adopt (pageOrder)`> bash .../13-order-census-check.sh`

```text
bad status ORD13-1: adopt
A=44 B=33 C=5 rows=65 listings=28 operations=39 missing=1
```

**(e) `--end` mode at the end state, exit 0** (13-10; HEAD `03db5fc9`): no `Keyset.chronological`, no `localeCompare` in any `*Records.ts`, and the 12 hand-written order lines each cited by a row of `## End state`: `bash .planning/phases/13-one-declared-order-per-records-listing/13-order-census-check.sh --end`

```text
end: chronological=0 localeCompare=0 handwritten=12 cited=12 offenders=0
```

**(f) Default mode at the end state, exit 0** (13-10): the hit sets grew by the derived `ORDER BY ${...}` and `Keyset.sorted` lines of the adopted listings, and the 71 lines the adoption moved or added are cited by `## Adopted order sites` (65) and `## End state` (6 of its 12): `bash .planning/phases/13-one-declared-order-per-records-listing/13-order-census-check.sh`

```text
A=53 B=35 C=5 rows=65 listings=28 operations=39 missing=0
```

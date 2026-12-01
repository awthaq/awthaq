# Architecture Research: integrating the six batch-4 deepenings

**Domain:** awthaq, an Effect v4 TypeScript auth monorepo (pre-1.0, unpublished). Subsequent milestone: v1.1 Architecture Deepening, batch 4 (review of 2026-12-01).
**Researched:** 2026-12-01
**Confidence:** HIGH on dependency direction, file inventories, current code behaviour and ADR text (all read from the working tree at `ac865559`; every `package.json` read). MEDIUM on the design recommendations marked "decision" (judgment calls with a named alternative). Evidence for candidates 3 and 6 is code reading, not reproduced (the milestone brief says the same); nothing here was executed.
**Method note:** no external sources were needed; the question is entirely about this repository, so the research-plan/fetch seam was not used. The brief's counts were re-checked and where they differ the difference is stated.

---

## 0. Answers to the questions asked, up front

| Question | Answer | Basis |
|---|---|---|
| Can `@awthaq/organization`'s gate be used by `@awthaq/scim`? | Yes, with no new edge. `scim` already depends on `organization` (`dependsOn: [Organization]`) and already requires the exposed `OrganizationDirectory`, `OrganizationMembers`, `OrganizationTeams` and `OrganizationConnectionLifecycle`. Put the gate on an exposed service (recommended: `OrganizationDirectory`). | `packages/scim/package.json`, `scim/src/Scim.ts:50-53`, `ScimConnections.ts:20` |
| Can "sso" depend on organization's `DomainClaims` without breaking ADR-EA-001/010/040? | There is no `@awthaq/sso` package: `Sso` is `packages/saml/src/Sso.ts` and `saml` already depends on `organization`. It must not import `DomainClaims` (`RecordsBoundary.test.ts` refuses the `@awthaq/organization/records` specifier and any `*Records`/`DomainClaims` name from the root, and states "the claim store is reached only through `OrganizationConnectionLifecycle`"). Reach the index through the already-exposed lifecycle (add a read side). ADR-001 is untouched (everything stays a Layer). ADR-010 is untouched (an exposed domain service is not a port; key `awthaq/plugin/organization/...`, never `awthaq/ports/...`). ADR-040 gets a revision note (decision 5, the second consumer shape), no decision text change. | `organization/test/RecordsBoundary.test.ts`, ADR-EA-040 rev 1.3 |
| Can `@awthaq/sql` own a tenancy catalogue that core's `Auth.make` calls? | Yes. `core -> sql` is by design (ADR-EA-041 decision 3; the reverse edge is the cycle `tsc -b` and `pnpm circular` refuse). The catalogue's input must be structural (`{ id, dependsOn: ReadonlyArray<{ id }>, tenancy }`), never `AuthPlugin.Any`, which lives in core. The error class `TenancyDeclarationInvalid` stays in core (it is in `Auth.make`'s public error union); sql returns plain violation data and `Auth.ts` wraps it. | `core/package.json` (deps: api, ports, sql), `sql/package.json` (deps: api, ports) |
| Any new package edge in the whole milestone? | None. Every consumer named below already depends on its provider (table in section 1). `pnpm circular` stays clean if the four file-level rules in section 5 are followed. | all 29 `package.json` read |

Corrections to the brief, all checked in code:

1. **No `@awthaq/sso`**; `Sso` is in `@awthaq/saml`.
2. **SCIM `createConnection` already goes through the lifecycle gate** (F-04-01 fixed in the v1.0 follow-up, `scimProtocol` descriptor). What SCIM still lacks is the gate on its *other* writes: member/team calls it makes through `OrganizationMembers`/`OrganizationTeams` (covered once those are gated) and its own `scim_resource` link/unlink rows that are not inside an `attach` callback.
3. **The suggested "1 before 2" order is inverted by the evidence.** Candidate 2 deletes the `sortedDomains`/`ORDER BY domain` listings and `findByDomain`; candidate 1 would declare orders for them first. See section 4.
4. **The "58 capture sites" cannot all move to a recorder in `@awthaq/test`.** `core` has no dependency on `@awthaq/test` (and `test -> core` makes the reverse a dev cycle); about 29 of the 47 `.stream`/`.subscribe` occurrences in tests are in `packages/core/test` (10 files). ADR-EA-054 already records "a test outside `@awthaq/test`'s reach (`core`, `server`)" as a negative. My count is occurrences of `.stream`/`.subscribe`, not the review's method, so treat 47 vs 58 as unreconciled.
5. **`@awthaq/web` already depends on `@awthaq/server`** (and `qadi`, `next`, `test` do too), so candidate 6 adds no edge.

---

## 1. Standard architecture the six changes must fit

### Strata and the import rule (verified from `package.json`)

`spec/overview.md`: "A stratum depends only on strata below it."

```
api (1) <- ports (2) <- sql (3) <- core (4) <- server (5) <- qadi (6) <- plugins <- cli / test / features
```

| Package | `@awthaq/*` runtime deps (verified) | Relevant to |
|---|---|---|
| ports | api | 1 (Keyset) |
| sql | api, ports | 1 (KeysetSql), 3 (SqlStore.atomically), 5 (catalogue) |
| core | api, ports, sql | 5 (Auth.make calls sql) |
| server | api, core, ports, sql | 6 (Credentials) |
| web | api, client, core, server | 6 |
| qadi | api, core, organization, ports, server, sql | 6 (SubjectExtractor keeps `make`/`resolve`) |
| organization | api, core, oauth, ports, sql (dev: test) | 2, 3 |
| saml (holds `Sso`) | api, core, organization, ports, server, sql | 2, 3 |
| scim | api, core, organization, ports, sql | 3 |
| admin | api, core, organization, password, ports, server, sql | 3 (AdminTenants calls Directory) |
| test | api, core, ports, server, sql, web | 1, 4, 5 |
| cli | ... sql and test are dev only | 5 (`plugin list` prints tenancy) |
| device-authorization, api-key, jwt, webhooks, scim | api, core, ports, sql (+server for some) | 1 (their `*Records` adopt the order) |

`pnpm circular` (`scripts/circular.mjs`) scans `packages/*/src/**` only, twice (value cycles, then every import including `import type`); `test/`, `features/`, `examples/` are not scanned. Consequence used below: a type-only import that closes a loop still fails.

### Existing seams the new work attaches to (do not duplicate them)

| Seam | Where | Rule |
|---|---|---|
| Record store (memory + SQL behind one `*Shape`) | each plugin `*Records.ts`, bundled as `records: { memory, sql }` | ADR-EA-041 decision 9; `RecordsContract` verdict per operation |
| Keyset | `ports/Keyset.ts` (`Declaration`, `key`, `paginate`, `window`, `chronological`), `sql/KeysetSql.ts` (`make` -> `after`/`orderBy`, refuses mixed direction) | BEH-EA-036; only users, organizations, impersonations declare today |
| Advisory lock | `sql/SqlStore.ts` `atomically(sql, key)` (exclusive `pg_advisory_xact_lock(hashtextextended(key,0))`, no-op on SQLite), key convention `<table>:<scope>:<id>` | ADR-EA-041 decision 9 |
| Exposed domain service | `AuthPlugin.layer(Self, { exposes })`; `Organization` exposes 9 services (`OrganizationSystem.services`) | ADR-EA-040 |
| Deletion registry | `OrganizationDeletion.contribute` (`order`, `inTransaction`, `afterCommit`); `claimsOnOrganizationDelete` at `order: -1` | ADR-EA-040, BEH-EA-317 |
| Host composition | `TestAuth.layer` = `AuthHost.layer` over test ports; `GuardLive` (RedactionGuard plus an `AuthEvents` subscriber) rides the `decorate` slot | ADR-EA-044, BEH-EA-342 |
| Credential module | `server/Credentials.ts` facade over `internal/{Presented,Resolution,Scopes,CredentialResolvers,PrincipalResolver,...}`; adapters: Path A, Path B, web | ADR-EA-042 |
| Core-table catalogue | `sql/CoreTables.ts` (v1.0 phase 5), projected into `TenantScope`, `Auth.ts`, `LaggingReplica` | BEH-EA-231..233 |

### Where the six land

```
                 cli        test (+features)           web / next
                  |         [4 TestEvents recorder]    [6 getSession = one call]
                  |         [1 RecordsContract order]        |
 plugins:   scim --+-- saml(Sso) -- admin -- qadi ------------+----- server (5)
              |         |  [2 Sso routes via claims]          [6 Credentials.resolve-a-request]
              +---------+--> organization
                              [3 Directory.live gate + OrganizationRecords.lockLive]
                              [2 Lifecycle read side over DomainClaims; per-protocol domain tables dropped]
                              [1 declared order per *Records]
 core (4):  [5 Auth.make only calls sql]      [4/6 AuthEvents, Users, SessionCookie unchanged]
 sql  (3):  [5 TenancyCatalogue: validate + coverage]  [1 KeysetSql.orderBy split]  [3 SqlStore.atomically shared mode]
 ports(2):  [1 Keyset.Order / Declaration generalised]
```

---

## 2. Candidate-by-candidate integration

Format: seam, modules (NEW / MODIFIED), package direction, data flow, migrations, ADRs, traps.

### Candidate 1: one declared order per Records listing

**Seam.** `Keyset` in `@awthaq/ports` is the single owner of an order. A listing declares once; the memory comparator (`Keyset.window`/a new `Keyset.sort`), the SQL `ORDER BY` and the seek derive from it, and `RecordsContract` refuses a list operation with no declared order.

**Today (verified).** Three paged listings declare (`UserStore.pageOrder`, `OrganizationRecords.pageOrder`, `ImpersonationRecords.pageOrder`). About two dozen other list operations spell the order twice by hand: `Keyset.chronological({...})` in memory and a literal `ORDER BY` in SQL, in `ApiKeyRecords`, `ApiKeyClientRecords`, `DeviceClientRecords`, `DeviceGrantRecords`, `SigningKeyRecords`, `ScimRecords`, `ConnectionRecords`, `SamlRecords`, `TeamRecords`, `MembershipRecords`, `WebhookRecords`. They agree by convention and by four `RecordOrderPins.test.ts` oracles (organization, saml, scim, webhooks). Spelling drift exists now: `WebhookRecords.listDeliveries` sorts memory by `b.id.localeCompare(a.id)` and SQL by `ORDER BY id DESC` (equal only because ids are canonical lower-case uuidv7); `TeamRecords.getSubtree` orders by `c.depth ASC, t."createdAt" ASC, t.id ASC` (a join column, not a row field).

**Modules.**

| Module | Change |
|---|---|
| `ports/Keyset.ts` | MODIFIED. Split "order" from "paging": an `Order`/declaration with `keys` and no `cursorOf` for unpaged lists; `Declaration` = order + `cursorOf`. Add a memory sort derived from the keys (`window` already sorts internally). `chronological` stays as a key-building convenience or becomes a declaration constructor. |
| `sql/KeysetSql.ts` | MODIFIED. `make` currently throws on mixed direction at construction. `orderBy` has no such limit; only the row-value `after` seek does. Split them so a mixed-direction or join-column unpaged listing gets `orderBy` without a seek. Check that a qualified column (`c.depth`, `t.id`) passes the client's identifier escaping before relying on it (not verified). |
| 16 `*Records.ts` (`admin/Impersonation`, `api-key` x2, `device-authorization` x2, `jwt/SigningKey`, `organization` x7, `saml`, `scim`, `webhooks`) | MODIFIED. Each list operation names its declaration; memory sorts from it, SQL interpolates `seek.orderBy(sql)`. Declarations stay beside their records module (not a shared file) so no new import edge appears. |
| `test/RecordsContract.ts`, `test/internal/contract.ts` | MODIFIED. `Verdict` for an operation whose result is a list or a `Page` carries its declaration (compile-time via a conditional on the return type, mirroring the existing `Operations<Shape>` trick) and the runner generates the order cases: rows with equal leading keys inserted in scrambled order, asserted equal to the declared sort on memory, SQLite and Postgres. Existing page cases (ties by id, exactly-full page, sub-ms, mixed-case ids) are reused. |
| `*/test/RecordOrderPins.test.ts` (4 files) | Superseded by the contract cases; they are "never edited after their add commit" oracles, so delete them in the commit that proves the contract cases pass over the same literals, not before. |
| `docs/plugin-authoring.md`, `examples/plugin-template/` | MODIFIED last (v1.0 REC-04 convention). A third-party plugin's `RecordsContract` suite now needs an order per list operation: breaking, changeset with a `Migration:` line (ADR-EA-034). |

**Package direction.** No new edge. Every plugin that owns a `*Records` already depends on `ports` and `sql`. Declarations live in the records module, so `ports -> sql` is not introduced (sql imports ports only for the `Declaration` type, as today).

**Data flow.** Unchanged on the wire. Cursors stay byte-identical (golden test from v1.0 phase 3 stays green). The change is where the order is written: one declaration instead of an in-memory comparator, a SQL literal and a pin test.

**Migrations.** None (query-level only). No index changes are implied; verify the Postgres plans of the newly declared `(createdAt, id)` orders only if a listing is large (none is paged by an offset beyond `MembershipRecords`, which KEY-F1 still defers).

**ADRs touched.** ADR-EA-041 (decision 5 adapter substrate: the SQL spelling is derived; decision 9: a new mandatory verdict attribute, revision note), BEH-EA-036 (scope now covers records listings, not only core ports), ADR-EA-034 (public `@awthaq/test` and `Keyset` surface change, migration note), ADR-EA-004 (the `ORDER BY` fragments stay database-neutral). Not touched: ADR-001/010/040.

**Traps (HIGH).**
- **Postgres collation on non-id text keys.** v1.0 decided "no `COLLATE "C"`; mixed-case ids asserted for self-consistency, canonical uuidV7 ids for exact code-unit order", verified on Debian `postgres:16` (`en_US.utf8`). Unpaged declarations order by `kid` (jwt), `clientId` (device, api-key), `domain`, names. Memory orders by code unit; Postgres under `en_US.utf8` does not. Either restrict declared text keys to canonical ids and declare the rest "ties only" with a stated tie-break, or revisit the no-`COLLATE` decision explicitly (an ADR-041 revision). Do not widen silently.
- **Mixed direction and join columns** (`TeamRecords` closure queries, `WebhookRecords` retry queue `d."nextAttemptAt", d.id`): cannot use the seek, only `orderBy`.
- **Deleting a pin before the contract case replaces it** loses the oracle. The enforcement rule must land in the same phase as every module's adoption, or carry an explicit temporary exemption list that fails when it is non-empty at phase close.
- `MembershipRecords` offset paging and `ScimRecords.list` (`LIMIT/OFFSET`) are still offset listings; their order is declared, their paging is not changed (KEY-F1 stays deferred).

### Candidate 2: `DomainClaims` as the only email-domain index

**Seam.** `organization_domain_owner` + `organization_domain_claim` (both owned by `organization`, both `Keyed("organizationId")`) become the only domain state. `OrganizationConnectionLifecycle` (the one exposed holder of `DomainClaims`) gains a read side; `Sso` and the sign-in callbacks read domains through it. `organization_oauth_connection_domain` and `saml_connection_domain` are dropped.

**Today (verified).** Domains are stored three times: the per-protocol tables (`domain UNIQUE`, so `findOneOption` is unambiguous per protocol), the claim table, and each connection record's `emailDomains` field read back from the per-protocol table (`domainsOf`). `Sso.discoverAll` calls `SamlConnectionStore.discover` and `OrganizationConnectionStore.discover`, which hit the per-protocol `findByDomain`. `Saml.emailTrustOf` reads `connection.emailDomains` for the trusted-domain set (BEH-EA-245). The claim table's primary key is `(domain, connectionId)`, so it already permits one organization to route a domain through several connections of one protocol; the per-protocol `UNIQUE(domain)` forbids that.

**Modules.**

| Module | Change |
|---|---|
| `organization/DomainClaims.ts` | MODIFIED. Add reads: claims of a domain (organization, then `{protocol, connectionId}` list) and claims of a connection id. Add the per-protocol uniqueness the dropped tables enforced (see traps). Memory twin and SQL adapter both; new `DomainClaims` operations need `RecordsContract` verdicts (read) and, per candidate 1, a declared order for the by-domain listing. |
| `organization/OrganizationConnectionLifecycle.ts` | MODIFIED. Read side exposed (recommended: `routes(domain)` and `domainsOf(connectionId)` here, because `RecordsBoundary` already says the claim store is reached only through the lifecycle and one module then owns all domain knowledge). Drop the caller-supplied `previous` argument: with claims as the only store the lifecycle reads the previous claims itself under the organization lock, which also removes the stale-`previous` caveat in its header comment. |
| `organization/ConnectionRecords.ts`, `OrganizationConnections.ts` | MODIFIED. Records carry no domains: remove `emailDomains` from the record, `firstTakenDomain`, `replaceDomains`, `domainsOf`, `findByDomainQuery`, `findByEmailDomain`, the domain deletes on remove and on organization deletion. The store view (`ConnectionView.emailDomains`) is composed from the lifecycle read. `discover` keeps only its `organizationId` leg. |
| `saml/SamlRecords.ts`, `SamlConnections.ts`, `Saml.ts` | MODIFIED. Same removal (`saml_connection_domain`, `findByDomain`, `connectionByDomain`, `sortedDomains`). `emailTrustOf` gets the connection's domains from the lifecycle at the callback (one indexed read on `organization_domain_claim_connection_id`, a new hot-path query). Remove `saml_connection_domain` from `tables`. A cross-plugin read of `organization_domain_claim` from `SamlRecords` is not an option: it would break ADR-040's "one writer, no reaching into another plugin's tables" and the records boundary. |
| `saml/Sso.ts` | MODIFIED. `discoverAll` for an email: one `lifecycle.routes(domain)`; map claim protocol `saml` to the SAML login URL and `oauth` to `/oauth/<providerId>/authorize` (`OrganizationConnections.providerIdOf`, pure). Note the vocabulary gap: claims store `"oauth"`, `SsoProtocol` says `"oidc"`. The `organizationId` hint leg still uses each protocol's `listByOrganization`. Add `Organization`-exposed lifecycle to `Sso`'s requirements (it already `dependsOn` Saml, which depends on Organization; `ExposerNotDependedOn` requires `Organization` in `dependsOn` too, ADR-040 decision 3). |
| `organization/OrganizationMigrations.ts`, `saml/Saml.ts` (migrations) | MODIFIED/NEW. See Migrations. |
| `organization/Organization.ts`, `saml/Saml.ts` `tables` | MODIFIED. Remove the two table declarations (tenancy `Keyed`/`Derived`). |
| `*/test` | ~40 tests that arrange domains through records, `SamlDomainClaims.test.ts`, `DomainClaims.test.ts`, the two PG lifecycle tests, `RecordOrderPins` domain cases, TenantConformance cases for the two dropped tables. |

**Package direction.** `saml -> organization` (exists). Nothing imports `@awthaq/organization/records` from `src`. `organization` still imports no SAML type: the lifecycle read returns `{ protocol: string, connectionId, organizationId }`.

**Data flow after.**

```
POST /auth/sso/start { email }
  -> Sso.discoverAll
       -> lifecycle.routes(domain)            [organization_domain_claim, one read, cross-org witness]
            -> [{ org, protocol:"saml"|"oauth", connectionId }]   ordered by a declared order
       -> map to SsoRoute (saml login URL | oauth authorize URL), preferred protocol first
connection create/update/remove
  -> lifecycle.{create,update,remove}: gate -> claim (owner PK decides cross-org race) -> connection row write
     (no per-protocol domain rows, no `previous` from the caller)
```

**Migrations (3, forward-only).**
1. `organization`: add `UNIQUE (domain, protocol)` on `organization_domain_claim` (safe: the per-protocol `UNIQUE(domain)` already held and the table was backfilled from it). Assert parity first.
2. `organization`: assert every `organization_oauth_connection_domain` row has a matching claim row, then drop it. Refuse with an actionable message otherwise (the pattern of `claim_saml_connection_domains`, `Saml.ts:340-361`, which already refuses with a clash list).
3. `saml`: same parity assertion, then drop `saml_connection_domain`. It reads `organization_domain_claim`, so it already runs after organization's migrations by link order (`dependsOn`).
Pre-1.0 and unpublished: one release is fine. If any deployment exists, split expand/contract (release N stops reading the old tables, release N+1 drops them) because a rolling deploy otherwise has old pods reading dropped tables. Do not edit the shipped migrations.

**ADRs touched.** ADR-EA-040 (rev note: lifecycle gains the read side; `DomainClaims` stays off the root export; `RecordsBoundary` unchanged), ADR-EA-023 (decision 4 text says `Sso` routes through the two connection stores: revise), ADR-EA-041 decision 9 (claim lock key convention retained, new read verdicts), ADR-EA-018 decision 10 (two table declarations removed), ADR-EA-004 (forward-only migration, `SqlDdl` tokens). BEH-EA-317, 318, 245, 235, 237. Not touched: ADR-001, ADR-010.

**Traps (HIGH).**
- **Behaviour change hidden in the drop.** Same-organization, same-protocol, same-domain on two connections is impossible today and becomes legal if only the claim PK remains. Decide it: recommended keep the rule (`UNIQUE(domain, protocol)`, surfaced as the protocol's existing `taken` error through `DomainClaimTaken`), so `Sso`'s "one connection per protocol" assumption and `discover` determinism survive.
- **The memory twin loses its domain index.** `ConnectionRecords.layerMemory`/`SamlRecords.layerMemory` kept `emailDomains` on the row; after the change the memory `DomainClaims` is the only state, so the lifecycle's compensation path (memory has no transaction) is the single thing keeping claim and row consistent. Keep the existing "memory twin compensates" tests and extend them to the new read.
- **`Sso` is unauthenticated and rate limited** (`RateLimits.rule` on `start`); the routing read must stay a single indexed query and keep the uniform `SsoNotFound` answer (no oracle for "domain claimed by a suspended organization"). Decide whether `routes` hides suspended organizations (today `findActive` is applied only on create/update/refresh, not on discovery).
- **Hot path**: `emailTrustOf` now costs one extra query per SAML callback.

### Candidate 3: live-organization write gate

**Seam.** One primitive: "run this write under a lock that organization deletion also takes, and re-check the organization is live inside the lock". The primitive is an `OrganizationRecords` adapter operation (`lockLive`, SQL: advisory lock then read; memory: read) so only the records module holds a `SqlClient`; an exposed service method wraps it in a transaction through the `SqlTransaction` port (`pnpm check:transactions` forbids a bare `sql.withTransaction`).

**Today (verified).** `OrganizationDirectory.requireActive`/`findActive` is a check-then-act read before the write, in `OrganizationMembers` (add, setRoles, remove, list...), `OrganizationTeams`, `OrganizationInvitations`, `OrganizationRoles`, `OrganizationAuthority`, `internal/access.ts` (the authorization proof, step 1), SCIM token auth and `Saml.ts:832`. Only the connection lifecycle re-checks under a lock: `create` calls `requireActive` again after `claim` holds `organization_domain_claim:org:<id>`, and the deletion takes that lock only because `claimsOnOrganizationDelete` (`order: -1`) calls `releaseAllForOrganization`. No table has a foreign key (`grep REFERENCES` over `packages/*/src` returns nothing), so the database cannot reject an orphan child either. `OrganizationDirectory.delete` removes members, invitations, teams, roles, active context, then contributions, then the org row; a child insert that passed `requireActive` before the delete committed lands after it.

**Modules.**

| Module | Change |
|---|---|
| `sql/SqlStore.ts` | MODIFIED. `atomically(sql, key)` is exclusive-only. Add a shared mode (`pg_advisory_xact_lock_shared`): writers take shared, deletion takes exclusive. Without it every child write of one organization serialises with every other, including bursty SCIM provisioning. Decision, recommended: shared writers, exclusive deleter; suspension takes no lock (a write that began before a suspension may legitimately finish; one that begins after sees it in the re-check). |
| `organization/OrganizationRecords.ts` | MODIFIED. New operation `lockLive(organizationId)` -> `Option<OrganizationRecord>` (live = exists and not suspended) and `lockForDelete`. Key `organization_org:live:<id>` (the `<table>:<scope>:<id>` convention). RecordsContract verdict `atomic` with a `race` case; memory adapter pins the sequential answer (it has no lock; production runs on SQL, as the lifecycle header already says). |
| `organization/OrganizationDirectory.ts` | MODIFIED. New member on the exposed service, e.g. `live(organizationId, refuse)(write)`: `SqlTransaction.withTransaction( lockLive; if None fail(refuse()); write )`. `delete` takes `lockForDelete` first inside its transaction, before `members.removeAllForOrganization`. Putting it on the already-exposed `OrganizationDirectory` adds no exposed tag, no `OrganizationSystem.services` change and no new import edge (alternative: a separate exposed `OrganizationLiveGate`, rejected as more surface for one method). |
| `OrganizationMembers/Teams/Invitations/Roles` | MODIFIED. Replace the pre-check `requireActive` as the *authority* with the gate around the actual write (the pre-check stays only to order errors, exactly as decision 6 of ADR-040 and the existing comments say for other invariants). |
| `OrganizationConnectionLifecycle.ts` | MODIFIED. `requireActive` (twice in `create`) becomes the gate; claim lock stays inside it. |
| `scim/Scim.ts`, `ScimRecords.ts` | MODIFIED. SCIM calls the gate for `scim_resource` link/unlink that are not inside an organization system call's `attach`. SCIM's membership/team writes are gated once `OrganizationMembers`/`OrganizationTeams` are. |
| `saml/Saml.ts`, `SamlSpKeys.ts` | Out of the stated scope; note `saml_sp_key` and `saml_session` writes are ungated children of a connection (an orphan after deletion is possible by the same logic). Record as a finding, do not widen silently. |
| `organization/ActiveContextRecords` | Not listed; same shape of exposure (a session's active pointer to a deleted organization); deletion already clears it, the post-delete write is the gap. Record as a finding. |

**Package direction.** No new edge. `scim`, `saml`, `admin` already require exposed organization services; `OrganizationDirectory` is imported by Members/Teams/Invitations/Roles/Lifecycle already (Directory sits below them, so no cycle). `sql` gains a mode, not a dependency.

**Data flow.**

```
child write (member add, team create, invitation, role, SCIM link, connection create)
  -> hooks / vetoes / limits (unchanged, outside the lock)
  -> Directory.live(org, refuse)(write)
        BEGIN (SqlTransaction)
          lockLive(org)  = pg_advisory_xact_lock_shared('organization_org:live:<id>') ; SELECT org
          None -> fail(refuse)              [OrganizationNotFound | protocol.refuse | InvalidScimConnection]
          write                              [child's own lock, e.g. organization_membership:org:<id>, may follow]
        COMMIT -> events released on commit (ADR-037)
Directory.delete: BEGIN; lockForDelete(org) (exclusive, waits for writers); cascade; org row; COMMIT
```

**Lock order (must be written down and tested).** live gate first, then `organization_domain_claim:org:<id>`, then any per-store key such as `organization_membership:org:<id>`. Deletion takes the live lock first, so its later acquisition of the claim and membership keys cannot cycle with a writer that already holds live. Do not take shared then exclusive of the same key in one transaction (lock upgrade deadlocks between two holders): the lifecycle's claim lock is a different key for exactly this reason. Keep `organization_domain_claim:org:<id>` byte-identical: `DomainClaims.test.ts:58`, `OrganizationConnectionLifecycle.sql.test.ts:349` and `ScimConnectionGate.sql.test.ts:146` pin it with `waitForAdvisoryWaiter`.

**Migrations.** None. Advisory locks are not schema. Existing orphans (children of already-deleted organizations) are not repaired by this change; a one-off audit query is a separate decision.

**ADRs touched.** ADR-EA-041 decision 9 (a second lock key class and a shared mode: revision note; the "serialisation per scope" cost paragraph gains the live scope), ADR-EA-040 (decision 6 step 1 "the organization is active" is the authorization-time proof and stays a non-locking read; the gate is the write-time authority: say so in a revision note), ADR-EA-037 (gate runs inside the unit; events release on commit, so a refused write publishes nothing), ADR-EA-018 and BEH-EA-237 (suspension semantics), ADR-EA-028 (a lock wait that times out is `StoreUnavailable`, not a refusal), ADR-EA-024 (the re-check reads the primary, never a replica). BEH-EA-285, 317, 318.

**Traps (HIGH).**
- **Red test first, deterministic.** The race is "child insert passes the pre-check, delete commits, insert lands". On Postgres a plain `Effect.all` race is luck; use `@awthaq/test`'s `Rendezvous` or `waitForAdvisoryWaiter` (already used by the two PG lifecycle tests) to hold the write after its pre-check until the delete has committed. SQLite has one writer and the memory twin has no lock: both only pin the sequential answer, as `RecordsContract` already states.
- **Hook and veto work must stay outside the lock** (ADR-EA lifecycle rule: no external IO under the lock; sealing happens in `prepare`). Take the gate at the write, not at the entry point.
- **Throughput**: exclusive-only would serialise an organization's SCIM sync with its admin writes; the shared mode is the mitigation. Postgres queues new shared requests behind a waiting exclusive request, so a delete briefly blocks new writers (acceptable, human-rate).
- Suspended and missing are one refusal (MTI-009); keep that equivalence in the gate's result so no existence oracle appears.

### Candidate 4: event recorder in `@awthaq/test`

**Seam.** `@awthaq/test` gains `TestEvents` beside `TestMailbox`: the same `waitFor` / `refute` / read-all interface, over a subscription to `AuthEvents`. ADR-EA-054 decision 2 is extended from "what was mailed" to "what was published".

**Today (verified).** `features/step-definitions/shared/EventCapture.ts` (`captureEvents(into: Ref, keep?)`) is adopted by 4 Worlds (Admin, Password, Domain, Organization); its header records a real bug ("a publish that beats the subscription is gone"; fixed with `stream` + `startImmediately`) and that rebuilding it on `subscribe` + plain fork broke five AdminWorld scenarios whose steps read the Ref without polling. About 18 plugin and feature test files subscribe by hand (admin 5, password 4, two-factor, passkey, saml, webhooks, features `EventsSteps`, `ReactSteps`, `WebhooksSteps`), and `packages/core/test` has about 10 more. `TestAuth.layer` already runs `RedactionGuard.layerEvents` in its `decorate` slot, which subscribes to `AuthEvents` with the race-free `events.subscribe`.

**Modules.**

| Module | Change |
|---|---|
| `test/src/TestEvents.ts` | NEW. A `Recorder` service plus `layer: Layer<Recorder, never, AuthEvents>`: `subscribe` (registered at build, race-free), record into a `SubscriptionRef`, expose `events`, `waitFor(match, { nth, timeout })`, `refute`, with real-clock deadlines (suites run under `TestClock`; same rule as `TestMailbox`). Match by event definition (ADR-EA-049: `AuthEvents.is`/definition tag) or predicate. |
| `test/src/internal/composition.ts` | MODIFIED. Provide the recorder in the same `decorate` slot as `GuardLive` so every `TestAuth.layer` composition has it for free, like `Mailbox` (BEH-EA-354). `Provided`/`Guarded` types gain the service. No second composer (ADR-EA-044). |
| `test/src/index.ts` | MODIFIED. `export * as TestEvents`. |
| `features/step-definitions/shared/EventCapture.ts` + 4 Worlds | MODIFIED then deleted. Keep an eager-read adapter if steps read without polling, until each step is converted to `waitFor`; `world-table.steps.test.ts` guard (`scaffolded` Worlds must call `captureEvents(`) must be updated in the same commit. |
| plugin tests (admin, password, two-factor, passkey, saml, webhooks) | MODIFIED. Replace hand subscriptions. |
| `core/test`, `server/test` | NOT migratable without a dev-dependency edge `core -> test` (a cycle with `test -> core`; `tsc -b` project references and `workspace:check` are the likely failure points, `pnpm circular` is not because it scans `src` only). Recommended: leave them, or add a 20-line local helper in `core/test/support/` next to `eventSamples.ts`. Say so in ADR-054's revision note. |

**Package direction.** `test -> core` (exists). Plugin test packages already list `@awthaq/test` as a devDependency (admin, password, two-factor, passkey, saml, scim, webhooks, organization...). No new edge.

**Data flow.** `AuthEvents.publish/emit` (audit row inline, lane per ADR-037, then bus) -> `events.subscribe` stream -> recorder `SubscriptionRef` -> test `waitFor`. Only committed events reach the bus (events are released on commit), so "no event for a refused or rolled-back write" is assertable for candidates 2 and 3 (`refute`, a real-time window, not a proof: ADR-054's own caveat).

**Migrations.** None.

**ADRs touched.** ADR-EA-054 (revision: decision 2 gains events; negative consequence restated for `core`/`server`), ADR-EA-049 (the recorder reads by definition), ADR-EA-029 (payloads carry declared `pii` fields: failure text must name the tag, position and count, never the payload, as `TestMailbox`'s EOTS-010 rule does), ADR-EA-044 (rides the existing slot, no second host composer), ADR-EA-037. Not touched: ADR-010 (the recorder is not a port; key `awthaq/test/...`).

**Traps.** Reading right after a request without waiting is the known failure (five AdminWorld scenarios): the recorder must offer a `waitFor` and a flush-style read, and conversion of those steps is per-step work. A bounded bus drops under overload (`droppedCount`): a recorder that silently misses an event would be a flaky test; surface `droppedCount` in its failure text.

### Candidate 5: tenancy catalogue in `@awthaq/sql`

**Seam.** One module in `@awthaq/sql` takes the composed plugin declarations and returns both the validation result (today `Auth.ts checkTenancy`) and the RLS coverage plan (today `TenantScope.coverage`), over the `CoreTables` catalogue v1.0 built. `Auth.make` only calls it and maps violations to `TenancyDeclarationInvalid`.

**Today (verified).** `declaredTenancy` and `checkTenancy` (Auth.ts:781-908: `Identifier`, `UnknownParent`, `GlobalParent`, `Cycle`) walk `plugin.tenancy`; `TenantScope.coverage` (TenantScope.ts:99-152) re-walks the same list with its own Derived-through-covered-parent loop; `TenantConformance.ts:95` and `internal/contractRunner.ts:243` each rebuild "plugin.tenancy -> declared tables" a third and fourth time; `cli/Plugin.ts` formats it a fifth. `core/test/AuthTenancy.test.ts` and `sql/test/TenantScoped.test.ts` ("TenantScope.coverage") test the halves separately.

**Modules.**

| Module | Change |
|---|---|
| `sql/src/TenancyCatalogue.ts` | NEW. Input: `ReadonlyArray<{ id, dependsOn: ReadonlyArray<{ id }>, tenancy?: Record<string, TableDeclaration> }>` (structural; `AuthPlugin.Any` satisfies it, as `TenantConformance` already relies on). Output: `declared` (what `auth.tenancy` is), `violations` (plain data: plugin, table, cause, detail), `coverage(options)`. Uses `CoreTables.isStamped`. |
| `sql/src/TenantScope.ts` | MODIFIED. `coverage` delegates; `DeclaredTable` moves to the catalogue and is re-exported from `TenantScope`, so the catalogue never imports `TenantScope` (`pnpm circular` counts the type import). `enableRls` unchanged. |
| `core/src/Auth.ts` | MODIFIED. Delete `declaredTenancy`/`checkTenancy`/`IDENTIFIER`; call the catalogue; throw `TenancyDeclarationInvalid` (class and `cause` union stay in core, exported error surface unchanged). `Built.tenancy` keeps its array type; changing it is a breaking `enableRls({ plugins: auth.tenancy })` change, so do not. |
| `test/src/TenantConformance.ts`, `internal/contractRunner.ts`, `cli/src/Plugin.ts` | MODIFIED. Consume the catalogue's `declared`. |
| tests | `AuthTenancy.test.ts` moves (or is re-pointed) to the catalogue; add a snapshot over the real plugin set so declaration drift is visible. |

**Package direction.** `core -> sql` exists; `sql` imports only `ports`/`api`. `cli` imports sql types only (dev). No edge added.

**Data flow.** `Auth.make([...plugins])` -> `TenancyCatalogue.make(plugins)` (throws/returns violations at link time) -> `Auth.Built.tenancy` (declared array) -> operator passes it to `TenantScope.enableRls({ plugins })` -> `coverage()` (same catalogue code) -> DDL. One walk, one place.

**Migrations.** None.

**ADRs touched.** ADR-EA-018 decision 10 (plugin declarations; where validation lives), BEH-EA-328 (the link-time check), ADR-EA-004 (catalogue keeps "no column types or DDL"; unchanged), ADR-EA-024 (`replicated` meaning unchanged), ADR-EA-005 (static composition: the check stays at link time). Not touched: ADR-001/010/040.

**Traps.** The two existing walks differ subtly and a merge must keep each behaviour: `UnknownParent` is visibility-scoped (own plugin, `dependsOn`, or a stamped core table) while the `Cycle` walk and the coverage loop look parents up by bare table name across all plugins. Table names are not namespaced by rule, so a cross-plugin name collision is currently undefined behaviour; do not add a new refusal inside a "pure refactor" (decide it separately). Candidate 2 removes two Derived/Keyed tables, so land 5 first and 2 then simply shrinks declarations.

### Candidate 6: Credentials resolves a whole request in one call

**Seam.** `server/Credentials` gets one entry point for a framework call: given a request `Source`, a tier and an option for user facts, it returns principal, session, optional user, and the rotation to deliver (already rendered), over `presented` + `collecting` + `resolve` + `SessionCookie.render`. `@awthaq/web`'s `resolveCookies` shrinks to parsing the cookie header and mapping the result to its `Session`.

**Today (verified).** `web/src/Session.ts resolveCookies` re-implements assembly that belongs to Credentials: it decorates `Credentials.PrincipalResolver` with a `Ref`-capturing wrapper (RSC-007) to get the user beside the principal, provides that wrapper to `Credentials.make`, builds `presented`, runs `collecting`, selects "its own" rotation by session id, and renders the cookie. `PrincipalResolverWithUserFactsLive` independently calls `users.findById` for `emailVerified`, so with the opt-in resolver one request costs two user reads. **Finding (code reading, not reproduced):** the wrapper's user read is `users.findById(...).pipe(Effect.option)`; `findById` fails with `UserNotFound | StoreUnavailable`, so `Effect.option` turns a user-table outage into `None`, and `resolveCookies` then returns `undefined` (signed out). The function's own header and ADR-EA-042 say a `StoreUnavailable` "propagates as a rejection". Write a red test for this first.

**Modules.**

| Module | Change |
|---|---|
| `server/src/internal/Request.ts` (name working) | NEW. The one-call entry. Internal modules must not import the `Credentials.ts` facade (v1.0 rule; `pnpm circular` counts type imports). |
| `server/src/internal/Resolution.ts` | MODIFIED. The user-facts read becomes engine-owned and per-scope memoised with the same `once(...)` pattern as `sessionMemo`/`claimMemo`, so one request reads the user once for both `emailVerified` and the returned user. `StoreUnavailable` joins the outage record (MA-004). |
| `server/src/internal/PrincipalResolver.ts` | MODIFIED, decision. Recommended: `resolve(session, facts?)` where `facts.user` is the memoised lazy read; `PrincipalResolverWithUserFactsLive` uses it instead of its own `findById`. A one-argument custom resolver still type-checks (additive for implementers); the two `features` steps that call `resolver.resolve(view)` pass no facts. Alternative: leave the service alone and accept two reads (rejected: it keeps the duplicate and the swallow hazard). |
| `server/src/Credentials.ts` | MODIFIED. Re-export the entry; ADR-042 decision 2's `collecting` becomes an internal detail of it (keep it exported until a consumer audit shows none). |
| `web/src/Session.ts` | MODIFIED. `resolveCookies` becomes: header parse + one call + map. `SessionServices` loses `Users.Users`/`PrincipalResolver` from its own signature if the entry carries them; `@awthaq/next`'s `SessionRuntime` type follows (public type change, changeset). |
| `qadi/SubjectExtractor.ts`, `server/Authentication.ts` | UNCHANGED. They use `make`/`step`/`resolve` over `httpScope`; no user facts. Do not route them through the new entry. |
| `features/` Authentication/SessionAssurance/QadiBridge steps | MODIFIED where they call `PrincipalResolver.resolve` or `Credentials.make` directly. |

**Package direction.** No edge added: `web -> server`, `next -> server, web`, `test -> server, web`, `qadi -> server` all exist. Cookie *header parsing* stays in `web` (`CookieHeader.ts`), the edge-safe client stratum; the server module takes a `Source` (`cookie(name)`, `header(name)`) as `presented` already does.

**Data flow.**

```
RSC / action / route: getSession(headers, runtime)
  -> resolveSessionCookies(cookieHeader)            [React.cache dedup unit, unchanged]
     -> Credentials.<one call>({ cookie: n => parse(header, n), header: () => undefined }, userTier, { userFacts: true })
          presented -> impersonation cookie, session cookie (names from SessionCookieConfig, IC-007)
          resolve (fall through on Unauthenticated; outage stops the chain)
          per-scope memo: verify once, user read once
          rotation: only the resolved session's own rotation, rendered under SessionCookieConfig
     <- { principal, session, user: Option, rotated?: { token, cookie } }
  -> Session { principal, user, session, rotated }   [None user = "session's user is gone" = undefined, as BEH-EA-185]
```

**Migrations.** None.

**ADRs touched.** ADR-EA-042 (decisions 1, 2 and 7 restated; alternative (e) "a per-request whole-resolution memo: not needed" stays true, the per-credential memos suffice; revision note), ADR-EA-047 (the collecting scope claims nothing; unchanged), ADR-EA-028 (the user read's outage joins the MA-004 record), ADR-EA-044 (`AuthHost`/`AuthHttp`/`TestAuth` document `principalResolver`: wording follows the resolver change), ADR-EA-015 (both bridges resolve the same identity: Path B must stay on `resolve`), ADR-EA-045 (session verify and rotation contract). BEH-EA-065..072, 185. Not touched: ADR-001/010/040.

**Traps.** (a) The swallow above: preserve "user gone" (`UserNotFound` -> undefined) but propagate `StoreUnavailable`, and pin both. (b) `rotated` must remain the *resolved* session's rotation only (a planted ordinary session in the impersonation cookie is collected but must be dropped; the current code filters by session id). (c) Anything that renders a cookie needs the runtime `Clock` and `SessionCookieConfig`: keep rendering inside the host's runtime (decision 7). (d) `PrincipalResolver` is an application override point: signature changes are public, changeset with `Migration:`.

---

## 3. Patterns to follow

### Pattern 1: put the primitive in the adapter, the policy in the exposed service

`lockLive` (adapter, holds `SqlClient`) vs `Directory.live` (service, holds `SqlTransaction`): the same split `DomainClaims` / `OrganizationConnectionLifecycle` already use, and the only shape `check:transactions` and `RecordsBoundary` allow. Reuse it for candidates 2 and 3.

### Pattern 2: declare once, derive the rest, prove with the contract

Candidates 1 and 5 both collapse "two or three hand spellings plus a pin test" into "one declaration, derived views, one contract". Land the derivation and its enforcement in the same phase; do not leave an allowlist open at phase close.

### Pattern 3: red race test first, driven by a rendezvous

Candidates 3 and 2 change concurrency. The Postgres interleaving is forced with `Rendezvous` / `waitForAdvisoryWaiter` and asserts counts (orphan rows = 0), as `OrganizationConnectionLifecycle.sql.test.ts` does; the memory twin gets the sequential assertion only.

### Pattern 4: structural input across a stratum boundary

Candidate 5 (and `TenantConformance` already) takes `{ id, dependsOn, tenancy }`, not `AuthPlugin.Any`, so the lower stratum never names a higher one's type.

---

## 4. Build order

Constraint set: file overlap (organization cluster shares `OrganizationConnectionLifecycle.ts`, `DomainClaims.ts`, `ConnectionRecords.ts`, `SamlRecords.ts`), test-infrastructure dependence, risk, and the repo gates (`pnpm test`, `test:bdd`, `circular`, `spec:verify:strict`, `test:pg`, `tsc -b` before cross-package vitest).

| Step | Candidate | Why here |
|---|---|---|
| 1 | **4 Event recorder** | Additive, test-package only, no production behaviour. Tests for 2 ("no event for a refused claim", BEH-EA-317) and 3 ("a refused gate emits nothing") are written against it; the 4-World migration and the 18 hand subscriptions can trail without blocking. |
| 2 (parallel with 3) | **5 Tenancy catalogue** | Independent files (`sql/TenantScope`, `core/Auth.ts`, `test/TenantConformance`, `cli/Plugin`). Lands before 2 so the removal of two declared tables is validated by the one path and `AuthTenancy.test.ts` is moved once. |
| 2 (parallel) | **6 Credentials one-call** | File-disjoint from everything else (server, web, next, features steps). Start with the red `StoreUnavailable` test. Order against 4/5 is free. |
| 3 | **3 Live gate** | Fixes a correctness hole and fixes the lock hierarchy that 2 then builds on. Needs the red PG race test first and the `SqlStore` shared mode. Touches Directory, Members, Teams, Invitations, Roles, Lifecycle, SCIM, not the per-protocol domain code, so it does not conflict with 2's files except `OrganizationConnectionLifecycle.ts`. |
| 4 | **2 DomainClaims only index** | Largest blast radius (3 migrations, record shape change in two plugins, Sso, ~40 tests). Goes after 3 so it builds on a settled lifecycle (gate, lock order) and after 4/5 so its tests use the recorder and its table removals go through the catalogue. It also simplifies the lifecycle (no `previous`). |
| 5 | **1 One declared order** | Broadest (16 records modules, the contract, `KeysetSql`, `RecordsContract` public surface, plugin-authoring docs) and riskiest on Postgres collation. Last, on a settled shape: 2 has already deleted the domain-list orders and `findByDomain`, 3 has added `lockLive`, and 2's new by-domain claims read is declared once, compliant from the start. |

**On the suggested "1 before 2".** The stated rationale (domain ordering pins go away) argues the other way: if 1 lands first it forces declared orders, contract cases and pin migrations for `sortedDomains`, `ORDER BY domain` and `findByDomain`, which 2 deletes in the next phase. The one argument for 1 first is that 2's new claims read is then born compliant; that costs one declaration retrofitted in step 5. If the user still prefers 1 first, split it: 1a (the `Keyset` order/declaration split, `KeysetSql.orderBy` without seek, the contract rule behind an explicit exemption list for `ConnectionRecords` and `SamlRecords`) before 2, 1b (adoption in the other 14 modules, remove the exemptions) after 2. That doubles the contract surface change, so it is not recommended.

**Parallelism.** Steps 2 are three disjoint tracks if run by one executor sequentially (the v1.0 decision `workflow.use_worktrees=false` applies: one checkout, one `node_modules`). Steps 3, 4, 5 are strictly sequential (shared files).

**Research flags for phases.**
- Phase for 3: needs deeper research. Shared-vs-exclusive advisory lock choice, lock-order proof, deterministic race harness on Postgres, the suspension semantic, the memory twin's honesty.
- Phase for 2: needs deeper research. Parity-assertion migration on both dialects, the `UNIQUE(domain, protocol)` decision, suspended-organization visibility in discovery, view composition for `emailDomains`, expand/contract if any deployment exists.
- Phase for 1: needs deeper research on Postgres collation for non-id text keys and on the type-level way `Verdict` demands an order (conditional on the operation's return type). Rest is mechanical.
- Phase for 6: needs a short design pass on `PrincipalResolver.resolve(session, facts?)` before coding; the rest is standard.
- Phases for 4 and 5: standard patterns, unlikely to need research (read the `TestMailbox` and `CoreTables` precedents).

---

## 5. Anti-patterns and `pnpm circular` rules

### Anti-Pattern 1: a cross-plugin table read to avoid an exposed method
**What people do:** let `SamlRecords` read `organization_domain_claim` (a join) to rebuild `emailDomains`.
**Why wrong:** breaks ADR-040's one-writer rule and `RecordsBoundary`; `saml` then depends on organization's schema, not its interface.
**Do instead:** the lifecycle read side; the store view composes domains.

### Anti-Pattern 2: an exclusive lock for every child write
**What people do:** reuse `SqlStore.atomically` as is for the gate.
**Why wrong:** serialises an organization's SCIM sync with every admin write.
**Do instead:** shared for writers, exclusive for deletion.

### Anti-Pattern 3: re-spelling an order next to its declaration
**What people do:** keep a literal `ORDER BY` "because the join needs it".
**Why wrong:** the exact drift candidate 1 removes (`localeCompare` vs `ORDER BY id DESC`).
**Do instead:** `orderBy` from the declaration; if it cannot express the order, extend the declaration, not the query.

### Anti-Pattern 4: `Effect.option` on a store read
**What people do:** `users.findById(...).pipe(Effect.option)` to mean "missing".
**Why wrong:** converts an outage to "user gone" (candidate 6 finding).
**Do instead:** `catchTag("UserNotFound")` only.

### Anti-Pattern 5: new edge by convenience
**What people do:** `core/test -> @awthaq/test` to share the recorder.
**Why wrong:** a dev cycle with `test -> core` that `tsc -b` and `workspace:check` may refuse, and ADR-054 already scoped this out.
**Do instead:** a local helper in `core/test/support/`.

**File-level rules that keep `pnpm circular` clean (it counts `import type`):**
1. `TenancyCatalogue.ts` must not import `TenantScope.ts`; `DeclaredTable` is defined in the catalogue and re-exported from `TenantScope`.
2. New `server/src/internal/*` modules must not import `server/src/Credentials.ts`.
3. The gate lives on `OrganizationDirectory`, which Members/Teams/Invitations/Roles/Lifecycle already import; do not make `OrganizationDirectory` import any of them, and do not place the gate in `OrganizationConnectionLifecycle` (Members would then import Lifecycle).
4. Keyset declarations stay in their own records module; `ports` never imports `sql`.

---

## 6. Integration points

### Internal boundaries

| Boundary | Communication | Notes |
|---|---|---|
| `scim` / `saml` / `admin` -> `organization` | exposed services through `dependsOn: [Organization]` (`ExposerNotDependedOn` checks it) | gate on `OrganizationDirectory`, domain read on `OrganizationConnectionLifecycle`; no records import |
| `organization` records <-> `sql` | `SqlStore.atomically` (+ shared mode), `TenantScoped`, `KeysetSql` | the only place `SqlClient` appears |
| `core` -> `sql` | `TenancyCatalogue.make(plugins)` | structural input; error class stays in core |
| `server` Credentials <-> `web` | one call, `Source` in, `{ principal, session, user, rotated }` out | cookie-header parsing stays in web |
| `test` <-> `core` | `TestEvents` over `AuthEvents.subscribe` | rides `decorate` slot with `GuardLive` |
| `Sso` -> `organization` | `lifecycle.routes(domain)` | uniform `SsoNotFound`, rate limit unchanged |

### Spec and gate obligations per candidate (all: one changeset each, `Migration:` line for breaking exports, Revision and Change History bumped together)

| Candidate | Spec edits | Gates beyond the standard set |
|---|---|---|
| 1 | ADR-041 rev, BEH-EA-036, `docs/plugin-authoring.md`, `examples/plugin-template/` | `test:pg` (collation) |
| 2 | ADR-040 rev, ADR-023 decision 4, BEH-EA-317/318/245/235, `spec/traceability.md` | `test:pg`, a migration test per dialect |
| 3 | ADR-041 rev (lock class, shared mode), ADR-040 rev note, BEH-EA-317/237 | `test:pg` (red race test first), `check:transactions` |
| 4 | ADR-054 rev, `spec/behaviors/25-testing-harness.md` | `world-table.steps.test.ts` guard updated |
| 5 | BEH-EA-328, ADR-018 note | `CoreTablePins` and drift guard still green |
| 6 | ADR-042 rev, BEH-EA-185 | red `StoreUnavailable` test first |

## 7. Scaling considerations

| Concern | Today | After |
|---|---|---|
| Per-organization write serialisation | Only per-store keys (membership, claims, teams) | Plus one shared live lock per child write: negligible contention; the exclusive deletion lock waits for in-flight writers and blocks new ones for its duration |
| Sso discovery | Two indexed lookups (one per protocol table) | One indexed lookup on `organization_domain_claim(domain)` (primary key / `domain` index): cheaper |
| SAML callback | Domains read with the connection | One extra indexed read by `connectionId` |
| `getSession` | 2 user reads with the opt-in resolver, plus verify | 1 user read, plus verify |
| Event recorder | n/a | Test-only; the bounded bus can drop under overload, surface `droppedCount` |

## Sources

All HIGH confidence (primary: the repository at `ac865559`; no external sources).

- `packages/*/package.json` (all 29 read for dependency direction)
- `spec/overview.md`, `.planning/PROJECT.md`, `.planning/milestones/v1.0-ROADMAP.md`, `.planning/milestones/v1.0-FOLLOWUP.md`
- ADRs read: EA-001, 010, 040 (rev 1.3), 041 (rev 1.7), 042, 054; BEH-EA-036; ADR-004 and ADR-018 headers
- Code: `ports/Keyset.ts`, `sql/KeysetSql.ts`, `sql/CoreTables.ts`, `sql/TenantScope.ts`, `sql/TenantScoped.ts`, `sql/SqlStore.ts`, `core/Auth.ts` (tenancy), `core/AuthEvents.ts`, `organization/{DomainClaims,OrganizationConnectionLifecycle,OrganizationDirectory,OrganizationDeletion,OrganizationMembers,OrganizationSystem,OrganizationConnections,ConnectionRecords,OrganizationBundle,records,index}.ts`, `organization/test/RecordsBoundary.test.ts`, `saml/{Sso,SamlConnections,SamlRecords,Saml}.ts`, `scim/{ScimConnections,Scim,ScimRecords}.ts`, `server/src/{Credentials.ts,internal/*}`, `server/Authentication.ts`, `qadi/SubjectExtractor.ts`, `web/src/Session.ts`, `test/src/{RecordsContract,TestMailbox,RedactionGuard,Rendezvous,TenantConformance}.ts`, `test/src/internal/{contract,composition}.ts`, `features/step-definitions/shared/EventCapture.ts`, `scripts/{circular,check-transactions}.mjs`

---
*Architecture research for: awthaq v1.1 Architecture Deepening, batch 4*
*Researched: 2026-12-01*

# Feature Research

**Domain:** internal architecture deepening of an Effect v4 auth monorepo (awthaq), milestone v1.1 batch 4. There are no end-user features. A "feature" is a caller-visible behaviour of one of six deepened modules. Table stakes are behaviours that must be preserved byte-for-byte. Differentiators are the new guarantees the deepening buys. Anti-features are scope traps that an ADR, a spec line or a v1.0 decision already closes.
**Researched:** 2026-12-01
**Confidence:** HIGH for the code and spec facts (every file cited was read in this session). MEDIUM for the three findings marked "from code reading" (the Postgres races are not reproduced; PROJECT.md already says so for candidates 3 and 6).

Method: internal research only (no external provider). Sources are the review report's restated candidates, `.planning/PROJECT.md`, `.planning/REQUIREMENTS.md`, `spec/behaviors/*`, `spec/decisions/*` and the source files named in each row.

## Read this first: findings that change the scope

| # | Candidate | Finding | Consequence |
|---|-----------|---------|-------------|
| 1 | Records order | `Declaration.cursorOf` is mandatory (`packages/ports/src/Keyset.ts:81`), but unpaged lists have no cursor. `KeysetSql.make` throws on a mixed-direction declaration at construction, which is over-strict for a list that only needs `ORDER BY`. | The declaration form needs an order-only part (keys) separate from the paging part (cursor, seek). Decide this before touching 11 modules. |
| 1 | Records order | `TeamRecords.getAncestors/getSubtree` order by `c.depth ASC, t."createdAt" ASC, t.id ASC` (`TeamRecords.ts:845,851`), where `depth` is a recursive-CTE alias, not a stored column. | The one listing that does not fit "column + direction" as written. Needs a qualified-identifier check in `KeysetSql` (or a documented exemption). |
| 1 | Records order | Offset paging is on the wire in two places: `OrganizationApi.ts:142` (`offset` query) and SCIM `startIndex`/`count` (RFC 7644, `Scim.ts:249`). | "OFFSET paging joins the keyset" can only mean the ORDER BY comes from the declaration. The paging scheme stays. Converting it is KEY-F1, a wire change, deferred in v1.0. |
| 2 | DomainClaims only | Today each per-protocol domain table is `UNIQUE(domain)` across all connections of that protocol (`organization_oauth_connection_domain`, `saml_connection_domain`). `organization_domain_claim` is `PRIMARY KEY (domain, connectionId)` and `DomainClaims.claim` only refuses a different organization. | Dropping the per-protocol tables silently lets one organization hold two OIDC (or two SAML) connections for one domain, and `findByEmailDomain`/`discover` becomes ambiguous. The claim table needs `UNIQUE(domain, protocol)` before the drop. |
| 2 | DomainClaims only | BEH-EA-317 says "the per-protocol uniqueness stays as defence in depth". `RecordsContract` suites for `ConnectionRecords` and `SamlRecords` assert `ConnectionDomainTaken`/`SamlDomainTaken` straight from `records.create` (`organization/test/contract/ConnectionRecords.ts:239,301`, `saml/test/contract/SamlRecords.ts:309,370,465,539`). | An explicit spec revision, not a silent change. Those cases move from records to the lifecycle or `DomainClaims` suite. |
| 2 | DomainClaims only | `DomainClaims` left the organization root export in v1.0 (stays at `@awthaq/organization/records`) so "no plugin claims except through the lifecycle". `Sso` lives in `@awthaq/saml` and must now read it. | Needs a read-only routing view (not `claim`/`release`) on a surface `saml` may import. An explicit decision, because it touches a v1.0 key decision. |
| 3 | Live-org gate | `OrganizationDirectory.delete` runs `members.removeAllForOrganization` as a plain `DELETE` with no lock (`MembershipRecords.ts:724`). `members.create` takes `organization_membership:org:<id>` after its `requireActive` check, with no re-check under the lock. Teams use `organization_team:org:<id>`, claims use `organization_domain_claim:org:<id>`. | A member create that passed `requireActive` can commit after the deletion transaction and leave an orphan (no foreign keys, ADR-EA-004). Three different lock keys exist for one organization. Not reproduced; the red Postgres test comes first. |
| 4 | Event recorder | Core's own tests reach test helpers by relative path (`import ... from "../../test/src/TestSql.ts"`), never via `@awthaq/test`, and 11 of the `startImmediately` sites are in `core/test/AuthEvents.test.ts`, which tests the subscription semantics themselves. | Adoption in `core/test` uses the relative-path precedent. `AuthEvents.test.ts` stays hand-written (it is the oracle for what the recorder relies on). |
| 5 | Tenancy catalogue | `Auth.checkTenancy` resolves a Derived parent among the plugin's own tables plus its `dependsOn` plugins (`Auth.ts:869-880`). `TenantScope.coverage` resolves a parent by table name across everything covered (`TenantScope.ts:150-172`). The same word, two rules. | Unifying must keep the `dependsOn` visibility rule as the validation rule and the name-based fixed point as the coverage rule, or define one and pin the difference. |
| 6 | Credentials | ADR-EA-042 decision 3 and alternative (a) reject a whole-chain handler for Path A (REQ-EA-203 redeclares the record, BEH-EA-072). `resolve` (the fold) already exists and is already what qadi, the optional tier and web call. | Candidate 6 is an additive change to `resolve`'s result and to `Scope`, not a reopening of ADR-EA-042. The review itself marks it speculative ("only worth doing when a fourth adapter arrives"). |

## Feature Landscape

### Candidate 1: One declared order per Records listing

Ground: `packages/ports/src/Keyset.ts`, `packages/sql/src/KeysetSql.ts`, `packages/test/src/RecordsContract.ts`, `packages/test/src/internal/contract.ts` (Verdict), BEH-EA-036 (`spec/behaviors/05-persistence-stratum.md:97`), ADR-EA-041 decision 9, v1.0 decisions in PROJECT.md.

Scope facts: 13 `Keyset.chronological` call sites in 11 `*Records.ts` modules (grep). By grep there are about 28 list-shaped operations in the Records modules (the review says "~20"). Four listings have no order at all: `InvitationRecords.listByOrganization/listByEmail/listByInviter` (`InvitationRecords.ts:257-275`, SQL `:450-467` has no `ORDER BY`) and `OrgRoleRecords.listByOrganization` (`OrgRoleRecords.ts:286`). `WebhookRecords.listDeliveries` sorts memory by `localeCompare` but filters `before` by `<` (`WebhookRecords.ts:787-800`, SQL `ORDER BY id DESC` at `:1117`).

#### Table stakes (must be preserved and pinned)

| Feature | Why expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Cursor wire bytes unchanged per listing | The wire is the public contract (v1.0 decision, KEY-04) | LOW (guard exists) | `packages/admin/test/KeysetCursors.test.ts` is the golden test (users and organizations `createdAt`, impersonation `startedAt`). It must stay unedited and green. |
| BEH-EA-036 keyset behaviour | `limit` truncated and clamped 1..200, default 50; `+1` applied once in `Keyset.paginate`; an exactly-full final page has no `nextCursor`; a gate that filters after the page stays in the caller (impersonation) | LOW | `Keyset.test.ts`, `KeysetSql.test.ts`, `KeysetHttp.test.ts`, `Keyset.types.test.ts`. |
| Every existing order stays identical | 13 hand-declared `(createdAt, id)` sites encode a direction each; a flipped direction is a caller-visible break | MEDIUM | `RecordOrderPins.test.ts` in organization, saml, scim, webhooks (420 lines, "never edited after its add commit") is the oracle. Delete a pin only after a generated contract case asserts the same literal order. |
| Ids compare by code unit on memory; DB collation is not forced | v1.0 decision (Phase 3): canonical lowercase uuidV7 order the same under any collation (asserted exactly); other ids page completely and resumably but their exact order may follow the collation | MEDIUM | Verified on Debian `postgres:16` (`en_US.utf8`), the CI image. Local `test:pg` uses alpine and hides drift. |
| Instants are whole milliseconds | BEH-EA-036 collation-and-precision paragraph | LOW | Contract tie cases must use whole-millisecond `createdAt`. |
| Tenancy still filters before ordering | Listings are `TenantScoped` visibility reads or take a `CrossTenant` witness | LOW | The declaration changes order only, never the visibility predicate. |
| Offset wire stays | `OrganizationApi.ts:142` (`offset`, `limit`) and SCIM `startIndex`/`count` | LOW | Membership and SCIM keep `LIMIT/OFFSET`; only their `ORDER BY` text is derived (`MembershipRecords.ts:494-496`, `ScimRecords.ts:610,620`). A runtime `sortDirection` means two declarations or a `reverse`. |
| Queue-claim and "latest one" orderings are not listings | `WebhookRecords.ts:1088` (`nextAttemptAt, id`), `ImpersonationRecords.ts:548,569` (`seq`), `SigningKeyRecords.ts:470` (`LIMIT 1`) | LOW | The "undeclared order fails the contract" rule needs a way to classify these (exempt with reason, or a separate verdict), or it will fail for operations that are not lists. |

#### Differentiators (new guarantees)

| Feature | Value proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Deterministic order on every list, unpaged included | Ends the four unordered listings and the `localeCompare` vs `<` disagreement; memory (`HashMap` iteration) and SQL (no `ORDER BY`) stop being arbitrary | MEDIUM | Choose `(createdAt, id)` ascending for the four unordered lists, matching the 13 siblings. Arbitrary becomes deterministic, which no caller can depend on today. |
| One declaration derives the memory comparator and the `ORDER BY` | Drift (F1, F2, plan 24 membership/team/emailDomains) cannot be written | HIGH | 11 modules, memory and SQL half each. Deletes 13 `chronological` calls and about 30 hand-typed `ORDER BY` fragments. |
| `RecordsContract` fails an operation with no declared order | A new list cannot ship unordered | MEDIUM | Extend `Verdict` (`internal/contract.ts:28`) with a `list` verdict that carries the declaration and one generated equal-`createdAt` tie case on memory, SQLite and Postgres. Making it a compile error (a conditional on the operation's return type) is stronger than a runtime failure and fits "an operation without a verdict does not compile". |
| Collation caveat stated in one place | Today it is in BEH-EA-036 prose plus per-module comments | LOW | Keys on non-uuid text (`clientId`, `kid`, SCIM `resourceId`, `scimConnectionId`) are new exposure: declare them, assert self-consistency only. |
| Four pin files replaced by generated cases | Less hand-kept test | LOW | Only after the equivalence check above. |

#### Anti-features

| Anti-feature | Why requested | Why problematic | Alternative |
|--------------|---------------|-----------------|-------------|
| `COLLATE "C"` on id or key columns | Makes SQL equal code-unit order everywhere | Rejected in v1.0 with measurement; defeats default-collation index use and ties correctness to one DDL detail | Declare collation-stable by construction for canonical ids; assert self-consistency for the rest. |
| Converting Membership or SCIM paging to keyset or opaque cursors | "OFFSET joins the keyset" read literally | A wire change (KEY-F1/KEY-F2 deferred); SCIM's `startIndex` is the protocol (RFC 7644) | Derive the `ORDER BY` only. |
| Dropping the memory twins (SQLite `:memory:`) | Would also remove the memory comparator | Closed in ADR-EA-041 revision 1.7 (decision 9, Track A); SQLite cannot reproduce Postgres races | Keep both adapters; the declaration is what ties them. |
| Adding limits or `nextCursor` to unpaged lists and `listDeliveries` | Uniformity | Wire and behaviour change nobody asked for; `listDeliveries` pages by `before` id with a raw `limit` | Declare the order and stop. |
| Pulling Session, Audit, Account, TwoFactor stores into this | They have `ORDER BY` too | They are core stores with their own contract (`StoreContract`), and the scope is the 11 Records modules | Leave. |
| Editing a Wave 0 pin to make a refactor pass | Convenience | The pins exist to catch exactly this | Fix the code. |

### Candidate 2: DomainClaims as the only email-domain index

Ground: `packages/organization/src/DomainClaims.ts`, `OrganizationConnectionLifecycle.ts`, `ConnectionRecords.ts:569-640`, `packages/saml/src/SamlRecords.ts:696-710,791-810`, `Sso.ts`, BEH-EA-317/318/237 (`spec/behaviors/29-saml-sp.md`), ADR-EA-023 decision 4, ADR-EA-001/010/034/041.

#### Table stakes (must be preserved and pinned)

| Feature | Why expected | Complexity | Notes |
|---------|--------------|------------|-------|
| One organization per email domain across protocols; the owner may route over both | BEH-EA-317 (phishing and denial-of-service defence) | MEDIUM | `DomainClaims.test.ts`, `SamlDomainClaims.test.ts`, `ConnectionLifecyclePins.test.ts`, `SamlLifecyclePins.test.ts`. |
| One connection per domain per protocol | Today enforced by the two dropped tables (`UNIQUE(domain)` / SAML domain PK); comments at `SamlRecords.ts:12-14`, `ConnectionRecords.ts:13-15` | MEDIUM | Must move into the claim table as `UNIQUE(domain, protocol)`, added before the drop. Existing data satisfies it because the per-protocol tables are unique. `protocol` is `"oauth"` (OIDC and OAuth2) or `"saml"`. |
| Caller-visible taken answers keep their types | `ConnectionDomainTaken`, `SamlDomainTaken` reach the admin API (`SamlAdmin.ts:237`, `OrganizationConnections.ts:287-344`) | LOW | The protocol descriptor's `taken` already produces them from `DomainClaimTaken`. Keep the classes and the mapped HTTP answer; only the records-level second source of the error disappears. |
| Claim and connection write are one unit, claims first, advisory lock `organization_domain_claim:org:<id>` | BEH-EA-317 (v1.0 phase 4) | LOW (exists) | Race cases in `OrganizationConnectionLifecycle.sql.test.ts` (update vs remove, opposite-order claims, deletion vs create) are the Postgres oracle. Their "zero rows in three tables" assertion becomes one table. |
| Memory twin gives the claim back; no event for a rolled-back claim | BEH-EA-317, ADR-EA-049 | LOW | Events stay with the callers, after the unit. |
| `Sso` answers: `preferred` protocol wins (default `saml`), `discoverAll` lists every match, every non-routing case is one uniform `SsoNotFound`, rate limited per source address | BEH-EA-317, `Sso.test.ts` | MEDIUM | The routing read is pre-tenant, so it keeps the cross-tenant witness (`claimGrant` in `DomainClaims.ts`). |
| `emailDomains` read back ascending by both adapters | BEH-EA-318 (plan 24 R5) | LOW | The read now comes from the claim table. The ordering is a candidate 1 declaration (domain ascending). |
| Suspended organization still cannot create, update or refresh a connection; can remove one | BEH-EA-237/318 | LOW | Already in `OrganizationConnectionLifecycle`. Do not regress. |
| The migrations still run on a database created before this change | ADR-EA-034 allows pre-1.0 migrations, but the ledger is forward-only | MEDIUM | `SamlDomainClaimMigration.test.ts` (refuses and names the domains when two organizations hold one domain across protocols), `Schema.lock.test.ts` and `schema.sqlite.json` in organization and saml (snapshots must be regenerated). |

#### Differentiators

| Feature | Value proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| One index and one uniqueness mechanism | "Which connection does this domain route to" is stated once, not written three times per write | HIGH | Deletes `organization_oauth_connection_domain` and `saml_connection_domain`, `replaceDomains`/`claimDomains`, and the per-protocol `findByDomain` joins. |
| `Sso` becomes thinner | ADR-EA-023 decision 4 ("a router, not a third protocol") | MEDIUM | `Sso` asks the index for `(protocol, connectionId, organizationId)` and then asks the owning plugin for the login URL. |
| Domains cannot drift from routing | `emailDomains` is derived from the claim rows | MEDIUM | Removes the "stored domains vs claimed domains" divergence class. |
| Race harness checks one table | Simpler Postgres cases | LOW | |

#### Anti-features

| Anti-feature | Why requested | Why problematic | Alternative |
|--------------|---------------|-----------------|-------------|
| Dropping the tables without `UNIQUE(domain, protocol)` | The review says the claim table "already stores" everything | Loses one-connection-per-domain-per-protocol (see findings table) | Add the unique index in the same migration, before the drops. |
| Exporting `claim`/`release` again at the organization root | `Sso` needs to read the index | Reopens the v1.0 decision "no plugin claims a domain except through the lifecycle" | Expose a read-only routing view and keep writes behind the lifecycle. |
| DNS domain verification (`verifiedAt`) | The `DomainClaims.ts` header names the place for it | New feature, out of scope for a deepening | Leave the comment. |
| Keeping the per-protocol tables "as defence in depth" | Spec text today | It is the duplication being removed | Revise BEH-EA-317/318 (Revision and Change History together). |
| Folding SCIM in | Same lifecycle | SCIM has no domains; its orphan was fixed in v1.0 (F-04-01) | Leave to candidate 3. |
| Editing old migrations | Fewer tables on fresh databases | Breaks checksum and ledger for deployed databases | Add a new migration in each plugin's ledger (organization first for the index, saml after it). |

### Candidate 3: Live-organization write gate for every organization child write

Ground: `OrganizationDirectory.ts:296-360`, `OrganizationConnectionLifecycle.ts`, `OrganizationMembers.ts:195-310`, `MembershipRecords.ts:565-690`, `TeamRecords.ts:1018`, `OrgRoleRecords.ts:339`, `InvitationRecords.ts:527`, `scim/src/ScimConnections.ts:34-62,170-190`, BEH-EA-237, BEH-EA-285/287, ADR-EA-041 decision 9, ADR-EA-004 (no foreign keys).

#### Table stakes (must be preserved and pinned)

| Feature | Why expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Refusal answers per surface | MTI-009: `OrganizationNotFound` for members, teams, roles; the protocol's own `refuse` for connections; `InvitationNotFound` on invitation-by-token paths. A missing and a suspended organization are indistinguishable. | MEDIUM | The gate must be parameterised by what it refuses with, as `ConnectionProtocol.refuse` is today. |
| Early check precedes veto hooks | BEH-EA-287: the refusal comes before the veto | LOW | Keep every existing `requireActive` call. The gate adds an in-lock re-check, it does not replace the early check. |
| Connection remove needs no gate | BEH-EA-237: a suspended organization's connection can be removed | LOW | The gate has a no-gate path. |
| Organization deletion is one transaction | OHS-002: a failure at any step leaves every `organization_*` row untouched; events and hooks only after commit | LOW | The deletion path gains a lock, nothing else changes. |
| Member's own `list` still returns a suspended organization, flagged | BEH-EA-237 | LOW | Do not gate reads. |
| No external IO and no hooks under the lock | `OrganizationConnectionLifecycle` header: the write runs under the lock inside the transaction | MEDIUM | Sealing, hashing, DNS, vetoes stay before the lock. |
| SCIM connection create still refuses a missing or suspended organization and survives a deletion race | F-04-01 fix (`a69d5d2d` red, 4 of 6 scenarios incl. a race) | LOW (exists) | The scenarios are the regression oracle. |
| Lock key convention `<table>:<scope>:<id>` | ADR-EA-041 decision 9 | LOW | |

#### Differentiators

| Feature | Value proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Orphan-free child writes on Postgres | A member, team, invitation or role create cannot commit for an organization whose deletion committed meanwhile (from code reading, not reproduced) | HIGH | One organization lock, also taken by deletion, then a re-check, then the write. Needs one lock order: the organization lock outermost, then the per-scope locks (`organization_membership:org`, `organization_team:org`, inviter, role). Two lock families with no order is a deadlock. |
| One gate instead of an accident | SCIM stops pretending to claim domains (`domains: []`, `taken` unreachable, `isGone: () => false`) to get the lock | MEDIUM | The lifecycle's lock key and the gate's key should be one key, or the lifecycle nests the gate. |
| Suspension linearises with child writes | BEH-EA-237 says every operation is refused; today a write that passed the check can commit after `suspend` returned | MEDIUM | Needs `suspend` and `reinstate` to take the gate lock too. A requirements decision, flagged: it is more than the orphan fix. |
| One parameterised Postgres race case run over every child create | The oracle, written red first | MEDIUM | Project decision: red test for member-create vs organization-delete first. If it does not fail, the work shrinks to a SCIM-only tidy-up. |

#### Anti-features

| Anti-feature | Why requested | Why problematic | Alternative |
|--------------|---------------|-----------------|-------------|
| Foreign keys or `ON DELETE CASCADE` | The obvious orphan fix | ADR-EA-004 (database-neutral models); would change every adapter and migration | Advisory lock plus re-check. |
| `SERIALIZABLE` or row `FOR UPDATE` on the organization row | Stronger isolation | Both were rejected in ADR-EA-041 (the `SqlTransaction` port has no isolation option and a retry loop in every caller; `FOR UPDATE` has zero-row holes) | `SqlStore.atomically`. |
| Holding the lock across hooks or the whole service method | Simplest placement | IO and veto hooks under a lock, and BEH-EA-287 ordering breaks | Lock only the primitive write. |
| Real locking in the memory twin | Parity | It is a test double, atomic per `Ref`; ADR-EA-041 revision 1.7 | Document that the race is Postgres-only. |
| Gating reads, or `remove` of a connection | "Every organization operation" | BEH-EA-237 requires both to keep working | Writes only. |
| Gate in `OrganizationDirectory` hooks | Reuse of the veto points | Hook ordering is a public contract (BEH-EA-091) | A plain module under the records layer. |

### Candidate 4: Event recorder in `@awthaq/test` beside `TestMailbox`

Ground: `features/step-definitions/shared/EventCapture.ts`, `packages/test/src/TestMailbox.ts`, `packages/core/src/AuthEvents.ts` (`stream` vs `subscribe`), ADR-EA-054, BEH-EA-354/359, BEH-EA-098/102.

Scope facts: `startImmediately` appears at about 59 places in 22 files (packages and features). The review counts 58 sites in 23 files. Exclusions: `ports/test/PasswordHasherConcurrency.test.ts` (not events) and the 11 sites in `core/test/AuthEvents.test.ts` (tests of the primitive).

#### Table stakes (must be preserved and pinned)

| Feature | Why expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Subscribed before the recorder returns | The reproduced timing bug (publish beats subscribe); `AuthEvents.stream` is a lazy live broadcast with no replay | LOW | Build on `AuthEvents.subscribe` (registered at call time), or `stream` plus `startImmediately`, never a plain fork of `stream`. |
| A read that does not poll: every current step reads the `Ref` without waiting | `EventCapture.ts` header: rebuilding on `subscribe` with a plain fork failed five `AdminWorld` scenarios | MEDIUM | The drain fiber must have consumed what was published before the read, or the read must be an awaited one. This is the hidden timing trap. |
| Typed filter | Sites narrow by core tag, by `AuthEvents.is(definition)` or by predicate, and read either the whole published event or `AuthEvents.payloadOf` | MEDIUM | The three `captureEvents` overloads (all, predicate-narrowed) are the minimum interface. |
| `TestAuth.layer` and `Auth.make` types untouched | `EventCapture.types.ts` pins that a complete composition stays closed and that a missing service still does not serve | LOW | The recorder is a layer needing only `AuthEvents`, passed through `taps` or `services`. |
| ADR-EA-054 shape | Recorder in `@awthaq/test`, not a port; a deadline on the real clock, never `TestClock`; failure text names the match and the count but never a payload that could carry PII | LOW | Mirror `TestMailbox` (`waitFor`, `refute`, messages). Events are identifiers-only, but the pii-declared fields still must not appear in failure text. |
| `@awthaq/test` stays dev-only | `pnpm check:contract-tests`: no library `src` imports it and no package lists it under `dependencies` | LOW | Core's tests use the relative-path precedent. |

#### Differentiators

| Feature | Value proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| The timing fix lives once | One place instead of 58, one tested wait | MEDIUM | Mechanical migration but with the timing trap above; adopt per package, run that package's suite. |
| Awaited reads: `waitFor` the nth matching event, `refute` with a real-time window | Replaces the `for (i < 20) yield* Effect.yieldNow` and `Stream.take(n)` idioms (`core/test/Sessions.test.ts:1123`) with a bounded, named wait | MEDIUM | Same semantics as `TestMailbox.Outbox`. |
| Features Worlds and package tests share one helper | `EventCapture.ts` is importable only from `features/` today | LOW | Move it, leave `features/step-definitions/shared/EventCapture.ts` as a re-export or delete after adoption. |

#### Anti-features

| Anti-feature | Why requested | Why problematic | Alternative |
|--------------|---------------|-----------------|-------------|
| Adopting it in `core/test/AuthEvents.test.ts` | "All 58 sites" | Those tests assert the semantics (BEH-EA-098/102, no replay, bounded capacity) the recorder is built on | Leave hand-written; say so in the requirement. |
| Putting the recorder in `@awthaq/core` or `@awthaq/ports` | Reachable from `core` tests | Test tooling in a runtime package; ADR-EA-054 decision 2 | Relative-path import from `core/test`. |
| Replaying history or reading the audit log as the recorder | Looks sturdier | A different thing (`AuditLog.replay`, BEH-EA-100); hides the timing the tests are about | Live subscription only. |
| Changing what a World's step reads (polling added or removed) in the same change | Tidying | Five `AdminWorld` scenarios already failed once from this | Keep step bodies; swap only the capture construction. |
| `Layer.mock` replacing `AuthEvents` | Spy convenience | Skips the publish path under test | Record the real bus. |

### Candidate 5: Tenancy catalogue in `@awthaq/sql`

Ground: `packages/core/src/Auth.ts:777-906` (`checkTenancy`), `packages/sql/src/TenantScope.ts:46-175`, `packages/sql/src/CoreTables.ts`, `SealedColumn.ts:38`, BEH-EA-328, BEH-EA-231..233, ADR-EA-018 decision 10, v1.0 Phase 5 decision (`CoreTables` is the single core list).

#### Table stakes (must be preserved and pinned)

| Feature | Why expected | Complexity | Notes |
|---------|--------------|------------|-------|
| `Auth.make` refuses with `Auth/TenancyDeclarationInvalid` and the four causes | BEH-EA-328: `Identifier`, `UnknownParent`, `GlobalParent`, `Cycle`; messages name plugin and table | MEDIUM | The error class stays in core (callers import it); the catalogue returns structured causes that `Auth.make` wraps. |
| Derived parent visibility | A parent is a table of the same plugin, of a `dependsOn` plugin, or a stamped core table (`CoreTables.isStamped`); `auth_relay_cursor` and `rate_limit_buckets` are refused as `UnknownParent` | MEDIUM | See the findings table: validation is plugin-scoped, coverage is name-based. Pin both before merging. |
| `auth.tenancy` order and shape | Plugin order; what `enableRls({ plugins: auth.tenancy })` takes; `awthaq plugin list` prints it | LOW | `cli/Plugin.ts:57-69` `describeTenancy` is a display formatter, not a re-derivation: untouched. |
| RLS coverage output | `coverage()` order (partitioned, then directory when requested, then declared Partitioned, then Keyed when `includeKeyed`, then Derived in fixed-point order); `skipped` with its reason | MEDIUM | `enableRls` issues DDL in that order; the order is a contract per `CoreTables.ts` header. |
| Core catalogue unchanged | `CoreTables` (name, owner, tenancy, replicated, sealed view) is the v1.0 single list; the AAD pin and the drift guard (SQLite and Postgres) stay | LOW | `CoreTablePins.test.ts`. Do not re-open CAT-01..04. |
| No column types or DDL in the catalogue | ADR-EA-004, CAT-03 | LOW | |
| `core -> sql` edge only | ADR-EA-041 decision 3 (sql stratum 3, core stratum 4) | LOW | The new module is in `sql`; `Auth.ts` imports it. `pnpm circular` and `tsc -b`. |

#### Differentiators

| Feature | Value proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Derived resolution lives once | Adding a tenancy kind edits one module, not the linker, the RLS planner and two unions | MEDIUM | `validate` returns the link error or the coverage plan. |
| One `IDENTIFIER` | Three copies (`Auth.ts:777`, `TenantScope.ts:82`, `SealedColumn.ts:38`) with different failure shapes (a typed error, a plain `Error`, a `Defects.InvalidConfiguration`) | LOW | One regex and one predicate. The three failure shapes stay where each caller promises them. |
| Two test suites merged | `Auth` tenancy cases and `TenantScope.coverage` cases share one fixture set | LOW | |
| `TenantScope` pass-through exports dropped | `partitionedTables`/`directoryTables` re-exports (`TenantScope.ts:56-59`) | LOW | Public export removal: changeset with a `Migration:` line (GATE-03). |

#### Anti-features

| Anti-feature | Why requested | Why problematic | Alternative |
|--------------|---------------|-----------------|-------------|
| Moving `TenancyDeclarationInvalid` out of core | The module is in sql | Public error identity (`Auth/...` tag) that hosts catch | Keep the class in core; map the cause. |
| Merging `CoreTables` into the plugin declaration type | One vocabulary | The review flags ADR-EA-018 decision 10 and BEH-EA-328 as possibly deliberate; core tables are classified (`partitioned`, `directory`, `none`) differently from plugin kinds (`Partitioned`, `Keyed`, `Derived`, `Global`) | Check the ADR first; map between the two inside the module. |
| Touching `cli/Plugin.ts` `describeTenancy` | "Third copy" | It is a display formatter | Leave. |
| Deriving read routing from `replicated` | The flag is in the catalogue | `CoreTable.replicated` is explicitly not ADR-EA-024's replica-eligible set | Leave. |
| Auto-enabling RLS | Closing the loop | `enableRls` is an operator's opt-in, not a migration | Leave. |

### Candidate 6: Credentials resolves a whole request in one call

Ground: `packages/server/src/Credentials.ts` (facade) and `internal/Resolution.ts`, `internal/PrincipalResolver.ts`, `Authentication.ts:93-226`, `packages/qadi/src/SubjectExtractor.ts:53-73`, `packages/web/src/Session.ts:101-145`, ADR-EA-042, ADR-EA-047, BEH-EA-065..072, BEH-EA-153, BEH-EA-185.

#### Table stakes (must be preserved and pinned)

| Feature | Why expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Path A keeps one handler per declared scheme (`step`) | ADR-EA-042 decision 3, alternative (a), BEH-EA-072, REQ-EA-203 | LOW | The change is to `resolve`, not `step`. The group A parity tests (23 request shapes over three tiers, plus served Path A parity) stay unedited. |
| Precedence and tiers | Impersonation cookie (only with `actingAs`), session cookie, `x-api-key` on the machine tier, bearer (registry first, then `Sessions`); fall through on `Unauthenticated`; stop on `StoreUnavailable` (MA-004) | LOW | Existing. |
| Single-flight memo and outage record | PCS-006/TS-003: one verify and one claim per (scope, credential); one API-key throttle charge per request | LOW | A resolve that wraps more work must not reopen the memo. |
| Rotation delivery | PIL-005: deliver at verify time, before a later failure can lose it; HTTP delivers through a pre-response handler; web renders under `SessionCookieConfig` | MEDIUM | Only the resolved session's rotation is rendered: a planted ordinary session's rotation in the impersonation cookie is collected and dropped. |
| `getSession` behaviours | BEH-EA-185: `undefined` for no valid session or a vanished user; a store outage propagates as a rejection; cookie names from `SessionCookieConfig`; `Session.rotated = { token, cookie }`; `resolveSessionCookies` and `ResolveSessionCookies` are the dedup unit `@awthaq/next` passes to `React.cache` | MEDIUM | These are public signatures of `@awthaq/web`. |
| User lookup concurrent with principal resolution | RSC-007 (`Effect.all`, `concurrency: "unbounded"`) | MEDIUM | A one-call design that reads the user after the principal serialises the two reads. |
| Path B maps `StoreUnavailable` to `SubjectExtractionFailed`, any `Unauthenticated` to anonymous | BEH-EA-153 | LOW | |
| Optional tier: anonymous fallback is a recovery, never a success; `PostAuthResponseHook` only on genuine success | BEH-EA-068 | LOW | |
| `PrincipalResolverLive` stays default; `PrincipalResolverWithUserFactsLive` stays available | Already in the facade | LOW | The facade is 13 values and 12 types: the surface is pinned by a runtime-name test (v1.0 Phase 7). |

#### Differentiators

| Feature | Value proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| `resolve(request)` returns principal, session, optional user facts and the rotation to deliver | An adapter becomes one call; web stops decorating `PrincipalResolver` with a `Ref` side channel | MEDIUM | The scope decides what to do with a rotation: HTTP delivers it, `collecting` returns it. The user facts are an option, not a cost for HTTP callers. |
| One user read | `PrincipalResolverWithUserFactsLive` already reads the user for `emailVerified`, and web reads it again | MEDIUM | A shared fetch inside the one call. |
| Removes a latent stale-read | The web decoration writes a shared `Ref` on every resolver call, so a rejected carrier's user could be read later | LOW | A property of the return value instead of a side effect. |
| Web re-implements no delivery rules | `SessionCookie.render` and the carrier-to-kind rule move behind the scope | LOW | |

#### Anti-features

| Anti-feature | Why requested | Why problematic | Alternative |
|--------------|---------------|-----------------|-------------|
| A whole-chain handler for Path A | "One call" | Rejected in ADR-EA-042 (a): a redeclared record would stop changing the order | Path A keeps `step`. |
| Reopening ADR-EA-042 | Interface change | Landed 2026-10-18 and v1.0 listed it out of scope. This change is additive. | Add a revision line only if a decision text changes. |
| A per-request whole-resolution memo | Would make a rerun free | ADR-EA-042 (e): it would have to be per tier; the per-credential memos already make a rerun free | None. |
| Making user facts unconditional | Simplicity | An extra read on every HTTP request | Opt-in on the call. |
| A fourth adapter built to justify the module | The review says it is "speculative until a fourth adapter arrives" | Speculative generality | Treat as lowest priority and droppable. |
| Changing `@awthaq/next`'s `React.cache` unit | Cleanliness | BEH-EA-185/190 (a server action calls `getSession` fresh on every invocation) | Keep the signature. |

## Feature Dependencies

```
[4 Event recorder]            (independent; test-only; helps assert "no event on rollback" in 2 and 3)

[2 DomainClaims only]  --declares order of--> [1 Records order]   (emailDomains read-back order moves into DomainClaims)
[2 DomainClaims only]  --shares lock with-->  [3 Live-org gate]   (claim lock key and gate lock key must be one order)
[2 DomainClaims only]  --drops tables listed in--> [5 Tenancy catalogue] (Organization.ts:129, Saml.ts:776 declarations; Derived fixtures)
[1 Records order]      --touches same files as--> [3 Live-org gate] (MembershipRecords, TeamRecords, OrgRoleRecords, InvitationRecords)
[3 Live-org gate]      --uses the harness of--> [v1.0 OrganizationConnectionLifecycle.sql.test.ts]
[6 Credentials]        (independent: server, web, qadi, next only)
```

### Dependency Notes

- **2 before 1 for the connection and SAML listings.** If candidate 1 declares `ConnectionRecords` and `SamlRecords` first, it declares `ORDER BY domain` reads that candidate 2 deletes. Run 1 on the other nine modules and the domain read-back after 2, or run 2 first.
- **2 and 3 share the lifecycle and the lock.** Candidate 3 should choose the lock key and nesting once. Doing 3 before 2 forces a second pass on the lifecycle when the domain tables go.
- **1 and 3 touch the same four records files** (`MembershipRecords`, `TeamRecords`, `OrgRoleRecords`, `InvitationRecords`). Run sequentially in one worktree (PROJECT.md decision: sequential executors, `workflow.use_worktrees=false`).
- **5 after 2.** The catalogue's fixtures and the `Schema.lock` snapshots change when the two domain tables disappear; doing 5 first means editing them twice. 5 is otherwise independent.
- **4 is free to go first.** It is test-only and low risk. The only coupling is that the new race and lifecycle tests of 2 and 3 can use it.
- **6 has no coupling** to the other five.
- **Cross-cutting gates for every candidate:** `pnpm test`, `pnpm test:bdd`, `pnpm circular`, `pnpm spec:verify:strict`, plus `pnpm test:pg` for 1, 2 and 3 (Postgres CI is the confirmation, local runs record "not run locally"). Each candidate also needs spec Revision and Change History bumped together, a changeset, and a `Migration:` line for any breaking export.
- **Spec and ADR text that must be revised, not silently contradicted:** BEH-EA-036 (order declaration, scope sentence), BEH-EA-317 and BEH-EA-318 (defence-in-depth sentence, the records paragraph), BEH-EA-237 (if suspension takes the lock), BEH-EA-328 (the linker's home), BEH-EA-354/359 and ADR-EA-054 (the event recorder joins the mailbox), ADR-EA-041 decision 9 (the `list` verdict), ADR-EA-042 (only if decision text changes).

## MVP Definition

### Launch With (v1.1 core)

- [ ] 4. Event recorder: lowest risk, makes later tests cheaper, no production code.
- [ ] 2. DomainClaims as the only email-domain index: highest correctness value, and it unblocks 1 and 3.
- [ ] 3. Live-organization gate, red Postgres test first: the only candidate that fixes a probable data-integrity bug.
- [ ] 1. One declared order per listing: the review's top recommendation and the widest change; runs on nine modules before 2 and on the other two after.
- [ ] 5. Tenancy catalogue: contained, after 2.

### Add After Validation (v1.1 stretch)

- [ ] 6. Credentials one-call resolution: the review marks it speculative; keep only if the other five land with room to spare, and keep it additive.
- [ ] Suspension takes the gate lock (candidate 3 differentiator beyond the orphan fix): decide at requirements time.

### Future Consideration (v2+)

- [ ] KEY-F1/KEY-F2: Membership keyset on the wire and opaque cursors (wire change).
- [ ] CONN-F1: SCIM into the connection lifecycle if it gains domains.
- [ ] DNS-verified domains (`verifiedAt` on the claim).

## Feature Prioritization Matrix

| Feature | Value | Cost | Priority |
|---------|-------|------|----------|
| 3 Live-organization gate | HIGH (a probable orphan on Postgres) | HIGH (race test, lock order, 6 child families) | P1 |
| 2 DomainClaims only | HIGH (one source of truth, closes uniqueness drift) | HIGH (two ledgers, uniqueness move, `Sso`, contract rewrite) | P1 |
| 1 Records order | HIGH (drift has shipped bugs; 4 unordered lists) | HIGH (11 modules, 3 dialects, the CTE listing) | P1 |
| 4 Event recorder | MEDIUM | LOW-MEDIUM (about 58 mechanical sites, a timing trap) | P1 (go first) |
| 5 Tenancy catalogue | MEDIUM | MEDIUM | P2 |
| 6 Credentials one call | LOW-MEDIUM (review: speculative) | MEDIUM | P3 |

**Priority key:** P1 must land in v1.1, P2 should, P3 only with room to spare.

## Complexity Summary

| Candidate | Complexity | Main risk |
|-----------|-----------|-----------|
| 1 Records order | HIGH | A direction or tie-break changes silently; the CTE order; Postgres collation on non-uuid keys; hosts' own adapters (`docs/plugin-authoring.md`, `examples/plugin-template/` must follow) |
| 2 DomainClaims only | HIGH | Losing one-connection-per-domain-per-protocol; destructive migrations on two plugin ledgers; `Schema.lock` snapshots; routing read needs the cross-tenant witness |
| 3 Live-organization gate | MEDIUM-HIGH | Lock ordering and deadlock; the race is Postgres-only and unreproduced; scope creep into suspension |
| 4 Event recorder | LOW-MEDIUM | Reads without polling: swapping to `subscribe` with a plain fork breaks scenarios |
| 5 Tenancy catalogue | MEDIUM | Two resolution rules under one name; error identity and message text |
| 6 Credentials | MEDIUM | Serialising the user read; delivery rules leaking; scope creep into Path A |

## Gaps to Verify in Phase Research

- Candidate 3: whether SCIM resource-link writes (`ScimRecords` `scim_resource` rows, written per request after a once-per-request `findActive`) are children that need the gate, or are removed by the deletion contribution with no window. Not read to the end.
- Candidate 3: the lock acquisition path for `InvitationRecords` (inviter-scoped) and `OrgRoleRecords`, to define the lock order.
- Candidate 1: the exact direction of each of the 13 `chronological` sites (the pins carry them); the full operation list for the `list` verdict.
- Candidate 1: whether `sql(k.column)` escapes a qualified `c.depth`/`t."createdAt"` correctly on SQLite and Postgres (the Team CTE).
- Candidate 5: ADR-EA-018 decision 10 and BEH-EA-328 rationale for core's separate vocabulary (the review asks this explicitly).
- Candidate 6: which call sites besides web use `PrincipalResolverWithUserFactsLive`.

## Sources

- `.planning/PROJECT.md` (key decisions, v1.1 target features), `.planning/REQUIREMENTS.md` (v1.0 KEY, CONN, CAT, REC, WORLD, CRED, GATE; Future and Out of Scope tables), `.planning/milestones/v1.0-FOLLOWUP.md` (F1, F2, F-04-01).
- Review report (restated candidates): `/var/folders/vn/44p0pxgs4z98v7cl11l4_r4c0000gp/T/architecture-review-20261201-203215.html`.
- Spec: BEH-EA-036 (`spec/behaviors/05-persistence-stratum.md`), BEH-EA-237/328 (`28-tenancy.md`), BEH-EA-317/318 (`29-saml-sp.md`), BEH-EA-354/359 (`25-testing-harness.md`), ADR-EA-041, 042, 054, 023, 018, 034, 004.
- Code: `packages/ports/src/Keyset.ts`, `packages/sql/src/{KeysetSql,TenantScope,CoreTables}.ts`, `packages/test/src/{RecordsContract,TestMailbox}.ts`, `packages/test/src/internal/contract.ts`, `packages/organization/src/{DomainClaims,OrganizationConnectionLifecycle,OrganizationDirectory,OrganizationMembers,MembershipRecords,TeamRecords,InvitationRecords,OrgRoleRecords,ConnectionRecords,OrganizationMigrations}.ts`, `packages/saml/src/{SamlRecords,Sso,Saml}.ts`, `packages/scim/src/{ScimConnections,ScimRecords}.ts`, `packages/webhooks/src/WebhookRecords.ts`, `packages/core/src/{Auth,AuthEvents}.ts`, `packages/server/src/{Credentials,Authentication}.ts` and `internal/{Resolution,PrincipalResolver}.ts`, `packages/qadi/src/SubjectExtractor.ts`, `packages/web/src/Session.ts`, `features/step-definitions/shared/EventCapture{,.types}.ts`.

---
*Feature research for: awthaq v1.1 Architecture Deepening, batch 4*
*Researched: 2026-12-01*

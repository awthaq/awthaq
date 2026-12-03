# Pitfalls Research

**Domain:** behaviour-preserving architecture deepening of a TypeScript auth runtime (Effect v4, memory + SQLite + Postgres adapters), milestone v1.1 batch 4
**Researched:** 2026-12-01
**Confidence:** MEDIUM-HIGH. Every pitfall below is grounded in code read in this repository (file and line named) or in `.planning/milestones/v1.0-FOLLOWUP.md` / `RETROSPECTIVE.md`. Nothing here was run: Docker is not running in this environment, so every Postgres claim is "from reading", and the two items marked UNVERIFIED need a measurement before they steer a decision. This file replaces the v1.0 file; the cross-cutting pitfalls that still hold are carried over as X1..X6.

Naming: the six candidates are written C1 to C6 in the order of the milestone brief (C1 Keyset order, C2 DomainClaims only index, C3 live-organization gate, C4 event recorder, C5 tenancy catalogue, C6 Credentials one-call). The roadmap decides the phase numbers; "Phase to address" names the candidate whose phase must own the prevention.

## What v1.0 teaches that sets the shape of every prevention below

- A premise written from code reading was wrong twice (v1.0 Phase 5 lists, Phase 7 "shared tail"). The brief says candidates 3 and 6 are "from code reading, not reproduced". Treat each candidate's first plan as a measurement: red test or recorded census first; if the red test does not go red, the candidate shrinks or closes (the v1.0 Phase 6 go/no-go rule, fixed before measuring).
- What worked: pin the old behaviour, keep the pin file unedited through adoption ("Never edited after its add commit" is in `RecordOrderPins.test.ts`), recorded mutation check for every new pin, verbatim-move proof for pure moves.
- What hurt: Postgres-only behaviour only confirmed in CI (collation, advisory locks, deadlocks, RLS), load-induced 5 s timing flakes on a heavily loaded machine, and one regression that came from a review fix that skipped the plan gates.
- Local `scripts/test-pg.sh` runs `postgres:16-alpine` (musl, no `en_US.utf8`); CI (`.github/workflows/check.yml`) runs `postgres:16` (Debian, `en_US.utf8`). Anything collation-shaped is invisible locally. Anything lock-shaped is not.

## Critical Pitfalls

### Pitfall 1 (C1): The declared order claims a code-unit order that the database cannot honour for non-canonical string keys

**What goes wrong:** A `Keyset.Declaration` that "derives the memory comparator and the SQL ORDER BY" implies the two orders are equal. They are equal only for canonical lowercase uuidV7 ids (and numbers/instants). For `kid` of a remote signing key (any string) on equal `createdAt`, memory sorts by UTF-16 code unit (`Order.String`, `Keyset.chronological`, `packages/ports/src/Keyset.ts:128`), SQLite sorts by BINARY (UTF-8 bytes), and Postgres `postgres:16` sorts by `en_US.utf8`. `SigningKeyRecords.ts:480` is `ORDER BY "createdAt" DESC, kid DESC`. A contract case that asserts exact order for such keys passes on alpine and SQLite and fails in CI, or worse, passes everywhere because it used canonical ids.

**Why it happens:** The v1.0 phase 3 decision ("mixed-case ids asserted for self-consistency, canonical ids for exact order; no `COLLATE "C"`") is local to users/organizations/impersonations. Generalising the declaration to every listing silently widens the claim to columns that were never canonical. Also: JS compares UTF-16 code units, SQLite BINARY compares UTF-8 bytes; these disagree for astral characters versus U+E000..U+FFFF. Irrelevant for uuids, real for `kid`/`domain`/`clientId`.

**Consequences:** A CI-only red on Postgres, or a "fix" that adds `COLLATE "C"` (locked out by the brief: SQLite rejects the name, and a `COLLATE "C"` ORDER BY on a column indexed under the default collation cannot use that index, so it becomes a sort). Note for the roadmapper: `spec/behaviors/05-persistence-stratum.md:116` still names `COLLATE "C"` as "the fallback if CI shows drift", and `AuditLogStoreSql.ts:132` / `RelayCursorStoreSql.ts:47` already use a Postgres-only dialect branch of it. The lock-out is a user decision that contradicts a spec sentence; reconcile it in the ADR/BEH revision, do not silently contradict.

**How to avoid:**
1. Give each declared string key an explicit contract: either "canonical id, exact code-unit order asserted" or "collation-defined, asserted for completeness, no duplicates and resumability only" (the existing mixed-case users case is the template, `packages/test/src/internal/storeContract/users.ts:631`). Make the distinction part of the `Key` (a field, not a comment) so `RecordsContract` can choose which assertion to run.
2. Keep the tie-break column unique where possible so paging is complete even when the order is collation-defined (`kid` is unique, ADR-EA-017).
3. Pin `kid` and `domain` cases with non-canonical values (`"B1","a1","_x"`, and domains such as `a-c.com`/`ab.com`) and run them under `postgres:16` Debian before the phase closes (see Pitfall 24).
4. The F2 note in `v1.0-FOLLOWUP.md` ("Still open", `kid` collation) must be closed explicitly in this phase as "accepted, self-consistent", or fixed, not left open again.

**Warning signs:** a contract case using ids like `"k1"`/`"kid-b"` with `assert.deepEqual` on exact order; green locally, red only in the `check` job; a new `ORDER BY` on a text column that the declaration did not derive.

**Phase to address:** C1, in its pin plan (before any declaration is adopted).

### Pitfall 2 (C1, UNVERIFIED): `ORDER BY domain` on Postgres versus JS `.sort()` on domain lists

**What goes wrong:** `SamlRecords.ts:710` and `ConnectionRecords.ts:593` read a connection's domains with SQL `ORDER BY domain`; the memory twin and the contract use JS `[...domains].sort()` (`sortedDomains`, plan 24 R5). Domains contain `.` and `-`. Under a glibc locale collation punctuation may sort differently from code-unit order (example: `a-c.com` vs `ab.com` is `a-c.com` first by code unit; a collation that ignores or down-weights punctuation can put `ab.com` first). I could not run this (no Docker), and glibc 2.28+ changed punctuation weighting, so it may not reproduce on Debian bookworm. Treat as a hypothesis to measure, LOW confidence on the outcome.

**Consequences:** If real, the "unpaged lists get one declared order" work would surface a latent memory/SQL difference exactly where C2 is about to delete the SQL query. Do not discover it twice.

**How to avoid:** Measure once on Debian `postgres:16` (a one-line `SELECT ... ORDER BY` over a values list). If it differs, C2 reads domains from the claim table and sorts in JS (or declares them collation-defined). Do not "fix" it by adding an ORDER BY to a query C2 deletes.

**Phase to address:** C1 measurement step; consumed by C2.

### Pitfall 3 (C1): OFFSET to keyset changes page semantics and public wire parameters, not just internals

**What goes wrong:** Unpaged and offset listings are not interchangeable with keyset. `MembershipRecords.ts:494` and `ScimRecords.ts:610` page by `LIMIT .. OFFSET ..`; `request.offset` is a caller-visible parameter. Keyset pages are stable under concurrent insert/delete, offset pages skip or repeat rows; keyset has no "go to page N" and an exactly-full final page must have no cursor (`Keyset.paginate`). Converting them changes the public contract (KEY-F1/KEY-F2 were deferred out of v1.0 for exactly this reason: a wire change).

**Why it happens:** "One declared order per listing" reads as "one pagination mechanism". The declaration is about order. Unpaged lists (`listByOrganization`, `listByOwner`, device clients, webhook endpoints) need an order declaration and a memory/SQL agreement, not a cursor.

**Consequences:** Hidden breaking change on a public HTTP/SDK parameter; golden cursor bytes drift; admin per-row gate semantics change if filtering moves before paging (v1.0 pitfall 4).

**How to avoid:**
1. Split the declaration from the pager: a `Declaration` with `keys` and `direction` for any listing, `paginate`/`window` only for listings that already page by keyset. Unpaged lists use the same comparator/ORDER BY derivation and nothing else.
2. If the brief does include converting an offset listing, make it its own plan with: a red scenario for page-N-after-delete semantics, a `Migration:` changeset, and an explicit user decision. Default is not to convert.
3. Cursor wire bytes stay pinned by the existing golden test (the golden cursor pins in `packages/admin/test/KeysetPins.test.ts`, `packages/ports/test/Keyset.test.ts`, `packages/sql/test/KeysetSql.test.ts`; locate the exact golden file in the C1 pin plan); no declaration adoption edits it.
4. `KeysetSql.make` throws `InvalidConfiguration` for a mixed-direction declaration when a seek is built. An unpaged list builds no seek, so a mixed-direction declaration (the recursive team CTE `ORDER BY c.depth ASC, t."createdAt" ASC, t.id ASC` at `TeamRecords.ts:851`, webhook `ORDER BY "nextAttemptAt", id`) would only fail when someone later pages it. Make the declaration validate direction uniformity at declaration time, or explicitly mark those as "ordered query, not a Keyset listing" exemptions with a reason, like a contract verdict.

**Warning signs:** a diff touching a request schema that has `offset`; a `LIMIT` with no `ORDER BY` derived from a declaration; tests that "adapt" an existing order pin.

**Phase to address:** C1 (decision plan first, adoption after).

### Pitfall 4 (C1): Equal-`createdAt` ties and the tie-break column are not always `id`

**What goes wrong:** The tie-break key differs per listing: `clientId` (`ApiKeyClientRecords.ts:204`, `DeviceClientRecords.ts:142`), `resourceId`/`scimConnectionId` (`ScimRecords.ts:610,620`), `kid`, `id`, and a delivery listing with `ORDER BY id DESC` and no `createdAt` (`WebhookRecords.ts:1117`). A generic `chronological({createdAt, id})` adoption that renames the tie-break to `id` changes order for rows that tie. F1 and F2 in v1.0 were exactly this class (memory ordered by `id` while SQL ordered `createdAt, id`; signing keys had no tie-break).

**How to avoid:** Before touching any listing, generate the census: every `ORDER BY` in `packages/*/src` (about 40 sites; the grep is in this file's Sources) against its memory twin's comparator, one row each with direction and tie-break. Pin each equal-createdAt order with literals over canonical ids (same shape as `RecordOrderPins.test.ts`, new file, never edited afterwards). `RecordsContract` enforcement ("undeclared order fails the contract") is a new required verdict field: it breaks the compile of every store suite, `examples/plugin-template/` and `docs/plugin-authoring.md`, and any third-party host store. Land it last, with the census proving each existing listing is either declared or exempt-with-reason, and update the template and docs in the same plan (they are tested documentation).

**Phase to address:** C1 (census plan, pin plan, adopt plans, enforcement plan last).

### Pitfall 5 (C1): Sub-millisecond instants and `TIMESTAMPTZ` row-value seeks

**What goes wrong:** SQLite stores ISO text with millisecond `Z`; Postgres `TIMESTAMPTZ` has microseconds. The seek `(createdAt, id) > (cursor)` round-trips only because writers use whole milliseconds. v1.0 asserts this premise in the contract (`users.ts:800` reads `extract(microseconds ...) % 1000`). A new listing adopted into the declaration inherits the premise without inheriting the test.

**How to avoid:** Every adopted listing gets the "sub-millisecond instant" contract case from the users suite via a shared case builder, not a copy. Do not add the case only on `users`.

**Phase to address:** C1.

### Pitfall 6 (C2): Dropping the per-protocol domain tables loses a uniqueness rule that the claim table does not have

**What goes wrong:** `organization_oauth_connection_domain.domain TEXT NOT NULL UNIQUE` (`OrganizationMigrations.ts:442`) and `saml_connection_domain` each made a domain route to at most one connection per protocol, across organizations. `organization_domain_claim` has `PRIMARY KEY (domain, "connectionId")` (`OrganizationMigrations.ts:481`) and `DomainClaims` explicitly lets "the owner" route a domain "over several connections". The memory twins refuse a second connection naming a taken domain regardless of organization (`ConnectionRecords.ts:263-275`, `firstTakenDomain` compares `row.id !== exceptId`). After the tables go, the same organization can create two OIDC connections for one domain, `findByDomain` (a `findOneOption`, `ConnectionRecords.ts:569`) returns an arbitrary row, and `Sso.discover` routes nondeterministically.

**Why it happens:** `DomainClaims` doc says the per-protocol uniques were "defence in depth"; that sentence hides a rule the claim table never enforced for same-organization same-protocol duplicates.

**How to avoid:**
1. Red test first: two connections, same organization, same protocol, same domain. Today: refused (`ConnectionDomainTaken`). It must stay refused. Run on memory, SQLite and Postgres.
2. Enforce it in `DomainClaims.claim` and in the schema (a new migration adding `UNIQUE (domain, protocol)` on the claim table, after a pre-check that no duplicate exists in deployed data, failing the migration with a named error rather than dropping rows).
3. `findByDomain` becomes a keyed read: claim row by `(domain, protocol)` joined to the connection row, deterministic.
4. Put `Sso.discover` pins in first: both protocols claimed by one organization, `preferred` selection, unknown domain, suspended organization (`Sso.ts` header lines 4-13).

**Phase to address:** C2 (red test plan before any migration).

### Pitfall 7 (C2): Data backfill and drop ordering across two packages

**What goes wrong:** The SAML domains are backfilled into the claim tables by a migration in `@awthaq/saml` (`Saml.ts:340`, `claim_saml_connection_domains`), which runs after the organization migrations. The drop of `saml_connection_domain` therefore must be a later `saml` migration; the drop of `organization_oauth_connection_domain` a later `organization` migration. A drop placed in the wrong package, or an organization migration that references `saml_connection_domain`, breaks fresh installs or hosts without the SAML plugin. Also: rows written between the original backfill and the drop were double-written by the lifecycle, but rows written by any path that wrote only the legacy table (anything pre-lifecycle, or a failed compensation) are not in the claim table; dropping then loses the route silently (the connection stops routing, no error).

**How to avoid:**
1. Each drop migration first runs an idempotent re-backfill (`INSERT .. SELECT .. WHERE NOT EXISTS`) and then a verification query that fails the migration, naming counts, if any legacy row has no claim row (or its owner row belongs to another organization). Never `DROP` on faith.
2. Migration tests on both dialects start from a populated pre-drop schema (the existing `schema.sqlite.json` snapshot style, `packages/organization/test/schema.sqlite.json`) and assert the routing answers before and after.
3. The dropped tables' declarations must go with them: `Organization.ts:129` (`organization_oauth_connection_domain: keyed`), `Saml.ts:776` (`saml_connection_domain: derived("saml_connection", ...)`), `AuthComposition.test.ts:26-42`, `schema.sqlite.json`. A leftover tenancy declaration for a table that no longer exists makes `enableRls` issue `ALTER TABLE` against a missing table on Postgres. The `schema.sqlite.json` snapshot is an oracle that must be edited deliberately, with the edit reviewed as the contract change it is.
4. The migration ledger is forward-only: confirm what `Migrations.status` and the CLI do with a ledger entry whose table is gone, and record "no down migration" in the changeset.
5. Run `CoreMigrations.postgres.test.ts`-style migration tests on Postgres, not only SQLite (`pnpm test:pg packages/organization/test packages/saml/test`).

**Phase to address:** C2.

### Pitfall 8 (C2): The memory twin of `ConnectionRecords` keeps its own domain list; "single index" needs a second memory dependency

**What goes wrong:** `ConnectionRecords.layerMemory` stores `emailDomains` on the row and answers `findByDomain` from it; `DomainClaims.layerMemory` is a separate `Ref`. Making `DomainClaims` the only index means the memory `findByDomain`/`domainsOf` must read the claim `Ref`, so the record layer gains a service dependency on `DomainClaims`, which changes layer wiring for `Organization.records`, `Saml.records`, hosts that compose records by hand, and `RecordsContract` (which builds a store from `Plugin.records` alone). The v1.0 rule "every layerMemory stays one `Ref<State>`" (REC-04) collides with it.

**How to avoid:** Decide the seam before writing code: either (a) the record store stops storing domains and the lifecycle/`Sso` own the read through `DomainClaims` (preferred: it matches "Sso routes through it" and keeps record stores one `Ref`), or (b) records read the claims. With (a), `ConnectionRecord.emailDomains` becomes a field the lifecycle fills; every consumer of `record.emailDomains` (grep `emailDomains` across `packages/*/src` and features) is on the census, and the wire DTO order (sorted ascending) is pinned first. Record the decision in ADR-EA-040 (revision) and keep `RecordsBoundary.test.ts` (it scans for names matching `/\w*Records$/`, so any new exposed module must not end in `Records`).

**Phase to address:** C2 (design plan), before migration.

### Pitfall 9 (C2): "First foreign domain in input order" and "sorted owner insert order" are two orders, one for the answer and one for the locks

**What goes wrong:** `DomainClaims.claim` inserts owner rows in `toSorted()` order (deadlock avoidance) but reads owners in the caller's order so the refused domain is the first foreign one in input order (`DomainClaims.ts:174-185`). A refactor that merges the two loops, or switches `Sso`/connection code to a set-based `INSERT ... SELECT`/`unnest` for speed, either reintroduces the opposite-order deadlock (reproduced in v1.0) or changes which domain a refusal names (an observable `DomainClaimTaken.domain`, mapped into protocol errors and pinned by tests). A subtler trap: `toSorted()` is JS code-unit order; any DB-side sorted insert would use the collation. The lock order only needs to be consistent among all writers, so keep the sort in JS.

**How to avoid:** Pin both before moving anything: (1) refusal names the first foreign domain in input order for `[z-owned, a-owned]` and `[a-owned, z-owned]` inputs, both adapters; (2) a Postgres race with two organizations claiming the same domains in opposite order, asserting zero `StoreUnavailable` and exact outcome counts (the v1.0 Phase 4 case; keep it unedited). The advisory lock key `organization_domain_claim:org:<id>` and the "no external IO under the lock" rule (the OIDC secret is sealed in `prepare`, before the lock) stay as they are. Adding a `Sso` read through `DomainClaims` must be a plain read: do not take the claim lock on the sign-in discovery path (a read-only hot path serialised per organization).

**Phase to address:** C2, pin plan first.

### Pitfall 10 (C2/C3): Both candidates rewrite `OrganizationConnectionLifecycle`; whichever lands second inherits the first's lock behaviour

**What goes wrong:** C2 changes what claim writes and reads; C3 adds the liveness gate to the same transaction, the same advisory lock and the same compensation (`OrganizationConnectionLifecycle.ts:26-45`). Done in the wrong order, C3's red race test is written against a claim sequence that C2 then changes, and C3's "re-check under lock" is repeated.

**How to avoid:** Land C2 before C3. C3's gate then replaces the lifecycle's `requireActive` plus the create-only re-read with the shared gate, and C2's pins protect the claim half.

**Phase to address:** roadmap ordering (C2 before C3).

### Pitfall 11 (C3): Lock order. The organization row must be the last lock taken, everywhere

**What goes wrong:** Deletion (`OrganizationDirectory.ts:338-375`) runs in one transaction in this order: `members.removeAllForOrganization` (takes `organization_membership:org:<id>`), invitations, `teams.removeAllTeamsForOrganization` (`organization_team:org:<id>`, `TeamRecords.ts:1018`), roles, active context, then each plugin's `inTransaction` contribution (connections, which take `organization_domain_claim:org:<id>`), and last `orgs.delete` (the row delete). Advisory xact locks are held to the end of the outermost transaction, and `SqlStore.atomically` only nests as a savepoint. If the new gate takes any lock on the organization (an advisory key or a row lock) at the start of a child write, then: child write = gate lock -> child lock, deletion = child lock -> ... -> row delete. Two transactions, opposite order, a deadlock. In v1.0 phase 4 a deadlock victim surfaced as `StoreUnavailable`; `retryTransient` retries only at the top level and never inside a caller's transaction (`SqlStore.ts` header, ADR-EA-028), so the victim is a user-visible 5xx.

**Why it happens:** Taking the gate "first" is the natural place to put a guard. ADR-EA-041 decision 9's key convention only names keys; it has no global lock-order rule.

**How to avoid:**
1. Write the rule down (ADR-EA-041 revision): the organization row lock is taken last; the child primitive takes its own scope lock first, then the gate, in the same transaction.
2. Put the gate in the primitive that writes (decision 9: "the primitive's answer decides; the module's earlier check only orders errors"): inside the `atomically(sql, key)` block, one locking read of the organization row (Pitfall 12), then the insert.
3. Add a lock-order test: a Postgres race that runs, concurrently, each child write kind (member add, team create, invitation, role, connection create for OIDC/SAML/SCIM, active-context set) against `delete` and against `suspend`, N times, asserting exact outcome counts (committed child xor organization gone; no child row for a deleted organization) and zero `StoreUnavailable`. This is the red test the brief asks for; it must be red for at least the member and team cases before the fix, and if it is green the candidate shrinks (see "What v1.0 teaches").
4. Do not invent a new advisory key for "the organization" taken first; if one is truly needed it must be taken by `delete` before `members.removeAllForOrganization` and by every child write before its own lock, and the nested-savepoint case (a child write called inside a caller's transaction that already holds a child lock) must be tested.
5. `hashtextextended(key, 0)` is a 64-bit hash of key text across all lock names; a collision between two different keys only adds serialisation but also adds an unintended edge in the lock graph. Rare; do not rely on distinct key names for deadlock freedom.

**Warning signs:** an `Effect` that calls `directory.findActive(...)` before taking the primitive's lock (that is today's check-then-write, TOCTOU); two different lock keys acquired in different orders in two modules; a deadlock test that passes on SQLite (no lock) and memory.

**Phase to address:** C3, red race test plan first.

### Pitfall 12 (C3): The wrong Postgres row lock, and a re-check in a separate statement

**What goes wrong:** The only existing precedent is `FOR KEY SHARE` on the endpoint row (`WebhookRecords.ts:1316`). `FOR KEY SHARE` conflicts only with `DELETE` and key updates. Suspension is `UPDATE organization_org SET "suspendedAt" = ...` (`OrganizationRecords.ts:415`), which takes `FOR NO KEY UPDATE` and does not conflict with `KEY SHARE`. A gate that must refuse a suspended organization (the "live" meaning, `findActive`) needs `FOR SHARE`. Second trap: reading liveness in one statement and locking in another leaves a window; under READ COMMITTED, a `SELECT ... WHERE id = $1 AND "suspendedAt" IS NULL FOR SHARE` re-evaluates its predicate on the committed new row version after waiting, so the liveness predicate and the lock must be one statement.

**How to avoid:** One statement: `SELECT id FROM organization_org WHERE id = $1 AND "suspendedAt" IS NULL FOR SHARE` on Postgres; SQLite has one writer (no lock, plain read). Zero rows means "gone or suspended", one refusal answer (MTI-009). Decide, per child write, whether a suspended organization blocks it: v1.0 made `findActive` the policy on create, update and refresh, none on remove (CONN-02). Do not turn a remove into a gated operation (a suspended organization's connection must still be removable). Test suspend-vs-write and delete-vs-write separately; the `KEY SHARE` shortcut passes the delete test and fails the suspend test.

**Phase to address:** C3.

### Pitfall 13 (C3): Memory twin equivalence is impossible across two `Ref`s; do not promise it

**What goes wrong:** The memory twin of each store is one `Ref<State>` (REC-04, "executable statement of the intended atomicity", ADR-EA-041 revision 1.7). A gate that spans the organization store and a child store cannot be one `Ref.modify`. Writing a memory implementation that "re-checks" by reading the organization `Ref` first gives sequential equivalence, never atomic equivalence; the lifecycle's own header already says so (`OrganizationConnectionLifecycle.ts:31-35`: memory has "neither lock nor rollback").

**How to avoid:** State in the ADR which guarantees are per backend (SQL: serialised and re-checked; memory: sequential, compensated on failure) and make the contract's `race` case Postgres-meaningful only ("on memory it pins the reference semantics, on SQLite a smoke test", `RecordsContract.ts` header). The shared gate's interface should take the SQL client in one place (like `SqlStore.atomically`) and have a memory implementation that is only the sequential check; do not widen the memory stores' state to hold the organization table.

**Phase to address:** C3 (design).

### Pitfall 14 (C3): A shared gate silently changes which operations refuse a suspended or missing organization

**What goes wrong:** Today the gate is applied inconsistently: members, teams, roles, invitations call `directory.requireActive` in the system modules (`OrganizationMembers.ts:157`, `OrganizationTeams.ts:292`, `OrganizationRoles.ts:124`, `OrganizationInvitations.ts:243,327,696`); SAML and SCIM call `findActive` in the token gate (`Saml.ts:832`, `ScimConnections.ts:183`); the lifecycle gates create/update/refresh only. Pushing one gate into every "organization child write" can turn an intentionally ungated operation (remove, leave, erase a user's memberships, `removeAllForOrganization` inside the delete itself, personal-data erasure) into a refusing one, or change the error from `OrganizationNotFound` to `StoreUnavailable`/`ConnectionRefused`. The delete path calls `members.removeAllForOrganization` inside a transaction after the organization is still live: a gate there is a self-deadlock or a refusal of the delete's own cascade.

**How to avoid:** Census first: every write operation of every organization child store (membership, invitation, team, role, active context, OIDC/SAML/SCIM connection, domain claim), with columns "gated today by", "gated after", "error today", "error after". Anything whose row changes must be justified by a pin written before the change. Cascade-delete and erasure operations are explicitly exempt, with reasons (`RecordsContract` `exempt` verdicts).

**Phase to address:** C3 (census plan, then pins, then gate).

### Pitfall 15 (C4): The recorder lags its publisher, or never sees the event

**What goes wrong:** `AuthEvents` is a broadcast `PubSub.dropping(1024)` with at-most-once delivery (`packages/core/src/AuthEvents.ts:251`). A subscriber registered after the publish never sees the event (the reproduced bug, fixed in `features/step-definitions/shared/EventCapture.ts` with `startImmediately: true`, and in `AuthEvents.test.ts`). A subscriber registered in time but consumed by a forked fiber that has not run yet lags: a step that reads the `Ref` immediately after a request sees nothing. The v1.0 note records that rebuilding the helper on `subscribe` with a plain fork "failed five AdminWorld scenarios, whose steps read the Ref without polling". A recorder built carelessly reproduces one of these two bugs under load, in a different test each run.

**Why it happens:** Registration time and consumption time are different things; a fork hides the second.

**How to avoid:**
1. Subscribe at layer construction (eagerly, in the layer's scope) and make reads deterministic rather than hopeful: either the read drains the subscription (`PubSub.takeAll` on the subscription handle, no background consumer, so no lag and no ordering ambiguity), or the recorder offers `waitFor`/`settle` with a real-clock deadline like `TestMailbox` and every adopter that reads without polling is migrated to it. Pick one and write the contract in the ADR.
2. The first plan is a failing test for each of the two races, written against the new recorder: (a) publish immediately after layer build, with the consumer fiber artificially delayed (`Effect.yieldNow` storm or a gated consumer); (b) read immediately after publish. Both red against a naive `Stream.runForEach` + fork implementation (a mutation check, recorded), both green against the real one.
3. The five AdminWorld scenarios and the OrganizationWorld, DomainWorld, PasswordWorld features that already use `captureEvents` are the oracle: they must pass unedited, three consecutive full runs, on SQLite and on Postgres.
4. Assert on teardown that `authEvents.droppedCount` is zero (a full 1024-slot buffer drops the newest event and logs, so a long scenario with a recorder that only drains on read can lose events silently). If the design drains only on read, add a bound or a periodic drain; if it drains continuously, accept the lag and provide `settle`.

**Warning signs:** an intermittent empty `publishedEvents()`; a test that passes with `--no-file-parallelism` and fails in the full run; a recorder that is built inside a `Layer` that is also built elsewhere.

**Phase to address:** C4.

### Pitfall 16 (C4): The recorder subscribes to a different bus than the host publishes on

**What goes wrong:** Effect layers are memoised per `Layer` value within one build and rebuilt across separate builds. If the recorder layer needs `AuthEvents` and is provided through a path where the host's `AuthEvents` is built a second time, it subscribes to an `AuthEvents` that nobody publishes to. The result is a silently empty recording, indistinguishable from "no event happened" (and `refute` then passes vacuously).

**How to avoid:** Provide the recorder from the same composition as `TestAuth.layer`'s base, the way `TestMailbox` is (ADR-EA-054 decision 2, BEH-EA-354), or as a layer that requires only `AuthEvents` and is merged where the world's `taps`/`services` go (the `EventCapture.types.ts` pattern). Add a canary: the recorder, built in a World, records at least one event from a known action in the same file's tests; and a `refute`-style assertion is never the only assertion on a fresh recorder.

**Phase to address:** C4.

### Pitfall 17 (C4): The 58 sites are not one thing; adopting the bus tests' own subscribers defeats them

**What goes wrong:** The 63 files that touch `.stream`/`.subscribe`/`PubSub` include `AuthEvents.test.ts`, `AuthEventsUnitOfWork.test.ts`, `AuthEvents.types.test.ts` and `AuditLog.test.ts`, whose subject is the bus, its drop policy and its subscription timing. Replacing their hand-written subscribers with a recorder tests the recorder, and the property under test (dropping, at-most-once, ordering, subscribe-before-publish) disappears. Others are legitimately different (an `onBatch`/`on` consumer test, a relay test). A single mechanical sweep over 58 sites repeats the v1.0 Phase 7 error (a "shared tail" that was not shared).

**How to avoid:** A site table before adoption, like `07-WORLD-TABLE.md`: each site classified as adopt / exempt-with-reason, with a guard test that fails when a new hand-written capture appears outside the table (the v1.0 world-table guard, `features/features/_guard/world-table.steps.test.ts`, already scans comment-aware). Measure net lines per adopter and apply the v1.0 Phase 6 rule: stop adopting where the helper does not delete code. Also decide how `TestMailbox`'s model is reused: `TestMailbox` (`SubscriptionRef` plus `PubSub` snapshots plus real `setTimeout` deadlines) is a pattern, not an import; copy the real-clock rule (never `Clock`/`sleep`/`timeout`, because suites run under `TestClock`).

**Phase to address:** C4 (census plan first).

### Pitfall 18 (C4): Negative assertions and deadlines are real-time, and the machine is loaded

**What goes wrong:** `refute` and `waitFor` use real timers (50 ms and 5 s defaults in `TestMailbox.ts`). v1.0 measured 150 ms cases taking 4.5 to 5.1 s at load average 20 to 95, and gave the SQL-backed projects a 60 s case budget (`e97770f4`). A recorder `waitFor` default of 5 s will flake in exactly the runs the budget commit protected; a `refute` window of 50 ms is a "nothing happened *yet*" claim (ADR-EA-054 Consequences: "a real-time window, not a proof").

**How to avoid:** Prefer positive synchronisation (wait for the event that must come) over negative windows; where a negative is needed, assert on the durable record (the audit row is written inline before the event reaches the bus, `AuthEvents.ts:226`) instead of a timer. Set recorder deadlines to a fraction of the project case budget, not a constant. Run the new recorder's own tests under injected load (parallel CPU burners) as an acceptance criterion, three consecutive runs. Update ADR-EA-054 (revision, same `Document Control` rule as X3) rather than adding a contradicting ADR.

**Phase to address:** C4.

### Pitfall 19 (C5): Two resolvers of "Derived parent" with different visibility rules

**What goes wrong:** `Auth.checkTenancy` resolves a Derived parent among the plugin's own tables and the tables of its direct `dependsOn` plugins only (`Auth.ts:871-891`), accepts a tenant-stamped core table, refuses a Global parent, and detects cycles with an unscoped lookup (`declared.find(candidate.table === parentName)`, `Auth.ts:896-905`). `TenantScope.coverage` resolves the parent by name among already covered tables, with no plugin visibility, in a fixpoint loop (`TenantScope.ts:114-140`) and reports `skipped` for the rest. A catalogue that "validates declarations and derives coverage" from one resolver changes at least one of: which declarations are refused (transitive `dependsOn` accepted or not; same table name in two plugins), which tables are covered (a Derived table whose parent is Keyed while `includeKeyed` is false is skipped by design, a Derived table on a `directory` core table when `includeDirectory` is false is skipped), and the order of `covered` (it is DDL order, a documented contract in `CoreTables.ts` header).

**Consequences:** An RLS coverage regression is silent: a table that is not covered has no policy, nothing fails on SQLite (`enableRls` is a no-op off Postgres), and the leak only shows as a cross-tenant read. This is the highest-severity outcome of the milestone.

**How to avoid:**
1. Pin first, both behaviours, from the real function outputs: a generated matrix of declarations (partitioned, keyed, derived chains of depth 1-3, derived on a core stamped table, derived on a directory table, derived on a Global parent, orphan parent, cross-plugin parent with and without `dependsOn`, transitive `dependsOn`, same table name in two plugins, cycles of length 2 and 3) x options (`includeKeyed`, `includeDirectory`) recorded as literal `coverage()` output (covered list in order, skipped list with reasons) and literal `TenancyDeclarationInvalid` causes and messages. The catalogue must reproduce every row byte for byte, or each difference is a named, user-approved change.
2. A census over the real composition: build `Auth.make` with every first-party plugin, and assert the covered table list equals a committed literal (so a table dropped from coverage fails a test; today nothing checks the total). C2 changes this list (it deletes three tables), so land C2 first or write the literal after it.
3. Keep `TenantScope.postgres.test.ts` and the BDD tenant steps running on Postgres, and confirm in CI.
4. Keep the sql/core dependency direction: `core -> sql` stays, so the catalogue cannot return core's `TenancyDeclarationInvalid` (`Data.TaggedError("Auth/TenancyDeclarationInvalid")`, with `pluginId`, `table`, `cause`, `message`). It returns plain data and `Auth.make` maps it to the same tagged error with the same field values; `pnpm check:error-tags` and `pnpm circular` (counts type-only imports) gate this.

**Warning signs:** a catalogue test that builds its own tiny plugin list instead of the real one; "skipped" counts changing in a log line; `Auth.make` still containing a loop over `declared`.

**Phase to address:** C5 (pin matrix and census plans before moving a line).

### Pitfall 20 (C6): "Rotation to deliver" returned as a value loses the rotation on every failure path

**What goes wrong:** `Resolution.make` delivers the rotation at verify time (`scope.deliver(...)` inside `verified`, `Resolution.ts:~118`), "before any later failure (a resolver outage) can lose it" (upstream-hardening ticket 01, PIL-005). `httpScope` registers a pre-response handler so the rotated secret is delivered on typed-error responses too. A one-call API that returns `{ principal, session, user, rotation }` only on success delivers nothing when the principal resolver fails, the tier refuses, or a later carrier throws, and the client is logged out once `rotationGrace` passes (the bug fixed in RRS-005).

**How to avoid:** Keep the scope sink as the delivery channel. The one-call function adds user facts and the rendered rotation for the collecting scope (web), it does not replace `scope.deliver` for HTTP. Write the red test first: a verify that rotates followed by a failing resolver (`StoreUnavailable`), asserting the rotation is delivered (HTTP) / collected (framework call). This test must stay green against the new implementation.

**Phase to address:** C6.

### Pitfall 21 (C6): The two copies of delivery are not equal, and one carries a security rule the other lacks

**What goes wrong:** The "rotation delivery rules duplicated in web" (web `Session.ts:~117-131`) and `Scopes.ts` `rotationDelivery` both map `carrier === "impersonation" ? "impersonation" : "session"` and render through `SessionCookie.render`. They are not identical. Web keeps only the rotation whose `session.id` equals the resolved session (comment: "a planted ordinary session's rotation in the impersonation cookie is collected but dropped"). The HTTP path registers every rotation `verified` sees, including one from an impersonation-cookie session that is later rejected by the `actingAs` filter (the filter runs after `verified`, `Resolution.ts` `viaSession`), then writes the cookie unless the response already carries that name. Unifying them by lifting the web rule into the shared code changes the HTTP path (a planted rotation stops being delivered); lifting the HTTP rule into web re-opens what web's filter closed.

**How to avoid:** Establish the facts before choosing: a red test per path with a planted ordinary session in the impersonation cookie. Decide the rule once (the web filter is the stricter and probably intended one), record it in ADR-EA-042 (revision, not a new ADR; the v1.0 plan kept it untouched, this is the explicit revision) and a `Migration:`-free changeset if observable. Cookie rendering uses `SessionCookieConfig` from the runtime and `Clock` for `Max-Age`; the one-call function renders once, in the same place for both.

**Phase to address:** C6.

### Pitfall 22 (C6): The web user lookup has three different semantics, and the current one may be a latent defect

**What goes wrong:** (1) `PrincipalResolverWithUserFactsLive` (`PrincipalResolver.ts:62-80`): a missing user resolves as unverified (`UserNotFound` -> `emailVerified: false`), a store outage propagates. (2) Web's decorator: `users.findById(...).pipe(Effect.option)` (`Session.ts:~110`) turns every failure, including `StoreUnavailable`, into `None`, and `None` returns `undefined` ("the session's user is gone"). The doc comment above it says a store outage propagates; this code path does not do that for the user lookup. A real outage on `Users` therefore looks like "signed out" in a Server Component. (3) `Effect.all(..., { concurrency: "unbounded" })` runs the lookup beside principal resolution (RSC-007): doing it sequentially adds a round trip to every render.

**Consequences:** A "behaviour-preserving" one-call that keeps `Effect.option` preserves a defect; one that propagates the outage changes behaviour (a rendered page becomes an error) and needs a changeset and a spec edit. Adding `Users` to `Credentials.make`'s requirement `R` widens it for Path A, `@awthaq/qadi`'s `SubjectExtractor` and `AuthHost` typing.

**How to avoid:** Red test first for the outage (a faulty `Users` layer): record what web does today (my reading says `undefined`; confirm by running). Then decide explicitly: propagate (correct per BEH-EA-185) with a changeset, or keep and amend the comment and spec. Keep the user lookup concurrent with principal resolution and outside the single-flight memo (the memo is for `verify`, `Resolution.ts` `once`). Make "optional user facts" a separate entry point or an option, not a widening of `make`'s `R`. An application override of `PrincipalResolver` must still be honoured (the web file's header cites it).

**Phase to address:** C6.

### Pitfall 23 (C6): The type pins are checked by `tsc`, not by vitest

**What goes wrong:** `packages/server/test/CredentialsSurface.test.ts` freezes all 12 exported types with type-level equality (`Resolved`, `Rotation`, `Scope`, `Presented`, ...), "checked by `tsc -p tsconfig.test.json`" (header lines 1-4). `vitest run` does not type-check, so a changed `Resolved`/`Rotation` shape passes `pnpm test` and fails only `pnpm typecheck`/`tsc -b`. A one-call API necessarily touches `Resolved` (adds user facts) or `Rotation` (adds the rendered cookie); each pin edit is an intended contract change. The v1.0 retrospective lesson stands: "a type-level pin must be checked by the project that actually compiles it, and Effect language-service diagnostics need their own suppression".

**How to avoid:** Edit a pin only in a plan that says so, with a recorded mutation (change the type, see the pin fail, restore from a byte copy). Run `tsc -b` and the `tsconfig.test.json` project in every plan's verify step, not only at phase end. Additive new exports go in as new names beside the frozen 12 (the facade stays explicit named re-exports, 30 names), and the runtime-name pin must be extended in the same commit.

**Phase to address:** C6.

### Pitfall 24 (cross-cutting, all SQL candidates): A local green is not a Postgres green

**What goes wrong:** Collation (C1), advisory locks and deadlocks (C2, C3), row locks (C3), RLS (C5), migrations (C2) behave differently or not at all on SQLite and memory. `scripts/test-pg.sh` starts `postgres:16-alpine`, which has no `en_US.utf8`, so even the local Postgres run hides collation drift; CI uses `postgres:16` Debian. Docker was not running during this research.

**How to avoid:** Make each SQL-touching candidate its own PR/branch so CI exercises it before the next candidate builds on it (recorded "not run locally" in the phase report when it applies); change `test-pg.sh` to default to `postgres:16` (Debian) or document `AWTHAQ_POSTGRES_URL` against a Debian image for C1; record the CI run id like the v1.0 confirmation (`v1.0-FOLLOWUP.md` "CI confirmation"). Full-suite Postgres runs need a fresh container each time or rely on the `TestSql` schema release (`92cc5fa1`); two vitest processes against one database collide on worker-keyed schema names (known open).

**Phase to address:** every SQL candidate; the roadmap should place a "Postgres confirmation" success criterion on C1, C2, C3 and C5.

## Moderate Pitfalls

### Pitfall 25 (cross-cutting): Cross-package tests run against built `lib/`

`packages/*/package.json` resolves `@awthaq/*` to `lib/` for cross-package imports, and `lib/` is gitignored. After editing `ports`/`sql`/`organization`/`server`, a vitest run in a consumer package can pass against stale code. Run `tsc -b` before every cross-package test run, not only before the typecheck gate (v1.0 lesson). Most relevant to C1, C2, C5, C6.

### Pitfall 26 (cross-cutting): `pnpm spec:verify:strict` checks more than traceability

It fails on a cited path that no longer exists (deleting a test file, e.g. `packages/organization/test/DomainClaims.test.ts`, `packages/saml/test/SamlDomainClaims.test.ts`, `packages/server/test/Credentials.test.ts` cited in `spec/traceability.md`), a Document Control `Revision` that does not match the newest Change History entry, gaps in BEH ids, ports inventory vs `packages/ports/src/index.ts`. Per candidate: list the spec files touched, bump Revision and Change History together, take the lowest free BEH/ADR number at landing time, grep `spec/traceability.md` for a test path before renaming or deleting it. ADRs touched this milestone: ADR-EA-040 (C2, C3), 041 (C3 lock-order rule, C1 collation), 042 (C6), 054 (C4), 004 (C5: no DDL in the catalogue).

### Pitfall 27 (cross-cutting): Changesets are one `fixed` group and breaking removals need a `Migration:` line

One changeset per candidate in the commit that changes the export surface; pre-1.0 removals are `minor`. Candidates that remove exports: C2 (DomainClaims/record fields), C1 (declaration API additions to `RecordsContract`), C6 (if `PrincipalResolverWithUserFactsLive` or web internals change), C4 (new `@awthaq/test` export is additive). Do not stage `packages/*/package.json` while `package-smoke` runs; stage explicit paths; never `.reports/`, `.claude/`, `.scratch/`.

### Pitfall 28 (cross-cutting): Coverage floors and knip after a deduplication

`pnpm coverage` has global and per-package floors; deleting well-tested duplicates and adding defensive branches that no test reaches drops them. Write each new module test-first so branches exist only where a test reaches. knip is not clean at baseline (3 unlisted deps in `packages/sql/test/fixtures/readme-quickstart.ts`, `.reports/`, untracked `.claude/`); record the baseline before the first phase and gate on "no new entries". Exports reachable through `export * as X` are not flagged by knip, so grep for dead exports yourself (old `findByDomain`, `domainsOf`, `requireActive` copies).

### Pitfall 29 (C1/C4): Timing flakes and the Postgres budget

Known open from v1.0: the `TenantMiddleware` pair (not reproduced), load victims `ScimAtomicity A1/A8`, `ConnectionLifecyclePins` "a failed create holds no claim", admin `endEpisode [race]`. Any new race test (C3) or recorder test (C4) is a new flake candidate on the same machine. A race case must assert counts, never timing; use the widening-stride pattern (`0b1e3141`) instead of a yield count for interruption; never read straight after `TestClock.adjust` when the effect is real I/O (`c5cee7ff`). Acceptance for each new Postgres case: three consecutive green full-parallel runs.

### Pitfall 30 (C3): Test double of a race is a race test of the wrong thing

A `race` case with `CONCURRENCY` callers that all do the same write does not reproduce a delete-vs-write race. The case must interleave two different operations (write vs delete, write vs suspend), and must force the interleaving deterministically rather than hope: hold the delete's transaction open on a barrier (`Rendezvous.ts` exists in `packages/test/src`) after the first lock, then start the child write. The red case from F-04-01 (deletion-vs-create) is the model.

### Pitfall 31 (C5): Catalogue must not become a schema

ADR-EA-004: no column types or DDL in the catalogue (`CoreTables.ts` header). Derived tenancy carries `parent`, `via`, `parentKey` (identifier strings validated by the `IDENTIFIER` regex); a catalogue that starts holding column lists or types drifts from migrations, and the existing guard (`CoreTables.test.ts`) compares names to what migrations create. Keep validation of identifiers where it is observable (same causes, same messages).

## Minor Pitfalls

### Pitfall 32: `RecordsBoundary` scans names, not intent
`packages/organization/test/RecordsBoundary.test.ts` rejects any other package importing a name matching `/\w*Records$/` from `@awthaq/organization` or `@awthaq/organization/records`. A new exposed gate or index module must not end in `Records`.

### Pitfall 33: `examples/plugin-template` and `docs/plugin-authoring.md` are tested documentation
C1 (a new required verdict in `RecordsContract`), C3 (a gate a plugin's own records may call) and C4 (the recorder as the recommended capture) change recommended patterns. Both must change in the same phase.

### Pitfall 34: Old pins named "never edited" will be tempting to edit
`RecordOrderPins.test.ts` (saml, scim, webhooks, organization), `ConnectionLifecyclePins`, `KeysetPins`, the `schema.sqlite.json` snapshot (C2 must edit it, deliberately), `CredentialsSurface.test.ts` (C6 may edit it, deliberately). Every edit of an oracle is its own commit with its own reason; a pin edited inside the plan that changes behaviour proves nothing.

### Pitfall 35: Review fixes bypass the plan gates
The one v1.0 regression came from a review fix (a red `tsc -b`). Run the full plan gate list (`tsc -b`, `pnpm test`, `pnpm test:bdd`, `pnpm circular`, `pnpm spec:verify:strict`, `pnpm check:error-tags`, `pnpm check:transactions`, `pnpm coverage`, `pnpm knip` against baseline, `pnpm test:pg` for SQL) after review fixes too.

### Pitfall 36: Commit and process conventions
Commit messages follow `IMPLEMENTING.md` (boxed explanation and the `Co-Authored-By` footer from the attribution rule); `IMPLEMENTING.md` still names stale paths; follow the conventions, not the paths. Orchestrator-only requirement and phase bookkeeping; executors stage explicit paths.

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Add `COLLATE "C"` to make order equal | memory and SQL agree on any string | `COLLATE` rejected by SQLite (needs a dialect branch), index unusable unless the index uses the same collation, contradicts the user's lock-out | Never without the user lifting the lock-out |
| Keep the per-protocol domain tables "for now" and write both | no migration risk | two indexes forever, the exact problem C2 closes | Only as an explicit stage with a dated removal plan; not as the end state |
| Gate by `directory.findActive` before the write (status quo) | no new lock | TOCTOU orphan rows, the race C3 exists to close | Never as the primitive's guarantee (ADR-EA-041 decision 9) |
| Recorder as a background fiber with a polled `Ref` | smallest code | flaky under load, same class as the reproduced bug | Never for a shared recorder; per-test throwaway only |
| Move rotation delivery into the success value | one API | lost rotation on every failure path | Never |
| Edit a pin to match the refactor | green quickly | the oracle stops being an oracle | Never in the same plan as the behaviour change |
| Adopt all 58 capture sites mechanically | big deletion count | bus tests lose the property they test | Never; classify first |

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| Postgres advisory locks | Taking a new "organization" lock first | Own scope lock first, organization row lock last; one rule written in ADR-EA-041 |
| Postgres row locks | `FOR KEY SHARE` for a suspension-sensitive gate | `FOR SHARE` with the liveness predicate in the same statement |
| Postgres `en_US.utf8` | Asserting exact order for non-canonical text ids | Self-consistency for non-canonical, exact order for canonical; run on Debian `postgres:16` |
| SQLite | Treating it as proof of a race fix | It serialises writers; use memory for semantics, Postgres for races |
| `AuthEvents` `PubSub.dropping` | Subscribing late or consuming lazily | Subscribe at build time, deterministic reads, assert `droppedCount` is zero |
| `Layer` memoisation | Building the host's `AuthEvents` twice | One composition provides both host and recorder |
| Migration ledger (`@awthaq/saml` after `@awthaq/organization`) | Dropping a table in the wrong package or before its backfill | Each package drops its own table in a later migration, after an idempotent re-backfill and a verifying query |
| `Auth.make` link-time errors | Returning an `Effect` failure where a sync throw was | Same tag, fields and message; catalogue returns data, `Auth.make` throws |
| `@awthaq/web` and `@awthaq/next` | Changing `Session` shape (`principal, user, session, rotated`) | Keep the 4-field shape (RSC-005); `@awthaq/next` wraps `React.cache(resolveSessionCookies)` and the cache key is the cookie header |

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Gate row lock on every child write | every member add contends on one hot organization row | `FOR SHARE` is shared (readers do not block each other); only suspend/delete wait; measure the member-add path before/after | Organizations with high concurrent invite/accept traffic; low risk at administrative write rates (ADR-EA-041 consequences) |
| `COLLATE "C"` on an indexed text column | seq scan plus sort instead of index scan | do not add; or build the index with the same collation | Large tables (devices, deliveries) |
| Domain lookup through a join of claim and connection tables | an extra join on every sign-in discovery | index on `(domain, protocol)` (the same one that enforces uniqueness in Pitfall 6); `Sso.discover` is a public rate-limited endpoint | Large multi-tenant installs |
| Sequential user lookup in the web `getSession` | one extra round trip per RSC render | keep it concurrent with principal resolution (RSC-007) | Every render |
| Recorder draining on read only | dropped events on long scenarios | continuous drain or periodic drain; assert no drops | Scenarios over 1024 events |

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| A Derived or Partitioned table falls out of RLS coverage during the catalogue move | cross-tenant read, silent on SQLite | Pitfall 19 matrix and census, Postgres confirmation (High) |
| Dropping a domain route during C2 | an organization's SSO stops routing, or a domain routes to the wrong organization | re-backfill and verification query in the migration; unique `(domain, protocol)` (High) |
| Weakening the planted-rotation filter in C6 | an attacker-planted cookie causes a rotated secret to be written for another carrier | decide the rule explicitly and test both paths (Medium) |
| Gate leaks existence of an organization | different errors for missing vs suspended | one refusal answer (MTI-009, `OrganizationNotFound`) (Medium) |
| Recorder retains secrets | event payloads may carry identifiers; mail bodies carry tokens | failure text names tag and counts only, never recipient or data (EOTS-010, as `TestMailbox`) (Low) |
| `Sso.discover` oracle | domain existence disclosure | keep the per-source rate limit and uniform `SsoNotFound` (Medium) |

## UX Pitfalls

Not applicable to this milestone (no end-user surface). The developer-experience equivalent: a failure message that names a table or tag but not the declaration that produced it. Keep `TenancyDeclarationInvalid`'s `pluginId`/`table`/`cause` and the recorder's "template, position, count" style.

## "Looks Done But Isn't" Checklist

- [ ] **C1 order declaration:** every `ORDER BY` in `packages/*/src` is either derived from a declaration or exempt with a reason; verify by the census table and a grep that finds no hand-spelled `ORDER BY "createdAt"` left in a records module.
- [ ] **C1 contract enforcement:** an undeclared order fails the records contract; verify with a recorded mutation (remove one declaration, see a red compile or case), and `examples/plugin-template` still builds.
- [ ] **C1 Postgres:** non-canonical `kid` and domain cases pass on Debian `postgres:16` in CI.
- [ ] **C2 migration:** a populated database migrated from the pre-drop schema routes the same domains on SQLite and Postgres; the tables are gone from `schema.sqlite.json`, `Organization.ts`, `Saml.ts` and `AuthComposition.test.ts`.
- [ ] **C2 uniqueness:** same-organization duplicate domain refused on all three adapters; `Sso.discover` deterministic.
- [ ] **C2 locks:** the opposite-order two-organization race and the update-vs-remove race from v1.0 still pass unedited; `organization_domain_claim:org:*` key unchanged.
- [ ] **C3 red race:** the delete-vs-member-add and delete-vs-team-create races were red before the gate and green after; suspend-vs-write has its own case; zero `StoreUnavailable`.
- [ ] **C3 exemptions:** cascade deletes, removals and erasure are exempt with reasons.
- [ ] **C4 races:** the two recorder races have red-before/green-after mutation records; AdminWorld's five scenarios pass unedited; `droppedCount` is zero.
- [ ] **C4 site table:** each of the 58 sites classified; a guard fails on a new hand-written capture.
- [ ] **C5 matrix:** the generated declaration matrix reproduces `coverage()` output and error messages byte for byte; real-composition covered list asserted as a literal; `Auth.make` no longer contains a tenancy loop.
- [ ] **C6 failure paths:** a rotation followed by a failing resolver is still delivered; outage on `Users` has a decided, tested answer; the 12 type pins were edited only where intended and `tsc -b` plus the test tsconfig are green.
- [ ] **All:** `tsc -b` before every cross-package test run; `pnpm check` equivalent green; changeset with `Migration:` where breaking; spec Revision and Change History bumped together; CI run id recorded for Postgres.

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Collation drift found in CI (C1) | LOW | Mark the key collation-defined (self-consistency) in the declaration, adjust the contract case, record in the BEH revision |
| Deadlock found after the gate lands (C3) | MEDIUM | Revert the gate placement commit; reorder so the organization row is last; the Postgres race test is the regression |
| Migration dropped a route (C2) | HIGH | Forward-only ledger: add a repair migration restoring from the claim or owner rows plus connection rows; this is why the verifying query must fail the migration before the drop |
| RLS coverage dropped a table (C5) | HIGH | Restore from the census literal; consider a security note in the changeset; re-run `enableRls` after the fix |
| Recorder flakes under load (C4) | LOW-MEDIUM | Switch the failing site to `settle`/`waitFor`; do not raise a timeout without recording it as the v1.0 `e97770f4` kind of judgement call |
| Lost rotation (C6) | MEDIUM | Restore delivery at verify time; the failing-resolver test is the guard |
| Edited oracle by mistake | LOW | Restore from git, redo the change; any plan whose diff touches an unedited pin fails review |

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| 1 non-canonical string collation | C1 pin plan | non-canonical `kid`/domain cases on Debian `postgres:16` in CI; BEH revision records the contract |
| 2 domain `ORDER BY` collation (UNVERIFIED) | C1 measurement | one measured result recorded; feeds C2 |
| 3 OFFSET to keyset | C1 decision plan | no request schema with `offset` changed; golden cursor test unedited |
| 4 tie-break per listing, contract enforcement | C1 census and enforcement plans | census table; recorded mutation on the contract; template and docs updated |
| 5 sub-millisecond premise | C1 | shared case builder runs per listing |
| 6 lost uniqueness | C2 red-test plan | same-org duplicate refused on 3 adapters; unique index migration with pre-check |
| 7 migration order and backfill | C2 | populated pre-drop migration test on both dialects; declarations removed |
| 8 memory twin dependency | C2 design plan | one `Ref` per record store kept; ADR-EA-040 revision |
| 9 two orders (answer vs locks) | C2 pin plan | input-order refusal pin; opposite-order Postgres race unedited |
| 10 C2/C3 collision on the lifecycle | roadmap ordering | C2 before C3 |
| 11 lock order | C3 red-test plan, ADR-EA-041 revision | delete/suspend vs every child write Postgres race, exact counts |
| 12 wrong row lock | C3 | suspend-vs-write case red under `KEY SHARE`, green under `SHARE` |
| 13 memory equivalence | C3 design | per-backend guarantee table in the ADR |
| 14 gate scope drift | C3 census plan | "gated today/after" table; exempt verdicts |
| 15 recorder lag/miss | C4 | two recorder races red-before/green-after; AdminWorld oracle unedited; 3 runs |
| 16 different bus | C4 | canary test; provided from one composition |
| 17 58 sites differ | C4 census plan | site table plus guard test |
| 18 real-time deadlines | C4 | injected-load acceptance; ADR-EA-054 revision |
| 19 two Derived resolvers | C5 pin and census plans | matrix literal; real-composition literal; Postgres confirmation; error tags unchanged |
| 20 rotation lost on failure | C6 red-test plan | failing-resolver delivery test |
| 21 delivery copies differ | C6 | per-path planted-session tests; ADR-EA-042 revision |
| 22 user lookup semantics | C6 red-test plan | outage test with a decided answer; requirement `R` unchanged for Path A |
| 23 type pins | C6 | `tsc -b` and test tsconfig in every plan; recorded mutations |
| 24 local green is not Postgres green | C1, C2, C3, C5 | CI run id recorded; `test-pg.sh` default image decision |
| 25-28 cross-cutting gates | all | gate list per plan; baseline recorded before the first phase |
| 29-30 flakes and race design | C3, C4 | counts not timing; barrier-driven interleaving; 3 consecutive runs |

Suggested ordering implied by the pitfalls (the roadmap owns the final call): baseline and Debian-Postgres decision first; C2 before C3 (Pitfall 10) and before C5's real-composition literal (Pitfall 19); C2 before C1's unpaged-list adoption for the domain reads (Pitfalls 2, 8) or C1 explicitly excludes them; C4 and C6 are independent of the rest and of each other and can run in any order or parallel.

Research flags: C3 needs a measurement plan before design (the premise is from code reading); C6 needs a measurement plan (the premise is from code reading) and a user decision on the user-lookup outage semantics and the planted-rotation rule; C1 needs the domain-collation measurement (Pitfall 2) and the `COLLATE "C"` spec reconciliation; C5 and C4 follow established patterns once the pin matrix and the site table exist.

## Sources

- `/Users/mohammadalmechkor/Projects/Perso/awthaq/.planning/PROJECT.md`, `.planning/milestones/v1.0-FOLLOWUP.md`, `.planning/RETROSPECTIVE.md` (HIGH, project records).
- Code read (HIGH for what the code does, not run): `packages/ports/src/Keyset.ts`, `packages/sql/src/KeysetSql.ts`, `packages/sql/src/SqlStore.ts`, `packages/sql/src/StoreFailure.ts`, `packages/sql/src/TenantScope.ts`, `packages/sql/src/CoreTables.ts`, `packages/core/src/Auth.ts` (`checkTenancy`), `packages/core/src/AuthEvents.ts`, `packages/organization/src/DomainClaims.ts`, `OrganizationConnectionLifecycle.ts`, `OrganizationDirectory.ts`, `OrganizationMigrations.ts`, `ConnectionRecords.ts`, `packages/saml/src/Saml.ts`, `SamlRecords.ts`, `packages/jwt/src/SigningKeyRecords.ts`, `packages/webhooks/src/WebhookRecords.ts`, `packages/test/src/TestMailbox.ts`, `RecordsContract.ts`, `features/step-definitions/shared/EventCapture.ts`, `packages/server/src/Credentials.ts` and `internal/{Resolution,Scopes,PrincipalResolver,SessionCookie}.ts`, `packages/web/src/Session.ts`, `packages/server/test/CredentialsSurface.test.ts`, `scripts/test-pg.sh`, `.github/workflows/check.yml`.
- `spec/decisions/041-domain-store-ports.md` (decision 9), `054-test-observation-off-the-ports.md`, `spec/behaviors/05-persistence-stratum.md:116` (collation and precision).
- PostgreSQL row-level lock conflict table (`FOR KEY SHARE` conflicts only with `FOR UPDATE`; `FOR SHARE` conflicts with `FOR NO KEY UPDATE`; a non-key `UPDATE` takes `FOR NO KEY UPDATE`), from my own knowledge of the documented explicit-locking rules, not re-fetched this session (HIGH, standard documentation; confirm in the C3 red test).
- Carried over from the v1.0 research file: cross-cutting gate facts (lib staleness, knip baseline, spec verify checks, changeset group, coverage floors).

---
*Pitfalls research for: awthaq v1.1 Architecture Deepening, batch 4*
*Researched: 2026-12-01*

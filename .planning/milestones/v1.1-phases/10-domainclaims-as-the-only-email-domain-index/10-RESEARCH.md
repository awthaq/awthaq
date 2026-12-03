# Phase 10: DomainClaims as the only email-domain index - Research

**Researched:** 2026-12-02
**Domain:** Effect 4 / SQL records stores, plugin migration ledgers, advisory-lock transactions, cross-plugin exposed services (this monorepo only; no new packages)
**Confidence:** HIGH on the in-repo inventory and migration mechanics; MEDIUM on cross-dialect SQL behaviour that was reasoned from docs rather than executed against both engines this session

## Summary

Phase 10 makes `organization_domain_claim` (plus its `organization_domain_owner` first-claim table) the single answer to "which connection owns this email domain". Today the same fact is stored three times: the claim table, `organization_oauth_connection_domain` (organization ledger) and `saml_connection_domain` (saml ledger). The per-protocol tables carry the only `UNIQUE(domain)`-per-protocol guarantee; the claim table's primary key is `(domain, connectionId)`, so once the per-protocol tables go, one organization could hold two connections of the same protocol on the same domain and `Sso` routing becomes non-deterministic. The phase therefore (1) adds `UNIQUE(domain, protocol)` to the claim table behind a failing pre-check, (2) refuses a same-organization same-protocol duplicate in `DomainClaims.claim` on all three adapters, (3) adds `routes(domain)` and `domainsOf(connectionId)` to the exposed `OrganizationConnectionLifecycle`, (4) removes `previous` from its `update`/`remove`, (5) makes `Sso` and the two connection stores read through the lifecycle, and (6) drops both per-protocol tables, each after an idempotent re-backfill and a verification query.

Every caller-visible answer must stay byte-identical (DOM-04). The existing pins (`ConnectionLifecyclePins`, `SamlLifecyclePins`, `SamlDomainClaims`, `OrganizationConnectionLifecycle`, `Sso`, `RecordOrderPins`) already hold those answers; the red tests go first and no pin changes. One real conflict was found: the Postgres update-vs-remove race test asserts on the table being dropped (see Open Question 1).

All provider/seam steps were skipped on purpose: the phase installs no packages and every question is answered from this repository (see Package Legitimacy Audit and Environment Availability). Baselines were run this session and are green: `vitest run packages/organization packages/saml packages/scim` gave 74 files passed, 4 skipped, 1627 tests passed, 13 skipped; `pnpm spec:verify:strict` gave `PASS: 32   FAIL: 0   SKIP: 0`.

**Primary recommendation:** Land it as red-pins-first, then four code plans in this order: claim table + `claim` dup check + unique-index migration (organization ledger), lifecycle read side + `previous` removal, stores/`Sso` switched to the read side, then the two drop migrations and the records strip; spec/changeset/snapshots ride with the plan that changes them.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### Migrations and data
- One release: the `UNIQUE(domain, protocol)` migration on the claim table first, then each plugin's own ledger re-backfills, verifies and drops its domain table in this phase; no expand/contract window — **Reversibility:** one-way — the drops are persisted schema changes in two plugin ledgers; acceptable because the project is pre-1.0 and unpublished, so no deployment needs a transition window
- When the `UNIQUE(domain, protocol)` pre-check finds existing duplicates, the migration fails and names the conflicting domain, protocol and connection ids; nothing is deleted automatically, the operator decides which connection keeps the route — **Reversibility:** one-way — a data migration; an auto-dedupe would destroy routes irrecoverably

#### Read side on the exposed lifecycle
- `OrganizationConnectionLifecycle` gains `routes(domain)` returning `{ connectionId, organizationId, protocol }` (at most one per protocol, guaranteed by the unique constraint) and `domainsOf(connectionId)` returning the connection's domains ascending; `Sso` applies `preferred` and `discoverAll` on top — **Reversibility:** costly — exposed plugin interface (ADR-EA-040) consumed across the organization/saml boundary
- Stored claim protocol values stay as they are (`"oauth"`, `"saml"`) and `SsoProtocol` stays `"saml" | "oidc"`; the read side returns stored values and `Sso` maps `"oauth"` to `"oidc"` at its own boundary; no data rewrite — **Reversibility:** costly — `DomainClaims` documents the stored vocabulary and plugins name their own protocol
- The caller-supplied `previous` argument on the lifecycle's `update`/`remove` is removed; the lifecycle reads the current domains itself through `domainsOf`; breaking export, shipped with a changeset carrying a `Migration:` line — **Reversibility:** costly — exported signature used by `OrganizationConnections.ts:573` and `SamlConnections.ts:507`

#### Decided autonomously
- [Tests] Q: "Where does the red duplicate test live?" → Selected: "A DomainClaims records-contract case run on memory, SQLite and Postgres, committed red before the migration" — test layout only
- [Tests] Q: "Where do the ConnectionDomainTaken / SamlDomainTaken cases go once the per-protocol tables are gone?" → Selected: "Into the lifecycle suite, answers byte-identical" — test layout; the answers are pinned by DOM-04
- [Tests] Q: "How is 'Sso does not read claims directly' kept?" → Selected: "Extend packages/organization/test/RecordsBoundary.test.ts so packages/saml/src/Sso.ts imports neither DomainClaims nor organization records" — one assertion
- [Reads] Q: "How do connection reads get emailDomains?" → Selected: "Composed from the claim table inside the records read, no SQL view; domains sorted in JS" — no persisted object is created, a view can still be added later
- [Reads] Q: "Does discovery take the claim lock?" → Selected: "No, as today; only claim and release lock" — matches current behaviour
- [Ordering] Q: "How are domains ordered?" → Selected: "JS sort, following the COLLATE 'C' lock-out decided 2026-12-01" — follows a locked decision
- [Migrations] Q: "How are the re-backfills written?" → Selected: "INSERT ... ON CONFLICT DO NOTHING (Postgres) / INSERT OR IGNORE (SQLite), so a re-run inserts nothing" — SQL inside one unshipped migration
- [Release] Q: "How is the CI Postgres confirmation recorded with no git remote?" → Selected: "CI confirmation open, plus a local Debian postgres:16 run via scripts/test-pg.sh, as Phase 8 did" — process note only

### Claude's Discretion
Plan split, file names, helper placement and test harness details, under the standing rule: the cleanest end state, complexity accepted.

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope

Out of scope (Phase Boundary): the live-organization write gate (Phase 11), the claim lock key and its place in the lock order (stays `organization_domain_claim:org:<id>`, byte-identical; the BASE-07 draft governs Phase 11), discovery of suspended organizations (unchanged, decided 2026-12-01), `COLLATE "C"` (locked out), DNS-verified domains, re-exporting `claim`/`release` at the organization root.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| DOM-01 | One claim table is the only email-domain index; `UNIQUE(domain, protocol)` with a failing pre-check; same-organization duplicate refused on memory, SQLite, Postgres | Sections "Migration design" (M1), "DomainClaims changes", "Validation Architecture" row DOM-01 |
| DOM-02 | Lifecycle gains a read side (`routes`, `domainsOf`); `Sso` routes through it; `previous` removed with a changeset | Sections "Lifecycle read side", "`previous` removal", "`Sso` routing" |
| DOM-03 | OIDC and SAML records stop storing domains; both domain tables dropped after idempotent re-backfill plus verification that fails the migration | Sections "Reader/writer inventory", "Migration design" (M2, M3) |
| DOM-04 | Every caller-visible answer unchanged | Section "DOM-04 answer map" |
| DOM-05 | Tenancy declarations, `schema.sqlite.json` snapshots, composition tests, BEH-EA-317/318, ADR-EA-023/040 follow | Section "Spec, docs, changesets, snapshots" |
</phase_requirements>

## Project Constraints (from AGENTS.md; there is no CLAUDE.md)

- Issues and specs live as local markdown under `.scratch/`; triage labels are the standard five (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`).
- Plugin authoring conventions: `docs/plugin-authoring.md`; template `examples/plugin-template/`. Its migration rules: "Append only. Never edit a migration that has shipped; add a new entry (BEH-EA-033 to 040)." and "Test with the real thing: `Migrations.run(Plugin.migrations)` against a database from `TestSql` ... never a hand-written `CREATE TABLE`." [VERIFIED: docs/plugin-authoring.md:142,146]
- Domain docs are `spec/` (`overview.md`, `decisions/`, `behaviors/`, `traceability.md`); no parallel `CONTEXT.md`/`docs/adr/`.
- Standing rules from the orchestrator: cleanest end state; pins and red tests commit before any `src` change; oracles stay unedited; each spec change bumps Revision and Change History together; each breaking export ships a changeset with a `Migration:` line; never touch the `dawa-*` containers on ports 55432/55433/5000/59000.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| "Which connection owns this domain" (index) | Database / Storage (`organization_domain_claim`) | API / Backend (`DomainClaims`) | One table answers it; the unique index is the backstop, `claim` under the org lock is the first line |
| First-claim atomicity across organizations | Database / Storage (`organization_domain_owner` PK) | API / Backend (`DomainClaims.claim`) | Unchanged; owner PK decides the cross-organization race |
| Same-org same-protocol duplicate refusal | API / Backend (`DomainClaims.claim`, under org lock) | Database / Storage (unique index backstop) | Lock serialises the check; index catches any writer that bypasses it |
| Read side `routes` / `domainsOf` | API / Backend (`OrganizationConnectionLifecycle`, exposed) | Database / Storage | ADR-EA-040: other plugins reach claims only through the lifecycle |
| Protocol vocabulary mapping `oauth` to `oidc` | API / Backend (`Sso`, saml package) | — | Decided: map at the consumer boundary, no data rewrite |
| Connection views' `emailDomains` | API / Backend (the two connection stores) | — | Stores compose domains from `lifecycle.domainsOf`; records stop owning domains |
| Migrations and drops | Database / Storage (two plugin ledgers) | — | Each ledger drops its own table; shared positional ledger ids (see Pitfall 5) |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| effect (+ `effect/sql`) | 4.1.2 | Services, Layers, `SqlClient`, `SqlSchema`, `Migrator` | Already the stack; no change [VERIFIED: summary of session reading of packages/*/src; repo-pinned] |
| vitest + `@effect/vitest` | 5 (vitest projects) | Test runner | Existing gates |
| `@awthaq/sql` `SqlStore.atomically` / `TenantScoped` | workspace | Transaction + `pg_advisory_xact_lock(hashtextextended(key,0))` and cross-tenant witnesses | The existing mechanism for `claim`; new reads reuse `TenantScoped.liftOn(sql, claimGrant)` |
| `@awthaq/test` `RecordsContract`, `TenantConformance`, `Rendezvous`, `TestEvents` | workspace | Records contract suite across memory/SQLite/Postgres, tenancy method classes, race rendezvous, event recorder | Where the red duplicate test lives (locked) |

### Supporting / Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `INSERT OR IGNORE` on SQLite plus `ON CONFLICT DO NOTHING` on Postgres (CONTEXT wording) | `ON CONFLICT DO NOTHING` (no target) on both | Portable, already used at `packages/organization/src/DomainClaims.ts:177` (`ON CONFLICT (domain) DO NOTHING`); no `onDialectOrElse` branch. SQLite parses an `INSERT ... SELECT ... ON CONFLICT` only when the SELECT carries `WHERE true` [CITED: sqlite.org/lang_upsert.html section 2.2]. Recommend the portable form; the SQLite spelling in CONTEXT is a "decided autonomously" item, so this is within discretion (flag in Assumptions A2) |
| A SQL view for `emailDomains` | JS composition in the stores | Locked: no view |

**Installation:** none. **Version verification:** not applicable; no package is added or upgraded.

## Package Legitimacy Audit

No external packages are installed by this phase. Nothing to audit.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| (none) | — | — | — | — | — | — |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Architecture Patterns

### System Architecture Diagram

```
 write path (create/update/remove)                    read path (sign-in routing)
 ---------------------------------                    ---------------------------
 OrganizationConnections / SamlConnections            POST /auth/sso/start {email|organizationId}
        |  (store: validate, prepare)                          |
        v                                                      v
 OrganizationConnectionLifecycle  <---- exposed (ADR-EA-040) ----+---- Sso (saml pkg)
   unit(): gate, liveness check                          lifecycle.routes(domain)
   under organization_domain_claim:org:<id>                 -> [{connectionId, organizationId, protocol "oauth"|"saml"}]
        |                                                   map "oauth" -> "oidc", apply preferred / discoverAll
        |  update/remove: lifecycle.domainsOf(connectionId)    then saml.get / oidc view for the login URL
        |  (read INSIDE the unit, before the claim)
        v
   DomainClaims.claim({organizationId, protocol, connectionId, domains})
        1. insert owner rows (sorted)     -- first claim atomic via owner PK
        2. foreign check, input order     -- DomainClaimTaken(first foreign domain)
        3. same-org same-protocol check   -- DomainClaimTaken(domain)           [NEW]
        4. delete own claim rows, insert  -- unique index (domain, protocol) = backstop [NEW]
        |
        v
   organization_domain_owner / organization_domain_claim   (the only domain tables)

 Stores no longer own domains:  ConnectionRecords / SamlRecords rows carry no emailDomains;
 the stores compose `emailDomains` for views from lifecycle.domainsOf (JS sort).
```

### Recommended Project Structure (no new files required)
```
packages/organization/src/
  DomainClaims.ts                    # + same-org dup check, unique-violation mapping, read ops (claimsFor/ownersOf), memory twin parity
  OrganizationConnectionLifecycle.ts # + routes, domainsOf; - previous
  OrganizationMigrations.ts          # + 2 migrations (unique index; drop oauth domain table)
  ConnectionRecords.ts               # - domain storage, takenDomain, findByEmailDomain
  OrganizationConnections.ts         # discover via lifecycle.routes; views via lifecycle.domainsOf
  Organization.ts                    # tables: - organization_oauth_connection_domain
packages/saml/src/
  Saml.ts                            # + 1 migration (re-backfill, verify, drop); tables: - saml_connection_domain; signIn domains
  SamlRecords.ts / SamlConnections.ts# strip domains; discover via lifecycle
  Sso.ts                             # route through lifecycle.routes
```

### Pattern 1: Idempotent re-backfill + verify + drop, in one migration
**What:** The saml ledger already has the template: `claim_saml_connection_domains` (`packages/saml/src/Saml.ts:340-363`). Its shape is: pre-check for clashes, `Defects.invariantViolation` on any, then `INSERT ... SELECT`, then owner rows with `WHERE NOT EXISTS`. It is NOT idempotent today (no conflict clause). The new drop migrations reuse the shape, add `ON CONFLICT DO NOTHING`, then a verification query, then `DROP TABLE`.
**Existing failure handling to copy (verbatim):**
```ts
if (clashes.length > 0) {
  return yield* Defects.invariantViolation(
    "saml.domainClaimClash",
    `awthaq/saml: these email domains are claimed by two organizations ...`,
  );
}
```
[VERIFIED: packages/saml/src/Saml.ts:352-357 region; quote above]. The Effect `Migrator` runs the whole pending batch in ONE transaction on both dialects, so a die in any migration rolls back every migration of that batch and nothing is dropped. [CITED: effect sql/Migrator.ts, read this session]

### Pattern 2: Cross-tenant read through a witness
The only existing cross-organization read in `DomainClaims` is `ownerOf(domain).pipe(TenantScoped.liftOn(sql, claimGrant))` [VERIFIED: packages/organization/src/DomainClaims.ts:178-180]:
```ts
const owner = yield* ownerOf(domain).pipe(TenantScoped.liftOn(sql, claimGrant));
```
`routes(domain)` and `domainsOf(connectionId)` are reads over `organization_domain_claim`, a `Table.keyed("organizationId")` table [VERIFIED: packages/organization/src/Organization.ts:131, `organization_domain_claim: AuthPlugin.Table.keyed("organizationId"),`], so both need a witness (`TenantScoped.crossTenant("...")` with `liftOn`, exactly like `claimGrant`). `TenantConformance` requires each new `DomainClaims` operation to be classified in `TableCase.methods` (typed `[K in keyof Shape]: MethodClass`), and its `covers` list must match the declared tables.

### Anti-Patterns to Avoid
- **Reading `previous` before the unit.** The caller reads it before taking the lock, so it can be stale; the lifecycle must read `domainsOf` inside the unit, before the claim (the header comment at `OrganizationConnectionLifecycle.ts:30` already says "`previous` (read by the caller before the unit) can be stale by the time it is restored").
- **Relying on the unique index alone.** On a violation the transaction is poisoned on Postgres; check first under the lock, map the index error only as a backstop.
- **Letting SQL order the domains.** `ORDER BY domain` on Postgres `en_US.utf8` is not JS code-unit order (BASE-06: `acme2.example` sorts before `acme-corp.example`); sort in JS.
- **Editing a shipped migration.** Append only.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Unique violation detection | string-matching in each store | `isUniqueViolation` in `@awthaq/sql` (handles `UniqueViolation` and "UNIQUE constraint failed" for SQLite and libSQL) | Already the repo's single spelling |
| Per-organization serialisation | a new lock | `SqlStore.atomically(sql, "organization_domain_claim:org:<id>")` | Key must stay byte-identical (out of scope to change) |
| Cross-tenant reads | raw SQL bypassing RLS | `TenantScoped.crossTenant` + `liftOn` | Tenancy conformance enforces witnesses |
| Migration failure | a custom error type | `Defects.invariantViolation(code, message)` | Existing precedent in both ledgers |
| Contract tests per adapter | three hand-written suites | `RecordsContract.suite` with a `DomainClaims` case | Locked decision; harness already runs memory, SQLite, Postgres |
| Ordering | collation tricks | `[...domains].sort()` in JS | Locked (`COLLATE "C"` is out) |

**Key insight:** every mechanism needed already exists; the work is deleting the second and third copies of the index without losing a guarantee the deleted tables silently provided (per-protocol uniqueness, deterministic discovery, the connection-delete cascade, the SAML trusted-email domain check).

## Runtime State Inventory

This is a schema-removal/migration phase. Categories answered explicitly:

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | Rows in `organization_oauth_connection_domain` (organization ledger) and `saml_connection_domain` (saml ledger); the claim rows already mirror them from the earlier phase-4 backfill, but connections created through a path that skipped the claim would not be mirrored | Data migration: idempotent re-backfill then verify then drop, in each ledger. Operator-facing: duplicate `(domain, protocol)` in the claim table fails the migration naming domain, protocol and connection ids |
| Live service config | None. No external service stores these domain strings (verified by reading; email domains live only in the two databases) | None |
| OS-registered state | None found (no scheduler/launchd/pm2 entries reference these tables or the strings) | None |
| Secrets/env vars | None. No env var or key name embeds the dropped table names | None |
| Build artifacts / installed packages | `schema.sqlite.json` snapshots for organization, saml and the real-composition literal (three snapshot files plus `Schema.lock.test.ts`), the `Organization.ts` `tables` coverage list, and `lib/` builds (the recorder and some tests read `@awthaq/*` from built `lib/`) | Regenerate snapshots with `vitest run --update` for exactly those suites and review the diff; rebuild `lib/` before cross-package tests |

## Common Pitfalls

### Pitfall 1: The ledger id shift
**What goes wrong:** Plugin ledgers share ONE table `awthaq_plugin_migrations` with global positional ids (`renumberMigrations`). Appending two migrations to the organization list shifts every later plugin's ids, which looks like drift on an already-migrated database.
**Why:** The v1.0 changelog documents this as accepted pre-1.0. **How to avoid:** say so in the changeset (`Migration:` note: run the migrations from a database at the previous release; ids are re-keyed). **Warning signs:** a "ledger drift" failure in a test that pre-seeds a ledger.

### Pitfall 2: Silent skip by `ON CONFLICT DO NOTHING`
**What goes wrong:** A target-less `DO NOTHING` also swallows a clash with the new `UNIQUE(domain, protocol)`, so a re-backfilled row that lost to a different connection is skipped silently and the route is lost when the table is dropped.
**How to avoid:** the verification query is mandatory and must check the exact tuple, not just the domain:
```sql
SELECT d.domain, d."connectionId" FROM <domain_table> d
JOIN <connection_table> c ON c.id = d."connectionId"
WHERE NOT EXISTS (SELECT 1 FROM organization_domain_claim x
  WHERE x.domain = d.domain AND x."connectionId" = d."connectionId"
    AND x.protocol = '<oauth|saml>' AND x."organizationId" = c."organizationId")
```
Any row means `Defects.invariantViolation(...)` naming domain and connection id; the whole batch rolls back.

### Pitfall 3: The first foreign domain must stay first in input order
`claim` loops `input.domains` in caller order for the foreign check [VERIFIED: DomainClaims.ts:178-183 region, `for (const domain of input.domains) {`] while inserting owner rows in `toSorted()` order. The new same-org check must run AFTER the foreign loop, in input order too, so a request mixing a foreign domain and a duplicate still names the foreign one (pinned by `SamlLifecyclePins` "a taken domain names the first foreign domain in input order").

### Pitfall 4: The Postgres race test references the dropped table
`packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts:239-263` asserts `domainRows` from `countRows("organization_oauth_connection_domain", ...)` with expected `domainRows: 0` [VERIFIED: lines 239-263]. After the drop the query errors. It cannot pass "unedited" literally; see Open Question 1.

### Pitfall 5: `SamlConnections.discover` and `OrganizationConnections.discover` parse the email differently
SAML splits on `@` with multi-`@` handling that differs from the OIDC parse (`SamlConnections.ts:488-496` vs `OrganizationConnections.ts:592-609`). Behaviour is currently per protocol; with one index, pin both current behaviours first, then choose one parse (recommend the last-`@` parse) and record it. Do not let it change silently.

### Pitfall 6: SAML `trustsEmail` reads the domain list
`emailTrustOf` (`Saml.ts:128`, call site `Saml.ts:~1119`) trusts an asserted address only inside the connection's `emailDomains`. When records stop carrying domains, `signIn` must fetch `lifecycle.domainsOf` (only when `trustsEmail`), or the trust check silently fails closed (users lose email trust) or open if defaulted to "any".

### Pitfall 7: Memory twin parity
`DomainClaims.layerMemory` holds one `Ref`; the dup check must filter its `kept` rows (rows of other connections) so the twin refuses exactly what SQL refuses. `RecordsContract` runs the same case on both; SQL-only behaviour will otherwise hide in Postgres.

### Pitfall 8: Same-connection re-claim
An update re-claims the connection's whole set. The dup check must exclude the claiming `connectionId` (its own old rows are deleted afterwards), or every update that keeps a domain would refuse itself.

## Code Examples

### M1: unique index with pre-check (organization ledger), shape only
```ts
{
  name: "unique_organization_domain_claim_domain_protocol",
  up: Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const dupes = yield* sql<{ readonly domain: string; readonly protocol: string; readonly ids: string }>`
      SELECT domain, protocol, COUNT(*) AS n
      FROM organization_domain_claim GROUP BY domain, protocol HAVING COUNT(*) > 1`;
    // then list the connection ids per duplicate (second query, ids sorted in JS), then:
    if (dupes.length > 0) return yield* Defects.invariantViolation("organization.domainClaimDuplicate", `...`);
    yield* sql`CREATE UNIQUE INDEX organization_domain_claim_domain_protocol ON organization_domain_claim(domain, protocol)`;
  }),
},
```
Precedent for `CREATE UNIQUE INDEX` as the unique-constraint form: `organization_membership_user_org` in the same file. [ASSUMED: exact index name; recommended]

### M2 / M3: re-backfill, verify, drop
```ts
yield* sql`INSERT INTO organization_domain_claim (domain, "connectionId", protocol, "organizationId")
           SELECT d.domain, d."connectionId", 'oauth', d."organizationId"
           FROM organization_oauth_connection_domain d WHERE true
           ON CONFLICT DO NOTHING`;           // SQLite needs WHERE true before ON CONFLICT
yield* sql`INSERT INTO organization_domain_owner (domain, "organizationId")
           SELECT DISTINCT x.domain, x."organizationId" FROM organization_domain_claim x WHERE true
           ON CONFLICT DO NOTHING`;
// verify (Pitfall 2 query) -> Defects.invariantViolation on any row
yield* sql`DROP TABLE organization_oauth_connection_domain`;
```
For saml (`M3`): the same with `'saml'` and the join to `saml_connection` for `organizationId`; keep the cross-organization clash pre-check from the existing template (`Saml.ts:340-357`) before the insert. Keep the drop order: organization first, then saml (organization migrations run before saml's; saml declares `dependsOn: [Organization.Organization]` [VERIFIED: packages/saml/src/Saml.ts:790, `dependsOn: [Organization.Organization],`]).

### `claim` additions (sketch)
```ts
// after the foreign-owner loop, before the delete:
for (const domain of input.domains) {
  const held = yield* holderOf(domain, input.protocol); // same org, same protocol, other connection
  if (Option.isSome(held) && held.value.connectionId !== input.connectionId) return yield* Effect.fail(taken(domain));
}
```
and `Effect.catchIf(isUniqueViolation, ...)` mapping to `DomainClaimTaken` as the backstop. `DomainClaimTaken` already carries `{ domain }` [VERIFIED: DomainClaims.ts:45-47, `export class DomainClaimTaken extends Data.TaggedError("DomainClaimTaken")<{ readonly domain: string; }> {}`], and the protocols map it to `ConnectionDomainTaken` / `SamlDomainTaken` unchanged.

## Reader and Writer Inventory (question 1)

| Table | Writers | Readers |
|-------|---------|---------|
| `organization_oauth_connection_domain` | `ConnectionRecords.ts` SQL create/update/replace (lines ~633-635), delete on update/remove (776), delete-by-organization (791); in-memory twin keeps `emailDomains` on the stored row | `ConnectionRecords.ts` `findByDomainQuery` JOIN (569-574), batch domain read (593), `findByEmailDomain` (322, 736); `OrganizationConnections.discover` (601); `OrganizationConnections.toView` |
| `saml_connection_domain` | `SamlRecords.ts` `claimDomains` insert (796), deletes on update (870) and remove (921), create (831) | `SamlRecords.ts` `findByDomain` JOIN (703, 901), `domainsOf` read ordered by domain (710); `SamlConnections.discover` (495); `emailTrustOf` consumer at `Saml.ts` sign-in |
| `organization_domain_claim`, `organization_domain_owner` | `DomainClaims.claim`/`release`/`releaseAllForOrganization` only (lines 168, 195, 208); lifecycle calls them | `DomainClaims.claim` (`ownerOf`); nothing else reads them today; the new read ops add the first reader outside `claim` |
| Declarations | `Organization.ts:129` (`organization_oauth_connection_domain`, remove), `Saml.ts:776` (`saml_connection_domain: AuthPlugin.Table.derived("saml_connection", "connectionId")`, remove) | Tenancy coverage lists, the three `schema.sqlite.json` snapshots |

All line numbers other than those quoted come from `grep -n` over the source this session.

## Lifecycle read side and `previous` removal (questions 5, 6)

- `previous` today: field of the `prepare` result for update (`OrganizationConnectionLifecycle.ts:84`) and a positional parameter of `remove` (`:153`); used by `reclaim` (`:198-210`, `domains: previous`) and by the `unit` compensation (`:281-318`). Callers: `OrganizationConnections.ts:537` (`previous: current.emailDomains`) and `:573`, `SamlConnections.ts:444` (`previous: current.emailDomains`) and `:507`. Test callers pass `previous` in `OrganizationConnectionLifecycle.test.ts` (lines 262, 288, 313, 339, 372, 406, 476, 719, 723) and `remove` with a positional domain list (593, 723).
- Recommended design: the lifecycle calls its own `domainsOf(connectionId)` inside `unit` (under the org lock, before `claim`) and uses that as the compensation set. Lock order is untouched: `domainsOf` takes no lock (discovery takes none, as today), and it runs after the existing gate and under the already-held claim lock.
- The memory-twin compensation (`unit`, memory only) is the only user of "restore previous"; production (SQL) releases claims instead (header comment `:19`). Reading inside the unit makes the memory restore exact rather than caller-stale.
- **Test fallout:** those test calls pass `previous` and a domain list as an argument; the Wave-0 task rewrites them to seed claims through `claimFor` and drop the argument. This is a signature change, so the lifecycle suite is edited in the same plan as the signature (it is not an oracle file; the pins are `ConnectionLifecyclePins`/`SamlLifecyclePins`, which call the stores, not the lifecycle).

## `Sso` routing today and after (question 5)

Today `Sso` calls `saml.discover(hint)` then `saml.get(connectionId)` (`Sso.ts:189-210`) and `oidc.discover(hint)` then `OrganizationConnections.parseProviderId` (`:218-232`); `discoverAll` orders `[samlFound, oidcFound]` or the reverse by `preferred` (`:238-246`); `discover` is `routes[0]`; `start` fails `SsoNotFound` on `None`. `SsoProtocol` is `"saml" | "oidc"` [VERIFIED: packages/saml/src/Sso.ts:32, `export type SsoProtocol = "saml" | "oidc";`].

After: the email leg becomes one `lifecycle.routes(domain)` call returning at most one route per protocol; map `"oauth"` to `"oidc"` and `"saml"` to `"saml"`; build `loginUrl` exactly as today (saml: `/auth/saml/login?connection=...` with the callback; oidc: `/oauth/<providerId>/authorize`, where `providerId` is built by the organization package's provider-id helper, so `Sso` imports `OrganizationConnections`, which it already does). The organization-id leg stays as is (`discover` by organization). `saml.get` on the SAML route keeps the "gone between lookup and read: nothing routes" catch (`SamlConnections/NotFound`). A stored protocol outside `{"oauth","saml"}` must be dropped, not thrown on (a plugin may add its own).

## DOM-04 answer map (question 4)

| Answer | Produced at | Pinned by |
|--------|-------------|-----------|
| `SamlDomainTaken{domain}` (first foreign domain, input order) | `DomainClaims.claim` -> lifecycle maps to the protocol's error; SAML store | `SamlLifecyclePins.test.ts` first test; `SamlDomainClaims.test.ts`; lifecycle suite |
| `SamlDomainAlreadyRouted{domain}` at the admin surface | `SamlAdmin.ts:238` | `SamlLifecyclePins.test.ts` first test |
| `ConnectionDomainTaken` | OIDC store via lifecycle | `SamlDomainClaims.test.ts` (second test), `OrganizationConnections.test.ts`, `ConnectionLifecyclePins.test.ts` |
| "a failed create holds no claim"; the owner re-claiming its own domain on another connection is still `SamlDomainTaken` | previously the per-protocol table's unique; after Phase 10 the new same-org check in `claim` | `SamlLifecyclePins.test.ts` last test (`"a failed create holds no claim"`); it must stay green with the answer coming from `claim` |
| Owner may route a domain over both protocols | unique key is `(domain, protocol)`, not `domain` | `SamlDomainClaims.test.ts` third test |
| Removal frees the domain; suspended organization may remove | `release` | `SamlLifecyclePins.test.ts`; lifecycle suite |
| `emailDomains` ascending on every read | JS sort in the stores | `contract/ConnectionRecords.ts:195` and `contract/SamlRecords.ts:271,438`; `RecordOrderPins.test.ts` (oracle) |
| `Sso.preferred` / `discoverAll` order, one uniform `SsoNotFound` | `Sso` | `Sso.test.ts` |
| Deleting an organization frees its domains | `releaseAllForOrganization`; `samlOrganizationDeletion` (`Saml.ts:724-743`) | `SamlOrganizationDeletion.test.ts` (calls `records.findByDomain`: see Open Question 3) |

## The memory twin and the duplicate test (question 7)

`RecordsContract.suite` verdict kinds are read, write, atomic with race, exempt. The red duplicate case belongs in `packages/organization/test/contract/DomainClaims.ts` as a `write` case (same organization, same protocol, two connection ids, the second refused with `DomainClaimTaken`, nothing changed) plus the "same connection re-claims its own set" and "different protocol allowed" counter-cases, and an `atomic` case with `RecordsContract.CONCURRENCY` same-org creates of one domain proving exactly one wins. Note the existing contract case `contract/ConnectionRecords.ts:180-190` ("race") counts `Success` outcomes of `records.create` with `emailDomains: ["contested.example"]` across organizations; that guarantee moves to the claim contract (the records no longer enforce it), so the ConnectionRecords case changes in the plan that strips domains from records. The libSQL adapter, if wired to the old suites, moves to the `DomainClaims` suite.

## Spec, docs, changesets, snapshots (question 8)

- **Spec (each bump Revision and Change History together, then `pnpm spec:verify:strict`):** `spec/behaviors/29-saml-sp.md` BEH-EA-317 (~270-293) and BEH-EA-318 (~299-341); `spec/decisions/023-enterprise-federation-packages.md` (Revision 1.5, paragraph 4 on the `Sso` dispatcher and `discover`); `spec/decisions/040` (the lifecycle's exposed surface now includes `routes` and `domainsOf`); `spec/models/09-sso.md` (line 65, "email domains unique to one organization across OIDC..."); `spec/models/10-saml.md` (Revision 1.2, line 63: `saml_connection` lists `emailDomains` as its own column); `spec/traceability.md` rows for `DomainClaims.test.ts`/`SamlDomainClaims.test.ts`/lifecycle/RecordsBoundary (add the new case names); `spec/behaviors/28-tenancy.md:171` mentions a connection removal freeing its domains (check wording only).
- **Doc comments:** `DomainClaims.ts` header lines 4 and 18 ("The per-protocol tables keep their own uniqueness as defence in depth." is removed), `SamlRecords.ts:12`.
- **Changesets (`.changeset/*`):** one for `@awthaq/organization` (breaking: `lifecycle.update`/`remove` lose `previous`; new `routes`/`domainsOf`; two migrations; `Migration:` line telling callers to drop the argument and read via `domainsOf`; note the shared-ledger id shift), one for `@awthaq/saml` (migration, `Sso` reads through the lifecycle, `SamlRecords` loses `findByDomain`/domain storage if that is exported). Check which of `ConnectionRecords`/`SamlRecords` members are public exports before deciding the bump level (`records.ts` sub-path export, `index.ts`).
- **Snapshots:** `schema.sqlite.json` for organization, saml and the real composition; update with `vitest run --update` on `Schema.lock.test.ts` per package and review: the claim table gains an index, two tables disappear.
- **Boundary test:** `RecordsBoundary.test.ts` already bans `*Records`/`DomainClaims` imports in `packages/*/src` outside organization, which already covers `Sso.ts`; add one explicit assertion naming `packages/saml/src/Sso.ts` (locked) so the rule survives a future relaxation of the generic scan.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Per-protocol domain tables with their own `UNIQUE(domain)` plus a mirrored claim table | One claim table with `UNIQUE(domain, protocol)` | Phase 10 | One index to reason about; the per-protocol uniqueness moves to the claim |
| Caller supplies `previous` to the lifecycle | Lifecycle reads its own current domains in the unit | Phase 10 | Removes a stale-read hazard |
| `Sso` asks each protocol plugin | `Sso` asks the lifecycle once | Phase 10 | Thinner dispatcher |

**Deprecated/outdated:** the header sentence "defence in depth" in `DomainClaims.ts:18`; `findByDomain`/`findByEmailDomain` on the records.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | The unique index name `organization_domain_claim_domain_protocol` | Code Examples | Cosmetic; changes the snapshot |
| A2 | Portable `ON CONFLICT DO NOTHING` (with `WHERE true`) is acceptable in place of CONTEXT's `INSERT OR IGNORE` on SQLite | Standard Stack | If the user wants the literal CONTEXT spelling, add an `onDialectOrElse` branch; functionally identical |
| A3 | Choosing the last-`@` email parse as the single behaviour | Pitfall 5 | The SAML and OIDC parses differ on multi-`@` inputs; one of them changes for those inputs. Needs a pin first and user confirmation |
| A4 | `domainsOf` should keep the `(connectionId)` signature with a cross-tenant witness (as locked) rather than `(organizationId, connectionId)` | Lifecycle read side | A tenant-scoped signature would need no witness; the locked decision wins, noted as an alternative |
| A5 | The Postgres ordering of `domain` today (`ORDER BY domain`) differs from JS code-unit order, so moving to a JS sort is an observable (deliberate) change on Postgres | Pitfalls | Decided in CONTEXT (JS sort); a changelog line is advisable |
| A6 | A stored protocol outside `{"oauth","saml"}` is ignored by `Sso` | `Sso` routing | A future plugin protocol would need a mapping entry |

## Open Questions

1. **The update-vs-remove Postgres race test asserts on `organization_oauth_connection_domain`.**
   - What we know: `OrganizationConnectionLifecycle.sql.test.ts:239-263` counts rows of that table (`domainRows`, expected `0`); CONTEXT says the v1.0 race tests "must pass unedited".
   - What's unclear: the table no longer exists after M2, so the literal file cannot pass.
   - Recommendation: remove only the `domainRows` key (the `claimRows` and `ownerRows` assertions already carry the "no claim left for a deleted connection" guarantee) as one explicit, reviewed oracle edit in its own commit with the reason in the message; keep every other assertion byte-identical. Ask the user to confirm this exception.
2. **"Composed from the claim table inside the records read" (CONTEXT) vs the stores composing.**
   - SAML records are in the saml package and may not read claim tables (ADR-EA-040, `RecordsBoundary`); for OIDC the memory records twin has no claim table to read.
   - Recommendation: compose in the two stores through `lifecycle.domainsOf`; records return rows without domains. Say so in the plan so the deviation is a conscious reading of the locked intent (no view, JS sort).
3. **Tests that call `records.findByDomain` (e.g. `SamlOrganizationDeletion.test.ts`, contract suites) reference an API that goes away.** They must be rewritten to assert through `lifecycle.routes` or `DomainClaims` (new read op) in the same plan that removes the method; list them in the plan (`grep -rn findByDomain\|findByEmailDomain packages/*/test`).
4. **Multi-`@` email parse (Pitfall 5)**: confirm which parse wins.
5. **Libsql/other adapters**: confirm whether a libSQL records adapter exists that needs the DomainClaims suite (summary reading says it should move; verify in the plan's Wave 0).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| node + pnpm | all gates | yes | repo-pinned | — |
| Docker (for `scripts/test-pg.sh`, Debian `postgres:16`, `--shm-size=1g`) | Postgres gate | yes (baseline Postgres run of 6 tests passed on port 55435 this session) | — | CI confirmation stays open |
| SQLite (`node:sqlite`) | SQLite gate | yes | — | — |

**Missing dependencies with no fallback:** none. Never touch the `dawa-*` containers on ports 55432/55433/5000/59000; use port 55435.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 5 projects + `@effect/vitest`; BDD via cucumber in `features/` |
| Config file | per-package vitest project (root workspace) |
| Quick run command | `pnpm exec vitest run packages/organization packages/saml packages/scim` (about 26 s here; 74 files, 1627 tests, green at baseline) |
| Postgres command | `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <file>` |
| Full suite command | `pnpm check` (includes `tsc -b`, tests, `pnpm spec:verify:strict`); also `pnpm test:bdd`, `pnpm circular`, `pnpm check:error-tags`, `pnpm check:transactions`, `pnpm coverage`, `pnpm knip` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| DOM-01 | Same-org same-protocol dup refused on memory, SQLite, Postgres; different protocol allowed; own re-claim allowed; one winner under `CONCURRENCY` | contract (`RecordsContract`) | `pnpm exec vitest run packages/organization/test/DomainClaims*.test.ts packages/organization/test/contract` plus Postgres command | Wave 0 (new case in `contract/DomainClaims.ts`, red first) |
| DOM-01 | Pre-check names domain, protocol, connection ids and rolls back; index present afterwards | migration test | `pnpm exec vitest run packages/organization/test/OrganizationMigrations*.test.ts` (new) | Wave 0 |
| DOM-02 | `routes` (at most one per protocol), `domainsOf` ascending, `previous` gone, compensation uses in-unit read | lifecycle suite on memory/SQLite/Postgres | `pnpm exec vitest run packages/organization/test/OrganizationConnectionLifecycle.test.ts` | exists; edit with the signature |
| DOM-02 | `Sso` maps `oauth` to `oidc`, `preferred`/`discoverAll`, `SsoNotFound`; `Sso.ts` imports no records | unit + boundary | `pnpm exec vitest run packages/saml/test/Sso.test.ts packages/organization/test/RecordsBoundary.test.ts` | exists; add assertion |
| DOM-03 | Re-backfill idempotent, verify fails the migration on a missing row, both tables gone; records carry no domains | migration test on both dialects | `packages/saml/test/SamlDomainClaimMigration.test.ts` (extend) and the organization twin | exists (saml); organization twin Wave 0 |
| DOM-04 | Answers byte-identical | existing pins | `pnpm exec vitest run packages/organization/test/ConnectionLifecyclePins.test.ts packages/saml/test/SamlLifecyclePins.test.ts packages/saml/test/SamlDomainClaims.test.ts packages/*/test/RecordOrderPins.test.ts` | exists (unedited) |
| DOM-05 | Snapshots, tenancy coverage, composition, spec | schema lock, tenancy, spec | `pnpm exec vitest run packages/organization/test/Schema.lock.test.ts packages/saml/test/Schema.lock.test.ts packages/organization/test/AuthComposition.test.ts`; `pnpm spec:verify:strict` | exists; update snapshots |

### Sampling Rate
- **Per task commit:** the quick command above (or the single file).
- **Per wave merge:** quick command plus the Postgres command on the lifecycle, claims and migration files; `tsc -b`.
- **Phase gate:** full suite green, `pnpm spec:verify:strict` green, a local Debian `postgres:16` run recorded (CI confirmation open).

### Wave 0 Gaps
- [ ] red duplicate case in `packages/organization/test/contract/DomainClaims.ts` (+ memory, SQLite, Postgres runs) committed before any `src` change
- [ ] pre-check and drop/verify migration tests (organization ledger twin of `SamlDomainClaimMigration.test.ts`), including the verification failure path and idempotent re-run
- [ ] pin the multi-`@` email behaviour of both `discover` paths before unifying
- [ ] `Sso` boundary assertion in `RecordsBoundary.test.ts`
- [ ] `TenantConformance` classification entries for `routes`/`domainsOf` (and any new `DomainClaims` read)

## Security Domain

`security_enforcement` is not set in `.planning/config.json`, so it is treated as enabled.

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes (SSO routing and SAML trusted email) | `Sso` uniform `SsoNotFound`; `trustsEmail` only within the connection's domains (Pitfall 6) |
| V3 Session Management | no | untouched |
| V4 Access Control | yes | tenancy declarations (`Table.keyed`), cross-tenant witnesses only for the two reads, ADR-EA-040 boundary |
| V5 Input Validation | yes | domains normalised lower-case before claim; email parse unified and pinned |
| V6 Cryptography | no | no sealed columns change |

### Known Threat Patterns for this stack
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Domain takeover (a second organization routes `acme.com`) | Spoofing / Elevation | first-claim owner PK + foreign check + `UNIQUE(domain, protocol)` |
| Route lost in migration (silent `DO NOTHING`) | Denial of service | verification query that fails the migration (Pitfall 2) |
| Enumeration of organizations through `Sso` | Information disclosure | keep the single uniform `SsoNotFound`; no new distinguishing error |
| Cross-tenant read widening | Information disclosure | witness only on `routes`/`domainsOf`, classified in `TenantConformance` |
| Email trust bypass when domains are not loaded | Spoofing | `signIn` loads `domainsOf` when `trustsEmail` (fail closed on empty) |

## Gate commands (question 9)

`pnpm exec tsc -b` (type), `pnpm exec vitest run packages/organization packages/saml packages/scim` (quick), `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <files>` (Postgres), `pnpm test:bdd`, `pnpm circular`, `pnpm spec:verify:strict` (about 2m40s here, green at baseline), `pnpm check:error-tags`, `pnpm check:transactions`, `pnpm coverage`, `pnpm knip` (against baseline).

## Sources

### Primary (HIGH confidence), in-repo, read this session
- `packages/organization/src/{DomainClaims,OrganizationConnectionLifecycle,OrganizationMigrations,ConnectionRecords,OrganizationConnections,Organization}.ts`
- `packages/saml/src/{Saml,SamlRecords,SamlConnections,Sso,SamlAdmin}.ts`
- `packages/organization/test/{RecordsBoundary,OrganizationConnectionLifecycle,OrganizationConnectionLifecycle.sql,RecordOrderPins,ConnectionLifecyclePins}.test.ts`, `packages/saml/test/{SamlLifecyclePins,SamlDomainClaims,SamlOrganizationDeletion,support}.ts`, contract suites
- `packages/test/src/{RecordsContract,TenantConformance}.ts`, `packages/sql/src/{SqlStore,TenantScoped}.ts`, effect `sql/Migrator.ts`
- `.planning/phases/10-.../10-CONTEXT.md`, `.planning/research/{SUMMARY,PITFALLS,ARCHITECTURE}.md`, `08-ADR-EA-041-DRAFT.md` (lock order: gate, then `organization_domain_claim:org:<id>`, then per-store keys), `spec/**`, `docs/plugin-authoring.md`

### Secondary (MEDIUM confidence)
- sqlite.org/lang_upsert.html section 2.2 (the `WHERE true` parsing ambiguity for `INSERT ... SELECT ... ON CONFLICT`) [CITED]

### Tertiary (LOW confidence)
- None.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH, no change.
- Architecture: HIGH for the data flow, MEDIUM for the exact compensation rewrite inside `unit` (needs a careful read when planning).
- Pitfalls: HIGH for 1-4 and 6-8, MEDIUM for 5 (needs the pin).

**Research date:** 2026-12-02
**Valid until:** 30 days (internal code; invalidated by any change to `DomainClaims`, the lifecycle or the two connection stores)

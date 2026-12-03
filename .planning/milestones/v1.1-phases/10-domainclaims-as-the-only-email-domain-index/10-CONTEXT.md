# Phase 10: DomainClaims as the only email-domain index - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning

<domain>
## Phase Boundary

One table, `organization_domain_claim`, answers "which connection owns this email domain". The claim table gains `UNIQUE(domain, protocol)` (pre-checked, red test first on memory, SQLite and Postgres). `OrganizationConnectionLifecycle` gains a read side that `Sso` routes through. The OIDC and SAML connection records stop storing domains, and `organization_oauth_connection_domain` (organization ledger) and `saml_connection_domain` (saml ledger) are dropped, each after an idempotent re-backfill and a verification query that fails the migration rather than lose a route. Every caller-visible answer stays the same (DOM-04). Tenancy declarations, `schema.sqlite.json` snapshots, composition tests, BEH-EA-317/318 and ADR-EA-023/040 follow. Requirements: DOM-01..DOM-05.

Out of scope: the live-organization write gate (Phase 11), the claim lock key and its place in the lock order (stays `organization_domain_claim:org:<id>`, byte-identical; the BASE-07 draft governs Phase 11), discovery of suspended organizations (unchanged, decided 2026-12-01), `COLLATE "C"` (locked out), DNS-verified domains, re-exporting `claim`/`release` at the organization root.

</domain>

<decisions>
## Implementation Decisions

### Migrations and data
- One release: the `UNIQUE(domain, protocol)` migration on the claim table first, then each plugin's own ledger re-backfills, verifies and drops its domain table in this phase; no expand/contract window — **Reversibility:** one-way — the drops are persisted schema changes in two plugin ledgers; acceptable because the project is pre-1.0 and unpublished, so no deployment needs a transition window
- When the `UNIQUE(domain, protocol)` pre-check finds existing duplicates, the migration fails and names the conflicting domain, protocol and connection ids; nothing is deleted automatically, the operator decides which connection keeps the route — **Reversibility:** one-way — a data migration; an auto-dedupe would destroy routes irrecoverably

### Read side on the exposed lifecycle
- `OrganizationConnectionLifecycle` gains `routes(domain)` returning `{ connectionId, organizationId, protocol }` (at most one per protocol, guaranteed by the unique constraint) and `domainsOf(connectionId)` returning the connection's domains ascending; `Sso` applies `preferred` and `discoverAll` on top — **Reversibility:** costly — exposed plugin interface (ADR-EA-040) consumed across the organization/saml boundary
- Stored claim protocol values stay as they are (`"oauth"`, `"saml"`) and `SsoProtocol` stays `"saml" | "oidc"`; the read side returns stored values and `Sso` maps `"oauth"` to `"oidc"` at its own boundary; no data rewrite — **Reversibility:** costly — `DomainClaims` documents the stored vocabulary and plugins name their own protocol
- The caller-supplied `previous` argument on the lifecycle's `update`/`remove` is removed; the lifecycle reads the current domains itself through `domainsOf`; breaking export, shipped with a changeset carrying a `Migration:` line — **Reversibility:** costly — exported signature used by `OrganizationConnections.ts:573` and `SamlConnections.ts:507`

### Research follow-ups (decided 2026-12-02, after 10-RESEARCH.md)
- The v1.0 update-vs-remove Postgres race test (`packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts`, `domainRows` at :243-246) counts rows of the dropped `organization_oauth_connection_domain`; remove only the `domainRows` key (its actual and expected entries) in its own reviewed commit with the reason in the message; every other assertion stays byte-identical; `claimRows` and `ownerRows` carry the no-claim-outlives-the-connection guarantee. This is the one recorded exception to DOM-04's 'race tests pass unedited' — **Reversibility:** costly — an oracle edit; the dropped table cannot be counted
- Email-domain parse for discovery: the domain is the text after the last `@` for both protocols (RFC 5321: a quoted local part may contain `@`); today SAML takes the text after the first `@` (`SamlConnections.ts:493`) and OIDC after the last (`OrganizationConnections.ts:597`); pin both current behaviours on a multi-`@` input first, then the SAML answer changes for multi-`@` inputs only, recorded as a deliberate DOM-04 exception with a changeset line — **Reversibility:** costly — a caller-visible discovery answer

### Decided autonomously
- [Tests] Q: "Where does the red duplicate test live?" → Selected: "A DomainClaims records-contract case run on memory, SQLite and Postgres, committed red before the migration" — test layout only
- [Tests] Q: "Where do the ConnectionDomainTaken / SamlDomainTaken cases go once the per-protocol tables are gone?" → Selected: "Into the lifecycle suite, answers byte-identical" — test layout; the answers are pinned by DOM-04
- [Tests] Q: "How is 'Sso does not read claims directly' kept?" → Selected: "Extend packages/organization/test/RecordsBoundary.test.ts so packages/saml/src/Sso.ts imports neither DomainClaims nor organization records" — one assertion
- [Reads] Q: "How do connection reads get emailDomains?" → Selected: "Composed in the two connection stores through the lifecycle read side `domainsOf` (records return rows without domains), no SQL view; domains sorted in JS" — revised after research: SAML records may not read claim tables (ADR-EA-040, RecordsBoundary) and the OIDC memory records twin has none; no persisted object is created
- [Reads] Q: "Does discovery take the claim lock?" → Selected: "No, as today; only claim and release lock" — matches current behaviour
- [Ordering] Q: "How are domains ordered?" → Selected: "JS sort, following the COLLATE 'C' lock-out decided 2026-12-01" — follows a locked decision
- [Migrations] Q: "How are the re-backfills written?" → Selected: "INSERT ... SELECT ... ON CONFLICT DO NOTHING on both dialects (SQLite needs WHERE true on the SELECT), so a re-run inserts nothing; the verification query checks the exact (domain, connectionId, protocol, organizationId) tuple because a target-less DO NOTHING also swallows a clash with the new unique index" — SQL inside one unshipped migration
- [Release] Q: "How is the CI Postgres confirmation recorded with no git remote?" → Selected: "CI confirmation open, plus a local Debian postgres:16 run via scripts/test-pg.sh, as Phase 8 did" — process note only

### Claude's Discretion
Plan split, file names, helper placement and test harness details, under the standing rule: the cleanest end state, complexity accepted.

</decisions>

<code_context>
## Existing Code Insights

### Reusable Assets
- `packages/organization/src/DomainClaims.ts`: the claim table `organization_domain_claim (domain, "connectionId", protocol, "organizationId")`, `claim`/`release` under the `organization_domain_claim:org:<id>` lock; header says the per-protocol tables keep their own uniqueness "as defence in depth" (BEH-EA-317), a sentence this phase revises
- `packages/organization/src/OrganizationConnectionLifecycle.ts`: `create`/`update`/`refresh`/`remove`, with `previous` on update (`:84`) and remove (`:153`); releases claims rather than restoring `previous` on rollback (`:19`, `:30`)
- `packages/test` `RecordsContract`, `Rendezvous` and the `TestEvents` recorder (Phase 9) for "no event on refusal or rollback" assertions
- `scripts/test-pg.sh` (Debian `postgres:16`, `--shm-size=1g`; run as `env -u AWTHAQ_POSTGRES_URL AWTHAQ_TEST_PG_PORT=55435 pnpm test:pg <file>`)

### Established Patterns
- Each plugin owns its migration ledger (`OrganizationMigrations.ts`; saml migrations in `Saml.ts`); `schema.sqlite.json` snapshots pin each ledger
- `Sso` (`packages/saml/src/Sso.ts`) imports `OrganizationConnections` from `@awthaq/organization` and routes through `saml.discover` / `oidc.discover`, each reading its own per-protocol domain table; `SsoProtocol = "saml" | "oidc"` (`:32`), `preferred` defaults to `saml`, one uniform `SsoNotFound`
- Domain tables referenced in `organization/src/{DomainClaims,OrganizationMigrations,Organization,ConnectionRecords}.ts` and `saml/src/{Saml,SamlRecords}.ts`
- Spec discipline: Revision and Change History bump together; `pnpm spec:verify:strict`

### Integration Points
- `OrganizationConnectionLifecycle` is exposed through `Organization.ts:137` (`exposes`) and exported at `index.ts:14`
- Callers of `lifecycle.remove`: `OrganizationConnections.ts:573`, `SamlConnections.ts:507`
- Tenancy declarations and `CoreTables`/coverage lists, `AuthComposition.test.ts`, the v1.0 opposite-order and update-vs-remove Postgres lifecycle race tests (must pass unedited)

</code_context>

<specifics>
## Specific Ideas

- Research rule (SUMMARY Phase 3 / C2): same-organization duplicate refused on memory, SQLite and Postgres, red first; the v1.0 opposite-order and update-vs-remove Postgres races stay unedited; refusal still names the first foreign domain in input order; owner inserts stay sorted in JS; discovery takes no claim lock
- Drop order: the organization ledger drops `organization_oauth_connection_domain` first, then the saml ledger drops `saml_connection_domain` (research), each re-backfill then verify then drop
- Phase 8 BASE-06: Postgres `en_US.utf8` differs from JS code-unit order, so observable domain order is a JS sort
- SAML `signIn` checks an asserted address against the connection's domains when `trustsEmail` (`Saml.ts` `emailTrustOf`); once records stop carrying domains it must read `lifecycle.domainsOf`, or email trust silently changes (10-RESEARCH.md Pitfall 6)
- Moving from Postgres `ORDER BY domain` to a JS sort changes Postgres read order for non-ASCII or case-mixed domains (BASE-06); intended, worth a changeset line

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope

</deferred>

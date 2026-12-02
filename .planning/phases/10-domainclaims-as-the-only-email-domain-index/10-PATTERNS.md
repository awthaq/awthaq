# Phase 10: DomainClaims as the only email-domain index - Pattern Map

**Mapped:** 2026-12-02
**Files analyzed:** 14 (groups)
**Analogs found:** 12 / 14

All analog paths were verified git-tracked (`git ls-files`); none is a capability mirror.

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `packages/organization/src/OrganizationMigrations.ts` (+2 migrations: unique index with pre-check; backfill/verify/drop oauth domain table) | migration | batch | `packages/saml/src/Saml.ts` `claim_saml_connection_domains` (:334-363) | exact |
| `packages/saml/src/Saml.ts` (+1 migration: re-backfill/verify/drop `saml_connection_domain`; remove table decl; `emailTrustOf` via `domainsOf`) | migration | batch | same migration | exact |
| `packages/organization/src/DomainClaims.ts` (same-org dup check, unique-violation backstop, read ops, memory-twin parity) | service/store | CRUD | itself (`claim` :168-190, `claimGrant` :84) | exact |
| `packages/organization/src/OrganizationConnectionLifecycle.ts` (`routes`, `domainsOf`; drop `previous`) | service | request-response | itself + `DomainClaims.claimGrant` witness | role-match |
| `packages/organization/src/{ConnectionRecords,OrganizationConnections}.ts`, `packages/saml/src/{SamlRecords,SamlConnections}.ts` (strip domains, compose via `domainsOf`) | store | CRUD | `OrganizationConnections.discover` :592-609 | exact |
| `packages/saml/src/Sso.ts` (route through `lifecycle.routes`) | service | request-response | itself (:189-246) | exact |
| `packages/organization/test/contract/DomainClaims.ts` (red duplicate cases) | test | CRUD/race | same file `atomic`/`race` cases | exact |
| `packages/organization/test/OrganizationMigrations*.test.ts` (new twin) | test | batch | `packages/saml/test/SamlDomainClaimMigration.test.ts` | exact |
| `packages/saml/test/SamlDomainClaimMigration.test.ts` (extend) | test | batch | itself | exact |
| `TenantConformance` entries for `routes`/`domainsOf` (+ any new `DomainClaims` read) | test | request-response | `isolationMethods` in `contract/DomainClaims.ts:44-100` | exact |
| `packages/organization/test/RecordsBoundary.test.ts` (Sso assertion) | test | static scan | itself | exact |
| `packages/organization/test/OrganizationConnectionLifecycle*.test.ts` (drop `previous`; `.sql` drop `domainRows`) | test | request-response | itself | exact |
| `.changeset/*.md` (org + saml) | config | - | `.changeset/connection-lifecycle-module.md` | exact |
| `spec/behaviors/29-saml-sp.md`, `spec/decisions/{023,040}*.md`, `spec/models/{09,10}*.md`, `spec/traceability.md` | docs | - | `spec/decisions/040*.md` Revision 1.3 | exact |

## Pattern Assignments

### Migrations (organization M1 unique index, M2 drop oauth; saml M3 drop saml)

**Analog:** `packages/saml/src/Saml.ts:334-363` (`claim_saml_connection_domains`).

Shape to copy: `Effect.gen` with `SqlClient`, a clash query, `Defects.invariantViolation(code, message)` naming the offenders, then INSERT...SELECT.
```ts
const clashes = yield* sql<{ readonly domain: string }>`SELECT DISTINCT d.domain AS domain FROM saml_connection_domain d JOIN saml_connection c ON c.id = d."connectionId" JOIN organization_domain_claim x ON x.domain = d.domain AND x."organizationId" <> c."organizationId" UNION ...`;
if (clashes.length > 0) {
  return yield* Defects.invariantViolation("saml.domainClaimClash", `awthaq/saml: these email domains ... ${clashes.map((row) => row.domain).join(", ")}. ...`);
}
yield* sql`INSERT INTO organization_domain_claim (domain, "connectionId", protocol, "organizationId") SELECT d.domain, d."connectionId", 'saml', c."organizationId" FROM saml_connection_domain d JOIN saml_connection c ON c.id = d."connectionId"`;
yield* sql`INSERT INTO organization_domain_owner (domain, "organizationId") SELECT DISTINCT x.domain, x."organizationId" FROM organization_domain_claim x WHERE NOT EXISTS (...)`;
```
Differences to apply: add `WHERE true ... ON CONFLICT DO NOTHING` to each INSERT...SELECT (idempotent re-run); then the exact-tuple verify query (RESEARCH Pitfall 2) failing via `invariantViolation`; then `DROP TABLE`. M1: GROUP BY (domain, protocol) HAVING COUNT(*)>1, second query lists connection ids sorted in JS, fail naming domain, protocol, ids, then `CREATE UNIQUE INDEX` (precedent: `organization_membership_user_org` in `OrganizationMigrations.ts`). Migration `name` strings must stay unique; append only (ids are re-keyed in the shared ledger, say so in the changeset).

### `DomainClaims.ts`

**Witness for new reads** (`:84-86`):
```ts
const claimGrant = TenantScoped.crossTenant(
  "domain claims: a domain has one owner organization, so the claim check reads every organization's owner row",
);
```
Use `.pipe(TenantScoped.liftOn(sql, <newGrant>))` as at `:181`. Give `routes`/`domainsOf` their own `crossTenant("...reason...")` (the existing reason text is specific to the owner row).

**Insertion point for the dup check** (`:172-185`): after the foreign loop `for (const domain of input.domains) { ... Effect.fail(taken(domain)) }` and before the `DELETE ... WHERE "connectionId" = ${input.connectionId}`. Loop in input order, exclude the claiming `connectionId` (Pitfall 8), fail with `taken(domain)`. Memory twin (`layerMemory`, `StoredClaim` :90-95): filter its other-connection rows the same way (Pitfall 7). Backstop: `isUniqueViolation` from `@awthaq/sql` mapped to `taken`. Keep `lockKey` byte-identical; reads take no lock.

### Lifecycle, stores, `Sso`

**Analog for discovery parse** (`OrganizationConnections.ts:592-609`, last `@`):
```ts
const at = email?.lastIndexOf("@") ?? -1;
if (email === undefined || at < 0) return Option.none<string>();
... email.slice(at + 1).trim().toLowerCase()
```
SAML today (`SamlConnections.ts:493`): `hint.email?.split("@")[1]?.trim().toLowerCase()`, with `""` or undefined giving `Option.none`. Pin both on a multi-`@` input first (e.g. `"a@b@c.example"`), then unify to last-`@`. Both discoveries use `discoveryGrant` and take no claim lock; organizationId leg (`listByOrganization` first) stays as is.

`previous` callers to edit: `OrganizationConnections.ts:537,573`, `SamlConnections.ts:444,507`; lifecycle `:84,:153,:198-210,:281-318`. `Sso.ts:32` `SsoProtocol`, `:189-246` current dispatch; map stored `"oauth"` to `"oidc"` in `Sso`, drop unknown protocols.

### `test/contract/DomainClaims.ts` (red duplicate cases)

**Analog:** same file. Helpers `claim(org, conn, domains, protocol="oauth")`, `tagOf`, `Effect.flip` for refusals. Copy the `atomic` case shape:
```ts
{
  name: "...",
  run: Effect.gen(function* () {
    yield* claim("org-1", "c1", ["acme.example"], "oauth");
    const other = yield* claim("org-1", "c2", ["acme.example"], "oauth").pipe(Effect.flip);
    assert.strictEqual(other._tag, "DomainClaimTaken");
  }),
},
```
Add (in `atomic`): same-org same-protocol different connection refused and nothing changes; same connection re-claim OK (existing "owner may route over both protocols" case at ~:130 covers different protocol and idempotent re-claim); (in `race`, copy "8 organizations racing" :153-163 using one org, `c-${n}`, `["contested.example"]`, assert exactly one Success). The suite is `RecordsContract.suite(DomainClaims.DomainClaims, { operations: { claim: { atomic, race }}})`; run via `Contract.test.ts:58` on memory/SQLite, Postgres via `pnpm test:pg`. Commit red before any `src` change.

### Tenancy conformance for new ops

**Analog:** `isolationMethods` (`contract/DomainClaims.ts:44-100`), typed `[K in keyof DomainClaimsShape]: TestAuth.MethodClass<Row, DomainClaims>`: every new `DomainClaimsShape` method needs an entry (`keyed: { run: (row, as) => using(...) }` returning whether the owner sees it and another org does not). A cross-tenant read needs the witness-class counterpart; look at how `claim` is classified and mirror it. `ConnectionRecords`/`SamlRecords` isolation entries lose their domain methods in the same plan.

### Migration tests

**Analog:** `packages/saml/test/SamlDomainClaimMigration.test.ts`. Reuse:
```ts
const all = Auth.make([Organization.Organization, Saml.Saml]).migrations;
const named = (suffix) => all.find((m) => m.name.endsWith(suffix)) ?? throw
const before = all.filter((m) => m !== organizationClaims && m !== samlBackfill);
// seed: Migrations.run(before), INSERT raw rows into the old tables
yield* Migrations.run([migration], { table: "upgrade_organization" });
... Effect.provide(TestSql.layer("saml_DomainClaimBackfill"))
```
Org-ledger twin: seed duplicate `(domain, protocol)` rows, assert the failure names domain, protocol and ids and that nothing is dropped; assert idempotent re-run; assert verify fails when a tuple is missing; assert table gone. Failure assertion style: `Effect.exit` + `Exit` (imports already in analog).

### Boundary test

**Analog:** `packages/organization/test/RecordsBoundary.test.ts` (generic scan banning `*Records`/`DomainClaims` imports outside organization); add one explicit assertion on `packages/saml/src/Sso.ts` in the same style.

### Changesets

**Analog:** `.changeset/connection-lifecycle-module.md`: frontmatter `"@awthaq/organization": minor` / `"@awthaq/saml": minor`, a prose paragraph, then a `Migration:` paragraph. Needed lines: `previous` removed and `domainsOf` replaces it; new `routes`/`domainsOf`; two org migrations plus one saml migration and ledger re-keying; SAML multi-`@` discovery change (deliberate DOM-04 exception); Postgres domain order now JS code-unit order.

### Spec

**Analog:** `spec/decisions/040*.md` header `| Revision | 1.3 |` and `| Change History | ... <br> 1.3 (2026-11-14): ... |` plus a `**Revision note (1.3).**` paragraph at ~:54. Bump Revision and Change History together in each touched spec (029-saml-sp BEH-EA-317/318, ADR 023, ADR 040, models 09/10, traceability), then `pnpm spec:verify:strict`.

## Shared Patterns

- **Transactions/locks:** `SqlStore.atomically(sql, lockKey(orgId))`, key `organization_domain_claim:org:<id>` unchanged; reads and discovery take no lock.
- **Errors:** `DomainClaimTaken {domain}` (`DomainClaims.ts:45`) mapped by protocols to `ConnectionDomainTaken` / `SamlDomainTaken`; one uniform `SsoNotFound`; migration failures via `Defects.invariantViolation`.
- **Ordering:** JS `.sort()` / `.toSorted()` for domains (BASE-06); owner inserts stay sorted.
- **Tenancy:** `TenantScoped.crossTenant("reason")` + `liftOn(sql, grant)` for cross-org reads.
- **Oracle discipline:** pins (`ConnectionLifecyclePins`, `SamlLifecyclePins`, `SamlDomainClaims`, `RecordOrderPins`) stay byte-identical; the single exception is removing the `domainRows` key (actual and expected, `OrganizationConnectionLifecycle.sql.test.ts:239-263`) in its own commit.

## No Analog Found

| File | Role | Reason |
|---|---|---|
| Lifecycle `routes`/`domainsOf` read ops | service | No exposed cross-plugin read op exists yet; compose from `claimGrant` witness plus `DomainClaims` read ops |
| Pin tests for multi-`@` discovery | test | New; model on `SamlLifecyclePins.test.ts` style (stores called directly) |

## Metadata

**Analog search scope:** `packages/organization/{src,test}`, `packages/saml/{src,test}`, `.changeset`, `spec/decisions`
**Files scanned:** about 12 read or grepped; line ranges in 10-RESEARCH.md reused rather than re-read
**Pattern extraction date:** 2026-12-02

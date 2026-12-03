---
phase: "10"
slug: "domainclaims-as-the-only-email-domain-index"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-02"
---

# Phase 10 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

The phase changes production code in two plugins (`packages/organization/src`, `packages/saml/src`), adds two schema migrations per ledger pair (one `UNIQUE(domain, protocol)` index, two table drops), and revises spec documents. No dependency changes. The threats concern routing integrity: whether an email domain can reach the wrong connection, whether a migration can lose or invent a route, and whether SAML email trust can widen.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Email hint → `Sso` discovery | An unauthenticated caller names an email; the domain after the last `@` selects a connection | Domain names, connection ids, protocol |
| SAML assertion → `Saml.signIn` | An IdP-asserted email is trusted only within the connection's claimed domains when `trustsEmail` | Email address, claimed domain set |
| organization plugin → saml plugin | `OrganizationConnectionLifecycle` (exposed, ADR-EA-040) answers `routes`/`domainsOf`; saml never reads organization records | Connection ids, protocol, domain names |
| Migration ledger → stored data | Re-backfill, verify, drop on existing databases | Claim, owner and per-protocol domain rows |
| Working tree → git history | Commits from a tree holding untracked tool directories | Source, tests, spec, planning documents |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-10-01 | Spoofing | `DomainClaims.claim` (both twins) | high | mitigate | Same-organization same-protocol check plus `UNIQUE(domain, protocol)` backstop mapped to `DomainClaimTaken` (`packages/organization/src/DomainClaims.ts:11-13`); red-first contract cases `70739570`, green `36452144`, memory/SQLite/Postgres | closed |
| T-10-02 | Tampering | migration `organization_domain_claim_unique_domain_protocol` | high | mitigate | `OrganizationMigrations.ts:493,518` pre-check fails with `organization.domainClaimDuplicate`, no DELETE; `OrganizationDomainClaimMigration.test.ts:60` proves nothing deleted and no index left | closed |
| T-10-03 | Information disclosure | git staging (10-01) | medium | mitigate | `git diff --name-only af1617ee HEAD` has no `.reports/`, `.claude/`, `.scratch/`, `.codex/`, `.agents/`, `examples/prototype-devtools/`, `.planning/config.json`/`state.json` or `*.iter*.md` path; stash list unchanged (1 foreign entry) | closed |
| T-10-04 | Information disclosure | `DomainClaims.routes`/`domainsOf`, lifecycle reads | medium | mitigate | `TenantScoped.CrossTenant` witness (`DomainClaims.ts:24,90`); `crossTenant` tenancy probes (`test/contract/DomainClaims.ts:25,93`) | closed |
| T-10-05 | Tampering | lifecycle compensation without `previous` | medium | mitigate | Lifecycle reads `domainsOf` before the unit (`OrganizationConnectionLifecycle.ts:30,148`); compensation cases pass with only `previous` deleted (10-02-SUMMARY) | closed |
| T-10-06 | Repudiation | breaking `previous` removal | low | mitigate | `.changeset/connection-lifecycle-read-side.md:8` `Migration:` line | closed |
| T-10-07 | Information disclosure | `Sso.discover`/`start` | medium | mitigate | Uniform `None`/`SsoNotFound` pinned in `packages/saml/test/SsoDiscoveryPins.test.ts:73-121`; `Sso.test.ts` unedited | closed |
| T-10-08 | Spoofing | email parse (`emailDomainOf`) | medium | mitigate | One parse, last `@` (`OrganizationConnectionLifecycle.ts:130`); pins flipped in reviewed commits `f81c2599`, `a253f1c6` | closed |
| T-10-09 | Elevation of privilege | `Sso.ts` imports | medium | mitigate | `packages/organization/test/RecordsBoundary.test.ts:78` reads `Sso.ts` and asserts no records reach | closed |
| T-10-10 | Information disclosure | `OrganizationConnections` views | low | mitigate | `domainsOf` called only with ids of rows the store just read (`OrganizationConnections.ts:566,599`) | closed |
| T-10-11 | Spoofing | lost uniqueness, OIDC records strip | high | mitigate | Lifecycle `domain races` (`OrganizationConnectionLifecycle.test.ts:647`) and the DomainClaims contract on memory/SQLite/Postgres/libSQL; `ConnectionLifecyclePins.test.ts` unedited since `fb0a2c39` | closed |
| T-10-12 | Spoofing | `Saml.signIn` email trust | high | mitigate | `Saml.ts:1143` reads `lifecycle.domainsOf` only when `trustsEmail`, outside the `catchTags` that wraps only `federation.resolve`, so an outage fails the sign-in (orchestrator read, wave 4) | closed |
| T-10-13 | Information disclosure | `SamlConnectionView`, admin DTO | low | mitigate | `SamlAdmin.ts:185` `toDto` takes the view the store resolved; DTO fields unchanged (`SamlAdmin.test.ts` unedited) | closed |
| T-10-14 | Denial of service | `drop_organization_oauth_connection_domain` | high | mitigate | Two-way exact-tuple verification failing with `organization.oauthDomainRouteMismatch` before `DROP TABLE` (`OrganizationMigrations.ts:562,566`); lost-route, rollback and consistent-store cases (`OrganizationDomainClaimMigration.test.ts:151,248`), SQLite and Postgres | closed |
| T-10-15 | Spoofing | invented OIDC route after the drop | medium | mitigate | "extra" half: `OrganizationDomainClaimMigration.test.ts:204` fails on an `oauth` claim no stored domain backs | closed |
| T-10-16 | Tampering | `OrganizationConnectionLifecycle.sql.test.ts` | medium | mitigate | `970b76ca`: 1 file changed, 5 deletions, only the `domainRows` actual and expected entries | closed |
| T-10-17 | Denial of service | `drop_saml_connection_domain` | high | mitigate | `saml.domainRouteMismatch` before `DROP TABLE` (`packages/saml/src/Saml.ts:399,403`); cases `SamlDomainClaimMigration.test.ts:181,234,278`, SQLite and Postgres | closed |
| T-10-18 | Tampering | drop order across ledgers | low | mitigate | `Saml` `dependsOn: [Organization]`; `SamlDomainClaimMigration.test.ts:176` asserts the organization drop precedes the saml drop | closed |
| T-10-19 | Repudiation | BEH-EA-317/318, ADR-EA-023/040 | low | mitigate | Revisions bumped with Change History (`6d229fbe`, `488900bb`); `pnpm spec:verify:strict` PASS 32 FAIL 0 | closed |
| T-10-20 | Tampering | phase-close regressions hidden by a doc-only plan | medium | mitigate | 10-08 edits only `spec/` and `.planning/` (`git diff --name-only 365754c1 HEAD`); gate table in 10-08-SUMMARY matches or betters the Phase 9 baseline | closed |
| T-10-21 | Information disclosure | git staging (10-02) | medium | mitigate | As T-10-03 | closed |
| T-10-22 | Information disclosure | git staging (10-03) | medium | mitigate | As T-10-03 | closed |
| T-10-23 | Information disclosure | git staging (10-04) | medium | mitigate | As T-10-03 | closed |
| T-10-24 | Information disclosure | git staging (10-05) | medium | mitigate | As T-10-03 | closed |
| T-10-25 | Spoofing | lost uniqueness, SAML records strip | high | mitigate | `SamlLifecyclePins.test.ts` and `SamlDomainClaims.test.ts` unedited since `fb0a2c39` and green; DomainClaims contract and lifecycle `domain races` on all adapters | closed |
| T-10-26 | Information disclosure | git staging (10-06) | medium | mitigate | As T-10-03 | closed |
| T-10-27 | Information disclosure | git staging (10-07) | medium | mitigate | As T-10-03 | closed |
| T-10-28 | Information disclosure | git staging (10-08) | medium | mitigate | As T-10-03 | closed |
| T-10-SC | Tampering | npm/pip/cargo installs | low | accept | No `package.json` or `pnpm-lock.yaml` change in `af1617ee..HEAD` | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-10-01 | T-10-SC | No dependency changes in this phase | plan-time register (all plans) | 2026-12-02 |

*Accepted risks do not resurface in future audit runs.*

Noted, not a threat: no fault-injection test drives a `domainsOf` outage into `Saml.signIn` (T-10-12 rests on the code read above); a database with orphan `oauth`/`saml` claims fails the drop migrations by design (changesets give the remedy).

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-02 | 29 | 29 | 0 | secure-phase (L1 short-circuit, orchestrator) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-02

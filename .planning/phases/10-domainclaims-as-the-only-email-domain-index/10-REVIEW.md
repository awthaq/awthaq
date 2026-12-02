---
phase: 10-domainclaims-as-the-only-email-domain-index
reviewed: 2026-12-02T00:00:00Z
depth: standard
files_reviewed: 30
files_reviewed_list:
  - packages/organization/src/ConnectionRecords.ts
  - packages/organization/src/DomainClaims.ts
  - packages/organization/src/Organization.ts
  - packages/organization/src/OrganizationConnectionLifecycle.ts
  - packages/organization/src/OrganizationConnections.ts
  - packages/organization/src/OrganizationMigrations.ts
  - packages/organization/src/records.ts
  - packages/organization/test/AuthComposition.test.ts
  - packages/organization/test/ConnectionRecords.test.ts
  - packages/organization/test/Contract.test.ts
  - packages/organization/test/contract/ConnectionRecords.ts
  - packages/organization/test/contract/DomainClaims.ts
  - packages/organization/test/EmailDomain.test.ts
  - packages/organization/test/OrganizationConnectionLifecycle.sql.test.ts
  - packages/organization/test/OrganizationConnectionLifecycle.test.ts
  - packages/organization/test/OrganizationConnections.test.ts
  - packages/organization/test/OrganizationDomainClaimMigration.test.ts
  - packages/organization/test/RecordOrderPins.test.ts
  - packages/organization/test/RecordsBoundary.test.ts
  - packages/saml/src/Saml.ts
  - packages/saml/src/SamlAdmin.ts
  - packages/saml/src/SamlConnections.ts
  - packages/saml/src/SamlRecords.ts
  - packages/saml/src/Sso.ts
  - packages/saml/test/contract/SamlRecords.ts
  - packages/saml/test/RecordOrderPins.test.ts
  - packages/saml/test/SamlDomainClaimMigration.test.ts
  - packages/saml/test/SamlHttp.test.ts
  - packages/saml/test/SamlOrganizationDeletion.test.ts
  - packages/saml/test/SsoDiscoveryPins.test.ts
findings:
  critical: 0
  warning: 3
  info: 5
  total: 8
  necessity: 1
status: issues_found
---

# Phase 10: Code Review Report

**Reviewed:** 2026-12-02
**Depth:** standard
**Files Reviewed:** 30
**Status:** issues_found

## Summary

Phase 10 makes `organization_domain_claim` the only email-domain index. I read all 30 files, but spent most of the time on the source. Test files got a lighter pass: I read the lifecycle, migration, Sso and EmailDomain tests in full or in diff, and only skimmed the contract suites.

I found no blockers. The claim, release and `routes`/`domainsOf` logic is correct on both twins. Specifically:
- The owner-row insert order, the per-organization lock and the unique-violation backstop are sound.
- The savepoint semantics of `SqlStore.atomically` make the in-transaction compensation safe.
- The compensation order for a gone connection is right.
- The drop migrations run inside the Migrator's single transaction (`Migrator.js:143`), so the "failure inserts nothing" claim holds.
- `emailDomainOf` agrees with core's `FederatedIdentity.domainOf` (both use the last `@`), so email trust is not widened.
- No stale references to `findByEmailDomain`, `findByDomain` or `previous` remain in `packages/*/src`, `examples` or `docs`.

Three things need attention. The Sso OIDC email leg lost the "connection exists" confirmation that the old store path had. Two update paths can now report failure after the write has committed and its event has been emitted. A migration test pins an orphan-row outcome that a real upgrade path cannot reach.

On the points the executors flagged:
- **`list` N+1:** correctness-neutral and out of v1 scope; see IN-01.
- **Postgres code-unit order:** consistent across backends and intended; see IN-04.
- **`SamlRecords.refresh` equals `update`:** a real, provable duplication; see IN-02.

## Warnings

### WR-01: Sso's OIDC email leg no longer confirms the connection exists; the SAML leg and the store's own `discover` still do

**File:** `packages/saml/src/Sso.ts:264-278` (compare `packages/organization/src/OrganizationConnections.ts:613-619`, `packages/saml/src/Sso.ts:201-217`)
**Issue:** Before this phase, `Sso` called `oidc.discover({ email })`. That path resolved the domain through a JOIN against `organization_oauth_connection`, so a domain row with no connection routed nowhere.

`Sso` now takes `lifecycle.routes(domain)` and builds the route with `oidcByIds(route.organizationId, route.connectionId, ...)` without reading the connection. The store's own `discover` still confirms it (`records.findById(...)`, commented "Confirms the connection exists, as the JOIN did"). The SAML leg confirms too (`samlById` calls `saml.get`).

The result is an asymmetry. A dangling OIDC claim (a claim row whose connection row is gone) makes `POST /auth/sso/start` answer a 200 with a `loginUrl` to a provider that does not exist. The same dangling SAML claim answers `SsoNotFound`.

Dangling claims are a documented possibility: the lifecycle header concedes the memory twin can interleave, `ConnectionRecords.removeAllForOrganization` does not touch claims, and the migration notes tell operators about orphans. Because `start` is the pre-authentication lookup, a dangling claim also hands out a URL that makes the existence of the domain claim visible.

The OIDC store's `discover` email branch (`OrganizationConnections.ts:611-619`) is now a second, unused-by-Sso copy of the same rule. That is how the two drifted.

**Fix:** Confirm the connection in the Sso OIDC email leg, as the SAML leg does. Reuse the store's check rather than duplicating it:
```ts
const oidcViaEmail = Effect.gen(function* () {
  const route = yield* emailRoute("oidc");
  if (Option.isNone(route)) return Option.none<SsoRoute>();
  const providerId = yield* oidc.discover({ email: hint.email }); // store confirms via findById
  return Option.flatMap(providerId, (id) =>
    Option.map(OrganizationConnections.parseProviderId(id), (p) =>
      oidcByIds(p.organizationId, p.connectionId, hint.callbackURL)));
});
```
Alternatively, expose a `connectionExists(organizationId, connectionId)` on the OIDC store and call it here. Add a pin in `SsoDiscoveryPins.test.ts`: plant a claim with no connection row and expect `[]`.

### WR-02: Update paths read `domainsOf` after the write has committed and the event has fired, so a read outage reports failure for a successful update

**File:** `packages/organization/src/OrganizationConnections.ts:563-568`; `packages/saml/src/SamlConnections.ts:465-468`; `packages/saml/src/SamlConnections.ts:505`
**Issue:** Before the phase, the record carried its own domains, so building the returned view could not fail. Now an update that names no domains (OIDC `update`, SAML `update`) and `refreshMetadata` finish with a separate `lifecycle.domainsOf(...)`. In the OIDC case this runs after `map.invalidate` and after `events.emit(OrganizationConnectionUpdatedEvent)`.

A `StoreUnavailable` on that read therefore:
- fails the caller's request even though the write is committed and the audit row exists, which breaks "every caller-visible answer stays the same";
- invites a client retry that emits a second `connectionUpdated` for one change.

In SAML, `ensureSigningKey` also runs between the unit and the read, so the window is wider.

**Fix:** For the no-domains case, read the domains inside `prepare`, before the write. They cannot change in that case, because no claim is made:
```ts
const emailDomains = patch.emailDomains === undefined
  ? undefined : yield* normalizeDomains(oauthProtocol, patch.emailDomains);
const current = emailDomains ?? (yield* lifecycle.domainsOf(connectionId));
// ...
.pipe(Effect.map((updated) => ({ record: updated, emailDomains: current })))
```
Return `emailDomains` from the unit's result instead of re-reading afterwards. Do the same in `SamlConnections.update` and `refreshMetadata` (read inside the prepare effect).

### WR-03: "drops a stored domain whose connection row is gone" pins an outcome that an upgrade through the shipped migrations cannot reach, and the two protocols differ

**File:** `packages/organization/test/OrganizationDomainClaimMigration.test.ts:214-223`; `packages/organization/src/OrganizationMigrations.ts:485,535-544`; `packages/saml/src/Saml.ts:358`
**Issue:** The test plants an orphan `organization_oauth_connection_domain` row after every earlier migration has already run, then expects the drop to succeed with no claim. In a real database the shipped `create_organization_domain_claim` backfill (`OrganizationMigrations.ts:485`) copies every domain row with no JOIN to the connection table. An orphan row therefore already has an `oauth` claim by the time the drop runs. The "extra" half (`:544`, which JOINs the connection) then finds a claim with no JOIN-backed stored domain and fails the migration with "claim without a stored domain".

So the test documents a success path that is only reachable on a database where the orphan appeared after the earlier backfill. The SAML side behaves the opposite way. Its backfill (`Saml.ts:358`) JOINs the connection, so a SAML orphan never gets a claim and is silently dropped.

OIDC orphans hard-fail the upgrade while SAML orphans vanish, and the test makes the OIDC case look benign. That is false assurance on the riskiest part of the phase. The changeset remedy exists, but the behaviour is not pinned where it actually occurs.

**Fix:** Add a case that reproduces the real sequence: run migrations through `create_organization_domain_claim` with the orphan row already present, then run the drop. Assert the actual outcome (failure naming `orphan.example -> c-gone (claim without a stored domain)`). Or make the drop tolerate it on purpose. For example, exclude from `extra` the claims whose connection row is gone and whose domain row is an orphan, then delete those claims and owners in the same step. If the failure is intended, rename the existing test so it states its precondition ("an orphan planted after the claim backfill").

## Info

### IN-01: `list` reads `domainsOf` once per connection, sequentially (executor-flagged N+1)

**File:** `packages/organization/src/OrganizationConnections.ts:593-602`; `packages/saml/src/SamlConnections.ts:530-539`
**Issue:** `list` issues 1 + N indexed reads, and `SamlAdmin.toDto` already adds an N+1 for signing keys. Connections per organization are few and the index covers `connectionId`, so there is no correctness problem. Rows and domains are read in separate statements, so a connection removed between them shows `[]` domains, which is harmless. This is a performance item, out of v1 scope. It is worth noting that the old path batched with `IN (...)`.
**Fix:** If it matters, add `domainsOfMany(ids)` on `DomainClaims` (one `WHERE "connectionId" IN ...` query, grouped and code-unit sorted in JS). Otherwise leave as is.

### IN-02: `SamlRecords.refresh` and `RefreshPatch` are now identical to `update` and `ConnectionPatch`; the memory twin duplicates the body

**File:** `packages/saml/src/SamlRecords.ts:176,200-205,384-402,760-761`
**Category:** necessity
**Issue:** Generality without instantiation. `RefreshPatch` was `Omit<ConnectionPatch, "emailDomains">`. Now that `ConnectionPatch` has no domains it is `= ConnectionPatch`. `refresh` and `update` call the same `rewriteRow` on SQL and have byte-identical bodies on memory (lines 364-382 vs 384-402). The only difference is the `unavailable` label.

Evidence: `SamlRecords.ts:761` versus `:758`. The sole caller is `SamlConnectionStore.refreshMetadata`, and the contract suite exercises both with the same semantics. This rests on judgment, not a provable lapse, because the port is a public shape.
**Fix:** Drop `refresh` and `RefreshPatch`, and have `refreshMetadata` call `records.update`. Keep `lifecycle.refresh`, which does carry a different gate. If the port method stays for API compatibility, make the memory `refresh` delegate to `update`.

### IN-03: Protocol strings are written out in three places

**File:** `packages/saml/src/Sso.ts:194-199`; `packages/saml/src/SamlConnections.ts:60`; `packages/organization/src/OrganizationConnections.ts:337`
**Issue:** `"saml"` and `"oauth"` are the stored claim values. They are set by `samlProtocol.protocol` and `oauthProtocol.protocol` (the latter not exported) and re-typed as literals in `Sso.ssoProtocolOf`. A rename in one place silently makes Sso route nowhere, and nothing but a behavioural test would notice.
**Fix:** Export the `"saml"` and `"oauth"` stored names as constants (for example `OrganizationConnectionLifecycle.STORED_PROTOCOL`) and import them in Sso. Or export the two descriptors' `protocol` values.

### IN-04: Postgres `emailDomains` order changes from `ORDER BY domain` to code-unit order

**File:** `packages/organization/src/DomainClaims.ts:315-321`
**Issue:** Assessed. Domains are validated to `[a-z0-9.-]` (`DOMAIN` in the lifecycle), so only collation-sensitive pairs reorder (for example `a-b.example` and `ab.example` under an `en_US` collation). This is the BASE-06 alignment that makes memory, SQLite and Postgres agree, and it is the right call. It is still a wire-visible change for existing Postgres deployments (the order of `emailDomains` in views and DTOs). Confirm the changeset states it.
**Fix:** No code change. Add a one-line note to the changeset if it is not already there.

### IN-05: The drop migrations fail on legitimate post-upgrade data if they run after the new code has already written claims

**File:** `packages/organization/src/OrganizationMigrations.ts:544-565`; `packages/saml/src/Saml.ts:381-402`
**Issue:** From this phase on, the stores write claims only and no domain rows. The "extra" half fails any `oauth` or `saml` claim that no stored domain row backs. A database that has serving instances on the new code before the drop migration is applied (a migrate-after-deploy rollout) will have such claims, each created legitimately, and the migration then refuses with "claim without a stored domain". The failure is loud and recoverable, so this is by design, but the operator remedy is not obvious from the message.
**Fix:** Say in the error and the changeset that the migration must run before the new code serves writes. The remedy for an already-affected database is to recreate the stored domain rows from the claims, then migrate. Do not delete the claims.

---

_Reviewed: 2026-12-02_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_

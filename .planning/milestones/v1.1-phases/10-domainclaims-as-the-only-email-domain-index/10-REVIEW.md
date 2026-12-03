---
phase: 10-domainclaims-as-the-only-email-domain-index
reviewed: 2026-12-02T00:00:00Z
depth: standard
files_reviewed: 31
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
  - packages/saml/test/SsoDanglingClaim.test.ts
  - packages/saml/test/SsoDiscoveryPins.test.ts
findings:
  critical: 0
  warning: 0
  info: 5
  total: 5
  necessity: 2
status: issues_found
---

# Phase 10: Code Review Report

**Reviewed:** 2026-12-02
**Depth:** standard
**Files Reviewed:** 31
**Status:** issues_found

## Summary

This is the final pass. I read the diff of fcc506b5 in full (the two migrations, both changesets, the two migration tests, `spec/traceability.md`) and ran the two migration test files on SQLite: `OrganizationDomainClaimMigration.test.ts` (14 passed) and `SamlDomainClaimMigration.test.ts` (11 passed). I did not run Postgres: `AWTHAQ_POSTGRES_URL` is unset here.

**Verified resolved**
- **Earlier WR-01 (orphan-claim divergence, misleading text), resolved on the orchestrator's accepted terms** (nothing deleted automatically; the message, labels and changesets say what the migration does).
  - The label query is correct. `LEFT JOIN <connection table> k ON k.id = x."connectionId"` joins on the primary key, so it yields at most one row per claim and cannot duplicate offenders. `k.id` is `NULL` exactly when the connection row is missing. Both `id` and `connectionId` are `TEXT` (`OrganizationMigrations.ts:402,420`, `Saml.ts:198,209`), so the join is valid on Postgres as well as SQLite. The WHERE clause is unchanged, so the set of refused claims is the same as before; only the label differs. `live` is not a reserved word in either dialect.
  - The error text is true. It says nothing was changed: the drop runs in one transaction and the existing rollback tests assert the table survives. It says an orphan "routes nowhere", which holds because the OIDC lookup confirms the connection with `findById` (verified in iteration 2) and the SAML leg joins it. It names the remedy (delete the orphan claim; delete its owner row once no claim is left for the domain), and that matches `DomainClaims.ts:225`, which deletes an owner row with no claim left.
  - The OIDC changeset matches the code. The orphan stored row that the shipped backfill claimed (`OrganizationMigrations.ts:485`, no JOIN) is refused. An orphan stored row with no claim is ignored by `missing`, which JOINs the connection, and is dropped with the table.
  - The SAML changeset sentence "never got a claim (the SAML claim backfill joins the connection)" matches `Saml.ts:358`.
  - The new test `names the remedy for an orphan claim and the claim of a live connection without a stored domain` covers both labels, the remedy and the ordering sentence in one error. The two older tests were flipped to the new label.
- **Earlier IN-04 (ordering hint), resolved.** The ordering sentence is now in both error messages and both changesets, and the OIDC changeset adds the recovery for a live-connection claim: recreate the stored domain row, do not delete the claim.
- **Earlier WR-01/02/03 of iteration 1** are not touched by fcc506b5 (it changes only the migrations, their tests, the changesets and one traceability row). I did not recheck them.

No new defect found in fcc506b5. No Critical or Warning findings. Info items below are residual.

## Info

### IN-01: `ssoProtocolOf`'s `"oauth"` mapping and `emailRoute`'s protocol parameter are dead (unchanged)

**File:** `packages/saml/src/Sso.ts:193-199,242-249,258`
**Category:** necessity
**Issue:** Generality without instantiation. `emailRoute` is called only with `"saml"` (`:258`), so the `stored === "oauth" ? "oidc"` branch and the `SsoProtocol` parameter are never exercised. The evidence is `grep emailRoute`: one definition at `:242`, one call at `:258`. It rests on judgment, because `routes` returns stored protocol values and the comment at `:193` records the intent to map them. Not touched by fcc506b5.
**Fix:** Replace both helpers with `Option.fromNullishOr(routes.find((r) => r.protocol === "saml"))`.

### IN-02: `SamlRecords.refresh` and `RefreshPatch` duplicate `update` and `ConnectionPatch` (unchanged)

**File:** `packages/saml/src/SamlRecords.ts:176,200-205`
**Category:** necessity
**Issue:** `RefreshPatch = ConnectionPatch`, and `refresh` has the same semantics as `update`. Its sole caller is `SamlConnections.refreshMetadata` (`:493`). It rests on judgment, because the port is a public shape.
**Fix:** Have `refreshMetadata` call `records.update` and drop `refresh` and `RefreshPatch`, or make the memory twin's `refresh` delegate to `update`.

### IN-03: `list` reads `domainsOf` once per connection (unchanged, performance, out of v1 scope)

**File:** `packages/organization/src/OrganizationConnections.ts:593-602`; `packages/saml/src/SamlConnections.ts` `list`
**Issue:** 1 + N indexed reads, where the old path batched with `IN (...)`. There is no correctness issue.
**Fix:** Leave it, or add a batched `domainsOfMany(ids)` if it ever matters.

### IN-04: The "claim without a stored domain" label and its remedy assume the live connection belongs to the claim's organization

**File:** `packages/organization/src/OrganizationMigrations.ts:541-562`; `packages/saml/src/Saml.ts:378-399`; `.changeset/drop-organization-oauth-connection-domain.md`
**Issue:** The `extra` WHERE clause also requires `c."organizationId" = x."organizationId"`. A claim whose connection exists but belongs to a different organization is therefore refused and labelled "claim without a stored domain". The changeset's remedy for that label ("its connection exists. Recreate the stored domain row from the claim") would not make it pass: recreating the row from the claim leaves the organizations disagreeing. Stores cannot produce this state, because a connection never changes organization, so it needs hand-edited SQL. It is loud and recoverable, so it stays Info.
**Fix:** Optional. Select `k."organizationId" AS liveOrg` and label a mismatch (`"claim of another organization's connection"`), or soften the changeset to "recreate the stored domain row from the claim when the connection is the claim's organization's".

### IN-05: The SAML migration has no test for the live-connection label or the remedy text, and the message text is copy-pasted

**File:** `packages/saml/test/SamlDomainClaimMigration.test.ts:236-240`; `packages/saml/src/Saml.ts:378-410` against `OrganizationMigrations.ts:541-573`
**Issue:** The new OIDC test pins `claim without a stored domain` for a live connection, the remedy sentence and the ordering sentence. The SAML test pins only the orphan label. The two label blocks and error strings are byte-for-byte duplicates apart from protocol and table names, so the SAML text can drift without a test failing. The label query is the same shape and I read it as correct, so this is a coverage gap and not a defect.
**Fix:** Copy the OIDC live-label case into the SAML test file (insert a `saml_connection` row, claim `live.example`, assert both labels, the remedy text and the ordering sentence).

---

_Reviewed: 2026-12-02_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_

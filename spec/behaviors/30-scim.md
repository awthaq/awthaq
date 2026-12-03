# SCIM Provisioning
> **Document Control**
>
> | Property | Value |
> |---|---|
> | Document ID | EFAUTH-BEH-30 |
> | Revision | 1.9 |
> | Effective Date | 2026-12-02 |
> | Status | Effective |
> | Author | awthaq Engineering |
> | Classification | Functional Specification |
> | Change History | 1.0 (2026-09-29): Initial release, implementing [MOD-EA-012](../models/12-scim.md) as `@awthaq/scim` (CWM-002, AOMS-009; [ADR-EA-023](../decisions/023-enterprise-federation-packages.md)) <br> 1.1 (2026-10-13): `DELETE` in `erase` mode runs `AccountErasure.eraseAccount` with a `Directory` initiator (BEH-EA-250), is announced by core's `auth.user.deleted` ahead of `auth.scim.userDeleted` (BEH-EA-253), and `@awthaq/scim` takes part in every erasure and export (architecture plan 03) <br> 1.2 (2026-10-13): a failed `POST` abandons the user through `Users.createWith` (no veto, no event) and leaves invitations to the address alone (BEH-EA-247, architecture plan 03) <br> 1.3 (2026-10-13): provisioning is a sign-up: `BeforeSignUp` (strategy `scim:<organizationId>:<connectionId>`) can veto it with a 403, and `auth.user.created` and `AfterSignUp` follow the commit (BEH-EA-247, BEH-EA-253, ADR-EA-038, architecture plan 01) <br> 1.4 (2026-10-13): BEH-EA-246: `scim_connection` is Keyed and `scim_resource` Derived; the token lookup, erasure and export take a witness; the stores fail with StoreUnavailable (plan 05 phase 9) <br> 1.5 (2026-10-13): BEH-EA-251: Groups are written through `OrganizationTeams` by a `Directory` actor, so `teams.enabled`, the team and roster quotas, the last-team rule and the team veto and observe points apply; a refusal is `403` or `409`; BEH-EA-253 notes the team events and observers (ADR-EA-040, architecture plan 04 phase 2) <br> 1.6 (2026-11-08): BEH-EA-247: linking a resource the connection already links is `ScimLinkConflict` on every adapter (plan 24); `ScimRecords` runs the `RecordsContract` suite (plan 25 ticket 23) <br> 1.7 (2026-11-09): BEH-EA-348 and BEH-EA-349; BEH-EA-248/251/252 point at them; a group PATCH changes the roster by its net effect and a path-less object applies every managed attribute (architecture plan 32) <br> 1.8 (2026-11-15): BEH-EA-246: `ScimConnectionStore.create` goes through `OrganizationConnectionLifecycle`, so a connection is refused (`InvalidScimConnection`) for an organization that is missing or suspended, and a deletion racing the create leaves no connection behind (finding F-04-01) <br> 1.9 (2026-12-02): BEH-EA-246: SCIM connection create takes `OrganizationLiveGate` directly, no longer borrowing the connection lifecycle; BEH-EA-348: a group change that alters the roster and the name runs the rename veto before the first write, and the memory note says so (plan 11, LIVE-02/LIVE-04) |
---

> `@awthaq/scim` composes as `Auth.make([Organization, Scim])` (`Scim` `dependsOn: [Organization]`), serves `/scim/v2` per RFC 7644, and stands on the user status of [BEH-EA-46](06-domain-users-accounts.md) and `Sessions.revokeAll`. Everything below is what a directory service (Okta, Entra ID, OneLogin) relies on, plus the safety rules that keep an organization's directory from reaching accounts it did not create.

## BEH-EA-246: A SCIM connection authenticates by a hashed, revocable bearer token and scopes everything it reads

```text
REQUIREMENT: Every `/scim/v2` request MUST carry `Authorization: Bearer
             <token>` where the token names one SCIM connection of one
             organization. Only the SHA-256 of the token MUST be stored (the
             token itself is returned once, at creation, `scim_` + 256 random
             bits), looked up by that hash and compared in constant time. An
             absent, malformed, unknown or revoked token, and the token of a
             connection whose organization is missing or suspended
             ([BEH-EA-237](28-tenancy.md)), MUST all answer the same 401. No
             cookie is ever trusted, which is why no CSRF check applies.
             Every resource lookup MUST be keyed by the calling connection: a
             token for connection A can neither read nor change connection B's
             users or groups.
```

The token is a bearer credential for a machine, so it is treated like one: hashed at rest (a database read discloses nothing an IdP could present), revocable without deleting what it provisioned, and never accepted in a way that distinguishes "wrong" from "revoked".

The tables declare their tenancy ([BEH-EA-328](28-tenancy.md#beh-ea-328-every-plugin-table-declares-its-tenancy-and-authmake-validates-the-declarations)): `scim_connection` is Keyed by `organizationId` and `scim_resource` is Derived through its connection. Finding a connection by its token hash happens before any tenant is known, and erasure and export read a person's links in every connection, so those three records methods take a `CrossTenant` witness ([BEH-EA-327](28-tenancy.md#beh-ea-327-a-cross-tenant-statement-presents-a-witness-and-the-witness-lifts-rls)); every other resource method is keyed by the calling connection. A store outage while authenticating is `StoreUnavailable` ([BEH-EA-325](05-persistence-stratum.md#beh-ea-325-a-plugin-records-module-fails-with-storeunavailable-never-a-defect-when-its-store-is-down)) and answers `503`, never a `401` that would make a directory service discard a working token.

Creating a connection asks the same gate as the other connection stores: `ScimConnectionStore.create` takes `OrganizationLiveGate` directly (it claims no email domain, so it does not use the connection lifecycle), so an organization that is missing and one that is suspended are refused alike (`InvalidScimConnection`) before the token is generated and nothing is stored, and, on SQL, the insert runs under the organization's shared gate lock after a re-read of the organization inside it, so an organization deletion that commits meanwhile cannot leave a connection that no cleanup would ever remove. Revoking a connection needs no active organization.

_Previous: [BEH-EA-245](29-saml-sp.md#beh-ea-245-the-nameid-links-to-an-account-through-the-connection-never-by-email-alone) | Next: [BEH-EA-247](30-scim.md#beh-ea-247-a-connection-acts-only-on-the-users-it-provisioned-and-never-adopts-an-existing-account)_

## BEH-EA-247: A connection acts only on the users it provisioned, and never adopts an existing account

```text
REQUIREMENT: `POST /Users` MUST create the user (an `Email` identity from the
             primary `emails` value or an address-shaped `userName`; otherwise an
             `Anonymous` identity — never a synthetic address), record it in the
             connection's ownership map (`scim_resource`) and add it to the
             connection's organization as a member. It MUST NOT adopt an existing
             account: an email already held by any user is `409 uniqueness`. A
             repeated `POST` with the same `externalId` MUST converge on the user
             it already provisioned. A failed provisioning (a full organization, a
             vetoed membership) MUST leave neither user nor mapping behind.
             `GET`/`PUT`/`PATCH`/`DELETE` and list MUST see only users that have
             a mapping for the calling connection; any other user id — another
             connection's, or one that was never provisioned — is `404`.
```

Provisioning is a sign-up ([ADR-EA-038](../decisions/038-sign-in-and-sign-up-are-core-modules.md)): `SignUp.vet` consults `BeforeSignUp` with strategy `scim:<organizationId>:<connectionId>` before anything is written (a veto answers `403` with the tap's message), and the user, mapping and membership commit as one unit. A failed `POST` abandons the half-made user (`SignUp.createWith`): no `BeforeUserDelete` veto runs, no `auth.user.created` is published, and invitations addressed to the same email in any organization are left alone, because abandoning a creation is not an erasure ([BEH-EA-046](06-domain-users-accounts.md)).

The ownership map's uniqueness rules are the store's (`ScimRecords`, plan 25 ticket 23, ADR-EA-041 decision 9): a `userName` and an `externalId` are unique per connection and kind, and a resource is linked to a connection at most once. Linking it again is `ScimLinkConflict` on every adapter (plan 24; the memory adapter used to add a second row where SQL's primary key refused). `link`, `setExternalId` and `revokeConnection` are atomic, each proven by an 8-way race case on memory and SQL (`packages/scim/test/contract/ScimRecords.ts`), and `removeAllForOrganization` deletes the mappings and their connections in one transaction.

This is the rule that keeps SCIM safe on a global identity directory ([ADR-EA-018](../decisions/018-tenancy-is-an-organization.md) Decision 4): if a directory could name any user, one organization's token could claim, then deactivate, another organization's account by email.

_Previous: [BEH-EA-246](30-scim.md#beh-ea-246-a-scim-connection-authenticates-by-a-hashed-revocable-bearer-token-and-scopes-everything-it-reads) | Next: [BEH-EA-248](30-scim.md#beh-ea-248-username-is-immutable-and-the-other-attributes-update-per-put-and-patch)_

## BEH-EA-248: `userName` is immutable and the other attributes update per `PUT` and `PATCH`

```text
REQUIREMENT: A `PUT` or `PATCH` that would change a provisioned user's
             `userName` MUST be refused `400 mutability` (re-sending the same value,
             case-insensitively, is fine). `PUT` replaces `displayName`/`name`,
             `externalId` (an absent one clears it) and `active`. `PATCH` MUST accept
             `add`/`replace`/`remove` case-insensitively, with a `path` or with a
             path-less object of attributes (Okta), boolean values as JSON booleans
             or `"True"`/`"False"` (Entra), and MUST ignore attributes it does not
             manage rather than failing the sync. An unknown `op` is `400
             invalidSyntax`.
```

A `PUT` or `PATCH` is also applied whole or not at all ([BEH-EA-348](30-scim.md#beh-ea-348-a-scim-put-or-patch-is-applied-whole-or-not-at-all)).

An IdP-driven email change would be an account-takeover path (change the address, then reset the password to it), so identity attributes are fixed at creation; everything else a directory legitimately maintains is writable.

_Previous: [BEH-EA-247](30-scim.md#beh-ea-247-a-connection-acts-only-on-the-users-it-provisioned-and-never-adopts-an-existing-account) | Next: [BEH-EA-249](30-scim.md#beh-ea-249-active-is-suspension-that-ends-every-session-and-only-its-own-suspension-is-lifted)_

## BEH-EA-249: `active` is suspension that ends every session, and only its own suspension is lifted

```text
REQUIREMENT: `active: false` MUST be `Users.setStatus(userId, "suspended")`
             followed by `Sessions.revokeAll(userId, "suspended")` — never a
             deletion — so already-issued sessions die at once and
             `Users.assertCanSignIn` refuses new ones. The suspension MUST be
             stamped with the connection (`statusReason = scim:<connectionId>`).
             `active: true` MUST reactivate only a suspension so stamped; an
             administrator's ban (any other reason) MUST stay in force, the
             resource then reporting `active: false`. Provisioning with
             `active: false` MUST create an already-suspended user, and a repeat
             `POST` for a deactivated user MUST reactivate it (a directory
             re-provision).
```

Offboarding is the case SCIM exists for: an application that leaves a terminated employee's sessions alive fails it. And a directory sync must never be able to undo a security decision made outside it.

_Previous: [BEH-EA-248](30-scim.md#beh-ea-248-username-is-immutable-and-the-other-attributes-update-per-put-and-patch) | Next: [BEH-EA-250](30-scim.md#beh-ea-250-delete-deactivates-by-default-and-erases-when-configured)_

## BEH-EA-250: `DELETE` deactivates by default and erases when configured

```text
REQUIREMENT: `DELETE /Users/:id` MUST, by default, behave as `active: false`
             (BEH-EA-249): the user, its accounts and history remain, and the
             resource stays readable as inactive. When `ScimConfig.deleteBehavior`
             is `"erase"`, it MUST erase the user through
             `AccountErasure.eraseAccount` with a `Directory` initiator naming
             the connection and its organization: every registered erasure
             contribution (organization memberships and invitations, the
             connection's mapping, ...), accounts, sessions, verification
             tokens, the user and the audit pseudonymization, in one
             transaction. A `BeforeUserDelete` veto MUST be `403` and leave the
             user, its sessions, its memberships and the mapping as they were;
             a user erased in the meantime is `404`. Afterwards the user's
             external id is free to be provisioned again as a new user.
```

The two observable postconditions differ on purpose (a deleted user's row, accounts and history are gone), which is why erasure is opt-in. The cascade is the same one a self-service or administrator deletion runs ([ADR-EA-031](../decisions/031-erasure-registry-and-retention.md)): a directory erasure frees the organization's seat and unlinks the person's SAML accounts, and `@awthaq/scim` contributes to every erasure (so a self-service deletion also drops the directory's mapping, whose `userName` is usually the email) and to the data-subject export (the connections that provisioned the person).

_Previous: [BEH-EA-249](30-scim.md#beh-ea-249-active-is-suspension-that-ends-every-session-and-only-its-own-suspension-is-lifted) | Next: [BEH-EA-251](30-scim.md#beh-ea-251-groups-are-organization-teams-and-a-connection-only-changes-the-users-it-provisioned)_

## BEH-EA-251: Groups are organization teams, and a connection only changes the users it provisioned

```text
REQUIREMENT: A SCIM Group MUST be an organization team of the connection's
             organization, created, renamed, populated and removed through
             `/Groups`, and only groups the connection created (the mapping)
             MUST be visible to it. Members MUST be users the connection
             provisioned and that are organization members; a group body
             naming any other user is `400 invalidValue`. A `PUT`/`PATCH`
             member replacement MUST replace only the provisioned members of the
             team — other members of the team are never removed. `DELETE` of a
             group with child teams is `409`; a group whose team was removed
             elsewhere is `404` and its stale mapping is dropped. Every write MUST go
             through the organization's team module with a `Directory` actor,
             so it is subject to what a member is subject to: `teams.enabled`
             (else `403`), `maximumTeams` and `maximumMembersPerTeam` (`403`),
             `allowRemovingAllTeams` (deleting the last team is `409` unless
             allowed), and the team veto points (an abort is `403` and nothing
             is written). The team, its initial members and the mapping are
             created in one transaction, and a deletion removes the team, its
             memberships, every session's active pointer to it and the mapping
             in one. The team observe points fire, so a long-lived decision
             cache is cleared by a roster change.
```

A multi-operation `PATCH` and a `PUT` are atomic: an abort is `403` and nothing is written; a path-less object applies every managed attribute; team events follow the net roster change per user ([BEH-EA-348](30-scim.md#beh-ea-348-a-scim-put-or-patch-is-applied-whole-or-not-at-all)).

Teams also have hierarchy and roles the SCIM model has no words for; the directory sees a flat group of the users it owns, and everything else about the team stays the organization's.

_Previous: [BEH-EA-250](30-scim.md#beh-ea-250-delete-deactivates-by-default-and-erases-when-configured) | Next: [BEH-EA-252](30-scim.md#beh-ea-252-the-wire-format-follows-rfc-7644-content-types-filters-paging-errors-and-discovery)_

## BEH-EA-252: The wire format follows RFC 7644: content types, filters, paging, errors and discovery

```text
REQUIREMENT: Responses MUST be `application/scim+json`; a request body MUST be
             accepted as `application/scim+json` or `application/json`. List
             endpoints MUST return a `ListResponse` (`totalResults`,
             `startIndex` 1-based, `itemsPerPage`, `Resources`), support
             `count` (0 allowed, bounded by `ScimConfig.maxResults`), and
             support exactly the filters `userName eq "…"` / `externalId eq "…"`
             (users) and `displayName eq "…"` / `externalId eq "…"` (groups); any
             other filter is `400 invalidFilter`. Errors MUST be the RFC 7644
             §3.12 body (`schemas`, `status` as a string, `scimType`, `detail`);
             a backing store that is unavailable (ADR-EA-028 `StoreUnavailable`)
             MUST be `503` in that same body, saying nothing of the cause.
             `/ServiceProviderConfig`, `/ResourceTypes` and `/Schemas` MUST be
             served behind the same token and truthfully report PATCH and filter
             supported and bulk, sort, ETag and password change not.
```

Group filters and paging have no cap ([BEH-EA-349](30-scim.md#beh-ea-349-a-list-filter-or-page-reaches-every-resource-the-connection-provisioned-and-only-those)).

Not supported, and reported as such: `/Bulk`, `sortBy`, `/Me`, ETag concurrency and compound filters.

_Previous: [BEH-EA-251](30-scim.md#beh-ea-251-groups-are-organization-teams-and-a-connection-only-changes-the-users-it-provisioned) | Next: [BEH-EA-253](30-scim.md#beh-ea-253-provisioning-lifecycle-changes-are-published-as-events)_

## BEH-EA-253: Provisioning lifecycle changes are published as events

```text
REQUIREMENT: The plugin MUST publish `auth.scim.userProvisioned`,
             `auth.scim.userDeactivated`, `auth.scim.userReactivated`,
             `auth.scim.userDeleted` and `auth.scim.groupChanged`
             (`created`/`updated`/`deleted`; the same changes also publish the
             organization's own `auth.organization.team*` events), each naming the SCIM connection
             and organization, so the durable `AuditLog` ([BEH-EA-100](13-events.md))
             records who was provisioned or offboarded and by which directory.
             A new user MUST also be announced by `auth.user.created` and
             `AfterSignUp`, once per provisioned user. A repeat `POST` that
             converges on an existing user MUST NOT publish `userProvisioned`
             (or `auth.user.created`) again.
```

An erasing `DELETE` is also announced by core's `auth.user.deleted` (`deletedBy: "directory"`, with the connection and organization ids), which precedes `auth.scim.userDeleted`; the latter is published only for a deletion this request performed.

The audit actor is the connection, not a user: the connection id rides in the event payload, and no user id is recorded as the actor.

_Previous: [BEH-EA-252](30-scim.md#beh-ea-252-the-wire-format-follows-rfc-7644-content-types-filters-paging-errors-and-discovery)_

## BEH-EA-348: A SCIM `PUT` or `PATCH` is applied whole or not at all

```text
REQUIREMENT: A `PUT` or `PATCH` to a provisioned user or group MUST be
             interpreted and checked in full before anything is written: an
             unknown `op`, an empty or over-long `displayName`, or a member the
             connection did not provision (in any operation, even one a later
             operation would undo) MUST be refused with nothing written. The
             writes MUST then run in one unit of work (ADR-EA-037): a team
             veto, a team member limit, an `externalId` held by another
             resource of the connection, or a store outage MUST leave the
             resource, its roster and its mapping as they were, and publish
             nothing. A `PATCH` with several member operations MUST change the
             roster once, by their net effect, so team-member events and
             observers follow per user actually added or removed. A SCIM
             deactivation MUST commit the suspension and the session
             revocation together. A path-less `PATCH` object MUST apply every
             managed attribute it names.
```

On the in-memory backend (`SqlTransaction.layerNoop`, development and tests only, DRS-006) a refusal that can only be decided by a write after another write (a write-time roster refusal after an earlier roster write) leaves the earlier write; every refusal decided before the first write leaves nothing, a rename veto included: a group change that alters the roster and the name runs the roster vetoes and then the rename veto before the first write, and writes both in one unit. RFC 7644 §3.5.2 treats a patch request as atomic whatever the number of operations (wording not re-checked against the RFC text in plan 32 ticket 05).

_Previous: [BEH-EA-253](30-scim.md#beh-ea-253-provisioning-lifecycle-changes-are-published-as-events)_

## BEH-EA-349: A list filter or page reaches every resource the connection provisioned, and only those

```text
REQUIREMENT: `GET /Groups` MUST page in the store, and `displayName eq` and
             `externalId eq` MUST find a group however many groups the
             connection has. A `displayName eq` filter MUST list only teams the
             connection provisioned, never a same-named team created by an
             administrator or by another connection. A mapping whose resource
             was removed elsewhere is skipped on its page.
```

_Previous: [BEH-EA-348](30-scim.md#beh-ea-348-a-scim-put-or-patch-is-applied-whole-or-not-at-all)_

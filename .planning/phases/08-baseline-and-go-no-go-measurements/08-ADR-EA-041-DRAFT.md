# Draft: ADR-EA-041 Revision 1.8, lock order for the live-organization gate (BASE-07)

> **Superseded (phase 14.1, D-02):** the lock inventory and order are maintained in .planning/phases/11-live-organization-write-gate/11-CENSUS.md section 3 and ADR-EA-041 decision 10; this closed Phase 8 draft is kept as written.

**Status:** draft. Phase 11 applies it once to `spec/decisions/041-domain-store-ports.md`, bumping Revision (1.7 to 1.8) and the Change History row together (LIVE-04 adds its census and the per-backend guarantee table there). `spec/` is untouched by Phase 8. Reversibility: costly, because Phase 11 builds the gate and its Postgres race proofs on this order.

## Decision 10 (paste-ready)

**10. One live-organization gate, taken first.** Child writes of an organization (member, team, invitation, role, SCIM connection, connection create, per LIVE-01) take `pg_advisory_xact_lock_shared(hashtextextended('organization_live:org:<id>', 0))` and re-check liveness inside the lock; organization deletion takes `pg_advisory_xact_lock(hashtextextended('organization_live:org:<id>', 0))`. The key is the same text hashed the same way for both modes, so a shared and an exclusive request conflict (verified on PostgreSQL 16.16). The key differs from every existing advisory key (`<table>:<scope>:<id>`, decision 9) and uses the prefix `organization_live`, which no store table uses, so it never reads as a store key.

The order inside one transaction is: the gate, then `organization_domain_claim:org:<id>`, then the per-store keys. Across stores the per-store keys are taken ascending by key (`organization_invitation:...`, `organization_membership:...`, `organization_role:...`, `organization_team:...`); within one store the store's existing nesting holds (`MembershipRecords` takes `organization_membership:owner:<userId>` before `organization_membership:org:<id>`: `packages/organization/src/MembershipRecords.ts:594` wraps `packages/organization/src/MembershipRecords.ts:575`). Deletion and every writer meet at the gate before any finer lock, so deletion never needs a child store's key (its cascade is plain `DELETE`s).

No IO and no veto hook runs under any lock: veto hooks and the early check (BEH-EA-287) run before the transaction opens.

A unit acquires the gate once, at its outermost point. A re-request in the same transaction is granted immediately, and a nested `SqlStore.atomically` keeps its lock until the outermost transaction ends. No unit upgrades shared to exclusive (a child write followed by a delete in one unit would deadlock with itself or with a second such unit); deletion takes the gate exclusively first.

Every lock is transaction-scoped (`pg_advisory_xact_lock*`), released at commit or rollback, so an interrupted or rolled-back unit holds nothing.

Organization creation takes no gate (there is nothing to gate yet: the organization and its owner membership are one unit, `packages/organization/src/OrganizationDirectory.ts:240`). Suspension takes no gate lock: the in-lock re-check refuses a suspended organization, and a write already past it may complete (2026-12-01 decision).

SQLite: the advisory calls are no-ops (`packages/sql/src/SqlStore.ts:71` is the `pg` branch of `onDialectOrElse`), writers serialise on the database, and the liveness re-check stays inside the transaction.

## Lock inventory

Every `SqlStore.atomically(` and `pg_advisory` site in `packages/*/src` that is not a comment line (17 at 914ab1b0), checked by `08-lock-sites-check.sh`. "Mode" is the mode of the lock the site takes today; the gate adds the shared and exclusive forms.

| Key | Site file:line | Mode | Taken by | Place in the order |
|-----|----------------|------|----------|--------------------|
| every `SqlStore.atomically` key below | `packages/sql/src/SqlStore.ts:71` | exclusive, transaction-scoped | the primitive: `pg_advisory_xact_lock(hashtextextended(key, 0))` inside `SqlTransaction.transactional`, no-op on SQLite | the mechanism; Phase 11 adds the shared twin `pg_advisory_xact_lock_shared` for the gate |
| `organization_membership:org:<id>` | `packages/organization/src/MembershipRecords.ts:575` | exclusive | member create with `within` | per-store, after the gate and the claim; second within the membership store |
| `organization_membership:owner:<userId>` | `packages/organization/src/MembershipRecords.ts:594` | exclusive | member create with `ownedWithin`; wraps `:575` | per-store; first within the membership store |
| `organization_membership:org:<id>` | `packages/organization/src/MembershipRecords.ts:679` | exclusive | `updateRole`, `remove` (`lockedForOrganization`) | per-store |
| `organization_domain_claim:org:<id>` | `packages/organization/src/DomainClaims.ts:168` | exclusive | `claim` (connection create and update) | second, directly after the gate |
| `organization_domain_claim:org:<id>` | `packages/organization/src/DomainClaims.ts:195` | exclusive | `release` (connection remove) | second |
| `organization_domain_claim:org:<id>` | `packages/organization/src/DomainClaims.ts:208` | exclusive | `releaseAllForOrganization`, also run by organization delete through the order -1 contribution | second |
| `organization_role:org:<id>` | `packages/organization/src/OrgRoleRecords.ts:339` | exclusive | role create with `within` | per-store |
| `organization_team:org:<id>` | `packages/organization/src/TeamRecords.ts:1018` | exclusive | team `forest`: `createTeam`, `moveTeam`, `removeTeam` | per-store; last in the ascending order |
| `organization_invitation:inviter:<userId>` | `packages/organization/src/InvitationRecords.ts:527` | exclusive | invitation create with `pendingWithin` | per-store; first in the ascending order |
| `pg_advisory_xact_lock(CHAIN_LOCK_KEY)` (constant 7313370001) | `packages/admin/src/ImpersonationRecords.ts:583` | exclusive | impersonation chain writes | outside the gate's order (not organization-scoped) |
| `hashtext('session-cap:<userId>')` (32-bit) | `packages/sql/src/SessionStoreSql.ts:417` | exclusive | session cap check on create | outside the gate's order |
| `hashtext('session-amr:<id>')` (32-bit) | `packages/sql/src/SessionStoreSql.ts:588` | exclusive | session amr union | outside the gate's order |
| `qadi_claims:user:<userId>` | `packages/qadi/src/UserClaims.ts:220` | exclusive | claims `modify` | outside the gate's order |
| `two_factor_recovery_code:user:<userId>` | `packages/two-factor/src/TwoFactorStore.ts:557` | exclusive | recovery-code `replaceAll` | outside the gate's order |
| `two_factor_recovery_code:user:<userId>` | `packages/two-factor/src/TwoFactorStore.ts:599` | exclusive | recovery-code `deleteAllByUser` | outside the gate's order |
| `webhooks_endpoint:tenant:<tenantId or "-">` | `packages/webhooks/src/WebhookRecords.ts:1180` | exclusive | webhook endpoint create with `within` | outside the gate's order |
| none: a local name, plain `sqlTransaction.withTransaction` (not `SqlStore.atomically`) | `packages/scim/src/Scim.ts:781` | none | SCIM provisioning units (used at `:867`, `:1128`, `:1140`, `:1480`); takes the membership key underneath through `members.add` and `setRoles` | no gate and no re-check today (LIVE-02 motivation) |

The rows marked "outside the gate's order" are not organization-scoped. That no unit holds one of them together with an organization-scope key was established by reading call sites, not by the script; Phase 11's census (LIVE-04) confirms it.

## Present-code facts Phase 11 resolves

1. Team create runs `BeforeAddTeamMember` (`packages/organization/src/OrganizationTeams.ts:402`) and `options.attach` (`:433`) inside `withTransaction` (`:385`), after `createTeam` (`:388`) has taken `organization_team:org:<id>`. A veto hook and caller code therefore run under the team lock, and after Phase 11 under the gate. This violates "no veto hook under any lock"; Phase 11 moves the veto before the transaction or records the exception.
2. Organization creation wraps the owner-keyed member create in its own transaction and takes no gate (`packages/organization/src/OrganizationDirectory.ts:240`); nothing exists to gate.
3. `OrganizationConnectionLifecycle` already re-checks liveness under the claim lock (`packages/organization/src/OrganizationConnectionLifecycle.ts:267`, after the early check at `:257`): the in-lock re-check precedent. Under the gate the shared gate precedes the claim lock.
4. SCIM wraps `members.add` in a plain transaction with no gate and no re-check (`packages/scim/src/Scim.ts:781`): the LIVE-02 motivation.
5. Member `remove` and `updateRole` take the membership key (`packages/organization/src/MembershipRecords.ts:679`) and touch team memberships by plain statements without the team key, so there is no team-after-membership pair today. If Phase 11 adds the team key there, the ascending-key rule above fixes the order (invitation, membership, role, team).
6. Upgrade hazard: a unit that holds the gate shared and later requests it exclusive deadlocks; the no-upgrade rule above, with deletion taking the gate exclusively first, removes it.

## Change History line

1.8 (2026-12-01): Decision 10, one live-organization gate (`organization_live:org:<id>`, shared for child writes, exclusive for deletion) taken before the domain-claim lock and the per-store keys, no IO or veto hook under any lock (plan 11, BASE-07)

(Phase 11 replaces the date and plan number with its own when it applies the line.)

## Consequences note

One advisory lock per gated write. Deletion waits for in-flight child writes and blocks new ones for its transaction. The hook-gap race recorded in `08-GO-NO-GO.md` becomes LIVE-03's test.

## Unmeasured

Research assumption A2: a queued exclusive request makes later shared requests wait (a fair lock queue), and a transaction that re-requests a lock it holds is granted at once. This is documented PostgreSQL behaviour, not measured here; Phase 11's race tests confirm it.

## Cross-check

```bash
bash .planning/phases/08-baseline-and-go-no-go-measurements/08-lock-sites-check.sh
```

Last line: `sites=17 missing=0`. The script also checks that this draft names `organization_live:org:`, `pg_advisory_xact_lock_shared` and `organization_domain_claim:org:`, and that no `packages/*/src` file uses the `organization_live:` key yet.

---
"@awthaq/organization": minor
---

The organization's claim table is now the only index of OIDC email domains (DOM-03, BEH-EA-317). The new migration `drop_organization_oauth_connection_domain` re-claims every stored OIDC domain into `organization_domain_claim` and `organization_domain_owner`, verifies that the claims answer exactly the stored routes, and drops `organization_oauth_connection_domain`. A connection's domains are read from the claims; nothing writes the old table any more, and `Organization` no longer declares it.

Migration: the migration FAILS (`organization.oauthDomainRouteMismatch`), naming each domain and connection, and changes nothing, when a stored OIDC domain cannot be claimed for its connection's organization (another organization owns it, or another OIDC connection of the organization claims it over the same protocol) or when an OIDC claim has no stored domain behind it. Fix the claims or the connection's domains so both agree, then migrate again (the two selects the migration runs list them: the stored domains lacking an exact claim and owner row, and the `oauth` claims whose `(domain, connectionId, organizationId)` is not a stored domain of an existing connection).

Nothing is deleted automatically; the operator decides. The error labels each unbacked claim:

- `claim without a stored domain`: its connection exists. Recreate the stored domain row from the claim, then migrate again. Do not delete the claim: it is a live route.
- `claim whose connection is gone`: an orphan that routes nowhere (the lookup confirms the connection, so it never routed), and dropping the table would change no route for it. The migration still refuses it, because the earlier `create_organization_domain_claim` backfill copied a stored domain whose connection row was already gone into a claim. Delete that claim, and its `organization_domain_owner` row once no claim is left for the domain, then migrate again. An orphan stored domain row that was never claimed is dropped with the table.

Run this migration before the new code serves writes: the new stores write claims only, so claims written before the migration runs have no stored domain behind them and the migration refuses them. `Auth.make` numbers every plugin's migrations in one list, so this migration shifts the ids of the plugins composed after the organization: on a database that is already migrated, `awthaq migration status` refuses it (ECS-009); re-baseline the plugin ledger or migrate a fresh database.

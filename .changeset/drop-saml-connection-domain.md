---
"@awthaq/saml": minor
---

The organization's claim table is now the only index of SAML email domains (DOM-03, BEH-EA-317). The new migration `drop_saml_connection_domain` re-claims every stored SAML domain into `organization_domain_claim` and `organization_domain_owner`, verifies that the claims answer exactly the stored routes, and drops `saml_connection_domain`. It runs after the organization's drop of `organization_oauth_connection_domain`, and `Saml` no longer declares the table.

Migration: the migration FAILS (`saml.domainRouteMismatch`), naming each domain and connection, and changes nothing, when a stored SAML domain cannot be claimed for its connection's organization (another organization owns it, or another SAML connection of the organization claims it) or when a SAML claim has no stored domain behind it. Fix the claims or the connection's domains so both agree, then migrate again. A stored domain whose connection row is gone routed nothing and is dropped with the table. `Auth.make` numbers every plugin's migrations in one list, so this migration shifts the ids of the plugins composed after Saml: on a database that is already migrated, `awthaq migration status` refuses it (ECS-009); re-baseline the plugin ledger or migrate a fresh database.

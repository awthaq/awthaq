---
"@awthaq/saml": minor
---

SAML connection records no longer store email domains. `SamlConnectionStore` answers `SamlConnections.SamlConnectionView` (the record plus `emailDomains`, ascending in JS code-unit order; on Postgres, the order of domains that differ only in punctuation or non-ASCII letters can change, BASE-06), and a sign-in through a connection that trusts email reads the trusted domains from the claims (a failed read fails the sign-in).

Migration: `SamlRecords.ConnectionRecord`, `NewConnection` and `ConnectionPatch` lose `emailDomains`; `SamlRecords.findByDomain` is removed (use `OrganizationConnectionLifecycle.routes` / `domainsOf`); the records' `create` and `update` no longer fail with `SamlDomainTaken` (the store still does, through the lifecycle); code typed against `SamlRecords.ConnectionRecord` for a store answer uses `SamlConnections.SamlConnectionView`.

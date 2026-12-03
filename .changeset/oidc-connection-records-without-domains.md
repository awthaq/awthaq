---
"@awthaq/organization": minor
---

OIDC connection records no longer store email domains. `OrganizationConnectionStore` answers each view's `emailDomains` from the domain claims, ascending in JS code-unit order (on Postgres, the order of domains that differ only in punctuation or non-ASCII letters can change, BASE-06).

Migration: at `@awthaq/organization/records`, `ConnectionRecords.ConnectionRecord`, `ConnectionInput` and the update patch lose `emailDomains`, and `ConnectionRecords.findByEmailDomain` is removed (route a domain with `OrganizationConnectionLifecycle.routes`, read a connection's domains with `OrganizationConnectionLifecycle.domainsOf`); the records' `create` and `update` no longer fail with `ConnectionDomainTaken` (the store still does, through the lifecycle).

---
"@awthaq/organization": minor
"@awthaq/saml": patch
---

`OrganizationConnectionLifecycle` gains a read side: `routes(domain)` answers `{ connectionId, organizationId, protocol }` for each protocol that routes the (already normalised) domain, with the stored protocol values, and `domainsOf(connectionId)` answers the connection's domains ascending in JS code-unit order. The type `OrganizationConnectionLifecycle.DomainRoute` names a route. `DomainClaims` (at `@awthaq/organization/records`) gains `routes` and `domainsOf`, each taking a `TenantScoped.CrossTenant` witness; neither takes a lock.

Migration: `PreparedUpdate.previous` and the `previous` parameter of `OrganizationConnectionLifecycle.remove` are removed. A protocol now returns `{ connectionId, domains, write }` from `update`'s `prepare` and calls `remove(protocol, organizationId, connectionId, write)`; the lifecycle reads the connection's current domains itself and restores them when the write fails.

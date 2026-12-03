---
"@awthaq/saml": minor
"@awthaq/organization": minor
---

`Sso` routes an email hint through `OrganizationConnectionLifecycle.routes` (one read for both protocols), and both connection stores' `discover({ email })` resolve through it too; `Sso` now `dependsOn` `Organization`, whose exposed lifecycle it reads. `OrganizationConnectionLifecycle.emailDomainOf` is the one email parse: the domain is the text after the last `@`, trimmed and lower-cased (no IDNA mapping).

Migration: for an email with more than one `@`, `SamlConnectionStore.discover` and `Sso` used to read the domain after the first `@` (`ada@acme.example@other.example` routed to an `acme.example` SAML connection) and now read the one after the last, as the OIDC store always did (RFC 5321: a quoted local part may contain `@`); a caller that relied on the first reading passes the intended address. Every other discovery answer is unchanged.

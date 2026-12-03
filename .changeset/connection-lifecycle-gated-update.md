---
"@awthaq/organization": minor
---

`OrganizationConnectionLifecycle.update`'s preparation may return `gated: true`, so a write that creates an organization-owned row without naming a domain runs under the organization's live gate and is refused for a gone or suspended organization; omitting it keeps today's behaviour.

Migration: none, the field is optional.

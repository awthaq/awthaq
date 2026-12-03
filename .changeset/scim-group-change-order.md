---
"@awthaq/scim": patch
"@awthaq/organization": minor
---

SCIM group PATCH and PUT no longer run the `BeforeUpdateTeam` veto while the organization's write gate is held. When a change alters the roster and the displayName, the rename now rides in the roster apply: `OrganizationTeams.applyRoster` takes an optional `name`, runs the roster vetoes and then `BeforeUpdateTeam` before the gate, and writes the roster and the name in one gated unit (the rename's event and `AfterUpdateTeam` follow the roster's). The veto order is unchanged.

Caller-visible difference: on the memory backend a `BeforeUpdateTeam` veto now leaves nothing written (before, the roster change written before it stayed). The answer differs only when a write-time roster refusal (a concurrent member-limit race) and a rename veto would both refuse: the rename veto now answers. A change that renames without touching the roster is unchanged.
